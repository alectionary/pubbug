"use client";
import { useState } from "react";
import styles from "./ImageAudits.module.css";

type Pair = {
  source: string;
  target: string;
  tag: string;
  clockwise_deg: number;
  scale: number;
  hp: number;
};

export function PanelViewer({ pairs }: { pairs: Pair[] }) {
  const [index, select] = useState(0);
  const [mix, setMix] = useState(50);
  const [overlay, setOverlay] = useState(false);
  const pair = pairs[index];
  if (!pair) return null;
  const root = "/image-audits/" + pair.tag;
  const angle = pair.clockwise_deg;
  const rotation = Math.abs(angle) < 0.01 ? "no rotation" : Math.abs(angle).toFixed(2) + "° " + (angle > 0 ? "clockwise" : "counterclockwise");
  return <figure className={styles.viewer}>
    {pairs.length > 1 && <label className={styles.choose}>Compare a pair
      <select value={index} onChange={event => { select(Number(event.target.value)); setMix(50); }}>
        {pairs.map((p, i) => <option value={i} key={p.tag}>{i+1}. {p.source} ↔ {p.target}</option>)}
      </select>
    </label>}
    <div className={styles.labels} aria-live="polite">
      <span>A · {pair.source}</span><span>B · {pair.target}</span>
    </div>
    <details className={styles.position}>
      <summary>Show the original positions</summary>
      <div className={styles.split}>
        <img loading="lazy" src={root+"-pos-a.jpg"} alt={"Outlined region before alignment in "+pair.source}/>
        <img loading="lazy" src={root+"-pos-b.jpg"} alt={"Corresponding outlined region in "+pair.target}/>
      </div>
      <p>The outlines mark the area compared below. The panels keep their published orientation.</p>
    </details>
    <div className={overlay ? styles.stack : styles.split}>
      <img src={root+"-a.png"} alt={"Aligned crop A, " + pair.source}/>
      <img src={root+"-b.png"} alt={"Crop B, " + pair.target} style={overlay ? {opacity:mix/100} : undefined}/>
    </div>
    <div className={styles.controls}>
      <button type="button" aria-pressed={overlay} onClick={() => setOverlay(!overlay)}>{overlay ? "Show side by side" : "Overlay images"}</button>
      {overlay && <label>A<input type="range" min="0" max="100" value={mix} aria-label="Blend from image A to B"
        aria-valuetext={100-mix + "% A and " + mix + "% B"} onChange={event=>setMix(Number(event.target.value))}/>B</label>}
    </div>
    <figcaption>A aligned to B · {rotation} · scale {pair.scale.toFixed(3)}× in PDF pixels. Solid gray marks areas outside the overlap.</figcaption>
  </figure>;
}
