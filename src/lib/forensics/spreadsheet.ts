export type SheetGrid = {
  name: string;
  rows: (string | number | null)[][];
};

export type FindingKind =
  | "exact_duplicate"
  | "constant_offset"
  | "affine_scaling"
  | "joule_violation";

export type SpreadsheetFinding = {
  kind: FindingKind;
  sheet: string;
  colA: string;
  colB: string;
  colC?: string;
  headerA: string;
  headerB: string;
  headerC?: string;
  startRow: number;
  endRow: number;
  n: number;
  slope?: number;
  intercept?: number;
  r2?: number;
  secondDiffR?: number;
  maxResidual: number;
  summary: string;
  excelFormula: string;
  draft: string;
};

export type SpreadsheetReport = {
  fileName: string;
  sheetCount: number;
  columnsScanned: number;
  signalPairsChecked?: number;
  cleanSignalPairs?: number;
  jouleTripletsChecked?: number;
  cleanJouleTriplets?: number;
  findings: SpreadsheetFinding[];
  notes: string[];
};

const SKIP_HEADER =
  /\b(acc|accession|norm|normalized|normalised|percent|pct|prop|proportion|ratio|ref|reference|std|stdev|sd|sem|se|error|mean|avg|average|sum|total|fit|fitted|sim|simulated|calc|calculated|model|blank|axis|time|wavelength|energy|2theta|angle|wavenumber|raman\s*shift|binding|cycle|temp|temperature|freq|frequency|index|row|id|count|log|ln)\b|(sample|replicate)\s*#|%|_x$|\bx\b/i;

const VOLTAGE_OR_POTENTIAL_HEADER = /\b(voltage|potential)\b/i;

export function colLetter(idx: number): string {
  let n = idx + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function colIndexFromRef(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, "").toUpperCase();
  let n = 0;
  for (let i = 0; i < letters.length; i++) {
    n = n * 26 + (letters.charCodeAt(i) - 64);
  }
  return n - 1;
}

function rowIndexFromRef(ref: string): number {
  const digits = ref.replace(/[^0-9]/g, "");
  return digits ? parseInt(digits, 10) - 1 : 0;
}

function decodeXml(s: string): string {
  return s
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) =>
      String.fromCharCode(parseInt(h, 16)),
    );
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  void writer.write(copy).then(() => writer.close());
  const out = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(out);
}

async function unzipEntries(buf: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a valid XLSX (ZIP) archive.");
  const totalEntries = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const entries = new Map<string, Uint8Array>();

  for (let i = 0; i < totalEntries; i++) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compSize = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = dec.decode(buf.subarray(offset + 46, offset + 46 + nameLen));
    offset += 46 + nameLen + extraLen + commentLen;

    if (
      !name.startsWith("xl/") ||
      (!name.endsWith(".xml") && !name.endsWith(".rels"))
    ) {
      continue;
    }
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    if (method === 0) {
      entries.set(name, raw);
    } else if (method === 8) {
      entries.set(name, await inflateRaw(raw));
    }
  }
  return entries;
}

function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(xml))) {
    const parts: string[] = [];
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tm: RegExpExecArray | null;
    const siInner = m[1] ?? "";
    while ((tm = tRe.exec(siInner))) parts.push(decodeXml(tm[1] ?? ""));
    out.push(parts.join(""));
  }
  return out;
}

function parseWorksheetXml(
  xml: string,
  shared: string[],
): (string | number | null)[][] {
  const rows: (string | number | null)[][] = [];
  const cellRe =
    /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let m: RegExpExecArray | null;
  while ((m = cellRe.exec(xml))) {
    const attrs = m[1] ?? "";
    const body = m[2] || "";
    const refMatch = /\br="([A-Z]+\d+)"/.exec(attrs);
    const refStr = refMatch?.[1];
    if (!refStr) continue;
    const r = rowIndexFromRef(refStr);
    const c = colIndexFromRef(refStr);

    const typeMatch = /\bt="([^"]+)"/.exec(attrs);
    const t = typeMatch?.[1] ?? "";
    let val: string | number | null = null;
    if (t === "s") {
      const vStr = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      if (vStr !== undefined) val = shared[parseInt(vStr, 10)] ?? "";
    } else if (t === "inlineStr") {
      const tStr = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(body)?.[1];
      if (tStr !== undefined) val = decodeXml(tStr);
    } else if (t === "str" || t === "e" || t === "b") {
      const vStr = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      if (vStr !== undefined) val = decodeXml(vStr);
    } else {
      const vStr = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      if (vStr !== undefined) {
        const num = Number(vStr);
        val = Number.isFinite(num) ? num : decodeXml(vStr);
      }
    }
    if (val === null) continue;
    if (r >= 50000 || c >= 200) throw new Error("This sheet exceeds 50,000 rows or 200 columns. Select a smaller range to avoid a partial scan.");
    while (rows.length <= r) rows.push([]);
    let row = rows[r];
    if (!row) {
      row = [];
      rows[r] = row;
    }
    while (row.length <= c) row.push(null);
    row[c] = val;
  }

  // Propagate merged group-header cells (rows 0–5, spanning <= 6 columns) into empty cells
  // inside each merge span so sample/condition labels attach to every column under them
  // without smearing full-sheet banner titles across all columns.
  const mergeRe = /<mergeCell\b[^>]*\bref="([A-Z]+\d+):([A-Z]+\d+)"/g;
  let mm: RegExpExecArray | null;
  while ((mm = mergeRe.exec(xml))) {
    const r1 = rowIndexFromRef(mm[1]);
    const c1 = colIndexFromRef(mm[1]);
    const r2 = Math.min(rowIndexFromRef(mm[2]), 5);
    const c2 = Math.min(colIndexFromRef(mm[2]), 199);
    if (r1 >= 6 || c1 >= 200 || c2 - c1 > 6) continue;
    const anchor = rows[r1]?.[c1];
    if (typeof anchor !== "string" || !anchor.trim()) continue;
    for (let rr = r1; rr <= r2; rr++) {
      while (rows.length <= rr) rows.push([]);
      const row = rows[rr];
      while (row.length <= c2) row.push(null);
      for (let cc = c1; cc <= c2; cc++) {
        if (row[cc] === null) row[cc] = anchor;
      }
    }
  }
  return rows;
}

