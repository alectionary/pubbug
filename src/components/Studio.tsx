"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Plug, Play, Plus, Square } from "lucide-react";
import { calculate, normalizeIdentifier, repo } from "@/lib/proof";
import {
  extract,
  historyStore,
  parseReview,
  prompt,
  type Session,
  type Provider,
  type Review,
  type Paper,
} from "@/lib/studio";
import type { PaperAuditReport } from "@/lib/forensics/audit";
import { scanNumbers } from "@/lib/forensics/numbers";
import { runStatCheck } from "@/lib/forensics/statcheck";
import { Submit, Copy } from "./Submit";

const bridge = "http://127.0.0.1:3976";
const names = { codex: "Codex", claude: "Claude Code" };
const offline = { codex: false, claude: false };
type Job = {
  id: string;
  session: Session;
  provider: Provider;
  mode: Review["mode"];
  question: string;
};
export function Studio() {
  const companion = useRef<Window | null>(null);
  const job = useRef<Job | null>(null);
  const [windows, setWindows] = useState(false);
  const [agents, connect] = useState(offline);
  const [provider, pick] = useState<Provider>("codex");
  const [sessions, list] = useState<Session[]>([]);
  const [session, open] = useState<Session>();
  const [input, edit] = useState("");
  const [question, ask] = useState("");
  const [busy, wait] = useState(false);
  const [running, run] = useState(false);
  const [error, warn] = useState("");
  const [log, record] = useState<string[]>([]);
  const [draft, review] = useState<number>();
  const [pending, pair] = useState(false);
  const [dragging, setDragging] = useState(false);
  const locked = busy || running;
  function show(next?: Session) {
    open(next);
    review(undefined);
    ask("");
    warn("");
    edit("");
    record([]);
  }
  function save(next: Session) {
    open(next);
    historyStore(next)
      .then(list)
      .catch(() =>
        warn("Browser storage unavailable. Export your work before leaving."),
      );
  }
  function finish(message = "") {
    job.current = null;
    run(false);
    warn(message);
  }
  useEffect(() => {
    setWindows(/Windows/i.test(navigator.userAgent));
    edit(new URLSearchParams(location.search).get("q") || "");
    historyStore()
      .then(list)
      .catch(() =>
        warn("Browser storage unavailable. Sessions may not persist."),
      );
    function receive(event: MessageEvent) {
      if (event.origin !== bridge || event.source !== companion.current) return;
      const data = event.data;
      if (data.kind === "connected") {
        connect(data.providers);
        pair(false);
        pick(data.providers.codex ? "codex" : "claude");
        warn(
          data.providers.codex || data.providers.claude
            ? ""
            : "Sign in to Codex from PubBug Companion or sign in to Claude Code, then reconnect.",
        );
        return;
      }
      const active = job.current;
      if (!active || data.id !== active.id) return;
      if (data.kind === "progress")
        record((lines) =>
          lines.at(-1) === data.message ? lines : [...lines, data.message],
        );
      if (data.kind === "error") finish(data.message);
      if (data.kind === "result") {
        const { session, mode, question, provider } = active;
        const next = parseReview(data.text, provider, mode, question, session);
        save({ ...session, reviews: [...session.reviews, next] });
        record((lines) => [
          ...lines,
          "Report received · calculation checks complete",
        ]);
        finish();
        ask("");
      }
    }
    const timer = setInterval(() => {
      if (companion.current?.closed) {
        companion.current = null;
        connect(offline);
        pair(false);
        if (job.current) finish("Companion disconnected. Reconnect to retry.");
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
    companion.current = window.open(
      bridge,
      "_blank",
      "popup,width=495,height=405",
    );
    if (!companion.current)
      warn("Allow the connection window for PubBug, then retry.");
    pair(!!companion.current);
  }
  async function load(file?: File) {
    if (locked) return;
    warn("");
    wait(true);
    try {
      let paper: Paper;
      if (file) paper = await extract(file);
      else {
        const id = normalizeIdentifier(input);
        if (
          !/^(10\.\d{4,9}\/\S+|(?:PMID:)?\d{5,9}|\d{4}\.\d{4,5}(?:v\d+)?)$/i.test(
            id,
          )
        )
          throw Error("Enter a DOI, PubMed ID or arXiv identifier.");
        const res = await fetch("/api/audit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input: input.trim() }),
        });
        const data: PaperAuditReport & { error?: string } = await res.json();
        if (!res.ok) throw Error(data.error || "Could not load paper");
        const p = data.paper;
        if (!p.fullTextExcerpt.trim())
          throw Error("No source text available. Load a PDF instead.");
        paper = {
          title: p.title || input,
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
        };
      }
      const next = {
        ...paper,
        id: Date.now() + "-" + crypto.randomUUID(),
        reviews: [],
      };
      show(next);
      save(next);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function start(mode: Review["mode"]) {
    if (!session || !agents[provider] || !companion.current || locked) return;
    const id = crypto.randomUUID();
    const task = mode === "Blind review" ? "" : question;
    const text = prompt(session, mode, task, session.reviews);
    if (text.length > 240000) {
      warn("This review is too large. Try a blind review or a shorter PDF.");
      return;
    }
    job.current = { session, id, provider, mode, question: task };
    warn("");
    run(true);
    review(undefined);
    record([names[provider] + " · " + mode]);
    companion.current.postMessage(
      { kind: "run", id, provider, prompt: text },
      bridge,
    );
  }
  const checks = useMemo(() => {
    if (!session) return [];
    return [
      ...scanNumbers(session.text).map(
        (i) => i.excerpt + " → " + i.result + ". " + i.assumption,
      ),
      ...runStatCheck(session.text)
        .filter((i) => i.isError)
        .map((i) => i.rawMatch + " → " + i.computedP + ". " + i.explanation),
    ];
  }, [session?.text]);
  const connected = agents.codex || agents.claude;
  const connectedLabels = (["codex", "claude"] as const)
    .filter((k) => agents[k])
    .map((k) => names[k])
    .join(" + ");
  return (
    <div className="studio">
      <div className="studio-head">
        <h1>Agent Studio</h1>
        <div className="studio-head-actions">
          {connected && (
            <span className="pill pill-verified">
              <span className="status-dot" aria-hidden="true" />
              Connected · {connectedLabels}
            </span>
          )}
          <button className="run" disabled={locked} onClick={link}>
            <Plug size={16} />
            {connected
              ? "Reconnect"
              : pending
                ? "Retry connection"
                : "Connect agents"}
          </button>
        </div>
      </div>
      {!connected && (
        <div className="studio-connect">
          <strong>{pending ? "Choose “Connect this tab” and leave the window open." : "Connect Codex or Claude Code"}</strong>
          <p>Open PubBug Companion, sign in with ChatGPT if prompted, then choose <b>Connect agents</b>. Both downloads include Codex and Node.</p>
          <div className="companion-downloads">
            {(windows ? ["Windows", "Mac"] : ["Mac", "Windows"]).map((platform, index) => (
              <div key={platform}>
                <a className={index === 0 ? "cta" : "run"} href={repo + "/releases/download/" + (platform === "Windows" ? "windows-v1.0.0/PubBug-Setup.exe" : "companion-v1.0.0/PubBug-Companion.dmg")}>
                  Download for {platform} ↓
                </a>
                <small>{platform === "Windows" ? "Windows 10 or 11 · x64" : "macOS 14+ · Apple silicon and Intel"}</small>
              </div>
            ))}
          </div>
          <small>Windows may show “Unknown publisher” because the installer is unsigned. <a href={repo + "/releases/tag/windows-v1.0.0"}>Check the release and SHA-256</a>.</small>
          <details open={pending}>
            <summary>Other platforms and connection help</summary>
            <p>With Node 22.13+ and a signed-in Codex CLI or Claude Code on your PATH, run this command and leave Terminal open.</p>
            <pre>npx -y https://pubbug.org/companion.tgz</pre>
            <Copy label="Copy command" value="npx -y https://pubbug.org/companion.tgz"/>
            <p>Claude Code requires a separate installation and sign-in. On Windows, run PubBug-Setup.exe, then open PubBug Companion from Start or the system tray. On Mac, drag the app into Applications and look for the ladybug in the menu bar. Run only one companion at a time and allow the connection pop-up. Close the pop-up to disconnect.</p>
            <a href={repo+"/tree/main/companion"}>Source and installation guide</a>
          </details>
        </div>
      )}
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      <div className="studio-layout">
        <div className="studio-sessions">
          <button className="run" disabled={locked} onClick={() => show()}>
            <Plus size={15} />
            New audit
          </button>
          <h2>On this browser</h2>
          {sessions.length === 0 && (
            <small>
              Papers and reports are saved here until you delete them or clear
              site data.
            </small>
          )}
          {sessions.map((s) => (
            <button
              type="button"
              key={s.id}
              disabled={locked}
              aria-pressed={session?.id === s.id}
              onClick={() => show(s)}
            >
              <span>{s.title}</span>
              <small>
                {s.reviews.length} reports ·{" "}
                {new Date(Number(s.id.split("-")[0])).toLocaleDateString()}
              </small>
            </button>
          ))}
        </div>
        <div className="studio-main">
          {!session ? (
            <section>
              <h2>Which paper should we audit?</h2>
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
                    placeholder="10.1055/a-2870-7457"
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
                <span>Drop a PDF or choose a file</span>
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
              <small>
                Identifiers go to PubBug for lookup. PDF text is extracted in
                this browser. Check the coverage before running an agent.
                Scanned images require OCR.
              </small>
            </section>
          ) : (
            <>
              <section>
                <small>
                  Source · {session.text.length.toLocaleString()} characters
                </small>
                <h2>{session.title}</h2>
                <p>{session.coverage}</p>
                {session.doi && (
                  <a href={"/paper/" + encodeURIComponent(session.doi)}>
                    Paper dossier ↗
                  </a>
                )}
                {session.existing.length > 0 && (
                  <p>
                    Already reported{" "}
                    {session.existing.map((id) => (
                      <a key={id} href={"/pcve/" + id}>
                        {id}{" "}
                      </a>
                    ))}
                  </p>
                )}
                <details>
                  <summary>Inspect supplied text</summary>
                  <div className="studio-source">{session.text}</div>
                </details>
                <details>
                  <summary>
                    Local numerical screen · {checks.length} possible
                    discrepancies
                  </summary>
                  <small>
                    Pattern matching can miss tables and misread context. These
                    leads stay separate from the agent review.
                  </small>
                  {checks.map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
                </details>
              </section>
              <section className="studio-controls">
                <label>
                  Agent
                  <select
                    value={provider}
                    disabled={!connected || locked}
                    onChange={(e) => pick(e.target.value as Provider)}
                  >
                    {(["codex", "claude"] as const).map((key) => (
                      <option key={key} value={key} disabled={!agents[key]}>
                        {names[key]}
                        {agents[key] ? "" : " · disconnected"}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {session.reviews.length
                    ? "Follow-up or challenge focus"
                    : "Audit focus (optional)"}
                  <input
                    maxLength={1500}
                    disabled={locked}
                    value={question}
                    onChange={(e) => ask(e.target.value)}
                    placeholder="Check the denominator and rounding in Table 2"
                  />
                </label>
                <small>
                  Runs send the supplied text to {names[provider]} and use your
                  allowance. Only share material you have permission to send.
                  Challenges and follow-ups include up to three recent reports.
                  Blind reviews receive the source alone.
                </small>
                <div className="actions">
                  {running ? (
                    <button
                      onClick={() =>
                        companion.current?.postMessage({ kind: "stop" }, bridge)
                      }
                    >
                      <Square size={14} />
                      Stop
                    </button>
                  ) : session.reviews.length ? (
                    <>
                      <button
                        disabled={!connected}
                        onClick={() => start("Challenge")}
                      >
                        Challenge findings
                      </button>
                      <button
                        className="run"
                        disabled={!connected}
                        onClick={() => start("Blind review")}
                      >
                        Blind review
                      </button>
                      <button
                        className="run"
                        disabled={!connected || !question.trim()}
                        onClick={() => start("Follow-up")}
                      >
                        Ask follow-up
                      </button>
                    </>
                  ) : (
                    <button
                      disabled={!connected}
                      onClick={() => start("Audit")}
                    >
                      <Play size={15} />
                      Run audit
                    </button>
                  )}
                </div>
                <div role="status" className={running ? "studio-live" : ""}>
                  {log.map((line, i) => (
                    <small key={i}>{line}</small>
                  ))}
                </div>
              </section>
              {session.reviews
                .map((r, i) => (
                  <section key={r.time}>
                    <small>
                      {names[r.provider]} · {r.mode} ·{" "}
                      {new Date(r.time).toLocaleString()}
                    </small>
                    {r.question && (
                      <p>
                        <b>{r.question}</b>
                      </p>
                    )}
                    <h2>{r.summary}</h2>
                    <p className="studio-evidence">{r.evidence}</p>
                    <p>{r.limitations}</p>
                    {r.draft && (
                      <ProofReview
                        report={r.draft}
                        text={session.text}
                        active={draft === i}
                        toggle={() => review(draft === i ? undefined : i)}
                      />
                    )}
                  </section>
                ))
                .reverse()}
              <div className="actions">
                <button
                  className="run"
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
                  Export session with source
                </button>
                <button
                  className="run"
                  disabled={locked}
                  onClick={async () => {
                    if (confirm("Delete this local paper and its reports?")) {
                      list(await historyStore(undefined, session.id));
                      show();
                    }
                  }}
                >
                  Delete local session
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
function ProofReview({
  report,
  text,
  active,
  toggle,
}: {
  report: NonNullable<Review["draft"]>;
  text: string;
  active: boolean;
  toggle: () => void;
}) {
  const run = calculate(report.proof);
  const exact = text
    .replace(/\s+/g, " ")
    .includes(report.excerpt.replace(/\s+/g, " "));
  return (
    <div>
      <div className="output">
        <b>Arithmetic reproduced</b>
        <code>{run.formula}</code>Reported {report.proof.operator}{" "}
        {report.proof.reported} · Computed {run.result}
      </div>
      <blockquote>{report.excerpt}</blockquote>
      <p>
        {report.location} · {report.assumption}
      </p>
      <small>
        {exact
          ? "Quote located in supplied text."
          : "Quote not found verbatim. Check the transcription."}{" "}
        Verify source, assumptions and existing findings before submitting.
        Community reviewers decide publication.
      </small>
      <div className="actions">
        <button className="run" onClick={toggle}>
          {active ? "Close editor" : "Review for submission"}
        </button>
      </div>
      {active && <Submit initial={report} />}
    </div>
  );
}
