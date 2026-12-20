/**
 * Clean-Room Pure-TypeScript CLOSURE Feasibility Detector
 *
 * Specification & Provenance: `docs/clean-room/closure-spec.md`
 * Spec ID: `PUBBUG-SPEC-CLOSURE-001` (`REQ-CL-01` through `REQ-CL-09`)
 * License: MIT (PubBug original implementation)
 *
 * Strictly gated discrete-scale `(M, SD, N, [min, max])` feasibility scanner:
 * - Prose extractor: explicit integer scale + prose `M = ..., SD = ...` + bound `N`
 * - Table extractor: tab-separated single-item Likert or 11-point numerical VAS/NRS
 *   tables with column-header `n = ...` and explicit SD confirmation
 * - Zero `node:*` imports; browser- and Node-safe pure TypeScript
 */

import type { AdvancedFinding } from "./advanced";
import type { Proof } from "../proof";
import {
  DEFAULT_MAX_NODES,
  checkClosureFourWay,
  passesBhatiaDavisBound,
  passesGrimBounded,
} from "./closure-core";

export {
  DEFAULT_MAX_NODES,
  MAX_DECIMALS,
  MAX_SAMPLE_SIZE,
  MAX_SCALE_WIDTH,
  ROUNDING_BOTH,
  ROUNDING_HALF_AWAY_FROM_ZERO,
  ROUNDING_HALF_TO_EVEN,
  SD_BOTH,
  SD_POPULATION,
  SD_SAMPLE,
  STATUS_BUDGET_EXCEEDED,
  STATUS_FEASIBLE,
  STATUS_IMPOSSIBLE,
  STATUS_INVALID_INPUT,
  analyzeClosureBounds,
  checkClosureFeasible,
  checkClosureFourWay,
  passesBhatiaDavisBound,
  passesGrimBounded,
  roundRationalExact,
  type ClosureBoundsResult,
  type ClosureQuery,
  type ClosureRoundingMode,
  type ClosureSdMode,
  type ClosureStatus,
  type FourWayClosureResult,
} from "./closure-core";

export interface ClosureCandidate {
  mean: number;
  meanRaw: string;
  meanDecimals: number;
  sd: number;
  sdRaw: string;
  sdDecimals: number;
  n: number;
  scaleMin: number;
  scaleMax: number;
  excerpt: string;
  scaleExcerpt: string;
  source: "prose" | "table";
}

const GATE_MIN_N = 4;
const GATE_MAX_N = 120;
const GATE_MIN_WIDTH = 2;
const GATE_MAX_WIDTH = 20;

function decimalsOf(raw: string): number {
  const dot = raw.indexOf(".");
  return dot === -1 ? 0 : raw.length - dot - 1;
}

interface ScaleMatch {
  min: number;
  max: number;
  start: number;
  end: number;
  raw: string;
  kind: "likert" | "vas";
}

const SCALE_NON_RESPONSE_PREFIX =
  /\b(?:items?|questions?|tables?|fig(?:ure)?s?|experiments?|stud(?:y|ies)|models?|grades?|stages?|days?|weeks?|months?|years?|phases?|steps?|classes?|groups?|sessions?|trials?|blocks?|rounds?|waves?|pages?|pp\.?|chapters?|sections?|clusters?|factors?|components?|participants?|subjects?|patients?)\s*$/i;

const SCALE_EXPLICIT_PATTERNS: readonly RegExp[] = [
  // e.g. "1 to 5 Likert", "1-5 Likert scale", "0–10 rating scale", "1–7 point scale"
  /(?<![.\d])(-?\d{1,2})\s*(?:to|–|—|-)\s*(-?\d{1,2})(?![.\d%％])\s*(?:-\s*)?(?:point\s+)?(?:Likert(?:-type)?\s+)?(?:rating\s+|response\s+|numeric(?:al)?\s+rating\s+|integer\s+)?scale\b/gi,
  // e.g. "1 to 5 Likert" without trailing "scale"
  /(?<![.\d])(-?\d{1,2})\s*(?:to|–|—|-)\s*(-?\d{1,2})(?![.\d%％])\s*Likert(?:-type)?\b/gi,
  // e.g. "5-point Likert scale (1–5)", "Likert scale (1 to 7)", "scale (0–4)", "scale [1, 5]"
  /\b(?:Likert(?:-type)?|rating|response|integer|numeric(?:al)?\s+rating|\d+-point)\s+scales?\b[^.;\n]{0,45}?[([]\s*(?<![.\d])(-?\d{1,2})\s*(?:to|–|—|-|,)\s*(-?\d{1,2})(?![.\d%％])\s*[)\]]/gi,
  // e.g. "scale ranging from 1 to 5", "rated from 1 to 7", "scored from 0 to 10"
  /\b(?:scale\s+ranging|ranging|rated|scored|anchors?)\s+(?:on\s+a\s+)?from\s+(?<![.\d])(-?\d{1,2})(?![.\d%％])(?:\s*\([^)]{1,40}\))?\s+(?:to|–|—|-)\s+(?<![.\d])(-?\d{1,2})(?![.\d%％])/gi,
  // e.g. "1 = strongly disagree to 5 = strongly agree", "1 = 'strongly disagree'; 9 = 'strongly agree'", "1 = strongly disagree and 9 = strongly agree"
  /(?<![.\d])(-?\d{1,2})\s*=\s*["“']?(?:strongly\s+disagree|never|not\s+at\s+all|very\s+low|none|poor|lowest|disagree|no\s+pain)["”']?[^.\n]{0,55}?(?:to|–|—|-|;|,|\band\b)\s*(-?\d{1,2})\s*=\s*["“']?(?:strongly\s+agree|always|extremely|very\s+high|completely|excellent|highest|agree|worst(?:\s+possible)?\s+pain|most\s+severe\s+pain|severe\s+pain)["”']?/gi,
  // e.g. "integer scale min = 1, max = 5" or "scale min = 1, max = 5"
  /\b(?:scale|Likert|rating|response|integer)\b[^.;\n]{0,30}?\bmin(?:imum)?\s*[:=]\s*(-?\d{1,2})\b[^.;\n]{0,20}?\bmax(?:imum)?\s*[:=]\s*(-?\d{1,2})\b/gi,
];

