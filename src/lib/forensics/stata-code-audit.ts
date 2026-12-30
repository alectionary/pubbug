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

  findings.push(...auditStataHighRoiPatterns(file.name, statements));

  return findings;
}

/* -------------------------------------------------------------------------- */
/* High-ROI Stata Reproducibility & Silent Data-Corruption Detectors          */
/* -------------------------------------------------------------------------- */

const STATA_EXEC_PREFIX_RE =
  /^\s*(?:(?:quietly|quietl|quiet|quie|qui|capture|captur|captu|capt|cap|noisily|noisil|noisi|nois|noi)(?:\s*:\s*|\s+))+/i;

const STATA_PROGRAM_DEF_RE =
  /^pr(?:ogram)?(?:\s+def(?:ine)?)?\s+(?!drop\b|dir\b|list\b)[a-zA-Z_]\w*/i;

const STATA_ORDER_DEP_EXPR_RE =
  /\b_n\b|\b[a-zA-Z_]\w*\s*\[\s*(?:1|_n\s*[+-]\s*\d+)\s*\]/;

const STATA_SORT_BARRIER_RE =
  /^(?:so(?:rt?)?|gsort|bys(?:o(?:rt?)?)?|use|sysuse|webuse|clear|merge|append|joinby|cross|collapse|contract|preserve|restore|import|insheet|program|end|\})\b/i;

const STATA_STOCHASTIC_CMD_RE =
  /^(?:bootstrap|bstrap|bsample|sample(?!\s*=)|drawnorm|splitsample|permute|simulate)\b/i;

const STATA_STOCHASTIC_FN_RE = /\b(?:runiform|rnormal|uniform)\s*\(/i;

const STATA_INLINE_SEED_OPT_RE = /\b(?:r?seed)\s*\([^)]*\S[^)]*\)/i;

const STATA_LARGE_ID_VAR_RE =
  /^(?:id|.*_id|.*(?:fips|permno|gvkey|cusip|hhid|personid|firmid|individ).*|(?:.*_)?(?:tract|ssn|ein|npi)(?:$|_|id|code|no|num|\d).*|.*(?:census|geo)tract.*)$/i;

