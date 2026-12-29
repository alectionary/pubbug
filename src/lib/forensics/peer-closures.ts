import type { AdvancedFinding } from "./advanced";
import { parseTablesFromText, type ParsedTextTable } from "./clinical-tables";
import { pFromChi2, pFromR, pFromZ } from "./statcheck";

function decimalsOf(raw: string): number {
  const clean = raw.trim().replace(/[%*†‡§¶]+$/g, "").replace(/^[+\-−–]/, "");
  const expIdx = clean.search(/[eE]/);
  const mantissa = expIdx >= 0 ? clean.slice(0, expIdx) : clean;
  const exp = expIdx >= 0 ? parseInt(clean.slice(expIdx + 1), 10) : 0;
  const dot = mantissa.indexOf(".");
  const dec = dot === -1 ? 0 : mantissa.length - dot - 1;
  return Number.isFinite(exp) ? dec - exp : dec;
}

function halfUlp(raw: string): number {
  const d = decimalsOf(raw);
  if (!Number.isFinite(d) || d < -100 || d > 100) return 0;
  return 0.5 * 10 ** -d;
}

function parsePlainNumber(raw: string): { value: number; half: number; raw: string } | null {
  const s = raw.trim().replace(/[−–]/g, "-").replace(/%$/, "").trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d{1,3})?$/.test(s)) return null;
  const value = Number(s);
  if (!Number.isFinite(value)) return null;
  return { value, half: halfUlp(s), raw: s };
}

