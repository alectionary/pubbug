import type { AdvancedFinding } from "./advanced";
import { pFromChi2, pFromZ } from "./statcheck";

interface NumCell {
  val: number;
  raw: string;
  lo: number;
  hi: number;
  decimals: number;
}

function parseNumInterval(raw: string): NumCell | null {
  const trimmed = raw.trim().replace(/[−–—]/g, "-");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  let cleaned = trimmed;
  if (/^-?0,\d+(?:\s*[*†‡]+)?$/.test(trimmed)) {
    cleaned = trimmed.replace(",", ".");
  } else if (/^-?\d+,\d{1,2}(?:\s*[*†‡]+)?$/.test(trimmed)) {
    cleaned = trimmed.replace(",", ".");
  } else {
    cleaned = trimmed.replace(/(?<=[1-9]\d*),(?=\d{3}(?:[.\s*†‡]|$))/g, "");
  }
  const m = cleaned.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(?:\s*[*†‡]+)?$/);
  if (!m?.[1]) return null;
  const numStr = m[1];
  const val = Number(numStr);
  if (!Number.isFinite(val)) return null;
  const dot = numStr.indexOf(".");
  const decimals = dot === -1 ? 0 : numStr.length - dot - 1;
  const half = 0.5 * Math.pow(10, -decimals);
  return { val, raw: numStr, lo: val - half, hi: val + half, decimals };
}

function parsePackedLoadings(raw: string): NumCell[] {
  const single = parseNumInterval(raw);
  if (single) return single.val > 0.1 && single.val <= 1.0 ? [single] : [];
  const parts = raw
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean);
  if (parts.length < 2 || parts.length > 10) return [];
  const parsed: NumCell[] = [];
  for (const p of parts) {
    const num = parseNumInterval(p);
    if (!num || num.val <= 0.1 || num.val > 1.0) return [];
    parsed.push(num);
  }
  return parsed;
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function resolveRowOffset(
  hdr: string[],
  cells: string[],
  firstIsMetric: boolean,
  secondIsLabel = false,
): number | null {
  const h = stripTrailingEmpty(hdr);
  const c = stripTrailingEmpty(cells);
  if (
    firstIsMetric &&
    (c[0] ?? "") !== "" &&
    parseNumInterval(c[0] ?? "") === null
  ) {
    if (
      c.length >= 2 &&
      c.length <= h.length + 1 &&
      parseNumInterval(c[1] ?? "") !== null
    ) {
      return 1;
    }
    return null;
  }
  if (c.length === h.length) return 0;
  if (
    c.length === h.length + 1 &&
    firstIsMetric &&
    parseNumInterval(c[0] ?? "") === null
  ) {
    return 1;
  }
  if (
    cells.length < hdr.length &&
    c.length === h.length - 1 &&
    !firstIsMetric &&
    secondIsLabel &&
    parseNumInterval(c[0] ?? "") === null &&
    parseNumInterval(c[1] ?? "") !== null
  ) {
    return -1;
  }
  return null;
}

function normVarKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function mulPosIntervals(
  a: [number, number],
  b: [number, number],
): [number, number] {
  return [a[0] * b[0], a[1] * b[1]];
}

function divPosIntervals(
  num: [number, number],
  den: [number, number],
): [number, number] {
  return [num[0] / Math.max(1e-9, den[1]), num[1] / Math.max(1e-9, den[0])];
}

function intervalsOverlap(
  a: [number, number],
  b: [number, number],
  relSlack = 0.02,
): boolean {
  const loA = a[0] * (1 - relSlack);
  const hiA = a[1] * (1 + relSlack);
  const loB = b[0] * (1 - relSlack);
  const hiB = b[1] * (1 + relSlack);
  return Math.max(loA, loB) <= Math.min(hiA, hiB);
}

interface PathRow {
  line: string;
  src: string;
  dst: string;
  est: NumCell;
  se: NumCell;
  cr: NumCell;
  pRaw: string | null;
}

function parseArrowPath(raw: string): { src: string; dst: string } | null {
  const m = raw.match(/^(.+?)\s*(?:-+\s*>|→|⇒)\s*(.+)$/);
  if (!m?.[1] || !m[2]) return null;
  if (/(?:-+\s*>|→|⇒)/.test(m[2])) return null;
  const src = normVarKey(m[1]);
  const dst = normVarKey(m[2]);
  if (!src || !dst || src === dst) return null;
  return { src, dst };
}

function sameFuzzyNodeName(a: string, b: string): boolean {
  if (a === b) return true;
  const ta = a.split(" ").filter((w) => w.length > 2);
  const tb = b.split(" ").filter((w) => w.length > 2);
  if (ta.length === 0 || tb.length === 0) return false;
  const overlap = ta.filter((w) => tb.includes(w)).length;
  return overlap / Math.min(ta.length, tb.length) >= 0.65;
}

export function scanSemPathTableCoherence(text: string, preLines?: string[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = preLines ?? text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    if (hdr.length < 4) continue;

    if (hdr.some((h) => /\b(?:OR|HR|Exp\s*\(B\)|AVE|posterior|HDI|SS|MS|df1|df2|sum\s+of\s+squares)\b/i.test(h))) {
      continue;
    }
    const hdrCtxBefore = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
    const isPairwisePostHocTable =
      /\b(?:pairwise\s+comparisons?|post[- ]?hoc|tukey|hsd|bonferroni|holm|sidak|scheff[eé]|games[- ]?howell|dunnett|dunn['’]?s|emmeans|adjusted\s+p|multiple\s+comparisons?)\b/i.test(
        hdrCtxBefore + " " + hdr.join(" "),
      );

    const estCol = hdr.findIndex((h) =>
      /^(?:path\s+coeff(?:icient)?|est(?:imate)?|β|beta|b|std\.?\s*est(?:imate)?|coeff(?:icient)?|original\s+sample(?:\s*\(o\))?)$/i.test(
        h,
      ),
    );
    const seCol = hdr.findIndex((h) =>
      /^(?:s\.?e\.?|std\.?\s*err(?:or)?|stdev|standard\s+error|standard\s+deviation(?:\s*\(stdev\))?)$/i.test(
        h,
      ),
    );
    const crCol = hdr.findIndex((h) =>
      /^(?:c\.?r\.?|critical\s+ratio|z|z[- ]?value|t|t[- ]?value|t[- ]?stat(?:istic)?|est\.?\/s\.?e\.?)$/i.test(
        h,
      ),
    );
    const pCol = hdr.findIndex((h) => /^(?:p|p[- ]?value|sig\.?)$/i.test(h));

    if (estCol === -1 || seCol === -1 || crCol === -1) continue;
    const hdrTrimLen = stripTrailingEmpty(hdr).length;
    const estPrevIsLabelHdr =
      estCol > 0 &&
      /\b(?:path|variable|predictor|outcome|construct|group|behavior|behaviour|comparison|parameter|item|effect|factor|relation|model)\b/i.test(
        hdr[estCol - 1] ?? "",
      );
    const ctx = lines
      .slice(Math.max(0, i - 4), Math.min(lines.length, i + 20))
      .join(" ");
    const hasBootstrapSe = /\bbootstrap(?:ped)?\s+(?:s\.?e\.?|standard\s+error)/i.test(
      ctx,
    );

    const isShiftedColArtifact = (cells: string[], est: NumCell, se: NumCell, cr: NumCell): boolean => {
      const curRatio = est.val / se.val;
      if (Math.abs(curRatio - cr.val) <= Math.max(0.08, 0.08 * Math.abs(cr.val))) {
        return false;
      }
      const shiftCandidates: Array<[number, number, number, number]> = [
        [0, 0, 1, 1],
        [-1, -1, -1, -1],
        [1, 1, 1, 1],
        [-2, -2, -1, -1],
        [-1, -1, 0, 0],
      ];
      for (const [dE, dS, dC, dP] of shiftCandidates) {
        const eIdx = estCol + dE;
        const sIdx = seCol + dS;
        const cIdx = crCol + dC;
        if (eIdx < 0 || sIdx < 0 || cIdx < 0) continue;
        if (eIdx >= cells.length || sIdx >= cells.length || cIdx >= cells.length) continue;
        const e2 = parseNumInterval(cells[eIdx] ?? "");
        const s2 = parseNumInterval(cells[sIdx] ?? "");
        const c2 = parseNumInterval(cells[cIdx] ?? "");
        if (!e2 || !s2 || !c2 || s2.val <= 0) continue;
        const r2 = e2.val / s2.val;
        if (Math.abs(r2 - c2.val) > Math.max(0.06, 0.06 * Math.abs(c2.val))) continue;
        if (pCol >= 0) {
          const pIdx = pCol + dP;
          if (pIdx >= 0 && pIdx < cells.length) {
            const p2 = parseNumInterval(cells[pIdx] ?? "");
            if (p2 && p2.val >= 0 && p2.val <= 1) {
              const zp = pFromZ(Math.abs(c2.val));
              if (Math.abs(p2.val - zp) <= 0.03 || Math.abs(p2.val - zp / 2) <= 0.03) {
                return true;
              }
            }
          }
        } else {
          return true;
        }
      }
      return false;
    };

    const rows: PathRow[] = [];
    for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      if (
        cells.some((c) =>
          /^(?:boot\s*s\.?e\.?|boot\s*llci|boot\s*ulci|llci|ulci|lower\s*ci|upper\s*ci|95%\s*ci|bootstrap|ll\s*\d+%\s*ci|ul\s*\d+%\s*ci|indirect\s+effect|pairwise\s+comparisons?)$/i.test(
            c,
          ),
        ) ||
        (cells.filter((c) =>
          /^(?:model(?:\s*\d+)?|r|r\s*2|r²|adjusted\s+r\s*2|adjusted\s+r²|f|df|df1|df2|ss|ms|value)$/i.test(
            c,
          ),
        ).length >= 2 &&
          parseNumInterval(cells[estCol] ?? "") === null)
      ) {
        break;
      }
      if (
        (cells[0] ?? "") === "" &&
        pCol >= 0 &&
        /^[1-9]\d{0,2}$/.test(cells[pCol] ?? "") &&
        /^[1-9]\d{1,5}$/.test(cells[pCol + 1] ?? "")
      ) {
        continue;
      }
      if (stripTrailingEmpty(cells).length !== hdrTrimLen) continue;
      if (cells.length <= Math.max(estCol, seCol, crCol)) continue;
      if (estPrevIsLabelHdr && parseNumInterval(cells[estCol - 1] ?? "") !== null) continue;
      const est = parseNumInterval(cells[estCol] ?? "");
      const se = parseNumInterval(cells[seCol] ?? "");
      const cr = parseNumInterval(cells[crCol] ?? "");
      if (!est || !se || !cr || se.val <= 0) continue;
      if (isShiftedColArtifact(cells, est, se, cr)) continue;
      const arrow = parseArrowPath(cells[0] ?? "");
      rows.push({
        line: rowLine,
        src: arrow?.src ?? "",
        dst: arrow?.dst ?? "",
        est,
        se,
        cr,
        pRaw: pCol >= 0 ? (cells[pCol] ?? null) : null,
      });
    }
    if (rows.length < 2) continue;

    const allCrNonNeg = rows.every((r) => r.cr.val >= 0);
    const negEstRows = rows.filter((r) => r.est.hi < 0);
    const hasUnsignedCue =
      /\b(?:smartpls|pls[- ]?sem|original\s+sample|stdev|\|o\/stdev\||\|t\|)\b/i.test(
        ctx + " " + hdr.join(" ") + " " + text.slice(0, 6000),
      );
    const negRowsMatchAbsRatio =
      negEstRows.length > 0 &&
      negEstRows.every((r) => {
        const expected = Math.abs(r.est.val) / r.se.val;
        return Math.abs(expected - r.cr.val) <= Math.max(0.25, 0.25 * Math.max(expected, r.cr.val));
      });
    const isUnsignedAbsTTable =
      allCrNonNeg &&
      negEstRows.length > 0 &&
      ((hasUnsignedCue && negRowsMatchAbsRatio) ||
        (negEstRows.length >= 2 && negRowsMatchAbsRatio && !/^c\.?r\.?$/i.test(hdr[crCol] ?? "")));

    for (const row of rows) {
      if (
        (row.est.lo > 0 && row.cr.hi < 0) ||
        (!isUnsignedAbsTTable && row.est.hi < 0 && row.cr.lo > 0)
      ) {
        const key = `path-sign:${row.est.raw}:${row.cr.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-path-sign-${findings.length + 1}`,
            detector: "sem_path_coherence",
            label: "SEM path estimate and C.R./t/z statistic have opposite signs",
            severity: "CRITICAL",
            excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `Estimate = ${row.est.raw}, SE = ${row.se.raw}, C.R. = ${row.cr.raw}`,
            computed: "sign(C.R.) must equal sign(Estimate) because SE > 0",
            explanation: `Because SE (${row.se.raw}) is strictly positive, the test statistic C.R. = Estimate / SE cannot have the opposite sign of the reported estimate (${row.est.raw} vs ${row.cr.raw}).`,
            assumption: "Applies to signed path coefficients and critical ratios (not unsigned |T| columns).",
          });
        }
      }

      if (!isPairwisePostHocTable && row.pRaw && !/^[<>≤≥]/.test(row.pRaw.trim())) {
        const pCell = parseNumInterval(row.pRaw);
        if (pCell && pCell.val >= 0 && pCell.val <= 1) {
          const zLo = Math.max(0, Math.min(Math.abs(row.cr.lo), Math.abs(row.cr.hi)));
          const zHi = Math.max(Math.abs(row.cr.lo), Math.abs(row.cr.hi));
          const p2Hi = pFromZ(zLo);
          const p2Lo = pFromZ(zHi);
          const p1Hi = p2Hi / 2;
          const p1Lo = p2Lo / 2;
          const matchesTwo = pCell.hi >= p2Lo - 0.015 && pCell.lo <= p2Hi + 0.015;
          const matchesOne = pCell.hi >= p1Lo - 0.015 && pCell.lo <= p1Hi + 0.015;
          if (!matchesTwo && !matchesOne && Math.abs(pCell.val - pFromZ(Math.abs(row.cr.val))) > 0.03) {
            const key = `path-p:${row.cr.raw}:${pCell.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-path-p-${findings.length + 1}`,
                detector: "sem_path_coherence",
                label: "SEM path p-value inconsistent with critical ratio (C.R./z)",
                severity: "HIGH",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `C.R. = ${row.cr.raw}, p = ${pCell.raw}`,
                computed: `Two-tailed normal p = ${pFromZ(Math.abs(row.cr.val)).toFixed(4)}`,
                explanation: `The reported p-value (${pCell.raw}) is inconsistent with C.R. = ${row.cr.raw} under both two-tailed (${pFromZ(Math.abs(row.cr.val)).toFixed(4)}) and one-tailed (${(pFromZ(Math.abs(row.cr.val)) / 2).toFixed(4)}) tests.`,
                assumption: "Assumes large-sample normal/t p-value from the printed C.R./z statistic.",
              });
            }
          }
        }
      }
    }

    const isCoherentRow = (row: PathRow): boolean => {
      if (row.se.lo <= 0) return true;
      const absEstLo =
        row.est.lo <= 0 && row.est.hi >= 0
          ? 0
          : Math.min(Math.abs(row.est.lo), Math.abs(row.est.hi));
      const absEstHi = Math.max(Math.abs(row.est.lo), Math.abs(row.est.hi));
      const ratioLo = absEstLo / row.se.hi;
      const ratioHi = absEstHi / Math.max(1e-6, row.se.lo);
      const crLo =
        row.cr.lo <= 0 && row.cr.hi >= 0
          ? 0
          : Math.min(Math.abs(row.cr.lo), Math.abs(row.cr.hi));
      const crHi = Math.max(Math.abs(row.cr.lo), Math.abs(row.cr.hi));
      if (intervalsOverlap([ratioLo, ratioHi], [crLo, crHi], 0.05)) return true;
      if (intervalsOverlap([ratioLo * ratioLo, ratioHi * ratioHi], [crLo, crHi], 0.05)) return true;
      return false;
    };

    const coherentCount = rows.filter(isCoherentRow).length;
    const coherentFrac = coherentCount / rows.length;

    if (coherentFrac >= 0.8) {
      for (const row of rows) {
        if (!isCoherentRow(row)) {
          const calc = row.est.val / row.se.val;
          const key = `path-ratio:${row.est.raw}:${row.se.raw}:${row.cr.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-path-ratio-${findings.length + 1}`,
              detector: "sem_path_coherence",
              label: "SEM path row violates Estimate / SE = C.R. in ratio-coherent table",
              severity: "HIGH",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `Estimate = ${row.est.raw}, SE = ${row.se.raw}, C.R. = ${row.cr.raw}`,
              computed: `Estimate / SE = ${calc.toFixed(3)}`,
              explanation: `${coherentCount} of ${rows.length} rows in this path table satisfy Estimate / SE = C.R., but this row gives ${row.est.raw} / ${row.se.raw} = ${calc.toFixed(3)} vs reported ${row.cr.raw}.`,
              assumption: "Table is ratio-coherent (Estimate, SE, and C.R. on one scale).",
            });
          }
        }
      }
    } else if (coherentFrac <= 0.2 && !hasBootstrapSe) {
      const edges: Array<{
        row: PathRow;
        kInterval: [number, number];
        kMid: number;
      }> = [];
      for (const row of rows) {
        if (!row.src || !row.dst) continue;
        const absEstLo = Math.min(Math.abs(row.est.lo), Math.abs(row.est.hi));
        const absEstHi = Math.max(Math.abs(row.est.lo), Math.abs(row.est.hi));
        const absCrLo = Math.min(Math.abs(row.cr.lo), Math.abs(row.cr.hi));
        const absCrHi = Math.max(Math.abs(row.cr.lo), Math.abs(row.cr.hi));
        if (absEstLo <= 0.005 || row.se.lo <= 0) continue;
        const num = mulPosIntervals([absCrLo, absCrHi], [row.se.lo, row.se.hi]);
        const kInt = divPosIntervals(num, [absEstLo, absEstHi]);
        edges.push({
          row,
          kInterval: kInt,
          kMid: (Math.abs(row.cr.val) * row.se.val) / Math.abs(row.est.val),
        });
      }

      for (const e1 of edges) {
        for (const e2 of edges) {
          if (e1 === e2 || !sameFuzzyNodeName(e1.row.dst, e2.row.src)) continue;
          const direct = edges.find(
            (e3) =>
              e3 !== e1 &&
              e3 !== e2 &&
              sameFuzzyNodeName(e3.row.src, e1.row.src) &&
              sameFuzzyNodeName(e3.row.dst, e2.row.dst),
          );
          if (!direct) continue;

          const prod = mulPosIntervals(e1.kInterval, e2.kInterval);
          if (!intervalsOverlap(prod, direct.kInterval, 0.15)) {
            const ratioDiscrepancy =
              Math.max(prod[0] / Math.max(1e-6, direct.kInterval[1]), direct.kInterval[0] / Math.max(1e-6, prod[1]));
            if (ratioDiscrepancy < 1.5) continue;
            const key = `loop:${e1.row.src}:${e1.row.dst}:${e2.row.dst}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-path-loop-${findings.length + 1}`,
                detector: "sem_path_coherence",
                label: "SEM path table violates scale-ratio loop closure (k(X→M)·k(M→Y) ≠ k(X→Y))",
                severity: "HIGH",
                excerpt: `${e1.row.src}→${e1.row.dst} (k≈${e1.kMid.toFixed(3)}) × ${e2.row.src}→${e2.row.dst} (k≈${e2.kMid.toFixed(3)}) vs ${direct.row.src}→${direct.row.dst} (k≈${direct.kMid.toFixed(3)})`,
                reported: `k(X→M)·k(M→Y) ∈ [${prod[0].toFixed(3)}, ${prod[1].toFixed(3)}] vs k(X→Y) ∈ [${direct.kInterval[0].toFixed(3)}, ${direct.kInterval[1].toFixed(3)}]`,
                computed: "For standardized β beside unstandardized SE & C.R., k = C.R.·SE/β = σ_y/σ_x must multiply to 1 around any closed loop",
                explanation: `Even when standardized β is printed beside unstandardized SE and C.R. (common in AMOS), the implied scale ratio k = C.R.·SE/β = σ_y/σ_x must satisfy k(X→M)·k(M→Y) = k(X→Y). Here the product interval [${prod[0].toFixed(3)}, ${prod[1].toFixed(3)}] and direct interval [${direct.kInterval[0].toFixed(3)}, ${direct.kInterval[1].toFixed(3)}] are disjoint by ${ratioDiscrepancy.toFixed(1)}×.`,
                assumption:
                  "Assumes single-group ML estimation where Estimate, SE, and C.R. come from one fitted model (not mixed bootstrap SEs).",
              });
            }
          }
        }
      }
    }
  }

  const hasAdjPCue = /\b(?:bonferroni|fdr|benjamini|holm|adjusted\s+p|q[- ]?value)\b/i.test(text);
  if (!hasAdjPCue) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (!line.includes("\t")) continue;
      const hdr = line.split("\t").map((c) => c.trim());
      if (hdr.length < 4) continue;
      if (hdr.some((h) => /^(?:s\.?e\.?|std\.?\s*err(?:or)?|stdev|standard\s+error)$/i.test(h))) {
        continue;
      }
      const tCol = hdr.findIndex((h) =>
        /^(?:t[- ]?(?:val(?:ue)?s?|stat(?:istic)?s?)(?:\s*\([^)]*\))?|c\.?r\.?|z[- ]?val(?:ue)?s?)$/i.test(
          h,
        ),
      );
      const pCol = hdr.findIndex((h) => /^p[- ]?(?:val(?:ue)?s?)?$/i.test(h));
      const hasEffectCol = hdr.some((h) =>
        /(?:β|beta|coeff|path|effect|original\s+sample|est(?:imate)?)/i.test(h),
      );
      if (tCol === -1 || pCol === -1 || !hasEffectCol) continue;

      for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.includes("\t")) break;
        const cells = rowLine.split("\t").map((c) => c.trim());
        if (cells.length !== hdr.length) continue;
        const tCell = parseNumInterval(cells[tCol] ?? "");
        const pRaw = (cells[pCol] ?? "").trim();
        if (!tCell || !pRaw) continue;
        const isLt = /^[<≤]/.test(pRaw);
        const pNum = Number(pRaw.replace(/^[<>≤≥]\s*/, "").replace(/,/g, "."));
        if (!Number.isFinite(pNum) || pNum < 0 || pNum > 1) continue;
        const absT = Math.abs(tCell.val);
        const calcP2 = pFromZ(absT);
        if (!isLt && absT >= 2.6 && pNum >= 0.05) {
          const key = `tp-flip-hi:${tCell.raw}:${pRaw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-tp-flip-${findings.length + 1}`,
              detector: "sem_path_coherence",
              label: "Path-table t-statistic and p-value contradict each other (decision flip)",
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `t = ${tCell.raw}, p = ${pRaw}`,
              computed: `Two-tailed normal p = ${calcP2.toFixed(4)} (significant even for small df)`,
              explanation: `A test statistic of |t| = ${absT.toFixed(2)} yields two-tailed p ≈ ${calcP2.toFixed(4)} (and p < 0.015 even at df = 30), directly contradicting printed non-significant p = ${pRaw}.`,
              assumption: "Applies to unadjusted two-tailed or one-tailed p-values matching the printed t-statistic.",
            });
          }
        } else if (absT <= 1.2 && pNum < 0.01) {
          const key = `tp-flip-lo:${tCell.raw}:${pRaw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-tp-flip-${findings.length + 1}`,
              detector: "sem_path_coherence",
              label: "Path-table t-statistic and p-value contradict each other (decision flip)",
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `t = ${tCell.raw}, p = ${pRaw}`,
              computed: `Normal p = ${calcP2.toFixed(4)} (one-tailed ${(calcP2 / 2).toFixed(4)})`,
              explanation: `A test statistic of |t| = ${absT.toFixed(2)} cannot achieve p < 0.01 under either a two-tailed (${calcP2.toFixed(3)}) or one-tailed (${(calcP2 / 2).toFixed(3)}) test; reported p = ${pRaw}.`,
              assumption: "Applies to unadjusted p-values corresponding to the printed t-statistic.",
            });
          }
        }
      }
    }
  }

  return findings;
}

