// Zero-dependency YAML 1.2 subset parser and serializer for thesis.yaml
// and REPLICATION-PLAN.yaml / DISAGREEMENTS.yaml manifests.

interface YamlLine {
  indent: number;
  text: string;
  lineNumber: number;
}

interface ParseResult {
  value: unknown;
  nextIndex: number;
}

interface ScalarConsumeResult {
  value: unknown;
  nextIndex: number;
  anchorName: string | null;
}

function stripInlineComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && line[i - 1] !== "\\") {
      inDouble = !inDouble;
    } else if (ch === "#" && !inSingle && !inDouble) {
      const prev = line[i - 1];
      if (i === 0 || (prev !== undefined && /\s/.test(prev))) {
        return line.slice(0, i).trimEnd();
      }
    }
  }
  return line.trimEnd();
}

function splitTopLevel(text: string, delimiter: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depthBracket = 0;
  let depthBrace = 0;
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && text[i - 1] !== "\\") {
      inDouble = !inDouble;
    } else if (!inSingle && !inDouble) {
      if (ch === "[") depthBracket++;
      else if (ch === "]") depthBracket--;
      else if (ch === "{") depthBrace++;
      else if (ch === "}") depthBrace--;
      else if (ch === delimiter && depthBracket === 0 && depthBrace === 0) {
        parts.push(current.trim());
        current = "";
        continue;
      }
    }
    current += ch ?? "";
  }
  if (current.trim().length > 0) {
    parts.push(current.trim());
  }
  return parts;
}

function findKeyColon(text: string): number {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && text[i - 1] !== "\\") inDouble = !inDouble;
    else if (ch === ":" && !inSingle && !inDouble) {
      const next = text[i + 1];
      if (next === undefined || next === " " || next === "\t") {
        return i;
      }
    }
  }
  return -1;
}

function parseScalar(raw: string): unknown {
  const s = raw.trim();
  if (s === "" || s === "null" || s === "~") return null;
  if (s === "true") return true;
  if (s === "false") return false;
  if (s === "[]") return [];
  if (s === "{}") return {};

  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      return s.slice(1, -1);
    }
  }
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.startsWith("[") && s.endsWith("]")) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return splitTopLevel(inner, ",").map(parseScalar);
  }
  if (s.startsWith("{") && s.endsWith("}")) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return {};
    const obj: Record<string, unknown> = {};
    for (const entry of splitTopLevel(inner, ",")) {
      const idx = findKeyColon(entry);
      if (idx > 0) {
        const key = String(parseScalar(entry.slice(0, idx)));
        obj[key] = parseScalar(entry.slice(idx + 1));
      }
    }
    return obj;
  }
  if (/^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (Number.isFinite(num)) return num;
  }
  return s;
}

function tokenizeLines(text: string): YamlLine[] {
  const rawLines = text.replace(/\r\n?/g, "\n").split("\n");
  const lines: YamlLine[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const cleaned = stripInlineComment(rawLines[i] ?? "");
    const trimmed = cleaned.trim();
    if (!trimmed || trimmed === "---" || trimmed === "...") continue;
    const match = cleaned.match(/^(\s*)(.*)$/);
    if (!match) continue;
    lines.push({
      indent: (match[1] ?? "").length,
      text: match[2] ?? "",
      lineNumber: i + 1,
    });
  }
  return lines;
}

function isBlockScalarHeader(s: string): boolean {
  return /^[|>][+-]?\d*$/.test(s);
}

function isUnclosedQuoted(s: string): boolean {
  if (s.startsWith("'")) {
    let i = 1;
    let closed = false;
    while (i < s.length) {
      if (s[i] === "'") {
        if (s[i + 1] === "'") {
          i += 2;
          continue;
        }
        closed = i === s.length - 1;
        break;
      }
      i++;
    }
    return !closed;
  }
  if (s.startsWith('"')) {
    let i = 1;
    let closed = false;
    while (i < s.length) {
      if (s[i] === "\\" && i + 1 < s.length) {
        i += 2;
        continue;
      }
      if (s[i] === '"') {
        closed = i === s.length - 1;
        break;
      }
      i++;
    }
    return !closed;
  }
  return false;
}

