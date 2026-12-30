"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, FileUp, Library, LockKeyhole, RefreshCw } from "lucide-react";
import { readReferences } from "./import";
import { buildIndex, matchReferences, reviewText } from "../../../zotero/match.mjs";
import { examples } from "./examples";
import s from "./zotero.module.css";

type Index = ReturnType<typeof buildIndex>;
const sample = examples.map(row=>row.doi);

function CountCheck() {
  const [yes,setYes] = useState(51);
  return <>
    <h2>Can 99.7% be a count of 52 patients?</h2>
    <p>The study reports little or no discomfort in 99.7% of the general anaesthesia group. Try changing one answer.</p>
    <div className={s.calculation}>
      <div className={s.dots} aria-hidden="true">
        {Array.from({length:52},(_,i)=><i key={i} data-filled={i<yes}/>)}
      </div>
      <output aria-live="polite">{(100*yes/52).toFixed(1)}%<small>{yes} of 52</small></output>
    </div>
    <div className={s.switches}>
      {[51,52].map(n=><button type="button" key={n} aria-pressed={yes===n} onClick={()=>setYes(n)}>{n} patients</button>)}
    </div>
    <p>One answer takes you from 98.1% to 100%. Before quoting 99.7%, check whether the denominator was patients or repeated ratings.</p>
  </>;
}

function Evidence({match}:{match:ReturnType<typeof matchReferences>}) {
  const first=match.checks[0] || match.posts[0];
  if (!first) return match.conflict ? <>
    <h2>Check the identifiers</h2><p>The index links this ID to different papers. Confirm the DOI against the publisher’s version before using a result.</p>
  </> : <>
    <h2>No record in this index</h2>
    <p>PubBug has no matching public entry here. The paper may never have been checked. This result says nothing about its accuracy.</p>
    <p>Confirm the identifier and check the publisher’s page for updates before citing.</p>
  </>;
  return <>
    {first.id==="PB-003" && match.priority===3 ? <CountCheck/> :
      first.id==="PB-014" && first.status==="corrected" ? <>
        <h2>Which way did the comparison go?</h2>
        <p>The survey reported an odds ratio of 1.43. Using the printed counts, the unadjusted odds ratio is about 0.864.</p>
        <div className={s.math}>High group <b>2,444 / 1,127</b><br/>Low group <b>4,946 / 1,971</b><br/>Ratio of odds <b>{((2444/1127)/(4946/1971)).toFixed(3)}</b></div>
        <p>The journal issued a correction. Read it before quoting the comparison, and check which group was the reference.</p>
      </> : first.id==="CHK-mochizuki-2007-jikei-heart" && first.status==="retracted" ? <>
        <h2>The journal retracted this trial</h2>
        <p>The university investigation broke down the event counts by doctor. One doctor’s records account for the entire 81-event difference.</p>
        <div className={s.math}>One doctor <b>9 vs 90</b><br/>All other doctors <b>84 vs 84</b></div>
        <p>Read the retraction notice. If a review relies on this trial, flag it for reassessment.</p>
      </> : <>
        <h2>{first.title}</h2>
        <p>{first.paperTitle}</p>
        <p>Check what the record covers and compare it with the version you plan to cite.</p>
      </>}
    <a className={s.evidence} href={first.path} target="_blank" rel="noreferrer">Inspect the evidence <ArrowUpRight size={16} aria-hidden="true"/></a>
    {match.checks.length+match.posts.length>1 && <details>
      <summary>Other records for this ID</summary>
      {[...match.checks,...match.posts].slice(1).map(row=><a key={row.id} href={row.path} target="_blank" rel="noreferrer">{row.title}</a>)}
    </details>}
  </>;
}

