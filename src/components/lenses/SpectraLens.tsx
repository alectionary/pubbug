"use client";
import { useEffect, useMemo, useState } from "react";
import { Activity, Download, FileCheck2, Pause, Play, Sparkles } from "lucide-react";
import {
  buildSampleSpectraCurves,
  compareSpectraCurves,
  parseCsvCurves,
  type SpectrumCurve,
} from "@/lib/forensics/spectra";
import type { ProofBundleInput } from "@/lib/forensics/proof-bundle";

function toResidualPath(
  xs: number[],
  residual: number[],
  signalSpan: number,
  width: number,
  height: number,
  pad: number,
): string {
  if (!xs.length) return "";
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const dx = xMax - xMin || 1;
  const maxAbs = Math.max(
    ...residual.map((v) => Math.abs(v)),
    signalSpan * 0.05,
    1e-9,
  );
  const midY = height / 2;
  const halfH = (height - pad * 2) / 2;
  return xs
    .map((x, i) => {
      const px = pad + ((x - xMin) / dx) * (width - pad * 2);
      const py = midY - (residual[i] / maxAbs) * halfH;
      return `${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`;
    })
    .join(" ");
}

function toSharedPath(
  xs: number[],
  ys: number[],
  yMin: number,
  yMax: number,
  width: number,
  height: number,
  pad: number,
): string {
  if (!xs.length) return "";
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const dx = xMax - xMin || 1;
  const dy = yMax - yMin || 1;
  return xs
    .map((x, i) => {
      const px = pad + ((x - xMin) / dx) * (width - pad * 2);
      const py = height - pad - ((ys[i] - yMin) / dy) * (height - pad * 2);
      return `${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`;
    })
    .join(" ");
}

