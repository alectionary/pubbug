import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
  hasPm: boolean;
}

interface ParsedTable {
  startLine: number;
  endLine: number;
  context: string;
  caption: string;
  headerRows: string[][];
  headers: string[];
  rows: Array<{ lineIdx: number; rawLine: string; cells: string[] }>;
}

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f\u2007]/g, " ")
    .replace(/[\u2010\u2011]/g, "-");
}

function cleanHdr(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(/[′’`]/g, "'")
    .trim()
    .toLowerCase();
}

function parseNum(raw: string): NumVal | null {
  let trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/\u00b7/g, ".");
  if (!trimmed || /^[<>≤≥~≈]/.test(trimmed)) return null;
  if (/^[+-]?0,\d+/.test(trimmed)) {
    trimmed = trimmed.replace(",", ".");
  } else if (/^[+-]?\d{1,2},\d{1,2}(?:\s*%)?$/.test(trimmed)) {
    trimmed = trimmed.replace(",", ".");
  } else {
    trimmed = trimmed.replace(/(?<=[1-9]\d*),(?=\d{3}(?:\b|\.|$))/g, "");
  }
  const pmMatch = trimmed.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*(?:±|\+\/-|\+\s*-|\(\s*±?\s*\d)/,
  );
  if (pmMatch?.[1]) {
    const numStr = pmMatch[1].replace(/^\+/, "");
    const val = Number(numStr);
    if (!Number.isFinite(val)) return null;
    const dot = numStr.indexOf(".");
    const decimals = dot === -1 ? 0 : numStr.length - dot - 1;
    return {
      val,
      raw: numStr,
      decimals,
      halfUlp: 0.5 * Math.pow(10, -decimals),
      isPercent: Boolean(pmMatch[2]),
      hasPm: true,
    };
  }
  const m = trimmed.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*(?:\*{1,4}|[†‡§#]+|[a-g]{1,2}\b))?$/,
  );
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
    hasPm: false,
  };
}

function parseIntCount(raw: string): number | null {
  const n = parseNum(raw);
  if (!n || n.isPercent || n.hasPm) return null;
  if (!Number.isInteger(n.val) || n.val < 0) return null;
  return n.val;
}

function stripParenPct(s: string): string {
  return s.replace(/\s*\([^)]*%[^)]*\)/g, "").trim();
}

function parseTableCells(line: string): string[] {
  if (line.includes("\t")) {
    return line
      .replace(/\r$/, "")
      .split("\t")
      .map((c) => c.trim());
  }
  const trimmed = line.trim();
  if (trimmed.includes("|")) {
    const inner = trimmed.replace(/^\|/, "").replace(/\|$/, "");
    const parts = inner.split("|").map((c) => c.trim());
    if (parts.length >= 2) return parts;
  }
  return [];
}

function isDividerCells(cells: readonly string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c) || c === "");
}

function countNumericCells(cells: readonly string[]): number {
  let count = 0;
  for (const c of cells) {
    if (parseNum(c) !== null) count++;
  }
  return count;
}

function extractTabTables(text: string): ParsedTable[] {
  const lines = normalizeText(text).split(/\r?\n/);
  const tables: ParsedTable[] = [];
  let i = 0;
  while (i < lines.length) {
    const cells = parseTableCells(lines[i] ?? "");
    if (cells.length < 3) {
      i++;
      continue;
    }
    const block: Array<{ lineIdx: number; rawLine: string; cells: string[] }> = [];
    let j = i;
    while (j < lines.length) {
      const rl = lines[j] ?? "";
      const rc = parseTableCells(rl);
      if (rc.length < 2) break;
      if (!isDividerCells(rc)) {
        block.push({ lineIdx: j, rawLine: rl, cells: rc });
      }
      j++;
    }
    if (block.length >= 2) {
      const ctxStart = Math.max(0, i - 6);
      const ctxEnd = Math.min(lines.length, j + 4);
      const preCtx = lines.slice(ctxStart, i).join(" ");
      const capLines: string[] = [];
      for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
        const l = (lines[k] ?? "").trim();
        if (!l) break;
        if (/^(?:fig(?:ure)?\.?\s*\d)/i.test(l)) break;
        capLines.unshift(l);
        if (/^table\s+\d/i.test(l)) break;
      }
      const postCtx = lines.slice(j, ctxEnd).join(" ");
      const firstRow = block[0];
      if (firstRow) {
        let headerCount = 1;
        if (
          block.length >= 3 &&
          block[1] &&
          countNumericCells(block[1].cells) === 0 &&
          block[1].cells.filter(Boolean).length >= 2
        ) {
          headerCount = 2;
        }
        const headerRows = block.slice(0, headerCount).map((b) => b.cells);
        const maxCols = Math.max(...block.map((b) => b.cells.length));
        const headers: string[] = [];
        for (let col = 0; col < maxCols; col++) {
          const parts: string[] = [];
          for (const hr of headerRows) {
            const v = (hr[col] ?? "").trim();
            if (v && !parts.includes(v)) parts.push(v);
          }
          headers.push(parts.join(" "));
        }
        const dataRows = block.slice(headerCount);
        if (dataRows.length >= 1) {
          tables.push({
            startLine: i,
            endLine: j - 1,
            context: `${preCtx} ${headerRows.flat().join(" ")} ${postCtx}`,
            caption: `${capLines.join(" ")} ${headerRows.flat().join(" ")}`,
            headerRows,
            headers,
            rows: dataRows,
          });
        }
      }
    }
    i = Math.max(i + 1, j);
  }
  return tables;
}

function extractAlignedRowCells(
  rowCells: readonly string[],
  headerLen: number,
  colIdx: number,
): string {
  if (rowCells.length === headerLen) {
    return rowCells[colIdx] ?? "";
  }
  return "";
}

function isSummaryRowLabel(label: string): boolean {
  return /^(?:mean|average|avg\.?|overall|total|sum|pooled|all\s+(?:sites?|populations?|loci|samples?)|grand\s+mean|sd|se|s\.?d\.?|s\.?e\.?|min|max|range|cv|f[- ]?value|p[- ]?value|anova|sig\.?)\b/i.test(
    label.trim(),
  );
}

function isStatSummaryRow(label: string): boolean {
  return /^(?:sd|se|s\.?d\.?|s\.?e\.?|std\.?\s*dev|std\.?\s*err|variance|cv|f[- ]?(?:value|stat|ratio)?|p[- ]?value|t[- ]?value|z[- ]?value|chi|χ|r2|r²|df|d\.?f\.?|sig\.?|l\.?s\.?d\.?|anova|kruskal|wilcoxon|mann[- ]?whitney|min(?:imum)?|max(?:imum)?|range|iqr|median|skewness|kurtosis|ci|95%\s*ci|lower|upper|sum)\b/i.test(
    label.trim(),
  );
}

function logGamma(z: number): number {
  const coeffs = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm1 = z - 1;
  let x = coeffs[0] ?? 1;
  for (let i = 1; i < coeffs.length; i++) {
    x += (coeffs[i] ?? 0) / (zm1 + i);
  }
  const t = zm1 + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm1 + 0.5) * Math.log(t) - t + Math.log(x);
}

function regularizedGammaQ(a: number, x: number): number {
  if (!(a > 0) || x < 0) return Number.NaN;
  if (x === 0) return 1;
  const eps = 3e-12;
  const fpMin = 1e-30;
  const gln = logGamma(a);
  if (x < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 200; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * eps) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - gln);
    return Math.max(0, Math.min(1, 1 - p));
  }
  let b = x + 1 - a;
  let c = 1 / fpMin;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = b + an / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return Math.max(0, Math.min(1, Math.exp(-x + a * Math.log(x) - gln) * h));
}

function chi2PValue(chi2: number, df: number): number {
  if (!Number.isFinite(chi2) || chi2 < 0 || df <= 0) return Number.NaN;
  return regularizedGammaQ(df / 2, chi2 / 2);
}

export function computePielouEvenness(
  shannon: number,
  richness: number,
  logBase = Math.E,
): number {
  if (
    !Number.isFinite(shannon) ||
    !Number.isFinite(richness) ||
    richness <= 1 ||
    logBase <= 1
  ) {
    return Number.NaN;
  }
  const denom = Math.log(richness) / Math.log(logBase);
  return denom > 0 ? shannon / denom : Number.NaN;
}

export function computeShannonMax(richness: number, logBase = Math.E): number {
  if (!Number.isFinite(richness) || richness < 1 || logBase <= 1) return Number.NaN;
  return Math.log(richness) / Math.log(logBase);
}

export function computeHillN1(shannon: number, logBase = Math.E): number {
  if (!Number.isFinite(shannon) || shannon < 0 || logBase <= 1) return Number.NaN;
  return Math.pow(logBase, shannon);
}

export function computeHillN2FromSimpson(
  simpson: number,
  isGiniSimpson = true,
): number {
  if (!Number.isFinite(simpson)) return Number.NaN;
  const lambda = isGiniSimpson ? 1 - simpson : simpson;
  if (lambda <= 0 || lambda > 1) return Number.NaN;
  return 1 / lambda;
}

export function computeBaselgaTotal(turnover: number, nestedness: number): number {
  if (!Number.isFinite(turnover) || !Number.isFinite(nestedness)) return Number.NaN;
  return turnover + nestedness;
}

export function computeFisFromHoHe(ho: number, he: number): number {
  if (!Number.isFinite(ho) || !Number.isFinite(he) || he <= 0) return Number.NaN;
  return (he - ho) / he;
}

export function computeFitFromFisFst(fis: number, fst: number): number {
  if (!Number.isFinite(fis) || !Number.isFinite(fst)) return Number.NaN;
  return 1 - (1 - fis) * (1 - fst);
}

export function computeNeiGst(hs: number, ht: number): number {
  if (!Number.isFinite(hs) || !Number.isFinite(ht) || ht <= 0) return Number.NaN;
  return (ht - hs) / ht;
}

export function computeBiallelicHwe(
  nAA: number,
  nAa: number,
  naa: number,
): {
  n: number;
  p: number;
  q: number;
  ho: number;
  he: number;
  expAA: number;
  expAa: number;
  expaa: number;
  chi2: number;
  yatesChi2: number;
  pValue: number;
} {
  const n = nAA + nAa + naa;
  if (n <= 0 || nAA < 0 || nAa < 0 || naa < 0) {
    return {
      n: 0,
      p: Number.NaN,
      q: Number.NaN,
      ho: Number.NaN,
      he: Number.NaN,
      expAA: Number.NaN,
      expAa: Number.NaN,
      expaa: Number.NaN,
      chi2: Number.NaN,
      yatesChi2: Number.NaN,
      pValue: Number.NaN,
    };
  }
  const p = (2 * nAA + nAa) / (2 * n);
  const q = 1 - p;
  const ho = nAa / n;
  const he = 2 * p * q;
  const expAA = n * p * p;
  const expAa = n * 2 * p * q;
  const expaa = n * q * q;
  if (expAA <= 0 || expAa <= 0 || expaa <= 0) {
    return {
      n,
      p,
      q,
      ho,
      he,
      expAA,
      expAa,
      expaa,
      chi2: 0,
      yatesChi2: 0,
      pValue: 1,
    };
  }
  const chi2 =
    ((nAA - expAA) ** 2) / expAA +
    ((nAa - expAa) ** 2) / expAa +
    ((naa - expaa) ** 2) / expaa;
  const yatesChi2 =
    (Math.max(0, Math.abs(nAA - expAA) - 0.5) ** 2) / expAA +
    (Math.max(0, Math.abs(nAa - expAa) - 0.5) ** 2) / expAa +
    (Math.max(0, Math.abs(naa - expaa) - 0.5) ** 2) / expaa;
  return {
    n,
    p,
    q,
    ho,
    he,
    expAA,
    expAa,
    expaa,
    chi2,
    yatesChi2,
    pValue: chi2PValue(chi2, 1),
  };
}

export function computeAmovaPhiSt(varAmong: number, varTotal: number): number {
  if (!Number.isFinite(varAmong) || !Number.isFinite(varTotal) || varTotal <= 0) {
    return Number.NaN;
  }
  return varAmong / varTotal;
}

export function computeHeritability(varGenetic: number, varPhenotypic: number): number {
  if (!Number.isFinite(varGenetic) || !Number.isFinite(varPhenotypic) || varPhenotypic <= 0) {
    return Number.NaN;
  }
  return varGenetic / varPhenotypic;
}

export function computeBreedersResponse(
  h2: number,
  selectionDifferential: number,
): number {
  if (!Number.isFinite(h2) || !Number.isFinite(selectionDifferential)) return Number.NaN;
  return h2 * selectionDifferential;
}

export function computePermanovaF(
  ssTerm: number,
  dfTerm: number,
  ssRes: number,
  dfRes: number,
): number {
  if (
    !Number.isFinite(ssTerm) ||
    !Number.isFinite(dfTerm) ||
    !Number.isFinite(ssRes) ||
    !Number.isFinite(dfRes) ||
    ssTerm < 0 ||
    dfTerm <= 0 ||
    ssRes <= 0 ||
    dfRes <= 0
  ) {
    return Number.NaN;
  }
  return (ssTerm / dfTerm) / (ssRes / dfRes);
}

export function computeIsoperimetricSurfaceFloor(volume: number): number {
  if (!Number.isFinite(volume) || volume <= 0) return Number.NaN;
  return Math.cbrt(36 * Math.PI * volume * volume);
}

function snippetOf(rawLine: string): string {
  return rawLine.replace(/\s+/g, " ").trim().slice(0, 190);
}

const ALPHA_DOMAIN_CUE =
  /\b(?:shannon|pielou|chao\s*1|simpson|evenness|richness|alpha[- ]?diversity|hill\s+number|otus?|asvs?|biodiversity|species\s+diversity|margalef|ace\b|sobs|observed\s+(?:species|otus|asvs|features))\b/i;

const NON_RAW_STAT_TABLE_CUE =
  /\b(?:correlation|spearman|pearson|kendall|regression|glm|glmm|lmm|mixed[- ]?model|anova|permanova|mantel|effect\s+size|cohen|hedges|log2?[- ]?fold|z[- ]?score|standardized|difference|change\s+in|slope|coefficient|loading|pca|rda|cca|sem\b|path\s+analysis|kruskal|wilcoxon|mann[- ]?whitney)\b/i;

const MTDNA_HAPLOTYPE_TABLE_CUE =
  /\b(?:haplotype|polymorphic\s+sites?|nucleotide\s+diversity|tajima|fu'?s\s*fs|hd\b|coi\b|cytb|mtdna|d-loop)\b/i;

export function scanEcoAlphaDiversity(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || !ALPHA_DOMAIN_CUE.test(text)) return findings;
  const seen = new Set<string>();
  const tables = extractTabTables(text);

  for (const tbl of tables) {
    if (!ALPHA_DOMAIN_CUE.test(tbl.context)) continue;
    if (NON_RAW_STAT_TABLE_CUE.test(tbl.context)) continue;
    if (MTDNA_HAPLOTYPE_TABLE_CUE.test(tbl.headers.join(" "))) continue;

    const hLen = tbl.headers.length;
    const ch = tbl.headers.map(cleanHdr);

    let sCol = -1;
    let hCol = -1;
    let jCol = -1;
    let chao1Col = -1;
    let aceCol = -1;
    let simpDomCol = -1;
    let simpGiniCol = -1;
    let invSimpsonCol = -1;
    let n1Col = -1;
    let n2Col = -1;

    for (let c = 0; c < hLen; c++) {
      const h = ch[c] ?? "";
      if (!h) continue;
      if (/\b(?:p[- ]?value|f[- ]?value|t[- ]?value|z[- ]?value|se\b|sd\b|ci\b|std|error|diff|change|delta|Δ|ratio|%|percent|rank|weight|load|corr|r2|r²)\b/i.test(h)) {
        continue;
      }
      if (
        sCol === -1 &&
        (/^(?:s|sobs|s_?obs|n0|q\s*=\s*0|0d|\^0d|richness|species\s+richness|observed\s+(?:species|richness|otus?|asvs?|features?|taxa)|no\.?\s*of\s*(?:species|otus?|asvs?|taxa)|number\s+of\s+(?:species|otus?|asvs?|taxa)|total\s+(?:species|otus?|asvs?)|otus?|asvs?)(?:\s*\([^)]*\))?$/i.test(
          h,
        ) ||
          /^(?:species\s+richness|observed\s+species|observed\s+otus?|observed\s+asvs?|observed\s+features?)\b/i.test(
            h,
          ))
      ) {
        sCol = c;
      } else if (
        chao1Col === -1 &&
        /^(?:chao\s*1|chao1\s*(?:index|richness|estimator)?)(?:\s*\([^)]*\))?$/i.test(h)
      ) {
        chao1Col = c;
      } else if (
        aceCol === -1 &&
        /^(?:ace|ace\s*(?:index|richness|estimator))(?:\s*\([^)]*\))?$/i.test(h)
      ) {
        aceCol = c;
      } else if (
        hCol === -1 &&
        (/^(?:h'|h\s*'|shannon|shannon[- ]?wiener|shannon[- ]?weaver|shannon\s+(?:index|diversity|entropy|h'?))(?:\s*\([^)]*\))?$/i.test(
          h,
        ) ||
          /^shannon(?:'s)?\s+(?:diversity|index|wiener|weaver)/i.test(h)) &&
        !/evenness|equitability|exp|effective|hill|pielou/i.test(h)
      ) {
        hCol = c;
      } else if (
        jCol === -1 &&
        (/^(?:j'|j\s*'|pielou(?:'s)?\s*(?:evenness|index|equitability|j'?)?|evenness(?:\s*\(j'?\))?|shannon\s+(?:evenness|equitability)|equitability)(?:\s*\([^)]*\))?$/i.test(
          h,
        ) ||
          /^pielou/i.test(h)) &&
        !/simpson|heip|smith|wilson|camargo|bulla|e_?var/i.test(h)
      ) {
        jCol = c;
      } else if (
        n1Col === -1 &&
        /^(?:n1|q\s*=\s*1|1d|\^1d|hill\s*1|exp\s*\(\s*h'?\s*\)|shannon\s+hill)$/i.test(h)
      ) {
        n1Col = c;
      } else if (
        invSimpsonCol === -1 &&
        /^(?:inv\.?\s*simpson|inverse\s+simpson|1\s*\/\s*[dλ]|(?:reciprocal\s+(?:of\s+)?simpson|simpson(?:'s)?\s+reciprocal)(?:\s+index)?(?:\s*\(1\s*\/\s*d\))?)$/i.test(
          h,
        )
      ) {
        invSimpsonCol = c;
      } else if (n2Col === -1 && /^(?:n2|q\s*=\s*2|2d|\^2d|hill\s*2)$/i.test(h)) {
        n2Col = c;
      } else if (
        simpGiniCol === -1 &&
        /^(?:1\s*-\s*d|1\s*-\s*λ|1\s*-\s*simpson|gini[- ]?simpson|simpson(?:'s)?\s+(?:diversity\s+)?index\s*\(\s*1\s*-\s*[dλ]\s*\))$/i.test(
          h,
        )
      ) {
        simpGiniCol = c;
      } else if (
        simpDomCol === -1 &&
        /^(?:simpson(?:'s)?\s*(?:dominance(?:\s+index)?|index|diversity|d)?(?:\s*\(\s*[dλ]\s*\))?|dominance\s*\(\s*d\s*\))$/i.test(
          h,
        ) &&
        !/inv|reciprocal|evenness|1\s*\/|1\s*-/i.test(h)
      ) {
        simpDomCol = c;
      }
    }

    const effN2Col = n2Col !== -1 ? n2Col : invSimpsonCol;
    const isRarefiedMismatchCtx =
      /\b(?:rarefied|subsampled|unrarefied|pooled\s+richness|total\s+number\s+of\s+species\s+across)\b/i.test(
        tbl.context,
      );

    const colHasMultipleNegatives = (col: number): boolean => {
      if (col === -1) return false;
      let negs = 0;
      for (const r of tbl.rows) {
        const v = parseNum(extractAlignedRowCells(r.cells, hLen, col));
        if (v && v.val < -0.005) negs++;
      }
      return negs >= 2;
    };

    const jColInvalid = jCol === -1 || colHasMultipleNegatives(jCol);
    const hColInvalid = hCol === -1 || colHasMultipleNegatives(hCol);

    let jNonUnitCol = false;
    if (!jColInvalid) {
      const jVals: NumVal[] = [];
      for (const r of tbl.rows) {
        const lbl = r.cells[0] ?? "";
        if (isStatSummaryRow(lbl)) continue;
        const v = parseNum(extractAlignedRowCells(r.cells, hLen, jCol));
        if (v) jVals.push(v);
      }
      if (
        jVals.length >= 2 &&
        jVals.filter((x) => x.val > 1.5).length >= Math.max(2, Math.ceil(jVals.length * 0.5))
      ) {
        jNonUnitCol = true;
      }
    }

    let sLooksRarefiedOrMean = false;
    if (sCol !== -1) {
      let pmOrFloat = 0;
      let validS = 0;
      for (const r of tbl.rows) {
        const lbl = r.cells[0] ?? "";
        if (isStatSummaryRow(lbl)) continue;
        const sv = parseNum(extractAlignedRowCells(r.cells, hLen, sCol));
        if (!sv) continue;
        validS++;
        if (sv.hasPm || !Number.isInteger(sv.val)) pmOrFloat++;
      }
      if (validS > 0 && pmOrFloat / validS >= 0.3) sLooksRarefiedOrMean = true;
    }

    let jMatchesLn = 0;
    let jMatchesLog2 = 0;
    let jMatchesLog10 = 0;
    const impliedHOverJ: number[] = [];
    if (sCol !== -1 && !hColInvalid && !jColInvalid && !jNonUnitCol) {
      for (const r of tbl.rows) {
        const lbl = r.cells[0] ?? "";
        if (isStatSummaryRow(lbl)) continue;
        const sv = parseNum(extractAlignedRowCells(r.cells, hLen, sCol));
        const hv = parseNum(extractAlignedRowCells(r.cells, hLen, hCol));
        const jv = parseNum(extractAlignedRowCells(r.cells, hLen, jCol));
        if (!sv || !hv || !jv || sv.val <= 1 || hv.val <= 0 || jv.val <= 0.05) continue;
        impliedHOverJ.push(hv.val / jv.val);
        const jLn = hv.val / Math.log(sv.val);
        const j2 = hv.val / Math.log2(sv.val);
        const j10 = hv.val / Math.log10(sv.val);
        if (Math.abs(jv.val - jLn) <= 0.03) jMatchesLn++;
        if (Math.abs(jv.val - j2) <= 0.03) jMatchesLog2++;
        if (Math.abs(jv.val - j10) <= 0.03) jMatchesLog10++;
      }
    }

    const usesGlobalRichnessDenom =
      impliedHOverJ.length >= 3 &&
      Math.max(...impliedHOverJ) - Math.min(...impliedHOverJ) <= 0.08;

    for (const r of tbl.rows) {
      const rowLabel = r.cells[0] ?? `Row ${r.lineIdx + 1}`;
      if (isStatSummaryRow(rowLabel)) continue;
      if (r.cells.length !== hLen) continue;

      const sVal = sCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, sCol)) : null;
      const hVal = !hColInvalid ? parseNum(extractAlignedRowCells(r.cells, hLen, hCol)) : null;
      const jVal = !jColInvalid ? parseNum(extractAlignedRowCells(r.cells, hLen, jCol)) : null;
      const chaoVal =
        chao1Col !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, chao1Col)) : null;
      const aceVal = aceCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, aceCol)) : null;
      const n1Val = n1Col !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, n1Col)) : null;
      const n2Val = effN2Col !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, effN2Col)) : null;
      const simpDomVal =
        simpDomCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, simpDomCol)) : null;
      const simpGiniVal =
        simpGiniCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, simpGiniCol)) : null;

      if (jVal && !jNonUnitCol && !jVal.isPercent && !isSummaryRowLabel(rowLabel)) {
        if (jVal.val > 1.0 + jVal.halfUlp + 0.02 || jVal.val < -jVal.halfUlp - 0.01) {
          const key = `pielou-bound:${tbl.startLine}:${rowLabel}:${jVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-alpha-${findings.length + 1}`,
              detector: "eco_alpha_diversity",
              label: `Pielou's evenness J' outside [0, 1] (${rowLabel})`,
              severity: "HIGH",
              excerpt: snippetOf(r.rawLine),
              reported: `J' = ${jVal.raw}`,
              computed: "0 ≤ J' = H' / ln(S) ≤ 1 always",
              explanation: `Pielou's evenness J' = H' / ln(S) is bounded strictly within [0, 1] for every assemblage with S ≥ 2 species. Reported J' = ${jVal.raw} lies outside [0, 1].`,
              assumption:
                "Applies to standard Pielou evenness J' on the [0, 1] scale (not percentage scale or correlation/regression tables).",
            });
          }
        }
      }

      if (
        sVal &&
        hVal &&
        sVal.val >= 2 &&
        Number.isInteger(sVal.val) &&
        !sVal.hasPm &&
        !hVal.hasPm &&
        !isSummaryRowLabel(rowLabel) &&
        !sLooksRarefiedOrMean &&
        hVal.decimals >= 1
      ) {
        const hMaxLn = Math.log(sVal.val);
        const hMaxLog2 = Math.log2(sVal.val);
        if (hVal.val - hVal.halfUlp > hMaxLog2 + 0.05) {
          const key = `shannon-ub:${tbl.startLine}:${rowLabel}:${hVal.raw}:${sVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-alpha-${findings.length + 1}`,
              detector: "eco_alpha_diversity",
              label: `Shannon diversity H' exceeds theoretical maximum log₂(S) (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: snippetOf(r.rawLine),
              reported: `S = ${sVal.raw}, H' = ${hVal.raw}`,
              computed: `ln(S) = ${hMaxLn.toFixed(3)}, log₂(S) = ${hMaxLog2.toFixed(3)}`,
              explanation: `For S = ${sVal.raw} species, Shannon diversity H' cannot exceed ln(S) = ${hMaxLn.toFixed(3)} (natural log) or log₂(S) = ${hMaxLog2.toFixed(3)} (base-2 log). Reported H' = ${hVal.raw} exceeds even the base-2 upper bound.`,
              assumption:
                "Applies when S is the species/OTU richness of the exact same assemblage for which H' was computed.",
            });
          }
        } else if (
          jMatchesLn >= 2 &&
          jMatchesLog2 === 0 &&
          hVal.val - hVal.halfUlp > hMaxLn + 0.05
        ) {
          const key = `shannon-ub-ln:${tbl.startLine}:${rowLabel}:${hVal.raw}:${sVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-alpha-${findings.length + 1}`,
              detector: "eco_alpha_diversity",
              label: `Shannon diversity H' exceeds ln(S) under natural-log convention (${rowLabel})`,
              severity: "HIGH",
              excerpt: snippetOf(r.rawLine),
              reported: `S = ${sVal.raw}, H' = ${hVal.raw}`,
              computed: `max H' = ln(${sVal.raw}) = ${hMaxLn.toFixed(3)}`,
              explanation: `Other rows in this table confirm natural-log Shannon diversity (J' = H'/ln(S)), which bounds H' ≤ ln(${sVal.raw}) = ${hMaxLn.toFixed(3)}; reported H' = ${hVal.raw} exceeds this upper bound.`,
              assumption:
                "Applies when S and H' belong to the same single assemblage under natural-log Shannon entropy.",
            });
          }
        }
      }

      if (
        sVal &&
        hVal &&
        jVal &&
        !jNonUnitCol &&
        !jVal.isPercent &&
        !usesGlobalRichnessDenom &&
        sVal.val >= 2 &&
        Number.isInteger(sVal.val) &&
        !sVal.hasPm &&
        !hVal.hasPm &&
        !jVal.hasPm &&
        !isSummaryRowLabel(rowLabel) &&
        !sLooksRarefiedOrMean &&
        hVal.val > 0 &&
        jVal.val >= 0 &&
        jVal.val <= 1.01
      ) {
        const bases: Array<{ name: string; b: number }> = [
          { name: "ln", b: Math.E },
          { name: "log₂", b: 2 },
          { name: "log₁₀", b: 10 },
        ];
        let minGap = Number.POSITIVE_INFINITY;
        let bestCalc = Number.NaN;
        let bestName = "ln";
        for (const { name, b } of bases) {
          const denom = Math.log(sVal.val) / Math.log(b);
          const jLo = Math.max(0, hVal.val - hVal.halfUlp) / denom;
          const jHi = (hVal.val + hVal.halfUlp) / denom;
          const repLo = jVal.val - jVal.halfUlp;
          const repHi = jVal.val + jVal.halfUlp;
          const gap = repHi < jLo ? jLo - repHi : jHi < repLo ? repLo - jHi : 0;
          if (gap < minGap) {
            minGap = gap;
            bestCalc = hVal.val / denom;
            bestName = name;
          }
        }
        const preferredBaseMatch =
          (jMatchesLn >= 2 && jMatchesLog2 === 0 && jMatchesLog10 === 0 && bestName !== "ln") ||
          (jMatchesLog2 >= 2 && jMatchesLn === 0 && jMatchesLog10 === 0 && bestName !== "log₂");
        if (minGap > 0.05 || (preferredBaseMatch && minGap > 0.03)) {
          const jLn = hVal.val / Math.log(sVal.val);
          const j2 = hVal.val / Math.log2(sVal.val);
          const j10 = hVal.val / Math.log10(sVal.val);
          const key = `pielou-replay:${tbl.startLine}:${rowLabel}:${sVal.raw}:${hVal.raw}:${jVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-alpha-${findings.length + 1}`,
              detector: "eco_alpha_diversity",
              label: `Pielou's evenness J' contradicts H' / log(S) (${rowLabel})`,
              severity: minGap > 0.1 ? "CRITICAL" : "HIGH",
              excerpt: snippetOf(r.rawLine),
              reported: `S = ${sVal.raw}, H' = ${hVal.raw}, J' = ${jVal.raw}`,
              computed: `H'/ln(S) = ${jLn.toFixed(3)}, H'/log₂(S) = ${j2.toFixed(3)}, H'/log₁₀(S) = ${j10.toFixed(3)}`,
              explanation: `Pielou's evenness J' = H' / log_b(S) does not match reported J' = ${jVal.raw} under any standard logarithm base (closest is ${bestName}: ${bestCalc.toFixed(3)}, gap = ${minGap.toFixed(3)} beyond rounding).`,
              assumption:
                "Applies to single-assemblage rows reporting observed richness S, Shannon H', and Pielou evenness J' = H' / log_b(S).",
              proof: buildVerifiedProof("shannonEvenness", [hVal.val, sVal.val], jVal.raw),
            });
          }
        }
      }

      if (sVal && chaoVal && sVal.val >= 2 && chaoVal.val >= 0 && !isRarefiedMismatchCtx) {
        const margin = Math.max(1.5, sVal.halfUlp + chaoVal.halfUlp + 0.03 * sVal.val);
        if (chaoVal.val + margin < sVal.val) {
          const key = `chao1-lt-s:${tbl.startLine}:${rowLabel}:${sVal.raw}:${chaoVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-alpha-${findings.length + 1}`,
              detector: "eco_alpha_diversity",
              label: `Chao1 richness estimate is strictly less than observed richness S_obs (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: snippetOf(r.rawLine),
              reported: `S_obs = ${sVal.raw}, Chao1 = ${chaoVal.raw}`,
              computed: `Chao1 = S_obs + f₁²/(2f₂) ≥ ${sVal.raw} always`,
              explanation: `By construction (Chao 1984), Chao1 = S_obs + f₁²/(2f₂) (or bias-corrected S_obs + f₁(f₁−1)/(2(f₂+1))) is strictly greater than or equal to observed richness S_obs for every sample and therefore for any sample mean. Reported Chao1 = ${chaoVal.raw} < S_obs = ${sVal.raw} is mathematically impossible.`,
              assumption:
                "Applies when S_obs and Chao1 are computed on the same unrarefied or identically rarefied dataset.",
            });
          }
        }
      }

      if (sVal && aceVal && sVal.val >= 5 && aceVal.val >= 0 && !isRarefiedMismatchCtx) {
        const margin = Math.max(3.0, sVal.halfUlp + aceVal.halfUlp + 0.08 * sVal.val);
        if (aceVal.val + margin < sVal.val) {
          const key = `ace-lt-s:${tbl.startLine}:${rowLabel}:${sVal.raw}:${aceVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-alpha-${findings.length + 1}`,
              detector: "eco_alpha_diversity",
              label: `ACE richness estimate is strictly less than observed richness S_obs (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: snippetOf(r.rawLine),
              reported: `S_obs = ${sVal.raw}, ACE = ${aceVal.raw}`,
              computed: `ACE ≥ S_obs = ${sVal.raw} always`,
              explanation: `The Abundance-based Coverage Estimator (ACE) adds an estimated unseen-species term to S_obs, so ACE ≥ S_obs always. Reported ACE = ${aceVal.raw} < S_obs = ${sVal.raw}.`,
              assumption:
                "Applies when S_obs and ACE are computed on the same unrarefied or identically rarefied dataset.",
            });
          }
        }
      }

      if (
        simpDomVal &&
        simpGiniVal &&
        simpDomVal.val >= 0 &&
        simpDomVal.val <= 1.01 &&
        simpGiniVal.val >= 0 &&
        simpGiniVal.val <= 1.01 &&
        !simpDomVal.hasPm &&
        !simpGiniVal.hasPm
      ) {
        const sum = simpDomVal.val + simpGiniVal.val;
        const tol = simpDomVal.halfUlp + simpGiniVal.halfUlp + 0.015;
        if (Math.abs(sum - 1.0) > tol) {
          const key = `simpson-sum:${tbl.startLine}:${rowLabel}:${simpDomVal.raw}:${simpGiniVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-alpha-${findings.length + 1}`,
              detector: "eco_alpha_diversity",
              label: `Simpson dominance D and Gini-Simpson (1 − D) do not sum to 1.0 (${rowLabel})`,
              severity: "HIGH",
              excerpt: snippetOf(r.rawLine),
              reported: `D = ${simpDomVal.raw}, 1 − D = ${simpGiniVal.raw}`,
              computed: `D + (1 − D) = ${sum.toFixed(4)} (expected 1.0000)`,
              explanation: `Simpson dominance D = Σp_i² and Gini-Simpson diversity 1 − D must sum identically to 1.0. Reported values sum to ${sum.toFixed(4)}.`,
              assumption: "Applies when both D and 1 − D are reported for the same assemblage.",
            });
          }
        }
      }

      if (sVal && n1Val && sVal.val >= 1 && n1Val.val > sVal.val + sVal.halfUlp + n1Val.halfUlp + 0.05) {
        const key = `hill-0-1:${tbl.startLine}:${rowLabel}:${sVal.raw}:${n1Val.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `eco-alpha-${findings.length + 1}`,
            detector: "eco_alpha_diversity",
            label: `Hill number monotonicity violated: ^1D > ^0D (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: snippetOf(r.rawLine),
            reported: `^0D (S) = ${sVal.raw}, ^1D = ${n1Val.raw}`,
            computed: "^0D ≥ ^1D ≥ ^2D always (Jost 2006)",
            explanation: `Hill numbers are monotonically non-increasing in order q: ^0D ≥ ^1D ≥ ^2D. Reported ^1D = ${n1Val.raw} exceeds richness ^0D = ${sVal.raw}.`,
            assumption: "Applies to Hill numbers (^0D, ^1D, ^2D) of the same assemblage.",
          });
        }
      }

      if (n1Val && n2Val && n1Val.val >= 1 && n2Val.val > n1Val.val + n1Val.halfUlp + n2Val.halfUlp + 0.05) {
        const key = `hill-1-2:${tbl.startLine}:${rowLabel}:${n1Val.raw}:${n2Val.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `eco-alpha-${findings.length + 1}`,
            detector: "eco_alpha_diversity",
            label: `Hill number monotonicity violated: ^2D > ^1D (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: snippetOf(r.rawLine),
            reported: `^1D = ${n1Val.raw}, ^2D = ${n2Val.raw}`,
            computed: "^0D ≥ ^1D ≥ ^2D always (Jost 2006)",
            explanation: `Hill numbers must satisfy ^1D ≥ ^2D (Shannon exponential ≥ inverse Simpson). Reported ^2D = ${n2Val.raw} exceeds ^1D = ${n1Val.raw}.`,
            assumption: "Applies to Hill numbers (^1D, ^2D) computed on the same assemblage.",
          });
        }
      }

      if (sVal && n2Val && sVal.val >= 1 && n2Val.val > sVal.val + sVal.halfUlp + n2Val.halfUlp + 0.05) {
        const key = `hill-0-2:${tbl.startLine}:${rowLabel}:${sVal.raw}:${n2Val.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `eco-alpha-${findings.length + 1}`,
            detector: "eco_alpha_diversity",
            label: `Inverse Simpson (^2D) exceeds species richness S (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: snippetOf(r.rawLine),
            reported: `S = ${sVal.raw}, ^2D (1/D) = ${n2Val.raw}`,
            computed: `1/Σp_i² ≤ S = ${sVal.raw} always`,
            explanation: `Effective number of species of order 2 (^2D = 1/Σp_i²) can never exceed species richness S. Reported ^2D = ${n2Val.raw} > S = ${sVal.raw}.`,
            assumption: "Applies when richness S and inverse Simpson ^2D come from the same assemblage.",
          });
        }
      }
    }
  }

  return findings;
}

