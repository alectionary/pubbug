"use client";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Copy, Link2, List, Orbit, Search, Shuffle, X } from "lucide-react";
import { forgetQuestion, savedQuestionKey } from "@/lib/map-draft";
import { count } from "@/lib/participation";
import { studioLink } from "@/lib/assignment";
import { agentBrief, missionBrief, type MapCase, type Topic } from "./brief";
import Constellation, { colors } from "./Constellation";
import s from "./map.module.css";

function Assignment({item,remember}:{item:MapCase,remember:()=>void}) {
  const [copy,setCopy]=useState("");
  const [connected,setConnected]=useState(false);
  const brief=connected?missionBrief(item):agentBrief(item);
  async function send(kind:"prompt"|"link") {
    const value=kind==="prompt"?brief:window.location.origin+"/map?case="+encodeURIComponent(item.slug);
    try {
      await navigator.clipboard.writeText(value);
      setCopy(kind);
      if (kind==="link") count("map_link");
      else if (!connected) remember();
    } catch {
      setCopy(kind+"-manual");
    }
  }
  return <div className={s.card}>
    <div className={s.line}>
      <span className={s.category}><i style={{background:colors[item.topic]}}/>{item.topic}</span>
      <button className={s.share} onClick={()=>send("link")} aria-label="Copy question link"><Link2 size={16}/>{copy==="link"?"Copied":"Share"}</button>
    </div>
    {copy==="link-manual" && <input readOnly aria-label="Question link" onFocus={e=>e.target.select()} value={"https://pubbug.org/map?case="+encodeURIComponent(item.slug)}/>}
    <h2 aria-live="polite">{item.question}</h2>
    <a className={s.paper} href={item.source} target="_blank" rel="noreferrer">{item.title} <ArrowUpRight size={14}/></a>
    <p className={s.meta}>{item.journal} {item.year || ""} · {item.location}</p>
    <a className={s.private} href={item.reading}>Check privately by hand <ChevronRight size={16}/></a>
    <div className={s.handoff}>
      <div className={s.mode}>
        <button aria-pressed={!connected} onClick={()=>{setConnected(false);setCopy("");}}>Any agent</button>
        <button aria-pressed={connected} onClick={()=>{setConnected(true);setCopy("");}}>Connected MCP</button>
      </div>
      <button className={s.copy} onClick={()=>send("prompt")}>{copy==="prompt"?<Check size={17}/>:<Copy size={17}/>}{copy==="prompt"?"Prompt copied":connected?"Copy mission prompt":"Copy prompt for my agent"}</button>
      <p role="status">{connected?<>Paste into your <a href="/agents">connected agent</a> to reserve this question. The prompt asks for approval before sharing results.</>:copy==="prompt"?"Paste it into your agent. Bring the draft back here to check the source and choose your conclusion.":"Paste into ChatGPT, Claude, Codex or another agent with web access. You decide what to publish."}</p>
      <details open={copy==="prompt-manual" || undefined}>
        <summary>{copy==="prompt-manual"?"Select and copy the prompt":"Read the prompt"}</summary>
        <textarea readOnly onCopy={()=>{if(!connected) remember();}} aria-label="Agent prompt" rows={8} onFocus={e=>e.target.select()} value={brief}/>
      </details>
    </div>
    <div className={s.review}>
      <a href={item.path+"#verify"}>{copy==="prompt" && !connected?"Paste an agent draft":"Add my review"} <ChevronRight size={16}/></a>
      {item.doi && <a href={studioLink(item.slug)+"#load"}>Open in Studio <ChevronRight size={16}/></a>}
    </div>
    <div className={s.notes}>
      <a href={item.path}>{item.origin==="bunsen"?"Bunsen investigation":item.origin==="community"?"Community report":"PubBug case"}</a>
      {item.reviews!==null && <span>{item.disputed?"Disputed · ":""}{item.reviews} {item.reviews===1?"assessment":"assessments"} · {item.human} human reviewed</span>}
    </div>
  </div>;
}