function stripTrailingParenStat(s: string): string {
  return s.replace(/\s*\([^)]*\)\s*$/, "").trim();
}

export function scanSemIndirectEffects(text: string, preLines?: string[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = preLines ?? text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const nextLine = lines[i + 1] ?? "";
    const subHdr = nextLine.includes("\t")
      ? nextLine.split("\t").map((c) => c.trim())
      : [];

    const hasIndirectHdr =
      hdr.some((h) => /indirect|effect|path/i.test(h)) &&
      hdr.some((h) => /^(?:s\.?e\.?|std\.?\s*err|boot\s*s\.?e\.?)$/i.test(h)) &&
      (hdr.some((h) => /ci|llci|ulci|lower|upper/i.test(h)) ||
        subHdr.some((h) => /lower|upper|llci|ulci/i.test(h)));

    if (!hasIndirectHdr) continue;

    const hasSubRow =
      subHdr.length >= 2 &&
      subHdr.some((h) => /^(?:lower|llci|ll)$/i.test(h)) &&
      subHdr.some((h) => /^(?:upper|ulci|ul)$/i.test(h));

    const estCol = hdr.findIndex((h) =>
      /^(?:path\s+indirect|indirect(?:\s+effect)?|est(?:imate)?(?:\s*\(\s*[bβ]\s*\))?|effect|β|b)$/i.test(
        h,
      ),
    );
    const altEstCols = hdr
      .map((h, idx) => ({ h, idx }))
      .filter(
        ({ h, idx }) =>
          idx !== estCol &&
          /^(?:path\s+indirect|indirect(?:\s+effect)?|est(?:imate)?(?:\s*\(\s*[bβ]\s*\))?|effect|β|b|std\.?\s*est(?:imate)?)$/i.test(
            h,
          ),
      )
      .map((x) => x.idx);
    const seCol = hdr.findIndex((h) =>
      /^(?:s\.?e\.?|std\.?\s*err(?:or)?|boot\s*s\.?e\.?)$/i.test(h),
    );
    let loCol = hdr.findIndex((h) => /^(?:lower|llci|ci\s*95%\s*llci|bootllci|ll)$/i.test(h));
    let hiCol = hdr.findIndex((h) => /^(?:upper|ulci|bootulci|ul)$/i.test(h));
    let expectedLen = hdr.length;
    if ((loCol === -1 || hiCol === -1) && hasSubRow) {
      const subLo = subHdr.findIndex((h) => /^(?:lower|llci|bootllci|ll)$/i.test(h));
      const subHi = subHdr.findIndex((h) => /^(?:upper|ulci|bootulci|ul)$/i.test(h));
      if (subLo >= 2 && subHi === subLo + 1 && subHdr.length >= hdr.length) {
        loCol = subLo;
        hiCol = subHi;
        expectedLen = subHdr.length;
      } else {
        const ciHdrIdx = hdr.findIndex((h) => /ci/i.test(h));
        if (ciHdrIdx >= 0) {
          loCol = ciHdrIdx;
          hiCol = ciHdrIdx + 1;
          expectedLen = hdr.length + 1;
        }
      }
    }
    if (estCol === -1 || seCol === -1 || loCol === -1 || hiCol === -1) continue;

    const levelMatch = line.match(/\b(90|95|99)\s*%/);
    const level = levelMatch?.[1] === "90" ? 0.9 : levelMatch?.[1] === "99" ? 0.99 : 0.95;
    const distFreeCeiling = 2 / Math.sqrt(1 - level);
    const [bandLo, bandHi] =
      level === 0.9 ? [2.1, 5.5] : level === 0.99 ? [3.3, 8.5] : [2.5, 6.5];

    const startR = hasSubRow ? i + 2 : i + 1;
    for (let r = startR; r < Math.min(lines.length, startR + 30); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      const isEmbeddedSubHdr =
        cells.some((c) =>
          /^(?:effect|index|boot\s*s\.?e\.?|s\.?e\.?|std\.?\s*err(?:or)?|boot\s*llci|boot\s*ulci|llci|ulci|lower|upper)$/i.test(
            c,
          ),
        ) &&
        parseNumInterval(cells[estCol] ?? "") === null &&
        parseNumInterval(cells[loCol] ?? "") === null;
      if (isEmbeddedSubHdr) break;
      if (cells.length !== expectedLen || cells.length <= Math.max(estCol, seCol, loCol, hiCol)) {
        continue;
      }

      const estRaw = cells[estCol] ?? "";
      const est = parseNumInterval(estRaw);
      const se = parseNumInterval(cells[seCol] ?? "");
      const lo = parseNumInterval(cells[loCol] ?? "");
      const hi = parseNumInterval(cells[hiCol] ?? "");
      if (!est || !se || !lo || !hi) continue;
      if (
        estCol >= 2 &&
        seCol === estCol + 1 &&
        /^(?:direct|total)\s+effect$/i.test(cells[0] ?? "")
      ) {
        const altEst = parseNumInterval(cells[1] ?? "");
        const altSe = parseNumInterval(cells[2] ?? "");
        if (
          altEst &&
          altSe &&
          altSe.val > 0 &&
          altEst.val >= lo.val - 0.01 &&
          altEst.val <= hi.val + 0.01 &&
          Math.abs(est.val - altEst.val / altSe.val) <= 0.35
        ) {
          break;
        }
      }

      const tol = 0.002 + (est.hi - est.lo);
      const altFitsCi = altEstCols.some((cIdx) => {
        const alt = parseNumInterval(cells[cIdx] ?? "");
        return alt !== null && alt.val >= lo.val - tol && alt.val <= hi.val + tol;
      });
      if (!altFitsCi && (lo.val > hi.val + tol || est.val < lo.val - tol || est.val > hi.val + tol)) {
        const key = `ind-ci-ord:${est.raw}:${lo.raw}:${hi.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-ind-ci-${findings.length + 1}`,
            detector: "sem_indirect_algebra",
            label: "Indirect-effect estimate lies outside its own confidence interval",
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `Effect = ${est.raw}, CI [${lo.raw}, ${hi.raw}]`,
            computed: `Must satisfy ${lo.raw} ≤ ${est.raw} ≤ ${hi.raw}`,
            explanation: `The indirect effect (${est.raw}) lies outside its printed confidence interval [${lo.raw}, ${hi.raw}].`,
            assumption: "Applies to confidence intervals for the printed indirect-effect point estimate.",
          });
        }
      }

      if (se.val > 0 && se.lo > 0) {
        const wLo = Math.max(0, lo.hi <= hi.lo ? hi.lo - lo.hi : 0);
        const wHi = Math.max(0, hi.hi - lo.lo);
        const ratioMin = wLo / se.hi;
        const ratioMax = wHi / se.lo;

        if (ratioMin > distFreeCeiling + 0.05) {
          const key = `ind-wse-imp:${se.raw}:${lo.raw}:${hi.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-ind-wse-${findings.length + 1}`,
              detector: "sem_indirect_algebra",
              label: "Indirect-effect CI width exceeds distribution-free Chebyshev ceiling relative to SE",
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `SE = ${se.raw}, ${Math.round(level * 100)}% CI [${lo.raw}, ${hi.raw}]`,
              computed: `W / SE ≥ ${ratioMin.toFixed(2)} > distribution-free ceiling ${distFreeCeiling.toFixed(2)}`,
              explanation: `For any sampling distribution, a central ${Math.round(level * 100)}% CI satisfies width / SE ≤ ${distFreeCeiling.toFixed(2)}. Here width / SE is at least ${ratioMin.toFixed(2)} even after accounting for rounding.`,
              assumption: "Assumes SE and CI describe the same indirect-effect row on the same scale.",
            });
          }
        } else if (ratioMin > bandHi || (ratioMax > 0 && ratioMax < bandLo)) {
          const key = `ind-wse-band:${se.raw}:${lo.raw}:${hi.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-ind-wse-${findings.length + 1}`,
              detector: "sem_indirect_algebra",
              label: "Indirect-effect CI width is inconsistent with reported SE",
              severity: "HIGH",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `SE = ${se.raw}, ${Math.round(level * 100)}% CI [${lo.raw}, ${hi.raw}]`,
              computed: `W / SE ∈ [${ratioMin.toFixed(2)}, ${ratioMax.toFixed(2)}] (expected ~3.8–4.4, conservative band [${bandLo}, ${bandHi}])`,
              explanation: `The reported ${Math.round(level * 100)}% CI width (${(hi.val - lo.val).toFixed(3)}) divided by SE (${se.raw}) lies in [${ratioMin.toFixed(2)}, ${ratioMax.toFixed(2)}] after rounding, outside the plausible bootstrap/Monte Carlo band [${bandLo}, ${bandHi}].`,
              assumption:
                "Assumes SE and CI belong to the same row/metric (e.g., not unstandardized SE beside standardized CI).",
            });
          }
        }
      }

      if (/\*/.test(estRaw) && lo.hi < -0.001 && hi.lo > 0.001) {
        const key = `ind-ci-zero:${estRaw}:${lo.raw}:${hi.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-ind-zero-${findings.length + 1}`,
            detector: "sem_indirect_algebra",
            label: "Indirect effect marked significant while CI spans zero",
            severity: "MEDIUM",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `Effect = ${estRaw}, CI [${lo.raw}, ${hi.raw}]`,
            computed: "Significant mediation requires CI excluding 0",
            explanation: `The indirect effect is starred as significant (${estRaw}), yet its printed confidence interval [${lo.raw}, ${hi.raw}] strictly includes 0.`,
            assumption: "Applies when significance stars correspond to the printed confidence interval level.",
          });
        }
      }
    }
  }

  const isNonlinearMediation = /\b(?:logistic|logit|probit|poisson|ordinal|multilevel|binary\s+outcome)\b/i.test(
    text,
  );
  if (!isNonlinearMediation) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (!line.includes("\t")) continue;
      const hdr = line.split("\t").map((c) => c.trim());
      const dCol = hdr.findIndex((h) => /^direct\s+effect(?:\s*\([^)]*\))?$/i.test(h));
      const indCol = hdr.findIndex((h) => /^(?:specific\s+)?indirect\s+effect(?:\s*\([^)]*\))?$/i.test(h));
      const totCol = hdr.findIndex((h) => /^total\s+effect(?:\s*\([^)]*\))?$/i.test(h));
      const vafCol = hdr.findIndex((h) => /^vaf(?:\s*\([^)]*\))?$/i.test(h));
      if (dCol === -1 || indCol === -1 || (totCol === -1 && vafCol === -1)) continue;

      for (let r = i + 1; r < Math.min(lines.length, i + 25); r++) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.includes("\t")) break;
        const cells = rowLine.split("\t").map((c) => c.trim());
        if (cells.length !== hdr.length) continue;
        const dir = parseNumInterval(stripTrailingParenStat(cells[dCol] ?? ""));
        const ind = parseNumInterval(stripTrailingParenStat(cells[indCol] ?? ""));
        const tot = totCol >= 0 ? parseNumInterval(stripTrailingParenStat(cells[totCol] ?? "")) : null;
        if (!dir || !ind) continue;

        if (tot) {
          const sumVal = dir.val + ind.val;
          const tol = 0.025 + (dir.hi - dir.lo) + (ind.hi - ind.lo) + (tot.hi - tot.lo);
          if (Math.abs(sumVal - tot.val) > tol) {
            const key = `med-sum:${dir.raw}:${ind.raw}:${tot.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-med-sum-${findings.length + 1}`,
                detector: "sem_indirect_algebra",
                label: "Mediation total effect contradicts Direct + Indirect",
                severity: "HIGH",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Direct = ${dir.raw}, Indirect = ${ind.raw}, Total = ${tot.raw}`,
                computed: `Direct + Indirect = ${sumVal.toFixed(3)}`,
                explanation: `In a single-mediator linear mediation table, Total effect = Direct + Indirect = ${dir.raw} + ${ind.raw} = ${sumVal.toFixed(3)}, contradicting reported Total = ${tot.raw}.`,
                assumption: "Applies to single-mediator continuous-outcome mediation tables (parallel multi-mediator total effects can include additional indirect paths).",
              });
            }
          }
        }

        if (vafCol >= 0 && Math.sign(dir.val) === Math.sign(ind.val) && Math.abs(ind.val) > 0.005) {
          const vafRaw = (cells[vafCol] ?? "").trim();
          const isPct = vafRaw.includes("%");
          const vafCell = parseNumInterval(vafRaw.replace(/%/g, ""));
          if (vafCell) {
            const vafProp = isPct || vafCell.val > 1.5 ? vafCell.val / 100 : vafCell.val;
            const denomSum = dir.val + ind.val;
            const vafFromSum = Math.abs(denomSum) > 0.01 ? ind.val / denomSum : null;
            const vafFromTot = tot && Math.abs(tot.val) > 0.01 ? ind.val / tot.val : null;
            const diffs = [
              ...(vafFromSum !== null ? [Math.abs(vafProp - vafFromSum)] : []),
              ...(vafFromTot !== null ? [Math.abs(vafProp - vafFromTot)] : []),
            ];
            if (diffs.length > 0 && Math.min(...diffs) > 0.08) {
              const expPct = ((vafFromTot ?? vafFromSum ?? 0) * 100).toFixed(1);
              const expSumPct = ((vafFromSum ?? 0) * 100).toFixed(1);
              const key = `med-vaf:${ind.raw}:${vafRaw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `sem-med-vaf-${findings.length + 1}`,
                  detector: "sem_indirect_algebra",
                  label: "Reported VAF (Variance Accounted For) contradicts Indirect / Total",
                  severity: "CRITICAL",
                  excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `Indirect = ${ind.raw}, Direct = ${dir.raw}${tot ? `, Total = ${tot.raw}` : ""}, VAF = ${vafRaw}`,
                  computed: `VAF = Indirect / Total = ${expPct}% (using Direct+Indirect: ${expSumPct}%)`,
                  explanation: `Variance Accounted For (VAF = Indirect / Total) equals ${expPct}% (or ${expSumPct}% from Direct + Indirect), contradicting reported VAF = ${vafRaw}.`,
                  assumption: "Applies to complementary mediation where Direct and Indirect share the same sign.",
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

function normConstructKey(raw: string): string {
  return raw
    .replace(/^(?:(?:factor|f|dimension|dim|construct|subscale)\s*\d+\s*[:.\-–—]?\s*|\d+[.)]\s+)/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function scanSemReliabilityBounds(text: string, preLines?: string[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = preLines ?? text.split(/\r?\n/);

  const checkCrAvePair = (
    label: string,
    cr: NumCell,
    ave: NumCell,
    k: number | null,
    excerpt: string,
  ) => {
    if (ave.val <= 0 || ave.val >= 1 || cr.val <= 0 || cr.val >= 1) return;

    if (ave.lo > cr.hi + 0.005) {
      if (/\b(?:specific|bifactor|cfa_bif)\b/i.test(`${label} ${excerpt}`)) return;
      const key = `ave-gt-cr:${label}:${ave.raw}:${cr.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `sem-rel-floor-${findings.length + 1}`,
          detector: "sem_reliability_bounds",
          label: `Impossible reliability: AVE exceeds CR (${label})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 180),
          reported: `${label}: AVE = ${ave.raw}, CR = ${cr.raw}`,
          computed: "AVE ≤ CR always for same-signed construct indicators",
          explanation: `Composite Reliability (CR) is always at least AVE for same-signed loadings (equality holds only for k = 1). Reported AVE (${ave.raw}) > CR (${cr.raw}) is mathematically impossible.`,
          assumption: "Applies to reflective constructs with same-signed factor loadings.",
        });
      }
      return;
    }

    const aveMax = Math.min(0.9999, ave.hi);
    const crMin = Math.max(0.0001, cr.lo);
    const kMin = (crMin * (1 - aveMax)) / (aveMax * (1 - crMin));

    if (k !== null && k >= 2) {
      const crCeiling = (k * aveMax) / (1 + (k - 1) * aveMax);
      if (cr.lo > crCeiling + 0.005) {
        const key = `cr-ceil:${label}:${k}:${ave.raw}:${cr.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-rel-ceil-${findings.length + 1}`,
            detector: "sem_reliability_bounds",
            label: `Impossible CR for reported AVE and item count k=${k} (${label})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 180),
            reported: `${label}: k = ${k}, AVE = ${ave.raw}, CR = ${cr.raw}`,
            computed: `Max possible CR = ${crCeiling.toFixed(3)} (requires at least k ≥ ${Math.ceil(kMin)} items)`,
            explanation: `By Cauchy-Schwarz, a ${k}-item reflective scale with AVE = ${ave.raw} cannot exceed CR = k·AVE / (1 + (k − 1)·AVE) = ${crCeiling.toFixed(3)}. Achieving CR = ${cr.raw} with AVE = ${ave.raw} requires at least ${Math.ceil(kMin)} items.`,
            assumption: "Applies to reflective constructs with k same-signed standardized indicators.",
          });
        }
      }
    } else if (kMin > 45) {
      const key = `cr-kmin:${label}:${ave.raw}:${cr.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `sem-rel-kmin-${findings.length + 1}`,
          detector: "sem_reliability_bounds",
          label: `CR and AVE imply an implausible minimum item count (k ≥ ${Math.ceil(kMin)})`,
          severity: "HIGH",
          excerpt: excerpt.slice(0, 180),
          reported: `${label}: AVE = ${ave.raw}, CR = ${cr.raw}`,
          computed: `Minimum items k_min = CR(1−AVE) / [AVE(1−CR)] ≥ ${Math.ceil(kMin)}`,
          explanation: `By the exact Spearman-Brown ceiling CR ≤ k·AVE / (1 + (k − 1)·AVE), pairing CR = ${cr.raw} with AVE = ${ave.raw} mathematically requires at least ${Math.ceil(kMin)} items on this single construct (often indicating a decimal-shift typo such as 0.070 for 0.70).`,
          assumption: "Applies to reflective constructs with fewer than ~45 items.",
        });
      }
    }
  };

  for (let i = 0; i < lines.length - 1; i++) {
    const l1 = lines[i] ?? "";
    const l2 = lines[i + 1] ?? "";
    if (!l1.includes("\t") || !l2.includes("\t")) continue;
    const c1 = l1.split("\t").map((c) => c.trim());
    const c2 = l2.split("\t").map((c) => c.trim());
    const isCr1 = /^(?:c\.?r\.?|composite\s+reliability)$/i.test(c1[0] ?? "");
    const isAve2 = /^ave$/i.test(c2[0] ?? "");
    const isAve1 = /^ave$/i.test(c1[0] ?? "");
    const isCr2 = /^(?:c\.?r\.?|composite\s+reliability)$/i.test(c2[0] ?? "");

    if ((isCr1 && isAve2) || (isAve1 && isCr2)) {
      const crCells = isCr1 ? c1 : c2;
      const aveCells = isAve2 ? c2 : c1;
      const count = Math.min(crCells.length, aveCells.length);
      for (let col = 1; col < count; col++) {
        const cr = parseNumInterval(crCells[col] ?? "");
        const ave = parseNumInterval(aveCells[col] ?? "");
        if (cr && ave) {
          checkCrAvePair(`Col ${col}`, cr, ave, null, `${l1} | ${l2}`);
        }
      }
    }
  }

  const isPlsPaper = /\b(?:smartpls|pls[- ]?sem|warppls|adanco|seminr)\b/i.test(text);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const crColExplicitC = hdr.findIndex((h) =>
      /^(?:c\.?r\.?|composite\s+reliability)\s*\(\s*(?:rho[_\s-]*c|ρ[_\s-]*c)\s*\)$/i.test(h),
    );
    const crColExplicitWord = hdr.findIndex(
      (h) =>
        /^composite\s+reliability(?:\s*\([^)]*\))?$/i.test(h) &&
        !/rho[_\s-]*a|ρ[_\s-]*a/i.test(h),
    );
    const crColGeneric = hdr.findIndex(
      (h) =>
        /^(?:c\.?r\.?|composite\s+reliability)(?:\s*\([^)]*\))?$/i.test(h) &&
        !/rho[_\s-]*a|ρ[_\s-]*a/i.test(h),
    );
    const crCol =
      crColExplicitC >= 0
        ? crColExplicitC
        : crColExplicitWord >= 0
          ? crColExplicitWord
          : crColGeneric;
    const aveCol = hdr.findIndex((h) =>
      /^(?:ave|average\s+variance\s+extracted)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const alphaCol = hdr.findIndex((h) =>
      /^(?:α|alpha|cronbach['’]?s?\s*(?:α|alpha))(?:\s*\([^)]*\))?$/i.test(h),
    );
    const kCol = hdr.findIndex((h) =>
      /^(?:items|number\s+of\s+items|no\.?\s+of\s+items|k)$/i.test(h),
    );
    if (crCol === -1 || aveCol === -1) continue;

    const nextLine = lines[i + 1] ?? "";
    if (nextLine.includes("\t")) {
      const nextCells = nextLine.split("\t").map((c) => c.trim());
      if (
        nextCells.length > hdr.length &&
        nextCells.filter((c) => /^(?:model\s*\d|study\s*\d|group\s*\d|sample\s*\d|t\d)$/i.test(c)).length >= 2
      ) {
        continue;
      }
    }

    const firstIsMetric =
      crCol === 0 ||
      aveCol === 0 ||
      alphaCol === 0 ||
      /^(?:cronbach|alpha|α|composite|c\.?r\.?|ave|rho)/i.test(hdr[0] ?? "");
    const secondIsLabel =
      /^(?:abb|indicator|code|subscale)/i.test(hdr[1] ?? "") ||
      (/^item\b/i.test(hdr[1] ?? "") && !/^items$/i.test(hdr[1] ?? ""));

    for (let r = i + 1; r < Math.min(lines.length, i + 30); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      const off = resolveRowOffset(hdr, cells, firstIsMetric, secondIsLabel);
      if (off === null) continue;
      const cr = parseNumInterval(cells[crCol + off] ?? "");
      const ave = parseNumInterval(cells[aveCol + off] ?? "");
      const alpha = alphaCol >= 0 ? parseNumInterval(cells[alphaCol + off] ?? "") : null;
      const kCell = kCol >= 0 ? parseNumInterval(cells[kCol + off] ?? "") : null;
      const k =
        kCell && Number.isInteger(kCell.val) && kCell.val >= 2 && kCell.val <= 100
          ? kCell.val
          : null;
      if (cr && ave) {
        if (
          isPlsPaper &&
          crColExplicitC === -1 &&
          ave.val > cr.val &&
          ave.val - cr.val <= 0.04 &&
          alpha &&
          Math.abs(cr.val - alpha.val) <= 0.035
        ) {
          continue;
        }
        checkCrAvePair(cells[0] || `Row ${r - i}`, cr, ave, k, rowLine);

        if (ave.val >= 0.999 && cr.val >= 0.999 && alpha && alpha.hi < 0.92) {
          const key = `ave1-alpha:${cells[0]}:${alpha.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-rel-ave1-${findings.length + 1}`,
              detector: "sem_reliability_bounds",
              label: `Impossible AVE = CR = 1.000 alongside Cronbach's α = ${alpha.raw} (${cells[0] || "Construct"})`,
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${cells[0] || "Construct"}: α = ${alpha.raw}, CR = ${cr.raw}, AVE = ${ave.raw}`,
              computed: "AVE = CR = 1.000 requires λᵢ = 1 for all items (α = 1.000)",
              explanation: `An AVE of 1.000 and CR of 1.000 require zero measurement error on every indicator (or a single-item construct, where α = 1.000), contradicting reported Cronbach's α = ${alpha.raw}.`,
              assumption: "Applies when α, CR, and AVE summarize the same construct indicators.",
            });
          }
        }
      }
    }

    const loadCol = hdr.findIndex((h) => /^(?:factor\s+|outer\s+)?loadings?$/i.test(h));
    const hasCorrelatedResidOrOrdinalOmega =
      /\b(?:correlated\s+(?:residual|error)s?|error\s+covariances?|residual\s+covariances?|raykov|green\s*(?:&|and)\s*yang|categorical\s+omega|ordinal\s+omega)\b/i.test(
        text,
      );
    if (
      loadCol >= 0 &&
      !/\b(?:rotat(?:ed|ion)|varimax|promax|oblimin|efa|cross[- ]?loading)\b/i.test(
        lines.slice(Math.max(0, i - 3), i + 1).join(" "),
      )
    ) {
      let curName = "";
      let curAve: NumCell | null = null;
      let curCr: NumCell | null = null;
      let curAlpha: NumCell | null = null;
      let loadings: NumCell[] = [];
      let curExcerpt = "";
      const tblCrFindings: Array<{
        findingIdx: number;
        name: string;
        repCr: number;
        calcCr: number;
      }> = [];
      const tblAveFindings: Array<{
        findingIdx: number;
        name: string;
        repAve: number;
        calcAve: number;
      }> = [];

      const flushConstruct = () => {
        if (loadings.length >= 2 && (curAve || curCr)) {
          const nItems = loadings.length;
          const aveMin =
            loadings.reduce((s, l) => s + Math.max(0, l.lo) ** 2, 0) / nItems;
          const aveMax =
            loadings.reduce((s, l) => s + Math.min(1, l.hi) ** 2, 0) / nItems;
          const aveMid = loadings.reduce((s, l) => s + l.val * l.val, 0) / nItems;

          const sumMin = loadings.reduce((s, l) => s + Math.max(0, l.lo), 0);
          const sumMax = loadings.reduce((s, l) => s + Math.min(1, l.hi), 0);
          const errMin = loadings.reduce((s, l) => s + Math.max(0, 1 - Math.min(1, l.hi) ** 2), 0);
          const errMax = loadings.reduce((s, l) => s + Math.max(0, 1 - Math.max(0, l.lo) ** 2), 0);
          const crMin = (sumMin * sumMin) / Math.max(1e-9, sumMin * sumMin + errMax);
          const crMax = (sumMax * sumMax) / Math.max(1e-9, sumMax * sumMax + errMin);
          const sumMid = loadings.reduce((s, l) => s + l.val, 0);
          const errMid = loadings.reduce((s, l) => s + Math.max(0, 1 - l.val * l.val), 0);
          const crMid = (sumMid * sumMid) / Math.max(1e-9, sumMid * sumMid + errMid);

          const aveMatches =
            curAve !== null && curAve.hi >= aveMin - 0.025 && curAve.lo <= aveMax + 0.025;

          if (curAve && (curAve.hi < aveMin - 0.045 || curAve.lo > aveMax + 0.045)) {
            const key = `pls-load-ave:${curName}:${curAve.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const fIdx = findings.length;
              findings.push({
                id: `sem-rel-load-ave-${findings.length + 1}`,
                detector: "sem_reliability_bounds",
                label: `Reported AVE contradicts printed item loadings (${curName}, k=${nItems})`,
                severity: "CRITICAL",
                excerpt: curExcerpt.slice(0, 180),
                reported: `${curName}: AVE = ${curAve.raw} (k = ${nItems})`,
                computed: `AVE = Σλ²/k = ${aveMid.toFixed(3)}`,
                explanation: `Recomputing AVE from the ${nItems} printed loadings (${loadings.map((l) => l.raw).join(", ")}) gives ${aveMid.toFixed(3)}, contradicting reported AVE = ${curAve.raw}.`,
                assumption: "Applies when all retained items of the reflective construct are printed in the measurement table.",
              });
              tblAveFindings.push({ findingIdx: fIdx, name: curName, repAve: curAve.val, calcAve: aveMid });
            }
          }
          const likelyRhoA =
            isPlsPaper &&
            crColExplicitC === -1 &&
            curCr !== null &&
            curCr.val < crMid &&
            curAlpha !== null &&
            Math.abs(curCr.val - curAlpha.val) <= 0.045 &&
            aveMatches;
          const lowerOkUnderCorrResid =
            hasCorrelatedResidOrOrdinalOmega && curCr !== null && curCr.val < crMin;
          if (
            !likelyRhoA &&
            !lowerOkUnderCorrResid &&
            curCr &&
            (curCr.hi < crMin - 0.045 || curCr.lo > crMax + 0.045)
          ) {
            const key = `pls-load-cr:${curName}:${curCr.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const fIdx = findings.length;
              findings.push({
                id: `sem-rel-load-cr-${findings.length + 1}`,
                detector: "sem_reliability_bounds",
                label: `Reported CR contradicts printed item loadings (${curName}, k=${nItems})`,
                severity: "CRITICAL",
                excerpt: curExcerpt.slice(0, 180),
                reported: `${curName}: CR = ${curCr.raw} (k = ${nItems})`,
                computed: `CR = (Σλ)² / [(Σλ)² + Σ(1 − λ²)] = ${crMid.toFixed(3)}`,
                explanation: `Recomputing Jöreskog CR from the ${nItems} printed loadings (${loadings.map((l) => l.raw).join(", ")}) gives ${crMid.toFixed(3)}, contradicting reported CR = ${curCr.raw}.`,
                assumption: "Applies when all retained items of the reflective construct are printed in the measurement table.",
              });
              tblCrFindings.push({ findingIdx: fIdx, name: curName, repCr: curCr.val, calcCr: crMid });
            }
          }
        }
        curName = "";
        curAve = null;
        curCr = null;
        curAlpha = null;
        loadings = [];
        curExcerpt = "";
      };

      for (let r = i + 1; r < Math.min(lines.length, i + 90); r++) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.includes("\t")) break;
        const cells = rowLine.split("\t").map((c) => c.trim());
        if (cells.length === hdr.length) {
          const aveV = parseNumInterval(cells[aveCol] ?? "");
          const crV = parseNumInterval(cells[crCol] ?? "");
          const alphaV = alphaCol >= 0 ? parseNumInterval(cells[alphaCol] ?? "") : null;
          if ((aveV && aveV.val > 0 && aveV.val <= 1) || (crV && crV.val > 0 && crV.val <= 1)) {
            flushConstruct();
            curName = cells[0] || `Row ${r - i}`;
            curAve = aveV && aveV.val > 0 && aveV.val <= 1 ? aveV : null;
            curCr = crV && crV.val > 0 && crV.val <= 1 ? crV : null;
            curAlpha = alphaV && alphaV.val > 0 && alphaV.val <= 1 ? alphaV : null;
            curExcerpt = rowLine.replace(/\s+/g, " ").trim();
          }
          for (const lV of parsePackedLoadings(cells[loadCol] ?? "")) {
            loadings.push(lV);
          }
        } else if (curName && cells.length >= 2 && cells.length < hdr.length) {
          if (
            parseNumInterval(cells[0] ?? "") === null &&
            parseNumInterval(cells[1] ?? "") === null
          ) {
            flushConstruct();
            continue;
          }
          const candIdx = loadCol === hdr.length - 1 ? cells.length - 1 : loadCol - 1;
          for (const lV of parsePackedLoadings(cells[candIdx] ?? cells[1] ?? "")) {
            loadings.push(lV);
          }
        }
      }
      flushConstruct();

      for (const a of tblCrFindings) {
        for (const b of tblCrFindings) {
          if (a.findingIdx >= b.findingIdx) continue;
          if (
            Math.abs(a.repCr - b.calcCr) <= 0.025 &&
            Math.abs(b.repCr - a.calcCr) <= 0.025
          ) {
            const fa = findings[a.findingIdx];
            const fb = findings[b.findingIdx];
            if (fa && !fa.explanation.includes("transposition")) {
              fa.explanation += ` Possible row transposition: ${a.name}'s printed CR (${a.repCr.toFixed(3)}) matches ${b.name}'s computed CR (${b.calcCr.toFixed(3)}), and vice versa.`;
            }
            if (fb && !fb.explanation.includes("transposition")) {
              fb.explanation += ` Possible row transposition: ${b.name}'s printed CR (${b.repCr.toFixed(3)}) matches ${a.name}'s computed CR (${a.calcCr.toFixed(3)}), and vice versa.`;
            }
          }
        }
      }
      for (const a of tblAveFindings) {
        for (const b of tblAveFindings) {
          if (a.findingIdx >= b.findingIdx) continue;
          if (
            Math.abs(a.repAve - b.calcAve) <= 0.025 &&
            Math.abs(b.repAve - a.calcAve) <= 0.025
          ) {
            const fa = findings[a.findingIdx];
            const fb = findings[b.findingIdx];
            if (fa && !fa.explanation.includes("transposition")) {
              fa.explanation += ` Possible row transposition: ${a.name}'s printed AVE (${a.repAve.toFixed(3)}) matches ${b.name}'s computed AVE (${b.calcAve.toFixed(3)}), and vice versa.`;
            }
            if (fb && !fb.explanation.includes("transposition")) {
              fb.explanation += ` Possible row transposition: ${b.name}'s printed AVE (${b.repAve.toFixed(3)}) matches ${a.name}'s computed AVE (${a.calcAve.toFixed(3)}), and vice versa.`;
            }
          }
        }
      }
    }
  }

  const claimsDiscriminantOk =
    /\bdiscriminant\s+validity\b.{0,120}\b(?:achieved|established|confirmed|supported|satisfied|acceptable|good|met|adequate|verified)\b/i.test(
      text,
    ) ||
    /\b(?:good|adequate|acceptable|satisfactory)\s+discriminant\s+validity\b/i.test(
      text,
    );

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    if (hdr.length < 4 || !/^ave$/i.test(hdr[0] ?? "")) continue;

    const dataRows: Array<{ name: string; ave: NumCell; cells: (NumCell | null)[] }> = [];
    for (let r = i + 1; r < Math.min(lines.length, i + 25); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      const ave = parseNumInterval(cells[1] ?? "");
      if (!ave || ave.val <= 0 || ave.val > 1) continue;
      dataRows.push({
        name: cells[0] || `Row ${r - i}`,
        ave,
        cells: cells.slice(2).map((c) => parseNumInterval(c)),
      });
    }
    if (dataRows.length < 3) continue;

    let diagMatches = 0;
    for (let r = 0; r < dataRows.length; r++) {
      const dr = dataRows[r];
      const diag = dr?.cells[r];
      if (!dr || !diag) continue;
      const sqrtAve = Math.sqrt(dr.ave.val);
      if (Math.abs(diag.val - sqrtAve) <= 0.015) {
        diagMatches++;
      } else if (Math.abs(diag.val - dr.ave.val) > 0.015 && diag.val <= 1) {
        const key = `fl-diag:${dr.name}:${diag.raw}:${dr.ave.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-fl-diag-${findings.length + 1}`,
            detector: "sem_reliability_bounds",
            label: `Fornell-Larcker diagonal disagrees with √AVE (${dr.name})`,
            severity: "HIGH",
            excerpt: `${dr.name}: AVE = ${dr.ave.raw}, diagonal = ${diag.raw}`,
            reported: `AVE = ${dr.ave.raw}, diagonal = ${diag.raw}`,
            computed: `√AVE = ${sqrtAve.toFixed(3)}`,
            explanation: `In a Fornell-Larcker table, the diagonal equals √AVE (${sqrtAve.toFixed(3)}) or AVE (${dr.ave.raw}); printed ${diag.raw} matches neither.`,
            assumption: "Applies when column 1 is AVE and the diagonal prints √AVE.",
          });
        }
      }
    }

    if (diagMatches >= Math.max(2, dataRows.length - 1) && claimsDiscriminantOk) {
      for (let r = 0; r < dataRows.length; r++) {
        const dr = dataRows[r];
        const diagR = dr?.cells[r];
        if (!dr || !diagR) continue;
        for (let c = 0; c < r; c++) {
          const dc = dataRows[c];
          const diagC = dc?.cells[c];
          const corr = dr.cells[c];
          if (!dc || !diagC || !corr) continue;
          if (Math.abs(corr.val) > Math.max(diagR.val, diagC.val) + 0.004) {
            const key = `fl-claim:${dr.name}:${dc.name}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-fl-claim-${findings.length + 1}`,
                detector: "sem_reliability_bounds",
                label: `Discriminant-validity claim contradicted by Fornell-Larcker table (${dr.name}–${dc.name})`,
                severity: "MEDIUM",
                excerpt: `${dr.name}–${dc.name}: |r| = ${corr.raw} > √AVE(${dr.name}) = ${diagR.raw} and √AVE(${dc.name}) = ${diagC.raw}`,
                reported: `|r| = ${corr.raw} (√AVE = ${diagR.raw}, ${diagC.raw})`,
                computed: `Fornell-Larcker requires |r| < min(${diagR.raw}, ${diagC.raw})`,
                explanation: `The text reports that discriminant validity was established, but in the Fornell-Larcker table the correlation between ${dr.name} and ${dc.name} (${corr.raw}) exceeds both constructs' √AVE values (${diagR.raw} and ${diagC.raw}).`,
                assumption: "Applies when the authors rely on the Fornell-Larcker criterion without acknowledging the violation.",
              });
            }
          }
        }
      }
    }
  }

  const flViolationAcknowledged =
    /\bfornell[-–—\s]+larcker\b[^.]{0,160}\b(?:violat|fail|exceed|not\s+met|however|although|instead\s+rel|htmt\s+was\s+used)\b/i.test(
      text,
    );
  if (claimsDiscriminantOk && !flViolationAcknowledged) {
    for (let i = 0; i < lines.length; i++) {
      const cap = lines[i] ?? "";
      if (!/fornell[-–—\s]+larcker|square\s+roots?\s+of\s+ave/i.test(cap) || cap.length > 180) {
        continue;
      }
      const hIdx = (lines[i + 1] ?? "").includes("\t")
        ? i + 1
        : (lines[i + 2] ?? "").includes("\t")
          ? i + 2
          : -1;
      if (hIdx === -1) continue;
      const hdr = (lines[hIdx] ?? "").split("\t").map((c) => c.trim());
      if (hdr.length < 3 || /^ave$/i.test(hdr[0] ?? "")) continue;
      let matStartCol = 1;
      while (
        matStartCol < hdr.length &&
        /^(?:s\.?\s*no\.?|inconstant|variable|construct|mean|m|sd|s\.?d\.?|stdev|std\.?\s*dev)$/i.test(
          hdr[matStartCol] ?? "",
        )
      ) {
        matStartCol++;
      }

      const flRows: Array<{ name: string; diag: NumCell; off: (NumCell | null)[] }> = [];
      for (let r = hIdx + 1; r < Math.min(lines.length, hIdx + 20); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = rl.split("\t").map((c) => c.trim());
        const vals: (NumCell | null)[] = [];
        for (let c = matStartCol; c < cells.length; c++) {
          const v = parseNumInterval(cells[c] ?? "");
          if (v && Math.abs(v.val) <= 1.001) vals.push(v);
        }
        const expectedLen = flRows.length + 1;
        if (vals.length === expectedLen) {
          const diag = vals[expectedLen - 1];
          if (diag && diag.val > 0.45 && diag.val < 0.999) {
            flRows.push({
              name: cells[0] || `Row ${expectedLen}`,
              diag,
              off: vals.slice(0, expectedLen - 1),
            });
          }
        }
      }

      if (flRows.length >= 3) {
        for (let r = 0; r < flRows.length; r++) {
          const fr = flRows[r];
          if (!fr) continue;
          for (let c = 0; c < fr.off.length; c++) {
            const fc = flRows[c];
            const corr = fr.off[c];
            if (!fc || !corr) continue;
            const minDiag = Math.min(fr.diag.val, fc.diag.val);
            if (Math.abs(corr.val) > minDiag + 0.015 && Math.abs(corr.val) < 1.0) {
              const key = `fl-standalone:${fr.name}:${fc.name}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `sem-fl-standalone-${findings.length + 1}`,
                  detector: "sem_reliability_bounds",
                  label: `Fornell-Larcker discriminant-validity claim contradicted (${fr.name}–${fc.name})`,
                  severity: "MEDIUM",
                  excerpt: `${fr.name}–${fc.name}: |r| = ${corr.raw} > min(√AVE = ${fr.diag.raw}, ${fc.diag.raw})`,
                  reported: `|r| = ${corr.raw} (diagonals = ${fr.diag.raw}, ${fc.diag.raw})`,
                  computed: `Fornell-Larcker requires |r| < min(${fr.diag.raw}, ${fc.diag.raw})`,
                  explanation: `The text asserts discriminant validity under the Fornell-Larcker criterion, yet the printed inter-construct correlation (${corr.raw}) exceeds the construct √AVE diagonal (${minDiag.toFixed(3)}).`,
                  assumption: "Applies to lower-triangular Fornell-Larcker tables with √AVE on the diagonal when no breach is acknowledged.",
                });
              }
            }
          }
        }
      }
    }
  }

  interface LoadingBlock {
    tableId: number;
    tableLine: number;
    name: string;
    key: string;
    loadings: NumCell[];
  }

  const loadingBlocksByKey = new Map<string, LoadingBlock[]>();
  const EFA_OR_ROTATED_CUE =
    /\b(?:efa|exploratory\s+factor|pattern\s+matrix|structure\s+matrix|rotat(?:ed|ion)|varimax|promax|oblimin|quartimax|comm?unalit|commonality|commonalities|eigenvalue|cross[- ]?loading|unstandardized)\b/i;
  const LOADING_COL_RE =
    /^(?:(?:standardized\s+)?(?:factor\s+|outer\s+)?loadings?|standardized\s+regression\s+weights?|std\.?\s*(?:factor\s+)?loadings?|std\.?\s*est(?:imate)?(?:\s*\([^)]*\))?|λ|lambda)$/i;

  let loadingTableSeq = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;

    if (
      hdr.some((h) => /^(?:c\.?r\.?|composite\s+reliability)(?:\s*\([^)]*\))?$/i.test(h)) &&
      hdr.some((h) => /^(?:ave|average\s+variance\s+extracted)(?:\s*\([^)]*\))?$/i.test(h))
    ) {
      continue;
    }

    const loadCol = hdr.findIndex((h) => LOADING_COL_RE.test(h));
    if (loadCol <= 0) continue;

    const tableCtx = lines
      .slice(Math.max(0, i - 4), i + 1)
      .join(" ");
    if (EFA_OR_ROTATED_CUE.test(tableCtx) || hdr.some((h) => EFA_OR_ROTATED_CUE.test(h))) {
      continue;
    }
    const loadingColCount = hdr.filter((h) => LOADING_COL_RE.test(h)).length;
    if (loadingColCount > 1) continue;

    const firstHdr = hdr[0] ?? "";
    const firstIsFactorCol =
      /^(?:factor|construct|dimension|latent(?:\s+variable)?|scale|subscale|variable|domain|component)s?$/i.test(
        firstHdr,
      );
    if (!firstIsFactorCol) continue;

    loadingTableSeq++;
    let curName = "";
    let curLoadings: NumCell[] = [];
    const flushBlock = () => {
      if (curName && curLoadings.length >= 2) {
        const key = normConstructKey(curName);
        if (key.length >= 2) {
          const list = loadingBlocksByKey.get(key) ?? [];
          list.push({
            tableId: loadingTableSeq,
            tableLine: i,
            name: curName,
            key,
            loadings: curLoadings,
          });
          loadingBlocksByKey.set(key, list);
        }
      }
      curName = "";
      curLoadings = [];
    };

    for (let r = i + 1; r < Math.min(lines.length, i + 120); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      if (cells.length === 0) break;

      let lCell: NumCell | null = null;
      if (cells.length === hdr.length) {
        const first = cells[0] ?? "";
        if (first && parseNumInterval(first) === null) {
          if (curName && normConstructKey(first) !== normConstructKey(curName)) {
            flushBlock();
          }
          if (!curName) curName = first;
        }
        lCell = parseNumInterval(cells[loadCol] ?? "");
      } else if (curName && cells.length === hdr.length - 1) {
        lCell = parseNumInterval(cells[loadCol - 1] ?? "");
      } else if (cells.length > loadCol) {
        const first = cells[0] ?? "";
        if (first && parseNumInterval(first) === null) {
          if (curName && normConstructKey(first) !== normConstructKey(curName)) {
            flushBlock();
          }
          if (!curName) curName = first;
        }
        lCell = parseNumInterval(cells[loadCol] ?? "");
      }

      if (curName && lCell && lCell.val > 0.05 && lCell.val <= 1.0) {
        curLoadings.push(lCell);
      }
    }
    flushBlock();
  }

  if (loadingBlocksByKey.size > 0) {
    const hasCorrErrorsCue =
      /\b(?:correlat(?:ed|ing)\s+(?:error|residual)s?|error\s+covariances?|residual\s+covariances?|modification\s+indices?)\b/i.test(
        text,
      );

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (!line.includes("\t")) continue;
      const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
      if (hdr.length < 3) continue;
      const crColExplicitC = hdr.findIndex((h) =>
        /^(?:c\.?r\.?|composite\s+reliability)\s*\(\s*(?:rho[_\s-]*c|ρ[_\s-]*c)\s*\)$/i.test(h),
      );
      const crColGeneric = hdr.findIndex(
        (h) =>
          /^(?:c\.?r\.?|composite\s+reliability)(?:\s*\([^)]*\))?$/i.test(h) &&
          !/rho[_\s-]*a|ρ[_\s-]*a/i.test(h),
      );
      const crCol = crColExplicitC >= 0 ? crColExplicitC : crColGeneric;
      const aveCol = hdr.findIndex((h) =>
        /^(?:ave|average\s+variance\s+extracted)(?:\s*\([^)]*\))?$/i.test(h),
      );
      const alphaCol = hdr.findIndex((h) =>
        /^(?:α|alpha|cronbach['’]?s?\s*(?:α|alpha))(?:\s*\([^)]*\))?$/i.test(h),
      );
      if (crCol === -1 || aveCol === -1) continue;
      if (hdr.some((h) => LOADING_COL_RE.test(h))) continue;

      const firstIsMetric =
        crCol === 0 ||
        aveCol === 0 ||
        alphaCol === 0 ||
        /^(?:cronbach|alpha|α|composite|c\.?r\.?|ave|rho)/i.test(hdr[0] ?? "");
      if (firstIsMetric) continue;

      const crRows: Array<{
        name: string;
        key: string;
        cr: NumCell;
        ave: NumCell;
        alpha: NumCell | null;
        rowLine: string;
      }> = [];

      for (let r = i + 1; r < Math.min(lines.length, i + 30); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
        if (cells.length !== hdr.length) continue;
        const name = cells[0] ?? "";
        if (!name || parseNumInterval(name) !== null) continue;
        const cr = parseNumInterval(cells[crCol] ?? "");
        const ave = parseNumInterval(cells[aveCol] ?? "");
        const alpha = alphaCol >= 0 ? parseNumInterval(cells[alphaCol] ?? "") : null;
        if (!cr || !ave || cr.val <= 0 || cr.val >= 1 || ave.val <= 0 || ave.val >= 1) continue;
        const key = normConstructKey(name);
        if (key.length < 2) continue;
        crRows.push({ name, key, cr, ave, alpha, rowLine: rl });
      }

      if (crRows.length === 0) continue;

      for (const row of crRows) {
        const cands = loadingBlocksByKey.get(row.key);
        if (!cands || cands.length === 0) continue;

        const evalBlock = (blk: LoadingBlock) => {
          const k = blk.loadings.length;
          const aveMin =
            blk.loadings.reduce((s, l) => s + Math.max(0, l.lo) ** 2, 0) / k;
          const aveMax =
            blk.loadings.reduce((s, l) => s + Math.min(1, l.hi) ** 2, 0) / k;
          const aveMid = blk.loadings.reduce((s, l) => s + l.val * l.val, 0) / k;

          const sumMin = blk.loadings.reduce((s, l) => s + Math.max(0, l.lo), 0);
          const sumMax = blk.loadings.reduce((s, l) => s + Math.min(1, l.hi), 0);
          const errMin = blk.loadings.reduce(
            (s, l) => s + Math.max(0, 1 - Math.min(1, l.hi) ** 2),
            0,
          );
          const errMax = blk.loadings.reduce(
            (s, l) => s + Math.max(0, 1 - Math.max(0, l.lo) ** 2),
            0,
          );
          const crMin = (sumMin * sumMin) / Math.max(1e-9, sumMin * sumMin + errMax);
          const crMax = (sumMax * sumMax) / Math.max(1e-9, sumMax * sumMax + errMin);
          const sumMid = blk.loadings.reduce((s, l) => s + l.val, 0);
          const errMid = blk.loadings.reduce(
            (s, l) => s + Math.max(0, 1 - l.val * l.val),
            0,
          );
          const crMid = (sumMid * sumMid) / Math.max(1e-9, sumMid * sumMid + errMid);

          const aveMatch =
            row.ave.hi >= aveMin - 0.015 && row.ave.lo <= aveMax + 0.015;
          const crMatch =
            row.cr.hi >= crMin - 0.012 && row.cr.lo <= crMax + 0.012;
          return { blk, k, aveMin, aveMax, aveMid, crMin, crMax, crMid, aveMatch, crMatch };
        };

        const evals = cands.map(evalBlock);
        if (evals.some((e) => e.aveMatch && e.crMatch)) continue;

        evals.sort((a, b) => {
          if (a.aveMatch !== b.aveMatch) return a.aveMatch ? -1 : 1;
          return Math.abs(a.blk.tableLine - i) - Math.abs(b.blk.tableLine - i);
        });
        const best = evals[0];
        if (!best) continue;

        if (best.aveMatch) {
          const aveMaxBound = Math.min(0.9999, row.ave.hi);
          const crCeiling = (best.k * aveMaxBound) / (1 + (best.k - 1) * aveMaxBound);
          const violatesCeiling = row.cr.lo > crCeiling + 0.005;

          const likelyRhoA =
            isPlsPaper &&
            crColExplicitC === -1 &&
            row.cr.val < best.crMid &&
            row.alpha !== null &&
            Math.abs(row.cr.val - row.alpha.val) <= 0.045;
          const lowerWithCorrErr =
            hasCorrErrorsCue && row.cr.hi < best.crMin && best.crMin - row.cr.hi < 0.045;

          if (
            !likelyRhoA &&
            !lowerWithCorrErr &&
            (violatesCeiling || row.cr.lo > best.crMax + 0.012 || row.cr.hi < best.crMin - 0.025)
          ) {
            const key = `xtable-cr:${row.key}:${row.cr.raw}:${best.k}`;
            if (!seen.has(key)) {
              seen.add(key);
              const ceilNote = violatesCeiling
                ? ` It also exceeds the Spearman-Brown ceiling k·AVE/(1 + (k−1)·AVE) = ${crCeiling.toFixed(3)} for k = ${best.k}.`
                : "";
              findings.push({
                id: `sem-rel-xtbl-cr-${findings.length + 1}`,
                detector: "sem_reliability_bounds",
                label: `Cross-table CR contradicts printed CFA loadings (${row.name}, k=${best.k})`,
                severity: violatesCeiling ? "CRITICAL" : "HIGH",
                excerpt: `${row.name}: loadings [${best.blk.loadings.map((l) => l.raw).join(", ")}] vs ${row.rowLine.replace(/\s+/g, " ").trim()}`.slice(0, 200),
                reported: `${row.name}: CR = ${row.cr.raw}, AVE = ${row.ave.raw} (k = ${best.k})`,
                computed: `CR = ${best.crMid.toFixed(3)} (interval [${best.crMin.toFixed(3)}, ${best.crMax.toFixed(3)}]; AVE = ${best.aveMid.toFixed(3)}; ceiling = ${crCeiling.toFixed(3)})`,
                explanation: `Joining ${row.name} (k = ${best.k} items: ${best.blk.loadings.map((l) => l.raw).join(", ")}) from the standardized loading table reproduces AVE = ${best.aveMid.toFixed(3)} (matching printed ${row.ave.raw}) but gives Jöreskog CR = ${best.crMid.toFixed(3)} (rounding band [${best.crMin.toFixed(3)}, ${best.crMax.toFixed(3)}]), contradicting printed CR = ${row.cr.raw}.${ceilNote}`,
                assumption:
                  "Applies when both tables summarize the same final retained items for this construct with standardized loadings and uncorrelated measurement errors.",
              });
            }
          }
        } else if (
          cands.length === 1 &&
          crRows.every((r) => loadingBlocksByKey.has(r.key)) &&
          (row.ave.hi < best.aveMin - 0.045 || row.ave.lo > best.aveMax + 0.045)
        ) {
          const key = `xtable-ave:${row.key}:${row.ave.raw}:${best.k}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-rel-xtbl-ave-${findings.length + 1}`,
              detector: "sem_reliability_bounds",
              label: `Cross-table AVE contradicts printed CFA loadings (${row.name}, k=${best.k})`,
              severity: "HIGH",
              excerpt: `${row.name}: loadings [${best.blk.loadings.map((l) => l.raw).join(", ")}] vs ${row.rowLine.replace(/\s+/g, " ").trim()}`.slice(0, 200),
              reported: `${row.name}: AVE = ${row.ave.raw} (k = ${best.k})`,
              computed: `AVE = Σλ²/k = ${best.aveMid.toFixed(3)} (interval [${best.aveMin.toFixed(3)}, ${best.aveMax.toFixed(3)}])`,
              explanation: `Recomputing AVE from the ${best.k} standardized loadings of ${row.name} (${best.blk.loadings.map((l) => l.raw).join(", ")}) yields ${best.aveMid.toFixed(3)}, contradicting reported AVE = ${row.ave.raw}.`,
              assumption:
                "Applies when both tables refer to the same final retained item set for each construct.",
            });
          }
        }
      }
    }
  }

  return findings;
}

const PLS_SOFTWARE_CUE = /\b(?:smartpls|pls[- ]?sem|warppls|adanco|seminr)\b/i;

export function scanPlsSemIdentities(text: string, preLines?: string[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (!PLS_SOFTWARE_CUE.test(text)) return findings;
  const seen = new Set<string>();
  const lines = preLines ?? text.split(/\r?\n/);
  const isWarpPls = /\bwarppls\b/i.test(text);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());

    const oCol = hdr.findIndex((h) => /^original\s+sample(?:\s*\(o\))?$|^o$/i.test(h));
    const sdCol = hdr.findIndex((h) =>
      /^(?:standard\s+deviation(?:\s*\(stdev\))?|stdev)$/i.test(h),
    );
    const tCol = hdr.findIndex((h) =>
      /^t\s*(?:statistics?|values?)(?:\s*\(\|o\/stdev\|\))?$/i.test(h),
    );
    if (oCol >= 0 && sdCol >= 0 && tCol >= 0) {
      for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.includes("\t")) break;
        const cells = rowLine.split("\t").map((c) => c.trim());
        const o = parseNumInterval(cells[oCol] ?? "");
        const sd = parseNumInterval(cells[sdCol] ?? "");
        const t = parseNumInterval(cells[tCol] ?? "");
        if (!o || !sd || !t || sd.lo <= 0) continue;
        const tLo = Math.min(Math.abs(o.lo), Math.abs(o.hi)) / sd.hi;
        const tHi = Math.max(Math.abs(o.lo), Math.abs(o.hi)) / sd.lo;
        const repLo = Math.min(Math.abs(t.lo), Math.abs(t.hi));
        const repHi = Math.max(Math.abs(t.lo), Math.abs(t.hi));
        if (!intervalsOverlap([tLo, tHi], [repLo, repHi], 0.03)) {
          const calc = Math.abs(o.val) / sd.val;
          const key = `pls-t:${o.raw}:${sd.raw}:${t.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-pls-t-${findings.length + 1}`,
              detector: "sem_pls_identities",
              label: "PLS-SEM bootstrap T statistic contradicts |O / STDEV|",
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `O = ${o.raw}, STDEV = ${sd.raw}, T = ${t.raw}`,
              computed: `|O / STDEV| = ${calc.toFixed(3)}`,
              explanation: `In SmartPLS/PLS-SEM, T = |Original sample (O) / STDEV|. Dividing |${o.raw}| by ${sd.raw} yields ${calc.toFixed(3)}, contradicting reported T = ${t.raw}.`,
              assumption: "Applies to standard SmartPLS bootstrap tables using Original Sample (O).",
            });
          }
        }
      }
    }

    const r2Col = hdr.findIndex((h) => /^(?:r2|r²|r\s*square)$/i.test(h));
    const f2Col = hdr.findIndex((h) => /^(?:f2|f²|f\s*square)$/i.test(h));
    const vifCol = hdr.findIndex((h) => /^(?:inner\s+|outer\s+)?vif$/i.test(h));
    const rmseCol = hdr.findIndex((h) => /^(?:pls[- ]?sem\s+)?rmse$/i.test(h));
    const maeCol = hdr.findIndex((h) => /^(?:pls[- ]?sem\s+)?mae$/i.test(h));

    if (r2Col >= 0 || f2Col >= 0 || vifCol >= 0 || (rmseCol >= 0 && maeCol >= 0)) {
      const firstIsMetric =
        r2Col === 0 || f2Col === 0 || vifCol === 0 || rmseCol === 0 || maeCol === 0;
      const secondIsLabel = /^(?:item|indicator|code|construct|variable)/i.test(hdr[1] ?? "");
      for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.includes("\t")) break;
        const cells = rowLine.split("\t").map((c) => c.trim());
        const off = resolveRowOffset(hdr, cells, firstIsMetric, secondIsLabel);
        if (off === null) continue;

        if (r2Col >= 0 && f2Col >= 0 && !isWarpPls) {
          const r2 = parseNumInterval(cells[r2Col + off] ?? "");
          const f2 = parseNumInterval(cells[f2Col + off] ?? "");
          if (r2 && f2 && r2.val >= 0 && r2.hi < 0.995) {
            const ceil = r2.hi / (1 - r2.hi);
            if (f2.lo > ceil + 0.01) {
              const key = `pls-f2:${r2.raw}:${f2.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `sem-pls-f2-${findings.length + 1}`,
                  detector: "sem_pls_identities",
                  label: "PLS-SEM f² exceeds mathematical ceiling R² / (1 − R²)",
                  severity: "CRITICAL",
                  excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `R² = ${r2.raw}, f² = ${f2.raw}`,
                  computed: `f² ≤ R² / (1 − R²) = ${ceil.toFixed(3)}`,
                  explanation: `Because Cohen's f² = (R² − R²_excl) / (1 − R²) and R²_excl ≥ 0, f² can never exceed R² / (1 − R²) = ${ceil.toFixed(3)}; reported f² = ${f2.raw}.`,
                  assumption: "Applies to standard Cohen f² in PLS-SEM (not WarpPLS |β·r| effect sizes).",
                });
              }
            }
          }
        }

        if (vifCol >= 0) {
          const vif = parseNumInterval(cells[vifCol + off] ?? "");
          if (vif && vif.val > 0 && vif.hi < 0.995) {
            const key = `pls-vif:${vif.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-pls-vif-${findings.length + 1}`,
                detector: "sem_pls_identities",
                label: "Impossible Variance Inflation Factor (VIF < 1.0)",
                severity: "CRITICAL",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `VIF = ${vif.raw}`,
                computed: "VIF = 1 / (1 − R²_j) ≥ 1.0",
                explanation: `A Variance Inflation Factor cannot be less than 1.0; reported VIF = ${vif.raw}.`,
                assumption: "Applies to VIF columns (not tolerance = 1 / VIF).",
              });
            }
          }
        }

        if (rmseCol >= 0 && maeCol >= 0) {
          const rmse = parseNumInterval(cells[rmseCol + off] ?? "");
          const mae = parseNumInterval(cells[maeCol + off] ?? "");
          if (rmse && mae && rmse.val >= 0 && mae.val >= 0 && rmse.hi < mae.lo - 0.002) {
            const key = `pls-rmse-mae:${rmse.raw}:${mae.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-pls-rmse-${findings.length + 1}`,
                detector: "sem_pls_identities",
                label: "Impossible PLSpredict error: RMSE is smaller than MAE",
                severity: "CRITICAL",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `RMSE = ${rmse.raw}, MAE = ${mae.raw}`,
                computed: "RMSE ≥ MAE always by Cauchy-Schwarz",
                explanation: `On the same set of prediction errors, RMSE is always at least MAE; reported RMSE (${rmse.raw}) < MAE (${mae.raw}).`,
                assumption: "Applies when RMSE and MAE summarize the same model's predictions.",
              });
            }
          }
        }
      }
    }

    const loadCol = hdr.findIndex((h) => /^(?:factor\s+|outer\s+)?loadings?$/i.test(h));
    if (loadCol >= 0 && vifCol >= 0 && !/\binner\s+vif\b/i.test(hdr[vifCol] ?? "")) {
      let curConstruct = "";
      let items: Array<{ item: string; lam: NumCell; vif: NumCell; line: string }> = [];

      const flushVifBlock = () => {
        if (items.length >= 2) {
          for (let a = 0; a < items.length; a++) {
            const ia = items[a];
            if (!ia) continue;
            let bestRMin = 0;
            let partner: { item: string; lam: NumCell } | null = null;
            for (let b = 0; b < items.length; b++) {
              if (a === b) continue;
              const ib = items[b];
              if (!ib) continue;
              const la = Math.max(0, Math.min(1, ia.lam.lo));
              const lb = Math.max(0, Math.min(1, ib.lam.lo));
              const rMin =
                la * lb - Math.sqrt(Math.max(0, 1 - la * la) * Math.max(0, 1 - lb * lb));
              if (rMin > bestRMin) {
                bestRMin = rMin;
                partner = ib;
              }
            }
            if (bestRMin > 0.65 && partner) {
              const vifFloor = 1 / Math.max(1e-6, 1 - bestRMin * bestRMin);
              if (ia.vif.hi < vifFloor * 0.82 && vifFloor - ia.vif.hi >= 1.5) {
                const key = `pls-vif-load:${curConstruct}:${ia.item}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `sem-pls-vif-load-${findings.length + 1}`,
                    detector: "sem_pls_identities",
                    label: `Outer VIF contradicts factor loadings by Cauchy–Schwarz (${curConstruct || ia.item})`,
                    severity: "CRITICAL",
                    excerpt: ia.line.replace(/\s+/g, " ").trim().slice(0, 180),
                    reported: `${ia.item}: λ = ${ia.lam.raw} (partner ${partner.item}: λ = ${partner.lam.raw}), VIF = ${ia.vif.raw}`,
                    computed: `r_min ≥ ${bestRMin.toFixed(3)} ⇒ Outer VIF ≥ ${vifFloor.toFixed(2)}`,
                    explanation: `Two indicators of the same construct with loadings ${ia.lam.raw} and ${partner.lam.raw} must correlate by at least r ≥ λ₁λ₂ − √((1−λ₁²)(1−λ₂²)) = ${bestRMin.toFixed(3)}, mathematically forcing outer VIF ≥ 1/(1 − r²) = ${vifFloor.toFixed(2)} — contradicting reported VIF = ${ia.vif.raw}.`,
                    assumption: "Applies to outer (indicator-level) VIFs of reflective indicators loading on the same construct.",
                  });
                }
              }
            }
          }
        }
        curConstruct = "";
        items = [];
      };

      for (let r = i + 1; r < Math.min(lines.length, i + 90); r++) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.includes("\t")) break;
        const cells = rowLine.split("\t").map((c) => c.trim());
        if (cells.length === hdr.length) {
          const lam = parseNumInterval(cells[loadCol] ?? "");
          const vif = parseNumInterval(cells[vifCol] ?? "");
          if (cells[0] && cells[0].length > 1) {
            flushVifBlock();
            curConstruct = cells[0];
          }
          if (lam && vif && lam.val > 0 && lam.val <= 1 && vif.val >= 1) {
            items.push({ item: cells[1] || cells[0] || `Row ${r}`, lam, vif, line: rowLine });
          }
        } else if (curConstruct && cells.length >= 3 && cells.length < hdr.length) {
          const lam = parseNumInterval(cells[loadCol - 1] ?? "");
          const vif = parseNumInterval(cells[vifCol - 1] ?? "");
          if (lam && vif && lam.val > 0 && lam.val <= 1 && vif.val >= 1) {
            items.push({ item: cells[0] || `Row ${r}`, lam, vif, line: rowLine });
          }
        }
      }
      flushVifBlock();
    }
  }

  return findings;
}

export function scanEfaVarianceAlgebra(text: string, preLines?: string[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = preLines ?? text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const eigCol = hdr.findIndex((h) => /^(?:total|eigenvalue|initial\s+eigenvalues?)$/i.test(h));
    const pctCol = hdr.findIndex((h) => /^%?\s*(?:of\s+)?variance(?:\s*%)?$/i.test(h));
    const cumCol = hdr.findIndex((h) => /^cumulative\s*%?$/i.test(h));
    if (eigCol === -1 || pctCol === -1) continue;

    const ctx = lines.slice(Math.max(0, i - 5), i + 2).join(" ");
    if (/\bcovariance\s+matrix\b/i.test(ctx)) continue;

    const prevLine = lines[i - 1] ?? "";
    const firstDataRow = lines[i + 1] ?? "";
    const firstDataCells = firstDataRow.includes("\t")
      ? firstDataRow.split("\t").map((c) => c.trim())
      : [];
    const hasRowspanOffset =
      eigCol === 0 &&
      (/^(?:component|factor)\b/i.test(prevLine.trim()) ||
        (firstDataCells.length === hdr.length + 1 && firstDataCells[0] === "1"));
    const colOff = hasRowspanOffset ? 1 : 0;

    const impliedP: Array<{ row: string; pLo: number; pHi: number; eig: string; pct: string }> = [];
    let runningPct = 0;
    for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      const eig = parseNumInterval(cells[eigCol + colOff] ?? "");
      const pct = parseNumInterval((cells[pctCol + colOff] ?? "").replace(/%/g, ""));
      const cum =
        cumCol >= 0
          ? parseNumInterval((cells[cumCol + colOff] ?? "").replace(/%/g, ""))
          : null;
      if (!eig || !pct || eig.val <= 0 || pct.val <= 0) continue;

      runningPct += pct.val;
      const pLo = (100 * Math.max(1e-6, eig.lo)) / pct.hi;
      const pHi = (100 * eig.hi) / Math.max(1e-6, pct.lo);
      impliedP.push({ row: rowLine, pLo, pHi, eig: eig.raw, pct: pct.raw });

      if (cum && cum.lo > 100.5) {
        const key = `efa-cum100:${cum.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-efa-cum-${findings.length + 1}`,
            detector: "sem_efa_algebra",
            label: "EFA/PCA cumulative variance exceeds 100%",
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `Cumulative % = ${cum.raw}%`,
            computed: "Cumulative variance ≤ 100%",
            explanation: `Cumulative variance explained in EFA/PCA cannot exceed 100%; reported ${cum.raw}%.`,
            assumption: "Applies to correlation-matrix EFA/PCA variance-explained tables.",
          });
        }
      }
    }

    if (impliedP.length >= 2) {
      let maxLo = impliedP[0];
      let minHi = impliedP[0];
      for (const item of impliedP) {
        if (maxLo && item.pLo > maxLo.pLo) maxLo = item;
        if (minHi && item.pHi < minHi.pHi) minHi = item;
      }
      if (maxLo && minHi && maxLo.pLo > minHi.pHi + 0.5) {
        const key = `efa-p:${minHi.eig}:${maxLo.eig}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-efa-p-${findings.length + 1}`,
            detector: "sem_efa_algebra",
            label: "EFA/PCA eigenvalue and % variance rows imply conflicting item counts p",
            severity: "HIGH",
            excerpt: `eig=${minHi.eig} (${minHi.pct}%) vs eig=${maxLo.eig} (${maxLo.pct}%)`,
            reported: `p ∈ [${minHi.pLo.toFixed(1)}, ${minHi.pHi.toFixed(1)}] vs [${maxLo.pLo.toFixed(1)}, ${maxLo.pHi.toFixed(1)}]`,
            computed: "100 × eigenvalue / % variance must equal one constant integer p across all rows",
            explanation: `Under correlation-matrix extraction, % variance = 100 × eigenvalue / p. These rows imply incompatible item counts p (${minHi.pHi.toFixed(1)} vs ${maxLo.pLo.toFixed(1)}).`,
            assumption: "Applies to initial or rotated correlation-matrix eigenvalue tables where both columns belong to the same extraction stage.",
          });
        }
      }
    }
    void runningPct;
  }

  return findings;
}

const DESC_STAT_HDR_EXCLUDE_RE =
  /\b(?:iqr|interquartile|ci|confidence|quartile|s\.?d\.?|std\.?\s*dev|s\.?e\.?|std\.?\s*err|sem|range|diff(?:erence)?|change|delta|ratio|log|rank|count|freq|%|percent|p[- ]?val|t[- ]?val|z[- ]?val|median|mode|sum|total)\b/i;

function isMinDescHdr(h: string): boolean {
  return (
    !DESC_STAT_HDR_EXCLUDE_RE.test(h) &&
    /^min(?:imum|\.)?(?:\s+(?:[a-z]+\s+)?(?:value|val|score|rating|level|obs(?:erved)?|recorded))?(?:\s*\([^)]*\))?$/i.test(
      h.trim(),
    )
  );
}

function isMaxDescHdr(h: string): boolean {
  return (
    !DESC_STAT_HDR_EXCLUDE_RE.test(h) &&
    /^max(?:imum|\.)?(?:\s+(?:[a-z]+\s+)?(?:value|val|score|rating|level|obs(?:erved)?|recorded))?(?:\s*\([^)]*\))?$/i.test(
      h.trim(),
    )
  );
}

function isMeanDescHdr(h: string): boolean {
  return (
    !DESC_STAT_HDR_EXCLUDE_RE.test(h) &&
    /^(?:mean(?:\s+(?:[a-z]+\s+)?(?:value|val|score|rating|level|obs(?:erved)?|recorded))?|m|x̄|x̅|x)(?:\s*\([^)]*\))?$/i.test(
      h.trim(),
    )
  );
}

function isSdDescHdr(h: string): boolean {
  return /^(?:s\.?d\.?|std\.?\s*dev(?:iation)?|standard\s+deviation|σ)(?:\s+(?:[a-z]+\s+)?(?:value|val|score))?(?:\s*\([^)]*\))?$/i.test(
    h.trim(),
  );
}

export function scanNormalityMomentBounds(text: string, preLines?: string[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = preLines ?? text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const skewCol = hdr.findIndex((h) => /^skew(?:ness)?(?:\s*\([^)]*\))?$/i.test(h));
    const kurtCol = hdr.findIndex((h) =>
      /^(?:excess\s+)?kurt(?:osis)?(?:\s*\([^)]*\))?$/i.test(h),
    );
    if (skewCol === -1 || kurtCol === -1) continue;

    const nextSub = lines[i + 1] ?? "";
    if (nextSub.includes("\t") && /\b(?:valid|missing|stat(?:istic)?|std\.?\s*err)\b/i.test(nextSub) && parseNumInterval(nextSub.split("\t")[0] ?? "") === null && nextSub.split("\t").length !== hdr.length) {
      continue;
    }

    const firstIsMetric =
      /^(?:m|mean|sd|s\.?d\.?|median|min(?:imum)?|max(?:imum)?|skew|kurt|n)$/i.test(
        hdr[0] ?? "",
      );
    const secondIsLabel = /^(?:item|question|statement|indicator|variable|subscale)/i.test(
      hdr[1] ?? "",
    );

    for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      if (
        cells.filter((c) => /^(?:n|%|f|p|df|mean|sd|median|iqr|z|t|valid|missing)$/i.test(c))
          .length >= 2 &&
        parseNumInterval(cells[skewCol] ?? "") === null &&
        parseNumInterval(cells[kurtCol] ?? "") === null
      ) {
        break;
      }
      const off = resolveRowOffset(hdr, cells, firstIsMetric, secondIsLabel);
      if (off === null) continue;
      const sk = parseNumInterval(cells[skewCol + off] ?? "");
      const ku = parseNumInterval(cells[kurtCol + off] ?? "");
      if (!sk || !ku) continue;
      if (Math.abs(sk.val) > 20) continue;
      const absSkMin = Math.min(Math.abs(sk.lo), Math.abs(sk.hi));
      const minExcessKurt = absSkMin * absSkMin - 2;
      if (ku.hi < minExcessKurt - 0.15) {
        const key = `norm-moment:${sk.raw}:${ku.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-norm-moment-${findings.length + 1}`,
            detector: "sem_normality_bounds",
            label: "Impossible skewness–kurtosis pair (violates excess kurtosis ≥ skew² − 2)",
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `Skewness = ${sk.raw}, Kurtosis = ${ku.raw}`,
            computed: `Excess kurtosis must be ≥ ${minExcessKurt.toFixed(3)} (raw kurtosis ≥ ${(minExcessKurt + 3).toFixed(3)})`,
            explanation: `For any real distribution, Pearson's moment inequality requires excess kurtosis ≥ skew² − 2 (${minExcessKurt.toFixed(3)}). Reported kurtosis (${ku.raw}) violates this lower bound under both excess and raw (+3) conventions.`,
            assumption: "Applies to sample skewness and kurtosis from the same variable (with margin for SPSS bias-adjusted G2).",
          });
        }
      }
    }

    const crCols: number[] = [];
    for (let c = 0; c < hdr.length; c++) {
      if (/^c\.?r\.?$/i.test(hdr[c] ?? "")) crCols.push(c);
    }
    if (crCols.length >= 2 && crCols[0] === skewCol + 1 && crCols[1] === kurtCol + 1) {
      const skCrCol = crCols[0];
      const kuCrCol = crCols[1];
      for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.includes("\t")) break;
        const cells = rowLine.split("\t").map((c) => c.trim());
        const sk = parseNumInterval(cells[skewCol] ?? "");
        const skCr = parseNumInterval(cells[skCrCol] ?? "");
        const ku = parseNumInterval(cells[kurtCol] ?? "");
        const kuCr = parseNumInterval(cells[kuCrCol] ?? "");
        if (!sk || !skCr || !ku || !kuCr) continue;
        if (Math.abs(sk.val) < 0.1 || Math.abs(ku.val) < 0.1) continue;
        if (Math.abs(skCr.val) < 0.5 || Math.abs(kuCr.val) < 0.5) continue;
        if (Math.sign(sk.val) !== Math.sign(skCr.val) || Math.sign(ku.val) !== Math.sign(kuCr.val)) {
          const key = `amos-norm-sign:${sk.raw}:${skCr.raw}:${ku.raw}:${kuCr.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-amos-norm-sign-${findings.length + 1}`,
              detector: "sem_normality_bounds",
              label: "AMOS normality critical ratio has opposite sign to skewness/kurtosis",
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `skew=${sk.raw} (c.r.=${skCr.raw}), kurt=${ku.raw} (c.r.=${kuCr.raw})`,
              computed: "c.r. = stat / SE must share the sign of stat",
              explanation: `In AMOS normality output, c.r. = skew/√(6/N) and kurt/√(24/N) must share the sign of the statistic.`,
              assumption: "Applies to AMOS Assessment of Normality tables.",
            });
          }
          continue;
        }
        const skCrHalf = (skCr.hi - skCr.lo) / 2;
        const skHalf = (sk.hi - sk.lo) / 2;
        const kuCrHalf = (kuCr.hi - kuCr.lo) / 2;
        const kuHalf = (ku.hi - ku.lo) / 2;
        const skRatio = divPosIntervals(
          [Math.max(1e-6, Math.abs(skCr.val) - skCrHalf), Math.abs(skCr.val) + skCrHalf],
          [Math.max(1e-6, Math.abs(sk.val) - skHalf), Math.abs(sk.val) + skHalf],
        );
        const kuRatio = divPosIntervals(
          [Math.max(1e-6, Math.abs(kuCr.val) - kuCrHalf), Math.abs(kuCr.val) + kuCrHalf],
          [Math.max(1e-6, Math.abs(ku.val) - kuHalf), Math.abs(ku.val) + kuHalf],
        );
        const twoCheck = divPosIntervals(skRatio, kuRatio);
        if (twoCheck[0] > 2.25 || twoCheck[1] < 1.75) {
          const key = `amos-norm-ratio:${sk.raw}:${skCr.raw}:${ku.raw}:${kuCr.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-amos-norm-ratio-${findings.length + 1}`,
              detector: "sem_normality_bounds",
              label: "AMOS normality c.r. ratios contradict √(6/N) vs √(24/N) identity",
              severity: "HIGH",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `skew=${sk.raw} (c.r.=${skCr.raw}), kurt=${ku.raw} (c.r.=${kuCr.raw})`,
              computed: `(c.r._skew/skew) / (c.r._kurt/kurt) ∈ [${twoCheck[0].toFixed(2)}, ${twoCheck[1].toFixed(2)}], must equal 2.00`,
              explanation: `In AMOS normality tables, (c.r._skew / skew) / (c.r._kurt / kurt) = √(24/6) = 2.000 identically for every N; the reported cells imply [${twoCheck[0].toFixed(2)}, ${twoCheck[1].toFixed(2)}].`,
              assumption: "Applies to AMOS Assessment of Normality tables from a single sample N.",
            });
          }
        }
      }
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const rawCells = line.split("\t").map((c) => c.trim());
    let hdr = rawCells;
    let isSpaceMerged = false;
    let headerSkipRows = 0;
    let minCol = hdr.findIndex(isMinDescHdr);
    let maxCol = hdr.findIndex(isMaxDescHdr);
    let meanCol = hdr.findIndex(isMeanDescHdr);
    let sdCol = hdr.findIndex(isSdDescHdr);

    if (
      (minCol === -1 || maxCol === -1 || meanCol === -1) &&
      i + 1 < lines.length &&
      (lines[i + 1] ?? "").includes("\t")
    ) {
      const nextCells = (lines[i + 1] ?? "").split("\t").map((c) => c.trim());
      if (
        nextCells.length === rawCells.length &&
        nextCells.every((c) => c === "" || parseNumInterval(c) === null) &&
        nextCells.some((c) => /^(?:value|val|score|rating|level|obs(?:erved)?|recorded)$/i.test(c))
      ) {
        const merged = rawCells.map((c, idx) => `${c} ${nextCells[idx] ?? ""}`.trim());
        const mMin = merged.findIndex(isMinDescHdr);
        const mMax = merged.findIndex(isMaxDescHdr);
        const mMean = merged.findIndex(isMeanDescHdr);
        const mSd = merged.findIndex(isSdDescHdr);
        if (mMin >= 0 && mMax >= 0 && mMean >= 0) {
          hdr = merged;
          minCol = mMin;
          maxCol = mMax;
          meanCol = mMean;
          sdCol = mSd;
          headerSkipRows = 1;
        }
      }
    }

    if (
      (minCol === -1 || maxCol === -1 || meanCol === -1) &&
      /\bmin(?:imum)?\b/i.test(line) &&
      /\bmax(?:imum)?\b/i.test(line) &&
      /\b(?:mean|x̄|x̅|x)\b/i.test(line) &&
      !/\b(?:iqr|interquartile|ci|confidence|range)\b/i.test(line) &&
      !/[±·]|\bmin\s*[−–-]1\b/i.test(line)
    ) {
      const tokens = line
        .replace(/\t+/g, " ")
        .trim()
        .split(/\s+/);
      const tMin = tokens.findIndex((h) => /^min(?:imum)?$/i.test(h));
      const tMax = tokens.findIndex((h) => /^max(?:imum)?$/i.test(h));
      const tMean = tokens.findIndex((h) => /^(?:mean|m|x̄|x̅|x)$/i.test(h));
      const tSd = tokens.findIndex((h) => /^(?:s\.?d\.?|std\.?\s*dev(?:iation)?|σ)$/i.test(h));
      if (tMin >= 0 && tMax >= 0 && tMean >= 0 && tMax === tMin + 1) {
        hdr = tokens;
        minCol = tMin;
        maxCol = tMax;
        meanCol = tMean;
        sdCol = tSd;
        isSpaceMerged = true;
      }
    }

    if (minCol === -1 || maxCol === -1 || meanCol === -1) continue;
    if (/\b(?:iqr|interquartile|ci|confidence|quartile)\b/i.test(hdr.join(" "))) continue;
    if (hdr.filter((h) => /^\(?[1-9]\d?\)?\.?$/.test(h)).length >= 4) continue;
    const nCol = hdr.findIndex((h) => /^n$/i.test(h));
    const firstIsMetric =
      minCol === 0 || maxCol === 0 || meanCol === 0 || sdCol === 0;
    const secondIsLabel = /^(?:item|question|statement|indicator|variable|subscale)/i.test(
      hdr[1] ?? "",
    );

    let blankStreak = 0;
    const maxBlank = isSpaceMerged ? 6 : 2;
    for (let r = i + 1 + headerSkipRows; r < Math.min(lines.length, i + 140); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) {
        if (/\btable\s+\d+\b/i.test(rowLine)) break;
        blankStreak++;
        if (blankStreak > maxBlank) break;
        continue;
      }
      if (/\*\*/.test(rowLine)) break;
      blankStreak = 0;
      let cells: string[];
      let off = 0;
      if (isSpaceMerged) {
        if (/±/.test(rowLine)) continue;
        const toks = rowLine
          .replace(/[−–]/g, "-")
          .replace(/\t+/g, " ")
          .trim()
          .split(/\s+/);
        if (toks.length !== hdr.length) continue;
        cells = toks;
      } else {
        cells = rowLine.split("\t").map((c) => c.trim());
        const resolved = resolveRowOffset(hdr, cells, firstIsMetric, secondIsLabel);
        if (resolved === null) continue;
        off = resolved;
      }
      const mn = parseNumInterval(cells[minCol + off] ?? "");
      const mx = parseNumInterval(cells[maxCol + off] ?? "");
      const mu = parseNumInterval(cells[meanCol + off] ?? "");
      const sd = sdCol >= 0 ? parseNumInterval(cells[sdCol + off] ?? "") : null;
      if (!mn || !mx || !mu) continue;
      if (mx.val <= mn.val) continue;
      const nRow = nCol >= 0 ? parseNumInterval(cells[nCol + off] ?? "") : null;
      const besselFactor = nRow && nRow.val >= 2 ? nRow.val / (nRow.val - 1) : 1.05;

      const minBound = mn.decimals === 0 ? mn.val : mn.lo;
      const maxBound = mx.decimals === 0 ? mx.val : mx.hi;

      if (mu.hi < minBound - 0.01 || mu.lo > maxBound + 0.01) {
        const key = `bd-mean-oob:${mn.raw}:${mx.raw}:${mu.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-bd-mean-${findings.length + 1}`,
            detector: "sem_normality_bounds",
            label: "Reported mean lies outside its own [Min, Max] range",
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `Min = ${mn.raw}, Max = ${mx.raw}, Mean = ${mu.raw}`,
            computed: `Mean must lie in [${mn.raw}, ${mx.raw}]`,
            explanation: `The arithmetic mean (${mu.raw}) cannot lie outside the observed range [${mn.raw}, ${mx.raw}].`,
            assumption: "Applies when Min, Max, and Mean describe the same variable on the same scale.",
          });
        }
        continue;
      }

      if (!sd || sd.val <= 0) continue;
      const maxProd = Math.max(0, (mu.hi - minBound) * (maxBound - mu.lo));
      const maxSd = Math.sqrt(maxProd * besselFactor);
      if (sd.lo > maxSd * 1.05 + 0.02) {
        const key = `bd-sd:${mn.raw}:${mx.raw}:${mu.raw}:${sd.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-bd-sd-${findings.length + 1}`,
            detector: "sem_normality_bounds",
            label: "Reported SD exceeds Bhatia–Davis mathematical ceiling for [Min, Max, Mean]",
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `Min = ${mn.raw}, Max = ${mx.raw}, Mean = ${mu.raw}, SD = ${sd.raw}`,
            computed: `Max possible SD ≤ ${maxSd.toFixed(3)}`,
            explanation: `By the Bhatia–Davis inequality, SD² ≤ (Mean − Min)(Max − Mean)·N/(N−1), which caps SD at ${maxSd.toFixed(3)}; reported SD = ${sd.raw} is mathematically impossible.`,
            assumption: "Applies to raw sample descriptives where Min, Max, Mean, and SD are on the same scale.",
          });
        }
      }
    }
  }

  const trailingTripleRe =
    /^(.+?)\s+(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s+(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s+(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*$/;
  const multiWordStartRe =
    /\b(?:mean|min(?:imum)?|max(?:imum)?)\s+(?:cell(?:\s+value)?|value|score)\b/i;

  for (let i = 0; i < lines.length; i++) {
    const ln = (lines[i] ?? "").trim();
    if (!ln || ln.includes("\t") || ln.length > 140) continue;
    if (!multiWordStartRe.test(ln)) continue;
    if (/[.?!]\s*$/.test(ln) || /\.{3,}/.test(ln)) continue;

    const hdrLines: string[] = [ln];
    let dataStart = i + 1;
    while (dataStart < Math.min(lines.length, i + 7)) {
      const nextLn = (lines[dataStart] ?? "").trim();
      if (!nextLn || nextLn.includes("\t") || nextLn.length > 100) break;
      if (trailingTripleRe.test(nextLn)) break;
      if (!/^(?:mean|min(?:imum)?|max(?:imum)?|cell|value|val|score|rating|level|metric|ssp|scenario|variable|unit|\([^)]*\))(?:\s+(?:mean|min(?:imum)?|max(?:imum)?|cell|value|val|score|rating|level|\([^)]*\)))*$/i.test(nextLn)) {
        break;
      }
      hdrLines.push(nextLn);
      dataStart++;
    }

    const hdrBlock = hdrLines.join(" ");
    if (DESC_STAT_HDR_EXCLUDE_RE.test(hdrBlock)) continue;
    const mMean = hdrBlock.match(/\bmean\s+(?:cell(?:\s+value)?|value|score)\b/i);
    const mMin = hdrBlock.match(/\bmin(?:imum)?\s+(?:cell(?:\s+value)?|value|score)\b/i);
    const mMax = hdrBlock.match(/\bmax(?:imum)?\s+(?:cell(?:\s+value)?|value|score)\b/i);
    if (!mMean || !mMin || !mMax) continue;
    if (mMean.index === undefined || mMin.index === undefined || mMax.index === undefined) continue;

    const ordered = [
      { kind: "mean" as const, pos: mMean.index },
      { kind: "min" as const, pos: mMin.index },
      { kind: "max" as const, pos: mMax.index },
    ].toSorted((a, b) => a.pos - b.pos);
    const meanSlot = ordered.findIndex((x) => x.kind === "mean");
    const minSlot = ordered.findIndex((x) => x.kind === "min");
    const maxSlot = ordered.findIndex((x) => x.kind === "max");

    interface SpaceDescRow {
      line: string;
      mn: NumCell;
      mx: NumCell;
      mu: NumCell;
    }
    const parsedRows: SpaceDescRow[] = [];
    let missStreak = 0;
    for (let r = dataStart; r < Math.min(lines.length, dataStart + 120); r++) {
      const rowLn = (lines[r] ?? "").trim();
      if (!rowLn) {
        missStreak++;
        if (missStreak >= 2) break;
        continue;
      }
      if (/^(?:table|figure|appendix|reference|chapter)\b/i.test(rowLn)) break;
      const tm = rowLn.match(trailingTripleRe);
      if (!tm?.[2] || !tm[3] || !tm[4]) {
        missStreak++;
        if (missStreak >= 2) break;
        continue;
      }
      missStreak = 0;
      const triple = [
        parseNumInterval(tm[2]),
        parseNumInterval(tm[3]),
        parseNumInterval(tm[4]),
      ];
      const mn = triple[minSlot];
      const mx = triple[maxSlot];
      const mu = triple[meanSlot];
      if (!mn || !mx || !mu) continue;
      parsedRows.push({ line: rowLn, mn, mx, mu });
    }

    const validOrderCount = parsedRows.filter(
      (r) => r.mx.val > r.mn.val && r.mu.val >= r.mn.lo - 0.01 && r.mu.val <= r.mx.hi + 0.01,
    ).length;
    if (validOrderCount < 3) continue;

    for (const r of parsedRows) {
      if (r.mx.val <= r.mn.val) continue;
      const minBound = r.mn.decimals === 0 ? r.mn.val : r.mn.lo;
      const maxBound = r.mx.decimals === 0 ? r.mx.val : r.mx.hi;
      if (r.mu.hi < minBound - 0.01 || r.mu.lo > maxBound + 0.01) {
        const key = `bd-mean-oob:${r.mn.raw}:${r.mx.raw}:${r.mu.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-bd-mean-${findings.length + 1}`,
            detector: "sem_normality_bounds",
            label: "Reported mean lies outside its own [Min, Max] range",
            severity: "CRITICAL",
            excerpt: r.line.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `Min = ${r.mn.raw}, Max = ${r.mx.raw}, Mean = ${r.mu.raw}`,
            computed: `Mean must lie in [${r.mn.raw}, ${r.mx.raw}]`,
            explanation: `The arithmetic mean (${r.mu.raw}) cannot lie outside the observed range [${r.mn.raw}, ${r.mx.raw}].`,
            assumption: "Applies when Min, Max, and Mean describe the same variable on the same scale.",
          });
        }
      }
    }
    i = dataStart - 1;
  }

  return findings;
}

