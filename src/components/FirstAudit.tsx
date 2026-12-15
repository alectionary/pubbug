"use client";
import { NumericCheck } from "./NumericCheck";
import { count as track } from "@/lib/participation";
import { useEffect, useState } from "react";
import rows from "../../data/figure1g.json";
import { Guided, checkDraftKey } from "./Guided";

const energy = ([c, , e]: number[]) => c - e;
const intensity = ([, d, , f]: number[]) => d - f;
const counts = (difference: (row: number[]) => number) =>
  rows.filter(row => Math.abs(difference(row) - difference(rows[0])) < 0.000001).length;

export function FirstAudit(props: { doi: string; location: string; source: string }) {
  const [index, select] = useState(0);
  const [tested, test] = useState(false);
  useEffect(() => {
    try {
      if (sessionStorage.getItem(checkDraftKey(props.doi, props.location))) test(true);
    } catch {}
  }, [props.doi, props.location]);
  const row = rows[index];
  const sample = (i: number) => "row " + (i + 2) + " (C, D, E, F) = " + rows[i].join(", ");
  const excerpt = "Figure 1G, " + sample(0) + (index ? "; " + sample(index) : "") + ". Compared rows 2–502 with PubBug’s guided worksheet.";
  return (
    <>
      <NumericCheck id="figure1g"/>
      <article className="card worksheet">
        <h2>1. Compare two readings</h2>
        <p>Figure 1G shows two samples. Subtract the second sample from the first to measure the gap in energy and intensity.</p>
        <table>
          <caption>Figure 1G · Spreadsheet row {index + 2}</caption>
          <thead><tr><th>Sample</th><th>Energy (eV)</th><th>Intensity</th></tr></thead>
          <tbody>
            <tr><th scope="row">La-Cu HS</th><td>{row[0].toFixed(2)}</td><td>{row[1]}</td></tr>
            <tr><th scope="row">Cu HS</th><td>{row[2].toFixed(2)}</td><td>{row[3]}</td></tr>
            <tr><th scope="row">Difference</th><td>{energy(row).toFixed(2)}</td><td>{Number(intensity(row).toFixed(6))}</td></tr>
          </tbody>
        </table>
        <label>Explore row {index + 2}
          <input type="range" min={2} max={rows.length + 1} value={index + 2} onChange={e => {track("start"); select(Number(e.target.value) - 2);}} />
        </label>
        <div className="actions">
          {tested ? <a className="cta" href="#evidence">Write your check ↓</a> :
            <button type="button" onClick={() => {
              track("start");
              test(true);
              track("finish");
              requestAnimationFrame(() => document.getElementById("pattern")?.focus());
            }}>Test all {rows.length} rows ↓</button>}
          <a href={props.source}>Download workbook</a>
        </div>
      </article>
      {tested && <>
        <article className="card" id="pattern" tabIndex={-1}>
          <h2>2. Check the pattern</h2>
          <p><b>{counts(energy)} of {rows.length} energy gaps</b> match row 2 ({energy(rows[0]).toFixed(2)} eV). The intensity gap is also constant across {counts(intensity)} rows ({Math.round(intensity(rows[0])).toLocaleString("en-US")} counts).</p>
          <p>We compared C − E and D − F separately, within 0.000001 of the first difference. This tells us how the values line up. It cannot explain why.</p>
          <p>Check another row in the workbook. Does the <a target="_blank" rel="noreferrer" href={"https://doi.org/" + props.doi}>paper ↗</a> describe calibration or shifting curves for display? Look for corrections too.</p>
        <a href="/row">Prefer a smaller task? Check one row of another paper anonymously →</a>
        </article>
        <Guided {...props} kind="data" sample={excerpt} />
      </>}
    </>
  );
}