export async function parseXlsx(bytes: Uint8Array): Promise<SheetGrid[]> {
  const entries = await unzipEntries(bytes);
  const dec = new TextDecoder();
  const sharedBytes = entries.get("xl/sharedStrings.xml");
  const shared = sharedBytes ? parseSharedStrings(dec.decode(sharedBytes)) : [];

  const wbBytes = entries.get("xl/workbook.xml");
  const relsBytes = entries.get("xl/_rels/workbook.xml.rels");
  const relMap = new Map<string, string>();
  if (relsBytes) {
    const relXml = dec.decode(relsBytes);
    const relRe = /<Relationship\b[^>]*>/g;
    let rm: RegExpExecArray | null;
    while ((rm = relRe.exec(relXml))) {
      const id = /\bId="([^"]+)"/.exec(rm[0])?.[1];
      const target = /\bTarget="([^"]+)"/.exec(rm[0])?.[1];
      if (id && target) {
        const clean = target.replace(/^\/+/, "");
        relMap.set(id, clean.startsWith("xl/") ? clean : "xl/" + clean);
      }
    }
  }

  const sheets: SheetGrid[] = [];
  if (wbBytes) {
    const wbXml = dec.decode(wbBytes);
    const shRe = /<sheet\b[^>]*>/g;
    let sm: RegExpExecArray | null;
    while ((sm = shRe.exec(wbXml))) {
      const name = decodeXml(/\bname="([^"]+)"/.exec(sm[0])?.[1] || "Sheet");
      const rid = /\br:id="([^"]+)"/.exec(sm[0])?.[1];
      const target = rid ? relMap.get(rid) : undefined;
      const shBytes = target ? entries.get(target) : undefined;
      if (!shBytes) throw new Error("Cannot read sheet " + name + ". No partial report was produced.");
      sheets.push({ name, rows: parseWorksheetXml(dec.decode(shBytes), shared) });
    }
  }
  if (!sheets.length) {
    for (const [k, v] of entries) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/.test(k)) {
        sheets.push({
          name: k.replace("xl/worksheets/", "").replace(".xml", ""),
          rows: parseWorksheetXml(dec.decode(v), shared),
        });
      }
    }
  }
  return sheets;
}

export function parseDelimited(text: string, name = "Sheet1"): SheetGrid[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  while (lines.length && !lines.at(-1)?.trim()) lines.pop();
  if (lines.length > 50000) throw new Error("This file exceeds 50,000 rows. Select a smaller range.");
  if (!lines.length) return [];
  const first = lines.find(line => line.trim()) || "";
  const tabCount = (first.match(/\t/g) || []).length;
  const commaCount = (first.match(/,/g) || []).length;
  const delim = tabCount > commaCount ? "\t" : ",";
  const rows: (string | number | null)[][] = lines.map((line) => {
    const out: (string | number | null)[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delim && !inQuotes) {
        out.push(coerceCell(cur));
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (inQuotes) throw new Error("Multiline or unclosed quoted values are unsupported. Use XLSX to preserve row numbers.");
    out.push(coerceCell(cur));
    return out;
  });
  return [{ name, rows }];
}

function coerceCell(raw: string): string | number | null {
  const t = raw.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t)
    ? n
    : t;
}

function isMonotonic(vals: number[]): boolean {
  let inc = true;
  let dec = true;
  for (let i = 1; i < vals.length; i++) {
    const cur = vals[i] ?? 0;
    const prev = vals[i - 1] ?? 0;
    if (cur < prev) inc = false;
    if (cur > prev) dec = false;
    if (!inc && !dec) return false;
  }
  return true;
}

