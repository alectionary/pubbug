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
  scanAnovaEta,
  scanAnovaOmega,
  scanCarlisleBaseline,
  scanContextGuardrails,
  scanMlMetrics,
  scanRegressionCi,
  scanSymmetricCiMidpoint,
  type AdvancedFinding,
  type ContextGuardrail,
} from "./forensics/advanced";
import { scanInlineStats } from "./forensics/inline-stats";
import { scanClinicalAndMatrixTables } from "./forensics/clinical-tables";
import { scanRegressionTables } from "./forensics/stat-table";
import { scanSemFitIndices } from "./forensics/sem-fit";
import { scanSemAdvanced } from "./forensics/sem-advanced";
import { scanClosureFeasibility } from "./forensics/closure";
import { scanPsychometrics } from "./forensics/psychometrics";
import { scanPsychometricsWave2 } from "./forensics/psychometrics-wave2";
import { scanPsychometricsWave3 } from "./forensics/psychometrics-wave3";
import { scanPsychometricsWave4 } from "./forensics/psychometrics-wave4";
import { scanPsychometricsWave5 } from "./forensics/psychometrics-wave5";
import { scanPsychometricsWave6 } from "./forensics/psychometrics-wave6";
import { scanPsychometricsWave7Revelle } from "./forensics/psychometrics-wave7-revelle";
import { scanPsychometricsWave8Preacher } from "./forensics/psychometrics-wave8-preacher";
import { scanPsychometricsWave9Reise } from "./forensics/psychometrics-wave9-reise";
import { scanPsychometricsWave10Borsboom } from "./forensics/psychometrics-wave10-borsboom";
import { scanPsychometricsWave11Thissen } from "./forensics/psychometrics-wave11-thissen";
import { scanPsychometricsWave12Enders } from "./forensics/psychometrics-wave12-enders";
import { scanPsychometricsWave13Icc } from "./forensics/psychometrics-wave13-icc";
import { scanPsychometricsWave14Effects } from "./forensics/psychometrics-wave14-effects";
import { scanPsychometricsWave15Mixture } from "./forensics/psychometrics-wave15-mixture";
import { scanPsychometricsWave16Corr } from "./forensics/psychometrics-wave16-corr";
import { scanIndustrialEngineering } from "./forensics/field-industrial-eng";
import { scanFieldSociology } from "./forensics/field-sociology";
import { scanFieldPersonalityPsych } from "./forensics/field-personality-psych";
import { scanFieldPsychometricsCapstone } from "./forensics/field-psychometrics-capstone";
import { scanFieldOrgPsych } from "./forensics/field-org-psych";
import { runLogicChecks, type LogicFinding } from "./forensics/logic-checks";
import { runPhraseScan, type PhraseFinding } from "./forensics/phrases";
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

    const refH = Math.max(rowH, item.height);
    const yTol = Math.max(2.5, refH * 0.45);
    const isNewRow =
      Math.abs(item.y - rowY) > yTol || item.x < prevEndX - Math.max(6, refH * 0.8);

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

    if (item.height >= rowH * 0.8) {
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
    .map((line) => line.replace(/ +\t/g, "\t").replace(/\t +/g, "\t").trimEnd())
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

function toUint8Array(data: Uint8Array | ArrayBuffer): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

export async function extractLocalPdfPages(
  data: Uint8Array | ArrayBuffer,
  onProgress?: (page: number, total: number) => void,
): Promise<string[]> {
  const bytes = toUint8Array(data).slice();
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
  const bytes = toUint8Array(data);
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
    ...runIsolated("ml_metrics", () => scanMlMetrics(text), []),
    ...runIsolated("anova_eta", () => scanAnovaEta(text), []),
    ...runIsolated("anova_omega", () => scanAnovaOmega(text), []),
    ...runIsolated("regression_ci", () => scanRegressionCi(text), []),
    ...runIsolated(
      "symmetric_ci_midpoint",
      () => scanSymmetricCiMidpoint(text),
      [],
    ),
    ...runIsolated("inline_stats", () => scanInlineStats(text), []),
    ...runIsolated("carlisle_rct", () => scanCarlisleBaseline(text), []),
    ...clinicalResult.findings,
    ...regTableResult.findings,
    ...runIsolated("sem_fit", () => scanSemFitIndices(text), []),
    ...runIsolated("sem_advanced", () => scanSemAdvanced(text), []),
    ...runIsolated("closure_feasibility", () => scanClosureFeasibility(text), []),
    ...runIsolated("psychometrics", () => scanPsychometrics(text), []),
    ...runIsolated("psychometrics_wave2", () => scanPsychometricsWave2(text), []),
    ...runIsolated("psychometrics_wave3", () => scanPsychometricsWave3(text), []),
    ...runIsolated("psychometrics_wave4", () => scanPsychometricsWave4(text), []),
    ...runIsolated("psychometrics_wave5", () => scanPsychometricsWave5(text), []),
    ...runIsolated("psychometrics_wave6", () => scanPsychometricsWave6(text), []),
    ...runIsolated(
      "psychometrics_wave7_revelle",
      () => scanPsychometricsWave7Revelle(text),
      [],
    ),
    ...runIsolated(
      "psychometrics_wave8_preacher",
      () => scanPsychometricsWave8Preacher(text),
      [],
    ),
    ...runIsolated(
      "psychometrics_wave9_reise",
      () => scanPsychometricsWave9Reise(text),
      [],
    ),
    ...runIsolated(
      "psychometrics_wave10_borsboom",
      () => scanPsychometricsWave10Borsboom(text),
      [],
    ),
    ...runIsolated(
      "psychometrics_wave11_thissen",
      () => scanPsychometricsWave11Thissen(text),
      [],
    ),
    ...runIsolated(
      "psychometrics_wave12_enders",
      () => scanPsychometricsWave12Enders(text),
      [],
    ),
    ...runIsolated(
      "psychometrics_wave13_icc",
      () => scanPsychometricsWave13Icc(text),
      [],
    ),
    ...runIsolated(
      "psychometrics_wave14_effects",
      () => scanPsychometricsWave14Effects(text),
      [],
    ),
    ...runIsolated(
      "psychometrics_wave15_mixture",
      () => scanPsychometricsWave15Mixture(text),
      [],
    ),
    ...runIsolated(
      "psychometrics_wave16_corr",
      () => scanPsychometricsWave16Corr(text),
      [],
    ),
    ...runIsolated(
      "field_industrial_eng",
      () => scanIndustrialEngineering(text),
      [],
    ),
    ...runIsolated("field_sociology", () => scanFieldSociology(text), []),
    ...runIsolated(
      "field_personality_psych",
      () => scanFieldPersonalityPsych(text),
      [],
    ),
    ...runIsolated(
      "field_psychometrics_capstone",
      () => scanFieldPsychometricsCapstone(text),
      [],
    ),
    ...runIsolated("field_org_psych", () => scanFieldOrgPsych(text), []),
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

  for (const chunk of chunks) {
    const report = await runDeterministicAudit("", chunk.text);
    detectorsRun = Math.max(detectorsRun, report.coverage.detectorsRun + 1);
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

  if (chunks.length > 1 && trimmed.length <= 2_500_000) {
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

async function discoverLocalFiles(
  targetPath: string,
  maxFiles: number,
): Promise<LocalDossierInputFile[]> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const resolvedTarget = path.resolve(targetPath);
  const st = await fs.stat(resolvedTarget);
  const paths: string[] = [];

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
    while (queue.length > 0 && paths.length < maxFiles) {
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
          paths.push(full);
          if (paths.length >= maxFiles) break;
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
      bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
    });
  }
  return out;
}

export async function runLocalDossierAudit(
  options: LocalDossierOptions,
): Promise<LocalDossierAuditResult> {
  const privacyMode: PreflightPrivacyMode = options.privacyMode ?? "local-cli";
  const maxFiles = options.maxFiles ?? 250;
  const includeWording = options.includeWording ?? true;
  const targetLabel = options.targetPath ?? "in-memory-dossier";

  const inputs =
    options.files ??
    (options.targetPath
      ? await discoverLocalFiles(options.targetPath, maxFiles)
      : []);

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
      spreadsheetsAudited++;
      const { analyzeCsvText } = await import("./forensics/xray-sheet");
      const { analyzeColumns, parseDelimitedText } = await import(
        "./forensics/supplement"
      );
      const { parseCsvCurves, sweepSpectraPairs } = await import(
        "./forensics/spectra"
      );
      const text = decoder.decode(bytes);
      const parsed = analyzeCsvText(text, filePath);
      for (const a of parsed.anomalies) {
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
      if (curves.length >= 2) {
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
      const content = decoder.decode(bytes);
      const semFindings = auditSemCodeFile({ name: filePath, content });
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
      manuscriptsAudited++;
      const content = decoder.decode(bytes);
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
      } catch {
      }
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
