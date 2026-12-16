import { loadPdfReader } from "../pdf-reader";
import type { CurvePoint, SpectrumCurve } from "./spectra";

export interface ExtractedPdfPage {
  pageNumber: number;
  width: number;
  height: number;
  imageDataUrl: string;
}

export interface UnpackedPdf {
  filename: string;
  pageCount: number;
  text: string;
  pages: ExtractedPdfPage[];
  curves: SpectrumCurve[];
}

export async function unpackPdfFile(
  buffer: ArrayBuffer,
  filename: string,
  maxRenderPages = 8,
): Promise<UnpackedPdf> {
  const pdf = await loadPdfReader();
  const task = pdf.getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    useSystemFonts: true,
  });

  const doc = await task.promise;
  const pageCount = doc.numPages;
  const textParts: string[] = [];
  const pages: ExtractedPdfPage[] = [];
  const curves: SpectrumCurve[] = [];

  const ops = pdf.OPS;

  try {
    for (let p = 1; p <= Math.min(pageCount, 30); p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ");
      textParts.push(pageText);

      if (p <= maxRenderPages && typeof document !== "undefined") {
        const viewport = page.getViewport({ scale: 1.5 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext("2d");
        if (ctx) {
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          pages.push({
            pageNumber: p,
            width: canvas.width,
            height: canvas.height,
            imageDataUrl: canvas.toDataURL("image/png"),
          });
        }
      }

      if (p <= 15 && curves.length < 36) {
        try {
          const opList = await page.getOperatorList();
          let currentPts: CurvePoint[] = [];
          const flush = () => {
            if (currentPts.length >= 16) {
              const xs = currentPts.map((pt) => pt.x);
              const ys = currentPts.map((pt) => pt.y);
              const dx = Math.max(...xs) - Math.min(...xs);
              const dy = Math.max(...ys) - Math.min(...ys);
              if (dx > 20 && dy > 2) {
                let monotonic = 0;
                for (let k = 1; k < currentPts.length; k++) {
                  const curr = currentPts[k];
                  const prev = currentPts[k - 1];
                  if (curr && prev && curr.x >= prev.x - 0.5) monotonic++;
                }
                const ratio = monotonic / (currentPts.length - 1);
                if (ratio > 0.72 || ratio < 0.28) {
                  curves.push({
                    id: `pdf-p${p}-c${curves.length + 1}`,
                    label: `Page ${p} · Vector path #${curves.length + 1} (${currentPts.length} pts)`,
                    source: filename,
                    points: currentPts.slice(0, 600),
                  });
                }
              }
            }
            currentPts = [];
          };

          for (let i = 0; i < opList.fnArray.length && curves.length < 36; i++) {
            const fn = opList.fnArray[i];
            const args = opList.argsArray[i];
            if (fn === ops.constructPath && Array.isArray(args)) {
              const subOps = args[0] as number[] | undefined;
              const coords = args[1] as number[] | Float32Array | undefined;
              if (Array.isArray(subOps) && coords) {
                let ci = 0;
                const pushCoord = (xIdx: number, yIdx: number) => {
                  const x = coords[xIdx];
                  const y = coords[yIdx];
                  if (x !== undefined && y !== undefined) {
                    currentPts.push({ x, y });
                  }
                };
                for (const sub of subOps) {
                  if (sub === ops.moveTo) {
                    flush();
                    pushCoord(ci, ci + 1);
                    ci += 2;
                  } else if (sub === ops.lineTo) {
                    pushCoord(ci, ci + 1);
                    ci += 2;
                  } else if (sub === ops.curveTo) {
                    pushCoord(ci + 4, ci + 5);
                    ci += 6;
                  } else if (sub === ops.curveTo2 || sub === ops.curveTo3) {
                    pushCoord(ci + 2, ci + 3);
                    ci += 4;
                  } else if (sub === ops.rectangle) {
                    flush();
                    ci += 4;
                  } else if (sub === ops.closePath) {
                    flush();
                  }
                }
                flush();
              }
            } else if (fn === ops.moveTo && Array.isArray(args)) {
              flush();
              currentPts.push({ x: Number(args[0]), y: Number(args[1]) });
            } else if (fn === ops.lineTo && Array.isArray(args)) {
              currentPts.push({ x: Number(args[0]), y: Number(args[1]) });
            } else if (
              fn === ops.stroke ||
              fn === ops.fill ||
              fn === ops.eoFill
            ) {
              flush();
            }
          }
          flush();
        } catch {}
      }
    }
  } finally {
    await doc.destroy();
  }

  return {
    filename,
    pageCount,
    text: textParts.join("\n\n").slice(0, 180000),
    pages,
    curves,
  };
}
