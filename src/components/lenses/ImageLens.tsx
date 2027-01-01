"use client";
import { PanelMatch } from "./PanelMatch";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  FlipHorizontal2,
  FlipVertical2,
  Image as ImageIcon,
  Pause,
  Play,
  RotateCw,
  ScanSearch,
  ShieldCheck,
  FileCheck2,
} from "lucide-react";
import type { ExtractedPdfPage } from "@/lib/forensics/pdf-extract";
import type { ProofBundleInput } from "@/lib/forensics/proof-bundle";
import {
  challengePanelMatch,
  rgbaToGray,
  type PixelChallengeResult,
} from "@/lib/forensics/panel-challenge";

export interface LabImageAsset {
  id: string;
  name: string;
  url: string;
  source: string;
}

type ViewMode = "side" | "blink" | "overlay" | "diff" | "falsecolor";

interface CopyMoveHit {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w: number;
  h: number;
  score: number;
  flipped: boolean;
  flippedV?: boolean;
  challenge: PixelChallengeResult;
}

function makeSampleBlotDataUrl(): string {
  const c = document.createElement("canvas");
  c.width = 640;
  c.height = 360;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  ctx.fillStyle = "#e6e8ec";
  ctx.fillRect(0, 0, c.width, c.height);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967295;
  };
  for (let i = 0; i < 4500; i++) {
    const v = Math.floor(215 + rand() * 32);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * c.width, rand() * c.height, 2, 2);
  }

  ctx.fillStyle = "#1f2430";
  ctx.font = "600 16px monospace";
  ctx.fillText("Panel A · Control (GAPDH)", 24, 34);
  ctx.fillText("Panel B · Treated 24h (β-actin)", 344, 34);

  const drawPanel = (ox: number, oy: number, laneIntensities: number[]) => {
    ctx.fillStyle = "#dcdfe6";
    ctx.fillRect(ox, oy, 268, 250);
    for (let i = 0; i < 6; i++) {
      const bx = ox + 16 + i * 41;
      const by = oy + 85 + (i % 3) * 14;
      const w = 28;
      const intensity = laneIntensities[i] ?? 0;
      const h = 14 + intensity * 6;
      const grad = ctx.createRadialGradient(
        bx + w / 2,
        by + h / 2,
        2,
        bx + w / 2,
        by + h / 2,
        w * 0.72,
      );
      const dark = Math.max(15, Math.floor(80 - intensity * 55));
      grad.addColorStop(0, `rgba(${dark},${dark},${dark + 5},0.94)`);
      grad.addColorStop(0.65, `rgba(${dark + 40},${dark + 40},${dark + 45},0.6)`);
      grad.addColorStop(1, "rgba(220,223,230,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(bx - 6, by - 6, w + 12, h + 12);

      ctx.fillStyle = `rgba(${dark + 25},${dark + 25},${dark + 30},0.45)`;
      ctx.fillRect(bx + 2, by + 68, w - 4, 7);
    }
    ctx.fillStyle = "#565d6d";
    ctx.font = "12px monospace";
    for (let i = 0; i < 6; i++) {
      ctx.fillText(`L${i + 1}`, ox + 22 + i * 41, oy + 236);
    }
  };

  drawPanel(24, 54, [0.9, 0.55, 0.78, 0.35, 0.85, 0.62]);
  drawPanel(344, 54, [0.4, 0.82, 0.5, 0.91, 0.33, 0.74]);

  const patch = ctx.getImageData(36, 118, 128, 86);
  ctx.putImageData(patch, 452, 122);

  return c.toDataURL("image/png");
}

