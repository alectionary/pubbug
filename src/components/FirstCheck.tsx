"use client";
import { useId, useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import type { PatientQuestion } from "@/lib/domain/first-check";
import { count } from "@/lib/participation";
import { ProofFilm } from "./ProofFilm";
import { Invite } from "./Invite";
import { Review } from "./Review";
import s from "./FirstCheck.module.css";

const prompt = "Can 99.7% of 52 patients be a whole number of people?";
const choices = ["51 patients", "52 patients", "Neither"] as const;

export function FirstCheck({item}:{item:PatientQuestion}) {
  const person = useId();
  const [answer, setAnswer] = useState<string>();
  const oneLess = answer === "51 patients";
  useEffect(()=>{count("try_view");},[]);
  return <section className={s.example} aria-label="Try a paper check">
    <div className={s.feature}>
      <div>
        <div className={s.kicker}>Check a published result</div>
        <h1>How many patients is <span>99.7% of 52?</span></h1>
        <p>Researchers reported that 99.7% of 52 patients felt little or no discomfort during an endoscopy. Which count fits if each answer has the same weight?</p>
      </div>
      <svg viewBox="0 0 338 184" className={s.people} role="img" aria-label={oneLess ? "51 of 52 patients filled in" : "52 patients in four rows of 13"}>
        <defs>
          <g id={person}>
            <circle cy="-11" r="4.3"/>
            <path d="M-9 4V-1Q-9-6 -4-6H4Q9-6 9-1V4a1.5 1.5 0 0 1-3 0V0H5.4V14a2.35 2.35 0 0 1-4.7 0V6H-.7V14a2.35 2.35 0 0 1-4.7 0V0H-6V4a1.5 1.5 0 0 1-3 0Z"/>
          </g>
        </defs>
        {Array.from({length:52},(_,i)=><use key={i} href={`#${person}`} x={21+i%13*24} y={26+Math.floor(i/13)*43} fill={i===51 && oneLess ? "none" : "currentColor"} stroke={i===51 && oneLess ? "currentColor" : "none"}/>)}
        <path d="M316 136C286 119 269 172 301 178C327 184 337 126 302 133C289 135 283 146 283 157" stroke="#d3482b" strokeWidth="2.6" strokeLinecap="round" fill="none"/>
      </svg>
      <div className={s.options} role="group" aria-label="Choose a count">
        {choices.map(label=><button type="button" key={label} aria-pressed={answer===label} onClick={()=>{
          setAnswer(label);
          count("try_answer");
        }}>{label}</button>)}
      </div>
    </div>
    <div aria-live="polite" aria-atomic="true">
      {answer && <div className={s.result}>
        <strong>{answer==="Neither" ? "Exactly. Neither count fits." : answer==="51 patients" ? "51 out of 52 rounds to 98.1%." : "That would mean everyone."}</strong>
        <div className={s.comparison}>
          {[51,52].map(n=><div key={n}>
            <div>{n} of 52 <b>{(100*n/52).toFixed(1)}%</b></div>
          </div>)}
        </div>
        <p>If everyone’s answer carries the same weight, changing one answer takes you straight from 100% to 98.1%. You skip right over 99.7%.</p>
      </div>}
    </div>
    {answer && <div className={s.contribute}>
      {item.film && <details onToggle={event=>{
        if (!event.currentTarget.open) event.currentTarget.querySelector("video")?.pause();
      }}>
        <summary>Watch what one answer changes</summary>
        <ProofFilm film={item.film}/>
      </details>}
      <h2>What did the researchers count?</h2>
      <p>A score of 0 meant no discomfort. A score of 1 meant very little. Look for those scores in the results. Did the researchers count several ratings per person or give some answers more weight?</p>
      <a className="cta" onClick={()=>count("try_source")} href={item.source} rel="noreferrer" target="_blank">Open the study <ArrowUpRight size={16}/></a>
      <p className={s.note}>Your answer stays here. To add evidence, write what you checked and where you found it. Publishing requires an account and can be anonymous.</p>
      <Review firstCheck id="PB-003" target={item.target} source={item.source} location={item.location} question={item.question} published={[]} scope={{caseId:item.caseId,claimRevisionHash:item.hash}}/>
      <div className={s.share}><Invite question={prompt} url="https://pubbug.org/try" label="Share the question"/><a href="/journal-club#five-minutes">Try it with a group</a></div>
    </div>}
    <a className={s.credit} href={item.path}>{item.disputed ? "Disputed · " : ""}Endoscopy International Open · 2026 · Read the finding →</a>
  </section>;
}