function isUniformStepRamp(vals: number[]): boolean {
  if (vals.length < 6) return false;
  const steps: number[] = [];
  for (let i = 1; i < vals.length; i++) {
    const d = Math.abs(vals[i] - vals[i - 1]);
    if (d > 0) steps.push(d);
  }
  if (steps.length < vals.length * 0.7) return false;
  steps.sort((a, b) => a - b);
  const med = steps[Math.floor(steps.length / 2)];
  if (med <= 1e-12) return false;
  let uniform = 0;
  for (const s of steps) {
    if (Math.abs(s - med) <= 0.02 * med) uniform++;
  }
  return uniform >= steps.length * 0.85;
}

function mean(xs: number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

function std(xs: number[]): number {
  const m = mean(xs);
  let s = 0;
  for (const x of xs) s += (x - m) * (x - m);
  return Math.sqrt(s / xs.length);
}

function pearson(a: number[], b: number[]): number {
  if (a.length < 3 || a.length !== b.length) return 0;
  const ma = mean(a);
  const mb = mean(b);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    const xa = (a[i] ?? 0) - ma;
    const xb = (b[i] ?? 0) - mb;
    num += xa * xb;
    da += xa * xa;
    db += xb * xb;
  }
  if (da <= 1e-30 || db <= 1e-30) return 0;
  return num / Math.sqrt(da * db);
}

function secondDiff(xs: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < xs.length - 2; i++) {
    out.push((xs[i + 2] ?? 0) - 2 * (xs[i + 1] ?? 0) + (xs[i] ?? 0));
  }
  return out;
}

function linearFit(xs: number[], ys: number[]) {
  const mx = mean(xs);
  const my = mean(ys);
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < xs.length; i++) {
    const dx = (xs[i] ?? 0) - mx;
    const dy = (ys[i] ?? 0) - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  if (sxx <= 1e-30 || syy <= 1e-30) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let ssRes = 0;
  let maxResidual = 0;
  for (let i = 0; i < xs.length; i++) {
    const err = Math.abs((ys[i] ?? 0) - (slope * (xs[i] ?? 0) + intercept));
    ssRes += err * err;
    if (err > maxResidual) maxResidual = err;
  }
  const r2 = 1 - ssRes / syy;
  return { slope, intercept, r2, maxResidual };
}

type ColumnSeries = {
  colIdx: number;
  letter: string;
  header: string;
  ownHeader: string;
  map: Map<number, number>;
  values: number[];
  startRow: number;
  endRow: number;
  monotonic: boolean;
  uniformStepRamp: boolean;
  uniqueCount: number;
  sd: number;
};

