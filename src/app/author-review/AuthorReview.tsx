"use client";

import { rows } from "./rows";
import { useEffect, useRef, useState } from "react";
import { LockKeyhole, Files, ArrowRight, FileText } from "lucide-react";
import { ZodError } from "zod";
import {
  blank,
  locate,
  fields,
  edited,
  reconstruct,
  referee,
  challenge,
  report,
  restore,
  roles,
  track,
  type Issue,
  type Version,
  type Source,
  type Brief,
} from "@/lib/author-review";
import { getByokMeta } from "@/lib/byok";
import { inspect } from "../notebook/check";
import { read, pair, send, accepted } from "./connection";
import { example } from "./example";
import Findings from "./Findings";
import s from "./review.module.css";

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function local(files: Source[]) {
  return inspect([(files[0] ?? empty).text], false);
}
function localIssues(files: Source[], checks: ReturnType<typeof local>) {
  return checks.flags
    .filter(
      (f) =>
        f.quote.trim().length >= 5 &&
        (files[0] ?? empty).text.includes(f.quote.trim()),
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
        evidence: [{ file: 0, quote: f.quote.trim() }],
      }),
    );
}
const empty = { name: "Pasted manuscript", text: "", coverage: "Plain text" };
const meta = getByokMeta("openai");
export default function AuthorReview() {
  const [history, save] = useState<Version[]>([]);
  const [index, select] = useState(-1);
  const v = history[index];
  const last = history.at(-1);
  const [files, put] = useState<Source[]>([empty]);
  const [study, describe] = useState<Brief>(blank);
  const [focus, ask] = useState("");
  const [journal, target] = useState("");
  const [prepared, confirmStudy] = useState(false);
  const [api, switchApi] = useState(false);
  const [model, choose] = useState(meta.defaultModel);
  const [apiKey, setKey] = useState("");
  const [code, setCode] = useState("");
  const [token, connect] = useState("");
  const [consent, allow] = useState(false);
  const [busy, progress] = useState("");
  const [error, warn] = useState("");
  const [checks, checked] = useState<ReturnType<typeof local>>();
  const controller = useRef<AbortController | null>(null);
  const cache = useRef(new Map<string, string>());
  const top = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const manuscript = files[0] ?? empty;
  const connected = consent && Boolean(api ? apiKey.trim() : token);
  const packet = { files, journal, focus, study };
  const size = files.reduce((n, f) => n + f.text.length, 0);
  const engine = api ? "OpenAI · " + model : "Companion · Codex";
  const ready = !!manuscript.text.trim() && size <= 160000;
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("pubbug-companion-session");
      if (saved) queueMicrotask(() => connect(saved));
    } catch {}
    return () => controller.current?.abort();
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
  function reset() {
    allow(false);
    cache.current.clear();
    warn("");
  }
  function show(items: Version[], n: number) {
    const item = items[n];
    if (!item) return;
    checked(local(item.files));
    save(items);
    select(n);
    reset();
    top.current?.scrollIntoView();
  }
  function replace(next: Source[]) {
    put(next);
    confirmStudy(false);
    describe(blank);
    reset();
  }
  function nextDraft() {
    if (!last) return;
    replace([
      {
        name: "Revised manuscript",
        text: edited(last),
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
              ? "Connection failed. Check Companion or your OpenAI connection."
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
      const text = await send(api, api ? apiKey : token, model, prompt, signal);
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
        if ([...added, ...next].reduce((n, f) => n + f.text.length, 0) > 160000)
          throw Error(
            "Choose shorter extracts. Combined limit is 160,000 characters.",
          );
      }
      replace([...next, ...added]);
    });
  }
  function review(ai: boolean) {
    void run("Checking the manuscript", async (signal) => {
      const sources = [
        { ...manuscript, text: manuscript.text.trim() },
        ...files.slice(1),
      ];
      const result = local(sources);
      const previous = last?.issues || [];
      const reading = ai
        ? await referee(
            { ...packet, files: sources },
            previous,
            async (prompt) => {
              const cached = cache.current.get(prompt);
              if (cached) return cached;
              const response = await reviewer(signal)(prompt);
              if (
                !prompt.includes("Adjudicate the independent reports") &&
                response.trim()
              )
                cache.current.set(prompt, response);
              return response;
            },
            progress,
            {
              flags: result.flags.slice(0, 20),
              matches: result.matches.slice(0, 20),
            },
          )
        : {
            letter: result.flags.length
              ? result.flags.length + " local checks need a closer look."
              : "No flags from the local checks.",
            limitations:
              "Only the manuscript text was scanned. These checks cover selected numbers and phrases. They cannot establish that the study is sound. Review all matches below.",
            readings: [],
            issues: localIssues(sources, result),
            comparisons: previous.map((i, n) => ({
              index: n,
              status: "Cannot tell" as const,
              reason: manuscript.text.includes(i.evidence[0]?.quote ?? "")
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
            files: sources,
            ...reading,
            engine: ai ? engine : "On-device checks",
          },
        ],
        history.length,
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
        );
        update(n, {
          ...item,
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
    save([]);
    select(-1);
    ask("");
    target("");
    setKey("");
    setCode("");
    connect("");
    checked(undefined);
  }
  const connection = (
    <div className={s.box}>
      <h3>Choose who reads your files</h3>
      <div className={s.actions}>
        {["Codex via Companion", "OpenAI API"].map((label, n) => (
          <button
            key={label}
            aria-pressed={api === !!n}
            className={api === !!n ? "" : s.soft}
            onClick={() => {
              switchApi(!!n);
              reset();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {api ? (
        <div className={s.grid}>
          <label>
            API key · held in this page only
            <input
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => {
                setKey(e.target.value);
                reset();
              }}
            />
          </label>
          <label>
            Model
            <select
              value={model}
              onChange={(e) => {
                choose(e.target.value);
                reset();
              }}
            >
              {meta.models.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : token ? (
        <p>
          Companion paired.{" "}
          <button
            className={s.soft}
            onClick={() => {
              connect("");
              reset();
            }}
          >
            Pair again
          </button>
        </p>
      ) : (
        <>
          <p>
            Open{" "}
            <a href="/companion" target="_blank" rel="noreferrer">
              PubBug Companion
            </a>{" "}
            and sign in to Codex. Copy the code from{" "}
            <a href="http://127.0.0.1:3976" target="_blank" rel="noreferrer">
              your local Companion
            </a>
            .
          </p>
          <div className={s.actions}>
            <input
              aria-label="Pairing code"
              autoComplete="off"
              placeholder="Six-digit code"
              inputMode="numeric"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <button
              disabled={!/^\d{6}$/.test(code)}
              onClick={() =>
                run("Pairing", async () => {
                  connect(await pair(code));
                  setCode("");
                })
              }
            >
              Pair Companion
            </button>
          </div>
        </>
      )}
      <p>
        {api
          ? "OpenAI bills your API account directly."
          : "Codex uses your connected account."}{" "}
        {v
          ? "One request per challenge."
          : "One request to reconstruct the study, then seven independent readings and one editorial review."}{" "}
        Provider limits and retention policies apply. Remove personal data and
        secrets first.
      </p>
      <label className={s.consent}>
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => allow(e.target.checked)}
        />
        I can share these files’ extracted text, filenames, study notes, review
        history and replies with OpenAI for this review.
      </label>
    </div>
  );
  return (
    <div ref={top} className={s.root}>
      <div className={s.row}>
        <strong>
          <LockKeyhole size={15} /> PubBug Review
        </strong>
        <small>Private · Nothing posted to PubBug</small>
      </div>
      {busy && (
        <div role="status" className={s.notice}>
          {busy}{" "}
          <button
            className={s.soft}
            onClick={() => controller.current?.abort()}
          >
            Stop
          </button>
        </div>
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
            <div className={s.actions}>
              <label>
                Review
                <select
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
              </label>
              <small>{v.engine}</small>
            </div>
            <h1 className={s.letter}>{v.letter}</h1>
            <p>{v.limitations}</p>
            {!!v.comparisons.length && (
              <section className={s.box}>
                <h2>Since draft {index}</h2>
                {v.comparisons.map((c) => (
                  <p key={c.index}>
                    <b>
                      {history[index - 1]?.issues[c.index]?.title} · {c.status}
                    </b>
                    <br />
                    {c.reason}
                    {c.evidence && (
                      <small>
                        {locate(v.files, c.evidence)?.where} · “
                        {c.evidence.quote}”
                      </small>
                    )}
                  </p>
                ))}
              </section>
            )}
            <Findings
              key={index}
              v={v}
              connected={connected}
              update={update}
              rebut={rebut}
            />
            <details className={s.box}>
              <summary>
                Local checks · {checks.flags.length} flags,{" "}
                {checks.matches.length} matches
              </summary>
              <p>{checks.coverage} Confirm each assumption before revising.</p>
              {rows(
                [...checks.flags, ...checks.matches],
                (f) => f.where + f.label,
              ).map(({ value: f, key }, n) => (
                <p key={key}>
                  <b>
                    {n < checks.flags.length ? "Check" : "Match"} · {f.where} ·{" "}
                    {f.label}
                  </b>
                  <br />
                  {f.quote}
                  <br />
                  {f.reason} {f.advice}
                </p>
              ))}
            </details>
            <details className={s.box}>
              <summary>
                Study, source files and independent readings (
                {v.readings.length})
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
            <details className={s.box} open={connected}>
              <summary>Connect a reviewer for challenges</summary>
              {connection}
            </details>
            <h2>Take the review back to your team</h2>
            <div className={s.actions}>
              <button
                onClick={() =>
                  download(
                    "review.txt",
                    report(v, history[index - 1]?.issues || []) +
                      "\n\nLocal checks\n" +
                      [...checks.flags, ...checks.matches]
                        .map((f) =>
                          [f.where, f.quote, f.reason, f.advice].join(" · "),
                        )
                        .join("\n"),
                  )
                }
              >
                Download report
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
                    v.issues
                      .map((i) =>
                        [
                          i.owner || "Unassigned",
                          i.state,
                          i.title,
                          i.action,
                        ].join(" · "),
                      )
                      .join("\n\n"),
                  )
                }
              >
                Coauthor tasks
              </button>
              <button
                className={s.soft}
                onClick={() =>
                  download(
                    "pubbug-review.json",
                    JSON.stringify({ format: "pubbug.author.v1", history }),
                  )
                }
              >
                Save private history
              </button>
            </div>
            <small>
              Keep downloads private. History includes all extracted text and
              replies in plain text. Revised text excludes formatting and
              figures.
            </small>
            <div className={s.actions}>
              <button onClick={nextDraft}>
                Start draft {history.length + 1} from latest review{" "}
                <ArrowRight size={16} />
              </button>
              <button className={s.soft} onClick={abandon}>
                Clear review
              </button>
            </div>
          </div>
        ) : (
          <>
            <h1>
              {last
                ? "What changed in draft " + (history.length + 1) + "?"
                : "What might a reviewer question?"}
            </h1>
            <p className={s.intro}>
              {last
                ? "Uploading replaces all files. If you edit the text instead, check the existing supplements before comparing drafts."
                : "Bring your manuscript and the evidence behind it. Check the numbers here, then ask independent AI readers to test your main conclusion."}
            </p>
            <div
              className={s.drop}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!busy) void load(e.dataTransfer.files);
              }}
            >
              <Files size={32} />
              <h2>
                {manuscript.text
                  ? manuscript.name
                  : "Drop your manuscript here"}
              </h2>
              <p>
                PDF, Word, LaTeX or text first. Add the protocol, tables, code,
                references or journal guidance alongside it.
              </p>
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
              <button onClick={() => picker.current?.click()}>
                {manuscript.text ? "Replace all files" : "Choose files"}
              </button>
              {!manuscript.text && !last && (
                <button className={s.soft} onClick={() => show([example], 0)}>
                  Explore a sample review
                </button>
              )}
            </div>
            <details className={s.box} open={!!last && !prepared}>
              <summary>
                <FileText size={15} />{" "}
                {manuscript.text
                  ? "Read or edit manuscript text"
                  : "Paste manuscript text"}
              </summary>
              <textarea
                aria-label="Manuscript text"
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
                <small>
                  {manuscript.coverage} · {size.toLocaleString()} / 160,000
                  characters across all files
                </small>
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
                <label>
                  Add supporting files
                  <input
                    type="file"
                    multiple
                    accept={accepted}
                    onChange={(e) => {
                      void load(e.target.files, true);
                      e.target.value = "";
                    }}
                  />
                </label>
                <p>
                  <small>
                    Preview the extracted text. Images are excluded. Scripts are
                    read as text and never executed. Literature and journal
                    checks use only supplied material.
                  </small>
                </p>
                <div className={s.actions}>
                  <button onClick={() => review(false)} disabled={!ready}>
                    Check numbers and wording on this device
                  </button>
                </div>
                <h2>Request a full AI review</h2>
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
                {!prepared ? (
                  <button
                    disabled={!ready || !connected}
                    onClick={() =>
                      run("Reconstructing your study", async (signal) => {
                        describe(await reconstruct(files, reviewer(signal)));
                        confirmStudy(true);
                      })
                    }
                  >
                    Send files for a study summary
                  </button>
                ) : (
                  <>
                    <h2>Did we understand your study?</h2>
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
                    <p>{Object.keys(roles).join(" · ")}</p>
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
                  <label className={s.restore}>
                    Resume from a private history file
                    <input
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
                  </label>
                )
              )}
              {!!manuscript.text && (
                <button className={s.soft} onClick={abandon}>
                  Clear review
                </button>
              )}
            </div>
            <small>
              Files stay in this tab until you choose to send them. Download
              your history before closing. For a single calculation, use the{" "}
              <a href="/notebook">private notebook</a>.
            </small>
          </>
        )}
      </fieldset>
    </div>
  );
}
