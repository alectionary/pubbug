/**
 * Deterministic Structural Equation Modeling (SEM) & Confirmatory Factor
 * Analysis (CFA) global fit-index algebraic checks.
 *
 * Population SRMR-RMSEA mapping and simple-structure CFA degrees-of-freedom
 * helpers (`nMoments`, `cfaDf`, `srmrToRmsea`, `rmseaToSrmr`) are ported from
 * the MIT-licensed `cosminfit-py` module in `Yousef-Nasher/cosmin-fit-rule`.
 */

import type { AdvancedFinding } from "./advanced";

export type MomentConvention = "lavaan" | "offdiag";

/** Number of sample moments D for p observed indicators. */
export function nMoments(
  p: number,
  convention: MomentConvention = "lavaan",
): number {
  if (!Number.isInteger(p) || p < 1) {
    throw new RangeError("p must be a positive integer");
  }
  return convention === "lavaan" ? (p * (p + 1)) / 2 : (p * (p - 1)) / 2;
}

/**
 * Degrees of freedom of a simple-structure CFA with p indicators loading on m
 * correlated factors (each indicator on exactly one factor, no correlated errors):
 *   df = p(p + 1)/2 - (2p + m(m - 1)/2)
 */
export function cfaDf(p: number, m = 1): number {
  if (!Number.isInteger(p) || p < 1 || !Number.isInteger(m) || m < 1) {
    throw new RangeError("p and m must be positive integers");
  }
  return (p * (p + 1)) / 2 - (2 * p + (m * (m - 1)) / 2);
}

/** Population RMSEA equivalent of an SRMR value under ULS: SRMR * sqrt(D / df). */
export function srmrToRmsea(
  srmr: number,
  p: number,
  df: number,
  convention: MomentConvention = "lavaan",
): number {
  if (!Number.isFinite(srmr) || !Number.isFinite(df) || df <= 0) {
    return Number.NaN;
  }
  const d = nMoments(p, convention);
  return srmr * Math.sqrt(d / df);
}

/** Population SRMR equivalent of an RMSEA value under ULS: RMSEA * sqrt(df / D). */
export function rmseaToSrmr(
  rmsea: number,
  p: number,
  df: number,
  convention: MomentConvention = "lavaan",
): number {
  if (!Number.isFinite(rmsea) || !Number.isFinite(df) || df <= 0) {
    return Number.NaN;
  }
  const d = nMoments(p, convention);
  return rmsea * Math.sqrt(df / d);
}

/** Standard ML RMSEA = sqrt(max(0, (chi2 - df) / (df * (N - 1)))). */
export function computeRmsea(
  chi2: number,
  df: number,
  n: number,
  useNMinusOne = true,
): number {
  const denom = df * (useNMinusOne ? n - 1 : n);
  if (!Number.isFinite(chi2) || !Number.isFinite(df) || !Number.isFinite(n) || df <= 0 || denom <= 0) {
    return Number.NaN;
  }
  return Math.sqrt(Math.max(0, (chi2 - df) / denom));
}

/** Comparative Fit Index capped to [0, 1]. */
export function computeCfi(
  chi2: number,
  df: number,
  nullChi2: number,
  nullDf: number,
): number {
  const dNull = Math.max(0, nullChi2 - nullDf);
  if (dNull <= 0) return 1;
  const dModel = Math.max(0, chi2 - df);
  return Math.max(0, Math.min(1, 1 - dModel / dNull));
}

/** Tucker-Lewis Index (NNFI); may legitimately exceed 1.0 when chi2 < df. */
export function computeTli(
  chi2: number,
  df: number,
  nullChi2: number,
  nullDf: number,
): number {
  if (df <= 0 || nullDf <= 0) return Number.NaN;
  const nullRatio = nullChi2 / nullDf;
  if (Math.abs(nullRatio - 1) < 1e-12) return Number.NaN;
  return (nullRatio - chi2 / df) / (nullRatio - 1);
}

const ROBUST_OR_MULTIGROUP_CUE =
  /\b(?:wlsmv|wls|dwls|uls|gls|mlr|mlm|mlmv|satorra[- ]?bentler|yuan[- ]?bentler|scaled|robust|multi[- ]?group|multigroup|measurement\s+invariance|configural|metric\s+invariance|scalar\s+invariance|strict\s+invariance|bollen[- ]?stine|bootstrap(?:ped)?|nested|diff(?:erence)?\s+test|difftest)\b/i;

