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

const LOOP_START_RE =
  /^\s*(?:forv(?:a(?:l(?:u(?:e(?:s)?)?)?)?)?|fore(?:a(?:c(?:h)?)?)?|while)\b/i;
const ESTIMATION_CMD_RE =
  /\b(?:reg(?:ress)?|reghdfe|xtreg|areg|ivregress|ivreg2|logit|probit|ologit|mlogit|poisson|ppmlhdfe|nbreg|stcox|ttest|prtest)\b/i;

const STATA_PREFIX_STRIP_RE =
  /^\s*(?:(?:qui(?:e(?:t(?:l(?:y)?)?)?)?|cap(?:t(?:u(?:r(?:e)?)?)?)?|noi(?:s(?:i(?:l(?:y)?)?)?)?)(?:\s*:\s*|\s+))+/i;
const STATA_BY_PREFIX_RE = /^\s*by(?:s(?:o(?:r(?:t)?)?)?)?\s+[^:;{}]+?:\s*/i;

const STATA_DELIMIT_RE =
  /^\s*#d(?:e(?:l(?:i(?:m(?:i(?:t)?)?)?)?)?)?(?:\s+(;|cr))?\s*$/i;
const STATA_RAW_BLOCK_START_RE =
  /^(?:(?:mata|python)\s*:?|input(?:\s+(?!.*[=:])[^;]+)?)(?:\s*;)?$/i;
