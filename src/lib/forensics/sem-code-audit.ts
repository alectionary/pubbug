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
const SEM_MODEL_EXT_RE = /\.(?:r|rmd|py|inp|sas)$/i;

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
];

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
  }
  findings.push(...auditDuplicateSemPaths(file, lines));

  return findings;
}
