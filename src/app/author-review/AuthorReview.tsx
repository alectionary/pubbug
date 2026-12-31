"use client";

import dynamic from "next/dynamic";
import Requests from "./Requests";
const Handoff = dynamic(() => import("./Handoff"), { ssr: false });
const DissertationWorkspacePanel = dynamic(() => import("./DissertationWorkspacePanel"), {
  ssr: false,
});
import type { inspectScripts as InspectScriptsFn, projectChecks as ProjectChecksFn } from "@/lib/project-review";
import ClaimMap from "./ClaimMap";
import { rows } from "./rows";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import {
  LockKeyhole,
  Upload,
  ArrowRight,
  FileText,
  FolderOpen,
  ArrowUpRight,
  Download,
  FilePlus2,
} from "lucide-react";
import { ZodError } from "zod";
import {
  assessment,
  blank,
  locate,
  fields,
  edited,
  reconstruct,
  referee,
  challenge,
  report,
  restore,
  track,
  type Issue,
  type Version,
  type Source,
  type Brief,
} from "@/lib/author-review";
import { formattedReview, manuscriptTitle } from "@/lib/author-report";
import {
  BYOK_PROVIDERS,
  getByokMeta,
  type ByokProvider,
} from "@/lib/byok";
import {
  MODEL_OPTIONS,
  PROVIDER_NAMES,
  type CliProvider,
} from "@/lib/studio-constants";
import { parseReferenceFile } from "@/lib/forensics/bibtex";
import CheckReport from "./CheckReport";
import { concerns, coverageNotes } from "./results";
import { trial, type Start } from "./quick";
import {
  read,
  pair,
  send,
  accepted,
  approveCompanion,
  activeCompanion,
  defaultCompanionProvider,
  inspectLocalSourcesAsync,
  type CompanionSession,
  type LocalSourceFinding,
} from "./connection-async";
import { mappedExample as example } from "./example";
import { Recovery, type RecoveryMode } from "./Recovery";
import Summary from "./Summary";
import Arithmetic from "./Arithmetic";
import Progress from "./Progress";
import Findings from "./Findings";
import s from "./review.module.css";

function download(name: string, text: string, mime = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([text], { type: mime + ";charset=utf-8" }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
type LocalChecks = Awaited<ReturnType<typeof inspectLocalSourcesAsync>> & {
  scripts: ReturnType<typeof InspectScriptsFn>;
  specialist: ReturnType<typeof ProjectChecksFn>;
};
async function localAsync(files: Source[]) {
  const [arithmetic, pr] = await Promise.all([
    inspectLocalSourcesAsync(files),
    import("@/lib/project-review"),
  ]);
  const specialist = pr.projectChecks(files, arithmetic.flags);
  return {
    result: {
      ...arithmetic,
      scripts: pr.inspectScripts(files),
      specialist,
    } as LocalChecks,
    specialistIssues: pr.specialistIssues,
  };
}
function localIssues(
  files: Source[],
  checks: LocalChecks,
  specialistIssues: (s: LocalChecks["specialist"]) => Issue[],
) {
  const findings = specialistIssues(checks.specialist);
  return findings.concat(
    checks.scripts.issues,
    checks.flags
      .filter(
        (f) =>
          f.quote.trim().length >= 5 &&
          (files[f.fileIndex] ?? empty).text.includes(f.quote.trim()),
      )
      .map((f) =>
        track({
          title: f.label + " · " + f.where,
          priority: "Analysis",
          impact: f.reason,
          action: f.advice,
          defense:
            "A local rule raised this question. Check the original context and assumptions before changing anything.",
          edit: "",
          evidence: [{ file: f.fileIndex, quote: f.quote.trim() }],
        }),
      ),
  );
}
function extractReferenceIds(sources: Source[]): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const file of sources) {
    if (!/\.(bib|ris)$/i.test(file.name)) continue;
    const parsed = parseReferenceFile(file.text);
    for (const id of parsed.identifiers) {
      const key = id.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      ids.push(id);
    }
  }
  return ids;
}
const MAX_AUTHOR_REVIEW_CHARS = 600000;
const empty = { name: "Pasted manuscript", text: "", coverage: "Plain text" };
const defaultByokMeta = getByokMeta("openai");
const defaultCustomUrl =
  getByokMeta("custom").defaultBaseUrl ?? "http://127.0.0.1:11434/v1";
