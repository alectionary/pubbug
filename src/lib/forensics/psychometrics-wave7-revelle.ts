import type { AdvancedFinding } from "./advanced";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

function parseNum(raw: string): NumVal | null {
  let trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/[\u00a0\u2009\u202f]/g, " ");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  if (
    /^-?0,\d{1,4}(?:\s*%)?(?:\s*[*†‡a-c]+)?$/.test(trimmed) ||
    /^-?\d+,\d{1,2}(?:\s*%)?(?:\s*[*†‡a-c]+)?$/.test(trimmed)
  ) {
    trimmed = trimmed.replace(",", ".");
  } else {
    trimmed = trimmed.replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  }
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡a-c]+)?$/);
  if (!m?.[1]) return null;
  const numStr = m[1];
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
  };
}

function parseLeadingNum(raw: string): NumVal | null {
  const direct = parseNum(raw);
  if (direct) return direct;
  let trimmed = raw.trim().replace(/[−–—]/g, "-");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  if (/^-?0,\d{1,4}\s*[[(]/.test(trimmed) || /^-?\d+,\d{1,2}\s*[[(]/.test(trimmed)) {
    trimmed = trimmed.replace(",", ".");
  }
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*[[(]/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function isBlankOrSuppressedCell(raw: string): boolean {
  const t = raw.trim();
  return t === "" || /^[-–—−.·•\u200b]+$/.test(t) || /^(?:n\/a|na|ns|n\.s\.|<0?\.\d+)$/i.test(t);
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f\u200b]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-");
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + len + 90);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function isNewPanelOrSubtableRow(cells: string[]): boolean {
  const first = (cells[0] ?? "").trim();
  if (/^panel\s+[a-z0-9]\b/i.test(first)) return true;
  if (/^(?:scale|construct|variable|factor|subscale|dimension|item|measure)\b/i.test(first)) {
    const rest = cells.slice(1).filter((c) => c !== "");
    if (
      rest.length >= 2 &&
      rest.every(
        (c) =>
          /^(?:\d{1,2}$|(?:kmo|bartlett|p|df|chi|χ|m|sd|mean|α|ω|cr|ave|htmt|vif|tv|min|max|skew|kurt)\b)/i.test(
            c,
          ) || parseNum(c) === null,
      )
    ) {
      return true;
    }
  }
  return false;
}

function resolveColOffset(hdr: string[], cells: string[]): number | null {
  if (cells.length === hdr.length) return 0;
  const firstHdrIsMetric =
    /^(?:min|max|mean|m|sd|skew|kurt|α|alpha|ω|omega|cr|ave|total|eigenvalue|h2|h²|u2|u²|n)$/i.test(
      (hdr[0] ?? "").trim(),
    );
  if (
    cells.length === hdr.length + 1 &&
    firstHdrIsMetric &&
    parseNum(cells[0] ?? "") === null &&
    parseNum(cells[1] ?? "") !== null
  ) {
    return 1;
  }
  if (
    cells.length >= hdr.length - 2 &&
    cells.length < hdr.length &&
    (hdr[0] ?? "") !== "" &&
    parseNum(cells[0] ?? "") === null &&
    !firstHdrIsMetric
  ) {
    return 0;
  }
  return null;
}

export function computeCommunalityFromLoadings(loadings: readonly number[]): number {
  let sum = 0;
  for (const l of loadings) {
    if (!Number.isFinite(l)) return Number.NaN;
    sum += l * l;
  }
  return sum;
}

export function computeUniquenessFromCommunality(h2: number): number {
  if (!Number.isFinite(h2)) return Number.NaN;
  return 1 - h2;
}

export function computeVariancePctFromSs(ss: number, pItems: number): number {
  if (!Number.isFinite(ss) || !Number.isFinite(pItems) || pItems <= 0) {
    return Number.NaN;
  }
  return (100 * ss) / pItems;
}

export function computeStandardizedAlpha(kItems: number, meanInterItemR: number): number {
  if (
    !Number.isFinite(kItems) ||
    !Number.isFinite(meanInterItemR) ||
    kItems < 2
  ) {
    return Number.NaN;
  }
  const denom = 1 + (kItems - 1) * meanInterItemR;
  if (denom <= 0) return Number.NaN;
  return (kItems * meanInterItemR) / denom;
}

export function computeMeanInterItemRFromAlpha(kItems: number, alpha: number): number {
  if (!Number.isFinite(kItems) || !Number.isFinite(alpha) || kItems < 2) {
    return Number.NaN;
  }
  const denom = kItems - (kItems - 1) * alpha;
  if (denom <= 0) return Number.NaN;
  return alpha / denom;
}

const OBLIQUE_CUE_RE =
  /\b(?:promax|oblimin|direct\s+oblimin|geomin|quartimin|oblique|simplimax|oblimax|biquartimin|bentlerq|promin|pattern\s+matrix|structure\s+matrix|factor\s+correlation\s+matrix|inter[- ]?factor\s+correlation)\b/i;

const ORTHOGONAL_CUE_RE =
  /\b(?:varimax|quartimax|equamax|equimax|orthogonal(?:\s+rotation)?|unrotated)\b/i;

const IRT_TABLE_CUE_RE =
  /\b(?:graded\s+response|item\s+response\s+theory|irt|grm|2pl|3pl|discrimination(?:\s+parameter)?|slope\s+parameter|difficulty(?:\s+parameter)?|threshold\s+parameter)\b/i;

function isIrtHeaderSet(hdr: string[]): boolean {
  return hdr.some((h) =>
    /^(?:b\s*_?\s*[1-6]|d\s*_?\s*[1-6]|threshold\s*\d|difficulty|discrimination|slope|s[- ]?χ2)$/i.test(
      h.trim(),
    ),
  );
}

function isCommunalityHeader(h: string): boolean {
  const s = h.trim();
  if (/initial|range|smc|prior|min\s+communalit/i.test(s)) return false;
  return /^(?:communalit(?:y|ies)|extraction\s+communalit(?:y|ies)|h\s*(?:\^?\s*2|²)|h2|common\s+variance)(?:\s*\([^)]*\))?$/i.test(
    s,
  );
}

function isUniquenessHeader(h: string): boolean {
  const s = h.trim();
  if (/range/i.test(s)) return false;
  return /^(?:uniqueness(?:es)?|unique\s+variance|u\s*(?:\^?\s*2|²)|u2|1\s*[-−]\s*h\s*(?:\^?\s*2|²)|error\s+variance)(?:\s*\([^)]*\))?$/i.test(
    s,
  );
}

function isLoadingColHeader(h: string): boolean {
  const s = h.trim();
  if (!s) return false;
  if (
    /\b(?:item|variable|question|statement|symptom|trait|domain|subscale|mean|sd|m|skew|kurt|alpha|α|omega|ω|citc|itc|msa|kmo|complexity|com|hof|baseline|dynamics|ci|95%|p[- ]?value|t[- ]?value|se|vif|communalit|uniqueness|h\s*2|h²|u\s*2|u²|total|eigenvalue|variance|range|score|rank|n)\b/i.test(
      s,
    )
  ) {
    return false;
  }
  return (
    /^(?:(?:factor|component|pc|f|rc|pa|ml|mr|minres|paf|dim(?:ension)?|comp\.?|c)\s*[-_.]?\s*\d{1,2}|[1-9]|1\d|factor\s+[ivx]{1,4}|(?:standardi[sz]ed\s+)?(?:paf|efa|pca|factor|component)?\s*loadings?)(?:\s*\([^)]*\))?$/i.test(
      s,
    ) || /^(?:paf\s+)?factor\s*\d{1,2}\b/i.test(s)
  );
}

function isNonLoadingMetaCol(h: string): boolean {
  const s = h.trim();
  if (!s) return false;
  return /\b(?:item|variable|question|statement|mean|sd|median|skew|kurt|alpha|α|omega|ω|msa|kmo|complexity|com|ci|95%|p[- ]?value|communalit|uniqueness|h\s*2|h²|u\s*2|u²|baseline|dynamics|eigenvalue|variance|total|item[- ]?(?:total|rest)|citc|cr|ave)\b/i.test(
    s,
  );
}

function inferSuppressionThreshold(ctx: string): number {
  const m = ctx.match(
    /(?:loadings?|values?|coefficients?|weights?)\s*(?:below|under|less\s+than|<|≤|of\s+less\s+than)\s*(?:\|\s*)?(0?\.\d{1,3})\s*(?:\|)?/i,
  );
  if (m?.[1]) {
    const c = Number(m[1]);
    if (Number.isFinite(c) && c >= 0.1 && c <= 0.7) return c + 0.01;
  }
  const m2 = ctx.match(/(?:suppress(?:ed|ing)?|omitted|blank|hidden|cut[- ]?off|threshold)[^.\n]{0,45}?(0?\.\d{1,3})/i);
  if (m2?.[1]) {
    const c = Number(m2[1]);
    if (Number.isFinite(c) && c >= 0.1 && c <= 0.7) return c + 0.01;
  }
  return 0.45;
}

function buildEffectiveHeaders(
  lines: string[],
  headerIdx: number,
): { hdr: string[]; dataStart: number } {
  const raw1 = (lines[headerIdx] ?? "").split("\t").map((c) => c.trim());
  const nextLine = lines[headerIdx + 1] ?? "";
  if (!nextLine.includes("\t")) {
    return { hdr: stripTrailingEmpty(raw1), dataStart: headerIdx + 1 };
  }
  const raw2 = nextLine.split("\t").map((c) => c.trim());
  const nonEmpty2 = raw2.filter((c) => c !== "");
  const isSubHeader =
    nonEmpty2.length >= 2 &&
    raw2.every(
      (c) =>
        c === "" ||
        /^(?:[1-9]|1\d|(?:factor|component|pc|f|rc|pa|ml|mr|comp\.?)\s*\d{1,2}|initial|extraction|rotated|unrotated|total|eigenvalue|ss\s*loadings?|%?\s*(?:of\s+)?variance|cumulative\s*%?|proportion\s*var|h\s*2|h²|u\s*2|u²|communalit\w*|uniqueness\w*|range|average|mean|min|max|m|sd|α|ω|λ\s*[1-6]|cr|ave|tv|vif|r\s*xx|sem|d|m\s*t|sd\s*t|≥.*)$/i.test(
          c,
        ),
    ) &&
    nonEmpty2.some(
      (c) =>
        parseNum(c) === null ||
        /^[1-9]$/.test(c),
    ) &&
    !raw2.some((c) => /^-?0?\.\d{2,}$/.test(c));

  if (!isSubHeader) {
    return { hdr: stripTrailingEmpty(raw1), dataStart: headerIdx + 1 };
  }

  const maxLen = Math.max(raw1.length, raw2.length);
  const merged: string[] = [];
  let carry = "";
  for (let c = 0; c < maxLen; c++) {
    const top = raw1[c] ?? "";
    const sub = raw2[c] ?? "";
    if (top) carry = top;
    if (sub && top) {
      merged.push(
        /^(?:[1-9]|1\d)$/.test(sub) ? `${top} ${sub}` : sub,
      );
    } else if (sub) {
      merged.push(
        /^(?:[1-9]|1\d)$/.test(sub) && /factor|component|rotated|loading|pc/i.test(carry)
          ? `F${sub}`
          : sub,
      );
    } else {
      merged.push(top);
    }
  }
  return { hdr: stripTrailingEmpty(merged), dataStart: headerIdx + 2 };
}

export function scanEfaCommunality(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/communalit|uniqueness|\bh\s*(?:2|²)\b|\bu\s*(?:2|²)\b/i.test(norm)) {
    return findings;
  }

  const docHasOblique = OBLIQUE_CUE_RE.test(norm);
  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;

    const { hdr, dataStart } = buildEffectiveHeaders(lines, i);
    if (hdr.length < 2) continue;

    const h2Cols: number[] = [];
    const u2Cols: number[] = [];
    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      if (isCommunalityHeader(h)) h2Cols.push(c);
      else if (isUniquenessHeader(h)) u2Cols.push(c);
    }
    if (h2Cols.length === 0 && u2Cols.length === 0) continue;

    const ctxBefore = lines.slice(Math.max(0, i - 12), i + 1).join(" ");
    const tableLines: Array<{ rowIdx: number; line: string; cells: string[] }> = [];
    let endRow = dataStart;
    for (let r = dataStart; r < Math.min(lines.length, dataStart + 160); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) {
        endRow = r;
        break;
      }
      endRow = r + 1;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      if (cells.length < 2) continue;
      if (isNewPanelOrSubtableRow(cells)) break;
      if (
        /^(?:eigenvalue|ss\s*loadings?|sum\s+of\s+squared|proportion|variance|%?\s*of\s*variance|cumulative|cronbach|alpha|ω|omega|kmo|bartlett|total\s+variance|note)/i.test(
          cells[0] ?? "",
        )
      ) {
        break;
      }
      tableLines.push({ rowIdx: r, line: rl, cells });
    }
    if (tableLines.length < 2) continue;

    // Normalize R psych::fa() / APA tables whose header omits the leftmost item-label cell
    // (e.g. "PA1\tPA2\tPA3\th2\tu2\tcom" above rows "i01\t0.66\t0.01\t0.04\t0.48\t0.52\t1").
    const firstHeader = hdr[0] ?? "";
    const firstHeaderIsMetric =
      isLoadingColHeader(firstHeader) ||
      isCommunalityHeader(firstHeader) ||
      isUniquenessHeader(firstHeader);
    if (firstHeaderIsMetric) {
      const nonNumericFirstRows = tableLines.filter((r) => parseNum(r.cells[0] ?? "") === null);
      const longerRows = tableLines.filter((r) => r.cells.length === hdr.length + 1);
      if (nonNumericFirstRows.length >= Math.ceil(tableLines.length * 0.5) && longerRows.length >= 1) {
        hdr.unshift("");
        for (let k = 0; k < h2Cols.length; k++) h2Cols[k] = (h2Cols[k] ?? 0) + 1;
        for (let k = 0; k < u2Cols.length; k++) u2Cols[k] = (u2Cols[k] ?? 0) + 1;
      }
    }

    // Expand PDF-merged space-separated numeric cells (e.g. "0.97 -0.11") when expansion
    // restores exact alignment with the table header column count.
    for (const row of tableLines) {
      if (row.cells.length >= hdr.length) continue;
      const expanded: string[] = [];
      for (const cell of row.cells) {
        if (/^[−–—-]?\d*\.?\d+(?:\s+[−–—-]?\d*\.?\d+)+$/.test(cell)) {
          expanded.push(...cell.split(/\s+/));
        } else {
          expanded.push(cell);
        }
      }
      if (expanded.length === hdr.length) {
        row.cells = expanded;
      }
    }

    const ctxAfter = lines.slice(endRow, Math.min(lines.length, endRow + 18)).join(" ");
    const localCtx = `${ctxBefore} ${hdr.join(" ")} ${ctxAfter}`;

    if (/\bcovariance\s+matrix\b/i.test(localCtx) && !/\bcorrelation\s+matrix\b/i.test(localCtx)) {
      continue;
    }

    const colLooksPercent = (col: number): boolean => {
      let pctCount = 0;
      let gt15Count = 0;
      let numCount = 0;
      for (const row of tableLines) {
        const n = parseNum(row.cells[col] ?? "");
        if (!n) continue;
        numCount++;
        if (n.isPercent) pctCount++;
        if (Math.abs(n.val) > 1.5) gt15Count++;
      }
      return pctCount > 0 || (numCount >= 2 && gt15Count / numCount >= 0.5);
    };

    for (const hCol of h2Cols) {
      if (colLooksPercent(hCol)) continue;
      const validNums = tableLines
        .map((r) => parseNum(r.cells[hCol] ?? ""))
        .filter((n): n is NumVal => n !== null);
      if (validNums.length < 2) continue;
      const unitFraction = validNums.filter((n) => n.val >= 0 && n.val <= 1.005).length / validNums.length;
      if (unitFraction < 0.5) continue;

      for (const row of tableLines) {
        if (row.cells.length < hdr.length - 1) continue;
        const h2 = parseNum(row.cells[hCol] ?? "");
        if (!h2 || h2.isPercent || h2.decimals === 0) continue;
        if (h2.val > 1.015 && h2.val <= 2.5) {
          const rowLabel = row.cells[0] || `Row ${row.rowIdx - dataStart + 1}`;
          const key = `efa-h2-gt1:${rowLabel}:${h2.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-efa-comm-${findings.length + 1}`,
              detector: "psych_efa_communality",
              label: `Impossible EFA/PCA communality h² > 1 (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `h² = ${h2.raw}`,
              computed: "0 ≤ h² ≤ 1.000",
              explanation: `In standardized correlation-matrix EFA/PCA, an item's communality h² represents the proportion of unit item variance explained by common factors and cannot exceed 1.000 (Heywood/impossible value h² = ${h2.raw}).`,
              assumption:
                "Applies to standardized correlation-matrix EFA/PCA communality columns (not raw covariance-matrix variances or percentage scales).",
            });
          }
        }
      }
    }

    for (const uCol of u2Cols) {
      if (colLooksPercent(uCol)) continue;
      const validNums = tableLines
        .map((r) => parseNum(r.cells[uCol] ?? ""))
        .filter((n): n is NumVal => n !== null);
      if (validNums.length < 2) continue;
      const unitFraction = validNums.filter((n) => n.val >= 0 && n.val <= 1.005).length / validNums.length;
      if (unitFraction < 0.5) continue;

      for (const row of tableLines) {
        if (row.cells.length < hdr.length - 1) continue;
        const u2 = parseNum(row.cells[uCol] ?? "");
        if (!u2 || u2.isPercent || u2.decimals === 0) continue;
        if ((u2.val < -0.015 && u2.val >= -1.5) || (u2.val > 1.015 && u2.val <= 2.5)) {
          const rowLabel = row.cells[0] || `Row ${row.rowIdx - dataStart + 1}`;
          const key = `efa-u2-oob:${rowLabel}:${u2.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-efa-comm-${findings.length + 1}`,
              detector: "psych_efa_communality",
              label: `Impossible EFA/PCA uniqueness u² outside [0, 1] (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `u² = ${u2.raw}`,
              computed: "0 ≤ u² ≤ 1.000",
              explanation: `Standardized uniqueness u² = 1 − h² must lie in [0, 1]; reported u² = ${u2.raw} is outside the valid range.`,
              assumption:
                "Applies to standardized correlation-matrix EFA/PCA uniqueness columns.",
            });
          }
        }
      }
    }

    for (const hCol of h2Cols) {
      if (colLooksPercent(hCol)) continue;
      const nearUCol = u2Cols.find((u) => Math.abs(u - hCol) <= 2 && !colLooksPercent(u));
      if (nearUCol === undefined) continue;
      let checkedPairs = 0;
      let matchingPairs = 0;
      const badRows: Array<{ row: typeof tableLines[number]; h2: NumVal; u2: NumVal; sum: number }> = [];
      for (const row of tableLines) {
        if (row.cells.length !== hdr.length) continue;
        const h2 = parseNum(row.cells[hCol] ?? "");
        const u2 = parseNum(row.cells[nearUCol] ?? "");
        if (!h2 || !u2 || h2.val < -0.1 || h2.val > 1.5 || u2.val < -0.1 || u2.val > 1.5) continue;
        checkedPairs++;
        const sum = h2.val + u2.val;
        const tol = h2.halfUlp + u2.halfUlp + 0.02;
        if (Math.abs(sum - 1) <= tol) {
          matchingPairs++;
        } else if (Math.abs(sum - 1) > Math.max(tol, 0.03)) {
          badRows.push({ row, h2, u2, sum });
        }
      }
      if (checkedPairs >= 2 && (matchingPairs > 0 || badRows.length >= 1)) {
        for (const item of badRows) {
          const rowLabel = item.row.cells[0] || `Row ${item.row.rowIdx - dataStart + 1}`;
          const key = `efa-h2u2:${rowLabel}:${item.h2.raw}:${item.u2.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-efa-comm-${findings.length + 1}`,
              detector: "psych_efa_communality",
              label: `Communality + uniqueness violates h² + u² = 1 (${rowLabel})`,
              severity: Math.abs(item.sum - 1) > 0.08 ? "CRITICAL" : "HIGH",
              excerpt: item.row.line.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `h² = ${item.h2.raw}, u² = ${item.u2.raw} (sum = ${item.sum.toFixed(3)})`,
              computed: `h² + u² = 1.000 (expected u² = ${(1 - item.h2.val).toFixed(3)})`,
              explanation: `In standardized EFA/PCA (Revelle, psych), communality and uniqueness partition unit item variance identically: h² + u² = 1. Reported ${item.h2.raw} + ${item.u2.raw} = ${item.sum.toFixed(3)}.`,
              assumption:
                "Applies to standardized correlation-matrix EFA/PCA tables reporting extraction communality h² and uniqueness u² on the same item.",
            });
          }
        }
      }
    }

    const localHasOblique = OBLIQUE_CUE_RE.test(localCtx);
    const localHasOrthogonal = ORTHOGONAL_CUE_RE.test(localCtx);
    const isOblique = localHasOblique || (!localHasOrthogonal && docHasOblique);
    if (isOblique) continue;

    const targetCols: Array<{ col: number; kind: "h2" | "u2" }> = [
      ...h2Cols.map((col) => ({ col, kind: "h2" as const })),
      ...u2Cols
        .filter((u) => !h2Cols.some((h) => Math.abs(h - u) <= 2))
        .map((col) => ({ col, kind: "u2" as const })),
    ];

    const suppThreshold = inferSuppressionThreshold(localCtx);

    for (const target of targetCols) {
      if (colLooksPercent(target.col)) continue;

      const leftCols: number[] = [];
      for (let c = target.col - 1; c >= 1; c--) {
        const h = hdr[c] ?? "";
        if (isLoadingColHeader(h)) {
          leftCols.unshift(c);
        } else if (
          leftCols.length === 0 &&
          /^(?:complexity|com|hof|95%\s*(?:bootstrap\s+)?ci|ci|p[- ]?value)$/i.test(h)
        ) {
          continue;
        } else if (isNonLoadingMetaCol(h)) {
          break;
        } else if (leftCols.length > 0) {
          break;
        } else {
          break;
        }
      }

      const rightCols: number[] = [];
      if (leftCols.length === 0) {
        for (let c = target.col + 1; c < hdr.length; c++) {
          const h = hdr[c] ?? "";
          if (isLoadingColHeader(h)) {
            rightCols.push(c);
          } else if (isNonLoadingMetaCol(h)) {
            break;
          } else if (rightCols.length > 0) {
            break;
          } else {
            break;
          }
        }
      }

      const loadCols = leftCols.length > 0 ? leftCols : rightCols;
      if (loadCols.length === 0) continue;

      if (loadCols.length === 1 && !localHasOrthogonal && !/\b(?:single[- ]?factor|one[- ]?factor|unidimensional|1[- ]?factor|pc1)\b/i.test(localCtx)) {
        continue;
      }

      let validRowCount = 0;
      let consistentRowCount = 0;
      const candidates: Array<{
        row: typeof tableLines[number];
        repH2: NumVal;
        repRawLabel: string;
        sumSq: number;
        loH2: number;
        hiH2: number;
        nBlank: number;
        printed: string[];
      }> = [];

      for (const row of tableLines) {
        const targetVal = parseNum(row.cells[target.col] ?? "");
        if (!targetVal || targetVal.val < 0 || targetVal.val > 1.005) continue;
        const repH2Val = target.kind === "h2" ? targetVal.val : 1 - targetVal.val;

        let sumSq = 0;
        let loSq = 0;
        let hiSq = 0;
        let nBlank = 0;
        let parseFailed = false;
        const printed: string[] = [];

        for (const lc of loadCols) {
          const cell = row.cells[lc] ?? "";
          if (isBlankOrSuppressedCell(cell)) {
            nBlank++;
            continue;
          }
          const lv = parseNum(cell);
          if (!lv || Math.abs(lv.val) > 1.05 || lv.isPercent) {
            parseFailed = true;
            break;
          }
          printed.push(lv.raw);
          const absVal = Math.abs(lv.val);
          const loAbs = Math.max(0, absVal - lv.halfUlp);
          const hiAbs = absVal + lv.halfUlp;
          sumSq += absVal * absVal;
          loSq += loAbs * loAbs;
          hiSq += hiAbs * hiAbs;
        }
        if (parseFailed || printed.length === 0) continue;

        validRowCount++;
        const upperWithSupp = hiSq + nBlank * suppThreshold * suppThreshold;
        const slack = targetVal.halfUlp + 0.025;
        const inBounds =
          repH2Val >= loSq - slack && repH2Val <= upperWithSupp + slack;
        if (inBounds) {
          consistentRowCount++;
        } else {
          const gap =
            repH2Val < loSq ? loSq - repH2Val : repH2Val - upperWithSupp;
          if (gap > Math.max(targetVal.halfUlp + 0.035, 0.04)) {
            candidates.push({
              row,
              repH2: targetVal,
              repRawLabel: target.kind === "h2" ? `h² = ${targetVal.raw}` : `u² = ${targetVal.raw} (implied h² = ${repH2Val.toFixed(3)})`,
              sumSq,
              loH2: loSq,
              hiH2: upperWithSupp,
              nBlank,
              printed,
            });
          }
        }
      }

      if (validRowCount < 3) continue;
      if (consistentRowCount / validRowCount < 0.5) continue;

      for (const c of candidates) {
        const rowLabel = c.row.cells[0] || `Row ${c.row.rowIdx - dataStart + 1}`;
        const repH2Num = target.kind === "h2" ? c.repH2.val : 1 - c.repH2.val;
        const key = `efa-sumsq:${rowLabel}:${c.repH2.raw}:${c.sumSq.toFixed(3)}`;
        if (!seen.has(key)) {
          seen.add(key);
          const diff =
            repH2Num < c.loH2 ? c.loH2 - repH2Num : repH2Num - c.hiH2;
          const rangeText =
            c.nBlank > 0
              ? `Σλ² ≥ ${c.sumSq.toFixed(3)} (max ≤ ${c.hiH2.toFixed(3)} with ${c.nBlank} suppressed loading${c.nBlank > 1 ? "s" : ""} < ${suppThreshold.toFixed(2)})`
              : `Σλ² = ${c.sumSq.toFixed(3)} (interval [${c.loH2.toFixed(3)}, ${c.hiH2.toFixed(3)}])`;
          findings.push({
            id: `psych-efa-comm-${findings.length + 1}`,
            detector: "psych_efa_communality",
            label: `Orthogonal EFA/PCA ${target.kind === "h2" ? "communality h²" : "uniqueness u²"} contradicts Σλ² (${rowLabel})`,
            severity: diff > 0.1 ? "CRITICAL" : "HIGH",
            excerpt: c.row.line.replace(/\s+/g, " ").trim().slice(0, 190),
            reported: `${c.repRawLabel} with loadings [${c.printed.join(", ")}]`,
            computed: rangeText,
            explanation: `In an orthogonal EFA/PCA loading table where ${consistentRowCount}/${validRowCount} items satisfy h² = Σλ², item "${rowLabel}" has printed Σλ² = ${c.sumSq.toFixed(3)}, contradicting ${c.repRawLabel}.`,
            assumption:
              "Applies to orthogonal/PCA/Varimax standardized factor-loading matrices where all extracted factors are tabulated (oblique rotations are excluded).",
          });
        }
      }
    }
  }

  return findings;
}

function isPctVarRowLabel(s: string): boolean {
  const t = s.trim();
  if (/cumulative|accumulat|total\s+variance|explained\s+by\s+model|model\s+explanation/i.test(t)) {
    return false;
  }
  return /^(?:%?\s*(?:of\s+)?variance(?:\s+explained)?(?:\s*\(%\))?|variance(?:\s+explained|\s+contribution(?:\s+rate)?|\s+explanation(?:\s+rate)?|\s+accounted\s+for)?(?:\s*[,(/]\s*%?\)?)?|proportion\s+(?:of\s+)?var(?:iance)?|contribution\s+rates?(?:\s*\/?%|\s*\(%\))?|percentage\s+(?:of\s+)?variance(?:\s+explained)?)(?:\s*\([^)]*\))?$/i.test(
    t,
  );
}

function isCumVarRowLabel(s: string): boolean {
  const t = s.trim();
  return /^(?:cumulative\s+(?:%?\s*(?:of\s+)?)?(?:variance|var\.?|contribution(?:\s+rate)?|explanation(?:\s+rate)?|percentage(?:\s+of\s+variance)?|proportion)?(?:\s+explained)?(?:\s*[,(/]\s*%?\)?)?|accumulated\s+(?:contribution\s+rate|variance|percentage)(?:\s*\/?%|\s*\(%\))?|cumulative\s*%)(?:\s*\([^)]*\))?$/i.test(
    t,
  );
}

function isSsRowLabel(s: string): boolean {
  const t = s.trim();
  return /^(?:ss\s+loadings?|sum\s+of\s+squared\s+loadings?|rotated\s+(?:ss\s+loadings?|eigenvalues?|sum\s+of\s+squares?)|extraction\s+sums?\s+of\s+squared\s+loadings?)(?:\s*\([^)]*\))?$/i.test(
    t,
  );
}

export function scanEfaSsVariance(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/variance|cumulative|accumulat|ss\s+loadings?|eigenvalue|proportion\s+var/i.test(norm)) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  const checkCumSequence = (
    pcts: NumVal[],
    cums: NumVal[],
    excerpt: string,
    ctxLabel: string,
    isProportion: boolean,
  ): void => {
    const n = Math.min(pcts.length, cums.length);
    if (n < 2) return;
    const maxCap = isProportion ? 1.005 : 100.5;
    const baseTol = isProportion ? 0.015 : 0.35;

    let runningVal = 0;
    let runningErr = 0;
    for (let j = 0; j < n; j++) {
      const p = pcts[j];
      const c = cums[j];
      if (!p || !c || p.val < 0 || c.val < 0) return;
      if (isProportion && (p.val > 1.01 || c.val > 1.05)) return;
      if (!isProportion && (p.val > 100.5 || c.val > 120)) return;

      if (c.val > maxCap) {
        const key = `efa-cum-cap:${ctxLabel}:${j}:${c.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-efa-ss-${findings.length + 1}`,
            detector: "psych_efa_ss_variance",
            label: `EFA/PCA cumulative variance exceeds ${isProportion ? "1.00" : "100%"} (${ctxLabel})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 190),
            reported: `Factor ${j + 1} Cumulative = ${c.raw}${isProportion ? "" : "%"}`,
            computed: `Cumulative variance ≤ ${isProportion ? "1.000" : "100.0%"}`,
            explanation: `Cumulative variance explained in EFA/PCA cannot exceed ${isProportion ? "1.00" : "100%"}; reported ${c.raw}${isProportion ? "" : "%"} at factor ${j + 1}.`,
            assumption: "Applies to EFA/PCA variance-explained summary tables.",
          });
        }
      }

      runningVal += p.val;
      runningErr += p.halfUlp;
      const diff = Math.abs(c.val - runningVal);
      const tol = runningErr + c.halfUlp + baseTol;

      if (j === 0 && Math.abs(c.val - p.val) > c.halfUlp + p.halfUlp + baseTol) {
        if (Math.abs(c.val - p.val) > (isProportion ? 0.025 : 0.6)) {
          const key = `efa-cum0:${ctxLabel}:${p.raw}:${c.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            const unit = isProportion ? "" : "%";
            findings.push({
              id: `psych-efa-ss-${findings.length + 1}`,
              detector: "psych_efa_ss_variance",
              label: `Factor 1 cumulative variance contradicts Factor 1 % variance (${ctxLabel})`,
              severity: Math.abs(c.val - p.val) > (isProportion ? 0.08 : 3.0) ? "CRITICAL" : "HIGH",
              excerpt: excerpt.slice(0, 190),
              reported: `Factor 1 % Var = ${p.raw}${unit}, Cumulative = ${c.raw}${unit}`,
              computed: `Factor 1 Cumulative must equal ${p.raw}${unit}`,
              explanation: `For the first factor/component, cumulative variance explained must identically equal Factor 1 variance explained (${p.raw}${unit}), contradicting printed ${c.raw}${unit}.`,
              assumption: "Applies when Variance % and Cumulative % columns/rows represent the same ordered factors.",
            });
          }
        }
        return;
      }

      if (j > 0) {
        const prevC = cums[j - 1];
        if (!prevC) continue;
        const stepExpected = prevC.val + p.val;
        const stepDiff = Math.abs(c.val - stepExpected);
        const stepTol = prevC.halfUlp + p.halfUlp + c.halfUlp + baseTol;
        if (c.val < prevC.val - prevC.halfUlp - c.halfUlp - (isProportion ? 0.005 : 0.1)) {
          const key = `efa-cum-dec:${ctxLabel}:${j}:${prevC.raw}:${c.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            const unit = isProportion ? "" : "%";
            findings.push({
              id: `psych-efa-ss-${findings.length + 1}`,
              detector: "psych_efa_ss_variance",
              label: `EFA/PCA cumulative variance decreases from Factor ${j} to Factor ${j + 1} (${ctxLabel})`,
              severity: "CRITICAL",
              excerpt: excerpt.slice(0, 190),
              reported: `Cum_${j} = ${prevC.raw}${unit}, Cum_${j + 1} = ${c.raw}${unit} (% Var_${j + 1} = ${p.raw}${unit})`,
              computed: `Cum_${j + 1} = ${prevC.raw} + ${p.raw} = ${stepExpected.toFixed(isProportion ? 3 : 2)}${unit}`,
              explanation: `Cumulative variance explained must be monotonically non-decreasing; printed value drops from ${prevC.raw}${unit} to ${c.raw}${unit}.`,
              assumption: "Applies to sequential factors in one EFA/PCA variance summary.",
            });
          }
          break;
        }
        if (stepDiff > stepTol && diff > tol) {
          const majorGap = isProportion ? 0.025 : 0.8;
          if (stepDiff > majorGap && diff > majorGap) {
            const key = `efa-cum-step:${ctxLabel}:${j}:${prevC.raw}:${p.raw}:${c.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const unit = isProportion ? "" : "%";
              findings.push({
                id: `psych-efa-ss-${findings.length + 1}`,
                detector: "psych_efa_ss_variance",
                label: `EFA/PCA cumulative variance arithmetic mismatch at Factor ${j + 1} (${ctxLabel})`,
                severity: stepDiff > (isProportion ? 0.08 : 3.0) ? "CRITICAL" : "HIGH",
                excerpt: excerpt.slice(0, 190),
                reported: `Cum_${j} = ${prevC.raw}${unit}, %Var_${j + 1} = ${p.raw}${unit}, Cum_${j + 1} = ${c.raw}${unit}`,
                computed: `Cum_${j} + %Var_${j + 1} = ${stepExpected.toFixed(isProportion ? 3 : 2)}${unit} (running sum = ${runningVal.toFixed(isProportion ? 3 : 2)}${unit})`,
                explanation: `Cumulative variance at Factor ${j + 1} must satisfy Cum_${j + 1} = Cum_${j} + %Var_${j + 1} = ${stepExpected.toFixed(isProportion ? 3 : 2)}${unit}, contradicting printed ${c.raw}${unit} (discrepancy ${stepDiff.toFixed(isProportion ? 3 : 2)}${unit}).`,
                assumption: "Applies when Variance % and Cumulative % report the same ordered factors without omitted intermediate factors.",
              });
            }
          }
        }
      }
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;

    const { hdr, dataStart } = buildEffectiveHeaders(lines, i);
    if (hdr.length >= 3) {
      const blocks: Array<{ pctCol: number; cumCol: number; eigCol: number }> = [];
      for (let c = 0; c < hdr.length; c++) {
        const h = hdr[c] ?? "";
        if (
          /^(?:%?\s*(?:of\s+)?variance(?:\s+explained)?(?:\s*\(%\))?|percentage\s+(?:of\s+)?variance(?:\s+ratio)?|variance\s*(?:\(%\)|%)|the\s+contribution\s+rate\s+of\s+variance\/?%|contribution\s+rate\s*(?:\(%\)|\/?%)|proportion\s+var(?:iance)?)$/i.test(
            h,
          )
        ) {
          const nextH = hdr[c + 1] ?? "";
          if (
            /^(?:cumulative(?:\s+%|\s+variance|\s+percentage(?:\s+of\s+variance)?|\s+var\.?|\s+proportion)?(?:\s*\(%\))?|accumulate(?:d)?\s*(?:%|contribution\s+rate\/?%))$/i.test(
              nextH,
            )
          ) {
            const prevH = c > 0 ? (hdr[c - 1] ?? "") : "";
            const eigCol =
              /^(?:total|eigenvalue(?:\s+root)?|initial\s+eigenvalues?|ss\s+loadings?|aggregate)$/i.test(
                prevH,
              )
                ? c - 1
                : -1;
            blocks.push({ pctCol: c, cumCol: c + 1, eigCol });
          }
        }
      }

      if (blocks.length > 0) {
        const prevLine = lines[i - 1] ?? "";
        const firstData = (lines[dataStart] ?? "").split("\t").map((x) => x.trim());
        const hasOffset =
          (blocks[0]?.eigCol === 0 || blocks[0]?.pctCol === 0) &&
          (/^(?:component|factor|principal\s+component|ingredient)\b/i.test(prevLine.trim()) ||
            (firstData.length === hdr.length + 1 && /^(?:1|pc1|f1|comp\s*1)$/i.test(firstData[0] ?? "")));
        const colOff = hasOffset ? 1 : 0;

        for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
          const blk = blocks[bIdx];
          if (!blk) continue;
          const isProp = /proportion/i.test(hdr[blk.pctCol] ?? "");
          let pcts: NumVal[] = [];
          let cums: NumVal[] = [];
          let rowExcerpts: string[] = [];
          let expectedFactorIdx = 1;
          let skippedFactor = false;

          const flushRun = (subIdx: number): void => {
            if (!skippedFactor && pcts.length >= 2) {
              const propScale = isProp && pcts.every((x) => x.val <= 1.01 && !x.isPercent);
              const label = blocks.length > 1 ? `Block ${bIdx + 1}` : subIdx > 0 ? `Subtable ${subIdx + 1}` : "Table";
              checkCumSequence(pcts, cums, rowExcerpts.slice(0, 4).join(" | "), label, propScale);
            }
            pcts = [];
            cums = [];
            rowExcerpts = [];
            expectedFactorIdx = 1;
            skippedFactor = false;
          };

          let subIdx = 0;
          for (let r = dataStart; r < Math.min(lines.length, dataStart + 60); r++) {
            const rl = lines[r] ?? "";
            if (!rl.includes("\t")) break;
            const cells = stripTrailingEmpty(rl.split("\t").map((x) => x.trim()));
            if (isNewPanelOrSubtableRow(cells)) break;
            const firstCell = cells[0] ?? "";
            if (/^(?:total|sum|note|extraction|rotation|kmo)/i.test(firstCell)) break;

            const factorToken =
              /^(?:(?:pc|f|factor|component|comp\.?)\s*)?\d{1,2}$/i.test(firstCell)
                ? firstCell
                : /^(?:(?:pc|f|factor|component|comp\.?)\s*)?\d{1,2}$/i.test(cells[1] ?? "")
                  ? (cells[1] ?? "")
                  : "";
            const factorNumM = factorToken.match(/(\d{1,2})$/);
            if (factorNumM?.[1]) {
              const fNum = Number(factorNumM[1]);
              if (pcts.length > 0 && fNum === 1) {
                flushRun(subIdx);
                subIdx++;
              } else if (pcts.length > 0 && fNum !== expectedFactorIdx) {
                skippedFactor = true;
              }
              expectedFactorIdx = fNum + 1;
            }

            const pCell = parseNum(cells[blk.pctCol + colOff] ?? "");
            const cCell = parseNum(cells[blk.cumCol + colOff] ?? "");
            if (!pCell || !cCell) {
              if (pcts.length > 0) {
                flushRun(subIdx);
                subIdx++;
              }
              continue;
            }
            pcts.push(pCell);
            cums.push(cCell);
            rowExcerpts.push(rl.replace(/\s+/g, " ").trim());
          }
          flushRun(subIdx);
        }
      }
    }

    const cells1 = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (cells1.length >= 3 && isPctVarRowLabel(cells1[0] ?? "")) {
      const nextLine = lines[i + 1] ?? "";
      if (nextLine.includes("\t")) {
        const cells2 = stripTrailingEmpty(nextLine.split("\t").map((c) => c.trim()));
        if (cells2.length >= 3 && isCumVarRowLabel(cells2[0] ?? "")) {
          const pcts: NumVal[] = [];
          const cums: NumVal[] = [];
          const maxC = Math.min(cells1.length, cells2.length);
          for (let c = 1; c < maxC; c++) {
            const raw1 = cells1[c] ?? "";
            const raw2 = cells2[c] ?? "";
            if (/^total/i.test(raw1) || /^total/i.test(raw2)) break;
            const p = parseNum(raw1);
            const cu = parseNum(raw2);
            if (!p || !cu) {
              if (pcts.length > 0) break;
              continue;
            }
            pcts.push(p);
            cums.push(cu);
          }
          if (pcts.length >= 2) {
            const isProp =
              /proportion/i.test(cells1[0] ?? "") &&
              pcts.every((x) => x.val <= 1.01 && !x.isPercent) &&
              cums.every((x) => x.val <= 1.05 && !x.isPercent);
            checkCumSequence(
              pcts,
              cums,
              `${line.replace(/\s+/g, " ").trim()} | ${nextLine.replace(/\s+/g, " ").trim()}`,
              "Summary rows",
              isProp,
            );
          }
        }
      }
    }

    if (cells1.length >= 3 && isSsRowLabel(cells1[0] ?? "")) {
      const localCtx = lines
        .slice(Math.max(0, i - 45), Math.min(lines.length, i + 12))
        .join(" ");
      if (OBLIQUE_CUE_RE.test(localCtx)) continue;

      const ssNums: Array<{ col: number; val: NumVal }> = [];
      for (let c = 1; c < cells1.length; c++) {
        const n = parseNum(cells1[c] ?? "");
        if (n && n.val > 0 && !n.isPercent) {
          ssNums.push({ col: c, val: n });
        }
      }
      if (ssNums.length === 0) continue;

      const itemRows: string[][] = [];
      for (let r = i - 1; r >= Math.max(0, i - 120); r--) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const rc = stripTrailingEmpty(rl.split("\t").map((x) => x.trim()));
        const numHits = ssNums.filter((s) => {
          const v = parseNum(rc[s.col] ?? "");
          return v !== null && Math.abs(v.val) <= 1.05 && !v.isPercent;
        }).length;
        if (numHits === 0) {
          if (itemRows.length > 0) break;
          continue;
        }
        itemRows.push(rc);
      }

      if (itemRows.length >= 4) {
        const pItems = itemRows.length;
        const nextLine = lines[i + 1] ?? "";
        const nextCells = nextLine.includes("\t")
          ? stripTrailingEmpty(nextLine.split("\t").map((x) => x.trim()))
          : [];
        const hasPropNext = isPctVarRowLabel(nextCells[0] ?? "");

        for (const s of ssNums) {
          let sumSq = 0;
          let loSq = 0;
          let hiSq = 0;
          let blankCnt = 0;
          let badCell = false;
          for (const rc of itemRows) {
            const raw = rc[s.col] ?? "";
            if (isBlankOrSuppressedCell(raw)) {
              blankCnt++;
              continue;
            }
            const v = parseNum(raw);
            if (!v || Math.abs(v.val) > 1.05) {
              badCell = true;
              break;
            }
            const a = Math.abs(v.val);
            sumSq += a * a;
            loSq += Math.max(0, a - v.halfUlp) ** 2;
            hiSq += (a + v.halfUlp) ** 2;
          }
          if (!badCell && blankCnt === 0) {
            const tol = s.val.halfUlp + 0.05 * pItems * 0.05 + 0.08;
            if (s.val.val < loSq - tol || s.val.val > hiSq + tol) {
              const diff = Math.abs(s.val.val - sumSq);
              if (diff > 0.15) {
                const key = `efa-col-ss:${i}:${s.col}:${s.val.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `psych-efa-ss-${findings.length + 1}`,
                    detector: "psych_efa_ss_variance",
                    label: `Orthogonal column SS loadings contradicts Σλ² (col ${s.col})`,
                    severity: diff > 0.5 ? "CRITICAL" : "HIGH",
                    excerpt: line.replace(/\s+/g, " ").trim().slice(0, 190),
                    reported: `SS loadings = ${s.val.raw} across ${pItems} items`,
                    computed: `Σλ² = ${sumSq.toFixed(3)} (interval [${loSq.toFixed(3)}, ${hiSq.toFixed(3)}])`,
                    explanation: `In an orthogonal loading table with all ${pItems} item loadings printed, column SS loadings must equal Σλ² = ${sumSq.toFixed(3)}, contradicting reported ${s.val.raw}.`,
                    assumption:
                      "Applies to orthogonal EFA/PCA loading tables where all item rows are shown without suppressed loadings.",
                  });
                }
              }
            }
          }

          if (hasPropNext) {
            const pv = parseNum(nextCells[s.col] ?? "");
            if (pv && pv.val > 0) {
              const isProp = /proportion/i.test(nextCells[0] ?? "") && pv.val <= 1.01 && !pv.isPercent;
              const expected = isProp ? s.val.val / pItems : computeVariancePctFromSs(s.val.val, pItems);
              const loExp = isProp
                ? Math.max(0, s.val.val - s.val.halfUlp) / pItems
                : computeVariancePctFromSs(Math.max(0, s.val.val - s.val.halfUlp), pItems);
              const hiExp = isProp
                ? (s.val.val + s.val.halfUlp) / pItems
                : computeVariancePctFromSs(s.val.val + s.val.halfUlp, pItems);
              const tol = pv.halfUlp + (isProp ? 0.02 : 0.8);
              if (pv.val < loExp - tol || pv.val > hiExp + tol) {
                const diff = Math.abs(pv.val - expected);
                if (diff > (isProp ? 0.03 : 1.5)) {
                  const key = `efa-ss-pct:${i}:${s.col}:${s.val.raw}:${pv.raw}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    const unit = isProp ? "" : "%";
                    findings.push({
                      id: `psych-efa-ss-${findings.length + 1}`,
                      detector: "psych_efa_ss_variance",
                      label: `SS loadings / p contradicts reported variance explained (col ${s.col})`,
                      severity: diff > (isProp ? 0.08 : 4.0) ? "CRITICAL" : "HIGH",
                      excerpt: `${line.replace(/\s+/g, " ").trim().slice(0, 95)} | ${nextLine.replace(/\s+/g, " ").trim().slice(0, 95)}`,
                      reported: `SS = ${s.val.raw}, Var = ${pv.raw}${unit} (p = ${pItems} items)`,
                      computed: `SS / p = ${expected.toFixed(isProp ? 3 : 2)}${unit}`,
                      explanation: `With p = ${pItems} standardized items in the table, SS = ${s.val.raw} explains ${expected.toFixed(isProp ? 3 : 2)}${unit} of total variance, contradicting printed ${pv.raw}${unit}.`,
                      assumption:
                        "Applies when SS loadings and Proportion/Variance % come from the same extraction stage over the p tabulated standardized items.",
                    });
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  return findings;
}

function isCronbachAlphaHeader(h: string): boolean {
  const s = h.trim();
  if (/deleted|removed|dropped|change|diff|if\s+item|range|ci|95%|icc|kmo|item[- ]?(?:total|rest)|citc|slope|discrim/i.test(s)) {
    return false;
  }
  return /^(?:cronbach(?:['’`´]?s)?\s*(?:alpha|α)|(?:raw\s+|standardized\s+|standardised\s+|ordinal\s+)?(?:cronbach(?:['’`´]?s)?\s*)?(?:alpha|α)|α\s*(?:cronbach|std|raw)?|std\.?\s*alpha|raw_alpha|internal\s+consistency(?:\s*\(?α\)?)?)(?:\s*\([^)]*\))?$/i.test(
    s,
  );
}

function isMeanInterItemRHeader(h: string): boolean {
  const s = h.trim();
  if (/range|min|max|cov(?:ariance)?|sd|variance|median|item[- ]?(?:total|rest)/i.test(s)) {
    return false;
  }
  return /^(?:(?:mean|average|avg\.?)\s+inter[- ]?item\s+cor(?:r(?:elation)?s?|r\.?)|mean\s+iic|average\s+iic|mic|r\s*bar|average_r|mean\s+r(?:\s*\(inter[- ]?item\))?|inter[- ]?item\s+cor(?:r(?:elation)?s?)?\s*\((?:mean|average|m)\))(?:\s*\([^)]*\))?$/i.test(
    s,
  );
}

function isItemCountHeader(h: string): boolean {
  const s = h.trim();
  if (/sample|participant|subject|respondent|patient|case|observation/i.test(s)) {
    return false;
  }
  return /^(?:no\.?\s*of\s*items?|number\s+of\s+items?|#\s*(?:of\s+)?items?|items?\s*(?:n|count|number)|n\s*items?|k(?:\s*items?)?|item\s+count|items)(?:\s*\([^)]*\))?$/i.test(
    s,
  );
}

function extractInlineItemCount(label: string): number | null {
  const m = label.match(/\(\s*(?:k\s*=\s*|n\s*=\s*)?(\d{1,3})\s*items?\s*\)/i);
  if (m?.[1]) {
    const k = Number(m[1]);
    if (Number.isInteger(k) && k >= 2 && k <= 200) return k;
  }
  const m2 = label.match(/\(\s*k\s*=\s*(\d{1,3})\s*\)/i);
  if (m2?.[1]) {
    const k = Number(m2[1]);
    if (Number.isInteger(k) && k >= 2 && k <= 200) return k;
  }
  return null;
}

export function scanAlphaMeanInterItemR(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/inter[- ]?item|cronbach|std\.?\s*alpha|average_r|\bmic\b/i.test(norm)) {
    return findings;
  }

  const docHasPolychoric = /\b(?:polychoric|tetrachoric)\s+(?:inter[- ]?item\s+)?cor(?:r(?:elation)?s?)?/i.test(norm);
  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;

    const { hdr, dataStart } = buildEffectiveHeaders(lines, i);
    if (hdr.length < 2) continue;

    const alphaCol = hdr.findIndex((h) => isCronbachAlphaHeader(h));
    const rCol = hdr.findIndex((h) => isMeanInterItemRHeader(h));
    const kCol = hdr.findIndex((h) => isItemCountHeader(h));

    if (alphaCol === -1 && rCol === -1) continue;

    const localCtx = lines.slice(Math.max(0, i - 6), Math.min(lines.length, i + 6)).join(" ");
    const alphaHdr = alphaCol !== -1 ? (hdr[alphaCol] ?? "") : "";
    const isBareAlphaHdr = /^(?:α|alpha)$/i.test(alphaHdr.trim());
    if (
      alphaCol !== -1 &&
      isBareAlphaHdr &&
      (isIrtHeaderSet(hdr) || IRT_TABLE_CUE_RE.test(localCtx))
    ) {
      continue;
    }

    const isItemLevelTable =
      kCol === -1 &&
      hdr.some((h) => /item[- ]?(?:test|rest|total)|if\s+item\s+deleted|citc/i.test(h));
    const isStdAlpha =
      alphaCol !== -1 &&
      /std|standardi[sz]ed/i.test(alphaHdr);
    const isOrdinalAlpha =
      alphaCol !== -1 &&
      /ordinal|polychoric|tetrachoric/i.test(alphaHdr);
    const ctxHasCovariance = /\binter[- ]?item\s+covariance/i.test(localCtx);

    const parsedRows: Array<{
      rowIdx: number;
      rl: string;
      rowLabel: string;
      alpha: NumVal | null;
      meanR: NumVal | null;
      kCell: string;
    }> = [];

    for (let r = dataStart; r < Math.min(lines.length, dataStart + 100); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      if (cells.length < 2) continue;
      if (isNewPanelOrSubtableRow(cells)) break;
      const rowLabel = cells[0] || `Row ${r - dataStart + 1}`;
      if (/^(?:n|sample\s+size|deviation\w*|bias|s\.?e\.?|s\.?d\.?|notes?)(?:\s+[a-c])?$/i.test(rowLabel.trim())) continue;

      const colOff = resolveColOffset(hdr, cells);
      if (colOff === null) continue;

      const alpha =
        alphaCol !== -1 ? parseLeadingNum(cells[alphaCol + colOff] ?? "") : null;
      const meanR =
        rCol !== -1 ? parseLeadingNum(cells[rCol + colOff] ?? "") : null;
      const kCell = kCol !== -1 ? (cells[kCol + colOff] ?? "") : "";
      parsedRows.push({ rowIdx: r, rl, rowLabel, alpha, meanR, kCell });
    }

    if (parsedRows.length === 0) continue;

    const alphaNums = parsedRows.map((x) => x.alpha).filter((x): x is NumVal => x !== null);
    const alphaUnitFrac =
      alphaNums.length > 0
        ? alphaNums.filter((x) => x.val >= -0.5 && x.val <= 1.005).length / alphaNums.length
        : 0;
    const rNums = parsedRows.map((x) => x.meanR).filter((x): x is NumVal => x !== null);
    const rUnitFrac =
      rNums.length > 0
        ? rNums.filter((x) => x.val >= -1.005 && x.val <= 1.005).length / rNums.length
        : 0;

    for (const row of parsedRows) {
      const { rl, rowLabel, alpha, meanR, kCell } = row;

      if (
        alpha &&
        !alpha.isPercent &&
        alpha.decimals >= 1 &&
        alphaUnitFrac >= 0.5 &&
        alpha.val > 1.005 &&
        alpha.val <= 2.5
      ) {
        const key = `alpha-gt1:${rowLabel}:${alpha.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-alpha-r-${findings.length + 1}`,
            detector: "psych_alpha_mean_r",
            label: `Impossible Cronbach's α > 1 (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 190),
            reported: `Cronbach's α = ${alpha.raw}`,
            computed: "α ≤ 1.000",
            explanation: `Cronbach's alpha is bounded above by 1.000; printed α = ${alpha.raw} is mathematically impossible.`,
            assumption: "Applies to Cronbach's α on the standard [−∞, 1] reliability scale.",
          });
        }
      }

      if (
        meanR &&
        !meanR.isPercent &&
        meanR.decimals >= 1 &&
        rUnitFrac >= 0.5 &&
        !ctxHasCovariance &&
        Math.abs(meanR.val) > 1.005 &&
        Math.abs(meanR.val) <= 2.5
      ) {
        const key = `meanr-gt1:${rowLabel}:${meanR.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-alpha-r-${findings.length + 1}`,
            detector: "psych_alpha_mean_r",
            label: `Impossible mean inter-item correlation |r̄| > 1 (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 190),
            reported: `Mean inter-item r = ${meanR.raw}`,
            computed: "−1.000 ≤ r̄ ≤ 1.000",
            explanation: `Mean inter-item correlation r̄ is an average of Pearson/polychoric correlations in [−1, 1] and cannot exceed 1 in magnitude (printed ${meanR.raw}).`,
            assumption: "Applies to mean inter-item correlation columns (not unstandardized inter-item covariances).",
          });
        }
      }

      if (isItemLevelTable || ctxHasCovariance || !alpha || !meanR) continue;
      if (alpha.isPercent || meanR.isPercent) continue;
      if (alpha.val > 1.005 || Math.abs(meanR.val) > 1.005) continue;
      if (docHasPolychoric && !isOrdinalAlpha) continue;

      let kVal: number | null = null;
      if (kCol !== -1) {
        const kn = parseNum(kCell);
        if (kn && Number.isInteger(kn.val) && kn.val >= 2 && kn.val <= 200) {
          kVal = kn.val;
        }
      }
      if (kVal === null) {
        kVal = extractInlineItemCount(rowLabel);
      }
      if (kVal === null) continue;

      if (meanR.val > 0.05 && alpha.val < -0.02) {
        const expected = computeStandardizedAlpha(kVal, meanR.val);
        const key = `alpha-r-sign:${rowLabel}:${kVal}:${meanR.raw}:${alpha.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-alpha-r-${findings.length + 1}`,
            detector: "psych_alpha_mean_r",
            label: `Negative Cronbach's α contradicts positive mean inter-item r (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 190),
            reported: `k = ${kVal}, r̄ = ${meanR.raw}, α = ${alpha.raw}`,
            computed: `α_std = k·r̄ / (1 + (k−1)·r̄) = ${expected.toFixed(3)}`,
            explanation: `With k = ${kVal} items and positive mean inter-item correlation r̄ = ${meanR.raw}, standardized alpha is ${expected.toFixed(3)}, contradicting negative α = ${alpha.raw}.`,
            assumption: "Applies when k, mean inter-item r, and α describe the same scale.",
          });
        }
        continue;
      }

      if (meanR.val <= 0 || meanR.val >= 0.995) continue;

      const rLo = Math.max(0.0001, meanR.val - meanR.halfUlp);
      const rHi = Math.min(0.9999, meanR.val + meanR.halfUlp);
      const aLo = computeStandardizedAlpha(kVal, rLo);
      const aHi = computeStandardizedAlpha(kVal, rHi);
      const aMid = computeStandardizedAlpha(kVal, meanR.val);
      if (!Number.isFinite(aMid)) continue;

      const margin = isStdAlpha ? 0.035 : 0.085;
      if (
        alpha.val + alpha.halfUlp < aLo - margin ||
        alpha.val - alpha.halfUlp > aHi + margin
      ) {
        const diff = Math.abs(alpha.val - aMid);
        const key = `alpha-meanr:${rowLabel}:${kVal}:${meanR.raw}:${alpha.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-alpha-r-${findings.length + 1}`,
            detector: "psych_alpha_mean_r",
            label: `Cronbach's α contradicts k and mean inter-item r (${rowLabel})`,
            severity: diff > 0.14 ? "CRITICAL" : "HIGH",
            excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 190),
            reported: `k = ${kVal}, r̄ = ${meanR.raw}, α = ${alpha.raw}`,
            computed: `α_std = k·r̄ / (1 + (k−1)·r̄) = ${aMid.toFixed(3)} (interval [${aLo.toFixed(3)}, ${aHi.toFixed(3)}])`,
            explanation: `By the Spearman–Brown / standardized alpha identity (Revelle, psych::alpha), k = ${kVal} items with mean inter-item correlation r̄ = ${meanR.raw} implies α_std = ${aMid.toFixed(3)}, contradicting reported α = ${alpha.raw} (gap ${diff.toFixed(3)}).`,
            assumption: isStdAlpha
              ? "Applies to standardized Cronbach's α and mean inter-item correlation on the same k-item scale."
              : "Allows up to ±0.085 raw-vs-standardized variance heterogeneity; flags larger contradictions on the same k-item scale.",
          });
        }
      }
    }
  }

  return findings;
}

