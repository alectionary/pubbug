"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ClipboardPaste,
  Download,
  FileText,
  PanelRightClose,
  PanelRightOpen,
  Plug,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { normalizeIdentifier, repo, type Draft } from "@/lib/proof";
import {
  PLAYBOOKS,
  SAMPLE_PAPERS,
  ensureThreads,
  exportDossierMarkdown,
  extract,
  findingKey,
  getReviewDrafts,
  restoreSession,
  loadLibrary,
  savePaper,
  removePaper,
  parseReview,
  prompt,
  reviewsForThread,
  runAllForensics,
  type AuditThread,
  type Paper,
  type PlaybookId,
  type Provider,
  type Review,
  type Session,
} from "@/lib/studio";
import type { PaperAuditReport } from "@/lib/forensics/audit";
import { CommunityCheck } from "./studio/CommunityCheck";
import { assignmentPrompt, type Assignment } from "@/lib/assignment";
import { Copy } from "./Submit";
import { PaperInspector, type InspectorTab } from "./studio/PaperInspector";
import { ThreadView, type ActiveRun } from "./studio/ThreadView";
import {
  CommandPalette,
  CommandTrigger,
  type StudioCommand,
} from "./studio/CommandPalette";

const bridge = "http://127.0.0.1:3976";
const PROVIDER_NAMES: Record<Provider, string> = {
  codex: "Codex",
  claude: "Claude Code",
};
const offline: Record<Provider, boolean> = { codex: false, claude: false };