const BETA_DOMAIN_CUE =
  /\b(?:baselga|betapart|β\s*[_.-]?\s*sor|β\s*[_.-]?\s*sim|β\s*[_.-]?\s*sne|β\s*[_.-]?\s*nes|β\s*[_.-]?\s*jac|β\s*[_.-]?\s*jtu|β\s*[_.-]?\s*jne|β\s*[_.-]?\s*bray|β\s*[_.-]?\s*bal|β\s*[_.-]?\s*gra|s[øo]rensen|jaccard|bray[- ]?curtis|nestedness[- ]?resultant|turnover\s+and\s+nestedness|beta[- ]?diversity)\b/i;

function normalizeBetaHdr(raw: string): string {
  return cleanHdr(raw)
    .replace(/^(?:β|beta)\s+(?=(?:β|beta)\b)/i, "")
    .replace(/\s*[-–]\s*sd$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function scanEcoBetaPartition(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || !BETA_DOMAIN_CUE.test(text)) return findings;
  const seen = new Set<string>();
  const tables = extractTabTables(text);

  interface BetaTriple {
    family: string;
    totalIdx: number;
    turnIdx: number;
    nestIdx: number;
    totalLabel: string;
    turnLabel: string;
    nestLabel: string;
  }

  for (const tbl of tables) {
    if (!BETA_DOMAIN_CUE.test(tbl.caption)) continue;
    if (
      /\b(?:median|iqr|interquartile|quantile|permanova|mantel|db[- ]?rda|capscale|adonis|anova|regression|correlation|coef|pseudo[- ]?r|r\s*2\s*=|r²|glm|glmm|gdm|model)\b/i.test(
        tbl.caption,
      )
    ) {
      continue;
    }

    const hLen = tbl.headers.length;
    const ch = tbl.headers.map(normalizeBetaHdr);
    const triples: BetaTriple[] = [];

    const findCol = (re: RegExp): number =>
      ch.findIndex(
        (h) =>
          re.test(h) &&
          !/\b(?:p[- ]?value|f[- ]?value|z[- ]?value|se\b|sd\b|r2|r²|ratio|prop|share|contrib|coef|mantel|pseudo)\b/i.test(
            h,
          ),
      );

    const sorIdx = findCol(
      /^(?:β\s*[_.-]?\s*s[øo]r|beta\s*[_.-]?\s*s[øo]r|b_?s[øo]r|s[øo]rensen(?:\s+total)?)(?:\s*\([^)]*\))?$/i,
    );
    const simIdx = findCol(
      /^(?:β\s*[_.-]?\s*sim|beta\s*[_.-]?\s*sim|b_?sim|simpson\s+turnover|turnover\s*\(β\s*[_.-]?\s*sim\))(?:\s*\([^)]*\))?$/i,
    );
    const sneIdx = findCol(
      /^(?:β\s*[_.-]?\s*(?:sne|nes)|beta\s*[_.-]?\s*(?:sne|nes)|b_?(?:sne|nes)|nestedness(?:-resultant)?\s*\(β\s*[_.-]?\s*(?:sne|nes)\))(?:\s*\([^)]*\))?$/i,
    );
    if (sorIdx !== -1 && simIdx !== -1 && sneIdx !== -1) {
      triples.push({
        family: "Sørensen (β_sor = β_sim + β_sne)",
        totalIdx: sorIdx,
        turnIdx: simIdx,
        nestIdx: sneIdx,
        totalLabel: "β_sor",
        turnLabel: "β_sim",
        nestLabel: "β_sne",
      });
    }

    const jacIdx = findCol(
      /^(?:β\s*[_.-]?\s*jac|beta\s*[_.-]?\s*jac|b_?jac|jaccard(?:\s+total)?)(?:\s*\([^)]*\))?$/i,
    );
    const jtuIdx = findCol(
      /^(?:β\s*[_.-]?\s*jtu|beta\s*[_.-]?\s*jtu|b_?jtu|turnover\s*\(β\s*[_.-]?\s*jtu\))(?:\s*\([^)]*\))?$/i,
    );
    const jneIdx = findCol(
      /^(?:β\s*[_.-]?\s*jne|beta\s*[_.-]?\s*jne|b_?jne|nestedness(?:-resultant)?\s*\(β\s*[_.-]?\s*jne\))(?:\s*\([^)]*\))?$/i,
    );
    if (jacIdx !== -1 && jtuIdx !== -1 && jneIdx !== -1) {
      triples.push({
        family: "Jaccard (β_jac = β_jtu + β_jne)",
        totalIdx: jacIdx,
        turnIdx: jtuIdx,
        nestIdx: jneIdx,
        totalLabel: "β_jac",
        turnLabel: "β_jtu",
        nestLabel: "β_jne",
      });
    }

    const brayIdx = findCol(
      /^(?:β\s*[_.-]?\s*bray|beta\s*[_.-]?\s*bray|b_?bray|bray[- ]?curtis(?:\s+total)?)(?:\s*\([^)]*\))?$/i,
    );
    const balIdx = findCol(
      /^(?:β\s*[_.-]?\s*(?:bray\.)?bal|beta\s*[_.-]?\s*bal|b_?bal|balanced\s+variation)(?:\s*\([^)]*\))?$/i,
    );
    const graIdx = findCol(
      /^(?:β\s*[_.-]?\s*(?:bray\.)?gra|beta\s*[_.-]?\s*gra|b_?gra|abundance\s+gradient)(?:\s*\([^)]*\))?$/i,
    );
    if (brayIdx !== -1 && balIdx !== -1 && graIdx !== -1) {
      triples.push({
        family: "Bray–Curtis (β_bray = β_bal + β_gra)",
        totalIdx: brayIdx,
        turnIdx: balIdx,
        nestIdx: graIdx,
        totalLabel: "β_bray",
        turnLabel: "β_bal",
        nestLabel: "β_gra",
      });
    }

    if (triples.length === 0) {
      const totIdx = findCol(
        /^(?:total\s+beta(?:\s+diversity)?|β\s*[_.-]?\s*tot(?:al)?|overall\s+β|beta\s+total)(?:\s*\([^)]*\))?$/i,
      );
      const turnIdx = findCol(
        /^(?:turnover|replacement|species\s+turnover|spatial\s+turnover)(?:\s*\([^)]*\))?$/i,
      );
      const nestIdx = findCol(
        /^(?:nestedness(?:-resultant)?|richness\s+difference)(?:\s*\([^)]*\))?$/i,
      );
      if (totIdx !== -1 && turnIdx !== -1 && nestIdx !== -1) {
        triples.push({
          family: "Baselga beta partition (β_total = β_turn + β_nest)",
          totalIdx: totIdx,
          turnIdx,
          nestIdx,
          totalLabel: "β_total",
          turnLabel: "β_turn",
          nestLabel: "β_nest",
        });
      }
    }

    for (const tr of triples) {
      const parsedRows: Array<{
        label: string;
        rawLine: string;
        tot: NumVal;
        turn: NumVal;
        nest: NumVal;
      }> = [];
      for (const r of tbl.rows) {
        if (r.cells.length !== hLen) continue;
        const lbl = r.cells[0] ?? `Row ${r.lineIdx + 1}`;
        if (isStatSummaryRow(lbl)) continue;
        if (/^(?:pseudo[- ]?r|r\s*2|r²|aic|bic|bio\s*\d+|minrsa|intercept|slope|deviance)/i.test(lbl.trim())) {
          continue;
        }
        const tot = parseNum(extractAlignedRowCells(r.cells, hLen, tr.totalIdx));
        const turn = parseNum(extractAlignedRowCells(r.cells, hLen, tr.turnIdx));
        const nest = parseNum(extractAlignedRowCells(r.cells, hLen, tr.nestIdx));
        if (!tot || !turn || !nest) continue;
        if (tot.isPercent !== turn.isPercent || tot.isPercent !== nest.isPercent) continue;
        parsedRows.push({ label: lbl, rawLine: r.rawLine, tot, turn, nest });
      }
      if (parsedRows.length === 0) continue;
      if (parsedRows.some((x) => x.tot.val < -0.005 || x.turn.val < -0.005 || x.nest.val < -0.005)) {
        continue;
      }
      if (
        tbl.rows.some((r) =>
          /^(?:pseudo[- ]?r|r\s*2|r²|aic|bic|deviance)/i.test((r.cells[0] ?? "").trim()),
        )
      ) {
        continue;
      }

      const pctMode = parsedRows.every((x) => x.tot.isPercent);
      const maxVal = pctMode ? 100 : 1;

      const looksLikeContributionRatio =
        !pctMode &&
        parsedRows.every(
          (x) =>
            x.tot.val <= 1.05 &&
            x.turn.val >= 0 &&
            x.nest.val >= 0 &&
            Math.abs(x.turn.val + x.nest.val - 1.0) <= 0.03 &&
            Math.abs(x.tot.val - 1.0) > 0.05,
        );
      if (looksLikeContributionRatio) continue;

      const looksLikePercentContribution =
        !pctMode &&
        parsedRows.every(
          (x) =>
            x.tot.val <= 1.05 &&
            x.turn.val + x.nest.val >= 95 &&
            x.turn.val + x.nest.val <= 105,
        );
      if (looksLikePercentContribution) continue;

      for (const row of parsedRows) {
        if (row.tot.val > maxVal + row.tot.halfUlp + (pctMode ? 1.5 : 0.015) || row.tot.val < -0.005) {
          const key = `beta-bound:${tbl.startLine}:${tr.totalLabel}:${row.label}:${row.tot.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-beta-${findings.length + 1}`,
              detector: "eco_beta_partition",
              label: `Beta-diversity index ${tr.totalLabel} outside [0, ${maxVal}${pctMode ? "%" : ""}] (${row.label})`,
              severity: "HIGH",
              excerpt: snippetOf(row.rawLine),
              reported: `${tr.totalLabel} = ${row.tot.raw}${pctMode ? "%" : ""}`,
              computed: `${tr.totalLabel} ∈ [0, ${maxVal}${pctMode ? "%" : ""}] always`,
              explanation: `Baselga dissimilarity ${tr.totalLabel} is bounded strictly within [0, ${maxVal}${pctMode ? "%" : ""}]. Reported ${tr.totalLabel} = ${row.tot.raw} violates this bound.`,
              assumption:
                "Applies to Sørensen, Jaccard, and Bray–Curtis beta-diversity dissimilarity indices.",
            });
          }
          continue;
        }
        const sumMid = row.turn.val + row.nest.val;
        const maxTol =
          row.tot.halfUlp + row.turn.halfUlp + row.nest.halfUlp + (pctMode ? 1.5 : 0.015);
        const diff = Math.abs(row.tot.val - sumMid);
        if (diff > maxTol) {
          const key = `beta-sum:${tbl.startLine}:${tr.family}:${row.label}:${row.tot.raw}:${row.turn.raw}:${row.nest.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-beta-${findings.length + 1}`,
              detector: "eco_beta_partition",
              label: `Beta-diversity additive partition fails: ${tr.totalLabel} ≠ ${tr.turnLabel} + ${tr.nestLabel} (${row.label})`,
              severity: diff >= (pctMode ? 5 : 0.05) ? "CRITICAL" : "HIGH",
              excerpt: snippetOf(row.rawLine),
              reported: `${tr.totalLabel} = ${row.tot.raw}, ${tr.turnLabel} = ${row.turn.raw}, ${tr.nestLabel} = ${row.nest.raw}`,
              computed: `${tr.turnLabel} + ${tr.nestLabel} = ${sumMid.toFixed(pctMode ? 2 : 4)} (Δ = ${diff.toFixed(pctMode ? 2 : 4)})`,
              explanation: `Under ${tr.family} (Baselga 2010/2012/2013), total dissimilarity equals the exact sum of its turnover/balanced and nestedness/gradient components (including for arithmetic means). Here ${row.turn.raw} + ${row.nest.raw} = ${sumMid.toFixed(pctMode ? 2 : 4)}, contradicting reported ${tr.totalLabel} = ${row.tot.raw}.`,
              assumption:
                "Applies to exact additive Baselga/Podani dissimilarity partitions on the same pair/multisite set (not medians or Mantel R² values).",
            });
          }
        }
      }
    }
  }

  const norm = normalizeText(text);
  const proseSpecs: Array<{
    family: string;
    totalLbl: string;
    turnLbl: string;
    nestLbl: string;
    re: RegExp;
  }> = [
    {
      family: "Sørensen",
      totalLbl: "β_sor",
      turnLbl: "β_sim",
      nestLbl: "β_sne",
      re: /(?:β\s*[_.-]?\s*s[øo]r|beta\s*[_.-]?\s*s[øo]r)\s*=\s*(\d+(?:\.\d+)?)\s*[,;]\s*(?:β\s*[_.-]?\s*sim|beta\s*[_.-]?\s*sim)\s*=\s*(\d+(?:\.\d+)?)\s*[,;]\s*(?:and\s+)?(?:β\s*[_.-]?\s*(?:sne|nes)|beta\s*[_.-]?\s*(?:sne|nes))\s*=\s*(\d+(?:\.\d+)?)/gi,
    },
    {
      family: "Jaccard",
      totalLbl: "β_jac",
      turnLbl: "β_jtu",
      nestLbl: "β_jne",
      re: /(?:β\s*[_.-]?\s*jac|beta\s*[_.-]?\s*jac)\s*=\s*(\d+(?:\.\d+)?)\s*[,;]\s*(?:β\s*[_.-]?\s*jtu|beta\s*[_.-]?\s*jtu)\s*=\s*(\d+(?:\.\d+)?)\s*[,;]\s*(?:and\s+)?(?:β\s*[_.-]?\s*jne|beta\s*[_.-]?\s*jne)\s*=\s*(\d+(?:\.\d+)?)/gi,
    },
    {
      family: "Bray–Curtis",
      totalLbl: "β_bray",
      turnLbl: "β_bal",
      nestLbl: "β_gra",
      re: /(?:β\s*[_.-]?\s*bray|beta\s*[_.-]?\s*bray)\s*=\s*(\d+(?:\.\d+)?)\s*[,;]\s*(?:β\s*[_.-]?\s*(?:bray\.)?bal|beta\s*[_.-]?\s*bal)\s*=\s*(\d+(?:\.\d+)?)\s*[,;]\s*(?:and\s+)?(?:β\s*[_.-]?\s*(?:bray\.)?gra|beta\s*[_.-]?\s*gra)\s*=\s*(\d+(?:\.\d+)?)/gi,
    },
  ];
  for (const spec of proseSpecs) {
    for (const m of norm.matchAll(spec.re)) {
      const a = parseNum(m[1] ?? "");
      const b = parseNum(m[2] ?? "");
      const c = parseNum(m[3] ?? "");
      if (!a || !b || !c) continue;
      if (a.val > 1.01 || b.val > 1.01 || c.val > 1.01) continue;
      const sum = b.val + c.val;
      const tol = a.halfUlp + b.halfUlp + c.halfUlp + 0.015;
      if (Math.abs(a.val - sum) > tol) {
        const idx = m.index ?? 0;
        const ctx = norm.slice(
          Math.max(0, idx - 140),
          Math.min(norm.length, idx + m[0].length + 140),
        );
        if (/\b(?:median|r2|r²|mantel|correlation|ratio|percent|%)\b/i.test(ctx)) continue;
        const key = `beta-prose:${spec.family}:${a.raw}:${b.raw}:${c.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `eco-beta-${findings.length + 1}`,
            detector: "eco_beta_partition",
            label: `Inline Baselga ${spec.family} partition fails (${spec.totalLbl} ≠ ${spec.turnLbl} + ${spec.nestLbl})`,
            severity: Math.abs(a.val - sum) >= 0.05 ? "CRITICAL" : "HIGH",
            excerpt: ctx.replace(/\s+/g, " ").trim().slice(0, 190),
            reported: `${spec.totalLbl} = ${a.raw}, ${spec.turnLbl} = ${b.raw}, ${spec.nestLbl} = ${c.raw}`,
            computed: `${spec.turnLbl} + ${spec.nestLbl} = ${sum.toFixed(4)} (Δ = ${Math.abs(a.val - sum).toFixed(4)})`,
            explanation: `Baselga's ${spec.family} decomposition requires ${spec.totalLbl} = ${spec.turnLbl} + ${spec.nestLbl} identically. Here ${b.raw} + ${c.raw} = ${sum.toFixed(4)}, contradicting ${spec.totalLbl} = ${a.raw}.`,
            assumption: `Applies when ${spec.totalLbl}, ${spec.turnLbl}, and ${spec.nestLbl} come from the same pairwise or multisite decomposition.`,
          });
        }
      }
    }
  }

  return findings;
}