const STATA_RAW_BLOCK_END_RE = /^\s*end(?:\s*;)?\s*(?:\/\/.*|\/\*.*\*\/\s*)?$/;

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
  /^(?:g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?|egen|replace)\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*)\s*=\s*(?:ln|log|log10|log2|asinh)\s*\(/i;

const STATA_GT_CMD_RE =
  /^(?:g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?|replace|keep|drop|egen)\b[^#\n]*?\bif\s+([a-zA-Z_]\w*)\s*(>=?)\s*(-?\d+(?:\.\d+)?)\b/i;

const STATA_GEN_ASSIGN_RE =
  /^g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?\s+(?:(?:byte|int|long|float|double|str(?:\d+|L))\s+)?([a-zA-Z_]\w*)\s*=\s*(.+)$/i;

const STATA_EGEN_NONMISS_RE =
  /^egen\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*)\s*=\s*(?:count|rownonmiss|rowmiss)\s*\(/i;

const STATA_DUP_TAG_RE =
  /^dup(?:l(?:i(?:c(?:a(?:t(?:e(?:s)?)?)?)?)?)?)?\s+tag\b/i;

const STATA_DUP_TAG_GEN_OPT_RE =
  /\bg(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?\s*\(\s*([a-zA-Z_]\w*)\s*\)/i;

const STATA_CLONEVAR_RE = /^clonevar\s+([a-zA-Z_]\w*)\s*=\s*([a-zA-Z_]\w*)\s*$/i;

const STATA_DATA_LOAD_RE =
  /^(?:clear|use|sysuse|webuse|import|insheet|infile|infix|odbc|fdause)\b/i;

export interface StataLogicalStatement {
  line: number;
  code: string;
}

interface StrippedStataLine {
  text: string;
  hasContinuation: boolean;
}

function stripStataCommandPrefixes(code: string): string {
  let cur = code.trim();
  while (true) {
    const next = cur
      .replace(STATA_PREFIX_STRIP_RE, "")
      .replace(STATA_BY_PREFIX_RE, "")
      .trim();
    if (next === cur) break;
    cur = next;
  }
  return cur;
}

function stripStataCommentsAndRawBlocks(content: string): StrippedStataLine[] {
  const rawLines = content.split(/\r?\n/);
  const result: StrippedStataLine[] = [];
  let blockDepth = 0;
  let inCodeBeforeBlock = false;
  let inRawBlock = false;

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx += 1) {
    const rawLine = rawLines[lineIdx] ?? "";
    if (inRawBlock) {
      result.push({ text: "", hasContinuation: false });
      if (STATA_RAW_BLOCK_END_RE.test(rawLine)) {
        inRawBlock = false;
      }
      continue;
    }

    const startedInBlock = blockDepth > 0;
    let outLine = "";
    let hasContinuation = false;
    let inDoubleQuote = false;
    let compoundDepth = 0;
    let i = 0;
    const len = rawLine.length;

    while (i < len) {
      const ch = rawLine[i] ?? "";
      const next = rawLine[i + 1] ?? "";
      const next2 = rawLine[i + 2] ?? "";

      if (blockDepth > 0) {
        if (ch === "/" && next === "*") {
          blockDepth += 1;
          outLine += "  ";
          i += 2;
        } else if (ch === "*" && next === "/") {
          blockDepth -= 1;
          outLine += "  ";
          i += 2;
        } else {
          outLine += " ";
          i += 1;
        }
        continue;
      }

      if (compoundDepth > 0) {
        if (ch === "`" && next === '"') {
          compoundDepth += 1;
          outLine += ch + next;
          i += 2;
        } else if (ch === '"' && next === "'") {
          compoundDepth -= 1;
          outLine += ch + next;
          i += 2;
        } else {
          outLine += ch;
          i += 1;
        }
        continue;
      }

      if (inDoubleQuote) {
        outLine += ch;
        if (ch === '"') inDoubleQuote = false;
        i += 1;
        continue;
      }

      if (ch === "`" && next === '"') {
        compoundDepth = 1;
        outLine += ch + next;
        i += 2;
        continue;
      }

      if (ch === '"') {
        inDoubleQuote = true;
        outLine += ch;
        i += 1;
        continue;
      }

      if (ch === "/" && next === "*") {
        if (outLine.trim().length > 0) {
          inCodeBeforeBlock = true;
        }
        blockDepth = 1;
        outLine += "  ";
        i += 2;
        continue;
      }

      const prevIsWsOrBoundary =
        i === 0 || /\s/.test(rawLine[i - 1] ?? "") || outLine.endsWith(" ");

      if (ch === "/" && next === "/" && next2 === "/" && prevIsWsOrBoundary) {
        hasContinuation = true;
        break;
      }

      if (ch === "/" && next === "/" && prevIsWsOrBoundary) {
        break;
      }

      outLine += ch;
      i += 1;
    }

    if (blockDepth > 0) {
      if (inCodeBeforeBlock) {
        hasContinuation = true;
      }
    } else {
      inCodeBeforeBlock = false;
    }

    if (!startedInBlock && blockDepth === 0 && !hasContinuation) {
      const trimmed = outLine.trim();
      if (trimmed && !trimmed.startsWith("*")) {
        const strippedCmd = trimmed.replace(STATA_PREFIX_STRIP_RE, "").trim();
        if (STATA_RAW_BLOCK_START_RE.test(strippedCmd)) {
          inRawBlock = true;
          result.push({ text: "", hasContinuation: false });
          continue;
        }
      }
    }

    result.push({ text: outLine, hasContinuation });
  }

  return result;
}

function splitStataSemicolons(line: string): { parts: string[]; endsWithSemi: boolean } {
  const parts: string[] = [];
  let cur = "";
  let inDoubleQuote = false;
  let compoundDepth = 0;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] ?? "";
    const next = line[i + 1] ?? "";

    if (compoundDepth > 0) {
      if (ch === "`" && next === '"') {
        compoundDepth += 1;
        cur += ch + next;
        i += 1;
      } else if (ch === '"' && next === "'") {
        compoundDepth -= 1;
        cur += ch + next;
        i += 1;
      } else {
        cur += ch;
      }
      continue;
    }

    if (inDoubleQuote) {
      cur += ch;
      if (ch === '"') inDoubleQuote = false;
      continue;
    }

    if (ch === "`" && next === '"') {
      compoundDepth = 1;
      cur += ch + next;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inDoubleQuote = true;
      cur += ch;
      continue;
    }

    if (ch === ";") {
      parts.push(cur);
      cur = "";
      continue;
    }

    cur += ch;
  }

  const endsWithSemi = parts.length > 0 && cur.trim() === "";
  if (cur.trim() !== "") {
    parts.push(cur);
  }
  return { parts, endsWithSemi };
}

