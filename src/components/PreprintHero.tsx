"use client";
import { useState } from "react";
import { ArrowRight, CircleCheck, CircleAlert } from "lucide-react";
import s from "./Preprint.module.css";

export function PreprintHero() {
  const [fixed,setFixed]=useState(true);
  return <section className={s.hero}>
    <div>
      <span className={s.kicker}>Preprints with open checks</span>
      <h1>Publish your research.<br/>Show your work.</h1>
      <p>Check your draft privately. Publish a preprint with calculations readers can inspect, an optional AI review and a record of every revision.</p>
      <div className={s.actions}><a className={s.primary} href="/publish">Start a preprint <ArrowRight size={17}/></a><a href="/preprints">Browse preprints</a></div>
    </div>
    <div className={s.sheet}>
      <div className={s.top}><span className={s.kicker}>Worked example</span><div className={s.switcher}>{[1,2].map(n=><button key={n} aria-pressed={fixed===(n===2)} onClick={()=>setFixed(n===2)}>v{n}</button>)}</div></div>
      <h2>How a revised count changes a reported percentage</h2>
      <div aria-live="polite">
        <strong className={fixed?s.ok:s.warn}>{fixed?"3 of 3 calculations passed":"1 of 3 calculations needs review"}</strong>
        {["3 of 8", "2 of 8", "5 of 16"].map((item,i)=>{
          const flag=!fixed && !i;
          return <div className={s.line} key={item}>{flag?<CircleAlert color="var(--amber)" size={18}/>:<CircleCheck color="var(--green)" size={18}/>}{item}<span>{flag?"75.0% → 37.5%":["37.5%","25.0%","31.25%"][i]}</span></div>;
        })}
      </div>
      <a href={"/preprints/example?v="+(fixed?2:1)}>Inspect this version →</a>
    </div>
  </section>;
}
