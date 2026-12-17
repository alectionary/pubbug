"use client";
import { useState } from "react";
import { FileText } from "lucide-react";
import { PrivacyBadge } from "@/components/SurfaceChrome";
import { inspect, limit, readPages } from "./check";

const fields = ["Claim and source location", "Methods, controls and exclusions", "Alternative explanations and uncertainty", "Questions for the authors"];
const sample = "Results\n3 of 8 (75.0%) participants responded. In the control group, 2 of 8 (25.0%) responded.\nThe test gave t(28) = 1.20, p = .004.";
const limits = "Only recognised text patterns are checked. Figures, raw data and references need separate review. Verify each flag against your methods and source data.";
type Result = ReturnType<typeof inspect>;

function Findings({ items }: { items: Result["flags"] }) {
  return items.map(({ label, quote, reason, advice, where }) => (
    <article className="card" key={JSON.stringify([where, label, quote, reason])}>
      <strong>{where} · {label}</strong>
      <blockquote>{quote}</blockquote>
      <p>{reason}</p>
      <small>{advice}</small>
    </article>
  ));
}

export default function Page() {
  const [text, edit] = useState("");
  const [notes, write] = useState(fields.map(() => ""));
  const [result, set] = useState<Result>();
  const [busy, progress] = useState("");
  const [error, warn] = useState("");

  function change(value: string) {
    edit(value);
    set(undefined);
    warn("");
  }

  async function open(file: File) {
    if ((text || result || notes.some(Boolean)) && !confirm("Replace this review with the new PDF? This clears the current text, results and notes.")) return;
    progress("Opening PDF…");
    warn("");
    try {
      const pages = await readPages(file, progress);
      const review = inspect(pages, true);
      write(fields.map(() => ""));
      edit("");
      set(review);
    } catch (e) {
      set(undefined);
      warn(e instanceof Error && /^(Choose a PDF|This PDF has|No readable text)/.test(e.message) ? e.message : "Could not read this PDF. Try an unlocked copy or paste the text.");
    } finally {
      progress("");
    }
  }

  function download() {
    const lines = ["Private manuscript review", limits];
    if (result) {
      lines.push(result.coverage, ...result.context.map(c => c.advice));
      for (const [title, items] of [["Flags to review", result.flags], ["Matching calculations", result.matches]] as const) {
        lines.push(title + " (" + items.length + ")");
        for (const item of items) lines.push([item.where, item.label, item.quote, item.reason, item.advice].join("\n"));
      }
    } else lines.push("Checks not run");
    fields.forEach((f, i) => lines.push(f + "\n" + notes[i]));
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([lines.join("\n\n")], { type: "text/plain;charset=utf-8" }));
    link.download = "private-review.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  return <div className="narrow manuscript">
    <nav className="breadcrumb-bar" aria-label="Breadcrumb">
      <a href="/tools">Tools</a>
      <span aria-hidden="true">/</span>
      <span className="breadcrumb-id">Private manuscript check</span>
    </nav>
    <div className="eyebrow-row">
      <PrivacyBadge boundary="local-browser" />
      <span className="pill">Nothing uploaded or saved</span>
    </div>
    <h1>Check your manuscript privately</h1>
    <p className="page-lead">Catch arithmetic slips, impossible p-values, and stat mismatches before reviewers do. Your PDF and notes stay strictly in this browser tab.</p>
    <article className="card">
      <label className="dropzone-box" style={{ marginBottom: 16 }}>
        <FileText size={20} aria-hidden="true" />
        <span className="dropzone-title">Choose a manuscript PDF to check · up to 30 MB</span>
        <span className="dropzone-sub">Parsed locally in your browser · never sent to a server or AI</span>
        <input type="file" accept=".pdf,application/pdf" disabled={!!busy} onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void open(file);
        }}/>
      </label>
      <label>Or paste your manuscript or results
        <textarea rows={5} aria-label="Results excerpt or manuscript" disabled={!!busy} spellCheck={false} autoComplete="off" value={text} placeholder="For example, 3 of 8 (75.0%)" onChange={e => change(e.target.value)}/>
      </label>
      <div className="actions">
        <button disabled={!!busy || !text.trim() || text.length > limit} onClick={() => set(inspect([text], false))}>Check locally</button>
        {!text && !result && <button className="run" disabled={!!busy} onClick={() => { edit(sample); set(inspect([sample], false)); }}>Try an example</button>}
        <button className="run" disabled={!!busy || !(text || result || notes.some(Boolean))} onClick={() => {
          if (confirm("Clear this manuscript, results and all notes?")) { change(""); write(fields.map(() => "")); }
        }}>Clear all</button>
      </div>
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error}</p>}
      {text.length > limit && <p role="alert">Paste up to 500,000 characters at a time.</p>}
      <small>Checks counts, percentages, confidence intervals, p-values, means, model metrics and unusual wording. Checking Excel/CSV Source Data or figures too? <a href="/lab?lens=sheet">Scan spreadsheets locally in Forensic Lab →</a></small>
    </article>
    {result && <section aria-label="Private results">
      <h2 role="status">{result.flags.length ? `${result.flags.length} ${result.flags.length === 1 ? "flag" : "flags"} to review` : result.matches.length ? "No flags in the checks run" : "No flags or matching calculations found"}</h2>
      <p>{result.coverage} {limits}</p>
      {result.context.map(c => <p className="notice" key={c.id}>{c.advice}</p>)}
      <Findings items={result.flags}/>
      {!!result.matches.length && <details>
        <summary>Matching calculations ({result.matches.length})</summary>
        <Findings items={result.matches}/>
      </details>}
    </section>}
    <details className="disclosure-clean">
      <summary>Review notes and manual checks</summary>
      <div className="disclosure-clean-body">
        <p style={{ marginTop: 12 }}>Compare sample sizes across the abstract, tables and participant flow. Check figure labels against the source files and confirm that exclusions and primary outcomes match the protocol.</p>
        {fields.map((f, i) => <label key={f}>{f}<textarea spellCheck={false} autoComplete="off" value={notes[i]} onChange={e => write(notes.map((v, j) => j === i ? e.target.value : v))}/></label>)}
      </div>
    </details>
    <div className="actions">
      <button disabled={!!busy || !(result || notes.some(Boolean))} onClick={download}>Download review</button>
      <small>Includes excerpts and notes. Keep the file private.</small>
    </div>
  </div>;
}
