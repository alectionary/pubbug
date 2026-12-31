"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  FileText,
  KeyRound,
  Plug,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
} from "lucide-react";
import { compareFlags } from "@/lib/domain/revision-check";
import { limit, readPages } from "@/app/notebook/read-pages";
import type { inspect } from "@/app/notebook/check";
import {
  BYOK_PROVIDERS,
  getByokMeta,
  loadByokConfigs,
  removeByokConfig,
  runByokStream,
  saveByokConfig,
  testByokConnection,
  type ByokConfig,
  type ByokProvider,
} from "@/lib/byok";
import {
  AUDIT_FOCUSES,
  buildPrivateManuscriptPrompt,
  CUSTODY_DESCRIPTIONS,
  exportPrivateReview,
  parsePrivateAiAudit,
  PRIVATE_MANUSCRIPT_AI_CHAR_LIMIT,
  type AuditFocusId,
  type ExecutionLane,
  type PrivateAiAuditResult,
} from "@/lib/domain/private-audit";
import { PassedChecks } from "./PassedChecks";
import { Replay } from "@/components/Replay";
import { Copy } from "@/components/CopyButton";
import { useReviewBaseline } from "./useReviewBaseline";
import s from "./ManuscriptChecker.module.css";

const NOTE_FIELDS = [
  "Claim and source location",
  "Methods, controls and exclusions",
  "Alternative explanations and uncertainty",
  "Questions for the authors",
] as const;

const SAMPLE =
  "Results\n3 of 8 (75.0%) participants responded. In the control group, 2 of 8 (25.0%) responded.\nThe test gave t(28) = 1.20, p = .004.";

const LIMITS_NOTE =
  "Local checks scan readable text and standard statistical patterns. AI review compares sections and replays proposed math in PubBug’s calculator. Verify every flag against raw data and figures.";

const NOTEBOOK_BASELINE_KEY = "pubbug.notebook.baseline.v1";

type DeterministicResult = ReturnType<typeof inspect>;

async function runLocalInspect(pages: string[], pdf: boolean): Promise<DeterministicResult> {
  const { inspect } = await import("@/app/notebook/check");
  return inspect(pages, pdf);
}

type SavedBaseline = {
  label: string;
  keys: string[];
  matches: number;
  flagCount: number;
  savedAt: string;
};

