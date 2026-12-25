"use client";
import { useState } from "react";
import { ArrowRight, Shuffle } from "lucide-react";
import { studioLink } from "@/lib/assignment";
import { count } from "@/lib/participation";
import { Invite } from "./Invite";
import { Review } from "./Review";
import { Replay } from "./Replay";
import type { Finding } from "./Findings";
import s from "./Investigation.module.css";

import { Follow } from "./Following";
export { Follow, Following } from "./Following";

export function ShareFinding({item}:{item:Pick<Finding,"path"|"title"|"slug"|"invitation">}) {
  return <div className={s.links}>
    <Invite question={item.invitation || item.title} url={"https://pubbug.org"+item.path}/>
    <a href={"/api/og/"+encodeURIComponent(item.slug)} download={item.slug+".png"}>Download share image</a>
  </div>;
}

export function Investigation({items,live}:{items:Finding[];live:boolean}) {
  const [mode,choose] = useState("");
  const [interest,filter] = useState("");
  const [checked,complete] = useState("");
  const [index,pick] = useState(0);
  const pool = items.filter(x=>x.eligible && (mode!=="quick" || x.proof))
    .toSorted((a,b)=>Number(b.open)-Number(a.open));
  const options = pool.filter(x=>!interest || x.group===interest);
  const item = options[index % options.length];
  function start(next:string) {
    complete("");
    choose(next);
    pick(0);
    filter("");
    count("match");
  }
  return <div className={s.start}>
    <div className={s.actions}>
      <button className="cta" aria-expanded={!!mode} onClick={()=>mode ? choose("") : start("quick")}>{mode ? "Close investigation" : "Investigate another result"}<ArrowRight size={16}/></button>

    </div>
    {mode && <section className={s.picker} aria-label="Pick an investigation">
      <div className={s.tabs}>{([["quick","5 min · Check a number"],["source","30 min · Read the source"],["agent","Use my AI agent"]] as const).map(([value,label])=><button key={value} aria-pressed={mode===value} onClick={()=>start(value)}>{label}</button>)}</div>
      <div className={s.controls}>
        <select aria-label="Area of interest" value={interest} onChange={e=>{filter(e.target.value); pick(0);}}>
          <option value="">All topics</option>
          {[...new Set(pool.map(x=>x.group))].map(group=><option key={group}>{group}</option>)}
        </select>
        {options.length>1 && <button className="run" onClick={()=>pick((index+1)%options.length)}><Shuffle size={14}/>Another question</button>}
      </div>
      {!live && <p>Showing saved cases. Review status may have changed.</p>}
      {!item ? <p>No matching questions. Try another option.</p> : <div key={item.path} aria-live="polite">
        <small>{item.journal} · {item.location} · {item.status}</small>
        {item.change && <a href={item.path+"#revision"}>{item.change}</a>}
        <h2><a href={item.path}>{item.title}</a></h2>
        {mode==="quick" && item.proof ? <>
          <p>{item.lead}</p>
          {item.boundary && <p>{item.boundary}</p>}
          <Replay proof={item.proof} onRun={()=>{count("start"); count("finish"); complete(item.path);}}/>
          {checked===item.path && <div className={s.draft}>
            <p>Can you get the same answer from the <a href={item.source} target="_blank" rel="noreferrer">original source</a>? Check units, rounding and assumptions. Write your own calculation here before signing in. You can publish anonymously with an account.</p>
            <Review target={item.impact} id={item.id} source={item.source} location={item.location} question={item.question} published={[]} {...(item.community ? {} : {scope:{caseId:item.caseId,claimRevisionHash:item.hash}})}/>
          </div>}
        </> : mode==="agent" ? <>
          <p>Ask your agent to repeat the check and test another explanation. Inspect its sources before sharing a result.</p>
          <div className={s.links}>{([["codex","Codex"],["claude","Claude"],["gemini","Gemini"],["grok","Grok Build"],["agy","Antigravity"]] as const).map(([agent,name])=><a key={agent} className="cta" onClick={()=>count("agent_open")} href={studioLink(item.slug)+"&agent="+agent+"#load"}>Open in {name}</a>)}</div>
        </> : <>
          <p>{item.question}</p><p>Start at {item.location}. Write down what you find before comparing it with the original check.</p>
          <a className="cta" href={item.path+item.target}>Compare the evidence</a>
        </>}
        <div className={s.links}><a href={item.source} rel="noreferrer" target="_blank">Open source ↗</a><a href={item.path+"#verify"}>Verify or challenge</a></div>
        <Follow item={item} items={items}/>
        <ShareFinding item={item}/>
      </div>}
    </section>}
  </div>;
}
