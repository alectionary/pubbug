"use client";
import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import type { PatientQuestion } from "@/lib/domain/first-check";
import { count } from "@/lib/participation";
import { Invite } from "./Invite";
import { Review } from "./Review";
import s from "./FirstCheck.module.css";

const prompt = "Can 99.7% of 52 patients be a whole number of people?";
const choices = ["51 patients", "52 patients", "Neither"] as const;

export function FirstCheck({item}:{item:PatientQuestion}) {
  const [answer, setAnswer] = useState<string>();
  useEffect(()=>{count("try_view");},[]);
  return <section className={s.example} aria-label="Try a paper check">
    <div className={s.kicker}>Check a published result</div>
    <h1>How many patients is <span>99.7% of 52?</span></h1>
    <p>A study reports that 99.7% of 52 patients felt little or no discomfort during an endoscopy. If each person counts once and equally, which count fits?</p>
    <div className={s.options} role="group" aria-label="Choose a count">
      {choices.map(label=><button type="button" key={label} aria-pressed={answer===label} onClick={()=>{
        setAnswer(label);
        count("try_answer");
      }}>{label}</button>)}
    </div>
    <div aria-live="polite" aria-atomic="true">
      {answer && <div className={s.result}>
        <strong>{answer==="Neither" ? "Exactly. Neither count fits." : answer==="51 patients" ? "51 gives 98.1%, one patient short of 100%." : "52 gives exactly 100%."}</strong>
        <div className={s.comparison}>
          {[51,52].map(n=><div key={n}>
            <div className={s.dots} aria-hidden="true">{Array.from({length:52},(_,i)=><i key={i} data-empty={i>=n}/>)}</div>
            <div>{n} of 52 <b>{(100*n/52).toFixed(1)}%</b></div>
          </div>)}
        </div>
        <p>No whole count falls between them. A different group size or a weighted estimate could explain the percentage.</p>
      </div>}
    </div>
    {answer && <div className={s.contribute}>
      <h2>What did the researchers count?</h2>
      <p>Look for comfort scores 0–1 in the results. Do the methods describe a different group or give some responses more weight?</p>
      <a className="cta" onClick={()=>count("try_source")} href={item.source} rel="noreferrer" target="_blank">Open the study <ArrowUpRight size={16}/></a>
      <p className={s.note}>Your answer stays here. To add evidence, write what you checked and where you found it. Publishing requires an account and can be anonymous.</p>
      <Review firstCheck id="PB-003" target={item.target} source={item.source} location={item.location} question={item.question} published={[]} scope={{caseId:item.caseId,claimRevisionHash:item.hash}}/>
      <div className={s.share}><Invite question={prompt} url="https://pubbug.org/try" label="Share the question"/><a href="/journal-club#five-minutes">Try it with a group</a></div>
    </div>}
    <a className={s.credit} href={item.path}>{item.disputed ? "Disputed · " : ""}Endoscopy International Open · 2026 · Read the finding →</a>
  </section>;
}
