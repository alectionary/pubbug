import { strFromU8, unzipSync } from "fflate";
import type * as PdfJsDist from "pdfjs-dist";
import { loadPdfReader } from "./pdf-reader";
import { runDeterministicAudit, type PaperAuditReport } from "./forensics/audit";
import { checkRemainders } from "./remainder";
import {
  buildPreflightReceipt,
  screenJatsXml,
  type PreflightFileHash,
  type PreflightFinding,
  type PreflightPrivacyMode,
  type PreflightReceipt,
} from "./domain/preflight-gate";
import {
  scanContextGuardrails,
  type AdvancedFinding,
  type ContextGuardrail,
} from "./forensics/advanced";
import { scanClinicalAndMatrixTables } from "./forensics/clinical-tables";
import { scanRegressionTables } from "./forensics/stat-table";
import { runRegisteredAdvancedScanners } from "./forensics/scanner-registry";
import { runLogicChecks, type LogicFinding } from "./forensics/logic-checks";
import { runPhraseScan, type PhraseFinding } from "./forensics/phrases";
import type { SpreadsheetAnomaly } from "./forensics/xray-sheet";
import type { SpectrumCurve } from "./forensics/spectra";
import type { GrayImage } from "./forensics/panel-challenge";
import type { CalculationReview } from "./domain/calculation-review";

export const LOCAL_DOSSIER_EXTENSIONS = new Set([
  ".pdf",
  ".docx",
  ".tex",
  ".md",
  ".txt",
  ".qmd",
  ".rmd",
  ".xml",
  ".nxml",
  ".xlsx",
  ".xls",
  ".csv",
  ".tsv",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".py",
  ".ipynb",
  ".r",
  ".sas",
  ".inp",
  ".out",
  ".do",
  ".ado",
  ".m",
  ".jl",
  ".cif",
  ".sdf",
  ".mol",
  ".smi",
  ".smiles",
  ".json",
  ".yaml",
  ".yml",
  ".bib",
  ".ris",
]);

export type RemainderFinding = ReturnType<typeof checkRemainders>[number];

export interface ManuscriptChunk {
  text: string;
  startOffset: number;
  endOffset: number;
  chunkIndex: number;
}

export interface ExtractedPdfResult {
  pageCount: number;
  pages: string[];
  text: string;
}

export interface ExtractedDocxResult {
  text: string;
  tableCount: number;
  paragraphCount: number;
}

export interface LocalManuscriptAuditResult {
  scannedCharCount: number;
  chunksScanned: number;
  detectorsRun: number;
  tablesParsed: number;
  detectorErrors: string[];
  consistent: number;
  inconclusive: number;
  calculationReview: CalculationReview;
  numberChecks: PaperAuditReport["numberChecks"];
  remainderChecks: RemainderFinding[];
  statChecks: PaperAuditReport["statChecks"];
  grimChecks: PaperAuditReport["grimChecks"];
  phraseChecks: PhraseFinding[];
  advancedChecks: AdvancedFinding[];
  logicChecks: LogicFinding[];
  contextGuardrails: ContextGuardrail[];
  totalFlags: number;
}

export interface LocalDossierInputFile {
  filePath: string;
  bytes: Uint8Array;
}

export interface LocalDossierOptions {
  targetPath?: string | undefined;
  files?: LocalDossierInputFile[] | undefined;
  privacyMode?: PreflightPrivacyMode | undefined;
  maxFiles?: number | undefined;
  includeWording?: boolean | undefined;
  maxChunkChars?: number | undefined;
}

export interface LocalDossierAuditResult {
  receipt: PreflightReceipt;
  summary: {
    filesDiscovered: number;
    filesTruncated: boolean;
    manuscriptsAudited: number;
    pagesExtracted: number;
    docxTablesExtracted: number;
    chunksScanned: number;
    detectorsRun: number;
    tablesParsed: number;
    codeFilesAudited: number;
    spreadsheetsAudited: number;
    imagesAudited: number;
  };
  bibIdentifiers: string[];
}

interface PdfLayoutItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

function asPdfLayoutItem(raw: unknown): PdfLayoutItem | null {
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
  const rawHeight =
    typeof rec.height === "number" && Number.isFinite(rec.height) && rec.height > 0
      ? rec.height
      : Math.max(a, d, 10);
  return { str: rec.str, x, y, width, height: rawHeight };
}

