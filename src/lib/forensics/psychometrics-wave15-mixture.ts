import type { AdvancedFinding } from "./advanced";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

function parseNum(raw: string): NumVal | null {
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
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
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*[[(]/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-");
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + len + 90);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

export function computeNaginOcc(avepp: number, pi: number): number {
  if (!Number.isFinite(avepp) || !Number.isFinite(pi)) return Number.NaN;
  const a = avepp > 1 && avepp <= 100 ? avepp / 100 : avepp;
  const p = pi > 1 && pi <= 100 ? pi / 100 : pi;
  if (a <= 0 || a >= 1 || p <= 0 || p >= 1) return Number.NaN;
  return (a / (1 - a)) / (p / (1 - p));
}

export function computeNaginOccInterval(
  aveppLo: number,
  aveppHi: number,
  piLo: number,
  piHi: number,
): { lo: number; hi: number } | null {
  if (
    !Number.isFinite(aveppLo) ||
    !Number.isFinite(aveppHi) ||
    !Number.isFinite(piLo) ||
    !Number.isFinite(piHi)
  ) {
    return null;
  }
  const aLo = Math.max(1e-6, Math.min(1, aveppLo));
  const aHi = Math.max(aLo, Math.min(1, aveppHi));
  const pLo = Math.max(1e-6, Math.min(1 - 1e-6, piLo));
  const pHi = Math.max(pLo, Math.min(1 - 1e-6, piHi));
  if (aLo >= 1) return { lo: 0, hi: Infinity };
  const occLo = (aLo / (1 - aLo)) / (pHi / (1 - pHi));
  const occHi = aHi >= 0.99995 ? Infinity : (aHi / (1 - aHi)) / (pLo / (1 - pLo));
  if (!Number.isFinite(occLo)) return null;
  return { lo: occLo, hi: occHi };
}

interface ParsedTable {
  headerIdx: number;
  dataStartIdx: number;
  headers: string[];
  rawHeaders: string[];
  context: string;
  wideContext: string;
  rows: Array<{ lineIdx: number; line: string; cells: string[]; rawCells: string[] }>;
}

const SUBHEADER_CUE_RE =
  /\b(?:class|profile|group|trajectory|occ|avepp|entropy|bic|aic|sabic|ll|log|smallest|proportion|percentage|count|n|p|π)\b/i;

function extractTabTables(lines: string[]): ParsedTable[] {
  const tables: ParsedTable[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) {
      i++;
      continue;
    }
    const rawHdr1 = line.split("\t").map((c) => c.trim());
    const hdr1 = stripTrailingEmpty(rawHdr1);
    if (hdr1.length < 2) {
      i++;
      continue;
    }

    let combinedHeaders = rawHdr1;
    let dataStart = i + 1;
    const nextLine = lines[i + 1] ?? "";
    if (nextLine.includes("\t")) {
      const rawHdr2 = nextLine.split("\t").map((c) => c.trim());
      const nonEmpty2 = rawHdr2.filter(Boolean);
      const numeric2 = nonEmpty2.filter((c) => parseLeadingNum(c) !== null).length;
      const isClassNumSubhdr =
        nonEmpty2.length >= 2 &&
        nonEmpty2.every((c) => /^(?:(?:class|profile|group|trajectory|c|p|g|t)\s*\d{1,2}|\d{1,2})$/i.test(c)) &&
        hdr1.some((h) => /\b(?:latent\s+class|latent\s+profile|class|profile|group|trajectory|posterior|proportion|probability)\b/i.test(h));
      const hasSubHdrCue =
        (nonEmpty2.length >= 2 && numeric2 === 0 && SUBHEADER_CUE_RE.test(nonEmpty2.join(" "))) ||
        isClassNumSubhdr;
      if (hasSubHdrCue) {
        const isBannerRow1 = hdr1.filter(Boolean).length <= 2 && nonEmpty2.length >= 3;
        if (isBannerRow1) {
          combinedHeaders = rawHdr2;
        } else {
          const maxLen = Math.max(rawHdr1.length, rawHdr2.length);
          const merged: string[] = [];
          let lastTop = "";
          for (let c = 0; c < maxLen; c++) {
            const top = rawHdr1[c] ?? "";
            const sub = rawHdr2[c] ?? "";
            if (top) lastTop = top;
            if (top && sub) {
              merged.push(`${top} ${sub}`);
            } else if (sub) {
              merged.push(lastTop && c > 0 ? `${lastTop} ${sub}` : sub);
            } else {
              merged.push(top);
            }
          }
          combinedHeaders = merged;
        }
        dataStart = i + 2;
      }
    }

    const rows: Array<{ lineIdx: number; line: string; cells: string[]; rawCells: string[] }> = [];
    let r = dataStart;
    while (r < Math.min(lines.length, dataStart + 100)) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const rawCells = rl.split("\t").map((c) => c.trim());
      const nonEmpty = rawCells.filter(Boolean);
      const numericCount = nonEmpty.filter((c) => parseLeadingNum(c) !== null).length;
      if (
        rows.length > 0 &&
        nonEmpty.length >= 3 &&
        numericCount === 0 &&
        /\b(?:aic|bic|sabic|entropy|avepp|occ|log[- ]?l|class\s*1|profile\s*1|group\s*1)\b/i.test(
          nonEmpty.join(" "),
        )
      ) {
        break;
      }
      rows.push({
        lineIdx: r,
        line: rl,
        cells: rawCells.length === combinedHeaders.length ? rawCells : stripTrailingEmpty(rawCells),
        rawCells,
      });
      r++;
    }

    if (rows.length > 0) {
      const ctxLines: string[] = [];
      for (let k = i; k >= Math.max(0, i - 6); k--) {
        const cl = (lines[k] ?? "").trim();
        if (k < i && (!cl || (k < i - 1 && (lines[k] ?? "").includes("\t")))) break;
        ctxLines.unshift(cl);
      }
      const wideLines = lines.slice(Math.max(0, i - 10), Math.min(lines.length, r + 6));
      tables.push({
        headerIdx: i,
        dataStartIdx: dataStart,
        headers: combinedHeaders,
        rawHeaders: rawHdr1,
        context: ctxLines.join(" "),
        wideContext: wideLines.join(" "),
        rows,
      });
    }
    i = Math.max(i + 1, r);
  }
  return tables;
}

const MIXTURE_CONTEXT_RE =
  /\b(?:latent\s+class|latent\s+profile|\blca\b|\blpa\b|\blcga\b|\bgbtm\b|\bgmm\b|growth\s+mixture|group[- ]?based\s+trajectory|mixture\s+model|avepp|average\s+posterior|odds\s+of\s+correct\s+classification|classification\s+probabilit|latent\s+transition|\blta\b|mplus|proc\s+traj|tidyLPA|poLCA|lcmm|flexmix)\b/i;

const AVEPP_MATRIX_CTX_RE =
  /\b(?:average\s+(?:latent\s+)?(?:class|profile|group|trajectory|posterior)\s+(?:membership\s+)?probabilit|classification\s+probabilit|posterior\s+(?:classification\s+)?probabilit|most\s+likely\s+(?:latent\s+)?(?:class|profile|group)|assignment\s+probabilit|avepp|transition\s+probabilit|latent\s+transition)\b/i;

const LTA_TRANSITION_RE =
  /\b(?:transition\s+probabilit|latent\s+transition|\blta\b|mover|stayer|time\s*1\s*(?:to|→|-|–)\s*time\s*2|t1\s*(?:to|→|-|–)\s*t2|wave\s*1\s*(?:to|→|-|–)\s*wave\s*2|baseline\s+to\s+follow|initial\s+to\s+final|from\s+t\d|to\s+t\d)\b/i;

const NON_MATRIX_ROW_RE =
  /\b(?:total|overall|all|mean|sd|median|iqr|n\s*=|bic|aic|entropy|occ|avepp|note|p[- ]?value)\b/i;

