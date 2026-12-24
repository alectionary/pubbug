import { Check, CircleCheck, CircleDashed } from "lucide-react";
import { original, outstanding, screened, tasks, type CheckedPaper } from "@/lib/paper-checks";
import s from "./SavedPaperChecks.module.css";

export function SavedPaperChecks({ row, expanded = false }: { row: CheckedPaper; expanded?: boolean }) {
  const count = row.matches.length;
  const screens = screened(row);
  const first = expanded ? count : 3;
  const list = row.matches.map(match => (
    <li key={match.quote}>
      <Check size={17} strokeWidth={2.5} aria-hidden="true"/>
      <span><small>{match.label}</small>{match.quote}</span>
      <span>{match.reason}</span>
    </li>
  ));
  const coverage = screens.length > 0 && <details className={s.coverage} open={expanded || undefined}>
    <summary>{row.tables ? "Text and " + row.tables + (row.tables === 1 ? " table" : " tables") : "Text only"} · {screens.length} {screens.length === 1 ? "screen" : "screens"} ran</summary>
    <p>{row.source === "panel" ? "Cross-journal sample" : "Bunsen literature scan"} · {row.date}</p>
    <p>{screens.join(" · ")}</p>
    <p>These rules raised no flag. A rule can run without finding any numbers to test.</p>
  </details>;

  return <div className={s.results}>
    <div>
      {count > 0 ? <div className={s.pass} data-passed={count}>
        <strong><CircleCheck size={19} aria-hidden="true"/>{count === 1 ? "1 check passed" : count + " checks passed"} in the abstract</strong>
        <ul>{list.slice(0, first)}</ul>
        {count > first && <details>
          <summary>Show {count - first} more {count - first === 1 ? "check" : "checks"}</summary>
          <ul>{list.slice(first)}</ul>
        </details>}
      </div> : <strong className={s.neutral}>No flags in the recorded screens</strong>}
      {coverage}
      {row.source === "sample" && <a className={s.source} href="/reports/percentages">From our sample of 100 percentages</a>}
    </div>
    <div className={s.next}>
      <strong><CircleDashed size={17} aria-hidden="true"/>Outstanding checks</strong>
      <ul>{outstanding(row).map(key => <li key={key}>{key === "notice"
        ? <a href={original(row)} className={s.notice}>{tasks[key]}</a> : tasks[key]}</li>)}</ul>
    </div>
  </div>;
}
