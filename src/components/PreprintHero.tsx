"use client";
import { useState } from "react";
import { CircleCheck, CircleAlert, CircleDashed } from "lucide-react";
import examples from "@/lib/preprint-example.json";
import { validation } from "@/lib/preprint-validation";
import type { Paper } from "@/lib/preprint";
import s from "./Preprint.module.css";

const runs=examples.map(item=>validation(item as Paper));
export function PreprintHero() {
  const [selected,setSelected]=useState(examples.length-1);
  const paper=examples[selected];
  const run=runs[selected];
  if (!paper || !run) return <a href="/publish">Start a preprint</a>;
  const applicable=run.steps.length-run.excluded;
  const Status=run.green?CircleCheck:run.questions?CircleAlert:CircleDashed;
  return <section className={s.hero}>
    <div>
      <h1>Publish a preprint with open checks</h1>
      <p>Check your numbers privately. Publish with a record of every revision. A green checkmark requires reproducible counts, source checks and two independent AI reviews.</p>
      <div className={s.actions}><a className={s.primary} href="/publish">Start a preprint</a><a href="/preprints">Browse preprints</a></div>
    </div>
    <div className={s.sheet}>
      <div className={s.top}><span className={s.kicker}>Fictional study · Real reviews</span>
        <div className={s.switcher}>{examples.map(item=><button key={item.version} aria-pressed={paper.version===item.version} onClick={()=>setSelected(item.version-1)}>v{item.version}</button>)}</div>
      </div>
      <h2>{paper.manuscript.title}</h2>
      <div aria-live="polite">
        <strong className={run.green?s.ok:s.warn}><Status size={18} aria-hidden="true"/> {run.status} · {run.passed} of {applicable}</strong>
        <p className={s.small}>{paper.manuscript.changes||"The count adds up, but the authors make a causal claim from a descriptive example."}</p>
        {run.steps.filter(step=>["Calculations","Alternative explanations","Strength of conclusions"].includes(step.name)).map(step=>
          <div className={s.line} key={step.name}>{step.name}<span className={step.status==="pass"?s.ok:s.warn}>{step.status==="pass"?"Passed":step.status==="question"?"Review":"Incomplete"}</span></div>)}
      </div>
      <a href={"/preprints/walkthrough?v="+paper.version+"#validation"}>Inspect all {applicable} checks</a>
    </div>
  </section>;
}