export function SpectraLens({
  curves,
  onAddCurves,
  onPackageProof,
}: {
  curves: SpectrumCurve[];
  onAddCurves: (added: SpectrumCurve[]) => void;
  onPackageProof: (bundle: Omit<ProofBundleInput, "doi" | "paperTitle" | "journal" | "year">) => void;
}) {
  const [idA, setIdA] = useState("");
  const [idB, setIdB] = useState("");
  const [view, setView] = useState<"overlay" | "blink" | "residual">("overlay");
  const [blinkOn, setBlinkOn] = useState(true);
  const [showB, setShowB] = useState(false);

  const curveA = curves.find((c) => c.id === idA) || curves[0];
  const curveB = curves.find((c) => c.id === idB) || curves[1];

  useEffect(() => {
    if (!idA && curves[0]) setIdA(curves[0].id);
    if (!idB && curves[1]) setIdB(curves[1].id);
  }, [curves.length]);

  useEffect(() => {
    if (view !== "blink" || !blinkOn) return;
    const t = setInterval(() => setShowB((v) => !v), 450);
    return () => clearInterval(t);
  }, [view, blinkOn]);

  const comparison = useMemo(() => {
    if (!curveA || !curveB || curveA.id === curveB.id) return null;
    return compareSpectraCurves(curveA, curveB);
  }, [curveA, curveB]);

  function handleCsvUpload(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseCsvCurves(String(reader.result || ""), file.name);
      if (parsed.length) {
        onAddCurves(parsed);
        setIdA(parsed[0].id);
        if (parsed[1]) setIdB(parsed[1].id);
      }
    };
    reader.readAsText(file);
  }

  function loadDemo() {
    const sample = buildSampleSpectraCurves();
    onAddCurves(sample);
    setIdA(sample[0].id);
    setIdB(sample[1].id);
  }

  const width = 760;
  const height = 290;
  const pad = 28;
  const yBounds = useMemo(() => {
    if (!comparison) return { min: 0, max: 1, span: 1, maxAbsRes: 0 };
    const all = [...comparison.yA, ...comparison.yBAligned];
    const min = Math.min(...all);
    const max = Math.max(...all);
    const span = Math.max(max - min, 1e-9);
    const maxAbsRes = Math.max(...comparison.residual.map((v) => Math.abs(v)), 0);
    return { min, max, span, maxAbsRes };
  }, [comparison]);

  function downloadSvg() {
    if (!comparison) return;
    const pA = toSharedPath(
      comparison.alignedX,
      comparison.yA,
      yBounds.min,
      yBounds.max,
      width,
      height,
      pad,
    );
    const pB = toSharedPath(
      comparison.alignedX,
      comparison.yBAligned,
      yBounds.min,
      yBounds.max,
      width,
      height,
      pad,
    );
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
      <rect width="100%" height="100%" fill="#10141e"/>
      <path d="${pA}" fill="none" stroke="#719bff" stroke-width="2.2"/>
      <path d="${pB}" fill="none" stroke="#ff8c96" stroke-width="1.8" stroke-dasharray="5,3"/>
      <text x="28" y="20" fill="#f6f5f1" font-family="monospace" font-size="12">PubBug Spectra Align: r=${comparison.pearsonR.toFixed(5)} | 2nd-diff noise r=${comparison.secondDiffR.toFixed(4)} | RMSE=${comparison.rmseAffine.toFixed(4)}</text>
    </svg>`;
    const blob = new Blob([svg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "pubbug-spectra-overlay.svg";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="lens-panel">
      <div className="lens-toolbar">
        <label className="file-btn">
          <Activity size={15} />
          Load CSV / TSV spectra
          <input
            type="file"
            accept=".csv,.tsv,.txt"
            hidden
            onChange={(e) => {
              handleCsvUpload(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        <button type="button" className="run" onClick={loadDemo}>
          <Sparkles size={15} />
          Load sample Raman/XRD pair
        </button>
        {comparison && (
          <>
            <button type="button" className="run" onClick={downloadSvg}>
              <Download size={15} />
              Export proof SVG
            </button>
            <button
              type="button"
              className="run"
              onClick={() => {
                const sign = comparison.intercept >= 0 ? "+" : "−";
                onPackageProof({
                  lens: "Spectra / Vector",
                  location: `${comparison.curveA.label} vs ${comparison.curveB.label}`,
                  summary: `Aligned comparison over ${comparison.overlapPoints} overlapping X points (${comparison.xMin.toFixed(2)} to ${comparison.xMax.toFixed(2)}) yields raw correlation r = ${comparison.pearsonR.toFixed(5)} and second-difference noise correlation r₂ = ${comparison.secondDiffR.toFixed(4)} (fit: A ≈ ${comparison.slope.toFixed(4)}·B ${sign} ${Math.abs(comparison.intercept).toFixed(4)}).`,
                  observations: [
                    `Pearson correlation (raw): r = ${comparison.pearsonR.toFixed(5)}`,
                    `First-difference correlation: r₁ = ${comparison.firstDiffR.toFixed(5)}`,
                    `Second-difference high-frequency noise correlation: r₂ = ${comparison.secondDiffR.toFixed(5)}`,
                    `Affine-aligned residual RMSE = ${comparison.rmseAffine.toFixed(5)} (max |residual| = ${yBounds.maxAbsRes.toFixed(5)}, pure vertical shift ${comparison.pureShift.toFixed(4)}, shift RMSE = ${comparison.rmseShift.toFixed(5)})`,
                  ],
                  caveats: [
                    "Independent physical measurements share instrument baseline shapes but should have uncorrelated high-frequency point-to-point noise (r₂ ≈ 0).",
                    "Always compare against a neighboring third trace as an independent control.",
                  ],
                  contextChecks: [],
                  secondDiffR: comparison.secondDiffR,
                });
              }}
            >
              <FileCheck2 size={15} />
              Package proof
            </button>
          </>
        )}
      </div>

      {curves.length < 2 ? (
        <div className="lens-empty">
          <p>
            Drop a vector PDF above (PubBug automatically extracts PDF polyline
            curves), upload a multi-column CSV/TSV spectrum, or click{" "}
            <strong>Load sample Raman/XRD pair</strong> to test second-difference
            noise correlation.
          </p>
          <small>
            Normal vs. impossible: Two scans of similar materials have similar
            peaks (high raw r) but independent high-frequency detector noise (r₂
            near 0). A flat residual and r₂ &gt; 0.90 indicate identical noise
            trajectories.
          </small>
        </div>
      ) : (
        <>
          <div className="lens-controls-grid">
            <label>
              Curve A (reference)
              <select value={curveA?.id || ""} onChange={(e) => setIdA(e.target.value)}>
                {curves.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} ({c.points.length} pts)
                  </option>
                ))}
              </select>
            </label>
            <label>
              Curve B (auto-aligned onto A)
              <select value={curveB?.id || ""} onChange={(e) => setIdB(e.target.value)}>
                {curves.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} ({c.points.length} pts)
                  </option>
                ))}
              </select>
            </label>
          </div>

          {comparison && (
            <>
              <div className="stats-strip">
                <div
                  className={
                    comparison.verdict === "LIKELY_CLONED_NOISE"
                      ? "stat-box stat-danger"
                      : comparison.verdict === "HIGHLY_SIMILAR"
                        ? "stat-box stat-warn"
                        : "stat-box stat-ok"
                  }
                >
                  <strong>{comparison.secondDiffR.toFixed(4)}</strong>
                  <span>2nd-diff noise r₂</span>
                </div>
                <div className="stat-box">
                  <strong>{comparison.pearsonR.toFixed(5)}</strong>
                  <span>Raw Pearson r</span>
                </div>
                <div className="stat-box">
                  <strong>{comparison.rmseAffine.toFixed(4)}</strong>
                  <span>Affine residual RMSE</span>
                </div>
                <div className="stat-box">
                  <strong>{comparison.slope.toFixed(3)}×</strong>
                  <span>Scale ({comparison.intercept >= 0 ? "+" : ""}{comparison.intercept.toFixed(2)} shift)</span>
                </div>
              </div>

              <div className="filter-pills">
                <button
                  type="button"
                  className={view === "overlay" ? "cta" : "run"}
                  onClick={() => setView("overlay")}
                >
                  Aligned overlay
                </button>
                <button
                  type="button"
                  className={view === "blink" ? "cta" : "run"}
                  onClick={() => setView("blink")}
                >
                  Blink A ↔ B
                </button>
                <button
                  type="button"
                  className={view === "residual" ? "cta" : "run"}
                  onClick={() => setView("residual")}
                >
                  Residual (A − B_aligned)
                </button>
                {view === "blink" && (
                  <button
                    type="button"
                    className="run"
                    onClick={() => setBlinkOn((v) => !v)}
                  >
                    {blinkOn ? <Pause size={14} /> : <Play size={14} />}
                    {blinkOn ? "Pause blink" : "Resume blink"}
                  </button>
                )}
              </div>

              <div className="lens-stage">
                <svg
                  viewBox={`0 0 ${width} ${height}`}
                  className="spectra-svg"
                  role="img"
                  aria-label="Aligned spectra comparison plot"
                >
                  <rect width={width} height={height} fill="#10141e" rx={10} />
                  {view === "residual" ? (
                    <>
                      <line
                        x1={pad}
                        x2={width - pad}
                        y1={height / 2}
                        y2={height / 2}
                        stroke="#2d3548"
                        strokeDasharray="4,4"
                      />
                      <path
                        d={toResidualPath(
                          comparison.alignedX,
                          comparison.residual,
                          yBounds.span,
                          width,
                          height,
                          pad,
                        )}
                        fill="none"
                        stroke="#ffc06e"
                        strokeWidth={2}
                      />
                      <text
                        x={pad}
                        y={20}
                        fill="#ffc06e"
                        fontSize={12}
                        fontFamily="monospace"
                      >
                        {`Residual (A − B_aligned) · max |res| = ${yBounds.maxAbsRes.toExponential(2)} (${((yBounds.maxAbsRes / yBounds.span) * 100).toFixed(2)}% of span)`}
                      </text>
                    </>
                  ) : (
                    <>
                      {(view === "overlay" || !showB) && (
                        <path
                          d={toSharedPath(
                            comparison.alignedX,
                            comparison.yA,
                            yBounds.min,
                            yBounds.max,
                            width,
                            height,
                            pad,
                          )}
                          fill="none"
                          stroke="#719bff"
                          strokeWidth={2.2}
                        />
                      )}
                      {(view === "overlay" || showB) && (
                        <path
                          d={toSharedPath(
                            comparison.alignedX,
                            comparison.yBAligned,
                            yBounds.min,
                            yBounds.max,
                            width,
                            height,
                            pad,
                          )}
                          fill="none"
                          stroke="#ff8c96"
                          strokeWidth={view === "overlay" ? 1.8 : 2.2}
                          strokeDasharray={view === "overlay" ? "6,3" : undefined}
                        />
                      )}
                      <text
                        x={pad}
                        y={20}
                        fill={view === "blink" && showB ? "#ff8c96" : "#aec6ff"}
                        fontSize={12}
                        fontFamily="monospace"
                      >
                        {view === "blink"
                          ? showB
                            ? `BLINK: Curve B aligned (${comparison.curveB.label})`
                            : `BLINK: Curve A (${comparison.curveA.label})`
                          : `Blue: ${comparison.curveA.label} · Coral dashed: ${comparison.curveB.label} aligned`}
                      </text>
                    </>
                  )}
                </svg>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
