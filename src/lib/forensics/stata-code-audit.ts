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
  /^g?egen\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*)\s*=\s*(?:count|rownonmiss|rowmiss)\s*\(/i;

const STATA_EGEN_ROWTOTAL_RE =
  /^g?egen\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*)\s*=\s*(?:rowtotal|total|sum)\s*\(/i;

const STATA_MISSING_PROPAGATING_FN_SET = new Set([
  "ln",
  "log",
  "log10",
  "log2",
  "sqrt",
  "exp",
  "abs",
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "asinh",
  "sinh",
  "cosh",
  "tanh",
  "round",
  "floor",
  "ceil",
  "int",
  "trunc",
]);

function exprPropagatesVarMissing(rawRhs: string, varName: string): boolean {
  const rhs = rawRhs.trim();
  if (!rhs) return false;
  if (!new RegExp(`\\b${varName}\\b`, "i").test(rhs)) return false;
  if (/[=<>!&|~?:"']/.test(rhs)) return false;
  for (const m of rhs.matchAll(/\b([a-zA-Z_]\w*)\s*\(/g)) {
    const fn = m[1]?.toLowerCase() ?? "";
    if (!STATA_MISSING_PROPAGATING_FN_SET.has(fn)) return false;
  }
  return /^[a-zA-Z0-9_.\s()+\-*/^,]+$/.test(rhs);
}

function extractPureArithVarDeps(rawExpr: string): Set<string> | null {
  const expr = rawExpr.trim();
  if (!expr) return null;
  if (/[a-zA-Z_]\w*\s*\(/.test(expr)) return null;
  if (!/[+\-*/]/.test(expr)) return null;
  if (!/^[a-zA-Z0-9_.\s()+\-*/]+$/.test(expr)) return null;
  const deps = new Set<string>();
  for (const m of expr.matchAll(/\b([a-zA-Z_]\w*)\b/g)) {
    if (m[1]) deps.add(m[1].toLowerCase());
  }
  return deps.size > 0 ? deps : null;
}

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

function isGuaranteedNonMissingStataExpr(
  rawExpr: string,
  knownNonMissingVars?: ReadonlySet<string>,
  knownNumericLocals?: ReadonlySet<string>,
): boolean {
  const expr = stripOuterParens(rawExpr);
  if (!expr) return false;
  if (expr === "_n" || expr === "_N") return true;
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(expr)) return true;
  if (
    knownNonMissingVars &&
    /^[a-zA-Z_]\w*$/.test(expr) &&
    knownNonMissingVars.has(expr.toLowerCase())
  ) {
    return true;
  }
  const localRef = expr.match(/^`([a-zA-Z_]\w*)'$/);
  if (localRef?.[1] && knownNumericLocals?.has(localRef[1].toLowerCase())) {
    return true;
  }
  if (/^(?:tm|td|tq|tw|th)\s*\([^)]+\)$/i.test(expr)) return true;
  if (/^e\s*\(\s*sample\s*\)$/i.test(expr)) return true;
  if (/^(?:sum|strlen|ustrlen|length|wordcount|runiform|rnormal|uniform)\s*\(/i.test(expr)) {
    return true;
  }
  const fnM = expr.match(/^(?:ym|yq|yh|yw|mdy|round|floor|ceil|int|abs|min|max)\s*\(([\s\S]+)\)$/i);
  if (fnM?.[1]) {
    const fArgs = splitTopLevelCommas(fnM[1]);
    if (
      fArgs.length > 0 &&
      fArgs.every((a) => isGuaranteedNonMissingStataExpr(a, knownNonMissingVars, knownNumericLocals))
    ) {
      return true;
    }
  }

  const condMatch = expr.match(/^cond\s*\(([\s\S]+)\)$/i);
  if (condMatch?.[1]) {
    const args = splitTopLevelCommas(condMatch[1]);
    if (args.length === 3 || args.length === 4) {
      const trueBranch = args[1] ?? "";
      const falseBranch = args[2] ?? "";
      const missBranch = args[3];
      if (!isGuaranteedNonMissingStataExpr(trueBranch, knownNonMissingVars, knownNumericLocals)) {
        return false;
      }
      if (!isGuaranteedNonMissingStataExpr(falseBranch, knownNonMissingVars, knownNumericLocals)) {
        return false;
      }
      if (
        missBranch !== undefined &&
        !isGuaranteedNonMissingStataExpr(missBranch, knownNonMissingVars, knownNumericLocals)
      ) {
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
    return terms.every((t) =>
      isGuaranteedNonMissingStataExpr(t, knownNonMissingVars, knownNumericLocals),
    );
  }

  return false;
}

function extractCollapseCountVars(cmd: string): string[] {
  const beforeComma = extractTopLevelExprBeforeComma(cmd)
    .replace(/^collapse\s+/i, "")
    .replace(/\s+(?:if|in)\b[\s\S]*$/i, "")
    .replace(/\[[^\]]*\]/g, "")
    .trim();
  if (!beforeComma) return [];
  const out: string[] = [];
  let activeStat = "mean";
  const re = /\(\s*([a-zA-Z0-9_]+)\s*\)|([^\s()]+)/g;
  for (const m of beforeComma.matchAll(re)) {
    if (m[1]) {
      activeStat = m[1].toLowerCase();
    } else if (m[2] && activeStat === "count") {
      const tok = m[2];
      const eqIdx = tok.indexOf("=");
      const dest = eqIdx > 0 ? tok.slice(0, eqIdx) : tok;
      if (/^[a-zA-Z_]\w*$/.test(dest)) {
        out.push(dest.toLowerCase());
      }
    }
  }
  return out;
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

  let knownNonMissingVars = new Set<string>();
  const knownNumericLocals = new Set<string>();
  let allMissingVars = new Set<string>();
  let copiedFrom = new Map<string, string>();
  let arithMissingDeps = new Map<string, Set<string>>();
  let inSyntheticDataset = false;
  let inSyntheticTable = false;
  const syntheticTempfiles = new Set<string>();
  let eventStudyCoefVars = new Set<string>();
  let afterCollapseSummary = false;
  let postSetObsMaxRow: number | null = null;
  let exactSetObsTailRow: number | null = null;
  let syntheticColLastRow = new Map<string, number>();
  const mainPreserveStack: Array<{
    knownNonMissingVars: Set<string>;
    allMissingVars: Set<string>;
    copiedFrom: Map<string, string>;
    arithMissingDeps: Map<string, Set<string>>;
    inSyntheticDataset: boolean;
    inSyntheticTable: boolean;
    eventStudyCoefVars: Set<string>;
    syntheticColLastRow: Map<string, number>;
  }> = [];

  let inLoop = false;
  let loopBraceDepth = 0;
  let loopStartLine = -1;
  let loopSeedLine = -1;
  let loopHasEst = false;
  let loopSeedSnippet = "";

  for (let stmtIdx = 0; stmtIdx < statements.length; stmtIdx += 1) {
    const stmt = statements[stmtIdx];
    if (!stmt) continue;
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
          copiedFrom.get(replaceTargetLower) === varLower ||
          (arithMissingDeps.get(replaceTargetLower)?.has(varLower) ?? false));

      const isSelfPropagatingArithReplace = isStataSelfPropagatingArithReplace(cmd, varName);
      const genRhsMatch = cmd.match(
        /^g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?\s+(?:(?:byte|int|long|float|double)\s+)?[a-zA-Z_]\w*\s*=\s*(.+?)\s+if\b/i,
      );
      const repRhsMatch = cmd.match(/^replace\s+([a-zA-Z_]\w*)\s*=\s*(.+?)\s+if\b/i);
      const isMissingPropagatingGenOrBlankReplace =
        (genRhsMatch?.[1] !== undefined && exprPropagatesVarMissing(genRhsMatch[1], varName)) ||
        (repRhsMatch?.[1] !== undefined &&
          repRhsMatch[2] !== undefined &&
          allMissingVars.has(repRhsMatch[1].toLowerCase()) &&
          exprPropagatesVarMissing(repRhsMatch[2], varName));
      const isMissingPropagatingEgen = new RegExp(
        `^egen\\s+(?:(?:byte|int|long|float|double)\\s+)?[a-zA-Z_]\\w*\\s*=\\s*(?:xtile|pctile|rank|std)\\s*\\(\\s*${varName}\\s*\\)`,
        "i",
      ).test(cmd);
      const hasConjoinedUpperBound = hasStataFiniteUpperBoundInIf(cmd, varName);
      const hasAdjacentKeepUpperBound =
        /^keep\s+if\b/i.test(cmd) && hasAdjacentKeepFiniteUpperBound(statements, stmtIdx, varName);

      const assignTargetMatch = cmd.match(
        /^(?:g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?|replace)\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*)\s*=/i,
      );
      const assignTarget = assignTargetMatch?.[1];
      let hasNextLineMissingReset = false;
      if (assignTarget) {
        const tgtEsc = escapeRegExp(assignTarget);
        const varEsc = escapeRegExp(varName);
        const resetRe = new RegExp(
          `^replace\\s+${tgtEsc}\\s*=\\s*\\.(?:[a-z])?\\s+if\\s+.*(?:\\bmi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\\s*\\([^)]*\\b${varEsc}\\b[^)]*\\)|\\b${varEsc}\\s*(?:==|>=)\\s*\\.(?![a-zA-Z0-9_]))`,
          "i",
        );
        for (let k = stmtIdx + 1; k <= Math.min(statements.length - 1, stmtIdx + 3); k += 1) {
          const nxt = stripStataCommandPrefixes(statements[k]?.code ?? "").replace(/;$/, "").trim();
          if (resetRe.test(nxt)) {
            hasNextLineMissingReset = true;
            break;
          }
        }
      }

      const varEsc = escapeRegExp(varName);
      const hasGuard =
        isIdempotentMissingAssign ||
        isSelfPropagatingArithReplace ||
        isMissingPropagatingGenOrBlankReplace ||
        isMissingPropagatingEgen ||
        hasConjoinedUpperBound ||
        hasAdjacentKeepUpperBound ||
        hasNextLineMissingReset ||
        knownNonMissingVars.has(varLower) ||
        new RegExp(`[!~]\\s*mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\\s*\\([^)]*\\b${varEsc}\\b[^)]*\\)`, "i").test(cmd) ||
        new RegExp(
          `\\bmi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\\s*\\([^)]*\\b${varEsc}\\b[^)]*\\)\\s*(?:==\\s*0|(?:!=|~=)\\s*1)\\b`,
          "i",
        ).test(cmd) ||
        new RegExp(`\\b0\\s*==\\s*mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\\s*\\([^)]*\\b${varEsc}\\b[^)]*\\)`, "i").test(
          cmd,
        ) ||
        new RegExp(
          `\\binrange\\s*\\(\\s*${varEsc}\\s*,[^,)]+,\\s*(?!\\.(?:[a-z])?\\s*\\))\\S[^)]*\\)`,
          "i",
        ).test(cmd) ||
        new RegExp(`\\b${varEsc}\\s*(?:<|!=|~=)\\s*\\.(?:[a-z])?(?!\\d)`, "i").test(
          cmd,
        ) ||
        new RegExp(`(?:^|[^\\w.])\\.(?:[a-z])?\\s*(?:>|!=|~=)\\s*${varEsc}\\b`, "i").test(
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
      const isBenignSetup =
        /^(?:_?id|row|obs|seq|index|n|k|t|year|period|order|sort|sortorder|roworder|row_order|sort_order|_var\d+)$/i.test(
          targetVar,
        );
      const isLatexOrTableMarkup =
        rowReplace[2].startsWith('"') &&
        /(?:\\\\|\\multicolumn|\\cline|\\hline|\\toprule|\\midrule|\\bottomrule|\\addlinespace|\\textbf|\\textit|\\emph|&)/i.test(
          rowReplace[2],
        );

      let isSequentialSynthetic = false;
      let isPostSetObsAppend = false;
      const isSyntheticTableOrEventZero =
        inSyntheticTable ||
        isLatexOrTableMarkup ||
        (rowReplace[2] === "0" && eventStudyCoefVars.has(targetLower));
      if (!rowSpec.includes("/")) {
        const rowNum = Number(rowSpec);
        const lastRow = syntheticColLastRow.get(targetLower);
        if (lastRow !== undefined && rowNum === lastRow + 1) {
          isSequentialSynthetic = true;
          syntheticColLastRow.set(targetLower, rowNum);
        }
        if (
          (postSetObsMaxRow !== null && rowNum >= 1 && rowNum <= postSetObsMaxRow) ||
          (exactSetObsTailRow !== null && rowNum === exactSetObsTailRow)
        ) {
          isPostSetObsAppend = true;
        }
      }

      if (!isBenignSetup && !isSequentialSynthetic && !isPostSetObsAppend && !isSyntheticTableOrEventZero) {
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

    const setObsMatch = cmd.match(/^set\s+obs\s+(\d+)\b/i);
    if (/^preserve\b/i.test(cmd)) {
      mainPreserveStack.push({
        knownNonMissingVars: new Set(knownNonMissingVars),
        allMissingVars: new Set(allMissingVars),
        copiedFrom: new Map(copiedFrom),
        arithMissingDeps: new Map([...arithMissingDeps.entries()].map(([k, v]) => [k, new Set(v)])),
        inSyntheticDataset,
        inSyntheticTable,
        eventStudyCoefVars: new Set(eventStudyCoefVars),
        syntheticColLastRow: new Map(syntheticColLastRow),
      });
    } else if (/^restore\b/i.test(cmd)) {
      afterCollapseSummary = false;
      postSetObsMaxRow = null;
      exactSetObsTailRow = null;
      const keepSnap = /\bpreserve\b/i.test(stataOptionsAfterComma(cmd));
      const snap = keepSnap
        ? mainPreserveStack[mainPreserveStack.length - 1]
        : mainPreserveStack.pop();
      if (snap) {
        knownNonMissingVars = new Set(snap.knownNonMissingVars);
        allMissingVars = new Set(snap.allMissingVars);
        copiedFrom = new Map(snap.copiedFrom);
        arithMissingDeps = new Map([...snap.arithMissingDeps.entries()].map(([k, v]) => [k, new Set(v)]));
        inSyntheticDataset = snap.inSyntheticDataset;
        inSyntheticTable = snap.inSyntheticTable;
        eventStudyCoefVars = new Set(snap.eventStudyCoefVars);
        syntheticColLastRow = new Map(snap.syntheticColLastRow);
      } else {
        inSyntheticDataset = false;
        inSyntheticTable = false;
        knownNonMissingVars.clear();
        allMissingVars.clear();
        copiedFrom.clear();
        arithMissingDeps.clear();
        eventStudyCoefVars.clear();
        syntheticColLastRow.clear();
      }
    } else if (
      /^svmat\b/i.test(cmd) ||
      (/^iebaltab\b/i.test(cmd) && /\bbrowse\b/i.test(stataOptionsAfterComma(cmd)))
    ) {
      inSyntheticTable = true;
    } else if (/^save\s+`([a-zA-Z_]\w*)'/i.test(cmd)) {
      const m = cmd.match(/^save\s+`([a-zA-Z_]\w*)'/i);
      if (m?.[1] && inSyntheticTable) syntheticTempfiles.add(m[1].toLowerCase());
    } else if (setObsMatch?.[1]) {
      inSyntheticDataset = true;
      const obsCount = Number(setObsMatch[1]);
      exactSetObsTailRow = Number.isFinite(obsCount) && obsCount > 0 ? obsCount : null;
      postSetObsMaxRow =
        afterCollapseSummary && Number.isFinite(obsCount) && obsCount > 0 && obsCount <= 50
          ? obsCount
          : null;
      afterCollapseSummary = false;
    } else if (/^(?:collapse|contract)\b/i.test(cmd)) {
      afterCollapseSummary = true;
      postSetObsMaxRow = null;
      exactSetObsTailRow = null;
      if (/^collapse\b/i.test(cmd)) {
        knownNonMissingVars.clear();
        for (const cv of extractCollapseCountVars(cmd)) {
          knownNonMissingVars.add(cv);
        }
      } else {
        const freqOpt = stataOptionsAfterComma(cmd).match(/\bfreq\s*\(\s*([a-zA-Z_]\w*)\s*\)/i);
        knownNonMissingVars.clear();
        knownNonMissingVars.add((freqOpt?.[1] ?? "_freq").toLowerCase());
      }
    } else if (STATA_DATA_LOAD_RE.test(cmd) || /^(?:mer(?:g(?:e)?)?|append|joinby|cross|frame\s+change)\b/i.test(cmd)) {
      const useTempM = cmd.match(/^u(?:s(?:e)?)?\s+`([a-zA-Z_]\w*)'/i);
      if (useTempM?.[1] && syntheticTempfiles.has(useTempM[1].toLowerCase())) {
        inSyntheticTable = true;
      } else if (!/^append\b/i.test(cmd)) {
        inSyntheticTable = false;
      }
      inSyntheticDataset = false;
      afterCollapseSummary = false;
      postSetObsMaxRow = null;
      exactSetObsTailRow = null;
      knownNonMissingVars.clear();
      allMissingVars.clear();
      copiedFrom.clear();
      arithMissingDeps.clear();
      eventStudyCoefVars.clear();
      syntheticColLastRow.clear();
    } else {
      afterCollapseSummary = false;
      if (!/^replace\s+[a-zA-Z_]\w*\s*=\s*.+\s+in\s+\d+/i.test(cmd) && !STATA_GEN_ASSIGN_RE.test(cmd)) {
        postSetObsMaxRow = null;
        exactSetObsTailRow = null;
      }
      const localNumMatch = cmd.match(
        /^loc(?:a(?:l)?)?\s+([a-zA-Z_]\w*)\s*(?:=\s*|\s+)([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*$/i,
      );
      if (localNumMatch?.[1]) {
        knownNumericLocals.add(localNumMatch[1].toLowerCase());
      } else {
        const localAnyMatch = cmd.match(/^loc(?:a(?:l)?)?\s+([a-zA-Z_]\w*)\b/i);
        if (localAnyMatch?.[1]) {
          knownNumericLocals.delete(localAnyMatch[1].toLowerCase());
        }
      }
      const markM = cmd.match(/^(?:mark|marksample)\s+([a-zA-Z_]\w*)\b/i);
      if (markM?.[1]) knownNonMissingVars.add(markM[1].toLowerCase());
      const scaNumMatch = cmd.match(
        /^sca(?:l(?:a(?:r)?)?)?\s+([a-zA-Z_]\w*)\s*=\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*$/i,
      );
      if (scaNumMatch?.[1]) {
        knownNonMissingVars.add(scaNumMatch[1].toLowerCase());
      }
      const keepIfNonMiss = cmd.match(/^keep\s+if\s+(.+)$/i);
      const dropIfNonMiss = cmd.match(/^drop\s+if\s+(.+)$/i);
      const assertNonMiss = cmd.match(/^assert\s+(.+)$/i);
      if (keepIfNonMiss?.[1] && !keepIfNonMiss[1].includes("|")) {
        const cond = keepIfNonMiss[1];
        for (const m of cond.matchAll(
          /\b([a-zA-Z_]\w*)\s*(?:<\s*\.|(?:!=|~=)\s*\.(?![a-zA-Z0-9_]))/g,
        )) {
          if (m[1]) knownNonMissingVars.add(m[1].toLowerCase());
        }
        for (const m of cond.matchAll(
          /(?:!|~)\s*mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\s*\(([^)]+)\)/gi,
        )) {
          if (m[1]) {
            for (const tok of m[1].split(",")) {
              if (/^[a-zA-Z_]\w*$/.test(tok.trim())) knownNonMissingVars.add(tok.trim().toLowerCase());
            }
          }
        }
        for (const m of cond.matchAll(/\b([a-zA-Z_]\w*)\s*<=?\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)\b/g)) {
          if (m[1]) knownNonMissingVars.add(m[1].toLowerCase());
        }
        for (const m of cond.matchAll(/\binrange\s*\(\s*([a-zA-Z_]\w*)\s*,[^,)]+,\s*(?!\.(?:[a-z])?\s*\))\S[^)]*\)/gi)) {
          if (m[1]) knownNonMissingVars.add(m[1].toLowerCase());
        }
      } else if (assertNonMiss?.[1] && !assertNonMiss[1].includes("|")) {
        const cond = assertNonMiss[1];
        for (const m of cond.matchAll(
          /\b([a-zA-Z_]\w*)\s*(?:<\s*\.|(?:!=|~=)\s*\.(?![a-zA-Z0-9_]))/g,
        )) {
          if (m[1]) knownNonMissingVars.add(m[1].toLowerCase());
        }
        for (const m of cond.matchAll(
          /(?:!|~)\s*mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\s*\(([^)]+)\)/gi,
        )) {
          if (m[1]) {
            for (const tok of m[1].split(",")) {
              if (/^[a-zA-Z_]\w*$/.test(tok.trim())) knownNonMissingVars.add(tok.trim().toLowerCase());
            }
          }
        }
        for (const m of cond.matchAll(/\binrange\s*\(\s*([a-zA-Z_]\w*)\s*,[^,)]+,\s*(?!\.(?:[a-z])?\s*\))\S[^)]*\)/gi)) {
          if (m[1]) knownNonMissingVars.add(m[1].toLowerCase());
        }
      } else if (
        dropIfNonMiss?.[1] &&
        !dropIfNonMiss[1].includes("&") &&
        !dropIfNonMiss[1].includes("|")
      ) {
        const cond = dropIfNonMiss[1].trim();
        const dropMissVar =
          cond.match(/^mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\s*\(\s*([a-zA-Z_]\w*)\s*\)$/i)?.[1] ??
          cond.match(
            /^([a-zA-Z_]\w*)\s*(?:(?:==|>=)\s*\.(?![a-zA-Z0-9_])|>=?\s*-?\d+(?:\.\d+)?)$/,
          )?.[1];
        if (dropMissVar) {
          knownNonMissingVars.add(dropMissVar.toLowerCase());
        }
      }
      if (STATA_DUP_TAG_RE.test(cmd)) {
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
    } else if (STATA_EGEN_ROWTOTAL_RE.test(cmd)) {
      const m = cmd.match(STATA_EGEN_ROWTOTAL_RE);
      const opts = stataOptionsAfterComma(cmd);
      const allowsMissing = /\bm(?:i(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?)?\b/i.test(opts);
      if (m?.[1] && !allowsMissing && !hasTopLevelQualifier(extractTopLevelExprBeforeComma(cmd))) {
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
            if (
              isGuaranteedNonMissingStataExpr(rhsRaw, knownNonMissingVars, knownNumericLocals)
            ) {
              knownNonMissingVars.add(varLower);
              allMissingVars.delete(varLower);
            } else {
              knownNonMissingVars.delete(varLower);
              if (/^\.(?:[a-z])?$/i.test(rhsRaw)) {
                allMissingVars.add(varLower);
                for (let k = stmtIdx + 1; k < Math.min(statements.length, stmtIdx + 15); k += 1) {
                  const nxtC = stripStataCommandPrefixes(statements[k]?.code ?? "").replace(/;$/, "").trim();
                  if (new RegExp(`^replace\\s+${escapeRegExp(m[1])}\\s*=\\s*(?:_b|_se)\\[`, "i").test(nxtC)) {
                    eventStudyCoefVars.add(varLower);
                    break;
                  }
                }
              } else {
                allMissingVars.delete(varLower);
              }
            }
            if (/^[a-zA-Z_]\w*$/.test(rhsRaw)) {
              copiedFrom.set(varLower, rhsRaw.toLowerCase());
              arithMissingDeps.delete(varLower);
            } else {
              copiedFrom.delete(varLower);
              const deps = extractPureArithVarDeps(rhsRaw);
              if (deps) {
                arithMissingDeps.set(varLower, deps);
              } else {
                arithMissingDeps.delete(varLower);
              }
            }
          } else {
            knownNonMissingVars.delete(varLower);
            copiedFrom.delete(varLower);
            arithMissingDeps.delete(varLower);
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
        const isFillMissingWithNonMissing =
          !isMissingRhs &&
          isGuaranteedNonMissingStataExpr(exprPart, knownNonMissingVars, knownNumericLocals) &&
          (new RegExp(
            `\\bif\\s+\\(?\\s*(?:mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\\s*\\(\\s*${escapeRegExp(m[1])}\\s*\\)|${escapeRegExp(m[1])}\\s*(?:==|>=)\\s*\\.)\\s*\\)?\\s*$`,
            "i",
          ).test(rhsRaw) ||
            new RegExp(
              `\\bif\\s+\\(?\\s*inlist\\s*\\(\\s*${escapeRegExp(m[1])}\\s*,[^)]*\\.(?![a-zA-Z0-9_])[^)]*\\)\\s*\\)?\\s*$`,
              "i",
            ).test(rhsRaw));
        if (isFillMissingWithNonMissing) {
          knownNonMissingVars.add(varLower);
        } else if (
          isMissingRhs ||
          !isGuaranteedNonMissingStataExpr(exprPart, knownNonMissingVars, knownNumericLocals)
        ) {
          knownNonMissingVars.delete(varLower);
        }
        if (!isMissingRhs) {
          allMissingVars.delete(varLower);
          copiedFrom.delete(varLower);
          arithMissingDeps.delete(varLower);
        }
        for (const [copyKey, srcVal] of copiedFrom.entries()) {
          if (srcVal === varLower) copiedFrom.delete(copyKey);
        }
        for (const [depKey, depSet] of arithMissingDeps.entries()) {
          if (depSet.has(varLower)) arithMissingDeps.delete(depKey);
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
  findings.push(...auditStataEconEpiPatterns(file.name, statements));

  return findings;
}


const STATA_EXEC_PREFIX_RE =
  /^\s*(?:(?:quietly|quietl|quiet|quie|qui|capture|captur|captu|capt|cap|noisily|noisil|noisi|nois|noi)(?:\s*:\s*|\s+))+/i;

const STATA_PROGRAM_DEF_RE =
  /^pr(?:o(?:g(?:r(?:a(?:m)?)?)?)?)?(?:\s+def(?:i(?:n(?:e)?)?)?)?\s+(?!drop\b|dir\b|list\b)[a-zA-Z_]\w*/i;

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
  sortKeys: string[];
}

function extractSortKeyTokens(raw: string): string[] {
  return raw
    .replace(/[()]/g, " ")
    .split(/\s+/)
    .map((tok) => tok.replace(/^[+-]/, "").trim().toLowerCase())
    .filter((tok) => tok.length > 0 && /^(?:[a-z_]\w*|`[a-z_]\w*')$/.test(tok));
}

function parseUnstableSortStatement(cmd: string): ParsedUnstableSort | null {
  const split = splitTopLevelColon(cmd);
  if (split) {
    const { prefix, body } = split;
    if (/^bys(?:o(?:rt?)?)?\s+/i.test(prefix)) {
      const opts = stripParenContents(stataOptionsAfterComma(prefix));
      if (!/\bstable\b/i.test(opts)) {
        const keyPart = extractTopLevelExprBeforeComma(prefix).replace(/^bys(?:o(?:rt?)?)?\s+/i, "");
        return { kind: "bysort", inlineBody: body, sortKeys: extractSortKeyTokens(keyPart) };
      }
      return null;
    }
    if (/^by\s+/i.test(prefix)) {
      const opts = stripParenContents(stataOptionsAfterComma(prefix));
      if (/\bsort\b/i.test(opts) && !/\bstable\b/i.test(opts)) {
        const keyPart = extractTopLevelExprBeforeComma(prefix).replace(/^by\s+/i, "");
        return { kind: "bysort", inlineBody: body, sortKeys: extractSortKeyTokens(keyPart) };
      }
      return null;
    }
  }

  if (/^gsort\s+\S/i.test(cmd)) {
    const keyPart = extractTopLevelExprBeforeComma(cmd).replace(/^gsort\s+/i, "");
    return { kind: "gsort", inlineBody: null, sortKeys: extractSortKeyTokens(keyPart) };
  }

  if (/^so(?:rt?)?\s+[^=\s]/i.test(cmd)) {
    const opts = stripParenContents(stataOptionsAfterComma(cmd));
    if (!/\bstable\b/i.test(opts)) {
      const keyPart = extractTopLevelExprBeforeComma(cmd).replace(/^so(?:rt?)?\s+/i, "");
      return { kind: "sort", inlineBody: null, sortKeys: extractSortKeyTokens(keyPart) };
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
  let uniqueKeySets: string[][] = [];
  let identicalCopyKeySets: string[][] = [];
  let groupConstantVars = new Map<string, Set<string>>();
  const roiPreserveStack: Array<{
    uniqueKeySets: string[][];
    identicalCopyKeySets: string[][];
    groupConstantVars: Map<string, Set<string>>;
  }> = [];

  const cleanedCmds = statements.map((s) => stripStataExecPrefixes(s.code));

  for (let i = 0; i < statements.length; i++) {
    const stmt = statements[i];
    const cmd = cleanedCmds[i];
    if (!stmt || cmd === undefined) continue;
    const lineNum = stmt.line;
    const codeNoStrings = stripStataStrings(cmd);

    if (STATA_PROGRAM_DEF_RE.test(codeNoStrings)) {
      inProgramDef = true;
      uniqueKeySets.length = 0;
      identicalCopyKeySets = [];
      groupConstantVars.clear();
    } else if (inProgramDef && /^end\b/i.test(codeNoStrings)) {
      inProgramDef = false;
      uniqueKeySets.length = 0;
      identicalCopyKeySets = [];
      groupConstantVars.clear();
    }

    if (/^preserve\b/i.test(codeNoStrings)) {
      roiPreserveStack.push({
        uniqueKeySets: uniqueKeySets.map((ks) => [...ks]),
        identicalCopyKeySets: identicalCopyKeySets.map((ks) => [...ks]),
        groupConstantVars: new Map([...groupConstantVars.entries()].map(([k, v]) => [k, new Set(v)])),
      });
      continue;
    }
    if (/^restore\b/i.test(codeNoStrings)) {
      const keepSnap = /\bpreserve\b/i.test(stataOptionsAfterComma(codeNoStrings));
      const snap = keepSnap
        ? roiPreserveStack[roiPreserveStack.length - 1]
        : roiPreserveStack.pop();
      if (snap) {
        uniqueKeySets = snap.uniqueKeySets.map((ks) => [...ks]);
        identicalCopyKeySets = snap.identicalCopyKeySets.map((ks) => [...ks]);
        groupConstantVars = new Map([...snap.groupConstantVars.entries()].map(([k, v]) => [k, new Set(v)]));
      } else {
        uniqueKeySets.length = 0;
        identicalCopyKeySets = [];
        groupConstantVars.clear();
      }
      continue;
    }

    if (/^expand\b/i.test(codeNoStrings)) {
      identicalCopyKeySets = uniqueKeySets.map((ks) => [...ks]);
      uniqueKeySets.length = 0;
    } else if (/^(?:use|sysuse|webuse|clear|append|joinby|cross|import|insheet|frame\s+change)\b/i.test(codeNoStrings)) {
      uniqueKeySets.length = 0;
      identicalCopyKeySets = [];
      groupConstantVars.clear();
    } else if (/^collapse\b/i.test(codeNoStrings)) {
      uniqueKeySets.length = 0;
      identicalCopyKeySets = [];
      const byOpt = stataOptionsAfterComma(codeNoStrings).match(/\bby\s*\(([^)]+)\)/i);
      if (byOpt?.[1]) {
        const keys = extractSortKeyTokens(byOpt[1]);
        if (keys.length > 0) uniqueKeySets.push(keys);
      }
    } else if (/^contract\b/i.test(codeNoStrings)) {
      uniqueKeySets.length = 0;
      identicalCopyKeySets = [];
      const keyPart = extractTopLevelExprBeforeComma(codeNoStrings)
        .replace(/^contract\s+/i, "")
        .replace(/\s+(?:if|in)\b[\s\S]*$/i, "");
      const keys = extractSortKeyTokens(keyPart);
      if (keys.length > 0) uniqueKeySets.push(keys);
    } else if (/^reshape\s+(?:long|wide)\b/i.test(codeNoStrings)) {
      uniqueKeySets.length = 0;
      identicalCopyKeySets = [];
      const opts = stataOptionsAfterComma(codeNoStrings);
      const iOpt = opts.match(/\bi\s*\(([^)]+)\)/i)?.[1];
      const jOpt = opts.match(/\bj\s*\(([^)]+)\)/i)?.[1];
      const iKeys = iOpt ? extractSortKeyTokens(iOpt) : [];
      if (/^reshape\s+long\b/i.test(codeNoStrings)) {
        const jKeyRaw = jOpt ? jOpt.trim().split(/\s+/)[0] ?? "" : "";
        const jKeys = extractSortKeyTokens(jKeyRaw);
        if (iKeys.length > 0 && jKeys.length > 0) {
          uniqueKeySets.push([...iKeys, ...jKeys]);
        }
      } else if (iKeys.length > 0) {
        uniqueKeySets.push(iKeys);
      }
    } else if (/^xtset\s+/i.test(codeNoStrings)) {
      const vars = extractSortKeyTokens(
        extractTopLevelExprBeforeComma(codeNoStrings).replace(/^xtset\s+/i, ""),
      );
      if (vars.length >= 2 && vars[0] && vars[1]) {
        uniqueKeySets.push([vars[0], vars[1]]);
      }
    } else if (/^tsset\s+/i.test(codeNoStrings)) {
      const vars = extractSortKeyTokens(
        extractTopLevelExprBeforeComma(codeNoStrings).replace(/^tsset\s+/i, ""),
      );
      if (vars.length >= 2 && vars[0] && vars[1]) {
        uniqueKeySets.push([vars[0], vars[1]]);
      } else if (vars.length === 1 && vars[0]) {
        uniqueKeySets.push([vars[0]]);
      }
    } else if (/^isid\s+/i.test(codeNoStrings) && !/\busing\b/i.test(codeNoStrings)) {
      const vars = extractSortKeyTokens(
        extractTopLevelExprBeforeComma(codeNoStrings).replace(/^isid\s+/i, ""),
      );
      if (vars.length > 0) {
        uniqueKeySets.push(vars);
      }
    } else if (/^mer(?:g(?:e)?)?\s+1:1\s+/i.test(codeNoStrings)) {
      const keyPart = extractTopLevelExprBeforeComma(codeNoStrings)
        .replace(/^mer(?:g(?:e)?)?\s+1:1\s+/i, "")
        .replace(/\s+using\b[\s\S]*$/i, "");
      const vars = extractSortKeyTokens(keyPart).filter((k) => k !== "_n");
      if (vars.length > 0) {
        uniqueKeySets.push(vars);
      }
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
      const sortKeySet = sortInfo ? new Set(sortInfo.sortKeys) : null;
      const isProvablyUniqueSort =
        sortInfo !== null &&
        sortKeySet !== null &&
        (uniqueKeySets.some((ks) => ks.length > 0 && ks.every((k) => sortKeySet.has(k))) ||
          identicalCopyKeySets.some((ks) => ks.length > 0 && ks.every((k) => sortKeySet.has(k))));
      if (sortInfo && !isProvablyUniqueSort) {
        let pairedLine: number | null = null;
        let pairedIdx = -1;
        let pairedCmdRaw = "";
        if (
          sortInfo.inlineBody !== null &&
          STATA_ORDER_DEP_EXPR_RE.test(stripStataStrings(sortInfo.inlineBody))
        ) {
          pairedLine = lineNum;
          pairedIdx = i;
          pairedCmdRaw = stripStataExecPrefixes(sortInfo.inlineBody);
        } else {
          for (let j = i + 1; j <= Math.min(statements.length - 1, i + 2); j++) {
            const nextStmt = statements[j];
            const nextCmd = cleanedCmds[j];
            if (!nextStmt || nextCmd === undefined) continue;
            if (isSortLookaheadBarrier(nextCmd)) break;
            if (STATA_ORDER_DEP_EXPR_RE.test(stripStataStrings(nextCmd))) {
              pairedLine = nextStmt.line;
              pairedIdx = j;
              pairedCmdRaw = nextCmd;
              break;
            }
          }
        }

        let suppressSortHit = false;
        if (pairedLine !== null) {
          const pairedInner = stripOptionalByPrefix(pairedCmdRaw);
          const pairedNoStr = stripStataStrings(pairedInner);

          if (sortKeySet) {
            const hasBareN = /\b_n\b/.test(pairedNoStr);
            const subMatches = [...pairedNoStr.matchAll(/\b([a-zA-Z_]\w*)\s*\[\s*([^\]]+)\s*\]/g)];
            const isSortKeyFirstLastOnly =
              !hasBareN &&
              subMatches.length > 0 &&
              subMatches.every(
                (m) =>
                  sortKeySet.has((m[1] ?? "").toLowerCase()) &&
                  /^(?:1|_N)$/.test((m[2] ?? "").trim()),
              );
            const ffillM = pairedNoStr.match(
              /^replace\s+([a-zA-Z_]\w*)\s*=\s*\1\s*\[\s*_n\s*-\s*1\s*\]\s+if\s+(?:mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\s*\(\s*\1\s*\)|\1\s*==\s*\.(?![a-zA-Z0-9_]))\s*$/i,
            );
            const isSortKeyMissingFill =
              ffillM !== null &&
              sortInfo.kind !== "gsort" &&
              sortInfo.sortKeys.length > 0 &&
              sortInfo.sortKeys[sortInfo.sortKeys.length - 1] === ffillM[1]?.toLowerCase();
            const denseRankM = pairedNoStr.match(
              /^g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?\s+(?:(?:byte|int|long|float|double)\s+)?[a-zA-Z_]\w*\s*=\s*sum\s*\(\s*([a-zA-Z_]\w*)\s*(?:!=|~=)\s*\1\s*\[\s*_n\s*-\s*1\s*\]\s*\)\s*$/i,
            );
            const isSortKeyDenseRank =
              denseRankM !== null && sortKeySet.has((denseRankM[1] ?? "").toLowerCase());
            if (isSortKeyFirstLastOnly || isSortKeyMissingFill || isSortKeyDenseRank) {
              suppressSortHit = true;
            }
          }

          if (!suppressSortHit && pairedIdx >= 0) {
            const tagGenM = pairedNoStr.match(
              /^g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*|`[a-zA-Z_]\w*')\s*=\s*(?:\(?\s*_n\s*==\s*(?:1|_N)\s*\)?(?:\s*(?:[&*]\s*\S+))?(?:\s+if\s+\S.*)?|1\s+if\s+\(?\s*_n\s*==\s*(?:1|_N)\s*\)?)\s*$/i,
            );
            const nGenM = pairedNoStr.match(
              /^g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*|`[a-zA-Z_]\w*')\s*=\s*_n\s*$/i,
            );
            const nxt1 = stripOptionalByPrefix(cleanedCmds[pairedIdx + 1] ?? "");
            const nxt2 = stripOptionalByPrefix(cleanedCmds[pairedIdx + 2] ?? "");
            if (tagGenM?.[1]) {
              const tagEsc = escapeRegExp(tagGenM[1]);
              const isGroupIdSum = [nxt1, nxt2].some((l) =>
                new RegExp(
                  `^(?:replace|g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?)\\s+(?:(?:byte|int|long|float|double)\\s+)?(?:${tagEsc}|[a-zA-Z_]\\w*|\`[a-zA-Z_]\\w*')\\s*=\\s*sum\\s*\\(\\s*${tagEsc}\\s*\\)`,
                  "i",
                ).test(l),
              );
              const isImmCountOrSu = new RegExp(
                `^(?:(?:safe)?count\\s+if\\s+(?:.*\\s)?${tagEsc}(?:\\s|==|$)|su(?:m(?:m(?:a(?:r(?:i(?:z(?:e)?)?)?)?)?)?)?\\s+${tagEsc}(?:\\s|,|$))`,
                "i",
              ).test(nxt1);
              if (isGroupIdSum || isImmCountOrSu) {
                suppressSortHit = true;
              }
            } else if (nGenM?.[1]) {
              const nvEsc = escapeRegExp(nGenM[1]);
              if (new RegExp(`^(?:safe)?count\\s+if\\s+${nvEsc}\\s*==\\s*\\d+\\s*$`, "i").test(nxt1)) {
                suppressSortHit = true;
              }
            }
          }

          if (!suppressSortHit && pairedIdx >= 0) {
            let groupKeysOnly = sortInfo.sortKeys;
            const bsp = splitTopLevelColon(codeNoStrings);
            if (bsp && /^by(?:s(?:o(?:rt?)?)?)?\s+/i.test(bsp.prefix)) {
              const rawGp = extractTopLevelExprBeforeComma(bsp.prefix).replace(
                /^by(?:s(?:o(?:rt?)?)?)?\s+/i,
                "",
              );
              groupKeysOnly = extractSortKeyTokens(stripParenContents(rawGp));
            }
            const gSet = new Set(groupKeysOnly);
            const isKeepN1Inline = /^keep\s+if\s+_n\s*==\s*(?:1|_N)\s*$/i.test(pairedNoStr);
            const nGenForKeep = pairedNoStr.match(
              /^g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*)\s*=\s*_n\s*$/i,
            );
            const nextAfterN = stripOptionalByPrefix(cleanedCmds[pairedIdx + 1] ?? "");
            const isSortGenKeepN1 =
              nGenForKeep?.[1] !== undefined &&
              new RegExp(`^keep\\s+if\\s+${escapeRegExp(nGenForKeep[1])}\\s*==\\s*1\\s*$`, "i").test(
                nextAfterN,
              );
            if (isKeepN1Inline || isSortGenKeepN1) {
              const afterStart = isSortGenKeepN1 ? pairedIdx + 2 : pairedIdx + 1;
              const copiedFromSortKey = new Set<string>();
              const isGroupConstVar = (v: string) => {
                const vl = v.toLowerCase();
                if (gSet.has(vl) || copiedFromSortKey.has(vl)) return true;
                const byKs = groupConstantVars.get(vl);
                if (byKs && byKs.size > 0 && [...byKs].every((k) => gSet.has(k))) return true;
                return false;
              };
              let allSurvivingGroupConst = false;
              for (let k = afterStart; k < Math.min(cleanedCmds.length, afterStart + 3); k += 1) {
                const c = stripOptionalByPrefix(cleanedCmds[k] ?? "");
                const repSk = c.match(/^replace\s+([a-zA-Z_]\w*)\s*=\s*([a-zA-Z_]\w*)\s*$/i);
                if (repSk?.[1] && repSk[2] && sortKeySet?.has(repSk[2].toLowerCase())) {
                  copiedFromSortKey.add(repSk[1].toLowerCase());
                  continue;
                }
                const km = c.match(/^keep\s+(?!if\b|in\b)(.+)$/i);
                if (km?.[1]) {
                  const kept = km[1]
                    .trim()
                    .split(/\s+/)
                    .filter((t) => /^[a-zA-Z_]\w*$/.test(t));
                  if (kept.length > 0 && kept.every(isGroupConstVar)) {
                    allSurvivingGroupConst = true;
                  }
                  break;
                }
                if (/^(?:use|merge|save|restore|sort|gsort)\b/i.test(c)) break;
              }
              if (!allSurvivingGroupConst) {
                for (let k = i - 1; k >= Math.max(0, i - 6); k -= 1) {
                  const c = stripOptionalByPrefix(cleanedCmds[k] ?? "");
                  const km = c.match(/^keep\s+(?!if\b|in\b)(.+)$/i);
                  if (km?.[1]) {
                    const kept = km[1]
                      .trim()
                      .split(/\s+/)
                      .filter((t) => /^[a-zA-Z_]\w*$/.test(t));
                    if (kept.length > 0 && kept.every(isGroupConstVar)) {
                      allSurvivingGroupConst = true;
                    }
                    break;
                  }
                  if (STATA_DATA_LOAD_RE.test(c)) break;
                }
              }
              if (!allSurvivingGroupConst) {
                const gcForG = [...groupConstantVars.entries()]
                  .filter(([, ks]) => ks.size > 0 && [...ks].every((k) => gSet.has(k)))
                  .map(([v]) => v);
                if (gcForG.length >= 2) {
                  const derived = new Set<string>([...gSet, ...gcForG]);
                  let sawGraphOrPlot = false;
                  let cleanPlotOnly = true;
                  for (let k = afterStart; k < Math.min(cleanedCmds.length, afterStart + 12); k += 1) {
                    const c = stripOptionalByPrefix(cleanedCmds[k] ?? "");
                    if (!c) continue;
                    if (/^(?:use|clear|restore|save)\b/i.test(c)) break;
                    const gm = c.match(/^g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*)\s*=\s*(.+)$/i);
                    if (gm?.[1] && gm[2]) {
                      const rhsVars = [...stripStataStrings(gm[2]).matchAll(/\b([a-zA-Z_]\w*)\b/g)]
                        .map((m) => (m[1] ?? "").toLowerCase())
                        .filter((v) => v.length > 0);
                      if (rhsVars.length > 0 && rhsVars.every((v) => derived.has(v))) {
                        derived.add(gm[1].toLowerCase());
                        continue;
                      }
                      cleanPlotOnly = false;
                      break;
                    }
                    if (/^(?:twoway|graph|gr)\b/i.test(c)) {
                      sawGraphOrPlot = true;
                      break;
                    }
                    cleanPlotOnly = false;
                    break;
                  }
                  if (sawGraphOrPlot && cleanPlotOnly) {
                    allSurvivingGroupConst = true;
                  }
                }
              }
              if (allSurvivingGroupConst) {
                suppressSortHit = true;
              }
            }
          }
        }

        if (pairedLine !== null && !suppressSortHit) {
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

    if (
      identicalCopyKeySets.length > 0 &&
      !/^expand\b/i.test(codeNoStrings) &&
      /\b(?:g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?|replace|egen)\b/i.test(codeNoStrings)
    ) {
      identicalCopyKeySets = [];
    }

    {
      const innerForGc = stripOptionalByPrefix(codeNoStrings);
      const gcEgenM = innerForGc.match(
        /^g?eg(?:e(?:n)?)?\s+(?:(?:byte|int|long|float|double|str(?:\d+|L))\s+)?([a-zA-Z_]\w*)\s*=/i,
      );
      if (gcEgenM?.[1]) {
        const dest = gcEgenM[1].toLowerCase();
        let byKs: string[] = [];
        const bsp = splitTopLevelColon(codeNoStrings);
        if (bsp && /^by(?:s(?:o(?:rt?)?)?)?\s+/i.test(bsp.prefix)) {
          const gp = extractTopLevelExprBeforeComma(bsp.prefix).replace(/^by(?:s(?:o(?:rt?)?)?)?\s+/i, "");
          byKs = extractSortKeyTokens(stripParenContents(gp));
        } else {
          const byOpt = stataOptionsAfterComma(innerForGc).match(/\bby\s*\(([^)]+)\)/i);
          if (byOpt?.[1]) byKs = extractSortKeyTokens(byOpt[1]);
        }
        if (byKs.length > 0 && !hasTopLevelQualifier(extractTopLevelExprBeforeComma(innerForGc))) {
          groupConstantVars.set(dest, new Set(byKs));
        } else {
          groupConstantVars.delete(dest);
        }
      } else {
        const gcGenM = innerForGc.match(
          /^g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*)\s*=\s*(.+)$/i,
        );
        if (gcGenM?.[1] && gcGenM[2] && !hasTopLevelQualifier(gcGenM[2])) {
          const deps = extractPureArithVarDeps(gcGenM[2]);
          if (deps) {
            let sharedBy: Set<string> | null = null;
            let allConst = true;
            for (const dep of deps) {
              const dk = groupConstantVars.get(dep);
              if (!dk) {
                allConst = false;
                break;
              }
              if (!sharedBy) sharedBy = new Set(dk);
              else for (const k of dk) sharedBy.add(k);
            }
            if (allConst && sharedBy) {
              groupConstantVars.set(gcGenM[1].toLowerCase(), sharedBy);
            }
          }
        }
      }
    }

    const bySplit = splitTopLevelColon(codeNoStrings);
    if (bySplit && /^by(?:s(?:o(?:rt?)?)?)?\s+/i.test(bySplit.prefix)) {
      const innerByBody = stripStataExecPrefixes(bySplit.body);
      const groupPartRaw = extractTopLevelExprBeforeComma(bySplit.prefix).replace(
        /^by(?:s(?:o(?:rt?)?)?)?\s+/i,
        "",
      );
      const groupKeysOnly = extractSortKeyTokens(stripParenContents(groupPartRaw));
      const byGenN = innerByBody.match(
        /^g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*|`[a-zA-Z_]\w*')\s*=\s*_n\s*$/i,
      );
      if (byGenN?.[1] && groupKeysOnly.length > 0) {
        uniqueKeySets.push([...groupKeysOnly, byGenN[1].toLowerCase()]);
      } else if (
        /^keep\s+if\s+(?:_n\s*==\s*(?:1|_N)|(?:1|_N)\s*==\s*_n)\s*$/i.test(innerByBody) &&
        groupKeysOnly.length > 0
      ) {
        uniqueKeySets.push(groupKeysOnly);
      }
    }
    const dupDropKeys = codeNoStrings.match(/^dup(?:l(?:i(?:c(?:a(?:t(?:e(?:s)?)?)?)?)?)?)?\s+drop\s+([^,]+),/i);
    if (dupDropKeys?.[1] && /\bforce\b/i.test(stripParenContents(stataOptionsAfterComma(codeNoStrings)))) {
      const beforeComma = dupDropKeys[1].trim();
      if (beforeComma.length > 0 && !/^(?:if|in)\b/i.test(beforeComma)) {
        const dKeys = extractSortKeyTokens(beforeComma);
        if (dKeys.length > 0) uniqueKeySets.push(dKeys);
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
        let isCountOnlyBeforeRestore = false;
        let sawRestore = false;
        for (let k = i + 1; k < Math.min(cleanedCmds.length, i + 8); k += 1) {
          const nxt = stripOptionalByPrefix(cleanedCmds[k] ?? "").trim();
          if (!nxt) continue;
          if (/^restore\b/i.test(nxt)) {
            sawRestore = true;
            break;
          }
          if (
            /^(?:count\s*$|loc(?:a(?:l)?)?\s+[a-zA-Z_]\w*\s*(?:=|\s)\s*(?:_N|r\(N\))\s*$|sca(?:l(?:a(?:r)?)?)?\s+[a-zA-Z_]\w*\s*=\s*(?:_N|r\(N\))\s*$|ret(?:u(?:r(?:n)?)?)?\s+sca(?:l(?:a(?:r)?)?)?\s+[a-zA-Z_]\w*\s*=\s*(?:_N|r\(N\))\s*$|di(?:s(?:p(?:l(?:a(?:y)?)?)?)?)?\s+[^,]*\b(?:_N|r\(N\))\b)/i.test(
              nxt,
            )
          ) {
            isCountOnlyBeforeRestore = true;
            continue;
          }
          isCountOnlyBeforeRestore = false;
          break;
        }
        let isKeyOrGroupConstOnly = false;
        {
          const dKeys = extractSortKeyTokens(beforeComma);
          const dSet = new Set(dKeys);
          const isSafeCol = (v: string) => {
            const vl = v.toLowerCase();
            if (dSet.has(vl)) return true;
            const byKs = groupConstantVars.get(vl);
            if (byKs && byKs.size > 0 && [...byKs].every((k) => dSet.has(k))) return true;
            return false;
          };
          for (let k = i - 1; k >= Math.max(0, i - 4); k -= 1) {
            const prevC = stripOptionalByPrefix(cleanedCmds[k] ?? "").trim();
            const km = prevC.match(/^keep\s+(?!if\b|in\b)(.+)$/i);
            if (km?.[1]) {
              const kept = km[1]
                .trim()
                .split(/\s+/)
                .filter((t) => /^[a-zA-Z_]\w*$/.test(t));
              if (kept.length > 0 && kept.every(isSafeCol)) isKeyOrGroupConstOnly = true;
              break;
            }
            if (STATA_DATA_LOAD_RE.test(prevC)) break;
          }
          if (!isKeyOrGroupConstOnly) {
            for (let k = i + 1; k <= Math.min(cleanedCmds.length - 1, i + 3); k += 1) {
              const nxtC = stripOptionalByPrefix(cleanedCmds[k] ?? "").trim();
              const km = nxtC.match(/^keep\s+(?!if\b|in\b)(.+)$/i);
              if (km?.[1]) {
                const kept = km[1]
                  .trim()
                  .split(/\s+/)
                  .filter((t) => /^[a-zA-Z_]\w*$/.test(t));
                if (kept.length > 0 && kept.every(isSafeCol)) isKeyOrGroupConstOnly = true;
                break;
              }
              if (STATA_DATA_LOAD_RE.test(nxtC)) break;
            }
          }
        }
        if (!(sawRestore && isCountOnlyBeforeRestore) && !isKeyOrGroupConstOnly) {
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

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function splitTopLevelAndParts(cond: string): string[] | null {
  const parts: string[] = [];
  let cur = "";
  let depth = 0;
  let inDouble = false;
  let compoundDepth = 0;
  for (let i = 0; i < cond.length; i += 1) {
    const ch = cond[i] ?? "";
    const next = cond[i + 1] ?? "";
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
    if (inDouble) {
      cur += ch;
      if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "`" && next === '"') {
      compoundDepth = 1;
      cur += ch + next;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      cur += ch;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") {
      depth += 1;
      cur += ch;
    } else if (ch === ")" || ch === "]" || ch === "}") {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (depth === 0 && ch === "|") {
      return null;
    } else if (depth === 0 && ch === "&") {
      const trimmed = cur.trim();
      if (trimmed) parts.push(trimmed);
      cur = "";
    } else {
      cur += ch;
    }
  }
  const tail = cur.trim();
  if (tail) parts.push(tail);
  return parts;
}

