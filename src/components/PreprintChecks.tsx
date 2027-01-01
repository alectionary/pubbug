import { CircleCheck, CircleAlert, CircleDashed } from "lucide-react";
import { inspectPreprint } from "@/lib/preprint";
import s from "./Preprint.module.css";

export function PreprintChecks({abstract,text,summary=false}:{abstract:string;text:string;summary?:boolean}) {
  const {rows,passed,flags,skipped,status}=inspectPreprint(abstract,text);
  return <section id="checks" className={s.sheet} aria-label="Calculation evidence">
    {summary?<h2>Calculation details</h2>:<h2 className={flags?s.warn:skipped||!passed?undefined:s.ok}>{status}</h2>}
    <p>{passed} passed · {flags} flagged · {skipped} unresolved</p>
    {!summary && rows.length===0 && <p className={s.small}>Example formats checked: <code>3 of 8 (75%)</code>, <code>12/20 = 60%</code>, <code>t(28) = 2.45, p = 0.02</code>, or <code>OR 1.8 (95% CI 1.1–2.9)</code>.</p>}
    {!summary && rows.length>5 && <p><a href="#edit-draft">Jump to editing and publication</a></p>}
    {rows.map(row=>{
      const Icon=row.state==="match"?CircleCheck:row.state==="flag"?CircleAlert:CircleDashed;
      return <details key={row.start+"-"+row.excerpt} className={s.evidence} open={row.state==="flag"}>
        <summary><Icon size={17} className={row.state==="match"?s.ok:s.warn}/> {row.excerpt} <span>{row.state==="match"?"Matched":row.state==="flag"?"Review":"Unresolved"}</span></summary>
        <p>{row.start<abstract.length?"Abstract":"Manuscript"} · {row.message}</p>
        {row.detail && <p>{row.detail}</p>}
      </details>;
    })}
    <p className={s.small}>Checks cover recognized percentages, equations, interval bounds and p-values in the abstract and manuscript text. Repeated results can appear twice. Figures, source files, raw data and conclusions are outside these checks.</p>
  </section>;
}