function endsWithTopLevelOpenBrace(text: string): boolean {
  const trimmed = text.trimEnd();
  if (!trimmed.endsWith("{")) return false;
  if (trimmed.length >= 2 && trimmed[trimmed.length - 2] === "$") return false;
  let inDoubleQuote = false;
  let compoundDepth = 0;
  let parenDepth = 0;
  for (let i = 0; i < trimmed.length - 1; i += 1) {
    const ch = trimmed[i] ?? "";
    const next = trimmed[i + 1] ?? "";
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
    if (inDoubleQuote) {
      if (ch === '"') inDoubleQuote = false;
      continue;
    }
    if (ch === "`" && next === '"') {
      compoundDepth = 1;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
    if (ch === "(" || ch === "[") parenDepth += 1;
    else if (ch === ")" || ch === "]") parenDepth = Math.max(0, parenDepth - 1);
  }
  return !inDoubleQuote && compoundDepth === 0 && parenDepth === 0;
}

export function preprocessStataLineAligned(content: string): string {
  const strippedLines = stripStataCommentsAndRawBlocks(content);
  const out: string[] = Array.from({ length: strippedLines.length }, () => "");
  let delimitSemicolon = false;
  let semiBuf = "";
  let semiStartIdx = -1;

  const flushSemi = (includeSemi: boolean) => {
    const trimmed = semiBuf.trim();
    if (trimmed && semiStartIdx >= 0 && !trimmed.startsWith("*")) {
      const piece = includeSemi ? `${trimmed};` : trimmed;
      const existing = out[semiStartIdx] ?? "";
      out[semiStartIdx] = existing ? `${existing} ${piece}` : piece;
    }
    semiBuf = "";
    semiStartIdx = -1;
  };

  let idx = 0;
  while (idx < strippedLines.length) {
    const entry = strippedLines[idx] ?? { text: "", hasContinuation: false };
    const delimMatch = entry.text.match(STATA_DELIMIT_RE);
    if (delimMatch) {
      if (delimitSemicolon) {
        flushSemi(false);
      }
      const mode = delimMatch[1]?.toLowerCase();
      if (mode === ";") delimitSemicolon = true;
      else if (mode === "cr") delimitSemicolon = false;
      out[idx] = entry.text;
      idx += 1;
      continue;
    }

    if (!delimitSemicolon) {
      const startIdx = idx;
      let acc = entry.text;
      let hasCont = entry.hasContinuation;
      while (hasCont && idx + 1 < strippedLines.length) {
        idx += 1;
        const nextEntry = strippedLines[idx] ?? { text: "", hasContinuation: false };
        acc = `${acc} ${nextEntry.text}`;
        hasCont = nextEntry.hasContinuation;
      }
      out[startIdx] = acc;
      idx += 1;
      continue;
    }

    const { parts, endsWithSemi } = splitStataSemicolons(entry.text);
    if (parts.length === 0) {
      idx += 1;
      continue;
    }

    for (let p = 0; p < parts.length; p += 1) {
      const part = parts[p] ?? "";
      const terminated = p < parts.length - 1 || endsWithSemi;
      if (semiStartIdx < 0 && part.trim() !== "") {
        semiStartIdx = idx;
      }
      semiBuf = semiBuf ? `${semiBuf} ${part}` : part;
      if (terminated) {
        flushSemi(true);
      } else {
        const trimmedBuf = semiBuf.trim();
        if (
          trimmedBuf &&
          !trimmedBuf.startsWith("*") &&
          (trimmedBuf === "}" || endsWithTopLevelOpenBrace(trimmedBuf))
        ) {
          flushSemi(false);
        }
      }
    }
    idx += 1;
  }

  if (delimitSemicolon) {
    flushSemi(false);
  }

  return out.join("\n");
}

export function preprocessStataStatements(content: string): StataLogicalStatement[] {
  const strippedLines = stripStataCommentsAndRawBlocks(content);
  const out: StataLogicalStatement[] = [];
  let delimitSemicolon = false;
  let semiBuf = "";
  let semiStartLine = -1;

  const flushSemi = () => {
    const trimmed = semiBuf.trim();
    if (trimmed && semiStartLine > 0 && !trimmed.startsWith("*")) {
      out.push({ line: semiStartLine, code: trimmed });
    }
    semiBuf = "";
    semiStartLine = -1;
  };

  let idx = 0;
  while (idx < strippedLines.length) {
    const entry = strippedLines[idx] ?? { text: "", hasContinuation: false };
    const delimMatch = entry.text.match(STATA_DELIMIT_RE);
    if (delimMatch) {
      if (delimitSemicolon) {
        flushSemi();
      }
      const mode = delimMatch[1]?.toLowerCase();
      if (mode === ";") delimitSemicolon = true;
      else if (mode === "cr") delimitSemicolon = false;
      idx += 1;
      continue;
    }

    if (!delimitSemicolon) {
      const startLine = idx + 1;
      let acc = entry.text;
      let hasCont = entry.hasContinuation;
      while (hasCont && idx + 1 < strippedLines.length) {
        idx += 1;
        const nextEntry = strippedLines[idx] ?? { text: "", hasContinuation: false };
        acc = `${acc} ${nextEntry.text}`;
        hasCont = nextEntry.hasContinuation;
      }
      idx += 1;
      const trimmed = acc.trim();
      if (!trimmed || trimmed.startsWith("*")) continue;
      out.push({ line: startLine, code: trimmed });
      continue;
    }

    const lineNum = idx + 1;
    const { parts, endsWithSemi } = splitStataSemicolons(entry.text);
    if (parts.length === 0) {
      idx += 1;
      continue;
    }

    for (let p = 0; p < parts.length; p += 1) {
      const part = parts[p] ?? "";
      const terminated = p < parts.length - 1 || endsWithSemi;
      if (semiStartLine < 0 && part.trim() !== "") {
        semiStartLine = lineNum;
      }
      semiBuf = semiBuf ? `${semiBuf} ${part}` : part;
      if (terminated) {
        flushSemi();
      } else {
        const trimmedBuf = semiBuf.trim();
        if (
          trimmedBuf &&
          !trimmedBuf.startsWith("*") &&
          (trimmedBuf === "}" || endsWithTopLevelOpenBrace(trimmedBuf))
        ) {
          flushSemi();
        }
      }
    }
    idx += 1;
  }

  if (delimitSemicolon) {
    flushSemi();
  }

  return out;
}

function stataOptionsAfterComma(code: string): string {
  let depth = 0;
  let inDoubleQuote = false;
  let compoundDepth = 0;
  for (let i = 0; i < code.length; i += 1) {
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
    if (inDoubleQuote) {
      if (ch === '"') inDoubleQuote = false;
      continue;
    }
    if (ch === "`" && next === '"') {
      compoundDepth = 1;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) return code.slice(i + 1);
  }
  return "";
}

function stripStataQuotedStrings(code: string): string {
  let out = "";
  let inDoubleQuote = false;
  let compoundDepth = 0;
  for (let i = 0; i < code.length; i += 1) {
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
    if (inDoubleQuote) {
      if (ch === '"') inDoubleQuote = false;
      continue;
    }
    if (ch === "`" && next === '"') {
      compoundDepth = 1;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
    out += ch;
  }
  return out;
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

function hasTopLevelQualifier(expr: string): boolean {
  const unquoted = stripStataQuotedStrings(expr);
  const flat = stripParenContents(unquoted);
  return /\b(?:if|in)\b/i.test(flat);
}

function splitTopLevelCommas(s: string): string[] {
  const parts: string[] = [];
  let cur = "";
  let depth = 0;
  let inDoubleQuote = false;
  let compoundDepth = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i] ?? "";
    const next = s[i + 1] ?? "";
    if (compoundDepth > 0) {
      if (ch === "`" && next === '"') {
        compoundDepth += 1;
        cur += ch + next;
        i += 1;
      } else if (ch === '"' && next === "'") {
        compoundDepth -= 1;
        cur += ch + next;
        i += 1;
      } else {
        cur += ch;
      }
      continue;
    }
    if (inDoubleQuote) {
      cur += ch;
      if (ch === '"') inDoubleQuote = false;
      continue;
    }
    if (ch === "`" && next === '"') {
      compoundDepth = 1;
      cur += ch + next;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      cur += ch;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") {
      depth += 1;
      cur += ch;
    } else if (ch === ")" || ch === "]" || ch === "}") {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (ch === "," && depth === 0) {
      parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim() !== "") parts.push(cur.trim());
  return parts;
}

function stripOuterParens(expr: string): string {
  let cur = expr.trim();
  while (cur.startsWith("(") && cur.endsWith(")")) {
    let depth = 0;
    let wrapsWhole = true;
    for (let i = 0; i < cur.length; i += 1) {
      const ch = cur[i] ?? "";
      if (ch === "(") depth += 1;
      else if (ch === ")") {
        depth -= 1;
        if (depth === 0 && i < cur.length - 1) {
          wrapsWhole = false;
          break;
        }
      }
    }
    if (!wrapsWhole) break;
    cur = cur.slice(1, -1).trim();
  }
  return cur;
}

function isGuaranteedNonMissingStataExpr(rawExpr: string): boolean {
  const expr = stripOuterParens(rawExpr);
  if (!expr) return false;
  if (expr === "_n" || expr === "_N") return true;
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(expr)) return true;

  const condMatch = expr.match(/^cond\s*\(([\s\S]+)\)$/i);
  if (condMatch?.[1]) {
    const args = splitTopLevelCommas(condMatch[1]);
    if (args.length === 3 || args.length === 4) {
      const trueBranch = args[1] ?? "";
      const falseBranch = args[2] ?? "";
      const missBranch = args[3];
      if (!isGuaranteedNonMissingStataExpr(trueBranch)) return false;
      if (!isGuaranteedNonMissingStataExpr(falseBranch)) return false;
      if (missBranch !== undefined && !isGuaranteedNonMissingStataExpr(missBranch)) {
        return false;
      }
      return true;
    }
    return false;
  }

  let depth = 0;
  const terms: string[] = [];
  let start = 0;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i] ?? "";
    if (ch === "(") depth += 1;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0 && i > 0 && (ch === "+" || ch === "-" || ch === "*")) {
      const before = expr.slice(start, i).trim();
      if (before) {
        terms.push(before);
        start = i + 1;
      }
    }
  }
  if (terms.length > 0) {
    terms.push(expr.slice(start).trim());
    return terms.every((t) => isGuaranteedNonMissingStataExpr(t));
  }

  return false;
}

