"use client";

import { useEffect, useRef, useState } from "react";
import type { LabImageAsset } from "./ImageLens";

type Match = { cells: [number, number]; score: number };

async function pixels(url: string) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 224;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error();
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 224, 224);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, 224, 224);
  return ctx.getImageData(0, 0, 224, 224).data;
}

export function PanelMatch({ a, b }: { a: LabImageAsset; b: LabImageAsset }) {
  const worker = useRef<Worker | null>(null);
  const [state, setState] = useState<Match | "idle" | "running" | "failed">("idle");
  useEffect(() => () => {
    worker.current?.terminate();
    worker.current = null;
  }, []);
  function stop(next: typeof state) {
    worker.current?.terminate();
    worker.current = null;
    setState(next);
  }
  async function compare() {
    setState("running");
    let job: Worker | undefined;
    try {
      job = new Worker("/panel-match.js");
      worker.current = job;
      job.addEventListener("error", () => { if (worker.current === job) stop("failed"); });
      job.addEventListener("message", (event: MessageEvent<Match | null>) => { if (worker.current === job) stop(event.data ?? "failed"); });
      const data = await Promise.all([pixels(a.url), pixels(b.url)]);
      if (worker.current === job) job.postMessage(data, data.map(item => item.buffer));
    } catch {
      if (!job || worker.current === job) stop("failed");
    }
  }
  return (
    <details style={{ marginBlock: 16 }}>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>Find similar regions in two panels</summary>
      <p>Pick two distinct panels above. This experimental model compares the originals before flips or rotations (about 124 MB on first run). Images stay on your device.</p>
      {a.id === b.id ? <p>Select a different panel for B.</p> : state === "running" ?
        <button type="button" className="run" onClick={() => stop("idle")}>Cancel comparison</button> :
        <button type="button" className="run" onClick={() => void compare()}>Compare original panels</button>}
      <div role="status">
        {state === "running" && <p>Loading model and comparing images locally…</p>}
        {state === "failed" && <p>Comparison failed. Check your connection or use pixel diff below.</p>}
        {typeof state === "object" && <>
          <p>Similarity score <strong>{state.score.toFixed(3)} / 1</strong> (visual similarity only, not a reuse probability).</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
            {[a,b].map((asset, index) => {
              const cell = state.cells[index] ?? 0;
              const column = cell % 7;
              const row = Math.floor(cell / 7);
              return <figure key={asset.id} style={{ margin: 0 }}>
                <div style={{ position: "relative" }}>
                  <img src={asset.url} alt={asset.name} style={{ width: "100%", display: "block" }} />
                  <span style={{ position: "absolute", left: column*100/7+"%", top: row*100/7+"%", width: "14.2857%", height: "14.2857%", boxShadow: "inset 0 0 0 2px #ffcf22, inset 0 0 0 4px #171717" }} />
                </div>
                <figcaption style={{ overflowWrap: "anywhere" }}>{index ? "B" : "A"} · {asset.name} · Row {row+1}, column {column+1}</figcaption>
              </figure>;
            })}
          </div>
          <p>Boxes mark the closest 7 × 7 grid cells, even on unrelated panels. Shared backgrounds, labels, or controls can match; check the original files and captions first.</p>
        </>}
      </div>
    </details>
  );
}
