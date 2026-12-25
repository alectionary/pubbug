import { checkRemainders } from "@/lib/remainder";
import { methods } from "@/lib/proof";
import { reviewCalculations } from "@/lib/domain/calculation-review";
import { runPhraseScan } from "@/lib/forensics/phrases";
import {
  scanMlMetrics,
  scanAnovaEta,
  scanAnovaOmega,
  scanRegressionCi,
  scanSymmetricCiMidpoint,
  scanCarlisleBaseline,
  scanContextGuardrails,
} from "@/lib/forensics/advanced";
import { scanInlineStats } from "@/lib/forensics/inline-stats";
import { scanClinicalAndMatrixTables } from "@/lib/forensics/clinical-tables";
import { scanRegressionTables } from "@/lib/forensics/stat-table";
import { scanSemFitIndices } from "@/lib/forensics/sem-fit";
import { scanSemAdvanced } from "@/lib/forensics/sem-advanced";
import { scanClosureFeasibility } from "@/lib/forensics/closure";
import { scanPsychometrics } from "@/lib/forensics/psychometrics";
import { scanPsychometricsWave2 } from "@/lib/forensics/psychometrics-wave2";
import { scanPsychometricsWave3 } from "@/lib/forensics/psychometrics-wave3";
import { scanPsychometricsWave4 } from "@/lib/forensics/psychometrics-wave4";
import { scanPsychometricsWave5 } from "@/lib/forensics/psychometrics-wave5";
import { scanPsychometricsWave6 } from "@/lib/forensics/psychometrics-wave6";
import { scanPsychometricsWave7Revelle } from "@/lib/forensics/psychometrics-wave7-revelle";
import { scanPsychometricsWave8Preacher } from "@/lib/forensics/psychometrics-wave8-preacher";
import { scanPsychometricsWave9Reise } from "@/lib/forensics/psychometrics-wave9-reise";
import { scanPsychometricsWave10Borsboom } from "@/lib/forensics/psychometrics-wave10-borsboom";
import { scanPsychometricsWave11Thissen } from "@/lib/forensics/psychometrics-wave11-thissen";
import { scanPsychometricsWave12Enders } from "@/lib/forensics/psychometrics-wave12-enders";
import { scanPsychometricsWave13Icc } from "@/lib/forensics/psychometrics-wave13-icc";
import { scanPsychometricsWave14Effects } from "@/lib/forensics/psychometrics-wave14-effects";
import { scanPsychometricsWave15Mixture } from "@/lib/forensics/psychometrics-wave15-mixture";
import { scanPsychometricsWave16Corr } from "@/lib/forensics/psychometrics-wave16-corr";
import { scanIndustrialEngineering } from "@/lib/forensics/field-industrial-eng";
import { scanFieldSociology } from "@/lib/forensics/field-sociology";
import { scanFieldPersonalityPsych } from "@/lib/forensics/field-personality-psych";
import { scanFieldPsychometricsCapstone } from "@/lib/forensics/field-psychometrics-capstone";
import { scanFieldOrgPsych } from "@/lib/forensics/field-org-psych";
import { runLogicChecks } from "@/lib/forensics/logic-checks";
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

const pageAdvancedScanners = [
  scanMlMetrics,
  scanAnovaEta,
  scanAnovaOmega,
  scanRegressionCi,
  scanSymmetricCiMidpoint,
  scanInlineStats,
  scanCarlisleBaseline,
  scanSemFitIndices,
  scanSemAdvanced,
  scanClosureFeasibility,
  scanPsychometrics,
  scanPsychometricsWave2,
  scanPsychometricsWave3,
  scanPsychometricsWave4,
  scanPsychometricsWave5,
  scanPsychometricsWave6,
  scanPsychometricsWave7Revelle,
  scanPsychometricsWave8Preacher,
  scanPsychometricsWave9Reise,
  scanPsychometricsWave10Borsboom,
  scanPsychometricsWave11Thissen,
  scanPsychometricsWave12Enders,
  scanPsychometricsWave13Icc,
  scanPsychometricsWave14Effects,
  scanPsychometricsWave15Mixture,
  scanPsychometricsWave16Corr,
  scanIndustrialEngineering,
  scanFieldSociology,
  scanFieldPersonalityPsych,
  scanFieldPsychometricsCapstone,
  scanFieldOrgPsych,
];

function safeRun<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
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

