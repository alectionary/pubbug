"use client";
import { useEffect, useState } from "react";
import { ArrowRight, Shuffle } from "lucide-react";
import { studioLink } from "@/lib/assignment";
import { count } from "@/lib/participation";
import { Invite } from "./Invite";
import { Review } from "./Review";
import { Replay } from "./Replay";
import type { Finding } from "./Findings";
import s from "./Investigation.module.css";

const key = "pubbug:following:v1";
type List = Record<string, string[]>;
type Subject = Pick<Finding,"path"|"journal"|"group"|"doi">;
function subjects(item: Subject) {
  return [item.path, "Topic · " + item.group, item.journal && "Journal · " + item.journal, "Paper · " + item.doi].filter(Boolean);
}
function read(): List {
  try {
    const list = JSON.parse(localStorage.getItem(key) || "{}");
    return Object.fromEntries(Object.entries(list).filter(([,v]) => Array.isArray(v) && v.every(x => typeof x === "string"))) as List;
  } catch { return {}; }
}
function useList() {
  const [list,set] = useState<List>({});
  const [failed,error] = useState(false);
  useEffect(() => {
    const sync = () => set(read());
    sync();
    window.addEventListener("storage",sync);
    window.addEventListener(key,sync);
    return () => {
      window.removeEventListener("storage",sync);
      window.removeEventListener(key,sync);
    };
  },[]);
  function save(name:string, versions?:string[]) {
    const next = read();
    if (versions) next[name] = versions;
    else delete next[name];
    try {
      localStorage.setItem(key,JSON.stringify(next));
      window.dispatchEvent(new Event(key));
      error(false);
      return true;
    } catch { error(true); return false; }
  }
  return {list,save,failed};
}

export function Follow({item,items}:{item:Subject;items:(Subject & {version:string})[]}) {
  const {list,save,failed} = useList();
  const names = subjects(item);
  return <details className={s.follow}>
    <summary>{names.some(n=>list[n]) ? "Following" : "Follow updates"}</summary>
    <p>Saved in this browser. Catch up in <a href="/?following=1">Following</a>.</p>
    {names.map(n=><button type="button" aria-pressed={!!list[n]} key={n} onClick={()=>{
      if (list[n]) save(n);
      else {
        if (save(n,items.filter(x=>subjects(x).includes(n)).map(x=>x.version))) count("follow");
      }
    }}>{list[n] ? "✓ " : "+ "}{n===item.path ? "This case" : n}</button>)}
    {failed && <p role="alert">Browser storage is unavailable.</p>}
  </details>;
}

export function Following({items,live}:{items:Finding[];live:boolean}) {
  const {list,save,failed} = useList();
  const names = Object.keys(list);
  const related = items.filter(x=>subjects(x).some(n=>list[n]));
  const changed = (x: Finding) => live && subjects(x).some(n=>list[n] && !list[n].includes(x.version));
  return <section className={s.updates}>

    <p>{names.length ? "New cases, responses and review activity since you last caught up on this browser." : "Choose Follow updates on a finding to keep up with a case, paper, topic or journal here."}</p>
    {!live && <p>Live review activity is unavailable.</p>}
    {names.length>0 && <details><summary>Manage subscriptions ({names.length})</summary>
      {names.map(n=><button className="run" key={n} onClick={()=>save(n)}>Remove · {items.find(x=>x.path===n)?.title || n}</button>)}</details>}
    {failed && <p role="alert">Browser storage is unavailable.</p>}
    {related.toSorted((a,b)=>Number(changed(b))-Number(changed(a))).map(x=><article key={x.path}>
      <small>{changed(x) && <b>New activity · </b>}{x.status} · {x.group}</small>
      <h3><a href={x.path}>{x.title}</a></h3>
      {x.authorReply && <a href={x.path+"#author-replies"}>Read the author response · self-declared</a>}
      {x.response && <p>{x.response}</p>}
      {x.change && <p><a href={x.path+"#revision"}>{x.change}</a> {x.revision}</p>}
      {live && <p>{x.reviews} reported {x.reviews === 1 ? "match" : "matches"} · {x.challenges} challenges · {x.comments} comments</p>}
      {changed(x) && <button className="run" onClick={()=>subjects(x).filter(n=>list[n]).forEach(n=>save(n,[...(list[n] || []).filter(v=>!v.startsWith(x.path+"|")),x.version]))}>Mark as read</button>}
    </article>)}
    <a href="/">Browse findings</a>
  </section>;
}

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
          <div className={s.links}>{["Codex","Claude"].map(name=><a key={name} className="cta" onClick={()=>count("agent_open")} href={studioLink(item.slug)+"&agent="+name.toLowerCase()+"#load"}>Open in {name}</a>)}</div>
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
