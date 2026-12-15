"use client";
import {useEffect,useState} from "react";
import {channel,count} from "@/lib/participation";
import {first,workbook7} from "@/lib/weekly";
import {Invite} from "./Invite";
import styles from "./RowCheck.module.css";

type Mode="compare"|"workbook";
type Row={index:number|null;values:number[]|null;total:number;compare:number;workbook:number;added?:boolean;correct?:boolean};
const options=["Neither pair","V and W only","W and X only","Both pairs"];

export function RowCheck(){
  const [mode,setMode]=useState<Mode>("compare");
  const [row,setRow]=useState<Row>();
  const [busy,wait]=useState(false);
  const [error,warn]=useState("");
  const [generation,advance]=useState(0);
  const [choice,choose]=useState("");
  useEffect(()=>{
    const request=new AbortController();
    setRow(undefined); warn(""); choose("");
    fetch("/api/row?mode="+mode,{signal:request.signal,cache:"no-store"}).then(async res=>{
      if(!res.ok) throw Error();
      const next=await res.json();
      if(!request.signal.aborted) setRow(next);
    }).catch(()=>{if(!request.signal.aborted) warn("Couldn’t load the next row.")});
    return ()=>request.abort();
  },[mode,generation]);
  async function send(){
    if(!row || busy || !choice.trim()) return;
    wait(true); warn("");
    try{
      const res=await fetch("/api/row",{method:"POST",credentials:"omit",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({mode,index:row.index,answer:Number(choice),source:channel()})});
      if(res.status===429) return warn("Please pause for 15 minutes before checking more rows.");
      if(!res.ok) throw Error();
      const result=await res.json();
      if(!result.correct) return warn(mode==="compare"?"Check all three decimal places. Compare V with W, then W with X.":"That differs from our copy. Check the sheet and row, or flag it for review below.");
      setRow({...row,...result});
    }catch{warn("Couldn’t confirm the save. Try again. Each row counts once.")}
    finally{wait(false)}
  }
  const workbook=mode==="workbook";
  const other=workbook?"compare":"workbook";
  return <section className={"card "+styles.task}>
    {!row && !error && <p role="status">Finding an unchecked row…</p>}
    {row && <>
      <div className={styles.line}><strong>{workbook?"Workbook entries":"Pair comparisons"}</strong><span>{row[mode]} of {row.total} rows</span></div>
      <progress value={row[mode]} max={row.total} aria-label="Rows checked"/>
      {row.index===null?<h2>Every row has a check.</h2>:<>
        <h2>Row {row.index+2} · Figure 7A</h2>
        {row.values && <div className={styles.cells}>{row.values.map((n,i)=><div key={i}><small>{"VWX"[i]}{row.index!+2}</small><b>{n.toFixed(3)}</b></div>)}</div>}
        {row.correct?<div role="status">
          <h3>{row.added?"Your check is counted.":"Someone just checked this row too."}</h3>
          <p>{workbook?"Your entry matches the extracted value in V.":row.values![0]===row.values![1]?"Both pairs match at this wavelength.":"W and X match. V and W differ at this wavelength."} {row.total-row[mode]} rows left.</p>
          {row[mode]<row.total && <button onClick={()=>advance(generation+1)}>Check another row →</button>}
        </div>:<form onSubmit={e=>{e.preventDefault();void send()}}>
          {workbook?<label>Open the <a href={workbook7}>original workbook</a>, select Figure 7A and enter the value in V{row.index+2}.
            <input type="number" step="any" inputMode="decimal" required value={choice} onChange={e=>{choose(e.target.value);warn("");count("start")}}/>
          </label>:<fieldset><legend>Which adjacent pairs are exactly equal?</legend>
            {options.map((option,i)=><label key={option}><input type="radio" name="pair" value={i} checked={choice===String(i)} onChange={()=>{choose(String(i));warn("");count("start")}}/>{option}</label>)}
          </fieldset>}
          <button type="submit" disabled={busy || !choice.trim()}>{busy?"Checking…":"Submit anonymous check"}</button>
          <small>Only the row, task and day are saved for a match. A temporary network hash limits retries.</small>
        </form>}
      </>}
      {row[other]<row.total && <button className="run" disabled={busy} onClick={()=>setMode(other)}>{workbook?"Compare on screen":"Check the original workbook"} · {row[other]}/{row.total}</button>}
    </>}
    {error && <p role="alert">{error}</p>}
    {!row && error && <button onClick={()=>advance(generation+1)}>Try again</button>}
    <div className="actions"><a href={"/checks/"+first+"#evidence"}>Explain a discrepancy or submit a full check →</a>
      {(row?.correct || row?.index===null) && <Invite question="Which readings match in Figure 7A?" url="https://pubbug.org/row"/>}</div>
  </section>;
}