function extractIfConditionFromCmd(cmd: string): string | null {
  const beforeComma = extractTopLevelExprBeforeComma(cmd);
  let depth = 0;
  let inDouble = false;
  let compoundDepth = 0;
  for (let i = 0; i < beforeComma.length; i += 1) {
    const ch = beforeComma[i] ?? "";
    const next = beforeComma[i + 1] ?? "";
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
      const rest = beforeComma.slice(i);
      const ifMatch = rest.match(/^\s+if\s+([\s\S]+)$/i);
      if (ifMatch?.[1]) {
        return ifMatch[1].replace(/\s+in\s+[\d/lLfF-]+\s*$/i, "").trim();
      }
    }
  }
  return null;
}

function hasFiniteUpperBoundInCondition(cond: string, varName: string): boolean {
  const parts = splitTopLevelAndParts(cond);
  if (!parts) return false;
  const esc = escapeRegExp(varName);
  const bound = "(?:[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)|`[a-zA-Z_]\\w*')";
  const ltRe = new RegExp(`^\\(?\\s*${esc}\\s*<=?\\s*${bound}\\s*\\)?$`, "i");
  const gtRevRe = new RegExp(`^\\(?\\s*${bound}\\s*>=?\\s*${esc}\\s*\\)?$`, "i");
  return parts.some((p) => ltRe.test(p) || gtRevRe.test(p));
}

