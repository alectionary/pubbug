import type { AdvancedFinding } from "./advanced";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

function parseNum(raw: string): NumVal | null {
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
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
  const trimmed = raw.trim().replace(/[−–—]/g, "-");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*\(/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + len + 90);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function normalizeUnitProb(
  n: NumVal,
  headerIsPercent: boolean,
): { val: number; halfUlp: number; raw: string } | null {
  if (n.isPercent || headerIsPercent || (n.val > 1.005 && n.val <= 100.5)) {
    if (n.val < 0 || n.val > 100.5) return null;
    return { val: n.val / 100, halfUlp: n.halfUlp / 100, raw: `${n.raw}%` };
  }
  if (n.val < 0 || n.val > 1.005) return null;
  return { val: n.val, halfUlp: n.halfUlp, raw: n.raw };
}

export function computeYoudenJ(sensitivity: number, specificity: number): number {
  if (
    !Number.isFinite(sensitivity) ||
    !Number.isFinite(specificity) ||
    sensitivity < 0 ||
    sensitivity > 1 ||
    specificity < 0 ||
    specificity > 1
  ) {
    return Number.NaN;
  }
  return sensitivity + specificity - 1;
}

export function computeAdjustedR2(r2: number, n: number, k: number): number {
  if (
    !Number.isFinite(r2) ||
    !Number.isInteger(n) ||
    !Number.isInteger(k) ||
    k < 1 ||
    n <= k + 1
  ) {
    return Number.NaN;
  }
  return 1 - ((1 - r2) * (n - 1)) / (n - k - 1);
}

export function computeDeltaF(
  deltaR2: number,
  r2Full: number,
  deltaK: number,
  kFull: number,
  n: number,
): number {
  const denomDf = n - kFull - 1;
  if (
    !Number.isFinite(deltaR2) ||
    !Number.isFinite(r2Full) ||
    deltaK < 1 ||
    denomDf < 1 ||
    r2Full >= 1
  ) {
    return Number.NaN;
  }
  return (deltaR2 / deltaK) / ((1 - r2Full) / denomDf);
}

export function computeRaschReliability(separationG: number): number {
  if (!Number.isFinite(separationG) || separationG < 0) return Number.NaN;
  const g2 = separationG * separationG;
  return g2 / (1 + g2);
}

export function computeRaschStrata(separationG: number): number {
  if (!Number.isFinite(separationG) || separationG < 0) return Number.NaN;
  return (4 * separationG + 1) / 3;
}

export function computeKr21(k: number, mean: number, sd: number): number {
  if (
    !Number.isInteger(k) ||
    k < 2 ||
    !Number.isFinite(mean) ||
    !Number.isFinite(sd) ||
    sd <= 0 ||
    mean < 0 ||
    mean > k
  ) {
    return Number.NaN;
  }
  return (k / (k - 1)) * (1 - (mean * (k - mean)) / (k * sd * sd));
}

export function scanYoudenCutScore(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = text.replace(/[\u00a0\u2009\u202f]/g, " ");
  if (!/youden/i.test(norm)) return findings;

  const lines = norm.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    const sensCol = hdr.findIndex((h) =>
      /^(?:sens(?:itivity)?)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const specCol = hdr.findIndex((h) =>
      /^(?:spec(?:ificity)?)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const youdenCol = hdr.findIndex(
      (h) =>
        /^(?:youden(?:'s|’s)?\s*(?:j|index|statistic|value)|j\s*(?:index|statistic))(?:\s*\([^)]*\))?$/i.test(
          h,
        ) && !/cut[- ]?off|threshold|point|score/i.test(h),
    );
    if (sensCol === -1 || specCol === -1 || youdenCol === -1) continue;

    const sensHdrPct = /%/.test(hdr[sensCol] ?? "");
    const specHdrPct = /%/.test(hdr[specCol] ?? "");
    const jHdrPct = /%/.test(hdr[youdenCol] ?? "");

    for (let r = i + 1; r < Math.min(lines.length, i + 45); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = stripTrailingEmpty(rowLine.split("\t").map((c) => c.trim()));
      if (cells.length !== hdr.length) continue;

      const sRaw = parseLeadingNum(cells[sensCol] ?? "");
      const spRaw = parseLeadingNum(cells[specCol] ?? "");
      const jRaw = parseLeadingNum(cells[youdenCol] ?? "");
      if (!sRaw || !spRaw || !jRaw) continue;

      const sens = normalizeUnitProb(sRaw, sensHdrPct);
      const spec = normalizeUnitProb(spRaw, specHdrPct);
      if (!sens || !spec) continue;

      const jScale =
        jRaw.isPercent || jHdrPct || (Math.abs(jRaw.val) > 1.005 && Math.abs(jRaw.val) <= 100.5)
          ? 100
          : 1;
      const jVal = jRaw.val / jScale;
      const jHalf = jRaw.halfUlp / jScale;
      if (jVal < -1.05 || jVal > 1.05) continue;

      const expJ = computeYoudenJ(sens.val, spec.val);
      if (!Number.isFinite(expJ)) continue;
      const tol = sens.halfUlp + spec.halfUlp + jHalf + 0.015;
      const diff = Math.abs(jVal - expJ);

      if (diff > tol) {
        const rowLabel = cells[0] || `Row ${r - i}`;
        const key = `tbl-youden:${sens.raw}:${spec.raw}:${jRaw.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-youden-${findings.length + 1}`,
            detector: "psych_youden_cutscore",
            label: "Reported Youden's J contradicts Sensitivity + Specificity − 1",
            severity: diff >= 0.05 ? "CRITICAL" : "HIGH",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `${rowLabel}: Sens = ${sens.raw}, Spec = ${spec.raw}, Youden J = ${jRaw.raw}`,
            computed: `J = Sens + Spec − 1 = ${expJ.toFixed(3)}`,
            explanation: `Youden's J index is algebraically defined as Sensitivity (${sens.val.toFixed(3)}) + Specificity (${spec.val.toFixed(3)}) − 1 = ${expJ.toFixed(3)}, differing from reported ${jVal.toFixed(3)} by ${diff.toFixed(3)}.`,
            assumption:
              "Applies to standard Youden's J = Sens + Spec − 1 computed at the same cut-off point (not the cut-off score itself).",
          });
        }
      }
    }
  }

  const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
  for (const sent of sentences) {
    if (!/youden/i.test(sent)) continue;
    const jM = sent.match(
      /\byouden(?:'s|’s)?\s*(?:j|index)(?:\s*(?:statistic|value|of))?\s*(?:=|was|of|:)\s*(-?\d?\.\d+|\d{1,2}(?:\.\d+)?\s*%)/i,
    );
    const sM = sent.match(
      /\bsensitivity\s*(?:of|was|=|:)\s*(\d{1,3}(?:\.\d+)?\s*%|\d?\.\d+)/i,
    );
    const spM = sent.match(
      /\bspecificity\s*(?:of|was|=|:)\s*(\d{1,3}(?:\.\d+)?\s*%|\d?\.\d+)/i,
    );
    if (!jM?.[1] || !sM?.[1] || !spM?.[1]) continue;

    if ([...sent.matchAll(/\bsensitivity\b/gi)].length > 1) continue;
    if ([...sent.matchAll(/\bspecificity\b/gi)].length > 1) continue;

    const sRaw = parseNum(sM[1]);
    const spRaw = parseNum(spM[1]);
    const jRaw = parseNum(jM[1]);
    if (!sRaw || !spRaw || !jRaw) continue;

    const sens = normalizeUnitProb(sRaw, false);
    const spec = normalizeUnitProb(spRaw, false);
    if (!sens || !spec) continue;
    const jScale = jRaw.isPercent || Math.abs(jRaw.val) > 1.005 ? 100 : 1;
    const jVal = jRaw.val / jScale;
    const jHalf = jRaw.halfUlp / jScale;
    if (jVal < -1.05 || jVal > 1.05) continue;

    const expJ = computeYoudenJ(sens.val, spec.val);
    const tol = sens.halfUlp + spec.halfUlp + jHalf + 0.015;
    const diff = Math.abs(jVal - expJ);
    if (diff > tol) {
      const key = `prose-youden:${sens.raw}:${spec.raw}:${jRaw.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-youden-${findings.length + 1}`,
          detector: "psych_youden_cutscore",
          label: "Prose Youden's J contradicts Sensitivity + Specificity − 1",
          severity: diff >= 0.05 ? "CRITICAL" : "HIGH",
          excerpt: sent.trim().slice(0, 200),
          reported: `Sens = ${sens.raw}, Spec = ${spec.raw}, Youden J = ${jRaw.raw}`,
          computed: `J = Sens + Spec − 1 = ${expJ.toFixed(3)}`,
          explanation: `From Sensitivity = ${sens.raw} and Specificity = ${spec.raw}, Youden's J = Sens + Spec − 1 = ${expJ.toFixed(3)}, differing from reported ${jRaw.raw} by ${diff.toFixed(3)}.`,
          assumption:
            "Applies when Sensitivity, Specificity, and Youden's J describe the same cut-off point.",
        });
      }
    }
  }

  return findings;
}