const CONTINUOUS_VAS_RULER_RX =
  /\b(?:0\s*[-–—to]+\s*100\s*mm|100\s*[- ]?mm\s+(?:line|scale|VAS|visual|horizontal|vertical|ruler)|10\s*[- ]?cm\s+(?:line|horizontal|vertical|ruler|visual\s+analog)|measured\s+(?:in|to\s+the\s+nearest)\s*(?:mm|millimeters?|cm|centimeters?))\b/i;

const INTEGER_VAS_PATTERNS: readonly RegExp[] = [
  // e.g. "11-point numerical VAS (0 = no pain, 10 = most severe pain)"
  /\b(?:11[-–\s]?point\s+(?:numeric(?:al)?\s+)?(?:VAS|NRS|pain\s+scale)|numeric(?:al)?\s+(?:rating\s+scale|VAS|pain\s+scale)\s*\(?\s*(?:from\s+)?0\s*(?:to|–|—|-)\s*10\b)/gi,
  // e.g. "0 = no pain, 10 = most severe pain" / "0 = no pain to 10 = worst pain"
  /(?<![.\d])(0)\s*(?:=|represents?|indicates?|means?|denotes?)?\s*["“']?no\s+pain["”']?[^.\n]{0,45}?(?:to|–|—|-|,|;|\band\b)\s*(10)\s*(?:=|represents?|indicates?|means?|denotes?)?\s*["“']?(?:worst|most\s+severe|maximum|unbearable|extreme|severe|intolerable)[^.\n]{0,25}?pain["”']?/gi,
];

function extractExplicitScales(text: string): ScaleMatch[] {
  const matches: ScaleMatch[] = [];
  const seen = new Set<string>();

  for (const rx of SCALE_EXPLICIT_PATTERNS) {
    rx.lastIndex = 0;
    for (const m of text.matchAll(rx)) {
      const idx = m.index ?? -1;
      if (idx < 0) continue;
      const minRaw = m[1];
      const maxRaw = m[2];
      if (minRaw === undefined || maxRaw === undefined) continue;
      const vMin = parseInt(minRaw, 10);
      const vMax = parseInt(maxRaw, 10);
      if (
        !Number.isInteger(vMin) ||
        !Number.isInteger(vMax) ||
        vMin >= vMax ||
        vMin < -10 ||
        vMax > 100
      ) {
        continue;
      }
      const width = vMax - vMin + 1;
      if (width < GATE_MIN_WIDTH || width > GATE_MAX_WIDTH) continue;

      const before = text.slice(Math.max(0, idx - 24), idx);
      if (SCALE_NON_RESPONSE_PREFIX.test(before)) continue;

      const key = `${idx}:${vMin}:${vMax}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const raw = m[0].trim();
      const kind = /\bpain\b|\bVAS\b|\bNRS\b/i.test(raw) ? "vas" : "likert";
      matches.push({
        min: vMin,
        max: vMax,
        start: idx,
        end: idx + m[0].length,
        raw,
        kind,
      });
    }
  }

  return matches.toSorted((a, b) => a.start - b.start);
}

function extractIntegerVasScale(text: string): ScaleMatch | null {
  if (CONTINUOUS_VAS_RULER_RX.test(text)) return null;
  for (const rx of INTEGER_VAS_PATTERNS) {
    rx.lastIndex = 0;
    const m = rx.exec(text);
    if (m && m.index >= 0) {
      return {
        min: 0,
        max: 10,
        start: m.index,
        end: m.index + m[0].length,
        raw: m[0].trim(),
        kind: "vas",
      };
    }
  }
  return null;
}

const CONTINUOUS_UNIT_AFTER_NUM =
  /^\s*(?:%|％|ms\b|msec\b|sec(?:onds?)?\b|min(?:utes?)?\b|hrs?\b|hours?\b|days?\b|weeks?\b|months?\b|yrs?\b|years?\b|kg\b|mg\b|µg\b|ug\b|cm\b|mm\b|km\b|mL\b|ml\b|mmol\b|mg\/dL\b|mmHg\b|°C\b|°F\b|Hz\b|dB\b|USD\b|\$|€|£)/i;

const CONTINUOUS_CONTEXT_RX =
  /\b(?:age|years?\s+old|body\s+mass|BMI|weight|height|reaction\s+time|response\s+time|latency|duration|blood\s+pressure|glucose|cholesterol|hemoglobin|creatinine|dosage|dose|concentration|temperature|income|salary|distance|speed|velocity|heart\s+rate|volume|surface\s+area|diameter|thickness|density|percentage|proportion|prevalence|incidence|accuracy|sensitivity|specificity|precision|recall|F1|AUC|RMSE|MAE|R²|R2|log-odds|hazard\s+ratio|odds\s+ratio|risk\s+ratio|effect\s+size|Cohen['’]s\s+d|Hedges['’]\s+g|correlation|beta\s*=|regression\s+slope|milliseconds?|seconds?|minutes?|hours?|kilograms?|grams?|centimeters?|millimeters?|calories?|pounds?|inches?|bleeding|length\s+of\s+stay|gender|sex|male|female)\b/i;

const ADJUSTED_OR_NON_SD_CONTEXT_RX =
  /\b(?:weighted|adjusted|covariate|EMM|estimated\s+marginal|LS-?mean|least[- ]squares?\s+mean|predicted\s+mean|model-based|z-?score|standardi[sz]ed|normali[sz]ed|log-?transformed|log10|ln\(|square-?root|arcsine|box-?cox|imputed|imputation|FIML|MICE|pooled|meta-?analys\w*|random-?effects|fixed-?effects|bootstrapp?(?:ed|ing)|winsori[sz]ed|trimmed\s+mean|standard\s+error|S\.E\.|SEM\s*=|\bSE\s*=|IQR|interquartile|median|MAD\b|95%\s*CI|confidence\s+interval|change\s+score|difference\s+score|gain\s+score|pre-?post|baseline-?adjusted|ANCOVA|mixed-?effects|linear\s+mixed|LMM|GLMM|GEE|missing\s+(?:data|values?)|attrition|dropout|unequal\s+n|pairwise\s+deletion|listwise|prorated|rescaled|transformed)\b/i;

const COMPOSITE_CONTEXT_RX =
  /\b(?:Cronbach|α\s*=|alpha\s*=|subscales?|composites?|composite\s+score|multi-?item|averaged?\s+across|average\s+of\s+(?:the\s+)?\d+|mean\s+(?:of|across)\s+(?:the\s+)?\d+\s+items?|\b[2-9]\s*-?\s*items?\b|\b\d{2,}\s*-?\s*items?\b|factor\s+scores?|latent\s+(?:variable|factor|construct)|constructs?\b|confirmatory\s+factor|\bCFA\b|\bPLS-?SEM\b|structural\s+equation|\bAVE\b|\bCR\s*=|discriminant\s+validity|inventory\s+score|questionnaire\s+score|scale\s+scores?|dimensions?\b|SF-?36|FSFI|EQ-?5D|DASS-?21|BDI|BAI|PHQ-?9|GAD-?7|PSQI|WHOQOL|MMSE|MoCA|WOMAC|ODI|HADS|STAI|PANAS|SWLS)\b/i;

const SINGLE_ITEM_OVERRIDE_RX =
  /\b(?:single[- ]item|one[- ]item|1[- ]item|individual\s+item|single\s+Likert\s+item)\b/i;

const INTEGER_TOTAL_OVERRIDE_RX =
  /\b(?:integer\s+(?:sum|total)|sum\s+of\s+\d+\s+integer\s+items?|integer[- ]scored\s+total)\b/i;

interface MeanSdMatch {
  meanRaw: string;
  sdRaw: string;
  start: number;
  end: number;
  raw: string;
}

const MEAN_SD_PATTERNS: readonly RegExp[] = [
  // M = 3.00, SD = 0.50 | M = 3.00 (SD = 0.50) | mean = 3.00, SD = 0.50 | mean of 3.00 (SD = 0.50)
  /\b(?:M|mean)\s*(?:=|of|:|was)?\s*(-?\d+\.\d{1,4})\b\s*(?:[,;]\s*|\(\s*)(?:SD|s\.d\.)\s*(?:=|of|:)?\s*(\d+\.\d{1,4})\b\s*\)?/gi,
  // Explicitly labeled "mean ± SD = 3.00 ± 0.50" or "M ± SD: 3.00 ± 0.50"
  /\b(?:M|mean)\s*±\s*SD\s*(?:=|:|was|of)?\s*(-?\d+\.\d{1,4})\s*±\s*(\d+\.\d{1,4})\b/gi,
];

function extractMeanSdMatches(text: string): MeanSdMatch[] {
  const out: MeanSdMatch[] = [];
  const seen = new Set<string>();
  for (const rx of MEAN_SD_PATTERNS) {
    rx.lastIndex = 0;
    for (const m of text.matchAll(rx)) {
      const idx = m.index ?? -1;
      if (idx < 0) continue;
      const meanRaw = m[1];
      const sdRaw = m[2];
      if (!meanRaw || !sdRaw) continue;
      const afterMeanIdx = idx + m[0].indexOf(meanRaw) + meanRaw.length;
      const afterSdIdx = idx + m[0].length;
      if (
        CONTINUOUS_UNIT_AFTER_NUM.test(text.slice(afterMeanIdx, afterMeanIdx + 16)) ||
        CONTINUOUS_UNIT_AFTER_NUM.test(text.slice(afterSdIdx, afterSdIdx + 16))
      ) {
        continue;
      }
      const key = `${idx}:${meanRaw}:${sdRaw}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        meanRaw,
        sdRaw,
        start: idx,
        end: afterSdIdx,
        raw: m[0].trim(),
      });
    }
  }
  return out.toSorted((a, b) => a.start - b.start);
}