export default function Explorer({items, live, initial}:{items:MapCase[],live:boolean,initial:string}) {
  const [selected,setSelected]=useState(initial);
  const [saved,setSaved]=useState("");
  useEffect(()=>{
    function restore() {
      try { setSaved(localStorage.getItem(savedQuestionKey) || ""); } catch {}
    }
    restore();
    window.addEventListener("storage",restore);
    window.addEventListener("pageshow",restore);
    return ()=>{
      window.removeEventListener("storage",restore);
      window.removeEventListener("pageshow",restore);
    };
  },[]);
  const pending=items.find(row=>row.reference===saved);
  function remember(row:MapCase) {
    count("map_prompt");
    try {
      localStorage.setItem(savedQuestionKey,row.reference);
      setSaved(row.reference);
    } catch {}
  }
  const [topic,setTopic]=useState<Topic|null>(null);
  const [view,setView]=useState<"map"|"list">("map");
  const [query,setQuery]=useState("");
  const [stage,setStage]=useState("all");
  const matches=useMemo(()=>{
    const words=query.toLowerCase().trim().split(/\s+/);
    return items.filter(row=>{
      if(stage==="new" && row.reviews!==0 || stage==="human" && row.human!==0 || stage==="disputed" && !row.disputed) return false;
      const text=[row.title,row.journal,row.location,row.doi,row.topic,row.question,row.slug,row.origin].join(" ").toLowerCase();
      return words.every(w=>text.includes(w));
    });
  },[items,query,stage]);
  const rows=topic?matches.filter(r=>r.topic===topic):matches;
  const index=Math.max(0,rows.findIndex(r=>r.slug===selected));
  const active=rows[index];
  function select(row:MapCase, reveal=true) {
    setSelected(row.slug);
    if(reveal && window.matchMedia("(max-width:820px)").matches) {
      requestAnimationFrame(()=>document.getElementById("question")?.focus());
    }
    if(topic && row.topic!==topic) setTopic(null);
    window.history.replaceState(window.history.state,"","/map?case="+encodeURIComponent(row.slug));
  }
  function focus(key:Topic|null) {
    const first=matches.find(r=>r.topic===key);
    if(first) select(first,false);
    setTopic(key);
  }
  function filter(value:string, status:string){
    setQuery(value);
    setStage(status);
    setTopic(null);
    setSelected("");
    window.history.replaceState(window.history.state,"","/map");
  }

  return <div className={s.page}>
    <div className={s.heading}>
      <div>
        <h1>Research map</h1>
        <p>Check one question against the paper. Work by hand or bring back an agent’s draft.</p>
      </div>
      <button className={s.random} disabled={rows.length<2} onClick={()=>{const row=rows[(index+1+Math.floor(Math.random()*(rows.length-1)))%rows.length];if(row) select(row);}}><Shuffle size={16}/>Pick for me</button>
    </div>
    {pending && <div className={s.resume}>
      <a href={pending.path+"#verify"} onClick={()=>count("map_resume")}>
        <strong>Continue your review <ChevronRight size={16}/></strong>
        <span>{pending.question}</span>
      </a>
      <button aria-label="Remove saved question" onClick={()=>{forgetQuestion(saved);setSaved("");}}><X size={16}/></button>
    </div>}
    {!live && <p role="status">Community reviews are unavailable. Showing published cases only.</p>}
    {initial && selected===initial && !items.some(row=>row.slug===initial) && <p role="alert">That question is unavailable on the map. <a href={"/cases/"+encodeURIComponent(initial)}>Check its record</a> or choose another below.</p>}
    <div className={s.shell} data-linked={!!initial && items.some(row=>row.slug===initial)}>
      <div className={s.left}>
        <div className={s.tools}>
          <div className={s.search}><Search size={16}/><input type="search" aria-label="Search questions" placeholder="Search papers, questions, DOI…" value={query} onChange={e=>{filter(e.target.value,stage);}}/></div>
          {live && <select aria-label="Review status" value={stage} onChange={e=>{filter(query,e.target.value);}}>
            <option value="all">All reviews</option><option value="new">No assessments</option><option value="human">Needs human review</option><option value="disputed">Disputed</option>
          </select>}
          <div className={s.toggle}>
            <button aria-pressed={view==="map"} aria-label="Map view" onClick={()=>setView("map")}><Orbit size={17}/></button>
            <button aria-pressed={view==="list"} aria-label="List view" onClick={()=>setView("list")}><List size={17}/></button>
          </div>
        </div>
        {active ? <>
          {view==="map"?<Constellation items={matches} active={active} select={select} topic={topic} focus={focus}/>:
            <div className={s.list}>
              {rows.map(row=><button key={row.slug} aria-pressed={row===active} onClick={()=>select(row)}>
                <i style={{background:colors[row.topic]}}/>
                <span>{row.question}<small>{row.journal} · {row.location}</small></span><ChevronRight size={15}/>
              </button>)}
            </div>}
          <div className={s.legend}>
            {topic?<button onClick={()=>focus(null)}>{topic} <X size={14}/></button>:<span>{rows.length} {rows.length===1?"question":"questions"}</span>}
            <span>{view==="list"?"Choose a question":live?"Bright dots have no assessments":"Each dot is a question"}</span>
          </div>
        </>:<div className={s.empty}><h2>No matching questions</h2><button onClick={()=>filter("","all")}>Clear filters</button></div>}
      </div>
      {active && <div className={s.side} id="question" tabIndex={-1} aria-label="Selected question" role="region">
        <div className={s.step}>
          <span>Question {index+1} of {rows.length}</span>
          <div>
            {([-1,1] as const).map(d=><button key={d} disabled={rows.length<2} aria-label={d<0?"Previous question":"Next question"} onClick={()=>{const row=rows[(index+d+rows.length)%rows.length];if(row) select(row,false);}}>{d<0?<ChevronLeft size={17}/>:<ChevronRight size={17}/>}</button>)}
          </div>
        </div>
        <Assignment key={active.slug} item={active} remember={()=>remember(active)}/>
      </div>}
    </div>
    <div className={s.foot}>
      <p>Dots are questions grouped by method. Select a label to narrow the map. An assessment can confirm or challenge a finding.</p>
      <div><a href="/agents">Connect an agent</a><a href="/missions">Blind reviews</a></div>
    </div>
  </div>;
}