type HRegCol = "r2" | "adj_r2" | "delta_r2";

function classifyHRegHeader(raw: string): HRegCol | null {
  const h = raw
    .replace(/\\documentclass[\s\S]*?\\end\{document\}/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/[*†‡]+$/g, "")
    .trim();
  if (!h) return null;
  if (/^(?:adj(?:usted)?\.?\s*r\s*[2²]|r\s*[2²]\s*(?:adj(?:usted)?)|r\s*adj\s*[2²])$/i.test(h)) {
    return "adj_r2";
  }
  if (/^(?:[Δ∆△δ]|delta\s*)\s*r\s*[2²]$|^r\s*[2²]\s*(?:change|diff(?:erence)?)$/i.test(h)) {
    return "delta_r2";
  }
  if (
    /^r\s*[2²](?:\s*\([^)]*\))?$/i.test(h) &&
    !/\b(?:pred(?:icted)?|cv|cross[- ]?val|valid(?:ation)?|test|holdout|within|between|marginal|conditional|pseudo|adj(?:usted)?|change|delta|partial|nagelkerke|mcfadden|cox|snell|press|shrunken|tjur|efron)\b/i.test(
      h,
    )
  ) {
    return "r2";
  }
  return null;
}

export function scanHierarchicalRegression(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = text.replace(/[\u00a0\u2009\u202f]/g, " ");
  if (!/(?:r\s*[2²]|adjusted\s+r|adj\.?\s*r)/i.test(norm)) return findings;

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));

    const r2Cols: number[] = [];
    const adjCols: number[] = [];
    const dR2Cols: number[] = [];
    for (let c = 0; c < hdr.length; c++) {
      const k = classifyHRegHeader(hdr[c] ?? "");
      if (k === "r2") r2Cols.push(c);
      else if (k === "adj_r2") adjCols.push(c);
      else if (k === "delta_r2") dR2Cols.push(c);
    }
    if (r2Cols.length !== 1 || (adjCols.length > 1) || (dR2Cols.length > 1)) {
      continue;
    }
    const r2Col = r2Cols[0] ?? -1;
    const adjCol = adjCols[0] ?? -1;
    const dR2Col = dR2Cols[0] ?? -1;
    if (adjCol === -1 && dR2Col === -1) continue;

    let prevR2: NumVal | null = null;
    let prevStepLabel = "";

    for (let r = i + 1; r < Math.min(lines.length, i + 45); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = stripTrailingEmpty(rowLine.split("\t").map((c) => c.trim()));
      const firstCellTrim = cells[0] ?? "";
      const isCoefSubPanel =
        /^(?:panel\s+[b-z]\b|coefficients?\s+of\b|final\s+model\s+coefficients?|independent\s+variables?|unstandardized\s+coefficients?|total\s+effect|indirect\s+effect|direct\s+effect)/i.test(
          firstCellTrim,
        ) ||
        (cells.every((c) => parseNum(c) === null) &&
          cells.filter((c) =>
            /^(?:variables?|predictors?|independent\s+variables?|b|boot\s*b|se|s\.?e\.?|boot\s*se|β|ꞵ|beta|t|t\s*\(\s*p\s*\)|t[- ]?val(?:ue)?|p|p[- ]?val(?:ue)?|sig\.?|tolerance|vif|95%\s*(?:boot\s*)?ci|ll|ul|llci|ulci|unstandardized\s+coefficients?|standardized\s+coefficients?)$/i.test(
              c,
            ),
          ).length >= 3);
      if (isCoefSubPanel) {
        break;
      }
      if (
        cells.filter((c) => classifyHRegHeader(c) !== null).length >= 2 ||
        (/^(?:model|step|block|variable)\b/i.test(firstCellTrim) &&
          cells.every((c) => parseNum(c) === null))
      ) {
        continue;
      }
      if (cells.length !== hdr.length) continue;

      const r2Raw = parseNum(cells[r2Col] ?? "");
      const adjRaw = adjCol >= 0 ? parseNum(cells[adjCol] ?? "") : null;
      const dR2Raw = dR2Col >= 0 ? parseNum(cells[dR2Col] ?? "") : null;
      if (!r2Raw) continue;

      const r2Scale = r2Raw.isPercent ? 100 : 1;
      const r2Val = r2Raw.val / r2Scale;
      const r2Half = r2Raw.halfUlp / r2Scale;
      const rowLabel = cells[0] || `Row ${r - i}`;

      if (r2Val > 1.005 || r2Val < -0.005) {
        const key = `hreg-r2-bound:${r2Raw.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-hreg-r2-${findings.length + 1}`,
            detector: "psych_hierarchical_regression",
            label: "Regression R² outside theoretical [0, 1] range",
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `${rowLabel}: R² = ${r2Raw.raw}`,
            computed: "0 ≤ R² ≤ 1",
            explanation: `The coefficient of determination R² is bounded in [0, 1]; reported R² = ${r2Raw.raw}.`,
            assumption: "Applies to proportion-scaled R² values (not percentage-scaled R²%).",
          });
        }
        continue;
      }

      if (adjRaw) {
        const adjScale = adjRaw.isPercent ? 100 : r2Scale;
        const adjVal = adjRaw.val / adjScale;
        const adjHalf = adjRaw.halfUlp / adjScale;
        if (
          adjVal <= 1.05 &&
          adjVal - r2Val > r2Half + adjHalf + 0.003
        ) {
          const key = `hreg-adj-gt-r2:${r2Raw.raw}:${adjRaw.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-hreg-adj-${findings.length + 1}`,
              detector: "psych_hierarchical_regression",
              label: "Impossible regression fit: Adjusted R² exceeds R²",
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${rowLabel}: R² = ${r2Raw.raw}, Adjusted R² = ${adjRaw.raw}`,
              computed: "Adjusted R² = 1 − (1 − R²)·(N − 1)/(N − k − 1) ≤ R² always",
              explanation: `For any linear regression with k ≥ 1 predictor and R² < 1, Adjusted R² must be strictly less than or equal to R². Reported Adjusted R² (${adjRaw.raw}) > R² (${r2Raw.raw}).`,
              assumption:
                "Applies to standard OLS Adjusted R² and R² from the same model row.",
            });
          }
        }
      }

      const isStepRow = /^(?:step|model|block|stage)\s*[1-9]\b/i.test(rowLabel);
      if (isStepRow) {
        const isStep1 = /^(?:step|model|block|stage)\s*1\b/i.test(rowLabel);
        if (isStep1) {
          prevR2 = r2Raw;
          prevStepLabel = rowLabel;
          if (dR2Raw) {
            const dVal = dR2Raw.val / (dR2Raw.isPercent ? 100 : r2Scale);
            const dHalf = dR2Raw.halfUlp / (dR2Raw.isPercent ? 100 : r2Scale);
            if (Math.abs(dVal - r2Val) > r2Half + dHalf + 0.015) {
              const key = `hreg-step1-dr2:${r2Raw.raw}:${dR2Raw.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-hreg-dr2-${findings.length + 1}`,
                  detector: "psych_hierarchical_regression",
                  label: `Step 1 ΔR² contradicts R² (${rowLabel})`,
                  severity: "HIGH",
                  excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `${rowLabel}: R² = ${r2Raw.raw}, ΔR² = ${dR2Raw.raw}`,
                  computed: `Step 1 ΔR² = R² = ${r2Val.toFixed(3)}`,
                  explanation: `For the initial regression block (${rowLabel}), ΔR² relative to the intercept-only model equals R² (${r2Raw.raw}), contradicting printed ΔR² = ${dR2Raw.raw}.`,
                  assumption: "Applies when Step 1 is the first predictor block entered from R² = 0.",
                });
              }
            }
          }
        } else if (prevR2) {
          const prevVal = prevR2.val / (prevR2.isPercent ? 100 : 1);
          const prevHalf = prevR2.halfUlp / (prevR2.isPercent ? 100 : 1);
          if (r2Val < prevVal - r2Half - prevHalf - 0.01) {
            const key = `hreg-r2-drop:${prevStepLabel}:${prevR2.raw}:${rowLabel}:${r2Raw.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-hreg-mono-${findings.length + 1}`,
                detector: "psych_hierarchical_regression",
                label: `Hierarchical regression R² decreases across steps (${prevStepLabel} → ${rowLabel})`,
                severity: "CRITICAL",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${prevStepLabel}: R² = ${prevR2.raw}; ${rowLabel}: R² = ${r2Raw.raw}`,
                computed: "R²(nested step) ≥ R²(prior step) always in OLS",
                explanation: `Adding predictors on the same sample cannot reduce OLS R²; R² fell from ${prevR2.raw} (${prevStepLabel}) to ${r2Raw.raw} (${rowLabel}).`,
                assumption:
                  "Applies to nested hierarchical OLS regression steps on an identical sample (not different outcomes or listwise-dropped subsamples).",
              });
            }
          } else if (dR2Raw) {
            const dVal = dR2Raw.val / (dR2Raw.isPercent ? 100 : r2Scale);
            const dHalf = dR2Raw.halfUlp / (dR2Raw.isPercent ? 100 : r2Scale);
            const expDelta = r2Val - prevVal;
            if (Math.abs(dVal - expDelta) > r2Half + prevHalf + dHalf + 0.015) {
              const key = `hreg-dr2-diff:${prevR2.raw}:${r2Raw.raw}:${dR2Raw.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-hreg-dr2-${findings.length + 1}`,
                  detector: "psych_hierarchical_regression",
                  label: `Hierarchical regression ΔR² contradicts R² subtraction (${rowLabel})`,
                  severity: "HIGH",
                  excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `${rowLabel}: R² = ${r2Raw.raw} (prior ${prevR2.raw}), ΔR² = ${dR2Raw.raw}`,
                  computed: `R² − R²_prev = ${expDelta.toFixed(3)}`,
                  explanation: `Subtracting ${prevStepLabel} R² (${prevR2.raw}) from ${rowLabel} R² (${r2Raw.raw}) yields ΔR² = ${expDelta.toFixed(3)}, contradicting printed ΔR² = ${dR2Raw.raw}.`,
                  assumption:
                    "Applies to sequential nested hierarchical regression steps on the same sample.",
                });
              }
            }
          }
          prevR2 = r2Raw;
          prevStepLabel = rowLabel;
        }
      }
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const l1 = lines[i] ?? "";
    if (!l1.includes("\t")) continue;
    const c1 = stripTrailingEmpty(l1.split("\t").map((c) => c.trim()));
    if (!/^r\s*[2²]$/i.test(c1[0] ?? "") || c1.length < 2) continue;

    let adjCells: string[] | null = null;
    let dCells: string[] | null = null;
    for (let k = 1; k <= 3 && i + k < lines.length; k++) {
      const lk = lines[i + k] ?? "";
      if (!lk.includes("\t")) break;
      const ck = stripTrailingEmpty(lk.split("\t").map((c) => c.trim()));
      const lbl = ck[0] ?? "";
      if (!adjCells && /^(?:adj(?:usted)?\.?\s*r\s*[2²]|r\s*[2²]\s*adj(?:usted)?)$/i.test(lbl)) {
        adjCells = ck;
      } else if (!dCells && /^(?:[Δ∆△δ]|delta\s*)\s*r\s*[2²]$|^r\s*[2²]\s*change$/i.test(lbl)) {
        dCells = ck;
      }
    }

    if (adjCells) {
      const lim = Math.min(c1.length, adjCells.length);
      for (let col = 1; col < lim; col++) {
        const r2 = parseNum(c1[col] ?? "");
        const adj = parseNum(adjCells[col] ?? "");
        if (!r2 || !adj || r2.val < 0 || r2.val > 1 || adj.val > 1.05) continue;
        if (adj.val - r2.val > r2.halfUlp + adj.halfUlp + 0.003) {
          const key = `row-adj-gt-r2:${r2.raw}:${adj.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-hreg-adj-${findings.length + 1}`,
              detector: "psych_hierarchical_regression",
              label: "Impossible regression fit: Adjusted R² exceeds R²",
              severity: "CRITICAL",
              excerpt: `${l1.replace(/\s+/g, " ").trim().slice(0, 85)} | ${adjCells.join(" ").slice(0, 85)}`,
              reported: `Col ${col}: R² = ${r2.raw}, Adjusted R² = ${adj.raw}`,
              computed: "Adjusted R² ≤ R² always",
              explanation: `Adjusted R² (${adj.raw}) cannot exceed unadjusted R² (${r2.raw}) in OLS regression.`,
              assumption: "Applies when the R² and Adjusted R² rows summarize the same column models.",
            });
          }
        }
      }
    }

    if (dCells && c1.length >= 2) {
      let stepHeaders: string[] | null = null;
      for (let h = i - 1; h >= Math.max(0, i - 35); h--) {
        const hl = lines[h] ?? "";
        if (!hl.includes("\t")) continue;
        const hc = stripTrailingEmpty(hl.split("\t").map((c) => c.trim()));
        if (hc.some((cell) => /\b(?:step|model|block)\s*1\b/i.test(cell))) {
          stepHeaders = hc;
          break;
        }
      }
      const headerOffset =
        stepHeaders && stepHeaders.length === c1.length - 1 ? -1 : 0;

      const lim = Math.min(c1.length, dCells.length);
      let prevR2: NumVal | null = null;
      let blockR2s: NumVal[] = [];
      for (let col = 1; col < lim; col++) {
        const hdrCell = stepHeaders?.[col + headerOffset] ?? "";
        if (hdrCell && /\b(?:step|model|block)\s*1\b/i.test(hdrCell)) {
          prevR2 = null;
          blockR2s = [];
        }
        const curR2 = parseNum(c1[col] ?? "");
        const dR2 = parseNum(dCells[col] ?? "");
        if (!curR2 || curR2.val < 0 || curR2.val > 1) {
          prevR2 = null;
          blockR2s = [];
          continue;
        }
        if (dR2 && dR2.val > curR2.val + curR2.halfUlp + dR2.halfUlp + 0.005 && dR2.val <= 1.05) {
          const key = `row-dr2-gt-r2:${curR2.raw}:${dR2.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-hreg-dr2-${findings.length + 1}`,
              detector: "psych_hierarchical_regression",
              label: "Impossible hierarchical regression: ΔR² exceeds cumulative R²",
              severity: "CRITICAL",
              excerpt: `${l1.replace(/\s+/g, " ").trim().slice(0, 85)} | ${dCells.join(" ").slice(0, 85)}`,
              reported: `Col ${col}: R² = ${curR2.raw}, ΔR² = ${dR2.raw}`,
              computed: `ΔR² ≤ R² (${curR2.raw}) always`,
              explanation: `Incremental variance explained ΔR² (${dR2.raw}) cannot exceed cumulative model R² (${curR2.raw}) for non-negative R².`,
              assumption: "Applies when the R² and ΔR² rows summarize the same column models.",
            });
          }
        } else if (prevR2 && dR2 && dR2.val >= -0.05 && dR2.val <= 1) {
          const exp = curR2.val - prevR2.val;
          let isParallelModel = false;
          for (let pr = i - 1; pr >= Math.max(0, i - 25); pr--) {
            const pl = lines[pr] ?? "";
            if (!pl.includes("\t")) break;
            const pc = pl.split("\t").map((c) => c.trim());
            const prevCell = pc[col - 1] ?? "";
            const curCell = pc[col] ?? "";
            if (parseNum(prevCell) !== null && (!curCell || /^[-—–]+$/.test(curCell))) {
              isParallelModel = true;
              break;
            }
          }
          const matchesEarlierModel =
            isParallelModel &&
            blockR2s.some(
              (base) =>
                curR2.val - base.val >= -0.005 &&
                Math.abs(dR2.val - (curR2.val - base.val)) <=
                  curR2.halfUlp + base.halfUlp + dR2.halfUlp + 0.015,
            );
          if (
            !matchesEarlierModel &&
            exp >= -0.005 &&
            Math.abs(dR2.val - exp) > curR2.halfUlp + prevR2.halfUlp + dR2.halfUlp + 0.015
          ) {
            const key = `row-dr2:${prevR2.raw}:${curR2.raw}:${dR2.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-hreg-dr2-${findings.length + 1}`,
                detector: "psych_hierarchical_regression",
                label: "Hierarchical regression ΔR² contradicts R² subtraction",
                severity: "HIGH",
                excerpt: `${l1.replace(/\s+/g, " ").trim().slice(0, 85)} | ${dCells.join(" ").slice(0, 85)}`,
                reported: `Col ${col}: R² = ${curR2.raw} (prior ${prevR2.raw}), ΔR² = ${dR2.raw}`,
                computed: `R² − R²_prev = ${exp.toFixed(3)}`,
                explanation: `Subtracting prior column R² (${prevR2.raw}) from ${curR2.raw} yields ΔR² = ${exp.toFixed(3)}, contradicting printed ΔR² = ${dR2.raw}.`,
                assumption: "Applies when adjacent columns represent sequential nested regression steps on the same sample.",
              });
            }
          }
        }
        prevR2 = curR2;
        blockR2s.push(curR2);
      }
    }
  }

  const nonPlainR2PrefixRe =
    /(?:adjusted|adj\.?|predicted|pred\.?|cross[- ]?validated|cv|out[- ]?of[- ]?sample|validation|test|holdout|within|between|overall|shrunken|press|nagelkerke|cox|snell|mcfadden|tjur|efron|cragg|uhler|mckelvey|zavoina|pseudo|marginal|conditional|semi-?partial|partial|delta|change|[Δ∆△δ])\s*$/i;

  const proseAdjRe =
    /(?<![Δ∆△δ\w])R\s*[2²]\s*(?:=|was|of|:)\s*(\d?\.\d+)\b(?:[^.;\n]|\.(?=\d)){0,45}?\b(?:adjusted|adj\.?)\s*R\s*[2²]\s*(?:=|was|of|:)\s*(\d?\.\d+)/gi;
  for (const m of norm.matchAll(proseAdjRe)) {
    const idx = m.index ?? 0;
    const pre = norm.slice(Math.max(0, idx - 25), idx);
    if (nonPlainR2PrefixRe.test(pre)) continue;
    const r2 = parseNum(m[1] ?? "");
    const adj = parseNum(m[2] ?? "");
    if (!r2 || !adj || r2.val < 0 || r2.val > 1 || adj.val > 1.05) continue;
    if (adj.val - r2.val > r2.halfUlp + adj.halfUlp + 0.003) {
      const key = `prose-adj-gt-r2:${r2.raw}:${adj.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-hreg-adj-${findings.length + 1}`,
          detector: "psych_hierarchical_regression",
          label: "Impossible regression fit: Adjusted R² exceeds R²",
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: `R² = ${r2.raw}, Adjusted R² = ${adj.raw}`,
          computed: "Adjusted R² ≤ R² always",
          explanation: `Adjusted R² (${adj.raw}) cannot exceed unadjusted R² (${r2.raw}) for any linear regression model with k ≥ 1 predictor.`,
          assumption: "Applies when R² and Adjusted R² describe the same regression model.",
        });
      }
    }
  }

  const proseR2FRe =
    /(?<![Δ∆△δ\w])R\s*[2²]\s*(?:=|was|of|:)\s*(\d?\.\d+)\b((?:[^.\n]|\.(?=\d)){0,95}?)\b(?:overall\s+)?F\s*\(\s*(\d{1,3})\s*,\s*(\d{2,6})\s*\)\s*=\s*(\d+(?:\.\d+)?)/gi;
  for (const m of norm.matchAll(proseR2FRe)) {
    const idx = m.index ?? 0;
    const chunk = m[0];
    const between = m[2] ?? "";
    const pre = norm.slice(Math.max(0, idx - 25), idx);
    if (nonPlainR2PrefixRe.test(pre)) continue;
    if (
      /(?:^|[,;(]\s*)(?:model|step|block)\s*\d/i.test(between) ||
      /(?:Δ|∆|△|delta|change)\s*R\s*[2²]/i.test(between) ||
      /(?<!adjusted\s|adj\.?\s)R\s*[2²]\s*(?:=|was|of|:)/i.test(between) ||
      /\)\s*[;,]/.test(between) ||
      /;\s*[^;]{0,60}:\s*$/.test(between)
    ) {
      continue;
    }
    const wider = norm.slice(Math.max(0, idx - 100), Math.min(norm.length, idx + chunk.length + 180));
    const tableBand = norm.slice(Math.max(0, idx - 1400), Math.min(norm.length, idx + chunk.length + 250));
    if (
      /(?:f[- ]?change|[Δ∆△δ]\s*f|weighted|\bwls\b|\bgls\b|robust|hc[0-4]|\bhac\b|newey[- ]?west|prais[- ]?winsten|interrupted\s+time\s+series|\bits\s+model\b|2sls|two[- ]?stage|1\s*st\s*stage|first[- ]?stage|wald|bootstrap|mixed[- ]effect|multilevel|\blmm\b|marginal|conditional|pseudo|nagelkerke|logistic|fixed[- ]effect|panel|manova|ancova|anova)/i.test(
        wider,
      ) ||
      /\b(?:se\s*\(\s*hac\s*\)|newey[- ]?west|prais[- ]?winsten|interrupted\s+time\s+series|hc[0-4]\s+(?:standard|se|robust))\b/i.test(
        tableBand,
      )
    ) {
      continue;
    }
    const r2 = parseNum(m[1] ?? "");
    const df1 = Number(m[3]);
    const df2 = Number(m[4]);
    const fRep = parseNum(m[5] ?? "");
    if (!r2 || !fRep || !Number.isInteger(df1) || !Number.isInteger(df2)) continue;
    if (
      df1 === 1 &&
      /\b(?:interaction\s+(?:effect|term)|moderation|incremental)\b/i.test(
        norm.slice(Math.max(0, idx - 45), idx),
      )
    ) {
      continue;
    }
    if (r2.val <= 0.01 || r2.val >= 0.995 || df1 < 1 || df2 < 10 || fRep.val <= 0) {
      continue;
    }
    const r2Lo = Math.max(0.001, r2.val - r2.halfUlp);
    const r2Hi = Math.min(0.999, r2.val + r2.halfUlp);
    const fLo = (r2Lo / df1) / ((1 - r2Lo) / df2);
    const fHi = (r2Hi / df1) / ((1 - r2Hi) / df2);
    const fMid = (r2.val / df1) / ((1 - r2.val) / df2);
    if (
      fRep.val + fRep.halfUlp < fLo * 0.85 - 0.25 ||
      fRep.val - fRep.halfUlp > fHi * 1.15 + 0.25
    ) {
      const key = `prose-r2-f:${r2.raw}:${df1}:${df2}:${fRep.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-hreg-f-${findings.length + 1}`,
          detector: "psych_hierarchical_regression",
          label: "Overall regression F(df₁, df₂) contradicts reported R²",
          severity: Math.abs(fRep.val - fMid) / Math.max(1, fMid) > 0.35 ? "CRITICAL" : "HIGH",
          excerpt: snippetAt(norm, idx, chunk.length),
          reported: `R² = ${r2.raw}, F(${df1}, ${df2}) = ${fRep.raw}`,
          computed: `F = (R²/df₁)/((1 − R²)/df₂) = ${fMid.toFixed(2)} (range [${fLo.toFixed(2)}, ${fHi.toFixed(2)}])`,
          explanation: `In OLS regression, F(${df1}, ${df2}) = (${r2.raw}/${df1}) / ((1 − ${r2.raw})/${df2}) = ${fMid.toFixed(2)}, contradicting printed F = ${fRep.raw}.`,
          assumption:
            "Applies to unweighted OLS overall model F-test matching the co-reported R² (not F-change or heteroskedasticity-robust Wald F).",
        });
      }
    }
  }

  return findings;
}

