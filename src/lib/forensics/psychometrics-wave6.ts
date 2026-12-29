import type { AdvancedFinding } from "./advanced";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

const LOGISTIC_L1_VAR = (Math.PI * Math.PI) / 3;
const MOR_CONST = Math.SQRT2 * 0.6744897501960817;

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
    .replace(/\\chi/g, "χ")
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
    .replace(/^-\s+(?=\d|\.)/, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*[[(]/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

export function computeLgmInterceptSlopeR(
  varI: number,
  varS: number,
  covIS: number,
): number {
  if (
    !Number.isFinite(varI) ||
    !Number.isFinite(varS) ||
    !Number.isFinite(covIS) ||
    varI <= 0 ||
    varS <= 0
  ) {
    return Number.NaN;
  }
  return covIS / Math.sqrt(varI * varS);
}

export function computeLogisticIccFromTau2(tau2: number): number {
  if (!Number.isFinite(tau2) || tau2 < 0) return Number.NaN;
  return tau2 / (tau2 + LOGISTIC_L1_VAR);
}

export function computeMorFromTau2(tau2: number): number {
  if (!Number.isFinite(tau2) || tau2 < 0) return Number.NaN;
  return Math.exp(MOR_CONST * Math.sqrt(tau2));
}

export function computeTau2FromLogisticIcc(icc: number): number {
  if (!Number.isFinite(icc) || icc < 0 || icc >= 1) return Number.NaN;
  return (LOGISTIC_L1_VAR * icc) / (1 - icc);
}

export function computePcvPercent(varNull: number, varModel: number): number {
  if (!Number.isFinite(varNull) || !Number.isFinite(varModel) || varNull <= 0) {
    return Number.NaN;
  }
  return (100 * (varNull - varModel)) / varNull;
}

export function computeAicFromNeg2Ll(neg2Ll: number, k: number): number {
  if (!Number.isFinite(neg2Ll) || !Number.isFinite(k) || k <= 0) return Number.NaN;
  return neg2Ll + 2 * k;
}

export function computeBicFromNeg2Ll(neg2Ll: number, k: number, n: number): number {
  if (!Number.isFinite(neg2Ll) || !Number.isFinite(k) || !Number.isFinite(n) || k <= 0 || n <= 1) {
    return Number.NaN;
  }
  return neg2Ll + k * Math.log(n);
}

function isLowSdLabel(s: string): boolean {
  return (
    /(?:[-−–—]\s*1\s*sd\b|m\s*[-−–—]\s*1\s*sd\b|mean\s*[-−–—]\s*1\s*sd\b)/i.test(s) &&
    !/16th|percentile/i.test(s)
  );
}

function isMeanSdLabel(s: string): boolean {
  return (
    /(?:^\s*(?:mean|m|0|0\.00?)\s*$|\(\s*(?:mean|m|0|0\.00?)\s*\)|\bmedium\b.*\bm\b|\baverage\b.*\bm\b)/i.test(
      s,
    ) && !/50th|percentile|[-−–—+]\s*1\s*sd/i.test(s)
  );
}

function isHighSdLabel(s: string): boolean {
  return (
    /(?:\+\s*1\s*sd\b|m\s*\+\s*1\s*sd\b|mean\s*\+\s*1\s*sd\b)/i.test(s) &&
    !/84th|percentile/i.test(s)
  );
}

export function scanModeratedMediation(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/moderated\s*mediation|conditional\s*indirect|simple\s*slopes?|process\s*macro|\bmodel\s*(?:1|7|8|14|15)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }
  const docNonlinearMod =
    /\bmodel\s*(?:58|59|73|75|76)\b|dual[\s-]*stage\s*moderat|both\s*(?:the\s*)?(?:first|a)[\s-]*and[\s-]*(?:second|b)[\s-]*stage|quadratic\s*moderat|curvilinear\s*moderat|second[\s-]*order\s*moderat/i.test(
      norm,
    );
  if (docNonlinearMod) return findings;

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length - 2; i++) {
    const l1 = lines[i] ?? "";
    const l2 = lines[i + 1] ?? "";
    const l3 = lines[i + 2] ?? "";
    if (!l1.includes("\t") || !l2.includes("\t") || !l3.includes("\t")) continue;

    const c1 = stripTrailingEmpty(l1.split("\t").map((c) => c.trim()));
    const c2 = stripTrailingEmpty(l2.split("\t").map((c) => c.trim()));
    const c3 = stripTrailingEmpty(l3.split("\t").map((c) => c.trim()));
    if (c1.length < 2 || c2.length < 2 || c3.length < 2) continue;

    const hasLow = isLowSdLabel(c1[0] ?? "") || isLowSdLabel(c1[1] ?? "");
    const hasHigh1 = isHighSdLabel(c1[0] ?? "") || isHighSdLabel(c1[1] ?? "");
    const hasMean2 = isMeanSdLabel(c2[0] ?? "") || isMeanSdLabel(c2[1] ?? "");
    const hasHigh3 = isHighSdLabel(c3[0] ?? "") || isHighSdLabel(c3[1] ?? "");
    const hasLow3 = isLowSdLabel(c3[0] ?? "") || isLowSdLabel(c3[1] ?? "");

    const forwardTriplet = hasLow && hasMean2 && hasHigh3;
    const reverseTriplet = hasHigh1 && hasMean2 && hasLow3;
    if (!forwardTriplet && !reverseTriplet) continue;

    const ctxAbove = lines.slice(Math.max(0, i - 6), i).join(" ");
    if (/16th|84th|percentile|quadratic|curvilinear|model\s*(?:58|59)|logistic|odds\s*ratio/i.test(ctxAbove)) {
      continue;
    }

    let hdrLine = "";
    let subHdrLine = "";
    for (let h = i - 1; h >= Math.max(0, i - 6); h--) {
      const hl = lines[h] ?? "";
      if (!hl.includes("\t")) break;
      const hc = hl.split("\t").map((c) => c.trim());
      if (
        hc.some((x) =>
          /^(?:effect|indirect(?:\s*effect)?|conditional\s*indirect(?:\s*effect)?|slope(?:\s*b)?|b|β|estimate|point\s*estimate)(?:\s*\([^)]*\))?$/i.test(
            cleanHeader(x),
          ),
        )
      ) {
        hdrLine = hl;
        if (h + 1 < i && (lines[h + 1] ?? "").includes("\t")) {
          subHdrLine = lines[h + 1] ?? "";
        }
        break;
      }
    }
    const hdrCells = hdrLine ? stripTrailingEmpty(hdrLine.split("\t").map((c) => cleanHeader(c))) : [];
    const subHdrCells = subHdrLine
      ? stripTrailingEmpty(subHdrLine.split("\t").map((c) => cleanHeader(c)))
      : [];

    const valCol = hdrCells.findIndex((h) =>
      /^(?:value|moderator\s*value|level\s*value|score|w)$/i.test(h),
    );
    if (valCol !== -1) {
      const w1 = parseLeadingNum(c1[valCol] ?? "");
      const w2 = parseLeadingNum(c2[valCol] ?? "");
      const w3 = parseLeadingNum(c3[valCol] ?? "");
      if (w1 && w2 && w3) {
        const d1 = Math.abs(w2.val - w1.val);
        const d2 = Math.abs(w3.val - w2.val);
        const maxD = Math.max(d1, d2);
        if (maxD > 0 && Math.abs(d1 - d2) / maxD > 0.06) {
          continue;
        }
      }
    }

    let effCol = hdrCells.findIndex((h) =>
      /^(?:indirect(?:\s*effect)?|conditional\s*indirect(?:\s*effect)?|effect|slope(?:\s*b)?|estimate|point\s*estimate|b|β)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    if (effCol === -1) {
      const startCol = isLowSdLabel(c1[1] ?? "") || isHighSdLabel(c1[1] ?? "") ? 2 : 1;
      const candidateCols: number[] = [];
      const minLen = Math.min(c1.length, c2.length, c3.length);
      for (let col = startCol; col < minLen; col++) {
        const hTxt = `${hdrCells[col] ?? ""} ${subHdrCells[col] ?? ""}`;
        if (/\b(?:lower|upper|llci|ulci|ci|se|bootse|p|t|z)\b/i.test(hTxt)) continue;
        const n1 = parseLeadingNum(c1[col] ?? "");
        const n2 = parseLeadingNum(c2[col] ?? "");
        const n3 = parseLeadingNum(c3[col] ?? "");
        if (n1 && n2 && n3) candidateCols.push(col);
      }
      if (candidateCols.length >= 2) {
        const firstCol = candidateCols[0] ?? startCol;
        const w1 = parseLeadingNum(c1[firstCol] ?? "");
        const w2 = parseLeadingNum(c2[firstCol] ?? "");
        const w3 = parseLeadingNum(c3[firstCol] ?? "");
        const looksLikeModVal =
          w1 && w2 && w3 && Math.abs(w3.val - w1.val) > 0.5 && Math.abs(w2.val) > 1.5;
        if (looksLikeModVal && w1 && w2 && w3) {
          const d1 = Math.abs(w2.val - w1.val);
          const d2 = Math.abs(w3.val - w2.val);
          if (Math.max(d1, d2) > 0 && Math.abs(d1 - d2) / Math.max(d1, d2) > 0.06) continue;
          effCol = candidateCols[1] ?? -1;
        } else {
          effCol = firstCol;
        }
      } else if (candidateCols.length === 1) {
        effCol = candidateCols[0] ?? -1;
      }
    }

    if (effCol === -1) continue;
    const e1 = parseLeadingNum(c1[effCol] ?? "");
    const e2 = parseLeadingNum(c2[effCol] ?? "");
    const e3 = parseLeadingNum(c3[effCol] ?? "");
    if (!e1 || !e2 || !e3) continue;
    if (e1.isPercent || e2.isPercent || e3.isPercent) continue;

    const mid = (e1.val + e3.val) / 2;
    const span = Math.abs(e3.val - e1.val);
    const tol =
      e2.halfUlp + 0.5 * (e1.halfUlp + e3.halfUlp) + Math.max(0.015, 0.04 * span);
    if (Math.abs(e2.val - mid) > tol && Math.abs(e2.val - mid) > 0.025) {
      const key = `modmed-sym:${i}:${e1.raw}:${e2.raw}:${e3.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-modmed-sym-${findings.length + 1}`,
          detector: "psych_moderated_mediation",
          label: "Moderated linear slope / conditional indirect effect violates ±1 SD symmetry",
          severity: Math.abs(e2.val - mid) > 0.08 ? "CRITICAL" : "HIGH",
          excerpt: `${c1[0] || "-1 SD"}: ${e1.raw} | ${c2[0] || "Mean"}: ${e2.raw} | ${c3[0] || "+1 SD"}: ${e3.raw}`,
          reported: `Low (−1 SD) = ${e1.raw}, Mean = ${e2.raw}, High (+1 SD) = ${e3.raw}`,
          computed: `(Low + High) / 2 = ${mid.toFixed(4)} (linear in W)`,
          explanation: `For single-stage linear moderation or moderated mediation probed symmetrically at −1 SD, Mean, and +1 SD, the conditional effect at the Mean must equal (Low + High) / 2 = ${mid.toFixed(4)}, contradicting printed ${e2.raw}.`,
          assumption:
            "Applies to single-stage linear moderation / moderated mediation probed symmetrically at M − 1 SD, M, and M + 1 SD (not dual-stage Model 58/59, nonlinear, or percentile probes).",
        });
      }
    }
  }

  return findings;
}