function extractColumns(sheet: SheetGrid): ColumnSeries[] {
  const maxCols = Math.min(
    200,
    sheet.rows.reduce((m, r) => Math.max(m, r.length), 0),
  );
  // Pre-scan per-column presence and sparse horizontal group-header rows (rows 0–5)
  // so unmerged group labels (e.g. "With light" over cols B:C or "SAN-CeHP-PBI" over G:I)
  // attach to sibling sub-columns without crossing blank separator columns.
  const colHasContent: boolean[] = Array(maxCols).fill(false);
  const colFirstNumRow: number[] = Array(maxCols).fill(-1);
  for (let c = 0; c < maxCols; c++) {
    for (let r = 0; r < sheet.rows.length; r++) {
      const v = sheet.rows[r]?.[c];
      if (typeof v === "number" && Number.isFinite(v)) {
        colHasContent[c] = true;
        if (colFirstNumRow[c] < 0) colFirstNumRow[c] = r;
      } else if (typeof v === "string" && v.trim() && r < 6) {
        colHasContent[c] = true;
      }
    }
  }
  const propagatedGroup: (string | null)[][] = Array.from({ length: 6 }, () =>
    Array<string | null>(maxCols).fill(null),
  );
  for (let r = 0; r < Math.min(6, sheet.rows.length); r++) {
    const row = sheet.rows[r] || [];
    const nonEmptyLabels: number[] = [];
    for (let c = 0; c < maxCols; c++) {
      const v = row[c];
      if (typeof v === "string" && v.trim() && (colFirstNumRow[c] < 0 || r < colFirstNumRow[c])) {
        nonEmptyLabels.push(c);
      }
    }
    // Only propagate sparse multi-group rows (at least 2 distinct labels and at least 1 gap),
    // skipping title-banner rows such as [A1: "Figure 1g", B1: "Long description..."].
    if (nonEmptyLabels.length < 2 || nonEmptyLabels.length >= maxCols) continue;
    if (
      r === 0 &&
      nonEmptyLabels.length === 2 &&
      nonEmptyLabels[0] === 0 &&
      nonEmptyLabels[1] === 1 &&
      typeof row[0] === "string" &&
      /^(?:supplementary\s+)?fig(?:ure)?\.?\s*\d/i.test(row[0].trim())
    ) {
      continue;
    }
    let activeLabel: string | null = null;
    for (let c = 0; c < maxCols; c++) {
      if (!colHasContent[c]) {
        activeLabel = null;
        continue;
      }
      const v = row[c];
      if (typeof v === "string" && v.trim() && (colFirstNumRow[c] < 0 || r < colFirstNumRow[c])) {
        activeLabel = v.trim();
        propagatedGroup[r][c] = activeLabel;
      } else if (activeLabel && (colFirstNumRow[c] < 0 || r < colFirstNumRow[c])) {
        // Attach the group label only if this column has its own sub-header or numeric data.
        const hasOwnHeader = Array.from({ length: 6 }, (_, rr) => rr).some(
          (rr) =>
            rr !== r &&
            (colFirstNumRow[c] < 0 || rr < colFirstNumRow[c]) &&
            typeof sheet.rows[rr]?.[c] === "string" &&
            Boolean((sheet.rows[rr][c] as string).trim()),
        );
        if (hasOwnHeader || colFirstNumRow[c] >= 0) {
          propagatedGroup[r][c] = activeLabel;
        }
      }
    }
  }

  const out: ColumnSeries[] = [];
  for (let c = 0; c < maxCols; c++) {
    const headers: string[] = [];
    const ownHeaders: string[] = [];
    const map = new Map<number, number>();
    const values: number[] = [];
    let startRow = -1;
    let endRow = -1;
    for (let r = 0; r < sheet.rows.length; r++) {
      const v = sheet.rows[r]?.[c];
      if (typeof v === "number" && Number.isFinite(v)) {
        if (startRow < 0) startRow = r + 1;
        endRow = r + 1;
        map.set(r + 1, v);
        values.push(v);
      } else if (startRow < 0 && r < 6) {
        const own = typeof v === "string" && v.trim() ? v.trim() : null;
        if (own && !ownHeaders.includes(own)) ownHeaders.push(own);
        const label = own ?? propagatedGroup[r][c];
        if (label && !headers.includes(label)) headers.push(label);
      }
    }
    if (values.length < 5) continue;
    const uniqueCount = new Set(values).size;
    if (uniqueCount < 4) continue;
    out.push({
      colIdx: c,
      letter: colLetter(c),
      header: headers.join(" · ") || `Column ${colLetter(c)}`,
      ownHeader: ownHeaders.at(-1) || `Column ${colLetter(c)}`,
      map,
      values,
      startRow,
      endRow,
      monotonic: isMonotonic(values),
      uniformStepRamp: isUniformStepRamp(values),
      uniqueCount,
      sd: std(values),
    });
  }
  return out;
}

function unitPrefix(header: string, unit: string): number | undefined {
  const match = new RegExp("(?:^|[^a-zA-Z])([mµμu]?)" + unit + "(?![a-zA-Z])").exec(header);
  if (!match) return undefined;
  return match[1] === "m" ? -3 : match[1] ? -6 : 0;
}

function areaUnit(label: string): string | undefined {
  return /\b(mm|cm|m)\s*(?:\^?[-−]?2|²|⁻²)/i.exec(label)?.[1]?.toLowerCase();
}

