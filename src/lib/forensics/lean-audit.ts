import type { IndexedStatement } from "./dissertation-inventory";

export type LeanAuditSeverity = "CRITICAL" | "HIGH" | "MEDIUM";

export type LeanFindingDetector =
  | "lean_incomplete_proof_sorry"
  | "lean_custom_axiom"
  | "lean_native_decide_trust_expansion"
  | "lean_unsafe_bypass"
  | "lean_unpinned_manifest";

export interface LeanAuditFileInput {
  name: string;
  content: string;
}

export interface LeanAuditFinding {
  detector: LeanFindingDetector;
  severity: LeanAuditSeverity;
  file: string;
  line: number;
  column: number;
  symbol?: string | undefined;
  namespace?: string | undefined;
  declaration?: string | undefined;
  message: string;
  excerpt: string;
}

export interface LeanTheoremRecord {
  kind: "theorem" | "lemma";
  name: string;
  qualifiedName: string;
  namespace: string;
  file: string;
  line: number;
  endLine: number;
  hasSorry: boolean;
  hasNativeDecide: boolean;
  proved: boolean;
}

export interface LeanAxiomRecord {
  name: string;
  qualifiedName: string;
  namespace: string;
  file: string;
  line: number;
}

export interface LeanAuditReport {
  filesScanned: number;
  leanFilesScanned: number;
  toolchain?: string | undefined;
  manifestChecked: boolean;
  theorems: LeanTheoremRecord[];
  axioms: LeanAxiomRecord[];
  findings: LeanAuditFinding[];
  summary: {
    critical: number;
    high: number;
    medium: number;
    totalFindings: number;
    theoremsTotal: number;
    theoremsProved: number;
    theoremsWithSorry: number;
    customAxioms: number;
  };
  clean: boolean;
}

export interface LeanTheoremCrossCheckEntry {
  statementLabel: string;
  statementKind: IndexedStatement["kind"] | "Mapped";
  statementPage?: number | undefined;
  expectedLeanName?: string | undefined;
  matchedLeanName?: string | undefined;
  file?: string | undefined;
  line?: number | undefined;
  status: "proved" | "contains_sorry" | "missing" | "unmapped";
  detail: string;
}

export interface LeanTheoremCrossCheckReport {
  totalStatements: number;
  checkedStatements: number;
  provedCount: number;
  sorryCount: number;
  missingCount: number;
  unmappedCount: number;
  entries: LeanTheoremCrossCheckEntry[];
  missingOrIncomplete: string[];
  allMappedProved: boolean;
}

type LeanTokenKind = "ident" | "symbol" | "number";

interface LeanToken {
  kind: LeanTokenKind;
  value: string;
  line: number;
  column: number;
  offset: number;
  lineStart: boolean;
}

interface ScopeEntry {
  kind: "namespace" | "section";
  parts: string[];
}