function hasStataFiniteUpperBoundInIf(cmd: string, varName: string): boolean {
  const cond = extractIfConditionFromCmd(cmd);
  if (!cond) return false;
  return hasFiniteUpperBoundInCondition(cond, varName);
}

function hasAdjacentKeepFiniteUpperBound(
  statements: readonly StataLogicalStatement[],
  stmtIdx: number,
  varName: string,
): boolean {
  for (let j = stmtIdx + 1; j <= Math.min(statements.length - 1, stmtIdx + 2); j += 1) {
    const nextStmt = statements[j];
    if (!nextStmt) continue;
    const nextCmd = stripStataCommandPrefixes(nextStmt.code).replace(/;$/, "").trim();
    if (STATA_DATA_LOAD_RE.test(nextCmd)) break;
    if (/^keep\s+if\b/i.test(nextCmd)) {
      const cond = extractIfConditionFromCmd(nextCmd);
      if (cond && hasFiniteUpperBoundInCondition(cond, varName)) return true;
    } else if (!/^drop\s+if\b/i.test(nextCmd)) {
      break;
    }
  }
  return false;
}

function isStataSelfPropagatingArithReplace(cmd: string, varName: string): boolean {
  const m = cmd.match(/^replace\s+([a-zA-Z_]\w*)\s*=\s*(.+?)\s+if\s+/i);
  if (!m?.[1] || !m[2]) return false;
  if (m[1].toLowerCase() !== varName.toLowerCase()) return false;
  const rhs = m[2].trim();
  const esc = escapeRegExp(varName);
  if (!new RegExp(`\\b${esc}\\b`, "i").test(rhs)) return false;
  const strippedVar = rhs.replace(new RegExp(`\\b${esc}\\b`, "gi"), "1");
  return /^[\d.+\-*/^()\s]+$/.test(strippedVar);
}

