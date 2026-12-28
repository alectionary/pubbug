import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

const SUPERSCRIPT_MAP: Record<string, string> = {
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
  "⁻": "-",
  "⁺": "+",
};

const NEEDS_NORM_RE = /[\u00a0\u2009\u202f\u2007\u2010-\u2014]/;

function normalizeText(text: string): string {
  if (!NEEDS_NORM_RE.test(text)) return text;
  return text
    .replace(/[\u00a0\u2009\u202f\u2007]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-")
    .replace(/[\u2010\u2011]/g, "-");
}

function decodeSuperscriptExp(raw: string): string {
  return raw.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]/g, (ch) => SUPERSCRIPT_MAP[ch] ?? ch);
}

function stripLatexBlock(raw: string): string {
  return raw.replace(/\\documentclass[\s\S]*?\\end\{document\}/g, " ").replace(/\s+/g, " ").trim();
}

function parseSciNum(raw: string): NumVal | null {
  let s = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/\u00b7/g, ".");
  if (!s || /^[<>≤≥~≈]/.test(s)) return null;
  if (/^(?:nd|bdl|na|n\/a|ns|nil|none|-+|—+|_+)$/i.test(s)) return null;
  s = s.replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");

  const sciTimes = s.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:[×x*·])\s*10\s*(?:\^\s*)?([+-]?\s*\d+|[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)(?:\s*[*†‡]+)?$/i,
  );
  if (sciTimes?.[1] && sciTimes[2]) {
    const mantStr = sciTimes[1].replace(/^\+/, "");
    const expStr = decodeSuperscriptExp(sciTimes[2]).replace(/\s+/g, "");
    const mant = Number(mantStr);
    const exp = Number(expStr);
    if (!Number.isFinite(mant) || !Number.isFinite(exp) || Math.abs(exp) > 30) return null;
    const val = mant * Math.pow(10, exp);
    if (!Number.isFinite(val)) return null;
    const dot = mantStr.indexOf(".");
    const decimals = dot === -1 ? 0 : mantStr.length - dot - 1;
    return {
      val,
      raw: `${mantStr}e${exp}`,
      decimals,
      halfUlp: 0.5 * Math.pow(10, -decimals) * Math.pow(10, exp),
      isPercent: false,
    };
  }

  const sciE = s.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[eE]\s*([+-]?\d+)(?:\s*[*†‡]+)?$/);
  if (sciE?.[1] && sciE[2]) {
    const mantStr = sciE[1].replace(/^\+/, "");
    const exp = Number(sciE[2]);
    const mant = Number(mantStr);
    if (!Number.isFinite(mant) || !Number.isFinite(exp) || Math.abs(exp) > 30) return null;
    const val = mant * Math.pow(10, exp);
    if (!Number.isFinite(val)) return null;
    const dot = mantStr.indexOf(".");
    const decimals = dot === -1 ? 0 : mantStr.length - dot - 1;
    return {
      val,
      raw: `${mantStr}e${exp}`,
      decimals,
      halfUlp: 0.5 * Math.pow(10, -decimals) * Math.pow(10, exp),
      isPercent: false,
    };
  }

  const plain = s.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*(?:[*†‡]+|[a-d]{1,2}))?$/);
  if (plain?.[1]) {
    const numStr = plain[1].replace(/^\+/, "");
    const val = Number(numStr);
    if (!Number.isFinite(val)) return null;
    const dot = numStr.indexOf(".");
    const decimals = dot === -1 ? 0 : numStr.length - dot - 1;
    return {
      val,
      raw: numStr,
      decimals,
      halfUlp: 0.5 * Math.pow(10, -decimals),
      isPercent: Boolean(plain[2]),
    };
  }

  return null;
}

function parseLeadingNum(raw: string): NumVal | null {
  const direct = parseSciNum(raw);
  if (direct) return direct;
  const cleaned = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!cleaned || /^[<>≤≥~≈]/.test(cleaned)) return null;
  if (/\d\s*(?:–|—|-|\bto\b)\s*-?\d/i.test(cleaned) && !/[eE]\s*-\d|10\s*-?\s*\d/.test(cleaned)) {
    return null;
  }
  const pmMatch = cleaned.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:\s*[eE]\s*[+-]?\d+)?)\s*(?:±|\+\/-)/);
  if (pmMatch?.[1]) return parseSciNum(pmMatch[1]);
  const parenMatch = cleaned.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:\s*[eE]\s*[+-]?\d+)?)\s*(%?)\s*\(([^)]{0,32})\)/);
  if (parenMatch?.[1]) {
    if (/\b(?:rmse|mae|mse|r2|r²|nse|kge|pbias|rsr|mape)\b/i.test(parenMatch[3] ?? "")) {
      return null;
    }
    return parseSciNum(`${parenMatch[1]}${parenMatch[2] ?? ""}`);
  }
  return null;
}

function intervalGap(aLo: number, aHi: number, bLo: number, bHi: number): number {
  if (aHi < bLo) return bLo - aHi;
  if (bHi < aLo) return aLo - bHi;
  return 0;
}

function cleanHdr(raw: string): string {
  return stripLatexBlock(raw).replace(/\s+/g, " ").trim().toLowerCase();
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 65);
  const end = Math.min(text.length, idx + len + 95);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function formatNum(x: number): string {
  if (!Number.isFinite(x)) return String(x);
  if (x !== 0 && (Math.abs(x) < 1e-3 || Math.abs(x) >= 1e6)) {
    return x.toExponential(3);
  }
  return Number(x.toFixed(4)).toString();
}

const SUMMARY_NONLINEAR_ROW_RE =
  /^(?:mean|average|avg\.?|median|min(?:imum)?|max(?:imum)?|range|sd|std\.?|s\.d\.|se|sem|cv|cv\s*%|iqr|q[1-3]|p\d{1,2}|percentile|\d+(?:st|nd|rd|th)[- ]?(?:perc|pct|percentile)|overall|all\s+(?:sites|stations|models|basins|catchments|samples)|threshold|limit|standard|guideline|criteria|rating|class(?:ification)?|very\s+good|good|satisfactory|unsatisfactory|poor|low|moderate|high|considerable|very\s+high|background|crust|shale|ucc|mac|who|epa|fao|ccme|rfd|sf|csf|tr|t\s*r|toxic|rmse|mae|mse|me|rmsse|mbe|skewness|kurtosis|mean\s+square|sum\s+of\s+squares|f(?:\s*-?\s*(?:value|ratio|stat))?)(?:\b|$)/i;

const NON_DATA_SUMMARY_ROW_RE =
  /^(?:min(?:imum)?|max(?:imum)?|range|sd|std\.?|s\.d\.|se|sem|cv|cv\s*%|iqr|median|q[1-3]|p\d{1,2}|percentile|\d+(?:st|nd|rd|th)[- ]?(?:perc|pct|percentile)|threshold|limit|standard|guideline|criteria|rating|class(?:ification)?|very\s+good|good|satisfactory|unsatisfactory|poor|low|moderate|high|considerable|very\s+high|background|crust|shale|ucc|mac|who|epa|fao|ccme|rfd|sf|csf|tr|t\s*r|toxic|p[- ]?value|f[- ]?value|f|r2|r²|n|note|notes|source|abbreviation|rmse|mae|mse|me|rmsse|mbe|skewness|kurtosis|mean\s+square|sum\s+of\s+squares|variance|df|f[- ]?ratio)(?:\b|$)/i;

const LULC_SKIP_ROW_RE =
  /^(?:min(?:imum)?|max(?:imum)?|range|sd|std\.?|s\.d\.|se|sem|cv|median|mean|average|p[- ]?value|f[- ]?value|note|notes|source|abbreviation|kappa|overall\s+accuracy)(?:\b|$)/i;

function rowHasSummaryLabel(cells: string[], re: RegExp): boolean {
  for (let c = 0; c < Math.min(cells.length, 3); c++) {
    const t = (cells[c] ?? "").trim();
    if (!t) continue;
    if (re.test(t)) return true;
  }
  for (let c = Math.max(3, cells.length - 3); c < cells.length; c++) {
    const t = (cells[c] ?? "").trim();
    if (/^(?:min(?:imum)?|max(?:imum)?|sd|std\.?|median|range|cv)$/i.test(t)) return true;
  }
  return false;
}

function rowLabelText(cells: string[]): string {
  const parts: string[] = [];
  for (let c = 0; c < Math.min(cells.length, 2); c++) {
    const t = (cells[c] ?? "").trim();
    if (t && parseLeadingNum(t) === null) parts.push(t);
  }
  return parts.join(" / ").trim();
}

const ELEMENT_SYMBOL_SET = new Set([
  "Ag", "Al", "As", "Au", "B", "Ba", "Be", "Bi", "Br", "Ca", "Cd", "Ce", "Cl", "Co",
  "Cr", "Cs", "Cu", "Dy", "Er", "Eu", "Fe", "Ga", "Gd", "Ge", "Hf", "Hg", "Ho", "I",
  "In", "Ir", "K", "La", "Li", "Lu", "Mg", "Mn", "Mo", "Na", "Nb", "Nd", "Ni", "Os",
  "P", "Pb", "Pd", "Pr", "Pt", "Rb", "Re", "Rh", "Ru", "S", "Sb", "Sc", "Se", "Si",
  "Sm", "Sn", "Sr", "Ta", "Tb", "Te", "Th", "Ti", "Tl", "Tm", "U", "V", "W", "Y",
  "Yb", "Zn", "Zr",
]);

const ELEMENT_FULL_NAME_RE =
  /^(?:arsenic|cadmium|chromium|copper|iron|mercury|manganese|nickel|lead|zinc|cobalt|vanadium|tungsten|aluminum|aluminium|barium|beryllium|antimony|selenium|strontium|titanium|thallium|uranium|molybdenum|silver|lithium|boron|bismuth|magnesium|potassium|calcium|sodium|lanthanum|cerium|zirconium|thorium|tin)(?:\s*\([^)]{1,18}\))?$/i;

function isChemicalElementLabel(raw: string): boolean {
  const cleaned = stripLatexBlock(raw).trim();
  if (!cleaned || cleaned.length > 36) return false;
  if (ELEMENT_FULL_NAME_RE.test(cleaned)) return true;
  const symMatch = cleaned.match(/^([A-Z][a-z]?)(?:\s*\(\s*(?:II|III|IV|V|VI|2\+|3\+|4\+|6\+|[a-zA-Z0-9/%· -]{1,14})\s*\))?$/);
  if (symMatch?.[1] && ELEMENT_SYMBOL_SET.has(symMatch[1])) return true;
  return false;
}

const HYDRO_DOC_CUE_RE =
  /\b(?:nash[- ]?sutcliffe|kling[- ]?gupta|swat\b|hec[- ]?hms|hydrolog\w*|watershed|catchment|streamflow|runoff|discharge|baseflow|evapotranspiration|moriasi|pbias|rsr\b|hydrograph)\b/i;

