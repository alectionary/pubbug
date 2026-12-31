import type { AdvancedFinding } from "./advanced";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-");
}

function cleanHeader(raw: string): string {
  return raw
    .replace(/\\documentclass[\s\S]*?\\begin\{document\}/g, "")
    .replace(/\\end\{document\}/g, "")
    .replace(/\\boldsymbol\b|\\mathbf\b|\\mathrm\b|\\text\b|\\mathit\b/g, "")
    .replace(/\\tau/g, "τ")
    .replace(/\\sigma/g, "σ")
    .replace(/\\rho/g, "ρ")
    .replace(/[$^{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseNum(raw: string): NumVal | null {
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/^-\s+(?=\d|\.)/, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡]+)?$/);
  if (!m?.[1]) return null;
  const numStr = m[1];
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
    .replace(/[−–—]/g, "-")
    .replace(/^-\s+(?=\d|\.)/, "-");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*[[(]/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function parseInterval(raw: string): { lo: NumVal; hi: NumVal } | null {
  const s = raw
    .trim()
    .replace(/^[([ ]+/, "")
    .replace(/[)\] ]+$/, "");
  const m = s.match(
    /^([−–—-]?\s*(?:\d+(?:\.\d+)?|\.\d+))(?:\s*%)?\s*(?:to|,|;|–|—|\s+-\s+|\s+-\s*|(?<=\d)-(?=-?\d))\s*([−–—-]?\s*(?:\d+(?:\.\d+)?|\.\d+))(?:\s*%)?$/i,
  );
  if (!m?.[1] || !m?.[2]) return null;
  const lo = parseNum(m[1]);
  const hi = parseNum(m[2]);
  if (!lo || !hi) return null;
  return { lo, hi };
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function logGamma(z: number): number {
  const g = 7;
  const c = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  let x = z;
  if (x < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  }
  x -= 1;
  let a = c[0] ?? 1;
  const t = x + g + 0.5;
  for (let i = 1; i < c.length; i++) {
    a += (c[i] ?? 0) / (x + i);
  }
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

export function chiSquareUpperTail(x: number, df: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(df) || df <= 0) return Number.NaN;
  if (x <= 0) return 1;
  const a = df / 2;
  const z = x / 2;
  const gln = logGamma(a);
  if (z < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 200; n++) {
      ap += 1;
      del *= z / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-12) break;
    }
    const pLower = sum * Math.exp(-z + a * Math.log(z) - gln);
    return Math.max(0, Math.min(1, 1 - pLower));
  }
  let b = z + 1 - a;
  let c = 1 / 1e-30;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return Math.max(0, Math.min(1, Math.exp(-z + a * Math.log(z) - gln) * h));
}

export function computeHigginsI2FromQ(q: number, df: number): number {
  if (!Number.isFinite(q) || !Number.isFinite(df) || q < 0 || df <= 0) return Number.NaN;
  if (q <= df) return 0;
  return (100 * (q - df)) / q;
}

export function computeH2FromI2(i2Pct: number): number {
  if (!Number.isFinite(i2Pct) || i2Pct < 0 || i2Pct >= 100) return Number.NaN;
  return 1 / (1 - i2Pct / 100);
}

export function computeIcc2FromIcc1AndK(icc1: number, k: number): number {
  if (!Number.isFinite(icc1) || !Number.isFinite(k) || icc1 < 0 || icc1 > 1 || k <= 0) {
    return Number.NaN;
  }
  const denom = 1 + (k - 1) * icc1;
  return denom > 0 ? (k * icc1) / denom : Number.NaN;
}

export function computeDeffFromIcc1AndK(icc1: number, k: number): number {
  if (!Number.isFinite(icc1) || !Number.isFinite(k) || icc1 < 0 || icc1 > 1 || k < 1) {
    return Number.NaN;
  }
  return 1 + (k - 1) * icc1;
}

export function computeDeffFromIcc1AndIcc2(icc1: number, icc2: number): number {
  if (
    !Number.isFinite(icc1) ||
    !Number.isFinite(icc2) ||
    icc1 < 0 ||
    icc1 >= 1 ||
    icc2 < 0 ||
    icc2 >= 1
  ) {
    return Number.NaN;
  }
  return (1 - icc1) / (1 - icc2);
}

export function computeIcc2FromIcc1AndDeff(icc1: number, deff: number): number {
  if (!Number.isFinite(icc1) || !Number.isFinite(deff) || icc1 < 0 || icc1 > 1 || deff <= 0) {
    return Number.NaN;
  }
  return 1 - (1 - icc1) / deff;
}

export function computeBlandAltmanLoa(
  bias: number,
  sdDiff: number,
  mult = 1.96,
): { lower: number; upper: number } {
  if (!Number.isFinite(bias) || !Number.isFinite(sdDiff) || !Number.isFinite(mult) || sdDiff < 0) {
    return { lower: Number.NaN, upper: Number.NaN };
  }
  return { lower: bias - mult * sdDiff, upper: bias + mult * sdDiff };
}

export function computeHunterSchmidtCv80(
  rhoBar: number,
  sdRho: number,
): { lower: number; upper: number } {
  if (!Number.isFinite(rhoBar) || !Number.isFinite(sdRho) || sdRho < 0) {
    return { lower: Number.NaN, upper: Number.NaN };
  }
  const z80 = 1.2815515655446004;
  return { lower: rhoBar - z80 * sdRho, upper: rhoBar + z80 * sdRho };
}

function parsePBound(raw: string): { kind: "eq" | "lt" | "gt"; val: number } | null {
  const s = raw.trim().replace(/[−–—]/g, "-");
  const m = s.match(/^([<>≤≥]?)\s*(?:p\s*[=<>≤≥]?\s*)?(0?\.\d+|1(?:\.0+)?)$/i);
  if (!m?.[2]) return null;
  const v = Number(m[2]);
  if (!Number.isFinite(v) || v < 0 || v > 1) return null;
  const op = m[1] ?? "";
  if (op === "<" || op === "≤") return { kind: "lt", val: v };
  if (op === ">" || op === "≥") return { kind: "gt", val: v };
  return { kind: "eq", val: v };
}

export function scanMetaHeterogeneity(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/meta[\s-]*analy|cochran|heterogeneity|\bi\s*²\b|\bi2\s*(?:\(\s*%\s*\)|=\s*\d)|prediction\s*interval|validity\s*generalization/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const docIsMultilevelMeta =
    /three[\s-]*level|3[\s-]*level|\brma\.mv\b|multilevel\s*meta|i\s*[2²]\s*l\s*2|σ\s*[2²]\s*l\s*2/i.test(
      norm,
    );
  const docUsesRemlOrTauI2 =
    /\breml\b|\bmetafor\b|paule[\s-]*mandel|sidik[\s-]*jonkman|restricted\s*maximum\s*likelihood|hartung[\s-]*knapp|\bml\s*estimator/i.test(
      norm,
    );
  const docUsesQBasedI2 =
    /dersimonian|revman|review\s*manager|comprehensive\s*meta[\s-]*analysis|\bcma\b|\bmetan\b/i.test(
      norm,
    ) && !docUsesRemlOrTauI2;

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;
    const cleanHdr = hdr.map((h) => cleanHeader(h));

    const tblCtx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
    const isMetaReg =
      /meta[\s-]*regression|moderator|\bqm\b|regression\s*coefficient/i.test(tblCtx) ||
      cleanHdr.some((h) => /regression\s*coef|\bqm\b|moderator/i.test(h));
    const isThreeLevelTbl =
      docIsMultilevelMeta &&
      cleanHdr.some((h) => /l\s*2|l\s*3|level\s*2|level\s*3/i.test(h));
    if (isThreeLevelTbl) continue;

    const kCol = cleanHdr.findIndex((h) =>
      /^(?:k|studies(?:\s*,\s*n)?|no\.?\s*of\s*studies|number\s*of\s*studies|independent\s*studies|n\s*primary\s*studies)$/i.test(
        h,
      ),
    );
    const dfCol = cleanHdr.findIndex((h) => /^df$/i.test(h));
    const qCol = cleanHdr.findIndex(
      (h) =>
        /^(?:cochran(?:'?s)?\s*)?q(?:\s*(?:test|stat(?:istic)?))?(?:\s*\(\s*(?:p(?:-?value)?|df)\s*\))?$/i.test(
          h,
        ) && !/q\s*_?\s*[mbe]|between|subgroup|mod/i.test(h),
    );
    const hasSiblingIndexCols = cleanHdr.some((h) => /^[io]\s*_?\s*[134]$/i.test(h));
    const rawI2Col = hasSiblingIndexCols
      ? -1
      : cleanHdr.findIndex(
          (h) =>
            /^i\s*[2²](?:\s*,?\s*(?:\(\s*%\s*\)|%))?$/i.test(h) && !/l\s*[23]|p\s*value/i.test(h),
        );
    const h2Col = cleanHdr.findIndex((h) => /^h\s*[2²]$/i.test(h));
    const tau2Col = cleanHdr.findIndex((h) => /^(?:τ|tau)\s*[2²]$/i.test(h));
    const pQCol = cleanHdr.findIndex((h) =>
      /^(?:q\s*[-–—]?\s*p(?:-?value)?|p\s*_?\s*q|p\s*\(\s*q\s*\)|p\s*heterogeneity|i\s*[2²]\s*p\s*value)$/i.test(
        h,
      ),
    );
    const ciCol = cleanHdr.findIndex((h) =>
      /^(?:(?:bonferroni|adjusted|pooled|random[- ]?effects)?\s*)?(?:95%\s*)?ci(?:\s*\(\s*95%\s*\))?$|^(?:effect|pooled|or|rr|hr|smd|g|d|r)\s*\(\s*(?:bonferroni\s+)?(?:95%\s*)?ci\s*\)$/i.test(
        h,
      ),
    );
    const piCol = cleanHdr.findIndex((h) =>
      /^(?:95%\s*)?(?:pi|prediction\s*interval)(?:\s*\(\s*95%\s*\))?$/i.test(h),
    );

    const hasMetaCompanionCol =
      qCol !== -1 || h2Col !== -1 || tau2Col !== -1 || pQCol !== -1 || kCol !== -1 || ciCol !== -1;
    const rawI2Hdr = rawI2Col !== -1 ? (cleanHdr[rawI2Col] ?? "") : "";
    const i2HdrExplicit = /²|%/.test(rawI2Hdr);
    const tblHasMetaCue =
      /meta[\s-]*analy|cochran|heterogeneity|pooled|random[\s-]*effects|fixed[\s-]*effects|forest/i.test(
        tblCtx,
      );
    const i2Col =
      rawI2Col !== -1 && (i2HdrExplicit || hasMetaCompanionCol || tblHasMetaCue) ? rawI2Col : -1;

    if (
      qCol === -1 &&
      i2Col === -1 &&
      !(ciCol !== -1 && piCol !== -1)
    ) {
      continue;
    }

    for (let r = i + 1; r < Math.min(lines.length, i + 120); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const rowLabel = cells[0] || `Row ${r - i}`;
      if (/subgroup\s*diff|test\s*for\s*subgroup|between[\s-]*group/i.test(rowLabel)) continue;

      const kNum = kCol !== -1 ? parseLeadingNum(cells[kCol] ?? "") : null;
      const dfDirect = dfCol !== -1 ? parseLeadingNum(cells[dfCol] ?? "") : null;
      const qCell = qCol !== -1 ? (cells[qCol] ?? "") : "";
      const qNum = qCol !== -1 ? parseLeadingNum(qCell) : null;
      const i2RawCell = i2Col !== -1 ? (cells[i2Col] ?? "") : "";
      const isStackedDashI2 =
        /^-\s+\d/.test(i2RawCell.trim()) &&
        cells.filter((c, ci) => ci !== i2Col && /^-\s+\S/.test(c.trim())).length >= 1;
      const i2Num = i2Col !== -1 && !isStackedDashI2 ? parseLeadingNum(i2RawCell) : null;
      const h2Num = h2Col !== -1 ? parseLeadingNum(cells[h2Col] ?? "") : null;
      const tau2Num = tau2Col !== -1 ? parseLeadingNum(cells[tau2Col] ?? "") : null;

      let dfVal: number | null = null;
      if (dfDirect && Number.isInteger(dfDirect.val) && dfDirect.val >= 1) {
        dfVal = dfDirect.val;
      } else if (qCol !== -1 && /\(\s*df\s*\)/i.test(cleanHdr[qCol] ?? "")) {
        const dfParen = qCell.match(/\(\s*(\d+)\s*\)/);
        if (dfParen?.[1]) dfVal = Number(dfParen[1]);
      } else if (!isMetaReg && kNum && Number.isInteger(kNum.val) && kNum.val >= 2 && kNum.val <= 5000) {
        dfVal = kNum.val - 1;
      }

      let pQBound: { kind: "eq" | "lt" | "gt"; val: number } | null = null;
      if (pQCol !== -1) {
        pQBound = parsePBound(cells[pQCol] ?? "");
      } else if (qCol !== -1 && /\(\s*p(?:-?value)?\s*\)/i.test(cleanHdr[qCol] ?? "")) {
        const pParen = qCell.match(/\(\s*([<>≤≥]?\s*0?\.\d+)\s*\)/);
        if (pParen?.[1]) pQBound = parsePBound(pParen[1]);
      }

      if (i2Num) {
        const i2Pct = i2Num.val;
        if (i2Pct < -0.5 || i2Pct > 100.5) {
          const key = `meta-i2-bound:${i}:${rowLabel}:${i2Num.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-meta-i2-${findings.length + 1}`,
              detector: "psych_meta_heterogeneity",
              label: `Impossible meta-analysis I² outside [0%, 100%] (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `I² = ${i2Num.raw}%`,
              computed: "0% ≤ I² ≤ 100% always",
              explanation: `Higgins' heterogeneity index I² is a proportion bounded in [0%, 100%]; reported I² = ${i2Num.raw}% is impossible.`,
              assumption: "Applies to Higgins & Thompson I² heterogeneity percentage.",
            });
          }
        }

        if (h2Num && h2Num.val >= 1 && i2Pct >= 0 && i2Pct < 98.5) {
          const expH2 = computeH2FromI2(i2Pct);
          const h2Lo = computeH2FromI2(Math.max(0, i2Pct - i2Num.halfUlp - 0.5));
          const h2Hi = computeH2FromI2(Math.min(99.5, i2Pct + i2Num.halfUlp + 0.5));
          if (h2Num.val + h2Num.halfUlp < h2Lo - 0.15 || h2Num.val - h2Num.halfUlp > h2Hi + 0.15) {
            const key = `meta-h2-i2:${i}:${rowLabel}:${i2Num.raw}:${h2Num.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-meta-h2-${findings.length + 1}`,
                detector: "psych_meta_heterogeneity",
                label: `Meta-analysis H² contradicts I² (${rowLabel})`,
                severity: "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `I² = ${i2Num.raw}%, H² = ${h2Num.raw}`,
                computed: `H² = 1 / (1 − I²/100) = ${expH2.toFixed(2)}`,
                explanation: `Under both Cochran Q-based and variance-component definitions, H² = 1 / (1 − I²/100) = ${expH2.toFixed(2)}, contradicting printed H² = ${h2Num.raw}.`,
                assumption: "Applies when I² and H² summarize the same meta-analysis model.",
              });
            }
          }
        }

        const isSmallScalePropMeta =
          /prevalence|seroprevalence|proportion|incidence|freeman[\s-]*tukey|double[\s-]*arcsine|logit\s+transform/i.test(
            norm,
          );
        const tau2RoundingLikely =
          tau2Num !== null && tau2Num.decimals <= 2 && (i2Pct < 30 || isSmallScalePropMeta);
        if (tau2Num && tau2Num.decimals >= 2 && tau2Num.val === 0 && i2Pct > 10 && !tau2RoundingLikely) {
          const key = `meta-tau0-i2:${i}:${rowLabel}:${tau2Num.raw}:${i2Num.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-meta-tau0-${findings.length + 1}`,
              detector: "psych_meta_heterogeneity",
              label: `Meta-analysis reports τ² = 0 with substantial I² (${rowLabel})`,
              severity: "HIGH",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `τ² = ${tau2Num.raw}, I² = ${i2Num.raw}%`,
              computed: "τ² = 0 implies I² = 0% (for standard non-tiny within-study variance)",
              explanation: `Reported between-study variance τ² = ${tau2Num.raw} contradicts I² = ${i2Num.raw}%, unless within-study sampling variance is orders of magnitude below 10⁻³.`,
              assumption: "Verify τ² was not rounded from a tiny positive value on a very small outcome scale.",
            });
          }
        }

        if (pQBound && pQBound.kind === "lt" && pQBound.val <= 0.01 && i2Pct === 0) {
          const key = `meta-pq-i20:${i}:${rowLabel}:${pQBound.val}:${i2Num.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-meta-pq0-${findings.length + 1}`,
              detector: "psych_meta_heterogeneity",
              label: `Contradictory heterogeneity: significant Cochran p < ${pQBound.val} with I² = 0% (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `p_Q < ${pQBound.val}, I² = ${i2Num.raw}%`,
              computed: "p_Q < 0.01 requires Q > df, so I² > 0%",
              explanation: `A Cochran Q test with p < ${pQBound.val} mathematically requires Q > df (excess heterogeneity above sampling error), contradicting I² = 0%.`,
              assumption: "Applies when p and I² evaluate heterogeneity for the same pooled estimate.",
            });
          }
        }
      }

      if (qNum && qNum.val >= 0 && dfVal !== null && dfVal >= 1) {
        if (pQBound) {
          const pLo = chiSquareUpperTail(qNum.val + qNum.halfUlp, dfVal);
          const pHi = chiSquareUpperTail(Math.max(0, qNum.val - qNum.halfUlp), dfVal);
          const pMid = chiSquareUpperTail(qNum.val, dfVal);
          const mismatch =
            (pQBound.kind === "lt" && pLo > Math.max(pQBound.val * 3, pQBound.val + 0.08)) ||
            (pQBound.kind === "gt" && pHi < Math.min(pQBound.val / 3, pQBound.val - 0.04)) ||
            (pQBound.kind === "eq" &&
              (pQBound.val < pLo - 0.06 || pQBound.val > pHi + 0.06) &&
              Math.max(pQBound.val / Math.max(pMid, 1e-6), pMid / Math.max(pQBound.val, 1e-6)) > 2.5);
          if (mismatch) {
            const key = `meta-q-p:${i}:${rowLabel}:${qNum.raw}:${dfVal}:${pQBound.val}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-meta-qp-${findings.length + 1}`,
                detector: "psych_meta_heterogeneity",
                label: `Cochran's Q contradicts heterogeneity p-value (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Q = ${qNum.raw}, df = ${dfVal}, p = ${pQBound.kind === "lt" ? "<" : pQBound.kind === "gt" ? ">" : ""}${pQBound.val}`,
                computed: `Exact χ²(${dfVal}) upper tail p = ${pMid < 0.0001 ? "<0.0001" : pMid.toFixed(4)}`,
                explanation: `Cochran's Q = ${qNum.raw} on df = ${dfVal} corresponds to p = ${pMid < 0.0001 ? "<0.0001" : pMid.toFixed(4)}, contradicting printed p.`,
                assumption: "Applies to standard univariate Cochran Q heterogeneity tests with df = k − 1.",
              });
            }
          }
        }

        if (i2Num && i2Num.val >= 0 && i2Num.val <= 100) {
          const expI2 = computeHigginsI2FromQ(qNum.val, dfVal);
          const i2Lo = computeHigginsI2FromQ(Math.max(0, qNum.val - qNum.halfUlp), dfVal);
          const i2Hi = computeHigginsI2FromQ(qNum.val + qNum.halfUlp, dfVal);
          const catastrophic = qNum.val <= dfVal - 0.1 && i2Num.val > 35;
          const exactMismatch =
            docUsesQBasedI2 &&
            (i2Num.val + i2Num.halfUlp < i2Lo - 5.0 || i2Num.val - i2Num.halfUlp > i2Hi + 5.0);
          if (catastrophic || exactMismatch) {
            const key = `meta-q-i2:${i}:${rowLabel}:${qNum.raw}:${dfVal}:${i2Num.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-meta-qi2-${findings.length + 1}`,
                detector: "psych_meta_heterogeneity",
                label: `Meta-analysis I² contradicts Cochran's Q and df (${rowLabel})`,
                severity: catastrophic || Math.abs(i2Num.val - expI2) > 15 ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Q = ${qNum.raw}, df = ${dfVal}, I² = ${i2Num.raw}%`,
                computed: `I² = max(0, (Q − df) / Q) × 100% = ${expI2.toFixed(1)}%`,
                explanation: `With Cochran's Q = ${qNum.raw} and df = ${dfVal}, Higgins' Q-based I² is ${expI2.toFixed(1)}%, contradicting printed ${i2Num.raw}%.`,
                assumption:
                  "Applies to Q-based I² (RevMan/CMA/DerSimonian–Laird) or impossible Q ≤ df with high I².",
              });
            }
          }
        }
      }

      if (ciCol !== -1 && piCol !== -1) {
        const ciCell = cells[ciCol] ?? "";
        const piCell = cells[piCol] ?? "";
        const ciBracket = ciCell.match(/[[(]([^)\]]+)[\])]/);
        const ciIv = parseInterval(ciBracket?.[1] ?? ciCell);
        const piBracket = piCell.match(/[[(]([^)\]]+)[\])]/);
        const piIv = parseInterval(piBracket?.[1] ?? piCell);
        const scaleMismatch =
          /equivalent\s*odds|\beor\b/i.test(tblCtx) ||
          (ciIv !== null &&
            piIv !== null &&
            ciIv.lo.val < -0.05 &&
            piIv.lo.val > 0 &&
            (ciIv.hi.val <= 0.5 || piIv.hi.val > 5 * Math.max(1, Math.abs(ciIv.hi.val))));
        if (
          ciIv &&
          piIv &&
          !scaleMismatch &&
          ciIv.hi.val > ciIv.lo.val &&
          piIv.hi.val > piIv.lo.val
        ) {
          const tolLo = ciIv.lo.halfUlp + piIv.lo.halfUlp + 0.02;
          const tolHi = ciIv.hi.halfUlp + piIv.hi.halfUlp + 0.02;
          if (piIv.lo.val > ciIv.lo.val + tolLo || piIv.hi.val < ciIv.hi.val - tolHi) {
            const key = `meta-pi-ci:${i}:${rowLabel}:${ciCell}:${piCell}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-meta-pi-${findings.length + 1}`,
                detector: "psych_meta_heterogeneity",
                label: `Impossible meta-analysis interval: 95% PI narrower than 95% CI (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `95% CI = [${ciIv.lo.raw}, ${ciIv.hi.raw}], 95% PI = [${piIv.lo.raw}, ${piIv.hi.raw}]`,
                computed: "95% Prediction Interval must contain the 95% Confidence Interval",
                explanation: `A random-effects 95% prediction interval incorporates between-study variance τ² in addition to the standard error of the pooled mean, so it cannot lie inside the 95% confidence interval.`,
                assumption: "Applies to 95% CI and 95% PI for the same pooled effect on the same scale.",
              });
            }
          }
        }
      }

      for (const cell of cells) {
        const contra = cell.match(
          /significant\s+heterogeneity\s*\(\s*p\s*<\s*(0?\.\d+)\s*;\s*i\s*[2²]\s*=\s*0(?:\.0+)?\s*%\s*\)/i,
        );
        if (contra?.[1] && Number(contra[1]) <= 0.01) {
          const key = `meta-cell-pq0:${i}:${rowLabel}:${contra[1]}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-meta-pq0-${findings.length + 1}`,
              detector: "psych_meta_heterogeneity",
              label: `Contradictory heterogeneity: p < ${contra[1]} with I² = 0% (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: contra[0],
              computed: "Significant Cochran Q (p < 0.01) requires Q > df and I² > 0%",
              explanation: `Reporting statistically significant heterogeneity (p < ${contra[1]}) simultaneously with I² = 0% is mathematically contradictory because p < 0.01 requires Q > df.`,
              assumption: "Applies when p and I² describe the same heterogeneity test.",
            });
          }
        }
      }
    }
  }

  const proseHetContraRe =
    /(?:significant\s+heterogeneity|cochran(?:'?s)?\s*q)[^.;\n]{0,40}\(\s*p\s*<\s*(0?\.\d+)\s*[,;]\s*i\s*[2²]\s*=\s*0(?:\.0+)?\s*%\s*\)/gi;
  for (const m of norm.matchAll(proseHetContraRe)) {
    const pVal = Number(m[1] ?? "1");
    if (!Number.isFinite(pVal) || pVal > 0.01) continue;
    const key = `meta-prose-pq0:${pVal}:${(m.index ?? 0) >> 6}`;
    if (!seen.has(key)) {
      seen.add(key);
      findings.push({
        id: `psych-meta-pq0-${findings.length + 1}`,
        detector: "psych_meta_heterogeneity",
        label: `Contradictory heterogeneity: p < ${m[1]} with I² = 0%`,
        severity: "CRITICAL",
        excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 180),
        reported: m[0].replace(/\s+/g, " ").trim(),
        computed: "Significant Cochran Q (p < 0.01) requires Q > df and I² > 0%",
        explanation: `Reporting statistically significant heterogeneity (p < ${m[1]}) simultaneously with I² = 0% is mathematically contradictory because p < 0.01 requires Q > df.`,
        assumption: "Applies when p and I² describe the same heterogeneity test.",
      });
    }
  }

  const proseQDfI2Re =
    /\bQ\s*\(\s*(?:df\s*=\s*)?(\d+)\s*\)\s*=\s*(\d+(?:\.\d+)?)\s*[,;]\s*p\s*([=<>≤≥])\s*(0?\.\d+)(?:\s*[,;]\s*I\s*[2²]\s*=\s*(\d+(?:\.\d+)?)\s*%)?/gi;
  for (const m of norm.matchAll(proseQDfI2Re)) {
    const dfVal = Number(m[1]);
    const qNum = parseNum(m[2] ?? "");
    const op = m[3] ?? "=";
    const pVal = Number(m[4]);
    const i2Num = m[5] ? parseNum(m[5]) : null;
    if (!qNum || !Number.isInteger(dfVal) || dfVal < 1 || dfVal > 5000 || !Number.isFinite(pVal)) {
      continue;
    }
    const pLo = chiSquareUpperTail(qNum.val + qNum.halfUlp, dfVal);
    const pHi = chiSquareUpperTail(Math.max(0, qNum.val - qNum.halfUlp), dfVal);
    const pMid = chiSquareUpperTail(qNum.val, dfVal);
    const mismatch =
      ((op === "<" || op === "≤") && pLo > Math.max(pVal * 3, pVal + 0.08)) ||
      ((op === ">" || op === "≥") && pHi < Math.min(pVal / 3, pVal - 0.04)) ||
      (op === "=" &&
        (pVal < pLo - 0.06 || pVal > pHi + 0.06) &&
        Math.max(pVal / Math.max(pMid, 1e-6), pMid / Math.max(pVal, 1e-6)) > 2.5);
    if (mismatch) {
      const key = `meta-prose-qp:${qNum.raw}:${dfVal}:${op}:${m[4]}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-meta-qp-${findings.length + 1}`,
          detector: "psych_meta_heterogeneity",
          label: `Prose Cochran's Q(${dfVal}) contradicts heterogeneity p-value`,
          severity: "CRITICAL",
          excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 180),
          reported: `Q(${dfVal}) = ${qNum.raw}, p ${op} ${m[4]}`,
          computed: `Exact χ²(${dfVal}) upper tail p = ${pMid < 0.0001 ? "<0.0001" : pMid.toFixed(4)}`,
          explanation: `Cochran's Q(${dfVal}) = ${qNum.raw} corresponds to p = ${pMid < 0.0001 ? "<0.0001" : pMid.toFixed(4)}, contradicting printed p ${op} ${m[4]}.`,
          assumption: "Applies to univariate Cochran Q heterogeneity statistics.",
        });
      }
    }
    if (i2Num && qNum.val <= dfVal - 0.1 && i2Num.val > 35) {
      const key = `meta-prose-qi2:${qNum.raw}:${dfVal}:${i2Num.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-meta-qi2-${findings.length + 1}`,
          detector: "psych_meta_heterogeneity",
          label: `Prose meta-analysis I² contradicts Q ≤ df`,
          severity: "CRITICAL",
          excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 180),
          reported: `Q(${dfVal}) = ${qNum.raw}, I² = ${i2Num.raw}%`,
          computed: "Q ≤ df implies Cochran-based I² = 0%",
          explanation: `When Cochran's Q (${qNum.raw}) does not exceed df (${dfVal}), excess heterogeneity Q − df ≤ 0, contradicting printed I² = ${i2Num.raw}%.`,
          assumption: "Applies to Cochran Q and I² for the same pooled estimate.",
        });
      }
    }
  }

  return findings;
}