function hasMissingGuardInExpr(expr: string, varName: string): boolean {
  const esc = escapeRegExp(varName);
  return (
    hasFiniteUpperBoundInCondition(expr, varName) ||
    new RegExp(`[!~]\\s*mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\\s*\\([^)]*\\b${esc}\\b[^)]*\\)`, "i").test(expr) ||
    new RegExp(
      `\\bmi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\\s*\\([^)]*\\b${esc}\\b[^)]*\\)\\s*(?:==\\s*0|(?:!=|~=)\\s*1)\\b`,
      "i",
    ).test(expr) ||
    new RegExp(`\\b0\\s*==\\s*mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\\s*\\([^)]*\\b${esc}\\b[^)]*\\)`, "i").test(expr) ||
    new RegExp(
      `\\binrange\\s*\\(\\s*${esc}\\s*,[^,)]+,\\s*(?!\\.(?:[a-z])?\\s*\\))\\S[^)]*\\)`,
      "i",
    ).test(expr) ||
    new RegExp(`\\b${esc}\\s*(?:<|!=|~=)\\s*\\.(?:[a-z])?(?!\\d)`, "i").test(expr) ||
    new RegExp(`(?:^|[^\\w.])\\.(?:[a-z])?\\s*(?:>|!=|~=)\\s*${esc}\\b`, "i").test(expr) ||
    /^(?:_n|_N|_merge|year|month|day|hour|count|obs|id)$/i.test(varName) ||
    /(?:^|_)(?:year|month|day|hour|date|obs|count)(?:$|_)/i.test(varName)
  );
}

function extractBalancedParenCalls(
  code: string,
  fnName: string,
): Array<{ full: string; inner: string }> {
  const results: Array<{ full: string; inner: string }> = [];
  const re = new RegExp(`\\b${escapeRegExp(fnName)}\\s*\\(`, "gi");
  let match: RegExpExecArray | null;
  while ((match = re.exec(code)) !== null) {
    const startIdx = match.index;
    const openIdx = code.indexOf("(", startIdx);
    if (openIdx < 0) continue;
    let depth = 1;
    let inDouble = false;
    let compoundDepth = 0;
    let closeIdx = -1;
    for (let i = openIdx + 1; i < code.length; i += 1) {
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
      if (ch === "(") depth += 1;
      else if (ch === ")") {
        depth -= 1;
        if (depth === 0) {
          closeIdx = i;
          break;
        }
      }
    }
    if (closeIdx > openIdx) {
      results.push({
        full: code.slice(startIdx, closeIdx + 1),
        inner: code.slice(openIdx + 1, closeIdx),
      });
    }
  }
  return results;
}

const STATA_R_SCALAR_RETURN_RE = /\br\((?:mean|sd|min|max|p50|Var|sum)\)/;
const STATA_SUM_RESET_RE =
  /^(?:su(?:m(?:m(?:a(?:r(?:i(?:z(?:e)?)?)?)?)?)?)?|count|tab(?:ulate)?|mean|reg(?:ress)?|reghdfe|xtreg|areg|ivregress|logit|probit|stcox)\b/i;