const KGE_DOC_CUE_RE = /\b(?:kling[- ]?gupta|\bkge\b|kge['’]|modified\s+kge)\b/i;

const GEOCHEM_DOC_CUE_RE =
  /\b(?:geoaccumulation|i[\s_-]?geo|contamination\s+factor|pollution\s+load\s+index|\bpli\b|hakanson|håkanson|ecological\s+risk|heavy\s+metal|trace\s+metal|trace\s+element|sediment|topsoil|soil\s+pollution|m[uü]ller|tomlinson)\b/i;

const HEALTH_RISK_DOC_CUE_RE =
  /\b(?:hazard\s+quotient|hazard\s+index|carcinogenic\s+risk|non[- ]?carcinogenic|\bhq\b|\bhi\b|\btcr\b|\bilcr\b|us\s*epa|reference\s+dose|\brfd\b|slope\s+factor|exposure\s+pathway|dermal|ingestion|inhalation)\b/i;

interface TabRow {
  lineNo: number;
  raw: string;
  cells: string[];
}

interface TabBlock {
  startLine: number;
  endLine: number;
  context: string;
  rows: TabRow[];
}

function isFreshSubheaderRow(row: TabRow): boolean {
  if (row.cells.length < 3) return false;
  const cleanedCells = row.cells.map((c) => stripLatexBlock(c)).filter((c) => c.length > 0);
  if (cleanedCells.length < 3) return false;
  const numCount = cleanedCells.filter((c) => parseLeadingNum(c) !== null).length;
  if (numCount > 0) return false;
  const joined = cleanedCells.join(" ");
  return /\b(?:hq\s*[_-]?\s*(?:ing|inh|der)|(?:i?l?cr|cri)\s*[_-]?\s*(?:ing|inh|der)|element|metals?|management\s+zone|parameter|model|sand|silt|clay|n[- ]?no3|mg\s*kg|nse|kge|rmse|rrmse|mae)\b/i.test(
    joined,
  );
}

function splitBlockOnSubheaders(blk: TabBlock): TabBlock[] {
  const out: TabBlock[] = [];
  let curRows: TabRow[] = [];
  let curCtx = blk.context;
  let seenDataRow = false;

  for (let i = 0; i < blk.rows.length; i++) {
    const row = blk.rows[i];
    if (!row) continue;
    const numCount = row.cells.filter((c) => parseLeadingNum(c) !== null).length;
    const hasLatexData = row.cells.some((c) => /\\documentclass/.test(c) && /\d/.test(c));
    if ((seenDataRow || curRows.length >= 3) && isFreshSubheaderRow(row)) {
      if (curRows.length >= 2) {
        out.push({
          startLine: curRows[0]?.lineNo ?? blk.startLine,
          endLine: curRows[curRows.length - 1]?.lineNo ?? blk.endLine,
          context: curCtx,
          rows: curRows,
        });
      }
      const prevRow = blk.rows[i - 1];
      const prevNote =
        prevRow && prevRow.cells.filter((c) => parseLeadingNum(c) !== null).length === 0
          ? stripLatexBlock(prevRow.cells.join(" ")).trim()
          : "";
      curCtx = `${blk.context} ${prevNote}`.trim();
      curRows = [row];
      seenDataRow = false;
      continue;
    }
    if (numCount >= 2 || hasLatexData) seenDataRow = true;
    curRows.push(row);
  }

  if (curRows.length >= 2) {
    out.push({
      startLine: curRows[0]?.lineNo ?? blk.startLine,
      endLine: curRows[curRows.length - 1]?.lineNo ?? blk.endLine,
      context: curCtx,
      rows: curRows,
    });
  }
  return out;
}

function extractTabBlocks(lines: string[]): TabBlock[] {
  const blocks: TabBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const ln = lines[i] ?? "";
    if (!ln.includes("\t")) {
      i++;
      continue;
    }
    const start = i;
    const rows: TabRow[] = [];
    while (i < lines.length) {
      const cur = lines[i] ?? "";
      if (cur.includes("\t")) {
        rows.push({
          lineNo: i,
          raw: cur,
          cells: cur.split("\t").map((c) => c.trim()),
        });
        i++;
      } else if (
        cur.trim().length > 0 &&
        cur.trim().length < 70 &&
        !/^table\s+\d/i.test(cur.trim()) &&
        i + 1 < lines.length &&
        (lines[i + 1] ?? "").includes("\t")
      ) {
        rows.push({
          lineNo: i,
          raw: cur,
          cells: [cur.trim()],
        });
        i++;
      } else {
        break;
      }
    }
    if (rows.filter((r) => r.cells.length >= 2).length >= 2) {
      const ctxLines: string[] = [];
      for (let k = start - 1; k >= Math.max(0, start - 6); k--) {
        const cl = lines[k] ?? "";
        if (cl.includes("\t")) break;
        ctxLines.unshift(cl);
        if (/^\s*table\s+\d/i.test(cl)) break;
      }
      const rawBlk: TabBlock = {
        startLine: start,
        endLine: i - 1,
        context: ctxLines.join(" ").replace(/\s+/g, " ").trim(),
        rows,
      };
      blocks.push(...splitBlockOnSubheaders(rawBlk));
    }
  }
  return blocks;
}

function buildEffectiveHeaders(
  rows: Array<{ cells: string[] }>,
  headerEndIdx: number,
): string[] {
  let maxCols = 0;
  for (let r = 0; r <= headerEndIdx; r++) {
    maxCols = Math.max(maxCols, rows[r]?.cells.length ?? 0);
  }
  const merged: string[] = [];
  for (let c = 0; c < maxCols; c++) {
    const parts: string[] = [];
    for (let r = 0; r <= headerEndIdx; r++) {
      const v = stripLatexBlock(rows[r]?.cells[c] ?? "");
      if (v) parts.push(v);
    }
    merged.push(parts.join(" ").replace(/\s+/g, " ").trim());
  }
  return merged;
}

function findHeaderRowRange(
  rows: Array<{ cells: string[] }>,
  matcher: (cell: string) => boolean,
): { headerStart: number; headerEnd: number; headers: string[] } | null {
  for (let r = 0; r < Math.min(rows.length, 4); r++) {
    const cells = rows[r]?.cells ?? [];
    const rowNumCount = cells.filter((c) => {
      const nv = parseLeadingNum(c);
      if (!nv) return false;
      if (nv.decimals === 0 && nv.val >= 1900 && nv.val <= 2100) return false;
      return true;
    }).length;
    if (rowNumCount >= 2) continue;
    if (cells.some((c) => matcher(c))) {
      let headerEnd = r;
      if (r + 1 < Math.min(rows.length, 5)) {
        const nextCells = rows[r + 1]?.cells ?? [];
        const numCount = nextCells.filter((c) => parseLeadingNum(c) !== null).length;
        const matchNext = nextCells.some((c) => matcher(c));
        if (numCount === 0 && (matchNext || nextCells.some((c) => /[%()a-z]/i.test(c)))) {
          headerEnd = r + 1;
        }
      }
      const start =
        r > 0 && (rows[r - 1]?.cells.filter((c) => parseLeadingNum(c) !== null).length ?? 0) === 0
          ? r - 1
          : r;
      return {
        headerStart: start,
        headerEnd,
        headers: buildEffectiveHeaders(rows.slice(start), headerEnd - start),
      };
    }
  }
  return null;
}

export function computeRsrFromNse(nse: number): number {
  if (!Number.isFinite(nse) || nse > 1) return Number.NaN;
  return Math.sqrt(Math.max(0, 1 - nse));
}

export function computeNseFromRsr(rsr: number): number {
  if (!Number.isFinite(rsr) || rsr < 0) return Number.NaN;
  return 1 - rsr * rsr;
}

export function computeKge(r: number, alpha: number, beta: number): number {
  if (!Number.isFinite(r) || !Number.isFinite(alpha) || !Number.isFinite(beta)) return Number.NaN;
  return 1 - Math.sqrt((r - 1) * (r - 1) + (alpha - 1) * (alpha - 1) + (beta - 1) * (beta - 1));
}

export function computeIgeoFromCf(cf: number): number {
  if (!Number.isFinite(cf) || cf <= 0) return Number.NaN;
  return Math.log2(cf / 1.5);
}

export function computePli(cfs: number[]): number {
  if (cfs.length === 0 || cfs.some((c) => !Number.isFinite(c) || c <= 0)) return Number.NaN;
  const logSum = cfs.reduce((acc, c) => acc + Math.log(c), 0);
  return Math.exp(logSum / cfs.length);
}

export function computeHakansonEr(tr: number, cf: number): number {
  if (!Number.isFinite(tr) || !Number.isFinite(cf) || tr < 0 || cf < 0) return Number.NaN;
  return tr * cf;
}

export function computeHakansonRi(ers: number[]): number {
  if (ers.length === 0 || ers.some((e) => !Number.isFinite(e))) return Number.NaN;
  return ers.reduce((acc, e) => acc + e, 0);
}

export function computeModifiedCd(cfs: number[]): number {
  if (cfs.length === 0 || cfs.some((c) => !Number.isFinite(c))) return Number.NaN;
  return cfs.reduce((acc, c) => acc + c, 0) / cfs.length;
}

export function computeHazardQuotient(cdi: number, rfd: number): number {
  if (!Number.isFinite(cdi) || !Number.isFinite(rfd) || rfd <= 0) return Number.NaN;
  return cdi / rfd;
}

export function computeAdditiveRiskSum(components: number[]): number {
  if (components.length === 0 || components.some((c) => !Number.isFinite(c))) return Number.NaN;
  return components.reduce((acc, c) => acc + c, 0);
}

export function computeSoilTextureSum(sand: number, silt: number, clay: number): number {
  if (!Number.isFinite(sand) || !Number.isFinite(silt) || !Number.isFinite(clay)) return Number.NaN;
  return sand + silt + clay;
}

export function computeWaterBalanceResidual(precip: number, et: number, runoff: number): number {
  if (!Number.isFinite(precip) || !Number.isFinite(et) || !Number.isFinite(runoff)) return Number.NaN;
  return precip - et - runoff;
}

function isStrictNseHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (
    /\b(?:log|ln|sqrt|modif|mnse|lnse|kge|bias|pbias|diff|delta|Δ|change|rank|weight|p[- ]?value|std|sd|se|cv|min|max|%|percent|excursion|sum\s+of\s+errors?|ccme|wqi|case\s+\d|scenario|tank|infiltration)\b/i.test(
      c,
    )
  ) {
    return false;
  }
  if (c.length > 42) return false;
  return /^(?:nse|e\s*ns|nash[- ]?sutcliffe(?:\s+efficiency)?)(?:\s*\([^)]{0,18}\))?$/i.test(c) ||
    (/\b(?:nse|nash[- ]?sutcliffe)\b/i.test(c) && !/\b(?:%|percent|log|ln|sqrt|modified|change|diff|delta|rank)\b/i.test(c));
}

function isBareNsHeader(h: string): boolean {
  const c = cleanHdr(h);
  return /^ns(?:\s*\((?:train|test|val|cal|validation|calibration)\))?$/i.test(c);
}

function isRsrHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:diff|delta|Δ|change|rank|std|sd|se|cv|min|max|%|percent)\b/i.test(c)) return false;
  return /^(?:rsr|rmse[- ]?observations?\s+standard\s+deviation\s+ratio)(?:\s*\([^)]{0,18}\))?$/i.test(c) ||
    (/\brsr\b/i.test(c) && !/\b(?:%|change|diff|delta|rank)\b/i.test(c));
}

function isR2Header(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:adj|adjusted|pseudo|nagelkerke|cox|mcfadden|conditional|marginal|diff|delta|Δ|change|rank|%|percent|std|sd|se)\b/i.test(c)) {
    return false;
  }
  return /^(?:r2|r²|r\^2|r\s*2|coefficient\s+of\s+determination(?:\s*\(\s*r[2²]\s*\))?)(?:\s*\((?:train|test|val|cal|validation|calibration|all|total)\))?$/i.test(
    c,
  );
}

const IMPROVEMENT_QUALIFIER_RE =
  /\b(?:improv(?:e|ed|ement|ements)|reduction|gain|change|diff(?:erence)?|delta|Δ|relative\s+to|%|percent|percentage)\b/i;

function isRawRmseHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:nrmse|rrmse|norm|relative|%|percent|ratio|diff|delta|change|log|ln|std|sd|se|rank|score)\b/i.test(c)) {
    return false;
  }
  return /^(?:rmse|root\s+mean\s+square(?:d)?\s+error)(?:\s*\([^)]{0,24}\))?$/i.test(c);
}

function isRawMaeHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:nmae|rmae|mape|smape|norm|relative|%|percent|ratio|diff|delta|change|log|ln|std|sd|se|rank|score)\b/i.test(c)) {
    return false;
  }
  return /^(?:mae|mean\s+absolute\s+error)(?:\s*\([^)]{0,24}\))?$/i.test(c);
}

function extractUnitParen(h: string): string {
  const m = cleanHdr(h).match(/\(([^)]{1,22})\)/);
  return m?.[1] ? m[1].replace(/\s+/g, "").toLowerCase() : "";
}

function extractPhaseTag(h: string): string {
  const c = cleanHdr(h);
  if (/\b(?:train|training|cal|calibration)\b/.test(c)) return "train";
  if (/\b(?:test|testing|val|validation)\b/.test(c)) return "test";
  return "";
}