function stripStataStrings(s: string): string {
  let out = "";
  let i = 0;
  let compoundDepth = 0;
  let inDouble = false;
  while (i < s.length) {
    const ch = s[i] ?? "";
    const next = s[i + 1] ?? "";
    if (compoundDepth > 0) {
      if (ch === "`" && next === '"') {
        compoundDepth += 1;
        i += 2;
      } else if (ch === '"' && next === "'") {
        compoundDepth -= 1;
        i += 2;
        if (compoundDepth === 0) out += '""';
      } else {
        i += 1;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '"') {
        inDouble = false;
        out += '""';
      }
      i += 1;
      continue;
    }
    if (ch === "`" && next === '"') {
      compoundDepth = 1;
      i += 2;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function stripStataExecPrefixes(code: string): string {
  return code.replace(STATA_EXEC_PREFIX_RE, "").trim().replace(/;$/, "").trim();
}

function splitTopLevelColon(code: string): { prefix: string; body: string } | null {
  let depth = 0;
  let compoundDepth = 0;
  let inDouble = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i] ?? "";
    const next = code[i + 1] ?? "";
    if (compoundDepth > 0) {
      if (ch === "`" && next === '"') {
        compoundDepth += 1;
        i += 1;
      } else if (ch === '"' && next === "'") {
        compoundDepth -= 1;
        i += 1;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "`" && next === '"') {
      compoundDepth = 1;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === ":" && depth === 0) {
      return {
        prefix: code.slice(0, i).trim(),
        body: code.slice(i + 1).trim(),
      };
    }
  }
  return null;
}

function stripTrailingIfInQualifier(rhs: string): string {
  let depth = 0;
  let compoundDepth = 0;
  let inDouble = false;
  for (let i = 0; i < rhs.length; i++) {
    const ch = rhs[i] ?? "";
    const next = rhs[i + 1] ?? "";
    if (compoundDepth > 0) {
      if (ch === "`" && next === '"') {
        compoundDepth += 1;
        i += 1;
      } else if (ch === '"' && next === "'") {
        compoundDepth -= 1;
        i += 1;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "`" && next === '"') {
      compoundDepth = 1;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") {
      depth += 1;
      continue;
    }
    if (ch === ")" || ch === "]" || ch === "}") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth === 0 && /\s/.test(ch)) {
      const rest = rhs.slice(i);
      if (/^\s+(?:if|in)\s+/i.test(rest)) {
        return rhs.slice(0, i).trim();
      }
    }
  }
  return rhs.trim();
}

function hasLargeIntegerMultiplier(expr: string): boolean {
  for (let i = 0; i < expr.length; i++) {
    if (expr[i] !== "*") continue;
    const after = expr.slice(i + 1).replace(/^\s*\(?\s*/, "");
    const afterMatch = after.match(
      /^(?:10\s*\^\s*(\d+)|(\d+(?:\.\d+)?(?:e[+-]?\d+)?))(?!\w)/i,
    );
    if (afterMatch) {
      const val = afterMatch[1]
        ? Math.pow(10, Number(afterMatch[1]))
        : Number(afterMatch[2]);
      if (Number.isFinite(val) && val >= 100000) return true;
    }
    const before = expr.slice(0, i).replace(/\s*\)?\s*$/, "");
    const beforeMatch = before.match(
      /(?:^|[^\w.])(?:10\s*\^\s*(\d+)|(\d+(?:\.\d+)?(?:e[+-]?\d+)?))$/i,
    );
    if (beforeMatch) {
      const val = beforeMatch[1]
        ? Math.pow(10, Number(beforeMatch[1]))
        : Number(beforeMatch[2]);
      if (Number.isFinite(val) && val >= 100000) return true;
    }
  }
  return false;
}

interface ParsedUnstableSort {
  kind: "sort" | "bysort" | "gsort";
  inlineBody: string | null;
}

function parseUnstableSortStatement(cmd: string): ParsedUnstableSort | null {
  const split = splitTopLevelColon(cmd);
  if (split) {
    const { prefix, body } = split;
    if (/^bys(?:o(?:rt?)?)?\s+/i.test(prefix)) {
      const opts = stripParenContents(stataOptionsAfterComma(prefix));
      if (!/\bstable\b/i.test(opts)) {
        return { kind: "bysort", inlineBody: body };
      }
      return null;
    }
    if (/^by\s+/i.test(prefix)) {
      const opts = stripParenContents(stataOptionsAfterComma(prefix));
      if (/\bsort\b/i.test(opts) && !/\bstable\b/i.test(opts)) {
        return { kind: "bysort", inlineBody: body };
      }
      return null;
    }
  }

  if (/^gsort\s+\S/i.test(cmd)) {
    return { kind: "gsort", inlineBody: null };
  }

  if (/^so(?:rt?)?\s+[^=\s]/i.test(cmd)) {
    const opts = stripParenContents(stataOptionsAfterComma(cmd));
    if (!/\bstable\b/i.test(opts)) {
      return { kind: "sort", inlineBody: null };
    }
  }

  return null;
}

function isSortLookaheadBarrier(cmd: string): boolean {
  if (STATA_SORT_BARRIER_RE.test(cmd)) return true;
  if (/^isid\b/i.test(cmd) && /\bsort\b/i.test(stataOptionsAfterComma(cmd))) {
    return true;
  }
  const split = splitTopLevelColon(cmd);
  if (split && /^by\s+/i.test(split.prefix)) {
    const opts = stripParenContents(stataOptionsAfterComma(split.prefix));
    if (/\bsort\b/i.test(opts)) return true;
  }
  return false;
}

function stripOptionalByPrefix(cmd: string): string {
  const split = splitTopLevelColon(cmd);
  if (split && /^by(?:s(?:o(?:rt?)?)?)?\s+/i.test(split.prefix)) {
    return stripStataExecPrefixes(split.body);
  }
  return cmd;
}

function auditStataHighRoiPatterns(
  fileName: string,
  statements: readonly StataLogicalStatement[],
): CodeAuditFinding[] {
  const findings: CodeAuditFinding[] = [];
  let hasSortSeed = false;
  let hasAnySeed = false;
  let hasSetTypeDouble = false;
  let emittedUnseededStochastic = false;
  let inProgramDef = false;

  const cleanedCmds = statements.map((s) => stripStataExecPrefixes(s.code));

  for (let i = 0; i < statements.length; i++) {
    const stmt = statements[i];
    const cmd = cleanedCmds[i];
    if (!stmt || cmd === undefined) continue;
    const lineNum = stmt.line;
    const codeNoStrings = stripStataStrings(cmd);

    if (STATA_PROGRAM_DEF_RE.test(codeNoStrings)) {
      inProgramDef = true;
    } else if (inProgramDef && /^end\b/i.test(codeNoStrings)) {
      inProgramDef = false;
    }

    if (/\bset\s+sortseed\b/i.test(codeNoStrings)) {
      hasSortSeed = true;
      hasAnySeed = true;
    } else if (/\bset\s+seed\b/i.test(codeNoStrings)) {
      hasAnySeed = true;
    }

    if (/^set\s+type\s+double\b/i.test(codeNoStrings)) {
      hasSetTypeDouble = true;
    } else if (/^set\s+type\s+float\b/i.test(codeNoStrings)) {
      hasSetTypeDouble = false;
    }

    // 1. stata_unstable_sort_order_dep
    if (!hasSortSeed) {
      const sortInfo = parseUnstableSortStatement(cmd);
      if (sortInfo) {
        let pairedLine: number | null = null;
        if (
          sortInfo.inlineBody !== null &&
          STATA_ORDER_DEP_EXPR_RE.test(stripStataStrings(sortInfo.inlineBody))
        ) {
          pairedLine = lineNum;
        } else {
          for (let j = i + 1; j <= Math.min(statements.length - 1, i + 2); j++) {
            const nextStmt = statements[j];
            const nextCmd = cleanedCmds[j];
            if (!nextStmt || nextCmd === undefined) continue;
            if (isSortLookaheadBarrier(nextCmd)) break;
            if (STATA_ORDER_DEP_EXPR_RE.test(stripStataStrings(nextCmd))) {
              pairedLine = nextStmt.line;
              break;
            }
          }
        }

        if (pairedLine !== null) {
          const sameStmt = pairedLine === lineNum;
          const sortDesc =
            sortInfo.kind === "gsort"
              ? "`gsort` (which has no `stable` option)"
              : `\`${sortInfo.kind}\` without \`, stable\``;
          const pairedDesc = sameStmt
            ? "an order-dependent expression on the same statement"
            : `an order-dependent expression at line ${pairedLine}`;
          findings.push({
            id: `stata-unstable-sort-${fileName}-${lineNum}`,
            file: fileName,
            line: lineNum,
            rule: "stata_unstable_sort_order_dep",
            severity: "HIGH",
            title: `Unstable Stata \`${sortInfo.kind}\` paired with order-dependent row indexing`,
            snippet: cmd.slice(0, 160),
            explanation: `In Stata, ${sortDesc} breaks ties randomly using \`sortseed\`. Pairing it with ${pairedDesc} (\`_n\` or row subscripting) without \`, stable\` or a prior \`set sortseed\` makes derived values non-deterministic across runs.`,
          });
        }
      }
    }

    // 2. stata_unseeded_stochastic (at most one finding per file)
    if (!emittedUnseededStochastic && !hasAnySeed && !inProgramDef) {
      const innerCmdNoStr = stripStataStrings(stripOptionalByPrefix(cmd));
      const isStochasticCmd = STATA_STOCHASTIC_CMD_RE.test(innerCmdNoStr);
      const isStochasticFn = STATA_STOCHASTIC_FN_RE.test(codeNoStrings);
      if ((isStochasticCmd || isStochasticFn) && !STATA_INLINE_SEED_OPT_RE.test(codeNoStrings)) {
        emittedUnseededStochastic = true;
        findings.push({
          id: `stata-unseeded-stochastic-${fileName}-${lineNum}`,
          file: fileName,
          line: lineNum,
          rule: "stata_unseeded_stochastic",
          severity: "MEDIUM",
          title: "Unseeded Stata stochastic command or random draw",
          snippet: cmd.slice(0, 160),
          explanation: `Stochastic operation at line ${lineNum} runs without a prior \`set seed\` / \`set sortseed\` or an inline \`seed(...)\` option, making random draws or resampling non-reproducible across runs.`,
        });
      }
    }

    // 3. stata_duplicates_drop_force
    const innerCmd = stripOptionalByPrefix(cmd);
    const dupMatch = innerCmd.match(/^duplicates\s+drop\s+([^,]+),/i);
    if (dupMatch?.[1]) {
      const beforeComma = dupMatch[1].trim();
      const hasVarlist =
        beforeComma.length > 0 && !/^(?:if|in)\b/i.test(beforeComma);
      const topOpts = stripParenContents(stataOptionsAfterComma(innerCmd));
      if (hasVarlist && /\bforce\b/i.test(topOpts)) {
        findings.push({
          id: `stata-duplicates-drop-force-${fileName}-${lineNum}`,
          file: fileName,
          line: lineNum,
          rule: "stata_duplicates_drop_force",
          severity: "HIGH",
          title: "`duplicates drop <varlist>, force` discards non-identical rows arbitrarily",
          snippet: cmd.slice(0, 160),
          explanation: `\`duplicates drop\` with a subset variable list (\`${beforeComma.slice(0, 60)}\`) and \`, force\` keeps only the first observation per key in the current sort order and silently discards differing values in all other columns.`,
        });
      }
    }

    // 4. stata_destring_force
    if (/^destr(?:i(?:ng?)?)?\b/i.test(innerCmd)) {
      const topOpts = stripParenContents(stataOptionsAfterComma(innerCmd));
      if (/\bforce\b/i.test(topOpts)) {
        findings.push({
          id: `stata-destring-force-${fileName}-${lineNum}`,
          file: fileName,
          line: lineNum,
          rule: "stata_destring_force",
          severity: "HIGH",
          title: "`destring ..., force` silently coerces non-numeric strings to missing (`.`)",
          snippet: cmd.slice(0, 160),
          explanation:
            "Using `destring` with the `force` option converts every non-numeric string value to missing `.` without raising an error, silently dropping malformed or unexpected values from analysis.",
        });
      }
    }

    // 5. stata_default_float_id
    if (!hasSetTypeDouble) {
      const genMatch = innerCmd.match(
        /^(?:g|ge|gen|gene|gener|genera|generat|generate)\s+([a-zA-Z_]\w*)\s*=\s*(.+)$/i,
      );
      if (genMatch?.[1] && genMatch[2]) {
        const varName = genMatch[1];
        if (STATA_LARGE_ID_VAR_RE.test(varName)) {
          const rhsExpr = stripStataStrings(stripTrailingIfInQualifier(genMatch[2]));
          const usesLargeMult = hasLargeIntegerMultiplier(rhsExpr);
          const usesReal = /\breal\s*\(/i.test(rhsExpr);
          if (usesLargeMult || usesReal) {
            findings.push({
              id: `stata-default-float-id-${fileName}-${lineNum}`,
              file: fileName,
              line: lineNum,
              rule: "stata_default_float_id",
              severity: "MEDIUM",
              title: `Large identifier \`${varName}\` generated as default 32-bit \`float\` (precision loss > 2^24)`,
              snippet: cmd.slice(0, 160),
              explanation: `Stata's \`generate\` defaults to 32-bit \`float\`, which only represents integers exactly up to 16,777,216 (2^24). Constructing identifier \`${varName}\` via ${usesReal ? "`real(...)`" : "large-multiplier arithmetic"} without \`double\` / \`long\` (or \`set type double\`) can silently round distinct IDs into collisions.`,
            });
          }
        }
      }
    }
  }

  return findings;
}
