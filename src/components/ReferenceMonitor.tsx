"use client";
import { useEffect, useState } from "react";
import { monitorIds } from "@/lib/domain/reference-watch";
import { api } from "./Account";
import { paperLink } from "@/lib/community";
import { hasSessionHint } from "@/lib/client-cache";

export type Library = {
  generation:string; ids:string[]; checked:number; attempted:number; missing:number; due:number;
  alerts:{time:number; id:string; changes:string[]}[];
};
const date = (ms:number) => new Date(ms).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});

export function ReferenceMonitor({ids}:{ids?:string[]}) {
  const supported = monitorIds(ids || []);
  const [account,setAccount] = useState<{handle:string|null;library:Library|null}>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [confirm,setConfirm] = useState(false);
  useEffect(()=>{
    let live = true;
    const sync = () => {
      if (!hasSessionHint()) { setAccount({handle:null,library:null}); return; }
      void api().then(res=>{
        if (live) setAccount({handle:res.handle as string|null,library:res.library as Library|null});
        return res;
      }).catch(()=>{if (live) setError("Couldn’t load your monitoring settings. Reload to try again.");});
    };
    sync();
    window.addEventListener("focus",sync);
    window.addEventListener("pubbug-session-change",sync);
    return ()=>{live=false;window.removeEventListener("pubbug-session-change",sync);window.removeEventListener("focus",sync);};
  },[]);
  const list = account?.library;
  const pending = Boolean(list && !list.attempted);
  useEffect(()=>{
    if (!pending) return;
    const interval = setInterval(()=>{
      void api().then(res=>setAccount({handle:res.handle as string|null,library:res.library as Library|null})).catch(()=>{});
    },15000);
    return ()=>clearInterval(interval);
  },[pending]);
  async function send(op:string) {
    if (!account?.handle || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api({op,as:account.handle,id:list?.generation,value:op==="monitor_start"?supported:list?.checked});
      setAccount({...account,library:result.library as Library|null});
      setConfirm(false);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <section className="card" id="reference-monitor" style={{overflowWrap:"anywhere"}}>
    <h2>{list ? "Your daily reference check" : "Monitor my references"}</h2>
    {error && <p role="alert">{error}</p>}
    {account && (list ? <>
      <p>{list.ids.length} identifiers on @{account.handle}. {list.checked ? "Last lookup "+date(list.checked)+"." : "Waiting for the first successful lookup."}</p>
      {list.attempted>list.checked ? <p role="status">Last attempt failed. We kept your earlier results and will retry.</p>
        : list.checked>0 && list.missing>0 ? <p role="status">Some records were unavailable for {list.missing} references. We’ll retry those checks.</p> : null}
      {list.due>0 && <p>Next check due {date(list.due)}.</p>}
      <details><summary>View monitored references</summary>{list.ids.map(id=><p key={id}><a href={paperLink(id)}>{id}</a></p>)}</details>
      <p>{list.alerts.length ? "Updates to review" : list.checked ? "No unread updates. A missing notice doesn’t rule out a correction." : "Come back here for updates."}</p>
      {list.alerts.map(item=><p key={item.id+item.time}><a href={paperLink(item.id)}>{item.id}</a> · {date(item.time)}<br/>{item.changes.join(" · ")}</p>)}
      <p>Used a number? Check the row and units, then rerun your analysis. For a background citation, check whether you used the affected result.</p>
      {list.alerts.length>0 && <button className="run" disabled={busy} onClick={()=>send("monitor_read")}>Mark updates as read</button>}
      {confirm ? <><p>Remove the list, saved comparisons and alerts from your account? Local copies stay on this device.</p>
        <button className="run" disabled={busy} onClick={()=>send("monitor_stop")}>Stop and remove list</button>{" "}
        <button className="run" disabled={busy} onClick={()=>setConfirm(false)}>Keep monitoring</button></> :
        <button className="run" onClick={()=>setConfirm(true)}>Stop daily checks</button>}
    </> : <>
      <p>Get updates here when PubBug findings or discussions change, or OpenAlex flags a retraction. Checks run daily even when you’re away.</p>
      <p>PubBug saves only the identifiers, comparison results and alerts in your account until you stop. OpenAlex receives the identifiers. Your file stays on this device.</p>
      {!account.handle && <p><a href="/me">Sign in or create an account</a> before starting daily checks.</p>}
      {ids && supported.length<ids.length && <p>{supported.length} distinct DOIs or PubMed IDs can be monitored out of {ids.length} entries.</p>}
      {!ids?.length ? <a href="/screen">Screen a reference list →</a> : account.handle &&
        <button className="cta" disabled={busy || !supported.length} onClick={()=>send("monitor_start")}>Monitor {supported.length} {supported.length===1?"reference":"references"} daily</button>}
    </>)}
  </section>;
}