export function scanEarthHydroNseRsr(
  text: string,
  preNorm?: string,
  preLines?: string[],
  preBlocks?: TabBlock[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || text.length < 25) return findings;
  const norm = preNorm ?? normalizeText(text);
  if (!HYDRO_DOC_CUE_RE.test(norm)) return findings;
  const seen = new Set<string>();

  const proseNseRe =
    /(?:^|[\s(,;])(?:NSE|Nash[- ]Sutcliffe(?:\s+efficiency)?(?:\s*\(\s*NSE\s*\))?)\s*(?:=|of|was|reached|attained)\s*([+-]?\d+\.\d+)(?!\d)(?!\s*(?:%|percent|ng|ug|μg|mg|ml|l\b|u\/l|iu|m3|mm|cm|km|g\b|kg))/gi;
  for (const m of norm.matchAll(proseNseRe)) {
    const raw = m[1];
    if (!raw) continue;
    const val = Number(raw);
    if (!Number.isFinite(val)) continue;
    if (val > 1.005 && val < 50) {
      const idx = m.index ?? 0;
      const ctx = norm.slice(Math.max(0, idx - 120), Math.min(norm.length, idx + m[0].length + 120));
      if (/\b(?:neuron[- ]?specific|enolase|biomarker|serum|plasma|tumor|cancer|carcinoma|percent|percentage|%|100%|0\s*to\s*100|scale\s+of\s+100)\b/i.test(ctx)) {
        continue;
      }
      const key = `nse-bound-prose:${raw}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: `earth-nse-bound-${findings.length + 1}`,
        detector: "earth_hydro_nse_rsr",
        label: "Nash–Sutcliffe Efficiency (NSE) exceeds mathematical ceiling of 1.0",
        severity: "CRITICAL",
        excerpt: snippetAt(norm, idx, m[0].length),
        reported: `NSE = ${raw}`,
        computed: "NSE ≤ 1.0 (exact upper bound, Nash & Sutcliffe 1970)",
        explanation: `Nash–Sutcliffe efficiency is defined as 1 − Σ(O_i − P_i)² / Σ(O_i − Ō)², which can never exceed 1.0 for real-valued observations and predictions; reported NSE = ${raw} is mathematically impossible.`,
        assumption: "Applies to standard dimensionless Nash–Sutcliffe Efficiency (not percentage-scaled NSE × 100%).",
      });
    }
  }

  const lines = preLines ?? norm.split("\n");
  const blocks = preBlocks ?? (norm.includes("\t") ? extractTabBlocks(lines) : []);
  for (const blk of blocks) {
    const hdr = findHeaderRowRange(
      blk.rows,
      (c) => isStrictNseHeader(c) || isRsrHeader(c) || isRawRmseHeader(c),
    );
    if (!hdr) continue;

    const rawHdrRow = blk.rows[hdr.headerEnd]?.cells ?? [];
    const maxC = Math.max(hdr.headers.length, rawHdrRow.length);
    const nseCols: number[] = [];
    const rsrCols: number[] = [];
    const r2Cols: number[] = [];
    const rmseCols: number[] = [];
    const maeCols: number[] = [];

    for (let c = 0; c < maxC; c++) {
      const cell = rawHdrRow[c] || hdr.headers[c] || "";
      const fullH = hdr.headers[c] || cell;
      const hasImprovQual = IMPROVEMENT_QUALIFIER_RE.test(fullH);
      if (isStrictNseHeader(cell) || (cell === "" && isStrictNseHeader(fullH))) nseCols.push(c);
      if (isRsrHeader(cell) || (cell === "" && isRsrHeader(fullH))) rsrCols.push(c);
      if (isR2Header(cell) || (cell === "" && isR2Header(fullH))) r2Cols.push(c);
      if (!hasImprovQual && (isRawRmseHeader(cell) || (cell === "" && isRawRmseHeader(fullH)))) {
        rmseCols.push(c);
      }
      if (!hasImprovQual && (isRawMaeHeader(cell) || (cell === "" && isRawMaeHeader(fullH)))) {
        maeCols.push(c);
      }
    }

    const hasModelMetricPartner = rsrCols.length > 0 || r2Cols.length > 0 || rmseCols.length > 0 || maeCols.length > 0;
    if (nseCols.length === 0 && hasModelMetricPartner) {
      for (let c = 0; c < maxC; c++) {
        const cell = rawHdrRow[c] || hdr.headers[c] || "";
        const fullH = hdr.headers[c] || cell;
        if (isBareNsHeader(cell) || (cell === "" && isBareNsHeader(fullH))) nseCols.push(c);
      }
    }

    if (nseCols.length === 0 && rsrCols.length === 0 && (rmseCols.length === 0 || maeCols.length === 0)) {
      continue;
    }

    const blkCtx = `${blk.context} ${hdr.headers.join(" ")}`;
    if (/\b(?:neuron[- ]?specific|enolase|serum|biomarker|percent\s+nse|nse\s*\(\s*%\s*\)|ccme|normalized\s+sum\s+of\s+(?:excursions?|errors?)|scope\s*\(\s*f1\s*\)|amplitude\s*\(\s*f3\s*\))\b/i.test(blkCtx)) {
      continue;
    }

    const isScoreOrRankTable =
      /\b(?:ranking|rank\s+table|scoring|score\s+matrix|total\s+score|friedman|topsis|ahp|point\s+system|performance\s+score)\b/i.test(
        blkCtx,
      );
    const isImprovementTable = /\b(?:improv(?:e|ed|ement|ements)|%\s*(?:change|reduction|gain)|relative\s+to\s+the)\b/i.test(
      blkCtx,
    );
    const isNsePercentTable = hdr.headers.some((h) => /\bnse\b.*%/i.test(h));
    const trimmedHdrLen = (() => {
      let end = rawHdrRow.length;
      while (end > 0 && (rawHdrRow[end - 1] ?? "").trim() === "") end--;
      return end;
    })();
    const firstHdrIsMetric =
      nseCols.includes(0) ||
      rsrCols.includes(0) ||
      r2Cols.includes(0) ||
      rmseCols.includes(0) ||
      maeCols.includes(0);

    for (let r = hdr.headerEnd + 1; r < blk.rows.length; r++) {
      const row = blk.rows[r];
      if (!row || row.cells.length < 2) continue;
      if (rowHasSummaryLabel(row.cells, NON_DATA_SUMMARY_ROW_RE)) continue;
      const rowLabel = rowLabelText(row.cells);
      if (/\b(?:rating|criteria|threshold|benchmark|classification|very\s+good|satisfactory|unsatisfactory)\b/i.test(row.raw)) {
        continue;
      }

      if (row.cells.some((c) => (c.match(/(?<![A-Za-z0-9_.])-?\d+(?:\.\d+)?(?![A-Za-z0-9_])/g)?.length ?? 0) >= 3)) {
        continue;
      }

      let rowEffLen = row.cells.length;
      while (rowEffLen > 0 && (row.cells[rowEffLen - 1] ?? "").trim() === "") rowEffLen--;
      let colOff = 0;
      if (
        firstHdrIsMetric &&
        rowEffLen === trimmedHdrLen + 1 &&
        parseLeadingNum(row.cells[0] ?? "") === null
      ) {
        colOff = 1;
      } else if (rowEffLen !== trimmedHdrLen && row.cells.length !== hdr.headers.length) {
        continue;
      }

      const isMeanRow = rowHasSummaryLabel(row.cells, /^(?:mean|average|avg\.?|overall|all\s+)(?:\b|$)/i);

      for (const nc of nseCols) {
        const nv = parseLeadingNum(row.cells[nc + colOff] ?? "");
        if (!nv || nv.isPercent || isNsePercentTable) continue;
        if (nv.val > 1.005 + nv.halfUlp && nv.val < 50 && nv.decimals >= 1) {
          const key = `nse-bound-tbl:${blk.startLine}:${r}:${nc}:${nv.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `earth-nse-bound-${findings.length + 1}`,
              detector: "earth_hydro_nse_rsr",
              label: `Impossible Nash–Sutcliffe Efficiency NSE > 1.0 (${rowLabel || `row ${r + 1}`})`,
              severity: "CRITICAL",
              excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
              reported: `NSE = ${nv.raw}`,
              computed: "NSE ≤ 1.0 (exact upper bound)",
              explanation: `Reported NSE = ${nv.raw} for ${rowLabel || `row ${r + 1}`} exceeds the theoretical ceiling of 1.0 (Nash & Sutcliffe 1970).`,
              assumption: "Applies to dimensionless Nash–Sutcliffe Efficiency (not percentage-scaled values).",
            });
          }
        }
      }

      for (const rc of rsrCols) {
        if (row.cells.every((c) => !c || /^[−–—-]?\d$|^[′'"`]+$/.test(c.trim()))) continue;
        const rv = parseLeadingNum(row.cells[rc + colOff] ?? "");
        if (!rv || rv.isPercent) continue;
        if (rv.val < -0.005 - rv.halfUlp) {
          const key = `rsr-neg:${blk.startLine}:${r}:${rc}:${rv.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `earth-rsr-neg-${findings.length + 1}`,
              detector: "earth_hydro_nse_rsr",
              label: `Impossible negative RSR (${rowLabel || `row ${r + 1}`})`,
              severity: "CRITICAL",
              excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
              reported: `RSR = ${rv.raw}`,
              computed: "RSR = RMSE / SD_obs ≥ 0",
              explanation: `RSR is a ratio of two non-negative quantities (RMSE and observed standard deviation) and cannot be negative (reported ${rv.raw}).`,
              assumption: "Applies to Moriasi et al. (2007) RMSE-observations standard deviation ratio (RSR).",
            });
          }
        }
      }

      if (!isMeanRow && nseCols.length > 0 && rsrCols.length > 0 && nseCols.length === rsrCols.length) {
        for (let k = 0; k < nseCols.length; k++) {
          const nc = nseCols[k];
          const rc = rsrCols[k];
          if (nc === undefined || rc === undefined || Math.abs(nc - rc) > 5) continue;
          const pN = extractPhaseTag(hdr.headers[nc] ?? "");
          const pR = extractPhaseTag(hdr.headers[rc] ?? "");
          if (pN && pR && pN !== pR) continue;
          const nv = parseLeadingNum(row.cells[nc + colOff] ?? "");
          const rv = parseLeadingNum(row.cells[rc + colOff] ?? "");
          if (!nv || !rv || nv.isPercent || rv.isPercent || isNsePercentTable) continue;
          if (nv.val > 1.005 || rv.val < 0 || nv.val < -100 || rv.val > 15) continue;

          const rsrLo = Math.max(0, rv.val - rv.halfUlp);
          const rsrHi = rv.val + rv.halfUlp;
          const nseFromRsrLo = 1 - rsrHi * rsrHi;
          const nseFromRsrHi = 1 - rsrLo * rsrLo;
          const gapNse = intervalGap(nv.val - nv.halfUlp, nv.val + nv.halfUlp, nseFromRsrLo, nseFromRsrHi);

          const expectedRsr = computeRsrFromNse(Math.min(1, nv.val));
          const expectedNse = computeNseFromRsr(rv.val);
          const rsrDiff = Math.abs(rv.val - expectedRsr);
          const isSmallSampleBelow = rv.val < expectedRsr && rv.val >= expectedRsr * 0.92;
          if (gapNse > 0.045 && rsrDiff > Math.max(0.035, rv.halfUlp + 0.025) && !isSmallSampleBelow) {
            const key = `nse-rsr:${blk.startLine}:${r}:${nc}:${rc}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `earth-nse-rsr-${findings.length + 1}`,
                detector: "earth_hydro_nse_rsr",
                label: `Moriasi identity NSE + RSR² = 1 violated (${rowLabel || `row ${r + 1}`})`,
                severity: gapNse > 0.15 ? "CRITICAL" : "HIGH",
                excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                reported: `NSE = ${nv.raw}, RSR = ${rv.raw} (NSE + RSR² = ${formatNum(nv.val + rv.val * rv.val)})`,
                computed: `From NSE = ${nv.raw} → RSR = √(1 − NSE) = ${formatNum(expectedRsr)}; from RSR = ${rv.raw} → NSE = 1 − RSR² = ${formatNum(expectedNse)}`,
                explanation: `By Moriasi et al. (2007), RSR = RMSE / STDEV_obs = √(1 − NSE), so NSE + RSR² = 1 identically. For ${rowLabel || `row ${r + 1}`}, reported NSE = ${nv.raw} and RSR = ${rv.raw} yield NSE + RSR² = ${formatNum(nv.val + rv.val * rv.val)} (discrepancy ${formatNum(gapNse)}).`,
                assumption: "Applies when NSE and RSR are evaluated on the same observed and simulated series using identical sample/population variance denominators.",
                proof: buildVerifiedProof("nseRsr", [rv.val], nv.raw),
              });
            }
          }
        }
      }

      if (nseCols.length > 0 && r2Cols.length > 0 && nseCols.length === r2Cols.length) {
        for (let k = 0; k < nseCols.length; k++) {
          const nc = nseCols[k];
          const r2c = r2Cols[k];
          if (nc === undefined || r2c === undefined || Math.abs(nc - r2c) > 5) continue;
          const pN = extractPhaseTag(hdr.headers[nc] ?? "");
          const pR2 = extractPhaseTag(hdr.headers[r2c] ?? "");
          if (pN && pR2 && pN !== pR2) continue;
          const nv = parseLeadingNum(row.cells[nc + colOff] ?? "");
          const r2v = parseLeadingNum(row.cells[r2c + colOff] ?? "");
          if (!nv || !r2v || nv.isPercent || r2v.isPercent || isNsePercentTable) continue;
          if (nv.val > 1.005 || r2v.val > 1.005 || r2v.val < 0) continue;

          const excess = (nv.val - nv.halfUlp) - (r2v.val + r2v.halfUlp);
          if (excess > 0.025) {
            const key = `nse-gt-r2:${blk.startLine}:${r}:${nc}:${r2c}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `earth-nse-r2-${findings.length + 1}`,
                detector: "earth_hydro_nse_rsr",
                label: `Nash–Sutcliffe Efficiency exceeds linear R² (${rowLabel || `row ${r + 1}`})`,
                severity: excess > 0.08 ? "CRITICAL" : "HIGH",
                excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                reported: `NSE = ${nv.raw}, R² = ${r2v.raw}`,
                computed: `Exact inequality requires NSE ≤ R² (NSE exceeds R² by ${formatNum(nv.val - r2v.val)})`,
                explanation: `Because ordinary least-squares R² optimizes slope and intercept whereas NSE fixes slope = 1 and intercept = 0, NSE ≤ R² holds identically for every finite paired dataset (Nash & Sutcliffe 1970). Reporting NSE = ${nv.raw} > R² = ${r2v.raw} is mathematically impossible on the same untransformed series.`,
                assumption: "Applies when NSE and R² are unadjusted metrics computed on the same observed/simulated series in the same scale (not log-NSE vs linear R²).",
              });
            }
          }
        }
      }

      if (!isScoreOrRankTable && !isImprovementTable && rmseCols.length > 0 && maeCols.length > 0 && rmseCols.length === maeCols.length) {
        for (let k = 0; k < rmseCols.length; k++) {
          const rc = rmseCols[k];
          const mc = maeCols[k];
          if (rc === undefined || mc === undefined || Math.abs(rc - mc) > 5) continue;
          const pR = extractPhaseTag(hdr.headers[rc] ?? "");
          const pM = extractPhaseTag(hdr.headers[mc] ?? "");
          if (pR && pM && pR !== pM) continue;
          const uRmse = extractUnitParen(hdr.headers[rc] ?? "");
          const uMae = extractUnitParen(hdr.headers[mc] ?? "");
          if (uRmse && uMae && uRmse !== uMae && !/^(?:train|test|val|cal)/.test(uRmse)) continue;
          const rmseV = parseLeadingNum(row.cells[rc + colOff] ?? "");
          const maeV = parseLeadingNum(row.cells[mc + colOff] ?? "");
          if (!rmseV || !maeV || rmseV.isPercent || maeV.isPercent) continue;
          if (rmseV.val <= 0 || maeV.val <= 0) continue;
          if (rmseV.decimals === 0 && maeV.decimals === 0 && rmseV.val <= 25 && maeV.val <= 25) continue;

          const deficit = (maeV.val - maeV.halfUlp) - (rmseV.val + rmseV.halfUlp);
          const relDeficit = deficit / Math.max(rmseV.val, 1e-9);
          if (deficit > 0 && relDeficit > 0.025 && deficit > Math.max(rmseV.halfUlp, maeV.halfUlp)) {
            const key = `rmse-lt-mae:${blk.startLine}:${r}:${rc}:${mc}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `earth-rmse-mae-${findings.length + 1}`,
                detector: "earth_hydro_nse_rsr",
                label: `RMSE is strictly smaller than MAE (${rowLabel || `row ${r + 1}`})`,
                severity: relDeficit > 0.1 ? "CRITICAL" : "HIGH",
                excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                reported: `RMSE = ${rmseV.raw}, MAE = ${maeV.raw}`,
                computed: `Cauchy–Schwarz inequality requires RMSE ≥ MAE (reported MAE exceeds RMSE by ${formatNum(maeV.val - rmseV.val)})`,
                explanation: `By Jensen's / Cauchy–Schwarz inequality, RMSE = √(mean(e²)) ≥ mean(|e|) = MAE identically for all real error vectors in matching units. For ${rowLabel || `row ${r + 1}`}, reported RMSE (${rmseV.raw}) < MAE (${maeV.raw}).`,
                assumption: "Applies when RMSE and MAE are computed on the same error series in identical units (not normalized NRMSE vs raw MAE).",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

function isKgeHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:np|non[- ]?param|weight|w[- ]?kge|diff|delta|Δ|change|rank|%|percent|std|sd|se|min|max)\b/i.test(c)) {
    return false;
  }
  return /^(?:kge['’″]?|kge\s*(?:2009|2012)?|kling[- ]?gupta(?:\s+efficiency)?(?:\s*\(\s*kge['’]?\s*\))?)$/i.test(c) ||
    (/\bkge['’]?\b/i.test(c) && !/\b(?:np|non[- ]?param|weight|change|diff|delta|%|rank|std|sd|se|min|max)\b/i.test(c));
}

function isKgeRHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:r2|r²|r\^2|rsr|rmse|rank|spearman|diff|delta|change|std|sd|se)\b/i.test(c)) return false;
  return /^(?:r|cc|pearson(?:'s)?\s*r|correlation(?:\s*\(\s*r\s*\))?|r\s*\(correlation\))$/i.test(c);
}

function isKgeAlphaHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:diff|delta|change|std|sd|se|cronbach)\b/i.test(c)) return false;
  return /^(?:α|alpha|γ|gamma|vr|variability(?:\s+ratio)?(?:\s*\(\s*[αγ]\s*\))?|α\s*\([^)]{0,20}\)|γ\s*\([^)]{0,20}\))$/i.test(c);
}

function isKgeBetaHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:diff|delta|change|std|sd|se|pbias|%)\b/i.test(c)) return false;
  return /^(?:β|beta|br|bias(?:\s+ratio)?(?:\s*\(\s*β\s*\))?|β\s*\([^)]{0,20}\))$/i.test(c);
}