export function scanLgmCovariance(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/latent\s*growth|growth\s*curve|\blgm\b|\blgcm\b/i.test(norm)) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  const checkLgmTriple = (
    varI: NumVal,
    varS: NumVal,
    covIS: NumVal,
    rIS: NumVal | null,
    excerpt: string,
    rowLabel: string,
    ctxKey: string,
  ): void => {
    if (varI.val < -0.02 || varS.val < -0.02) {
      const key = `lgm-heywood:${ctxKey}:${rowLabel}:${varI.raw}:${varS.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-lgm-hey-${findings.length + 1}`,
          detector: "psych_lgm_covariance",
          label: `Negative Latent Growth variance (Heywood case) (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 180),
          reported: `Var(Intercept) = ${varI.raw}, Var(Slope) = ${varS.raw}`,
          computed: "Latent growth variances must be ≥ 0",
          explanation: `Reported latent growth factor variance (${varI.val < 0 ? varI.raw : varS.raw}) is strictly negative, indicating an inadmissible Heywood case.`,
          assumption: "Applies to latent growth curve intercept and slope variance parameters.",
        });
      }
      return;
    }
    if (varI.val <= 0 || varS.val <= 0) return;

    const maxCov = Math.sqrt((varI.val + varI.halfUlp) * (varS.val + varS.halfUlp));
    if (Math.abs(covIS.val) - covIS.halfUlp > maxCov + 0.02) {
      const impR = computeLgmInterceptSlopeR(varI.val, varS.val, covIS.val);
      const key = `lgm-cs:${ctxKey}:${rowLabel}:${varI.raw}:${varS.raw}:${covIS.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-lgm-cs-${findings.length + 1}`,
          detector: "psych_lgm_covariance",
          label: `Impossible LGM intercept–slope covariance: |r| > 1 (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 180),
          reported: `Var(I) = ${varI.raw}, Var(S) = ${varS.raw}, Cov(I,S) = ${covIS.raw}`,
          computed: `Implied r(I,S) = ${impR.toFixed(3)} (max |Cov| = √(Var(I)·Var(S)) = ${Math.sqrt(varI.val * varS.val).toFixed(3)})`,
          explanation: `By Cauchy–Schwarz, |Cov(I,S)| cannot exceed √(Var(I)·Var(S)) = ${Math.sqrt(varI.val * varS.val).toFixed(3)}; reported Cov = ${covIS.raw} implies |r| = ${Math.abs(impR).toFixed(3)} > 1.`,
          assumption:
            "Applies to unstandardized intercept variance, slope variance, and intercept–slope covariance from the same LGM.",
        });
      }
      return;
    }

    if (rIS && Math.abs(rIS.val) <= 1.05) {
      const expR = computeLgmInterceptSlopeR(varI.val, varS.val, covIS.val);
      const denomLo = Math.sqrt(
        Math.max(1e-9, varI.val - varI.halfUlp) * Math.max(1e-9, varS.val - varS.halfUlp),
      );
      const denomHi = Math.sqrt((varI.val + varI.halfUlp) * (varS.val + varS.halfUlp));
      const cands = [
        (covIS.val - covIS.halfUlp) / denomLo,
        (covIS.val - covIS.halfUlp) / denomHi,
        (covIS.val + covIS.halfUlp) / denomLo,
        (covIS.val + covIS.halfUlp) / denomHi,
      ];
      const rLo = Math.min(...cands);
      const rHi = Math.max(...cands);
      if (rIS.val + rIS.halfUlp < rLo - 0.035 || rIS.val - rIS.halfUlp > rHi + 0.035) {
        const key = `lgm-r:${ctxKey}:${rowLabel}:${varI.raw}:${varS.raw}:${covIS.raw}:${rIS.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-lgm-r-${findings.length + 1}`,
            detector: "psych_lgm_covariance",
            label: `LGM intercept–slope correlation contradicts Cov / √(Var(I)·Var(S)) (${rowLabel})`,
            severity: Math.abs(rIS.val - expR) > 0.1 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 180),
            reported: `Var(I) = ${varI.raw}, Var(S) = ${varS.raw}, Cov(I,S) = ${covIS.raw}, r = ${rIS.raw}`,
            computed: `r(I,S) = Cov / √(Var(I)·Var(S)) = ${expR.toFixed(3)}`,
            explanation: `Standardizing Cov(I,S) = ${covIS.raw} by √(${varI.raw} × ${varS.raw}) yields r = ${expR.toFixed(3)}, contradicting printed r = ${rIS.raw}.`,
            assumption:
              "Applies when Var(I), Var(S), Cov(I,S), and standardized r(I,S) describe the same unconditional LGM.",
          });
        }
      }
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;
    const cleanHdr = hdr.map((h) => cleanHeader(h));

    const viCol = cleanHdr.findIndex((h) =>
      /^(?:intercept\s*var(?:iance)?|var(?:iance)?\s*\(\s*intercept\s*\)|ψ\s*11)$/i.test(h),
    );
    const vsCol = cleanHdr.findIndex((h) =>
      /^(?:slope\s*var(?:iance)?|var(?:iance)?\s*\(\s*slope\s*\)|ψ\s*22)$/i.test(h),
    );
    const covCol = cleanHdr.findIndex((h) =>
      /^(?:intercept[\s-]*slope\s*cov(?:ariance)?|cov(?:ariance)?\s*\(\s*i\s*,\s*s\s*\)|ψ\s*(?:12|21))$/i.test(
        h,
      ),
    );
    const rCol = cleanHdr.findIndex((h) =>
      /^(?:intercept[\s-]*slope\s*corr(?:elation)?|r\s*\(\s*i\s*,\s*s\s*\)|std\.?\s*cov)$/i.test(h),
    );

    if (viCol !== -1 && vsCol !== -1 && covCol !== -1) {
      for (let r = i + 1; r < Math.min(lines.length, i + 80); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
        if (/^se$/i.test(cells[1] ?? "") || /^se$/i.test(cells[0] ?? "")) continue;
        const vI = parseLeadingNum(cells[viCol] ?? "");
        const vS = parseLeadingNum(cells[vsCol] ?? "");
        const cov = parseLeadingNum(cells[covCol] ?? "");
        const rv = rCol !== -1 ? parseLeadingNum(cells[rCol] ?? "") : null;
        if (!vI || !vS || !cov) continue;
        checkLgmTriple(
          vI,
          vS,
          cov,
          rv,
          rl.replace(/\s+/g, " ").trim(),
          cells[0] || `Row ${r - i}`,
          `col-${i}`,
        );
      }
    }
  }

  for (let i = 0; i < lines.length - 2; i++) {
    const l1 = lines[i] ?? "";
    if (!l1.includes("\t")) continue;
    const c1 = stripTrailingEmpty(l1.split("\t").map((c) => c.trim()));
    const idxVi = c1.findIndex((c) => /^intercept\s*var(?:iance)?$/i.test(c));
    if (idxVi === -1) continue;

    let vsRow: string[] | null = null;
    let covRow: string[] | null = null;
    let covLine = "";
    for (let k = 1; k <= 5 && i + k < lines.length; k++) {
      const lk = lines[i + k] ?? "";
      if (!lk.includes("\t")) break;
      const ck = stripTrailingEmpty(lk.split("\t").map((c) => c.trim()));
      if (/^slope\s*var(?:iance)?$/i.test(ck[idxVi] ?? "")) vsRow = ck;
      if (/^intercept[\s-]*slope\s*cov(?:ariance)?$/i.test(ck[idxVi] ?? "")) {
        covRow = ck;
        covLine = lk;
      }
    }
    if (vsRow && covRow) {
      const vI = parseLeadingNum(c1[idxVi + 1] ?? "");
      const vS = parseLeadingNum(vsRow[idxVi + 1] ?? "");
      const cov = parseLeadingNum(covRow[idxVi + 1] ?? "");
      if (!vI || !vS || !cov) continue;
      let rVal: NumVal | null = null;
      for (let col = idxVi + 2; col < covRow.length; col++) {
        const cell = covRow[col] ?? "";
        if (/^[-−]?\d?\.\d+\s*\[/.test(cell) && (c1[col] === "—" || c1[col] === "-" || c1[col] === "")) {
          rVal = parseLeadingNum(cell);
          break;
        }
      }
      checkLgmTriple(
        vI,
        vS,
        cov,
        rVal,
        `${l1.replace(/\s+/g, " ").trim()} | ${covLine.replace(/\s+/g, " ").trim()}`,
        `RowBlock-${i}`,
        `row-${i}`,
      );
    }
  }

  return findings;
}

