"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Bot,
  Check,
  ChevronDown,
  Copy as CopyIcon,
  Crosshair,
  GitBranch,
  Import,
  Layers,
  Link2,
  Play,
  Plus,
  FileText,
  Square,
  Swords,
  Trash2,
  X,
} from "lucide-react";
import { buildAuditLink } from "@/lib/audit-links";
import { paperIdentifier } from "@/lib/domain/paper-id-search";
import { SourceGrid } from "./SourceGrid";
import type { SourceTable } from "@/lib/studio-tables";
import { CalculationComparison } from "./CalculationChecks";
import { moveBetweenTabs } from "./tabNavigation";
import { calculationLabels } from "@/lib/proof-labels";
import type { CalculationReading } from "@/lib/studio-evidence";
import { BUNDLED_MODEL_MANIFEST, type ModelManifest } from "@/lib/model-manifest";
import type { Draft } from "@/lib/proof";
import { getRunStream, subscribeRunStream } from "@/lib/run-stream-store";
import {
  CLI_PROVIDERS,
  PLAYBOOKS,
  PROVIDERS,
  PROVIDER_NAMES,
  draftEvidence,
  getReviewDrafts,
  isApiProvider,
  prompt as buildPrompt,
  type AuditRequest,
  type AuditThread,
  type PlaybookId,
  type Provider,
  type Review,
  type Session,
} from "@/lib/studio";
import styles from "./ThreadView.module.css";

export type ActiveRun = AuditRequest & {
  log: string[];
};

const EMPTY_STREAM = () => "";

function LiveRunStream({ runId }: { runId: string }) {
  const subscribe = useCallback(
    (cb: () => void) => subscribeRunStream(runId, cb),
    [runId],
  );
  const getSnapshot = useCallback(() => getRunStream(runId), [runId]);
  const text = useSyncExternalStore(subscribe, getSnapshot, EMPTY_STREAM);
  if (!text) return null;
  return <pre className="studio-stream-preview">{text.slice(-1400)}</pre>;
}

function formatDuration(ms?: number) {
  if (!ms || ms < 100) return "";
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60000);
  const s = Math.round((ms % 60000) / 1000);
  return `${m}m ${s}s`;
}

function LiveElapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  return <span>{formatDuration(Math.max(100, now - since))}</span>;
}

function withUniqueKeys(lines: string[]) {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const count = (seen.get(line) ?? 0) + 1;
    seen.set(line, count);
    return { key: `${line}#${count}`, line };
  });
}

