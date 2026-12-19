"use client";
import { useEffect, useState } from "react";
import { count } from "@/lib/participation";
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
export function useList() {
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
  function update(edit:(next:List)=>void) {
    const next = read();
    edit(next);
    try {
      localStorage.setItem(key,JSON.stringify(next));
      window.dispatchEvent(new Event(key));
      error(false);
      return true;
    } catch { error(true); return false; }
  }
  function save(name:string, versions?:string[]) {
    return update(next=>{
      if (versions) next[name] = versions;
      else delete next[name];
    });
  }
  return {list,save,failed,update};
}

export function Follow({item,items}:{item:Subject;items:(Subject & {version:string})[]}) {
  const state = useList();
  return <FollowOptions item={item} items={items} state={state}/>;
}

export function FollowOptions({item,items,state}:{item:Subject;items:(Subject & {version:string})[];state:ReturnType<typeof useList>}) {
  const {list,save,failed} = state;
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
  const {list,save,failed,update} = useList();
  const names = Object.keys(list);
  const related = items.filter(x=>subjects(x).some(n=>list[n]));
  const changed = (x: Finding) => live && subjects(x).some(n=>list[n] && !list[n].includes(x.version));
  const [unreadOnly,filter] = useState(false);
  const [subject,select] = useState("");
  const selected = names.includes(subject) ? subject : "";
  const matches = related.filter(x=>!selected || subjects(x).includes(selected));
  const unread = matches.filter(changed);
  const visible = live && unreadOnly ? unread : matches.toSorted((a,b)=>Number(changed(b))-Number(changed(a)));
  function mark(rows:Finding[]) {
    update(next=>{
      for (const name of Object.keys(next)) {
        const versions = new Map(rows.filter(x=>subjects(x).includes(name)).map(x=>[x.path,x.version]));
        if (versions.size) next[name] = [...(next[name] || []).filter(v=>!versions.has(v.split("|")[0] || "")),...versions.values()];
      }
    });
  }
  function label(name:string) {
    return items.find(x=>x.path===name)?.title || name;
  }
  return <section className={s.updates}>
    <p>{names.length ? "Updates to findings you follow in this browser." : "Open a finding and choose Follow updates to track a case, paper, topic or journal here."} <a href="/me">Watched papers and replies</a></p>
    {!live && <p>Live review activity is unavailable.</p>}
    {names.length>0 && <>
      <div className={s.controls}>
        <select aria-label="Show subscriptions" value={selected} onChange={event=>select(event.target.value)}>
          <option value="">All subscriptions ({names.length})</option>
          {names.map(n=><option key={n} value={n}>{label(n)}</option>)}
        </select>
        {live && <div className={s.tabs}>
          <button type="button" aria-pressed={!unreadOnly} onClick={()=>filter(false)}>All ({matches.length})</button>
          <button type="button" aria-pressed={unreadOnly} onClick={()=>filter(true)}>Unread ({unread.length})</button>
        </div>}
      </div>
      {live && unread.length>1 && <button className="run" onClick={()=>mark(unread)}>Mark {unread.length} findings as read</button>}
      <details><summary>Manage subscriptions ({names.length})</summary>
        {names.map(n=><button className="run" key={n} onClick={()=>save(n)}>Remove · {label(n)}</button>)}</details>
      {!visible.length && <p role="status">{matches.length ? "You’re caught up." : "No matching findings are available right now."}</p>}
    </>}
    {failed && <p role="alert">Browser storage is unavailable.</p>}
    {visible.map(x=><article key={x.path}>
      <small>{changed(x) && <b>New activity · </b>}{x.status} · {x.group}</small>
      <h3><a href={x.path}>{x.title}</a></h3>
      <p>{x.journal} {x.year>0 && "· "+x.year}</p>
      {x.lead && <p>{x.lead}</p>}
      {x.boundary && <p>{x.boundary}</p>}
      {x.authorReply && <a href={x.path+"#author-replies"}>Read the author response · self-declared</a>}
      {x.response && <p>{x.response}</p>}
      {x.change && <p><a href={x.path+"#revision"}>{x.change}</a> {x.revision}</p>}
      {live && <p>{x.reviews} reported {x.reviews === 1 ? "match" : "matches"} · {x.challenges} challenges · {x.comments} comments</p>}
      {changed(x) && <button className="run" onClick={()=>mark([x])}>Mark as read</button>}
    </article>)}
    <a href="/cases">Browse findings</a>
  </section>;
}
