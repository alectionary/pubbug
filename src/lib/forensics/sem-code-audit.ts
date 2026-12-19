/**
 * Static forensics rules for SEM, Factor Analysis, and statistical simulation
 * code in R (lavaan / simsem), SAS (PROC CALIS), Mplus (.inp / .out), and
 * Python (semopy).
 *
 * Mplus `.out` diagnostic warning patterns are adapted from the MIT-licensed
 * `anchorlytics/anchorMplus` package (`R/diag.r`, `R/output.r`).
 */

import type { CodeAuditFinding } from "./code-audit";

const R_EXT_RE = /\.(?:r|rmd)$/i;
const SAS_EXT_RE = /\.sas$/i;
const MPLUS_OUT_EXT_RE = /\.out$/i;
const MPLUS_INP_EXT_RE = /\.inp$/i;
const SEM_MODEL_EXT_RE = /\.(?:r|rmd|py|inp|sas)$/i;
const MPLUS_SENTINEL_CODES = [-9999, -999, -99, 99, 999, 9999];

function isMplusMissingSentinel(v: number): boolean {
  return MPLUS_SENTINEL_CODES.some((s) => Math.abs(v - s) < 0.001);
}

function isLikertScaleBound(v: number): boolean {
  return v >= 0 && v <= 10;
}