export function scanBlandAltmanAndSrm(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  const hasBa = /bland[\s-]*altman|limits?\s*of\s*agreement|\bloa\b/i.test(norm);
  const hasSrm = /standardized\s*response\s*mean|standardised\s*response\s*mean/i.test(norm);
  if (!hasBa && !hasSrm) return findings;

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;
    const cleanHdr = hdr.map((h) => cleanHeader(h));
    const tblCtx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");

    if (
      hasBa &&
      !/non[\s-]*parametric|percentile|quantile|2\.5th|97\.5th|ratio\s*loa|log[\s-]*transform|geometric|regression[\s-]*based\s*loa|proportional\s*bias\s*loa/i.test(
        tblCtx,
      )
    ) {
      const biasCol = cleanHdr.findIndex((h) =>
        /^(?:mean\s*)?(?:bias|diff(?:erence)?)(?:\s*\([^)]*\))?(?:\s*\[[^\]]*\])?$/i.test(h),
      );
      const loCol = cleanHdr.findIndex((h) =>
        /^(?:lower\s*(?:95%\s*)?(?:loa|limit(?:s)?\s*of\s*agreement)|(?:95%\s*)?lo\s*a\s*(?:lower|-|−))(?:\s*\([^)]*\))?$/i.test(
          h,
        ),
      );
      const hiCol = cleanHdr.findIndex((h) =>
        /^(?:upper\s*(?:95%\s*)?(?:loa|limit(?:s)?\s*of\s*agreement)|(?:95%\s*)?lo\s*a\s*(?:upper|\+))(?:\s*\([^)]*\))?$/i.test(
          h,
        ),
      );
      const loaRangeCol = cleanHdr.findIndex((h) =>
        /^(?:95%\s*)?(?:loa|limits?\s*of\s*agreement)(?:\s*\([^)]*\))?$/i.test(h),
      );
      const loaWidthCol = cleanHdr.findIndex((h) => /^(?:loa\s*(?:range|width))$/i.test(h));
      const sdCol = cleanHdr.findIndex((h) =>
        /^(?:sd(?:\s*of)?\s*diff(?:erence)?s?|diff(?:erence)?\s*sd)(?:\s*\([^)]*\))?$/i.test(h),
      );

      const hasSeparateLoa = biasCol !== -1 && loCol !== -1 && hiCol !== -1;
      const hasCombinedLoa = biasCol !== -1 && loaRangeCol !== -1 && !hasSeparateLoa;

      if (hasSeparateLoa || hasCombinedLoa) {
        for (let r = i + 1; r < Math.min(lines.length, i + 100); r++) {
          const rl = lines[r] ?? "";
          if (!rl.includes("\t")) break;
          const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
          const rowLabel = cells[0] || `Row ${r - i}`;
          const biasCell = cells[biasCol] ?? "";
          const biasNum = parseLeadingNum(biasCell);
          if (!biasNum) continue;

          let loNum: NumVal | null = null;
          let hiNum: NumVal | null = null;
          if (hasSeparateLoa) {
            loNum = parseLeadingNum(cells[loCol] ?? "");
            hiNum = parseLeadingNum(cells[hiCol] ?? "");
          } else {
            const iv = parseInterval(cells[loaRangeCol] ?? "");
            if (iv) {
              loNum = iv.lo;
              hiNum = iv.hi;
            }
          }
          if (!loNum || !hiNum) continue;

          if (loNum.val > hiNum.val + 0.01) {
            const key = `ba-order:${i}:${rowLabel}:${loNum.raw}:${hiNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-ba-ord-${findings.length + 1}`,
                detector: "psych_bland_altman_srm",
                label: `Inverted Bland–Altman Limits of Agreement: Lower > Upper (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Lower LoA = ${loNum.raw}, Upper LoA = ${hiNum.raw}`,
                computed: "Lower LoA ≤ Bias ≤ Upper LoA always",
                explanation: `Printed Lower LoA (${loNum.raw}) exceeds Upper LoA (${hiNum.raw}), which is impossible.`,
                assumption: "Applies to standard parametric Bland–Altman limits of agreement.",
              });
            }
            continue;
          }

          const mid = (loNum.val + hiNum.val) / 2;
          const halfW = (hiNum.val - loNum.val) / 2;
          const geomMid =
            loNum.val > 0 && hiNum.val > 0 && biasNum.val > 0 ? Math.sqrt(loNum.val * hiNum.val) : Number.NaN;
          const matchesGeomRatioLoa =
            Number.isFinite(geomMid) &&
            Math.abs(biasNum.val - geomMid) <= biasNum.halfUlp + Math.max(0.02, 0.025 * geomMid);
          const tol =
            biasNum.halfUlp +
            0.5 * (loNum.halfUlp + hiNum.halfUlp) +
            Math.max(0.03, 0.04 * halfW);
          if (Math.abs(mid - biasNum.val) > tol && halfW > 0 && !matchesGeomRatioLoa) {
            const key = `ba-sym:${i}:${rowLabel}:${biasNum.raw}:${loNum.raw}:${hiNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-ba-sym-${findings.length + 1}`,
                detector: "psych_bland_altman_srm",
                label: `Bland–Altman LoA midpoint contradicts reported Bias (${rowLabel})`,
                severity:
                  biasNum.val < loNum.val || biasNum.val > hiNum.val ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Bias = ${biasNum.raw}, LoA = [${loNum.raw}, ${hiNum.raw}]`,
                computed: `(Lower + Upper) / 2 = ${mid.toFixed(3)}`,
                explanation: `Parametric Bland–Altman limits (Bias ± z·SD) are symmetric around Bias; the midpoint of [${loNum.raw}, ${hiNum.raw}] is ${mid.toFixed(3)}, contradicting printed Bias = ${biasNum.raw}.`,
                assumption:
                  "Applies to parametric additive Bland–Altman LoA (not non-parametric percentile or back-transformed log-ratio LoA).",
              });
            }
          }

          if (loaWidthCol !== -1) {
            const wNum = parseLeadingNum(cells[loaWidthCol] ?? "");
            if (wNum && wNum.val > 0) {
              const expW = hiNum.val - loNum.val;
              const wTol = wNum.halfUlp + loNum.halfUlp + hiNum.halfUlp + Math.max(0.02, 0.02 * expW);
              if (Math.abs(wNum.val - expW) > wTol) {
                const key = `ba-width:${i}:${rowLabel}:${wNum.raw}:${expW.toFixed(3)}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `psych-ba-w-${findings.length + 1}`,
                    detector: "psych_bland_altman_srm",
                    label: `Bland–Altman LoA Range contradicts Upper − Lower (${rowLabel})`,
                    severity: "HIGH",
                    excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                    reported: `LoA = [${loNum.raw}, ${hiNum.raw}], Range = ${wNum.raw}`,
                    computed: `Upper − Lower = ${expW.toFixed(3)}`,
                    explanation: `Subtracting Lower LoA (${loNum.raw}) from Upper LoA (${hiNum.raw}) gives ${expW.toFixed(3)}, contradicting printed Range = ${wNum.raw}.`,
                    assumption: "Applies when LoA Range reports Upper LoA minus Lower LoA.",
                  });
                }
              }
            }
          }

          let sdNum: NumVal | null = null;
          if (sdCol !== -1) {
            sdNum = parseLeadingNum(cells[sdCol] ?? "");
          } else if (/mean\s*diff\s*\(\s*sd\s*\)/i.test(cleanHdr[biasCol] ?? "")) {
            const sdM = biasCell.match(/\(\s*(\d+(?:\.\d+)?)\s*\)/);
            if (sdM?.[1]) sdNum = parseNum(sdM[1]);
          }
          if (sdNum && sdNum.val > 0 && halfW > 0 && Math.abs(mid - biasNum.val) <= tol) {
            const multLo =
              Math.max(0, halfW - 0.5 * (loNum.halfUlp + hiNum.halfUlp)) / (sdNum.val + sdNum.halfUlp);
            const multHi =
              (halfW + 0.5 * (loNum.halfUlp + hiNum.halfUlp)) / Math.max(1e-6, sdNum.val - sdNum.halfUlp);
            if (multHi < 1.72 || multLo > 3.25) {
              const key = `ba-sd:${i}:${rowLabel}:${sdNum.raw}:${loNum.raw}:${hiNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                const expLoa = computeBlandAltmanLoa(biasNum.val, sdNum.val, 1.96);
                findings.push({
                  id: `psych-ba-sd-${findings.length + 1}`,
                  detector: "psych_bland_altman_srm",
                  label: `Bland–Altman LoA width contradicts 1.96 × SD_diff (${rowLabel})`,
                  severity: multHi < 1.3 || multLo > 4.0 ? "CRITICAL" : "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `Bias = ${biasNum.raw}, SD_diff = ${sdNum.raw}, LoA = [${loNum.raw}, ${hiNum.raw}]`,
                  computed: `Bias ± 1.96·SD_diff = [${expLoa.lower.toFixed(3)}, ${expLoa.upper.toFixed(3)}] (implied multiplier = ${(halfW / sdNum.val).toFixed(2)}×)`,
                  explanation: `Half-width of [${loNum.raw}, ${hiNum.raw}] is ${halfW.toFixed(3)} = ${(halfW / sdNum.val).toFixed(2)}× SD_diff, outside standard 95% parametric Bland–Altman multipliers (1.96 to small-sample t).`,
                  assumption:
                    "Applies to 95% Bland–Altman limits computed as Bias ± 1.96·SD_diff (or t·SD_diff for small n).",
                });
              }
            }
          }
        }
      }
    }

    if (hasSrm) {
      const srmCol = cleanHdr.findIndex((h) => /^(?:srm|standardized\s*response\s*mean)$/i.test(h));
      const diffCol = cleanHdr.findIndex((h) =>
        /^(?:mean\s*)?(?:diff(?:erence)?s?|change)(?:\s*\(\s*sd\s*\))?$/i.test(h),
      );
      const sdDiffCol = cleanHdr.findIndex((h) =>
        /^(?:sd(?:\s*of)?\s*(?:diff(?:erence)?s?|change)|change\s*sd)$/i.test(h),
      );
      if (srmCol !== -1 && diffCol !== -1) {
        for (let r = i + 1; r < Math.min(lines.length, i + 100); r++) {
          const rl = lines[r] ?? "";
          if (!rl.includes("\t")) break;
          const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
          const rowLabel = cells[0] || `Row ${r - i}`;
          const srmNum = parseLeadingNum(cells[srmCol] ?? "");
          const diffCell = cells[diffCol] ?? "";
          const diffNum = parseLeadingNum(diffCell);
          let sdNum: NumVal | null = null;
          if (sdDiffCol !== -1) {
            sdNum = parseLeadingNum(cells[sdDiffCol] ?? "");
          } else {
            const pmM = diffCell.match(/(?:±|\()\s*(\d+(?:\.\d+)?)\s*\)?/);
            if (pmM?.[1]) sdNum = parseNum(pmM[1]);
          }
          if (!srmNum || !diffNum || !sdNum || sdNum.val <= 0) continue;
          const expAbs = Math.abs(diffNum.val) / sdNum.val;
          const loAbs = Math.max(0, Math.abs(diffNum.val) - diffNum.halfUlp) / (sdNum.val + sdNum.halfUlp);
          const hiAbs =
            (Math.abs(diffNum.val) + diffNum.halfUlp) / Math.max(1e-6, sdNum.val - sdNum.halfUlp);
          if (
            Math.abs(srmNum.val) + srmNum.halfUlp < loAbs - 0.06 ||
            Math.abs(srmNum.val) - srmNum.halfUlp > hiAbs + 0.06
          ) {
            const key = `srm-ratio:${i}:${rowLabel}:${diffNum.raw}:${sdNum.raw}:${srmNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-srm-${findings.length + 1}`,
                detector: "psych_bland_altman_srm",
                label: `Standardized Response Mean (SRM) contradicts ΔMean / SD_change (${rowLabel})`,
                severity: Math.abs(Math.abs(srmNum.val) - expAbs) > 0.25 ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `ΔMean = ${diffNum.raw}, SD_change = ${sdNum.raw}, SRM = ${srmNum.raw}`,
                computed: `|SRM| = |ΔMean| / SD_change = ${expAbs.toFixed(3)}`,
                explanation: `Dividing mean change ${diffNum.raw} by SD of change ${sdNum.raw} yields |SRM| = ${expAbs.toFixed(3)}, contradicting printed SRM = ${srmNum.raw}.`,
                assumption: "Applies to standard paired responsiveness SRM = ΔMean / SD_change.",
              });
            }
          }
        }
      }
    }
  }

  if (hasBa) {
    const baProseRe =
      /(?:mean\s*bias|mean\s*difference|bias)\s*(?:was|of|=|:)\s*([−–—-]?\s*\d+(?:\.\d+)?)\b[^.;\n]{0,55}?(?:95%\s*)?(?:limits?\s*of\s*agreement|\bloa\b)\s*(?:of|was|were|=|:|\()?\s*([−–—-]?\s*\d+(?:\.\d+)?)\s*(?:to|,|;|–|—)\s*([−–—-]?\s*\d+(?:\.\d+)?)/gi;
    for (const m of norm.matchAll(baProseRe)) {
      const idx = m.index ?? 0;
      const wider = norm.slice(Math.max(0, idx - 80), Math.min(norm.length, idx + m[0].length + 80));
      if (
        /non[\s-]*parametric|percentile|quantile|ratio|log[\s-]*transform|geometric|proportional/i.test(
          wider,
        )
      ) {
        continue;
      }
      const bNum = parseNum(m[1] ?? "");
      const loNum = parseNum(m[2] ?? "");
      const hiNum = parseNum(m[3] ?? "");
      if (!bNum || !loNum || !hiNum || loNum.val >= hiNum.val) continue;
      const mid = (loNum.val + hiNum.val) / 2;
      const halfW = (hiNum.val - loNum.val) / 2;
      const geomMid =
        loNum.val > 0 && hiNum.val > 0 && bNum.val > 0 ? Math.sqrt(loNum.val * hiNum.val) : Number.NaN;
      const matchesGeomRatioLoa =
        Number.isFinite(geomMid) &&
        Math.abs(bNum.val - geomMid) <= bNum.halfUlp + Math.max(0.02, 0.025 * geomMid);
      const tol =
        bNum.halfUlp + 0.5 * (loNum.halfUlp + hiNum.halfUlp) + Math.max(0.05, 0.05 * halfW);
      if (Math.abs(mid - bNum.val) > tol && halfW > 0 && !matchesGeomRatioLoa) {
        const key = `ba-prose:${bNum.raw}:${loNum.raw}:${hiNum.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-ba-prose-${findings.length + 1}`,
            detector: "psych_bland_altman_srm",
            label: "Prose Bland–Altman LoA midpoint contradicts reported Bias",
            severity: bNum.val < loNum.val || bNum.val > hiNum.val ? "CRITICAL" : "HIGH",
            excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `Bias = ${bNum.raw}, 95% LoA = [${loNum.raw}, ${hiNum.raw}]`,
            computed: `(Lower + Upper) / 2 = ${mid.toFixed(3)}`,
            explanation: `Parametric Bland–Altman limits are symmetric around Bias; the midpoint of [${loNum.raw}, ${hiNum.raw}] is ${mid.toFixed(3)}, contradicting printed Bias = ${bNum.raw}.`,
            assumption:
              "Applies to parametric additive Bland–Altman LoA in prose (not non-parametric percentile or back-transformed log-ratio LoA).",
          });
        }
      }
    }
  }

  return findings;
}

export function scanMultilevelIcc(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\bicc\s*\(\s*1\s*\)|\bicc\s*\(\s*2\s*\)|design\s*effect|\bdeff\b|multilevel/i.test(norm)
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);
  const hasLinearDeffFormula =
    /1\s*\+\s*\([^)]*[-−–]\s*1\)\s*[×x*·]?\s*icc/i.test(norm) ||
    /design\s*effect\s*(?:=|was\s+calculated\s+as|is\s+defined\s+as|calculated\s+as)\s*1\s*\+/i.test(
      norm,
    );

  const checkTriangle = (
    icc1: NumVal,
    icc2: NumVal,
    deff: NumVal,
    excerpt: string,
    rowLabel: string,
    ctxKey: string,
  ): void => {
    if (
      icc1.val <= 0.005 ||
      icc1.val >= 0.99 ||
      icc2.val <= 0.01 ||
      icc2.val >= 0.999 ||
      deff.val <= 1.01
    ) {
      return;
    }
    if (!hasLinearDeffFormula && deff.val <= 5) {
      const deftSqLo = Math.max(1.0001, (deff.val - deff.halfUlp) ** 2);
      const deftSqHi = (deff.val + deff.halfUlp) ** 2;
      const icc2FromDeftLo = computeIcc2FromIcc1AndDeff(
        Math.max(0.005, icc1.val - icc1.halfUlp),
        deftSqLo,
      );
      const icc2FromDeftHi = computeIcc2FromIcc1AndDeff(
        Math.min(0.99, icc1.val + icc1.halfUlp),
        deftSqHi,
      );
      if (
        icc2.val + icc2.halfUlp >= icc2FromDeftLo - 0.045 &&
        icc2.val - icc2.halfUlp <= icc2FromDeftHi + 0.045
      ) {
        return;
      }
    }
    const icc2MaxHi = computeIcc2FromIcc1AndDeff(
      Math.min(0.99, icc1.val + icc1.halfUlp),
      deff.val + deff.halfUlp,
    );
    const deffMinLo = computeDeffFromIcc1AndIcc2(
      Math.min(0.99, icc1.val + icc1.halfUlp),
      Math.max(0.01, icc2.val - icc2.halfUlp),
    );
    const expIcc2 = computeIcc2FromIcc1AndDeff(icc1.val, deff.val);
    const expDeff = computeDeffFromIcc1AndIcc2(icc1.val, icc2.val);
    if (icc2.val - icc2.halfUlp > icc2MaxHi + 0.045 && deff.val + deff.halfUlp < deffMinLo - 0.25) {
      const key = `ml-tri:${ctxKey}:${rowLabel}:${icc1.raw}:${icc2.raw}:${deff.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-ml-tri-${findings.length + 1}`,
          detector: "psych_multilevel_icc",
          label: `Impossible multilevel aggregation triple: ICC(2) exceeds 1 − (1 − ICC(1)) / DEFF (${rowLabel})`,
          severity: icc2.val - expIcc2 > 0.1 || expDeff / deff.val > 1.4 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 190),
          reported: `ICC(1) = ${icc1.raw}, ICC(2) = ${icc2.raw}, DEFF = ${deff.raw}`,
          computed: `Max ICC(2) at DEFF=${deff.raw} is ${expIcc2.toFixed(3)} (equivalently ICC(2)=${icc2.raw} requires DEFF ≥ ${expDeff.toFixed(2)})`,
          explanation: `In multilevel aggregation, ICC(2) = n̄·ICC(1)/[1 + (n̄−1)·ICC(1)] = 1 − (1 − ICC(1))/DEFF (and unequal cluster sizes only lower ICC(2) or raise Kish DEFF). Thus ICC(2) = ${icc2.raw} is impossible alongside ICC(1) = ${icc1.raw} and DEFF = ${deff.raw}.`,
          assumption:
            "Applies when ICC(1), ICC(2), and Design Effect (1 + (n̄−1)·ICC(1)) evaluate the same clustering level (not √DEFF).",
        });
      }
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;
    const cleanHdr = hdr.map((h) => cleanHeader(h));
    if (cleanHdr.some((h) => /icc\s*\(\s*[123ac]\s*,/i.test(h))) continue;

    const icc1Col = cleanHdr.findIndex((h) => /^icc\s*\(?\s*1\s*\)?$/i.test(h));
    const icc2Col = cleanHdr.findIndex((h) => /^icc\s*\(?\s*2\s*\)?$/i.test(h));
    const deffCol = cleanHdr.findIndex((h) =>
      /^(?:design\s*effect|deff|d\s*_?\s*eff)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const betVarCol = cleanHdr.findIndex((h) =>
      /^(?:between(?:[\s-]*group|[\s-]*level|[\s-]*class)?\s*var(?:iance)?|τ\s*[2²]|tau\s*[2²])$/i.test(
        h,
      ),
    );
    const witVarCol = cleanHdr.findIndex((h) =>
      /^(?:within(?:[\s-]*group|[\s-]*level|[\s-]*class)?\s*var(?:iance)?|σ\s*[2²]|sigma\s*[2²]|residual\s*var(?:iance)?)$/i.test(
        h,
      ),
    );

    const tblCtx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
    const isBinaryModel = /logistic|logit|binary|odds\s*ratio|bernoulli|poisson/i.test(tblCtx);

    if (
      (icc1Col !== -1 && icc2Col !== -1) ||
      (icc1Col !== -1 && betVarCol !== -1 && witVarCol !== -1 && !isBinaryModel)
    ) {
      for (let r = i + 1; r < Math.min(lines.length, i + 100); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
        const rowLabel = cells[0] || `Row ${r - i}`;
        const icc1 = icc1Col !== -1 ? parseLeadingNum(cells[icc1Col] ?? "") : null;
        const icc2 = icc2Col !== -1 ? parseLeadingNum(cells[icc2Col] ?? "") : null;
        const deff = deffCol !== -1 ? parseLeadingNum(cells[deffCol] ?? "") : null;

        if (icc1 && icc2 && icc1.val > 0.02 && icc1.val <= 1 && icc2.val >= 0 && icc2.val <= 1) {
          if (icc2.val + icc2.halfUlp < icc1.val - icc1.halfUlp - 0.025) {
            const key = `ml-ord:${i}:${rowLabel}:${icc1.raw}:${icc2.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-ml-ord-${findings.length + 1}`,
                detector: "psych_multilevel_icc",
                label: `Impossible multilevel ordering: ICC(2) < ICC(1) (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `ICC(1) = ${icc1.raw}, ICC(2) = ${icc2.raw}`,
                computed: "ICC(2) ≥ ICC(1) always for cluster size k ≥ 2 and ICC(1) > 0",
                explanation: `Group-mean reliability ICC(2) = k·ICC(1)/[1 + (k−1)·ICC(1)] is strictly greater than ICC(1) whenever k ≥ 2 and 0 < ICC(1) < 1; reported ICC(2) = ${icc2.raw} < ICC(1) = ${icc1.raw}.`,
                assumption: "Applies to multilevel Bliese ICC(1) and ICC(2) on the same variable.",
              });
            }
          }
        }

        if (icc1 && icc2 && deff) {
          checkTriangle(icc1, icc2, deff, rl.replace(/\s+/g, " ").trim(), rowLabel, `${i}`);
        }

        if (icc1 && betVarCol !== -1 && witVarCol !== -1 && !isBinaryModel) {
          const vB = parseLeadingNum(cells[betVarCol] ?? "");
          const vW = parseLeadingNum(cells[witVarCol] ?? "");
          if (vB && vW && vB.val >= 0 && vW.val > 0 && icc1.val >= 0 && icc1.val <= 1) {
            const expIcc1 = vB.val / (vB.val + vW.val);
            const lo =
              Math.max(0, vB.val - vB.halfUlp) /
              (Math.max(0, vB.val - vB.halfUlp) + vW.val + vW.halfUlp);
            const hi =
              (vB.val + vB.halfUlp) /
              (vB.val + vB.halfUlp + Math.max(1e-6, vW.val - vW.halfUlp));
            if (icc1.val + icc1.halfUlp < lo - 0.03 || icc1.val - icc1.halfUlp > hi + 0.03) {
              const key = `ml-var:${i}:${rowLabel}:${vB.raw}:${vW.raw}:${icc1.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-ml-var-${findings.length + 1}`,
                  detector: "psych_multilevel_icc",
                  label: `Multilevel ICC(1) contradicts τ² / (τ² + σ²) (${rowLabel})`,
                  severity: Math.abs(icc1.val - expIcc1) > 0.08 ? "CRITICAL" : "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `τ² = ${vB.raw}, σ² = ${vW.raw}, ICC(1) = ${icc1.raw}`,
                  computed: `ICC(1) = τ² / (τ² + σ²) = ${expIcc1.toFixed(3)}`,
                  explanation: `From between-group variance ${vB.raw} and within-group variance ${vW.raw}, ICC(1) = ${expIcc1.toFixed(3)}, contradicting printed ${icc1.raw}.`,
                  assumption: "Applies to two-level continuous random-intercept variance components.",
                });
              }
            }
          }
        }
      }
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const l1 = lines[i] ?? "";
    if (!l1.includes("\t")) continue;
    const c1 = stripTrailingEmpty(l1.split("\t").map((c) => c.trim()));
    if (!/^icc\s*\(?\s*1\s*\)?$/i.test(c1[0] ?? "")) continue;
    let c2: string[] | null = null;
    let cDeff: string[] | null = null;
    for (let k = 1; k <= 5 && i + k < lines.length; k++) {
      const lk = lines[i + k] ?? "";
      if (!lk.includes("\t")) break;
      const ck = stripTrailingEmpty(lk.split("\t").map((c) => c.trim()));
      if (/^icc\s*\(?\s*2\s*\)?$/i.test(ck[0] ?? "")) c2 = ck;
      if (/^(?:design\s*effect|deff|d\s*_?\s*eff)$/i.test(ck[0] ?? "")) cDeff = ck;
    }
    if (c2 && cDeff) {
      const lim = Math.min(c1.length, c2.length, cDeff.length);
      for (let col = 1; col < lim; col++) {
        const icc1 = parseLeadingNum(c1[col] ?? "");
        const icc2 = parseLeadingNum(c2[col] ?? "");
        const deff = parseLeadingNum(cDeff[col] ?? "");
        if (icc1 && icc2 && deff) {
          checkTriangle(
            icc1,
            icc2,
            deff,
            `ICC(1)=${icc1.raw} | ICC(2)=${icc2.raw} | DEFF=${deff.raw}`,
            `Col ${col}`,
            `row-${i}`,
          );
        }
      }
    }
  }

  return findings;
}

