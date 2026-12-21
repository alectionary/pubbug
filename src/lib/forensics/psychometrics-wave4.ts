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

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function cleanHeader(raw: string): string {
  return raw
    .replace(/\\documentclass[\s\S]*?\\begin\{document\}/g, "")
    .replace(/\\end\{document\}/g, "")
    .replace(/\\boldsymbol\b|\\mathbf\b|\\mathrm\b|\\text\b|\\mathit\b/g, "")
    .replace(/\\sigma/g, "σ")
    .replace(/\\rho/g, "ρ")
    .replace(/\\delta/g, "δ")
    .replace(/\\Delta/g, "Δ")
    .replace(/\\Phi/g, "Φ")
    .replace(/\\phi|\\varphi/g, "φ")
    .replace(/\\alpha/g, "α")
    .replace(/\\beta/g, "β")
    .replace(/\\tau/g, "τ")
    .replace(/\\theta/g, "θ")
    .replace(/[$^{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + len + 90);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function invNormalCdf(p: number): number {
  if (!Number.isFinite(p) || p <= 0 || p >= 1) return Number.NaN;
  const a1 = -39.69683028665376;
  const a2 = 220.9460984245205;
  const a3 = -275.9285104469687;
  const a4 = 138.357751867269;
  const a5 = -30.66479806614716;
  const a6 = 2.506628277459239;
  const b1 = -54.47609879822406;
  const b2 = 161.5858368580409;
  const b3 = -155.6989798598866;
  const b4 = 66.80131188771972;
  const b5 = -13.28068155288572;
  const c1 = -0.007784894002430293;
  const c2 = -0.3223964580411365;
  const c3 = -2.400758277161838;
  const c4 = -2.549732539343734;
  const c5 = 4.374664141464968;
  const c6 = 2.938163982698783;
  const d1 = 0.007784695709041462;
  const d2 = 0.3224671290700398;
  const d3 = 2.445134137142996;
  const d4 = 3.754408661907416;
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) /
      ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return ((((((a1 * r + a2) * r + a3) * r + a4) * r + a5) * r + a6) * q) /
      (((((b1 * r + b2) * r + b3) * r + b4) * r + b5) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) /
    ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
}

export function computeOneFacetG(varP: number, varPiE: number, nI: number): number {
  if (
    !Number.isFinite(varP) ||
    !Number.isFinite(varPiE) ||
    !Number.isFinite(nI) ||
    varP < 0 ||
    varPiE < 0 ||
    nI <= 0
  ) {
    return Number.NaN;
  }
  const denom = varP + varPiE / nI;
  return denom > 0 ? varP / denom : Number.NaN;
}

export function computeOneFacetPhi(
  varP: number,
  varI: number,
  varPiE: number,
  nI: number,
): number {
  if (
    !Number.isFinite(varP) ||
    !Number.isFinite(varI) ||
    !Number.isFinite(varPiE) ||
    !Number.isFinite(nI) ||
    varP < 0 ||
    varI < 0 ||
    varPiE < 0 ||
    nI <= 0
  ) {
    return Number.NaN;
  }
  const denom = varP + (varI + varPiE) / nI;
  return denom > 0 ? varP / denom : Number.NaN;
}

export function computeIrt2PlMaxInfo(a: number, scalingD = 1.0): number {
  if (!Number.isFinite(a) || !Number.isFinite(scalingD) || a <= 0 || scalingD <= 0) {
    return Number.NaN;
  }
  const da = scalingD * a;
  return (da * da) / 4;
}

export function computeIrtSeFromInfo(info: number): number {
  if (!Number.isFinite(info) || info <= 0) return Number.NaN;
  return 1 / Math.sqrt(info);
}

export function computeBiserialFromPointBiserial(rPb: number, p: number): number {
  if (
    !Number.isFinite(rPb) ||
    !Number.isFinite(p) ||
    p <= 0.001 ||
    p >= 0.999 ||
    Math.abs(rPb) > 1
  ) {
    return Number.NaN;
  }
  const z = invNormalCdf(p);
  const phi = Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
  return (rPb * Math.sqrt(p * (1 - p))) / phi;
}

export function computeTScoreFromZ(z: number): number {
  if (!Number.isFinite(z)) return Number.NaN;
  return 50 + 10 * z;
}

export function computeIqFromZ(z: number): number {
  if (!Number.isFinite(z)) return Number.NaN;
  return 100 + 15 * z;
}

export function scanGTheory(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/generalizability\s*theory|\bg-?study\b|\bd-?study\b|\bg-?coefficient\b|\bphi-?coefficient\b|dependability\s*coefficient/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const checkPhiVsG = (
    gVal: NumVal,
    phiVal: NumVal,
    excerpt: string,
    ctxLabel: string,
  ): void => {
    if (gVal.val < 0 || gVal.val > 1.05 || phiVal.val < 0 || phiVal.val > 1.05) return;
    if (phiVal.val - gVal.val > gVal.halfUlp + phiVal.halfUlp + 0.008) {
      const key = `g-phi-gt-g:${ctxLabel}:${phiVal.raw}:${gVal.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-gt-phi-${findings.length + 1}`,
          detector: "psych_g_theory",
          label: `Impossible Generalizability Theory ordering: Φ exceeds G (${ctxLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 190),
          reported: `G (Eρ²) = ${gVal.raw}, Φ = ${phiVal.raw}`,
          computed: "Φ ≤ Eρ² (G) always (absolute error variance ≥ relative error variance)",
          explanation: `In Generalizability Theory, absolute error variance σ²(Δ) includes facet main effects in addition to relative error variance σ²(δ), so dependability Φ (${phiVal.raw}) cannot exceed generalizability G (${gVal.raw}).`,
          assumption:
            "Applies when G (Eρ²) and Φ evaluate the same D-study design and facet sample sizes.",
        });
      }
    }
  };

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;

    const cleanHdr = hdr.map((h) => cleanHeader(h));
    const gCol = cleanHdr.findIndex((h) =>
      /^(?:g[\s-]*coef(?:ficient)?(?:\s+[a-z])?|e\s*ρ(?:\s*rel)?\s*[2²]|e\s*rho\s*[2²]|generalizability(?:\s*coef(?:ficient)?)?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const phiCol = cleanHdr.findIndex((h) =>
      /^(?:phi[\s-]*coef(?:ficient)?(?:\s+[a-z])?|[φϕΦФ](?:[\s-]*coef(?:ficient)?)?|dependability(?:\s*coef(?:ficient)?)?|index\s*of\s*dependability\s*\([φϕΦФ]\)|d[\s-]*coef(?:ficient)?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const varPCol = cleanHdr.findIndex((h) =>
      /^σ\s*[2²]\s*\(\s*p\s*\)|^σ\s*p\s*[2²]|^σ\s*[2²]\s*p$/i.test(h),
    );
    const varRelCol = cleanHdr.findIndex(
      (h) => /^σ\s*[2²]\s*\(\s*δ\s*\)|^σ\s*δ\s*[2²]/.test(h) || /^relative\s*error\s*var/i.test(h),
    );
    const varAbsCol = cleanHdr.findIndex(
      (h) => /^σ\s*[2²]\s*\(\s*Δ\s*\)|^σ\s*Δ\s*[2²]/.test(h) || /^absolute\s*error\s*var/i.test(h),
    );

    if (gCol !== -1 && phiCol !== -1) {
      for (let r = i + 1; r < Math.min(lines.length, i + 100); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
        const rowLbl = cells[0] || `Row ${r - i}`;
        const gNum = parseLeadingNum(cells[gCol] ?? "");
        const phiNum = parseLeadingNum(cells[phiCol] ?? "");
        if (gNum && phiNum) {
          checkPhiVsG(gNum, phiNum, rl.replace(/\s+/g, " ").trim(), rowLbl);
        }
        if (varPCol !== -1) {
          const vp = parseLeadingNum(cells[varPCol] ?? "");
          const vRel = varRelCol !== -1 ? parseLeadingNum(cells[varRelCol] ?? "") : null;
          const vAbs = varAbsCol !== -1 ? parseLeadingNum(cells[varAbsCol] ?? "") : null;
          if (vRel && vAbs && vRel.val >= 0 && vAbs.val >= 0) {
            if (vAbs.val + vAbs.halfUlp < vRel.val - vRel.halfUlp - 0.005) {
              const key = `g-vabs-lt-vrel:${i}:${rowLbl}:${vRel.raw}:${vAbs.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-gt-err-${findings.length + 1}`,
                  detector: "psych_g_theory",
                  label: `Impossible G-theory error variance: σ²(Δ) < σ²(δ) (${rowLbl})`,
                  severity: "CRITICAL",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `σ²(δ) = ${vRel.raw}, σ²(Δ) = ${vAbs.raw}`,
                  computed: "σ²(Δ) ≥ σ²(δ) always",
                  explanation: `Absolute error variance σ²(Δ) (${vAbs.raw}) includes all relative error terms plus facet main effects, so it cannot be smaller than relative error variance σ²(δ) (${vRel.raw}).`,
                  assumption: "Applies to D-study relative and absolute error variances for the same design.",
                });
              }
            }
          }
          if (vp && vp.val > 0 && vRel && vRel.val >= 0 && gNum && gNum.val >= 0 && gNum.val <= 1.05) {
            const expG = vp.val / (vp.val + vRel.val);
            const gLo =
              Math.max(0, vp.val - vp.halfUlp) /
              (Math.max(0, vp.val - vp.halfUlp) + vRel.val + vRel.halfUlp);
            const gHi =
              (vp.val + vp.halfUlp) /
              (vp.val + vp.halfUlp + Math.max(0, vRel.val - vRel.halfUlp));
            if (gNum.val + gNum.halfUlp < gLo - 0.02 || gNum.val - gNum.halfUlp > gHi + 0.02) {
              const key = `g-replay-erho:${i}:${rowLbl}:${vp.raw}:${vRel.raw}:${gNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-gt-erho-${findings.length + 1}`,
                  detector: "psych_g_theory",
                  label: `D-study G-coefficient contradicts σ²(P) / [σ²(P) + σ²(δ)] (${rowLbl})`,
                  severity: Math.abs(gNum.val - expG) > 0.05 ? "CRITICAL" : "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `σ²(P) = ${vp.raw}, σ²(δ) = ${vRel.raw}, Eρ² = ${gNum.raw}`,
                  computed: `Eρ² = ${vp.raw} / (${vp.raw} + ${vRel.raw}) = ${expG.toFixed(3)}`,
                  explanation: `From universe-score variance σ²(P) = ${vp.raw} and relative error variance σ²(δ) = ${vRel.raw}, Eρ² = ${expG.toFixed(3)}, contradicting printed ${gNum.raw}.`,
                  assumption: "Applies when σ²(P), σ²(δ), and Eρ² correspond to the same D-study row.",
                });
              }
            }
          }
          if (vp && vp.val > 0 && vAbs && vAbs.val >= 0 && phiNum && phiNum.val >= 0 && phiNum.val <= 1.05) {
            const expPhi = vp.val / (vp.val + vAbs.val);
            const pLo =
              Math.max(0, vp.val - vp.halfUlp) /
              (Math.max(0, vp.val - vp.halfUlp) + vAbs.val + vAbs.halfUlp);
            const pHi =
              (vp.val + vp.halfUlp) /
              (vp.val + vp.halfUlp + Math.max(0, vAbs.val - vAbs.halfUlp));
            if (phiNum.val + phiNum.halfUlp < pLo - 0.02 || phiNum.val - phiNum.halfUlp > pHi + 0.02) {
              const key = `g-replay-phi:${i}:${rowLbl}:${vp.raw}:${vAbs.raw}:${phiNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-gt-dphi-${findings.length + 1}`,
                  detector: "psych_g_theory",
                  label: `D-study Φ-coefficient contradicts σ²(P) / [σ²(P) + σ²(Δ)] (${rowLbl})`,
                  severity: Math.abs(phiNum.val - expPhi) > 0.05 ? "CRITICAL" : "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `σ²(P) = ${vp.raw}, σ²(Δ) = ${vAbs.raw}, Φ = ${phiNum.raw}`,
                  computed: `Φ = ${vp.raw} / (${vp.raw} + ${vAbs.raw}) = ${expPhi.toFixed(3)}`,
                  explanation: `From universe-score variance σ²(P) = ${vp.raw} and absolute error variance σ²(Δ) = ${vAbs.raw}, Φ = ${expPhi.toFixed(3)}, contradicting printed ${phiNum.raw}.`,
                  assumption: "Applies when σ²(P), σ²(Δ), and Φ correspond to the same D-study row.",
                });
              }
            }
          }
        }
      }
    }

    const vcPctPairs: Array<{ vcCol: number; pctCol: number }> = [];
    for (let c = 0; c < cleanHdr.length - 1; c++) {
      const h1 = cleanHdr[c] ?? "";
      const h2 = cleanHdr[c + 1] ?? "";
      if (
        /(?:estimated\s*)?variance\s*component|\bvc\b|^variance(?:\s*\([^)]*\))?$/i.test(h1) &&
        /percent|%\s*(?:of\s*total)?\s*variance|total\s*variance\s*\(%\)|^%\s*vc$|^%$/i.test(h2)
      ) {
        vcPctPairs.push({ vcCol: c, pctCol: c + 1 });
      }
    }
    for (const pair of vcPctPairs) {
      type VcRow = {
        label: string;
        vc: NumVal | null;
        pct: NumVal;
        line: string;
      };
      let rows: VcRow[] = [];
      let hasTotalRow = false;
      let hasResidualRow = false;
      let hasNonNumericVc = false;
      let negVcAbsSum = 0;
      let panelIdx = 0;

      const flushPanel = (): void => {
        if (rows.length >= 3 && (hasTotalRow || hasResidualRow)) {
          const pctSum = rows.reduce((acc, row) => acc + row.pct.val, 0);
          const posVcSum = rows.reduce((acc, row) => acc + (row.vc ? row.vc.val : 0), 0);
          const negClampSlack =
            negVcAbsSum > 0 && posVcSum > negVcAbsSum
              ? (100 * negVcAbsSum) / (posVcSum - negVcAbsSum) + 0.5
              : 0;
          const sumTol = rows.reduce((acc, row) => acc + row.pct.halfUlp, 0) + 1.5 + negClampSlack;
          if (Math.abs(pctSum - 100) > sumTol && pctSum > 20 && pctSum < 180) {
            const key = `g-pct-sum:${i}:${pair.pctCol}:${panelIdx}:${pctSum.toFixed(1)}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-gt-sum-${findings.length + 1}`,
                detector: "psych_g_theory",
                label: "G-study variance component percentages do not sum to 100%",
                severity: Math.abs(pctSum - 100) > 5 ? "CRITICAL" : "HIGH",
                excerpt: rows
                  .slice(0, 4)
                  .map((r) => `${r.label}: ${r.pct.raw}%`)
                  .join(" | "),
                reported: `Component % sum = ${pctSum.toFixed(2)}% (${rows.length} components)`,
                computed: "100.0% (complete G-study variance decomposition)",
                explanation: `The ${rows.length} reported variance component percentages sum to ${pctSum.toFixed(2)}%, deviating from 100% by ${Math.abs(pctSum - 100).toFixed(2)} percentage points (exceeding rounding tolerance ±${sumTol.toFixed(2)}%).`,
                assumption:
                  "Applies when all variance components (including residual/error) for a single G-study facet design are listed in the column.",
              });
            }
          }
          if (!hasNonNumericVc && negVcAbsSum === 0) {
            const vcSum = posVcSum;
            if (vcSum > 0 && Math.abs(pctSum - 100) <= sumTol) {
              for (const row of rows) {
                if (!row.vc) continue;
                const expPct = (100 * row.vc.val) / vcSum;
                const pctTol = row.pct.halfUlp + (100 * row.vc.halfUlp) / vcSum + 1.5;
                if (Math.abs(row.pct.val - expPct) > pctTol) {
                  const key = `g-vc-pct:${i}:${pair.vcCol}:${panelIdx}:${row.label}:${row.vc.raw}:${row.pct.raw}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `psych-gt-vc-${findings.length + 1}`,
                      detector: "psych_g_theory",
                      label: `G-study variance % contradicts variance component ratio (${row.label})`,
                      severity: Math.abs(row.pct.val - expPct) > 5 ? "CRITICAL" : "HIGH",
                      excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                      reported: `VC = ${row.vc.raw}, Percent = ${row.pct.raw}% (ΣVC = ${vcSum.toFixed(4)})`,
                      computed: `100 × VC / ΣVC = ${expPct.toFixed(2)}%`,
                      explanation: `Dividing variance component ${row.vc.raw} by the column total ${vcSum.toFixed(4)} yields ${expPct.toFixed(2)}%, contradicting printed ${row.pct.raw}%.`,
                      assumption:
                        "Applies when all variance components for the G-study design appear in the same column.",
                    });
                  }
                }
              }
            }
          }
        }
        rows = [];
        hasTotalRow = false;
        hasResidualRow = false;
        hasNonNumericVc = false;
        negVcAbsSum = 0;
        panelIdx++;
      };

      for (let r = i + 1; r < Math.min(lines.length, i + 80); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
        const lbl = cells[0] ?? "";
        if (/^total\b/i.test(lbl)) {
          hasTotalRow = true;
          flushPanel();
          continue;
        }
        const vc = parseLeadingNum(cells[pair.vcCol] ?? "");
        const pct = parseLeadingNum(cells[pair.pctCol] ?? "");
        if (!pct) {
          if (lbl && rows.length >= 3 && hasResidualRow) {
            flushPanel();
          }
          continue;
        }
        if (/resid|error|\be\b|,e\b/i.test(lbl)) hasResidualRow = true;
        if (pct.val < 0 || pct.val > 100.5) continue;
        if (vc && vc.val < 0) {
          negVcAbsSum += Math.abs(vc.val);
          continue;
        }
        if (!vc) hasNonNumericVc = true;
        rows.push({ label: lbl || `Row ${r - i}`, vc, pct, line: rl });
      }
      flushPanel();
    }
  }

  const gRowRe =
    /^(?:g[\s-]*coef(?:ficient)?(?:\s+[a-z])?|e\s*ρ\s*[2²]|generalizability(?:\s*coef(?:ficient)?)?(?:\s*\([^)]*\))?)$/i;
  const phiRowRe =
    /^(?:phi[\s-]*coef(?:ficient)?(?:\s+[a-z])?|[φϕΦФ](?:[\s-]*coef(?:ficient)?)?(?:\s+[a-z])?|dependability(?:\s*coef(?:ficient)?)?|index\s*of\s*dependability\s*\([φϕΦФ]\))$/i;
  for (let i = 0; i < lines.length; i++) {
    const l1 = lines[i] ?? "";
    if (!l1.includes("\t")) continue;
    const c1 = stripTrailingEmpty(l1.split("\t").map((c) => c.trim()));
    const isG1 = gRowRe.test(c1[0] ?? "");
    const isP1 = phiRowRe.test(c1[0] ?? "");
    if (!isG1 && !isP1) continue;
    for (let k = 1; k <= 3 && i + k < lines.length; k++) {
      const lk = lines[i + k] ?? "";
      if (!lk.includes("\t")) break;
      const ck = stripTrailingEmpty(lk.split("\t").map((c) => c.trim()));
      const matchP = isG1 && phiRowRe.test(ck[0] ?? "");
      const matchG = isP1 && gRowRe.test(ck[0] ?? "");
      if (!matchP && !matchG) continue;
      const gCells = isG1 ? c1 : ck;
      const pCells = isG1 ? ck : c1;
      const lim = Math.min(gCells.length, pCells.length);
      for (let col = 1; col < lim; col++) {
        const gNum = parseLeadingNum(gCells[col] ?? "");
        const phiNum = parseLeadingNum(pCells[col] ?? "");
        if (!gNum || !phiNum) continue;
        checkPhiVsG(
          gNum,
          phiNum,
          `${l1.replace(/\s+/g, " ").trim()} | ${lk.replace(/\s+/g, " ").trim()}`,
          `Col ${col}`,
        );
      }
      break;
    }
  }

  const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
  for (const sent of sentences) {
    if (!/generalizab|dependab|g[\s-]*coef|phi[\s-]*coef|e\s*ρ\s*[2²]/i.test(sent)) continue;
    const gM = sent.match(
      /\b(?:g[\s-]*coefficient|e\s*ρ\s*[2²]|generalizability\s+coefficient)\s*(?:=|was|of|:)\s*(\d?\.\d+)/i,
    );
    const pM = sent.match(
      /\b(?:phi[\s-]*coefficient|dependability\s+coefficient|φ|ϕ)\s*(?:=|was|of|:)\s*(\d?\.\d+)/i,
    );
    if (gM?.[1] && pM?.[1]) {
      const gNum = parseNum(gM[1]);
      const pNum = parseNum(pM[1]);
      if (gNum && pNum) {
        checkPhiVsG(gNum, pNum, sent.trim(), "Prose");
      }
    }
  }

  return findings;
}

