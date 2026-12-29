import type { CodeAuditFinding } from "./code-audit";

const R_EXT_RE = /\.(?:r|rmd|qmd)$/i;

export function isRGeneralFile(name: string, content: string): boolean {
  if (R_EXT_RE.test(name)) return true;
  if (!name.includes(".")) {
    return /\b(?:initial_split|createDataPartition|preProcess|DESeq2?|as\.factor|p\.adjust|feols|fepois|att_gt|phyper)\s*\(/.test(
      content,
    );
  }
  return false;
}

function stripRCommentsPreserveLines(text: string): string {
  let out = "";
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? "";
    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < text.length) {
        i += 1;
        out += text[i] ?? "";
      } else if (ch === quote) {
        quote = null;
      }
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
    } else if (ch === "#") {
      while (i < text.length && text[i] !== "\n") i += 1;
      if (i < text.length && text[i] === "\n") out += "\n";
    } else {
      out += ch;
    }
  }
  return out;
}

function rCallSpan(code: string, start: number): [number, number] {
  const open = code.indexOf("(", start);
  if (open === -1) return [start, code.length];
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < code.length; i++) {
    const ch = code[i] ?? "";
    if (quote) {
      if (ch === "\\" && i + 1 < code.length) i += 1;
      else if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return [start, i + 1];
    }
  }
  return [start, code.length];
}

function splitRTopArgs(callText: string): string[] {
  const open = callText.indexOf("(");
  if (open === -1) return [];
  const inner = callText.endsWith(")")
    ? callText.slice(open + 1, -1)
    : callText.slice(open + 1);
  const args: string[] = [];
  let cur = "";
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i] ?? "";
    if (quote) {
      cur += ch;
      if (ch === "\\" && i + 1 < inner.length) {
        i += 1;
        cur += inner[i] ?? "";
      } else if (ch === quote) {
        quote = null;
      }
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
    } else if (ch === "(" || ch === "[" || ch === "{") {
      depth += 1;
      cur += ch;
    } else if (ch === ")" || ch === "]" || ch === "}") {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (ch === "," && depth === 0) {
      args.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim() || args.length > 0) args.push(cur.trim());
  return args;
}

function lineAtPos(text: string, pos: number): number {
  let line = 1;
  for (let i = 0; i < pos && i < text.length; i++) {
    if (text[i] === "\n") line += 1;
  }
  return line;
}

