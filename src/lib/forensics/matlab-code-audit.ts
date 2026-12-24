import type { CodeAuditFinding } from "./code-audit";

const MATLAB_EXT_RE = /\.m$/i;

export function isMatlabFile(name: string, content: string): boolean {
  if (MATLAB_EXT_RE.test(name)) {
    // Avoid Objective-C .m files
    if (/@interface\b|@implementation\b|#import\s+</.test(content)) return false;
    return true;
  }
  if (!name.includes(".")) {
    return /\b(?:cvpartition|fitcsvm|fitcdiscr|rankfeatures|filtfilt)\s*\(/.test(content);
  }
  return false;
}

export function auditMatlabCodeFile(file: {
  name: string;
  content: string;
}): CodeAuditFinding[] {
  if (!isMatlabFile(file.name, file.content)) return [];
  const findings: CodeAuditFinding[] = [];
  const lines = file.content.split(/\r?\n/);

  const splitLines: number[] = [];
  const pSelectVars = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const code = (lines[i] ?? "").replace(/%.*$/, "").trim();
    if (!code) continue;
    if (/\b(?:cvpartition|crossvalind|dividerand)\s*\(/.test(code)) {
      splitLines.push(i);
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const code = (lines[i] ?? "").replace(/%.*$/, "").trim();
    if (!code) continue;

    const upcomingSplit = splitLines.find((s) => s > i);

    // 1. Pre-split preprocessing / feature selection before cvpartition
    if (upcomingSplit !== undefined) {
      if (
        /\b(?:zscore|normalize|pca|mapminmax|mapstd|rankfeatures|fscmrmr|fscchi2|relieff)\s*\(/.test(
          code,
        ) &&
        !/\b(?:train|trIdx|training)\b/i.test(code)
      ) {
        findings.push({
          id: `matlab-presplit-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "matlab_presplit_preprocess",
          severity: "CRITICAL",
          title: "MATLAB preprocessing/feature-selection before `cvpartition` (data leakage)",
          snippet: code.slice(0, 160),
          explanation: `Normalization, PCA, or supervised feature ranking at line ${i + 1} runs before cross-validation partitioning at line ${upcomingSplit + 1}, leaking test-fold information into training features.`,
        });
      }

      // 2. Non-causal zero-phase `filtfilt` across full signal before split
      if (/\bfiltfilt\s*\(/.test(code) && !/\b(?:train|epoch|trial)\b/i.test(code)) {
        findings.push({
          id: `matlab-filtfilt-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "matlab_presplit_filtfilt",
          severity: "HIGH",
          title: "Non-causal `filtfilt` applied before train/test split",
          snippet: code.slice(0, 160),
          explanation: `Zero-phase bidirectional filtering (\`filtfilt\`) at line ${i + 1} runs before splitting at line ${upcomingSplit + 1}. On contiguous time-series/EEG recordings, bidirectional filtering leaks future test-segment waveform information across split boundaries.`,
        });
      }
    }

    // 3. Circular ROI / voxel / channel selection ("double-dipping") before classifier fit
    const selMatch = code.match(
      /^([a-zA-Z]\w*)\s*=\s*(?:find\s*\()?\s*(?:p|pval|pvals|p_val|p_values)\s*<\s*0?\.\d+/i,
    );
    if (selMatch?.[1]) {
      pSelectVars.add(selMatch[1]);
    }
    if (
      pSelectVars.size > 0 &&
      /\b(?:fitcsvm|fitcdiscr|fitcknn|fitclinear|fitcnb|fitcensemble|crossval)\s*\(/.test(code)
    ) {
      for (const sv of pSelectVars) {
        if (new RegExp(`\\b${sv}\\b`).test(code)) {
          findings.push({
            id: `matlab-double-dip-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "matlab_circular_roi_selection",
            severity: "CRITICAL",
            title: "Circular p-value feature/ROI selection passed to classifier (double-dipping)",
            snippet: code.slice(0, 160),
            explanation: `Indices \`${sv}\` were selected using a whole-dataset p-value threshold and passed directly into classification/cross-validation at line ${i + 1}. Supervised feature/ROI selection must occur strictly inside each training fold.`,
          });
          break;
        }
      }
    }
  }

  return findings;
}