export function scanIrtBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/graded\s*response\s*model|\bgrm\b|\b2pl\b|\b3pl\b|item\s*response\s*theory|\birt\b|test\s*information/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);
  const docHasGrm = /graded\s*response\s*model|\bgrm\b|samejima/i.test(norm);
  const docHasUnorderedIrt =
    /partial\s*credit|\bpcm\b|\bgpcm\b|rating\s*scale\s*model|\brsm\b|andrich|nominal\s*response|sequential\s*response/i.test(
      norm,
    );

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;

    const cleanHdr = hdr.map((h) => cleanHeader(h));
    const threshGroups: Array<Array<{ idx: number; ord: number; label: string }>> = [];
    for (let c = 0; c < cleanHdr.length; c++) {
      const h = cleanHdr[c] ?? "";
      const m = h.match(
        /^(?:b\s*_?\s*(\d)|(?:difficulty|threshold|boundary)\s*(?:(\d)\s*(?:\(\s*b\s*_?\s*\d\s*\))?|\(\s*b\s*_?\s*(\d)\s*\))|[τβ]\u0302?\s*_?\s*(\d))(?:\s*\(\s*se\s*\))?$/i,
      );
      if (m) {
        const ordStr = m[1] ?? m[2] ?? m[3] ?? m[4];
        const ord = Number(ordStr);
        if (Number.isInteger(ord) && ord >= 1 && ord <= 9) {
          const curGroup = threshGroups[threshGroups.length - 1];
          const prev = curGroup?.[curGroup.length - 1];
          if (curGroup && prev && ord > prev.ord && c - prev.idx <= 2) {
            curGroup.push({ idx: c, ord, label: h });
          } else {
            threshGroups.push([{ idx: c, ord, label: h }]);
          }
        }
      }
    }
    const validThreshGroups = threshGroups.filter((g) => g.length >= 2);
    const totalThreshCols = validThreshGroups.reduce((s, g) => s + g.length, 0);

    const aCol = cleanHdr.findIndex((h) =>
      /^(?:a|α|slope|discrimination(?:\s*\(\s*[aα]\s*\d?\s*\))?|[aα]\s*\(\s*se\s*\))$/i.test(h),
    );
    const hasBParamCol =
      totalThreshCols > 0 ||
      cleanHdr.some((h) =>
        /^(?:b|difficulty(?:\s*\(\s*b\s*\))?|b\s*\(\s*se\s*\))$/i.test(h),
      );
    const isAlphaMatrix =
      cleanHdr.some((h) => /^d$/i.test(h)) && cleanHdr.some((h) => /^e$/i.test(h));
    const tblCtx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
    const isRegressionTable =
      /hierarchical\s*regression|linear\s*regression|logistic\s*regression|predictive\s*(?:\([^)]*\)\s*)?validity|outcome:/i.test(
        tblCtx,
      );
    const has3PlContext = /\b3pl\b|three[\s-]*parameter|guessing|lower\s*asymptote/i.test(
      `${tblCtx} ${norm.slice(0, 6000)}`,
    );
    const cCol = cleanHdr.findIndex((h) => {
      if (
        /^(?:guessing(?:\s*\(\s*c\s*\))?|lower\s*asymptote(?:\s*\(\s*c\s*\))?|pseudo-?guessing(?:\s*\(\s*c\s*\))?|c\s*\(\s*(?:se|guessing|asymptote)\s*\))$/i.test(
          h,
        )
      ) {
        return true;
      }
      return /^c$/i.test(h) && !isAlphaMatrix && (aCol !== -1 || hasBParamCol) && has3PlContext;
    });
    const infoCol = cleanHdr.findIndex((h) =>
      /^(?:max(?:imum)?\s*info(?:rmation)?|i\s*_?\s*max|peak\s*info(?:rmation)?|test\s*information|tif|i\s*\(\s*[θΘ]\s*\))$/i.test(
        h,
      ),
    );
    const seCol = cleanHdr.findIndex((h) =>
      /^(?:se\s*\(\s*[θΘ]\s*\)|standard\s*error\s*\(\s*[θΘ]\s*\)|sem\s*\(\s*[θΘ]\s*\))$/i.test(h),
    );

    const tableIsGrm =
      !isRegressionTable &&
      ((docHasGrm && !docHasUnorderedIrt) ||
        (/graded\s*response|\bgrm\b|samejima/i.test(tblCtx) &&
          !/partial\s*credit|\bpcm\b|\bgpcm\b|rating\s*scale|\brsm\b|andrich|intercept|\bd\s*1\b/i.test(
            tblCtx,
          )));
    const isSlopeIntercept = /intercept|\bd\s*_?\s*1\b|\bmdirt\b|mirt.*intercept/i.test(tblCtx);

    for (let r = i + 1; r < Math.min(lines.length, i + 120); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const rowLabel = cells[0] || cells[1] || `Row ${r - i}`;

      if (tableIsGrm && !isSlopeIntercept && validThreshGroups.length > 0) {
        for (let gIdx = 0; gIdx < validThreshGroups.length; gIdx++) {
          const group = validThreshGroups[gIdx] ?? [];
          const vals: Array<{ ord: number; num: NumVal }> = [];
          for (const tc of group) {
            const n = parseLeadingNum(cells[tc.idx] ?? "");
            if (n && Math.abs(n.val) <= 20) vals.push({ ord: tc.ord, num: n });
          }
          if (vals.length >= 2) {
            const strictlyDesc = vals.every(
              (v, idx) => idx === 0 || v.num.val < (vals[idx - 1]?.num.val ?? 0) - 0.05,
            );
            if (!strictlyDesc) {
              for (let k = 1; k < vals.length; k++) {
                const prev = vals[k - 1];
                const cur = vals[k];
                if (!prev || !cur) continue;
                if (cur.num.val < prev.num.val - prev.num.halfUlp - cur.num.halfUlp - 0.02) {
                  const key = `grm-order:${i}:${gIdx}:${rowLabel}:${prev.ord}:${cur.ord}:${prev.num.raw}:${cur.num.raw}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `psych-irt-grm-${findings.length + 1}`,
                      detector: "psych_irt_bounds",
                      label: `Impossible GRM threshold inversion: b${cur.ord} < b${prev.ord} (${rowLabel})`,
                      severity: "CRITICAL",
                      excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                      reported: `b${prev.ord} = ${prev.num.raw}, b${cur.ord} = ${cur.num.raw}`,
                      computed: `b${prev.ord} ≤ b${cur.ord} required in Samejima's Graded Response Model`,
                      explanation: `In Samejima's Graded Response Model (GRM), cumulative category boundary parameters must be monotonically non-decreasing (b${prev.ord} ≤ b${cur.ord}); reported b${cur.ord} (${cur.num.raw}) is strictly below b${prev.ord} (${prev.num.raw}).`,
                      assumption:
                        "Applies to Samejima GRM difficulty thresholds b_k (not PCM/GPCM/RSM Andrich thresholds or decreasing mirt d_k intercepts).",
                    });
                  }
                }
              }
            }
          }
        }
      }

      if (cCol !== -1) {
        const cNum = parseLeadingNum(cells[cCol] ?? "");
        if (cNum && !cNum.isPercent && (cNum.val < -0.005 || cNum.val > 1.005)) {
          const key = `irt-c-bound:${i}:${rowLabel}:${cNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-irt-c-${findings.length + 1}`,
              detector: "psych_irt_bounds",
              label: `Impossible 3PL guessing parameter c outside [0, 1] (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `c = ${cNum.raw}`,
              computed: "0 ≤ c ≤ 1 always (lower asymptote probability)",
              explanation: `A 3PL IRT guessing/lower-asymptote parameter is a probability bounded in [0, 1]; reported c = ${cNum.raw} is outside this range.`,
              assumption: "Applies to standard 3PL lower-asymptote probability parameters.",
            });
          }
        }
      }

      if (aCol !== -1 && infoCol !== -1 && cCol === -1 && totalThreshCols <= 1) {
        const aNum = parseLeadingNum(cells[aCol] ?? "");
        const iNum = parseLeadingNum(cells[infoCol] ?? "");
        if (aNum && iNum && aNum.val > 0.1 && aNum.val < 15 && iNum.val > 0) {
          const aLo = Math.max(0.05, aNum.val - aNum.halfUlp);
          const aHi = aNum.val + aNum.halfUlp;
          const i1Lo = computeIrt2PlMaxInfo(aLo, 1.0);
          const i1Hi = computeIrt2PlMaxInfo(aHi, 1.0);
          const iDLo = computeIrt2PlMaxInfo(aLo, 1.702);
          const iDHi = computeIrt2PlMaxInfo(aHi, 1.702);
          const fits1 = iNum.val + iNum.halfUlp >= i1Lo - 0.05 && iNum.val - iNum.halfUlp <= i1Hi + 0.05;
          const fitsD = iNum.val + iNum.halfUlp >= iDLo - 0.05 && iNum.val - iNum.halfUlp <= iDHi + 0.05;
          if (!fits1 && !fitsD) {
            const key = `irt-2pl-info:${i}:${rowLabel}:${aNum.raw}:${iNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-irt-info-${findings.length + 1}`,
                detector: "psych_irt_bounds",
                label: `2PL peak item information contradicts slope a (${rowLabel})`,
                severity: "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `a = ${aNum.raw}, I_max = ${iNum.raw}`,
                computed: `I_max = a²/4 = ${computeIrt2PlMaxInfo(aNum.val, 1.0).toFixed(3)} (D=1.0) or ${computeIrt2PlMaxInfo(aNum.val, 1.702).toFixed(3)} (D=1.702)`,
                explanation: `For a dichotomous 2PL item with discrimination a = ${aNum.raw}, peak item information is (Da)²/4 = ${computeIrt2PlMaxInfo(aNum.val, 1.0).toFixed(3)} (D = 1.0) or ${computeIrt2PlMaxInfo(aNum.val, 1.702).toFixed(3)} (D = 1.702), contradicting printed ${iNum.raw}.`,
                assumption:
                  "Applies to dichotomous 2PL maximum item information (not polytomous GRM or 3PL items).",
              });
            }
          }
        }
      }

      if (infoCol !== -1 && seCol !== -1) {
        const iNum = parseLeadingNum(cells[infoCol] ?? "");
        const seNum = parseLeadingNum(cells[seCol] ?? "");
        if (iNum && seNum && iNum.val > 0.25 && seNum.val > 0.01 && seNum.val < 5) {
          const seLo = computeIrtSeFromInfo(iNum.val + iNum.halfUlp);
          const seHi = computeIrtSeFromInfo(Math.max(0.05, iNum.val - iNum.halfUlp));
          const seMid = computeIrtSeFromInfo(iNum.val);
          if (seNum.val + seNum.halfUlp < seLo - 0.025 || seNum.val - seNum.halfUlp > seHi + 0.025) {
            const key = `irt-tif-se:${i}:${rowLabel}:${iNum.raw}:${seNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-irt-se-${findings.length + 1}`,
                detector: "psych_irt_bounds",
                label: `IRT SE(θ) contradicts 1 / √I(θ) (${rowLabel})`,
                severity: Math.abs(seNum.val - seMid) > 0.08 ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `I(θ) = ${iNum.raw}, SE(θ) = ${seNum.raw}`,
                computed: `SE(θ) = 1 / √I(θ) = ${seMid.toFixed(3)}`,
                explanation: `In IRT, conditional standard error satisfies SE(θ) = 1 / √I(θ) = 1 / √${iNum.raw} = ${seMid.toFixed(3)}, contradicting printed SE(θ) = ${seNum.raw}.`,
                assumption:
                  "Applies to asymptotic Fisher test information I(θ) and MLE standard error SE(θ) at the same θ level.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanCttItemAnalysis(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/difficulty\s*index|discrimination\s*index|point[\s-]*biserial|biserial\s*correlat/i.test(norm)
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;

    const pUpCol = hdr.findIndex((h) =>
      /^(?:p\s*_?\s*(?:u|up|upper|high|top)|upper\s*(?:group\s*)?(?:p|%|correct|difficulty))(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const pLoCol = hdr.findIndex((h) =>
      /^(?:p\s*_?\s*(?:l|lo|low|lower|bottom)|lower\s*(?:group\s*)?(?:p|%|correct|difficulty))(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const dCol = hdr.findIndex((h) =>
      /^(?:discrimination(?:\s*index)?(?:\s*\(\s*d(?:i)?\s*\))?|d\s*index|\bdi\b|d)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const rPbCol = hdr.findIndex((h) =>
      /^(?:point[\s-]*biserial(?:\s*(?:r|corr(?:elation)?))?|r\s*_?\s*pb(?:is)?|rpb)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const rBisCol = hdr.findIndex((h) =>
      /^(?:biserial(?:\s*(?:r|corr(?:elation)?))?|r\s*_?\s*bis|rbis)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const pCol = hdr.findIndex((h) =>
      /^(?:difficulty(?:\s*index)?(?:\s*\(\s*p\s*\))?|p[\s-]*value(?:\s*\(difficulty\))?|item\s*difficulty)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );

    const hasUpperLowerD = pUpCol !== -1 && pLoCol !== -1 && dCol !== -1;
    const hasBisPb = rPbCol !== -1 && rBisCol !== -1;
    if (!hasUpperLowerD && !hasBisPb) continue;

    const pUpPct = pUpCol !== -1 && /%/i.test(hdr[pUpCol] ?? "");
    const pLoPct = pLoCol !== -1 && /%/i.test(hdr[pLoCol] ?? "");
    const dPct = dCol !== -1 && /%/i.test(hdr[dCol] ?? "");
    const pHdrPct = pCol !== -1 && /%/i.test(hdr[pCol] ?? "");

    for (let r = i + 1; r < Math.min(lines.length, i + 150); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const rowLabel = cells[0] || `Row ${r - i}`;

      if (hasUpperLowerD) {
        const pu = parseLeadingNum(cells[pUpCol] ?? "");
        const pl = parseLeadingNum(cells[pLoCol] ?? "");
        const dv = parseLeadingNum(cells[dCol] ?? "");
        if (pu && pl && dv) {
          const uScale = pu.isPercent || pUpPct || pu.val > 1.05 ? 100 : 1;
          const lScale = pl.isPercent || pLoPct || pl.val > 1.05 ? 100 : 1;
          const dScale = dv.isPercent || dPct || Math.abs(dv.val) > 1.05 ? 100 : 1;
          const puNorm = pu.val / uScale;
          const plNorm = pl.val / lScale;
          const dNorm = dv.val / dScale;
          if (
            puNorm >= 0 &&
            puNorm <= 1.01 &&
            plNorm >= 0 &&
            plNorm <= 1.01 &&
            Math.abs(dNorm) <= 1.05
          ) {
            const expD = puNorm - plNorm;
            const tol = pu.halfUlp / uScale + pl.halfUlp / lScale + dv.halfUlp / dScale + 0.02;
            if (Math.abs(dNorm - expD) > tol) {
              const key = `ctt-d:${i}:${rowLabel}:${pu.raw}:${pl.raw}:${dv.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-ctt-d-${findings.length + 1}`,
                  detector: "psych_ctt_item_analysis",
                  label: `Item discrimination D contradicts P_upper − P_lower (${rowLabel})`,
                  severity: Math.abs(dNorm - expD) > 0.08 ? "CRITICAL" : "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `P_upper = ${pu.raw}, P_lower = ${pl.raw}, D = ${dv.raw}`,
                  computed: `D = P_upper − P_lower = ${expD.toFixed(3)}`,
                  explanation: `Kelley's upper–lower discrimination index equals P_upper − P_lower = ${puNorm.toFixed(3)} − ${plNorm.toFixed(3)} = ${expD.toFixed(3)}, contradicting printed D = ${dv.raw}.`,
                  assumption:
                    "Applies to classical upper–lower extreme-group discrimination index D = P_upper − P_lower.",
                });
              }
            }
          }
        }
      }

      if (hasBisPb) {
        const rpb = parseLeadingNum(cells[rPbCol] ?? "");
        const rbis = parseLeadingNum(cells[rBisCol] ?? "");
        if (rpb && rbis && Math.abs(rpb.val) > 0.05 && Math.abs(rpb.val) <= 1) {
          const minRatio = Math.sqrt(Math.PI / 2);
          const minAbsBis = minRatio * Math.max(0, Math.abs(rpb.val) - rpb.halfUlp);
          const sameSign = Math.sign(rpb.val) === Math.sign(rbis.val);
          if (!sameSign && Math.abs(rbis.val) > 0.05) {
            const key = `ctt-bis-sign:${i}:${rowLabel}:${rpb.raw}:${rbis.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-ctt-bis-${findings.length + 1}`,
                detector: "psych_ctt_item_analysis",
                label: `Impossible item correlation: r_bis and r_pb have opposite signs (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `r_pb = ${rpb.raw}, r_bis = ${rbis.raw}`,
                computed: "r_bis = r_pb · √(p(1−p)) / φ(z_p) preserves sign always",
                explanation: `Biserial and point-biserial correlations are related by a strictly positive multiplier ≥ √(π/2) ≈ 1.253 and cannot have opposite signs.`,
                assumption: "Applies when r_pb and r_bis evaluate the same item on the same sample.",
              });
            }
          } else if (Math.abs(rbis.val) + rbis.halfUlp < minAbsBis - 0.025) {
            const key = `ctt-bis-bound:${i}:${rowLabel}:${rpb.raw}:${rbis.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-ctt-bis-${findings.length + 1}`,
                detector: "psych_ctt_item_analysis",
                label: `Impossible biserial correlation: |r_bis| < 1.253·|r_pb| (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `r_pb = ${rpb.raw}, r_bis = ${rbis.raw}`,
                computed: `|r_bis| ≥ √(π/2)·|r_pb| = ${(minRatio * Math.abs(rpb.val)).toFixed(3)} always`,
                explanation: `Because √(p(1−p))/φ(z_p) ≥ √(π/2) ≈ 1.2533 for all p ∈ (0, 1), |r_bis| must be at least ${(minRatio * Math.abs(rpb.val)).toFixed(3)}, contradicting printed r_bis = ${rbis.raw}.`,
                assumption: "Applies when r_pb and r_bis summarize the same dichotomous item.",
              });
            }
          } else if (pCol !== -1) {
            const pNum = parseLeadingNum(cells[pCol] ?? "");
            if (pNum) {
              const pScale = pNum.isPercent || pHdrPct || pNum.val > 1.05 ? 100 : 1;
              const pNorm = pNum.val / pScale;
              if (pNorm > 0.05 && pNorm < 0.95) {
                const expBis = computeBiserialFromPointBiserial(rpb.val, pNorm);
                if (Number.isFinite(expBis) && Math.abs(rbis.val - expBis) > 0.06) {
                  const key = `ctt-bis-exact:${i}:${rowLabel}:${pNum.raw}:${rpb.raw}:${rbis.raw}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `psych-ctt-bis-${findings.length + 1}`,
                      detector: "psych_ctt_item_analysis",
                      label: `Biserial correlation contradicts r_pb and difficulty p (${rowLabel})`,
                      severity: "HIGH",
                      excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                      reported: `p = ${pNum.raw}, r_pb = ${rpb.raw}, r_bis = ${rbis.raw}`,
                      computed: `r_bis = r_pb · √(p(1−p)) / φ(z_p) = ${expBis.toFixed(3)}`,
                      explanation: `From difficulty p = ${pNorm.toFixed(3)} and r_pb = ${rpb.raw}, exact biserial correlation is ${expBis.toFixed(3)}, contradicting printed ${rbis.raw}.`,
                      assumption:
                        "Applies to standard dichotomous item biserial vs point-biserial correlation.",
                    });
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanNormScales(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\bt-?score\b|\bz-?score\b|\bstandard\s*score\b|\biq\b/i.test(norm) ||
    /bone\s*mineral\s*density|\bbmd\b|\bdxa\b|\bdexa\b|osteoporosis|femoral\s*neck|lumbar\s*spine/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);
  const nonStdIq = /\bsd\s*=\s*(?:16|24)\b|cattell|stanford-?binet\s*(?:iv|4)/i.test(norm);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;

    const zCol = hdr.findIndex((h) =>
      /^(?:z[\s-]*score(?:s)?|mean\s*z[\s-]*score)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const tCol = hdr.findIndex(
      (h) =>
        /^(?:t[\s-]*score(?:s)?|mean\s*t[\s-]*score)(?:\s*\([^)]*\))?$/i.test(h) &&
        !/degrees\s*of\s*freedom|\bdf\b/i.test(h),
    );
    const iqCol = hdr.findIndex((h) =>
      /^(?:iq(?:\s*score)?|fsiq|standard\s*score\s*\(\s*m\s*=\s*100[^)]*\))$/i.test(h),
    );

    const checkZT = zCol !== -1 && tCol !== -1;
    const checkZIq = !nonStdIq && zCol !== -1 && iqCol !== -1;
    const checkTIq = !nonStdIq && tCol !== -1 && iqCol !== -1;
    if (!checkZT && !checkZIq && !checkTIq) continue;

    const tblCtx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
    if (/normaliz|area\s*transform|rankit|blom|percentile\s*rank\s*transform|non-?linear|sd\s*=\s*(?:16|24)/i.test(tblCtx)) {
      continue;
    }

    for (let r = i + 1; r < Math.min(lines.length, i + 100); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const rowLabel = cells[0] || `Row ${r - i}`;

      if (checkZT) {
        const z = parseLeadingNum(cells[zCol] ?? "");
        const t = parseLeadingNum(cells[tCol] ?? "");
        if (z && t && Math.abs(z.val) <= 5 && t.val >= 5 && t.val <= 115) {
          const expMag = 10 * Math.abs(z.val);
          const repMag = Math.abs(t.val - 50);
          const tol = 10 * z.halfUlp + t.halfUlp + 1.5;
          if (Math.abs(repMag - expMag) > tol) {
            const key = `norm-zt:${i}:${rowLabel}:${z.raw}:${t.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const expPos = computeTScoreFromZ(z.val);
              const expNeg = computeTScoreFromZ(-z.val);
              findings.push({
                id: `psych-norm-zt-${findings.length + 1}`,
                detector: "psych_norm_scales",
                label: `Standardized T-score contradicts z-score (${rowLabel})`,
                severity: Math.abs(repMag - expMag) > 5 ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `z = ${z.raw}, T-score = ${t.raw}`,
                computed: `T = 50 ± 10z = ${expPos.toFixed(1)} (or ${expNeg.toFixed(1)} if sign-inverted)`,
                explanation: `Under the standard linear T-score scale (M = 50, SD = 10), z = ${z.raw} maps to T = ${expPos.toFixed(1)} (or ${expNeg.toFixed(1)} if inverted), contradicting printed T = ${t.raw}.`,
                assumption:
                  "Applies to linear psychometric T-scores (M = 50, SD = 10) and z-scores on the same scale and norm group.",
              });
            }
          }
        }
      }

      if (checkZIq) {
        const z = parseLeadingNum(cells[zCol] ?? "");
        const iq = parseLeadingNum(cells[iqCol] ?? "");
        if (z && iq && Math.abs(z.val) <= 5 && iq.val >= 40 && iq.val <= 170) {
          const expMag = 15 * Math.abs(z.val);
          const repMag = Math.abs(iq.val - 100);
          const tol = 15 * z.halfUlp + iq.halfUlp + 2.0;
          if (Math.abs(repMag - expMag) > tol) {
            const key = `norm-ziq:${i}:${rowLabel}:${z.raw}:${iq.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const expIq = computeIqFromZ(z.val);
              findings.push({
                id: `psych-norm-iq-${findings.length + 1}`,
                detector: "psych_norm_scales",
                label: `Standardized IQ/Index score contradicts z-score (${rowLabel})`,
                severity: Math.abs(repMag - expMag) > 6 ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `z = ${z.raw}, IQ = ${iq.raw}`,
                computed: `IQ = 100 + 15z = ${expIq.toFixed(1)}`,
                explanation: `Under the standard deviation-IQ scale (M = 100, SD = 15), z = ${z.raw} maps to ${expIq.toFixed(1)}, contradicting printed ${iq.raw}.`,
                assumption:
                  "Applies to standard M = 100, SD = 15 deviation IQ/index scales derived from the same z-score.",
              });
            }
          }
        }
      }

      if (checkTIq && !checkZT && !checkZIq) {
        const t = parseLeadingNum(cells[tCol] ?? "");
        const iq = parseLeadingNum(cells[iqCol] ?? "");
        if (t && iq && t.val >= 5 && t.val <= 115 && iq.val >= 40 && iq.val <= 170) {
          const zFromT = Math.abs(t.val - 50) / 10;
          const zFromIq = Math.abs(iq.val - 100) / 15;
          const tol = t.halfUlp / 10 + iq.halfUlp / 15 + 0.2;
          if (Math.abs(zFromT - zFromIq) > tol) {
            const key = `norm-tiq:${i}:${rowLabel}:${t.raw}:${iq.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const expIq = 100 + 1.5 * (t.val - 50);
              findings.push({
                id: `psych-norm-tiq-${findings.length + 1}`,
                detector: "psych_norm_scales",
                label: `Standardized IQ/Index score contradicts T-score (${rowLabel})`,
                severity: Math.abs(zFromT - zFromIq) > 0.5 ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `T-score = ${t.raw}, IQ = ${iq.raw}`,
                computed: `|z(T)| = ${zFromT.toFixed(2)}, |z(IQ)| = ${zFromIq.toFixed(2)} (IQ = 100 + 1.5(T − 50) = ${expIq.toFixed(1)})`,
                explanation: `A linear psychometric T-score of ${t.raw} (|z| = ${zFromT.toFixed(2)}) maps to an IQ/index deviation of ${(15 * zFromT).toFixed(1)} points from 100, contradicting printed IQ = ${iq.raw} (|z| = ${zFromIq.toFixed(2)}).`,
                assumption:
                  "Applies when T-score (M = 50, SD = 10) and IQ/index (M = 100, SD = 15) summarize the same construct on the same norm group.",
              });
            }
          }
        }
      }
    }
  }

  const checkProseZt = (zRaw: string, tRaw: string, idx: number, matchLen: number): void => {
    const wider = norm.slice(Math.max(0, idx - 60), Math.min(norm.length, idx + matchLen + 60));
    if (/bone|bmd|dxa|dexa|osteop|spine|hip|normaliz|area\s*transform/i.test(wider)) return;
    const z = parseNum(zRaw);
    const t = parseNum(tRaw);
    if (!z || !t || Math.abs(z.val) > 5 || t.val < 5 || t.val > 115) return;
    const expMag = 10 * Math.abs(z.val);
    const repMag = Math.abs(t.val - 50);
    const tol = 10 * z.halfUlp + t.halfUlp + 1.5;
    if (Math.abs(repMag - expMag) > tol) {
      const key = `prose-norm-zt:${z.raw}:${t.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        const expPos = computeTScoreFromZ(z.val);
        findings.push({
          id: `psych-norm-zt-${findings.length + 1}`,
          detector: "psych_norm_scales",
          label: "Prose T-score contradicts co-reported z-score",
          severity: Math.abs(repMag - expMag) > 5 ? "CRITICAL" : "HIGH",
          excerpt: snippetAt(norm, idx, matchLen),
          reported: `z-score = ${z.raw}, T-score = ${t.raw}`,
          computed: `T = 50 + 10z = ${expPos.toFixed(1)}`,
          explanation: `On the psychometric T-score scale (M = 50, SD = 10), z = ${z.raw} corresponds to |T − 50| = ${expMag.toFixed(1)}, contradicting printed T-score = ${t.raw}.`,
          assumption:
            "Applies to linear psychometric T-scores (M = 50, SD = 10) paired with z-scores from the same measure.",
        });
      }
    }
  };

  const proseZtRe =
    /\bz[\s-]*score\s*(?:=|was|of|:)\s*([−–—-]?\d+(?:\.\d+)?)\b(?:[^.;\n]|\.(?=\d)){0,55}?\bt[\s-]*score\s*(?:=|was|of|:)\s*(\d+(?:\.\d+)?)/gi;
  for (const m of norm.matchAll(proseZtRe)) {
    checkProseZt(m[1] ?? "", m[2] ?? "", m.index ?? 0, m[0].length);
  }

  const proseTzRe =
    /\bt[\s-]*score\s*(?:=|was|of|:)\s*(\d+(?:\.\d+)?)\b(?:[^.;\n]|\.(?=\d)){0,55}?\bz[\s-]*score\s*(?:=|was|of|:)\s*([−–—-]?\d+(?:\.\d+)?)/gi;
  for (const m of norm.matchAll(proseTzRe)) {
    checkProseZt(m[2] ?? "", m[1] ?? "", m.index ?? 0, m[0].length);
  }

  return findings;
}

export function scanPsychometricsWave4(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanGTheory(text),
    ...scanIrtBounds(text),
    ...scanCttItemAnalysis(text),
    ...scanNormScales(text),
  ];
}
