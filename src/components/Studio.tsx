"use client";
import dynamic from "next/dynamic";
import { figureDoi, workbookText } from "@/lib/studio-workbook";
import { paperLink } from "@/lib/paper-link";
import { paperIdentifier } from "@/lib/domain/paper-id-search";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plug,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import type { Draft } from "@/lib/proof";
import { parseAuditLink, scrubInvisibleUnicode } from "@/lib/audit-links";
import {
  BUNDLED_MODEL_MANIFEST,
  selectNewerManifest,
  type ModelManifest,
} from "@/lib/model-manifest";
import { appendRunStream, clearRunStream } from "@/lib/run-stream-store";
import { StudioLauncher, WorkflowSelect, examplePaper } from "./studio/StudioLauncher";
import {
  API_PROVIDERS,
  CLI_PROVIDERS,
  PROVIDER_NAMES,
  PROVIDER_SHORT,
  isApiProvider,
  type CliProvider,
  type Provider,
} from "@/lib/studio-constants";
import {
  EMPTY_STUDIO_SCAN,
  PLAYBOOKS,
  PROVIDERS,
  WORKFLOW_MODES,
  ensureThreads,
  exportDossierMarkdown,
  extract,
  sourcePaperDoi,
  findingKey,
  draftEvidence,
  getReviewDrafts,
  restoreSession,
  loadLibrary,
  savePaper,
  removePaper,
  parseReview,
  prompt,
  reviewsForThread,
  scanStudioSourceAsync,
  type AuditRequest,
  type AuditThread,
  type Paper,
  type PlaybookId,
  type Review,
  type Session,
  type StudioScan,
  type WorkflowMode,
} from "@/lib/studio";
import {
  loadByokConfigs,
  removeByokConfig,
  runByokStream,
  saveByokConfig,
  type ByokConfig,
  type ByokProvider,
} from "@/lib/byok";
import { decodeStudioImport } from "@/lib/handoff";
import type { DossierAssets } from "@/lib/dossier";
import type { PaperAuditReport } from "@/lib/forensics/audit";
import { moveBetweenTabs } from "./studio/tabNavigation";
import type { CliDiagnostic, ConnectTab } from "./studio/ConnectPanel";
import { assignmentPrompt, type Assignment } from "@/lib/assignment";
import type { InspectorTab } from "./studio/PaperInspector";
import type { SubLens } from "./studio/EvidencePane";
import { ThreadView, type ActiveRun } from "./studio/ThreadView";

const CompareReports = dynamic(() => import("./studio/CompareReports").then((m) => m.CompareReports), { ssr: false });
const CommunityCheck = dynamic(() => import("./studio/CommunityCheck").then((m) => m.CommunityCheck), { ssr: false });
const ConnectPanel = dynamic(() => import("./studio/ConnectPanel").then((m) => m.ConnectPanel), { ssr: false });
const PaperInspector = dynamic(() => import("./studio/PaperInspector").then((m) => m.PaperInspector), { ssr: false });

function emptyDossierAssets(): DossierAssets {
  return {
    sheetReport: null,
    images: [],
    curves: [],
    codeReport: null,
    bibResult: null,
    attachedNames: [],
  };
}

function countDossierAttachments(assets: DossierAssets | undefined): number {
  if (!assets) return 0;
  return (
    (assets.sheetReport ? 1 : 0) +
    assets.images.length +
    (assets.curves.length > 0 ? 1 : 0) +
    (assets.codeReport ? 1 : 0) +
    (assets.bibResult ? 1 : 0)
  );
}
import {
  CommandPalette,
  CommandTrigger,
  type StudioCommand,
} from "./studio/CommandPalette";
import polish from "./studio/StudioPolish.module.css";

const bridge = "http://127.0.0.1:3976";
const COMPANION_SESSION_KEY = "pubbug-companion-session";
const offlineCli: Record<CliProvider, boolean> = {
  codex: false,
  claude: false,
  agy: false,
  gemini: false,
  grok: false,
  opencode: false,
  acp: false,
};
const initialModels: Record<Provider, string> = {
  codex: "",
  claude: "",
  agy: "",
  gemini: "",
  grok: "",
  opencode: "",
  acp: "",
  openai: "gpt-5.4",
  anthropic: "claude-sonnet-4-6",
  "gemini-api": "gemini-2.5-pro",
  openrouter: "anthropic/claude-sonnet-4.6",
  custom: "qwen2.5:14b",
};

function readCompanionSession(): string | null {
  try {
    const value = sessionStorage.getItem(COMPANION_SESSION_KEY);
    return value ? value : null;
  } catch {
    return null;
  }
}

function saveCompanionSession(token: string | null) {
  try {
    if (token) sessionStorage.setItem(COMPANION_SESSION_KEY, token);
    else sessionStorage.removeItem(COMPANION_SESSION_KEY);
  } catch {}
}

function formatCompanionError(ev: {
  code?: string | undefined;
  message?: string | undefined;
  retryAfter?: string | undefined;
}): string {
  if (ev.code === "usage_limit") {
    const base = ev.retryAfter
      ? `Provider usage limit reached (retry after ${ev.retryAfter})`
      : "Provider usage limit reached";
    return ev.message ? `${base}: ${ev.message}` : base;
  }
  if (ev.code === "cli_incompatible") {
    return ev.message
      ? `Update your local CLI to run this audit: ${ev.message}`
      : "Update your local CLI and try again.";
  }
  return ev.message || "Agent run failed.";
}