function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, idx) => [...row, b[idx] ?? 0]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r]?.[col] ?? 0) > Math.abs(M[pivot]?.[col] ?? 0)) {
        pivot = r;
      }
    }
    const pivVal = M[pivot]?.[col] ?? 0;
    if (Math.abs(pivVal) < 1e-10) return null;
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot] ?? [];
      M[pivot] = tmp ?? [];
    }
    const pivRow = M[col] ?? [];
    for (let c = col; c <= n; c++) {
      pivRow[c] = (pivRow[c] ?? 0) / pivVal;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const row = M[r] ?? [];
      const factor = row[col] ?? 0;
      for (let c = col; c <= n; c++) {
        row[c] = (row[c] ?? 0) - factor * (pivRow[c] ?? 0);
      }
    }
  }
  return M.map((row) => row[n] ?? 0);
}

function isMatrixPsd(R: number[][]): boolean {
  const n = R.length;
  const L: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = 0;
      for (let k = 0; k < j; k++) {
        sum += (L[i]?.[k] ?? 0) * (L[j]?.[k] ?? 0);
      }
      const val = (R[i]?.[j] ?? 0) - sum;
      if (i === j) {
        if (val <= 1e-6) return false;
        const rowI = L[i];
        if (rowI) rowI[j] = Math.sqrt(val);
      } else {
        const rowI = L[i];
        const diagJ = L[j]?.[j] ?? 1;
        if (rowI) rowI[j] = val / diagJ;
      }
    }
  }
  return true;
}

