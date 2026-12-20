"use client";
import { useEffect, useState } from "react";
import { monitorIds, readWatch, watchKey as referenceWatchKey } from "@/lib/domain/reference-watch";
import { api } from "./Account";
import { paperLink } from "@/lib/community";
import { hasSessionHint } from "@/lib/client-cache";
import { readWatches, watchKey } from "@/lib/watchlist";

export type Library = {
  generation:string; ids:string[]; checked:number; attempted:number; missing:number; due:number;
  alerts:{time:number; id:string; changes:string[]}[];
};
const MANUAL_DRAFT_KEY = "pubbug_monitor_manual_draft";
const date = (ms:number) => new Date(ms).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});

function parseManualIds(text: string): string[] {
  const tokens = text
    .split(/[\s,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return monitorIds(tokens).slice(0, 100);
}

function readScreenedIds(): string[] {
  try {
    const saved = readWatch(localStorage.getItem(referenceWatchKey));
    return saved ? saved.rows.map((r) => r.query) : [];
  } catch {
    return [];
  }
}

export function ReferenceMonitor({ids, watchedDois}:{ids?:string[]; watchedDois?:string[]}) {
  const supported = monitorIds(ids || []).slice(0, 100);
  const [account,setAccount] = useState<{handle:string|null;library:Library|null;watchlist?:{doi:string}[]}>();
  const [localDois,setLocalDois] = useState<string[]>([]);
  const [screenedDois,setScreenedDois] = useState<string[]>([]);
  const [signInHref,setSignInHref] = useState("/me?next=%2Fmonitoring%3Fview%3Dmine");
  const [manualText,setManualText] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [confirm,setConfirm] = useState(false);
  useEffect(()=>{
    let live = true;
    const syncLocal = () => {
      if (!live) return;
      setLocalDois(readWatches().map(w=>w.doi));
      setScreenedDois(readScreenedIds());
    };
    const sync = () => {
      syncLocal();
      if (!hasSessionHint()) { setAccount({handle:null,library:null,watchlist:[]}); return; }
      void api().then(res=>{
        if (live) {
          setAccount({
            handle:res.handle as string|null,
            library:res.library as Library|null,
            watchlist:Array.isArray(res.watchlist)?(res.watchlist as {doi:string}[]):[],
          });
        }
        return res;
      }).catch(()=>{if (live) setError("Couldn’t load your monitoring settings. Reload to try again.");});
    };
    const timer = setTimeout(() => {
      if (!live) return;
      setSignInHref(location.pathname === "/me" ? "#account-signin" : "/me?next=%2Fmonitoring%3Fview%3Dmine");
      try {
        const draft = sessionStorage.getItem(MANUAL_DRAFT_KEY);
        if (draft) setManualText(draft);
      } catch {}
      sync();
    }, 0);
    window.addEventListener("focus",sync);
    window.addEventListener("pubbug-session-change",sync);
    window.addEventListener(watchKey,syncLocal);
    window.addEventListener("storage",syncLocal);
    return ()=>{
      live=false;
      clearTimeout(timer);
      window.removeEventListener("pubbug-session-change",sync);
      window.removeEventListener("focus",sync);
      window.removeEventListener(watchKey,syncLocal);
      window.removeEventListener("storage",syncLocal);
    };
  },[]);
  const list = account?.library;
  const pending = Boolean(list && !list.attempted);
  useEffect(()=>{
    if (!pending) return;
    const interval = setInterval(()=>{
      void api().then(res=>setAccount({
        handle:res.handle as string|null,
        library:res.library as Library|null,
        watchlist:Array.isArray(res.watchlist)?(res.watchlist as {doi:string}[]):[],
      })).catch(()=>{});
    },15000);
    return ()=>clearInterval(interval);
  },[pending]);
  const watchedSupported = monitorIds([
    ...(watchedDois || []),
    ...localDois,
    ...(account?.watchlist || []).map((w) => w.doi),
  ]).slice(0, 100);
  const screenedSupported = monitorIds(screenedDois).slice(0, 100);
  const manualSupported = parseManualIds(manualText);
  function stashManualDraft(value: string) {
    setManualText(value);
    try {
      if (value.trim()) sessionStorage.setItem(MANUAL_DRAFT_KEY, value);
      else sessionStorage.removeItem(MANUAL_DRAFT_KEY);
    } catch {}
  }
  function onSignInClick() {
    try {
      if (manualText.trim()) sessionStorage.setItem(MANUAL_DRAFT_KEY, manualText);
    } catch {}
    if (signInHref === "#account-signin") {
      const form = document.getElementById("account-signin");
      if (form) {
        form.scrollIntoView({ behavior: "smooth", block: "center" });
        const input = form.querySelector<HTMLInputElement>("input[name='handle']");
        if (input) input.focus({ preventScroll: true });
      }
    }
  }
  async function send(op:string, startIds?:string[]) {
    if (!account?.handle || busy) return;
    const nextIds = startIds ?? supported;
    if (op === "monitor_start" && !nextIds.length) return;
    setBusy(true);
    setError("");
    try {
      const result = await api({op,as:account.handle,id:list?.generation,value:op==="monitor_start"?nextIds:list?.checked});
      setAccount({...account,library:result.library as Library|null});
      if (op === "monitor_start") {
        try { sessionStorage.removeItem(MANUAL_DRAFT_KEY); } catch {}
      }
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
      {!account.handle && <p><a href={signInHref} onClick={onSignInClick}>Sign in or create an account</a> before starting daily checks.</p>}
      {ids && supported.length<ids.length && <p>{supported.length} distinct DOIs or PubMed IDs can be monitored out of {ids.length} entries.</p>}
      {ids?.length ? (
        account.handle && (
          <button className="cta" disabled={busy || !supported.length} onClick={()=>send("monitor_start", supported)}>
            Monitor {supported.length} {supported.length===1?"reference":"references"} daily
          </button>
        )
      ) : (
        <div style={{display:"grid",gap:"12px",marginTop:"10px"}}>
          {account.handle && (screenedSupported.length > 0 || watchedSupported.length > 0) && (
            <div style={{display:"flex",gap:"8px",flexWrap:"wrap"}}>
              {screenedSupported.length > 0 && (
                <button className="cta" disabled={busy} onClick={()=>send("monitor_start", screenedSupported)}>
                  Monitor my {screenedSupported.length} screened {screenedSupported.length===1?"reference":"references"} daily
                </button>
              )}
              {watchedSupported.length > 0 && (
                <button className={screenedSupported.length > 0 ? "run" : "cta"} disabled={busy} onClick={()=>send("monitor_start", watchedSupported)}>
                  Monitor my {watchedSupported.length} watched {watchedSupported.length===1?"paper":"papers"} daily
                </button>
              )}
            </div>
          )}
          <form
            onSubmit={(event)=>{
              event.preventDefault();
              void send("monitor_start", manualSupported);
            }}
            style={{display:"grid",gap:"8px"}}
          >
            <label htmlFor="monitor-ids-input" style={{fontSize:"14px",fontWeight:550}}>
              Paste DOIs or PMIDs (up to 100)
            </label>
            <textarea
              id="monitor-ids-input"
              rows={3}
              value={manualText}
              onChange={(event)=>stashManualDraft(event.target.value)}
              placeholder={"10.1038/s41586-020-03045-2\nPMID:34012113"}
            />
            <div style={{display:"flex",alignItems:"center",gap:"12px",flexWrap:"wrap"}}>
              {account.handle ? (
                <button className="run" type="submit" disabled={busy || !manualSupported.length}>
                  Monitor {manualSupported.length || ""} {manualSupported.length===1?"reference":"references"} daily
                </button>
              ) : (
                <span style={{fontSize:"14px",color:"var(--dim)"}}>
                  {manualSupported.length > 0
                    ? `${manualSupported.length} valid ${manualSupported.length===1?"identifier":"identifiers"} ready. Sign in above to start daily checks.`
                    : "Sign in above to start daily checks."}
                </span>
              )}
              <a href="/screen">Screen a reference list →</a>
            </div>
          </form>
        </div>
      )}
    </>)}
  </section>;
}