export function Studio({
  assignment,
  initialAgent,
  initialWorkflow,
}: {
  assignment?: Assignment | undefined;
  initialAgent?: Provider | undefined;
  initialWorkflow?: WorkflowMode | undefined;
}) {
  const heading = useRef<HTMLDivElement>(null);
  const companion = useRef<Window | null>(null);
  const bridgeSessionRef = useRef<string | null>(null);
  const bridgeTransportRef = useRef<"none" | "popup" | "http">("none");
  const canRunAttachRef = useRef(false);
  const runAbortsRef = useRef<Map<string, AbortController>>(new Map());
  const runsRef = useRef<Map<string, ActiveRun>>(new Map());
  const sessionsRef = useRef<Session[]>([]);
  const [saves, setSaves] = useState<Record<string, "saving" | "saved" | "failed">>({});
  const [deleting, setDeleting] = useState(false);

  const [manifest, setManifest] = useState<ModelManifest>(BUNDLED_MODEL_MANIFEST);
  const [windows, setWindows] = useState(false);
  const [cliAgents, setCliAgents] = useState<Record<CliProvider, boolean>>(offlineCli);
  const [cliDiagnostics, setCliDiagnostics] = useState<Partial<Record<CliProvider, CliDiagnostic>>>({});
  const [byokConfigs, setByokConfigs] = useState<Partial<Record<ByokProvider, ByokConfig>>>({});
  const [companionOnline, setCompanionOnline] = useState<boolean | null>(null);
  const [companionVersion, setCompanionVersion] = useState<number | null>(null);
  const [connectTab, setConnectTab] = useState<ConnectTab>("companion");
  const [workflowMode, setWorkflowMode] = useState<WorkflowMode>(
    initialWorkflow || "audit",
  );
  const [dossierBySession, setDossierBySession] = useState<Record<string, DossierAssets>>({});
  const [preferredSubLens, setPreferredSubLens] = useState<SubLens>("sheet");
  const [workspaceDragging, setWorkspaceDragging] = useState(false);
  const [canParallelCli, setCanParallelCli] = useState(false);
  const [provider, pick] = useState<Provider>(initialAgent || "codex");
  const [modelByProvider, setModelByProvider] = useState<
    Record<Provider, string>
  >(initialModels);
  const [playbook, setPlaybook] = useState<PlaybookId>(
    () =>
      WORKFLOW_MODES.find((w) => w.id === (initialWorkflow || "audit"))
        ?.defaultPlaybook || "full",
  );
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | undefined>();
  const [activeThreadId, setActiveThreadId] = useState<string>("main");
  const [activeRuns, setActiveRuns] = useState<ActiveRun[]>([]);
  const [sessionFilter, setSessionFilter] = useState("");
  const [input, edit] = useState(assignment?.doi || "");
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [showPaste, setShowPaste] = useState(Boolean(initialWorkflow && initialWorkflow !== "audit" && !assignment));
  const [question, ask] = useState("");
  const [attachedSelection, setAttachedSelection] = useState("");
  const [busy, wait] = useState(false);
  const [lookup, setLookup] = useState<AbortController | null>(null);
  const [error, warn] = useState("");
  const [pending, pair] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [showSessions, setShowSessions] = useState(false);
  const [showInspector, setShowInspector] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("forensics");
  const [mobilePane, setMobilePane] = useState<"thread" | "inspector">("thread");
  const [highlightQuote, setHighlightQuote] = useState("");
  const [highlightOffset, setHighlightOffset] = useState<number>();
  const [sheetIndex, setSheetIndex] = useState(0);
  const [readingId, setReadingId] = useState("");
  const [cmdOpen, setCmdOpen] = useState(false);
  const [undoNotice, setUndoNotice] = useState<{ label: string; restore: () => void } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function showUndo(label: string, restore: () => void) {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoNotice({ label, restore });
    undoTimerRef.current = setTimeout(() => setUndoNotice(null), 10000);
  }

  function clearUndo() {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoNotice(null);
  }

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch("/api/manifest");
        if (!res.ok) return;
        const remote: unknown = await res.json();
        if (active && remote) {
          setManifest(selectNewerManifest(BUNDLED_MODEL_MANIFEST, remote));
        }
      } catch {}
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const session = useMemo(
    () => sessions.find((s) => s.id === activeSessionId),
    [sessions, activeSessionId],
  );

  useLayoutEffect(() => {
    if (activeSessionId) {
      heading.current?.focus({preventScroll:true});
      if (window.matchMedia("(max-width: 1120px)").matches) {
        heading.current?.scrollIntoView({block:"start",behavior:"instant"});
      } else {
        window.scrollTo({top:0,behavior:"instant"});
      }
    }
  }, [activeSessionId]);

  const threads = useMemo(
    () => (session ? ensureThreads(session) : []),
    [session],
  );

  const effectiveThreadId = session
    ? threads.some((t) => t.id === activeThreadId)
      ? activeThreadId
      : (threads[0]?.id ?? "main")
    : activeThreadId;

  const threadReviews = useMemo(
    () => (session ? reviewsForThread(session, effectiveThreadId) : []),
    [session, effectiveThreadId],
  );

  const { text: sourceText = "", doi: sourceDoi = "", title: sourceTitle = "", updates, retractedReferences, isRetracted } = session ?? {};
  const scanInput = useMemo(
    () => ({ text: sourceText, doi: sourceDoi, title: sourceTitle, updates, retractedReferences, isRetracted }),
    [sourceText, sourceDoi, sourceTitle, updates, retractedReferences, isRetracted],
  );
  const [scanState, setScanState] = useState<{ input: typeof scanInput; scan: StudioScan } | null>(null);
  useEffect(() => {
    if (
      !scanInput.text &&
      !scanInput.doi &&
      !scanInput.title &&
      !scanInput.updates?.length &&
      !scanInput.retractedReferences?.length &&
      !scanInput.isRetracted
    ) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const result = await scanStudioSourceAsync(scanInput);
        if (!cancelled) setScanState({ input: scanInput, scan: result });
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [scanInput]);
  const scan = useMemo<StudioScan>(
    () => (scanState && scanState.input === scanInput ? scanState.scan : EMPTY_STUDIO_SCAN),
    [scanState, scanInput],
  );
  const contextReading = scan.calculations.find(row => row.id === readingId)
    ?? scan.calculations.find(row => row.outcome === "flagged")
    ?? scan.calculations.find(row => row.outcome === "inconclusive")
    ?? scan.calculations[0];

  const agents = useMemo<Record<Provider, boolean>>(
    () => ({
      codex: cliAgents.codex,
      claude: cliAgents.claude,
      agy: cliAgents.agy,
      gemini: cliAgents.gemini,
      grok: cliAgents.grok,
      opencode: cliAgents.opencode,
      acp: cliAgents.acp,
      openai: Boolean(byokConfigs.openai),
      anthropic: Boolean(byokConfigs.anthropic),
      "gemini-api": Boolean(byokConfigs["gemini-api"]),
      openrouter: Boolean(byokConfigs.openrouter),
      custom: Boolean(byokConfigs.custom),
    }),
    [cliAgents, byokConfigs],
  );

  const hasApiProvider = useMemo(
    () => API_PROVIDERS.some((k) => Boolean(byokConfigs[k])),
    [byokConfigs],
  );
  const canParallel = canParallelCli || hasApiProvider;

  const connectedProviders = useMemo(
    () => PROVIDERS.filter((k) => agents[k]),
    [agents],
  );
  const connected = connectedProviders.length > 0;
  const pairProviders = useMemo(
    () => connectedProviders.slice(0, 2),
    [connectedProviders],
  );
  const canRunPair = pairProviders.length === 2 && canParallel;
  const connectedLabels = connectedProviders
    .map((k) => PROVIDER_NAMES[k])
    .join(" + ");

  const syncRunsState = useCallback(() => {
    setActiveRuns([...runsRef.current.values()]);
  }, []);

  function persistSession(next: Session) {
    const prev = sessionsRef.current;
    const exists = prev.some((s) => s.id === next.id);
    const updated = exists
      ? prev.map((s) => (s.id === next.id ? next : s))
      : [next, ...prev];
    sessionsRef.current = updated;
    setSessions(updated);
    function status(state: "saving" | "saved" | "failed") {
      if (!sessionsRef.current.includes(next)) return;
      setSaves(previous => previous[next.id] === state ? previous : {...previous, [next.id]: state});
    }
    status("saving");
    savePaper(next).then(() => status("saved"), () => status("failed"));
  }

  const lastThread = useRef(new Map<string, string>());
  const unmountedRef = useRef(false);
  const pendingAuditLinkRef = useRef<{
    playbook?: PlaybookId | undefined;
    focus?: string | undefined;
    provider?: Provider | undefined;
    model?: string | undefined;
  } | null>(null);
  const drafts = useRef(new Map<string, {
    question: string; selection: string; provider: Provider; model: string; playbook: PlaybookId;
  }>());
  const model = modelByProvider[provider];
  useEffect(() => {
    if (!activeSessionId) return;
    drafts.current.set(activeSessionId + "/" + effectiveThreadId, {
      question, selection: attachedSelection, provider, model, playbook,
    });
  }, [activeSessionId, effectiveThreadId, question, attachedSelection, provider, model, playbook]);

  function focusThread(paper: Session, thread: AuditThread) {
    const saved = drafts.current.get(paper.id + "/" + thread.id);
    const chosen = saved?.provider ?? thread.provider;
    lastThread.current.set(paper.id, thread.id);
    setActiveThreadId(thread.id);
    pick(chosen);
    setModelByProvider(prev => ({ ...prev, [chosen]: saved?.model ?? thread.model ?? "" }));
    const paperDefaultPlaybook =
      WORKFLOW_MODES.find((w) => w.id === (paper.workflow || workflowMode))
        ?.defaultPlaybook || "full";
    setPlaybook(saved?.playbook ?? paperDefaultPlaybook);
    ask(saved?.question ?? (paper.assignment && !paper.reviews.length && ensureThreads(paper)[0]?.id === thread.id ? assignmentPrompt(paper.assignment) : ""));
    setAttachedSelection(saved?.selection ?? "");
  }

  async function openWorkbook() {
    try {
      const {default: rows} = await import("../../data/figure1g.json");
      createSessionFromPaper({
        title: "Feng et al. · Figure 1G source data",
        doi: figureDoi,
        journal: "Nature Communications",
        year: 2024,
        coverage: "Spreadsheet only · columns C to F, rows 2 to 502 · excludes methods and figure legend",
        existing: [],
        text: workbookText(rows),
      });
      ask("Compare C with E and D with F by spreadsheet row. Show the arithmetic for specific rows, distinguish spot checks from exhaustive calculations, and explain what the figure legend or acquisition records would need to establish.");
      setMobilePane(connected ? "thread" : "inspector");
      setInspectorTab("forensics");
    } catch {
      warn("Could not load the spreadsheet. Reconnect and try again.");
    }
  }

  function saveRequest(request: AuditRequest, dismiss = false) {
    const current = sessionsRef.current.find(s => s.id === request.sessionId);
    if (!current) return;
    const requests = (current.requests || []).filter(r => r.id !== request.id);
    if (!dismiss) requests.push(request);
    persistSession({...current, requests});
  }

  function restoreRequest(paper: Session, request: AuditRequest) {
    const thread = ensureThreads(paper).find(t => t.id === request.threadId);
    if (!thread) return;
    const existing = drafts.current.get(paper.id + "/" + thread.id);
    const previousDraft = existing?.question || existing?.selection
      ? { question: existing.question, selection: existing.selection }
      : null;
    focusThread(paper, thread);
    pick(request.provider);
    setModelByProvider(prev => ({...prev, [request.provider]: request.model}));
    setPlaybook(request.mode === "Blind review" ? "blind" : request.mode === "Challenge" ? "challenge" : request.mode === "Follow-up" ? "followup" : request.playbook);
    ask(request.question);
    setAttachedSelection(request.selection || "");
    setMobilePane("thread");
    warn("");
    if (previousDraft) {
      showUndo("Replaced unsent draft", () => {
        focusThread(paper, thread);
        ask(previousDraft.question);
        setAttachedSelection(previousDraft.selection);
      });
    }
  }

  function show(next?: Session) {
    setActiveSessionId(next?.id);
    setReadingId("");
    setSheetIndex(0);
    setShowSessions(false);
    setShowPaste(!next && workflowMode !== "audit" && !assignment);
    setSessionFilter("");
    if (next) setWorkflowMode(next.workflow ?? "audit");
    setShowInspector(true);
    if (next) {
      setInspectorTab(next.reviews.length || next.pinnedDrafts?.length ? "findings" : !next.text && next.dossierSummary ? "lenses" : "forensics");
      const list = ensureThreads(next);
      const targetThread = list.find(t => t.id === lastThread.current.get(next.id)) || list[0];
      if (targetThread) focusThread(next, targetThread);
    } else {
      setActiveThreadId("main");
      ask("");
      setAttachedSelection("");
      setPlaybook(WORKFLOW_MODES.find(w => w.id === workflowMode)?.defaultPlaybook ?? "full");
      window.scrollTo({top:0, behavior:"instant"});
    }

    setHighlightQuote("");
    warn("");
    edit(next ? "" : assignment?.doi || "");
    setMobilePane(next && (!connected || !next.text) ? "inspector" : "thread");
  }

  const mountBridgeRef = useRef<{
    assignment: Assignment | undefined;
    initialAgent: Provider | undefined;
    load: (file?: File, overrideIdentifier?: string) => Promise<void>;
    openWorkbook: () => Promise<void>;
    loadPasted: (source?: string) => void;
    createSessionFromPaper: (paper: Paper) => void;
    show: (next?: Session) => void;
    persistSession: (next: Session) => void;
    saveRequest: (request: AuditRequest, dismiss?: boolean) => void;
    pairWithCode: (code: string) => Promise<string | null>;
  } | null>(null);

  useEffect(() => {
    mountBridgeRef.current = {
      assignment,
      initialAgent,
      load,
      openWorkbook,
      loadPasted,
      createSessionFromPaper,
      show,
      persistSession,
      saveRequest,
      pairWithCode,
    };
  });

  useEffect(() => {
    let cancelled = false;
    unmountedRef.current = false;
    const aborts = runAbortsRef.current;
    const action = location.hash;
    const auditLink = parseAuditLink(location.search);
    const linkParams = auditLink.params;
    const linkQuery = linkParams.doi || linkParams.q || "";
    const pairMatch = action.match(/^#pair=(\d{6})$/);

    function finishRunSuccess(id: string, text: string) {
      const active = runsRef.current.get(id);
      if (!active) return;
      runsRef.current.delete(id);
      runAbortsRef.current.delete(id);
      clearRunStream(id);
      syncRunsState();
      const latestSession = sessionsRef.current.find(
        (s) => s.id === active.sessionId,
      );
      if (!latestSession) return;
      const reviewItem = parseReview(
        text,
        active.provider,
        active.mode,
        active.question,
        latestSession,
        {
          threadId: active.threadId,
          playbook: active.playbook,
          ...(active.model ? { model: active.model } : {}),
          durationMs: Date.now() - active.startedAt,
          ...(active.selection !== undefined ? { selection: active.selection } : {}),
        },
      );
      const existingThreads = ensureThreads(latestSession);
      const nextRequests = latestSession.requests?.filter(r => r.id !== active.id);
      const nextSession: Session = {
        ...latestSession,
        threads: existingThreads,
        ...(nextRequests !== undefined ? { requests: nextRequests } : {}),
        reviews: [...latestSession.reviews, reviewItem],
      };
      mountBridgeRef.current?.persistSession(nextSession);
      warn("");
    }

    function finishRunError(id: string, message: string) {
      const active = runsRef.current.get(id);
      if (!active) return;
      runsRef.current.delete(id);
      runAbortsRef.current.delete(id);
      clearRunStream(id);
      syncRunsState();
      const request = sessionsRef.current
        .find((s) => s.id === active.sessionId)
        ?.requests?.find((r) => r.id === id);
      if (request) mountBridgeRef.current?.saveRequest({ ...request, error: message });
      warn(message);
    }

    function pushRunProgress(id: string, message: string) {
      const active = runsRef.current.get(id);
      if (!active) return;
      const last = active.log.at(-1);
      if (last !== message) {
        active.log = [...active.log, message];
        syncRunsState();
      }
    }

    function pushRunDelta(id: string, chunk: string) {
      if (!runsRef.current.has(id)) return;
      appendRunStream(id, chunk);
    }

    async function attachSavedRun(sessionToken: string, request: AuditRequest) {
      if (cancelled || runsRef.current.has(request.id)) return;
      const runObj: ActiveRun = {
        ...request,
        log: [
          `${PROVIDER_NAMES[request.provider]}${request.model ? " (" + request.model + ")" : ""} · ${request.mode}`,
          "Reconnected to companion run",
        ],
      };
      clearRunStream(request.id);
      runsRef.current.set(request.id, runObj);
      syncRunsState();
      const ctrl = new AbortController();
      runAbortsRef.current.set(request.id, ctrl);
      try {
        const response = await fetch(bridge + "/runs/attach", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-PubBug-Session": sessionToken,
          },
          body: JSON.stringify({ id: request.id, fromIndex: 0 }),
          signal: ctrl.signal,
        });
        if (!response.ok || !response.body) {
          if (response.status === 403) saveCompanionSession(null);
          throw Error(
            response.status === 404
              ? "This run is no longer on the companion."
              : `Local companion returned HTTP ${response.status}.`,
          );
        }
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        let settled = false;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += value;
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.trim()) continue;
            const ev = JSON.parse(line) as {
              kind?: string;
              code?: string;
              retryAfter?: string;
              message?: string;
              text?: string;
            };
            if (ev.kind === "progress" && ev.message) pushRunProgress(request.id, ev.message);
            else if (ev.kind === "delta" && typeof ev.text === "string") pushRunDelta(request.id, ev.text);
            else if (ev.kind === "error") {
              settled = true;
              finishRunError(request.id, formatCompanionError(ev));
            } else if (ev.kind === "result" && typeof ev.text === "string") {
              settled = true;
              finishRunSuccess(request.id, ev.text);
            }
          }
        }
        if (!settled && !cancelled) {
          finishRunError(request.id, "Companion disconnected before sending a report.");
        }
      } catch (err) {
        if (!cancelled) {
          finishRunError(
            request.id,
            ctrl.signal.aborted
              ? "Stopped"
              : err instanceof Error
                ? err.message
                : "Connection lost. Reconnect the local companion.",
          );
        }
      }
    }

    const initTimer = setTimeout(() => {
      if (cancelled) return;
      const bridgeApi = mountBridgeRef.current;
      if (!bridgeApi) return;
      setWindows(/Windows/i.test(navigator.userAgent));
      const savedByok = loadByokConfigs();
      if (Object.keys(savedByok).length > 0) {
        setByokConfigs(savedByok);
        setModelByProvider((prev) => {
          const next = { ...prev };
          for (const k of API_PROVIDERS) {
            const cfg = savedByok[k];
            if (cfg?.model) next[k] = cfg.model;
          }
          return next;
        });
        const firstByok = API_PROVIDERS.find((k) => Boolean(savedByok[k]));
        if (firstByok && !bridgeApi.initialAgent && !linkParams.provider) {
          pick(firstByok);
        }
      }
      if (linkQuery && !bridgeApi.assignment) edit(linkQuery);
      if (linkParams.workflow) {
        setWorkflowMode(linkParams.workflow);
        if (!linkParams.playbook) {
          const wfDefault = WORKFLOW_MODES.find((w) => w.id === linkParams.workflow)?.defaultPlaybook;
          if (wfDefault) setPlaybook(wfDefault);
        }
      }
      if (linkParams.playbook) setPlaybook(linkParams.playbook);
      if (linkParams.provider) {
        pick(linkParams.provider);
        if (linkParams.model) {
          const lp = linkParams.provider;
          const lm = linkParams.model;
          setModelByProvider((prev) => ({ ...prev, [lp]: lm }));
        }
      }
      if (linkParams.focus) ask(linkParams.focus);
      if (
        linkParams.playbook ||
        linkParams.focus ||
        linkParams.provider ||
        linkParams.model
      ) {
        pendingAuditLinkRef.current = {
          ...(linkParams.playbook ? { playbook: linkParams.playbook } : {}),
          ...(linkParams.focus ? { focus: linkParams.focus } : {}),
          ...(linkParams.provider ? { provider: linkParams.provider } : {}),
          ...(linkParams.model ? { model: linkParams.model } : {}),
        };
      }
      if (auditLink.strippedCount > 0) {
        warn(
          `Removed ${auditLink.strippedCount} hidden Unicode character(s) (${auditLink.strippedKinds.join(", ")}) from the link. Check the text before running.`,
        );
      }
      if (action === "#setup") {
        setConnectTab("companion");
        setShowSetup(true);
      }
      if (action === "#api-key") {
        setConnectTab("api");
        setShowSetup(true);
      }
      if (pairMatch?.[1]) {
        const autoCode = pairMatch[1];
        history.replaceState(history.state, "", location.pathname + location.search);
        void (async () => {
          const err = await bridgeApi.pairWithCode(autoCode);
          if (err) {
            setConnectTab("companion");
            setShowSetup(true);
            warn(err);
          }
        })();
      }
      if (bridgeApi.assignment && action === "#load") {
        history.replaceState(history.state, "", location.pathname + location.search);
        void bridgeApi.load(undefined, bridgeApi.assignment.doi);
      }
      if (!bridgeApi.assignment && action.startsWith("#import=")) {
        const imported = decodeStudioImport(action);
        history.replaceState(history.state, "", location.pathname);
        if (imported) {
          const paperText = imported.text?.trim() || "";
          const paper: Paper = {
            title: imported.title || imported.doi || "Imported MCP Audit",
            doi: imported.doi,
            text: paperText.slice(0, 150000),
            coverage: paperText
              ? "Imported source text. " + (imported.coverage || "Check against the original paper.")
              : "Report only. No source text was included.",
            existing: [],
          };
          const reviewPayload = JSON.stringify({
            summary: imported.summary,
            evidence: imported.evidence,
            limitations: imported.limitations,
            ...(imported.verdict ? { verdict: imported.verdict } : {}),
            ...(imported.draft ? { draft: imported.draft } : {}),
            ...(imported.drafts ? { drafts: imported.drafts } : {}),
          });
          const review = parseReview(
            reviewPayload,
            "codex",
            imported.mode || "Audit",
            `Imported from ${imported.agent || "MCP agent"}`,
            paper,
            { threadId: "main" },
          );
          const nextSession: Session = {
            ...paper,
            id: Date.now() + "-" + crypto.randomUUID(),
            threads: [
              {
                id: "main",
                title: imported.agent ? `${imported.agent} import` : "MCP import",
                createdAt: Date.now(),
                provider: "codex",
              },
            ],
            reviews: [{ ...review, imported: true }],
            pinnedDrafts: [],
            notes: "",
          };
          bridgeApi.persistSession(nextSession);
          bridgeApi.show(nextSession);
        } else {
          warn("Could not read the link. Ask your agent to make it again.");
        }
      }
      if (!bridgeApi.assignment && ["#figure1g", "#demo", "#pdf", "#passage", "#load"].includes(action)) {
        history.replaceState(history.state, "", location.pathname);
        if (action === "#load" && linkQuery) void bridgeApi.load(undefined, linkQuery);
        if (action === "#demo" || action === "#figure1g") void bridgeApi.openWorkbook();
        if (action === "#passage") {
          try {
            const passage = sessionStorage.getItem("pubbug-passage");
            sessionStorage.removeItem("pubbug-passage");
            if (!passage) throw Error();
            bridgeApi.loadPasted(passage);
          } catch {
            setShowPaste(true);
            warn("Paste the text again below. This tab could not load it.");
          }
        }
        if (action === "#pdf") {
          try {
            const raw = sessionStorage.getItem("pubbug-pdf");
            sessionStorage.removeItem("pubbug-pdf");
            if (!raw) throw Error();
            const paper = JSON.parse(raw);
            if (!paper.text || typeof paper.text !== "string" || typeof paper.title !== "string" || typeof paper.doi !== "string" || typeof paper.coverage !== "string") throw Error();
            bridgeApi.createSessionFromPaper({ text: paper.text, title: paper.title, doi: paper.doi, coverage: paper.coverage, existing: [] });
          } catch {
            warn("Pick the PDF again below. This tab could not load the text.");
          }
        }
      }
      if (!bridgeApi.assignment && action === "#excerpt") {
        try {
          const excerpt = sessionStorage.getItem("pubbug-excerpt");
          if (excerpt) {
            setPasteText(excerpt);
            setShowPaste(true);
            sessionStorage.removeItem("pubbug-excerpt");
            window.history.replaceState(window.history.state, "", location.pathname);
          }
        } catch {
          warn("Paste the result again. Browser storage is unavailable.");
        }
      }
    }, 0);

    const libraryReady = (async () => {
      try {
        const stored = await loadLibrary();
        if (cancelled) return;
        const current = sessionsRef.current;
        const ids = new Set(current.map(s => s.id));
        const merged = [...current, ...stored.filter(s => !ids.has(s.id))];
        sessionsRef.current = merged;
        setSessions(merged);
        if (action.startsWith("#resume=")) {
          history.replaceState(history.state, "", location.pathname);
          const target = stored.find(s => encodeURIComponent(s.id) === action.slice(8));
          if (target) mountBridgeRef.current?.show(target);
          else warn("This audit is not in this browser.");
        }
      } catch {
        if (!cancelled) {
          warn("Browser storage is unavailable. Sessions may not save.");
        }
      }
    })();

    const savedSessionToken = !pairMatch ? readCompanionSession() : null;
    if (savedSessionToken) {
      void (async () => {
        try {
          const healthRes = await fetch(bridge + "/health", {
            mode: "cors",
            signal: AbortSignal.timeout(1200),
          });
          if (cancelled || !healthRes.ok) return;
          const statusRes = await fetch(bridge + "/status", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-PubBug-Session": savedSessionToken,
            },
            body: "{}",
            signal: AbortSignal.timeout(12000),
          });
          if (cancelled) return;
          if (statusRes.status === 403) {
            saveCompanionSession(null);
            return;
          }
          if (!statusRes.ok) return;
          const data = (await statusRes.json()) as {
            codex?: boolean;
            claude?: boolean;
            agy?: boolean;
            gemini?: boolean;
            grok?: boolean;
            opencode?: boolean;
            acp?: boolean;
            diagnostics?: Partial<Record<CliProvider, CliDiagnostic>>;
            version?: number;
            capabilities?: { parallel?: boolean; runAttach?: boolean };
          };
          if (cancelled) return;
          const nextProviders: Record<CliProvider, boolean> = {
            codex: Boolean(data.codex),
            claude: Boolean(data.claude),
            agy: Boolean(data.agy),
            gemini: Boolean(data.gemini),
            grok: Boolean(data.grok),
            opencode: Boolean(data.opencode),
            acp: Boolean(data.acp),
          };
          bridgeSessionRef.current = savedSessionToken;
          bridgeTransportRef.current = "http";
          canRunAttachRef.current = Boolean(data.capabilities?.runAttach);
          setCompanionOnline(true);
          if (typeof data.version === "number") setCompanionVersion(data.version);
          if (data.diagnostics) setCliDiagnostics(data.diagnostics);
          setCliAgents(nextProviders);
          setCanParallelCli(Boolean(data.capabilities?.parallel));
          const firstConnected = CLI_PROVIDERS.find((k) => nextProviders[k]);
          if (firstConnected) {
            pick((previous) => {
              if (linkParams.provider) return previous;
              if (isApiProvider(previous)) return previous;
              return nextProviders[previous] ? previous : firstConnected;
            });
          }
          if (data.capabilities?.runAttach) {
            await libraryReady;
            if (cancelled) return;
            const runsRes = await fetch(bridge + "/runs", {
              headers: { "X-PubBug-Session": savedSessionToken },
              signal: AbortSignal.timeout(5000),
            });
            if (cancelled || !runsRes.ok) return;
            const runsPayload = (await runsRes.json()) as {
              runs?: { id: string; status: string }[];
            };
            const companionRuns = new Map(
              (runsPayload.runs || []).map((r) => [r.id, r]),
            );
            for (const s of sessionsRef.current) {
              for (const req of s.requests || []) {
                const match = companionRuns.get(req.id);
                if (!match) continue;
                if (req.error && match.status !== "running") continue;
                void attachSavedRun(savedSessionToken, req);
              }
            }
          }
        } catch {}
      })();
    }

    function receive(event: MessageEvent) {
      if (event.origin !== bridge || event.source !== companion.current) return;
      const data = event.data;
      if (data.kind === "connected") {
        const nextProviders: Record<CliProvider, boolean> = {
          codex: Boolean(data.providers?.codex),
          claude: Boolean(data.providers?.claude),
          agy: Boolean(data.providers?.agy),
          gemini: Boolean(data.providers?.gemini),
          grok: Boolean(data.providers?.grok),
          opencode: Boolean(data.providers?.opencode),
          acp: Boolean(data.providers?.acp),
        };
        if (data.diagnostics && typeof data.diagnostics === "object") {
          setCliDiagnostics(data.diagnostics as Partial<Record<CliProvider, CliDiagnostic>>);
        }
        if (data.transport === "http" && typeof data.sessionToken === "string" && data.sessionToken) {
          bridgeSessionRef.current = data.sessionToken;
          bridgeTransportRef.current = "http";
          canRunAttachRef.current = Boolean(data.capabilities?.runAttach);
          saveCompanionSession(data.sessionToken);
        } else {
          bridgeSessionRef.current = null;
          bridgeTransportRef.current = "popup";
          canRunAttachRef.current = false;
          saveCompanionSession(null);
        }
        setCompanionOnline(true);
        if (typeof data.version === "number") setCompanionVersion(data.version);
        const firstConnected = CLI_PROVIDERS.find((k) => nextProviders[k]);
        const initAgent = mountBridgeRef.current?.initialAgent;
        setCliAgents(nextProviders);
        setCanParallelCli(Boolean(data.capabilities?.parallel));
        pair(false);
        if (firstConnected) {
          setShowSetup(false);
          setMobilePane("thread");
        } else {
          setShowSetup(true);
        }
        pick((previous) => {
          if (isApiProvider(previous)) return firstConnected || previous;
          return nextProviders[previous] ? previous : firstConnected || "codex";
        });
        warn(
          firstConnected
            ? initAgent && !isApiProvider(initAgent) && !nextProviders[initAgent]
              ? PROVIDER_NAMES[initAgent] +
                " is not available. Pick another agent before running."
              : ""
            : "Companion connected, but no signed-in CLI was found. Check the status below or add a Browser API Key.",
        );
        return;
      }

      if (data.kind === "progress") {
        pushRunProgress(data.id, data.message);
        return;
      }
      if (data.kind === "delta" && typeof data.text === "string") {
        pushRunDelta(data.id, data.text);
        return;
      }
      if (data.kind === "error") {
        finishRunError(data.id, formatCompanionError(data));
        return;
      }
      if (data.kind === "result") {
        finishRunSuccess(data.id, data.text);
      }
    }

    const timer = setInterval(() => {
      if (companion.current?.closed) {
        companion.current = null;
        pair(false);
        if (bridgeTransportRef.current === "popup") {
          bridgeTransportRef.current = "none";
          canRunAttachRef.current = false;
          setCliAgents(offlineCli);
          setCanParallelCli(false);
          if (runsRef.current.size > 0) {
            for (const runId of runsRef.current.keys()) clearRunStream(runId);
            runsRef.current.clear();
            syncRunsState();
            warn("Companion disconnected. Reconnect to retry.");
          }
        }
      }
    }, 800);
    window.addEventListener("message", receive);
    return () => {
      cancelled = true;
      unmountedRef.current = true;
      clearTimeout(initTimer);
      clearInterval(timer);
      window.removeEventListener("message", receive);
      for (const ctrl of aborts.values()) ctrl.abort();
      companion.current?.close();
    };
  }, [syncRunsState, mountBridgeRef, sessionsRef]);

  function finishClientRunSuccess(id: string, text: string) {
    const active = runsRef.current.get(id);
    if (!active) return;
    runsRef.current.delete(id);
    runAbortsRef.current.delete(id);
    clearRunStream(id);
    syncRunsState();
    const latestSession = sessionsRef.current.find((s) => s.id === active.sessionId);
    if (!latestSession) return;
    const reviewItem = parseReview(
      text,
      active.provider,
      active.mode,
      active.question,
      latestSession,
      {
        threadId: active.threadId,
        playbook: active.playbook,
        ...(active.model ? { model: active.model } : {}),
        durationMs: Date.now() - active.startedAt,
        ...(active.selection !== undefined ? { selection: active.selection } : {}),
      },
    );
    const existingThreads = ensureThreads(latestSession);
    const nextRequests = latestSession.requests?.filter((r) => r.id !== active.id);
    const nextSession: Session = {
      ...latestSession,
      threads: existingThreads,
      ...(nextRequests !== undefined ? { requests: nextRequests } : {}),
      reviews: [...latestSession.reviews, reviewItem],
    };
    persistSession(nextSession);
    warn("");
  }

  function finishClientRunError(id: string, message: string) {
    const active = runsRef.current.get(id);
    if (!active) return;
    runsRef.current.delete(id);
    runAbortsRef.current.delete(id);
    clearRunStream(id);
    syncRunsState();
    const request = sessionsRef.current
      .find((s) => s.id === active.sessionId)
      ?.requests?.find((r) => r.id === id);
    if (request) saveRequest({ ...request, error: message });
    warn(message);
  }

  function pushClientProgress(id: string, message: string) {
    const active = runsRef.current.get(id);
    if (!active) return;
    if (active.log.at(-1) !== message) {
      active.log = [...active.log, message];
      syncRunsState();
    }
  }

  function pushClientDelta(id: string, chunk: string) {
    if (!runsRef.current.has(id)) return;
    appendRunStream(id, chunk);
  }

  async function probeCompanion(): Promise<{ online: boolean; version: number | null }> {
    try {
      const res = await fetch(bridge + "/health", {
        mode: "cors",
        signal: AbortSignal.timeout(1200),
      });
      if (res.ok) {
        const data = (await res.json()) as { version?: number };
        const ver = typeof data.version === "number" ? data.version : 3;
        setCompanionOnline(true);
        setCompanionVersion(ver);
        return { online: true, version: ver };
      }
    } catch {}
    try {
      await fetch(bridge + "/", {
        mode: "no-cors",
        signal: AbortSignal.timeout(800),
      });
      setCompanionOnline(true);
      setCompanionVersion(2);
      return { online: true, version: 2 };
    } catch {
      setCompanionOnline(false);
      setCompanionVersion(null);
      return { online: false, version: null };
    }
  }

  async function pairWithCode(code: string): Promise<string | null> {
    try {
      const res = await fetch(bridge + "/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
        signal: AbortSignal.timeout(15000),
      });
      const data = (await res.json()) as {
        error?: string;
        sessionToken?: string;
        codex?: boolean;
        claude?: boolean;
        agy?: boolean;
        gemini?: boolean;
        grok?: boolean;
        opencode?: boolean;
        acp?: boolean;
        diagnostics?: Partial<Record<CliProvider, CliDiagnostic>>;
        version?: number;
        capabilities?: { parallel?: boolean; runAttach?: boolean };
      };
      if (!res.ok || !data.sessionToken) {
        return data.error || "Invalid pairing code. Check the 6-digit code in PubBug Companion or Terminal.";
      }
      const nextProviders: Record<CliProvider, boolean> = {
        codex: Boolean(data.codex),
        claude: Boolean(data.claude),
        agy: Boolean(data.agy),
        gemini: Boolean(data.gemini),
        grok: Boolean(data.grok),
        opencode: Boolean(data.opencode),
        acp: Boolean(data.acp),
      };
      bridgeSessionRef.current = data.sessionToken;
      bridgeTransportRef.current = "http";
      canRunAttachRef.current = Boolean(data.capabilities?.runAttach);
      saveCompanionSession(data.sessionToken);
      setCompanionOnline(true);
      if (typeof data.version === "number") setCompanionVersion(data.version);
      if (data.diagnostics) setCliDiagnostics(data.diagnostics);
      setCliAgents(nextProviders);
      setCanParallelCli(Boolean(data.capabilities?.parallel));
      pair(false);
      const firstConnected = CLI_PROVIDERS.find((k) => nextProviders[k]);
      if (firstConnected) {
        pick((previous) =>
          isApiProvider(previous)
            ? firstConnected
            : nextProviders[previous]
              ? previous
              : firstConnected,
        );
        setShowSetup(false);
        setMobilePane("thread");
        warn("");
      } else {
        warn("Companion paired, but no signed-in CLI was found. Check the status below or use a Browser API Key.");
      }
      return null;
    } catch {
      setCompanionOnline(false);
      return "Companion is not running on port 3976. Start PubBug Companion or run npx -y https://pubbug.org/companion.tgz.";
    }
  }

  function handleSaveByok(config: ByokConfig) {
    const updated = saveByokConfig(config);
    setByokConfigs(updated);
    setModelByProvider((prev) => ({ ...prev, [config.provider]: config.model }));
    pick(config.provider);
    setMobilePane("thread");
    warn("");
  }

  function handleRemoveByok(target: ByokProvider) {
    const updated = removeByokConfig(target);
    setByokConfigs(updated);
    if (provider === target) {
      const fallback = PROVIDERS.find(
        (k) => k !== target && (isApiProvider(k) ? Boolean(updated[k]) : cliAgents[k]),
      );
      pick(fallback || "codex");
    }
  }

  function link() {
    warn("");
    const popup = window.open(
      "",
      "_blank",
      "popup,width=495,height=420",
    );
    if (popup) {
      try {
        popup.document.title = "Connecting to PubBug Companion…";
        popup.document.body.textContent = "Checking for PubBug Companion on this computer…";
      } catch {}
    }
    void (async () => {
      const status = await probeCompanion();
      if (!status.online) {
        popup?.close();
        pair(false);
        setConnectTab("companion");
        setShowSetup(true);
        return;
      }
      if (popup && popup.closed) {
        pair(false);
        return;
      }
      for (const [runId, activeRun] of Array.from(runsRef.current.entries())) {
        if (isApiProvider(activeRun.provider)) continue;
        runAbortsRef.current.get(runId)?.abort();
        runAbortsRef.current.delete(runId);
        clearRunStream(runId);
        runsRef.current.delete(runId);
      }
      syncRunsState();
      companion.current?.close();
      bridgeSessionRef.current = null;
      bridgeTransportRef.current = "none";
      canRunAttachRef.current = false;
      saveCompanionSession(null);
      setCliAgents(offlineCli);
      setCanParallelCli(false);
      if (popup) {
        popup.location.href = bridge;
        companion.current = popup;
      } else {
        companion.current = null;
      }
      if (!companion.current) {
        setConnectTab("companion");
        setShowSetup(true);
        warn("Popup blocked. Enter the 6-digit code below, or allow popups for PubBug.");
      }
      pair(Boolean(companion.current));
    })();
  }

  function createSessionFromPaper(
    paper: Paper,
    initialAssets?: DossierAssets,
    openLenses = false,
    subLens?: SubLens,
    initialSummary = "",
  ) {
    const linkPreset = pendingAuditLinkRef.current;
    pendingAuditLinkRef.current = null;
    const chosenProvider = linkPreset?.provider ?? provider;
    const firstModel = linkPreset?.model ?? modelByProvider[chosenProvider];
    const firstThread: AuditThread = {
      id: "main",
      title: "Main audit",
      createdAt: Date.now(),
      provider: chosenProvider,
      ...(firstModel ? { model: firstModel } : {}),
    };
    const matchedAssignment =
      assignment && paper.doi.toLowerCase() === assignment.doi.toLowerCase()
        ? assignment
        : undefined;
    const summary = initialSummary;
    const id = Date.now() + "-" + crypto.randomUUID();
    if (linkPreset && (linkPreset.playbook || linkPreset.focus)) {
      const defaultPlaybook =
        WORKFLOW_MODES.find((w) => w.id === workflowMode)?.defaultPlaybook ||
        "full";
      drafts.current.set(id + "/main", {
        question: linkPreset.focus ?? "",
        selection: "",
        provider: chosenProvider,
        model: firstModel ?? "",
        playbook: linkPreset.playbook ?? defaultPlaybook,
      });
    }
    const next: Session = {
      ...paper,
      ...(matchedAssignment ? { assignment: matchedAssignment } : {}),
      ...(summary ? { dossierSummary: summary } : {}),
      workflow: workflowMode,
      id,
      reviews: [],
      threads: [firstThread],
      pinnedDrafts: [],
      notes: "",
    };
    if (initialAssets && countDossierAttachments(initialAssets) > 0) {
      setDossierBySession((prev) => ({ ...prev, [id]: initialAssets }));
    }
    if (subLens) setPreferredSubLens(subLens);
    persistSession(next);
    show(next);
    if (openLenses) {
      setShowInspector(true);
      setInspectorTab("lenses");
      setMobilePane("inspector");
    }
    if (assignment && !next.assignment) {
      warn("Opened as a separate audit because the DOI does not match the community check. Select New audit and load the matching DOI to return.");
    }
  }

  async function loadDossier(files: FileList | File[]) {
    const list = Array.from(files);
    if (!list.length || busy) return;
    if (list.length === 1 && list[0]?.name.toLowerCase().endsWith(".pdf")) {
      await load(list[0]);
      return;
    }
    warn("");
    wait(true);
    try {
      const { buildDossierSummary, ingestDossierFiles } = await import("@/lib/dossier");
      const result = await ingestDossierFiles(list);
      let paper: Paper;
      const hasSupplements = countDossierAttachments(result.assets) > 0;
      if (result.pdfFile) {
        paper = await extract(result.pdfFile);
      } else if (result.textContent && result.textTitle) {
        paper = {
          title: result.textTitle,
          doi: sourcePaperDoi(result.textContent),
          text: result.textContent,
          coverage: result.textCoverage || "Local manuscript text",
          existing: [],
        };
      } else if (hasSupplements) {
        paper = {
          title: result.assets.attachedNames[0] || "Local dossier",
          doi: "",
          text: "",
          coverage: `Files only · ${result.assets.attachedNames.length} attached · no manuscript text`,
          existing: [],
        };
      } else {
        throw Error(
          result.errors[0] ||
            "Drop a PDF, .tex/.md manuscript, .xlsx/.csv source data, figures, .py/.ipynb code, or .bib/.ris file.",
        );
      }
      createSessionFromPaper(
        paper,
        hasSupplements ? result.assets : undefined,
        hasSupplements && !result.pdfFile && !result.textContent,
        result.defaultLens,
        hasSupplements ? buildDossierSummary(result.assets) : "",
      );
      if (result.errors.length > 0) warn(result.errors.join(" "));
    } catch (e) {
      warn(e instanceof Error ? e.message : "Could not read dropped files.");
    } finally {
      wait(false);
    }
  }

  async function attachFilesToOpenSession(files: FileList | File[]) {
    if (!session) return;
    const { buildDossierSummary, ingestDossierFiles } = await import("@/lib/dossier");
    const currentAssets = dossierBySession[session.id] ?? emptyDossierAssets();
    const result = await ingestDossierFiles(files, currentAssets);
    warn(result.errors.join(" "));
    if (countDossierAttachments(result.assets) > countDossierAttachments(currentAssets)) {
      setDossierBySession((prev) => ({ ...prev, [session.id]: result.assets }));
      setPreferredSubLens(result.defaultLens);
      const summary = buildDossierSummary(result.assets);
      if (summary !== (session.dossierSummary || "")) {
        persistSession({ ...session, dossierSummary: summary });
      }
      setShowInspector(true);
      setInspectorTab("lenses");
      setMobilePane("inspector");
    }
  }

  async function load(file?: File, overrideIdentifier?: string) {
    if (busy) return;
    warn("");
    const controller = new AbortController();
    wait(true);
    try {
      let paper: Paper;
      if (file) {
        paper = await extract(file);
      } else {
        const rawInput = (overrideIdentifier ?? input).trim();
        const arxiv = rawInput.match(/^(?:arxiv:\s*|https?:\/\/arxiv\.org\/(?:abs|pdf|html)\/)?(\d{4}\.\d{4,5}(?:v\d+)?)(?:\.pdf)?\/?$/i);
        const id = arxiv?.[1] || paperIdentifier(rawInput);
        if (!id || /^PMC/i.test(id)) throw Error("Enter a DOI, PubMed ID or arXiv identifier. To check a passage, choose Paste text / table.");
        setLookup(controller);
        const res = await fetch("/api/audit", {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input: id }),
        });
        if (res.status === 429) throw Error("Too many paper lookups. Try again in a few minutes or open a PDF here.");
        if (!res.ok && res.status >= 500) throw Error("The paper lookup is unavailable. Try again or open a PDF here.");
        const data: PaperAuditReport & { error?: string } = await res.json();
        if (!res.ok) throw Error(data.error || "Check the identifier or open a PDF here.");
        const p = data.paper;
        if (!p?.fullTextExcerpt?.trim())
          throw Error("No source text available. Load a PDF instead.");
        paper = {
          title: p.title || rawInput,
          doi: p.doi || (p.pmid ? "PMID:" + p.pmid : ""),
          text: p.fullTextExcerpt.slice(0, 150000),
          coverage: [
            p.fullTextSource || "Text returned by the paper lookup",
            p.fullTextFallbackReason,
            p.fullTextTruncated || p.fullTextExcerpt.length > 150000
              ? "Partial text."
              : "",
            p.isRetracted ? "Retracted." : "",
            p.updates.map((u) => u.label + " " + u.doi).join(" "),
          ]
            .filter(Boolean)
            .join(" "),
          existing: data.existingFindings.map((i) => i.id),
          authors: p.authors,
          journal: p.journal,
          year: p.publishedYear,
          ...(p.pmid !== undefined ? { pmid: p.pmid } : {}),
          ...(p.pmcid !== undefined ? { pmcid: p.pmcid } : {}),
          ...(p.openAccessUrl !== undefined ? { openAccessUrl: p.openAccessUrl } : {}),
          isRetracted: p.isRetracted,
          updates: p.updates,
          retractedReferences: p.retractedReferences,
        };
      }
      if (!controller.signal.aborted) createSessionFromPaper(paper);
    } catch (e) {
      if (!controller.signal.aborted) warn(!file && (e instanceof TypeError || e instanceof SyntaxError)
        ? "Could not retrieve this paper. Check the identifier and your connection, or open a PDF here."
        : (e as Error).message);
    } finally {
      setLookup(null);
      wait(false);
    }
  }

  function loadPasted(source = pasteText) {
    const scrubbedText = scrubInvisibleUnicode(source);
    const scrubbedTitle = scrubInvisibleUnicode(pasteTitle);
    const clean = scrubbedText.text.trim().slice(0, 150000);
    if (!clean) {
      warn("Paste a result or table first.");
      return;
    }
    createSessionFromPaper({
      title: scrubbedTitle.text.trim() || (/^[^\n\t|]{1,65}\n/.test(clean) ? clean.split(/\n/)[0] : "") || (/\t|\|/.test(clean) ? "Pasted table" : "Pasted result"),
      doi: sourcePaperDoi(clean),
      text: clean.slice(0, 150000),
      coverage: `Pasted text (${clean.length.toLocaleString()} characters).${scrubbedText.text.trim().length > clean.length ? " Partial text." : ""}`,
      existing: [],
    });
    const totalStripped = scrubbedText.strippedCount + scrubbedTitle.strippedCount;
    if (totalStripped > 0) {
      const kinds = [...new Set([...scrubbedText.kinds, ...scrubbedTitle.kinds])];
      warn(
        `Removed ${totalStripped} hidden Unicode character(s) (${kinds.join(", ")}) from pasted text. Check the text before running.`,
      );
    }
    if (!connected) {
      setShowInspector(true);
      setMobilePane("inspector");
    }
    setPasteTitle("");
    setPasteText("");
    setShowPaste(false);
  }

  function pickSessionFile() {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = ".json,application/json";
    picker.addEventListener("change", () => {
      const file = picker.files?.[0];
      if (file) void importSessionFile(file);
    });
    picker.click();
  }

  async function importSessionFile(file: File) {
    try {
      const imported = restoreSession(JSON.parse(await file.text()));
      persistSession(imported);
      show(imported);
      setInspectorTab("findings");
      setMobilePane("inspector");
      setShowInspector(true);
    } catch (e) {
      warn((e as Error).message || "Could not import session file.");
    }
  }

  function createThread(title?: string, prov?: Provider): string | null {
    if (!session) return null;
    const existing = ensureThreads(session);
    const nextNum = existing.length + 1;
    const id = "t-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
    const chosenProvider = prov || provider;
    const chosenModel = modelByProvider[chosenProvider];
    const nextThread: AuditThread = {
      id,
      title: title || `Thread ${nextNum}`,
      createdAt: Date.now(),
      provider: chosenProvider,
      ...(chosenModel ? { model: chosenModel } : {}),
    };
    const nextSession: Session = {
      ...session,
      threads: [...existing, nextThread],
    };
    persistSession(nextSession);
    focusThread(nextSession, nextThread);
    return id;
  }

  function deleteThread(threadId: string) {
    if (!session) return;
    const existing = ensureThreads(session);
    if (existing.length <= 1) return;
    if (activeRuns.some(run => run.sessionId === session.id && run.threadId === threadId)) {
      warn("Stop the running review before deleting its thread.");
      return;
    }
    const removedThread = existing.find((t) => t.id === threadId);
    const previousSession = session;
    const remaining = existing.filter((t) => t.id !== threadId);
    const firstId = existing[0]?.id ?? "main";
    const remainingReviews = session.reviews.filter(
      (r) => (r.threadId || firstId) !== threadId,
    );
    const remainingRequests = session.requests?.filter(r => r.threadId !== threadId);
    const nextSession: Session = {
      ...session,
      threads: remaining,
      ...(remainingRequests !== undefined ? { requests: remainingRequests } : {}),
      reviews: remainingReviews,
    };
    persistSession(nextSession);
    const fallbackThread = remaining[0];
    if (effectiveThreadId === threadId && fallbackThread) {
      focusThread(nextSession, fallbackThread);
    }
    if (removedThread) {
      showUndo(`Removed thread "${removedThread.title}"`, () => {
        persistSession(previousSession);
        focusThread(previousSession, removedThread);
      });
    }
  }

  function launchRun(
    mode: Review["mode"],
    opts?: {
      provider?: Provider;
      playbook?: PlaybookId;
      question?: string;
      threadId?: string;
      selection?: string;
      sessionOverride?: Session;
    },
  ) {
    const targetSession = opts?.sessionOverride || session;
    const targetProvider = opts?.provider || provider;
    if (!targetSession || !agents[targetProvider]) return;
    if (!targetSession.text.trim()) {
      warn("No manuscript text loaded. Start a new audit with the paper to run a review.");
      return;
    }
    const usingApi = isApiProvider(targetProvider);
    const usingHttpBridge = !usingApi && bridgeTransportRef.current === "http" && Boolean(bridgeSessionRef.current);
    const usingPopupBridge = !usingApi && bridgeTransportRef.current === "popup" && Boolean(companion.current);
    if (!usingApi && !usingHttpBridge && !usingPopupBridge) return;
    if (!canParallel && runsRef.current.size > 0) return;
    if (canParallel && runsRef.current.size >= 4) {
      warn("You can run up to 4 agents at once.");
      return;
    }

    const targetThreadId = opts?.threadId || effectiveThreadId;
    const targetPlaybook = mode === "Blind review" ? "blind" : opts?.playbook || playbook;
    const targetModel = modelByProvider[targetProvider] || "";
    const taskQuestion =
      mode === "Blind review"
        ? ""
        : opts?.question !== undefined
          ? opts.question
          : question;
    const targetSelection =
      mode === "Blind review"
        ? undefined
        : opts?.selection !== undefined
          ? opts.selection
          : attachedSelection || undefined;

    const priorForPrompt =
      mode === "Challenge" || mode === "Follow-up"
        ? reviewsForThread(targetSession, targetThreadId)
        : [];

    const text = prompt(targetSession, mode, taskQuestion, priorForPrompt, {
      playbook: targetPlaybook,
      ...(targetSelection !== undefined ? { selection: targetSelection } : {}),
    });
    if (text.length > 240000) {
      warn("This review is too large. Try a blind review or a shorter PDF.");
      return;
    }

    const id = crypto.randomUUID();
    const request: AuditRequest = {
      id,
      sessionId: targetSession.id,
      threadId: targetThreadId,
      provider: targetProvider,
      model: targetModel,
      mode,
      playbook: targetPlaybook,
      question: taskQuestion,
      ...(targetSelection !== undefined ? { selection: targetSelection } : {}),
      startedAt: Date.now(),
    };
    saveRequest(request);
    const runObj: ActiveRun = {
      ...request,
      log: [
        `${PROVIDER_NAMES[targetProvider]}${targetModel ? " (" + targetModel + ")" : ""} · ${mode}`,
      ],
    };
    if (mode !== "Blind review" && opts?.question === undefined) {
      ask("");
      setAttachedSelection("");
    }
    clearRunStream(id);
    runsRef.current.set(id, runObj);
    syncRunsState();
    warn("");

    if (usingApi) {
      const cfg = byokConfigs[targetProvider];
      if (!cfg) {
        finishClientRunError(id, `Configure ${PROVIDER_NAMES[targetProvider]} in Connect agents first.`);
        return;
      }
      const ctrl = new AbortController();
      runAbortsRef.current.set(id, ctrl);
      void runByokStream(
        { ...cfg, model: targetModel || cfg.model },
        text,
        {
          onProgress: (msg) => pushClientProgress(id, msg),
          onDelta: (chunk) => pushClientDelta(id, chunk),
        },
        ctrl.signal,
      ).then(
        (resultText) => finishClientRunSuccess(id, resultText),
        (err: unknown) =>
          finishClientRunError(
            id,
            ctrl.signal.aborted
              ? "Stopped"
              : err instanceof Error
                ? err.message
                : "API request failed.",
          ),
      );
      return;
    }

    if (usingHttpBridge && bridgeSessionRef.current) {
      const sessionToken = bridgeSessionRef.current;
      const ctrl = new AbortController();
      runAbortsRef.current.set(id, ctrl);
      void (async () => {
        try {
          const response = await fetch(bridge + "/run", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-PubBug-Session": sessionToken,
            },
            body: JSON.stringify({
              id,
              provider: targetProvider,
              model: targetModel || undefined,
              prompt: text,
              ...(canRunAttachRef.current || (companionVersion !== null && companionVersion >= 4)
                ? { keepAliveOnDisconnect: true }
                : {}),
            }),
            signal: ctrl.signal,
          });
          if (!response.ok || !response.body) {
            if (response.status === 403) saveCompanionSession(null);
            throw Error(
              response.status === 403
                ? "Local companion session expired. Reconnect or re-pair."
                : `Local companion returned HTTP ${response.status}.`,
            );
          }
          const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
          let buffer = "";
          let settled = false;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += value;
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";
            for (const line of lines) {
              if (!line.trim()) continue;
              const ev = JSON.parse(line) as {
                kind?: string;
                code?: string;
                retryAfter?: string;
                message?: string;
                text?: string;
              };
              if (ev.kind === "progress" && ev.message) pushClientProgress(id, ev.message);
              else if (ev.kind === "delta" && typeof ev.text === "string") pushClientDelta(id, ev.text);
              else if (ev.kind === "error") {
                settled = true;
                finishClientRunError(id, formatCompanionError(ev));
              } else if (ev.kind === "result" && typeof ev.text === "string") {
                settled = true;
                finishClientRunSuccess(id, ev.text);
              }
            }
          }
          if (!settled) {
            finishClientRunError(id, "Companion disconnected before sending a report.");
          }
        } catch (err) {
          if (unmountedRef.current) return;
          finishClientRunError(
            id,
            ctrl.signal.aborted
              ? "Stopped"
              : err instanceof Error
                ? err.message
                : "Connection lost. Reconnect the local companion.",
          );
        }
      })();
      return;
    }

    companion.current?.postMessage(
      {
        kind: "run",
        id,
        provider: targetProvider,
        model: targetModel || undefined,
        prompt: text,
      },
      bridge,
    );
  }

  function runDualBlind() {
    runPair();
  }

  function runPair(task?: Assignment) {
    if (!session?.text.trim() || !canRunPair) return;
    if (runsRef.current.size > 2) {
      warn("Wait for two free agent slots.");
      return;
    }
    const pairThreads: AuditThread[] = pairProviders.map((pairProvider) => {
      const pairModel = modelByProvider[pairProvider];
      return {
        id: crypto.randomUUID(),
        title: PROVIDER_SHORT[pairProvider] + (task ? " check" : " blind"),
        createdAt: Date.now(),
        provider: pairProvider,
        ...(pairModel ? { model: pairModel } : {}),
      };
    });
    const nextSession: Session = { ...session, threads: [...ensureThreads(session), ...pairThreads] };
    persistSession(nextSession);
    if (pairThreads[0]) focusThread(nextSession, pairThreads[0]);
    setMobilePane("thread");
    for (const thread of pairThreads) {
      launchRun(task ? "Audit" : "Blind review", {
        provider: thread.provider,
        playbook: task ? "full" : "blind",
        question: task ? assignmentPrompt(task) : "",
        selection: "",
        threadId: thread.id,
        sessionOverride: nextSession,
      });
    }
  }

  function stopRun(jobId?: string) {
    if (jobId) {
      runAbortsRef.current.get(jobId)?.abort();
    } else {
      for (const ctrl of runAbortsRef.current.values()) ctrl.abort();
    }
    if (bridgeTransportRef.current === "http" && bridgeSessionRef.current) {
      void fetch(bridge + "/stop", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-PubBug-Session": bridgeSessionRef.current,
        },
        body: JSON.stringify(jobId ? { id: jobId } : {}),
      }).catch(() => {});
    }
    companion.current?.postMessage(
      jobId ? { kind: "stop", id: jobId } : { kind: "stop" },
      bridge,
    );
  }

  function importManualResponse(rawText: string, mode: Review["mode"]) {
    if (!session) return;
    const manualSelection =
      mode === "Blind review" ? undefined : attachedSelection || undefined;
    const reviewItem = parseReview(
      rawText,
      provider,
      mode,
      mode === "Blind review" ? "" : question || "Imported external audit JSON",
      session,
      {
        threadId: effectiveThreadId,
        playbook,
        ...(manualSelection !== undefined ? { selection: manualSelection } : {}),
      },
    );
    const nextSession: Session = {
      ...session,
      threads: ensureThreads(session),
      reviews: [...session.reviews, { ...reviewItem, imported: true }],
    };
    persistSession(nextSession);
    ask("");
    setAttachedSelection("");
  }

  function handleJumpToQuote(quote: string, position?: number) {
    setHighlightOffset(position);
    const reading = scan.calculations.find(row => (position === undefined || row.position === position) && row.excerpt === quote);
    if (reading) setReadingId(reading.id);
    setHighlightQuote(quote);
    setInspectorTab("paper");
    setShowInspector(true);
    setMobilePane("inspector");
  }

  function handleAskAbout(promptText: string, excerpt?: string) {
    ask(promptText);
    setPlaybook("full");
    requestAnimationFrame(() => {
      const field = document.querySelector<HTMLTextAreaElement>(".composer-input-wrap textarea");
      field?.focus({preventScroll:true});
      field?.scrollIntoView({block:"nearest",behavior:"instant"});
    });
    setAttachedSelection(excerpt || "");
    setMobilePane("thread");
  }

  function handleChallengeDraft(draft: Draft, originProvider: Provider) {
    const target: Provider =
      PROVIDERS.find((k) => k !== originProvider && agents[k]) || provider;
    const q = `Challenge the finding at ${draft.location} ("${draft.excerpt.slice(0, 120)}"). Recalculate ${draft.proof.method} from the paper text and test whether rounding, subgroup denominators, or alternative definitions explain it.`;
    if (agents[target] && (canParallel || runsRef.current.size === 0)) {
      pick(target);
      launchRun("Challenge", {
        provider: target,
        playbook: "challenge",
        question: q,
        selection: draft.excerpt,
      });
    } else {
      ask(q);
      setAttachedSelection(draft.excerpt);
    }
  }

  function handlePinDraft(draft: Draft) {
    if (!session) return;
    const {problem} = draftEvidence(session.text,draft);
    if (problem) {warn(problem); return;}
    const existing = session.pinnedDrafts || [];
    const key = findingKey(draft);
    if (existing.some((d) => findingKey(d) === key)) return;
    persistSession({
      ...session,
      pinnedDrafts: [draft, ...existing],
    });
  }

  function handleUpdateNotes(notes: string) {
    if (!session) return;
    persistSession({ ...session, notes });
  }

  function handleUpdateDossierAssets(nextAssets: DossierAssets, dossierSummary: string) {
    if (!session) return;
    setDossierBySession((prev) => ({ ...prev, [session.id]: nextAssets }));
    if (session.dossierSummary !== dossierSummary) {
      persistSession({ ...session, dossierSummary });
    }
  }

  function handleSelectWorkflow(mode: WorkflowMode) {
    setWorkflowMode(mode);
    if (!session && !assignment && !pasteText.trim()) setShowPaste(mode !== "audit");
    const meta = WORKFLOW_MODES.find((w) => w.id === mode);
    if (meta) setPlaybook(meta.defaultPlaybook);
    if (session && session.workflow !== mode) {
      persistSession({ ...session, workflow: mode });
    }
  }

  const filteredSessions = useMemo(() => {
    const q = sessionFilter.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.doi.toLowerCase().includes(q) ||
        (s.journal || "").toLowerCase().includes(q),
    );
  }, [sessions, sessionFilter]);

  const totalRunning = activeRuns.length;
  const previousCheck = assignment && sessions.find(s => s.assignment?.key === assignment.key);

  const paletteCommands = useMemo<StudioCommand[]>(() => {
    const list: StudioCommand[] = [
      {
        id: "new-audit",
        group: "Paper",
        label: "New audit / load paper",
        hint: "DOI, PDF, or paste",
      },
      {
        id: "load-demo",
        group: "Paper",
        label: "Open Figure 1G source data",
        hint: "Feng et al. · 501 rows",
      },
      {
        id: "connect-agents",
        group: "Agents",
        label: connected ? "Reconnect local companion" : "Connect local agents",
        hint: "Codex / Claude Code / Gemini / Grok Build / Antigravity",
      },
    ];
    if (session) {
      list.push(
        {
          id: "new-thread",
          group: "Thread",
          label: "New independent thread on this paper",
        },
        ...(canRunPair
          ? [
              {
                id: "dual-blind",
                group: "Agents",
                label: `Run independent ${pairProviders.map((k) => PROVIDER_SHORT[k]).join(" and ")} reviews`,
                hint: "Parallel blind threads",
              },
            ]
          : []),
        ...PLAYBOOKS.slice(0, 9).map((pb) => ({
          id: "pb-" + pb.id,
          group: "Playbook",
          label: `${pb.slash} · ${pb.label}`,
          hint: "Select for next review",
        })),
        ...(
          [
            ["forensics", "Local checks"],
            ["paper", "Paper reader"],
            ["lenses", "Source Data, Figures, Spectra & Code lenses"],
            ["findings", "Findings ledger"],
            ["calculator", "Proof calculator"],
          ] as const
        ).map(([t, label]) => ({
          id: "tab-" + t,
          group: "Inspector",
          label: `Open ${label}`,
        })),
        {
          id: "copy-dossier",
          group: "Export",
          label: "Copy Markdown audit dossier",
        },
      );
    }
    for (const s of sessions.slice(0, 8)) {
      list.push({
        id: "paper-" + s.id,
        group: "Switch paper",
        label: s.title,
        hint: s.doi || `${s.reviews.length} runs`,
      });
    }
    return list;
  }, [session, sessions, connected, canRunPair, pairProviders]);

  function handleRunCommand(id: string) {
    if (id === "new-audit") {
      show();
      return;
    }
    if (id === "load-demo") {
      void openWorkbook();
      return;
    }
    if (id === "connect-agents") {
      link();
      return;
    }
    if (id === "new-thread") {
      createThread();
      return;
    }
    if (id === "dual-blind") {
      runDualBlind();
      return;
    }
    if (id.startsWith("pb-")) {
      const pb = PLAYBOOKS.find((p) => "pb-" + p.id === id);
      if (pb) {
        setPlaybook(pb.id);
        setMobilePane("thread");
      }
      return;
    }
    if (id.startsWith("tab-")) {
      const tabName = id.slice(4);
      if (
        tabName === "forensics" ||
        tabName === "paper" ||
        tabName === "lenses" ||
        tabName === "findings" ||
        tabName === "calculator"
      ) {
        setInspectorTab(tabName);
        setShowInspector(true);
        setMobilePane("inspector");
      }
      return;
    }
    if (id === "copy-dossier" && session) {
      navigator.clipboard
        .writeText(exportDossierMarkdown(session, false, scan))
        .catch(() => {});
      return;
    }
    if (id.startsWith("paper-")) {
      const target = sessions.find((s) => "paper-" + s.id === id);
      if (target) show(target);
    }
  }

  const companionSetupCard = (
    <ConnectPanel
      key={connectTab}
      initialTab={connectTab}
      initialAgent={initialAgent}
      windows={windows}
      pending={pending}
      companionOnline={companionOnline}
      companionVersion={companionVersion}
      cliDiagnostics={cliDiagnostics}
      byokConfigs={byokConfigs}
      onTryConnect={link}
      onDetectCompanion={() => {
        void probeCompanion();
      }}
      onPairWithCode={pairWithCode}
      onSaveByok={handleSaveByok}
      onRemoveByok={handleRemoveByok}
      manifest={manifest}
    />
  );

  return (
    <div className={`${session ? "studio studio-open" : "studio studio-start"} ${polish.studio}`}>
      <div className="studio-head" id="agent-setup">
        <div className="studio-head-title">
          <h1>Audit Studio</h1>
          {session && <button type="button" className="run" disabled={busy} onClick={() => show()}>
            <Plus size={15}/> New audit
          </button>}
          {session && (
            <button
              type="button"
              className="chip-btn studio-sidebar-toggle"
              aria-expanded={showSessions}
              onClick={() => setShowSessions((v) => !v)}
              title="Toggle Papers sidebar"
            >
              {showSessions ? (
                <PanelLeftClose size={15} />
              ) : (
                <PanelLeftOpen size={15} />
              )}
              <span>Papers</span>
            </button>
          )}
        </div>
        <div className="studio-head-actions">
          {connected ? (
            <>
              <span className="pill pill-verified">
                <span className="status-dot" aria-hidden="true" />
                Connected · {connectedLabels}
                {canParallel ? " · parallel" : ""}
              </span>
              <button
                type="button"
                className="chip-btn"
                onClick={() => setShowSetup((v) => !v)}
              >
                {showSetup ? "Hide setup" : "Manage agents"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="chip-btn"
                onClick={() => {
                  setConnectTab("companion");
                  setShowSetup((v) => (connectTab === "companion" ? !v : true));
                }}
              >
                {showSetup && connectTab === "companion" ? "Hide setup" : "Companion setup"}
              </button>
              <button
                type="button"
                className="chip-btn studio-api-setup"
                onClick={() => {
                  setConnectTab("api");
                  setShowSetup((v) => (connectTab === "api" ? !v : true));
                }}
              >
                API key
              </button>
            </>
          )}
          {totalRunning > 0 && (
            <span className="pill">
              <span className="pulse-dot" />
              {totalRunning} running
            </span>
          )}
          <CommandTrigger onClick={() => setCmdOpen(true)} />
          <button
            type="button"
            className="run"
            disabled={busy}
            onClick={link}
          >
            <Plug size={15} />
            {connected
              ? "Reconnect"
              : pending
                ? "Retry connection"
                : "Connect agents"}
          </button>
          {session && (
            <button
              type="button"
              className="chip-btn studio-inspector-toggle"
              aria-expanded={showInspector}
              onClick={() => setShowInspector((v) => !v)}
              title="Toggle Paper & Forensics inspector"
            >
              {showInspector ? (
                <PanelRightClose size={15} />
              ) : (
                <PanelRightOpen size={15} />
              )}
              <span>Inspector</span>
            </button>
          )}
        </div>
      </div>

      {(showSetup || pending) && companionSetupCard}
      {sessions.filter(s => saves[s.id] === "failed").map(s => (
        <div className="notice" role="alert" key={s.id}>
          Couldn't save "{s.title}" in this browser. Export the session before leaving.{" "}
          <button className="run" onClick={() => persistSession(s)}>Retry save</button>
        </div>
      ))}

      {error && session && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}

      {undoNotice && (
        <div className="undo-toast" role="status" aria-live="polite">
          <span>{undoNotice.label}</span>
          <div className="forensic-actions">
            <button
              type="button"
              className="run"
              onClick={() => {
                const restore = undoNotice.restore;
                clearUndo();
                restore();
              }}
            >
              Undo
            </button>
            <button
              type="button"
              className="chip-btn"
              onClick={clearUndo}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div
        className={
          [
            "studio-layout",
            session && showInspector ? "studio-layout-3col" : "",
            !session || !showSessions ? "studio-sidebar-hidden" : "",
          ]
            .filter(Boolean)
            .join(" ")
        }
      >
        {sessions.length > 0 && (!session || showSessions) && (
        <div className="studio-sessions">
          <div className="studio-sessions-top">
            <h2>{session ? "Papers" : "Recent audits"}</h2>
            {session && <button type="button" className="chip-btn session-import-btn"
              title="Import session JSON" aria-label="Import session JSON" onClick={pickSessionFile}>
              <Upload size={15} />
            </button>}
            {!session && <small>Saved in this browser</small>}
          </div>
          {sessions.length > 2 && (
            <div className="session-search">
              <Search size={13} />
              <input
                value={sessionFilter}
                onChange={(e) => setSessionFilter(e.target.value)}
                placeholder="Filter papers…"
                aria-label="Filter saved papers"
              />
            </div>
          )}

          {activeRuns.length > 0 && <div className="session-list">
            <h2>Running ({activeRuns.length})</h2>
            {activeRuns.map(run => {
              const paper = sessions.find(p => p.id === run.sessionId);
              const thread = paper && ensureThreads(paper).find(t => t.id === run.threadId);
              if (!paper || !thread) return null;
              return <button key={run.id} type="button" onClick={() => {
                show(paper);
                focusThread(paper, thread);
                setMobilePane("thread");
              }}>
                <span className="session-item-title">{PROVIDER_NAMES[run.provider]} · {thread.title}</span>
                <small className="session-item-meta">{paper.title}</small>
              </button>;
            })}
          </div>}
          {!filteredSessions.length && <small role="status">No saved papers match this search.</small>}
          <div className="session-list">
            {filteredSessions.map((s) => {
              const findingCount = new Set([
                ...(s.pinnedDrafts || []), ...s.reviews.flatMap(getReviewDrafts),
              ].map(findingKey)).size;
              const isRunningHere = activeRuns.some(
                (r) => r.sessionId === s.id,
              );
              return (
                <button
                  type="button"
                  key={s.id}
                  aria-pressed={session?.id === s.id}
                  onClick={() => show(s)}
                >
                  <span className="session-item-title">
                    {isRunningHere && <span className="pulse-dot" />}
                    {s.title}
                  </span>
                  <small className="session-item-meta">
                    {s.assignment && "Community check · "}{s.reviews.length ? `${s.reviews.length} review${s.reviews.length === 1 ? "" : "s"}` : "Local checks"}
                    {findingCount > 0 ? ` · ${findingCount} finding${findingCount === 1 ? "" : "s"}` : ""} ·{" "}
                    {new Date(Number(s.id.split("-")[0])).toLocaleDateString()}
                  </small>
                </button>
              );
            })}
          </div>

          {session && (
            <div className="session-footer-actions">
              <button
                type="button"
                className="chip-btn"
                onClick={() => {
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(
                    new Blob([JSON.stringify({...session, requests: undefined}, null, 2)], {
                      type: "application/json",
                    }),
                  );
                  a.download = "pubbug-session.json";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                }}
              >
                <Download size={12} />
                Export JSON
              </button>
              <button
                type="button"
                className="chip-btn danger-chip"
                disabled={deleting || activeRuns.some((r) => r.sessionId === session.id)}
                onClick={async () => {
                  const snapshot = session;
                  setDeleting(true);
                  try {
                    await removePaper(snapshot.id);
                    sessionsRef.current = sessionsRef.current.filter(s => s.id !== snapshot.id);
                    setSessions(sessionsRef.current);
                    setActiveSessionId(id => id === snapshot.id ? undefined : id);
                    showUndo(`Removed "${snapshot.title}"`, () => {
                      persistSession(snapshot);
                      show(snapshot);
                    });
                  } catch {
                    warn("Could not remove the paper from this browser. Try again.");
                  } finally {
                    setDeleting(false);
                  }
                }}
              >
                <Trash2 size={12} />
                Delete
              </button>
            </div>
          )}
        </div>
        )}

        <div className="studio-main">
          {session && (
            <div ref={heading} className="paper-heading" tabIndex={-1}>
              <div className="paper-identity">
                <h2>{session.title}</h2>
                <div className="paper-summary">
                  <small>{session.doi && (paperIdentifier(session.doi) ? <><a href={paperLink(session.doi)}>Paper record</a> · </> : session.doi + " · ")}{session.coverage}</small>
                  <span role="status" className="paper-save">
                    {saves[session.id] === "saving" ? "Saving…" : saves[session.id] === "failed" ? "Unsaved" : "Saved locally"}
                  </span>
                </div>
              </div>
              {!session.practice && <div className="studio-paper-meta-row">
                {session.isRetracted && <span className="pill pill-retracted">Retracted</span>}
                {session.existing.length > 0 && <button type="button" className="chip-btn" onClick={()=>{
                  setShowInspector(true);
                  setInspectorTab("paper");
                  setMobilePane("inspector");
                }}>{session.existing.length === 1 ? "1 existing report" : session.existing.length + " existing reports"}</button>}
                <WorkflowSelect value={session.workflow || workflowMode} onChange={handleSelectWorkflow} disabled={busy || Boolean(session.assignment)}/>
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => {
                    setShowInspector(true);
                    setInspectorTab("lenses");
                    setMobilePane("inspector");
                  }}
                >
                  Attach files
                </button>
                <a
                  className="studio-lab-bridge"
                  href={
                    session.doi && (!session.workflow || session.workflow === "audit")
                      ? "/lab?q=" + encodeURIComponent(session.doi)
                      : "/lab"
                  }
                >
                  Forensic Lab
                </a>
                {countDossierAttachments(dossierBySession[session.id]) > 0 && (
                  <small>Attached files clear on reload; export session JSON to keep the summary.</small>
                )}
              </div>}
            </div>
          )}
          {session && session.requests?.filter(r => !activeRuns.some(active => active.id === r.id)).map(request =>
            <div className="audit-next" key={request.id}>
              <strong>{PROVIDER_NAMES[request.provider]} · {request.mode} · {threads.find(t => t.id === request.threadId)?.title}</strong>
              <p>{request.error || "Interrupted before a report was saved."} {request.question.slice(0,120)}</p>
              <button onClick={() => restoreRequest(session, request)}>Restore request</button>
              <button className="run" onClick={() => saveRequest(request, true)}>Dismiss</button>
            </div>)}
          {session && session.reviews.length >= 2 && <CompareReports key={session.id} session={session} jump={handleJumpToQuote} open={review => {
            const targetThread = threads.find(t => t.id === review.threadId) || threads[0];
            if (targetThread) focusThread(session, targetThread);
            setMobilePane("thread");
          }}/>}
          {session && initialAgent && !connected && !showSetup && !pending && (
            <div className="audit-next">
              <strong>Review with {PROVIDER_NAMES[provider]}</strong>
              <p>Local checks are ready. Connect your account, then select Run audit to send the text (uses your provider allowance).</p>
              <button onClick={() => {
                setShowSetup(true);
                document.getElementById("agent-setup")?.scrollIntoView({block: "start"});
              }}>Set up {PROVIDER_NAMES[provider]}</button>
              <button className="run" onClick={link}>Companion is running · Connect</button>
            </div>
          )}
          {session?.assignment ? (
            (() => {
              const sessionAssignment = session.assignment;
              return (
                <CommunityCheck task={sessionAssignment} reviews={session.reviews}
                  pair={canRunPair ? () => runPair(sessionAssignment) : undefined}
                  pairLabel={pairProviders.map((k) => PROVIDER_SHORT[k]).join(" + ")}
                  focus={() => {
                    ask(assignmentPrompt(sessionAssignment));
                    setMobilePane("thread");
                  }} />
              );
            })()
          ) : !session && assignment ? (
            <CommunityCheck task={assignment} resume={previousCheck ? () => show(previousCheck) : undefined} />

          ) : null}
          {!session ? (
            <StudioLauncher
              cancelLookup={lookup ? () => lookup.abort() : undefined}
              workflow={workflowMode}
              onWorkflow={handleSelectWorkflow}
              assigned={Boolean(assignment)}
              paste={showPaste}
              onPaste={value => { setShowPaste(value); warn(""); }}
              identifier={input}
              onIdentifier={value => { edit(value); warn(""); }}
              title={pasteTitle}
              onTitle={setPasteTitle}
              text={pasteText}
              onText={setPasteText}
              busy={busy}
              error={error}
              onFind={id => {edit(id); void load(undefined,id);}}
              onOpen={() => loadPasted()}
              onFiles={files => void loadDossier(files)}
              onImport={pickSessionFile}
              onExample={() => {
                const previous = sessions.find(s => s.practice && s.text === examplePaper.text && s.title === examplePaper.title);
                if (previous) show(previous);
                else createSessionFromPaper(examplePaper);
                setInspectorTab("forensics");
                setMobilePane("inspector");
              }}
              onWorkbook={() => void openWorkbook()}
            />
          ) : (
            <div
              className={workspaceDragging ? "studio-workspace drop-active" : "studio-workspace"}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes("Files")) {
                  e.preventDefault();
                  setWorkspaceDragging(true);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setWorkspaceDragging(false);
                }
              }}
              onDrop={(e) => {
                if (!e.dataTransfer.files.length) return;
                e.preventDefault();
                setWorkspaceDragging(false);
                void attachFilesToOpenSession(e.dataTransfer.files);
              }}
            >
              <div className="studio-mobile-switch" role="tablist" tabIndex={-1} aria-label="Studio panels" onKeyDown={moveBetweenTabs}>
                <button
                  type="button" role="tab"
                  aria-selected={mobilePane === "inspector"}
                  tabIndex={mobilePane === "inspector" ? 0 : -1}
                  className={mobilePane === "inspector" ? "active" : ""}
                  onClick={() => {setShowInspector(true); setMobilePane("inspector");}}
                >
                  Paper &amp; Forensics
                </button>
                <button
                  type="button" role="tab"
                  aria-selected={mobilePane === "thread"}
                  tabIndex={mobilePane === "thread" ? 0 : -1}
                  className={mobilePane === "thread" ? "active" : ""}
                  onClick={() => setMobilePane("thread")}
                >
                  Agent Thread {threadReviews.length > 0 ? `(${threadReviews.length})` : ""}
                </button>
              </div>

              {showInspector && (
                <div
                  className={
                    mobilePane === "inspector"
                      ? "studio-pane-slot studio-inspector-slot active"
                      : "studio-pane-slot studio-inspector-slot"
                  }
                >
                  <PaperInspector
                    key={session.id}
                    onDecide={(key, decision) => persistSession({
                      ...session, decisions: {...session.decisions, [key]: decision},
                    })}
                    session={session}
                    scan={scan}
                    readingId={contextReading?.id}
                    selectReading={setReadingId}
                    sheetIndex={sheetIndex}
                    setSheetIndex={setSheetIndex}
                    tab={inspectorTab}
                    onTabChange={tab => {setMobilePane("inspector");setInspectorTab(tab);}}
                    highlightQuote={highlightQuote}
                    highlightOffset={highlightOffset}
                    onClearHighlight={() => setHighlightQuote("")}
                    onJumpToQuote={handleJumpToQuote}
                    onAskAbout={handleAskAbout}
                    onPinDraft={handlePinDraft}
                    onUpdateNotes={handleUpdateNotes}
                    dossierAssets={dossierBySession[session.id]}
                    preferredSubLens={preferredSubLens}
                    onUpdateDossierAssets={handleUpdateDossierAssets}
                  />
                </div>
              )}

              <div
                className={
                  mobilePane === "thread"
                    ? "studio-pane-slot active"
                    : "studio-pane-slot"
                }
              >
                <ThreadView
                  key={session.id + "/" + effectiveThreadId}
                  contextReading={contextReading}
                  table={scan.workbook ? {...scan.workbook.table,active:sheetIndex} : contextReading?.table}
                  onOpenForensics={() => {
                    setShowInspector(true);
                    setInspectorTab("forensics");
                    setMobilePane("inspector");
                    requestAnimationFrame(() => {
                      const inspector = document.getElementById("studio-inspector-pane");
                      if (window.matchMedia("(max-width: 1120px)").matches) {
                        inspector?.scrollIntoView({ behavior: "instant", block: "start" });
                      }
                      const tab = inspector?.querySelector<HTMLElement>("[role=tab][aria-selected=true]");
                      tab?.focus({ preventScroll: true });
                    });
                  }}
                  onReview={() => {
                    setShowInspector(true);
                    setInspectorTab("findings");
                    setMobilePane("inspector");
                    requestAnimationFrame(() => {
                      const inspector = document.getElementById("studio-inspector-pane");
                      if (window.matchMedia("(max-width: 1120px)").matches) {
                        inspector?.scrollIntoView({ behavior: "instant", block: "start" });
                      }
                      const tab = inspector?.querySelector<HTMLElement>("[role=tab][aria-selected=true]");
                      tab?.focus({ preventScroll: true });
                    });
                  }}
                  onSetup={() => {
                    setShowSetup(true);
                    document.getElementById("agent-setup")?.scrollIntoView({block: "start"});
                  }}
                  session={session}
                  threads={threads}
                  activeThreadId={effectiveThreadId}
                  threadReviews={threadReviews}
                  activeRuns={activeRuns}
                  agents={agents}
                  canParallel={canParallel}
                  provider={provider}
                  model={modelByProvider[provider]}
                  playbook={playbook}
                  question={question}
                  attachedSelection={attachedSelection}
                  onSelectThread={id => {
                    const t = threads.find(item => item.id === id);
                    if (t) focusThread(session, t);
                  }}
                  onCreateThread={(title, prov) => {
                    createThread(title, prov);
                  }}
                  onDeleteThread={deleteThread}
                  onPickProvider={pick}
                  onPickModel={(m) =>
                    setModelByProvider((prev) => ({ ...prev, [provider]: m }))
                  }
                  onPickPlaybook={setPlaybook}
                  onEditQuestion={ask}
                  onClearSelection={() => setAttachedSelection("")}
                  onStartRun={(mode, opts) => launchRun(mode, opts)}
                  onDualBlind={runDualBlind}
                  onStopRun={stopRun}
                  onImportManualResponse={importManualResponse}
                  onJumpToQuote={handleJumpToQuote}
                  onChallengeDraft={handleChallengeDraft}
                  manifest={manifest}
                />
              </div>

            </div>
          )}
        </div>
      </div>
      <CommandPalette
        open={cmdOpen}
        commands={paletteCommands}
        onRun={handleRunCommand}
        onClose={() => setCmdOpen(false)}
      />
    </div>
  );
}
