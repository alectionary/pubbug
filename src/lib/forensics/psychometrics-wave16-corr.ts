import type { AdvancedFinding } from "./advanced";
import { pFromT, pFromZ } from "./statcheck";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

interface ParsedPVal {
  op: "=" | "<" | ">" | "<=" | ">=";
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
}

function parseNum(raw: string): NumVal | null {
  const trimmed = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡a-c]+)?$/);
  if (!m?.[1]) return null;
  const numStr = m[1].replace(/^\+/, "");
  const val = Number(numStr);
  if (!Number.isFinite(val)) return null;
  const dot = numStr.indexOf(".");
  const decimals = dot === -1 ? 0 : numStr.length - dot - 1;
  return {
    val,
    raw: numStr,
    decimals,
    halfUlp: 0.5 * Math.pow(10, -decimals),
    isPercent: Boolean(m[2]),
  };
}

function parseLeadingNum(raw: string): NumVal | null {
  const direct = parseNum(raw);
  if (direct) return direct;
  const trimmed = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡]+)?\s*[[(,;]/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function parsePVal(raw: string): ParsedPVal | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/\s*[*†‡a-c]+$/, "")
    .trim();
  if (!cleaned) return null;
  const m = cleaned.match(/^(<=|>=|≤|≥|<|>|=)?\s*(0?\.\d+|1(?:\.0+)?)$/);
  if (!m?.[2]) return null;
  const opRaw = m[1] ?? "=";
  const op: ParsedPVal["op"] =
    opRaw === "≤" || opRaw === "<="
      ? "<="
      : opRaw === "≥" || opRaw === ">="
        ? ">="
        : opRaw === "<"
          ? "<"
          : opRaw === ">"
            ? ">"
            : "=";
  const numStr = m[2];
  const val = Number(numStr);
  if (!Number.isFinite(val) || val < 0 || val > 1) return null;
  const dot = numStr.indexOf(".");
  const decimals = dot === -1 ? 0 : numStr.length - dot - 1;
  return {
    op,
    val,
    raw: cleaned,
    decimals,
    halfUlp: 0.5 * Math.pow(10, -decimals),
  };
}

const NEEDS_NORM_RE = /[\u00a0\u2009\u202f\u2010-\u2014]/;

function normalizeText(text: string): string {
  if (!NEEDS_NORM_RE.test(text)) return text;
  return text
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-");
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 65);
  const end = Math.min(text.length, idx + len + 95);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

export function fisherAtanh(r: number): number {
  if (!Number.isFinite(r) || Math.abs(r) >= 1) return Number.NaN;
  return 0.5 * Math.log((1 + r) / (1 - r));
}

export function computeFisherZDiff(
  r1: number,
  n1: number,
  r2: number,
  n2: number,
  variant: "pearson" | "fieller" | "bonett_wright" = "pearson",
): number {
  if (
    !Number.isFinite(r1) ||
    !Number.isFinite(r2) ||
    !Number.isFinite(n1) ||
    !Number.isFinite(n2) ||
    Math.abs(r1) >= 1 ||
    Math.abs(r2) >= 1 ||
    n1 <= 3 ||
    n2 <= 3
  ) {
    return Number.NaN;
  }
  const z1 = fisherAtanh(r1);
  const z2 = fisherAtanh(r2);
  let v1 = 1 / (n1 - 3);
  let v2 = 1 / (n2 - 3);
  if (variant === "fieller") {
    v1 = 1.06 / (n1 - 3);
    v2 = 1.06 / (n2 - 3);
  } else if (variant === "bonett_wright") {
    v1 = (1 + (r1 * r1) / 2) / (n1 - 3);
    v2 = (1 + (r2 * r2) / 2) / (n2 - 3);
  }
  const se = Math.sqrt(v1 + v2);
  if (!Number.isFinite(se) || se <= 0) return Number.NaN;
  return (z1 - z2) / se;
}

export function computeFisherRCi(
  r: number,
  n: number,
  zCrit = 1.959963984540054,
  variant: "pearson" | "fieller" | "bonett_wright" = "pearson",
): { lo: number; hi: number } | null {
  if (
    !Number.isFinite(r) ||
    !Number.isFinite(n) ||
    !Number.isFinite(zCrit) ||
    Math.abs(r) >= 1 ||
    n <= 3 ||
    zCrit <= 0
  ) {
    return null;
  }
  const zr = fisherAtanh(r);
  const mult =
    variant === "fieller"
      ? 1.06
      : variant === "bonett_wright"
        ? 1 + (r * r) / 2
        : 1;
  const se = Math.sqrt(mult / (n - 3));
  return {
    lo: Math.tanh(zr - zCrit * se),
    hi: Math.tanh(zr + zCrit * se),
  };
}

export function computeCorrelationDet3(
  r12: number,
  r13: number,
  r23: number,
): number {
  if (
    !Number.isFinite(r12) ||
    !Number.isFinite(r13) ||
    !Number.isFinite(r23)
  ) {
    return Number.NaN;
  }
  return 1 - r12 * r12 - r13 * r13 - r23 * r23 + 2 * r12 * r13 * r23;
}

export function computeCorrelationTriangleBounds(
  r12: number,
  r23: number,
): { lo: number; hi: number } | null {
  if (
    !Number.isFinite(r12) ||
    !Number.isFinite(r23) ||
    Math.abs(r12) > 1 ||
    Math.abs(r23) > 1
  ) {
    return null;
  }
  const center = r12 * r23;
  const spread = Math.sqrt(
    Math.max(0, (1 - r12 * r12) * (1 - r23 * r23)),
  );
  return {
    lo: Math.max(-1, center - spread),
    hi: Math.min(1, center + spread),
  };
}

export function computeSteigerZ(
  r12: number,
  r13: number,
  r23: number,
  n: number,
): number {
  if (
    !Number.isFinite(r12) ||
    !Number.isFinite(r13) ||
    !Number.isFinite(r23) ||
    !Number.isFinite(n) ||
    Math.abs(r12) >= 1 ||
    Math.abs(r13) >= 1 ||
    Math.abs(r23) >= 1 ||
    n <= 3
  ) {
    return Number.NaN;
  }
  if (computeCorrelationDet3(r12, r13, r23) <= 0) return Number.NaN;
  const z12 = fisherAtanh(r12);
  const z13 = fisherAtanh(r13);
  const rm = 0.5 * (r12 + r13);
  const rm2 = rm * rm;
  const psi = r23 * (1 - 2 * rm2) - 0.5 * rm2 * (1 - 2 * rm2 - r23 * r23);
  const denomBase = 1 - rm2;
  if (denomBase <= 0) return Number.NaN;
  const sBar = psi / (denomBase * denomBase);
  const varTerm = 2 * (1 - sBar);
  if (!Number.isFinite(varTerm) || varTerm <= 0) return Number.NaN;
  return (z12 - z13) * Math.sqrt((n - 3) / varTerm);
}

export function computeDunnClarkZ(
  r12: number,
  r13: number,
  r23: number,
  n: number,
): number {
  if (
    !Number.isFinite(r12) ||
    !Number.isFinite(r13) ||
    !Number.isFinite(r23) ||
    !Number.isFinite(n) ||
    Math.abs(r12) >= 1 ||
    Math.abs(r13) >= 1 ||
    Math.abs(r23) >= 1 ||
    n <= 3
  ) {
    return Number.NaN;
  }
  if (computeCorrelationDet3(r12, r13, r23) <= 0) return Number.NaN;
  const z12 = fisherAtanh(r12);
  const z13 = fisherAtanh(r13);
  const r12Sq = r12 * r12;
  const r13Sq = r13 * r13;
  const cov =
    (r23 * (1 - r12Sq - r13Sq) -
      0.5 * r12 * r13 * (1 - r12Sq - r13Sq - r23 * r23)) /
    ((1 - r12Sq) * (1 - r13Sq));
  const varTerm = 2 * (1 - cov);
  if (!Number.isFinite(varTerm) || varTerm <= 0) return Number.NaN;
  return (z12 - z13) * Math.sqrt((n - 3) / varTerm);
}

export function computeMengRosenthalRubinZ(
  r12: number,
  r13: number,
  r23: number,
  n: number,
): number {
  if (
    !Number.isFinite(r12) ||
    !Number.isFinite(r13) ||
    !Number.isFinite(r23) ||
    !Number.isFinite(n) ||
    Math.abs(r12) >= 1 ||
    Math.abs(r13) >= 1 ||
    Math.abs(r23) >= 1 ||
    n <= 3
  ) {
    return Number.NaN;
  }
  if (computeCorrelationDet3(r12, r13, r23) <= 0) return Number.NaN;
  const z12 = fisherAtanh(r12);
  const z13 = fisherAtanh(r13);
  const r2Bar = 0.5 * (r12 * r12 + r13 * r13);
  const oneMinusR2 = 1 - r2Bar;
  if (oneMinusR2 <= 0) return Number.NaN;
  const fRaw = (1 - r23) / (2 * oneMinusR2);
  const f = Math.min(1, fRaw);
  const h = (1 - f * r2Bar) / oneMinusR2;
  const varTerm = 2 * (1 - r23) * h;
  if (!Number.isFinite(varTerm) || varTerm <= 0) return Number.NaN;
  return (z12 - z13) * Math.sqrt((n - 3) / varTerm);
}

export function computeWilliamsT(
  r12: number,
  r13: number,
  r23: number,
  n: number,
): number {
  if (
    !Number.isFinite(r12) ||
    !Number.isFinite(r13) ||
    !Number.isFinite(r23) ||
    !Number.isFinite(n) ||
    Math.abs(r12) >= 1 ||
    Math.abs(r13) >= 1 ||
    Math.abs(r23) >= 1 ||
    n <= 3
  ) {
    return Number.NaN;
  }
  const det = computeCorrelationDet3(r12, r13, r23);
  if (!Number.isFinite(det) || det <= 0) return Number.NaN;
  const rm = 0.5 * (r12 + r13);
  const denom =
    2 * ((n - 1) / (n - 3)) * det +
    rm * rm * Math.pow(1 - r23, 3);
  if (!Number.isFinite(denom) || denom <= 0) return Number.NaN;
  return (r12 - r13) * Math.sqrt(((n - 1) * (1 + r23)) / denom);
}

export function computeHotellingT(
  r12: number,
  r13: number,
  r23: number,
  n: number,
): number {
  if (
    !Number.isFinite(r12) ||
    !Number.isFinite(r13) ||
    !Number.isFinite(r23) ||
    !Number.isFinite(n) ||
    Math.abs(r12) >= 1 ||
    Math.abs(r13) >= 1 ||
    Math.abs(r23) >= 1 ||
    n <= 3
  ) {
    return Number.NaN;
  }
  const det = computeCorrelationDet3(r12, r13, r23);
  if (!Number.isFinite(det) || det <= 0) return Number.NaN;
  return (r12 - r13) * Math.sqrt(((n - 3) * (1 + r23)) / (2 * det));
}

function pBandMatches(
  pMin: number,
  pMax: number,
  rep: ParsedPVal,
  allowOneTailed: boolean,
  extraSlack = 0.015,
): boolean {
  const checkSingle = (lo: number, hi: number): boolean => {
    const tol = rep.halfUlp + extraSlack;
    if (rep.op === "=") {
      return rep.val >= lo - tol && rep.val <= hi + tol;
    }
    if (rep.op === "<" || rep.op === "<=") {
      return lo <= rep.val + extraSlack;
    }
    return hi >= rep.val - extraSlack;
  };
  if (checkSingle(pMin, pMax)) return true;
  if (allowOneTailed && checkSingle(pMin * 0.5, pMax * 0.5)) return true;
  return false;
}

function isDecisionMismatch(
  pMin: number,
  pMax: number,
  rep: ParsedPVal,
  allowOneTailed: boolean,
): boolean {
  const effectiveMin = allowOneTailed ? pMin * 0.5 : pMin;
  const effectiveMax = pMax;
  const repSig =
    rep.op === "="
      ? rep.val + rep.halfUlp < 0.05
      : (rep.op === "<" && rep.val <= 0.05) ||
        (rep.op === "<=" && rep.val < 0.05);
  const repNonSig =
    rep.op === "="
      ? rep.val - rep.halfUlp >= 0.05
      : (rep.op === ">" || rep.op === ">=") && rep.val >= 0.05;
  const trueSig = effectiveMax + 1e-6 < 0.05;
  const trueNonSig = effectiveMin - 1e-6 >= 0.05;
  return (repSig && trueNonSig) || (repNonSig && trueSig);
}

