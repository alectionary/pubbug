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

    const calls = extractBalancedCalls(code, /\b(rnorm|dnorm|pnorm|qnorm)\s*\(/g);
    for (const { fnName, args } of calls) {
      const sdArg =
        args.find((a) => /^sd\s*=/.test(a))?.replace(/^sd\s*=\s*/, "") ??
        args[2];
      if (!sdArg) continue;

      if (/\bsqrt\s*\(/i.test(sdArg)) continue;
      if (/\b(?:sd|std|stdev|sigma)\b/i.test(sdArg)) continue;

      const explicitVarName =
        /(?:^|[$._\s[])(?:var|vars|variance|variances|v)(?:$|[$._\s\]])/i.test(
          sdArg,
        ) ||
        [...varianceVars].some((v) =>
          new RegExp(`\\b${v.replace(/\./g, "\\.")}\\b`).test(sdArg),
        );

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

function mplusSectionKeyOf(line: string): string | null {
  const lv = line.match(/^(Within\s+Level|Between\s+Level)$/i);
  if (lv?.[1]) return lv[1].toUpperCase().replace(/\s+/g, "_");
  const grp = line.match(/^Group\s+([A-Za-z0-9_.-]+)$/i);
  if (grp?.[1]) return `GROUP_${grp[1].toUpperCase()}`;
  const cls = line.match(/^Latent\s+Class\s+(\d+)$/i);
  if (cls?.[1]) return `CLASS_${cls[1]}`;
  return null;
}

function auditMplusOutHeywoodAndIc(
  file: { name: string; content: string },
  lines: string[],
): CodeAuditFinding[] {
  const findings: CodeAuditFinding[] = [];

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

  const full = file.content;
  const nMatch = full.match(/Number\s+of\s+observations\s+(\d+)/i);
  const kMatch = full.match(/Number\s+of\s+Free\s+Parameters\s+(\d+)/i);
  const h0Match = full.match(/H0\s+Value\s+(-?\d+\.\d+)/i);
  const h1Match = full.match(/H1\s+Value\s+(-?\d+\.\d+)/i);
  const h0ScfMatch = full.match(/H0\s+Scaling\s+Correction\s+Factor(?:\s+for\s+\w+)?\s+(\d+\.\d+)/i);
  const h1ScfMatch = full.match(/H1\s+Scaling\s+Correction\s+Factor(?:\s+for\s+\w+)?\s+(\d+\.\d+)/i);
  const aicMatch = full.match(/Akaike\s*\(AIC\)\s+(-?\d+\.\d+)/i);
  const bicMatch = full.match(/Bayesian\s*\(BIC\)\s+(-?\d+\.\d+)/i);
  const sabicMatch = full.match(/Sample-Size\s+Adjusted\s+BIC[^\n]*?\s+(-?\d+\.\d+)/i);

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
      if (sabicMatch?.[1] && nMatch?.[1]) {
        const n = Number(nMatch[1]);
        const repSabic = Number(sabicMatch[1]);
        const nStar = (n + 2) / 24;
        if (Number.isFinite(n) && n > 2 && nStar > 0 && Number.isFinite(repSabic)) {
          const calcSabic = -2 * h0 + k * Math.log(nStar);
          if (Math.abs(repSabic - calcSabic) > 0.25) {
            const lineIdx = lines.findIndex((l) => /Sample-Size\s+Adjusted\s+BIC/i.test(l));
            findings.push({
              id: `mplus-sabic-${file.name}-${lineIdx + 1}`,
              file: file.name,
              line: lineIdx >= 0 ? lineIdx + 1 : 1,
              rule: "mplus_out_ic_mismatch",
              severity: "HIGH",
              title: "Mplus SABIC inconsistent with H0 loglikelihood, k, and N",
              snippet: (lines[lineIdx >= 0 ? lineIdx : 0] ?? "").trim().slice(0, 160),
              explanation: `From H0 = ${h0}, k = ${k}, and N = ${n}, Mplus SABIC = -2·H0 + k·ln((N + 2)/24) = ${calcSabic.toFixed(3)}, differing from reported SABIC = ${repSabic}.`,
            });
          }
        }
      }
    }
  }

  const chiSectionMatch = full.match(
    /Chi-Square\s+Test\s+of\s+Model\s+Fit\s*\n([\s\S]{0,420}?)(?:\n\s*\n|RMSEA|CFI\/TLI|Chi-Square\s+Test\s+of\s+Model\s+Fit\s+for\s+the\s+Baseline|$)/i,
  );
  if (chiSectionMatch?.[1] && h0Match?.[1] && h1Match?.[1]) {
    const sec = chiSectionMatch[1];
    const chiValM = sec.match(/Value\s+(\d+\.\d+)/i);
    const dfValM = sec.match(/Degrees\s+of\s+Freedom\s+(\d+)/i);
    const scfValM = sec.match(/Scaling\s+Correction\s+Factor(?:\s+for\s+\w+)?\s+(\d+\.\d+)/i);
    const h0 = Number(h0Match[1]);
    const h1 = Number(h1Match[1]);
    if (chiValM?.[1] && Number.isFinite(h0) && Number.isFinite(h1) && h1 >= h0 - 0.01) {
      const repChi = Number(chiValM[1]);
      const scf = scfValM?.[1] ? Number(scfValM[1]) : 1;
      if (Number.isFinite(repChi) && Number.isFinite(scf) && scf > 0) {
        const expectedChi = (-2 * (h0 - h1)) / scf;
        const tol = Math.max(0.35, 0.015 * Math.abs(expectedChi));
        if (Math.abs(repChi - expectedChi) > tol) {
          const lineIdx = lines.findIndex((l) => /Chi-Square\s+Test\s+of\s+Model\s+Fit/i.test(l));
          findings.push({
            id: `mplus-chi2-ll-${file.name}-${lineIdx + 1}`,
            file: file.name,
            line: lineIdx >= 0 ? lineIdx + 1 : 1,
            rule: "mplus_out_chi2_ll_mismatch",
            severity: "HIGH",
            title: "Mplus chi-square contradicts −2(H0 − H1) / scaling factor",
            snippet: (lines[lineIdx >= 0 ? lineIdx : 0] ?? "").trim().slice(0, 160),
            explanation: `From H0 = ${h0}, H1 = ${h1}, and scaling factor c = ${scf}, Mplus χ² = -2(H0 - H1)/c = ${expectedChi.toFixed(3)}, contradicting reported χ² = ${repChi}.`,
          });
        }
      }
      if (
        dfValM?.[1] &&
        scfValM?.[1] &&
        kMatch?.[1] &&
        h0ScfMatch?.[1] &&
        h1ScfMatch?.[1]
      ) {
        const df = Number(dfValM[1]);
        const cChi = Number(scfValM[1]);
        const p0 = Number(kMatch[1]);
        const c0 = Number(h0ScfMatch[1]);
        const c1 = Number(h1ScfMatch[1]);
        if (df > 0 && p0 > 0 && cChi > 0 && c0 > 0 && c1 > 0) {
          const p1 = p0 + df;
          const expectedCChi = (p1 * c1 - p0 * c0) / df;
          const scfTol = Math.max(0.02, 0.015 * Math.abs(expectedCChi) + (0.001 * p1) / df);
          if (expectedCChi > 0 && Math.abs(cChi - expectedCChi) > scfTol) {
            const lineIdx = lines.findIndex((l) => /Scaling\s+Correction\s+Factor/i.test(l));
            findings.push({
              id: `mplus-scf-id-${file.name}-${lineIdx + 1}`,
              file: file.name,
              line: lineIdx >= 0 ? lineIdx + 1 : 1,
              rule: "mplus_out_chi2_ll_mismatch",
              severity: "HIGH",
              title: "Mplus chi-square scaling factor contradicts (p1·c1 − p0·c0) / df",
              snippet: (lines[lineIdx >= 0 ? lineIdx : 0] ?? "").trim().slice(0, 160),
              explanation: `With p0 = ${p0}, df = ${df} (p1 = ${p1}), H0 scaling c0 = ${c0}, and H1 scaling c1 = ${c1}, Mplus requires c_χ² = (p1·c1 - p0·c0)/df = ${expectedCChi.toFixed(4)}, contradicting reported ${cChi}.`,
            });
          }
        }
      }
    }
  }

  const pppMatch = full.match(/Posterior\s+Predictive\s+P-Value\s+(-?\d+\.\d+)/i);
  const ppCiMatch = full.match(
    /95%\s+Confidence\s+Interval\s+for\s+the\s+Difference\s+Between\s+the\s+Observed\s+and\s+the\s+Replicated\s+Chi-Square\s+Values[\s\S]{0,120}?(-?\d+\.\d+)\s+(-?\d+\.\d+)/i,
  );
  if (pppMatch?.[1]) {
    const ppp = Number(pppMatch[1]);
    const pppLine = lines.findIndex((l) => /Posterior\s+Predictive\s+P-Value/i.test(l));
    if (Number.isFinite(ppp) && (ppp < -0.001 || ppp > 1.001)) {
      findings.push({
        id: `mplus-bayes-ppp-bound-${file.name}-${pppLine + 1}`,
        file: file.name,
        line: pppLine >= 0 ? pppLine + 1 : 1,
        rule: "mplus_out_bayes_contradiction",
        severity: "CRITICAL",
        title: `Mplus BAYES Posterior Predictive P-Value (${ppp}) outside [0, 1]`,
        snippet: (lines[pppLine >= 0 ? pppLine : 0] ?? "").trim().slice(0, 160),
        explanation: `Posterior Predictive P-Value (PPP) is a tail probability bounded in [0, 1]; reported PPP = ${ppp}.`,
      });
    } else if (Number.isFinite(ppp) && ppCiMatch?.[1] && ppCiMatch[2]) {
      const ciLo = Number(ppCiMatch[1]);
      const ciHi = Number(ppCiMatch[2]);
      if (Number.isFinite(ciLo) && Number.isFinite(ciHi) && ciHi >= ciLo) {
        if (ciLo > 0.5 && ppp >= 0.055) {
          findings.push({
            id: `mplus-bayes-ppp-ci-hi-${file.name}-${pppLine + 1}`,
            file: file.name,
            line: pppLine >= 0 ? pppLine + 1 : 1,
            rule: "mplus_out_bayes_contradiction",
            severity: "HIGH",
            title: "Mplus BAYES PPP contradicts strictly positive 95% posterior-predictive χ² CI",
            snippet: (lines[pppLine >= 0 ? pppLine : 0] ?? "").trim().slice(0, 160),
            explanation: `The 95% CI for (χ²_obs - χ²_rep) is [${ciLo}, ${ciHi}] (entirely > 0), which implies fewer than 2.5% of posterior draws have χ²_rep > χ²_obs (PPP ≤ 0.025), contradicting reported PPP = ${ppp}.`,
          });
        } else if (ciHi < -0.5 && ppp <= 0.945) {
          findings.push({
            id: `mplus-bayes-ppp-ci-lo-${file.name}-${pppLine + 1}`,
            file: file.name,
            line: pppLine >= 0 ? pppLine + 1 : 1,
            rule: "mplus_out_bayes_contradiction",
            severity: "HIGH",
            title: "Mplus BAYES PPP contradicts strictly negative 95% posterior-predictive χ² CI",
            snippet: (lines[pppLine >= 0 ? pppLine : 0] ?? "").trim().slice(0, 160),
            explanation: `The 95% CI for (χ²_obs - χ²_rep) is [${ciLo}, ${ciHi}] (entirely < 0), which implies more than 97.5% of posterior draws have χ²_rep > χ²_obs (PPP ≥ 0.975), contradicting reported PPP = ${ppp}.`,
          });
        }
      }
    }
  }

  const pdMatch = full.match(/Estimated\s+Number\s+of\s+Parameters\s*\(pD\)\s+(-?\d+\.\d+)/i);
  if (pdMatch?.[1]) {
    const pdVal = Number(pdMatch[1]);
    if (Number.isFinite(pdVal) && pdVal < -0.5) {
      const pdLine = lines.findIndex((l) => /Estimated\s+Number\s+of\s+Parameters\s*\(pD\)/i.test(l));
      findings.push({
        id: `mplus-bayes-pd-${file.name}-${pdLine + 1}`,
        file: file.name,
        line: pdLine >= 0 ? pdLine + 1 : 1,
        rule: "mplus_out_bayes_contradiction",
        severity: "HIGH",
        title: `Mplus BAYES negative effective parameter count (pD = ${pdVal})`,
        snippet: (lines[pdLine >= 0 ? pdLine : 0] ?? "").trim().slice(0, 160),
        explanation: `Mplus reported negative pD = ${pdVal} in DIC calculation, which per Asparouhov & Muthén (2010) indicates severe posterior multimodality, label switching, or non-convergence.`,
      });
    }
  }

  const psrMatches = [...full.matchAll(/(?:Potential\s+Scale\s+Reduction\s*\(?PSR\)?|Maximum\s+PSR)\s*[:=]?\s*(\d+\.\d+)/gi)];
  const lastPsr = psrMatches.length > 0 ? psrMatches[psrMatches.length - 1] : null;
  if (lastPsr?.[1]) {
    const psrVal = Number(lastPsr[1]);
    if (Number.isFinite(psrVal) && psrVal > 1.1) {
      const psrLine = lines.findLastIndex((l) => /PSR|Potential\s+Scale\s+Reduction/i.test(l));
      findings.push({
        id: `mplus-bayes-psr-${file.name}-${psrLine + 1}`,
        file: file.name,
        line: psrLine >= 0 ? psrLine + 1 : 1,
        rule: "mplus_out_bayes_contradiction",
        severity: "HIGH",
        title: `Mplus BAYES final PSR (${psrVal.toFixed(3)}) exceeds 1.10 convergence ceiling`,
        snippet: (lines[psrLine >= 0 ? psrLine : 0] ?? "").trim().slice(0, 160),
        explanation: `Final Potential Scale Reduction (Gelman–Rubin R̂) = ${psrVal.toFixed(3)} exceeds 1.10 (Mplus default convergence requires PSR < 1.05–1.10), indicating MCMC chains did not converge.`,
      });
    }
  }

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
      const m = trimmed.match(
        /^([A-Za-z_][A-Za-z0-9_]*)\s+(-?\d+\.\d+)\s+\d+\.\d+\s+-?\d+\.\d+\s+-?\d+\.\d+\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)/,
      );
      if (m?.[1] && m[2] && m[3] && m[4]) {
        const varName = m[1];
        const minVal = Number(m[3]);
        const maxVal = Number(m[4]);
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

  const stdResid = new Map<string, number>();
  let inStdyx = false;
  let inStdyxResid = false;
  let inR2 = false;
  let stdyxSection = "DEFAULT";
  let r2Section = "DEFAULT";
  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? "").trim();
    if (/^STDYX\s+Standardization/i.test(trimmed)) {
      inStdyx = true;
      inStdyxResid = false;
      inR2 = false;
      stdyxSection = "DEFAULT";
      continue;
    }
    if (inStdyx && !inR2) {
      const sec = mplusSectionKeyOf(trimmed);
      if (sec) {
        stdyxSection = sec;
        inStdyxResid = false;
        continue;
      }
    }
    if (inStdyx && /^Residual\s+Variances$/i.test(trimmed)) {
      inStdyxResid = true;
      inR2 = false;
      continue;
    }
    if (
      inStdyxResid &&
      /^(?:Variances|Intercepts|Thresholds|Means|Scales|[A-Za-z0-9_.]+\s+(?:BY|ON|WITH)\b)/i.test(
        trimmed,
      )
    ) {
      inStdyxResid = false;
      continue;
    }
    if (inStdyx && /^R-SQUARE$/i.test(trimmed)) {
      inStdyxResid = false;
      inR2 = true;
      r2Section = "DEFAULT";
      continue;
    }
    if (inR2) {
      const sec = mplusSectionKeyOf(trimmed);
      if (sec) {
        r2Section = sec;
        continue;
      }
    }
    if (inStdyx && /^(?:STDY\b|STD\b|QUALITY|TECHNICAL|TOTAL,\s+TOTAL\s+INDIRECT)/i.test(trimmed)) {
      inStdyx = false;
      inStdyxResid = false;
      inR2 = false;
      continue;
    }
    if (inStdyxResid) {
      const m = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+(\d+\.\d+)\s+\d+\.\d+/);
      if (m?.[1] && m[2]) stdResid.set(`${stdyxSection}::${m[1].toUpperCase()}`, Number(m[2]));
    }
    if (inR2) {
      if (/\bUndefined\b/i.test(trimmed)) continue;
      const m = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+(\d+\.\d+)\s+\d+\.\d+/);
      if (m?.[1] && m[2]) {
        const key = `${r2Section}::${m[1].toUpperCase()}`;
        const rv = stdResid.get(key);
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
            explanation: `For ${m[1]}${r2Section !== "DEFAULT" ? ` (${r2Section})` : ""}, STDYX standardized residual variance is ${rv.toFixed(3)}, implying R² = ${(1 - rv).toFixed(3)} rather than reported ${r2.toFixed(3)}.`,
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

  if (MPLUS_INP_EXT_RE.test(file.name) || (/\bVARIABLE\s*:/i.test(full) && /\bMODEL\s*:/i.test(full))) {
    const useMatch = full.match(/\bUSEVARIABLES\s*(?:ARE|IS|=)\s*([^;]+);/i);
    if (useMatch?.[1]) {
      const stripped = full
        .replace(/\bNAMES\s*(?:ARE|IS|=)\s*[^;]+;/gi, "")
        .replace(/\bUSEVARIABLES\s*(?:ARE|IS|=)\s*[^;]+;/gi, "")
        .replace(/!.*$/gm, "");
      const tokens = useMatch[1]
        .replace(/!.*$/gm, "")
        .split(/\s+/)
        .filter((t) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(t));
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

    for (let i = 0; i < lines.length; i++) {
      const l = (lines[i] ?? "").replace(/#.*$/, "").trim();
      const totalMatch = l.match(
        /^(total[A-Za-z0-9_.]*)\s*:=\s*([A-Za-z0-9_.*]+)\s*\+\s*([A-Za-z0-9_.*]+)\s*$/i,
      );
      if (totalMatch?.[1] && totalMatch[2] && totalMatch[3] && totalMatch[2] === totalMatch[3]) {
        findings.push({
          id: `lavaan-total-self-add-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "lavaan_total_self_add",
          severity: "HIGH",
          title: `lavaan defined total effect adds identical term to itself (${totalMatch[1]} := ${totalMatch[2]} + ${totalMatch[3]})`,
          snippet: l.slice(0, 160),
          explanation: `Defined parameter ${totalMatch[1]} adds ${totalMatch[2]} to itself rather than combining distinct direct and indirect paths.`,
        });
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

function isFreeWithStartIdiom(terms: string[]): boolean {
  if (terms.length !== 2) return false;
  const mods = terms.map((t) => (t.includes("*") ? t.slice(0, t.lastIndexOf("*")).trim() : ""));
  const hasNa = mods.some((mod) => /^NA$/i.test(mod));
  const hasNumOrStart = mods.some(
    (mod) =>
      /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(mod) ||
      /^start\s*\(\s*-?(?:\d+(?:\.\d+)?|\.\d+)\s*\)$/i.test(mod),
  );
  return hasNa && hasNumOrStart;
}

function auditDuplicateSemPaths(
  file: { name: string; content: string },
  lines: string[],
): CodeAuditFinding[] {
  const findings: CodeAuditFinding[] = [];
  if (!SEM_MODEL_EXT_RE.test(file.name)) return findings;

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
      .filter((t) => /^-?[A-Za-z0-9_.*()]+$/.test(t));

    const lineTermsByVar = new Map<string, string[]>();
    for (const term of rhsTerms) {
      const varOnly = term.includes("*") ? (term.split("*").pop() ?? term) : term;
      if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(varOnly)) continue;
      const list = lineTermsByVar.get(varOnly) ?? [];
      list.push(term);
      lineTermsByVar.set(varOnly, list);
    }

    for (const [varOnly, terms] of lineTermsByVar.entries()) {
      const effectiveCount = isFreeWithStartIdiom(terms) ? 1 : terms.length;
      const edgeKey =
        op === "~~"
          ? [lhs, varOnly].toSorted().join("~~")
          : `${lhs}${op}${varOnly}`;
      for (let k = 0; k < effectiveCount; k++) {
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
  }

  return findings;
}

function auditBowPatternIdentification(
  file: { name: string; content: string },
  lines: string[],
): CodeAuditFinding[] {
  const findings: CodeAuditFinding[] = [];
  if (!SEM_MODEL_EXT_RE.test(file.name)) return findings;
  const hasSemSyntax = /\b(?:lavaan|semopy|cfa\s*\(|sem\s*\(|MODEL\s*:)/i.test(file.content);
  if (!hasSemSyntax) return findings;

  const isMplus = MPLUS_INP_EXT_RE.test(file.name) || /\bMODEL\s*:/i.test(file.content);
  const blocks: Array<{
    directed: Array<{ y: string; x: string; line: number; snippet: string }>;
    covariances: Array<{ a: string; b: string; line: number }>;
    latents: Set<string>;
  }> = [];
  let cur = {
    directed: [] as Array<{ y: string; x: string; line: number; snippet: string }>,
    covariances: [] as Array<{ a: string; b: string; line: number }>,
    latents: new Set<string>(),
  };
  const pushBlock = () => {
    if (cur.directed.length > 0 && cur.covariances.length > 0) blocks.push(cur);
    cur = { directed: [], covariances: [], latents: new Set<string>() };
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = (lines[i] ?? "").replace(isMplus ? /!.*$/ : /#.*$/, "").trim();
    if (!raw) continue;
    if (
      /^[A-Za-z_]\w*\s*(?:<-|=)\s*['"]{1,3}/.test(raw) ||
      /^MODEL(?:\s+[A-Za-z0-9_]+)?\s*:/i.test(raw)
    ) {
      pushBlock();
      continue;
    }

    if (isMplus) {
      const byM = raw.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+BY\b/i);
      if (byM?.[1]) {
        cur.latents.add(byM[1].toLowerCase());
        continue;
      }
      const onM = raw.match(/^([A-Za-z_][A-Za-z0-9_\s]*?)\s+ON\s+([^;]+);?$/i);
      if (onM?.[1] && onM[2]) {
        const ys = onM[1].trim().split(/\s+/).filter((t) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(t));
        const xs = onM[2].trim().split(/\s+/).filter((t) => /^[A-Za-z_][A-Za-z0-9_*@.-]*$/.test(t));
        for (const y of ys) {
          for (const xTok of xs) {
            if (/@/.test(xTok)) continue;
            const x = xTok.replace(/\*.*$/, "");
            if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(x)) continue;
            if (x.toLowerCase() !== y.toLowerCase()) {
              cur.directed.push({ y: y.toLowerCase(), x: x.toLowerCase(), line: i + 1, snippet: raw.slice(0, 160) });
            }
          }
        }
        continue;
      }
      const withM = raw.match(/^([A-Za-z_][A-Za-z0-9_\s]*?)\s+WITH\s+([^;]+);?$/i);
      if (withM?.[1] && withM[2]) {
        const as = withM[1].trim().split(/\s+/).filter((t) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(t));
        const bs = withM[2].trim().split(/\s+/).filter((t) => /^[A-Za-z_][A-Za-z0-9_*@.-]*$/.test(t));
        for (const a of as) {
          for (const bTok of bs) {
            if (/@/.test(bTok)) continue;
            const b = bTok.replace(/\*.*$/, "");
            if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(b)) continue;
            if (a.toLowerCase() !== b.toLowerCase()) {
              cur.covariances.push({ a: a.toLowerCase(), b: b.toLowerCase(), line: i + 1 });
            }
          }
        }
      }
    } else {
      const latM = raw.match(/^([A-Za-z_][A-Za-z0-9_.]*)\s*=~/);
      if (latM?.[1]) {
        cur.latents.add(latM[1].toLowerCase());
        continue;
      }
      const m = raw.match(/^([A-Za-z_][A-Za-z0-9_.]*)\s*(~~|~)\s*([A-Za-z0-9_.*+\s-]+?)\s*;?$/);
      if (!m?.[1] || !m[2] || !m[3]) continue;
      const lhs = m[1].toLowerCase();
      const op = m[2];
      for (const term of m[3].split("+").map((t) => t.trim())) {
        if (!term) continue;
        if (term.includes("*")) {
          const mod = term.slice(0, term.lastIndexOf("*")).trim();
          if (/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(mod)) continue;
        }
        const rhs = (term.includes("*") ? (term.split("*").pop() ?? term) : term).trim().toLowerCase();
        if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(rhs) || rhs === lhs) continue;
        if (op === "~") {
          cur.directed.push({ y: lhs, x: rhs, line: i + 1, snippet: raw.slice(0, 160) });
        } else {
          cur.covariances.push({ a: lhs, b: rhs, line: i + 1 });
        }
      }
    }
  }
  pushBlock();

  const seen = new Set<string>();
  for (const blk of blocks) {
    const covSet = new Set(blk.covariances.map((c) => [c.a, c.b].toSorted().join("|")));
    const parentsOf = new Map<string, Set<string>>();
    for (const d of blk.directed) {
      let s = parentsOf.get(d.y);
      if (!s) {
        s = new Set<string>();
        parentsOf.set(d.y, s);
      }
      s.add(d.x);
    }

    for (const d of blk.directed) {
      if (blk.latents.has(d.x) || blk.latents.has(d.y)) continue;
      const pairKey = [d.x, d.y].toSorted().join("|");
      if (!covSet.has(pairKey)) continue;
      const xParents = parentsOf.get(d.x) ?? new Set<string>();
      const yParents = parentsOf.get(d.y) ?? new Set<string>();
      let hasCandidateInstrument = false;
      for (const z of xParents) {
        if (z === d.y) continue;
        const zyKey = [z, d.y].toSorted().join("|");
        if (!yParents.has(z) && !covSet.has(zyKey)) {
          hasCandidateInstrument = true;
          break;
        }
      }
      if (hasCandidateInstrument) continue;
      if (seen.has(pairKey)) continue;
      seen.add(pairKey);
      const covRow = blk.covariances.find((c) => [c.a, c.b].toSorted().join("|") === pairKey);
      findings.push({
        id: `sem-bow-${file.name}-${d.line}`,
        file: file.name,
        line: d.line,
        rule: "sem_bow_nonidentified",
        severity: "MEDIUM",
        title: `Possible non-identified bow pattern between ${d.x} and ${d.y} (direct path + free residual covariance)`,
        snippet: d.snippet,
        explanation: `The model specifies both a free directed path (${d.y} ← ${d.x} at line ${d.line}) and a free residual covariance (${d.x} ↔ ${d.y} at line ${covRow?.line ?? d.line}) with no excluded instrumental variable predicting ${d.x}; per Brito & Pearl (2002), a bow without an instrument is not identified from the covariance matrix.`,
      });
    }
  }

  return findings;
}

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
  findings.push(...auditBowPatternIdentification(file, lines));

  return findings;
}