function auditStataEconEpiPatterns(
  fileName: string,
  statements: readonly StataLogicalStatement[],
): CodeAuditFinding[] {
  const findings: CodeAuditFinding[] = [];
  const cleanedCmds = statements.map((s) =>
    stripStataCommandPrefixes(s.code).replace(/;$/, "").trim(),
  );

  const topLocals = new Set<string>();
  const topNumericLocals = new Map<string, number>();
  const knownNumSyms = new Set<string>();
  let inProgram = false;
  let progName = "";
  let progLocals = new Set<string>();

  let knownNonMissing = new Set<string>();
  let copiedFromEpi = new Map<string, string>();
  let definedDataVars = new Set<string>();
  const definedScalars = new Set<string>();
  let hasUnfilteredMerge = false;
  let mergeLine = -1;
  let mergeStmtIdx = -1;
  let hasComplexSvyset = false;
  let manualProductVars = new Map<string, [string, string]>();
  type ManualIntModel = {
    prod: string;
    v1: string;
    v2: string;
    estLine: number;
    estCmd: string;
    reported: boolean;
  };
  let lastManualInteractionModel: ManualIntModel | null = null;
  const storedManualModels = new Map<string, ManualIntModel>();
  let inMiStackedStyle = false;
  let hasMiImpute = false;
  let miSingleAddTargets = new Map<string, number>();
  const epiPreserveStack: Array<{
    knownNonMissing: Set<string>;
    copiedFromEpi: Map<string, string>;
    definedDataVars: Set<string>;
    hasUnfilteredMerge: boolean;
    mergeLine: number;
    mergeStmtIdx: number;
    hasComplexSvyset: boolean;
    manualProductVars: Map<string, [string, string]>;
    inMiStackedStyle: boolean;
    hasMiImpute: boolean;
    miSingleAddTargets: Map<string, number>;
  }> = [];

  for (let i = 0; i < statements.length; i += 1) {
    const stmt = statements[i];
    const cmd = cleanedCmds[i];
    if (!stmt || cmd === undefined) continue;
    const lineNum = stmt.line;
    const cmdNoStrings = stripStataStrings(cmd);

    if (/^preserve\b/i.test(cmd)) {
      epiPreserveStack.push({
        knownNonMissing: new Set(knownNonMissing),
        copiedFromEpi: new Map(copiedFromEpi),
        definedDataVars: new Set(definedDataVars),
        hasUnfilteredMerge,
        mergeLine,
        mergeStmtIdx,
        hasComplexSvyset,
        manualProductVars: new Map(manualProductVars),
        inMiStackedStyle,
        hasMiImpute,
        miSingleAddTargets: new Map(miSingleAddTargets),
      });
      continue;
    } else if (/^restore\b/i.test(cmd)) {
      const keepSnap = /\bpreserve\b/i.test(stataOptionsAfterComma(cmd));
      const snap = keepSnap
        ? epiPreserveStack[epiPreserveStack.length - 1]
        : epiPreserveStack.pop();
      if (snap) {
        knownNonMissing = new Set(snap.knownNonMissing);
        copiedFromEpi = new Map(snap.copiedFromEpi);
        definedDataVars = new Set(snap.definedDataVars);
        hasUnfilteredMerge = snap.hasUnfilteredMerge;
        mergeLine = snap.mergeLine;
        mergeStmtIdx = snap.mergeStmtIdx;
        hasComplexSvyset = snap.hasComplexSvyset;
        manualProductVars = new Map(snap.manualProductVars);
        inMiStackedStyle = snap.inMiStackedStyle;
        hasMiImpute = snap.hasMiImpute;
        miSingleAddTargets = new Map(snap.miSingleAddTargets);
      } else {
        hasUnfilteredMerge = false;
        mergeLine = -1;
        mergeStmtIdx = -1;
        hasComplexSvyset = false;
        manualProductVars.clear();
        inMiStackedStyle = false;
        hasMiImpute = false;
        miSingleAddTargets.clear();
        knownNonMissing.clear();
        copiedFromEpi.clear();
        definedDataVars.clear();
      }
      lastManualInteractionModel = null;
      continue;
    } else if (STATA_DATA_LOAD_RE.test(cmd)) {
      hasUnfilteredMerge = false;
      mergeLine = -1;
      mergeStmtIdx = -1;
      hasComplexSvyset = false;
      manualProductVars.clear();
      lastManualInteractionModel = null;
      inMiStackedStyle = false;
      hasMiImpute = false;
      miSingleAddTargets.clear();
      knownNonMissing.clear();
      copiedFromEpi.clear();
      definedDataVars.clear();
    } else if (/^(?:collapse|contract)\b/i.test(cmd)) {
      if (/^collapse\b/i.test(cmd)) {
        knownNonMissing.clear();
        for (const cv of extractCollapseCountVars(cmd)) {
          knownNonMissing.add(cv);
        }
      } else {
        const freqOpt = stataOptionsAfterComma(cmd).match(/\bfreq\s*\(\s*([a-zA-Z_]\w*)\s*\)/i);
        knownNonMissing.clear();
        knownNonMissing.add((freqOpt?.[1] ?? "_freq").toLowerCase());
      }
    } else if (/^mer(?:g(?:e)?)?\s+/i.test(cmd)) {
      const opts = stataOptionsAfterComma(cmd);
      const restrictsToMatched =
        /\bkeep\s*\(\s*(?:3|match|matched)\s*\)/i.test(opts) ||
        /\bassert\s*\(\s*(?:3|match|matched)\s*\)/i.test(opts);
      if (!restrictsToMatched) {
        hasUnfilteredMerge = true;
        mergeLine = lineNum;
        mergeStmtIdx = i;
      }
    } else if (
      hasUnfilteredMerge &&
      (/^(?:keep\s+if|drop\s+if)\s+.*_m(?:erge)?\b/i.test(cmd))
    ) {
      hasUnfilteredMerge = false;
      mergeStmtIdx = -1;
    }

    const scalarDef = cmdNoStrings.match(/^sca(?:l(?:a(?:r)?)?)?\s+([a-zA-Z_]\w*)\s*=\s*(.+)$/i);
    if (scalarDef?.[1]) {
      definedScalars.add(scalarDef[1].toLowerCase());
      if (scalarDef[2] && /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*$/.test(scalarDef[2].trim())) {
        knownNonMissing.add(scalarDef[1].toLowerCase());
      }
    }
    const markEpiM = cmd.match(/^(?:mark|marksample)\s+([a-zA-Z_]\w*)\b/i);
    if (markEpiM?.[1]) knownNonMissing.add(markEpiM[1].toLowerCase());
    {
      const locNumM = cmd.match(/^loc(?:a(?:l)?)?\s+([a-zA-Z_]\w*)\s*(?:=\s*|\s+)([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*$/i);
      if (locNumM?.[1]) knownNumSyms.add(locNumM[1].toLowerCase());
      const keepM = cmd.match(/^keep\s+if\s+(.+)$/i);
      const assertM = cmd.match(/^assert\s+(.+)$/i);
      const dropM = cmd.match(/^drop\s+if\s+(.+)$/i);
      const nonMissCond =
        keepM?.[1] && !keepM[1].includes("|")
          ? keepM[1]
          : assertM?.[1] && !assertM[1].includes("|")
            ? assertM[1]
            : null;
      if (nonMissCond) {
        for (const m of nonMissCond.matchAll(/\b([a-zA-Z_]\w*)\s*(?:<\s*\.|(?:!=|~=)\s*\.(?![a-zA-Z0-9_]))/g)) {
          if (m[1]) knownNonMissing.add(m[1].toLowerCase());
        }
        for (const m of nonMissCond.matchAll(/(?:!|~)\s*mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\s*\(([^)]+)\)/gi)) {
          if (m[1]) {
            for (const tok of m[1].split(",")) {
              if (/^[a-zA-Z_]\w*$/.test(tok.trim())) knownNonMissing.add(tok.trim().toLowerCase());
            }
          }
        }
        for (const m of nonMissCond.matchAll(/\b([a-zA-Z_]\w*)\s*<=?\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)\b/g)) {
          if (m[1]) knownNonMissing.add(m[1].toLowerCase());
        }
        for (const m of nonMissCond.matchAll(/\binrange\s*\(\s*([a-zA-Z_]\w*)\s*,[^,)]+,\s*(?!\.(?:[a-z])?\s*\))\S[^)]*\)/gi)) {
          if (m[1]) knownNonMissing.add(m[1].toLowerCase());
        }
        for (const m of nonMissCond.matchAll(/\b([a-zA-Z_]\w*)\s*==\s*(?:tm|td|tq|tw)\s*\([^)]+\)/gi)) {
          if (m[1]) knownNonMissing.add(m[1].toLowerCase());
        }
      } else if (dropM?.[1] && !dropM[1].includes("&") && !dropM[1].includes("|")) {
        const c = dropM[1].trim();
        const dm =
          c.match(/^mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\s*\(\s*([a-zA-Z_]\w*)\s*\)$/i)?.[1] ??
          c.match(/^([a-zA-Z_]\w*)\s*(?:(?:==|>=)\s*\.(?![a-zA-Z0-9_])|>=?\s*-?\d+(?:\.\d+)?)$/)?.[1];
        if (dm) knownNonMissing.add(dm.toLowerCase());
      }
      const feM = cmd.match(/^fore(?:a(?:c(?:h)?)?)?\s+([a-zA-Z_]\w*)\s+of\s+varlist\s+(.+?)\{/i);
      if (feM?.[1] && feM[2]) {
        const lv = feM[1];
        const body1 = cleanedCmds[i + 1] ?? "";
        if (
          new RegExp(
            `^replace\\s+\`${escapeRegExp(lv)}'\\s*=\\s*[+-]?\\d+(?:\\.\\d+)?\\s+if\\s+(?:mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\\s*\\(\\s*\`${escapeRegExp(lv)}'\\s*\\)|\`${escapeRegExp(lv)}'\\s*==\\s*\\.)`,
            "i",
          ).test(body1)
        ) {
          for (const tok of feM[2].trim().split(/\s+/)) {
            const base = tok.replace(/\*$/, "").toLowerCase();
            if (/^[a-z_]\w*$/.test(base)) knownNonMissing.add(base);
          }
        }
      }
    }
    const renameDef = cmdNoStrings.match(/^ren(?:a(?:m(?:e)?)?)?\s+[a-zA-Z_]\w*\s+([a-zA-Z_]\w*)\b/i);
    if (renameDef?.[1]) {
      definedDataVars.add(renameDef[1].toLowerCase());
    }
    const egenDef = cmdNoStrings.match(
      /^g?eg(?:e(?:n)?)?\s+(?:(?:byte|int|long|float|double|str(?:\d+|L))\s+)?([a-zA-Z_]\w*)\s*=/i,
    );
    if (egenDef?.[1]) {
      definedDataVars.add(egenDef[1].toLowerCase());
      if (STATA_EGEN_ROWTOTAL_RE.test(cmd)) {
        const opts = stataOptionsAfterComma(cmd);
        const allowsMissing = /\bm(?:i(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?)?\b/i.test(opts);
        if (!allowsMissing && !hasTopLevelQualifier(extractTopLevelExprBeforeComma(cmd))) {
          knownNonMissing.add(egenDef[1].toLowerCase());
        }
      } else if (STATA_EGEN_NONMISS_RE.test(cmd)) {
        if (!hasTopLevelQualifier(extractTopLevelExprBeforeComma(cmd))) {
          knownNonMissing.add(egenDef[1].toLowerCase());
        }
      }
    }

    const boolGenMatch = cmd.match(STATA_GEN_ASSIGN_RE);
    if (boolGenMatch?.[1] && boolGenMatch[2]) {
      const destLower = boolGenMatch[1].toLowerCase();
      definedDataVars.add(destLower);
      const rhsRaw = boolGenMatch[2].trim();
      if (
        !hasTopLevelQualifier(rhsRaw) &&
        (isGuaranteedNonMissingStataExpr(rhsRaw, knownNonMissing, knownNumSyms) ||
          /^\(?\s*[a-zA-Z_]\w*\s*(?:==|!=|~=|<|<=|>|>=)\s*(?:[+-]?\d+(?:\.\d+)?|"[^"]*"|\.)\s*\)?$/.test(
            rhsRaw,
          ) ||
          /^in(?:list|range)\s*\(/i.test(rhsRaw))
      ) {
        knownNonMissing.add(destLower);
      } else {
        knownNonMissing.delete(destLower);
      }
      if (!hasTopLevelQualifier(rhsRaw) && /^[a-zA-Z_]\w*$/.test(rhsRaw)) {
        copiedFromEpi.set(destLower, rhsRaw.toLowerCase());
      } else {
        copiedFromEpi.delete(destLower);
      }
    } else {
      const repFillMatch = cmd.match(/^replace\s+([a-zA-Z_]\w*)\s*=\s*(.+)$/i);
      if (repFillMatch?.[1] && repFillMatch[2]) {
        const varLower = repFillMatch[1].toLowerCase();
        const rhsRaw = repFillMatch[2].trim();
        const isMissingRhs = /^\.(?:[a-z])?(?:\s|$)/i.test(rhsRaw);
        const exprPart = rhsRaw.replace(/\s+(?:if|in)\b[\s\S]*$/i, "").trim();
        const exprSafe = isGuaranteedNonMissingStataExpr(exprPart, knownNonMissing, knownNumSyms);
        const srcCopy = copiedFromEpi.get(varLower);
        const fillsOwnMiss =
          new RegExp(
            `\\bif\\s+\\(?\\s*(?:mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\\s*\\(\\s*${escapeRegExp(repFillMatch[1])}\\s*\\)|${escapeRegExp(repFillMatch[1])}\\s*(?:==|>=)\\s*\\.)\\s*\\)?\\s*$`,
            "i",
          ).test(rhsRaw) ||
          new RegExp(
            `\\bif\\s+\\(?\\s*inlist\\s*\\(\\s*${escapeRegExp(repFillMatch[1])}\\s*,[^)]*\\.(?![a-zA-Z0-9_])[^)]*\\)\\s*\\)?\\s*$`,
            "i",
          ).test(rhsRaw);
        const fillsSrcCopyMiss =
          srcCopy !== undefined &&
          new RegExp(
            `\\bif\\s+.*(?:mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\\s*\\(\\s*${escapeRegExp(srcCopy)}\\s*\\)|${escapeRegExp(srcCopy)}\\s*(?:==|>=)\\s*\\.(?![a-zA-Z0-9_]))`,
            "i",
          ).test(rhsRaw);
        const unconditionalSafe = !hasTopLevelQualifier(rhsRaw) && exprSafe;
        if (!isMissingRhs && exprSafe && (fillsOwnMiss || fillsSrcCopyMiss || unconditionalSafe)) {
          knownNonMissing.add(varLower);
        } else if (isMissingRhs || !exprSafe) {
          knownNonMissing.delete(varLower);
        }
      }
    }

    const ifCond = extractIfConditionFromCmd(cmd);
    if (ifCond) {
      const parts = splitTopLevelAndParts(ifCond);
      if (parts && parts.length >= 2) {
        const eqs = new Map<string, string>();
        const neqs = new Map<string, string>();
        const lowerBounds = new Map<string, { val: number; strict: boolean }>();
        const upperBounds = new Map<string, { val: number; strict: boolean }>();
        let contradictedDesc: string | null = null;

        for (const p of parts) {
          const cleanP = stripOuterParens(p);
          const eqM = cleanP.match(
            /^([a-zA-Z_]\w*)\s*==\s*(\.(?:[a-z])?|[+-]?(?:\d+(?:\.\d+)?|\.\d+)|"[^"]*")$/,
          );
          if (eqM?.[1] && eqM[2]) {
            const key = `${eqM[1].toLowerCase()}=${eqM[2]}`;
            eqs.set(key, `${eqM[1]} == ${eqM[2]}`);
            if (neqs.has(key)) {
              contradictedDesc = `${eqM[1]} == ${eqM[2]} and ${eqM[1]} != ${eqM[2]}`;
              break;
            }
          }
          const neqM = cleanP.match(
            /^([a-zA-Z_]\w*)\s*(?:!=|~=)\s*(\.(?:[a-z])?|[+-]?(?:\d+(?:\.\d+)?|\.\d+)|"[^"]*")$/,
          );
          if (neqM?.[1] && neqM[2]) {
            const key = `${neqM[1].toLowerCase()}=${neqM[2]}`;
            neqs.set(key, `${neqM[1]} != ${neqM[2]}`);
            if (eqs.has(key)) {
              contradictedDesc = `${neqM[1]} == ${neqM[2]} and ${neqM[1]} != ${neqM[2]}`;
              break;
            }
          }
          const lbM = cleanP.match(
            /^([a-zA-Z_]\w*)\s*(>=?)\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))$/,
          );
          if (lbM?.[1] && lbM[2] && lbM[3]) {
            const vl = lbM[1].toLowerCase();
            const val = Number(lbM[3]);
            const strict = lbM[2] === ">";
            const prev = lowerBounds.get(vl);
            if (!prev || val > prev.val || (val === prev.val && strict)) {
              lowerBounds.set(vl, { val, strict });
            }
          }
          const ubM = cleanP.match(
            /^([a-zA-Z_]\w*)\s*(<=?)\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))$/,
          );
          if (ubM?.[1] && ubM[2] && ubM[3]) {
            const vl = ubM[1].toLowerCase();
            const val = Number(ubM[3]);
            const strict = ubM[2] === "<";
            const prev = upperBounds.get(vl);
            if (!prev || val < prev.val || (val === prev.val && strict)) {
              upperBounds.set(vl, { val, strict });
            }
          }
        }

        if (!contradictedDesc) {
          for (const [vl, lb] of lowerBounds.entries()) {
            const ub = upperBounds.get(vl);
            if (ub && (lb.val > ub.val || (lb.val === ub.val && (lb.strict || ub.strict)))) {
              contradictedDesc = `${vl} ${lb.strict ? ">" : ">="} ${lb.val} and ${vl} ${ub.strict ? "<" : "<="} ${ub.val}`;
              break;
            }
          }
        }

        if (contradictedDesc) {
          findings.push({
            id: `stata-contradictory-if-${fileName}-${lineNum}`,
            file: fileName,
            line: lineNum,
            rule: "stata_contradictory_if",
            severity: "HIGH",
            title: `Unsatisfiable \`if\` condition (${contradictedDesc})`,
            snippet: cmd.slice(0, 160),
            explanation: `The \`if\` conjunction at line ${lineNum} requires mutually exclusive conditions (${contradictedDesc}), so this statement can never match any observation (dead cleaning/filtering code).`,
          });
        }
      }
    }

    if (/^(?:g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?|replace)\s+/i.test(cmd)) {
      let emittedCondBoolOnLine = false;
      const condCalls = extractBalancedParenCalls(cmd, "cond");
      for (const call of condCalls) {
        const cArgs = splitTopLevelCommas(call.inner);
        const condExpr = cArgs[0];
        const trueBranch = cArgs[1]?.trim() ?? "";
        const falseBranch = cArgs[2]?.trim() ?? "";
        if (!condExpr || (cArgs.length !== 3 && cArgs.length !== 4)) continue;
        const gtM = condExpr.match(/\b([a-zA-Z_]\w*)\s*(>=?)\s*(-?\d+(?:\.\d+)?)\b/);
        if (gtM?.[1] && gtM[2] && gtM[3]) {
          const v = gtM[1];
          const isMissingPropagatingIdempotentCond =
            /^\.(?:[a-z])?$/i.test(falseBranch) && exprPropagatesVarMissing(trueBranch, v);
          const andParts = !condExpr.includes("|") ? splitTopLevelAndParts(condExpr) : null;
          const hasConjoinedMissingPropagatingUpperBound =
            andParts !== null &&
            andParts.some((part) => {
              const ub = part
                .trim()
                .match(/^(.+?)\s*<=?\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))$/);
              return ub?.[1] !== undefined && exprPropagatesVarMissing(ub[1], v);
            });
          if (
            !isMissingPropagatingIdempotentCond &&
            !hasConjoinedMissingPropagatingUpperBound &&
            !knownNonMissing.has(v.toLowerCase()) &&
            !hasMissingGuardInExpr(condExpr, v) &&
            !(ifCond && hasMissingGuardInExpr(ifCond, v))
          ) {
            emittedCondBoolOnLine = true;
            findings.push({
              id: `stata-cond-bool-gt-${fileName}-${lineNum}`,
              file: fileName,
              line: lineNum,
              rule: "stata_cond_bool_missing_gt",
              severity: "HIGH",
              title: `Stata \`cond(${v} ${gtM[2]} ${gtM[3]}, ...)\` classifies missing values (\`.\` = +∞) as true`,
              snippet: cmd.slice(0, 160),
              explanation: `In Stata, missing numeric values (\`.\`, \`.a\`–\`.z\`) compare greater than any finite number. Inside \`cond(...)\`, \`${v} ${gtM[2]} ${gtM[3]}\` evaluates to true (not missing) when \`${v}\` is missing, silently assigning missing observations to the true branch.`,
            });
            break;
          }
        }
      }

      if (!emittedCondBoolOnLine && !ifCond) {
        const rhsMatch = cmd.match(
          /^(?:g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?|replace)\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*)\s*=\s*(.+)$/i,
        );
        if (rhsMatch?.[1] && rhsMatch[2] && !hasTopLevelQualifier(rhsMatch[2])) {
          const destTarget = rhsMatch[1];
          const rhsStripped = stripOuterParens(rhsMatch[2].trim());
          const boolGtM = rhsStripped.match(
            /^([a-zA-Z_]\w*)\s*(>=?)\s*(-?\d+(?:\.\d+)?)$/,
          );
          const boolVarGtM = !boolGtM
            ? rhsStripped.match(
                /^([a-zA-Z_]\w*)\s*(>=?)\s*([a-zA-Z_]\w*)$/,
              )
            : null;
          const activeV = boolGtM?.[1] ?? boolVarGtM?.[1];
          const activeOp = boolGtM?.[2] ?? boolVarGtM?.[2];
          const activeRhs = boolGtM?.[3] ?? boolVarGtM?.[3];
          const isVarVsVar = boolVarGtM !== null;
          const varVsVarLikelyThreshold =
            !isVarVsVar ||
            /(?:med(?:ian)?|mean|avg|pct|p\d+|quant|thresh|cut|bound|limit|min|max|sd|std|base)/i.test(
              activeRhs ?? "",
            );
          if (activeV && activeOp && activeRhs && varVsVarLikelyThreshold) {
            const vEsc = escapeRegExp(activeV);
            const tEsc = escapeRegExp(destTarget);
            const resetRe = new RegExp(
              `^replace\\s+${tEsc}\\s*=\\s*\\.(?:[a-z])?\\s+if\\s+.*(?:\\bmi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\\s*\\([^)]*\\b${vEsc}\\b[^)]*\\)|\\b${vEsc}\\s*(?:==|>=)\\s*\\.(?![a-zA-Z0-9_]))`,
              "i",
            );
            let hasSubsequentReset = false;
            for (let k = i + 1; k <= Math.min(cleanedCmds.length - 1, i + 3); k += 1) {
              if (resetRe.test(cleanedCmds[k] ?? "")) {
                hasSubsequentReset = true;
                break;
              }
            }
            if (
              !hasSubsequentReset &&
              !knownNonMissing.has(activeV.toLowerCase()) &&
              !hasMissingGuardInExpr(rhsStripped, activeV)
            ) {
              findings.push({
                id: `stata-cond-bool-gt-${fileName}-${lineNum}`,
                file: fileName,
                line: lineNum,
                rule: "stata_cond_bool_missing_gt",
                severity: "HIGH",
                title: `Boolean comparison \`${activeV} ${activeOp} ${activeRhs}\` codes missing values (\`.\` = +∞) as 1`,
                snippet: cmd.slice(0, 160),
                explanation: `Assigning \`${rhsMatch[2].trim()}\` without \`& !missing(${activeV})\`, \`& ${activeV} < .\`, or an \`if\` guard evaluates to \`1\` whenever \`${activeV}\` is missing because Stata orders numeric missing values as +∞.`,
              });
            }
          }
        }
      }
    }

    if (STATA_PROGRAM_DEF_RE.test(cmdNoStrings)) {
      inProgram = true;
      const pm = cmdNoStrings.match(
        /^pr(?:ogram)?(?:\s+def(?:ine)?)?\s+([a-zA-Z_]\w*)/i,
      );
      progName = pm?.[1] ?? "";
      progLocals = new Set<string>();
    } else if (inProgram && /^end\b/i.test(cmdNoStrings)) {
      inProgram = false;
      progName = "";
      progLocals = new Set<string>();
    } else if (!inProgram) {
      const lm = cmd.match(/^loc(?:al)?\s+([a-zA-Z_]\w*)(?:\s*=\s*(-?\d+)\b|\s|$)/i);
      if (lm?.[1]) {
        topLocals.add(lm[1]);
        if (lm[2] !== undefined) {
          topNumericLocals.set(lm[1], Number(lm[2]));
        } else {
          topNumericLocals.delete(lm[1]);
        }
      }
    } else {
      const lm = cmd.match(/^(?:c_)?loc(?:al)?\s+(?:\+\+|--)?([a-zA-Z_]\w*)\b/i);
      if (lm?.[1]) progLocals.add(lm[1]);
      if (/^syntax\b/i.test(cmd)) {
        for (const m of cmd.matchAll(/\b([a-zA-Z_]\w*)\s*\(/g)) {
          if (m[1]) progLocals.add(m[1].toLowerCase());
        }
        for (const m of cmd.matchAll(
          /\b(varlist|namelist|varname|newvarname|anything|if|in|using|weight|exp)\b/gi,
        )) {
          if (m[1]) progLocals.add(m[1].toLowerCase());
        }
      }
      if (/^(?:args|tempvar|tempname|tempfile)\b/i.test(cmd)) {
        for (const tok of cmd.split(/\s+/).slice(1)) {
          const cleanTok = tok.replace(/[^a-zA-Z0-9_]/g, "");
          if (cleanTok) progLocals.add(cleanTok);
        }
      }
      const loopBind = cmd.match(
        /^(?:forv(?:a(?:l(?:u(?:e(?:s)?)?)?)?)?|fore(?:a(?:c(?:h)?)?)?)\s+([a-zA-Z_]\w*)\b/i,
      );
      if (loopBind?.[1]) progLocals.add(loopBind[1]);

      const ofLoc = cmd.match(/\bof\s+local\s+([a-zA-Z_]\w*)\b/i);
      if (
        ofLoc?.[1] &&
        topLocals.has(ofLoc[1]) &&
        !progLocals.has(ofLoc[1]) &&
        !progLocals.has(ofLoc[1].toLowerCase())
      ) {
        findings.push({
          id: `stata-local-scope-prog-${fileName}-${lineNum}`,
          file: fileName,
          line: lineNum,
          rule: "stata_local_scope_in_program",
          severity: "CRITICAL",
          title: `Top-level \`local ${ofLoc[1]}\` is out of scope inside \`program ${progName}\``,
          snippet: cmd.slice(0, 160),
          explanation: `Stata \`local\` macros are strictly scoped to the enclosing do-file or \`program define\` block. Inside \`program ${progName}\`, \`of local ${ofLoc[1]}\` silently evaluates to empty \`""\`, causing the loop to execute zero iterations unless passed via \`syntax\` or a \`global\`.`,
        });
      }
    }

    const inlistCalls = extractBalancedParenCalls(cmd, "inlist");
    for (const call of inlistCalls) {
      const iArgs = splitTopLevelCommas(call.inner);
      if (iArgs.length >= 11) {
        const strArgs = iArgs.slice(1).filter((a) => /^"(?:[^"]*)"$|^`".*"'$/.test(a.trim()));
        if (strArgs.length >= 10) {
          findings.push({
            id: `stata-inlist-string-limit-${fileName}-${lineNum}`,
            file: fileName,
            line: lineNum,
            rule: "stata_inlist_string_limit",
            severity: "HIGH",
            title: `String \`inlist()\` called with ${iArgs.length} arguments (Stata limit is 10)`,
            snippet: cmd.slice(0, 160),
            explanation: `Stata's \`inlist(z, a, b, ...)\` enforces a maximum of 10 total arguments (1 target plus 9 string values) for string comparisons and fails with \`r(103)\` when given ${iArgs.length} arguments. Split into \`inlist(...) | inlist(...)\`.`,
          });
        }
      }
    }

    const fvNegMatch = cmd.match(
      /^forv(?:a(?:l(?:u(?:e(?:s)?)?)?)?)?\s+([a-zA-Z_]\w*)\s*=\s*(-\d+|`([a-zA-Z_]\w*)')\s*\//i,
    );
    if (fvNegMatch?.[1] && fvNegMatch[2]) {
      const loopVar = fvNegMatch[1];
      const startVal = fvNegMatch[3]
        ? topNumericLocals.get(fvNegMatch[3])
        : Number(fvNegMatch[2]);
      if (startVal !== undefined && startVal < 0) {
        for (let j = i + 1; j < Math.min(statements.length, i + 8); j += 1) {
          const bodyStmt = statements[j];
          const bodyCmd = cleanedCmds[j];
          if (!bodyStmt || bodyCmd === undefined) continue;
          if (bodyCmd === "}") break;
          if (
            new RegExp(
              `^(?:g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?|replace|drop)\\s+(?:(?:byte|int|long|float|double)\\s+)?[a-zA-Z_]\\w*\`${escapeRegExp(loopVar)}'(?![a-zA-Z0-9_])`,
              "i",
            ).test(bodyCmd)
          ) {
            findings.push({
              id: `stata-neg-varname-${fileName}-${bodyStmt.line}`,
              file: fileName,
              line: bodyStmt.line,
              rule: "stata_negative_macro_varname",
              severity: "HIGH",
              title: `Negative loop index \`\`${loopVar}'\` interpolated into Stata variable name`,
              snippet: bodyCmd.slice(0, 160),
              explanation: `The \`forvalues\` loop at line ${lineNum} starts at ${startVal}, so expanding \`\`${loopVar}'\` directly inside a variable name produces an illegal hyphen (\`-\`) and fails with \`invalid name r(198)\` in Stata.`,
            });
            break;
          }
        }
      }
    }
    const litNegVar = cmd.match(
      /^(?:g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?|replace|drop)\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*-\d+)\b/i,
    );
    if (litNegVar?.[1]) {
      findings.push({
        id: `stata-neg-varname-${fileName}-${lineNum}`,
        file: fileName,
        line: lineNum,
        rule: "stata_negative_macro_varname",
        severity: "HIGH",
        title: `Illegal hyphen in Stata variable name \`${litNegVar[1]}\``,
        snippet: cmd.slice(0, 160),
        explanation: `Stata variable names cannot contain \`-\` (parsed as subtraction). \`${litNegVar[1]}\` raises \`invalid name r(198)\` when executed in Stata.`,
      });
    }

    const sumMatch = cmdNoStrings.match(
      /^(?:su|sum|summ|summa|summar|summari|summariz|summarize)\s+([^,]+?)(?:,|$)/i,
    );
    if (sumMatch?.[1]) {
      const preQual = sumMatch[1].replace(/\s+(?:if|in)\b[\s\S]*$/i, "").trim();
      const vars = preQual
        .split(/\s+/)
        .filter((tok) => /^[a-zA-Z_]\w*$/.test(tok));
      if (vars.length >= 2) {
        for (let j = i + 1; j <= Math.min(statements.length - 1, i + 5); j += 1) {
          const nextStmt = statements[j];
          const nextCmd = cleanedCmds[j];
          if (!nextStmt || nextCmd === undefined) continue;
          if (STATA_SUM_RESET_RE.test(nextCmd)) break;
          if (STATA_R_SCALAR_RETURN_RE.test(nextCmd)) {
            findings.push({
              id: `stata-multivar-sum-r-${fileName}-${nextStmt.line}`,
              file: fileName,
              line: nextStmt.line,
              rule: "stata_summarize_multivar_r_return",
              severity: "HIGH",
              title: `\`r()\` scalar referenced after multi-variable \`summarize\` (${vars.length} variables)`,
              snippet: nextCmd.slice(0, 160),
              explanation: `\`summarize ${vars.join(" ")}\` at line ${lineNum} overwrites \`r()\` for each variable in sequence, leaving only the last variable (\`${vars[vars.length - 1]}\`) stored in \`r(mean)\`/\`r(sd)\`/\`r(min)\`/\`r(max)\`.`,
            });
            break;
          }
        }
      }
    }

    if (hasUnfilteredMerge) {
      const bareIfMatch = cmd.match(/^(keep|drop)\s+if\s+([a-zA-Z_]\w*)\s*$/i);
      if (bareIfMatch?.[1] && bareIfMatch[2]) {
        const bareVar = bareIfMatch[2];
        const bareLower = bareVar.toLowerCase();
        if (
          !knownNonMissing.has(bareLower) &&
          !/^_m(?:erge)?$/i.test(bareVar)
        ) {
          findings.push({
            id: `stata-bare-if-merge-${fileName}-${lineNum}`,
            file: fileName,
            line: lineNum,
            rule: "stata_bare_if_truthy_after_merge",
            severity: "HIGH",
            title: `Bare \`${bareIfMatch[1]} if ${bareVar}\` after unrestricted \`merge\` treats missing \`.\` as true`,
            snippet: cmd.slice(0, 160),
            explanation: `The \`merge\` at line ${mergeLine} did not restrict to matched rows (\`keep(3)\`), leaving unmatched observations with missing \`.\`. Because Stata evaluates missing values as truthy in \`${bareIfMatch[1]} if ${bareVar}\`, unmatched rows are silently ${bareIfMatch[1].toLowerCase() === "keep" ? "retained" : "dropped"} unless guarded with \`== 1\`.`,
          });
        }
      }
    }

    const scale1 = cmd.match(
      /^replace\s+([a-zA-Z_]\w*)\s*=\s*\1\s*\/\s*(\d+(?:\.\d+)?)\s+if\s+\1\s*(>=?)\s*(\d+(?:\.\d+)?)\s*$/i,
    );
    if (scale1?.[1] && scale1[2] && scale1[4] && i + 1 < statements.length) {
      const nextStmt = statements[i + 1];
      const nextCmd = cleanedCmds[i + 1];
      const scale2 = nextCmd?.match(
        /^replace\s+([a-zA-Z_]\w*)\s*=\s*\1\s*\/\s*(\d+(?:\.\d+)?)\s+if\s+\1\s*(>=?)\s*(\d+(?:\.\d+)?)\s*$/i,
      );
      if (
        nextStmt &&
        scale2?.[1] &&
        scale2[2] &&
        scale2[4] &&
        scale2[1].toLowerCase() === scale1[1].toLowerCase()
      ) {
        const d1 = Number(scale1[2]);
        const t1 = Number(scale1[4]);
        const d2 = Number(scale2[2]);
        const t2 = Number(scale2[4]);
        if (d1 > 1 && d2 > 1 && t1 > 0 && t1 < t2) {
          findings.push({
            id: `stata-seq-scale-shadow-${fileName}-${lineNum}`,
            file: fileName,
            line: lineNum,
            rule: "stata_sequential_scaling_shadow",
            severity: "HIGH",
            title: `Ascending rescaling thresholds on \`${scale1[1]}\` (\`>${t1}\` before \`>${t2}\`)`,
            snippet: `${cmd} ;; ${nextCmd}`.slice(0, 160),
            explanation: `Dividing \`${scale1[1]}\` by ${d1} for \`>${t1}\` before dividing by ${d2} for \`>${t2}\` shrinks values in (${t2}, ${t2 * d1}] below ${t2} so the second rule never fires on them, while values above ${t2 * d1} are divided by ${d1 * d2} instead of ${d2}. Apply descending thresholds first.`,
          });
        }
      }
    }

    const progIfMatch = cmdNoStrings.match(
      /^if\s+([a-zA-Z_]\w*)\s*(==|!=|~=|<=|>=|<|>)\s*[^\n]*\{\s*$/,
    );
    if (progIfMatch?.[1]) {
      const condVar = progIfMatch[1];
      const condLower = condVar.toLowerCase();
      if (
        definedDataVars.has(condLower) &&
        !definedScalars.has(condLower) &&
        !condVar.startsWith("_")
      ) {
        findings.push({
          id: `stata-if-cmd-var-${fileName}-${lineNum}`,
          file: fileName,
          line: lineNum,
          rule: "stata_if_cmd_on_var",
          severity: "HIGH",
          title: `Stata programming \`if ${condVar} ${progIfMatch[2]} ... {\` evaluates only observation 1`,
          snippet: cmd.slice(0, 160),
          explanation: `In Stata, the block \`if\` programming command evaluates a dataset variable (\`${condVar}\`) using only its first observation (\`${condVar}[1]\`), then either executes or skips the entire block for all rows. Use row-level \`if\` qualifiers inside the loop/command instead.`,
        });
      }
    }

    if (/^(?:g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?|replace)\s+/i.test(cmdNoStrings)) {
      const parenDivRe = /\(\(\s*([a-zA-Z_]\w*(?:\s*\+\s*[a-zA-Z_]\w*)+)\s*\/\s*(\d+)\s*\)\)/g;
      for (const pm of cmdNoStrings.matchAll(parenDivRe)) {
        const sumPart = pm[1];
        const denomStr = pm[2];
        if (!sumPart || !denomStr) continue;
        const terms = sumPart.split("+").map((t) => t.trim());
        const denom = Number(denomStr);
        if (denom >= 2 && denom === terms.length) {
          findings.push({
            id: `stata-misplaced-div-paren-${fileName}-${lineNum}`,
            file: fileName,
            line: lineNum,
            rule: "stata_misplaced_div_paren",
            severity: "HIGH",
            title: `Misplaced parenthesis in \`${pm[0]}\` divides only \`${terms[terms.length - 1]}\` by ${denom}`,
            snippet: cmd.slice(0, 160),
            explanation: `The double-parenthesized expression \`${pm[0]}\` divides only the last term (\`${terms[terms.length - 1]}\`) by ${denom} rather than averaging all ${denom} terms \`((${terms.join(" + ")})/${denom})\`.`,
          });
          break;
        }
      }
    }
    const spacedOpM = cmdNoStrings.match(
      /(?:\bif\b[^,]*|=[ \t]*[^=]*)(>|<)[ \t]+=(?=\s*[-+]?(?:\d|\.|[a-zA-Z_`]))/i,
    );
    if (spacedOpM?.[1]) {
      findings.push({
        id: `stata-spaced-relop-${fileName}-${lineNum}`,
        file: fileName,
        line: lineNum,
        rule: "stata_spaced_relational_op",
        severity: "HIGH",
        title: `Malformed spaced relational operator \`${spacedOpM[1]} =\` raises Stata syntax error`,
        snippet: cmd.slice(0, 160),
        explanation: `In Stata, relational operators \`>=\` and \`<=\` must not contain whitespace. Writing \`${spacedOpM[1]} =\` fails with \`invalid syntax r(198)\` when executed.`,
      });
    }

    if (/^svyset\b/i.test(cmdNoStrings)) {
      const svyOpts = stataOptionsAfterComma(cmdNoStrings);
      if (/\bclear\b/i.test(svyOpts)) {
        hasComplexSvyset = false;
      } else {
        const beforeComma = extractTopLevelExprBeforeComma(cmdNoStrings)
          .replace(/^svyset\s*/i, "")
          .replace(/\[[^\]]*\]/g, "")
          .trim();
        const firstTok = beforeComma.split(/\s+/)[0] ?? "";
        const hasExplicitPsu = /^[a-zA-Z_]\w*$/.test(firstTok) && firstTok !== "_n";
        const hasStrata = /\bstr(?:a(?:t(?:a)?)?)?\s*\(/i.test(svyOpts);
        hasComplexSvyset = hasExplicitPsu || hasStrata;
      }
    } else if (hasComplexSvyset && /^svy\b/i.test(cmdNoStrings)) {
      const svySplit = splitTopLevelColon(cmdNoStrings);
      if (svySplit) {
        const prefixHasSubpop = /\bsub(?:p(?:o(?:p)?)?)?\s*\(/i.test(svySplit.prefix);
        const innerSvyCmd = stripStataCommandPrefixes(svySplit.body).trim();
        const isSvyEstCmd =
          /^(?:reg(?:ress)?|logit|logistic|probit|ologit|oprobit|mlogit|poisson|nbreg|glm|stcox|streg|mean|prop(?:ortion)?|ratio|total|ta(?:b(?:ulate)?)?|ivreg(?:ress|2)?|tobit|intreg|heckman|biprobit|clogit|fracreg)\b/i.test(
            innerSvyCmd,
          );
        const innerIf = extractIfConditionFromCmd(innerSvyCmd);
        const isOnlyMissingFilter =
          innerIf !== null &&
          /^(?:e\s*\(\s*sample\s*\)|(?:!|~)\s*mi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\s*\([^)]+\)|[a-zA-Z_]\w*\s*(?:<|!=|~=)\s*\.(?:[a-z])?)$/i.test(
            innerIf.trim(),
          );
        if (!prefixHasSubpop && isSvyEstCmd && innerIf && !isOnlyMissingFilter) {
          findings.push({
            id: `stata-svy-if-subpop-${fileName}-${lineNum}`,
            file: fileName,
            line: lineNum,
            rule: "stata_svy_if_instead_of_subpop",
            severity: "HIGH",
            title: "Complex `svy:` estimation subsets with `if` instead of `subpop()`",
            snippet: cmd.slice(0, 160),
            explanation:
              "Under a complex survey design (`svyset` with PSU/strata), filtering a `svy:` command with an `if` qualifier drops observations outside the subpopulation before variance estimation, distorting PSU/strata counts and Taylor-linearized standard errors. Use `svy, subpop(if ...):` instead.",
          });
        }
      }
    }

    const manualProdGen = cmdNoStrings.match(
      /^g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*)\s*=\s*(.+)$/i,
    );
    if (manualProdGen?.[1] && manualProdGen[2] && !hasTopLevelQualifier(manualProdGen[2])) {
      const destL = manualProdGen[1].toLowerCase();
      const rhsClean = stripOuterParens(manualProdGen[2].trim());
      const prodM = rhsClean.match(/^([a-zA-Z_]\w*)\s*\*\s*([a-zA-Z_]\w*)$/);
      if (prodM?.[1] && prodM[2] && prodM[1].toLowerCase() !== prodM[2].toLowerCase()) {
        manualProductVars.set(destL, [prodM[1].toLowerCase(), prodM[2].toLowerCase()]);
      } else {
        manualProductVars.delete(destL);
      }
    } else if (/^drop\s+(?!if\b|in\b)/i.test(cmdNoStrings)) {
      for (const tok of cmdNoStrings.replace(/^drop\s+/i, "").split(/\s+/)) {
        manualProductVars.delete(tok.toLowerCase());
      }
    }

    const estStoreM = cmdNoStrings.match(/^est(?:imates)?\s+sto(?:re)?\s+([a-zA-Z_]\w*)\b/i) ??
      cmdNoStrings.match(/^eststo\s+([a-zA-Z_]\w*)\s*$/i);
    if (estStoreM?.[1] && !/^(?:clear|drop|dir)$/i.test(estStoreM[1])) {
      if (lastManualInteractionModel) {
        storedManualModels.set(estStoreM[1].toLowerCase(), lastManualInteractionModel);
      } else {
        storedManualModels.delete(estStoreM[1].toLowerCase());
      }
    }
    const estRestoreM = cmdNoStrings.match(/^est(?:imates)?\s+res(?:tore)?\s+([a-zA-Z_]\w*)\b/i);
    if (estRestoreM?.[1]) {
      lastManualInteractionModel = storedManualModels.get(estRestoreM[1].toLowerCase()) ?? null;
    }

    let estBody = cmdNoStrings;
    const estPrefixSplit = splitTopLevelColon(cmdNoStrings);
    if (estPrefixSplit && /^(?:eststo|svy|mi\s+est(?:imate)?|xi)\b/i.test(estPrefixSplit.prefix)) {
      estBody = stripStataCommandPrefixes(estPrefixSplit.body);
    }
    const estCmdM = estBody.match(
      /^(reg(?:ress)?|logit|logistic|probit|ologit|oprobit|mlogit|xtreg|reghdfe|areg|poisson|ppmlhdfe|nbreg|glm|tobit|biprobit|heckman|clogit|mixed|melogit|stcox)\s+(.+)$/i,
    );
    if (estCmdM?.[1] && estCmdM[2]) {
      const estCmdName = estCmdM[1].toLowerCase();
      const rhsOnly = extractTopLevelExprBeforeComma(estCmdM[2])
        .replace(/\s+(?:if|in)\b[\s\S]*$/i, "")
        .replace(/\[[^\]]*\]/g, "")
        .trim();
      const rawToks = rhsOnly.split(/\s+/).filter((t) => t.length > 0);
      const regToks = estCmdName === "stcox" ? rawToks : rawToks.slice(1);
      const hasFactorInteraction = regToks.some((t) => t.includes("#"));
      const bareVars = new Set(
        regToks
          .filter((t) => !t.includes("#"))
          .map((t) => t.replace(/^(?:[ic]|i[b]?\d+|o)\./i, "").toLowerCase())
          .filter((t) => /^[a-z_]\w*$/.test(t)),
      );
      let matchedManual: ManualIntModel | null = null;
      if (!hasFactorInteraction && manualProductVars.size > 0) {
        for (const [prod, [v1, v2]] of manualProductVars.entries()) {
          if (bareVars.has(prod) && (bareVars.has(v1) || bareVars.has(v2))) {
            matchedManual = { prod, v1, v2, estLine: lineNum, estCmd: estCmdName, reported: false };
            break;
          }
        }
      }
      lastManualInteractionModel = matchedManual;
      const inlineEststo = estPrefixSplit?.prefix.match(/^eststo\s+([a-zA-Z_]\w*)/i);
      if (inlineEststo?.[1] && matchedManual) {
        storedManualModels.set(inlineEststo[1].toLowerCase(), matchedManual);
      }
    } else if (/^margins\b/i.test(cmdNoStrings) && lastManualInteractionModel && !lastManualInteractionModel.reported) {
      const mOpts = stataOptionsAfterComma(cmdNoStrings);
      const { prod, v1, v2, estLine, estCmd } = lastManualInteractionModel;
      const dydxStar = /\bdydx\s*\(\s*\*\s*\)/i.test(mOpts);
      const mentionsConstituent = new RegExp(
        `\\b(?:dydx|eydx|dyex|eyex|at)\\s*\\([^)]*\\b(?:${escapeRegExp(v1)}|${escapeRegExp(v2)}|${escapeRegExp(prod)})\\b`,
        "i",
      ).test(mOpts);
      if (dydxStar || mentionsConstituent) {
        lastManualInteractionModel.reported = true;
        findings.push({
          id: `stata-manual-int-margins-${fileName}-${lineNum}`,
          file: fileName,
          line: lineNum,
          rule: "stata_manual_interaction_before_margins",
          severity: "HIGH",
          title: `Manual product \`${prod} = ${v1}*${v2}\` entered into \`${estCmd}\` before \`margins\``,
          snippet: cmd.slice(0, 160),
          explanation: `\`${prod}\` was pre-computed as \`${v1} * ${v2}\` and passed as a separate regressor into \`${estCmd}\` (line ${estLine}) instead of using Stata factor-variable interaction syntax (\`c.${v1}##c.${v2}\` or \`i.${v1}##c.${v2}\`). Consequently, \`margins\` treats \`${prod}\` as an independent covariate and omits the interaction derivative from the marginal effects of \`${v1}\` and \`${v2}\`.`,
        });
      }
    }

    if (/^mi\s+set\s+(?:mlong|flong)\b/i.test(cmdNoStrings)) {
      inMiStackedStyle = true;
      hasMiImpute = false;
      miSingleAddTargets.clear();
    } else if (/^mi\s+set\s+(?:wide|flongsep)\b/i.test(cmdNoStrings)) {
      inMiStackedStyle = false;
      hasMiImpute = false;
      miSingleAddTargets.clear();
    } else if (/^mi\s+(?:unset|extract)\b/i.test(cmdNoStrings)) {
      inMiStackedStyle = false;
      hasMiImpute = false;
      miSingleAddTargets.clear();
    } else if (/^mi\s+imp(?:u(?:t(?:e)?)?)?\s+/i.test(cmdNoStrings)) {
      hasMiImpute = true;
      const miOpts = stataOptionsAfterComma(cmdNoStrings);
      const hasAdd = /\badd\s*\(\s*\d+\s*\)/i.test(miOpts);
      const hasReplace = /\breplace\b/i.test(miOpts);
      const miMethodM = cmdNoStrings.match(
        /^mi\s+imp(?:u(?:t(?:e)?)?)?\s+([a-zA-Z_]\w*)\s+([a-zA-Z_]\w*)\b/i,
      );
      if (miMethodM?.[1] && miMethodM[2] && hasAdd && !hasReplace) {
        const methodL = miMethodM[1].toLowerCase();
        const targetL = miMethodM[2].toLowerCase();
        if (methodL !== "chained" && methodL !== "monotone" && methodL !== "mvn") {
          const priorOther = [...miSingleAddTargets.entries()].find(([v]) => v !== targetL);
          if (priorOther) {
            findings.push({
              id: `stata-mi-disjoint-add-${fileName}-${lineNum}`,
              file: fileName,
              line: lineNum,
              rule: "stata_mi_disjoint_add",
              severity: "HIGH",
              title: `Sequential univariate \`mi impute ..., add()\` on \`${targetL}\` after \`${priorOther[0]}\` creates disjoint imputation blocks`,
              snippet: cmd.slice(0, 160),
              explanation: `Calling univariate \`mi impute ${methodL} ${targetL} ..., add()\` after an earlier \`mi impute ..., add()\` on \`${priorOther[0]}\` (line ${priorOther[1]}) appends a separate block of imputations in which \`${priorOther[0]}\` remains unimputed (and vice versa). No single imputation ever contains both variables imputed jointly; use \`mi impute chained\` or \`mi impute monotone\` instead.`,
            });
          }
          miSingleAddTargets.set(targetL, lineNum);
        }
      }
    } else if (inMiStackedStyle && hasMiImpute && !inProgram) {
      const hasMiPrefix = /^mi\s+(?:est(?:imate)?|xeq|passive|predict|test|register|set|impute)\b/i.test(
        cmdNoStrings,
      );
      const isBareEstAfterMi =
        !hasMiPrefix &&
        /^(?:reg(?:ress)?|logit|logistic|probit|ologit|oprobit|mlogit|poisson|nbreg|stcox|streg|mixed|xtmixed|melogit|xtreg|reghdfe|areg)\s+/i.test(
          cmdNoStrings,
        );
      const ifMiCond = extractIfConditionFromCmd(cmdNoStrings);
      const filtersMiM = ifMiCond !== null && /\b_mi_m\b/i.test(ifMiCond);
      if (isBareEstAfterMi && !filtersMiM) {
        findings.push({
          id: `stata-mi-unpooled-est-${fileName}-${lineNum}`,
          file: fileName,
          line: lineNum,
          rule: "stata_mi_unpooled_est",
          severity: "HIGH",
          title: "Bare estimation command on stacked `mi` (`mlong`/`flong`) dataset without `mi estimate:`",
          snippet: cmd.slice(0, 160),
          explanation:
            "After `mi set mlong`/`flong` and `mi impute`, all `M + 1` copies of the dataset are stacked in memory. Running an estimation command directly without `mi estimate:` (or `if _mi_m == 0`) pools all original and imputed rows as independent observations, inflating `N` by `(M + 1)` and invalidating standard errors.",
        });
      }
    }

    if (
      /^(?:g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?|replace|keep|drop|egen)\b/i.test(
        cmdNoStrings,
      ) &&
      ifCond
    ) {
      const andParts = splitTopLevelAndParts(ifCond);
      if (andParts) {
        const assignM = cmdNoStrings.match(
          /^(?:g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?|replace)\s+(?:(?:byte|int|long|float|double)\s+)?([a-zA-Z_]\w*)\s*=\s*([^\s]+)\s+if\b/i,
        );
        const assignTarget = assignM?.[1];
        const assignVal = assignM?.[2];
        const isReplaceMissing = /^replace\s+[a-zA-Z_]\w*\s*=\s*\.(?:[a-z])?\s+if\b/i.test(
          cmdNoStrings,
        );
        const nearUnfilteredMerge =
          hasUnfilteredMerge && mergeStmtIdx >= 0 && i - mergeStmtIdx <= 20;
        for (const part of andParts) {
          const cleanP = stripOuterParens(part);
          const ltM = cleanP.match(/^([a-zA-Z_]\w*)\s*(<=?)\s*([a-zA-Z_]\w*)$/);
          if (!ltM?.[1] || !ltM[2] || !ltM[3]) continue;
          const lhsVar = ltM[1];
          const ltOp = ltM[2];
          const rhsVar = ltM[3];
          const rhsLower = rhsVar.toLowerCase();
          if (lhsVar.toLowerCase() === rhsLower) continue;
          if (
            assignTarget &&
            assignVal &&
            assignVal.toLowerCase() === lhsVar.toLowerCase() &&
            (assignTarget.toLowerCase() === rhsLower ||
              copiedFromEpi.get(assignTarget.toLowerCase()) === rhsLower)
          ) {
            continue;
          }
          if (
            isReplaceMissing &&
            assignTarget &&
            (assignTarget.toLowerCase() === rhsLower ||
              assignTarget.toLowerCase() === lhsVar.toLowerCase() ||
              copiedFromEpi.get(assignTarget.toLowerCase()) === rhsLower)
          ) {
            continue;
          }
          if (
            knownNonMissing.has(rhsLower) ||
            definedScalars.has(rhsLower) ||
            hasMissingGuardInExpr(ifCond, rhsVar) ||
            /^(?:_n|_N|_merge|year|month|day|hour|date|count|obs|id|t|k|n|m|i|j)$/i.test(rhsVar)
          ) {
            continue;
          }
          const rhsLooksLikeCutoff =
            /(?:zscore|cutoff|cut_?off|thresh|pov(?:erty)?_?line|who_|cdc_|med(?:ian)?|pct|p\d{2}|quant|bound|limit|bench)/i.test(
              rhsVar,
            );
          if (!nearUnfilteredMerge && !rhsLooksLikeCutoff) continue;

          let hasNextLineMissingReset = false;
          if (assignTarget) {
            const tEsc = escapeRegExp(assignTarget);
            const rEsc = escapeRegExp(rhsVar);
            const resetRe = new RegExp(
              `^replace\\s+${tEsc}\\s*=\\s*\\.(?:[a-z])?\\s+if\\s+.*(?:\\bmi(?:s(?:s(?:i(?:n(?:g)?)?)?)?)?\\s*\\([^)]*\\b${rEsc}\\b[^)]*\\)|\\b${rEsc}\\s*(?:==|>=)\\s*\\.(?![a-zA-Z0-9_]))`,
              "i",
            );
            for (let k = i + 1; k <= Math.min(cleanedCmds.length - 1, i + 3); k += 1) {
              if (resetRe.test(cleanedCmds[k] ?? "")) {
                hasNextLineMissingReset = true;
                break;
              }
            }
          }
          if (!hasNextLineMissingReset) {
            findings.push({
              id: `stata-missing-lt-rhs-${fileName}-${lineNum}`,
              file: fileName,
              line: lineNum,
              rule: "stata_missing_lt_rhs_var",
              severity: "HIGH",
              title: `Stata comparison \`${lhsVar} ${ltOp} ${rhsVar}\` evaluates to true when \`${rhsVar}\` is missing (\`.\` = +∞)`,
              snippet: cmd.slice(0, 160),
              explanation: `In Stata, numeric missing values (\`.\`, \`.a\`–\`.z\`) compare greater than every finite number. When \`${rhsVar}\` is missing (for example on unmatched rows after \`merge\` or missing threshold/z-score cutoffs), \`${lhsVar} ${ltOp} ${rhsVar}\` silently evaluates to true unless guarded with \`& !missing(${rhsVar})\` or \`& ${rhsVar} < .\`.`,
            });
            break;
          }
        }
      }
    }

    if (/^rec(?:o(?:d(?:e)?)?)?\s+/i.test(cmdNoStrings)) {
      const beforeComma = extractTopLevelExprBeforeComma(cmdNoStrings);
      const firstParen = beforeComma.indexOf("(");
      if (firstParen > 0) {
        const varSpec = beforeComma
          .slice(0, firstParen)
          .replace(/^rec(?:o(?:d(?:e)?)?)?\s+/i, "")
          .trim();
        const rulesPart = beforeComma.slice(firstParen);
        const elseMatch = rulesPart.match(
          /\(\s*(else|\*)\s*=\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?:\s*"[^"]*")?\s*\)/i,
        );
        if (elseMatch?.[1] && elseMatch[2] && elseMatch.index !== undefined) {
          const priorRules = rulesPart.slice(0, elseMatch.index);
          const handlesMissingBefore =
            /\(\s*(?:\.(?:[a-z])?(?=[\s/=)])|[^=)]*(?:\b(?:mis(?:s(?:i(?:n(?:g)?)?)?)?|sysmis|nonmis(?:s(?:i(?:n(?:g)?)?)?)?)\b|[\s/]\.(?:[a-z])?(?=[\s/=)])))[^=)]*=/i.test(
              priorRules,
            );
          const targetTokens = varSpec.split(/\s+/).filter((t) => /^[a-zA-Z_]\w*$/.test(t));
          const allKnownNonMissing =
            targetTokens.length > 0 && targetTokens.every((t) => knownNonMissing.has(t.toLowerCase()));
          if (!handlesMissingBefore && !allKnownNonMissing) {
            findings.push({
              id: `stata-recode-else-miss-${fileName}-${lineNum}`,
              file: fileName,
              line: lineNum,
              rule: "stata_recode_else_missing_to_zero",
              severity: "HIGH",
              title: `Stata \`recode ... (${elseMatch[1]}=${elseMatch[2]})\` silently maps missing values (\`.\`) to \`${elseMatch[2]}\``,
              snippet: cmd.slice(0, 160),
              explanation: `In Stata's \`recode\`, \`${elseMatch[1]}\` matches all previously unmatched values including numeric missing (\`.\`, \`.a\`–\`.z\`). Without an earlier \`(.=.)\` / \`(missing=.)\` rule (or using \`(nonmissing=${elseMatch[2]})\`), missing observations are silently collapsed into \`${elseMatch[2]}\`.`,
            });
          }
        }
      }
    }
  }

  findings.push(...auditStataUndefinedLocalInEst(fileName, statements, cleanedCmds));
  findings.push(...auditStataEventStudyUnbinned(fileName, statements, cleanedCmds));

  return findings;
}

