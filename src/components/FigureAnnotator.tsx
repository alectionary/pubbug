"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  FlipHorizontal2,
  ImagePlus,
  RotateCw,
  Trash2,
  Undo2,
  Upload,
} from "lucide-react";
import type { CommentAttachment } from "@/lib/community-meta";
import { api } from "./Account";
import s from "./FigureAnnotator.module.css";

type Box = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
};

type LoadedImage = {
  img: HTMLImageElement;
  name: string;
};

const BOX_COLORS = [
  { hex: "#dc2626", label: "Red" },
  { hex: "#2563eb", label: "Blue" },
  { hex: "#d97706", label: "Amber" },
  { hex: "#059669", label: "Green" },
] as const;

const MAX_CANVAS_WIDTH = 1280;
const MAX_PANEL_HEIGHT = 760;
const MAX_UPLOAD_BYTES = 580000;

function loadImageFile(file: File): Promise<LoadedImage> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Choose a PNG, JPEG, or WebP image file."));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.addEventListener(
      "load",
      () => {
        URL.revokeObjectURL(url);
        resolve({ img, name: file.name || "figure" });
      },
      { once: true },
    );
    img.addEventListener(
      "error",
      () => {
        URL.revokeObjectURL(url);
        reject(new Error("Could not decode that image file."));
      },
      { once: true },
    );
    img.src = url;
  });
}

function encodeCanvasUnderLimit(canvas: HTMLCanvasElement): {
  base64: string;
  bytes: number;
  width: number;
  height: number;
} | null {
  const scales = [1, 0.8, 0.62, 0.48];
  const candidates: Array<[string, number | undefined]> = [
    ["image/webp", 0.88],
    ["image/webp", 0.74],
    ["image/jpeg", 0.84],
    ["image/jpeg", 0.68],
    ["image/jpeg", 0.56],
  ];
  for (const scale of scales) {
    const w = Math.max(16, Math.round(canvas.width * scale));
    const h = Math.max(16, Math.round(canvas.height * scale));
    let target = canvas;
    if (scale < 1) {
      const scaled = document.createElement("canvas");
      scaled.width = w;
      scaled.height = h;
      const ctx = scaled.getContext("2d");
      if (!ctx) continue;
      ctx.drawImage(canvas, 0, 0, w, h);
      target = scaled;
    }
    for (const [mime, quality] of candidates) {
      const dataUrl = target.toDataURL(mime, quality);
      const comma = dataUrl.indexOf(",");
      if (comma < 0) continue;
      const base64 = dataUrl.slice(comma + 1);
      const bytes = Math.floor((base64.length * 3) / 4);
      if (bytes > 32 && bytes <= MAX_UPLOAD_BYTES) {
        return { base64, bytes, width: w, height: h };
      }
    }
  }
  return null;
}

