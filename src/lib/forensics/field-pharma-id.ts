import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
  op: "" | "<" | "<=" | ">" | ">=";
}

interface IntervalVal {
  lo: NumVal;
  hi: NumVal;
}

interface ParsedTable {
  headerIdx: number;
  dataStartIdx: number;
  headers: string[];
  context: string;
  rows: Array<{ lineIdx: number; line: string; cells: string[] }>;
}

const LN2 = Math.LN2;

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f\u2007]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-")
    .replace(/[\u2010\u2011]/g, "-");
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function cleanHdr(raw: string): string {
  return raw
    .replace(/\u2013|\u2014|\u2212/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeThousands(raw: string): string {
  return raw.replace(/(?<=\d),\s*(?=\d{3}(?:\b|\.|$))/g, "");
}

function parseNum(raw: string, allowCensored = false): NumVal | null {
  let trimmed = normalizeThousands(
    raw
      .trim()
      .replace(/[−–—]/g, "-")
      .replace(/^-\s+(?=\d|\.\d)/, "-")
      .replace(/\u00b7/g, "."),
  );
  if (!trimmed) return null;
  let op: NumVal["op"] = "";
  const opM = trimmed.match(/^(<=|>=|≤|≥|<|>)\s*/);
  if (opM?.[1]) {
    if (!allowCensored) return null;
    if (opM[1] === "≤" || opM[1] === "<=") op = "<=";
    else if (opM[1] === "≥" || opM[1] === ">=") op = ">=";
    else if (opM[1] === "<") op = "<";
    else op = ">";
    trimmed = trimmed.slice(opM[0].length).trim();
  }
  const m = trimmed.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡a-d]+)?$/);
  if (!m?.[1]) return null;
  const numStr = m[1].replace(/^\+/, "");
  const val = Number(numStr);
  if (!Number.isFinite(val)) return null;
  const dot = numStr.indexOf(".");
  const decimals = dot === -1 ? 0 : numStr.length - dot - 1;
  return {
    val,
    raw: numStr,
    decimals,
    halfUlp: 0.5 * Math.pow(10, -decimals),
    isPercent: Boolean(m[2]),
    op,
  };
}

function parseLeadingNum(raw: string, allowCensored = false): NumVal | null {
  const direct = parseNum(raw, allowCensored);
  if (direct) return direct;
  let trimmed = normalizeThousands(
    raw
      .trim()
      .replace(/[−–—]/g, "-")
      .replace(/^-\s+(?=\d|\.\d)/, "-")
      .replace(/\u00b7/g, "."),
  );
  if (!trimmed) return null;
  let opPrefix = "";
  const opM = trimmed.match(/^(<=|>=|≤|≥|<|>)\s*/);
  if (opM?.[1]) {
    if (!allowCensored) return null;
    opPrefix = opM[1];
    trimmed = trimmed.slice(opM[0].length).trim();
  }
  const m = trimmed.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡a-d]+)?\s*(?:±|\+\/-|[[(,;])/,
  );
  if (!m?.[1]) return null;
  return parseNum(`${opPrefix}${m[1]}${m[2] ?? ""}`, allowCensored);
}

function parseInterval(raw: string, allowCensored = false): IntervalVal | null {
  const cleaned = normalizeThousands(
    raw
      .trim()
      .replace(/^[[(]\s*/, "")
      .replace(/\s*[\])]$/, "")
      .replace(/\u00b7/g, "."),
  );
  const m = cleaned.match(
    /^((?:<=|>=|≤|≥|<|>)?\s*[+-]?[−–—-]?\s*(?:\d+(?:\.\d+)?|\.\d+))(?:\s*%)?\s*(?:to|,|;|\s+[–—-]\s+|\s*[–—]\s*|(?<=\d)\s*-\s*(?=(?:<=|>=|≤|≥|<|>)?\s*[+-]?[−–—-]?\s*(?:\d|\.\d)))\s*((?:<=|>=|≤|≥|<|>)?\s*[+-]?[−–—-]?\s*(?:\d+(?:\.\d+)?|\.\d+))(?:\s*%)?$/i,
  );
  if (!m?.[1] || !m[2]) return null;
  const lo = parseNum(m[1], allowCensored);
  const hi = parseNum(m[2], allowCensored);
  if (!lo || !hi) return null;
  return { lo, hi };
}

function parseEstAndCi(raw: string): { est: NumVal; lo: NumVal; hi: NumVal } | null {
  const trimmed = raw.trim();
  const m = trimmed.match(
    /^([+-]?[−–—-]?\s*(?:\d+(?:\.\d+)?|\.\d+)(?:\s*%)?)(?:\s*[*†‡a-d]+)?\s*[[(]\s*([^)\]]+)\s*[\])]$/,
  );
  if (!m?.[1] || !m[2]) return null;
  const est = parseNum(m[1]);
  if (!est) return null;
  const inner = m[2].replace(/^(?:9[059]%\s*(?:ci|cri|ui|confidence\s+interval)\s*[:=]?\s*)/i, "");
  const iv = parseInterval(inner);
  if (!iv) return null;
  return { est, lo: iv.lo, hi: iv.hi };
}

function extractTabTables(lines: string[]): ParsedTable[] {
  const tables: ParsedTable[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) {
      i++;
      continue;
    }
    const rawHdr1 = stripTrailingEmpty(line.replace(/\r$/, "").split("\t").map((c) => c.trim()));
    if (rawHdr1.filter(Boolean).length < 2) {
      i++;
      continue;
    }
    let headers = rawHdr1;
    let dataStart = i + 1;
    const nextLine = lines[i + 1] ?? "";
    if (nextLine.includes("\t")) {
      const rawHdr2 = stripTrailingEmpty(nextLine.replace(/\r$/, "").split("\t").map((c) => c.trim()));
      const nonEmpty2 = rawHdr2.filter(Boolean);
      const numeric2 = nonEmpty2.filter((c) => parseLeadingNum(c, true) !== null).length;
      const hasSubCue =
        nonEmpty2.length >= 2 &&
        numeric2 === 0 &&
        /\b(?:auc|cmax|tmax|cl|vd|vz|half|t1\/2|lambda|gmr|ci|90%|95%|ic50|cc50|ec50|si|mic|fic|fici|ve|rr|hr|or|irr|cfr|ifr|r0|rt|deaths|cases|range|mean|median|geo|lower|upper|test|ref|susceptible|resistant|pooled|sd|se|n|studies)\b/i.test(
          nonEmpty2.join(" "),
        );
      if (hasSubCue) {
        const isBanner = rawHdr1.filter(Boolean).length <= 2 && nonEmpty2.length >= 3;
        if (isBanner) {
          headers = rawHdr2;
        } else {
          const maxLen = Math.max(rawHdr1.length, rawHdr2.length);
          const merged: string[] = [];
          let lastTop = "";
          for (let c = 0; c < maxLen; c++) {
            const top = rawHdr1[c] ?? "";
            const sub = rawHdr2[c] ?? "";
            if (top) lastTop = top;
            if (top && sub) merged.push(`${top} ${sub}`);
            else if (sub) merged.push(lastTop && c > 0 ? `${lastTop} ${sub}` : sub);
            else merged.push(top);
          }
          headers = merged;
        }
        dataStart = i + 2;
      }
    }

    const rows: Array<{ lineIdx: number; line: string; cells: string[] }> = [];
    let r = dataStart;
    while (r < Math.min(lines.length, dataStart + 180)) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.replace(/\r$/, "").split("\t").map((c) => c.trim()));
      rows.push({ lineIdx: r, line: rl, cells });
      r++;
    }

    if (rows.length > 0) {
      const ctxLines: string[] = [];
      for (let k = i; k >= Math.max(0, i - 5); k--) {
        const cl = (lines[k] ?? "").trim();
        if (k < i && (!cl || (k < i - 1 && (lines[k] ?? "").includes("\t")))) break;
        ctxLines.unshift(cl);
      }
      tables.push({
        headerIdx: i,
        dataStartIdx: dataStart,
        headers,
        context: ctxLines.join(" "),
        rows,
      });
    }
    i = Math.max(i + 1, r);
  }
  return tables;
}

function lineWindowAt(text: string, idx: number, len: number, beforeMax: number, afterMax: number): string {
  const prevNl = text.lastIndexOf("\n", Math.max(0, idx - 1));
  const nextNl = text.indexOf("\n", idx + len);
  const start = Math.max(prevNl === -1 ? 0 : prevNl + 1, idx - beforeMax);
  const end = Math.min(nextNl === -1 ? text.length : nextNl, idx + len + afterMax);
  return text.slice(start, end);
}

export function computeHalfLifeFromLambdaZ(lambdaZ: number): number {
  if (!Number.isFinite(lambdaZ) || lambdaZ <= 0) return Number.NaN;
  return LN2 / lambdaZ;
}

export function computeLambdaZFromHalfLife(tHalf: number): number {
  if (!Number.isFinite(tHalf) || tHalf <= 0) return Number.NaN;
  return LN2 / tHalf;
}

export function computeAucExtrapPct(aucInf: number, aucLast: number): number {
  if (!Number.isFinite(aucInf) || !Number.isFinite(aucLast) || aucInf <= 0 || aucLast < 0) {
    return Number.NaN;
  }
  return (100 * (aucInf - aucLast)) / aucInf;
}

export function computeVdFromClAndHalfLife(cl: number, tHalf: number): number {
  if (!Number.isFinite(cl) || !Number.isFinite(tHalf) || cl < 0 || tHalf <= 0) {
    return Number.NaN;
  }
  return (cl * tHalf) / LN2;
}

export function computeClFromDoseAndAuc(dose: number, aucInf: number): number {
  if (!Number.isFinite(dose) || !Number.isFinite(aucInf) || dose <= 0 || aucInf <= 0) {
    return Number.NaN;
  }
  return dose / aucInf;
}

export function computeBioequivGmrMidpoint(lo: number, hi: number): number {
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo <= 0 || hi <= 0) {
    return Number.NaN;
  }
  return Math.sqrt(lo * hi);
}

export function computeSelectivityIndex(cc50: number, ic50: number): number {
  if (!Number.isFinite(cc50) || !Number.isFinite(ic50) || cc50 < 0 || ic50 <= 0) {
    return Number.NaN;
  }
  return cc50 / ic50;
}

export function computeFici(ficA: number, ficB: number): number {
  if (!Number.isFinite(ficA) || !Number.isFinite(ficB) || ficA < 0 || ficB < 0) {
    return Number.NaN;
  }
  return ficA + ficB;
}

export function computeVeFromRatio(ratio: number): number {
  if (!Number.isFinite(ratio) || ratio < 0) return Number.NaN;
  return 100 * (1 - ratio);
}

export function computeVeCiFromRatioCi(ratioLo: number, ratioHi: number): { lo: number; hi: number } {
  if (!Number.isFinite(ratioLo) || !Number.isFinite(ratioHi) || ratioLo < 0 || ratioHi < 0) {
    return { lo: Number.NaN, hi: Number.NaN };
  }
  return {
    lo: 100 * (1 - ratioHi),
    hi: 100 * (1 - ratioLo),
  };
}

export function computeHerdImmunityThreshold(r0: number): number {
  if (!Number.isFinite(r0) || r0 <= 1) return Number.NaN;
  return 100 * (1 - 1 / r0);
}

export function computeDoublingTime(r: number): number {
  if (!Number.isFinite(r) || r <= 0) return Number.NaN;
  return LN2 / r;
}

export function computeRatePct(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || numerator < 0 || denominator <= 0) {
    return Number.NaN;
  }
  return (100 * numerator) / denominator;
}

type ConcUnit = { family: "molar" | "mass"; factor: number };

function extractConcUnit(text: string): ConcUnit | null {
  const s = text.replace(/µ|μ/g, "u");
  if (/\b(?:pM|pmol\s*\/\s*L|pmol\s*[·.]\s*L\s*-?1)\b/i.test(s)) return { family: "molar", factor: 1e-12 };
  if (/\b(?:nM|nmol\s*\/\s*L|nmol\s*[·.]\s*L\s*-?1)\b/i.test(s)) return { family: "molar", factor: 1e-9 };
  if (/\b(?:uM|umol\s*\/\s*L|umol\s*[·.]\s*L\s*-?1)\b/i.test(s)) return { family: "molar", factor: 1e-6 };
  if (/\b(?:mM|mmol\s*\/\s*L|mmol\s*[·.]\s*L\s*-?1)\b/i.test(s)) return { family: "molar", factor: 1e-3 };
  if (/\b(?:pg\s*\/\s*mL|pg\s*[·.]\s*mL\s*-?1|ng\s*\/\s*L)\b/i.test(s)) return { family: "mass", factor: 1e-12 };
  if (/\b(?:ng\s*\/\s*mL|ng\s*[·.]\s*mL\s*-?1|ug\s*\/\s*L|ug\s*[·.]\s*L\s*-?1)\b/i.test(s)) {
    return { family: "mass", factor: 1e-9 };
  }
  if (/\b(?:ug\s*\/\s*mL|ug\s*[·.]\s*mL\s*-?1|mg\s*\/\s*L|mg\s*[·.]\s*L\s*-?1)\b/i.test(s)) {
    return { family: "mass", factor: 1e-6 };
  }
  if (/\b(?:mg\s*\/\s*mL|mg\s*[·.]\s*mL\s*-?1|g\s*\/\s*L|g\s*[·.]\s*L\s*-?1)\b/i.test(s)) {
    return { family: "mass", factor: 1e-3 };
  }
  return null;
}

function extractPower10Scale(text: string): number {
  const s = text
    .replace(/[−–—]/g, "-")
    .replace(/⁻/g, "-")
    .replace(/¹/g, "1")
    .replace(/²/g, "2")
    .replace(/³/g, "3")
    .replace(/⁴/g, "4")
    .replace(/⁵/g, "5")
    .replace(/⁶/g, "6");
  const m = s.match(/(?:×|x|\*|\b)10\s*\^?\s*(-?[1-6])\b/i);
  if (m?.[1]) {
    const exp = Number(m[1]);
    if (Number.isInteger(exp)) return Math.pow(10, exp);
  }
  return 1;
}

