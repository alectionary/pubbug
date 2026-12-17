"use client";
import { useState } from "react";
import { ArrowRight, FileText } from "lucide-react";
import { normalizeIdentifier } from "@/lib/proof";
import { PROVIDER_NAMES, type Provider } from "@/lib/studio";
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
        <p className="hero-kicker">Open bug tracker for science · Private browser checker</p>
        <h1>Catch bugs in research papers.</h1>
        <p>Check a paper's math, source spreadsheets, figures, or code right in your browser, before you submit, during peer review, or before you cite it.</p>
        <p className="author-link">Submitting a paper? <a href="/notebook">Check your manuscript privately with AI →</a> Bring your own AI key or use zero-retention credits.</p>
        <div className="entry-controls">
          <div className="source-switch" role="group" aria-label="Choose a source">
            {["Paper ID", "PDF", "Paste text"].map(label =>
              <button type="button" key={label} disabled={busy} aria-pressed={mode === label}
                onClick={() => {choose(label); warn("");}}>{label}</button>)}
          </div>
          <label className="agent-choice">Review with
            <select value={agent} disabled={busy} onChange={e => selectAgent(e.target.value)}>
              <option value="local">Browser only</option>
              <option value="codex">Codex</option>
              <option value="claude">Claude Code</option>
              <option value="gemini">Gemini CLI</option>
              <option value="opencode">OpenCode</option>
              <option value="agy">Antigravity</option>
              <option value="openai">OpenAI API key</option>
              <option value="anthropic">Anthropic API key</option>
              <option value="gemini-api">Gemini API key</option>
              <option value="openrouter">OpenRouter API key</option>
            </select>
          </label>
        </div>
        {mode === "Paper ID" ? <form onSubmit={e => {e.preventDefault(); openPaper();}}>
          <label htmlFor="paper-id">DOI, PubMed ID or arXiv ID</label>
          <div className="search">
            <input id="paper-id" required placeholder="10.1055/a-2870-7457" value={id} onChange={e => {edit(e.target.value); warn("");}} />
            <button>Load paper <ArrowRight size={15}/></button>
          </div>
          <div className="hero-samples">
            <span>Try a real bug:</span>
            <button type="button" className="sample-link" onClick={() => {edit("10.1055/a-2870-7457"); warn("");}}>99.7% of 52 patients</button>
            <button type="button" className="sample-link" onClick={() => {edit("10.1016/j.chemosphere.2024.143319"); warn("");}}>10x black plastic error</button>
            <button type="button" className="sample-link" onClick={() => {edit("10.1038/s41467-024-52161-4"); warn("");}}>Nature Comms spectra</button>
          </div>
        </form> : mode === "PDF" ? <div>
          <label className="studio-drop">
            <span style={{display: "inline-flex", alignItems: "center", gap: 8}}>
              <FileText size={18}/>
              <span>{busy ? "Reading PDF…" : "Choose a PDF up to 30 MB"}</span>
            </span>
            <span className="run">Select PDF</span>
            <input type="file" accept=".pdf,application/pdf" disabled={busy} onChange={e => {
              const file = e.target.files?.[0];
              if (file) void openPDF(file);
              e.target.value = "";
            }}/>
          </label>
          <small role="status">{busy ? "Reading PDF…" : "Runs locally in this browser. Inspect figures and scanned pages in Forensic Lab."}</small>
        </div> : <div>
          <label>Paste a result or table
            <textarea rows={3} value={text} placeholder="3 of 8 (75.0%)" onChange={e => {paste(e.target.value); show(undefined); warn("");}}/>
          </label>
          <div className="actions">
            <button disabled={!text.trim()} onClick={() => transfer("passage", text)}>Load text <ArrowRight size={15}/></button>
            <button className="run" disabled={!text.trim()} onClick={() => show(checkNumbers(text))}>Check text</button>
            <button className="run" onClick={() => {paste("3 of 8 (75.0%)"); show(checkNumbers("3 of 8 (75.0%)"));}}>Try example</button>
          </div>
          {results && <section aria-label="Local arithmetic" className="quick-check">
            <strong role="status">{results.length ? `${results.filter(c => c.mismatch).length} of ${results.length} calculations need review` : "No supported calculation found. Studio can also check test statistics and means."}</strong>
            {results.slice(0,5).map(({excerpt, proof, assumption}) => <div key={`${excerpt}|${proof.method}|${proof.inputs.join(",")}|${proof.reported}|${assumption}`}>
              <b>{excerpt}</b><Replay proof={proof} defaultOpen/><small>{assumption}</small>
            </div>)}
            {results.length > 5 && <small>Showing the first five.</small>}
            <button className="run" onClick={() => transfer("excerpt",text)}>Continue in Studio →</button>
          </section>}
        </div>}
        {error && <p role="alert">{error} <a href="/studio">Open Studio</a></p>}
        <p className="entry-note">
          {agent === "local" ? (
            "Deterministic math and retraction checks run locally. Nothing is published automatically."
          ) : ["openai", "anthropic", "gemini-api", "openrouter", "custom"].includes(agent) ? (
            <>
              Uses your {PROVIDER_NAMES[agent as Provider]} key directly from your browser via{" "}
              <a href={studio + "#api-key"}>Audit Studio</a>. Nothing runs or publishes automatically.
            </>
          ) : (
            <>
              Uses your {PROVIDER_NAMES[agent as Provider]} account via{" "}
              <a href={studio + "#setup"}>PubBug Companion</a>. Nothing runs or publishes automatically.
            </>
          )}
        </p>
        <div className="entry-doors">
          <a href="/lab">Inspect figures &amp; spreadsheets →</a>
          <a href="#findings">Browse open bugs ↓</a>
          <a href="/companion">Desktop app (Mac / Win) ↓</a>
          <a href="/agents">Connect AI agents (MCP) →</a>
        </div>
      </div>
      <AuditLibrary studio={studio}/>
    </div>
  </section>;
}