function scanCopyMove(img: HTMLImageElement): CopyMoveHit[] {
  const maxW = 240;
  const scale = Math.min(1, maxW / img.naturalWidth);
  const w = Math.max(48, Math.round(img.naturalWidth * scale));
  const h = Math.max(48, Math.round(img.naturalHeight * scale));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    gray[i] =
      0.299 * (data[i * 4] ?? 0) +
      0.587 * (data[i * 4 + 1] ?? 0) +
      0.114 * (data[i * 4 + 2] ?? 0);
  }

  const pw = Math.max(16, Math.round(w * 0.14));
  const ph = Math.max(16, Math.round(h * 0.14));
  const step = Math.max(8, Math.round(pw * 0.5));

  const patches: Array<{
    x: number;
    y: number;
    vec: Float32Array;
    flipHVec: Float32Array;
    flipVVec: Float32Array;
    norm: number;
  }> = [];

  for (let y = 4; y <= h - ph - 4; y += step) {
    for (let x = 4; x <= w - pw - 4; x += step) {
      const vec = new Float32Array(pw * ph);
      const flipHVec = new Float32Array(pw * ph);
      const flipVVec = new Float32Array(pw * ph);
      let mean = 0;
      for (let py = 0; py < ph; py++) {
        for (let px = 0; px < pw; px++) {
          const val = gray[(y + py) * w + (x + px)] ?? 0;
          vec[py * pw + px] = val;
          mean += val;
        }
      }
      mean /= vec.length;
      let ss = 0;
      for (let py = 0; py < ph; py++) {
        for (let px = 0; px < pw; px++) {
          const d = (vec[py * pw + px] ?? 0) - mean;
          vec[py * pw + px] = d;
          flipHVec[py * pw + (pw - 1 - px)] = d;
          flipVVec[(ph - 1 - py) * pw + px] = d;
          ss += d * d;
        }
      }
      const norm = Math.sqrt(ss);
      if (norm > pw * ph * 0.65) {
        patches.push({ x, y, vec, flipHVec, flipVVec, norm });
      }
    }
  }

  const rawHits: Array<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    w: number;
    h: number;
    score: number;
    flipped: boolean;
    flippedV: boolean;
  }> = [];
  for (let i = 0; i < patches.length; i++) {
    const a = patches[i];
    if (!a) continue;
    for (let j = i + 1; j < patches.length; j++) {
      const b = patches[j];
      if (!b) continue;
      if (Math.abs(a.x - b.x) < pw * 1.15 && Math.abs(a.y - b.y) < ph * 1.15) {
        continue;
      }
      let dot = 0;
      let dotFlipH = 0;
      let dotFlipV = 0;
      for (let k = 0; k < a.vec.length; k++) {
        const av = a.vec[k] ?? 0;
        dot += av * (b.vec[k] ?? 0);
        dotFlipH += av * (b.flipHVec[k] ?? 0);
        dotFlipV += av * (b.flipVVec[k] ?? 0);
      }
      const denom = a.norm * b.norm;
      const ncc = dot / denom;
      const nccFlipH = dotFlipH / denom;
      const nccFlipV = dotFlipV / denom;
      const best = Math.max(ncc, nccFlipH, nccFlipV);
      if (best > 0.92) {
        rawHits.push({
          x1: a.x / scale,
          y1: a.y / scale,
          x2: b.x / scale,
          y2: b.y / scale,
          w: pw / scale,
          h: ph / scale,
          score: best,
          flipped: nccFlipH === best && nccFlipH > ncc,
          flippedV: nccFlipV === best && nccFlipV > ncc && nccFlipV > nccFlipH,
        });
      }
    }
  }

  const sortedHits = rawHits.toSorted((a, b) => b.score - a.score);
  const fullScale = Math.min(1, 640 / Math.max(img.naturalWidth, 1));
  const fw = Math.max(64, Math.round(img.naturalWidth * fullScale));
  const fh = Math.max(64, Math.round(img.naturalHeight * fullScale));
  const fullCanvas = document.createElement("canvas");
  fullCanvas.width = fw;
  fullCanvas.height = fh;
  const fullCtx = fullCanvas.getContext("2d");
  if (!fullCtx) return [];
  fullCtx.drawImage(img, 0, 0, fw, fh);
  const fullGray = rgbaToGray(fullCtx.getImageData(0, 0, fw, fh).data, fw, fh);

  const deduped: CopyMoveHit[] = [];
  for (const hItem of sortedHits) {
    const overlap = deduped.some(
      (d) =>
        Math.abs(d.x1 - hItem.x1) < d.w * 0.8 &&
        Math.abs(d.y1 - hItem.y1) < d.h * 0.8 &&
        Math.abs(d.x2 - hItem.x2) < d.w * 0.8 &&
        Math.abs(d.y2 - hItem.y2) < d.h * 0.8,
    );
    if (overlap) continue;
    const challenge = challengePanelMatch(
      fullGray,
      fullGray,
      {
        x: hItem.x1 * fullScale,
        y: hItem.y1 * fullScale,
        w: hItem.w * fullScale,
        h: hItem.h * fullScale,
      },
      {
        x: hItem.x2 * fullScale,
        y: hItem.y2 * fullScale,
        w: hItem.w * fullScale,
        h: hItem.h * fullScale,
      },
      {
        sameImage: true,
        flipH: hItem.flipped,
        flipV: hItem.flippedV,
        minSupport: 180,
      },
    );
    if (
      challenge.status === "overlapping_bounds" ||
      challenge.status === "flat_target"
    ) {
      continue;
    }
    deduped.push({ ...hItem, challenge });
    if (deduped.length >= 4) break;
  }
  deduped.sort((a, b) => {
    const aPass = a.challenge.status === "beats_displaced_controls" ? 1 : 0;
    const bPass = b.challenge.status === "beats_displaced_controls" ? 1 : 0;
    if (aPass !== bPass) return bPass - aPass;
    return b.score - a.score;
  });
  return deduped;
}