export function scanMokkenAndNetwork(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  const hasMokken = /mokken|loevinger|scalability\s*coef/i.test(norm);
  const hasNet =
    /expected\s*influence|bridge\s*strength|network\s*analysis|qgraph|bootnet|eganet/i.test(norm);
  if (!hasMokken && !hasNet) return findings;

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;
    const cleanHdr = hdr.map((h) => cleanHeader(h));

    if (hasMokken) {
      const hiCols: number[] = [];
      for (let c = 0; c < cleanHdr.length; c++) {
        const h = cleanHdr[c] ?? "";
        if (
          /^(?:h\s*_?\s*i|h\s*\/\s*h\s*_?\s*i|loevinger(?:'?s)?\s*h\s*_?\s*i(?:\s*coef(?:ficient)?)?|scalability\s*coef(?:ficient)?\s*\(\s*h\s*_?\s*i\s*\))(?:\s*\([^)]*\))?$/i.test(
            h,
          )
        ) {
          hiCols.push(c);
        }
      }
      const hasScaleCol = cleanHdr.some((h) => /^(?:aisp|scale|mokken\s*scale)$/i.test(h));
      for (const hCol of hiCols) {
        const itemVals: NumVal[] = [];
        let totalVal: { val: NumVal; line: string } | null = null;
        let hasExcludedItems = false;
        for (let r = i + 1; r < Math.min(lines.length, i + 120); r++) {
          const rl = lines[r] ?? "";
          if (!rl.includes("\t")) break;
          const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
          const lbl = cells[0] ?? "";
          const num = parseLeadingNum(cells[hCol] ?? "");
          if (!num || num.isPercent) continue;
          if (num.val > 1.005) {
            const key = `mok-gt1:${i}:${hCol}:${lbl}:${num.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-mok-gt1-${findings.length + 1}`,
                detector: "psych_mokken_network",
                label: `Impossible Mokken scalability coefficient H > 1 (${lbl || `Row ${r - i}`})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `H = ${num.raw}`,
                computed: "H ≤ 1.0 always (Loevinger scalability upper bound)",
                explanation: `Loevinger's scalability coefficient H = 1 − E_obs / E_exp has a strict mathematical maximum of 1.0; reported ${num.raw} is impossible.`,
                assumption: "Applies to Mokken / Loevinger H or H_i scalability coefficients.",
              });
            }
            continue;
          }
          if (/^(?:total(?:\s*scale)?|overall(?:\s*scale)?|scale\s*h|full\s*scale)$/i.test(lbl)) {
            totalVal = { val: num, line: rl };
          } else {
            if (hasScaleCol && /\b0\b/.test(cells[1] ?? "")) {
              hasExcludedItems = true;
            }
            itemVals.push(num);
          }
        }
        if (totalVal && !hasScaleCol && !hasExcludedItems && itemVals.length >= 3) {
          const minH = Math.min(...itemVals.map((v) => v.val));
          const maxH = Math.max(...itemVals.map((v) => v.val));
          const maxUlp = Math.max(...itemVals.map((v) => v.halfUlp));
          const tol = totalVal.val.halfUlp + maxUlp + 0.015;
          if (totalVal.val.val < minH - tol || totalVal.val.val > maxH + tol) {
            const key = `mok-bound:${i}:${hCol}:${totalVal.val.raw}:${minH.toFixed(3)}:${maxH.toFixed(3)}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-mok-bnd-${findings.length + 1}`,
                detector: "psych_mokken_network",
                label: `Impossible Mokken scale H outside item H_i range [${minH.toFixed(2)}, ${maxH.toFixed(2)}]`,
                severity: "CRITICAL",
                excerpt: totalVal.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Scale H = ${totalVal.val.raw} (item H_i range: ${minH.toFixed(3)} to ${maxH.toFixed(3)})`,
                computed: `min(H_i) ≤ H ≤ max(H_i) always (convex weighted average)`,
                explanation: `Scale Loevinger H is a convex weighted average of item scalability coefficients H_i with non-negative weights, so H (${totalVal.val.raw}) cannot lie outside [${minH.toFixed(3)}, ${maxH.toFixed(3)}].`,
                assumption: "Applies when all items contributing to Scale H are listed in the same table column.",
              });
            }
          }
        }
      }
    }

    if (hasNet) {
      const netCtx = lines.slice(Math.max(0, i - 2), i + 1).join(" ");
      const tableIsZ = /z[\s-]*score|standardiz|standardis/i.test(netCtx);
      const strCols: number[] = [];
      const eiCols: number[] = [];
      const bStrCols: number[] = [];
      const bEiCols: number[] = [];
      const predCols: number[] = [];

      for (let c = 0; c < cleanHdr.length; c++) {
        const h = cleanHdr[c] ?? "";
        if (/^(?:bridge\s*strength|absolute\s*bridge\s*strength)$/i.test(h)) {
          bStrCols.push(c);
        } else if (/^(?:bridge\s*expected\s*influence|\bbei\b)(?:\s*\(\s*1[\s-]*step\s*\))?$/i.test(h)) {
          bEiCols.push(c);
        } else if (/^(?:strength|node\s*strength|c\s*_?\s*strength)$/i.test(h)) {
          strCols.push(c);
        } else if (
          /^(?:expected\s*influence(?:\s*\(\s*1[\s-]*step\s*\))?|\bei\b|\bei\s*1\b|c\s*_?\s*expected\s*influence)$/i.test(
            h,
          )
        ) {
          eiCols.push(c);
        } else if (/^(?:predictability(?:\s*\(\s*r\s*[2²]\s*\))?|r\s*[2²]\s*\(\s*predictability\s*\))$/i.test(h)) {
          predCols.push(c);
        }
      }

      const pairs: Array<{ sCol: number; eCol: number; kind: string }> = [];
      if (strCols.length > 0 && strCols.length === eiCols.length) {
        for (let p = 0; p < strCols.length; p++) {
          const sc = strCols[p];
          const ec = eiCols[p];
          if (sc !== undefined && ec !== undefined) {
            pairs.push({ sCol: sc, eCol: ec, kind: "Strength / Expected Influence" });
          }
        }
      }
      if (bStrCols.length > 0 && bStrCols.length === bEiCols.length) {
        for (let p = 0; p < bStrCols.length; p++) {
          const sc = bStrCols[p];
          const ec = bEiCols[p];
          if (sc !== undefined && ec !== undefined) {
            pairs.push({ sCol: sc, eCol: ec, kind: "Bridge Strength / Bridge EI" });
          }
        }
      }

      if (pairs.length > 0 || predCols.length > 0) {
        const rowBlocks: Array<{ cells: string[]; line: string; rowIdx: number }> = [];
        for (let r = i + 1; r < Math.min(lines.length, i + 120); r++) {
          const rl = lines[r] ?? "";
          if (!rl.includes("\t")) break;
          rowBlocks.push({
            cells: stripTrailingEmpty(rl.split("\t").map((c) => c.trim())),
            line: rl,
            rowIdx: r - i,
          });
        }

        for (const pair of pairs) {
          if (tableIsZ) continue;
          const sVals = rowBlocks
            .map((rb) => parseLeadingNum(rb.cells[pair.sCol] ?? ""))
            .filter((n): n is NumVal => n !== null);
          if (sVals.length < 2) continue;
          if (sVals.some((v) => v.val < -0.005)) continue;

          for (const rb of rowBlocks) {
            const sNum = parseLeadingNum(rb.cells[pair.sCol] ?? "");
            const eNum = parseLeadingNum(rb.cells[pair.eCol] ?? "");
            if (!sNum || !eNum) continue;
            const tol = sNum.halfUlp + eNum.halfUlp + 0.015;
            if (Math.abs(eNum.val) > sNum.val + tol) {
              const rowLabel = rb.cells[0] || `Row ${rb.rowIdx}`;
              const key = `net-ei:${i}:${pair.sCol}:${rowLabel}:${sNum.raw}:${eNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-net-ei-${findings.length + 1}`,
                  detector: "psych_mokken_network",
                  label: `Impossible network centrality: |Expected Influence| > Strength (${rowLabel})`,
                  severity: "CRITICAL",
                  excerpt: rb.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `${pair.kind}: Strength = ${sNum.raw}, EI = ${eNum.raw}`,
                  computed: "|EI| = |Σw_ij| ≤ Σ|w_ij| = Strength always (triangle inequality)",
                  explanation: `For unstandardized 1-step network centrality, |Expected Influence| (${Math.abs(eNum.val).toFixed(3)}) cannot exceed Strength (${sNum.raw}) by the triangle inequality.`,
                  assumption:
                    "Applies to unstandardized 1-step Strength and Expected Influence (not z-standardized centrality or 2-step EI).",
                });
              }
            }
          }
        }

        for (const pc of predCols) {
          for (const rb of rowBlocks) {
            const pNum = parseLeadingNum(rb.cells[pc] ?? "");
            if (!pNum) continue;
            const maxB = pNum.isPercent ? 100.5 : 1.005;
            if (pNum.val < -0.005 || pNum.val > maxB) {
              const rowLabel = rb.cells[0] || `Row ${rb.rowIdx}`;
              const key = `net-r2:${i}:${pc}:${rowLabel}:${pNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-net-r2-${findings.length + 1}`,
                  detector: "psych_mokken_network",
                  label: `Impossible network predictability R² outside [0, 1] (${rowLabel})`,
                  severity: "CRITICAL",
                  excerpt: rb.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `Predictability = ${pNum.raw}${pNum.isPercent ? "%" : ""}`,
                  computed: pNum.isPercent ? "0% ≤ R² ≤ 100% always" : "0 ≤ R² ≤ 1 always",
                  explanation: `Node predictability (variance explained R² or classification accuracy) cannot lie outside [0, 1].`,
                  assumption: "Applies to unstandardized node predictability R² in psychological networks.",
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

export function scanPsychometricsWave5(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanMetaHeterogeneity(text),
    ...scanBlandAltmanAndSrm(text),
    ...scanMultilevelIcc(text),
    ...scanMokkenAndNetwork(text),
  ];
}