const STATA_EST_CMD_LOCAL_RE =
  /^(?:reg(?:ress)?|reghdfe|xtreg|xtivreg2?|xtregar|xtgls|xtpcse|xtabond2?|xtdpdsys|areg|ivregress|ivreg2|ivreghdfe|newey|prais|arima|var|svar|vec|logit|logistic|probit|ologit|oprobit|mlogit|poisson|ppmlhdfe|nbreg|glm|tobit|intreg|truncreg|heckman|biprobit|clogit|mixed|xtmixed|melogit|stcox|streg|qreg|sqreg|bsqreg|rreg|cnsreg|sureg|reg3|etregress|didregress|csdid)\s+/i;

function auditStataUndefinedLocalInEst(
  fileName: string,
  statements: readonly StataLogicalStatement[],
  cleanedCmds: readonly string[],
): CodeAuditFinding[] {
  if (/\.ado$/i.test(fileName)) return [];
  let hasStandaloneDataSetup = false;
  let firstExplicitLocalIdx = Number.POSITIVE_INFINITY;
  for (let i = 0; i < cleanedCmds.length; i += 1) {
    const c = cleanedCmds[i] ?? "";
    if (/^include\s+/i.test(c)) return [];
    if (STATA_DATA_LOAD_RE.test(c) || /^set\s+obs\b/i.test(c)) {
      hasStandaloneDataSetup = true;
    }
    if (
      firstExplicitLocalIdx === Number.POSITIVE_INFINITY &&
      /^(?:c_)?loc(?:a(?:l)?)?\s+/i.test(c)
    ) {
      firstExplicitLocalIdx = i;
    }
  }

  const definedLocals = new Set<string>();
  const dynamicPrefixes = new Set<string>();
  let hasFullyDynamicLocal = false;
  let inProg = false;

  const addLocalDef = (rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return;
    if (clean.startsWith("`")) {
      hasFullyDynamicLocal = true;
      return;
    }
    const dynM = clean.match(/^([a-zA-Z_]\w*)`/);
    if (dynM?.[1]) {
      dynamicPrefixes.add(dynM[1].toLowerCase());
      return;
    }
    if (/^[a-zA-Z_]\w*$/.test(clean)) {
      definedLocals.add(clean.toLowerCase());
    }
  };

  for (let i = 0; i < statements.length; i += 1) {
    const cmd = cleanedCmds[i] ?? "";
    const noStr = stripStataStrings(cmd);
    if (STATA_PROGRAM_DEF_RE.test(noStr)) {
      inProg = true;
      continue;
    }
    if (inProg) {
      if (/^end\b/i.test(noStr)) inProg = false;
      continue;
    }

    const strippedIf = cmd.replace(/^if\s+[^{]+\s+(?=(?:c_)?loc(?:a(?:l)?)?\s+)/i, "");
    const locM = strippedIf.match(/^(?:c_)?loc(?:a(?:l)?)?\s+(?:\+\+|--)?([^\s:=]+)/i);
    if (locM?.[1]) addLocalDef(locM[1]);

    const unabM = cmd.match(/^(?:fv|ts)?unab\s+([a-zA-Z_]\w*)\s*:/i);
    if (unabM?.[1]) addLocalDef(unabM[1]);

    if (/^(?:args|tempvar|tempname|tempfile)\b/i.test(cmd)) {
      for (const tok of cmd.split(/\s+/).slice(1)) {
        addLocalDef(tok);
      }
    }
    const loopM = cmd.match(
      /^(?:forv(?:a(?:l(?:u(?:e(?:s)?)?)?)?)?|fore(?:a(?:c(?:h)?)?)?)\s+([a-zA-Z_]\w*)\b/i,
    );
    if (loopM?.[1]) addLocalDef(loopM[1]);

    const gettokM = cmd.match(/^gettoken\s+([a-zA-Z_]\w*)(?:\s+([a-zA-Z_]\w*))?\s*:/i);
    if (gettokM?.[1]) addLocalDef(gettokM[1]);
    if (gettokM?.[2]) addLocalDef(gettokM[2]);

    const fileReadM = cmd.match(/^file\s+read\s+[a-zA-Z_]\w*\s+([a-zA-Z_]\w*)\b/i);
    if (fileReadM?.[1]) addLocalDef(fileReadM[1]);

    const lvLocM = stataOptionsAfterComma(cmd).match(/\bloc(?:a(?:l)?)?\s*\(\s*([a-zA-Z_]\w*)\s*\)/i);
    if (lvLocM?.[1]) addLocalDef(lvLocM[1]);
  }

  if (hasFullyDynamicLocal) return [];

  const findings: CodeAuditFinding[] = [];
  const reportedLocals = new Set<string>();
  inProg = false;

  for (let i = 0; i < statements.length; i += 1) {
    const stmt = statements[i];
    const cmd = cleanedCmds[i];
    if (!stmt || cmd === undefined) continue;
    const noStr = stripStataStrings(cmd);
    if (STATA_PROGRAM_DEF_RE.test(noStr)) {
      inProg = true;
      continue;
    }
    if (inProg) {
      if (/^end\b/i.test(noStr)) inProg = false;
      continue;
    }

    let estBody = noStr;
    const split = splitTopLevelColon(noStr);
    if (split && /^(?:eststo|svy|mi\s+est(?:imate)?|xi|by(?:s(?:o(?:rt?)?)?)?|bootstrap|jackknife|statsby|rolling|permute)\b/i.test(split.prefix)) {
      estBody = stripStataCommandPrefixes(split.body);
    }
    if (!STATA_EST_CMD_LOCAL_RE.test(estBody)) continue;
    if (!hasStandaloneDataSetup && i < firstExplicitLocalIdx) continue;

    for (const m of estBody.matchAll(/`([a-zA-Z_]\w*)'/g)) {
      const name = m[1];
      if (!name) continue;
      const lower = name.toLowerCase();
      if (definedLocals.has(lower)) continue;
      if ([...dynamicPrefixes].some((p) => lower.startsWith(p))) continue;
      if (reportedLocals.has(lower)) continue;
      reportedLocals.add(lower);
      findings.push({
        id: `stata-undef-local-est-${fileName}-${stmt.line}-${lower}`,
        file: fileName,
        line: stmt.line,
        rule: "stata_undefined_local_in_est",
        severity: "CRITICAL",
        title: `Undefined local macro \`\`${name}'\` in estimation command silently expands to empty`,
        snippet: cmd.slice(0, 160),
        explanation: `Local macro \`\`${name}'\` is referenced in an estimation command at line ${stmt.line} but is never defined in this do-file (Stata \`local\` macros do not persist across \`do\` files). It silently expands to \`""\`, dropping intended controls, variables, or options without raising an error.`,
      });
    }
  }
  return findings;
}

