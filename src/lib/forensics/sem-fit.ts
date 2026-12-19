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
    /(?:χ²|chi-?square|chi2)\s*\(\s*(-\d+)\s*\)|(?<![A-Za-z/])df\s*[:=]\s*(-\d+)(?!\.\d)\b/gi;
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
        /(?:χ²|χ2|chi-?square|chi2)(?!\s*\/\s*df)\s*[:=]\s*(\d+(?:\.\d+)?)/i,
      );
      const dfMatch = window.match(/(?<![A-Za-z/])df\s*[:=]\s*(\d+)(?!\.\d)\b/i);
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

/** Check whether a positive integer d equals p(p - 1)/2 for some integer p >= 2. */
export function isTriangularNumber(d: number): boolean {
  if (!Number.isInteger(d) || d < 1) return false;
  const disc = 1 + 8 * d;
  const root = Math.round(Math.sqrt(disc));
  return root * root === disc && (root + 1) % 2 === 0;
}

const SUBGROUP_ROW_CUE =
  /\b(?:men|women|male|female|boys|girls|young|old|group\s*[a-z0-9]|sample\s*[a-z0-9]|cohort\s*[a-z0-9]|subsample|split|train(?:ing)?|valid(?:ation)?|test|wave\s*\d|country|region)\b/i;

const CUTOFF_ROW_CUE =
  /\b(?:cut[- ]?off|cut\s+value|recommend(?:ed)?|threshold|criteri(?:a|on)|acceptable|benchmark|rule\s+of\s+thumb|reference|good\s+fit|ideal)\b/i;

function parseNumericCell(raw: string): { value: number; rawNum: string } | null {
  const trimmed = raw.trim().replace(/[−–—]/g, "-");
  // Reject ranges/inequalities like "> 0.90", "< 0.08", "0.01–0.04"
  if (/^[<>≤≥]/.test(trimmed)) return null;
  // Convert European decimal commas ("0,992", "-0,002", "2,45") to dots; strip US thousands commas ("1,234.56", "12,345")
  let cleaned = trimmed;
  if (/^-?0,\d+(?:\s*\*+|\s*\([^)]*\))?$/.test(trimmed)) {
    cleaned = trimmed.replace(",", ".");
  } else if (/^-?\d+,\d{1,2}(?:\s*\*+|\s*\([^)]*\))?$/.test(trimmed)) {
    cleaned = trimmed.replace(",", ".");
  } else {
    cleaned = trimmed.replace(/(?<=[1-9]\d*),(?=\d{3}(?:[.\s*(]|$))/g, "");
  }
  const m = cleaned.match(/^(-?\d+(?:\.\d+)?)(?:\s*\*+|\s*\([^)]*\))?$/);
  if (!m?.[1]) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) ? { value: val, rawNum: m[1] } : null;
}

function halfUlp(rawNum: string): number {
  const d = decimalsOf(rawNum);
  return 0.5 * Math.pow(10, -d);
}

