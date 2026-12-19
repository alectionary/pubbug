"use client";

import { ArrowRight, Calculator, CheckCircle2, CircleHelp, FileSearch, MessageSquare, Pin, ScanSearch } from "lucide-react";
import { draftEvidence, findingKey, type Session, type StudioScan } from "@/lib/studio";
import type { CalculationReading } from "@/lib/studio-evidence";
import type { Draft } from "@/lib/proof";
import { SourceGrid } from "./SourceGrid";
import { WorkbookCheck } from "./WorkbookCheck";
import styles from "./CalculationChecks.module.css";

export function CalculationComparison({reported, computed, formula}: {
  reported?: string | undefined;
  computed?: string | undefined;
  formula?: string | undefined;
}) {
  if (!reported || !computed) return null;
  return <div className={styles.math}>
    <dl>
      <div><dt>Reported</dt><dd>{reported}</dd></div>
      <div><dt>{computed.startsWith("≤ ") ? "Upper bound" : "Recalculated"}</dt><dd>{computed}</dd></div>
    </dl>
    {formula && <code>{formula}</code>}
  </div>;
}

const outcomes = [
  {id:"flagged", label:"To check", Icon:ScanSearch},
  {id:"inconclusive", label:"Inconclusive", Icon:CircleHelp},
  {id:"consistent", label:"Compatible", Icon:CheckCircle2},
] as const;

function phrase(value: number, singular: string, plural: string) {
  return `${value} ${value === 1 ? singular : plural}`;
}

function optionText(entry: CalculationReading) {
  const row = entry.table?.rows[entry.table.active];
  if (!row) return entry.excerpt.slice(0,100);
  const data = row.cells.filter(Boolean).join(" / ");
  return "Line " + row.line + " · " + (row.above ? "Below " + row.above + " · " : "") + data.slice(0,80);
}