export function Studio({ assignment, initialAgent }: { assignment?: Assignment; initialAgent?: Provider }) {
  const heading = useRef<HTMLDivElement>(null);
  const companion = useRef<Window | null>(null);
  const runsRef = useRef<Map<string, ActiveRun>>(new Map());
  const sessionsRef = useRef<Session[]>([]);
  const [saves, setSaves] = useState<Record<string, "saving" | "saved" | "failed">>({});
  const [deleting, setDeleting] = useState(false);

  const [windows, setWindows] = useState(false);
  const [agents, connect] = useState<Record<Provider, boolean>>(offline);
  const [canParallel, setCanParallel] = useState(false);
  const [provider, pick] = useState<Provider>(initialAgent || "codex");
  const [modelByProvider, setModelByProvider] = useState<
    Record<Provider, string>
  >({ codex: "", claude: "" });
  const [playbook, setPlaybook] = useState<PlaybookId>("full");
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | undefined>();
  const [activeThreadId, setActiveThreadId] = useState<string>("main");
  const [activeRuns, setActiveRuns] = useState<ActiveRun[]>([]);
  const [sessionFilter, setSessionFilter] = useState("");
  const [input, edit] = useState(assignment?.doi || "");
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [question, ask] = useState("");
  const [attachedSelection, setAttachedSelection] = useState("");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [pending, pair] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [showInspector, setShowInspector] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("forensics");
  const [mobilePane, setMobilePane] = useState<"thread" | "inspector">("thread");
  const [highlightQuote, setHighlightQuote] = useState("");
  const [cmdOpen, setCmdOpen] = useState(false);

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
    if (activeSessionId && window.matchMedia("(max-width: 1120px)").matches) {
      heading.current?.scrollIntoView({block: "start", behavior: "instant"});
    }
  }, [activeSessionId]);

  const threads = useMemo(
    () => (session ? ensureThreads(session) : []),
    [session],
  );

  useEffect(() => {
    if (!session) return;
    const list = ensureThreads(session);
    if (!list.some((t) => t.id === activeThreadId)) {
      setActiveThreadId(list[0].id);
    }
  }, [session, activeThreadId]);

  const threadReviews = useMemo(
    () => (session ? reviewsForThread(session, activeThreadId) : []),
    [session, activeThreadId],
  );

  const forensics = useMemo(
    () => (session ? runAllForensics(session) : []),
    [session?.id, session?.text, session?.doi, session?.updates, session?.isRetracted, session?.retractedReferences],
  );

  const connected = agents.codex || agents.claude;
  const connectedLabels = (["codex", "claude"] as const)
    .filter((k) => agents[k])
    .map((k) => PROVIDER_NAMES[k])
    .join(" + ");

  function syncRunsState() {
    setActiveRuns([...runsRef.current.values()]);
  }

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

  function show(next?: Session) {
    setActiveSessionId(next?.id);
    setShowPaste(false);
    setShowInspector(true);
    if (next) {
      setInspectorTab(next.reviews.length || next.pinnedDrafts?.length ? "findings" : "forensics");
      const list = ensureThreads(next);
      setActiveThreadId(list[0].id);
    } else {
      setActiveThreadId("main");
    }
    ask(next?.assignment && !next.reviews.length ? assignmentPrompt(next.assignment) : "");
    setAttachedSelection("");
    setHighlightQuote("");
    warn("");
    edit(next ? "" : assignment?.doi || "");
    setMobilePane(next && !connected ? "inspector" : "thread");
  }

  useEffect(() => {
    setWindows(/Windows/i.test(navigator.userAgent));
    const q = new URLSearchParams(location.search).get("q") || "";
    if (q && !assignment) edit(q);
    const action = location.hash;
    if (action === "#setup") setShowSetup(true);
    if (!assignment && ["#demo", "#pdf", "#passage", "#load"].includes(action)) {
      history.replaceState(history.state, "", location.pathname);
      if (action === "#load" && q) void load(undefined, q);
      if (action === "#demo") {
        const sample = SAMPLE_PAPERS.find(s => s.id === "demo-local")?.paper;
        if (sample) createSessionFromPaper(sample);
      }
      if (action === "#passage") {
        try {
          const passage = sessionStorage.getItem("pubbug-passage");
          sessionStorage.removeItem("pubbug-passage");
          if (!passage) throw Error();
          loadPasted(passage);
        } catch {
          setShowPaste(true);
          warn("Paste the text again below. This tab could not retrieve it.");
        }
      }
      if (action === "#pdf") {
        try {
          const raw = sessionStorage.getItem("pubbug-pdf");
          sessionStorage.removeItem("pubbug-pdf");
          if (!raw) throw Error();
          const paper = JSON.parse(raw);
          if (!paper.text || typeof paper.text !== "string" || typeof paper.title !== "string" || typeof paper.doi !== "string" || typeof paper.coverage !== "string") throw Error();
          createSessionFromPaper({ text: paper.text, title: paper.title, doi: paper.doi, coverage: paper.coverage, existing: [] });
        } catch {
          warn("Choose the PDF again below. This tab could not retrieve the extracted text.");
        }
      }
    }
    if (!assignment && location.hash === "#excerpt") {
      try {
        const excerpt = sessionStorage.getItem("pubbug-excerpt");
        if (excerpt) {
          setPasteText(excerpt);
          setShowPaste(true);
          sessionStorage.removeItem("pubbug-excerpt");
          history.replaceState(null, "", location.pathname);
        }
      } catch {
        warn("Paste the result again. Browser storage is unavailable.");
      }
    }
    loadLibrary()
      .then((stored) => {
        const current = sessionsRef.current;
        const ids = new Set(current.map(s => s.id));
        sessionsRef.current = [...current, ...stored.filter(s => !ids.has(s.id))];
        setSessions(sessionsRef.current);
      })
      .catch(() =>
        warn("Browser storage unavailable. Sessions may not persist."),
      );

    function receive(event: MessageEvent) {
      if (event.origin !== bridge || event.source !== companion.current) return;
      const data = event.data;
      if (data.kind === "connected") {
        connect(data.providers);
        setCanParallel(Boolean(data.capabilities?.parallel));
        pair(false);
        setShowSetup(false);
        const available = data.providers.codex || data.providers.claude;
        if (available) setMobilePane("thread");
        pick(previous => data.providers[previous] ? previous : data.providers.codex ? "codex" : "claude");
        warn(
          available
            ? initialAgent && !data.providers[initialAgent]
              ? PROVIDER_NAMES[initialAgent] + " is unavailable. Check the selected agent before running."
              : ""
            : "Sign in to Codex from PubBug Companion or sign in to Claude Code, then reconnect.",
        );
        return;
      }
      const active = runsRef.current.get(data.id);
      if (!active) return;

      if (data.kind === "progress") {
        const last = active.log.at(-1);
        if (last !== data.message) {
          active.log = [...active.log, data.message];
          syncRunsState();
        }
        return;
      }
      if (data.kind === "delta" && typeof data.text === "string") {
        active.streamText += data.text;
        syncRunsState();
        return;
      }
      if (data.kind === "error") {
        runsRef.current.delete(data.id);
        syncRunsState();
        warn(data.message);
        return;
      }
      if (data.kind === "result") {
        runsRef.current.delete(data.id);
        syncRunsState();
        const latestSession = sessionsRef.current.find(
          (s) => s.id === active.sessionId,
        );
        if (!latestSession) return;
        const reviewItem = parseReview(
          data.text,
          active.provider,
          active.mode,
          active.question,
          latestSession,
          {
            threadId: active.threadId,
            playbook: active.playbook,
            model: active.model || undefined,
            durationMs: Date.now() - active.startedAt,
            selection: active.selection,
          },
        );
        const existingThreads = ensureThreads(latestSession);
        const nextSession: Session = {
          ...latestSession,
          threads: existingThreads,
          reviews: [...latestSession.reviews, reviewItem],
        };
        persistSession(nextSession);
        warn("");
      }
    }

    const timer = setInterval(() => {
      if (companion.current?.closed) {
        companion.current = null;
        connect(offline);
        setCanParallel(false);
        pair(false);
        if (runsRef.current.size > 0) {
          runsRef.current.clear();
          syncRunsState();
          warn("Companion disconnected. Reconnect to retry.");
        }
      }
    }, 800);
    window.addEventListener("message", receive);
    return () => {
      clearInterval(timer);
      window.removeEventListener("message", receive);
      companion.current?.close();
    };
  }, []);

  function link() {
    warn("");
    companion.current?.close();
    connect(offline);
    setCanParallel(false);
    companion.current = window.open(
      bridge,
      "_blank",
      "popup,width=495,height=420",
    );
    if (!companion.current)
      warn("Allow the connection window for PubBug, then retry.");
    pair(!!companion.current);
  }

  function createSessionFromPaper(paper: Paper) {
    const firstThread: AuditThread = {
      id: "main",
      title: "Main audit",
      createdAt: Date.now(),
      provider,
      model: modelByProvider[provider] || undefined,
    };
    const next: Session = {
      ...paper,
      assignment: assignment && paper.doi.toLowerCase() === assignment.doi.toLowerCase()
        ? assignment : undefined,
      id: Date.now() + "-" + crypto.randomUUID(),
      reviews: [],
      threads: [firstThread],
      pinnedDrafts: [],
      notes: "",
    };
    persistSession(next);
    show(next);
    if (assignment && !next.assignment) {
      warn("Opened as a separate audit. The source DOI is missing or does not match the community check. To return, choose New audit and load the matching DOI.");
    }
  }

  async function load(file?: File, overrideIdentifier?: string) {
    if (busy) return;
    warn("");
    wait(true);
    try {
      let paper: Paper;
      if (file) {
        paper = await extract(file);
      } else {
        const rawInput = (overrideIdentifier ?? input).trim();
        const id = normalizeIdentifier(rawInput);
        if (
          !/^(10\.\d{4,9}\/\S+|(?:PMID:)?\d{5,9}|\d{4}\.\d{4,5}(?:v\d+)?)$/i.test(
            id,
          )
        )
          throw Error("Enter a DOI, PubMed ID or arXiv identifier.");
        const res = await fetch("/api/audit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input: rawInput }),
        });
        const data: PaperAuditReport & { error?: string } = await res.json();
        if (!res.ok) throw Error(data.error || "Could not load paper");
        const p = data.paper;
        if (!p.fullTextExcerpt.trim())
          throw Error("No source text available. Load a PDF instead.");
        paper = {
          title: p.title || rawInput,
          doi: p.doi || (p.pmid ? "PMID:" + p.pmid : ""),
          text: p.fullTextExcerpt.slice(0, 150000),
          coverage: [
            p.fullTextSource,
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
          pmid: p.pmid,
          pmcid: p.pmcid,
          openAccessUrl: p.openAccessUrl,
          isRetracted: p.isRetracted,
          updates: p.updates,
          retractedReferences: p.retractedReferences,
        };
      }
      createSessionFromPaper(paper);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }

  function loadPasted(source = pasteText) {
    const clean = source.trim().slice(0, 150000);
    if (!clean) {
      warn("Paste a result or table first.");
      return;
    }
    const doiMatch = clean.match(/\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/);
    createSessionFromPaper({
      title: pasteTitle.trim() || "Pasted Manuscript Excerpt",
      doi: doiMatch ? doiMatch[1].replace(/[.,;)]+$/, "") : "",
      text: clean.slice(0, 150000),
      coverage: `Pasted text (${clean.length.toLocaleString()} characters).${source.trim().length > clean.length ? " Partial text." : ""}`,
      existing: [],
    });
    if (!connected) {
      setShowInspector(true);
      setMobilePane("inspector");
    }
    setPasteTitle("");
    setPasteText("");
    setShowPaste(false);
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
    const nextThread: AuditThread = {
      id,
      title: title || `Thread ${nextNum}`,
      createdAt: Date.now(),
      provider: chosenProvider,
      model: modelByProvider[chosenProvider] || undefined,
    };
    const nextSession: Session = {
      ...session,
      threads: [...existing, nextThread],
    };
    persistSession(nextSession);
    setActiveThreadId(id);
    return id;
  }

  function deleteThread(threadId: string) {
    if (!session) return;
    const existing = ensureThreads(session);
    if (existing.length <= 1) return;
    const remaining = existing.filter((t) => t.id !== threadId);
    const firstId = existing[0].id;
    const remainingReviews = session.reviews.filter(
      (r) => (r.threadId || firstId) !== threadId,
    );
    if (remainingReviews.length !== session.reviews.length &&
      !confirm("Delete this thread and its reports from this browser?")) return;
    const nextSession: Session = {
      ...session,
      threads: remaining,
      reviews: remainingReviews,
    };
    persistSession(nextSession);
    if (activeThreadId === threadId) {
      setActiveThreadId(remaining[0].id);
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
    if (!targetSession || !agents[targetProvider] || !companion.current) return;
    if (!canParallel && runsRef.current.size > 0) return;
    if (canParallel && runsRef.current.size >= 4) {
      warn("Maximum 4 concurrent agent runs reached.");
      return;
    }

    const targetThreadId = opts?.threadId || activeThreadId;
    const targetPlaybook = opts?.playbook || playbook;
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
        ? reviewsForThread(targetSession, targetThreadId).length > 0
          ? reviewsForThread(targetSession, targetThreadId)
          : targetSession.reviews
        : [];

    const text = prompt(targetSession, mode, taskQuestion, priorForPrompt, {
      playbook: targetPlaybook,
      selection: targetSelection,
    });
    if (text.length > 240000) {
      warn("This review is too large. Try a blind review or a shorter PDF.");
      return;
    }

    const id = crypto.randomUUID();
    const runObj: ActiveRun = {
      id,
      sessionId: targetSession.id,
      threadId: targetThreadId,
      provider: targetProvider,
      model: targetModel,
      mode,
      playbook: targetPlaybook,
      question: taskQuestion,
      selection: targetSelection,
      startedAt: Date.now(),
      log: [
        `${PROVIDER_NAMES[targetProvider]}${targetModel ? " (" + targetModel + ")" : ""} · ${mode}`,
      ],
      streamText: "",
    };
    if (mode !== "Blind review" && opts?.question === undefined) {
      ask("");
      setAttachedSelection("");
    }
    runsRef.current.set(id, runObj);
    syncRunsState();
    warn("");
    companion.current.postMessage(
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
    if (!session || !agents.codex || !agents.claude || !canParallel) return;
    if (runsRef.current.size > 2) {
      warn("Wait for two free agent slots.");
      return;
    }
    const pair = (["codex", "claude"] as const).map((provider) => ({
      id: crypto.randomUUID(),
      title: (provider === "codex" ? "Codex" : "Claude") + (task ? " check" : " blind"),
      createdAt: Date.now(),
      provider,
      model: modelByProvider[provider] || undefined,
    }));
    const nextSession = { ...session, threads: [...ensureThreads(session), ...pair] };
    persistSession(nextSession);
    setActiveThreadId(pair[0].id);
    setMobilePane("thread");
    for (const thread of pair) {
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
    companion.current?.postMessage(
      jobId ? { kind: "stop", id: jobId } : { kind: "stop" },
      bridge,
    );
  }

  function importManualResponse(rawText: string, mode: Review["mode"]) {
    if (!session) return;
    const reviewItem = parseReview(
      rawText,
      provider,
      mode,
      question || "Imported external audit JSON",
      session,
      {
        threadId: activeThreadId,
        playbook,
        selection: attachedSelection || undefined,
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

  function handleJumpToQuote(quote: string) {
    setHighlightQuote(quote);
    setInspectorTab("paper");
    setShowInspector(true);
    setMobilePane("inspector");
  }

  function handleAskAbout(promptText: string, excerpt?: string) {
    ask(promptText);
    if (excerpt) setAttachedSelection(excerpt);
    setMobilePane("thread");
  }

  function handleChallengeDraft(draft: Draft, originProvider: Provider) {
    const target: Provider =
      originProvider === "codex" && agents.claude
        ? "claude"
        : originProvider === "claude" && agents.codex
          ? "codex"
          : provider;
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
        run: () => show(),
      },
      {
        id: "load-demo",
        group: "Paper",
        label: "Load instant offline demo manuscript",
        hint: "4 planted errors",
        run: () => {
          const demo = SAMPLE_PAPERS.find((s) => s.paper);
          if (demo?.paper) createSessionFromPaper(demo.paper);
        },
      },
      {
        id: "connect-agents",
        group: "Agents",
        label: connected ? "Reconnect local companion" : "Connect local agents",
        hint: "Codex / Claude Code",
        run: () => link(),
      },
    ];
    if (session) {
      list.push(
        {
          id: "new-thread",
          group: "Thread",
          label: "New independent thread on this paper",
          run: () => {
            createThread();
          },
        },
        ...(agents.codex && agents.claude && canParallel
          ? [
              {
                id: "dual-blind",
                group: "Agents",
                label: "Launch Dual-Blind Race (Codex + Claude)",
                hint: "Parallel blind threads",
                run: () => runDualBlind(),
              },
            ]
          : []),
        ...PLAYBOOKS.slice(0, 7).map((pb) => ({
          id: "pb-" + pb.id,
          group: "Playbook",
          label: `${pb.slash} · ${pb.label}`,
          hint: connected ? `Run with ${PROVIDER_NAMES[provider]}` : "Select playbook",
          run: () => {
            setPlaybook(pb.id);
            if (connected) launchRun(pb.mode, { playbook: pb.id });
          },
        })),
        ...(
          [
            ["forensics", "Forensics screen"],
            ["paper", "Paper reader"],
            ["findings", "Findings ledger"],
            ["calculator", "Proof calculator"],
          ] as const
        ).map(([t, label]) => ({
          id: "tab-" + t,
          group: "Inspector",
          label: `Open ${label}`,
          run: () => {
            setInspectorTab(t);
            setShowInspector(true);
            setMobilePane("inspector");
          },
        })),
        {
          id: "copy-dossier",
          group: "Export",
          label: "Copy Markdown audit dossier",
          run: () => {
            navigator.clipboard
              .writeText(exportDossierMarkdown(session))
              .catch(() => {});
          },
        },
      );
    }
    for (const s of sessions.slice(0, 8)) {
      list.push({
        id: "paper-" + s.id,
        group: "Switch paper",
        label: s.title,
        hint: s.doi || `${s.reviews.length} runs`,
        run: () => show(s),
      });
    }
    return list;
  }, [session, sessions, connected, agents, canParallel, provider, modelByProvider, activeThreadId, attachedSelection, question, playbook]);

  const companionSetupCard = (
    <div className="studio-connect">
      <strong>
        {pending
          ? "Choose “Connect this tab” and leave the window open."
          : initialAgent ? "Connect " + PROVIDER_NAMES[initialAgent] : "Connect Codex or Claude Code"}
      </strong>
      <p>
        Install and open PubBug Companion on this computer. For Codex, sign in with ChatGPT. For Claude, install and sign in to Claude Code separately. Then choose{" "}
        <b>Connect agents</b>. Running an audit sends text to your provider and uses your account allowance.
      </p>
      <div className="companion-downloads">
        {(windows ? ["Windows", "Mac"] : ["Mac", "Windows"]).map(
          (platform, index) => (
            <div key={platform}>
              <a
                className={index === 0 ? "cta" : "run"}
                href={
                  repo +
                  "/releases/download/" +
                  (platform === "Windows"
                    ? "windows-v1.0.0/PubBug-Setup.exe"
                    : "companion-v1.0.0/PubBug-Companion.dmg")
                }
              >
                Download for {platform} ↓
              </a>
              <small>
                {platform === "Windows"
                  ? "Windows 10 or 11 · x64"
                  : "macOS 14+ · Apple silicon and Intel"}
              </small>
            </div>
          ),
        )}
      </div>
      <small>
        Windows may show “Unknown publisher” because the installer is unsigned.{" "}
        <a href={repo + "/releases/tag/windows-v1.0.0"}>
          Check the release and SHA-256
        </a>
        .
      </small>
      <details open={pending}>
        <summary>Terminal setup and connection help</summary>
        <p>
          With Node 22.13+ and a signed-in Codex CLI or Claude Code on your
          PATH, run this command and leave Terminal open for live streaming &amp;
          parallel dual-agent audits:
        </p>
        <pre>npx -y https://pubbug.org/companion.tgz</pre>
        <Copy
          label="Copy command"
          value="npx -y https://pubbug.org/companion.tgz"
        />
        <p>
          Claude Code requires a separate installation and sign-in. On Windows,
          run PubBug-Setup.exe, then open PubBug Companion from Start or the
          system tray. On Mac, drag the app into Applications and look for the
          ladybug in the menu bar. Run only one companion at a time and allow
          the connection pop-up. Close the pop-up to disconnect.
        </p>
        <a href={repo + "/tree/main/companion"}>
          Source and installation guide
        </a>
      </details>
    </div>
  );

  return (
    <div className="studio">
      <div className="studio-head" id="agent-setup">
        <div className="studio-head-title">
          <h1>Audit studio</h1>
          <span className="studio-tagline">
            {connected ? "Choose an agent and review its evidence before sharing." : "Use browser checks on their own or connect Codex or Claude Code."}
          </span>
        </div>
        <div className="studio-head-actions">
          {connected ? (
            <span className="pill pill-verified">
              <span className="status-dot" aria-hidden="true" />
              Connected · {connectedLabels}
              {canParallel ? " · parallel" : ""}
            </span>
          ) : (
            <button
              type="button"
              className="chip-btn"
              onClick={() => setShowSetup((v) => !v)}
            >
              {showSetup ? "Hide setup" : "Companion setup"}
            </button>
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
          Couldn’t save “{s.title}” in this browser. Export the session before leaving.{" "}
          <button className="run" onClick={() => persistSession(s)}>Retry save</button>
        </div>
      ))}

      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}

      <div
        className={
          session && showInspector
            ? "studio-layout studio-layout-3col"
            : "studio-layout"
        }
      >
        <div className={sessions.length ? "studio-sessions" : "studio-sessions empty-library"}>
          <div className="studio-sessions-top">
            <button
              type="button"
              className="run"
              disabled={busy}
              onClick={() => show()}
            >
              <Plus size={15} />
              New audit
            </button>
            <button
              type="button"
              className="chip-btn session-import-btn"
              title="Import session JSON"
              aria-label="Import session JSON"
              onClick={() => {
                const picker = document.createElement("input");
                picker.type = "file";
                picker.accept = ".json,application/json";
                picker.onchange = () => {
                  const f = picker.files?.[0];
                  if (f) void importSessionFile(f);
                };
                picker.click();
              }}
            >
              <Upload size={13} />{!sessions.length && "Import session JSON"}
            </button>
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

          <h2>Papers ({sessions.length})</h2>
          {sessions.length === 0 && (
            <small>
              Your papers stay in this browser. Import a saved session to review a separate copy.
            </small>
          )}
          <div className="session-list">
            {filteredSessions.map((s) => {
              const bugCount = new Set([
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
                    {s.assignment && "Community check · "}{s.reviews.length} runs
                    {bugCount > 0 ? ` · ${bugCount} finding${bugCount === 1 ? "" : "s"}` : ""} ·{" "}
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
                    new Blob([JSON.stringify(session, null, 2)], {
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
                  if (confirm("Delete this local paper and its reports?")) {
                    setDeleting(true);
                    try {
                      await removePaper(session.id);
                      sessionsRef.current = sessionsRef.current.filter(s => s.id !== session.id);
                      setSessions(sessionsRef.current);
                      setActiveSessionId(id => id === session.id ? undefined : id);
                    } catch {
                      warn("Could not remove the paper from this browser. Try again.");
                    } finally {
                      setDeleting(false);
                    }
                  }
                }}
              >
                <Trash2 size={12} />
                Delete
              </button>
            </div>
          )}
        </div>

        <div className="studio-main">
          {session && (
            <div ref={heading} className="paper-heading">
              <div>
                <h2>{session.title}</h2>
                <small>{session.doi && session.doi + " · "}{session.coverage}</small>
                <div className="studio-paper-meta-row">
                  {session.isRetracted && <span className="pill pill-retracted">Retracted</span>}
                  {session.existing.length > 0 && <span className="pill pill-challenge">{session.existing.length} existing reports</span>}
                </div>
              </div>
              <span role="status" className="paper-save">
                {saves[session.id] === "saving" ? "Saving…" : saves[session.id] === "failed" ? "Unsaved" : "Saved locally"}
              </span>
            </div>
          )}
          {session && initialAgent && !connected && !showSetup && !pending && (
            <div className="audit-next">
              <strong>Review with {PROVIDER_NAMES[provider]}</strong>
              <p>Browser checks are ready. Connect your account, then select Run audit to send the extracted text. The agent will use your provider allowance.</p>
              <button onClick={() => {
                setShowSetup(true);
                document.getElementById("agent-setup")?.scrollIntoView({block: "start"});
              }}>Set up {PROVIDER_NAMES[provider]}</button>
              <button className="run" onClick={link}>Companion is running · Connect</button>
            </div>
          )}
          {session?.assignment ? (
            <CommunityCheck task={session.assignment} reviews={session.reviews}
              pair={agents.codex && agents.claude && canParallel ? () => runPair(session.assignment) : undefined}
              focus={() => {
                ask(assignmentPrompt(session.assignment!));
                setMobilePane("thread");
              }} />
          ) : !session && assignment ? (
            <CommunityCheck task={assignment} resume={previousCheck ? () => show(previousCheck) : undefined} />

          ) : null}
          {!session ? (
            <section className="studio-launchpad">
              <h2>Start a paper audit</h2>
              <p>Add a paper to see which numbers need checking. You can compare the source with each finding before you decide what to keep.</p>
              <div className="source-switch" role="group" aria-label="Paper source">
                <button type="button" aria-pressed={!showPaste} onClick={() => setShowPaste(false)}>
                  <Search size={15} /> Find a paper
                </button>
                <button type="button" aria-pressed={showPaste} onClick={() => setShowPaste(true)}>
                  <ClipboardPaste size={15} /> Paste text / table
                </button>
              </div>
              {!showPaste && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void load();
                }}
              >
                <label>
                  DOI, PMID or arXiv ID
                  <input
                    value={input}
                    onChange={(e) => edit(e.target.value)}
                    placeholder="e.g. 10.1055/a-2870-7457"
                  />
                </label>
                <div className="actions">
                  <button disabled={busy || !input.trim()}>Load paper</button>
                  <button
                    type="button"
                    className="run"
                    onClick={() => edit("10.1055/a-2870-7457")}
                  >
                    Use example DOI
                  </button>
                </div>
              </form>
              )}

              {showPaste && (
                <div className="studio-paste-box">
                  <label>
                    Title (optional)
                    <input
                      value={pasteTitle}
                      onChange={(e) => setPasteTitle(e.target.value)}
                      placeholder="Draft manuscript or Table 2 excerpt"
                    />
                  </label>
                  <label>
                    Paper or table text
                    <textarea
                      rows={6}
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder="For example, 3 of 8 (75.0%)"
                    />
                  </label>
                  <small role="status">{pasteText.trim().length > 150000
                    ? "Only the first 150,000 characters will be checked."
                    : "Stays in this browser until you choose to share it."}</small>
                  <div className="actions">
                    <button
                      type="button"
                      disabled={!pasteText.trim() || busy}
                      onClick={() => loadPasted()}
                    >
                      Open in Studio
                    </button>
                  </div>
                </div>
              )}

              <label
                className={dragging ? "studio-drop drop-active" : "studio-drop"}
                onDragEnter={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const f = e.dataTransfer.files[0];
                  if (f) void load(f);
                }}
              >
                <FileText size={24} />
                <span>Drop a PDF here · up to 30 MB</span>
                <span className="run">Choose PDF file</span>
                <input
                  disabled={busy}
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void load(f);
                    e.target.value = "";
                  }}
                />
              </label>
              {busy && <p role="status">Reading paper…</p>}

              <small>Paper lookups send the identifier to PubBug. PDF and text checks run locally.</small>
              <div className="studio-samples">
                <small className="samples-heading">Try an example or <a href="/checks">choose an open question</a></small>
                <div className="sample-grid">
                  {SAMPLE_PAPERS.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      className="sample-card"
                      disabled={busy}
                      onClick={() => {
                        if (sample.paper) {
                          createSessionFromPaper(sample.paper);
                        } else if (sample.doi) {
                          edit(sample.doi);
                          void load(undefined, sample.doi);
                        }
                      }}
                    >
                      <span className="sample-card-title">
                        <Sparkles size={13} />
                        {sample.label}
                      </span>
                      <small>{sample.subtitle}</small>
                    </button>
                  ))}
                </div>
              </div>

            </section>
          ) : (
            <div className="studio-workspace">
              <div className="studio-mobile-switch" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobilePane === "thread"}
                  className={mobilePane === "thread" ? "active" : ""}
                  onClick={() => setMobilePane("thread")}
                >
                  Agent Thread ({threadReviews.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobilePane === "inspector"}
                  className={mobilePane === "inspector" ? "active" : ""}
                  onClick={() => {setShowInspector(true); setMobilePane("inspector");}}
                >
                  Paper &amp; Forensics ({forensics.length})
                </button>
              </div>

              <div
                className={
                  mobilePane === "thread"
                    ? "studio-pane-slot active"
                    : "studio-pane-slot"
                }
              >
                <ThreadView
                  key={session.id}
                  onReview={() => {
                    setShowInspector(true);
                    setInspectorTab("findings");
                    setMobilePane("inspector");
                    requestAnimationFrame(() => document.querySelector<HTMLElement>(".studio-inspector [role=tab][aria-selected=true]")?.focus());
                  }}
                  onSetup={() => {
                    setShowSetup(true);
                    document.getElementById("agent-setup")?.scrollIntoView({block: "start"});
                  }}
                  session={session}
                  threads={threads}
                  activeThreadId={activeThreadId}
                  threadReviews={threadReviews}
                  activeRuns={activeRuns.filter(
                    (r) => r.sessionId === session.id,
                  )}
                  agents={agents}
                  canParallel={canParallel}
                  provider={provider}
                  model={modelByProvider[provider]}
                  playbook={playbook}
                  question={question}
                  attachedSelection={attachedSelection}
                  onSelectThread={setActiveThreadId}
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
                />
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
                    forensics={forensics}
                    tab={inspectorTab}
                    onTabChange={setInspectorTab}
                    highlightQuote={highlightQuote}
                    onClearHighlight={() => setHighlightQuote("")}
                    onJumpToQuote={handleJumpToQuote}
                    onAskAbout={handleAskAbout}
                    onPinDraft={handlePinDraft}
                    onUpdateNotes={handleUpdateNotes}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <CommandPalette
        open={cmdOpen}
        commands={paletteCommands}
        onClose={() => setCmdOpen(false)}
      />
    </div>
  );
}