export function formatPdfTextItems(items: ReadonlyArray<unknown>): string {
  const lines: string[] = [];
  let currentLine = "";
  let hasActiveLine = false;
  let rowY = 0;
  let rowH = 10;
  let prevEndX = 0;
  let prevTrailingSpace = false;
  let sawSpaceGap = false;

  for (const raw of items) {
    const item = asPdfLayoutItem(raw);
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

async function loadPdfEngine(): Promise<typeof PdfJsDist> {
  if (typeof window !== "undefined") {
    return loadPdfReader();
  }
  return import("pdfjs-dist/legacy/build/pdf.mjs");
}

function toPureUint8Array(data: Uint8Array | ArrayBuffer): Uint8Array {
  const view =
    data instanceof Uint8Array
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);
  const out = new Uint8Array(view.byteLength);
  out.set(view);
  return out;
}

export async function extractLocalPdfPages(
  data: Uint8Array | ArrayBuffer,
  onProgress?: (page: number, total: number) => void,
): Promise<string[]> {
  const bytes = toPureUint8Array(data);
  const pdf = await loadPdfEngine();
  const task = pdf.getDocument({
    data: bytes,
    isEvalSupported: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      onProgress?.(i, doc.numPages);
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      pages.push(formatPdfTextItems(content.items));
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

export async function extractLocalPdfText(
  data: Uint8Array | ArrayBuffer,
  onProgress?: (page: number, total: number) => void,
): Promise<ExtractedPdfResult> {
  const pages = await extractLocalPdfPages(data, onProgress);
  const text = pages
    .map((pageText, idx) => `[Page ${idx + 1}]\n${pageText}`)
    .join("\n\n")
    .trim();
  return {
    pageCount: pages.length,
    pages,
    text,
  };
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number(dec);
      return Number.isFinite(code) && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    })
    .replace(/&nbsp;/g, " ")
    .replace(/&minus;/g, "-")
    .replace(/&plusmn;/g, "±")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function extractWordParagraphText(paragraphXml: string): string {
  const prepared = paragraphXml
    .replace(/<w:tab\b[^>]*\/>/gi, "\t")
    .replace(/<w:(?:br|cr)\b[^>]*\/>/gi, "\n");
  const pieces: string[] = [];
  const tokenRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|(\t|\n)/gi;
  let hasRunTokens = false;
  for (const m of prepared.matchAll(tokenRe)) {
    hasRunTokens = true;
    if (m[1] !== undefined) {
      pieces.push(decodeXmlEntities(m[1]));
    } else if (m[2] !== undefined) {
      pieces.push(m[2]);
    }
  }
  const rawText = hasRunTokens
    ? pieces.join("")
    : decodeXmlEntities(prepared.replace(/<[^>]+>/g, ""));
  return rawText
    .replace(/\r\n?/g, "\n")
    .replace(/[ \u00a0]+/g, " ")
    .replace(/ *\t */g, "\t")
    .trim();
}

function extractTopLevelBlocks(
  xml: string,
  tagName: string,
): Array<{ start: number; end: number; inner: string }> {
  const blocks: Array<{ start: number; end: number; inner: string }> = [];
  const re = new RegExp(`<(\\/?)${tagName}(?=[\\s/>])([^>]*)>`, "gi");
  let depth = 0;
  let blockStart = -1;
  let innerStart = -1;

  for (const m of xml.matchAll(re)) {
    const idx = m.index ?? -1;
    if (idx < 0) continue;
    const isClose = m[1] === "/";
    const attrs = m[2] ?? "";
    const isSelfClosing = !isClose && /\/\s*$/.test(attrs);
    if (isSelfClosing) continue;
    if (!isClose) {
      if (depth === 0) {
        blockStart = idx;
        innerStart = idx + m[0].length;
      }
      depth++;
    } else if (depth > 0) {
      depth--;
      if (depth === 0 && blockStart >= 0 && innerStart >= 0) {
        blocks.push({
          start: blockStart,
          end: idx + m[0].length,
          inner: xml.slice(innerStart, idx),
        });
        blockStart = -1;
        innerStart = -1;
      }
    }
  }
  return blocks;
}

function extractWordTableLines(tableInnerXml: string): string[] {
  const rowBlocks = extractTopLevelBlocks(tableInnerXml, "w:tr");
  const rows: string[] = [];
  for (const row of rowBlocks) {
    const cellBlocks = extractTopLevelBlocks(row.inner, "w:tc");
    const cells: string[] = [];
    for (const cell of cellBlocks) {
      const nestedTables = extractTopLevelBlocks(cell.inner, "w:tbl");
      if (nestedTables.length > 0) {
        const nestedLines: string[] = [];
        for (const nt of nestedTables) {
          nestedLines.push(...extractWordTableLines(nt.inner));
        }
        if (nestedLines.length > 0) {
          cells.push(nestedLines.join(" / ").replace(/\t/g, " "));
          continue;
        }
      }
      const pBlocks = extractTopLevelBlocks(cell.inner, "w:p");
      const cellParts = pBlocks
        .map((p) => extractWordParagraphText(p.inner).replace(/[\t\n]+/g, " ").trim())
        .filter(Boolean);
      cells.push(cellParts.join(" ").replace(/\s+/g, " ").trim());
    }
    if (cells.some((c) => c.length > 0)) {
      rows.push(cells.join("\t"));
    }
  }
  return rows;
}

export function extractLocalDocxText(
  data: Uint8Array | ArrayBuffer,
): ExtractedDocxResult {
  const bytes = toPureUint8Array(data);
  const archive = unzipSync(bytes, {
    filter: (f) => f.name === "word/document.xml" && f.originalSize < 50_000_000,
  });
  const docBytes = archive["word/document.xml"];
  if (!docBytes) {
    throw new Error("DOCX archive does not contain word/document.xml.");
  }

  const rawXml = strFromU8(docBytes).replace(/<w:del\b[\s\S]*?<\/w:del>/gi, "");
  const bodyMatch = rawXml.match(/<w:body\b[^>]*>([\s\S]*?)<\/w:body>/i);
  const bodyXml = bodyMatch?.[1] ?? rawXml;

  const tables = extractTopLevelBlocks(bodyXml, "w:tbl");
  const chunks: string[] = [];
  let cursor = 0;
  let paragraphCount = 0;

  const collectParagraphs = (segment: string) => {
    const pBlocks = extractTopLevelBlocks(segment, "w:p");
    for (const p of pBlocks) {
      const text = extractWordParagraphText(p.inner);
      if (text) {
        chunks.push(text);
        paragraphCount++;
      }
    }
  };

  for (const tbl of tables) {
    if (tbl.start > cursor) {
      collectParagraphs(bodyXml.slice(cursor, tbl.start));
    }
    const tableLines = extractWordTableLines(tbl.inner);
    if (tableLines.length > 0) {
      chunks.push(tableLines.join("\n"));
    }
    cursor = tbl.end;
  }

  if (cursor < bodyXml.length) {
    collectParagraphs(bodyXml.slice(cursor));
  }

  return {
    text: chunks.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    tableCount: tables.length,
    paragraphCount,
  };
}

function extractJatsTableTabText(tableXml: string): string {
  const rows: string[] = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  const cellRe = /<(t[dh])\b[^>]*?(?:\/>|>([\s\S]*?)<\/\1>)/gi;
  for (const tr of tableXml.matchAll(trRe)) {
    const inner = tr[1] ?? "";
    const cells: string[] = [];
    for (const cell of inner.matchAll(cellRe)) {
      const content = cell[2];
      const text =
        content === undefined
          ? ""
          : decodeXmlEntities(content.replace(/<[^>]+>/g, " "))
              .replace(/\s+/g, " ")
              .trim();
      cells.push(text);
    }
    if (cells.some((c) => c.length > 0)) {
      rows.push(cells.join("\t"));
    }
  }
  return `\n${rows.join("\n")}\n`;
}

export function normalizeLatexForAudit(tex: string): string {
  let out = tex
    .replace(/^[ \t]*%[^\n]*/gm, "")
    .replace(/(^|[^\d\\])((?:\\\\)*)%[^\n]*/g, "$1$2")
    .replace(/\\%/g, "%")
    .replace(/\\sqrt\{([^{}\n]*)\}/g, "sqrt($1)")
    .replace(
      /(\d+(?:\.\d+)?)\s*\\times\s*10\^\{\s*([+-]?\d+)\s*\}/g,
      "$1e$2",
    )
    .replace(/(\d+(?:\.\d+)?)\s*\\times\s*10\^\s*([+-]?\d)\b/g, "$1e$2")
    .replace(
      /(\d+(?:\.\d+)?)\s*\\cdot\s*10\^\{\s*([+-]?\d+)\s*\}/g,
      "$1e$2",
    )
    .replace(/\\pm\b/g, "±")
    .replace(/\\times\b/g, "×")
    .replace(/\\leq?\b/g, "<=")
    .replace(/\\geq?\b/g, ">=")
    .replace(/\\neq?\b/g, "!=")
    .replace(/\\approx\b/g, "≈")
    .replace(/\\chi\s*\^\s*\{?\s*2\s*\}?/g, "χ²");

  const inlineMacroRe =
    /\\(?:textbf|textit|emph|texttt|textrm|mathrm|mathbf|mathit|text)\{([^{}\n]*)\}/g;
  for (let pass = 0; pass < 3; pass++) {
    const next = out.replace(inlineMacroRe, "$1");
    if (next === out) break;
    out = next;
  }

  return out
    .replace(
      /\\\(|\\\)|\\\[|\\\]/g,
      (match: string, offset: number, str: string) => {
        const prev = offset > 0 ? (str[offset - 1] ?? "") : "";
        const next = str[offset + match.length] ?? "";
        if (
          !prev ||
          !next ||
          /[\s([{'"`-]/.test(prev) ||
          /[\s.,;:!?)\]}'"`-]/.test(next)
        ) {
          return "";
        }
        return " ";
      },
    )
    .replace(
      /(^|[^\\])((?:\\\\)*)\$\$?/g,
      (match: string, p1: string, p2: string, offset: number, str: string) => {
        const next = str[offset + match.length] ?? "";
        const prevIsBoundary = p2.length === 0 && (!p1 || /[\s([{'"`-]/.test(p1));
        if (
          prevIsBoundary ||
          !next ||
          /[\s.,;:!?)\]}'"`-]/.test(next)
        ) {
          return `${p1}${p2}`;
        }
        return `${p1}${p2} `;
      },
    );
}

function isRadicalProductInText(text: string, excerpt: string): boolean {
  let pos = text.indexOf(excerpt);
  if (pos < 0) return false;
  while (pos >= 0) {
    const before = text.slice(Math.max(0, pos - 6), pos);
    if (!/(?:[√∛∜]|sqrt\s*\()\s*$/i.test(before)) {
      return false;
    }
    pos = text.indexOf(excerpt, pos + excerpt.length);
  }
  return true;
}

export function extractJatsFullText(xml: string): string {
  const cleaned = xml
    .replace(/<ref-list[\s\S]*?<\/ref-list>/gi, " ")
    .replace(/<(?:script|style)[\s\S]*?<\/(?:script|style)>/gi, " ")
    .replace(/<table(?=\s|>)[^>]*>[\s\S]*?<\/table>/gi, (m) =>
      extractJatsTableTabText(m),
    )
    .replace(/<\/(?:tr|p|title|label|caption|sec|abstract|table-wrap)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decodeXmlEntities(cleaned)
    .replace(/[ \u00a0]+/g, " ")
    .replace(/ *\t */g, "\t")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

export function chunkManuscriptText(
  text: string,
  maxChunkChars = 160000,
  overlapChars = 2000,
): ManuscriptChunk[] {
  const safeMax = Math.max(10000, maxChunkChars);
  const safeOverlap = Math.max(0, Math.min(overlapChars, Math.floor(safeMax * 0.15)));
  if (text.length <= safeMax) {
    return [{ text, startOffset: 0, endOffset: text.length, chunkIndex: 0 }];
  }

  const chunks: ManuscriptChunk[] = [];
  let start = 0;
  let chunkIndex = 0;

  while (start < text.length) {
    const hardEnd = Math.min(text.length, start + safeMax);
    let end = hardEnd;
    if (hardEnd < text.length) {
      const windowSlice = text.slice(start, hardEnd);
      const minPreferred = Math.floor(windowSlice.length * 0.65);
      const minFallback = Math.floor(windowSlice.length * 0.8);

      const pageIdx = windowSlice.lastIndexOf("\n[Page ");
      if (pageIdx >= minPreferred) {
        end = start + pageIdx + 1;
      } else {
        let headingBreak = -1;
        const headingRe = /\n(?:#{1,6}\s|\\(?:chapter|section|subsection)\b|Chapter\s+\d|Section\s+\d)/gi;
        for (const m of windowSlice.matchAll(headingRe)) {
          if (m.index !== undefined && m.index >= minPreferred) {
            headingBreak = m.index + 1;
          }
        }
        if (headingBreak > 0) {
          end = start + headingBreak;
        } else {
          const blankIdx = windowSlice.lastIndexOf("\n\n");
          if (blankIdx >= minPreferred) {
            end = start + blankIdx + 2;
          } else {
            const nlIdx = windowSlice.lastIndexOf("\n");
            if (nlIdx >= minFallback) {
              end = start + nlIdx + 1;
            }
          }
        }
      }
    }

    if (end <= start) end = hardEnd;
    chunks.push({
      text: text.slice(start, end),
      startOffset: start,
      endOffset: end,
      chunkIndex,
    });
    chunkIndex++;

    if (end >= text.length) break;
    let nextStart = Math.max(start + 1, end - safeOverlap);
    if (nextStart < end) {
      const snapNewline = text.indexOf("\n", nextStart);
      if (snapNewline >= 0 && snapNewline < end) {
        nextStart = snapNewline + 1;
      }
    }
    if (nextStart <= start) nextStart = end;
    start = nextStart;
  }

  return chunks;
}

export function scanAdvancedAndLogicText(text: string): {
  advancedChecks: AdvancedFinding[];
  logicChecks: LogicFinding[];
  phraseChecks: PhraseFinding[];
  contextGuardrails: ContextGuardrail[];
  tablesParsed: number;
  detectorsRun: number;
  detectorErrors: string[];
} {
  const detectorErrors: string[] = [];
  let detectorsRun = 0;

  const runIsolated = <T>(name: string, fn: () => T, fallback: T): T => {
    detectorsRun++;
    try {
      return fn();
    } catch {
      detectorErrors.push(name);
      return fallback;
    }
  };

  const clinicalResult = runIsolated(
    "clinical_tables",
    () => scanClinicalAndMatrixTables(text),
    { tablesParsed: 0, findings: [] },
  );
  const regTableResult = runIsolated(
    "regression_tables",
    () => scanRegressionTables(text),
    { tablesParsed: 0, findings: [] },
  );

  const advancedChecks: AdvancedFinding[] = [
    ...runRegisteredAdvancedScanners(text, runIsolated),
    ...clinicalResult.findings,
    ...regTableResult.findings,
  ];

  const logicChecks = runIsolated("logic_checks", () => runLogicChecks(text), []);
  const phraseChecks = runIsolated("phrases", () => runPhraseScan(text), []);
  const contextGuardrails = runIsolated(
    "context_guardrails",
    () => scanContextGuardrails(text),
    [],
  );

  return {
    advancedChecks,
    logicChecks,
    phraseChecks,
    contextGuardrails,
    tablesParsed: Math.max(
      clinicalResult.tablesParsed,
      regTableResult.tablesParsed,
    ),
    detectorsRun,
    detectorErrors,
  };
}

export async function auditLocalManuscriptText(
  text: string,
  options?: { maxChunkChars?: number | undefined; overlapChars?: number | undefined },
): Promise<LocalManuscriptAuditResult> {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      scannedCharCount: 0,
      chunksScanned: 0,
      detectorsRun: 0,
      tablesParsed: 0,
      detectorErrors: [],
      consistent: 0,
      inconclusive: 0,
      calculationReview: { matches: [], inconclusive: 0 },
      numberChecks: [],
      remainderChecks: [],
      statChecks: [],
      grimChecks: [],
      phraseChecks: [],
      advancedChecks: [],
      logicChecks: [],
      contextGuardrails: [],
      totalFlags: 0,
    };
  }

  const chunks = chunkManuscriptText(
    trimmed,
    options?.maxChunkChars ?? 160000,
    options?.overlapChars ?? 2000,
  );

  const numberChecks: PaperAuditReport["numberChecks"] = [];
  const remainderChecks: RemainderFinding[] = [];
  const statChecks: PaperAuditReport["statChecks"] = [];
  const grimChecks: PaperAuditReport["grimChecks"] = [];
  const phraseChecks: PhraseFinding[] = [];
  const advancedChecks: AdvancedFinding[] = [];
  const logicChecks: LogicFinding[] = [];
  const contextGuardrails: ContextGuardrail[] = [];
  const matches: CalculationReview["matches"] = [];
  const detectorErrorSet = new Set<string>();

  const seenNumber = new Set<string>();
  const seenRemainder = new Set<string>();
  const seenStat = new Set<string>();
  const seenGrim = new Set<string>();
  const seenPhrase = new Set<string>();
  const seenAdv = new Set<string>();
  const seenLogic = new Set<string>();
  const seenGuardrail = new Set<string>();
  const seenMatch = new Set<string>();

  let inconclusive = 0;
  let detectorsRun = 0;
  let tablesParsed = 0;

  const runLogicOnce = chunks.length > 1 && trimmed.length <= 2_500_000;
  for (const chunk of chunks) {
    const report = await runDeterministicAudit(
      "",
      chunk.text,
      undefined,
      runLogicOnce ? { skipLogicChecks: true } : undefined,
    );
    detectorsRun = Math.max(
      detectorsRun,
      report.coverage.detectorsRun + (runLogicOnce ? 2 : 1),
    );
    tablesParsed += report.coverage.tablesParsed;
    inconclusive += report.calculationReview.inconclusive;
    for (const err of report.coverage.detectorErrors) detectorErrorSet.add(err);

    for (const m of report.calculationReview.matches) {
      const k = `${m.label}|${m.quote}|${m.reason}`;
      if (!seenMatch.has(k)) {
        seenMatch.add(k);
        matches.push(m);
      }
    }
    for (const c of report.numberChecks) {
      if (
        c.proof.method === "product" &&
        isRadicalProductInText(chunk.text, c.excerpt)
      ) {
        continue;
      }
      const k = `${c.proof.method}|${c.excerpt}|${c.result}`;
      if (!seenNumber.has(k)) {
        seenNumber.add(k);
        numberChecks.push(c);
      }
    }
    for (const r of checkRemainders(chunk.text)) {
      const k = `${r.excerpt}|${r.explanation}`;
      if (!seenRemainder.has(k)) {
        seenRemainder.add(k);
        remainderChecks.push(r);
      }
    }
    for (const s of report.statChecks) {
      const k = `${s.rawMatch}|${s.explanation}`;
      if (!seenStat.has(k)) {
        seenStat.add(k);
        statChecks.push(s);
      }
    }
    for (const g of report.grimChecks) {
      const k = `${g.rawMatch}|${g.explanation}`;
      if (!seenGrim.has(k)) {
        seenGrim.add(k);
        grimChecks.push(g);
      }
    }
    for (const p of report.phraseChecks) {
      const k = `${p.kind}|${p.phrase}|${p.snippet}`;
      if (!seenPhrase.has(k)) {
        seenPhrase.add(k);
        phraseChecks.push(p);
      }
    }
    for (const a of report.advancedChecks) {
      const k = `${a.detector}|${a.label}|${a.excerpt}|${a.explanation}`;
      if (!seenAdv.has(k)) {
        seenAdv.add(k);
        advancedChecks.push(a);
      }
    }
    for (const l of report.logicChecks) {
      const k = `${l.detector}|${l.label}|${l.excerpt}|${l.explanation}`;
      if (!seenLogic.has(k)) {
        seenLogic.add(k);
        logicChecks.push(l);
      }
    }
    for (const cg of report.contextGuardrails) {
      const k = `${cg.kind}|${cg.label}|${cg.snippet}`;
      if (!seenGuardrail.has(k)) {
        seenGuardrail.add(k);
        contextGuardrails.push(cg);
      }
    }
  }

  if (runLogicOnce) {
    try {
      for (const l of runLogicChecks(trimmed)) {
        const k = `${l.detector}|${l.label}|${l.excerpt}|${l.explanation}`;
        if (!seenLogic.has(k)) {
          seenLogic.add(k);
          logicChecks.push(l);
        }
      }
    } catch {
      detectorErrorSet.add("logic_checks_cross_chunk");
    }
  }

  const totalFlags =
    numberChecks.length +
    remainderChecks.length +
    statChecks.length +
    grimChecks.length +
    phraseChecks.length +
    advancedChecks.length +
    logicChecks.length;

  return {
    scannedCharCount: trimmed.length,
    chunksScanned: chunks.length,
    detectorsRun,
    tablesParsed,
    detectorErrors: [...detectorErrorSet],
    consistent: matches.length,
    inconclusive,
    calculationReview: { matches, inconclusive },
    numberChecks,
    remainderChecks,
    statChecks,
    grimChecks,
    phraseChecks,
    advancedChecks,
    logicChecks,
    contextGuardrails,
    totalFlags,
  };
}

function normalizeSeverity(sev: string): PreflightFinding["severity"] {
  if (sev === "CRITICAL" || sev === "HIGH") return "HIGH";
  if (sev === "MEDIUM") return "MEDIUM";
  return "LOW";
}

function splitMarkdownCodeAndProse(source: string): {
  prose: string;
  rCode: string;
  pyCode: string;
} {
  let fenceRe: RegExp | null = null;
  let fenceLang = "";
  const proseLines: string[] = [];
  const rLines: string[] = [];
  const pyLines: string[] = [];

  for (const line of source.replace(/\r\n?/g, "\n").split("\n")) {
    if (fenceRe) {
      if (fenceRe.test(line)) {
        fenceRe = null;
        fenceLang = "";
      } else if (fenceLang === "r") {
        rLines.push(line);
      } else if (fenceLang === "py") {
        pyLines.push(line);
      }
      proseLines.push("");
      continue;
    }
    const openMatch = /^ {0,3}(`{3,}|~{3,})\s*([^\s}]*.*)$/.exec(line);
    const token = openMatch?.[1];
    if (!token) {
      proseLines.push(line);
      continue;
    }
    const header = (openMatch[2] ?? "").toLowerCase();
    if (/^\{?\s*r(?:\b|[\s,}])/.test(header)) fenceLang = "r";
    else if (/^\{?\s*py(?:thon)?(?:\b|[\s,}])/.test(header)) fenceLang = "py";
    else fenceLang = "";
    fenceRe = new RegExp(`^ {0,3}${token[0]}{${token.length},}\\s*$`);
    proseLines.push("");
  }

  return {
    prose: proseLines.join("\n"),
    rCode: rLines.join("\n"),
    pyCode: pyLines.join("\n"),
  };
}

function extractNotebookMarkdown(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as {
      cells?: Array<{ cell_type?: string; source?: string | string[] }>;
    };
    if (!Array.isArray(parsed.cells)) return "";
    return parsed.cells
      .filter((c) => c.cell_type === "markdown")
      .map((c) => (Array.isArray(c.source) ? c.source.join("") : c.source ?? ""))
      .join("\n\n");
  } catch {
    return "";
  }
}

function pushManuscriptFindings(
  filePath: string,
  audit: LocalManuscriptAuditResult,
  findings: PreflightFinding[],
  includeWording: boolean,
): void {
  for (const c of audit.numberChecks) {
    findings.push({
      file: filePath,
      kind: "arithmetic",
      severity: "HIGH",
      location: c.excerpt.slice(0, 140),
      detail: `${c.proof.method}: computed ${c.result} vs printed ${c.proof.reported}`,
      ruleId: `arithmetic.${c.proof.method}`,
    });
  }
  for (const r of audit.remainderChecks) {
    findings.push({
      file: filePath,
      kind: "arithmetic",
      severity: "HIGH",
      location: r.excerpt.slice(0, 140),
      detail: r.explanation,
      ruleId: "arithmetic.remaining_count",
    });
  }
  for (const s of audit.statChecks) {
    findings.push({
      file: filePath,
      kind: "statcheck",
      severity: normalizeSeverity(s.severity),
      location: s.rawMatch,
      detail: s.explanation,
      ruleId: "statcheck",
    });
  }
  for (const g of audit.grimChecks) {
    findings.push({
      file: filePath,
      kind: "grim",
      severity: normalizeSeverity(g.severity),
      location: g.rawMatch,
      detail: g.explanation,
      ruleId: "grim",
    });
  }
  for (const a of audit.advancedChecks) {
    findings.push({
      file: filePath,
      kind: "arithmetic",
      severity: normalizeSeverity(a.severity),
      location: a.excerpt.slice(0, 140),
      detail: `${a.label}: ${a.explanation}`,
      ruleId: `advanced.${a.detector}`,
    });
  }
  for (const l of audit.logicChecks) {
    findings.push({
      file: filePath,
      kind: "arithmetic",
      severity: normalizeSeverity(l.severity),
      location: l.excerpt.slice(0, 140),
      detail: `${l.label}: ${l.explanation}`,
      ruleId: `logic.${l.detector}`,
    });
  }
  if (includeWording) {
    for (const p of audit.phraseChecks) {
      findings.push({
        file: filePath,
        kind: "arithmetic",
        severity: normalizeSeverity(p.severity),
        location: p.snippet.slice(0, 140),
        detail:
          p.kind === "LLM_ARTIFACT"
            ? `Possible unedited LLM artifact "${p.phrase}"`
            : `Tortured phrase "${p.phrase}" (canonical "${p.canonicalTerm}")`,
        ruleId: `phrase.${p.kind.toLowerCase()}`,
      });
    }
  }
}

function extOf(filePath: string): string {
  const dot = filePath.lastIndexOf(".");
  return dot >= 0 ? filePath.slice(dot).toLowerCase() : "";
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof window === "undefined") {
    const { createHash } = await import("node:crypto");
    return createHash("sha256").update(bytes).digest("hex");
  }
  const digest = await crypto.subtle.digest("SHA-256", bytes.slice());
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const SPECTRAL_CSV_HEADER_RE =
  /\b(?:wavelength|wavenumber|raman|ir|ftir|uv|vis|nm|cm-1|absorbance|transmittance|intensity|cps|spectrum|spectra|trace|mz|2theta|retention)\b/i;

const STAT_SIM_CSV_HEADER_RE =
  /\b(?:mean|sd|se|mcse|bias|rmse|mse|power|coverage|pval|p_val|aic|bic|df|chisq|ours|pub|published|diff|difference|gap|icc|quantile|cut_index|rep|cond|cell|n_sig|prop_sig|est|lower|upper|ci|seed|model|param)\b/i;

const CSV_SIM_OUTPUT_PATH_RE =
  /(?:^|[\\/._-])(?:sim|simulation|out|outputs|results|comparison|compare|crosscheck|replay|grid|fits|gaps|summary|cells|effects|residuals|sensitivity|sensitivities|targets)(?:[\\/._-]|$)/i;

const CSV_COMPARISON_COL_RE =
  /\b(?:ours|pub|published|recomputed|printed|diff|difference|gap|hand|closed|openmx|lavaan|mplus|sem|ls|raw|centered|lower|upper|ties|unconditional|threshold|latent|aic|bic|ll|loglik|deviance|df)\b/i;

const CSV_FORMULA_DEPENDENT_KINDS = new Set<SpreadsheetAnomaly["kind"]>([
  "constant_ratio",
  "constant_row_shares",
  "shared_decimal_tails",
  "simplex_mixture",
  "exact_sum_modulus",
  "fixed_triplet_ratios",
]);

function extractCsvHeaderBlock(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const headerLines: string[] = [];
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[,;\t]|$)/.test(trimmed)) break;
    headerLines.push(trimmed);
    if (headerLines.length >= 6) break;
  }
  return headerLines.join(" ");
}

export function shouldSweepCsvSpectra(
  text: string,
  curves: ReadonlyArray<SpectrumCurve>,
): boolean {
  if (curves.length < 2) return false;
  const first = curves[0];
  if (!first || first.points.length < 40) return false;

  const headerBlock = extractCsvHeaderBlock(text);
  const hasSpectralHeader = SPECTRAL_CSV_HEADER_RE.test(headerBlock);
  if (STAT_SIM_CSV_HEADER_RE.test(headerBlock) && !hasSpectralHeader) {
    return false;
  }

  let strictlyInc = true;
  let strictlyDec = true;
  for (let i = 1; i < first.points.length; i++) {
    const prev = first.points[i - 1]?.x;
    const curr = first.points[i]?.x;
    if (prev === undefined || curr === undefined) return false;
    if (curr <= prev) strictlyInc = false;
    if (curr >= prev) strictlyDec = false;
  }
  if (!strictlyInc && !strictlyDec) return false;

  const firstX = first.points[0]?.x ?? 0;
  const isSequentialRowId =
    (firstX === 0 || firstX === 1) &&
    first.points.every(
      (pt, idx) => Number.isInteger(pt.x) && pt.x === firstX + idx,
    );
  if (isSequentialRowId && !hasSpectralHeader) {
    return false;
  }

  return true;
}

export function shouldKeepCsvAnomaly(
  filePath: string,
  anomaly: SpreadsheetAnomaly,
): boolean {
  if (anomaly.kind === "partial_reuse") return false;
  if (CSV_FORMULA_DEPENDENT_KINDS.has(anomaly.kind)) {
    const combined = `${anomaly.title} ${anomaly.detail}`;
    if (
      anomaly.meta?.literalOnly === true ||
      /\b0\s+formulas?\b|\bliteral\b|\bfixed\s+proportions?\b|\bconstant\s+(?:dispersion\s+)?ratio\b|\btriplet\s+ratios?\b|\bmultiples?\s+of\b|\bconvex\s+combinations?\b/i.test(
        combined,
      )
    ) {
      return false;
    }
  }
  if (
    (anomaly.kind === "duplicate_data_rows" ||
      anomaly.kind === "constant_group_sd") &&
    CSV_SIM_OUTPUT_PATH_RE.test(filePath)
  ) {
    return false;
  }
  if (anomaly.kind === "shifted_column" || anomaly.kind === "cloned_column") {
    const combined = `${anomaly.title} ${anomaly.location} ${anomaly.detail}`;
    if (
      CSV_SIM_OUTPUT_PATH_RE.test(filePath) ||
      CSV_COMPARISON_COL_RE.test(combined)
    ) {
      return false;
    }
  }
  return true;
}

export function isBinaryTypesetDocumentImage(gray: GrayImage): boolean {
  const total = gray.data.length;
  if (total === 0) return false;
  let whiteCount = 0;
  let midToneCount = 0;
  for (let i = 0; i < total; i++) {
    const v = gray.data[i] ?? 0;
    if (v >= 240) whiteCount++;
    else if (v > 55) midToneCount++;
  }
  return whiteCount / total >= 0.88 && midToneCount / total <= 0.04;
}

async function discoverLocalFiles(
  targetPath: string,
  maxFiles: number,
): Promise<{ files: LocalDossierInputFile[]; truncated: boolean }> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const resolvedTarget = path.resolve(targetPath);
  const st = await fs.stat(resolvedTarget);
  const paths: string[] = [];
  let truncated = false;

  if (st.isDirectory()) {
    const queue = [resolvedTarget];
    const skipDirs = new Set([
      "node_modules",
      ".venv",
      "__pycache__",
      ".next",
      "dist",
      "build",
    ]);
    while (queue.length > 0 && !truncated) {
      const dir = queue.shift();
      if (!dir) break;
      const entries = await fs
        .readdir(dir, { withFileTypes: true })
        .catch(() => []);
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (entry.name.startsWith(".")) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!skipDirs.has(entry.name)) queue.push(full);
        } else if (LOCAL_DOSSIER_EXTENSIONS.has(extOf(entry.name))) {
          if (paths.length >= maxFiles) {
            truncated = true;
            break;
          }
          paths.push(full);
        }
      }
    }
  } else {
    paths.push(resolvedTarget);
  }

  const out: LocalDossierInputFile[] = [];
  for (const p of paths) {
    const buf = await fs.readFile(p);
    out.push({
      filePath: p,
      bytes: toPureUint8Array(buf),
    });
  }
  return { files: out, truncated };
}

export async function runLocalDossierAudit(
  options: LocalDossierOptions,
): Promise<LocalDossierAuditResult> {
  const privacyMode: PreflightPrivacyMode = options.privacyMode ?? "local-cli";
  const maxFiles = options.maxFiles ?? 1000;
  const includeWording = options.includeWording ?? true;
  const targetLabel = options.targetPath ?? "in-memory-dossier";

  const discovered = options.files
    ? { files: options.files, truncated: false }
    : options.targetPath
      ? await discoverLocalFiles(options.targetPath, maxFiles)
      : { files: [], truncated: false };
  const inputs = discovered.files;

  const fileHashes: PreflightFileHash[] = [];
  const findings: PreflightFinding[] = [];
  const bibIdentifiers: string[] = [];
  let consistent = 0;
  let inconclusive = 0;
  let manuscriptsAudited = 0;
  let pagesExtracted = 0;
  let docxTablesExtracted = 0;
  let chunksScanned = 0;
  let detectorsRun = 0;
  let tablesParsed = 0;
  let codeFilesAudited = 0;
  let spreadsheetsAudited = 0;
  let imagesAudited = 0;

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const bidsFiles: Array<{ name: string; content: string }> = [];
  const { isLikelyBidsFile, auditBidsFiles } = await import("./forensics/bids-audit");

  for (const entry of inputs) {
    const filePath = entry.filePath;
    const ext = extOf(filePath);
    const bytes = entry.bytes;
    fileHashes.push({
      file: filePath,
      sha256: await sha256Hex(bytes),
      bytes: bytes.byteLength,
    });

    if (ext === ".xlsx" || ext === ".xls") {
      spreadsheetsAudited++;
      const { analyzeXlsxBuffer } = await import("./forensics/xray-sheet");
      const { analyzeColumns, parseXlsxBuffer } = await import(
        "./forensics/supplement"
      );
      const ab = bytes.slice().buffer;
      const parsed = await analyzeXlsxBuffer(ab, filePath);
      const supParsed = await parseXlsxBuffer(ab).catch(() => null);
      const prng = supParsed
        ? analyzeColumns(supParsed.columns, {
            fileName: filePath,
            sheetCount: supParsed.sheetCount,
          })
        : { prngHits: [], pairHits: [] };
      for (const a of parsed.anomalies) {
        findings.push({
          file: filePath,
          kind: "spreadsheet",
          severity: normalizeSeverity(a.severity),
          location: `${a.sheet} ${a.location}`,
          detail: a.detail,
          ruleId: `sheet.${a.kind}`,
        });
      }
      for (const p of prng.prngHits) {
        findings.push({
          file: filePath,
          kind: "prng",
          severity: "HIGH",
          location: p.column || filePath,
          detail: `Matched seeded PRNG (${p.familyLabel || p.family} seed ${p.seed})`,
          ruleId: `prng.${p.family}`,
        });
      }
    } else if (ext === ".csv" || ext === ".tsv") {
      const text = decoder.decode(bytes);
      if (isLikelyBidsFile(filePath)) {
        codeFilesAudited++;
        bidsFiles.push({ name: filePath, content: text });
        continue;
      }
      const { auditBarcodeFile, isLikelyBarcodeWhitelistFile } = await import(
        "./forensics/genomics-qc"
      );
      if (isLikelyBarcodeWhitelistFile(filePath, text)) {
        codeFilesAudited++;
        for (const f of auditBarcodeFile({ name: filePath, content: text })) {
          findings.push({
            file: filePath,
            kind: "code",
            severity: normalizeSeverity(f.severity),
            location: `${f.file}:${f.line}`,
            detail: `${f.rule}: ${f.explanation}`,
            ruleId: `code.${f.rule}`,
          });
        }
      } else {
        spreadsheetsAudited++;
        const { analyzeCsvText } = await import("./forensics/xray-sheet");
        const { analyzeColumns, parseDelimitedText } = await import(
          "./forensics/supplement"
        );
        const { parseCsvCurves, sweepSpectraPairs } = await import(
          "./forensics/spectra"
        );
        const parsed = analyzeCsvText(text, filePath);
        for (const a of parsed.anomalies) {
          if (!shouldKeepCsvAnomaly(filePath, a)) continue;
          findings.push({
            file: filePath,
            kind: "spreadsheet",
            severity: normalizeSeverity(a.severity),
            location: a.location,
            detail: a.detail,
            ruleId: `sheet.${a.kind}`,
          });
        }
        const prng = analyzeColumns(parseDelimitedText(text, filePath), {
          fileName: filePath,
          sheetCount: 1,
        });
        for (const p of prng.prngHits) {
          findings.push({
            file: filePath,
            kind: "prng",
            severity: "HIGH",
            location: p.column || filePath,
            detail: `Matched seeded PRNG (${p.familyLabel || p.family} seed ${p.seed})`,
            ruleId: `prng.${p.family}`,
          });
        }
        const curves = parseCsvCurves(text, filePath);
        if (shouldSweepCsvSpectra(text, curves)) {
          const sweep = sweepSpectraPairs(curves);
          for (const pair of sweep.flaggedPairs) {
            findings.push({
              file: filePath,
              kind: "spreadsheet",
              severity: pair.verdict === "LIKELY_CLONED_NOISE" ? "HIGH" : "MEDIUM",
              location: `${pair.curveA} vs ${pair.curveB}`,
              detail: `Spectra pair ${pair.verdict} (r=${pair.pearsonR.toFixed(4)}, d2_r=${pair.secondDiffR.toFixed(4)}, relMaxResidual=${pair.relMaxResidual.toExponential(2)})`,
              ruleId: "spectra.cloned_noise",
            });
          }
        }
      }
    } else if (ext === ".xml" || ext === ".nxml") {
      manuscriptsAudited++;
      const xmlText = decoder.decode(bytes);
      const xmlResult = screenJatsXml(xmlText, filePath);
      consistent += xmlResult.consistent;
      inconclusive += xmlResult.review.inconclusive;
      findings.push(...xmlResult.findings);

      const structuredText = extractJatsFullText(xmlText);
      if (structuredText.length > 0) {
        const advAudit = await auditLocalManuscriptText(structuredText, {
          maxChunkChars: options.maxChunkChars,
        });
        chunksScanned += advAudit.chunksScanned;
        detectorsRun = Math.max(detectorsRun, advAudit.detectorsRun);
        tablesParsed += Math.max(xmlResult.tablesExtracted, advAudit.tablesParsed);
        for (const a of advAudit.advancedChecks) {
          findings.push({
            file: filePath,
            kind: "jats-xml",
            severity: normalizeSeverity(a.severity),
            location: a.excerpt.slice(0, 140),
            detail: `${a.label}: ${a.explanation}`,
            ruleId: `jats.${a.detector}`,
          });
        }
        for (const l of advAudit.logicChecks) {
          findings.push({
            file: filePath,
            kind: "jats-xml",
            severity: normalizeSeverity(l.severity),
            location: l.excerpt.slice(0, 140),
            detail: `${l.label}: ${l.explanation}`,
            ruleId: `jats.${l.detector}`,
          });
        }
      }
    } else if (ext === ".py" || ext === ".ipynb") {
      codeFilesAudited++;
      const { auditMlCodeFiles } = await import("./forensics/code-audit");
      const content = decoder.decode(bytes);
      const rep = auditMlCodeFiles([{ name: filePath, content }], filePath);
      for (const f of rep.findings) {
        findings.push({
          file: filePath,
          kind: "code",
          severity: normalizeSeverity(f.severity),
          location: `${f.file}:${f.line}`,
          detail: `${f.rule}: ${f.explanation}`,
          ruleId: `code.${f.rule}`,
        });
      }
      if (ext === ".ipynb") {
        const mdText = extractNotebookMarkdown(content);
        if (mdText.trim()) {
          manuscriptsAudited++;
          const audit = await auditLocalManuscriptText(mdText, {
            maxChunkChars: options.maxChunkChars,
          });
          consistent += audit.consistent;
          inconclusive += audit.inconclusive;
          chunksScanned += audit.chunksScanned;
          detectorsRun = Math.max(detectorsRun, audit.detectorsRun);
          tablesParsed += audit.tablesParsed;
          pushManuscriptFindings(filePath, audit, findings, includeWording);
        }
      }
    } else if (ext === ".r" || ext === ".sas" || ext === ".inp" || ext === ".out") {
      codeFilesAudited++;
      const { auditSemCodeFile } = await import("./forensics/sem-code-audit");
      const { auditRGeneralCodeFile } = await import("./forensics/r-general-code-audit");
      const content = decoder.decode(bytes);
      const semFindings = [
        ...auditSemCodeFile({ name: filePath, content }),
        ...(ext === ".r" ? auditRGeneralCodeFile({ name: filePath, content }) : []),
      ];
      for (const f of semFindings) {
        findings.push({
          file: filePath,
          kind: "code",
          severity: normalizeSeverity(f.severity),
          location: `${f.file}:${f.line}`,
          detail: `${f.rule}: ${f.explanation}`,
          ruleId: `code.${f.rule}`,
        });
      }
    } else if (ext === ".do" || ext === ".ado") {
      codeFilesAudited++;
      const { auditStataCodeFile } = await import("./forensics/stata-code-audit");
      const content = decoder.decode(bytes);
      for (const f of auditStataCodeFile({ name: filePath, content })) {
        findings.push({
          file: filePath,
          kind: "code",
          severity: normalizeSeverity(f.severity),
          location: `${f.file}:${f.line}`,
          detail: `${f.rule}: ${f.explanation}`,
          ruleId: `code.${f.rule}`,
        });
      }
    } else if (ext === ".m") {
      codeFilesAudited++;
      const { auditMatlabCodeFile } = await import("./forensics/matlab-code-audit");
      const content = decoder.decode(bytes);
      for (const f of auditMatlabCodeFile({ name: filePath, content })) {
        findings.push({
          file: filePath,
          kind: "code",
          severity: normalizeSeverity(f.severity),
          location: `${f.file}:${f.line}`,
          detail: `${f.rule}: ${f.explanation}`,
          ruleId: `code.${f.rule}`,
        });
      }
    } else if (ext === ".jl") {
      codeFilesAudited++;
      const { auditJuliaCodeFile } = await import("./forensics/julia-code-audit");
      const content = decoder.decode(bytes);
      for (const f of auditJuliaCodeFile({ name: filePath, content })) {
        findings.push({
          file: filePath,
          kind: "code",
          severity: normalizeSeverity(f.severity),
          location: `${f.file}:${f.line}`,
          detail: `${f.rule}: ${f.explanation}`,
          ruleId: `code.${f.rule}`,
        });
      }
    } else if (ext === ".sdf" || ext === ".mol" || ext === ".smi" || ext === ".smiles") {
      codeFilesAudited++;
      const { auditChemStructureFile } = await import("./forensics/chem-structure-audit");
      const content = decoder.decode(bytes);
      for (const f of auditChemStructureFile({ name: filePath, content })) {
        findings.push({
          file: filePath,
          kind: "code",
          severity: normalizeSeverity(f.severity),
          location: `${f.file}:${f.line}`,
          detail: `${f.rule}: ${f.explanation}`,
          ruleId: `code.${f.rule}`,
        });
      }
    } else if (ext === ".json") {
      if (isLikelyBidsFile(filePath)) {
        codeFilesAudited++;
        bidsFiles.push({ name: filePath, content: decoder.decode(bytes) });
      }
    } else if (ext === ".cif") {
      codeFilesAudited++;
      const { auditCifFile } = await import("./forensics/cif-audit");
      const content = decoder.decode(bytes);
      for (const f of auditCifFile({ name: filePath, content })) {
        findings.push({
          file: filePath,
          kind: "code",
          severity: normalizeSeverity(f.severity),
          location: `${f.file}:${f.line}`,
          detail: `${f.rule}: ${f.explanation}`,
          ruleId: `code.${f.rule}`,
        });
      }
    } else if (ext === ".yaml" || ext === ".yml") {
      const content = decoder.decode(bytes);
      const { auditSeqspecFile, isLikelySeqspecYaml } = await import(
        "./forensics/genomics-qc"
      );
      if (isLikelySeqspecYaml(filePath, content)) {
        codeFilesAudited++;
        for (const f of auditSeqspecFile({ name: filePath, content })) {
          findings.push({
            file: filePath,
            kind: "code",
            severity: normalizeSeverity(f.severity),
            location: `${f.file}:${f.line}`,
            detail: `${f.rule}: ${f.explanation}`,
            ruleId: `code.${f.rule}`,
          });
        }
      }
    } else if (ext === ".bib" || ext === ".ris") {
      const { parseReferenceFile } = await import("./forensics/bibtex");
      const parsed = parseReferenceFile(decoder.decode(bytes));
      bibIdentifiers.push(...parsed.identifiers);
    } else if (ext === ".pdf") {
      manuscriptsAudited++;
      const extracted = await extractLocalPdfText(bytes);
      pagesExtracted += extracted.pageCount;
      if (extracted.text.length > 0) {
        const audit = await auditLocalManuscriptText(extracted.text, {
          maxChunkChars: options.maxChunkChars,
        });
        consistent += audit.consistent;
        inconclusive += audit.inconclusive;
        chunksScanned += audit.chunksScanned;
        detectorsRun = Math.max(detectorsRun, audit.detectorsRun);
        tablesParsed += audit.tablesParsed;
        pushManuscriptFindings(filePath, audit, findings, includeWording);
      }
    } else if (ext === ".docx") {
      manuscriptsAudited++;
      const extracted = extractLocalDocxText(bytes);
      docxTablesExtracted += extracted.tableCount;
      if (extracted.text.length > 0) {
        const audit = await auditLocalManuscriptText(extracted.text, {
          maxChunkChars: options.maxChunkChars,
        });
        consistent += audit.consistent;
        inconclusive += audit.inconclusive;
        chunksScanned += audit.chunksScanned;
        detectorsRun = Math.max(detectorsRun, audit.detectorsRun);
        tablesParsed += Math.max(extracted.tableCount, audit.tablesParsed);
        pushManuscriptFindings(filePath, audit, findings, includeWording);
      }
    } else if (ext === ".qmd" || ext === ".rmd") {
      manuscriptsAudited++;
      const content = decoder.decode(bytes);
      const { prose, rCode, pyCode } = splitMarkdownCodeAndProse(content);
      if (prose.trim()) {
        const audit = await auditLocalManuscriptText(prose, {
          maxChunkChars: options.maxChunkChars,
        });
        consistent += audit.consistent;
        inconclusive += audit.inconclusive;
        chunksScanned += audit.chunksScanned;
        detectorsRun = Math.max(detectorsRun, audit.detectorsRun);
        tablesParsed += audit.tablesParsed;
        pushManuscriptFindings(filePath, audit, findings, includeWording);
      }
      if (rCode.trim()) {
        codeFilesAudited++;
        const { auditSemCodeFile } = await import("./forensics/sem-code-audit");
        for (const f of auditSemCodeFile({ name: `${filePath}.R`, content: rCode })) {
          findings.push({
            file: filePath,
            kind: "code",
            severity: normalizeSeverity(f.severity),
            location: `${filePath}:${f.line}`,
            detail: `${f.rule}: ${f.explanation}`,
            ruleId: `code.${f.rule}`,
          });
        }
      }
      if (pyCode.trim()) {
        codeFilesAudited++;
        const { auditMlCodeFiles } = await import("./forensics/code-audit");
        const rep = auditMlCodeFiles([{ name: `${filePath}.py`, content: pyCode }], filePath);
        for (const f of rep.findings) {
          findings.push({
            file: filePath,
            kind: "code",
            severity: normalizeSeverity(f.severity),
            location: `${filePath}:${f.line}`,
            detail: `${f.rule}: ${f.explanation}`,
            ruleId: `code.${f.rule}`,
          });
        }
      }
    } else if (ext === ".tex" || ext === ".md" || ext === ".txt") {
      const rawContent = decoder.decode(bytes);
      if (ext === ".txt") {
        const { auditBarcodeFile, isLikelyBarcodeWhitelistFile } = await import(
          "./forensics/genomics-qc"
        );
        if (isLikelyBarcodeWhitelistFile(filePath, rawContent)) {
          codeFilesAudited++;
          for (const f of auditBarcodeFile({ name: filePath, content: rawContent })) {
            findings.push({
              file: filePath,
              kind: "code",
              severity: normalizeSeverity(f.severity),
              location: `${f.file}:${f.line}`,
              detail: `${f.rule}: ${f.explanation}`,
              ruleId: `code.${f.rule}`,
            });
          }
          continue;
        }
      }
      manuscriptsAudited++;
      const content = ext === ".tex" ? normalizeLatexForAudit(rawContent) : rawContent;
      const audit = await auditLocalManuscriptText(content, {
        maxChunkChars: options.maxChunkChars,
      });
      consistent += audit.consistent;
      inconclusive += audit.inconclusive;
      chunksScanned += audit.chunksScanned;
      detectorsRun = Math.max(detectorsRun, audit.detectorsRun);
      tablesParsed += audit.tablesParsed;
      pushManuscriptFindings(filePath, audit, findings, includeWording);
    } else if (
      ext === ".png" ||
      ext === ".jpg" ||
      ext === ".jpeg" ||
      ext === ".webp"
    ) {
      imagesAudited++;
      try {
        const { decodeImageBufferToGray } = await import("./forensics/image-decode");
        const { scanGrayCopyMove } = await import("./forensics/panel-challenge");
        const gray = await decodeImageBufferToGray(bytes);
        if (!isBinaryTypesetDocumentImage(gray)) {
          const hits = scanGrayCopyMove(gray, { maxHits: 4 });
          for (const hit of hits) {
            if (hit.challenge.status !== "beats_displaced_controls") continue;
            findings.push({
              file: filePath,
              kind: "arithmetic",
              severity: "HIGH",
              location: `(${Math.round(hit.x1)},${Math.round(hit.y1)}) vs (${Math.round(hit.x2)},${Math.round(hit.y2)}) ${Math.round(hit.w)}x${Math.round(hit.h)}`,
              detail: `Copy-move duplication candidate (r=${hit.score.toFixed(4)}): ${hit.challenge.note}`,
              ruleId: "image.copy_move",
            });
          }
        }
      } catch {
      }
    }
  }

  if (bidsFiles.length > 0) {
    for (const f of auditBidsFiles(bidsFiles)) {
      findings.push({
        file: f.file,
        kind: "code",
        severity: normalizeSeverity(f.severity),
        location: `${f.file}:${f.line}`,
        detail: `${f.rule}: ${f.explanation}`,
        ruleId: `code.${f.rule}`,
      });
    }
  }

  const uniqueBibs = [...new Set(bibIdentifiers)];
  const receipt = buildPreflightReceipt({
    targetPath: targetLabel,
    files: fileHashes,
    findings,
    consistent,
    inconclusive,
    bibIdentifierCount: uniqueBibs.length,
    privacyMode,
  });

  return {
    receipt,
    summary: {
      filesDiscovered: inputs.length,
      filesTruncated: discovered.truncated,
      manuscriptsAudited,
      pagesExtracted,
      docxTablesExtracted,
      chunksScanned,
      detectorsRun,
      tablesParsed,
      codeFilesAudited,
      spreadsheetsAudited,
      imagesAudited,
    },
    bibIdentifiers: uniqueBibs,
  };
}