export function analyzeSheets(
  sheets: SheetGrid[],
  fileName: string,
): SpreadsheetReport {
  const findings: SpreadsheetFinding[] = [];
  const notes: string[] = [];
  let columnsScanned = 0;
  let gaps = 0;
  let signalPairsChecked = 0;
  let signalPairsFlagged = 0;
  let jouleTripletsChecked = 0;
  let jouleTripletsFlagged = 0;

  for (const sheet of sheets) {
    if (sheet.rows.length > 50000 || sheet.rows.some(row => row.length > 200)) {
      throw new Error("This sheet exceeds 50,000 rows or 200 columns. Select a smaller range.");
    }
    const cols = extractColumns(sheet);
    columnsScanned += cols.length;

    const signalCols = cols.filter(
      (c) =>
        c.values.length >= 15 &&
        c.uniqueCount >= 10 &&
        !c.monotonic &&
        !(VOLTAGE_OR_POTENTIAL_HEADER.test(c.ownHeader) && c.uniformStepRamp) &&
        c.sd > 1e-12 &&
        !SKIP_HEADER.test(c.ownHeader),
    );

    for (let i = 0; i < signalCols.length; i++) {
      for (let j = i + 1; j < signalCols.length; j++) {
        const a = signalCols[i];
        const b = signalCols[j];
        if (!a || !b) continue;
        if (a.header.toLowerCase() === b.header.toLowerCase()) continue;

        const sharedRows: number[] = [];
        for (const r of a.map.keys()) {
          if (b.map.has(r)) sharedRows.push(r);
        }
        if (sharedRows.length < 15) continue;
        const sortedRows = sharedRows.toSorted((x, y) => x - y);
        const xs: number[] = [];
        const ys: number[] = [];
        for (const r of sortedRows) {
          const ax = a.map.get(r);
          const by = b.map.get(r);
          if (ax !== undefined && by !== undefined) {
            xs.push(ax);
            ys.push(by);
          }
        }
        if (xs.length < 15) continue;
        if (new Set(xs).size < 10 || new Set(ys).size < 10) continue;
        if (isMonotonic(xs) || isMonotonic(ys)) continue;

        const startRow = sortedRows[0];
        const endRow = sortedRows[sortedRows.length - 1];
        if (startRow === undefined || endRow === undefined) continue;
        if (endRow - startRow + 1 !== xs.length) {
          gaps++;
          continue;
        }
        signalPairsChecked++;
        const rangeA = `${a.letter}${startRow}:${a.letter}${endRow}`;
        const rangeB = `${b.letter}${startRow}:${b.letter}${endRow}`;

        let maxAbsDiff = 0;
        const diffs: number[] = [];
        for (let k = 0; k < xs.length; k++) {
          const d = (ys[k] ?? 0) - (xs[k] ?? 0);
          diffs.push(d);
          if (Math.abs(d) > maxAbsDiff) maxAbsDiff = Math.abs(d);
        }

        if (maxAbsDiff === 0) {
          signalPairsFlagged++;
          const excelFormula = `=SUMPRODUCT(--(${rangeA}<>${rangeB}))`;
          findings.push({
            kind: "exact_duplicate",
            sheet: sheet.name,
            colA: a.letter,
            colB: b.letter,
            headerA: a.header,
            headerB: b.header,
            startRow,
            endRow,
            n: xs.length,
            slope: 1,
            intercept: 0,
            r2: 1,
            secondDiffR: 1,
            maxResidual: 0,
            summary: `${a.letter} (${a.header}) and ${b.letter} (${b.header}) match at parsed precision across ${xs.length} rows (${startRow}–${endRow}).`,
            excelFormula,
            draft: `In ${fileName}, sheet "${sheet.name}", rows ${startRow}–${endRow}, column ${a.letter} (${a.header}) and column ${b.letter} (${b.header}) agree at parsed precision at ${xs.length} points (check with Excel ${excelFormula}). Could the authors clarify whether these represent the same underlying export and whether separate original measurements are available?`,
          });
          continue;
        }

        const meanDiff = mean(diffs);
        const sdDiff = std(diffs);
        const rangeX = Math.max(...xs) - Math.min(...xs);
        if (
          Math.abs(meanDiff) > 1e-9 &&
          sdDiff <= 1e-4 * Math.max(a.sd, 1e-9) &&
          diffs.every((d) => Math.abs(d - meanDiff) <= 1e-3 * Math.max(rangeX, 1e-9))
        ) {
          signalPairsFlagged++;
          const maxResid = Math.max(...diffs.map((d) => Math.abs(d - meanDiff)));
          const sign = meanDiff >= 0 ? "+" : "−";
          const absShift = String(Math.abs(meanDiff));
          const excelFormula = `=MAX(ABS(${rangeB}-${rangeA}-(${meanDiff})))`;
          findings.push({
            kind: "constant_offset",
            sheet: sheet.name,
            colA: a.letter,
            colB: b.letter,
            headerA: a.header,
            headerB: b.header,
            startRow,
            endRow,
            n: xs.length,
            slope: 1,
            intercept: meanDiff,
            r2: pearson(xs, ys) ** 2,
            secondDiffR: pearson(secondDiff(xs), secondDiff(ys)),
            maxResidual: maxResid,
            summary: `${b.letter} (${b.header}) approximately follows ${a.letter} (${a.header}) ${sign} ${absShift} across ${xs.length} rows (max error ${maxResid.toExponential(2)}).`,
            excelFormula,
            draft: `In ${fileName}, sheet "${sheet.name}", rows ${startRow}–${endRow}, column ${b.letter} (${b.header}) approximately follows column ${a.letter} (${a.header}) ${sign} ${absShift} across all ${xs.length} rows (maximum residual ${maxResid.toExponential(2)}). Could the authors clarify whether a shared trace was shifted for plotting and whether distinct original measurements exist?`,
          });
          continue;
        }

        if (xs.length >= 25) {
          const fit = linearFit(xs, ys);
          if (!fit) continue;
          if (fit.slope <= 0) continue;
          if (fit.r2 < 0.99999) continue;
          const d2x = secondDiff(xs);
          const d2y = secondDiff(ys);
          if (std(d2x) / Math.max(std(xs), 1e-12) < 0.005) continue;
          const d2r = pearson(d2x, d2y);
          if (d2r < 0.9995) continue;
          signalPairsFlagged++;
          const slopeStr = String(fit.slope);
          const intPart =
            fit.intercept !== 0
              ? ` ${fit.intercept >= 0 ? "+" : "−"} ${String(Math.abs(fit.intercept))}`
              : "";
          const excelFormula = `=RSQ(${rangeB},${rangeA})`;
          findings.push({
            kind: "affine_scaling",
            sheet: sheet.name,
            colA: a.letter,
            colB: b.letter,
            headerA: a.header,
            headerB: b.header,
            startRow,
            endRow,
            n: xs.length,
            slope: fit.slope,
            intercept: fit.intercept,
            r2: fit.r2,
            secondDiffR: d2r,
            maxResidual: fit.maxResidual,
            summary: `${b.letter} (${b.header}) ≈ ${slopeStr} × ${a.letter} (${a.header})${intPart} across ${xs.length} rows (R² = ${fit.r2.toFixed(7)}, Δ² r = ${d2r.toFixed(6)}).`,
            excelFormula,
            draft: `In ${fileName}, sheet "${sheet.name}", rows ${startRow}–${endRow}, column ${b.letter} (${b.header}) approximately follows ${b.letter} ≈ ${slopeStr} × ${a.letter}${intPart} against ${a.letter} (${a.header}) across ${xs.length} points (R² = ${fit.r2.toFixed(7)}, second-difference correlation r = ${d2r.toFixed(6)}, max residual ${fit.maxResidual.toExponential(2)}). Could the authors clarify whether any normalization or scaling was applied and provide the original raw measurements?`,
          });
        }
      }
    }

    const isJCol = (c: ColumnSeries) =>
      /current\s*density|\bj\b|\(a\s*\/?\s*cm|\(ma\s*\/?\s*cm|\([µμu]a\s*\/?\s*cm/i.test(c.header);
    const isVCol = (c: ColumnSeries) =>
      /voltage|\bpotential\b|\bv\s*\(v\)|\bcell\s*v/i.test(c.header);
    const isPCol = (c: ColumnSeries) =>
      /power\s*density|\bp\s*\(|mw\s*\/?\s*cm|w\s*\/?\s*cm|[µμu]w\s*\/?\s*cm/i.test(c.header);
    const prefix = (header: string, unit: string) => {
      const match = new RegExp("(?:^|[^a-zA-Z])([mµμu]?)" + unit + "(?![a-zA-Z])").exec(header);
      if (!match) return undefined;
      return match[1] === "m" ? -3 : match[1] ? -6 : 0;
    };
    const area = (label: string) =>
      /\b(mm|cm|m)\s*(?:(?:\^?[-−]?2)|²|⁻²)\b/i.exec(label)?.[1]?.toLowerCase();

    const jCols = cols.filter(isJCol);
    const vCols = cols.filter((c) => isVCol(c) && !isJCol(c));
    const pCols = cols.filter((c) => isPCol(c) && !isJCol(c) && !isVCol(c));
    const usedV = new Set<ColumnSeries>();
    const usedP = new Set<ColumnSeries>();

    // Scan every (J, V, P) triplet on the sheet instead of stopping at the first match.
    for (let idx = 0; idx < jCols.length; idx++) {
      const jCol = jCols[idx];
      const nextJColIdx = idx + 1 < jCols.length ? jCols[idx + 1].colIdx : Infinity;
      const vCol =
        vCols.find((c) => !usedV.has(c) && c.colIdx > jCol.colIdx && c.colIdx < nextJColIdx) ??
        vCols.find((c) => !usedV.has(c) && Math.abs(c.colIdx - jCol.colIdx) <= 2);
      const pCol =
        pCols.find((c) => !usedP.has(c) && c.colIdx > jCol.colIdx && c.colIdx < nextJColIdx) ??
        pCols.find((c) => !usedP.has(c) && Math.abs(c.colIdx - jCol.colIdx) <= 2);
      if (!vCol || !pCol) continue;
      usedV.add(vCol);
      usedP.add(pCol);

      const shared = [...jCol.map.keys()].filter(
        (r) => vCol.map.has(r) && pCol.map.has(r),
      );
      if (shared.length < 5) continue;
      if (area(jCol.header) !== area(pCol.header)) {
        notes.push(`${sheet.name} (${jCol.letter}/${pCol.letter}) — power comparison skipped because area units differ.`);
        continue;
      }
      const j = prefix(jCol.header, "A");
      const v = prefix(vCol.header, "V");
      const p = prefix(pCol.header, "W");
      if (j === undefined || v === undefined || p === undefined) {
        notes.push(`${sheet.name} (${jCol.letter}/${vCol.letter}/${pCol.letter}) — power comparison skipped because the units were unclear.`);
        continue;
      }
      const unitScale = Number("1e" + (j + v - p));
      const ratios: number[] = [];
      let maxRel = 0;
      let badCount = 0;
      const used: number[] = [];
      for (const r of shared) {
        const jVal = jCol.map.get(r);
        const vVal = vCol.map.get(r);
        const pv = pCol.map.get(r);
        if (jVal === undefined || vVal === undefined || pv === undefined) continue;
        const jv = jVal * vVal * unitScale;
        if (jv < 1e-6 || pv <= 0) continue;
        used.push(r);
        const rel = Math.abs(pv - jv) / Math.abs(jv);
        ratios.push(pv / jv);
        if (rel > maxRel) maxRel = rel;
        if (rel > 0.02) badCount++;
      }
      if (ratios.length >= 5) {
        jouleTripletsChecked++;
        if (badCount >= Math.max(5, Math.ceil(ratios.length * 0.2)) && maxRel < 2.0) {
          jouleTripletsFlagged++;
          const startRow = Math.min(...used);
          const endRow = Math.max(...used);
          const excelFormula = `=${pCol.letter}${startRow}/(${jCol.letter}${startRow}*${vCol.letter}${startRow}*${unitScale})`;
          findings.push({
            kind: "joule_violation",
            sheet: sheet.name,
            colA: jCol.letter,
            colB: vCol.letter,
            colC: pCol.letter,
            headerA: jCol.header,
            headerB: vCol.header,
            headerC: pCol.header,
            startRow,
            endRow,
            n: ratios.length,
            maxResidual: maxRel,
            summary: `${badCount} of ${ratios.length} rows deviate from P = J × V by >2% after unit scaling × ${unitScale} (up to ${(maxRel * 100).toFixed(1)}%).`,
            excelFormula,
            draft: `In ${fileName}, sheet "${sheet.name}", rows ${startRow}–${endRow}, ${badCount} of ${ratios.length} polarization points show reported power density (${pCol.letter}) departing from J × V (${jCol.letter} × ${vCol.letter} × ${unitScale}) by up to ${(maxRel * 100).toFixed(1)}%. Could the authors clarify the active area or calculation used for power density?`,
          });
        }
      }
    }

    // Area-invariant resistive load-sweep Joule check: on sheets with a load resistance column
    // and paired (current density, power density) sweeps without a voltage column, P = I²R
    // requires P₂/P₁ = (I₂/I₁)² at every nonzero load resistance regardless of active area.
    const rCol = cols.find((c) => /\bload\s*resistance|\bresistance\b|\b[kmgµμ]?ω\b|\bohm/i.test(c.header));
    if (rCol && vCols.length === 0 && jCols.length >= 2 && pCols.length >= 2) {
      const jpPairs: Array<{ j: ColumnSeries; p: ColumnSeries }> = [];
      const pairedP = new Set<ColumnSeries>();
      for (let idx = 0; idx < jCols.length; idx++) {
        const jCol = jCols[idx];
        const nextJColIdx = idx + 1 < jCols.length ? jCols[idx + 1].colIdx : Infinity;
        const pCol = pCols.find(
          (c) => !pairedP.has(c) && c.colIdx > jCol.colIdx && c.colIdx < nextJColIdx,
        );
        if (pCol) {
          pairedP.add(pCol);
          jpPairs.push({ j: jCol, p: pCol });
        }
      }
      for (let i = 0; i < jpPairs.length; i++) {
        for (let k = i + 1; k < jpPairs.length; k++) {
          const p1 = jpPairs[i];
          const p2 = jpPairs[k];
          if (
            prefix(p1.j.header, "A") !== prefix(p2.j.header, "A") ||
            prefix(p1.p.header, "W") !== prefix(p2.p.header, "W") ||
            area(p1.j.header) !== area(p2.j.header) ||
            area(p1.p.header) !== area(p2.p.header)
          ) {
            continue;
          }
          const shared = [...rCol.map.keys()].filter(
            (r) =>
              (rCol.map.get(r) ?? 0) > 0 &&
              p1.j.map.has(r) &&
              p1.p.map.has(r) &&
              p2.j.map.has(r) &&
              p2.p.map.has(r),
          );
          if (shared.length < 5) continue;
          const used: number[] = [];
          const iRatios: number[] = [];
          const pRatios: number[] = [];
          let badCount = 0;
          let maxRel = 0;
          for (const r of shared) {
            const j1 = p1.j.map.get(r)!;
            const j2 = p2.j.map.get(r)!;
            const pw1 = p1.p.map.get(r)!;
            const pw2 = p2.p.map.get(r)!;
            if (Math.abs(j1) <= 1e-9 || Math.abs(j2) <= 1e-9 || pw1 <= 1e-9 || pw2 <= 1e-9) continue;
            const ir = j2 / j1;
            const pr = pw2 / pw1;
            const expectedPr = ir * ir;
            const rel = Math.abs(pr - expectedPr) / expectedPr;
            used.push(r);
            iRatios.push(ir);
            pRatios.push(pr);
            if (rel > maxRel) maxRel = rel;
            if (rel > 0.05) badCount++;
          }
          if (used.length >= 5) {
            jouleTripletsChecked++;
            if (badCount >= Math.max(5, Math.ceil(used.length * 0.8))) {
              jouleTripletsFlagged++;
              const startRow = Math.min(...used);
              const endRow = Math.max(...used);
              const medI = [...iRatios].sort((a, b) => a - b)[Math.floor(iRatios.length / 2)];
              const medP = [...pRatios].sort((a, b) => a - b)[Math.floor(pRatios.length / 2)];
              const expectedP = medI * medI;
              const excelFormula = `=(${p2.p.letter}${startRow}/${p1.p.letter}${startRow})/((${p2.j.letter}${startRow}/${p1.j.letter}${startRow})^2)`;
              findings.push({
                kind: "joule_violation",
                sheet: sheet.name,
                colA: p1.j.letter,
                colB: p2.j.letter,
                colC: `${p1.p.letter}/${p2.p.letter}`,
                headerA: p1.j.header,
                headerB: p2.j.header,
                headerC: `${p1.p.header} vs ${p2.p.header}`,
                startRow,
                endRow,
                n: used.length,
                maxResidual: maxRel,
                summary: `${badCount} of ${used.length} load-sweep rows contradict P = I²R: median I ratio ${medI.toFixed(4)} implies P ratio ${expectedP.toFixed(4)}, vs reported ${medP.toFixed(4)} (up to ${(maxRel * 100).toFixed(1)}% mismatch).`,
                excelFormula,
                draft: `In ${fileName}, sheet "${sheet.name}", rows ${startRow}–${endRow}, ${badCount} of ${used.length} nonzero load-resistance rows contradict P = I²R between (${p1.j.letter}, ${p1.p.letter}) and (${p2.j.letter}, ${p2.p.letter}): median current ratio ${medI.toFixed(4)} requires a power ratio of ${expectedP.toFixed(4)}, whereas reported power density ratio is ${medP.toFixed(4)} (up to ${(maxRel * 100).toFixed(1)}% discrepancy). Could the authors clarify how power density was computed from the load-sweep measurements?`,
              });
            }
          }
        }
      }
    }
  }

  const cleanSignalPairs = Math.max(0, signalPairsChecked - signalPairsFlagged);
  const cleanJouleTriplets = Math.max(0, jouleTripletsChecked - jouleTripletsFlagged);
  if (gaps) notes.push("Skipped " + gaps + " signal comparisons with gaps in the paired numeric rows.");
  if (findings.length > 0 && (signalPairsChecked > 0 || jouleTripletsChecked > 0)) {
    const parts: string[] = [];
    if (signalPairsChecked > 0) {
      parts.push(`${cleanSignalPairs} of ${signalPairsChecked} eligible signal pairs`);
    }
    if (jouleTripletsChecked > 0) {
      parts.push(`${cleanJouleTriplets} of ${jouleTripletsChecked} power-density sweeps`);
    }
    notes.push(`Negative-control baseline: ${parts.join(" and ")} showed no anomaly.`);
  }
  if (findings.length > 60) notes.push("Showing the first 60 of " + findings.length + " flags. Narrow the input to inspect the rest.");
  if (findings.length === 0) {
    notes.push(
      "No flags among eligible comparisons. This screen can miss errors. Check the original file and methods.",
    );
  } else {
    notes.push(
      "Matches alone cannot distinguish copy-paste errors, shared plotting references, deliberate scaling, or unit conversions. Always verify against the figure caption and methods.",
    );
  }

  return {
    fileName,
    sheetCount: sheets.length,
    columnsScanned,
    signalPairsChecked,
    cleanSignalPairs,
    jouleTripletsChecked,
    cleanJouleTriplets,
    findings: findings.slice(0, 60),
    notes,
  };
}

export function buildDemoWorkbook(kind: "xps" | "cv"): SheetGrid[] {
  if (kind === "xps") {
    const rows: (string | number | null)[][] = [
      ["Binding Energy (eV)", "Catalyst A (Ga2O3)", "Catalyst B (NiOx)", "Catalyst C (TiO2)"],
    ];
    for (let i = 0; i < 60; i++) {
      const be = 334 + i * 0.2;
      const peak = 420 * Math.exp(-Math.pow((be - 337.5) / 1.1, 2));
      const noise = Math.sin(i * 12.9898) * 7.3 + Math.cos(i * 78.233) * 4.1;
      const a = Number((120 + peak + noise).toFixed(4));
      const b = Number((a - 68.52).toFixed(4));
      const c = Number((115 + 360 * Math.exp(-Math.pow((be - 338.1) / 1.3, 2)) + Math.sin(i * 45.1) * 6.8).toFixed(4));
      rows.push([Number(be.toFixed(2)), a, b, c]);
    }
    return [{ name: "Fig 1g Demo", rows }];
  }
  const rows: (string | number | null)[][] = [
    ["Potential (V)", "Tensile Pt (Run 1)", "Compressive Pt (Run 2)", "Control Replicate A", "Control Replicate B"],
  ];
  for (let i = 0; i < 60; i++) {
    const v = -0.15 + i * 0.02;
    const base =
      18 * Math.exp(-Math.pow((v - 0.65) / 0.14, 2)) +
      Math.sin(i * 19.3) * 0.65 +
      Math.cos(i * 31.7) * 0.42;
    const t = Number(base.toFixed(5));
    const c = Number((1.05 * t).toFixed(5));
    const rep = Number((4.2 + 5.1 * Math.exp(-Math.pow((v - 0.52) / 0.18, 2)) + Math.sin(i * 7.1) * 0.35).toFixed(5));
    rows.push([Number(v.toFixed(3)), t, c, rep, rep]);
  }
  return [{ name: "Fig 4a Demo", rows }];
}