export function scanEarthHydroKge(
  text: string,
  preNorm?: string,
  preLines?: string[],
  preBlocks?: TabBlock[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || text.length < 25) return findings;
  const norm = preNorm ?? normalizeText(text);
  if (!KGE_DOC_CUE_RE.test(norm)) return findings;
  const seen = new Set<string>();

  const hasNonStandardKgeDoc =
    /\b(?:weighted\s+kge|kge[_ ]?np|non[- ]?parametric\s+kling[- ]?gupta|pool\s+et\s+al\.?\s*\(?2018\)?|scaling\s+factors?\s+s[rαβ])\b/i.test(
      norm,
    );

  const proseKgeRe =
    /(?:^|[\s(,;])(?:KGE['’]?|Kling[- ]Gupta(?:\s+efficiency)?(?:\s*\(\s*KGE['’]?\s*\))?)\s*(?:=|of|was|reached|attained)\s*([+-]?\d+\.\d+)(?!\d)(?!\s*(?:%|percent))/gi;
  for (const m of norm.matchAll(proseKgeRe)) {
    const raw = m[1];
    if (!raw) continue;
    const val = Number(raw);
    if (!Number.isFinite(val)) continue;
    if (val > 1.005 && val < 50) {
      const idx = m.index ?? 0;
      const ctx = norm.slice(Math.max(0, idx - 100), Math.min(norm.length, idx + m[0].length + 100));
      if (/\b(?:percent|percentage|%|100%)\b/i.test(ctx)) continue;
      const key = `kge-bound-prose:${raw}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: `earth-kge-bound-${findings.length + 1}`,
        detector: "earth_hydro_kge_replay",
        label: "Kling–Gupta Efficiency (KGE) exceeds mathematical ceiling of 1.0",
        severity: "CRITICAL",
        excerpt: snippetAt(norm, idx, m[0].length),
        reported: `KGE = ${raw}`,
        computed: "KGE = 1 − √((r − 1)² + (α − 1)² + (β − 1)²) ≤ 1.0",
        explanation: `Kling–Gupta efficiency (Gupta et al. 2009; Kling et al. 2012) subtracts a non-negative Euclidean distance from 1.0 and can never exceed 1.0; reported KGE = ${raw} is mathematically impossible.`,
        assumption: "Applies to standard dimensionless KGE or KGE' (not percentage-scaled values).",
      });
    }
  }

  const lines = preLines ?? norm.split("\n");
  const blocks = preBlocks ?? (norm.includes("\t") ? extractTabBlocks(lines) : []);
  for (const blk of blocks) {
    const hdr = findHeaderRowRange(blk.rows, (c) => isKgeHeader(c));
    if (!hdr) continue;

    const rawHdrRow = blk.rows[hdr.headerEnd]?.cells ?? [];
    const kgeCols: number[] = [];
    const rCols: number[] = [];
    const alphaCols: number[] = [];
    const betaCols: number[] = [];

    for (let c = 0; c < Math.max(hdr.headers.length, rawHdrRow.length); c++) {
      const cell = rawHdrRow[c] || hdr.headers[c] || "";
      const fullH = hdr.headers[c] || cell;
      if (isKgeHeader(cell) || (cell === "" && isKgeHeader(fullH))) kgeCols.push(c);
      if (isKgeRHeader(cell) || (cell === "" && isKgeRHeader(fullH))) rCols.push(c);
      if (isKgeAlphaHeader(cell) || (cell === "" && isKgeAlphaHeader(fullH))) alphaCols.push(c);
      if (isKgeBetaHeader(cell) || (cell === "" && isKgeBetaHeader(fullH))) betaCols.push(c);
    }

    if (kgeCols.length === 0) continue;
    const isKgePct = hdr.headers.some((h) => /\bkge\b.*%/i.test(h));

    for (let r = hdr.headerEnd + 1; r < blk.rows.length; r++) {
      const row = blk.rows[r];
      if (!row || row.cells.length < 2) continue;
      if (rowHasSummaryLabel(row.cells, NON_DATA_SUMMARY_ROW_RE)) continue;
      const rowLabel = rowLabelText(row.cells);
      const isMeanRow = rowHasSummaryLabel(row.cells, SUMMARY_NONLINEAR_ROW_RE);

      for (let k = 0; k < kgeCols.length; k++) {
        const kc = kgeCols[k];
        if (kc === undefined) continue;
        const kv = parseLeadingNum(row.cells[kc] ?? "");
        if (!kv || kv.isPercent || isKgePct) continue;

        if (kv.val > 1.005 + kv.halfUlp && kv.val < 50 && kv.decimals >= 1) {
          const key = `kge-bound-tbl:${blk.startLine}:${r}:${kc}:${kv.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `earth-kge-bound-${findings.length + 1}`,
              detector: "earth_hydro_kge_replay",
              label: `Impossible Kling–Gupta Efficiency KGE > 1.0 (${rowLabel || `row ${r + 1}`})`,
              severity: "CRITICAL",
              excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
              reported: `KGE = ${kv.raw}`,
              computed: "KGE ≤ 1.0 (exact upper bound)",
              explanation: `Reported KGE = ${kv.raw} for ${rowLabel || `row ${r + 1}`} exceeds the theoretical maximum of 1.0 (Gupta et al. 2009; Kling et al. 2012).`,
              assumption: "Applies to dimensionless KGE / KGE'.",
            });
          }
          continue;
        }

        if (hasNonStandardKgeDoc || isMeanRow) continue;

        const rc = rCols.length === kgeCols.length ? rCols[k] : rCols.find((c) => Math.abs(c - kc) <= 4);
        const ac = alphaCols.length === kgeCols.length ? alphaCols[k] : alphaCols.find((c) => Math.abs(c - kc) <= 4);
        const bc = betaCols.length === kgeCols.length ? betaCols[k] : betaCols.find((c) => Math.abs(c - kc) <= 4);

        const rv = rc !== undefined ? parseLeadingNum(row.cells[rc] ?? "") : null;
        const av = ac !== undefined ? parseLeadingNum(row.cells[ac] ?? "") : null;
        const bv = bc !== undefined ? parseLeadingNum(row.cells[bc] ?? "") : null;

        if (rv && av && bv && !rv.isPercent && !av.isPercent && !bv.isPercent) {
          if (Math.abs(rv.val) > 1.005 || av.val < 0 || bv.val < 0) continue;
          const rLo = Math.max(-1, rv.val - rv.halfUlp);
          const rHi = Math.min(1, rv.val + rv.halfUlp);
          const aLo = Math.max(0, av.val - av.halfUlp);
          const aHi = av.val + av.halfUlp;
          const bLo = Math.max(0, bv.val - bv.halfUlp);
          const bHi = bv.val + bv.halfUlp;

          const corners: number[] = [];
          for (const rr of [rLo, rHi]) {
            for (const aa of [aLo, aHi]) {
              for (const bb of [bLo, bHi]) {
                corners.push(computeKge(rr, aa, bb));
              }
            }
          }
          const kgeMin = Math.min(...corners);
          const kgeMax = Math.max(
            ...corners,
            computeKge(
              Math.min(Math.max(1, rLo), rHi),
              Math.min(Math.max(1, aLo), aHi),
              Math.min(Math.max(1, bLo), bHi),
            ),
          );
          const gap = intervalGap(kv.val - kv.halfUlp, kv.val + kv.halfUlp, kgeMin, kgeMax);
          const exactKge = computeKge(rv.val, av.val, bv.val);
          if (gap > 0.03) {
            const key = `kge-replay:${blk.startLine}:${r}:${kc}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `earth-kge-replay-${findings.length + 1}`,
                detector: "earth_hydro_kge_replay",
                label: `Kling–Gupta Efficiency contradicts components (r, α/γ, β) (${rowLabel || `row ${r + 1}`})`,
                severity: gap > 0.1 ? "CRITICAL" : "HIGH",
                excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                reported: `KGE = ${kv.raw} with r = ${rv.raw}, α/γ = ${av.raw}, β = ${bv.raw}`,
                computed: `KGE = 1 − √((r−1)² + (α−1)² + (β−1)²) = ${formatNum(exactKge)} (gap ${formatNum(gap)})`,
                explanation: `Replaying the Gupta et al. (2009) / Kling et al. (2012) Euclidean formula from tabulated r = ${rv.raw}, α/γ = ${av.raw}, β = ${bv.raw} gives KGE = ${formatNum(exactKge)}, contradicting reported KGE = ${kv.raw}.`,
                assumption: "Applies to unweighted standard KGE (2009) or KGE' (2012) with unit scaling weights s_r = s_α = s_β = 1.",
                proof: buildVerifiedProof("kge", [rv.val, av.val, bv.val], kv.raw),
              });
            }
          }
        } else if (rv && !rv.isPercent && Math.abs(rv.val) <= 1.005) {
          const excess = (kv.val - kv.halfUlp) - (rv.val + rv.halfUlp);
          if (excess > 0.025) {
            const key = `kge-gt-r:${blk.startLine}:${r}:${kc}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `earth-kge-r-${findings.length + 1}`,
                detector: "earth_hydro_kge_replay",
                label: `KGE exceeds its correlation component r (${rowLabel || `row ${r + 1}`})`,
                severity: excess > 0.08 ? "CRITICAL" : "HIGH",
                excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                reported: `KGE = ${kv.raw}, r = ${rv.raw}`,
                computed: "Exact inequality requires KGE ≤ r (since 1 − KGE ≥ |1 − r| = 1 − r)",
                explanation: `In standard unweighted KGE = 1 − √((r − 1)² + (α − 1)² + (β − 1)²), the Euclidean distance is at least 1 − r, forcing KGE ≤ r identically. Reported KGE = ${kv.raw} > r = ${rv.raw} is impossible.`,
                assumption: "Applies to standard unweighted KGE / KGE' where r is the Pearson correlation component.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

function isCfHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:mcd|mc\s*d|cd|c\s*d|ef|igeo|i\s*geo|pli|er|ri|hq|hi|cr|tcr|diff|delta|std|sd|se|cv|min|max|rank|class|level)\b/i.test(c)) {
    return false;
  }
  return /^(?:cf|c\s*f|c\s*f\s*i|contamination\s+factor(?:\s*\(\s*cf\s*\))?)$/i.test(c);
}

function isIgeoHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:diff|delta|std|sd|se|cv|min|max|rank|class|level|%|percent|count|number|sites?)\b/i.test(c)) return false;
  return /^(?:i[\s_-]?geo|geo[- ]?accumulation(?:\s+index)?(?:\s*\(\s*i[\s_-]?geo\s*\))?)$/i.test(c);
}

function isPliHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:diff|delta|std|sd|se|cv|min|max|rank|class|level|status)\b/i.test(c)) return false;
  return /^(?:pli|pollution\s+load\s+index(?:\s*\(\s*pli\s*\))?)$/i.test(c);
}

function isMcdHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:diff|delta|std|sd|se|cv|min|max|rank|class|level|status)\b/i.test(c)) return false;
  return /^(?:mcd|mc\s*d|m\s*cd|modified\s+degree\s+of\s+contamination(?:\s*\(\s*mcd\s*\))?)$/i.test(c);
}

function isCdHeader(h: string): boolean {
  const trimmed = stripLatexBlock(h).trim();
  if (trimmed === "Cd") return false;
  const c = cleanHdr(h);
  if (/\b(?:mcd|mc\s*d|cadmium|diff|delta|std|sd|se|cv|min|max|rank|class|level|status)\b/i.test(c)) {
    return false;
  }
  return /^(?:cd|c\s*d|cdeg|degree\s+of\s+contamination(?:\s*\(\s*cd\s*\))?)$/i.test(c);
}

function isRiHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:diff|delta|std|sd|se|cv|min|max|rank|class|level|grade|status|category)\b/i.test(c)) {
    return false;
  }
  return /^(?:ri|peri|eri|∑\s*e\s*r|sum\s+e\s*r|(?:potential\s+)?ecological\s+risk\s+index(?:\s*\(\s*(?:ri|peri|eri)\s*\))?)$/i.test(
    c,
  );
}

function isErHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:diff|delta|std|sd|se|cv|min|max|rank|class|level|grade|status|category)\b/i.test(c)) {
    return false;
  }
  return /^(?:e\s*r|e\s*r\s*i|e_r|er\^i|e\s*i\s*r|ecological\s+risk(?:\s+factor)?(?:\s*\(\s*e\s*r\s*\))?)$/i.test(c);
}

function isTrHeader(h: string): boolean {
  const c = cleanHdr(h);
  return /^(?:t\s*r|t\s*r\s*i|t_r|tr\^i|toxic(?:ity)?[- ]?response\s+factor(?:\s*\(\s*t\s*r\s*\))?)$/i.test(c);
}

function isCorrelationOrPcaTable(blkCtx: string, rows: TabRow[], startRow: number): boolean {
  if (/\b(?:correlation\s+matrix|pearson|spearman|kendall|principal\s+component|factor\s+loading|component\s+matrix|kriging|cross[- ]?validation|interpolation)\b/i.test(blkCtx)) {
    return true;
  }
  let starCount = 0;
  for (let r = startRow; r < Math.min(rows.length, startRow + 8); r++) {
    const raw = rows[r]?.raw ?? "";
    if (/\d\*\*/.test(raw)) starCount++;
  }
  return starCount >= 2;
}

function hasContiguousMetalSpan(
  metalCols: number[],
  targetCol: number,
  rawHdrRow: string[],
): number[] {
  const leftMetals = metalCols.filter((c) => c < targetCol);
  if (leftMetals.length < 3) return [];
  const firstM = leftMetals[0];
  const lastM = leftMetals[leftMetals.length - 1];
  if (firstM === undefined || lastM === undefined) return [];
  for (let c = firstM; c <= lastM; c++) {
    if (!leftMetals.includes(c)) {
      const h = (rawHdrRow[c] ?? "").trim();
      if (h && !/^(?:cf|er|e\s*r|e\s*i\s*r)$/i.test(cleanHdr(h))) {
        return [];
      }
    }
  }
  return leftMetals;
}