export function scanMlmVarianceR2(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/median\s*odds\s*ratio|\bmor\b|proportional\s*change\s*in\s*variance|\bpcv\b|variance\s*partition\s*coef|\bvpc\b|random\s*intercept\s*var/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;
    const cleanHdr = hdr.map((h) => cleanHeader(h));
    const tblCtx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");

    const varCol = cleanHdr.findIndex((h) =>
      /^(?:random\s*intercept\s*var(?:iance)?|community[\s-]*level\s*var(?:iance)?|cluster[\s-]*level\s*var(?:iance)?|level[\s-]*2\s*var(?:iance)?|between[\s-]*cluster\s*var(?:iance)?|τ\s*[2²]|tau\s*[2²]|var(?:iance)?\s*\(\s*se\s*\))$/i.test(
        h,
      ),
    );
    const iccCol = cleanHdr.findIndex((h) => /^icc(?:\s*\(\s*%\s*\)|\s*%)?$/i.test(h));
    const morCol = cleanHdr.findIndex((h) => /^(?:mor|median\s*odds\s*ratio)(?:\s*\([^)]*\))?$/i.test(h));
    const pcvCol = cleanHdr.findIndex((h) => /^pcv(?:\s*\(\s*%\s*\)|\s*%)?$/i.test(h));

    const isLogisticTbl =
      morCol !== -1 ||
      /logistic|odds\s*ratio|\baor\b|median\s*odds\s*ratio|\bmor\b|π\s*[2²]\s*\/\s*3|3\.29/i.test(
        `${tblCtx} ${norm}`,
      );
    if (!isLogisticTbl && pcvCol === -1) continue;
    if (varCol === -1 && !(iccCol !== -1 && morCol !== -1)) continue;

    const iccHdrPct = iccCol !== -1 && /%/.test(cleanHdr[iccCol] ?? "");
    const pcvHdrPct = pcvCol !== -1 && /%/.test(cleanHdr[pcvCol] ?? "");

    let nullVar: NumVal | null = null;
    for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const rowLabel = cells[0] || `Row ${r - i}`;
      const vNum = varCol !== -1 ? parseLeadingNum(cells[varCol] ?? "") : null;
      const iccNum = iccCol !== -1 ? parseLeadingNum(cells[iccCol] ?? "") : null;
      const morNum = morCol !== -1 ? parseLeadingNum(cells[morCol] ?? "") : null;
      const pcvNum = pcvCol !== -1 ? parseLeadingNum(cells[pcvCol] ?? "") : null;

      if (/null|empty|model\s*(?:0|i\b|1\b)/i.test(rowLabel) && vNum && vNum.val > 0 && !nullVar) {
        nullVar = vNum;
      }

      if (isLogisticTbl && vNum && vNum.val >= 0 && vNum.val <= 50) {
        if (iccNum) {
          const iccScale = iccNum.isPercent || iccHdrPct || iccNum.val > 1.05 ? 100 : 1;
          const iccProp = iccNum.val / iccScale;
          if (iccProp >= 0 && iccProp <= 1.01) {
            const expIcc = computeLogisticIccFromTau2(vNum.val);
            const lo = computeLogisticIccFromTau2(Math.max(0, vNum.val - vNum.halfUlp));
            const hi = computeLogisticIccFromTau2(vNum.val + vNum.halfUlp);
            const tol = iccNum.halfUlp / iccScale + 0.025;
            if (iccProp + tol < lo || iccProp - tol > hi) {
              const key = `mlm-log-icc:${i}:${rowLabel}:${vNum.raw}:${iccNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-mlm-icc-${findings.length + 1}`,
                  detector: "psych_mlm_variance_r2",
                  label: `Multilevel logistic ICC contradicts τ² / (τ² + π²/3) (${rowLabel})`,
                  severity: Math.abs(iccProp - expIcc) > 0.06 ? "CRITICAL" : "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `τ² = ${vNum.raw}, ICC = ${iccNum.raw}${iccScale === 100 ? "%" : ""}`,
                  computed: `ICC = τ² / (τ² + 3.29) = ${(expIcc * iccScale).toFixed(2)}${iccScale === 100 ? "%" : ""}`,
                  explanation: `In a random-intercept logistic model (Level-1 variance π²/3 ≈ 3.29), τ² = ${vNum.raw} yields ICC = ${(expIcc * iccScale).toFixed(2)}${iccScale === 100 ? "%" : ""}, contradicting printed ${iccNum.raw}.`,
                  assumption:
                    "Applies to two-level logistic random-intercept models using the latent-variable threshold variance π²/3.",
                });
              }
            }
          }
        }

        if (morNum && morNum.val >= 1 && morNum.val <= 100) {
          const expMor = computeMorFromTau2(vNum.val);
          const lo = computeMorFromTau2(Math.max(0, vNum.val - vNum.halfUlp));
          const hi = computeMorFromTau2(vNum.val + vNum.halfUlp);
          const tol = morNum.halfUlp + Math.max(0.06, 0.05 * expMor);
          if (morNum.val + tol < lo || morNum.val - tol > hi) {
            const key = `mlm-mor:${i}:${rowLabel}:${vNum.raw}:${morNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-mlm-mor-${findings.length + 1}`,
                detector: "psych_mlm_variance_r2",
                label: `Median Odds Ratio (MOR) contradicts random-intercept variance τ² (${rowLabel})`,
                severity: Math.abs(morNum.val - expMor) > 0.25 ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `τ² = ${vNum.raw}, MOR = ${morNum.raw}`,
                computed: `MOR = exp(0.9549·√τ²) = ${expMor.toFixed(2)}`,
                explanation: `From random-intercept variance τ² = ${vNum.raw}, exact MOR = exp(√(2·τ²)·Φ⁻¹(0.75)) = ${expMor.toFixed(2)}, contradicting printed MOR = ${morNum.raw}.`,
                assumption: "Applies to two-level logistic models reporting MOR and cluster variance τ².",
              });
            }
          }
        }
      } else if (isLogisticTbl && !vNum && iccNum && morNum && morNum.val >= 1 && morNum.val <= 100) {
        const iccScale = iccNum.isPercent || iccHdrPct || iccNum.val > 1.05 ? 100 : 1;
        const iccProp = iccNum.val / iccScale;
        if (iccProp > 0.002 && iccProp < 0.95) {
          const tauLo = computeTau2FromLogisticIcc(Math.max(0.001, iccProp - iccNum.halfUlp / iccScale));
          const tauHi = computeTau2FromLogisticIcc(Math.min(0.98, iccProp + iccNum.halfUlp / iccScale));
          const expMor = computeMorFromTau2(computeTau2FromLogisticIcc(iccProp));
          const lo = computeMorFromTau2(tauLo);
          const hi = computeMorFromTau2(tauHi);
          const tol = morNum.halfUlp + Math.max(0.08, 0.06 * expMor);
          if (morNum.val + tol < lo || morNum.val - tol > hi) {
            const key = `mlm-icc-mor:${i}:${rowLabel}:${iccNum.raw}:${morNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-mlm-iccmor-${findings.length + 1}`,
                detector: "psych_mlm_variance_r2",
                label: `Median Odds Ratio (MOR) contradicts multilevel logistic ICC (${rowLabel})`,
                severity: Math.abs(morNum.val - expMor) > 0.25 ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `ICC = ${iccNum.raw}${iccScale === 100 ? "%" : ""}, MOR = ${morNum.raw}`,
                computed: `Implied MOR from ICC = ${expMor.toFixed(2)}`,
                explanation: `In a two-level logistic model, ICC = ${iccNum.raw}${iccScale === 100 ? "%" : ""} implies τ² = ${computeTau2FromLogisticIcc(iccProp).toFixed(3)} and MOR = ${expMor.toFixed(2)}, contradicting printed MOR = ${morNum.raw}.`,
                assumption: "Applies to two-level logistic random-intercept models using π²/3.",
              });
            }
          }
        }
      }

      if (nullVar && vNum && vNum.val >= 0 && pcvNum && !/null|ref/i.test(cells[pcvCol] ?? "")) {
        const pcvScale = pcvNum.isPercent || pcvHdrPct || Math.abs(pcvNum.val) > 1.05 ? 100 : 1;
        const pcvPct = pcvNum.val * (100 / pcvScale);
        const expPcv = computePcvPercent(nullVar.val, vNum.val);
        const pcvLo = computePcvPercent(Math.max(1e-6, nullVar.val - nullVar.halfUlp), vNum.val + vNum.halfUlp);
        const pcvHi = computePcvPercent(nullVar.val + nullVar.halfUlp, Math.max(0, vNum.val - vNum.halfUlp));
        const tol = pcvNum.halfUlp * (100 / pcvScale) + 3.0;
        if (Math.abs(pcvPct) <= 105 && (pcvPct + tol < pcvLo || pcvPct - tol > pcvHi)) {
          const key = `mlm-pcv:${i}:${rowLabel}:${nullVar.raw}:${vNum.raw}:${pcvNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-mlm-pcv-${findings.length + 1}`,
              detector: "psych_mlm_variance_r2",
              label: `Proportional Change in Variance (PCV) contradicts null vs. model τ² (${rowLabel})`,
              severity: Math.abs(pcvPct - expPcv) > 10 ? "CRITICAL" : "HIGH",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `τ²_null = ${nullVar.raw}, τ² = ${vNum.raw}, PCV = ${pcvNum.raw}${pcvScale === 100 ? "%" : ""}`,
              computed: `PCV = 100 × (${nullVar.raw} − ${vNum.raw}) / ${nullVar.raw} = ${expPcv.toFixed(1)}%`,
              explanation: `Comparing model variance ${vNum.raw} to null-model variance ${nullVar.raw} gives PCV = ${expPcv.toFixed(1)}%, contradicting printed ${pcvNum.raw}.`,
              assumption: "Applies when PCV compares each model's variance to the Null model row in the same table.",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanMlIcReplay(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\baic\b/i.test(norm) ||
    !/log[\s-]*likelihood|log\s*\(\s*l\s*\)|\bll\b|\bllr\b|\bloglik\b|-2\s*ll|−2\s*ll|deviance/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;
    const cleanHdr = hdr.map((h) => cleanHeader(h));
    const tblCtx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");

    if (/\baicc\b|\bqaic\b|\bwaic\b|\bdic\b|quasi[\s-]*likelihood|penalized|gam\b|mgcv|effective\s*df|\bedf\b/i.test(tblCtx)) {
      continue;
    }

    const llCol = cleanHdr.findIndex(
      (h) =>
        /^(?:log[\s-]*likelihood(?:\s*\([^)]*\))?|loglik|log\s*\(\s*l\s*\)|ll(?:\s*\(model\))?|llr)$/i.test(
          h,
        ) && !/-2|−2|deviance/i.test(h),
    );
    const devCol = cleanHdr.findIndex((h) =>
      /^(?:[-−–—]\s*2\s*(?:×\s*)?(?:log[\s-]*likelihood|log\s*\(\s*l\s*\)|ll|llr)|deviance(?:\s*\(\s*[-−–—]?\s*2\s*ll[r]?\s*\))?)$/i.test(
        h,
      ),
    );
    const aicCol = cleanHdr.findIndex(
      (h) => /^aic(?:\s*\([^)]*\))?$/i.test(h) && !/aicc|qaic|waic|caic|delta|Δ/i.test(h),
    );
    const hasTestStatOrP = cleanHdr.some((h) =>
      /^(?:p|p[\s-]*value|sig\.?|χ\s*[2²]|x\s*[2²]|g\s*[2²]|lrt|delta\s*aic|Δ\s*aic)$/i.test(h),
    );
    const kCol = cleanHdr.findIndex((h) => {
      if (/^(?:npar|k|p|params|parameters|no\.?\s*of\s*parameters|free\s*parameters)$/i.test(h)) {
        return !/^p$/i.test(h) || !hasTestStatOrP;
      }
      return /^df$/i.test(h) && !hasTestStatOrP;
    });

    const hasResidStepAicCol = cleanHdr.some((h) =>
      /^resid\.?\s*(?:df|dev(?:iance)?)$/i.test(h),
    );
    if (hasResidStepAicCol) continue;

    if (aicCol === -1 || (llCol === -1 && devCol === -1)) continue;
    const isReml = /\breml\b|restricted\s*maximum\s*likelihood/i.test(tblCtx);
    const isLrtDiffTable = hasTestStatOrP;

    const hdrFirstIsNumericCol =
      /^(?:npar|k|df|aic|bic|log[\s-]*likelihood|loglik|ll|llr|deviance)$/i.test(
        cleanHdr[0] ?? "",
      );

    for (let r = i + 1; r < Math.min(lines.length, i + 60); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const rowLabel = cells[0] || `Row ${r - i}`;
      if (/^Δ|^delta\b|^diff/i.test(rowLabel)) continue;

      // R anova(null, full) prints headers without a leading "Model" column name
      // ("npar\tAIC\tBIC\tlogLik\tdeviance...") while data rows start with the model name ("Null\t11\t...").
      const rowShift =
        hdrFirstIsNumericCol && !parseLeadingNum(cells[0] ?? "") ? 1 : 0;
      const effLlCol = llCol !== -1 ? llCol + rowShift : -1;
      const effDevCol = devCol !== -1 ? devCol + rowShift : -1;
      const effAicCol = aicCol + rowShift;
      const effKCol = kCol !== -1 ? kCol + rowShift : -1;

      let llNum = effLlCol !== -1 ? parseLeadingNum(cells[effLlCol] ?? "") : null;
      let devNum = effDevCol !== -1 ? parseLeadingNum(cells[effDevCol] ?? "") : null;
      const aicNum = parseLeadingNum(cells[effAicCol] ?? "");
      const kNum = effKCol !== -1 ? parseLeadingNum(cells[effKCol] ?? "") : null;

      // Reconcile ±1 PDF tab column-shift on adjacent (logLik, deviance) columns
      // (e.g. an extra blank tab between BIC and logLik shifting logLik/deviance left by 1 in data rows).
      if (effLlCol !== -1 && effDevCol === effLlCol + 1) {
        const currentDevOk =
          llNum && devNum && Math.abs(devNum.val - -2 * llNum.val) <= devNum.halfUlp + 2 * llNum.halfUlp + 0.15;
        const currentAicOk =
          !aicNum ||
          !llNum ||
          !kNum ||
          Math.abs(aicNum.val - computeAicFromNeg2Ll(devNum ? devNum.val : -2 * llNum.val, kNum.val)) <=
            aicNum.halfUlp + (devNum ? devNum.halfUlp : 2 * llNum.halfUlp) + 0.4;
        if (!currentDevOk || !currentAicOk) {
          for (const delta of [-1, 1]) {
            const sLl = parseLeadingNum(cells[effLlCol + delta] ?? "");
            const sDev = parseLeadingNum(cells[effDevCol + delta] ?? "");
            if (!sLl || !sDev) continue;
            const sDevTol = sDev.halfUlp + 2 * sLl.halfUlp + 0.15;
            if (Math.abs(sDev.val - -2 * sLl.val) > sDevTol) continue;
            if (aicNum) {
              const sDiff = aicNum.val - sDev.val;
              const sTol = aicNum.halfUlp + sDev.halfUlp + 0.4;
              const kMatches =
                kNum && Number.isInteger(kNum.val) && Math.abs(aicNum.val - computeAicFromNeg2Ll(sDev.val, kNum.val)) <= sTol;
              const evenMatches = sDiff >= 1.5 && Math.abs(sDiff - Math.round(sDiff / 2) * 2) <= sTol;
              if (!kMatches && !evenMatches) continue;
            }
            llNum = sLl;
            devNum = sDev;
            break;
          }
        }
      }

      if (llNum && devNum) {
        const expDev = -2 * llNum.val;
        const devTol = devNum.halfUlp + 2 * llNum.halfUlp + 0.15;
        if (Math.abs(devNum.val - expDev) > devTol) {
          const key = `ic-dev-ll:${i}:${rowLabel}:${llNum.raw}:${devNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-ic-dev-${findings.length + 1}`,
              detector: "psych_ml_ic_replay",
              label: `Deviance (−2LL) contradicts −2 × Log-Likelihood (${rowLabel})`,
              severity: Math.abs(devNum.val - expDev) > 2 ? "CRITICAL" : "HIGH",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `LL = ${llNum.raw}, Deviance (−2LL) = ${devNum.raw}`,
              computed: `−2 × LL = ${expDev.toFixed(2)}`,
              explanation: `Multiplying log-likelihood ${llNum.raw} by −2 gives ${expDev.toFixed(2)}, contradicting printed Deviance (−2LL) = ${devNum.raw}.`,
              assumption: "Applies when Deviance equals −2 × Log-Likelihood for the same model.",
            });
          }
          continue;
        }
      }

      if (!aicNum) continue;
      const neg2LlVal = devNum ? devNum.val : llNum ? -2 * llNum.val : Number.NaN;
      const neg2LlUlp = devNum ? devNum.halfUlp : llNum ? 2 * llNum.halfUlp : 0;
      if (!Number.isFinite(neg2LlVal)) continue;

      const diff = aicNum.val - neg2LlVal;
      const diffTol = aicNum.halfUlp + neg2LlUlp + 0.05;

      if (kNum && Number.isInteger(kNum.val) && kNum.val >= 1 && kNum.val <= 500 && !isReml && !isLrtDiffTable) {
        const expAic = computeAicFromNeg2Ll(neg2LlVal, kNum.val);
        if (Math.abs(aicNum.val - expAic) > diffTol + 0.35) {
          const key = `ic-aic-k:${i}:${rowLabel}:${neg2LlVal.toFixed(2)}:${kNum.raw}:${aicNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-ic-aick-${findings.length + 1}`,
              detector: "psych_ml_ic_replay",
              label: `AIC contradicts −2LL + 2k (${rowLabel})`,
              severity: Math.abs(aicNum.val - expAic) > 3 ? "CRITICAL" : "HIGH",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `−2LL = ${neg2LlVal.toFixed(2)}, k = ${kNum.raw}, AIC = ${aicNum.raw}`,
              computed: `AIC = −2LL + 2k = ${expAic.toFixed(2)} (implied k = ${(diff / 2).toFixed(2)})`,
              explanation: `With −2LL = ${neg2LlVal.toFixed(2)} and k = ${kNum.raw} parameters, exact ML AIC = −2LL + 2k = ${expAic.toFixed(2)}, contradicting printed AIC = ${aicNum.raw}.`,
              assumption:
                "Applies to standard ML AIC = −2LL + 2k where the parameter column reports total estimated parameters k (not AICc or LRT Δdf).",
            });
          }
        }
      } else if (aicNum.decimals >= 1 && (devNum ? devNum.decimals >= 1 : (llNum?.decimals ?? 0) >= 1)) {
        const nearestEven = Math.round(diff / 2) * 2;
        const evenErr = Math.abs(diff - nearestEven);
        const minAllowTol = Math.max(0.22, diffTol + 0.08);
        if (diff < 1.5 - minAllowTol || (evenErr > minAllowTol && Math.abs(diff) < 2000)) {
          const key = `ic-even:${i}:${rowLabel}:${neg2LlVal.toFixed(2)}:${aicNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-ic-even-${findings.length + 1}`,
              detector: "psych_ml_ic_replay",
              label: `Impossible ML AIC − (−2LL): difference is not a positive even integer 2k (${rowLabel})`,
              severity: diff < 0 || evenErr > 0.5 ? "CRITICAL" : "HIGH",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${devNum ? `−2LL = ${devNum.raw}` : `LL = ${llNum?.raw ?? ""}`}, AIC = ${aicNum.raw}`,
              computed: `AIC − (−2LL) = ${diff.toFixed(3)} (must equal an even integer 2k ≥ 2)`,
              explanation: `In maximum-likelihood estimation, AIC = −2LL + 2k so AIC − (−2LL) must equal a positive even integer 2k; printed values differ by ${diff.toFixed(3)} (off by ${evenErr.toFixed(3)} from nearest even integer ${nearestEven}).`,
              assumption:
                "Applies to standard ML/REML AIC = −2LL + 2k (not small-sample AICc, quasi-likelihood QAIC, or penalized-spline GAM edf).",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanPsychometricsWave6(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanModeratedMediation(text),
    ...scanLgmCovariance(text),
    ...scanMlmVarianceR2(text),
    ...scanMlIcReplay(text),
  ];
}