function maxVifOf(Rxx: number[][]): number {
  const k = Rxx.length;
  if (k <= 1) return 1;
  let maxVif = 1;
  for (let j = 0; j < k; j++) {
    const e = Array<number>(k).fill(0);
    e[j] = 1;
    const col = solveLinearSystem(Rxx, e);
    if (!col) return Number.POSITIVE_INFINITY;
    const diag = col[j] ?? 1;
    if (diag > maxVif) maxVif = diag;
  }
  return maxVif;
}

function extractWaveTag(s: string): string | null {
  const m = s.match(/\b([tw]\s*[1-9]|wave\s*[1-9]|time\s*[1-9])\b/i);
  return m?.[1] ? m[1].replace(/\s+/g, "").toLowerCase() : null;
}

export function scanCorrMatrixToPathReplay(text: string, preLines?: string[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = preLines ?? text.split(/\r?\n/);

  let varNames: string[] = [];
  let R: number[][] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const numCols = hdr.filter((h) => /^\d+$/.test(h)).map(Number);
    if (numCols.length < 3 || numCols.length > 10 || numCols[0] !== 1) continue;
    const m = numCols.length;
    const firstColIdx = hdr.findIndex((h) => h === "1");
    if (firstColIdx < 1) continue;

    const ctx = lines.slice(Math.max(0, i - 3), i + 2).join(" ");
    if (/\b(?:below\s+the\s+diagonal|above\s+the\s+diagonal|partial\s+correlat|spearman|within[- ]level|between[- ]level)\b/i.test(ctx)) {
      continue;
    }

    const candNames: string[] = [];
    const candR: number[][] = Array.from({ length: m }, (_, r) =>
      Array.from({ length: m }, (__, c) => (r === c ? 1 : Number.NaN)),
    );
    let ok = true;
    for (let r = 0; r < m; r++) {
      const rLine = lines[i + 1 + r] ?? "";
      if (!rLine.includes("\t")) {
        ok = false;
        break;
      }
      const cells = rLine.split("\t").map((c) => c.trim());
      const rawName = (cells[0] ?? "").replace(/^\d+\.\s*/, "").trim();
      if (!rawName) {
        ok = false;
        break;
      }
      candNames.push(normVarKey(rawName));
      for (let c = 0; c < r; c++) {
        const cell = parseNumInterval(cells[firstColIdx + c] ?? "");
        if (!cell || Math.abs(cell.val) > 1) {
          ok = false;
          break;
        }
        const rowR = candR[r];
        const rowC = candR[c];
        if (rowR) rowR[c] = cell.val;
        if (rowC) rowC[r] = cell.val;
      }
      if (!ok) break;
    }
    if (ok && isMatrixPsd(candR)) {
      varNames = candNames;
      R = candR;
      break;
    }
  }

  if (varNames.length < 3) return findings;

  const matchVarIdx = (label: string): number => {
    const k = normVarKey(label);
    const qWave = extractWaveTag(k);
    const exact = varNames.findIndex((v) => v === k);
    if (exact >= 0) return exact;
    const tokens = k.split(" ").filter((w) => w.length > 2);
    if (tokens.length === 0) return -1;
    let best = -1;
    let bestScore = 0;
    for (let idx = 0; idx < varNames.length; idx++) {
      const vName = varNames[idx] ?? "";
      const vWave = extractWaveTag(vName);
      if (qWave && vWave && qWave !== vWave) continue;
      const vt = vName.split(" ").filter((w) => w.length > 2);
      const hits = vt.filter((w) => tokens.includes(w)).length;
      const score = vt.length > 0 ? hits / Math.min(vt.length, tokens.length) : 0;
      if (score >= 0.65 && score > bestScore) {
        bestScore = score;
        best = idx;
      }
    }
    return best;
  };

  const byOutcome = new Map<
    number,
    Array<{ predIdx: number; beta: NumCell; line: string }>
  >();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const estCol = hdr.findIndex((h) =>
      /^(?:path\s+coeff(?:icient)?|est(?:imate)?|β|beta|std\.?\s*est(?:imate)?|original\s+sample(?:\s*\(o\))?)$/i.test(
        h,
      ),
    );
    if (estCol === -1) continue;
    for (let r = i + 1; r < Math.min(lines.length, i + 30); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      const arrow = parseArrowPath(cells[0] ?? "");
      const est = parseNumInterval(cells[estCol] ?? "");
      if (!arrow || !est || Math.abs(est.val) > 1.2) continue;
      if (/[×∗*]|\binteraction\b/i.test(cells[0] ?? "")) continue;
      const pIdx = matchVarIdx(arrow.src);
      const yIdx = matchVarIdx(arrow.dst);
      if (pIdx === -1 || yIdx === -1 || pIdx === yIdx) continue;
      const list = byOutcome.get(yIdx) ?? [];
      if (!list.some((x) => x.predIdx === pIdx)) {
        list.push({ predIdx: pIdx, beta: est, line: rowLine });
      }
      byOutcome.set(yIdx, list);
    }
  }

  const relGrid = [0.65, 0.75, 0.85, 0.92, 1.0];
  for (const [yIdx, preds] of byOutcome.entries()) {
    if (preds.length < 2 || preds.length > 6) continue;
    const pIdxs = preds.map((p) => p.predIdx);
    const Rxx = pIdxs.map((r) => pIdxs.map((c) => R[r]?.[c] ?? 0));
    const rxy = pIdxs.map((r) => R[r]?.[yIdx] ?? 0);
    if (!isMatrixPsd(Rxx) || maxVifOf(Rxx) > 10) continue;

    const exactBeta = solveLinearSystem(Rxx, rxy);
    if (!exactBeta) continue;

    const envMin = exactBeta.map((v) => v);
    const envMax = exactBeta.map((v) => v);
    for (const rho of relGrid) {
      const RxxDis = Rxx.map((row, a) =>
        row.map((v, b) => (a === b ? 1 : v / rho)),
      );
      const rxyDis = rxy.map((v) => v / rho);
      if (!isMatrixPsd(RxxDis) || maxVifOf(RxxDis) > 12) continue;
      const bDis = solveLinearSystem(RxxDis, rxyDis);
      if (!bDis) continue;
      for (let j = 0; j < bDis.length; j++) {
        const val = bDis[j] ?? 0;
        if (val < (envMin[j] ?? val)) envMin[j] = val;
        if (val > (envMax[j] ?? val)) envMax[j] = val;
      }
    }

    for (let j = 0; j < preds.length; j++) {
      const pr = preds[j];
      if (!pr) continue;
      const bExact = exactBeta[j] ?? 0;
      const lo = envMin[j] ?? bExact;
      const hi = envMax[j] ?? bExact;

      const oppositeSignClear =
        Math.abs(pr.beta.val) >= 0.15 &&
        ((pr.beta.val > 0 && hi < -0.005) || (pr.beta.val < 0 && lo > 0.005));
      const farOutside =
        pr.beta.val > hi + 0.18 || pr.beta.val < lo - 0.18;

      if (oppositeSignClear || farOutside) {
        const key = `mat-path:${varNames[pr.predIdx]}:${varNames[yIdx]}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-mat-path-${findings.length + 1}`,
            detector: "sem_matrix_path_replay",
            label: `Reported SEM path (${varNames[pr.predIdx]} → ${varNames[yIdx]}) contradicts published correlation matrix`,
            severity: oppositeSignClear ? "CRITICAL" : "HIGH",
            excerpt: pr.line.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `β = ${pr.beta.raw}`,
            computed: `Replayed β = ${bExact.toFixed(3)} (disattenuation envelope [${lo.toFixed(3)}, ${hi.toFixed(3)}])`,
            explanation: `Solving β = Rxx⁻¹·rxy from the paper's own correlation matrix yields standardized β = ${bExact.toFixed(3)} (disattenuation envelope [${lo.toFixed(3)}, ${hi.toFixed(3)}] across reliabilities 0.65–1.00), which ${oppositeSignClear ? "has the opposite sign from" : "sharply contradicts"} reported β = ${pr.beta.raw}.`,
            assumption:
              "Assumes all direct predictors of the outcome are listed in the correlation table without omitted covariates or latent interactions.",
          });
        }
      }
    }
  }

  return findings;
}