const ADJUSTED_P_CUE =
  /\b(?:bonferroni|holm|hochberg|benjamini|fdr|false\s+discovery|q[- ]?value|adjusted\s+p|p[- ]?adj|padj|corrected\s+p|bh[- ]?corrected|permutation\s+p|empirical\s+p|bootstrap(?:ped)?\s+p)\b/i;

const ONE_TAILED_CUE =
  /\b(?:one[- ]?tailed|one[- ]?sided|1[- ]?tailed|1[- ]?sided|directional\s+(?:test|hypothesis))\b/i;

const SPEARMAN_CUE = /\b(?:spearman|rank[- ]?order|rho)\b|ρ/i;

const PARTIAL_OR_META_CUE =
  /\b(?:partial\s+(?:pearson|spearman|correlation|r\b|ρ)|semi[- ]?partial|meta[- ]?analy|pooled\s+(?:r|correlation|fisher)|random[- ]?effects|fixed[- ]?effects|multilevel|hierarchical|nested|clustered|weighted\s+correlation|complex\s+survey|design\s+effect|svy|imput(?:ed|ation)|bayesian|credible)\b/i;

const NON_PARAMETRIC_CI_CUE =
  /\b(?:bootstrap(?:ped)?|boot\s*ci|bca|bias[- ]?corrected|percentile\s+(?:ci|interval)|jackknife|monte\s+carlo|bayesian|credible|cri|hdi|hpd|posterior|profile[- ]?likelihood|permutation|meta[- ]?analy|pooled|random[- ]?effects|fixed[- ]?effects|partial\s+(?:correlation|pearson|spearman)|semi[- ]?partial|weighted|complex\s+survey|multilevel|clustered|intraclass|\bicc\b|concordance|\bccc\b|lin['’]?s|polychoric|tetrachoric|canonical|multiple\s+r\b|adjusted\s+r|shrank|shrunk|disattenuat|corrected\s+for\s+attenuation)\b/i;

const CI_PAIR_RE =
  /(?:(90|95|99)%\s*(?:CI|confidence\s+interval)\s*(?:=|:|of)?\s*)?[[(]\s*([+-−–—‐‑]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:,|;|\bto\b|–|—|\s-\s|(?<=\d)-(?=-?\d))\s*([+-−–—‐‑]?(?:\d+(?:\.\d+)?|\.\d+))\s*[\])]/i;

function zCritForLevel(levelRaw: string | undefined): number {
  if (levelRaw === "90") return 1.6448536269514722;
  if (levelRaw === "99") return 2.5758293035489004;
  return 1.959963984540054;
}

function parseCiRangeCell(
  cell: string,
): { lo: NumVal; hi: NumVal; level: string | undefined } | null {
  const cleaned = cell.trim();
  const m = cleaned.match(CI_PAIR_RE);
  if (m?.[2] && m[3]) {
    const lo = parseNum(m[2]);
    const hi = parseNum(m[3]);
    if (lo && hi) return { lo, hi, level: m[1] };
  }
  const bare = cleaned.match(
    /^([+-−–—‐‑]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:,|;|\bto\b|–|—|\s-\s|(?<=\d)-(?=-?\d))\s*([+-−–—‐‑]?(?:\d+(?:\.\d+)?|\.\d+))$/,
  );
  if (bare?.[1] && bare[2]) {
    const lo = parseNum(bare[1]);
    const hi = parseNum(bare[2]);
    if (lo && hi) return { lo, hi, level: undefined };
  }
  return null;
}

function fisherZBox(
  r1: NumVal,
  n1: number,
  r2: NumVal,
  n2: number,
  isSpearman: boolean,
): { minAbsZ: number; maxAbsZ: number; exactZ: number; minP: number; maxP: number } | null {
  const r1Lo = Math.max(-0.9995, r1.val - r1.halfUlp);
  const r1Hi = Math.min(0.9995, r1.val + r1.halfUlp);
  const r2Lo = Math.max(-0.9995, r2.val - r2.halfUlp);
  const r2Hi = Math.min(0.9995, r2.val + r2.halfUlp);
  const variants: Array<"pearson" | "fieller" | "bonett_wright"> = isSpearman
    ? ["pearson", "fieller", "bonett_wright"]
    : ["pearson"];
  const zs: number[] = [];
  for (const v of variants) {
    for (const a of [r1Lo, r1.val, r1Hi]) {
      for (const b of [r2Lo, r2.val, r2Hi]) {
        const z = computeFisherZDiff(a, n1, b, n2, v);
        if (Number.isFinite(z)) zs.push(z);
      }
    }
  }
  const exactZ = computeFisherZDiff(r1.val, n1, r2.val, n2, "pearson");
  if (zs.length === 0 || !Number.isFinite(exactZ)) return null;
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const minAbsZ = minZ <= 0 && maxZ >= 0 ? 0 : Math.min(Math.abs(minZ), Math.abs(maxZ));
  const maxAbsZ = Math.max(Math.abs(minZ), Math.abs(maxZ));
  const minP = pFromZ(maxAbsZ);
  const maxP = pFromZ(minAbsZ);
  if (!Number.isFinite(minP) || !Number.isFinite(maxP)) return null;
  return { minAbsZ, maxAbsZ, exactZ, minP, maxP };
}

export function scanFisherRDiff(
  text: string,
  preNorm?: string,
  preLines?: string[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = preNorm ?? normalizeText(text);
  const lines = preLines ?? norm.split(/\r?\n/);

  const FISHER_TABLE_CUE =
    /\b(?:fisher['’]?s?\s*(?:r[- ]?to[- ]?z|z)|z[- ]?(?:diff|for\s+difference|comparison)|p\s+for\s+(?:difference|comparison)\s*\(\s*fisher)\b/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;

    const stackHead = line.match(
      /fisher['’]?s?\s*z\s*(?:test\s*)?(?:(?:=\s*([+-−–—]?\d+(?:\.\d+)?)\s*[,;]?\s*)?p\s*(<=|>=|≤|≥|<|>|=)\s*(0?\.\d+)|=\s*([+-−–—]?\d+(?:\.\d+)?))/i,
    );
    if (stackHead && i + 2 < lines.length) {
      const r1Cells = (lines[i + 1] ?? "").split("\t").map((c) => c.trim());
      const r2Cells = (lines[i + 2] ?? "").split("\t").map((c) => c.trim());
      if (r1Cells.length >= 3 && r2Cells.length >= 3) {
        const ctxBlock = lines
          .slice(Math.max(0, i - 6), Math.min(lines.length, i + 5))
          .join(" ");
        if (!PARTIAL_OR_META_CUE.test(ctxBlock) && !ADJUSTED_P_CUE.test(ctxBlock)) {
          const n1Num = parseNum(r1Cells[1] ?? "");
          const r1Num = parseLeadingNum(r1Cells[2] ?? "");
          const n2Num = parseNum(r2Cells[1] ?? "");
          const r2Num = parseLeadingNum(r2Cells[2] ?? "");
          if (
            n1Num &&
            n2Num &&
            r1Num &&
            r2Num &&
            Number.isInteger(n1Num.val) &&
            Number.isInteger(n2Num.val) &&
            n1Num.val >= 6 &&
            n2Num.val >= 6 &&
            Math.abs(r1Num.val) < 1 &&
            Math.abs(r2Num.val) < 1
          ) {
            const box = fisherZBox(
              r1Num,
              n1Num.val,
              r2Num,
              n2Num.val,
              SPEARMAN_CUE.test(ctxBlock),
            );
            const repZStr = stackHead[1] ?? stackHead[4];
            const repZ = repZStr ? parseNum(repZStr) : null;
            const repP =
              stackHead[2] && stackHead[3]
                ? parsePVal(`${stackHead[2]}${stackHead[3]}`)
                : null;
            const allowOne = ONE_TAILED_CUE.test(ctxBlock);
            if (box && repZ) {
              const absRep = Math.abs(repZ.val);
              const tol = Math.max(0.15, repZ.halfUlp + 0.05);
              if (absRep < box.minAbsZ - tol || absRep > box.maxAbsZ + tol) {
                const key = `fisher-stack-z:${r1Num.raw}:${n1Num.val}:${r2Num.raw}:${n2Num.val}:${repZ.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `psych-fisher-rdiff-${findings.length + 1}`,
                    detector: "psych_fisher_r_diff",
                    label: "Fisher's r-to-z test statistic contradicts subgroup correlations and sample sizes",
                    severity:
                      Math.abs(absRep - Math.abs(box.exactZ)) > 0.5
                        ? "CRITICAL"
                        : "HIGH",
                    excerpt: `${line.slice(0, 120)} || ${lines[i + 1]?.slice(0, 60)} || ${lines[i + 2]?.slice(0, 60)}`,
                    reported: `r₁ = ${r1Num.raw} (n₁ = ${n1Num.val}), r₂ = ${r2Num.raw} (n₂ = ${n2Num.val}), Fisher z = ${repZ.raw}`,
                    computed: `|Z| = ${Math.abs(box.exactZ).toFixed(3)} (rounding band [${box.minAbsZ.toFixed(3)}, ${box.maxAbsZ.toFixed(3)}], two-tailed p = ${pFromZ(Math.abs(box.exactZ)).toFixed(4)})`,
                    explanation: `Applying Fisher's independent r-to-z transformation to r₁ = ${r1Num.raw} (n₁ = ${n1Num.val}) and r₂ = ${r2Num.raw} (n₂ = ${n2Num.val}) yields |Z| = ${Math.abs(box.exactZ).toFixed(3)}, contradicting reported z = ${repZ.raw}.`,
                    assumption:
                      "Applies to independent-sample Fisher r-to-z comparisons with exact subgroup sample sizes.",
                  });
                }
              }
            } else if (box && repP && !pBandMatches(box.minP, box.maxP, repP, allowOne, 0.025)) {
              const decFlip = isDecisionMismatch(box.minP, box.maxP, repP, allowOne);
              const gap = Math.min(
                Math.abs(repP.val - box.minP),
                Math.abs(repP.val - box.maxP),
              );
              if (decFlip || gap > 0.05) {
                const key = `fisher-stack-p:${r1Num.raw}:${n1Num.val}:${r2Num.raw}:${n2Num.val}:${repP.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `psych-fisher-rdiff-${findings.length + 1}`,
                    detector: "psych_fisher_r_diff",
                    label: "Fisher's r-to-z comparison p-value contradicts subgroup correlations",
                    severity: decFlip ? "CRITICAL" : "HIGH",
                    excerpt: `${line.slice(0, 120)} || ${lines[i + 1]?.slice(0, 60)} || ${lines[i + 2]?.slice(0, 60)}`,
                    reported: `r₁ = ${r1Num.raw} (n₁ = ${n1Num.val}), r₂ = ${r2Num.raw} (n₂ = ${n2Num.val}), Fisher z p ${repP.op} ${repP.val}`,
                    computed: `Z = ${box.exactZ.toFixed(3)}, exact two-tailed p = ${pFromZ(Math.abs(box.exactZ)).toFixed(4)} (band [${box.minP.toFixed(4)}, ${box.maxP.toFixed(4)}])`,
                    explanation: `Comparing r₁ = ${r1Num.raw} (n₁ = ${n1Num.val}) and r₂ = ${r2Num.raw} (n₂ = ${n2Num.val}) via Fisher's r-to-z yields Z = ${box.exactZ.toFixed(3)} and two-tailed p = ${pFromZ(Math.abs(box.exactZ)).toFixed(4)}, contradicting reported p ${repP.op} ${repP.val}.`,
                    assumption:
                      "Applies to unadjusted two-sample Fisher r-to-z tests on independent subgroups.",
                  });
                }
              }
            }
          }
        }
      }
    }

    const hdr = line.split("\t").map((c) => c.trim());
    const captionCtx = lines
      .slice(Math.max(0, i - 5), i + 1)
      .join(" ");
    const hasFisherHdr = hdr.some((h) => FISHER_TABLE_CUE.test(h));
    if (!hasFisherHdr && !FISHER_TABLE_CUE.test(captionCtx)) continue;

    const zCol = hdr.findIndex((h) =>
      /^(?:fisher['’]?s?\s*z(?:[- ]?(?:score|stat(?:istic)?|val(?:ue)?|diff|test))?|z[- ]?(?:diff|score|stat(?:istic)?|val(?:ue)?|test)|z)$/i.test(
        h.replace(/\s*\([^)]*\)/g, "").trim(),
      ),
    );
    const pCol = hdr.findIndex((h, idx) => {
      if (idx === zCol) return false;
      return (
        /(?:p[- ]?(?:val(?:ue)?|for\s+diff|diff)|^p$)/i.test(
          h.replace(/\s*\([^)]*\)/g, "").trim(),
        ) && !/\b(?:adj|fdr|bonf|holm|q|interaction)\b/i.test(h)
      );
    });
    const rCols: Array<{ idx: number; n: number | null }> = [];
    for (let c = 0; c < hdr.length; c++) {
      if (c === zCol || c === pCol) continue;
      const hc = hdr[c] ?? "";
      if (
        /\b(?:r|r1|r2|r₁|r₂|rho|pearson|spearman|correlation)\b|ρ/i.test(hc) &&
        !/\b(?:p[- ]?val|fisher|diff|interaction|r2|r²|se|sd|mean|ci\s*only)\b/i.test(hc)
      ) {
        const nM = hc.match(/\b[nN]\s*=\s*(\d{1,6})\b/);
        rCols.push({ idx: c, n: nM?.[1] ? Number(nM[1]) : null });
      }
    }

    const tableRows: string[][] = [];
    const tableFootLines: string[] = [];
    for (let r = i + 1; r < Math.min(lines.length, i + 45); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) {
        if (rl.trim().length > 0) tableFootLines.push(rl);
        if (tableFootLines.length >= 3) break;
        continue;
      }
      if (tableFootLines.length > 0) break;
      tableRows.push(rl.split("\t").map((c) => c.trim()));
    }
    if (tableRows.length === 0) continue;

    const fullTableCtx = `${captionCtx} ${tableFootLines.join(" ")}`;
    const isSpearman = SPEARMAN_CUE.test(fullTableCtx);
    const allowOne = ONE_TAILED_CUE.test(fullTableCtx);
    const isPartialOrMeta = PARTIAL_OR_META_CUE.test(fullTableCtx);
    const isAdjP = ADJUSTED_P_CUE.test(fullTableCtx);

    const nCol1 = hdr.findIndex((h) => /^n[₁1]$/i.test(h));
    const nCol2 = hdr.findIndex((h) => /^n[₂2]$/i.test(h));
    let footN1: number | null = null;
    let footN2: number | null = null;
    const footNs = [...fullTableCtx.matchAll(/\b[nN]\s*=\s*(\d{1,6})\b/g)].map(
      (m) => Number(m[1]),
    );
    if (footNs.length === 2) {
      footN1 = footNs[0] ?? null;
      footN2 = footNs[1] ?? null;
    }

    for (const cells of tableRows) {
      const rowLabel = cells[0] ?? "Row";
      const zCell = zCol !== -1 ? parseNum(cells[zCol] ?? "") : null;
      const pCell = pCol !== -1 ? parsePVal(cells[pCol] ?? "") : null;

      if (
        rCols.length === 2 &&
        !isPartialOrMeta &&
        (zCell !== null || (pCell !== null && !isAdjP))
      ) {
        const c1 = rCols[0];
        const c2 = rCols[1];
        if (!c1 || !c2) continue;
        const r1 = parseLeadingNum(cells[c1.idx] ?? "");
        const r2 = parseLeadingNum(cells[c2.idx] ?? "");
        const n1 =
          (nCol1 !== -1 ? parseNum(cells[nCol1] ?? "")?.val ?? null : null) ??
          c1.n ??
          footN1;
        const n2 =
          (nCol2 !== -1 ? parseNum(cells[nCol2] ?? "")?.val ?? null : null) ??
          c2.n ??
          footN2;
        if (
          r1 &&
          r2 &&
          Math.abs(r1.val) < 1 &&
          Math.abs(r2.val) < 1 &&
          n1 !== null &&
          n2 !== null &&
          Number.isInteger(n1) &&
          Number.isInteger(n2) &&
          n1 >= 6 &&
          n2 >= 6
        ) {
          const box = fisherZBox(r1, n1, r2, n2, isSpearman);
          if (box && zCell) {
            const absRep = Math.abs(zCell.val);
            const tol = Math.max(0.15, zCell.halfUlp + 0.05);
            if (absRep < box.minAbsZ - tol || absRep > box.maxAbsZ + tol) {
              const key = `fisher-tbl-z:${rowLabel}:${r1.raw}:${r2.raw}:${zCell.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-fisher-rdiff-${findings.length + 1}`,
                  detector: "psych_fisher_r_diff",
                  label: `Fisher's r-to-z statistic contradicts group correlations (${rowLabel})`,
                  severity:
                    Math.abs(absRep - Math.abs(box.exactZ)) > 0.5
                      ? "CRITICAL"
                      : "HIGH",
                  excerpt: cells.join("\t").slice(0, 200),
                  reported: `${rowLabel}: r₁ = ${r1.raw} (n₁ = ${n1}), r₂ = ${r2.raw} (n₂ = ${n2}), Fisher z = ${zCell.raw}`,
                  computed: `|Z| = ${Math.abs(box.exactZ).toFixed(3)} (rounding band [${box.minAbsZ.toFixed(3)}, ${box.maxAbsZ.toFixed(3)}])`,
                  explanation: `Fisher's independent r-to-z test on r₁ = ${r1.raw} (n₁ = ${n1}) vs r₂ = ${r2.raw} (n₂ = ${n2}) yields |Z| = ${Math.abs(box.exactZ).toFixed(3)}, outside rounding tolerance of reported ${zCell.raw}.`,
                  assumption:
                    "Applies to independent two-sample Fisher r-to-z comparisons with exact group sample sizes.",
                });
              }
            }
          } else if (
            box &&
            pCell &&
            !isAdjP &&
            !pBandMatches(box.minP, box.maxP, pCell, allowOne, 0.025)
          ) {
            const decFlip = isDecisionMismatch(box.minP, box.maxP, pCell, allowOne);
            const gap = Math.min(
              Math.abs(pCell.val - box.minP),
              Math.abs(pCell.val - box.maxP),
            );
            if (decFlip || gap > 0.05) {
              const key = `fisher-tbl-rp:${rowLabel}:${r1.raw}:${r2.raw}:${pCell.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-fisher-rdiff-${findings.length + 1}`,
                  detector: "psych_fisher_r_diff",
                  label: `Fisher's r-to-z p-value contradicts group correlations (${rowLabel})`,
                  severity: decFlip ? "CRITICAL" : "HIGH",
                  excerpt: cells.join("\t").slice(0, 200),
                  reported: `${rowLabel}: r₁ = ${r1.raw} (n₁ = ${n1}), r₂ = ${r2.raw} (n₂ = ${n2}), p ${pCell.op} ${pCell.val}`,
                  computed: `Z = ${box.exactZ.toFixed(3)}, exact two-tailed p = ${pFromZ(Math.abs(box.exactZ)).toFixed(4)}`,
                  explanation: `Comparing r₁ = ${r1.raw} (n₁ = ${n1}) and r₂ = ${r2.raw} (n₂ = ${n2}) via Fisher's r-to-z gives Z = ${box.exactZ.toFixed(3)} (p = ${pFromZ(Math.abs(box.exactZ)).toFixed(4)}), contradicting reported p ${pCell.op} ${pCell.val}.`,
                  assumption:
                    "Applies to unadjusted independent two-sample Fisher r-to-z comparisons.",
                });
              }
            }
          }
        }
      }

      if (
        zCell !== null &&
        pCell !== null &&
        !isAdjP &&
        (rCols.length >= 2 || /\b(?:diff|comparison|test)\b/i.test(hdr[zCol] ?? "") || /\b(?:diff|comparison|two\s+correlation)\b/i.test(fullTableCtx))
      ) {
        if (rCols.length === 1) {
          const singleCol = rCols[0];
          const singleR = singleCol ? parseLeadingNum(cells[singleCol.idx] ?? "") : null;
          if (singleR && Math.abs(singleR.val) < 1) {
            const atanhVal = fisherAtanh(singleR.val);
            if (Math.abs(zCell.val - atanhVal) <= 0.02) continue;
          }
        }
        const absZ = Math.abs(zCell.val);
        const pMin = pFromZ(absZ + zCell.halfUlp);
        const pMax = pFromZ(Math.max(0, absZ - zCell.halfUlp));
        const exactP = pFromZ(absZ);
        if (
          Number.isFinite(pMin) &&
          Number.isFinite(pMax) &&
          !pBandMatches(pMin, pMax, pCell, allowOne, 0.02)
        ) {
          const decFlip = isDecisionMismatch(pMin, pMax, pCell, allowOne);
          const gap = Math.min(Math.abs(pCell.val - pMin), Math.abs(pCell.val - pMax));
          if (decFlip || gap > 0.03) {
            const key = `fisher-tbl-zp:${rowLabel}:${zCell.raw}:${pCell.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-fisher-rdiff-${findings.length + 1}`,
                detector: "psych_fisher_r_diff",
                label: `Tabular Fisher's z contradicts reported p-value (${rowLabel})`,
                severity: decFlip ? "CRITICAL" : "HIGH",
                excerpt: cells.join("\t").slice(0, 200),
                reported: `${rowLabel}: Fisher z = ${zCell.raw}, p ${pCell.op} ${pCell.val}`,
                computed: `Two-tailed p = ${exactP.toFixed(4)} (rounding band [${pMin.toFixed(4)}, ${pMax.toFixed(4)}])`,
                explanation: `A standard normal Fisher's z of ${zCell.raw} corresponds to two-tailed p = ${exactP.toFixed(4)}, contradicting printed p ${pCell.op} ${pCell.val}.`,
                assumption:
                  "Applies to unadjusted two-tailed normal p-values derived from Fisher's z test statistic.",
              });
            }
          }
        }
      }
    }
  }

  const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
  for (const sent of sentences) {
    if (sent.length < 25 || sent.length > 900) continue;
    if (!/\bfisher['’]?s?\s*(?:r[- ]?to[- ]?z|z)\b/i.test(sent)) continue;
    if (/\b(?:steiger|meng|williams|hotelling|dependent\s+correlation|overlapping)\b/i.test(sent)) continue;
    if (PARTIAL_OR_META_CUE.test(sent) || ADJUSTED_P_CUE.test(sent)) continue;

    const rWithDf = [
      ...sent.matchAll(
        /\b(?:r|ρ|rho)\s*\(\s*(\d{1,5})\s*\)\s*=\s*([+-−–—]?(?:0?\.\d+|1\.0+))/gi,
      ),
    ];
    let r1: NumVal | null = null;
    let n1: number | null = null;
    let r2: NumVal | null = null;
    let n2: number | null = null;

    if (rWithDf.length === 2) {
      const df1 = Number(rWithDf[0]?.[1]);
      const df2 = Number(rWithDf[1]?.[1]);
      r1 = parseNum(rWithDf[0]?.[2] ?? "");
      r2 = parseNum(rWithDf[1]?.[2] ?? "");
      if (Number.isInteger(df1) && Number.isInteger(df2)) {
        n1 = df1 + 2;
        n2 = df2 + 2;
      }
    } else {
      const pairedRN = [
        ...sent.matchAll(
          /\(\s*(?:(?:r|ρ|rho)\s*=\s*([+-−–—]?0?\.\d+)[^()]{0,35}?\b[nN]\s*=\s*(\d{1,5})|\b[nN]\s*=\s*(\d{1,5})[^()]{0,35}?(?:r|ρ|rho)\s*=\s*([+-−–—]?0?\.\d+))\s*\)/gi,
        ),
      ];
      if (pairedRN.length === 2) {
        r1 = parseNum(pairedRN[0]?.[1] ?? pairedRN[0]?.[4] ?? "");
        n1 = Number(pairedRN[0]?.[2] ?? pairedRN[0]?.[3]);
        r2 = parseNum(pairedRN[1]?.[1] ?? pairedRN[1]?.[4] ?? "");
        n2 = Number(pairedRN[1]?.[2] ?? pairedRN[1]?.[3]);
      }
    }

    if (
      r1 &&
      r2 &&
      n1 !== null &&
      n2 !== null &&
      n1 >= 6 &&
      n2 >= 6 &&
      Math.abs(r1.val) < 1 &&
      Math.abs(r2.val) < 1
    ) {
      const zMatch = sent.match(
        /\b(?:fisher['’]?s?\s*(?:r[- ]?to[- ]?z\s*)?)?z\s*=\s*([+-−–—]?\d+(?:\.\d+)?)/i,
      );
      const repZ = zMatch?.[1] ? parseNum(zMatch[1]) : null;
      if (repZ) {
        const isSp = SPEARMAN_CUE.test(sent);
        const boxA = fisherZBox(r1, n1, r2, n2, isSp);
        const boxB =
          rWithDf.length === 2
            ? fisherZBox(r1, n1 - 2, r2, n2 - 2, isSp)
            : null;
        if (boxA) {
          const minAbs = boxB ? Math.min(boxA.minAbsZ, boxB.minAbsZ) : boxA.minAbsZ;
          const maxAbs = boxB ? Math.max(boxA.maxAbsZ, boxB.maxAbsZ) : boxA.maxAbsZ;
          const absRep = Math.abs(repZ.val);
          const tol = Math.max(0.15, repZ.halfUlp + 0.05);
          if (absRep < minAbs - tol || absRep > maxAbs + tol) {
            const key = `fisher-prose-z:${r1.raw}:${n1}:${r2.raw}:${n2}:${repZ.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-fisher-rdiff-${findings.length + 1}`,
                detector: "psych_fisher_r_diff",
                label: "Prose Fisher's r-to-z statistic contradicts reported correlations and sample sizes",
                severity:
                  Math.abs(absRep - Math.abs(boxA.exactZ)) > 0.5
                    ? "CRITICAL"
                    : "HIGH",
                excerpt: sent.slice(0, 220),
                reported: `r₁ = ${r1.raw} (n₁ = ${n1}), r₂ = ${r2.raw} (n₂ = ${n2}), z = ${repZ.raw}`,
                computed: `|Z| = ${Math.abs(boxA.exactZ).toFixed(3)} (rounding band [${minAbs.toFixed(3)}, ${maxAbs.toFixed(3)}])`,
                explanation: `Fisher's independent r-to-z test on r₁ = ${r1.raw} (n₁ = ${n1}) and r₂ = ${r2.raw} (n₂ = ${n2}) yields |Z| = ${Math.abs(boxA.exactZ).toFixed(3)}, contradicting reported z = ${repZ.raw}.`,
                assumption:
                  "Applies when both correlations are independent and exact subgroup sample sizes are reported.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

function evaluateCorrelationCi(
  rNum: NumVal,
  loNum: NumVal,
  hiNum: NumVal,
  zCrit: number,
  nExact: number | null,
  nIsExactRow: boolean,
  isParametric: boolean,
  isExplicitFisher: boolean,
  isSpearman: boolean,
  excerpt: string,
  rowLabel: string,
  seen: Set<string>,
  findings: AdvancedFinding[],
): void {
  if (Math.abs(rNum.val) > 1.005 || Math.abs(loNum.val) > 1.005 || Math.abs(hiNum.val) > 1.005) {
    if (Math.abs(rNum.val) < 10 && Math.abs(loNum.val) < 10 && Math.abs(hiNum.val) < 10) {
      const key = `fci-bound:${rNum.raw}:${loNum.raw}:${hiNum.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-fisher-rci-${findings.length + 1}`,
          detector: "psych_fisher_r_ci",
          label: `Correlation or 95% CI bound exceeds [-1, 1] (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 220),
          reported: `r = ${rNum.raw}, CI [${loNum.raw}, ${hiNum.raw}]`,
          computed: "-1 ≤ L ≤ r ≤ U ≤ 1",
          explanation: `A Pearson/Spearman correlation and its confidence interval must lie within [-1, 1]; reported r = ${rNum.raw}, CI [${loNum.raw}, ${hiNum.raw}] exceeds theoretical bounds.`,
          assumption:
            "Applies to correlations on the r scale rather than Fisher z-transformed values or regression slopes.",
        });
      }
    }
    return;
  }

  if (loNum.val > hiNum.val + 1e-6) return;

  const containSlack = rNum.halfUlp + Math.max(loNum.halfUlp, hiNum.halfUlp) + 0.005;
  if (rNum.val < loNum.val - containSlack || rNum.val > hiNum.val + containSlack) {
    const key = `fci-contain:${rNum.raw}:${loNum.raw}:${hiNum.raw}`;
    if (!seen.has(key)) {
      seen.add(key);
      findings.push({
        id: `psych-fisher-rci-${findings.length + 1}`,
        detector: "psych_fisher_r_ci",
        label: `Correlation r falls outside its reported confidence interval (${rowLabel})`,
        severity: "CRITICAL",
        excerpt: excerpt.slice(0, 220),
        reported: `r = ${rNum.raw}, CI [${loNum.raw}, ${hiNum.raw}]`,
        computed: `${loNum.raw} ≤ r ≤ ${hiNum.raw}`,
        explanation: `Reported correlation r = ${rNum.raw} lies strictly outside its own confidence interval [${loNum.raw}, ${hiNum.raw}].`,
        assumption:
          "Applies when point estimate r and the adjacent confidence interval refer to the same correlation.",
      });
    }
    return;
  }

  if (!isParametric) return;
  if (Math.abs(loNum.val) >= 0.995 || Math.abs(hiNum.val) >= 0.995) return;

  const widthR = hiNum.val - loNum.val;
  if (widthR < 0.04) return;

  const loMin = Math.max(-0.999, loNum.val - loNum.halfUlp);
  const loMax = Math.min(0.999, loNum.val + loNum.halfUlp);
  const hiMin = Math.max(-0.999, hiNum.val - hiNum.halfUlp);
  const hiMax = Math.min(0.999, hiNum.val + hiNum.halfUlp);

  const fMidLo = Math.tanh(0.5 * (fisherAtanh(loMin) + fisherAtanh(hiMin)));
  const fMidHi = Math.tanh(0.5 * (fisherAtanh(loMax) + fisherAtanh(hiMax)));
  const fMid = Math.tanh(0.5 * (fisherAtanh(loNum.val) + fisherAtanh(hiNum.val)));

  const wMidLo = 0.5 * (loMin + hiMin);
  const wMidHi = 0.5 * (loMax + hiMax);

  const bandLo = isExplicitFisher ? fMidLo : Math.min(fMidLo, wMidLo);
  const bandHi = isExplicitFisher ? fMidHi : Math.max(fMidHi, wMidHi);

  const midMargin = Math.max(0.02, 0.08 * widthR) + rNum.halfUlp;
  if (rNum.val < bandLo - midMargin || rNum.val > bandHi + midMargin) {
    const zErr = Math.abs(
      fisherAtanh(rNum.val) -
        0.5 * (fisherAtanh(loNum.val) + fisherAtanh(hiNum.val)),
    );
    const plausibleSpearmanBootstrap =
      isSpearman && !isExplicitFisher && loNum.val * hiNum.val > 0 && zErr < 0.45;
    if (zErr > 0.05 && !plausibleSpearmanBootstrap) {
      const key = `fci-mid:${rNum.raw}:${loNum.raw}:${hiNum.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-fisher-rci-${findings.length + 1}`,
          detector: "psych_fisher_r_ci",
          label: `Correlation CI is strongly off-center on Fisher-z scale (${rowLabel})`,
          severity: zErr > 0.15 ? "HIGH" : "MEDIUM",
          excerpt: excerpt.slice(0, 220),
          reported: `r = ${rNum.raw}, CI [${loNum.raw}, ${hiNum.raw}]`,
          computed: `Fisher-z midpoint r = ${fMid.toFixed(3)} (plausible midpoint band [${bandLo.toFixed(3)}, ${bandHi.toFixed(3)}])`,
          explanation: `A parametric Fisher r-to-z confidence interval [${loNum.raw}, ${hiNum.raw}] centers at r = ${fMid.toFixed(3)} on the atanh scale (and ${(0.5 * (loNum.val + hiNum.val)).toFixed(3)} linearly), contradicting reported r = ${rNum.raw}.`,
          assumption:
            "Applies to parametric Fisher r-to-z or symmetric Wald correlation CIs (not BCa/percentile bootstrap or Bayesian credible intervals).",
        });
      }
      return;
    }
  }

  if (nExact !== null && Number.isInteger(nExact) && nExact >= 10) {
    const obsZMin = Math.max(1e-6, fisherAtanh(hiMin) - fisherAtanh(loMax));
    const obsZMax = fisherAtanh(hiMax) - fisherAtanh(loMin);
    const obsZMid = fisherAtanh(hiNum.val) - fisherAtanh(loNum.val);

    const seMults = isSpearman
      ? [1, 1.06, 1 + (rNum.val * rNum.val) / 2]
      : [1];
    const expZs = seMults.map((m) => 2 * zCrit * Math.sqrt(m / (nExact - 3)));
    const expZMin = Math.min(...expZs);
    const expZMax = Math.max(...expZs);

    const waldHalf = zCrit * ((1 - rNum.val * rNum.val) / Math.sqrt(Math.max(4, nExact - 2)));
    const waldLo = Math.max(-0.999, rNum.val - waldHalf);
    const waldHi = Math.min(0.999, rNum.val + waldHalf);
    const waldWidthR = waldHi - waldLo;

    const tooNarrow = obsZMax < expZMin * 0.68 && widthR < waldWidthR * 0.72;
    const tooWide =
      nIsExactRow && obsZMin > expZMax * 1.45 && widthR > waldWidthR * 1.42;

    if (tooNarrow || tooWide) {
      const expCi = computeFisherRCi(rNum.val, nExact, zCrit, "pearson");
      if (expCi) {
        const widthErrR = Math.abs(widthR - (expCi.hi - expCi.lo));
        if (widthErrR > 0.05) {
          const key = `fci-width:${rNum.raw}:${loNum.raw}:${hiNum.raw}:${nExact}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-fisher-rci-${findings.length + 1}`,
              detector: "psych_fisher_r_ci",
              label: `Correlation CI width contradicts Fisher-z SE for n = ${nExact} (${rowLabel})`,
              severity:
                obsZMid < expZMin * 0.5 || obsZMid > expZMax * 2.0
                  ? "HIGH"
                  : "MEDIUM",
              excerpt: excerpt.slice(0, 220),
              reported: `r = ${rNum.raw}, CI [${loNum.raw}, ${hiNum.raw}] (n = ${nExact}, Δz = ${obsZMid.toFixed(3)})`,
              computed: `Fisher-z CI [${expCi.lo.toFixed(3)}, ${expCi.hi.toFixed(3)}] (expected Δz = ${expZMin.toFixed(3)})`,
              explanation: `For r = ${rNum.raw} with n = ${nExact}, Fisher's r-to-z interval spans [${expCi.lo.toFixed(3)}, ${expCi.hi.toFixed(3)}] (Δz = ${expZMin.toFixed(3)}), contradicting reported [${loNum.raw}, ${hiNum.raw}] (Δz = ${obsZMid.toFixed(3)}).`,
              assumption:
                "Applies to parametric Fisher r-to-z CIs computed on the stated sample size n (not bootstrap, clustered, or pairwise-reduced subsamples).",
            });
          }
        }
      }
    }
  }
}

export function scanFisherRCi(
  text: string,
  preNorm?: string,
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = preNorm ?? normalizeText(text);

  const docUsesBootstrapCi =
    /\b(?:bias[- ]?corrected\s+and\s+accelerated|bca\s+bootstrap|bootstrap(?:ped|ping)?\s+(?:90|95|99)%?\s*(?:ci|confidence\s+interval)|confidence\s+intervals?\s+(?:were|are)\s+(?:computed|calculated|estimated|obtained|constructed)\s+(?:using\s+|via\s+|by\s+|with\s+)?(?:bias[- ]?corrected|percentile|non[- ]?parametric)?\s*bootstrap|robust\s+tests?\s*\(\s*bootstrapping)\b/i.test(
      norm,
    );

  const proseRe =
    /(?:^|[\s(,;])(?:(?:pearson['’]?s?|spearman['’]?s?)\s+)?(?:(r|ρ|rho)\s*(?:\(\s*(\d{1,5})\s*\))?)\s*=\s*([+-−–—‐‑]?(?:\d+\.\d+|\.\d+))\s*(?:[,;]?\s*(?:\(\s*)?(90|95|99)%\s*(?:CI|confidence\s+interval)\s*(?:=|:|of)?\s*[[(]?\s*([+-−–—‐‑]?(?:\d+\.\d+|\.\d+))\s*(?:,|;|\bto\b|–|—|\s-\s|(?<=\d)-(?=-?\d))\s*([+-−–—‐‑]?(?:\d+\.\d+|\.\d+))\s*[\])]?)/gi;

  for (const m of norm.matchAll(proseRe)) {
    const sym = m[1] ?? "r";
    const dfRaw = m[2];
    const rRaw = m[3];
    const levelRaw = m[4];
    const loRaw = m[5];
    const hiRaw = m[6];
    if (!rRaw || !loRaw || !hiRaw) continue;
    const idx = m.index ?? 0;
    const before36 = norm.slice(Math.max(0, idx - 36), idx + 4);
    if (/\b(?:OR|aOR|HR|aHR|RR|aRR|IRR|PR|B|beta|β|d|g|z)\s*$/i.test(before36)) continue;
    if (/\b(?:at|when|under)\s+(?:N\s*=\s*\d+\s+and\s+)?(?:r|ρ|rho)\s*=?\s*$/i.test(before36)) continue;
    if (sym === "R" && !/\b(?:pearson|spearman|correlation)\b/i.test(before36)) continue;

    const rNum = parseNum(rRaw);
    const loNum = parseNum(loRaw);
    const hiNum = parseNum(hiRaw);
    if (!rNum || !loNum || !hiNum) continue;

    const ctx = norm.slice(
      Math.max(0, idx - 240),
      Math.min(norm.length, idx + m[0].length + 200),
    );
    if (/\bfisher['’]?s?\s*z\s*=/i.test(ctx) && Math.abs(rNum.val) > 1) continue;
    const localMetaStudies = /\bk\s*=\s*\d{1,4}\b/i.test(ctx) && /\b(?:meta[- ]?analy|random[- ]?effects|fixed[- ]?effects|forest\s+plot|heterogeneity|pooled|hunter[- ]?schmidt|studies)\b/i.test(norm);
    const isParametric = !NON_PARAMETRIC_CI_CUE.test(ctx) && !localMetaStudies && !docUsesBootstrapCi;
    const isExplicitFisher = /\bfisher['’]?s?\s*(?:r[- ]?to[- ]?z|z)\b/i.test(ctx);
    const isSpearman = SPEARMAN_CUE.test(ctx) || sym === "ρ" || /^rho$/i.test(sym);

    let nExact: number | null = null;
    let nIsExactRow = false;
    if (dfRaw) {
      const df = Number(dfRaw);
      if (Number.isInteger(df) && df >= 8) {
        nExact = df + 2;
        nIsExactRow = true;
      }
    } else {
      const beforeClause = norm.slice(Math.max(0, idx - 55), idx).split(/[.;)]/).pop() ?? "";
      const afterClause =
        norm.slice(idx + m[0].length, Math.min(norm.length, idx + m[0].length + 55)).split(/[.;)]/)[0] ?? "";
      const localClause = `${beforeClause} ${afterClause}`;
      const nMatches = [...localClause.matchAll(/\b[nN]\s*=\s*(\d{1,6})\b/g)];
      if (nMatches.length === 1 && nMatches[0]?.[1]) {
        nExact = Number(nMatches[0][1]);
        nIsExactRow = true;
      }
    }

    evaluateCorrelationCi(
      rNum,
      loNum,
      hiNum,
      zCritForLevel(levelRaw),
      nExact,
      nIsExactRow,
      isParametric,
      isExplicitFisher,
      isSpearman,
      snippetAt(norm, idx, m[0].length),
      "prose correlation",
      seen,
      findings,
    );
  }

  const lines = norm.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const captionCtx = lines.slice(Math.max(0, i - 5), i + 1).join(" ");

    const combinedCols: Array<{ idx: number; level: string | undefined; isSp: boolean }> = [];
    const pairedCols: Array<{ rIdx: number; ciIdx: number; level: string | undefined; isSp: boolean }> = [];
    const nCol = hdr.findIndex((h) => /^n$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim()));

    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      if (/\b(?:OR|aOR|HR|aHR|RR|IRR|beta|β|slope|diff|ICC|kappa|κ|AUC|mean|median|bias|LoA|sr\s*2|r2|r²)\b/i.test(h)) {
        continue;
      }
      const combM = h.match(
        /(?:^|\b)(?:pearson['’]?s?\s+|spearman['’]?s?\s+)?(?:r|ρ|rho)\b.*\b(90|95|99)%\s*CI\b/i,
      );
      if (combM) {
        combinedCols.push({ idx: c, level: combM[1], isSp: SPEARMAN_CUE.test(h) });
        continue;
      }
      if (
        /^(?:pearson['’]?s?\s+r|spearman['’]?s?\s+(?:r|ρ|rho)|r|ρ|rho|ρ\s*\(\s*rho\s*\)|correlation\s+r)$/i.test(
          h,
        ) &&
        c + 1 < hdr.length
      ) {
        const nextH = hdr[c + 1] ?? "";
        const ciM = nextH.match(
          /^(?:(90|95|99)%\s*(?:CI|confidence\s+interval)(?:\s*(?:for\s+(?:r|ρ|rho)|\[[^\]]+\]|\([^)]+\)))?)$/i,
        );
        if (ciM) {
          pairedCols.push({
            rIdx: c,
            ciIdx: c + 1,
            level: ciM[1],
            isSp: SPEARMAN_CUE.test(h),
          });
        }
      }
    }

    if (combinedCols.length === 0 && pairedCols.length === 0) continue;

    const footLines: string[] = [];
    const rows: string[][] = [];
    for (let r = i + 1; r < Math.min(lines.length, i + 45); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) {
        if (rl.trim().length > 0) footLines.push(rl);
        if (footLines.length >= 3) break;
        continue;
      }
      if (footLines.length > 0) break;
      rows.push(rl.split("\t").map((c) => c.trim()));
    }
    const tblCtx = `${captionCtx} ${footLines.join(" ")}`;
    const hasMetaStudiesCol = hdr.some((h) =>
      /^(?:k(?:\s*\([^)]*\))?|no\.?\s*of\s*studies|#\s*studies|studies|k\s*studies)$/i.test(h.trim()),
    );
    const hasBothRAndRhoCols =
      hdr.some((h) => /^r$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim())) &&
      hdr.some((h) => /^(?:ρ|rho)$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim()));
    const docIsMetaAnalysis =
      /\bmeta[- ]?analy(?:sis|tic|ses)\b/i.test(norm) &&
      /\b(?:random[- ]?effects|fixed[- ]?effects|heterogeneity|forest\s+plot|tau[- ]?squared|trim[- ]?and[- ]?fill|hunter[- ]?schmidt|egger|i\s*[²2])\b/i.test(
        norm,
      );
    const isMetaSummaryTable =
      hasMetaStudiesCol || (hasBothRAndRhoCols && docIsMetaAnalysis);
    const isParametric = !NON_PARAMETRIC_CI_CUE.test(tblCtx) && !isMetaSummaryTable && !docUsesBootstrapCi;
    const isExplicitFisher = /\bfisher['’]?s?\s*(?:r[- ]?to[- ]?z|z)\b/i.test(tblCtx);
    const tableNMatch = tblCtx.match(/\b[nN]\s*=\s*(\d{2,6})\b/);
    const tableN = tableNMatch?.[1] ? Number(tableNMatch[1]) : null;

    for (const cells of rows) {
      const rowLabel = cells[0] ?? "Row";
      const rowN =
        nCol !== -1 ? parseNum(cells[nCol] ?? "")?.val ?? null : null;
      const useN = rowN ?? tableN;
      const nIsExact = rowN !== null;

      for (const col of combinedCols) {
        const rawCell = cells[col.idx] ?? "";
        const rNum = parseLeadingNum(rawCell);
        const ci = parseCiRangeCell(rawCell);
        if (!rNum || !ci) continue;
        evaluateCorrelationCi(
          rNum,
          ci.lo,
          ci.hi,
          zCritForLevel(ci.level ?? col.level),
          useN,
          nIsExact,
          isParametric,
          isExplicitFisher,
          col.isSp || SPEARMAN_CUE.test(tblCtx),
          cells.join("\t"),
          rowLabel,
          seen,
          findings,
        );
      }

      for (const pair of pairedCols) {
        const rawCiCell = (cells[pair.ciIdx] ?? "").trim();
        if (/^[+-−–—]?(?:\d+(?:\.\d+)?|\.\d+)\s*[[(]/.test(rawCiCell)) continue;
        const rNum = parseLeadingNum(cells[pair.rIdx] ?? "");
        const ci = parseCiRangeCell(rawCiCell);
        if (!rNum || !ci) continue;
        evaluateCorrelationCi(
          rNum,
          ci.lo,
          ci.hi,
          zCritForLevel(ci.level ?? pair.level),
          useN,
          nIsExact,
          isParametric,
          isExplicitFisher,
          pair.isSp || SPEARMAN_CUE.test(tblCtx),
          cells.join("\t"),
          rowLabel,
          seen,
          findings,
        );
      }
    }
  }

  return findings;
}

const STATCHECK_Z_RE =
  /\bz\s*=\s*-?\d+(?:\.\d+)?\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*0?\.\d+/i;

const DEP_CORR_CUE =
  /\b(?:steiger['’]?s?\s*(?:z|t|test|dependent|comparison)?|meng(?:,\s*rosenthal|[- ]rosenthal|['’]?s?\s+z)|hotelling[- ]williams|williams['’]?s?\s*t\b|dependent[- ]correlations?|overlapping[- ]correlations?|cocor)\b/i;

const TOX_WILLIAMS_CUE =
  /\b(?:dunnett|dose[- ]?response|offspring|mg\/kg|toxicol|body\s+weight|organ\s+weight|bw\/day|noael|loael)\b/i;

interface DepCorrBand {
  minAbsZ: number;
  maxAbsZ: number;
  minAbsT: number;
  maxAbsT: number;
  minP: number;
  maxP: number;
  steigerExact: number;
  mrrExact: number;
  williamsExact: number;
}

function absBandOf(arr: number[]): { lo: number; hi: number } {
  const mn = Math.min(...arr);
  const mx = Math.max(...arr);
  return {
    lo: mn <= 0 && mx >= 0 ? 0 : Math.min(Math.abs(mn), Math.abs(mx)),
    hi: Math.max(Math.abs(mn), Math.abs(mx)),
  };
}

function evaluateDepCorrBox(
  r12: NumVal,
  r13: NumVal,
  r23: NumVal,
  n: number,
): DepCorrBand | null {
  const zVals: number[] = [];
  const tVals: number[] = [];
  const pVals: number[] = [];

  const aList = [
    Math.max(-0.999, r12.val - r12.halfUlp),
    r12.val,
    Math.min(0.999, r12.val + r12.halfUlp),
  ];
  const bList = [
    Math.max(-0.999, r13.val - r13.halfUlp),
    r13.val,
    Math.min(0.999, r13.val + r13.halfUlp),
  ];
  const cList = [
    Math.max(-0.999, r23.val - r23.halfUlp),
    r23.val,
    Math.min(0.999, r23.val + r23.halfUlp),
  ];

  for (const a of aList) {
    for (const b of bList) {
      for (const c of cList) {
        const zs = [
          computeSteigerZ(a, b, c, n),
          computeDunnClarkZ(a, b, c, n),
          computeMengRosenthalRubinZ(a, b, c, n),
        ];
        for (const z of zs) {
          if (Number.isFinite(z)) {
            zVals.push(z);
            const pz = pFromZ(Math.abs(z));
            if (Number.isFinite(pz)) pVals.push(pz);
          }
        }
        const ts = [
          computeWilliamsT(a, b, c, n),
          computeHotellingT(a, b, c, n),
        ];
        for (const t of ts) {
          if (Number.isFinite(t)) {
            tVals.push(t);
            const pt = pFromT(Math.abs(t), n - 3);
            if (Number.isFinite(pt)) pVals.push(pt);
          }
        }
      }
    }
  }

  const steigerExact = computeSteigerZ(r12.val, r13.val, r23.val, n);
  const mrrExact = computeMengRosenthalRubinZ(r12.val, r13.val, r23.val, n);
  const williamsExact = computeWilliamsT(r12.val, r13.val, r23.val, n);
  if (zVals.length === 0 || tVals.length === 0 || pVals.length === 0) return null;

  const zb = absBandOf(zVals);
  const tb = absBandOf(tVals);
  return {
    minAbsZ: zb.lo,
    maxAbsZ: zb.hi,
    minAbsT: tb.lo,
    maxAbsT: tb.hi,
    minP: Math.min(...pVals),
    maxP: Math.max(...pVals),
    steigerExact,
    mrrExact,
    williamsExact,
  };
}

export function scanSteigerDepCorr(
  text: string,
  preNorm?: string,
  preLines?: string[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = preNorm ?? normalizeText(text);
  if (!DEP_CORR_CUE.test(norm)) return findings;

  const lines = preLines ?? norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const captionCtx = lines.slice(Math.max(0, i - 5), i + 1).join(" ");
    if (!DEP_CORR_CUE.test(`${captionCtx} ${line}`)) continue;
    if (TOX_WILLIAMS_CUE.test(`${captionCtx} ${line}`)) continue;

    const zCol = hdr.findIndex((h) =>
      /^(?:steiger['’]?s?\s*z|meng['’]?s?\s*z|z[- ]?(?:stat(?:istic)?|val(?:ue)?|score|diff|test)|z)$/i.test(
        h.replace(/\s*\([^)]*\)/g, "").trim(),
      ),
    );
    const tCol = hdr.findIndex((h) =>
      /^(?:williams['’]?s?\s*t|hotelling['’]?s?\s*t|steiger['’]?s?\s*t|t[- ]?(?:stat(?:istic)?|val(?:ue)?|test)|t)$/i.test(
        h.replace(/\s*\([^)]*\)/g, "").trim(),
      ),
    );
    const pCol = hdr.findIndex(
      (h, idx) =>
        idx !== zCol &&
        idx !== tCol &&
        /(?:^p$|^(?:two[- ]?tailed\s+|one[- ]?tailed\s+)?p[- ]?(?:val(?:ue)?)?$|steiger['’]?s?\s*p|williams['’]?s?\s*p)/i.test(
          h.replace(/\s*\([^)]*\)/g, "").trim(),
        ) &&
        !/\b(?:adj|fdr|bonf|holm|bh|q)\b/i.test(h),
    );
    const dfCol = hdr.findIndex((h) => /^(?:df|d\.f\.)$/i.test(h));
    let r12Col = hdr.findIndex((h) => /^r[_\s]?(?:12|1,2|xy|ab)$/i.test(h));
    let r13Col = hdr.findIndex((h) => /^r[_\s]?(?:13|1,3|xz|ac)$/i.test(h));
    let r23Col = hdr.findIndex((h) => /^r[_\s]?(?:23|2,3|yz|bc)$/i.test(h));
    if (r13Col === -1 || r23Col === -1) {
      const r1Alt = hdr.findIndex((h) => /^r[_\s]?1$/i.test(h));
      const r2Alt = hdr.findIndex((h) => /^r[_\s]?2$/i.test(h));
      const r12Alt = hdr.findIndex((h) => /^r[_\s]?(?:12|1,2)$/i.test(h));
      if (r1Alt !== -1 && r2Alt !== -1 && r12Alt !== -1) {
        r12Col = r1Alt;
        r13Col = r2Alt;
        r23Col = r12Alt;
      }
    }
    const nCol = hdr.findIndex((h) => /^n$/i.test(h));

    if (zCol === -1 && tCol === -1 && !(r12Col !== -1 && r13Col !== -1 && r23Col !== -1)) {
      continue;
    }

    const rows: string[][] = [];
    const footLines: string[] = [];
    for (let r = i + 1; r < Math.min(lines.length, i + 45); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) {
        if (rl.trim().length > 0) footLines.push(rl);
        if (footLines.length >= 3) break;
        continue;
      }
      if (footLines.length > 0) break;
      rows.push(rl.split("\t").map((c) => c.trim()));
    }
    const tblCtx = `${captionCtx} ${footLines.join(" ")}`;
    const isAdjP = ADJUSTED_P_CUE.test(tblCtx);
    const allowOne = ONE_TAILED_CUE.test(tblCtx);
    const nonOverlap = /\b(?:non[- ]?overlapping|disjoint|four\s+variables)\b/i.test(tblCtx);
    const tableNMatch = tblCtx.match(/\b[nN]\s*=\s*(\d{2,6})\b/);
    const tableN = tableNMatch?.[1] ? Number(tableNMatch[1]) : null;

    for (const cells of rows) {
      const rowLabel = cells[0] ?? "Row";
      const zCell = zCol !== -1 ? parseNum(cells[zCol] ?? "") : null;
      const tCell = tCol !== -1 ? parseNum(cells[tCol] ?? "") : null;
      const pCell = pCol !== -1 ? parsePVal(cells[pCol] ?? "") : null;

      if (!nonOverlap && r12Col !== -1 && r13Col !== -1 && r23Col !== -1) {
        const r12 = parseLeadingNum(cells[r12Col] ?? "");
        const r13 = parseLeadingNum(cells[r13Col] ?? "");
        const r23 = parseLeadingNum(cells[r23Col] ?? "");
        const nUse =
          (nCol !== -1 ? parseNum(cells[nCol] ?? "")?.val ?? null : null) ?? tableN;
        if (
          r12 &&
          r13 &&
          r23 &&
          nUse !== null &&
          Number.isInteger(nUse) &&
          nUse >= 8 &&
          Math.abs(r12.val) < 1 &&
          Math.abs(r13.val) < 1 &&
          Math.abs(r23.val) < 1
        ) {
          const band = evaluateDepCorrBox(r12, r13, r23, nUse);
          if (band && zCell) {
            const absZ = Math.abs(zCell.val);
            const allLo = Math.min(band.minAbsZ, band.minAbsT);
            const allHi = Math.max(band.maxAbsZ, band.maxAbsT);
            const tol = Math.max(0.15, zCell.halfUlp + 0.05);
            if (absZ < allLo - tol || absZ > allHi + tol) {
              const key = `steiger-tbl-z:${rowLabel}:${r12.raw}:${r13.raw}:${r23.raw}:${zCell.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-steiger-dep-${findings.length + 1}`,
                  detector: "psych_steiger_dep_corr",
                  label: `Dependent-correlation test statistic contradicts Steiger/MRR/Williams formulas (${rowLabel})`,
                  severity: Math.abs(absZ - Math.abs(band.steigerExact)) > 0.5 ? "CRITICAL" : "HIGH",
                  excerpt: cells.join("\t").slice(0, 200),
                  reported: `r₁₂ = ${r12.raw}, r₁₃ = ${r13.raw}, r₂₃ = ${r23.raw}, N = ${nUse}, Z = ${zCell.raw}`,
                  computed: `Steiger |Z| = ${Math.abs(band.steigerExact).toFixed(3)}, MRR |Z| = ${Math.abs(band.mrrExact).toFixed(3)}, Williams |t| = ${Math.abs(band.williamsExact).toFixed(3)} (all-formula band [${allLo.toFixed(3)}, ${allHi.toFixed(3)}])`,
                  explanation: `Across Steiger (1980), Dunn–Clark (1969), Meng–Rosenthal–Rubin (1992), Williams (1959), and Hotelling (1940), the dependent-correlation statistic lies in [${allLo.toFixed(3)}, ${allHi.toFixed(3)}], contradicting reported Z = ${zCell.raw}.`,
                  assumption:
                    "Applies to overlapping dependent correlation comparisons on a single sample of size N.",
                });
              }
            }
          } else if (band && tCell) {
            const absT = Math.abs(tCell.val);
            const allLo = Math.min(band.minAbsZ, band.minAbsT);
            const allHi = Math.max(band.maxAbsZ, band.maxAbsT);
            const tol = Math.max(0.15, tCell.halfUlp + 0.05);
            if (absT < allLo - tol || absT > allHi + tol) {
              const key = `steiger-tbl-t:${rowLabel}:${r12.raw}:${r13.raw}:${r23.raw}:${tCell.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-steiger-dep-${findings.length + 1}`,
                  detector: "psych_steiger_dep_corr",
                  label: `Dependent-correlation t-statistic contradicts Williams/Hotelling/Steiger formulas (${rowLabel})`,
                  severity: Math.abs(absT - Math.abs(band.williamsExact)) > 0.5 ? "CRITICAL" : "HIGH",
                  excerpt: cells.join("\t").slice(0, 200),
                  reported: `r₁₂ = ${r12.raw}, r₁₃ = ${r13.raw}, r₂₃ = ${r23.raw}, N = ${nUse}, t = ${tCell.raw}`,
                  computed: `Williams |t| = ${Math.abs(band.williamsExact).toFixed(3)}, Steiger |Z| = ${Math.abs(band.steigerExact).toFixed(3)} (all-formula band [${allLo.toFixed(3)}, ${allHi.toFixed(3)}])`,
                  explanation: `Across Williams (1959), Hotelling (1940), Steiger (1980), and Meng–Rosenthal–Rubin (1992), the dependent-correlation statistic lies in [${allLo.toFixed(3)}, ${allHi.toFixed(3)}], contradicting reported t = ${tCell.raw}.`,
                  assumption:
                    "Applies to overlapping dependent correlation comparisons on a single sample of size N.",
                });
              }
            }
          } else if (
            band &&
            pCell &&
            !isAdjP &&
            !pBandMatches(band.minP, band.maxP, pCell, allowOne, 0.025)
          ) {
            const decFlip = isDecisionMismatch(band.minP, band.maxP, pCell, allowOne);
            const gap = Math.min(Math.abs(pCell.val - band.minP), Math.abs(pCell.val - band.maxP));
            if (decFlip || gap > 0.05) {
              const key = `steiger-tbl-rp:${rowLabel}:${r12.raw}:${r13.raw}:${r23.raw}:${pCell.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-steiger-dep-${findings.length + 1}`,
                  detector: "psych_steiger_dep_corr",
                  label: `Dependent-correlation p-value contradicts Steiger/MRR/Williams formulas (${rowLabel})`,
                  severity: decFlip ? "CRITICAL" : "HIGH",
                  excerpt: cells.join("\t").slice(0, 200),
                  reported: `r₁₂ = ${r12.raw}, r₁₃ = ${r13.raw}, r₂₃ = ${r23.raw}, N = ${nUse}, p ${pCell.op} ${pCell.val}`,
                  computed: `All-formula two-tailed p band [${band.minP.toFixed(4)}, ${band.maxP.toFixed(4)}]`,
                  explanation: `Replaying Steiger (1980), Meng–Rosenthal–Rubin (1992), Williams (1959), and Hotelling (1940) gives two-tailed p in [${band.minP.toFixed(4)}, ${band.maxP.toFixed(4)}], contradicting reported p ${pCell.op} ${pCell.val}.`,
                  assumption:
                    "Applies to unadjusted overlapping dependent correlation comparisons.",
                });
              }
            }
          }
        }
      }

      if (zCell !== null && pCell !== null && !isAdjP) {
        const absZ = Math.abs(zCell.val);
        const pMin = pFromZ(absZ + zCell.halfUlp);
        const pMax = pFromZ(Math.max(0, absZ - zCell.halfUlp));
        const exactP = pFromZ(absZ);
        if (
          Number.isFinite(pMin) &&
          Number.isFinite(pMax) &&
          !pBandMatches(pMin, pMax, pCell, allowOne, 0.02)
        ) {
          const decFlip = isDecisionMismatch(pMin, pMax, pCell, allowOne);
          const gap = Math.min(Math.abs(pCell.val - pMin), Math.abs(pCell.val - pMax));
          if (decFlip || gap > 0.03) {
            const key = `steiger-tbl-zp:${rowLabel}:${zCell.raw}:${pCell.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-steiger-dep-${findings.length + 1}`,
                detector: "psych_steiger_dep_corr",
                label: `Tabular Steiger/MRR Z contradicts reported p-value (${rowLabel})`,
                severity: decFlip ? "CRITICAL" : "HIGH",
                excerpt: cells.join("\t").slice(0, 200),
                reported: `${rowLabel}: Z = ${zCell.raw}, p ${pCell.op} ${pCell.val}`,
                computed: `Two-tailed p = ${exactP.toFixed(4)} (rounding band [${pMin.toFixed(4)}, ${pMax.toFixed(4)}])`,
                explanation: `In a Steiger/Meng–Rosenthal–Rubin comparison table, Z = ${zCell.raw} yields two-tailed p = ${exactP.toFixed(4)}, contradicting printed p ${pCell.op} ${pCell.val}.`,
                assumption:
                  "Applies to unadjusted normal p-values from Steiger's Z or Meng–Rosenthal–Rubin Z.",
              });
            }
          }
        }
      }

      if (tCell !== null && pCell !== null && !isAdjP && dfCol !== -1) {
        const dfVal = parseNum(cells[dfCol] ?? "")?.val ?? null;
        if (dfVal !== null && dfVal >= 4) {
          const absT = Math.abs(tCell.val);
          const pMin = pFromT(absT + tCell.halfUlp, dfVal);
          const pMax = pFromT(Math.max(0, absT - tCell.halfUlp), dfVal);
          const exactP = pFromT(absT, dfVal);
          if (
            Number.isFinite(pMin) &&
            Number.isFinite(pMax) &&
            !pBandMatches(pMin, pMax, pCell, allowOne, 0.02)
          ) {
            const decFlip = isDecisionMismatch(pMin, pMax, pCell, allowOne);
            const gap = Math.min(Math.abs(pCell.val - pMin), Math.abs(pCell.val - pMax));
            if (decFlip || gap > 0.03) {
              const key = `steiger-tbl-tp:${rowLabel}:${tCell.raw}:${dfVal}:${pCell.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-steiger-dep-${findings.length + 1}`,
                  detector: "psych_steiger_dep_corr",
                  label: `Tabular Williams/Hotelling t contradicts reported p-value (${rowLabel})`,
                  severity: decFlip ? "CRITICAL" : "HIGH",
                  excerpt: cells.join("\t").slice(0, 200),
                  reported: `${rowLabel}: t(${dfVal}) = ${tCell.raw}, p ${pCell.op} ${pCell.val}`,
                  computed: `Two-tailed p = ${exactP.toFixed(4)} (rounding band [${pMin.toFixed(4)}, ${pMax.toFixed(4)}])`,
                  explanation: `In a Williams/Hotelling dependent-correlation table, t(${dfVal}) = ${tCell.raw} yields two-tailed p = ${exactP.toFixed(4)}, contradicting printed p ${pCell.op} ${pCell.val}.`,
                  assumption:
                    "Applies to unadjusted Student-t p-values from Williams' or Hotelling's dependent-correlation test.",
                });
              }
            }
          }
        }
      }
    }
  }

  const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
  for (const sent of sentences) {
    if (sent.length < 25 || sent.length > 1000) continue;
    if (!DEP_CORR_CUE.test(sent) || TOX_WILLIAMS_CUE.test(sent)) continue;
    if (/\b(?:non[- ]?overlapping|disjoint|four\s+variables)\b/i.test(sent)) continue;
    if (PARTIAL_OR_META_CUE.test(sent)) continue;

    const r12M = sent.match(/\br[_\s]?(?:12|1,2|xy|ab)\s*=\s*([+-−–—]?0?\.\d+)/i);
    const r13M = sent.match(/\br[_\s]?(?:13|1,3|xz|ac)\s*=\s*([+-−–—]?0?\.\d+)/i);
    const r23M = sent.match(/\br[_\s]?(?:23|2,3|yz|bc)\s*=\s*([+-−–—]?0?\.\d+)/i);
    const nM = sent.match(/\b[nN]\s*=\s*(\d{2,6})\b/);

    if (r12M?.[1] && r13M?.[1] && r23M?.[1] && nM?.[1]) {
      const r12 = parseNum(r12M[1]);
      const r13 = parseNum(r13M[1]);
      const r23 = parseNum(r23M[1]);
      const nVal = Number(nM[1]);
      if (
        r12 &&
        r13 &&
        r23 &&
        Number.isInteger(nVal) &&
        nVal >= 8 &&
        Math.abs(r12.val) < 1 &&
        Math.abs(r13.val) < 1 &&
        Math.abs(r23.val) < 1
      ) {
        const band = evaluateDepCorrBox(r12, r13, r23, nVal);
        const statM = sent.match(
          /\b(?:steiger['’]?s?\s*|meng['’]?s?\s*|williams['’]?s?\s*|hotelling['’]?s?\s*)?(z|t)(?:\s*\(\s*(\d{1,5})\s*\))?\s*=\s*([+-−–—]?\d+(?:\.\d+)?)/i,
        );
        const pM = sent.match(
          /\bp\s*(<=|>=|≤|≥|<|>|=)\s*(0?\.\d+)/i,
        );
        const allowOne = ONE_TAILED_CUE.test(sent);
        const isAdjP = ADJUSTED_P_CUE.test(sent);

        if (band && statM?.[1] && statM[3]) {
          const statSym = statM[1].toLowerCase();
          const repStat = parseNum(statM[3]);
          if (repStat) {
            const absRep = Math.abs(repStat.val);
            const allLo = Math.min(band.minAbsZ, band.minAbsT);
            const allHi = Math.max(band.maxAbsZ, band.maxAbsT);
            const tol = Math.max(0.15, repStat.halfUlp + 0.05);
            if (absRep < allLo - tol || absRep > allHi + tol) {
              const key = `steiger-prose-stat:${r12.raw}:${r13.raw}:${r23.raw}:${nVal}:${repStat.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-steiger-dep-${findings.length + 1}`,
                  detector: "psych_steiger_dep_corr",
                  label: "Prose dependent-correlation test statistic contradicts Steiger/MRR/Williams formulas",
                  severity:
                    Math.abs(absRep - Math.abs(band.steigerExact)) > 0.5
                      ? "CRITICAL"
                      : "HIGH",
                  excerpt: sent.slice(0, 220),
                  reported: `r₁₂ = ${r12.raw}, r₁₃ = ${r13.raw}, r₂₃ = ${r23.raw}, N = ${nVal}, ${statSym} = ${repStat.raw}`,
                  computed: `Steiger |Z| = ${Math.abs(band.steigerExact).toFixed(3)}, MRR |Z| = ${Math.abs(band.mrrExact).toFixed(3)}, Williams |t| = ${Math.abs(band.williamsExact).toFixed(3)} (band [${allLo.toFixed(3)}, ${allHi.toFixed(3)}])`,
                  explanation: `From r₁₂ = ${r12.raw}, r₁₃ = ${r13.raw}, r₂₃ = ${r23.raw} (N = ${nVal}), all standard dependent-correlation formulas (Steiger, Dunn–Clark, Meng–Rosenthal–Rubin, Williams, Hotelling) lie in [${allLo.toFixed(3)}, ${allHi.toFixed(3)}], contradicting reported ${statSym} = ${repStat.raw}.`,
                  assumption:
                    "Applies to overlapping dependent correlation comparisons on a single sample of size N.",
                });
              }
            }
          }
        } else if (band && pM?.[1] && pM[2] && !isAdjP) {
          const repP = parsePVal(`${pM[1]}${pM[2]}`);
          if (repP && !pBandMatches(band.minP, band.maxP, repP, allowOne, 0.025)) {
            const decFlip = isDecisionMismatch(band.minP, band.maxP, repP, allowOne);
            const gap = Math.min(Math.abs(repP.val - band.minP), Math.abs(repP.val - band.maxP));
            if (decFlip || gap > 0.05) {
              const key = `steiger-prose-rp:${r12.raw}:${r13.raw}:${r23.raw}:${nVal}:${repP.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-steiger-dep-${findings.length + 1}`,
                  detector: "psych_steiger_dep_corr",
                  label: "Prose dependent-correlation p-value contradicts Steiger/MRR/Williams formulas",
                  severity: decFlip ? "CRITICAL" : "HIGH",
                  excerpt: sent.slice(0, 220),
                  reported: `r₁₂ = ${r12.raw}, r₁₃ = ${r13.raw}, r₂₃ = ${r23.raw}, N = ${nVal}, p ${repP.op} ${repP.val}`,
                  computed: `All-formula two-tailed p band [${band.minP.toFixed(4)}, ${band.maxP.toFixed(4)}]`,
                  explanation: `From r₁₂ = ${r12.raw}, r₁₃ = ${r13.raw}, r₂₃ = ${r23.raw} (N = ${nVal}), all standard dependent-correlation formulas yield two-tailed p in [${band.minP.toFixed(4)}, ${band.maxP.toFixed(4)}], contradicting reported p ${repP.op} ${repP.val}.`,
                  assumption:
                    "Applies to unadjusted overlapping dependent correlation comparisons.",
                });
              }
            }
          }
        }
      }
    }

    if (!ADJUSTED_P_CUE.test(sent)) {
      const parenZRe =
        /\b(?:steiger['’]?s?|meng(?:[- ]rosenthal(?:[- ]rubin)?)?['’]?s?)\s+z\s*(?:=|of)\s*([+-−–—]?\d+(?:\.\d+)?)\s*\(\s*p\s*(<=|>=|≤|≥|<|>|=)\s*(0?\.\d+)\s*\)/gi;
      for (const zm of sent.matchAll(parenZRe)) {
        if (STATCHECK_Z_RE.test(zm[0])) continue;
        const zVal = parseNum(zm[1] ?? "");
        const pVal = zm[2] && zm[3] ? parsePVal(`${zm[2]}${zm[3]}`) : null;
        if (!zVal || !pVal) continue;
        const allowOne = ONE_TAILED_CUE.test(sent);
        const absZ = Math.abs(zVal.val);
        const pMin = pFromZ(absZ + zVal.halfUlp);
        const pMax = pFromZ(Math.max(0, absZ - zVal.halfUlp));
        const exactP = pFromZ(absZ);
        if (!pBandMatches(pMin, pMax, pVal, allowOne, 0.02)) {
          const decFlip = isDecisionMismatch(pMin, pMax, pVal, allowOne);
          const gap = Math.min(Math.abs(pVal.val - pMin), Math.abs(pVal.val - pMax));
          if (decFlip || gap > 0.03) {
            const key = `steiger-prose-zp:${zVal.raw}:${pVal.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-steiger-dep-${findings.length + 1}`,
                detector: "psych_steiger_dep_corr",
                label: "Steiger/MRR Z contradicts parenthetical p-value",
                severity: decFlip ? "CRITICAL" : "HIGH",
                excerpt: sent.slice(0, 220),
                reported: `Z = ${zVal.raw} (p ${pVal.op} ${pVal.val})`,
                computed: `Two-tailed p = ${exactP.toFixed(4)} (rounding band [${pMin.toFixed(4)}, ${pMax.toFixed(4)}])`,
                explanation: `Reported Steiger/Meng–Rosenthal–Rubin Z = ${zVal.raw} yields two-tailed p = ${exactP.toFixed(4)}, contradicting reported p ${pVal.op} ${pVal.val}.`,
                assumption:
                  "Applies to unadjusted normal p-values from Steiger's Z or Meng–Rosenthal–Rubin Z.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

const MULTI_REG_R2_CUE =
  /\b(?:multiple\s+(?:linear\s+)?regression|multivariable|multivariate|hierarchical\s+regression|stepwise|adjusted\s+r\s*[²2]|adj\.?\s*r\s*[²2]|nagelkerke|cox[- ]?snell|mcfadden|pseudo[- ]?r|conditional\s+r|marginal\s+r|sem\b|cfa\b|structural\s+equation|path\s+model|mediation|predictors|covariates|block\s+\d|step\s+\d|model\s+\d|Δ\s*r\s*[²2]|delta\s+r\s*[²2]|change\s+in\s+r\s*[²2]|sr\s*[²2]|semi[- ]?partial|partial\s+r|incremental|cross[- ]?validat|out[- ]?of[- ]?sample|predict(?:ive|ed|ion)\s+(?:model|accuracy|performance|power|score|r\s*[²2])|test[- ]?set|hold[- ]?out|stacked|ridge|lasso|elastic[- ]?net|random\s+forest|support\s+vector|machine\s+learning|brain[- ]?based\s+predictive|cv\s*r\s*[²2])\b/i;

const TRIANGLE_SKIP_CUE =
  /\b(?:pairwise\s+deletion|missing\s+data|different\s+samples?|separate\s+samples?|subsamples?|subgroups?|meta[- ]?analy|pooled\s+correlation|partial\s+correlation|semi[- ]?partial|disattenuat|simulation|hypothetical|suppose|for\s+example|e\.g\.,|not\s+positive\s+(?:semi)?definite|inadmissible|heywood)\b/i;

function checkRToR2Pair(
  rCandidates: NumVal[],
  r2Num: NumVal,
  isApprox: boolean,
  excerpt: string,
  rowLabel: string,
  seen: Set<string>,
  findings: AdvancedFinding[],
): void {
  if (rCandidates.length === 0) return;
  const r2IsPct = r2Num.isPercent;
  const r2Val = r2IsPct ? r2Num.val / 100 : r2Num.val;
  const r2Half = r2IsPct ? r2Num.halfUlp / 100 : r2Num.halfUlp;
  if (r2Val < -0.001 || r2Val > 1.005) return;

  const extraSlack = isApprox ? 0.035 : 0.015;
  let bestDiff = Number.POSITIVE_INFINITY;
  let bestR = rCandidates[0];
  if (!bestR) return;
  let bestExp = 0;

  for (const r of rCandidates) {
    if (Math.abs(r.val) > 1.005) continue;
    const rLo = Math.max(0, Math.abs(r.val) - r.halfUlp);
    const rHi = Math.min(1, Math.abs(r.val) + r.halfUlp);
    const sqLo = rLo * rLo;
    const sqHi = rHi * rHi;
    if (r2Val + r2Half >= sqLo - extraSlack && r2Val - r2Half <= sqHi + extraSlack) {
      return;
    }
    const exactSq = r.val * r.val;
    const diff = Math.abs(r2Val - exactSq);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestR = r;
      bestExp = exactSq;
    }
  }

  if (bestDiff > extraSlack + r2Half) {
    const key = `r-r2:${rowLabel}:${bestR.raw}:${r2Num.raw}${r2IsPct ? "%" : ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      const repStr = r2IsPct ? `${r2Num.raw}%` : r2Num.raw;
      const expStr = r2IsPct
        ? `${(bestExp * 100).toFixed(1)}%`
        : bestExp.toFixed(3);
      findings.push({
        id: `psych-corr-r2-${findings.length + 1}`,
        detector: "psych_corr_r_to_r2",
        label: `Bivariate r²/R² contradicts correlation r (${rowLabel})`,
        severity: bestDiff > 0.08 ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 220),
        reported: `r = ${bestR.raw}, r² = ${repStr}`,
        computed: `r² = (${bestR.raw})² = ${expStr}`,
        explanation: `For a bivariate correlation r = ${bestR.raw}, exact squared variance explained is r² = ${expStr}, contradicting reported ${repStr} (discrepancy ${(bestDiff * 100).toFixed(1)} percentage points).`,
        assumption:
          "Applies to bivariate correlation r paired directly with its own r² / shared variance (not multiple-regression R²).",
      });
    }
  }
}

function checkCorrelationTriple(
  r12: NumVal,
  r13: NumVal,
  r23: NumVal,
  labelStr: string,
  excerpt: string,
  seen: Set<string>,
  findings: AdvancedFinding[],
): void {
  if (
    Math.abs(r12.val) >= 1 ||
    Math.abs(r13.val) >= 1 ||
    Math.abs(r23.val) >= 1
  ) {
    return;
  }

  let maxDet = Number.NEGATIVE_INFINITY;
  const aList = [
    Math.max(-0.9999, r12.val - r12.halfUlp),
    r12.val,
    Math.min(0.9999, r12.val + r12.halfUlp),
  ];
  const bList = [
    Math.max(-0.9999, r13.val - r13.halfUlp),
    r13.val,
    Math.min(0.9999, r13.val + r13.halfUlp),
  ];
  const cList = [
    Math.max(-0.9999, r23.val - r23.halfUlp),
    r23.val,
    Math.min(0.9999, r23.val + r23.halfUlp),
  ];
  for (const a of aList) {
    for (const b of bList) {
      for (const c of cList) {
        const d = computeCorrelationDet3(a, b, c);
        if (d > maxDet) maxDet = d;
      }
    }
  }

  if (maxDet >= -0.005) return;

  const bounds = computeCorrelationTriangleBounds(r12.val, r23.val);
  if (!bounds) return;
  const violation =
    r13.val < bounds.lo
      ? bounds.lo - r13.val
      : r13.val > bounds.hi
        ? r13.val - bounds.hi
        : 0;
  if (violation <= 0.025) return;

  const sortedKey = [r12.raw, r13.raw, r23.raw].toSorted().join(":");
  const key = `corr-tri:${sortedKey}`;
  if (seen.has(key)) return;
  seen.add(key);

  const exactDet = computeCorrelationDet3(r12.val, r13.val, r23.val);
  findings.push({
    id: `psych-corr-tri-${findings.length + 1}`,
    detector: "psych_corr_r_to_r2",
    label: `Correlation triple violates Cauchy–Schwarz triangle inequality (${labelStr})`,
    severity: "CRITICAL",
    excerpt: excerpt.slice(0, 220),
    reported: `r₁₂ = ${r12.raw}, r₂₃ = ${r23.raw}, r₁₃ = ${r13.raw}`,
    computed: `r₁₃ ∈ [${bounds.lo.toFixed(3)}, ${bounds.hi.toFixed(3)}] (det(R) = ${exactDet.toFixed(4)} < 0, max box det = ${maxDet.toFixed(4)})`,
    explanation: `On a single sample, positive semi-definiteness requires r₁₃ ∈ [r₁₂r₂₃ ± √((1−r₁₂²)(1−r₂₃²))] = [${bounds.lo.toFixed(3)}, ${bounds.hi.toFixed(3)}]. Reported r₁₃ = ${r13.raw} yields det(R) = ${exactDet.toFixed(4)} < 0 even across full rounding bounds.`,
    assumption:
      "Applies to three pairwise correlations computed on the same complete sample (not pairwise-deleted subsets or different cohorts).",
  });
}

export function scanCorrRToR2(
  text: string,
  preNorm?: string,
  preLines?: string[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = preNorm ?? normalizeText(text);
  const lines = preLines ?? norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const captionCtx = lines.slice(Math.max(0, i - 5), i + 1).join(" ");
    if (MULTI_REG_R2_CUE.test(`${captionCtx} ${line}`)) continue;

    const rCols: Array<{ idx: number; isSpearman: boolean }> = [];
    let r2Col = -1;
    let r2ColIsPct = false;
    let hasSeparateSlopeCol = false;
    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      const hClean = h.replace(/\s*\([^)]*\)/g, "").trim();
      if (/^(?:pearson['’]?s?\s+r|spearman['’]?s?\s+(?:r|ρ|rho)|r|ρ|rho)$/i.test(hClean)) {
        rCols.push({
          idx: c,
          isSpearman: SPEARMAN_CUE.test(hClean) || hClean === "ρ" || /^rho$/i.test(hClean),
        });
      } else if (
        /^(?:r\s*[²2]|shared\s+variance|variance\s+explained|coefficient\s+of\s+determination)$/i.test(
          hClean,
        ) &&
        !/\b(?:adj|Δ|delta|nagelkerke|cox|mcfadden|pseudo|sr|partial|semi)\b/i.test(h)
      ) {
        r2Col = c;
        r2ColIsPct = /%/.test(h);
      } else if (/^(?:b|β|beta|slope|regression)$/i.test(hClean) || /\b(?:ci\s*lower|ci\s*upper)\b/i.test(h)) {
        hasSeparateSlopeCol = true;
      }
    }

    if (rCols.length === 0 || r2Col === -1) continue;
    const allSpearmanWithRegression =
      rCols.every((rc) => rc.isSpearman) &&
      (hasSeparateSlopeCol || /\bregression\b/i.test(`${captionCtx} ${line}`));
    if (allSpearmanWithRegression) continue;

    const rows: string[][] = [];
    const footLines: string[] = [];
    for (let r = i + 1; r < Math.min(lines.length, i + 45); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) {
        if (rl.trim().length > 0) footLines.push(rl);
        if (footLines.length >= 3) break;
        continue;
      }
      if (footLines.length > 0) break;
      rows.push(rl.split("\t").map((c) => c.trim()));
    }
    if (MULTI_REG_R2_CUE.test(footLines.join(" "))) continue;

    for (const cells of rows) {
      const rowLabel = cells[0] || cells[1] || "Row";
      const r2CellRaw = cells[r2Col] ?? "";
      const r2Num = parseLeadingNum(r2CellRaw);
      if (!r2Num) continue;
      if (r2ColIsPct && !r2Num.isPercent) {
        r2Num.isPercent = true;
      }
      const rVals: NumVal[] = [];
      for (const rc of rCols) {
        const rv = parseLeadingNum(cells[rc.idx] ?? "");
        if (rv && Math.abs(rv.val) <= 1.005) rVals.push(rv);
      }
      if (rVals.length === 0) continue;
      checkRToR2Pair(rVals, r2Num, false, cells.join("\t"), rowLabel, seen, findings);
    }
  }

  const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
  for (const sent of sentences) {
    if (sent.length < 18 || sent.length > 900) continue;

    if (!MULTI_REG_R2_CUE.test(sent)) {
      const directR2Re =
        /(?:^|[\s(,;])(?:(?:pearson['’]?s?|spearman['’]?s?)\s+)?(r|ρ|rho)\s*(?:\(\s*\d{1,5}\s*\))?\s*=\s*([+-−–—]?0?\.\d+)\s*(?:[,;]\s*|\s*\(\s*|\s+and\s+)(?:(r\s*[²2]|R\s*[²2])\s*=\s*(\d+(?:\.\d+)?|\.\d+)\s*(%?)|(?:which\s+)?(?:explain(?:s|ing|ed)|account(?:s|ing|ed)\s+for|correspond(?:s|ing)\s+to)\s+(?:approximately\s+|about\s+|roughly\s+|~\s*)?(\d{1,3}(?:\.\d+)?)\s*%\s*(?:of\s+(?:the\s+)?)?(?:shared\s+|common\s+|total\s+)?variance)/gi;
      for (const m of sent.matchAll(directR2Re)) {
        const rSym = m[1] ?? "";
        const rRaw = m[2];
        const r2Sym = m[3] ?? "";
        const r2Raw = m[4] ?? m[6];
        const hasPct = Boolean(m[5] || m[6]);
        if (!rRaw || !r2Raw) continue;
        if ((rSym === "ρ" || /^rho$/i.test(rSym)) && r2Sym.startsWith("R")) continue;
        const rNum = parseNum(rRaw);
        const r2Num = parseNum(`${r2Raw}${hasPct ? "%" : ""}`);
        if (!rNum || !r2Num) continue;
        if (Math.abs(rNum.val) > 1.005) continue;
        const isApprox = /\b(?:approximately|about|roughly|nearly|almost)\b|~/i.test(m[0]);
        checkRToR2Pair(
          [rNum],
          r2Num,
          isApprox,
          sent,
          "prose bivariate correlation",
          seen,
          findings,
        );
      }
    }

    if (!TRIANGLE_SKIP_CUE.test(sent)) {
      const r12M = sent.match(/\br[_\s]?(?:12|1,2|xy|ab)\s*=\s*([+-−–—]?0?\.\d+)/i);
      const r13M = sent.match(/\br[_\s]?(?:13|1,3|xz|ac)\s*=\s*([+-−–—]?0?\.\d+)/i);
      const r23M = sent.match(/\br[_\s]?(?:23|2,3|yz|bc)\s*=\s*([+-−–—]?0?\.\d+)/i);
      if (r12M?.[1] && r13M?.[1] && r23M?.[1]) {
        const r12 = parseNum(r12M[1]);
        const r13 = parseNum(r13M[1]);
        const r23 = parseNum(r23M[1]);
        if (r12 && r13 && r23) {
          checkCorrelationTriple(
            r12,
            r13,
            r23,
            "indexed triple",
            sent,
            seen,
            findings,
          );
        }
      }

      const namedEdges: Array<{ a: string; b: string; r: NumVal }> = [];
      const edgeRe =
        /\bbetween\s+([A-Za-z][A-Za-z0-9_-]{1,24})\s+and\s+([A-Za-z][A-Za-z0-9_-]{1,24})\s+(?:was|were|is)\s+(?:r|ρ|rho)\s*(?:\(\s*\d{1,5}\s*\))?\s*=\s*([+-−–—]?0?\.\d+)/gi;
      for (const em of sent.matchAll(edgeRe)) {
        const a = (em[1] ?? "").toLowerCase();
        const b = (em[2] ?? "").toLowerCase();
        const r = parseNum(em[3] ?? "");
        if (!a || !b || a === b || !r || Math.abs(r.val) >= 1) continue;
        namedEdges.push({ a, b, r });
      }
      if (namedEdges.length >= 3) {
        const edgeMap = new Map<string, NumVal>();
        const nodes = new Set<string>();
        for (const e of namedEdges) {
          const [u, v] = e.a < e.b ? [e.a, e.b] : [e.b, e.a];
          edgeMap.set(`${u}|${v}`, e.r);
          nodes.add(u);
          nodes.add(v);
        }
        const nodeList = [...nodes];
        for (let a = 0; a < nodeList.length; a++) {
          for (let b = a + 1; b < nodeList.length; b++) {
            for (let c = b + 1; c < nodeList.length; c++) {
              const u = nodeList[a];
              const v = nodeList[b];
              const w = nodeList[c];
              if (!u || !v || !w) continue;
              const e12 = edgeMap.get(u < v ? `${u}|${v}` : `${v}|${u}`);
              const e13 = edgeMap.get(u < w ? `${u}|${w}` : `${w}|${u}`);
              const e23 = edgeMap.get(v < w ? `${v}|${w}` : `${w}|${v}`);
              if (e12 && e13 && e23) {
                checkCorrelationTriple(
                  e12,
                  e13,
                  e23,
                  `${u}/${v}/${w}`,
                  sent,
                  seen,
                  findings,
                );
              }
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanPsychometricsWave16Corr(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 16) return [];
  const norm = normalizeText(text);
  const lines = norm.includes("\t") ? norm.split(/\r?\n/) : [];
  return [
    ...scanFisherRDiff(text, norm, lines),
    ...scanFisherRCi(text, norm),
    ...scanSteigerDepCorr(text, norm, lines),
    ...scanCorrRToR2(text, norm, lines),
  ];
}