export function inspect(pages: string[], pdf: boolean) {
  type Finding = { label: string; quote: string; reason: string; advice: string; where: string };
  const flags: Finding[] = [];
  const matches: Finding[] = [];
  const unresolved: Finding[] = [];
  const empty: number[] = [];
  const seenLogicKeys = new Set<string>();

  for (const [index, text] of pages.entries()) {
    if (!text.trim()) {
      empty.push(index + 1);
      continue;
    }
    function item(label: string, quote: string, reason: string, advice: string) {
      const offset = text.indexOf(quote);
      const where = pdf ? `Page ${index + 1}` : offset < 0 ? "Text" : `Line ${text.slice(0, offset).split("\n").length}`;
      return { label, quote, reason, advice, where };
    }
    const { numberChecks, statChecks, grimChecks, calculationReview, unresolved: limited } = reviewCalculations(text);
    for (const row of limited) unresolved.push(item(row.label, row.quote, row.reason, row.advice));
    for (const row of calculationReview.matches) {
      matches.push(item(row.label, row.quote, row.reason, row.advice));
    }
    for (const n of numberChecks) {
      if (
        n.proof.method === "product" &&
        isRadicalProductInText(text, n.excerpt)
      ) {
        continue;
      }
      flags.push(item(methods[n.proof.method][0], n.excerpt, n.result, n.assumption));
    }
    for (const r of checkRemainders(text)) {
      flags.push(item("Remaining count", r.excerpt, r.explanation, r.assumption));
    }
    for (const t of statChecks) {
      flags.push(item("Reported p-value", t.rawMatch, t.explanation, "Compare with your original test output. Check the number of tails, degrees of freedom and any adjustment for multiple tests."));
    }
    for (const g of grimChecks) {
      flags.push(item("Mean and sample size", g.rawMatch, g.explanation, "Applies only to unweighted whole-number scores. Check the sample size and whether scores were averaged across items."));
    }
    for (const scan of pageAdvancedScanners) {
      for (const f of safeRun(() => scan(text), [])) {
        flags.push(item(f.label, f.excerpt, f.explanation, f.assumption));
      }
    }
    for (const f of safeRun(() => scanClinicalAndMatrixTables(text).findings, [])) {
      flags.push(item(f.label, f.excerpt, f.explanation, f.assumption));
    }
    for (const f of safeRun(() => scanRegressionTables(text).findings, [])) {
      flags.push(item(f.label, f.excerpt, f.explanation, f.assumption));
    }
    for (const f of safeRun(() => runLogicChecks(text), [])) {
      if (pages.length > 1 && f.detector === "sample_size_drift") continue;
      seenLogicKeys.add(`${f.detector}|${f.label}|${f.reported}`);
      flags.push(item(f.label, f.excerpt, f.explanation, f.assumption));
    }
    for (const f of runPhraseScan(text)) {
      flags.push(item("Wording", f.snippet, f.kind === "LLM_ARTIFACT" ? `Check whether "${f.phrase}" belongs in the final draft.` : `Did you mean "${f.canonicalTerm}"?`, "Read the surrounding passage to rule out a direct quote or intentional technical term."));
    }
  }

  const joined = pages.join("\n\n");
  if (pages.length > 1) {
    for (const f of safeRun(() => runLogicChecks(joined), [])) {
      const key = `${f.detector}|${f.label}|${f.reported}`;
      if (seenLogicKeys.has(key)) continue;
      seenLogicKeys.add(key);
      let where = "Document";
      if (pdf) {
        let hitPage = pages.findIndex((p) => p.includes(f.excerpt));
        if (hitPage < 0 && f.detector === "sample_size_drift") {
          const dfMatch = /^df\s*=\s*(\d+(?:\.\d+)?)$/.exec(f.reported);
          if (dfMatch?.[1]) {
            const escapedDf = dfMatch[1].replace(/\./g, "\\.");
            const dfRe = new RegExp(
              `\\b(?:[tr]\\s*\\(\\s*${escapedDf}\\s*\\)|F\\s*\\([^,)]*,\\s*${escapedDf}\\s*\\))`,
            );
            hitPage = pages.findIndex((p) => dfRe.test(p));
          }
        }
        if (hitPage < 0 && f.reported.length >= 4) {
          hitPage = pages.findIndex((p) => p.includes(f.reported));
        }
        if (hitPage < 0 && f.excerpt.length >= 16) {
          const tail = f.excerpt.slice(Math.floor(f.excerpt.length * 0.45)).trim();
          if (tail.length >= 8) {
            hitPage = pages.findIndex((p) => p.includes(tail));
          }
        }
        where = hitPage >= 0 ? `Page ${hitPage + 1}` : "Document";
      } else {
        const offset = joined.indexOf(f.excerpt);
        where = offset < 0 ? "Document" : `Line ${joined.slice(0, offset).split("\n").length}`;
      }
      flags.push({
        label: f.label,
        quote: f.excerpt,
        reason: f.explanation,
        advice: f.assumption,
        where,
      });
    }
  }

  const context = scanContextGuardrails(joined);
  const coverage = pdf ? `${pages.length - empty.length} of ${pages.length} pages contained text.${empty.length ? " No text on pages " + empty.join(", ") + "." : ""}` : `${(pages[0] ?? "").length.toLocaleString()} characters scanned.`;
  return { flags, matches, context, coverage, unresolved, inconclusive: unresolved.length, missingPages: empty.length };
}