export function scanCrossTablePartitionMoments(text: string, preLines?: string[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = preLines ?? text.split(/\r?\n/);

  if (/\bestimated\s+marginal\s+means?\b|\bsurvey[- ]weight/i.test(text)) {
    return findings;
  }

  interface TotalRow {
    varKey: string;
    label: string;
    mean: NumCell;
    sd: NumCell;
    n: number | null;
    tableLine: number;
  }
  const totals: TotalRow[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    if (hdr.some((h) => /^(?:gender|sex|group|arm|n)$/i.test(h))) continue;

    const mCol = hdr.findIndex((h) => /^(?:mean|m)$/i.test(h));
    const sdCol = hdr.findIndex((h) => /^(?:sd|s\.?d\.?|std\.?\s*dev(?:iation)?)$/i.test(h));
    const nameCol = hdr.findIndex((h) => /^(?:factors?|variables?|constructs?|scales?|dimensions?)$/i.test(h));
    const mPmSdCol = hdr.findIndex((h) => /^(?:m|mean)\s*±\s*(?:sd|s\.?d\.?)$/i.test(h));

    const capCtx = lines.slice(Math.max(0, i - 3), i + 1).join(" ");
    const capNMatch = capCtx.match(/\b[Nn]\s*=\s*(\d{2,6})\b/);
    const capN = capNMatch?.[1] ? Number(capNMatch[1]) : null;

    if (mCol >= 0 && sdCol >= 0 && nameCol >= 0) {
      for (let r = i + 1; r < Math.min(lines.length, i + 30); r++) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.includes("\t")) break;
        const cells = rowLine.split("\t").map((c) => c.trim());
        const mean = parseNumInterval(cells[mCol] ?? "");
        const sd = parseNumInterval(cells[sdCol] ?? "");
        const label = (cells[nameCol] ?? "").trim();
        if (mean && sd && sd.val > 0 && label.length >= 3) {
          totals.push({
            varKey: normVarKey(label),
            label,
            mean,
            sd,
            n: capN,
            tableLine: i,
          });
        }
      }
    } else if (mPmSdCol >= 0) {
      for (let r = i + 1; r < Math.min(lines.length, i + 35); r++) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.trim()) break;
        const pmRe = /^(-?\d*(?:\.\d+)?)\s*±\s*(\d*(?:[.,]\d+)+)$/;
        const cells = rowLine.includes("\t") ? rowLine.split("\t").map((c) => c.trim()) : [rowLine.trim()];
        if (cells.length >= 2 && pmRe.test(cells[mPmSdCol] ?? "")) {
          const pm = (cells[mPmSdCol] ?? "").match(pmRe);
          const mean = parseNumInterval(pm?.[1] ?? "");
          const sd = parseNumInterval((pm?.[2] ?? "").replace(/,(?=\d{3}$)/, ""));
          const label =
            mPmSdCol === 0 ? (lines[r - 1] ?? "").trim() : (cells[0] ?? "").trim();
          if (mean && sd && sd.val > 0 && label.length >= 3 && !label.includes("\t") && !/±/.test(label)) {
            totals.push({
              varKey: normVarKey(label),
              label,
              mean,
              sd,
              n: capN,
              tableLine: i,
            });
          }
        }
      }
    }
  }

  if (totals.length === 0) return findings;

  const findTotalMatch = (subLabel: string, splitTableLine: number): TotalRow | null => {
    const sk = normVarKey(subLabel);
    const sTokens = sk.split(" ").filter((w) => w.length > 2);
    if (sTokens.length === 0) return null;
    let best: TotalRow | null = null;
    let bestScore = 0;
    for (const t of totals) {
      if (Math.abs(t.tableLine - splitTableLine) < 3) continue;
      if (t.varKey === sk) return t;
      const tTokens = t.varKey.split(" ").filter((w) => w.length > 2);
      const hits = sTokens.filter((w) => tTokens.includes(w)).length;
      const score = hits / Math.min(sTokens.length, Math.max(1, tTokens.length));
      if (score >= 0.5 && hits >= 1 && score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const grpCol = hdr.findIndex((h) => /^(?:gender|sex|group)$/i.test(h));
    const nCol = hdr.findIndex((h) => /^n$/i.test(h));
    const mCol = hdr.findIndex((h) => /^(?:mean|m)$/i.test(h));
    const sdCol = hdr.findIndex((h) => /^(?:sd|s\.?d\.?|std\.?\s*dev(?:iation)?)$/i.test(h));
    if (grpCol === -1 || nCol === -1 || mCol === -1 || sdCol === -1) continue;

    for (let r = i + 1; r < Math.min(lines.length - 1, i + 40); r++) {
      const r1 = lines[r] ?? "";
      const r2 = lines[r + 1] ?? "";
      if (!r1.includes("\t") || !r2.includes("\t")) continue;
      const c1 = r1.split("\t").map((c) => c.trim());
      const c2 = r2.split("\t").map((c) => c.trim());

      const label = (c1[0] ?? "").trim();
      if (!label || /^(?:male|female|men|women|total)$/i.test(label)) continue;
      const g1 = (c1[grpCol] ?? "").trim();
      const n1 = parseNumInterval(c1[nCol] ?? "");
      const m1 = parseNumInterval(c1[mCol] ?? "");
      const s1 = parseNumInterval(c1[sdCol] ?? "");

      const shift = c2.length < c1.length && /^(?:male|female|men|women)/i.test(c2[0] ?? "") ? -1 : 0;
      const g2 = (c2[grpCol + shift] ?? "").trim();
      const n2 = parseNumInterval(c2[nCol + shift] ?? "");
      const m2 = parseNumInterval(c2[mCol + shift] ?? "");
      const s2 = parseNumInterval(c2[sdCol + shift] ?? "");

      if (!n1 || !m1 || !s1 || !n2 || !m2 || !s2) continue;
      if (n1.val < 5 || n2.val < 5 || s1.val <= 0 || s2.val <= 0) continue;
      if (!/^(?:male|female|men|women)$/i.test(g1) || !/^(?:male|female|men|women)$/i.test(g2) || g1.toLowerCase() === g2.toLowerCase()) {
        continue;
      }

      const tot = findTotalMatch(label, i);
      if (!tot) continue;

      const N = n1.val + n2.val;
      if (tot.n !== null && Math.abs(N - tot.n) > 0) continue;

      const pooledMean = (n1.val * m1.val + n2.val * m2.val) / N;
      const meanTol = 0.02 + (tot.mean.hi - tot.mean.lo);
      if (Math.abs(pooledMean - tot.mean.val) > meanTol) continue;

      const ssWithin = (n1.val - 1) * s1.val * s1.val + (n2.val - 1) * s2.val * s2.val;
      const ssBetween =
        n1.val * (m1.val - pooledMean) ** 2 + n2.val * (m2.val - pooledMean) ** 2;
      const pooledSd = Math.sqrt((ssWithin + ssBetween) / (N - 1));

      if (
        Math.abs(tot.sd.val - pooledSd) > 0.05 &&
        Math.abs(tot.sd.val - pooledSd) / pooledSd > 0.12
      ) {
        const key = `pooled-sd:${tot.varKey}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-pooled-sd-${findings.length + 1}`,
            detector: "sem_partition_moments",
            label: `Cross-table pooled SD impossibility (${label})`,
            severity: "CRITICAL",
            excerpt: `Total (N=${N}): M=${tot.mean.raw}, SD=${tot.sd.raw} vs ${g1} (n=${n1.raw}, ${m1.raw}±${s1.raw}) & ${g2} (n=${n2.raw}, ${m2.raw}±${s2.raw})`,
            reported: `Total SD = ${tot.sd.raw}`,
            computed: `Exact pooled SD = ${pooledSd.toFixed(3)} (pooled M = ${pooledMean.toFixed(3)} matches ${tot.mean.raw})`,
            explanation: `The two subgroups (${n1.raw} + ${n2.raw} = ${N}) form a complete partition whose weighted mean (${pooledMean.toFixed(3)}) matches the reported total mean (${tot.mean.raw}), so the pooled SD is mathematically fixed at ${pooledSd.toFixed(3)} — contradicting reported SD = ${tot.sd.raw}.`,
            assumption:
              "Applies when both tables report raw sample SDs on the exact same variable and complete N partition.",
          });
        }
      }
      r++;
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const maleIdx = hdr.findIndex((h) => /^(?:male|men|boys)\s*\(\s*[Nn]\s*=\s*(\d+)\s*\)$/i.test(h));
    const femIdx = hdr.findIndex((h) => /^(?:female|women|girls)\s*\(\s*[Nn]\s*=\s*(\d+)\s*\)$/i.test(h));
    if (maleIdx === -1 || femIdx === -1) continue;
    const n1m = (hdr[maleIdx] ?? "").match(/[Nn]\s*=\s*(\d+)/);
    const n2m = (hdr[femIdx] ?? "").match(/[Nn]\s*=\s*(\d+)/);
    const n1 = n1m?.[1] ? Number(n1m[1]) : 0;
    const n2 = n2m?.[1] ? Number(n2m[1]) : 0;
    if (n1 < 10 || n2 < 10) continue;

    const colOff = maleIdx === 0 || femIdx === 0 ? 1 : 0;
    const mSdParenRe = /^(-?\d*(?:\.\d+)?)\s*\(\s*(\d*(?:\.\d+)?)\s*\)$/;

    for (let r = i + 1; r < Math.min(lines.length, i + 25); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = rl.split("\t").map((c) => c.trim());
      const label = (cells[0] ?? "").trim();
      if (!label) continue;
      const p1 = (cells[maleIdx + colOff] ?? "").match(mSdParenRe);
      const p2 = (cells[femIdx + colOff] ?? "").match(mSdParenRe);
      const m1 = parseNumInterval(p1?.[1] ?? "");
      const m2 = parseNumInterval(p2?.[1] ?? "");
      if (!m1 || !m2) continue;

      const tot = findTotalMatch(label, i);
      if (!tot) continue;
      if (tot.n !== null && Math.abs(n1 + n2 - tot.n) > 0) continue;

      const loM = Math.min(m1.lo, m2.lo);
      const hiM = Math.max(m1.hi, m2.hi);
      if (tot.mean.hi < loM - 0.015 || tot.mean.lo > hiM + 0.015) {
        const pooledMean = (n1 * m1.val + n2 * m2.val) / (n1 + n2);
        const key = `part-mean-oob:${tot.varKey}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-part-mean-${findings.length + 1}`,
            detector: "sem_partition_moments",
            label: `Total mean sits strictly outside complete subgroup mean range (${label})`,
            severity: "CRITICAL",
            excerpt: `Total M=${tot.mean.raw} vs Male (n=${n1}) M=${m1.raw}, Female (n=${n2}) M=${m2.raw}`,
            reported: `Total M = ${tot.mean.raw}; Male = ${m1.raw}, Female = ${m2.raw}`,
            computed: `Pooled M = ${pooledMean.toFixed(4)} (must lie in [${Math.min(m1.val, m2.val).toFixed(4)}, ${Math.max(m1.val, m2.val).toFixed(4)}])`,
            explanation: `For a complete Male (n=${n1}) + Female (n=${n2}) partition, the overall mean must lie between the two subgroup means [${Math.min(m1.val, m2.val).toFixed(4)}, ${Math.max(m1.val, m2.val).toFixed(4)}] (exact weighted mean ${pooledMean.toFixed(4)}). Reported overall mean ${tot.mean.raw} is strictly outside both subgroup means.`,
            assumption: "Applies when the two gender subgroups form a complete partition of the sample summarized in the total table.",
          });
        }
      }
    }
  }

  return findings;
}