function parseClassLabelIndex(raw: string): number | null {
  const s = raw.trim().replace(/\s*\([^)]*\)\s*$/, "").trim();
  const m =
    s.match(/^(?:latent\s+)?(?:class|profile|group|trajectory|cluster|subgroup|c|p|g|t)\s*[-:#]?\s*(\d{1,2})\b/i) ??
    s.match(/^(\d{1,2})\s*[-.]?\s*(?:class|profile|group|trajectory)\b/i) ??
    s.match(/^(\d{1,2})$/);
  if (!m?.[1]) return null;
  const k = Number(m[1]);
  return Number.isInteger(k) && k >= 1 && k <= 12 ? k : null;
}

function parseEnumerationK(raw: string): number | null {
  const s = raw.trim();
  if (/^\d{1,2}\s*[-–]\s*\d{1,2}/.test(s)) return null;
  const m =
    s.match(/^(\d{1,2})\s*[- ]?(?:class(?:es)?|profile(?:s)?|group(?:s)?|trajector(?:y|ies)|latent\s+(?:class|profile)s?)\b/i) ??
    s.match(/^(?:k|c|g)\s*[:=]\s*(\d{1,2})\b/i) ??
    s.match(/^(\d{1,2})\s*(?:\([0-9\s,]+\)|[*†‡a-c]+)?$/);
  if (!m?.[1]) return null;
  const k = Number(m[1]);
  return Number.isInteger(k) && k >= 1 && k <= 12 ? k : null;
}

function isRowCellInBracketOrRange(raw: string): boolean {
  const t = raw.trim();
  return /±|\(|\[|\bto\b|(?<=\d)\s*[-–—]\s*(?=\d)/i.test(t);
}

export function scanLcaAveppMatrix(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!MIXTURE_CONTEXT_RE.test(norm)) return findings;

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (const tbl of tables) {
    const fullCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    if (!AVEPP_MATRIX_CTX_RE.test(fullCtx) && !AVEPP_MATRIX_CTX_RE.test(tbl.wideContext)) {
      continue;
    }

    const classCols: Array<{ col: number; k: number; hdr: string }> = [];
    for (let c = 1; c < tbl.headers.length; c++) {
      const h = tbl.headers[c] ?? "";
      if (/\b(?:n|count|%|size|prop|occ|bic|aic|entropy|mean|sd|se|ci|p[- ]?val|total)\b/i.test(h)) {
        continue;
      }
      const k = parseClassLabelIndex(h);
      if (k !== null) {
        classCols.push({ col: c, k, hdr: h });
      }
    }
    if (classCols.length < 2) continue;

    const colKs = classCols.map((x) => x.k);
    const isSequentialCols = colKs.every((v, idx) => v === idx + 1);
    if (!isSequentialCols) continue;
    const K = classCols.length;

    const matrixRows: Array<{
      k: number;
      label: string;
      line: string;
      vals: NumVal[];
    }> = [];

    for (const row of tbl.rows) {
      const lbl = row.cells[0] ?? "";
      if (!lbl || NON_MATRIX_ROW_RE.test(lbl)) continue;
      const rk = parseClassLabelIndex(lbl);
      if (rk === null || rk < 1 || rk > K) continue;

      const vals: NumVal[] = [];
      let allClean = true;
      for (const cc of classCols) {
        const rawCell = row.cells[cc.col] ?? "";
        if (!rawCell || isRowCellInBracketOrRange(rawCell)) {
          allClean = false;
          break;
        }
        const n = parseNum(rawCell);
        if (!n) {
          allClean = false;
          break;
        }
        vals.push(n);
      }
      if (allClean && vals.length === K) {
        matrixRows.push({ k: rk, label: lbl, line: row.line, vals });
      }
    }

    if (matrixRows.length !== K) continue;
    const rowKs = matrixRows.map((r) => r.k);
    if (!rowKs.every((v, idx) => v === idx + 1)) continue;

    const anyPercent =
      tbl.headers.some((h) => /%|percent/i.test(h)) ||
      matrixRows.some((r) => r.vals.some((v) => v.isPercent));
    const scale = anyPercent ? 100 : 1;
    const isLta = LTA_TRANSITION_RE.test(tbl.wideContext);

    for (const r of matrixRows) {
      for (let j = 0; j < K; j++) {
        const cell = r.vals[j];
        if (!cell) continue;
        const maxBound = scale === 100 ? 100.5 : 1.005;
        if (cell.val < -0.005 || cell.val > maxBound) {
          const key = `avepp-bound:${tbl.headerIdx}:${r.k}:${j}:${cell.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-lca-avepp-bound-${findings.length + 1}`,
              detector: "psych_lca_avepp_matrix",
              label: `Impossible posterior classification probability outside [0, ${scale === 100 ? "100%" : "1"}] (${r.label})`,
              severity: "CRITICAL",
              excerpt: r.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `P(class ${r.k}, col ${j + 1}) = ${cell.raw}${scale === 100 ? "%" : ""}`,
              computed: `Probability must lie in [0, ${scale === 100 ? "100%" : "1"}]`,
              explanation: `Every entry in an LCA/LPA/GBTM posterior classification-probability matrix must lie in [0, ${scale === 100 ? "100%" : "1"}]; reported ${cell.raw}${scale === 100 ? "%" : ""} is mathematically impossible.`,
              assumption: "Applies to K × K posterior classification or transition probability matrices.",
            });
          }
        }
      }
    }

    const rowSums = matrixRows.map((r) => ({
      row: r,
      sum: r.vals.reduce((acc, v) => acc + v.val, 0),
      halfTol: r.vals.reduce((acc, v) => acc + v.halfUlp, 0),
    }));
    const colSums = Array.from({ length: K }, (_, j) => ({
      col: j + 1,
      sum: matrixRows.reduce((acc, r) => acc + (r.vals[j]?.val ?? 0), 0),
      halfTol: matrixRows.reduce((acc, r) => acc + (r.vals[j]?.halfUlp ?? 0), 0),
    }));

    const minSumTol = scale === 100 ? 1.5 : 0.015;
    const extraTol = scale === 100 ? 0.5 : 0.005;
    const rowsAllValid = rowSums.every((rs) => Math.abs(rs.sum - scale) <= Math.max(minSumTol, rs.halfTol + extraTol));
    const colsAllValid = colSums.every((cs) => Math.abs(cs.sum - scale) <= Math.max(minSumTol, cs.halfTol + extraTol));

    if (!rowsAllValid && !colsAllValid) {
      const rowValidCount = rowSums.filter((rs) => Math.abs(rs.sum - scale) <= Math.max(minSumTol, rs.halfTol + extraTol)).length;
      const colValidCount = colSums.filter((cs) => Math.abs(cs.sum - scale) <= Math.max(minSumTol, cs.halfTol + extraTol)).length;
      const maxRowDev = Math.max(...rowSums.map((rs) => Math.abs(rs.sum - scale)));
      const maxColDev = Math.max(...colSums.map((cs) => Math.abs(cs.sum - scale)));

      const checkByCols = colValidCount > rowValidCount || (colValidCount === rowValidCount && maxColDev < maxRowDev);

      if (!checkByCols) {
        const anySumNearScale = rowValidCount >= 1 || rowSums.every((rs) => rs.sum >= scale * 0.5 && rs.sum <= scale * 1.5);
        if (anySumNearScale) {
          for (const rs of rowSums) {
            const tol = Math.max(minSumTol, rs.halfTol + extraTol);
            const dev = Math.abs(rs.sum - scale);
            if (dev > tol) {
              const key = `avepp-rowsum:${tbl.headerIdx}:${rs.row.k}:${rs.sum.toFixed(3)}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-lca-avepp-sum-${findings.length + 1}`,
                  detector: "psych_lca_avepp_matrix",
                  label: `AvePP classification matrix row does not sum to ${scale === 100 ? "100%" : "1.00"} (${rs.row.label})`,
                  severity: dev > (scale === 100 ? 5 : 0.05) ? "CRITICAL" : "HIGH",
                  excerpt: rs.row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `${rs.row.label}: [${rs.row.vals.map((v) => v.raw).join(", ")}] → sum = ${rs.sum.toFixed(scale === 100 ? 2 : 3)}${scale === 100 ? "%" : ""}`,
                  computed: `Row probabilities must sum to ${scale === 100 ? "100.0%" : "1.000"} (tolerance ±${tol.toFixed(scale === 100 ? 2 : 3)})`,
                  explanation: `Every row of a ${K} × ${K} posterior classification-probability matrix partitions probability mass across the ${K} mutually exclusive latent classes and must sum to ${scale === 100 ? "100%" : "1.00"}. Row ${rs.row.label} sums to ${rs.sum.toFixed(scale === 100 ? 2 : 3)}${scale === 100 ? "%" : ""} (off by ${dev.toFixed(scale === 100 ? 2 : 3)}).`,
                  assumption: "Applies to complete K × K posterior classification or transition probability matrices.",
                });
              }
            }
          }
        }
      } else {
        const anySumNearScale = colValidCount >= 1 || colSums.every((cs) => cs.sum >= scale * 0.5 && cs.sum <= scale * 1.5);
        if (anySumNearScale) {
          for (const cs of colSums) {
            const tol = Math.max(minSumTol, cs.halfTol + extraTol);
            const dev = Math.abs(cs.sum - scale);
            if (dev > tol) {
              const key = `avepp-colsum:${tbl.headerIdx}:${cs.col}:${cs.sum.toFixed(3)}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-lca-avepp-sum-${findings.length + 1}`,
                  detector: "psych_lca_avepp_matrix",
                  label: `AvePP classification matrix column does not sum to ${scale === 100 ? "100%" : "1.00"} (Class ${cs.col})`,
                  severity: dev > (scale === 100 ? 5 : 0.05) ? "CRITICAL" : "HIGH",
                  excerpt: matrixRows.map((r) => `${r.label}:${r.vals[cs.col - 1]?.raw}`).join(" | ").slice(0, 180),
                  reported: `Column ${cs.col} sum = ${cs.sum.toFixed(scale === 100 ? 2 : 3)}${scale === 100 ? "%" : ""}`,
                  computed: `Column probabilities must sum to ${scale === 100 ? "100.0%" : "1.000"} (tolerance ±${tol.toFixed(scale === 100 ? 2 : 3)})`,
                  explanation: `In this transposed ${K} × ${K} classification-probability matrix, column ${cs.col} sums to ${cs.sum.toFixed(scale === 100 ? 2 : 3)}${scale === 100 ? "%" : ""} instead of ${scale === 100 ? "100%" : "1.00"} (off by ${dev.toFixed(scale === 100 ? 2 : 3)}).`,
                  assumption: "Applies to transposed K × K posterior classification probability matrices.",
                });
              }
            }
          }
        }
      }
    }

    if (!isLta) {
      const diagIsRowMax = matrixRows.every((r, idx) => {
        const diag = r.vals[idx]?.val ?? -Infinity;
        const maxVal = Math.max(...r.vals.map((v) => v.val));
        return diag >= maxVal - (scale === 100 ? 1.5 : 0.015);
      });
      if (!diagIsRowMax) {
        const diagOkCount = matrixRows.filter((r, idx) => {
          const diag = r.vals[idx]?.val ?? -Infinity;
          const maxVal = Math.max(...r.vals.map((v) => v.val));
          return diag >= maxVal - (scale === 100 ? 1.5 : 0.015);
        }).length;
        const hasModalAssignmentCue =
          /\b(?:most\s+likely|assigned\s+class|modal\s+class|average\s+latent\s+class\s+probabilit|avepp|classification\s+probabilit)\b/i.test(
            fullCtx,
          );
        if (hasModalAssignmentCue && (diagOkCount >= 1 || rowsAllValid || colsAllValid)) {
          for (let idx = 0; idx < matrixRows.length; idx++) {
            const r = matrixRows[idx];
            if (!r) continue;
            const diag = r.vals[idx];
            if (!diag) continue;
            let bestJ = idx;
            let bestCell = diag;
            for (let j = 0; j < K; j++) {
              const c = r.vals[j];
              if (c && c.val > bestCell.val) {
                bestCell = c;
                bestJ = j;
              }
            }
            const tol = Math.max(scale === 100 ? 1.5 : 0.015, diag.halfUlp + bestCell.halfUlp);
            if (bestJ !== idx && bestCell.val - diag.val > tol) {
              const key = `avepp-diag:${tbl.headerIdx}:${r.k}:${diag.raw}:${bestCell.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-lca-avepp-diag-${findings.length + 1}`,
                  detector: "psych_lca_avepp_matrix",
                  label: `Assigned-class AvePP diagonal is not row maximum (${r.label})`,
                  severity: "CRITICAL",
                  excerpt: r.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `Diagonal P(${r.k},${r.k}) = ${diag.raw}, off-diagonal P(${r.k},${bestJ + 1}) = ${bestCell.raw}`,
                  computed: `Modal assignment requires P(${r.k},${r.k}) ≥ P(${r.k},${bestJ + 1})`,
                  explanation: `Because individuals in row ${r.label} were assigned to class ${r.k} by maximum posterior probability, their average posterior probability for class ${r.k} (${diag.raw}) cannot be strictly lower than their average posterior probability for class ${bestJ + 1} (${bestCell.raw}). This indicates a label permutation or transcription error.`,
                  assumption: "Applies to modal-assignment AvePP matrices (excludes latent transition matrices).",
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

function parsePackedSeries(raw: string): NumVal[] | null {
  const cleaned = raw.trim();
  if (!cleaned || /^[-–—.]+$/.test(cleaned)) return null;
  if (/(?:group|class|profile|trajectory|c|g|p)\s*\d+\s*[:=]?\s*/i.test(cleaned)) {
    const out: NumVal[] = [];
    for (const m of cleaned.matchAll(/(?:group|class|profile|trajectory|c|g|p)\s*\d+\s*[:=]?\s*(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(\s*%)?/gi)) {
      const n = parseNum(`${m[1]}${m[2] ?? ""}`);
      if (n) out.push(n);
    }
    return out.length >= 2 ? out : null;
  }
  const sep = cleaned.includes(";")
    ? ";"
    : cleaned.includes("/")
      ? "/"
      : cleaned.includes(",") && !/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(cleaned)
        ? ","
        : /(?<=\d)\s*[-–—]\s*(?=\d|\.)/.test(cleaned)
          ? "-"
          : null;
  if (!sep) return null;
  const parts =
    sep === "-"
      ? cleaned.split(/\s*[-–—]\s*/)
      : cleaned.split(sep).map((s) => s.trim());
  const out: NumVal[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    const m = part.match(/^(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(\s*%)?/);
    if (!m?.[1]) return null;
    const n = parseNum(`${m[1]}${m[2] ?? ""}`);
    if (!n) return null;
    out.push(n);
  }
  return out.length >= 2 ? out : null;
}

function parsePackedCountPctSeries(raw: string): Array<{ n: NumVal; pct: NumVal }> | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const out: Array<{ n: NumVal; pct: NumVal }> = [];
  const re = /(?<![.\d])(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*\(\s*(\d+(?:\.\d+)?)\s*%?\s*\)/g;
  for (const m of cleaned.matchAll(re)) {
    if (!m[1] || !m[2]) continue;
    const n = parseNum(m[1]);
    const pct = parseNum(`${m[2]}%`);
    if (n && pct && n.val >= 0) {
      out.push({ n, pct });
    }
  }
  return out.length >= 1 ? out : null;
}

function isAveppHeader(h: string): boolean {
  return /\b(?:avepp|app|avpp|average\s+posterior(?:\s+prob(?:abilit(?:y|ies))?)?|posterior\s+prob(?:abilit(?:y|ies))?|mean\s+posterior)\b/i.test(
    h,
  ) && !/\b(?:occ|odds)\b/i.test(h);
}

function isOccHeader(h: string): boolean {
  return /\b(?:occ|odds\s+of\s+correct\s+classification)\b/i.test(h) &&
    !/\b(?:min(?:imum)?|max(?:imum)?|mean|median|range|weighted|occ\s*w)\b/i.test(h);
}

function isPropHeader(h: string): boolean {
  return /^(?:π\s*[jk]?|p\s*[jk]?|p\s*_?\s*e|est(?:imated)?\.?\s*(?:group\s+|class\s+)?(?:prob(?:abilit(?:y|ies))?|prop(?:ortion)?s?|%|percent(?:age)?)|assigned\s+(?:group\s+|class\s+)?(?:prop(?:ortion)?s?|%|percent(?:age)?)|actual\s+(?:group\s+|class\s+)?(?:prop(?:ortion)?s?|%)|(?:group|class|trajectory|model)\s*(?:membership|proportion|percentage|size|prob\.?(?:abilit(?:y|ies))?|share|prior)|(?:transported\s+|model[- ]?based\s+|predicted\s+|estimated\s+)?priors?|probability\s+of\s+group\s+membership|proportion|%|percent(?:age)?|sample\s+proportion|estimated\s+probability|observed\s+proportion|predicted\s+proportion)(?:,?\s*%|\s*\([^)]*\))?(?:\s*[a-c*†‡])?$/i.test(
    h.trim(),
  );
}

function toProbInterval(num: NumVal, headerIsPct: boolean, seriesIsPct: boolean): { lo: number; hi: number; isPct: boolean } | null {
  const isPct = num.isPercent || headerIsPct || seriesIsPct || (num.val > 1.005 && num.val <= 100.5);
  if (isPct) {
    if (num.val < 0 || num.val > 100.5) return null;
    const lo = Math.max(0, (num.val - num.halfUlp) / 100);
    const hi = Math.min(1, (num.val + num.halfUlp) / 100);
    return { lo, hi, isPct: true };
  }
  if (num.val < 0 || num.val > 1.005) return null;
  const lo = Math.max(0, num.val - num.halfUlp);
  const hi = Math.min(1, num.val + num.halfUlp);
  return { lo, hi, isPct: false };
}

function checkOccPoint(
  label: string,
  avepp: NumVal,
  occ: NumVal,
  piCandidates: Array<{ num: NumVal; headerIsPct: boolean; seriesIsPct: boolean }>,
  aveppHeaderIsPct: boolean,
  aveppSeriesIsPct: boolean,
  excerpt: string,
  tableKey: string,
  findings: AdvancedFinding[],
  seen: Set<string>,
) {
  const aveppIsPct = avepp.isPercent || aveppHeaderIsPct || aveppSeriesIsPct;
  const maxAvepp = aveppIsPct ? 100.5 : 1.005;
  if (avepp.val < -0.001 || avepp.val > maxAvepp) {
    const key = `occ-avepp-bound:${tableKey}:${label}:${avepp.raw}`;
    if (!seen.has(key)) {
      seen.add(key);
      findings.push({
        id: `psych-gbtm-occ-avepp-${findings.length + 1}`,
        detector: "psych_gbtm_occ_replay",
        label: `Impossible GBTM AvePP outside [0, ${aveppIsPct ? "100%" : "1"}] (${label})`,
        severity: "CRITICAL",
        excerpt: excerpt.slice(0, 180),
        reported: `AvePP = ${avepp.raw}${aveppIsPct ? "%" : ""}`,
        computed: `0 < AvePP ≤ ${aveppIsPct ? "100%" : "1.00"}`,
        explanation: `Average Posterior Probability (AvePP) must lie in (0, ${aveppIsPct ? "100%" : "1"}]; reported AvePP = ${avepp.raw}${aveppIsPct ? "%" : ""} is mathematically impossible (often indicating an OCC or BIC column shift).`,
        assumption: "Applies to GBTM/LCGA/LPA Average Posterior Probability columns.",
      });
    }
    return;
  }

  if (occ.val <= 0) {
    const key = `occ-nonpos:${tableKey}:${label}:${occ.raw}`;
    if (!seen.has(key)) {
      seen.add(key);
      findings.push({
        id: `psych-gbtm-occ-nonpos-${findings.length + 1}`,
        detector: "psych_gbtm_occ_replay",
        label: `Non-positive GBTM OCC value (${label})`,
        severity: "CRITICAL",
        excerpt: excerpt.slice(0, 180),
        reported: `OCC = ${occ.raw}`,
        computed: "OCC = [AvePP/(1−AvePP)] / [π/(1−π)] > 0",
        explanation: `Nagin's Odds of Correct Classification (OCC) is a ratio of strictly positive odds and must be strictly positive; reported OCC = ${occ.raw}.`,
        assumption: "Applies to Nagin (2005) Odds of Correct Classification.",
      });
    }
    return;
  }

  const aInt = toProbInterval(avepp, aveppHeaderIsPct, aveppSeriesIsPct);
  if (!aInt || aInt.lo <= 0 || aInt.hi >= 0.995) return;

  const singlePropSlack = piCandidates.length === 1 ? Math.min(0.06, 0.5 * (1 - aInt.lo) + 0.035) : 0;
  const validIntervals: Array<{ lo: number; hi: number; piRaw: string; mid: number }> = [];
  for (const cand of piCandidates) {
    const pInt = toProbInterval(cand.num, cand.headerIsPct, cand.seriesIsPct);
    if (!pInt || pInt.lo <= 0.002 || pInt.hi >= 0.998) continue;
    const pLoAdj = Math.max(0.002, pInt.lo - singlePropSlack);
    const pHiAdj = Math.min(0.998, pInt.hi + singlePropSlack);
    const occBox = computeNaginOccInterval(aInt.lo, aInt.hi, pLoAdj, pHiAdj);
    if (!occBox) continue;
    const mid = computeNaginOcc((aInt.lo + aInt.hi) / 2, (pInt.lo + pInt.hi) / 2);
    if (Number.isFinite(mid)) {
      validIntervals.push({ lo: occBox.lo, hi: occBox.hi, piRaw: cand.num.raw, mid });
    }
  }
  if (validIntervals.length === 0) return;

  const occLo = occ.val - occ.halfUlp;
  const occHi = occ.val + occ.halfUlp;
  const anyConsistent = validIntervals.some((iv) => {
    const relSlack = Math.max(0.25, 0.08 * Math.min(iv.hi, iv.mid));
    return occHi >= iv.lo - relSlack && occLo <= (Number.isFinite(iv.hi) ? iv.hi + relSlack : Infinity);
  });
  if (anyConsistent) return;

  const best = validIntervals.reduce((prev, cur) =>
    Math.abs(cur.mid - occ.val) < Math.abs(prev.mid - occ.val) ? cur : prev,
  );
  const ratio = Math.max(occ.val / Math.max(1e-6, best.mid), best.mid / Math.max(1e-6, occ.val));
  if (ratio < 1.25 && Math.abs(occ.val - best.mid) < 1.5) return;

  const key = `occ-replay:${tableKey}:${label}:${avepp.raw}:${occ.raw}`;
  if (!seen.has(key)) {
    seen.add(key);
    const invCheck = Math.abs(occ.val - 1 / best.mid) <= Math.max(0.15, occ.halfUlp + 0.08 / best.mid);
    const invNote = invCheck
      ? ` Printed OCC = ${occ.raw} matches the inverted ratio 1/OCC = ${(1 / best.mid).toFixed(2)}.`
      : "";
    findings.push({
      id: `psych-gbtm-occ-replay-${findings.length + 1}`,
      detector: "psych_gbtm_occ_replay",
      label: `GBTM OCC contradicts Nagin's AvePP and class-proportion identity (${label})`,
      severity: ratio >= 2.0 ? "CRITICAL" : "HIGH",
      excerpt: excerpt.slice(0, 180),
      reported: `${label}: AvePP = ${avepp.raw}${aveppIsPct ? "%" : ""}, π/P = ${best.piRaw}, OCC = ${occ.raw}`,
      computed: `Nagin OCC = [AvePP/(1−AvePP)] / [π/(1−π)] = ${best.mid.toFixed(2)} (rounding interval [${best.lo.toFixed(2)}, ${Number.isFinite(best.hi) ? best.hi.toFixed(2) : "∞"}])`,
      explanation: `Under Nagin (2005), OCC = [AvePP / (1 − AvePP)] / [π / (1 − π)]. Across all reported class-share columns (${validIntervals.map((v) => v.piRaw).join(", ")}), AvePP = ${avepp.raw}${aveppIsPct ? "%" : ""} yields OCC = ${best.mid.toFixed(2)} (interval [${best.lo.toFixed(2)}, ${Number.isFinite(best.hi) ? best.hi.toFixed(2) : "∞"}]), contradicting printed OCC = ${occ.raw}.${invNote}`,
      assumption: "Applies to Nagin (2005) Odds of Correct Classification computed from AvePP and estimated/assigned group proportion.",
    });
  }
}

export function scanGbtmOccReplay(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/\b(?:occ|odds\s+of\s+correct\s+classification|avepp|average\s+posterior)\b/i.test(norm)) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (const tbl of tables) {
    const hdrs = tbl.headers;
    const aveppCol = hdrs.findIndex((h) => isAveppHeader(h));
    const occCol = hdrs.findIndex((h) => isOccHeader(h));

    if (aveppCol !== -1 && occCol !== -1 && aveppCol !== occCol) {
      const propCols: Array<{ col: number; isPct: boolean }> = [];
      let countPctCol = -1;
      for (let c = 0; c < hdrs.length; c++) {
        if (c === aveppCol || c === occCol) continue;
        const h = hdrs[c] ?? "";
        if (/\bn\s*\(\s*%\s*\)|membership\s+n\s*\(/i.test(h)) {
          countPctCol = c;
          propCols.push({ col: c, isPct: true });
        } else if (isPropHeader(h)) {
          propCols.push({ col: c, isPct: /%|percent/i.test(h) });
        }
      }

      const aveppHdrText = hdrs[aveppCol] ?? "";
      const isSingleGroupAveppCol = /\b(?:g|c|class|group|profile)\s*1\b/i.test(aveppHdrText);
      const aveppHdrIsPct = /%|percent/i.test(aveppHdrText);
      const aveppScalarVals = tbl.rows.map((r) => parseNum(r.cells[aveppCol] ?? "")).filter((x): x is NumVal => x !== null);
      const aveppColIsPct =
        aveppHdrIsPct ||
        aveppScalarVals.some((v) => v.isPercent) ||
        (aveppScalarVals.length >= 2 && aveppScalarVals.every((v) => v.val > 1.5 && v.val <= 100));

      for (const row of tbl.rows) {
        const lbl = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
        const rawAvepp = row.cells[aveppCol] ?? "";
        const rawOcc = row.cells[occCol] ?? "";
        if (!rawAvepp) continue;

        const packedAvepp = isSingleGroupAveppCol ? null : parsePackedSeries(rawAvepp);
        const packedOcc = isSingleGroupAveppCol ? null : parsePackedSeries(rawOcc);
        if (packedAvepp && packedAvepp.length >= 2) {
          const aveppSeriesIsPct = aveppHdrIsPct || packedAvepp.some((v) => v.isPercent);
          for (let g = 0; g < packedAvepp.length; g++) {
            const a = packedAvepp[g];
            if (!a) continue;
            const maxA = aveppSeriesIsPct ? 100.5 : 1.005;
            if (a.val < -0.001 || a.val > maxA) {
              checkOccPoint(
                `${lbl} Group ${g + 1}`,
                a,
                { val: 10, raw: "10", decimals: 0, halfUlp: 0.5, isPercent: false },
                [],
                aveppHdrIsPct,
                aveppSeriesIsPct,
                row.line,
                `tbl-${tbl.headerIdx}`,
                findings,
                seen,
              );
            }
          }
          if (packedOcc && packedOcc.length === packedAvepp.length && propCols.length > 0) {
            const packedPropsByCol: Array<{ series: NumVal[]; isPct: boolean }> = [];
            for (const pc of propCols) {
              const cellStr = row.cells[pc.col] ?? "";
              if (pc.col === countPctCol) {
                const cp = parsePackedCountPctSeries(cellStr);
                if (cp && cp.length === packedAvepp.length) {
                  packedPropsByCol.push({ series: cp.map((x) => x.pct), isPct: true });
                }
              } else {
                const ser = parsePackedSeries(cellStr);
                if (ser && ser.length === packedAvepp.length) {
                  packedPropsByCol.push({ series: ser, isPct: pc.isPct || ser.some((v) => v.isPercent) });
                }
              }
            }
            if (packedPropsByCol.length > 0) {
              for (let g = 0; g < packedAvepp.length; g++) {
                const a = packedAvepp[g];
                const o = packedOcc[g];
                if (!a || !o) continue;
                const cands = packedPropsByCol
                  .map((pp) => {
                    const num = pp.series[g];
                    return num ? { num, headerIsPct: pp.isPct, seriesIsPct: pp.isPct } : null;
                  })
                  .filter((x): x is { num: NumVal; headerIsPct: boolean; seriesIsPct: boolean } => x !== null);
                checkOccPoint(
                  `${lbl} Group ${g + 1}`,
                  a,
                  o,
                  cands,
                  aveppHdrIsPct,
                  aveppHdrIsPct || packedAvepp.some((v) => v.isPercent),
                  row.line,
                  `tbl-${tbl.headerIdx}`,
                  findings,
                  seen,
                );
              }
            }
          }
          continue;
        }

        const scalarAvepp = parseLeadingNum(rawAvepp);
        const scalarOcc = parseLeadingNum(rawOcc);
        if (!scalarAvepp || !scalarOcc) continue;

        const cands: Array<{ num: NumVal; headerIsPct: boolean; seriesIsPct: boolean }> = [];
        for (const pc of propCols) {
          const cellStr = row.cells[pc.col] ?? "";
          const cp = cellStr.match(/^\d{1,3}(?:,\d{3})*\s*\(\s*(\d+(?:\.\d+)?)\s*%?\s*\)$/);
          if (cp?.[1]) {
            const pNum = parseNum(`${cp[1]}%`);
            if (pNum) cands.push({ num: pNum, headerIsPct: true, seriesIsPct: true });
          } else {
            const pNum = parseLeadingNum(cellStr);
            if (pNum) cands.push({ num: pNum, headerIsPct: pc.isPct, seriesIsPct: pNum.isPercent });
          }
        }
        checkOccPoint(
          lbl,
          scalarAvepp,
          scalarOcc,
          cands,
          aveppHdrIsPct,
          aveppColIsPct,
          row.line,
          `tbl-${tbl.headerIdx}`,
          findings,
          seen,
        );
      }
      continue;
    }

    const aveppRow = tbl.rows.find((r) => isAveppHeader(r.cells[0] ?? ""));
    const occRow = tbl.rows.find((r) => isOccHeader(r.cells[0] ?? ""));
    if (aveppRow && occRow) {
      const propRows = tbl.rows.filter(
        (r) =>
          r !== aveppRow &&
          r !== occRow &&
          (isPropHeader(r.cells[0] ?? "") || /\b(?:p\s*\(%\)|p\s*_?\s*e|π|proportion|group\s+membership|estimated\s+group)\b/i.test(r.cells[0] ?? "")),
      );
      const aveppRowIsPct = /%|percent/i.test(aveppRow.cells[0] ?? "");
      const colCount = Math.min(aveppRow.cells.length, occRow.cells.length);
      for (let c = 1; c < colCount; c++) {
        const a = parseLeadingNum(aveppRow.cells[c] ?? "");
        const o = parseLeadingNum(occRow.cells[c] ?? "");
        if (!a || !o) continue;
        const cands: Array<{ num: NumVal; headerIsPct: boolean; seriesIsPct: boolean }> = [];
        for (const pr of propRows) {
          const pCell = pr.cells[c] ?? "";
          const pIsPct = /%|percent/i.test(pr.cells[0] ?? "");
          const pNum = parseLeadingNum(pCell);
          if (pNum) cands.push({ num: pNum, headerIsPct: pIsPct, seriesIsPct: pNum.isPercent });
        }
        const colLabel = hdrs[c] || `Group ${c}`;
        checkOccPoint(
          colLabel,
          a,
          o,
          cands,
          aveppRowIsPct,
          aveppRowIsPct || a.isPercent,
          `${aveppRow.cells[0]}: ${a.raw} | ${occRow.cells[0]}: ${o.raw}`,
          `trow-${tbl.headerIdx}`,
          findings,
          seen,
        );
      }
    }
  }

  return findings;
}

function extractTableTotalN(context: string): number | null {
  const matches = [...context.matchAll(/\b[Nn]\s*=\s*(\d{1,3}(?:,\d{3})+|\d{2,6})(?!\d|,\d{3})\b/g)];
  const vals = new Set<number>();
  for (const m of matches) {
    if (!m[1]) continue;
    const v = Number(m[1].replace(/,/g, ""));
    if (Number.isInteger(v) && v >= 20 && v <= 5_000_000) vals.add(v);
  }
  return vals.size === 1 ? [...vals][0] ?? null : null;
}

export function scanLcaClassPartition(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!MIXTURE_CONTEXT_RE.test(norm)) return findings;

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (const tbl of tables) {
    const fullCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    if (!MIXTURE_CONTEXT_RE.test(fullCtx) && !MIXTURE_CONTEXT_RE.test(tbl.wideContext)) {
      continue;
    }

    const hdrs = tbl.headers;
    const isEnumTable =
      hdrs.some((h) => /\b(?:bic|aic|sabic|entropy|log[- ]?l|ll|blrt|vlmr|lmr|avepp|occ)\b/i.test(h)) ||
      /\b(?:class\s+enumeration|model\s+fit|fit\s+(?:indices|statistics)|model\s+selection|trajectory\s+model|latent\s+(?:class|profile)\s+(?:model|solution))\b/i.test(
        tbl.context,
      );

    if (isEnumTable) {
      let tableN = extractTableTotalN(tbl.context);

      const membershipCol = hdrs.findIndex((h) =>
        /\b(?:class|group|profile|trajectory)\s*(?:membership|size|count|proportion|distribution|share|percentage|n\s*\(%?\))|^(?:proportion|proportions|class\s*n\s*\(%?\)|π\s*[jk]?|p\s*[jk]?)\b/i.test(
          h,
        ) && !/\bsmallest|min(?:imum)?\b/i.test(h),
      );
      const smallestCol = hdrs.findIndex((h) =>
        /\b(?:smallest\s+(?:class|profile|group)|min(?:imum)?\s*(?:class|profile|group)\s*(?:size|%|n|prop))\b/i.test(h),
      );
      const classPropCols: Array<{ col: number; k: number; isPct: boolean }> = [];
      for (let c = 1; c < hdrs.length; c++) {
        const h = hdrs[c] ?? "";
        if (/\b(?:avepp|app|posterior|probabilit|occ|bic|aic|entropy)\b/i.test(h) && !/\bproportion|%|percent\b/i.test(h)) {
          continue;
        }
        if (/\b(?:group|class|profile|trajectory)\s*proportion|\b(?:class|group|profile)\s*\d+\s*\(\s*%\s*\)$/i.test(h)) {
          const km = h.match(/(?:class|group|profile|trajectory)\s*(\d{1,2})\b/i);
          if (km?.[1]) {
            classPropCols.push({ col: c, k: Number(km[1]), isPct: /%|percent/i.test(h) || /proportion/i.test(fullCtx) });
          }
        }
      }

      if (membershipCol !== -1) {
        for (const row of tbl.rows) {
          const k = parseEnumerationK(row.cells[0] ?? "");
          if (k === 1) {
            const cp = parsePackedCountPctSeries(row.cells[membershipCol] ?? "");
            if (cp && cp.length === 1 && cp[0] && cp[0].pct.val >= 99.5 && cp[0].n.val >= 20) {
              tableN = cp[0].n.val;
            }
          }
        }
      }

      for (const row of tbl.rows) {
        const k = parseEnumerationK(row.cells[0] ?? "");
        const rowLbl = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;

        if (membershipCol !== -1 && k !== null && k >= 2) {
          const rawCell = row.cells[membershipCol] ?? "";
          const cp = parsePackedCountPctSeries(rawCell);
          if (cp && cp.length === k) {
            const sumN = cp.reduce((acc, x) => acc + x.n.val, 0);
            if (tableN !== null && Math.abs(sumN - tableN) >= Math.max(2, 0.005 * tableN)) {
              const key = `part-sum-n:${tbl.headerIdx}:${k}:${sumN}:${tableN}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-lca-part-n-${findings.length + 1}`,
                  detector: "psych_lca_class_partition",
                  label: `Mixture class counts sum to ${sumN}, contradicting total N = ${tableN} (${rowLbl})`,
                  severity: "CRITICAL",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `K = ${k}: counts [${cp.map((x) => x.n.raw).join(", ")}] sum to ${sumN}`,
                  computed: `Expected ∑ n_k = N = ${tableN} (discrepancy ${sumN - tableN > 0 ? "+" : ""}${sumN - tableN})`,
                  explanation: `In a ${k}-class partition of N = ${tableN} observations, mutually exclusive class counts must sum to exactly ${tableN}. Reported counts sum to ${sumN} (off by ${Math.abs(sumN - tableN)}).`,
                  assumption: "Applies to mutually exclusive modal class counts on the full table sample N.",
                });
              }
            }
            if (tableN !== null) {
              for (let idx = 0; idx < cp.length; idx++) {
                const item = cp[idx];
                if (!item) continue;
                const expPct = (100 * item.n.val) / tableN;
                const tol = Math.max(0.3, item.pct.halfUlp + 0.15);
                if (Math.abs(item.pct.val - expPct) > tol) {
                  const key = `part-item-pct:${tbl.headerIdx}:${k}:${idx}:${item.n.raw}:${item.pct.raw}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `psych-lca-part-pct-${findings.length + 1}`,
                      detector: "psych_lca_class_partition",
                      label: `Mixture class count and percentage contradict total N = ${tableN} (${rowLbl}, Class ${idx + 1})`,
                      severity: "CRITICAL",
                      excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                      reported: `${item.n.raw} (${item.pct.raw}%) out of N = ${tableN}`,
                      computed: `${item.n.raw} / ${tableN} = ${expPct.toFixed(2)}% (vs printed ${item.pct.raw}%)`,
                      explanation: `With total sample N = ${tableN}, a class size of n = ${item.n.raw} corresponds to ${expPct.toFixed(2)}%, contradicting the printed percentage of ${item.pct.raw}%.`,
                      assumption: "Applies when class counts and percentages refer to the same sample size N.",
                    });
                  }
                }
              }
            }
            const sumPct = cp.reduce((acc, x) => acc + x.pct.val, 0);
            const sumTol = Math.max(1.5, cp.reduce((acc, x) => acc + x.pct.halfUlp, 0) + 0.5);
            if (Math.abs(sumPct - 100) > sumTol) {
              const key = `part-sum-pct:${tbl.headerIdx}:${k}:${sumPct.toFixed(2)}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-lca-part-sumpct-${findings.length + 1}`,
                  detector: "psych_lca_class_partition",
                  label: `Mixture class percentages do not sum to 100% (${rowLbl})`,
                  severity: Math.abs(sumPct - 100) > 5 ? "CRITICAL" : "HIGH",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `K = ${k}: [${cp.map((x) => `${x.pct.raw}%`).join(", ")}] → sum = ${sumPct.toFixed(2)}%`,
                  computed: `Expected ∑ π_k = 100.0% (tolerance ±${sumTol.toFixed(2)}%)`,
                  explanation: `Class proportions across all ${k} mutually exclusive latent classes must sum to 100%; printed percentages sum to ${sumPct.toFixed(2)}%.`,
                  assumption: "Applies when all K latent class percentages are listed in the cell.",
                });
              }
            }
          } else {
            const ser = parsePackedSeries(rawCell);
            if (ser && ser.length === k) {
              const allInts = ser.every((v) => Number.isInteger(v.val) && v.val >= 0 && !v.isPercent);
              const rawSum = ser.reduce((acc, v) => acc + v.val, 0);
              const looksLikeCounts =
                allInts &&
                !/%|percent/i.test(hdrs[membershipCol] ?? "") &&
                (rawSum > 105 || /\b(?:count|n\b|size|frequency|frequencies)\b/i.test(hdrs[membershipCol] ?? ""));
              if (looksLikeCounts) {
                if (tableN !== null && Math.abs(rawSum - tableN) >= Math.max(2, 0.005 * tableN)) {
                  const key = `part-packed-cnt:${tbl.headerIdx}:${k}:${rawSum}:${tableN}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `psych-lca-part-n-${findings.length + 1}`,
                      detector: "psych_lca_class_partition",
                      label: `Mixture class counts sum to ${rawSum}, contradicting total N = ${tableN} (${rowLbl})`,
                      severity: "CRITICAL",
                      excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                      reported: `K = ${k}: counts [${ser.map((v) => v.raw).join(", ")}] sum to ${rawSum}`,
                      computed: `Expected ∑ n_k = N = ${tableN} (discrepancy ${rawSum - tableN > 0 ? "+" : ""}${rawSum - tableN})`,
                      explanation: `In a ${k}-class partition of N = ${tableN} observations, mutually exclusive class counts must sum to ${tableN}; printed counts sum to ${rawSum}.`,
                      assumption: "Applies to mutually exclusive modal class counts on the table's total sample size N.",
                    });
                  }
                }
              } else {
                const allPropScale =
                  ser.every((v) => v.val >= 0 && v.val <= 1.005 && !v.isPercent) &&
                  rawSum <= 1.5;
                const isPct = allPropScale
                  ? false
                  : /%|percent/i.test(hdrs[membershipCol] ?? "") ||
                    ser.some((v) => v.isPercent) ||
                    ser.some((v) => v.val > 1.005);
                const target = isPct ? 100 : 1;
                const tol = Math.max(isPct ? 1.5 : 0.015, ser.reduce((acc, v) => acc + v.halfUlp, 0) + (isPct ? 0.5 : 0.005));
                if (Math.abs(rawSum - target) > tol) {
                  const key = `part-packed-sum:${tbl.headerIdx}:${k}:${rawSum.toFixed(2)}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `psych-lca-part-sumpct-${findings.length + 1}`,
                      detector: "psych_lca_class_partition",
                      label: `Mixture class proportions do not sum to ${isPct ? "100%" : "1.00"} (${rowLbl})`,
                      severity: Math.abs(rawSum - target) > (isPct ? 5 : 0.05) ? "CRITICAL" : "HIGH",
                      excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                      reported: `K = ${k}: [${ser.map((v) => v.raw).join(", ")}] → sum = ${rawSum.toFixed(2)}${isPct ? "%" : ""}`,
                      computed: `Expected ∑ π_k = ${isPct ? "100.0%" : "1.00"} (tolerance ±${tol.toFixed(2)})`,
                      explanation: `The ${k} reported class proportions sum to ${rawSum.toFixed(2)}${isPct ? "%" : ""} instead of ${isPct ? "100%" : "1.00"} (off by ${Math.abs(rawSum - target).toFixed(2)}).`,
                      assumption: "Applies when all K latent class proportions/percentages are reported in the column.",
                    });
                  }
                }
              }
            }
          }
        }

        if (membershipCol !== -1) {
          for (let c = 1; c < hdrs.length; c++) {
            const h = hdrs[c] ?? "";
            if (!/^(?:π\s*[jk]?|p\s*[jk]?)\s*\(\s*%\s*\)$/i.test(h.trim())) continue;
            const ser = parsePackedSeries(row.cells[c] ?? "");
            if (!ser || ser.length < 2) continue;
            const sum = ser.reduce((acc, v) => acc + v.val, 0);
            if (sum > 105 && (k === null || ser.length <= k)) {
              const key = `part-pi-overflow:${tbl.headerIdx}:${rowLbl}:${c}:${sum.toFixed(1)}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-lca-part-sumpct-${findings.length + 1}`,
                  detector: "psych_lca_class_partition",
                  label: `Mixture class share column ${h.trim()} exceeds 100% (${rowLbl})`,
                  severity: "CRITICAL",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `${h.trim()} = [${ser.map((v) => v.raw).join(", ")}] → sum = ${sum.toFixed(2)}%`,
                  computed: "∑ π_k ≤ 100.0% (and equals 100% when all K groups are listed)",
                  explanation: `Class membership shares in column ${h.trim()} sum to ${sum.toFixed(2)}% (> 100%), which is impossible for mutually exclusive trajectory groups (often indicating AvePP values pasted into the class-proportion column).`,
                  assumption: "Applies to mutually exclusive trajectory/class membership percentage columns.",
                });
              }
            }
          }
        }

        if (classPropCols.length >= 2 && k !== null && k >= 2 && k <= classPropCols.length) {
          const vals: NumVal[] = [];
          let valid = true;
          for (let j = 0; j < k; j++) {
            const cc = classPropCols[j];
            if (!cc) {
              valid = false;
              break;
            }
            const v = parseNum(row.cells[cc.col] ?? "");
            if (!v) {
              valid = false;
              break;
            }
            vals.push(v);
          }
          if (valid && vals.length === k) {
            const allInts = vals.every((v) => Number.isInteger(v.val) && v.val >= 0 && !v.isPercent);
            const rawSum = vals.reduce((acc, v) => acc + v.val, 0);
            const looksLikeAvepp = vals.every((v) => v.val >= 0.55 && v.val <= 1.0 && !v.isPercent);
            const looksLikeCounts = allInts && rawSum > 105;
            if (!looksLikeAvepp && !looksLikeCounts) {
              const allPropScale =
                vals.every((v) => v.val >= 0 && v.val <= 1.005 && !v.isPercent) && rawSum <= 1.5;
              const isPct = allPropScale ? false : vals.some((v) => v.isPercent || v.val > 1.005);
              const target = isPct ? 100 : 1;
              const tol = Math.max(isPct ? 1.5 : 0.015, vals.reduce((acc, v) => acc + v.halfUlp, 0) + (isPct ? 0.5 : 0.005));
              if (Math.abs(rawSum - target) > tol) {
                const key = `part-cols-sum:${tbl.headerIdx}:${k}:${rawSum.toFixed(2)}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `psych-lca-part-sumpct-${findings.length + 1}`,
                    detector: "psych_lca_class_partition",
                    label: `Mixture class proportions across columns do not sum to ${isPct ? "100%" : "1.00"} (${rowLbl})`,
                    severity: Math.abs(rawSum - target) > (isPct ? 5 : 0.05) ? "CRITICAL" : "HIGH",
                    excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                    reported: `K = ${k}: [${vals.map((v) => v.raw).join(", ")}] → sum = ${rawSum.toFixed(2)}${isPct ? "%" : ""}`,
                    computed: `Expected ∑ π_k = ${isPct ? "100.0%" : "1.00"} (tolerance ±${tol.toFixed(2)})`,
                    explanation: `Across the ${k} active class-proportion columns for the ${k}-class model, shares sum to ${rawSum.toFixed(2)}${isPct ? "%" : ""} instead of ${isPct ? "100%" : "1.00"}.`,
                    assumption: "Applies to class-enumeration tables listing all K class proportions across columns.",
                  });
                }
              }
            }
          }
        }

        if (smallestCol !== -1 && tableN !== null) {
          const cp = parsePackedCountPctSeries(row.cells[smallestCol] ?? "");
          if (cp && cp.length === 1 && cp[0]) {
            const item = cp[0];
            const expPct = (100 * item.n.val) / tableN;
            const tol = Math.max(0.4, item.pct.halfUlp + 0.2);
            if (Math.abs(item.pct.val - expPct) > tol) {
              const key = `part-smallest-npct:${tbl.headerIdx}:${rowLbl}:${item.n.raw}:${item.pct.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-lca-part-smallest-${findings.length + 1}`,
                  detector: "psych_lca_class_partition",
                  label: `Smallest-class n (%) contradicts total N = ${tableN} (${rowLbl})`,
                  severity: "HIGH",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `Smallest class = ${item.n.raw} (${item.pct.raw}%) out of N = ${tableN}`,
                  computed: `${item.n.raw} / ${tableN} = ${expPct.toFixed(2)}%`,
                  explanation: `With table sample size N = ${tableN}, a smallest class of n = ${item.n.raw} equals ${expPct.toFixed(2)}%, contradicting printed ${item.pct.raw}%.`,
                  assumption: "Applies when the smallest-class n (%) column is computed on the table's total sample size N.",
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

const COV_VARIANT_RE =
  /\b(?:eee|eei|eii|vee|vei|vvi|vvv|evi|evv|vev|model\s*[1-6]|equal\s+var|varying\s+var|unconstrained\s+var|free\s+var|free\s+cov|class[- ]?varying|homoscedastic|heteroscedastic|polynomial|quadratic|cubic|linear|order)\b/i;

export function scanLcaEntropyDf(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!MIXTURE_CONTEXT_RE.test(norm)) return findings;

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (const tbl of tables) {
    const fullCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    if (!MIXTURE_CONTEXT_RE.test(fullCtx) && !MIXTURE_CONTEXT_RE.test(tbl.wideContext)) {
      continue;
    }

    const hdrs = tbl.headers;
    const semAdvMatchesAicBicEnt =
      hdrs.some((h) => /^aic$/i.test(h)) ||
      hdrs.some((h) => /^bic$/i.test(h)) ||
      hdrs.some((h) => /^entropy$/i.test(h));
    const semAdvMatchesExactEnt = hdrs.some((h) => /^entropy$/i.test(h));
    const semAdvMatchesExactLl = hdrs.some((h) =>
      /^(?:ll|log[- ]?l(?:ik(?:elihood)?)?|lnl|log\s*lik)$/i.test(h),
    );

    const entCol = hdrs.findIndex((h) =>
      /^(?:relative\s+entropy|classification\s+entropy|entropy(?:\s*\([^)]*\))?|e\s*_?\s*k)$/i.test(h),
    );
    const smallestCol = hdrs.findIndex((h) =>
      /\b(?:smallest\s+(?:class|profile|group)|min(?:imum)?\s*(?:class|profile|group)\s*(?:size|%|prop|n))\b/i.test(h),
    );
    const llCol = hdrs.findIndex((h) =>
      /^(?:h0\s*)?(?:ll|log[- ]?l(?:ik(?:elihood)?)?|lnl|log\s*lik|-?2\s*(?:ll|log[- ]?l(?:ik)?)|deviance)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const parCol = hdrs.findIndex((h) =>
      /^(?:p|k|npar|params?|#?\s*(?:free\s+)?param(?:eter)?s?|free\s+par(?:am(?:eter)?s?)?|n\s*par)$/i.test(h),
    );
    const orderCol = hdrs.findIndex((h) => /\b(?:order|shape|polynomial|structure|variance|covariance)\b/i.test(h));

    const isDevianceCol = llCol !== -1 && /^-?2\s*(?:ll|log)|deviance/i.test(hdrs[llCol] ?? "");
    const hasCovVariantRows =
      orderCol !== -1 ||
      COV_VARIANT_RE.test(tbl.context) ||
      tbl.rows.some((r) => COV_VARIANT_RE.test(r.cells[0] ?? ""));
    const tableN = extractTableTotalN(tbl.context);

    const ladderRows: Array<{
      k: number;
      label: string;
      ll: NumVal | null;
      p: number | null;
      line: string;
    }> = [];

    for (const row of tbl.rows) {
      const lbl = row.cells[0] ?? "";
      const k = parseEnumerationK(lbl);

      if (entCol !== -1 && !semAdvMatchesExactEnt) {
        const ent = parseLeadingNum(row.cells[entCol] ?? "");
        if (ent && !ent.isPercent && (ent.val > 1.005 || ent.val < -0.005)) {
          const key = `lca-ent-tbl:${tbl.headerIdx}:${ent.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-lca-ent-${findings.length + 1}`,
              detector: "psych_lca_entropy_df",
              label: `Impossible mixture classification entropy outside [0, 1] (${lbl || "Row"})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `Entropy = ${ent.raw}`,
              computed: "0 ≤ Relative Entropy ≤ 1",
              explanation: `Normalized classification entropy (Muthén / Ramaswamy E_k) is mathematically bounded in [0, 1]; reported ${ent.raw} is impossible.`,
              assumption: "Applies to normalized relative classification entropy in mixture modeling.",
            });
          }
        }
      }

      if (smallestCol !== -1 && k !== null && k >= 2) {
        const rawSmallest = row.cells[smallestCol] ?? "";
        const cp = parsePackedCountPctSeries(rawSmallest);
        let pctVal: NumVal | null = null;
        if (cp && cp.length === 1 && cp[0]) {
          pctVal = cp[0].pct;
        } else {
          const nVal = parseLeadingNum(rawSmallest);
          if (nVal) {
            const isPctHdr = /%|percent|prop/i.test(hdrs[smallestCol] ?? "") || nVal.isPercent;
            if (isPctHdr) {
              pctVal = nVal.val <= 1.005 && !nVal.isPercent && !/%|percent/i.test(hdrs[smallestCol] ?? "")
                ? { ...nVal, val: nVal.val * 100, halfUlp: nVal.halfUlp * 100, isPercent: true }
                : nVal;
            } else if (tableN !== null && Number.isInteger(nVal.val) && nVal.val > 0 && nVal.val <= tableN) {
              const pct = (100 * nVal.val) / tableN;
              pctVal = { val: pct, raw: `${pct.toFixed(1)}% (n=${nVal.raw}/${tableN})`, decimals: 1, halfUlp: 0.05, isPercent: true };
            }
          }
        }

        if (pctVal) {
          const maxPossible = 100 / k;
          const tol = Math.max(0.5, pctVal.halfUlp + 0.25);
          if (pctVal.val > maxPossible + tol || pctVal.val < 0) {
            const key = `lca-pigeonhole:${tbl.headerIdx}:${k}:${pctVal.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-lca-pigeonhole-${findings.length + 1}`,
                detector: "psych_lca_entropy_df",
                label: `Impossible smallest-class share exceeds pigeonhole ceiling 100%/${k} = ${maxPossible.toFixed(1)}% (${lbl})`,
                severity: "CRITICAL",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `K = ${k} classes, smallest class = ${pctVal.raw}${pctVal.raw.includes("%") ? "" : "%"}`,
                computed: `By pigeonhole principle, smallest class ≤ 100% / ${k} = ${maxPossible.toFixed(2)}%`,
                explanation: `In any ${k}-class partition summing to 100%, the smallest class cannot exceed 100% / ${k} = ${maxPossible.toFixed(2)}% (since ${k} × ${pctVal.val.toFixed(2)}% = ${(k * pctVal.val).toFixed(1)}% > 100%).`,
                assumption: "Applies to mutually exclusive K-class mixture partitions.",
              });
            }
          }
        }
      }

      if (k !== null) {
        const ll = llCol !== -1 ? parseLeadingNum(row.cells[llCol] ?? "") : null;
        const pCell = parCol !== -1 ? parseLeadingNum(row.cells[parCol] ?? "") : null;
        const p = pCell && Number.isInteger(pCell.val) && pCell.val > 0 && pCell.val <= 5000 ? pCell.val : null;
        if (ll || p !== null) {
          ladderRows.push({ k, label: lbl, ll, p, line: row.line });
        }
      }
    }

    if (!hasCovVariantRows && ladderRows.length >= 2) {
      const kSet = new Set(ladderRows.map((r) => r.k));
      if (kSet.size === ladderRows.length) {
        for (let idx = 1; idx < ladderRows.length; idx++) {
          const prev = ladderRows[idx - 1];
          const cur = ladderRows[idx];
          if (!prev || !cur || cur.k !== prev.k + 1) continue;

          if (prev.p !== null && cur.p !== null && cur.p <= prev.p) {
            const key = `lca-p-noninc:${tbl.headerIdx}:${prev.k}:${cur.k}:${prev.p}:${cur.p}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-lca-df-${findings.length + 1}`,
                detector: "psych_lca_entropy_df",
                label: `Mixture free parameters failed to increase from ${prev.k}-class to ${cur.k}-class model`,
                severity: "HIGH",
                excerpt: `${prev.label} (p=${prev.p}) -> ${cur.label} (p=${cur.p})`,
                reported: `K=${prev.k}: p = ${prev.p}; K=${cur.k}: p = ${cur.p}`,
                computed: `Nested same-structure K → K+1 requires p_{K+1} > p_K`,
                explanation: `Adding a latent class under the same variance/covariance parameterization strictly adds class-specific parameters plus a class weight, so free parameters must strictly increase from K = ${prev.k} (p = ${prev.p}) to K = ${cur.k} (reported p = ${cur.p}).`,
                assumption: "Applies to nested K → K+1 class-enumeration ladders sharing the same parameterization.",
              });
            }
          }

          if (prev.ll && cur.ll && prev.p !== null && cur.p !== null && cur.p > prev.p) {
            if (isDevianceCol && prev.ll.val > 0 && cur.ll.val > 0) {
              const tol = prev.ll.halfUlp + cur.ll.halfUlp + 1.5;
              if (cur.ll.val > prev.ll.val + tol) {
                const key = `lca-dev-inc:${tbl.headerIdx}:${prev.k}:${cur.k}:${prev.ll.raw}:${cur.ll.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `psych-lca-ll-${findings.length + 1}`,
                    detector: "psych_lca_entropy_df",
                    label: `Mixture deviance (−2LL) increased from ${prev.k}-class to ${cur.k}-class model`,
                    severity: "HIGH",
                    excerpt: `${prev.label} (−2LL=${prev.ll.raw}, p=${prev.p}) -> ${cur.label} (−2LL=${cur.ll.raw}, p=${cur.p})`,
                    reported: `K=${prev.k}: −2LL = ${prev.ll.raw} (p=${prev.p}); K=${cur.k}: −2LL = ${cur.ll.raw} (p=${cur.p})`,
                    computed: `−2LL(K=${cur.k}) ≤ −2LL(K=${prev.k}) whenever p_{K+1} > p_K`,
                    explanation: `Because the ${prev.k}-class model (p = ${prev.p}) is nested inside the ${cur.k}-class model (p = ${cur.p}), global deviance (−2LL) cannot increase (${prev.ll.raw} → ${cur.ll.raw}); this indicates a local maximum or transcription error.`,
                    assumption: "Applies to nested class-enumeration models under identical variance/covariance parameterization.",
                  });
                }
              }
            } else if (
              !isDevianceCol &&
              prev.ll.val < 0 &&
              cur.ll.val < 0 &&
              !(semAdvMatchesAicBicEnt && semAdvMatchesExactLl)
            ) {
              const tol = prev.ll.halfUlp + cur.ll.halfUlp + 1.5;
              if (cur.ll.val < prev.ll.val - tol) {
                const key = `lca-ll-drop:${tbl.headerIdx}:${prev.k}:${cur.k}:${prev.ll.raw}:${cur.ll.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `psych-lca-ll-${findings.length + 1}`,
                    detector: "psych_lca_entropy_df",
                    label: `Mixture log-likelihood decreased from ${prev.k}-class to ${cur.k}-class model despite more free parameters`,
                    severity: "HIGH",
                    excerpt: `${prev.label} (LL=${prev.ll.raw}, p=${prev.p}) -> ${cur.label} (LL=${cur.ll.raw}, p=${cur.p})`,
                    reported: `K=${prev.k}: LL = ${prev.ll.raw} (p=${prev.p}); K=${cur.k}: LL = ${cur.ll.raw} (p=${cur.p})`,
                    computed: `LL(K=${cur.k}) ≥ LL(K=${prev.k}) whenever p_{K+1} > p_K`,
                    explanation: `Adding a latent class increased free parameters from ${prev.p} to ${cur.p}, nesting K = ${prev.k} inside K = ${cur.k}; global log-likelihood cannot drop from ${prev.ll.raw} to ${cur.ll.raw}.`,
                    assumption: "Applies to nested class-enumeration models under identical variance/covariance parameterization.",
                  });
                }
              }
            }
          }
        }
      }
    }
  }

  const proseEntRe =
    /\b(?:classification\s+|relative\s+)?entropy\s*(?:=|of|was|:)\s*(-?\d+(?:\.\d+)?)(?!\s*%)/gi;
  for (const m of norm.matchAll(proseEntRe)) {
    const raw = m[1];
    if (!raw) continue;
    const idx = m.index ?? 0;
    const win = norm.slice(Math.max(0, idx - 180), Math.min(norm.length, idx + m[0].length + 140));
    if (!MIXTURE_CONTEXT_RE.test(win)) continue;
    if (/\b(?:shannon|information\s+entropy|cross[- ]?entropy|spectral\s+entropy|sample\s+entropy|approximate\s+entropy|bits?|nats?|permut(?:ation)?\s+entropy|renyi|tsallis|differential\s+entropy)\b/i.test(win)) {
      continue;
    }
    const val = Number(raw);
    if (!Number.isFinite(val)) continue;
    if (val > 1.005 || val < -0.005) {
      const key = `prose-ent:${raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-lca-ent-prose-${findings.length + 1}`,
          detector: "psych_lca_entropy_df",
          label: "Impossible mixture classification entropy outside [0, 1] in prose",
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: `Entropy = ${raw}`,
          computed: "0 ≤ Relative Entropy ≤ 1",
          explanation: `Relative classification entropy in latent class / latent profile / GBTM models is mathematically bounded in [0, 1]; reported Entropy = ${raw} is impossible.`,
          assumption: "Applies to normalized relative classification entropy (Muthén / Mplus / tidyLPA convention).",
        });
      }
    }
  }

  return findings;
}

export function scanPsychometricsWave15Mixture(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanLcaAveppMatrix(text),
    ...scanGbtmOccReplay(text),
    ...scanLcaClassPartition(text),
    ...scanLcaEntropyDf(text),
  ];
}