export function LibraryDemo({records}:{records:unknown[]}) {
  const [index,setIndex]=useState<Index|null>(null);
  const [load,setLoad]=useState(0);
  const [failed,setFailed]=useState(false);
  const [own,setOwn]=useState(false);
  const [text,setText]=useState("");
  const [checked,setChecked]=useState(false);
  const [onlyMatches,setOnlyMatches]=useState(false);
  const [copy,setCopy]=useState<"ready"|"copied"|"manual">("ready");
  const parsed=useMemo(()=>readReferences(text),[text]);
  const [selected,select]=useState(0);
  const [error,setError]=useState("");
  const [reading,setReading]=useState(false);
  const [handoffError,setHandoffError]=useState(false);
  const panel=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),15000);
    let live=true;
    async function refresh() {
      try {
        const res=await fetch("/api/extension",{credentials:"omit",cache:load ? "reload" : "default",signal:controller.signal});
        if (!res.ok || res.headers.get("X-PubBug-Index")==="partial") throw Error();
        const next=buildIndex(await res.json());
        if (live) setIndex(next);
      } catch {
        if (live) setFailed(true);
      } finally {
        clearTimeout(timeout);
      }
    }
    void refresh();
    return ()=>{live=false;clearTimeout(timeout);controller.abort();};
  },[load]);

  const detected=parsed.ids;
  const ids=own ? checked ? detected : [] : sample;
  const source=index || buildIndex(records);
  const rows=ids.map(id=>matchReferences(source,[id]));
  const matches=rows.filter(row=>row.priority<5);
  const visible=rows.flatMap((row,i)=>!own || !onlyMatches || row.priority<5 ? [i] : []);
  const current=rows[selected];
  const id=ids[selected];
  const report=reviewText(matches,index ? "Public index" : "Sample snapshot");
  async function copyReview() {
    try {
      await navigator.clipboard.writeText(report);
      setCopy("copied");
    } catch {setCopy("manual");}
  }
  function changeList(value:string) {
    setText(value);
    setError("");
    setCopy("ready");
    setOnlyMatches(false);
    setChecked(false);
    setHandoffError(false);
    select(0);
  }
  function handoff() {
    try {
      sessionStorage.setItem("pubbug_screen_handoff",JSON.stringify(ids));
      location.assign("/screen");
    } catch {
      setHandoffError(true);
    }
  }
  function open(i:number) {
    select(i);
    if (window.matchMedia("(max-width: 720px)").matches) {
      panel.current?.focus({preventScroll:true});
      panel.current?.scrollIntoView({block:"start"});
    }
  }
  async function read(file:File) {
    setError("");
    setReading(true);
    try {
      if (file.size>5000000) throw Error("Choose a text export smaller than 5 MB.");
      const content=await file.text();
      changeList(content);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t open the file. Paste your IDs instead.");
    } finally {setReading(false);}
  }
  return <>
    <div className={s.toolbar}>
      <div className={s.switches}>
        <button type="button" aria-pressed={!own} onClick={()=>{setOwn(false);setCopy("ready");setOnlyMatches(false);select(0);}}>Sample library</button>
        <button type="button" aria-pressed={own} onClick={()=>{setOwn(true);setCopy("ready");setOnlyMatches(false);select(0);}}>My references</button>
      </div>
      <span role="status">{index ? "Public index loaded" : failed ? "Live index unavailable" : "Loading public index…"}
        {!index && !own && " · Sample snapshot"}
      </span>
      {failed && <button className="run" onClick={()=>{setFailed(false);setLoad(v=>v+1);}}><RefreshCw size={14} aria-hidden="true"/> Retry</button>}
    </div>
    {own && parsed.skipped.length>0 && <details className={s.skipped}>
      <summary>{parsed.skipped.length} {parsed.skipped.length===1?"reference":"references"} skipped · No supported ID</summary>
      <p>Add a DOI, PMID or arXiv ID in Zotero, then export these items again.</p>
      <ul>{parsed.skipped.slice(0,100).map(({title,entry})=><li key={entry}>{title}</li>)}</ul>
      {parsed.skipped.length>100 && <p>Showing the first 100 skipped titles.</p>}
    </details>}
    {own && !checked ? <form className={s.entry} onSubmit={e=>{
      e.preventDefault();
      if (index && detected.length && detected.length<=100) {setChecked(true);setOnlyMatches(false);select(0);setHandoffError(false);}
    }}>
      <label htmlFor="references">Paste a bibliography or a list of IDs</label>
      <p>In Zotero, select papers and use <b>Export Items</b>. Choose RIS or BibTeX. PubBug looks for a DOI, PMID or arXiv ID in each entry. Titles stay in this tab.</p>
      <textarea id="references" rows={5} value={text} disabled={reading} spellCheck={false} autoCorrect="off" autoCapitalize="off" placeholder="10.1055/a-2870-7457" onChange={e=>changeList(e.target.value)}/>
      <div className="actions">
        <button disabled={!index || reading || !!error || !detected.length || detected.length>100}>Check on this device</button>
        <label className={s.file}><FileUp size={16} aria-hidden="true"/> Choose RIS or BibTeX<input type="file" accept=".ris,.bib,.txt" disabled={reading} onChange={e=>{
          const file=e.target.files?.[0];
          if (file) void read(file);
          e.target.value="";
        }}/></label>
        <span role="status">{reading ? "Reading…" : detected.length+" unique IDs"}{detected.length>100 ? " · Limit 100. Split your list." : text.trim() && !detected.length ? " · Include a DOI, PMID or arXiv ID." : ""}</span>
      </div>
      {error && <p role="alert">{error}</p>}
      {failed && <p>Couldn’t load the index. Your list hasn’t been checked. Retry above.</p>}
    </form> : <div className={s.workspace}>
      <div className={s.collection}>
        <div className={s.heading}>
          <Library size={18} aria-hidden="true"/><span>{ids.length} {own?(ids.length===1?"ID":"IDs"):"references"} · {matches.length} matched</span>
          {own && matches.length>0 && matches.length<rows.length && <button className="run" type="button" onClick={()=>{
            if (!onlyMatches && current && current.priority>=5) select(rows.findIndex(row=>row.priority<5));
            setOnlyMatches(!onlyMatches);
          }}>{onlyMatches?"Show all IDs":"Show matches only"}</button>}
        </div>
        <div className={s.rows}>
          {visible.map(i=>{
            const row=rows[i];
            const rowId=ids[i];
            if (!row || !rowId) return null;
            const example=own ? null : examples[i];
            const paperTitle=(own && parsed.titles.get(rowId.toLowerCase())) || row.checks[0]?.paperTitle || row.posts[0]?.paperTitle;
            return <button className={s.row} type="button" aria-pressed={selected===i} key={rowId} onClick={()=>open(i)}>
              <span>{example?.short || paperTitle || rowId}
                <small>{example ? example.author+" · "+example.year : paperTitle ? rowId : "No title available"}</small>
              </span>
              <span className={s.status} data-priority={row.priority}>{row.label}</span>
            </button>;
          })}
        </div>
        <div className={s.bottom}>{own ? <>
          <button type="button" className="run" onClick={()=>changeList(text)}>Edit list</button>
          <button type="button" className="run" onClick={()=>changeList("")}>Clear list</button>
        </> : <a href="/zotero/sample.ris" download>Download these references (.ris)</a>}
          {report && <button type="button" className="run" onClick={copyReview}>Copy public matches</button>}
          {copy==="copied" && <span role="status">Copied public titles and evidence links.</span>}
          {copy==="manual" && <textarea aria-label="Copy these public matches" readOnly rows={5} value={report} onFocus={e=>e.currentTarget.select()}/>}
        </div>
      </div>
      <div className={s.detail} ref={panel} tabIndex={-1} aria-live="polite">
        {current && id && <>
          <div className={s.kicker}>{own ? current.label : examples[selected]?.author+" · "+current.label}</div>
          <Evidence match={current} key={id}/>
          <small>{id}</small>
          {visible.length>1 && <button className={s.next} onClick={()=>open(visible[(visible.indexOf(selected)+1)%visible.length] ?? selected)}>{selected===visible.at(-1)?"Back to first":"Next reference"} →</button>}
        </>}
      </div>
    </div>}
    <p className={s.note}><LockKeyhole size={15} aria-hidden="true"/> Your list stays in this tab. Opening evidence sends the record ID to PubBug. Matches include AI-assisted work. A paper without a match may never have been checked.</p>
    {current && <div className={s.transfer}>
      <button className="run" onClick={handoff}>Review {own ? "my" : "sample"} IDs in the screener →</button>
      <span>Check OpenAlex for retractions, export a CSV or set up daily monitoring. You choose when to send IDs.</span>
    </div>}
    {handoffError && <p role="alert">This tab couldn’t transfer the IDs. Paste them into the <a href="/screen">screener</a> instead.</p>}
  </>;
}