function extractTimeUnitHours(text: string): number | null {
  const s = text.toLowerCase();
  if (/\b(?:day|days|d\b|d-1|day-1|\/d\b|\/day)\b/.test(s)) return 24;
  if (/\b(?:week|weeks|wk|wks)\b/.test(s)) return 168;
  if (/\b(?:min|mins|minute|minutes|min-1|\/min)\b/.test(s)) return 1 / 60;
  if (/\b(?:sec|second|seconds|s-1|\/s\b)\b/.test(s)) return 1 / 3600;
  if (/\b(?:h\b|hr|hrs|hour|hours|h-1|hr-1|\/h\b|\/hr)\b/.test(s)) return 1;
  return null;
}

function extractAucUnitFactor(text: string): string | null {
  const s = text.replace(/µ|μ/g, "u").toLowerCase();
  if (/(?:pg).*(?:min)/.test(s)) return "pg*min";
  if (/(?:pg).*(?:h|hr)/.test(s)) return "pg*h";
  if (/(?:ng).*(?:min)/.test(s)) return "ng*min";
  if (/(?:ng).*(?:day|d\b)/.test(s)) return "ng*d";
  if (/(?:ng).*(?:h|hr)/.test(s)) return "ng*h";
  if (/(?:ug).*(?:min)/.test(s)) return "ug*min";
  if (/(?:ug).*(?:day|d\b)/.test(s)) return "ug*d";
  if (/(?:ug).*(?:h|hr)/.test(s)) return "ug*h";
  if (/(?:mg).*(?:min)/.test(s)) return "mg*min";
  if (/(?:mg).*(?:day|d\b)/.test(s)) return "mg*d";
  if (/(?:mg).*(?:h|hr)/.test(s)) return "mg*h";
  if (/(?:nmol|nm).*(?:h|hr)/.test(s)) return "nmol*h";
  if (/(?:umol|um).*(?:h|hr)/.test(s)) return "umol*h";
  return null;
}

type PkParamKind = "auc_last" | "auc_inf" | "auc_extrap" | "t_half" | "lambda_z" | "cl" | "vz";

const NON_ESTIMATE_STAT_RE =
  /^(?:sd|s\.d\.|standard\s+deviation|se|s\.e\.|sem|cv|cv\s*%?|geo(?:metric)?\s*cv|rsd|rsd\s*%?|iiv|iiv\s*%?|isv|isv\s*%?|iqr|min(?:imum)?|max(?:imum)?|range|n|n\s*\*|number|count|p|p[\s-]*value|ratio|gmr|glsmr|90%\s*ci|95%\s*ci|ci|lower|upper|power|critical\s+bound|rsabe|swr|s_wr|cv_wr|difference|diff|bias|r2|r²|f[\s-]*value|t[\s-]*value|harmonic\s+mean)$/i;

function isStatSummaryLabel(raw: string): boolean {
  const s = cleanHdr(raw).replace(/\(\s*%\s*\)/g, "").trim();
  if (!s) return false;
  if (NON_ESTIMATE_STAT_RE.test(s)) return true;
  if (/^p\s+[a-d]$/i.test(s)) return true;
  if (
    /\b(?:sd|s\.d\.|se|s\.e\.|sem|standard\s+deviation|harmonic\s+mean|number|iiv|isv|cv|rsd|variability|statistic|estimated\s+values|p[\s-]*value|critical\s+bound|criteria\s+bound|rsabe|average\s+bioequivalence|point\s+estimate|ratio|gmr|glsmr|power|90%\s*cis?|95%\s*cis?|std\.?\s*dev|standard\s+dev|min(?:imum)?|max(?:imum)?|prediction\s+error|%\s*pe|\bpe\b|bias|residual|slope|versus|vs\.?|sensitivity|correlation)\b/i.test(
      s,
    )
  ) {
    return true;
  }
  if (/\b(?:day\s*\d+\s+n|fed\s+.*n|fasted\s+.*n)\b/i.test(s)) return true;
  if (/(?:,\s*n|\bn\s*\*?)$/i.test(s) && /\b(?:fed|fasted|test|ref|reference|group|arm|cohort|period|day|auc|t\s*1\/2|lambda|λ)\b/i.test(s)) {
    return true;
  }
  return false;
}

function classifyPkParamLabel(raw: string): PkParamKind | null {
  const s = cleanHdr(raw).toLowerCase();
  if (!s) return null;
  if (/(?:,\s*n|\bn\s*\*?)$/.test(s)) return null;
  if (/\b(?:%|pct|percent)\s*auc\s*_?\s*extrap|\bauc\s*(?:0\s*-\s*(?:∞|inf))?\s*[_,\s-]*(?:%?\s*extrap|extrap\s*%?)\b/i.test(s)) {
    return "auc_extrap";
  }
  if (
    /\b(?:mr|gmr|glsmr|metabolic\s+ratio|ratio|cv|rsd|iiv|isv|sd|se|log|ln|norm|dose[\s-]*norm|partial|number\s+of\s+points|n\s+points|points\s+used|span|start|end|lower|upper|r2|r²|rsq|adj|0-2|0-4|0-6|0-8|0-12|0-24|0-48|0-72|0-d\d+|tau|τ|ss|steady|metabolite|parent|free|unbound|extrap)\b/.test(
      s,
    )
  ) {
    return null;
  }
  if (/\bauc\b[^/]*\/[^/]*\bauc\b/i.test(s)) return null;
  if (/%/.test(s)) return null;
  if (
    /\bauc\s*_?\s*\(?\s*(?:0\s*-\s*(?:∞|inf(?:inity)?)|inf(?:inity)?)\s*\)?(?:\b|$)/i.test(s) &&
    !/extrap|ratio|norm|\/d\b|\/dose|obs\s*\/\s*pred/i.test(s)
  ) {
    return "auc_inf";
  }
  if (
    /\bauc\s*_?\s*\(?\s*(?:0\s*-\s*(?:t|last)|last)\s*\)?(?:\b|$)/i.test(s) &&
    !/extrap|ratio|norm|\/d\b|\/dose|inf|∞|tau|τ/i.test(s)
  ) {
    return "auc_last";
  }
  if (
    /^(?:t\s*_?\s*1\s*\/\s*2(?:\s*(?:z|β|beta|el|λz|term))?|t\s*½|terminal\s+half[\s-]*life|elimination\s+half[\s-]*life|half[\s-]*life)\b/i.test(
      s,
    ) &&
    !/abs|ka|α|alpha|dist|ratio|effective/i.test(s)
  ) {
    return "t_half";
  }
  if (
    /^(?:λ\s*_?\s*z|lambda\s*_?\s*z|k\s*_?\s*(?:e|el|elim)|kel|elimination\s+rate\s+constant)\b/i.test(
      s,
    ) &&
    !/abs|ka|ratio|points|span|r2|r²/i.test(s)
  ) {
    return "lambda_z";
  }
  if (
    /^(?:cl(?:\s*\/\s*f)?|cl\s*_?\s*(?:t|tot|obs)|apparent\s+clearance|total\s+clearance|oral\s+clearance)\b/i.test(
      s,
    ) &&
    !/renal|clr|cl_?r|cl_?nr|cl_?int|crcl|creatinine|ratio/i.test(s)
  ) {
    return "cl";
  }
  if (
    /^(?:v\s*_?\s*(?:z|d|β|beta|area)(?:\s*\/\s*f)?|apparent\s+volume\s+of\s+distribution)\b/i.test(s) &&
    !/v\s*_?\s*(?:ss|c|1|2|p|central|steady)|ratio/i.test(s)
  ) {
    return "vz";
  }
  return null;
}

function hasFootnoteOrSampleCountNote(cell: string): boolean {
  if (/\bn\s*=\s*\d+/i.test(cell)) return true;
  if (/(?:\d|\))\s+[a-d](?:\s*,|\s*$|\s*\()/i.test(cell)) return true;
  if (/\*\s*$|†|‡/.test(cell)) return true;
  return false;
}

