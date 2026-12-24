"use client";
import { useEffect, useState } from "react";
import { Shuffle, SlidersHorizontal } from "lucide-react";
import type { Finding } from "./Findings";
import { Replay } from "./Replay";
import { followingKey, syncFollowingUnread } from "./Following";
import { count } from "@/lib/participation";
import s from "./Discovery.module.css";

const key = "pubbug:opened:";
export const openedEvent = "pubbug:opened:changed";
const defaultLimit = 6;

export function MarkOpened({path, hash}: {path:string; hash:string}) {
  useEffect(() => {
    try {
      localStorage.setItem(key + path, hash);
      window.dispatchEvent(new Event(openedEvent));
    } catch { return; }
  }, [path,hash]);
  return null;
}

export function readOpened(items: Array<{ path: string; hash?: string | null | undefined; title: string }>) {
  const seen = new Set<string>();
  try {
    for (const item of items) {
      if (localStorage.getItem(key + item.path) === (item.hash || item.title)) seen.add(item.path);
    }
  } catch { return seen; }
  return seen;
}

function resetReadHistory() {
  try {
    const remove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (name && name.startsWith(key)) remove.push(name);
    }
    for (const name of remove) localStorage.removeItem(name);
    window.dispatchEvent(new Event(openedEvent));
  } catch { return; }
}

function unopened(items:Finding[]) {
  const seen = readOpened(items);
  return items.filter(item => !seen.has(item.path));
}

function hasActivity(item: Finding) {
  return Boolean(item.authorReply || item.response || item.change || item.revision);
}

const filters = {
  Featured: (item:Finding) => Boolean(item.path),
  "Watch comparisons": (item:Finding) => Boolean(item.film),
  "Walkthroughs": (item:Finding) => Boolean(item.walkthrough),
  "Run calculations": (item:Finding) => Boolean(item.proof && item.eligible),
  "Open questions": (item:Finding) => item.open,
  "Responses & revisions": (item:Finding) => hasActivity(item),
  "Agent reports": (item:Finding) => Boolean(item.standing?.agentReports),
  "Human-reviewed reports": (item:Finding) => Boolean(item.standing?.human),
  "Independent human reproductions": (item:Finding) => Boolean(item.standing?.independent),
  "Author responses": (item:Finding) => Boolean(item.authorReply || item.response),
  "Challenges": (item:Finding) => Boolean(item.challenges),
};

export function useDiscovery(items:Finding[]) {
  const [view,setView] = useState<keyof typeof filters>("Featured");
  const [topic,setTopic] = useState("");
  const [limit,setLimit] = useState(defaultLimit);
  const [caughtUp,setCaughtUp] = useState(false);
  const [opened,setOpened] = useState<Set<string>>(() => new Set());
  const [followingUnread,setFollowingUnread] = useState(0);
  useEffect(() => {
    const sync = () => setOpened(readOpened(items));
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener(openedEvent, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(openedEvent, sync);
    };
  }, [items]);
  useEffect(() => {
    const sync = () => setFollowingUnread(syncFollowingUnread(items, true));
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener(followingKey, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(followingKey, sync);
    };
  }, [items]);
  const filtered = items.filter(filters[view]);
  const matching = filtered.filter(item => !topic || item.group === topic);
  const topOpened = matching.slice(0, defaultLimit).some(item => opened.has(item.path));
  const scoreItem = (item: Finding) => (opened.has(item.path) ? 2 : 0) + (hasActivity(item) ? 0 : 1);
  const visible = topOpened ? matching.toSorted((a, b) => scoreItem(a) - scoreItem(b)) : matching;
  function reset() {
    setLimit(defaultLimit);
    setCaughtUp(false);
  }
  function clearHistory() {
    resetReadHistory();
    setOpened(new Set());
    setCaughtUp(false);
  }
  const [expanded, setExpanded] = useState(false);
  const filteredView = view !== "Featured" || topic !== "";
  const hasOpened = opened.size > 0;
  const controls = <>
    <div className={s.controls}>
      <h2>Findings <span aria-live="polite">{visible.length}</span></h2>
      <button type="button" disabled={!visible.length} title="Open a finding you haven’t read yet" onClick={()=>{
        count("random_click");
        const pool = unopened(visible);
        const pick = pool[Math.floor(Math.random()*pool.length)];
        if (pick) window.location.assign(pick.path);
        else setCaughtUp(true);
      }}><Shuffle size={16} aria-hidden="true"/>Random</button>
      <button type="button" aria-expanded={expanded} aria-controls="finding-filters" onClick={()=>setExpanded(!expanded)}>
        <SlidersHorizontal size={16} aria-hidden="true"/>Filter
      </button>
      <a href="/?following=1">{followingUnread > 0 ? `Following (${followingUnread})` : "Following"}</a>
    </div>
    <div className={s.options} id="finding-filters" hidden={!expanded}>
      <label>Show
        <select aria-label="Filter findings" value={view} onChange={event=>{
          setView(event.target.value as keyof typeof filters);
          setTopic("");
          reset();
        }}>
          {Object.entries(filters).map(([name,test])=><option key={name} value={name}>{name === "Featured" ? "All findings" : name} ({items.filter(test).length})</option>)}
        </select>
      </label>
      <label>Topic
        <select value={topic} onChange={event=>{setTopic(event.target.value);reset();}}>
          <option value="">All topics</option>
          {[...new Set(filtered.map(item=>item.group))].toSorted().map(group=>
            <option key={group} value={group}>{group} ({filtered.filter(item=>item.group===group).length})</option>)}
        </select>
      </label>
    </div>
    {filteredView && <div className={s.applied}>
      <span>{[view !== "Featured" && view,topic].filter(Boolean).join(" · ")}</span>
      <button type="button" onClick={()=>{setView("Featured");setTopic("");reset();}}>Clear filters</button>
    </div>}
    {(caughtUp || hasOpened) && <div className={s.history}>
      <span role="status">{caughtUp ? <>You’ve opened all of these findings. <a href="/cases">Browse all cases</a></> : topOpened ? "Showing unread and updated findings first (" + opened.size + " opened)." : opened.size + (opened.size === 1 ? " finding opened." : " findings opened.")}</span>
      <button type="button" onClick={clearHistory}>Reset read history</button>
    </div>}
  </>;
  return {view,controls,visible,limit,setLimit,opened};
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
    <figcaption>Image dimensions separated the groups before resizing. They can’t tell us what the model learned.</figcaption>
  </figure>;
}

export function Evidence({item,math}:{item:Finding;math:boolean}) {
  const [open,setOpen] = useState(false);
  const movie = !math && item.film && "/films/"+item.film+"/comparison";
  if (!movie && !(item.proof && item.eligible)) return item.walkthrough
    ? <a className={s.jump} href={item.path+"#walkthrough"}>View walkthrough</a>
    : null;
  return <details className={s.preview} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{movie ? "Watch the comparison" : "Run the calculation"}</summary>
    {open && (movie ? <figure data-wide={item.aspect==="1280 / 720"}>
      <video style={{aspectRatio:item.aspect}} controls autoPlay muted playsInline preload="metadata" poster={movie+".jpg"} src={movie+".mp4"} aria-label={item.title}>
        <track kind="captions" src={movie+".vtt"} srcLang="en" label="English"/>
      </video>
      <figcaption>{item.caption}</figcaption>
    </figure> : item.proof && <Calculation item={item} proof={item.proof}/>)}
    <a href={item.path+(movie ? "#film" : item.target)}>{movie ? "Open the video in the full finding" : "See the full evidence"}</a>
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
