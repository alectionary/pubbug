/**
 * Clean-Room Rust->WASM CLOSURE Feasibility Loader & Low-FP Detector Gate
 *
 * Specification & Provenance: `docs/clean-room/closure-wasm-spec.md`
 * Spec ID: `PUBBUG-SPEC-CLOSURE-WASM-001` (`REQ-CL-01` through `REQ-CL-10`)
 * License: MIT (PubBug original implementation)
 *
 * Loads `src/lib/forensics/wasm/closure.wasm` via standard `WebAssembly.instantiate`
 * (zero new npm dependencies) and falls back cleanly to the mathematically identical
 * pure-TypeScript core when `closure.wasm` is not compiled on the current host.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Proof } from "../proof";
import type { AdvancedFinding } from "./advanced";
import {
  analyzeClosureBounds,
  checkClosureFeasible,
  checkClosureFourWay,
  clearLoadedClosureWasm,
  CLOSURE_ABI_VERSION,
  DEFAULT_MAX_NODES,
  getClosureEngineBackend,
  getLoadedClosureWasm,
  instantiateClosureWasmBytes,
  passesBhatiaDavisBound,
  passesGrimBounded,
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
  type ClosureBoundsResult,
  type ClosureQuery,
  type ClosureRoundingMode,
  type ClosureSdMode,
  type ClosureStatus,
  type ClosureWasmExports,
  type FourWayClosureResult,
} from "./closure-core";

export {
  analyzeClosureBounds,
  checkClosureFeasible,
  checkClosureFourWay,
  clearLoadedClosureWasm,
  CLOSURE_ABI_VERSION,
  DEFAULT_MAX_NODES,
  getClosureEngineBackend,
  getLoadedClosureWasm,
  instantiateClosureWasmBytes,
  passesBhatiaDavisBound,
  passesGrimBounded,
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
  type ClosureBoundsResult,
  type ClosureQuery,
  type ClosureRoundingMode,
  type ClosureSdMode,
  type ClosureStatus,
  type ClosureWasmExports,
  type FourWayClosureResult,
};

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
}

const GATE_MIN_N = 4;
const GATE_MAX_N = 120;
const GATE_MIN_WIDTH = 2;
const GATE_MAX_WIDTH = 20;

let initPromise: Promise<ClosureWasmExports | null> | null = null;

function defaultWasmPaths(): string[] {
  const paths: string[] = [];
  if (typeof __dirname === "string") {
    paths.push(path.join(__dirname, "wasm", "closure.wasm"));
  }
  paths.push(
    path.join(process.cwd(), "src", "lib", "forensics", "wasm", "closure.wasm"),
  );
  return paths;
}

/**
 * Load and instantiate `src/lib/forensics/wasm/closure.wasm` via standard
 * `WebAssembly.instantiate` (`REQ-CL-09`). Returns `null` cleanly if the
 * compiled `.wasm` binary is absent on disk, allowing the pure-TS fallback.
 */
export async function initClosureWasm(
  customPath?: string,
): Promise<ClosureWasmExports | null> {
  if (!customPath) {
    const already = getLoadedClosureWasm();
    if (already) return already;
    if (initPromise) return initPromise;
  }

  const loader = (async (): Promise<ClosureWasmExports | null> => {
    const candidates = customPath ? [customPath] : defaultWasmPaths();
    for (const wasmPath of candidates) {
      try {
        const bytes = await readFile(wasmPath);
        return await instantiateClosureWasmBytes(bytes);
      } catch {
        // Try next candidate path; fall back cleanly to pure-TS core if absent
      }
    }
    return null;
  })();

  if (!customPath) {
    initPromise = loader;
  }
  return loader;
}

export function resetClosureWasmCache(): void {
  initPromise = null;
  clearLoadedClosureWasm();
}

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
}

const SCALE_NON_RESPONSE_PREFIX =
  /\b(?:items?|questions?|tables?|fig(?:ure)?s?|experiments?|stud(?:y|ies)|models?|grades?|stages?|days?|weeks?|months?|years?|phases?|steps?|classes?|groups?|sessions?|trials?|blocks?|rounds?|waves?|pages?|pp\.?|chapters?|sections?|clusters?|factors?|components?|participants?|subjects?|patients?)\s*$/i;