export function scanEarthGeochemIgeoPli(
  text: string,
  preNorm?: string,
  preLines?: string[],
  preBlocks?: TabBlock[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || text.length < 25) return findings;
  const norm = preNorm ?? normalizeText(text);
  if (!GEOCHEM_DOC_CUE_RE.test(norm)) return findings;
  const seen = new Set<string>();

  const lines = preLines ?? norm.split("\n");
  const blocks = preBlocks ?? (norm.includes("\t") ? extractTabBlocks(lines) : []);

  for (const blk of blocks) {
    const hdr = findHeaderRowRange(
      blk.rows,
      (c) => isCfHeader(c) || isIgeoHeader(c) || isPliHeader(c) || isChemicalElementLabel(c),
    );
    if (!hdr) continue;

    const rawHdrRow = blk.rows[hdr.headerEnd]?.cells ?? [];
    const blkCtx = `${blk.context} ${hdr.headers.join(" ")}`;
    if (isCorrelationOrPcaTable(blkCtx, blk.rows, hdr.headerEnd + 1)) continue;

    const cfCols: number[] = [];
    const igeoCols: number[] = [];
    const pliCols: number[] = [];
    const mcdCols: number[] = [];
    const riCols: number[] = [];
    const metalCols: number[] = [];

    for (let c = 0; c < Math.max(hdr.headers.length, rawHdrRow.length); c++) {
      const cell = rawHdrRow[c] || hdr.headers[c] || "";
      const fullH = hdr.headers[c] || cell;
      if (isCfHeader(cell) || (cell === "" && isCfHeader(fullH))) cfCols.push(c);
      if (isIgeoHeader(cell) || (cell === "" && isIgeoHeader(fullH))) igeoCols.push(c);
      if (isPliHeader(cell) || (cell === "" && isPliHeader(fullH))) pliCols.push(c);
      if (isMcdHeader(cell) || (cell === "" && isMcdHeader(fullH))) mcdCols.push(c);
      if (isRiHeader(cell) || (cell === "" && isRiHeader(fullH))) riCols.push(c);
      if (c > 0 && isChemicalElementLabel(cell) && !isCdHeader(cell) && !isPliHeader(cell) && !isRiHeader(cell)) {
        metalCols.push(c);
      }
    }

    const hasDifferentBgCue =
      /\b(?:hakanson|håkanson|pre[- ]?industrial)\b/i.test(norm) &&
      /\b(?:shale|turekian|wedepohl|taylor|mclennan|upper\s+continental\s+crust|\bucc\b)\b/i.test(norm);

    if (cfCols.length > 0 && igeoCols.length > 0 && cfCols.length === igeoCols.length && !hasDifferentBgCue) {
      for (let r = hdr.headerEnd + 1; r < blk.rows.length; r++) {
        const row = blk.rows[r];
        if (!row || row.cells.length < 2) continue;
        if (rowHasSummaryLabel(row.cells, NON_DATA_SUMMARY_ROW_RE)) continue;
        const rowLabel = rowLabelText(row.cells);
        const isMeanRow =
          rowHasSummaryLabel(row.cells, /^(?:mean|average|avg\.?|overall)(?:\b|$)/i) ||
          /\b(?:mean|average)\b/i.test(blkCtx);

        for (let k = 0; k < cfCols.length; k++) {
          const cc = cfCols[k];
          const ic = igeoCols[k];
          if (cc === undefined || ic === undefined || Math.abs(cc - ic) > 3) continue;
          const cfV = parseLeadingNum(row.cells[cc] ?? "");
          const igV = parseLeadingNum(row.cells[ic] ?? "");
          if (!cfV || !igV || cfV.val <= 0 || cfV.isPercent || igV.isPercent) continue;
          if (Math.abs(igV.val) > 20 || (igV.decimals === 0 && igV.val > 10)) continue;

          const cfLo = Math.max(1e-6, cfV.val - cfV.halfUlp);
          const cfHi = cfV.val + cfV.halfUlp;
          const igExpLo = computeIgeoFromCf(cfLo);
          const igExpHi = computeIgeoFromCf(cfHi);
          const igExact = computeIgeoFromCf(cfV.val);

          if (isMeanRow) {
            const jensenExcess = (igV.val - igV.halfUlp) - igExpHi;
            if (jensenExcess > 0.2) {
              const key = `igeo-jensen:${blk.startLine}:${r}:${cc}:${ic}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `earth-igeo-cf-${findings.length + 1}`,
                  detector: "earth_geochem_igeo_pli",
                  label: `Mean I_geo violates Jensen bound log₂(mean CF / 1.5) (${rowLabel || `row ${r + 1}`})`,
                  severity: jensenExcess > 0.5 ? "CRITICAL" : "HIGH",
                  excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                  reported: `CF = ${cfV.raw}, I_geo = ${igV.raw}`,
                  computed: `By concavity of log₂, mean(I_geo) ≤ log₂(mean(CF) / 1.5) = ${formatNum(igExact)}`,
                  explanation: `Because I_geo = log₂(CF / 1.5) is strictly concave, Jensen's inequality forces mean(I_geo) ≤ log₂(mean(CF) / 1.5) = ${formatNum(igExact)} under a common background value. Reported I_geo = ${igV.raw} exceeds this ceiling by ${formatNum(jensenExcess)}.`,
                  assumption: "Applies when CF and I_geo use the same geochemical background concentration B_n.",
                });
              }
            }
          } else {
            const gap = intervalGap(igV.val - igV.halfUlp, igV.val + igV.halfUlp, igExpLo, igExpHi);
            if (gap > 0.2) {
              const key = `igeo-cf:${blk.startLine}:${r}:${cc}:${ic}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `earth-igeo-cf-${findings.length + 1}`,
                  detector: "earth_geochem_igeo_pli",
                  label: `I_geo contradicts Müller identity log₂(CF / 1.5) (${rowLabel || `row ${r + 1}`})`,
                  severity: gap > 0.5 ? "CRITICAL" : "HIGH",
                  excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                  reported: `CF = ${cfV.raw}, I_geo = ${igV.raw}`,
                  computed: `I_geo = log₂(CF / 1.5) = ${formatNum(igExact)} (gap ${formatNum(gap)})`,
                  explanation: `Under a shared background value B_n, Müller's geoaccumulation index satisfies I_geo = log₂(C_n / (1.5 B_n)) = log₂(CF / 1.5). For ${rowLabel || `row ${r + 1}`}, CF = ${cfV.raw} gives I_geo = ${formatNum(igExact)}, contradicting reported I_geo = ${igV.raw}.`,
                  assumption: "Applies when CF and I_geo are computed for a single sample/site using the same geochemical background B_n.",
                });
              }
            }
          }
        }
      }
    }

    const pliCol0 = pliCols[0];
    const isCfMatrixTable =
      pliCol0 !== undefined &&
      riCols.length === 0 &&
      /\b(?:contamination\s+factor|\bcf\b|c\s*f\s*i|single[- ]factor\s+pollution)\b/i.test(blkCtx) &&
      !/\b(?:concentration|mg\/kg|mg\s*kg|μg\/|ug\/|enrichment\s+factor|\bef\b|ecological\s+risk|\ber\b|e\s*r\s*i|i[\s_-]?geo|geoaccumulation)\b/i.test(
        blkCtx,
      );

    if (isCfMatrixTable) {
      const spanMetals = hasContiguousMetalSpan(metalCols, pliCol0, rawHdrRow);
      if (spanMetals.length >= 3) {
        for (let r = hdr.headerEnd + 1; r < blk.rows.length; r++) {
          const row = blk.rows[r];
          if (!row || row.cells.length < 4) continue;
          if (rowHasSummaryLabel(row.cells, SUMMARY_NONLINEAR_ROW_RE)) continue;
          const rowLabel = rowLabelText(row.cells);

          const pliV = parseLeadingNum(row.cells[pliCol0] ?? "");
          if (!pliV || pliV.val <= 0 || pliV.isPercent) continue;

          const cfs: NumVal[] = [];
          let missing = false;
          for (const mc of spanMetals) {
            const v = parseLeadingNum(row.cells[mc] ?? "");
            if (!v || v.val <= 0 || v.isPercent) {
              missing = true;
              break;
            }
            cfs.push(v);
          }
          if (missing || cfs.length < 3) continue;

          const pliLo = computePli(cfs.map((c) => Math.max(1e-6, c.val - c.halfUlp)));
          const pliHi = computePli(cfs.map((c) => c.val + c.halfUlp));
          const pliExact = computePli(cfs.map((c) => c.val));
          const gap = intervalGap(pliV.val - pliV.halfUlp, pliV.val + pliV.halfUlp, pliLo, pliHi);
          const relGap = gap / Math.max(pliExact, 0.25);

          if (gap > 0.08 && relGap > 0.06) {
            const key = `pli-gm:${blk.startLine}:${r}:${pliCol0}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `earth-pli-gm-${findings.length + 1}`,
                detector: "earth_geochem_igeo_pli",
                label: `Pollution Load Index (PLI) contradicts geometric mean of CF_i (${rowLabel || `row ${r + 1}`})`,
                severity: relGap > 0.15 ? "CRITICAL" : "HIGH",
                excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                reported: `PLI = ${pliV.raw} across ${cfs.length} metals`,
                computed: `PLI = (∏ CF_i)^(1/${cfs.length}) = ${formatNum(pliExact)} (range [${formatNum(pliLo)}, ${formatNum(pliHi)}])`,
                explanation: `Tomlinson's Pollution Load Index is the geometric mean PLI = (CF_1 × ... × CF_${cfs.length})^(1/${cfs.length}). For ${rowLabel || `row ${r + 1}`}, the tabulated CF values yield PLI = ${formatNum(pliExact)}, contradicting reported PLI = ${pliV.raw}.`,
                assumption: "Applies when PLI is computed over the exact set of metals tabulated in the row without unlisted metals.",
              });
            }
          }
        }
      }
    }

    if (pliCols.length > 0 && mcdCols.length > 0 && pliCols.length === mcdCols.length) {
      for (let r = hdr.headerEnd + 1; r < blk.rows.length; r++) {
        const row = blk.rows[r];
        if (!row || row.cells.length < 2) continue;
        if (rowHasSummaryLabel(row.cells, NON_DATA_SUMMARY_ROW_RE)) continue;
        const rowLabel = rowLabelText(row.cells);
        for (let k = 0; k < pliCols.length; k++) {
          const pc = pliCols[k];
          const mc = mcdCols[k];
          if (pc === undefined || mc === undefined || Math.abs(pc - mc) > 5) continue;
          const pliV = parseLeadingNum(row.cells[pc] ?? "");
          const mcdV = parseLeadingNum(row.cells[mc] ?? "");
          if (!pliV || !mcdV || pliV.val <= 0 || mcdV.val <= 0) continue;
          const excess = (pliV.val - pliV.halfUlp) - (mcdV.val + mcdV.halfUlp);
          if (excess > Math.max(0.05, 0.03 * mcdV.val)) {
            const key = `pli-gt-mcd:${blk.startLine}:${r}:${pc}:${mc}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `earth-pli-mcd-${findings.length + 1}`,
                detector: "earth_geochem_igeo_pli",
                label: `PLI exceeds mC_d (violates AM–GM inequality) (${rowLabel || `row ${r + 1}`})`,
                severity: "HIGH",
                excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                reported: `PLI = ${pliV.raw}, mC_d = ${mcdV.raw}`,
                computed: "AM–GM inequality requires PLI = GM(CF) ≤ AM(CF) = mC_d",
                explanation: `Because PLI is the geometric mean of contamination factors and mC_d is their arithmetic mean, the AM–GM inequality forces PLI ≤ mC_d identically on the same metal set. Reported PLI = ${pliV.raw} > mC_d = ${mcdV.raw} is impossible.`,
                assumption: "Applies when PLI and mC_d are evaluated over the same set of metals and background values.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanEarthEcoriskHakanson(
  text: string,
  preNorm?: string,
  preLines?: string[],
  preBlocks?: TabBlock[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || text.length < 25) return findings;
  const norm = preNorm ?? normalizeText(text);
  if (!GEOCHEM_DOC_CUE_RE.test(norm)) return findings;
  const seen = new Set<string>();

  const lines = preLines ?? norm.split("\n");
  const blocks = preBlocks ?? (norm.includes("\t") ? extractTabBlocks(lines) : []);

  for (const blk of blocks) {
    const hdr = findHeaderRowRange(
      blk.rows,
      (c) => isRiHeader(c) || isErHeader(c) || isCdHeader(c) || isMcdHeader(c) || isChemicalElementLabel(c),
    );
    if (!hdr) continue;

    const rawHdrRow = blk.rows[hdr.headerEnd]?.cells ?? [];
    const topHdrRow = blk.rows[hdr.headerStart]?.cells ?? [];
    const blkCtx = `${blk.context} ${hdr.headers.join(" ")}`;
    if (isCorrelationOrPcaTable(blkCtx, blk.rows, hdr.headerEnd + 1)) continue;

    const riCols: number[] = [];
    const erCols: number[] = [];
    const cfCols: number[] = [];
    const trCols: number[] = [];
    const cdCols: number[] = [];
    const mcdCols: number[] = [];
    const metalCols: number[] = [];

    for (let c = 0; c < Math.max(hdr.headers.length, rawHdrRow.length, topHdrRow.length); c++) {
      const cell = rawHdrRow[c] || hdr.headers[c] || "";
      const topCell = topHdrRow[c] || "";
      const fullH = hdr.headers[c] || cell;
      if (isRiHeader(cell) || (cell === "" && isRiHeader(fullH))) riCols.push(c);
      if (isErHeader(cell) || (cell === "" && isErHeader(fullH))) erCols.push(c);
      if (isCfHeader(cell) || (cell === "" && isCfHeader(fullH))) cfCols.push(c);
      if (isTrHeader(cell) || (cell === "" && isTrHeader(fullH))) trCols.push(c);
      if (isCdHeader(cell) || (cell === "" && isCdHeader(fullH))) cdCols.push(c);
      if (isMcdHeader(cell) || (cell === "" && isMcdHeader(fullH))) mcdCols.push(c);
      const metalCand = isChemicalElementLabel(cell) ? cell : isChemicalElementLabel(topCell) ? topCell : "";
      if (c > 0 && metalCand && !isCdHeader(metalCand) && !isRiHeader(metalCand)) {
        metalCols.push(c);
      }
    }

    const riCol0 = riCols[0];
    const erLeftOfRi = riCol0 !== undefined ? erCols.filter((c) => c < riCol0) : [];
    const hasPairedCfErSubheaders = erLeftOfRi.length >= 3 && cfCols.length >= 3;
    if (
      riCol0 !== undefined &&
      /\b(?:ecological\s+risk|hakanson|håkanson|\ber\b|e\s*r\s*i|e\s*i\s*r|\bperi\b|\bri\b)\b/i.test(blkCtx) &&
      (hasPairedCfErSubheaders ||
        !/\b(?:concentration|mg\/kg|mg\s*kg|μg\/|ug\/|i[\s_-]?geo|geoaccumulation|enrichment\s+factor|\bef\b|contamination\s+factor|\bcf\b)\b/i.test(
          blkCtx,
        ))
    ) {
      const spanMetals = hasPairedCfErSubheaders
        ? erLeftOfRi
        : hasContiguousMetalSpan(metalCols, riCol0, rawHdrRow);
      if (spanMetals.length >= 3) {
        for (let r = hdr.headerEnd + 1; r < blk.rows.length; r++) {
          const row = blk.rows[r];
          if (!row || row.cells.length < 4) continue;
          if (rowHasSummaryLabel(row.cells, NON_DATA_SUMMARY_ROW_RE)) continue;
          const col0Num = parseLeadingNum(row.cells[0] ?? "");
          if (col0Num !== null && col0Num.decimals >= 1 && (spanMetals[0] ?? 0) === 1) continue;
          const rowLabel = rowLabelText(row.cells);

          const riV = parseLeadingNum(row.cells[riCol0] ?? "");
          if (!riV || riV.val <= 0 || riV.isPercent) continue;

          const ers: NumVal[] = [];
          let missing = false;
          for (const mc of spanMetals) {
            const v = parseLeadingNum(row.cells[mc] ?? "");
            if (!v || v.val < 0 || v.isPercent) {
              missing = true;
              break;
            }
            ers.push(v);
          }
          if (missing || ers.length < 3) continue;

          const sumVal = computeHakansonRi(ers.map((e) => e.val));
          const sumHalf = ers.reduce((acc, e) => acc + e.halfUlp, 0);
          const gap = intervalGap(riV.val - riV.halfUlp, riV.val + riV.halfUlp, sumVal - sumHalf, sumVal + sumHalf);
          const relGap = gap / Math.max(sumVal, 1);

          if (gap > 0.5 && relGap > 0.03) {
            const key = `ri-row-sum:${blk.startLine}:${r}:${riCol0}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `earth-ri-sum-${findings.length + 1}`,
                detector: "earth_ecorisk_hakanson",
                label: `Hakanson Risk Index (RI) contradicts Σ E_r^i (${rowLabel || `row ${r + 1}`})`,
                severity: relGap > 0.1 || riV.val < Math.max(...ers.map((e) => e.val)) ? "CRITICAL" : "HIGH",
                excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                reported: `RI = ${riV.raw} across ${ers.length} metals`,
                computed: `Σ E_r^i = ${formatNum(sumVal)} (discrepancy ${formatNum(gap)})`,
                explanation: `Under Hakanson (1980), composite ecological risk RI = Σ E_r^i. Summing the ${ers.length} tabulated metal E_r^i values for ${rowLabel || `row ${r + 1}`} gives ${formatNum(sumVal)}, contradicting reported RI = ${riV.raw}.`,
                assumption: "Applies when RI sums the exact set of metals listed in the row without unlisted metals.",
              });
            }
          }
        }
      }
    }

    const cdCol0 = cdCols[0];
    const mcdCol0 = mcdCols[0];
    if (
      (cdCol0 !== undefined || mcdCol0 !== undefined) &&
      /\b(?:contamination\s+factor|\bcf\b|c\s*f\s*i)\b/i.test(blkCtx) &&
      !/\b(?:concentration|mg\/kg|mg\s*kg|ecological\s+risk|\ber\b|i[\s_-]?geo|enrichment\s+factor)\b/i.test(blkCtx)
    ) {
      const targetC = cdCol0 ?? mcdCol0 ?? 0;
      const spanMetals = hasContiguousMetalSpan(metalCols, targetC, rawHdrRow);
      if (spanMetals.length >= 3) {
        for (let r = hdr.headerEnd + 1; r < blk.rows.length; r++) {
          const row = blk.rows[r];
          if (!row || row.cells.length < 4) continue;
          if (rowHasSummaryLabel(row.cells, NON_DATA_SUMMARY_ROW_RE)) continue;
          const col0Num = parseLeadingNum(row.cells[0] ?? "");
          if (col0Num !== null && col0Num.decimals >= 1 && (spanMetals[0] ?? 0) === 1) continue;
          const rowLabel = rowLabelText(row.cells);

          const cfs: NumVal[] = [];
          let missing = false;
          for (const mc of spanMetals) {
            const v = parseLeadingNum(row.cells[mc] ?? "");
            if (!v || v.val < 0 || v.isPercent) {
              missing = true;
              break;
            }
            cfs.push(v);
          }
          if (missing || cfs.length < 3) continue;

          if (cdCol0 !== undefined) {
            const cdV = parseLeadingNum(row.cells[cdCol0] ?? "");
            if (cdV && cdV.val > 0 && !cdV.isPercent) {
              const sumCf = cfs.reduce((a, b) => a + b.val, 0);
              const sumHalf = cfs.reduce((a, b) => a + b.halfUlp, 0);
              const gap = intervalGap(cdV.val - cdV.halfUlp, cdV.val + cdV.halfUlp, sumCf - sumHalf, sumCf + sumHalf);
              if (gap > 0.15 && gap / Math.max(sumCf, 1) > 0.03) {
                const key = `cd-row-sum:${blk.startLine}:${r}:${cdCol0}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `earth-cd-sum-${findings.length + 1}`,
                    detector: "earth_ecorisk_hakanson",
                    label: `Degree of contamination C_d contradicts Σ CF_i (${rowLabel || `row ${r + 1}`})`,
                    severity: gap / Math.max(sumCf, 1) > 0.1 ? "CRITICAL" : "HIGH",
                    excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                    reported: `C_d = ${cdV.raw} across ${cfs.length} metals`,
                    computed: `Σ CF_i = ${formatNum(sumCf)} (discrepancy ${formatNum(gap)})`,
                    explanation: `Hakanson's degree of contamination is C_d = Σ CF_i. Summing the ${cfs.length} metal CF values for ${rowLabel || `row ${r + 1}`} yields ${formatNum(sumCf)}, contradicting reported C_d = ${cdV.raw}.`,
                    assumption: "Applies when C_d sums the tabulated metals in the row without unlisted elements.",
                  });
                }
              }
            }
          }

          if (mcdCol0 !== undefined) {
            const mcdV = parseLeadingNum(row.cells[mcdCol0] ?? "");
            if (mcdV && mcdV.val > 0 && !mcdV.isPercent) {
              const meanCf = computeModifiedCd(cfs.map((c) => c.val));
              const meanHalf = cfs.reduce((a, b) => a + b.halfUlp, 0) / cfs.length;
              const gap = intervalGap(
                mcdV.val - mcdV.halfUlp,
                mcdV.val + mcdV.halfUlp,
                meanCf - meanHalf,
                meanCf + meanHalf,
              );
              if (gap > 0.06 && gap / Math.max(meanCf, 0.25) > 0.04) {
                const key = `mcd-row-mean:${blk.startLine}:${r}:${mcdCol0}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `earth-mcd-mean-${findings.length + 1}`,
                    detector: "earth_ecorisk_hakanson",
                    label: `Modified degree of contamination mC_d contradicts (1/n) Σ CF_i (${rowLabel || `row ${r + 1}`})`,
                    severity: gap / Math.max(meanCf, 0.25) > 0.12 ? "CRITICAL" : "HIGH",
                    excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                    reported: `mC_d = ${mcdV.raw} across ${cfs.length} metals`,
                    computed: `(1/${cfs.length}) Σ CF_i = ${formatNum(meanCf)} (discrepancy ${formatNum(gap)})`,
                    explanation: `Abrahim & Parker's modified degree of contamination is mC_d = (1/n) Σ CF_i. For ${rowLabel || `row ${r + 1}`}, the ${cfs.length} tabulated CF values average to ${formatNum(meanCf)}, contradicting reported mC_d = ${mcdV.raw}.`,
                    assumption: "Applies when mC_d averages the exact set of metals tabulated in the row.",
                  });
                }
              }
            }
          }
        }
      }
    }

    const cc0 = cfCols[0];
    const tc0 = trCols[0];
    const ec0 = erCols[0];
    if (cc0 !== undefined && tc0 !== undefined && ec0 !== undefined) {
      for (let r = hdr.headerEnd + 1; r < blk.rows.length; r++) {
        const row = blk.rows[r];
        if (!row || row.cells.length < 3) continue;
        if (rowHasSummaryLabel(row.cells, NON_DATA_SUMMARY_ROW_RE)) continue;
        const rowLabel = rowLabelText(row.cells);
        const cfV = parseLeadingNum(row.cells[cc0] ?? "");
        const trV = parseLeadingNum(row.cells[tc0] ?? "");
        const erV = parseLeadingNum(row.cells[ec0] ?? "");
        if (!cfV || !trV || !erV || cfV.val < 0 || trV.val <= 0 || erV.val < 0) continue;

        const erLo = Math.max(0, cfV.val - cfV.halfUlp) * Math.max(0, trV.val - trV.halfUlp);
        const erHi = (cfV.val + cfV.halfUlp) * (trV.val + trV.halfUlp);
        const erExact = computeHakansonEr(trV.val, cfV.val);
        const gap = intervalGap(erV.val - erV.halfUlp, erV.val + erV.halfUlp, erLo, erHi);
        if (gap > 0.2 && gap / Math.max(erExact, 1) > 0.04) {
          const key = `er-prod:${blk.startLine}:${r}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `earth-er-prod-${findings.length + 1}`,
              detector: "earth_ecorisk_hakanson",
              label: `Potential ecological risk E_r contradicts T_r × CF (${rowLabel || `row ${r + 1}`})`,
              severity: gap / Math.max(erExact, 1) > 0.12 ? "CRITICAL" : "HIGH",
              excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
              reported: `CF = ${cfV.raw}, T_r = ${trV.raw}, E_r = ${erV.raw}`,
              computed: `E_r = T_r × CF = ${formatNum(erExact)}`,
              explanation: `By Hakanson (1980), single-metal ecological risk is E_r^i = T_r^i × CF_i. For ${rowLabel || `row ${r + 1}`}, ${trV.raw} × ${cfV.raw} = ${formatNum(erExact)}, contradicting reported E_r = ${erV.raw}.`,
              assumption: "Applies when E_r is computed directly from the co-tabulated T_r and CF columns.",
            });
          }
        }
      }
    }

    if (erCols.length >= 1) {
      for (const ec of erCols) {
        const metalRows: Array<{ label: string; v: NumVal }> = [];
        let riRow: { lineNo: number; raw: string; v: NumVal } | null = null;
        let hasUnknownRow = false;
        for (let r = hdr.headerEnd + 1; r < blk.rows.length; r++) {
          const row = blk.rows[r];
          if (!row) continue;
          const lbl = (row.cells[0] ?? "").trim();
          const v = parseLeadingNum(row.cells[ec] ?? "");
          if (!v || v.val < 0 || v.isPercent) continue;
          if (/^(?:ri|peri|eri|total\s+(?:er|ri|ecological\s+risk)|∑\s*e\s*r)$/i.test(lbl)) {
            riRow = { lineNo: row.lineNo, raw: row.raw, v };
            break;
          }
          if (isChemicalElementLabel(lbl)) {
            metalRows.push({ label: lbl, v });
          } else if (lbl) {
            hasUnknownRow = true;
          }
        }
        if (riRow && !hasUnknownRow && metalRows.length >= 3) {
          const sumVal = computeHakansonRi(metalRows.map((m) => m.v.val));
          const sumHalf = metalRows.reduce((a, m) => a + m.v.halfUlp, 0);
          const gap = intervalGap(
            riRow.v.val - riRow.v.halfUlp,
            riRow.v.val + riRow.v.halfUlp,
            sumVal - sumHalf,
            sumVal + sumHalf,
          );
          if (gap > 0.5 && gap / Math.max(sumVal, 1) > 0.03) {
            const key = `ri-col-sum:${blk.startLine}:${ec}:${riRow.lineNo}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `earth-ri-col-${findings.length + 1}`,
                detector: "earth_ecorisk_hakanson",
                label: `Vertical Hakanson RI total contradicts Σ E_r^i (${hdr.headers[ec] || `col ${ec + 1}`})`,
                severity: gap / Math.max(sumVal, 1) > 0.1 ? "CRITICAL" : "HIGH",
                excerpt: riRow.raw.replace(/\t/g, " | ").slice(0, 180),
                reported: `RI = ${riRow.v.raw} (${metalRows.length} metals)`,
                computed: `Σ E_r^i = ${formatNum(sumVal)} (discrepancy ${formatNum(gap)})`,
                explanation: `Summing the ${metalRows.length} metal E_r^i rows (${metalRows.map((m) => m.label).join(", ")}) gives ${formatNum(sumVal)}, contradicting the reported RI total row (${riRow.v.raw}).`,
                assumption: "Applies when the RI summary row sums the metal rows directly above it.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

function isHqPathwayHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:hi|hazard\s+index|total|sum|cr|ilcr|tcr|carcinogenic|%|percent|contribution|share|ratio|diff|delta|sd|std)\b/i.test(c)) {
    return false;
  }
  return /\bhq\s*[_-]?\s*(?:ing|oral|der|derm|dermal|inh|inhal|diet|food|water|soil|dust)\b/i.test(c) ||
    /\b(?:ingestion|oral|dermal|inhalation)\s+(?:hq|hazard\s+quotient)\b/i.test(c);
}

function isHiHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:%|percent|contribution|share|ratio|diff|delta|std|sd|se|cv|min|max|class|level|risk\s+level)\b/i.test(c)) {
    return false;
  }
  return /^(?:hi|thi|∑\s*hq|sum\s*hq|total\s+hq|hazard\s+index(?:\s*\(\s*hi\s*\))?|total\s+hazard\s+index(?:\s*\(\s*thi\s*\))?)$/i.test(
    c,
  );
}

function isCrPathwayHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:tcr|total|sum|∑|hq|hi|hazard|%|percent|contribution|share|ratio|diff|delta|sd|std)\b/i.test(c)) {
    return false;
  }
  return /\b(?:i?l?cr|cri)\s*[_-]?\s*(?:ing|oral|der|derm|dermal|inh|inhal|diet|food|water|soil|dust)\b/i.test(c) ||
    /\b(?:ingestion|oral|dermal|inhalation)\s+(?:i?l?cr|cri|carcinogenic\s+risk)\b/i.test(c);
}

function isTcrHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:%|percent|contribution|share|ratio|diff|delta|std|sd|se|cv|min|max|class|level)\b/i.test(c)) {
    return false;
  }
  return /^(?:tcr|tilcr|∑\s*i?l?cr|total\s+i?l?cr|i?l?cr\s*total|cr\s*total|total\s+carcinogenic\s+risk(?:\s*\(\s*(?:tcr|cr|ilcr)\s*\))?)$/i.test(
    c,
  );
}

function isGenericHqHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:hi|index|total|sum|%|percent|diff|delta|sd|std)\b/i.test(c)) return false;
  return /^(?:hq|hazard\s+quotient(?:\s*\(\s*hq\s*\))?)$/i.test(c);
}

function isGenericCrHeader(h: string): boolean {
  const trimmed = stripLatexBlock(h).trim();
  if (trimmed === "Cr") return false;
  const c = cleanHdr(h);
  if (/\b(?:tcr|total|sum|chromium|%|percent|diff|delta|sd|std)\b/i.test(c)) return false;
  return /^(?:cr|ilcr|lcr|carcinogenic\s+risk(?:\s*\(\s*(?:cr|ilcr|lcr)\s*\))?)$/i.test(c);
}

