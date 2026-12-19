"use client";
import { useState } from "react";

export function Trace({rows, index}: {rows: number[][]; index?:number}) {
  const [aligned,align] = useState(false);
  const first = rows[0];
  const gap = first ? (first[1] ?? 0) - (first[3] ?? 0) : 0;
  const offset = aligned ? gap : 0;
  const values = rows.flatMap(row => [row[1] ?? 0, row[3] ?? 0, (row[3] ?? 0) + gap]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const matches = rows.filter(row => Math.abs((row[1] ?? 0)-(row[3] ?? 0)-gap) < 1e-6).length;
  const line = (i: number, shift: number) =>
    rows
      .map((r, j) =>
        [j * 600 / Math.max(1,rows.length-1), 175 - (160 * ((r[i] ?? 0) + shift - min)) / (max - min || 1)].join(","),
      )
      .join(" ");
  return (
    <section className="trace">
      <div>
        <b>Figure 1G</b>
        <span>{rows.length} paired rows</span>
      </div>
      <svg
        viewBox="0 0 600 190"
        role="img"
        aria-label={aligned ? "Intensity by row with the first-row offset applied to Cu HS" : "Original intensity by row for La-Cu HS and Cu HS"}
      >
        {[15, 55, 95, 135, 175].map((y) => (
          <path key={y} d={"M0 " + y + " H600"} stroke="#303b50" />
        ))}
        <polyline
          points={line(1, 0)}
          fill="none"
          stroke="#90b5ff"
          strokeWidth="4"
        />
        <polyline
          points={line(3, offset)}
          fill="none"
          stroke="#ffbf70"
          strokeWidth="2"
        />
        {index !== undefined && <path
          d={"M" + (index * 600 / Math.max(1,rows.length-1)) + " 8v174"}
          stroke="#fff" strokeWidth="2" strokeDasharray="5 4"
        />}
      </svg>
      <div>
        <span style={{ color: "#90b5ff" }}>La-Cu HS</span>
        <span style={{ color: "#ffbf70" }}>
          Cu HS{aligned ? " + " + offset.toLocaleString("en-US") : ""}
        </span>
      </div>
      <p>Intensity in counts by spreadsheet row, from row 2 to row {rows.length + 1}. The two samples have different energy coordinates.</p>
      <button type="button" aria-pressed={aligned} onClick={()=>align(!aligned)}>
        {aligned ? "Show original intensities" : "Overlay with the intensity offset applied"}
      </button>
      {aligned && <p>Adding {gap.toLocaleString("en-US")} counts to Cu HS aligns {matches} of {rows.length} intensities by row. The energy axes are unchanged.</p>}
    </section>
  );
}