const SCALE_EXPLICIT_PATTERNS: readonly RegExp[] = [
  // e.g. "1 to 5 Likert", "1-5 Likert scale", "0–10 rating scale", "1–7 point scale"
  /(?<![.\d])(-?\d{1,2})\s*(?:to|–|—|-)\s*(-?\d{1,2})(?![.\d%％])\s*(?:-\s*)?(?:point\s+)?(?:Likert(?:-type)?\s+)?(?:rating\s+|response\s+|numeric\s+rating\s+|integer\s+)?scale\b/gi,
  // e.g. "1 to 5 Likert" without trailing "scale"
  /(?<![.\d])(-?\d{1,2})\s*(?:to|–|—|-)\s*(-?\d{1,2})(?![.\d%％])\s*Likert(?:-type)?\b/gi,
  // e.g. "5-point Likert scale (1–5)", "Likert scale (1 to 7)", "scale (0–4)", "scale [1, 5]"
  /\b(?:Likert(?:-type)?|rating|response|integer|numeric\s+rating|\d+-point)\s+scale\b[^.;\n]{0,45}?[([]\s*(?<![.\d])(-?\d{1,2})\s*(?:to|–|—|-|,)\s*(-?\d{1,2})(?![.\d%％])\s*[)\]]/gi,
  // e.g. "scale ranging from 1 to 5", "rated from 1 to 7", "scored from 0 to 10", "rated on a 1–5", "ranging from 1 (strongly disagree) to 5 (strongly agree)"
  /\b(?:scale\s+ranging|ranging|rated|scored|anchors?)\s+(?:on\s+a\s+)?from\s+(?<![.\d])(-?\d{1,2})(?![.\d%％])(?:\s*\([^)]{1,40}\))?\s+(?:to|–|—|-)\s+(?<![.\d])(-?\d{1,2})(?![.\d%％])/gi,
  // e.g. "1 = strongly disagree to 5 = strongly agree"
  /(?<![.\d])(-?\d{1,2})\s*=\s*(?:strongly\s+disagree|never|not\s+at\s+all|very\s+low|none|poor|lowest|disagree)[^.;\n]{0,45}?(?:to|–|—|-)\s*(-?\d{1,2})\s*=\s*(?:strongly\s+agree|always|extremely|very\s+high|completely|excellent|highest|agree)/gi,
  // e.g. "integer scale min = 1, max = 5" or "scale min = 1, max = 5"
  /\b(?:scale|Likert|rating|response|integer)\b[^.;\n]{0,30}?\bmin(?:imum)?\s*[:=]\s*(-?\d{1,2})\b[^.;\n]{0,20}?\bmax(?:imum)?\s*[:=]\s*(-?\d{1,2})\b/gi,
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
      matches.push({
        min: vMin,
        max: vMax,
        start: idx,
        end: idx + m[0].length,
        raw: m[0].trim(),
      });
    }
  }
  return matches.toSorted((a, b) => a.start - b.start);
}

const CONTINUOUS_UNIT_AFTER_NUM =
  /^\s*(?:%|％|ms\b|msec\b|sec(?:onds?)?\b|min(?:utes?)?\b|hrs?\b|hours?\b|days?\b|weeks?\b|months?\b|yrs?\b|years?\b|kg\b|mg\b|µg\b|ug\b|cm\b|mm\b|km\b|mL\b|ml\b|mmol\b|mg\/dL\b|mmHg\b|°C\b|°F\b|Hz\b|dB\b|USD\b|\$|€|£)/i;

const CONTINUOUS_CONTEXT_RX =
  /\b(?:age|years?\s+old|body\s+mass|BMI|weight|height|reaction\s+time|response\s+time|latency|duration|blood\s+pressure|glucose|cholesterol|hemoglobin|creatinine|dosage|dose|concentration|temperature|income|salary|distance|speed|velocity|heart\s+rate|volume|surface\s+area|diameter|thickness|density|percentage|proportion|prevalence|incidence|accuracy|sensitivity|specificity|precision|recall|F1|AUC|RMSE|MAE|R²|R2|log-odds|hazard\s+ratio|odds\s+ratio|risk\s+ratio|effect\s+size|Cohen['’]s\s+d|Hedges['’]\s+g|correlation|beta\s*=|regression\s+slope|milliseconds?|seconds?|minutes?|hours?|kilograms?|grams?|centimeters?|millimeters?)\b/i;

