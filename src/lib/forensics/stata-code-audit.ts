import type { CodeAuditFinding } from "./code-audit";

const STATA_EXT_RE = /\.(?:do|ado)$/i;

export function isStataFile(name: string, content: string): boolean {
  if (STATA_EXT_RE.test(name)) return true;
  if (!name.includes(".")) {
    return /\b(?:reghdfe|xtreg|areg|ivregress|forvalues|egen|splitsample)\b/.test(content);
  }
  return false;
}

const LOOP_START_RE = /^\s*(?:forvalues|foreach|while)\b/i;
const ESTIMATION_CMD_RE =
  /\b(?:reg(?:ress)?|reghdfe|xtreg|areg|ivregress|ivreg2|logit|probit|ologit|mlogit|poisson|nbreg|stcox|ttest|prtest)\b/i;

export function auditStataCodeFile(file: {
  name: string;
  content: string;
}): CodeAuditFinding[] {
  if (!isStataFile(file.name, file.content)) return [];
  const findings: CodeAuditFinding[] = [];
  const lines = file.content.split(/\r?\n/);

  const splitLineIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] ?? "").trim();
    if (!line || line.startsWith("*") || line.startsWith("//")) continue;
    if (/\b(?:splitsample|runiform\s*\()\b/i.test(line)) {
      splitLineIndices.push(i);
    }
  }

  let inLoop = false;
  let loopBraceDepth = 0;
  let loopStartLine = -1;
  let loopSeedLine = -1;
  let loopHasEst = false;
  let loopSeedSnippet = "";

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i] ?? "";
    const code = rawLine.replace(/\/\/.*$/, "").trim();
    if (!code || code.startsWith("*") || code.startsWith("/*")) continue;

    // 1. Stata missing-as-infinity trap: `if x > 0` without `< .` or `!missing(x)`
    const gtMatch = code.match(
      /\b(?:gen(?:erate)?|replace|keep|drop|egen)\b[^#\n]*?\bif\s+([a-zA-Z_]\w*)\s*(>=?)\s*(-?\d+(?:\.\d+)?)\b(?!\s*&\s*(?:!?\s*(?:mi|missing)\s*\(\s*\1\s*\)|\1\s*(?:<|!=|~=)\s*\.))/i,
    );
    if (gtMatch?.[1] && gtMatch[2] && gtMatch[3]) {
      const varName = gtMatch[1];
      const hasGuard =
        new RegExp(`!\\s*(?:mi|missing)\\s*\\(\\s*${varName}\\s*\\)`, "i").test(code) ||
        new RegExp(`\\b${varName}\\s*(?:<|!=|~=)\\s*\\.`, "i").test(code) ||
        /\b(?:_n|_N|_merge|year|month|day|count|obs|id)\b/i.test(varName);
      if (!hasGuard) {
        findings.push({
          id: `stata-missing-gt-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "stata_missing_gt_trap",
          severity: "HIGH",
          title: "Stata numeric `>` / `>=` comparison includes missing values (`.` = +∞)",
          snippet: code.slice(0, 160),
          explanation: `In Stata, numeric missing values (\`.\`, \`.a\`–\`.z\`) evaluate as +∞. The condition \`if ${varName} ${gtMatch[2]} ${gtMatch[3]}\` matches missing observations unless guarded with \`& !missing(${varName})\` or \`& ${varName} < .\`.`,
        });
      }
    }

    // 2. Hardcoded single-row data edit: `replace var = literal in 42`
    const rowReplace = code.match(
      /^\s*replace\s+([a-zA-Z_]\w*)\s*=\s*(-?\d+(?:\.\d+)?|"[^"]*")\s+in\s+(\d+(?:\/\d+)?)\s*$/i,
    );
    if (rowReplace?.[1] && rowReplace[2] && rowReplace[3]) {
      const targetVar = rowReplace[1];
      const isBenignSetup = /^(?:_?id|row|obs|seq|index|n|k|t|year|period)$/i.test(targetVar);
      if (!isBenignSetup) {
        findings.push({
          id: `stata-row-edit-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "stata_hardcoded_row_replace",
          severity: "HIGH",
          title: "Hardcoded single-row value override (`replace ... in <row>`)",
          snippet: code.slice(0, 160),
          explanation: `Row-indexed assignment \`replace ${targetVar} = ${rowReplace[2]} in ${rowReplace[3]}\` manually overwrites specific dataset rows by position. Verify this is documented data cleaning rather than an undocumented value edit.`,
        });
      }
    }

    // 3. Full-sample `egen std()/mean()` before train/test split
    const upcomingSplit = splitLineIndices.find((idx) => idx > i);
    if (
      upcomingSplit !== undefined &&
      /\begen\s+\w+\s*=\s*(?:std|mean|sd|median|iqr|pctile)\s*\(/i.test(code) &&
      !/\bif\b/i.test(code)
    ) {
      findings.push({
        id: `stata-presplit-egen-${file.name}-${i + 1}`,
        file: file.name,
        line: i + 1,
        rule: "stata_presplit_egen",
        severity: "CRITICAL",
        title: "Full-sample `egen` normalization/aggregation before data split",
        snippet: code.slice(0, 160),
        explanation: `Unguarded \`egen\` transformation at line ${i + 1} runs before sample splitting at line ${upcomingSplit + 1}, leaking held-out test distribution statistics into training features.`,
      });
    }

    // 4. `set seed` inside a loop containing estimation commands
    if (LOOP_START_RE.test(code)) {
      inLoop = true;
      loopStartLine = i + 1;
      loopSeedLine = -1;
      loopHasEst = false;
      loopSeedSnippet = "";
      loopBraceDepth = (code.match(/\{/g)?.length ?? 0) - (code.match(/\}/g)?.length ?? 0);
    } else if (inLoop) {
      loopBraceDepth += (code.match(/\{/g)?.length ?? 0) - (code.match(/\}/g)?.length ?? 0);
      if (/\bset\s+seed\b/i.test(code)) {
        loopSeedLine = i + 1;
        loopSeedSnippet = code.slice(0, 160);
      }
      if (ESTIMATION_CMD_RE.test(code)) {
        loopHasEst = true;
      }
      if (loopBraceDepth <= 0) {
        if (loopSeedLine > 0 && loopHasEst) {
          findings.push({
            id: `stata-seed-loop-${file.name}-${loopSeedLine}`,
            file: file.name,
            line: loopSeedLine,
            rule: "stata_seed_loop",
            severity: "MEDIUM",
            title: "`set seed` varied inside estimation loop (check for seed sensitivity)",
            snippet: loopSeedSnippet,
            explanation: `\`set seed\` at line ${loopSeedLine} runs inside the loop started at line ${loopStartLine} alongside estimation commands. Confirm whether the loop is a documented Monte Carlo / robustness sweep (e.g. specification curve) rather than cherry-picking a single seed.`,
          });
        }
        inLoop = false;
      }
    }
  }

  return findings;
}
