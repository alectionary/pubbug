"use client";
import { count as track } from "@/lib/participation";
import { useEffect, useState } from "react";
import rows from "../../data/figure1g.json";

export function Trace() {
  const [offset, set] = useState(0);
  const [done, save] = useState(false);
  useEffect(() => {
    try {
      save(localStorage.getItem("figure1g") === "done");
    } catch {}
  }, []);
  const matches = rows.filter(
    ([, a, , b]) => Math.abs(a - b - offset) < 0.000001,
  ).length;
  const min = Math.min(...rows.map((r) => r[3])),
    max = Math.max(...rows.map((r) => r[1]));
  const line = (i: number, shift: number) =>
    rows
      .map((r, j) =>
        [j * 1.2, 175 - (160 * (r[i] + shift - min)) / (max - min)].join(","),
      )
      .join(" ");
  function move(value: number) {
    track("start");
    set(value);
    if (rows.every(([, a, , b]) => Math.abs(a - b - value) < 0.000001)) {
      track("finish");
      save(true);
      try {
        localStorage.setItem("figure1g", "done");
      } catch {}
    }
  }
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
      <label>
        Intensity offset in counts
        <input
          type="range"
          min="0"
          max="260000"
          step="1000"
          value={offset}
          onChange={(e) => move(+e.target.value)}
        />
      </label>
      <div>
        <button onClick={() => move(Math.round(rows[0][1] - rows[0][3]))}>
          Use first row’s offset
        </button>
        <button onClick={() => move(0)}>Reset</button>
      </div>
      <output aria-live="polite">{matches} / 501 rows match</output>
      {matches === 501 ? (
        <p>
          The same offset works for every intensity pair. What does the paper
          say about how these curves were processed?
        </p>
      ) : (
        <p>
          Slide the orange line onto the blue one. Can a single offset align
          both traces?
        </p>
      )}
      {done && <small>Practice complete · <a style={{color:"inherit"}} href="/start">Check the energy columns and contribute →</a> · <a style={{color:"inherit"}} href="/row">Check one row anonymously →</a></small>}
    </section>
  );
}
