"use client";
import { NumericCheck } from "./NumericCheck";
import { useState, useEffect, type ReactNode } from "react";
import type { leads } from "@/lib/checks";
import { count } from "@/lib/participation";
import { Guided } from "./Guided";
import pairs from "../../data/figure7a.json";

export function Independent({check, workbook, children}: {check:typeof leads[number];workbook?:string;children:ReactNode}) {
  const [answer, write] = useState("");
  const [revealed, reveal] = useState(false);
  const [saved, save] = useState(false);
  const key = "pubbug-private-answer/" + check.slug;
  useEffect(() => {
    try {
      write(sessionStorage.getItem(key) || "");
      save(true);
    } catch {}
  }, [key]);
  const matches = pairs.filter(([,a,b]) => a===b).length;
  return <>
    <article className="card">
      <h2>{check.location}</h2>
      {workbook && <p><a className="cta" href="/row">Check one row without an account →</a></p>}
      <p>{workbook ? "Open Figure 7A and compare columns W and X in rows 2–52, one row per wavelength. How many pairs are exactly equal? Use V and W as a control." : "Check the source before reading other answers. Record the values or labels, your method and one alternative explanation. Look for published corrections."}</p>
      <div className="actions">
        {workbook && <a className="cta" href={workbook} onClick={() => count("start")}>Download Figure 7A workbook</a>}
        <a className="run" href={check.source} target="_blank" rel="noreferrer" onClick={() => count("start")}>Original paper ↗</a>
      </div>
      {workbook && <details className="worksheet"><summary>Inspect all 51 rows here</summary>
        <table><caption>Williams et al. · Figure 7A, source data</caption>
        <thead><tr><th>Row</th><th>V</th><th>W</th><th>X</th></tr></thead>
        <tbody>{pairs.map((r,i) => <tr key={i}><th>{i+2}</th>{r.map((v,j) => <td key={j}>{v}</td>)}</tr>)}</tbody></table>
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></details>}
      {workbook && <NumericCheck id="figure7a"/>}
      <label>Your independent answer
        <textarea maxLength={2000} value={answer} readOnly={revealed} onChange={e => {
          write(e.target.value);
          count("start");
          try { sessionStorage.setItem(key,e.target.value); } catch { save(false); }
        }} placeholder="I checked… My result was… What I still need to know is…" />
      </label>
      <small>{saved ? "Private in this tab. " : "Keep a copy before leaving. "}Revealing results does not submit your answer.</small>
      {!revealed && <div className="actions">
        <button disabled={!answer.trim()} onClick={() => {
          reveal(true);
          count("finish");
          requestAnimationFrame(() => document.getElementById("comparison")?.focus());
        }}>Compare my answer ↓</button>
        {answer && <button className="run" onClick={() => {write("");try {sessionStorage.removeItem(key);} catch {}}}>Clear answer</button>}
      </div>}
    </article>
    {revealed && <>
      <article className="card" tabIndex={-1} id="comparison">
        {workbook && <p><strong>{matches} of {pairs.length} pairs match.</strong> In the control, {pairs.filter(([a,b])=>a!==b).length} of {pairs.length} pairs differ. A match alone cannot explain why the columns agree.</p>}
        {children}
      </article>
      <Guided doi={check.doi} location={check.location} source={workbook || check.source}
        initialReasoning={answer} kind={check.group==="Figures" ? "figure" : check.group==="Methods" ? "methodology" : check.group==="Data" ? "data" : "statistical"} />
    </>}
  </>;
}
