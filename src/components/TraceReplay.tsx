"use client";
import { useMemo, useState } from "react";
import { TraceOverlay } from "./TraceOverlay";
import { count } from "@/lib/participation";
import { compareRows, type Trace } from "@/lib/traces";

export function TraceReplay({ trace }: {trace: Trace}) {
  const [pair, select] = useState(trace.pairs[0] ?? "");
  const [shift, move] = useState(0);
  const [index, seek] = useState(0);
  const [verification, verify] = useState("");
  const [active, show] = useState(false);
  const rows = useMemo(() => active ? compareRows(trace,pair,shift) : [], [active,trace,pair,shift]);
  const [x="",y=""] = pair.split("/");
  const point = rows[index];
  const peak = Math.max(0,...rows.map(r=>r.difference));
  const exact = trace.scale === "1" && trace.offset === "0";
  const formula = exact ? x : trace.scale+" × "+x+(Number(trace.offset) ? " + ("+trace.offset+")" : "");
  return <section className="card" id="replay" style={{overflowWrap:"anywhere"}}>
    <h2 style={{marginTop:0}}>{trace.pdf ? "Compare the plotted coordinates" : "Compare the original readings"}</h2>
    <p>{trace.sheet} · {trace.pdf ? "Vertices" : "Rows"} {trace.start}–{trace.start+(trace.values[x]?.length ?? 0)-1} · {trace.pairs.length} column {trace.pairs.length===1?"pair":"pairs"}</p>
    {trace.pdf && <p>A and B are PDF vertical coordinates in points, not instrument readings. The offset is fitted to these paths and the tolerance describes their observed separation.</p>}
    <p>Compare {y} with {formula}. {Number(trace.limit) ? "Allowed absolute difference: "+trace.limit+"." : "Values must match exactly."}</p>
    {!active ? <button className="run" onClick={()=>{show(true); count("replay");}}>Run comparison</button> : <>
      <div className="actions">
        {trace.pairs.length>1 && <label>Columns <select value={pair} onChange={e=>{select(e.target.value);seek(0);}}>{trace.pairs.map(p=><option key={p}>{p}</option>)}</select></label>}
        <button className="cta" aria-pressed={shift===1} onClick={()=>{if(!shift) count("control"); move(shift?0:1);seek(0);}}>{shift?"Restore alignment":"Shift "+x+" by one "+(trace.pdf?"vertex":"row")}</button>
      </div>
      <p aria-live="polite"><strong>{rows.filter(r=>r.matches).length} of {rows.length} pairs match{Number(trace.limit)?" within tolerance":""}.</strong> Largest difference {peak.toPrecision(4)}. {shift?"Control comparison excludes the final row.":"Shift one column to test whether alignment matters."}</p>
      <TraceOverlay key={pair+shift} trace={trace} pair={pair} shift={shift}/>
      <p>Absolute difference by {trace.pdf?"vertex":"row"} · 0 to {peak.toPrecision(4)}</p>
      <svg style={{width:"100%"}} viewBox="0 0 600 78" role="img" aria-label="Absolute differences by row, scaled to the largest difference">
        <path d="M0 70H600" stroke="currentColor" opacity=".3"/>
        <polyline stroke="currentColor" fill="none" strokeWidth="2" points={rows.map((r,i)=>[i*598/(rows.length-1)+1,70-r.difference/(peak||1)*62].join(",")).join(" ")}/>
        <line x1={index*598/(rows.length-1)+1} x2={index*598/(rows.length-1)+1} y1="0" y2="78" stroke="#dc6835" strokeWidth="3"/>
      </svg>
      <label>Inspect a {trace.pdf?"vertex":"row"}<input style={{width:"100%"}} type="range" min="0" max={rows.length-1} value={index} onChange={e=>seek(Number(e.target.value))}/></label>
      {point && <p><code>{x}{point.row+shift} = {point.source}</code> · <code>{y}{point.row} = {point.raw}</code> · Difference {point.difference}</p>}
      <p>A match describes the selected numbers. It cannot establish why they match or whether a conclusion changes.</p>
      <a href="#review">Report an independent check or challenge ↓</a>
    </>}
    <details><summary>Source and verification</summary>
      <p>{trace.pdf ? <>Vertices from the <a href={trace.url}>archived paper PDF</a>, in drawing order at matching horizontal positions.</> : <>Selected stored cells from the <a href={trace.url}>publisher workbook</a>. Formulas were not recalculated.</>} Download and check the original independently before reporting a reproduction.</p>
      <p>SHA-256 <code>{trace.sha256}</code></p>
      <label>Check your copy locally <input type="file" onChange={async e=>{
        const file=e.target.files?.[0];
        if(!file || file.size>50000000){verify("Select a source file of up to 50 MB.");return;}
        const input=e.currentTarget;
        verify("Checking file…");
        try{
          const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer()));
          if(input.files?.[0]!==file)return;
          verify(Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("")===trace.sha256 ? "Identical file. This verifies the version only." : "Different file. Check for an updated version before comparing.");
        }catch{verify("File could not be checked.");}
      }}/></label>
      <p role="status">{verification}</p>
    </details>
  </section>;
}