function isUnclosedFlow(s: string): boolean {
  if (!s.startsWith("[") && !s.startsWith("{")) return false;
  let depthBracket = 0;
  let depthBrace = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && s[i - 1] !== "\\") inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === "[") depthBracket++;
      else if (ch === "]") depthBracket--;
      else if (ch === "{") depthBrace++;
      else if (ch === "}") depthBrace--;
    }
  }
  return depthBracket > 0 || depthBrace > 0;
}

function consumeScalarValue(
  valStr: string,
  lines: YamlLine[],
  startIdx: number,
  minContIndent: number,
  anchors: Map<string, unknown>,
): ScalarConsumeResult {
  let idx = startIdx;
  let raw = valStr;
  let anchorName: string | null = null;

  const anchorMatch = raw.match(/^&([^\s]+)(?:\s+(.*))?$/);
  if (anchorMatch?.[1]) {
    anchorName = anchorMatch[1];
    raw = (anchorMatch[2] ?? "").trim();
  }

  const aliasMatch = raw.match(/^\*([^\s]+)$/);
  if (aliasMatch?.[1]) {
    const aliased = anchors.get(aliasMatch[1]);
    return {
      value: aliased !== undefined ? structuredClone(aliased) : null,
      nextIndex: idx,
      anchorName,
    };
  }

  if (isBlockScalarHeader(raw)) {
    const folded = raw.startsWith(">");
    const blockText: string[] = [];
    while (idx < lines.length) {
      const line = lines[idx];
      if (!line || line.indent < minContIndent) break;
      blockText.push(line.text);
      idx++;
    }
    const value = blockText.join(folded ? " " : "\n");
    if (anchorName) anchors.set(anchorName, value);
    return { value, nextIndex: idx, anchorName };
  }

  if (!raw) {
    return { value: undefined, nextIndex: idx, anchorName };
  }

  if (isUnclosedFlow(raw)) {
    let combined = raw;
    while (idx < lines.length && isUnclosedFlow(combined)) {
      const line = lines[idx];
      if (!line) break;
      combined += " " + line.text;
      idx++;
    }
    const value = parseScalar(combined);
    if (anchorName) anchors.set(anchorName, value);
    return { value, nextIndex: idx, anchorName };
  }

  if (isUnclosedQuoted(raw)) {
    let combined = raw;
    while (idx < lines.length && isUnclosedQuoted(combined)) {
      const line = lines[idx];
      if (!line) break;
      combined += " " + line.text;
      idx++;
    }
    const value = parseScalar(combined);
    if (anchorName) anchors.set(anchorName, value);
    return { value, nextIndex: idx, anchorName };
  }

  if (!raw.startsWith("'") && !raw.startsWith('"') && !raw.startsWith("[") && !raw.startsWith("{")) {
    let combined = raw;
    while (idx < lines.length) {
      const line = lines[idx];
      if (
        !line ||
        line.indent < minContIndent ||
        line.text === "-" ||
        line.text.startsWith("- ")
      ) {
        break;
      }
      combined += " " + line.text;
      idx++;
    }
    const value = parseScalar(combined);
    if (anchorName) anchors.set(anchorName, value);
    return { value, nextIndex: idx, anchorName };
  }

  const value = parseScalar(raw);
  if (anchorName) anchors.set(anchorName, value);
  return { value, nextIndex: idx, anchorName };
}

function parseBlock(
  lines: YamlLine[],
  startIndex: number,
  minIndent: number,
  anchors: Map<string, unknown>,
): ParseResult {
  const first = lines[startIndex];
  if (!first || first.indent < minIndent) return { value: null, nextIndex: startIndex };

  if (first.text === "-" || first.text.startsWith("- ")) {
    return parseSequence(lines, startIndex, first.indent, anchors);
  }
  return parseMapping(lines, startIndex, first.indent, anchors);
}

