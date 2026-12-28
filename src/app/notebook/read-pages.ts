import { loadPdfReader } from "@/lib/pdf-reader";

export const limit = 2500000;

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

function toPositionedTextItem(raw: unknown): PositionedTextItem | null {
  if (!raw || typeof raw !== "object" || !("str" in raw)) return null;
  const rec = raw as {
    str?: unknown;
    transform?: unknown;
    width?: unknown;
    height?: unknown;
  };
  if (typeof rec.str !== "string") return null;
  const tr = Array.isArray(rec.transform) ? rec.transform : null;
  const x = tr && typeof tr[4] === "number" ? tr[4] : 0;
  const y = tr && typeof tr[5] === "number" ? tr[5] : 0;
  const a = tr && typeof tr[0] === "number" ? Math.abs(tr[0]) : 0;
  const d = tr && typeof tr[3] === "number" ? Math.abs(tr[3]) : 0;
  const width =
    typeof rec.width === "number" && Number.isFinite(rec.width) ? rec.width : 0;
  const height =
    typeof rec.height === "number" && Number.isFinite(rec.height) && rec.height > 0
      ? rec.height
      : Math.max(a, d, 10);
  return { str: rec.str, x, y, width, height };
}

export function reconstructPdfPageText(items: ReadonlyArray<unknown>): string {
  const lines: string[] = [];
  let currentLine = "";
  let hasActiveLine = false;
  let rowY = 0;
  let rowH = 10;
  let prevEndX = 0;
  let prevTrailingSpace = false;
  let sawSpaceGap = false;

  for (const raw of items) {
    const item = toPositionedTextItem(raw);
    if (!item) continue;
    const trimmed = item.str.trim();
    if (!trimmed) {
      if (item.str.length > 0) sawSpaceGap = true;
      continue;
    }

    const leadingSpace = /^\s/.test(item.str);
    const trailingSpace = /\s$/.test(item.str);
    const endX = item.x + Math.max(0, item.width);

    if (!hasActiveLine) {
      currentLine = trimmed;
      hasActiveLine = true;
      rowY = item.y;
      rowH = item.height;
      prevEndX = endX;
      prevTrailingSpace = trailingSpace;
      sawSpaceGap = false;
      continue;
    }

    const isRadicalGlyph = /^[√∛∜]+$/.test(trimmed);
    const refH = Math.max(rowH, item.height);
    const yTol = Math.max(2.5, refH * 0.45);
    const keepRadicalOnRow =
      isRadicalGlyph &&
      item.x >= prevEndX - 4 &&
      Math.abs(item.y - rowY) <= refH * 1.15;
    const isNewRow =
      !keepRadicalOnRow &&
      (Math.abs(item.y - rowY) > yTol || item.x < prevEndX - Math.max(6, refH * 0.8));

    if (isNewRow) {
      lines.push(currentLine.trimEnd());
      currentLine = trimmed;
      rowY = item.y;
      rowH = item.height;
      prevEndX = endX;
      prevTrailingSpace = trailingSpace;
      sawSpaceGap = false;
      continue;
    }

    const gap = item.x - prevEndX;
    const fontScale = Math.max(6, Math.min(28, refH));
    if (gap >= Math.max(12, fontScale * 1.4)) {
      currentLine += "\t" + trimmed;
    } else if (
      gap >= Math.max(1.4, fontScale * 0.16) ||
      prevTrailingSpace ||
      leadingSpace ||
      sawSpaceGap
    ) {
      currentLine += " " + trimmed;
    } else {
      currentLine += trimmed;
    }

    if (!keepRadicalOnRow && item.height >= rowH * 0.8) {
      rowY = item.y;
      rowH = item.height;
    }
    prevEndX = Math.max(prevEndX, endX);
    prevTrailingSpace = trailingSpace;
    sawSpaceGap = false;
  }

  if (hasActiveLine) {
    lines.push(currentLine.trimEnd());
  }

  return lines
    .map((line) =>
      line
        .replace(/ +\t/g, "\t")
        .replace(/\t +/g, "\t")
        .replace(
          /([√∛∜])\s*(\d+(?:\.\d+)?\s*[×*]\s*\d+(?:\.\d+)?)/g,
          "$1($2)",
        )
        .trimEnd(),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function readPages(file: File, progress: (message: string) => void) {
  if (file.size > 30 * 1024 * 1024) throw Error("Choose a PDF under 30 MB or paste the relevant passages.");
  const pdf = await loadPdfReader();
  const task = pdf.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
  try {
    const doc = await task.promise;
    const pages = [];
    let length = 0;
    for (let i = 1; i <= doc.numPages; i++) {
      progress(`Reading page ${i} of ${doc.numPages}…`);
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const text = reconstructPdfPageText(content.items);
      length += text.length;
      if (length > limit) throw Error("This PDF has too much text. Paste one section at a time.");
      pages.push(text);
      page.cleanup();
    }
    if (!length) throw Error("No readable text. Paste the text from an OCR copy or your original document.");
    return pages;
  } finally {
    await task.destroy();
  }
}