export function FigureAnnotator({
  disabled,
  existing,
  onAttach,
  onRemove,
  onClose,
  onNeedSignIn,
}: {
  disabled?: boolean;
  existing?: CommentAttachment | undefined;
  onAttach: (attachment: CommentAttachment) => void;
  onRemove: () => void;
  onClose: () => void;
  onNeedSignIn?: () => void;
}) {
  const [panelA, setPanelA] = useState<LoadedImage | null>(null);
  const [panelB, setPanelB] = useState<LoadedImage | null>(null);
  const [flipB, setFlipB] = useState(false);
  const [rotateB, setRotateB] = useState(false);
  const [color, setColor] = useState<string>(BOX_COLORS[0].hex);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [draftBox, setDraftBox] = useState<Box | null>(null);
  const [caption, setCaption] = useState(existing?.caption || "");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragOrigin = useRef<{ x: number; y: number } | null>(null);

  const canvasDims = (() => {
    if (!panelA) return { width: 0, height: 0, gap: 0, wA: 0, hA: 0, wB: 0, hB: 0 };
    if (!panelB) {
      const scale = Math.min(
        1,
        MAX_CANVAS_WIDTH / panelA.img.naturalWidth,
        MAX_PANEL_HEIGHT / panelA.img.naturalHeight,
      );
      const wA = Math.max(16, Math.round(panelA.img.naturalWidth * scale));
      const hA = Math.max(16, Math.round(panelA.img.naturalHeight * scale));
      return { width: wA, height: hA, gap: 0, wA, hA, wB: 0, hB: 0 };
    }
    const gap = 14;
    const targetH = Math.min(
      MAX_PANEL_HEIGHT,
      Math.max(panelA.img.naturalHeight, panelB.img.naturalHeight),
    );
    const rawWA = (panelA.img.naturalWidth / panelA.img.naturalHeight) * targetH;
    const rawWB = (panelB.img.naturalWidth / panelB.img.naturalHeight) * targetH;
    const totalRaw = rawWA + rawWB + gap;
    const fit = Math.min(1, MAX_CANVAS_WIDTH / totalRaw);
    const wA = Math.max(16, Math.round(rawWA * fit));
    const hA = Math.max(16, Math.round(targetH * fit));
    const wB = Math.max(16, Math.round(rawWB * fit));
    const hB = Math.max(16, Math.round(targetH * fit));
    return { width: wA + gap + wB, height: Math.max(hA, hB), gap, wA, hA, wB, hB };
  })();

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !panelA || canvasDims.width === 0) return;
    canvas.width = canvasDims.width;
    canvas.height = canvasDims.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(panelA.img, 0, 0, canvasDims.wA, canvasDims.hA);

    if (panelB && canvasDims.wB > 0) {
      const offsetX = canvasDims.wA + canvasDims.gap;
      ctx.save();
      ctx.translate(offsetX + canvasDims.wB / 2, canvasDims.hB / 2);
      if (rotateB) ctx.rotate(Math.PI);
      if (flipB) ctx.scale(-1, 1);
      ctx.drawImage(
        panelB.img,
        -canvasDims.wB / 2,
        -canvasDims.hB / 2,
        canvasDims.wB,
        canvasDims.hB,
      );
      ctx.restore();

      ctx.fillStyle = "rgba(17, 24, 39, 0.78)";
      ctx.fillRect(8, 8, 68, 22);
      ctx.fillRect(offsetX + 8, 8, 68, 22);
      ctx.fillStyle = "#ffffff";
      ctx.font = "600 12px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillText("Panel A", 16, 23);
      ctx.fillText("Panel B", offsetX + 16, 23);
    }

    const strokeWidth = Math.max(3, Math.round(canvas.width / 260));
    for (const b of draftBox ? [...boxes, draftBox] : boxes) {
      ctx.save();
      ctx.strokeStyle = b.color;
      ctx.lineWidth = strokeWidth;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.restore();
    }
  }, [panelA, panelB, flipB, rotateB, boxes, draftBox, canvasDims]);

  useEffect(() => {
    draw();
  }, [draw]);

  async function pickFile(slot: "A" | "B", file: File | undefined) {
    if (!file) return;
    setStatus("");
    try {
      const loaded = await loadImageFile(file);
      if (slot === "A") {
        setPanelA(loaded);
        setBoxes([]);
      } else {
        setPanelB(loaded);
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Could not load image.");
    }
  }

  function canvasPoint(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled || busy) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const pt = canvasPoint(event);
    dragOrigin.current = pt;
    setDraftBox({ id: `box:${Date.now()}`, x: pt.x, y: pt.y, w: 0, h: 0, color });
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!dragOrigin.current || !draftBox) return;
    const pt = canvasPoint(event);
    setDraftBox({
      ...draftBox,
      x: Math.min(dragOrigin.current.x, pt.x),
      y: Math.min(dragOrigin.current.y, pt.y),
      w: Math.abs(pt.x - dragOrigin.current.x),
      h: Math.abs(pt.y - dragOrigin.current.y),
    });
  }

  function onPointerUp() {
    if (!dragOrigin.current || !draftBox) return;
    dragOrigin.current = null;
    if (draftBox.w >= 8 && draftBox.h >= 8 && boxes.length < 40) {
      setBoxes((prev) => [...prev, draftBox]);
    }
    setDraftBox(null);
  }

  async function uploadAnnotated() {
    const canvas = canvasRef.current;
    if (!canvas || !panelA) return;
    setBusy(true);
    setStatus("");
    try {
      const account = await api();
      if (!account.handle) {
        onNeedSignIn?.();
        setStatus(
          "Sign in or choose a PubBug name in the form below, then click Upload & attach figure again.",
        );
        return;
      }
      const encoded = encodeCanvasUnderLimit(canvas);
      if (!encoded) {
        setStatus(
          "Could not compress image under 600 KB. Try cropping to the relevant panels.",
        );
        return;
      }
      const res = await fetch("/api/comment-images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          as: account.handle,
          data: encoded.base64,
          width: encoded.width,
          height: encoded.height,
        }),
      });
      const out = (await res.json()) as {
        id?: string;
        url?: string;
        sha256?: string;
        width?: number;
        height?: number;
        error?: string;
      };
      if (!res.ok || !out.id || !out.url || !out.sha256 || !out.width || !out.height) {
        setStatus(out.error || "Upload failed. Try again.");
        return;
      }
      const transformNotes = [
        panelB ? "Side-by-side comparison" : "",
        panelB && flipB ? "Panel B flipped horizontally" : "",
        panelB && rotateB ? "Panel B rotated 180°" : "",
      ]
        .filter(Boolean)
        .join(" · ");
      onAttach({
        id: out.id,
        url: out.url,
        sha256: out.sha256,
        width: out.width,
        height: out.height,
        ...(caption.trim() ? { caption: caption.trim().slice(0, 240) } : {}),
        ...(boxes.length > 0 ? { boxes: boxes.length } : {}),
        ...(transformNotes ? { transforms: transformNotes } : {}),
      });
      setStatus("Annotated figure uploaded and attached to your draft.");
      onClose();
    } catch {
      setStatus("Could not upload image right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={s.panel}
      role="region"
      aria-label="Annotate and attach a figure"
      onPaste={(e) => {
        const file = [...(e.clipboardData?.files ?? [])].find((f) =>
          f.type.startsWith("image/"),
        );
        if (file) {
          e.preventDefault();
          void pickFile(panelA ? "B" : "A", file);
        }
      }}
    >
      <div className={s.head}>
        <strong>
          <ImagePlus size={15} aria-hidden="true" /> Attach annotated figure
        </strong>
        <button type="button" className={s.close} onClick={onClose}>
          Close
        </button>
      </div>
      <p className={s.hint}>
        Load one figure or two panels side by side (or paste an image). Drag on the image to draw color-coded highlight boxes. EXIF metadata is stripped locally in your browser before upload.
      </p>

      {existing && (
        <div className={s.attachedRow}>
          <span>Attached figure ({existing.width}×{existing.height}px)</span>
          <button type="button" className="run compact-btn" onClick={onRemove}>
            Remove attached figure
          </button>
        </div>
      )}

      <div className={s.pickers}>
        <label className={s.fileBtn}>
          <span>{panelA ? `Panel A: ${panelA.name}` : "Choose Panel A (PNG/JPEG/WebP)"}</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={disabled || busy}
            onChange={(e) => void pickFile("A", e.target.files?.[0])}
          />
        </label>
        {panelA && (
          <label className={s.fileBtn}>
            <span>{panelB ? `Panel B: ${panelB.name}` : "+ Add Panel B side by side"}</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={disabled || busy}
              onChange={(e) => void pickFile("B", e.target.files?.[0])}
            />
          </label>
        )}
      </div>

      {panelA && (
        <>
          <div className={s.toolbar}>
            <div className={s.swatches} role="group" aria-label="Box color">
              {BOX_COLORS.map((swatch) => (
                <button
                  key={swatch.hex}
                  type="button"
                  aria-label={swatch.label + " highlight box"}
                  aria-pressed={color === swatch.hex}
                  className={s.swatch}
                  style={{ backgroundColor: swatch.hex }}
                  onClick={() => setColor(swatch.hex)}
                />
              ))}
            </div>
            <button
              type="button"
              className={s.toolBtn}
              disabled={!boxes.length || busy}
              onClick={() => setBoxes((prev) => prev.slice(0, -1))}
            >
              <Undo2 size={14} aria-hidden="true" /> Undo box
            </button>
            <button
              type="button"
              className={s.toolBtn}
              disabled={!boxes.length || busy}
              onClick={() => setBoxes([])}
            >
              <Trash2 size={14} aria-hidden="true" /> Clear ({boxes.length})
            </button>
            {panelB && (
              <>
                <button
                  type="button"
                  className={s.toolBtn}
                  aria-pressed={flipB}
                  onClick={() => setFlipB(!flipB)}
                >
                  <FlipHorizontal2 size={14} aria-hidden="true" /> Flip B
                </button>
                <button
                  type="button"
                  className={s.toolBtn}
                  aria-pressed={rotateB}
                  onClick={() => setRotateB(!rotateB)}
                >
                  <RotateCw size={14} aria-hidden="true" /> Rotate B 180°
                </button>
              </>
            )}
          </div>

          <div className={s.canvasWrap}>
            <canvas
              ref={canvasRef}
              className={s.canvas}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            />
          </div>

          <label className={s.captionField}>
            <span>Figure note / panel locations (optional)</span>
            <input
              type="text"
              maxLength={240}
              disabled={disabled || busy}
              placeholder="e.g. Fig. 3B lane 2 (left) vs Fig. 5D lane 4 (right, flipped horizontally)"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
            />
          </label>

          <div className={s.actions}>
            <button
              type="button"
              className="cta"
              disabled={disabled || busy}
              onClick={() => void uploadAnnotated()}
            >
              <Upload size={14} aria-hidden="true" />
              {busy ? "Uploading…" : "Upload & attach figure"}
            </button>
            <small className={s.metaNote}>
              Public once posted · SHA-256 hash recorded · Any flip/rotation on Panel B is disclosed automatically.
            </small>
          </div>
        </>
      )}

      {status && (
        <p className={s.status} role="status">
          {status}
        </p>
      )}
    </div>
  );
}
