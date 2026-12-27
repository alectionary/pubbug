"use client";
import { useEffect, useMemo, useState } from "react";
import type { Discovery } from "@/lib/discovery";
import { paperLink } from "@/lib/community-meta";
import s from "./SearchDiscovery.module.css";

type View = "Papers" | "Evidence" | "Related" | "Citations";
export function useDiscovery(query:string, empty:boolean, preview:(q:string,empty:boolean)=>Discovery|undefined) {
  const local = useMemo(()=>preview(query,empty),[query,empty,preview]);
  const delay=local ? 110 : 65;
  const [response,save]=useState<{query:string;data:Discovery|null}>();
  const [choice,choose]=useState<{query:string;view:View}>();
  useEffect(()=>{
    if (!query) return;
    const controller=new AbortController();
    const timer=setTimeout(()=>{
      void (async ()=>{
        try {
          const res=await fetch("/api/discover?q="+encodeURIComponent(query),{signal:controller.signal});
          if (!res.ok) throw Error();
          const data:Discovery=await res.json();
          if (!controller.signal.aborted) save({query,data});
        } catch {
          if (!controller.signal.aborted) save({query,data:null});
        }
      })();
    },delay);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[query,delay]);
  const remote=query && query===response?.query ? response.data : undefined;
  const data=local && !remote ? local : remote;
  const preferred=choice?.query===query ? choice.view : undefined;
  const available=preferred==="Papers" || (preferred==="Evidence" && data?.evidence.length) ||
    (preferred==="Related" && data?.related.length) || (preferred==="Citations" && data?.citations.length);
  const view:View = !data ? "Papers" : preferred && available ? preferred : (
    data.intent && data.citations.length ? "Citations" :
    (empty || data.category) && data.evidence.length ? "Evidence" :
    empty && data.related.length ? "Related" : "Papers"
  );
  return {data,view,select:(value:View)=>choose({query,view:value})};
}

const map=(doi:string)=>"/citations?id="+encodeURIComponent(doi)+"&view=citing#explore";

export function SearchDiscovery({data,view,select,navigate}:ReturnType<typeof useDiscovery> & {
  navigate:(event:React.KeyboardEvent<HTMLAnchorElement>)=>void;
}) {
  const [kind,pick]=useState("");
  const [limit,more]=useState(8);
  if (data===undefined) return null;
  if (!data) return <p role="status">Couldn’t load evidence or related studies.</p>;
  const views:View[]=["Papers"];
  if (data.evidence.length) views.push("Evidence");
  if (data.related.length) views.push("Related");
  if (data.citations.length) views.push("Citations");
  if (views.length===1) return null;
  const kinds=[...new Set(data.evidence.map(hit=>hit.kind))];
  const evidence=data.evidence.filter(hit=>!kind || hit.kind===kind);
  return <div className={s.root}>
    <div role="group" aria-label="Search results" className={s.views}>
      {views.map(name=><button type="button" key={name} onClick={()=>select(name)} aria-pressed={view===name}>{name}</button>)}
    </div>
    {view==="Evidence" && <section aria-label="Matching evidence">
      <div className={s.heading}>
        <h2>Inside the findings</h2>
        {kinds.length>1 && <select aria-label="Evidence type" value={kind} onChange={event=>{pick(event.target.value);more(8);}}>
          <option value="">All evidence</option>
          {kinds.map(name=><option key={name}>{name}</option>)}
        </select>}
      </div>
      <p>From PubBug cases and screening notes. Open the source to check the context.</p>
      {evidence.slice(0,limit).map(hit=><article key={hit.href+hit.kind+hit.text}>
        <small>{hit.kind} · {hit.location}</small>
        <h3><a href={hit.href} data-paper-hit onKeyDown={navigate}>{hit.title}</a></h3>
        <p>{hit.text}</p>
        <a href={hit.href}>Open evidence →</a>
      </article>)}
      {evidence.length>limit && <button type="button" onClick={()=>more(limit+8)}>More evidence</button>}
    </section>}
    {view==="Related" && <section aria-label="Related studies">
      <h2>Related studies</h2>
      <p>{data.semantic?"Suggested from titles, research topics and findings.":"Suggested by shared terms."} Similar topics can lead to different conclusions.</p>
      {data.related.map(hit=><article key={hit.id}>
        <small>{hit.year || "Year unknown"} · {hit.id}</small>
        <h3><a href={paperLink(hit.id)} data-paper-hit onKeyDown={navigate}>{hit.title}</a></h3>
        <a href={map(hit.id)}>Who cited it? →</a>
      </article>)}
    </section>}
    {view==="Citations" && <section aria-label="Citing studies">
      <h2>What later papers said</h2>
      <p>These are selected citations. Labels describe the wording in the passage. Check whether the authors tested the same claim.</p>
      {data.citations.map(hit=><article key={hit.doi+hit.href}>
        <small>{hit.kind==="Cites"?"Citing paper":hit.kind==="Replication"?"Mentions replication":"Draws a contrast"}</small>
        <h3><a href={hit.href} data-paper-hit onKeyDown={navigate}>{hit.title} ↗</a></h3>
        {hit.excerpt && <blockquote>{hit.excerpt}</blockquote>}
        <p>Cites <a href={map(hit.doi)}>{hit.source}</a></p>
      </article>)}
    </section>}
  </div>;
}
