"use client";
import { useMemo, useState } from "react";
import { count } from "@/lib/participation";
import { compareRows, type Trace } from "@/lib/traces";

export function TraceReplay({ trace }: {trace: Trace}) {
  const [pair, select] = useState(trace.pairs[0]!);
  const [shift, move] = useState(0);
  const [index, seek] = useState(0);
  const [active, show] = useState(false);
  const rows = useMemo(() => active ? compareRows(trace,pair,shift) : [], [active,trace,pair,shift]);
  const [x,y] = pair.split("/");
  const point = rows[index];
  const peak = Math.max(0,...rows.map(r=>r.difference));
  const exact = trace.scale === "1" && trace.offset === "0";
  const formula = exact ? x : trace.scale+" × "+x+(Number(trace.offset) ? " + ("+trace.offset+")" : "");
  return <section className="card" id="replay" style={{overflowWrap:"anywhere"}}>
    <h2 style={{marginTop:0}}>Compare the original readings</h2>
    <p>{trace.sheet} · Rows {trace.start}–{trace.start+trace.values[x!]!.length-1} · {trace.pairs.length} column {trace.pairs.length===1?"pair":"pairs"}</p>
    <p>Compare {y} with {formula}. {Number(trace.limit) ? "Allowed absolute difference: "+trace.limit+"." : "Values must match exactly."}</p>
    {!active ? <button className="run" onClick={()=>{show(true); count("replay");}}>Run comparison</button> : <>
      <div className="actions">
        {trace.pairs.length>1 && <label>Columns <select value={pair} onChange={e=>{select(e.target.value);seek(0);}}>{trace.pairs.map(p=><option key={p}>{p}</option>)}</select></label>}
        <button className="cta" aria-pressed={shift===1} onClick={()=>{if(!shift) count("control"); move(shift?0:1);seek(0);}}>{shift?"Restore alignment":"Shift "+x+" by one row"}</button>
      </div>
      <p aria-live="polite"><strong>{rows.filter(r=>r.matches).length} of {rows.length} pairs match{Number(trace.limit)?" within tolerance":""}.</strong> Largest difference {peak.toPrecision(4)}. {shift?"Control comparison excludes the final row.":"Shift one column to test whether alignment matters."}</p>
      <svg viewBox="0 0 600 78" role="img" aria-label="Absolute differences by row, scaled to the largest difference">
        <path d="M0 70H600" stroke="currentColor" opacity=".3"/>
        <polyline stroke="currentColor" fill="none" strokeWidth="2" points={rows.map((r,i)=>[i*598/(rows.length-1)+1,70-r.difference/(peak||1)*62].join(",")).join(" ")}/>
        <line x1={index*598/(rows.length-1)+1} x2={index*598/(rows.length-1)+1} y1="0" y2="78" stroke="#dc6835" strokeWidth="3"/>
      </svg>
      <label>Inspect a row<input style={{width:"100%"}} type="range" min="0" max={rows.length-1} value={index} onChange={e=>seek(Number(e.target.value))}/></label>
      {point && <p><code>{x}{point.row+shift} = {point.source}</code> · <code>{y}{point.row} = {point.raw}</code> · Difference {point.difference}</p>}
      <p>A match describes the stored numbers. It cannot establish why they match or whether a conclusion changes.</p>
      <a href="#review">Report an independent check or challenge ↓</a>
    </>}
    <details><summary>Source and verification</summary>
      <p>Selected stored cells from the <a href={trace.url}>publisher workbook</a>. Formulas were not recalculated. Download and check the original independently before reporting a reproduction.</p>
      <p>SHA-256 <code>{trace.sha256}</code></p>
    </details>
  </section>;
}
