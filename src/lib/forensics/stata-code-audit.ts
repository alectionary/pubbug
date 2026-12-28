import type { CodeAuditFinding } from "./code-audit";

const STATA_EXT_RE = /\.(?:do|ado)$/i;

export function isStataFile(name: string, content: string): boolean {
  if (STATA_EXT_RE.test(name)) return true;
  if (!name.includes(".")) {
    return /\b(?:reghdfe|xtreg|areg|ivregress|forvalues|egen|splitsample|ppmlhdfe|csdid|honestdid)\b/.test(
      content,
    );
  }
  return false;
}

const LOOP_START_RE = /^\s*(?:forvalues|foreach|while)\b/i;
const ESTIMATION_CMD_RE =
  /\b(?:reg(?:ress)?|reghdfe|xtreg|areg|ivregress|ivreg2|logit|probit|ologit|mlogit|poisson|ppmlhdfe|nbreg|stcox|ttest|prtest)\b/i;

const STATA_PREFIX_STRIP_RE =
  /^\s*(?:(?:quietly|qui|capture|cap|noisily|noi)\s+)*/i;

const STATA_ID_KEY_SET = new Set([
  "prolificpid",
  "workerid",
  "mturkid",
  "participantid",
  "participant",
  "subjectid",
  "subject",
  "respondentid",
  "respondent",
  "pid",
  "id",
  "responseid",
  "userid",
  "unitid",
  "caseid",
  "recordid",
  "studentid",
  "personid",
  "subjid",
  "subj",
  "participantnumber",
  "participantno",
]);

const STATA_LOG_OUTCOME_RE =
  /^(?:ln|log|log1p|log10|log2|asinh|ihs)(?:_|\d|[A-Z])|_(?:ln|log|log1p|asinh|ihs)(?:$|_)/i;

const STATA_LOG_ASSIGN_RE =
  /^(?:gen(?:erate)?|egen|replace)\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*)\s*=\s*(?:ln|log|log10|log2|asinh)\s*\(/i;

interface StataLogicalStatement {
  line: number;
  code: string;
}

/**
 * Preprocess Stata source: strip multi-line block comments (slash-star ... star-slash),
 * single-line star and // comments, and join /// line continuations while preserving
 * 1-based starting line numbers of every logical statement.
 */
export function preprocessStataStatements(content: string): StataLogicalStatement[] {
  let stripped = "";
  let i = 0;
  const n = content.length;
  let inQuote = false;
  let inBlockComment = false;

  while (i < n) {
    const ch = content[i] ?? "";
    const next = content[i + 1] ?? "";
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        stripped += "  ";
        i += 2;
      } else {
        stripped += ch === "\n" ? "\n" : " ";
        i += 1;
      }
      continue;
    }
    if (inQuote) {
      stripped += ch;
      if (ch === '"' || ch === "\n") inQuote = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuote = true;
      stripped += ch;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      stripped += "  ";
      i += 2;
      continue;
    }
    stripped += ch;
    i += 1;
  }

  const rawLines = stripped.split(/\r?\n/);
  const out: StataLogicalStatement[] = [];
  let idx = 0;
  while (idx < rawLines.length) {
    const startLine = idx + 1;
    let acc = rawLines[idx] ?? "";
    while (idx + 1 < rawLines.length) {
      const contIdx = acc.indexOf("///");
      if (contIdx >= 0) {
        acc = acc.slice(0, contIdx) + " " + (rawLines[idx + 1] ?? "");
        idx += 1;
      } else {
        break;
      }
    }
    idx += 1;
    const trimmed = acc.trim();
    if (!trimmed || trimmed.startsWith("*") || trimmed.startsWith("//")) continue;
    const code = trimmed.replace(/(?:^|\s)\/\/.*$/, "").trim();
    if (!code) continue;
    out.push({ line: startLine, code });
  }
  return out;
}

function stataOptionsAfterComma(code: string): string {
  let depth = 0;
  let inQuote = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i] ?? "";
    if (inQuote) {
      if (ch === '"') inQuote = false;
      continue;
    }
    if (ch === '"') {
      inQuote = true;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) return code.slice(i + 1);
  }
  return "";
}

function stripParenContents(s: string): string {
  let cur = s;
  let prev = "";
  while (prev !== cur) {
    prev = cur;
    cur = cur.replace(/\([^()]*\)/g, "()");
  }
  return cur;
}

