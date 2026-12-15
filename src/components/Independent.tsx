"use client";
import { NumericCheck } from "./NumericCheck";
import { useState, useEffect, type ReactNode } from "react";
import type { leads } from "@/lib/checks";
import { count } from "@/lib/participation";
import { Guided } from "./Guided";
import pairs from "../../data/figure7a.json";

export function Independent({check, workbook, children}: {check:typeof leads[number];workbook?:string;children:ReactNode}) {
  const [savedDraft,restore]=useState("");
  useEffect(()=>{
    try {restore(sessionStorage.getItem("pubbug-private-answer/"+check.slug)||"");} catch {}
  },[check.slug]);
  return <>
    <article className="card">
      <h2>{check.location}</h2>
      <p>{workbook ? check.steps : "Check the paper, its source files and any corrections. Cite what supports or changes your interpretation."}</p>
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
      {savedDraft && <details><summary>Earlier private notes</summary><p>{savedDraft}</p></details>}
    </article>
    <article className="card">{children}</article>
    <Guided doi={check.doi} location={check.location} source={workbook || check.source}
      kind={check.group==="Figures" ? "figure" : check.group==="Methods" ? "methodology" : check.group==="Data" ? "data" : "statistical"} />
  </>;
}
