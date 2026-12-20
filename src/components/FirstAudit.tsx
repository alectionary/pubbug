"use client";
import { NumericCheck } from "./NumericCheck";
import { count as track } from "@/lib/participation";
import { Trace } from "./Trace";
import { WatchButton } from "./WatchButton";
import { useState } from "react";
import rows from "../../data/figure1g.json";
import { Guided } from "./Guided";

const energy = ([c = 0, , e = 0]: number[]) => c - e;
const intensity = ([, d = 0, , f = 0]: number[]) => d - f;
const firstRow: number[] = rows[0] ?? [0, 0, 0, 0];
const counts = (difference: (row: number[]) => number) =>
  rows.filter(row => Math.abs(difference(row) - difference(firstRow)) < 0.000001).length;
const sample = (i: number) => "row " + (i + 2) + " (C, D, E, F) = " + (rows[i] ?? []).join(", ");

const predictions = [
  { id: "constant", label: "Yes, constant shift" },
  { id: "varies", label: "No, the gap varies" },
] as const;

export function FirstAudit(props: { doi: string; location: string; source: string }) {
  const [index, select] = useState(0);
  const [guess, setGuess] = useState<string>();
  const [revealed, setRevealed] = useState(false);
  const row = rows[index] ?? firstRow;
  const excerpt = "Figure 1G, " + sample(0) + (index ? "; " + sample(index) : "") + ". Compared rows 2 to 502 with PubBug's guided worksheet.";
  function reveal(choice?: string) {
    track("start");
    if (choice) setGuess(choice);
    setRevealed(true);
  }
  return (
    <>
      <article className="card worksheet">
        <h2>Test the two spectra yourself</h2>
        <p>Slide through the {rows.length} paired rows from Figure 1G and inspect the difference between La-Cu HS and Cu HS before revealing the full-table check.</p>
        <table>
          <caption>Figure 1G · Spreadsheet row {index + 2}</caption>
          <thead><tr><th>Sample</th><th>Energy (eV)</th><th>Intensity</th></tr></thead>
          <tbody>
            <tr><th scope="row">La-Cu HS</th><td>{(row[0] ?? 0).toFixed(2)}</td><td>{row[1] ?? 0}</td></tr>
            <tr><th scope="row">Cu HS</th><td>{(row[2] ?? 0).toFixed(2)}</td><td>{row[3] ?? 0}</td></tr>
            <tr><th scope="row">Difference</th><td>{energy(row).toFixed(2)}</td><td>{Number(intensity(row).toFixed(6))}</td></tr>
          </tbody>
        </table>
        <label>Explore row {index + 2}
          <input type="range" min={2} max={rows.length + 1} value={index + 2} onChange={e => {track("start"); select(Number(e.target.value) - 2);}} />
        </label>
        {!revealed ? (
          <div className="prediction-prompt" style={{ marginTop: 18 }}>
            <p><strong>Do the two columns differ by a constant shift?</strong></p>
            <div className="actions">
              {predictions.map(item => (
                <button key={item.id} type="button" className="run" onClick={() => reveal(item.label)}>
                  {item.label}
                </button>
              ))}
              <button type="button" className="cta" onClick={() => reveal()}>
                Check the data
              </button>
            </div>
          </div>
        ) : (
          <div role="status" style={{ marginTop: 18 }}>
            {guess && <p>You guessed: <b>{guess}</b>.</p>}
            <p><b>{counts(energy)} of {rows.length} energy gaps</b> match the first difference ({energy(firstRow).toFixed(2)} eV). The intensity difference is {Math.round(intensity(firstRow)).toLocaleString("en-US")} counts across {counts(intensity)} rows. Both comparisons use a tolerance of 0.000001 in the column&apos;s units.</p>
            <Trace rows={rows}/>
            <p>Compare the figure legend with the <a href={"https://doi.org/"+props.doi} target="_blank" rel="noreferrer">methods and corrections</a>. Are the spectra shifted for display? What would distinguish a plotting convention from a shared source trace?</p>
            <div className="actions">
              <a href={props.source}>Download workbook</a>
              <a href="#evidence">Add a source check</a>
              <WatchButton doi={props.doi} title="Figure 1G spectra · Feng et al., Nature Communications (2024)" />
            </div>
          </div>
        )}
      </article>
      <NumericCheck id="figure1g"/>
      <Guided {...props} kind="data" sample={excerpt} />
    </>
  );
}
