import type { CodeAuditFinding } from "./code-audit";

const R_EXT_RE = /\.(?:r|rmd|qmd)$/i;

export function isRGeneralFile(name: string, content: string): boolean {
  if (R_EXT_RE.test(name)) return true;
  if (!name.includes(".")) {
    return /\b(?:initial_split|createDataPartition|preProcess|DESeq2?|as\.factor|p\.adjust)\s*\(/.test(
      content,
    );
  }
  return false;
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

    // 1. Classic R factor-to-numeric coercion bug: as.numeric(factor_var) without as.character()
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

    // 2. Pre-split preprocessing / scaling / SMOTE leakage in caret / tidymodels / base R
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

    // 3. Omics DESeq2/edgeR raw p-value mislabeled/filtered as FDR/padj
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

    // 4. `set.seed()` inside model-fitting loop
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

  return findings;
}
