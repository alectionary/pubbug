"use client";
import { useState } from "react";
import rows from "../../data/figure1g.json";

export function Trace() {
  const [aligned,align] = useState(false);
  const first = rows[0];
  const gap = first ? (first[1] ?? 0) - (first[3] ?? 0) : 0;
  const offset = aligned ? gap : 0;
  const min = Math.min(...rows.map((r) => r[3] ?? 0)),
    max = Math.max(...rows.map((r) => r[1] ?? 0));
  const line = (i: number, shift: number) =>
    rows
      .map((r, j) =>
        [j * 1.2, 175 - (160 * ((r[i] ?? 0) + shift - min)) / (max - min)].join(","),
      )
      .join(" ");
  return (
    <section className="trace">
      <div>
        <b>Figure 1G</b>
        <span>501 paired rows</span>
      </div>
      <svg
        viewBox="0 0 600 190"
        role="img"
        aria-label="Intensity by spreadsheet row for La-Cu HS and adjusted Cu HS"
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
      </svg>
      <div>
        <span style={{ color: "#90b5ff" }}>La-Cu HS</span>
        <span style={{ color: "#ffbf70" }}>
          Cu HS + {offset.toLocaleString("en-US")}
        </span>
      </div>
      <p>Intensity in counts by spreadsheet row, from row 2 to row 502. The two samples have different energy coordinates.</p>
      <button type="button" aria-pressed={aligned} onClick={()=>align(!aligned)}>
        {aligned ? "Show original intensities" : "Overlay after correcting for the offset"}
      </button>
      {aligned && <p>Adding {gap.toLocaleString("en-US")} counts to Cu HS aligns the traces by row. This does not align the energy axes.</p>}
    </section>
  );
}