function isGuttmanL1Header(h: string): boolean {
  const s = h.trim();
  if (/range|ci|95%|deleted/i.test(s)) return false;
  return /^(?:(?:guttman(?:['’`´]?s)?\s*)?(?:lambda|λ)\s*[-_.]?\s*1|guttman\s*1)(?:\s*\([^)]*\))?$/i.test(
    s,
  );
}

function isGuttmanL2Header(h: string): boolean {
  const s = h.trim();
  if (/range|ci|95%|deleted/i.test(s)) return false;
  return /^(?:(?:guttman(?:['’`´]?s)?\s*)?(?:lambda|λ)\s*[-_.]?\s*2|guttman\s*2)(?:\s*\([^)]*\))?$/i.test(
    s,
  );
}

function isGuttmanMaxL4Header(h: string): boolean {
  const s = h.trim();
  if (/range|ci|95%|deleted/i.test(s)) return false;
  return /^(?:(?:max(?:imum)?\s+)?(?:guttman(?:['’`´]?s)?\s*)?(?:lambda|λ)\s*[-_.]?\s*4\s*\(?max(?:imum)?\)?|max(?:imum)?\s+(?:split[- ]?half\s+)?(?:guttman(?:['’`´]?s)?\s*)?(?:lambda|λ)\s*[-_.]?\s*4|glb|greatest\s+lower\s+bound)(?:\s*\([^)]*\))?$/i.test(
    s,
  );
}

function isGuttmanL6Header(h: string): boolean {
  const s = h.trim();
  if (/range|ci|95%|deleted/i.test(s)) return false;
  return /^(?:(?:guttman(?:['’`´]?s)?\s*)?(?:lambda|λ)\s*[-_.]?\s*6|guttman\s*6)(?:\s*\([^)]*\))?$/i.test(
    s,
  );
}

function isOmegaTotalHeader(h: string): boolean {
  const s = h.trim();
  if (
    /hierarch|ω\s*_?\s*h|omega\s*[-_ ]?h\b|ω\s*hs|omega\s*[-_ ]?hs|subscale\s*h|relative|squared|ω\s*(?:\^?2|²)|omega\s*(?:\^?2|²|squared)|range|ci|95%|deleted|diff/i.test(
      s,
    )
  ) {
    return false;
  }
  return /^(?:(?:mcdonald(?:['’`´]?s)?\s*)?(?:total\s+)?(?:omega|ω)(?:\s*(?:total|t|_t))?|ω\s*_?\s*t|omega\s*[-_ ]?t|ω\s*mcdonald)(?:\s*\([^)]*\))?$/i.test(
    s,
  );
}

function isExplicitOmegaTotalHeader(h: string): boolean {
  return /(?:total|ω\s*_?\s*t|omega\s*[-_ ]?t)/i.test(h);
}

function isAlphaOmegaPackedHeader(h: string): boolean {
  const s = h.trim();
  if (/ω\s*_?\s*h|omega\s*[-_ ]?h|hierarch/i.test(s)) return false;
  return /^(?:α|alpha)\s*\/\s*(?:ω|omega)(?:\s*t)?$/i.test(s);
}

function isAlphaRowLabel(s: string): boolean {
  const t = s.trim();
  if (/deleted|removed|if\s+item|range|ci|ordinal|polychoric/i.test(t)) return false;
  return /^(?:cronbach(?:['’`´]?s)?\s*(?:alpha|α)|guttman(?:['’`´]?s)?\s*(?:lambda|λ)\s*[-_.]?\s*3(?:\s*\([^)]*\))?|raw\s+alpha|α|alpha)(?:\s*\([^)]*\))?$/i.test(
    t,
  );
}

function isOmegaTotalRowLabel(s: string): boolean {
  const t = s.trim();
  if (/hierarch|ω\s*_?\s*h|omega\s*[-_ ]?h|ω\s*hs|relative|squared|ω\s*2|ω²|range|ci/i.test(t)) {
    return false;
  }
  return /^(?:mcdonald(?:['’`´]?s)?\s*(?:total\s+)?(?:omega|ω)(?:\s*(?:total|t))?|omega\s+total|total\s+omega|ω\s*_?\s*t|ω|omega)(?:\s*\([^)]*\))?$/i.test(
    t,
  );
}

function findNearestAlphaCol(hdr: string[], targetCol: number, alphaCols: number[]): number {
  let best = -1;
  let bestDist = 4;
  for (const ac of alphaCols) {
    const dist = Math.abs(ac - targetCol);
    if (dist > 0 && dist < bestDist) {
      const lo = Math.min(ac, targetCol);
      const hi = Math.max(ac, targetCol);
      let crossesGroupBoundary = false;
      for (let c = lo + 1; c < hi; c++) {
        if (/^(?:m|mean|sd|n|r\s*xx|sem)$/i.test((hdr[c] ?? "").trim())) {
          crossesGroupBoundary = true;
          break;
        }
      }
      if (!crossesGroupBoundary) {
        best = ac;
        bestDist = dist;
      }
    }
  }
  return best;
}

export function scanGuttmanAlphaOmega(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/guttman|lambda\s*[-_.]?\s*[1246]|λ\s*[-_.]?\s*[1246]|mcdonald|omega|ω|\bglb\b/i.test(norm)) {
    return findings;
  }

  const docHasJasp = /\bjasp\b/i.test(norm);
  const lines = norm.split(/\r?\n/);

  const checkReliabilityRow = (
    l1: NumVal | null,
    alpha: NumVal | null,
    l2: NumVal | null,
    maxL4: NumVal | null,
    l6: NumVal | null,
    omega: NumVal | null,
    omegaIsExplicitTotal: boolean,
    rowLabel: string,
    excerpt: string,
    ctx: string,
    allowBoundsCheck: { l2: boolean; maxL4: boolean; l6: boolean; omega: boolean },
  ): void => {
    const checkUpperBound = (v: NumVal | null, name: string, allowed: boolean): void => {
      if (!allowed || !v || v.isPercent || v.decimals === 0) return;
      if (v.val > 1.005 && v.val <= 2.5) {
        const key = `rel-gt1:${name}:${rowLabel}:${v.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-gutt-om-${findings.length + 1}`,
            detector: "psych_guttman_alpha_omega",
            label: `Impossible reliability ${name} > 1 (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 190),
            reported: `${name} = ${v.raw}`,
            computed: `${name} ≤ 1.000`,
            explanation: `Reliability coefficient ${name} is bounded above by 1.000; printed value ${v.raw} is mathematically impossible.`,
            assumption: "Applies to reliability coefficients on the standard [0, 1] scale.",
          });
        }
      }
    };

    checkUpperBound(l2, "Guttman λ₂", allowBoundsCheck.l2);
    checkUpperBound(maxL4, "Guttman λ₄/GLB", allowBoundsCheck.maxL4);
    checkUpperBound(l6, "Guttman λ₆", allowBoundsCheck.l6);
    checkUpperBound(omega, "McDonald ω", allowBoundsCheck.omega);

    const mixedScaleCue = /\b(?:polychoric|tetrachoric|ordinal\s+alpha|categorical\s+omega|nonlinear\s+sem)\b/i.test(ctx);

    if (
      l1 &&
      alpha &&
      !l1.isPercent &&
      !alpha.isPercent &&
      !mixedScaleCue &&
      l1.val >= 0 &&
      l1.val <= 1.005 &&
      alpha.val >= 0 &&
      alpha.val <= 1.005
    ) {
      const gap = l1.val - alpha.val;
      const tol = l1.halfUlp + alpha.halfUlp + 0.02;
      if (gap > tol) {
        const key = `gutt-l1-l3:${rowLabel}:${l1.raw}:${alpha.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-gutt-om-${findings.length + 1}`,
            detector: "psych_guttman_alpha_omega",
            label: `Guttman inequality violated: λ₁ > α (λ₃) (${rowLabel})`,
            severity: gap > 0.05 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 190),
            reported: `Guttman λ₁ = ${l1.raw}, α (λ₃) = ${alpha.raw}`,
            computed: "Theorem (Guttman 1945): λ₁ ≤ λ₃ (α) = k/(k−1)·λ₁",
            explanation: `Because λ₃ = k/(k−1)·λ₁ for k ≥ 2 items, Guttman's λ₁ can never exceed Cronbach's α (λ₃); reported λ₁ = ${l1.raw} exceeds α = ${alpha.raw} by ${gap.toFixed(3)}.`,
            assumption: "Applies when λ₁ and λ₃ (α) are computed on the same item covariance matrix.",
          });
        }
      }
    }

    if (
      alpha &&
      l2 &&
      !alpha.isPercent &&
      !l2.isPercent &&
      !mixedScaleCue &&
      alpha.val >= 0 &&
      alpha.val <= 1.005 &&
      l2.val >= 0 &&
      l2.val <= 1.005
    ) {
      const gap = alpha.val - l2.val;
      const tol = alpha.halfUlp + l2.halfUlp + 0.02;
      if (gap > tol) {
        const key = `gutt-l3-l2:${rowLabel}:${alpha.raw}:${l2.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-gutt-om-${findings.length + 1}`,
            detector: "psych_guttman_alpha_omega",
            label: `Guttman inequality violated: α (λ₃) > λ₂ (${rowLabel})`,
            severity: gap > 0.05 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 190),
            reported: `α (λ₃) = ${alpha.raw}, Guttman λ₂ = ${l2.raw}`,
            computed: "Theorem (Guttman 1945): λ₃ (α) ≤ λ₂",
            explanation: `By Guttman's (1945) universal Cauchy–Schwarz theorem, λ₃ (Cronbach's α) can never exceed Guttman's λ₂ on the same covariance matrix; reported α = ${alpha.raw} exceeds λ₂ = ${l2.raw} by ${gap.toFixed(3)}.`,
            assumption:
              "Applies when Cronbach's α and Guttman's λ₂ are computed on the same item covariance/correlation matrix.",
          });
        }
      }
    }

    if (
      l2 &&
      maxL4 &&
      !l2.isPercent &&
      !maxL4.isPercent &&
      l2.val >= 0 &&
      l2.val <= 1.005 &&
      maxL4.val >= 0 &&
      maxL4.val <= 1.005
    ) {
      const gap = l2.val - maxL4.val;
      const tol = l2.halfUlp + maxL4.halfUlp + 0.02;
      if (gap > tol) {
        const key = `gutt-l2-l4:${rowLabel}:${l2.raw}:${maxL4.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-gutt-om-${findings.length + 1}`,
            detector: "psych_guttman_alpha_omega",
            label: `Guttman inequality violated: λ₂ > max λ₄ / GLB (${rowLabel})`,
            severity: gap > 0.05 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 190),
            reported: `Guttman λ₂ = ${l2.raw}, max λ₄/GLB = ${maxL4.raw}`,
            computed: "Theorem (Guttman 1945): λ₂ ≤ max λ₄ ≤ GLB",
            explanation: `Guttman's maximum split-half λ₄ and GLB dominate λ₂; printed λ₂ = ${l2.raw} exceeds ${maxL4.raw} by ${gap.toFixed(3)}.`,
            assumption:
              "Applies when the compared index is maximum split-half λ₄ or Greatest Lower Bound (GLB).",
          });
        }
      }
    }

    const omegaExclusion =
      /\b(?:hierarch(?:ical)?|bifactor|ω\s*_?\s*h\b|omega\s*[-_ ]?h\b|correlated\s+(?:error|residual|uniqueness)|residual\s+covariance|error\s+covariance|multidimensional|second[- ]?order|higher[- ]?order|polychoric|tetrachoric|categorical\s+omega|ordinal\s+alpha|nonlinear)\b/i.test(
        ctx,
      ) ||
      (!omegaIsExplicitTotal && docHasJasp);

    if (
      alpha &&
      omega &&
      !alpha.isPercent &&
      !omega.isPercent &&
      !omegaExclusion &&
      alpha.val >= 0.1 &&
      alpha.val <= 1.005 &&
      omega.val >= 0.05 &&
      omega.val <= 1.005
    ) {
      const gap = alpha.val - omega.val;
      const baseGap = omegaIsExplicitTotal ? 0.065 : 0.1;
      const tol = alpha.halfUlp + omega.halfUlp + baseGap;
      if (gap > tol) {
        const key = `alpha-gt-omega:${rowLabel}:${alpha.raw}:${omega.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-gutt-om-${findings.length + 1}`,
            detector: "psych_guttman_alpha_omega",
            label: `Cronbach's α substantially exceeds McDonald's ω_t (${rowLabel})`,
            severity: gap > 0.12 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 190),
            reported: `Cronbach's α = ${alpha.raw}, McDonald's ω = ${omega.raw}`,
            computed: `Unidimensional congeneric scale requires ω_t ≥ α (excess = +${gap.toFixed(3)})`,
            explanation: `Under a unidimensional congeneric measurement model without correlated error terms (Revelle & Zinbarg 2009), McDonald's total ω_t ≥ Cronbach's α; printed α = ${alpha.raw} exceeds ω = ${omega.raw} by ${gap.toFixed(3)}.`,
            assumption:
              "Applies to unidimensional scales reporting Cronbach's α and McDonald's total ω_t (excluding ω_h, bifactor models, single-factor misspecified JASP ω on multidimensional scales, and correlated error residuals).",
          });
        }
      }
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;

    const { hdr, dataStart } = buildEffectiveHeaders(lines, i);
    if (hdr.length >= 2) {
      const alphaCols: number[] = [];
      const l1Cols: number[] = [];
      const l2Cols: number[] = [];
      const maxL4Cols: number[] = [];
      const l6Cols: number[] = [];
      const omCols: number[] = [];
      const packedCols: number[] = [];

      for (let c = 0; c < hdr.length; c++) {
        const h = hdr[c] ?? "";
        if (isCronbachAlphaHeader(h)) alphaCols.push(c);
        if (isGuttmanL1Header(h)) l1Cols.push(c);
        if (isGuttmanL2Header(h)) l2Cols.push(c);
        if (isGuttmanMaxL4Header(h)) maxL4Cols.push(c);
        if (isGuttmanL6Header(h)) l6Cols.push(c);
        if (isOmegaTotalHeader(h)) omCols.push(c);
        if (isAlphaOmegaPackedHeader(h)) packedCols.push(c);
      }

      if (
        l2Cols.length > 0 ||
        maxL4Cols.length > 0 ||
        l6Cols.length > 0 ||
        omCols.length > 0 ||
        packedCols.length > 0
      ) {
        const tableRows: Array<{ r: number; rl: string; cells: string[]; colOff: number }> = [];
        let endRow = dataStart;
        for (let r = dataStart; r < Math.min(lines.length, dataStart + 100); r++) {
          const rl = lines[r] ?? "";
          if (!rl.includes("\t")) {
            endRow = r;
            break;
          }
          endRow = r + 1;
          const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
          if (cells.length < 2) continue;
          if (isNewPanelOrSubtableRow(cells)) {
            endRow = r;
            break;
          }
          const colOff = resolveColOffset(hdr, cells);
          if (colOff === null) continue;
          tableRows.push({ r, rl, cells, colOff });
        }

        const ctx = lines
          .slice(Math.max(0, i - 10), Math.min(lines.length, endRow + 12))
          .join(" ");
        const hasReliabilityCtx =
          /reliabilit|cronbach|guttman|mcdonald|internal\s+consistency|omega|alpha/i.test(
            `${hdr.join(" ")} ${ctx}`,
          );
        if (!hasReliabilityCtx) continue;
        if (isIrtHeaderSet(hdr) || IRT_TABLE_CUE_RE.test(ctx)) continue;

        const colIsUnitScale = (col: number): boolean => {
          const vals = tableRows
            .map((row) => parseLeadingNum(row.cells[col + row.colOff] ?? ""))
            .filter((n): n is NumVal => n !== null);
          if (vals.length === 0) return false;
          const inUnit = vals.filter((n) => n.val >= -0.3 && n.val <= 1.005).length;
          return inUnit / vals.length >= 0.5;
        };

        for (const row of tableRows) {
          const rowLabel = row.cells[0] || `Row ${row.r - dataStart + 1}`;
          if (/^(?:n|sample\s+size|deviation\w*|bias|s\.?e\.?|s\.?d\.?|notes?)(?:\s+[a-c])?$/i.test(rowLabel.trim())) continue;
          const rowCtx = `${ctx} ${rowLabel}`;

          for (const l2Col of l2Cols) {
            const nearAlphaCol = findNearestAlphaCol(hdr, l2Col, alphaCols);
            const nearL1Col = l1Cols.find((c) => Math.abs(c - l2Col) <= 3) ?? -1;
            const nearMaxL4Col = maxL4Cols.find((c) => Math.abs(c - l2Col) <= 3) ?? -1;
            checkReliabilityRow(
              nearL1Col !== -1 ? parseLeadingNum(row.cells[nearL1Col + row.colOff] ?? "") : null,
              nearAlphaCol !== -1 ? parseLeadingNum(row.cells[nearAlphaCol + row.colOff] ?? "") : null,
              parseLeadingNum(row.cells[l2Col + row.colOff] ?? ""),
              nearMaxL4Col !== -1 ? parseLeadingNum(row.cells[nearMaxL4Col + row.colOff] ?? "") : null,
              null,
              null,
              false,
              rowLabel,
              row.rl.replace(/\s+/g, " ").trim(),
              rowCtx,
              {
                l2: colIsUnitScale(l2Col),
                maxL4: nearMaxL4Col !== -1 && colIsUnitScale(nearMaxL4Col),
                l6: false,
                omega: false,
              },
            );
          }

          for (const l6Col of l6Cols) {
            checkReliabilityRow(
              null,
              null,
              null,
              null,
              parseLeadingNum(row.cells[l6Col + row.colOff] ?? ""),
              null,
              false,
              rowLabel,
              row.rl.replace(/\s+/g, " ").trim(),
              rowCtx,
              { l2: false, maxL4: false, l6: colIsUnitScale(l6Col), omega: false },
            );
          }

          for (const omCol of omCols) {
            const nearAlphaCol = findNearestAlphaCol(hdr, omCol, alphaCols);
            checkReliabilityRow(
              null,
              nearAlphaCol !== -1 ? parseLeadingNum(row.cells[nearAlphaCol + row.colOff] ?? "") : null,
              null,
              null,
              null,
              parseLeadingNum(row.cells[omCol + row.colOff] ?? ""),
              isExplicitOmegaTotalHeader(hdr[omCol] ?? ""),
              rowLabel,
              row.rl.replace(/\s+/g, " ").trim(),
              rowCtx,
              { l2: false, maxL4: false, l6: false, omega: colIsUnitScale(omCol) },
            );
          }

          for (const pc of packedCols) {
            const cell = (row.cells[pc + row.colOff] ?? "").trim();
            const pm = cell.match(/^(\d*[.,]\d+)\s*\/\s*(\d*[.,]\d+)$/);
            if (pm?.[1] && pm[2]) {
              const a = parseNum(pm[1]);
              const o = parseNum(pm[2]);
              checkReliabilityRow(
                null,
                a,
                null,
                null,
                null,
                o,
                isExplicitOmegaTotalHeader(hdr[pc] ?? ""),
                `${rowLabel} (col ${pc})`,
                row.rl.replace(/\s+/g, " ").trim(),
                rowCtx,
                { l2: false, maxL4: false, l6: false, omega: true },
              );
            }
          }
        }
      }
    }

    const rowCells = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (
      rowCells.length >= 2 &&
      (isGuttmanL1Header(rowCells[0] ?? "") ||
        isAlphaRowLabel(rowCells[0] ?? "") ||
        isGuttmanL2Header(rowCells[0] ?? "") ||
        isOmegaTotalRowLabel(rowCells[0] ?? ""))
    ) {
      let l1Row: string[] | null = null;
      let aRow: string[] | null = null;
      let l2Row: string[] | null = null;
      let maxL4Row: string[] | null = null;
      let l6Row: string[] | null = null;
      let omRow: string[] | null = null;
      let omExplicit = false;
      let endIdx = i;

      for (let k = i; k < Math.min(lines.length, i + 10); k++) {
        const lk = lines[k] ?? "";
        if (!lk.includes("\t")) break;
        const ck = stripTrailingEmpty(lk.split("\t").map((x) => x.trim()));
        const lbl = ck[0] ?? "";
        if (!l1Row && isGuttmanL1Header(lbl)) l1Row = ck;
        else if (!aRow && isAlphaRowLabel(lbl)) aRow = ck;
        else if (!l2Row && isGuttmanL2Header(lbl)) l2Row = ck;
        else if (!maxL4Row && isGuttmanMaxL4Header(lbl)) maxL4Row = ck;
        else if (!l6Row && isGuttmanL6Header(lbl)) l6Row = ck;
        else if (!omRow && isOmegaTotalRowLabel(lbl)) {
          omRow = ck;
          omExplicit = isExplicitOmegaTotalHeader(lbl);
        }
        endIdx = k;
      }

      const foundCount = [l1Row, aRow, l2Row, maxL4Row, l6Row, omRow].filter(Boolean).length;
      if (foundCount >= 2) {
        const ctx = lines
          .slice(Math.max(0, i - 10), Math.min(lines.length, endIdx + 12))
          .join(" ");
        const maxCols = Math.max(
          l1Row?.length ?? 0,
          aRow?.length ?? 0,
          l2Row?.length ?? 0,
          maxL4Row?.length ?? 0,
          l6Row?.length ?? 0,
          omRow?.length ?? 0,
        );
        const colHdr = i > 0 && (lines[i - 1] ?? "").includes("\t")
          ? (lines[i - 1] ?? "").split("\t").map((x) => x.trim())
          : [];
        for (let c = 1; c < maxCols; c++) {
          const ch = colHdr[c] ?? `Col ${c}`;
          if (/diff|difference|change|delta|p[- ]?value|se|n$/i.test(ch)) continue;
          const l1 = l1Row ? parseLeadingNum(l1Row[c] ?? "") : null;
          const a = aRow ? parseLeadingNum(aRow[c] ?? "") : null;
          const l2 = l2Row ? parseLeadingNum(l2Row[c] ?? "") : null;
          const m4 = maxL4Row ? parseLeadingNum(maxL4Row[c] ?? "") : null;
          const l6 = l6Row ? parseLeadingNum(l6Row[c] ?? "") : null;
          const om = omRow ? parseLeadingNum(omRow[c] ?? "") : null;
          const snippet = [l1Row, aRow, l2Row, maxL4Row, omRow]
            .filter((x): x is string[] => x !== null)
            .map((x) => `${x[0]}=${x[c] ?? ""}`)
            .join(" | ");
          checkReliabilityRow(l1, a, l2, m4, l6, om, omExplicit, ch, snippet, `${ctx} ${ch}`, {
            l2: true,
            maxL4: true,
            l6: true,
            omega: true,
          });
        }
        i = endIdx;
      }
    }
  }

  const proseGuttRe =
    /(?:cronbach(?:['’]?s)?\s*(?:alpha|α))\s*(?:=|was|of|:)\s*(0?\.\d{2,4})\b(?:[^.;\n]|\.(?=\d)){0,65}?(?:guttman(?:['’]?s)?\s*(?:lambda|λ)\s*[-_.]?\s*2)\s*(?:=|was|of|:)\s*(0?\.\d{2,4})/gi;
  for (const m of norm.matchAll(proseGuttRe)) {
    const a = parseNum(m[1] ?? "");
    const l2 = parseNum(m[2] ?? "");
    if (!a || !l2) continue;
    const ctx = snippetAt(norm, m.index ?? 0, m[0].length);
    checkReliabilityRow(null, a, l2, null, null, null, false, "prose", ctx, ctx, {
      l2: true,
      maxL4: false,
      l6: false,
      omega: false,
    });
  }

  return findings;
}

export function scanPsychometricsWave7Revelle(text: string): AdvancedFinding[] {
  return [
    ...scanEfaCommunality(text),
    ...scanEfaSsVariance(text),
    ...scanAlphaMeanInterItemR(text),
    ...scanGuttmanAlphaOmega(text),
  ];
}
