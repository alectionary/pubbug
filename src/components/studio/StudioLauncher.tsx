"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, ClipboardPaste, FileUp, FileSpreadsheet, BookOpen, LockKeyhole, Search, Upload } from "lucide-react";
import { SAMPLE_PAPERS, type WorkflowMode } from "@/lib/studio";
import { calculate, type Proof } from "@/lib/proof";
import { calculationLabels } from "@/lib/studio-evidence";
import styles from "./StudioLauncher.module.css";

const demo: Proof = {method:"percent", operator:"=", inputs:[3,8], reported:"75.0"};
const labels = calculationLabels(demo, calculate(demo));
const example = `${demo.inputs[0]} of ${demo.inputs[1]} (${labels.reported})`;
export const examplePaper = {
  title: "Follow-up rates in two groups",
  text: `Table 1. Follow-up at six months\nIn group A, ${example} completed follow-up. In group B, 6 of 8 (75.0%) completed follow-up.\n\nMethods\nEach person belonged to one group. Follow-up was recorded once per person, with no weighting or exclusions.`,
  coverage: "Practice example · Synthetic data",
  practice: true,
  existing: [],
  doi: "",
};

const workflows: Record<WorkflowMode,string> = {
  audit: "Published paper",
  presubmit: "My manuscript",
  "peer-review": "Peer review",
};