function parseSequence(
  lines: YamlLine[],
  startIndex: number,
  baseIndent: number,
  anchors: Map<string, unknown>,
): ParseResult {
  const items: unknown[] = [];
  let idx = startIndex;

  while (idx < lines.length) {
    const line = lines[idx];
    if (!line || line.indent < baseIndent) break;
    if (line.indent > baseIndent) {
      throw new Error(`Unexpected indentation on YAML line ${line.lineNumber}`);
    }
    if (line.text !== "-" && !line.text.startsWith("- ")) break;

    const rest = line.text === "-" ? "" : line.text.slice(2).trim();
    idx++;

    if (!rest) {
      const nextLine = lines[idx];
      if (nextLine && nextLine.indent > baseIndent) {
        const child = parseBlock(lines, idx, nextLine.indent, anchors);
        items.push(child.value);
        idx = child.nextIndex;
      } else {
        items.push(null);
      }
      continue;
    }

    const colonIdx = findKeyColon(rest);
    if (
      colonIdx > 0 &&
      !rest.startsWith('"') &&
      !rest.startsWith("'") &&
      !rest.startsWith("{") &&
      !rest.startsWith("[")
    ) {
      const obj: Record<string, unknown> = {};
      const key = String(parseScalar(rest.slice(0, colonIdx)));
      const valStr = rest.slice(colonIdx + 1).trim();
      const itemIndent = baseIndent + 2;

      const scalar = consumeScalarValue(valStr, lines, idx, itemIndent + 1, anchors);
      idx = scalar.nextIndex;
      const nextLine = lines[idx];
      if (scalar.value !== undefined) {
        obj[key] = scalar.value;
      } else if (nextLine && nextLine.indent > itemIndent) {
        const child = parseBlock(lines, idx, nextLine.indent, anchors);
        obj[key] = child.value;
        if (scalar.anchorName) anchors.set(scalar.anchorName, child.value);
        idx = child.nextIndex;
      } else if (
        nextLine &&
        nextLine.indent === itemIndent &&
        (nextLine.text === "-" || nextLine.text.startsWith("- "))
      ) {
        const child = parseSequence(lines, idx, itemIndent, anchors);
        obj[key] = child.value;
        if (scalar.anchorName) anchors.set(scalar.anchorName, child.value);
        idx = child.nextIndex;
      } else {
        obj[key] = null;
      }

      const afterLine = lines[idx];
      if (afterLine && afterLine.indent >= itemIndent) {
        const extra = parseMapping(lines, idx, afterLine.indent, anchors);
        if (extra.value && typeof extra.value === "object") {
          Object.assign(obj, extra.value as Record<string, unknown>);
        }
        idx = extra.nextIndex;
      }
      items.push(obj);
    } else {
      const scalar = consumeScalarValue(rest, lines, idx, baseIndent + 2, anchors);
      idx = scalar.nextIndex;
      items.push(scalar.value !== undefined ? scalar.value : null);
    }
  }

  return { value: items, nextIndex: idx };
}

function parseMapping(
  lines: YamlLine[],
  startIndex: number,
  baseIndent: number,
  anchors: Map<string, unknown>,
): ParseResult {
  const obj: Record<string, unknown> = {};
  let idx = startIndex;

  while (idx < lines.length) {
    const line = lines[idx];
    if (!line || line.indent < baseIndent) break;
    if (line.indent > baseIndent) {
      throw new Error(`Unexpected indentation on YAML line ${line.lineNumber}`);
    }
    if (line.text === "-" || line.text.startsWith("- ")) break;

    const colonIdx = findKeyColon(line.text);
    if (colonIdx < 0) {
      throw new Error(`Expected key: value on YAML line ${line.lineNumber}: ${line.text}`);
    }
    const key = String(parseScalar(line.text.slice(0, colonIdx)));
    const valStr = line.text.slice(colonIdx + 1).trim();
    idx++;

    const scalar = consumeScalarValue(valStr, lines, idx, baseIndent + 1, anchors);
    idx = scalar.nextIndex;
    const nextLine = lines[idx];
    if (scalar.value !== undefined) {
      obj[key] = scalar.value;
    } else if (nextLine && nextLine.indent > baseIndent) {
      const child = parseBlock(lines, idx, nextLine.indent, anchors);
      obj[key] = child.value;
      if (scalar.anchorName) anchors.set(scalar.anchorName, child.value);
      idx = child.nextIndex;
    } else if (
      nextLine &&
      nextLine.indent === baseIndent &&
      (nextLine.text === "-" || nextLine.text.startsWith("- "))
    ) {
      const child = parseSequence(lines, idx, baseIndent, anchors);
      obj[key] = child.value;
      if (scalar.anchorName) anchors.set(scalar.anchorName, child.value);
      idx = child.nextIndex;
    } else {
      obj[key] = null;
    }
  }

  return { value: obj, nextIndex: idx };
}