export function scanEarthHealthRiskClosure(
  text: string,
  preNorm?: string,
  preLines?: string[],
  preBlocks?: TabBlock[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || text.length < 25) return findings;
  const norm = preNorm ?? normalizeText(text);
  if (!HEALTH_RISK_DOC_CUE_RE.test(norm)) return findings;
  const seen = new Set<string>();

  const lines = preLines ?? norm.split("\n");
  const blocks = preBlocks ?? (norm.includes("\t") ? extractTabBlocks(lines) : []);

  for (const blk of blocks) {
    const hdr = findHeaderRowRange(
      blk.rows,
      (c) =>
        isHqPathwayHeader(c) ||
        isHiHeader(c) ||
        isCrPathwayHeader(c) ||
        isTcrHeader(c) ||
        isGenericHqHeader(c) ||
        isGenericCrHeader(c),
    );
    if (!hdr) continue;

    const rawHdrRow = blk.rows[hdr.headerEnd]?.cells ?? [];
    const hqPathCols: number[] = [];
    const hiCols: number[] = [];
    const crPathCols: number[] = [];
    const tcrCols: number[] = [];
    const genericHqCols: number[] = [];
    const genericCrCols: number[] = [];

    for (let c = 0; c < Math.max(hdr.headers.length, rawHdrRow.length); c++) {
      const cell = rawHdrRow[c] || hdr.headers[c] || "";
      const fullH = hdr.headers[c] || cell;
      if (/\bsd\b|\bstd\b/i.test(cleanHdr(cell))) continue;
      if (isHqPathwayHeader(cell) || isHqPathwayHeader(fullH)) hqPathCols.push(c);
      else if (isHiHeader(cell) || (cell === "" && isHiHeader(fullH))) hiCols.push(c);
      else if (isGenericHqHeader(cell) || (cell === "" && isGenericHqHeader(fullH))) genericHqCols.push(c);

      if (isCrPathwayHeader(cell) || isCrPathwayHeader(fullH)) crPathCols.push(c);
      else if (isTcrHeader(cell) || (cell === "" && isTcrHeader(fullH))) tcrCols.push(c);
      else if (isGenericCrHeader(cell) || (cell === "" && isGenericCrHeader(fullH))) genericCrCols.push(c);
    }

    const checkPathwaySum = (
      kind: "HI" | "TCR",
      compCols: number[],
      totCols: number[],
    ) => {
      if (compCols.length < 2 || totCols.length === 0) return;
      for (let tIdx = 0; tIdx < totCols.length; tIdx++) {
        const tc = totCols[tIdx];
        if (tc === undefined) continue;
        const prevTot = tIdx > 0 ? (totCols[tIdx - 1] ?? -1) : -1;
        const nearbyComps = compCols.filter((c) => c > prevTot && c < tc && tc - c <= 6);
        if (nearbyComps.length < 2) continue;

        for (let r = hdr.headerEnd + 1; r < blk.rows.length; r++) {
          const row = blk.rows[r];
          if (!row || row.cells.length <= tc) continue;
          if (rowHasSummaryLabel(row.cells, NON_DATA_SUMMARY_ROW_RE)) continue;
          const rowLabel = rowLabelText(row.cells);

          const totV = parseLeadingNum(row.cells[tc] ?? "");
          if (!totV || totV.val < 0 || totV.isPercent) continue;

          const comps: NumVal[] = [];
          let missing = false;
          for (const cc of nearbyComps) {
            const v = parseLeadingNum(row.cells[cc] ?? "");
            if (!v || v.val < 0 || v.isPercent) {
              missing = true;
              break;
            }
            comps.push(v);
          }
          if (missing || comps.length < 2) continue;

          const sumVal = computeAdditiveRiskSum(comps.map((x) => x.val));
          const sumHalf = comps.reduce((a, x) => a + x.halfUlp, 0);
          const gap = intervalGap(
            totV.val - totV.halfUlp,
            totV.val + totV.halfUlp,
            sumVal - sumHalf,
            sumVal + sumHalf,
          );
          const scale = Math.max(sumVal, totV.val, 1e-12);
          const relGap = gap / scale;

          if (gap > 0 && relGap > 0.05) {
            const key = `hr-path-${kind}:${blk.startLine}:${r}:${tc}`;
            if (!seen.has(key)) {
              seen.add(key);
              const compLabel = kind === "HI" ? "HQ" : "CR";
              findings.push({
                id: `earth-hr-${kind.toLowerCase()}-${findings.length + 1}`,
                detector: "earth_health_risk_closure",
                label: `${kind} contradicts additive pathway sum Σ ${compLabel}_pathway (${rowLabel || `row ${r + 1}`})`,
                severity: relGap > 0.15 || totV.val < Math.max(...comps.map((c) => c.val)) ? "CRITICAL" : "HIGH",
                excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                reported: `${kind} = ${totV.raw} from [${comps.map((c) => c.raw).join(" + ")}]`,
                computed: `Σ ${compLabel}_pathway = ${formatNum(sumVal)} (relative gap ${(relGap * 100).toFixed(1)}%)`,
                explanation: `Under US EPA risk assessment guidelines, ${kind} = Σ ${compLabel}_pathway across exposure routes. For ${rowLabel || `row ${r + 1}`}, the tabulated pathway values sum to ${formatNum(sumVal)}, contradicting reported ${kind} = ${totV.raw}.`,
                assumption: "Applies when the total column sums only the adjacent pathway columns in the same row.",
              });
            }
          }
        }
      }
    };

    checkPathwaySum("HI", hqPathCols, hiCols);
    checkPathwaySum("TCR", crPathCols, tcrCols);

    const hasSubStatCol = blk.rows
      .slice(hdr.headerEnd + 1, Math.min(blk.rows.length, hdr.headerEnd + 10))
      .some((row) => /^(?:min|max|mean|median|sd)$/i.test((row.cells[1] ?? "").trim()));

    const checkVerticalSum = (
      kind: "HI" | "TCR",
      cols: number[],
      totLabelRe: RegExp,
    ) => {
      if (hasSubStatCol) return;
      for (const col of cols) {
        let metalRows: Array<{ label: string; v: NumVal }> = [];
        let skippedDataRow = false;
        for (let r = hdr.headerEnd + 1; r < blk.rows.length; r++) {
          const row = blk.rows[r];
          if (!row) continue;
          const lbl = (row.cells[0] ?? "").trim();
          if (
            /^(?:adults?|children|child|males?|females?|residents?|workers?|site\s*\d|station\s*\d|summer|winter|wet|dry)/i.test(
              lbl,
            ) &&
            row.cells.length <= 2
          ) {
            metalRows = [];
            skippedDataRow = false;
            continue;
          }
          const cellRaw = row.cells[col] ?? "";
          const v = parseLeadingNum(cellRaw);
          if (!v || v.val < 0 || v.isPercent) {
            if (isChemicalElementLabel(lbl) && cellRaw.trim().length > 0) skippedDataRow = true;
            continue;
          }

          if (totLabelRe.test(lbl)) {
            const nonEmptyTotCols = row.cells.filter((c) => parseLeadingNum(c) !== null).length;
            const prevMetalRow = blk.rows[r - 1];
            const prevNumCols = prevMetalRow
              ? prevMetalRow.cells.filter((c) => parseLeadingNum(c) !== null).length
              : nonEmptyTotCols;
            const looksColspanShifted = prevNumCols >= 4 && nonEmptyTotCols <= 2;

            if (!skippedDataRow && !looksColspanShifted && metalRows.length >= 2) {
              const sumVal = computeAdditiveRiskSum(metalRows.map((m) => m.v.val));
              const sumHalf = metalRows.reduce((a, m) => a + m.v.halfUlp, 0);
              const gap = intervalGap(
                v.val - v.halfUlp,
                v.val + v.halfUlp,
                sumVal - sumHalf,
                sumVal + sumHalf,
              );
              const scale = Math.max(sumVal, v.val, 1e-12);
              const relGap = gap / scale;
              if (gap > 0 && relGap > 0.05) {
                const key = `hr-vert-${kind}:${blk.startLine}:${col}:${r}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  const compLabel = kind === "HI" ? "HQ" : "CR";
                  findings.push({
                    id: `earth-hr-v-${kind.toLowerCase()}-${findings.length + 1}`,
                    detector: "earth_health_risk_closure",
                    label: `Vertical ${kind} summary contradicts Σ ${compLabel}_metal (${hdr.headers[col] || `col ${col + 1}`})`,
                    severity: relGap > 0.15 || v.val < Math.max(...metalRows.map((m) => m.v.val)) ? "CRITICAL" : "HIGH",
                    excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                    reported: `${lbl} = ${v.raw} across ${metalRows.length} metals`,
                    computed: `Σ ${compLabel}_metal = ${formatNum(sumVal)} (relative gap ${(relGap * 100).toFixed(1)}%)`,
                    explanation: `Summing the ${metalRows.length} metal ${compLabel} rows (${metalRows.map((m) => m.label).join(", ")}) gives ${formatNum(sumVal)}, contradicting the reported ${lbl} row (${v.raw}).`,
                    assumption: "Applies when the summary row sums the metal rows directly above it without unlisted pollutants.",
                  });
                }
              }
            }
            metalRows = [];
            skippedDataRow = false;
            continue;
          }

          if (isChemicalElementLabel(lbl)) {
            metalRows.push({ label: lbl, v });
          } else if (lbl && !NON_DATA_SUMMARY_ROW_RE.test(lbl)) {
            skippedDataRow = true;
          }
        }
      }
    };

    checkVerticalSum("HI", [...genericHqCols, ...hqPathCols, ...hiCols], /^(?:hi|thi|total\s+hq|∑\s*hq|hazard\s+index|total\s+hi|total)$/i);
    checkVerticalSum("TCR", [...genericCrCols, ...crPathCols, ...tcrCols], /^(?:tcr|tilcr|total\s+i?l?cr|∑\s*i?l?cr|total\s+carcinogenic\s+risk|total)$/i);
  }

  return findings;
}

function isSandHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:fine|coarse|medium|very|ratio|diff|delta|change|index|std|sd|se|cv|min|max)\b/i.test(c)) {
    return false;
  }
  return /^sand(?:\s*(?:\(\s*)?(?:%|g\s*\/?\s*kg|g\s*kg[-−]1|wt\s*%|percent)(?:\s*\))?)?$/i.test(c);
}

function isSiltHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:fine|coarse|medium|ratio|diff|delta|change|index|std|sd|se|cv|min|max)\b/i.test(c)) {
    return false;
  }
  return /^silt(?:\s*(?:\(\s*)?(?:%|g\s*\/?\s*kg|g\s*kg[-−]1|wt\s*%|percent)(?:\s*\))?)?$/i.test(c);
}

function isClayHeader(h: string): boolean {
  const c = cleanHdr(h);
  if (/\b(?:mineral|ratio|diff|delta|change|index|std|sd|se|cv|min|max)\b/i.test(c)) {
    return false;
  }
  return /^clay(?:\s*(?:\(\s*)?(?:%|g\s*\/?\s*kg|g\s*kg[-−]1|wt\s*%|percent)(?:\s*\))?)?$/i.test(c);
}

function isExtraFractionHeader(h: string): boolean {
  return /\b(?:gravel|coarse\s+frag|stone|rock|pebble|cobble|boulder|skeleton|organic\s+matter|som|water|moisture|air|porosity|carbonate|caco3|fine\s+sand|coarse\s+sand|medium\s+sand|very\s+fine\s+sand)\b/i.test(
    h,
  );
}

export function scanEarthSoilLulcBalance(
  text: string,
  preNorm?: string,
  preLines?: string[],
  preBlocks?: TabBlock[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || text.length < 25) return findings;
  const norm = preNorm ?? normalizeText(text);
  const seen = new Set<string>();

  const lines = preLines ?? norm.split("\n");
  const blocks = preBlocks ?? (norm.includes("\t") ? extractTabBlocks(lines) : []);

  for (const blk of blocks) {
    const hdr = findHeaderRowRange(
      blk.rows,
      (c) => isSandHeader(c) || isSiltHeader(c) || isClayHeader(c),
    );
    if (hdr) {
      const rawHdrRow = blk.rows[hdr.headerEnd]?.cells ?? [];
      const maxC = Math.max(hdr.headers.length, rawHdrRow.length);
      const sandCols: number[] = [];
      const siltCols: number[] = [];
      const clayCols: number[] = [];
      let hasExtraFraction = false;

      for (let c = 0; c < maxC; c++) {
        const cell = rawHdrRow[c] || hdr.headers[c] || "";
        const fullH = hdr.headers[c] || cell;
        if (isExtraFractionHeader(cell) || isExtraFractionHeader(fullH)) hasExtraFraction = true;
        if (isSandHeader(cell) || isSandHeader(fullH)) sandCols.push(c);
        if (isSiltHeader(cell) || isSiltHeader(fullH)) siltCols.push(c);
        if (isClayHeader(cell) || isClayHeader(fullH)) clayCols.push(c);
      }

      if (!hasExtraFraction && sandCols.length > 0 && siltCols.length > 0 && clayCols.length > 0) {
        const triples: Array<{ sa: number; si: number; cl: number }> = [];
        if (sandCols.length === siltCols.length && sandCols.length === clayCols.length) {
          for (let k = 0; k < sandCols.length; k++) {
            const sa = sandCols[k];
            const si = siltCols[k];
            const cl = clayCols[k];
            if (
              sa !== undefined &&
              si !== undefined &&
              cl !== undefined &&
              Math.max(sa, si, cl) - Math.min(sa, si, cl) <= 3
            ) {
              triples.push({ sa, si, cl });
            }
          }
        } else {
          const usedSi = new Set<number>();
          const usedCl = new Set<number>();
          for (const sa of sandCols) {
            const si = siltCols.find((x) => !usedSi.has(x) && Math.abs(x - sa) <= 3);
            const cl = clayCols.find(
              (x) => !usedCl.has(x) && Math.abs(x - sa) <= 3 && (si === undefined || Math.abs(x - si) <= 3),
            );
            if (si !== undefined && cl !== undefined) {
              usedSi.add(si);
              usedCl.add(cl);
              triples.push({ sa, si, cl });
            }
          }
        }

        const blkCtx = `${blk.context} ${hdr.headers.join(" ")}`;
        const skipSoilTbl =
          /\b(?:gravel|coarse\s+fragment|rock\s+fragment|stone\s+content|includes?\s+gravel|anova|analysis\s+of\s+variance|mean\s+square|correlation\s+matrix|shear\s+strength|cohesion|kpa|mpa)\b/i.test(
            blkCtx,
          );

        if (!skipSoilTbl) {
          for (const tri of triples) {
            const hText = `${hdr.headers[tri.sa] ?? ""} ${hdr.headers[tri.si] ?? ""} ${hdr.headers[tri.cl] ?? ""}`;
            const isGPerKg = /\bg\s*(?:\/|kg[-−]1|·\s*kg[-−]1)\s*kg/i.test(hText);
            const target = isGPerKg ? 1000 : 100;
            const tol = isGPerKg ? 25 : 2.5;

            for (let r = hdr.headerEnd + 1; r < blk.rows.length; r++) {
              const row = blk.rows[r];
              if (!row || row.cells.length < 3) continue;
              if (rowHasSummaryLabel(row.cells, NON_DATA_SUMMARY_ROW_RE)) continue;
              const rowLabel = rowLabelText(row.cells);
              if (/\b(?:organic|peat|litter|oh\b|oi\b|oe\b|kpa|mpa|pa\b|mm\b|cm\b|mg\/|dS\/m|m\/s)\b/i.test(rowLabel)) {
                continue;
              }

              const sa = parseLeadingNum(row.cells[tri.sa] ?? "");
              const si = parseLeadingNum(row.cells[tri.si] ?? "");
              const cl = parseLeadingNum(row.cells[tri.cl] ?? "");
              if (!sa || !si || !cl) continue;
              if (sa.val < 0 || si.val < 0 || cl.val < 0) continue;

              const sum = computeSoilTextureSum(sa.val, si.val, cl.val);
              const sumHalf = sa.halfUlp + si.halfUlp + cl.halfUlp;
              if (!isGPerKg && sum > 750 && sum <= 1250) continue;
              if (!isGPerKg && sum > 0.8 && sum < 1.2) continue;

              const gap = Math.max(0, Math.abs(sum - target) - sumHalf);
              if (gap > tol && sum > target * 0.4 && sum < target * 1.8) {
                const key = `soil-ternary:${blk.startLine}:${r}:${tri.sa}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  const unit = isGPerKg ? "g/kg" : "%";
                  findings.push({
                    id: `earth-soil-ternary-${findings.length + 1}`,
                    detector: "earth_soil_lulc_balance",
                    label: `Soil texture ternary Sand + Silt + Clay ≠ ${target}${unit} (${rowLabel || `row ${r + 1}`})`,
                    severity: gap > (isGPerKg ? 60 : 6) ? "CRITICAL" : "HIGH",
                    excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                    reported: `Sand = ${sa.raw}, Silt = ${si.raw}, Clay = ${cl.raw} (sum = ${formatNum(sum)}${unit})`,
                    computed: `Fine-earth texture fractions must close to ${target}${unit} (off by ${formatNum(sum - target)}${unit})`,
                    explanation: `USDA/ISSS fine-earth (<2 mm) particle-size fractions partition 100% of the mineral soil into Sand + Silt + Clay. For ${rowLabel || `row ${r + 1}`}, reported fractions sum to ${formatNum(sum)}${unit}, departing from ${target}${unit} by ${formatNum(Math.abs(sum - target))}${unit}.`,
                    assumption: "Applies when Sand, Silt, and Clay represent the exhaustive fine-earth (<2 mm) mineral texture fractions without an unlisted gravel or organic-matter fraction.",
                  });
                }
              }
            }
          }
        }
      }
    }

    const lulcHdr = findHeaderRowRange(
      blk.rows,
      (c) => /\b(?:lulc|land\s*use|land\s*cover|land[- ]?use\s*\/?\s*land[- ]?cover)\b/i.test(c),
    );
    const isLulcBlock =
      Boolean(lulcHdr) ||
      /\b(?:lulc|land[- ]?use\s*(?:and|\/|&)\s*land[- ]?cover|land[- ]?cover\s+classes?|land[- ]?use\s+types?|areal\s+distribution\s+of\s+lu)\b/i.test(
        blk.context,
      );
    if (isLulcBlock && !/\b(?:carbon\s+stock|drainage\s+class|soil\s+texture|accuracy\s+assessment)\b/i.test(blk.context)) {
      const hInfo = lulcHdr ?? findHeaderRowRange(blk.rows, (c) => /%|percent|area/i.test(c));
      if (hInfo) {
        const rawHdrRow = blk.rows[hInfo.headerEnd]?.cells ?? [];
        const pctCols: number[] = [];
        for (let c = 1; c < Math.max(hInfo.headers.length, rawHdrRow.length); c++) {
          const cell = rawHdrRow[c] || hInfo.headers[c] || "";
          const fullH = hInfo.headers[c] || cell;
          if (
            /(?:^%$|area\s*\(\s*%\s*\)|percentage|share\s*\(\s*%\s*\)|proportion\s*\(\s*%\s*\))/i.test(cleanHdr(cell)) ||
            (/(?:%|percent)/i.test(fullH) &&
              !/\b(?:change|diff|delta|gain|loss|rate|accuracy|error|kappa|producer|user|contribution)\b/i.test(fullH))
          ) {
            pctCols.push(c);
          }
        }
        for (const pc of pctCols) {
          const vals: NumVal[] = [];
          let totalRow: { lineNo: number; raw: string; v: NumVal } | null = null;
          let hasNeg = false;
          let skippedClass = false;
          for (let r = hInfo.headerEnd + 1; r < blk.rows.length; r++) {
            const row = blk.rows[r];
            if (!row) continue;
            const lbl = (row.cells[0] || row.cells[1] || "").trim();
            if (!lbl) continue;
            const v = parseLeadingNum(row.cells[pc] ?? "");
            if (!v) {
              if (!LULC_SKIP_ROW_RE.test(lbl) && !/^(?:total|sum|overall)$/i.test(lbl)) {
                skippedClass = true;
              }
              continue;
            }
            if (v.val < 0) {
              hasNeg = true;
              break;
            }
            if (/^(?:total|sum|overall|all\s+classes?)$/i.test(lbl)) {
              totalRow = { lineNo: row.lineNo, raw: row.raw, v };
              break;
            }
            if (LULC_SKIP_ROW_RE.test(lbl)) continue;
            vals.push(v);
          }
          if (hasNeg || skippedClass || !totalRow || vals.length < 3) continue;
          if (Math.abs(totalRow.v.val - 100) > 1.0) continue;

          const sumPct = vals.reduce((a, x) => a + x.val, 0);
          const sumHalf = vals.reduce((a, x) => a + x.halfUlp, 0);
          const gap = Math.max(0, Math.abs(sumPct - totalRow.v.val) - sumHalf - totalRow.v.halfUlp);
          if (gap > 2.0 && sumPct > 50 && sumPct < 160) {
            const key = `lulc-pct:${blk.startLine}:${pc}:${totalRow.lineNo}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `earth-lulc-pct-${findings.length + 1}`,
                detector: "earth_soil_lulc_balance",
                label: `LULC class percentages do not sum to reported Total (${hInfo.headers[pc] || `col ${pc + 1}`})`,
                severity: gap > 5 ? "CRITICAL" : "HIGH",
                excerpt: totalRow.raw.replace(/\t/g, " | ").slice(0, 180),
                reported: `${vals.length} LULC classes sum to ${formatNum(sumPct)}% vs reported Total = ${totalRow.v.raw}%`,
                computed: `Exhaustive land-use/land-cover shares must sum to ${totalRow.v.raw}% (off by ${formatNum(sumPct - totalRow.v.val)}%)`,
                explanation: `The ${vals.length} mutually exclusive LULC classes in column "${hInfo.headers[pc] || `col ${pc + 1}`}" sum to ${formatNum(sumPct)}%, contradicting the reported Total row of ${totalRow.v.raw}%.`,
                assumption: "Applies when the listed LULC classes partition 100% of the study area without omitted classes or overlapping sub-categories.",
              });
            }
          }
        }
      }
    }

    const isWaterBalBlock = /\b(?:water\s+balance|water\s+budget|hydrological\s+balance|catchment\s+balance)\b/i.test(
      blk.context,
    );
    if (isWaterBalBlock) {
      const wbHdr = findHeaderRowRange(
        blk.rows,
        (c) => /^(?:p|precip(?:itation)?|et|aet|evapotranspiration|q|runoff|streamflow|Δs|ds|storage)/i.test(cleanHdr(c)),
      );
      if (wbHdr) {
        const rawHdrRow = blk.rows[wbHdr.headerEnd]?.cells ?? [];
        let pCol = -1;
        let etCol = -1;
        let qCol = -1;
        let dsCol = -1;
        for (let c = 1; c < Math.max(wbHdr.headers.length, rawHdrRow.length); c++) {
          const cell = cleanHdr(rawHdrRow[c] || wbHdr.headers[c] || "");
          if (pCol === -1 && /^(?:p|precip(?:itation)?)(?:\s*\([^)]{0,16}\))?$/i.test(cell)) pCol = c;
          else if (etCol === -1 && /^(?:et|aet|et_a|evapotranspiration)(?:\s*\([^)]{0,16}\))?$/i.test(cell)) etCol = c;
          else if (qCol === -1 && /^(?:q|r|runoff|streamflow|water\s+yield)(?:\s*\([^)]{0,16}\))?$/i.test(cell)) qCol = c;
          else if (dsCol === -1 && /^(?:Δs|ds|delta\s*s|storage\s+change|Δ\s*storage)(?:\s*\([^)]{0,16}\))?$/i.test(cell)) dsCol = c;
        }
        if (pCol >= 0 && etCol >= 0 && qCol >= 0 && dsCol >= 0) {
          for (let r = wbHdr.headerEnd + 1; r < blk.rows.length; r++) {
            const row = blk.rows[r];
            if (!row) continue;
            if (rowHasSummaryLabel(row.cells, NON_DATA_SUMMARY_ROW_RE)) continue;
            const rowLabel = rowLabelText(row.cells);
            const pv = parseLeadingNum(row.cells[pCol] ?? "");
            const etv = parseLeadingNum(row.cells[etCol] ?? "");
            const qv = parseLeadingNum(row.cells[qCol] ?? "");
            const dsv = parseLeadingNum(row.cells[dsCol] ?? "");
            if (!pv || !etv || !qv || !dsv) continue;
            if (pv.val <= 0 || etv.val < 0 || qv.val < 0) continue;
            const expectedDs = computeWaterBalanceResidual(pv.val, etv.val, qv.val);
            const tolHalf = pv.halfUlp + etv.halfUlp + qv.halfUlp + dsv.halfUlp;
            const gap = Math.max(0, Math.abs(dsv.val - expectedDs) - tolHalf);
            if (gap > Math.max(5, 0.03 * pv.val)) {
              const key = `wb-closure:${blk.startLine}:${r}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `earth-wb-${findings.length + 1}`,
                  detector: "earth_soil_lulc_balance",
                  label: `Water balance P − ET − Q = ΔS violated (${rowLabel || `row ${r + 1}`})`,
                  severity: gap > 0.1 * pv.val ? "CRITICAL" : "HIGH",
                  excerpt: row.raw.replace(/\t/g, " | ").slice(0, 180),
                  reported: `P = ${pv.raw}, ET = ${etv.raw}, Q = ${qv.raw}, ΔS = ${dsv.raw}`,
                  computed: `P − ET − Q = ${formatNum(expectedDs)} (discrepancy ${formatNum(gap)})`,
                  explanation: `Catchment water-balance conservation requires P − ET − Q = ΔS in consistent depth units. For ${rowLabel || `row ${r + 1}`}, ${pv.raw} − ${etv.raw} − ${qv.raw} = ${formatNum(expectedDs)}, contradicting reported ΔS = ${dsv.raw}.`,
                  assumption: "Applies when P, ET, Q, and ΔS are reported in identical units and there are no unlisted inter-basin transfers or groundwater pumping terms.",
                });
              }
            }
          }
        }
      }
    }
  }

  return findings;
}

