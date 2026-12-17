"use client";
import { useEffect, useMemo, useState } from "react";
import { Activity, Download, FileCheck2, Pause, Play } from "lucide-react";
import {
  buildSampleSpectraCurves,
  compareSpectraCurves,
  computeSiblingBaseline,
  parseCsvCurves,
  type SpectrumCurve,
} from "@/lib/forensics/spectra";
import {
  sha256Hex,
  type ProofBundleInput,
} from "@/lib/forensics/proof-bundle";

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
      const py = midY - ((residual[i] ?? 0) / maxAbs) * halfH;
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
      const py = height - pad - (((ys[i] ?? 0) - yMin) / dy) * (height - pad * 2);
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
  const [localHashes, setLocalHashes] = useState<Record<string, string>>({});

  const curveA = curves.find((c) => c.id === idA) || curves[0];
  const curveB = curves.find((c) => c.id === idB) || curves[1];

  useEffect(() => {
    if (view !== "blink" || !blinkOn) return;
    const t = setInterval(() => setShowB((v) => !v), 450);
    return () => clearInterval(t);
  }, [view, blinkOn]);

  const comparison = useMemo(() => {
    if (!curveA || !curveB || curveA.id === curveB.id) return null;
    return compareSpectraCurves(curveA, curveB);
  }, [curveA, curveB]);

  const siblingBaseline = useMemo(() => {
    if (!comparison || !curveA || !curveB) return null;
    const pool =
      curveA.source === curveB.source
        ? curves.filter((c) => c.source === curveA.source)
        : curves;
    if (pool.length < 3) return null;
    const idxA = pool.findIndex((c) => c.id === curveA.id);
    const idxB = pool.findIndex((c) => c.id === curveB.id);
    if (idxA < 0 || idxB < 0 || idxA === idxB) return null;
    return computeSiblingBaseline(pool, idxA, idxB, comparison);
  }, [curves, curveA, curveB, comparison]);

  function handleCsvUpload(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      const text = String(reader.result || "");
      const parsed = parseCsvCurves(text, file.name);
      const first = parsed[0];
      if (first) {
        onAddCurves(parsed);
        setIdA(first.id);
        if (parsed[1]) setIdB(parsed[1].id);
        void (async () => {
          const digest = await sha256Hex(text);
          setLocalHashes((prev) => ({ ...prev, [file.name]: digest }));
        })();
      }
    });
    reader.readAsText(file);
  }

  function loadDemo() {
    const sample = buildSampleSpectraCurves();
    onAddCurves(sample);
    if (sample[0]) setIdA(sample[0].id);
    if (sample[1]) setIdB(sample[1].id);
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
      <text x="28" y="20" fill="#f6f5f1" font-family="monospace" font-size="12">PubBug Spectra Align: r=${comparison.pearsonR.toFixed(5)} | 2nd-diff noise r=${comparison.secondDiffR.toFixed(4)} | relMaxRes=${comparison.relMaxResidual.toExponential(2)} | RMSE=${comparison.rmseAffine.toFixed(4)}</text>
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
      {curves.length < 2 ? (
        <section className="card lens-empty-stage">
          <div className="lens-empty-icon">
            <Activity size={22} aria-hidden="true" />
          </div>
          <h2>Compare Raman, XRD, FTIR, and electrochemistry curves</h2>
          <p>
            Overlay or blink two spectra, inspect residuals, and measure second-difference detector noise correlation.
          </p>
          <div className="lens-empty-actions">
            <label className="file-btn">
              <Activity size={15} aria-hidden="true" />
              Upload CSV / TSV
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
              Try sample Raman/XRD pair
            </button>
          </div>
          <small>
            You can also drop a vector PDF or Source Data .xlsx anywhere on this page to extract curves automatically.
          </small>
        </section>
      ) : (
        <>
          <div className="lens-toolbar">
            <label className="file-btn">
              <Activity size={15} aria-hidden="true" />
              Add CSV / TSV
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
            {comparison && (
              <>
                <button type="button" className="run" onClick={downloadSvg}>
                  <Download size={15} aria-hidden="true" />
                  Export proof SVG
                </button>
                <button
                  type="button"
                  className="run"
                  onClick={() => {
                    const sign = comparison.intercept >= 0 ? "+" : "−";
                    const uploadedHash = localHashes[comparison.curveA.source];
                    onPackageProof({
                      lens: "Spectra / Vector",
                      location: `${comparison.curveA.label} vs ${comparison.curveB.label}`,
                      summary: `Aligned comparison over ${comparison.overlapPoints} overlapping X points (${comparison.xMin.toFixed(2)} to ${comparison.xMax.toFixed(2)}) yields raw correlation r = ${comparison.pearsonR.toFixed(5)}, second-difference noise correlation r₂ = ${comparison.secondDiffR.toFixed(4)}, and scale-invariant max affine residual ${comparison.relMaxResidual.toExponential(2)} (fit: A ≈ ${comparison.slope.toFixed(4)}·B ${sign} ${Math.abs(comparison.intercept).toFixed(4)}).`,
                      observations: [
                        `Pearson correlation (raw): r = ${comparison.pearsonR.toFixed(5)}`,
                        `First-difference correlation: r₁ = ${comparison.firstDiffR.toFixed(5)}`,
                        `Second-difference high-frequency noise correlation: r₂ = ${comparison.secondDiffR.toFixed(5)}`,
                        `Affine-aligned residual: relMaxResidual = ${comparison.relMaxResidual.toExponential(2)}, relRmse = ${comparison.relRmse.toExponential(2)}, RMSE = ${comparison.rmseAffine.toFixed(5)} (max |residual| = ${comparison.maxAbsResidual.toFixed(5)}, pure vertical shift ${comparison.pureShift.toFixed(4)}, shift RMSE = ${comparison.rmseShift.toFixed(5)})`,
                        ...(siblingBaseline
                          ? [
                              `Sibling control baseline (${siblingBaseline.pairCount} sibling pair(s)): median r₂ = ${siblingBaseline.secondDiffR.median.toFixed(4)} (range ${siblingBaseline.secondDiffR.min.toFixed(4)} to ${siblingBaseline.secondDiffR.max.toFixed(4)}), median relMaxResidual = ${siblingBaseline.relMaxResidual.median.toExponential(2)}. ${siblingBaseline.calibratedNote}`,
                            ]
                          : []),
                      ],
                      caveats: [
                        "Independent physical measurements share instrument baseline shapes; high r₂ alone can occur on smooth spectra unless calibrated against sibling controls and relative affine residuals.",
                        siblingBaseline
                          ? `Calibrated against ${siblingBaseline.pairCount} sibling curve pair(s) from the same source (median control r₂ = ${siblingBaseline.secondDiffR.median.toFixed(4)}, median relMaxResidual = ${siblingBaseline.relMaxResidual.median.toExponential(2)}).`
                          : "Load 3+ curves from the same panel or sheet to calibrate r₂ and relMaxResidual against sibling controls.",
                      ],
                      contextChecks: [],
                      sourceName: uploadedHash ? comparison.curveA.source : undefined,
                      sourceHash: uploadedHash,
                      secondDiffR: comparison.secondDiffR,
                      relResidual: comparison.relMaxResidual,
                      controlSecondDiffR: siblingBaseline?.secondDiffR.median,
                      controlRelResidual: siblingBaseline?.relMaxResidual.median,
                    });
                  }}
                >
                  <FileCheck2 size={15} aria-hidden="true" />
                  Package proof
                </button>
              </>
            )}
          </div>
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
                    siblingBaseline
                      ? siblingBaseline.isResidualOutlier ||
                        siblingBaseline.isNoiseOutlier
                        ? "stat-box stat-danger"
                        : siblingBaseline.secondDiffR.median >= 0.88
                          ? "stat-box stat-ok"
                          : comparison.verdict === "LIKELY_CLONED_NOISE"
                            ? "stat-box stat-danger"
                            : comparison.verdict === "HIGHLY_SIMILAR"
                              ? "stat-box stat-warn"
                              : "stat-box stat-ok"
                      : comparison.verdict === "LIKELY_CLONED_NOISE"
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
                <div
                  className={
                    siblingBaseline?.isResidualOutlier
                      ? "stat-box stat-danger"
                      : "stat-box"
                  }
                >
                  <strong>{comparison.relMaxResidual.toExponential(2)}</strong>
                  <span>Rel. max residual (RMSE {comparison.rmseAffine.toFixed(4)})</span>
                </div>
                <div className="stat-box">
                  <strong>{comparison.slope.toFixed(3)}×</strong>
                  <span>Scale ({comparison.intercept >= 0 ? "+" : ""}{comparison.intercept.toFixed(2)} shift)</span>
                </div>
              </div>

              {siblingBaseline ? (
                <div className="notice" style={{ marginBottom: 10 }}>
                  <strong>
                    Sibling control ({siblingBaseline.pairCount} pair
                    {siblingBaseline.pairCount === 1 ? "" : "s"}):
                  </strong>{" "}
                  median r₂ = {siblingBaseline.secondDiffR.median.toFixed(4)}{" "}
                  (range {siblingBaseline.secondDiffR.min.toFixed(4)} to{" "}
                  {siblingBaseline.secondDiffR.max.toFixed(4)}) · median
                  relMaxResidual ={" "}
                  {siblingBaseline.relMaxResidual.median.toExponential(2)}.{" "}
                  {siblingBaseline.calibratedNote}
                </div>
              ) : (
                <small style={{ display: "block", marginBottom: 10 }}>
                  Load 3+ curves from the same panel or sheet to calibrate r₂
                  and relMaxResidual against sibling controls before packaging a
                  proof.
                </small>
              )}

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