export function ImageLens({
  images,
  pdfPages,
  onAddImages,
  onPackageProof,
}: {
  images: LabImageAsset[];
  pdfPages: ExtractedPdfPage[];
  onAddImages: (items: LabImageAsset[]) => void;
  onPackageProof: (bundle: Omit<ProofBundleInput, "doi" | "paperTitle" | "journal" | "year">) => void;
}) {
  const allAssets: LabImageAsset[] = [
    ...images,
    ...pdfPages.map((p) => ({
      id: `pdf-page-${p.pageNumber}`,
      name: `PDF Page ${p.pageNumber}`,
      url: p.imageDataUrl,
      source: "Extracted PDF page",
    })),
  ];

  const [idA, setIdA] = useState<string>("");
  const [idB, setIdB] = useState<string>("");
  const [mode, setMode] = useState<ViewMode>("side");
  const [blinkOn, setBlinkOn] = useState(true);
  const [blinkHz, setBlinkHz] = useState(2);
  const [blinkShowB, setBlinkShowB] = useState(false);
  const [opacity, setOpacity] = useState(0.5);
  const [gamma, setGamma] = useState(1);
  const [contrast, setContrast] = useState(1);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [rotate, setRotate] = useState(0);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [scanDone, setScanDone] = useState(false);
  const [hits, setHits] = useState<CopyMoveHit[]>([]);
  const [pairChallenge, setPairChallenge] = useState<PixelChallengeResult | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgARef = useRef<HTMLImageElement | null>(null);
  const imgBRef = useRef<HTMLImageElement | null>(null);

  const assetA = allAssets.find((a) => a.id === idA) || allAssets[0];
  const assetB = allAssets.find((a) => a.id === idB) || allAssets[1] || allAssets[0];
  const assetAUrl = assetA?.url;
  const assetBUrl = assetB?.url;
  const isSinglePanel = assetA?.id === assetB?.id;

  useEffect(() => {
    if (mode !== "blink" || !blinkOn) return;
    const ms = Math.max(120, Math.round(500 / blinkHz));
    const timer = setInterval(() => setBlinkShowB((v) => !v), ms);
    return () => clearInterval(timer);
  }, [mode, blinkOn, blinkHz]);

  const drawTransformed = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      im: HTMLImageElement,
      w: number,
      h: number,
      applyTransform: boolean,
    ) => {
      ctx.save();
      if (applyTransform) {
        ctx.translate(w / 2 + offsetX, h / 2 + offsetY);
        ctx.rotate((rotate * Math.PI) / 180);
        ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
        ctx.drawImage(im, -w / 2, -h / 2, w, h);
      } else {
        ctx.drawImage(im, 0, 0, w, h);
      }
      ctx.restore();
    },
    [offsetX, offsetY, rotate, flipH, flipV],
  );

  const applyGammaContrast = useCallback(
    (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      if (Math.abs(gamma - 1) < 0.01 && Math.abs(contrast - 1) < 0.01) return;
      const imgData = ctx.getImageData(0, 0, w, h);
      const d = imgData.data;
      const invGamma = 1 / gamma;
      for (let i = 0; i < d.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          let v = (d[i + c] ?? 0) / 255;
          v = Math.pow(Math.max(0, Math.min(1, v)), invGamma);
          v = (v - 0.5) * contrast + 0.5;
          d[i + c] = Math.max(0, Math.min(255, Math.round(v * 255)));
        }
      }
      ctx.putImageData(imgData, 0, 0);
    },
    [gamma, contrast],
  );

  const drawComparison = useCallback(
    (imA: HTMLImageElement, imB: HTMLImageElement) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const maxW = 680;
      const scale = Math.min(1, maxW / Math.max(imA.naturalWidth, 1));
      const w = Math.max(240, Math.round(imA.naturalWidth * scale));
      const h = Math.max(160, Math.round(imA.naturalHeight * scale));

      if (mode === "side") {
        canvas.width = isSinglePanel ? w : w * 2 + 12;
        canvas.height = h;
        ctx.fillStyle = "#0e121b";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        drawTransformed(ctx, imA, w, h, false);
        if (!isSinglePanel) {
          ctx.save();
          ctx.translate(w + 12, 0);
          drawTransformed(ctx, imB, w, h, true);
          ctx.restore();
        }
        applyGammaContrast(ctx, canvas.width, canvas.height);
        if (hits.length > 0) {
          const colors = ["#ff5c6c", "#4fd1c5", "#fbbf24", "#a78bfa"];
          hits.forEach((hit, idx) => {
            const color = colors[idx % colors.length] ?? "#ff5c6c";
            ctx.strokeStyle = color;
            ctx.lineWidth = 2.5;
            ctx.strokeRect(
              hit.x1 * scale,
              hit.y1 * scale,
              hit.w * scale,
              hit.h * scale,
            );
            ctx.strokeRect(
              hit.x2 * scale,
              hit.y2 * scale,
              hit.w * scale,
              hit.h * scale,
            );
            ctx.fillStyle = color;
            ctx.font = "600 11px monospace";
            ctx.fillText(
              `#${idx + 1}A (${(hit.score * 100).toFixed(1)}%)`,
              hit.x1 * scale + 3,
              Math.max(12, hit.y1 * scale - 4),
            );
            ctx.fillText(
              `#${idx + 1}B${hit.flipped ? " flip" : ""}`,
              hit.x2 * scale + 3,
              Math.max(12, hit.y2 * scale - 4),
            );
          });
        }
        return;
      }

      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = "#0e121b";
      ctx.fillRect(0, 0, w, h);

      if (mode === "blink") {
        if (blinkShowB) drawTransformed(ctx, imB, w, h, true);
        else drawTransformed(ctx, imA, w, h, false);
        applyGammaContrast(ctx, w, h);
        ctx.fillStyle = "rgba(16,20,30,0.82)";
        ctx.fillRect(10, 10, 118, 26);
        ctx.fillStyle = blinkShowB ? "#ff9899" : "#8cabff";
        ctx.font = "600 12px monospace";
        ctx.fillText(blinkShowB ? "SHOWING: B" : "SHOWING: A", 18, 27);
        return;
      }

      if (mode === "overlay") {
        drawTransformed(ctx, imA, w, h, false);
        ctx.save();
        ctx.globalAlpha = opacity;
        drawTransformed(ctx, imB, w, h, true);
        ctx.restore();
        applyGammaContrast(ctx, w, h);
        return;
      }

      const bufA = document.createElement("canvas");
      bufA.width = w;
      bufA.height = h;
      const ctxA = bufA.getContext("2d");
      const bufB = document.createElement("canvas");
      bufB.width = w;
      bufB.height = h;
      const ctxB = bufB.getContext("2d");
      if (!ctxA || !ctxB) return;

      drawTransformed(ctxA, imA, w, h, false);
      drawTransformed(ctxB, imB, w, h, true);
      const dataA = ctxA.getImageData(0, 0, w, h).data;
      const dataB = ctxB.getImageData(0, 0, w, h).data;
      const out = ctx.createImageData(w, h);

      for (let i = 0; i < dataA.length; i += 4) {
        const a0 = dataA[i] ?? 0;
        const a1 = dataA[i + 1] ?? 0;
        const a2 = dataA[i + 2] ?? 0;
        const b0 = dataB[i] ?? 0;
        const b1 = dataB[i + 1] ?? 0;
        const b2 = dataB[i + 2] ?? 0;
        if (mode === "diff") {
          const dr = Math.abs(a0 - b0);
          const dg = Math.abs(a1 - b1);
          const db = Math.abs(a2 - b2);
          const amp = contrast * 2.2;
          out.data[i] = Math.min(255, Math.round(dr * amp));
          out.data[i + 1] = Math.min(255, Math.round(dg * amp));
          out.data[i + 2] = Math.min(255, Math.round(db * amp));
          out.data[i + 3] = 255;
        } else {
          const lumA = 0.299 * a0 + 0.587 * a1 + 0.114 * a2;
          const lumB = 0.299 * b0 + 0.587 * b1 + 0.114 * b2;
          out.data[i] = Math.min(255, Math.round(lumA * contrast));
          out.data[i + 1] = Math.min(255, Math.round(lumB * contrast));
          out.data[i + 2] = Math.min(255, Math.round(Math.abs(lumA - lumB) * 1.5));
          out.data[i + 3] = 255;
        }
      }
      ctx.putImageData(out, 0, 0);
    },
    [
      isSinglePanel,
      mode,
      blinkShowB,
      opacity,
      contrast,
      hits,
      drawTransformed,
      applyGammaContrast,
    ],
  );

  useEffect(() => {
    if (!assetAUrl) return;
    let cancelled = false;
    const loadImg = (url: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.addEventListener("load", () => resolve(im));
        im.addEventListener("error", reject);
        im.src = url;
      });

    void (async () => {
      try {
        const [imA, imB] = await Promise.all([
          loadImg(assetAUrl),
          loadImg(assetBUrl || assetAUrl),
        ]);
        if (cancelled) return;
        imgARef.current = imA;
        imgBRef.current = imB;
        drawComparison(imA, imB);
      } catch {}
    })();

    return () => {
      cancelled = true;
    };
  }, [assetAUrl, assetBUrl, drawComparison]);

  function handleUpload(files: FileList | null) {
    if (!files?.length) return;
    const added: LabImageAsset[] = [];
    for (const f of Array.from(files)) {
      if (!f.type.startsWith("image/")) continue;
      added.push({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: f.name,
        url: URL.createObjectURL(f),
        source: "Uploaded figure",
      });
    }
    const firstAdded = added[0];
    if (firstAdded) {
      onAddImages(added);
      setIdA(firstAdded.id);
      if (added[1]) setIdB(added[1].id);
      setHits([]);
    }
  }

  function loadSampleBlot() {
    const url = makeSampleBlotDataUrl();
    const sample: LabImageAsset = {
      id: "sample-blot-demo",
      name: "Sample Western Blot (Panel A & Panel B)",
      url,
      source: "Built-in demo with planted duplicated region",
    };
    onAddImages([sample]);
    setIdA(sample.id);
    setIdB(sample.id);
    setMode("side");
    setHits([]);
    setScanDone(false);
  }

  function runAutoCopyMove() {
    const im = imgARef.current;
    if (!im) return;
    setScanning(true);
    setScanDone(false);
    setPairChallenge(null);
    setMode("side");
    setTimeout(() => {
      const found = scanCopyMove(im);
      setHits(found);
      setScanDone(true);
      setScanning(false);
    }, 30);
  }

  function runAlignedPairChallenge() {
    const imA = imgARef.current;
    const imB = imgBRef.current;
    if (!imA || !imB) return;
    const maxW = 480;
    const scale = Math.min(1, maxW / Math.max(imA.naturalWidth, 1));
    const w = Math.max(120, Math.round(imA.naturalWidth * scale));
    const h = Math.max(120, Math.round(imA.naturalHeight * scale));
    const cA = document.createElement("canvas");
    cA.width = w;
    cA.height = h;
    const ctxA = cA.getContext("2d");
    const cB = document.createElement("canvas");
    cB.width = w;
    cB.height = h;
    const ctxB = cB.getContext("2d");
    if (!ctxA || !ctxB) return;
    drawTransformed(ctxA, imA, w, h, false);
    drawTransformed(ctxB, imB, w, h, true);
    const grayA = rgbaToGray(ctxA.getImageData(0, 0, w, h).data, w, h);
    const grayB = rgbaToGray(ctxB.getImageData(0, 0, w, h).data, w, h);
    const sameUntransformed =
      assetA?.id === assetB?.id &&
      !flipH &&
      !flipV &&
      rotate === 0 &&
      Math.abs(offsetX) < 12 &&
      Math.abs(offsetY) < 12;
    const box = { x: 16, y: 16, w: w - 32, h: h - 32 };
    const res = challengePanelMatch(grayA, grayB, box, box, {
      sameImage: sameUntransformed,
      minSupport: 256,
    });
    setPairChallenge(res);
  }

  function exportPng() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `pubbug-image-${mode}.png`;
    a.click();
  }

  return (
    <div className="lens-panel">
      {!assetA ? (
        <section className="card lens-empty-stage">
          <div className="lens-empty-icon">
            <ImageIcon size={22} aria-hidden="true" />
          </div>
          <h2>Compare Western blots, gels, and micrographs</h2>
          <p>
            Inspect panels side by side or with Blink, Overlay, Pixel diff, Gamma boost, and Copy-Move scan.
          </p>
          <div className="lens-empty-actions">
            <label className="file-btn">
              <ImageIcon size={15} aria-hidden="true" />
              Upload figures
              <input
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  handleUpload(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
            <button type="button" className="run" onClick={loadSampleBlot}>
              Try sample Western blot
            </button>
          </div>
          <small>
            Upload PNG or JPEG panels, or open <a href="/lab?lens=images">Forensic Lab</a> for full PDF pages.
          </small>
        </section>
      ) : (
        <>
          <div className="lens-toolbar">
            <label className="file-btn">
              <ImageIcon size={15} aria-hidden="true" />
              Add figures
              <input
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  handleUpload(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              className="run"
              disabled={scanning}
              onClick={runAutoCopyMove}
            >
              <ScanSearch size={15} aria-hidden="true" />
              {scanning ? "Scanning patches…" : "Auto-scan copy-move"}
            </button>
            <button
              type="button"
              className="run"
              onClick={runAlignedPairChallenge}
            >
              <ShieldCheck size={15} aria-hidden="true" />
              Challenge A vs B pixels
            </button>
            <button type="button" className="run" onClick={exportPng}>
              <Download size={15} aria-hidden="true" />
              Export PNG
            </button>
            <button
              type="button"
              className="run"
              onClick={() => {
                const topHit = hits[0];
                const topChallenge = topHit?.challenge ?? pairChallenge;
                const pixelChallenge =
                  topChallenge &&
                  topChallenge.centerR !== null &&
                  topChallenge.maxControlR !== null
                    ? {
                        centerR: topChallenge.centerR,
                        maxControlR: topChallenge.maxControlR,
                        quadrantMinR: topChallenge.quadrantMinR ?? undefined,
                        overlapping: topChallenge.status === "overlapping_bounds",
                      }
                    : undefined;
                const canvas = canvasRef.current;
                let previewImageDataUrl: string | undefined;
                if (canvas && canvas.width > 0 && canvas.height > 0) {
                  try {
                    const maxW = 1200;
                    if (canvas.width > maxW) {
                      const scale = maxW / canvas.width;
                      const scaled = document.createElement("canvas");
                      scaled.width = maxW;
                      scaled.height = Math.max(16, Math.round(canvas.height * scale));
                      const sctx = scaled.getContext("2d");
                      if (sctx) {
                        sctx.drawImage(canvas, 0, 0, scaled.width, scaled.height);
                        previewImageDataUrl = scaled.toDataURL("image/webp", 0.84);
                      }
                    } else {
                      previewImageDataUrl = canvas.toDataURL("image/webp", 0.84);
                    }
                  } catch {}
                }
                const previewTransforms = [
                  `Lab ${mode}`,
                  Math.abs(gamma - 1) >= 0.05 ? `gamma ${gamma.toFixed(2)}` : "",
                  Math.abs(contrast - 1) >= 0.05 ? `contrast ${contrast.toFixed(1)}×` : "",
                  flipH ? "B flip H" : "",
                  flipV ? "B flip V" : "",
                  rotate ? `B rot ${rotate}°` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")
                  .slice(0, 100);
                onPackageProof({
                  lens: "Image / Blot",
                  location: assetA.name + (assetB && assetB.id !== assetA.id ? ` vs ${assetB.name}` : ""),
                  previewImageDataUrl,
                  previewTransforms,
                  summary: topHit
                    ? `Automated patch correlation found ${hits.length} non-overlapping region pair(s) (top NCC ${(topHit.score * 100).toFixed(1)}%${topHit.flipped ? ", horizontally flipped" : topHit.flippedV ? ", vertically flipped" : ""}; displaced-control check: ${topHit.challenge.status.replaceAll("_", " ")}).`
                    : pairChallenge
                      ? `Aligned pixel comparison of ${assetA.name} and ${assetB?.name || assetA.name}: ${pairChallenge.note}`
                      : `Visual comparison of ${assetA.name} and ${assetB?.name || assetA.name} using ${mode} inspection${flipH || flipV || rotate ? ` with transform (flipH=${flipH}, flipV=${flipV}, rot=${rotate}°)` : ""}.`,
                  observations:
                    hits.length > 0
                      ? hits.map(
                          (h, idx) =>
                            `Region pair #${idx + 1}: box (${Math.round(h.x1)}, ${Math.round(h.y1)}) matches (${Math.round(h.x2)}, ${Math.round(h.y2)}), size ${Math.round(h.w)}×${Math.round(h.h)} px, NCC = ${h.score.toFixed(4)}${h.flipped ? " (horizontal flip)" : h.flippedV ? " (vertical flip)" : ""}; ${h.challenge.note}`,
                        )
                      : pairChallenge
                        ? [
                            pairChallenge.note,
                            `Quadrants (TL/TR/BL/BR): ${pairChallenge.quadrants.map((q) => (q !== null ? q.toFixed(3) : "n/a")).join(" / ")}`,
                          ]
                        : [
                            `Inspected in ${mode} mode with gamma=${gamma.toFixed(2)}, contrast=${contrast.toFixed(2)}, shift=(${offsetX}, ${offsetY}) px.`,
                          ],
                  caveats: [
                    "Check whether the figure caption discloses a shared loading control or reused reference panel.",
                    "Inspect the highest-resolution original source image before concluding duplication.",
                  ],
                  contextChecks: [],
                  pixelChallenge,
                });
              }}
            >
              <FileCheck2 size={15} aria-hidden="true" />
              Package proof
            </button>
          </div>
          {allAssets.length > 1 && (
            <div className="lens-controls-grid">
              <label>
                Panel A
                <select
                  value={assetA.id}
                  onChange={(e) => {
                    setIdA(e.target.value);
                    setHits([]);
                    setScanDone(false);
                  }}
                >
                  {allAssets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Panel B (compared / transformed)
                <select value={assetB?.id || ""} onChange={(e) => setIdB(e.target.value)}>
                  {allAssets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {assetB && allAssets.length > 1 && <PanelMatch key={JSON.stringify([assetA.id, assetB.id])} a={assetA} b={assetB} />}

          <div className="filter-pills" role="group" aria-label="Inspection mode">
            {(
              [
                ["side", "Side-by-side"],
                ["blink", "Blink"],
                ["overlay", "Overlay"],
                ["diff", "Pixel diff"],
                ["falsecolor", "False-color (R=A, G=B)"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={mode === k ? "cta" : "run"}
                onClick={() => setMode(k)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="lens-stage">
            <canvas ref={canvasRef} className="lens-canvas" />
          </div>

          <div className="lens-sliders">
            {mode === "blink" && (
              <div className="lens-inline-control">
                <button
                  type="button"
                  className="run"
                  onClick={() => setBlinkOn((v) => !v)}
                >
                  {blinkOn ? <Pause size={14} /> : <Play size={14} />}
                  {blinkOn ? "Pause" : "Resume"}
                </button>
                <label>
                  Speed ({blinkHz} Hz)
                  <input
                    type="range"
                    min={0.5}
                    max={5}
                    step={0.5}
                    value={blinkHz}
                    onChange={(e) => setBlinkHz(Number(e.target.value))}
                  />
                </label>
              </div>
            )}
            {mode === "overlay" && (
              <label>
                Panel B opacity ({Math.round(opacity * 100)}%)
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={opacity}
                  onChange={(e) => setOpacity(Number(e.target.value))}
                />
              </label>
            )}
            <label>
              Gamma boost ({gamma.toFixed(2)})
              <input
                type="range"
                min={0.25}
                max={3}
                step={0.05}
                value={gamma}
                onChange={(e) => setGamma(Number(e.target.value))}
              />
            </label>
            <label>
              Contrast ({contrast.toFixed(2)}×)
              <input
                type="range"
                min={0.5}
                max={3.5}
                step={0.1}
                value={contrast}
                onChange={(e) => setContrast(Number(e.target.value))}
              />
            </label>
            {mode !== "side" && (
              <>
                <label>
                  Shift X ({offsetX} px)
                  <input
                    type="range"
                    min={-160}
                    max={160}
                    step={1}
                    value={offsetX}
                    onChange={(e) => setOffsetX(Number(e.target.value))}
                  />
                </label>
                <label>
                  Shift Y ({offsetY} px)
                  <input
                    type="range"
                    min={-160}
                    max={160}
                    step={1}
                    value={offsetY}
                    onChange={(e) => setOffsetY(Number(e.target.value))}
                  />
                </label>
              </>
            )}
          </div>

          <div className="lens-toolbar">
            <button
              type="button"
              className={flipH ? "cta" : "run"}
              onClick={() => setFlipH((v) => !v)}
            >
              <FlipHorizontal2 size={14} /> Flip B horiz
            </button>
            <button
              type="button"
              className={flipV ? "cta" : "run"}
              onClick={() => setFlipV((v) => !v)}
            >
              <FlipVertical2 size={14} /> Flip B vert
            </button>
            <button
              type="button"
              className="run"
              onClick={() => setRotate((r) => (r + 90) % 360)}
            >
              <RotateCw size={14} /> Rotate B ({rotate}°)
            </button>
            <button
              type="button"
              className="run"
              onClick={() => {
                setFlipH(false);
                setFlipV(false);
                setRotate(0);
                setOffsetX(0);
                setOffsetY(0);
                setGamma(1);
                setContrast(1);
              }}
            >
              Reset adjustments
            </button>
          </div>

          {pairChallenge && (
            <div className="notice" role="status">
              <div className="meta" style={{ marginBottom: 4 }}>
                <span
                  className={
                    pairChallenge.status === "beats_displaced_controls"
                      ? "pill pill-retracted"
                      : "pill pill-muted"
                  }
                >
                  {pairChallenge.status === "beats_displaced_controls"
                    ? "Beats all 16 shift controls"
                    : pairChallenge.status.replaceAll("_", " ")}
                </span>
                {pairChallenge.centerR !== null && (
                  <span>
                    Center r = <strong>{pairChallenge.centerR.toFixed(4)}</strong>
                    {pairChallenge.maxControlR !== null && (
                      <>
                        {" "}
                        · Max displaced control ={" "}
                        <strong>{pairChallenge.maxControlR.toFixed(4)}</strong>
                      </>
                    )}
                  </span>
                )}
              </div>
              <p style={{ margin: "4px 0" }}>{pairChallenge.note}</p>
              {pairChallenge.quadrants.some((q) => q !== null) && (
                <small>
                  Quadrant r (TL / TR / BL / BR):{" "}
                  <code>
                    {pairChallenge.quadrants
                      .map((q) => (q !== null ? q.toFixed(3) : "-"))
                      .join(" · ")}
                  </code>
                </small>
              )}
            </div>
          )}

          {hits.length > 0 ? (
            <div className="lens-hits">
              <h3>Suspected copy-move matches ({hits.length})</h3>
              {hits.map((hit, idx) => (
                <div key={`${hit.x1}-${hit.y1}-${hit.x2}-${hit.y2}-${hit.score}-${hit.flipped}-${hit.flippedV ?? false}`} className="notice">
                  <div className="meta" style={{ marginBottom: 4 }}>
                    <span
                      className={
                        hit.challenge.status === "beats_displaced_controls"
                          ? "pill pill-retracted"
                          : "pill pill-challenge"
                      }
                    >
                      {hit.challenge.status === "beats_displaced_controls"
                        ? `Beats 16 shift controls (+${(hit.challenge.margin ?? 0).toFixed(3)})`
                        : "Inconclusive vs shift controls"}
                    </span>
                    <strong>
                      Match #{idx + 1} · NCC {(hit.score * 100).toFixed(2)}%
                      {hit.flipped
                        ? " (horiz flip)"
                        : hit.flippedV
                          ? " (vert flip)"
                          : ""}
                    </strong>
                  </div>
                  <small>
                    Box A ({Math.round(hit.x1)}, {Math.round(hit.y1)}) vs Box B (
                    {Math.round(hit.x2)}, {Math.round(hit.y2)}) · {Math.round(hit.w)}×
                    {Math.round(hit.h)} px · Center r ={" "}
                    {hit.challenge.centerR?.toFixed(3) ?? "n/a"} vs max control{" "}
                    {hit.challenge.maxControlR?.toFixed(3) ?? "n/a"} · Quadrants:{" "}
                    {hit.challenge.quadrants
                      .map((q) => (q !== null ? q.toFixed(2) : "-"))
                      .join("/")}
                  </small>
                </div>
              ))}
            </div>
          ) : scanDone ? (
            <p className="notice" role="status">
              No direct or flipped patch matches cleared the 16-shift control threshold. Use Blink, Pixel diff, or Challenge A vs B pixels to compare panels directly.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