export function scanPharmaNcaPk(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/pharmacokinet|non[\s-]*compartmental|\bnca\b|bioequivalen|auc\s*_?\s*(?:0|inf|last)|half[\s-]*life|t\s*1\/2|geometric\s+mean\s+ratio/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  const checkPkPairSet = (
    tblId: number,
    colTag: string,
    vals: Partial<Record<PkParamKind, { num: NumVal; rawCell: string; unitText: string; line: string }>>,
    tblCtx: string,
    aucNReduced: boolean,
  ) => {
    const isSteadyState = /\b(?:steady[\s-]*state|multiple[\s-]*dose|day\s*(?:7|14|21|28)|tau|τ)\b/i.test(
      `${tblCtx} ${colTag}`,
    );
    const isGeomOrSingle =
      /\b(?:geometric\s+mean|gmean|geo\.?\s*mean|\bgm\b|median|typical\s+value|individual|subject\s*\d+|naive\s+pooled)\b/i.test(
        colTag,
      ) && !/\b(?:arithmetic|mean\s*±|s\.d\.|\bsd\b)\b/i.test(colTag);

    const aucInf = vals.auc_inf;
    const aucLast = vals.auc_last;
    const aucExtrap = vals.auc_extrap;

    const isRatioLikeAuc =
      /\b(?:gmr|glsmr|bioequivalen|ratio|90%\s*ci|fold[\s-]*change|drug[\s-]*drug\s+interaction)\b/i.test(
        `${tblCtx} ${colTag}`,
      ) &&
      ((aucInf && parseEstAndCi(aucInf.rawCell) !== null && aucInf.num.val < 20) ||
        (aucLast && parseEstAndCi(aucLast.rawCell) !== null && aucLast.num.val < 20));

    if (
      aucInf &&
      aucLast &&
      !isSteadyState &&
      !isRatioLikeAuc &&
      !aucNReduced &&
      !hasFootnoteOrSampleCountNote(aucInf.rawCell) &&
      !hasFootnoteOrSampleCountNote(aucLast.rawCell)
    ) {
      const uInf = extractAucUnitFactor(aucInf.unitText);
      const uLast = extractAucUnitFactor(aucLast.unitText);
      const unitsMatch = !uInf || !uLast || uInf === uLast;
      const ratioScale = aucInf.num.val > 0 ? aucLast.num.val / aucInf.num.val : 0;
      const likelyUnitShift = Math.abs(ratioScale - 1000) < 120 || Math.abs(ratioScale - 60) < 6;
      if (unitsMatch && !likelyUnitShift && aucInf.num.val > 0 && aucLast.num.val > 0) {
        const slack = aucInf.num.halfUlp + aucLast.num.halfUlp + Math.max(0.02, 0.02 * aucLast.num.val);
        if (aucInf.num.val + slack < aucLast.num.val) {
          const relDiff = (aucLast.num.val - aucInf.num.val) / aucLast.num.val;
          if (relDiff > 0.04) {
            const key = `pk-auc-order:${tblId}:${colTag}:${aucInf.num.raw}:${aucLast.num.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pharma-pk-${findings.length + 1}`,
                detector: "pharma_nca_pk",
                label: `Impossible NCA exposure: AUC0-∞ < AUC0-t (${colTag})`,
                severity: relDiff > 0.08 ? "CRITICAL" : "HIGH",
                excerpt: `${aucLast.line.replace(/\s+/g, " ").trim().slice(0, 90)} | ${aucInf.line.replace(/\s+/g, " ").trim().slice(0, 90)}`,
                reported: `AUC0-t = ${aucLast.num.raw}, AUC0-∞ = ${aucInf.num.raw}`,
                computed: `AUC0-∞ = AUC0-t + C_last/λz ≥ AUC0-t (${aucLast.num.raw}) always`,
                explanation: `In non-compartmental pharmacokinetics, AUC0-∞ adds the non-negative extrapolated tail C_last/λz to AUC0-t, so AUC0-∞ (${aucInf.num.raw}) cannot be smaller than AUC0-t (${aucLast.num.raw}).`,
                assumption: "Applies to single-dose NCA parameters reported in identical units for the same subject set.",
              });
            }
          }
        }
      }
    }

    if (aucExtrap) {
      const ev = aucExtrap.num.val;
      if (ev < -0.5 || ev > 100.5) {
        const key = `pk-extrap-bnd:${tblId}:${colTag}:${aucExtrap.num.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `pharma-pk-${findings.length + 1}`,
            detector: "pharma_nca_pk",
            label: `Impossible %AUC_extrap outside [0%, 100%] (${colTag})`,
            severity: "CRITICAL",
            excerpt: aucExtrap.line.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `%AUC_extrap = ${aucExtrap.num.raw}%`,
            computed: "0% ≤ %AUC_extrap < 100% always",
            explanation: `The extrapolated fraction of total AUC (%AUC_extrap = 100·(AUC0-∞ − AUC0-t)/AUC0-∞) is strictly bounded in [0%, 100%]; reported ${aucExtrap.num.raw}% is impossible.`,
            assumption: "Applies to NCA percentage extrapolated AUC.",
          });
        }
      } else if (
        aucInf &&
        aucLast &&
        isGeomOrSingle &&
        !isSteadyState &&
        !isRatioLikeAuc &&
        !aucNReduced &&
        aucInf.num.val > aucLast.num.val &&
        !hasFootnoteOrSampleCountNote(aucInf.rawCell) &&
        !hasFootnoteOrSampleCountNote(aucLast.rawCell)
      ) {
        const uInf = extractAucUnitFactor(aucInf.unitText);
        const uLast = extractAucUnitFactor(aucLast.unitText);
        if (!uInf || !uLast || uInf === uLast) {
          const expPct = computeAucExtrapPct(aucInf.num.val, aucLast.num.val);
          const tol = isGeomOrSingle ? Math.max(3.0, 0.15 * expPct) : Math.max(7.5, 0.3 * expPct);
          if (Math.abs(ev - expPct) > tol) {
            const key = `pk-extrap-val:${tblId}:${colTag}:${ev}:${expPct.toFixed(1)}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pharma-pk-${findings.length + 1}`,
                detector: "pharma_nca_pk",
                label: `%AUC_extrap contradicts 100·(AUC0-∞ − AUC0-t)/AUC0-∞ (${colTag})`,
                severity: Math.abs(ev - expPct) > 15 ? "CRITICAL" : "HIGH",
                excerpt: aucExtrap.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `AUC0-t = ${aucLast.num.raw}, AUC0-∞ = ${aucInf.num.raw}, %AUC_extrap = ${aucExtrap.num.raw}%`,
                computed: `%AUC_extrap = ${expPct.toFixed(2)}%`,
                explanation: `From AUC0-t = ${aucLast.num.raw} and AUC0-∞ = ${aucInf.num.raw}, the implied extrapolated fraction is ${expPct.toFixed(2)}%, contradicting printed ${aucExtrap.num.raw}%.`,
                assumption: "Applies when AUC0-t, AUC0-∞, and %AUC_extrap summarize the same group in matching units.",
              });
            }
          }
        }
      }
    }

    const th = vals.t_half;
    const lz = vals.lambda_z;
    if (
      th &&
      lz &&
      th.num.val > 0 &&
      lz.num.val > 0 &&
      !(th.num.val === lz.num.val && Number.isInteger(th.num.val) && th.num.val >= 2)
    ) {
      const thUnit = extractTimeUnitHours(th.unitText);
      const lzUnit = extractTimeUnitHours(lz.unitText);
      const thScale = extractPower10Scale(th.unitText);
      const lzScale = extractPower10Scale(lz.unitText);
      const thH = thUnit ?? 1;
      const lzH = lzUnit ?? thH;
      const thHrs = th.num.val * thScale * thH;
      const thHrsLo = Math.max(1e-9, (th.num.val - th.num.halfUlp) * thScale * thH);
      const thHrsHi = (th.num.val + th.num.halfUlp) * thScale * thH;
      const lzPerHr = (lz.num.val * lzScale) / lzH;
      const lzPerHrLo = Math.max(1e-9, ((lz.num.val - lz.num.halfUlp) * lzScale) / lzH);
      const lzPerHrHi = ((lz.num.val + lz.num.halfUlp) * lzScale) / lzH;
      const expThHrs = computeHalfLifeFromLambdaZ(lzPerHr);
      const expThLo = computeHalfLifeFromLambdaZ(lzPerHrHi);
      const expThHi = computeHalfLifeFromLambdaZ(lzPerHrLo);
      const insideRounding = thHrsHi >= expThLo * 0.9 && thHrsLo <= expThHi * 1.1;
      const ratio = thHrs / expThHrs;
      const sdInCellM = th.rawCell.match(/(±|\()\s*(\d+(?:\.\d+)?)\s*(%?)[\s)]/);
      const sdVal = sdInCellM?.[2] ? Number(sdInCellM[2]) : 0;
      const parenIsCv = sdInCellM?.[1] === "(" && /\b(?:cv|gcv|rsd)\b/i.test(`${tblCtx} ${colTag}`);
      const highCvCell =
        (sdInCellM?.[3] === "%" || parenIsCv)
          ? sdVal > 80
          : sdVal > 0.75 * th.num.val;
      const unitShift60 = Math.abs(ratio - 60) < 6 || Math.abs(ratio - 1 / 60) < 0.002;
      const unitShift24 = Math.abs(ratio - 24) < 2.5 || Math.abs(ratio - 1 / 24) < 0.005;
      const hasExplicitBothUnits = thUnit !== null && lzUnit !== null;
      if (!insideRounding && (hasExplicitBothUnits || (!unitShift60 && !unitShift24))) {
        const jensenLowerViolation = thHrsHi < expThLo * 0.72;
        const upperViolation = isGeomOrSingle
          ? thHrsLo > expThHi * 1.35
          : !highCvCell && thHrsLo > expThHi * 2.6;
        if (jensenLowerViolation || upperViolation) {
          const key = `pk-thalf-lz:${tblId}:${colTag}:${th.num.raw}:${lz.num.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            const expInThUnit = expThHrs / thH;
            findings.push({
              id: `pharma-pk-${findings.length + 1}`,
              detector: "pharma_nca_pk",
              label: `Half-life t1/2 contradicts ln(2)/λz (${colTag})`,
              severity: ratio < 0.55 || ratio > 3.2 ? "CRITICAL" : "HIGH",
              excerpt: `${th.line.replace(/\s+/g, " ").trim().slice(0, 90)} | ${lz.line.replace(/\s+/g, " ").trim().slice(0, 90)}`,
              reported: `t1/2 = ${th.num.raw}, λz = ${lz.num.raw}`,
              computed: `ln(2)/λz = ${expInThUnit.toFixed(3)} (Jensen bound requires mean t1/2 ≥ ln(2)/mean λz)`,
              explanation: `Because t1/2 = ln(2)/λz is strictly convex in λz > 0, even arithmetic means satisfy E[t1/2] ≥ ln(2)/E[λz] = ${expInThUnit.toFixed(3)}; reported t1/2 = ${th.num.raw} (${ratio.toFixed(2)}× expected) contradicts λz = ${lz.num.raw}.`,
              assumption: "Applies when t1/2 and λz are reported in matching time units for the same NCA profile.",
              proof: buildVerifiedProof("halfLifeRate", [lzPerHr * thH], th.num.raw),
            });
          }
        }
      }
    }

    for (const [kind, entry] of Object.entries(vals) as Array<
      [PkParamKind, { num: NumVal; rawCell: string; unitText: string; line: string } | undefined]
    >) {
      if (!entry || kind === "auc_extrap" || kind === "lambda_z") continue;
      const hasPhysUnit =
        /\b(?:h\b|hr|min|day|ng|µg|μg|ug|mg|pg|mL|L\b|mol|M\b)\b/i.test(entry.unitText) &&
        !/\b(?:pe|prediction\s+error|bias|residual|sensitivity|correlation|slope|versus|vs\.?|regression|score|difference|change|log|ln|criteria|bound|rsabe)\b/i.test(
          `${tblCtx} ${colTag} ${entry.unitText}`,
        );
      if (hasPhysUnit && entry.num.val < -entry.num.halfUlp - 0.001) {
        const key = `pk-neg:${tblId}:${colTag}:${kind}:${entry.num.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `pharma-pk-${findings.length + 1}`,
            detector: "pharma_nca_pk",
            label: `Impossible negative pharmacokinetic parameter ${kind} (${colTag})`,
            severity: "CRITICAL",
            excerpt: entry.line.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `${kind} = ${entry.num.raw}`,
            computed: "Pharmacokinetic exposure, half-life, clearance, and volume must be > 0",
            explanation: `Reported negative pharmacokinetic parameter (${entry.num.raw}) is physically impossible.`,
            assumption: "Applies to untransformed (non-log, non-change-from-baseline) PK parameters.",
          });
        }
      }
    }
  };

  for (let ti = 0; ti < tables.length; ti++) {
    const tbl = tables[ti];
    if (!tbl) continue;
    const amrCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    if (
      /\b(?:pta|probability\s+of\s+target\s+attainment|target\s+attainment|cumulative\s+fraction|ft\s*>\s*mic|auc\s*\/\s*mic|pk\s*\/\s*pd\s+target|cfr\s*\(%?\))\b/i.test(
        amrCtx,
      )
    ) {
      continue;
    }
    const hdrCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    const isDiffTable = /\b(?:change\s+from\s+baseline|difference|delta|Δ|log[\s-]*transform|ln\s*\(|rsabe|critical\s+bound)\b/i.test(
      hdrCtx,
    );

    const colKinds = tbl.headers.map((h) => classifyPkParamLabel(h));
    const hasPkCols = colKinds.some((k) => k !== null);

    if (hasPkCols && !isDiffTable) {
      const aucLastCol = colKinds.indexOf("auc_last");
      const aucInfCol = colKinds.indexOf("auc_inf");
      let lastNReduced = false;
      for (const row of tbl.rows) {
        if (row.cells.length < 2) continue;
        const c0 = row.cells[0] ?? "";
        const c1 = row.cells[1] ?? "";
        const c2 = row.cells[2] ?? "";
        const rowLabel = c0 || c1 || `Row ${row.lineIdx - tbl.headerIdx}`;
        if (
          /^(?:n|n\s*\*|number|subjects)$/i.test(cleanHdr(c0)) ||
          /^(?:n|n\s*\*|number|subjects)$/i.test(cleanHdr(c1)) ||
          /^(?:n|n\s*\*|number|subjects)$/i.test(cleanHdr(c2)) ||
          /\bday\s*\d+\s+n\b/i.test(`${c0} ${c1} ${c2}`)
        ) {
          if (aucLastCol !== -1 && aucInfCol !== -1) {
            const nL = parseLeadingNum(row.cells[aucLastCol] ?? "");
            const nI = parseLeadingNum(row.cells[aucInfCol] ?? "");
            lastNReduced = Boolean(nL && nI && nI.val < nL.val);
          }
          continue;
        }
        if (isStatSummaryLabel(c0) || isStatSummaryLabel(c1) || isStatSummaryLabel(c2)) continue;
        if (/\bauc\s*0\s*[-–—]\s*d\d+/i.test(rowLabel)) continue;
        const vals: Partial<Record<PkParamKind, { num: NumVal; rawCell: string; unitText: string; line: string }>> = {};
        for (let c = 0; c < Math.min(row.cells.length, colKinds.length); c++) {
          const kind = colKinds[c];
          if (!kind) continue;
          const cell = row.cells[c] ?? "";
          const num = parseLeadingNum(cell);
          if (!num) continue;
          if (!vals[kind]) {
            vals[kind] = { num, rawCell: cell, unitText: tbl.headers[c] ?? "", line: row.line };
          }
        }
        checkPkPairSet(ti, rowLabel, vals, hdrCtx, lastNReduced);
      }
    } else if (!isDiffTable) {
      const rowParamMap = new Map<number, PkParamKind>();
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r];
        if (!row) continue;
        if (/^(?:n|n\s*\*|number|sd|cv|min|max)$/i.test(cleanHdr(row.cells[1] ?? ""))) continue;
        const kind = classifyPkParamLabel(row.cells[0] ?? "");
        if (kind) rowParamMap.set(r, kind);
      }
      if (rowParamMap.size >= 2) {
        const maxCols = Math.min(14, Math.max(...tbl.rows.map((r) => r.cells.length)));
        const unitColIdx = tbl.headers.findIndex((h) => /^units?$/i.test(cleanHdr(h)));
        const nColIndices = new Set<number>();
        for (let c = 0; c < tbl.headers.length; c++) {
          if (/(?:^|\s)n$/i.test(cleanHdr(tbl.headers[c] ?? ""))) nColIndices.add(c);
        }
        for (let c = 1; c < maxCols; c++) {
          if (c === unitColIdx || nColIndices.has(c)) continue;
          const colHdr = cleanHdr(tbl.headers[c] ?? "");
          if (!colHdr || isStatSummaryLabel(colHdr)) continue;
          const vals: Partial<Record<PkParamKind, { num: NumVal; rawCell: string; unitText: string; line: string }>> = {};
          let aucNReduced = false;
          let lastNR: number | null = null;
          let infNR: number | null = null;
          const prevNCol = nColIndices.has(c - 1) ? c - 1 : -1;
          for (const [rIdx, kind] of rowParamMap.entries()) {
            const row = tbl.rows[rIdx];
            if (!row) continue;
            const cell = row.cells[c] ?? "";
            const num = parseLeadingNum(cell);
            if (!num) continue;
            if (prevNCol !== -1) {
              const nv = parseLeadingNum(row.cells[prevNCol] ?? "");
              if (nv) {
                if (kind === "auc_last") lastNR = nv.val;
                if (kind === "auc_inf") infNR = nv.val;
              }
            }
            const unitStr = `${row.cells[0] ?? ""} ${unitColIdx !== -1 ? (row.cells[unitColIdx] ?? "") : ""}`;
            if (!vals[kind]) {
              vals[kind] = { num, rawCell: cell, unitText: unitStr, line: row.line };
            }
          }
          if (lastNR !== null && infNR !== null && infNR < lastNR) aucNReduced = true;
          checkPkPairSet(ti, colHdr, vals, hdrCtx, aucNReduced);
        }
      }
    }

    const isBeTable =
      /\b(?:bioequivalen|geometric\s+(?:least\s+squares\s+)?mean\s+ratio|\bgmr\b|\bglsmr\b|90%\s*ci)\b/i.test(
        hdrCtx,
      ) &&
      /\b(?:auc|cmax|c\s*_?\s*max|pharmacokinet|bioequivalen)\b/i.test(
        `${hdrCtx} ${tbl.rows.slice(0, 6).map((r) => r.cells[0] ?? "").join(" ")}`,
      );
    const isNonParamBe = /\b(?:hodges[\s-]*lehmann|non[\s-]*parametric|wilcoxon|fieller|bootstrap)\b/i.test(hdrCtx);

    if (isBeTable) {
      const lo90Col = tbl.headers.findIndex((h) =>
        /\b(?:lower\s*(?:90%\s*)?(?:ci|limit|bound)|90%\s*ci\s*lower)\b/i.test(h),
      );
      const hi90Col = tbl.headers.findIndex((h) =>
        /\b(?:upper\s*(?:90%\s*)?(?:ci|limit|bound)|90%\s*ci\s*upper)\b/i.test(h),
      );
      const gmrCol = tbl.headers.findIndex((h, idx) => {
        if (idx === lo90Col || idx === hi90Col) return false;
        const ch = cleanHdr(h);
        if (/\b(?:lower|upper|log\s*diff|difference|ln\s*\(|power|cv|rsd|p[\s-]*value)\b/i.test(ch)) {
          return false;
        }
        return /\b(?:gmr|glsmr|geometric\s+(?:ls\s+|least\s+squares\s+)?mean\s+ratio|point\s+estimate|ratio\s*\(?\s*t\s*\/\s*r\s*\)?|t\s*\/\s*r(?:\s+ratio|\s*\(%\))?|test\s*\/\s*ref(?:erence)?\s*(?:ratio|\(%\))?)\b/i.test(
          ch,
        );
      });
      const ci90Col =
        gmrCol === -1
          ? -1
          : tbl.headers.findIndex((h, idx) => {
              if (idx < gmrCol || idx > gmrCol + 3 || idx === lo90Col || idx === hi90Col) return false;
              const ch = cleanHdr(h);
              if (/\b(?:log|ln|diff|difference)\b/i.test(ch)) return false;
              return /\b90%\s*(?:ci|confidence\s+interval)\b/i.test(ch);
            });

      const validLoHiPair =
        lo90Col !== -1 && hi90Col !== -1 && lo90Col > gmrCol && hi90Col <= gmrCol + 4;

      if (gmrCol !== -1 && (ci90Col !== -1 || validLoHiPair || gmrCol === ci90Col)) {
        let inTmaxSection = false;
        for (const row of tbl.rows) {
          const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
          if (/\bt\s*_?\s*max\b/i.test(rowLabel)) {
            inTmaxSection = true;
            continue;
          }
          if (/\b(?:auc|c\s*_?\s*max|cl\b|t\s*1\/2)\b/i.test(rowLabel)) {
            inTmaxSection = false;
          }
          if (inTmaxSection || isStatSummaryLabel(rowLabel)) continue;
          const gmrCell = row.cells[gmrCol] ?? "";
          let gmr: NumVal | null = null;
          let lo: NumVal | null = null;
          let hi: NumVal | null = null;

          const inline = parseEstAndCi(gmrCell);
          if (inline) {
            gmr = inline.est;
            lo = inline.lo;
            hi = inline.hi;
          } else {
            gmr = parseLeadingNum(gmrCell);
            if (ci90Col !== -1 && ci90Col !== gmrCol) {
              const iv = parseInterval(row.cells[ci90Col] ?? "");
              if (iv) {
                lo = iv.lo;
                hi = iv.hi;
              }
            } else if (validLoHiPair) {
              lo = parseLeadingNum(row.cells[lo90Col] ?? "");
              hi = parseLeadingNum(row.cells[hi90Col] ?? "");
            }
          }
          if (!gmr || !lo || !hi) continue;
          if (gmr.val <= 0 || lo.val <= 0 || hi.val <= 0) continue;

          const scaleMismatch = (gmr.val < 5 && lo.val > 20) || (gmr.val > 20 && hi.val < 5);
          if (scaleMismatch) continue;

          const expGmr = computeBioequivGmrMidpoint(lo.val, hi.val);
          const otherColMatchesMid = row.cells.some((c, ci) => {
            if (ci === gmrCol || ci === ci90Col || ci === lo90Col || ci === hi90Col) return false;
            const oh = cleanHdr(tbl.headers[ci] ?? "");
            if (/\b(?:power|cv|rsd|sd|se|p[\s-]*value|n|subjects)\b/i.test(oh)) return false;
            const n = parseLeadingNum(c);
            return n !== null && n.val > 0 && Math.abs(n.val - expGmr) <= Math.max(0.01 * expGmr, 0.05);
          });
          if (otherColMatchesMid) continue;

          const isClampedBioavail =
            Math.abs(hi.val - 100) < 0.01 && /\b(?:bioavail|f\s*\(\s*%\s*\)|absolute\s+f)\b/i.test(`${hdrCtx} ${rowLabel}`);
          const isTmaxDiffRow = /\b(?:median\s+diff|t\s*_?\s*max|hodges)\b/i.test(`${hdrCtx} ${rowLabel}`);

          if (lo.val > hi.val + lo.halfUlp + hi.halfUlp + 0.01) {
            const key = `be-inv:${ti}:${rowLabel}:${lo.raw}:${hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pharma-pk-${findings.length + 1}`,
                detector: "pharma_nca_pk",
                label: `Inverted bioequivalence 90% CI bounds (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `GMR = ${gmr.raw}, 90% CI [${lo.raw}, ${hi.raw}]`,
                computed: `Lower bound (${lo.raw}) must be ≤ upper bound (${hi.raw})`,
                explanation: `Printed bioequivalence 90% CI lower bound (${lo.raw}) exceeds upper bound (${hi.raw}).`,
                assumption: "Applies to bioequivalence GMR 90% confidence intervals.",
              });
            }
            continue;
          }

          const boundSlack = gmr.halfUlp + Math.max(lo.halfUlp, hi.halfUlp) + 0.02;
          if (gmr.val < lo.val - boundSlack || gmr.val > hi.val + boundSlack) {
            const key = `be-out:${ti}:${rowLabel}:${gmr.raw}:${lo.raw}:${hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pharma-pk-${findings.length + 1}`,
                detector: "pharma_nca_pk",
                label: `Bioequivalence GMR lies outside its own 90% CI (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `GMR = ${gmr.raw}, 90% CI [${lo.raw}, ${hi.raw}]`,
                computed: `GMR must lie inside [${lo.raw}, ${hi.raw}]`,
                explanation: `Reported geometric mean ratio (${gmr.raw}) lies strictly outside its own 90% CI [${lo.raw}, ${hi.raw}].`,
                assumption: "Applies to bioequivalence GMR and its paired 90% confidence interval.",
              });
            }
            continue;
          }

          if (!isNonParamBe && !isClampedBioavail && !isTmaxDiffRow) {
            const gmrLo = computeBioequivGmrMidpoint(
              Math.max(1e-6, lo.val - lo.halfUlp),
              Math.max(1e-6, hi.val - hi.halfUlp),
            );
            const gmrHi = computeBioequivGmrMidpoint(lo.val + lo.halfUlp, hi.val + hi.halfUlp);
            const relTol = Math.max(0.03 * expGmr, gmr.halfUlp + 0.02);
            if (gmr.val + gmr.halfUlp < gmrLo - relTol || gmr.val - gmr.halfUlp > gmrHi + relTol) {
              const key = `be-sym:${ti}:${rowLabel}:${gmr.raw}:${lo.raw}:${hi.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `pharma-pk-${findings.length + 1}`,
                  detector: "pharma_nca_pk",
                  label: `Bioequivalence GMR contradicts log-symmetric 90% CI √(L·U) (${rowLabel})`,
                  severity: Math.abs(gmr.val - expGmr) / expGmr > 0.08 ? "CRITICAL" : "HIGH",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `GMR = ${gmr.raw}, 90% CI [${lo.raw}, ${hi.raw}]`,
                  computed: `√(L · U) = ${expGmr.toFixed(Math.max(gmr.decimals, 2))}`,
                  explanation: `Standard parametric bioequivalence 90% CIs are symmetric on the log scale, requiring GMR = √(${lo.raw} × ${hi.raw}) = ${expGmr.toFixed(Math.max(gmr.decimals, 2))}, contradicting printed ${gmr.raw}.`,
                  assumption: "Applies to standard log-transformed ANOVA bioequivalence 90% CIs (excludes non-parametric Hodges-Lehmann or Fieller CIs).",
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

export function scanPharmaPdSiFic(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/selectivity\s+index|therapeutic\s+index|\bcc\s*_?\s*50\b|\bic\s*_?\s*50\b|\bec\s*_?\s*50\b|\btc\s*_?\s*50\b|\btd\s*_?\s*50\b|\bfici\b|\bfic\s+index\b|fractional\s+inhibitory/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (let ti = 0; ti < tables.length; ti++) {
    const tbl = tables[ti];
    if (!tbl) continue;
    const amrCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    if (
      /\b(?:pta|probability\s+of\s+target\s+attainment|target\s+attainment|cumulative\s+fraction|ft\s*>\s*mic|auc\s*\/\s*mic|pk\s*\/\s*pd\s+target|cfr\s*\(%?\))\b/i.test(
        amrCtx,
      )
    ) {
      continue;
    }
    const hdrCtx = `${tbl.context} ${tbl.headers.join(" ")}`;

    const ccCols: number[] = [];
    const icCols: number[] = [];
    const siCols: number[] = [];
    const ic90Cols: number[] = [];
    const ec50Cols: number[] = [];
    const ec90Cols: number[] = [];

    for (let c = 0; c < tbl.headers.length; c++) {
      const h = cleanHdr(tbl.headers[c] ?? "");
      if (/\bp\s*(?:ic|ec|cc)\s*50\b|log\s*(?:ic|ec|cc)/i.test(h)) continue;
      if (/\b(?:cc\s*_?\s*50|tc\s*_?\s*50|td\s*_?\s*50|ld\s*_?\s*50|mntd)\b/i.test(h) && !/\bsi\b|ratio|index/i.test(h)) {
        ccCols.push(c);
      } else if (/\b(?:ic\s*_?\s*50|ec\s*_?\s*50|ed\s*_?\s*50)\b/i.test(h) && !/\bsi\b|ratio|index/i.test(h)) {
        icCols.push(c);
        if (/\bec\s*_?\s*50\b/i.test(h)) ec50Cols.push(c);
      } else if (
        /^(?:si|ti|selectivity\s+index|therapeutic\s+index)(?:\s*\([^)]*\))?$/i.test(h) ||
        /\b(?:selectivity\s+index|therapeutic\s+index)\b/i.test(h) ||
        /\bsi\s*(?:\(\s*cc\s*50\s*\/\s*(?:ic|ec)\s*50\s*\))$/i.test(h)
      ) {
        siCols.push(c);
      }
      if (/\bic\s*_?\s*90\b/i.test(h) && !/\bp\s*ic\s*90\b/i.test(h)) ic90Cols.push(c);
      if (/\bec\s*_?\s*90\b/i.test(h) && !/\bp\s*ec\s*90\b/i.test(h)) ec90Cols.push(c);
    }

    if (ccCols.length === 1 && icCols.length === 1 && siCols.length === 1) {
      const ccCol = ccCols[0] ?? -1;
      const icCol = icCols[0] ?? -1;
      const siCol = siCols[0] ?? -1;
      const ccUnit = extractConcUnit(tbl.headers[ccCol] ?? "") ?? extractConcUnit(tbl.context);
      const icUnit = extractConcUnit(tbl.headers[icCol] ?? "") ?? extractConcUnit(tbl.context);
      const compatibleUnits =
        (!ccUnit && !icUnit) ||
        (ccUnit !== null && icUnit !== null && ccUnit.family === icUnit.family);
      const unitScale = ccUnit && icUnit ? ccUnit.factor / icUnit.factor : 1;

      if (compatibleUnits && ccCol !== -1 && icCol !== -1 && siCol !== -1) {
        const isInverseSi = /\bic\s*50\s*\/\s*cc\s*50\b|\bec\s*50\s*\/\s*cc\s*50\b/i.test(hdrCtx);
        if (!isInverseSi) {
          for (const row of tbl.rows) {
            if (row.cells.length < Math.max(ccCol, icCol, siCol) + 1) continue;
            const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
            const ccCell = row.cells[ccCol] ?? "";
            const icCell = row.cells[icCol] ?? "";
            const siCell = row.cells[siCol] ?? "";
            if (/[<>≤≥]/.test(ccCell) || /[<>≤≥]/.test(icCell) || /[<>≤≥]/.test(siCell)) continue;
            const multiNumRe = /\d+(?:\.\d+)?\s*\([^)]+\)\s+\d+(?:\.\d+)?/;
            if (multiNumRe.test(ccCell) || multiNumRe.test(icCell) || multiNumRe.test(siCell)) continue;
            const cc = parseLeadingNum(ccCell);
            const ic = parseLeadingNum(icCell);
            const si = parseLeadingNum(siCell);
            if (!cc || !ic || !si || cc.val <= 0 || ic.val <= 0 || si.val <= 0) continue;
            if (cc.isPercent || ic.isPercent || si.isPercent) continue;

            const ccScaledLo = Math.max(1e-12, (cc.val - cc.halfUlp) * unitScale);
            const ccScaledHi = (cc.val + cc.halfUlp) * unitScale;
            const icLo = Math.max(1e-12, ic.val - ic.halfUlp);
            const icHi = ic.val + ic.halfUlp;
            const expSi = computeSelectivityIndex(cc.val * unitScale, ic.val);
            const siLo = ccScaledLo / icHi;
            const siHi = ccScaledHi / icLo;
            const relRatio = Math.max(si.val / expSi, expSi / si.val);
            const tol = Math.max(si.halfUlp + 0.15, 0.08 * expSi);

            if (
              relRatio > 1.15 &&
              (si.val + si.halfUlp < siLo - tol || si.val - si.halfUlp > siHi + tol)
            ) {
              const likelyThousandUnit =
                (!ccUnit || !icUnit) && Math.abs(relRatio - 1000) < 120;
              if (likelyThousandUnit) continue;

              const matchesOtherPotencyCol = row.cells.some((otherCell, oc) => {
                if (oc === 0 || oc === ccCol || oc === icCol || oc === siCol) return false;
                const on = parseLeadingNum(otherCell);
                if (!on || on.val <= 0) return false;
                const altSi = (cc.val * unitScale) / on.val;
                const altRatio = Math.max(si.val / altSi, altSi / si.val);
                return altRatio <= 1.12 || Math.abs(si.val - altSi) <= Math.max(si.halfUlp + 0.15, 0.06 * altSi);
              });
              if (matchesOtherPotencyCol) continue;

              const key = `pd-si:${ti}:${rowLabel}:${cc.raw}:${ic.raw}:${si.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `pharma-pd-${findings.length + 1}`,
                  detector: "pharma_pd_si_fic",
                  label: `Selectivity Index contradicts CC50 / IC50 (${rowLabel})`,
                  severity: relRatio > 1.5 ? "CRITICAL" : "HIGH",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `${tbl.headers[ccCol]} = ${cc.raw}, ${tbl.headers[icCol]} = ${ic.raw}, SI = ${si.raw}`,
                  computed: `SI = ${expSi.toFixed(Math.max(si.decimals, 2))}`,
                  explanation: `Dividing ${tbl.headers[ccCol]} (${cc.raw}) by ${tbl.headers[icCol]} (${ic.raw})${unitScale !== 1 ? ` with unit factor ${unitScale}` : ""} yields SI = ${expSi.toFixed(Math.max(si.decimals, 2))}, contradicting printed SI = ${si.raw}.`,
                  assumption: "Applies to exact uncensored Selectivity / Therapeutic Index = CC50 / IC50 (or TD50 / ED50).",
                  proof: buildVerifiedProof("ratio", [cc.val * unitScale, ic.val], si.raw),
                });
              }
            }
          }
        }
      }
    }

    const checkDoseOrder = (c50: number, c90: number, label50: string, label90: string) => {
      const u50 = extractConcUnit(tbl.headers[c50] ?? "");
      const u90 = extractConcUnit(tbl.headers[c90] ?? "");
      if (u50 && u90 && (u50.family !== u90.family || u50.factor !== u90.factor)) return;
      for (const row of tbl.rows) {
        if (row.cells.length <= Math.max(c50, c90)) continue;
        const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
        const v50 = parseLeadingNum(row.cells[c50] ?? "");
        const v90 = parseLeadingNum(row.cells[c90] ?? "");
        if (!v50 || !v90 || v50.val <= 0 || v90.val <= 0) continue;
        if (v90.val + v90.halfUlp < v50.val - v50.halfUlp - Math.max(0.02, 0.03 * v50.val)) {
          const key = `pd-ord:${ti}:${label50}:${rowLabel}:${v50.raw}:${v90.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `pharma-pd-${findings.length + 1}`,
              detector: "pharma_pd_si_fic",
              label: `Impossible dose-response ordering: ${label90} < ${label50} (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${label50} = ${v50.raw}, ${label90} = ${v90.raw}`,
              computed: `${label90} ≥ ${label50} always for monotonic concentration-response curves`,
              explanation: `The concentration required for 90% response (${label90} = ${v90.raw}) cannot be strictly lower than that for 50% response (${label50} = ${v50.raw}) in identical units.`,
              assumption: `Applies to untransformed ${label50} and ${label90} for the same compound and assay in matching units.`,
            });
          }
        }
      }
    };

    if (icCols.length === 1 && ic90Cols.length === 1 && /\bic\s*_?\s*50\b/i.test(tbl.headers[icCols[0] ?? -1] ?? "")) {
      checkDoseOrder(icCols[0] ?? -1, ic90Cols[0] ?? -1, "IC50", "IC90");
    }
    if (ec50Cols.length === 1 && ec90Cols.length === 1) {
      checkDoseOrder(ec50Cols[0] ?? -1, ec90Cols[0] ?? -1, "EC50", "EC90");
    }

    const ficCols: number[] = [];
    let ficiCol = -1;
    for (let c = 0; c < tbl.headers.length; c++) {
      const h = cleanHdr(tbl.headers[c] ?? "");
      if (/\b(?:fici|fic\s*index|Σ\s*fic|∑\s*fic|sum\s+fic|total\s+fic)\b/i.test(h) && !/range|min|max|interpret/i.test(h)) {
        if (ficiCol === -1) ficiCol = c;
      } else if (/^fic(?:\s*_?\s*(?:a|b|1|2|drug\s*[ab12]))?$/i.test(h) || /\bfic\s+(?:of\s+)?[a-z0-9]/i.test(h)) {
        if (!/index|fici|sum|total|interpret|range/i.test(h)) {
          ficCols.push(c);
        }
      }
    }

    if (ficiCol !== -1 && ficCols.length === 2) {
      const fA = ficCols[0] ?? -1;
      const fB = ficCols[1] ?? -1;
      for (const row of tbl.rows) {
        if (row.cells.length < Math.max(fA, fB, ficiCol) + 1) continue;
        const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
        if (/^(?:mode|median|mean|gm|geometric\s+mean|min(?:imum)?|max(?:imum)?|sd|se|iqr|range)$/i.test(cleanHdr(rowLabel))) {
          continue;
        }
        const cellA = row.cells[fA] ?? "";
        const cellB = row.cells[fB] ?? "";
        const cellSum = row.cells[ficiCol] ?? "";
        if (/[<>≤≥–—]/.test(cellA) || /[<>≤≥–—]/.test(cellB) || /[<>≤≥–—]/.test(cellSum)) continue;
        const a = parseNum(cellA);
        const b = parseNum(cellB);
        const s = parseNum(cellSum);
        if (!a || !b || !s || a.val < 0 || b.val < 0 || s.val < 0) continue;
        const exp = computeFici(a.val, b.val);
        const tol = a.halfUlp + b.halfUlp + s.halfUlp + 0.025;
        if (Math.abs(s.val - exp) > tol) {
          const key = `pd-fici:${ti}:${rowLabel}:${a.raw}:${b.raw}:${s.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `pharma-pd-${findings.length + 1}`,
              detector: "pharma_pd_si_fic",
              label: `Checkerboard FICI contradicts FIC_A + FIC_B (${rowLabel})`,
              severity: Math.abs(s.val - exp) > 0.15 ? "CRITICAL" : "HIGH",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `FIC_A = ${a.raw}, FIC_B = ${b.raw}, FICI = ${s.raw}`,
              computed: `FICI = FIC_A + FIC_B = ${exp.toFixed(Math.max(s.decimals, 3))}`,
              explanation: `In checkerboard synergy assays, the fractional inhibitory concentration index is the exact sum FIC_A (${a.raw}) + FIC_B (${b.raw}) = ${exp.toFixed(Math.max(s.decimals, 3))}, contradicting printed FICI = ${s.raw}.`,
              assumption: "Applies to single-value checkerboard rows (not FICI ranges).",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanPharmaAmrMicBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\bmic\s*_?\s*50\b|\bmic\s*_?\s*90\b|\bmbc\s*_?\s*50\b|\bmbc\s*_?\s*90\b|susceptib|antimicrobial|clsi|eucast/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (let ti = 0; ti < tables.length; ti++) {
    const tbl = tables[ti];
    if (!tbl) continue;
    const amrCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    if (
      /\b(?:pta|probability\s+of\s+target\s+attainment|target\s+attainment|cumulative\s+fraction|ft\s*>\s*mic|auc\s*\/\s*mic|pk\s*\/\s*pd\s+target|cfr\s*\(%?\))\b/i.test(
        amrCtx,
      )
    ) {
      continue;
    }

    const mic50Cols: Array<{ col: number; kind: "MIC" | "MBC" }> = [];
    const mic90Cols: Array<{ col: number; kind: "MIC" | "MBC" }> = [];
    const rangeCols: Array<{ col: number; kind: "MIC" | "MBC" | "ANY" }> = [];
    let sCol = -1;
    let iCol = -1;
    let rCol = -1;

    for (let c = 0; c < tbl.headers.length; c++) {
      const h = cleanHdr(tbl.headers[c] ?? "");
      const isBadSub = /\b(?:sd|se|cv|iqr|ci|%|percent|count|number|studies|ratio|fold|mbc\s*\/\s*mic)\b|(?:\s|^)n$/i.test(
        h,
      );
      if (!isBadSub) {
        if (/\bmic\s*_?\s*50\b/i.test(h) && !/90|mbc|mfc/i.test(h)) mic50Cols.push({ col: c, kind: "MIC" });
        else if (/\bmbc\s*_?\s*50\b/i.test(h) && !/90|mic/i.test(h)) mic50Cols.push({ col: c, kind: "MBC" });
        else if (/\bmic\s*_?\s*90\b/i.test(h) && !/50|mbc|mfc/i.test(h)) mic90Cols.push({ col: c, kind: "MIC" });
        else if (/\bmbc\s*_?\s*90\b/i.test(h) && !/50|mic/i.test(h)) mic90Cols.push({ col: c, kind: "MBC" });
      }
      if (/\b(?:mic\s*)?range\b/i.test(h) && !/\b(?:mbc|mfc|age|year|time|temp|ph|dose|ic|ec)\b/i.test(h)) {
        rangeCols.push({ col: c, kind: /\bmic\b/i.test(h) ? "MIC" : "ANY" });
      } else if (/\bmbc\s*range\b/i.test(h)) {
        rangeCols.push({ col: c, kind: "MBC" });
      }

      if (/^(?:s|susceptible)(?:\s*\(\s*%\s*\)|\s*%)?$/i.test(h)) sCol = c;
      else if (/^(?:i|intermediate)(?:\s*\(\s*%\s*\)|\s*%)?$/i.test(h)) iCol = c;
      else if (/^(?:r|resistant)(?:\s*\(\s*%\s*\)|\s*%)?$/i.test(h)) rCol = c;
    }

    if (mic50Cols.length > 0 && mic50Cols.length === mic90Cols.length) {
      for (let p = 0; p < mic50Cols.length; p++) {
        const e50 = mic50Cols[p];
        const e90 = mic90Cols[p];
        if (!e50 || !e90 || e50.kind !== e90.kind) continue;
        const c50 = e50.col;
        const c90 = e90.col;
        const matchingRanges = rangeCols.filter((rc) => rc.kind === e50.kind || rc.kind === "ANY");
        let cRange = -1;
        if (matchingRanges.length === mic50Cols.length) {
          cRange = matchingRanges[p]?.col ?? -1;
        } else if (matchingRanges.length === 1 && mic50Cols.length === 1) {
          cRange = matchingRanges[0]?.col ?? -1;
        }
        const u50 = extractConcUnit(tbl.headers[c50] ?? "");
        const u90 = extractConcUnit(tbl.headers[c90] ?? "");
        if (u50 && u90 && (u50.family !== u90.family || u50.factor !== u90.factor)) continue;

        for (const row of tbl.rows) {
          if (row.cells.length <= Math.max(c50, c90)) continue;
          const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
          const m50 = parseNum(row.cells[c50] ?? "", true);
          const m90 = parseNum(row.cells[c90] ?? "", true);
          if (!m50 || !m90 || m50.val <= 0 || m90.val <= 0) continue;

          const canCompareOrder =
            m50.op !== "<" && m50.op !== "<=" && m90.op !== ">" && m90.op !== ">=";
          if (canCompareOrder && m90.val + m90.halfUlp < m50.val - m50.halfUlp - 1e-6) {
            const key = `amr-mic90:${ti}:${p}:${rowLabel}:${m50.raw}:${m90.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pharma-amr-${findings.length + 1}`,
                detector: "pharma_amr_mic_bounds",
                label: `Impossible susceptibility percentile ordering: ${e50.kind}90 < ${e50.kind}50 (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${e50.kind}50 = ${m50.op}${m50.raw}, ${e50.kind}90 = ${m90.op}${m90.raw}`,
                computed: `${e50.kind}90 ≥ ${e50.kind}50 always (90th percentile cannot be smaller than 50th percentile)`,
                explanation: `The 90th-percentile ${e50.kind} (${m90.op}${m90.raw}) is mathematically required to be ≥ the 50th-percentile ${e50.kind} (${m50.op}${m50.raw}) on the same isolate panel.`,
                assumption: "Applies to empirical MIC50 and MIC90 percentiles computed on the same isolate set in identical units.",
              });
            }
          }

          if (cRange !== -1 && row.cells.length > cRange) {
            const iv = parseInterval(row.cells[cRange] ?? "", true);
            if (iv && iv.lo.val > 0 && iv.hi.val > 0 && iv.lo.val <= iv.hi.val) {
              const checkInRange = (name: string, m: NumVal) => {
                const belowMin =
                  iv.lo.op !== "<" &&
                  iv.lo.op !== "<=" &&
                  m.op !== ">" &&
                  m.op !== ">=" &&
                  m.val + m.halfUlp < iv.lo.val - iv.lo.halfUlp - 1e-6;
                const aboveMax =
                  iv.hi.op !== ">" &&
                  iv.hi.op !== ">=" &&
                  m.op !== "<" &&
                  m.op !== "<=" &&
                  m.val - m.halfUlp > iv.hi.val + iv.hi.halfUlp + 1e-6;
                if (belowMin || aboveMax) {
                  const key = `amr-rng:${ti}:${p}:${rowLabel}:${name}:${m.raw}:${iv.lo.raw}:${iv.hi.raw}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `pharma-amr-${findings.length + 1}`,
                      detector: "pharma_amr_mic_bounds",
                      label: `${name} falls outside reported ${e50.kind} range [${iv.lo.op}${iv.lo.raw}, ${iv.hi.op}${iv.hi.raw}] (${rowLabel})`,
                      severity: "CRITICAL",
                      excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                      reported: `Range = ${iv.lo.op}${iv.lo.raw}–${iv.hi.op}${iv.hi.raw}, ${name} = ${m.op}${m.raw}`,
                      computed: `${e50.kind}_min ≤ ${name} ≤ ${e50.kind}_max always`,
                      explanation: `Reported ${name} (${m.op}${m.raw}) lies strictly outside the reported ${e50.kind} range [${iv.lo.op}${iv.lo.raw}, ${iv.hi.op}${iv.hi.raw}].`,
                      assumption: "Applies when MIC range, MIC50, and MIC90 summarize the same isolate panel in matching units.",
                    });
                  }
                }
              };
              checkInRange(`${e50.kind}50`, m50);
              checkInRange(`${e50.kind}90`, m90);
            }
          }
        }
      }
    }

    const hasOtherCat = tbl.headers.some((h) => /\b(?:sdd|ns|non[\s-]*suscept|unknown|nd|wt|nwt)\b/i.test(h));
    const isAmrTbl = /\b(?:suscept|resist|clsi|eucast|antimicrobial|antibiotic|isolate|mic)\b/i.test(
      `${tbl.context} ${tbl.headers.join(" ")}`,
    );
    if (isAmrTbl && !hasOtherCat && sCol !== -1 && iCol !== -1 && rCol !== -1) {
      const sirRows: Array<{ label: string; line: string; s: NumVal; iv: NumVal; r: NumVal }> = [];
      for (const row of tbl.rows) {
        if (row.cells.length <= Math.max(sCol, iCol, rCol)) continue;
        const s = parseLeadingNum(row.cells[sCol] ?? "");
        const iv = parseLeadingNum(row.cells[iCol] ?? "");
        const r = parseLeadingNum(row.cells[rCol] ?? "");
        if (!s || !iv || !r) continue;
        if (s.val < 0 || iv.val < 0 || r.val < 0) continue;
        sirRows.push({
          label: row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`,
          line: row.line,
          s,
          iv,
          r,
        });
      }
      const hdrIsPct =
        /%/.test(tbl.headers[sCol] ?? "") &&
        /%/.test(tbl.headers[iCol] ?? "") &&
        /%/.test(tbl.headers[rCol] ?? "");
      const pctLikeRows = sirRows.filter((x) => {
        const sum = x.s.val + x.iv.val + x.r.val;
        return sum >= 97 && sum <= 103;
      }).length;
      const isPctTable =
        (hdrIsPct || pctLikeRows >= Math.max(2, Math.ceil(sirRows.length * 0.6))) &&
        sirRows.every((x) => x.s.val <= 105 && x.iv.val <= 105 && x.r.val <= 105);

      if (isPctTable && sirRows.length >= 2) {
        for (const row of sirRows) {
          const sum = row.s.val + row.iv.val + row.r.val;
          const slack = row.s.halfUlp + row.iv.halfUlp + row.r.halfUlp + 2.0;
          if (sum > 100 + slack || (pctLikeRows >= 2 && Math.abs(sum - 100) > slack)) {
            const key = `amr-sir:${ti}:${row.label}:${sum.toFixed(1)}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pharma-amr-${findings.length + 1}`,
                detector: "pharma_amr_mic_bounds",
                label: `Antimicrobial S + I + R percentages sum to ${sum.toFixed(1)}% ≠ 100% (${row.label})`,
                severity: Math.abs(sum - 100) > 5 ? "CRITICAL" : "HIGH",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `S = ${row.s.raw}%, I = ${row.iv.raw}%, R = ${row.r.raw}% (sum = ${sum.toFixed(1)}%)`,
                computed: "S% + I% + R% = 100%",
                explanation: `Susceptible (${row.s.raw}%), Intermediate (${row.iv.raw}%), and Resistant (${row.r.raw}%) percentages partition tested isolates and must sum to 100%, not ${sum.toFixed(1)}%.`,
                assumption: "Applies to complete S/I/R percentage partition tables without omitted SDD or untested categories.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanIdVaccineEfficacy(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/vaccine\s+eff(?:icacy|ectiveness)|\bve\b|immunization\s+eff|protective\s+efficacy/i.test(norm)
  ) {
    return findings;
  }

  const checkVeInterval = (
    ve: NumVal,
    lo: NumVal,
    hi: NumVal,
    label: string,
    excerpt: string,
    ctxKey: string,
    headerExplicitPct: boolean,
  ) => {
    const mixedPctProp =
      (ve.isPercent || headerExplicitPct) &&
      Math.abs(ve.val) > 1.5 &&
      !lo.isPercent &&
      !hi.isPercent &&
      Math.abs(lo.val) <= 1.0 &&
      Math.abs(hi.val) <= 1.0 &&
      lo.val <= hi.val;
    const loVal = mixedPctProp ? lo.val * 100 : lo.val;
    const hiVal = mixedPctProp ? hi.val * 100 : hi.val;
    const loHalf = mixedPctProp ? lo.halfUlp * 100 : lo.halfUlp;
    const hiHalf = mixedPctProp ? hi.halfUlp * 100 : hi.halfUlp;

    const isPct =
      ve.isPercent ||
      lo.isPercent ||
      hi.isPercent ||
      headerExplicitPct ||
      Math.abs(ve.val) > 1.5 ||
      Math.abs(loVal) > 1.5 ||
      Math.abs(hiVal) > 1.5;
    const maxBound = isPct ? 100.5 : 1.005;

    if (ve.val > maxBound) {
      const key = `ve-gt100:${ctxKey}:${label}:${ve.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `id-ve-${findings.length + 1}`,
          detector: "id_vaccine_efficacy",
          label: `Impossible vaccine efficacy VE > 100% (${label})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 190),
          reported: `VE = ${ve.raw}${isPct ? "%" : ""}`,
          computed: isPct ? "VE = 100·(1 − RR) ≤ 100% always" : "VE = 1 − RR ≤ 1.0 always",
          explanation: `Because relative risk RR ≥ 0, vaccine efficacy VE = 1 − RR can never exceed 100%; reported ${ve.raw} is impossible.`,
          assumption: "Applies to vaccine efficacy / effectiveness VE = 1 − RR (or 1 − HR / 1 − OR).",
        });
      }
    }

    if (loVal > hiVal + loHalf + hiHalf + (isPct ? 0.1 : 0.005)) {
      const key = `ve-inv:${ctxKey}:${label}:${lo.raw}:${hi.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `id-ve-${findings.length + 1}`,
          detector: "id_vaccine_efficacy",
          label: `Inverted vaccine efficacy CI bounds: lower > upper (${label})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 190),
          reported: `VE = ${ve.raw}, 95% CI [${lo.raw}, ${hi.raw}]`,
          computed: `Lower bound must be ≤ upper bound (note: VE_lo = 1 − RR_hi, VE_hi = 1 − RR_lo)`,
          explanation: `Printed lower VE CI bound (${lo.raw}) exceeds upper bound (${hi.raw}), often caused by failing to invert the ratio CI endpoints when mapping [RR_lo, RR_hi] to [1 − RR_hi, 1 − RR_lo].`,
          assumption: "Applies to confidence intervals ordered [lower, upper] for vaccine efficacy.",
        });
      }
      return;
    }

    const slack = ve.halfUlp + Math.max(loHalf, hiHalf) + (isPct ? 0.15 : 0.005);
    if (ve.val < loVal - slack || ve.val > hiVal + slack) {
      const key = `ve-out:${ctxKey}:${label}:${ve.raw}:${lo.raw}:${hi.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `id-ve-${findings.length + 1}`,
          detector: "id_vaccine_efficacy",
          label: `Vaccine efficacy estimate lies outside its own CI (${label})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 190),
          reported: `VE = ${ve.raw}, 95% CI [${lo.raw}, ${hi.raw}]`,
          computed: `Point estimate must satisfy ${lo.raw} ≤ VE ≤ ${hi.raw}`,
          explanation: `Reported VE (${ve.raw}) falls strictly outside its printed confidence interval [${lo.raw}, ${hi.raw}].`,
          assumption: "Applies to vaccine efficacy point estimates and their paired confidence intervals.",
        });
      }
    }
  };

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (let ti = 0; ti < tables.length; ti++) {
    const tbl = tables[ti];
    if (!tbl) continue;
    const amrCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    if (
      /\b(?:pta|probability\s+of\s+target\s+attainment|target\s+attainment|cumulative\s+fraction|ft\s*>\s*mic|auc\s*\/\s*mic|pk\s*\/\s*pd\s+target|cfr\s*\(%?\))\b/i.test(
        amrCtx,
      )
    ) {
      continue;
    }
    const hdrCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    if (!/vaccine\s+eff|protective\s+eff|\bve\b|\bave\b/i.test(hdrCtx)) continue;

    const veCols: number[] = [];
    const ratioCols: number[] = [];
    for (let c = 0; c < tbl.headers.length; c++) {
      const h = cleanHdr(tbl.headers[c] ?? "");
      if (
        /\b(?:ve|ave|cve|vaccine\s+eff(?:icacy|ectiveness)?|protective\s+eff(?:icacy)?)\b/i.test(h) &&
        !/\b(?:p[\s-]*value|n\b|cases|events|rr|hr|or|irr|ratio)\b/i.test(h)
      ) {
        veCols.push(c);
      } else if (
        /\b(?:a?rr|a?hr|a?or|a?irr|hazard\s+ratio|odds\s+ratio|rate\s+ratio|risk\s+ratio|incidence\s+rate\s+ratio)\b/i.test(
          h,
        ) &&
        !/\b(?:p[\s-]*value)\b/i.test(h)
      ) {
        ratioCols.push(c);
      }
    }

    for (const vc of veCols) {
      const vHdr = cleanHdr(tbl.headers[vc] ?? "");
      const hdrPct = /%/.test(vHdr);
      const nextH = cleanHdr(tbl.headers[vc + 1] ?? "");
      const hasAdjCi = /\b(?:9[059]%\s*ci|ci\s*\(?9[059]%\)?|confidence\s+interval)\b/i.test(nextH);
      for (const row of tbl.rows) {
        if (row.cells.length <= vc) continue;
        const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
        const cell = row.cells[vc] ?? "";
        const inline = parseEstAndCi(cell);
        if (inline) {
          checkVeInterval(
            inline.est,
            inline.lo,
            inline.hi,
            rowLabel,
            row.line.replace(/\s+/g, " ").trim(),
            `t${ti}c${vc}`,
            hdrPct,
          );
        } else if (hasAdjCi && row.cells.length > vc + 1) {
          const est = parseLeadingNum(cell);
          const iv = parseInterval(row.cells[vc + 1] ?? "");
          if (est && iv) {
            checkVeInterval(
              est,
              iv.lo,
              iv.hi,
              rowLabel,
              row.line.replace(/\s+/g, " ").trim(),
              `t${ti}c${vc}`,
              hdrPct,
            );
          }
        }
      }
    }

    if (veCols.length === 1 && ratioCols.length === 1) {
      const vc = veCols[0] ?? -1;
      const rc = ratioCols[0] ?? -1;
      const vHdr = cleanHdr(tbl.headers[vc] ?? "");
      const rHdr = cleanHdr(tbl.headers[rc] ?? "");
      const vAdj = /\b(?:adj|adjusted|ave)\b/i.test(vHdr);
      const vCrude = /\b(?:crude|unadj|unadjusted|cve)\b/i.test(vHdr);
      const rAdj = /\b(?:adj|adjusted|aor|ahr|arr|airr)\b/i.test(rHdr);
      const rCrude = /\b(?:crude|unadj|unadjusted|cor|chr|crr)\b/i.test(rHdr);
      const adjMismatch = (vAdj && rCrude) || (vCrude && rAdj);

      if (!adjMismatch && vc !== -1 && rc !== -1) {
        for (const row of tbl.rows) {
          if (row.cells.length <= Math.max(vc, rc)) continue;
          const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
          const vCell = row.cells[vc] ?? "";
          const rCell = row.cells[rc] ?? "";
          const vInline = parseEstAndCi(vCell);
          const rInline = parseEstAndCi(rCell);
          const vNum = vInline?.est ?? parseLeadingNum(vCell);
          const rNum = rInline?.est ?? parseLeadingNum(rCell);
          if (!vNum || !rNum || rNum.val < 0 || rNum.val > 10) continue;

          const veIsPct = vNum.isPercent || /%/.test(vHdr) || Math.abs(vNum.val) > 1.5;
          const vePct = veIsPct ? vNum.val : vNum.val * 100;
          const veHalf = veIsPct ? vNum.halfUlp : vNum.halfUlp * 100;
          const expVePct = computeVeFromRatio(rNum.val);
          const boundedNegVePct = rNum.val > 1 ? 100 * (1 / rNum.val - 1) : expVePct;
          const rHalfPct = rNum.halfUlp * 100;
          const tol = veHalf + rHalfPct + 2.0;

          if (Math.abs(vePct - expVePct) > tol && Math.abs(vePct - boundedNegVePct) > tol) {
            const key = `ve-ratio:${ti}:${rowLabel}:${rNum.raw}:${vNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `id-ve-${findings.length + 1}`,
                detector: "id_vaccine_efficacy",
                label: `Vaccine efficacy VE contradicts 100·(1 − ratio) (${rowLabel})`,
                severity: Math.abs(vePct - expVePct) > 5 ? "CRITICAL" : "HIGH",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${rHdr} = ${rNum.raw}, VE = ${vNum.raw}${veIsPct ? "%" : ""}`,
                computed: `VE = 100·(1 − ${rNum.raw}) = ${expVePct.toFixed(1)}%`,
                explanation: `Transforming ${rHdr} = ${rNum.raw} via VE = 100·(1 − ratio) yields ${expVePct.toFixed(1)}%, contradicting printed VE = ${vNum.raw}${veIsPct ? "%" : ""}.`,
                assumption: "Applies when VE and the paired ratio (RR/IRR/HR/OR) represent the same model (both crude or both adjusted).",
                proof: buildVerifiedProof("veFromRatio", [rNum.val], vePct.toFixed(Math.max(vNum.decimals, 2))),
              });
            }
          }

          if (vInline && rInline && rInline.lo.val >= 0 && rInline.hi.val >= rInline.lo.val && rInline.hi.val <= 15) {
            const expCi = computeVeCiFromRatioCi(rInline.lo.val, rInline.hi.val);
            const boundedExpLo = rInline.hi.val > 1 ? 100 * (1 / rInline.hi.val - 1) : expCi.lo;
            const boundedExpHi = rInline.lo.val > 1 ? 100 * (1 / rInline.lo.val - 1) : expCi.hi;
            const vLoPct = veIsPct ? vInline.lo.val : vInline.lo.val * 100;
            const vHiPct = veIsPct ? vInline.hi.val : vInline.hi.val * 100;
            const ciTol =
              (veIsPct
                ? Math.max(vInline.lo.halfUlp, vInline.hi.halfUlp)
                : Math.max(vInline.lo.halfUlp, vInline.hi.halfUlp) * 100) +
              Math.max(rInline.lo.halfUlp, rInline.hi.halfUlp) * 100 +
              2.5;
            const loMismatch =
              Math.abs(vLoPct - expCi.lo) > ciTol && Math.abs(vLoPct - boundedExpLo) > ciTol;
            const hiMismatch =
              Math.abs(vHiPct - expCi.hi) > ciTol && Math.abs(vHiPct - boundedExpHi) > ciTol;
            if (loMismatch || hiMismatch) {
              const key = `ve-ci-ratio:${ti}:${rowLabel}:${rInline.lo.raw}:${rInline.hi.raw}:${vInline.lo.raw}:${vInline.hi.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `id-ve-${findings.length + 1}`,
                  detector: "id_vaccine_efficacy",
                  label: `Vaccine efficacy 95% CI contradicts inverted ratio CI 100·(1 − U, 1 − L) (${rowLabel})`,
                  severity: Math.max(Math.abs(vLoPct - expCi.lo), Math.abs(vHiPct - expCi.hi)) > 10 ? "CRITICAL" : "HIGH",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `${rHdr} CI [${rInline.lo.raw}, ${rInline.hi.raw}], VE CI [${vInline.lo.raw}, ${vInline.hi.raw}]`,
                  computed: `Inverted VE CI = [${expCi.lo.toFixed(1)}%, ${expCi.hi.toFixed(1)}%]`,
                  explanation: `Inverting ratio CI [${rInline.lo.raw}, ${rInline.hi.raw}] gives VE CI [${expCi.lo.toFixed(1)}%, ${expCi.hi.toFixed(1)}%], contradicting printed [${vInline.lo.raw}, ${vInline.hi.raw}].`,
                  assumption: "Applies when VE CI and ratio CI come from the same regression model.",
                });
              }
            }
          }
        }
      }
    }
  }

  const proseVeRe =
    /\b(?:vaccine\s+eff(?:icacy|ectiveness)|\bVE\b)\s*(?:was|of|=|:)\s*([−–—-]?\d+(?:\.\d+)?)\s*%\s*\(\s*(?:9[059]%\s*(?:CI|CrI|confidence\s+interval)\s*[:=]?\s*)?([−–—-]?\d+(?:\.\d+)?)\s*%?\s*(?:to|,|;|[–—])\s*([−–—-]?\d+(?:\.\d+)?)\s*%?\s*\)/gi;
  for (const m of norm.matchAll(proseVeRe)) {
    const ve = parseNum(`${m[1]}%`);
    const lo = parseNum(`${m[2]}`);
    const hi = parseNum(`${m[3]}`);
    if (!ve || !lo || !hi) continue;
    checkVeInterval(ve, lo, hi, "inline prose", m[0].replace(/\s+/g, " ").trim(), `p${m.index ?? 0}`, true);
  }

  return findings;
}

