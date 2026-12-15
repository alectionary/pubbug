"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy as CopyIcon,
  Crosshair,
  GitBranch,
  Import,
  Layers,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  Square,
  Swords,
  Trash2,
  X,
} from "lucide-react";
import { calculate, type Draft } from "@/lib/proof";
import {
  MODEL_OPTIONS,
  PLAYBOOKS,
  findQuoteSpan,
  findingKey,
  getReviewDrafts,
  prompt as buildPrompt,
  type AuditThread,
  type PlaybookId,
  type Provider,
  type Review,
  type Session,
} from "@/lib/studio";
import { Submit } from "../Submit";

const PROVIDER_NAMES: Record<Provider, string> = {
  codex: "Codex",
  claude: "Claude Code",
};

export type ActiveRun = {
  id: string;
  sessionId: string;
  threadId: string;
  provider: Provider;
  model: string;
  mode: Review["mode"];
  playbook: PlaybookId;
  question: string;
  selection?: string;
  startedAt: number;
  log: string[];
  streamText: string;
};

function formatDuration(ms?: number) {
  if (!ms || ms < 100) return "";
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60000);
  const s = Math.round((ms % 60000) / 1000);
  return `${m}m ${s}s`;
}

function LiveElapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  return <span>{formatDuration(Math.max(100, now - since))}</span>;
}