const ADJUSTED_OR_NON_SD_CONTEXT_RX =
  /\b(?:weighted|adjusted|covariate|EMM|estimated\s+marginal|LS-?mean|least[- ]squares?\s+mean|predicted\s+mean|model-based|z-?score|standardi[sz]ed|normali[sz]ed|log-?transformed|log10|ln\(|square-?root|arcsine|box-?cox|imputed|imputation|FIML|MICE|pooled|meta-?analys\w*|random-?effects|fixed-?effects|bootstrapp?(?:ed|ing)|winsori[sz]ed|trimmed\s+mean|standard\s+error|S\.E\.|SEM\s*=|\bSE\s*=|IQR|interquartile|median|MAD\b|95%\s*CI|confidence\s+interval|change\s+score|difference\s+score|gain\s+score|pre-?post|baseline-?adjusted|ANCOVA|mixed-?effects|linear\s+mixed|LMM|GLMM|GEE|missing\s+(?:data|values?)|attrition|dropout|unequal\s+n|pairwise\s+deletion|listwise|prorated|rescaled|transformed)\b/i;

const COMPOSITE_CONTEXT_RX =
  /\b(?:Cronbach|α\s*=|alpha\s*=|subscales?|composites?|composite\s+score|multi-?item|averaged?\s+across|average\s+of\s+(?:the\s+)?\d+|mean\s+(?:of|across)\s+(?:the\s+)?\d+\s+items?|\b[2-9]\s*-?\s*items?\b|\b\d{2,}\s*-?\s*items?\b|factor\s+scores?|latent\s+(?:variable|factor|construct)|constructs?\b|confirmatory\s+factor|\bCFA\b|\bPLS-?SEM\b|structural\s+equation|\bAVE\b|\bCR\s*=|discriminant\s+validity|inventory\s+score|questionnaire\s+score|scale\s+scores?|dimensions?\b)\b/i;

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

  // Prefer an n immediately adjacent (within 30 chars) in the same clause/parenthetical.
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

  // Otherwise only accept if all N values in the sentence agree unambiguously.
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

  // 1. Scale explicitly declared in the same sentence
  const inSentence = scales.filter(
    (s) => s.start >= sentenceStart && s.end <= sentenceEnd,
  );
  if (inSentence.length > 0) {
    const distinct = new Set(inSentence.map((s) => `${s.min}:${s.max}`));
    return distinct.size === 1 ? (inSentence[0] ?? null) : null;
  }

  // 2. Scale declared in the preceding 1,000 chars or following 250 chars (same section)
  const nearby = scales.filter(
    (s) => s.end >= matchStart - 1000 && s.start <= matchStart + 250,
  );
  if (nearby.length === 0) return null;
  const distinctNearby = new Set(nearby.map((s) => `${s.min}:${s.max}`));
  if (distinctNearby.size !== 1) return null;
  return nearby[nearby.length - 1] ?? null;
}

/**
 * Extract strictly gated CLOSURE candidates from paper text (`REQ-CL-10`).
 */
export function extractClosureCandidates(text: string): ClosureCandidate[] {
  if (!text || text.length < 16) return [];

  const scales = extractExplicitScales(text);
  if (scales.length === 0) return [];

  const pairs = extractMeanSdMatches(text);
  if (pairs.length === 0) return [];

  const candidates: ClosureCandidate[] = [];
  const seen = new Set<string>();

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

    // Mean must plausibly fall within the declared integer scale range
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

    // Local context checks (continuous units, adjusted/weighted/non-SD, multi-item composites)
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
      // Check broader context around both the scale definition and the reported stats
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

    const dedupKey = `${pair.meanRaw}|${pair.sdRaw}|${n}|${scale.min}|${scale.max}`;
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
    });
  }

  return candidates;
}

/**
 * Run the clean-room CLOSURE feasibility detector with strict low-FP gating (`REQ-CL-10`).
 * Emits `CRITICAL` (`detector: "closure_feasibility"`, `proof.method: "closureFeasibility"`)
 * ONLY when:
 *   1. Candidate passes extraction gates (`4 <= N <= 120`, explicit integer `[min, max]` with `2 <= K <= 20`, single-item/integer-scored, non-continuous, unadjusted),
 *   2. Both GRIM and Bhatia-Davis bounds pass (CLOSURE adds strictly new proof),
 *   3. All 4 combinations `{HalfAwayFromZero, HalfToEven} x {Sample SD, Population SD}` return `STATUS_IMPOSSIBLE` (0) within budget.
 */
export function scanClosureFeasibility(text: string): AdvancedFinding[] {
  const candidates = extractClosureCandidates(text);
  const findings: AdvancedFinding[] = [];

  for (const c of candidates) {
    // Gate 4: Must pass both GRIM and continuous Bhatia-Davis bounds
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

    // Gate 5: Exhaustive 4-way CLOSURE verification within node budget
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
      computed: `0 feasible integer samples across all 4 rounding/SD conventions (engine: ${fourWay.backend})`,
      explanation: `With N = ${c.n} integer responses on [${c.scaleMin}, ${c.scaleMax}] (${c.scaleExcerpt}), reported M = ${c.meanRaw} passes GRIM and SD = ${c.sdRaw} lies inside the continuous Bhatia–Davis bound, yet exhaustive discrete branch-and-bound search proves 0 integer histograms reproduce both M and SD under either half-away-from-zero or banker's rounding and under either sample (N − 1) or population (N) SD.`,
      assumption: `Assumes N = ${c.n} unweighted, unadjusted single-item integer observations on [${c.scaleMin}, ${c.scaleMax}] with no missing responses or multi-item averaging.`,
      proof,
    });
  }

  return findings;
}
