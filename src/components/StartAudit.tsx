"use client";
import { useState } from "react";
import { ArrowRight, FileText } from "lucide-react";
import { normalizeIdentifier } from "@/lib/proof";
import { checkNumbers } from "@/lib/forensics/numbers";
import { Replay } from "./Replay";
import { AuditLibrary } from "./AuditLibrary";

export function StartAudit() {
  const [agent, selectAgent] = useState("local");
  const studio = "/studio?agent=" + agent;
  const [mode, choose] = useState("Paper ID");
  const [id, edit] = useState("");
  const [text, paste] = useState("");
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const [results, show] = useState<ReturnType<typeof checkNumbers>>();
  function openPaper() {
    const raw = id.trim();
    const key = normalizeIdentifier(raw);
    if (!/^(10\.\d{4,9}\/\S+|(?:PMID:)?\d{5,9}|\d{4}\.\d{4,5}(?:v\d+)?)$/i.test(key)) {
      warn("Enter a DOI, PubMed ID or arXiv ID. To check a passage, choose Paste text.");
      return;
    }
    location.assign(studio + "&q=" + encodeURIComponent(raw) + "#load");
  }
  function transfer(key: string, value: string) {
    try {
      sessionStorage.setItem("pubbug-" + key, value);
      location.assign(studio + "#" + key);
    } catch {
      warn("This browser could not transfer the text. Open Studio and add the source there.");
      wait(false);
    }
  }
  async function openPDF(file: File) {
    wait(true);
    warn("");
    try {
      const { extract } = await import("@/lib/studio");
      transfer("pdf", JSON.stringify(await extract(file)));
    } catch (e) {
      warn(e instanceof Error ? e.message : "Could not read the PDF. Try pasting the text.");
      wait(false);
    }
  }
  return <section className="intro audit-entry">
    <div className="opening">
      <div>
        <h1>Audit a scientific <span>paper</span></h1>
        <p>Check statistics, counts, references and errata right in your browser, or invite Codex, Claude, Gemini or T3 Code to review with you.</p>
        <label className="agent-choice">Review with
          <select value={agent} disabled={busy} onChange={e => selectAgent(e.target.value)}>
            <option value="local">Browser checks only (no install)</option>
            <option value="codex">Codex</option>
            <option value="claude">Claude Code</option>
          </select>
        </label>
        <div className="source-switch" role="group" aria-label="Choose a source">
          {["Paper ID", "PDF", "Paste text"].map(label =>
            <button type="button" key={label} disabled={busy} aria-pressed={mode === label}
              onClick={() => {choose(label); warn("");}}>{label}</button>)}
        </div>
        {mode === "Paper ID" ? <form onSubmit={e => {e.preventDefault(); openPaper();}}>
          <label htmlFor="paper-id">DOI, PubMed ID or arXiv ID</label>
          <div className="search">
            <input id="paper-id" required placeholder="10.1055/a-2870-7457" value={id} onChange={e => {edit(e.target.value); warn("");}} />
            <button>Load paper <ArrowRight size={16}/></button>
          </div>
          <small>PubBug uses the ID to look up available text.</small>
        </form> : mode === "PDF" ? <div>
          <label className="studio-drop">
            <FileText size={22}/><span>Choose a PDF up to 30 MB</span>
            <input type="file" accept=".pdf,application/pdf" disabled={busy} onChange={e => {
              const file = e.target.files?.[0];
              if (file) void openPDF(file);
              e.target.value = "";
            }}/>
          </label>
          <small role="status">{busy ? "Reading PDF…" : "Text stays in this browser. Check images and scanned pages separately."}</small>
        </div> : <div>
          <label>Paste a result or table
            <textarea rows={3} value={text} placeholder="3 of 8 (75.0%)" onChange={e => {paste(e.target.value); show(undefined); warn("");}}/>
          </label>
          <div className="actions">
            <button disabled={!text.trim()} onClick={() => transfer("passage", text)}>Load text <ArrowRight size={16}/></button>
            <button className="run" disabled={!text.trim()} onClick={() => show(checkNumbers(text))}>Check text</button>
            <button className="run" onClick={() => {paste("3 of 8 (75.0%)"); show(checkNumbers("3 of 8 (75.0%)"));}}>Try an example</button>
          </div>
          <small>Checks counts and arithmetic in this browser.</small>
          {results && <section aria-label="Local arithmetic" className="quick-check">
            <strong role="status">{results.length ? `${results.filter(c => c.mismatch).length} of ${results.length} calculations need review` : "No supported calculation found. Studio can also check test statistics and means."}</strong>
            {results.slice(0,5).map(({excerpt, proof, assumption}, i) => <div key={i}>
              <b>{excerpt}</b><Replay proof={proof} defaultOpen/><small>{assumption}</small>
            </div>)}
            {results.length > 5 && <small>Showing the first five.</small>}
            <button className="run" onClick={() => transfer("excerpt",text)}>Continue in Studio →</button>
          </section>}
        </div>}
        {error && <p role="alert">{error} <a href="/studio">Open Studio</a></p>}
        <p className="entry-note">{agent === "local" ? "Runs instant statistical and retraction checks in your browser with no AI account required. You can connect an agent later in Studio." : <>Connect your {agent === "codex" ? "Codex" : "Claude Code"} account with <a href={studio + "#setup"}>PubBug Companion</a> on your computer. You decide when to send the text.</>} Nothing is published automatically.</p>
        <div className="entry-doors">
          <a href="/lab">Inspect figures, spectra, spreadsheets or code in Forensic Lab →</a>
          <a href="/agents">Connect Claude Code, Codex, Gemini or T3 Code via MCP →</a>
        </div>
      </div>
      <AuditLibrary studio={studio}/>
    </div>
  </section>;
}