function byokButtonLabel(provider: ByokProvider): string {
  if (provider === "openai") return "OpenAI API";
  if (provider === "gemini-api") return "Gemini API";
  if (provider === "custom") return "Local / Custom";
  return getByokMeta(provider).label;
}
export default function AuthorReview({ start, close }: { start?: Start; close?: () => void }) {
  const quickPicker = useRef<HTMLInputElement>(null);
  const revisionPicker = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [history, save] = useState<Version[]>([]);
  const [clearId, cleared] = useState(0);
  const [recoveryMode, setRecoveryMode] = useState<RecoveryMode>("off");
  const [enableSaveSignal, setEnableSaveSignal] = useState(0);
  const [copied, copy] = useState(false);
  const pairingEpoch = useRef(0);
  const [index, select] = useState(-1);
  const v = history[index];
  const last = history.at(-1);
  const [files, put] = useState<Source[]>([empty]);
  const [study, describe] = useState<Brief>(blank);
  const [focus, ask] = useState("");
  const [journal, target] = useState("");
  const [deep, setDeep] = useState(false);
  const [prepared, confirmStudy] = useState(false);
  const [api, switchApi] = useState(false);
  const [byokProvider, setByokProvider] = useState<ByokProvider>("openai");
  const [model, choose] = useState(defaultByokMeta.defaultModel);
  const [baseUrl, setBaseUrl] = useState(defaultCustomUrl);
  const [apiKey, setKey] = useState("");
  const [code, setCode] = useState("");
  const [token, connect] = useState("");
  const [companionProviders, setCompanionProviders] = useState<CliProvider[]>(
    [],
  );
  const [companionProvider, setCompanionProvider] =
    useState<CliProvider>("codex");
  const [companionModel, setCompanionModel] = useState("");
  const [consent, allow] = useState(false);
  const [busy, progress] = useState("");
  const [error, warn] = useState("");
  const [checks, checked] = useState<LocalChecks>();
  const [previousState, setPreviousState] = useState<{
    files: Source[];
    list: LocalSourceFinding[];
  } | null>(null);
  const showSeqRef = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const [dissertationWorkspaceOverride, setDissertationWorkspaceOverride] = useState<boolean | null>(null);
  const urlRequestsWorkspace = useSyncExternalStore(
    () => () => {},
    () => {
      try {
        const params = new URLSearchParams(window.location.search);
        return (
          params.get("workspace") === "1" ||
          window.location.hash === "#dissertation-workspace"
        );
      } catch {
        return false;
      }
    },
    () => false,
  );
  const showDissertationWorkspace =
    dissertationWorkspaceOverride ?? urlRequestsWorkspace;
  const setShowDissertationWorkspace = (
    next: boolean | ((prev: boolean) => boolean),
  ) =>
    setDissertationWorkspaceOverride((prev) =>
      typeof next === "function" ? next(prev ?? urlRequestsWorkspace) : next,
    );
  const [cache, setCache] = useState(new Map<string, string>());
  function applySession(next: CompanionSession | null) {
    pairingEpoch.current++;
    if (next) {
      connect(next.token);
      setCompanionProviders(next.providers);
      setCompanionProvider((current) => {
        const picked =
          defaultCompanionProvider(next.providers, current) ?? next.provider;
        if (picked !== current) setCompanionModel("");
        return picked;
      });
    } else {
      connect("");
      setCompanionProviders([]);
      setCompanionModel("");
    }
    try {
      if (next) sessionStorage.setItem("pubbug-companion-session", next.token);
      else sessionStorage.removeItem("pubbug-companion-session");
    } catch {}
  }
  const top = useRef<HTMLDivElement>(null);
  const historyPicker = useRef<HTMLInputElement>(null);
  const supplementPicker = useRef<HTMLInputElement>(null);
  const [drag, dragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const manuscript = files[0] ?? empty;
  const byokMeta = getByokMeta(byokProvider);
  const companionModels = MODEL_OPTIONS[companionProvider] ?? [];
  const hasProviderAuth = api
    ? byokMeta.requiresKey
      ? Boolean(apiKey.trim())
      : Boolean(baseUrl.trim())
    : Boolean(token && companionProviders.includes(companionProvider));
  const connected = consent && hasProviderAuth;
  const packet = { files, journal, focus, study };
  const size = files.reduce((n, f) => n + f.text.length, 0);
  const activeModel = model.trim() || byokMeta.defaultModel;
  const engine = api
    ? byokMeta.shortLabel + " · " + activeModel
    : "Companion · " +
      PROVIDER_NAMES[companionProvider] +
      (companionModel ? " · " + companionModel : "");
  const ready = !!manuscript.text.trim() && size <= MAX_AUTHOR_REVIEW_CHARS;
  useEffect(() => {
    const check = new AbortController();
    const epoch = pairingEpoch.current;
    try {
      const saved = sessionStorage.getItem("pubbug-companion-session");
      if (saved)
        void activeCompanion(saved, check.signal).then((providers) => {
          const picked = defaultCompanionProvider(providers);
          if (
            picked &&
            !check.signal.aborted &&
            epoch === pairingEpoch.current
          ) {
            connect(saved);
            setCompanionProviders(providers);
            setCompanionProvider(picked);
          }
          return providers;
        });
    } catch {}
    return () => {
      check.abort();
      controller.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!history.length && !files.some((f) => f.text) && !busy) return;
    const leave = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [history, files, busy]);
  function reset(clear = true) {
    allow(false);
    if (clear) setCache(new Map());
    warn("");
  }
  function show(items: Version[], n: number, result?: LocalChecks) {
    const item = items[n];
    if (!item) return;
    const seq = ++showSeqRef.current;
    if (result) {
      checked(result);
      save(items);
      select(n);
      reset();
      top.current?.scrollIntoView();
      return;
    }
    void (async () => {
      const { result: computed } = await localAsync(item.files);
      if (seq !== showSeqRef.current) return;
      checked(computed);
      save(items);
      select(n);
      reset();
      top.current?.scrollIntoView();
    })();
  }
  function replace(next: Source[]) {
    put(next);
    confirmStudy(false);
    describe(blank);
    reset();
  }
  function nextDraft(change?: { from: string; to: string }) {
    if (!last) return;
    let text = edited(last);
    if (change) {
      if (!text.includes(change.from) || text.indexOf(change.from) !== text.lastIndexOf(change.from)) {
        warn("This passage has changed. Open the edited draft and check the wording.");
        return;
      }
      text = text.replace(change.from, () => change.to);
    }
    replace([
      {
        name: "Revised manuscript",
        text,
        coverage: "Edited text from draft " + history.length,
      },
      ...last.files.slice(1),
    ]);
    target(last.journal);
    ask(last.focus);
    select(-1);
    top.current?.scrollIntoView();
  }
  function update(n: number, issue: Issue) {
    if (!v) return false;
    const next = {
      ...v,
      issues: v.issues.map((old, j) => (j === n ? issue : old)),
    };
    try {
      edited(next);
    } catch (e) {
      warn((e as Error).message);
      return false;
    }
    save(history.map((old, j) => (j === index ? next : old)));
    warn("");
    return true;
  }
  async function run(
    label: string,
    job: (signal: AbortSignal) => Promise<void>,
  ) {
    if (controller.current) return false;
    const ctl = new AbortController();
    controller.current = ctl;
    progress(label);
    warn("");
    try {
      await job(ctl.signal);
      return true;
    } catch (e) {
      warn(
        ctl.signal.aborted
          ? "Review stopped. Completed drafts remain available."
          : e instanceof ZodError
            ? "Unexpected review format. Check the file or retry the AI step."
            : e instanceof TypeError
              ? "Connection failed. Check Companion or your " +
                byokMeta.shortLabel +
                " connection."
              : (e as Error).message,
      );
      return false;
    } finally {
      controller.current = null;
      progress("");
    }
  }
  function reviewer(signal: AbortSignal) {
    return async (prompt: string) => {
      signal.throwIfAborted();
      if (!connected) throw Error("Allow sharing first.");
      const text = await send(
        api
          ? {
              mode: "byok",
              provider: byokProvider,
              apiKey,
              model: activeModel,
              ...(byokProvider === "custom" ? { baseUrl } : {}),
            }
          : {
              mode: "companion",
              token,
              provider: companionProvider,
              ...(companionModel ? { model: companionModel } : {}),
            },
        prompt,
        signal,
      ).catch(async (err: unknown) => {
        if (!api && !signal.aborted) {
          const active = await activeCompanion(token, signal);
          if (!active.includes(companionProvider)) {
            applySession(null);
            allow(false);
            confirmStudy(false);
          }
        }
        throw err;
      });
      signal.throwIfAborted();
      return text;
    };
  }
  async function load(list: FileList | null, append = false) {
    const incoming = Array.from(list || []);
    if (!incoming.length) return;
    await run("Reading files", async (signal) => {
      const next = append ? files : [];
      const added: Source[] = [];
      for (const file of incoming) {
        added.push(await read(file, progress));
        signal.throwIfAborted();
        if (
          [...added, ...next].reduce((n, f) => n + f.text.length, 0) >
          MAX_AUTHOR_REVIEW_CHARS
        )
          throw Error(
            "Choose shorter extracts. Combined limit is " +
              MAX_AUTHOR_REVIEW_CHARS.toLocaleString() +
              " characters.",
          );
      }
      replace([...next, ...added]);
    });
  }
  function editPassage(quote: string, replacement?: string) {
    nextDraft(replacement ? { from: quote, to: replacement } : undefined);
    requestAnimationFrame(() => {
      const area = editor.current;
      if (!area) return;
      area.focus();
      const selected = replacement ?? quote;
      const pos = replacement && last ? edited(last).indexOf(quote) : area.value.indexOf(quote);
      if (pos >= 0) {
        area.setSelectionRange(pos, pos + selected.length);
        if (quote) {
          const clone = area.cloneNode(false) as HTMLTextAreaElement;
          clone.style.cssText = "position:absolute;visibility:hidden;height:0;min-height:0;width:" + area.offsetWidth + "px";
          clone.value = area.value.slice(0, pos);
          area.after(clone);
          area.scrollTop = clone.scrollHeight - area.clientHeight / 3;
          clone.remove();
        }
      }
      area.scrollIntoView({block:"center"});
    });
  }
  async function quickCheck(input: File | "example", revision = false) {
    let source: Source | undefined;
    const ok = await run("Reading manuscript", async signal => {
      source = input === "example" ? { name: "Example manuscript", text: trial, coverage: "Fictional example" } : await read(input, progress);
      signal.throwIfAborted();
      if (source.text.length > MAX_AUTHOR_REVIEW_CHARS) throw Error("Choose a shorter manuscript or paste one section at a time.");
    });
    if (!ok || !source) return;
    const sources = [source];
    replace(sources);
    if (revision) select(-1);
    review(false, sources);
  }
  const launch = useEffectEvent((input: Start) => {
    if (input === "paste") {
      const area = editor.current;
      if (area?.parentElement instanceof HTMLDetailsElement) area.parentElement.open = true;
      area?.focus();
    } else void quickCheck(input);
  });
  useEffect(() => {
    if (!start) return;
    const timer = setTimeout(() => launch(start), 0);
    return () => clearTimeout(timer);
  }, [start]);
  function review(ai: boolean, incoming?: Source[]) {
    void run("Checking the manuscript", async (signal) => {
      await new Promise(resolve => setTimeout(resolve, 30));
      signal.throwIfAborted();
      const sources = incoming ?? [
        { ...manuscript, text: manuscript.text.trim() },
        ...files.slice(1),
      ];
      const { result, specialistIssues } = await localAsync(sources);
      const localFindings = localIssues(sources, result, specialistIssues);
      const priorIssues = last?.issues || [];
      const reading = ai
        ? await referee(
            { ...packet, files: sources },
            priorIssues,
            async (prompt) => {
              const digest = await crypto.subtle.digest(
                "SHA-256",
                new TextEncoder().encode(engine + "\n" + prompt),
              );
              const id = Array.from(new Uint8Array(digest)).join(".");
              const cached = cache.get(id);
              if (cached) return cached;
              const response = await reviewer(signal)(prompt);
              if (
                !prompt.includes("Adjudicate the independent reports") &&
                response.trim()
              ) {
                setCache((old) => new Map(old).set(id, response));
              }
              return response;
            },
            progress,
            {
              scripts: result.scripts.issues.slice(0, 8),
              specialist: result.specialist.findings.slice(0, 10),
              flags: result.flags.slice(0, 20),
              matches: result.matches.slice(0, 20),
            },
            deep,
          )
        : {
            letter: localFindings.length
              ? localFindings.length === 1
                ? "1 local check needs a closer look."
                : localFindings.length + " local checks need a closer look."
              : result.matches.length
                ? result.matches.length + (result.matches.length === 1 ? " calculation matched." : " calculations matched.")
                : "No calculations matched the local checks.",
            limitations:
              (result.specialist.skippedTables.length
                ? "Bunsen checks could not read " +
                  result.specialist.skippedTables.length +
                  " files. "
                : "") +
              "The manuscript was scanned for selected numerical and study design patterns. " +
              result.scripts.inspected.length +
              " scripts inspected as text. " +
              result.scripts.skipped +
              " code leads lacked a unique quotation. We also looked for supported tables in spreadsheets and LaTeX citation keys in supplied BibTeX files. Other supplements were excluded. These checks cannot establish that the study is sound.",
            readings: [],
            issues: localFindings,
            comparisons: priorIssues.map((i, n) => ({
              index: n,
              status: "Cannot tell" as const,
              reason: sources[0]?.text.includes(i.evidence[0]?.quote ?? "")
                ? "The original passage still appears. Check the context."
                : "The wording changed or disappeared. Check whether the concern was addressed.",
            })),
          };
      signal.throwIfAborted();
      show(
        [
          ...history,
          {
            ...packet,
            ...(incoming ? { study: blank } : {}),
            files: sources,
            ...reading,
            engine: ai ? engine : "On-device checks",
          },
        ],
        history.length,
        result,
      );
    });
  }
  function rebut(n: number, text: string) {
    return run(
      "Checking your reply against the supplied files",
      async (signal) => {
        const item = v?.issues[n];
        if (!item || !v) return;

        const reply = await challenge(
          {
            files: v.files,
            journal: v.journal,
            focus: v.focus,
            study: v.study,
          },
          item,
          text,
          reviewer(signal),
          assessment(v).summary,
        );
        update(n, {
          ...item,
          draftReply: "",
          state:
            reply.decision === "Withdraw"
              ? "Withdrawn by reviewer"
              : item.state === "Withdrawn by reviewer"
                ? "Open"
                : item.state,
          replies: [...item.replies, reply],
        });
      },
    );
  }
  function abandon() {
    if (
      !window.confirm(
        "Clear these files, decisions and credentials from this page? Save a private copy first if you need it.",
      )
    )
      return;
    replace([empty]);
    setDeep(false);
    save([]);
    select(-1);
    ask("");
    target("");
    setKey("");
    setCode("");
    applySession(null);
    setByokProvider("openai");
    choose(defaultByokMeta.defaultModel);
    setBaseUrl(defaultCustomUrl);
    switchApi(false);
    cleared((n) => n + 1);
    checked(undefined);
  }
  const previousFiles = history[index - 1]?.files;
  const previous =
    previousFiles && previousState?.files === previousFiles
      ? previousState.list
      : undefined;
  useEffect(() => {
    if (!previousFiles) return;
    let active = true;
    void (async () => {
      const { result } = await localAsync(previousFiles);
      if (active) setPreviousState({ files: previousFiles, list: concerns(result, previousFiles) });
    })();
    return () => {
      active = false;
    };
  }, [previousFiles]);
  const primaryFile = v?.files[0];
  const title = primaryFile ? manuscriptTitle(primaryFile) : undefined;
  const localIssueCount = checks && (checks.flags.length + checks.specialist.findings.length + checks.scripts.issues.length);
  const noChecks = !checks?.matches.length && !localIssueCount;
  const onDevice = v?.engine === "On-device checks";
  const evaluation = v ? assessment(v) : undefined;
  const setupRefIds = extractReferenceIds(files);
  const reviewRefIds = v ? extractReferenceIds(v.files) : [];
  function openScreener(ids: string[]) {
    try {
      sessionStorage.setItem("pubbug_screen_handoff", ids.join("\n"));
      window.location.assign("/screen");
    } catch {
      warn("Browser storage is unavailable. Copy the references into /screen.");
    }
  }
  const command = "npx -y https://pubbug.org/companion.tgz";
  const connection = (
    <div className={s.box}>
      <h3>Choose a connection</h3>
      <div className={s.actions}>
        <button
          aria-pressed={!api}
          className={!api ? "" : s.soft}
          onClick={() => {
            switchApi(false);
            reset(false);
          }}
        >
          Local agent via Companion
        </button>
        {BYOK_PROVIDERS.map((entry) => {
          const active = api && byokProvider === entry.id;
          return (
            <button
              key={entry.id}
              aria-pressed={active}
              className={active ? "" : s.soft}
              onClick={() => {
                if (byokProvider !== entry.id) {
                  setByokProvider(entry.id);
                  choose(entry.defaultModel);
                  setKey("");
                }
                switchApi(true);
                reset(false);
              }}
            >
              {byokButtonLabel(entry.id)}
            </button>
          );
        })}
      </div>
      {api ? (
        <div className={s.grid}>
          {byokProvider === "custom" && (
            <label>
              Endpoint URL
              <input
                type="url"
                autoComplete="off"
                value={baseUrl}
                onChange={(e) => {
                  setBaseUrl(e.target.value);
                  reset(false);
                }}
              />
            </label>
          )}
          <label>
            {byokMeta.requiresKey
              ? "API key · held in this page only"
              : "API key (optional) · held in this page only"}
            <input
              type="password"
              autoComplete="off"
              placeholder={byokMeta.keyPlaceholder}
              value={apiKey}
              onChange={(e) => {
                setKey(e.target.value);
                reset(false);
              }}
            />
          </label>
          <label>
            Model
            {byokProvider === "custom" ? (
              <>
                <input
                  list="author-review-custom-models"
                  value={model}
                  onChange={(e) => {
                    choose(e.target.value);
                    reset(false);
                  }}
                />
                <datalist id="author-review-custom-models">
                  {byokMeta.models.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </datalist>
              </>
            ) : (
              <select
                value={model}
                onChange={(e) => {
                  choose(e.target.value);
                  reset(false);
                }}
              >
                {byokMeta.models.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            )}
          </label>
          <small>{byokMeta.keyHint}</small>
        </div>
      ) : token ? (
        <>
          <p>
            Companion paired ({companionProviders.map((p) => PROVIDER_NAMES[p]).join(", ")}).{" "}
            <button
              className={s.soft}
              onClick={() => {
                applySession(null);
                reset(false);
              }}
            >
              Pair again
            </button>
          </p>
          <div className={s.grid}>
            <label>
              Local agent
              <select
                aria-label="Companion agent"
                value={companionProvider}
                onChange={(e) => {
                  setCompanionProvider(e.target.value as CliProvider);
                  setCompanionModel("");
                  reset(false);
                }}
              >
                {companionProviders.map((p) => (
                  <option key={p} value={p}>
                    {PROVIDER_NAMES[p]}
                  </option>
                ))}
              </select>
            </label>
            {companionModels.length > 0 && (
              <label>
                Model
                <select
                  aria-label="Companion model"
                  value={companionModel}
                  onChange={(e) => {
                    setCompanionModel(e.target.value);
                    reset(false);
                  }}
                >
                  {companionModels.map((m) => (
                    <option key={m.value || "default"} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </>
      ) : (
        <>
          <p>
            Connect a signed-in local CLI agent (Codex, Claude Code,
            Antigravity, Gemini CLI, Grok Build, or OpenCode) and approve in the
            Companion window. Your draft stays local until you allow sharing.
          </p>
          <button
            onClick={() =>
              run("Approve the connection in Companion", async (signal) => {
                const value = await approveCompanion(signal);
                signal.throwIfAborted();
                applySession(value);
                setCode("");
              })
            }
          >
            Connect to Companion
          </button>
          <details className={s.setup}>
            <summary>First time here or can’t connect?</summary>
            <p>
              Start Companion in a terminal (Node 22.13+ with a signed-in CLI
              agent) and leave it running during your review.
            </p>
            <code>{command}</code>
            <div className={s.actions}>
              <button
                className={s.soft}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(command);
                    copy(true);
                  } catch {
                    warn("Select the command above to copy it.");
                  }
                }}
              >
                {copied ? "Copied" : "Copy command"}
              </button>
              <a href="/companion" target="_blank" rel="noreferrer">
                Setup guide
              </a>
            </div>
            <p>
              Then connect above or enter the six-digit code from the terminal.
            </p>
            <div className={s.actions}>
              <input
                aria-label="Pairing code"
                autoComplete="off"
                placeholder="Six-digit code"
                inputMode="numeric"
                value={code}
                onChange={(e) =>
                  setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
              />
              <button
                disabled={!/^\d{6}$/.test(code)}
                onClick={() =>
                  run("Pairing", async (signal) => {
                    const value = await pair(code);
                    signal.throwIfAborted();
                    applySession(value);
                    setCode("");
                  })
                }
              >
                Pair Companion
              </button>
            </div>
          </details>
        </>
      )}
      <p>
        {api
          ? byokProvider === "custom"
            ? "Sends directly to your configured endpoint."
            : byokMeta.label + " bills your API account directly."
          : PROVIDER_NAMES[companionProvider] +
            " uses your local CLI account."}{" "}
        {v
          ? "One request per challenge."
          : "Uses 11 requests (plus up to 2 for deep investigation)."}{" "}
        Provider limits and retention rules apply; strip personal data and
        secrets first.
      </p>
      <label className={s.consent}>
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => allow(e.target.checked)}
        />
        I can share these files’ extracted text, filenames, study notes, review
        history and replies with{" "}
        {api ? byokMeta.label : PROVIDER_NAMES[companionProvider]} for this
        review.
      </label>
    </div>
  );
  return (
    <div ref={top} className={s.root}>
      <div className={s.row}>
        {close && !history.length && !manuscript.text
          ? <button className={s.textButton} disabled={!!busy} onClick={close}>Back to PubBug</button>
          : <strong>PubBug Review</strong>}
        <span>
          <LockKeyhole size={14} /> Private workspace
        </span>
        <Recovery
          clearId={clearId}
          disabled={!!busy}
          onModeChange={setRecoveryMode}
          enableSignal={enableSaveSignal}
          data={{
            history,
            index,
            files,
            journal,
            focus,
            study,
            prepared,
            cached: Array.from(cache.entries()),
          }}
          load={(snapshot) => {
            reset();
            setCode("");
            setKey("");
            save(snapshot.history);
            select(snapshot.index);
            put(snapshot.files);
            target(snapshot.journal);
            ask(snapshot.focus);
            describe(snapshot.study);
            confirmStudy(false);
            setCache(new Map(snapshot.cached));
            const draft = snapshot.history[snapshot.index];
            const seq = ++showSeqRef.current;
            if (draft) {
              void (async () => {
                const { result: computed } = await localAsync(draft.files);
                if (seq === showSeqRef.current) checked(computed);
              })();
            } else {
              checked(undefined);
            }
          }}
        />
      </div>
      {busy && (
        <Progress label={busy} stop={() => controller.current?.abort()} />
      )}
      {error && (
        <div className={s.notice} role="alert">
          {error}
          <button className={s.soft} onClick={() => warn("")}>
            Dismiss
          </button>
        </div>
      )}
      <fieldset disabled={!!busy}>
        {v && checks ? (
          <div>
            <div className={s.reportBar}>
              <div>
                {history.length > 1 ? (
                  <select
                    aria-label="Select a draft"
                    value={index}
                    onChange={(e) => show(history, +e.target.value)}
                  >
                    {rows(history, (h) => h.engine).map(
                      ({ value: h, key }, n) => (
                        <option key={key} value={n}>
                          Draft {n + 1} · {h.files[0]?.name}
                        </option>
                      ),
                    )}
                  </select>
                ) : (
                  <span>Draft 1</span>
                )}
                <small>{v.engine}</small>
              </div>
              <div>
                <button
                  className={s.textButton}
                  onClick={() =>
                    download(
                      "pubbug-review.html",
                      formattedReview(
                        v,
                        history[index - 1]?.issues ?? [],
                        index + 1,
                        { checks, previous },
                      ),
                      "text/html",
                    )
                  }
                >
                  <FileText size={15} /> Download review
                </button>
                <button
                  className={s.textButton}
                  onClick={() =>
                    download(
                      "pubbug-review.json",
                      JSON.stringify({ format: "pubbug.author.v1", history }),
                    )
                  }
                >
                  <Download size={15} /> Save private history
                </button>
              </div>
            </div>
            <h1 className={s.reportTitle} data-long={(title?.length ?? 0) > 90}>
              {title}
            </h1>
            <input hidden type="file" ref={revisionPicker} aria-label="Revised manuscript file" accept={accepted}
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void quickCheck(file, true);
              }}/>
            <CheckReport key={"local-" + index} checks={checks} files={v.files} previous={previous} draft={index + 1}
              edit={index === history.length - 1 ? editPassage : undefined}
              upload={() => revisionPicker.current?.click()} />
            {v.files.length > 1 && index === history.length - 1 && <small>A revised file replaces all files for the next check. Use Edit text to keep supplements.</small>}
            {!!evaluation?.updates.length && (
              <section className={s.reassessment}>
                <strong>After reassessment</strong>
                <p>{evaluation.summary}</p>
                {rows(evaluation.updates, (r) => r.title).map(
                  ({ key, value: r }) => (
                    <details key={key} open={evaluation.updates.length === 1}>
                      <summary>
                        {r.decision} · {r.title}
                      </summary>
                      <p>{r.answer}</p>
                    </details>
                  ),
                )}
              </section>
            )}
            {onDevice && noChecks && !v.issues.length ? (
              <div className={s.coverage}>
                <h2>{checks.inconclusive ? "These results need more context" : "No calculations matched the local checks"}</h2>
                <p>
                  Try a passage with counts and percentages or a test statistic
                  and p-value. For scanned PDFs, paste results as text.
                </p>
                <div className={s.actions}>
                  <a href="/lab?lens=sheet">Check figures &amp; source data</a>
                  <a href="/screen">Screen references</a>
                </div>
              </div>
            ) : (
              <>
                {evaluation?.updates.length || v.letter.length > 330 ? (
                  <details className={s.overview}>
                    <summary>
                      {evaluation?.updates.length
                        ? "Original assessment before replies"
                        : "Read the editor’s assessment"}
                    </summary>
                    <p>{v.letter}</p>
                  </details>
                ) : (
                  <p className={s.lead}>{v.letter}</p>
                )}
                {v.issues.length > 0 &&
                  (() => {
                    const currentIssues = evaluation?.current ?? v.issues;
                    const addressed = currentIssues.filter(
                      (i) =>
                        i.state === "Addressed by author" ||
                        i.state === "Withdrawn by reviewer",
                    ).length;
                    const disputed = currentIssues.filter(
                      (i) => i.state === "Disagree",
                    ).length;
                    const open = currentIssues.length - addressed - disputed;
                    return (
                      <>
                        <div className={s.breakdown}>
                          {["Conclusion", "Analysis", "Clarity"].map((kind) => {
                            const count = currentIssues.filter(
                              (i) => i.priority === kind,
                            ).length;
                            return (
                              count > 0 && (
                                <span key={kind}>
                                  <b>{count}</b>{" "}
                                  {kind === "Conclusion"
                                    ? "Conclusion"
                                    : kind === "Analysis"
                                      ? "Analysis"
                                      : "Clarity"}
                                </span>
                              )
                            );
                          })}
                        </div>
                        <div
                          className={s.box}
                          role="status"
                          aria-live="polite"
                          style={{ padding: "12px 16px" }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              gap: 12,
                              flexWrap: "wrap",
                              fontSize: 14,
                              marginBottom: 8,
                            }}
                          >
                            <strong>
                              {currentIssues.length > 0 &&
                              addressed === currentIssues.length
                                ? "All concerns addressed"
                                : `${addressed} of ${currentIssues.length} ${currentIssues.length === 1 ? "concern" : "concerns"} addressed · ${open} open${disputed > 0 ? ` · ${disputed} disputed` : ""}`}
                            </strong>
                            <span>
                              {currentIssues.length > 0
                                ? Math.round(
                                    (addressed / currentIssues.length) * 100,
                                  )
                                : 0}
                              %
                            </span>
                          </div>
                          <progress
                            aria-label="Issue resolution progress"
                            max={currentIssues.length}
                            value={addressed}
                            style={{
                              width: "100%",
                              height: 6,
                              accentColor: "var(--green)",
                            }}
                          />
                          {currentIssues.length > 0 &&
                            addressed === currentIssues.length && (
                              <div
                                className={s.actions}
                                style={{ marginBottom: 0 }}
                              >
                                <a href="/lab?lens=sheet">
                                  Check figures &amp; source data
                                </a>
                                <a href="/screen">Screen references</a>
                              </div>
                            )}
                        </div>
                      </>
                    );
                  })()}
              </>
            )}
            {recoveryMode === "off" && (
              <div
                className={s.recovery}
                style={{ margin: "14px 0" }}
                role="region"
                aria-label="Save draft locally"
              >
                <div>
                  <strong>
                    Save Draft {index + 1} in this browser to compare revisions
                  </strong>
                  <small>
                    Opt-in only · API keys and sharing consent are never saved.
                  </small>
                </div>
                <div className={s.actions}>
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() => setEnableSaveSignal((n) => n + 1)}
                  >
                    Save Draft {index + 1} locally
                  </button>
                </div>
              </div>
            )}
            <details className={s.overview}>
              <summary>What this review could verify</summary>
              <p>{v.limitations}</p>
            </details>
            {onDevice && index === history.length - 1 && (
              <button
                onClick={() => {
                  nextDraft();
                  requestAnimationFrame(() =>
                    document.getElementById("ai-setup")?.scrollIntoView(),
                  );
                }}
              >
                Continue to AI review <ArrowRight size={16} />
              </button>
            )}
            <ClaimMap v={v} />
            <Arithmetic v={v} />
            {!!v.questions?.length && (
              <details className={s.changes}>
                <summary>
                  <span>Prepare for peer review</span>
                  <span>{v.questions.length} questions</span>
                </summary>
                <p>
                  Extra questions a reviewer may ask, separate from the main
                  findings.
                </p>
                {rows(v.questions, (q) => q.question).map(
                  ({ key, value: q }) => (
                    <details key={key}>
                      <summary>{q.question}</summary>
                      <p>{q.why}</p>
                      <blockquote>
                        <small>{locate(v.files, q.evidence)?.where}</small>
                        {q.evidence.quote}
                      </blockquote>
                      <strong>What to prepare</strong>
                      <p>{q.prepare}</p>
                    </details>
                  ),
                )}
              </details>
            )}
            {!!v.comparisons.length && (
              <details key={"changes-" + index} className={s.changes}>
                <summary>
                  <span>Since draft {index}</span>
                  <span>
                    {
                      v.comparisons.filter((c) => c.status === "Resolved")
                        .length
                    }{" "}
                    of {v.comparisons.length} resolved
                  </span>
                </summary>
                {v.comparisons.map((c) => (
                  <details key={c.index}>
                    <summary>
                      <span>{c.status}</span>
                      {history[index - 1]?.issues[c.index]?.title}
                    </summary>
                    <p>{c.reason}</p>
                    {c.evidence && (
                      <small>
                        {locate(v.files, c.evidence)?.where} · “
                        {c.evidence.quote}”
                      </small>
                    )}
                  </details>
                ))}
              </details>
            )}
            <Findings
              key={index}
              v={v}
              connected={connected}
              connection={connection}
              update={update}
              rebut={rebut}
            />
            <div className={s.resources}>
              <h2>Review record</h2>
              <Handoff
                key={index}
                v={v}
                draft={index + 1}
                download={download}
              />
              {reviewRefIds.length > 0 && (
                <div className={s.actions}>
                  <button
                    type="button"
                    className={s.soft}
                    onClick={() => openScreener(reviewRefIds)}
                  >
                    {reviewRefIds.length}{" "}
                    {reviewRefIds.length === 1 ? "reference" : "references"}{" "}
                    found · Screen for retractions
                  </button>
                </div>
              )}
              <details className={s.box}>
                <summary>
                  Study, files and preliminary AI readings ({v.readings.length})
                </summary>
                <p>
                  {v.journal} {v.focus}
                </p>
                {Object.entries(v.study).map(
                  ([k, t]) =>
                    t && (
                      <p key={k}>
                        <b>{fields[k as keyof Brief]}</b>
                        <br />
                        {t}
                      </p>
                    ),
                )}
                {rows(v.files, (f) => f.name).map(({ value: f, key }) => (
                  <details key={key}>
                    <summary>
                      {f.name} · {f.coverage}
                    </summary>
                    <pre>{f.text}</pre>
                  </details>
                ))}
                {v.readings.map((r) => (
                  <details key={r.role}>
                    <summary>{r.role} · preliminary notes</summary>
                    <p>{r.report}</p>
                  </details>
                ))}
              </details>
              <h2>Downloads</h2>
              <div className={s.actions}>
                <button
                  onClick={() =>
                    download(
                      "review.txt",
                      report(v, history[index - 1]?.issues || []) +
                        (onDevice
                          ? "\n\nLocal checks\n" +
                            coverageNotes(checks, v.files).join("\n") + "\n" +
                            ([
                              ["Review", concerns(checks, v.files)],
                              ["Passed", checks.matches],
                              ["Inconclusive", checks.unresolved],
                            ] as const).flatMap(([state, items]) =>
                              items.map(f => [state, f.label, f.where, f.quote, f.reason, f.advice].join(" · ")))
                              .join("\n")
                          : ""),
                    )
                  }
                >
                  Plain text report
                </button>
                <button
                  className={s.soft}
                  onClick={() => download("manuscript.txt", edited(v))}
                >
                  Revised text
                </button>
                <button
                  className={s.soft}
                  onClick={() =>
                    download(
                      "tasks.txt",
                      (evaluation?.current ?? v.issues)
                        .filter((i) => i.state !== "Addressed by author")
                        .map((i) =>
                          [
                            i.owner || "Unassigned",
                            i.state,
                            i.title,
                            i.replies.at(-1)?.answer ?? i.action,
                          ].join(" · "),
                        )
                        .join("\n\n"),
                    )
                  }
                >
                  Coauthor tasks
                </button>
              </div>
            </div>
            <small>
              Open downloaded reviews in a browser to print or save as PDF
              (includes excerpts). Private history saves extracted text, notes,
              drafts, and replies. Revised text omits formatting and figures.
            </small>
            <div className={s.actions}>
              <button onClick={() => nextDraft()}>
                Start draft {history.length + 1} from latest review{" "}
                <ArrowRight size={16} />
              </button>
              <button className={s.textButton} onClick={abandon}>
                Clear review
              </button>
              <a href="/lab?lens=sheet">Check figures &amp; source data</a>
              <a href="/screen">Screen references</a>
              <a href="/ci">Check pushes on GitHub or GitLab</a>
              <a href="/author-review/benchmark">
                See which mistakes the scanner missed
              </a>
            </div>
          </div>
        ) : (
          <>
            <div
              className={s.start}
              data-ready={!!manuscript.text}
              data-drag={drag}
              onDragOver={(e) => {
                e.preventDefault();
                dragging(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                  dragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                dragging(false);
                if (busy) return;
                const list = e.dataTransfer.files;
                if (!last && !manuscript.text && list.length === 1 && list[0]) void quickCheck(list[0]);
                else void load(list);
              }}
            >
              <input
                hidden
                ref={picker}
                type="file"
                multiple
                accept={accepted}
                aria-label="Manuscript files"
                onChange={(e) => {
                  void load(e.target.files);
                  e.target.value = "";
                }}
              />

              <input hidden type="file" ref={quickPicker} aria-label="Check one manuscript" accept={accepted}
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void quickCheck(file);
                }}/>
              {!manuscript.text && !last ? (
                <div className={s.hero}>
                  <div>
                    <h1>Check your manuscript</h1>
                    <p>
                      Drop a Word file or PDF to see which numbers agree,
                      inspect discrepancies, and compare your next draft.
                    </p>
                    <div className={s.actions}>
                      <button onClick={() => quickPicker.current?.click()}>
                        <Upload size={17} /> Check a file
                      </button>
                      <button
                        className={s.textButton}
                        onClick={() => {
                          const input = document.getElementById("manuscript");
                          if (
                            input?.parentElement instanceof HTMLDetailsElement
                          ) {
                            input.parentElement.open = true;
                            input.focus();
                          }
                        }}
                      >
                        Paste text
                      </button>
                    </div>
                    <small>
                      Stays on this device · no account needed · Word (.docx), PDF, LaTeX, Quarto, or text up to 30 MB.
                    </small>
                    <div className={s.actions}>
                      <button className={s.textButton} onClick={() => void quickCheck("example")}>Try a sample manuscript</button>
                      <button className={s.textButton} onClick={() => picker.current?.click()}>Add files for advanced review</button>
                      <button
                        type="button"
                        className={s.textButton}
                        onClick={() => setShowDissertationWorkspace((open) => !open)}
                      >
                        {showDissertationWorkspace
                          ? "Hide dissertation workspace"
                          : "Dissertation workspace"}
                      </button>
                    </div>
                    <small>
                      <a href="/author-review/benchmark">
                        How well do the numerical checks work?
                      </a>
                    </small>
                  </div>
                  <button
                    aria-label="Explore a sample review"
                    className={s.preview}
                    onClick={() => show([example], 0)}
                  >
                    <span className={s.samplePaper}>
                      <span>Abstract · Fictional study</span>
                      <span>
                        Tutoring <mark>increased the proportion of pupils</mark>{" "}
                        reaching the reading target by 14 percentage points.
                      </span>
                      <span className={s.annotation}>
                        <b>Who took the final test?</b>All 20 missing scores
                        came from the tutoring group.
                      </span>
                    </span>
                    <span>
                      Explore a sample review <ArrowUpRight size={17} />
                    </span>
                  </button>
                </div>
              ) : (
                <>
                  <h1>
                    {last
                      ? "Review draft " + (history.length + 1)
                      : "Your manuscript"}
                  </h1>
                  <div className={s.fileRow}>
                    <FileText size={22} />
                    <strong>{manuscript.name}</strong>
                    <button
                      className={s.textButton}
                      onClick={() => picker.current?.click()}
                    >
                      Replace all files
                    </button>
                  </div>
                </>
              )}
              {drag && (
                <div className={s.overlay}>
                  Drop your manuscript and supporting files
                </div>
              )}
            </div>
            <details className={s.paste} open={!!last && !prepared}>
              <summary>
                <FileText size={15} />{" "}
                {manuscript.text
                  ? "Read or edit manuscript text"
                  : "Paste manuscript text"}
              </summary>
              <textarea
                aria-label="Manuscript text"
                ref={editor}
                spellCheck={false}
                autoCorrect="off"
                id="manuscript"
                rows={9}
                value={manuscript.text}
                onChange={(e) =>
                  replace([
                    {
                      ...manuscript,
                      text: e.target.value,
                      coverage: "Author-edited text",
                    },
                    ...files.slice(1),
                  ])
                }
              />
            </details>
            {manuscript.text && (
              <>
                {!prepared && (
                  <div className={s.local}>
                    <button onClick={() => review(false)} disabled={!ready}>
                      Check numbers and wording on this device
                    </button>
                    <small>{last ? "Compares against draft " + history.length + ". Your original file stays untouched." : "Checks extracted text locally. Your original file stays untouched."}</small>
                  </div>
                )}
                {!prepared && (
                  <Requests
                    append={(added) => {
                      replace([...files, ...added]);
                      setDeep(true);
                    }}
                  />
                )}
                {!prepared && (
                  <Summary
                    append={(text) =>
                      replace([
                        ...files,
                        {
                          text,
                          name: "Local data summary",
                          coverage:
                            "Author-selected aggregates only. Original rows withheld.",
                        },
                      ])
                    }
                  />
                )}
                <small>
                  {manuscript.coverage} · {size.toLocaleString()} /{" "}
                  {MAX_AUTHOR_REVIEW_CHARS.toLocaleString()} characters across
                  all files
                </small>
                {!api && size > 180000 && (
                  <small role="status">
                    Companion compacts prompts over 240,000 characters while
                    keeping verbatim passages. Use a Direct API or Local /
                    Custom model to send all{" "}
                    {MAX_AUTHOR_REVIEW_CHARS.toLocaleString()} characters.
                  </small>
                )}
                {rows(files.slice(1), (f) => f.name).map(
                  ({ value: f, key }, n) => (
                    <details className={s.box} key={key}>
                      <summary>
                        {f.name} · {f.coverage}
                      </summary>
                      <pre>{f.text}</pre>
                      <button
                        className={s.soft}
                        onClick={() =>
                          replace(files.filter((_, j) => j !== n + 1))
                        }
                      >
                        Remove file
                      </button>
                    </details>
                  ),
                )}
                <button
                  className={s.textButton}
                  onClick={() => supplementPicker.current?.click()}
                >
                  <FilePlus2 size={16} /> Add supporting files
                </button>
                <input
                  hidden
                  ref={supplementPicker}
                  aria-label="Add supporting files"
                  type="file"
                  multiple
                  accept={accepted}
                  onChange={(e) => {
                    void load(e.target.files, true);
                    e.target.value = "";
                  }}
                />
                {setupRefIds.length > 0 && (
                  <div className={s.actions}>
                    <button
                      type="button"
                      className={s.soft}
                      onClick={() => openScreener(setupRefIds)}
                    >
                      {setupRefIds.length}{" "}
                      {setupRefIds.length === 1 ? "reference" : "references"}{" "}
                      found · Screen for retractions
                    </button>
                  </div>
                )}
                <p>
                  <small>
                    Attach a protocol, cited paper, reviewer comments, or
                    journal guide to compare in deep investigation. Images are
                    excluded and scripts are never executed; checks use supplied
                    files only.{" "}
                    <a href="https://github.com/dnncha/pubbug/blob/main/docs/reproduce.md">
                      Run analysis separately and attach the report
                    </a>
                    .
                  </small>
                </p>
                {size > MAX_AUTHOR_REVIEW_CHARS && (
                  <p role="alert">
                    Remove{" "}
                    {(size - MAX_AUTHOR_REVIEW_CHARS).toLocaleString()}{" "}
                    characters to fit this review.
                  </p>
                )}
                {!prepared && (
                  <>
                    <h2 id="ai-setup">Ask for an AI review</h2>
                    {!!cache.size && (
                      <p>
                        {cache.size} completed readings saved. Reconnect and
                        confirm your study to reuse unchanged readings.
                      </p>
                    )}
                    <label>
                      Target journal (optional)
                      <input
                        value={journal}
                        onChange={(e) => target(e.target.value)}
                      />
                    </label>
                    <label>
                      What are you most worried a reviewer will challenge?
                      (optional)
                      <textarea
                        value={focus}
                        rows={2}
                        onChange={(e) => ask(e.target.value)}
                      />
                    </label>
                    {connection}
                  </>
                )}
                {!prepared ? (
                  <div className={s.actions}>
                    {study.question && (
                      <button
                        disabled={!connected || !ready}
                        onClick={() => confirmStudy(true)}
                      >
                        Continue with saved summary
                      </button>
                    )}
                    <button
                      disabled={!ready || !connected}
                      onClick={() =>
                        run("Reconstructing your study", async (signal) => {
                          describe(await reconstruct(files, reviewer(signal)));
                          confirmStudy(true);
                          requestAnimationFrame(() =>
                            document
                              .getElementById("summary")
                              ?.scrollIntoView(),
                          );
                        })
                      }
                    >
                      Send files for a study summary
                    </button>
                    {(!ready || !connected) && (
                      <small role="status">
                        {!manuscript.text.trim()
                          ? "Add or paste manuscript text above to begin."
                          : size > MAX_AUTHOR_REVIEW_CHARS
                            ? "Trim the uploaded files below " +
                              MAX_AUTHOR_REVIEW_CHARS.toLocaleString() +
                              " characters to continue."
                            : !consent
                              ? "Check the sharing confirmation box above to enable AI review."
                              : api
                                ? byokMeta.requiresKey
                                  ? "Enter a " +
                                    byokMeta.label +
                                    " key above to enable AI review."
                                  : "Enter a local endpoint URL above to enable AI review."
                                : "Connect or pair Companion above to enable AI review."}
                      </small>
                    )}
                  </div>
                ) : (
                  <>
                    <h2 id="summary">Did we understand your study?</h2>
                    <p>
                      Correct any misunderstandings before the reviewers start.
                    </p>
                    {Object.entries(fields).map(([k, label]) => (
                      <label key={k}>
                        {label}
                        <textarea
                          rows={3}
                          value={study[k as keyof Brief]}
                          onChange={(e) =>
                            describe({ ...study, [k]: e.target.value })
                          }
                        />
                      </label>
                    ))}
                    <label className={s.consent}>
                      <input
                        type="checkbox"
                        checked={deep}
                        onChange={(e) => setDeep(e.target.checked)}
                      />{" "}
                      Deep investigation
                    </label>
                    <p>
                      Traces up to 48 claims to methods, results, and supporting
                      files, then runs a second reading to test each link.
                    </p>
                    <p>
                      Runs {deep ? "up to 12" : "10"} more requests on {engine}.
                      Allow a few minutes.
                    </p>
                    <button
                      className={s.textButton}
                      onClick={() => confirmStudy(false)}
                    >
                      Change setup
                    </button>
                    <button
                      disabled={!connected || !ready}
                      onClick={() => review(true)}
                    >
                      Confirm summary and run review
                    </button>
                  </>
                )}
              </>
            )}
            <div className={s.actions}>
              {last ? (
                <button
                  className={s.soft}
                  onClick={() => show(history, history.length - 1)}
                >
                  Discard draft and return
                </button>
              ) : (
                !manuscript.text && (
                  <>
                    <button
                      className={s.textButton}
                      onClick={() => historyPicker.current?.click()}
                    >
                      <FolderOpen size={17} /> Resume a saved review
                    </button>{" "}
                    <input
                      hidden
                      ref={historyPicker}
                      aria-label="Resume from a private history file"
                      type="file"
                      accept=".json"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file)
                          void run("Opening history", async (signal) => {
                            const items = restore(await file.text());
                            signal.throwIfAborted();
                            show(items, items.length - 1);
                          });
                      }}
                    />
                  </>
                )
              )}
              {!!manuscript.text && (
                <>
                  <button
                    type="button"
                    className={s.soft}
                    onClick={() => setShowDissertationWorkspace((open) => !open)}
                  >
                    {showDissertationWorkspace
                      ? "Hide dissertation workspace"
                      : "Dissertation workspace"}
                  </button>
                  <button className={s.soft} onClick={abandon}>
                    Clear review
                  </button>
                </>
              )}
            </div>
            {showDissertationWorkspace && (
              <DissertationWorkspacePanel
                sources={files}
                onClose={() => setShowDissertationWorkspace(false)}
              />
            )}
            <small>
              Files stay on this device until you approve sharing. For a single
              calculation, use the <a href="/notebook">private notebook</a>.
            </small>
          </>
        )}
      </fieldset>
    </div>
  );
}
