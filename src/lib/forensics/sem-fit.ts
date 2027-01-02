import type { AdvancedFinding } from "./advanced";
import { pFromChi2 } from "./stat-table";
import { computeMultiGroupRmsea, scanMplusMath } from "./mplus-math";

export type MomentConvention = "lavaan" | "offdiag";

export function nMoments(
  p: number,
  convention: MomentConvention = "lavaan",
): number {
  if (!Number.isInteger(p) || p < 1) {
    throw new RangeError("p must be a positive integer");
  }
  return convention === "lavaan" ? (p * (p + 1)) / 2 : (p * (p - 1)) / 2;
}

export function cfaDf(p: number, m = 1): number {
  if (!Number.isInteger(p) || p < 1 || !Number.isInteger(m) || m < 1) {
    throw new RangeError("p and m must be positive integers");
  }
  return (p * (p + 1)) / 2 - (2 * p + (m * (m - 1)) / 2);
}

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
  /\b(?:wlsmv|wls|dwls|uls|gls|mlr|mlm|mlmv|satorra[- ]?bentler|yuan[- ]?bentler|scaled|robust|multi[- ]?group|multigroup|measurement\s+invariance|configural|metric\s+invariance|scalar\s+invariance|strict\s+invariance|bollen[- ]?stine|bootstrap(?:ped)?|nested|diff(?:erence)?\s+test|difftest|bayes(?:ian)?|bsem|ppp|brmsea|bcfi|btli|dic)\b/i;

const WIDE_MULTIGROUP_CUE =
  /\b(?:multi[- ]?group|multigroup|measurement\s+invariance|configural\s+invariance|metric\s+invariance|scalar\s+invariance|strict\s+invariance|mgcfa|multiple[- ]?group)\b/i;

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

function extractGlobalSampleSizes(text: string): {
  singleGlobalN: number | undefined;
  allNs: Set<number>;
} {
  const allNs = new Set<number>();
  const clusterNounRe =
    /^\s*(?:firms?|companies|organizations?|organisations?|teams?|schools?|classes|classrooms?|clusters?|groups?|subgroups?|hospitals?|clinics?|countries|nations?|dyads?|pairs?|items?|indicators?|studies|waves?|time\s*points?|datasets?|data\s*sets?|imputations?|variables?|factors?|scales?|subscales?|models?)\b/i;

  for (const nm of text.matchAll(/\b[Nn]\s*=\s*(\d{1,3}(?:,\d{3})+|\d{2,6})(?!\d|,\d{3})\b/g)) {
    const raw = nm[1];
    if (!raw) continue;
    const after = text.slice((nm.index ?? 0) + nm[0].length, (nm.index ?? 0) + nm[0].length + 32);
    if (clusterNounRe.test(after)) continue;
    const nVal = Number(raw.replace(/,/g, ""));
    if (Number.isFinite(nVal) && nVal >= 20 && nVal <= 500000) {
      allNs.add(nVal);
    }
  }
  for (const pm of text.matchAll(
    /\b(?:sample\s+of|final\s+sample\s+(?:of|comprised|consisted\s+of)|total\s+of)\s+(\d{1,3}(?:,\d{3})+|\d{2,6})\s+(?:participants?|respondents?|patients?|students?|employees?|individuals?|adolescents?|adults?|subjects?|cases?|valid\s+(?:responses?|samples?|questionnaires?))\b/gi,
  )) {
    const raw = pm[1];
    if (!raw) continue;
    const nVal = Number(raw.replace(/,/g, ""));
    if (Number.isFinite(nVal) && nVal >= 20 && nVal <= 500000) {
      allNs.add(nVal);
    }
  }
  const singleGlobalN = allNs.size === 1 ? [...allNs][0] : undefined;
  return { singleGlobalN, allNs };
}

function sameSentenceSlice(text: string, idx: number, maxBack: number, maxFwd: number): {
  slice: string;
  start: number;
} {
  const rawStart = Math.max(0, idx - maxBack);
  const rawEnd = Math.min(text.length, idx + maxFwd);
  const before = text.slice(rawStart, idx);
  const after = text.slice(idx, rawEnd);

  let start = rawStart;
  const sentBreakBefore = [...before.matchAll(/(?:[.!?]\s+(?=[A-Z])|\n\s*\n)/g)];
  if (sentBreakBefore.length > 0) {
    const last = sentBreakBefore[sentBreakBefore.length - 1];
    if (last && last.index !== undefined) {
      start = rawStart + last.index + last[0].length;
    }
  }

  let end = rawEnd;
  const sentBreakAfter = after.match(/(?:[.!?]\s+(?=[A-Z])|\n\s*\n)/);
  if (sentBreakAfter && sentBreakAfter.index !== undefined) {
    end = idx + sentBreakAfter.index + 1;
  }

  return { slice: text.slice(start, end), start };
}

const DOC_ROBUST_ESTIMATOR_RE =
  /\b(?:wlsmv|dwls|ulsmv|mlr|mlmv|satorra[- ]?bentler|yuan[- ]?bentler)\b/i;

const EXPLICIT_UNSCALED_ML_RE =
  /\b(?:unscaled\s+ml|ordinary\s+ml|standard\s+ml|ml\s+cfa|maximum\s+likelihood\s*\(\s*ml\s*\))\b/i;

function scanRmseaReplay(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();

  const rmseaRe = /(?<![Δδd])\bRMSEA\s*[:=]\s*(\d?\.\d+)/gi;
  const { singleGlobalN } = extractGlobalSampleSizes(text);
  const docHasRobustEst = DOC_ROBUST_ESTIMATOR_RE.test(text);

  for (const m of text.matchAll(rmseaRe)) {
    const rmseaRaw = m[1];
    if (!rmseaRaw) continue;
    const idx = m.index ?? 0;
    const prefix = text.slice(Math.max(0, idx - 32), idx);
    if (/(?:delta|change\s+in|[Δδ]|h\s*[0₀]\s*[:=]?|null|power|close[- ]?fit|poor[- ]?fit|cut[- ]?off|threshold|criteri(?:on|a))\s*$/i.test(prefix)) {
      continue;
    }

    const rmseaRep = Number(rmseaRaw);
    if (!Number.isFinite(rmseaRep) || rmseaRep < 0 || rmseaRep > 1.5) continue;

    const { slice: window, start: winStart } = sameSentenceSlice(text, idx, 260, 220);

    if (ROBUST_OR_MULTIGROUP_CUE.test(window)) continue;
    if (docHasRobustEst && !EXPLICIT_UNSCALED_ML_RE.test(window)) continue;
    const wideWin = text.slice(Math.max(0, idx - 600), Math.min(text.length, idx + 450));
    if (WIDE_MULTIGROUP_CUE.test(wideWin)) continue;

    let chi2: number | undefined;
    let df: number | undefined;
    let localN: number | undefined;
    const rmseaRelIdx = idx - winStart;

    const parenMatches = [
      ...window.matchAll(
        /(?<![Δδ∆])(?:χ²|χ2|chi-?square|chi2)\s*\(\s*(\d+(?:\.\d+)?)\s*(?:,\s*N\s*=\s*(\d{1,3}(?:,\d{3})+|\d+))?\s*\)\s*=\s*(\d+(?:\.\d+)?)/gi,
      ),
    ].filter((pm) => {
      const pfx = window.slice(Math.max(0, (pm.index ?? 0) - 24), pm.index ?? 0);
      return !/(?:diff(?:erence)?\s+in|change\s+in|delta)\s*$/i.test(pfx);
    });
    if (parenMatches.length > 0) {
      const beforeMatches = parenMatches.filter((pm) => (pm.index ?? 0) <= rmseaRelIdx);
      const chosen =
        beforeMatches.length > 0
          ? beforeMatches[beforeMatches.length - 1]
          : parenMatches[0];
      if (chosen?.[1] && chosen[3]) {
        df = Number(chosen[1]);
        chi2 = Number(chosen[3]);
        if (chosen[2]) localN = Number(chosen[2].replace(/,/g, ""));
      }
    } else {
      const chiMatches = [
        ...window.matchAll(/(?<![Δδ∆])(?:χ²|χ2|chi-?square|chi2)(?!\s*\/\s*df)\s*[:=]\s*(\d+(?:\.\d+)?)/gi),
      ].filter((cm) => {
        const pfx = window.slice(Math.max(0, (cm.index ?? 0) - 24), cm.index ?? 0);
        return !/(?:diff(?:erence)?\s+in|change\s+in|delta)\s*$/i.test(pfx);
      });
      const dfMatches = [...window.matchAll(/(?<![A-Za-z/Δδ∆])df\s*[:=]\s*(\d+)(?!\.\d)\b/gi)];
      const chiBefore = chiMatches.filter((cm) => (cm.index ?? 0) <= rmseaRelIdx);
      const dfBefore = dfMatches.filter((dm) => (dm.index ?? 0) <= rmseaRelIdx);
      const chiMatch = chiBefore.length > 0 ? chiBefore[chiBefore.length - 1] : chiMatches[0];
      const dfMatch = dfBefore.length > 0 ? dfBefore[dfBefore.length - 1] : dfMatches[0];
      if (chiMatch?.[1] && dfMatch?.[1]) {
        chi2 = Number(chiMatch[1]);
        df = Number(dfMatch[1]);
      }
    }

    if (chi2 === undefined || df === undefined || df <= 0 || chi2 < 0) continue;

    if (localN === undefined) {
      const nMatch = window.match(/\b[Nn]\s*=\s*(\d{1,3}(?:,\d{3})+|\d{2,6})(?!\d|,\d{3})\b/);
      if (nMatch?.[1]) {
        localN = Number(nMatch[1].replace(/,/g, ""));
      } else {
        const proseN = window.match(/\bsample\s+of\s+(\d{1,3}(?:,\d{3})+|\d{2,6})\b/i);
        if (proseN?.[1]) {
          localN = Number(proseN[1].replace(/,/g, ""));
        } else {
          localN = singleGlobalN;
        }
      }
    }

    if (localN === undefined || localN < 20) continue;

    const calcNMinus1 = computeRmsea(chi2, df, localN, true);
    const calcN = computeRmsea(chi2, df, localN, false);
    if (!Number.isFinite(calcNMinus1) || !Number.isFinite(calcN)) continue;

    const grpMatch = wideWin.match(/\b([2-6])\s+(?:groups?|subgroups?|samples?|cohorts?|countries|cultures)\b/i);
    const mgCands: number[] = [];
    if (grpMatch?.[1]) {
      const g = Number(grpMatch[1]);
      mgCands.push(
        computeMultiGroupRmsea(chi2, df, localN, g, true),
        computeMultiGroupRmsea(chi2, df, localN, g, false),
      );
    }

    const minDiff = Math.min(
      Math.abs(rmseaRep - calcNMinus1),
      Math.abs(rmseaRep - calcN),
      ...mgCands.filter(Number.isFinite).map((v) => Math.abs(rmseaRep - v)),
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

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const nextLine = lines[i + 1] ?? "";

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

    if (/[\t|]/.test(line) && /\bAIC\b/i.test(line) && /\bBIC\b/i.test(line)) {
      const delim = line.includes("\t") ? "\t" : "|";
      const headerCells = line
        .split(delim)
        .map((c) => c.trim())
        .filter((c, idx, arr) => !(delim === "|" && (idx === 0 || idx === arr.length - 1) && c === ""));
      const aicIdx = headerCells.findIndex((c) => /^AIC$/i.test(c));
      const bicIdx = headerCells.findIndex((c) => /^(?:Schwarz\s+)?BIC$/i.test(c));
      const sabicIdx = headerCells.findIndex((c) =>
        /^(?:(?:sample[- ]?size[- ]?)?adjusted\s+bic|sabic|s?sa[- ]?bic|abic|bic[- ]?adj)$/i.test(c),
      );
      if (aicIdx >= 0 && bicIdx >= 0 && sabicIdx >= 0 && aicIdx !== bicIdx && sabicIdx !== bicIdx) {
        let maxDataRowCells = 0;
        for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
          const probeLine = lines[r] ?? "";
          if (!probeLine.trim()) break;
          if (!probeLine.includes(delim)) break;
          if (/^\s*\|?\s*[-:]+\s*\|/.test(probeLine)) continue;
          const probeCells = probeLine
            .split(delim)
            .map((c) => c.trim())
            .filter(
              (c, idx, arr) => !(delim === "|" && (idx === 0 || idx === arr.length - 1) && c === ""),
            );
          if (probeCells.some((c) => parseNumericCell(c) !== null)) {
            maxDataRowCells = Math.max(maxDataRowCells, probeCells.length);
          }
        }
        if (maxDataRowCells > headerCells.length) continue;

        for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
          const rowLine = lines[r] ?? "";
          if (!rowLine.trim()) break;
          if (!rowLine.includes(delim)) break;
          if (/^\s*\|?\s*[-:]+\s*\|/.test(rowLine)) continue;
          const rowCells = rowLine
            .split(delim)
            .map((c) => c.trim())
            .filter(
              (c, idx, arr) => !(delim === "|" && (idx === 0 || idx === arr.length - 1) && c === ""),
            );
          if (rowCells.length !== headerCells.length) continue;
          const aicParsed = parseNumericCell(rowCells[aicIdx] ?? "");
          const bicParsed = parseNumericCell(rowCells[bicIdx] ?? "");
          const sabicParsed = parseNumericCell(rowCells[sabicIdx] ?? "");
          if (!aicParsed || !bicParsed || !sabicParsed) continue;
          const aic = aicParsed.value;
          const bic = bicParsed.value;
          const sabic = sabicParsed.value;
          if (!Number.isFinite(aic) || !Number.isFinite(bic) || !Number.isFinite(sabic)) continue;
          const nextAfterSabic =
            sabicIdx + 1 < rowCells.length ? parseNumericCell(rowCells[sabicIdx + 1] ?? "") : null;
          if (
            nextAfterSabic &&
            Number.isInteger(aic) &&
            Math.abs(aic) <= 300 &&
            Math.abs(bic) >= 1000 &&
            bic < nextAfterSabic.value &&
            nextAfterSabic.value < sabic
          ) {
            continue;
          }
          const rowLabel = (rowCells[0] || `Row ${r - i}`).slice(0, 60);

          if (bic - aic >= 20 && Math.abs(sabic - aic) <= 0.005) {
            const key = `sabic-eq-aic:${rowLabel}:${aic}:${bic}:${sabic}`;
            if (seen.has(key)) continue;
            seen.add(key);
            findings.push({
              id: `sem-sabic-aic-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Reported Adjusted BIC (SABIC) is identical to AIC",
              severity: "HIGH",
              excerpt: rowLine.trim().slice(0, 180),
              reported: `${rowLabel}: AIC = ${aicParsed.rawNum}, BIC = ${bicParsed.rawNum}, Adjusted BIC = ${sabicParsed.rawNum}`,
              computed: "SABIC = -2lnL + k·ln((N+2)/24) cannot equal AIC when BIC - AIC ≥ 20 for any integer N",
              explanation: `For ${rowLabel}, Reported Adjusted BIC (${sabicParsed.rawNum}) is identical to AIC (${aicParsed.rawNum}) even though BIC exceeds AIC by ${(bic - aic).toFixed(2)}. Because ln((N+2)/24) never equals 2 for any integer N (nearest is N = 175 with |ln(177/24) - 2| = 0.00193, yielding |SABIC - AIC| ≥ 0.012 whenever BIC - AIC ≥ 20), exact equality indicates a copy-paste error from the AIC column.`,
              assumption:
                "Assumes Adjusted BIC denotes Sclove's sample-size-adjusted BIC (-2lnL + k·ln((N+2)/24)) reported on the same model and likelihood as AIC and BIC.",
            });
          } else if (bic - aic >= 5 && sabic >= bic - 0.05) {
            const key = `sabic-ge-bic:${rowLabel}:${aic}:${bic}:${sabic}`;
            if (seen.has(key)) continue;
            seen.add(key);
            findings.push({
              id: `sem-sabic-bic-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Reported Adjusted BIC (SABIC) is not smaller than BIC",
              severity: "HIGH",
              excerpt: rowLine.trim().slice(0, 180),
              reported: `${rowLabel}: AIC = ${aicParsed.rawNum}, BIC = ${bicParsed.rawNum}, Adjusted BIC = ${sabicParsed.rawNum}`,
              computed: "SABIC < BIC strictly for every sample size N ≥ 1 and k ≥ 1",
              explanation: `For ${rowLabel}, Reported Adjusted BIC (${sabicParsed.rawNum}) is ≥ BIC (${bicParsed.rawNum}). Because (N+2)/24 < N for all N ≥ 1, sample-size-adjusted BIC must be strictly smaller than BIC.`,
              assumption:
                "Assumes Adjusted BIC denotes Sclove's sample-size-adjusted BIC (-2lnL + k·ln((N+2)/24)) paired with Schwarz BIC on the same model.",
            });
          }
        }
      }

      if (aicIdx >= 0 && bicIdx >= 0 && aicIdx !== bicIdx) {
        const parseIcCell = (cell: string) =>
          parseNumericCell(cell.replace(/\s*(?:\+\/-|±)\s*(?:\d+(?:\.\d+)?)?\s*$/, "").trim());
        const candidateRows: Array<{
          rowLine: string;
          cells: string[];
        }> = [];
        let maxCols = 0;
        let nonNumericFirstCount = 0;
        for (let r = i + 1; r < Math.min(lines.length, i + 55); r++) {
          const rowLine = lines[r] ?? "";
          const trimmed = rowLine.trim();
          if (!trimmed) break;
          if (/^Table\s+\d+/i.test(trimmed) || /^Note\s*[.:]/i.test(trimmed)) break;
          if (!rowLine.includes(delim)) {
            if (trimmed.length <= 40 && !/[.?!]\s+[A-Z]/.test(trimmed)) continue;
            break;
          }
          if (/^\s*\|?\s*[-:]+\s*\|/.test(rowLine)) continue;
          const rowCells = rowLine
            .split(delim)
            .map((c) => c.trim())
            .filter(
              (c, idx, arr) => !(delim === "|" && (idx === 0 || idx === arr.length - 1) && c === ""),
            );
          if (rowCells.some((c) => parseIcCell(c) !== null)) {
            maxCols = Math.max(maxCols, rowCells.length);
            if (parseIcCell(rowCells[0] ?? "") === null) nonNumericFirstCount++;
            candidateRows.push({ rowLine, cells: rowCells });
          }
        }
        const shift =
          aicIdx === 0 &&
          maxCols === headerCells.length + 1 &&
          nonNumericFirstCount >= Math.ceil(candidateRows.length * 0.5)
            ? 1
            : 0;
        const expectedCols = headerCells.length + shift;
        if (maxCols === expectedCols && candidateRows.length >= 3) {
          const parsedRows: Array<{
            rowLine: string;
            rowLabel: string;
            aic: number;
            bic: number;
            aicRaw: string;
            bicRaw: string;
          }> = [];
          let validBicGtAic = 0;
          for (const { rowLine, cells } of candidateRows) {
            if (cells.length !== expectedCols) continue;
            const aicP = parseIcCell(cells[aicIdx + shift] ?? "");
            const bicP = parseIcCell(cells[bicIdx + shift] ?? "");
            if (!aicP || !bicP) continue;
            if (!Number.isFinite(aicP.value) || !Number.isFinite(bicP.value)) continue;
            if (bicP.value - aicP.value >= 10) validBicGtAic++;
            parsedRows.push({
              rowLine,
              rowLabel: (cells[0] || "Row").slice(0, 60),
              aic: aicP.value,
              bic: bicP.value,
              aicRaw: aicP.rawNum,
              bicRaw: bicP.rawNum,
            });
          }
          if (validBicGtAic >= 2) {
            for (const row of parsedRows) {
              if (
                Math.abs(row.aic) >= 50 &&
                (row.aicRaw.includes(".") || Math.abs(row.aic) >= 1000) &&
                Math.abs(row.bic - row.aic) <= 0.005
              ) {
                const key = `bic-eq-aic:${row.rowLabel}:${row.aic}:${row.bic}`;
                if (seen.has(key)) continue;
                seen.add(key);
                findings.push({
                  id: `sem-bic-aic-${findings.length + 1}`,
                  detector: "sem_fit_algebra",
                  label: "Reported BIC is identical to AIC",
                  severity: "HIGH",
                  excerpt: row.rowLine.trim().slice(0, 180),
                  reported: `${row.rowLabel}: AIC = ${row.aicRaw}, BIC = ${row.bicRaw}`,
                  computed: "BIC - AIC = k·(ln N - 2) > 0 strictly for every sample size N ≥ 8 and k ≥ 1",
                  explanation: `For ${row.rowLabel}, reported BIC (${row.bicRaw}) is identical to AIC (${row.aicRaw}) even though ${validBicGtAic} sibling models in the same table have BIC exceeding AIC by ≥ 10. Because ln(N) > 2 for all N ≥ 8 (exact equality would imply N = e² ≈ 7.39), identical AIC and BIC values indicate a copy-paste error.`,
                  assumption:
                    "Assumes AIC (-2lnL + 2k) and Schwarz BIC (-2lnL + k·ln N) are computed on the same model and sample (N ≥ 8).",
                });
              }
            }
          }
        }
      }
    }
  }

  return findings;
}