function getSentenceBounds(text: string, pos: number): { start: number; end: number } {
  let start = pos;
  while (start > 0) {
    const ch = text[start - 1];
    if (ch === "\n") break;
    if (
      (ch === "." || ch === ";" || ch === "!" || ch === "?") &&
      !/\d/.test(text[start] ?? "")
    ) {
      break;
    }
    start--;
  }
  let end = pos;
  while (end < text.length) {
    const ch = text[end];
    if (ch === "\n") break;
    if (
      (ch === "." || ch === ";" || ch === "!" || ch === "?") &&
      !/\d/.test(text[end + 1] ?? "")
    ) {
      end++;
      break;
    }
    end++;
  }
  return { start, end };
}

function extractBoundSampleSize(
  sentence: string,
  matchStartInSentence: number,
  matchEndInSentence: number,
): number | null {
  const nMatches: Array<{ n: number; start: number; end: number }> = [];
  const rxN =
    /\b[nN]\s*=\s*(\d{1,4})\b(?![.,]\d|[ \u2009\u00a0\u202f'’]\d{3}|\s*[-–−/]\s*\d)/g;
  for (const m of sentence.matchAll(rxN)) {
    const raw = m[1];
    const idx = m.index ?? -1;
    if (!raw || idx < 0) continue;
    nMatches.push({
      n: parseInt(raw, 10),
      start: idx,
      end: idx + m[0].length,
    });
  }

  if (nMatches.length === 0) {
    const rxNoun =
      /\b(\d{1,3})\s+(?:participants?|respondents?|subjects?|students?|patients?|raters?|observers?)\b/gi;
    for (const m of sentence.matchAll(rxNoun)) {
      const raw = m[1];
      const idx = m.index ?? -1;
      if (!raw || idx < 0) continue;
      nMatches.push({
        n: parseInt(raw, 10),
        start: idx,
        end: idx + m[0].length,
      });
    }
  }

  if (nMatches.length === 0) return null;

  const adjacent = nMatches.filter((nm) => {
    const dist =
      nm.end <= matchStartInSentence
        ? matchStartInSentence - nm.end
        : nm.start >= matchEndInSentence
          ? nm.start - matchEndInSentence
          : 0;
    return dist <= 30;
  });

  if (adjacent.length === 1) {
    const val = adjacent[0]?.n ?? 0;
    return val >= GATE_MIN_N && val <= GATE_MAX_N ? val : null;
  }

  const distinct = new Set(nMatches.map((x) => x.n));
  if (distinct.size !== 1) return null;
  const sole = nMatches[0]?.n ?? 0;
  return sole >= GATE_MIN_N && sole <= GATE_MAX_N ? sole : null;
}

function selectUniqueScaleForMatch(
  scales: ScaleMatch[],
  sentenceStart: number,
  sentenceEnd: number,
  matchStart: number,
): ScaleMatch | null {
  if (scales.length === 0) return null;

  const inSentence = scales.filter(
    (s) => s.start >= sentenceStart && s.end <= sentenceEnd,
  );
  if (inSentence.length > 0) {
    const distinct = new Set(inSentence.map((s) => `${s.min}:${s.max}`));
    return distinct.size === 1 ? (inSentence[0] ?? null) : null;
  }

  const nearby = scales.filter(
    (s) => s.end >= matchStart - 1000 && s.start <= matchStart + 250,
  );
  if (nearby.length === 0) return null;
  const distinctNearby = new Set(nearby.map((s) => `${s.min}:${s.max}`));
  if (distinctNearby.size !== 1) return null;
  return nearby[nearby.length - 1] ?? null;
}

// ============================================================================
// Strictly Gated Tab-Separated Table Extractor (Mode T1: Integer VAS/NRS,
// Mode T2: Explicit Single-Item Likert Tables)
// ============================================================================

const TABLE_BAD_COL_RX =
  /\b(?:median|iqr|interquartile|range|percent|%|95%\s*ci|ci\b|p[- ]?value|f[- ]?(?:stat|test|value)|t[- ]?(?:stat|test|value)|\bse\b|\bsem\b|s\.e\.)\b/i;

const TABLE_SD_CONFIRM_RX =
  /\b(?:standard\s+deviations?(?:\s+(?:are|shown|given|reported))?(?:\s+in\s+parenthes(?:es|is))?|mean\s*±\s*sd|m\s*±\s*sd|mean\s*\(\s*sd\s*\)|m\s*\(\s*sd\s*\)|\bsd\b|s\.d\.)/i;

const TABLE_NON_SD_CONFOUND_RX =
  /\b(?:standard\s+errors?|\bse\b|\bsem\b|s\.e\.m?\.|median\s*\(\s*iqr\s*\)|interquartile\s+range|iqr\b|95%\s*ci|confidence\s+interval|least[- ]squares?\s+mean|estimated\s+marginal|adjusted\s+mean|change\s+from\s+baseline|baseline[- ]adjusted|imputed|missing\s+values?)\b/i;

const TABLE_VAS_ROW_RX = /\b(?:vas|nrs|pain\s+score|pain\s+intensity)\b/i;
const TABLE_VAS_EXCLUDE_ROW_RX =
  /\b(?:change|difference|reduction|decrease|delta|Δ|area\s+under|auc|sum|cumulative|total\s+pain|ramsay|mmse|apgar|age|bmi|height|weight|time|hour|day|bleeding|length\s+of\s+stay)\b/i;

const TABLE_SINGLE_ITEM_LIKERT_HINT_RX =
  /\b(?:all\s+scaled\s+questions|statements?\s+on\s+(?:a\s+)?\d+[-–\s]?point\s+Likert|single[- ]item|individual\s+items?|rated?\s+each\s+(?:item|statement)|Likert\s+scale\s+with\s+\d+\s*=)\b/i;

interface TableBlock {
  startLine: number;
  endLine: number;
  caption: string;
  footnote: string;
  rows: string[][];
}

function splitTableBlocks(text: string): TableBlock[] {
  const lines = text.split("\n");
  const blocks: TableBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    if (!(lines[i] ?? "").includes("\t")) {
      i++;
      continue;
    }
    const startLine = i;
    const rows: string[][] = [];
    while (i < lines.length && (lines[i] ?? "").includes("\t")) {
      const cells = (lines[i] ?? "").split("\t").map((c) => c.trim());
      if (cells.some((c) => c.length > 0)) {
        rows.push(cells);
      }
      i++;
    }
    const endLine = i - 1;
    if (rows.length < 2) continue;

    // Collect up to 3 short caption lines immediately before the table
    const capParts: string[] = [];
    for (let k = Math.max(0, startLine - 3); k < startLine; k++) {
      const l = (lines[k] ?? "").trim();
      if (l.length > 0 && l.length <= 260) capParts.push(l);
    }
    // Collect up to 4 footnote lines immediately after the table (stopping at blank line or next section)
    const footParts: string[] = [];
    let footChars = 0;
    for (let k = endLine + 1; k < Math.min(lines.length, endLine + 5); k++) {
      const l = (lines[k] ?? "").trim();
      if (!l) break;
      if (footChars + l.length > 500) {
        footParts.push(l.slice(0, Math.max(0, 500 - footChars)));
        break;
      }
      footParts.push(l);
      footChars += l.length;
    }

    blocks.push({
      startLine,
      endLine,
      caption: capParts.join(" "),
      footnote: footParts.join(" "),
      rows,
    });
  }
  return blocks;
}

function parseTableMeanSdCell(
  rawCell: string,
  allowParenSd: boolean,
): { meanRaw: string; sdRaw: string } | null {
  // Strip trailing statistical significance footnotes (e.g. "1.5 ± 0.2 a,b,d", "3.44 (2.47)*", "2.17 (1.88)†")
  const cleaned = rawCell
    .replace(/\s+(?:[a-g](?:\s*,\s*[a-g])*|[*†‡#§]+)$/i, "")
    .replace(/[*†‡#§]+$/g, "")
    .trim();

  // Form 1: M ± SD
  const pm = cleaned.match(/^(-?\d+\.\d{1,4})\s*±\s*(\d+\.\d{1,4})$/);
  if (pm && pm[1] && pm[2]) {
    return { meanRaw: pm[1], sdRaw: pm[2] };
  }

  // Form 2: M (SD) — only when table explicitly confirms SD in parentheses
  if (allowParenSd) {
    const paren = cleaned.match(/^(-?\d+\.\d{1,4})\s*\(\s*(\d+\.\d{1,4})\s*\)$/);
    if (paren && paren[1] && paren[2]) {
      return { meanRaw: paren[1], sdRaw: paren[2] };
    }
  }
  return null;
}

function extractTableClosureCandidates(
  text: string,
  docScales: ScaleMatch[],
  seen: Set<string>,
): ClosureCandidate[] {
  const blocks = splitTableBlocks(text);
  if (blocks.length === 0) return [];

  const vasScale = extractIntegerVasScale(text);

  // Document-unique Likert scale (only usable if paper has exactly 1 unique Likert range)
  const docLikertScales = docScales.filter((s) => s.kind === "likert");
  const distinctDocLikert = new Set(docLikertScales.map((s) => `${s.min}:${s.max}`));
  const uniqueDocLikert =
    distinctDocLikert.size === 1 ? (docLikertScales[0] ?? null) : null;
  const docHasSingleItemLikertHint =
    TABLE_SINGLE_ITEM_LIKERT_HINT_RX.test(text) &&
    uniqueDocLikert !== null &&
    !COMPOSITE_CONTEXT_RX.test(
      text.slice(
        Math.max(0, uniqueDocLikert.start - 220),
        Math.min(text.length, uniqueDocLikert.end + 220),
      ),
    );

  const candidates: ClosureCandidate[] = [];

  for (const block of blocks) {
    const tableMeta = `${block.caption} ${block.footnote}`;
    const headerRows = block.rows.slice(0, Math.min(3, block.rows.length));
    const headerJoined = headerRows.flat().join(" ");

    // Skip tables with SE / SEM / median / IQR / adjusted-mean / composite confounders
    if (
      TABLE_NON_SD_CONFOUND_RX.test(tableMeta) ||
      COMPOSITE_CONTEXT_RX.test(tableMeta)
    ) {
      continue;
    }

    // Bind exact column sample sizes from header rows (4 <= N <= 120)
    // Stop scanning header rows as soon as a data row (containing M ± SD or M (SD)) is reached.
    const colN = new Map<number, number>();
    const colHeader = new Map<number, string>();
    let dataStartRow = 1;
    for (let r = 0; r < headerRows.length; r++) {
      const row = headerRows[r] ?? [];
      if (
        r > 0 &&
        row.some((cell) =>
          /^-?\d+\.\d{1,4}\s*(?:±|\()\s*\d+\.\d{1,4}\)?/.test(cell),
        )
      ) {
        break;
      }
      let rowHadN = false;
      for (let c = 0; c < row.length; c++) {
        const cell = row[c] ?? "";
        if (!cell) continue;
        const nm = cell.match(
          /\b[nN]\s*=\s*(\d{1,4})\b(?![.,]\d|[ \u2009\u00a0\u202f'’]\d{3}|\s*[-–−/]\s*\d)/,
        );
        if (nm && nm[1]) {
          const nVal = parseInt(nm[1], 10);
          if (nVal >= GATE_MIN_N && nVal <= GATE_MAX_N) {
            colN.set(c, nVal);
            colHeader.set(c, cell);
            rowHadN = true;
          }
        } else if (!colHeader.has(c)) {
          colHeader.set(c, cell);
        }
      }
      if (rowHadN && r + 1 > dataStartRow) {
        dataStartRow = r + 1;
      }
    }
    if (colN.size === 0) continue;

    // Determine whether table explicitly confirms SD (needed for M (SD) parenthetical cells)
    const sdConfirmed =
      TABLE_SD_CONFIRM_RX.test(tableMeta) || TABLE_SD_CONFIRM_RX.test(headerJoined);

    // Check for an explicit scale declared directly in the table's own caption/footnote
    const tableLocalScales = extractExplicitScales(tableMeta);
    const distinctLocalLikert = new Set(
      tableLocalScales.filter((s) => s.kind === "likert").map((s) => `${s.min}:${s.max}`),
    );
    const tableLikertScale: ScaleMatch | null =
      distinctLocalLikert.size === 1
        ? (tableLocalScales.find((s) => s.kind === "likert") ?? null)
        : docHasSingleItemLikertHint &&
            !COMPOSITE_CONTEXT_RX.test(headerJoined) &&
            (TABLE_SINGLE_ITEM_LIKERT_HINT_RX.test(tableMeta) ||
              block.rows
                .slice(dataStartRow)
                .filter((r) => /^\s*(?:I\s+|The\s+|My\s+)/.test(r[0] ?? "")).length >= 2)
          ? uniqueDocLikert
          : null;

    if (!vasScale && !tableLikertScale) continue;

    let activeRowGroup = "";
    for (let r = dataStartRow; r < block.rows.length; r++) {
      const row = block.rows[r] ?? [];
      const firstCell = (row[0] ?? "").trim();
      if (firstCell.length > 0) {
        activeRowGroup = firstCell;
      }
      const rowLabel = activeRowGroup;
      if (!rowLabel) continue;
      if (
        CONTINUOUS_CONTEXT_RX.test(rowLabel) ||
        ADJUSTED_OR_NON_SD_CONTEXT_RX.test(rowLabel) ||
        COMPOSITE_CONTEXT_RX.test(rowLabel)
      ) {
        continue;
      }

      // Decide which exact scale applies to this row (Mode T1 VAS vs Mode T2 Likert)
      let rowScale: ScaleMatch | null = null;
      if (
        vasScale &&
        TABLE_VAS_ROW_RX.test(rowLabel) &&
        !TABLE_VAS_EXCLUDE_ROW_RX.test(rowLabel)
      ) {
        rowScale = vasScale;
      } else if (
        tableLikertScale &&
        !TABLE_VAS_ROW_RX.test(rowLabel) &&
        !/\b(?:total|sum|composite|subscale|index|score\s+total)\b/i.test(rowLabel)
      ) {
        rowScale = tableLikertScale;
      }
      if (!rowScale) continue;

      const subLabel =
        firstCell.length === 0 && (row[1] ?? "").trim().length > 0
          ? ` (${(row[1] ?? "").trim()})`
          : "";

      for (let c = 1; c < row.length; c++) {
        const n = colN.get(c);
        if (n === undefined) continue;
        const hdr = colHeader.get(c) ?? "";
        if (TABLE_BAD_COL_RX.test(hdr)) continue;

        const rawCell = row[c] ?? "";
        if (!rawCell || CONTINUOUS_UNIT_AFTER_NUM.test(rawCell)) continue;
        // For M ± SD cells, require either no non-SD confound or explicit SD; for M (SD) require sdConfirmed
        const parsed = parseTableMeanSdCell(rawCell, sdConfirmed);
        if (!parsed) continue;
        if (!rawCell.includes("±") && !sdConfirmed) continue;

        const mean = Number(parsed.meanRaw);
        const sd = Number(parsed.sdRaw);
        const meanDecimals = decimalsOf(parsed.meanRaw);
        const sdDecimals = decimalsOf(parsed.sdRaw);
        if (
          !Number.isFinite(mean) ||
          !Number.isFinite(sd) ||
          sd <= 0 ||
          meanDecimals < 1 ||
          meanDecimals > 4 ||
          sdDecimals < 1 ||
          sdDecimals > 4
        ) {
          continue;
        }

        const epsM = 0.5 * 10 ** -meanDecimals;
        if (
          mean < rowScale.min - epsM - 1e-9 ||
          mean > rowScale.max + epsM + 1e-9
        ) {
          continue;
        }

        const dedupKey = `table|${parsed.meanRaw}|${parsed.sdRaw}|${n}|${rowScale.min}|${rowScale.max}|${rowLabel}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);

        const capPrefix = block.caption ? `${block.caption.slice(0, 80)} — ` : "";
        const excerpt = `${capPrefix}${rowLabel}${subLabel} | ${hdr}: ${rawCell}`.slice(0, 320);

        candidates.push({
          mean,
          meanRaw: parsed.meanRaw,
          meanDecimals,
          sd,
          sdRaw: parsed.sdRaw,
          sdDecimals,
          n,
          scaleMin: rowScale.min,
          scaleMax: rowScale.max,
          excerpt,
          scaleExcerpt: rowScale.raw,
          source: "table",
        });
      }
    }
  }

  return candidates;
}

/**
 * Extract strictly gated CLOSURE candidates from paper prose and tables (`REQ-CL-09`).
 */
export function extractClosureCandidates(text: string): ClosureCandidate[] {
  if (!text || text.length < 16) return [];

  const scales = extractExplicitScales(text);
  const candidates: ClosureCandidate[] = [];
  const seen = new Set<string>();

  // 1. Prose candidates
  if (scales.length > 0) {
    const pairs = extractMeanSdMatches(text);
    for (const pair of pairs) {
      const mean = Number(pair.meanRaw);
      const sd = Number(pair.sdRaw);
      const meanDecimals = decimalsOf(pair.meanRaw);
      const sdDecimals = decimalsOf(pair.sdRaw);
      if (
        !Number.isFinite(mean) ||
        !Number.isFinite(sd) ||
        sd < 0 ||
        meanDecimals < 1 ||
        meanDecimals > 4 ||
        sdDecimals < 1 ||
        sdDecimals > 4
      ) {
        continue;
      }

      const { start: sentStart, end: sentEnd } = getSentenceBounds(
        text,
        pair.start,
      );
      const sentence = text.slice(sentStart, sentEnd).trim();
      if (sentence.length > 900) continue;

      const scale = selectUniqueScaleForMatch(
        scales,
        sentStart,
        sentEnd,
        pair.start,
      );
      if (!scale) continue;

      const epsM = 0.5 * 10 ** -meanDecimals;
      if (mean < scale.min - epsM - 1e-9 || mean > scale.max + epsM + 1e-9) {
        continue;
      }

      const n = extractBoundSampleSize(
        text.slice(sentStart, sentEnd),
        pair.start - sentStart,
        pair.end - sentStart,
      );
      if (n === null) continue;

      const localWindow = text.slice(
        Math.max(0, sentStart - 160),
        Math.min(text.length, sentEnd + 160),
      );
      if (
        CONTINUOUS_CONTEXT_RX.test(sentence) ||
        ADJUSTED_OR_NON_SD_CONTEXT_RX.test(localWindow)
      ) {
        continue;
      }

      const isExplicitSingleItem =
        SINGLE_ITEM_OVERRIDE_RX.test(sentence) ||
        INTEGER_TOTAL_OVERRIDE_RX.test(sentence);
      if (!isExplicitSingleItem) {
        const scaleContext = text.slice(
          Math.max(0, scale.start - 180),
          Math.min(text.length, scale.end + 180),
        );
        if (
          COMPOSITE_CONTEXT_RX.test(localWindow) ||
          COMPOSITE_CONTEXT_RX.test(scaleContext)
        ) {
          continue;
        }
      }

      const dedupKey = `prose|${pair.meanRaw}|${pair.sdRaw}|${n}|${scale.min}|${scale.max}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      candidates.push({
        mean,
        meanRaw: pair.meanRaw,
        meanDecimals,
        sd,
        sdRaw: pair.sdRaw,
        sdDecimals,
        n,
        scaleMin: scale.min,
        scaleMax: scale.max,
        excerpt: sentence.slice(0, 320),
        scaleExcerpt: scale.raw,
        source: "prose",
      });
    }
  }

  // 2. Strictly gated tab-separated table candidates
  const tableCandidates = extractTableClosureCandidates(text, scales, seen);
  candidates.push(...tableCandidates);

  return candidates;
}

/**
 * Run the clean-room pure-TypeScript CLOSURE feasibility detector (`REQ-CL-09`).
 * Emits `CRITICAL` (`detector: "closure_feasibility"`, `proof.method: "closureFeasibility"`)
 * ONLY when:
 *   1. Candidate passes prose or table extraction gates (`4 <= N <= 120`, explicit integer `[min, max]` with `2 <= K <= 20`, single-item/integer-scored, non-continuous, unadjusted),
 *   2. Both GRIM and Bhatia-Davis bounds pass (CLOSURE adds strictly new proof),
 *   3. All 4 combinations `{HalfAwayFromZero, HalfToEven} x {Sample SD, Population SD}` return `STATUS_IMPOSSIBLE` (0) within budget.
 */
export function scanClosureFeasibility(text: string): AdvancedFinding[] {
  const candidates = extractClosureCandidates(text);
  const findings: AdvancedFinding[] = [];

  for (const c of candidates) {
    if (!passesGrimBounded(c.mean, c.meanDecimals, c.n, c.scaleMin, c.scaleMax)) {
      continue;
    }
    if (
      !passesBhatiaDavisBound(
        c.mean,
        c.meanDecimals,
        c.sd,
        c.sdDecimals,
        c.n,
        c.scaleMin,
        c.scaleMax,
      )
    ) {
      continue;
    }

    const fourWay = checkClosureFourWay({
      mean: c.mean,
      sd: c.sd,
      n: c.n,
      scaleMin: c.scaleMin,
      scaleMax: c.scaleMax,
      meanDecimals: c.meanDecimals,
      sdDecimals: c.sdDecimals,
      maxNodes: DEFAULT_MAX_NODES,
    });

    if (!fourWay.allImpossible) continue;

    const proof: Proof = {
      method: "closureFeasibility",
      inputs: [c.mean, c.meanDecimals, c.n, c.scaleMin, c.scaleMax],
      reported: c.sdRaw,
      operator: "=",
    };

    findings.push({
      id: `closure-${findings.length + 1}`,
      detector: "closure_feasibility",
      label: `Impossible integer-scale (M, SD) combination on [${c.scaleMin}, ${c.scaleMax}] (CLOSURE)`,
      severity: "CRITICAL",
      excerpt: c.excerpt,
      reported: `M = ${c.meanRaw}, SD = ${c.sdRaw} (N = ${c.n}, scale ${c.scaleMin}–${c.scaleMax})`,
      computed: "0 feasible integer samples across all 4 rounding/SD conventions",
      explanation: `With N = ${c.n} integer responses on [${c.scaleMin}, ${c.scaleMax}] (${c.scaleExcerpt}), reported M = ${c.meanRaw} passes GRIM and SD = ${c.sdRaw} lies inside the continuous Bhatia–Davis bound, yet exhaustive discrete branch-and-bound search proves 0 integer histograms reproduce both M and SD under either half-away-from-zero or banker's rounding and under either sample (N − 1) or population (N) SD.`,
      assumption: `Assumes N = ${c.n} unweighted, unadjusted single-item integer observations on [${c.scaleMin}, ${c.scaleMax}] with no missing responses or multi-item averaging.`,
      proof,
    });
  }

  return findings;
}
