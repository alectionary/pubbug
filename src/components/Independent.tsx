"use client";
import { NumericCheck } from "./NumericCheck";
import { useState, useEffect, type ReactNode } from "react";
import type { leads } from "@/lib/checks";
import { count } from "@/lib/participation";
import { Guided } from "./Guided";
import pairs from "../../data/figure7a.json";

const FIGURE_7A_ROWS = pairs.map((values, idx) => ({ rowNum: idx + 2, values }));

export function Independent({check, workbook, children}: {check:typeof leads[number];workbook?:string | undefined;children:ReactNode}) {
  const [savedDraft,restore]=useState("");
  useEffect(()=>{
    const timer = setTimeout(() => {
      try {restore(sessionStorage.getItem("pubbug-private-answer/"+check.slug)||"");} catch {}
    }, 0);
    return () => clearTimeout(timer);
  },[check.slug]);
  return <>
    <article className="card">
      <h2>{check.location}</h2>
      <p>{workbook ? check.steps : "Check the paper, source files, and any corrections; cite what supports or changes your reading."}</p>
      <div className="actions">
        {workbook && <a className="cta" style={{ minHeight: 44 }} href={workbook} onClick={() => count("start")}>Download Figure 7A workbook</a>}
        <a className="run" style={{ minHeight: 44 }} href={check.source} target="_blank" rel="noreferrer" onClick={() => count("start")}>Original paper ↗</a>
      </div>
      {workbook && (
        <details className="disclosure-clean worksheet" style={{ marginTop: 14 }}>
          <summary>Inspect all 51 rows here</summary>
          <div className="disclosure-clean-body" style={{ paddingTop: 12, overflowX: "auto" }}>
            <table>
              <caption>Williams et al. · Figure 7A, source data</caption>
              <thead>
                <tr>
                  <th>Row</th>
                  <th>V</th>
                  <th>W</th>
                  <th>X</th>
                </tr>
              </thead>
              <tbody>
                {FIGURE_7A_ROWS.map((row) => (
                  <tr key={row.rowNum}>
                    <th>{row.rowNum}</th>
                    <td>{row.values[0]}</td>
                    <td>{row.values[1]}</td>
                    <td>{row.values[2]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
          </div>
        </details>
      )}
      {workbook && <NumericCheck id="figure7a" />}
      {savedDraft && (
        <details className="disclosure-clean">
          <summary>Earlier private notes</summary>
          <div className="disclosure-clean-body" style={{ paddingTop: 12 }}>
            <p style={{ marginBottom: 0 }}>{savedDraft}</p>
          </div>
        </details>
      )}
    </article>
    <article className="card">{children}</article>
    <Guided doi={check.doi} location={check.location} source={workbook || check.source}
      kind={check.group==="Figures" ? "figure" : check.group==="Methods" ? "methodology" : check.group==="Data" ? "data" : "statistical"} />
  </>;
}