const POPGEN_DOMAIN_CUE =
  /\b(?:heterozygosity|f\s*[_]?is\b|f\s*[_]?st\b|f\s*[_]?it\b|inbreeding\s+coefficient|microsatellite|ssr\s+locus|ssr\s+loci|polymorphic\s+information\s+content|\bpic\b|wright'?s?\s+f|weir|cockerham|nei'?s?\s+(?:gene\s+diversity|gst|g_?st)|genalex|fstat|arlequin|genepop|hierfstat|hardy[- ]?weinberg)\b/i;

export function scanEcoPopgenFstats(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || !POPGEN_DOMAIN_CUE.test(text)) return findings;
  const seen = new Set<string>();
  const tables = extractTabTables(text);

  for (const tbl of tables) {
    if (!POPGEN_DOMAIN_CUE.test(tbl.caption)) continue;
    const hLen = tbl.headers.length;
    const ch = tbl.headers.map(cleanHdr);

    let hoCol = -1;
    let heCol = -1;
    let uheCol = -1;
    let fisCol = -1;
    let fstCol = -1;
    let fitCol = -1;
    let picCol = -1;
    let hsCol = -1;
    let htCol = -1;
    let dstCol = -1;
    let gstCol = -1;
    let naCol = -1;
    let neCol = -1;
    let nCol = -1;

    for (let c = 0; c < hLen; c++) {
      const h = ch[c] ?? "";
      if (!h) continue;
      if (/\b(?:p[- ]?value|q[- ]?value|se\b|sd\b|ci\b|std|error|rank|boot|perm)\b/i.test(h)) {
        continue;
      }
      if (nCol === -1 && /^(?:n|n_?ind|sample\s+size|individuals?)$/i.test(h)) {
        nCol = c;
      } else if (naCol === -1 && /^(?:n\s*[_]?a|a\s*[_]?n|na|alleles?|no\.?\s*of\s*alleles?)$/i.test(h)) {
        naCol = c;
      } else if (neCol === -1 && /^(?:n\s*[_]?e|a\s*[_]?e|ne|effective\s+alleles?)$/i.test(h)) {
        neCol = c;
      } else if (
        hoCol === -1 &&
        /^(?:h\s*[_]?[o0]|obs\.?\s*het\.?|observed\s+heterozygosity(?:\s*\(h\s*[_]?o\))?)$/i.test(h)
      ) {
        hoCol = c;
      } else if (
        uheCol === -1 &&
        /^(?:uh\s*[_]?e|unbiased\s+(?:expected\s+)?heterozygosity(?:\s*\(uh\s*[_]?e\))?)$/i.test(h)
      ) {
        uheCol = c;
      } else if (
        heCol === -1 &&
        /^(?:h\s*[_]?e|exp\.?\s*het\.?|expected\s+heterozygosity(?:\s*\(h\s*[_]?e\))?|gene\s+diversity(?:\s*\(h\s*[_]?e\))?)$/i.test(
          h,
        )
      ) {
        heCol = c;
      } else if (
        fisCol === -1 &&
        /^(?:f\s*[_]?is|inbreeding\s+coefficient(?:\s*\(f\s*[_]?is\))?)$/i.test(h)
      ) {
        fisCol = c;
      } else if (
        fstCol === -1 &&
        /^(?:f\s*[_]?st|fixation\s+index\s*\(f\s*[_]?st\))$/i.test(h)
      ) {
        fstCol = c;
      } else if (fitCol === -1 && /^(?:f\s*[_]?it)$/i.test(h)) {
        fitCol = c;
      } else if (
        picCol === -1 &&
        /^(?:pic|polymorphic\s+information\s+content(?:\s*\(pic\))?)$/i.test(h)
      ) {
        picCol = c;
      } else if (hsCol === -1 && /^(?:h\s*[_]?s)$/i.test(h)) {
        hsCol = c;
      } else if (htCol === -1 && /^(?:h\s*[_]?t)$/i.test(h)) {
        htCol = c;
      } else if (dstCol === -1 && /^(?:d\s*[_]?st)$/i.test(h)) {
        dstCol = c;
      } else if (gstCol === -1 && /^(?:g\s*[_]?st)$/i.test(h)) {
        gstCol = c;
      }
    }

    const effHeCol = heCol !== -1 ? heCol : uheCol;
    const isHaploidOrPolyploid =
      /\b(?:polyploid|tetraploid|hexaploid|octoploid|autopolyploid|allopolyploid|dominant\s+marker|aflp|issr|rapd|haploid|dominant\s+pic)\b/i.test(
        tbl.context,
      );

    const colIsNonUnitScale = (col: number): boolean => {
      if (col === -1) return false;
      let gt1 = 0;
      let tot = 0;
      for (const r of tbl.rows) {
        if (r.cells.length !== hLen) continue;
        if (isSummaryRowLabel(r.cells[0] ?? "")) continue;
        const v = parseNum(extractAlignedRowCells(r.cells, hLen, col));
        if (!v) continue;
        tot++;
        if (v.isPercent || v.val > 1.05) gt1++;
      }
      return tot >= 2 && gt1 >= Math.ceil(tot * 0.4);
    };

    const hoNonUnit = colIsNonUnitScale(hoCol);
    const heNonUnit = colIsNonUnitScale(effHeCol);
    const picNonUnit = colIsNonUnitScale(picCol);
    const fisNonUnit = colIsNonUnitScale(fisCol);
    const fstNonUnit = colIsNonUnitScale(fstCol);
    const fitNonUnit = colIsNonUnitScale(fitCol);

    let fractionalNaCount = 0;
    let integerNaCount = 0;
    if (naCol !== -1) {
      for (const r of tbl.rows) {
        if (r.cells.length !== hLen) continue;
        if (isSummaryRowLabel(r.cells[0] ?? "")) continue;
        const v = parseNum(extractAlignedRowCells(r.cells, hLen, naCol));
        if (!v) continue;
        if (Number.isInteger(v.val)) integerNaCount++;
        else fractionalNaCount++;
      }
    }
    const isMultiPopAveragedTable =
      fractionalNaCount >= 2 ||
      /\b(?:mean\s+across\s+populations|average\s+across\s+populations|across\s+\d+\s+populations|per\s+locus\s+across)\b/i.test(
        tbl.context,
      );
    const isPerPopulationRowTable =
      /\b(?:population|locality|site|breed|region|river|accession|province|species)\b/i.test(
        ch[0] ?? "",
      );

    for (const r of tbl.rows) {
      if (r.cells.length !== hLen) continue;
      const rowLabel = r.cells[0] ?? `Row ${r.lineIdx + 1}`;
      if (isStatSummaryRow(rowLabel)) continue;
      if (/(?:\(%\)|retention|ratio|snps?\b|count|number\s+of)/i.test(rowLabel)) continue;
      const isMeanRow = isSummaryRowLabel(rowLabel);

      const nVal = nCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, nCol)) : null;
      const neVal = neCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, neCol)) : null;
      const hoVal = hoCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, hoCol)) : null;
      const heVal =
        effHeCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, effHeCol)) : null;
      const uheVal = uheCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, uheCol)) : null;
      const fisVal = fisCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, fisCol)) : null;
      const fstVal = fstCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, fstCol)) : null;
      const fitVal = fitCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, fitCol)) : null;
      const picVal = picCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, picCol)) : null;
      const hsVal = hsCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, hsCol)) : null;
      const htVal = htCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, htCol)) : null;
      const dstVal = dstCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, dstCol)) : null;
      const gstVal = gstCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, gstCol)) : null;

      if (!isMeanRow) {
        for (const [label, v, nonUnit] of [
          ["H_o", hoVal, hoNonUnit] as const,
          ["H_e", heVal, heNonUnit] as const,
          ["PIC", picVal, picNonUnit] as const,
        ]) {
          if (!v || nonUnit || v.isPercent) continue;
          if (v.val > 1.0 + v.halfUlp + 0.02 || v.val < -v.halfUlp - 0.01) {
            const key = `popgen-01:${tbl.startLine}:${label}:${rowLabel}:${v.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `eco-popgen-${findings.length + 1}`,
                detector: "eco_popgen_fstats",
                label: `${label} outside [0, 1] (${rowLabel})`,
                severity: "HIGH",
                excerpt: snippetOf(r.rawLine),
                reported: `${label} = ${v.raw}`,
                computed: `${label} ∈ [0, 1] always`,
                explanation: `Population genetic diversity measure ${label} is a probability bounded strictly in [0, 1]. Reported ${label} = ${v.raw} violates this bound.`,
                assumption: "Applies to heterozygosity and Botstein PIC on the [0, 1] probability scale.",
              });
            }
          }
        }

        for (const [label, v, nonUnit] of [
          ["F_IS", fisVal, fisNonUnit] as const,
          ["F_IT", fitVal, fitNonUnit] as const,
          ["F_ST", fstVal, fstNonUnit] as const,
        ]) {
          if (!v || nonUnit || v.isPercent) continue;
          if (Math.abs(v.val) > 1.0 + v.halfUlp + 0.02) {
            const key = `fstat-bound:${tbl.startLine}:${label}:${rowLabel}:${v.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `eco-popgen-${findings.length + 1}`,
                detector: "eco_popgen_fstats",
                label: `Wright's ${label} outside [−1, 1] (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: snippetOf(r.rawLine),
                reported: `${label} = ${v.raw}`,
                computed: `${label} ∈ [−1, 1] always`,
                explanation: `Wright's fixation index ${label} is bounded strictly within [−1, 1]. Reported ${label} = ${v.raw} is mathematically impossible.`,
                assumption: "Applies to Wright / Weir–Cockerham F-statistics.",
              });
            }
          }
        }
      }

      if (
        hoVal &&
        heVal &&
        !hoNonUnit &&
        !heNonUnit &&
        !hoVal.isPercent &&
        !heVal.isPercent &&
        !isHaploidOrPolyploid &&
        !isMeanRow &&
        hoVal.val > 0 &&
        hoVal.val <= 1.0 &&
        heVal.val > 0 &&
        heVal.val <= 1.0
      ) {
        const heBase =
          fstVal && fstVal.val > 0 && fstVal.val < 0.85
            ? Math.min(1, heVal.val / (1 - fstVal.val))
            : Math.max(heVal.val, uheVal ? uheVal.val : 0);
        const maxHo = Math.min(1.0, 2 * (heBase + heVal.halfUlp));
        if (hoVal.val - hoVal.halfUlp > maxHo + 0.05) {
          const key = `ho-gt-2he:${tbl.startLine}:${rowLabel}:${hoVal.raw}:${heVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-popgen-${findings.length + 1}`,
              detector: "eco_popgen_fstats",
              label: `Observed heterozygosity H_o exceeds theoretical maximum 2·H_e (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: snippetOf(r.rawLine),
              reported: `H_o = ${hoVal.raw}, H_e = ${heVal.raw}`,
              computed: `H_o ≤ min(1, 2·H_e) = ${maxHo.toFixed(3)} always (so F_IS ≥ −1)`,
              explanation: `In any diploid sample, H_o ≤ 2·H_e identically (equality holds only for a biallelic locus with p = q = 0.5 and 100% heterozygotes, where H_e = 0.5 and H_o = 1.0). Reported H_o = ${hoVal.raw} with H_e = ${heVal.raw} implies F_IS = ${(1 - hoVal.val / heVal.val).toFixed(2)} < −1, which is mathematically impossible.`,
              assumption: "Applies to diploid codominant loci where H_o and H_e are computed on the same individuals.",
            });
          }
        }
      }

      if (
        fisVal &&
        fstVal &&
        fitVal &&
        !fisVal.isPercent &&
        !fstVal.isPercent &&
        !fitVal.isPercent &&
        Math.abs(fisVal.val) <= 1.01 &&
        Math.abs(fstVal.val) <= 1.01 &&
        Math.abs(fitVal.val) <= 1.01
      ) {
        const compFit = computeFitFromFisFst(fisVal.val, fstVal.val);
        const fisLo = fisVal.val - fisVal.halfUlp;
        const fisHi = fisVal.val + fisVal.halfUlp;
        const fstLo = fstVal.val - fstVal.halfUlp;
        const fstHi = fstVal.val + fstVal.halfUlp;
        const corners = [
          computeFitFromFisFst(fisLo, fstLo),
          computeFitFromFisFst(fisLo, fstHi),
          computeFitFromFisFst(fisHi, fstLo),
          computeFitFromFisFst(fisHi, fstHi),
        ];
        const fitLo = Math.min(...corners);
        const fitHi = Math.max(...corners);
        const repLo = fitVal.val - fitVal.halfUlp;
        const repHi = fitVal.val + fitVal.halfUlp;
        const gap = repHi < fitLo ? fitLo - repHi : fitHi < repLo ? repLo - fitHi : 0;
        const margin = isMeanRow ? 0.12 : 0.08;
        if (gap > margin) {
          const key = `wright-hier:${tbl.startLine}:${rowLabel}:${fisVal.raw}:${fstVal.raw}:${fitVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-popgen-${findings.length + 1}`,
              detector: "eco_popgen_fstats",
              label: `Wright's F-statistic identity violated: 1 − F_IT ≠ (1 − F_IS)(1 − F_ST) (${rowLabel})`,
              severity: gap >= 0.1 ? "CRITICAL" : "HIGH",
              excerpt: snippetOf(r.rawLine),
              reported: `F_IS = ${fisVal.raw}, F_ST = ${fstVal.raw}, F_IT = ${fitVal.raw}`,
              computed: `1 − (1 − F_IS)(1 − F_ST) = ${compFit.toFixed(4)} (gap = ${gap.toFixed(4)})`,
              explanation: `Both Wright's classical definition and Weir & Cockerham (1984) variance-component estimators satisfy 1 − F_IT = (1 − F_IS)(1 − F_ST) identically. From F_IS = ${fisVal.raw} and F_ST = ${fstVal.raw}, implied F_IT = ${compFit.toFixed(4)}, contradicting reported F_IT = ${fitVal.raw}.`,
              assumption:
                "Applies to Wright / Weir–Cockerham F-statistic tables (uses an expanded tolerance for multi-locus/missing-data weighting).",
            });
          }
        }
      }

      if (
        picVal &&
        heVal &&
        !picNonUnit &&
        !heNonUnit &&
        !picVal.isPercent &&
        !heVal.isPercent &&
        !isHaploidOrPolyploid &&
        picVal.val <= 1.01 &&
        heVal.val <= 1.01 &&
        heVal.val > 0 &&
        picVal.val >= 0
      ) {
        const heFromNe = neVal && neVal.val > 1 ? 1 - 1 / neVal.val : 0;
        const heMatchesNe =
          neVal !== null && neVal.val > 1 && Math.abs(heVal.val - heFromNe) <= 0.03;
        let picUpper = Math.max(
          heVal.val + heVal.halfUlp,
          uheVal ? uheVal.val + uheVal.halfUlp : 0,
          heFromNe,
        );
        let canCheckPic = false;
        if (htVal && htVal.val > 0 && htVal.val <= 1.01) {
          picUpper = Math.max(picUpper, htVal.val + htVal.halfUlp);
          canCheckPic = true;
        } else if (fstVal && fstVal.val >= 0 && fstVal.val < 0.9) {
          const impliedHt = Math.min(1, heVal.val / (1 - fstVal.val));
          picUpper = Math.max(picUpper, impliedHt + 0.025);
          canCheckPic = true;
        } else if (isPerPopulationRowTable) {
          canCheckPic = true;
        } else if (
          !isMultiPopAveragedTable &&
          integerNaCount >= 2 &&
          fractionalNaCount === 0 &&
          heMatchesNe
        ) {
          canCheckPic = true;
        }
        if (canCheckPic && picVal.val - picVal.halfUlp > picUpper + 0.025) {
          const key = `pic-gt-he:${tbl.startLine}:${rowLabel}:${picVal.raw}:${heVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-popgen-${findings.length + 1}`,
              detector: "eco_popgen_fstats",
              label: `Botstein PIC strictly exceeds expected heterozygosity H_e (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: snippetOf(r.rawLine),
              reported: `H_e = ${heVal.raw}, PIC = ${picVal.raw}`,
              computed: `PIC = H_e − Σ_{i<j} 2 p_i² p_j² ≤ ${picUpper.toFixed(3)} always`,
              explanation: `Botstein's Polymorphic Information Content satisfies PIC = 1 − Σp_i² − Σ_{i≠j} p_i²p_j² = H_e − Σ_{i<j} 2p_i²p_j² ≤ H_e strictly for every locus and therefore for any single-population or pooled mean. Reported PIC = ${picVal.raw} exceeds upper bound ${picUpper.toFixed(3)}.`,
              assumption:
                "Applies to single-sample or per-population diploid codominant loci (excludes multi-population tables where H_e is within-population H_S and PIC is global pooled).",
            });
          }
        }
      }

      if (
        hoVal &&
        heVal &&
        fisVal &&
        !hoNonUnit &&
        !heNonUnit &&
        !hoVal.isPercent &&
        !heVal.isPercent &&
        !fisVal.isPercent &&
        !isHaploidOrPolyploid &&
        hoVal.val >= 0 &&
        hoVal.val <= 1 &&
        heVal.val >= 0.08 &&
        heVal.val <= 1 &&
        Math.abs(fisVal.val) <= 1 &&
        !isMeanRow
      ) {
        const fisFromHe = computeFisFromHoHe(hoVal.val, heVal.val);
        const effN = nVal && nVal.val >= 3 ? nVal.val : null;
        const uheEst = uheVal
          ? uheVal.val
          : effN
            ? Math.min(1, (heVal.val * (2 * effN)) / (2 * effN - 1))
            : Math.min(1, heVal.val * 1.08);
        const clearExcessSignFlip = hoVal.val > uheEst + 0.08 && fisVal.val > 0.15;
        const clearDeficitSignFlip = hoVal.val < heVal.val - 0.12 && fisVal.val < -0.15;

        if (clearExcessSignFlip || clearDeficitSignFlip) {
          const key = `fis-sign:${tbl.startLine}:${rowLabel}:${hoVal.raw}:${heVal.raw}:${fisVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-popgen-${findings.length + 1}`,
              detector: "eco_popgen_fstats",
              label: `Inbreeding coefficient F_IS sign contradicts H_o vs H_e (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: snippetOf(r.rawLine),
              reported: `H_o = ${hoVal.raw}, H_e = ${heVal.raw}, F_IS = ${fisVal.raw}`,
              computed: `1 − H_o/H_e = ${fisFromHe.toFixed(3)}`,
              explanation: `Inbreeding coefficient F_IS = (H_e − H_o) / H_e is negative when observed heterozygosity substantially exceeds expected heterozygosity (H_o > H_e) and positive when H_o < H_e. Here H_o = ${hoVal.raw} and H_e = ${heVal.raw} imply F_IS ≈ ${fisFromHe.toFixed(3)}, reversing the sign of reported F_IS = ${fisVal.raw}.`,
              assumption:
                "Applies to diploid population or locus rows reporting H_o, H_e, and F_IS on the same sample (guards against small-sample uH_e and minor multi-locus weighting).",
            });
          }
        }
      }

      if (hsVal && htVal && hsVal.val >= 0 && htVal.val > 0 && hsVal.val <= 1.01 && htVal.val <= 1.01) {
        if (hsVal.val - hsVal.halfUlp > htVal.val + htVal.halfUlp + 0.05) {
          const key = `nei-hs-gt-ht:${tbl.startLine}:${rowLabel}:${hsVal.raw}:${htVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-popgen-${findings.length + 1}`,
              detector: "eco_popgen_fstats",
              label: `Nei's within-subpopulation diversity H_S exceeds total diversity H_T (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: snippetOf(r.rawLine),
              reported: `H_S = ${hsVal.raw}, H_T = ${htVal.raw}`,
              computed: "H_T = H_S + D_ST ≥ H_S always (Nei 1973)",
              explanation: `In Nei's (1973) gene diversity partition H_T = H_S + D_ST, total gene diversity H_T cannot fall well below within-population diversity H_S. Reported H_S = ${hsVal.raw} > H_T = ${htVal.raw}.`,
              assumption: "Applies to Nei's H_S and H_T gene diversity statistics (allows minor unbiased negative D_ST up to 0.05).",
            });
          }
        }
        if (dstVal && dstVal.val >= -0.05 && dstVal.val <= 1.01) {
          const sum = hsVal.val + dstVal.val;
          const tol = hsVal.halfUlp + dstVal.halfUlp + htVal.halfUlp + 0.025;
          if (Math.abs(htVal.val - sum) > tol) {
            const key = `nei-ht-sum:${tbl.startLine}:${rowLabel}:${hsVal.raw}:${dstVal.raw}:${htVal.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `eco-popgen-${findings.length + 1}`,
                detector: "eco_popgen_fstats",
                label: `Nei's gene diversity partition fails: H_T ≠ H_S + D_ST (${rowLabel})`,
                severity: "HIGH",
                excerpt: snippetOf(r.rawLine),
                reported: `H_S = ${hsVal.raw}, D_ST = ${dstVal.raw}, H_T = ${htVal.raw}`,
                computed: `H_S + D_ST = ${sum.toFixed(4)}`,
                explanation: `Nei (1973) defines H_T = H_S + D_ST identically. Here ${hsVal.raw} + ${dstVal.raw} = ${sum.toFixed(4)}, contradicting H_T = ${htVal.raw}.`,
                assumption: "Applies to Nei (1973) H_T, H_S, D_ST tables.",
              });
            }
          }
        }
        if (gstVal && !isMeanRow && htVal.val >= 0.05 && gstVal.val >= -0.05 && gstVal.val <= 1.01) {
          const compGst = computeNeiGst(hsVal.val, htVal.val);
          const tol = 0.05 + gstVal.halfUlp + (hsVal.halfUlp + htVal.halfUlp) / htVal.val;
          if (Math.abs(gstVal.val - compGst) > tol) {
            const key = `nei-gst:${tbl.startLine}:${rowLabel}:${hsVal.raw}:${htVal.raw}:${gstVal.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `eco-popgen-${findings.length + 1}`,
                detector: "eco_popgen_fstats",
                label: `Nei's G_ST contradicts (H_T − H_S) / H_T (${rowLabel})`,
                severity: "HIGH",
                excerpt: snippetOf(r.rawLine),
                reported: `H_S = ${hsVal.raw}, H_T = ${htVal.raw}, G_ST = ${gstVal.raw}`,
                computed: `(H_T − H_S) / H_T = ${compGst.toFixed(4)}`,
                explanation: `Nei's differentiation coefficient G_ST = (H_T − H_S) / H_T yields ${compGst.toFixed(4)}, contradicting reported G_ST = ${gstVal.raw}.`,
                assumption: "Applies to standard Nei (1973) G_ST.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

const HWE_DOMAIN_CUE =
  /\b(?:hardy[- ]?weinberg|\bhwe\b|genotype\s+(?:frequencies?|counts?|distributions?)|allele\s+frequenc|minor\s+allele|\bmaf\b|homozygote|heterozygote|snp|polymorphism|rs\d{3,})\b/i;

export function scanEcoHweGenotypes(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || !HWE_DOMAIN_CUE.test(text)) return findings;
  const seen = new Set<string>();
  const tables = extractTabTables(text);

  for (const tbl of tables) {
    if (!HWE_DOMAIN_CUE.test(tbl.context)) continue;
    const hLen = tbl.headers.length;
    const ch = tbl.headers.map(cleanHdr);

    let g1Col = -1;
    let g2Col = -1;
    let g3Col = -1;
    let nCol = -1;
    let pCol = -1;
    let qCol = -1;
    let mafCol = -1;
    let hoCol = -1;
    let heCol = -1;
    let hweChiCol = -1;
    let hwePCol = -1;

    for (let c = 0; c < hLen; c++) {
      const h = ch[c] ?? "";
      const rawH = (tbl.headers[c] ?? "").trim();
      if (!h) continue;
      if (
        g2Col === -1 &&
        (/^[A-Z][a-z]$/.test(rawH) ||
          /^(?:ab|ac|ag|at|ca|cg|ct|ga|gc|gt|ta|tc|tg|mn|12|1\/2|0\/1|ref\/alt|het(?:erozygote|erozygous)?)$/i.test(
            h,
          ))
      ) {
        g2Col = c;
      } else if (
        g1Col === -1 &&
        (/^[A-Z]{2}$/.test(rawH) ||
          /^(?:aa|cc|gg|tt|mm|11|1\/1|0\/0|ref\/ref|wild[- ]?type|major\s+homozygote|wt|hh)$/i.test(
            h,
          ))
      ) {
        g1Col = c;
      } else if (
        g3Col === -1 &&
        c !== g1Col &&
        (/^[a-z]{2}$/.test(rawH) ||
          /^(?:aa|bb|cc|gg|tt|nn|22|2\/2|1\/1|alt\/alt|mutant|minor\s+homozygote|var(?:iant)?\s+homozygote)$/i.test(
            h,
          ))
      ) {
        g3Col = c;
      } else if (nCol === -1 && /^(?:n|total|total\s+n|sample\s+size)$/i.test(h)) {
        nCol = c;
      } else if (mafCol === -1 && /^(?:maf|minor\s+allele\s+freq(?:uency)?)$/i.test(h)) {
        mafCol = c;
      } else if (pCol === -1 && /^(?:major\s+allele\s+freq(?:uency)?|ref\s+freq(?:uency)?|allele\s+1\s+freq|p\s*\(major\)|p\s*\(ref\))$/i.test(h)) {
        pCol = c;
      } else if (qCol === -1 && /^(?:minor\s+allele\s+freq(?:uency)?|alt\s+freq(?:uency)?|allele\s+2\s+freq|q\s*\(minor\)|q\s*\(alt\))$/i.test(h)) {
        qCol = c;
      } else if (hoCol === -1 && /^(?:h\s*[_]?o|obs\.?\s*het\.?|observed\s+heterozygosity)$/i.test(h)) {
        hoCol = c;
      } else if (heCol === -1 && /^(?:h\s*[_]?e|exp\.?\s*het\.?|expected\s+heterozygosity)$/i.test(h)) {
        heCol = c;
      } else if (hweChiCol === -1 && /^(?:hwe\s*)?(?:χ2|χ²|chi2|chi-square)(?:\s*\(?hwe\)?)?$/i.test(h)) {
        hweChiCol = c;
      } else if (hwePCol === -1 && /^(?:hwe\s*p|p[- ]?(?:value\s*)?(?:for\s*)?hwe|p_?hwe|hwe\s*\(?p\)?)$/i.test(h)) {
        hwePCol = c;
      }
    }

    const hasThreeGenotypes = g1Col !== -1 && g2Col !== -1 && g3Col !== -1;
    const isBiallelicCtx =
      hasThreeGenotypes ||
      (/\b(?:biallelic|bi-allelic|snp|single\s+nucleotide|rs\d{3,})\b/i.test(tbl.context) &&
        !/\b(?:microsatellite|ssr\b|multiallelic)\b/i.test(tbl.context));

    if (pCol === -1 && qCol === -1 && isBiallelicCtx) {
      const pBare = ch.findIndex((h) => h === "p");
      const qBare = ch.findIndex((h) => h === "q");
      if (pBare !== -1 && qBare !== -1 && Math.abs(pBare - qBare) === 1) {
        pCol = pBare;
        qCol = qBare;
      }
    }

    for (const r of tbl.rows) {
      if (r.cells.length !== hLen) continue;
      const rowLabel = r.cells[0] ?? `Row ${r.lineIdx + 1}`;
      if (isStatSummaryRow(rowLabel)) continue;

      if (hasThreeGenotypes) {
        const c1Raw = extractAlignedRowCells(r.cells, hLen, g1Col);
        const c2Raw = extractAlignedRowCells(r.cells, hLen, g2Col);
        const c3Raw = extractAlignedRowCells(r.cells, hLen, g3Col);
        const n1 = parseIntCount(stripParenPct(c1Raw));
        const n2 = parseIntCount(stripParenPct(c2Raw));
        const n3 = parseIntCount(stripParenPct(c3Raw));
        if (n1 !== null && n2 !== null && n3 !== null && n1 + n2 + n3 >= 10) {
          const hwe = computeBiallelicHwe(n1, n2, n3);

          if (nCol !== -1) {
            const nRep = parseIntCount(extractAlignedRowCells(r.cells, hLen, nCol));
            if (nRep !== null && nRep >= 10 && Math.abs(nRep - hwe.n) >= 2) {
              const key = `hwe-n:${tbl.startLine}:${rowLabel}:${n1}:${n2}:${n3}:${nRep}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `eco-hwe-${findings.length + 1}`,
                  detector: "eco_hwe_genotypes",
                  label: `Genotype counts do not sum to reported N (${rowLabel})`,
                  severity: "HIGH",
                  excerpt: snippetOf(r.rawLine),
                  reported: `Genotypes = (${n1}, ${n2}, ${n3}), N = ${nRep}`,
                  computed: `n_AA + n_Aa + n_aa = ${hwe.n}`,
                  explanation: `The three biallelic genotype counts (${n1} + ${n2} + ${n3}) sum to ${hwe.n}, contradicting reported N = ${nRep}.`,
                  assumption:
                    "Applies when all genotypes are counted without unreported missing-call exclusions in the N column.",
                });
              }
            }
          }

          if (mafCol !== -1) {
            const mafRep = parseNum(extractAlignedRowCells(r.cells, hLen, mafCol));
            if (mafRep && mafRep.val >= 0 && mafRep.val <= 1.0 && !mafRep.isPercent) {
              const compMaf = Math.min(hwe.p, hwe.q);
              const tol = mafRep.halfUlp + 0.025;
              if (Math.abs(mafRep.val - compMaf) > tol) {
                const key = `hwe-maf:${tbl.startLine}:${rowLabel}:${mafRep.raw}:${compMaf.toFixed(3)}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `eco-hwe-${findings.length + 1}`,
                    detector: "eco_hwe_genotypes",
                    label: `Minor allele frequency contradicts genotype counts (${rowLabel})`,
                    severity: "CRITICAL",
                    excerpt: snippetOf(r.rawLine),
                    reported: `Genotypes = (${n1}, ${n2}, ${n3}), MAF = ${mafRep.raw}`,
                    computed: `MAF = min(p, q) = ${compMaf.toFixed(4)}`,
                    explanation: `From genotype counts (${n1}, ${n2}, ${n3}) (N = ${hwe.n}), allele frequencies are p = ${hwe.p.toFixed(4)} and q = ${hwe.q.toFixed(4)}, giving MAF = ${compMaf.toFixed(4)}, which contradicts reported MAF = ${mafRep.raw}.`,
                    assumption: "Applies when MAF is computed from the exact genotype counts in the same row.",
                  });
                }
              }
            }
          }

          if (hoCol !== -1) {
            const hoRep = parseNum(extractAlignedRowCells(r.cells, hLen, hoCol));
            if (hoRep && hoRep.val >= 0 && hoRep.val <= 1 && !hoRep.isPercent) {
              if (Math.abs(hoRep.val - hwe.ho) > hoRep.halfUlp + 0.025) {
                const key = `hwe-ho:${tbl.startLine}:${rowLabel}:${hoRep.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `eco-hwe-${findings.length + 1}`,
                    detector: "eco_hwe_genotypes",
                    label: `Observed heterozygosity H_o contradicts genotype counts (${rowLabel})`,
                    severity: "CRITICAL",
                    excerpt: snippetOf(r.rawLine),
                    reported: `Genotypes = (${n1}, ${n2}, ${n3}), H_o = ${hoRep.raw}`,
                    computed: `H_o = n_Aa / N = ${n2} / ${hwe.n} = ${hwe.ho.toFixed(4)}`,
                    explanation: `Observed heterozygosity from counts (${n1}, ${n2}, ${n3}) is ${n2}/${hwe.n} = ${hwe.ho.toFixed(4)}, contradicting reported H_o = ${hoRep.raw}.`,
                    assumption: "Applies when H_o is computed on the same row's genotype counts.",
                  });
                }
              }
            }
          }

          if (heCol !== -1) {
            const heRep = parseNum(extractAlignedRowCells(r.cells, hLen, heCol));
            if (heRep && heRep.val >= 0 && heRep.val <= 1 && !heRep.isPercent) {
              const uhe = (hwe.he * (2 * hwe.n)) / (2 * hwe.n - 1);
              const lo = Math.min(hwe.he, uhe);
              const hi = Math.max(hwe.he, uhe);
              const gap = heRep.val < lo ? lo - heRep.val : heRep.val > hi ? heRep.val - hi : 0;
              if (gap > heRep.halfUlp + 0.025) {
                const key = `hwe-he:${tbl.startLine}:${rowLabel}:${heRep.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `eco-hwe-${findings.length + 1}`,
                    detector: "eco_hwe_genotypes",
                    label: `Expected heterozygosity H_e contradicts 2pq from genotype counts (${rowLabel})`,
                    severity: "CRITICAL",
                    excerpt: snippetOf(r.rawLine),
                    reported: `Genotypes = (${n1}, ${n2}, ${n3}), H_e = ${heRep.raw}`,
                    computed: `2pq = ${hwe.he.toFixed(4)} (unbiased uH_e = ${uhe.toFixed(4)})`,
                    explanation: `From genotype counts (${n1}, ${n2}, ${n3}), allele frequencies p = ${hwe.p.toFixed(4)} and q = ${hwe.q.toFixed(4)} yield H_e = 2pq = ${hwe.he.toFixed(4)}, contradicting reported H_e = ${heRep.raw}.`,
                    assumption: "Applies to biallelic diploid loci.",
                  });
                }
              }
            }
          }

          if (hweChiCol !== -1 && Math.min(hwe.expAA, hwe.expAa, hwe.expaa) >= 5) {
            const chiRep = parseNum(extractAlignedRowCells(r.cells, hLen, hweChiCol));
            if (chiRep && chiRep.val >= 0) {
              const minDiff = Math.min(
                Math.abs(chiRep.val - hwe.chi2),
                Math.abs(chiRep.val - hwe.yatesChi2),
              );
              const tol = Math.max(0.25, chiRep.halfUlp + 0.08 * Math.max(hwe.chi2, 1));
              if (minDiff > tol) {
                const key = `hwe-chi2:${tbl.startLine}:${rowLabel}:${chiRep.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `eco-hwe-${findings.length + 1}`,
                    detector: "eco_hwe_genotypes",
                    label: `HWE χ² statistic contradicts genotype counts (${rowLabel})`,
                    severity: "CRITICAL",
                    excerpt: snippetOf(r.rawLine),
                    reported: `Genotypes = (${n1}, ${n2}, ${n3}), HWE χ² = ${chiRep.raw}`,
                    computed: `Pearson χ² = ${hwe.chi2.toFixed(3)} (Yates χ² = ${hwe.yatesChi2.toFixed(3)}, p = ${hwe.pValue.toFixed(4)})`,
                    explanation: `For genotype counts (${n1}, ${n2}, ${n3}) (expected ${hwe.expAA.toFixed(1)}, ${hwe.expAa.toFixed(1)}, ${hwe.expaa.toFixed(1)}), exact HWE χ² = ${hwe.chi2.toFixed(3)} (Yates ${hwe.yatesChi2.toFixed(3)}), contradicting reported χ² = ${chiRep.raw}.`,
                    assumption: "Applies to 1-df Pearson or Yates HWE χ² tests with all expected cell counts ≥ 5.",
                  });
                }
              }
            }
          }

          if (hwePCol !== -1 && Math.min(hwe.expAA, hwe.expAa, hwe.expaa) >= 5) {
            const pRep = parseNum(extractAlignedRowCells(r.cells, hLen, hwePCol));
            if (pRep && pRep.val >= 0 && pRep.val <= 1 && !pRep.isPercent) {
              const pYates = chi2PValue(hwe.yatesChi2, 1);
              const pLo = Math.min(hwe.pValue, pYates);
              const pHi = Math.max(hwe.pValue, pYates);
              const decisionFlip =
                (pRep.val < 0.01 && pLo > 0.1) || (pRep.val > 0.2 && pHi < 0.005);
              if (decisionFlip) {
                const key = `hwe-p:${tbl.startLine}:${rowLabel}:${pRep.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `eco-hwe-${findings.length + 1}`,
                    detector: "eco_hwe_genotypes",
                    label: `HWE p-value reverses equilibrium decision from genotype counts (${rowLabel})`,
                    severity: "CRITICAL",
                    excerpt: snippetOf(r.rawLine),
                    reported: `Genotypes = (${n1}, ${n2}, ${n3}), HWE p = ${pRep.raw}`,
                    computed: `HWE χ² = ${hwe.chi2.toFixed(3)}, p = ${hwe.pValue.toFixed(4)} (Yates p = ${pYates.toFixed(4)})`,
                    explanation: `Genotype counts (${n1}, ${n2}, ${n3}) give HWE p = ${hwe.pValue.toFixed(4)} (Yates p = ${pYates.toFixed(4)}), crossing α = 0.05 in the opposite direction of reported p = ${pRep.raw}.`,
                    assumption: "Applies to biallelic HWE tests with all expected genotype counts ≥ 5.",
                  });
                }
              }
            }
          }
        }
      }

      if (pCol !== -1 && qCol !== -1 && pCol !== qCol && isBiallelicCtx) {
        const pv = parseNum(extractAlignedRowCells(r.cells, hLen, pCol));
        const qv = parseNum(extractAlignedRowCells(r.cells, hLen, qCol));
        if (pv && qv && pv.val >= 0 && qv.val >= 0 && pv.isPercent === qv.isPercent) {
          const target = pv.isPercent || (pv.val > 1 && qv.val > 1 && pv.val + qv.val > 10) ? 100 : 1;
          const tol = pv.halfUlp + qv.halfUlp + (target === 100 ? 1.5 : 0.025);
          const sum = pv.val + qv.val;
          if (Math.abs(sum - target) > tol && (target === 1 ? sum <= 2.1 : sum <= 210)) {
            const key = `allele-pq:${tbl.startLine}:${rowLabel}:${pv.raw}:${qv.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `eco-hwe-${findings.length + 1}`,
                detector: "eco_hwe_genotypes",
                label: `Biallelic allele frequencies do not sum to ${target === 100 ? "100%" : "1.0"} (${rowLabel})`,
                severity: "HIGH",
                excerpt: snippetOf(r.rawLine),
                reported: `p = ${pv.raw}, q = ${qv.raw}`,
                computed: `p + q = ${sum.toFixed(4)} (expected ${target})`,
                explanation: `For a biallelic locus, complementary allele frequencies must satisfy p + q = ${target}. Reported values sum to ${sum.toFixed(4)}.`,
                assumption: "Applies to biallelic loci where p and q are complementary allele frequencies.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

const AMOVA_DOMAIN_CUE =
  /\b(?:amova|analysis\s+of\s+molecular\s+variance|variance\s+components?|percentage\s+of\s+variation|fixation\s+index|φ_?st|ϕ_?st|phist|phi_?st)\b/i;

export function scanEcoAmovaClosure(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || !AMOVA_DOMAIN_CUE.test(text)) return findings;
  const seen = new Set<string>();
  const tables = extractTabTables(text);

  for (const tbl of tables) {
    if (!/\b(?:amova|analysis\s+of\s+molecular\s+variance)\b/i.test(tbl.context)) continue;
    const hLen = tbl.headers.length;
    const ch = tbl.headers.map(cleanHdr);

    let dfCol = -1;
    let ssCol = -1;
    let varCol = -1;
    let pctCol = -1;
    let phiCol = -1;

    for (let c = 0; c < hLen; c++) {
      const h = ch[c] ?? "";
      if (!h) continue;
      if (dfCol === -1 && /^(?:d\.?f\.?|df|degrees?\s+of\s+freedom)$/i.test(h)) {
        dfCol = c;
      } else if (ssCol === -1 && /^(?:ss|s\.?s\.?|sum\s+of\s+squares?)$/i.test(h)) {
        ssCol = c;
      } else if (varCol === -1 && /^(?:variance\s+components?|var\.?\s*comp\.?|est\.?\s*var\.?|vc|σ2|σ²)$/i.test(h)) {
        varCol = c;
      } else if (
        pctCol === -1 &&
        /^(?:percentage\s+of\s+variation(?:\s*\(%\))?|percent(?:age)?\s+var(?:iation|iance)?(?:\s*\(%\))?|%\s*(?:of\s*)?var(?:iation|iance)?|variation\s*\(%\)|variance\s*\(%\)|%)$/i.test(
          h,
        )
      ) {
        pctCol = c;
      } else if (
        phiCol === -1 &&
        /^(?:fixation\s+indic?es?|φ[- ]?stat(?:istics?)?|ϕ[- ]?stat|f[- ]?stat(?:istics?)?|φ_?st|phi_?st)$/i.test(
          h,
        )
      ) {
        phiCol = c;
      }
    }

    if (pctCol === -1 && varCol === -1) continue;

    interface AmovaRow {
      label: string;
      rawLine: string;
      isTotal: boolean;
      isAmong: boolean;
      isWithin: boolean;
      df: NumVal | null;
      ss: NumVal | null;
      vc: NumVal | null;
      pct: NumVal | null;
      phi: NumVal | null;
      inlineFixationFst: NumVal | null;
    }

    const groups: AmovaRow[][] = [];
    let current: AmovaRow[] = [];

    for (const r of tbl.rows) {
      const lbl = (r.cells[0] ?? "").trim();
      if (!lbl) continue;

      if (/^fixation\s+index/i.test(lbl)) {
        const joined = r.cells.join(" ");
        const fstM = joined.match(/\b(?:F|Φ|ϕ|Phi)\s*[_]?ST\s*=\s*([+-]?\d+(?:\.\d+)?)/i);
        const fstV = fstM?.[1] ? parseNum(fstM[1]) : null;
        if (fstV && groups.length > 0) {
          const lastGrp = groups[groups.length - 1];
          const lastRow = lastGrp?.[lastGrp.length - 1];
          if (lastRow && lastRow.inlineFixationFst === null) {
            lastRow.inlineFixationFst = fstV;
          }
        }
        continue;
      }

      if (/^(?:source\s+of\s+variation|p[- ]?value|significance)/i.test(lbl)) {
        if (current.length >= 2) groups.push(current);
        current = [];
        continue;
      }

      const isTotal = /^total\b/i.test(lbl);
      const isAmong = /^(?:among|between)\b/i.test(lbl);
      const isWithin = /^(?:within|residual|error)\b/i.test(lbl);
      const isStratum = isTotal || isAmong || isWithin;
      if (!isStratum) {
        if (current.length >= 2) groups.push(current);
        current = [];
        continue;
      }

      if (r.cells.length !== hLen) {
        if (current.length >= 2) groups.push(current);
        current = [];
        continue;
      }

      const prevRow = current[current.length - 1];
      if (isAmong && prevRow && prevRow.isWithin && !prevRow.isTotal) {
        if (current.length >= 2) groups.push(current);
        current = [];
      }

      const phiRaw = phiCol !== -1 ? extractAlignedRowCells(r.cells, hLen, phiCol) : "";
      const phiMatch =
        /^[<>≤≥]/.test(phiRaw.trim()) || /\bp\s*[=<>]/i.test(phiRaw)
          ? null
          : phiRaw.match(/(?:(?:F|Φ|ϕ|Phi)\s*[_]?ST\s*=\s*)?([+-]?[−–-]?\d+(?:\.\d+)?)/i);
      const vcRaw = varCol !== -1 ? extractAlignedRowCells(r.cells, hLen, varCol) : "";
      const vcNorm =
        /^[+-]?\d{1,3},\d{3}$/.test(vcRaw.trim()) &&
        tbl.rows.some((other) => /\d\.\d/.test(extractAlignedRowCells(other.cells, hLen, varCol)))
          ? vcRaw.trim().replace(",", ".")
          : vcRaw;
      const rowObj: AmovaRow = {
        label: lbl,
        rawLine: r.rawLine,
        isTotal,
        isAmong,
        isWithin,
        df: dfCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, dfCol)) : null,
        ss: ssCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, ssCol)) : null,
        vc: varCol !== -1 ? parseNum(vcNorm) : null,
        pct: pctCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, pctCol)) : null,
        phi: phiMatch?.[1] ? parseNum(phiMatch[1]) : null,
        inlineFixationFst: null,
      };
      current.push(rowObj);
      if (isTotal) {
        if (current.length >= 2) groups.push(current);
        current = [];
      }
    }
    if (current.length >= 2) groups.push(current);

    for (let gi = 0; gi < groups.length; gi++) {
      const grp = groups[gi];
      if (!grp) continue;
      const strata = grp.filter((x) => !x.isTotal);
      const totalRow = grp.find((x) => x.isTotal) ?? null;
      if (strata.length < 2 || strata.length > 4) continue;
      if (!strata.some((x) => x.isAmong) || !strata.some((x) => x.isWithin)) continue;

      const pctStrata = strata.filter((x) => x.pct !== null);
      const vcStrata = strata.filter((x) => x.vc !== null);
      const hasNegVc = vcStrata.some((x) => (x.vc?.val ?? 0) < 0);
      const hasNegPct = pctStrata.some((x) => (x.pct?.val ?? 0) < 0);
      const hasClampedZero =
        hasNegVc && pctStrata.some((x) => Math.abs(x.pct?.val ?? 1) < 1e-9);

      if (pctStrata.length === strata.length && !hasClampedZero) {
        const pctSum = pctStrata.reduce((acc, x) => acc + (x.pct?.val ?? 0), 0);
        const halfSum = pctStrata.reduce((acc, x) => acc + (x.pct?.halfUlp ?? 0.05), 0);
        const maxAbsPct = Math.max(...pctStrata.map((x) => Math.abs(x.pct?.val ?? 0)));
        const isPropScale = maxAbsPct <= 1.5 && pctSum <= 2.2;
        const target = isPropScale ? 1.0 : 100.0;
        const tol = isPropScale ? halfSum + 0.03 : halfSum + 2.0;
        const completeBlock = totalRow !== null || pctSum > target + tol;
        if (completeBlock && Math.abs(pctSum - target) > tol) {
          const key = `amova-pct:${tbl.startLine}:${gi}:${pctSum.toFixed(2)}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-amova-${findings.length + 1}`,
              detector: "eco_amova_closure",
              label: `AMOVA percentage of variation sums to ${pctSum.toFixed(2)}${isPropScale ? "" : "%"} instead of ${target}${isPropScale ? "" : "%"}`,
              severity: Math.abs(pctSum - target) >= (isPropScale ? 0.05 : 5) ? "CRITICAL" : "HIGH",
              excerpt: snippetOf(strata.map((s) => `${s.label}: ${s.pct?.raw ?? ""}`).join(" | ")),
              reported: strata.map((s) => `${s.label} = ${s.pct?.raw ?? ""}`).join(", "),
              computed: `Sum = ${pctSum.toFixed(2)} (expected ${target})`,
              explanation: `AMOVA variance percentages across all hierarchical strata must sum to ${target}${isPropScale ? "" : "%"}. Here the ${strata.length} strata sum to ${pctSum.toFixed(2)}${isPropScale ? "" : "%"}.`,
              assumption:
                "Applies to complete AMOVA hierarchy blocks without omitted strata or clamped negative variance components.",
            });
          }
        }
      }

      if (vcStrata.length === strata.length && pctStrata.length === strata.length && !hasNegVc) {
        const vcSum = vcStrata.reduce((acc, x) => acc + (x.vc?.val ?? 0), 0);
        const pctSum = pctStrata.reduce((acc, x) => acc + (x.pct?.val ?? 0), 0);
        const maxAbsPct = Math.max(...pctStrata.map((x) => Math.abs(x.pct?.val ?? 0)));
        const isPropScale = maxAbsPct <= 1.5 && pctSum <= 2.2;
        if (vcSum > 0) {
          if (totalRow?.vc) {
            const vcTotTol =
              totalRow.vc.halfUlp +
              vcStrata.reduce((a, x) => a + (x.vc?.halfUlp ?? 0), 0) +
              0.03 * vcSum;
            if (Math.abs(totalRow.vc.val - vcSum) > vcTotTol) {
              const key = `amova-vcsum:${tbl.startLine}:${gi}:${totalRow.vc.raw}:${vcSum.toFixed(3)}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `eco-amova-${findings.length + 1}`,
                  detector: "eco_amova_closure",
                  label: "AMOVA variance components do not sum to Total variance",
                  severity: "CRITICAL",
                  excerpt: snippetOf(totalRow.rawLine),
                  reported: `Strata VC sum = ${vcSum.toFixed(4)}, Total VC = ${totalRow.vc.raw}`,
                  computed: `Σ V_i = ${vcSum.toFixed(4)}`,
                  explanation: `In AMOVA, total variance equals the exact sum of the variance components across strata (${vcSum.toFixed(4)}), contradicting reported Total = ${totalRow.vc.raw}.`,
                  assumption: "Applies to complete AMOVA variance component tables.",
                });
              }
            }
          }
          if (!hasNegPct) {
            for (const st of strata) {
              if (!st.vc || !st.pct) continue;
              const compPct = (st.vc.val / vcSum) * (isPropScale ? 1 : 100);
              const tol = isPropScale ? st.pct.halfUlp + 0.035 : st.pct.halfUlp + 2.5;
              if (Math.abs(st.pct.val - compPct) > tol) {
                const key = `amova-vc-pct:${tbl.startLine}:${gi}:${st.label}:${st.vc.raw}:${st.pct.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `eco-amova-${findings.length + 1}`,
                    detector: "eco_amova_closure",
                    label: `AMOVA percentage of variation contradicts variance component (${st.label})`,
                    severity: "CRITICAL",
                    excerpt: snippetOf(st.rawLine),
                    reported: `VC = ${st.vc.raw}, % var = ${st.pct.raw} (ΣVC = ${vcSum.toFixed(3)})`,
                    computed: `VC / ΣVC = ${compPct.toFixed(2)}${isPropScale ? "" : "%"}`,
                    explanation: `Dividing variance component ${st.vc.raw} by total variance ${vcSum.toFixed(4)} yields ${compPct.toFixed(2)}${isPropScale ? "" : "%"}, contradicting reported ${st.pct.raw}${isPropScale ? "" : "%"}.`,
                    assumption:
                      "Applies when variance components and percentage of variation belong to the same AMOVA partition.",
                  });
                }
              }
            }
          } else {
            for (const st of strata) {
              if (!st.vc || !st.pct) continue;
              if (st.vc.val > 0.02 * vcSum && st.pct.val < -1.0) {
                const key = `amova-sign:${tbl.startLine}:${gi}:${st.label}:${st.vc.raw}:${st.pct.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `eco-amova-${findings.length + 1}`,
                    detector: "eco_amova_closure",
                    label: `AMOVA variance component sign contradicts negative percentage of variation (${st.label})`,
                    severity: "CRITICAL",
                    excerpt: snippetOf(st.rawLine),
                    reported: `VC = ${st.vc.raw} (> 0), % var = ${st.pct.raw}% (< 0)`,
                    computed: "Positive variance component cannot yield negative % variation",
                    explanation: `In AMOVA with positive total variance, a positive variance component (${st.vc.raw}) must yield a positive percentage of variation, contradicting reported ${st.pct.raw}%.`,
                    assumption: "Applies to AMOVA tables with positive total variance.",
                  });
                }
              }
            }
          }
        }
      }

      if (strata.length === 2 && !hasNegVc) {
        const among = strata.find((x) => x.isAmong);
        const reportedPhi =
          totalRow?.inlineFixationFst ??
          strata.find((x) => x.phi !== null)?.phi ??
          totalRow?.phi ??
          null;
        if (among?.pct && reportedPhi && !reportedPhi.isPercent && reportedPhi.val <= 1.01) {
          const pctSum = pctStrata.reduce((acc, x) => acc + (x.pct?.val ?? 0), 0);
          const isPropScale = pctSum <= 2.2;
          const expectedPhi = isPropScale ? among.pct.val : among.pct.val / 100;
          if (expectedPhi >= 0 && expectedPhi <= 1 && Math.abs(reportedPhi.val - expectedPhi) > 0.05) {
            const key = `amova-phist:${tbl.startLine}:${gi}:${among.pct.raw}:${reportedPhi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `eco-amova-${findings.length + 1}`,
                detector: "eco_amova_closure",
                label: "Two-level AMOVA Φ_ST/F_ST contradicts among-population variance percentage",
                severity: "HIGH",
                excerpt: snippetOf(among.rawLine),
                reported: `Among-population variation = ${among.pct.raw}%, F_ST/Φ_ST = ${reportedPhi.raw}`,
                computed: `Φ_ST = V_among / V_total = ${expectedPhi.toFixed(4)}`,
                explanation: `In a 2-level AMOVA (among populations vs within populations), Φ_ST/F_ST equals V_among / V_total = (% among-population variation) / 100 = ${expectedPhi.toFixed(4)}, contradicting reported ${reportedPhi.raw}.`,
                assumption: "Applies to 2-level AMOVA tables where fixation index is V_among / V_total.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

const QUANTGEN_DOMAIN_CUE =
  /\b(?:heritability|narrow[- ]?sense|broad[- ]?sense|genetic\s+variance|additive\s+variance|phenotypic\s+variance|breeder'?s?\s+equation|selection\s+differential|response\s+to\s+selection|\bh\s*2\b|\bh²\b|\bh2\b)\b/i;

export function scanEcoQuantgenHeritability(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || !QUANTGEN_DOMAIN_CUE.test(text)) return findings;
  const seen = new Set<string>();
  const tables = extractTabTables(text);

  for (const tbl of tables) {
    if (!QUANTGEN_DOMAIN_CUE.test(tbl.context)) continue;
    const isTwinFalconerCtx =
      /\b(?:rmz|rdz|monozygotic|dizygotic|twin|falconer)\b/i.test(tbl.context);
    const isHaymanDiallelCtx =
      /\b(?:hayman|diallel|wr\s*[–-]\s*vr|h\s*\^?\s*2\s*\/\s*4\s*h|kd\s*\/\s*kr|f\s*1\s*\/\s*f\s*2)\b/i.test(
        tbl.context,
      );
    const isSnpVsFieldCtx =
      /\b(?:snp[- ]?based|snp[- ]?heritability|genomic\s+heritability|marker[- ]?based|gblup|gwas|gcta|ldsc|haseman[- ]?elston|unconstrained\s+reml|liability\s+scale)\b/i.test(
        `${tbl.context} ${text.slice(0, 6000)}`,
      );
    if (isHaymanDiallelCtx) continue;

    const hLen = tbl.headers.length;
    const ch = tbl.headers.map(cleanHdr);

    let narrowCol = -1;
    let broadCol = -1;
    let vgCol = -1;
    let vaCol = -1;
    let veCol = -1;
    let vpCol = -1;

    for (let c = 0; c < hLen; c++) {
      const h = ch[c] ?? "";
      const rawH = (tbl.headers[c] ?? "").trim();
      if (!h) continue;
      if (/\b(?:p[- ]?value|se\b|sd\b|ci\b|std|error|rank|t[- ]?value|z[- ]?value|f[- ]?value)\b/i.test(h)) {
        continue;
      }
      if (
        narrowCol === -1 &&
        /^(?:h2|h²|h\s*\^?\s*2|h2_?n|h²_?n|h2ns|narrow[- ]?sense\s+heritability(?:\s*\([^)]*\))?)$/i.test(
          h,
        ) &&
        !rawH.startsWith("H") &&
        !/broad/i.test(h)
      ) {
        narrowCol = c;
      } else if (
        broadCol === -1 &&
        (/^(?:H2|H²|H\s*\^?\s*2|H2_?b|H²_?b|H2bs|h2_?b|h²_?b|h2bs)$/.test(rawH) ||
          /^broad[- ]?sense\s+heritability(?:\s*\([^)]*\))?$/i.test(h))
      ) {
        broadCol = c;
      } else if (vgCol === -1 && /^(?:v_?g|σ2_?g|σ²_?g|genotypic\s+variance|genetic\s+variance)$/i.test(h)) {
        vgCol = c;
      } else if (vaCol === -1 && /^(?:v_?a|σ2_?a|σ²_?a|additive\s+(?:genetic\s+)?variance)$/i.test(h)) {
        vaCol = c;
      } else if (veCol === -1 && /^(?:v_?e|σ2_?e|σ²_?e|environmental\s+variance|residual\s+variance)$/i.test(h)) {
        veCol = c;
      } else if (vpCol === -1 && /^(?:v_?p|σ2_?p|σ²_?p|phenotypic\s+variance)$/i.test(h)) {
        vpCol = c;
      }
    }

    const isPercentCol = (col: number): boolean => {
      if (col === -1) return false;
      const hdr = tbl.headers[col] ?? "";
      if (/%|percent/i.test(hdr)) return true;
      let gt1 = 0;
      let tot = 0;
      for (const r of tbl.rows) {
        if (r.cells.length !== hLen) continue;
        if (isStatSummaryRow(r.cells[0] ?? "")) continue;
        const v = parseNum(extractAlignedRowCells(r.cells, hLen, col));
        if (!v) continue;
        tot++;
        if (v.isPercent || (v.val > 1.05 && v.val <= 100)) gt1++;
      }
      return tot >= 2 && gt1 >= Math.ceil(tot * 0.5);
    };

    const narrowPct = isPercentCol(narrowCol);
    const broadPct = isPercentCol(broadCol);
    const isEntryMeanCtx =
      /\b(?:entry[- ]?mean|family[- ]?mean|line[- ]?mean|plot[- ]?mean|multi[- ]?environment|g\s*[×x]\s*e|genotype\s*by\s*environment|replications?\b)\b/i.test(
        tbl.context,
      );

    for (const r of tbl.rows) {
      if (r.cells.length !== hLen) continue;
      const rowLabel = r.cells[0] ?? `Row ${r.lineIdx + 1}`;
      if (isStatSummaryRow(rowLabel)) continue;

      const hnVal =
        narrowCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, narrowCol)) : null;
      const hbVal =
        broadCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, broadCol)) : null;
      const vgVal = vgCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, vgCol)) : null;
      const vaVal = vaCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, vaCol)) : null;
      const veVal = veCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, veCol)) : null;
      const vpVal = vpCol !== -1 ? parseNum(extractAlignedRowCells(r.cells, hLen, vpCol)) : null;

      if (hnVal && hbVal && !isTwinFalconerCtx && !isSnpVsFieldCtx) {
        const hnScaled = narrowPct || hnVal.isPercent ? hnVal.val / 100 : hnVal.val;
        const hbScaled = broadPct || hbVal.isPercent ? hbVal.val / 100 : hbVal.val;
        const tol =
          (narrowPct || hnVal.isPercent ? hnVal.halfUlp / 100 : hnVal.halfUlp) +
          (broadPct || hbVal.isPercent ? hbVal.halfUlp / 100 : hbVal.halfUlp) +
          0.025;
        if (hnScaled >= 0 && hbScaled >= 0 && hnScaled <= 1.05 && hbScaled <= 1.05 && hnScaled > hbScaled + tol) {
          const key = `herit-h2-gt-H2:${tbl.startLine}:${rowLabel}:${hnVal.raw}:${hbVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-quantgen-${findings.length + 1}`,
              detector: "eco_quantgen_heritability",
              label: `Narrow-sense heritability h² exceeds broad-sense heritability H² (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: snippetOf(r.rawLine),
              reported: `h² = ${hnVal.raw}, H² = ${hbVal.raw}`,
              computed: "0 ≤ h² = V_A/V_P ≤ H² = (V_A + V_D + V_I)/V_P ≤ 1 always",
              explanation: `Because additive genetic variance V_A is a subset of total genetic variance V_G = V_A + V_D + V_I, narrow-sense heritability h² cannot exceed broad-sense heritability H² on the same trait. Reported h² = ${hnVal.raw} > H² = ${hbVal.raw}.`,
              assumption:
                "Applies when h² and H² are estimated on the same trait and variance model (excludes Falconer twin vs SEM or SNP-based vs plot-level comparisons).",
            });
          }
        }
      }

      if (!isSnpVsFieldCtx && !isTwinFalconerCtx) {
        for (const [label, v, isPct] of [
          ["h²", hnVal, narrowPct] as const,
          ["H²", hbVal, broadPct] as const,
        ]) {
          if (!v) continue;
          const pctMode = isPct || v.isPercent;
          const limit = pctMode ? 100 : 1;
          const eps = pctMode ? v.halfUlp + 1.5 : v.halfUlp + 0.04;
          if (v.val > limit + eps) {
            const key = `herit-gt1:${tbl.startLine}:${label}:${rowLabel}:${v.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `eco-quantgen-${findings.length + 1}`,
                detector: "eco_quantgen_heritability",
                label: `Heritability ${label} exceeds theoretical maximum ${pctMode ? "100%" : "1.0"} (${rowLabel})`,
                severity: "HIGH",
                excerpt: snippetOf(r.rawLine),
                reported: `${label} = ${v.raw}${pctMode ? "%" : ""}`,
                computed: `${label} ≤ ${limit}${pctMode ? "%" : ""} always`,
                explanation: `Heritability is a ratio of genetic variance to phenotypic variance and is bounded above by ${limit}${pctMode ? "%" : ""}. Reported ${label} = ${v.raw}.`,
                assumption:
                  "Applies to bounded variance-component heritability estimates (excludes unconstrained LDSC / Haseman–Elston / Falconer 2(rMZ−rDZ) estimators).",
              });
            }
          }
        }
      }

      if (vgVal && vpVal && hbVal && vpVal.val > 0 && vgVal.val >= 0 && !isEntryMeanCtx) {
        const vpConsistentWithSum =
          !veVal || Math.abs(vpVal.val - (vgVal.val + veVal.val)) <= Math.max(0.05 * vpVal.val, 0.05);
        if (vpConsistentWithSum) {
          const pctMode = broadPct || hbVal.isPercent;
          const scale = pctMode ? 100 : 1;
          const vgLo = Math.max(0, vgVal.val - vgVal.halfUlp);
          const vgHi = vgVal.val + vgVal.halfUlp;
          const vpLo = Math.max(1e-9, vpVal.val - vpVal.halfUlp);
          const vpHi = vpVal.val + vpVal.halfUlp;
          const ratioLo = (vgLo / vpHi) * scale;
          const ratioHi = (vgHi / vpLo) * scale;
          const repLo = hbVal.val - hbVal.halfUlp;
          const repHi = hbVal.val + hbVal.halfUlp;
          const gap = repHi < ratioLo ? ratioLo - repHi : ratioHi < repLo ? repLo - ratioHi : 0;
          const margin = pctMode ? 3.0 : 0.035;
          if (gap > margin && hbVal.val <= (pctMode ? 105 : 1.05)) {
            const compH2 = computeHeritability(vgVal.val, vpVal.val) * scale;
            const key = `herit-vg-vp:${tbl.startLine}:${rowLabel}:${vgVal.raw}:${vpVal.raw}:${hbVal.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `eco-quantgen-${findings.length + 1}`,
                detector: "eco_quantgen_heritability",
                label: `Broad-sense heritability H² contradicts V_G / V_P (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: snippetOf(r.rawLine),
                reported: `V_G = ${vgVal.raw}, V_P = ${vpVal.raw}, H² = ${hbVal.raw}`,
                computed: `V_G / V_P = ${compH2.toFixed(pctMode ? 2 : 4)}${pctMode ? "%" : ""} (rounding interval [${ratioLo.toFixed(pctMode ? 1 : 3)}, ${ratioHi.toFixed(pctMode ? 1 : 3)}])`,
                explanation: `Broad-sense heritability H² = V_G / V_P gives ${compH2.toFixed(pctMode ? 2 : 4)}${pctMode ? "%" : ""}, contradicting reported H² = ${hbVal.raw} even after accounting for rounding of V_G and V_P.`,
                assumption:
                  "Applies when V_G and V_P are on the same variance scale (not entry-mean heritability divided by replicate count).",
              });
            }
          }
        }
      }

      if (vaVal && vpVal && hnVal && vpVal.val > 0 && vaVal.val >= 0 && !isEntryMeanCtx) {
        const pctMode = narrowPct || hnVal.isPercent;
        const scale = pctMode ? 100 : 1;
        const vaLo = Math.max(0, vaVal.val - vaVal.halfUlp);
        const vaHi = vaVal.val + vaVal.halfUlp;
        const vpLo = Math.max(1e-9, vpVal.val - vpVal.halfUlp);
        const vpHi = vpVal.val + vpVal.halfUlp;
        const ratioLo = (vaLo / vpHi) * scale;
        const ratioHi = (vaHi / vpLo) * scale;
        const repLo = hnVal.val - hnVal.halfUlp;
        const repHi = hnVal.val + hnVal.halfUlp;
        const gap = repHi < ratioLo ? ratioLo - repHi : ratioHi < repLo ? repLo - ratioHi : 0;
        const margin = pctMode ? 3.0 : 0.035;
        if (gap > margin && hnVal.val <= (pctMode ? 105 : 1.05)) {
          const compH2 = computeHeritability(vaVal.val, vpVal.val) * scale;
          const key = `herit-va-vp:${tbl.startLine}:${rowLabel}:${vaVal.raw}:${vpVal.raw}:${hnVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eco-quantgen-${findings.length + 1}`,
              detector: "eco_quantgen_heritability",
              label: `Narrow-sense heritability h² contradicts V_A / V_P (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: snippetOf(r.rawLine),
              reported: `V_A = ${vaVal.raw}, V_P = ${vpVal.raw}, h² = ${hnVal.raw}`,
              computed: `V_A / V_P = ${compH2.toFixed(pctMode ? 2 : 4)}${pctMode ? "%" : ""}`,
              explanation: `Narrow-sense heritability h² = V_A / V_P gives ${compH2.toFixed(pctMode ? 2 : 4)}${pctMode ? "%" : ""}, contradicting reported h² = ${hnVal.raw} even after accounting for rounding.`,
              assumption: "Applies when V_A and V_P are on the same phenotypic variance scale.",
            });
          }
        }
      }
    }
  }

  const norm = normalizeText(text);
  const breederRe =
    /\b(?:predicted|expected)\s+response(?:\s+to\s+selection)?\s*(?:\(\s*R\s*\))?\s*=\s*([+-]?\d+(?:\.\d+)?)\b[^.\n]{0,120}?\bh(?:2|²)\s*=\s*(\d+(?:\.\d+)?)\b[^.\n]{0,80}?\bselection\s+differential\s*(?:\(\s*S\s*\))?\s*=\s*([+-]?\d+(?:\.\d+)?)/gi;
  for (const m of norm.matchAll(breederRe)) {
    const rVal = parseNum(m[1] ?? "");
    const h2Val = parseNum(m[2] ?? "");
    const sVal = parseNum(m[3] ?? "");
    if (!rVal || !h2Val || !sVal || h2Val.val < 0 || h2Val.val > 1) continue;
    const compR = computeBreedersResponse(h2Val.val, sVal.val);
    const tol =
      rVal.halfUlp +
      Math.abs(sVal.val) * h2Val.halfUlp +
      Math.abs(h2Val.val) * sVal.halfUlp +
      Math.max(0.02, 0.03 * Math.abs(compR));
    if (Math.abs(rVal.val - compR) > tol) {
      const key = `breeder:${rVal.raw}:${h2Val.raw}:${sVal.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `eco-quantgen-${findings.length + 1}`,
          detector: "eco_quantgen_heritability",
          label: "Predicted selection response R contradicts Breeder's equation h² · S",
          severity: "HIGH",
          excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 190),
          reported: `R = ${rVal.raw}, h² = ${h2Val.raw}, S = ${sVal.raw}`,
          computed: `h² · S = ${compR.toFixed(4)}`,
          explanation: `By the univariate Breeder's equation R = h² · S, multiplying h² = ${h2Val.raw} by selection differential S = ${sVal.raw} yields ${compR.toFixed(4)}, contradicting predicted R = ${rVal.raw}.`,
          assumption:
            "Applies strictly to explicitly stated univariate predicted/expected responses R = h²S (not observed/realized responses).",
          proof: buildVerifiedProof("product", [h2Val.val, sVal.val], rVal.raw),
        });
      }
    }
  }

  return findings;
}