export function scanRaschSeparation(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = text.replace(/[\u00a0\u2009\u202f]/g, " ");
  if (!/\brasch\b|\bwinsteps\b|\bfacets\b/i.test(norm)) return findings;
  if (!/separation/i.test(norm) || !/reliability/i.test(norm)) return findings;

  const checkPair = (
    kind: "Person" | "Item",
    g: NumVal,
    r: NumVal,
    excerpt: string,
  ) => {
    if (g.val < 0 || g.val > 50 || r.val < 0 || r.val > 1.05) return;
    const gLo = Math.max(0, g.val - g.halfUlp);
    const gHi = g.val + g.halfUlp;
    const rExpLo = computeRaschReliability(gLo);
    const rExpHi = computeRaschReliability(gHi);
    const rExp = computeRaschReliability(g.val);
    const tol = r.halfUlp + 0.02;
    if (r.val < rExpLo - tol || r.val > rExpHi + tol) {
      const key = `rasch:${kind}:${g.raw}:${r.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-rasch-${findings.length + 1}`,
          detector: "psych_rasch_separation",
          label: `Rasch ${kind.toLowerCase()} reliability contradicts separation index G²/(1 + G²)`,
          severity: Math.abs(r.val - rExp) >= 0.06 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.replace(/\s+/g, " ").trim().slice(0, 190),
          reported: `${kind} Separation G = ${g.raw}, ${kind} Reliability R = ${r.raw}`,
          computed: `R = G² / (1 + G²) = ${rExp.toFixed(3)} (interval [${rExpLo.toFixed(3)}, ${rExpHi.toFixed(3)}])`,
          explanation: `In Rasch measurement (Winsteps/FACETS), ${kind.toLowerCase()} reliability is algebraically determined by separation index G via R = G²/(1 + G²) = ${rExp.toFixed(3)}, contradicting reported R = ${r.raw}.`,
          assumption:
            "Applies when both values are Rasch Real (or both Model) separation index G and reliability R (not strata H = (4G + 1)/3).",
        });
      }
    }
  };

  const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
  for (const sent of sentences) {
    if (!/separation/i.test(sent) || !/reliability/i.test(sent)) continue;
    if (/\b(?:ranged?\s+from|ranging\s+from|between\s+\d|threshold|criterion|acceptable|recommended|≥|>=|>)\b/i.test(sent)) {
      continue;
    }
    if (/\breal\b/i.test(sent) && /\bmodel\b/i.test(sent)) continue;

    for (const kind of ["Person", "Item"] as const) {
      const sepRe = new RegExp(
        `\\b${kind}\\s+separation(?:\\s+(?:index|ratio|coefficient|value))?(?:\\s*\\(\\s*G\\s*\\))?\\s*(?:was|of|=|:)\\s*(\\d+(?:\\.\\d+)?)`,
        "i",
      );
      const relRe = new RegExp(
        `\\b${kind}\\s+reliability(?:\\s+(?:index|coefficient|value))?(?:\\s*\\(\\s*R\\s*\\))?\\s*(?:was|of|=|:)\\s*(\\d?\\.\\d+)`,
        "i",
      );
      const sm = sent.match(sepRe);
      const rm = sent.match(relRe);
      if (sm?.[1] && rm?.[1]) {
        const g = parseNum(sm[1]);
        const r = parseNum(rm[1]);
        if (g && r) checkPair(kind, g, r, sent);
      }
    }
  }

  const RASCH_NON_SUBSCALE_ROW_RE =
    /^(?:prop\.?\s*(?:var|explained)|variance|eigenvalue|ss\s+loadings|cumulative|factor\s+\d|component\s+\d|contrast)/i;
  const lines = norm.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    const pSepCol = hdr.findIndex((h) =>
      /^(?:rasch\s+)?person\s+separation(?:\s+(?:index|ratio|statistic))?(?:\s*\([^)]*\))?$/i.test(h),
    );
    const pRelCol = hdr.findIndex((h) =>
      /^(?:rasch\s+)?person\s+reliability(?:\s+(?:index|coefficient))?(?:\s*\([^)]*\))?$/i.test(h),
    );
    const iSepCol = hdr.findIndex((h) =>
      /^(?:rasch\s+)?item\s+separation(?:\s+(?:index|ratio|statistic))?(?:\s*\([^)]*\))?$/i.test(h),
    );
    const iRelCol = hdr.findIndex((h) =>
      /^(?:rasch\s+)?item\s+reliability(?:\s+(?:index|coefficient))?(?:\s*\([^)]*\))?$/i.test(h),
    );
    if ((pSepCol >= 0 && pRelCol >= 0) || (iSepCol >= 0 && iRelCol >= 0)) {
      for (let r = i + 1; r < Math.min(lines.length, i + 30); r++) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.includes("\t")) break;
        const cells = stripTrailingEmpty(rowLine.split("\t").map((c) => c.trim()));
        if (cells.length !== hdr.length) continue;
        if (RASCH_NON_SUBSCALE_ROW_RE.test(cells[0] ?? "")) continue;
        if (pSepCol >= 0 && pRelCol >= 0) {
          const g = parseLeadingNum(cells[pSepCol] ?? "");
          const rel = parseLeadingNum(cells[pRelCol] ?? "");
          if (g && rel) checkPair("Person", g, rel, rowLine);
        }
        if (iSepCol >= 0 && iRelCol >= 0) {
          const g = parseLeadingNum(cells[iSepCol] ?? "");
          const rel = parseLeadingNum(cells[iRelCol] ?? "");
          if (g && rel) checkPair("Item", g, rel, rowLine);
        }
      }
      continue;
    }

    const row0 = hdr[0] ?? "";
    const rowKind: "Person" | "Item" | null = /^(?:rasch\s+)?person\s+(?:reliability|separation)/i.test(row0)
      ? "Person"
      : /^(?:rasch\s+)?item\s+(?:reliability|separation)/i.test(row0)
        ? "Item"
        : null;
    if (!rowKind || hdr.length < 2) continue;
    const isRelRow = /reliability/i.test(row0);
    const nextLine = lines[i + 1] ?? "";
    if (!nextLine.includes("\t")) continue;
    const nextCells = stripTrailingEmpty(nextLine.split("\t").map((c) => c.trim()));
    const next0 = nextCells[0] ?? "";
    const partnerRe = new RegExp(
      `^(?:rasch\\s+)?${rowKind}\\s+${isRelRow ? "separation" : "reliability"}(?:\\s+(?:index|ratio|statistic|coefficient))?(?:\\s*\\([^)]*\\))?$`,
      "i",
    );
    if (!partnerRe.test(next0)) continue;
    const lim = Math.min(hdr.length, nextCells.length);
    for (let col = 1; col < lim; col++) {
      const relCell = isRelRow ? hdr[col] : nextCells[col];
      const sepCell = isRelRow ? nextCells[col] : hdr[col];
      const g = parseLeadingNum(sepCell ?? "");
      const rel = parseLeadingNum(relCell ?? "");
      if (g && rel) checkPair(rowKind, g, rel, `${line} | ${nextLine}`);
    }
  }

  return findings;
}