export function ThreadView({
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
}: {
  session: Session;
  threads: AuditThread[];
  activeThreadId: string;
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
}) {
  const [openDraftKey, setOpenDraftKey] = useState<string | null>(null);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [showManualImport, setShowManualImport] = useState(false);
  const [manualText, setManualText] = useState("");
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const timelineEndRef = useRef<HTMLDivElement>(null);

  const connected = agents.codex || agents.claude;
  const bothConnected = agents.codex && agents.claude;
  const threadRuns = useMemo(
    () => activeRuns.filter((r) => r.threadId === activeThreadId),
    [activeRuns, activeThreadId],
  );
  const anyRunningOnThread = threadRuns.length > 0;
  const canRunNew = connected && (canParallel ? activeRuns.length < 4 : activeRuns.length === 0);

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
    const token = trimmed.split(/\s+/)[0].toLowerCase();
    if (trimmed.includes(" ")) return [];
    return PLAYBOOKS.filter(
      (p) => p.slash.startsWith(token) || p.id.startsWith(token.slice(1)),
    );
  }, [question]);

  const currentPlaybook =
    PLAYBOOKS.find((p) => p.id === playbook) || PLAYBOOKS[0];

  function copyManualPrompt() {
    const mode = threadReviews.length ? currentPlaybook.mode : "Audit";
    const text = buildPrompt(session, mode, question, threadReviews, {
      playbook,
      selection: attachedSelection || undefined,
    });
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedPrompt(true);
        setTimeout(() => setCopiedPrompt(false), 2500);
      })
      .catch(() => {});
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      if (!canRunNew) return;
      if (session.reviews.length === 0) {
        onStartRun("Audit");
      } else if (question.trim()) {
        onStartRun("Follow-up");
      } else {
        onStartRun("Challenge");
      }
    }
  }

  const currentModelLabel =
    MODEL_OPTIONS[provider].find((m) => m.value === model)?.label ||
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
            const isRunning = activeRuns.some((r) => r.threadId === t.id);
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
        {bothConnected && canParallel && (
          <button
            type="button"
            className="chip-btn active dual-btn"
            disabled={!canRunNew}
            onClick={onDualBlind}
            title="Spawn parallel blind audits on Codex and Claude Code simultaneously"
          >
            <Layers size={13} />
            <span>Dual-blind race</span>
          </button>
        )}
      </div>

      <div className="studio-paper-banner">
        <div className="studio-paper-banner-main">
          <h2>{session.title}</h2>
          <div className="studio-paper-meta-row">
            {session.doi && <code>{session.doi}</code>}
            {session.isRetracted && (
              <span className="pill pill-retracted">Retracted</span>
            )}
            {session.existing.length > 0 && (
              <span className="pill pill-challenge">
                {session.existing.length} existing PCVE
                {session.existing.length > 1 ? "s" : ""}
              </span>
            )}
            <span>{session.text.length.toLocaleString()} chars</span>
          </div>
        </div>
      </div>

      <div className="studio-timeline">
        {threadReviews.length === 0 && threadRuns.length === 0 && (
          <div className="thread-empty-state">
            <div className="thread-empty-head">
              <Sparkles size={18} />
              <strong>Ready to audit this paper</strong>
            </div>
            <p>
              Pick an audit playbook below, select any passage in the Paper
              reader, or launch a{" "}
              {bothConnected
                ? "parallel Codex + Claude dual-blind audit"
                : "full forensic audit"}
              . PubBug recalculates proposed findings. Check the quote and assumptions in Findings before submitting.
            </p>
            <div className="starter-grid">
              {PLAYBOOKS.slice(0, 4).map((pb) => (
                <button
                  key={pb.id}
                  type="button"
                  className="starter-card"
                  onClick={() => {
                    onPickPlaybook(pb.id);
                    if (canRunNew) {
                      onStartRun(pb.mode, { playbook: pb.id });
                    }
                  }}
                >
                  <div className="starter-card-top">
                    <code>{pb.slash}</code>
                    <span>{pb.shortLabel}</span>
                  </div>
                  <small>{pb.description}</small>
                </button>
              ))}
            </div>
          </div>
        )}

        {threadReviews.map((r, idx) => {
          const drafts = getReviewDrafts(r);
          const otherProvider: Provider =
            r.provider === "codex" ? "claude" : "codex";
          const canChallengeOther = agents[otherProvider];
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
                            canChallengeOther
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
                  <p className="turn-limitations">{r.limitations}</p>
                )}

                {r.rejectedDrafts && r.rejectedDrafts.length > 0 && (
                  <details className="turn-rejected">
                    <summary>
                      {r.rejectedDrafts.length} candidate calculation
                      {r.rejectedDrafts.length > 1 ? "s" : ""} checked &amp;
                      ruled out by PubBug
                    </summary>
                    <ul>
                      {r.rejectedDrafts.map((rej, rIdx) => (
                        <li key={rIdx}>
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
                {run.log.map((line, i) => (
                  <small key={i}>{line}</small>
                ))}
              </div>
              {run.streamText && (
                <pre className="studio-stream-preview">
                  {run.streamText.slice(-1400)}
                </pre>
              )}
            </div>
          </article>
        ))}

        <div ref={timelineEndRef} />
      </div>

      <section className="studio-composer">
        {attachedSelection && (
          <div className="composer-attachment">
            <span>
              Attached excerpt: “{attachedSelection.slice(0, 110)}
              {attachedSelection.length > 110 ? "…" : ""}”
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

        <div className="composer-playbooks">
          {PLAYBOOKS.slice(0, 5).map((pb) => (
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
        </div>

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
          <textarea
            rows={2}
            maxLength={1500}
            value={question}
            onChange={(e) => onEditQuestion(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              session.reviews.length
                ? "Ask a follow-up, paste a table row to check, or type / for playbooks… (⌘↵ to run)"
                : "Optional audit focus (e.g. 'Check denominators in Table 2') or type / for playbooks…"
            }
          />
        </div>

        <div className="studio-composer-bar">
          <div className="studio-controls">
            <select
              aria-label="Agent"
              value={provider}
              disabled={!connected}
              onChange={(e) => onPickProvider(e.target.value as Provider)}
            >
              {(["codex", "claude"] as const).map((key) => (
                <option key={key} value={key} disabled={!agents[key]}>
                  {PROVIDER_NAMES[key]}
                  {agents[key] ? "" : " · disconnected"}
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
                {MODEL_OPTIONS[provider].map((opt) => (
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
            ) : session.reviews.length ? (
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
                  disabled={!canRunNew || !question.trim()}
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
        </div>

        <div className="composer-foot">
          <small>
            {connected
              ? `Sends paper text to local ${PROVIDER_NAMES[provider]} (${currentModelLabel}). Blind reviews omit prior threads.`
              : "No companion connected — run deterministic Forensics/Calc now, or copy the prompt to run in any AI and import the JSON result."}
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
                    session.reviews.length ? "Follow-up" : "Audit",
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
        <button type="button" className="run" disabled={explained} onClick={toggle}>
          {explained ? "Explained in Findings" : active ? "Close editor" : "Review for submission"}
        </button>
      </div>

      {active && !explained && (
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
