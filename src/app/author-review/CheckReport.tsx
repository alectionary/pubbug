import { useState } from "react";
import { CircleCheck, CircleHelp, FilePenLine, TriangleAlert, Upload } from "lucide-react";
import type { Source } from "@/lib/author-review";
import type { LocalSourceFinding } from "./connection";
import { changes, concerns, coverageNotes, percentageEdit, type Checks } from "./results";
import { rows } from "./rows";
import s from "./checkReport.module.css";

function Passage({ item, files, edit, suggest }: {
  suggest: boolean;
  item: LocalSourceFinding;
  files: Source[];
  edit: ((quote: string, replacement?: string) => void) | undefined;
}) {
  const text = files[item.fileIndex]?.text ?? "";
  const start = item.quote ? text.indexOf(item.quote) : -1;
  const end = start + item.quote.length;
  const unique = start >= 0 && text.indexOf(item.quote, end) < 0;
  const before = text.slice(Math.max(0, start - 84), start).split("\n").at(-1) ?? "";
  const after = text.slice(end, end + 84).split("\n")[0] ?? "";
  const correction = edit && suggest ? percentageEdit(text, item) : undefined;
  return <>
    <div className={s.pair}>
      <div>
        <small>{item.where}{start >= 0 && !unique && " · Repeated passage"}</small>
        <blockquote>
          {unique && (before.length === 84 ? "…" + before : before)}
          <mark>{item.quote}</mark>
          {unique && (after.length === 84 ? after + "…" : after)}
        </blockquote>
      </div>
      <div>
        <small>PubBug check</small>
        <strong>{item.reason}</strong>
        <p>{item.advice}</p>
      </div>
    </div>
    {edit && correction && <div className={s.suggestion}>
      <div><small>If the counts are correct and unweighted</small><strong>{correction}</strong></div>
      <button onClick={() => edit(item.quote, correction)}>Try in a new draft</button>
    </div>}
    {edit && item.fileIndex === 0 && unique && <button className={s.edit} onClick={() => edit(item.quote)}>
      <FilePenLine size={15}/> Edit this passage in a new draft
    </button>}
  </>;
}

export default function CheckReport({ checks, files, previous, draft, edit, upload }: {
  checks: Checks;
  files: Source[];
  previous: LocalSourceFinding[] | undefined;
  draft: number;
  edit: ((quote: string, replacement?: string) => void) | undefined;
  upload: () => void;
}) {
  const review = concerns(checks, files);
  const diff = previous && changes(previous, review);
  const groups = [
    { title: "To review", icon: TriangleAlert, items: review, tone: "review" },
    { title: "Passed", icon: CircleCheck, items: checks.matches, tone: "pass" },
    { title: "Inconclusive", icon: CircleHelp, items: checks.unresolved, tone: "limited" },
  ];
  const [picked, pick] = useState(groups.findIndex(group => group.items.length));
  const group = groups[picked];
  const [limit, setLimit] = useState(10);
  return <section aria-label="Manuscript checks" className={s.panel}>
    <div className={s.heading}>
      <h2>On-device checks</h2>
      {edit && <div>
        <button className={s.edit} onClick={() => edit("")}><FilePenLine size={16}/> Edit text</button>
        <button onClick={upload}><Upload size={16}/> Check revised file</button>
      </div>}
    </div>
    {diff && <div className={s.diff}>
      <strong>Compared with draft {draft - 1}</strong>
      <span>{diff.fresh} new · {diff.repeated} repeated · {diff.missing} no longer flagged</span>
      {!!diff.missing && <details>
        <summary>Review earlier flags</summary>
        <p>Wording, extraction or file order may have changed. A missing flag alone cannot confirm a fix.</p>
        {rows(diff.absent, f => f.label).map(({key, value}) => <p key={key}><b>{value.where} · {value.label}</b><br/>{value.quote} — {value.reason}</p>)}
      </details>}
    </div>}
    <div className={s.groups} role="group" aria-label="Show checks">
      {groups.map(({title, icon: Icon, items, tone}, n) =>
        <button key={title} data-tone={tone} aria-pressed={picked === n} disabled={!items.length}
          onClick={() => {pick(n); setLimit(10);}}>
          <span><Icon size={20}/>{items.length}</span>{title}
        </button>)}
    </div>
    <details className={s.scope}>
      <summary>{checks.missingPages || checks.specialist.skippedTables.length || checks.scripts.skipped ? "Some material could not be checked" : "What these checks cover"} · {files.length === 1 ? files[0]?.name : files.length + " files"}</summary>
      {rows(coverageNotes(checks, files), line => line).map(({value, key}) => <p key={key}>{value}</p>)}
    </details>
    {group && <div key={picked} className={s.list} data-tone={group.tone}>
      <small>{picked === 0 ? "Check these passages against your original data before editing." : picked === 1 ? "These calculations agree under the stated assumptions. Other results may be unchecked." : "These calculations need more context. Other unsupported formats may go undetected."}</small>
      {rows(group.items.slice(0, limit), f => f.label).map(({key, value}, n) =>
        <details key={key} open={n === 0}>
          <summary>{value.label}{picked === 0 && diff && <em>{diff.added[n] ? "New" : "Repeated"}</em>}<span>{value.quote}</span></summary>
          <Passage item={value} files={files} edit={edit} suggest={picked === 0}/>
        </details>)}
      {group.items.length > limit && <button className={s.edit} onClick={() => setLimit(limit + 20)}>Show more ({group.items.length - limit} remaining)</button>}
    </div>}
  </section>;
}