const PERMANOVA_DOC_CUE =
  /\b(?:permanova|adonis2?|pairwise\.adonis|sumofsqs|sumsofsqs|f\.model)\b/i;

const PERMANOVA_EXPLICIT_HDR_CUE =
  /\b(?:sumofsqs|sumsofsqs|f\.model|pr\s*\(\s*>\s*f\s*\)|pr_f|p\.adjusted)\b/i;

const PERMANOVA_MARGINAL_CTX =
  /\b(?:marginal|by\s*=\s*["']?margin|type\s*(?:ii|iii|2|3)\s+(?:ss|sum|anova|permanova))\b/i;

const PERMANOVA_NESTED_RANDOM_CTX =
  /\b(?:nested\s+permanova|primer|permanova\+|random\s+(?:factor|effect)|mixed\s+model|split[- ]?plot|repeated\s+measures)\b/i;

type PermanovaColKind = "df" | "ss" | "ms" | "r2" | "f" | "p" | "sig";

interface PermanovaPVal {
  val: number;
  raw: string;
  isLt: boolean;
}

interface PermanovaRow {
  label: string;
  rawLine: string;
  lineIdx: number;
  kind: "factor" | "residual" | "total" | "pair";
  df: number | null;
  ss: NumVal | null;
  r2: NumVal | null;
  f: NumVal | null;
  p: PermanovaPVal | null;
}

interface PermanovaBlock {
  startLine: number;
  context: string;
  isPairwise: boolean;
  hasExplicitAdonisHeader: boolean;
  hasIncompleteRows: boolean;
  rows: PermanovaRow[];
}

function parsePermanovaPVal(raw: string): PermanovaPVal | null {
  const t = raw.trim().replace(/[−–—]/g, "-");
  if (!t || /^(?:na|n\/a|n\.a\.|-|—|–)$/i.test(t)) return null;
  const ltMatch = t.match(/^[<≤]\s*(\d+(?:\.\d+)?|\.\d+)(?:e([+-]?\d+))?(?:\s*(?:\*{1,4}|\.))?$/i);
  if (ltMatch?.[1]) {
    const numStr = ltMatch[2] ? `${ltMatch[1]}e${ltMatch[2]}` : ltMatch[1];
    const v = Number(numStr);
    if (Number.isFinite(v) && v >= 0 && v <= 1) {
      return { val: v, raw: t.replace(/\s*(?:\*{1,4}|\.)$/, ""), isLt: true };
    }
  }
  const sciMatch = t.match(/^(\d+(?:\.\d+)?|\.\d+)e([+-]?\d+)(?:\s*(?:\*{1,4}|\.))?$/i);
  if (sciMatch?.[1] && sciMatch[2]) {
    const v = Number(`${sciMatch[1]}e${sciMatch[2]}`);
    if (Number.isFinite(v) && v >= 0 && v <= 1) {
      return { val: v, raw: `${sciMatch[1]}e${sciMatch[2]}`, isLt: false };
    }
  }
  const nv = parseNum(t);
  if (nv && !nv.isPercent && !nv.hasPm && nv.val >= 0 && nv.val <= 1) {
    return { val: nv.val, raw: nv.raw, isLt: false };
  }
  return null;
}

function classifyPermanovaHeaderCol(cleaned: string): PermanovaColKind | null {
  if (/^(?:df|d\.?f\.?|degrees?\s+of\s+freedom)$/i.test(cleaned)) return "df";
  if (/^(?:sum\s*of\s*sqs?|sums?\s*of\s*sqs?|sum\s+of\s+squares?|ss|s\.?s\.?)$/i.test(cleaned)) {
    return "ss";
  }
  if (/^(?:mean\s*sqs?|mean\s+squares?|ms|m\.?s\.?)$/i.test(cleaned)) return "ms";
  if (/^(?:r2|r²|r\^2|r-?squared|r2\s*\(%\)|r²\s*\(%\))$/i.test(cleaned)) return "r2";
  if (/^(?:f|f\.?model|pseudo[- ]?f|f[- ]?(?:value|stat(?:istic)?|ratio))$/i.test(cleaned)) {
    return "f";
  }
  if (
    /^(?:pr\s*\(\s*>\s*f\s*\)|pr_?f|p\.?adjusted|p\.?adj|p\.?value|p[- ]?value|p|p\s*\(perm\)|p\.?perm|adj\.?\s*p)$/i.test(
      cleaned,
    )
  ) {
    return "p";
  }
  if (/^(?:significance|signif\.?|sig\.?)$/i.test(cleaned)) return "sig";
  return null;
}

function parseSpacePermanovaHeader(rawLine: string): {
  cols: PermanovaColKind[];
  hasExplicitAdonis: boolean;
  isPairwise: boolean;
} | null {
  const trimmed = rawLine.trim();
  if (!trimmed || trimmed.length > 160 || trimmed.includes("\t") || trimmed.includes("|")) {
    return null;
  }
  const hasExplicitAdonis = PERMANOVA_EXPLICIT_HDR_CUE.test(trimmed);
  const hasFModel = /\bf\.model\b/i.test(trimmed);
  const hasPairsHdr = /^\s*pairs?\b/i.test(trimmed);

  const s = trimmed
    .replace(/\bPr\s*\(\s*>\s*F\s*\)/gi, " __PRF__ ")
    .replace(/\bSums?\s+of\s+(?:Sqs?|Squares?)\b/gi, " __SS__ ")
    .replace(/\bMean\s+(?:Sqs?|Squares?)\b/gi, " __MS__ ")
    .replace(/\bPseudo[- ]F\b/gi, " __F__ ")
    .replace(/\bF[- ](?:value|stat(?:istic)?|ratio)\b/gi, " __F__ ")
    .replace(/\bp[- ]value\b/gi, " __P__ ")
    .replace(/\bp\s*\(perm\)/gi, " __P__ ")
    .replace(/\badj\.?\s*p\b/gi, " __P__ ")
    .replace(
      /^(?:model\s*\/\s*term|source\s+of\s+variation|source|factor|term|variable|predictor|pairs?)\s+/i,
      "",
    );

  const tokens = s.trim().split(/\s+/).filter(Boolean);
  if (tokens.length < 3 || tokens.length > 10) return null;

  const cols: PermanovaColKind[] = [];
  for (const tok of tokens) {
    const normTok = tok
      .replace(/^__PRF__$/, "pr(>f)")
      .replace(/^__SS__$/, "sumofsqs")
      .replace(/^__MS__$/, "meansqs")
      .replace(/^__F__$/, "f")
      .replace(/^__P__$/, "p");
    const kind = classifyPermanovaHeaderCol(normTok.toLowerCase());
    if (!kind) return null;
    cols.push(kind);
  }
  const hasDf = cols.includes("df");
  const hasSs = cols.includes("ss");
  const hasF = cols.includes("f");
  const hasP = cols.includes("p");
  if (!hasDf || (!hasSs && !(hasF && hasP))) return null;

  const isPairwise = hasPairsHdr || (hasFModel && !cols.includes("ms"));
  return { cols, hasExplicitAdonis, isPairwise };
}

function isNaPlaceholder(tok: string): boolean {
  return /^(?:na|n\/a|n\.a\.|-|—|–)$/i.test(tok.trim());
}

function stripTrailingSigTokens(tokens: string[]): string[] {
  const out = [...tokens];
  while (out.length > 0) {
    const last = out[out.length - 1] ?? "";
    if (/^(?:\*{1,4}|\.|ns|n\.s\.)$/i.test(last)) {
      out.pop();
    } else {
      break;
    }
  }
  return out;
}

function parseSpacePermanovaRow(
  rawLine: string,
  lineIdx: number,
  cols: readonly PermanovaColKind[],
  isPairwise: boolean,
): { row: PermanovaRow | null; isSubHeading: boolean; hasDigits: boolean } {
  const trimmed = rawLine.trim();
  const hasDigits = /\d/.test(trimmed);
  if (!trimmed || trimmed.includes("\t") || trimmed.includes("|")) {
    return { row: null, isSubHeading: false, hasDigits };
  }

  const numCols = cols.filter((c) => c !== "sig");
  const isRes = /^(?:residuals?|error)\b/i.test(trimmed);
  const isTot = /^total\b/i.test(trimmed);

  if (!isPairwise && (isRes || isTot)) {
    const labelMatch = trimmed.match(/^(residuals?|error|total)\s+(.+)$/i);
    if (!labelMatch?.[1] || !labelMatch[2]) {
      return { row: null, isSubHeading: false, hasDigits };
    }
    const label = labelMatch[1];
    const restTokens = stripTrailingSigTokens(labelMatch[2].trim().split(/\s+/).filter(Boolean));
    const nonFpCols = numCols.filter((c) => c !== "f" && c !== "p");

    let activeCols: readonly PermanovaColKind[] | null = null;
    if (restTokens.length === numCols.length) {
      activeCols = numCols;
    } else if (restTokens.length === nonFpCols.length) {
      activeCols = nonFpCols;
    } else {
      const strippedNa = [...restTokens];
      while (strippedNa.length > nonFpCols.length && isNaPlaceholder(strippedNa[strippedNa.length - 1] ?? "")) {
        strippedNa.pop();
      }
      if (strippedNa.length === nonFpCols.length) {
        activeCols = nonFpCols;
        restTokens.length = strippedNa.length;
      }
    }
    if (!activeCols) {
      return { row: null, isSubHeading: false, hasDigits };
    }

    let df: number | null = null;
    let ss: NumVal | null = null;
    let r2: NumVal | null = null;
    let f: NumVal | null = null;
    let p: PermanovaPVal | null = null;

    for (let k = 0; k < activeCols.length; k++) {
      const colKind = activeCols[k];
      const tok = restTokens[k] ?? "";
      if (isNaPlaceholder(tok)) continue;
      if (colKind === "df") {
        const d = parseIntCount(tok);
        if (d === null || d < 1) return { row: null, isSubHeading: false, hasDigits };
        df = d;
      } else if (colKind === "ss") {
        const v = parseNum(tok);
        if (!v || v.isPercent || v.hasPm || v.val < 0) {
          return { row: null, isSubHeading: false, hasDigits };
        }
        ss = v;
      } else if (colKind === "ms") {
        const v = parseNum(tok);
        if (!v || v.isPercent || v.hasPm) return { row: null, isSubHeading: false, hasDigits };
      } else if (colKind === "r2") {
        const v = parseNum(tok);
        if (!v || v.hasPm) return { row: null, isSubHeading: false, hasDigits };
        r2 = v;
      } else if (colKind === "f") {
        f = parseNum(tok);
      } else if (colKind === "p") {
        p = parsePermanovaPVal(tok);
      }
    }
    if (df === null) return { row: null, isSubHeading: false, hasDigits };
    return {
      row: {
        label,
        rawLine,
        lineIdx,
        kind: isRes ? "residual" : "total",
        df,
        ss,
        r2,
        f,
        p,
      },
      isSubHeading: false,
      hasDigits,
    };
  }

  // Rejoin split "< 0.001" into "<0.001" so token count matches numCols cleanly
  const normalizedLine = trimmed.replace(/([<≤])\s+(\d|\.\d)/g, "$1$2");
  const tokens = stripTrailingSigTokens(normalizedLine.split(/\s+/).filter(Boolean));
  if (tokens.length < numCols.length + 1) {
    const isSubHeading = !hasDigits && tokens.length >= 1 && tokens.length <= 6 && !/[.!?:]$/.test(trimmed);
    return { row: null, isSubHeading, hasDigits };
  }

  const labelTokens = tokens.slice(0, tokens.length - numCols.length);
  const valTokens = tokens.slice(tokens.length - numCols.length);
  const label = labelTokens.join(" ").trim();
  if (!label || !/[A-Za-z]/.test(label)) {
    return { row: null, isSubHeading: false, hasDigits };
  }

  let df: number | null = null;
  let ss: NumVal | null = null;
  let r2: NumVal | null = null;
  let f: NumVal | null = null;
  let p: PermanovaPVal | null = null;

  for (let k = 0; k < numCols.length; k++) {
    const colKind = numCols[k];
    const tok = valTokens[k] ?? "";
    if (colKind === "df") {
      const d = parseIntCount(tok);
      if (d === null || d < 1) return { row: null, isSubHeading: false, hasDigits };
      df = d;
    } else if (colKind === "ss") {
      const v = parseNum(tok);
      if (!v || v.isPercent || v.hasPm || v.val < 0) {
        return { row: null, isSubHeading: false, hasDigits };
      }
      ss = v;
    } else if (colKind === "ms") {
      const v = parseNum(tok);
      if (!v || v.isPercent || v.hasPm || v.val < 0) {
        return { row: null, isSubHeading: false, hasDigits };
      }
    } else if (colKind === "r2") {
      const v = parseNum(tok);
      if (!v || v.hasPm || v.val < -0.05) return { row: null, isSubHeading: false, hasDigits };
      r2 = v;
    } else if (colKind === "f") {
      const v = parseNum(tok);
      if (!v || v.isPercent || v.hasPm || v.val < 0) {
        return { row: null, isSubHeading: false, hasDigits };
      }
      f = v;
    } else if (colKind === "p") {
      const pv = parsePermanovaPVal(tok);
      if (!pv) return { row: null, isSubHeading: false, hasDigits };
      p = pv;
    }
  }

  return {
    row: {
      label,
      rawLine,
      lineIdx,
      kind: isPairwise ? "pair" : "factor",
      df,
      ss,
      r2,
      f,
      p,
    },
    isSubHeading: false,
    hasDigits,
  };
}

function auditPermanovaBlock(
  block: PermanovaBlock,
  seen: Set<string>,
  findings: AdvancedFinding[],
): void {
  if (block.rows.length === 0) return;

  if (block.isPairwise) {
    for (const row of block.rows) {
      if (!row.f || !row.p) continue;
      if (row.df !== null && row.df < 1) continue;
      if (row.f.val >= 0 && row.f.val < 0.65 && row.p.val > 0 && row.p.val <= 0.005) {
        const key = `permanova-pair:${block.startLine}:${row.label}:${row.f.raw}:${row.p.raw}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({
          id: `eco-permanova-pairwise-${findings.length + 1}`,
          detector: "eco_amova_closure",
          label: `Pairwise PERMANOVA reports p = ${row.p.raw} with F.Model = ${row.f.raw} < 0.65 (${row.label})`,
          severity: row.f.val < 0.35 ? "CRITICAL" : "HIGH",
          excerpt: snippetOf(row.rawLine),
          reported: `${row.label}: F.Model = ${row.f.raw}, p = ${row.p.raw}`,
          computed: "Under permutation null E[F] ≈ 1; F.Model < 0.65 cannot yield p ≤ 0.005",
          explanation: `In pairwise PERMANOVA (pairwise.adonis), permutation p-values measure the upper-tail fraction of random permutations with F_perm ≥ F_obs. Because the null permutation distribution is centered near F ≈ 1, an observed F.Model = ${row.f.raw} (< 0.65) cannot produce a highly significant p = ${row.p.raw} (≤ 0.005), indicating a likely transcription or column copy-paste error.`,
          assumption:
            "Applies to standard upper-tail permutation F.Model tests in pairwise.adonis / adonis2 tables.",
        });
      }
    }
    return;
  }

  const isMarginalCtx = PERMANOVA_MARGINAL_CTX.test(block.context);
  const isNestedRandomCtx =
    PERMANOVA_NESTED_RANDOM_CTX.test(block.context) && !block.hasExplicitAdonisHeader;

  const factors = block.rows.filter((r) => r.kind === "factor");
  const residual = block.rows.find((r) => r.kind === "residual") ?? null;
  const total = block.rows.find((r) => r.kind === "total") ?? null;

  if (factors.length === 0) return;

  // 1. Df closure: sum(term Df) + Residual Df === Total Df
  if (
    !block.hasIncompleteRows &&
    residual &&
    residual.df !== null &&
    total &&
    total.df !== null &&
    factors.every((r) => r.df !== null)
  ) {
    const factorDfSum = factors.reduce((acc, r) => acc + (r.df ?? 0), 0);
    const dfSum = factorDfSum + residual.df;
    const totalDf = total.df;
    const diff = dfSum - totalDf;
    if (diff >= 1 || (diff <= -2 && !isMarginalCtx)) {
      const key = `permanova-df:${block.startLine}:${dfSum}:${totalDf}`;
      if (!seen.has(key)) {
        seen.add(key);
        const allDfs = [...factors.map((r) => r.df ?? 0), residual.df];
        const proof =
          allDfs.length === 2
            ? buildVerifiedProof("sum", allDfs, String(totalDf))
            : allDfs.length === 3
              ? buildVerifiedProof("sum3", allDfs, String(totalDf))
              : allDfs.length === 4
                ? buildVerifiedProof("sum4", allDfs, String(totalDf))
                : buildVerifiedProof("sum", [factorDfSum, residual.df], String(totalDf));
        findings.push({
          id: `eco-permanova-df-${findings.length + 1}`,
          detector: "eco_amova_closure",
          label: `PERMANOVA degrees of freedom do not sum to Total Df (${dfSum} ≠ ${totalDf})`,
          severity: Math.abs(diff) >= 2 ? "CRITICAL" : "HIGH",
          excerpt: snippetOf(`${factors.map((r) => `${r.label} Df=${r.df}`).join(", ")}, Residual Df=${residual.df}, Total Df=${totalDf}`),
          reported: `${allDfs.join(" + ")} vs Total Df = ${totalDf}`,
          computed: `Σ Df = ${dfSum} (discrepancy ${diff > 0 ? `+${diff}` : `${diff}`})`,
          explanation: `In a complete PERMANOVA (vegan::adonis2) table, the model-term degrees of freedom plus Residual Df must equal Total Df. Here ${allDfs.join(" + ")} = ${dfSum}, contradicting reported Total Df = ${totalDf}.`,
          assumption:
            "Applies to complete sequential/additive PERMANOVA tables reporting all model terms, Residual, and Total rows.",
          proof,
        });
      }
    }
  }

  // 2. R² sum overflow: factor R² + Residual R² > 1.04 when Total prints 1.00 (or 100%)
  if (
    !block.hasIncompleteRows &&
    !isMarginalCtx &&
    residual?.r2 &&
    total?.r2 &&
    factors.every((r) => r.r2 !== null)
  ) {
    const isPctScale =
      total.r2.isPercent || (total.r2.val >= 98 && total.r2.val <= 102);
    const isUnitScale =
      !total.r2.isPercent && total.r2.val >= 0.98 && total.r2.val <= 1.02;
    if (isPctScale || isUnitScale) {
      const scale = isPctScale ? 100 : 1;
      const factorR2s: NumVal[] = [];
      for (const r of factors) {
        if (r.r2) factorR2s.push(r.r2);
      }
      const allR2 = [...factorR2s, residual.r2];
      if (factorR2s.length === factors.length && allR2.every((x) => x.val >= 0)) {
        const r2Sum = allR2.reduce((acc, x) => acc + x.val, 0) / scale;
        const halfSum = allR2.reduce((acc, x) => acc + x.halfUlp, 0) / scale;
        if (r2Sum > 1.04 && r2Sum - halfSum > 1.025) {
          const key = `permanova-r2sum:${block.startLine}:${r2Sum.toFixed(3)}`;
          if (!seen.has(key)) {
            seen.add(key);
            const partsStr = allR2.map((x) => x.raw).join(" + ");
            findings.push({
              id: `eco-permanova-r2sum-${findings.length + 1}`,
              detector: "eco_amova_closure",
              label: `PERMANOVA R² components sum to ${(r2Sum * scale).toFixed(2)}${isPctScale ? "%" : ""} (> ${isPctScale ? "100%" : "1.00"})`,
              severity: r2Sum >= 1.08 ? "CRITICAL" : "HIGH",
              excerpt: snippetOf(`${factors.map((r) => `${r.label} R2=${r.r2?.raw}`).join(", ")}, Residual R2=${residual.r2.raw}, Total R2=${total.r2.raw}`),
              reported: `${partsStr} = ${(r2Sum * scale).toFixed(2)}${isPctScale ? "%" : ""} (Total = ${total.r2.raw})`,
              computed: `Expected R² sum ≤ ${isPctScale ? "100%" : "1.00"} (max rounding bound ${((1 + halfSum) * scale).toFixed(2)}${isPctScale ? "%" : ""})`,
              explanation: `In a sequential PERMANOVA partition whose Total R² is ${total.r2.raw}, the factor and Residual R² proportions must sum to 1.00 within rounding. Here the reported R² values sum to ${(r2Sum * scale).toFixed(2)}${isPctScale ? "%" : ""}, exceeding 1.00 beyond worst-case rounding.`,
              assumption:
                "Applies to single-model sequential PERMANOVA tables (excludes marginal/Type III partial R² tables).",
            });
          }
        }
      }
    }
  }

  // 3. F-statistic replay: F = (SS_term / Df_term) / (SS_res / Df_res)
  if (
    !isNestedRandomCtx &&
    residual &&
    residual.df !== null &&
    residual.df >= 1 &&
    residual.ss &&
    residual.ss.val > 0 &&
    residual.ss.val - residual.ss.halfUlp > 0
  ) {
    const resDf = residual.df;
    const resSs = residual.ss;
    const resSsLo = Math.max(1e-12, resSs.val - resSs.halfUlp);
    const resSsHi = resSs.val + resSs.halfUlp;
    const msRes = resSs.val / resDf;

    interface EvalRow {
      row: PermanovaRow;
      fNom: number;
      fLo: number;
      fHi: number;
      relGap: number;
      matches: boolean;
    }

    const evaluated: EvalRow[] = [];
    for (const row of factors) {
      if (row.df === null || row.df < 1 || !row.ss || !row.f) continue;
      if (row.ss.val <= 0 || row.ss.val - row.ss.halfUlp <= 0 || row.f.val <= 0) continue;
      const ssLo = Math.max(0, row.ss.val - row.ss.halfUlp);
      const ssHi = row.ss.val + row.ss.halfUlp;
      const fNom = computePermanovaF(row.ss.val, row.df, resSs.val, resDf);
      const fLo = (ssLo / row.df) / (resSsHi / resDf);
      const fHi = (ssHi / row.df) / (resSsLo / resDf);
      if (!Number.isFinite(fNom) || fNom <= 0 || !Number.isFinite(fLo) || !Number.isFinite(fHi)) {
        continue;
      }
      const repLo = row.f.val - row.f.halfUlp;
      const repHi = row.f.val + row.f.halfUlp;
      let relGap = 0;
      if (repHi < fLo && fLo > 0) {
        relGap = (fLo - repHi) / fLo;
      } else if (repLo > fHi && fHi > 0) {
        relGap = (repLo - fHi) / fHi;
      }
      const matches = relGap === 0 || Math.abs(row.f.val - fNom) / fNom <= 0.1;
      evaluated.push({ row, fNom, fLo, fHi, relGap, matches });
    }

    const matchingCount = evaluated.filter((e) => e.matches).length;
    for (const ev of evaluated) {
      const absDiff = Math.abs((ev.row.f?.val ?? 0) - ev.fNom);
      if (
        ev.relGap > 0 &&
        absDiff >= 0.2 &&
        ((ev.relGap >= 0.15 && matchingCount >= 1) || ev.relGap >= 0.35)
      ) {
        const key = `permanova-f:${block.startLine}:${ev.row.label}:${ev.row.ss?.raw}:${ev.row.f?.raw}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const msTerm = (ev.row.ss?.val ?? 0) / (ev.row.df ?? 1);
        findings.push({
          id: `eco-permanova-f-${findings.length + 1}`,
          detector: "eco_amova_closure",
          label: `PERMANOVA F-statistic contradicts (SS/Df) / (SS_res/Df_res) (${ev.row.label})`,
          severity: ev.relGap >= 0.35 ? "CRITICAL" : "HIGH",
          excerpt: snippetOf(ev.row.rawLine),
          reported: `${ev.row.label}: Df = ${ev.row.df}, SS = ${ev.row.ss?.raw}, F = ${ev.row.f?.raw} (Residual Df = ${resDf}, SS_res = ${resSs.raw})`,
          computed: `F = (${ev.row.ss?.raw}/${ev.row.df}) / (${resSs.raw}/${resDf}) = ${ev.fNom.toFixed(3)} (rounding interval [${ev.fLo.toFixed(3)}, ${ev.fHi.toFixed(3)}])`,
          explanation: `In vegan::adonis2 PERMANOVA, pseudo-F equals (SS_term / Df_term) / (SS_res / Df_res) = ${msTerm.toFixed(4)} / ${msRes.toFixed(4)} = ${ev.fNom.toFixed(3)}. Reported F = ${ev.row.f?.raw} departs by ${(ev.relGap * 100).toFixed(1)}% beyond worst-case rounding bounds.`,
          assumption:
            "Applies to fixed-effect PERMANOVA (vegan::adonis2) where all terms are tested against the Residual mean square.",
          proof: buildVerifiedProof("ratio", [msTerm, msRes], ev.row.f?.raw ?? ""),
        });
      }
    }
  }
}

export function scanEcoPermanovaClosure(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || !PERMANOVA_DOC_CUE.test(text)) return findings;

  const seen = new Set<string>();
  const blocks: PermanovaBlock[] = [];

  // Path A: Tab- or pipe-delimited tables
  const tabTables = extractTabTables(text);
  for (const tbl of tabTables) {
    const hLen = tbl.headers.length;
    const ch = tbl.headers.map(cleanHdr);
    const rawHeaderStr = tbl.headers.join(" ");
    const hasExplicitAdonis = PERMANOVA_EXPLICIT_HDR_CUE.test(rawHeaderStr);
    const hasPermanovaCtx = PERMANOVA_DOC_CUE.test(tbl.context);
    if (!hasExplicitAdonis && !hasPermanovaCtx) continue;

    let dfCol = -1;
    let ssCol = -1;
    let msCol = -1;
    let r2Col = -1;
    let fCol = -1;
    let pCol = -1;

    for (let c = 0; c < hLen; c++) {
      const kind = classifyPermanovaHeaderCol(ch[c] ?? "");
      if (kind === "df" && dfCol === -1) dfCol = c;
      else if (kind === "ss" && ssCol === -1) ssCol = c;
      else if (kind === "ms" && msCol === -1) msCol = c;
      else if (kind === "r2" && r2Col === -1) r2Col = c;
      else if (kind === "f" && fCol === -1) fCol = c;
      else if (kind === "p") pCol = c; // prefer last p column (e.g. p.adjusted over p.value)
    }

    if (dfCol === -1 || (ssCol === -1 && (fCol === -1 || pCol === -1))) continue;

    const hasFModel = fCol !== -1 && /\bf\.?model\b/i.test(tbl.headers[fCol] ?? "");
    const hasPairsHdr = /^pairs?$/i.test(ch[0] ?? "");
    const isPairwiseTable =
      hasPairsHdr ||
      (hasFModel && msCol === -1 && !tbl.rows.some((r) => /^(?:residuals?|total)\b/i.test((r.cells[0] ?? "").trim())));

    let current: PermanovaBlock = {
      startLine: tbl.startLine,
      context: tbl.context,
      isPairwise: isPairwiseTable,
      hasExplicitAdonisHeader: hasExplicitAdonis,
      hasIncompleteRows: false,
      rows: [],
    };

    const flushCurrent = (): void => {
      if (current.rows.length > 0) {
        blocks.push(current);
      }
      current = {
        startLine: tbl.startLine,
        context: tbl.context,
        isPairwise: isPairwiseTable,
        hasExplicitAdonisHeader: hasExplicitAdonis,
        hasIncompleteRows: false,
        rows: [],
      };
    };

    for (const r of tbl.rows) {
      if (r.cells.length !== hLen) {
        if (countNumericCells(r.cells) > 0) {
          current.hasIncompleteRows = true;
        }
        continue;
      }
      const lbl = (r.cells[0] ?? "").trim();
      const numCount = countNumericCells(r.cells.slice(1));
      if (numCount === 0) {
        if (current.rows.some((x) => x.kind === "residual" || x.kind === "total")) {
          flushCurrent();
        }
        continue;
      }

      const isRes = !isPairwiseTable && /^(?:residuals?|error)\b/i.test(lbl);
      const isTot = !isPairwiseTable && /^total\b/i.test(lbl);

      if (
        !isRes &&
        !isTot &&
        current.rows.some((x) => x.kind === "residual" || x.kind === "total")
      ) {
        flushCurrent();
      }

      const dfCell = r.cells[dfCol] ?? "";
      const df = parseIntCount(dfCell);
      const ss = ssCol !== -1 ? parseNum(r.cells[ssCol] ?? "") : null;
      const r2 = r2Col !== -1 ? parseNum(r.cells[r2Col] ?? "") : null;
      const f = fCol !== -1 ? parseNum(r.cells[fCol] ?? "") : null;
      const p = pCol !== -1 ? parsePermanovaPVal(r.cells[pCol] ?? "") : null;

      if (df === null || df < 1) {
        current.hasIncompleteRows = true;
        continue;
      }

      current.rows.push({
        label: lbl || `Row ${r.lineIdx + 1}`,
        rawLine: r.rawLine,
        lineIdx: r.lineIdx,
        kind: isPairwiseTable ? "pair" : isRes ? "residual" : isTot ? "total" : "factor",
        df,
        ss: ss && !ss.isPercent && !ss.hasPm && ss.val >= 0 ? ss : null,
        r2: r2 && !r2.hasPm ? r2 : null,
        f: f && !f.isPercent && !f.hasPm && f.val >= 0 ? f : null,
        p,
      });

      if (isTot) {
        flushCurrent();
      }
    }
    flushCurrent();
  }

  // Path B: Space-delimited PDF tables (e.g. vegan::adonis2 / pairwise.adonis)
  const lines = normalizeText(text).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const hdrLine = lines[i] ?? "";
    const parsedHdr = parseSpacePermanovaHeader(hdrLine);
    if (!parsedHdr) continue;

    const preCtx = lines.slice(Math.max(0, i - 6), i).join(" ");
    const postCtx = lines.slice(i, Math.min(lines.length, i + 18)).join(" ");
    const fullCtx = `${preCtx} ${hdrLine} ${postCtx}`;
    if (!parsedHdr.hasExplicitAdonis && !PERMANOVA_DOC_CUE.test(preCtx)) continue;

    let current: PermanovaBlock = {
      startLine: i,
      context: fullCtx,
      isPairwise: parsedHdr.isPairwise,
      hasExplicitAdonisHeader: parsedHdr.hasExplicitAdonis,
      hasIncompleteRows: false,
      rows: [],
    };
    const flushCurrent = (): void => {
      if (current.rows.length > 0) blocks.push(current);
      current = {
        startLine: i,
        context: fullCtx,
        isPairwise: parsedHdr.isPairwise,
        hasExplicitAdonisHeader: parsedHdr.hasExplicitAdonis,
        hasIncompleteRows: false,
        rows: [],
      };
    };

    let consecutiveMisses = 0;
    for (let j = i + 1; j < Math.min(lines.length, i + 45); j++) {
      const rl = (lines[j] ?? "").trim();
      if (!rl) break;
      if (
        /^(?:pairwise\s+permanova|permanova|table\s+\d|fig(?:ure)?\.?\s*\d|chapter\s+\d)/i.test(
          rl,
        ) ||
        parseSpacePermanovaHeader(rl) !== null
      ) {
        break;
      }
      if (rl.split(/\s+/).length > 14 && /[.?!]$/.test(rl)) break;

      const res = parseSpacePermanovaRow(rl, j, parsedHdr.cols, parsedHdr.isPairwise);
      if (res.row) {
        consecutiveMisses = 0;
        if (
          res.row.kind === "factor" &&
          current.rows.some((x) => x.kind === "residual" || x.kind === "total")
        ) {
          flushCurrent();
        }
        current.rows.push(res.row);
        if (res.row.kind === "total") {
          flushCurrent();
          break;
        }
      } else if (res.isSubHeading) {
        consecutiveMisses = 0;
        if (current.rows.some((x) => x.kind === "residual" || x.kind === "total")) {
          flushCurrent();
        }
      } else {
        if (!parsedHdr.isPairwise && current.rows.length > 0 && res.hasDigits) {
          current.hasIncompleteRows = true;
        }
        consecutiveMisses++;
        if (consecutiveMisses >= 3) break;
      }
    }
    flushCurrent();
  }

  for (const blk of blocks) {
    auditPermanovaBlock(blk, seen, findings);
  }
  return findings;
}