function isRFile(name: string, content: string): boolean {
  if (R_EXT_RE.test(name)) return true;
  if (!name.includes(".")) {
    return /\b(?:rnorm|dnorm|pnorm|qnorm|lavaan|cfa|sem|read\.csv)\s*\(/.test(
      content,
    );
  }
  return false;
}

function isSasFile(name: string, content: string): boolean {
  if (SAS_EXT_RE.test(name)) return true;
  if (!name.includes(".")) {
    return /\bproc\s+(?:calis|means|freq|sort)\b/i.test(content);
  }
  return false;
}

function isMplusOutFile(name: string, content: string): boolean {
  if (MPLUS_OUT_EXT_RE.test(name)) return true;
  return (
    /\bMplus\s+VERSION\b/i.test(content) ||
    /\bMODEL\s+ESTIMATION\s+TERMINATED\b/i.test(content) ||
    /\bTHE\s+(?:RESIDUAL|LATENT\s+VARIABLE)\s+COVARIANCE\s+MATRIX\b/i.test(
      content,
    )
  );
}

function extractBalancedCalls(
  code: string,
  fnNames: RegExp,
): Array<{ fnName: string; args: string[] }> {
  const results: Array<{ fnName: string; args: string[] }> = [];
  for (const m of code.matchAll(fnNames)) {
    const fnName = m[1];
    if (!fnName || m.index === undefined) continue;
    const openIdx = code.indexOf("(", m.index + fnName.length);
    if (openIdx === -1) continue;
    let depth = 0;
    let closeIdx = -1;
    for (let k = openIdx; k < code.length; k++) {
      const ch = code[k];
      if (ch === "(") depth++;
      else if (ch === ")") {
        depth--;
        if (depth === 0) {
          closeIdx = k;
          break;
        }
      }
    }
    if (closeIdx === -1) continue;
    const inner = code.slice(openIdx + 1, closeIdx);
    const args: string[] = [];
    let cur = "";
    let argDepth = 0;
    for (let k = 0; k < inner.length; k++) {
      const ch = inner[k] ?? "";
      if (ch === "(" || ch === "[") argDepth++;
      else if (ch === ")" || ch === "]") argDepth = Math.max(0, argDepth - 1);
      if (ch === "," && argDepth === 0) {
        args.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) args.push(cur.trim());
    results.push({ fnName, args });
  }
  return results;
}

function auditRSimulationVarianceAsSd(
  file: { name: string; content: string },
  lines: string[],
): CodeAuditFinding[] {
  const findings: CodeAuditFinding[] = [];
  const fullText = file.content;

  // Detect whether the file loads or defines a table/variable of variances
  const hasVarianceCsv =
    /mean[_-]?(?:and[_-]?)?var(?:iance)?s?\.csv|var(?:iance)?s?\.csv/i.test(
      fullText,
    );
  const varianceVars = new Set<string>();
  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, "");
    const assignMatch = line.match(
      /\b([A-Za-z_][A-Za-z0-9_.]*)\s*(?:<-|=)\s*var\s*\(/,
    );
    if (assignMatch?.[1]) {
      varianceVars.add(assignMatch[1]);
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i] ?? "";
    const code = raw.replace(/#.*$/, "").trim();
    if (!code) continue;

    // Match rnorm(n, mean, sd_expr) or dnorm/pnorm/qnorm (supporting nested calls like mean(expr) or sqrt(x[2]))
    const calls = extractBalancedCalls(code, /\b(rnorm|dnorm|pnorm|qnorm)\s*\(/g);
    for (const { fnName, args } of calls) {
      const sdArg =
        args.find((a) => /^sd\s*=/.test(a))?.replace(/^sd\s*=\s*/, "") ??
        args[2];
      if (!sdArg) continue;

      // Guardrail: properly wrapped in sqrt(...) or explicitly named sd/std/sigma
      if (/\bsqrt\s*\(/i.test(sdArg)) continue;
      if (/\b(?:sd|std|stdev|sigma)\b/i.test(sdArg)) continue;

      const explicitVarName =
        /(?:^|[$._\s[])(?:var|vars|variance|variances|v)(?:$|[$._\s\]])/i.test(
          sdArg,
        ) ||
        [...varianceVars].some((v) =>
          new RegExp(`\\b${v.replace(/\./g, "\\.")}\\b`).test(sdArg),
        );

      // Indexed 2nd column of a mean-and-variance table (e.g. apply(simDist, 1, function(x) rnorm(75, x[1], x[2])))
      const indexedVarCol =
        hasVarianceCsv &&
        /\b\w+\s*\[\s*2\s*\]/.test(sdArg) &&
        !/\bsqrt\s*\(/.test(code);

      if (explicitVarName || indexedVarCol) {
        findings.push({
          id: `r-var-sd-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "r_rnorm_variance_as_sd",
          severity: "HIGH",
          title: `Variance passed as standard deviation to R ${fnName}()`,
          snippet: code.slice(0, 160),
          explanation: `R's ${fnName}(n, mean, sd) expects a standard deviation, not a variance. Passing \`${sdArg}\` without \`sqrt()\` simulates draws with variance σ⁴ instead of σ², shrinking variances < 1 and inflating variances > 1.`,
        });
      }
    }
  }

  return findings;
}

function auditSasFimlBicVarset(
  file: { name: string; content: string },
  lines: string[],
): CodeAuditFinding[] {
  const findings: CodeAuditFinding[] = [];
  const full = file.content;

  // Pattern 1: SAS script subtracting a baseline BIC macro from expanded-model BIC
  // inside an adding-genes / variable-addition workflow
  const hasBaselineMacro =
    /call\s+symput\s*\(\s*['"]BIC['"]/i.test(full) ||
    /Model_Baseline/i.test(full);
  const hasAddingVarCue =
    /\b(?:add(?:ed|ing)?[_ ]?genes?|flag_add|adding_genes|add_new_gene|new_?var)\b/i.test(
      full,
    ) || /adding[_ ]?genes/i.test(file.name);

  if (hasBaselineMacro && hasAddingVarCue) {
    for (let i = 0; i < lines.length; i++) {
      const trimmed = (lines[i] ?? "").trim();
      if (/&BIC\s*-\s*BIC\b|\bBIC\s*-\s*&BIC\b/i.test(trimmed)) {
        findings.push({
          id: `sas-fiml-bic-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "sas_fiml_bic_varset_compare",
          severity: "HIGH",
          title: "SAS baseline BIC subtracted across models with different observed variables",
          snippet: trimmed.slice(0, 160),
          explanation:
            "Comparing SAS PROC CALIS FIML BIC directly between a p-variable baseline (&BIC) and a (p+1)-variable expanded model is invalid because full Gaussian FIML BIC depends on the added variable's marginal differential entropy N·(ln(2π·var(X)) + 1).",
        });
        break;
      }
    }
  }

  // Pattern 2: PROC CALIS template using method=fiml with IndexCode=312 (FIML BIC)
  // in a variable-addition template
  if (
    /\bproc\s+calis\b[^;]*\bmethod\s*=\s*fiml\b/i.test(full) &&
    /\bIndexCode\s*=\s*312\b/i.test(full) &&
    hasAddingVarCue &&
    findings.length === 0
  ) {
    const idx = lines.findIndex((l) => /\bmethod\s*=\s*fiml\b/i.test(l));
    findings.push({
      id: `sas-calis-fiml-${file.name}-${idx + 1}`,
      file: file.name,
      line: idx >= 0 ? idx + 1 : 1,
      rule: "sas_fiml_bic_varset_compare",
      severity: "MEDIUM",
      title: "PROC CALIS method=fiml BIC extracted in variable-addition pipeline",
      snippet: (lines[idx >= 0 ? idx : 0] ?? "").trim().slice(0, 160),
      explanation:
        "PROC CALIS method=fiml outputs full-likelihood BIC (IndexCode=312), which cannot be compared directly across models containing different observed variable sets.",
    });
  }

  return findings;
}

const MPLUS_DIAGNOSTIC_PATTERNS: Array<{
  re: RegExp;
  title: string;
  severity: "CRITICAL" | "HIGH";
  explanation: string;
}> = [
  {
    re: /THE\s+RESIDUAL\s+COVARIANCE\s+MATRIX\s*\(THETA\)\s*IS\s+NOT\s+POSITIVE\s+DEFINITE/i,
    title: "Mplus Heywood case: THETA residual covariance matrix not positive definite",
    severity: "HIGH",
    explanation:
      "Mplus reported a non-positive-definite THETA matrix, indicating a negative residual variance (Heywood case) or linear dependency among indicators; parameter estimates and fit indices may be inadmissible.",
  },
  {
    re: /THE\s+LATENT\s+VARIABLE\s+COVARIANCE\s+MATRIX\s*\(PSI\)\s*IS\s+NOT\s+POSITIVE\s+DEFINITE/i,
    title: "Mplus inadmissible solution: PSI latent covariance matrix not positive definite",
    severity: "HIGH",
    explanation:
      "Mplus reported a non-positive-definite PSI matrix, indicating a negative latent variance, correlation > 1.0 between latent factors, or linear dependency among latent variables.",
  },
  {
    re: /NO\s+CONVERGENCE\.\s*NUMBER\s+OF\s+ITERATIONS\s+EXCEEDED/i,
    title: "Mplus estimation failed to converge",
    severity: "CRITICAL",
    explanation:
      "Mplus terminated without convergence after exceeding the iteration limit; reported estimates and goodness-of-fit indices from this run are unreliable.",
  },
  {
    re: /THE\s+STANDARD\s+ERRORS\s+OF\s+THE\s+MODEL\s+PARAMETER\s+ESTIMATES\s+COULD\s+NOT\s+BE\s+COMPUTED/i,
    title: "Mplus standard errors could not be computed (non-identified model)",
    severity: "CRITICAL",
    explanation:
      "Mplus could not invert the information matrix to compute standard errors, typically indicating empirical under-identification or a singular Hessian.",
  },
  {
    re: /THE\s+BEST\s+LOGLIKELIHOOD\s+VALUE\s+WAS\s+NOT\s+REPLICATED/i,
    title: "Mplus local maxima warning: best loglikelihood not replicated",
    severity: "HIGH",
    explanation:
      "Mplus warned that the best loglikelihood was not replicated across random starts (common in mixture/LCA/LPA/ESEM models); the reported solution may be a local maximum rather than the global MLE.",
  },
  {
    re: /THE\s+MODEL\s+ESTIMATION\s+DID\s+NOT\s+TERMINATE\s+NORMALLY|MODEL\s+IDENTIFICATION\s+PROBLEM|THE\s+INFORMATION\s+MATRIX\s+COULD\s+NOT\s+BE\s+INVERTED/i,
    title: "Mplus estimation failed or model is not identified",
    severity: "CRITICAL",
    explanation:
      "Mplus reported abnormal termination, model identification failure, or a singular information matrix; parameter estimates and fit indices cannot be trusted.",
  },
  {
    re: /CORRELATION\s+GREATER\s+THAN\s+OR\s+EQUAL\s+TO\s+ONE/i,
    title: "Mplus Heywood case: correlation ≥ 1.0 between variables/factors",
    severity: "HIGH",
    explanation:
      "Mplus flagged an inadmissible correlation ≥ 1.0 in the latent or residual covariance matrix.",
  },
];

function auditMplusOutHeywoodAndIc(
  file: { name: string; content: string },
  lines: string[],
): CodeAuditFinding[] {
  const findings: CodeAuditFinding[] = [];

  // 1. Scan Mplus `Residual Variances` blocks for negative estimates (Heywood cases)
  let inResidBlock = false;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? "").trim();
    if (/^Residual\s+Variances$/i.test(trimmed)) {
      inResidBlock = true;
      continue;
    }
    if (
      inResidBlock &&
      (!trimmed ||
        /^(?:Variances|Intercepts|Thresholds|Means|R-SQUARE|QUALITY|TECHNICAL|MODEL\s+RESULTS|STDYX|STDY|STD\b)/i.test(
          trimmed,
        ))
    ) {
      if (!trimmed) continue;
      inResidBlock = false;
      continue;
    }
    if (inResidBlock) {
      // Mplus row: VARNAME   -0.142   0.089   -1.596   0.111
      const m = trimmed.match(
        /^([A-Za-z_][A-Za-z0-9_]*)\s+(-\d+\.\d+)\s+\d+\.\d+\s+-?\d+\.\d+/,
      );
      if (m?.[1] && m[2]) {
        const est = Number(m[2]);
        if (Number.isFinite(est) && est < -0.0005) {
          findings.push({
            id: `mplus-heywood-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "mplus_out_heywood_estimate",
            severity: "HIGH",
            title: `Negative residual variance (${m[1]} = ${m[2]}) in Mplus output`,
            snippet: trimmed.slice(0, 160),
            explanation: `Mplus estimated a negative residual variance (${m[2]}) for ${m[1]}, indicating an improper Heywood solution even if warning headers were omitted.`,
          });
        }
      }
    }
  }

  // 2. Verify Mplus Information Criteria arithmetic: AIC = -2*H0 + 2*k, BIC = -2*H0 + k*ln(N)
  const full = file.content;
  const nMatch = full.match(/Number\s+of\s+observations\s+(\d+)/i);
  const kMatch = full.match(/Number\s+of\s+Free\s+Parameters\s+(\d+)/i);
  const h0Match = full.match(/H0\s+Value\s+(-?\d+\.\d+)/i);
  const aicMatch = full.match(/Akaike\s*\(AIC\)\s+(-?\d+\.\d+)/i);
  const bicMatch = full.match(/Bayesian\s*\(BIC\)\s+(-?\d+\.\d+)/i);

  if (kMatch?.[1] && h0Match?.[1]) {
    const k = Number(kMatch[1]);
    const h0 = Number(h0Match[1]);
    if (Number.isFinite(k) && Number.isFinite(h0) && k > 0) {
      if (aicMatch?.[1]) {
        const repAic = Number(aicMatch[1]);
        const calcAic = -2 * h0 + 2 * k;
        if (Number.isFinite(repAic) && Math.abs(repAic - calcAic) > 0.25) {
          const lineIdx = lines.findIndex((l) => /Akaike\s*\(AIC\)/i.test(l));
          findings.push({
            id: `mplus-aic-${file.name}-${lineIdx + 1}`,
            file: file.name,
            line: lineIdx >= 0 ? lineIdx + 1 : 1,
            rule: "mplus_out_ic_mismatch",
            severity: "HIGH",
            title: "Mplus AIC inconsistent with H0 loglikelihood and free parameters",
            snippet: (lines[lineIdx >= 0 ? lineIdx : 0] ?? "").trim().slice(0, 160),
            explanation: `From H0 = ${h0} and k = ${k}, AIC = -2·H0 + 2k = ${calcAic.toFixed(3)}, differing from reported AIC = ${repAic}.`,
          });
        }
      }
      if (bicMatch?.[1] && nMatch?.[1]) {
        const n = Number(nMatch[1]);
        const repBic = Number(bicMatch[1]);
        const calcBic = -2 * h0 + k * Math.log(n);
        if (Number.isFinite(n) && n > 1 && Number.isFinite(repBic) && Math.abs(repBic - calcBic) > 0.25) {
          const lineIdx = lines.findIndex((l) => /Bayesian\s*\(BIC\)/i.test(l));
          findings.push({
            id: `mplus-bic-${file.name}-${lineIdx + 1}`,
            file: file.name,
            line: lineIdx >= 0 ? lineIdx + 1 : 1,
            rule: "mplus_out_ic_mismatch",
            severity: "HIGH",
            title: "Mplus BIC inconsistent with H0 loglikelihood, k, and N",
            snippet: (lines[lineIdx >= 0 ? lineIdx : 0] ?? "").trim().slice(0, 160),
            explanation: `From H0 = ${h0}, k = ${k}, and N = ${n}, BIC = -2·H0 + k·ln(N) = ${calcBic.toFixed(3)}, differing from reported BIC = ${repBic}.`,
          });
        }
      }
    }
  }

  // 3. Undeclared missing-value sentinel codes (-999, -99, 99, 999, 9999) on Likert items in Mplus SAMPLE STATISTICS
  let inSampleStats = false;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? "").trim();
    if (/^UNIVARIATE\s+SAMPLE\s+STATISTICS/i.test(trimmed) || /^Variable\s+Mean\s+Variance/i.test(trimmed)) {
      inSampleStats = true;
      continue;
    }
    if (inSampleStats && /^(?:MODEL\s+FIT|TESTS\s+OF\s+MODEL|MODEL\s+RESULTS|RESULTS\s+SAVING)/i.test(trimmed)) {
      inSampleStats = false;
      continue;
    }
    if (inSampleStats) {
      // Mplus univariate stats row: VAR  Mean  Var  Skew  Kurt  Minimum  Maximum  ...
      const m = trimmed.match(
        /^([A-Za-z_][A-Za-z0-9_]*)\s+(-?\d+\.\d+)\s+\d+\.\d+\s+-?\d+\.\d+\s+-?\d+\.\d+\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)/,
      );
      if (m?.[1] && m[2] && m[3] && m[4]) {
        const varName = m[1];
        const minVal = Number(m[3]);
        const maxVal = Number(m[4]);
        // Skip age/year/income-like variables where 99 can be legitimate
        if (/age|year|yr|income|salary|score|total|sum|weight|height/i.test(varName)) {
          continue;
        }
        if (
          (isMplusMissingSentinel(minVal) && isLikertScaleBound(maxVal)) ||
          (isMplusMissingSentinel(maxVal) && isLikertScaleBound(minVal))
        ) {
          findings.push({
            id: `mplus-miss-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "mplus_out_undeclared_missing",
            severity: "CRITICAL",
            title: `Possible undeclared missing-value sentinel (${minVal} / ${maxVal}) on ${varName}`,
            snippet: trimmed.slice(0, 160),
            explanation: `Variable ${varName} has a Likert-range bound alongside a classic missing-value sentinel (min=${minVal}, max=${maxVal}) in Mplus univariate sample statistics, suggesting a missing code was not declared in MISSING ARE.`,
          });
        }
      }
    }
  }

  // 4. Mplus STDYX R-SQUARE check: R^2 = 1 - standardized residual variance
  const stdResid = new Map<string, number>();
  let inStdyx = false;
  let inStdyxResid = false;
  let inR2 = false;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? "").trim();
    if (/^STDYX\s+Standardization/i.test(trimmed)) {
      inStdyx = true;
      inStdyxResid = false;
      inR2 = false;
      continue;
    }
    if (inStdyx && /^Residual\s+Variances$/i.test(trimmed)) {
      inStdyxResid = true;
      inR2 = false;
      continue;
    }
    if (inStdyx && /^R-SQUARE$/i.test(trimmed)) {
      inStdyxResid = false;
      inR2 = true;
      continue;
    }
    if (inStdyx && /^(?:STDY\b|STD\b|QUALITY|TECHNICAL|TOTAL,\s+TOTAL\s+INDIRECT)/i.test(trimmed)) {
      inStdyx = false;
      inStdyxResid = false;
      inR2 = false;
      continue;
    }
    if (inStdyxResid) {
      const m = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+(\d+\.\d+)\s+\d+\.\d+/);
      if (m?.[1] && m[2]) stdResid.set(m[1].toUpperCase(), Number(m[2]));
    }
    if (inR2) {
      const m = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+(\d+\.\d+)\s+\d+\.\d+/);
      if (m?.[1] && m[2]) {
        const rv = stdResid.get(m[1].toUpperCase());
        const r2 = Number(m[2]);
        if (rv !== undefined && Math.abs(r2 - (1 - rv)) > 0.015) {
          findings.push({
            id: `mplus-r2-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "mplus_out_r2_resid_mismatch",
            severity: "HIGH",
            title: `Mplus STDYX R-SQUARE contradicts 1 − residual variance (${m[1]})`,
            snippet: trimmed.slice(0, 160),
            explanation: `For ${m[1]}, STDYX standardized residual variance is ${rv.toFixed(3)}, implying R² = ${(1 - rv).toFixed(3)} rather than reported ${r2.toFixed(3)}.`,
          });
        }
      }
    }
  }

  return findings;
}

function auditMplusOrLavaanEstimatorPitfalls(
  file: { name: string; content: string },
  lines: string[],
): CodeAuditFinding[] {
  const findings: CodeAuditFinding[] = [];
  const full = file.content;

  // 1. Mplus .inp: CATEGORICAL ARE ... with ESTIMATOR = ML without ALGORITHM = INTEGRATION
  if (
    (MPLUS_INP_EXT_RE.test(file.name) || /\bVARIABLE\s*:/i.test(full)) &&
    /\bCATEGORICAL\s+(?:ARE|IS|=)/i.test(full) &&
    /\bESTIMATOR\s*=\s*ML\b/i.test(full) &&
    !/\bALGORITHM\s*=\s*INTEGRATION\b/i.test(full)
  ) {
    const idx = lines.findIndex((l) => /\bESTIMATOR\s*=\s*ML\b/i.test(l));
    findings.push({
      id: `mplus-cat-ml-${file.name}-${idx + 1}`,
      file: file.name,
      line: idx >= 0 ? idx + 1 : 1,
      rule: "mplus_or_lavaan_estimator_pitfall",
      severity: "MEDIUM",
      title: "Mplus CATEGORICAL indicators paired with ESTIMATOR = ML without INTEGRATION",
      snippet: (lines[idx >= 0 ? idx : 0] ?? "").trim().slice(0, 160),
      explanation:
        "In Mplus, latent-variable models with CATEGORICAL indicators under ESTIMATOR = ML require ALGORITHM = INTEGRATION (or WLSMV/ULSMV); plain ML without integration either errors or ignores categorical thresholds.",
    });
  }

  // 1b. Mplus .inp: USEVARIABLES extras absent from MODEL and all non-VARIABLE sections
  if (MPLUS_INP_EXT_RE.test(file.name) || (/\bVARIABLE\s*:/i.test(full) && /\bMODEL\s*:/i.test(full))) {
    const useMatch = full.match(/\bUSEVARIABLES\s*(?:ARE|IS|=)\s*([^;]+);/i);
    if (useMatch?.[1]) {
      // Strip the USEVARIABLES statement itself and NAMES statement to see where each var is referenced
      const stripped = full
        .replace(/\bNAMES\s*(?:ARE|IS|=)\s*[^;]+;/gi, "")
        .replace(/\bUSEVARIABLES\s*(?:ARE|IS|=)\s*[^;]+;/gi, "")
        .replace(/!.*$/gm, "");
      const tokens = useMatch[1]
        .replace(/!.*$/gm, "")
        .split(/\s+/)
        .filter((t) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(t)); // skip shorthand ranges y1-y9
      const unused = tokens.filter(
        (tok) => !new RegExp(`\\b${tok}\\b`, "i").test(stripped),
      );
      if (unused.length > 0 && !/-/.test(useMatch[1])) {
        const idx = lines.findIndex((l) => /\bUSEVARIABLES\b/i.test(l));
        findings.push({
          id: `mplus-usevar-${file.name}-${idx + 1}`,
          file: file.name,
          line: idx >= 0 ? idx + 1 : 1,
          rule: "mplus_unused_usevariables",
          severity: "MEDIUM",
          title: `Mplus USEVARIABLES includes variable(s) unused in MODEL: ${unused.join(", ")}`,
          snippet: (lines[idx >= 0 ? idx : 0] ?? "").trim().slice(0, 160),
          explanation: `Variable(s) ${unused.join(", ")} appear in USEVARIABLES but not in MODEL, AUXILIARY, CLUSTER, GROUPING, WEIGHT, or DEFINE; Mplus brings them into the model as uncorrelated outcomes, inflating df and misfit.`,
        });
      }
    }
  }

  // 2. R lavaan checks
  if (isRFile(file.name, full) && /\b(?:cfa|sem|lavaan)\s*\(/i.test(full)) {
    for (let i = 0; i < lines.length; i++) {
      const win = lines.slice(i, Math.min(lines.length, i + 4)).join(" ");
      if (
        /\b(?:cfa|sem|lavaan)\s*\([^)]*\bordered\s*=\s*(?:TRUE|T|c\s*\(|["'])/i.test(
          win,
        ) &&
        /\bestimator\s*=\s*["']ML[RMWV]?["']/i.test(win) &&
        !/WLSMV|DWLS|ULS/i.test(win)
      ) {
        findings.push({
          id: `lavaan-ord-ml-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "mplus_or_lavaan_estimator_pitfall",
          severity: "MEDIUM",
          title: "lavaan ordered/categorical indicators paired with ML estimator",
          snippet: (lines[i] ?? "").trim().slice(0, 160),
          explanation:
            "lavaan does not support continuous ML/MLR estimation for declared ordered categorical indicators (DWLS/WLSMV/ULS is required); verify how the published fit statistics were actually estimated.",
        });
        break;
      }
    }

    // 2b. Bare lavaan() without auto.var = TRUE or explicit ~~ variances
    for (let i = 0; i < lines.length; i++) {
      const l = (lines[i] ?? "").replace(/#.*$/, "");
      if (/\blavaan\s*\(/.test(l) && !/library\s*\(\s*lavaan/i.test(l)) {
        const win = lines.slice(i, Math.min(lines.length, i + 5)).join(" ");
        if (!/\bauto\.var\s*=\s*(?:TRUE|T)\b/.test(win) && !/~~/.test(full)) {
          findings.push({
            id: `lavaan-autovar-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "lavaan_bare_no_autovar",
            severity: "HIGH",
            title: "Bare lavaan() call without auto.var = TRUE or explicit ~~ variances",
            snippet: l.trim().slice(0, 160),
            explanation:
              "Unlike sem()/cfa()/growth(), bare lavaan() defaults to auto.var = FALSE, fixing residual variances to zero unless explicit ~~ variance statements are written.",
          });
        }
      }
    }

    // 2c. Naive fitMeasures() requesting only unsuffixed cfi/tli/rmsea under robust MLR/MLM/WLSMV
    if (/\bestimator\s*=\s*["'](?:MLR|MLM|MLMV|WLSMV|ULSMV)["']/i.test(full)) {
      for (let i = 0; i < lines.length; i++) {
        const l = (lines[i] ?? "").replace(/#.*$/, "");
        if (
          /\bfitMeasures\s*\(/.test(l) &&
          /["'](?:cfi|tli|rmsea|chisq)["']/i.test(l) &&
          !/\.(?:robust|scaled)\b/i.test(l)
        ) {
          findings.push({
            id: `lavaan-naive-fit-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "lavaan_naive_fit_under_robust",
            severity: "MEDIUM",
            title: "fitMeasures() extracts unsuffixed naive fit indices under robust estimator",
            snippet: l.trim().slice(0, 160),
            explanation:
              "Under MLR/MLM/WLSMV in lavaan, requesting unsuffixed \"cfi\", \"tli\", \"rmsea\", or \"chisq\" from fitMeasures() returns unscaled naive indices rather than .robust / .scaled versions.",
          });
          break;
        }
      }
    }
  }

  return findings;
}

function auditMplusOutputWarnings(
  file: { name: string; content: string },
  lines: string[],
): CodeAuditFinding[] {
  const findings: CodeAuditFinding[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] ?? "").trim();
    const pair = `${line} ${(lines[i + 1] ?? "").trim()}`.replace(/\s+/g, " ");
    for (const pat of MPLUS_DIAGNOSTIC_PATTERNS) {
      if (pat.re.test(pair) && !seen.has(pat.title)) {
        seen.add(pat.title);
        findings.push({
          id: `mplus-diag-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "mplus_out_diagnostic_warning",
          severity: pat.severity,
          title: pat.title,
          snippet: pair.slice(0, 160),
          explanation: pat.explanation,
        });
      }
    }
  }

  return findings;
}

function auditDuplicateSemPaths(
  file: { name: string; content: string },
  lines: string[],
): CodeAuditFinding[] {
  const findings: CodeAuditFinding[] = [];
  if (!SEM_MODEL_EXT_RE.test(file.name)) return findings;

  // Detect duplicate identical lavaan/semopy edges within a contiguous model block
  // (only inside quoted model strings or .inp MODEL blocks)
  const hasSemSyntax = /\b(?:lavaan|semopy|cfa\s*\(|sem\s*\(|MODEL\s*:)/i.test(
    file.content,
  );
  if (!hasSemSyntax) return findings;

  const seenEdges = new Map<string, number>();
  const edgeLineRe =
    /^\s*([A-Za-z_][A-Za-z0-9_.]*)\s*(=~|~~|~)\s*([A-Za-z0-9_.*+\s]+?)\s*(?:#.*|;.*)?$/;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i] ?? "";
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("!")) continue;
    // Reset edge tracking on new model string assignment
    if (/^[A-Za-z_]\w*\s*(?:<-|=)\s*['"]{1,3}/.test(trimmed)) {
      seenEdges.clear();
      continue;
    }
    const m = trimmed.match(edgeLineRe);
    if (!m?.[1] || !m[2] || !m[3]) continue;
    const lhs = m[1];
    const op = m[2];
    const rhsTerms = m[3]
      .split("+")
      .map((t) => t.trim())
      .filter((t) => /^[A-Za-z0-9_.*]+$/.test(t));

    for (const term of rhsTerms) {
      // Strip optional parameter label / fixed multiplier for duplicate target detection
      const varOnly = term.includes("*") ? (term.split("*").pop() ?? term) : term;
      if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(varOnly)) continue;
      const edgeKey =
        op === "~~"
          ? [lhs, varOnly].toSorted().join("~~")
          : `${lhs}${op}${varOnly}`;
      const prevLine = seenEdges.get(edgeKey);
      if (prevLine !== undefined) {
        findings.push({
          id: `sem-dup-path-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "sem_duplicate_path_or_var",
          severity: "MEDIUM",
          title: `Duplicate SEM path specification (${lhs} ${op} ${varOnly})`,
          snippet: trimmed.slice(0, 160),
          explanation: `The path \`${lhs} ${op} ${varOnly}\` appears at both line ${prevLine} and line ${i + 1} in the same SEM specification; duplicate paths can silently overwrite constraints or indicate a copy-paste error.`,
        });
      } else {
        seenEdges.set(edgeKey, i + 1);
      }
    }
  }

  return findings;
}

/** Run SEM / R / SAS / Mplus static forensics checks on a single source file. */
export function auditSemCodeFile(file: {
  name: string;
  content: string;
}): CodeAuditFinding[] {
  const lines = file.content.split(/\r?\n/);
  const findings: CodeAuditFinding[] = [];

  if (isRFile(file.name, file.content)) {
    findings.push(...auditRSimulationVarianceAsSd(file, lines));
  }
  if (isSasFile(file.name, file.content)) {
    findings.push(...auditSasFimlBicVarset(file, lines));
  }
  if (isMplusOutFile(file.name, file.content)) {
    findings.push(...auditMplusOutputWarnings(file, lines));
    findings.push(...auditMplusOutHeywoodAndIc(file, lines));
  }
  findings.push(...auditMplusOrLavaanEstimatorPitfalls(file, lines));
  findings.push(...auditDuplicateSemPaths(file, lines));

  return findings;
}