export function scanIdEpidemGrowthR0(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  const hasIdContext =
    /reproduc(?:tion|tive)\s+number|herd\s+immunity|doubling\s+time|epidemic|outbreak|transmission|serial\s+interval|infectious\s+disease|pathogen|\bsir\b|\bseir\b/i.test(
      norm,
    );
  if (!hasIdContext) return findings;

  const hitProseRe =
    /\bR\s*_?\s*(?:0|₀)\s*(?:=|of|was)\s*(\d+(?:\.\d+)?)[^.;\n]{0,80}?(?:herd\s+immunity\s+threshold|critical\s+immunization\s+threshold|\bp\s*_?\s*c\b|\bHIT\b)\s*(?:=|of|was|is)\s*(\d+(?:\.\d+)?)\s*(%)|(?:herd\s+immunity\s+threshold|\bp\s*_?\s*c\b|\bHIT\b)\s*(?:=|of|was|is)\s*(\d+(?:\.\d+)?)\s*(%)[^.;\n]{0,80}?\bR\s*_?\s*(?:0|₀)\s*(?:=|of|was)\s*(\d+(?:\.\d+)?)/gi;

  for (const m of norm.matchAll(hitProseRe)) {
    const idx = m.index ?? 0;
    const ctx = lineWindowAt(norm, idx, m[0].length, 160, 160);
    if (
      /\b(?:vaccine\s+eff|efficacy|effectiveness|heterogene|age[\s-]*structur|network|contact\s+matrix|imperfect|coverage|range|between|to\s+\d)\b/i.test(
        ctx,
      )
    ) {
      continue;
    }
    const r0 = parseNum(m[1] ?? m[6] ?? "");
    const hit = parseNum(m[2] ?? m[4] ?? "");
    if (!r0 || !hit || r0.val <= 1.05 || r0.val > 50 || hit.val < 0 || hit.val > 100) continue;
    const expHit = computeHerdImmunityThreshold(r0.val);
    const hitLo = computeHerdImmunityThreshold(Math.max(1.01, r0.val - r0.halfUlp));
    const hitHi = computeHerdImmunityThreshold(r0.val + r0.halfUlp);
    const tol = hit.halfUlp + 2.0;
    if (hit.val + hit.halfUlp < hitLo - tol || hit.val - hit.halfUlp > hitHi + tol) {
      const key = `id-hit:${r0.raw}:${hit.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `id-epi-${findings.length + 1}`,
          detector: "id_epidem_growth_r0",
          label: `Herd immunity threshold contradicts 1 − 1/R0`,
          severity: Math.abs(hit.val - expHit) > 6 ? "CRITICAL" : "HIGH",
          excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 190),
          reported: `R0 = ${r0.raw}, HIT = ${hit.raw}%`,
          computed: `p_c = 100·(1 − 1/R0) = ${expHit.toFixed(1)}%`,
          explanation: `Under homogeneous mixing (Anderson & May), R0 = ${r0.raw} implies herd immunity threshold p_c = 1 − 1/${r0.raw} = ${expHit.toFixed(1)}%, contradicting printed ${hit.raw}%.`,
          assumption: "Applies to homogeneous-mixing herd immunity threshold p_c = 1 − 1/R0 (excludes imperfect-vaccine coverage thresholds p_c/VE and heterogeneous-mixing models).",
        });
      }
    }
  }

  const doublingRe =
    /\bgrowth\s+rate\s*(?:\(\s*r\s*\)\s*)?(?:(?:=|of|was|:)\s*)?(\d+(?:\.\d+)?)\s*(?:per\s+|\/|\s*)(day|d\b|week|wk|hour|h\b)(?:-1|⁻¹)?[^.;\n]{0,80}?doubling\s+time\s*(?:\(\s*T\s*_?\s*d\s*\)\s*)?(?:(?:=|of|was|:)\s*)?(\d+(?:\.\d+)?)\s*(days?|weeks?|wks?|hours?|hrs?)/gi;

  for (const m of norm.matchAll(doublingRe)) {
    const r = parseNum(m[1] ?? "");
    const rUnit = extractTimeUnitHours(m[2] ?? "");
    const td = parseNum(m[3] ?? "");
    const tdUnit = extractTimeUnitHours(m[4] ?? "");
    if (!r || !td || !rUnit || !tdUnit || rUnit !== tdUnit || r.val <= 0 || r.val >= 2 || td.val <= 0) {
      continue;
    }
    const contTd = computeDoublingTime(r.val);
    const discTd = LN2 / Math.log(1 + r.val);
    const loExp = Math.min(LN2 / (r.val + r.halfUlp), LN2 / Math.log(1 + r.val + r.halfUlp));
    const hiExp = Math.max(
      LN2 / Math.max(1e-6, r.val - r.halfUlp),
      LN2 / Math.log(1 + Math.max(1e-6, r.val - r.halfUlp)),
    );
    const tol = td.halfUlp + Math.max(0.25, 0.08 * contTd);
    if (td.val + td.halfUlp < loExp - tol || td.val - td.halfUlp > hiExp + tol) {
      const key = `id-td:${r.raw}:${td.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `id-epi-${findings.length + 1}`,
          detector: "id_epidem_growth_r0",
          label: `Epidemic doubling time contradicts ln(2)/r`,
          severity: Math.abs(td.val - contTd) / contTd > 0.25 ? "CRITICAL" : "HIGH",
          excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 190),
          reported: `r = ${r.raw}/${m[2]}, T_d = ${td.raw} ${m[4]}`,
          computed: `T_d = ln(2)/r = ${contTd.toFixed(2)} ${m[4]} (discrete compounding: ${discTd.toFixed(2)})`,
          explanation: `An exponential growth rate of r = ${r.raw} per ${m[2]} corresponds to a doubling time of ${contTd.toFixed(2)} ${m[4]} (or ${discTd.toFixed(2)} under discrete compounding), contradicting printed ${td.raw} ${m[4]}.`,
          assumption: "Applies when growth rate r and doubling time T_d share the same time unit.",
        });
      }
    }
  }

  const checkRCi = (est: NumVal, lo: NumVal, hi: NumVal, label: string, excerpt: string, ctxKey: string) => {
    if (est.val < -0.005) {
      const key = `id-r0-neg:${ctxKey}:${est.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `id-epi-${findings.length + 1}`,
          detector: "id_epidem_growth_r0",
          label: `Impossible negative reproduction number (${est.raw})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 190),
          reported: `R = ${est.raw}`,
          computed: "Reproduction number R0 / Rt ≥ 0 always",
          explanation: `Expected secondary infections per case cannot be negative; reported ${est.raw}.`,
          assumption: "Applies to epidemic reproduction numbers R0 and Rt.",
        });
      }
      return;
    }
    if (lo.val > hi.val + lo.halfUlp + hi.halfUlp + 0.01) {
      const key = `id-r0-inv:${ctxKey}:${est.raw}:${lo.raw}:${hi.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `id-epi-${findings.length + 1}`,
          detector: "id_epidem_growth_r0",
          label: `Inverted reproduction number CI bounds (${label})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 190),
          reported: `R = ${est.raw}, CI [${lo.raw}, ${hi.raw}]`,
          computed: `Lower bound (${lo.raw}) must be ≤ upper bound (${hi.raw})`,
          explanation: `Printed lower uncertainty bound (${lo.raw}) exceeds upper bound (${hi.raw}).`,
          assumption: "Applies to epidemic reproduction number uncertainty intervals.",
        });
      }
    } else {
      const slack = est.halfUlp + Math.max(lo.halfUlp, hi.halfUlp) + 0.02;
      if (est.val < lo.val - slack || est.val > hi.val + slack) {
        const key = `id-r0-out:${ctxKey}:${est.raw}:${lo.raw}:${hi.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `id-epi-${findings.length + 1}`,
            detector: "id_epidem_growth_r0",
            label: `Reproduction number estimate lies outside its own CI (${label})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 190),
            reported: `R = ${est.raw}, CI [${lo.raw}, ${hi.raw}]`,
            computed: `Estimate must satisfy ${lo.raw} ≤ R ≤ ${hi.raw}`,
            explanation: `Reported reproduction number (${est.raw}) falls strictly outside its printed uncertainty interval [${lo.raw}, ${hi.raw}].`,
            assumption: "Applies to epidemic reproduction number point estimates and paired intervals.",
          });
        }
      }
    }
  };

  const proseR0CiRe =
    /\b(?:basic\s+reproduc(?:tion|tive)\s+number|effective\s+reproduc(?:tion|tive)\s+number|\bR\s*_?\s*(?:0|₀|t|e))\s*(?:=|of|was|:)\s*([−–—-]?\d+(?:\.\d+)?)\s*\(\s*(?:9[059]%\s*(?:CI|CrI|UI|HDI|confidence\s+interval|credible\s+interval)\s*[:=]?\s*)([−–—-]?\d+(?:\.\d+)?)\s*(?:to|,|;|[–—-])\s*([−–—-]?\d+(?:\.\d+)?)\s*\)/gi;

  for (const m of norm.matchAll(proseR0CiRe)) {
    const idx = m.index ?? 0;
    const ctx = lineWindowAt(norm, idx, m[0].length, 120, 120);
    if (/\b(?:resection|margin|chemotherapy|tumor|tumour|carcinoma|r1|r2|retention|correlation)\b/i.test(ctx)) {
      continue;
    }
    const est = parseNum(m[1] ?? "");
    const lo = parseNum(m[2] ?? "");
    const hi = parseNum(m[3] ?? "");
    if (!est || !lo || !hi) continue;
    checkRCi(est, lo, hi, "inline prose", m[0].replace(/\s+/g, " ").trim(), `p${idx}`);
  }

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);
  for (let ti = 0; ti < tables.length; ti++) {
    const tbl = tables[ti];
    if (!tbl) continue;
    const amrCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    if (
      /\b(?:pta|probability\s+of\s+target\s+attainment|target\s+attainment|cumulative\s+fraction|ft\s*>\s*mic|auc\s*\/\s*mic|pk\s*\/\s*pd\s+target|cfr\s*\(%?\))\b/i.test(
        amrCtx,
      )
    ) {
      continue;
    }
    const hdrCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    if (!/reproduc(?:tion|tive)\s+number|epidemic|outbreak|transmission|herd\s+immunity/i.test(hdrCtx)) continue;
    if (/\b(?:resection|margin|tumor|tumour|carcinoma)\b/i.test(hdrCtx)) continue;

    const rCol = tbl.headers.findIndex((h) =>
      /^(?:basic\s+reproduc(?:tion|tive)\s+number|effective\s+reproduc(?:tion|tive)\s+number|r\s*_?\s*(?:0|₀|t|e))(?:\s*\([^)]*\))?$/i.test(
        cleanHdr(h),
      ),
    );
    const hitCol = tbl.headers.findIndex((h) =>
      /\b(?:herd\s+immunity\s+threshold|\bhit\b|p\s*_?\s*c)\b/i.test(cleanHdr(h)),
    );
    const nextH = rCol !== -1 ? cleanHdr(tbl.headers[rCol + 1] ?? "") : "";
    const hasAdjCi = /\b(?:9[059]%\s*(?:ci|cri|ui)|confidence\s+interval|credible\s+interval)\b/i.test(nextH);

    if (rCol !== -1) {
      for (const row of tbl.rows) {
        if (row.cells.length <= rCol) continue;
        const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
        const rCell = row.cells[rCol] ?? "";
        const inline = parseEstAndCi(rCell);
        const est = inline?.est ?? parseLeadingNum(rCell);
        if (inline) {
          checkRCi(inline.est, inline.lo, inline.hi, rowLabel, row.line.replace(/\s+/g, " ").trim(), `t${ti}c${rCol}`);
        } else if (est && hasAdjCi && row.cells.length > rCol + 1) {
          const iv = parseInterval(row.cells[rCol + 1] ?? "");
          if (iv) {
            checkRCi(est, iv.lo, iv.hi, rowLabel, row.line.replace(/\s+/g, " ").trim(), `t${ti}c${rCol}`);
          }
        }
        if (
          est &&
          hitCol !== -1 &&
          row.cells.length > hitCol &&
          !/vaccine\s+eff|coverage|heterogene/i.test(hdrCtx) &&
          est.val > 1.05 &&
          est.val <= 50
        ) {
          const hit = parseLeadingNum(row.cells[hitCol] ?? "");
          if (hit && hit.val >= 0 && hit.val <= 100) {
            const hitIsPct = hit.isPercent || /%/.test(tbl.headers[hitCol] ?? "") || hit.val > 1;
            const hitPct = hitIsPct ? hit.val : hit.val * 100;
            const expHit = computeHerdImmunityThreshold(est.val);
            const hitLo = computeHerdImmunityThreshold(Math.max(1.01, est.val - est.halfUlp));
            const hitHi = computeHerdImmunityThreshold(est.val + est.halfUlp);
            const tol = (hitIsPct ? hit.halfUlp : hit.halfUlp * 100) + 2.5;
            if (hitPct < hitLo - tol || hitPct > hitHi + tol) {
              const key = `tbl-hit:${ti}:${rowLabel}:${est.raw}:${hit.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `id-epi-${findings.length + 1}`,
                  detector: "id_epidem_growth_r0",
                  label: `Tabular herd immunity threshold contradicts 1 − 1/R0 (${rowLabel})`,
                  severity: Math.abs(hitPct - expHit) > 6 ? "CRITICAL" : "HIGH",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `R0 = ${est.raw}, HIT = ${hit.raw}${hitIsPct ? "%" : ""}`,
                  computed: `p_c = 100·(1 − 1/R0) = ${expHit.toFixed(1)}%`,
                  explanation: `From R0 = ${est.raw}, homogeneous-mixing herd immunity threshold is 100·(1 − 1/${est.raw}) = ${expHit.toFixed(1)}%, contradicting printed ${hit.raw}${hitIsPct ? "%" : ""}.`,
                  assumption: "Applies to homogeneous-mixing herd immunity threshold tables.",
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

export function scanIdCfrAttackRate(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/case\s+fatality|infection\s+fatality|\bcfr\b|\bifr\b|attack\s+rate|\bsar\b|outbreak|epidemic/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (let ti = 0; ti < tables.length; ti++) {
    const tbl = tables[ti];
    if (!tbl) continue;
    const amrCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    if (
      /\b(?:pta|probability\s+of\s+target\s+attainment|target\s+attainment|cumulative\s+fraction|ft\s*>\s*mic|auc\s*\/\s*mic|pk\s*\/\s*pd\s+target|cfr\s*\(%?\))\b/i.test(
        amrCtx,
      )
    ) {
      continue;
    }
    const hdrCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    const isAdjustedCfr =
      /\b(?:delay[\s-]*adjust|adjusted\s+cfr|bayesian|kaplan|estimated\s+cfr|corrected\s+cfr|resolved|closed\s+cases|per\s+100[\s,]*000|per\s+10[\s,]*000|per\s+1[\s,]*000)\b/i.test(
        hdrCtx,
      );

    const casesCol = tbl.headers.findIndex((h) =>
      /^(?:(?:total|confirmed|cumulative|reported|covid[\s-]*19|infected)?\s*cases|n\s*cases|no\.?\s*of\s*cases)(?:\s*\(\s*n\s*\))?$/i.test(
        cleanHdr(h),
      ),
    );
    const deathsCol = tbl.headers.findIndex((h) =>
      /^(?:(?:total|confirmed|cumulative|reported)?\s*(?:deaths|fatalities|mortalities)|no\.?\s*of\s*deaths)(?:\s*\(\s*n\s*\))?$/i.test(
        cleanHdr(h),
      ),
    );
    const cfrCol = tbl.headers.findIndex((h) =>
      /^(?:(?:crude|naive|overall)?\s*(?:cfr|case\s+fatality\s*(?:rate|ratio)))(?:\s*\(\s*%\s*\)|\s*%)?$/i.test(
        cleanHdr(h),
      ),
    );
    const ifrCol = tbl.headers.findIndex((h) =>
      /^(?:(?:overall)?\s*(?:ifr|infection\s+fatality\s*(?:rate|ratio)))(?:\s*\(\s*%\s*\)|\s*%)?$/i.test(
        cleanHdr(h),
      ),
    );
    const exposedCol = tbl.headers.findIndex((h) =>
      /^(?:exposed|contacts|at[\s-]*risk|total\s+contacts|household\s+contacts|exposed\s+persons?)(?:\s*\(\s*n\s*\))?$/i.test(
        cleanHdr(h),
      ),
    );
    const arCol = tbl.headers.findIndex((h) =>
      /^(?:(?:secondary\s+)?attack\s+rate|\bar\b|\bsar\b)(?:\s*\(\s*%\s*\)|\s*%)?$/i.test(
        cleanHdr(h),
      ),
    );

    if (cfrCol !== -1 && casesCol !== -1 && deathsCol !== -1 && !isAdjustedCfr) {
      const cfrHdr = tbl.headers[cfrCol] ?? "";
      for (const row of tbl.rows) {
        if (row.cells.length <= Math.max(cfrCol, casesCol, deathsCol)) continue;
        const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
        const cases = parseLeadingNum(row.cells[casesCol] ?? "");
        const deaths = parseLeadingNum(row.cells[deathsCol] ?? "");
        const cfrInline = parseEstAndCi(row.cells[cfrCol] ?? "");
        const cfr = cfrInline?.est ?? parseLeadingNum(row.cells[cfrCol] ?? "");
        if (!cases || !deaths || !cfr) continue;
        if (cases.val < 5 || !Number.isInteger(cases.val) || !Number.isInteger(deaths.val) || deaths.val < 0) {
          continue;
        }
        if (deaths.val > cases.val) {
          const key = `cfr-dgt:${ti}:${rowLabel}:${deaths.raw}:${cases.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `id-cfr-${findings.length + 1}`,
              detector: "id_cfr_attack_rate",
              label: `Impossible outbreak counts: Deaths (${deaths.raw}) > Cases (${cases.raw}) (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `Cases = ${cases.raw}, Deaths = ${deaths.raw}`,
              computed: "Deaths ≤ Cases always in a closed case cohort",
              explanation: `Reported deaths (${deaths.raw}) exceed reported cases (${cases.raw}) on row "${rowLabel}".`,
              assumption: "Applies when Deaths are a subset of Cases in the same outbreak stratum.",
            });
          }
          continue;
        }
        const expPct = computeRatePct(deaths.val, cases.val);
        const cfrIsPct = cfr.isPercent || /%/.test(cfrHdr) || cfr.val > 1;
        const repPct = cfrIsPct ? cfr.val : cfr.val * 100;
        const repHalf = cfrIsPct ? cfr.halfUlp : cfr.halfUlp * 100;
        const tol = repHalf + Math.max(0.5, 0.03 * expPct);
        if (repPct < -0.1 || repPct > 100.5) {
          const key = `cfr-bnd:${ti}:${rowLabel}:${cfr.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `id-cfr-${findings.length + 1}`,
              detector: "id_cfr_attack_rate",
              label: `Impossible CFR outside [0%, 100%] (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `CFR = ${cfr.raw}${cfrIsPct ? "%" : ""}`,
              computed: "0% ≤ CFR ≤ 100% always",
              explanation: `Case fatality rate is a proportion bounded in [0%, 100%]; reported ${cfr.raw} is impossible.`,
              assumption: "Applies to percentage/proportion case fatality rates.",
            });
          }
        } else if (Math.abs(repPct - expPct) > tol && Math.abs(repPct - expPct / 100) > 0.02) {
          const matchesResolvedCol = row.cells.some((cell, ci) => {
            if (ci === casesCol || ci === deathsCol || ci === cfrCol) return false;
            const denom = parseLeadingNum(cell);
            if (!denom || !Number.isInteger(denom.val) || denom.val <= deaths.val || denom.val >= cases.val) {
              return false;
            }
            const altCfr = (100 * deaths.val) / denom.val;
            return Math.abs(repPct - altCfr) <= repHalf + 0.5;
          });
          if (matchesResolvedCol) continue;
          const key = `cfr-ratio:${ti}:${rowLabel}:${deaths.raw}:${cases.raw}:${cfr.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `id-cfr-${findings.length + 1}`,
              detector: "id_cfr_attack_rate",
              label: `Case fatality rate CFR contradicts Deaths / Cases (${rowLabel})`,
              severity: Math.abs(repPct - expPct) > 2.0 ? "CRITICAL" : "HIGH",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `Cases = ${cases.raw}, Deaths = ${deaths.raw}, CFR = ${cfr.raw}${cfrIsPct ? "%" : ""}`,
              computed: `CFR = 100 × ${deaths.raw} / ${cases.raw} = ${expPct.toFixed(2)}%`,
              explanation: `Dividing ${deaths.raw} deaths by ${cases.raw} cases yields CFR = ${expPct.toFixed(2)}%, contradicting printed ${cfr.raw}${cfrIsPct ? "%" : ""}.`,
              assumption: "Applies to unadjusted crude CFR = Deaths / Cases in the same stratum.",
            });
          }
        }
      }
    }

    if (arCol !== -1 && casesCol !== -1 && exposedCol !== -1 && !isAdjustedCfr) {
      const arHdr = tbl.headers[arCol] ?? "";
      for (const row of tbl.rows) {
        if (row.cells.length <= Math.max(arCol, casesCol, exposedCol)) continue;
        const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
        const cases = parseLeadingNum(row.cells[casesCol] ?? "");
        const exposed = parseLeadingNum(row.cells[exposedCol] ?? "");
        const arInline = parseEstAndCi(row.cells[arCol] ?? "");
        const ar = arInline?.est ?? parseLeadingNum(row.cells[arCol] ?? "");
        if (!cases || !exposed || !ar) continue;
        if (exposed.val < 5 || !Number.isInteger(exposed.val) || !Number.isInteger(cases.val) || cases.val < 0) {
          continue;
        }
        const expPct = computeRatePct(cases.val, exposed.val);
        const arIsPct = ar.isPercent || /%/.test(arHdr) || ar.val > 1;
        const repPct = arIsPct ? ar.val : ar.val * 100;
        const repHalf = arIsPct ? ar.halfUlp : ar.halfUlp * 100;
        const tol = repHalf + Math.max(0.5, 0.03 * expPct);
        if (Math.abs(repPct - expPct) > tol && Math.abs(repPct - expPct / 100) > 0.02) {
          const key = `ar-ratio:${ti}:${rowLabel}:${cases.raw}:${exposed.raw}:${ar.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `id-cfr-${findings.length + 1}`,
              detector: "id_cfr_attack_rate",
              label: `Attack rate contradicts Cases / Exposed (${rowLabel})`,
              severity: Math.abs(repPct - expPct) > 2.0 ? "CRITICAL" : "HIGH",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `Cases = ${cases.raw}, Exposed = ${exposed.raw}, AR = ${ar.raw}${arIsPct ? "%" : ""}`,
              computed: `AR = 100 × ${cases.raw} / ${exposed.raw} = ${expPct.toFixed(2)}%`,
              explanation: `Dividing ${cases.raw} cases by ${exposed.raw} exposed contacts gives attack rate ${expPct.toFixed(2)}%, contradicting printed ${ar.raw}${arIsPct ? "%" : ""}.`,
              assumption: "Applies to unadjusted outbreak attack rate = Cases / Exposed.",
            });
          }
        }
      }
    }

    if (ifrCol !== -1 && cfrCol !== -1) {
      const ifrHdr = tbl.headers[ifrCol] ?? "";
      const cfrHdr = tbl.headers[cfrCol] ?? "";
      for (const row of tbl.rows) {
        if (row.cells.length <= Math.max(ifrCol, cfrCol)) continue;
        const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
        const ifr = parseLeadingNum(row.cells[ifrCol] ?? "");
        const cfr = parseLeadingNum(row.cells[cfrCol] ?? "");
        if (!ifr || !cfr || ifr.val < 0 || cfr.val < 0) continue;
        const ifrPct =
          ifr.isPercent || /%/.test(ifrHdr) ? ifr.val : ifr.val <= 1 && cfr.val <= 1 ? ifr.val * 100 : ifr.val;
        const cfrPct =
          cfr.isPercent || /%/.test(cfrHdr) ? cfr.val : ifr.val <= 1 && cfr.val <= 1 ? cfr.val * 100 : cfr.val;
        const slack = ifr.halfUlp + cfr.halfUlp + 0.05;
        if (ifrPct > cfrPct + slack) {
          const key = `ifr-gt-cfr:${ti}:${rowLabel}:${ifr.raw}:${cfr.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `id-cfr-${findings.length + 1}`,
              detector: "id_cfr_attack_rate",
              label: `Impossible fatality ordering: IFR > CFR (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `IFR = ${ifr.raw}, CFR = ${cfr.raw}`,
              computed: "IFR ≤ CFR always (total infections ≥ confirmed cases)",
              explanation: `Because confirmed cases are a subset of all infections, Infection Fatality Rate (${ifr.raw}) cannot strictly exceed Case Fatality Rate (${cfr.raw}) for the same outbreak stratum.`,
              assumption: "Applies when IFR and CFR summarize the same pathogen and population stratum in matching units.",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanFieldPharmaId(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanPharmaNcaPk(text),
    ...scanPharmaPdSiFic(text),
    ...scanPharmaAmrMicBounds(text),
    ...scanIdVaccineEfficacy(text),
    ...scanIdEpidemGrowthR0(text),
    ...scanIdCfrAttackRate(text),
  ];
}