function extractTopLevelExprBeforeComma(expr: string): string {
  const opts = stataOptionsAfterComma(expr);
  if (!opts) return expr.trim();
  const cut = expr.length - opts.length - 1;
  return expr.slice(0, Math.max(0, cut)).trim();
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
    const cmd = stripStataCommandPrefixes(stmt.code).replace(/;$/, "").trim();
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

  const knownNonMissingVars = new Set<string>();
  const copiedFrom = new Map<string, string>();
  let inSyntheticDataset = false;
  const syntheticColLastRow = new Map<string, number>();

  let inLoop = false;
  let loopBraceDepth = 0;
  let loopStartLine = -1;
  let loopSeedLine = -1;
  let loopHasEst = false;
  let loopSeedSnippet = "";

  for (const stmt of statements) {
    const lineNum = stmt.line;
    const code = stmt.code;
    const cmd = stripStataCommandPrefixes(code).replace(/;$/, "").trim();

    if (/^mer(?:g(?:e)?)?\s+m:m\b/i.test(cmd)) {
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

    const gtMatch = cmd.match(STATA_GT_CMD_RE);
    if (gtMatch?.[1] && gtMatch[2] && gtMatch[3]) {
      const varName = gtMatch[1];
      const varLower = varName.toLowerCase();
      const replaceMissingMatch = cmd.match(
        /^replace\s+([a-zA-Z_]\w*)\s*=\s*\.(?:[a-z])?\s+if\b/i,
      );
      const replaceTargetLower = replaceMissingMatch?.[1]?.toLowerCase();
      const isIdempotentMissingAssign =
        replaceTargetLower !== undefined &&
        (replaceTargetLower === varLower ||
          copiedFrom.get(replaceTargetLower) === varLower);

      const hasGuard =
        isIdempotentMissingAssign ||
        knownNonMissingVars.has(varLower) ||
        new RegExp(`[!~]\\s*(?:mi|missing)\\s*\\(\\s*${varName}\\s*\\)`, "i").test(cmd) ||
        new RegExp(
          `\\b(?:mi|missing)\\s*\\(\\s*${varName}\\s*\\)\\s*(?:==\\s*0|(?:!=|~=)\\s*1)\\b`,
          "i",
        ).test(cmd) ||
        new RegExp(`\\b0\\s*==\\s*(?:mi|missing)\\s*\\(\\s*${varName}\\s*\\)`, "i").test(
          cmd,
        ) ||
        new RegExp(
          `\\binrange\\s*\\(\\s*${varName}\\s*,[^,)]+,\\s*(?!\\.(?:[a-z])?\\s*\\))\\S[^)]*\\)`,
          "i",
        ).test(cmd) ||
        new RegExp(`\\b${varName}\\s*(?:<|!=|~=)\\s*\\.(?:[a-z])?(?!\\d)`, "i").test(
          cmd,
        ) ||
        new RegExp(`(?:^|[^\\w.])\\.(?:[a-z])?\\s*(?:>|!=|~=)\\s*${varName}\\b`, "i").test(
          cmd,
        ) ||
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

    const rowReplace = cmd.match(
      /^replace\s+([a-zA-Z_]\w*)\s*=\s*(-?\d+(?:\.\d+)?|"[^"]*")\s+in\s+(\d+(?:\/\d+)?)\s*$/i,
    );
    if (rowReplace?.[1] && rowReplace[2] && rowReplace[3]) {
      const targetVar = rowReplace[1];
      const rowSpec = rowReplace[3];
      const targetLower = targetVar.toLowerCase();
      const isBenignSetup = /^(?:_?id|row|obs|seq|index|n|k|t|year|period)$/i.test(targetVar);

      let isSequentialSynthetic = false;
      if (!rowSpec.includes("/")) {
        const rowNum = Number(rowSpec);
        const lastRow = syntheticColLastRow.get(targetLower);
        if (lastRow !== undefined && rowNum === lastRow + 1) {
          isSequentialSynthetic = true;
          syntheticColLastRow.set(targetLower, rowNum);
        }
      }

      if (!isBenignSetup && !isSequentialSynthetic) {
        findings.push({
          id: `stata-row-edit-${file.name}-${lineNum}`,
          file: file.name,
          line: lineNum,
          rule: "stata_hardcoded_row_replace",
          severity: "HIGH",
          title: "Hardcoded single-row value override (`replace ... in <row>`)",
          snippet: code.slice(0, 160),
          explanation: `Row-indexed assignment \`replace ${targetVar} = ${rowReplace[2]} in ${rowSpec}\` manually overwrites specific dataset rows by position. Verify this is documented data cleaning rather than an undocumented value edit.`,
        });
      }
    }

    if (/^set\s+obs\s+\d+\b/i.test(cmd)) {
      inSyntheticDataset = true;
    } else if (STATA_DATA_LOAD_RE.test(cmd)) {
      inSyntheticDataset = false;
      knownNonMissingVars.clear();
      copiedFrom.clear();
      syntheticColLastRow.clear();
    } else if (STATA_DUP_TAG_RE.test(cmd)) {
      const opts = stataOptionsAfterComma(cmd);
      const genOpt = opts.match(STATA_DUP_TAG_GEN_OPT_RE);
      if (genOpt?.[1]) {
        knownNonMissingVars.add(genOpt[1].toLowerCase());
      }
    } else if (STATA_EGEN_NONMISS_RE.test(cmd)) {
      const m = cmd.match(STATA_EGEN_NONMISS_RE);
      if (m?.[1] && !hasTopLevelQualifier(extractTopLevelExprBeforeComma(cmd))) {
        knownNonMissingVars.add(m[1].toLowerCase());
      }
    } else if (STATA_CLONEVAR_RE.test(cmd)) {
      const m = cmd.match(STATA_CLONEVAR_RE);
      if (m?.[1] && m[2]) {
        copiedFrom.set(m[1].toLowerCase(), m[2].toLowerCase());
      }
    } else if (STATA_GEN_ASSIGN_RE.test(cmd)) {
      const m = cmd.match(STATA_GEN_ASSIGN_RE);
      if (m?.[1] && m[2]) {
        const varLower = m[1].toLowerCase();
        const rhsRaw = m[2].trim();
        const inOneMatch = rhsRaw.match(/^(.+?)\s+in\s+1\s*$/i);
        if (inOneMatch) {
          syntheticColLastRow.set(varLower, 1);
          knownNonMissingVars.delete(varLower);
          copiedFrom.delete(varLower);
        } else {
          if (inSyntheticDataset && !hasTopLevelQualifier(rhsRaw)) {
            syntheticColLastRow.set(varLower, 0);
          }
          if (!hasTopLevelQualifier(rhsRaw)) {
            if (isGuaranteedNonMissingStataExpr(rhsRaw)) {
              knownNonMissingVars.add(varLower);
            } else {
              knownNonMissingVars.delete(varLower);
            }
            if (/^[a-zA-Z_]\w*$/.test(rhsRaw)) {
              copiedFrom.set(varLower, rhsRaw.toLowerCase());
            } else {
              copiedFrom.delete(varLower);
            }
          } else {
            knownNonMissingVars.delete(varLower);
            copiedFrom.delete(varLower);
          }
        }
      }
    } else if (/^replace\s+([a-zA-Z_]\w*)\s*=\s*(.+)$/i.test(cmd)) {
      const m = cmd.match(/^replace\s+([a-zA-Z_]\w*)\s*=\s*(.+)$/i);
      if (m?.[1] && m[2]) {
        const varLower = m[1].toLowerCase();
        const rhsRaw = m[2].trim();
        const isMissingRhs = /^\.(?:[a-z])?(?:\s|$)/i.test(rhsRaw);
        const exprPart = rhsRaw.replace(/\s+(?:if|in)\b[\s\S]*$/i, "").trim();
        if (isMissingRhs || !isGuaranteedNonMissingStataExpr(exprPart)) {
          knownNonMissingVars.delete(varLower);
        }
        if (!isMissingRhs) {
          copiedFrom.delete(varLower);
        }
        for (const [copyKey, srcVal] of copiedFrom.entries()) {
          if (srcVal === varLower) copiedFrom.delete(copyKey);
        }
      }
    } else if (/^mvdecode\b/i.test(cmd)) {
      const varPart = extractTopLevelExprBeforeComma(cmd)
        .replace(/^mvdecode\s+/i, "")
        .replace(/\s+(?:if|in)\b[\s\S]*$/i, "")
        .trim();
      if (/\b_all\b|\*/i.test(varPart)) {
        knownNonMissingVars.clear();
        copiedFrom.clear();
      } else {
        for (const tok of varPart.split(/\s+/)) {
          const lower = tok.toLowerCase();
          if (lower) {
            knownNonMissingVars.delete(lower);
            copiedFrom.delete(lower);
          }
        }
      }
    } else if (/^drop\s+(?!if\b|in\b)(.+)$/i.test(cmd)) {
      const m = cmd.match(/^drop\s+(.+)$/i);
      if (m?.[1]) {
        if (/\b_all\b|\*/i.test(m[1])) {
          knownNonMissingVars.clear();
          copiedFrom.clear();
          syntheticColLastRow.clear();
        } else {
          for (const tok of m[1].trim().split(/\s+/)) {
            const lower = tok.toLowerCase();
            knownNonMissingVars.delete(lower);
            copiedFrom.delete(lower);
            syntheticColLastRow.delete(lower);
          }
        }
      }
    }

    const upcomingSplit = splitLineNumbers.find((ln) => ln > lineNum);
    if (
      upcomingSplit !== undefined &&
      /\begen\s+\w+\s*=\s*(?:std|mean|sd|median|iqr|pctile)\s*\(/i.test(cmd) &&
      !/\bif\b/i.test(cmd)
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

    const unquotedForBraces = stripStataQuotedStrings(cmd);
    const braceDelta =
      (unquotedForBraces.match(/\{/g)?.length ?? 0) -
      (unquotedForBraces.match(/\}/g)?.length ?? 0);

    if (LOOP_START_RE.test(cmd)) {
      inLoop = true;
      loopStartLine = lineNum;
      loopSeedLine = -1;
      loopHasEst = false;
      loopSeedSnippet = "";
      loopBraceDepth = braceDelta;
      if (/\bset\s+seed\b/i.test(cmd)) {
        loopSeedLine = lineNum;
        loopSeedSnippet = code.slice(0, 160);
      }
      if (ESTIMATION_CMD_RE.test(cmd)) {
        loopHasEst = true;
      }
      if (loopBraceDepth <= 0 && unquotedForBraces.includes("{")) {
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
    } else if (inLoop) {
      loopBraceDepth += braceDelta;
      if (/\bset\s+seed\b/i.test(cmd)) {
        loopSeedLine = lineNum;
        loopSeedSnippet = code.slice(0, 160);
      }
      if (ESTIMATION_CMD_RE.test(cmd)) {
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