const MORAN_DOC_CUE_RE = /\bmoran['’]?s?\s*(?:index|i)\b/i;

function extractMoranRowNums(line: string, labelRe: RegExp): NumVal[] {
  const out: NumVal[] = [];
  const re = new RegExp(
    `${labelRe.source}\\s*[:\\t ]+([+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:\\s*(?:[×x*·]\\s*10\\s*(?:\\^\\s*)?[+-]?\\d+|[eE][+-]?\\d+))?)`,
    "gi",
  );
  for (const m of line.matchAll(re)) {
    const raw = m[1];
    if (!raw) continue;
    const nv = parseSciNum(raw);
    if (nv && !nv.isPercent) out.push(nv);
  }
  return out;
}

function checkMoranZTuple(
  iVal: NumVal,
  eVal: NumVal,
  vVal: NumVal,
  zVal: NumVal,
  label: string,
  excerpt: string,
  key: string,
  seen: Set<string>,
  findings: AdvancedFinding[],
): void {
  if (Math.abs(iVal.val) > 1.5 || eVal.val > 0.01 || eVal.val < -1.0 || vVal.val <= 0) return;
  if (vVal.val - vVal.halfUlp <= 0) return;
  const iCorners = [iVal.val - iVal.halfUlp, iVal.val + iVal.halfUlp];
  const eCorners = [eVal.val - eVal.halfUlp, eVal.val + eVal.halfUlp];
  const vCorners = [vVal.val - vVal.halfUlp, vVal.val + vVal.halfUlp];
  let zLo = Infinity;
  let zHi = -Infinity;
  for (const ic of iCorners) {
    for (const ec of eCorners) {
      for (const vc of vCorners) {
        if (vc <= 0) continue;
        const zc = (ic - ec) / Math.sqrt(vc);
        if (zc < zLo) zLo = zc;
        if (zc > zHi) zHi = zc;
      }
    }
  }
  if (!Number.isFinite(zLo) || !Number.isFinite(zHi)) return;
  const zNom = (iVal.val - eVal.val) / Math.sqrt(vVal.val);
  const absGap = Math.abs(zVal.val - zNom);
  const margin = Math.max(0.08, 0.05 * Math.max(Math.abs(zNom), Math.abs(zVal.val)));
  const outside =
    zVal.val < zLo - zVal.halfUlp - margin || zVal.val > zHi + zVal.halfUlp + margin;
  if (!outside || absGap < 0.25) return;
  if (seen.has(key)) return;
  seen.add(key);
  const severity: "CRITICAL" | "HIGH" | "MEDIUM" =
    Math.sign(zVal.val) !== Math.sign(zNom) && Math.abs(zNom) > 0.5
      ? "CRITICAL"
      : absGap >= 0.5
        ? "HIGH"
        : "MEDIUM";
  findings.push({
    id: `earth-moran-z-${findings.length + 1}`,
    detector: "earth_soil_lulc_balance",
    label: `Global Moran's I z-score inconsistent with I, E(I), and Variance (${label})`,
    severity,
    excerpt: excerpt.replace(/\t/g, " | ").slice(0, 180),
    reported: `I = ${iVal.raw}, E(I) = ${eVal.raw}, Var = ${vVal.raw}, z = ${zVal.raw}`,
    computed: `z = (I − E(I)) / √Var = ${formatNum(zNom)} (rounding interval [${formatNum(zLo)}, ${formatNum(zHi)}])`,
    explanation: `Global Moran's I standardizes I via z = (I − E(I)) / √Var. For ${label}, reported I = ${iVal.raw}, E(I) = ${eVal.raw}, and Var = ${vVal.raw} yield z = ${formatNum(zNom)} (and remain within [${formatNum(zLo)}, ${formatNum(zHi)}] across worst-case rounding bounds), contradicting reported z = ${zVal.raw}.`,
    assumption:
      "Applies to analytical Global Moran's I output (e.g., ArcGIS Pro / GeoDa) where z-score is computed from the reported Moran's Index, Expected Index, and Variance (not an unrelated permutation z-score).",
  });
}

export function scanEarthSpatialMoransI(
  text: string,
  preNorm?: string,
  preLines?: string[],
  preBlocks?: TabBlock[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || text.length < 25) return findings;
  const norm = preNorm ?? normalizeText(text);
  if (!MORAN_DOC_CUE_RE.test(norm)) return findings;
  const seen = new Set<string>();
  const lines = preLines ?? norm.split("\n");

  const moranLabelRe = /\bmoran['’]?s?\s*(?:index|i)?\b/;
  const expectedLabelRe = /\bexpected\s*(?:index|i)?\b/;
  const varianceLabelRe = /\bvar(?:iance)?\b/;
  const zLabelRe = /\bz[- ]?score\b/;

  for (let i = 0; i < lines.length; i++) {
    const iNums = extractMoranRowNums(lines[i] ?? "", moranLabelRe);
    if (iNums.length === 0) continue;
    const windowEnd = Math.min(lines.length, i + 12);
    const ctxText = lines.slice(Math.max(0, i - 4), windowEnd).join(" ");
    if (/\b(?:permutation|monte\s+carlo|pseudo[- ]?p)\b/i.test(ctxText)) continue;

    let eNums: NumVal[] = [];
    let vNums: NumVal[] = [];
    let zNums: NumVal[] = [];
    for (let j = i + 1; j < windowEnd; j++) {
      const ln = lines[j] ?? "";
      if (eNums.length === 0) eNums = extractMoranRowNums(ln, expectedLabelRe);
      if (vNums.length === 0) vNums = extractMoranRowNums(ln, varianceLabelRe);
      if (zNums.length === 0) zNums = extractMoranRowNums(ln, zLabelRe);
    }
    if (
      eNums.length === iNums.length &&
      vNums.length === iNums.length &&
      zNums.length === iNums.length
    ) {
      const panelHdr = (lines[Math.max(0, i - 1)] ?? "").trim();
      const panelCells = panelHdr.split(/\t+/).map((s) => s.trim()).filter(Boolean);
      for (let k = 0; k < iNums.length; k++) {
        const iv = iNums[k];
        const ev = eNums[k];
        const vv = vNums[k];
        const zv = zNums[k];
        if (!iv || !ev || !vv || !zv) continue;
        const pCell = panelCells[k];
        const panelLabel =
          panelCells.length === iNums.length && pCell
            ? pCell
            : `panel ${k + 1}`;
        const excerpt = `${panelLabel}: I=${iv.raw}, E(I)=${ev.raw}, Var=${vv.raw}, z=${zv.raw}`;
        checkMoranZTuple(
          iv,
          ev,
          vv,
          zv,
          panelLabel,
          excerpt,
          `moran-kv:${i}:${k}`,
          seen,
          findings,
        );
      }
    }
  }

  const blocks = preBlocks ?? (norm.includes("\t") ? extractTabBlocks(lines) : []);
  for (const blk of blocks) {
    if (/\b(?:permutation|monte\s+carlo|pseudo[- ]?p)\b/i.test(blk.context)) continue;
    const hdr = findHeaderRowRange(blk.rows, (c) => /\bmoran['’]?s?\s*(?:index|i)\b/i.test(cleanHdr(c)));
    if (!hdr) continue;
    const rawHdrRow = blk.rows[hdr.headerEnd]?.cells ?? [];
    let iCol = -1;
    let eCol = -1;
    let vCol = -1;
    let zCol = -1;
    for (let c = 0; c < Math.max(hdr.headers.length, rawHdrRow.length); c++) {
      const cell = cleanHdr(rawHdrRow[c] || hdr.headers[c] || "");
      if (iCol === -1 && /^moran['’]?s?\s*(?:index|i)$/i.test(cell)) iCol = c;
      else if (eCol === -1 && /^(?:expected\s*(?:index|i)|e\s*\(\s*i\s*\))$/i.test(cell)) eCol = c;
      else if (vCol === -1 && /^(?:var(?:iance)?|var\s*\(\s*i\s*\))$/i.test(cell)) vCol = c;
      else if (zCol === -1 && /^(?:z[- ]?score|z[- ]?value|z)$/i.test(cell)) zCol = c;
    }
    if (iCol < 0 || eCol < 0 || vCol < 0 || zCol < 0) continue;
    for (let r = hdr.headerEnd + 1; r < blk.rows.length; r++) {
      const row = blk.rows[r];
      if (!row) continue;
      if (rowHasSummaryLabel(row.cells, NON_DATA_SUMMARY_ROW_RE)) continue;
      const iv = parseLeadingNum(row.cells[iCol] ?? "");
      const ev = parseLeadingNum(row.cells[eCol] ?? "");
      const vv = parseLeadingNum(row.cells[vCol] ?? "");
      const zv = parseLeadingNum(row.cells[zCol] ?? "");
      if (!iv || !ev || !vv || !zv) continue;
      const rowLabel = rowLabelText(row.cells) || `row ${r + 1}`;
      checkMoranZTuple(iv, ev, vv, zv, rowLabel, row.raw, `moran-tab:${blk.startLine}:${r}`, seen, findings);
    }
  }

  return findings;
}

export function scanFieldEarthEnv(text: string): AdvancedFinding[] {
  if (!text || text.length < 25) return [];
  const norm = normalizeText(text);
  const hasTab = norm.includes("\t");
  const lines = hasTab || MORAN_DOC_CUE_RE.test(norm) ? norm.split("\n") : [];
  const blocks = hasTab ? extractTabBlocks(lines) : [];
  return [
    ...scanEarthHydroNseRsr(text, norm, lines, blocks),
    ...scanEarthHydroKge(text, norm, lines, blocks),
    ...scanEarthGeochemIgeoPli(text, norm, lines, blocks),
    ...scanEarthEcoriskHakanson(text, norm, lines, blocks),
    ...scanEarthHealthRiskClosure(text, norm, lines, blocks),
    ...scanEarthSoilLulcBalance(text, norm, lines, blocks),
    ...scanEarthSpatialMoransI(text, norm, lines, blocks),
  ];
}