const IDENT_START_RE = /[\p{L}_]/u;
const IDENT_CONT_RE = /[\p{L}\p{N}_']/u;
const DIGIT_RE = /[0-9]/;
const HEX_SHA40_RE = /^[0-9a-f]{40}$/i;

const STANDARD_CORE_AXIOMS = new Set(["propext", "Classical.choice", "Quot.sound"]);

const TOP_LEVEL_COMMAND_KEYWORDS = new Set([
  "theorem",
  "lemma",
  "def",
  "abbrev",
  "opaque",
  "axiom",
  "structure",
  "class",
  "inductive",
  "instance",
  "example",
  "namespace",
  "section",
  "end",
  "import",
  "open",
  "variable",
  "universe",
  "attribute",
  "mutual",
  "private",
  "protected",
  "noncomputable",
  "partial",
  "unsafe",
  "macro",
  "syntax",
  "elab",
  "notation",
  "infix",
  "infixl",
  "infixr",
  "prefix",
  "postfix",
  "set_option",
  "deriving",
  "export",
  "initialize",
  "builtin_initialize",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getBasename(filepath: string): string {
  const parts = filepath.split(/[\\/]/);
  return parts[parts.length - 1] ?? filepath;
}

function isIdentStart(ch: string): boolean {
  return ch.length > 0 && IDENT_START_RE.test(ch);
}

function isIdentCont(ch: string): boolean {
  return ch.length > 0 && IDENT_CONT_RE.test(ch);
}

function matchCharLiteralLength(source: string, idx: number): number {
  const len = source.length;
  if (idx + 2 >= len || source[idx] !== "'") return 0;
  const next = source[idx + 1] ?? "";
  if (next === "\n" || next === "\r" || next === "'") return 0;
  if (next === "\\") {
    const esc = source[idx + 2] ?? "";
    if (!esc || esc === "\n" || esc === "\r") return 0;
    if (esc === "x" && idx + 5 < len && source[idx + 5] === "'") {
      return 6;
    }
    if (esc === "u" && idx + 7 < len && source[idx + 7] === "'") {
      return 8;
    }
    if (idx + 3 < len && source[idx + 3] === "'") {
      return 4;
    }
    return 0;
  }
  if (source[idx + 2] === "'") {
    return 3;
  }
  return 0;
}

function tokenizeLean(source: string): LeanToken[] {
  const tokens: LeanToken[] = [];
  const len = source.length;
  let i = 0;
  let line = 1;
  let col = 1;
  let blockDepth = 0;
  let lineHasToken = false;

  while (i < len) {
    const ch = source[i] ?? "";
    const next = i + 1 < len ? (source[i + 1] ?? "") : "";

    if (blockDepth > 0) {
      if (ch === "/" && next === "-") {
        blockDepth++;
        i += 2;
        col += 2;
        continue;
      }
      if (ch === "-" && next === "/") {
        blockDepth--;
        i += 2;
        col += 2;
        continue;
      }
      if (ch === "\n") {
        line++;
        col = 1;
        lineHasToken = false;
        i++;
        continue;
      }
      if (ch === "\r") {
        i++;
        if (i < len && source[i] === "\n") i++;
        line++;
        col = 1;
        lineHasToken = false;
        continue;
      }
      i++;
      col++;
      continue;
    }

    if (ch === "\n") {
      line++;
      col = 1;
      lineHasToken = false;
      i++;
      continue;
    }

    if (ch === "\r") {
      i++;
      if (i < len && source[i] === "\n") i++;
      line++;
      col = 1;
      lineHasToken = false;
      continue;
    }

    if (ch === " " || ch === "\t" || ch === "\f" || ch === "\v") {
      i++;
      col++;
      continue;
    }

    if (ch === "-" && next === "-") {
      i += 2;
      col += 2;
      while (i < len && source[i] !== "\n" && source[i] !== "\r") {
        i++;
        col++;
      }
      continue;
    }

    if (ch === "/" && next === "-") {
      blockDepth = 1;
      i += 2;
      col += 2;
      continue;
    }

    if (ch === "\"") {
      i++;
      col++;
      while (i < len) {
        const sc = source[i] ?? "";
        if (sc === "\\") {
          i++;
          col++;
          if (i < len) {
            if (source[i] === "\n") {
              line++;
              col = 1;
              lineHasToken = false;
            } else {
              col++;
            }
            i++;
          }
          continue;
        }
        if (sc === "\"") {
          i++;
          col++;
          break;
        }
        if (sc === "\n") {
          line++;
          col = 1;
          lineHasToken = false;
          i++;
          continue;
        }
        if (sc === "\r") {
          i++;
          if (i < len && source[i] === "\n") i++;
          line++;
          col = 1;
          lineHasToken = false;
          continue;
        }
        i++;
        col++;
      }
      continue;
    }

    if (ch === "'") {
      const prevChar = i > 0 ? (source[i - 1] ?? "") : "";
      if (!isIdentCont(prevChar)) {
        const charLen = matchCharLiteralLength(source, i);
        if (charLen > 0) {
          i += charLen;
          col += charLen;
          continue;
        }
      }
    }

    if (ch === "«") {
      const startOffset = i;
      const startLine = line;
      const startCol = col;
      const isLineStart = !lineHasToken;
      i++;
      col++;
      let name = "";
      while (i < len && source[i] !== "»") {
        const gc = source[i] ?? "";
        if (gc === "\n") {
          line++;
          col = 1;
        } else {
          col++;
        }
        name += gc;
        i++;
      }
      if (i < len && source[i] === "»") {
        i++;
        col++;
      }
      tokens.push({
        kind: "ident",
        value: name,
        line: startLine,
        column: startCol,
        offset: startOffset,
        lineStart: isLineStart,
      });
      lineHasToken = true;
      continue;
    }

    if (isIdentStart(ch)) {
      const startOffset = i;
      const startLine = line;
      const startCol = col;
      const isLineStart = !lineHasToken;
      let val = ch;
      i++;
      col++;
      while (i < len && isIdentCont(source[i] ?? "")) {
        val += source[i] ?? "";
        i++;
        col++;
      }
      tokens.push({
        kind: "ident",
        value: val,
        line: startLine,
        column: startCol,
        offset: startOffset,
        lineStart: isLineStart,
      });
      lineHasToken = true;
      continue;
    }

    if (DIGIT_RE.test(ch)) {
      const startOffset = i;
      const startLine = line;
      const startCol = col;
      const isLineStart = !lineHasToken;
      let val = ch;
      i++;
      col++;
      while (i < len && /[0-9a-zA-Z_]/.test(source[i] ?? "")) {
        val += source[i] ?? "";
        i++;
        col++;
      }
      tokens.push({
        kind: "number",
        value: val,
        line: startLine,
        column: startCol,
        offset: startOffset,
        lineStart: isLineStart,
      });
      lineHasToken = true;
      continue;
    }

    tokens.push({
      kind: "symbol",
      value: ch,
      line,
      column: col,
      offset: i,
      lineStart: !lineHasToken,
    });
    lineHasToken = true;
    i++;
    col++;
  }

  return tokens;
}

function getLineExcerpt(lines: readonly string[], lineNumber: number): string {
  const raw = lines[lineNumber - 1] ?? "";
  return raw.trim().slice(0, 180);
}

function readDottedIdent(
  tokens: readonly LeanToken[],
  startIdx: number,
  sameLineAs?: number,
): { name: string; parts: string[]; nextIdx: number } | null {
  const first = tokens[startIdx];
  if (!first || first.kind !== "ident") return null;
  if (sameLineAs !== undefined && first.line !== sameLineAs) return null;
  const parts = [first.value];
  let idx = startIdx + 1;
  while (idx + 1 < tokens.length) {
    const dot = tokens[idx];
    const seg = tokens[idx + 1];
    if (
      dot &&
      seg &&
      dot.kind === "symbol" &&
      dot.value === "." &&
      seg.kind === "ident" &&
      dot.line === first.line &&
      seg.line === first.line
    ) {
      parts.push(seg.value);
      idx += 2;
    } else {
      break;
    }
  }
  return { name: parts.join("."), parts, nextIdx: idx };
}

function getNamespaceString(stack: readonly ScopeEntry[]): string {
  const out: string[] = [];
  for (const entry of stack) {
    if (entry.kind === "namespace") {
      out.push(...entry.parts);
    }
  }
  return out.join(".");
}

function qualifyName(ns: string, rawName: string): string {
  if (rawName.startsWith("_root_.")) {
    return rawName.slice("_root_.".length);
  }
  return ns.length > 0 ? `${ns}.${rawName}` : rawName;
}

function popScope(stack: ScopeEntry[], endParts: readonly string[]): void {
  if (stack.length === 0) return;
  if (endParts.length === 0) {
    stack.pop();
    return;
  }
  let remaining = [...endParts];
  while (remaining.length > 0 && stack.length > 0) {
    const top = stack[stack.length - 1];
    if (!top) break;
    if (top.parts.length === 0) {
      stack.pop();
      continue;
    }
    const topStr = top.parts.join(".");
    const remStr = remaining.join(".");
    if (topStr === remStr) {
      stack.pop();
      remaining = [];
      break;
    }
    if (
      top.parts.length > remaining.length &&
      top.parts.slice(top.parts.length - remaining.length).join(".") === remStr
    ) {
      top.parts = top.parts.slice(0, top.parts.length - remaining.length);
      remaining = [];
      break;
    }
    if (
      remaining.length > top.parts.length &&
      remaining.slice(remaining.length - top.parts.length).join(".") === topStr
    ) {
      remaining = remaining.slice(0, remaining.length - top.parts.length);
      stack.pop();
      continue;
    }
    stack.pop();
    break;
  }
}

function getLineStartColumn(tokens: readonly LeanToken[], idx: number): number {
  const cur = tokens[idx];
  if (!cur) return 1;
  let j = idx;
  while (j > 0) {
    const prev = tokens[j - 1];
    if (!prev || prev.line !== cur.line) break;
    j--;
  }
  return tokens[j]?.column ?? cur.column;
}

function isTopLevelBoundaryToken(tok: LeanToken, tokens: readonly LeanToken[], idx: number): boolean {
  if (!tok.lineStart) return false;
  if (tok.kind === "ident" && TOP_LEVEL_COMMAND_KEYWORDS.has(tok.value)) {
    return true;
  }
  if (tok.kind === "symbol" && tok.value === "#") {
    return true;
  }
  if (tok.kind === "symbol" && tok.value === "@") {
    const next = tokens[idx + 1];
    return Boolean(next && next.kind === "symbol" && next.value === "[");
  }
  return false;
}

function auditSingleLeanFile(
  file: LeanAuditFileInput,
  theorems: LeanTheoremRecord[],
  axioms: LeanAxiomRecord[],
  findings: LeanAuditFinding[],
): void {
  const normalized = file.content.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const tokens = tokenizeLean(normalized);
  const scopeStack: ScopeEntry[] = [];

  let activeTheorem: LeanTheoremRecord | null = null;
  let activeTheoremCol = 1;

  const closeActiveTheorem = (endLine: number) => {
    if (!activeTheorem) return;
    activeTheorem.endLine = Math.max(activeTheorem.line, endLine);
    activeTheorem.proved = !activeTheorem.hasSorry;
    activeTheorem = null;
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok) continue;
    const prev = i > 0 ? tokens[i - 1] : undefined;
    const next = i + 1 < tokens.length ? tokens[i + 1] : undefined;

    if (
      activeTheorem &&
      tok.line > activeTheorem.line &&
      isTopLevelBoundaryToken(tok, tokens, i) &&
      tok.column <= activeTheoremCol
    ) {
      closeActiveTheorem(tok.line - 1);
    }

    if (tok.kind === "symbol" && tok.value === "@" && next && next.kind === "symbol" && next.value === "[") {
      let depth = 1;
      let j = i + 2;
      while (j < tokens.length && depth > 0) {
        const inner = tokens[j];
        if (!inner) break;
        if (inner.kind === "symbol" && inner.value === "[") {
          depth++;
        } else if (inner.kind === "symbol" && inner.value === "]") {
          depth--;
          if (depth === 0) break;
        } else if (
          depth === 1 &&
          inner.kind === "ident" &&
          (inner.value === "implemented_by" || inner.value === "extern")
        ) {
          const ns = getNamespaceString(scopeStack);
          findings.push({
            detector: "lean_unsafe_bypass",
            severity: "HIGH",
            file: file.name,
            line: inner.line,
            column: inner.column,
            symbol: `@[${inner.value}]`,
            ...(ns ? { namespace: ns } : {}),
            message: `Unsafe runtime bypass attribute @[${inner.value}] overrides kernel-checked implementation.`,
            excerpt: getLineExcerpt(lines, inner.line),
          });
        }
        j++;
      }
      i = j;
      continue;
    }

    if (tok.kind !== "ident") continue;

    if (tok.value === "namespace" && tok.lineStart) {
      const parsed = readDottedIdent(tokens, i + 1, tok.line);
      if (parsed) {
        scopeStack.push({ kind: "namespace", parts: parsed.parts });
        i = parsed.nextIdx - 1;
      }
      continue;
    }

    if (tok.value === "section" && tok.lineStart) {
      const parsed = readDottedIdent(tokens, i + 1, tok.line);
      if (parsed) {
        scopeStack.push({ kind: "section", parts: parsed.parts });
        i = parsed.nextIdx - 1;
      } else {
        scopeStack.push({ kind: "section", parts: [] });
      }
      continue;
    }

    if (tok.value === "end" && tok.lineStart) {
      const parsed = readDottedIdent(tokens, i + 1, tok.line);
      if (parsed) {
        popScope(scopeStack, parsed.parts);
        i = parsed.nextIdx - 1;
      } else {
        popScope(scopeStack, []);
      }
      continue;
    }

    const precededByDot = Boolean(prev && prev.kind === "symbol" && prev.value === ".");

    if (!precededByDot && (tok.value === "theorem" || tok.value === "lemma")) {
      const parsed = readDottedIdent(tokens, i + 1);
      if (parsed) {
        if (activeTheorem) {
          closeActiveTheorem(tok.line - 1);
        }
        const ns = getNamespaceString(scopeStack);
        const qualifiedName = qualifyName(ns, parsed.name);
        const rec: LeanTheoremRecord = {
          kind: tok.value,
          name: parsed.name,
          qualifiedName,
          namespace: ns,
          file: file.name,
          line: tok.line,
          endLine: lines.length,
          hasSorry: false,
          hasNativeDecide: false,
          proved: true,
        };
        theorems.push(rec);
        activeTheorem = rec;
        activeTheoremCol = getLineStartColumn(tokens, i);
        i = parsed.nextIdx - 1;
        continue;
      }
    }

    if (!precededByDot && tok.value === "axiom") {
      const parsed = readDottedIdent(tokens, i + 1);
      if (parsed) {
        if (activeTheorem) {
          closeActiveTheorem(tok.line - 1);
        }
        const ns = getNamespaceString(scopeStack);
        const qualifiedName = qualifyName(ns, parsed.name);
        if (!STANDARD_CORE_AXIOMS.has(qualifiedName) && !STANDARD_CORE_AXIOMS.has(parsed.name)) {
          axioms.push({
            name: parsed.name,
            qualifiedName,
            namespace: ns,
            file: file.name,
            line: tok.line,
          });
          findings.push({
            detector: "lean_custom_axiom",
            severity: "HIGH",
            file: file.name,
            line: tok.line,
            column: tok.column,
            symbol: parsed.name,
            ...(ns ? { namespace: ns } : {}),
            declaration: qualifiedName,
            message: `Custom axiom "${qualifiedName}" expands the logical trust base beyond Lean's standard core axioms.`,
            excerpt: getLineExcerpt(lines, tok.line),
          });
        }
        i = parsed.nextIdx - 1;
        continue;
      }
    }

    if (!precededByDot && tok.value === "unsafe") {
      const ns = getNamespaceString(scopeStack);
      findings.push({
        detector: "lean_unsafe_bypass",
        severity: "HIGH",
        file: file.name,
        line: tok.line,
        column: tok.column,
        symbol: "unsafe",
        ...(ns ? { namespace: ns } : {}),
        message: "Unsafe Lean declaration bypasses kernel termination or soundness checks.",
        excerpt: getLineExcerpt(lines, tok.line),
      });
      continue;
    }

    if (tok.value === "sorry" || tok.value === "admit" || tok.value === "sorryAx") {
      const prevTwo = i >= 2 ? tokens[i - 2] : undefined;
      const isAllowedQualifiedSorry =
        precededByDot &&
        prevTwo &&
        prevTwo.kind === "ident" &&
        prevTwo.value !== "_root_" &&
        prevTwo.value !== "Lean";
      if (!isAllowedQualifiedSorry) {
        if (activeTheorem) {
          activeTheorem.hasSorry = true;
          activeTheorem.proved = false;
        }
        const ns = getNamespaceString(scopeStack);
        findings.push({
          detector: "lean_incomplete_proof_sorry",
          severity: "CRITICAL",
          file: file.name,
          line: tok.line,
          column: tok.column,
          symbol: tok.value,
          ...(ns ? { namespace: ns } : {}),
          ...(activeTheorem ? { declaration: activeTheorem.qualifiedName } : {}),
          message: `Incomplete proof token "${tok.value}" admits an unproved obligation.`,
          excerpt: getLineExcerpt(lines, tok.line),
        });
      }
      continue;
    }

    if (tok.value === "Lean" && next && next.kind === "symbol" && next.value === ".") {
      const member = i + 2 < tokens.length ? tokens[i + 2] : undefined;
      if (member && member.kind === "ident" && (member.value === "ofReduceBool" || member.value === "ofReduceNat")) {
        if (activeTheorem) {
          activeTheorem.hasNativeDecide = true;
        }
        const ns = getNamespaceString(scopeStack);
        const sym = `Lean.${member.value}`;
        findings.push({
          detector: "lean_native_decide_trust_expansion",
          severity: "MEDIUM",
          file: file.name,
          line: tok.line,
          column: tok.column,
          symbol: sym,
          ...(ns ? { namespace: ns } : {}),
          ...(activeTheorem ? { declaration: activeTheorem.qualifiedName } : {}),
          message: `Trust expansion via "${sym}" relies on Lean's compiled evaluator rather than kernel proof checking.`,
          excerpt: getLineExcerpt(lines, tok.line),
        });
        i += 2;
        continue;
      }
    }

    if (
      !precededByDot &&
      (tok.value === "native_decide" || tok.value === "ofReduceBool" || tok.value === "ofReduceNat")
    ) {
      if (activeTheorem) {
        activeTheorem.hasNativeDecide = true;
      }
      const ns = getNamespaceString(scopeStack);
      findings.push({
        detector: "lean_native_decide_trust_expansion",
        severity: "MEDIUM",
        file: file.name,
        line: tok.line,
        column: tok.column,
        symbol: tok.value,
        ...(ns ? { namespace: ns } : {}),
        ...(activeTheorem ? { declaration: activeTheorem.qualifiedName } : {}),
        message: `Trust expansion via "${tok.value}" relies on Lean's compiled evaluator rather than kernel proof checking.`,
        excerpt: getLineExcerpt(lines, tok.line),
      });
    }
  }

  if (activeTheorem) {
    closeActiveTheorem(lines.length);
  }
}

function auditLakeManifest(file: LeanAuditFileInput, findings: LeanAuditFinding[]): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(file.content);
  } catch {
    findings.push({
      detector: "lean_unpinned_manifest",
      severity: "MEDIUM",
      file: file.name,
      line: 1,
      column: 1,
      message: "lake-manifest.json is not valid JSON and could not be verified for pinned git revisions.",
      excerpt: file.content.slice(0, 120).trim(),
    });
    return;
  }

  if (!isRecord(parsed) || !Array.isArray(parsed.packages)) {
    return;
  }

  const lines = file.content.replace(/\r\n?/g, "\n").split("\n");
  for (const rawPkg of parsed.packages) {
    if (!isRecord(rawPkg)) continue;
    const pkgType = typeof rawPkg.type === "string" ? rawPkg.type : "";
    const pkgUrl = typeof rawPkg.url === "string" ? rawPkg.url : "";
    if (pkgType === "path") continue;
    if (pkgType !== "git" && pkgUrl.length === 0) continue;

    const pkgName = typeof rawPkg.name === "string" && rawPkg.name.trim() ? rawPkg.name.trim() : "<unnamed>";
    const rev = typeof rawPkg.rev === "string" ? rawPkg.rev.trim() : "";
    if (!HEX_SHA40_RE.test(rev)) {
      const lineIdx = lines.findIndex((ln) => ln.includes(`"${pkgName}"`));
      const lineNum = lineIdx >= 0 ? lineIdx + 1 : 1;
      findings.push({
        detector: "lean_unpinned_manifest",
        severity: "MEDIUM",
        file: file.name,
        line: lineNum,
        column: 1,
        symbol: pkgName,
        message: `Lake dependency "${pkgName}" in lake-manifest.json is missing a 40-character commit SHA rev (got ${rev ? JSON.stringify(rev) : "missing"}).`,
        excerpt: getLineExcerpt(lines, lineNum),
      });
    }
  }
}