export function parseYaml(text: unknown): unknown {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      // Fall through to YAML block parser
    }
  }
  const lines = tokenizeLines(trimmed);
  const first = lines[0];
  if (!first) return {};
  const anchors = new Map<string, unknown>();
  return parseBlock(lines, 0, first.indent, anchors).value;
}

function formatScalar(val: unknown): string {
  if (val === null || val === undefined) return "null";
  if (typeof val === "boolean" || typeof val === "number") return String(val);
  const str = String(val);
  if (str === "") return '""';
  const needsQuote =
    /^(?:true|false|null|~)$/i.test(str) ||
    /^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(str) ||
    /[:#[\]{}&*!|>'"%@`,?]/.test(str) ||
    /^\s|\s$/.test(str) ||
    str.includes("\n");
  return needsQuote ? JSON.stringify(str) : str;
}

function isSimplePrimitiveArray(arr: unknown[]): boolean {
  return (
    arr.length <= 6 &&
    arr.every(
      (v) =>
        v === null ||
        typeof v === "string" ||
        typeof v === "number" ||
        typeof v === "boolean",
    ) &&
    arr.map(formatScalar).join(", ").length <= 72
  );
}

function stringifyNode(val: unknown, indent: number): string {
  const pad = " ".repeat(indent);
  if (val === null || val === undefined || typeof val !== "object") {
    return formatScalar(val);
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return "[]";
    if (isSimplePrimitiveArray(val)) {
      return `[${val.map(formatScalar).join(", ")}]`;
    }
    const out: string[] = [];
    for (const item of val) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const entries = Object.entries(item as Record<string, unknown>).filter(
          ([, v]) => v !== undefined,
        );
        const firstEntry = entries[0];
        if (!firstEntry) {
          out.push(`${pad}- {}`);
          continue;
        }
        const [firstKey, firstVal] = firstEntry;
        const firstRendered = stringifyKeyValue(firstKey, firstVal, indent + 2);
        out.push(`${pad}- ${firstRendered.trimStart()}`);
        for (let i = 1; i < entries.length; i++) {
          const entry = entries[i];
          if (!entry) continue;
          out.push(stringifyKeyValue(entry[0], entry[1], indent + 2));
        }
      } else {
        out.push(`${pad}- ${stringifyNode(item, indent + 2)}`);
      }
    }
    return `\n${out.join("\n")}`;
  }

  const entries = Object.entries(val as Record<string, unknown>).filter(
    ([, v]) => v !== undefined,
  );
  if (entries.length === 0) return "{}";
  return entries.map(([k, v]) => stringifyKeyValue(k, v, indent)).join("\n");
}

function stringifyKeyValue(key: string, val: unknown, indent: number): string {
  const pad = " ".repeat(indent);
  const safeKey = /^[a-zA-Z0-9_.-]+$/.test(key) ? key : JSON.stringify(key);
  if (val === null || val === undefined || typeof val !== "object") {
    return `${pad}${safeKey}: ${formatScalar(val)}`;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return `${pad}${safeKey}: []`;
    if (isSimplePrimitiveArray(val)) {
      return `${pad}${safeKey}: [${val.map(formatScalar).join(", ")}]`;
    }
    return `${pad}${safeKey}:${stringifyNode(val, indent + 2)}`;
  }
  const entries = Object.entries(val as Record<string, unknown>).filter(
    ([, v]) => v !== undefined,
  );
  if (entries.length === 0) return `${pad}${safeKey}: {}`;
  return `${pad}${safeKey}:\n${stringifyNode(val, indent + 2)}`;
}

export function stringifyYaml(value: unknown): string {
  if (value === null || value === undefined || typeof value !== "object") {
    return `${formatScalar(value)}\n`;
  }
  const rendered = stringifyNode(value, 0);
  return `${rendered.replace(/^\n/, "")}\n`;
}
