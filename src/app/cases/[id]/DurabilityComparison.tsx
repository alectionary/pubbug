"use client";

import { useMemo, useState } from "react";
import s from "./DurabilityComparison.module.css";

type Reading = { hour: number; higher: number; lower: number };
const firstRow = 3;
const example = 288 - firstRow;
const format = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Plot({ rows, field, ticks, selected, x }: {
  rows: Reading[];
  field: "higher" | "lower";
  ticks: [number, number, number];
  selected: Reading;
  x: (hour: number) => number;
}) {
  const y = (value: number) => 50 - ((value - ticks[1]) / (ticks[2] - ticks[0])) * 80;
  return (
    <div className={s[field]}>
      <div className={s.label}>
        <strong>{field === "higher" ? "2,000" : "1,000"} mA/cm² curve</strong>
        <span>{format.format(selected[field])}</span>
      </div>
      <div className={s.plot}>
        {ticks.map((tick) => (
          <span key={tick} className={s.grid} style={{ top: y(tick) + "%" }}>{tick.toLocaleString("en-US")}</span>
        ))}
        <svg viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline
            points={rows.map((r) => (x(r.hour) * 6).toFixed(2) + "," + y(r[field]).toFixed(3)).join(" ")}
            vectorEffect="non-scaling-stroke" fill="none" stroke="currentColor"
            strokeWidth={rows.length > 100 ? 1.6 : 2.5} strokeLinejoin="round"
          />
        </svg>
        <span className={s.cursor} style={{ left: x(selected.hour) + "%" }}>
          <span style={{ top: y(selected[field]) + "%" }} />
        </span>
      </div>
    </div>
  );
}

export function DurabilityComparison({ readings }: { readings: Reading[] }) {
  const [detail, setDetail] = useState(true);
  const [index, select] = useState(example);
  const csv = useMemo(() => {
    const lines = readings.map((r, i) => [i + firstRow, r.hour.toFixed(5), r.higher.toFixed(5), r.lower.toFixed(5)].join(","));
    const header = "Figure 6e row,Time in hours (A and D),2000 mA/cm² (B),1000 mA/cm² (E)";
    return "data:text/csv;charset=utf-8," + encodeURIComponent([header, ...lines].join("\r\n"));
  }, [readings]);
  const selected = readings[index];
  if (!selected) return null;
  const start = detail ? 80 : 0;
  const end = detail ? 88 : 100;
  const x = (hour: number) => 100 * (hour - start) / (end - start);
  const rows = readings.filter((r) => r.hour >= start && r.hour <= end);
  const first = readings.findIndex((r) => r.hour >= start);
  const last = first + rows.length - 1;
  const row = index + firstRow;
  function selectTime(element: HTMLDivElement, clientX: number) {
    const box = element.getBoundingClientRect();
    const hour = start + (clientX - box.left) / box.width * (end - start);
    const closest = rows.reduce((a, b) => Math.abs(a.hour - hour) < Math.abs(b.hour - hour) ? a : b);
    select(readings.indexOf(closest));
  }
  const calculated = selected.higher / 2.16 + 78.55825;
  const gap = Math.abs(calculated - selected.lower);
  const time = format.format(selected.hour);
  const description = time + " hours, " + format.format(selected.higher) + " and " + format.format(selected.lower) + " milliamps per square centimetre";
  return (
    <figure id="walkthrough" className={s.figure} aria-label="Figure 6e current density comparison">
      <div className={s.header}>
        <strong>Figure 6e · Current density</strong>
        <div className={s.switcher} role="group" aria-label="Time range">
          <button type="button" aria-pressed={detail} onClick={() => { setDetail(true); select(example); }}>Hours 80 to 88</button>
          <button type="button" aria-pressed={!detail} onClick={() => setDetail(false)}>All 100 hours</button>
        </div>
      </div>
      <div className={s.charts}>
        <Plot rows={rows} selected={selected} x={x} field="higher" ticks={detail ? [1740, 1800, 1860] : [1600, 1800, 2000]} />
        <Plot rows={rows} selected={selected} x={x} field="lower" ticks={detail ? [880, 910, 940] : [800, 900, 1000]} />
        <div className={s.axis} aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => <span key={i} style={{left: 25 * i + "%"}}>{start + i * (end - start) / 4}h</span>)}
        </div>
        <div className={s.hit} aria-hidden="true"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            selectTime(e.currentTarget, e.clientX);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) selectTime(e.currentTarget, e.clientX);
          }}
        />
      </div>
      <label className={s.scrub}>
        <span>Compare at <strong>{time} h</strong></span>
        <input type="range" min={first} max={last} value={index} aria-label="Compare readings by time"
          aria-valuetext={description} onChange={(e) => select(e.target.valueAsNumber)} />
      </label>
      <figcaption>
        {detail
          ? "Look at the dip just before hour 83. Both lines rebound at the very next reading."
          : "Both lines decline over 100 hours. Even the small rises along the way line up."} Each plot uses its own vertical scale.
      </figcaption>
      <details className={s.math}>
        <summary>Check the calculation for these readings</summary>
        <p>On the Fig. 6e sheet, columns A and D give the same time for all 345 pairs. Divide the higher reading in B by 2.16 and add 78.55825. Compare the result with the lower reading in E.</p>
        <dl aria-live="polite">
          <div><dt>Row {row} at {selected.hour.toFixed(5)} h</dt><dd>mA/cm²</dd></div>
          <div><dt>Higher reading (B{row})</dt><dd>{selected.higher.toFixed(5)}</dd></div>
          <div><dt>Calculated lower reading</dt><dd>{calculated.toFixed(9)}</dd></div>
          <div><dt>Lower reading (E{row})</dt><dd>{selected.lower.toFixed(5)}</dd></div>
          <div><dt>Absolute difference</dt><dd>{gap.toFixed(9)}</dd></div>
        </dl>
        <p>The rule fits all 345 pairs to within 0.00000723 mA/cm². Five rows tie for the largest gap, just above the original limit of 0.000007 mA/cm². The first is row 73.</p>
        <button type="button" onClick={() => { setDetail(false); select(73 - firstRow); }}>Inspect row 73</button>
        <a download="Lu-2023-Fig-6e.csv" href={csv}>Download all 345 pairs (CSV)</a>
        <a href="#case-evidence">Sources and methods →</a>
      </details>
    </figure>
  );
}