const R_LOG_OUTCOME_RE =
  /^(?:(?:log|log1p|log10|log2|asinh)\s*\(|(?:ln|log|log1p|log10|log2|asinh|ihs)(?:_|\d|[A-Z])|[\w.]*_(?:ln|log|log1p|asinh|ihs)(?:$|_))/i;
const R_VAR_RE = /^[a-zA-Z.][\w.]*(?:\s*\$\s*[a-zA-Z.][\w.]*|\[\[[^[\]]+\]\]|\[\s*,?\s*[\w.]+\])?$/;
const R_OVERLAP_EXPR_RE =
  /^(?:length\s*\(\s*intersect\s*\([\s\S]*\)\s*\)|sum\s*\([\s\S]*&[\s\S]*\))$/;

function isLmThroughOrigin(formulaArg: string): boolean {
  const tilde = formulaArg.indexOf("~");
  if (tilde < 0) return false;
  let rhs = formulaArg.slice(tilde + 1);
  let prev = "";
  while (prev !== rhs) {
    prev = rhs;
    rhs = rhs.replace(/\([^()]*\)/g, "term");
  }
  const terms = rhs.match(/(?:^|\+)\s*[01](?=\s*(?:[+-]|$))|-\s*1(?=\s*(?:[+-]|$))/g);
  if (!terms || terms.length === 0) return false;
  const last = terms[terms.length - 1] ?? "";
  return last.endsWith("0") || last.includes("-");
}

export function auditRGeneralCodeFile(file: {
  name: string;
  content: string;
}): CodeAuditFinding[] {
  if (!isRGeneralFile(file.name, file.content)) return [];
  const findings: CodeAuditFinding[] = [];
  const lines = file.content.split(/\r?\n/);

  const factorVars = new Set<string>();
  const splitLines: number[] = [];

  for (let i = 0; i < lines.length; i++) {
    const code = (lines[i] ?? "").replace(/#.*$/, "").trim();
    if (!code) continue;
    if (
      /\b(?:initial_split|createDataPartition|sample\.split|vfold_cv|createFolds)\s*\(/.test(
        code,
      )
    ) {
      splitLines.push(i);
    }
    const facAssign = code.match(/^([a-zA-Z_.][\w.]*)\s*(?:<-|=)\s*(?:as\.)?factor\s*\(/);
    if (facAssign?.[1]) {
      factorVars.add(facAssign[1]);
    }
  }

  let hasOmicsPkg = false;
  let hasPadj = false;
  let rawPFilterLine = -1;
  let rawPFilterSnippet = "";

  let inLoop = false;
  let braceDepth = 0;
  let loopStart = -1;
  let loopSeedLine = -1;
  let loopSeedSnippet = "";
  let loopHasFit = false;

  for (let i = 0; i < lines.length; i++) {
    const code = (lines[i] ?? "").replace(/#.*$/, "").trim();
    if (!code) continue;

    const directFac = /\bas\.numeric\s*\(\s*(?:as\.)?factor\s*\(/.test(code);
    let coercedVar: string | null = null;
    if (!directFac && /\bas\.numeric\s*\(/.test(code) && !/\bas\.character\s*\(/.test(code)) {
      for (const fv of factorVars) {
        const escaped = fv.replace(/\./g, "\\.");
        if (new RegExp(`\\bas\\.numeric\\s*\\(\\s*${escaped}\\s*\\)`).test(code)) {
          coercedVar = fv;
          break;
        }
      }
    }
    if (directFac || coercedVar) {
      findings.push({
        id: `r-factor-num-${file.name}-${i + 1}`,
        file: file.name,
        line: i + 1,
        rule: "r_as_numeric_factor",
        severity: "CRITICAL",
        title: "`as.numeric()` applied directly to an R factor (returns level codes, not values)",
        snippet: code.slice(0, 160),
        explanation: coercedVar
          ? `Variable \`${coercedVar}\` was constructed as a factor and passed directly to \`as.numeric(${coercedVar})\`. In R this returns internal integer level indices (1, 2, …) instead of the printed numeric labels; use \`as.numeric(as.character(${coercedVar}))\`.`
          : "Calling `as.numeric(factor(...))` in R returns internal integer level indices (1, 2, …) rather than the numeric label values; wrap in `as.character()` first.",
      });
    }

    const upcomingSplit = splitLines.find((s) => s > i);
    if (upcomingSplit !== undefined) {
      const preSplitHit =
        /\b(?:preProcess|recipes::prep|prep|SMOTE|smote|prcomp)\s*\(/.test(code) ||
        /\bscale\s*\(\s*(?!train|tr_|x_train|X_train)[a-zA-Z_.][\w.$]*/.test(code);
      if (preSplitHit && !/\b(?:train|tr_|training\s*\(|bake\s*\()/i.test(code)) {
        findings.push({
          id: `r-presplit-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "r_presplit_preprocess",
          severity: "CRITICAL",
          title: "R preprocessing/scaling/resampling runs before train/test split (data leakage)",
          snippet: code.slice(0, 160),
          explanation: `Preprocessing at line ${i + 1} executes before dataset splitting at line ${upcomingSplit + 1}, allowing held-out test observations to influence centering, scaling, PCA, or synthetic resampling.`,
        });
      }
    }

    if (/\b(?:DESeq2?|edgeR|limma|topTable|exactTest|glmQLFTest)\b/.test(code)) {
      hasOmicsPkg = true;
    }
    if (/\b(?:padj|p\.adjust|adj\.P\.Val|FDR|qvalue)\b/.test(code)) {
      hasPadj = true;
    }
    if (
      hasOmicsPkg &&
      /\b(?:fdr|padj|adj_?p|sig_?genes?|degs?)\b[^#\n]*(?:pvalue|PValue|P\.Value)\s*</i.test(code) &&
      !/\b(?:padj|FDR|adj\.P\.Val|p\.adjust)\s*</i.test(code)
    ) {
      rawPFilterLine = i + 1;
      rawPFilterSnippet = code.slice(0, 160);
    }

    if (/^\s*for\s*\(/.test(code)) {
      inLoop = true;
      loopStart = i + 1;
      loopSeedLine = -1;
      loopSeedSnippet = "";
      loopHasFit = false;
      braceDepth = (code.match(/\{/g)?.length ?? 0) - (code.match(/\}/g)?.length ?? 0);
    } else if (inLoop) {
      braceDepth += (code.match(/\{/g)?.length ?? 0) - (code.match(/\}/g)?.length ?? 0);
      if (/\bset\.seed\s*\(/.test(code)) {
        loopSeedLine = i + 1;
        loopSeedSnippet = code.slice(0, 160);
      }
      if (/\b(?:lm|glm|t\.test|wilcox\.test|train|randomForest|xgboost|glmnet)\s*\(/.test(code)) {
        loopHasFit = true;
      }
      if (braceDepth <= 0) {
        if (loopSeedLine > 0 && loopHasFit) {
          findings.push({
            id: `r-seed-loop-${file.name}-${loopSeedLine}`,
            file: file.name,
            line: loopSeedLine,
            rule: "r_seed_scan_loop",
            severity: "MEDIUM",
            title: "`set.seed()` reset inside model-fitting loop",
            snippet: loopSeedSnippet,
            explanation: `\`set.seed()\` at line ${loopSeedLine} runs inside the loop started at line ${loopStart} alongside statistical/ML fitting. Verify results are aggregated across all seeds rather than selected from a single run.`,
          });
        }
        inLoop = false;
      }
    }
  }

  if (rawPFilterLine > 0 && !hasPadj) {
    findings.push({
      id: `r-omics-rawp-${file.name}-${rawPFilterLine}`,
      file: file.name,
      line: rawPFilterLine,
      rule: "r_omics_raw_pvalue_as_fdr",
      severity: "HIGH",
      title: "Differential-expression filter uses unadjusted `pvalue` without FDR/padj",
      snippet: rawPFilterSnippet,
      explanation: `Line ${rawPFilterLine} selects significant DEGs/FDR hits using raw unadjusted \`pvalue\`/\`P.Value\` with no \`padj\`/\`p.adjust\`/\`FDR\` adjustment anywhere in the script.`,
    });
  }

  // Multi-line R static checks (isitcredible/research_skills + marcusbuffett/science-audit)
  const cleanR = stripRCommentsPreserveLines(file.content);

  // 1. fixest estimators silently ignore `vcov_fix =`
  const fixestEstRe =
    /(?:fixest::)?\b(feols|feglm|fepois|femlm|fenegbin|feNmlm|feols\.fit|feglm\.fit)\s*\(/g;
  for (const m of cleanR.matchAll(fixestEstRe)) {
    const start = m.index ?? 0;
    const estName = m[1] ?? "feols";
    const [s, e] = rCallSpan(cleanR, start);
    const callText = cleanR.slice(s, e);
    const topArgs = splitRTopArgs(callText);
    if (topArgs.some((a) => /^vcov_fix\s*=/.test(a))) {
      const ln = lineAtPos(cleanR, start);
      findings.push({
        id: `r-fixest-vcov-fix-${file.name}-${ln}`,
        file: file.name,
        line: ln,
        rule: "r_fixest_silent_vcov_fix",
        severity: "HIGH",
        title: `\`vcov_fix\` passed to \`${estName}()\`, which silently ignores it`,
        snippet: callText.replace(/\s+/g, " ").slice(0, 160),
        explanation: `\`fixest::${estName}()\` absorbs \`vcov_fix\` into \`...\` and ignores it (still applying eigen-repair to non-PSD VCOVs). Pass \`vcov_fix\` to \`vcov()\`, \`summary()\`, \`se()\`, \`coeftable()\`, or \`vcov_conley()\` instead (isitcredible/research_skills F14 rule).`,
      });
    }
  }

  // 2. HonestDiD + did::att_gt missing base_period = "universal"
  if (
    /\b(?:HonestDiD|createSensitivityResults(?:_relativeMagnitudes)?|honest_did)\b/.test(
      cleanR,
    )
  ) {
    for (const m of cleanR.matchAll(/(?:did::)?\batt_gt\s*\(/g)) {
      const start = m.index ?? 0;
      const [s, e] = rCallSpan(cleanR, start);
      const callText = cleanR.slice(s, e);
      if (!/\bbase_period\s*=\s*['"]universal['"]/.test(callText)) {
        const ln = lineAtPos(cleanR, start);
        findings.push({
          id: `r-honestdid-base-${file.name}-${ln}`,
          file: file.name,
          line: ln,
          rule: "r_honestdid_did_base_period",
          severity: "HIGH",
          title: "`did::att_gt()` used with `HonestDiD` without `base_period = \"universal\"`",
          snippet: callText.replace(/\s+/g, " ").slice(0, 160),
          explanation:
            "Calling `did::att_gt()` without `base_period = \"universal\"` produces varying pre-treatment base periods (`base_period = \"varying\"` default), which invalidates HonestDiD sensitivity intervals (isitcredible/research_skills F11 rule).",
        });
      }
    }
  }

  // 3. Poisson / fepois on log- or asinh-transformed outcome
  const logVarsR = new Set<string>();
  for (const m of cleanR.matchAll(
    /\b([a-zA-Z.][\w.]*)\s*(?:<-|=)\s*(?:log|log1p|log10|log2|asinh)\s*\(/g,
  )) {
    if (m[1]) logVarsR.add(m[1].toLowerCase());
  }
  const rPoisRe = /(?:fixest::|stats::)?\b(fepois|glm)\s*\(/g;
  for (const m of cleanR.matchAll(rPoisRe)) {
    const start = m.index ?? 0;
    const fnName = m[1] ?? "";
    const [s, e] = rCallSpan(cleanR, start);
    const callText = cleanR.slice(s, e);
    if (
      fnName === "glm" &&
      !/\bfamily\s*=\s*(?:['"]?poisson['"]?|quasipoisson|poisson\s*\()/i.test(callText)
    ) {
      continue;
    }
    const topArgs = splitRTopArgs(callText);
    const formulaArg = topArgs.find((a) => a.includes("~")) ?? "";
    const lhsRaw = formulaArg.split("~")[0]?.replace(/^formula\s*=\s*/i, "").trim() ?? "";
    if (lhsRaw && (R_LOG_OUTCOME_RE.test(lhsRaw) || logVarsR.has(lhsRaw.toLowerCase()))) {
      const ln = lineAtPos(cleanR, start);
      findings.push({
        id: `r-poisson-log-${file.name}-${ln}`,
        file: file.name,
        line: ln,
        rule: "r_poisson_log_outcome",
        severity: "HIGH",
        title: `Poisson estimator (\`${fnName}\`) run on log/asinh-transformed outcome (\`${lhsRaw}\`)`,
        snippet: callText.replace(/\s+/g, " ").slice(0, 160),
        explanation: `Fitting \`${fnName}\` with a Poisson exponential conditional mean on a logged/asinh outcome (\`${lhsRaw}\`) targets E[log(y)|X] rather than E[y|X], breaking percentage interpretation and compounding unit sensitivity (isitcredible/research_skills rule).`,
      });
    }
  }

  // 4. Variadic mean(a, b, c) missing c(...)
  for (const m of cleanR.matchAll(/(?<![\w.$])mean\s*\(/g)) {
    const start = m.index ?? 0;
    const [s, e] = rCallSpan(cleanR, start);
    const callText = cleanR.slice(s, e);
    const rawArgs = splitRTopArgs(callText).filter((a) => !/^(?:na\.rm|trim)\s*=/.test(a));
    if (
      rawArgs.length >= 3 &&
      rawArgs.every((a) => R_VAR_RE.test(a) || /^[+-]?\d+(?:\.\d+)?$/.test(a)) &&
      !rawArgs
        .slice(1)
        .some((a) => /^(?:T|F|TRUE|FALSE|NA|NULL|.*trim.*|na\.rm)$/i.test(a))
    ) {
      const ln = lineAtPos(cleanR, start);
      findings.push({
        id: `r-variadic-mean-${file.name}-${ln}`,
        file: file.name,
        line: ln,
        rule: "r_variadic_mean",
        severity: "CRITICAL",
        title: `R \`mean()\` called with ${rawArgs.length} separate arguments instead of \`c(...)\``,
        snippet: callText.replace(/\s+/g, " ").slice(0, 160),
        explanation: `In R, \`mean(x, trim = 0, na.rm = FALSE, ...)\` averages only the first argument and binds the second argument to \`trim\`, silently ignoring the remaining inputs. Wrap arguments in \`c(...)\` (marcusbuffett/science-audit rule).`,
      });
    }
  }

  // 5. Uncentered R^2 from through-the-origin lm(y ~ 0 + x) or lm(y ~ x - 1)
  const originModels = new Map<string, number>();
  for (const m of cleanR.matchAll(
    /(?:([a-zA-Z.][\w.]*)\s*(?:<-|=(?!=))\s*)?(?:stats::)?\blm\s*\(/g,
  )) {
    const start = m.index ?? 0;
    const modelName = m[1] ?? "";
    const lmStart = cleanR.indexOf("lm", start);
    const [s, e] = rCallSpan(cleanR, lmStart);
    const callText = cleanR.slice(s, e);
    const firstArg = splitRTopArgs(callText)[0] ?? "";
    const ln = lineAtPos(cleanR, start);
    if (isLmThroughOrigin(firstArg)) {
      if (modelName) {
        originModels.set(modelName, ln);
      } else {
        const tail = cleanR.slice(e, e + 60);
        if (/^\s*\)\s*\$\s*(?:adj\.)?r\.squared\b/.test(tail)) {
          findings.push({
            id: `r-origin-r2-${file.name}-${ln}`,
            file: file.name,
            line: ln,
            rule: "r_uncentered_r2_through_origin",
            severity: "HIGH",
            title: "Uncentered `r.squared` extracted from no-intercept `lm()` model",
            snippet: callText.replace(/\s+/g, " ").slice(0, 160),
            explanation:
              "R computes `summary(lm(y ~ 0 + x))$r.squared` using the uncentered sum of squares `sum(y^2)`, artificially inflating R² relative to a model with an intercept (marcusbuffett/science-audit rule).",
          });
        }
      }
    } else if (modelName) {
      originModels.delete(modelName);
    }
  }
  const summaryAliases = new Map<string, number>();
  for (const m of cleanR.matchAll(
    /\b([a-zA-Z.][\w.]*)\s*(?:<-|=(?!=))\s*(?:base::|broom::)?(?:summary|glance)\s*\(\s*([a-zA-Z.][\w.]*)\s*\)/g,
  )) {
    const alias = m[1];
    const src = m[2];
    if (alias && src && originModels.has(src)) {
      summaryAliases.set(alias, originModels.get(src) ?? 1);
    }
  }
  for (const m of cleanR.matchAll(
    /(?:(?:summary|glance)\s*\(\s*([a-zA-Z.][\w.]*)\s*\)|([a-zA-Z.][\w.]*))\s*\$\s*(?:adj\.)?r\.squared\b/g,
  )) {
    const target = m[1] ?? m[2] ?? "";
    const originLine = originModels.get(target) ?? summaryAliases.get(target);
    if (originLine !== undefined) {
      const r2Line = lineAtPos(cleanR, m.index ?? 0);
      if (r2Line >= originLine && r2Line - originLine <= 30) {
        const ctxWindow = lines
          .slice(Math.max(0, originLine - 2), r2Line)
          .join("\n");
        if (!/cent(?:er|re)(?:ed|d)?|standardi[sz]ed|\bscale\s*\(/i.test(ctxWindow)) {
          findings.push({
            id: `r-origin-r2-${file.name}-${r2Line}`,
            file: file.name,
            line: r2Line,
            rule: "r_uncentered_r2_through_origin",
            severity: "HIGH",
            title: "Uncentered `r.squared` extracted from no-intercept `lm()` model",
            snippet: (lines[r2Line - 1] ?? "").trim().slice(0, 160),
            explanation: `Model \`${target}\` (line ${originLine}) drops the intercept (\`0 +\` or \`- 1\`), so \`$r.squared\` at line ${r2Line} uses the uncentered sum of squares \`sum(y^2)\` (marcusbuffett/science-audit rule).`,
          });
        }
      }
    }
  }

  // 6. phyper(overlap, ..., lower.tail = FALSE) without - 1 or + dhyper(...)
  const overlapCountVars = new Set<string>();
  for (const m of cleanR.matchAll(
    /\b([a-zA-Z.][\w.]*)\s*(?:<-|=(?!=))\s*(length\s*\(\s*intersect\s*\([^)]*\)\s*\)|sum\s*\([^)]*&[^)]*\))/g,
  )) {
    if (m[1]) overlapCountVars.add(m[1]);
  }
  for (const m of cleanR.matchAll(/(?:stats::)?\bphyper\s*\(/g)) {
    const start = m.index ?? 0;
    const [s, e] = rCallSpan(cleanR, start);
    const callText = cleanR.slice(s, e);
    const args = splitRTopArgs(callText);
    const lowerTailArg = args.find((a) => /^lower\.tail\s*=/.test(a));
    if (!lowerTailArg || !/^lower\.tail\s*=\s*(?:FALSE|F)\s*$/.test(lowerTailArg)) {
      continue;
    }
    const qNamed = args.find((a) => /^q\s*=/.test(a));
    const kExpr = qNamed ? qNamed.replace(/^q\s*=\s*/, "").trim() : (args[0] ?? "").trim();
    if (!kExpr || /-\s*1\b/.test(kExpr)) continue;
    const isOverlap = overlapCountVars.has(kExpr) || R_OVERLAP_EXPR_RE.test(kExpr);
    if (!isOverlap) continue;
    const escapedK = kExpr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const after = cleanR.slice(e, e + 120);
    const hasDhyperAdd = new RegExp(
      `^\\s*\\+\\s*(?:stats::)?dhyper\\s*\\(\\s*(?:x\\s*=\\s*)?${escapedK}\\s*,`,
    ).test(after);
    if (!hasDhyperAdd) {
      const ln = lineAtPos(cleanR, start);
      findings.push({
        id: `r-phyper-offbyone-${file.name}-${ln}`,
        file: file.name,
        line: ln,
        rule: "r_overlap_pvalue_excludes_observation",
        severity: "CRITICAL",
        title: "`phyper(overlap, ..., lower.tail = FALSE)` excludes the observed overlap (off-by-one)",
        snippet: callText.replace(/\s+/g, " ").slice(0, 160),
        explanation:
          "In R, `phyper(k, ..., lower.tail = FALSE)` computes P(X > k) rather than P(X >= k). Pass `k - 1` or add `dhyper(k, ...)` so the observed overlap is included in the enrichment p-value (marcusbuffett/science-audit rule).",
      });
    }
  }

  return findings;
}