export function WorkflowSelect({value, onChange, disabled}: {
  value: WorkflowMode;
  onChange: (mode: WorkflowMode) => void;
  disabled: boolean;
}) {
  return <label className={styles.workflow}>
    <span>Audit type</span>
    <select value={value} onChange={event => onChange(event.target.value as WorkflowMode)} disabled={disabled}>
      {Object.entries(workflows).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
    </select>
  </label>;
}

export function StudioLauncher({
  workflow, onWorkflow, paste, onPaste, identifier, onIdentifier,
  title, onTitle, text, onText, busy, onFind, onOpen, onFiles,
  onImport, onExample, onWorkbook, error, assigned, cancelLookup,
}: {
  workflow: WorkflowMode;
  onWorkflow: (mode: WorkflowMode) => void;
  paste: boolean;
  onPaste: (value: boolean) => void;
  identifier: string;
  onIdentifier: (value: string) => void;
  title: string;
  onTitle: (value: string) => void;
  text: string;
  onText: (value: string) => void;
  busy: boolean;
  cancelLookup: (()=>void) | undefined;
  onFind: (id: string) => void;
  onOpen: () => void;
  onFiles: (files: FileList) => void;
  onImport: () => void;
  onExample: () => void;
  onWorkbook: () => void;
  error: string;
  assigned: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const el = feedback.current;
    if (!el || (!error && !busy)) return;
    const rect = el.getBoundingClientRect();
    if (rect.top < 65 || rect.bottom > window.innerHeight) el.scrollIntoView({block:"center"});
  },[error,busy]);
  return (
    <div className={styles.launcher}>
      <div className={styles.intro}>
        <h2>Start a paper audit</h2>
        <p>Recalculate results, read them in context and save the evidence.</p>
      </div>
      <div className={styles.columns}>
        <div className={styles.source}>
          <div className={styles.sourceHeader}>
            <WorkflowSelect value={workflow} onChange={onWorkflow} disabled={busy || assigned} />
          </div>
          <div className={styles.switch} role="group" aria-label="Paper source">
            <button type="button" aria-pressed={!paste} disabled={busy} onClick={() => onPaste(false)}>
              <Search size={16}/> Find a paper
            </button>
            <button type="button" aria-pressed={paste} disabled={busy} onClick={() => onPaste(true)}>
              <ClipboardPaste size={16}/> Paste text / table
            </button>
          </div>
          {paste ? (
            <form className={`studio-paste-box ${styles.paste}`} onSubmit={event => {event.preventDefault();onOpen();}}>
              <label>Paper or table text
                <textarea rows={4} disabled={busy} value={text} onChange={event => onText(event.target.value)}
                  placeholder="Paste a result or a table with column headers, such as Count, Total and Percent." />
              </label>
              <label>Title (optional)
                <input value={title} disabled={busy} onChange={event => onTitle(event.target.value)} placeholder="e.g. Follow-up, Table 1" />
              </label>
              {text.trim().length > 150000 && <small role="status">Only the first 150,000 characters will be checked.</small>}
              <button className={styles.primary} disabled={!text.trim() || busy}>Open in Studio <ArrowRight size={16}/></button>
            </form>
          ) : (
            <form className={styles.lookup} onSubmit={event => {event.preventDefault();onFind(identifier);}}>
              <label htmlFor="studio-paper-id">DOI, PMID or arXiv ID</label>
              <div>
                <input id="studio-paper-id" value={identifier} disabled={busy} onChange={event => onIdentifier(event.target.value)}
                  autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-describedby="studio-id-note"
                  placeholder="e.g. 10.1055/a-2870-7457"/>
                <button className={styles.primary} disabled={busy || !identifier.trim()}>Load paper <ArrowRight size={16}/></button>
              </div>
              <small id="studio-id-note">PubBug looks up this ID. Some papers only have an abstract.</small>
            </form>
          )}
          <div ref={feedback}>
            {error && <p className={styles.error} role="alert">{error}</p>}
            {busy && <div className={styles.loading}>
              <span role="status">{cancelLookup ? "Looking for the paper and available full text…" : "Reading your files locally…"}</span>
              {cancelLookup && <button type="button" className="chip-btn" onClick={cancelLookup}>Cancel lookup</button>}
            </div>}
          </div>
          <div className={styles.or} aria-hidden="true">or</div>
          <label
            className={styles.drop}
            data-dragging={dragging}
          >
            <FileUp size={24} strokeWidth={1.6} />
            <span><strong>Choose files</strong> or drop them here</span>
            <small>PDF, text or LaTeX with optional data, figures, code and references</small>
            <input type="file" multiple disabled={busy}
              onDragOver={event => {event.preventDefault(); setDragging(true);}}
              onDragLeave={() => setDragging(false)}
              onDrop={event => {
                event.preventDefault();
                setDragging(false);
                if (!busy && event.dataTransfer.files.length) onFiles(event.dataTransfer.files);
              }}
              accept=".pdf,application/pdf,.tex,.md,.txt,.xlsx,.csv,.tsv,.png,.jpg,.jpeg,.webp,.py,.ipynb,.bib,.ris"
              onChange={event => {
                if (event.target.files?.length) onFiles(event.target.files);
                event.target.value = "";
              }}/>
          </label>
          <p className={styles.local}><LockKeyhole size={15}/>
            <span>Files and pasted text stay in this browser. Running an AI review sends text to your chosen provider.{workflow === "peer-review" && " Check the journal’s confidentiality policy first."}</span>
          </p>
        </div>
        <div className={styles.practice}>
          <div className={styles.practiceInner}>
            <div className={styles.eyebrow}>Practice example</div>
            <h3>Does this percentage add up?</h3>
            <blockquote>“In group A, <mark>{example}</mark> completed follow-up.”</blockquote>
            <div className={styles.measure}>
              <span>Reported</span>
              <div aria-hidden="true">{Array.from({length:8},(_,index) => <i key={index} data-filled={index < 6}/>)}</div>
              <strong>{labels.reported}</strong>
            </div>
            <div className={styles.measure}>
              <span>From counts</span>
              <div aria-hidden="true">{Array.from({length:8},(_,index) => <i key={index} data-filled={index < 3}/>)}</div>
              <strong>{labels.computed}</strong>
            </div>
            <p>{labels.formula} = {labels.computed}. Check whether the paper used weights or a different group.</p>
            <button className={styles.try} disabled={busy} type="button" onClick={onExample}>Try this example <ArrowRight size={16}/></button>
          </div>
          <div className={styles.samples}>
            <h3>Explore published work</h3>
            {SAMPLE_PAPERS.map(sample => (
              <button key={sample.id} type="button" disabled={busy} onClick={() => sample.doi ? onFind(sample.doi) : onWorkbook()}>
                {sample.doi ? <BookOpen size={16}/> : <FileSpreadsheet size={16}/>}
                <span>{sample.label}<small>{sample.subtitle}</small></span><ArrowUpRight size={15}/>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className={styles.more}>
        <button type="button" disabled={busy} onClick={onImport}><Upload size={15}/> Import session JSON</button>
        <a href="/checks">Choose an open question <ArrowRight size={15}/></a>
      </div>
    </div>
  );
}