const SURVEY_WEIGHT_CUE =
  /\b(?:survey[- ]?weight|weighted|rao[- ]?scott|complex\s+sample|mcnemar|mantel[- ]?haenszel|cochran[- ]?armitage|multiple[- ]?response|check\s+all\s+that\s+apply)\b/i;

function computeContingencyStats(grid: number[][]): {
  pearson: number;
  yates: number | null;
  g2: number;
  df: number;
  N: number;
} {
  const r = grid.length;
  const c = grid[0]?.length ?? 0;
  const rowSums = grid.map((row) => row.reduce((a, b) => a + b, 0));
  const colSums = Array<number>(c).fill(0);
  for (const row of grid) {
    for (let j = 0; j < c; j++) {
      colSums[j] = (colSums[j] ?? 0) + (row[j] ?? 0);
    }
  }
  const N = rowSums.reduce((a, b) => a + b, 0);
  let pearson = 0;
  let g2 = 0;
  for (let i = 0; i < r; i++) {
    for (let j = 0; j < c; j++) {
      const o = grid[i]?.[j] ?? 0;
      const e = ((rowSums[i] ?? 0) * (colSums[j] ?? 0)) / Math.max(1, N);
      if (e > 0) {
        pearson += ((o - e) * (o - e)) / e;
        if (o > 0) g2 += 2 * o * Math.log(o / e);
      }
    }
  }
  let yates: number | null = null;
  if (r === 2 && c === 2 && N > 0) {
    const a = grid[0]?.[0] ?? 0;
    const b = grid[0]?.[1] ?? 0;
    const cc = grid[1]?.[0] ?? 0;
    const d = grid[1]?.[1] ?? 0;
    const denom = (a + b) * (cc + d) * (a + cc) * (b + d);
    if (denom > 0) {
      const num = Math.max(0, Math.abs(a * d - b * cc) - N / 2);
      yates = (N * num * num) / denom;
    }
  }
  return { pearson, yates, g2, df: (r - 1) * (c - 1), N };
}

export function scanContingencySubBlockChi2(text: string, preLines?: string[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  if (SURVEY_WEIGHT_CUE.test(text)) return findings;
  const seen = new Set<string>();
  const lines = preLines ?? text.split(/\r?\n/);

  const countPctRe = /^(\d{1,6})\s*\(\s*\d+(?:\.\d+)?\s*%?\s*\)$/;
  const chiDfRe = /^(\d+(?:\.\d+)?)\s*\(\s*(\d+)\s*\)$/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdrCells = line.split("\t").map((c) => c.trim());
    const chi2Col = hdrCells.findIndex((h) =>
      /(?:X2|χ2|χ²|chi-?square)\s*\(\s*df\s*\)/i.test(h),
    );
    if (chi2Col < 2) continue;

    let r = i + 1;
    while (r < Math.min(lines.length, i + 40)) {
      const blockRows: number[][] = [];
      let repChi2: number | null = null;
      let repDf: number | null = null;
      let blockLabel = "";
      let firstRowText = "";

      if (lines[r] && !lines[r]?.includes("\t") && (lines[r]?.trim().length ?? 0) > 0 && (lines[r]?.trim().length ?? 0) < 50) {
        blockLabel = lines[r]?.trim() ?? "";
        r++;
      }

      while (r < Math.min(lines.length, i + 40)) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = rl.split("\t").map((c) => c.trim());
        const counts: number[] = [];
        for (let col = 1; col < Math.min(cells.length, chi2Col); col++) {
          const cm = (cells[col] ?? "").match(countPctRe);
          if (cm?.[1]) counts.push(Number(cm[1]));
        }
        if (repChi2 === null && chi2Col < cells.length) {
          const xm = (cells[chi2Col] ?? "").match(chiDfRe);
          if (xm?.[1] && xm[2]) {
            repChi2 = Number(xm[1]);
            repDf = Number(xm[2]);
          }
        }
        if (counts.length >= 2) {
          if (!firstRowText) firstRowText = rl;
          blockRows.push(counts);
          r++;
        } else {
          break;
        }
      }

      if (blockRows.length >= 2 && repChi2 !== null && repDf !== null) {
        const reportedChi2 = repChi2;
        const colCount = blockRows[0]?.length ?? 0;
        if (colCount >= 2 && blockRows.every((row) => row.length === colCount)) {
          const st = computeContingencyStats(blockRows);
          const candidates = [st.pearson, st.g2, ...(st.yates !== null ? [st.yates] : [])];
          const minAbsDiff = Math.min(...candidates.map((c) => Math.abs(reportedChi2 - c)));
          const minRelDiff = Math.min(
            ...candidates.map((c) => Math.abs(reportedChi2 - c) / Math.max(1, c)),
          );
          const maxChi2Bound = st.N * Math.min(blockRows.length - 1, colCount - 1);

          if (repChi2 > maxChi2Bound + 0.5) {
            const key = `ctg-bound:${blockLabel}:${repChi2}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-ctg-bound-${findings.length + 1}`,
                detector: "sem_contingency_replay",
                label: "Reported contingency χ² exceeds mathematical upper bound N·min(r−1, c−1)",
                severity: "CRITICAL",
                excerpt: `${blockLabel}: ${firstRowText}`.slice(0, 180),
                reported: `χ²(${repDf}) = ${repChi2}`,
                computed: `Max possible χ² = ${maxChi2Bound} (N = ${st.N})`,
                explanation: `For an ${blockRows.length}×${colCount} table with N = ${st.N}, χ² cannot exceed N·min(r−1, c−1) = ${maxChi2Bound}.`,
                assumption: "Applies to unweighted contingency counts.",
              });
            }
          } else if (minAbsDiff > 1.0 && minRelDiff > 0.15) {
            const pCalc = pFromChi2(st.pearson, st.df);
            const pRep = pFromChi2(repChi2, repDf);
            const sigFlip = (pCalc >= 0.05 && pRep < 0.05) || (pCalc < 0.05 && pRep >= 0.05);
            const dfMismatch = repDf !== st.df && repDf !== 1;
            if (dfMismatch || sigFlip) {
              const key = `ctg-chi2:${blockLabel}:${repChi2}:${repDf}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `sem-ctg-chi2-${findings.length + 1}`,
                  detector: "sem_contingency_replay",
                  label: `Contingency sub-block χ²(${repDf}) contradicts printed counts (${blockLabel || "Table"})`,
                  severity: sigFlip ? "CRITICAL" : "HIGH",
                  excerpt: `${blockLabel}: ${firstRowText}`.slice(0, 180),
                  reported: `χ²(${repDf}) = ${repChi2} (${blockRows.length}×${colCount} block, N = ${st.N})`,
                  computed: `Pearson χ²(${st.df}) = ${st.pearson.toFixed(2)} (p = ${pCalc.toFixed(3)}), G² = ${st.g2.toFixed(2)}${st.yates !== null ? `, Yates = ${st.yates.toFixed(2)}` : ""}`,
                  explanation: `Recomputing χ² from the printed ${blockRows.length}×${colCount} counts (N = ${st.N}) gives df = ${st.df} and Pearson χ² = ${st.pearson.toFixed(2)} (p = ${pCalc.toFixed(3)}), contradicting reported χ²(${repDf}) = ${repChi2} across Pearson, Yates, and likelihood-ratio G² tests.`,
                  assumption:
                    "Applies when all categories of the contingency block are displayed and unweighted.",
                });
              }
            }
          }
        }
      } else {
        r++;
      }
    }
  }

  const proseGenderRe =
    /\b(?:among|of)\s+(?:the\s+)?(\d{2,6})\s+(?:respondents|participants|students|patients|subjects|employees|individuals|people)[^.]{0,60}?(\d{1,6})\s*\(\s*(\d{1,3}(?:\.\d+)?)\s*%\s*\)[^.]{0,50}?\b(?:male|men|female|women)\b[^.]{0,50}?(\d{1,6})\s*\(\s*(\d{1,3}(?:\.\d+)?)\s*%\s*\)[^.]{0,40}?\b(?:male|men|female|women)\b/gi;
  for (const m of text.matchAll(proseGenderRe)) {
    const N = Number(m[1]);
    const n1 = Number(m[2]);
    const p1 = Number(m[3]);
    const n2 = Number(m[4]);
    const p2 = Number(m[5]);
    if (!Number.isFinite(N) || N < 20 || n1 + n2 !== N) continue;
    const exp1 = (100 * n1) / N;
    const exp2 = (100 * n2) / N;
    const sumPct = p1 + p2;
    if (Math.abs(exp1 - p1) > 3.0 || Math.abs(exp2 - p2) > 3.0 || sumPct > 103) {
      const key = `prose-gender:${N}:${n1}:${p1}:${n2}:${p2}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `sem-ctg-pct-${findings.length + 1}`,
          detector: "sem_contingency_replay",
          label: "Complete binary demographic counts contradict printed percentages",
          severity: "CRITICAL",
          excerpt: (m[0] ?? "").replace(/\s+/g, " ").trim().slice(0, 180),
          reported: `${n1}/${N} = ${p1}%, ${n2}/${N} = ${p2}% (sum = ${sumPct.toFixed(1)}%)`,
          computed: `${n1}/${N} = ${exp1.toFixed(1)}%, ${n2}/${N} = ${exp2.toFixed(1)}% (sum = 100.0%)`,
          explanation: `The two counts (${n1} + ${n2} = ${N}) form an exact 100% partition, requiring ${exp1.toFixed(1)}% and ${exp2.toFixed(1)}%, contradicting reported ${p1}% and ${p2}% (sum ${sumPct.toFixed(1)}%).`,
          assumption: "Applies to exact two-category demographic counts summing to N.",
        });
      }
    }
  }

  return findings;
}

