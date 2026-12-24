"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Reading, replay } from "@/lib/domain/spectra";
import { Copy } from "./Submit";
import s from "./Spectra.module.css";

const subscribeToHydration = () => () => undefined;
const format = (n:number) => n.toLocaleString("en-US");
const coordinate = (r:Reading) => `Day ${r.day} · ${r.col}${r.row}`;
const offset = (n:number) => (n>0?"+":"")+n.toFixed(11);
const paper = "https://doi.org/10.1099/acmi.0.001097.v3";

function Results({result}:{result:ReturnType<typeof replay>}) {
  const {total,misses,sample,shifted}=result;
  const totals = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    totals.current?.focus({preventScroll:true});
    totals.current?.scrollIntoView({block:"start",behavior:"instant"});
  },[]);
  const [picked,setPicked]=useState("Day 3 · C3");
  const choices = [...sample,...misses.filter(r=>!sample.includes(r))];
  const cell = choices.find(r=>coordinate(r)===picked) ?? choices[0];
  if (!cell) return <p role="alert">No readings available.</p>;
  const actual = cell.reading-cell.first;
  const delta = Math.abs(actual-cell.expected);
  const hits = format(total-misses.length);
  const count = format(total);
  const evidence = [
    "Rice straw spectra · Senadheera et al. · "+paper,
    `FTIR (t=${cell.day}), ${cell.col}${cell.row} − B${cell.row} = ${cell.reading} − ${cell.first} ≈ ${offset(actual)}. Blacklight’s sequence predicts ${offset(cell.expected)}.`,
    `PubBug’s extract · ${hits} of ${count} offsets matched within 0.000000005. Starting one draw later, ${format(shifted)} matched. This comparison cannot establish how the values arose.`,
    "https://pubbug.org/investigations/blacklight#PMC13166171"
  ].join("\n");
  return <>
    <div ref={totals} tabIndex={-1} role="status" className={s.totals}>
      <div><span>Blacklight’s sequence</span><strong>{hits} of {count}</strong></div>
      <div><span>One draw later</span><strong>{format(shifted)} of {count}</strong></div>
    </div>
    <p>On each day the first predicted offset is the same. Compare cell C3 across days, or inspect any of the {misses.length} misses.</p>
    <label>Workbook cell
      <select value={picked} onChange={event=>setPicked(event.target.value)}>
        <optgroup label="Compare the first offset">{sample.map(r=><option key={coordinate(r)} value={coordinate(r)}>{coordinate(r)} · {misses.includes(r)?"Miss":"Match"}</option>)}</optgroup>
        <optgroup label="Other misses">{choices.slice(sample.length).map(r=><option key={coordinate(r)}>{coordinate(r)}</option>)}</optgroup>
      </select>
    </label>
    <div aria-live="polite">
      <div className={s.calc}>
        <span>{cell.col}{cell.row} − B{cell.row}</span><b>{cell.reading} − {cell.first}</b>
        <span>Observed offset</span><b>{offset(actual)}</b>
        <span>Predicted offset</span><b>{offset(cell.expected)}</b>
        <span>Absolute gap</span><b>{delta<1e-11?"< 0.00000000001":delta.toFixed(11)}</b>
      </div>
      <p className={s.reason}><strong>{misses.includes(cell)?"Outside":"Within"} tolerance</strong> · {cell.row===2 || cell.row===7470 ? "This is an endpoint." : misses.includes(cell) && delta < 1.4e-8 ? "Rounding could explain this small gap." : "We allowed a gap of 0.000000005."}</p>
    </div>
    <Copy key={picked} label="Copy cell and sources" value={evidence}/>
  </>;
}

export function Spectra({source}:{source:string}) {
  const ready = useSyncExternalStore(subscribeToHydration,()=>true,()=>false);
  const [state,setState]=useState<"ready"|"busy"|"failed"|ReturnType<typeof replay>>("ready");
  async function run(){
    setState("busy");
    try {
      const [{verifyExtract,extract},{gunzipSync}] = await Promise.all([import("@/lib/domain/spectra"),import("fflate")]);
      const response = await fetch(extract,{signal:AbortSignal.timeout(15000)});
      if (!response.ok) throw new Error("Missing file");
      const data = new Uint8Array(await response.arrayBuffer());
      setState(await verifyExtract(new Uint8Array(gunzipSync(data))));
    } catch {
      setState("failed");
    }
  }
  return <div className={s.box} role="region" aria-label="Rice straw calculation">
    {typeof state==="string" ? <>
      <button type="button" disabled={!ready || state==="busy"} onClick={run}>{!ready?"Loading calculation…":state==="busy"?"Checking the readings…":state==="failed"?"Try again":"Recheck 59,744 offsets"}</button>
      {state==="failed" ? <p role="alert">We couldn’t verify the readings. Try again or use the original workbook and Python script below.</p> :
      <p>Run Blacklight’s sequence and a control in your browser using a 570 KB extract from four sheets.</p>}
    </> : <Results result={state}/>}
    <details>
      <summary>Check the source data</summary>
      <p>We extracted columns B–D, rows 2–7470 from the four FTIR sheets in <a href={source}>the original workbook</a> by <a href={paper}>Senadheera et al.</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>). Your browser verifies the <a href="/spectra.csv.gz" download>compressed CSV</a> against our saved checksum after decompression.</p>
      <p>To rebuild the extract, save the workbook as <code>0</code> beside <a href="/replay-blacklight.py" download>the script</a>. With NumPy and openpyxl installed, run <code>python3 replay-blacklight.py --spectra</code>. It verifies the original workbook and writes <code>spectra.csv.gz</code>.</p>
    </details>
  </div>;
}
