"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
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
  ShieldAlert,
  Square,
  Swords,
  Trash2,
  X,
} from "lucide-react";
import { buildAuditLink } from "@/lib/audit-links";
import { BUNDLED_MODEL_MANIFEST, type ModelManifest } from "@/lib/model-manifest";
import { calculate, type Draft } from "@/lib/proof";
import { getRunStream, subscribeRunStream } from "@/lib/run-stream-store";
import {
  CLI_PROVIDERS,
  PLAYBOOKS,
  PROVIDERS,
  PROVIDER_NAMES,
  findQuoteSpan,
  findingKey,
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
import { Submit } from "../Submit";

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
  forensicCount,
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
  forensicCount: number;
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
  onJumpToQuote: (quote: string) => void;
  onChallengeDraft: (draft: Draft, originProvider: Provider) => void;
  manifest?: ModelManifest | undefined;
}) {
  const [openDraftKey, setOpenDraftKey] = useState<string | null>(null);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [showManualImport, setShowManualImport] = useState(false);
  const [manualText, setManualText] = useState("");
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const timelineEndRef = useRef<HTMLDivElement>(null);

  const connectedProviders = PROVIDERS.filter((k) => agents[k]);
  const connected = connectedProviders.length > 0;
  const bothConnected = connectedProviders.length >= 2;
  const threadRuns = useMemo(
    () => activeRuns.filter((r) => r.sessionId === session.id && r.threadId === activeThreadId),
    [activeRuns, activeThreadId, session.id],
  );
  const anyRunningOnThread = threadRuns.length > 0;
  const canRunNew = agents[provider] && (canParallel ? activeRuns.length < 4 : activeRuns.length === 0);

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
    const text = buildPrompt(session, mode, question, threadReviews, {
      playbook,
      ...(attachedSelection ? { selection: attachedSelection } : {}),
    });
    void (async () => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedPrompt(true);
        setTimeout(() => setCopiedPrompt(false), 2500);
      } catch {}
    })();
  }

  function copyAuditLink() {
    const url = buildAuditLink(location.origin, {
      doi: session.doi || undefined,
      playbook,
      focus: attachedSelection || question || undefined,
      provider,
      model: model || undefined,
      workflow: session.workflow,
    });
    void (async () => {
      try {
        await navigator.clipboard.writeText(url);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2500);
      } catch {}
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

  return (
    <div className="studio-thread-pane">
      <div className="studio-thread-bar">
        <div className="studio-thread-tabs" role="tablist">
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
                className={
                  t.id === activeThreadId
                    ? "thread-tab active"
                    : "thread-tab"
                }
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={t.id === activeThreadId}
                  onClick={() => onSelectThread(t.id)}
                >
                  {isRunning && <span className="pulse-dot" />}
                  <GitBranch size={12} />
                  <span className="thread-tab-title">{t.title}</span>
                  {bugs > 0 && <b className="tab-badge danger">{bugs}</b>}
                </button>
                {threads.length > 1 && !isRunning && (
                  <button
                    type="button"
                    className="thread-tab-close"
                    aria-label={`Delete thread ${t.title}`}
                    onClick={() => onDeleteThread(t.id)}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            className="thread-add-btn"
            onClick={() => onCreateThread()}
            title="Start a fresh independent thread on this paper"
          >
            <Plus size={13} />
            <span>New thread</span>
          </button>
        </div>
        <button
          type="button"
          className="chip-btn"
          onClick={copyAuditLink}
          title="Copy shareable audit link"
        >
          <Link2 size={12} />
          <span>{copiedLink ? "Copied link" : "Copy link"}</span>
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

      <div className="studio-timeline">
        {threadReviews.length === 0 && threadRuns.length === 0 && (
          <div className="thread-empty-state">
            <div className="thread-empty-head">
              <strong>{connected ? "Ready to audit" : "Browser checks ready"}</strong>
            </div>
            {connected ? <p>Pick a playbook below or ask a specific question, then run the audit.</p> : <>
              <p>
                {forensicCount > 0
                  ? `${forensicCount} automated item${forensicCount === 1 ? "" : "s"} flagged in Forensics. Inspect locally, connect Codex, Claude Code, or Antigravity, or copy a prompt.`
                  : "No automated arithmetic mismatches in this excerpt. Inspect the text in Forensics, connect Codex, Claude Code, or Antigravity, or copy a prompt."}
              </p>
              <div className="thread-empty-actions">
                <button type="button" className="run" onClick={onOpenForensics}>
                  {forensicCount > 0 ? `Inspect ${forensicCount} finding${forensicCount === 1 ? "" : "s"}` : "Open Forensics & Paper"}
                </button>
                <button type="button" onClick={onSetup}>Set up Codex, Claude, or Antigravity</button>
                <button type="button" className="run" onClick={copyManualPrompt}>
                  <CopyIcon size={13} />
                  {copiedPrompt ? "Prompt copied" : "Copy prompt"}
                </button>
              </div>
            </>}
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
                        No discrepancy reproduced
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
                          explained={session.decisions?.[findingKey(d)] === "explained"}
                          report={d}
                          text={session.text}
                          active={openDraftKey === dKey}
                          toggle={() =>
                            setOpenDraftKey(
                              openDraftKey === dKey ? null : dKey,
                            )
                          }
                          onJump={() => onJumpToQuote(d.excerpt)}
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
                    <small>Keep a finding, mark it explained or leave it undecided. Your decisions stay private.</small>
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
                      {r.rejectedDrafts.length > 1 ? "s" : ""} checked &amp;
                      ruled out by PubBug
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

        <div ref={timelineEndRef} />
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

        {connected && <div className="composer-playbooks">
          {PLAYBOOKS.slice(0, 7).map((pb) => (
            <button
              key={pb.id}
              type="button"
              className={
                playbook === pb.id ? "chip-btn active" : "chip-btn"
              }
              onClick={() => onPickPlaybook(pb.id)}
              title={pb.description}
            >
              <span>{pb.shortLabel}</span>
            </button>
          ))}
        </div>}

        {threadReviews.length === 0 && !question.trim() && (
          <div className="composer-starters" aria-label="Suggested checks">
            {(session.workflow === "presubmit"
              ? [
                  {
                    label: "Check counts & N",
                    prompt:
                      "Check all percentages, counts, and sample N across Abstract, Methods, and Tables before submission.",
                  },
                  {
                    label: "Check p-values & CIs",
                    prompt:
                      "Verify every reported test statistic and confidence interval and flag typos to fix before submission.",
                  },
                  {
                    label: "Check tables vs text",
                    prompt:
                      "Cross-check table numbers against main text statements and highlight any drift or rounding issues.",
                  },
                ]
              : session.workflow === "peer-review"
                ? [
                    {
                      label: "Draft referee notes",
                      prompt:
                        "Check key quantitative claims, test benign explanations first, and list constructive referee questions.",
                    },
                    {
                      label: "Check denominators",
                      prompt:
                        "Verify denominators, subgroup totals, and rounding across all reported tables.",
                    },
                    {
                      label: "Test benign explanations",
                      prompt:
                        "Check whether any apparent numeric discrepancy can be explained by weighting, exclusions, or adjusted models.",
                    },
                  ]
                : [
                    {
                      label: "Check stats & rounding",
                      prompt:
                        "Check reported statistics and percentages, and test benign explanations first.",
                    },
                    {
                      label: "Track sample N",
                      prompt:
                        "Verify sample sizes and degrees of freedom across Abstract, Methods, and Results.",
                    },
                    {
                      label: "Test benign explanations",
                      prompt:
                        "Search for benign explanations such as rounding, weighting, subgroup exclusions, or errata before flagging a discrepancy.",
                    },
                  ]
            ).map((starter) => (
              <button
                key={starter.label}
                type="button"
                className="chip-btn"
                onClick={() => onEditQuestion(starter.prompt)}
              >
                {starter.label}
              </button>
            ))}
          </div>
        )}

        <div className="composer-input-wrap">
          {slashMatches.length > 0 && (
            <div className="slash-popover" role="listbox">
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
          {mode === "Blind review" && <small>Blind review sends only the source and its metadata. Your draft and earlier reports stay here.</small>}
          <textarea
            rows={2}
            maxLength={1500}
            value={question}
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
              ? `Sends paper text to ${PROVIDER_NAMES[provider]} (${currentModelLabel}). Blind reviews omit prior reports.`
              : "Copy prompt to run in another AI tool, then import the JSON response."}
          </small>
          <div className="composer-foot-tools">
            <button
              type="button"
              className="chip-btn"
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
  explained,
  report,
  text,
  active,
  toggle,
  onJump,
  challengeLabel,
  canChallenge,
  onChallenge,
}: {
  explained: boolean;
  report: Draft;
  text: string;
  active: boolean;
  toggle: () => void;
  onJump: () => void;
  challengeLabel: string;
  canChallenge: boolean;
  onChallenge: () => void;
}) {
  const run = calculate(report.proof);
  const span = findQuoteSpan(text, report.excerpt);
  return (
    <div className="proof-card">
      <div className="proof-card-head">
        <span className="pill pill-retracted">
          <ShieldAlert size={12} />
          Arithmetic reproduced
        </span>
        <span className="pill pill-muted">{report.location}</span>
        <span className={span ? "pill pill-verified" : "pill pill-challenge"}>
          {span ? "Quote located" : "Check quote"}
        </span>
      </div>

      <div className="proof-math-grid">
        <div>
          <small>Formula</small>
          <code>{run.formula}</code>
        </div>
        <div>
          <small>Reported</small>
          <strong>
            {report.proof.operator} {report.proof.reported}
          </strong>
        </div>
        <div>
          <small>Computed</small>
          <strong className="computed-val">{run.result}</strong>
        </div>
      </div>

      <blockquote className="forensic-quote">{report.excerpt}</blockquote>
      <p className="proof-assumption">{report.assumption}</p>

      <div className="forensic-actions">
        <button type="button" className="chip-btn" disabled={!span} onClick={onJump}>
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
        <button type="button" className="run" disabled={explained || !span} onClick={toggle}>
          {explained ? "Explained in Findings" : active ? "Close editor" : "Review for submission"}
        </button>
      </div>

      {active && !explained && span && (
        <div className="inspector-inline-submit">
          <Submit initial={report} />
        </div>
      )}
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