export function auditLeanFiles(files: readonly LeanAuditFileInput[]): LeanAuditReport {
  const theorems: LeanTheoremRecord[] = [];
  const axioms: LeanAxiomRecord[] = [];
  const findings: LeanAuditFinding[] = [];
  let leanFilesScanned = 0;
  let manifestChecked = false;
  let toolchain: string | undefined;

  for (const file of files) {
    const base = getBasename(file.name);
    if (base === "lean-toolchain") {
      const firstLine = file.content
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .map((ln) => ln.trim())
        .find((ln) => ln.length > 0);
      if (firstLine) {
        toolchain = firstLine;
      }
      continue;
    }
    if (base === "lake-manifest.json") {
      manifestChecked = true;
      auditLakeManifest(file, findings);
      continue;
    }
    if (base.toLowerCase().endsWith(".lean")) {
      leanFilesScanned++;
      auditSingleLeanFile(file, theorems, axioms, findings);
    }
  }

  let critical = 0;
  let high = 0;
  let medium = 0;
  for (const f of findings) {
    if (f.severity === "CRITICAL") critical++;
    else if (f.severity === "HIGH") high++;
    else medium++;
  }

  const theoremsWithSorry = theorems.filter((t) => t.hasSorry).length;
  const theoremsProved = theorems.length - theoremsWithSorry;

  return {
    filesScanned: files.length,
    leanFilesScanned,
    ...(toolchain !== undefined ? { toolchain } : {}),
    manifestChecked,
    theorems,
    axioms,
    findings,
    summary: {
      critical,
      high,
      medium,
      totalFindings: findings.length,
      theoremsTotal: theorems.length,
      theoremsProved,
      theoremsWithSorry,
      customAxioms: axioms.length,
    },
    clean: findings.length === 0,
  };
}

function normalizeMatchKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function findTheoremByName(
  theorems: readonly LeanTheoremRecord[],
  expectedName: string,
): LeanTheoremRecord | undefined {
  const trimmed = expectedName.trim();
  const exactQualified = theorems.find((t) => t.qualifiedName === trimmed);
  if (exactQualified) return exactQualified;
  const exactShort = theorems.find((t) => t.name === trimmed);
  if (exactShort) return exactShort;
  return undefined;
}

function findHeuristicTheorem(
  theorems: readonly LeanTheoremRecord[],
  label: string,
): LeanTheoremRecord | undefined {
  const target = normalizeMatchKey(label);
  if (!target) return undefined;
  return theorems.find(
    (t) => normalizeMatchKey(t.name) === target || normalizeMatchKey(t.qualifiedName) === target,
  );
}

export function crossCheckLeanTheoremInventory(
  leanReport: LeanAuditReport,
  statements: readonly IndexedStatement[],
  theoremMap?: Readonly<Record<string, string>>,
): LeanTheoremCrossCheckReport {
  const entries: LeanTheoremCrossCheckEntry[] = [];
  const missingOrIncomplete: string[] = [];
  const handledMapKeys = new Set<string>();

  const lookupMappedName = (label: string): { key: string; value: string } | undefined => {
    if (!theoremMap) return undefined;
    if (Object.hasOwn(theoremMap, label) && typeof theoremMap[label] === "string") {
      return { key: label, value: theoremMap[label] };
    }
    const lower = label.toLowerCase();
    for (const [k, v] of Object.entries(theoremMap)) {
      if (k.toLowerCase() === lower && typeof v === "string") {
        return { key: k, value: v };
      }
    }
    return undefined;
  };

  for (const stmt of statements) {
    const mapped = lookupMappedName(stmt.label);
    if (mapped) {
      handledMapKeys.add(mapped.key);
      const found = findTheoremByName(leanReport.theorems, mapped.value);
      if (!found) {
        missingOrIncomplete.push(
          `${stmt.label} -> ${mapped.value}: missing Lean theorem/lemma declaration`,
        );
        entries.push({
          statementLabel: stmt.label,
          statementKind: stmt.kind,
          statementPage: stmt.page,
          expectedLeanName: mapped.value,
          status: "missing",
          detail: `Mapped Lean declaration "${mapped.value}" was not found in scanned .lean files.`,
        });
      } else if (found.hasSorry) {
        missingOrIncomplete.push(
          `${stmt.label} -> ${found.qualifiedName} (${found.file}:${found.line}): contains sorry/admit`,
        );
        entries.push({
          statementLabel: stmt.label,
          statementKind: stmt.kind,
          statementPage: stmt.page,
          expectedLeanName: mapped.value,
          matchedLeanName: found.qualifiedName,
          file: found.file,
          line: found.line,
          status: "contains_sorry",
          detail: `Lean ${found.kind} "${found.qualifiedName}" contains sorry/admit.`,
        });
      } else {
        entries.push({
          statementLabel: stmt.label,
          statementKind: stmt.kind,
          statementPage: stmt.page,
          expectedLeanName: mapped.value,
          matchedLeanName: found.qualifiedName,
          file: found.file,
          line: found.line,
          status: "proved",
          detail: `Verified Lean ${found.kind} "${found.qualifiedName}" without sorry/admit.`,
        });
      }
      continue;
    }

    if (!theoremMap) {
      const heuristic = findHeuristicTheorem(leanReport.theorems, stmt.label);
      if (heuristic) {
        if (heuristic.hasSorry) {
          missingOrIncomplete.push(
            `${stmt.label} -> ${heuristic.qualifiedName} (${heuristic.file}:${heuristic.line}): contains sorry/admit`,
          );
          entries.push({
            statementLabel: stmt.label,
            statementKind: stmt.kind,
            statementPage: stmt.page,
            matchedLeanName: heuristic.qualifiedName,
            file: heuristic.file,
            line: heuristic.line,
            status: "contains_sorry",
            detail: `Heuristically matched Lean ${heuristic.kind} "${heuristic.qualifiedName}" contains sorry/admit.`,
          });
        } else {
          entries.push({
            statementLabel: stmt.label,
            statementKind: stmt.kind,
            statementPage: stmt.page,
            matchedLeanName: heuristic.qualifiedName,
            file: heuristic.file,
            line: heuristic.line,
            status: "proved",
            detail: `Heuristically matched Lean ${heuristic.kind} "${heuristic.qualifiedName}" without sorry/admit.`,
          });
        }
        continue;
      }
    }

    entries.push({
      statementLabel: stmt.label,
      statementKind: stmt.kind,
      statementPage: stmt.page,
      status: "unmapped",
      detail: "No explicit Lean theorem mapping provided for this statement.",
    });
  }

  if (theoremMap) {
    for (const [label, targetName] of Object.entries(theoremMap)) {
      if (handledMapKeys.has(label)) continue;
      const found = findTheoremByName(leanReport.theorems, targetName);
      if (!found) {
        missingOrIncomplete.push(
          `${label} -> ${targetName}: missing Lean theorem/lemma declaration`,
        );
        entries.push({
          statementLabel: label,
          statementKind: "Mapped",
          expectedLeanName: targetName,
          status: "missing",
          detail: `Mapped Lean declaration "${targetName}" was not found in scanned .lean files.`,
        });
      } else if (found.hasSorry) {
        missingOrIncomplete.push(
          `${label} -> ${found.qualifiedName} (${found.file}:${found.line}): contains sorry/admit`,
        );
        entries.push({
          statementLabel: label,
          statementKind: "Mapped",
          expectedLeanName: targetName,
          matchedLeanName: found.qualifiedName,
          file: found.file,
          line: found.line,
          status: "contains_sorry",
          detail: `Lean ${found.kind} "${found.qualifiedName}" contains sorry/admit.`,
        });
      } else {
        entries.push({
          statementLabel: label,
          statementKind: "Mapped",
          expectedLeanName: targetName,
          matchedLeanName: found.qualifiedName,
          file: found.file,
          line: found.line,
          status: "proved",
          detail: `Verified Lean ${found.kind} "${found.qualifiedName}" without sorry/admit.`,
        });
      }
    }
  }

  const provedCount = entries.filter((e) => e.status === "proved").length;
  const sorryCount = entries.filter((e) => e.status === "contains_sorry").length;
  const missingCount = entries.filter((e) => e.status === "missing").length;
  const unmappedCount = entries.filter((e) => e.status === "unmapped").length;

  return {
    totalStatements: entries.length,
    checkedStatements: provedCount + sorryCount + missingCount,
    provedCount,
    sorryCount,
    missingCount,
    unmappedCount,
    entries,
    missingOrIncomplete,
    allMappedProved: sorryCount === 0 && missingCount === 0,
  };
}