function scanRmseaOutsideCi(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();

  // Matches:
  //   RMSEA = 0.04, 90% CI [0.09; 0.16]
  //   RMSEA = 0.04 (90% CI = 0.09–0.16)
  //   RMSEA = 0.04 [0.09, 0.16]
  //   RMSEA = 0.04 (0.09–0.16)
  const rmseaCiRe =
    /(?<![Δδd])\bRMSEA\s*[:=]\s*(\d?\.\d+)\s*(?:,?\s*(?:90|95)\s*%?\s*(?:CI|C\.I\.)\s*[:=]?\s*[[(]\s*|[[(]\s*(?:(?:90|95)\s*%?\s*(?:CI|C\.I\.)\s*[:=]?\s*)?)(\d?\.\d+)\s*(?:[,;–—-]|\s+to\s+)\s*(\d?\.\d+)\s*[\])]/gi;

  for (const m of text.matchAll(rmseaCiRe)) {
    const ptRaw = m[1];
    const loRaw = m[2];
    const hiRaw = m[3];
    if (!ptRaw || !loRaw || !hiRaw) continue;
    const idx = m.index ?? 0;
    const prefix = text.slice(Math.max(0, idx - 20), idx);
    if (/(?:delta|change\s+in|[Δδ])\s*$/i.test(prefix)) continue;

    const pt = Number(ptRaw);
    const lo = Number(loRaw);
    const hi = Number(hiRaw);
    if (!Number.isFinite(pt) || !Number.isFinite(lo) || !Number.isFinite(hi)) {
      continue;
    }
    const tol = 0.002 + halfUlp(ptRaw);
    if (lo > hi + tol || pt < lo - tol || pt > hi + tol) {
      const key = `rmsea-ci:${ptRaw}:${loRaw}:${hiRaw}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: `sem-rmsea-ci-${findings.length + 1}`,
        detector: "sem_fit_algebra",
        label: "Reported RMSEA lies outside its own confidence interval",
        severity: "CRITICAL",
        excerpt: snippetAt(text, idx, m[0].length),
        reported: `RMSEA = ${ptRaw}, CI [${loRaw}, ${hiRaw}]`,
        computed: `Must satisfy ${loRaw} ≤ RMSEA ≤ ${hiRaw}`,
        explanation: `The RMSEA point estimate (${ptRaw}) falls outside its reported confidence interval [${loRaw}, ${hiRaw}], which is mathematically impossible.`,
        assumption:
          "Applies when the bracketed interval is the confidence interval for the same model's RMSEA point estimate.",
      });
    }
  }

  return findings;
}

function scanBartlettSphericityDf(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();

  const bartlettRe =
    /Bartlett['’]?s?\s+(?:test\s+of\s+sphericity|spheric(?:al|ity)\s+test)/gi;
  for (const m of text.matchAll(bartlettRe)) {
    const idx = m.index ?? 0;
    // Inspect the next 360 characters (covers prose and vertical KMO/Bartlett tables without mid-number truncation)
    const after = text.slice(idx, Math.min(text.length, idx + 360));
    const dfMatch = after.match(
      /(?:^|[\s(,;\t])(?:df|d\.f\.|degrees\s+of\s+freedom)\s*[:=\t]\s*(\d{1,5})(?!\d)/i,
    );
    if (!dfMatch?.[1]) continue;
    // Ensure the match didn't get truncated at the end of the slice
    const matchEndInText = idx + (dfMatch.index ?? 0) + dfMatch[0].length;
    if (matchEndInText < text.length && /\d/.test(text[matchEndInText] ?? "")) {
      continue;
    }
    const df = Number(dfMatch[1]);
    if (!Number.isInteger(df) || df < 2 || df > 50000) continue;
    if (isTriangularNumber(df)) continue;

    const key = `bartlett-df:${df}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const pApprox = (1 + Math.sqrt(1 + 8 * df)) / 2;
    const pLow = Math.floor(pApprox);
    const pHigh = Math.ceil(pApprox);
    const dfLow = (pLow * (pLow - 1)) / 2;
    const dfHigh = (pHigh * (pHigh - 1)) / 2;

    findings.push({
      id: `sem-bartlett-df-${findings.length + 1}`,
      detector: "sem_fit_algebra",
      label: "Impossible degrees of freedom for Bartlett's test of sphericity",
      severity: "CRITICAL",
      excerpt: after.replace(/\s+/g, " ").trim().slice(0, 180),
      reported: `Bartlett's test df = ${df}`,
      computed: `df = p(p - 1)/2 must be triangular (nearest: p=${pLow} → df=${dfLow}, p=${pHigh} → df=${dfHigh})`,
      explanation: `For any p-variable correlation matrix, Bartlett's test of sphericity has exact degrees of freedom df = p(p − 1)/2 (a triangular number). No integer number of variables p produces df = ${df} (nearest valid values are ${dfLow} for p = ${pLow} and ${dfHigh} for p = ${pHigh}).`,
      assumption:
        "Applies to Bartlett's test of sphericity on a p × p correlation matrix prior to EFA/CFA.",
    });
  }

  return findings;
}

type SemFitColKind =
  | "chi2"
  | "df"
  | "cmin_df"
  | "gfi"
  | "agfi"
  | "rfi"
  | "nfi"
  | "ifi"
  | "cfi"
  | "tli"
  | "pcfi"
  | "pnfi"
  | "rmsea"
  | "srmr";

function classifySemFitHeader(raw: string): SemFitColKind | null {
  const h = raw.replace(/\s+/g, " ").trim();
  if (!h) return null;
  if (/^(?:χ\s*2|χ²|x\s*2|chi\s*-?\s*sq(?:uare)?|cmin)\s*\/\s*df$/i.test(h)) {
    return "cmin_df";
  }
  if (/^(?:χ\s*2|χ²|x\s*2|chi\s*-?\s*sq(?:uare)?|cmin)(?:\s*\([^)]*\))?$/i.test(h)) {
    return "chi2";
  }
  if (/^(?:df|d\.f\.)$/i.test(h)) return "df";
  if (/^agfi$/i.test(h)) return "agfi";
  if (/^gfi$/i.test(h)) return "gfi";
  if (/^rfi$/i.test(h)) return "rfi";
  if (/^pnfi$/i.test(h)) return "pnfi";
  if (/^pcfi$/i.test(h)) return "pcfi";
  if (/^nfi$/i.test(h)) return "nfi";
  if (/^ifi$/i.test(h)) return "ifi";
  if (/^cfi$/i.test(h)) return "cfi";
  if (/^(?:tli|nnfi)$/i.test(h)) return "tli";
  if (/^rmsea(?:\s*\([^)]*\))?$/i.test(h)) return "rmsea";
  if (/^srmr$/i.test(h)) return "srmr";
  return null;
}

function scanSemFitTables(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);

  // Fallback global N if single unambiguous study sample size exists
  const globalNs = new Set<number>();
  for (const nm of text.matchAll(/\bN\s*=\s*(\d{2,6})\b/g)) {
    const nVal = Number(nm[1]);
    if (Number.isFinite(nVal) && nVal >= 20 && nVal <= 500000) {
      globalNs.add(nVal);
    }
  }
  const singleGlobalN = globalNs.size === 1 ? [...globalNs][0] : undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;

    // 1. Vertical key-value fit row: "RMSEA\t...\t0.961\tFit"
    const vCells = line.split("\t").map((c) => c.trim());
    if (
      vCells.length >= 3 &&
      /^rmsea$/i.test(vCells[0] ?? "") &&
      vCells.some((c) => /^(?:fit|good(?:\s+fit)?|acceptable|pass(?:ed)?)$/i.test(c))
    ) {
      for (let c = 1; c < vCells.length; c++) {
        const parsed = parseNumericCell(vCells[c] ?? "");
        if (parsed && parsed.value >= 0.5 && parsed.value <= 1.0) {
          const key = `v-rmsea-fit:${parsed.rawNum}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-tbl-rmsea-fit-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Extreme RMSEA (≥ 0.50) reported as 'Fit' in SEM table",
              severity: "CRITICAL",
              excerpt: line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `RMSEA = ${parsed.rawNum} (labeled Fit)`,
              computed: "Acceptable RMSEA is typically ≤ 0.08 (values ≥ 0.50 indicate catastrophic misfit or column shift)",
              explanation: `The fit table reports RMSEA = ${parsed.rawNum} alongside a "Fit" verdict. Because RMSEA measures badness of fit (0 = perfect, ≤ 0.08 acceptable), a value of ${parsed.rawNum} cannot indicate acceptable fit and suggests a column-shift or transcription error (e.g., GFI/CFI/TLI pasted into RMSEA).`,
              assumption:
                "Applies to standard RMSEA badness-of-fit indices in SEM/CFA summary tables.",
            });
          }
          break;
        }
      }
      continue;
    }

    // 2. Horizontal SEM fit table header detection
    const headerCells = vCells;
    const colMap = new Map<SemFitColKind, number>();
    for (let c = 0; c < headerCells.length; c++) {
      const kind = classifySemFitHeader(headerCells[c] ?? "");
      if (kind && !colMap.has(kind)) {
        colMap.set(kind, c);
      }
    }
    if (colMap.size < 2) continue;

    // Inspect context around this table for robust/multi-group cues and local N
    const ctxStart = Math.max(0, i - 15);
    const ctxEnd = Math.min(lines.length, i + 15);
    const tableCtx = lines.slice(ctxStart, ctxEnd).join("\n");
    const isRobustTable = ROBUST_OR_MULTIGROUP_CUE.test(tableCtx);

    let localN = singleGlobalN;
    const localNs = [...tableCtx.matchAll(/\bN\s*=\s*(\d{2,6})\b/g)]
      .map((nm) => Number(nm[1]))
      .filter((v) => Number.isFinite(v) && v >= 20 && v <= 500000);
    if (localNs.length === 1) {
      localN = localNs[0];
    }

    // Track per-row implied null non-centrality D0 = chi2_0 - df_0, N-free baseline RMSEA, and ML ladder rows
    const d0Intervals: Array<{ label: string; lo: number; hi: number; cfi: string; chi2: string; df: string }> = [];
    const baseRmseaIntervals: Array<{ label: string; lo: number; hi: number; rmsea: string; tli: string }> = [];
    const ladderRows: Array<{ label: string; chi2: number; df: number; rowLine: string }> = [];

    // Scan subsequent data rows of this table
    for (let r = i + 1; r < Math.min(lines.length, i + 25); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      if (CUTOFF_ROW_CUE.test(rowLine)) continue;

      // Skip rows citing prior literature studies (e.g. "Turkish [ 37 ]") rather than the paper's own model
      if (/\[\s*\d+(?:\s*[-–,]\s*\d+)*\s*\]\s*$/.test(cells[0] ?? "")) continue;

      // Strict row-length alignment to prevent JATS rowspan/colspan column shifts:
      // - offset =  0: cells.length === headerCells.length
      // - offset = -1: header has 1 leading label column & data row omits it (numeric col 0), OR
      //                header has 2 leading non-fit label columns ("Covariates | Model | CFI...") and rowspan omits col 0
      // - offset = +1: header omits empty corner cell (col 0 is a fit metric) & data row has leading non-numeric label
      // - any other mismatch (e.g. dropped cell or colspan sub-header): skip row!
      const firstHeaderKind = classifySemFitHeader(headerCells[0] ?? "");
      const secondHeaderKind = classifySemFitHeader(headerCells[1] ?? "");
      let offset: number | null = null;
      if (cells.length === headerCells.length) {
        offset = 0;
      } else if (
        firstHeaderKind === null &&
        cells.length === headerCells.length - 1 &&
        (parseNumericCell(cells[0] ?? "") !== null ||
          (secondHeaderKind === null &&
            parseNumericCell(cells[0] ?? "") === null &&
            parseNumericCell(cells[1] ?? "") !== null))
      ) {
        offset = -1;
      } else if (
        firstHeaderKind !== null &&
        cells.length === headerCells.length + 1 &&
        parseNumericCell(cells[0] ?? "") === null
      ) {
        offset = 1;
      }
      if (offset === null) continue;

      const getVal = (kind: SemFitColKind) => {
        const idx = colMap.get(kind);
        if (idx === undefined) return null;
        const cellIdx = idx + offset;
        if (cellIdx < 0 || cellIdx >= cells.length) return null;
        return parseNumericCell(cells[cellIdx] ?? "");
      };

      const chi2 = getVal("chi2");
      const df = getVal("df");
      const cminDf = getVal("cmin_df");
      const gfi = getVal("gfi");
      const agfi = getVal("agfi");
      const rfi = getVal("rfi");
      const nfi = getVal("nfi");
      const ifi = getVal("ifi");
      const cfi = getVal("cfi");
      const tli = getVal("tli");
      const pcfi = getVal("pcfi");
      const pnfi = getVal("pnfi");
      const rmsea = getVal("rmsea");
      const srmr = getVal("srmr");

      // Collect implied null D0 = (chi2 - df) / (1 - CFI) interval on non-subgroup rows
      const rowLabel = offset === 0 ? (cells[0] ?? "") : "";
      const isSubgroupRow =
        SUBGROUP_ROW_CUE.test(rowLabel) || SUBGROUP_ROW_CUE.test(headerCells[0] ?? "");

      // Estimator-robust Grade-A Fit-Index Lattice checks (hold under ML, MLR, WLSMV):
      // 1) Zero class: RMSEA = 0 <=> chi2 <= df <=> CFI = 1 <=> TLI >= 1
      const rmseaDecimals = rmsea?.rawNum.split(".")[1]?.length ?? 0;
      if (rmsea && cfi && rmsea.value === 0 && rmseaDecimals >= 3 && cfi.value < 0.992) {
        const key = `zero-rmsea-cfi:${rmsea.rawNum}:${cfi.rawNum}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-tbl-zero-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Fit-index lattice violation: RMSEA = 0.000 requires CFI = 1.000",
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `RMSEA = ${rmsea.rawNum}, CFI = ${cfi.rawNum}`,
            computed: "RMSEA = 0 ⇔ χ² ≤ df ⇔ CFI = 1 (estimator-robust)",
            explanation: `RMSEA = 0 occurs if and only if χ² ≤ df, which forces CFI = 1.000 across ML, MLR, and WLSMV alike; reported RMSEA = ${rmsea.rawNum} beside CFI = ${cfi.rawNum} is impossible.`,
            assumption: "Applies when RMSEA and CFI come from the same estimator variant.",
          });
        }
      }
      if (chi2 && df && rmsea && df.value > 0 && chi2.value <= df.value - 0.5 && rmsea.value > 0.006) {
        const key = `zero-chi2-rmsea:${chi2.rawNum}:${df.rawNum}:${rmsea.rawNum}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-tbl-zero-chi2-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Fit-index lattice violation: χ² ≤ df requires RMSEA = 0",
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `χ² = ${chi2.rawNum}, df = ${df.rawNum}, RMSEA = ${rmsea.rawNum}`,
            computed: "χ² ≤ df ⇒ RMSEA = 0 (estimator-robust)",
            explanation: `Because RMSEA = sqrt(max(0, (χ² − df) / (df·N))), any model with χ² (${chi2.rawNum}) ≤ df (${df.rawNum}) must have RMSEA = 0; reported ${rmsea.rawNum}.`,
            assumption: "Applies when χ², df, and RMSEA come from the same estimator variant.",
          });
        }
      }
      // 2) TLI > CFI when CFI < 1 (estimator-robust: (1-TLI)/(1-CFI) = df0/df > 1)
      if (tli && cfi && cfi.value > 0 && cfi.value < 0.992 && tli.value - cfi.value > Math.max(0.005, halfUlp(tli.rawNum) + halfUlp(cfi.rawNum) + 0.002)) {
        const key = `tli-gt-cfi:${tli.rawNum}:${cfi.rawNum}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-tbl-tli-cfi-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Impossible SEM fit index: TLI exceeds CFI while CFI < 1",
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `CFI = ${cfi.rawNum}, TLI = ${tli.rawNum}`,
            computed: "(1 − TLI) / (1 − CFI) = df₀ / df > 1 ⇒ TLI < CFI whenever CFI < 1",
            explanation: `For any non-trivial model nested below the independence baseline (df < df₀), (1 − TLI)/(1 − CFI) = df₀/df > 1 forces TLI < CFI whenever CFI < 1 (holds under ML, MLR, and WLSMV). Reported TLI (${tli.rawNum}) > CFI (${cfi.rawNum}).`,
            assumption: "Applies when CFI and TLI come from the same estimator variant and baseline.",
          });
        }
      }
      // 3) Incremental ordering: RFI <= NFI and CFI <= IFI (when chi2 >= df)
      if (rfi && nfi && rfi.value - nfi.value > Math.max(0.005, halfUlp(rfi.rawNum) + halfUlp(nfi.rawNum) + 0.002)) {
        const key = `rfi-gt-nfi:${rfi.rawNum}:${nfi.rawNum}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-tbl-rfi-nfi-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Impossible incremental ordering: RFI exceeds NFI",
            severity: "HIGH",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `RFI = ${rfi.rawNum}, NFI = ${nfi.rawNum}`,
            computed: "RFI ≤ NFI whenever df < df₀",
            explanation: `Because (1 − RFI)/(1 − NFI) = df₀/df > 1, RFI can never exceed NFI for a non-trivial model; reported RFI (${rfi.rawNum}) > NFI (${nfi.rawNum}).`,
            assumption: "Applies when RFI and NFI come from the same model and baseline.",
          });
        }
      }
      if (cfi && ifi && cfi.value < 0.995 && cfi.value - ifi.value > Math.max(0.005, halfUlp(cfi.rawNum) + halfUlp(ifi.rawNum) + 0.002)) {
        const key = `cfi-gt-ifi:${cfi.rawNum}:${ifi.rawNum}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-tbl-cfi-ifi-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Impossible incremental ordering: CFI exceeds IFI",
            severity: "HIGH",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `CFI = ${cfi.rawNum}, IFI = ${ifi.rawNum}`,
            computed: "CFI ≤ IFI whenever χ² ≥ df",
            explanation: `For χ² ≥ df, IFI = (χ²₀ − χ²)/(χ²₀ − df) is always at least CFI = 1 − (χ² − df)/(χ²₀ − df₀); reported CFI (${cfi.rawNum}) > IFI (${ifi.rawNum}).`,
            assumption: "Applies when CFI and IFI describe the same model with χ² ≥ df.",
          });
        }
      }

      // 4) Parsimony-ratio exact identity: PNFI / NFI = df / df₀ = PCFI / CFI
      if (
        pnfi &&
        nfi &&
        pcfi &&
        cfi &&
        nfi.value > 0.2 &&
        cfi.value > 0.2 &&
        pnfi.value > 0.05 &&
        pcfi.value > 0.05 &&
        pnfi.value <= nfi.value &&
        pcfi.value <= cfi.value
      ) {
        const pnLo = Math.max(0, pnfi.value - halfUlp(pnfi.rawNum)) / (nfi.value + halfUlp(nfi.rawNum));
        const pnHi = (pnfi.value + halfUlp(pnfi.rawNum)) / Math.max(0.01, nfi.value - halfUlp(nfi.rawNum));
        const pcLo = Math.max(0, pcfi.value - halfUlp(pcfi.rawNum)) / (cfi.value + halfUlp(cfi.rawNum));
        const pcHi = (pcfi.value + halfUlp(pcfi.rawNum)) / Math.max(0.01, cfi.value - halfUlp(cfi.rawNum));
        if (Math.max(pnLo, pcLo) > Math.min(pnHi, pcHi) + 0.025) {
          const key = `pars-ratio:${pnfi.rawNum}:${nfi.rawNum}:${pcfi.rawNum}:${cfi.rawNum}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-tbl-pars-ratio-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Parsimony-ratio contradiction: PNFI / NFI ≠ PCFI / CFI",
              severity: "HIGH",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `PNFI/NFI = ${(pnfi.value / nfi.value).toFixed(3)}, PCFI/CFI = ${(pcfi.value / cfi.value).toFixed(3)}`,
              computed: "PNFI / NFI = df / df₀ = PCFI / CFI",
              explanation: `Both PNFI/NFI (${(pnfi.value / nfi.value).toFixed(3)}) and PCFI/CFI (${(pcfi.value / cfi.value).toFixed(3)}) equal the parsimony ratio df/df₀ and must agree within rounding.`,
              assumption: "Applies to AMOS/LISREL parsimony fit indices from the same model and baseline.",
            });
          }
        }
      }

      // Track N-free baseline RMSEA = RMSEA / sqrt(1 - TLI) (estimator-robust!)
      if (!isSubgroupRow && rmsea && tli && rmsea.value > 0.008 && tli.value > 0.1 && tli.value < 0.985) {
        const rLo = Math.max(0.001, rmsea.value - halfUlp(rmsea.rawNum) - 0.0005);
        const rHi = rmsea.value + halfUlp(rmsea.rawNum) + 0.0005;
        const omTLiLo = Math.max(0.002, 1 - (tli.value + halfUlp(tli.rawNum) + 0.0005));
        const omTLiHi = 1 - Math.max(0, tli.value - halfUlp(tli.rawNum) - 0.0005);
        baseRmseaIntervals.push({
          label: rowLabel || `Row ${r - i}`,
          lo: rLo / Math.sqrt(omTLiHi),
          hi: rHi / Math.sqrt(omTLiLo),
          rmsea: rmsea.rawNum,
          tli: tli.rawNum,
        });
      }

      // Track unscaled ML factor-ladder rows for monotone chi2 check
      if (!isRobustTable && !isSubgroupRow && chi2 && df && /\b\d+[- ]?factor\b/i.test(rowLabel)) {
        ladderRows.push({
          label: rowLabel,
          chi2: chi2.value,
          df: df.value,
          rowLine,
        });
      }

      if (
        !isRobustTable &&
        chi2 &&
        df &&
        cfi &&
        !isSubgroupRow &&
        chi2.value > df.value + 5 &&
        cfi.value > 0.1 &&
        cfi.value < 0.995
      ) {
        const eps = halfUlp(cfi.rawNum) + 0.0005;
        const denomMin = Math.max(0.001, 1 - (cfi.value + eps));
        const denomMax = 1 - Math.max(0, cfi.value - eps);
        d0Intervals.push({
          label: rowLabel || `Row ${r - i}`,
          lo: (chi2.value - df.value) / denomMax,
          hi: (chi2.value - df.value) / denomMin,
          cfi: cfi.rawNum,
          chi2: chi2.rawNum,
          df: df.rawNum,
        });
      }

      // 2a-extra: PCFI > CFI or PNFI > NFI impossibility (since df <= df_0 always)
      if (pcfi && cfi && cfi.value > 0 && cfi.value <= 1 && pcfi.value - cfi.value > 0.002) {
        const key = `tbl-pcfi-cfi:${pcfi.rawNum}:${cfi.rawNum}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-tbl-pcfi-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Impossible SEM fit index: PCFI exceeds CFI",
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `PCFI = ${pcfi.rawNum}, CFI = ${cfi.rawNum}`,
            computed: "PCFI = (df / df₀) × CFI ≤ CFI",
            explanation: `Because model df cannot exceed independence-model df₀, parsimony-adjusted PCFI can never exceed CFI; reported PCFI (${pcfi.rawNum}) > CFI (${cfi.rawNum}).`,
            assumption: "Applies when PCFI and CFI describe the same model row.",
          });
        }
      }
      if (pnfi && nfi && nfi.value > 0 && nfi.value <= 1 && pnfi.value - nfi.value > 0.002) {
        const key = `tbl-pnfi-nfi:${pnfi.rawNum}:${nfi.rawNum}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-tbl-pnfi-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Impossible SEM fit index: PNFI exceeds NFI",
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `PNFI = ${pnfi.rawNum}, NFI = ${nfi.rawNum}`,
            computed: "PNFI = (df / df₀) × NFI ≤ NFI",
            explanation: `Because model df cannot exceed independence-model df₀, parsimony-adjusted PNFI can never exceed NFI; reported PNFI (${pnfi.rawNum}) > NFI (${nfi.rawNum}).`,
            assumption: "Applies when PNFI and NFI describe the same model row.",
          });
        }
      }

      // Upper-bound checks for bounded indices (GFI, AGFI, NFI, PCFI, PNFI <= 1.0)
      for (const [name, cell] of [
        ["GFI", gfi],
        ["AGFI", agfi],
        ["NFI", nfi],
        ["PCFI", pcfi],
        ["PNFI", pnfi],
      ] as const) {
        if (cell && cell.value > 1.005) {
          const key = `tbl-gt1:${name}:${cell.rawNum}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-tbl-gt1-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: `Tabular SEM ${name} exceeds 1.0`,
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${name} = ${cell.rawNum}`,
              computed: `${name} ≤ 1.0`,
              explanation: `Unlike TLI/IFI, ${name} is bounded above by 1.0; reported ${name} = ${cell.rawNum} is mathematically impossible.`,
              assumption: `Applies to standard ${name} fit-index column values.`,
            });
          }
        }
      }

      // 2a. χ² / df vs reported CMIN/DF
      if (chi2 && df && cminDf && df.value > 0 && chi2.value >= 0) {
        const calcRatio = chi2.value / df.value;
        const tol = Math.max(0.05, 0.02 * calcRatio);
        if (Math.abs(cminDf.value - calcRatio) > tol) {
          const key = `tbl-cmindf:${chi2.rawNum}:${df.rawNum}:${cminDf.rawNum}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-tbl-cmindf-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Reported χ²/df (CMIN/DF) contradicts χ² and df in fit table",
              severity: Math.abs(cminDf.value - calcRatio) > 0.3 ? "CRITICAL" : "HIGH",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `χ² = ${chi2.rawNum}, df = ${df.rawNum}, χ²/df = ${cminDf.rawNum}`,
              computed: `χ² / df = ${calcRatio.toFixed(3)}`,
              explanation: `Dividing reported χ² (${chi2.rawNum}) by df (${df.rawNum}) yields ${calcRatio.toFixed(3)}, which contradicts the reported CMIN/DF of ${cminDf.rawNum} in the same row.`,
              assumption:
                "Applies when χ², df, and χ²/df (CMIN/DF) describe the same SEM model.",
            });
          }
        }
      }

      // 2b. AGFI > GFI impossibility
      if (gfi && agfi && gfi.value > 0 && gfi.value < 0.999 && agfi.value <= 1.05) {
        const tol = Math.max(0.0008, halfUlp(agfi.rawNum) + halfUlp(gfi.rawNum) + 0.0002);
        if (agfi.value - gfi.value > tol) {
          const key = `tbl-agfi-gfi:${gfi.rawNum}:${agfi.rawNum}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-tbl-agfi-gfi-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Impossible SEM fit index: AGFI exceeds GFI",
              severity: "HIGH",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `GFI = ${gfi.rawNum}, AGFI = ${agfi.rawNum}`,
              computed: "AGFI ≤ GFI whenever GFI < 1",
              explanation: `By definition, AGFI = 1 − [p(p + 1) / (2·df)] × (1 − GFI). Because a fitted model always has df < p(p + 1)/2, AGFI can never exceed GFI when GFI < 1; reported AGFI (${agfi.rawNum}) > GFI (${gfi.rawNum}).`,
              assumption:
                "Applies when GFI and AGFI refer to the same SEM model row.",
            });
          }
        }
      }

      // 2c. NFI > CFI with impossible implied null df_0
      if (
        !isRobustTable &&
        nfi &&
        cfi &&
        df &&
        df.value >= 10 &&
        nfi.value >= 0.85 &&
        nfi.value < 0.999 &&
        nfi.value - cfi.value > 0.002
      ) {
        const minDf0 = df.value / (1 - nfi.value);
        if (minDf0 > Math.max(1500, 10 * df.value)) {
          const minItems = Math.ceil((1 + Math.sqrt(1 + 8 * minDf0)) / 2);
          const key = `tbl-nfi-cfi:${df.rawNum}:${nfi.rawNum}:${cfi.rawNum}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-tbl-nfi-cfi-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Reported NFI exceeds CFI with implausible implied null df₀",
              severity: "HIGH",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `df = ${df.rawNum}, NFI = ${nfi.rawNum}, CFI = ${cfi.rawNum}`,
              computed: `CFI < NFI requires null df₀ > ${Math.round(minDf0)} (p ≥ ${minItems} observed variables)`,
              explanation: `For CFI < NFI to hold under standard ML estimation, the independence-model degrees of freedom must satisfy df₀ > df / (1 − NFI) = ${Math.round(minDf0)} (requiring at least p ≥ ${minItems} observed indicators despite model df = ${df.rawNum}).`,
              assumption:
                "Assumes standard ML NFI and CFI computed against the same independence baseline model.",
            });
          }
        }
      }

      // 2d. Tabular RMSEA vs (chi2, df, N) on non-subgroup rows
      if (
        !isRobustTable &&
        chi2 &&
        df &&
        rmsea &&
        localN !== undefined &&
        df.value > 0 &&
        chi2.value >= 0 &&
        !SUBGROUP_ROW_CUE.test(rowLabel) &&
        !SUBGROUP_ROW_CUE.test(headerCells[0] ?? "")
      ) {
        const calc1 = computeRmsea(chi2.value, df.value, localN, true);
        const calc2 = computeRmsea(chi2.value, df.value, localN, false);
        const minDiff = Math.min(
          Math.abs(rmsea.value - calc1),
          Math.abs(rmsea.value - calc2),
        );
        const tol = Math.max(0.02, halfUlp(rmsea.rawNum) + 0.003);
        if (Number.isFinite(minDiff) && minDiff > tol) {
          const key = `tbl-rmsea:${chi2.rawNum}:${df.rawNum}:${localN}:${rmsea.rawNum}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-tbl-rmsea-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Tabular RMSEA inconsistent with χ², df, and N",
              severity: minDiff > 0.04 ? "CRITICAL" : "HIGH",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `RMSEA = ${rmsea.rawNum} (χ² = ${chi2.rawNum}, df = ${df.rawNum}, N = ${localN})`,
              computed: `RMSEA = ${calc1.toFixed(4)} (N-1) / ${calc2.toFixed(4)} (N)`,
              explanation: `From the table's χ² (${chi2.rawNum}), df (${df.rawNum}), and study sample size N = ${localN}, unscaled ML RMSEA is ${calc1.toFixed(4)}, differing from reported ${rmsea.rawNum} by ${minDiff.toFixed(4)}.`,
              assumption:
                "Assumes single-group unscaled ML estimation using the study's full sample size N.",
            });
          }
        }
      }

      // 2e. Tabular impossible bounds (CFI > 1.005, negative RMSEA/SRMR)
      if (cfi && (cfi.value > 1.005 || cfi.value < 0)) {
        const key = `tbl-cfi:${cfi.rawNum}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-tbl-cfi-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Tabular SEM CFI outside [0, 1]",
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `CFI = ${cfi.rawNum}`,
            computed: "0 ≤ CFI ≤ 1",
            explanation: `Reported tabular CFI = ${cfi.rawNum} lies outside the mathematical range [0, 1].`,
            assumption: "Applies to Comparative Fit Index column values.",
          });
        }
      }
      if (srmr && srmr.value < 0) {
        const key = `tbl-srmr:${srmr.rawNum}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-tbl-srmr-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Negative tabular SEM SRMR",
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `SRMR = ${srmr.rawNum}`,
            computed: "SRMR ≥ 0",
            explanation: `SRMR cannot be negative; reported SRMR = ${srmr.rawNum}.`,
            assumption: "Applies to SRMR point estimates rather than ΔSRMR differences.",
          });
        }
      }
    }

    // 3. Cross-row nested CFA null-model D0 = (chi2 - df)/(1 - CFI) consistency check
    // Only compare rows whose df are within 35% of each other (same observed item set)
    if (d0Intervals.length >= 2) {
      const dfVals = d0Intervals.map((x) => Number(x.df));
      const dfRatio = Math.max(...dfVals) / Math.max(1, Math.min(...dfVals));
      if (dfRatio <= 1.35) {
        let maxLo = d0Intervals[0];
        let minHi = d0Intervals[0];
        for (const iv of d0Intervals) {
          if (maxLo && iv.lo > maxLo.lo) maxLo = iv;
          if (minHi && iv.hi < minHi.hi) minHi = iv;
        }
        // Require a conservative 20% separation beyond rounding bounds to avoid scaling noise
        if (maxLo && minHi && maxLo.lo > minHi.hi * 1.2) {
          const key = `nested-d0:${minHi.label}:${maxLo.label}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-tbl-nested-cfi-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Nested CFA comparison rows imply incompatible null-model baselines (χ²₀ − df₀)",
              severity: "HIGH",
              excerpt: `${minHi.label} (χ²=${minHi.chi2}, df=${minHi.df}, CFI=${minHi.cfi}) vs ${maxLo.label} (χ²=${maxLo.chi2}, df=${maxLo.df}, CFI=${maxLo.cfi})`,
              reported: `${minHi.label} implies D₀ ∈ [${Math.round(minHi.lo)}, ${Math.round(minHi.hi)}]; ${maxLo.label} implies D₀ ∈ [${Math.round(maxLo.lo)}, ${Math.round(maxLo.hi)}]`,
              computed: "All models on the same observed indicators share one identical null baseline D₀ = χ²₀ − df₀",
              explanation: `Because CFI = 1 − (χ² − df) / D₀ uses the same independence baseline D₀ = χ²₀ − df₀ across all nested CFA models on the same items, the rounding intervals for D₀ must overlap. Here ${minHi.label} (upper bound ${Math.round(minHi.hi)}) and ${maxLo.label} (lower bound ${Math.round(maxLo.lo)}) are disjoint by >20%.`,
              assumption:
                "Applies when all models in the table were fitted to the exact same observed indicators and sample using unscaled ML.",
            });
          }
        }
      }
    }

    // 4. Estimator-robust N-free baseline RMSEA = RMSEA / sqrt(1 - TLI) consistency across same-data nested rows
    if (baseRmseaIntervals.length >= 2 && d0Intervals.length >= 2) {
      const dfVals = d0Intervals.map((x) => Number(x.df));
      const dfRatio = Math.max(...dfVals) / Math.max(1, Math.min(...dfVals));
      if (dfRatio <= 1.35) {
        let maxLo = baseRmseaIntervals[0];
        let minHi = baseRmseaIntervals[0];
        for (const iv of baseRmseaIntervals) {
          if (maxLo && iv.lo > maxLo.lo) maxLo = iv;
          if (minHi && iv.hi < minHi.hi) minHi = iv;
        }
        if (maxLo && minHi && maxLo.lo > minHi.hi * 1.25) {
          const key = `base-rmsea:${minHi.label}:${maxLo.label}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-tbl-base-rmsea-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Nested CFA rows imply incompatible N-free baseline RMSEA (RMSEA / √(1 − TLI))",
              severity: "HIGH",
              excerpt: `${minHi.label} (RMSEA=${minHi.rmsea}, TLI=${minHi.tli}) vs ${maxLo.label} (RMSEA=${maxLo.rmsea}, TLI=${maxLo.tli})`,
              reported: `Baseline RMSEA ∈ [${minHi.lo.toFixed(3)}, ${minHi.hi.toFixed(3)}] vs [${maxLo.lo.toFixed(3)}, ${maxLo.hi.toFixed(3)}]`,
              computed: "RMSEA / √(1 − TLI) is a single dataset constant across all models on the same data (estimator-robust)",
              explanation: `Because RMSEA / √(1 − TLI) equals the independence-model RMSEA (requiring neither χ² nor N), all models fitted to the same data must share one overlapping interval. Here ${minHi.label} and ${maxLo.label} are disjoint by >25%.`,
              assumption: "Applies when all compared models were fitted to the same observed items and sample.",
            });
          }
        }
      }
    }

    // 5. Nested factor-merge ladder: under unscaled ML, higher df (more constrained k-factor) cannot have strictly lower χ²
    if (ladderRows.length >= 2) {
      const sorted = ladderRows.toSorted((a, b) => a.df - b.df);
      for (let k = 0; k + 1 < sorted.length; k++) {
        const lessConstrained = sorted[k];
        const moreConstrained = sorted[k + 1];
        if (!lessConstrained || !moreConstrained) continue;
        if (moreConstrained.df > lessConstrained.df && moreConstrained.chi2 < lessConstrained.chi2 - 1.0) {
          const key = `ladder-mono:${lessConstrained.label}:${moreConstrained.label}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-tbl-ladder-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Non-monotone ML χ² in nested factor-comparison ladder",
              severity: "HIGH",
              excerpt: `${lessConstrained.label} (df=${lessConstrained.df}, χ²=${lessConstrained.chi2}) vs ${moreConstrained.label} (df=${moreConstrained.df}, χ²=${moreConstrained.chi2})`,
              reported: `More constrained model (${moreConstrained.label}, df=${moreConstrained.df}) has lower χ² (${moreConstrained.chi2}) than ${lessConstrained.label} (${lessConstrained.chi2})`,
              computed: "χ²(restricted) ≥ χ²(general) always under unscaled ML",
              explanation: `Under unscaled ML on the same data, adding factor-merge constraints (increasing df from ${lessConstrained.df} to ${moreConstrained.df}) cannot lower χ²; reported χ² dropped from ${lessConstrained.chi2} to ${moreConstrained.chi2}.`,
              assumption: "Applies to nested k-factor models estimated via unscaled ML on the same indicators.",
            });
          }
        }
      }
    }
  }

  return findings;
}

function scanFornellLarckerMsvAsv(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);

  // 1. Check ASV <= MSV within any validity table having MSV and ASV columns,
  //    and record per-construct MSV by normalized construct key.
  const constructMsv = new Map<string, { raw: string; val: number; name: string }>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const msvCol = hdr.findIndex((h) => /^msv$/i.test(h));
    const asvCol = hdr.findIndex((h) => /^asv$/i.test(h));
    if (msvCol === -1) continue;

    for (let r = i + 1; r < Math.min(lines.length, i + 30); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      if (cells.length !== hdr.length) continue;
      const name = (cells[0] ?? "").trim();
      // Skip column-numbering sub-header rows like "1\t2\t3\t4\t5\t6"
      if (/^\d+$/.test(name)) continue;
      const msv = parseNumericCell(cells[msvCol] ?? "");
      const asv = asvCol >= 0 ? parseNumericCell(cells[asvCol] ?? "") : null;

      if (msv && name && msv.value >= 0 && msv.value <= 1) {
        constructMsv.set(name.toLowerCase().replace(/[^a-z0-9]/g, ""), {
          raw: msv.rawNum,
          val: msv.value,
          name,
        });
      }
      if (
        msv &&
        asv &&
        msv.value >= 0 &&
        msv.value <= 1 &&
        asv.value >= 0 &&
        asv.value <= 1 &&
        asv.value - msv.value > 0.002
      ) {
        const key = `asv-gt-msv:${name}:${asv.rawNum}:${msv.rawNum}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-fl-asv-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Impossible discriminant validity: ASV exceeds MSV",
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `${name}: ASV = ${asv.rawNum}, MSV = ${msv.rawNum}`,
            computed: "ASV (average squared correlation) ≤ MSV (maximum squared correlation)",
            explanation: `Average Shared Variance (ASV) is the mean of squared inter-construct correlations and can never exceed Maximum Shared Variance (MSV); reported ASV (${asv.rawNum}) > MSV (${msv.rawNum}).`,
            assumption: "Applies to standard Fornell-Larcker MSV and ASV validity columns.",
          });
        }
      }
    }
  }

  // 2. Cross-check recorded MSV against any construct correlation / Fornell-Larcker matrix
  if (constructMsv.size >= 2) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (!line.includes("\t")) continue;
      const hdr = line.split("\t").map((c) => c.trim());
      if (hdr.length < 4) continue;
      // Match matrix header where >= 3 columns match known construct keys
      const colKeys = hdr.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
      const matchedCols = colKeys.filter((k) => constructMsv.has(k)).length;
      if (matchedCols < 3) continue;

      for (let r = i + 1; r < Math.min(lines.length, i + 25); r++) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.includes("\t")) break;
        const cells = rowLine.split("\t").map((c) => c.trim());
        const rowKey = (cells[0] ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
        const rowMsv = constructMsv.get(rowKey);
        if (!rowMsv) continue;

        for (let c = 1; c < Math.min(cells.length, colKeys.length); c++) {
          const colKey = colKeys[c] ?? "";
          if (!colKey || colKey === rowKey) continue; // skip diagonal (√AVE)
          const cell = parseNumericCell(cells[c] ?? "");
          if (!cell || Math.abs(cell.value) > 1.0) continue;
          const r2 = cell.value * cell.value;
          if (r2 > rowMsv.val + 0.03) {
            const key = `msv-r2:${rowKey}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-fl-msv-r2-${findings.length + 1}`,
                detector: "sem_fit_algebra",
                label: `Reported MSV contradicts squared correlation in discriminant-validity matrix (${rowMsv.name})`,
                severity: "HIGH",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${rowMsv.name} MSV = ${rowMsv.raw}, off-diagonal r = ${cell.rawNum}`,
                computed: `r² = ${r2.toFixed(3)} > reported MSV (${rowMsv.raw})`,
                explanation: `Maximum Shared Variance (MSV) equals the maximum squared inter-construct correlation. In the discriminant-validity matrix, ${rowMsv.name} has an off-diagonal correlation of r = ${cell.rawNum} (r² = ${r2.toFixed(3)}), which exceeds its reported MSV of ${rowMsv.raw}.`,
                assumption:
                  "Applies when both tables report on the same constructs and off-diagonal cells are inter-construct correlations r.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

function scanRobustNaiveChi2Diff(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!/\b(?:WLSMV|MLR|MLM)\b/.test(text)) return findings;
  if (/\b(?:DIFFTEST|Satorra[- ]?Bentler|Yuan[- ]?Bentler|scaled\s+(?:chi[- ]?square|χ²|difference)|corrected\s+chi[- ]?square)\b/i.test(text)) {
    return findings;
  }
  const m = text.match(/Δ\s*(?:χ²|χ2|chi[- ]?square)\s*=\s*\d+(?:\.\d+)?/i);
  if (m && m.index !== undefined) {
    findings.push({
      id: "sem-robust-naive-dchi2-1",
      detector: "sem_fit_algebra",
      label: "Chi-square difference test under WLSMV/MLR without DIFFTEST or Satorra-Bentler scaling",
      severity: "MEDIUM",
      excerpt: snippetAt(text, m.index, m[0].length),
      reported: m[0],
      computed: "WLSMV/MLR nested comparisons require Mplus DIFFTEST or Satorra-Bentler/Yuan-Bentler scaled Δχ²",
      explanation:
        "Under robust/mean-and-variance-adjusted estimators (WLSMV, MLR, MLM), a naive difference between two nested χ² values is not χ²-distributed; Mplus DIFFTEST or Satorra-Bentler scaling is required.",
      assumption:
        "Verify whether Satorra-Bentler scaling or Mplus DIFFTEST was performed but omitted from the text.",
    });
  }
  return findings;
}

/**
 * Scan paper text for SEM/CFA global fit-index algebraic errors, impossible
 * bounds, CAIC/BIC inconsistencies, tabular fit impossibilities, Bartlett df
 * impossibilities, and cross-variable-set BIC comparisons.
 */
export function scanSemFitIndices(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 10) return [];
  return [
    ...scanImpossibleSemBounds(text),
    ...scanRmseaOutsideCi(text),
    ...scanRmseaReplay(text),
    ...scanBartlettSphericityDf(text),
    ...scanSemFitTables(text),
    ...scanFornellLarckerMsvAsv(text),
    ...scanRobustNaiveChi2Diff(text),
    ...scanIcConsistency(text),
    ...scanCrossVariableSetIcComparability(text),
  ];
}
