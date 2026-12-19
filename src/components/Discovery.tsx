"use client";
import { useEffect, useState } from "react";
import { Shuffle } from "lucide-react";
import type { Finding } from "./Findings";
import { Replay } from "./Replay";
import { count } from "@/lib/participation";
import s from "./Discovery.module.css";

const key = "pubbug:opened:";
export function MarkOpened({path, hash}: {path:string; hash:string}) {
  useEffect(() => {
    try { sessionStorage.setItem(key + path, hash); } catch { return; }
  }, [path,hash]);
  return null;
}

function unopened(items:Finding[]) {
  try {
    return items.filter(item => sessionStorage.getItem(key + item.path) !== (item.hash || item.title));
  } catch { return items; }
}

const filters = {
  Featured: (item:Finding) => Boolean(item.path),
  "Watch comparisons": (item:Finding) => Boolean(item.film),
  "Walkthroughs": (item:Finding) => Boolean(item.walkthrough),
  "Run calculations": (item:Finding) => Boolean(item.proof && item.eligible),
  "Open questions": (item:Finding) => item.open,
  "Responses & revisions": (item:Finding) => Boolean(item.authorReply || item.response || item.change || item.revision),
  "Reader reviews": (item:Finding) => Boolean(item.challenges || item.reviews),
};

export function useDiscovery(items:Finding[]) {
  const [view,setView] = useState<keyof typeof filters>("Featured");
  const [topic,setTopic] = useState("");
  const [limit,setLimit] = useState(3);
  const [caughtUp,setCaughtUp] = useState(false);
  const filtered = items.filter(filters[view]);
  const visible = filtered.filter(item => !topic || item.group === topic);
  function reset() {
    setLimit(3);
    setCaughtUp(false);
  }
  const controls = <div className={s.controls}>
    <select aria-label="Filter findings" value={view} onChange={event=>{
      setView(event.target.value as keyof typeof filters);
      setTopic("");
      reset();
    }}>
      {Object.entries(filters).map(([name,test])=><option key={name} value={name}>{name} ({items.filter(test).length})</option>)}
    </select>
    <select aria-label="Topic" value={topic} onChange={event=>{setTopic(event.target.value);reset();}}>
      <option value="">All topics</option>
      {[...new Set(filtered.map(item=>item.group))].toSorted().map(group=>
        <option key={group} value={group}>{group} ({filtered.filter(item=>item.group===group).length})</option>)}
    </select>
    <button type="button" disabled={!visible.length} title="Pick a finding you haven’t opened in this tab" onClick={()=>{
      const pool = unopened(visible);
      const pick = pool[Math.floor(Math.random()*pool.length)];
      if (pick) window.location.assign(pick.path);
      else setCaughtUp(true);
    }}><Shuffle size={16} aria-hidden="true"/>Surprise me</button>
    <span role="status">{caughtUp ? "You’ve opened all of these in this tab." : visible.length + (visible.length===1 ? " finding" : " findings")}</span>
  </div>;
  return {view,controls,visible,limit,setLimit};
}

export function SizeComparison({item}:{item:Finding}) {
  if (item.film !== "ozturk-2020-covid-xray-dimensions" || item.hash !== "e8fc764ebc5d64df8eede019c6c129ced80639f3272f29d1a615550f4cf71476") return null;
  return <figure className={s.sizes}>
    <table aria-label="Original X-ray files by size and label">
      <thead><tr><th scope="col">Image size</th><th scope="col">COVID</th><th scope="col">Other labels</th></tr></thead>
      <tbody>
        <tr><th scope="row">1,024 × 1,024 px</th><td>0</td><td><strong>1,000</strong></td></tr>
        <tr><th scope="row">Any other size</th><td><strong>125</strong></td><td>0</td></tr>
      </tbody>
    </table>
    <figcaption>The files before resizing. This can’t tell us what the model learned.</figcaption>
  </figure>;
}

export function Evidence({item,math}:{item:Finding;math:boolean}) {
  const [open,setOpen] = useState(false);
  const movie = !math && item.film && "/films/"+item.film+"/comparison";
  if (!movie && !(item.proof && item.eligible)) return <a className={s.jump} href={item.path+item.target}>See the evidence</a>;
  return <details className={s.preview} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{movie ? "Play here" : "Run the calculation"}</summary>
    {open && (movie ? <figure data-wide={item.aspect==="1280 / 720"}>
      <video style={{aspectRatio:item.aspect}} controls autoPlay muted playsInline preload="metadata" poster={movie+".jpg"} src={movie+".mp4"} aria-label={item.title}>
        <track kind="captions" src={movie+".vtt"} srcLang="en" label="English"/>
      </video>
      <figcaption>{item.caption}</figcaption>
    </figure> : item.proof && <Calculation item={item} proof={item.proof}/>)}
    <a href={item.path+item.target}>See the full evidence</a>
  </details>;
}

function Calculation({item,proof}:{item:Finding;proof:NonNullable<Finding["proof"]>}) {
  useEffect(()=>{count("start"); count("finish");},[]);
  return <>
    <p>{item.location}</p>
    <p>{item.assumption}</p>
    <Replay proof={proof} defaultOpen/>
  </>;
}