export function auditStataCodeFile(file: {
  name: string;
  content: string;
}): CodeAuditFinding[] {
  if (!isStataFile(file.name, file.content)) return [];
  const findings: CodeAuditFinding[] = [];
  const statements = preprocessStataStatements(file.content);

  const splitLineNumbers: number[] = [];
  const logTransformedVars = new Set<string>();
  const honestdidCalls: StataLogicalStatement[] = [];
  const csdidCalls: StataLogicalStatement[] = [];

  for (const stmt of statements) {
    const cmd = stmt.code.replace(STATA_PREFIX_STRIP_RE, "").trim().replace(/;$/, "");
    if (/\b(?:splitsample|runiform\s*\()\b/i.test(cmd)) {
      splitLineNumbers.push(stmt.line);
    }
    const logAssign = cmd.match(STATA_LOG_ASSIGN_RE);
    if (logAssign?.[1]) {
      logTransformedVars.add(logAssign[1].toLowerCase());
    }
    if (/^honestdid\b/i.test(cmd)) {
      honestdidCalls.push({ line: stmt.line, code: cmd });
    }
    if (/^csdid\b/i.test(cmd)) {
      csdidCalls.push({ line: stmt.line, code: cmd });
    }
  }

  for (const hd of honestdidCalls) {
    if (/\b(?:pre|post)\s*\(\s*-/i.test(hd.code)) {
      findings.push({
        id: `stata-honestdid-neg-${file.name}-${hd.line}`,
        file: file.name,
        line: hd.line,
        rule: "stata_honestdid_negative_index",
        severity: "CRITICAL",
        title: "`honestdid` `pre()`/`post()` passed negative event times instead of positive `e(b)` indices",
        snippet: hd.code.slice(0, 160),
        explanation:
          "Stata `honestdid` expects positive 1-based coefficient positions in `e(b)` for `pre()` and `post()` rather than negative event-time offsets (isitcredible/research_skills F11 rule).",
      });
    }
  }

  if (honestdidCalls.length > 0) {
    for (const cs of csdidCalls) {
      const rawOpts = stataOptionsAfterComma(cs.code);
      const topOpts = stripParenContents(rawOpts);
      const hasUniversal =
        /\blong2\b/i.test(topOpts) ||
        /\bbase_period\s*\(\s*universal\s*\)/i.test(rawOpts);
      if (!hasUniversal) {
        findings.push({
          id: `stata-honestdid-csdid-base-${file.name}-${cs.line}`,
          file: file.name,
          line: cs.line,
          rule: "stata_honestdid_csdid_base_period",
          severity: "HIGH",
          title: "`csdid` paired with `honestdid` without `base_period(universal)` / `long2`",
          snippet: cs.code.slice(0, 160),
          explanation:
            "When feeding `csdid` event-study estimates into `honestdid`, omitting `base_period(universal)` (csdid >= 2.0) or `long2` (csdid 1.8x) mixes varying pre-treatment base periods and invalidates HonestDiD parallel-trends sensitivity bounds (isitcredible/research_skills F11 rule).",
        });
      }
    }
  }

  let inLoop = false;
  let loopBraceDepth = 0;
  let loopStartLine = -1;
  let loopSeedLine = -1;
  let loopHasEst = false;
  let loopSeedSnippet = "";

  for (const stmt of statements) {
    const lineNum = stmt.line;
    const code = stmt.code;
    const cmd = code.replace(STATA_PREFIX_STRIP_RE, "").trim().replace(/;$/, "");

    if (/^merge\s+m:m\b/i.test(cmd)) {
      findings.push({
        id: `stata-merge-mm-${file.name}-${lineNum}`,
        file: file.name,
        line: lineNum,
        rule: "stata_merge_mm",
        severity: "CRITICAL",
        title: "Stata many-to-many merge (`merge m:m`) pairs repeated keys by row order",
        snippet: cmd.slice(0, 160),
        explanation:
          "Stata's `merge m:m` matches repeated keys sequentially by observation order rather than taking a relational join (`joinby` or `merge 1:m`/`m:1`), silently corrupting datasets (marcusbuffett/science-audit rule).",
      });
    }

    const dropIfMatch = cmd.match(/^drop\s+if\s+(.+)$/i);
    if (dropIfMatch?.[1]) {
      const cond = dropIfMatch[1].trim();
      const idPairs: Array<[string, string]> = [];
      const inlistMatch = cond.match(
        /^inlist\s*\(\s*([a-zA-Z_]\w*)\s*,\s*((?:(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)|"\d+")\s*,\s*)+(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)|"\d+"))\s*\)$/i,
      );
      if (inlistMatch?.[1] && inlistMatch[2]) {
        const varName = inlistMatch[1];
        for (const lit of inlistMatch[2].split(",")) {
          idPairs.push([varName, lit.trim()]);
        }
      } else if (cond.includes("|")) {
        const parts = cond.split("|");
        let allMatched = true;
        for (const part of parts) {
          const eqM = part.match(
            /^\s*\(?\s*([a-zA-Z_]\w*)\s*==\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)|"\d+")\s*\)?\s*$/,
          );
          if (!eqM?.[1] || !eqM[2]) {
            allMatched = false;
            break;
          }
          idPairs.push([eqM[1], eqM[2]]);
        }
        if (!allMatched) idPairs.length = 0;
      }
      if (idPairs.length >= 3) {
        const vars = new Set(idPairs.map(([v]) => v));
        const varName = idPairs[0]?.[0] ?? "";
        const normKey = varName.toLowerCase().replace(/[^a-z0-9]/g, "");
        const distinctIds = new Set(
          idPairs.map(([, val]) => (val.startsWith('"') ? val : String(Number(val)))),
        );
        if (
          vars.size === 1 &&
          distinctIds.size >= 3 &&
          (STATA_ID_KEY_SET.has(normKey) || /(?:_id|ID|_code|_pid)$/.test(varName))
        ) {
          findings.push({
            id: `stata-hardcoded-drops-${file.name}-${lineNum}`,
            file: file.name,
            line: lineNum,
            rule: "stata_hardcoded_id_drops",
            severity: "HIGH",
            title: `Hardcoded drop of ${distinctIds.size} specific unit IDs (\`${varName}\`)`,
            snippet: cmd.slice(0, 160),
            explanation: `Statement drops ${distinctIds.size} hardcoded identifier values on \`${varName}\`. Verify these exclusions are pre-registered/documented rather than undocumented outlier removal (marcusbuffett/science-audit rule).`,
          });
        }
      }
    }

    const poisMatch = cmd.match(/^(?:ppmlhdfe|poisson)\s+([a-zA-Z_]\w*)\b/i);
    if (poisMatch?.[1]) {
      const outcome = poisMatch[1];
      if (
        STATA_LOG_OUTCOME_RE.test(outcome) ||
        logTransformedVars.has(outcome.toLowerCase())
      ) {
        findings.push({
          id: `stata-poisson-log-${file.name}-${lineNum}`,
          file: file.name,
          line: lineNum,
          rule: "stata_poisson_log_outcome",
          severity: "HIGH",
          title: `Poisson / PPML estimated on log- or IHS-transformed outcome (\`${outcome}\`)`,
          snippet: cmd.slice(0, 160),
          explanation: `Estimating \`ppmlhdfe\`/\`poisson\` on a log/ln/asinh/IHS-transformed dependent variable (\`${outcome}\`) applies an exponential conditional mean to a logged outcome instead of untransformed levels, breaking percentage interpretation and compounding unit sensitivity (isitcredible/research_skills rule).`,
        });
      }
    }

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
          id: `stata-missing-gt-${file.name}-${lineNum}`,
          file: file.name,
          line: lineNum,
          rule: "stata_missing_gt_trap",
          severity: "HIGH",
          title: "Stata numeric `>` / `>=` comparison includes missing values (`.` = +∞)",
          snippet: code.slice(0, 160),
          explanation: `In Stata, numeric missing values (\`.\`, \`.a\`–\`.z\`) evaluate as +∞. The condition \`if ${varName} ${gtMatch[2]} ${gtMatch[3]}\` matches missing observations unless guarded with \`& !missing(${varName})\` or \`& ${varName} < .\`.`,
        });
      }
    }

    const rowReplace = code.match(
      /^\s*replace\s+([a-zA-Z_]\w*)\s*=\s*(-?\d+(?:\.\d+)?|"[^"]*")\s+in\s+(\d+(?:\/\d+)?)\s*$/i,
    );
    if (rowReplace?.[1] && rowReplace[2] && rowReplace[3]) {
      const targetVar = rowReplace[1];
      const isBenignSetup = /^(?:_?id|row|obs|seq|index|n|k|t|year|period)$/i.test(targetVar);
      if (!isBenignSetup) {
        findings.push({
          id: `stata-row-edit-${file.name}-${lineNum}`,
          file: file.name,
          line: lineNum,
          rule: "stata_hardcoded_row_replace",
          severity: "HIGH",
          title: "Hardcoded single-row value override (`replace ... in <row>`)",
          snippet: code.slice(0, 160),
          explanation: `Row-indexed assignment \`replace ${targetVar} = ${rowReplace[2]} in ${rowReplace[3]}\` manually overwrites specific dataset rows by position. Verify this is documented data cleaning rather than an undocumented value edit.`,
        });
      }
    }

    const upcomingSplit = splitLineNumbers.find((ln) => ln > lineNum);
    if (
      upcomingSplit !== undefined &&
      /\begen\s+\w+\s*=\s*(?:std|mean|sd|median|iqr|pctile)\s*\(/i.test(code) &&
      !/\bif\b/i.test(code)
    ) {
      findings.push({
        id: `stata-presplit-egen-${file.name}-${lineNum}`,
        file: file.name,
        line: lineNum,
        rule: "stata_presplit_egen",
        severity: "CRITICAL",
        title: "Full-sample `egen` normalization/aggregation before data split",
        snippet: code.slice(0, 160),
        explanation: `Unguarded \`egen\` transformation at line ${lineNum} runs before sample splitting at line ${upcomingSplit}, leaking held-out test distribution statistics into training features.`,
      });
    }

    if (LOOP_START_RE.test(code)) {
      inLoop = true;
      loopStartLine = lineNum;
      loopSeedLine = -1;
      loopHasEst = false;
      loopSeedSnippet = "";
      loopBraceDepth = (code.match(/\{/g)?.length ?? 0) - (code.match(/\}/g)?.length ?? 0);
    } else if (inLoop) {
      loopBraceDepth += (code.match(/\{/g)?.length ?? 0) - (code.match(/\}/g)?.length ?? 0);
      if (/\bset\s+seed\b/i.test(code)) {
        loopSeedLine = lineNum;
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