function fingerprint(value: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

function flagKeys(result: DeterministicResult) {
  return result.flags.map((f) => fingerprint(JSON.stringify([f.label, f.quote, f.reason])));
}

function readSavedBaseline(): SavedBaseline | undefined {
  try {
    const raw = localStorage.getItem(NOTEBOOK_BASELINE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<SavedBaseline>;
    if (
      !parsed ||
      typeof parsed.label !== "string" ||
      !Array.isArray(parsed.keys) ||
      !parsed.keys.every((k) => typeof k === "string") ||
      typeof parsed.matches !== "number" ||
      typeof parsed.flagCount !== "number" ||
      typeof parsed.savedAt !== "string"
    ) {
      return undefined;
    }
    return {
      label: parsed.label,
      keys: parsed.keys,
      matches: parsed.matches,
      flagCount: parsed.flagCount,
      savedAt: parsed.savedAt,
    };
  } catch {
    return undefined;
  }
}

function Findings({
  added,
  items,
  isMatch = false,
}: {
  added?: boolean[] | undefined;
  items: DeterministicResult["flags"];
  isMatch?: boolean;
}) {
  return items.map(({ label, quote, reason, advice, where }, index) => (
    <article
      className={isMatch ? `${s.findingCard} ${s.findingMatch}` : s.findingCard}
      key={JSON.stringify([where, label, quote, reason])}
    >
      <strong className={s.findingHeader}>
        {where} · {label}
        {added && (added[index] ? " · New" : " · Repeated")}
      </strong>
      <blockquote className={s.findingQuote}>{quote}</blockquote>
      <p>{reason}</p>
      <small>{advice}</small>
    </article>
  ));
}

function verdictBadge(verdict: PrivateAiAuditResult["verdict"]): {
  label: string;
  className: string;
} {
  if (verdict === "issues_found") {
    return { label: "Issues to check before submitting", className: "pill pill-warn" };
  }
  if (verdict === "clean") {
    return { label: "No mismatches flagged", className: "pill pill-verified" };
  }
  return { label: "Needs your review", className: "pill pill-muted" };
}

export function ManuscriptChecker() {
  const [text, setText] = useState("");
  const [pdfPages, setPdfPages] = useState<string[] | null>(null);
  const [pdfName, setPdfName] = useState("");
  const [notes, setNotes] = useState<string[]>(() => NOTE_FIELDS.map(() => ""));
  const [result, setResult] = useState<DeterministicResult>();
  const { baseline, baselineError, savedInBrowser, storeBaseline, forgetBaseline } =
    useReviewBaseline(NOTEBOOK_BASELINE_KEY, readSavedBaseline);
  const delta = baseline && result ? compareFlags(baseline.keys, flagKeys(result)) : undefined;
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const connectExcerpt = useCallback((element: HTMLTextAreaElement | null) => {
    textareaRef.current = element;
    if (element?.value) setText(element.value);
  }, []);

  const [lane, setLane] = useState<ExecutionLane>("companion");
  const [reviewId, setReviewId] = useState("");
  const [reply, setReply] = useState("");

  useEffect(() => {
    if (!baseline || result || busy || pdfPages || !text.trim() || text.length > limit) return;
    let active = true;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const review = await runLocalInspect([text], false);
          if (active) setResult(review);
        } catch {}
      })();
    }, 700);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [baseline, result, busy, pdfPages, text]);

  function resetAgent() {
    setAiAudit(null);
    setAiError("");
    setConfirmed(false);
    setReply("");
    setReviewId("");
  }

  const [focus, setFocus] = useState<AuditFocusId>("presubmit");
  const [customQuestion, setCustomQuestion] = useState("");

  const [byokConfigs, setByokConfigs] = useState<Partial<Record<ByokProvider, ByokConfig>>>({});
  const [byokHydrated, setByokHydrated] = useState(false);
  const [apiProvider, setApiProvider] = useState<ByokProvider>("openai");
  const [apiKey, setApiKey] = useState("");
  const [apiModel, setApiModel] = useState(getByokMeta("openai").defaultModel);
  const [apiBaseUrl, setApiBaseUrl] = useState("");
  const [apiPersist, setApiPersist] = useState(false);
  const [apiTesting, setApiTesting] = useState(false);
  const [apiStatus, setApiStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [showKeyEditor, setShowKeyEditor] = useState(false);

  const [companionState, setCompanionState] = useState<
    "idle" | "checking" | "online" | "offline"
  >("idle");
  const [companionVersion, setCompanionVersion] = useState<number | null>(null);

  const [aiRunning, setAiRunning] = useState(false);
  const [aiProgress, setAiProgress] = useState("");
  const [aiError, setAiError] = useState("");
  const [aiAudit, setAiAudit] = useState<PrivateAiAuditResult | null>(null);
  const [dragging, setDragging] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      await Promise.resolve();
      if (!active) return;
      const saved = loadByokConfigs();
      setByokConfigs(saved);
      setByokHydrated(true);
      const firstConfigured = BYOK_PROVIDERS.find((p) => Boolean(saved[p.id]));
      if (firstConfigured) {
        const cfg = saved[firstConfigured.id];
        setApiProvider(firstConfigured.id);
        setApiKey(cfg?.apiKey || "");
        setApiModel(cfg?.model || firstConfigured.defaultModel);
        setApiBaseUrl(cfg?.baseUrl || firstConfigured.defaultBaseUrl || "");
        setApiPersist(cfg?.persist ?? false);
      }
    };
    void hydrate();
    return () => {
      active = false;
    };
  }, []);

  const manuscriptSourceText = pdfPages ? pdfPages.join("\n\n") : text;
  const hasManuscript = Boolean(manuscriptSourceText.trim());
  const activeMeta = getByokMeta(apiProvider);
  const activeByok = byokHydrated ? byokConfigs[apiProvider] : undefined;

  function switchLane(next: ExecutionLane) {
    setConfirmed(false);
    setLane(next);
    setAiError("");
  }

  function changeText(value: string) {
    resetAgent();
    setText(value);
    setPdfPages(null);
    setPdfName("");
    setResult(undefined);
    setAiAudit(null);
    setError("");
    setAiError("");
  }

  async function openPdf(file: File) {
    setConfirmed(false);
    setBusy("Opening PDF…");
    setError("");
    try {
      const pages = await readPages(file, setBusy);
      const review = await runLocalInspect(pages, true);
      resetAgent();
      setNotes(NOTE_FIELDS.map(() => ""));
      setText("");
      setPdfPages(pages);
      setPdfName(file.name);
      setResult(review);
      setCustomQuestion("");
    } catch (e) {
      const reason =
        e instanceof Error && /^(Choose a PDF|This PDF has|No readable text)/.test(e.message)
          ? e.message
          : "Couldn’t open this PDF. Try an unlocked copy or paste the text.";
      setError(hasManuscript ? `${reason} Your current draft and review are unchanged.` : reason);
    } finally {
      setBusy("");
    }
  }

  function selectApiProvider(next: ByokProvider) {
    setConfirmed(false);
    setApiProvider(next);
    const saved = byokConfigs[next];
    const nextMeta = getByokMeta(next);
    setApiKey(saved?.apiKey || "");
    setApiModel(saved?.model || nextMeta.defaultModel);
    setApiBaseUrl(saved?.baseUrl || nextMeta.defaultBaseUrl || "");
    setApiPersist(saved?.persist ?? false);
    setApiStatus(null);
    setShowKeyEditor(!saved);
  }

  async function handleSaveByok(testFirst: boolean) {
    setApiStatus(null);
    const config: ByokConfig = {
      provider: apiProvider,
      apiKey: apiKey.trim(),
      model: apiModel.trim() || activeMeta.defaultModel,
      ...(apiProvider === "custom"
        ? { baseUrl: apiBaseUrl.trim() || activeMeta.defaultBaseUrl }
        : {}),
      persist: apiPersist,
    };
    if (activeMeta.requiresKey && !config.apiKey) {
      setApiStatus({
        kind: "err",
        text: `Enter your ${activeMeta.label} key first.`,
      });
      return;
    }
    if (testFirst) {
      setApiTesting(true);
      const check = await testByokConnection(config);
      setApiTesting(false);
      if (!check.ok) {
        setApiStatus({ kind: "err", text: check.error });
        return;
      }
      setByokConfigs(saveByokConfig(config));
      setShowKeyEditor(false);
      setApiStatus({
        kind: "ok",
        text: `Connected directly to ${activeMeta.label} (${check.model}).`,
      });
      return;
    }
    setByokConfigs(saveByokConfig(config));
    setShowKeyEditor(false);
    setApiStatus({
      kind: "ok",
      text: `Saved ${activeMeta.label} (${config.model}) in this browser.`,
    });
  }

  function handleRemoveByok(provider: ByokProvider) {
    setConfirmed(false);
    const next = removeByokConfig(provider);
    setByokConfigs(next);
    if (provider === apiProvider) {
      setApiKey("");
      setShowKeyEditor(true);
    }
    setApiStatus(null);
  }

  async function ensureDeterministicScan(): Promise<DeterministicResult | undefined> {
    if (result) return result;
    if (pdfPages) {
      const scan = await runLocalInspect(pdfPages, true);
      setResult(scan);
      return scan;
    }
    if (text.trim()) {
      const scan = await runLocalInspect([text], false);
      setResult(scan);
      return scan;
    }
    return undefined;
  }

  async function runCheckLocally(override?: string) {
    setBusy("Checking locally…");
    setError("");
    try {
      const review = override !== undefined
        ? await runLocalInspect([override], false)
        : pdfPages
          ? await runLocalInspect(pdfPages, true)
          : await runLocalInspect([text], false);
      if (override !== undefined) setText(override);
      setResult(review);
    } catch {
      setError("Could not load local checks. Reload the page and try again.");
    } finally {
      setBusy("");
    }
  }

  async function runByokAudit() {
    if (!hasManuscript) {
      setAiError("Upload a PDF or paste your manuscript text above first.");
      return;
    }
    const config: ByokConfig = {
      provider: apiProvider,
      apiKey: apiKey.trim(),
      model: apiModel.trim() || activeMeta.defaultModel,
      ...(apiProvider === "custom"
        ? { baseUrl: apiBaseUrl.trim() || activeMeta.defaultBaseUrl }
        : {}),
      persist: apiPersist,
    };
    if (activeMeta.requiresKey && !config.apiKey) {
      setShowKeyEditor(true);
      setAiError(
        `Add your ${activeMeta.label} key below to run the review straight from your browser.`,
      );
      return;
    }
    if (!confirmed) return;
    setConfirmed(false);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setAiAudit(null);
    setAiRunning(true);
    setAiError("");
    setAiProgress("Checking locally…");
    const started = Date.now();

    try {
      const preScan = await ensureDeterministicScan();
      if (controller.signal.aborted) return;
      const promptText = buildPrivateManuscriptPrompt({
        manuscriptText: manuscriptSourceText,
        focus,
        preScanFlags: preScan?.flags.map((f) => ({
          where: f.where,
          label: f.label,
          quote: f.quote,
          reason: f.reason,
        })),
        contextGuardrails: preScan?.context.map((c) => c.advice),
        customQuestion,
      });
      setAiProgress(`Connecting directly to ${activeMeta.label}…`);
      const raw = await runByokStream(
        config,
        promptText,
        {
          onProgress: (msg) => setAiProgress(msg),
          onDelta: () => {},
        },
        controller.signal,
      );
      const parsed = parsePrivateAiAudit(raw, {
        strict: true,
        manuscriptText: manuscriptSourceText,
        custodyClass: "user-managed-ai",
        providerLabel: `${activeMeta.label} (direct from browser)`,
        modelsUsed: [config.model || activeMeta.defaultModel],
        focus,
        durationMs: Date.now() - started,
      });
      setAiAudit(parsed);
      setAiProgress("");
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : "Private AI review could not complete.",
      );
    } finally {
      setAiRunning(false);
      setAiProgress("");
    }
  }

  async function detectLocalCompanion() {
    setCompanionState("checking");
    try {
      const res = await fetch("http://127.0.0.1:3976/status", {
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) {
        setCompanionState("offline");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { version?: number };
      setCompanionVersion(typeof data.version === "number" ? data.version : null);
      setCompanionState("online");
    } catch {
      setCompanionState("offline");
    }
  }

  function downloadReview() {
    const content = exportPrivateReview({
      limits: LIMITS_NOTE,
      deterministic: result,
      aiAudit: aiAudit ?? undefined,
      noteFields: NOTE_FIELDS,
      notes,
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([content], { type: "text/plain;charset=utf-8" }),
    );
    link.download = "private-review.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  function saveBaselineForNextDraft(scan: DeterministicResult) {
    const next: SavedBaseline = {
      label: pdfPages ? "PDF draft" : "Pasted draft",
      keys: flagKeys(scan),
      matches: scan.matches.length,
      flagCount: scan.flags.length,
      savedAt: new Date().toISOString(),
    };
    storeBaseline(next);
  }

  const tooLong = manuscriptSourceText.length > PRIVATE_MANUSCRIPT_AI_CHAR_LIMIT;
  useEffect(() => {
    if (lane !== "companion" || !hasManuscript || result || busy || aiRunning || tooLong) return;
    if (!pdfPages && text.length > limit) return;
    let active = true;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const scan = pdfPages
            ? await runLocalInspect(pdfPages, true)
            : await runLocalInspect([text], false);
          if (active) setResult(scan);
        } catch {}
      })();
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [lane, hasManuscript, result, busy, aiRunning, tooLong, pdfPages, text]);
  const canClear = Boolean(
    text || pdfPages || result || aiAudit || customQuestion || reply || notes.some(Boolean) || apiKey,
  );

  return (
    <div className={`manuscript ${s.page}`}>
      <nav className={s.breadcrumb} aria-label="Breadcrumb">
        <a href="/tools">Tools</a>
        <span aria-hidden="true">/</span>
        <span className={s.breadcrumbCurrent}>Private manuscript check</span>
      </nav>

      <div className={s.header}>
        <div className={s.privacyRow}>
          <div className={s.privacyPill}>
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Nothing you check here is published.</span>
            <span className={s.privacySep}>· Local in this tab</span>
          </div>
          <button
            type="button"
            className={s.privacyToggle}
            aria-expanded={privacyOpen}
            aria-controls="manuscript-privacy-panel"
            onClick={() => setPrivacyOpen((open) => !open)}
          >
            <span>Who can see my draft?</span>
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={privacyOpen ? s.chevronOpen : s.chevron}
            />
          </button>
        </div>

        {privacyOpen && (
          <aside
            id="manuscript-privacy-panel"
            className={s.privacyPanel}
            aria-label="Manuscript privacy"
          >
            <div className={s.privacyPanelItem}>
              <strong>Local check</strong>
              <p>Runs in your browser. Nothing goes to PubBug or any AI provider.</p>
            </div>
            <div className={s.privacyPanelItem}>
              <strong>Your agent</strong>
              <p>Copying places draft text on your clipboard; pasting into a chat subjects it to that service’s policy. PubBug verifies the reply locally.</p>
            </div>
            <div className={s.privacyPanelItem}>
              <strong>Optional AI review</strong>
              <p>Sends text directly from your browser to your chosen provider or local model only after you consent. Share only material you may send.</p>
            </div>
            <div className={s.privacyPanelItem}>
              <strong>When you finish</strong>
              <p>Clear draft removes the draft, question, results, notes and unsaved key from this tab. Use Forget baseline to remove a saved comparison. Delete saved keys in model settings.</p>
            </div>
          </aside>
        )}

        <h1 className={s.title}>Catch mistakes before you publish</h1>
        <p className={s.lead}>
          Check a PDF or pasted results in your browser, and compare flags across drafts.
        </p>
      </div>

      <article className={s.commandCard}>
        <div className={s.commandBody}>
          <div
            onDragEnter={(e) => {
              e.preventDefault();
              if (!busy && !aiRunning) setDragging(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!busy && !aiRunning) setDragging(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (busy || aiRunning) return;
              const file = e.dataTransfer.files?.[0];
              if (file) void openPdf(file);
            }}
          >
            <label className={dragging ? `${s.dropzone} ${s.dropActive}` : s.dropzone}>
              <input
                ref={pdfInputRef}
                className={s.dropzoneInput}
                type="file"
                aria-describedby={error ? "manuscript-error" : undefined}
                accept=".pdf,application/pdf"
                disabled={Boolean(busy) || aiRunning}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void openPdf(file);
                }}
              />
              <span className={s.dropzoneMain}>
                <span className={pdfName ? `${s.dropzoneIcon} ${s.dropzoneIconLoaded}` : s.dropzoneIcon}>
                  <FileText size={18} aria-hidden="true" />
                </span>
                <span className={s.dropzoneCopy}>
                  <span className={s.dropzoneTitle}>
                    {pdfName
                      ? `${pdfName} (${pdfPages?.length ?? 0} ${pdfPages?.length === 1 ? "page" : "pages"})`
                      : "Drop or choose a manuscript PDF · up to 30 MB"}
                  </span>
                  <span className={s.dropzoneSub}>
                    {pdfName
                      ? "Loaded in this browser · Drop or select another PDF"
                      : "Read in this browser · No file upload"}
                  </span>
                </span>
              </span>
              <span className={s.selectPdfPill} aria-hidden="true">
                {pdfName ? "Replace PDF" : "Select PDF"}
              </span>
            </label>
          </div>

          {(notes.some(Boolean) || aiAudit || customQuestion || reply) && (
            <p className={s.statusRow}>
              A new PDF starts a fresh review and clears the notes and question.
              {notes.some(Boolean) && " Download the review first to keep your notes."}
            </p>
          )}
          {busy && (
            <p className={s.statusRow} role="status">{busy}</p>
          )}
          {error && (
            <p className={s.errorRow} id="manuscript-error" role="alert">{error}</p>
          )}
          <div className={s.divider} aria-hidden="true">
            <span>or paste manuscript text or tables</span>
          </div>

          <label htmlFor="manuscript-excerpt" className={s.srOnly}>
            Results excerpt
          </label>
          <textarea
            id="manuscript-excerpt"
            ref={connectExcerpt}
            className={s.textarea}
            rows={5}
            disabled={Boolean(busy) || aiRunning}
            spellCheck={false}
            autoComplete="off"
            value={text}
            placeholder="Paste Abstract, Results, or Tables. Example: 3 of 8 (75.0%), t(28) = 1.20, p = .004"
            onKeyDown={(e) => {
              if (
                (e.metaKey || e.ctrlKey) &&
                e.key === "Enter" &&
                !busy &&
                !aiRunning &&
                hasManuscript &&
                text.length <= limit
              ) {
                e.preventDefault();
                void runCheckLocally();
              }
            }}
            onChange={(e) => {
              changeText(e.target.value);
            }}
          />

          {baseline && (
            <div className={s.baselineBanner} role="status">
              <strong>
                {savedInBrowser ? `Baseline saved in this browser on ${baseline.savedAt.slice(0, 10)}` : "Baseline in this tab only"} · {baseline.flagCount}{" "}
                {baseline.flagCount === 1 ? "flag" : "flags"} · {baseline.matches}{" "}
                {baseline.matches === 1 ? "calculation" : "calculations"} matched
              </strong>
              <p>The comparison keeps the date, input type, counts and flag fingerprints. Clearing the draft leaves the comparison in place. No manuscript text is saved.</p>
              <div className={s.baselineActions}>
                <button
                  type="button"
                  className={s.secondaryBtn}
                  disabled={Boolean(busy) || aiRunning}
                  onClick={() => {
                    if (pdfPages) {
                      pdfInputRef.current?.click();
                      return;
                    }
                    textareaRef.current?.focus();
                    textareaRef.current?.select();
                  }}
                >
                  {pdfPages ? "Choose next PDF" : text ? "Select text for replacement" : "Enter next draft"}
                </button>
                <button type="button" className={s.secondaryBtn} onClick={forgetBaseline}>
                  Forget baseline
                </button>
              </div>
            </div>
          )}

          {baselineError && (
            <p className={s.errorRow} role="alert">
              {baselineError}
            </p>
          )}
          {text.length > limit && (
            <p className={s.errorRow} role="alert">
              Paste up to {limit.toLocaleString("en")} characters at a time.
            </p>
          )}
        </div>

        <div className={s.commandFooter}>
          <div className={s.footerLeft}>
            <button
              type="button"
              className={s.primaryBtn}
              disabled={Boolean(busy) || aiRunning || !hasManuscript || text.length > limit}
              onClick={() => void runCheckLocally()}
            >
              Check locally
            </button>
            {!baseline && !text && !pdfPages && !result && (
              <button
                type="button"
                className={s.secondaryBtn}
                disabled={Boolean(busy) || aiRunning}
                onClick={() => void runCheckLocally(SAMPLE)}
              >
                Try an example
              </button>
            )}
            <button
              type="button"
              className={s.ghostBtn}
              disabled={Boolean(busy) || aiRunning || !canClear}
              onClick={() => {
                setCustomQuestion("");
                changeText("");
                selectApiProvider(apiProvider);
                setLane("companion");
                setNotes(NOTE_FIELDS.map(() => ""));
              }}
            >
              Clear draft
            </button>
          </div>
          <div className={s.footerLinks}>
            <a className={s.footerLink} href="/author-review">
              Full manuscript review <span aria-hidden="true">→</span>
            </a>
            <a className={s.footerLink} href="/ci">
              GitHub Actions CI <span aria-hidden="true">→</span>
            </a>
          </div>
        </div>
      </article>

      <p className={s.cardFootnote}>
        Local checks cover counts, percentages, confidence intervals, p-values, means, classifier metrics, and wording.{" "}
        <a href="/lab?lens=sheet">Check spreadsheets or figures in Forensic Lab</a>.
      </p>

      {result && (
        <section className={s.resultsSection} aria-label="Private results">
          {result.flags.length > 0 ? (
            <h2 className={s.resultsHeading} role="status">
              {result.flags.length} {result.flags.length === 1 ? "flag" : "flags"} to review
            </h2>
          ) : (
            <PassedChecks
              review={result}
              flags={0}
              heading="h2"
              limit={
                result.missingPages
                  ? "Some PDF pages had no readable text."
                  : result.context.length
                    ? "Check the assumptions below before relying on these matches."
                    : undefined
              }
            />
          )}
          <p className={s.resultsLead}>
            {result.coverage} {result.flags.length > 0 && LIMITS_NOTE}
          </p>
          {result.context.map((c) => (
            <p className="notice" key={c.id}>
              {c.advice}
            </p>
          ))}
          {delta && baseline && (
            <div className="notice" role="status">
              <strong>
                {delta.fresh} new · {delta.repeated} repeated · {delta.missing} no longer detected
              </strong>
              <p>
                Matching calculations changed from {baseline.matches} to {result.matches.length}. Rewording or deleting text can clear a flag; verify the underlying numbers before marking it resolved.
              </p>
            </div>
          )}
          <div className={s.actionRow}>
            <button
              type="button"
              className={s.secondaryBtn}
              disabled={Boolean(busy)}
              onClick={() => saveBaselineForNextDraft(result)}
            >
              {baseline ? "Update baseline for next draft" : "Save baseline for next draft"}
            </button>
            <a className={s.secondaryBtn} href="/author-review">
              Review full manuscript
            </a>
            <a className={s.secondaryBtn} href="/screen">
              Screen references
            </a>
            <a className={s.secondaryBtn} href="/lab?lens=sheet">
              Check spreadsheets &amp; figures
            </a>
          </div>
          <Findings items={result.flags} added={delta?.added} />
          {Boolean(result.matches.length) && (
            <details className={s.disclosure}>
              <summary>Matching calculations ({result.matches.length})</summary>
              <div className={s.disclosureBody}>
                <Findings items={result.matches} isMatch />
              </div>
            </details>
          )}
        </section>
      )}

      <section className={s.aiCard} aria-label="AI manuscript review">
        <div className={s.aiHead}>
          <h2>Optional AI review</h2>
          <p>
            PubBug replays supported arithmetic; verify inputs and assumptions against your source data.
          </p>
        </div>

        <div
          className={`custody-lane-grid ${s.laneGrid}`}
          role="tablist"
          aria-label="Choose how to review your draft"
        >
          <button
            type="button"
            role="tab"
            aria-selected={lane === "companion"}
            className={lane === "companion" ? `${s.laneBtn} ${s.laneBtnActive}` : s.laneBtn}
            onClick={() => switchLane("companion")}
          >
            <span className={s.laneTitle}>
              <Plug size={14} aria-hidden="true" /> Use your agent
            </span>
            <small>Copy a review request · No API key needed</small>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={lane === "byok"}
            className={lane === "byok" ? `${s.laneBtn} ${s.laneBtnActive}` : s.laneBtn}
            onClick={() => switchLane("byok")}
          >
            <span className={s.laneTitle}>
              <KeyRound size={14} aria-hidden="true" /> Your own AI key or local model
            </span>
            <small>Connect directly · Local models need no key</small>
          </button>
        </div>

        <div className={s.focusBar}>
          <span className={s.focusLabel}>Review focus</span>
          <div className={s.chipRow}>
            {AUDIT_FOCUSES.map((item) => (
              <button
                key={item.id}
                disabled={aiRunning || Boolean(busy)}
                type="button"
                className={focus === item.id ? "chip-btn active" : "chip-btn"}
                onClick={() => {
                  resetAgent();
                  setFocus(item.id);
                }}
              >
                {item.shortLabel}
              </button>
            ))}
          </div>
          <label className={s.questionLabel}>
            Optional focus question for the AI
            <input
              className={s.questionInput}
              type="text"
              disabled={aiRunning || Boolean(busy)}
              value={customQuestion}
              spellCheck={false}
              autoComplete="off"
              maxLength={500}
              placeholder="e.g. Check whether Table 2 denominators match the Abstract and CONSORT flow"
              onChange={(e) => {
                resetAgent();
                setCustomQuestion(e.target.value);
              }}
            />
          </label>
        </div>

        {tooLong && (
          <p className={s.errorRow} role="alert">
            AI reviews cover up to 200,000 characters. Paste a shorter section to review.
          </p>
        )}

        {lane === "byok" && (
          <div className={s.laneBody}>
            <p className={s.inlineNotice}>
              <ShieldCheck size={15} aria-hidden="true" />
              <span>
                <b>Direct from your browser.</b> PubBug never sees your draft or key. Run once or save settings on this device; provider rates apply.
              </span>
            </p>

            <div className={s.chipRow}>
              {BYOK_PROVIDERS.map((p) => {
                const configured = Boolean(byokConfigs[p.id]);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={apiProvider === p.id ? "chip-btn active" : "chip-btn"}
                    onClick={() => selectApiProvider(p.id)}
                  >
                    {configured && <Check size={12} aria-hidden="true" />}
                    {p.shortLabel}
                  </button>
                );
              })}
            </div>

            {activeByok && !showKeyEditor ? (
              <div className="byok-ready-row">
                <span className="pill pill-verified">
                  {activeMeta.shortLabel} · {activeByok.model}
                </span>
                <small>{activeByok.persist ? "Saved on device" : "This tab only"}</small>
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => {
                    setConfirmed(false);
                    setShowKeyEditor(true);
                  }}
                >
                  Edit key / model
                </button>
                <button
                  type="button"
                  className="chip-btn danger-chip"
                  onClick={() => handleRemoveByok(apiProvider)}
                >
                  <Trash2 size={11} aria-hidden="true" /> Remove
                </button>
              </div>
            ) : (
              <div className={`byok-form ${s.byokForm}`}>
                {apiProvider === "custom" && (
                  <label>
                    OpenAI-compatible base URL
                    <input
                      type="url"
                      value={apiBaseUrl}
                      onChange={(e) => {
                        setConfirmed(false);
                        setApiBaseUrl(e.target.value);
                      }}
                      placeholder="http://127.0.0.1:11434/v1"
                    />
                  </label>
                )}
                <label>
                  {activeMeta.requiresKey
                    ? `${activeMeta.label} key`
                    : "API key (optional for Ollama)"}
                  <input
                    type="password"
                    autoComplete="off"
                    value={apiKey}
                    onChange={(e) => {
                      setConfirmed(false);
                      setApiKey(e.target.value);
                    }}
                    placeholder={activeMeta.keyPlaceholder}
                  />
                  <small>{activeMeta.keyHint}</small>
                </label>
                <label>
                  Model
                  <input
                    list={`private-byok-models-${apiProvider}`}
                    value={apiModel}
                    onChange={(e) => {
                      setConfirmed(false);
                      setApiModel(e.target.value);
                    }}
                    placeholder={activeMeta.defaultModel}
                  />
                  <datalist id={`private-byok-models-${apiProvider}`}>
                    {activeMeta.models.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </datalist>
                </label>
                <label className="byok-remember">
                  <input
                    type="checkbox"
                    checked={apiPersist}
                    onChange={(e) => setApiPersist(e.target.checked)}
                  />
                  <span>Keep saved settings on this device after closing the tab</span>
                </label>
                <div className={s.actionRow}>
                  <button
                    type="button"
                    className={s.secondaryBtn}
                    disabled={apiTesting}
                    onClick={() => void handleSaveByok(true)}
                  >
                    {apiTesting ? "Testing…" : `Test & save ${activeMeta.shortLabel}`}
                  </button>
                  <button
                    type="button"
                    className={s.secondaryBtn}
                    disabled={apiTesting}
                    onClick={() => void handleSaveByok(false)}
                  >
                    Save settings
                  </button>
                </div>
                {apiStatus && (
                  <p
                    role="status"
                    className={apiStatus.kind === "err" ? "notice" : "byok-ok-note"}
                  >
                    {apiStatus.text}
                  </p>
                )}
              </div>
            )}

            {hasManuscript && (
              <label className={s.consentRow}>
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={aiRunning || Boolean(busy)}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                <span>
                  I agree to send draft text, scan findings and my question to{" "}
                  <strong>
                    {apiProvider === "custom"
                      ? apiBaseUrl.trim() || activeMeta.defaultBaseUrl
                      : activeMeta.label}
                  </strong>{" "}
                  ({apiModel.trim() || activeMeta.defaultModel}) for this review. The PDF and my notes stay in this tab.
                </span>
              </label>
            )}

            <div className={s.actionRow}>
              <button
                type="button"
                className={s.primaryBtn}
                disabled={!confirmed || tooLong || aiRunning || Boolean(busy) || !hasManuscript}
                onClick={() => void runByokAudit()}
              >
                Run private AI review with {activeMeta.shortLabel}
              </button>
              {aiRunning && (
                <button
                  type="button"
                  className={s.secondaryBtn}
                  onClick={() => abortRef.current?.abort()}
                >
                  <Square size={13} aria-hidden="true" /> Stop
                </button>
              )}
            </div>
          </div>
        )}

        {lane === "companion" && (
          <div className={s.laneBody}>
            <p>
              Copy your draft, local findings, and question into a new agent chat (share only allowed text), then paste the JSON reply below to verify calculations locally.
            </p>
            {!hasManuscript ? (
              <p className={s.statusRow}>Add a PDF or paste text above to start.</p>
            ) : (
              !tooLong &&
              !aiRunning &&
              !busy && (
                <>
                  <div className={s.actionRow}>
                    <Copy
                      key={manuscriptSourceText + focus + customQuestion}
                      label="Copy draft and review instructions"
                      value={() => {
                        const id = reviewId || crypto.randomUUID();
                        setReviewId(id);
                        const scan = result;
                        return buildPrivateManuscriptPrompt({
                          reviewId: id,
                          manuscriptText: manuscriptSourceText,
                          focus,
                          customQuestion,
                          preScanFlags: scan?.flags.map(({ where, label, quote, reason }) => ({
                            where,
                            label,
                            quote,
                            reason,
                          })),
                          contextGuardrails: scan?.context.map((c) => c.advice),
                        });
                      }}
                    />
                  </div>
                  {reviewId && (
                    <>
                      <label className={s.questionLabel}>
                        Agent’s JSON reply
                        <textarea
                          className={s.textarea}
                          rows={4}
                          spellCheck={false}
                          autoComplete="off"
                          maxLength={150000}
                          value={reply}
                          onChange={(e) => setReply(e.target.value)}
                        />
                      </label>
                      <div className={s.actionRow}>
                        <button
                          type="button"
                          className={s.primaryBtn}
                          disabled={!reply.trim()}
                          onClick={() => {
                            setAiError("");
                            try {
                              const audit = parsePrivateAiAudit(reply, {
                                strict: true,
                                manuscriptText: manuscriptSourceText,
                                reviewId,
                                custodyClass: "user-managed-ai",
                                providerLabel: "Your agent",
                                modelsUsed: ["Imported review"],
                                focus,
                                durationMs: 0,
                              });
                              setAiAudit(audit);
                              setReply("");
                            } catch (importError) {
                              setAiError(
                                importError instanceof Error
                                  ? importError.message
                                  : "Check the JSON reply.",
                              );
                            }
                          }}
                        >
                          Check agent reply
                        </button>
                      </div>
                    </>
                  )}
                </>
              )
            )}
            <p>
              Prefer to work in your own tools?{" "}
              <a href="/agents#private-review" target="_blank" rel="noopener noreferrer">
                Set up the private review skill
              </a>{" "}
              or use the{" "}
              <a href="/agents#offline" target="_blank" rel="noopener noreferrer">
                local tools
              </a>
              . Keep unpublished text out of public submission tools.
            </p>
            <details className={s.disclosure} style={{ marginTop: 4 }}>
              <summary>Connect an installed agent with Companion</summary>
              <div className={s.disclosureBody}>
                <p className={s.inlineNotice}>
                  <ShieldCheck size={15} aria-hidden="true" />
                  <span>
                    <b>Runs locally:</b> Companion bridges this tab on{" "}
                    <code>127.0.0.1:3976</code> to your installed Claude Code, Codex, Gemini CLI, Grok Build, OpenCode, or Antigravity CLI. Your CLI may send the draft to its provider.
                  </span>
                </p>
                <div className={s.actionRow}>
                  <button
                    type="button"
                    className={s.secondaryBtn}
                    disabled={companionState === "checking"}
                    onClick={() => void detectLocalCompanion()}
                  >
                    <RefreshCw size={14} aria-hidden="true" />{" "}
                    {companionState === "checking"
                      ? "Checking 127.0.0.1:3976…"
                      : "Detect local companion"}
                  </button>
                  <a className={s.primaryBtn} href="/studio?mode=presubmit">
                    Open Pre-submission Studio
                  </a>
                  <a className={s.secondaryBtn} href="/author-review">
                    Review full manuscript
                  </a>
                  <a className={s.secondaryBtn} href="/screen">
                    Screen references
                  </a>
                </div>
                {companionState === "online" && (
                  <p className="byok-ok-note" role="status">
                    Companion is running
                    {companionVersion ? ` (v${companionVersion})` : ""}. Open Pre-submission Studio to stream CLI reviews and compare models side by side.
                  </p>
                )}
                {companionState === "offline" && (
                  <p className="notice" role="status">
                    Companion is not running on port 3976. Start it below, or switch to{" "}
                    <button
                      type="button"
                      className="journal-link"
                      onClick={() => switchLane("byok")}
                    >
                      Your own API key
                    </button>{" "}
                    with no install.
                  </p>
                )}
                <pre className={s.codeBlock}>npx -y https://pubbug.org/companion.tgz --open</pre>
                <div className={s.actionRow}>
                  <Copy
                    label="Copy command"
                    value="npx -y https://pubbug.org/companion.tgz --open"
                  />
                </div>
              </div>
            </details>
          </div>
        )}

        {aiProgress && (
          <p role="status" className="byok-ok-note">
            {aiProgress}
          </p>
        )}
        {aiError && (
          <p className={s.errorRow} role="alert">
            {aiError}
          </p>
        )}
      </section>

      {aiAudit && (
        <section aria-label="Private AI audit results" className={s.aiResults}>
          <article className={s.aiResultCard}>
            <div className={s.metaRow}>
              <span className={verdictBadge(aiAudit.verdict).className}>
                {verdictBadge(aiAudit.verdict).label}
              </span>
              <span className="pill">
                {CUSTODY_DESCRIPTIONS[aiAudit.custodyClass].badge}
              </span>
              <small>
                {aiAudit.modelsUsed.join(" + ")}
                {aiAudit.durationMs > 0 && ` · ${(aiAudit.durationMs / 1000).toFixed(1)}s`}
              </small>
            </div>
            <h2>AI summary</h2>
            <p style={{ whiteSpace: "pre-line" }}>{aiAudit.summary}</p>
            {aiAudit.crossModel && (
              <div className="notice">
                <strong>Where the two models agreed:</strong>{" "}
                {aiAudit.crossModel.agreementSummary}
              </div>
            )}
            <small>{aiAudit.limitations}</small>
          </article>

          {aiAudit.verifiedMathFindings.length > 0 && (
            <section className={s.aiResults}>
              <h3 className={s.resultsHeading}>
                Reproduced math issues ({aiAudit.verifiedMathFindings.length})
              </h3>
              {aiAudit.verifiedMathFindings.map((item) => (
                <article
                  className={s.aiResultCard}
                  key={`${item.location}|${item.formula}|${item.reported}`}
                >
                  <div className={s.metaRow}>
                    <span className="pill pill-verified">Math verified</span>
                    <strong>
                      {item.location} · {item.proof.method}
                    </strong>
                  </div>
                  <blockquote className={s.findingQuote}>{item.excerpt}</blockquote>
                  <Replay proof={item.proof} defaultOpen />
                  <p>
                    <b>Suggested fix:</b> {item.suggestedFix}
                  </p>
                  <small>Assumption checked: {item.assumption}</small>
                </article>
              ))}
            </section>
          )}

          {aiAudit.qualitativeFindings.length > 0 && (
            <section className={s.aiResults}>
              <h3 className={s.resultsHeading}>
                Methods, tables &amp; claim consistency ({aiAudit.qualitativeFindings.length})
              </h3>
              {aiAudit.qualitativeFindings.map((item) => (
                <article
                  className={s.aiResultCard}
                  key={`${item.location}|${item.category}|${item.issue}`}
                >
                  <div className={s.metaRow}>
                    <span
                      className={
                        item.severity === "high" ? "pill pill-warn" : "pill pill-muted"
                      }
                    >
                      {item.severity.toUpperCase()} · {item.category}
                    </span>
                    <strong>{item.location}</strong>
                  </div>
                  {item.quote && <blockquote className={s.findingQuote}>{item.quote}</blockquote>}
                  <p>{item.issue}</p>
                  {item.benignCheck && (
                    <small>
                      <b>Other explanation tested:</b> {item.benignCheck}
                    </small>
                  )}
                  {item.suggestedFix && (
                    <p>
                      <b>Suggested fix:</b> {item.suggestedFix}
                    </p>
                  )}
                </article>
              ))}
            </section>
          )}

          {aiAudit.preScanTriage.length > 0 && (
            <details className={s.disclosure} open>
              <summary>
                AI notes on the offline scan flags ({aiAudit.preScanTriage.length})
              </summary>
              <div className={s.disclosureBody}>
                {aiAudit.preScanTriage.map((item) => (
                  <article
                    className={s.aiResultCard}
                    key={`${item.flagQuote}|${item.assessment}|${item.explanation}`}
                  >
                    <strong>{item.assessment.replaceAll("_", " ")}</strong>
                    <blockquote className={s.findingQuote}>{item.flagQuote}</blockquote>
                    <p>{item.explanation}</p>
                  </article>
                ))}
              </div>
            </details>
          )}

          {aiAudit.reviewerQuestions.length > 0 && (
            <article className={s.aiResultCard}>
              <h3>Likely Reviewer #2 questions</h3>
              <ol className="private-reviewer-list">
                {aiAudit.reviewerQuestions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ol>
            </article>
          )}

          {aiAudit.rejectedMathClaims.length > 0 && (
            <details className={s.disclosure}>
              <summary>
                AI math claims that didn&apos;t reproduce ({aiAudit.rejectedMathClaims.length})
              </summary>
              <div className={s.disclosureBody}>
                <p>
                  PubBug replayed these AI-suggested calculations and left them out of the verified list:
                </p>
                {aiAudit.rejectedMathClaims.map((item) => (
                  <article
                    className={s.aiResultCard}
                    key={`${item.location}|${item.method}|${item.excerpt}|${item.reason}`}
                  >
                    <strong>
                      {item.location} · {item.method}
                    </strong>
                    {item.excerpt && <blockquote className={s.findingQuote}>{item.excerpt}</blockquote>}
                    <small>{item.reason}</small>
                  </article>
                ))}
              </div>
            </details>
          )}
        </section>
      )}

      <details className={s.disclosure}>
        <summary>Review notes and manual checks</summary>
        <div className={s.disclosureBody}>
          <p>
            Cross-check sample sizes across abstract, tables, and flow diagrams. Confirm figure labels, exclusions, and primary outcomes match your protocol.
          </p>
          {NOTE_FIELDS.map((f, i) => (
            <label key={f}>
              {f}
              <textarea
                spellCheck={false}
                autoComplete="off"
                value={notes[i]}
                disabled={Boolean(busy)}
                onChange={(e) =>
                  setNotes(notes.map((v, j) => (j === i ? e.target.value : v)))
                }
              />
            </label>
          ))}
        </div>
      </details>

      <div className={s.exportBar}>
        <button
          type="button"
          className={s.primaryBtn}
          disabled={Boolean(busy) || aiRunning || !(result || aiAudit || notes.some(Boolean))}
          onClick={downloadReview}
        >
          Download review
        </button>
        <small>
          Includes offline checks, AI results, and your notes. Keep this file private.
        </small>
      </div>
    </div>
  );
}