const BIOVOLUME_DOC_CUE = /\b(?:surface\s+area|biovolume|cell\s+volume)\b/i;
const BIOVOLUME_CUBIC_CUE = /(?:μm|µm|um|mm|cm|dm|nm)\s*(?:\^?\s*3|³)/i;

const NON_CLOSED_BODY_CTX_RE =
  /\b(?:bet\s+surface\s+area|specific\s+surface\s+area|pore\s+volume|adsorption\s+isotherm|cross[- ]?sectional\s+area|projected\s+(?:surface\s+)?area|basal\s+area|footprint|aperture|membrane\s+area|hold[- ]?up\s+volume|filter\s+area|electrode\s+area|catchment|watershed|drainage\s+basin|lake\s+(?:area|volume)|reservoir|channel\s+volume|leaf\s+area\s+index|lai\b|body\s+surface\s+area|bsa\b)\b/i;

const BIOVOLUME_BAD_HDR_RE =
  /\b(?:bet|pore|specific|per\s+g|g-?1|g⁻¹|\/g|\/kg|\/ml|\/l|m-?3|m⁻³|log|ln|sqrt|ratio|sa\s*[:/]\s*v|s\s*[:/]\s*v|v\s*[:/]\s*s|sd|s\.?d\.?|se|s\.?e\.?|std|cv|diff|change|delta|Δ|10\s*\^|×\s*10|x\s*10)\b/i;