function normalizeLabel(s: string): string {
  return s
    .toLowerCase()
    .replace(/[_.‐‑–—-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function invChi2UpperTail(p: number, df: number): number {
  if (!(p > 0 && p < 1) || !(df >= 1)) return Number.NaN;
  let lo = 0;
  let hi = Math.max(df * 4, 20);
  while (pFromChi2(hi, df) > p && hi < 1e7) {
    hi *= 2;
  }
  if (pFromChi2(hi, df) > p) return Number.NaN;
  for (let iter = 0; iter < 80; iter++) {
    const mid = 0.5 * (lo + hi);
    if (pFromChi2(mid, df) > p) lo = mid;
    else hi = mid;
    if (hi - lo <= 1e-11 * Math.max(1, hi)) break;
  }
  return 0.5 * (lo + hi);
}

function bhAdjust(pvals: number[]): number[] {
  const m = pvals.length;
  const order = Array.from({ length: m }, (_, i) => i).toSorted(
    (a, b) => (pvals[a] ?? 0) - (pvals[b] ?? 0),
  );
  const adj = Array.from({ length: m }, () => 1);
  let runningMin = 1;
  for (let rank = m; rank >= 1; rank--) {
    const idx = order[rank - 1] ?? 0;
    const raw = pvals[idx] ?? 1;
    const val = Math.min(1, (raw * m) / rank);
    if (val < runningMin) runningMin = val;
    adj[idx] = runningMin;
  }
  return adj;
}

function holmAdjust(pvals: number[]): number[] {
  const m = pvals.length;
  const order = Array.from({ length: m }, (_, i) => i).toSorted(
    (a, b) => (pvals[a] ?? 0) - (pvals[b] ?? 0),
  );
  const adj = Array.from({ length: m }, () => 1);
  let runningMax = 0;
  for (let rank = 1; rank <= m; rank++) {
    const idx = order[rank - 1] ?? 0;
    const raw = pvals[idx] ?? 1;
    const val = Math.min(1, raw * (m - rank + 1));
    if (val > runningMax) runningMax = val;
    adj[idx] = runningMax;
  }
  return adj;
}

function bonferroniAdjust(pvals: number[]): number[] {
  const m = pvals.length;
  return pvals.map((p) => Math.min(1, p * m));
}

function intervalsOverlap(aLo: number, aHi: number, bLo: number, bHi: number, eps = 1e-9): boolean {
  return aLo <= bHi + eps && bLo <= aHi + eps;
}

// ============================================================================
// 1. Correlation-matrix significance star checker (ianhussey/port)
// ============================================================================

const CORR_NON_PEARSON_RE =
  /\b(?:spearman(?:'s|’s)?|kendall(?:'s|’s)?|tau|rho|partial\s+correlat|semi[-\s]?partial|multilevel|within[-\s]?person|between[-\s]?person|bootstrap(?:ped)?|bonferroni|holm|fdr|benjamini|false\s+discovery|adjusted\s+p|corrected\s+p|polychoric|tetrachoric|polyserial|bayesian|bayes\s+factor|weighted\s+correlat|survey|complex\s+sample)\b|ρ/i;

const CORR_ONE_TAIL_RE =
  /\b(?:one[-\s]?(?:tailed|sided)|1[-\s]?(?:tailed|sided)|directional)\b/i;

const CORR_TABLE_CUE_RE =
  /\b(?:correlat|intercorrelat|pearson|matrix|bivariate|zero[-\s]?order)\b/i;

const CORR_SUMMARY_COL_RE =
  /^(?:m|mean|sd|s\.?d\.?|se|s\.?e\.?|sem|n|alpha|α|omega|ω|ave|cr|min|max|median|iqr|skew\w*|kurt\w*|vif|reliability)$/i;

function parseStarLegend(ctx: string): Map<number, number> | null {
  const map = new Map<number, number>();
  const re = /(\*{1,4})\s*p\s*[<≤]\s*(0?\.\d+)/gi;
  for (const m of ctx.matchAll(re)) {
    const stars = m[1]?.length ?? 0;
    const level = Number(m[2]);
    if (stars >= 1 && stars <= 4 && Number.isFinite(level) && level > 0 && level < 1) {
      map.set(stars, level);
    }
  }
  if (map.size > 0) return map;
  return null;
}

function extractSampleSizeRange(ctx: string): [number, number] | null {
  const rangeMatch = ctx.match(
    /\b[nN]\s*(?:=|ranges?\s+from|ranged\s+from)?\s*(?:=)?\s*(\d[\d,]*)\s*(?:[-–—]|to)\s*(\d[\d,]*)\b/,
  );
  if (rangeMatch?.[1] && rangeMatch[2]) {
    const a = parseInt(rangeMatch[1].replace(/,/g, ""), 10);
    const b = parseInt(rangeMatch[2].replace(/,/g, ""), 10);
    if (a >= 4 && b >= a && b <= 100_000) return [a, b];
  }
  const singleMatches = [...ctx.matchAll(/\b[nN]\s*=\s*(\d[\d,]*)\b/g)];
  if (singleMatches.length === 1 && singleMatches[0]?.[1]) {
    const n = parseInt(singleMatches[0][1].replace(/,/g, ""), 10);
    if (n >= 4 && n <= 100_000) return [n, n];
  }
  return null;
}

export function scanCorrelationStars(text: string): AdvancedFinding[] {
  const tables = parseTablesFromText(text);
  const findings: AdvancedFinding[] = [];

  for (const table of tables) {
    const ctx = [table.caption, table.notes ?? "", table.headers.join(" ")].join(" ");
    if (CORR_NON_PEARSON_RE.test(ctx)) continue;

    const starLegend = parseStarLegend(ctx);
    if (!starLegend) continue;
    const nRange = extractSampleSizeRange(ctx);
    if (!nRange) continue;

    const [nMin, nMax] = nRange;
    const allowOneTail = CORR_ONE_TAIL_RE.test(ctx);

    // Identify numeric correlation columns (skip col 0 labels & M/SD/alpha summary cols)
    const corrCols: number[] = [];
    for (let c = 1; c < table.headers.length; c++) {
      const h = (table.headers[c] ?? "").trim();
      if (CORR_SUMMARY_COL_RE.test(h)) continue;
      corrCols.push(c);
    }
    if (corrCols.length < 2) continue;

    // Verify table looks like a correlation matrix (cue or diagonal 1/dash + starred r values)
    let diagCount = 0;
    let starredCount = 0;
    const cells: Array<{
      rowIdx: number;
      colIdx: number;
      rowLabel: string;
      colLabel: string;
      rawCell: string;
      r: number;
      half: number;
      sig: number;
    }> = [];

    for (let rIdx = 0; rIdx < table.rows.length; rIdx++) {
      const row = table.rows[rIdx] ?? [];
      const rowLabel = (row[0] ?? `Row ${rIdx + 1}`).trim();
      for (let pos = 0; pos < corrCols.length; pos++) {
        const cIdx = corrCols[pos] ?? 0;
        const raw = (row[cIdx] ?? "").trim();
        if (!raw) continue;
        if (/^(?:1(?:\.0+)?|[-–—]+|\(\.?\d+\))$/.test(raw)) {
          if (pos === rIdx) diagCount += 1;
          continue;
        }
        const m = raw.match(/^([+\-−–]?(?:0?\.\d+))(\*{0,4})$/);
        if (!m?.[1]) continue;
        const numStr = m[1].replace(/[−–]/g, "-");
        const val = Number(numStr);
        if (!Number.isFinite(val) || Math.abs(val) >= 1) continue;
        const stars = m[2]?.length ?? 0;
        if (stars > 0) {
          starredCount += 1;
          const level = starLegend.get(stars);
          if (level === undefined) continue;
          cells.push({
            rowIdx: rIdx,
            colIdx: cIdx,
            rowLabel,
            colLabel: (table.headers[cIdx] ?? `Col ${cIdx}`).trim(),
            rawCell: raw,
            r: val,
            half: halfUlp(numStr),
            sig: level,
          });
        } else {
          cells.push({
            rowIdx: rIdx,
            colIdx: cIdx,
            rowLabel,
            colLabel: (table.headers[cIdx] ?? `Col ${cIdx}`).trim(),
            rawCell: raw,
            r: val,
            half: halfUlp(numStr),
            sig: 1,
          });
        }
      }
    }

    if (!CORR_TABLE_CUE_RE.test(ctx) && diagCount < 2) continue;
    if (starredCount < 1 || cells.length < 3) continue;

    const levels = [...new Set(starLegend.values())].toSorted((a, b) => a - b);
    const slack = 1e-9;

    const badCells: Array<{
      cell: (typeof cells)[number];
      pMin: number;
      pMax: number;
      problem: "r too small" | "r too large";
    }> = [];

    for (const cell of cells) {
      const lo = Math.max(-1, cell.r - cell.half);
      const hi = Math.min(1, cell.r + cell.half);
      const smallest = lo <= 0 && hi >= 0 ? 0 : Math.min(Math.abs(lo), Math.abs(hi));
      const largest = Math.max(Math.abs(lo), Math.abs(hi));

      const pMinRaw = largest >= 1 ? 0 : pFromR(largest, nMax - 2);
      const pMaxRaw = pFromR(smallest, nMin - 2);
      if (!Number.isFinite(pMinRaw) || !Number.isFinite(pMaxRaw)) continue;

      const pMin = allowOneTail ? pMinRaw / 2 : pMinRaw;
      const pMax = allowOneTail && cell.sig === 1 ? 1 : pMaxRaw;

      const lowerLevels = levels.filter((l) => l < cell.sig);
      const below = lowerLevels.length > 0 ? Math.max(...lowerLevels) : 0;

      const tooSmall = pMin > cell.sig * (1 + slack);
      const tooLarge = below > 0 && pMax < below * (1 - slack);
      if (tooSmall) {
        badCells.push({ cell, pMin, pMax, problem: "r too small" });
      } else if (tooLarge) {
        badCells.push({ cell, pMin, pMax, problem: "r too large" });
      }
    }

    // Suppress when >20% of cells fail (wrong key, wrong N, adjusted p, Spearman, or partial r)
    if (badCells.length === 0) continue;
    if (badCells.length > 0.2 * cells.length && badCells.length > 1) continue;

    for (const bad of badCells.slice(0, 5)) {
      const sigLabel = bad.cell.sig === 1 ? "not significant" : `p < ${bad.cell.sig}`;
      const nDesc = nMin === nMax ? `n = ${nMin}` : `n = ${nMin}–${nMax}`;
      findings.push({
        id: `peer-corr-stars-${findings.length + 1}`,
        detector: "corr_matrix",
        label: "Correlation significance star contradicts Pearson r and n",
        severity: bad.problem === "r too small" && bad.cell.sig <= 0.05 ? "CRITICAL" : "HIGH",
        excerpt: `${table.id}: ${bad.cell.rowLabel} × ${bad.cell.colLabel} = ${bad.cell.rawCell} (${nDesc})`,
        reported: `${bad.cell.rawCell} (${sigLabel})`,
        computed: `p ∈ [${bad.pMin.toPrecision(3)}, ${bad.pMax.toPrecision(3)}] for ${nDesc}`,
        explanation: `Under a Pearson correlation with ${nDesc}, r = ${bad.cell.r} (±${bad.cell.half}) yields two-tailed p between ${bad.pMin.toPrecision(3)} and ${bad.pMax.toPrecision(3)}, which is incompatible with the reported mark (${sigLabel}; ${bad.problem}) (ianhussey/port star-check).`,
        assumption:
          "Assumes unweighted bivariate Pearson correlation with the stated star legend and sample size.",
      });
    }
  }

  return findings;
}

// ============================================================================
// 2. Multiple-testing adjustment checker (science-audit + stats-sanity)
// ============================================================================

const MT_RAW_COL_RE =
  /^(?:(?:raw|unadjusted|nominal)\s+)?p(?:[\s._-]?value)?$|^p[\s._-]?raw$|^raw[\s._-]?p$|^unadjusted[\s._-]?p$|^p[\s._-]?unadjusted$/i;
const MT_ADJ_COL_RE =
  /^(?:p[\s._-]?adj(?:ust(?:ed)?)?|adj(?:ust(?:ed)?)?[\s._-]?p(?:[\s._-]?val(?:ue)?)?|padj|fdr(?:[\s._-]?(?:adj|adjusted|p|bh))?|bh(?:[\s._-]?(?:p|adj|adjusted))?|q(?:[\s._-]?val(?:ue)?)?|bonferroni(?:[\s._-]?p)?|holm(?:[\s._-]?p)?)$/i;
const MT_BH_CUE_RE = /\b(?:benjamini[\s-]+hochberg|bh|fdr)\b/i;
const MT_BONF_CUE_RE = /\b(?:bonferroni|bonf)\b/i;
const MT_HOLM_CUE_RE = /\b(?:holm(?:[\s-]+bonferroni)?)\b/i;
const MT_STOREY_CUE_RE = /\b(?:storey|pi0|π0|qvalue|q[\s._-]?val(?:ue)?)\b/i;
const MT_SUBSET_EXCLUDE_RE =
  /\b(?:selected|filtered|within\s+each|separately|subset|top\s+\d+|significant\s+only|ihw|weighted|hierarchical|grouped|stratified|independent\s+hypothesis\s+weighting)\b/i;

export function scanMultipleTestingAdjustments(text: string): AdvancedFinding[] {
  const tables = parseTablesFromText(text);
  const findings: AdvancedFinding[] = [];

  for (const table of tables) {
    const rawCols: number[] = [];
    const adjCols: number[] = [];
    for (let c = 0; c < table.headers.length; c++) {
      const h = (table.headers[c] ?? "").trim();
      if (MT_ADJ_COL_RE.test(h)) {
        adjCols.push(c);
      } else if (MT_RAW_COL_RE.test(h)) {
        rawCols.push(c);
      }
    }
    if (rawCols.length !== 1 || adjCols.length !== 1) continue;
    const rawCol = rawCols[0] ?? -1;
    const adjCol = adjCols[0] ?? -1;
    if (rawCol < 0 || adjCol < 0 || rawCol === adjCol) continue;

    const adjHeader = (table.headers[adjCol] ?? "").trim();
    const ctx = [table.caption, table.notes ?? "", table.headers.join(" ")].join(" ");
    const isSubsetCtx = MT_SUBSET_EXCLUDE_RE.test(ctx);

    const parsedRows: Array<{
      rowIdx: number;
      label: string;
      rawStr: string;
      adjStr: string;
      p: number;
      pLo: number;
      pHi: number;
      q: number;
      qLo: number;
      qHi: number;
    }> = [];
    let hasUnparseableNonEmptyRow = false;

    for (let r = 0; r < table.rows.length; r++) {
      const row = table.rows[r] ?? [];
      if (row.every((cell) => !cell.trim())) continue;
      const rawCell = (row[rawCol] ?? "").trim();
      const adjCell = (row[adjCol] ?? "").trim();
      const rp = parsePlainNumber(rawCell);
      const ap = parsePlainNumber(adjCell);
      if (!rp || !ap || rp.value < 0 || rp.value > 1 || ap.value < 0 || ap.value > 1) {
        hasUnparseableNonEmptyRow = true;
        continue;
      }
      const pDelta = rp.raw === "0" || rp.raw === "1" ? 0 : Math.max(rp.half, 2e-14 * rp.value);
      const qDelta = ap.raw === "0" || ap.raw === "1" ? 0 : Math.max(ap.half, 2e-14 * ap.value);
      parsedRows.push({
        rowIdx: r,
        label: (row[0] ?? `Row ${r + 1}`).trim(),
        rawStr: rawCell,
        adjStr: adjCell,
        p: rp.value,
        pLo: Math.max(0, rp.value - pDelta),
        pHi: Math.min(1, rp.value + pDelta),
        q: ap.value,
        qLo: Math.max(0, ap.value - qDelta),
        qHi: Math.min(1, ap.value + qDelta),
      });
    }

    const m = parsedRows.length;
    if (m < 5) continue;

    const pLos = parsedRows.map((r) => r.pLo);
    const pHis = parsedRows.map((r) => r.pHi);
    const bhLo = bhAdjust(pLos);
    const bhHi = bhAdjust(pHis);
    const bonfLo = bonferroniAdjust(pLos);
    const bonfHi = bonferroniAdjust(pHis);
    const holmLo = holmAdjust(pLos);
    const holmHi = holmAdjust(pHis);

    // (a) Bonferroni mislabeled as BH / FDR
    const claimsBh =
      (MT_BH_CUE_RE.test(adjHeader) || MT_BH_CUE_RE.test(ctx)) &&
      !MT_BONF_CUE_RE.test(adjHeader) &&
      !MT_HOLM_CUE_RE.test(adjHeader);
    if (claimsBh && !isSubsetCtx && !hasUnparseableNonEmptyRow && m >= 10) {
      const distinctInteriorBonf = new Set(
        parsedRows.filter((r) => r.p > 0 && m * r.p < 1).map((r) => r.p),
      ).size;
      const allFitBonf = parsedRows.every((r, i) =>
        intervalsOverlap(bonfLo[i] ?? 0, bonfHi[i] ?? 1, r.qLo, r.qHi),
      );
      if (distinctInteriorBonf >= 5 && allFitBonf) {
        let bhFailed = 0;
        const flips: Array<{ label: string; raw: string; adj: string; bhHi: number }> = [];
        for (let i = 0; i < m; i++) {
          const r = parsedRows[i];
          if (!r) continue;
          const bLo = bhLo[i] ?? 0;
          const bHi = bhHi[i] ?? 1;
          if (!intervalsOverlap(bLo, bHi, r.qLo, r.qHi)) bhFailed += 1;
          if ((bHi < 0.05 && r.qLo >= 0.05) || (bLo >= 0.05 && r.qHi < 0.05)) {
            flips.push({ label: r.label, raw: r.rawStr, adj: r.adjStr, bhHi: bHi });
          }
        }
        const ex = flips[0];
        if (bhFailed >= 3 && ex) {
          findings.push({
            id: `peer-mt-bonf-as-bh-${findings.length + 1}`,
            detector: "omics_deg_fdr_closure",
            label: "Bonferroni-adjusted p-values mislabeled as Benjamini-Hochberg / FDR",
            severity: "CRITICAL",
            excerpt: `${table.id}: ${ex.label} (p = ${ex.raw}, ${adjHeader} = ${ex.adj})`,
            reported: `${adjHeader} labeled BH/FDR across m = ${m} rows (${flips.length} decision flip(s) at α = 0.05)`,
            computed: `All ${m} rows match Bonferroni min(1, ${m}·p), while ${bhFailed} fail BH (e.g. ${ex.label}: BH ≤ ${ex.bhHi.toPrecision(4)})`,
            explanation: `Every row in ${table.id} (m = ${m}, ${distinctInteriorBonf} distinct interior m·p values) matches Bonferroni min(1, m·p) within rounding, while ${bhFailed} rows disagree with Benjamini-Hochberg FDR and ${flips.length} cross α = 0.05 (marcusbuffett/science-audit closures_v20).`,
            assumption:
              "Assumes the table contains the complete family of m tests adjusted by Benjamini-Hochberg.",
          });
          continue;
        }
      }
    }

    // (b) Raw unadjusted p copied as p_adj / FDR
    const isStoreyQ = MT_STOREY_CUE_RE.test(adjHeader) || MT_STOREY_CUE_RE.test(ctx);
    if (!isStoreyQ) {
      const distinctInterior = new Set(
        parsedRows.filter((r) => r.p > 0 && r.p < 0.5).map((r) => r.p),
      ).size;
      const allEqualRaw = parsedRows.every((r) =>
        intervalsOverlap(r.pLo, r.pHi, r.qLo, r.qHi),
      );
      const anyStandardMatches =
        parsedRows.every((r, i) => intervalsOverlap(bonfLo[i] ?? 0, bonfHi[i] ?? 1, r.qLo, r.qHi)) ||
        parsedRows.every((r, i) => intervalsOverlap(holmLo[i] ?? 0, holmHi[i] ?? 1, r.qLo, r.qHi)) ||
        parsedRows.every((r, i) => intervalsOverlap(bhLo[i] ?? 0, bhHi[i] ?? 1, r.qLo, r.qHi));
      if (distinctInterior >= 5 && allEqualRaw && !anyStandardMatches) {
        const sample = parsedRows.find((r) => r.p > 0 && r.p < 0.5) ?? parsedRows[0];
        if (!sample) continue;
        findings.push({
          id: `peer-mt-raw-as-adj-${findings.length + 1}`,
          detector: "omics_deg_fdr_closure",
          label: "Unadjusted raw p-values copied into adjusted p / FDR column",
          severity: "CRITICAL",
          excerpt: `${table.id}: ${sample.label} (raw p = ${sample.rawStr}, ${adjHeader} = ${sample.adjStr})`,
          reported: `${adjHeader} equals raw p on all ${m} rows (${distinctInterior} distinct values < 0.5)`,
          computed: `BH/Holm/Bonferroni over m = ${m} tests increases adjusted values above raw p`,
          explanation: `All ${m} rows (${distinctInterior} distinct interior p < 0.5) report ${adjHeader} identical to the raw p-value within rounding, indicating no multiple-testing adjustment was applied (himanshu5trpth/stats-sanity STAT-ADJ-003).`,
          assumption:
            "Excludes Storey π0 q-values and single-test tables; assumes the adjusted column represents a multiple-testing correction over the listed tests.",
        });
        continue;
      }
    }

    // (c) Stated Bonferroni / Holm / BH arithmetic mismatch + decision flip across alpha = 0.05
    if (isSubsetCtx || hasUnparseableNonEmptyRow) continue;
    let statedMethod: "bonferroni" | "holm" | "bh" | null = null;
    if (MT_HOLM_CUE_RE.test(adjHeader) || (MT_HOLM_CUE_RE.test(ctx) && !MT_BH_CUE_RE.test(ctx))) {
      statedMethod = "holm";
    } else if (
      MT_BONF_CUE_RE.test(adjHeader) ||
      (MT_BONF_CUE_RE.test(ctx) && !MT_BH_CUE_RE.test(ctx) && !MT_HOLM_CUE_RE.test(ctx))
    ) {
      statedMethod = "bonferroni";
    } else if (MT_BH_CUE_RE.test(adjHeader) || MT_BH_CUE_RE.test(ctx)) {
      if (!isStoreyQ) statedMethod = "bh";
    }
    if (!statedMethod) continue;

    const expLo =
      statedMethod === "bonferroni" ? bonfLo : statedMethod === "holm" ? holmLo : bhLo;
    const expHi =
      statedMethod === "bonferroni" ? bonfHi : statedMethod === "holm" ? holmHi : bhHi;

    let matchCount = 0;
    const flippedRows: Array<{
      row: (typeof parsedRows)[number];
      eLo: number;
      eHi: number;
    }> = [];
    for (let i = 0; i < m; i++) {
      const r = parsedRows[i];
      if (!r) continue;
      const lo = expLo[i] ?? 0;
      const hi = expHi[i] ?? 1;
      if (intervalsOverlap(lo, hi, r.qLo, r.qHi)) {
        matchCount += 1;
      } else if ((hi < 0.05 && r.qLo >= 0.05) || (lo >= 0.05 && r.qHi < 0.05)) {
        flippedRows.push({ row: r, eLo: lo, eHi: hi });
      }
    }

    const declaredMatch = ctx.match(
      /\b(?:adjusted|corrected|across|for)\s+(?:all\s+)?(\d+)\s+(?:tests?|comparisons?|hypotheses|outcomes|endpoints)\b/i,
    );
    const declaredM = declaredMatch?.[1] ? parseInt(declaredMatch[1], 10) : null;
    const familyVerified =
      (matchCount >= Math.max(4, Math.ceil(0.6 * m))) || declaredM === m;
    if (!familyVerified || flippedRows.length === 0) continue;

    const methodLabel =
      statedMethod === "bonferroni"
        ? "Bonferroni"
        : statedMethod === "holm"
          ? "Holm"
          : "Benjamini-Hochberg";

    for (const flip of flippedRows.slice(0, 3)) {
      findings.push({
        id: `peer-mt-flip-${findings.length + 1}`,
        detector: "omics_deg_fdr_closure",
        label: `${methodLabel} adjusted p-value arithmetic mismatch with α = 0.05 decision flip`,
        severity: "CRITICAL",
        excerpt: `${table.id}: ${flip.row.label} (p = ${flip.row.rawStr}, ${adjHeader} = ${flip.row.adjStr})`,
        reported: `${adjHeader} = ${flip.row.adjStr}`,
        computed: `${methodLabel} (m = ${m}) yields [${flip.eLo.toPrecision(4)}, ${flip.eHi.toPrecision(4)}]`,
        explanation: `With ${matchCount}/${m} sibling rows matching ${methodLabel} (m = ${m}), row "${flip.row.label}" reports ${adjHeader} = ${flip.row.adjStr} whereas recomputed ${methodLabel} lies in [${flip.eLo.toPrecision(4)}, ${flip.eHi.toPrecision(4)}], flipping significance at α = 0.05 (himanshu5trpth/stats-sanity).`,
        assumption:
          "Family completeness verified by majority sibling agreement or explicit test-count declaration.",
      });
    }
  }

  return findings;
}

// ============================================================================
// 3. Paired Wilcoxon signed-rank dual floor (science-audit closures_v20)
// ============================================================================

const WILCOXON_PAIRED_RE =
  /\b(?:paired\s+wilcoxon|wilcoxon\s+(?:matched[-\s]?pairs?\s+|paired\s+)?(?:signed[-\s]?rank|paired))\b/i;
const WILCOXON_TWO_SIDED_RE = /\b(?:two|2)[-\s](?:sided|tailed)\b/i;
const WILCOXON_EXCLUDE_RE =
  /(?:one|1)[-\s](?:sided|tailed)|unpaired|rank[-\s]?sum|mann[-\s]?whitney|monte\s+carlo|permutation|mid[-\s]?p\b|repeated|pooled|multiple\s+(?:measurements|cells)|per\s+(?:mouse|animal|subject|patient|donor)|cells\s+from|measurements\s+from|nested|technical\s+replicates|bootstrap|combined\s+p|adjusted\s+p|corrected\s+p|t[-\s]?test|anova/i;
const WILCOXON_SIZE_RE =
  /\b(?:n\s*=\s*)?(\d+)\s+(?:independent\s+|paired\s+)?(pairs|patients|participants|subjects|donors|animals|mice|cells|individuals|samples)\b/gi;
const WILCOXON_P_RE =
  /\bp\s*([=<≤])\s*((?:\d+\.)?\d+|\.\d+)(?:\s*(?:[×x]\s*10\s*\^?|[eE])\s*([+\-−–]?\d+))?(?![\d.]*\d|\s*[×xEe%])/gi;

function erfcSqrtHalfN(n: number): number {
  return pFromZ(Math.sqrt(n));
}

export function scanPairedWilcoxonDualFloor(text: string): AdvancedFinding[] {
  if (!/wilcoxon/i.test(text)) return [];
  const findings: AdvancedFinding[] = [];
  const paragraphs = text.split(/\n[ \t]*\n/);

  for (const para of paragraphs) {
    if (!/wilcoxon/i.test(para)) continue;
    const flat = para.replace(/\s+/g, " ").replace(/[−–—]/g, "-");
    const panels = flat.split(/(?<=\. )(?=[a-z](?:,[a-z])*[,)] )/i);
    for (const panel of panels) {
      if (!WILCOXON_PAIRED_RE.test(panel)) continue;
      if (!WILCOXON_TWO_SIDED_RE.test(panel)) continue;
      if (WILCOXON_EXCLUDE_RE.test(panel)) continue;

      const sizes = [...panel.matchAll(WILCOXON_SIZE_RE)];
      const nEqCount = (panel.match(/\bn\s*=/gi) ?? []).length;
      if (sizes.length !== 1 || nEqCount > 1) continue;
      const n = parseInt(sizes[0]?.[1] ?? "", 10);
      if (!Number.isInteger(n) || n < 2 || n > 1000) continue;

      const exactFloor = 2 ** (1 - n);
      const normalFloor = erfcSqrtHalfN(n);
      const dualFloor = Math.min(exactFloor, normalFloor);
      if (!(dualFloor > 0)) continue;

      for (const m of panel.matchAll(WILCOXON_P_RE)) {
        const opRaw = m[1] ?? "=";
        const valRaw = m[2] ?? "";
        const expRaw = m[3];
        const exp = expRaw ? parseInt(expRaw.replace(/[−–]/g, "-"), 10) : 0;
        if (Math.abs(exp) > 300) continue;
        const val = Number(valRaw);
        if (!Number.isFinite(val)) continue;
        const upper = (val + (opRaw === "=" ? halfUlp(valRaw) : 0)) * 10 ** exp;
        if (upper < dualFloor || (opRaw === "<" && upper === dualFloor)) {
          findings.push({
            id: `peer-wilcoxon-floor-${findings.length + 1}`,
            detector: "closure_feasibility",
            label: "Paired Wilcoxon signed-rank p-value falls below both exact and normal floors",
            severity: "CRITICAL",
            excerpt: panel.slice(0, 220),
            reported: m[0],
            computed: `Exact floor 2^(1-${n}) = ${exactFloor.toExponential(3)}, normal floor erfc(√(${n}/2)) = ${normalFloor.toExponential(3)}`,
            explanation: `For a two-sided paired Wilcoxon signed-rank test on n = ${n} independent pairs, the minimum attainable p-value is ${exactFloor.toExponential(3)} (exact) and ${normalFloor.toExponential(3)} (asymptotic normal bound). The reported ${m[0]} (upper bound ${upper.toExponential(3)}) falls below both floors (marcusbuffett/science-audit closures_v20).`,
            assumption:
              "Assumes an unadjusted two-sided paired Wilcoxon signed-rank test on n independent pairs.",
          });
        }
      }
    }
  }

  return findings;
}

// ============================================================================
// 4. Cochran's Q reported as I² percentage (science-audit closures_v20)
// ============================================================================

const COCHRAN_I2_RE = /^i\s*(?:\^?\s*2|²)(?:\s*\(?\s*%\s*\)?)?$/i;
const COCHRAN_K_RE =
  /^(?:k|studies|instruments|snps|variants|nsnp|n_?snps?|(?:#|n|no\.?|number\s+of)\s*(?:snps|studies|instruments|variants))$/i;
const COCHRAN_HET_RE =
  /(?:het(?:erogeneity)?\b.*\bp\b|\bp\b.*\bhet(?:erogeneity)?\b|^p[_ .-]?(?:het|q)$|^q[_ .-]?p(?:val)?$)/i;
const COCHRAN_MODEL_RE = /\bIVW\b|inverse[-\s]?variance[-\s]?weighted|meta[-\s]?analys/i;
const COCHRAN_EXCLUDE_RE =
  /egger|meta[-\s]?regression|residual|alternative\s+estimator|multivariable\s+MR/i;

export function scanCochranQAsISquared(text: string): AdvancedFinding[] {
  const tables = parseTablesFromText(text);
  const findings: AdvancedFinding[] = [];

  for (const table of tables) {
    const ctx = [table.caption, table.notes ?? "", table.headers.join(" ")].join(" ");
    if (!COCHRAN_MODEL_RE.test(ctx) || COCHRAN_EXCLUDE_RE.test(ctx)) continue;

    const kCols = table.headers
      .map((h, i) => (COCHRAN_K_RE.test(h.trim()) ? i : -1))
      .filter((i) => i >= 0);
    const pCols = table.headers
      .map((h, i) => (COCHRAN_HET_RE.test(h.trim()) ? i : -1))
      .filter((i) => i >= 0);
    const iCols = table.headers
      .map((h, i) => (COCHRAN_I2_RE.test(h.trim()) ? i : -1))
      .filter((i) => i >= 0);

    if (kCols.length !== 1 || pCols.length !== 1 || iCols.length !== 1) continue;
    const kCol = kCols[0] ?? -1;
    const pCol = pCols[0] ?? -1;
    const iCol = iCols[0] ?? -1;
    const iHeader = table.headers[iCol] ?? "";

    let observedCount = 0;
    const matches: Array<{ row: number; df: number; p: number; reported: number; q: number; expected: number }> = [];

    for (let r = 0; r < table.rows.length; r++) {
      const row = table.rows[r] ?? [];
      const kRaw = (row[kCol] ?? "").trim();
      const pRaw = (row[pCol] ?? "").trim();
      const iRaw = (row[iCol] ?? "").trim();
      if (!kRaw && !pRaw && !iRaw) continue;
      observedCount += 1;

      const kParsed = parsePlainNumber(kRaw);
      const pParsed = parsePlainNumber(pRaw);
      const hasPercent = iRaw.endsWith("%");
      const iParsed = parsePlainNumber(iRaw);
      if (
        !kParsed ||
        !pParsed ||
        !iParsed ||
        kParsed.value < 2 ||
        !Number.isInteger(kParsed.value) ||
        !(pParsed.value > 0 && pParsed.value < 1) ||
        iParsed.value < 0 ||
        !(hasPercent || iHeader.includes("%") || iParsed.value > 1)
      ) {
        continue;
      }

      const df = kParsed.value - 1;
      const q = invChi2UpperTail(pParsed.value, df);
      if (!Number.isFinite(q) || q <= 0) continue;

      const tol = Math.max(1e-6 * q, iParsed.half);
      if (Math.abs(iParsed.value - q) <= tol) {
        const expected = 100 * Math.max(0, 1 - df / q);
        matches.push({
          row: r + 1,
          df,
          p: pParsed.value,
          reported: iParsed.value,
          q,
          expected,
        });
      }
    }

    if (observedCount < 8) continue;
    const divergent = matches.filter(
      (m) => Math.abs(m.expected - m.reported) > 10 || m.reported > 100,
    );
    const ex = divergent[0];
    if (matches.length >= Math.max(8, 0.9 * observedCount) && divergent.length >= 3 && ex) {
      findings.push({
        id: `peer-cochran-i2-${findings.length + 1}`,
        detector: "psych_meta_heterogeneity",
        label: "Cochran's Q statistic printed in I² (%) column",
        severity: "CRITICAL",
        excerpt: `${table.id}: row ${ex.row} reports I² = ${ex.reported} with k = ${ex.df + 1}, p_het = ${ex.p}`,
        reported: `${matches.length}/${observedCount} rows match Cochran's Q in the I² column (${divergent.length} diverge by >10 pp from true I²)`,
        computed: `Row ${ex.row}: Q = ${ex.q.toFixed(2)}, true I² = ${ex.expected.toFixed(1)}% vs reported ${ex.reported}`,
        explanation: `Inverting heterogeneity p-values via χ²(k-1) recovers Cochran's Q matching the reported I² column in ${matches.length} of ${observedCount} rows, while ${divergent.length} rows diverge from true I² = 100·max(0, 1 − (k−1)/Q) by >10 percentage points or exceed 100% (marcusbuffett/science-audit closures_v20).`,
        assumption:
          "Assumes standard IVW/meta-analysis heterogeneity χ²(k − 1) p-values and I² (%) percentage scale.",
      });
    }
  }

  return findings;
}

// ============================================================================
// 5. F1 single-component ceiling (science-audit discovery_flywheel_v18)
// ============================================================================

const F1_SCORE_RE = /^f\s*1(?:\s*score)?$/i;
const F1_COMP_RE = /^(?:precision|ppv|recall|sensitivity|tpr)$/i;
const F1_SCOPE_RE = /\b(?:macro|micro|per\s+class|class\s+wise)\b/gi;
const F1_EXCLUDE_RE =
  /±|\+\/-|\b(?:weighted|median|sd|s\s+d|std|sem|standard\s+deviation|f\s*(?:beta|β|0[\s.]5|2))\b/i;

function parseMetricFraction(cell: string, header: string): { val: number; half: number } | null {
  const parsed = parsePlainNumber(cell);
  if (!parsed || parsed.value < 0 || parsed.value > 100) return null;
  const isPct = cell.includes("%") || header.includes("%") || parsed.value > 1;
  const scale = isPct ? 100 : 1;
  return { val: parsed.value / scale, half: parsed.half / scale };
}

function stripScopeFromMetricHeader(normHeader: string): string {
  return normHeader
    .replace(F1_SCOPE_RE, "")
    .replace(/\baveraged\b/g, "")
    .replace(/[()%]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function scanF1SingleComponentCeiling(text: string): AdvancedFinding[] {
  const tables = parseTablesFromText(text);
  const findings: AdvancedFinding[] = [];

  for (const table of tables) {
    const tableCtx = normalizeLabel([table.caption, table.notes ?? "", table.headers.join(" ")].join(" "));
    if (F1_EXCLUDE_RE.test(tableCtx)) continue;

    const normHeaders = table.headers.map((h) => normalizeLabel(h));
    const scopes = new Set<string>();
    const colScopes = normHeaders.map((h) => (h.match(F1_SCOPE_RE) ?? []).join("|"));
    for (let c = 0; c < normHeaders.length; c++) {
      if (F1_SCORE_RE.test(stripScopeFromMetricHeader(normHeaders[c] ?? ""))) {
        scopes.add(colScopes[c] ?? "");
      }
    }

    for (const scope of scopes) {
      const fCols: number[] = [];
      const compCols: Array<{ idx: number; kind: string }> = [];
      for (let c = 0; c < normHeaders.length; c++) {
        if ((colScopes[c] ?? "") !== scope) continue;
        const metric = stripScopeFromMetricHeader(normHeaders[c] ?? "");
        if (F1_SCORE_RE.test(metric)) fCols.push(c);
        else if (F1_COMP_RE.test(metric)) compCols.push({ idx: c, kind: metric });
      }
      if (fCols.length !== 1 || compCols.length === 0) continue;
      const fCol = fCols[0] ?? -1;
      if (fCol < 0) continue;
      const precCols = compCols.filter((c) => c.kind === "precision" || c.kind === "ppv");
      const recCols = compCols.filter((c) => c.kind !== "precision" && c.kind !== "ppv");

      for (let r = 0; r < table.rows.length; r++) {
        const row = table.rows[r] ?? [];
        if (row.some((v) => F1_EXCLUDE_RE.test(normalizeLabel(v)))) continue;
        // Single-component guard: skip if BOTH precision and recall are present in this row
        const hasPrec = precCols.some(
          (c) => parseMetricFraction(row[c.idx] ?? "", table.headers[c.idx] ?? "") !== null,
        );
        const hasRec = recCols.some(
          (c) => parseMetricFraction(row[c.idx] ?? "", table.headers[c.idx] ?? "") !== null,
        );
        if (hasPrec && hasRec) continue;

        const fVal = parseMetricFraction(row[fCol] ?? "", table.headers[fCol] ?? "");
        if (!fVal) continue;

        for (const comp of compCols) {
          const xVal = parseMetricFraction(row[comp.idx] ?? "", table.headers[comp.idx] ?? "");
          if (!xVal) continue;
          const u = Math.min(1, xVal.val + xVal.half);
          const ceiling = (2 * u) / (1 + u);
          if (fVal.val - fVal.half > ceiling + 0.005) {
            findings.push({
              id: `peer-f1-ceiling-${findings.length + 1}`,
              detector: "ml_metrics",
              label: `Reported F1 exceeds single-component ceiling given ${comp.kind}`,
              severity: "CRITICAL",
              excerpt: `${table.id}: ${(row[0] ?? `Row ${r + 1}`).trim()} — F1 = ${row[fCol]}, ${comp.kind} = ${row[comp.idx]}`,
              reported: `F1 = ${fVal.val.toFixed(4)} with ${comp.kind} = ${xVal.val.toFixed(4)}`,
              computed: `Maximum possible F1 ≤ 2u/(1+u) = ${ceiling.toFixed(4)}`,
              explanation: `Because F1 = 2PR/(P+R) and the missing component is ≤ 1, F1 can never exceed 2u/(1+u) = ${ceiling.toFixed(4)} where u = ${u.toFixed(4)}. Reported F1 (${fVal.val.toFixed(4)} ± ${fVal.half.toFixed(4)}) exceeds this mathematical ceiling (marcusbuffett/science-audit discovery_flywheel_v18).`,
              assumption:
                "Assumes unweighted F1 = 2·Precision·Recall/(Precision+Recall) evaluated on the same sample.",
            });
            break;
          }
        }
      }
    }
  }

  return findings;
}

// ============================================================================
// 6. Complementary binary mean ± SD consistency (discovery_flywheel_v18)
// ============================================================================

const COMPLEMENTARY_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["yes", "no"],
  ["male", "female"],
  ["men", "women"],
  ["present", "absent"],
  ["positive", "negative"],
];

const BINARY_MEAN_SD_RE =
  /^(\d*\.?\d+)\s*%?\s*(±|\+\/-|\()\s*(\d*\.?\d+)\s*%?\s*\)?\s*%?$/;
const BINARY_SD_CTX_RE = /±|\+\/-|\b(?:sd|s\s+d|standard\s+deviation)\b/i;
const BINARY_BAD_SD_RE =
  /\b(?:median|iqr|ci|confidence\s+interval|min\s+max|range|sem|se|standard\s+error)\b|n\s*\(\s*%/i;

function isComplementaryBinaryPair(a: string, b: string): boolean {
  const na = normalizeLabel(a).replace(/[()%]/g, "").trim();
  const nb = normalizeLabel(b).replace(/[()%]/g, "").trim();
  return COMPLEMENTARY_PAIRS.some(
    ([x, y]) => (na === x && nb === y) || (na === y && nb === x),
  );
}

export function scanComplementaryBinarySd(text: string): AdvancedFinding[] {
  const tables = parseTablesFromText(text);
  const findings: AdvancedFinding[] = [];

  for (const table of tables) {
    const baseCtx = normalizeLabel([table.caption, table.notes ?? ""].join(" "));
    for (let r = 0; r + 1 < table.rows.length; r++) {
      const row1 = table.rows[r] ?? [];
      const row2 = table.rows[r + 1] ?? [];
      const l1 = (row1[0] ?? "").trim();
      const l2 = (row2[0] ?? "").trim();
      if (!isComplementaryBinaryPair(l1, l2)) continue;

      const cols = Math.min(row1.length, row2.length);
      for (let c = 1; c < cols; c++) {
        const cell1 = (row1[c] ?? "").trim();
        const cell2 = (row2[c] ?? "").trim();
        const m1Match = cell1.match(BINARY_MEAN_SD_RE);
        const m2Match = cell2.match(BINARY_MEAN_SD_RE);
        if (!m1Match?.[1] || !m1Match[2] || !m1Match[3] || !m2Match?.[1] || !m2Match[2] || !m2Match[3]) {
          continue;
        }
        const colCtx = normalizeLabel(`${baseCtx} ${table.headers[c] ?? ""}`);
        const usesPlusMinus = m1Match[2] !== "(" && m2Match[2] !== "(";
        if (!usesPlusMinus && !BINARY_SD_CTX_RE.test(colCtx)) continue;
        if (BINARY_BAD_SD_RE.test(colCtx)) continue;

        const pM1 = parsePlainNumber(m1Match[1]);
        const pS1 = parsePlainNumber(m1Match[3]);
        const pM2 = parsePlainNumber(m2Match[1]);
        const pS2 = parsePlainNumber(m2Match[3]);
        if (!pM1 || !pS1 || !pM2 || !pS2) continue;

        const scale =
          Math.max(pM1.value, pM2.value) > 1 || cell1.includes("%") || cell2.includes("%")
            ? 100
            : 1;
        if (Math.abs(pM1.value + pM2.value - scale) > 0.01 * scale + 1e-12) continue;
        if (Math.max(pM1.value, pM2.value, pS1.value, pS2.value) > scale) continue;

        const diff = Math.abs(pS1.value - pS2.value);
        const minThresh = Math.max(
          6 * Math.max(pS1.half, pS2.half),
          0.15 * Math.max(pS1.value, pS2.value),
        );
        if (diff > minThresh && diff + 1e-12 >= 0.005 * scale) {
          findings.push({
            id: `peer-binary-sd-${findings.length + 1}`,
            detector: "closure_feasibility",
            label: "Complementary binary categories report unequal standard deviations",
            severity: "HIGH",
            excerpt: `${table.id} (${table.headers[c] ?? `Col ${c}`}): ${l1} = ${cell1} vs. ${l2} = ${cell2}`,
            reported: `${l1} SD = ${pS1.value}, ${l2} SD = ${pS2.value}`,
            computed: `SD(1 − X) = SD(X), so |SD₁ − SD₂| must be ≤ rounding error`,
            explanation: `For complementary binary proportions summing to ${scale === 100 ? "100%" : "1.0"} (${pM1.value} + ${pM2.value}), SD(${l1}) must equal SD(${l2}) identically because Var(c − X) = Var(X). Reported SDs differ by ${diff.toPrecision(4)} (marcusbuffett/science-audit discovery_flywheel_v18).`,
            assumption:
              "Assumes the two adjacent rows represent complementary categories of the same binary variable measured as mean ± SD across the same sample.",
          });
        }
      }
    }
  }

  return findings;
}

// ============================================================================
// 7. Prose cohort exclusion cascade (Aperivue/medsci-skills)
// ============================================================================

const COHORT_N = String.raw`(\d{1,3}(?:,\d{3})+|\d+)(?![\d,]*\d|\.\d|\s*%|[-\u2010-\u2015/]\d)`;
const COHORT_PEOPLE =
  String.raw`(?:participants?|patients?|subjects?|individuals?|persons?|people|adults?|children|women|men|respondents?)`;
const COHORT_OTHER_UNITS =
  String.raw`(?:eyes?|lesions?|nodules?|images?|scans?|exam(?:ination)?s?|samples?|specimens?|records?|reports?|visits?|admissions?|hospitali[sz]ations?|episodes?|events?|cases?|EEGs?|ECGs?|CTs?|MRIs?|studies|articles?|citations?|knees?|hips?|breasts?|births?|pregnancies|deliveries|tumou?rs?|procedures?|encounters?)`;
const COHORT_UNIT_RE = new RegExp(`\\b(?:(${COHORT_PEOPLE})|(${COHORT_OTHER_UNITS}))\\b`, "i");
const COHORT_REASON =
  String.raw`(?:for|because|due\s+to|owing\s+to|as|since|with|without|who|whose|that|had|did|lacking|missing|having|declined|refused|withdrew|lost|aged|younger|older|under|not)\b`;

const COHORT_START_RE = new RegExp(
  String.raw`\b(?:of|among|from)\s+(?:the\s+|an?\s+|all\s+|these\s+)?(?:(?:initial|total|remaining)\s+(?:of\s+)?)?${COHORT_N}(?=\s+[^.;]*?\b(?:${COHORT_PEOPLE}|${COHORT_OTHER_UNITS})\b)` +
    String.raw`|(?<![\w.,])${COHORT_N}\s+(?:[A-Za-z][\w-]*\s+){0,4}?(?:${COHORT_PEOPLE}|${COHORT_OTHER_UNITS})\s+(?:[A-Za-z][\w-]*\s+){0,6}?(?:were|was)\s+(?:initially\s+|consecutively\s+|retrospectively\s+)?(?:screened|assessed|identified|enrolled|eligible|recruited|reviewed|included)\b` +
    String.raw`|\bwe\s+(?:\w+ly\s+)?(?:screened|identified|enrolled|recruited|reviewed)\s+(?:a\s+total\s+of\s+)?${COHORT_N}(?=\s+(?:[A-Za-z][\w-]*\s+){0,4}?(?:${COHORT_PEOPLE}|${COHORT_OTHER_UNITS})\b)`,
  "gi",
);

const COHORT_HEAD_RE = new RegExp(
  String.raw`${COHORT_N}\s+(?:(?:[A-Za-z][\w-]*\s+){0,3})?(?:(?:were|was)\s+)?(?:\w+ly\s+|first\s+|then\s+|also\s+)?(?:excluded|removed)\b` +
    String.raw`|${COHORT_N}\s+(?:[A-Za-z][\w-]*\s+){0,3}?(?:did\s+not|had|could\s+not|lacked)\s[^.;:,\d]{1,80}?\band\s+(?:were|was)\s+(?:excluded|removed)\b` +
    String.raw`|\b(?:excluded|excluding|removed|removing|exclusion\s+of|removal\s+of)\s+${COHORT_N}(?=\s+[A-Za-z])`,
  "gi",
);

const COHORT_ITEM_RE = new RegExp(
  String.raw`(?:[,;:]\s*(?:and\s+)?|\band\s+)(?:(?:then|finally|an?|another|further|additional|the\s+other)\s+){0,3}${COHORT_N}\s+(?:(?:more|other|others|further|additional)\s+)?(?:(?:${COHORT_PEOPLE}|${COHORT_OTHER_UNITS})\s+)?(?:(?:were|was)\s+(?:\w+\s+)?(?:excluded|removed)\s+)?${COHORT_REASON}`,
  "gi",
);

const COHORT_FILL =
  String.raw`(?:(?:us|with|an?|the|of|by|total|final|full|overall|only|just|analy(?:tic|tical|sis|ses)|study|sample|cohort|population|dataset|set|size|number|remaining|eligible|therefore|then|thus|finally|comprised|comprising|included|including|consisted|consisting|was|were|is|contained|totall?ed)\s+)`;
const COHORT_KEPT = String.raw`(?:were|was)\s+(?:finally\s+|ultimately\s+)?(?:included|retained|analy[sz]ed)\b`;

const COHORT_FINAL_RE = new RegExp(
  String.raw`\b(?:leaving|yielding|resulting\s+in|resulted\s+in)\s+${COHORT_FILL}{0,7}?${COHORT_N}` +
    String.raw`|\bfinal\s+(?:(?!\d|exclu|remov)[\w-]+\s+){0,3}?(?:sample|cohort|population|dataset|set|analysis)\s+${COHORT_FILL}{0,5}?${COHORT_N}` +
    String.raw`|\bremaining\s+${COHORT_N}` +
    String.raw`|\b(?:finally|ultimately|overall|thus|therefore|in\s+total),?\s+${COHORT_N}\s+(?:(?!\d|exclu|remov)[\w-]+\s+){1,6}?${COHORT_KEPT}` +
    String.raw`|${COHORT_N}\s+(?:(?!\d|exclu|remov|(?:with|in|who|from|of|for|without)\b)[\w-]+\s+){0,2}?(?:${COHORT_PEOPLE}|${COHORT_OTHER_UNITS})\s+${COHORT_KEPT}` +
    String.raw`|${COHORT_N}\s+(?:${COHORT_PEOPLE}|${COHORT_OTHER_UNITS})\s+(?:comprised|constituted|formed|made\s+up)\s+(?:the|our)\s+final\s+(?:(?:study|analytic|patient)\s+)?(?:cohort|sample|population|dataset)\b`,
  "i",
);

const COHORT_COMPLETE_CASE_RE =
  /\b(?:of|among|from)\s+(\d[\d,]{1,})\b[\s\S]{0,80}?\b(\d[\d,]*)\s*(?:had|were|with)?\s*(?:missing|incomplete|excluded|without)\b[\s\S]{0,80}?\b(?:leaving|remaining|resulting\s+in|yielded?|left|final(?:ly)?|analyti\w+|included)\D{0,25}(\d[\d,]{1,})\b/gi;

const COHORT_NOT_A_COUNT_RE =
  /(?:[<>=\u2264\u2265\u00b1~]|\b(?:than|least|most|aged?|under|over|below|above|score|grade|stage|type|phase|version|day|week|month|table|figure|fig\.))\s*\d[\d,.]*|\d[\d,.]*(?:\s*(?:-|\u2013|to|or|and)\s*\d[\d,.]*)?[\s-]*(?:%|years?|yrs?|y\b|months?|weeks?|days?|hours?|h\b|min(?:utes?)?\b|seconds?|mm|cm|kg|mg|ml|g\b|points?)|\d+\.\d+|\[[^\]]*\]|(?<![\d,])(?:19|20)\d\d\s*(?:-|\u2013|to|and|through)\s*(?:19|20)?\d\d(?!\d|,\d)|\b(?:in|since|before|after|between|until|by|from|January|February|March|April|May|June|July|August|September|October|November|December)\s+(?:19|20)\d\d(?!\d|,\d)|\b[A-Za-z]+-?\d+\w*/gi;

const COHORT_OVERLAP_RE =
  /\bboth\b(?!\s[^,.;()]*\band\b|\s+(?:the\s+)?(?:arms|groups|cohorts|sexes|readers|cent(?:er|re)s|sites)\b)|\boverlap\w*|\bmore\s+than\s+one\b|\bmutually\s+exclusive\b|\b(?:several|multiple|two\s+or\s+more)\s+(?:exclusion\s+)?(?:criteri|reason)/i;

const COHORT_UNCOUNTED_RE =
  /\b(?:we|then|further|and)\s+(?:select|restrict|limit)(?:ed)?\b|\b(?:was|were)\s+(?:then\s+|further\s+)?(?:selected|restricted|limited)\b|\blistwise\b|\bdozens?\b|\bothers?\b|\bthose\s+(?:with|without|who|whose|aged|lacking|missing)\b[^.;,]*?\b(?:were|was)\s+(?:eligible|included|considered)\b/i;

const COHORT_STOP_RE =
  /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty)\s+(?:other|others|more|further|additional|were|was|withdrew|declined|refused|died|due|participants?|patients?|subjects?|individuals?)\b|\b(?:respectively|overlap\w*|more\s+than\s+one|multiple|several|some|mutually|match(?:ed|ing)|random\w*|sampled|added|adding|re-?included|reinstat\w*|propensity)\b/i;

const COHORT_PART_RE =
  /\b(?:training|validation|derivation|development|test(?:ing)?|discovery|intervention|control|treatment|placebo|comparison|exposed|unexposed)\s+(?:cohort|set|group|arm|sample|dataset|population)s?\b|\bfor\s+(?:model\s+)?(?:training|validation|testing|derivation|development)\b|\b(?:in\s+each|per)\s+(?:\w+\s+)?(?:group|arm|cohort|set)\b/i;

const COHORT_OTHER_DATA_RE =
  /\b(?:external(?:ly)?|independent|separate|second|third|another|other|replication|validation)\s+(?:(?!\d)[\w-]+\s+){0,2}?(?:data\s?(?:set|base)s?|cohorts?|registr(?:y|ies)|hospitals?|cent(?:er|re)s?|institutions?|sites?|populations?|samples?)\b/i;

const COHORT_SIDE_RE =
  /\b(?:sensitivity|secondary|exploratory|post[-\s]hoc|sub-?(?:study|group|set|analysis|sample)|per[-\s]protocol)\b/i;

function cohortUnitOf(s: string): string | null {
  const m = s.match(COHORT_UNIT_RE);
  if (!m) return null;
  if (m[1]) return "people";
  return (m[2] ?? "").toLowerCase().replace(/s$/, "");
}

function parseIntComma(s: string): number {
  return parseInt(s.replace(/,/g, ""), 10);
}

function firstCaptureGroup(m: RegExpMatchArray): { value: number; start: number; end: number } | null {
  for (let g = 1; g < m.length; g++) {
    const val = m[g];
    if (val !== undefined) {
      const idx = (m.index ?? 0) + (m[0]?.indexOf(val) ?? 0);
      return { value: parseIntComma(val), start: idx, end: idx + val.length };
    }
  }
  return null;
}

function cohortRemainderIsSplit(after: string, expected: number, finalVal: number): boolean {
  const cleaned = after
    .replace(/\s+/g, " ")
    .replace(COHORT_NOT_A_COUNT_RE, (s) => s.replace(/\d/g, "_"));
  const diff = expected - finalVal;
  for (const m of cleaned.matchAll(/(?<![\w,.])(\d[\d,]*)(?![\w])/g)) {
    const v = parseIntComma(m[1] ?? "0");
    if (v === expected) return true;
    if (v > 0 && v === diff) {
      const rest = cleaned.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 50);
      if (!/^\s*(?:deaths?|died|events?|recurrences?|complications?|dropouts?|withdr)/i.test(rest)) {
        return true;
      }
    }
  }
  return false;
}

export function scanProseCohortExclusionCascade(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const paragraphs = text.split(/\n[ \t]*\n/);

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed || trimmed.startsWith("|") || trimmed.includes("\t")) continue;
    if (!/exclu|remov|missing|incomplete/i.test(trimmed)) continue;
    if ((trimmed.match(/\d+/g)?.length ?? 0) > 200 || /\d{12}/.test(trimmed)) continue;

    const raw = trimmed.replace(/\s+/g, " ");
    let flat = raw;
    for (let pass = 0; pass < 2; pass++) {
      flat = flat.replace(/\([^()]*\)/g, (m) => " ".repeat(m.length));
    }
    flat = flat.replace(COHORT_NOT_A_COUNT_RE, (m) => m.replace(/\d/g, "_"));

    const foundFlowSpans: Array<{ start: number; final: number; lo: number; hi: number }> = [];

    // (a) Exclusion flow cascades: start - sum(excluded) == final
    if (/exclu|remov/i.test(flat)) {
      let done = 0;
      for (const head of flat.matchAll(COHORT_HEAD_RE)) {
        const hStart = head.index ?? 0;
        const hEnd = hStart + head[0].length;
        if (hStart < done) continue;

        const searchLo = Math.max(done, hStart - 1500);
        const starts = [...flat.slice(searchLo, hStart).matchAll(COHORT_START_RE)];
        if (starts.length === 0) continue;
        const smLocal = starts[starts.length - 1];
        if (!smLocal) continue;
        const smStart = searchLo + (smLocal.index ?? 0);
        const startCap = firstCaptureGroup(smLocal);
        if (!startCap) continue;
        const startVal = startCap.value;
        const startEnd = searchLo + startCap.end;

        const tailSlice = flat.slice(hEnd, Math.min(flat.length, hEnd + 1500));
        const fmLocal = tailSlice.match(COHORT_FINAL_RE);
        if (!fmLocal || fmLocal.index === undefined) continue;
        const fmStart = hEnd + fmLocal.index;
        const finalCap = firstCaptureGroup(fmLocal);
        if (!finalCap) continue;
        const finalVal = finalCap.value;
        const finalStart = hEnd + finalCap.start;
        const finalEnd = hEnd + finalCap.end;

        // Collect exclusion items between head and final
        const items = new Map<number, { value: number; end: number; hasVerb: boolean }>();
        for (const hm of flat.slice(hStart, finalStart).matchAll(COHORT_HEAD_RE)) {
          const cap = firstCaptureGroup(hm);
          if (cap) items.set(hStart + cap.start, { value: cap.value, end: hStart + cap.end, hasVerb: true });
        }
        for (const im of flat.slice(hEnd, finalStart).matchAll(COHORT_ITEM_RE)) {
          const cap = firstCaptureGroup(im);
          if (cap && !items.has(hEnd + cap.start)) {
            items.set(hEnd + cap.start, { value: cap.value, end: hEnd + cap.end, hasVerb: false });
          }
        }
        const order = [...items.keys()].toSorted((a, b) => a - b);
        if (order.length === 0) continue;

        // Remove colon / "including" exact sub-breakdowns
        const subParts = new Set<number>();
        const vals0 = order.map((k) => items.get(k)?.value ?? 0);
        for (let i = 0; i < order.length; i++) {
          for (let j = i + 3; j <= order.length; j++) {
            const kI = order[i];
            const kNext = order[i + 1];
            const itemI = kI !== undefined ? items.get(kI) : undefined;
            if (kI === undefined || kNext === undefined || !itemI) continue;
            const between = flat.slice(itemI.end, kNext);
            const subSum = vals0.slice(i + 1, j).reduce((a, b) => a + b, 0);
            const noChildVerbs = order.slice(i + 1, j).every((k) => !(items.get(k)?.hasVerb ?? false));
            if (!subParts.has(kI) && /(?::|\bincluding\b)/i.test(between) && subSum === vals0[i] && noChildVerbs) {
              for (let t = i + 1; t < j; t++) {
                const kt = order[t];
                if (kt !== undefined) subParts.add(kt);
              }
              break;
            }
          }
        }
        const activeOrder = order.filter((k) => !subParts.has(k));
        const excludedVals = activeOrder.map((k) => items.get(k)?.value ?? 0);
        if (excludedVals.length === 0) continue;

        const region = flat.slice(startEnd, finalStart);
        const sentEndRel = flat.slice(finalEnd).search(/[.;]\s|$/);
        const sentEnd = finalEnd + (sentEndRel >= 0 ? sentEndRel : 0);
        const seen = raw.slice(startEnd, Math.min(raw.length, sentEnd + 250));
        if (
          COHORT_STOP_RE.test(region) ||
          COHORT_UNCOUNTED_RE.test(region) ||
          COHORT_OVERLAP_RE.test(seen) ||
          COHORT_PART_RE.test(flat.slice(Math.max(0, finalStart - 40), sentEnd)) ||
          COHORT_SIDE_RE.test(flat.slice(activeOrder[activeOrder.length - 1] ?? startEnd, sentEnd)) ||
          COHORT_OTHER_DATA_RE.test(flat.slice(activeOrder[0] ?? startEnd, sentEnd))
        ) {
          continue;
        }

        // Check every integer between startEnd and finalStart is either an exclusion item or running balance
        let unexplainedInt = false;
        for (const nm of region.matchAll(/(?<![\d,])(\d[\d,]*)(?![\d,])/g)) {
          const pos = startEnd + (nm.index ?? 0);
          if (subParts.has(pos) || items.has(pos)) continue;
          const v = parseIntComma(nm[1] ?? "0");
          const soFar = activeOrder
            .filter((k) => k < pos)
            .reduce((s, k) => s + (items.get(k)?.value ?? 0), 0);
          const lastExPos = activeOrder[activeOrder.length - 1] ?? 0;
          if (!soFar || v !== startVal - soFar || pos > lastExPos) {
            unexplainedInt = true;
            break;
          }
        }
        if (unexplainedInt) continue;

        // Unit consistency check between start and final
        const startUnit = cohortUnitOf(flat.slice(startEnd, hEnd));
        const finalUnit = cohortUnitOf(flat.slice(finalEnd, Math.min(sentEnd, finalEnd + 50)));
        if (startUnit && finalUnit && startUnit !== finalUnit) continue;

        const totalExcl = excludedVals.reduce((a, b) => a + b, 0);
        const expected = startVal - totalExcl;
        if (expected <= 0 || finalVal >= startVal) continue;

        foundFlowSpans.push({ start: startVal, final: finalVal, lo: smStart, hi: fmStart + fmLocal[0].length });
        done = hEnd;

        if (finalVal !== expected) {
          if (cohortRemainderIsSplit(raw.slice(finalEnd, finalEnd + 300), expected, finalVal)) {
            continue;
          }
          findings.push({
            id: `peer-cohort-cascade-${findings.length + 1}`,
            detector: "trial_consort_prisma",
            label: "Prose cohort exclusion cascade does not balance",
            severity: "HIGH",
            excerpt: raw.slice(smStart, Math.min(raw.length, finalEnd + 40)).slice(0, 220),
            reported: `Final analytic count = ${finalVal.toLocaleString()}`,
            computed: `${startVal.toLocaleString()} − (${excludedVals.map((v) => v.toLocaleString()).join(" + ")}) = ${expected.toLocaleString()}`,
            explanation: `Subtracting the stated exclusions (${excludedVals.join(" + ")} = ${totalExcl.toLocaleString()}) from the starting cohort (${startVal.toLocaleString()}) yields ${expected.toLocaleString()}, which disagrees with the stated final count of ${finalVal.toLocaleString()} (Aperivue/medsci-skills CASCADE_SUM).`,
            assumption:
              "Assumes mutually exclusive sequential exclusions within the same cohort and counting unit.",
          });
        }
      }
    }

    // (b) Complete-case arithmetic: total - missing == complete
    for (const m of raw.matchAll(COHORT_COMPLETE_CASE_RE)) {
      if (!m[1] || !m[2] || !m[3]) continue;
      const total = parseIntComma(m[1]);
      const missing = parseIntComma(m[2]);
      const complete = parseIntComma(m[3]);
      if (!(total > 0 && missing > 0 && missing < total && complete > 0 && complete < total)) {
        continue;
      }
      const mStart = m.index ?? 0;
      const mEnd = mStart + m[0].length;
      if (
        foundFlowSpans.some(
          (f) => f.start === total && f.final === complete && f.lo < mEnd && mStart < f.hi,
        )
      ) {
        continue;
      }
      const spanText = m[0];
      const strippedBetween = spanText
        .replace(m[1], "")
        .replace(m[2], "")
        .replace(m[3], "")
        .replace(/\([^()]*\)/g, "")
        .replace(COHORT_NOT_A_COUNT_RE, "");
      if (/\d/.test(strippedBetween)) continue;
      if (
        COHORT_UNCOUNTED_RE.test(spanText) ||
        COHORT_OVERLAP_RE.test(spanText) ||
        COHORT_STOP_RE.test(spanText) ||
        COHORT_SIDE_RE.test(spanText) ||
        COHORT_OTHER_DATA_RE.test(spanText)
      ) {
        continue;
      }
      const after = raw.slice(mEnd, mEnd + 200);
      const afterSent = after.split(/[.;]\s/)[0] ?? "";
      if (COHORT_PART_RE.test(afterSent) || COHORT_SIDE_RE.test(afterSent)) continue;

      const uStart = cohortUnitOf(spanText.slice(0, Math.min(spanText.length, 60)));
      const uEnd = cohortUnitOf(afterSent.slice(0, 40));
      if (uStart && uEnd && uStart !== uEnd) continue;

      const expected = total - missing;
      if (Math.abs(expected - complete) >= 1) {
        if (cohortRemainderIsSplit(after, expected, complete)) continue;
        findings.push({
          id: `peer-cohort-complete-${findings.length + 1}`,
          detector: "trial_consort_prisma",
          label: "Complete-case cohort subtraction does not balance",
          severity: "HIGH",
          excerpt: spanText.slice(0, 220),
          reported: `${complete.toLocaleString()} remaining/complete`,
          computed: `${total.toLocaleString()} − ${missing.toLocaleString()} = ${expected.toLocaleString()}`,
          explanation: `Subtracting ${missing.toLocaleString()} missing/excluded from ${total.toLocaleString()} yields ${expected.toLocaleString()}, whereas the text states ${complete.toLocaleString()} (Aperivue/medsci-skills CASCADE_SUM).`,
          assumption:
            "Assumes a single-step subtraction from total to complete-case sample with no unmentioned intermediate exclusions.",
        });
      }
    }
  }

  return findings;
}

// ============================================================================
// 8. Absolute hematology subset conservation (science-audit closures_v20)
// ============================================================================

const HEM_LABEL_RE =
  /^(wbc|white\s+blood\s+cells?|leu[ck]ocytes?|neut(?:ro(?:phils?)?)?|lymph(?:ocytes?)?|mono(?:cytes?)?|eos(?:inophils?)?|baso(?:phils?)?|cd[348]\+?|total\s+t)(?=$|[\s([/,#])/i;
const HEM_EXCLUDE_RE =
  /%|percent|fraction|ratio|frequency|proportion|\bgating\b/i;

function classifyBloodLabel(label: string): { kind: string; unit: string } | null {
  const s = label.trim();
  const m = s.match(HEM_LABEL_RE);
  if (!m?.[1] || HEM_EXCLUDE_RE.test(s)) return null;
  let kind = m[1].toLowerCase().replace(/\+$/, "").slice(0, 3);
  if (kind === "whi" || kind === "leu") kind = "wbc";
  if (kind === "tot") kind = "cd3";

  const tail = s
    .slice(m[0].length)
    .toLowerCase()
    .replace(/[μµ]/g, "u")
    .replace(/\s+/g, "")
    .replace(/t-?cells?|cells?|counts?|absolute|numbers?|[#(),[\]]/g, "");
  let unit = "";
  if (tail === "/ul" || tail === "/mm3" || tail === "/mm³") {
    unit = "ul";
  } else if (
    tail === "10^9/l" ||
    tail === "109/l" ||
    tail === "10⁹/l" ||
    tail === "x10^9/l" ||
    tail === "×10^9/l" ||
    tail === "10^3/ul" ||
    tail === "x10^3/ul" ||
    tail === "×10^3/ul"
  ) {
    unit = "k";
  } else if (tail === "") {
    unit = "";
  } else {
    return null;
  }
  return { kind, unit };
}

function inferContextBloodUnit(ctx: string): string {
  const norm = ctx.toLowerCase().replace(/[μµ]/g, "u").replace(/\s+/g, "");
  if (/(?:\/ul|\/mm3|\/mm³)/.test(norm)) return "ul";
  if (/(?:10\^?9\/l|10⁹\/l|10\^?3\/ul|10³\/ul)/.test(norm)) return "k";
  return "";
}

function parseLeadingAbsoluteVal(cell: string): number | null {
  const s = cell.trim();
  if (!s || HEM_EXCLUDE_RE.test(s)) return null;
  const m = s.match(/^(\d+(?:\.\d+)?)(?:\s*(?:±|\+\/-|\(|\[|$))/);
  if (!m?.[1]) return null;
  const v = Number(m[1]);
  return Number.isFinite(v) && v >= 0 ? v : null;
}

export function scanAbsoluteHematologyConservation(text: string): AdvancedFinding[] {
  const tables = parseTablesFromText(text);
  const findings: AdvancedFinding[] = [];

  for (const table of tables) {
    const ctx = [table.caption, table.notes ?? ""].join(" ");
    const ctxUnit = inferContextBloodUnit(ctx);

    // Orientation A: rows are cell populations (col 0 = label), columns >= 1 are cohorts/samples
    const rowMap = new Map<string, { rowIdx: number; label: string; unit: string }>();
    const rowCounts = new Map<string, number>();
    for (let r = 0; r < table.rows.length; r++) {
      const label = (table.rows[r]?.[0] ?? "").trim();
      const cls = classifyBloodLabel(label);
      if (!cls) continue;
      rowCounts.set(cls.kind, (rowCounts.get(cls.kind) ?? 0) + 1);
      rowMap.set(cls.kind, { rowIdx: r, label, unit: cls.unit || ctxUnit });
    }

    const checkGroup = (
      parent: "wbc" | "cd3",
      children: string[],
      getVal: (kind: string, idx: number) => number | null,
      getUnit: (kind: string) => string,
      hasUnique: (kind: string) => boolean,
      numSlots: number,
      slotLabel: (idx: number) => string,
    ) => {
      if (!hasUnique(parent)) return;
      const effectiveChildren = [...children];
      if (
        parent === "wbc" &&
        !hasUnique("lym") &&
        !hasUnique("cd3") &&
        hasUnique("neu") &&
        hasUnique("mon")
      ) {
        effectiveChildren.push("cd4", "cd8");
      }
      const members = effectiveChildren.filter((k) => hasUnique(k));
      if (members.length === 0) return;

      const parentUnit = getUnit(parent);
      for (let s = 0; s < numSlots; s++) {
        const total = getVal(parent, s);
        if (total === null || total <= 0) continue;
        if (!parentUnit && total < 100) continue;

        let sum = 0;
        const parts: Array<[string, number]> = [];
        let allValid = true;
        for (const k of members) {
          const v = getVal(k, s);
          if (v === null) {
            allValid = false;
            break;
          }
          if (!parentUnit && !Number.isInteger(v)) {
            allValid = false;
            break;
          }
          sum += v;
          parts.push([k, v]);
        }
        if (!allValid || parts.length === 0) continue;
        if (sum > 1.05 * total) {
          findings.push({
            id: `peer-hem-cons-${findings.length + 1}`,
            detector: "clinical_physio_metabolic",
            label: `Absolute ${parent.toUpperCase()} subset counts exceed total ${parent.toUpperCase()}`,
            severity: "CRITICAL",
            excerpt: `${table.id} (${slotLabel(s)}): ${parent.toUpperCase()} = ${total}, subsets = ${parts.map(([k, v]) => `${k}:${v}`).join(", ")}`,
            reported: `Sum of subsets = ${sum.toPrecision(5)} vs. ${parent.toUpperCase()} = ${total}`,
            computed: `Subset sum must be ≤ ${parent.toUpperCase()} (${(1.05 * total).toPrecision(5)} with 5% tolerance)`,
            explanation: `Absolute blood-cell subsets (${parts.map(([k, v]) => `${k} = ${v}`).join(" + ")} = ${sum.toPrecision(5)}) exceed the total ${parent.toUpperCase()} count (${total}) by ${(((sum - total) / total) * 100).toFixed(1)}% in ${slotLabel(s)} (marcusbuffett/science-audit closures_v20).`,
            assumption:
              "Assumes mutually exclusive absolute cell counts reported in the same concentration unit.",
          });
        }
      }
    };

    const maxCols = Math.max(table.headers.length, ...table.rows.map((r) => r.length));
    if (maxCols >= 2) {
      checkGroup(
        "wbc",
        ["neu", "lym", "mon", "eos", "bas"],
        (k, c) => {
          const entry = rowMap.get(k);
          return entry ? parseLeadingAbsoluteVal(table.rows[entry.rowIdx]?.[c + 1] ?? "") : null;
        },
        (k) => rowMap.get(k)?.unit ?? "",
        (k) => rowCounts.get(k) === 1,
        maxCols - 1,
        (c) => (table.headers[c + 1] ?? `Col ${c + 2}`).trim(),
      );
      checkGroup(
        "cd3",
        ["cd4", "cd8"],
        (k, c) => {
          const entry = rowMap.get(k);
          return entry ? parseLeadingAbsoluteVal(table.rows[entry.rowIdx]?.[c + 1] ?? "") : null;
        },
        (k) => rowMap.get(k)?.unit ?? "",
        (k) => rowCounts.get(k) === 1,
        maxCols - 1,
        (c) => (table.headers[c + 1] ?? `Col ${c + 2}`).trim(),
      );
    }

    // Orientation B: columns are cell populations, rows are samples/patients
    const colMap = new Map<string, { colIdx: number; label: string; unit: string }>();
    const colCounts = new Map<string, number>();
    for (let c = 0; c < table.headers.length; c++) {
      const label = (table.headers[c] ?? "").trim();
      const cls = classifyBloodLabel(label);
      if (!cls) continue;
      colCounts.set(cls.kind, (colCounts.get(cls.kind) ?? 0) + 1);
      colMap.set(cls.kind, { colIdx: c, label, unit: cls.unit || ctxUnit });
    }
    if (table.rows.length >= 1) {
      checkGroup(
        "wbc",
        ["neu", "lym", "mon", "eos", "bas"],
        (k, r) => {
          const entry = colMap.get(k);
          return entry ? parseLeadingAbsoluteVal(table.rows[r]?.[entry.colIdx] ?? "") : null;
        },
        (k) => colMap.get(k)?.unit ?? "",
        (k) => colCounts.get(k) === 1,
        table.rows.length,
        (r) => (table.rows[r]?.[0] ?? `Row ${r + 1}`).trim(),
      );
      checkGroup(
        "cd3",
        ["cd4", "cd8"],
        (k, r) => {
          const entry = colMap.get(k);
          return entry ? parseLeadingAbsoluteVal(table.rows[r]?.[entry.colIdx] ?? "") : null;
        },
        (k) => colMap.get(k)?.unit ?? "",
        (k) => colCounts.get(k) === 1,
        table.rows.length,
        (r) => (table.rows[r]?.[0] ?? `Row ${r + 1}`).trim(),
      );
    }
  }

  return findings;
}

// ============================================================================
// 9. Cramér's V / phi closure from chi-squared (ianhussey/recalc)
// ============================================================================

const CRAMERS_EXCLUDE_RE =
  /\b(?:likelihood[-\s]?ratio|g[²2]\b|deviance|rao[-\s]?scott|weighted|survey|complex\s+sample|mantel[-\s]?haenszel|mcnemar|kruskal[-\s]?wallis|friedman|cochran|fisher(?:'s|’s)?\s+exact)\b/i;

const CRAMERS_NO_YATES_RE =
  /\b(?:uncorrected|without\s+yates|no\s+continuity\s+correction|pearson(?:'s|’s)?\s+chi)\b/i;

const CRAMERS_CHI2_RE =
  /(?:χ\s*[²2]|chi[-\s]?(?:square[d]?|2))\s*\(\s*(?:df\s*=\s*)?(\d+)(?:\s*,\s*[nN]\s*=\s*(\d[\d,]*))?\s*\)\s*=\s*(\d+(?:\.\d+)?)/gi;

function cramersVPlain(chi2: number, n: number, minDim: number): number {
  return Math.min(1, Math.sqrt(Math.max(0, chi2) / (n * (minDim - 1))));
}

function cramersVBiasCorrected(chi2: number, n: number, r: number, c: number): number {
  if (n <= 1) return 0;
  const phi2 = Math.max(0, chi2 / n - ((r - 1) * (c - 1)) / (n - 1));
  const rTilde = r - ((r - 1) ** 2) / (n - 1);
  const cTilde = c - ((c - 1) ** 2) / (n - 1);
  const denom = Math.min(rTilde, cTilde) - 1;
  if (denom <= 0) return 0;
  return Math.min(1, Math.sqrt(phi2 / denom));
}

export function scanCramersVClosure(text: string): AdvancedFinding[] {
  if (!/(?:cram[eé]r|phi|φ|\bV\s*=)/i.test(text)) return [];
  const findings: AdvancedFinding[] = [];
  const normalized = text.replace(/[−–—]/g, "-");

  for (const m of normalized.matchAll(CRAMERS_CHI2_RE)) {
    const idx = m.index ?? 0;
    const df = parseInt(m[1] ?? "0", 10);
    const nInline = m[2] ? parseInt(m[2].replace(/,/g, ""), 10) : null;
    const chi2Raw = m[3] ?? "";
    const chi2Val = Number(chi2Raw);
    if (!Number.isInteger(df) || df < 1 || !Number.isFinite(chi2Val) || chi2Val < 0) continue;

    const ctxLo = Math.max(0, idx - 220);
    const ctxHi = Math.min(normalized.length, idx + m[0].length + 220);
    const ctx = normalized.slice(ctxLo, ctxHi);
    const post = normalized.slice(idx + m[0].length, Math.min(normalized.length, idx + m[0].length + 140));
    if (CRAMERS_EXCLUDE_RE.test(ctx)) continue;

    // Extract reported Cramér's V or phi in the post window
    const vMatch = post.match(
      /(?:cram[eé]r(?:'s|’s)?\s*V|(?<![A-Za-z])V|phi|φ)\s*=\s*([+-]?(?:0?\.\d+|1(?:\.0+)?))/i,
    );
    if (!vMatch?.[1]) continue;
    const vRaw = vMatch[1];
    const vVal = Math.abs(Number(vRaw));
    if (!Number.isFinite(vVal) || vVal > 1) continue;

    // Extract N
    let n = nInline;
    if (n === null) {
      const nMatches = [...ctx.matchAll(/\b[nN]\s*=\s*(\d[\d,]*)\b/g)];
      if (nMatches.length === 1 && nMatches[0]?.[1]) {
        n = parseInt(nMatches[0][1].replace(/,/g, ""), 10);
      }
    }
    if (n === null || !Number.isInteger(n) || n < 4 || n > 1_000_000) continue;

    // Determine table dimensions (r x c)
    let nRows = 2;
    let nCols = 2;
    const dimMatch = ctx.match(/\b(\d+)\s*[×x]\s*(\d+)\b/i);
    if (dimMatch?.[1] && dimMatch[2]) {
      const r = parseInt(dimMatch[1], 10);
      const c = parseInt(dimMatch[2], 10);
      if (r >= 2 && c >= 2 && (r - 1) * (c - 1) === df) {
        nRows = r;
        nCols = c;
      } else if (df > 1) {
        continue;
      }
    } else if (df > 1) {
      // If df is prime, (r-1)(c-1)=df forces min(r,c)=2, max(r,c)=df+1 uniquely!
      // For composite df (e.g. df=4 could be 2x5 or 3x3), check all valid factorizations (r, c)
      const factorPairs: Array<[number, number]> = [];
      for (let a = 1; a * a <= df; a++) {
        if (df % a === 0) factorPairs.push([a + 1, df / a + 1]);
      }
      const chi2Half = halfUlp(chi2Raw);
      const chi2Lo = Math.max(0, chi2Val - chi2Half);
      const chi2Hi = chi2Val + chi2Half;
      const vHalf = halfUlp(vRaw);
      const vLo = Math.max(0, vVal - vHalf);
      const vHi = Math.min(1, vVal + vHalf);

      const nExact = n;
      const anyPairFits = factorPairs.some(([r, c]) => {
        const minDim = Math.min(r, c);
        const pLo = cramersVPlain(chi2Lo, nExact, minDim);
        const pHi = cramersVPlain(chi2Hi, nExact, minDim);
        const bcLo = cramersVBiasCorrected(chi2Lo, nExact, r, c);
        const bcHi = cramersVBiasCorrected(chi2Hi, nExact, r, c);
        return intervalsOverlap(pLo, pHi, vLo, vHi) || intervalsOverlap(bcLo, bcHi, vLo, vHi);
      });
      if (anyPairFits) continue;
      // Pick 2 x (df + 1) as reporting reference when NO valid (r, c) factorization fits
      nRows = 2;
      nCols = df + 1;
    }

    const chi2Half = halfUlp(chi2Raw);
    const chi2Lo = Math.max(0, chi2Val - chi2Half);
    const chi2Hi = chi2Val + chi2Half;
    const vHalf = halfUlp(vRaw);
    const vLo = Math.max(0, vVal - vHalf);
    const vHi = Math.min(1, vVal + vHalf);

    const minDim = Math.min(nRows, nCols);
    const plainLo = cramersVPlain(chi2Lo, n, minDim);
    const plainHi = cramersVPlain(chi2Hi, n, minDim);
    const bcLo = cramersVBiasCorrected(chi2Lo, n, nRows, nCols);
    const bcHi = cramersVBiasCorrected(chi2Hi, n, nRows, nCols);

    if (
      intervalsOverlap(plainLo, plainHi, vLo, vHi) ||
      intervalsOverlap(bcLo, bcHi, vLo, vHi)
    ) {
      continue;
    }

    // 2x2 Yates-corrected chi-squared guard (ianhussey/recalc effect_from_statistic.R:180-186)
    const explicitlyNoYates = CRAMERS_NO_YATES_RE.test(ctx);
    if (
      !explicitlyNoYates &&
      nRows === 2 &&
      nCols === 2 &&
      vHi + 1e-9 >= (chi2Lo > 0 ? plainLo + 2 / n : 0)
    ) {
      continue;
    }

    findings.push({
      id: `peer-cramers-v-${findings.length + 1}`,
      detector: "sem_contingency_replay",
      label: "Reported Cramér's V / φ contradicts χ², N, and table dimensions",
      severity: "HIGH",
      excerpt: normalized.slice(idx, Math.min(normalized.length, idx + m[0].length + (vMatch.index ?? 0) + vMatch[0].length + 10)),
      reported: `V = ${vRaw}`,
      computed: `Plain V ∈ [${plainLo.toFixed(4)}, ${plainHi.toFixed(4)}], Bergsma V ∈ [${bcLo.toFixed(4)}, ${bcHi.toFixed(4)}]`,
      explanation: `For a ${nRows}×${nCols} table with χ²(${df}) = ${chi2Raw} and N = ${n}, plain Cramér's V = √(χ² / (N·(min(r,c)−1))) lies in [${plainLo.toFixed(4)}, ${plainHi.toFixed(4)}] and Bergsma (2013) bias-corrected V lies in [${bcLo.toFixed(4)}, ${bcHi.toFixed(4)}], neither of which overlaps reported ${vRaw} (ianhussey/recalc).`,
      assumption:
        "Assumes unweighted Pearson χ² on the stated table dimensions (2×2 Yates-correction cases are excluded).",
    });
  }

  return findings;
}

// ============================================================================
// 10. Descriptive SE = SD / sqrt(n) & SD<->SE swap (ianhussey/recalc)
// ============================================================================

const SE_SWAP_SD_COL_RE = /^(?:sd|s\.?d\.?|std\.?\s*dev(?:iation)?)$/i;
const SE_SWAP_SE_COL_RE = /^(?:se|s\.?e\.?|sem|s\.?e\.?m\.?|std\.?\s*err(?:or)?|standard\s+error)$/i;
const SE_SWAP_N_COL_RE = /^(?:n|sample\s+size|obs(?:ervations)?|count)$/i;
const SE_SWAP_EXCLUDE_RE =
  /\b(?:adjusted|covariate|emm|estimated\s+marginal|ls[-\s]?mean|least[-\s]?squares?\s+mean|mixed[-\s]?model|lmm|glmm|clustered|cluster[-\s]?robust|gee|bootstrap|jackknife|pooled\s+sd|weighted|survey|complex\s+sample|standard\s+error\s+of\s+measurement|cronbach|icc|intraclass|reliability|regression|odds\s+ratio|hazard\s+ratio|beta|β|slope|intercept|forest|meta[-\s]?analys)\b/i;

export function scanDescriptiveSeSdSwap(text: string): AdvancedFinding[] {
  const tables = parseTablesFromText(text);
  const findings: AdvancedFinding[] = [];

  for (const table of tables) {
    const ctx = [table.caption, table.notes ?? "", table.headers.join(" ")].join(" ");
    if (SE_SWAP_EXCLUDE_RE.test(ctx)) continue;

    const sdCols = table.headers
      .map((h, i) => (SE_SWAP_SD_COL_RE.test(h.trim()) ? i : -1))
      .filter((i) => i >= 0);
    const seCols = table.headers
      .map((h, i) => (SE_SWAP_SE_COL_RE.test(h.trim()) ? i : -1))
      .filter((i) => i >= 0);
    if (sdCols.length !== 1 || seCols.length !== 1) continue;

    const sdCol = sdCols[0] ?? -1;
    const seCol = seCols[0] ?? -1;
    if (sdCol < 0 || seCol < 0) continue;
    const nCols = table.headers
      .map((h, i) => (SE_SWAP_N_COL_RE.test(h.trim()) ? i : -1))
      .filter((i) => i >= 0);
    const nCol = nCols.length === 1 ? (nCols[0] ?? -1) : -1;
    const tableNRange = nCol < 0 ? extractSampleSizeRange(ctx) : null;
    if (nCol < 0 && (!tableNRange || tableNRange[0] !== tableNRange[1])) continue;
    const fallbackN = tableNRange?.[0] ?? null;

    for (let r = 0; r < table.rows.length; r++) {
      const row = table.rows[r] ?? [];
      if (SE_SWAP_EXCLUDE_RE.test(row.join(" "))) continue;

      const sdParsed = parsePlainNumber(row[sdCol] ?? "");
      const seParsed = parsePlainNumber(row[seCol] ?? "");
      if (!sdParsed || !seParsed || sdParsed.value <= 0 || seParsed.value <= 0) continue;

      let n: number | null = fallbackN;
      if (nCol >= 0) {
        const nParsed = parsePlainNumber((row[nCol] ?? "").replace(/,/g, ""));
        if (!nParsed || !Number.isInteger(nParsed.value)) continue;
        n = nParsed.value;
      }
      if (n === null || n < 4 || n > 1_000_000) continue;

      const sqrtN = Math.sqrt(n);
      const sdLo = Math.max(0, sdParsed.value - sdParsed.half);
      const sdHi = sdParsed.value + sdParsed.half;
      const seLo = Math.max(0, seParsed.value - seParsed.half);
      const seHi = seParsed.value + seParsed.half;

      const expSeLo = sdLo / sqrtN;
      const expSeHi = sdHi / sqrtN;
      if (intervalsOverlap(seLo, seHi, expSeLo, expSeHi)) continue;

      const isSwap = intervalsOverlap(sdLo, sdHi, seLo / sqrtN, seHi / sqrtN);
      const pointExpSe = sdParsed.value / sqrtN;
      const relErr = Math.abs(seParsed.value - pointExpSe) / Math.max(pointExpSe, 1e-12);

      // Guard against tiny per-row missingness when n comes from table caption rather than a column
      if (nCol < 0 && !isSwap && relErr < 0.25 && seParsed.value <= sdParsed.value) continue;
      if (!isSwap && (relErr < 0.05 || Math.abs(seParsed.value - pointExpSe) <= 2 * seParsed.half)) {
        continue;
      }

      const rowLabel = (row[0] ?? `Row ${r + 1}`).trim();
      findings.push({
        id: `peer-se-sd-${findings.length + 1}`,
        detector: "estimate_se_z",
        label: isSwap
          ? "SD and SE columns appear swapped (SD ≈ SE / √n)"
          : "Descriptive SE contradicts SD / √n",
        severity: isSwap || seParsed.value > sdParsed.value ? "CRITICAL" : "HIGH",
        excerpt: `${table.id}: ${rowLabel} — SD = ${row[sdCol]}, SE = ${row[seCol]}, n = ${n}`,
        reported: `SD = ${row[sdCol]}, SE = ${row[seCol]} (n = ${n})`,
        computed: `Expected SE = SD / √${n} ∈ [${expSeLo.toPrecision(4)}, ${expSeHi.toPrecision(4)}]`,
        explanation: isSwap
          ? `For ${rowLabel} (n = ${n}), reported SE (${row[seCol]}) does not equal SD / √n (${pointExpSe.toPrecision(4)}), and instead SD (${row[sdCol]}) matches SE / √n (${(seParsed.value / sqrtN).toPrecision(4)}), indicating that SD and SE were swapped (ianhussey/recalc se_from_sd).`
          : `For ${rowLabel} (n = ${n}), SE = SD / √n lies in [${expSeLo.toPrecision(4)}, ${expSeHi.toPrecision(4)}], which contradicts reported SE = ${row[seCol]} (ianhussey/recalc se_from_sd).`,
        assumption:
          "Assumes unadjusted single-group sample SD and standard error of the mean (SE = SD / √n).",
      });
    }
  }

  return findings;
}

// ============================================================================
// Unified entry point registered in scanner-registry.ts
// ============================================================================

export function scanPeerClosures(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const hasTable = text.includes("\t") || text.includes("|");

  if (hasTable) {
    findings.push(...scanCorrelationStars(text));
    findings.push(...scanMultipleTestingAdjustments(text));
    findings.push(...scanCochranQAsISquared(text));
    findings.push(...scanF1SingleComponentCeiling(text));
    findings.push(...scanComplementaryBinarySd(text));
    findings.push(...scanAbsoluteHematologyConservation(text));
    findings.push(...scanDescriptiveSeSdSwap(text));
  }
  findings.push(...scanPairedWilcoxonDualFloor(text));
  findings.push(...scanProseCohortExclusionCascade(text));
  findings.push(...scanCramersVClosure(text));

  return findings;
}

// Keep unused type export clean if needed by tests
export type PeerClosureTable = ParsedTextTable;