export function scanInterraterAndKr(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = text.replace(/[\u00a0\u2009\u202f]/g, " ");

  if (/(?:kappa|κ)/i.test(norm) && /agreement/i.test(norm)) {
    const lines = norm.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (!line.includes("\t")) continue;
      const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
      const kCol = hdr.findIndex(
        (h) =>
          /^(?:cohen['’]?s?\s*)?(?:kappa|κ)(?:\s*\([^)]*\))?$/i.test(h) &&
          !/weighted|quad|linear|fleiss|gwet|ac1|modified|k\*/i.test(h),
      );
      const agrCol = hdr.findIndex((h) =>
        /^(?:(?:percent(?:age)?|observed|exact|overall|raw)\s+agreement|agreement\s*\(%\)|p\s*o)$/i.test(
          h,
        ),
      );
      if (kCol === -1 || agrCol === -1) continue;
      const tblCtx = lines.slice(Math.max(0, i - 5), i + 2).join(" ");
      if (/\b(?:weighted\s+(?:kappa|κ)|quadratic|linear\s+weight|gwet|ac1)\b/i.test(tblCtx)) {
        continue;
      }

      const agrHdrPct = /%|percent/i.test(hdr[agrCol] ?? "");
      for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.includes("\t")) break;
        const cells = stripTrailingEmpty(rowLine.split("\t").map((c) => c.trim()));
        if (cells.length !== hdr.length) continue;
        const kRaw = parseLeadingNum(cells[kCol] ?? "");
        const aRaw = parseLeadingNum(cells[agrCol] ?? "");
        if (!kRaw || !aRaw) continue;
        if (kRaw.val < -1 || kRaw.val > 1.05) continue;
        const po = normalizeUnitProb(aRaw, agrHdrPct);
        if (!po) continue;
        if (kRaw.val - po.val > kRaw.halfUlp + po.halfUlp + 0.008) {
          const rowLabel = cells[0] || `Row ${r - i}`;
          const key = `irr-kappa-gt-po:${kRaw.raw}:${po.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-irr-kappa-${findings.length + 1}`,
              detector: "psych_interrater_kr",
              label: "Impossible interrater reliability: unweighted Cohen's κ exceeds observed agreement",
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${rowLabel}: κ = ${kRaw.raw}, Observed agreement = ${po.raw}`,
              computed: `κ = (P_o − P_e)/(1 − P_e) ≤ P_o = ${po.val.toFixed(3)} always`,
              explanation: `Because chance agreement P_e = Σ p_{i·}p_{·i} ≥ 0, unweighted Cohen's κ can never exceed observed proportion agreement P_o (${po.val.toFixed(3)}); reported κ = ${kRaw.raw}.`,
              assumption:
                "Applies to unweighted Cohen's κ paired with exact observed agreement on the same ratings (weighted κ can exceed exact agreement).",
            });
          }
        }
      }
    }

    const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
    for (const sent of sentences) {
      if (!/(?:kappa|κ)/i.test(sent) || !/agreement/i.test(sent)) continue;
      if (/\b(?:weighted|quadratic|linear|fleiss|gwet|ac1|modified)\b/i.test(sent)) {
        continue;
      }
      if ([...sent.matchAll(/\b(?:kappa|κ)\b/gi)].length > 1) continue;
      const kM = sent.match(
        /\b(?:cohen['’]?s?\s*)?(?:kappa|κ)\s*(?:=|was|of|:)\s*(-?\d?\.\d+)/i,
      );
      const aM = sent.match(
        /\b(?:observed|exact|percent(?:age)?|overall)\s+agreement\s*(?:=|was|of|:)\s*(\d{1,3}(?:\.\d+)?\s*%|\d?\.\d+)/i,
      );
      if (kM?.[1] && aM?.[1]) {
        const kRaw = parseNum(kM[1]);
        const aRaw = parseNum(aM[1]);
        if (!kRaw || !aRaw || kRaw.val > 1.05) continue;
        const po = normalizeUnitProb(aRaw, false);
        if (!po) continue;
        if (kRaw.val - po.val > kRaw.halfUlp + po.halfUlp + 0.008) {
          const key = `prose-irr-kappa:${kRaw.raw}:${po.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-irr-kappa-${findings.length + 1}`,
              detector: "psych_interrater_kr",
              label: "Impossible interrater reliability: unweighted Cohen's κ exceeds observed agreement",
              severity: "CRITICAL",
              excerpt: sent.trim().slice(0, 200),
              reported: `κ = ${kRaw.raw}, Observed agreement = ${po.raw}`,
              computed: `κ ≤ P_o = ${po.val.toFixed(3)} always`,
              explanation: `Unweighted Cohen's κ (${kRaw.raw}) cannot exceed observed proportion agreement P_o (${po.val.toFixed(3)}) for any non-negative chance agreement P_e ≥ 0.`,
              assumption: "Applies to unweighted Cohen's κ on the same rating pairs.",
            });
          }
        }
      }
    }
  }

  if (/\bKR-?20\b/i.test(norm) && /\bKR-?21\b/i.test(norm)) {
    const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
    for (const sent of sentences) {
      const m20 = sent.match(/\bKR-?20\s*(?:=|was|of|:)\s*(\d?\.\d+)/i);
      const m21 = sent.match(/\bKR-?21\s*(?:=|was|of|:)\s*(\d?\.\d+)/i);
      if (m20?.[1] && m21?.[1]) {
        const kr20 = parseNum(m20[1]);
        const kr21 = parseNum(m21[1]);
        if (
          kr20 &&
          kr21 &&
          kr20.val <= 1 &&
          kr21.val <= 1.05 &&
          kr21.val - kr20.val > kr20.halfUlp + kr21.halfUlp + 0.005
        ) {
          const key = `kr21-gt-kr20:${kr21.raw}:${kr20.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-kr21-${findings.length + 1}`,
              detector: "psych_interrater_kr",
              label: "Impossible Kuder–Richardson ordering: KR-21 exceeds KR-20",
              severity: "CRITICAL",
              excerpt: sent.trim().slice(0, 200),
              reported: `KR-21 = ${kr21.raw}, KR-20 = ${kr20.raw}`,
              computed: "KR-21 ≤ KR-20 always (by Jensen's inequality on item difficulties)",
              explanation: `Because Σ p_i(1 − p_i) ≤ k·p̄(1 − p̄) for any dichotomous item set, KR-21 is a mathematical lower bound on KR-20; reported KR-21 (${kr21.raw}) > KR-20 (${kr20.raw}).`,
              assumption: "Applies when KR-20 and KR-21 are computed on the same binary test form and sample.",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanPsychometricsWave2(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanYoudenCutScore(text),
    ...scanHierarchicalRegression(text),
    ...scanRaschSeparation(text),
    ...scanInterraterAndKr(text),
  ];
}