function extractCandidateSampleSizes(text: string): number[] {
  const ns = new Set<number>();
  for (const m of text.matchAll(/\b[Nn]\s*=\s*(\d{1,3}(?:,\d{3})+|\d{2,6})\b/g)) {
    const v = Number((m[1] ?? "").replace(/,/g, ""));
    if (Number.isFinite(v) && v >= 20 && v <= 500_000) ns.add(v);
  }
  for (const m of text.matchAll(
    /\b(\d{1,3}(?:,\d{3})+|\d{2,6})\s+(?:participants|patients|students|adults|respondents|individuals|adolescents|children|employees|nurses|teachers|workers|subjects|cases|observations|older\s+adults)\b/gi,
  )) {
    const v = Number((m[1] ?? "").replace(/,/g, ""));
    if (Number.isFinite(v) && v >= 20 && v <= 500_000) ns.add(v);
  }
  return [...ns];
}

function solveNFromAicBicSabic(aic: number, bic: number, sabic: number): number | null {
  const dAB = bic - aic;
  const dBS = bic - sabic;
  if (dAB <= 5 || dBS <= 5) return null;
  let n = 500;
  for (let iter = 0; iter < 8; iter++) {
    const q = dBS / Math.log((24 * n) / (n + 2));
    if (!Number.isFinite(q) || q < 1) return null;
    const nextN = Math.exp(2 + dAB / q);
    if (!Number.isFinite(nextN) || nextN < 15 || nextN > 1_000_000) return null;
    n = nextN;
  }
  return Math.round(n);
}

function parseClassIndex(label: string): number | null {
  const s = label.trim();
  const m =
    s.match(/^(\d{1,2})\s*[- ]?(?:class(?:es)?|profile(?:s)?|group(?:s)?|latent\s+(?:class|profile))?\b/i) ??
    s.match(/^(?:class|profile|k|c)\s*[-:=]?\s*(\d{1,2})\b/i);
  if (!m?.[1]) return null;
  const k = Number(m[1]);
  return Number.isInteger(k) && k >= 1 && k <= 15 ? k : null;
}