function auditStataEventStudyUnbinned(
  fileName: string,
  statements: readonly StataLogicalStatement[],
  cleanedCmds: readonly string[],
): CodeAuditFinding[] {
  const findings: CodeAuditFinding[] = [];
  const evDummies: Array<{
    line: number;
    evVar: string;
    dummyPrefix: string;
    snippet: string;
  }> = [];

  for (let i = 0; i < statements.length; i += 1) {
    const cmd = cleanedCmds[i] ?? "";
    const fvM = cmd.match(/^forv(?:a(?:l(?:u(?:e(?:s)?)?)?)?)?\s+([a-zA-Z_]\w*)\s*=\s*\d+\s*\/\s*\d+/i);
    if (!fvM?.[1]) continue;
    const lv = fvM[1];
    const lvEsc = escapeRegExp(lv);
    const bodyRe = new RegExp(
      `^g(?:e(?:n(?:e(?:r(?:a(?:t(?:e)?)?)?)?)?)?)?\\s+(?:(?:byte|int|long|float|double)\\s+)?([a-zA-Z_]\\w*)\`${lvEsc}'\\s*=\\s*\\(?\\s*([a-zA-Z_]\\w*)\\s*==\\s*-?\`${lvEsc}'\\s*\\)?(?:\\s|$)`,
      "i",
    );
    for (let j = i + 1; j < Math.min(statements.length, i + 10); j += 1) {
      const bCmd = cleanedCmds[j] ?? "";
      if (bCmd === "}") break;
      const bm = bCmd.match(bodyRe);
      if (bm?.[1] && bm[2]) {
        evDummies.push({
          line: statements[j]?.line ?? statements[i]?.line ?? 1,
          evVar: bm[2],
          dummyPrefix: bm[1],
          snippet: bCmd.slice(0, 160),
        });
      }
    }
  }

  if (evDummies.length === 0) return findings;

  const byEvVar = new Map<string, Array<{ line: number; dummyPrefix: string; snippet: string }>>();
  for (const d of evDummies) {
    const key = d.evVar.toLowerCase();
    const arr = byEvVar.get(key) ?? [];
    arr.push({ line: d.line, dummyPrefix: d.dummyPrefix, snippet: d.snippet });
    byEvVar.set(key, arr);
  }

  for (const [evLower, items] of byEvVar.entries()) {
    const firstItem = items[0];
    if (!firstItem) continue;
    const evEsc = escapeRegExp(evLower);
    const prefixes = [...new Set(items.map((x) => x.dummyPrefix))];
    const hasEndpointBinningOrClamp = cleanedCmds.some(
      (c) =>
        new RegExp(`\\b${evEsc}\\s*(?:<=|>=|<|>)\\s*-?\\d+`, "i").test(c) ||
        new RegExp(`\\binrange\\s*\\(\\s*${evEsc}\\s*,`, "i").test(c) ||
        new RegExp(`^replace\\s+${evEsc}\\s*=`, "i").test(c) ||
        new RegExp(`\\b(?:min|max)\\s*\\([^)]*\\b${evEsc}\\b`, "i").test(c),
    );
    if (hasEndpointBinningOrClamp) continue;

    const prefixRe = new RegExp(
      `\\b(?:${prefixes.map(escapeRegExp).join("|")})(?:\\d|\\*)`,
      "i",
    );
    const estIdx = cleanedCmds.findIndex(
      (c, idx) =>
        (statements[idx]?.line ?? 0) > firstItem.line &&
        /\b(?:reghdfe|areg|xtreg|reg(?:ress)?|ppmlhdfe|poisson)\b/i.test(c) &&
        prefixRe.test(c),
    );
    if (estIdx >= 0) {
      findings.push({
        id: `stata-event-study-unbinned-${fileName}-${firstItem.line}`,
        file: fileName,
        line: firstItem.line,
        rule: "stata_event_study_unbinned_endpoints",
        severity: "HIGH",
        title: `Event-study dummies on \`${evLower}\` have unbinned endpoints (far pre/post periods absorbed into omitted reference category)`,
        snippet: firstItem.snippet,
        explanation: `Exact-equality event-time indicators (\`${prefixes.join("*, ")}*\`) are generated on \`${evLower}\` and estimated at line ${statements[estIdx]?.line ?? "?"} without binning far-pre/far-post endpoints (\`<=\` / \`>=\`) or restricting the sample (\`inrange(${evLower}, ...)\`). All observations outside the indicator window are silently pooled into the omitted baseline period.`,
      });
    }
  }
  return findings;
}