const SEM_CONTEXT_CUE =
  /\b(?:sem|cfa|structural\s+equation|confirmatory\s+factor|path\s+analysis|path\s+model|lavaan|mplus|proc\s+calis|amos|lisrel|eqs|semopy|rmsea|cfi|tli|srmr|nnfi)\b/i;

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + len + 80);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function decimalsOf(raw: string): number {
  const dot = raw.indexOf(".");
  return dot === -1 ? 0 : raw.length - dot - 1;
}

function scanImpossibleSemBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();

  // 1. CFI outside [0, 1] (never flag ΔCFI or TLI > 1)
  const cfiRe =
    /(?:^|[\s(,;])(?<![Δδd])CFI\s*[:=]\s*(-?\d+(?:\.\d+)?)(?!\s*%)/gi;
  for (const m of text.matchAll(cfiRe)) {
    const raw = m[1];
    if (!raw) continue;
    const idx = m.index ?? 0;
    const prefix = text.slice(Math.max(0, idx - 25), idx);
    if (/(?:delta|change\s+in|diff(?:erence)?\s+in|[Δδ])\s*$/i.test(prefix)) {
      continue;
    }
    const val = Number(raw);
    if (!Number.isFinite(val)) continue;
    if (val > 1.005 || val < 0) {
      const key = `cfi:${raw}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: `sem-cfi-bound-${findings.length + 1}`,
        detector: "sem_fit_algebra",
        label: "SEM CFI outside theoretical [0, 1] range",
        severity: "CRITICAL",
        excerpt: snippetAt(text, idx, m[0].length),
        reported: `CFI = ${raw}`,
        computed: "0 ≤ CFI ≤ 1",
        explanation: `The Comparative Fit Index (CFI) is bounded in [0, 1] by definition (1 - max(0, χ² - df) / max(0, χ²_0 - df_0)). Reported CFI = ${raw} is mathematically impossible (note: unlike TLI/NNFI, CFI cannot exceed 1.0).`,
        assumption:
          "Applies to standard Comparative Fit Index values rather than ΔCFI differences or percentage-scaled indices.",
      });
    }
  }

  // 2. RMSEA or SRMR negative (never flag ΔRMSEA / ΔSRMR)
  const negErrRe =
    /(?:^|[\s(,;])(?<![Δδd])(RMSEA|SRMR)\s*[:=]\s*(-\d+(?:\.\d+)?)/gi;
  for (const m of text.matchAll(negErrRe)) {
    const metric = m[1]?.toUpperCase();
    const raw = m[2];
    if (!metric || !raw) continue;
    const idx = m.index ?? 0;
    const prefix = text.slice(Math.max(0, idx - 25), idx);
    if (/(?:delta|change\s+in|diff(?:erence)?\s+in|[Δδ])\s*$/i.test(prefix)) {
      continue;
    }
    const val = Number(raw);
    if (!Number.isFinite(val) || val >= 0) continue;
    const key = `${metric}:${raw}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `sem-neg-${metric.toLowerCase()}-${findings.length + 1}`,
      detector: "sem_fit_algebra",
      label: `Negative SEM ${metric} value`,
      severity: "CRITICAL",
      excerpt: snippetAt(text, idx, m[0].length),
      reported: `${metric} = ${raw}`,
      computed: `${metric} ≥ 0`,
      explanation: `${metric} is a square-root discrepancy index and cannot be negative; reported ${metric} = ${raw}.`,
      assumption:
        "Applies to point estimates of RMSEA/SRMR rather than model-comparison differences (ΔRMSEA / ΔSRMR).",
    });
  }

  // 3. Negative degrees of freedom in SEM/CFA context
  const negDfRe =
    /(?:χ²|chi-?square|chi2)\s*\(\s*(-\d+)\s*\)|(?<![A-Za-z])df\s*[:=]\s*(-\d+)\b/gi;
  for (const m of text.matchAll(negDfRe)) {
    const raw = m[1] ?? m[2];
    if (!raw) continue;
    const idx = m.index ?? 0;
    const window = text.slice(
      Math.max(0, idx - 180),
      Math.min(text.length, idx + 180),
    );
    if (!SEM_CONTEXT_CUE.test(window)) continue;
    const key = `negdf:${raw}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `sem-neg-df-${findings.length + 1}`,
      detector: "sem_fit_algebra",
      label: "Under-identified SEM with negative degrees of freedom",
      severity: "HIGH",
      excerpt: snippetAt(text, idx, m[0].length),
      reported: `df = ${raw}`,
      computed: "df ≥ 0 for identified SEM",
      explanation: `An SEM with df = ${raw} has more free parameters than sample moments and is mathematically under-identified.`,
      assumption:
        "Applies when df denotes model degrees of freedom rather than a difference Δdf between models.",
    });
  }

  return findings;
}

function scanRmseaReplay(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();

  // Match RMSEA = X.XXX and inspect surrounding window for chi2, df, N
  const rmseaRe = /(?<![Δδd])\bRMSEA\s*[:=]\s*(\d?\.\d+)/gi;

  // Optional fallback paper-level sample size if unambiguous (single distinct N)
  const globalNs = new Set<number>();
  for (const nm of text.matchAll(/\bN\s*=\s*(\d{2,6})\b/g)) {
    const nVal = Number(nm[1]);
    if (Number.isFinite(nVal) && nVal >= 20 && nVal <= 500000) {
      globalNs.add(nVal);
    }
  }
  const singleGlobalN = globalNs.size === 1 ? [...globalNs][0] : undefined;

  for (const m of text.matchAll(rmseaRe)) {
    const rmseaRaw = m[1];
    if (!rmseaRaw) continue;
    const idx = m.index ?? 0;
    const prefix = text.slice(Math.max(0, idx - 20), idx);
    if (/(?:delta|change\s+in|[Δδ])\s*$/i.test(prefix)) continue;

    const rmseaRep = Number(rmseaRaw);
    if (!Number.isFinite(rmseaRep) || rmseaRep < 0 || rmseaRep > 1.5) continue;

    const winStart = Math.max(0, idx - 260);
    const winEnd = Math.min(text.length, idx + 220);
    const window = text.slice(winStart, winEnd);

    // Anti-FP guardrail: skip robust/scaled estimators and multi-group models
    if (ROBUST_OR_MULTIGROUP_CUE.test(window)) continue;

    // Extract chi2 and df from same clause/window:
    // Patterns: χ²(df) = chi2  OR  χ² = chi2, df = df  OR  chi-square = chi2 (df = df)
    let chi2: number | undefined;
    let df: number | undefined;

    const parenMatch = window.match(
      /(?:χ²|χ2|chi-?square|chi2)\s*\(\s*(\d+(?:\.\d+)?)\s*(?:,\s*N\s*=\s*(\d+))?\s*\)\s*=\s*(\d+(?:\.\d+)?)/i,
    );
    let localN: number | undefined;
    if (parenMatch?.[1] && parenMatch[3]) {
      df = Number(parenMatch[1]);
      chi2 = Number(parenMatch[3]);
      if (parenMatch[2]) localN = Number(parenMatch[2]);
    } else {
      const chiMatch = window.match(
        /(?:χ²|χ2|chi-?square|chi2)\s*[:=]\s*(\d+(?:\.\d+)?)/i,
      );
      const dfMatch = window.match(/(?<![A-Za-z])df\s*[:=]\s*(\d+)/i);
      if (chiMatch?.[1] && dfMatch?.[1]) {
        chi2 = Number(chiMatch[1]);
        df = Number(dfMatch[1]);
      }
    }

    if (chi2 === undefined || df === undefined || df <= 0 || chi2 < 0) continue;

    if (localN === undefined) {
      const nMatch = window.match(/\b[Nn]\s*=\s*(\d{2,6})\b/);
      if (nMatch?.[1]) {
        localN = Number(nMatch[1]);
      } else {
        localN = singleGlobalN;
      }
    }

    if (localN === undefined || localN < 20) continue;

    const calcNMinus1 = computeRmsea(chi2, df, localN, true);
    const calcN = computeRmsea(chi2, df, localN, false);
    if (!Number.isFinite(calcNMinus1) || !Number.isFinite(calcN)) continue;

    const minDiff = Math.min(
      Math.abs(rmseaRep - calcNMinus1),
      Math.abs(rmseaRep - calcN),
    );
    const ulpTol = 0.5 * Math.pow(10, -decimalsOf(rmseaRaw)) + 0.002;
    const threshold = Math.max(0.015, ulpTol);

    if (minDiff > threshold) {
      const key = `rmsea:${chi2}:${df}:${localN}:${rmseaRaw}`;
      if (seen.has(key)) continue;
      seen.add(key);

      findings.push({
        id: `sem-rmsea-${findings.length + 1}`,
        detector: "sem_fit_algebra",
        label: "Reported RMSEA inconsistent with χ², df, and N",
        severity: minDiff > 0.04 ? "CRITICAL" : "HIGH",
        excerpt: snippetAt(text, idx, m[0].length),
        reported: `RMSEA = ${rmseaRaw} (χ² = ${chi2}, df = ${df}, N = ${localN})`,
        computed: `RMSEA = ${calcNMinus1.toFixed(4)} (N-1) / ${calcN.toFixed(4)} (N)`,
        explanation: `Under standard maximum likelihood, RMSEA = sqrt(max(0, (χ² - df) / (df × (N - 1)))) = ${calcNMinus1.toFixed(4)} (or ${calcN.toFixed(4)} with divisor N), differing from reported ${rmseaRaw} by ${minDiff.toFixed(4)}.`,
        assumption:
          "Assumes single-group unscaled ML estimation. Robust estimators (MLR/WLSMV/Satorra-Bentler) or multi-group models can yield different RMSEA values.",
      });
    }
  }

  return findings;
}

function scanIcConsistency(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();

  // Check tables/lines with both CAIC and BIC for the same model column/row.
  // Under Bozdogan's CAIC = -2lnL + k(ln N + 1) and BIC = -2lnL + k ln N,
  // CAIC - BIC = k (free parameter count > 0).
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const nextLine = lines[i + 1] ?? "";

    // Case 1: Stacked row table (like Fear et al. Table 1: row "CAIC\t18196\t..." followed by "BIC\t18140\t...")
    if (/^\s*(?:Bozdogan\s+)?CAIC\b/i.test(line) && /^\s*(?:Schwarz\s+)?BIC\b/i.test(nextLine)) {
      const caicNums = [...line.matchAll(/-?\d+(?:\.\d+)?/g)].map((x) => Number(x[0]));
      const bicNums = [...nextLine.matchAll(/-?\d+(?:\.\d+)?/g)].map((x) => Number(x[0]));
      const count = Math.min(caicNums.length, bicNums.length);
      for (let c = 0; c < count; c++) {
        const caic = caicNums[c];
        const bic = bicNums[c];
        if (caic === undefined || bic === undefined) continue;
        const diff = caic - bic;
        if (diff < -0.05) {
          const key = `caic-lt-bic:${caic}:${bic}`;
          if (seen.has(key)) continue;
          seen.add(key);
          findings.push({
            id: `sem-caic-bic-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Reported CAIC is smaller than BIC for the same model",
            severity: "HIGH",
            excerpt: `${line.trim()} | ${nextLine.trim()}`.slice(0, 180),
            reported: `CAIC = ${caic}, BIC = ${bic}`,
            computed: "CAIC - BIC = k > 0 (so CAIC > BIC)",
            explanation: `By definition, Bozdogan CAIC = -2lnL + k(ln N + 1) exceeds BIC = -2lnL + k·ln N by exactly k (the number of free parameters). Reported CAIC (${caic}) < BIC (${bic}) is algebraically impossible unless a different criterion (e.g. AICc) was mislabeled as CAIC.`,
            assumption:
              "Applies when CAIC denotes Bozdogan's Consistent AIC paired with Schwarz BIC on the same model and likelihood.",
          });
        }
      }
    }

    // Case 2: Inline "CAIC = X, BIC = Y" on the same line
    const inlineCaic = line.match(/\bCAIC\s*[:=]\s*(-?\d+(?:\.\d+)?)/i);
    const inlineBic = line.match(/\bBIC\s*[:=]\s*(-?\d+(?:\.\d+)?)/i);
    if (inlineCaic?.[1] && inlineBic?.[1]) {
      const caic = Number(inlineCaic[1]);
      const bic = Number(inlineBic[1]);
      if (Number.isFinite(caic) && Number.isFinite(bic) && caic - bic < -0.05) {
        const key = `inline-caic-bic:${caic}:${bic}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({
          id: `sem-caic-bic-${findings.length + 1}`,
          detector: "sem_fit_algebra",
          label: "Reported CAIC is smaller than BIC for the same model",
          severity: "HIGH",
          excerpt: line.trim().slice(0, 180),
          reported: `CAIC = ${caic}, BIC = ${bic}`,
          computed: "CAIC - BIC = k > 0 (so CAIC > BIC)",
          explanation: `Bozdogan CAIC = BIC + k must strictly exceed BIC for any model with k ≥ 1 free parameters; reported CAIC (${caic}) < BIC (${bic}).`,
          assumption:
            "Check whether the reported CAIC is actually small-sample AICc rather than Bozdogan's CAIC.",
        });
      }
    }
  }

  return findings;
}

function scanCrossVariableSetIcComparability(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!SEM_CONTEXT_CUE.test(text)) return findings;

  // Detect adding/removing observed variables (genes/nodes/items/variables) to a
  // baseline SEM and comparing raw BIC/AIC/CAIC directly against the baseline model.
  const sentences = text.split(/(?<=[.!?])\s+|\n+/);
  const addObservedRe =
    /\b(?:add(?:ed|ing)?|includ(?:ed|ing)?|remov(?:ed|ing)?)\s+(?:new\s+)?(?:genes?|variables?|nodes?|items?|indicators?|transcripts?|metabolites?)\b.{0,140}\b(?:to|into|from)\s+(?:the\s+)?(?:baseline|core|existing|pathway|network|sem|model)\b|\b(?:genes?|variables?|nodes?)\b.{0,80}\b(?:were\s+)?added\s+(?:one\s+at\s+a\s+time|individually)\b/i;
  const compareBicBaselineRe =
    /\b(?:BIC|AIC|CAIC)\b.{0,90}\b(?:compared\s+to|lower\s+than|better\s+than|improved|difference\s+(?:of|in)|less\s+than)\b.{0,60}\b(?:baseline|base\s+model)\b|\b(?:improved|better)\s+(?:model\s+fit\s+)?\(\s*(?:BIC|AIC)\s*\)\s+compared\s+to\s+(?:the\s+)?baseline\b/i;

  for (let i = 0; i < sentences.length; i++) {
    const chunk = [sentences[i], sentences[i + 1]].filter(Boolean).join(" ");
    if (addObservedRe.test(chunk) && compareBicBaselineRe.test(chunk)) {
      findings.push({
        id: "sem-ic-varset-1",
        detector: "sem_ic_comparability",
        label: "Raw BIC/AIC compared across SEMs with different observed variable sets",
        severity: "HIGH",
        excerpt: chunk.replace(/\s+/g, " ").trim().slice(0, 220),
        reported: "BIC/AIC of (p+1)-variable expanded SEM compared directly to p-variable baseline",
        computed: "ΔBIC_FIML = N·(ln(2π·var(X)) + 1) + Δk·ln(N) for an independent added variable X",
        explanation:
          "Information criteria (FIML/ML BIC, AIC, CAIC) are only comparable across models fitted to the exact same observed data vector. Adding an observed variable X shifts full-likelihood BIC by its marginal Gaussian differential entropy N·(ln(2π·var(X)) + 1): low-variance independent variables (var(X) < 1/(2πe) ≈ 0.0585) lower FIML BIC even with zero causal link, whereas higher-variance variables inflate BIC by +O(N).",
        assumption:
          "Applies when BIC/AIC is computed from the full multivariate Gaussian likelihood (e.g., SAS PROC CALIS method=fiml, Mplus ML, lavaan FIML) rather than a common-variable nested baseline containing the disconnected candidate variable.",
      });
      break;
    }
  }

  return findings;
}

/**
 * Scan paper text for SEM/CFA global fit-index algebraic errors, impossible
 * bounds, CAIC/BIC inconsistencies, and cross-variable-set BIC comparisons.
 */
export function scanSemFitIndices(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 10) return [];
  return [
    ...scanImpossibleSemBounds(text),
    ...scanRmseaReplay(text),
    ...scanIcConsistency(text),
    ...scanCrossVariableSetIcComparability(text),
  ];
}
