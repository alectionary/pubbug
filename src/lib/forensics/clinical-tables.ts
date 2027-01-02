import { pFromFisher2x2, type Proof } from "../proof";
import { pFromChi2, pFromZ } from "./statcheck";
import type { AdvancedFinding } from "./advanced";
import {
  checkCorrelationBoxPsd,
  checkDisattenuatedCorrelationBoxPsd,
  halfUlpOf,
  scanAttainedExtremeSdBounds,
  scanMannWhitneyGrimu,
  scanMissingSubgroupVariance,
} from "./hussey-forensics";

export interface ParsedTextTable {
  notes?: string;
  id: string;
  caption: string;
  headers: string[];
  rows: string[][];
}

const F_TEST_ROW = /^\s*F\s*\(\s*(?:n?df1?|numerator\s+df|\d+(?:\.\d+)?)\s*,\s*(?:d?df2?|denominator\s+df|\d+(?:\.\d+)?)\s*\)/i;
const RATIO_HEAD_RE =
  /\b(or|aor|hr|ahr|rr|arr|irr|sir|smr|odds\s+ratio|hazard\s+ratio|risk\s+ratio|relative\s+risk|rate\s+ratio)\b/i;
const CI_HEAD_RE = /\b(95\s*%\s*ci|ci\s*95\s*%|95\s*%\s*confidence|confidence\s+interval|\bci\b)\b/i;
const P_HEAD_RE = /(?:^|\W)(p|p[-\s]?val(?:ue)?|sig\.?)(?:$|\W)/i;
const SENS_RE = /\b(sensitiv\w*|sens\.?|tpr)\b/i;
const SPEC_RE = /\b(specific\w*|spec\.?|tnr)\b/i;
const PPV_RE = /\b(ppv|positive\s+predictive)\b/i;
const NPV_RE = /\b(npv|negative\s+predictive)\b/i;
const ACC_RE = /\b(accuracy|acc\.?)\b/i;
const LR_POS_RE = /(?:\blh?r\s*\+|\bpos(?:itive)?\s*lh?r\b|\bplr\b|\+\s*lh?r\b)/i;
const SKIP_DIAG_COL_RE =
  /(?:\/|[Δ∆]|\b(?:sd|std|se|sem|diff|gain|delta|change|rank|time|param|ratio|ap|auprc)\b)/i;
const POOLED_DIAG_TABLE_RE =
  /\b(?:pooled|meta[\s-]?analys\w*|summary\s+(?:estimates|roc)|macro[\s-]?(?:avg|average)|micro[\s-]?(?:avg|average)|multi[\s-]?(?:class|label))\b/i;
const CV_DIAG_TABLE_RE =
  /\bcross[\s-]?validat\w*\b|(?<![\d.])\b\d+[\s-]?fold\b(?!\s+(?:\w+ly\s+)?(?:higher|lower|greater|larger|smaller|more|less|fewer|increas|decreas|reduc|chang|ris[ek]|excess|elevat|differen|coverage|dilution|enrich))/i;
const BALANCED_ACC_HEAD_RE = /\bbalanced\s+acc(?:uracy|\.?)\b/i;
const REG_B_HEAD_RE = /^(?:b|β|beta|unstandardized\s+b|std\.?\s*β|coef(?:f(?:icient)?)?)$/i;
const REG_T_HEAD_RE =
  /^(?:t|z|t[\s-]?val(?:ue)?|t[\s-]?stat(?:istic)?|z[\s-]?val(?:ue)?|z[\s-]?stat(?:istic)?|wald\s*z)$/i;
const PROB_METRIC_HEAD_RE =
  /\b(?:auc(?:[\s-]*roc)?|auroc|roc[\s-]*auc|c[\s-]*stat(?:istic)?|sensitiv\w*|sens\.?|specific\w*|spec\.?|ppv|npv|accuracy|acc\.?|f\s*1(?:\s*score)?)\b/i;
const MEAN_SPREAD_CELL_RE =
  /^(-?\d+(?:\.\d+)?)\s*\(\s*(\d+(?:\.\d+)?)\s*\)$/;
const N_GROUP_RE = /\bn\s*=\s*(\d[\d, ]*)/gi;
const POOLED_HEADER_RE = /\b(?:overall|pooled|total|all|combined)\b/i;
const SMD_HEAD_RE =
  /\b(smd|hedges|cohen(?:'s|’s)?\s*d\b|std\.?\s*mean\s*diff|standardized\s*mean\s*diff)\b/i;
const COUNT_PCT_CELL_RE =
  /^(\d+(?:,\d{3})*)\s*\(\s*(\d+(?:\.\d+)?)\s*%?\s*\)$/;
const VE_HINT_RE =
  /\b(vaccine\s+effectiveness|ve\s*\(%|efficacy\s*\(%|percent\s+reduction)\b/i;
const BETA_HEAD_RE =
  /(?:\b(?:beta|coeff\w*|log[\s-]?(?:or|hr|rr))\b|(?:^|[\s(])β(?:$|[\s),:]))/i;
const CORR_HINT_RE =
  /\b(correlat|intercorrelat|fornell|discriminant|matrix|pearson|spearman)\b/i;
const AVE_RE = /\b(ave|average\s+variance\s+extracted)\b/i;
const SEM_LOADING_HEAD_RE =
  /\b(?:factor\s+load\w*|outer\s+load\w*|std\.?\s*(?:est|load\w*)|standardi[sz]ed\s+(?:factor\s+)?load\w*|loadings?)\b|^λ$/i;
const SEM_LOADING_SKIP_RE =
  /\b(?:cross|p[\s-]?val|t[\s-]?val|t[\s-]?stat|se|std\.?\s*err|vif|weight|error|resid|mean|sd)\b/i;
const SEM_CR_HEAD_RE =
  /\b(?:cr|c\.r\.|composite\s+reliab\w*|rho_?c|ρ_?c)\b/i;
const SEM_CR_SKIP_RE =
  /\b(?:cronbach|alpha|α|rho_?a|ρ_?a|critical|ratio|chi)\b/i;
const SEM_AVE_HEAD_RE = /\b(?:ave|average\s+variance(?:\s+extracted)?)\b/i;
const SEM_SQRT_AVE_RE = /(?:√|sqrt|square\s*root)/i;
const SEM_ITEM_HEAD_RE =
  /\b(?:items?|indicators?|code|scale\s+items?|variables?|measures?)\b/i;
const SEM_UNIT_VAL_RE = /^\s*(0?\.\d{2,4}|1\.0{2,4})\s*[*†‡a-z]*\s*$/i;
const SEM_ITEM_PREFIX_RE = /^([A-Za-z][A-Za-z_-]{0,11}?)\s*[-_.]?\s*\d{1,2}[a-z]?$/;
const EST_SE_DOC_CTX_RE =
  /(?:\bs\.e\.(?:m\.)?(?![a-z])|\bstandard\s+errors?\b|\bjackknife\b|±\s*s\.?e\.?(?![a-z]))/i;
const EST_NON_SE_LOCAL_CTX_RE =
  /(?:\bs\.d\.(?![a-z])|\bstandard\s+deviations?\b|\bmean\s*±\s*s\.?d\.?(?![a-z])|±\s*s\.?d\.?(?![a-z])|\b95%\s*ci\b|\bconfidence\s+interval\b|\binterquartile\b|\biqr\b)/i;
const EST_SE_Z_RE =
  /(?<![\d.])([+-−–]?\d+(?:\.\d+)?)\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?)\s*%?(?:(?!±|\+\/-)[^.;\n]){0,90}?\(\s*[Zz]\s*=\s*([+-−–]?\d+(?:\.\d+)?)\s*\)/g;
const TABLE_EST_HEAD_RE =
  /^(?:est(?:\.|imate)?|b|unstd\.?\s*b|unstandardized(?:\s+est(?:\.|imate)?)?|std\.?\s*(?:est(?:\.|imate)?|β|beta|all|yx)?|standardi[sz]ed(?:\s+est(?:\.|imate)?)?|coef(?:f(?:\.|icient)?)?|β|beta|loading|slope|γ|gamma|λ|lambda)$/i;
const TABLE_SE_HEAD_RE =
  /^(?:s\.?e\.?|std\.?\s*err(?:or|\.)?|standard\s+err(?:or)?)$/i;
const TABLE_RATIO_HEAD_RE =
  /^(?:est\.?\s*\/\s*s\.?e\.?|est\s*\/\s*se|b\s*\/\s*s\.?e\.?|z(?:[- ]?(?:val(?:ue)?|stat(?:istic)?|score|ratio))?|t(?:[- ]?(?:val(?:ue)?|stat(?:istic)?|ratio))?|c\.?r\.?|critical\s+ratio|wald\s*z)$/i;
const TABLE_EXPLICIT_RATIO_HEAD_RE =
  /^(?:est\.?\s*\/\s*s\.?e\.?|est\s*\/\s*se|b\s*\/\s*s\.?e\.?)$/i;
const TABLE_EST_SE_STOP_LINE_RE =
  /^(?:\(?\s*table\s+continues\s*\)?|note[.: ]|notes[.: ]|table\s+[a-z0-9]+|figure\s+[a-z0-9]+|\d{1,4})$/i;
const PROSE_WORD_NUM: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};
const PROSE_ARM_CLAUSE_SRC =
  "(\\d+(?:,\\d{3})*|zero|one|two|three|four|five|six|seven|eight|nine|ten)\\s*[(\\[]\\s*(<\\s*)?(\\d+(?:[·.]\\d+)?)\\s*%\\s*[)\\]]\\s*of\\s*(\\d+(?:,\\d{3})*)";
const PROSE_ARM_CLAUSE_RE = new RegExp(PROSE_ARM_CLAUSE_SRC, "gi");
const PROSE_TWO_ARM_P_RE = new RegExp(
  `\\b${PROSE_ARM_CLAUSE_SRC}[^.;\\n]{0,120}?\\b${PROSE_ARM_CLAUSE_SRC}[^.;\\n]{0,40}?[;,]\\s*[Pp](?:[-\\s]?value)?\\s*=\\s*(0[·.]\\d+|[·.]\\d+)`,
  "gi",
);
const PROSE_TWO_ARM_SKIP_CTX_RE =
  /\b(?:adjust\w*|multivari\w*|cox|hazard|log-?rank|kaplan|weighted|stratif\w*|cluster\w*|bonferroni|holm|fdr|q\s*=|mantel|cmh|mixed|gee|interaction|trend)\b/i;
const GRANTHAM_TABLE_RE = /\bgrantham\b/i;
const GRANTHAM_COL_RE =
  /^(?:grantham(?:\s*(?:score|distance|dist\.?|index|value))?|g\.?s\.?|score)$/i;
const GRANTHAM_AA_COL_RE =
  /^(?:aa|a\.a\.|amino\s*acid(?:s|\s*change|\s*sub\w*)?|substitution|change|variant|mutation)$/i;
const GRANTHAM_AA_PAIR_RE =
  /^([ACDEFGHIKLMNPQRSTVWY])\s*(?:\/|->|→|>)\s*([ACDEFGHIKLMNPQRSTVWY])$/;
const GRANTHAM_AA_POS_RE =
  /^(?:p\.)?([ACDEFGHIKLMNPQRSTVWY])\d{1,5}([ACDEFGHIKLMNPQRSTVWY])$/;

function splitDelimitedRow(line: string, mode: "tab" | "pipe" | "spaces"): string[] {
  if (mode === "tab") {
    return line.split("\t").map((c) => c.trim());
  }
  if (mode === "pipe") {
    const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
    return trimmed.split("|").map((c) => c.trim());
  }
  return line.trim().split(/\s{2,}/).map((c) => c.trim());
}

function isSeparatorRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^[:\-\s=_]*$/.test(c));
}

function tableNotes(lines: string[], start: number): string {
  const notes: string[] = [];
  for (const raw of lines.slice(start, start + 5)) {
    const line = raw.trim();
    if (!line && !notes.length) continue;
    if (!line || /^(?:table|figure|fig\.)\s+\S/i.test(line)) break;
    if (!notes.length && !/^(?:notes?\b|[*†‡])|\b(?:diagonal|triangles?)\b/i.test(line)) break;
    notes.push(line);
  }
  return notes.join(" ").slice(0, 600);
}

export function parseTablesFromText(text: string): ParsedTextTable[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const tables: ParsedTextTable[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i] ?? "";
    if (!raw.trim()) {
      i++;
      continue;
    }
    const mode: "tab" | "pipe" | "spaces" | null = raw.includes("\t")
      ? "tab"
      : raw.includes("|") && (raw.match(/\|/g)?.length ?? 0) >= 2
        ? "pipe"
        : /\S\s{2,}\S/.test(raw) && raw.trim().split(/\s{2,}/).length >= 3
          ? "spaces"
          : null;

    if (!mode) {
      i++;
      continue;
    }

    const start = i;
    const block: string[][] = [];
    while (i < lines.length) {
      const cur = lines[i] ?? "";
      if (!cur.trim()) break;
      const matchesMode =
        mode === "tab"
          ? cur.includes("\t")
          : mode === "pipe"
            ? cur.includes("|")
            : cur.trim().split(/\s{2,}/).length >= 2;
      if (!matchesMode) break;
      const cells = splitDelimitedRow(cur, mode);
      if (!isSeparatorRow(cells) && cells.length >= 2) {
        block.push(cells);
      }
      i++;
    }
    if (i === start) {
      i++;
      continue;
    }

    const headerRow = block[0];
    if (block.length >= 2 && headerRow && headerRow.length >= 3) {
      const captionLines: string[] = [];
      for (let k = Math.max(0, start - 2); k < start; k++) {
        const t = lines[k]?.trim();
        if (t) captionLines.push(t);
      }
      const notes = tableNotes(lines, i);
      tables.push({
        ...(notes ? { notes } : {}),
        id: `tbl-${tables.length + 1}`,
        caption: captionLines.join(" ").slice(0, 260),
        headers: headerRow,
        rows: block.slice(1),
      });
    }
  }

  return tables;
}

function cellPrefix(raw: string, delimiters: string[]): string {
  let out = raw;
  for (const delim of delimiters) {
    const idx = out.indexOf(delim);
    if (idx >= 0) out = out.slice(0, idx);
  }
  return out.trim();
}

function parseStrictNumber(raw: string): number | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/[*†‡§¶]+$/g, "")
    .trim();
  if (!cleaned || /^[.\-—–]+$/.test(cleaned)) return null;
  if (/^-?(?:\d+,\d{1,2}|0,\d{3})$/.test(cleaned)) return null;
  const noThousands = cleaned.replace(/(\d),(?=\d{3}(?:\b|\.))/g, "$1");
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(noThousands)) return null;
  const val = Number(noThousands);
  return Number.isFinite(val) ? val : null;
}

function parseFirstProbability(raw: string): { value: number; isPct: boolean } | null {
  const head = cellPrefix(raw, ["±", "(", "["]);
  if (!head || /^[.\-—–]+$/.test(head)) return null;
  const isPct = head.includes("%");
  const m = head.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*%?$/);
  if (!m?.[1]) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val)) return null;
  return { value: val, isPct };
}

function parseCiBounds(raw: string): [number, number] | null {
  const cleaned = raw.replace(/[−–—]/g, "-");
  const m = cleaned.match(
    /[[(]\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:to|,|;|\s-\s|-)\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[\])]/i,
  );
  if (m?.[1] && m[2]) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    if (Number.isFinite(lo) && Number.isFinite(hi)) return [lo, hi];
  }
  const bare = cleaned.match(
    /^\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:to|,|-)\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*$/i,
  );
  if (bare?.[1] && bare[2]) {
    const lo = Number(bare[1]);
    const hi = Number(bare[2]);
    if (Number.isFinite(lo) && Number.isFinite(hi)) return [lo, hi];
  }
  return null;
}

function parseTablePValue(
  raw: string,
): { op: "<" | "<=" | ">" | ">=" | "="; value: number } | null {
  const s = raw.trim().replace(/[*†‡§]+$/g, "").trim();
  if (!s || /^[.\-—–]+$/.test(s)) return null;
  if (/^ns$/i.test(s)) return { op: ">", value: 0.05 };
  const m = s.match(/^(<=|>=|<|>|=)?\s*(\d*(?:\.\d+)?(?:e[+-]?\d+)?)$/i);
  if (!m?.[2] || m[2] === ".") return null;
  const val = Number(m[2]);
  if (!Number.isFinite(val) || val < 0 || val > 1) return null;
  const op = (m[1] as "<" | "<=" | ">" | ">=" | "=" | undefined) ?? "=";
  return { op, value: val };
}

function parseArmSize(raw: string): number | null {
  const digits = raw.replace(/[, ]+/g, "").trim();
  if (!/^\d+$/.test(digits)) return null;
  const v = Number(digits);
  return v >= 5 && v <= 5_000_000 ? v : null;
}

const EVERYONE_HEADER_RE = /\b(?:overall|pooled|total|all|entire|whole|both|combined)\b/i;
const STANDALONE_POOLED_ARM_RE =
  /^\s*(?:overall|pooled(?:\s+cohort)?|total|all(?:\s+(?:patients|subjects|participants|cases|cohort))?|entire\s+cohort|whole\s+cohort)\b/i;
const LEADING_COUNT_CELL_RE = /^\s*(\d[\d,]*)\s*(?:\(|$)/;

function stripHeaderGroupN(head: string): string {
  return head.replace(N_GROUP_RE, "").replace(/^[\s()[\],;:]+|[\s()[\],;:]+$/g, "");
}

function escapeRegExpLiteral(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function pooledColumnAddsUp(
  rows: string[][],
  pooledIdx: number,
  colIndices: number[],
): boolean {
  let matched = 0;
  let total = 0;
  for (const row of rows) {
    let sum = 0;
    let pooledVal = 0;
    let allMatched = true;
    for (const c of colIndices) {
      const m = LEADING_COUNT_CELL_RE.exec(row[c] ?? "");
      if (!m?.[1]) {
        allMatched = false;
        break;
      }
      const val = Number(m[1].replace(/,/g, ""));
      if (!Number.isFinite(val)) {
        allMatched = false;
        break;
      }
      sum += val;
      if (c === pooledIdx) pooledVal = val;
    }
    if (!allMatched) continue;
    total++;
    const restSum = sum - pooledVal;
    if (Math.abs(pooledVal - restSum) <= Math.max(1, 0.05 * pooledVal)) {
      matched++;
    }
  }
  return total >= 2 && matched * 2 >= total;
}

function extractIndependentArms(
  headers: string[],
  rows: string[][] = [],
  statCol?: number,
  minSize = 15,
): Array<[number, number]> {
  const allCandidates: Array<[number, number]> = [];
  for (let idx = 0; idx < headers.length; idx++) {
    const h = headers[idx] ?? "";
    const matches = [...h.matchAll(N_GROUP_RE)];
    if (!matches.length) continue;
    const firstSize = matches[0]?.[1];
    if (matches.length !== 1 || !firstSize) return [];
    const size = parseArmSize(firstSize);
    if (size === null || size < minSize) return [];
    allCandidates.push([idx, size]);
  }
  if (allCandidates.length < 2) return [];

  let candidates =
    statCol !== undefined
      ? allCandidates.filter(([idx]) => idx < statCol)
      : allCandidates;
  if (candidates.length === 0) candidates = allCandidates;

  const statHeader = statCol !== undefined ? (headers[statCol] ?? "") : "";
  if (candidates.length > 2 && /\bvs\.?\b/i.test(statHeader)) {
    const statLabelBody = statHeader.replace(/^\s*p(?:[\s-]*val(?:ue)?)?\b/i, "");
    const named = candidates.filter(([idx]) => {
      const name = stripHeaderGroupN(headers[idx] ?? "");
      if (!name) return false;
      return new RegExp(`\\b${escapeRegExpLiteral(name)}\\b`, "i").test(statLabelBody);
    });
    if (named.length === 2) {
      candidates = named;
    }
  }

  if (candidates.length > 2) {
    const sumN = candidates.reduce((acc, [, n]) => acc + n, 0);
    const colIndices = candidates.map(([idx]) => idx);
    const pooledCols = candidates.filter(([idx, n]) => {
      if (!EVERYONE_HEADER_RE.test(headers[idx] ?? "")) return false;
      const restSum = sumN - n;
      if (Math.abs(n - restSum) > 0.05 * n) return false;
      return pooledColumnAddsUp(rows, idx, colIndices);
    });
    if (pooledCols.length === 1) {
      const dropIdx = pooledCols[0]?.[0];
      candidates = candidates.filter(([idx]) => idx !== dropIdx);
    }
  }

  if (candidates.length !== 2) return [];
  const firstCand = candidates[0];
  const secondCand = candidates[1];
  if (!firstCand || !secondCand) return [];
  const c1 = firstCand[0];
  const c2 = secondCand[0];
  const h1 = (headers[c1] ?? "").trim();
  const h2 = (headers[c2] ?? "").trim();

  if (STANDALONE_POOLED_ARM_RE.test(h1) || STANDALONE_POOLED_ARM_RE.test(h2)) {
    return [];
  }

  if (h1 === h2) {
    const spanned = rows.slice(0, 3).some((row) => {
      if (Math.max(c1, c2) >= row.length) return false;
      const v1 = (row[c1] ?? "").trim();
      const v2 = (row[c2] ?? "").trim();
      return v1 !== v2 && !/^\d/.test(v1);
    });
    if (spanned) return [];
  }

  return candidates;
}

function consistentPrintedPercent(count: number, size: number, printed: string): boolean {
  const dot = printed.indexOf(".");
  const places = dot === -1 ? 0 : printed.length - dot - 1;
  const scale = 10 ** places;
  const printedInt = Number(printed.replace(".", ""));
  if (!Number.isFinite(printedInt)) return false;
  return 2 * Math.abs(100 * count * scale - size * printedInt) <= size;
}

function isSpanningRow(row: string[]): boolean {
  const nonEmpty = new Set(row.map((c) => c.trim()).filter(Boolean));
  return nonEmpty.size <= 1;
}

function chi2PValue2x2(a: number, n1: number, b: number, n2: number, yates: boolean): number {
  const c = n1 - a;
  const d = n2 - b;
  const total = n1 + n2;
  const r1 = a + b;
  const r2 = c + d;
  const denom = n1 * n2 * r1 * r2;
  if (denom <= 0) return 1;
  let diff = Math.abs(a * d - b * c);
  if (yates) diff = Math.max(0, diff - total / 2);
  const chi2 = (total * diff * diff) / denom;
  return pFromChi2(chi2, 1);
}

function matGet(m: number[][], r: number, c: number): number {
  return m[r]?.[c] ?? 0;
}

function matSet(m: number[][], r: number, c: number, v: number): void {
  const row = m[r];
  if (row) row[c] = v;
}

function normalizeDiagProb(p: { value: number; isPct: boolean }): number {
  return p.isPct || p.value > 1.05 ? p.value / 100 : p.value;
}

export function scanBayesDiagnosticTables(tables: ParsedTextTable[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const AUC_RE = /\b(?:auc(?:[\s-]*roc)?|auroc|roc[\s-]*auc|c[\s-]*stat(?:istic)?)\b/i;
  const pats: Array<[string, RegExp]> = [
    ["sens", SENS_RE],
    ["spec", SPEC_RE],
    ["ppv", PPV_RE],
    ["npv", NPV_RE],
    ["acc", ACC_RE],
    ["lr_pos", LR_POS_RE],
    ["auc", AUC_RE],
  ];

  for (const tbl of tables) {
    const headerCandidates: Array<{ headers: string[]; startRow: number }> = [
      { headers: tbl.headers, startRow: 0 },
    ];
    if (tbl.rows[0]) {
      headerCandidates.push({ headers: tbl.rows[0], startRow: 1 });
    }
    let activeHeaders = tbl.headers;
    let startRow = 0;
    let colMap: Record<string, number> = {};
    for (const cand of headerCandidates) {
      const candidateMap: Record<string, number> = {};
      const counts: Record<string, number> = {};
      for (let idx = 0; idx < cand.headers.length; idx++) {
        const h = cand.headers[idx] ?? "";
        if (SKIP_DIAG_COL_RE.test(h)) continue;
        const matched = pats.filter(([, re]) => re.test(h)).map(([k]) => k);
        if (matched.length === 1 && matched[0]) {
          const k = matched[0];
          counts[k] = (counts[k] ?? 0) + 1;
          if (candidateMap[k] === undefined) candidateMap[k] = idx;
        }
      }
      for (const k of Object.keys(candidateMap)) {
        if (counts[k] !== 1) delete candidateMap[k];
      }
      if (candidateMap.sens !== undefined && candidateMap.spec !== undefined) {
        activeHeaders = cand.headers;
        startRow = cand.startRow;
        colMap = candidateMap;
        break;
      }
    }
    const hasHeterogeneityCol =
      tbl.headers.some((h) => /\bi\s*[²2]\b/i.test(h)) ||
      activeHeaders.some((h) => /\bi\s*[²2]\b/i.test(h));
    const tableDesc = `${tbl.caption} ${tbl.headers.join(" ")} ${activeHeaders.join(" ")}`;
    if (hasHeterogeneityCol || POOLED_DIAG_TABLE_RE.test(tableDesc)) {
      continue;
    }
    const isCvTable = CV_DIAG_TABLE_RE.test(tableDesc);
    if (colMap.sens === undefined || colMap.spec === undefined) continue;
    const accHeader = colMap.acc !== undefined ? (activeHeaders[colMap.acc] ?? "") : "";
    const isBalancedAccCol = BALANCED_ACC_HEAD_RE.test(accHeader);
    if (isCvTable && !isBalancedAccCol) continue;
    const hasBayes = colMap.ppv !== undefined && colMap.npv !== undefined;
    const hasAcc = colMap.acc !== undefined;
    const hasLr = colMap.lr_pos !== undefined;
    const hasAuc = colMap.auc !== undefined;
    if (!hasBayes && !hasAcc && !hasLr && !hasAuc) continue;

    for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || isSpanningRow(row)) continue;
      if (row.some((c) => SENS_RE.test(c)) && row.some((c) => SPEC_RE.test(c))) {
        const subMap: Record<string, number> = {};
        const subCounts: Record<string, number> = {};
        for (let idx = 0; idx < row.length; idx++) {
          const h = row[idx] ?? "";
          if (SKIP_DIAG_COL_RE.test(h)) continue;
          const matched = pats.filter(([, re]) => re.test(h)).map(([k]) => k);
          if (matched.length === 1 && matched[0]) {
            const k = matched[0];
            subCounts[k] = (subCounts[k] ?? 0) + 1;
            if (subMap[k] === undefined) subMap[k] = idx;
          }
        }
        for (const k of Object.keys(subMap)) {
          if (subCounts[k] !== 1) delete subMap[k];
        }
        if (subMap.sens !== undefined && subMap.spec !== undefined) {
          colMap = subMap;
          activeHeaders = row;
          continue;
        }
      }
      const curSensCol = colMap.sens;
      const curSpecCol = colMap.spec;
      if (curSensCol === undefined || curSpecCol === undefined) continue;
      const curAccHeader = colMap.acc !== undefined ? (activeHeaders[colMap.acc] ?? "") : "";
      const curIsBalancedAccCol = BALANCED_ACC_HEAD_RE.test(curAccHeader);
      const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 60);

      const rawProbs: Record<string, { value: number; isPct: boolean }> = {};
      for (const k of ["sens", "spec", "ppv", "npv", "acc", "auc"]) {
        const c = colMap[k];
        if (c !== undefined && c < row.length) {
          const parsed = parseFirstProbability(row[c] ?? "");
          if (parsed) rawProbs[k] = parsed;
        }
      }
      if (!rawProbs.sens || !rawProbs.spec) continue;
      const allVals = Object.values(rawProbs).map((x) => x.value);
      const maxV = Math.max(...allVals);
      const minV = Math.min(...allVals);
      if (minV < 0 || maxV > 100.5) continue;
      const isPct = Object.values(rawProbs).some((x) => x.isPct) || maxV > 1.05;
      const scale = isPct ? 100 : 1;
      const unit = isPct ? "%" : "";

      const sens = normalizeDiagProb(rawProbs.sens);
      const spec = normalizeDiagProb(rawProbs.spec);
      if (sens <= 0.05 || spec <= 0.05) continue;

      if (curIsBalancedAccCol && rawProbs.acc) {
        const acc = normalizeDiagProb(rawProbs.acc);
        const expectedBal = (sens + spec) / 2;
        const balGap = Math.abs(acc - expectedBal);
        if (balGap > 0.015) {
          const lo = Math.min(sens, spec);
          const hi = Math.max(sens, spec);
          const outsideRange = acc > hi + 0.015 || acc < lo - 0.015;
          findings.push({
            id: `clin-bal-acc-${tbl.id}-${rIdx}`,
            detector: "clinical_bayes",
            label: "Balanced accuracy inconsistent with (Sens + Spec) / 2",
            severity: balGap >= 0.02 || outsideRange ? "CRITICAL" : "HIGH",
            excerpt: `${rowLabel}: Sens=${(sens * scale).toFixed(2)}${unit}, Spec=${(spec * scale).toFixed(2)}${unit}, BalAcc=${(acc * scale).toFixed(2)}${unit}`,
            reported: `Balanced accuracy = ${(acc * scale).toFixed(2)}${unit}`,
            computed: `(Sens + Spec) / 2 = ${(expectedBal * scale).toFixed(2)}${unit} (Δ ${(balGap * 100).toFixed(2)} pp)`,
            explanation: `Binary balanced accuracy equals (Sensitivity + Specificity) / 2 = ${(expectedBal * scale).toFixed(2)}${unit}, which differs from printed ${(acc * scale).toFixed(2)}${unit} by ${(balGap * 100).toFixed(2)} percentage points (exceeding rounding tolerance).`,
            assumption:
              "Applies to binary balanced accuracy defined as (Sensitivity + Specificity) / 2 on the same evaluation set.",
            ...(outsideRange
              ? {
                  proof: {
                    method: "accuracyRange" as const,
                    inputs: [
                      Number((sens * scale).toFixed(2)),
                      Number((spec * scale).toFixed(2)),
                      2,
                    ],
                    reported: (acc * scale).toFixed(2),
                    operator: "=" as const,
                  },
                }
              : {}),
          });
        }
      }
      if (isCvTable) continue;

      if (sens === 1 && rawProbs.npv) {
        const npv = rawProbs.npv.value / scale;
        if (npv < 0.985) {
          const gapPp = (1 - npv) * 100;
          findings.push({
            id: `clin-zero-fn-${tbl.id}-${rIdx}`,
            detector: "clinical_bayes",
            label: "100% sensitivity with <100% NPV (zero-FN identity check)",
            severity: "MEDIUM",
            excerpt: `${rowLabel}: Sens=${(sens * scale).toFixed(1)}${unit}, Spec=${(spec * scale).toFixed(1)}${unit}, NPV=${(npv * scale).toFixed(1)}${unit}`,
            reported: `NPV = ${(npv * scale).toFixed(1)}${unit}`,
            computed: `100% (Sens = 100% implies FN = 0)`,
            explanation: `If exact, sensitivity of 100% implies zero false negatives (FN = 0), which forces NPV = TN / (TN + 0) = 100.0% whenever TN > 0 (Spec > 0), contradicting printed NPV = ${(npv * scale).toFixed(1)}${unit} (−${gapPp.toFixed(1)} pp). Check the counts first. Rounding can display 100% despite errors.`,
            assumption:
              "Applies when Sensitivity, Specificity, and NPV come from the same 2×2 confusion matrix.",
          });
        }
      }

      if (spec === 1 && rawProbs.ppv) {
        const ppv = rawProbs.ppv.value / scale;
        if (ppv < 0.985) {
          const gapPp = (1 - ppv) * 100;
          findings.push({
            id: `clin-zero-fp-${tbl.id}-${rIdx}`,
            detector: "clinical_bayes",
            label: "100% specificity with <100% PPV (zero-FP identity check)",
            severity: "MEDIUM",
            excerpt: `${rowLabel}: Sens=${(sens * scale).toFixed(1)}${unit}, Spec=${(spec * scale).toFixed(1)}${unit}, PPV=${(ppv * scale).toFixed(1)}${unit}`,
            reported: `PPV = ${(ppv * scale).toFixed(1)}${unit}`,
            computed: `100% (Spec = 100% implies FP = 0)`,
            explanation: `If exact, specificity of 100% implies zero false positives (FP = 0), which forces PPV = TP / (TP + 0) = 100.0% whenever TP > 0 (Sens > 0), contradicting printed PPV = ${(ppv * scale).toFixed(1)}${unit} (−${gapPp.toFixed(1)} pp). Check the counts first. Rounding can display 100% despite errors.`,
            assumption:
              "Applies when Sensitivity, Specificity, and PPV come from the same 2×2 confusion matrix.",
          });
        }
      }

      if (rawProbs.acc && !curIsBalancedAccCol) {
        const acc = normalizeDiagProb(rawProbs.acc);
        const lo = Math.min(sens, spec);
        const hi = Math.max(sens, spec);
        if (acc > hi + 0.015 || acc < lo - 0.015) {
          findings.push({
            id: `clin-acc-${tbl.id}-${rIdx}`,
            detector: "clinical_bayes",
            label: "Table diagnostic accuracy outside [Sens, Spec]",
            severity: "CRITICAL",
            excerpt: `${rowLabel}: Sens=${(sens * scale).toFixed(2)}${unit}, Spec=${(spec * scale).toFixed(2)}${unit}, Acc=${(acc * scale).toFixed(2)}${unit}`,
            reported: `${(acc * scale).toFixed(2)}${unit}`,
            computed: `[${(lo * scale).toFixed(2)}${unit}, ${(hi * scale).toFixed(2)}${unit}]`,
            explanation: `On any single binary confusion matrix, accuracy is a convex combination of sensitivity and specificity and cannot lie outside [${(lo * scale).toFixed(2)}${unit}, ${(hi * scale).toFixed(2)}${unit}].`,
            assumption:
              "Applies when Sensitivity, Specificity, and Accuracy come from the same cohort and threshold.",
            proof: {
              method: "accuracyRange",
              inputs: [
                Number((sens * scale).toFixed(2)),
                Number((spec * scale).toFixed(2)),
                2,
              ],
              reported: (acc * scale).toFixed(2),
              operator: "=",
            },
          });
        }
      }

      if (rawProbs.auc) {
        const aucVal = normalizeDiagProb(rawProbs.auc);
        const rectLo = sens * spec;
        const rectHi = 1 - (1 - sens) * (1 - spec);
        const balAcc = (sens + spec) / 2;
        if (aucVal > 0 && aucVal <= 1) {
          if (aucVal < rectLo - 0.015) {
            const gap = rectLo - aucVal;
            findings.push({
              id: `clin-auc-rect-${tbl.id}-${rIdx}`,
              detector: "clinical_bayes",
              label: "Table AUC-ROC below unconditional monotonic ROC lower bound (Sens × Spec)",
              severity: "CRITICAL",
              excerpt: `${rowLabel}: Sens=${(sens * scale).toFixed(2)}${unit}, Spec=${(spec * scale).toFixed(2)}${unit}, AUC-ROC=${aucVal.toFixed(3)}`,
              reported: `AUC-ROC = ${aucVal.toFixed(3)}`,
              computed: `≥ ${rectLo.toFixed(3)} (exact monotonic lower bound = Sens × Spec; concave bound = ${balAcc.toFixed(3)})`,
              explanation: `Even for an arbitrary non-concave monotonic ROC curve passing through (1 − Spec, Sens), the inscribed rectangle encloses area Sens × Spec = ${rectLo.toFixed(3)}, exceeding printed AUC-ROC (${aucVal.toFixed(3)}) by ${gap.toFixed(3)}. This indicates a swapped 1 − Specificity column, mismatched threshold/cohort, or table error.`,
              assumption:
                "Applies to any monotonic ROC curve containing the printed (1 − Spec, Sens) operating point on the same evaluation cohort.",
            });
          } else if (aucVal > rectHi + 0.015) {
            const gap = aucVal - rectHi;
            findings.push({
              id: `clin-auc-hi-${tbl.id}-${rIdx}`,
              detector: "clinical_bayes",
              label: "Table AUC-ROC exceeds unconditional monotonic ROC upper bound",
              severity: "CRITICAL",
              excerpt: `${rowLabel}: Sens=${(sens * scale).toFixed(2)}${unit}, Spec=${(spec * scale).toFixed(2)}${unit}, AUC-ROC=${aucVal.toFixed(3)}`,
              reported: `AUC-ROC = ${aucVal.toFixed(3)}`,
              computed: `≤ ${rectHi.toFixed(3)} (exact monotonic upper bound = 1 − (1 − Sens)(1 − Spec))`,
              explanation: `Any monotonic ROC curve passing through (1 − Spec, Sens) has area at most 1 − (1 − Sens)(1 − Spec) = ${rectHi.toFixed(3)}, which is exceeded by printed AUC-ROC (${aucVal.toFixed(3)}) by ${gap.toFixed(3)}.`,
              assumption:
                "Applies to any monotonic ROC curve containing the printed (1 − Spec, Sens) operating point on the same evaluation cohort.",
            });
          } else if (balAcc >= 0.6 && aucVal > 0.56 && aucVal < balAcc - 0.025) {
            const gap = balAcc - aucVal;
            findings.push({
              id: `clin-auc-bal-${tbl.id}-${rIdx}`,
              detector: "clinical_bayes",
              label: "Table AUC-ROC substantially below concave balanced-accuracy ROC bound",
              severity: "MEDIUM",
              excerpt: `${rowLabel}: Sens=${(sens * scale).toFixed(2)}${unit}, Spec=${(spec * scale).toFixed(2)}${unit}, AUC-ROC=${aucVal.toFixed(3)}`,
              reported: `AUC-ROC = ${aucVal.toFixed(3)}`,
              computed: `≥ ${balAcc.toFixed(3)} (concave bound = (Sens+Spec)/2; monotonic floor = ${rectLo.toFixed(3)})`,
              explanation: `A concave/proper ROC curve passing through (1 − Spec, Sens) encloses at least (Sens + Spec)/2 = ${balAcc.toFixed(3)}, exceeding printed AUC-ROC (${aucVal.toFixed(3)}) by ${gap.toFixed(3)}. Inspect the published ROC plot to confirm whether the empirical curve is strongly non-concave or whether Sens/Spec came from a different cohort/column.`,
              assumption:
                "Applies to a proper/concave ROC curve; non-concave empirical ROC curves dipping below the diagonal can legitimately satisfy Sens × Spec ≤ AUC < (Sens + Spec)/2.",
            });
          }
        }
      }

      if (rawProbs.ppv && rawProbs.npv && sens < 0.999 && spec < 0.999) {
        const ppv = normalizeDiagProb(rawProbs.ppv);
        const npv = normalizeDiagProb(rawProbs.npv);
        if (ppv > 0.02 && ppv < 0.98 && npv > 0.02 && npv < 0.98) {
          const d1 = sens * (1 - ppv) + ppv * (1 - spec);
          const d2 = spec * (1 - npv) + npv * (1 - sens);
          if (d1 > 1e-6 && d2 > 1e-6) {
            const piPpv = (ppv * (1 - spec)) / d1;
            const piNpv = (spec * (1 - npv)) / d2;
            const gapPp = Math.abs(piPpv - piNpv) * 100;
            if (gapPp > 12) {
              const proof: Proof = {
                method: "npv",
                inputs: [
                  Number(sens.toFixed(4)),
                  Number(spec.toFixed(4)),
                  Number(piPpv.toFixed(4)),
                ],
                reported: npv.toFixed(4),
                operator: "=",
              };
              findings.push({
                id: `clin-bayes-${tbl.id}-${rIdx}`,
                detector: "clinical_bayes",
                label: "Bayes PPV/NPV implied prevalence contradiction",
                severity: gapPp >= 25 ? "CRITICAL" : "HIGH",
                excerpt: `${rowLabel}: Sens=${(sens * scale).toFixed(2)}${unit}, Spec=${(spec * scale).toFixed(2)}${unit}, PPV=${(ppv * scale).toFixed(2)}${unit}, NPV=${(npv * scale).toFixed(2)}${unit}`,
                reported: `PPV → ${(piPpv * 100).toFixed(1)}% prev vs NPV → ${(piNpv * 100).toFixed(1)}% prev`,
                computed: `${gapPp.toFixed(1)} pp gap (must match on one cohort)`,
                explanation: `Inverting Bayes' theorem gives implied disease prevalence ${(piPpv * 100).toFixed(1)}% from PPV but ${(piNpv * 100).toFixed(1)}% from NPV (${gapPp.toFixed(1)} percentage points apart). No single 2×2 confusion matrix can yield all four printed values.`,
                assumption:
                  "Assumes Sens, Spec, PPV, and NPV come from one test cohort without post-hoc prevalence reweighting.",
                proof,
              });
            }
          }
        }
      }

      if (colMap.lr_pos !== undefined && colMap.lr_pos < row.length && spec < 0.99) {
        const lrParsed = parseFirstProbability(row[colMap.lr_pos] ?? "");
        if (lrParsed && lrParsed.value > 0.1) {
          const reqLr = sens / (1 - spec);
          const sensRaw = cellPrefix(row[curSensCol] ?? "", ["±", "(", "["]).replace(/%$/, "");
          const specRaw = cellPrefix(row[curSpecCol] ?? "", ["±", "(", "["]).replace(/%$/, "");
          const hS = roundingHalfStep(sensRaw) / scale;
          const hP = roundingHalfStep(specRaw) / scale;
          const lrLo = Math.max(1e-6, sens - hS) / Math.max(1e-6, 1 - Math.max(0, spec - hP));
          const lrHi = Math.min(1, sens + hS) / Math.max(1e-6, 1 - Math.min(0.9999, spec + hP));
          const outsideRound =
            lrParsed.value < lrLo * 0.96 || lrParsed.value > lrHi * 1.04;
          const isPooledStudyRow = /\bn\s*=\s*\d+/i.test(rowLabel);
          const ratio = Math.max(lrParsed.value / reqLr, reqLr / lrParsed.value);
          const triggersLr = isPooledStudyRow
            ? ratio > 1.8 && Math.abs(lrParsed.value - reqLr) > 0.8
            : outsideRound && ratio > 1.12 && Math.abs(lrParsed.value - reqLr) > 0.3;
          if (triggersLr) {
            findings.push({
              id: `clin-lrp-${tbl.id}-${rIdx}`,
              detector: "clinical_bayes",
              label: "Positive likelihood ratio inconsistent with Sens/(1−Spec)",
              severity: ratio >= 4 ? "CRITICAL" : "HIGH",
              excerpt: `${rowLabel}: Sens=${(sens * scale).toFixed(2)}${unit}, Spec=${(spec * scale).toFixed(2)}${unit}, LR+=${lrParsed.value}`,
              reported: `LR+ = ${lrParsed.value}`,
              computed: `Sens / (1 − Spec) = ${reqLr.toFixed(2)}`,
              explanation: `Positive likelihood ratio equals Sensitivity / (1 − Specificity) = ${reqLr.toFixed(2)}, differing by ${ratio.toFixed(2)}× from printed ${lrParsed.value}.`,
              assumption:
                "Verify whether LR+ was pooled separately in a bivariate meta-analysis rather than derived from printed Sens/Spec.",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanCiPContradictions(tables: ParsedTextTable[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];

  for (const tbl of tables) {
    if (VE_HINT_RE.test(tbl.caption) || tbl.headers.some((h) => VE_HINT_RE.test(h))) {
      continue;
    }
    const SKIP_RATIO_P_HEAD_RE =
      /\b(?:overall|trend|global|interaction|heterogeneity|adjusted|fdr|bonferroni|holm|q-?value)\b/i;
    const pCols = new Set(
      tbl.headers
        .map((h, i) =>
          P_HEAD_RE.test(h) && !CI_HEAD_RE.test(h) && !SKIP_RATIO_P_HEAD_RE.test(h) ? i : -1,
        )
        .filter((i) => i >= 0),
    );

    const pairs: Array<[number, number | null, number | null]> = [];
    for (let i = 0; i < tbl.headers.length; i++) {
      const h = tbl.headers[i] ?? "";
      if (VE_HINT_RE.test(h) || /90%|99%|97\.5%/.test(h)) continue;
      if (RATIO_HEAD_RE.test(h) && CI_HEAD_RE.test(h)) {
        const pCol = pCols.has(i + 1) ? i + 1 : null;
        pairs.push([i, null, pCol]);
      } else if (RATIO_HEAD_RE.test(h) && !CI_HEAD_RE.test(h)) {
        const nextH = tbl.headers[i + 1] ?? "";
        if (
          i + 1 < tbl.headers.length &&
          !RATIO_HEAD_RE.test(nextH) &&
          CI_HEAD_RE.test(nextH) &&
          !/90%|99%|97\.5%/.test(nextH)
        ) {
          const pCol = pCols.has(i + 2) ? i + 2 : null;
          pairs.push([i, i + 1, pCol]);
        }
      }
    }
    if (!pairs.length) continue;

    const headerBlob = tbl.headers.join(" ").toLowerCase();
    const allowPCheck = !(
      /90%|99%|bonferroni/i.test(tbl.caption) ||
      /adjusted\s*p|fdr|q-?value|bonferroni|holm/i.test(headerBlob)
    );

    for (const [estCol, ciCol, pCol] of pairs) {
      for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row?.length || F_TEST_ROW.test(row[0] ?? "") || isSpanningRow(row)) continue;
        if (estCol >= row.length) continue;
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 60);

        let est: number | null = null;
        let ci: [number, number] | null = null;
        if (ciCol === null) {
          const cell = (row[estCol] ?? "").trim();
          ci = parseCiBounds(cell);
          est = parseStrictNumber(cellPrefix(cell, ["(", "["]));
        } else {
          if (ciCol >= row.length) continue;
          est = parseStrictNumber(row[estCol] ?? "");
          const ciTxt = (row[ciCol] ?? "").trim();
          if (/^[+-]?(?:\d|\.\d).*?[([]/.test(ciTxt)) continue;
          ci = parseCiBounds(ciTxt);
        }
        if (est === null || !ci) continue;
        const [lo, hi] = ci;
        if (est <= 0 || lo <= 0 || hi <= lo || est > 50 || hi > 200) continue;

        if (est < lo * 0.96 || est > hi * 1.04) {
          findings.push({
            id: `clin-ratio-ci-${tbl.id}-${estCol}-${rIdx}`,
            detector: "clinical_ci_p",
            label: "Table ratio outside its own 95% CI",
            severity: "CRITICAL",
            excerpt: `${rowLabel}: ${est} (${lo}–${hi})`,
            reported: `${est} (95% CI ${lo}–${hi})`,
            computed: `Must sit in [${lo}, ${hi}]`,
            explanation: `Reported point estimate (${est}) lies strictly outside its own printed 95% confidence interval [${lo}, ${hi}].`,
            assumption:
              "Confirm the CI column belongs to the same regression model and is not shifted across columns.",
            proof: {
              method: "ciBound",
              inputs: [lo, hi],
              reported: String(est),
              operator: "=",
            },
          });
          continue;
        }

        const isMetaOrHetTbl =
          /\b(?:meta[- ]?analys\w*|heterogeneity|number\s+of\s+studies)\b/i.test(
            `${tbl.caption} ${tbl.headers.join(" ")}`,
          );
        const NON_ARM_ZERO_HEAD_RE =
          /\b(?:heterogeneity|i\s*[²2]|p[- ]?val|studies|study|df|rank|score|stage|grade|model|fmi|riv|rvi|re|se|sd|beta|wald|vif|aic|bic|r[²2]|auc|icc|kappa|missing)\b|^[βztf]$/i;
        const isContRow = /\b(?:median|iqr|mean|sd|age|bmi|score|rate)\b|±/i.test(rowLabel);
        const hasZeroArm =
          !isMetaOrHetTbl &&
          !isContRow &&
          row.some((c, ciIdx) => {
            if (ciIdx === 0 || ciIdx === estCol || ciIdx === ciCol || ciIdx === pCol) return false;
            if (NON_ARM_ZERO_HEAD_RE.test((tbl.headers[ciIdx] ?? "").trim())) return false;
            return /^0(?:\s*\(\s*0(?:\.0+)?%?\s*\))?$/.test(c.trim());
          });
        const hasPosArm =
          !isMetaOrHetTbl &&
          !isContRow &&
          row.some((c, ciIdx) => {
            if (ciIdx === 0 || ciIdx === estCol || ciIdx === ciCol || ciIdx === pCol) return false;
            if (NON_ARM_ZERO_HEAD_RE.test((tbl.headers[ciIdx] ?? "").trim())) return false;
            const cm = c.trim().match(/^(\d+)(?:\s*\(\s*\d+(?:\.\d+)?%?\s*\))?$/);
            return Boolean(cm?.[1] && Number(cm[1]) >= 1);
          });
        if (hasZeroArm && hasPosArm && (lo > 1.02 || hi < 0.98) && hi / lo < 3.5) {
          findings.push({
            id: `clin-zero-arm-hr-${tbl.id}-${estCol}-${rIdx}`,
            detector: "clinical_ci_p",
            label: "Zero-event arm paired with narrow finite HR/OR excluding 1.0",
            severity: "CRITICAL",
            excerpt: `${rowLabel}: ${est} (${lo}–${hi}) with 0 events in one arm`,
            reported: `${est} (95% CI ${lo}–${hi})`,
            computed: "Unadjusted HR/OR is 0 or ∞ when one arm has 0 events",
            explanation: `One comparison arm reports 0 events, yet the row prints a narrow finite ratio (${est}, 95% CI ${lo}–${hi}) strictly excluding 1.0 (incompatible with Cox/logistic MLE or wide Haldane–Anscombe +0.5 continuity CIs; check for SPSS wrong-axis conditional ratios).`,
            assumption:
              "Applies when the zero-count cell is one of the two arms compared by the printed ratio.",
          });
        }

        if (allowPCheck && pCol !== null && pCol < row.length) {
          const pv = parseTablePValue(row[pCol] ?? "");
          if (!pv) continue;
          const seLog = (Math.log(hi) - Math.log(lo)) / (2 * 1.959964);
          if (seLog <= 0.005) continue;
          const zImp = Math.abs(Math.log(est)) / seLog;
          const pImp = pFromZ(zImp);
          const crossesOne = lo < 0.96 && hi > 1.04;
          const farFromOne = (lo > 1.08 || hi < 0.92) && pImp < 0.002;

          if (
            crossesOne &&
            pImp > 0.25 &&
            (pv.op === "<" || pv.op === "<=" || pv.op === "=") &&
            pv.value <= 0.01
          ) {
            findings.push({
              id: `clin-cip-null-${tbl.id}-${estCol}-${rIdx}`,
              detector: "clinical_ci_p",
              label: "Null 95% CI paired with strongly significant p-value",
              severity: "CRITICAL",
              excerpt: `${rowLabel}: ${est} (${lo}–${hi}), p ${pv.op} ${pv.value}`,
              reported: `p ${pv.op} ${pv.value}`,
              computed: `CI implies p ≈ ${pImp.toFixed(4)}`,
              explanation: `The 95% CI [${lo}, ${hi}] broadly straddles the null value 1.0 (Wald-implied p ≈ ${pImp.toFixed(4)}), contradicting printed p ${pv.op} ${pv.value}.`,
              assumption:
                "Verify whether the p-value comes from a global/likelihood-ratio/trend test across multiple categories rather than this single contrast.",
            });
          } else if (
            farFromOne &&
            (pv.op === "=" || pv.op === ">" || pv.op === ">=") &&
            pv.value >= 0.2
          ) {
            findings.push({
              id: `clin-cip-sig-${tbl.id}-${estCol}-${rIdx}`,
              detector: "clinical_ci_p",
              label: "Strong 95% CI paired with non-significant p-value",
              severity: "HIGH",
              excerpt: `${rowLabel}: ${est} (${lo}–${hi}), p ${pv.op} ${pv.value}`,
              reported: `p ${pv.op} ${pv.value}`,
              computed: `CI implies p ≈ ${pImp.toExponential(2)}`,
              explanation: `The 95% CI [${lo}, ${hi}] excludes 1.0 by a wide margin (Wald-implied p ≈ ${pImp.toExponential(2)}), contradicting printed p ${pv.op} ${pv.value}.`,
              assumption:
                "Check whether p-values were multiplicity-adjusted (Bonferroni/FDR) or belong to an interaction/global test.",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanRct2x2Tables(tables: ParsedTextTable[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];

  for (const tbl of tables) {
    const pCandidates = tbl.headers
      .map((h, i) => (P_HEAD_RE.test(h) && !/\bn\s*=\s*\d/i.test(h) ? i : -1))
      .filter((i) => i >= 0);
    const firstPCol = pCandidates[0];
    const arms = extractIndependentArms(tbl.headers, tbl.rows, firstPCol);
    const arm1 = arms[0];
    const arm2 = arms[1];
    if (!arm1 || !arm2) continue;
    const [c1, n1] = arm1;
    const [c2, n2] = arm2;

    const hasArmAfterFirstP =
      firstPCol !== undefined &&
      tbl.headers.some((h, i) => i > firstPCol && /\bn\s*=\s*\d/i.test(h));
    const firstPNamesPair =
      firstPCol !== undefined && /\bvs\.?\b/i.test(tbl.headers[firstPCol] ?? "");
    const allowFirstP =
      firstPCol !== undefined &&
      (pCandidates.length === 1 || hasArmAfterFirstP || firstPNamesPair);

    const contextBlob = `${tbl.caption} ${tbl.headers[c1] ?? ""} ${tbl.headers[c2] ?? ""}`.toLowerCase();
    const skipContext =
      /\b(?:before|after|baseline|follow-?up|paired|adjusted|weighted|nhanes|propensity|log-?rank|kaplan|hazard|cox|mcnemar|trend|p\s+for\s+trend)\b/i.test(
        contextBlob,
      );

    if (
      !skipContext &&
      allowFirstP &&
      firstPCol !== undefined &&
      !/\b(?:adjusted|interaction|trend|stratified|multivariable|weighted|global|omnibus)\b/i.test(
        tbl.headers[firstPCol] ?? "",
      )
    ) {
      const pCol = firstPCol;
      const parsedRows: Array<{
        rIdx: number;
        rowLabel: string;
        a: number;
        b: number;
        pct1: string;
        pct2: string;
        pv: { op: "<" | "<=" | ">" | ">=" | "="; value: number };
        pFisher: number;
        pPearson: number;
        pYates: number;
        pMin: number;
        pMax: number;
      }> = [];
      let siblingUnadjustedMatches = 0;

      for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || Math.max(c1, c2, pCol) >= row.length || isSpanningRow(row)) continue;
        const m1 = COUNT_PCT_CELL_RE.exec((row[c1] ?? "").trim());
        const m2 = COUNT_PCT_CELL_RE.exec((row[c2] ?? "").trim());
        const pv = parseTablePValue(row[pCol] ?? "");
        if (!m1?.[1] || !m1[2] || !m2?.[1] || !m2[2] || !pv) continue;

        const prevRow = tbl.rows[rIdx - 1];
        const nextRow = tbl.rows[rIdx + 1];
        const isMultiCatSibling = (sib: string[] | undefined): boolean => {
          if (!sib || Math.max(c1, c2, pCol) >= sib.length || isSpanningRow(sib)) return false;
          const pTxt = (sib[pCol] ?? "").trim();
          if (pTxt && !/^[-—–]+$/.test(pTxt)) return false;
          return (
            COUNT_PCT_CELL_RE.test((sib[c1] ?? "").trim()) &&
            COUNT_PCT_CELL_RE.test((sib[c2] ?? "").trim())
          );
        };
        if (isMultiCatSibling(prevRow) || isMultiCatSibling(nextRow)) continue;

        const hasPairedMeanSd =
          c1 + 1 < row.length &&
          c2 + 1 < row.length &&
          c1 + 1 !== c2 &&
          MEAN_SPREAD_CELL_RE.test((row[c1 + 1] ?? "").trim()) &&
          MEAN_SPREAD_CELL_RE.test((row[c2 + 1] ?? "").trim());
        if (hasPairedMeanSd) continue;

        const a = Number(m1[1].replace(/,/g, ""));
        const b = Number(m2[1].replace(/,/g, ""));
        if (a < 0 || b < 0 || a > n1 || b > n2) continue;
        if (!consistentPrintedPercent(a, n1, m1[2]) || !consistentPrintedPercent(b, n2, m2[2])) {
          continue;
        }
        if (Math.min(a + b, n1 - a + (n2 - b)) === 0) continue;

        const pFisher = pFromFisher2x2(a, n1, b, n2);
        const pPearson = chi2PValue2x2(a, n1, b, n2, false);
        const pYates = chi2PValue2x2(a, n1, b, n2, true);
        if (!Number.isFinite(pFisher)) continue;
        const pMin = Math.min(pFisher, pPearson, pYates);
        const pMax = Math.max(pFisher, pPearson, pYates);
        if (
          pv.op === "=" &&
          (Math.abs(pv.value - pPearson) <= 0.015 || Math.abs(pv.value - pFisher) <= 0.015)
        ) {
          siblingUnadjustedMatches++;
        }
        parsedRows.push({
          rIdx,
          rowLabel: (row[0] || `Row ${rIdx + 1}`).slice(0, 60),
          a,
          b,
          pct1: m1[2],
          pct2: m2[2],
          pv,
          pFisher,
          pPearson,
          pYates,
          pMin,
          pMax,
        });
      }

      for (const item of parsedRows) {
        const { rIdx, rowLabel, a, b, pct1, pct2, pv, pFisher, pPearson, pYates, pMin, pMax } =
          item;
        const extremeFalseSig =
          (pv.op === "<" || pv.op === "<=" || pv.op === "=") &&
          pv.value <= 0.01 &&
          pMin > 0.25;
        const calibratedFalseSig =
          siblingUnadjustedMatches >= 1 &&
          (pv.op === "<" || pv.op === "<=" || pv.op === "=") &&
          pv.value <= 0.045 &&
          pMin >= 0.12 &&
          pMin / Math.max(pv.value, 1e-6) >= 3.5;
        const extremeHiddenSig =
          (pv.op === "=" || pv.op === ">" || pv.op === ">=") &&
          pv.value >= 0.25 &&
          pMax < 0.002;
        const calibratedHiddenSig =
          siblingUnadjustedMatches >= 1 &&
          (pv.op === "=" || pv.op === ">" || pv.op === ">=") &&
          pv.value >= 0.1 &&
          pPearson <= 0.04 &&
          pMax <= 0.06 &&
          pv.value / Math.max(pPearson, 1e-6) >= 2.5;

        if (extremeFalseSig || calibratedFalseSig) {
          findings.push({
            id: `clin-2x2-fp-${tbl.id}-${rIdx}`,
            detector: "clinical_rct_2x2",
            label: "2×2 event counts contradict significant p-value",
            severity: "CRITICAL",
            excerpt: `${rowLabel}: ${a}/${n1} (${pct1}%) vs ${b}/${n2} (${pct2}%), p ${pv.op} ${pv.value}`,
            reported: `p ${pv.op} ${pv.value}`,
            computed: `Fisher p = ${pFisher.toFixed(4)} (χ² p = ${pPearson.toFixed(4)})`,
            explanation: `From the printed 2×2 counts (${a}/${n1} vs ${b}/${n2}), exact Fisher (p = ${pFisher.toFixed(4)}), Pearson χ² (p = ${pPearson.toFixed(4)}), and Yates χ² (p = ${pYates.toFixed(4)}) are non-significant, contradicting printed p ${pv.op} ${pv.value}.`,
            assumption:
              "Assumes an unadjusted two-arm comparison of independent binary outcomes using the stated arm denominators.",
            proof: {
              method: "fisher2x2",
              inputs: [a, n1, b, n2],
              reported: String(pv.value),
              operator: pv.op,
            },
          });
        } else if (extremeHiddenSig || calibratedHiddenSig) {
          findings.push({
            id: `clin-2x2-fn-${tbl.id}-${rIdx}`,
            detector: "clinical_rct_2x2",
            label: "2×2 event counts contradict non-significant p-value",
            severity: "HIGH",
            excerpt: `${rowLabel}: ${a}/${n1} (${pct1}%) vs ${b}/${n2} (${pct2}%), p ${pv.op} ${pv.value}`,
            reported: `p ${pv.op} ${pv.value}`,
            computed:
              pFisher < 0.001
                ? `Fisher p = ${pFisher.toExponential(2)}`
                : `χ² p = ${pPearson.toFixed(4)} (Fisher p = ${pFisher.toFixed(4)})`,
            explanation: `Printed 2×2 counts (${a}/${n1} vs ${b}/${n2}) yield Pearson χ² p = ${pPearson.toFixed(4)} and Fisher p = ${pFisher.toFixed(4)}, contradicting printed p ${pv.op} ${pv.value}.`,
            assumption:
              "Verify whether the p-value belongs to a different column, adjusted model, or phase-specific denominator.",
            proof: {
              method: "fisher2x2",
              inputs: [a, n1, b, n2],
              reported: String(pv.value),
              operator: pv.op,
            },
          });
        }
      }
    }

    const ratioCols: Array<[number, "rr" | "or"]> = [];
    for (let idx = 0; idx < tbl.headers.length; idx++) {
      const h = tbl.headers[idx] ?? "";
      if (/\b(?:adjusted|aor|ahr|arr|multivaria\w*|hazard|hr)\b/i.test(h)) continue;
      if (/\b(?:risk\s+ratio|relative\s+risk)\b/i.test(h) || /\bRR\b/.test(h)) {
        ratioCols.push([idx, "rr"]);
      } else if (/\bodds\s+ratio\b/i.test(h) || /\bOR\b/.test(h)) {
        ratioCols.push([idx, "or"]);
      }
    }
    const singleRatio = ratioCols[0];
    if (
      ratioCols.length === 1 &&
      singleRatio &&
      !/\b(?:adjusted|stratified|weighted|person-?year|incidence\s+rate|cox|hazard|propensity)\b/i.test(
        tbl.caption,
      )
    ) {
      const [ratioCol, kind] = singleRatio;
      let orientAB = 0;
      let orientBA = 0;
      for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || Math.max(c1, c2, ratioCol) >= row.length || isSpanningRow(row)) continue;
        const m1 = COUNT_PCT_CELL_RE.exec((row[c1] ?? "").trim());
        const m2 = COUNT_PCT_CELL_RE.exec((row[c2] ?? "").trim());
        const rVal = parseStrictNumber(cellPrefix(row[ratioCol] ?? "", ["(", "["]));
        if (!m1?.[1] || !m1[2] || !m2?.[1] || !m2[2] || rVal === null || rVal <= 0 || rVal > 50) {
          continue;
        }
        const a = Number(m1[1].replace(/,/g, ""));
        const b = Number(m2[1].replace(/,/g, ""));
        if (a <= 3 || b <= 3 || a >= n1 - 3 || b >= n2 - 3) continue;
        if (!consistentPrintedPercent(a, n1, m1[2]) || !consistentPrintedPercent(b, n2, m2[2])) {
          continue;
        }
        const comp1 =
          kind === "rr" ? a / n1 / (b / n2) : (a * (n2 - b)) / (b * (n1 - a));
        const comp2 =
          kind === "rr" ? b / n2 / (a / n1) : (b * (n1 - a)) / (a * (n2 - b));
        const err1 = Math.max(rVal / comp1, comp1 / rVal);
        const err2 = Math.max(rVal / comp2, comp2 / rVal);
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 60);

        if (Math.min(err1, err2) > 1.45) {
          const finding: AdvancedFinding = {
            id: `clin-2x2-${kind}-${tbl.id}-${rIdx}`,
            detector: "clinical_rct_2x2",
            label: `Crude 2×2 ${kind.toUpperCase()} inconsistent with arm counts`,
            severity: "HIGH",
            excerpt: `${rowLabel}: ${a}/${n1} vs ${b}/${n2}, printed ${kind.toUpperCase()} = ${rVal}`,
            reported: `${kind.toUpperCase()} = ${rVal}`,
            computed: `${comp1.toFixed(3)} (A/B) or ${comp2.toFixed(3)} (B/A)`,
            explanation: `Unadjusted 2×2 ${kind.toUpperCase()} from ${a}/${n1} vs ${b}/${n2} is ${comp1.toFixed(3)} (or ${comp2.toFixed(3)} inverted), differing by >45% from printed ${rVal}.`,
            assumption:
              "Applies to crude unadjusted ratios; verify whether the column is covariate-adjusted or stratified.",
          };
          if (kind === "or") {
            finding.proof = {
              method: "oddsRatio2x2",
              inputs: [a, n1 - a, b, n2 - b],
              reported: String(rVal),
              operator: "=",
            };
          }
          findings.push(finding);
        } else if (Math.abs(comp1 - 1) > 0.15) {
          if (err1 < 1.15 && err2 > 1.25) orientAB++;
          else if (err2 < 1.15 && err1 > 1.25) orientBA++;
        }
      }
      if (orientAB >= 2 && orientBA >= 2) {
        findings.push({
          id: `clin-2x2-orient-${tbl.id}`,
          detector: "clinical_rct_2x2",
          label: `Mixed ${kind.toUpperCase()} reference arm orientation across rows`,
          severity: "HIGH",
          excerpt: `${tbl.caption || tbl.id}: ${orientAB} rows match Arm1/Arm2 while ${orientBA} rows match Arm2/Arm1`,
          reported: `${orientAB} A/B + ${orientBA} B/A rows`,
          computed: "Consistent reference arm expected across one column",
          explanation: `Within the same ${kind.toUpperCase()} column, ${orientAB} rows match Arm 1 ÷ Arm 2 while ${orientBA} rows match the inverted ratio Arm 2 ÷ Arm 1.`,
          assumption:
            "Check whether the reference group flipped between rows or whether outcomes were reverse-coded.",
        });
      }
    }
  }

  return findings;
}

function extractOutcomeStem(header: string): string {
  return header
    .toLowerCase()
    .replace(
      /\b(?:aor|ahr|arr|or|hr|rr|irr|sir|smr|odds\s+ratio|hazard\s+ratio|risk\s+ratio|relative\s+risk|rate\s+ratio|beta|coeff\w*|coef|log[\s-]?(?:or|hr|rr)|exp\s*\([^)]*\)|std\.?\s*err\w*|se|95\s*%\s*ci|ci|confidence\s+interval|adjusted|unadjusted|crude|multivari\w*|univari\w*|model\s*\d*|estimate|est\.?|p[\s-]?val\w*)\b/gi,
      " ",
    )
    .replace(/β/g, " ")
    .replace(/[^a-z0-9θ]+/g, " ")
    .trim();
}

export function scanBetaRatioTables(tables: ParsedTextTable[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    if (
      /\blinear\s+regression\b/i.test(tbl.caption) &&
      !/\b(?:logistic|cox|poisson|log[- ]?linear|negative\s+binomial)\b/i.test(tbl.caption)
    ) {
      continue;
    }
    const betaCols = tbl.headers
      .map((h, i) => (BETA_HEAD_RE.test(h) && !RATIO_HEAD_RE.test(h) ? i : -1))
      .filter((i) => i >= 0);
    const ratioCols = tbl.headers
      .map((h, i) =>
        RATIO_HEAD_RE.test(h) && !/%\s*hr|hr\s*max|heart\s*rate/i.test(h) ? i : -1,
      )
      .filter((i) => i >= 0);
    if (!betaCols.length || !ratioCols.length) continue;

    for (const bc of betaCols) {
      const rc = ratioCols.find((cand) => cand > bc && cand - bc <= 3);
      if (rc === undefined) continue;
      const betaStem = extractOutcomeStem(tbl.headers[bc] ?? "");
      const ratioStem = extractOutcomeStem(tbl.headers[rc] ?? "");
      if (
        betaStem.length >= 1 &&
        ratioStem.length >= 3 &&
        betaStem !== ratioStem &&
        !betaStem.includes(ratioStem) &&
        !ratioStem.includes(betaStem)
      ) {
        continue;
      }
      for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || Math.max(bc, rc) >= row.length || isSpanningRow(row)) continue;
        const bVal = parseStrictNumber(cellPrefix(row[bc] ?? "", ["±", "("]));
        const rVal = parseStrictNumber(cellPrefix(row[rc] ?? "", ["(", "["]));
        if (bVal === null || rVal === null || rVal <= 0 || Math.abs(bVal) > 6 || rVal > 100) {
          continue;
        }
        const expB = Math.exp(bVal);
        const ratioErr = Math.max(expB / rVal, rVal / expB);
        if (ratioErr > 1.25 && Math.abs(expB - rVal) > 0.15) {
          const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 60);
          findings.push({
            id: `clin-betahr-${tbl.id}-${bc}-${rIdx}`,
            detector: "clinical_beta_ratio",
            label: "exp(β) disagrees with printed OR/HR",
            severity: ratioErr > 2 ? "CRITICAL" : "HIGH",
            excerpt: `${rowLabel}: β = ${bVal}, printed ratio = ${rVal}`,
            reported: String(rVal),
            computed: `exp(${bVal}) = ${expB.toFixed(3)}`,
            explanation: `In logistic/Cox regression, exp(β) = exp(${bVal}) = ${expB.toFixed(3)}, differing by ${ratioErr.toFixed(2)}× from printed ${rVal}.`,
            assumption:
              "Confirm β is on the natural-log scale for the same unit increment as the reported OR/HR.",
          });
        }
      }
    }
  }
  return findings;
}

const GEOCHEM_EPMA_SMD_RE =
  /\b(?:standard\s+mean\s+deviation|epma|xrf|eds|edx|wt\.?\s*%|weight\s*%|microprobe|microanalysis|basalt|pyrrhotite|pyrite|olivine|pyroxene|plagioclase|feldspar|mineral\w*|geochem\w*|oxide\s+wt|sio2|mgo|al2o3|feo|fe2o3|cao|tio2|mno|na2o|k2o|p2o5)\b/i;
const GEOCHEM_OXIDE_ROW_RE =
  /^(?:SiO2|TiO2|Al2O3|FeO|Fe2O3|FeOt|MnO|MgO|CaO|Na2O|K2O|P2O5|Cr2O3|NiO|SO3|LOI|Si|Ti|Al|Fe|Mn|Mg|Ca|Na|K|P|S|Cr|Ni|Cu|Zn)(?:\b|$)/;

export function scanExtremeSmdTables(tables: ParsedTextTable[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    const tblMeta = `${tbl.caption} ${tbl.notes ?? ""} ${tbl.headers.join(" ")}`;
    if (GEOCHEM_EPMA_SMD_RE.test(tblMeta)) continue;
    const oxideRowCount = tbl.rows.filter((r) => GEOCHEM_OXIDE_ROW_RE.test((r[0] ?? "").trim())).length;
    if (oxideRowCount >= 2) continue;
    const smdCols = tbl.headers
      .map((h, i) =>
        SMD_HEAD_RE.test(h) &&
        !/\/.*(?:χ|chi|df|p\b|t\b|f\b|z\b)/i.test(h) &&
        !/%|percent|0\s*[-–—]\s*100/i.test(h)
          ? i
          : -1,
      )
      .filter((i) => i >= 0);
    if (!smdCols.length) continue;
    for (const c of smdCols) {
      for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || c >= row.length || isSpanningRow(row)) continue;
        const cell = row[c] ?? "";
        const val = parseStrictNumber(cellPrefix(cell, ["(", "["]));
        if (val !== null && Math.abs(val) >= 5 && Math.abs(val) <= 200) {
          const rowMeans: Array<{ m: number; sd: number }> = [];
          for (let ci = 1; ci < row.length; ci++) {
            if (ci === c) continue;
            const rawC = (row[ci] ?? "").trim().replace(/[−–—]/g, "-");
            const mp =
              rawC.match(/^([+-]?\d+(?:\.\d+)?)\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?)$/) ??
              rawC.match(/^([+-]?\d+(?:\.\d+)?)\s*\(\s*(\d+(?:\.\d+)?)\s*\)/);
            if (mp?.[1] && mp[2]) {
              const mv = Number(mp[1]);
              const sv = Number(mp[2]);
              if (Number.isFinite(mv) && Number.isFinite(sv) && sv > 0) {
                rowMeans.push({ m: mv, sd: sv });
              }
            }
          }
          let verifiedFromRowSds = false;
          for (let a = 0; a < rowMeans.length && !verifiedFromRowSds; a++) {
            for (let b = a + 1; b < rowMeans.length; b++) {
              const g1 = rowMeans[a];
              const g2 = rowMeans[b];
              if (!g1 || !g2) continue;
              const sdPool = Math.sqrt((g1.sd * g1.sd + g2.sd * g2.sd) / 2);
              if (sdPool <= 0) continue;
              const dCalc = Math.abs(g1.m - g2.m) / sdPool;
              if (Math.abs(dCalc - Math.abs(val)) <= Math.max(0.5, 0.15 * Math.abs(val))) {
                verifiedFromRowSds = true;
                break;
              }
            }
          }
          if (verifiedFromRowSds) continue;
          const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 60);
          findings.push({
            id: `meta-smd-${tbl.id}-${c}-${rIdx}`,
            detector: "meta_extreme_smd",
            label: "Extreme SMD (possible SE entered as SD)",
            severity: Math.abs(val) >= 10 ? "CRITICAL" : "HIGH",
            excerpt: `${rowLabel} (${tbl.headers[c] ?? "SMD"}): ${cell}`,
            reported: `SMD = ${val}`,
            computed: "Typical clinical |SMD| < 3.0",
            explanation: `Standardized mean difference of ${val} is unusually extreme in meta-analysis and commonly arises when standard errors (SE) are entered instead of standard deviations (SD).`,
            assumption:
              "Check the primary trial's reported spread units (SD vs SE vs IQR) and formula for Hedges' g / Cohen's d.",
          });
        }
      }
    }
  }
  return findings;
}

export function scanCorrelationMatrices(
  tables: ParsedTextTable[],
  rawText?: string,
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];

  for (const tbl of tables) {
    if (tbl.rows.length < 4 || tbl.headers.length < 5) continue;
    const hint = `${tbl.caption} ${tbl.headers.join(" ")}`;
    const hasNumericMatrix =
      CORR_HINT_RE.test(hint) ||
      tbl.headers.slice(1).filter((h) => /^\(?[1-9]\d?\)?\.?$/.test(h.trim())).length >= 4;
    if (!hasNumericMatrix) continue;

    const dataRows = tbl.rows.filter((r) => !isSpanningRow(r));
    const nrows = dataRows.length;
    const ncols = tbl.headers.length;
    if (nrows < 4) continue;
    let extracted: {
      mat: number[][];
      deltaMat: number[][];
      labels: string[];
      diag: Array<number | null>;
      diagDelta: number[];
    } | null = null;

    const CORR_SKIP_START_RE =
      /^(?:m|mean|sd|s\.?d\.?|se|s\.?e\.?|med(?:ian)?|iqr|min|max|skew\w*|kurt\w*|ave|cr|c\.r\.|α|alpha|ω|omega|n|items?|vif|var(?:iable)?s?|constructs?|scale|factor)$/i;
    const numberedStartIdx = tbl.headers.findIndex(
      (h, idx) =>
        idx >= 1 &&
        /^\(?1\)?\.?$/.test(h.trim()) &&
        /^\(?2\)?\.?$/.test((tbl.headers[idx + 1] ?? "").trim()) &&
        /^\(?3\)?\.?$/.test((tbl.headers[idx + 2] ?? "").trim()),
    );
    const startCandidates =
      numberedStartIdx >= 1
        ? [numberedStartIdx]
        : Array.from(
            { length: Math.max(0, Math.min(6, ncols - 3) - 1) },
            (_, idx) => idx + 1,
          ).filter((c) => !CORR_SKIP_START_RE.test((tbl.headers[c] ?? "").trim()));

    for (const startCol of startCandidates) {
      const k = Math.min(nrows, ncols - startCol);
      if (k < 4 || k > 24) continue;
      const raw: Array<Array<number | null>> = Array.from({ length: k }, () =>
        Array.from({ length: k }, () => null),
      );
      const rawDelta: Array<Array<number | null>> = Array.from({ length: k }, () =>
        Array.from({ length: k }, () => null),
      );
      const diag: Array<number | null> = Array.from({ length: k }, () => null);
      const diagDelta: number[] = Array.from({ length: k }, () => 0.005);
      let validOff = 0;
      let upperCount = 0;
      let lowerCount = 0;
      let diagCount = 0;
      let outOfRange = 0;
      for (let i = 0; i < k; i++) {
        const rawRow = raw[i];
        const rawDeltaRow = rawDelta[i];
        if (!rawRow || !rawDeltaRow) continue;
        for (let j = 0; j < k; j++) {
          const cell = dataRows[i]?.[startCol + j] ?? "";
          const val = parseStrictNumber(cell);
          if (val === null) continue;
          const dVal = halfUlpOf(cell);
          if (i === j) {
            diag[i] = val;
            diagDelta[i] = dVal;
            diagCount++;
          } else if (Math.abs(val) <= 1) {
            rawRow[j] = val;
            rawDeltaRow[j] = dVal;
            validOff++;
            if (j > i) upperCount++;
            else lowerCount++;
          } else {
            outOfRange++;
          }
        }
      }
      if (outOfRange > 0 || validOff < (k * (k - 1)) / 2 - 1) continue;

      const unitDiagCount = diag.filter((d) => d !== null && Math.abs(d - 1) <= 1e-6).length;
      const isStrictLowerTriShifted =
        upperCount === 0 &&
        lowerCount === (k * (k - 1)) / 2 &&
        diagCount === k &&
        unitDiagCount === 0 &&
        diag.every((d) => d !== null && Math.abs(d) <= 1) &&
        (diag.some((d) => d !== null && d < 0.3) ||
          !/\b(?:cronbach|alpha|α|omega|ω|reliabilit|ave)\b/i.test(hint));
      if (isStrictLowerTriShifted) {
        const nFull = k + 1;
        const symFull: number[][] = Array.from({ length: nFull }, (_, i) =>
          Array.from({ length: nFull }, (__, j) => (i === j ? 1 : 0)),
        );
        const deltaFull: number[][] = Array.from({ length: nFull }, () =>
          Array.from({ length: nFull }, () => 0),
        );
        for (let i = 0; i < k; i++) {
          for (let j = 0; j <= i; j++) {
            const v = j === i ? (diag[i] ?? 0) : (raw[i]?.[j] ?? 0);
            const dv = j === i ? (diagDelta[i] ?? 0.005) : (rawDelta[i]?.[j] ?? 0.005);
            matSet(symFull, i + 1, j, v);
            matSet(symFull, j, i + 1, v);
            matSet(deltaFull, i + 1, j, dv);
            matSet(deltaFull, j, i + 1, dv);
          }
        }
        extracted = {
          mat: symFull,
          deltaMat: deltaFull,
          labels: [
            (tbl.headers[startCol] || "V1").slice(0, 40),
            ...dataRows.slice(0, k).map((r, idx) => (r[0] || `V${idx + 2}`).slice(0, 40)),
          ],
          diag: Array.from({ length: nFull }, () => 1),
          diagDelta: Array.from({ length: nFull }, () => 0),
        };
        break;
      }

      const sym: number[][] = Array.from({ length: k }, (_, i) =>
        Array.from({ length: k }, (__, j) => (i === j ? 1 : 0)),
      );
      const deltaMat: number[][] = Array.from({ length: k }, () =>
        Array.from({ length: k }, () => 0),
      );
      let missing = 0;
      for (let i = 0; i < k; i++) {
        for (let j = i + 1; j < k; j++) {
          const lo = raw[j]?.[i] ?? null;
          const hi = raw[i]?.[j] ?? null;
          const dLo = rawDelta[j]?.[i] ?? 0.005;
          const dHi = rawDelta[i]?.[j] ?? 0.005;
          if (lo !== null && hi === null) {
            matSet(sym, i, j, lo);
            matSet(sym, j, i, lo);
            matSet(deltaMat, i, j, dLo);
            matSet(deltaMat, j, i, dLo);
          } else if (lo === null && hi !== null) {
            matSet(sym, i, j, hi);
            matSet(sym, j, i, hi);
            matSet(deltaMat, i, j, dHi);
            matSet(deltaMat, j, i, dHi);
          } else if (lo !== null && hi !== null) {
            if (Math.abs(lo - hi) > 0.05) missing++;
            else {
              const avg = 0.5 * (lo + hi);
              const dBoth = Math.max(dLo, dHi) + 0.5 * Math.abs(lo - hi);
              matSet(sym, i, j, avg);
              matSet(sym, j, i, avg);
              matSet(deltaMat, i, j, dBoth);
              matSet(deltaMat, j, i, dBoth);
            }
          } else {
            missing++;
          }
        }
      }
      if (missing === 0) {
        extracted = {
          mat: sym,
          deltaMat,
          labels: dataRows.slice(0, k).map((r, idx) => (r[0] || `V${idx + 1}`).slice(0, 40)),
          diag,
          diagDelta,
        };
        break;
      }
    }

    if (!extracted) continue;
    const { mat, deltaMat, labels, diag, diagDelta } = extracted;
    const k = mat.length;
    const boxPsd = checkCorrelationBoxPsd(mat, deltaMat);
    const { minEig, negativeEigs, bUpper, soundTriples, singleSignFlipFix } = boxPsd;
    const nonPearsonCue =
      /\b(?:spearman|kendall|polychoric|tetrachoric|pairwise\s+deletion|partial\s+correlat|meta[\s-]?analytic|above\s+the\s+diagonal.*below\s+the\s+diagonal|below\s+the\s+diagonal.*above\s+the\s+diagonal)\b/i.test(
        hint,
      );

    const triViolations = soundTriples.map((tr) => {
      const r12 = matGet(mat, tr.i, tr.j);
      const r13 = matGet(mat, tr.i, tr.k);
      const r23 = matGet(mat, tr.j, tr.k);
      const span = Math.sqrt(Math.max(0, (1 - r12 * r12) * (1 - r23 * r23)));
      const lo = r12 * r23 - span;
      const hi = r12 * r23 + span;
      return `(${labels[tr.i] ?? tr.i}, ${labels[tr.j] ?? tr.j}, ${labels[tr.k] ?? tr.k}): r12=${r12}, r23=${r23} forces r13 ∈ [${lo.toFixed(3)}, ${hi.toFixed(3)}], printed ${r13} (box max det=${tr.boxMaxDet.toFixed(4)})`;
    });

    const certifiedFailure =
      soundTriples.length >= 1 ||
      (!nonPearsonCue && bUpper < -0.02) ||
      (nonPearsonCue && minEig < -0.15 && bUpper < -0.05);

    if (certifiedFailure) {
      const signHint = singleSignFlipFix
        ? ` Flipping the sign of a single entry (${labels[singleSignFlipFix.i] ?? singleSignFlipFix.i} × ${labels[singleSignFlipFix.j] ?? singleSignFlipFix.j}, printed ${singleSignFlipFix.reportedR}) restores positive semidefiniteness (min eig ${singleSignFlipFix.flippedMinEig.toFixed(3)}), consistent with a dropped or flipped minus sign (caution: single-cell localization assumes a single sign-flip error and can point to a correct cell if multiple signs were flipped or columns shifted; compare the full table against its source).`
        : "";
      findings.push({
        id: `corr-psd-${tbl.id}`,
        detector: "corr_matrix",
        label: "Non-positive-semidefinite correlation matrix (certified beyond rounding)",
        severity: "CRITICAL",
        excerpt:
          triViolations[0] ||
          `${k}×${k} correlation matrix (${labels.slice(0, 3).join(", ")}…): min eigenvalue = ${minEig.toFixed(4)}, box witness B_upper = ${bUpper.toFixed(4)}`,
        reported: `Min eigenvalue = ${minEig.toFixed(4)} (${negativeEigs.length} negative), rounding-box B_upper = ${bUpper.toFixed(4)}`,
        computed: "Valid rounded correlation matrix requires box-witness B_upper ≥ 0",
        explanation:
          (triViolations.length > 0
            ? `This ${k}×${k} correlation matrix violates the rounding-aware 3-variable correlation determinant bound (${triViolations.length} certified impossible triple(s)) with minimum eigenvalue ${minEig.toFixed(4)} and box-witness upper bound B_upper = ${bUpper.toFixed(4)} < 0 (Hussey port). No complete-case Pearson dataset can round to these entries.`
            : `This ${k}×${k} correlation matrix has minimum eigenvalue ${minEig.toFixed(4)} and certified rounding-box witness upper bound B_upper = ${bUpper.toFixed(4)} < 0 (Hussey port), proving no PSD matrix exists within the reported rounding box.`) +
          signHint,
        assumption:
          "Pairwise deletion of heavy missing data, polychoric/tetrachoric matrices, or mixed upper/lower triangles can leave the PSD cone; verify complete-case single-sample Pearson correlations.",
      });
    } else {
      const relCount = diag.filter((d) => d !== null && d >= 0.3 && d <= 0.99).length;
      const allValidDiag = diag.every(
        (d) => d === null || Math.abs(d - 1) <= 1e-6 || (d >= 0.3 && d <= 0.99),
      );
      const hasCompositeSubscale = labels.some((lbl) =>
        /(?:\btotal\b|\boverall\b|\bcomposite\b|\bglobal\b|\bfull[\s-]?scale\b)/i.test(lbl),
      );
      if (
        !nonPearsonCue &&
        !hasCompositeSubscale &&
        /\b(?:cronbach|alpha|α|reliabilit|composite\s+reliab|\bcr\b)\b/i.test(hint) &&
        !AVE_RE.test(hint) &&
        relCount >= 3 &&
        allValidDiag
      ) {
        const relVals = diag.map((d) => (d === null || Math.abs(d - 1) <= 1e-6 ? 1 : d));
        const relDeltas = diag.map((d, idx) =>
          d === null || Math.abs(d - 1) <= 1e-6 ? 0 : (diagDelta[idx] ?? 0.005),
        );
        const disatt = checkDisattenuatedCorrelationBoxPsd(mat, deltaMat, relVals, relDeltas);
        if (
          disatt &&
          disatt.verdict === "inconsistent" &&
          (disatt.maxMinAbsDisattenuated > 1.02 || disatt.bUpper < -0.05)
        ) {
          const pairDesc = disatt.offendingPair
            ? ` (${labels[disatt.offendingPair[0]] ?? disatt.offendingPair[0]} × ${labels[disatt.offendingPair[1]] ?? disatt.offendingPair[1]}: |D_ij| ≥ ${disatt.maxMinAbsDisattenuated.toFixed(3)})`
            : "";
          findings.push({
            id: `corr-disatt-psd-${tbl.id}`,
            detector: "corr_matrix",
            label: "Reliability-disattenuated correlation matrix is non-PSD",
            severity: "HIGH",
            excerpt: `${k}×${k} matrix with diagonal reliabilities: disattenuated min eig = ${disatt.minEig.toFixed(4)}, B_upper = ${disatt.bUpper.toFixed(4)}${pairDesc}`,
            reported: `Observed matrix PSD, but disattenuated box B_upper = ${disatt.bUpper.toFixed(4)}, max |D_ij| ≥ ${disatt.maxMinAbsDisattenuated.toFixed(3)}`,
            computed: "Disattenuated construct correlations require |D_ij| ≤ 1 and B_upper ≥ 0",
            explanation: `Applying Spearman's reliability disattenuation D_ij = R_ij / sqrt(ρ_i ρ_j) at the conservative upper rounding edges of the diagonal reliabilities (Hussey port) yields an impossible construct correlation matrix${pairDesc}.`,
            assumption:
              "Applies when the diagonal reports internal consistency reliabilities (Cronbach's α / CR) rather than √AVE and scales do not share items; small samples with highly correlated constructs can also produce disattenuated values above 1 from sampling error.",
          });
        }
      }
    }

    const aveCol = tbl.headers.findIndex((h) => AVE_RE.test(h));
    if (
      aveCol >= 0 &&
      diag.every((d) => d !== null && d >= 0.2 && d <= 0.99)
    ) {
      const mismatches: string[] = [];
      for (let i = 0; i < k; i++) {
        const ave = parseStrictNumber(dataRows[i]?.[aveCol] ?? "");
        const dv = diag[i] ?? null;
        if (ave === null || dv === null || ave <= 0 || ave > 1) continue;
        const req = Math.sqrt(ave);
        if (Math.abs(req - dv) > 0.04) {
          mismatches.push(
            `${labels[i] ?? i}: AVE=${ave} ⇒ √AVE=${req.toFixed(3)} vs diag=${dv}`,
          );
        }
      }
      if (mismatches.length >= 2 && mismatches.length < k) {
        findings.push({
          id: `corr-ave-${tbl.id}`,
          detector: "corr_matrix",
          label: "Fornell-Larcker √AVE diagonal mismatch",
          severity: "HIGH",
          excerpt: mismatches.slice(0, 3).join("; "),
          reported: `${mismatches.length} of ${k} diagonals disagree with √AVE`,
          computed: "Diagonal should equal √AVE",
          explanation: `In a Fornell-Larcker discriminant validity matrix, diagonal entries equal √AVE. ${mismatches.length} rows depart from √AVE by > 0.04 while other rows match.`,
          assumption:
            "Check whether the diagonal instead reports Cronbach's α or composite reliability (CR).",
        });
      }
    }
  }

  const CORR_DIAG_SKIP_RE =
    /\b(?:p[-\s]?values?|covariance|(?:above|below)\s+(?:the\s+)?diagonal|(?:upper|lower)\s+triangles?|(?:on|along)\s+(?:the\s+)?diagonal|diagonal\s+(?:shows?|reports?|contains?|gives?|entries|values|are|is)|cronbach|alpha|α|omega|ω|reliability|composite\s+reliab|\bave\b|variance|factor\s+load|pattern\s+matrix|structure\s+matrix)\b/i;
  const CORR_MIXED_DIAG_HEAD_RE =
    /\b(?:(?:pearson|spearman|kendall|bivariate|zero[-\s]?order|latent(?:\s+factor)?)\s+)?(?:inter)?correlat(?:ion)?\s+matrix\b|\bintercorrelations?\b/i;

  const flaggedMixedDiagKeys = new Set<string>();
  const inspectMixedDiagonalSquare = (
    id: string,
    hintText: string,
    mat: number[][],
    labels: string[],
  ) => {
    const k = mat.length;
    if (k < 4 || k > 16) return;
    if (CORR_DIAG_SKIP_RE.test(hintText)) return;
    let unitDiag = 0;
    const badDiags: string[] = [];
    for (let i = 0; i < k; i++) {
      const d = mat[i]?.[i];
      if (d === undefined || !Number.isFinite(d)) return;
      if (Math.abs(d - 1) <= 0.005) unitDiag++;
      else if (d < 0.5) badDiags.push(`(${i + 1},${i + 1}) ${labels[i] ?? `V${i + 1}`}=${d}`);
    }
    if (unitDiag < 2 || badDiags.length === 0) return;

    const offAnomalies: string[] = [];
    for (let i = 0; i < k; i++) {
      for (let j = i + 1; j < k; j++) {
        const u = mat[i]?.[j];
        const l = mat[j]?.[i];
        if (u === undefined || l === undefined) continue;
        if (Math.abs(u - l) > 0.05) {
          offAnomalies.push(`(${i + 1},${j + 1})=${u} vs (${j + 1},${i + 1})=${l}`);
        } else if (Math.abs(u - 1) <= 0.005 && Math.abs(l - 1) > 0.05) {
          offAnomalies.push(`off-diagonal 1.00 at (${i + 1},${j + 1})`);
        }
      }
    }
    if (offAnomalies.length === 0) return;

    const dedupKey = `${k}|${badDiags.join(",")}|${offAnomalies[0]}`;
    if (flaggedMixedDiagKeys.has(dedupKey)) return;
    flaggedMixedDiagKeys.add(dedupKey);

    findings.push({
      id: `corr-mixed-diag-${id}`,
      detector: "corr_matrix",
      label: "Corrupted correlation matrix diagonal and off-diagonal symmetry",
      severity: "CRITICAL",
      excerpt: `${k}×${k} correlation matrix: non-unit diagonal ${badDiags.slice(0, 3).join(", ")}; asymmetric mirror ${offAnomalies.slice(0, 2).join("; ")}`,
      reported: `Diagonal mixes ${unitDiag} unit (1.00) entries with ${badDiags.length} non-unit entry (< 0.5): ${badDiags.slice(0, 3).join(", ")}`,
      computed: "Symmetric correlation matrix requires 1.00 on every diagonal and r(i,j) = r(j,i)",
      explanation: `This ${k}×${k} correlation matrix reports 1.00 on ${unitDiag} diagonal entries but ${badDiags.join(", ")} on the remaining diagonal position(s), paired with off-diagonal asymmetry (${offAnomalies.slice(0, 2).join("; ")}), consistent with shifted or scrambled cells.`,
      assumption:
        "Verify whether the table mixes two different matrices above and below the diagonal or places non-correlation statistics on the diagonal.",
    });
  };

  for (const tbl of tables) {
    const hint = `${tbl.caption} ${tbl.headers.join(" ")}`;
    if (!CORR_HINT_RE.test(hint)) continue;
    const dataRows = tbl.rows;
    const nrows = dataRows.length;
    const ncols = Math.max(tbl.headers.length, ...dataRows.map((r) => r.length));
    if (nrows < 4) continue;
    for (let startCol = 1; startCol <= Math.min(4, ncols - 4); startCol++) {
      const k = Math.min(nrows, ncols - startCol);
      if (k < 4 || k > 16) continue;
      const sq: number[][] = [];
      let ok = true;
      for (let i = 0; i < k && ok; i++) {
        const rowVals: number[] = [];
        for (let j = 0; j < k; j++) {
          const v = parseStrictNumber(dataRows[i]?.[startCol + j] ?? "");
          if (v === null || Math.abs(v) > 1.001) {
            ok = false;
            break;
          }
          rowVals.push(v);
        }
        if (ok) sq.push(rowVals);
      }
      if (ok && sq.length === k) {
        inspectMixedDiagonalSquare(
          tbl.id,
          [hint, tbl.notes].join(" "),
          sq,
          dataRows.slice(0, k).map((r, idx) => (r[0] || `V${idx + 1}`).slice(0, 32)),
        );
        break;
      }
    }
  }

  const rawLines = rawText ? rawText.split(/\r?\n/) : [];
  for (let i = 0; i < rawLines.length; i++) {
    const headLine = (rawLines[i] ?? "").trim();
    if (!headLine || headLine.length > 160) continue;
    if (!CORR_MIXED_DIAG_HEAD_RE.test(headLine) || CORR_DIAG_SKIP_RE.test(headLine)) continue;
    const rows: Array<{ label: string; vals: number[] }> = [];
    let gapLines = 0;
    let lastRow = i;
    for (let j = i + 1; j < Math.min(rawLines.length, i + 45); j++) {
      const ln = (rawLines[j] ?? "").trim();
      if (!ln) {
        if (rows.length > 0) gapLines++;
        if (gapLines >= 2) break;
        continue;
      }
      if (/^(?:table|figure)\s+\d/i.test(ln) && rows.length > 0) break;
      const numTokens = ln.match(/(?<![A-Za-z0-9_.])[+-−–]?(?:\d+\.\d+|\.\d+)(?![A-Za-z0-9_.])/g);
      if (numTokens && numTokens.length >= 4 && numTokens.length <= 16) {
        const parsed = numTokens.map((t: string) => Number(t.replace(/[−–]/g, "-")));
        if (parsed.every((v: number) => Number.isFinite(v) && Math.abs(v) <= 1.001)) {
          const firstTokIdx = ln.indexOf(numTokens[0] ?? "");
          const lbl = (firstTokIdx > 0 ? ln.slice(0, firstTokIdx) : "").trim() || `V${rows.length + 1}`;
          if (rows.length === 0 || parsed.length === rows[0]?.vals.length) {
            rows.push({ label: lbl.slice(0, 32), vals: parsed });
            lastRow = j;
            gapLines = 0;
            continue;
          }
        }
      }
      if (/\d/.test(ln) || ln.split(/\s+/).length > 5) {
        if (rows.length >= 4) break;
      }
    }
    if (rows.length >= 4 && rows.length === rows[0]?.vals.length) {
      inspectMixedDiagonalSquare(
        `line-${i + 1}`,
        [headLine, tableNotes(rawLines, lastRow + 1)].join(" "),
        rows.map((r) => r.vals),
        rows.map((r) => r.label),
      );
    }
  }

  return findings;
}

const halfUnit = (value: string) => halfUlpOf(value);

const MEAN_PM_RE =
  /^\s*([+-]?\d+(?:\.\d+)?)\s*(?:±|\+\/-|\+-)\s*(\d+(?:\.\d+)?)/;
const MEAN_PAREN_RE =
  /^\s*([+-]?\d+(?:\.\d+)?)\s*\(\s*(\d+(?:\.\d+)?)\s*\)(?:\s*[*†‡a-z])*\s*$/i;
const BOUNDED_SCALE_MEAN_SD_CTX_RE =
  /\b(?:mean|sd|s\.?d\.?|standard\s+deviation|sem|s\.?e\.?m\.?|standard\s+error|m\s*\(\s*sd\s*\)|m\s*±\s*sd)\b/i;
const BOUNDED_SCALE_NON_SD_RE =
  /\b(?:n\s*\(\s*%\s*\)|%|percent|median|iqr|interquartile|range|min|max|95\s*%\s*ci|confidence\s+interval|change|diff(?:erence)?|delta|Δ|gain|reduction|slope|beta|β|odds\s+ratio|hazard\s+ratio|risk\s+ratio|effect\s+size|cohen|hedges)\b/i;

const BOUNDED_CLINICAL_SCALES: Array<{
  name: string;
  re: RegExp;
  min: number;
  max: number;
  excludeRe?: RegExp;
  requireContextRe?: RegExp;
}> = [
  { name: "MMSE", re: /\b(?:mmse|mini[-\s]?mental\s+state)\b/i, min: 0, max: 30 },
  { name: "MoCA", re: /\b(?:moca|montreal\s+cognitive)\b/i, min: 0, max: 30 },
  { name: "GCS", re: /\b(?:gcs|glasgow\s+coma)\b/i, min: 3, max: 15 },
  { name: "APGAR", re: /\bapgar\b/i, min: 0, max: 10 },
  { name: "SpO2", re: /\b(?:spo2|oxygen\s+saturation)\b/i, min: 0, max: 100 },
  { name: "VAS (0-10)", re: /\bvas\b.*(?:\(\s*0\s*[-–]\s*10\s*\)|0\s*to\s*10)/i, min: 0, max: 10 },
  { name: "PHQ-9", re: /\bphq[-\s]?9\b/i, min: 0, max: 27 },
  { name: "PHQ-8", re: /\bphq[-\s]?8\b/i, min: 0, max: 24 },
  { name: "GAD-7", re: /\bgad[-\s]?7\b/i, min: 0, max: 21 },
  { name: "BDI-II", re: /\b(?:bdi(?:[-\s]?(?:ii|2|i|1))?|beck\s+depression(?:\s+inventory)?)\b/i, min: 0, max: 63 },
  {
    name: "BAI",
    re: /\b(?:beck\s+anxiety(?:\s+inventory)?|bai\b)/i,
    min: 0,
    max: 63,
    excludeRe: /\b(?:adiposity|body\s+adiposity|arterial|ankle|brachial)\b/i,
    requireContextRe: /\b(?:beck|anxiety|depress|psych|mental|bdi|phq|gad|stai|hads)\b/i,
  },
  { name: "CES-D", re: /\bces[-\s]?d\b/i, min: 0, max: 60 },
  {
    name: "STAI-S/T",
    re: /\b(?:stai[-\s]?(?:s|t|state|trait|y[12])|(?:state|trait)\s+anxiety(?:\s+(?:inventory|scale|score))?)\b/i,
    min: 20,
    max: 80,
    excludeRe: /\b(?:total|combined|full|short|6[-\s]?item|stai[-\s]?6)\b/i,
  },
  {
    name: "PANAS",
    re: /\bpanas(?:[-\s]?(?:pa|na|pos(?:itive)?|neg(?:ative)?))?\b/i,
    min: 10,
    max: 50,
    excludeRe: /\bpanas[-\s]?x\b/i,
  },
  { name: "SWLS", re: /\b(?:swls|satisfaction\s+with\s+life\s+scale)\b/i, min: 5, max: 35 },
  { name: "PSS-10", re: /\bpss[-\s]?10\b/i, min: 0, max: 40 },
  { name: "PCL-5", re: /\bpcl[-\s]?5\b/i, min: 0, max: 80 },
  {
    name: "HADS-A/D",
    re: /\bhads[-\s]?(?:a|d|anxiety|depression)\b/i,
    min: 0,
    max: 21,
    excludeRe: /\btotal\b/i,
  },
  {
    name: "DASS-21 subscale",
    re: /\bdass[-\s]?21[-\s]?(?:d|a|s|depress\w*|anxiet\w*|stress)\b/i,
    min: 0,
    max: 42,
    excludeRe: /\btotal\b/i,
  },
  { name: "PSQI", re: /\b(?:psqi|pittsburgh\s+sleep\s+quality)\b/i, min: 0, max: 21 },
  {
    name: "ISI",
    re: /\b(?:insomnia\s+severity\s+index|isi\b)/i,
    min: 0,
    max: 28,
    excludeRe: /\b(?:inter[-\s]?stimulus|ms\b|msec|millisecond|interval)\b/i,
    requireContextRe: /\b(?:insomnia|sleep|psqi|epworth|fatigue|depress|anxiet)\b/i,
  },
  { name: "EPDS", re: /\b(?:epds|edinburgh\s+postnatal\s+depression)\b/i, min: 0, max: 30 },
  { name: "MADRS", re: /\b(?:madrs|montgomery[-\s]?[aå]sberg)\b/i, min: 0, max: 60 },
  { name: "HAMD-17", re: /\b(?:ham[-\s]?d[-\s]?17|hdrs[-\s]?17)\b/i, min: 0, max: 52 },
  {
    name: "AUDIT",
    re: /\baudit\b/i,
    min: 0,
    max: 40,
    requireContextRe: /\b(?:alcohol|drinking|substance|dependence|audit[-\s]?c)\b/i,
  },
  { name: "RSES", re: /\b(?:rses|rosenberg\s+self[-\s]?esteem)\b/i, min: 0, max: 40 },
];

export function bhatiaDavisMaxSd(
  mean: number,
  min: number,
  max: number,
  n: number,
): number | null {
  if (
    !Number.isFinite(mean) ||
    !Number.isFinite(min) ||
    !Number.isFinite(max) ||
    !Number.isFinite(n) ||
    n < 2 ||
    mean < min ||
    mean > max ||
    max <= min
  ) {
    return null;
  }
  return Math.sqrt(((max - mean) * (mean - min) * n) / (n - 1));
}

export function scanBoundedScaleVariance(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    const arms: Array<[number, number]> = [];
    for (let idx = 0; idx < tbl.headers.length; idx++) {
      const h = tbl.headers[idx] ?? "";
      const matches = [...h.matchAll(N_GROUP_RE)];
      if (matches.length !== 1 || !matches[0]?.[1]) continue;
      const nVal = parseArmSize(matches[0][1]);
      if (nVal !== null && nVal >= 5) arms.push([idx, nVal]);
    }
    const rowNCol = tbl.headers.findIndex((h) => /^n$/i.test(h.trim()));
    const meanOnlyCol = tbl.headers.findIndex((h) => /^(?:m|mean)$/i.test(h.trim()));
    const sdOnlyCol = tbl.headers.findIndex((h) => /^(?:sd|s\.?d\.?|std\.?\s*dev(?:iation)?)$/i.test(h.trim()));
    const combinedDispCols = tbl.headers
      .map((h, idx) =>
        idx > 0 &&
        idx !== rowNCol &&
        !BOUNDED_SCALE_NON_SD_RE.test(h) &&
        BOUNDED_SCALE_MEAN_SD_CTX_RE.test(h)
          ? idx
          : -1,
      )
      .filter((idx) => idx >= 0);

    if (!arms.length && rowNCol < 0) continue;

    const headerText = `${tbl.caption} ${tbl.headers.join(" ")}`;
    const tableHasMeanSdCtx = BOUNDED_SCALE_MEAN_SD_CTX_RE.test(headerText);
    const isSemTable =
      /\b(?:sem|s\.?e\.?m\.?|standard\s+error(?:\s+of\s+the\s+mean)?)\b/i.test(
        headerText,
      ) && !/\b(?:sd|s\.?d\.?|standard\s+deviation)\b/i.test(headerText);

    const evaluateCell = (
      rIdx: number,
      colIdx: number,
      armLabel: string,
      label: string,
      scaleSpec: (typeof BOUNDED_CLINICAL_SCALES)[number],
      meanStr: string,
      dispStr: string,
      nVal: number,
    ) => {
      const mean = Number(meanStr);
      const disp = Number(dispStr);
      if (!Number.isFinite(mean) || !Number.isFinite(disp) || disp <= 0) {
        return;
      }
      const impliedSd = isSemTable ? disp * Math.sqrt(nVal) : disp;
      const hMean = halfUnit(meanStr);
      const muLo = Math.max(scaleSpec.min, mean - hMean);
      const muHi = Math.min(scaleSpec.max, mean + hMean);
      if (muLo > muHi) return;
      const middle = (scaleSpec.min + scaleSpec.max) / 2;
      const closestMean = Math.min(Math.max(middle, muLo), muHi);
      const conservativeMax = bhatiaDavisMaxSd(closestMean, scaleSpec.min, scaleSpec.max, nVal);
      const minSd = Math.max(0, disp - halfUnit(dispStr)) * (isSemTable ? Math.sqrt(nVal) : 1);
      if (conservativeMax === null || minSd <= conservativeMax) return;
      if (minSd > conservativeMax * 1.01 + 0.05) {
        findings.push({
          id: `clin-bd-${tbl.id}-${rIdx}-${colIdx}`,
          detector: "clinical_bayes",
          label: `Bounded-scale dispersion exceeds Bhatia–Davis ceiling (${scaleSpec.name})`,
          severity: "CRITICAL",
          excerpt: `${label.slice(0, 48)} (${armLabel}): ${meanStr} ± ${dispStr}${isSemTable ? " (SEM)" : " (SD)"}`,
          reported: isSemTable
            ? `SEM = ${dispStr} → SD = ${impliedSd.toFixed(3)}`
            : `SD = ${impliedSd.toFixed(3)}`,
          computed: `SD ≤ ${conservativeMax.toFixed(3)} on [${scaleSpec.min}, ${scaleSpec.max}] (n = ${nVal})`,
          explanation: `By the exact sample Bhatia–Davis inequality on [${scaleSpec.min}, ${scaleSpec.max}], a sample of size n = ${nVal} with displayed mean ${meanStr} (worst-case μ = ${Number(closestMean.toFixed(4))} within rounding) cannot have sample SD above ${conservativeMax.toFixed(3)}, whereas the reported dispersion implies SD ≥ ${minSd.toFixed(3)} (point estimate ${impliedSd.toFixed(3)}).`,
          assumption:
            "Applies when the reported variable lies strictly within its standard instrument domain and uses the printed arm sample size.",
        });
      }
    };

    for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || isSpanningRow(row)) continue;
      const label = row[0] ?? "";
      if (BOUNDED_SCALE_NON_SD_RE.test(label)) continue;
      const scaleSpec = BOUNDED_CLINICAL_SCALES.find(
        (s) =>
          s.re.test(label) &&
          (!s.excludeRe || !s.excludeRe.test(`${label} ${headerText}`)) &&
          (!s.requireContextRe || s.requireContextRe.test(`${label} ${headerText}`)),
      );
      if (!scaleSpec) continue;

      if (arms.length) {
        for (const [colIdx, nVal] of arms) {
          const armLabel = tbl.headers[colIdx] ?? `Col ${colIdx + 1}`;
          if (BOUNDED_SCALE_NON_SD_RE.test(armLabel)) continue;
          const raw = (row[colIdx] ?? "").trim();
          const pmMatch = raw.match(MEAN_PM_RE);
          if (pmMatch?.[1] && pmMatch[2]) {
            evaluateCell(rIdx, colIdx, armLabel, label, scaleSpec, pmMatch[1], pmMatch[2], nVal);
            continue;
          }
          if (!tableHasMeanSdCtx || /%/.test(raw)) continue;
          const parenMatch = raw.match(MEAN_PAREN_RE);
          if (!parenMatch?.[1] || !parenMatch[2]) continue;
          const meanCandidate = Number(parenMatch[1]);
          const dispCandidate = Number(parenMatch[2]);
          if (
            Number.isInteger(meanCandidate) &&
            meanCandidate >= 0 &&
            meanCandidate <= nVal &&
            Math.abs(dispCandidate - (100 * meanCandidate) / nVal) <= 1.5
          ) {
            continue;
          }
          evaluateCell(rIdx, colIdx, armLabel, label, scaleSpec, parenMatch[1], parenMatch[2], nVal);
        }
      } else if (rowNCol >= 0) {
        const rowNVal = parseArmSize(row[rowNCol] ?? "");
        if (rowNVal === null || rowNVal < 5) continue;
        if (meanOnlyCol >= 0 && sdOnlyCol >= 0) {
          const meanRaw = (row[meanOnlyCol] ?? "").trim();
          const sdRaw = (row[sdOnlyCol] ?? "").trim();
          if (/^[+-]?\d+(?:\.\d+)?$/.test(meanRaw) && /^\d+(?:\.\d+)?$/.test(sdRaw)) {
            evaluateCell(
              rIdx,
              sdOnlyCol,
              tbl.headers[sdOnlyCol] ?? "SD",
              label,
              scaleSpec,
              meanRaw,
              sdRaw,
              rowNVal,
            );
          }
        } else {
          for (const colIdx of combinedDispCols) {
            const armLabel = tbl.headers[colIdx] ?? `Col ${colIdx + 1}`;
            const raw = (row[colIdx] ?? "").trim();
            if (/%/.test(raw)) continue;
            const m = raw.match(MEAN_PM_RE) ?? raw.match(MEAN_PAREN_RE);
            if (m?.[1] && m[2]) {
              evaluateCell(rIdx, colIdx, armLabel, label, scaleSpec, m[1], m[2], rowNVal);
            }
          }
        }
      }
    }
  }
  return findings;
}

const DISPERSION_TABLE_RE =
  /\b(?:standard\s+deviation|std\.?\s*dev|variance|dispersion|\bsd\s+test\b)\b/i;
const PREC_COL_RE = /\b(?:precision|ppv)\b/i;
const REC_COL_RE = /\b(?:recall|sensitivity|tpr)\b/i;
const SPEC_ML_COL_RE = /\b(?:specificity|spec\.?|tnr)\b/i;
const F1_COL_RE = /\b(?:f1(?:\s*[- ]?(?:score|index|measure))?|f-measure)\b/i;
const KAPPA_COL_RE = /\b(?:kappa|cohen['’]?s?\s*kappa|κ)\b/i;
const ABBREV_ML_ACC_RE = /^(?:ac|acc\.?)(?:\s*\([^)]*\))?(?:\s*%)?$/i;
const ABBREV_ML_PREC_RE = /^(?:pr|pre\.?)(?:\s*\([^)]*\))?(?:\s*%)?$/i;
const ABBREV_ML_REC_RE = /^(?:sn|sn\s*\/\s*re|rec\.?)(?:\s*\([^)]*\))?(?:\s*%)?$/i;
const ABBREV_ML_SPEC_RE = /^(?:sp)(?:\s*\([^)]*\))?(?:\s*%)?$/i;
const ABBREV_ML_F1_RE = /^(?:f1s)(?:\s*\([^)]*\))?(?:\s*%)?$/i;
const ML_AVG_OR_CV_TABLE_RE =
  /\b(?:k-?fold|\d+-?fold|cross-?validation|macro(?:-|\s)?avg|weighted(?:-|\s)?avg|multi-?class|one-?vs-?rest|ovr\b|balanced\s+acc)/i;

export function scanMlClassificationTables(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    if (DISPERSION_TABLE_RE.test(tbl.caption)) continue;
    const normHeaders = tbl.headers.map((h) => h.replace(/_/g, " ").trim());
    const isSlashSensRec = (nh: string) =>
      ABBREV_ML_REC_RE.test(nh) || /\b(?:sensitivity|sens\.?)\s*\/\s*(?:recall|rec\.?)\b/i.test(nh);
    let abbrevHits = 0;
    for (let i = 0; i < tbl.headers.length; i++) {
      const rawH = tbl.headers[i] ?? "";
      const nh = normHeaders[i] ?? "";
      if (SKIP_DIAG_COL_RE.test(rawH) && !isSlashSensRec(nh)) continue;
      if (
        ACC_RE.test(nh) ||
        PREC_COL_RE.test(nh) ||
        REC_COL_RE.test(nh) ||
        SPEC_ML_COL_RE.test(nh) ||
        F1_COL_RE.test(nh) ||
        /\bmcc\b/i.test(nh) ||
        ABBREV_ML_ACC_RE.test(nh) ||
        ABBREV_ML_PREC_RE.test(nh) ||
        ABBREV_ML_REC_RE.test(nh) ||
        ABBREV_ML_SPEC_RE.test(nh) ||
        ABBREV_ML_F1_RE.test(nh)
      ) {
        abbrevHits++;
      }
    }
    const allowAbbrev = abbrevHits >= 3;

    const colMap: Record<string, number> = {};
    tbl.headers.forEach((h, i) => {
      const nh = normHeaders[i] ?? "";
      if (SKIP_DIAG_COL_RE.test(h) && !isSlashSensRec(nh)) return;
      if (colMap.acc === undefined && (ACC_RE.test(nh) || (allowAbbrev && ABBREV_ML_ACC_RE.test(nh)))) {
        colMap.acc = i;
      } else if (colMap.prec === undefined && (PREC_COL_RE.test(nh) || (allowAbbrev && ABBREV_ML_PREC_RE.test(nh)))) {
        colMap.prec = i;
      } else if (colMap.rec === undefined && (REC_COL_RE.test(nh) || (allowAbbrev && ABBREV_ML_REC_RE.test(nh)))) {
        colMap.rec = i;
      } else if (colMap.spec === undefined && (SPEC_ML_COL_RE.test(nh) || (allowAbbrev && ABBREV_ML_SPEC_RE.test(nh)))) {
        colMap.spec = i;
      } else if (colMap.f1 === undefined && (F1_COL_RE.test(nh) || (allowAbbrev && ABBREV_ML_F1_RE.test(nh)))) {
        colMap.f1 = i;
      } else if (
        colMap.kappa === undefined &&
        KAPPA_COL_RE.test(nh) &&
        !/\b(?:weighted|quadratic|linear|fleiss|krippendorff|gwet|kw|κw|κ_w)\b/i.test(nh)
      ) {
        colMap.kappa = i;
      }
    });
    const hasF1Triplet =
      colMap.prec !== undefined &&
      colMap.rec !== undefined &&
      colMap.f1 !== undefined;
    const hasKappaAcc =
      colMap.kappa !== undefined && colMap.acc !== undefined;
    const hasAbbrevAccSensSpec =
      allowAbbrev &&
      colMap.acc !== undefined &&
      colMap.rec !== undefined &&
      colMap.spec !== undefined;
    if (!hasF1Triplet && !hasKappaAcc && !hasAbbrevAccSensSpec) continue;

    const metricCols = [colMap.acc, colMap.prec, colMap.rec, colMap.spec, colMap.f1].filter(
      (c): c is number => c !== undefined,
    );
    const anyHdrPct = metricCols.some((c) => /%/.test(tbl.headers[c] ?? ""));
    const rawSamples: Array<{ value: number; isPct: boolean }> = [];
    for (const row of tbl.rows) {
      for (const c of metricCols) {
        const p = parseFirstProbability(row[c] ?? "");
        if (p) rawSamples.push(p);
      }
    }
    const tableIsPct =
      anyHdrPct ||
      rawSamples.some((p) => p.isPct) ||
      rawSamples.filter((p) => p.value > 10 && p.value <= 100.5).length >= 2;

    const sampleAccs: number[] = [];
    for (const row of tbl.rows) {
      if (colMap.acc !== undefined) {
        const p = parseFirstProbability(row[colMap.acc] ?? "");
        if (p) sampleAccs.push(p.isPct || tableIsPct || p.value > 1.05 ? p.value / 100 : p.value);
      }
    }
    if (sampleAccs.length >= 2 && sampleAccs.every((v) => v < 0.25)) continue;

    const tableMeta = `${tbl.caption} ${tbl.headers.join(" ")}`;
    const isCvOrMultiTable = ML_AVG_OR_CV_TABLE_RE.test(tableMeta);

    for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row) continue;
      const rowLabel = (row[0] ?? `Row ${rIdx + 1}`).slice(0, 60);

      const oobChecks: Array<[string, number | undefined]> = [
        ["Accuracy", colMap.acc],
        ["Precision", colMap.prec],
        ["Recall/Sensitivity", colMap.rec],
        ["Specificity", colMap.spec],
        ["F1", colMap.f1],
      ];
      for (const [mName, col] of oobChecks) {
        if (col === undefined || col >= row.length) continue;
        const rawCell = (row[col] ?? "").trim();
        const p = parseFirstProbability(rawCell);
        if (!p) continue;
        const colPct = tableIsPct || p.isPct || /%/.test(tbl.headers[col] ?? "");
        const upper = colPct ? 100.5 : 1.005;
        const maxPlausible = colPct ? 1000 : 10;
        if ((p.value > upper && p.value < maxPlausible) || p.value < -0.005) {
          findings.push({
            id: `ml-tbl-oob-${tbl.id}-${rIdx}-${col}`,
            detector: "ml_metrics",
            label: `Table ${mName} outside valid ${colPct ? "[0%, 100%]" : "[0, 1]"} range`,
            severity: "CRITICAL",
            excerpt: `${rowLabel}: ${tbl.headers[col] ?? mName}=${rawCell}`,
            reported: `${mName} = ${rawCell}`,
            computed: colPct ? `${mName} ∈ [0%, 100%]` : `${mName} ∈ [0, 1]`,
            explanation: `${mName} is a bounded classification ratio restricted strictly to ${colPct ? "[0%, 100%]" : "[0, 1]"}; printed value ${rawCell} is mathematically impossible.`,
            assumption: `Applies when ${tbl.headers[col] ?? mName} reports a standard ${colPct ? "percentage" : "unit-interval"} classification metric.`,
          });
        }
      }

      const getProbWithHalf = (col: number | undefined): { v: number; h: number; raw: string } | null => {
        if (col === undefined || col >= row.length) return null;
        const rawCell = row[col] ?? "";
        const p = parseFirstProbability(rawCell);
        if (!p) return null;
        const isPct = p.isPct || tableIsPct || /%/.test(tbl.headers[col] ?? "");
        const scale = isPct ? 100 : 1;
        const v = p.value / scale;
        if (v < -1 || v > 1.005) return null;
        const rawNum = cellPrefix(rawCell, ["±", "(", "["]).replace(/%$/, "").trim();
        const h = roundingHalfStep(rawNum) / scale;
        return { v, h, raw: rawNum };
      };

      const accP = getProbWithHalf(colMap.acc);
      const precP = getProbWithHalf(colMap.prec);
      const recP = getProbWithHalf(colMap.rec);
      const specP = getProbWithHalf(colMap.spec);
      const f1P = getProbWithHalf(colMap.f1);
      const kappaP = getProbWithHalf(colMap.kappa);
      const acc = accP?.v ?? null;
      const prec = precP?.v ?? null;
      const rec = recP?.v ?? null;
      const spec = specP?.v ?? null;
      const f1 = f1P?.v ?? null;
      const kappa = kappaP?.v ?? null;

      if (prec !== null && rec !== null && rec === 0 && prec > 0.05) {
        findings.push({
          id: `ml-tbl-zrec-${tbl.id}-${rIdx}`,
          detector: "ml_metrics",
          label: "Table reports positive Precision alongside zero Recall",
          severity: "CRITICAL",
          excerpt: `${rowLabel}: P=${precP?.raw ?? prec.toFixed(3)}, R=${recP?.raw ?? "0"}`,
          reported: `Precision = ${precP?.raw ?? prec.toFixed(3)}, Recall = ${recP?.raw ?? "0"}`,
          computed: "Recall = 0 implies TP = 0, forcing Precision = 0 (or undefined 0/0)",
          explanation: `A recall of 0 requires zero true positives (TP = 0), which mathematically prevents positive precision (${prec.toFixed(3)} > 0) on the same evaluation set.`,
          assumption:
            "Applies when Precision and Recall evaluate the same classifier predictions and Recall = 0 is exact (not a tiny non-zero rate rounded to 0).",
        });
      }

      if (
        hasAbbrevAccSensSpec &&
        !isCvOrMultiTable &&
        acc !== null &&
        rec !== null &&
        spec !== null &&
        rec > 0.05 &&
        spec > 0.05
      ) {
        const lo = Math.min(rec, spec);
        const hi = Math.max(rec, spec);
        if (acc > hi + 0.015 || acc < lo - 0.015) {
          const sc = tableIsPct ? 100 : 1;
          const u = tableIsPct ? "%" : "";
          findings.push({
            id: `ml-tbl-acc-range-${tbl.id}-${rIdx}`,
            detector: "clinical_bayes",
            label: "Table diagnostic accuracy outside [Sens, Spec]",
            severity: "CRITICAL",
            excerpt: `${rowLabel}: Sens=${(rec * sc).toFixed(2)}${u}, Spec=${(spec * sc).toFixed(2)}${u}, Acc=${(acc * sc).toFixed(2)}${u}`,
            reported: `${(acc * sc).toFixed(2)}${u}`,
            computed: `[${(lo * sc).toFixed(2)}${u}, ${(hi * sc).toFixed(2)}${u}]`,
            explanation: `On any single binary confusion matrix, accuracy is a convex combination of sensitivity and specificity and cannot lie outside [${(lo * sc).toFixed(2)}${u}, ${(hi * sc).toFixed(2)}${u}].`,
            assumption:
              "Applies to single-evaluation binary classification accuracy, sensitivity, and specificity.",
          });
        }
      }

      if (
        precP !== null &&
        recP !== null &&
        f1P !== null &&
        prec !== null &&
        rec !== null &&
        f1 !== null &&
        prec > 0 &&
        rec > 0 &&
        f1 > 0
      ) {
        const hm = (2 * prec * rec) / (prec + rec);
        const pHi = Math.min(1, prec + precP.h);
        const rHi = Math.min(1, rec + recP.h);
        const hmMax = (2 * pHi * rHi) / (pHi + rHi);
        if (f1 > hm + 0.004 && f1 - f1P.h > hmMax + 0.004) {
          const copiedAcc = acc !== null && Math.abs(f1 - acc) < 1e-6;
          findings.push({
            id: `ml-tbl-f1-${tbl.id}-${rIdx}`,
            detector: "ml_metrics",
            label: copiedAcc
              ? "Table F1 equals Accuracy and exceeds harmonic upper bound"
              : "Table F1 exceeds harmonic upper bound",
            severity: "CRITICAL",
            excerpt: `${rowLabel}: Acc=${acc !== null ? acc.toFixed(3) : "—"}, P=${prec.toFixed(3)}, R=${rec.toFixed(3)}, F1=${f1.toFixed(3)}`,
            reported: `F1 = ${f1.toFixed(3)}`,
            computed: `≤ ${hm.toFixed(3)} (harmonic mean of P=${prec.toFixed(3)}, R=${rec.toFixed(3)})`,
            explanation: copiedAcc && acc !== null
              ? `Reported F1 (${f1.toFixed(3)}) is verbatim identical to Accuracy (${acc.toFixed(3)}) and exceeds the harmonic upper bound 2PR/(P+R) = ${hm.toFixed(3)}, which holds even under k-fold CV averaging by Jensen's inequality.`
              : `Reported F1 (${f1.toFixed(3)}) exceeds the harmonic upper bound 2PR/(P+R) = ${hm.toFixed(3)} (which cannot be exceeded by k-fold CV averaging by Jensen's inequality).`,
            assumption:
              "Applies to binary or matched-weight macro F1 computed from the same precision and recall.",
            proof: {
              method: "f1Bound",
              inputs: [Number(prec.toFixed(3)), Number(rec.toFixed(3)), 3],
              reported: f1.toFixed(3),
              operator: "=",
            },
          });
        }
      }

      if (acc !== null && kappa !== null && acc > 0 && kappa > acc + 0.002) {
        findings.push({
          id: `ml-tbl-kappa-${tbl.id}-${rIdx}`,
          detector: "ml_metrics",
          label: "Table Cohen's kappa exceeds Accuracy",
          severity: "CRITICAL",
          excerpt: `${rowLabel}: Accuracy=${acc.toFixed(3)}, Kappa=${kappa.toFixed(3)}`,
          reported: `Kappa = ${kappa.toFixed(3)}`,
          computed: `≤ ${acc.toFixed(3)} (Accuracy)`,
          explanation: `Cohen's kappa = (Acc − p_e) / (1 − p_e) cannot exceed Accuracy (${acc.toFixed(3)}) for any non-negative chance agreement p_e ≥ 0; printed Kappa = ${kappa.toFixed(3)} would require negative chance agreement.`,
          assumption:
            "Applies to standard unweighted Cohen's kappa on the same evaluation set as Accuracy.",
        });
      }
    }
  }
  return findings;
}

const STRICT_PVAL_COL_RE =
  /^(?:p[\s._-]*val(?:ue)?s?|adj(?:usted)?\.?\s*p[\s._-]*val(?:ue)?s?|p[\s._-]*adj|sig\.?\s*\(\s*p\s*\))(?:\s*\([^)]*\))?$/i;
const SKIP_PVAL_COL_RE = /(?:log|%|×\s*10|x\s*10|10\s*[\^−-]|rank|count|score|index)/i;
const SKIP_PVAL_ROW_RE = /\b(?:total|sum|overall\s+n|sample\s+size|df|degrees?\s+of\s+freedom)\b/i;

export function scanTabularOutOfRangePValues(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    const pCols: number[] = [];
    const hasStatTableCue =
      /\b(?:se|s\.?e\.?|ci|95\s*%|a?or|a?hr|a?rr|beta|β|b\s*\(\s*se\s*\)|cohen|wald|est(?:imate)?|coef|regression|anova|model)\b/i.test(
        `${tbl.caption} ${tbl.headers.join(" ")}`,
      );
    for (let c = 0; c < tbl.headers.length; c++) {
      const h = (tbl.headers[c] ?? "").trim();
      if (!h || SKIP_PVAL_COL_RE.test(h)) continue;
      if (STRICT_PVAL_COL_RE.test(h) || (hasStatTableCue && /^p$/i.test(h))) {
        pCols.push(c);
      }
    }
    if (!pCols.length) continue;

    for (const col of pCols) {
      const colHeader = (tbl.headers[col] ?? "p-Value").trim();
      const parsedNums: Array<{ rIdx: number; val: number; raw: string; hasDot: boolean }> = [];
      for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || col >= row.length) continue;
        const rowLabel = (row[0] ?? `Row ${rIdx + 1}`).trim();
        if (SKIP_PVAL_ROW_RE.test(rowLabel)) continue;
        const raw = (row[col] ?? "").trim().replace(/[*†‡§]+$/g, "").trim();
        if (!raw || /[%eE±<>≤≥,/×]/.test(raw)) continue;
        const normRaw = raw
          .replace(/[\u2010\u2011\u2012\u2013\u2014\u2212]/g, "-")
          .replace(/^([+-])\s+(?=\d|\.)/, "$1");
        if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(normRaw)) continue;
        const val = Number(normRaw);
        if (!Number.isFinite(val)) continue;
        parsedNums.push({ rIdx, val, raw: normRaw, hasDot: normRaw.includes(".") });
      }
      if (!parsedNums.some((x) => x.hasDot && x.val >= 0 && x.val <= 1)) continue;
      const oobCount = parsedNums.filter(
        (x) => (x.val > 1.005 && x.hasDot) || x.val < -0.001,
      ).length;
      if (parsedNums.length >= 4 && oobCount * 2 > parsedNums.length) {
        continue;
      }

      for (const item of parsedNums) {
        if ((item.val > 1.005 && item.val < 100 && item.hasDot) || item.val < -0.001) {
          const row = tbl.rows[item.rIdx];
          const rowLabel = (row?.[0] ?? `Row ${item.rIdx + 1}`).slice(0, 60);
          findings.push({
            id: `tbl-pval-oob-${tbl.id}-${item.rIdx}-${col}`,
            detector: "clinical_ci_p",
            label: `Table p-value outside [0, 1] (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: `${rowLabel}: ${colHeader}=${item.raw}`,
            reported: `${colHeader} = ${item.raw}`,
            computed: "p ∈ [0, 1]",
            explanation: `A statistical p-value is a probability strictly bounded in [0, 1]; reported ${colHeader} = ${item.raw} in a column containing decimal probabilities is mathematically impossible.`,
            assumption:
              "Applies when the column reports standard p-values on [0, 1] rather than −log10(p) or scaled percentages.",
          });
        }
      }
    }
  }
  return findings;
}

const PRE_POST_DIFF_RE = /\b(?:mean\s+diff\w*|diff(?:erence)?|change|delta|Δ)\b/i;
const MEAN_SD_CELL_RE =
  /([−+-]?\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:±|\+\/-)\s*(\d+(?:,\d{3})*(?:\.\d+)?)/;
const INLINE_CI_CELL_RE =
  /([−+-]?\d+\.\d+)\s*[([]\s*(?:95%\s*CI\s*[:=]?\s*)?([−+-]?\d+(?:\.\d+)?)\s*(?:to|–|—|-|,)\s*([−+-]?\d+(?:\.\d+)?)\s*[)\]]/i;
const TABLE_CI_CONTEXT_RE =
  /(?:95\s*%\s*ci|\bci\b|confidence\s+interval|\b(?:or|aor|hr|ahr|rr|irr|odds\s+ratio|hazard\s+ratio|sensitivity|specificity|ppv|npv|auc|cui)\b)/i;
const MEDIAN_IQR_ROW_RE =
  /\b(?:median|iqr|interquartile|range|min[\s-]*max|percentile|quartile|25%|75%)\b/i;
const NNT_COL_OR_ROW_RE =
  /\b(?:nnt[bh]?|nnh|number\s+needed\s+to\s+(?:treat|harm|screen))\b/i;
const NON_CI_INLINE_COL_RE =
  /(?:\b(?:f\s*(?:test|value|stat\w*)?\s*\(\s*df|welch['’´`]?s?\s*(?:f|anova)|df\s*1\s*[,;]\s*df\s*2|(?:t|z|χ\s*[²2]|chi\s*2?|h|u|w)\s*\(\s*df|nnt[bh]?|nnh|number\s+needed\s+to\s+(?:treat|harm|screen))\b|^(?:se|s\.?e\.?|std\.?\s*err(?:or)?|p[\s-]*val(?:ue)?|p)\s*[[(]\s*(?:95\s*%\s*)?(?:ci|confidence\s+interval)|(?:90|99|97\.5)\s*%|(?:5\s*\/\s*95|10\s*\/\s*90|25\s*\/\s*75|5th\s*[-–/]\s*95th)|(?:^|[\s_,(-])(?:max|min)(?=$|[\s_),\]])|feasible\s+parameter\s+sets?)/i;
const NON_CI_PERCENTILE_TABLE_RE =
  /(?:5\s*\/\s*95|10\s*\/\s*90|25\s*\/\s*75|5th\s*[-–/]\s*95th|\bpercentiles?\b|(?:^|[\s_,(-])(?:max|min)(?=$|[\s_),\]])|feasible\s+parameter\s+sets?)/i;
const NON_CI_INLINE_ROW_RE =
  /\b(?:welch['’´`]?s?\s*f|f\s*\(\s*df|anova\s*f|nnt[bh]?|nnh|number\s+needed\s+to\s+(?:treat|harm|screen))\b/i;

function roundingHalfStep(raw: string): number {
  const dot = raw.indexOf(".");
  const places = dot === -1 ? 0 : raw.length - dot - 1;
  return 0.5 * 10 ** -places;
}

const PRE_POST_BASE_HEAD_RE =
  /\b(?:base(?:line)?|pre|before|week\s*0|day\s*0|month\s*0)\b/i;
const PRE_POST_END_HEAD_RE =
  /\b(?:post|after|end(?:point)?|final|\d+[\s-]*(?:weeks?|wks?|months?|mos?|days?)|weeks?\s*\d+|months?\s*\d+|days?\s*\d+|follow)\b/i;
const STACKED_SUBROW_CI_RE =
  /^\(\s*([−+-]?\d+(?:\.\d+)?)\s*(?:to|–|—|-|,)\s*([−+-]?\d+(?:\.\d+)?)\s*\)$/;
const WBC_SKIP_COL_RE =
  /\b(?:visit|normal|range|ref(?:erence)?|unit|p[\s-]?val|n|ri|lower|upper|min(?:imum)?|max(?:imum)?|lrl|url|ci|sd|sem|se|iqr|percentile|quantile)\b/i;

export function scanPrePostTriangleInequality(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    for (let r = 0; r + 2 < tbl.rows.length; r++) {
      const r0 = tbl.rows[r];
      const r1 = tbl.rows[r + 1];
      const r2 = tbl.rows[r + 2];
      if (!r0 || !r1 || !r2) continue;
      if (r0.length !== r1.length || r1.length !== r2.length || r0.length < 2) continue;
      const lbl0 = (r0[0] ?? "").trim();
      const lbl1 = (r1[0] ?? "").trim();
      const lbl2 = (r2[0] ?? "").trim();
      if (!PRE_POST_DIFF_RE.test(lbl2) || PRE_POST_DIFF_RE.test(lbl0) || PRE_POST_DIFF_RE.test(lbl1)) {
        continue;
      }
      for (let c = 1; c < r0.length; c++) {
        const m0 = (r0[c] ?? "").match(MEAN_SD_CELL_RE);
        const m1 = (r1[c] ?? "").match(MEAN_SD_CELL_RE);
        const m2 = (r2[c] ?? "").match(MEAN_SD_CELL_RE);
        if (!m0?.[2] || !m1?.[2] || !m2?.[2]) continue;
        const s0 = Number(m0[2].replace(/,/g, ""));
        const s1 = Number(m1[2].replace(/,/g, ""));
        const s2 = Number(m2[2].replace(/,/g, ""));
        if (!(s0 > 0 && s1 > 0 && s2 > 0)) continue;
        const impliedR = (s0 * s0 + s1 * s1 - s2 * s2) / (2 * s0 * s1);
        if (Math.abs(impliedR) <= 1.02) continue;
        const h0 = roundingHalfStep(m0[2]);
        const h1 = roundingHalfStep(m1[2]);
        const h2 = roundingHalfStep(m2[2]);
        const corners: [number, number, number][] = [
          [Math.max(1e-9, s0 - h0), s1 + h1, s2 + h2],
          [s0 + h0, Math.max(1e-9, s1 - h1), s2 + h2],
          [Math.max(1e-9, s0 - h0), Math.max(1e-9, s1 - h1), Math.max(1e-9, s2 - h2)],
          [s0 + h0, s1 + h1, Math.max(1e-9, s2 - h2)],
        ];
        const minAbsR = Math.min(
          ...corners.map(([a, b, d]) => Math.abs((a * a + b * b - d * d) / (2 * a * b))),
        );
        if (minAbsR <= 1.01) continue;
        const arm = (tbl.headers[c] || `Col ${c + 1}`).slice(0, 40);
        const rowTag = `${(r0[0] ?? "").trim()} / ${lbl2}`.slice(0, 60);
        findings.push({
          id: `clin-tri-${tbl.id}-${r}-${c}`,
          detector: "clinical_ci_p",
          label: "Pre/post/change SD violates Cauchy–Schwarz triangle inequality",
          severity: "CRITICAL",
          excerpt: `${rowTag} (${arm}): SD0=${m0[2]}, SD1=${m1[2]}, SDΔ=${m2[2]}`,
          reported: `SDΔ = ${m2[2]} (with SD0 = ${m0[2]}, SD1 = ${m1[2]})`,
          computed: `SDΔ ∈ [${Math.abs(s0 - s1).toFixed(2)}, ${(s0 + s1).toFixed(2)}]; implied r = ${impliedR >= 0 ? "+" : ""}${impliedR.toFixed(3)}`,
          explanation: `By the triangle inequality for paired differences, SD(X1 − X0) must lie in [|SD0 − SD1|, SD0 + SD1] = [${Math.abs(s0 - s1).toFixed(2)}, ${(s0 + s1).toFixed(2)}]. The reported spreads imply a scale-invariant correlation r = ${impliedR >= 0 ? "+" : ""}${impliedR.toFixed(3)} (impossible regardless of SD vs SEM).`,
          assumption:
            "Applies when baseline, follow-up, and change rows summarize the same paired participants on the same scale.",
        });
      }
    }

    const headerCandidates: string[][] = [
      tbl.headers,
      ...(tbl.rows.length > 1 && tbl.rows[0] ? [tbl.rows[0]] : []),
    ];
    for (let hi = 0; hi < headerCandidates.length; hi++) {
      const hdr = headerCandidates[hi] ?? [];
      const startRow = hi === 0 ? 0 : 1;
      for (let c = 1; c + 2 < hdr.length; c++) {
        const h0 = hdr[c] ?? "";
        const h1 = hdr[c + 1] ?? "";
        const h2 = hdr[c + 2] ?? "";
        if (
          !PRE_POST_BASE_HEAD_RE.test(h0) ||
          !PRE_POST_END_HEAD_RE.test(h1) ||
          !PRE_POST_DIFF_RE.test(h2)
        ) {
          continue;
        }
        for (let r = startRow; r < tbl.rows.length; r++) {
          const row = tbl.rows[r];
          if (!row) continue;
          const m0 = (row[c] ?? "").trim().replace(/[−–—]/g, "-").match(MEAN_SD_CELL_RE);
          const m1 = (row[c + 1] ?? "").trim().replace(/[−–—]/g, "-").match(MEAN_SD_CELL_RE);
          const m2 = (row[c + 2] ?? "").trim().replace(/[−–—]/g, "-").match(MEAN_SD_CELL_RE);
          if (!m0?.[2] || !m1?.[2] || !m2?.[2]) continue;
          const s0 = Number(m0[2]);
          const s1 = Number(m1[2]);
          const s2 = Number(m2[2]);
          if (!(s0 > 0 && s1 > 0 && s2 > 0)) continue;
          const minSdC = Math.abs(s1 - s0);
          if (minSdC <= s2 + Math.max(0.05, 0.15 * s2)) continue;
          const impliedR = (s0 * s0 + s1 * s1 - s2 * s2) / (2 * s0 * s1);
          const rowLabel = (row[0] ?? `Row ${r + 1}`).trim().slice(0, 60);
          const armTag = (tbl.headers[c] || h0).trim().slice(0, 40);
          findings.push({
            id: `clin-tri-col-${tbl.id}-${r}-${c}`,
            detector: "clinical_ci_p",
            label: "Pre/post/change SD violates Cauchy–Schwarz triangle inequality",
            severity: "CRITICAL",
            excerpt: `${rowLabel} (${armTag}): SD0=${m0[2]}, SD1=${m1[2]}, SDΔ=${m2[2]}`,
            reported: `SDΔ = ${m2[2]} (with SD0 = ${m0[2]}, SD1 = ${m1[2]})`,
            computed: `SDΔ ≥ |SD1 − SD0| = ${minSdC.toFixed(2)}; implied r = ${impliedR >= 0 ? "+" : ""}${impliedR.toFixed(3)}`,
            explanation: `By the triangle inequality for paired differences, SD(X1 − X0) must be at least |SD1 − SD0| = ${minSdC.toFixed(2)} versus printed ${m2[2]} (scale-invariant implied correlation r = ${impliedR >= 0 ? "+" : ""}${impliedR.toFixed(3)}).`,
            assumption:
              "Applies when Baseline, Follow-up, and Change columns summarize the same paired participants on the same scale.",
          });
        }
      }
    }
  }
  return findings;
}

const GAIN_MEAN_EXCL_RE =
  /\b(?:adjusted|ancova|ls[- ]?mean|least[- ]?squares?|estimated\s+marginal|emm|%\s*change|percent(?:age)?\s+change|relative\s+change|fold[- ]?change|effect\s+size|cohen|hedges|standardized|z[- ]?score|log\s*2|geometric|median|iqr)\b/i;
const GAIN_BASE_HEAD_RE = /\b(?:pre[- ]?test|baseline|pre[- ]?intervention|pre)\b/i;
const GAIN_END_HEAD_RE = /\b(?:post[- ]?test|follow[- ]?up|post[- ]?intervention|post)\b/i;
const GAIN_DIFF_HEAD_RE = /\b(?:mean\s+diff\w*|diff(?:erence)?|change|gain|delta|Δ)\b/i;

function parsePlainCellMean(raw: string): { val: number; half: number; raw: string } | null {
  const cleaned = raw.trim().replace(/[−–—]/g, "-");
  if (!cleaned || /%/.test(cleaned)) return null;
  const m = cleaned.match(/^(-?\d+(?:\.\d+)?)(?:\s*(?:±|\(\s*\d|\[\s*-?\d))?/);
  if (!m?.[1]) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val)) return null;
  return { val, half: roundingHalfStep(m[1]), raw: m[1] };
}

export function scanPrePostGainMeanClosure(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    const headerBlob = `${tbl.caption} ${tbl.notes ?? ""} ${tbl.headers.join(" ")} ${(tbl.rows[0] ?? []).join(" ")}`;
    if (GAIN_MEAN_EXCL_RE.test(headerBlob)) continue;

    const hdr = tbl.headers;
    const sub = tbl.rows[0] ?? [];
    const candidates: Array<{
      cPre: number;
      cPost: number;
      cGain: number;
      startRow: number;
    }> = [];

    for (let c = 1; c + 2 < hdr.length; c++) {
      if (
        GAIN_BASE_HEAD_RE.test(hdr[c] ?? "") &&
        GAIN_END_HEAD_RE.test(hdr[c + 1] ?? "") &&
        GAIN_DIFF_HEAD_RE.test(hdr[c + 2] ?? "")
      ) {
        candidates.push({ cPre: c, cPost: c + 1, cGain: c + 2, startRow: 0 });
      }
    }

    if (sub.length >= 6) {
      let cPre = -1;
      let cPost = -1;
      let cGain = -1;
      for (let c = 0; c < hdr.length; c++) {
        const h = (hdr[c] ?? "").trim();
        if (cPre === -1 && GAIN_BASE_HEAD_RE.test(h)) cPre = c;
        else if (cPre >= 0 && cPost === -1 && GAIN_END_HEAD_RE.test(h)) cPost = c;
        else if (cPost >= 0 && cGain === -1 && GAIN_DIFF_HEAD_RE.test(h)) cGain = c;
      }
      const isMeanSub = (idx: number) =>
        /^(?:m|mean)$/i.test((sub[idx] ?? "").trim());
      if (cPre >= 0 && cPost > cPre && cGain > cPost && isMeanSub(cPre) && isMeanSub(cPost) && isMeanSub(cGain)) {
        candidates.push({ cPre, cPost, cGain, startRow: 1 });
      } else if (sub.length >= 7) {
        const meanCols: number[] = [];
        for (let c = 0; c + 1 < sub.length; c++) {
          if (/^(?:m|mean)$/i.test((sub[c] ?? "").trim()) && /^(?:sd|s\.d\.|se|sem)$/i.test((sub[c + 1] ?? "").trim())) {
            meanCols.push(c);
          }
        }
        if (
          meanCols.length === 3 &&
          GAIN_BASE_HEAD_RE.test(hdr.join(" ")) &&
          GAIN_END_HEAD_RE.test(hdr.join(" ")) &&
          GAIN_DIFF_HEAD_RE.test(hdr.join(" "))
        ) {
          const [m0, m1, m2] = meanCols;
          if (m0 !== undefined && m1 !== undefined && m2 !== undefined) {
            candidates.push({ cPre: m0, cPost: m1, cGain: m2, startRow: 1 });
          }
        }
      }
    }

    for (const cand of candidates) {
      let consistentRows = 0;
      const mismatches: Array<{
        r: number;
        label: string;
        pre: { val: number; half: number; raw: string };
        post: { val: number; half: number; raw: string };
        gain: { val: number; half: number; raw: string };
        expected: number;
        delta: number;
      }> = [];

      for (let r = cand.startRow; r < tbl.rows.length; r++) {
        const row = tbl.rows[r];
        if (!row) continue;
        const pre = parsePlainCellMean(row[cand.cPre] ?? "");
        const post = parsePlainCellMean(row[cand.cPost] ?? "");
        const gain = parsePlainCellMean(row[cand.cGain] ?? "");
        if (!pre || !post || !gain) continue;
        const diffPostMinusPre = post.val - pre.val;
        const diffPreMinusPost = pre.val - post.val;
        const tol = Math.max(
          0.05,
          2 * (pre.half + post.half + gain.half) + 0.02 * Math.max(Math.abs(pre.val), Math.abs(post.val)),
        );
        const err1 = Math.abs(diffPostMinusPre - gain.val);
        const err2 = Math.abs(diffPreMinusPost - gain.val);
        if (Math.min(err1, err2) <= tol) {
          consistentRows += 1;
        } else {
          const label = [row[0], row[1]]
            .map((x) => (x ?? "").trim())
            .filter((x) => x && parsePlainCellMean(x) === null)
            .join(" / ")
            .slice(0, 60) || `Row ${r + 1}`;
          mismatches.push({
            r,
            label,
            pre,
            post,
            gain,
            expected: diffPostMinusPre,
            delta: err1,
          });
        }
      }

      if (consistentRows < 1) continue;
      for (const mm of mismatches) {
        findings.push({
          id: `clin-gain-${tbl.id}-${mm.r}-${cand.cGain}`,
          detector: "clinical_ci_p",
          label: `Pretest/Posttest/Gain mean mismatch (${mm.label})`,
          severity: mm.delta >= 0.25 ? "CRITICAL" : "HIGH",
          excerpt: `${mm.label}: Pre=${mm.pre.raw}, Post=${mm.post.raw}, Gain=${mm.gain.raw}`,
          reported: `Gain = ${mm.gain.raw} (with Pre = ${mm.pre.raw}, Post = ${mm.post.raw})`,
          computed: `Post − Pre = ${mm.expected.toFixed(2)} (Δ = ${mm.delta.toFixed(2)})`,
          explanation: `In ${tbl.id} (${mm.label}), Posttest (${mm.post.raw}) minus Pretest (${mm.pre.raw}) equals ${mm.expected.toFixed(2)}, contradicting printed Gain = ${mm.gain.raw} while ${consistentRows} sibling row(s) in the same table satisfy Gain = Post − Pre.`,
          assumption:
            "Applies when Pretest, Posttest, and Gain columns report unadjusted means for the same complete paired sample (check for attrition between pre and post).",
        });
      }
    }
  }
  return findings;
}

export function scanTablePointOutsideCi(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  for (const tbl of tables) {
    if (VE_HINT_RE.test(tbl.caption) || tbl.headers.some((h) => VE_HINT_RE.test(h))) {
      continue;
    }
    const headerBlob = tbl.headers.join(" ");
    const hasCiContext = TABLE_CI_CONTEXT_RE.test(tbl.caption + " " + headerBlob);

    const UNSTD_EST_HEAD_RE =
      /^(?:b|est(?:imate)?|est\.?|unstandardized\s+(?:b|est(?:imate)?|coeff\w*)|effect|β|beta|std\.?\s*β|standardized\s+β|coef(?:f(?:icient)?)?)$/i;
    const estCols = tbl.headers
      .map((h, i) => ((BETA_HEAD_RE.test(h) || RATIO_HEAD_RE.test(h)) && !CI_HEAD_RE.test(h) ? i : -1))
      .filter((i) => i >= 0);
    const allAltEstCols = tbl.headers
      .map((h, i) =>
        (UNSTD_EST_HEAD_RE.test(h.trim()) || BETA_HEAD_RE.test(h) || RATIO_HEAD_RE.test(h)) &&
        !CI_HEAD_RE.test(h)
          ? i
          : -1,
      )
      .filter((i) => i >= 0);
    const ciCols = tbl.headers
      .map((h, i) => (CI_HEAD_RE.test(h) && !/90%|99%|97\.5%/.test(h) ? i : -1))
      .filter((i) => i >= 0);
    const estCol = estCols.length === 1 ? estCols[0] : undefined;
    const ciCol = ciCols.length === 1 ? ciCols[0] : undefined;
    if (
      estCol !== undefined &&
      ciCol !== undefined &&
      !NNT_COL_OR_ROW_RE.test(tbl.headers[estCol] ?? "") &&
      !NNT_COL_OR_ROW_RE.test(tbl.headers[ciCol] ?? "")
    ) {
      const seCol = tbl.headers.findIndex((h) => /^(?:se|std\.?\s*err(?:or)?)$/i.test(h.trim()));
      const pCol = tbl.headers.findIndex((h) => P_HEAD_RE.test(h) && !CI_HEAD_RE.test(h));
      for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (
          !row ||
          F_TEST_ROW.test(row[0] ?? "") ||
          NNT_COL_OR_ROW_RE.test(row[0] ?? "") ||
          isSpanningRow(row) ||
          estCol >= row.length ||
          ciCol >= row.length
        ) {
          continue;
        }
        const est = parseStrictNumber(row[estCol] ?? "");
        const ciTxt = (row[ciCol] ?? "").trim();
        if (/^[+-]?(?:\d|\.\d).*?[([]/.test(ciTxt)) continue;
        const ci = parseCiBounds(ciTxt);
        if (est === null || !ci) continue;
        const [lo, hi] = ci;
        if (lo > hi + 0.005 && hasCiContext && !MEDIAN_IQR_ROW_RE.test(tbl.headers[ciCol] ?? "")) {
          const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 60);
          const key = `rev-sep:${tbl.id}:${rIdx}:${est}:${lo}:${hi}`;
          if (!seen.has(key)) {
            seen.add(key);
            const tolRev = Math.max(0.002, 0.005 * (lo - hi));
            const outsideSwapped = est < hi - tolRev || est > lo + tolRev;
            findings.push({
              id: `clin-rev-sep-ci-${tbl.id}-${rIdx}`,
              detector: "clinical_ci_p",
              label: "Reversed 95% CI bounds (lower limit exceeds upper limit)",
              severity: outsideSwapped ? "CRITICAL" : "HIGH",
              excerpt: `${rowLabel}: ${est} (95% CI ${lo} to ${hi})`,
              reported: `${est} (95% CI ${lo} to ${hi})`,
              computed: `Lower bound (${lo}) must be ≤ upper bound (${hi})`,
              explanation: outsideSwapped
                ? `The printed 95% confidence interval has lower bound ${lo} > upper bound ${hi}, and point estimate ${est} also sits outside [${hi}, ${lo}], ruling out a benign high-to-low display convention.`
                : `The printed 95% confidence interval has lower bound ${lo} > upper bound ${hi}; verify whether the bounds are transposed or intentionally printed high-to-low.`,
              assumption:
                "Confirm the CI column reports standard low-to-high confidence limits for the paired point estimate.",
            });
          }
          continue;
        }
        if (hi <= lo) continue;
        if (
          !BETA_HEAD_RE.test(tbl.headers[estCol] ?? "") &&
          est > 0 &&
          lo > 0 &&
          est <= 50 &&
          hi <= 200
        ) {
          continue;
        }
        const tol = Math.max(0.015, 0.01 * (hi - lo));
        if (est < lo - tol || est > hi + tol) {
          if (lo > 0 && Math.abs(est) <= 10) {
            const expEst = Math.exp(est);
            if (expEst >= lo - tol && expEst <= hi + tol) continue;
          }
          const siblingFits = allAltEstCols.some((altIdx) => {
            if (altIdx === estCol || altIdx >= row.length) return false;
            const altVal = parseStrictNumber(row[altIdx] ?? "");
            if (altVal === null) return false;
            if (altVal >= lo - tol && altVal <= hi + tol) return true;
            if (lo > 0 && Math.abs(altVal) <= 10) {
              const expAlt = Math.exp(altVal);
              if (expAlt >= lo - tol && expAlt <= hi + tol) return true;
            }
            return false;
          });
          if (siblingFits) continue;
          const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 60);
          const key = `sep:${tbl.id}:${rIdx}:${est}:${lo}:${hi}`;
          if (seen.has(key)) continue;
          seen.add(key);
          let waldNote = "";
          if (seCol >= 0 && seCol < row.length) {
            const se = parseStrictNumber(row[seCol] ?? "");
            if (se !== null && se > 0) {
              const pWald = pFromZ(Math.abs(est) / se);
              const pRep = pCol >= 0 && pCol < row.length ? row[pCol] : "";
              waldNote = ` Wald z = ${(est / se).toFixed(2)} implies p = ${pWald.toFixed(4)}${pRep ? ` (printed p = ${pRep})` : ""}.`;
            }
          }
          findings.push({
            id: `clin-sep-ci-${tbl.id}-${rIdx}`,
            detector: "regression_table",
            label: "Regression estimate sits outside its own 95% CI",
            severity: "CRITICAL",
            excerpt: `${rowLabel}: ${est} (95% CI ${lo} to ${hi})`,
            reported: `${est} (95% CI ${lo} to ${hi})`,
            computed: `Must sit in [${lo}, ${hi}]`,
            explanation: `Reported point estimate (${est}) lies strictly outside its printed 95% confidence interval [${lo}, ${hi}].${waldNote}`,
            assumption:
              "Confirm the estimate and 95% CI columns belong to the same model term.",
            proof: {
              method: "ciBound",
              inputs: [lo, hi],
              reported: String(est),
              operator: "=",
            },
          });
        }
      }
    }

    const hasIntervalCells =
      hasCiContext ||
      tbl.rows.some((r) =>
        r.some(
          (c) =>
            INLINE_CI_CELL_RE.test(c) ||
            STACKED_SUBROW_CI_RE.test(c.trim().replace(/[−–—]/g, "-")),
        ),
      );
    const firstRowStr = (tbl.rows[0] ?? []).join(" ");
    const isPercentileOrExtremaTable =
      !hasCiContext &&
      NON_CI_PERCENTILE_TABLE_RE.test(`${tbl.caption} ${headerBlob} ${firstRowStr}`);
    if (!hasIntervalCells || isPercentileOrExtremaTable) continue;
    for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || F_TEST_ROW.test(row[0] ?? "") || isSpanningRow(row)) continue;
      const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 60);
      if (MEDIAN_IQR_ROW_RE.test(rowLabel) || NON_CI_INLINE_ROW_RE.test(rowLabel)) continue;
      for (let cIdx = 1; cIdx < row.length; cIdx++) {
        const rawColHdr = (tbl.headers[cIdx] ?? "").trim();
        const subColHdr = rIdx > 0 ? (tbl.rows[0]?.[cIdx] ?? "").trim() : "";
        const colHdr = rawColHdr ? `${rawColHdr} ${subColHdr}`.trim() : subColHdr;
        if (MEDIAN_IQR_ROW_RE.test(colHdr) || NON_CI_INLINE_COL_RE.test(colHdr)) continue;
        const cell = (row[cIdx] ?? "")
          .trim()
          .replace(/[\u2010\u2011\u2012\u2013\u2014\u2212]/g, "-")
          .replace(/↓\s*(?=\d|\.\d)/g, "-")
          .replace(/(^|[\s([,;:])-\s+(?=\d|\.\d)/g, "$1-");
        if (/[([]\s*[−+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?\s*[)\]]/.test(cell)) continue;
        const m = cell.match(INLINE_CI_CELL_RE);
        if (!m?.[1] || !m[2] || !m[3]) continue;
        if (!m[2].includes(".") && !m[3].includes(".")) continue;
        const mIdx = m.index ?? 0;
        const beforeMatch = cell.slice(0, mIdx).trimEnd();
        if (/(?:^|[\s;,])p\s*[=<>≤≥]\s*$/i.test(beforeMatch)) continue;
        const pmPrefix = beforeMatch.match(/([−+-]?\d+(?:\.\d+)?)\s*(?:±|\+\/-)$/);
        const estRaw = pmPrefix?.[1] ?? m[1];
        const est = Number(estRaw.replace("−", "-"));
        const lo = Number(m[2].replace("−", "-"));
        const hi = Number(m[3].replace("−", "-"));
        if (!Number.isFinite(est) || !Number.isFinite(lo) || !Number.isFinite(hi)) continue;
        if (lo > hi + 0.005) {
          if (!hasCiContext || !m[2].includes(".") || !m[3].includes(".")) continue;
          const key = `rev-inl:${tbl.id}:${rIdx}:${cIdx}:${est}:${lo}:${hi}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const tolRev = Math.max(0.002, 0.005 * (lo - hi));
          const outsideSwapped = est < hi - tolRev || est > lo + tolRev;
          findings.push({
            id: `clin-rev-ci-${tbl.id}-${rIdx}-${cIdx}`,
            detector: "clinical_ci_p",
            label: "Reversed 95% CI bounds (lower limit exceeds upper limit)",
            severity: outsideSwapped ? "CRITICAL" : "HIGH",
            excerpt: `${rowLabel}: ${m[0]}`,
            reported: m[0],
            computed: `Lower bound (${lo}) must be ≤ upper bound (${hi})`,
            explanation: outsideSwapped
              ? `The printed 95% confidence interval has lower bound ${lo} > upper bound ${hi}, and point estimate ${est} also sits outside [${hi}, ${lo}], ruling out a benign high-to-low display convention.`
              : `The printed 95% confidence interval has lower bound ${lo} > upper bound ${hi}; verify whether the bounds are transposed or intentionally printed high-to-low.`,
            assumption:
              "Confirm the bracketed interval reports standard low-to-high confidence limits for the paired point estimate.",
          });
          continue;
        }
        if (hi <= lo) continue;
        const roundTol =
          roundingHalfStep(estRaw) +
          Math.max(roundingHalfStep(m[2]), roundingHalfStep(m[3]));
        const tol = Math.max(0.002, 0.005 * (hi - lo), roundTol + 1e-6);
        if (est >= lo - tol && est <= hi + tol) continue;
        const priorCellText =
          cIdx >= 2 ? (row[cIdx - 1] ?? "").trim().replace(/[−–—]/g, "-") : "";
        const priorEstMatch =
          beforeMatch.match(/(?:^|[\s;,])([+-]?\d+(?:\.\d+)?)$/) ??
          priorCellText.match(/^([+-]?\d+(?:\.\d+)?)$/);
        if (priorEstMatch?.[1] && est > 0) {
          const priorEst = Number(priorEstMatch[1]);
          const impliedZ = (hi - lo) / (2 * est);
          if (
            Number.isFinite(priorEst) &&
            priorEst >= lo - tol &&
            priorEst <= hi + tol &&
            impliedZ >= 1.55 &&
            impliedZ <= 2.65
          ) {
            continue;
          }
        }
        const key = `inl:${tbl.id}:${rIdx}:${cIdx}:${est}:${lo}:${hi}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const isHundredXScale =
          est > 1 &&
          est <= 100 &&
          lo >= 0 &&
          hi <= 1.05 &&
          est / 100 >= lo - 0.02 &&
          est / 100 <= hi + 0.02;
        if (isHundredXScale) {
          findings.push({
            id: `clin-scale-ci-${tbl.id}-${rIdx}-${cIdx}`,
            detector: "clinical_ci_p",
            label: "Percent estimate paired with proportion 95% CI (100× scale mix-up)",
            severity: "MEDIUM",
            excerpt: `${rowLabel}: ${m[0]}`,
            reported: m[0],
            computed: `${(est / 100).toFixed(3)} sits inside [${lo}, ${hi}]`,
            explanation: `The printed estimate (${est}) appears to be on a 0–100% percentage scale while its bracketed interval [${lo}, ${hi}] is on a 0–1 proportion scale (${(est / 100).toFixed(3)} ∈ [${lo}, ${hi}]).`,
            assumption:
              "Consistent with a unit-formatting mix-up rather than an out-of-bounds calculation.",
          });
        } else {
          findings.push({
            id: `clin-inl-ci-${tbl.id}-${rIdx}-${cIdx}`,
            detector: "clinical_ci_p",
            label: "Table point estimate sits outside its own 95% CI",
            severity: "CRITICAL",
            excerpt: `${rowLabel}: ${m[0]}`,
            reported: m[0],
            computed: `Must sit in [${lo}, ${hi}]`,
            explanation: `Printed point estimate (${est}) lies strictly outside its bracketed interval [${lo}, ${hi}] in a CI-reporting table.`,
            assumption:
              "Confirm the bracketed interval is a confidence interval for the paired point estimate and not an IQR or separate column.",
            proof: {
              method: "ciBound",
              inputs: [lo, hi],
              reported: String(est),
              operator: "=",
            },
          });
        }
      }
    }

    for (let rIdx = 0; rIdx + 1 < tbl.rows.length; rIdx++) {
      const r1 = tbl.rows[rIdx];
      const r2 = tbl.rows[rIdx + 1];
      if (!r1 || !r2) continue;
      if ((r2[0] ?? "").trim() !== "" || r1.length !== r2.length) continue;
      if (MEDIAN_IQR_ROW_RE.test(r1[0] ?? "")) continue;
      for (let cIdx = 1; cIdx < r1.length; cIdx++) {
        const s1 = (r1[cIdx] ?? "").trim().replace(/[−–—]/g, "-");
        const s2 = (r2[cIdx] ?? "").trim().replace(/[−–—]/g, "-");
        if (!/^[+-]?\d+(?:\.\d+)?$/.test(s1)) continue;
        const mci = s2.match(STACKED_SUBROW_CI_RE);
        if (!mci?.[1] || !mci[2]) continue;
        const est = Number(s1);
        const lo = Number(mci[1]);
        const hi = Number(mci[2]);
        if (!Number.isFinite(est) || !Number.isFinite(lo) || !Number.isFinite(hi)) {
          continue;
        }
        if (hi <= lo) continue;
        const tol = Math.max(0.002, 0.005 * (hi - lo));
        if (est >= lo - tol && est <= hi + tol) continue;
        const key = `stk:${tbl.id}:${rIdx}:${cIdx}:${est}:${lo}:${hi}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const rowLabel = (r1[0] ?? `Row ${rIdx + 1}`).trim().slice(0, 60);
        const colHead = (tbl.headers[cIdx] ?? `Col ${cIdx + 1}`).trim().slice(0, 40);
        findings.push({
          id: `clin-stk-ci-${tbl.id}-${rIdx}-${cIdx}`,
          detector: "clinical_ci_p",
          label: "Table point estimate sits outside its stacked sub-row 95% CI",
          severity: "CRITICAL",
          excerpt: `${rowLabel} (${colHead}): ${s1} ${s2}`,
          reported: `${s1} ${s2}`,
          computed: `Must sit in [${lo}, ${hi}]`,
          explanation: `Printed point estimate (${est}) in ${tbl.id} (${rowLabel}, ${colHead}) lies strictly outside its stacked sub-row interval [${lo}, ${hi}].`,
          assumption:
            "Confirm the stacked parenthesized interval beneath the estimate is its 95% confidence interval rather than a range or IQR.",
          proof: {
            method: "ciBound",
            inputs: [lo, hi],
            reported: String(est),
            operator: "=",
          },
        });
      }
    }
  }
  return findings;
}

export function scanProbabilityCiBounds(tables: ParsedTextTable[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();

  const NON_UNIT_SCALE_CAP_RE = /\b(?:1\s*[-–—]\s*(?:5|7|10)\s*(?:point\s+)?scale|likert)\b/i;
  const NON_DIAG_PROB_HEAD_RE =
    /(?:\bsensitivity\s+(?:analys\w*|model\w*|test\w*|check\w*|cohort|set|result\w*)\b|\brelative\s+(?:sens\w*|spec\w*|ppv|npv|acc\w*|auc)\b|\blogit\b|[-‐‑]sensitive\b|\bspecific\s+(?:ige|igg|igm|antibod\w*|antigen\w*|protein\w*|milk|binding|mortality|survival|risk|rate)\b|\b(?:aor|or|ahr|hr|arr|rr|irr|odds\s+ratio|hazard\s+ratio|risk\s+ratio)\b)/i;
  const NON_DIAG_PROB_ROW_RE = /^(?:lr\s*[+-]|a?or|a?hr|a?rr|irr)\b/i;
  const PURE_ADJ_CI_HEAD_RE =
    /^(?:95\s*%\s*ci|ci\s*\(?\s*95\s*%\s*\)?|95\s*%\s*confidence\s+interval|confidence\s+interval|\bci\b)$/i;
  for (const tbl of tables) {
    if (NON_UNIT_SCALE_CAP_RE.test(tbl.caption)) continue;
    const metricPairs: Array<{ metricCol: number; ciCol: number | null; name: string }> = [];
    for (let idx = 0; idx < tbl.headers.length; idx++) {
      const h = tbl.headers[idx] ?? "";
      if (!PROB_METRIC_HEAD_RE.test(h) || SKIP_DIAG_COL_RE.test(h) || NON_DIAG_PROB_HEAD_RE.test(h)) {
        continue;
      }
      const nextH = (tbl.headers[idx + 1] ?? "").trim();
      const hasInlineCiHeader = CI_HEAD_RE.test(h);
      metricPairs.push({
        metricCol: idx,
        ciCol: !hasInlineCiHeader && PURE_ADJ_CI_HEAD_RE.test(nextH) ? idx + 1 : null,
        name: h.trim(),
      });
    }
    if (!metricPairs.length) continue;

    for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || isSpanningRow(row)) continue;
      if (NON_DIAG_PROB_ROW_RE.test((row[0] ?? "").trim())) continue;
      const rowLabel = row
        .slice(0, 2)
        .map((c) => c.trim())
        .filter(Boolean)
        .join(" / ")
        .slice(0, 60) || `Row ${rIdx + 1}`;

      for (const { metricCol, ciCol, name } of metricPairs) {
        if (metricCol >= row.length) continue;
        const estCell = (row[metricCol] ?? "").trim();
        const estParsed = parseFirstProbability(estCell);
        if (!estParsed || estParsed.isPct) continue;
        const est = estParsed.value;
        if (est <= 0 || est > 1.001) continue;

        const estHasInlineBracket = /[[(]/.test(estCell);
        let ciCell = estCell;
        if (!estHasInlineBracket && ciCol !== null && ciCol < row.length) {
          const adjTxt = (row[ciCol] ?? "").trim();
          if (/^[+-]?(?:\d|\.\d).*?[([]/.test(adjTxt)) continue;
          ciCell = adjTxt;
        }
        const bounds = parseCiBounds(ciCell);
        if (!bounds) continue;
        const [lo, hi] = bounds;
        if (lo < 0 || lo > 1.0 || hi <= 1.002 || hi >= 2.0) continue;

        const key = `${tbl.id}:${rIdx}:${metricCol}:${est}:${lo}:${hi}`;
        if (seen.has(key)) continue;
        seen.add(key);

        findings.push({
          id: `clin-prob-ci-${tbl.id}-${metricCol}-${rIdx}`,
          detector: "clinical_ci_p",
          label: "Bounded [0, 1] metric 95% CI exceeds 1.00",
          severity: "HIGH",
          excerpt: `${rowLabel} (${name}): ${est} (95% CI ${lo}–${hi})`,
          reported: `${name} = ${est} (95% CI ${lo}–${hi})`,
          computed: "Upper bound must be ≤ 1.000",
          explanation: `${name} is strictly bounded in [0, 1], yet its printed 95% CI upper limit (${hi}) exceeds 1.000 by +${(hi - 1).toFixed(3)}, indicating an untransformed normal-approximation Wald interval without logit/arcsine transformation or truncation.`,
          assumption:
            "Applies to probability-scale [0, 1] diagnostic metrics rather than percentage-scale values or unbounded ratios.",
        });
      }
    }
  }

  return findings;
}

export function scanAnovaEtaSquaredTables(
  tables: ParsedTextTable[],
  fullText: string,
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const DF_HEAD_RE = /^(?:df|d\.f\.|df\s*1)$/i;
  const F_HEAD_RE = /^(?:f|f[\s-]*(?:val(?:ue)?|stat(?:istic)?|ratio))$/i;
  const ETA_HEAD_RE =
    /(?:partial\s*(?:eta|η)\s*(?:squared|sq\.?|2|²)|η\s*p?\s*[2²]|eta\s*p?\s*(?:squared|sq\.?|2|²))/i;

  const proseByDf1 = new Map<number, Array<{ df2: number; f: number }>>();
  for (const m of fullText.matchAll(
    /F\s*\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)\s*=\s*(\d+(?:\.\d+)?)/g,
  )) {
    const df1 = Number(m[1]);
    const df2 = Number(m[2]);
    const f = Number(m[3]);
    if (!Number.isFinite(df1) || !Number.isFinite(df2) || !Number.isFinite(f)) continue;
    if (df1 <= 0 || df2 < 2 || f <= 0) continue;
    const key = Math.round(df1 * 100);
    const list = proseByDf1.get(key) ?? [];
    list.push({ df2, f });
    proseByDf1.set(key, list);
  }

  for (const tbl of tables) {
    const dfCol = tbl.headers.findIndex((h) => DF_HEAD_RE.test(h.trim()));
    const fCol = tbl.headers.findIndex((h) => F_HEAD_RE.test(h.trim()));
    const etaCol = tbl.headers.findIndex((h) => ETA_HEAD_RE.test(h.trim()));
    if (dfCol < 0 || fCol < 0 || etaCol < 0) continue;

    let tableErrorDf: number | null = null;
    for (const row of tbl.rows) {
      const label = (row[0] ?? "").trim();
      if (/^(?:error|residual|within)/i.test(label)) {
        const shift = row.length - tbl.headers.length;
        const idx = dfCol + (Math.abs(shift) <= 1 ? shift : 0);
        const dfVal = parseStrictNumber(row[idx] ?? "");
        if (dfVal !== null && dfVal >= 2) {
          tableErrorDf = dfVal;
          break;
        }
      }
    }

    for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || isSpanningRow(row)) continue;
      const rawShift = row.length - tbl.headers.length;
      if (Math.abs(rawShift) > 1) continue;
      const shift = rawShift;
      const dfIdx = dfCol + shift;
      const fIdx = fCol + shift;
      const etaIdx = etaCol + shift;
      if (
        dfIdx < 0 ||
        fIdx < 0 ||
        etaIdx < 0 ||
        Math.max(dfIdx, fIdx, etaIdx) >= row.length
      ) {
        continue;
      }

      const df1 = parseStrictNumber(row[dfIdx] ?? "");
      const fVal = parseStrictNumber(row[fIdx] ?? "");
      const etaRep = parseStrictNumber(row[etaIdx] ?? "");
      if (
        df1 === null ||
        fVal === null ||
        etaRep === null ||
        df1 <= 0 ||
        df1 > 50 ||
        fVal <= 0 ||
        etaRep <= 0 ||
        etaRep > 1
      ) {
        continue;
      }

      const proseHits = proseByDf1.get(Math.round(df1 * 100)) ?? [];
      let df2: number | null = tableErrorDf;
      let df2Source = "table error row";
      if (df2 === null && proseHits.length > 0) {
        const exactMatch = proseHits.find((h) => Math.abs(h.f - fVal) <= 0.15);
        if (exactMatch) {
          df2 = exactMatch.df2;
          df2Source = `prose F(${df1}, ${df2}) = ${exactMatch.f}`;
        } else {
          const counts = new Map<number, number>();
          for (const h of proseHits) {
            counts.set(h.df2, (counts.get(h.df2) ?? 0) + 1);
          }
          let bestDf2 = -1;
          let bestCnt = 0;
          for (const [k, cnt] of counts.entries()) {
            if (cnt > bestCnt) {
              bestCnt = cnt;
              bestDf2 = k;
            }
          }
          if (bestCnt >= 2 && bestDf2 >= 2) {
            df2 = bestDf2;
            df2Source = `modal prose df2 = ${bestDf2}`;
          }
        }
      }
      if (df2 === null) continue;

      const etaComp = (fVal * df1) / (fVal * df1 + df2);
      const diff = Math.abs(etaRep - etaComp);
      if (diff <= 0.05) continue;

      const labelParts =
        shift === 1
          ? [(row[0] ?? "").trim(), (row[1] ?? "").trim()].filter(Boolean)
          : [(row[0] ?? "").trim()].filter(Boolean);
      const rowLabel = labelParts.join(" — ").slice(0, 60) || `Row ${rIdx + 1}`;
      findings.push({
        id: `clin-anova-eta-${tbl.id}-${rIdx}`,
        detector: "anova_eta",
        label: "ANOVA table partial η² contradicts F and degrees of freedom",
        severity: diff >= 0.12 ? "CRITICAL" : "HIGH",
        excerpt: `${rowLabel}: df=${df1}, F=${fVal}, partial η²=${etaRep} (error df=${df2})`,
        reported: `partial η² = ${etaRep}`,
        computed: `partial η² = ${etaComp.toFixed(3)} (Δ = ${diff.toFixed(3)})`,
        explanation: `Using F(${df1}, ${df2}) = ${fVal} (${df2Source}), exact partial η² = (F × df1) / (F × df1 + df2) = ${etaComp.toFixed(3)}, contradicting printed partial η² = ${etaRep} (difference ${diff.toFixed(3)}).`,
        assumption:
          "Assumes standard fixed-effects ANOVA partial η² using the matched denominator df2.",
        proof: {
          method: "eta",
          inputs: [fVal, df1, df2],
          reported: String(etaRep),
          operator: "=",
        },
      });
    }
  }

  return findings;
}

function normDupHdr(h: string): string {
  return h
    .toLowerCase()
    .replace(/\b(?:mean|sd|se|m)\s*\(\s*(?:sd|se)\s*\)/g, "")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

export function scanCrossTableDuplicatedColumns(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (tables.length < 2) return findings;

  const colProfiles: Array<{
    tblIdx: number;
    tbl: ParsedTextTable;
    colIdx: number;
    header: string;
    tokens: Map<string, string>;
  }> = [];

  for (let tIdx = 0; tIdx < tables.length; tIdx++) {
    const tbl = tables[tIdx];
    if (!tbl) continue;
    const maxCols = Math.max(
      tbl.headers.length,
      ...tbl.rows.map((r) => r.length),
    );
    for (let c = 0; c < maxCols; c++) {
      const tokens = new Map<string, string>();
      let leadingDecimalCount = 0;
      let allSecondPctLike = true;
      for (const row of tbl.rows) {
        if (isSpanningRow(row)) continue;
        const rowLbl = (row[0] ?? "").toLowerCase();
        if (/\bn\s*\(\s*%\s*\)|%/.test(rowLbl)) continue;
        const raw = (row[c] ?? "").trim();
        const m = MEAN_SPREAD_CELL_RE.exec(raw);
        if (!m?.[1] || !m[2]) continue;
        if (!m[1].includes(".") && !m[2].includes(".")) continue;
        if (m[1].includes(".")) leadingDecimalCount++;
        const secondVal = Number(m[2]);
        if (!Number.isFinite(secondVal) || secondVal > 100) allSecondPctLike = false;
        const key = `${Number(m[1])}|${secondVal}`;
        if (!tokens.has(key)) tokens.set(key, raw);
      }
      if (tokens.size >= 8 && !(leadingDecimalCount === 0 && allSecondPctLike)) {
        colProfiles.push({
          tblIdx: tIdx,
          tbl,
          colIdx: c,
          header: (tbl.headers[c] || `Col ${c + 1}`).trim(),
          tokens,
        });
      }
    }
  }

  const emittedPairs = new Set<string>();
  for (let i = 0; i < colProfiles.length; i++) {
    const a = colProfiles[i];
    if (!a) continue;
    for (let j = i + 1; j < colProfiles.length; j++) {
      const b = colProfiles[j];
      if (!b || a.tblIdx === b.tblIdx) continue;
      const ha = normDupHdr(a.header);
      const hb = normDupHdr(b.header);
      if (ha.length >= 3 && ha === hb && !/^col\d+$/.test(ha)) continue;
      const shared: string[] = [];
      for (const [k, raw] of a.tokens.entries()) {
        if (b.tokens.has(k)) shared.push(raw);
      }
      const minSize = Math.min(a.tokens.size, b.tokens.size);
      const overlap = minSize > 0 ? shared.length / minSize : 0;
      if (shared.length >= 8 && overlap >= 0.5) {
        const pairKey = `${a.tbl.id}:${a.colIdx}:${b.tbl.id}:${b.colIdx}`;
        if (emittedPairs.has(pairKey)) continue;
        emittedPairs.add(pairKey);
        findings.push({
          id: `clin-xtab-dup-${a.tbl.id}-${a.colIdx}-${b.tbl.id}-${b.colIdx}`,
          detector: "cross_table_dup",
          label: "Duplicated mean (spread) column across distinct tables",
          severity: "CRITICAL",
          excerpt: `${a.tbl.id} col ${a.colIdx + 1} (${a.header}) ↔ ${b.tbl.id} col ${b.colIdx + 1} (${b.header}): ${shared.length}/${minSize} matches (${shared.slice(0, 4).join(", ")})`,
          reported: `${shared.length}/${minSize} identical mean (spread) entries (${(overlap * 100).toFixed(1)}%)`,
          computed: "Distinct tables/arms should not repeat verbatim decimal mean (SD/SE) columns",
          explanation: `${shared.length} of ${minSize} decimal mean (spread) values (${(overlap * 100).toFixed(1)}%) in ${b.tbl.id} column ${b.colIdx + 1} ("${b.header}") match ${a.tbl.id} column ${a.colIdx + 1} ("${a.header}") verbatim (e.g. ${shared.slice(0, 4).join(", ")}). Verify whether one table column was copied from a different arm or timepoint.`,
          assumption:
            "Verify the two tables do not intentionally reprint the exact same baseline subgroup column.",
        });
      }
    }
  }

  return findings;
}

export function scanRegressionSignConflicts(tables: ParsedTextTable[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];

  for (const tbl of tables) {
    const candidates: Array<{ row: string[]; startDataRow: number }> = [
      { row: tbl.headers, startDataRow: 0 },
    ];
    for (let r = 0; r < Math.min(3, tbl.rows.length); r++) {
      const candidateRow = tbl.rows[r];
      if (candidateRow) candidates.push({ row: candidateRow, startDataRow: r + 1 });
    }

    let subHeader: string[] | null = null;
    let startDataRow = 0;
    let pairs: Array<[number, number]> = [];
    for (const cand of candidates) {
      const found: Array<[number, number]> = [];
      for (let i = 0; i + 1 < cand.row.length; i++) {
        const h1 = (cand.row[i] ?? "").trim();
        const h2 = (cand.row[i + 1] ?? "").trim();
        if (REG_B_HEAD_RE.test(h1) && REG_T_HEAD_RE.test(h2)) {
          found.push([i, i + 1]);
          i++;
        }
      }
      if (found.length > 0) {
        subHeader = cand.row;
        startDataRow = cand.startDataRow;
        pairs = found;
        break;
      }
    }
    if (!subHeader || pairs.length === 0) continue;

    const parentHeaderRow =
      startDataRow >= 2
        ? tbl.rows[startDataRow - 2]
        : startDataRow === 1
          ? tbl.headers
          : null;

    const unsignedTCols = new Set<number>();
    for (const [bCol, tCol] of pairs) {
      let negBPosT = 0;
      let negTCount = 0;
      for (let rIdx = startDataRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row?.length || isSpanningRow(row)) continue;
        const shift =
          row.length === subHeader.length
            ? 0
            : row.length === subHeader.length + 1
              ? 1
              : row.length === subHeader.length - 1
                ? -1
                : 0;
        const bIdx = bCol + shift;
        const tIdx = tCol + shift;
        if (bIdx < 0 || tIdx < 0 || bIdx >= row.length || tIdx >= row.length) continue;
        const bVal = parseStrictNumber(row[bIdx] ?? "");
        const tVal = parseStrictNumber(row[tIdx] ?? "");
        if (bVal === null || tVal === null) continue;
        if (tVal < -0.05) negTCount++;
        if (bVal < -0.05 && tVal >= 0.5) negBPosT++;
      }
      if (negTCount === 0 && negBPosT >= 2) {
        unsignedTCols.add(tCol);
      }
    }

    let currentGroup = "";
    for (let rIdx = startDataRow; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row?.length) continue;
      if (isSpanningRow(row)) {
        const label = row.find((c) => c.trim())?.trim() ?? "";
        if (label) currentGroup = label.slice(0, 45);
        continue;
      }
      const shift =
        row.length === subHeader.length
          ? 0
          : row.length === subHeader.length + 1
            ? 1
            : row.length === subHeader.length - 1
              ? -1
              : 0;
      const baseLabel = (row[0] || `Row ${rIdx + 1}`).trim().slice(0, 45);
      const rowLabel = currentGroup ? `${currentGroup} / ${baseLabel}` : baseLabel;

      for (const [bCol, tCol] of pairs) {
        if (unsignedTCols.has(tCol)) continue;
        const bIdx = bCol + shift;
        const tIdx = tCol + shift;
        if (bIdx < 0 || tIdx < 0 || bIdx >= row.length || tIdx >= row.length) continue;
        const bVal = parseStrictNumber(row[bIdx] ?? "");
        const tVal = parseStrictNumber(row[tIdx] ?? "");
        if (bVal === null || tVal === null) continue;
        if (Math.abs(bVal) < 0.05 || Math.abs(tVal) < 0.5) continue;
        if (bVal * tVal >= 0) continue;

        const outcomeCtx =
          parentHeaderRow?.[bCol]?.trim() ||
          parentHeaderRow?.[Math.max(0, bCol - 1)]?.trim() ||
          `cols ${bCol + 1}-${tCol + 1}`;
        const tHdr = (subHeader[tCol] ?? "t").trim();
        const bHdr = (subHeader[bCol] ?? "B").trim();
        findings.push({
          id: `clin-reg-sign-${tbl.id}-${bCol}-${rIdx}`,
          detector: "regression_table",
          label: "Regression coefficient B and t/z statistic have opposite signs",
          severity: "CRITICAL",
          excerpt: `${rowLabel} (${outcomeCtx}): ${bHdr}=${row[bIdx]?.trim()}, ${tHdr}=${row[tIdx]?.trim()}`,
          reported: `${bHdr} = ${bVal}, ${tHdr} = ${tVal}`,
          computed: `t = B / SE must share the sign of B (SE > 0)`,
          explanation: `Because standard error SE is strictly positive, the test statistic ${tHdr} = ${bHdr} / SE must have the exact same sign as ${bHdr}. Printed ${bHdr} = ${bVal} and ${tHdr} = ${tVal} have opposite signs, indicating a sign drop, transposition, or copy-paste error.`,
          assumption:
            "Applies to linear/generalized regression tables reporting a coefficient B (or β) paired with its own t or z test statistic.",
        });
      }
    }
  }

  return findings;
}

export function scanMeanDiffCiPContradictions(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const SKIP_P_HEAD_RE =
    /\b(?:overall|trend|global|interaction|heterogeneity|adjusted|fdr|bonferroni|holm|q-?value|symmetry|mcnemar|bowker|homogeneity|equivalence|tost)\b/i;

  for (const tbl of tables) {
    const headerBlob = tbl.headers.join(" ");
    const tableDesc = `${tbl.caption} ${headerBlob}`;
    if (
      VE_HINT_RE.test(tableDesc) ||
      RATIO_HEAD_RE.test(tableDesc) ||
      /90\s*%|99\s*%|97\.5\s*%|bonferroni|fdr|adjusted\s*p|q-?value|holm/i.test(tableDesc)
    ) {
      continue;
    }

    const pCols: number[] = [];
    const ciCols: number[] = [];
    for (let i = 0; i < tbl.headers.length; i++) {
      const h = tbl.headers[i] ?? "";
      if (P_HEAD_RE.test(h) && !CI_HEAD_RE.test(h) && !SKIP_P_HEAD_RE.test(h)) {
        pCols.push(i);
      } else if (
        CI_HEAD_RE.test(h) &&
        !RATIO_HEAD_RE.test(h) &&
        !/90\s*%|99\s*%|97\.5\s*%/i.test(h) &&
        !/\b(?:kappa|icc|agreement)\b|κ/i.test(h) &&
        !NNT_COL_OR_ROW_RE.test(h)
      ) {
        ciCols.push(i);
      }
    }
    if (!pCols.length || !ciCols.length) continue;

    const pColSet = new Set(pCols);
    const pairs: Array<[number, number]> = [];
    for (const ciCol of ciCols) {
      if (pColSet.has(ciCol + 1)) pairs.push([ciCol, ciCol + 1]);
      else if (pColSet.has(ciCol - 1)) pairs.push([ciCol, ciCol - 1]);
      else if (pCols.length === 1 && ciCols.length === 1 && pCols[0] !== undefined) {
        pairs.push([ciCol, pCols[0]]);
      }
    }
    if (!pairs.length) continue;

    for (const [ciCol, pCol] of pairs) {
      let lastRowLabel = "";
      for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row?.length || F_TEST_ROW.test(row[0] ?? "") || isSpanningRow(row)) continue;
        if (ciCol >= row.length || pCol >= row.length) continue;
        const rawLabel = (row[0] ?? "").trim();
        if (rawLabel) lastRowLabel = rawLabel.slice(0, 50);
        const subLabel = row[1] && !rawLabel ? row[1].trim().slice(0, 20) : "";
        const rowLabel =
          rawLabel || (lastRowLabel && subLabel ? `${lastRowLabel} (${subLabel})` : `Row ${rIdx + 1}`);
        if (MEDIAN_IQR_ROW_RE.test(rowLabel)) continue;

        const ciCell = (row[ciCol] ?? "").trim();
        const ci = parseCiBounds(ciCell);
        if (!ci) continue;
        const [lo, hi] = ci;
        if (!(lo < 0 && hi > 0 && hi > lo)) continue;

        const est = parseStrictNumber(cellPrefix(ciCell, ["(", "["]));
        if (est === null || est < lo || est > hi) continue;

        const pv = parseTablePValue(row[pCol] ?? "");
        if (!pv) continue;
        if (!(pv.op === "=" || pv.op === "<" || pv.op === "<=") || pv.value > 0.045) {
          continue;
        }

        const se = (hi - lo) / (2 * 1.959964);
        if (se <= 1e-6) continue;
        const pImp = pFromZ(Math.abs(est) / se);
        if (pImp <= 0.15) continue;

        findings.push({
          id: `clin-md-cip-${tbl.id}-${ciCol}-${rIdx}`,
          detector: "clinical_ci_p",
          label: "Mean-difference 95% CI straddles 0 with significant p-value",
          severity: "CRITICAL",
          excerpt: `${rowLabel}: ${ciCell}, p ${pv.op} ${pv.value}`,
          reported: `${ciCell} with p ${pv.op} ${pv.value}`,
          computed: `95% CI straddles 0 (Wald-implied p ≈ ${pImp.toFixed(4)})`,
          explanation: `The printed 95% confidence interval [${lo}, ${hi}] broadly straddles the null value 0 (Wald-implied p ≈ ${pImp.toFixed(4)}), contradicting printed p ${pv.op} ${pv.value}.`,
          assumption:
            "Applies when the 95% CI and p-value test the same unadjusted two-sided difference-in-means contrast (null = 0).",
        });
      }
    }
  }

  return findings;
}

const ANOVA_SS_HEAD_RE =
  /^(?:sum\s+of\s+squares|ss|type\s+[iv]+\s+sum\s+of\s+squares)$/i;
const ANOVA_DF_HEAD_RE = /^(?:df|d\.f\.|degrees?\s+of\s+freedom)$/i;
const ANOVA_MS_HEAD_RE = /^(?:mean\s+squares?|ms)$/i;
const NEG_R2_CELL_RE = /\b[rR]\s*[²2]\s*=\s*[−-]\s*(\d*(?:\.\d+)?)/;
const R2_COL_HEAD_RE = /^(?:r\s*[²2]|r-?squared)(?:\s*\([^)]*\))?$/i;
const ADJUSTED_R2_RE =
  /\b(?:adj(?:usted)?|pseudo|delta|change|Δ|nagelkerke|cox|mcfadden|zero[- ]intercept|no[- ]intercept|without\s+intercept|through\s+the\s+origin|forced\s+through|out[- ]of[- ]sample|cross[- ]?validat\w*|predictive|predicted|test[- ]set|validation|nash[- ]?sutcliffe|\bnse\b|q\s*[²2])\b/i;
const PROSE_NEG_R2_RE = /\b([rR]\s*[²2])\s*=\s*[−-]\s*(0?\.\d+|1(?:\.0+)?)\b/g;
const MEAN_PM_SD_RE = /^(-?\d+(?:\.\d+)?)\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?)$/;

function parseLeadingTableNum(raw: string): number | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/[*†‡§⁎]+$/g, "")
    .replace(/(\d),(?=\d{3}(?:\b|\.))/g, "$1");
  const m = cleaned.match(/^([+-]?\d+(?:\.\d+)?)/);
  if (!m?.[1]) return null;
  const v = Number(m[1]);
  return Number.isFinite(v) ? v : null;
}

export function scanAnovaMeanSquareTables(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    const ssCol = tbl.headers.findIndex((h) => ANOVA_SS_HEAD_RE.test(h.trim()));
    const dfCol = tbl.headers.findIndex((h) => ANOVA_DF_HEAD_RE.test(h.trim()));
    const msCol = tbl.headers.findIndex((h) => ANOVA_MS_HEAD_RE.test(h.trim()));
    if (ssCol < 0 || dfCol < 0 || msCol < 0) continue;

    for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || isSpanningRow(row)) continue;
      const shift = row.length - tbl.headers.length;
      if (Math.abs(shift) > 1) continue;
      const ssIdx = ssCol + shift;
      const dfIdx = dfCol + shift;
      const msIdx = msCol + shift;
      if (
        ssIdx < 0 ||
        dfIdx < 0 ||
        msIdx < 0 ||
        Math.max(ssIdx, dfIdx, msIdx) >= row.length
      ) {
        continue;
      }
      const ss = parseLeadingTableNum(row[ssIdx] ?? "");
      const df = parseLeadingTableNum(row[dfIdx] ?? "");
      const ms = parseLeadingTableNum(row[msIdx] ?? "");
      if (ss === null || df === null || ms === null || ss <= 0 || df < 1 || ms <= 0) {
        continue;
      }
      const expMs = ss / df;
      const ratio = Math.max(ms / expMs, expMs / ms);
      if (ratio > 1.15 && Math.abs(ms - expMs) > 0.2) {
        const rowLabel = (row[0] ?? `Row ${rIdx + 1}`).trim();
        findings.push({
          id: `anova-ms-${findings.length + 1}`,
          detector: "anova_eta",
          label: `ANOVA Mean Square disagrees with SS / df (${tbl.id})`,
          severity: ratio >= 2 ? "CRITICAL" : "HIGH",
          excerpt: `${tbl.id} · ${rowLabel}: SS = ${ss}, df = ${df}, MS = ${ms}`,
          reported: `MS = ${ms}`,
          computed: `SS / df = ${ss} / ${df} = ${expMs.toFixed(3)} (${ratio.toFixed(2)}× difference)`,
          explanation: `In ${tbl.id} (${rowLabel}), reported Mean Square (${ms}) disagrees with SS / df = ${expMs.toFixed(3)} by a factor of ${ratio.toFixed(2)}×.`,
          assumption:
            "Assumes standard ANOVA/ANCOVA identity MS = SS / df; verify against the publisher PDF whether SS or MS carries a decimal-point error.",
        });
      }
    }
  }
  return findings;
}

export function scanNegativeRSquaredTables(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    if (ADJUSTED_R2_RE.test(`${tbl.caption} ${tbl.headers.join(" ")}`)) continue;
    const r2Cols = new Set<number>();
    for (let c = 1; c < tbl.headers.length; c++) {
      const h = (tbl.headers[c] ?? "").trim();
      if (R2_COL_HEAD_RE.test(h) && !ADJUSTED_R2_RE.test(h)) {
        r2Cols.add(c);
      }
    }
    const hitCells: string[] = [];
    for (const row of tbl.rows) {
      if (ADJUSTED_R2_RE.test(row[0] ?? "")) continue;
      for (let c = 1; c < row.length; c++) {
        const cell = row[c] ?? "";
        const m = cell.match(NEG_R2_CELL_RE);
        if (m?.[1] && Number(m[1]) >= 0.01) {
          hitCells.push(`${(row[0] ?? "").trim()}: ${cell.trim()}`);
          continue;
        }
        if (r2Cols.has(c)) {
          const val = parseLeadingTableNum(cell);
          if (val !== null && val <= -0.01 && val >= -1.05) {
            hitCells.push(`${(row[0] ?? "").trim()}: R² = ${cell.trim()}`);
          }
        }
      }
    }
    if (hitCells.length > 0) {
      findings.push({
        id: `neg-r2-${findings.length + 1}`,
        detector: "regression_table",
        label: `Negative R² / r² value in table (${tbl.id})`,
        severity: "HIGH",
        excerpt: `${tbl.id}: ${hitCells.slice(0, 4).join("; ")}`,
        reported: `${hitCells.length} negative r²/R² cell${hitCells.length === 1 ? "" : "s"}`,
        computed: "Unadjusted r² / R² must be >= 0",
        explanation: `${tbl.id} prints ${hitCells.length} negative value${hitCells.length === 1 ? "" : "s"} labelled r²/R² (${hitCells.slice(0, 3).join("; ")}), which is impossible for an unadjusted squared correlation or OLS coefficient of determination.`,
        assumption:
          "Excludes Adjusted, Pseudo, Nagelkerke, Cox-Snell, McFadden, Delta, out-of-sample, and zero-intercept R²; check whether signed correlation r was mislabelled as r².",
      });
    }
  }
  return findings;
}

function scanNegativeRSquaredProse(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const prose = text.replace(/=== TABLE[\s\S]*?(?=\n\n|$)/g, " ");
  for (const m of prose.matchAll(PROSE_NEG_R2_RE)) {
    const label = m[1] ?? "R²";
    const mag = Number(m[2]);
    if (!Number.isFinite(mag) || mag < 0.01 || mag > 1.05) continue;
    const idx = m.index ?? 0;
    const ctx = prose.slice(Math.max(0, idx - 90), Math.min(prose.length, idx + 90));
    if (ADJUSTED_R2_RE.test(ctx)) continue;
    const key = `${label.toLowerCase()}:-${m[2]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `neg-r2-prose-${findings.length + 1}`,
      detector: "regression_table",
      label: `Negative unadjusted ${label} reported in prose`,
      severity: "HIGH",
      excerpt: ctx.replace(/\s+/g, " ").trim().slice(0, 140),
      reported: `${label} = -${m[2]}`,
      computed: "Unadjusted r² / R² must lie in [0, 1]",
      explanation: `Prose reports ${label} = -${m[2]} without an Adjusted, Pseudo, Delta, out-of-sample, or zero-intercept qualifier; an unadjusted OLS coefficient of determination or squared correlation cannot be negative (often indicates signed r mislabelled as r²).`,
      assumption:
        "Excludes Adjusted, Pseudo, Delta, out-of-sample, and zero-intercept R².",
    });
    if (findings.length >= 6) break;
  }
  return findings;
}

export function scanWbcDifferentialSums(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    let neut = -1;
    let lymph = -1;
    let eos = -1;
    let mono = -1;
    let baso = -1;
    for (let r = 0; r < tbl.rows.length; r++) {
      const lbl = (tbl.rows[r]?.[0] ?? "").toLowerCase();
      if (!lbl.includes("%")) continue;
      if (/\bneutro\w*phil/.test(lbl)) neut = r;
      else if (/\blymphocyt/.test(lbl)) lymph = r;
      else if (/\beosin\w*phil/.test(lbl)) eos = r;
      else if (/\bmonocyt/.test(lbl)) mono = r;
      else if (/\bbasophil/.test(lbl)) baso = r;
    }
    if (neut < 0 || lymph < 0 || eos < 0 || mono < 0) continue;
    const maxCols = tbl.rows[neut]?.length ?? 0;
    for (let c = 1; c < maxCols; c++) {
      const colHead = (tbl.headers[c] ?? `Column ${c + 1}`).trim();
      if (WBC_SKIP_COL_RE.test(colHead)) continue;
      const nVal = parseLeadingTableNum(tbl.rows[neut]?.[c] ?? "");
      const lVal = parseLeadingTableNum(tbl.rows[lymph]?.[c] ?? "");
      const eVal = parseLeadingTableNum(tbl.rows[eos]?.[c] ?? "");
      const mVal = parseLeadingTableNum(tbl.rows[mono]?.[c] ?? "");
      if (nVal === null || lVal === null || eVal === null || mVal === null) continue;
      if (nVal < 15 || lVal < 5 || nVal > 100 || lVal > 100 || eVal < 0 || mVal < 0) {
        continue;
      }
      const bVal =
        baso >= 0 ? (parseLeadingTableNum(tbl.rows[baso]?.[c] ?? "") ?? 0) : 0;
      const vals = baso >= 0 ? [nVal, lVal, eVal, mVal, bVal] : [nVal, lVal, eVal, mVal];
      const minV = Math.min(...vals);
      const maxV = Math.max(...vals);
      if (
        minV >= 10 &&
        maxV - minV <= 5 &&
        vals.every((v) => Number.isInteger(v))
      ) {
        continue;
      }
      const total = nVal + lVal + eVal + mVal + bVal;
      if (total < 94 || total > 106) {
        findings.push({
          id: `wbc-sum-${findings.length + 1}`,
          detector: "clinical_rct_2x2",
          label: `5-part WBC differential does not sum to 100% (${tbl.id})`,
          severity: "CRITICAL",
          excerpt: `${tbl.id} · ${colHead}: Neut ${nVal}% + Lymph ${lVal}% + Eos ${eVal}% + Mono ${mVal}%${baso >= 0 ? ` + Baso ${bVal}%` : ""} = ${total.toFixed(2)}%`,
          reported: `${total.toFixed(2)}%`,
          computed: "100% (expected 94%–106% allowing rounding)",
          explanation: `In ${tbl.id} (${colHead}), the mean 5-part leukocyte differential percentages sum to ${total.toFixed(2)}%, leaving ${(100 - total).toFixed(2)} percentage points unaccounted for.`,
          assumption:
            "Assumes standard mutually exclusive 5-part WBC differential percentages (neutrophils, lymphocytes, monocytes, eosinophils, basophils) summing to 100%.",
        });
      }
    }
  }
  return findings;
}

const MEAN_PAREN_SD_RE =
  /^([−+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*\(\s*(\d*(?:\.\d+)?)\s*\)$/;
const POOLED_MEAN_SD_CTX_RE =
  /\b(?:mean\s*\(\s*sd\s*\)|m\s*\(\s*sd\s*\)|means?\s+and\s+standard\s+deviations?\b)/i;
const POOLED_MEAN_SD_SKIP_RE =
  /\b(?:weighted|complex\s+survey|nhanes|brfss|svy|imputed|multiple\s+imputation|median|iqr|interquartile|geometric)\b/i;

function parseMeanSdPair(
  rawCell: string,
  allowParen: boolean,
): { mu: number; sd: number; isParen: boolean } | null {
  const clean = rawCell
    .trim()
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2212]/g, "-")
    .replace(/[*†‡§]+$/g, "")
    .trim();
  if (!clean || clean.includes("%")) return null;
  const mPm = clean.match(MEAN_PM_SD_RE);
  if (mPm?.[1] && mPm[2]) {
    const mu = Number(mPm[1]);
    const sd = Number(mPm[2]);
    if (Number.isFinite(mu) && Number.isFinite(sd) && sd > 0) {
      return { mu, sd, isParen: false };
    }
  }
  if (allowParen) {
    const mPar = clean.match(MEAN_PAREN_SD_RE);
    if (mPar?.[1] && mPar[2]) {
      const mu = Number(mPar[1]);
      const sd = Number(mPar[2]);
      if (Number.isFinite(mu) && Number.isFinite(sd) && sd > 0) {
        return { mu, sd, isParen: true };
      }
    }
  }
  return null;
}

function isLikelyCountPercentRow(
  totN: number,
  n1: number,
  n2: number,
  muT: number,
  sdT: number,
  mu1: number,
  sd1: number,
  mu2: number,
  sd2: number,
): boolean {
  const allMuInt =
    Number.isInteger(muT) && Number.isInteger(mu1) && Number.isInteger(mu2);
  const allSdInt =
    Number.isInteger(sdT) && Number.isInteger(sd1) && Number.isInteger(sd2);
  if (
    allMuInt &&
    muT >= 0 &&
    muT <= totN &&
    mu1 >= 0 &&
    mu1 <= n1 &&
    mu2 >= 0 &&
    mu2 <= n2
  ) {
    const nPctT = Math.abs(sdT - (100 * muT) / totN) <= 1.5;
    const nPct1 = Math.abs(sd1 - (100 * mu1) / n1) <= 1.5;
    const nPct2 = Math.abs(sd2 - (100 * mu2) / n2) <= 1.5;
    if (nPctT || (nPct1 && nPct2) || muT === mu1 + mu2) return true;
  }
  if (
    allSdInt &&
    sdT >= 0 &&
    sdT <= totN &&
    sd1 >= 0 &&
    sd1 <= n1 &&
    sd2 >= 0 &&
    sd2 <= n2
  ) {
    const pctNT = Math.abs(muT - (100 * sdT) / totN) <= 2.0;
    const pctN1 = Math.abs(mu1 - (100 * sd1) / n1) <= 2.0;
    const pctN2 = Math.abs(mu2 - (100 * sd2) / n2) <= 2.0;
    if (pctNT || (pctN1 && pctN2) || Math.abs(sdT - (sd1 + sd2)) <= 1) {
      return true;
    }
  }
  return false;
}

export function scanPooledSdVarianceTables(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    const tblCtx = `${tbl.caption} ${tbl.headers.join(" ")}`;
    const allowParen =
      POOLED_MEAN_SD_CTX_RE.test(tblCtx) ||
      tbl.rows.some((r) => r.some((c) => POOLED_MEAN_SD_CTX_RE.test(c)));
    const skipWeighted = POOLED_MEAN_SD_SKIP_RE.test(tblCtx);

    const nCols: Array<{ i: number; n: number; h: string }> = [];
    for (let i = 0; i < tbl.headers.length; i++) {
      const h = tbl.headers[i] ?? "";
      const m = h.match(/\bn\s*=\s*(\d[\d,]*)/i);
      if (m?.[1]) nCols.push({ i, n: Number(m[1].replace(/,/g, "")), h });
    }

    let tot: { i: number; n: number; h: string } | undefined;
    let a1: { i: number; n: number; h: string } | undefined;
    let a2: { i: number; n: number; h: string } | undefined;
    if (nCols.length === 3) {
      const sorted = nCols.toSorted((a, b) => b.n - a.n);
      if (
        sorted[0] &&
        sorted[1] &&
        sorted[2] &&
        sorted[0].n === sorted[1].n + sorted[2].n &&
        sorted[1].n >= 5 &&
        sorted[2].n >= 5 &&
        POOLED_HEADER_RE.test(sorted[0].h)
      ) {
        tot = sorted[0];
        a1 = sorted[1];
        a2 = sorted[2];
      }
    } else if (nCols.length === 2 && !skipWeighted) {
      const c1 = nCols[0];
      const c2 = nCols[1];
      if (
        c1 &&
        c2 &&
        c1.n >= 5 &&
        c2.n >= 5 &&
        !POOLED_HEADER_RE.test(c1.h) &&
        !POOLED_HEADER_RE.test(c2.h)
      ) {
        const pooledColIdx = tbl.headers.findIndex(
          (h, idx) =>
            idx !== c1.i && idx !== c2.i && POOLED_HEADER_RE.test(h ?? ""),
        );
        if (pooledColIdx >= 0) {
          tot = {
            i: pooledColIdx,
            n: c1.n + c2.n,
            h: tbl.headers[pooledColIdx] ?? "Total",
          };
          a1 = c1;
          a2 = c2;
        }
      }
    }

    if (tot && a1 && a2 && !skipWeighted) {
      const parsed: Array<{
        row: string[];
        rowLabel: string;
        muT: number;
        sdT: number;
        mu1: number;
        sd1: number;
        mu2: number;
        sd2: number;
        expMu: number;
        muMatches: boolean;
      }> = [];
      for (const row of tbl.rows) {
        const rowLabel = (row[0] ?? "Row").trim();
        if (/\b(?:median|iqr|percent|%)\b/i.test(rowLabel)) continue;
        const pt = parseMeanSdPair(row[tot.i] ?? "", allowParen);
        const p1 = parseMeanSdPair(row[a1.i] ?? "", allowParen);
        const p2 = parseMeanSdPair(row[a2.i] ?? "", allowParen);
        if (!pt || !p1 || !p2) continue;
        if (
          (pt.isParen || p1.isParen || p2.isParen) &&
          isLikelyCountPercentRow(
            tot.n,
            a1.n,
            a2.n,
            pt.mu,
            pt.sd,
            p1.mu,
            p1.sd,
            p2.mu,
            p2.sd,
          )
        ) {
          continue;
        }
        const expMu = (a1.n * p1.mu + a2.n * p2.mu) / tot.n;
        const muMatches =
          Math.abs(pt.mu - expMu) <= Math.max(0.5, 0.03 * Math.abs(expMu));
        parsed.push({
          row,
          rowLabel,
          muT: pt.mu,
          sdT: pt.sd,
          mu1: p1.mu,
          sd1: p1.sd,
          mu2: p2.mu,
          sd2: p2.sd,
          expMu,
          muMatches,
        });
      }

      const matchingMeanCount = parsed.filter(
        (x) => Math.abs(x.muT - x.expMu) <= Math.max(0.08, 0.02 * Math.abs(x.expMu)),
      ).length;

      for (const x of parsed) {
        const { rowLabel, muT, sdT, mu1, sd1, mu2, sd2, expMu, muMatches } = x;
        if (
          matchingMeanCount >= 2 &&
          Math.abs(mu1 - mu2) >= 0.1 &&
          Math.abs(muT - expMu) > Math.max(0.15, 0.05 * Math.abs(expMu)) &&
          Math.abs(muT - expMu) > 0.25 * Math.abs(mu1 - mu2) &&
          Math.abs(muT - (mu1 + mu2)) > 0.15
        ) {
          findings.push({
            id: `pooled-mean-${findings.length + 1}`,
            detector: "clinical_rct_2x2",
            label: `Pooled mean contradicts subgroup weighted average (${tbl.id})`,
            severity: "HIGH",
            excerpt: `${tbl.id} · ${rowLabel}: ${tot.h} = ${muT} (${sdT}) vs ${a1.h} (${mu1}) + ${a2.h} (${mu2})`,
            reported: `Pooled mean = ${muT}`,
            computed: `Weighted mean = (${a1.n}×${mu1} + ${a2.n}×${mu2}) / ${tot.n} = ${expMu.toFixed(2)}`,
            explanation: `In ${tbl.id} (${rowLabel}), ${matchingMeanCount} sibling rows pool cleanly by subgroup n (${a1.n} + ${a2.n} = ${tot.n}), yet the printed Total mean (${muT}) diverges sharply from the weighted subgroup mean ${expMu.toFixed(2)}.`,
            assumption:
              "Assumes the Total column pools the two listed disjoint subgroups without heavy row-specific missingness.",
          });
          continue;
        }
        if (!muMatches) continue;
        const ssW = (a1.n - 1) * sd1 * sd1 + (a2.n - 1) * sd2 * sd2;
        const ssB = a1.n * (mu1 - expMu) ** 2 + a2.n * (mu2 - expMu) ** 2;
        const expSd = Math.sqrt((ssW + ssB) / (tot.n - 1));
        const s1FromSem = sd1 * Math.sqrt(a1.n);
        const s2FromSem = sd2 * Math.sqrt(a2.n);
        const ssWSem =
          (a1.n - 1) * s1FromSem * s1FromSem + (a2.n - 1) * s2FromSem * s2FromSem;
        const expSem = Math.sqrt((ssWSem + ssB) / (tot.n - 1)) / Math.sqrt(tot.n);
        if (expSd <= 0 || expSem <= 0) continue;
        const ratio = Math.max(sdT / expSd, expSd / sdT);
        const ratioSem = Math.max(sdT / expSem, expSem / sdT);
        if (
          ratio > 1.35 &&
          ratioSem > 1.35 &&
          Math.min(Math.abs(sdT - expSd), Math.abs(sdT - expSem)) > 1.0
        ) {
          findings.push({
            id: `pooled-sd-${findings.length + 1}`,
            detector: "clinical_rct_2x2",
            label: `Pooled SD contradicts subgroup variance decomposition (${tbl.id})`,
            severity: Math.min(ratio, ratioSem) >= 1.8 ? "CRITICAL" : "HIGH",
            excerpt: `${tbl.id} · ${rowLabel}: ${tot.h} = ${muT} ± ${sdT} vs ${a1.h} (${mu1} ± ${sd1}) + ${a2.h} (${mu2} ± ${sd2})`,
            reported: `Pooled dispersion = ${sdT}`,
            computed: `Exact pooled SD = ${expSd.toFixed(2)} (${ratio.toFixed(2)}×); if SEM, ${expSem.toFixed(2)} (${ratioSem.toFixed(2)}×)`,
            explanation: `In ${tbl.id} (${rowLabel}), the subgroup means pool consistently (${expMu.toFixed(2)} vs ${muT}), but combining ${a1.n} and ${a2.n} subjects contradicts reported ${sdT} under both SD (exact ${expSd.toFixed(2)}) and SEM (exact ${expSem.toFixed(2)}) interpretations.`,
            assumption:
              "Assumes All/Total column is the exact union of the two disjoint subgroups with sample SD or SEM and no row-specific missingness.",
          });
        }
      }
    }

    if (allowParen && !skipWeighted) {
      for (let r = 0; r + 3 < tbl.rows.length; r++) {
        const hdrRow = tbl.rows[r];
        const r1 = tbl.rows[r + 1];
        const r2 = tbl.rows[r + 2];
        const rT = tbl.rows[r + 3];
        if (!hdrRow || !r1 || !r2 || !rT) continue;
        if (!hdrRow.some((c) => POOLED_MEAN_SD_CTX_RE.test(c))) continue;
        const tLbl = (rT[0] ?? "").trim();
        if (!/^(?:total|overall|all(?:\s+ages|\s+subjects|\s+participants)?)$/i.test(tLbl)) {
          continue;
        }
        const blockLbl = (hdrRow[0] ?? "Row block").trim();
        const maxCols = Math.min(r1.length, r2.length, rT.length);
        for (let c = 1; c < maxCols; c++) {
          const p1 = parseMeanSdPair(r1[c] ?? "", true);
          const p2 = parseMeanSdPair(r2[c] ?? "", true);
          const pT = parseMeanSdPair(rT[c] ?? "", true);
          if (!p1 || !p2 || !pT) continue;
          const diff = Math.abs(p2.mu - p1.mu);
          if (diff < 2.0 * Math.max(p1.sd, p2.sd) || diff < 1.0) continue;
          const w1 = (p2.mu - pT.mu) / (p2.mu - p1.mu);
          if (w1 < 0.1 || w1 > 0.9) continue;
          const w2 = 1 - w1;
          const minVar =
            w1 * Math.max(0, p1.sd - 0.15) ** 2 +
            w2 * Math.max(0, p2.sd - 0.15) ** 2 +
            w1 * w2 * Math.max(0, diff - 0.3) ** 2;
          const minPooledSd = Math.sqrt(Math.max(0, minVar));
          if (minPooledSd > 1.0 && pT.sd < minPooledSd * 0.85 && minPooledSd - pT.sd >= 1.5) {
            const colHdr = (tbl.headers[c] ?? `Col ${c + 1}`).trim();
            findings.push({
              id: `pooled-strat-sd-${tbl.id}-${r}-${c}`,
              detector: "clinical_rct_2x2",
              label: `Pooled Total SD violates law of total variance across disjoint strata (${tbl.id})`,
              severity: "CRITICAL",
              excerpt: `${tbl.id} · ${blockLbl} (${colHdr}): ${r1[0]?.trim()} = ${p1.mu} (${p1.sd}), ${r2[0]?.trim()} = ${p2.mu} (${p2.sd}) → Total = ${pT.mu} (${pT.sd})`,
              reported: `Total mean (SD) = ${pT.mu} (${pT.sd})`,
              computed: `Law of total variance requires pooled SD ≥ ${minPooledSd.toFixed(2)} (implied weights ${(w1 * 100).toFixed(1)}% / ${(w2 * 100).toFixed(1)}%)`,
              explanation: `In ${tbl.id} (${blockLbl}, ${colHdr}), combining strata ${p1.mu} (${p1.sd}) and ${p2.mu} (${p2.sd}) into mean ${pT.mu} forces stratum weights ≈ ${(w1 * 100).toFixed(1)}%/${(w2 * 100).toFixed(1)}% and pooled SD ≥ ${minPooledSd.toFixed(2)}, contradicting printed Total SD = ${pT.sd}.`,
              assumption:
                "Assumes the Total row is the exact union of the two disjoint stratum rows with sample standard deviations.",
            });
          }
        }
      }
    }
  }
  return findings;
}


const PROSE_SUBGROUP_PM_CELL_RE =
  /^(-?\d+(?:\.\d+)?)\s*(?:±|\+\/-|\+-)\s*(\d+(?:\.\d+)?)$/;
const PROSE_SUBGROUP_SKIP_COL_RE =
  /\b(?:total|all|overall|pooled|combined|diff(?:erence)?|delta|change|effect|p[- ]?value|f\s*\/|chi|wald|stat|post[- ]?hoc)\b/i;
const PROSE_SUBGROUP_SKIP_VAR_RE =
  /^(?:total|all|overall|mean|sd|n|age|sex|gender|variable|item|score|group|class|profile|factor|model)$/i;
const PROSE_OVERALL_CUE_RE =
  /\b(?:overall|total|mean|sample|entire|whole|all\s+participants)\b/i;
const PROSE_SEM_OR_NON_SD_RE =
  /\b(?:sem|se\b|s\.e\.|standard\s+error|median|iqr|interquartile|ci\b|confidence\s+interval|change|difference|Δ|delta)\b/i;

/**
 * Law of total variance check between an overall sample `mean ± SD` reported in prose
 * and a 3+ subgroup table row reporting mutually exclusive subgroup `mean ± SD` values
 * for the same named variable.
 *
 * For any partition of a sample into disjoint subgroups with sample sizes n_g >= 2,
 *   Var(Y) = E[Var(Y | G)] + Var(E[Y | G]) >= min_g Var(Y | G)  (up to negligible Bessel factor),
 * so an overall sample SD far below the minimum subgroup SD while the overall mean is
 * bracketed by the subgroup means is mathematically impossible (e.g. dropped leading digit
 * 16.13 -> 6.13 that then inflates standardized effect sizes).
 */
export function scanProseOverallVsSubgroupVarianceTables(
  tables: ParsedTextTable[],
  text: string,
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!tables.length || !text) return findings;

  const flatText = text.replace(/\s+/g, " ");
  const seen = new Set<string>();

  for (const tbl of tables) {
    const tblHeaderText = `${tbl.caption} ${tbl.headers.join(" ")}`;
    if (/\b(?:mean\s*±\s*se\b|sem\b|standard\s+error)\b/i.test(tblHeaderText)) continue;

    for (let r = 0; r < tbl.rows.length; r++) {
      const row = tbl.rows[r];
      if (!row) continue;
      const rawVar = (row[0] ?? "").trim().replace(/^\d+\.\s*/, "");
      if (rawVar.length < 3 || rawVar.length > 48) continue;
      if (!/[a-zA-Z]{2,}/.test(rawVar)) continue;
      if (PROSE_SUBGROUP_SKIP_VAR_RE.test(rawVar)) continue;

      const subgroups: Array<{ hdr: string; mu: number; sd: number; raw: string }> = [];
      for (let c = 1; c < row.length; c++) {
        const hdr = (tbl.headers[c] ?? "").trim();
        if (hdr && PROSE_SUBGROUP_SKIP_COL_RE.test(hdr)) continue;
        const cell = (row[c] ?? "").trim();
        const m = cell.match(PROSE_SUBGROUP_PM_CELL_RE);
        if (!m) continue;
        const mu = Number(m[1]);
        const sd = Number(m[2]);
        if (!Number.isFinite(mu) || !Number.isFinite(sd) || sd <= 0) continue;
        subgroups.push({ hdr: hdr || `Group ${c}`, mu, sd, raw: cell });
      }
      if (subgroups.length < 3) continue;

      const mus = subgroups.map((g) => g.mu);
      const sds = subgroups.map((g) => g.sd);
      const minMu = Math.min(...mus);
      const maxMu = Math.max(...mus);
      const minSd = Math.min(...sds);
      const maxSd = Math.max(...sds);
      if (maxMu - minMu <= 0 || minSd < 1.5 || maxSd / minSd > 3.5) continue;

      const escaped = escapeRegExpLiteral(rawVar);
      const varRe = new RegExp(`\\b${escaped}\\b`, "gi");
      const pmGlobalRe = /(-?\d+(?:\.\d+)?)\s*(?:±|\+\/-|\+-)\s*(\d+(?:\.\d+)?)/g;

      let vm: RegExpExecArray | null;
      while ((vm = varRe.exec(flatText)) !== null) {
        const winStart = Math.max(0, vm.index - 85);
        const winEnd = Math.min(flatText.length, vm.index + vm[0].length + 85);
        const win = flatText.slice(winStart, winEnd);
        if (!PROSE_OVERALL_CUE_RE.test(win)) continue;
        if (PROSE_SEM_OR_NON_SD_RE.test(win)) continue;

        const pmMatches = [...win.matchAll(pmGlobalRe)];
        if (pmMatches.length !== 1) continue;

        const pm = pmMatches[0];
        if (!pm) continue;
        const muTot = Number(pm[1]);
        const sdTot = Number(pm[2]);
        if (!Number.isFinite(muTot) || !Number.isFinite(sdTot) || sdTot <= 0) continue;

        if (muTot < minMu || muTot > maxMu) continue;

        if (sdTot < minSd * 0.7 && minSd - sdTot >= 1.5) {
          const dedupKey = `${rawVar.toLowerCase()}|m=${muTot}|sd=${sdTot}|min=${minSd}`;
          if (seen.has(dedupKey)) break;
          seen.add(dedupKey);

          const groupSummary = subgroups.map((g) => `${g.hdr}: ${g.raw}`).join("; ");
          findings.push({
            id: `prose-subgroup-sd-${tbl.id}-${r}`,
            detector: "clinical_rct_2x2",
            label: `Prose overall SD violates law of total variance against ${subgroups.length}-subgroup table (${tbl.id})`,
            severity: "CRITICAL",
            excerpt: `Prose: ${rawVar} = ${muTot} ± ${sdTot} vs ${tbl.id} (${rawVar}): ${groupSummary}`,
            reported: `Overall ${rawVar} = ${muTot} ± ${sdTot}`,
            computed: `Law of total variance requires pooled SD ≥ ${minSd.toFixed(2)} (min of ${subgroups.length} subgroup SDs; variance ratio ≥ ${((minSd * minSd) / (sdTot * sdTot)).toFixed(2)}×)`,
            explanation: `Prose reports overall ${rawVar} = ${muTot} ± ${sdTot}, whose mean is bracketed by the ${subgroups.length} subgroup means in ${tbl.id} ([${minMu}, ${maxMu}]). By the law of total variance, the pooled sample SD cannot be smaller than the minimum subgroup SD (${minSd.toFixed(2)}), contradicting reported overall SD = ${sdTot}.`,
            assumption:
              "Assumes prose reports sample SD (not SEM) for the same variable partitioned into disjoint subgroups in the table.",
          });
          break;
        }
      }
    }
  }
  return findings;
}

const SIMPLE_COUNT_PCT_RE = /^(\d+)\s*\(\s*(\d+(?:\.\d+)?)\s*%?\s*\)$/;
const SUMMARY_CHI2_HEAD_RE = /(?:χ\s*[²2]|chi\s*[- ]?(?:sq(?:uare)?|2)|^x\s*[²2]$)/i;
const PCT_CONTEXT_RE =
  /(?:\bn\s*\(\s*%\s*\)|no\.?\s*\(\s*%\s*\)|\(\s*%\s*\)|%|number\s*\(\s*%\s*\))/i;
const PROSE_RATIO_CI_RE =
  /\b(aOR|AOR|OR|aHR|AHR|HR|aRR|ARR|RR|IRR|SHR)\b\s*(?:[=:,]|of|was|were)?\s*(\d+(?:\.\d+)?)\s*[,;]?\s*(?:\(|\[)?\s*(?:95%\s*)?CI\s*[:=,]?\s*([+-]?\d+(?:\.\d+)?)\s*(?:to|–|—|-|,)\s*([+-]?\d+(?:\.\d+)?)\s*(?:\)|\])?/g;
const PROSE_DIFF_CI_RE =
  /\b(SMD|WMD|standard(?:ized|ised)?\s+mean\s+difference|mean\s+difference)\b\s*(?:[=:,]|of|was|were)?\s*([+-]?\d+(?:\.\d+)?)(?!\s*±)\s*[,;]?\s*(?:\(|\[)\s*(?:95%\s*)?CI\s*[:=,]?\s*([+-]?\d+(?:\.\d+)?)\s*(?:to|–|—|-|,)\s*([+-]?\d+(?:\.\d+)?)\s*(?:\)|\])/gi;
const ROW_PCT_SKIP_RE =
  /\b(?:row\s*%|row\s+percent|%\s*of\s+(?:all|total|the\s+total|patients|cases)|percent(?:age)?s?\s+of\s+(?:all|total|the\s+total)|weighted|nhanes|bdhs|dhs|brfss|complex\s+survey|sampling\s+weights?|svy)\b/i;

function decimalPlacesOf(s: string): number {
  const trimmed = s.trim();
  const dot = trimmed.indexOf(".");
  return dot >= 0 ? trimmed.length - dot - 1 : 0;
}

function effectiveDecimals(s: string): number {
  const trimmed = s.trim();
  const d = decimalPlacesOf(trimmed);
  return d >= 1 && trimmed.endsWith("0") ? d - 1 : d;
}

export function pctFitsAnySubDenominator(
  k: number,
  nMax: number,
  pStr: string,
  allowTruncation = true,
): boolean {
  if (!Number.isInteger(k) || !Number.isInteger(nMax) || k < 0 || k > nMax || nMax <= 0) {
    return false;
  }
  const clean = pStr.trim();
  if (!/^\d+(?:\.\d+)?$/.test(clean)) return false;
  const d = effectiveDecimals(clean);
  const scale = 10n ** BigInt(d);
  const parts = clean.split(".");
  const whole = BigInt(parts[0] ?? "0");
  const fracRaw = (parts[1] ?? "").slice(0, d).padEnd(d, "0");
  const frac = fracRaw ? BigInt(fracRaw) : 0n;
  const xScaled = whole * scale + frac;
  const twoScale = 2n * scale;
  const loNum = 2n * xScaled - 1n;
  const hiNum = allowTruncation ? 2n * xScaled + 2n : 2n * xScaled + 1n;
  if (k === 0) return loNum <= 0n && hiNum >= 0n;
  const numer = 100n * BigInt(k) * twoScale;
  const minN =
    hiNum <= 0n
      ? BigInt(nMax + 1)
      : allowTruncation
        ? numer / hiNum + 1n
        : (numer + hiNum - 1n) / hiNum;
  const maxN = loNum > 0n ? numer / loNum : BigInt(nMax);
  const a = minN > BigInt(k) ? minN : BigInt(k);
  const b = maxN < BigInt(nMax) ? maxN : BigInt(nMax);
  return a <= b;
}
const SUMMARY_ORDER_LABEL_RE =
  /\b(?:median|iqr|interquartile|min\s*[-–—]\s*max|q1\s*[-–—,;/]\s*q3)\b/i;
const SUMMARY_ORDER_SKIP_RE =
  /\b(?:ci|95%|or|hr|rr)\b|\bM\s*[[(]\s*(?:iqr|q1|min)/i;
const SUMMARY_ORDER_CELL_RE =
  /^([+-]?\d+(?:\.\d+)?)(?:\s*(?:ml|mL|mg|kg|g|mm|cm|m|%|s|ms|min|hr|h|d|days?|wk|mo|yr|years?))?\s*[[(]\s*([+-]?\d+(?:\.\d+)?)\s*(?:to|–|—|-|,|;)\s*([+-]?\d+(?:\.\d+)?)(?:\s*(?:ml|mL|mg|kg|g|mm|cm|m|%|s|ms|min|hr|h|d|days?|wk|mo|yr|years?))?\s*[\])]$/i;
const ARM_SUM_NONCOUNT_RE =
  /±|%\s*(?:of\s+)?(?:total\s+)?energy\b|\b(?:percent(?:age)?\s+of\s+energy|energy\s*\(%\)|mean|median|age|score|bmi|height|weight|rate|ratio|p[\s-]?val)\b/i;
const ARM_SUM_INT_CELL_RE = /^(\d+)(?:\s*\(\s*\d+(?:\.\d+)?\s*%?\s*\))?$/;

function compute2x2ChiStats(
  a: number,
  n1: number,
  c: number,
  n2: number,
): { pearson: number; yates: number; g2: number } | null {
  const b = n1 - a;
  const d = n2 - c;
  if (a < 0 || b < 0 || c < 0 || d < 0) return null;
  const total = n1 + n2;
  const r1 = a + c;
  const r2 = b + d;
  if (r1 <= 0 || r2 <= 0) return null;
  const det = a * d - b * c;
  const denom = n1 * n2 * r1 * r2;
  if (denom <= 0) return null;
  const pearson = (total * det * det) / denom;
  const adj = Math.max(0, Math.abs(det) - total / 2);
  const yates = (total * adj * adj) / denom;
  let g2 = 0;
  for (const [o, e] of [
    [a, (n1 * r1) / total],
    [b, (n1 * r2) / total],
    [c, (n2 * r1) / total],
    [d, (n2 * r2) / total],
  ] as Array<[number, number]>) {
    if (o > 0 && e > 0) g2 += 2 * o * Math.log(o / e);
  }
  return { pearson, yates, g2 };
}

export function scanSummaryTableChiSquare(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    const chiCol = tbl.headers.findIndex(
      (h) =>
        SUMMARY_CHI2_HEAD_RE.test(h) &&
        !/\bp[\s-]*val(?:ue)?s?\b|\bp\s*[([<]|(?:^|\s)p$/i.test(h.trim()),
    );
    if (chiCol < 0) continue;
    const chiColNums = tbl.rows
      .map((row) => (row[chiCol] ?? "").trim().replace(/[†‡§*]+$/, ""))
      .filter((s) => /^\d+(?:\.\d+)?$/.test(s))
      .map(Number);
    if (chiColNums.length >= 2 && chiColNums.every((v) => v >= 0 && v <= 1.0)) {
      continue;
    }
    const arms = extractIndependentArms(tbl.headers, tbl.rows, chiCol, 10);
    const arm1 = arms[0];
    const arm2 = arms[1];
    if (!arm1 || !arm2) continue;
    const c1 = { i: arm1[0], n: arm1[1] };
    const c2 = { i: arm2[0], n: arm2[1] };
    for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row) continue;
      const m1 = (row[c1.i] ?? "").trim().match(SIMPLE_COUNT_PCT_RE);
      const m2 = (row[c2.i] ?? "").trim().match(SIMPLE_COUNT_PCT_RE);
      const repStr = (row[chiCol] ?? "").trim().replace(/[†‡§*]+$/, "");
      if (!m1?.[1] || !m1[2] || !m2?.[1] || !m2[2]) continue;
      if (!/^\d+(?:\.\d+)?$/.test(repStr)) continue;
      const k1 = Number(m1[1]);
      const p1 = Number(m1[2]);
      const k2 = Number(m2[1]);
      const p2 = Number(m2[2]);
      if (k1 > c1.n || k2 > c2.n || p1 > 100.5 || p2 > 100.5) continue;
      if (
        Math.abs(p1 - (100 * k1) / c1.n) > 3.5 ||
        Math.abs(p2 - (100 * k2) / c2.n) > 3.5
      ) {
        continue;
      }
      const rep = Number(repStr);
      const stats = compute2x2ChiStats(k1, c1.n, k2, c2.n);
      if (!stats) continue;
      const closest = Math.min(
        Math.abs(rep - stats.pearson),
        Math.abs(rep - stats.yates),
        Math.abs(rep - stats.g2),
      );
      const minStat = Math.min(stats.pearson, stats.yates, stats.g2);
      const maxStat = Math.max(stats.pearson, stats.yates, stats.g2);
      const sigFlip =
        (rep >= 3.841 && maxStat < 3.841) || (rep < 3.841 && minStat >= 3.841);
      if (closest > Math.max(1.5, 0.35 * minStat) && (sigFlip || closest > 3.0)) {
        const rowLabel = (row[0] ?? `Row ${rIdx + 1}`).trim().slice(0, 60);
        findings.push({
          id: `clin-chi2-${tbl.id}-${rIdx}`,
          detector: "clinical_rct_2x2",
          label: sigFlip
            ? `2×2 table χ² contradicts arm counts with α = 0.05 significance flip (${tbl.id})`
            : `2×2 table χ² contradicts arm counts (${tbl.id})`,
          severity: sigFlip ? "CRITICAL" : "HIGH",
          excerpt: `${tbl.id} · ${rowLabel}: ${k1}/${c1.n} vs ${k2}/${c2.n}, printed χ² = ${repStr}`,
          reported: `χ² = ${repStr}`,
          computed: `Pearson χ² = ${stats.pearson.toFixed(2)}, Yates = ${stats.yates.toFixed(2)}, G² = ${stats.g2.toFixed(2)}`,
          explanation: `Recomputing the 2×2 table (${k1}/${c1.n} vs ${k2}/${c2.n}) yields Pearson χ² = ${stats.pearson.toFixed(2)}, Yates χ² = ${stats.yates.toFixed(2)}, and G² = ${stats.g2.toFixed(2)}, contradicting printed χ² = ${repStr}${sigFlip ? " and flipping statistical significance at α = 0.05 (critical χ² = 3.841)" : ""}.`,
          assumption:
            "Assumes a 2×2 test comparing the printed counts against the column header arm sample sizes without row-level missingness or multi-category df > 1.",
        });
      }
    }
  }
  return findings;
}

export function scanTableCountPercentAndArmSums(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    const nCols: Array<{ i: number; n: number; h: string }> = [];
    for (let i = 0; i < tbl.headers.length; i++) {
      const h = tbl.headers[i] ?? "";
      const mn = h.match(/\bn\s*=\s*(\d[\d,]*)/i);
      if (mn?.[1]) nCols.push({ i, n: Number(mn[1].replace(/,/g, "")), h });
    }
    if (!nCols.length) continue;

    if (nCols.length >= 2 && nCols[0] && nCols[0].i === 0) {
      let shiftedRows = 0;
      let checkedRows = 0;
      for (const row of tbl.rows) {
        if (!row || row.length === 0) continue;
        checkedRows++;
        const first = (row[0] ?? "").trim();
        if (
          row.length === tbl.headers.length + 1 &&
          first.length > 0 &&
          !/^[-+]?\d/.test(first)
        ) {
          shiftedRows++;
        }
      }
      if (shiftedRows >= 2 && shiftedRows * 2 >= checkedRows) {
        for (const nc of nCols) nc.i += 1;
      }
    }

    const pooledNCols = nCols.filter((x) => POOLED_HEADER_RE.test(x.h));
    const armNCols = nCols.filter((x) => !POOLED_HEADER_RE.test(x.h));
    const maxArmN = armNCols.reduce((mx, x) => Math.max(mx, x.n), 0);
    const totalN =
      pooledNCols.length === 1 && pooledNCols[0] && pooledNCols[0].n >= maxArmN
        ? pooledNCols[0].n
        : armNCols.length > 0
          ? armNCols.reduce((s, x) => s + x.n, 0)
          : nCols.reduce((s, x) => s + x.n, 0);
    const tblHasMeanSpread = /\b(?:mean\s*(?:\(\s*sd\s*\)|±|diff)|sd\b)/i.test(
      `${tbl.caption} ${tbl.headers.join(" ")}`,
    );
    const ROW_COUNT_PCT_RE =
      /(?:\bn\s*\(\s*%\s*\)|no\.?\s*\(\s*%\s*\)|number\s*\(\s*%\s*\)|count\s*\(\s*%\s*\)|freq\w*\s*\(\s*%\s*\)|,\s*%$)/i;
    const CONT_UNIT_PCT_ROW_RE =
      /\b(?:odi|lvef|ef|hba1c|fev1|fvc|spo2|sao2|bmi|vas|hematocrit|hct|ejection\s+fraction|stenosis|saturation|percent\s+predicted)\b|%\s*(?:of\s+)?(?:total\s+)?energy\b/i;
    for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row) continue;
      const rLbl = (row[0] ?? "").trim();
      const rowIsCountPct = tblHasMeanSpread
        ? ROW_COUNT_PCT_RE.test(rLbl)
        : PCT_CONTEXT_RE.test(rLbl);
      let rowArmSum = 0;
      for (const nc of armNCols.length >= 2 ? armNCols : nCols) {
        const mc = (row[nc.i] ?? "").trim().match(SIMPLE_COUNT_PCT_RE);
        if (mc?.[1]) rowArmSum += Number(mc[1]);
      }
      const pooledRowMatch =
        pooledNCols.length === 1 && pooledNCols[0]
          ? (row[pooledNCols[0].i] ?? "").trim().match(SIMPLE_COUNT_PCT_RE)
          : null;
      const rowPooledCount = pooledRowMatch?.[1] ? Number(pooledRowMatch[1]) : 0;
      for (const nc of nCols) {
        if (nc.n < 10) continue;
        const rawCell = (row[nc.i] ?? "").trim();
        const hasExplicitPct = rawCell.includes("%");
        if (!hasExplicitPct && !rowIsCountPct && !PCT_CONTEXT_RE.test(nc.h)) {
          continue;
        }
        const m = rawCell.match(SIMPLE_COUNT_PCT_RE);
        if (!m?.[1] || !m[2]) continue;
        const k = Number(m[1]);
        const pStr = m[2];
        const p = Number(pStr);
        if (k <= 0 || k > nc.n || p <= 0 || p > 100) continue;
        if (ROW_PCT_SKIP_RE.test(rLbl) || ROW_PCT_SKIP_RE.test(nc.h) || ROW_PCT_SKIP_RE.test(tbl.caption)) {
          continue;
        }
        if (!hasExplicitPct && CONT_UNIT_PCT_ROW_RE.test(rLbl)) {
          continue;
        }
        if (
          /\b(?:alleles?|allelic|chromosomes?)\b/i.test(`${rLbl} ${tbl.caption}`) &&
          Math.abs(p - (100 * k) / (2 * nc.n)) <= 1.5
        ) {
          continue;
        }
        const exactPct = (100 * k) / nc.n;
        if (rowArmSum > nc.n && Math.abs(p - (100 * k) / rowArmSum) <= 1.5) {
          continue;
        }
        if (rowPooledCount > nc.n && Math.abs(p - (100 * k) / rowPooledCount) <= 1.5) {
          continue;
        }
        if (totalN > nc.n && Math.abs(p - (100 * k) / totalN) <= 1.5) continue;
        const impliedN = (100 * k) / p;
        const largeDeficit = exactPct - p >= 5.0 && impliedN > nc.n * 1.12;
        const exactT2Impossible =
          !largeDeficit &&
          nc.n >= 15 &&
          decimalPlacesOf(pStr) >= 1 &&
          Math.abs(exactPct - p) >= 0.25 &&
          !pctFitsAnySubDenominator(k, nc.n, pStr, true);
        if (!largeDeficit && !exactT2Impossible) continue;
        findings.push({
          id: `clin-cntpct-${tbl.id}-${rIdx}-${nc.i}`,
          detector: "clinical_rct_2x2",
          label: largeDeficit
            ? `Printed percentage implies denominator exceeding column N (${tbl.id})`
            : `Printed percentage is arithmetically impossible for any sub-denominator N' ≤ ${nc.n} (${tbl.id})`,
          severity: largeDeficit ? "CRITICAL" : "HIGH",
          excerpt: `${tbl.id} · ${rLbl.slice(0, 50)} (${nc.h.slice(0, 35)}): ${rawCell}`,
          reported: rawCell,
          computed: `${k}/${nc.n} = ${exactPct.toFixed(1)}% (printed ${pStr}% implies N ≈ ${impliedN.toFixed(1)}${impliedN > nc.n ? ` > ${nc.n}` : `, impossible for all integer N' ≤ ${nc.n}`})`,
          explanation: largeDeficit
            ? `In ${tbl.id} (${rLbl || `Row ${rIdx + 1}`}), ${k} out of n = ${nc.n} equals ${exactPct.toFixed(1)}%; printed ${pStr}% implies a denominator of ≈ ${impliedN.toFixed(1)} > ${nc.n}, which cannot be explained by missing observations (missingness only shrinks the denominator and raises the percentage).`
            : `In ${tbl.id} (${rLbl || `Row ${rIdx + 1}`}), ${k} out of n = ${nc.n} equals ${exactPct.toFixed(2)}%; no integer sub-denominator N' in [${k}, ${nc.n}] rounds or truncates to ${pStr}% (even allowing trailing-zero padding).`,
          assumption:
            "Assumes the percentage uses column subjects (denominator ≤ header N) rather than multi-event episode counts or weighted estimates.",
        });
      }
    }

    if (nCols.length === 3) {
      const sorted = nCols.toSorted((a, b) => b.n - a.n);
      const tot = sorted[0];
      const a1 = sorted[1];
      const a2 = sorted[2];
      if (
        tot &&
        a1 &&
        a2 &&
        tot.n === a1.n + a2.n &&
        a1.n >= 5 &&
        a2.n >= 5 &&
        POOLED_HEADER_RE.test(tot.h)
      ) {
        for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          if (!row) continue;
          const rLbl = (row[0] ?? "").trim();
          if (ARM_SUM_NONCOUNT_RE.test(rLbl)) continue;
          const rawT = (row[tot.i] ?? "").trim();
          const raw1 = (row[a1.i] ?? "").trim();
          const raw2 = (row[a2.i] ?? "").trim();
          const mT = rawT.match(ARM_SUM_INT_CELL_RE);
          const m1 = raw1.match(ARM_SUM_INT_CELL_RE);
          const m2 = raw2.match(ARM_SUM_INT_CELL_RE);
          if (!mT?.[1] || !m1?.[1] || !m2?.[1]) continue;
          const vT = Number(mT[1]);
          const v1 = Number(m1[1]);
          const v2 = Number(m2[1]);
          if (vT > tot.n || v1 > a1.n || v2 > a2.n) continue;
          const allBareInts = !rawT.includes("(") && !raw1.includes("(") && !raw2.includes("(");
          if (!rawT.includes("(") && raw1.includes("(") && raw2.includes("(")) {
            continue;
          }
          if (allBareInts) {
            if (/%|\bpercent(?:age)?s?\b/i.test(rLbl)) continue;
            if (vT <= 100 && v1 <= 100 && v2 <= 100) {
              const weightedAvg = (a1.n * v1 + a2.n * v2) / tot.n;
              if (
                Math.abs(vT - weightedAvg) <= 1.5 &&
                vT >= Math.min(v1, v2) - 1 &&
                vT <= Math.max(v1, v2) + 1
              ) {
                continue;
              }
            }
          }
          if (vT !== v1 + v2) {
            let subColSum = 0;
            let subColCount = 0;
            for (let ci = 1; ci < row.length; ci++) {
              if (ci === tot.i) continue;
              const sm = (row[ci] ?? "").trim().match(ARM_SUM_INT_CELL_RE);
              if (sm?.[1]) {
                subColSum += Number(sm[1]);
                subColCount++;
              }
            }
            if (subColCount > 2 && subColSum === vT) continue;
            findings.push({
              id: `clin-armsum-${tbl.id}-${rIdx}`,
              detector: "clinical_rct_2x2",
              label: `Total count does not equal sum of disjoint arm counts (${tbl.id})`,
              severity: Math.abs(vT - (v1 + v2)) >= 5 ? "CRITICAL" : "HIGH",
              excerpt: `${tbl.id} · ${rLbl || `Row ${rIdx + 1}`}: ${tot.h} = ${vT} vs ${a1.h} (${v1}) + ${a2.h} (${v2})`,
              reported: `Total = ${vT}`,
              computed: `${v1} + ${v2} = ${v1 + v2} (discrepancy ${vT - (v1 + v2) >= 0 ? "+" : ""}${vT - (v1 + v2)})`,
              explanation: `In ${tbl.id} (${rLbl || `Row ${rIdx + 1}`}), header sample sizes partition exactly (${a1.n} + ${a2.n} = ${tot.n}), yet the printed row total (${vT}) disagrees with the sum of subgroup counts (${v1} + ${v2} = ${v1 + v2}).`,
              assumption:
                "Assumes the two subgroup columns form an exhaustive disjoint partition of the Total column for this row.",
            });
          }
        }
      }
    }
  }
  return findings;
}

export function scanProseRatioCiBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const prose = text
    .replace(/=== TABLE[\s\S]*?(?=\n\n|$)/g, " ")
    .replace(/[−–—]/g, "-");
  for (const m of prose.matchAll(PROSE_RATIO_CI_RE)) {
    const full = m[0];
    const metric = m[1] ?? "Ratio";
    const est = Number(m[2]);
    const lo = Number(m[3]);
    const hi = Number(m[4]);
    if (
      !Number.isFinite(est) ||
      !Number.isFinite(lo) ||
      !Number.isFinite(hi) ||
      lo <= 0 ||
      hi <= 0
    ) {
      continue;
    }
    const tol = Math.max(0.015, 0.01 * Math.abs(hi - lo));
    const reversed = lo > hi + 0.01;
    const outside = est < lo - tol || est > hi + tol;
    if (!reversed && !outside) continue;
    const key = `prose-ci:${metric}:${est}:${lo}:${hi}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `clin-prose-ci-${findings.length + 1}`,
      detector: "clinical_ci_p",
      label: reversed
        ? "Prose ratio 95% CI has reversed bounds (lower > upper)"
        : "Prose ratio estimate sits outside its own 95% CI",
      severity: "CRITICAL",
      excerpt: full.trim().slice(0, 100),
      reported: full.trim().slice(0, 100),
      computed: reversed
        ? `Lower bound (${lo}) must be ≤ upper bound (${hi})`
        : `Must sit in [${lo}, ${hi}]`,
      explanation: reversed
        ? `In manuscript prose, ${metric} = ${est} is paired with a reversed 95% confidence interval [${lo}, ${hi}] where lower > upper.`
        : `In manuscript prose, ${metric} = ${est} lies strictly outside its printed 95% confidence interval [${lo}, ${hi}].`,
      assumption:
        "Confirm the cited prose confidence interval belongs to the immediately preceding ratio estimate.",
      proof: reversed
        ? undefined
        : {
            method: "ciBound",
            inputs: [lo, hi],
            reported: String(est),
            operator: "=",
          },
    });
  }
  for (const m of prose.matchAll(PROSE_DIFF_CI_RE)) {
    const full = m[0];
    const metric = m[1] ?? "Effect";
    const est = Number(m[2]);
    const lo = Number(m[3]);
    const hi = Number(m[4]);
    if (!Number.isFinite(est) || !Number.isFinite(lo) || !Number.isFinite(hi)) {
      continue;
    }
    const tol = Math.max(0.015, 0.01 * Math.abs(hi - lo));
    const reversed = lo > hi + 0.01;
    const outside = !reversed && (est < lo - tol || est > hi + tol);
    if (!reversed && !outside) continue;
    const key = `prose-diff-ci:${metric.toLowerCase()}:${est}:${lo}:${hi}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `clin-prose-diff-ci-${findings.length + 1}`,
      detector: "clinical_ci_p",
      label: reversed
        ? "Prose effect-size 95% CI has reversed bounds (lower > upper)"
        : "Prose effect-size estimate sits outside its own 95% CI",
      severity: "CRITICAL",
      excerpt: full.trim().slice(0, 120),
      reported: full.trim().slice(0, 120),
      computed: reversed
        ? `Lower bound (${lo}) must be ≤ upper bound (${hi})`
        : `Must sit in [${lo}, ${hi}]`,
      explanation: reversed
        ? `In manuscript prose, ${metric} = ${est} is paired with a reversed 95% confidence interval [${lo}, ${hi}] where lower > upper.`
        : `In manuscript prose, ${metric} = ${est} lies strictly outside its printed 95% confidence interval [${lo}, ${hi}] (verify whether a sign was dropped or the bounds belong to another estimate).`,
      assumption:
        "Confirm the cited prose confidence interval belongs to the immediately preceding effect-size estimate.",
      proof: reversed
        ? undefined
        : {
            method: "ciBound",
            inputs: [lo, hi],
            reported: String(est),
            operator: "=",
          },
    });
  }
  const PROSE_PCT_CI_RE =
    /(?<![\d.,+-])\b(\d{1,3}(?:\.\d+)?)\s*%\s*\(\s*(?:95%\s*)?CI\s*[:=,]?\s*(\d{1,3}(?:\.\d+)?)\s*%?\s*(?:to|-|,)\s*(\d{1,3}(?:\.\d+)?)\s*%?\s*\)/gi;
  for (const m of prose.matchAll(PROSE_PCT_CI_RE)) {
    const full = m[0];
    const est = Number(m[1]);
    const lo = Number(m[2]);
    const hi = Number(m[3]);
    if (
      !Number.isFinite(est) ||
      !Number.isFinite(lo) ||
      !Number.isFinite(hi) ||
      est > 100 ||
      lo > 100 ||
      hi > 100
    ) {
      continue;
    }
    const tol = Math.max(0.15, 0.01 * Math.abs(hi - lo));
    const reversed = lo > hi + 0.05;
    const ciPart = full
      .slice(full.indexOf("("))
      .replace(/\b\d{2}(?:\.\d+)?\s*%\s*CI\b/i, "");
    if (
      !reversed &&
      est >= 1 &&
      lo >= 0 &&
      hi <= 1.05 &&
      !/\d\s*%/.test(ciPart) &&
      est / 100 >= lo - 0.02 &&
      est / 100 <= hi + 0.02
    ) {
      continue;
    }
    const outside = !reversed && (est < lo - tol || est > hi + tol);
    if (!reversed && !outside) continue;
    const key = `prose-pct-ci:${est}:${lo}:${hi}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `clin-prose-pct-ci-${findings.length + 1}`,
      detector: "clinical_ci_p",
      label: reversed
        ? "Prose percentage 95% CI has reversed bounds (lower > upper)"
        : "Prose percentage estimate sits outside its own 95% CI",
      severity: "CRITICAL",
      excerpt: full.trim().slice(0, 120),
      reported: full.trim().slice(0, 120),
      computed: reversed
        ? `Lower bound (${lo}%) must be ≤ upper bound (${hi}%)`
        : `Must sit in [${lo}%, ${hi}%]`,
      explanation: reversed
        ? `In manuscript prose, ${est}% is paired with a reversed 95% confidence interval [${lo}%, ${hi}%] where lower > upper.`
        : `In manuscript prose, ${est}% lies strictly outside its printed 95% confidence interval [${lo}%, ${hi}%].`,
      assumption:
        "Confirm the cited prose 95% CI belongs to the immediately preceding percentage estimate.",
      proof: reversed
        ? undefined
        : {
            method: "ciBound",
            inputs: [lo, hi],
            reported: String(est),
            operator: "=",
          },
    });
  }
  const PROSE_UNLABELLED_REV_RATIO_CI_RE =
    /\b(aOR|AOR|OR|aHR|AHR|HR|aRR|ARR|RR|IRR|SHR)\b\s*(?:=|:)?\s*(\d+(?:\.\d+)?)\s*\(\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*\)/g;
  for (const m of prose.matchAll(PROSE_UNLABELLED_REV_RATIO_CI_RE)) {
    const full = m[0];
    const metric = m[1] ?? "Ratio";
    const est = Number(m[2]);
    const lo = Number(m[3]);
    const hi = Number(m[4]);
    if (!Number.isFinite(est) || !Number.isFinite(lo) || !Number.isFinite(hi)) continue;
    if (lo <= 0 || hi <= 0 || lo <= hi + 0.01) continue;
    const key = `prose-rev-ci:${metric}:${est}:${lo}:${hi}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `clin-prose-rev-ci-${findings.length + 1}`,
      detector: "clinical_ci_p",
      label: "Prose ratio CI has reversed bounds (lower > upper)",
      severity: "CRITICAL",
      excerpt: full.trim().slice(0, 100),
      reported: full.trim().slice(0, 100),
      computed: `Lower bound (${lo}) must be ≤ upper bound (${hi})`,
      explanation: `In manuscript prose, ${metric} = ${est} is paired with a reversed confidence interval [${lo}, ${hi}] where lower > upper.`,
      assumption:
        "Confirm the parenthetical interval after the ratio metric is its confidence interval (lower–upper).",
    });
  }
  return findings;
}

export function scanSummaryOrderingTables(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    const capIsMed = SUMMARY_ORDER_LABEL_RE.test(tbl.caption);
    for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || isSpanningRow(row)) continue;
      const rLbl = (row[0] ?? "").trim();
      const rowIsMed = SUMMARY_ORDER_LABEL_RE.test(rLbl);
      for (let cIdx = 1; cIdx < row.length; cIdx++) {
        const cHdr = (tbl.headers[cIdx] ?? "").trim();
        if (!rowIsMed && !SUMMARY_ORDER_LABEL_RE.test(cHdr) && !capIsMed) {
          continue;
        }
        if (SUMMARY_ORDER_SKIP_RE.test(`${rLbl} ${cHdr}`)) continue;
        const rawCell = (row[cIdx] ?? "").trim();
        if (rawCell.includes("±")) continue;
        if (
          /\b(?:mean|sd|se)\b/i.test(`${rLbl} ${cHdr}`) &&
          !SUMMARY_ORDER_LABEL_RE.test(`${rLbl} ${cHdr}`)
        ) {
          continue;
        }
        if (/\bn\s*\(\s*%\s*\)|%/i.test(`${rLbl} ${cHdr}`) && /^\d+\s*\(\s*\d{1,2},\d\s*\)$/.test(rawCell)) {
          continue;
        }
        const cell = rawCell.replace(/[−–—]/g, "-");
        const m = cell.match(SUMMARY_ORDER_CELL_RE);
        if (!m?.[1] || !m[2] || !m[3]) continue;
        const med = Number(m[1]);
        const lo = Number(m[2]);
        const hi = Number(m[3]);
        if (!Number.isFinite(med) || !Number.isFinite(lo) || !Number.isFinite(hi)) {
          continue;
        }
        const tol = Math.max(0.05, 0.01 * Math.abs(hi - lo));
        const isIqrWidthLabel =
          /\b(?:iqr|interquartile\s+range)\b/i.test(`${rLbl} ${cHdr}`) &&
          !/\bmedian\b/i.test(`${rLbl} ${cHdr}`);
        if (
          isIqrWidthLabel &&
          hi > lo &&
          Math.abs(med - (hi - lo)) <= Math.max(0.15, 0.03 * Math.abs(hi - lo))
        ) {
          continue;
        }
        if (lo > hi + tol || med < lo - tol || med > hi + tol) {
          findings.push({
            id: `clin-med-ord-${tbl.id}-${rIdx}-${cIdx}`,
            detector: "clinical_ci_p",
            label: `Median sits outside its own printed IQR/range (${tbl.id})`,
            severity: "CRITICAL",
            excerpt: `${tbl.id} · ${rLbl.slice(0, 50)} (${cHdr.slice(0, 35)}): ${cell}`,
            reported: cell,
            computed: `Must satisfy ${lo} ≤ median (${med}) ≤ ${hi}`,
            explanation: `In ${tbl.id} (${rLbl || `Row ${rIdx + 1}`}), the printed order statistic (${med}) violates summary ordering against its bracketed interval [${lo}, ${hi}].`,
            assumption:
              "Applies when the bracketed pair represents [Q1, Q3] or [min, max] rather than an IQR width.",
          });
        }
      }
    }
  }
  return findings;
}

interface SemUnitVal {
  value: number;
  raw: string;
  halfStep: number;
}

interface SemConstructBlock {
  construct: string;
  loadings: SemUnitVal[];
  cr: SemUnitVal | null;
  ave: SemUnitVal | null;
  invalidLoading: boolean;
}

function parseSemUnitValue(cell: string): SemUnitVal | null {
  const m = cell.trim().match(SEM_UNIT_VAL_RE);
  if (!m?.[1]) return null;
  const raw = m[1];
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  const dot = raw.indexOf(".");
  const places = dot === -1 ? 0 : raw.length - dot - 1;
  return { value, raw, halfStep: 0.5 * 10 ** -places };
}

function semAve(values: number[]): number {
  let s = 0;
  for (const v of values) s += v * v;
  return s / values.length;
}

function semCr(values: number[]): number {
  let sumL = 0;
  let sumErr = 0;
  for (const v of values) {
    sumL += v;
    sumErr += 1 - v * v;
  }
  const num = sumL * sumL;
  return num / (num + sumErr);
}

function semPrefixOf(raw: string): string | null {
  const m = raw.trim().match(SEM_ITEM_PREFIX_RE);
  return m?.[1] ? m[1].toUpperCase() : null;
}

export function scanSemMeasurementTables(
  tables: ParsedTextTable[],
  docText = "",
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const MATERIAL_GAP = 0.02;
  const hasCorrResidOrOrdinalOmega =
    /\b(?:correlated\s+(?:residual|error)s?|error\s+covariances?|residual\s+covariances?|raykov|green\s*(?:&|and)\s*yang|categorical\s+omega|ordinal\s+omega)\b/i.test(
      docText,
    );
  const isPlsDoc = /\b(?:smartpls|pls[- ]?sem|warppls|adanco|seminr)\b/i.test(
    docText,
  );

  for (const tbl of tables) {
    const headerCandidates: Array<{ headers: string[]; startRow: number }> = [
      { headers: tbl.headers, startRow: 0 },
    ];
    if (tbl.rows[0]) {
      headerCandidates.push({ headers: tbl.rows[0], startRow: 1 });
    }

    let loadingCol = -1;
    let crCol = -1;
    let aveCol = -1;
    let itemCol = -1;
    let startRow = 0;
    let headerLen = 0;
    let crExplicitRhoC = false;

    for (const cand of headerCandidates) {
      const loadingCols: number[] = [];
      const crCols: number[] = [];
      const aveCols: number[] = [];
      let foundItem = -1;

      for (let c = 0; c < cand.headers.length; c++) {
        const h = (cand.headers[c] ?? "").trim();
        if (!h) continue;
        if (SEM_AVE_HEAD_RE.test(h) && !SEM_SQRT_AVE_RE.test(h)) {
          aveCols.push(c);
          continue;
        }
        if (SEM_CR_HEAD_RE.test(h) && !SEM_CR_SKIP_RE.test(h)) {
          crCols.push(c);
          continue;
        }
        if (SEM_LOADING_HEAD_RE.test(h) && !SEM_LOADING_SKIP_RE.test(h)) {
          loadingCols.push(c);
          continue;
        }
        if (foundItem === -1 && SEM_ITEM_HEAD_RE.test(h)) {
          foundItem = c;
        }
      }

      if (loadingCols.length !== 1) continue;
      if (aveCols.length > 1 || crCols.length > 1) continue;
      const candAve = aveCols[0] ?? -1;
      const candCr = crCols[0] ?? -1;
      const crHeader = candCr >= 0 ? (cand.headers[candCr] ?? "") : "";
      if (candAve === -1 && !(candCr >= 0 && /composite\s+reliab/i.test(crHeader))) {
        continue;
      }

      loadingCol = loadingCols[0] ?? -1;
      aveCol = candAve;
      crCol = candCr;
      itemCol = foundItem !== -1 ? foundItem : loadingCol >= 2 ? loadingCol - 1 : 0;
      startRow = cand.startRow;
      headerLen = cand.headers.length;
      crExplicitRhoC = /rho[_\s-]*c|ρ[_\s-]*c/i.test(crHeader);
      break;
    }

    if (loadingCol === -1) continue;

    const dataRows = tbl.rows.slice(startRow);
    const fullSummaryRows = dataRows.filter(
      (row) =>
        row.length >= headerLen &&
        parseStrictNumber(row[loadingCol] ?? "") !== null &&
        ((crCol >= 0 && parseSemUnitValue(row[crCol] ?? "") !== null) ||
          (aveCol >= 0 && parseSemUnitValue(row[aveCol] ?? "") !== null)),
    );
    const hasLeadingTextBeforeLoading =
      loadingCol >= 2 &&
      fullSummaryRows.length >= 1 &&
      fullSummaryRows.every(
        (row) =>
          (row[0] ?? "").trim().length > 0 &&
          parseStrictNumber(row[0] ?? "") === null &&
          parseStrictNumber(row[loadingCol - 1] ?? "") === null,
      );

    const parsed = dataRows.map((row, idx) => {
      const shiftedLeftByOne =
        hasLeadingTextBeforeLoading &&
        row.length < headerLen &&
        (row[0] ?? "").trim().length > 0 &&
        parseStrictNumber(row[0] ?? "") === null &&
        parseStrictNumber(row[loadingCol - 1] ?? "") !== null;
      const effLoadingCol = shiftedLeftByOne ? loadingCol - 1 : loadingCol;
      const effItemCol = shiftedLeftByOne ? Math.max(0, itemCol - 1) : itemCol;
      const effCrCol = shiftedLeftByOne
        ? crCol >= 1 && row.length === headerLen - 1
          ? crCol - 1
          : -1
        : crCol;
      const effAveCol = shiftedLeftByOne
        ? aveCol >= 1 && row.length === headerLen - 1
          ? aveCol - 1
          : -1
        : aveCol;

      const loadRaw = row[effLoadingCol] ?? "";
      const loadUnit = parseSemUnitValue(loadRaw);
      const loadNum = parseStrictNumber(loadRaw);
      const invalidLoading =
        loadNum !== null && (loadNum <= 0.2 || loadNum > 1.0);
      const loading =
        !invalidLoading && loadUnit && loadUnit.value >= 0.2 && loadUnit.value <= 1.0
          ? loadUnit
          : null;
      const crRaw = effCrCol >= 0 ? (row[effCrCol] ?? "") : "";
      const crUnit = parseSemUnitValue(crRaw);
      const cr = crUnit && crUnit.value > 0.3 && crUnit.value <= 1.0 ? crUnit : null;
      const aveRaw = effAveCol >= 0 ? (row[effAveCol] ?? "") : "";
      const aveUnit = parseSemUnitValue(aveRaw);
      const ave = aveUnit && aveUnit.value > 0.1 && aveUnit.value <= 1.0 ? aveUnit : null;
      const labelCell = shiftedLeftByOne ? "" : (row[0] ?? "").trim();
      const itemCell = (row[effItemCol] ?? "").trim();
      return {
        idx,
        labelCell,
        itemCell,
        prefix: semPrefixOf(itemCell),
        loading,
        invalidLoading,
        cr,
        ave,
      };
    });

    const summaryRows = parsed.filter((r) => r.cr !== null || r.ave !== null);
    if (!summaryRows.length) continue;

    const blocks: SemConstructBlock[] = [];
    const prefixRuns: Array<{ prefix: string; rows: typeof parsed }> = [];
    for (const r of parsed) {
      if (!r.prefix) continue;
      const last = prefixRuns[prefixRuns.length - 1];
      if (last && last.prefix === r.prefix) {
        last.rows.push(r);
      } else {
        prefixRuns.push({ prefix: r.prefix, rows: [r] });
      }
    }
    const distinctPrefixes = new Set(prefixRuns.map((g) => g.prefix));
    const prefixPartitionValid =
      prefixRuns.length >= 2 &&
      distinctPrefixes.size === prefixRuns.length &&
      summaryRows.every((sr) => sr.prefix !== null) &&
      prefixRuns.every((run) => {
        const keys = new Set(
          run.rows
            .filter((r) => r.cr !== null || r.ave !== null)
            .map((r) => `${r.cr?.raw ?? ""}|${r.ave?.raw ?? ""}`),
        );
        return keys.size <= 1;
      });

    if (prefixPartitionValid) {
      for (const run of prefixRuns) {
        const sr = run.rows.find((r) => r.cr !== null || r.ave !== null);
        if (!sr) continue;
        const nameRow =
          run.rows.find(
            (r) =>
              r.labelCell &&
              r.labelCell !== r.itemCell &&
              parseStrictNumber(r.labelCell) === null,
          ) ?? sr;
        blocks.push({
          construct: (nameRow.labelCell || run.prefix).slice(0, 60),
          loadings: run.rows
            .map((r) => r.loading)
            .filter((x): x is SemUnitVal => x !== null),
          cr: sr.cr,
          ave: sr.ave,
          invalidLoading: run.rows.some((r) => r.invalidLoading),
        });
      }
    } else {
      const firstSummaryIdx = parsed.findIndex(
        (r) => r.cr !== null || r.ave !== null,
      );
      const hasLeadingLoading = parsed
        .slice(0, firstSummaryIdx)
        .some((r) => r.loading !== null);
      if (hasLeadingLoading) continue;

      let cur: SemConstructBlock | null = null;
      let pendingName = "";
      for (const r of parsed) {
        if (r.cr !== null || r.ave !== null) {
          const sameSummary =
            cur !== null &&
            cur.cr?.raw === r.cr?.raw &&
            cur.ave?.raw === r.ave?.raw;
          if (!sameSummary) {
            if (cur && cur.loadings.length) blocks.push(cur);
            const name =
              r.labelCell && parseStrictNumber(r.labelCell) === null
                ? r.labelCell
                : pendingName || `Construct ${blocks.length + 1}`;
            cur = {
              construct: name.slice(0, 60),
              loadings: [],
              cr: r.cr,
              ave: r.ave,
              invalidLoading: false,
            };
          }
        } else if (
          r.loading === null &&
          r.labelCell &&
          parseStrictNumber(r.labelCell) === null
        ) {
          pendingName = r.labelCell;
        }
        if (cur) {
          if (r.invalidLoading) cur.invalidLoading = true;
          if (r.loading !== null) cur.loadings.push(r.loading);
        }
      }
      if (cur && cur.loadings.length) blocks.push(cur);
    }

    const tblMismatchMeta: Array<{
      findingIdx: number;
      construct: string;
      repCr: number | null;
      calcCr: number;
      repAve: number | null;
      calcAve: number;
    }> = [];

    for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
      const b = blocks[bIdx];
      if (!b || b.invalidLoading || b.loadings.length < 3) continue;
      const ls = b.loadings.map((x) => x.value);
      const lo = b.loadings.map((x) => Math.max(0, x.value - x.halfStep));
      const hi = b.loadings.map((x) => Math.min(1, x.value + x.halfStep));

      const issues: string[] = [];
      const reportedParts: string[] = [];
      const computedParts: string[] = [];
      let maxGap = 0;
      const aveCalc = semAve(ls);
      const crCalc = semCr(ls);

      let aveGap = 0;
      if (b.ave !== null) {
        const aveLo = semAve(lo);
        const aveHi = semAve(hi);
        const lowBound = aveLo - b.ave.halfStep;
        const highBound = aveHi + b.ave.halfStep;
        aveGap =
          b.ave.value < lowBound
            ? lowBound - b.ave.value
            : b.ave.value > highBound
              ? b.ave.value - highBound
              : 0;
        if (aveGap >= MATERIAL_GAP) {
          maxGap = Math.max(maxGap, aveGap);
          issues.push(
            `AVE printed ${b.ave.raw} vs ${aveCalc.toFixed(4)} [${aveLo.toFixed(4)}, ${aveHi.toFixed(4)}]`,
          );
          reportedParts.push(`AVE = ${b.ave.raw}`);
          computedParts.push(
            `AVE = ${aveCalc.toFixed(4)} (rounding range [${aveLo.toFixed(4)}, ${aveHi.toFixed(4)}])`,
          );
        }
      }

      if (b.cr !== null) {
        const crLo = semCr(lo);
        const crHi = semCr(hi);
        const lowBound = crLo - b.cr.halfStep;
        const highBound = crHi + b.cr.halfStep;
        const plsRhoALikely =
          isPlsDoc &&
          !crExplicitRhoC &&
          b.ave !== null &&
          aveGap < 0.01 &&
          b.cr.value < lowBound &&
          lowBound - b.cr.value <= 0.05;
        const lowerAllowed =
          (hasCorrResidOrOrdinalOmega && b.cr.value < lowBound) || plsRhoALikely;
        const gap =
          b.cr.value < lowBound
            ? lowerAllowed
              ? 0
              : lowBound - b.cr.value
            : b.cr.value > highBound
              ? b.cr.value - highBound
              : 0;
        if (gap >= MATERIAL_GAP) {
          maxGap = Math.max(maxGap, gap);
          issues.push(
            `CR printed ${b.cr.raw} vs ${crCalc.toFixed(4)} [${crLo.toFixed(4)}, ${crHi.toFixed(4)}]`,
          );
          reportedParts.push(`CR = ${b.cr.raw}`);
          computedParts.push(
            `CR = ${crCalc.toFixed(4)} (rounding range [${crLo.toFixed(4)}, ${crHi.toFixed(4)}])`,
          );
        }
      }

      if (issues.length) {
        const fIdx = findings.length;
        findings.push({
          id: `sem-load-${tbl.id}-${bIdx}`,
          detector: "corr_matrix",
          label: `SEM construct CR/AVE contradicts printed factor loadings (${tbl.id})`,
          severity: maxGap >= 0.05 ? "CRITICAL" : "HIGH",
          excerpt: `${tbl.id} · ${b.construct} (k=${ls.length}): ${issues.join("; ")}`,
          reported: reportedParts.join(", "),
          computed: computedParts.join("; "),
          explanation: `For standardized reflective loadings λ = [${b.loadings.map((x) => x.raw).join(", ")}] (k = ${ls.length}), AVE = mean(λ²) and CR = (Σλ)² / ((Σλ)² + Σ(1 − λ²)) are strictly increasing in each λ. Even across the full rounding interval of every printed loading and summary value, ${issues.join(" and ")}.`,
          assumption:
            "Applies to standardized reflective measurement-model loadings with uncorrelated error terms (1 − λ²) and no unreported deleted items.",
        });
        tblMismatchMeta.push({
          findingIdx: fIdx,
          construct: b.construct,
          repCr: b.cr?.value ?? null,
          calcCr: crCalc,
          repAve: b.ave?.value ?? null,
          calcAve: aveCalc,
        });
      }
    }

    for (const a of tblMismatchMeta) {
      for (const b of tblMismatchMeta) {
        if (a.findingIdx >= b.findingIdx) continue;
        const crSwap =
          a.repCr !== null &&
          b.repCr !== null &&
          Math.abs(a.repCr - b.calcCr) <= 0.025 &&
          Math.abs(b.repCr - a.calcCr) <= 0.025;
        const aveSwap =
          a.repAve !== null &&
          b.repAve !== null &&
          Math.abs(a.repAve - b.calcAve) <= 0.025 &&
          Math.abs(b.repAve - a.calcAve) <= 0.025;
        if (crSwap || aveSwap) {
          const fa = findings[a.findingIdx];
          const fb = findings[b.findingIdx];
          if (fa && !fa.explanation.includes("transposition")) {
            fa.explanation += ` Possible row transposition: ${a.construct}'s printed values match ${b.construct}'s computed values, and vice versa.`;
          }
          if (fb && !fb.explanation.includes("transposition")) {
            fb.explanation += ` Possible row transposition: ${b.construct}'s printed values match ${a.construct}'s computed values, and vice versa.`;
          }
        }
      }
    }
  }

  return findings;
}

function logFact2x2(n: number): number {
  if (n <= 1) return 0;
  if (n <= 50) {
    let sum = 0;
    for (let i = 2; i <= n; i++) sum += Math.log(i);
    return sum;
  }
  const x = n + 1;
  return (
    (x - 0.5) * Math.log(x) -
    x +
    0.5 * Math.log(2 * Math.PI) +
    1 / (12 * x) -
    1 / (360 * x * x * x) +
    1 / (1260 * x * x * x * x * x)
  );
}

function logChoose2x2(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  return logFact2x2(n) - logFact2x2(k) - logFact2x2(n - k);
}

function pFromFisher2x2OneSided(a: number, n1: number, b: number, n2: number): number {
  if (a < 0 || b < 0 || n1 <= 0 || n2 <= 0 || a > n1 || b > n2 || n1 + n2 > 200000) {
    return NaN;
  }
  const s = a + b;
  const lo = Math.max(0, s - n2);
  const hi = Math.min(n1, s);
  const logDenom = logChoose2x2(n1 + n2, s);
  let pLess = 0;
  let pGreater = 0;
  for (let k = lo; k <= hi; k++) {
    const p = Math.exp(logChoose2x2(n1, k) + logChoose2x2(n2, s - k) - logDenom);
    if (k <= a) pLess += p;
    if (k >= a) pGreater += p;
  }
  return Math.min(1, pLess, pGreater);
}

function gTestPValue2x2(a: number, n1: number, b: number, n2: number): number {
  const c = n1 - a;
  const d = n2 - b;
  const total = n1 + n2;
  const r1 = a + b;
  const r2 = c + d;
  if (total <= 0 || r1 <= 0 || r2 <= 0) return 1;
  const cells: Array<[number, number]> = [
    [a, (n1 * r1) / total],
    [c, (n1 * r2) / total],
    [b, (n2 * r1) / total],
    [d, (n2 * r2) / total],
  ];
  let g = 0;
  for (const [obs, exp] of cells) {
    if (obs > 0 && exp > 0) g += 2 * obs * Math.log(obs / exp);
  }
  return pFromChi2(g, 1);
}

function parseProseCount(raw: string): number | null {
  const lower = raw.toLowerCase();
  const mapped = PROSE_WORD_NUM[lower];
  if (mapped !== undefined) return mapped;
  const cleaned = raw.replace(/,/g, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const val = Number(cleaned);
  return Number.isSafeInteger(val) ? val : null;
}

function prosePercentConsistent(
  count: number,
  total: number,
  pctRaw: string,
  hasLt: boolean,
): boolean {
  const norm = pctRaw.replace("·", ".");
  if (hasLt) {
    const bound = Number(norm);
    return Number.isFinite(bound) && (100 * count) / total <= bound + 0.5;
  }
  const dot = norm.indexOf(".");
  const places = dot === -1 ? 0 : norm.length - dot - 1;
  const scale = 10 ** places;
  const printedInt = Number(norm.replace(".", ""));
  if (!Number.isFinite(printedInt)) return false;
  return 2 * Math.abs(100 * count * scale - total * printedInt) <= total * 1.05;
}

export function scanEstimateSeZMismatch(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!EST_SE_DOC_CTX_RE.test(text)) return findings;
  const seen = new Set<string>();

  for (const m of text.matchAll(EST_SE_Z_RE)) {
    const estRaw = m[1];
    const seRaw = m[2];
    const zRaw = m[3];
    if (!estRaw || !seRaw || !zRaw || m.index === undefined) continue;

    const start = Math.max(0, m.index - 120);
    const end = Math.min(text.length, m.index + m[0].length + 80);
    const ctx = text.slice(start, end);
    if (EST_NON_SE_LOCAL_CTX_RE.test(ctx)) continue;

    const estNorm = estRaw.replace(/[−–]/g, "-");
    const zNorm = zRaw.replace(/[−–]/g, "-");
    const est = Math.abs(Number(estNorm));
    const se = Number(seRaw);
    const z = Math.abs(Number(zNorm));
    if (!Number.isFinite(est) || !Number.isFinite(se) || !Number.isFinite(z)) continue;
    if (se <= 0 || z < 1.0) continue;

    const de = roundingHalfStep(estNorm.replace(/^[+-]/, ""));
    const ds = roundingHalfStep(seRaw);
    const dz = roundingHalfStep(zNorm.replace(/^[+-]/, ""));
    const seLo = Math.max(1e-9, se - ds);
    const seHi = se + ds;
    const estLo = Math.max(0, est - de);
    const estHi = est + de;
    const zLo = estLo / seHi;
    const zHi = estHi / seLo;

    const outsideLow = z + dz < zLo - 0.5;
    const outsideHigh = z - dz > zHi + 0.5;
    if (!outsideLow && !outsideHigh) continue;

    const key = `${estRaw}|${seRaw}|${zRaw}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const pointZ = est / se;
    const gap = outsideHigh ? z - dz - zHi : zLo - (z + dz);
    findings.push({
      id: `est-se-z-${findings.length + 1}`,
      detector: "estimate_se_z",
      label: "Reported Z-score incompatible with printed estimate ± SE",
      severity: gap >= 1.5 ? "CRITICAL" : "HIGH",
      excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 220),
      reported: `${estRaw} ± ${seRaw} (Z = ${zRaw})`,
      computed: `|est|/SE = ${pointZ.toFixed(2)} (rounding-feasible |Z| ∈ [${zLo.toFixed(2)}, ${zHi.toFixed(2)}])`,
      explanation: `Even allowing full half-ULP rounding on both the printed estimate (${estRaw} ∈ [${estLo.toFixed(3)}, ${estHi.toFixed(3)}]) and standard error (${seRaw} ∈ [${seLo.toFixed(3)}, ${seHi.toFixed(3)}]), |estimate|/SE lies in [${zLo.toFixed(2)}, ${zHi.toFixed(2)}], excluding the printed Z = ${zRaw} (gap ${gap.toFixed(2)} beyond rounding bounds).`,
      assumption:
        "Assumes ± denotes 1 standard error (SE) of the immediately associated estimate and Z = estimate / SE (confirm the spread is not a standard deviation, CI half-width, or from a different estimator).",
    });
  }

  return findings;
}

interface ParsedTableNum {
  value: number;
  digits: string;
  raw: string;
}

function parseTableNumToken(raw: string): ParsedTableNum | null {
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/[*†‡§¶]+$/g, "")
    .trim();
  if (!trimmed || /^[.\-—–]+$/.test(trimmed)) return null;
  if (/^-?(?:\d+,\d{1,2}|0,\d{3})$/.test(trimmed)) return null;
  const noThousands = trimmed.replace(/(\d),(?=\d{3}(?:\b|\.))/g, "$1");
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(noThousands)) return null;
  const value = Number(noThousands);
  if (!Number.isFinite(value)) return null;
  return {
    value,
    digits: noThousands.replace(/^[+-]/, ""),
    raw: trimmed,
  };
}

function detectTableDelimiterMode(line: string): "tab" | "pipe" | "spaces" | null {
  if (line.includes("\t")) return "tab";
  const pipeDelimCount = line.match(/(?:^\s*\||\|\s*$|\s\|\s)/g)?.length ?? 0;
  if (pipeDelimCount >= 2) return "pipe";
  if (/\S\s{2,}\S/.test(line) && line.trim().split(/\s{2,}/).length >= 3) return "spaces";
  return null;
}

function trimTrailingEmptyCells(cells: string[]): string[] {
  const out = [...cells];
  while (out.length > 0 && out[out.length - 1] === "") {
    out.pop();
  }
  return out;
}

interface EstSePanelSpec {
  estCol: number;
  seCol: number;
  ratioCol: number;
  explicitRatio: boolean;
  ratioHeader: string;
  label: string;
}

function detectEstSePanels(headers: string[]): EstSePanelSpec[] {
  const panels: EstSePanelSpec[] = [];
  for (let c = 0; c + 2 < headers.length; c++) {
    const hEst = (headers[c] ?? "").trim();
    const hSe = (headers[c + 1] ?? "").trim();
    const hRatio = (headers[c + 2] ?? "").trim();
    if (
      TABLE_EST_HEAD_RE.test(hEst) &&
      TABLE_SE_HEAD_RE.test(hSe) &&
      TABLE_RATIO_HEAD_RE.test(hRatio)
    ) {
      panels.push({
        estCol: c,
        seCol: c + 1,
        ratioCol: c + 2,
        explicitRatio: TABLE_EXPLICIT_RATIO_HEAD_RE.test(hRatio),
        ratioHeader: hRatio,
        label: "",
      });
      c += 2;
    }
  }
  return panels;
}

export function scanEstimateSeRatioTables(text: string): AdvancedFinding[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();

  let i = 0;
  while (i < lines.length) {
    const rawHeader = lines[i] ?? "";
    const mode = detectTableDelimiterMode(rawHeader);
    if (!mode) {
      i++;
      continue;
    }
    const headerCells = trimTrailingEmptyCells(splitDelimitedRow(rawHeader, mode));
    const panels = detectEstSePanels(headerCells);
    if (panels.length === 0) {
      i++;
      continue;
    }

    if (i > 0) {
      const prevLine = lines[i - 1] ?? "";
      const prevMode = detectTableDelimiterMode(prevLine);
      const prevCells = prevMode
        ? trimTrailingEmptyCells(splitDelimitedRow(prevLine, prevMode)).filter(Boolean)
        : prevLine.includes("\t")
          ? prevLine.split("\t").map((c) => c.trim()).filter(Boolean)
          : prevLine.trim().split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
      if (
        prevCells.length === panels.length &&
        prevCells.every((c) => c.length <= 36 && parseTableNumToken(c) === null)
      ) {
        for (let p = 0; p < panels.length; p++) {
          const panel = panels[p];
          const label = prevCells[p];
          if (panel && label) panel.label = label;
        }
      }
    }

    let tableTitle = "";
    for (let k = Math.max(0, i - 4); k < i; k++) {
      const cand = (lines[k] ?? "").trim();
      if (/^table\s+[a-z0-9]/i.test(cand)) {
        tableTitle = cand.slice(0, 60);
        break;
      }
    }

    const firstPanel = panels[0];
    const headerOmitsRowLabel = firstPanel !== undefined && firstPanel.estCol === 0;

    interface CollectedRow {
      rowLabel: string;
      section: string;
      cells: string[];
      shift: number;
    }
    const collectedRows: CollectedRow[] = [];
    let currentSection = "";
    let nonDataStreak = 0;

    let j = i + 1;
    while (j < lines.length) {
      const line = lines[j] ?? "";
      const trimmed = line.trim();
      if (!trimmed || TABLE_EST_SE_STOP_LINE_RE.test(trimmed)) {
        break;
      }

      const lineMode = detectTableDelimiterMode(line);
      if (lineMode) {
        const probeCells = trimTrailingEmptyCells(splitDelimitedRow(line, lineMode));
        if (detectEstSePanels(probeCells).length > 0) {
          break;
        }
      }

      const matchesDelim =
        mode === "tab"
          ? line.includes("\t")
          : mode === "pipe"
            ? line.includes("|")
            : line.trim().split(/\s{2,}/).length >= 2;

      if (!matchesDelim) {
        if (
          trimmed.length <= 55 &&
          !/[.?!]$/.test(trimmed) &&
          nonDataStreak < 2
        ) {
          currentSection = trimmed;
          nonDataStreak++;
          j++;
          continue;
        }
        break;
      }

      const cells = trimTrailingEmptyCells(splitDelimitedRow(line, mode));
      if (isSeparatorRow(cells)) {
        j++;
        continue;
      }
      if (cells.length === 1) {
        const only = cells[0] ?? "";
        if (only.length <= 55 && !/[.?!]$/.test(only) && nonDataStreak < 2) {
          currentSection = only;
          nonDataStreak++;
          j++;
          continue;
        }
        break;
      }

      let shift: number | null = null;
      if (headerOmitsRowLabel && cells.length === headerCells.length + 1) {
        shift = 1;
      } else if (cells.length === headerCells.length) {
        shift = 0;
      } else if (
        cells.length === headerCells.length + 1 &&
        parseTableNumToken(cells[0] ?? "") === null
      ) {
        shift = 1;
      } else if (cells.length === headerCells.length - 1 && !headerOmitsRowLabel) {
        shift = -1;
      }

      if (shift === null) {
        nonDataStreak++;
        if (nonDataStreak >= 2) break;
        j++;
        continue;
      }

      nonDataStreak = 0;
      const rawLabel =
        shift === 1 || !headerOmitsRowLabel ? (cells[0] ?? "").trim() : "";
      collectedRows.push({
        rowLabel: rawLabel || `Row ${collectedRows.length + 1}`,
        section: currentSection,
        cells,
        shift,
      });
      j++;
    }

    for (const panel of panels) {
      interface TestableRow {
        rowLabel: string;
        section: string;
        est: ParsedTableNum;
        se: ParsedTableNum;
        ratio: ParsedTableNum;
        de: number;
        ds: number;
        dz: number;
        estLo: number;
        estHi: number;
        seLo: number;
        seHi: number;
        zLo: number;
        zHi: number;
        pointZ: number;
        consistentMag: boolean;
        matchesWaldSq: boolean;
      }
      const testable: TestableRow[] = [];

      for (const row of collectedRows) {
        const eIdx = panel.estCol + row.shift;
        const sIdx = panel.seCol + row.shift;
        const rIdx = panel.ratioCol + row.shift;
        if (
          eIdx < 0 ||
          sIdx < 0 ||
          rIdx < 0 ||
          eIdx >= row.cells.length ||
          sIdx >= row.cells.length ||
          rIdx >= row.cells.length
        ) {
          continue;
        }
        const est = parseTableNumToken(row.cells[eIdx] ?? "");
        const se = parseTableNumToken(row.cells[sIdx] ?? "");
        const ratio = parseTableNumToken(row.cells[rIdx] ?? "");
        if (!est || !se || !ratio) continue;
        if (se.value <= 0) continue;
        if (Math.abs(ratio.value) >= 998.9 && Math.abs(ratio.value) <= 999.1) continue;

        const de = roundingHalfStep(est.digits);
        const ds = roundingHalfStep(se.digits);
        const dz = roundingHalfStep(ratio.digits);
        const estAbs = Math.abs(est.value);
        const estLo = Math.max(0, estAbs - de);
        const estHi = estAbs + de;
        const seLo = se.value - ds;
        const seHi = se.value + ds;
        const zLo = estLo / seHi;
        const zHi = seLo > 0 ? estHi / seLo : Number.POSITIVE_INFINITY;
        const zAbs = Math.abs(ratio.value);
        const pointZ = estAbs / se.value;

        const consistentMag = zAbs + dz >= zLo - 0.05 && zAbs - dz <= zHi + 0.05;
        const matchesWaldSq =
          ratio.value >= 0 &&
          ratio.value + dz >= zLo * zLo - 0.1 &&
          ratio.value - dz <= zHi * zHi + 0.1;

        testable.push({
          rowLabel: row.rowLabel,
          section: row.section,
          est,
          se,
          ratio,
          de,
          ds,
          dz,
          estLo,
          estHi,
          seLo,
          seHi,
          zLo,
          zHi,
          pointZ,
          consistentMag,
          matchesWaldSq,
        });
      }

      const minRows = panel.explicitRatio ? 2 : 3;
      const minConsistentShare = panel.explicitRatio ? 0.5 : 0.6;
      if (testable.length < minRows) continue;

      let consistentCount = 0;
      let waldOnlyCount = 0;
      let negRatioCount = 0;
      let negEstPosRatioCount = 0;
      for (const r of testable) {
        if (r.consistentMag) consistentCount++;
        else if (r.matchesWaldSq) waldOnlyCount++;
        if (r.ratio.value < -0.05) negRatioCount++;
        if (r.est.value < -0.05 && r.ratio.value >= 0.5) negEstPosRatioCount++;
      }

      if (waldOnlyCount > consistentCount) continue;
      if (consistentCount / testable.length < minConsistentShare) continue;
      const isUnsignedRatioCol = negRatioCount === 0 && negEstPosRatioCount >= 2;

      for (const r of testable) {
        if (r.seLo <= 0) continue;
        const zAbs = Math.abs(r.ratio.value);
        const estAbs = Math.abs(r.est.value);

        const signFlip =
          !isUnsignedRatioCol &&
          r.est.value * r.ratio.value < 0 &&
          estAbs > 2 * r.de &&
          zAbs >= 1.0;

        const outsideLow = zAbs + r.dz < r.zLo;
        const outsideHigh = zAbs - r.dz > r.zHi;
        const gap = outsideHigh
          ? zAbs - r.dz - r.zHi
          : outsideLow
            ? r.zLo - (zAbs + r.dz)
            : 0;
        const relGap = gap / Math.max(1, r.pointZ, zAbs);
        const magMismatch =
          Math.max(zAbs, r.pointZ) >= 1.0 && gap >= 0.5 && relGap >= 0.04;

        if (!signFlip && !magMismatch) continue;

        const key = `${r.section}|${r.rowLabel}|${panel.label}|${r.est.raw}|${r.se.raw}|${r.ratio.raw}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const scopeParts = [
          tableTitle,
          panel.label,
          r.section,
          r.rowLabel,
        ].filter(Boolean);
        const scope = scopeParts.join(" · ").slice(0, 110);
        const signedPoint = r.est.value / r.se.value;

        findings.push({
          id: `est-se-tbl-${findings.length + 1}`,
          detector: "estimate_se_z",
          label: signFlip
            ? `Reported ${panel.ratioHeader} sign contradicts Estimate in parameter table`
            : `Reported ${panel.ratioHeader} incompatible with Estimate / SE in parameter table`,
          severity:
            gap >= 1.5 || (signFlip && zAbs >= 1.5) ? "CRITICAL" : "HIGH",
          excerpt: `${scope}: Estimate = ${r.est.raw}, SE = ${r.se.raw}, ${panel.ratioHeader} = ${r.ratio.raw}`,
          reported: `Estimate = ${r.est.raw}, SE = ${r.se.raw}, ${panel.ratioHeader} = ${r.ratio.raw}`,
          computed: `Estimate / SE = ${signedPoint.toFixed(3)} (rounding-feasible |${panel.ratioHeader}| ∈ [${r.zLo.toFixed(2)}, ${r.zHi.toFixed(2)}])`,
          explanation: signFlip
            ? `In ${scope}, Estimate = ${r.est.raw} and SE = ${r.se.raw} imply ${panel.ratioHeader} = ${signedPoint.toFixed(3)}, which has the opposite sign from the printed ${panel.ratioHeader} = ${r.ratio.raw} while ${consistentCount}/${testable.length} other rows in this panel obey Estimate / SE.`
            : `In ${scope}, even allowing full half-ULP rounding on both Estimate (${r.est.raw} ∈ [${r.estLo.toFixed(4)}, ${r.estHi.toFixed(4)}]) and SE (${r.se.raw} ∈ [${r.seLo.toFixed(4)}, ${r.seHi.toFixed(4)}]), |Estimate|/SE must lie in [${r.zLo.toFixed(2)}, ${r.zHi.toFixed(2)}], excluding the printed ${panel.ratioHeader} = ${r.ratio.raw} (gap ${gap.toFixed(2)} beyond rounding bounds; ${consistentCount}/${testable.length} rows in this panel obey Estimate / SE).`,
          assumption:
            "Assumes Estimate, SE, and Est/SE (or z/t/C.R.) in this table panel are on the same scale and from the same estimator (e.g., Mplus, lavaan, AMOS, or regression output).",
        });
      }
    }

    i = Math.max(i + 1, j);
  }

  return findings;
}

export function scanProseTwoArmPValue(text: string): AdvancedFinding[] {
  if (!text.includes("%") || !/\bof\b/i.test(text)) return [];
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const prose = text.replace(/=== TABLE[\s\S]*?(?=\n\n|$)/g, " ");
  if (!prose.includes("%") || !/\bof\b/i.test(prose)) return [];

  for (const m of prose.matchAll(PROSE_TWO_ARM_P_RE)) {
    const k1Raw = m[1];
    const lt1 = Boolean(m[2]);
    const pct1 = m[3];
    const n1Raw = m[4];
    const k2Raw = m[5];
    const lt2 = Boolean(m[6]);
    const pct2 = m[7];
    const n2Raw = m[8];
    const pRaw = m[9];
    if (
      !k1Raw ||
      !pct1 ||
      !n1Raw ||
      !k2Raw ||
      !pct2 ||
      !n2Raw ||
      !pRaw ||
      m.index === undefined
    ) {
      continue;
    }

    const k1 = parseProseCount(k1Raw);
    const n1 = parseProseCount(n1Raw);
    const k2 = parseProseCount(k2Raw);
    const n2 = parseProseCount(n2Raw);
    const pRep = Number(pRaw.replace("·", "."));
    if (
      k1 === null ||
      n1 === null ||
      k2 === null ||
      n2 === null ||
      !Number.isFinite(pRep) ||
      n1 < 10 ||
      n2 < 10 ||
      k1 > n1 ||
      k2 > n2 ||
      pRep <= 0 ||
      pRep >= 1
    ) {
      continue;
    }
    if (n1 === n2 && k1 + k2 === n1) continue;
    if (Math.min(k1 + k2, n1 - k1 + (n2 - k2)) === 0) continue;
    if (
      !prosePercentConsistent(k1, n1, pct1, lt1) ||
      !prosePercentConsistent(k2, n2, pct2, lt2)
    ) {
      continue;
    }

    const ctxStart = Math.max(0, m.index - 120);
    const ctxEnd = Math.min(prose.length, m.index + m[0].length + 80);
    const ctx = prose.slice(ctxStart, ctxEnd);
    if (PROSE_TWO_ARM_SKIP_CTX_RE.test(ctx)) continue;

    const sentStart = Math.max(
      prose.lastIndexOf("\n", m.index),
      prose.lastIndexOf(". ", m.index),
    );
    const sentencePrefix = prose.slice(
      sentStart >= 0 ? sentStart + 1 : 0,
      m.index + m[0].length,
    );
    const armCountInSentence = [...sentencePrefix.matchAll(PROSE_ARM_CLAUSE_RE)].length;
    if (armCountInSentence > 2) continue;

    const pFisher2 = pFromFisher2x2(k1, n1, k2, n2);
    const pFisher1 = pFromFisher2x2OneSided(k1, n1, k2, n2);
    const pPearson = chi2PValue2x2(k1, n1, k2, n2, false);
    const pYates = chi2PValue2x2(k1, n1, k2, n2, true);
    const pG = gTestPValue2x2(k1, n1, k2, n2);
    if (!Number.isFinite(pFisher2) || !Number.isFinite(pFisher1)) continue;

    const loP = Math.min(pFisher2, pFisher1, pPearson, pYates, pG);
    const hiP = Math.max(pFisher2, pPearson, pYates, pG);
    const tooHigh = pRep > hiP * 5 && pRep - hiP >= 0.004;
    const tooLow = pRep < loP / 5 && loP - pRep >= 0.004;
    if (!tooHigh && !tooLow) continue;

    const key = `${k1}/${n1}|${k2}/${n2}|${pRep}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const ratio = tooHigh ? pRep / Math.max(hiP, 1e-12) : loP / Math.max(pRep, 1e-12);
    findings.push({
      id: `clin-prose-2x2-${findings.length + 1}`,
      detector: "clinical_rct_2x2",
      label: "Prose two-arm counts contradict printed p-value",
      severity: ratio >= 10 || (pRep <= 0.05 && loP > 0.1) ? "CRITICAL" : "HIGH",
      excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 220),
      reported: `p = ${pRaw.replace("·", ".")}`,
      computed: `2×2 p ∈ [${loP.toExponential(2)}, ${hiP.toExponential(2)}] (Fisher 2-sided = ${pFisher2.toExponential(2)}, Pearson χ² = ${pPearson.toExponential(2)})`,
      explanation: `Comparing ${k1}/${n1} vs ${k2}/${n2} across standard unadjusted 2×2 tests yields exact Fisher (two-sided p = ${pFisher2.toExponential(2)}, one-sided p = ${pFisher1.toExponential(2)}), Pearson χ² (p = ${pPearson.toExponential(2)}), Yates χ² (p = ${pYates.toExponential(2)}), and G-test (p = ${pG.toExponential(2)}), differing by ${ratio.toFixed(1)}× from printed p = ${pRaw.replace("·", ".")}.`,
      assumption:
        "Assumes an unadjusted two-arm comparison of independent binary proportions (check corresponding results tables for decimal-place transcription typos or stratified/adjusted models).",
      proof: {
        method: "fisher2x2",
        inputs: [k1, n1, k2, n2],
        reported: pRaw.replace("·", "."),
        operator: "=",
      },
    });
  }

  return findings;
}

export function scanGranthamZeroScoreTables(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];

  for (const tbl of tables) {
    const headerBlob = `${tbl.caption} ${tbl.headers.join(" ")}`;
    if (!GRANTHAM_TABLE_RE.test(headerBlob)) continue;

    const headerCandidates: Array<{ headers: string[]; startRow: number }> = [
      { headers: tbl.headers, startRow: 0 },
    ];
    if (tbl.rows[0]) {
      headerCandidates.push({ headers: tbl.rows[0], startRow: 1 });
    }

    let gsCol = -1;
    let aaCol = -1;
    let startRow = 0;

    for (const cand of headerCandidates) {
      const gsCols: number[] = [];
      let foundAa = -1;
      for (let c = 0; c < cand.headers.length; c++) {
        const h = (cand.headers[c] ?? "").trim();
        if (!h) continue;
        if (GRANTHAM_COL_RE.test(h) || GRANTHAM_TABLE_RE.test(h)) {
          gsCols.push(c);
        } else if (foundAa === -1 && GRANTHAM_AA_COL_RE.test(h)) {
          foundAa = c;
        }
      }
      if (gsCols.length === 1 && gsCols[0] !== undefined) {
        gsCol = gsCols[0];
        aaCol = foundAa;
        startRow = cand.startRow;
        break;
      }
    }

    if (gsCol === -1) continue;

    let validScoreRows = 0;
    for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || gsCol >= row.length) continue;
      const v = parseStrictNumber(row[gsCol] ?? "");
      if (v !== null && v >= 5 && v <= 215) validScoreRows++;
    }
    if (validScoreRows < 2) continue;

    for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || gsCol >= row.length || isSpanningRow(row)) continue;
      const gsCell = (row[gsCol] ?? "").trim();
      if (!/^0(?:\.0+)?$/.test(gsCell)) continue;

      let aaMatch: { raw: string; aa1: string; aa2: string } | null = null;
      const colsToCheck =
        aaCol >= 0 && aaCol < row.length
          ? [aaCol]
          : row.map((_, idx) => idx).filter((idx) => idx !== gsCol);
      for (const c of colsToCheck) {
        const cell = (row[c] ?? "").trim();
        const pairM = cell.match(GRANTHAM_AA_PAIR_RE) ?? cell.match(GRANTHAM_AA_POS_RE);
        const aa1 = pairM?.[1];
        const aa2 = pairM?.[2];
        if (aa1 && aa2 && aa1 !== aa2) {
          aaMatch = { raw: cell, aa1, aa2 };
          break;
        }
      }
      if (!aaMatch) continue;

      const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 60);
      const isAspGlu =
        (aaMatch.aa1 === "D" && aaMatch.aa2 === "E") ||
        (aaMatch.aa1 === "E" && aaMatch.aa2 === "D");
      findings.push({
        id: `grantham-zero-${tbl.id}-${rIdx}`,
        detector: "grantham_score",
        label: `Non-synonymous amino acid substitution assigned Grantham score 0 (${tbl.id})`,
        severity: "CRITICAL",
        excerpt: `${tbl.id} · ${rowLabel}: ${aaMatch.raw} with GS = ${gsCell}`,
        reported: `Grantham score = ${gsCell} for ${aaMatch.raw}`,
        computed: isAspGlu
          ? "Grantham (1974) D↔E distance = 45 (all distinct amino acid pairs have GS ≥ 5)"
          : "Grantham (1974) distance ≥ 5 (range 5–215; 0 occurs only for identical amino acids)",
        explanation: `In Grantham's (1974) physicochemical distance matrix, every non-synonymous substitution between distinct standard amino acids has a strictly positive score (minimum 5 for I↔L, maximum 215 for C↔W${isAspGlu ? ", and 45 for D↔E" : ""}). Assigning GS = 0 to ${aaMatch.raw} is impossible under Grantham's metric and typically indicates a missing/zeroed lookup cell.`,
        assumption:
          "Applies to standard 20-amino-acid missense substitutions scored by Grantham (1974) physicochemical distance.",
      });
    }
  }

  return findings;
}

export function scanRowDenominatorCountPercentTables(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const ROW_DENOM_HDR_RE = /^(?:total\s*n|n|total)$/i;
  const ROW_COUNT_PCT_CELL_RE = /^(\d[\d,]*)\s*\(\s*(\d+(?:\.\d+)?)\s*%\s*\)$/;
  for (const tbl of tables) {
    if (ROW_PCT_SKIP_RE.test(`${tbl.caption} ${tbl.headers.join(" ")}`)) continue;
    let denomCol = tbl.headers.findIndex(
      (h, idx) => idx >= 1 && ROW_DENOM_HDR_RE.test(h.trim()),
    );
    if (denomCol < 0) {
      const col1Ints = tbl.rows.filter((r) => /^\d{2,6}$/.test((r[1] ?? "").trim())).length;
      if (col1Ints >= 2) denomCol = 1;
    }
    if (denomCol < 0) continue;

    for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || isSpanningRow(row)) continue;
      const denomStr = (row[denomCol] ?? "").trim().replace(/,/g, "");
      if (!/^\d{2,7}$/.test(denomStr)) continue;
      const rowN = Number(denomStr);
      if (!Number.isInteger(rowN) || rowN < 20) continue;
      const rowLabel = (row[0] ?? `Row ${rIdx + 1}`).trim();
      if (ROW_PCT_SKIP_RE.test(rowLabel)) continue;

      const pairs: Array<{ c: number; k: number; p: number; pStr: string; raw: string }> = [];
      for (let c = 1; c < row.length; c++) {
        if (c === denomCol) continue;
        const raw = (row[c] ?? "").trim();
        const m = raw.match(ROW_COUNT_PCT_CELL_RE);
        if (!m?.[1] || !m[2]) continue;
        const k = Number(m[1].replace(/,/g, ""));
        const p = Number(m[2]);
        if (!Number.isFinite(k) || !Number.isFinite(p) || k <= 0 || k > rowN || p <= 0 || p > 100) {
          continue;
        }
        pairs.push({ c, k, p, pStr: m[2], raw });
      }
      if (pairs.length < 3) continue;
      const exactMatches = pairs.filter(
        (x) => Math.abs(x.p - (100 * x.k) / rowN) <= 0.5,
      ).length;
      if (exactMatches < 2) continue;

      for (const x of pairs) {
        const exactPct = (100 * x.k) / rowN;
        const propVal = x.k / rowN;
        const isHundredXSlip =
          exactPct >= 0.5 &&
          x.p < 1.0 &&
          Math.abs(x.p - propVal) <= Math.max(0.015, 0.08 * propVal);
        if (isHundredXSlip) {
          findings.push({
            id: `row-pct-100x-${tbl.id}-${rIdx}-${x.c}`,
            detector: "clinical_rct_2x2",
            label: `Row percentage is 100× too small (decimal proportion printed with % sign, ${tbl.id})`,
            severity: "HIGH",
            excerpt: `${tbl.id} · ${rowLabel} (Total n = ${rowN}): ${x.raw}`,
            reported: `${x.raw} (with row Total n = ${rowN})`,
            computed: `${x.k}/${rowN} = ${exactPct.toFixed(2)}% (decimal proportion ${propVal.toFixed(4)} appears to have been printed as ${x.pStr}%)`,
            explanation: `In ${tbl.id} (${rowLabel}), ${exactMatches} sibling cells on the same row match row denominator n = ${rowN} within 0.5 pp, whereas ${x.raw} prints the unscaled decimal proportion (${propVal.toFixed(4)} ≈ ${x.pStr}) with a % sign instead of ${exactPct.toFixed(2)}%.`,
            assumption:
              "Assumes all k (%) cells in the same row share the printed row Total n denominator.",
          });
        }
      }
    }
  }
  return findings;
}

const OVERALL_SUBGROUP_TOTAL_RE =
  /^(?:all\b|overall\b|total\b|full\s+(?:cohort|sample)|entire\s+(?:cohort|sample)|combined\b|statewide\b|pooled\b|pennsylvania\b|national\b)/i;
const OVERALL_SUBGROUP_SKIP_COL_RE =
  /\b(?:p[\s._-]*val|p$|sig\.?|diff|delta|change|ratio|or\b|hr\b|rr\b|beta|coef|se\b|sem\b|sd\b|ci\b|95%|iqr|min|max|range|n\b|count|%|percent|t[\s-]*stat|f[\s-]*stat|z[\s-]*stat|chi|wald)\b/i;
const OVERALL_SUBGROUP_SKIP_ROW_RE =
  /^(?:n\b|sample\s+size|number\s+of|total\b|sum\b|count\b|farms?\b|patients?\b|subjects?\b|cases?\b|events?\b|deaths?\b|%|percent)/i;

function parseCellMeanLead(raw: string): { val: number; isCountPct: boolean; isMeanSd: boolean } | null {
  const s = raw.trim().replace(/[−–—]/g, "-");
  if (!s || /^[-–—.]+$/.test(s)) return null;
  const meanSd = s.match(/^([+-]?\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:±|\+\/-)\s*\d+(?:,\d{3})*(?:\.\d+)?$/);
  if (meanSd?.[1]) {
    const val = Number(meanSd[1].replace(/,/g, ""));
    return Number.isFinite(val) ? { val, isCountPct: false, isMeanSd: true } : null;
  }
  const paren = s.match(/^([+-]?\d+(?:,\d{3})*(?:\.\d+)?)\s*\(\s*([+-]?\d+(?:,\d{3})*(?:\.\d+)?)\s*(%?)\s*\)$/);
  if (paren?.[1] && paren[2]) {
    const val = Number(paren[1].replace(/,/g, ""));
    const isCountPct = paren[3] === "%" || (!paren[1].includes(".") && paren[2].includes("."));
    return Number.isFinite(val) ? { val, isCountPct, isMeanSd: !isCountPct } : null;
  }
  if (/^[+-]?\d+(?:,\d{3})*(?:\.\d+)?$/.test(s)) {
    const val = Number(s.replace(/,/g, ""));
    return Number.isFinite(val) ? { val, isCountPct: false, isMeanSd: false } : null;
  }
  return null;
}

export function scanOverallMeanOutsideSubgroups(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    const tblCtx = `${tbl.caption} ${tbl.headers.join(" ")} ${tbl.notes ?? ""}`;
    if (/\b(?:adjusted|ls[- ]?mean|least[- ]?squares|marginal|predicted|log|standardized|z[- ]?score|regression|odds\s+ratio|hazard\s+ratio|difference|change)\b/i.test(tblCtx)) {
      continue;
    }
    const totIdx = tbl.headers.findIndex(
      (h, idx) => idx > 0 && OVERALL_SUBGROUP_TOTAL_RE.test((h ?? "").trim()) && !OVERALL_SUBGROUP_SKIP_COL_RE.test((h ?? "").trim()),
    );
    if (totIdx < 1) continue;
    const subCols: number[] = [];
    for (let c = 1; c < tbl.headers.length; c++) {
      if (c === totIdx) continue;
      const h = (tbl.headers[c] ?? "").trim();
      if (!h || OVERALL_SUBGROUP_SKIP_COL_RE.test(h) || OVERALL_SUBGROUP_TOTAL_RE.test(h)) continue;
      subCols.push(c);
    }
    if (subCols.length < 2) continue;

    type RowCand = {
      rIdx: number;
      rowLabel: string;
      totVal: number;
      subVals: number[];
      minSub: number;
      maxSub: number;
      sumSub: number;
      inside: boolean;
    };
    const cands: RowCand[] = [];
    for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || isSpanningRow(row)) continue;
      const rowLabel = (row[0] ?? "").trim();
      if (!rowLabel || OVERALL_SUBGROUP_SKIP_ROW_RE.test(rowLabel)) continue;
      if (/\bn\s*\(\s*%\s*\)|\(\s*%\s*\)|\b(?:count|number|sum|total\s+n)\b/i.test(rowLabel)) continue;
      const totParsed = parseCellMeanLead(row[totIdx] ?? "");
      if (!totParsed || totParsed.isCountPct) continue;
      const subVals: number[] = [];
      let bad = false;
      for (const c of subCols) {
        const sp = parseCellMeanLead(row[c] ?? "");
        if (!sp || sp.isCountPct) {
          bad = true;
          break;
        }
        subVals.push(sp.val);
      }
      if (bad || subVals.length < 2) continue;
      const minSub = Math.min(...subVals);
      const maxSub = Math.max(...subVals);
      const sumSub = subVals.reduce((a, b) => a + b, 0);
      if (Math.abs(totParsed.val - sumSub) <= Math.max(1.5, 0.03 * Math.abs(sumSub)) && subVals.every((v) => v > 0)) {
        continue;
      }
      const tol = Math.max(0.05, 0.01 * Math.max(Math.abs(maxSub - minSub), Math.abs(totParsed.val)));
      const inside = totParsed.val >= minSub - tol && totParsed.val <= maxSub + tol;
      cands.push({ rIdx, rowLabel, totVal: totParsed.val, subVals, minSub, maxSub, sumSub, inside });
    }

    const insideCount = cands.filter((c) => c.inside).length;
    if (insideCount < 2) continue;

    for (const c of cands) {
      if (c.inside) continue;
      const span = Math.max(c.maxSub - c.minSub, 0.01);
      const gap = c.totVal < c.minSub ? c.minSub - c.totVal : c.totVal - c.maxSub;
      if (gap <= Math.max(0.05, 0.005 * Math.abs(c.totVal), 0.1 * span)) continue;
      const dir = c.totVal > c.maxSub ? "exceeds every subgroup" : "is strictly below every subgroup";
      findings.push({
        id: `clin-mean-hull-${tbl.id}-${c.rIdx}`,
        detector: "clinical_rct_2x2",
        label: `Overall mean sits strictly outside all ${c.subVals.length} subgroup means (${tbl.id})`,
        severity: "CRITICAL",
        excerpt: `${tbl.id} · ${c.rowLabel.slice(0, 50)}: ${tbl.headers[totIdx]} = ${c.totVal} vs subgroups [${c.subVals.join(", ")}]`,
        reported: `Overall = ${c.totVal}`,
        computed: `Must lie within [${c.minSub}, ${c.maxSub}] (convex hull of subgroup means)`,
        explanation: `In ${tbl.id} (${c.rowLabel}), ${insideCount} sibling rows lie inside the subgroup range, yet printed overall mean (${c.totVal}) ${dir} [${c.minSub}, ${c.maxSub}].`,
        assumption:
          "Applies when the Overall/Total column summarizes the exhaustive union of the listed subgroup columns on the same unadjusted scale.",
      });
    }
  }
  return findings;
}

const STRICT_SE_COL_RE = /^(?:se|s\.?e\.?|std\.?\s*err(?:or)?|standard\s+error)(?:\s*\([^)]*\))?$/i;
const NOTE_SE_IN_PARENS_RE = /\bstandard\s+errors?\s+(?:are\s+)?in\s+parenthes(?:es|is)\b/i;
const NOTE_NON_SE_PARENS_RE = /\b(?:t[- ]?stat|z[- ]?stat|p[- ]?val|confidence\s+interval|ci\s+in\s+parenthes)/i;

export function scanNegativeStandardErrors(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    const seCols: number[] = [];
    for (let c = 1; c < tbl.headers.length; c++) {
      if (STRICT_SE_COL_RE.test((tbl.headers[c] ?? "").trim())) seCols.push(c);
    }
    if (seCols.length > 0) {
      let negCount = 0;
      let sampleEx = "";
      let sampleVal = "";
      for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || isSpanningRow(row)) continue;
        for (const c of seCols) {
          const raw = (row[c] ?? "").trim().replace(/[−–—]/g, "-");
          const m = raw.match(/^\(?(-0?\.\d+|-[1-9]\d*(?:\.\d+)?)\)?$/);
          if (m?.[1] && Number(m[1]) < -0.0005) {
            negCount++;
            if (!sampleEx) {
              sampleEx = `${tbl.id} · ${(row[0] ?? `Row ${rIdx + 1}`).slice(0, 40)} (${tbl.headers[c]}): ${raw}`;
              sampleVal = m[1];
            }
          }
        }
      }
      if (negCount > 0) {
        findings.push({
          id: `clin-neg-se-col-${tbl.id}`,
          detector: "clinical_ci_p",
          label: `Impossible negative standard error(s) in SE column (${tbl.id})`,
          severity: "CRITICAL",
          excerpt: sampleEx,
          reported: `${negCount} negative SE value(s) (e.g., ${sampleVal})`,
          computed: "SE ≥ 0 always",
          explanation: `Standard errors are non-negative standard deviations of sampling distributions; ${tbl.id} prints ${negCount} negative value(s) in its SE column (e.g., ${sampleVal}).`,
          assumption: "Applies to columns explicitly reporting standard errors (not t-statistics or coefficients).",
        });
      }
    }

    const noteText = `${tbl.caption} ${tbl.notes ?? ""} ${tbl.rows.slice(-4).map((r) => r.join(" ")).join(" ")}`;
    if (NOTE_SE_IN_PARENS_RE.test(noteText) && !NOTE_NON_SE_PARENS_RE.test(noteText)) {
      let negParenCount = 0;
      let totalParenCount = 0;
      let sampleEx = "";
      let sampleVal = "";
      for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || isSpanningRow(row)) continue;
        const rowLbl = (row[0] ?? "").trim();
        if (/\b(?:note|source|r\s*[²2]|obs|observations|n\s*=|f[- ]?stat)\b/i.test(rowLbl)) continue;
        for (let c = 1; c < row.length; c++) {
          const raw = (row[c] ?? "").trim().replace(/[−–—]/g, "-");
          const m = raw.match(/^\(\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*\)$/);
          if (!m?.[1]) continue;
          const v = Number(m[1]);
          if (!Number.isFinite(v)) continue;
          totalParenCount++;
          if (v < -0.0005) {
            negParenCount++;
            if (!sampleEx) {
              sampleEx = `${tbl.id} · Row ${rIdx + 1} (${tbl.headers[c] ?? `Col ${c + 1}`}): ${raw}`;
              sampleVal = m[1];
            }
          }
        }
      }
      if (negParenCount >= 2 && totalParenCount >= 2) {
        findings.push({
          id: `clin-neg-se-paren-${tbl.id}`,
          detector: "clinical_ci_p",
          label: `Impossible negative parenthesized standard errors (${tbl.id})`,
          severity: "CRITICAL",
          excerpt: sampleEx,
          reported: `${negParenCount}/${totalParenCount} parenthesized SEs are negative (e.g., (${sampleVal}))`,
          computed: "SE ≥ 0 always",
          explanation: `${tbl.id} notes state that standard errors are reported in parentheses, yet ${negParenCount} parenthesized entries are negative (e.g., (${sampleVal})).`,
          assumption: "Applies when table notes explicitly state standard errors in parentheses rather than t-statistics.",
        });
      }
    }
  }
  return findings;
}

const RAW_P_COL_RE = /^(?:p|p[\s._-]*val(?:ue)?|raw\s+p|unadj(?:usted)?\.?\s*p(?:[\s._-]*val(?:ue)?)?)$/i;
const ADJ_P_COL_RE = /^(?:p\s*\*|adj(?:usted)?\.?\s*p(?:[\s._-]*val(?:ue)?)?|p[\s._-]*adj|bonf(?:erroni)?\.?\s*p|holm\.?\s*p|bh\.?\s*p|fdr|q[\s._-]*val(?:ue)?)$/i;
const Z_COL_RE = /^(?:z|z[\s._-]*(?:stat(?:istic)?|score|val(?:ue)?))$/i;

function parseSimplePVal(raw: string): { val: number; isLt: boolean; raw: string; halfUlp: number } | null {
  const s = raw.trim().replace(/[†‡§*]+$/g, "").trim();
  const m = s.match(/^(<\s*)?(0?\.\d+|1(?:\.0+)?)$/);
  if (!m?.[2]) return null;
  const val = Number(m[2]);
  if (!Number.isFinite(val) || val < 0 || val > 1) return null;
  const dot = m[2].indexOf(".");
  const dec = dot === -1 ? 0 : m[2].length - dot - 1;
  return { val, isLt: Boolean(m[1]), raw: s, halfUlp: 0.5 * 10 ** -dec };
}

export function scanGeneralAdjustedPValueOrder(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    const rawPCol = tbl.headers.findIndex((h) => RAW_P_COL_RE.test((h ?? "").trim()));
    const adjPCol = tbl.headers.findIndex((h, idx) => idx !== rawPCol && ADJ_P_COL_RE.test((h ?? "").trim()));
    const zCol = tbl.headers.findIndex((h) => Z_COL_RE.test((h ?? "").trim()));

    if (rawPCol !== -1 && adjPCol !== -1) {
      const adjHdr = (tbl.headers[adjPCol] ?? "P*").trim();
      const isQOnly = /^q[\s._-]*val/i.test(adjHdr);
      for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || Math.max(rawPCol, adjPCol) >= row.length || isSpanningRow(row)) continue;
        const pRaw = parseSimplePVal(row[rawPCol] ?? "");
        const pAdj = parseSimplePVal(row[adjPCol] ?? "");
        if (!pRaw || !pAdj || pRaw.isLt || pRaw.val <= 0) continue;
        if (isQOnly && pRaw.val >= 0.05) continue;
        const rawLo = Math.max(0, pRaw.val - pRaw.halfUlp);
        const adjHi = pAdj.val + pAdj.halfUlp;
        if (adjHi < rawLo - 1e-4 && pAdj.val < 0.85 * pRaw.val) {
          const rowLabel = (row[0] ?? `Row ${rIdx + 1}`).slice(0, 50);
          findings.push({
            id: `clin-padj-lt-praw-${tbl.id}-${rIdx}`,
            detector: "clinical_ci_p",
            label: `Adjusted p-value (${pAdj.raw}) is smaller than raw p-value (${pRaw.raw})`,
            severity: pAdj.val < 0.5 * pRaw.val ? "CRITICAL" : "HIGH",
            excerpt: `${tbl.id} · ${rowLabel}: ${tbl.headers[rawPCol]}=${pRaw.raw}, ${adjHdr}=${pAdj.raw}`,
            reported: `${adjHdr} = ${pAdj.raw} < ${tbl.headers[rawPCol]} = ${pRaw.raw}`,
            computed: `p_adj ≥ p_raw = ${pRaw.raw} under Bonferroni/Holm/BH adjustment`,
            explanation: `In ${tbl.id} (${rowLabel}), multiplicity-adjusted ${adjHdr} = ${pAdj.raw} is strictly smaller than unadjusted p = ${pRaw.raw}, which is mathematically impossible under Bonferroni, Holm, or Benjamini–Hochberg adjustments.`,
            assumption:
              "Applies to standard multiple-testing p-value adjustments (Bonferroni, Holm, Benjamini–Hochberg).",
          });
        }
      }
    }

    if (zCol !== -1 && rawPCol !== -1) {
      const tblCtx = `${tbl.caption} ${tbl.headers.join(" ")}`;
      if (/\b(?:delong|auc|roc|mann[- ]?whitney|wilcoxon|z[- ]?test|wald)\b/i.test(tblCtx)) {
        for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          if (!row || Math.max(zCol, rawPCol) >= row.length || isSpanningRow(row)) continue;
          const zRaw = (row[zCol] ?? "").trim().replace(/[−–—]/g, "-");
          if (!/^[+-]?\d+(?:\.\d+)?$/.test(zRaw)) continue;
          const zVal = Math.abs(Number(zRaw));
          const pRaw = parseSimplePVal(row[rawPCol] ?? "");
          if (!pRaw || !Number.isFinite(zVal) || zVal < 0.05 || zVal > 12) continue;
          const pExact = pFromZ(zVal);
          const contradLt = pRaw.isLt && pRaw.val <= 0.001 && pExact > 0.002;
          const contradEq = !pRaw.isLt && Math.abs(pRaw.val - pExact) > 0.05 && Math.max(pRaw.val / Math.max(pExact, 1e-6), pExact / Math.max(pRaw.val, 1e-6)) > 3;
          if (contradLt || contradEq) {
            const rowLabel = (row[0] ?? `Row ${rIdx + 1}`).slice(0, 50);
            findings.push({
              id: `clin-z-p-${tbl.id}-${rIdx}`,
              detector: "clinical_ci_p",
              label: `Table Z-statistic contradicts reported p-value (${tbl.id})`,
              severity: "HIGH",
              excerpt: `${tbl.id} · ${rowLabel}: Z=${zRaw}, p=${pRaw.raw}`,
              reported: `Z = ${zRaw}, p = ${pRaw.raw}`,
              computed: `Two-tailed normal p = ${pExact.toFixed(4)}`,
              explanation: `In ${tbl.id} (${rowLabel}), Z = ${zRaw} yields exact two-tailed p = ${pExact.toFixed(4)}, contradicting printed p = ${pRaw.raw}.`,
              assumption: "Applies to two-tailed standard normal Z-tests (such as DeLong ROC comparisons).",
            });
          }
        }
      }
    }
  }
  return findings;
}

export function scanMultiArmContingencyPValues(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    const pCol = tbl.headers.findIndex(
      (h) => STRICT_PVAL_COL_RE.test((h ?? "").trim()) || /^p$/i.test((h ?? "").trim()),
    );
    if (pCol < 0) continue;
    const armCols: Array<{ i: number; n: number; h: string }> = [];
    for (let c = 1; c < tbl.headers.length; c++) {
      if (c === pCol) continue;
      const h = (tbl.headers[c] ?? "").trim();
      if (POOLED_HEADER_RE.test(h)) continue;
      const mn = h.match(/\bn\s*=\s*(\d[\d,]*)/i);
      if (mn?.[1]) {
        const n = Number(mn[1].replace(/,/g, ""));
        if (n >= 5) armCols.push({ i: c, n, h });
      }
    }
    if (armCols.length < 3 || armCols.length > 10) continue;

    type RowChi = {
      rIdx: number;
      rowLabel: string;
      counts: number[];
      ns: number[];
      chi2: number;
      pExact: number;
      pRep: { val: number; isLt: boolean; raw: string };
      matches: boolean;
    };
    const evaluated: RowChi[] = [];
    for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || isSpanningRow(row)) continue;
      const pRep = parseSimplePVal(row[pCol] ?? "");
      if (!pRep) continue;
      const counts: number[] = [];
      const ns: number[] = [];
      let ok = true;
      for (const arm of armCols) {
        const cell = (row[arm.i] ?? "").trim();
        const m = cell.match(SIMPLE_COUNT_PCT_RE);
        if (!m?.[1] || !m[2]) {
          ok = false;
          break;
        }
        const k = Number(m[1]);
        const pct = Number(m[2]);
        if (k < 0 || k > arm.n || pct > 100.5 || Math.abs(pct - (100 * k) / arm.n) > 3.5) {
          ok = false;
          break;
        }
        counts.push(k);
        ns.push(arm.n);
      }
      if (!ok) continue;
      const totalK = counts.reduce((a, b) => a + b, 0);
      const totalN = ns.reduce((a, b) => a + b, 0);
      if (totalK === 0 || totalK === totalN) continue;
      let chi2 = 0;
      let minExp = Infinity;
      for (let j = 0; j < counts.length; j++) {
        const k = counts[j] ?? 0;
        const n = ns[j] ?? 0;
        const e1 = (n * totalK) / totalN;
        const e0 = (n * (totalN - totalK)) / totalN;
        minExp = Math.min(minExp, e1, e0);
        if (e1 > 0) chi2 += (k - e1) ** 2 / e1;
        if (e0 > 0) chi2 += (n - k - e0) ** 2 / e0;
      }
      if (minExp < 5) continue;
      const pExact = pFromChi2(chi2, counts.length - 1);
      const matches = pRep.isLt
        ? pExact <= pRep.val * 2.5
        : Math.abs(pExact - pRep.val) <= Math.max(0.08, 0.35 * Math.max(pExact, pRep.val));
      evaluated.push({
        rIdx,
        rowLabel: (row[0] ?? `Row ${rIdx + 1}`).slice(0, 55),
        counts,
        ns,
        chi2,
        pExact,
        pRep,
        matches,
      });
    }

    const matchingSiblings = evaluated.filter((e) => e.matches).length;
    if (matchingSiblings < 1) continue;

    for (const e of evaluated) {
      const severeFalseSig = (e.pRep.isLt ? e.pRep.val <= 0.01 : e.pRep.val <= 0.01) && e.pExact >= 0.25;
      const severeFalseNull = !e.pRep.isLt && e.pRep.val >= 0.25 && e.pExact <= 0.005;
      if (severeFalseSig || severeFalseNull) {
        const summary = e.counts.map((k, idx) => `${k}/${e.ns[idx]}`).join(", ");
        findings.push({
          id: `clin-2xk-p-${tbl.id}-${e.rIdx}`,
          detector: "clinical_rct_2x2",
          label: `2×${e.counts.length} contingency p-value severely contradicts arm counts (${tbl.id})`,
          severity: "CRITICAL",
          excerpt: `${tbl.id} · ${e.rowLabel}: [${summary}], printed p = ${e.pRep.raw}`,
          reported: `p = ${e.pRep.raw}`,
          computed: `2×${e.counts.length} Pearson χ²(${e.counts.length - 1}) = ${e.chi2.toFixed(2)}, p = ${e.pExact.toFixed(4)}`,
          explanation: `Recomputing the 2×${e.counts.length} contingency table (${summary}) yields χ²(${e.counts.length - 1}) = ${e.chi2.toFixed(2)}, p = ${e.pExact.toFixed(4)} (${matchingSiblings} sibling row(s) match Pearson χ²), reversing printed p = ${e.pRep.raw}.`,
          assumption:
            "Applies to unadjusted 2×k Pearson chi-square tests across independent column arms without row-level missingness.",
        });
      }
    }
  }
  return findings;
}

const PER_UNIT_SCALE_RE = /\bper\s+(\d+)\s*[- ]?(?:point|pt|unit|year|yr|mmhg|mg|kg|cm|sd|increment|step)s?\b/i;

function parseRatioCiTriple(raw: string): { est: number; lo: number; hi: number; dEst: number; dLo: number; dHi: number } | null {
  const s = raw.trim().replace(/[−–—]/g, "-");
  const m = s.match(/^(\d+\.\d+)\s*[[(]\s*(\d+\.\d+)\s*(?:-|to|,)\s*(\d+\.\d+)\s*[\])]$/i);
  if (!m?.[1] || !m[2] || !m[3]) return null;
  const est = Number(m[1]);
  const lo = Number(m[2]);
  const hi = Number(m[3]);
  if (!(est > 0 && lo > 0 && hi > lo)) return null;
  return {
    est,
    lo,
    hi,
    dEst: roundingHalfStep(m[1]),
    dLo: roundingHalfStep(m[2]),
    dHi: roundingHalfStep(m[3]),
  };
}

export function scanScaledRatioPowerLawAndFisherZ(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  for (const tbl of tables) {
    const tblCtx = `${tbl.caption} ${tbl.headers.join(" ")}`;
    const isRatioTbl = RATIO_HEAD_RE.test(tblCtx);

    if (isRatioTbl) {
      type ScaledRow = { rIdx: number; baseLabel: string; scaleK: number; col: number; triple: NonNullable<ReturnType<typeof parseRatioCiTriple>> };
      const scaledRows: ScaledRow[] = [];
      for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || isSpanningRow(row)) continue;
        const lbl = (row[0] ?? "").trim();
        const sm = lbl.match(PER_UNIT_SCALE_RE);
        if (!sm?.[1]) continue;
        const k = Number(sm[1]);
        if (!Number.isInteger(k) || k < 1 || k > 20) continue;
        const baseLabel = lbl
          .replace(PER_UNIT_SCALE_RE, "")
          .replace(/[(),:\s]+/g, " ")
          .trim()
          .toLowerCase();
        for (let c = 1; c < row.length; c++) {
          const triple = parseRatioCiTriple(row[c] ?? "");
          if (triple) {
            scaledRows.push({ rIdx, baseLabel, scaleK: k, col: c, triple });
          }
        }
      }

      for (const r1 of scaledRows) {
        if (r1.scaleK !== 1) continue;
        for (const rk of scaledRows) {
          if (rk.scaleK <= 1 || rk.col !== r1.col) continue;
          if (rk.baseLabel !== r1.baseLabel && Math.abs(rk.rIdx - r1.rIdx) > 2) continue;
          if (r1.baseLabel && rk.baseLabel && r1.baseLabel !== rk.baseLabel) continue;
          const k = rk.scaleK;
          const checks: Array<{ name: string; b1: number; d1: number; bk: number; dk: number }> = [
            { name: "OR/HR", b1: r1.triple.est, d1: r1.triple.dEst, bk: rk.triple.est, dk: rk.triple.dEst },
            { name: "lower 95% CI", b1: r1.triple.lo, d1: r1.triple.dLo, bk: rk.triple.lo, dk: rk.triple.dLo },
            { name: "upper 95% CI", b1: r1.triple.hi, d1: r1.triple.dHi, bk: rk.triple.hi, dk: rk.triple.dHi },
          ];
          for (const ch of checks) {
            const expLo = Math.max(0, ch.b1 - ch.d1) ** k - ch.dk;
            const expHi = (ch.b1 + ch.d1) ** k + ch.dk;
            const expMid = ch.b1 ** k;
            if (ch.bk < expLo - 0.015 || ch.bk > expHi + 0.015) {
              findings.push({
                id: `clin-or-power-${tbl.id}-${r1.rIdx}-${rk.rIdx}-${ch.name}`,
                detector: "clinical_ci_p",
                label: `Scaled ${k}-unit ${ch.name} contradicts 1-unit power law (${tbl.id})`,
                severity: "HIGH",
                excerpt: `${tbl.id} · 1-unit ${r1.triple.est} (${r1.triple.lo}–${r1.triple.hi}) vs ${k}-unit ${rk.triple.est} (${rk.triple.lo}–${rk.triple.hi})`,
                reported: `${k}-unit ${ch.name} = ${ch.bk}`,
                computed: `${ch.b1}^${k} = ${expMid.toFixed(3)} (rounding range [${expLo.toFixed(3)}, ${expHi.toFixed(3)}])`,
                explanation: `Scaling a 1-unit ratio ${ch.b1} to ${k} units must satisfy (${ch.b1})^${k} = ${expMid.toFixed(3)} (within [${expLo.toFixed(3)}, ${expHi.toFixed(3)}] under rounding), contradicting printed ${ch.bk}.`,
                assumption: "Applies to linear-in-log-odds / log-hazard regression scaling of the same predictor.",
              });
              break;
            }
          }
        }
      }
    }

    const rCiCol = tbl.headers.findIndex((h) =>
      /^(?:r|pooled\s+r|correlation)\s*\(\s*(?:bonferroni\s+)?(?:95%\s*)?ci\s*\)$/i.test((h ?? "").trim()),
    );
    if (rCiCol !== -1) {
      for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || rCiCol >= row.length || isSpanningRow(row)) continue;
        const raw = (row[rCiCol] ?? "").trim().replace(/[−–—]/g, "-");
        const m = raw.match(/^([+-]?0?\.\d+)\s*[[(]\s*([+-]?0?\.\d+)\s*(?:-|to|,)\s*([+-]?0?\.\d+)\s*[\])]$/i);
        if (!m?.[1] || !m[2] || !m[3]) continue;
        const r = Number(m[1]);
        const lo = Number(m[2]);
        const hi = Number(m[3]);
        if (!(lo > -0.98 && hi < 0.98 && lo < r && r < hi)) continue;
        const zMid = Math.tanh((Math.atanh(lo) + Math.atanh(hi)) / 2);
        const linMid = (lo + hi) / 2;
        if (Math.abs(r - zMid) > 0.08 && Math.abs(r - linMid) > 0.06) {
          const rowLabel = (row[0] ?? `Row ${rIdx + 1}`).slice(0, 50);
          findings.push({
            id: `clin-fisher-z-ci-${tbl.id}-${rIdx}`,
            detector: "clinical_ci_p",
            label: `Correlation r is severely asymmetric inside its own CI (${tbl.id})`,
            severity: "HIGH",
            excerpt: `${tbl.id} · ${rowLabel}: ${raw}`,
            reported: `r = ${r} with CI (${lo}, ${hi})`,
            computed: `Fisher-z CI center = ${zMid.toFixed(3)} (linear midpoint = ${linMid.toFixed(3)})`,
            explanation: `In ${tbl.id} (${rowLabel}), correlation r = ${r} sits far off-center inside (${lo}, ${hi}), whose Fisher-z midpoint is ${zMid.toFixed(3)} (Δ = ${Math.abs(r - zMid).toFixed(3)}), consistent with a copy-pasted or misprinted CI.`,
            assumption: "Applies to symmetric Fisher-z or Wald correlation confidence intervals (not heavily skewed bootstrap intervals).",
          });
        }
      }
    }
  }
  return findings;
}

export function scanClinicalAndMatrixTables(text: string): {
  tablesParsed: number;
  findings: AdvancedFinding[];
} {
  const tables = parseTablesFromText(text);
  const rawFindings: AdvancedFinding[] = [
    ...(tables.length
      ? [
          ...scanBayesDiagnosticTables(tables),
          ...scanProbabilityCiBounds(tables),
          ...scanBoundedScaleVariance(tables),
          ...scanPrePostTriangleInequality(tables),
          ...scanPrePostGainMeanClosure(tables),
          ...scanMlClassificationTables(tables),
          ...scanTabularOutOfRangePValues(tables),
          ...scanCiPContradictions(tables),
          ...scanMeanDiffCiPContradictions(tables),
          ...scanRegressionSignConflicts(tables),
          ...scanTablePointOutsideCi(tables),
          ...scanRct2x2Tables(tables),
          ...scanSummaryTableChiSquare(tables),
          ...scanTableCountPercentAndArmSums(tables),
          ...scanRowDenominatorCountPercentTables(tables),
          ...scanSummaryOrderingTables(tables),
          ...scanOverallMeanOutsideSubgroups(tables),
          ...scanNegativeStandardErrors(tables),
          ...scanGeneralAdjustedPValueOrder(tables),
          ...scanMultiArmContingencyPValues(tables),
          ...scanScaledRatioPowerLawAndFisherZ(tables),
          ...scanAnovaEtaSquaredTables(tables, text),
          ...scanAnovaMeanSquareTables(tables),
          ...scanNegativeRSquaredTables(tables),
          ...scanWbcDifferentialSums(tables),
          ...scanPooledSdVarianceTables(tables),
          ...scanProseOverallVsSubgroupVarianceTables(tables, text),
          ...scanCrossTableDuplicatedColumns(tables),
          ...scanBetaRatioTables(tables),
          ...scanExtremeSmdTables(tables),
          ...scanCorrelationMatrices(tables, text),
          ...scanSemMeasurementTables(tables, text),
          ...scanGranthamZeroScoreTables(tables),
          ...scanAttainedExtremeSdBounds(tables),
          ...scanMissingSubgroupVariance(tables),
        ]
      : []),
    ...scanProseRatioCiBounds(text),
    ...scanNegativeRSquaredProse(text),
    ...scanEstimateSeZMismatch(text),
    ...scanEstimateSeRatioTables(text),
    ...scanProseTwoArmPValue(text),
    ...scanMannWhitneyGrimu(text),
  ];
  const dedup = new Set<string>();
  const findings = rawFindings.filter((f) => {
    const k = `${f.excerpt}|${f.computed}`;
    if (dedup.has(k)) return false;
    dedup.add(k);
    return true;
  });

  return {
    tablesParsed: tables.length,
    findings: findings.slice(0, 40),
  };
}

export const SAMPLE_CLINICAL_TABLE_TEXT = [
  "Table 2. Diagnostic accuracy and regression outcomes",
  "Model\tSensitivity\tSpecificity\tPPV\tNPV\tAccuracy",
  "DeepDx-v2\t88.0%\t90.0%\t91.5%\t55.0%\t94.2%",
  "",
  "Table 3. Primary trial adverse events",
  "Event\tDrug (n = 100)\tPlacebo (n = 100)\tP value",
  "Severe rash\t12 (12.0%)\t10 (10.0%)\t0.002",
  "Hospitalization\t14 (14.0%)\t13 (13.0%)\t0.004",
  "",
  "Table 4. Construct intercorrelation matrix",
  "Construct\t1\t2\t3\t4",
  "1. Trust\t1.00\t0.90\t-0.80\t0.20",
  "2. Adoption\t0.90\t1.00\t0.90\t0.25",
  "3. Risk\t-0.80\t0.90\t1.00\t0.15",
  "4. Loyalty\t0.20\t0.25\t0.15\t1.00",
].join("\n");