function scanCrossVariableSetIcComparability(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!SEM_CONTEXT_CUE.test(text)) return findings;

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
  if (/^[<>≤≥]/.test(trimmed)) return null;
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
    const after = text.slice(idx, Math.min(text.length, idx + 360));
    const dfMatch = after.match(
      /(?:^|[\s(,;\t])(?:df|d\.f\.|degrees\s+of\s+freedom)\s*[:=\t]\s*(\d{1,5})(?!\d)/i,
    );
    if (!dfMatch?.[1]) continue;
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
  | "n"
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

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function classifySemFitHeader(raw: string): SemFitColKind | null {
  const cleanedLatex = /\\documentclass/i.test(raw)
    ? raw.replace(/\\documentclass[\s\S]*?\\end\{document\}/gi, " ")
    : raw;
  const h = cleanedLatex.replace(/\s+/g, " ").trim();
  if (!h) return null;
  if (/^(?:n|sample\s*size)$/i.test(h)) return "n";
  if (
    /^(?:χ\s*2|χ²|x\s*2|chi\s*-?\s*sq(?:uare)?|cmin)\s*\/\s*df$/i.test(h) ||
    (/^\/\s*df$/i.test(h) && /(?:\\chi|χ|x)\s*\^?\s*\{?\s*2/i.test(raw))
  ) {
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

const TLI_GT_CFI_TABLE_EXEMPT_CUE =
  /\b(?:measurement\s+invariance|scalar\s+invariance|strict\s+invariance|strong\s+invariance|residual\s+invariance|configural\s+invariance|threshold\s+invariance|latent\s+mean|growth\s+curve|lgcm|lgm|multi[- ]?group|multigroup|mgcfa|mirt|graded\s+response|partial\s+credit|rating\s+scale\s+model|averaged\s+from|multiple\s+imputation|imput(?:ed|ation)\s+dataset|pooled\s+fit)\b/i;

const TLI_GT_CFI_ROW_EXEMPT_CUE =
  /\b(?:configural|metric|scalar|strong|strict|residual|error|threshold|invariance|pcm|gpcm|rsm|grm|1\s*pl|2\s*pl|3\s*pl|rasch)\b/i;

const SUBHEADER_ROW_BREAK_RE =
  /^(?:aic|bic|sabic|loglik|ll|npar|model|grouping|χ\s*2|χ²|df|cfi|tli|rmsea|srmr|Δcfi|Δrmsea)$/i;

const IRT_ITEM_TABLE_HDR_RE =
  /\b(?:s[- ]?x\s*2|s[- ]?x²|dif\b|adj_pvals?)\b/i;

function scanSemFitTables(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);

  const { singleGlobalN } = extractGlobalSampleSizes(text);
  const docHasRobustEst = DOC_ROBUST_ESTIMATOR_RE.test(text);
  const docHasIrtMirt = /\b(?:mirt|graded\s+response\s+model|partial\s+credit\s+model|rating\s+scale\s+model)\b/i.test(text);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;

    const rawHeaderCells = line.split("\t").map((c) => c.trim());
    const vCells = stripTrailingEmpty(rawHeaderCells);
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

    const headerCells = vCells;
    const hdrJoined = headerCells.join(" ");
    if (
      IRT_ITEM_TABLE_HDR_RE.test(hdrJoined) ||
      (/^(?:item(?:\s+no\.?)?|items?)$/i.test(headerCells[0] ?? "") &&
        headerCells.some((h) => /^[bd]\s*1$/i.test(h)) &&
        headerCells.some((h) => /^[bd]\s*2$/i.test(h)))
    ) {
      continue;
    }

    const colMap = new Map<SemFitColKind, number>();
    for (let c = 0; c < headerCells.length; c++) {
      const kind = classifySemFitHeader(headerCells[c] ?? "");
      if (kind && !colMap.has(kind)) {
        colMap.set(kind, c);
      }
    }
    const semMetricCount = [...colMap.keys()].filter((k) => k !== "n").length;
    if (semMetricCount < 2) continue;

    const ctxStart = Math.max(0, i - 15);
    const ctxEnd = Math.min(lines.length, i + 15);
    const tableCtx = lines.slice(ctxStart, ctxEnd).join("\n");
    const captionCtx = lines.slice(Math.max(0, i - 5), i + 1).join(" ");
    if (
      /\b(?:means?\s+and\s+standard\s+deviations?\s+(?:of|for)\s+(?:fit|model[- ]?fit)|mean\s+model[- ]?fit\s+results?|average\s+fit\s+(?:indices|estimates)|simulated\s+data|monte\s+carlo\s+(?:simulation|study|replications?))\b/i.test(
        captionCtx,
      )
    ) {
      continue;
    }
    const isRobustTable =
      ROBUST_OR_MULTIGROUP_CUE.test(tableCtx) ||
      (docHasRobustEst && !EXPLICIT_UNSCALED_ML_RE.test(tableCtx));
    const isTliExemptTable = TLI_GT_CFI_TABLE_EXEMPT_CUE.test(tableCtx);
    const isIrtTable =
      /\b(?:mirt|pcm|gpcm|rsm|grm|1\s*pl|2\s*pl|3\s*pl|graded\s+response|partial\s+credit|irt)\b/i.test(tableCtx) ||
      (docHasIrtMirt && /\b(?:2\s*pl|3\s*pl|pcm|gpcm|grm|rsm|m2)\b/i.test(tableCtx));

    let localN = singleGlobalN;
    const localNs = [
      ...tableCtx.matchAll(/\b(?:N|[Nn]\s*[12ab])\s*=\s*(\d{1,3}(?:,\d{3})+|\d{2,6})(?!\d|,\d{3})\b/g),
    ]
      .filter((nm) => {
        const after = tableCtx.slice((nm.index ?? 0) + nm[0].length, (nm.index ?? 0) + nm[0].length + 28);
        return !/^\s*(?:firms?|companies|organizations?|teams?|schools?|classes|clusters?|groups?|hospitals?|clinics?|countries|dyads?)\b/i.test(after);
      })
      .map((nm) => Number((nm[1] ?? "").replace(/,/g, "")))
      .filter((v) => Number.isFinite(v) && v >= 20 && v <= 500000);
    if (localNs.length === 1) {
      localN = localNs[0];
    } else if (localNs.length > 1) {
      const capNs = [
        ...captionCtx.matchAll(/\b(?:N|[Nn]\s*[12ab]?)\s*=\s*(\d{1,3}(?:,\d{3})+|\d{2,6})(?!\d|,\d{3})\b/g),
      ]
        .map((nm) => Number((nm[1] ?? "").replace(/,/g, "")))
        .filter((v) => Number.isFinite(v) && v >= 20 && v <= 500000);
      if (capNs.length === 1) {
        localN = capNs[0];
      }
    }

    let d0Intervals: Array<{ label: string; lo: number; hi: number; cfi: string; chi2: string; df: string }> = [];
    let baseRmseaIntervals: Array<{ label: string; lo: number; hi: number; rmsea: string; tli: string }> = [];
    let ladderRows: Array<{ label: string; k: number; chi2: number; df: number; rowLine: string }> = [];

    const flushTableSections = () => {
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

      if (ladderRows.length >= 2) {
        const sorted = ladderRows.toSorted((a, b) => a.df - b.df);
        for (let k = 0; k + 1 < sorted.length; k++) {
          const lessConstrained = sorted[k];
          const moreConstrained = sorted[k + 1];
          if (!lessConstrained || !moreConstrained) continue;
          if (
            moreConstrained.k < lessConstrained.k &&
            moreConstrained.df > lessConstrained.df &&
            moreConstrained.chi2 < lessConstrained.chi2 - 1.0
          ) {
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

      d0Intervals = [];
      baseRmseaIntervals = [];
      ladderRows = [];
    };

    for (let r = i + 1; r < Math.min(lines.length, i + 25); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const rawCells = rowLine.split("\t").map((c) => c.trim());
      const nonEmptyCells = rawCells.filter(Boolean);
      const numericCells = nonEmptyCells.filter((c) => parseNumericCell(c) !== null).length;
      if (
        nonEmptyCells.length >= 2 &&
        numericCells === 0 &&
        nonEmptyCells.filter((c) => classifySemFitHeader(c) !== null || SUBHEADER_ROW_BREAK_RE.test(c)).length >= 2
      ) {
        break;
      }
      if (nonEmptyCells.length === 1 && parseNumericCell(nonEmptyCells[0] ?? "") === null) {
        if (!/\b(?:blended|merged|combined|baseline\s+model)\b/i.test(nonEmptyCells[0] ?? "")) {
          flushTableSections();
        }
        continue;
      }
      const cells = rawCells.length === rawHeaderCells.length ? rawCells : stripTrailingEmpty(rawCells);
      if (CUTOFF_ROW_CUE.test(rowLine)) continue;

      if (/\[\s*\d+(?:\s*[-–,]\s*\d+)*\s*\]\s*$/.test(cells[0] ?? "")) continue;

      const firstHeaderKind = classifySemFitHeader(headerCells[0] ?? "");
      const secondHeaderKind = classifySemFitHeader(headerCells[1] ?? "");
      let offset: number | null = null;
      if (rawCells.length === rawHeaderCells.length || cells.length === headerCells.length) {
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

      const rowN = getVal("n");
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

      const rowLabel = offset === 0 ? (cells[0] ?? "") : "";
      if (
        /^(?:diff(?:erence)?|change|delta|model\s+comparison|sd|s\.?d\.?)\b|^[Δ∆](?:\s|\(|$)|\b(?:vs\.?|versus|against)\b|^[A-Za-z]{1,6}\s*[—–]\s*[A-Za-z]{1,6}$/i.test(
          rowLabel.trim(),
        ) ||
        cells.slice(0, 3).some((c) => /^(?:sd|s\.?d\.?)$/i.test(c.trim()))
      ) {
        continue;
      }
      const isSubgroupRow =
        SUBGROUP_ROW_CUE.test(rowLabel) || SUBGROUP_ROW_CUE.test(headerCells[0] ?? "");
      const isTliExemptRow = isTliExemptTable || TLI_GT_CFI_ROW_EXEMPT_CUE.test(rowLabel);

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
      if (
        !isRobustTable &&
        chi2 &&
        df &&
        rmsea &&
        df.value > 0 &&
        chi2.value <= df.value - 0.5 &&
        rmsea.value > 0.006
      ) {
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
      if (
        !isTliExemptRow &&
        tli &&
        cfi &&
        cfi.value > 0 &&
        cfi.value < 0.992 &&
        tli.value - cfi.value > Math.max(0.005, halfUlp(tli.rawNum) + halfUlp(cfi.rawNum) + 0.002)
      ) {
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

      if (!isRobustTable && !isSubgroupRow && chi2 && df) {
        const kMatch = rowLabel.match(/\b(\d{1,2})[- ]?factor\b/i);
        const kNum = kMatch?.[1] ? Number(kMatch[1]) : null;
        if (kNum !== null && Number.isInteger(kNum) && kNum >= 1 && kNum <= 15) {
          ladderRows.push({
            label: rowLabel,
            k: kNum,
            chi2: chi2.value,
            df: df.value,
            rowLine,
          });
        }
      }

      if (
        !isRobustTable &&
        !isIrtTable &&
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

      const effectiveN =
        rowN && Number.isInteger(rowN.value) && rowN.value >= 20 && rowN.value <= 500000
          ? rowN.value
          : localN;
      if (
        !isRobustTable &&
        chi2 &&
        df &&
        rmsea &&
        effectiveN !== undefined &&
        df.value > 0 &&
        chi2.value >= 0 &&
        !SUBGROUP_ROW_CUE.test(rowLabel) &&
        !SUBGROUP_ROW_CUE.test(headerCells[0] ?? "")
      ) {
        const calc1 = computeRmsea(chi2.value, df.value, effectiveN, true);
        const calc2 = computeRmsea(chi2.value, df.value, effectiveN, false);
        const minDiff = Math.min(
          Math.abs(rmsea.value - calc1),
          Math.abs(rmsea.value - calc2),
        );
        const tol = Math.max(0.02, halfUlp(rmsea.rawNum) + 0.003);
        if (Number.isFinite(minDiff) && minDiff > tol) {
          const key = `tbl-rmsea:${chi2.rawNum}:${df.rawNum}:${effectiveN}:${rmsea.rawNum}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-tbl-rmsea-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Tabular RMSEA inconsistent with χ², df, and N",
              severity: minDiff > 0.04 ? "CRITICAL" : "HIGH",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `RMSEA = ${rmsea.rawNum} (χ² = ${chi2.rawNum}, df = ${df.rawNum}, N = ${effectiveN})`,
              computed: `RMSEA = ${calc1.toFixed(4)} (N-1) / ${calc2.toFixed(4)} (N)`,
              explanation: `From the table's χ² (${chi2.rawNum}), df (${df.rawNum}), and study sample size N = ${effectiveN}, unscaled ML RMSEA is ${calc1.toFixed(4)}, differing from reported ${rmsea.rawNum} by ${minDiff.toFixed(4)}.`,
              assumption:
                "Assumes single-group unscaled ML estimation using the study's full sample size N.",
            });
          }
        }
      }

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

    flushTableSections();
  }

  return findings;
}

function scanFornellLarckerMsvAsv(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);

  const constructMsv = new Map<string, { raw: string; val: number; name: string }>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    const msvCol = hdr.findIndex((h) => /^msv$/i.test(h));
    const asvCol = hdr.findIndex((h) => /^asv$/i.test(h));
    if (msvCol === -1) continue;

    for (let r = i + 1; r < Math.min(lines.length, i + 30); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = stripTrailingEmpty(rowLine.split("\t").map((c) => c.trim()));
      if (cells.length !== hdr.length) continue;
      const name = (cells[0] ?? "").trim();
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

  if (constructMsv.size >= 2) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (!line.includes("\t")) continue;
      const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
      if (hdr.length < 4) continue;
      const colKeys = hdr.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
      const matchedCols = colKeys.filter((k) => constructMsv.has(k)).length;
      if (matchedCols < 3) continue;

      for (let r = i + 1; r < Math.min(lines.length, i + 25); r++) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.includes("\t")) break;
        const cells = stripTrailingEmpty(rowLine.split("\t").map((c) => c.trim()));
        const rowKey = (cells[0] ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
        const rowMsv = constructMsv.get(rowKey);
        if (!rowMsv) continue;

        for (let c = 1; c < Math.min(cells.length, colKeys.length); c++) {
          const colKey = colKeys[c] ?? "";
          if (!colKey || colKey === rowKey) continue;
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
  if (/\b(?:DIFFTEST|Satorra[- ]?Bentler|Yuan[- ]?Bentler|lavTestLRT|scaled\s+(?:chi[- ]?square|χ²|difference)|corrected\s+chi[- ]?square|robust\s+(?:chi[- ]?square|lrt|difference)|wald\s*Δ?\s*χ|lavaan)\b/i.test(text)) {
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

export interface SatorraBentlerDiffResult {
  dfDiff: number;
  cd: number;
  tSb: number;
  tNaiveDivCd: number;
  normalDiff: number;
  expectedDeltaAic: number;
}

export function computeSatorraBentlerDiff(
  t0: number,
  df0: number,
  c0: number,
  t1: number,
  df1: number,
  c1: number,
): SatorraBentlerDiffResult | null {
  if (
    !Number.isFinite(t0) ||
    !Number.isFinite(df0) ||
    !Number.isFinite(c0) ||
    !Number.isFinite(t1) ||
    !Number.isFinite(df1) ||
    !Number.isFinite(c1) ||
    df0 <= df1 ||
    c0 <= 0 ||
    c1 <= 0
  ) {
    return null;
  }
  const dfDiff = df0 - df1;
  const cd = (df0 * c0 - df1 * c1) / dfDiff;
  if (!Number.isFinite(cd) || Math.abs(cd) < 1e-12) return null;
  const normalDiff = t0 * c0 - t1 * c1;
  return {
    dfDiff,
    cd,
    tSb: normalDiff / cd,
    tNaiveDivCd: (t0 - t1) / cd,
    normalDiff,
    expectedDeltaAic: normalDiff - 2 * dfDiff,
  };
}

interface SbModelRecord {
  idx: number;
  label: string;
  chi2: number;
  chi2Raw: string;
  df: number;
  c: number;
  cRaw: string;
  cReported?: number | undefined;
  cReportedRaw?: string | undefined;
  unscaledChi2?: number | undefined;
  unscaledChi2Raw?: string | undefined;
  aic?: number | undefined;
  aicRaw?: string | undefined;
  snippet: string;
}

function sbRoundingBox(m0: SbModelRecord, m1: SbModelRecord): {
  cdLo: number;
  cdHi: number;
  numLo: number;
  numHi: number;
  tsbLo: number;
  tsbHi: number;
  tNaiveLo: number;
  tNaiveHi: number;
  daicLo: number;
  daicHi: number;
} | null {
  const dfDiff = m0.df - m1.df;
  if (dfDiff <= 0) return null;
  const ht0 = halfUlp(m0.chi2Raw);
  const ht1 = halfUlp(m1.chi2Raw);
  const hc0 = halfUlp(m0.cRaw);
  const hc1 = halfUlp(m1.cRaw);

  let cdLo = Infinity;
  let cdHi = -Infinity;
  let numLo = Infinity;
  let numHi = -Infinity;
  let tsbLo = Infinity;
  let tsbHi = -Infinity;
  let tNaiveLo = Infinity;
  let tNaiveHi = -Infinity;
  let daicLo = Infinity;
  let daicHi = -Infinity;

  for (const s0 of [-1, 1]) {
    const t0 = m0.chi2 + s0 * ht0;
    for (const sc0 of [-1, 1]) {
      const c0 = m0.c + sc0 * hc0;
      for (const s1 of [-1, 1]) {
        const t1 = m1.chi2 + s1 * ht1;
        for (const sc1 of [-1, 1]) {
          const c1 = m1.c + sc1 * hc1;
          const cd = (m0.df * c0 - m1.df * c1) / dfDiff;
          if (cd < cdLo) cdLo = cd;
          if (cd > cdHi) cdHi = cd;
          const num = t0 * c0 - t1 * c1;
          if (num < numLo) numLo = num;
          if (num > numHi) numHi = num;
          const daic = num - 2 * dfDiff;
          if (daic < daicLo) daicLo = daic;
          if (daic > daicHi) daicHi = daic;
          if (cd > 1e-6) {
            const tsb = num / cd;
            const tNaive = (t0 - t1) / cd;
            if (tsb < tsbLo) tsbLo = tsb;
            if (tsb > tsbHi) tsbHi = tsb;
            if (tNaive < tNaiveLo) tNaiveLo = tNaive;
            if (tNaive > tNaiveHi) tNaiveHi = tNaive;
          }
        }
      }
    }
  }
  if (!Number.isFinite(tsbLo) || !Number.isFinite(tsbHi)) return null;
  return { cdLo, cdHi, numLo, numHi, tsbLo, tsbHi, tNaiveLo, tNaiveHi, daicLo, daicHi };
}

function alignTransposedNumericCells(
  cells: string[],
  modelCount: number,
): Array<{ value: number; rawNum: string } | null> {
  const vals = cells.slice(1).map((c) => parseNumericCell(c));
  if (vals.length === modelCount) return vals;
  if (vals.length > 0 && vals.length < modelCount) {
    const pad = modelCount - vals.length;
    return [...Array<{ value: number; rawNum: string } | null>(pad).fill(null), ...vals];
  }
  return [];
}

function scanTransposedSatorraBentlerTables(
  lines: string[],
  findings: AdvancedFinding[],
  seen: Set<string>,
): void {
  const SCALED_CHI_ROW_RE =
    /^(?:(?:s[- ]?b|sb|mlr|mlm|wlsm|scaled)\s+)?(?:χ\s*2|χ²|chi[- ]?sq(?:uare)?|chi2)[*∗†‡a-z0-9]*$/i;
  const UNSCALED_CHI_ROW_RE =
    /^(?:unscaled|ml|normal[- ]?theory)\s+(?:χ\s*2|χ²|chi[- ]?sq(?:uare)?|chi2)[*∗†‡]*$/i;
  const SCF_ROW_RE =
    /^(?:scaling\s+(?:correction\s+)?factor|correction\s+factor|scale\s+factor|scf|c)[*∗†‡]*$/i;
  const DF_ROW_RE = /^(?:df|d\.f\.|degrees?\s+of\s+freedom)[*∗†‡]*$/i;
  const SCALED_DCHI_ROW_RE =
    /^(?:(?:s[- ]?b|sb|mlr|mlm|wlsm|scaled)\s+)?(?:[Δ∆]\s*(?:χ\s*2|χ²|chi[- ]?sq(?:uare)?|chi2)|trd|chi[- ]?sq\s*diff)[*∗†‡]*$/i;
  const UNSCALED_DCHI_ROW_RE =
    /^(?:unscaled|ml|normal[- ]?theory)\s+[Δ∆]\s*(?:χ\s*2|χ²|chi[- ]?sq(?:uare)?|chi2)[*∗†‡]*$/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const firstCells = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (firstCells.length < 3) continue;
    if (!SCALED_CHI_ROW_RE.test(firstCells[0] ?? "")) continue;
    const scaledVals = firstCells.slice(1).map((c) => parseNumericCell(c));
    if (scaledVals.length < 2 || scaledVals.some((v) => !v || v.value <= 0)) continue;
    const modelCount = scaledVals.length;

    let modelLabels = Array.from({ length: modelCount }, (_, k) => `Model ${k + 1}`);
    if (i > 0 && (lines[i - 1] ?? "").includes("\t")) {
      const hdrCells = stripTrailingEmpty((lines[i - 1] ?? "").split("\t").map((c) => c.trim()));
      if (hdrCells.length === modelCount + 1) {
        modelLabels = hdrCells.slice(1).map((h, k) => h || `Model ${k + 1}`);
      } else if (hdrCells.length === modelCount) {
        modelLabels = hdrCells.map((h, k) => h || `Model ${k + 1}`);
      }
    }

    let unscaledVals: Array<{ value: number; rawNum: string } | null> | null = null;
    let cRepVals: Array<{ value: number; rawNum: string } | null> | null = null;
    let dfVals: number[] | null = null;
    let scaledDChiVals: Array<{ value: number; rawNum: string } | null> | null = null;
    let unscaledDChiVals: Array<{ value: number; rawNum: string } | null> | null = null;
    let endRow = i;

    for (let r = i + 1; r < Math.min(lines.length, i + 16); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) {
        if (/^(?:note\b|[*∗†‡])/i.test(rl.trim())) break;
        if (rl.trim() === "") break;
        continue;
      }
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const rowLabel = cells[0] ?? "";
      if (!rowLabel) continue;
      endRow = r;
      if (UNSCALED_CHI_ROW_RE.test(rowLabel)) {
        const parsed = cells.slice(1).map((c) => parseNumericCell(c));
        if (parsed.length === modelCount && parsed.every((v) => v && v.value > 0)) {
          unscaledVals = parsed;
        }
      } else if (SCF_ROW_RE.test(rowLabel)) {
        const parsed = cells.slice(1).map((c) => parseNumericCell(c));
        if (parsed.length === modelCount && parsed.every((v) => v && v.value > 0.05 && v.value <= 20)) {
          cRepVals = parsed;
        }
      } else if (DF_ROW_RE.test(rowLabel)) {
        const parsed = cells.slice(1).map((c) => parseNumericCell(c));
        if (
          parsed.length === modelCount &&
          parsed.every((v) => v && Number.isInteger(v.value) && v.value > 0)
        ) {
          dfVals = parsed.map((v) => (v ? Math.round(v.value) : 0));
        }
      } else if (SCALED_DCHI_ROW_RE.test(rowLabel)) {
        const aligned = alignTransposedNumericCells(cells, modelCount);
        if (aligned.length === modelCount && aligned.some((v) => v !== null)) {
          scaledDChiVals = aligned;
        }
      } else if (UNSCALED_DCHI_ROW_RE.test(rowLabel)) {
        const aligned = alignTransposedNumericCells(cells, modelCount);
        if (aligned.length === modelCount && aligned.some((v) => v !== null)) {
          unscaledDChiVals = aligned;
        }
      }
    }

    if (!scaledDChiVals || (!unscaledVals && !cRepVals)) continue;

    if (!dfVals) {
      const noteBlock = lines
        .slice(endRow + 1, Math.min(lines.length, endRow + 13))
        .join(" ")
        .replace(/\s+/g, " ");
      const dfMatches = [...noteBlock.matchAll(/(?<![Δ∆]\s*)\bdf\s*=\s*(\d+)\b/gi)]
        .map((m) => Number(m[1]))
        .filter((d) => Number.isInteger(d) && d > 0 && d < 10000);
      if (dfMatches.length === modelCount) {
        dfVals = dfMatches;
      }
    }
    if (!dfVals || dfVals.length !== modelCount) continue;

    const models: Array<
      SbModelRecord & {
        dChi: { value: number; rawNum: string } | null;
        unscaledDChi: { value: number; rawNum: string } | null;
      }
    > = [];
    for (let col = 0; col < modelCount; col++) {
      const sCell = scaledVals[col];
      const df = dfVals[col];
      if (!sCell || !df) continue;
      const uCell = unscaledVals?.[col] ?? null;
      const cRepCell = cRepVals?.[col] ?? null;
      const derivedC = uCell && uCell.value > 0 ? uCell.value / sCell.value : null;
      const effC = derivedC !== null ? derivedC : cRepCell?.value ?? null;
      const effCRaw = derivedC !== null ? derivedC.toFixed(4) : cRepCell?.rawNum ?? "";
      if (effC === null || !Number.isFinite(effC) || effC <= 0.05 || effC > 20) continue;
      models.push({
        idx: i,
        label: modelLabels[col] ?? `Model ${col + 1}`,
        chi2: sCell.value,
        chi2Raw: sCell.rawNum,
        df,
        c: effC,
        cRaw: effCRaw,
        cReported: cRepCell?.value,
        cReportedRaw: cRepCell?.rawNum,
        unscaledChi2: uCell?.value,
        unscaledChi2Raw: uCell?.rawNum,
        dChi: scaledDChiVals[col] ?? null,
        unscaledDChi: unscaledDChiVals?.[col] ?? null,
        snippet: `${modelLabels[col] ?? `Model ${col + 1}`}: Scaled χ²(${df}) = ${sCell.rawNum}${uCell ? `, Unscaled χ² = ${uCell.rawNum}` : ""}${cRepCell ? `, Correction Factor = ${cRepCell.rawNum}` : ""}, Scaled Δχ² = ${scaledDChiVals[col]?.rawNum ?? "—"}`,
      });
    }
    if (models.length < 2) continue;

    for (let col = 1; col < models.length; col++) {
      const cur = models[col];
      if (!cur || !cur.dChi) continue;
      const curDChi = cur.dChi;
      const repDiff = curDChi.value;
      const candidates: Array<{
        m0: SbModelRecord;
        m1: SbModelRecord;
        res: SatorraBentlerDiffResult;
        box: NonNullable<ReturnType<typeof sbRoundingBox>>;
        matchesUnscaledDiff: boolean;
      }> = [];
      for (let p = 0; p < col; p++) {
        const prev = models[p];
        if (!prev || prev.df === cur.df) continue;
        const m0 = prev.df > cur.df ? prev : cur;
        const m1 = prev.df > cur.df ? cur : prev;
        const res = computeSatorraBentlerDiff(m0.chi2, m0.df, m0.c, m1.chi2, m1.df, m1.c);
        const box = sbRoundingBox(m0, m1);
        if (!res || !box || box.cdLo <= 0.05) continue;
        const matchesUnscaledDiff =
          cur.unscaledDChi !== null &&
          m0.unscaledChi2 !== undefined &&
          m1.unscaledChi2 !== undefined &&
          Math.abs(m0.unscaledChi2 - m1.unscaledChi2 - cur.unscaledDChi.value) <= 0.15;
        candidates.push({ m0, m1, res, box, matchesUnscaledDiff });
      }
      if (candidates.length === 0) continue;
      const locked = candidates.some((c) => c.matchesUnscaledDiff)
        ? candidates.filter((c) => c.matchesUnscaledDiff)
        : candidates;
      const anyConsistent = locked.some((c) => {
        const slack = Math.max(0.4, halfUlp(curDChi.rawNum) + 0.025 * Math.abs(c.res.tSb));
        return repDiff >= c.box.tsbLo - slack && repDiff <= c.box.tsbHi + slack;
      });
      if (anyConsistent) continue;

      const ref = locked[0];
      if (!ref) continue;
      const key = `sb-val-transposed:${cur.label}:${curDChi.rawNum}`;
      if (seen.has(key)) continue;
      seen.add(key);

      let errNote = "";
      if (
        ref.m0.cReported !== undefined &&
        ref.m1.cReported !== undefined &&
        (Math.abs(ref.m0.cReported - ref.m0.c) > 0.05 || Math.abs(ref.m1.cReported - ref.m1.c) > 0.05)
      ) {
        const h0Sub = computeSatorraBentlerDiff(
          ref.m0.chi2,
          ref.m0.df,
          ref.m0.cReported,
          ref.m1.chi2,
          ref.m1.df,
          ref.m1.cReported,
        );
        if (h0Sub && Math.abs(repDiff - h0Sub.tSb) <= Math.max(0.05, 0.01 * Math.abs(h0Sub.tSb))) {
          errNote = ` Printed ${curDChi.rawNum} matches substituting the reported H0/log-likelihood correction factor (c₀ = ${ref.m0.cReportedRaw}, c₁ = ${ref.m1.cReportedRaw}) into the chi-square difference formula (${h0Sub.tSb.toFixed(3)}) instead of the chi-square scaling factor U/S (${ref.m0.c.toFixed(4)}, ${ref.m1.c.toFixed(4)}).`;
        }
      } else if (repDiff >= ref.box.tNaiveLo - 0.15 && repDiff <= ref.box.tNaiveHi + 0.15) {
        errNote = ` Printed ${curDChi.rawNum} matches the undocumented quotient (T₀ − T₁)/cd = ${ref.res.tNaiveDivCd.toFixed(3)}, which omits the scaling factors from the numerator.`;
      }

      findings.push({
        id: `sem-sb-val-${findings.length + 1}`,
        detector: "sem_fit_algebra",
        label: `Satorra-Bentler scaled Δχ² contradicts documented formula (${cur.label})`,
        severity: "HIGH",
        excerpt: cur.snippet,
        reported: `Δχ²(${ref.res.dfDiff}) = ${curDChi.rawNum}`,
        computed: `T_SB = (T₀c₀ − T₁c₁)/cd = ${ref.res.tSb.toFixed(3)} (interval [${ref.box.tsbLo.toFixed(2)}, ${ref.box.tsbHi.toFixed(2)}], cd = ${ref.res.cd.toFixed(3)})`,
        explanation: `Under Satorra & Bentler (2001), comparing ${ref.m0.label} (df = ${ref.m0.df}) vs ${ref.m1.label} (df = ${ref.m1.df}) gives T_SB = ${ref.res.tSb.toFixed(3)} (rounding interval [${ref.box.tsbLo.toFixed(2)}, ${ref.box.tsbHi.toFixed(2)}]), contradicting printed ${curDChi.rawNum}.${errNote}`,
        assumption:
          "Assumes nested MLR/MLM/WLSM models compared via Satorra-Bentler (2001) scaled chi-square difference using chi-square scaling factors c = U/S.",
      });
    }
    i = endRow;
  }
}

function scanSatorraBentlerScaledDiff(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const normText = text.replace(/[\u2009\u00a0\u202f]/g, " ");
  const hasSbCue =
    /\b(?:satorra[-–—\s]*bentler|yuan[-–—\s]*bentler|scaling\s*(?:correction|factor)?|scf\b|trd\b|mlr\b|mlm\b|wlsm\b)/i.test(
      normText,
    );
  if (!hasSbCue) return findings;

  const lines = normText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    const chiCol = hdr.findIndex((h) =>
      /^(?:(?:s[- ]?b|sb|mlr|scaled)\s+)?(?:χ\s*2|χ²|chi[- ]?sq(?:uare)?|chi2)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const unscaledChiCol = hdr.findIndex((h) =>
      /^(?:unscaled|ml|normal[- ]?theory)\s+(?:χ\s*2|χ²|chi[- ]?sq(?:uare)?|chi2)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const dfCol = hdr.findIndex((h) => /^(?:df|d\.f\.)$/i.test(h));
    const cCol = hdr.findIndex((h) =>
      /^(?:c|scf|scaling(?:\s+(?:correction|factor))?|correction\s+factor|scale(?:\s+factor)?)$/i.test(h),
    );
    const dChiCol = hdr.findIndex((h) =>
      /^(?:(?:s[- ]?b|sb|mlr|scaled)\s+)?(?:[Δ∆]\s*(?:χ\s*2|χ²|chi[- ]?sq(?:uare)?|chi2)|trd|chi[- ]?sq\s*diff)$/i.test(h),
    );
    const dDfCol = hdr.findIndex((h) => /^(?:[Δ∆]\s*df|df\s*diff)$/i.test(h));
    const aicCol = hdr.findIndex((h) => /^aic$/i.test(h));
    if (chiCol === -1 || dfCol === -1 || (cCol === -1 && unscaledChiCol === -1)) continue;

    const tblModels: Array<
      SbModelRecord & {
        dChi?: { value: number; rawNum: string } | null;
        dDf?: number | null;
      }
    > = [];
    for (let r = i + 1; r < Math.min(lines.length, i + 25); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      if (cells.length !== hdr.length) continue;
      const chi = parseNumericCell(cells[chiCol] ?? "");
      const df = parseNumericCell(cells[dfCol] ?? "");
      const scCell = cCol >= 0 ? parseNumericCell(cells[cCol] ?? "") : null;
      const uChi = unscaledChiCol >= 0 ? parseNumericCell(cells[unscaledChiCol] ?? "") : null;
      if (!chi || !df || df.value <= 0 || chi.value <= 0) continue;
      const derivedC = uChi && uChi.value > 0 ? uChi.value / chi.value : null;
      const effC = derivedC !== null ? derivedC : scCell?.value ?? null;
      const effCRaw = derivedC !== null ? derivedC.toFixed(4) : scCell?.rawNum ?? "";
      if (effC === null || !Number.isFinite(effC) || effC <= 0.05 || effC > 20) continue;
      const aic = aicCol >= 0 ? parseNumericCell(cells[aicCol] ?? "") : null;
      const dChi = dChiCol >= 0 ? parseNumericCell(cells[dChiCol] ?? "") : null;
      const dDfCell = dDfCol >= 0 ? parseNumericCell(cells[dDfCol] ?? "") : null;
      tblModels.push({
        idx: r,
        label: cells[0] || `Row ${r - i}`,
        chi2: chi.value,
        chi2Raw: chi.rawNum,
        df: Math.round(df.value),
        c: effC,
        cRaw: effCRaw,
        cReported: scCell?.value,
        cReportedRaw: scCell?.rawNum,
        unscaledChi2: uChi?.value,
        unscaledChi2Raw: uChi?.rawNum,
        aic: aic?.value,
        aicRaw: aic?.rawNum,
        dChi,
        dDf: dDfCell && Number.isInteger(dDfCell.value) ? dDfCell.value : null,
        snippet: rl.replace(/\s+/g, " ").trim().slice(0, 180),
      });
    }

    for (let r = 1; r < tblModels.length; r++) {
      const cur = tblModels[r];
      if (!cur) continue;
      if (cur.dChi) {
        const curDChi = cur.dChi;
        const repDiff = curDChi.value;
        const repDf = cur.dDf ?? null;
        const candidates: Array<{ m0: SbModelRecord; m1: SbModelRecord; res: SatorraBentlerDiffResult; box: NonNullable<ReturnType<typeof sbRoundingBox>> }> = [];
        for (let p = 0; p < r; p++) {
          const prev = tblModels[p];
          if (!prev || prev.df === cur.df) continue;
          const m0 = prev.df > cur.df ? prev : cur;
          const m1 = prev.df > cur.df ? cur : prev;
          const res = computeSatorraBentlerDiff(m0.chi2, m0.df, m0.c, m1.chi2, m1.df, m1.c);
          const box = sbRoundingBox(m0, m1);
          if (res && box && box.cdLo > 0.05) {
            candidates.push({ m0, m1, res, box });
          }
        }
        if (candidates.length > 0) {
          const matchingDfCands = repDf !== null ? candidates.filter((c) => c.res.dfDiff === repDf) : candidates;
          const anyConsistent = matchingDfCands.some((c) => {
            const slack = Math.max(0.4, halfUlp(curDChi.rawNum) + 0.025 * Math.abs(c.res.tSb));
            return repDiff >= c.box.tsbLo - slack && repDiff <= c.box.tsbHi + slack;
          });
          if (!anyConsistent) {
            if (repDiff < -0.05 && candidates.every((c) => c.box.numLo > 0 && c.box.cdLo > 0.05)) {
              const best = matchingDfCands[0] ?? candidates[candidates.length - 1];
              if (best) {
                const key = `sb-neg-tbl:${cur.label}:${curDChi.rawNum}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `sem-sb-neg-${findings.length + 1}`,
                    detector: "sem_fit_algebra",
                    label: `Negative Satorra-Bentler scaled Δχ² (${cur.label}) despite positive normal-theory difference`,
                    severity: "CRITICAL",
                    excerpt: cur.snippet,
                    reported: `Δχ²${repDf !== null ? `(${repDf})` : ""} = ${curDChi.rawNum}`,
                    computed: `T_SB = ${best.res.tSb.toFixed(3)} on Δdf = ${best.res.dfDiff} (cd = ${best.res.cd.toFixed(3)})`,
                    explanation: `Because T₀·c₀ > T₁·c₁ and cd = (df₀·c₀ − df₁·c₁)/(df₀ − df₁) = ${best.res.cd.toFixed(3)} > 0, the Satorra-Bentler (2001) scaled chi-square difference must be strictly positive (${best.res.tSb.toFixed(3)}), contradicting printed Δχ² = ${curDChi.rawNum}.`,
                    assumption: "Applies to nested MLR/MLM/WLSM models using Satorra-Bentler (2001) chi-square difference scaling.",
                  });
                }
              }
            } else if (repDf !== null && matchingDfCands.length === 0) {
              const prev = tblModels[r - 1];
              if (prev) {
                const expDf = Math.abs(prev.df - cur.df);
                const key = `sb-df-tbl:${cur.label}:${repDf}:${expDf}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `sem-sb-df-${findings.length + 1}`,
                    detector: "sem_fit_algebra",
                    label: `Satorra-Bentler Δdf contradicts nested model df difference (${cur.label})`,
                    severity: "HIGH",
                    excerpt: cur.snippet,
                    reported: `Δdf = ${repDf}, Δχ² = ${curDChi.rawNum}`,
                    computed: `|df₀ − df₁| = ${expDf} (no prior model in table differs by ${repDf} df)`,
                    explanation: `Reported Δdf = ${repDf} does not equal |df₀ − df₁| for any preceding model in the comparison table (adjacent row gives |${prev.df} − ${cur.df}| = ${expDf}).`,
                    assumption: "Applies when Δdf compares against an earlier nested model in the same fit table.",
                  });
                }
              }
            } else if (matchingDfCands.length >= 1) {
              const best = matchingDfCands[matchingDfCands.length - 1];
              const errMatch = matchingDfCands.find(
                (c) => repDiff >= c.box.tNaiveLo - 0.15 && repDiff <= c.box.tNaiveHi + 0.15,
              );
              const ref = errMatch ?? best;
              if (ref) {
                const key = `sb-val-tbl:${cur.label}:${curDChi.rawNum}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  let errNote = errMatch
                    ? ` Printed ${curDChi.rawNum} matches the undocumented quotient (T₀ − T₁)/cd = ${errMatch.res.tNaiveDivCd.toFixed(3)}, which omits the scaling factors from the numerator.`
                    : "";
                  if (
                    !errNote &&
                    ref.m0.cReported !== undefined &&
                    ref.m1.cReported !== undefined &&
                    (Math.abs(ref.m0.cReported - ref.m0.c) > 0.05 || Math.abs(ref.m1.cReported - ref.m1.c) > 0.05)
                  ) {
                    const h0Sub = computeSatorraBentlerDiff(
                      ref.m0.chi2,
                      ref.m0.df,
                      ref.m0.cReported,
                      ref.m1.chi2,
                      ref.m1.df,
                      ref.m1.cReported,
                    );
                    if (h0Sub && Math.abs(repDiff - h0Sub.tSb) <= Math.max(0.05, 0.01 * Math.abs(h0Sub.tSb))) {
                      errNote = ` Printed ${curDChi.rawNum} matches substituting the reported H0/log-likelihood correction factor (c₀ = ${ref.m0.cReportedRaw}, c₁ = ${ref.m1.cReportedRaw}) into the chi-square difference formula (${h0Sub.tSb.toFixed(3)}) instead of the chi-square scaling factor U/S (${ref.m0.c.toFixed(4)}, ${ref.m1.c.toFixed(4)}).`;
                    }
                  }
                  findings.push({
                    id: `sem-sb-val-${findings.length + 1}`,
                    detector: "sem_fit_algebra",
                    label: `Satorra-Bentler scaled Δχ² contradicts documented formula (${cur.label})`,
                    severity: "HIGH",
                    excerpt: cur.snippet,
                    reported: `Δχ²(${ref.res.dfDiff}) = ${curDChi.rawNum}`,
                    computed: `T_SB = (T₀c₀ − T₁c₁)/cd = ${ref.res.tSb.toFixed(3)} (interval [${ref.box.tsbLo.toFixed(2)}, ${ref.box.tsbHi.toFixed(2)}], cd = ${ref.res.cd.toFixed(3)})`,
                    explanation: `Under Satorra & Bentler (2001), T_SB = (T₀·c₀ − T₁·c₁)/cd = ${ref.res.tSb.toFixed(3)} (rounding interval [${ref.box.tsbLo.toFixed(2)}, ${ref.box.tsbHi.toFixed(2)}]), contradicting printed ${curDChi.rawNum}.${errNote}`,
                    assumption: "Assumes T₀ and T₁ are scaled chi-squares with scaling correction factors c₀ and c₁.",
                  });
                }
              }
            }
          }
        }
      }

      const prev = tblModels[r - 1];
      if (prev && prev.aic !== undefined && cur.aic !== undefined && prev.df !== cur.df) {
        const m0 = prev.df > cur.df ? prev : cur;
        const m1 = prev.df > cur.df ? cur : prev;
        const box = sbRoundingBox(m0, m1);
        const res = computeSatorraBentlerDiff(m0.chi2, m0.df, m0.c, m1.chi2, m1.df, m1.c);
        if (box && res && m0.aic !== undefined && m1.aic !== undefined) {
          const repDeltaAic = m0.aic - m1.aic;
          const aicTol = Math.max(2.0, 0.05 * Math.abs(res.expectedDeltaAic));
          if (repDeltaAic < box.daicLo - aicTol || repDeltaAic > box.daicHi + aicTol) {
            const key = `sb-aic-tbl:${m0.label}:${m1.label}:${repDeltaAic.toFixed(1)}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-sb-aic-${findings.length + 1}`,
                detector: "sem_fit_algebra",
                label: `Reported ΔAIC contradicts normal-theory chi-square gap (T₀c₀ − T₁c₁ − 2Δdf)`,
                severity: "HIGH",
                excerpt: `${m0.label} vs ${m1.label}: AIC ${m0.aicRaw} vs ${m1.aicRaw}`,
                reported: `ΔAIC = ${repDeltaAic.toFixed(3)}`,
                computed: `Expected ΔAIC ≈ (T₀c₀ − T₁c₁) − 2Δdf = ${res.expectedDeltaAic.toFixed(3)} (interval [${box.daicLo.toFixed(2)}, ${box.daicHi.toFixed(2)}])`,
                explanation: `For nested models on identical observed variables and sample size, ΔAIC = Δ(−2lnL) − 2Δdf ≈ (T₀·c₀ − T₁·c₁) − 2Δdf = ${res.expectedDeltaAic.toFixed(3)}, contradicting reported ΔAIC = ${repDeltaAic.toFixed(3)}.`,
                assumption: "Applies to nested models fitted to the exact same observed variables and sample.",
              });
            }
          }
        }
      }
    }
  }

  scanTransposedSatorraBentlerTables(lines, findings, seen);

  const proseModels: SbModelRecord[] = [];
  const modelRe =
    /(?:χ\s*2|χ²|chi[- ]?square|chi2)\s*\(\s*(?:df\s*[:=]\s*)?(\d+)\s*\)\s*=\s*(\d+(?:\.\d+)?)\s*[,;:\s]+(?:[^\n.;]{0,55}?)(?:scaling(?:\s+(?:correction|factor))?|scf|c)\s*[:=]\s*(\d+(?:\.\d+)?)/gi;
  for (const m of normText.matchAll(modelRe)) {
    const df = Number(m[1]);
    const chi2Raw = m[2];
    const cRaw = m[3];
    if (!chi2Raw || !cRaw || !Number.isInteger(df) || df <= 0) continue;
    const chi2 = Number(chi2Raw);
    const c = Number(cRaw);
    if (!Number.isFinite(chi2) || !Number.isFinite(c) || c <= 0 || c > 20) continue;
    const idx = m.index ?? 0;
    const nearAfter = normText.slice(idx, Math.min(normText.length, idx + m[0].length + 140));
    const aicM = nearAfter.match(/\bAIC\s*[:=]\s*(-?\d+(?:\.\d+)?)/i);
    const aicRaw = aicM?.[1];
    proseModels.push({
      idx,
      label: `χ²(${df})=${chi2Raw}`,
      chi2,
      chi2Raw,
      df,
      c,
      cRaw,
      aic: aicRaw ? Number(aicRaw) : undefined,
      aicRaw,
      snippet: snippetAt(normText, idx, m[0].length),
    });
  }

  if (proseModels.length >= 2) {
    const diffRe =
      /(?:satorra[-–—\s]*bentler\s+)?(?:scaled\s+)?(?:chi[- ]?square\s+)?(?:diff(?:erence)?(?:\s+test)?|Δ\s*(?:χ\s*2|χ²|chi[- ]?square|chi2))\s*[,:;]?\s*(?:(?:Δ\s*)?(?:χ\s*2|χ²|chi[- ]?square|chi2|TRd)\s*)?(?:\(\s*(?:Δ?\s*df\s*[:=]\s*)?(\d+)\s*\))?\s*=\s*([−–—-]?\s*\d+(?:\.\d+)?)/gi;
    for (const dm of normText.matchAll(diffRe)) {
      const idx = dm.index ?? 0;
      const before = normText.slice(Math.max(0, idx - 60), idx);
      const matchStr = dm[0];
      if (!/scaled|satorra|bentler|Δ|TRd|diff/i.test(before + " " + matchStr)) continue;
      if (!/scaled|satorra|bentler|TRd/i.test(normText.slice(Math.max(0, idx - 250), Math.min(normText.length, idx + 250)))) {
        continue;
      }
      const ddfRaw = dm[1];
      const valRaw = (dm[2] ?? "").replace(/[−–—]/g, "-").replace(/\s+/g, "");
      if (!valRaw) continue;
      const repDiff = Number(valRaw);
      const repDf = ddfRaw ? Number(ddfRaw) : null;
      if (!Number.isFinite(repDiff)) continue;
      if (proseModels.some((pm) => Math.abs(pm.idx - idx) < 12 && Math.abs(pm.chi2 - repDiff) < 1e-6)) {
        continue;
      }

      const nearby = proseModels.filter((pm) => Math.abs(pm.idx - idx) <= 1200);
      if (nearby.length < 2) continue;

      const pairs: Array<{
        m0: SbModelRecord;
        m1: SbModelRecord;
        res: SatorraBentlerDiffResult;
        box: NonNullable<ReturnType<typeof sbRoundingBox>>;
        dist: number;
      }> = [];
      for (let a = 0; a < nearby.length; a++) {
        for (let b = a + 1; b < nearby.length; b++) {
          const ma = nearby[a];
          const mb = nearby[b];
          if (!ma || !mb || ma.df === mb.df) continue;
          const m0 = ma.df > mb.df ? ma : mb;
          const m1 = ma.df > mb.df ? mb : ma;
          const res = computeSatorraBentlerDiff(m0.chi2, m0.df, m0.c, m1.chi2, m1.df, m1.c);
          const box = sbRoundingBox(m0, m1);
          if (res && box && box.cdLo > 0.05) {
            pairs.push({
              m0,
              m1,
              res,
              box,
              dist: Math.abs(ma.idx - idx) + Math.abs(mb.idx - idx),
            });
          }
        }
      }
      if (pairs.length === 0) continue;
      pairs.sort((a, b) => a.dist - b.dist);

      const dfMatches = repDf !== null ? pairs.filter((p) => p.res.dfDiff === repDf) : pairs;
      const anyConsistent = dfMatches.some((p) => {
        const slack = Math.max(0.4, halfUlp(valRaw) + 0.025 * Math.abs(p.res.tSb));
        return repDiff >= p.box.tsbLo - slack && repDiff <= p.box.tsbHi + slack;
      });
      if (anyConsistent) continue;

      if (repDiff < -0.05 && pairs.every((p) => p.box.numLo > 0 && p.box.cdLo > 0.05)) {
        const best = dfMatches[0] ?? pairs[0];
        if (!best) continue;
        const key = `sb-neg-prose:${valRaw}:${repDf ?? ""}`;
        if (!seen.has(key)) {
          seen.add(key);
          const dfNote =
            repDf !== null && repDf !== best.res.dfDiff
              ? ` Furthermore, printed Δdf = ${repDf} disagrees with |df₀ − df₁| = ${best.res.dfDiff}.`
              : "";
          findings.push({
            id: `sem-sb-neg-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Negative Satorra-Bentler scaled Δχ² despite positive normal-theory difference",
            severity: "CRITICAL",
            excerpt: snippetAt(normText, idx, matchStr.length),
            reported: `Scaled Δχ²${repDf !== null ? `(${repDf})` : ""} = ${valRaw}`,
            computed: `T_SB = ${best.res.tSb.toFixed(3)} on Δdf = ${best.res.dfDiff} (cd = ${best.res.cd.toFixed(3)})`,
            explanation: `From the nearby nested models (${best.m0.label}, c=${best.m0.cRaw} vs ${best.m1.label}, c=${best.m1.cRaw}), both T₀·c₀ − T₁·c₁ = ${best.res.normalDiff.toFixed(3)} and cd = ${best.res.cd.toFixed(3)} are strictly positive, yielding T_SB = ${best.res.tSb.toFixed(3)} rather than negative ${valRaw}.${dfNote}`,
            assumption: "Applies to nested models compared via Satorra-Bentler (2001) scaled chi-square difference.",
          });
        }
      } else if (dfMatches.length >= 1) {
        const errMatch = dfMatches.find(
          (p) => repDiff >= p.box.tNaiveLo - 0.15 && repDiff <= p.box.tNaiveHi + 0.15,
        );
        const ref = errMatch ?? dfMatches[0];
        if (!ref) continue;
        const key = `sb-val-prose:${valRaw}:${ref.res.dfDiff}`;
        if (!seen.has(key)) {
          seen.add(key);
          const errNote = errMatch
            ? ` Notably, printed ${valRaw} matches the undocumented hand calculation (T₀ − T₁)/cd = ${errMatch.res.tNaiveDivCd.toFixed(3)}, which omits c₀ and c₁ from the numerator.`
            : "";
          findings.push({
            id: `sem-sb-val-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Satorra-Bentler scaled Δχ² contradicts documented formula",
            severity: "HIGH",
            excerpt: snippetAt(normText, idx, matchStr.length),
            reported: `Scaled Δχ²(${ref.res.dfDiff}) = ${valRaw}`,
            computed: `T_SB = (T₀c₀ − T₁c₁)/cd = ${ref.res.tSb.toFixed(3)} (interval [${ref.box.tsbLo.toFixed(2)}, ${ref.box.tsbHi.toFixed(2)}], cd = ${ref.res.cd.toFixed(3)})`,
            explanation: `For nested models ${ref.m0.label} (c = ${ref.m0.cRaw}) and ${ref.m1.label} (c = ${ref.m1.cRaw}), Satorra & Bentler (2001) gives T_SB = ${ref.res.tSb.toFixed(3)}, contradicting printed ${valRaw}.${errNote}`,
            assumption: "Assumes T₀ and T₁ are scaled chi-squares with scaling correction factors c₀ and c₁.",
          });
        }
      } else if (repDf !== null && nearby.length === 2) {
        const ref = pairs[0];
        if (!ref) continue;
        const key = `sb-df-prose:${repDf}:${ref.res.dfDiff}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-sb-df-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Satorra-Bentler Δdf contradicts nested model df difference",
            severity: "HIGH",
            excerpt: snippetAt(normText, idx, matchStr.length),
            reported: `Δdf = ${repDf}, Δχ² = ${valRaw}`,
            computed: `df₀ − df₁ = ${ref.m0.df} − ${ref.m1.df} = ${ref.res.dfDiff} (T_SB = ${ref.res.tSb.toFixed(3)})`,
            explanation: `The two nearby models have df = ${ref.m0.df} and df = ${ref.m1.df} (difference = ${ref.res.dfDiff}), contradicting printed Δdf = ${repDf}.`,
            assumption: "Applies when the scaled difference compares the two adjacent models.",
          });
        }
      }
    }

    for (let k = 0; k + 1 < proseModels.length; k++) {
      const a = proseModels[k];
      const b = proseModels[k + 1];
      if (!a || !b || b.idx - a.idx > 600 || a.df === b.df || a.aic === undefined || b.aic === undefined) continue;
      const m0 = a.df > b.df ? a : b;
      const m1 = a.df > b.df ? b : a;
      const res = computeSatorraBentlerDiff(m0.chi2, m0.df, m0.c, m1.chi2, m1.df, m1.c);
      const box = sbRoundingBox(m0, m1);
      if (!res || !box || m0.aic === undefined || m1.aic === undefined) continue;
      const repDeltaAic = m0.aic - m1.aic;
      const aicTol = Math.max(2.0, 0.05 * Math.abs(res.expectedDeltaAic));
      if (repDeltaAic < box.daicLo - aicTol || repDeltaAic > box.daicHi + aicTol) {
        const key = `sb-aic-prose:${m0.aicRaw}:${m1.aicRaw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-sb-aic-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Reported ΔAIC contradicts normal-theory chi-square gap (T₀c₀ − T₁c₁ − 2Δdf)",
            severity: "HIGH",
            excerpt: `${m0.label} (AIC=${m0.aicRaw}) vs ${m1.label} (AIC=${m1.aicRaw})`,
            reported: `ΔAIC = ${repDeltaAic.toFixed(3)}`,
            computed: `Expected ΔAIC ≈ (T₀c₀ − T₁c₁) − 2Δdf = ${res.expectedDeltaAic.toFixed(3)}`,
            explanation: `For nested models on identical variables and N, ΔAIC ≈ (T₀·c₀ − T₁·c₁) − 2Δdf = ${res.expectedDeltaAic.toFixed(3)} (rounding interval [${box.daicLo.toFixed(2)}, ${box.daicHi.toFixed(2)}]), contradicting reported ΔAIC = ${repDeltaAic.toFixed(3)}.`,
            assumption: "Applies to nested models fitted to the exact same observed variables and sample.",
          });
        }
      }
    }
  }

  return findings;
}

function baselineTriangularInfo(df: number): { levels: 1 | 2; p: number } | null {
  if (!Number.isInteger(df) || df < 6) return null;
  if (isTriangularNumber(df)) {
    const p = Math.round((1 + Math.sqrt(1 + 8 * df)) / 2);
    if (p >= 4 && (p * (p - 1)) / 2 === df) return { levels: 1, p };
  }
  if (df % 2 === 0 && isTriangularNumber(df / 2)) {
    const half = df / 2;
    const p = Math.round((1 + Math.sqrt(1 + 8 * half)) / 2);
    if (p >= 4 && (p * (p - 1)) / 2 === half) return { levels: 2, p };
  }
  return null;
}

function scanCrossBlockSemFitAndBaselineSwap(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const normText = text.replace(/[\u2009\u00a0\u202f]/g, " ");
  if (!SEM_CONTEXT_CUE.test(normText)) return findings;

  const { singleGlobalN } = extractGlobalSampleSizes(normText);

  interface ChiBlock {
    idx: number;
    len: number;
    chi2: number;
    chi2Raw: string;
    df: number;
    n?: number | undefined;
    cfi?: { val: number; raw: string } | undefined;
    rmsea?: { val: number; raw: string } | undefined;
    window: string;
  }

  const chiBlocks: ChiBlock[] = [];
  const chiParenRe =
    /(?<![Δδ∆])(?:χ\s*2|χ²|chi[- ]?square|chi2)\s*\(\s*(?:df\s*[:=]\s*)?(\d+)(?:\s*,\s*[Nn]\s*[:=]\s*(\d{1,3}(?:,\d{3})+|\d{2,6})[^)]{0,50})?\s*\)\s*=\s*(\d+(?:\.\d+)?)/gi;

  for (const m of normText.matchAll(chiParenRe)) {
    const df = Number(m[1]);
    const chi2Raw = m[3];
    if (!chi2Raw || !Number.isInteger(df) || df <= 0) continue;
    const chi2 = Number(chi2Raw);
    if (!Number.isFinite(chi2) || chi2 < 10) continue;
    const idx = m.index ?? 0;
    const win = normText.slice(Math.max(0, idx - 180), Math.min(normText.length, idx + m[0].length + 260));
    let postWin = normText.slice(idx + m[0].length, Math.min(normText.length, idx + m[0].length + 220));
    const nextChiCut = postWin.search(/(?:χ\s*2|χ²|chi[- ]?square|chi2)\s*\(|[.!?]\s+[A-Z]|\n\s*\n/i);
    if (nextChiCut !== -1) postWin = postWin.slice(0, nextChiCut);
    let nVal = m[2] ? Number(m[2].replace(/,/g, "")) : undefined;
    if (nVal === undefined) {
      const nm = win.match(/\b[Nn]\s*=\s*(\d{1,3}(?:,\d{3})+|\d{2,6})(?!\d|,\d{3})\b/);
      if (nm?.[1]) nVal = Number(nm[1].replace(/,/g, ""));
      else nVal = singleGlobalN;
    }
    const cfiM = postWin.match(/(?<![Δδd])\bCFI\s*[:=]\s*(\d?\.\d+)/i);
    const rmseaM = postWin.match(/(?<![Δδd])\bRMSEA\s*[:=]\s*(\d?\.\d+)/i);
    chiBlocks.push({
      idx,
      len: m[0].length,
      chi2,
      chi2Raw,
      df,
      n: nVal,
      cfi: cfiM?.[1] ? { val: Number(cfiM[1]), raw: cfiM[1] } : undefined,
      rmsea: rmseaM?.[1] ? { val: Number(rmseaM[1]), raw: rmseaM[1] } : undefined,
      window: win,
    });
  }

  const repeatChiRe =
    /(?:χ\s*2|χ²|chi[- ]?square|chi2)(?!\s*\/\s*df)\s*[:=]\s*(\d+(?:\.\d+)?)/gi;
  const repeatBlocks: Array<{
    idx: number;
    chi2: number;
    chi2Raw: string;
    rmsea?: { val: number; raw: string } | undefined;
    cfi?: { val: number; raw: string } | undefined;
    window: string;
  }> = [];
  for (const m of normText.matchAll(repeatChiRe)) {
    const chi2Raw = m[1];
    if (!chi2Raw) continue;
    const chi2 = Number(chi2Raw);
    if (!Number.isFinite(chi2) || chi2 < 20) continue;
    const idx = m.index ?? 0;
    const win = normText.slice(Math.max(0, idx - 120), Math.min(normText.length, idx + m[0].length + 260));
    const rmseaM = win.match(/(?<![Δδd])\bRMSEA\s*[:=]\s*(\d?\.\d+)/i);
    if (!rmseaM?.[1]) continue;
    const cfiM = win.match(/(?<![Δδd])\bCFI\s*[:=]\s*(\d?\.\d+)/i);
    repeatBlocks.push({
      idx,
      chi2,
      chi2Raw,
      rmsea: { val: Number(rmseaM[1]), raw: rmseaM[1] },
      cfi: cfiM?.[1] ? { val: Number(cfiM[1]), raw: cfiM[1] } : undefined,
      window: win,
    });
  }

  for (const cb of chiBlocks) {
    if (cb.n === undefined || cb.n < 20) continue;

    let rmsea = cb.rmsea;
    let cfi = cb.cfi;
    let combinedWin = cb.window;
    let isCrossBlock = false;

    if (!rmsea) {
      const matchedRepeat = repeatBlocks.find(
        (rb) =>
          Math.abs(rb.idx - cb.idx) >= 40 &&
          Math.abs(rb.idx - cb.idx) <= 3000 &&
          Math.abs(rb.chi2 - cb.chi2) < 1e-6 &&
          (cb.chi2Raw.includes(".") || cb.chi2 >= 100),
      );
      if (matchedRepeat?.rmsea) {
        rmsea = matchedRepeat.rmsea;
        cfi = cfi ?? matchedRepeat.cfi;
        combinedWin = `${cb.window} || ${matchedRepeat.window}`;
        isCrossBlock = true;
      }
    }
    if (!rmsea || rmsea.val < 0 || rmsea.val > 1.5) continue;

    const calc1 = computeRmsea(cb.chi2, cb.df, cb.n, true);
    const calc2 = computeRmsea(cb.chi2, cb.df, cb.n, false);
    if (!Number.isFinite(calc1) || !Number.isFinite(calc2)) continue;
    const minDiff = Math.min(Math.abs(rmsea.val - calc1), Math.abs(rmsea.val - calc2));
    const ratio = rmsea.val > 0.005 ? Math.min(calc1, calc2) / rmsea.val : Infinity;

    const tri = baselineTriangularInfo(cb.df);
    if (
      tri &&
      cfi &&
      cfi.val >= 0.5 &&
      cfi.val < 0.998 &&
      rmsea.val >= 0.005 &&
      ratio >= 2.0 &&
      minDiff >= 0.05 &&
      cb.chi2 > cb.df + 20
    ) {
      const d0 = cb.chi2 - cb.df;
      const dModelMid = (1 - cfi.val) * d0;
      const dfImplied = dModelMid / (rmsea.val * rmsea.val * (cb.n - 1));
      const dfCand = Math.max(1, Math.min(cb.df - 2, Math.round(dfImplied)));
      const rmseaIfSwapped = Math.sqrt(dModelMid / (dfCand * (cb.n - 1)));
      if (
        dfImplied >= 2 &&
        dfImplied <= cb.df - 1.5 &&
        Math.abs(rmseaIfSwapped - rmsea.val) <= 0.025
      ) {
        const key = `sem-baseline-swap:${cb.chi2Raw}:${cb.df}:${cb.n}:${rmsea.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          const levelDesc =
            tri.levels === 2
              ? `2-level independence baseline 2 × ${tri.p}(${tri.p} − 1)/2`
              : `independence baseline ${tri.p}(${tri.p} − 1)/2`;
          findings.push({
            id: `sem-baseline-swap-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Baseline independence-model χ²₀ / df₀ likely swapped for fitted model χ²",
            severity: ratio >= 2.5 ? "CRITICAL" : "HIGH",
            excerpt: combinedWin.replace(/\s+/g, " ").trim().slice(0, 220),
            reported: `χ²(${cb.df}, N = ${cb.n}) = ${cb.chi2Raw}, CFI = ${cfi.raw}, RMSEA = ${rmsea.raw}`,
            computed: `Direct RMSEA = ${calc1.toFixed(4)} (${ratio.toFixed(1)}× printed); treating χ²(${cb.df}) as baseline χ²₀ implies fitted df ≈ ${Math.round(dfImplied)} with RMSEA = ${rmseaIfSwapped.toFixed(3)}`,
            explanation: `The printed χ²(${cb.df}, N = ${cb.n}) = ${cb.chi2Raw} implies RMSEA = ${calc1.toFixed(4)}, contradicting printed RMSEA = ${rmsea.raw} by ${ratio.toFixed(1)}×. Moreover, df = ${cb.df} equals the exact ${levelDesc} for p = ${tri.p} indicators, and treating (χ²₀ = ${cb.chi2Raw}, df₀ = ${cb.df}) as the independence baseline with CFI = ${cfi.raw} yields χ²_model − df_model = ${dModelMid.toFixed(1)}, reproducing RMSEA = ${rmsea.raw} at fitted df ≈ ${Math.round(dfImplied)} (< ${cb.df}).`,
            assumption:
              "Diagnosis checks whether authors accidentally pasted the software's baseline/independence-model chi-square line (e.g., Mplus Baseline Model Test) in place of the fitted model chi-square.",
          });
        }
        continue;
      }
    }

    if (isCrossBlock) {
      const isRobust = ROBUST_OR_MULTIGROUP_CUE.test(combinedWin);
      if (isRobust && (ratio < 3.0 || minDiff < 0.08)) continue;
      const tol = Math.max(0.02, halfUlp(rmsea.raw) + 0.003);
      if (minDiff > tol) {
        const key = `sem-xblk-rmsea:${cb.chi2Raw}:${cb.df}:${cb.n}:${rmsea.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-xblk-rmsea-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Cross-block RMSEA inconsistent with χ², df, and N",
            severity: minDiff > 0.04 ? "CRITICAL" : "HIGH",
            excerpt: combinedWin.replace(/\s+/g, " ").trim().slice(0, 220),
            reported: `RMSEA = ${rmsea.raw} (χ² = ${cb.chi2Raw}, df = ${cb.df}, N = ${cb.n})`,
            computed: `RMSEA = ${calc1.toFixed(4)} (N-1) / ${calc2.toFixed(4)} (N)`,
            explanation: `Joining χ²(${cb.df}, N = ${cb.n}) = ${cb.chi2Raw} with the repeated χ² = ${cb.chi2Raw} and RMSEA = ${rmsea.raw} nearby yields RMSEA = ${calc1.toFixed(4)}, differing from reported ${rmsea.raw} by ${minDiff.toFixed(4)}.`,
            assumption:
              "Applies when both passages refer to the same fitted SEM model and sample size N.",
          });
        }
      }
    }
  }

  return findings;
}

const FACTOR_WORD_MAP: Record<string, number> = {
  one: 1,
  single: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

const FACTOR_LABEL_EXCLUDE_RE =
  /\b(?:second[- ]?order|higher[- ]?order|hierarchical|bi[- ]?factor|method\s+factor|common\s+(?:latent|method)|marker|correlated\s+(?:error|residual)|error\s+cov|modif(?:ied|ication)|respecif|trimmed|reduced|parcel|dropped|removed|without|exclud(?:ed|ing)|omitt(?:ed|ing)|no\s+[A-Z][a-z]+|invariance|configural|metric|scalar|strict|male|female|men|women|sample\s*[12]|study\s*[12]|wave\s*[12]|time\s*[12]|orthogonal|uncorrelated|constrained|structural|hypothesized|mediation|baseline|null|independence|with\s+(?:gender|sex|age|covariate|control|association)|a\s*,?\s*c\s*,?\s*and\s+e|twin|heritabilit|genetic)\b/i;

const FACTOR_CTX_EXCLUDE_RE =
  /\b(?:correlated\s+(?:error|residual)|error\s+covariances?|drop(?:ped|ping)\s+\d*\s*items?|remov(?:ed|ing)\s+\d*\s*items?|delet(?:ed|ing)\s+\d*\s*items?|parcels?|parceling|orthogonal\s+factors?|uncorrelated\s+factors?|second[- ]?order|bi[- ]?factor|method\s+factor|twin\s+model|ace\s+model|heritabilit)\b/i;

function parseFactorCountFromLabel(raw: string): number | null {
  if (FACTOR_LABEL_EXCLUDE_RE.test(raw)) return null;
  const digitM = raw.match(/\b(\d{1,2})\s*[-– ]?\s*factors?\b/i);
  if (digitM?.[1]) {
    const n = Number(digitM[1]);
    return n >= 1 && n <= 15 ? n : null;
  }
  const wordM = raw.match(
    /\b(one|single|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*[-– ]?\s*factors?\b/i,
  );
  if (wordM?.[1]) {
    return FACTOR_WORD_MAP[wordM[1].toLowerCase()] ?? null;
  }
  return null;
}

function scanNestedCfaLadder(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    const chi2Col = hdr.findIndex((h) => /^(?:χ²|χ2|chi2|chi-?square|cmin|s-?b\s*χ²?)$/i.test(h));
    const dfCol = hdr.findIndex((h) => /^d\.?f\.?$/i.test(h));
    const dChi2Col = hdr.findIndex((h) => /^(?:Δχ²|Δχ2|δχ²|delta\s*χ²?|Δcmin)$/i.test(h));
    const dDfCol = hdr.findIndex((h) => /^(?:Δdf|δdf|delta\s*df)$/i.test(h));
    if (chi2Col === -1 || dfCol === -1) continue;

    const tableCtx = lines.slice(Math.max(0, i - 10), Math.min(lines.length, i + 25)).join(" ");
    const hasScalingCol = hdr.some((h) => /^(?:scaling(?:\s+factor)?|scf|correction|c)$/i.test(h));
    const isRobust =
      hasScalingCol ||
      ROBUST_OR_MULTIGROUP_CUE.test(tableCtx) ||
      /\b(?:satorra|bentler|yuan|scaled|difftest|mlr|wlsmv|ulsmv|mlm|robust)\b/i.test(tableCtx);
    const hasCtxExclude = FACTOR_CTX_EXCLUDE_RE.test(tableCtx);

    const rows: Array<{
      label: string;
      k: number | null;
      chi2: number;
      chi2Raw: string;
      df: number;
      dfRaw: string;
      dChi2: { val: number; raw: string; stars: number } | null;
      dDf: { val: number; raw: string } | null;
      line: string;
    }> = [];

    for (let r = i + 1; r < Math.min(lines.length, i + 25); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = stripTrailingEmpty(rowLine.split("\t").map((c) => c.trim()));
      if (cells.length !== hdr.length) continue;
      if (CUTOFF_ROW_CUE.test(rowLine)) continue;
      const chi2 = parseNumericCell(cells[chi2Col] ?? "");
      const df = parseNumericCell(cells[dfCol] ?? "");
      if (!chi2 || !df || !Number.isInteger(df.value) || df.value < 0) continue;

      let dChi2: { val: number; raw: string; stars: number } | null = null;
      if (dChi2Col >= 0) {
        const rawCell = (cells[dChi2Col] ?? "").trim();
        const starMatch = rawCell.match(/(\*{1,3})\s*$/);
        const p = parseNumericCell(rawCell.replace(/\*+$/g, ""));
        if (p) {
          dChi2 = { val: p.value, raw: p.rawNum, stars: starMatch?.[1]?.length ?? 0 };
        }
      }
      let dDf: { val: number; raw: string } | null = null;
      if (dDfCol >= 0) {
        const p = parseNumericCell(cells[dDfCol] ?? "");
        if (p && Number.isInteger(p.value)) dDf = { val: p.value, raw: p.rawNum };
      }

      const label = cells[0] ?? "";
      rows.push({
        label,
        k: parseFactorCountFromLabel(label),
        chi2: chi2.value,
        chi2Raw: chi2.rawNum,
        df: df.value,
        dfRaw: df.rawNum,
        dChi2,
        dDf,
        line: rowLine,
      });
    }

    if (!hasCtxExclude && rows.length >= 2) {
      const kRows = rows.filter((x) => x.k !== null);
      if (kRows.length >= 2) {
        const maxK = Math.max(...kRows.map((x) => x.k as number));
        const baseCandidates = kRows.filter((x) => x.k === maxK);
        if (baseCandidates.length === 1 && baseCandidates[0]) {
          const base = baseCandidates[0];
          for (const alt of kRows) {
            if (alt === base || alt.k === null || alt.k >= maxK) continue;
            const expDelta = (maxK * (maxK - 1) - alt.k * (alt.k - 1)) / 2;
            const obsDelta = alt.df - base.df;
            if (obsDelta < 0 || Math.abs(obsDelta - expDelta) >= 2) {
              const key = `tbl-kdf:${maxK}:${base.df}:${alt.k}:${alt.df}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `sem-nested-df-${findings.length + 1}`,
                  detector: "sem_nested_ladder",
                  label: `Nested CFA factor-merge Δdf contradicts ${maxK}-factor → ${alt.k}-factor algebra`,
                  severity: obsDelta < 0 ? "CRITICAL" : "HIGH",
                  excerpt: `${base.label} (df=${base.dfRaw}) vs ${alt.label} (df=${alt.dfRaw})`,
                  reported: `${maxK}-factor df = ${base.dfRaw}, ${alt.k}-factor df = ${alt.dfRaw} (Δdf = ${obsDelta})`,
                  computed: `Expected Δdf = (${maxK}×${maxK - 1} − ${alt.k}×${alt.k - 1})/2 = ${expDelta} (expected df = ${base.df + expDelta})`,
                  explanation: `Merging ${maxK} correlated factors down to ${alt.k} factors on the same observed indicators adds exactly Δdf = ${expDelta} (any shared error covariances cancel out). Reported Δdf = ${obsDelta} (${alt.dfRaw} − ${base.dfRaw}).`,
                  assumption:
                    "Applies to nested correlated-factor CFA models fitted to the exact same observed items without changing item counts or error-covariance specifications.",
                });
              }
            }
          }
        }
      }
    }

    if (!isRobust && dChi2Col >= 0 && dDfCol >= 0 && rows.length >= 2) {
      const ref0 = rows[0];
      for (let idx = 1; idx < rows.length; idx++) {
        const cur = rows[idx];
        const prev = rows[idx - 1];
        if (!cur || !prev || !ref0 || !cur.dChi2 || !cur.dDf) continue;
        if (cur.dDf.val <= 0) continue;

        const matchesRef0Df = Math.abs(Math.abs(cur.df - ref0.df) - cur.dDf.val) === 0;
        const matchesPrevDf = Math.abs(Math.abs(cur.df - prev.df) - cur.dDf.val) === 0;
        if (!matchesRef0Df && !matchesPrevDf) {
          const anyRowMatches = rows.some(
            (other) => other !== cur && Math.abs(cur.df - other.df) === cur.dDf?.val,
          );
          if (!anyRowMatches) {
            const key = `tbl-ddf:${cur.label}:${cur.dfRaw}:${cur.dDf.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-nested-ddf-${findings.length + 1}`,
                detector: "sem_nested_ladder",
                label: `Reported Δdf does not match df subtraction against any model in table (${cur.label})`,
                severity: "HIGH",
                excerpt: cur.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `df = ${cur.dfRaw}, Δdf = ${cur.dDf.raw} (baseline df = ${ref0.dfRaw}, prior df = ${prev.dfRaw})`,
                computed: `|df − df_baseline| = ${Math.abs(cur.df - ref0.df)}, |df − df_prior| = ${Math.abs(cur.df - prev.df)}`,
                explanation: `Reported Δdf = ${cur.dDf.raw} for ${cur.label} (df = ${cur.dfRaw}) does not equal the df difference against the baseline row (${Math.abs(cur.df - ref0.df)}), the prior row (${Math.abs(cur.df - prev.df)}), or any other row in the table.`,
                assumption: "Applies to nested model comparison tables reporting df and Δdf on the same models.",
              });
            }
          }
        } else {
          const ref = matchesRef0Df ? ref0 : prev;
          const expDChi2 = Math.abs(cur.chi2 - ref.chi2);
          const tol = Math.max(0.5, 0.015 * Math.max(expDChi2, cur.dChi2.val));
          if (Math.abs(cur.dChi2.val - expDChi2) > tol) {
            const altMatches = rows.some(
              (other) =>
                other !== cur &&
                Math.abs(cur.df - other.df) === cur.dDf?.val &&
                Math.abs(Math.abs(cur.chi2 - other.chi2) - (cur.dChi2?.val ?? 0)) <= tol,
            );
            if (!altMatches) {
              const key = `tbl-dchi2:${cur.label}:${cur.chi2Raw}:${cur.dChi2.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `sem-nested-dchi2-${findings.length + 1}`,
                  detector: "sem_nested_ladder",
                  label: `Reported Δχ² contradicts ML χ² subtraction (${cur.label})`,
                  severity: "HIGH",
                  excerpt: cur.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `χ² = ${cur.chi2Raw} vs ${ref.chi2Raw}, Δχ² = ${cur.dChi2.raw}`,
                  computed: `|χ² − χ²_ref| = ${expDChi2.toFixed(2)}`,
                  explanation: `Under unscaled ML, subtracting ${ref.label} (χ² = ${ref.chi2Raw}) from ${cur.label} (χ² = ${cur.chi2Raw}) gives Δχ² = ${expDChi2.toFixed(2)}, contradicting reported Δχ² = ${cur.dChi2.raw}.`,
                  assumption: "Applies to unscaled ML χ² difference tests (skipped for MLR/WLSMV scaled tables).",
                });
              }
            }
          }
        }

        if (cur.dChi2.stars >= 1 && cur.dChi2.val >= 0 && cur.dDf.val >= 1) {
          const p = pFromChi2(cur.dChi2.val, cur.dDf.val);
          if (p > 0.06) {
            const key = `tbl-dchi2-p:${cur.dChi2.raw}:${cur.dDf.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-nested-dchi2-p-${findings.length + 1}`,
                detector: "sem_nested_ladder",
                label: `Marked-significant Δχ²(${cur.dDf.raw}) = ${cur.dChi2.raw} is non-significant (p = ${p.toFixed(4)})`,
                severity: "HIGH",
                excerpt: cur.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Δχ²(${cur.dDf.raw}) = ${cur.dChi2.raw}${"*".repeat(cur.dChi2.stars)}`,
                computed: `Exact χ² p = ${p.toFixed(4)} (> 0.05)`,
                explanation: `A χ² difference of ${cur.dChi2.raw} on ${cur.dDf.raw} df yields p = ${p.toFixed(4)}, contradicting the printed significance asterisk(s).`,
                assumption: "Applies to standard χ² difference tests at α = 0.05.",
              });
            }
          }
        }
      }
    }
  }

  const paragraphs = text.split(/\n{2,}/);
  const proseModelRe =
    /\b((?:one|single|two|three|four|five|six|seven|eight|nine|ten|\d{1,2})\s*[-– ]?\s*factors?)\s+(?:model|solution|cfa|structure)\b[^.!?\n]{0,220}?(?:χ²|χ2|chi-?square|S-?B\s*χ²?|c2)\s*(?:[[(]\s*(\d{1,5})\s*[\])]\s*=\s*([\d,]+(?:\.\d+)?)|=\s*([\d,]+(?:\.\d+)?)\s*,\s*d\.?f\.?\s*=\s*([\d,]+))/gi;

  for (const para of paragraphs) {
    if (para.length < 60 || para.length > 4000) continue;
    if (para.includes("\t")) continue;
    if (FACTOR_CTX_EXCLUDE_RE.test(para)) continue;
    const isRobustPara = ROBUST_OR_MULTIGROUP_CUE.test(para);

    const models: Array<{ label: string; k: number; chi2: number; df: number; snippet: string }> = [];
    for (const m of para.matchAll(proseModelRe)) {
      const kLabel = m[1] ?? "";
      const k = parseFactorCountFromLabel(kLabel);
      if (k === null) continue;
      const startIdx = m.index ?? 0;
      const preText = para.slice(Math.max(0, startIdx - 45), startIdx);
      if (k === 1 && /\b(?:into|combin(?:ed|ing)|collaps(?:ed|ing)|merg(?:ed|ing))\b[^.;]{0,35}$/i.test(preText)) {
        continue;
      }
      const dfRaw = (m[2] ?? m[5] ?? "").replace(/,/g, "");
      const chi2Raw = (m[3] ?? m[4] ?? "").replace(/,/g, "");
      const df = Number(dfRaw);
      const chi2 = Number(chi2Raw);
      if (!Number.isInteger(df) || df <= 0 || !Number.isFinite(chi2) || chi2 < 0) continue;
      if (FACTOR_LABEL_EXCLUDE_RE.test(m[0].slice(0, 80))) continue;
      models.push({ label: kLabel, k, chi2, df, snippet: m[0].replace(/\s+/g, " ").trim() });
    }

    if (models.length < 2) continue;
    const maxK = Math.max(...models.map((x) => x.k));
    const bases = models.filter((x) => x.k === maxK);
    if (bases.length === 1 && bases[0]) {
      const base = bases[0];
      for (const alt of models) {
        if (alt === base || alt.k >= maxK) continue;
        const expDelta = (maxK * (maxK - 1) - alt.k * (alt.k - 1)) / 2;
        const obsDelta = alt.df - base.df;
        if (obsDelta < 0 || Math.abs(obsDelta - expDelta) >= 2) {
          const key = `prose-kdf:${maxK}:${base.df}:${alt.k}:${alt.df}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-nested-prose-df-${findings.length + 1}`,
              detector: "sem_nested_ladder",
              label: `Prose nested CFA factor-merge Δdf contradicts ${maxK}-factor → ${alt.k}-factor algebra`,
              severity: obsDelta < 0 ? "CRITICAL" : "HIGH",
              excerpt: `${base.snippet.slice(0, 90)} ... ${alt.snippet.slice(0, 90)}`,
              reported: `${maxK}-factor df = ${base.df}, ${alt.k}-factor df = ${alt.df} (Δdf = ${obsDelta})`,
              computed: `Expected Δdf = (${maxK}×${maxK - 1} − ${alt.k}×${alt.k - 1})/2 = ${expDelta} (expected df = ${base.df + expDelta})`,
              explanation: `Merging ${maxK} correlated factors into ${alt.k} factor(s) on the same observed items adds exactly Δdf = ${expDelta}. Reported df values (${base.df} and ${alt.df}) differ by ${obsDelta}.`,
              assumption:
                "Applies when the compared k-factor CFA models share the exact same observed indicators and error-covariance structure.",
            });
          }
        }
        if (!isRobustPara && alt.df > base.df && alt.chi2 < base.chi2 - 1.0) {
          const key = `prose-kchi2:${maxK}:${base.chi2}:${alt.k}:${alt.chi2}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-nested-prose-chi2-${findings.length + 1}`,
              detector: "sem_nested_ladder",
              label: `Non-monotone ML χ² in prose nested CFA comparison (${maxK}-factor vs ${alt.k}-factor)`,
              severity: "HIGH",
              excerpt: `${base.snippet.slice(0, 90)} ... ${alt.snippet.slice(0, 90)}`,
              reported: `${alt.k}-factor (df=${alt.df}) χ² = ${alt.chi2} < ${maxK}-factor (df=${base.df}) χ² = ${base.chi2}`,
              computed: "χ²(restricted) ≥ χ²(general) always under unscaled ML",
              explanation: `Under unscaled ML on the same data, merging ${maxK} factors to ${alt.k} (increasing df from ${base.df} to ${alt.df}) cannot reduce χ² from ${base.chi2} to ${alt.chi2}.`,
              assumption: "Applies to nested k-factor CFA models fitted via unscaled ML on the same data.",
            });
          }
        }
      }
    }
  }

  return findings;
}

const CFA_CR_AVE_CONTEXT_CUE =
  /\b(?:composite\s+reliability|construct\s+reliability|average\s+variance\s+extracted|fornell|larcker|cronbach|confirmatory\s+factor|\bcfa\b|\bsem\b|pls[- ]?sem|factor\s+loading|convergent\s+validity|discriminant\s+validity|measurement\s+model|htmt|constructs?)\b|[α∝]\s*=/i;

const CFA_CR_AVE_SKIP_ROW =
  /\b(?:specific|bifactor|cfa_bif|threshold|cut[- ]?off|criteri(?:on|a)|recommended|benchmark|guideline|minimum|maximum|min\b|max\b|mean|average|std\.?|s\.d\.|range)\b/i;

function isCompositeReliabilityHeader(h: string): "explicit" | "abbrev" | null {
  const trimmed = h.trim();
  if (!trimmed || /\bc\.r\./i.test(trimmed) || /critical\s+ratio/i.test(trimmed)) return null;
  if (/^(?:composite|construct)\s+reliability(?:\s*\([^)]*\))?$/i.test(trimmed)) return "explicit";
  if (/^CR(?:\s*\([^)]*\))?$/.test(trimmed)) return "abbrev";
  return null;
}

function isAveHeader(h: string): boolean {
  const trimmed = h.trim();
  if (!trimmed) return false;
  if (/^average\s+variance\s+extracted(?:\s*\([^)]*\))?$/i.test(trimmed)) return true;
  if (/^AVE(?:\s*\([^)]*\))?$/.test(trimmed)) return true;
  return false;
}

function scanCfaCrLtAve(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);

  const emitCrLtAve = (
    label: string,
    crVal: number,
    crRaw: string,
    aveVal: number,
    aveRaw: string,
    excerpt: string,
  ) => {
    if (crVal <= 0 || crVal > 1.005 || aveVal <= 0 || aveVal > 1.005) return;
    if (CFA_CR_AVE_SKIP_ROW.test(label) || /\b(?:specific|bifactor|cfa_bif)\b/i.test(excerpt)) {
      return;
    }
    const gap = aveVal - halfUlp(aveRaw) - (crVal + halfUlp(crRaw));
    if (gap <= 0.01 || crVal + 0.01 >= aveVal) return;
    const key = `cfa-cr-lt-ave:${label.toLowerCase()}:${crRaw}:${aveRaw}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({
      id: `sem-cr-ave-${findings.length + 1}`,
      detector: "sem_fit_algebra",
      label: `Impossible CFA reliability: CR (${crRaw}) < AVE (${aveRaw})${label ? ` (${label})` : ""}`,
      severity: "CRITICAL",
      excerpt: excerpt.replace(/\s+/g, " ").trim().slice(0, 180),
      reported: `${label ? `${label}: ` : ""}CR = ${crRaw}, AVE = ${aveRaw}`,
      computed: "CR ≥ AVE identically for all reflective constructs with non-negative standardized loadings",
      explanation: `For any reflective CFA construct with standardized loadings λ_i ≥ 0, (Σλ_i)² ≥ Σλ_i² implies Composite Reliability CR = (Σλ_i)² / [(Σλ_i)² + Σ(1 − λ_i²)] ≥ (Σλ_i²)/k = AVE identically (with strict inequality CR > AVE whenever k ≥ 2 and AVE < 1). Reported CR = ${crRaw} < AVE = ${aveRaw} is mathematically impossible and typically indicates swapped CR/AVE columns or values.`,
      assumption:
        "Applies to reflective CFA/SEM constructs with non-negative standardized indicator loadings (not critical ratios C.R. or correlations).",
    });
  };

  const inlinePairRe =
    /(?:(?<![A-Za-z0-9_.])(?:(Composite\s+Reliability|Construct\s+Reliability|CR))\s*[:=]\s*(0?\.\d+|1(?:\.0+)?)(?!\s*%)([^.\n?!]{0,80}?)(?<![A-Za-z0-9_.])(?:AVE|Average\s+Variance\s+Extracted)\s*[:=]\s*(0?\.\d+|1(?:\.0+)?)(?!\s*%)|(?<![A-Za-z0-9_.])(?:AVE|Average\s+Variance\s+Extracted)\s*[:=]\s*(0?\.\d+|1(?:\.0+)?)(?!\s*%)([^.\n?!]{0,80}?)(?<![A-Za-z0-9_.])(?:(Composite\s+Reliability|Construct\s+Reliability|CR))\s*[:=]\s*(0?\.\d+|1(?:\.0+)?)(?!\s*%))/g;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("AVE") && !/average\s+variance\s+extracted/i.test(line)) continue;
    for (const m of line.matchAll(inlinePairRe)) {
      const crRaw = m[2] ?? m[8];
      const aveRaw = m[4] ?? m[5];
      const between = m[3] ?? m[6] ?? "";
      if (!crRaw || !aveRaw) continue;
      if (/\b(?:c\.r\.|critical\s+ratio|vs\.?|versus|compared|whereas)\b/i.test(between)) continue;
      const idx = m.index ?? 0;
      const pre = line.slice(Math.max(0, idx - 30), idx);
      if (/\b(?:c\.r\.|critical\s+ratio|correlation|r\s*=)\s*$/i.test(pre)) continue;
      const ctxStart = Math.max(0, i - 35);
      const ctxEnd = Math.min(lines.length, i + 35);
      const ctx = lines.slice(ctxStart, ctxEnd).join(" ");
      if (!CFA_CR_AVE_CONTEXT_CUE.test(ctx)) continue;
      const crVal = Number(crRaw);
      const aveVal = Number(aveRaw);
      if (!Number.isFinite(crVal) || !Number.isFinite(aveVal)) continue;
      const rawLabel = line
        .slice(0, idx)
        .replace(/\([^)]*$/, "")
        .replace(/[([{:;,\s]+$/, "")
        .trim();
      const label = rawLabel.length <= 64 ? rawLabel : rawLabel.slice(-64).trim();
      emitCrLtAve(label, crVal, crRaw, aveVal, aveRaw, line);
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const delim = line.includes("\t") ? "\t" : line.includes("|") ? "|" : null;
    if (!delim) continue;
    if (!/\bAVE\b|average\s+variance\s+extracted/i.test(line)) continue;
    const rawCells = line
      .split(delim)
      .map((c) => c.trim())
      .filter((c, idx, arr) => !(delim === "|" && (idx === 0 || idx === arr.length - 1) && c === ""));
    const hdr = stripTrailingEmpty(rawCells);
    if (hdr.length < 3) continue;

    const aveCol = hdr.findIndex((h) => isAveHeader(h));
    if (aveCol === -1) continue;
    let crCol = hdr.findIndex((h) => isCompositeReliabilityHeader(h) === "explicit");
    let crWasAbbrev = false;
    if (crCol === -1) {
      crCol = hdr.findIndex((h) => isCompositeReliabilityHeader(h) === "abbrev");
      crWasAbbrev = crCol !== -1;
    }
    if (crCol === -1 || crCol === aveCol) continue;

    const ctx = lines.slice(Math.max(0, i - 10), Math.min(lines.length, i + 10)).join(" ");
    if (!CFA_CR_AVE_CONTEXT_CUE.test(ctx)) continue;

    const dataRows: Array<{ line: string; cells: string[] }> = [];
    for (let r = i + 1; r < Math.min(lines.length, i + 45); r++) {
      const rl = lines[r] ?? "";
      if (!rl.trim()) break;
      if (!rl.includes(delim)) break;
      if (/^\s*\|?\s*[-:]+\s*\|/.test(rl)) continue;
      const rc = stripTrailingEmpty(
        rl
          .split(delim)
          .map((c) => c.trim())
          .filter((c, idx, arr) => !(delim === "|" && (idx === 0 || idx === arr.length - 1) && c === "")),
      );
      if (rc.length < 3) continue;
      dataRows.push({ line: rl, cells: rc });
    }
    if (dataRows.length === 0) continue;

    const firstHdrIsMetric =
      isAveHeader(hdr[0] ?? "") ||
      isCompositeReliabilityHeader(hdr[0] ?? "") !== null ||
      /^(?:cronbach|alpha|α|rho|ρ|msv|asv|mean|sd)/i.test(hdr[0] ?? "");
    const nonNumericFirstColRows = dataRows.filter(
      (d) => parseNumericCell(d.cells[0] ?? "") === null,
    ).length;
    const shift =
      firstHdrIsMetric && nonNumericFirstColRows >= Math.ceil(dataRows.length * 0.5) ? 1 : 0;

    if (crWasAbbrev && dataRows.some((d) => /^CR$/i.test((d.cells[0] ?? "").trim()))) {
      continue;
    }

    const parsed: Array<{
      label: string;
      cr: { value: number; rawNum: string };
      ave: { value: number; rawNum: string };
      line: string;
    }> = [];
    let invalidColumnValue = false;
    for (const d of dataRows) {
      if (shift === 0 && d.cells.length !== hdr.length) continue;
      if (shift === 1 && d.cells.length < Math.max(crCol, aveCol) + 2) continue;
      const crCell = d.cells[crCol + shift] ?? "";
      const aveCell = d.cells[aveCol + shift] ?? "";
      if (crCell.includes("%") || aveCell.includes("%")) {
        invalidColumnValue = true;
        break;
      }
      const cr = parseNumericCell(crCell);
      const ave = parseNumericCell(aveCell);
      if (!cr || !ave) continue;
      if (cr.value > 1.05 || cr.value < 0 || ave.value > 1.05 || ave.value < 0) {
        invalidColumnValue = true;
        break;
      }
      parsed.push({ label: (d.cells[0] ?? "").trim(), cr, ave, line: d.line });
    }
    if (invalidColumnValue || parsed.length === 0) continue;

    for (const row of parsed) {
      emitCrLtAve(row.label, row.cr.value, row.cr.rawNum, row.ave.value, row.ave.rawNum, row.line);
    }
  }

  const metricTokenRe =
    /(?:composite\s+reliability|construct\s+reliability|average\s+variance\s+extracted|cronbach(?:'s|’s)?\s*(?:alpha|α)|rho_?[ac]|ρ_?[ac]|sqrt\s*\(\s*ave\s*\)|√\s*ave|\b(?:CR|AVE|CA|α|alpha|MSV|ASV|MaxR\(H\)|Mean|SD|VIF|R2|R²|Q2|Q²)\b)/gi;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.includes("\t") || line.includes("|")) continue;
    if (!/\bAVE\b|average\s+variance\s+extracted/i.test(line)) continue;
    if (!/\bCR\b|composite\s+reliability|construct\s+reliability/i.test(line)) continue;
    if (/\bC\.R\.|critical\s+ratio/i.test(line)) continue;
    if (line.length > 160) continue;

    const tokens: Array<{ kind: "CR_EXP" | "CR_ABB" | "AVE" | "OTHER"; text: string }> = [];
    for (const m of line.matchAll(metricTokenRe)) {
      const tok = m[0];
      if (/^(?:composite|construct)\s+reliability$/i.test(tok)) tokens.push({ kind: "CR_EXP", text: tok });
      else if (tok === "CR") tokens.push({ kind: "CR_ABB", text: tok });
      else if (tok === "AVE" || /^average\s+variance\s+extracted$/i.test(tok)) tokens.push({ kind: "AVE", text: tok });
      else tokens.push({ kind: "OTHER", text: tok });
    }
    const aveIdx = tokens.findIndex((t) => t.kind === "AVE");
    let crIdx = tokens.findIndex((t) => t.kind === "CR_EXP");
    const crWasAbbrev = crIdx === -1;
    if (crIdx === -1) crIdx = tokens.findIndex((t) => t.kind === "CR_ABB");
    if (aveIdx === -1 || crIdx === -1 || tokens.length < 2 || tokens.length > 10) continue;

    const ctx = lines.slice(Math.max(0, i - 10), Math.min(lines.length, i + 10)).join(" ");
    if (!CFA_CR_AVE_CONTEXT_CUE.test(ctx)) continue;

    const kCols = tokens.length;
    const rowRe = /^(.+?)\s+((?:-?\d+(?:\.\d+)?(?:\s+|$)){2,10})$/;
    const parsed: Array<{
      label: string;
      cr: { value: number; rawNum: string };
      ave: { value: number; rawNum: string };
      line: string;
    }> = [];
    let invalidCol = false;
    for (let r = i + 1; r < Math.min(lines.length, i + 35); r++) {
      const rl = (lines[r] ?? "").trim();
      if (!rl) break;
      if (rl.includes("\t") || rl.includes("|")) break;
      const rm = rl.match(rowRe);
      if (!rm?.[1] || !rm[2]) {
        if (parsed.length >= 2) break;
        continue;
      }
      const label = rm[1].trim();
      if (crWasAbbrev && /^CR$/i.test(label)) {
        invalidCol = true;
        break;
      }
      const nums = rm[2].trim().split(/\s+/);
      if (nums.length !== kCols) continue;
      const cr = parseNumericCell(nums[crIdx] ?? "");
      const ave = parseNumericCell(nums[aveIdx] ?? "");
      if (!cr || !ave) continue;
      if (cr.value > 1.05 || cr.value < 0 || ave.value > 1.05 || ave.value < 0) {
        invalidCol = true;
        break;
      }
      parsed.push({ label, cr, ave, line: rl });
    }
    if (invalidCol || parsed.length < 2) continue;
    for (const row of parsed) {
      emitCrLtAve(row.label, row.cr.value, row.cr.rawNum, row.ave.value, row.ave.rawNum, row.line);
    }
  }

  return findings;
}

function scanTableRmseaBracketCi(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!/\bRMSEA\b/i.test(text)) return findings;
  const lines = text.split(/\r?\n/);
  const seen = new Set<string>();

  const headerHasRmseaCiRe = /\bRMSEA\b/i;
  const rowPtCiRe =
    /(?<![\d.])(0?\.\d{2,4})\s*\[\s*(0?\.\d{2,4})\s*[,;–—-]\s*(0?\.\d{2,4})\s*\]/g;

  let activeRmseaTableLines = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (!trimmed) {
      if (activeRmseaTableLines > 0) activeRmseaTableLines--;
      continue;
    }
    if (
      headerHasRmseaCiRe.test(trimmed) &&
      (/\b(?:CFI|TLI|SRMR|df|χ|chi|CI)\b/i.test(trimmed) || /\bRMSEA\s+(?:90%?\s*)?CI\b/i.test(trimmed)) &&
      !/\bRMSEA\s*[:=]\s*0?\.\d/i.test(trimmed)
    ) {
      activeRmseaTableLines = 35;
      continue;
    }
    if (/^Note\s*[.:]/i.test(trimmed) || /^Table\s+\d+/i.test(trimmed)) {
      activeRmseaTableLines = 0;
      continue;
    }
    if (activeRmseaTableLines <= 0) continue;
    activeRmseaTableLines--;

    // Skip lines that are clearly delta-only comparison lines without RMSEA CI
    if (/^(?:Δ|delta)\s*RMSEA\b/i.test(trimmed)) continue;

    for (const m of trimmed.matchAll(rowPtCiRe)) {
      const ptRaw = m[1];
      const loRaw = m[2];
      const hiRaw = m[3];
      if (!ptRaw || !loRaw || !hiRaw) continue;
      const pt = Number(ptRaw);
      const lo = Number(loRaw);
      const hi = Number(hiRaw);
      if (!Number.isFinite(pt) || !Number.isFinite(lo) || !Number.isFinite(hi)) continue;
      if (pt < 0 || pt > 0.5 || lo < 0 || lo > 0.5 || hi < 0 || hi > 0.5) continue;
      const tol = 0.002 + halfUlp(ptRaw);
      const inverted = lo > hi + tol;
      const outside = pt < Math.min(lo, hi) - tol || pt > Math.max(lo, hi) + tol;
      if (!inverted && !outside) continue;

      const key = `tbl-rmsea-ci:${ptRaw}:${loRaw}:${hiRaw}`;
      if (seen.has(key)) continue;
      seen.add(key);

      findings.push({
        id: `sem-tbl-rmsea-ci-${findings.length + 1}`,
        detector: "sem_fit_algebra",
        label: inverted
          ? "Reported RMSEA confidence interval is inverted (lower bound > upper bound)"
          : "Reported RMSEA lies outside its own confidence interval in SEM table",
        severity: "CRITICAL",
        excerpt: trimmed.slice(0, 180),
        reported: `RMSEA = ${ptRaw}, CI [${loRaw}, ${hiRaw}]`,
        computed: `Confidence interval must satisfy lower ≤ RMSEA ≤ upper (lo ≤ ${ptRaw} ≤ hi)`,
        explanation: inverted
          ? `In this SEM fit table row, the reported RMSEA confidence interval [${loRaw}, ${hiRaw}] has its lower bound (${loRaw}) exceeding its upper bound (${hiRaw})${outside ? ` and excludes the point estimate ${ptRaw}` : ""}, which is mathematically impossible.`
          : `In this SEM fit table row, the reported RMSEA point estimate (${ptRaw}) falls strictly outside its own confidence interval [${loRaw}, ${hiRaw}], which is mathematically impossible.`,
        assumption:
          "Applies when the bracketed interval immediately following RMSEA in an SEM fit table is its confidence interval.",
      });
    }
  }

  return findings;
}

function extractSubsampleTag(label: string): string {
  const low = label.toLowerCase();
  const patterns: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
    [/\b(1st|first|2nd|second|3rd|third)\b/i, (m) => `ord:${(m[1] ?? "").toLowerCase().replace("first", "1st").replace("second", "2nd").replace("third", "3rd")}`],
    [/\b(sample|subsample|study|wave|cohort|group|time)\s*([1-9ab])\b/i, (m) => `${(m[1] ?? "").toLowerCase()}:${(m[2] ?? "").toLowerCase()}`],
    [/\b(t[1-4]|w[1-4])\b/i, (m) => `tw:${(m[1] ?? "").toLowerCase()}`],
    [/\b(male|female|men|women|boys?|girls?|sona|mturk|train(?:ing)?|test(?:ing)?|validation|discovery|replication)\b/i, (m) => `grp:${(m[1] ?? "").toLowerCase()}`],
  ];
  const tags: string[] = [];
  for (const [re, fmt] of patterns) {
    const m = low.match(re);
    if (m) tags.push(fmt(m));
  }
  return tags.join("|");
}

function scanSameSampleRmseaMonotonicity(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!SEM_CONTEXT_CUE.test(text) || !/\bRMSEA\b/i.test(text)) return findings;

  // Normalize wrapped "c hi -\nsquare" / "χ\n2" PDF table headers conservatively
  const norm = text
    .replace(/\bc\s*hi\s*-\s*\r?\n\s*square\b/gi, "chi-square")
    .replace(/\bc\s*hi\s*-\s*square\b/gi, "chi-square")
    .replace(/([χΧ])\s*\r?\n\s*2\b/g, "χ²");

  const lines = norm.split(/\r?\n/);
  const seen = new Set<string>();

  interface RmseaMonoRow {
    label: string;
    tag: string;
    chi2: number;
    chi2Raw: string;
    df: number;
    dfRaw: string;
    rmsea: number;
    rmseaRaw: string;
    rowLine: string;
  }

  const checkPanel = (panel: RmseaMonoRow[]) => {
    if (panel.length < 2) return;
    // Group by subsample tag so 1st subsample is never compared to 2nd subsample
    const byTag = new Map<string, RmseaMonoRow[]>();
    for (const r of panel) {
      const list = byTag.get(r.tag) ?? [];
      list.push(r);
      byTag.set(r.tag, list);
    }
    for (const group of byTag.values()) {
      if (group.length < 2) continue;
      for (let a = 0; a < group.length; a++) {
        const ra = group[a];
        if (!ra) continue;
        for (let b = 0; b < group.length; b++) {
          if (a === b) continue;
          const rb = group[b];
          if (!rb) continue;
          // Skip multi-group invariance transitions where group count changes
          if (/\b(?:configural|metric|scalar|strict|invariance)\b/i.test(ra.label) !== /\b(?:configural|metric|scalar|strict|invariance)\b/i.test(rb.label)) {
            continue;
          }
          // Same-item-set guard: df ratio <= 1.25
          const dfRatio = Math.max(ra.df, rb.df) / Math.max(1, Math.min(ra.df, rb.df));
          if (dfRatio > 1.25) continue;
          // Exact monotonicity law: if chi2_A > chi2_B AND df_A <= df_B on the same sample,
          // then (chi2_A - df_A)/df_A > (chi2_B - df_B)/df_B, so RMSEA_A MUST exceed RMSEA_B
          // under EVERY estimator (ML, MLM, MLR, WLSMV).
          if (
            ra.chi2 > rb.chi2 + Math.max(15, 0.03 * rb.chi2) &&
            ra.df <= rb.df &&
            ra.rmsea < rb.rmsea - 0.004 &&
            ra.chi2 > ra.df &&
            rb.chi2 > rb.df
          ) {
            const key = `rmsea-mono:${ra.label}:${ra.chi2Raw}:${rb.label}:${rb.chi2Raw}`;
            if (seen.has(key)) continue;
            seen.add(key);

            const nImpliedB = 1 + (rb.chi2 - rb.df) / (rb.df * rb.rmsea * rb.rmsea);
            const expectedRmseaA = Math.sqrt((ra.chi2 - ra.df) / (ra.df * Math.max(1, nImpliedB - 1)));
            findings.push({
              id: `sem-rmsea-mono-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Reported RMSEA violates estimator-agnostic (χ², df) monotonicity on the same sample",
              severity: "HIGH",
              excerpt: `${ra.rowLine.trim().slice(0, 95)} || ${rb.rowLine.trim().slice(0, 95)}`,
              reported: `${ra.label} (χ²=${ra.chi2Raw}, df=${ra.dfRaw}, RMSEA=${ra.rmseaRaw}) vs ${rb.label} (χ²=${rb.chi2Raw}, df=${rb.dfRaw}, RMSEA=${rb.rmseaRaw})`,
              computed: `With χ²_A > χ²_B and df_A ≤ df_B on the same sample (N ≈ ${Math.round(nImpliedB)}), RMSEA_A must exceed ${rb.rmseaRaw} (implied RMSEA_A ≈ ${expectedRmseaA.toFixed(3)})`,
              explanation: `Because RMSEA = sqrt(max(0, (χ² − df) / (df·(N − 1)))) is strictly increasing in χ² and strictly decreasing in df under ML, MLM, MLR, and WLSMV alike, ${ra.label} (χ² = ${ra.chi2Raw}, df = ${ra.dfRaw}) cannot yield a lower RMSEA (${ra.rmseaRaw}) than ${rb.label} (χ² = ${rb.chi2Raw}, df = ${rb.dfRaw}, RMSEA = ${rb.rmseaRaw}) on the same sample. At the implied sample size N ≈ ${Math.round(nImpliedB)}, χ² = ${ra.chi2Raw} with df = ${ra.dfRaw} implies RMSEA ≈ ${expectedRmseaA.toFixed(3)}.`,
              assumption:
                "Applies when both models were fitted to the same sample (same N and number of groups) with RMSEA computed from the reported χ² and df.",
            });
            break; // One clear violation per offending row ra
          }
        }
      }
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const nextLine = lines[i + 1] ?? "";
    const combinedHdr = `${line.trim()} ${nextLine.trim()}`.replace(/\s+/g, " ");
    const captionCtx = lines.slice(Math.max(0, i - 5), i + 1).join(" ");
    if (
      /\b(?:simulation|monte\s+carlo|mean\s+model[- ]?fit|average\s+fit|meta[- ]?analysis)\b/i.test(
        captionCtx,
      )
    ) {
      continue;
    }

    // Match header containing chi2 + df + RMSEA (either on 1 line or wrapped across 2 lines)
    const isOneLineHdr =
      /(?:chi[- ]?square|χ²|χ2|\bX2\b|\bchi2\b)/i.test(line) &&
      /\bdf\b/i.test(line) &&
      /\bRMSEA\b/i.test(line) &&
      !/\bRMSEA\s*[:=]\s*0?\.\d/i.test(line);
    const isTwoLineHdr =
      !isOneLineHdr &&
      /^(?:chi[- ]?square|χ²|χ2|Model[s]?\s+chi[- ]?square)$/i.test(line.trim()) &&
      /\bdf\b/i.test(nextLine) &&
      /\bRMSEA\b/i.test(nextLine);
    if (!isOneLineHdr && !isTwoLineHdr) continue;

    const startRow = isTwoLineHdr ? i + 2 : i + 1;
    const hdrText = isTwoLineHdr ? combinedHdr : line.trim();
    const hdrLookahead = lines.slice(i, Math.min(lines.length, i + 4)).join(" ");
    const usesDelim = /[\t|]/.test(line);

    const panel: RmseaMonoRow[] = [];
    if (usesDelim) {
      const delim = line.includes("\t") ? "\t" : "|";
      const cells = line
        .split(delim)
        .map((c) => c.trim())
        .filter((c, idx, arr) => !(delim === "|" && (idx === 0 || idx === arr.length - 1) && c === ""));
      const chi2Idx = cells.findIndex((c) => /^(?:χ²|χ2|chi2|chi²|chi[- ]?square|x2|x²)$/i.test(c));
      const dfIdx = cells.findIndex((c) => /^df$/i.test(c));
      const rmseaIdx = cells.findIndex((c) => /^RMSEA$/i.test(c));
      if (chi2Idx < 0 || dfIdx < 0 || rmseaIdx < 0) continue;

      for (let r = startRow; r < Math.min(lines.length, startRow + 45); r++) {
        const rl = lines[r] ?? "";
        const rt = rl.trim();
        if (!rt || /^Note\s*[.:]/i.test(rt) || /^Table\s+\d+/i.test(rt)) break;
        if (/^\s*\|?\s*[-:]+\s*\|/.test(rl)) continue;
        if (!rl.includes(delim)) {
          if (rt.length <= 40 && !/\d+\.\d+/.test(rt)) {
            checkPanel(panel);
            panel.length = 0;
            continue;
          }
          break;
        }
        const rcells = rl
          .split(delim)
          .map((c) => c.trim())
          .filter((c, idx, arr) => !(delim === "|" && (idx === 0 || idx === arr.length - 1) && c === ""));
        if (rcells.length !== cells.length) continue;
        const cP = parseNumericCell(rcells[chi2Idx] ?? "");
        const dP = parseNumericCell(rcells[dfIdx] ?? "");
        const rP = parseNumericCell(rcells[rmseaIdx] ?? "");
        if (!cP || !dP || !rP) continue;
        if (!Number.isInteger(dP.value) || dP.value < 1 || dP.value > 50000) continue;
        if (rP.value <= 0.005 || rP.value >= 0.5) continue;
        const label = (rcells[0] || `Row ${r - startRow + 1}`).slice(0, 60);
        panel.push({
          label,
          tag: extractSubsampleTag(label),
          chi2: cP.value,
          chi2Raw: cP.rawNum,
          df: dP.value,
          dfRaw: dP.rawNum,
          rmsea: rP.value,
          rmseaRaw: rP.rawNum,
          rowLine: rl,
        });
      }
      checkPanel(panel);
    } else if (/\b(?:CFI|SRMR|TLI)\b/i.test(hdrLookahead)) {
      // Space-delimited SEM fit table where chi2 is immediately followed by integer df and RMSEA decimal
      // Pattern: "<label> <chi2> <df> <rmsea> ..." (or "<label> <chi2> <df> <cfi> <tli> <rmsea> ...")
      const rmseaAfterDf = /(?:chi[- ]?square|χ²|χ2|X2)\s+df\s+RMSEA\b/i.test(hdrText);
      const rmseaAfterCfiTli = /(?:chi[- ]?square|χ²|χ2|X2)\s+df\s+CFI\s+TLI\s+RMSEA\b/i.test(hdrText);
      if (!rmseaAfterDf && !rmseaAfterCfiTli) continue;

      const rowPattern = rmseaAfterDf
        ? /^(.+?)\s+(\d{2,6}(?:\.\d+)?)\s+(\d{1,5})\s+(0?\.\d{2,4})\b/
        : /^(.+?)\s+(\d{2,6}(?:\.\d+)?)\s+(\d{1,5})\s+0?\.\d{2,4}\s+0?\.\d{2,4}\s+(0?\.\d{2,4})\b/;

      let pendingLabel = "";
      for (let r = startRow; r < Math.min(lines.length, startRow + 45); r++) {
        const rl = lines[r] ?? "";
        const rt = rl.trim();
        if (!rt || /^Note\s*[.:]/i.test(rt) || /^Table\s+\d+/i.test(rt)) break;
        if (/^(?:\(90%\s*CI\)|CFI\s+SRMR|CFI\s+TLI|SRMR)$/i.test(rt)) continue;
        const m = rt.match(rowPattern);
        if (m?.[1] && m[2] && m[3] && m[4]) {
          const label = (pendingLabel ? `${pendingLabel} ${m[1]}` : m[1]).trim().slice(0, 60);
          pendingLabel = "";
          const chi2 = Number(m[2]);
          const df = Number(m[3]);
          const rmsea = Number(m[4]);
          if (Number.isFinite(chi2) && Number.isInteger(df) && df >= 1 && df <= 50000 && rmsea > 0.005 && rmsea < 0.5) {
            panel.push({
              label,
              tag: extractSubsampleTag(label),
              chi2,
              chi2Raw: m[2],
              df,
              dfRaw: m[3],
              rmsea,
              rmseaRaw: m[4],
              rowLine: `${label} ${rt}`,
            });
          }
        } else if (rt.length <= 35 && !/\d+\.\d+/.test(rt)) {
          // Could be wrapped first line of a row label (e.g. "M.2. 1st with" + "Modifications") or sub-panel header
          const nextRt = (lines[r + 1] ?? "").trim();
          if (/^\d{2,6}(?:\.\d+)?\s+\d{1,5}\s+0?\.\d{2,4}/.test(nextRt)) {
            pendingLabel = pendingLabel ? `${pendingLabel} ${rt}` : rt;
          } else if (nextRt.length <= 25 && !/\d+\.\d+/.test(nextRt)) {
            pendingLabel = pendingLabel ? `${pendingLabel} ${rt}` : rt;
          } else {
            checkPanel(panel);
            panel.length = 0;
            pendingLabel = "";
          }
        } else if (pendingLabel && /^(\d{2,6}(?:\.\d+)?)\s+(\d{1,5})\s+(0?\.\d{2,4})\b/.test(rt) && rmseaAfterDf) {
          const nm = rt.match(/^(\d{2,6}(?:\.\d+)?)\s+(\d{1,5})\s+(0?\.\d{2,4})\b/);
          if (nm?.[1] && nm[2] && nm[3]) {
            const label = pendingLabel.slice(0, 60);
            pendingLabel = "";
            const chi2 = Number(nm[1]);
            const df = Number(nm[2]);
            const rmsea = Number(nm[3]);
            if (Number.isFinite(chi2) && Number.isInteger(df) && df >= 1 && df <= 50000 && rmsea > 0.005 && rmsea < 0.5) {
              panel.push({
                label,
                tag: extractSubsampleTag(label),
                chi2,
                chi2Raw: nm[1],
                df,
                dfRaw: nm[2],
                rmsea,
                rmseaRaw: nm[3],
                rowLine: `${label} ${rt}`,
              });
            }
          }
        } else {
          pendingLabel = "";
        }
      }
      checkPanel(panel);
    }
  }

  return findings;
}

function scanSpaceDelimitedLpaSabicAndLmr(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!/\bAIC\b/i.test(text) || !/\bBIC\b/i.test(text)) return findings;
  const lines = text.split(/\r?\n/);
  const seen = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const hdrWindow = lines.slice(i, Math.min(lines.length, i + 4)).join(" ").replace(/\s+/g, " ");
    if (/[\t|]/.test(lines[i] ?? "")) continue;
    // Match space-delimited LPA/LCA header containing AIC, BIC, and Ad BIC / SABIC / Adjusted BIC
    const hasIcTriplet =
      /\bAIC\b/i.test(lines[i] ?? "") &&
      /\bBIC\b/i.test(lines[i] ?? "") &&
      /\b(?:Ad(?:j(?:usted)?)?\.?\s*BIC|SABIC|ABIC|SSA[- ]?BIC)\b/i.test(lines[i] ?? "");
    if (!hasIcTriplet) continue;
    if (!/\b(?:Entropy|VLMR|LMR|Lo[\s-]*Mendell|BLRT|Profile|Class|Group)\b/i.test(hdrWindow)) {
      continue;
    }

    // Rejoin PDF-wrapped single-cell numeric splits inside the table body:
    // e.g. "2 30906.3\n98\n31065.038 30963.401 ..." -> "2 30906.398 31065.038 30963.401 ..."
    const rows: Array<{
      k: string;
      aic: number;
      aicRaw: string;
      bic: number;
      bicRaw: string;
      sabic: number;
      sabicRaw: string;
      lmr: number | null;
      lmrRaw: string | null;
      rawLine: string;
    }> = [];

    let r = i + 1;
    // Skip continuation lines of wrapped header (non-numeric lines before first class row)
    while (r < Math.min(lines.length, i + 8)) {
      const t = (lines[r] ?? "").trim();
      if (/^\d+\s+\d{3,7}\./.test(t)) break;
      r++;
    }

    while (r < Math.min(lines.length, i + 50)) {
      let cur = (lines[r] ?? "").trim();
      if (!cur || /^(?:Note|AIC\s*=|Table\s+\d+)/i.test(cur)) break;
      if (/^\d+\s+\d{3,7}\.\d{1,2}$/.test(cur) && r + 2 < lines.length) {
        const l1 = (lines[r + 1] ?? "").trim();
        const l2 = (lines[r + 2] ?? "").trim();
        if (/^\d{1,3}$/.test(l1) && /^\d{3,7}\.\d+/.test(l2)) {
          cur = `${cur}${l1} ${l2}`;
          r += 2;
        }
      }
      const m = cur.match(
        /^(\d{1,2})\s+(-?\d{3,8}(?:\.\d+)?)\s+(-?\d{3,8}(?:\.\d+)?)\s+(-?\d{3,8}(?:\.\d+)?)(.*)$/,
      );
      if (m?.[1] && m[2] && m[3] && m[4]) {
        const aic = Number(m[2]);
        const bic = Number(m[3]);
        const sabic = Number(m[4]);
        const rest = (m[5] ?? "").trim();
        // Optional LMR test statistic after Entropy + VLMR H0 + p-value:
        // e.g. ".976 -14675.01 .88 -73.318 .88" -> 4th token is LMR (-73.318)
        let lmr: number | null = null;
        let lmrRaw: string | null = null;
        const restToks = rest.replace(/-\s+(\d)/g, "-$1").split(/\s+/);
        if (restToks.length >= 5) {
          const ent = Number(restToks[0]);
          const p1 = Number(restToks[2]);
          const lmrCand = Number(restToks[3]);
          const p2 = Number(restToks[4]);
          if (
            Number.isFinite(ent) && ent >= 0 && ent <= 1.0 &&
            Number.isFinite(p1) && p1 >= 0 && p1 <= 1.0 &&
            Number.isFinite(p2) && p2 >= 0 && p2 <= 1.0 &&
            Number.isFinite(lmrCand)
          ) {
            lmr = lmrCand;
            lmrRaw = restToks[3] ?? null;
          }
        }
        if (Number.isFinite(aic) && Number.isFinite(bic) && Number.isFinite(sabic)) {
          rows.push({
            k: m[1],
            aic,
            aicRaw: m[2],
            bic,
            bicRaw: m[3],
            sabic,
            sabicRaw: m[4],
            lmr,
            lmrRaw,
            rawLine: cur,
          });
        }
      }
      r++;
    }

    if (rows.length < 3) continue;
    const validSabicRows = rows.filter((x) => x.bic - x.aic >= 10 && x.sabic < x.bic - 1.0).length;
    if (validSabicRows >= 2) {
      for (const row of rows) {
        if (row.bic - row.aic >= 5 && row.sabic >= row.bic - 0.05) {
          const key = `space-lpa-sabic:${row.k}:${row.bicRaw}:${row.sabicRaw}`;
          if (seen.has(key)) continue;
          seen.add(key);
          findings.push({
            id: `sem-lpa-sabic-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Reported Adjusted BIC (SABIC) is not smaller than BIC in mixture fit table",
            severity: "HIGH",
            excerpt: row.rawLine.slice(0, 180),
            reported: `${row.k}-profile/class row: AIC = ${row.aicRaw}, BIC = ${row.bicRaw}, Adjusted BIC = ${row.sabicRaw}`,
            computed: "SABIC = -2lnL + k·ln((N+2)/24) < BIC strictly for every sample size N ≥ 1 and k ≥ 1",
            explanation: `For the ${row.k}-class row, reported Adjusted BIC (${row.sabicRaw}) is ≥ BIC (${row.bicRaw}) even though ${validSabicRows} sibling class rows satisfy SABIC < BIC. Because (N+2)/24 < N for all N ≥ 1, sample-size-adjusted BIC must be strictly smaller than Schwarz BIC (indicating a copy-paste or transcription error between the BIC and Adjusted BIC columns).`,
            assumption:
              "Assumes Adjusted BIC denotes Sclove's sample-size-adjusted BIC paired with Schwarz BIC on the same mixture model and sample.",
          });
        }
      }
    }

    const posLmrRows = rows.filter((x) => x.lmr !== null && x.lmr >= 20).length;
    if (posLmrRows >= 2) {
      for (const row of rows) {
        if (row.lmr !== null && row.lmr < -5.0 && row.lmrRaw) {
          const key = `space-lpa-neg-lmr:${row.k}:${row.lmrRaw}`;
          if (seen.has(key)) continue;
          seen.add(key);
          findings.push({
            id: `sem-lpa-neg-lmr-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: "Negative Lo-Mendell-Rubin (LMR) likelihood-ratio statistic indicates local maximum",
            severity: "HIGH",
            excerpt: row.rawLine.slice(0, 180),
            reported: `${row.k}-profile/class row: LMR = ${row.lmrRaw}`,
            computed: "LMR adjusted 2ΔLL ≥ 0 for any globally converged K-class model nesting the (K−1)-class solution",
            explanation: `For the ${row.k}-class row, the reported Lo-Mendell-Rubin likelihood-ratio test statistic is negative (${row.lmrRaw}) alongside ${posLmrRows} sibling rows with positive LMR statistics. Because adding a latent class strictly nests the (K−1)-class model, a negative 2ΔLL/LMR statistic implies the K-class solution converged to a suboptimal local maximum with lower log-likelihood than the (K−1)-class solution.`,
            assumption:
              "Applies when the LMR column reports the Mplus Lo-Mendell-Rubin adjusted 2×log-likelihood difference test.",
          });
        }
      }
    }
  }

  return findings;
}

export function scanSemFitIndices(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 10) return [];
  return [
    ...scanImpossibleSemBounds(text),
    ...scanRmseaOutsideCi(text),
    ...scanTableRmseaBracketCi(text),
    ...scanRmseaReplay(text),
    ...scanCrossBlockSemFitAndBaselineSwap(text),
    ...scanSatorraBentlerScaledDiff(text),
    ...scanBartlettSphericityDf(text),
    ...scanSemFitTables(text),
    ...scanSameSampleRmseaMonotonicity(text),
    ...scanNestedCfaLadder(text),
    ...scanFornellLarckerMsvAsv(text),
    ...scanCfaCrLtAve(text),
    ...scanRobustNaiveChi2Diff(text),
    ...scanIcConsistency(text),
    ...scanSpaceDelimitedLpaSabicAndLmr(text),
    ...scanCrossVariableSetIcComparability(text),
    ...scanMplusMath(text),
  ];
}