function extractClosedLinearUnit(header: string, power: 2 | 3): string | null {
  const norm = header
    .replace(/[μµ]/g, "u")
    .replace(/²/g, "^2")
    .replace(/³/g, "^3");
  if (
    /(?:\/\s*(?:g|kg|mg|l|ml|s|h|d|min|m|cm|mm|um|nm)\b|\b(?:g|kg|mg|l|ml|s|h|d|m)\s*(?:\^?\s*-\s*[123]|[⁻][¹²³]))/i.test(
      norm,
    )
  ) {
    return null;
  }
  const re =
    power === 3
      ? /\b(nm|um|mm|cm|dm|m)\s*(?:\^\s*)?3\b/i
      : /\b(nm|um|mm|cm|dm|m)\s*(?:\^\s*)?2\b/i;
  const m = norm.match(re);
  return m?.[1]?.toLowerCase() ?? null;
}

function formatUnitDisplay(unit: string, power: 2 | 3): string {
  const base = unit === "um" ? "μm" : unit;
  return `${base}${power === 3 ? "³" : "²"}`;
}

function extractPmSd(rawCell: string): number | null {
  const m = rawCell
    .trim()
    .replace(/[−–—]/g, "-")
    .match(/(?:±|\+\/-|\+\s*-|\(\s*±?\s*)(\d+(?:,\d{3})*(?:\.\d+)?|\.\d+)/);
  if (!m?.[1]) return null;
  const v = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(v) && v >= 0 ? v : null;
}

function checkBiovolumeIsoperimetricRow(params: {
  startLine: number;
  label: string;
  rawLine: string;
  vVal: NumVal;
  saVal: NumVal;
  volSd: number | null;
  unit: string;
  seen: Set<string>;
  findings: AdvancedFinding[];
}): void {
  const { startLine, label, rawLine, vVal, saVal, volSd, unit, seen, findings } = params;
  if (vVal.isPercent || saVal.isPercent || vVal.val <= 0 || saVal.val <= 0) return;
  const vLo = Math.max(0, vVal.val - vVal.halfUlp);
  if (vLo <= 0) return;

  const sphereMinLo = computeIsoperimetricSurfaceFloor(vLo);
  const sphereMinNom = computeIsoperimetricSurfaceFloor(vVal.val);
  if (!Number.isFinite(sphereMinLo) || sphereMinLo <= 0 || !Number.isFinite(sphereMinNom)) return;

  // Distribution-free Hölder/Jensen lower bound for mean surface area when volume SD is reported:
  // E[V^(2/3)] >= (E[V])^(2/3) / (1 + CV_V^2)^(1/3)
  let jensenFactor = 1;
  if (volSd !== null && volSd > 0 && vVal.val > 0) {
    const cv = volSd / vVal.val;
    if (cv > 3) return;
    jensenFactor = 1 / Math.cbrt(1 + cv * cv);
  }
  const saFloor = sphereMinLo * jensenFactor;
  const saHi = saVal.val + saVal.halfUlp;
  if (saHi >= 0.97 * saFloor) return;

  const key = `biovol-iso:${startLine}:${label}:${vVal.raw}:${saVal.raw}`;
  if (seen.has(key)) return;
  seen.add(key);

  const deficitPct = ((sphereMinNom - saVal.val) / sphereMinNom) * 100;
  const uVol = formatUnitDisplay(unit, 3);
  const uSa = formatUnitDisplay(unit, 2);

  findings.push({
    id: `eco-biovolume-iso-${findings.length + 1}`,
    detector: "eco_alpha_diversity",
    label: `Surface area falls below 3D Euclidean sphere minimum for reported volume (${label})`,
    severity: deficitPct >= 15 ? "CRITICAL" : "HIGH",
    excerpt: snippetOf(rawLine),
    reported: `V = ${vVal.raw} ${uVol}, SA = ${saVal.raw} ${uSa}`,
    computed: `Sphere minimum SA = (36π·V²)^(1/3) = ${sphereMinNom.toFixed(1)} ${uSa}${jensenFactor < 0.999 ? ` (Jensen-adjusted ≥ ${saFloor.toFixed(1)} ${uSa})` : ""}`,
    explanation: `By the 3D Euclidean isoperimetric inequality, no closed 3D body of volume V = ${vVal.raw} ${uVol} can have surface area below a sphere of equal volume: (36π·V²)^(1/3) = ${sphereMinNom.toFixed(1)} ${uSa}. Reported SA = ${saVal.raw} ${uSa} is ${deficitPct.toFixed(1)}% below this geometric lower bound.`,
    assumption:
      "Applies to closed 3D bodies/cells where volume and surface area share matching linear units (accounting for rounding and volume dispersion when s.d. is reported).",
  });
}

export function scanEcoBiovolumeIsoperimetric(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!text || !BIOVOLUME_DOC_CUE.test(text) || !BIOVOLUME_CUBIC_CUE.test(text)) {
    return findings;
  }

  const seen = new Set<string>();

  // Path A: Tab- or pipe-delimited tables
  const tabTables = extractTabTables(text);
  for (const tbl of tabTables) {
    if (NON_CLOSED_BODY_CTX_RE.test(tbl.context)) continue;
    const hLen = tbl.headers.length;
    const ch = tbl.headers.map(cleanHdr);

    let volCol = -1;
    let volUnit: string | null = null;
    let saCol = -1;
    let saUnit: string | null = null;

    for (let c = 0; c < hLen; c++) {
      const rawH = tbl.headers[c] ?? "";
      const h = ch[c] ?? "";
      if (!h || BIOVOLUME_BAD_HDR_RE.test(h)) continue;
      if (volCol === -1 && (/\b(?:bio)?volume\b/i.test(h) || (/\bv(?:_?cell)?\b/i.test(h) && /volume/i.test(tbl.caption)))) {
        const u = extractClosedLinearUnit(rawH, 3);
        if (u) {
          volCol = c;
          volUnit = u;
        }
      } else if (saCol === -1 && (/\bsurface\s+area\b/i.test(h) || (/\bsa\b/i.test(h) && /surface\s+area/i.test(tbl.caption)))) {
        const u = extractClosedLinearUnit(rawH, 2);
        if (u) {
          saCol = c;
          saUnit = u;
        }
      }
    }

    if (volCol === -1 || saCol === -1 || !volUnit || volUnit !== saUnit) continue;

    const volSdCol =
      volCol + 1 < hLen && /^(?:sd|s\.?d\.?|std\.?\s*dev\.?)$/i.test(ch[volCol + 1] ?? "")
        ? volCol + 1
        : -1;

    for (const r of tbl.rows) {
      if (r.cells.length !== hLen) continue;
      const label = (r.cells[0] ?? "").trim() || `Row ${r.lineIdx + 1}`;
      if (isStatSummaryRow(label)) continue;
      const vCell = r.cells[volCol] ?? "";
      const saCell = r.cells[saCol] ?? "";
      const vVal = parseNum(vCell);
      const saVal = parseNum(saCell);
      if (!vVal || !saVal) continue;
      let volSd: number | null = extractPmSd(vCell);
      if (volSd === null && volSdCol !== -1) {
        const sdN = parseNum(r.cells[volSdCol] ?? "");
        if (sdN && !sdN.isPercent && sdN.val >= 0) volSd = sdN.val;
      }
      checkBiovolumeIsoperimetricRow({
        startLine: tbl.startLine,
        label,
        rawLine: r.rawLine,
        vVal,
        saVal,
        volSd,
        unit: volUnit,
        seen,
        findings,
      });
    }
  }

  // Path B: Space-delimited PDF tables (e.g. "Group, Genus Cell volume (μm3) Cell surface area (μm2) SA:V ratio")
  const lines = normalizeText(text).split(/\r?\n/);
  const volPhraseRe =
    /(?:cell\s+|mean\s+)?(?:bio)?volume\s*(?:\(|\[|,|\/)?\s*(?:μm|µm|um|mm|cm|dm|nm)\s*(?:\^?\s*3|³)\s*(?:\)|\])?/i;
  const saPhraseRe =
    /(?:cell\s+|mean\s+)?surface\s+area\s*(?:\(|\[|,|\/)?\s*(?:μm|µm|um|mm|cm|dm|nm)\s*(?:\^?\s*2|²)\s*(?:\)|\])?/i;

  for (let i = 0; i < lines.length; i++) {
    const hdrLine = (lines[i] ?? "").trim();
    if (!hdrLine || hdrLine.length > 180 || hdrLine.includes("\t") || hdrLine.includes("|")) {
      continue;
    }
    const volM = hdrLine.match(volPhraseRe);
    const saM = hdrLine.match(saPhraseRe);
    if (!volM || !saM || volM.index === undefined || saM.index === undefined) continue;

    const volUnit = extractClosedLinearUnit(volM[0], 3);
    const saUnit = extractClosedLinearUnit(saM[0], 2);
    if (!volUnit || volUnit !== saUnit) continue;
    if (/(?:10\s*\^|×\s*10|x\s*10|\b(?:bet|pore|specific|log|ln|sqrt)\b)/i.test(hdrLine)) {
      continue;
    }

    const preCtx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
    if (NON_CLOSED_BODY_CTX_RE.test(preCtx)) continue;
    const hasTableCaption = /\btable\s+\d/i.test(preCtx);

    // Check if the next line is a repeated "mean s.d." sub-header
    const nextLine = (lines[i + 1] ?? "").trim();
    const subTokens = nextLine ? nextLine.split(/\s+/).filter(Boolean) : [];
    const isPairedMeanSdSub =
      subTokens.length >= 4 &&
      subTokens.length % 2 === 0 &&
      subTokens.every((tok, idx) =>
        idx % 2 === 0
          ? /^(?:mean|avg\.?|median)$/i.test(tok)
          : /^(?:sd|s\.?d\.?|se|s\.?e\.?|std\.?)$/i.test(tok),
      );

    // Identify metric group positions on the header line
    const extraMetricRe = /\b(?:sa\s*[:/]\s*v(?:\s+ratio)?|s\s*[:/]\s*v(?:\s+ratio)?|esd|diameter|length|width|height|carbon|biomass|mass)\b/gi;
    const groups: Array<{ kind: "vol" | "sa" | "other"; pos: number }> = [
      { kind: "vol", pos: volM.index },
      { kind: "sa", pos: saM.index },
    ];
    for (const em of hdrLine.matchAll(extraMetricRe)) {
      const pos = em.index;
      if (pos === undefined) continue;
      if (
        (pos >= volM.index && pos < volM.index + volM[0].length) ||
        (pos >= saM.index && pos < saM.index + saM[0].length)
      ) {
        continue;
      }
      if (pos > Math.min(volM.index, saM.index)) {
        groups.push({ kind: "other", pos });
      }
    }
    groups.sort((a, b) => a.pos - b.pos);

    let volIdx = -1;
    let volSdIdx = -1;
    let saIdx = -1;
    let expectedNumCols = -1;
    let dataStart = i + 1;

    if (isPairedMeanSdSub) {
      const pairCount = subTokens.length / 2;
      if (groups.length !== pairCount) continue;
      const vGrp = groups.findIndex((g) => g.kind === "vol");
      const sGrp = groups.findIndex((g) => g.kind === "sa");
      if (vGrp === -1 || sGrp === -1) continue;
      volIdx = vGrp * 2;
      volSdIdx = vGrp * 2 + 1;
      saIdx = sGrp * 2;
      expectedNumCols = subTokens.length;
      dataStart = i + 2;
    } else {
      const vGrp = groups.findIndex((g) => g.kind === "vol");
      const sGrp = groups.findIndex((g) => g.kind === "sa");
      if (vGrp === -1 || sGrp === -1) continue;
      volIdx = vGrp;
      saIdx = sGrp;
      expectedNumCols = groups.length;
    }

    const parsedRows: Array<{
      label: string;
      rawLine: string;
      vVal: NumVal;
      saVal: NumVal;
      volSd: number | null;
    }> = [];

    let consecutiveMisses = 0;
    for (let j = dataStart; j < Math.min(lines.length, dataStart + 60); j++) {
      const rl = (lines[j] ?? "").trim();
      if (!rl) break;
      if (/^(?:table\s+\d|fig(?:ure)?\.?\s*\d|chapter\s+\d)/i.test(rl)) break;
      const toks = rl.split(/\s+/).filter(Boolean);
      if (toks.length > 14 && /[.?!]$/.test(rl)) break;

      // Taxonomic / group subheading line without numbers (e.g. "Diatoms", "Haptophytes")
      if (!/\d/.test(rl) && toks.length >= 1 && toks.length <= 4 && !/[.?!:]$/.test(rl)) {
        consecutiveMisses = 0;
        continue;
      }

      if (toks.length < expectedNumCols + 1) {
        consecutiveMisses++;
        if (consecutiveMisses >= 2) break;
        continue;
      }

      const valToks = toks.slice(toks.length - expectedNumCols);
      const labelToks = toks.slice(0, toks.length - expectedNumCols);
      const label = labelToks.join(" ").trim();
      if (!label || !/[A-Za-z]/.test(label) || isStatSummaryRow(label)) {
        consecutiveMisses++;
        if (consecutiveMisses >= 2) break;
        continue;
      }

      const parsedVals = valToks.map((t) => (isNaPlaceholder(t) ? null : parseNum(t)));
      if (!valToks.every((t, idx) => isNaPlaceholder(t) || parsedVals[idx] !== null)) {
        consecutiveMisses++;
        if (consecutiveMisses >= 2) break;
        continue;
      }

      consecutiveMisses = 0;
      const vVal = parsedVals[volIdx] ?? null;
      const saVal = parsedVals[saIdx] ?? null;
      if (!vVal || !saVal) continue;
      const sdVal = volSdIdx !== -1 ? (parsedVals[volSdIdx] ?? null) : null;
      parsedRows.push({
        label,
        rawLine: lines[j] ?? rl,
        vVal,
        saVal,
        volSd: sdVal && !sdVal.isPercent && sdVal.val >= 0 ? sdVal.val : null,
      });
    }

    if (parsedRows.length < (hasTableCaption ? 1 : 2)) continue;
    for (const pr of parsedRows) {
      checkBiovolumeIsoperimetricRow({
        startLine: i,
        label: pr.label,
        rawLine: pr.rawLine,
        vVal: pr.vVal,
        saVal: pr.saVal,
        volSd: pr.volSd,
        unit: volUnit,
        seen,
        findings,
      });
    }
  }

  return findings;
}

export function scanFieldEcologyGenetics(text: string): AdvancedFinding[] {
  if (!text || text.length < 30) return [];
  return [
    ...scanEcoAlphaDiversity(text),
    ...scanEcoBetaPartition(text),
    ...scanEcoPopgenFstats(text),
    ...scanEcoHweGenotypes(text),
    ...scanEcoAmovaClosure(text),
    ...scanEcoQuantgenHeritability(text),
    ...scanEcoPermanovaClosure(text),
    ...scanEcoBiovolumeIsoperimetric(text),
  ];
}