export function scanMixtureEnumerationTables(text: string, preLines?: string[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = preLines ?? text.split(/\r?\n/);
  const candNs = extractCandidateSampleSizes(text);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const aicCol = hdr.findIndex((h) => /^aic$/i.test(h));
    const bicCol = hdr.findIndex((h) => /^bic$/i.test(h));
    const sabicCol = hdr.findIndex((h) => /^(?:sa[- ]?bic|a[- ]?bic|ssa?[- ]?bic)$/i.test(h));
    const llCol = hdr.findIndex((h) =>
      /^(?:ll|log[- ]?l(?:ik(?:elihood)?)?|lnl|log\s*lik)$/i.test(h),
    );
    const entCol = hdr.findIndex((h) => /^entropy$/i.test(h));
    const vlmrCol = hdr.findIndex((h) =>
      /^(?:vlmr(?:[- ]?lrt)?|b[- ]?lrt(?:\s+stat(?:istic)?)?)$/i.test(h) && !/\bp\b|p[- ]?val/i.test(h),
    );
    const lmrAdjCol = hdr.findIndex((h) =>
      /^(?:a[- ]?lmr(?:t)?|lmr[- ]?a(?:lrt)?|a[- ]?lrt|lmr(?:t)?(?:\s+stat(?:istic)?)?)$/i.test(h) &&
      !/\bp\b|p[- ]?val/i.test(h),
    );
    if (aicCol === -1 && bicCol === -1 && entCol === -1) continue;

    const ctx = lines.slice(Math.max(0, i - 6), i + 2).join(" ");
    const thermoEntropyGuard =
      /\b(?:enthalpy|exergy|kj\s*\/\s*kg|j\s*\/\s*(?:mol|kg|g)|btu|kpa|mpa|bar\b|psi\b|kelvin|temperature|pressure|steam|turbine|compressor|condenser|evaporator|boiler|rankine|brayton|heat\s+exchanger|state\s+point|mass\s+flow|kg\s*\/\s*s|mw\b|kw\b|thermodynamic|specific\s+entropy|shannon\s+entropy|bits?\b|nats?\b)\b/i;
    if (thermoEntropyGuard.test(`${ctx} ${hdr.join(" ")}`)) continue;

    const hasModelFitPartner =
      aicCol >= 0 || bicCol >= 0 || sabicCol >= 0 || llCol >= 0 || vlmrCol >= 0 || lmrAdjCol >= 0;
    const hasExplicitMixtureCtx =
      /\b(?:latent\s+(?:class|profile)|lpa|lca|mixture|growth\s+mixture|gmm|vlmr|blrt|lmr|mplus|tidylpa|class\s+enumeration|classification\s+entropy|relative\s+entropy)\b/i.test(
        ctx,
      ) || hdr.some((h) => /^(?:k|class(?:es)?|profile(?:s)?|n\s*class)$/i.test(h));
    const isMixtureCtx = hasExplicitMixtureCtx || (entCol >= 0 && hasModelFitPartner);
    if (!isMixtureCtx) continue;

    const firstIsMetric = aicCol === 0 || bicCol === 0 || llCol === 0 || entCol === 0;
    const secondIsLabel = /^(?:solution|model|profile|class|k|step)/i.test(hdr[1] ?? "");

    const rows: Array<{
      k: number | null;
      label: string;
      aic: NumCell | null;
      bic: NumCell | null;
      sabic: NumCell | null;
      ll: NumCell | null;
      ent: NumCell | null;
      vlmr: NumCell | null;
      lmrAdj: NumCell | null;
      solvedN: number | null;
      rawLine: string;
    }> = [];
    const tableNs = new Set<number>(candNs);

    for (let r = i + 1; r < Math.min(lines.length, i + 25); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      const off = resolveRowOffset(hdr, cells, firstIsMetric, secondIsLabel);
      if (off === null) continue;
      const lbl = cells[0] ?? "";
      const aic = aicCol >= 0 ? parseNumInterval(cells[aicCol + off] ?? "") : null;
      const bic = bicCol >= 0 ? parseNumInterval(cells[bicCol + off] ?? "") : null;
      const sabic = sabicCol >= 0 ? parseNumInterval(cells[sabicCol + off] ?? "") : null;
      const ll = llCol >= 0 ? parseNumInterval(cells[llCol + off] ?? "") : null;
      const ent = entCol >= 0 ? parseNumInterval(cells[entCol + off] ?? "") : null;
      const vlmr = vlmrCol >= 0 ? parseNumInterval(cells[vlmrCol + off] ?? "") : null;
      const lmrAdj = lmrAdjCol >= 0 ? parseNumInterval(cells[lmrAdjCol + off] ?? "") : null;
      if (!aic && !bic && !ll && !ent) continue;

      for (const cell of cells) {
        if (/^\d{2,5}(?:\/\d{1,5})+$/.test(cell)) {
          const sum = cell.split("/").reduce((acc, s) => acc + Number(s), 0);
          if (sum >= 20 && sum <= 500_000) tableNs.add(sum);
        }
        const totOneClassM = cell.match(/^(\d{1,3}(?:,\d{3})+|\d{2,6})\s*\(\s*100(?:\.0+)?\s*%\s*\)$/);
        if (totOneClassM?.[1]) {
          const v = Number(totOneClassM[1].replace(/,/g, ""));
          if (v >= 20 && v <= 500_000) tableNs.add(v);
        }
      }
      if (parseClassIndex(lbl) === 1) {
        for (const cell of cells) {
          if (/^\d{1,3}(?:,\d{3})+$/.test(cell)) {
            const v = Number(cell.replace(/,/g, ""));
            if (v >= 20 && v <= 500_000) tableNs.add(v);
          }
        }
      }
      const solvedN =
        aic && bic && sabic ? solveNFromAicBicSabic(aic.val, bic.val, sabic.val) : null;
      rows.push({
        k: parseClassIndex(lbl),
        label: lbl,
        aic,
        bic,
        sabic,
        ll,
        ent,
        vlmr,
        lmrAdj,
        solvedN,
        rawLine: rowLine,
      });
    }
    if (rows.length < 2) continue;

    const solvedNs = rows.map((r) => r.solvedN).filter((n): n is number => n !== null);
    for (const na of solvedNs) {
      let agreeCount = 0;
      for (const nb of solvedNs) {
        if (Math.abs(na - nb) <= Math.max(5, 0.03 * Math.max(na, nb))) agreeCount++;
      }
      if (agreeCount >= 2) tableNs.add(na);
    }

    const hasParamVariants = rows.some((r) => /\b(?:EEE|EEI|EII|VEE|VEI|VVI|VVV|covariate)\b/i.test(r.label));
    const hasSubsampleSplit = rows.some((r) => /\b(?:t\d|time\s*\d|wave\s*\d|men|women|male|female|sample\s*\d|cohort|group\s*\d)\b/i.test(r.label));

    for (const row of rows) {
      if (row.bic && row.sabic && row.bic.val > 0 && row.sabic.val > 0) {
        const tol = (row.bic.hi - row.bic.lo) / 2 + (row.sabic.hi - row.sabic.lo) / 2 + 0.5;
        if (row.sabic.val > row.bic.val + tol) {
          const key = `mix-sabic-gt-bic:${row.bic.raw}:${row.sabic.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-mix-sabic-bic-${findings.length + 1}`,
              detector: "sem_mixture_enumeration",
              label: "Impossible Mplus SABIC exceeding BIC",
              severity: "CRITICAL",
              excerpt: row.rawLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `BIC = ${row.bic.raw}, SABIC = ${row.sabic.raw}`,
              computed: "SABIC = −2·LL + q·ln((N + 2)/24) < BIC = −2·LL + q·ln(N) for all N ≥ 2",
              explanation: `Because (N + 2)/24 < N for every N ≥ 2, Mplus Sample-Size Adjusted BIC (SABIC) is strictly smaller than BIC; reported SABIC (${row.sabic.raw}) > BIC (${row.bic.raw}).`,
              assumption: "Applies to standard Mplus/Sclove SABIC and BIC computed on the same model and sample.",
            });
          }
        }
      }
    }

    if (!hasSubsampleSplit) {
      const ratioRows: Array<{ label: string; lo: number; hi: number; mid: number; rawLine: string }> = [];
      for (const row of rows) {
        if (!row.aic || !row.bic || !row.sabic) continue;
        if (row.aic.decimals < 1 || row.bic.decimals < 1 || row.sabic.decimals < 1) continue;
        if (row.aic.val <= 0 || row.bic.val <= 0 || row.sabic.val <= 0) continue;
        const dAB = row.bic.val - row.aic.val;
        const dBS = row.bic.val - row.sabic.val;
        if (dAB <= 15 || dBS <= 15) continue;
        const epsAB = (row.bic.hi - row.bic.lo) / 2 + (row.aic.hi - row.aic.lo) / 2;
        const epsBS = (row.bic.hi - row.bic.lo) / 2 + (row.sabic.hi - row.sabic.lo) / 2;
        if (dAB - epsAB <= 5) continue;
        const lo = Math.max(0, dBS - epsBS) / (dAB + epsAB);
        const hi = (dBS + epsBS) / (dAB - epsAB);
        ratioRows.push({ label: row.label, lo, hi, mid: dBS / dAB, rawLine: row.rawLine });
      }
      if (ratioRows.length >= 2) {
        let maxLo = ratioRows[0];
        let minHi = ratioRows[0];
        for (const rr of ratioRows) {
          if (maxLo && rr.lo > maxLo.lo) maxLo = rr;
          if (minHi && rr.hi < minHi.hi) minHi = rr;
        }
        if (maxLo && minHi && maxLo.lo > minHi.hi + 0.08) {
          const key = `mix-sabic-ratio:${minHi.label}:${maxLo.label}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-mix-sabic-ratio-${findings.length + 1}`,
              detector: "sem_mixture_enumeration",
              label: "Mixture AIC/BIC/SABIC ratios imply incompatible sample sizes N across rows",
              severity: "HIGH",
              excerpt: `${minHi.label} (ratio=${minHi.mid.toFixed(3)}) vs ${maxLo.label} (ratio=${maxLo.mid.toFixed(3)})`,
              reported: `${minHi.label}: (BIC−SABIC)/(BIC−AIC) ∈ [${minHi.lo.toFixed(3)}, ${minHi.hi.toFixed(3)}] vs ${maxLo.label}: [${maxLo.lo.toFixed(3)}, ${maxLo.hi.toFixed(3)}]`,
              computed: "In Mplus, (BIC − SABIC)/(BIC − AIC) = ln(24N/(N+2))/(ln N − 2) is an exact constant for fixed N",
              explanation: `For models fitted to the same sample size N in Mplus, (BIC − SABIC)/(BIC − AIC) depends solely on N and is identical across all class solutions. Disjoint intervals (${minHi.mid.toFixed(3)} vs ${maxLo.mid.toFixed(3)}) indicate a transcription error in AIC, BIC, or SABIC (or mismatched sample sizes).`,
              assumption: "Applies to Mplus mixture tables fitted to the same sample size N.",
            });
          }
        }
      }

      const uniqueNs = [...tableNs];
      const singleN = uniqueNs.length === 1 ? uniqueNs[0] : undefined;
      if (singleN !== undefined) {
        for (const row of rows) {
          if (!row.aic || !row.sabic || row.aic.val <= 0 || row.sabic.val <= 0) continue;
          const tol = (row.aic.hi - row.aic.lo) / 2 + (row.sabic.hi - row.sabic.lo) / 2 + 1.0;
          if (singleN >= 210 && row.sabic.val < row.aic.val - tol) {
            const key = `mix-sabic-lt-aic:${row.aic.raw}:${row.sabic.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-mix-sabic-sign-${findings.length + 1}`,
                detector: "sem_mixture_enumeration",
                label: `Mplus SABIC < AIC despite N = ${singleN} > 176`,
                severity: "HIGH",
                excerpt: row.rawLine.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `AIC = ${row.aic.raw}, SABIC = ${row.sabic.raw} (N = ${singleN})`,
                computed: "SABIC > AIC whenever N > 24·e² − 2 ≈ 175.34",
                explanation: `Since SABIC − AIC = q·(ln((N + 2)/24) − 2), Mplus SABIC strictly exceeds AIC whenever N ≥ 176. At N = ${singleN}, printed SABIC (${row.sabic.raw}) < AIC (${row.aic.raw}) is impossible.`,
                assumption: "Applies to standard Mplus AIC and SABIC (n* = (N + 2)/24) on sample size N.",
              });
            }
          } else if (singleN <= 150 && row.sabic.val > row.aic.val + tol) {
            const key = `mix-sabic-gt-aic:${row.aic.raw}:${row.sabic.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-mix-sabic-sign-${findings.length + 1}`,
                detector: "sem_mixture_enumeration",
                label: `Mplus SABIC > AIC despite N = ${singleN} < 175`,
                severity: "HIGH",
                excerpt: row.rawLine.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `AIC = ${row.aic.raw}, SABIC = ${row.sabic.raw} (N = ${singleN})`,
                computed: "SABIC < AIC whenever N < 24·e² − 2 ≈ 175.34",
                explanation: `Since SABIC − AIC = q·(ln((N + 2)/24) − 2), Mplus SABIC is strictly smaller than AIC whenever N ≤ 175. At N = ${singleN}, printed SABIC (${row.sabic.raw}) > AIC (${row.aic.raw}) is impossible.`,
                assumption: "Applies to standard Mplus AIC and SABIC (n* = (N + 2)/24) on sample size N.",
              });
            }
          }
        }
      }
    }

    if (!hasParamVariants) {
      const vlmrAllP = rows.every((r) => !r.vlmr || (r.vlmr.val >= 0 && r.vlmr.val <= 1.001));
      const lmrAllP = rows.every((r) => !r.lmrAdj || (r.lmrAdj.val >= 0 && r.lmrAdj.val <= 1.001));
      for (let idx = 1; idx < rows.length; idx++) {
        const prev = rows[idx - 1];
        const cur = rows[idx];
        if (!prev?.ll || !cur?.ll || prev.k === null || cur.k === null) continue;
        if (cur.k !== prev.k + 1 || prev.ll.val >= 0 || cur.ll.val >= 0) continue;
        const twoDll = 2 * (cur.ll.val - prev.ll.val);
        const twoDllEps = (cur.ll.hi - cur.ll.lo) + (prev.ll.hi - prev.ll.lo);
        if (twoDll <= 2) continue;

        if (!vlmrAllP && cur.vlmr && cur.vlmr.val > 1.5) {
          const tol = Math.max(2.0, twoDllEps + 0.05 * twoDll);
          if (cur.vlmr.val > twoDll + tol || cur.vlmr.val < twoDll * 0.75 - tol) {
            const key = `mix-vlmr-stat:${cur.k}:${cur.vlmr.raw}:${twoDll.toFixed(1)}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-mix-lrt-${findings.length + 1}`,
                detector: "sem_mixture_enumeration",
                label: `Mixture VLMR/BLRT statistic contradicts 2·(LL_k − LL_{k−1}) (${cur.label})`,
                severity: "HIGH",
                excerpt: cur.rawLine.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Stat = ${cur.vlmr.raw} (LL_{k−1} = ${prev.ll.raw}, LL_k = ${cur.ll.raw})`,
                computed: `2·(LL_k − LL_{k−1}) = ${twoDll.toFixed(2)}`,
                explanation: `In Mplus TECH11/TECH14, the VLMR and BLRT test statistic equals 2·(LL_k − LL_{k−1}) = ${twoDll.toFixed(2)}, contradicting reported ${cur.vlmr.raw}.`,
                assumption: "Applies when the column reports the unadjusted VLMR or BLRT 2ΔLL test statistic rather than a p-value.",
              });
            }
          }
        }
        if (!lmrAllP && cur.lmrAdj && cur.lmrAdj.val > 1.5) {
          const tol = Math.max(2.0, twoDllEps + 0.05 * twoDll);
          if (cur.lmrAdj.val > twoDll + tol) {
            const key = `mix-lmr-adj:${cur.k}:${cur.lmrAdj.raw}:${twoDll.toFixed(1)}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-mix-lrt-${findings.length + 1}`,
                detector: "sem_mixture_enumeration",
                label: `Adjusted LMR statistic exceeds unadjusted 2·(LL_k − LL_{k−1}) (${cur.label})`,
                severity: "HIGH",
                excerpt: cur.rawLine.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `LMR = ${cur.lmrAdj.raw} (LL_{k−1} = ${prev.ll.raw}, LL_k = ${cur.ll.raw})`,
                computed: `LMR_adj ≤ 2·(LL_k − LL_{k−1}) = ${twoDll.toFixed(2)}`,
                explanation: `In Mplus TECH11, the Lo–Mendell–Rubin adjusted LRT divides 2·(LL_k − LL_{k−1}) by an adjustment factor > 1, so it can never exceed 2·(LL_k − LL_{k−1}) = ${twoDll.toFixed(2)}; reported ${cur.lmrAdj.raw}.`,
                assumption: "Applies when the column reports the Mplus TECH11 LMR adjusted LRT statistic.",
              });
            }
          }
        }
      }
    }

    for (const row of rows) {
      if (row.ent && (row.ent.lo > 1.005 || row.ent.hi < -0.005)) {
        const key = `mix-ent:${row.ent.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-mix-ent-${findings.length + 1}`,
            detector: "sem_mixture_enumeration",
            label: "Impossible mixture classification entropy outside [0, 1]",
            severity: "CRITICAL",
            excerpt: row.rawLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `Entropy = ${row.ent.raw}`,
            computed: "Relative classification entropy must lie in [0, 1]",
            explanation: `Relative entropy in latent class / latent profile models is bounded in [0, 1]; reported ${row.ent.raw}.`,
            assumption: "Applies to normalized relative classification entropy (Mplus/tidyLPA convention).",
          });
        }
      }
    }

    for (const row of rows) {
      if (row.aic && row.ll && row.ll.val < 0 && row.aic.val > 0) {
        const qLo = (row.aic.lo + 2 * row.ll.lo) / 2;
        const qHi = (row.aic.hi + 2 * row.ll.hi) / 2;
        const qMid = (qLo + qHi) / 2;
        if (qHi - qLo < 0.35 && qMid > 0) {
          const nearest = Math.round(qMid);
          const dist = Math.min(
            Math.abs(qLo - nearest),
            Math.abs(qHi - nearest),
            qLo <= nearest && nearest <= qHi ? 0 : Math.abs(qMid - nearest),
          );
          if (dist > 0.15) {
            const key = `mix-aic-ll:${row.aic.raw}:${row.ll.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-mix-aic-ll-${findings.length + 1}`,
                detector: "sem_mixture_enumeration",
                label: "Mixture AIC and log-likelihood imply non-integer parameter count q",
                severity: "HIGH",
                excerpt: row.rawLine.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `LL = ${row.ll.raw}, AIC = ${row.aic.raw}`,
                computed: `q = (AIC + 2·LL)/2 = ${qMid.toFixed(2)} (must be an exact integer)`,
                explanation: `Since AIC = −2·LL + 2·q for any likelihood-based mixture model, (AIC + 2·LL)/2 must be an exact integer; the printed values give ${qMid.toFixed(2)}.`,
                assumption: "Applies to standard likelihood-based AIC = −2·LL + 2q (not AICc or sign-reversed criteria).",
              });
            }
          }
        }
      }
    }

    if (!hasParamVariants) {
      for (let idx = 1; idx < rows.length; idx++) {
        const prev = rows[idx - 1];
        const cur = rows[idx];
        if (!prev?.ll || !cur?.ll || prev.k === null || cur.k === null) continue;
        if (cur.k === prev.k + 1 && prev.ll.val < 0 && cur.ll.val < 0) {
          if (cur.ll.hi < prev.ll.lo - 1.5) {
            const key = `mix-ll-drop:${prev.k}:${cur.k}:${prev.ll.raw}:${cur.ll.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-mix-ll-${findings.length + 1}`,
                detector: "sem_mixture_enumeration",
                label: `Mixture log-likelihood decreased from ${prev.k}-class to ${cur.k}-class model`,
                severity: "HIGH",
                excerpt: `${prev.label}: LL=${prev.ll.raw} -> ${cur.label}: LL=${cur.ll.raw}`.slice(0, 180),
                reported: `k=${prev.k}: LL = ${prev.ll.raw}; k=${cur.k}: LL = ${cur.ll.raw}`,
                computed: `LL(k=${cur.k}) must be ≥ LL(k=${prev.k})`,
                explanation: `Adding a latent class nests the ${prev.k}-class model inside the ${cur.k}-class model, so global maximum log-likelihood cannot decrease (${prev.ll.raw} → ${cur.ll.raw}). This indicates either a reporting error or an unflagged local maximum.`,
                assumption: "Applies to nested class-enumeration ladders sharing the same variance/covariance parameterization.",
              });
            }
          }
        }
      }
    }

    const allNs = [...tableNs];
    const aicIntRounded =
      rows.filter((r) => r.aic && r.aic.raw.endsWith(".00")).length >= 3;
    if (allNs.length > 0 && allNs.length <= 12) {
      for (const row of rows) {
        if (!row.aic || !row.bic) continue;
        if (row.aic.decimals < 1 || row.bic.decimals < 1) continue;
        if (Math.sign(row.aic.val) !== Math.sign(row.bic.val)) continue;
        const diff = Math.abs(row.bic.val - row.aic.val);
        const baseEps = (row.bic.hi - row.bic.lo) / 2 + (row.aic.hi - row.aic.lo) / 2;
        const diffEps = aicIntRounded && row.aic.raw.endsWith(".00") ? Math.max(baseEps, 0.5) : baseEps;
        if (diff < 5) continue;
        const isHalfScaleNeg = row.aic.val < 0 && row.bic.val < 0;
        const scales = isHalfScaleNeg ? [1, 0.5] : [1];
        let anyInteger = false;
        let bestN = allNs[0] ?? 100;
        let bestQ = 0;
        let bestDist = Infinity;
        for (const n of allNs) {
          for (const sc of scales) {
            const denom = sc * (Math.log(n) - 2);
            if (denom <= 0.5) continue;
            const qLo = (diff - diffEps) / denom;
            const qHi = (diff + diffEps) / denom;
            const qMid = diff / denom;
            const nearest = Math.round(qMid);
            const dist = qLo <= nearest && nearest <= qHi ? 0 : Math.min(Math.abs(qLo - nearest), Math.abs(qHi - nearest));
            if (dist < bestDist) {
              bestDist = dist;
              bestN = n;
              bestQ = qMid;
            }
            if (dist <= 0.08 || qHi - qLo >= 0.25) {
              anyInteger = true;
              break;
            }
          }
          if (anyInteger) break;
        }
        if (!anyInteger && bestDist > 0.09 && bestQ >= 2 && bestQ <= 500) {
          const key = `mix-q:${row.aic.raw}:${row.bic.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sem-mix-q-${findings.length + 1}`,
              detector: "sem_mixture_enumeration",
              label: "Mixture BIC − AIC implies non-integer parameter count q for all reported N",
              severity: "HIGH",
              excerpt: row.rawLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `AIC = ${row.aic.raw}, BIC = ${row.bic.raw} (closest N = ${bestN})`,
              computed: `q = |BIC − AIC| / (ln(${bestN}) − 2) = ${bestQ.toFixed(2)} (must be an integer)`,
              explanation: `For standard likelihood criteria, BIC − AIC = q·(ln N − 2) requires q to be an exact integer. Across every N reported in the paper (${allNs.join(", ")}), the implied q fails to hit an integer (closest: ${bestQ.toFixed(2)} at N = ${bestN}).`,
              assumption: "Applies to standard AIC and BIC computed on the same sample N (not AICc).",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanHarmanLowerBound(text: string, preLines?: string[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const harmanRe =
    /harman(?:'s|’s)?\s+(?:single|one)[- ]factor[^.]{0,180}?(\d{1,2}(?:\.\d+)?)\s*%/gi;
  let claimedPct: number | null = null;
  let claimSnippet = "";
  for (const m of text.matchAll(harmanRe)) {
    const full = m[0] ?? "";
    if (/\b(?:rotat(?:ed|ion)|varimax|promax|oblimin|marker\s+variable|common\s+latent)\b/i.test(full)) {
      continue;
    }
    const val = Number(m[1]);
    const beforeNum = full.slice(0, full.lastIndexOf(m[1] ?? ""));
    if (/(?:below|under|less\s+than|threshold|cut-?off|criteria|criterion|exceed|greater\s+than|<|>)\s*$/i.test(beforeNum)) {
      continue;
    }
    if (Number.isFinite(val) && val > 5 && val < 55) {
      claimedPct = val;
      claimSnippet = full.replace(/\s+/g, " ").trim().slice(0, 180);
      break;
    }
  }
  if (claimedPct === null) return findings;

  const lines = preLines ?? text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const alphaCol = hdr.findIndex((h) => /^(?:α|alpha|cronbach(?:'s|’s)?\s*α?)$/i.test(h));
    const itemCol = hdr.findIndex((h) => /^(?:items?|k|no\.?\s*of\s*items?)$/i.test(h));
    if (alphaCol === -1 || itemCol === -1) continue;

    const corrStart = hdr.findIndex((h) => /^1\.?$/.test(h));
    if (corrStart === -1) continue;

    const scales: Array<{ alpha: number; k: number; corrs: number[] }> = [];
    for (let r = i + 1; r < Math.min(lines.length, i + 20); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = rl.split("\t").map((c) => c.trim());
      const aCell = parseNumInterval(cells[alphaCol] ?? "");
      const kCell = parseNumInterval(cells[itemCol] ?? "");
      if (!aCell || !kCell) continue;
      if (aCell.val <= 0.4 || aCell.val >= 0.995 || !Number.isInteger(kCell.val) || kCell.val < 2 || kCell.val > 40) {
        continue;
      }
      const rowCorrs: number[] = [];
      for (let c = corrStart; c < cells.length; c++) {
        const v = parseNumInterval(cells[c] ?? "");
        if (v && Math.abs(v.val) <= 1.001) rowCorrs.push(v.val);
      }
      scales.push({ alpha: aCell.val, k: kCell.val, corrs: rowCorrs });
    }

    if (scales.length < 3 || scales.length > 10) continue;
    const S = scales.length;
    const totalP = scales.reduce((acc, s) => acc + s.k, 0);
    if (totalP < 9) continue;

    const rMat: number[][] = Array.from({ length: S }, () => Array<number>(S).fill(0));
    let offCount = 0;
    for (let s = 0; s < S; s++) {
      const row = rMat[s];
      if (!row) continue;
      row[s] = 1;
      const sc = scales[s];
      if (!sc) continue;
      for (let t = 0; t < s; t++) {
        const val = sc.corrs[t];
        if (val !== undefined && Math.abs(val) < 0.999) {
          row[t] = val;
          const otherRow = rMat[t];
          if (otherRow) otherRow[s] = val;
          offCount++;
        }
      }
    }
    if (offCount < (S * (S - 1)) / 2) continue;

    const rBar = scales.map((s) => s.alpha / (s.k - (s.k - 1) * s.alpha));
    const hMat: number[][] = Array.from({ length: S }, () => Array<number>(S).fill(0));
    for (let s = 0; s < S; s++) {
      for (let t = s + 1; t < S; t++) {
        const ks = scales[s]?.k ?? 1;
        const kt = scales[t]?.k ?? 1;
        const rs = rBar[s] ?? 0;
        const rt = rBar[t] ?? 0;
        const rst = rMat[s]?.[t] ?? 0;
        const val =
          rst * Math.sqrt(((1 + (ks - 1) * rs) * (1 + (kt - 1) * rt)) / (ks * kt));
        const hs = hMat[s];
        const ht = hMat[t];
        if (hs) hs[t] = val;
        if (ht) ht[s] = val;
      }
    }

    let bestLambda1 = 0;
    const withinTerm = scales.reduce(
      (acc, sc, idx) => acc + sc.k * (sc.k - 1) * (rBar[idx] ?? 0),
      0,
    );
    const masks = 1 << (S - 1);
    for (let mask = 0; mask < masks; mask++) {
      let betweenTerm = 0;
      for (let s = 0; s < S; s++) {
        const ds = s === 0 ? 1 : (mask & (1 << (s - 1))) !== 0 ? 1 : -1;
        const ks = scales[s]?.k ?? 0;
        for (let t = s + 1; t < S; t++) {
          const dt = (mask & (1 << (t - 1))) !== 0 ? 1 : -1;
          const kt = scales[t]?.k ?? 0;
          betweenTerm += 2 * ds * dt * ks * kt * (hMat[s]?.[t] ?? 0);
        }
      }
      const lam = 1 + (withinTerm + betweenTerm) / totalP;
      if (lam > bestLambda1) bestLambda1 = lam;
    }

    const pcaFloorPct = (bestLambda1 / totalP) * 100;
    const pafFloorPct = (Math.max(0, bestLambda1 - 1) / totalP) * 100;
    if (claimedPct < pafFloorPct * 0.78 && pafFloorPct - claimedPct >= 6) {
      findings.push({
        id: `sem-harman-${findings.length + 1}`,
        detector: "sem_harman_bound",
        label: "Claimed Harman single-factor variance share lies below mathematical lower bound",
        severity: "HIGH",
        excerpt: claimSnippet,
        reported: `Harman first-factor variance = ${claimedPct.toFixed(1)}% (${S} scales, p = ${totalP} items)`,
        computed: `Lower bound ≥ ${pafFloorPct.toFixed(1)}% (PAF) / ${pcaFloorPct.toFixed(1)}% (PCA)`,
        explanation: `From the published Cronbach's α, item counts (p = ${totalP}), and inter-scale correlations, the unrotated first-factor variance share must be at least ${pafFloorPct.toFixed(1)}% under principal axis factoring (${pcaFloorPct.toFixed(1)}% under PCA). The claimed ${claimedPct.toFixed(1)}% falls well below this bound.`,
        assumption: "Applies when Harman's test was run unrotated on the same construct items without large uncounted demographic item blocks.",
      });
      break;
    }
  }

  return findings;
}

export function scanSemSmallIdentities(text: string, preLines?: string[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = preLines ?? text.split(/\r?\n/);

  const htmtClaimMatch = text.match(
    /\b(?:all|every)\s+(?:the\s+)?htmt(?:\s+values|\s+ratios)?\s+(?:were|are|remained|fell)\s+(?:below|under|less\s+than|<)\s*(0\.(?:85|90?))\b/i,
  );
  const htmtBreachAcknowledged =
    /\bhtmt\b[^.]{0,160}\b(?:exceed(?:ed|s|ing)?|above|violat(?:ed|ion)|exception|except|however|although|failed)\b/i.test(
      text,
    );
  const htmtCutoff = htmtClaimMatch?.[1] ? Number(htmtClaimMatch[1]) : null;

  if (htmtCutoff !== null && !htmtBreachAcknowledged) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (!line.includes("\t")) continue;
      const prev1 = lines[i - 1] ?? "";
      const prev2 = lines[i - 2] ?? "";
      const tableCap = `${prev2} ${prev1} ${line}`;
      if (!/\b(?:htmt|heterotrait[- ]monotrait)\b/i.test(tableCap)) continue;
      if (
        /\b(?:rmsea|cfi|tli|chi|vif|p[- ]?value|ave|fornell|larcker|cronbach|alpha|composite|sd|mean)\b/i.test(
          `${prev1} ${line}`,
        )
      ) {
        continue;
      }

      let reportedViolation: { val: string; row: string } | null = null;
      let tableHasNonHtmtCue = false;
      for (let r = i + 1; r < Math.min(lines.length, i + 20); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        if (/\*|\b(?:block\s+sd|mean|sd|ave|cr)\b/i.test(rl)) {
          tableHasNonHtmtCue = true;
          break;
        }
        const cells = rl.split("\t").map((c) => c.trim());
        const rowNum = r - i;
        for (let c = 1; c < cells.length; c++) {
          if (c === rowNum) continue;
          const v = parseNumInterval(cells[c] ?? "");
          if (!v) continue;
          if (v.val < 0) {
            tableHasNonHtmtCue = true;
            break;
          }
          if (Math.abs(v.val - 1) < 0.001) continue;
          if (v.lo > htmtCutoff + 0.005 && v.val < 1.5) {
            reportedViolation = { val: v.raw, row: rl };
          }
        }
        if (tableHasNonHtmtCue) break;
      }
      if (tableHasNonHtmtCue) reportedViolation = null;
      if (reportedViolation) {
        const key = `htmt-claim:${htmtCutoff}:${reportedViolation.val}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-htmt-claim-${findings.length + 1}`,
            detector: "sem_small_identities",
            label: `HTMT discriminant-validity claim (< ${htmtCutoff}) contradicted by table (${reportedViolation.val})`,
            severity: "MEDIUM",
            excerpt: reportedViolation.row.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `Text claims all HTMT < ${htmtCutoff}; table reports HTMT = ${reportedViolation.val}`,
            computed: `HTMT (${reportedViolation.val}) exceeds claimed threshold ${htmtCutoff}`,
            explanation: `The text asserts that all HTMT values were below ${htmtCutoff}, yet the HTMT matrix contains ${reportedViolation.val}.`,
            assumption: "Applies when the prose claim refers to the displayed HTMT matrix without acknowledging exceptions.",
          });
        }
      }
    }
  }

  const isDualStageMod = /\b(?:model\s+(?:58|59)|dual[- ]stage\s+moderat|both\s+stages\s+moderat)\b/i.test(
    text,
  );
  if (!isDualStageMod) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (!line.includes("\t")) continue;
      const hdr = line.split("\t").map((c) => c.trim());
      const effCol = hdr.findIndex((h) => /^(?:effect|b|est(?:imate)?|conditional\s+effect)$/i.test(h));
      const seCol = hdr.findIndex((h) => /^(?:s\.?e\.?|boot\s*se|std\.?\s*err(?:or)?)$/i.test(h));
      if (effCol === -1 || seCol === -1) continue;

      const ctx = lines.slice(Math.max(0, i - 4), i + 2).join(" ");
      if (!/\b(?:conditional\s+(?:direct|indirect|effect)|simple\s+slope|moderation|process)\b/i.test(ctx)) {
        continue;
      }

      const condRows: Array<{ w: number | null; level: number | null; eff: NumCell; line: string }> = [];
      for (let r = i + 1; r < Math.min(lines.length, i + 12); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = rl.split("\t").map((c) => c.trim());
        const lbl = cells[0] ?? "";
        const eff = parseNumInterval(cells[effCol] ?? "");
        if (!eff) continue;
        let level: number | null = null;
        if (/(?:-\s*1\s*sd|m\s*-\s*1\s*sd|low\b)/i.test(lbl)) level = -1;
        else if (/(?:^\s*m\s*$|mean|0\s*sd|medium|average)/i.test(lbl)) level = 0;
        else if (/(?:\+\s*1\s*sd|m\s*\+\s*1\s*sd|high\b)/i.test(lbl)) level = 1;
        const wNum = parseNumInterval(lbl);
        condRows.push({ w: wNum ? wNum.val : null, level, eff, line: rl });
      }

      if (condRows.length === 3) {
        const r0 = condRows[0];
        const r1 = condRows[1];
        const r2 = condRows[2];
        if (!r0 || !r1 || !r2) continue;
        const isSdTriple = r0.level === -1 && r1.level === 0 && r2.level === 1;
        const isEqualW =
          r0.w !== null &&
          r1.w !== null &&
          r2.w !== null &&
          Math.abs((r1.w - r0.w) - (r2.w - r1.w)) <= 0.02 * Math.max(1, Math.abs(r2.w - r0.w)) &&
          Math.abs(r2.w - r0.w) > 0.05;
        if (isSdTriple || isEqualW) {
          const avgLo = (r0.eff.lo + r2.eff.lo) / 2;
          const avgHi = (r0.eff.hi + r2.eff.hi) / 2;
          const avgMid = (r0.eff.val + r2.eff.val) / 2;
          if (r1.eff.hi < avgLo - 0.015 || r1.eff.lo > avgHi + 0.015) {
            const key = `cond-lin:${r0.eff.raw}:${r1.eff.raw}:${r2.eff.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sem-cond-lin-${findings.length + 1}`,
                detector: "sem_small_identities",
                label: "Conditional effect at moderator mean violates linear-moderation midpoint identity",
                severity: "HIGH",
                excerpt: `${r0.eff.raw} / ${r1.eff.raw} / ${r2.eff.raw}`,
                reported: `Low = ${r0.eff.raw}, Mean = ${r1.eff.raw}, High = ${r2.eff.raw}`,
                computed: `Expected midpoint = (${r0.eff.raw} + ${r2.eff.raw}) / 2 = ${avgMid.toFixed(3)}`,
                explanation: `Under single-stage linear moderation probed at equally spaced moderator levels (e.g., M − 1 SD, M, M + 1 SD), the midpoint effect must equal the exact average of the endpoints (${avgMid.toFixed(3)}), contradicting reported ${r1.eff.raw}.`,
                assumption: "Applies to single-stage linear moderation (not dual-stage quadratic moderation or asymmetric percentile probes).",
              });
            }
          }
        }
      }
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const icc2Col = hdr.findIndex((h) => /^icc\s*\(?2\)?$/i.test(h));
    const fCol = hdr.findIndex((h) => /^f(?:\s*[- ]?(?:value|ratio|stat(?:istic)?))?$/i.test(h));
    if (icc2Col === -1 || fCol === -1) continue;
    for (let r = i + 1; r < Math.min(lines.length, i + 25); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = rl.split("\t").map((c) => c.trim());
      const icc2 = parseNumInterval(cells[icc2Col] ?? "");
      const fVal = parseNumInterval(cells[fCol] ?? "");
      if (!icc2 || !fVal || fVal.val <= 1.05 || icc2.val < 0 || icc2.val > 1) continue;
      const expLo = 1 - 1 / Math.max(1.001, fVal.lo);
      const expHi = 1 - 1 / Math.max(1.001, fVal.hi);
      const expMid = 1 - 1 / fVal.val;
      if (icc2.hi < expLo - 0.035 || icc2.lo > expHi + 0.035) {
        const key = `icc2-f:${icc2.raw}:${fVal.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-icc2-f-${findings.length + 1}`,
            detector: "sem_small_identities",
            label: "Reported ICC(2) contradicts one-way ANOVA F-ratio (ICC(2) = 1 − 1/F)",
            severity: "HIGH",
            excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `ICC(2) = ${icc2.raw}, F = ${fVal.raw}`,
            computed: `1 − 1/F = ${expMid.toFixed(3)}`,
            explanation: `In multilevel aggregation tables, ICC(2) = (MSB − MSW)/MSB = 1 − 1/F. For F = ${fVal.raw}, ICC(2) must equal ${expMid.toFixed(3)}, contradicting ${icc2.raw}.`,
            assumption: "Applies to standard one-way random-effects ANOVA ICC(2) and F on the same variable.",
          });
        }
      }
    }
  }

  return findings;
}

export function scanPlsBlindfoldingQ2(text: string, preLines?: string[]): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = preLines ?? text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const ssoCol = hdr.findIndex((h) => /^sso$/i.test(h));
    const sseCol = hdr.findIndex((h) => /^sse$/i.test(h));
    const q2Col = hdr.findIndex((h) =>
      /^q[²2^](?:2)?(?:\s*\(\s*=?\s*1\s*[-−–]\s*sse\s*\/\s*sso\s*\))?$/i.test(h),
    );
    if (ssoCol === -1 || sseCol === -1 || q2Col === -1) continue;

    const firstIsMetric = ssoCol === 0 || sseCol === 0 || q2Col === 0;
    const secondIsLabel = /^(?:construct|variable|latent|factor|dimension)/i.test(hdr[1] ?? "");

    for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      const off = resolveRowOffset(hdr, cells, firstIsMetric, secondIsLabel);
      if (off === null) continue;
      const sso = parseNumInterval(cells[ssoCol + off] ?? "");
      const sse = parseNumInterval(cells[sseCol + off] ?? "");
      const q2 = parseNumInterval(cells[q2Col + off] ?? "");
      if (!sso || !sse || !q2 || sso.lo <= 0) continue;
      const qLo = 1 - sse.hi / sso.lo;
      const qHi = 1 - sse.lo / sso.hi;
      if (!intervalsOverlap([qLo, qHi], [q2.lo, q2.hi], 0.015)) {
        const calc = 1 - sse.val / sso.val;
        const label = off > 0 ? cells[0] || `Row ${r - i}` : cells[0] || `Row ${r - i}`;
        const key = `pls-q2:${sso.raw}:${sse.raw}:${q2.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `sem-pls-q2-${findings.length + 1}`,
            detector: "sem_pls_q2",
            label: `PLS-SEM blindfolding Q² contradicts 1 − SSE/SSO (${label})`,
            severity: Math.abs(q2.val - calc) > 0.05 ? "CRITICAL" : "HIGH",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `SSO = ${sso.raw}, SSE = ${sse.raw}, Q² = ${q2.raw}`,
            computed: `1 − SSE/SSO = ${calc.toFixed(3)}`,
            explanation: `In SmartPLS blindfolding, Stone–Geisser Q² = 1 − SSE/SSO. From SSO = ${sso.raw} and SSE = ${sse.raw}, 1 − SSE/SSO = ${calc.toFixed(3)}, contradicting reported Q² = ${q2.raw}.`,
            assumption: "Applies to construct cross-validated redundancy/communality tables printing SSO, SSE, and Q².",
          });
        }
      }
    }
  }

  return findings;
}

export function scanSemAdvanced(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  const lines = text.split(/\r?\n/);
  return [
    ...scanSemPathTableCoherence(text, lines),
    ...scanSemIndirectEffects(text, lines),
    ...scanSemReliabilityBounds(text, lines),
    ...scanPlsSemIdentities(text, lines),
    ...scanPlsBlindfoldingQ2(text, lines),
    ...scanEfaVarianceAlgebra(text, lines),
    ...scanNormalityMomentBounds(text, lines),
    ...scanCorrMatrixToPathReplay(text, lines),
    ...scanCrossTablePartitionMoments(text, lines),
    ...scanContingencySubBlockChi2(text, lines),
    ...scanMixtureEnumerationTables(text, lines),
    ...scanHarmanLowerBound(text, lines),
    ...scanSemSmallIdentities(text, lines),
  ];
}