export function CalculationChecks({
  session, scan, sheetIndex, setSheetIndex, readingId, selectReading, locate, pin, edit, ask, read, review, manual,
}: {
  session: Session;
  scan: StudioScan;
  readingId: string | undefined;
  sheetIndex: number;
  setSheetIndex: (n:number) => void;
  selectReading: (id: string) => void;
  locate: (quote: string, position?: number) => void;
  pin: (draft: Draft) => void;
  edit: (draft: Draft) => void;
  ask: (question: string, quote: string) => void;
  read: () => void;
  review: () => void;
  manual: () => void;
}) {
  const {calculations, notices, workbook} = scan;
  if (workbook) return <WorkbookCheck comparison={workbook} locate={locate} index={sheetIndex} setIndex={setSheetIndex}/>;
  const groups = outcomes.map(({id,label,Icon}) => ({id,label,Icon, rows:calculations.filter(row => row.outcome === id)}));
  const nonempty = groups.filter(group => group.rows.length);
  const active = nonempty.find(group => group.rows.some(row => row.id === readingId)) ?? nonempty[0];
  const rows = active?.rows ?? [];
  const index = Math.max(0,rows.findIndex(row => row.id === readingId));
  const count = calculations.length;
  const flags = groups[0]?.rows.length ?? 0;
  const inconclusive = groups[1]?.rows.length ?? 0;
  const headline = !session.text ? "The original text is missing" :
    !count ? "No calculations recognized" :
    count === 1 && flags ? "One calculation needs a closer look" :
    flags ? `${flags} of ${phrase(count,"calculation","calculations")} ${flags === 1 ? "needs" : "need"} a closer look` :
    inconclusive ? `${phrase(inconclusive,"calculation needs","calculations need")} more context` :
    `${phrase(count,"calculation is","calculations are")} compatible with the printed values`;
  const pinned = new Set(session.pinnedDrafts?.map(findingKey));

  return <div className={styles.checks}>
    {notices.map(notice => <details className={styles.notice} key={notice.id} open={notice.kind === "metadata"}>
      <summary>{notice.label}</summary>
      <p>{notice.excerpt}</p>
      <small>{notice.detail}</small>
    </details>)}
    <h3>{headline}</h3>
    {!count ? <>
      <p>{session.text
        ? "Try “3 of 8 (75.0%)” or a table with Count, Total and Percent columns. Studio also checks common p-values, means and equations. It can miss tables stored as images."
        : "This report has no source text. Open the original paper in a new audit to verify the quotes and calculations."}</p>
      {session.text && <div className={styles.actions}>
        <button type="button" className="run" onClick={read}><FileSearch size={15}/> Read the paper</button>
        <button type="button" className="run" onClick={manual}><Calculator size={15}/> Check a number</button>
      </div>}
    </> : <>
      <p>{flags ? "Check the assumptions and footnotes before drawing conclusions." : "These checks cover only recognizable calculations in the loaded text."}</p>
      <div className={styles.outcomes} role="group" aria-label="Filter calculations">
        {nonempty.map(({id,label,rows:groupRows,Icon}) => <button key={id} type="button"
          aria-pressed={id === active?.id} data-outcome={id}
          onClick={() => {if (groupRows[0]) selectReading(groupRows[0].id);}}>
          <Icon size={15}/>{label} <b>{groupRows.length}</b>
        </button>)}
      </div>
      {rows.length > 1 && <div className={styles.stepper}>
        <button type="button" className="run" aria-label="Previous calculation" disabled={!index}
          onClick={() => selectReading(rows[index-1]?.id ?? "")}><ArrowRight size={16}/></button>
        <select aria-label="Calculation to inspect" value={readingId} onChange={event => selectReading(event.target.value)}>
          {rows.map((entry,i) => <option key={entry.id} value={entry.id}>{i+1} of {rows.length} · {optionText(entry)}</option>)}
        </select>
        <button type="button" className="run" aria-label="Next calculation" disabled={index === rows.length-1}
          onClick={() => selectReading(rows[index+1]?.id ?? "")}><ArrowRight size={16}/></button>
      </div>}
      {rows.slice(index,index+1).map(row => {
        const {draft, excerpt, position} = row;
        const key = draft ? findingKey(draft) : "";
        const evidence = draft ? draftEvidence(session.text,draft) : undefined;
        const problem = evidence?.problem;
        const groupQuote = evidence?.groupQuote;
        const saved = pinned.has(key);
        const decision = session.decisions?.[key];
        return <article key={row.id} className={styles.reading} data-outcome={row.outcome}>
          <div className={styles.label}>
            <strong>{row.label}</strong>
            {saved && <span>{decision === "explained" ? "Explained" : decision === "retain" ? "Retained" : "Pinned"}</span>}
          </div>
          {row.table ? <SourceGrid table={row.table} compact/> : <blockquote aria-live="polite">{excerpt}</blockquote>}
          {groupQuote && <button className={styles.groupQuote} type="button" onClick={()=>locate(groupQuote)}>
            <FileSearch size={16}/> <span>Group size</span> <strong>{groupQuote}</strong>
          </button>}
          <CalculationComparison {...row}/>
          <p>{groupQuote ? "Check that the reported group supplied the responses. This assumes one unweighted response per person." : row.detail}</p>
          {problem && <p className={styles.error}>{problem}</p>}
          <div className={styles.actions}>
            <button type="button" className="run" onClick={() => locate(excerpt, position)}>
              <FileSearch size={15}/> Locate
            </button>
            {draft && !problem && (saved
              ? <button type="button" onClick={review}>View in Findings <ArrowRight size={15}/></button>
              : <button type="button" onClick={() => pin(draft)}><Pin size={14}/> Pin to Findings</button>)}
            {draft && <button type="button" className={styles.minor} onClick={() => edit(draft)}>
              <Calculator size={15}/> Recalculate
            </button>}
            <button type="button" className={styles.minor} onClick={() =>
              ask(`Check the ${row.label.toLowerCase()} in this passage. Identify the inputs and assumptions, recalculate it, and explain what the source leaves uncertain.`,excerpt)
            }><MessageSquare size={14}/> Ask about this passage</button>
          </div>
        </article>;
      })}
    </>}
  </div>;
}