export function ThreadView({
  onSetup,
  onReview,
  onOpenForensics,
  contextReading,
  table,
  session,
  threads,
  activeThreadId,
  threadReviews,
  activeRuns,
  agents,
  canParallel,
  provider,
  model,
  playbook,
  question,
  attachedSelection,
  onSelectThread,
  onCreateThread,
  onDeleteThread,
  onPickProvider,
  onPickModel,
  onPickPlaybook,
  onEditQuestion,
  onClearSelection,
  onStartRun,
  onDualBlind,
  onStopRun,
  onImportManualResponse,
  onJumpToQuote,
  onChallengeDraft,
  manifest = BUNDLED_MODEL_MANIFEST,
}: {
  session: Session;
  threads: AuditThread[];
  activeThreadId: string;
  onSetup: () => void;
  onReview: () => void;
  onOpenForensics: () => void;
  contextReading: CalculationReading | undefined;
  table: SourceTable | undefined;
  threadReviews: Review[];
  activeRuns: ActiveRun[];
  agents: Record<Provider, boolean>;
  canParallel: boolean;
  provider: Provider;
  model: string;
  playbook: PlaybookId;
  question: string;
  attachedSelection: string;
  onSelectThread: (id: string) => void;
  onCreateThread: (title?: string, prov?: Provider) => void;
  onDeleteThread: (id: string) => void;
  onPickProvider: (p: Provider) => void;
  onPickModel: (m: string) => void;
  onPickPlaybook: (pb: PlaybookId) => void;
  onEditQuestion: (q: string) => void;
  onClearSelection: () => void;
  onStartRun: (mode: Review["mode"], opts?: { provider?: Provider; playbook?: PlaybookId; question?: string; threadId?: string }) => void;
  onDualBlind: () => void;
  onStopRun: (jobId?: string) => void;
  onImportManualResponse: (rawText: string, mode: Review["mode"]) => void;
  onJumpToQuote: (quote: string, position?: number) => void;
  onChallengeDraft: (draft: Draft, originProvider: Provider) => void;
  manifest?: ModelManifest | undefined;
}) {
  const [copyError, setCopyError] = useState("");
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [showManualImport, setShowManualImport] = useState(false);
  const [manualText, setManualText] = useState("");
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const modelMenuRef = useRef<HTMLDivElement>(null);


  const connectedProviders = PROVIDERS.filter((k) => agents[k]);
  const connected = connectedProviders.length > 0;
  const bothConnected = connectedProviders.length >= 2;
  const threadRuns = useMemo(
    () => activeRuns.filter((r) => r.sessionId === session.id && r.threadId === activeThreadId),
    [activeRuns, activeThreadId, session.id],
  );
  const anyRunningOnThread = threadRuns.length > 0;
  const canRunNew = Boolean(session.text.trim()) && agents[provider] && (canParallel ? activeRuns.length < 4 : activeRuns.length === 0);

  useEffect(() => {
    function onOutside(e: MouseEvent) {
      if (
        modelMenuRef.current &&
        !modelMenuRef.current.contains(e.target as Node)
      ) {
        setShowModelMenu(false);
      }
    }
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const slashMatches = useMemo(() => {
    const trimmed = question.trimStart();
    if (!trimmed.startsWith("/")) return [];
    const token = (trimmed.split(/\s+/)[0] ?? "").toLowerCase();
    if (trimmed.includes(" ")) return [];
    return PLAYBOOKS.filter(
      (p) => p.slash.startsWith(token) || p.id.startsWith(token.slice(1)),
    );
  }, [question]);

  const currentPlaybook =
    PLAYBOOKS.find((p) => p.id === playbook) ?? PLAYBOOKS[0];

  const mode: Review["mode"] =
    playbook !== "full" || !threadReviews.length
      ? (currentPlaybook?.mode ?? "Audit")
      : question.trim() || attachedSelection
        ? "Follow-up"
        : "Challenge";

  function copyManualPrompt() {
    setCopyError("");
    const text = buildPrompt(session, mode, question, threadReviews, {
      playbook,
      ...(attachedSelection ? { selection: attachedSelection } : {}),
    });
    void (async () => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedPrompt(true);
        setTimeout(() => setCopiedPrompt(false), 2500);
      } catch {
        setCopyError("Could not copy the prompt. Allow clipboard access and try again.");
      }
    })();
  }

  const publicId = session.workflow === "audit" ? paperIdentifier(session.doi) : "";
  function copyAuditLink() {
    setCopyError("");
    const url = publicId ? buildAuditLink(location.origin, {doi:publicId})
      : location.origin + "/studio#resume=" + encodeURIComponent(session.id);
    void (async () => {
      try {
        await navigator.clipboard.writeText(url);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2500);
      } catch {
        setCopyError("Could not copy the link. Allow clipboard access and try again.");
      }
    })();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      if (!canRunNew) return;
      onStartRun(mode);
    }
  }

  const modelOptions = manifest.models[provider];
  const currentModelLabel =
    modelOptions.find((m) => m.value === model)?.label ||
    model ||
    "CLI default";

  const center = contextReading && contextReading.position >= 0 ? contextReading.position : 0;
  const from = Math.max(0,center - 220);
  const to = Math.min(session.text.length, from + 620);
  const highlightEnd = center + (contextReading?.excerpt.length ?? 0);
  const currentThread = threads.find(thread => thread.id === activeThreadId);
  return (
    <div className="studio-thread-pane">
      <div className="studio-thread-bar">
        <div className="studio-thread-tabs" role="tablist" tabIndex={-1} aria-label="Review threads" onKeyDown={moveBetweenTabs}>
          {threads.map((t) => {
            const count = session.reviews.filter(
              (r) => (r.threadId || threads[0]?.id || "main") === t.id,
            );
            const bugs = count.reduce(
              (acc, r) => acc + getReviewDrafts(r).length,
              0,
            );
            const isRunning = activeRuns.some((r) => r.sessionId === session.id && r.threadId === t.id);
            return (
              <div
                key={t.id}
                role="presentation"
                className={
                  t.id === activeThreadId
                    ? "thread-tab active"
                    : "thread-tab"
                }
              >
                <button
                  type="button"
                  role="tab"
                  id={"thread-tab-"+t.id}
                  aria-controls="thread-transcript"
                  tabIndex={t.id === activeThreadId ? 0 : -1}
                  aria-selected={t.id === activeThreadId}
                  onClick={() => onSelectThread(t.id)}
                >
                  {isRunning && <span className="pulse-dot" />}
                  <GitBranch size={12} />
                  <span className="thread-tab-title">{t.title}</span>
                  {bugs > 0 && <b className="tab-badge danger">{bugs}</b>}
                </button>
              </div>
            );
          })}
        </div>
        {currentThread && threads.length > 1 && !anyRunningOnThread && (
          <button type="button" className="thread-tab-close"
            aria-label={`Delete thread ${currentThread.title}`} title="Delete the selected thread"
            onClick={() => onDeleteThread(currentThread.id)}>
            <Trash2 size={14} />
          </button>
        )}
          <button
            type="button"
            className="thread-add-btn"
            onClick={() => onCreateThread()}
            title="Start a fresh independent thread on this paper"
          >
            <Plus size={13} />
            <span>New thread</span>
          </button>
        <button
          type="button"
          className="chip-btn"
          onClick={copyAuditLink}
          title={publicId ? "Shares the paper identifier only" : "Reopens this session in this browser only"}
        >
          <Link2 size={12} />
          <span>{copiedLink ? publicId ? "Paper link copied" : "Copied · this browser only" : publicId ? "Copy paper link" : "Copy local link"}</span>
        </button>
        {bothConnected && canParallel && (
          <button
            type="button"
            className="chip-btn active dual-btn"
            disabled={!canRunNew || activeRuns.length > 2}
            onClick={onDualBlind}
            title="Send the paper to two connected agents for separate reviews"
          >
            <Layers size={13} />
            <span>Run both agents independently</span>
          </button>
        )}
      </div>

      {copyError && <p className="notice" role="alert">{copyError}</p>}
      <div className="studio-timeline" id="thread-transcript" role="tabpanel" aria-labelledby={"thread-tab-"+activeThreadId} tabIndex={0}>
        {threadReviews.length === 0 && threadRuns.length === 0 && (
          <div className={`thread-context ${styles.contextWrap}`}>
            {session.text && <>
              <div className="thread-context-title"><FileText size={16}/> {table ? "Source table" : "Source text"}</div>
              {table ? <SourceGrid table={table}/> : <div className="thread-source" key={contextReading?.id}>
                {from > 0 && "…"}
                {contextReading && contextReading.position >= 0 ? <>
                  {session.text.slice(from,center)}
                  <mark>{session.text.slice(center,highlightEnd)}</mark>
                  {session.text.slice(highlightEnd,Math.max(to,highlightEnd))}
                </> : session.text.slice(from,to)}
                {Math.max(to,highlightEnd) < session.text.length && "…"}
              </div>}
              <button type="button" className="chip-btn context-checks" onClick={onOpenForensics}>View local checks</button>
            </>}
            {!session.text ? (
              <div className={styles.agentCard}>
                <p className={styles.agentSub}>Load a paper before requesting a review.</p>
              </div>
            ) : connected ? (
              <div className={styles.agentCard}>
                <div className={styles.agentHead}>
                  <span className={styles.agentTitle}>
                    <Bot size={16} aria-hidden="true" className={styles.agentIcon} />
                    Run an optional AI review
                  </span>
                  <span className={`${styles.statusBadge} ${styles.connectedBadge}`}>
                    <span className={styles.connectedDot} aria-hidden="true" />
                    {connectedProviders.length === 1
                      ? `${PROVIDER_NAMES[connectedProviders[0] as Provider]} ready`
                      : `${connectedProviders.length} agents ready`}
                  </span>
                </div>
                <p className={styles.agentSub}>Choose a check or write a question below.</p>
              </div>
            ) : (
              <section className={styles.agentCard} aria-label="Optional AI review setup">
                <div className={styles.agentHead}>
                  <span className={styles.agentTitle}>
                    <Bot size={16} aria-hidden="true" className={styles.agentIcon} />
                    Run an optional AI review
                  </span>
                  <span className={styles.statusBadge}>No agent connected</span>
                </div>
                <p className={styles.agentSub}>
                  Run an independent review with your local CLI, browser API key, or MCP agent.
                </p>
                <div className={styles.agentActions}>
                  <button type="button" className={styles.btnPrimary} onClick={onSetup}>
                    Connect local CLI
                  </button>
                  <button type="button" className={styles.btnSecondary} onClick={onSetup}>
                    Add API key
                  </button>
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    disabled={!session.text.trim()}
                    onClick={copyManualPrompt}
                  >
                    {copiedPrompt ? "Prompt copied" : "Copy MCP prompt"}
                  </button>
                </div>
              </section>
            )}
          </div>
        )}

        {threadReviews.map((r, idx) => {
          const drafts = getReviewDrafts(r);
          const otherProvider = PROVIDERS.find(
            (k) => k !== r.provider && agents[k],
          );
          return (
            <article
              key={r.id || r.time + "-" + idx}
              className="thread-turn"
            >
              {(r.question || r.selection) && (
                <div className="turn-user-bubble">
                  <div className="turn-user-meta">
                    <span className="pill pill-muted">{r.mode}</span>
                    {r.playbook && (
                      <span className="pill">/{r.playbook}</span>
                    )}
                  </div>
                  {r.selection && (
                    <blockquote className="turn-selection">
                      {r.selection}
                    </blockquote>
                  )}
                  {r.question && <p>{r.question}</p>}
                </div>
              )}

              <div className="turn-agent-card">
                <div className="turn-agent-head">
                  <div className="turn-agent-id">
                    <span className={`provider-badge ${r.provider}`}>
                      {r.imported ? "Imported result" : PROVIDER_NAMES[r.provider]}
                    </span>
                    {r.model && <code className="model-tag">{r.model}</code>}
                    <span className="pill pill-muted">{r.mode}</span>
                    {drafts.length > 0 ? (
                      <span className="pill pill-retracted">
                        {drafts.length} calculation
                        {drafts.length > 1 ? "s" : ""}
                      </span>
                    ) : r.verdict === "clean" ? (
                      <span className="pill pill-verified">
                        Agent reported no difference
                      </span>
                    ) : null}
                  </div>
                  <small className="turn-time">
                    {r.durationMs ? `${formatDuration(r.durationMs)} · ` : ""}
                    {new Date(r.time).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </small>
                </div>

                <h3 className="turn-summary">{r.summary}</h3>

                {drafts.length > 0 && (
                  <div className="turn-drafts">
                    {drafts.map((d, dIdx) => {
                      const dKey = `${r.id || r.time}-${dIdx}`;
                      return (
                        <ProofCard
                          key={dKey}
                          report={d}
                          text={session.text}
                          onJump={position => onJumpToQuote(d.excerpt,position)}
                          challengeLabel={
                            otherProvider
                              ? `Challenge with ${PROVIDER_NAMES[otherProvider]}`
                              : "Challenge finding"
                          }
                          canChallenge={canRunNew}
                          onChallenge={() => onChallengeDraft(d, r.provider)}
                        />
                      );
                    })}
                  </div>
                )}

                {drafts.length > 0 && (
                  <div className="actions">
                    <button type="button" onClick={onReview}>Review findings</button>
                    <small>Retain, mark explained, or leave undecided. Decisions stay private.</small>
                  </div>
                )}
                {r.evidence && (
                  <details
                    className="turn-details"
                    open={drafts.length === 0}
                  >
                    <summary>Audit evidence &amp; calculations</summary>
                    <p className="studio-evidence">{r.evidence}</p>
                  </details>
                )}

                {r.limitations && (
                  <p className="turn-limitations"><strong>Limits of this review</strong> {r.limitations}</p>
                )}

                {r.rejectedDrafts && r.rejectedDrafts.length > 0 && (
                  <details className="turn-rejected">
                    <summary>
                      {r.rejectedDrafts.length} candidate calculation
                      {r.rejectedDrafts.length > 1 ? "s" : ""} could not be verified
                    </summary>
                    <ul>
                      {r.rejectedDrafts.map((rej) => (
                        <li key={`${rej.location}|${rej.method}|${rej.reason}|${rej.excerpt}`}>
                          <b>{rej.location}</b> ({rej.method}): {rej.reason}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            </article>
          );
        })}

        {threadRuns.map((run) => (
          <article key={run.id} className="thread-turn">
            {run.question && (
              <div className="turn-user-bubble">
                <div className="turn-user-meta">
                  <span className="pill pill-muted">{run.mode}</span>
                  <span className="pill">/{run.playbook}</span>
                </div>
                <p>{run.question}</p>
              </div>
            )}
            <div className="turn-agent-card turn-running" role="status">
              <div className="turn-agent-head">
                <div className="turn-agent-id">
                  <span className="pulse-dot" />
                  <span className={`provider-badge ${run.provider}`}>
                    {PROVIDER_NAMES[run.provider]}
                  </span>
                  {run.model && <code className="model-tag">{run.model}</code>}
                  <span className="pill">{run.mode}</span>
                </div>
                <div className="turn-run-right">
                  <small className="turn-time">
                    <LiveElapsed since={run.startedAt} />
                  </small>
                  <button
                    type="button"
                    className="chip-btn danger-chip"
                    onClick={() => onStopRun(run.id)}
                  >
                    <Square size={11} />
                    Stop
                  </button>
                </div>
              </div>
              <div className="studio-live">
                {withUniqueKeys(run.log).map((entry) => (
                  <small key={entry.key}>{entry.line}</small>
                ))}
              </div>
              <LiveRunStream runId={run.id} />
            </div>
          </article>
        ))}


      </div>

      <section className="studio-composer">
        {attachedSelection && (
          <div className="composer-attachment">
            <span>
              Attached excerpt: "{attachedSelection.slice(0, 110)}
              {attachedSelection.length > 110 ? "…" : ""}"
            </span>
            <button
              type="button"
              className="icon-mini"
              aria-label="Remove attached excerpt"
              onClick={onClearSelection}
            >
              <X size={12} />
            </button>
          </div>
        )}

        <label className="review-task">
          Review type
          <select value={playbook} onChange={event => onPickPlaybook(event.target.value as PlaybookId)}>
            {PLAYBOOKS.map(item =>
              <option key={item.id} value={item.id} disabled={!threadReviews.length && (item.id === "challenge" || item.id === "followup")}>
                {item.label}
              </option>)}
          </select>
        </label>
        <div className="composer-input-wrap">
          {slashMatches.length > 0 && (
            <div className="slash-popover" role="group" aria-label="Matching review types">
              {slashMatches.map((pb) => (
                <button
                  key={pb.id}
                  type="button"
                  onClick={() => {
                    onPickPlaybook(pb.id);
                    onEditQuestion("");
                  }}
                >
                  <code>{pb.slash}</code>
                  <b>{pb.label}</b>
                  <small>{pb.description}</small>
                </button>
              ))}
            </div>
          )}
          {mode === "Blind review" && <small>Sends paper text and metadata only. Your question, selection, file summaries, and prior reports stay private.</small>}
          <textarea
            aria-label="Question for the agent"
            rows={2}
            maxLength={1500}
            value={question}
            disabled={mode === "Blind review"}
            onChange={(e) => onEditQuestion(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              threadReviews.length
                ? "Ask a follow-up, paste a table row to check, or type / for playbooks… (⌘↵ to run)"
                : session.workflow === "presubmit"
                  ? "Optional pre-submission focus (e.g. 'Check Table 1 N and p-values before journal upload')…"
                  : session.workflow === "peer-review"
                    ? "Optional referee focus (e.g. 'Check primary endpoint stats and test benign explanations')…"
                    : "Optional audit focus (e.g. 'Check denominators in Table 2') or type / for playbooks…"
            }
          />
        </div>

        {connected && <div className="studio-composer-bar">
          <div className="studio-controls">
            <select
              aria-label="Agent"
              value={provider}
              disabled={!connected}
              onChange={(e) => onPickProvider(e.target.value as Provider)}
            >
              {PROVIDERS.filter(
                (key) =>
                  agents[key] ||
                  key === provider ||
                  (!isApiProvider(key) && key !== "acp"),
              ).map((key) => (
                <option key={key} value={key} disabled={!agents[key]}>
                  {PROVIDER_NAMES[key]}
                  {agents[key]
                    ? ""
                    : (CLI_PROVIDERS as readonly string[]).includes(key)
                      ? " · disconnected"
                      : " · not configured"}
                </option>
              ))}
            </select>
          </div>

          <div className="model-picker" ref={modelMenuRef}>
            <button
              type="button"
              className="chip-btn"
              disabled={!connected}
              onClick={() => setShowModelMenu(!showModelMenu)}
              title="Choose CLI model (optional)"
            >
              <span>{currentModelLabel}</span>
              <ChevronDown size={12} />
            </button>
            {showModelMenu && (
              <div className="model-menu">
                {modelOptions.map((opt) => (
                  <button
                    key={opt.value || "default"}
                    type="button"
                    className={model === opt.value ? "active" : ""}
                    onClick={() => {
                      onPickModel(opt.value);
                      setShowModelMenu(false);
                    }}
                  >
                    <span>{opt.label}</span>
                    {model === opt.value && <Check size={12} />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="composer-actions">
            {anyRunningOnThread && !canParallel ? (
              <button type="button" onClick={() => onStopRun(threadRuns[0]?.id)}>
                <Square size={14} />
                Stop
              </button>
            ) : playbook !== "full" ? (
              <button type="button" disabled={!canRunNew} onClick={() => onStartRun(mode)}>
                <Play size={14} /> Run {currentPlaybook?.shortLabel ?? "audit"}
              </button>
            ) : threadReviews.length ? (
              <>
                <button
                  type="button"
                  disabled={!canRunNew}
                  onClick={() => onStartRun("Challenge")}
                >
                  <Swords size={14} />
                  Challenge findings
                </button>
                <button
                  type="button"
                  className="run"
                  disabled={!canRunNew}
                  onClick={() => onStartRun("Blind review")}
                >
                  Blind review
                </button>
                <button
                  type="button"
                  className="run"
                  disabled={!canRunNew || (!question.trim() && !attachedSelection)}
                  onClick={() => onStartRun("Follow-up")}
                >
                  Ask follow-up
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={!canRunNew}
                onClick={() => onStartRun("Audit")}
              >
                <Play size={14} />
                Run audit
              </button>
            )}
          </div>
        </div>}

        <div className="composer-foot">
          <small>
            {connected
              ? `Sends paper text to ${PROVIDER_NAMES[provider]} (${currentModelLabel}). Blind reviews exclude prior reports.`
              : "Prompt includes paper text; share only where permitted."}
          </small>
          <div className="composer-foot-tools">
            <button
              type="button"
              className="chip-btn"
              disabled={!session.text.trim()}
              onClick={copyManualPrompt}
            >
              <CopyIcon size={12} />
              {copiedPrompt ? "Prompt copied" : "Copy prompt"}
            </button>
            <button
              type="button"
              className={showManualImport ? "chip-btn active" : "chip-btn"}
              onClick={() => setShowManualImport(!showManualImport)}
            >
              <Import size={12} />
              Import JSON
            </button>
          </div>
        </div>

        {showManualImport && (
          <div className="manual-import-box">
            <textarea
              aria-label="Agent response JSON"
              rows={4}
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder='Paste JSON output from ChatGPT, Claude, Codex, or T3 Code ({ "summary": "...", "evidence": "...", "limitations": "...", "drafts": [...] })'
            />
            <div className="forensic-actions">
              <button
                type="button"
                disabled={!manualText.trim()}
                onClick={() => {
                  onImportManualResponse(
                    manualText,
                    mode,
                  );
                  setManualText("");
                  setShowManualImport(false);
                }}
              >
                Verify &amp; add to thread
              </button>
              <button
                type="button"
                className="run"
                onClick={() => setShowManualImport(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function ProofCard({
  report,
  text,
  onJump,
  challengeLabel,
  canChallenge,
  onChallenge,
}: {
  report: Draft;
  text: string;
  onJump: (position: number) => void;
  challengeLabel: string;
  canChallenge: boolean;
  onChallenge: () => void;
}) {
  const {span, problem} = draftEvidence(text,report);
  return (
    <div className="proof-card">
      <div className="proof-card-head">
        <strong>{problem ? "Unverified suggestion" : "Arithmetic reproduced"}</strong>
        <span className="pill pill-muted">{report.location}</span>
      </div>
      {problem ? <p className="proof-assumption">{problem}</p> : <CalculationComparison {...calculationLabels(report.proof)}/>}
      <blockquote className="forensic-quote">{report.excerpt}</blockquote>
      <p className="proof-assumption">{report.assumption}</p>

      <div className="forensic-actions">
        <button type="button" className="chip-btn" disabled={!span} onClick={()=>span && onJump(span.start)}>
          <Crosshair size={12} />
          Locate in paper
        </button>
        <button
          type="button"
          className="chip-btn"
          disabled={!canChallenge}
          onClick={onChallenge}
        >
          <Swords size={12} />
          {challengeLabel}
        </button>
      </div>
    </div>
  );
}

export function DeleteButton({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      className="chip-btn danger-chip"
      disabled={disabled}
      onClick={onClick}
    >
      <Trash2 size={12} />
      Delete session
    </button>
  );
}
