import type { AdvancedFinding } from "./advanced";
import { pFromZ } from "./statcheck";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

interface ParsedP {
  val: number;
  raw: string;
  op: "=" | "<" | ">" | "<=" | ">=";
  decimals: number;
  halfUlp: number;
}

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f\u2007]/g, " ")
    .replace(/[\u2010\u2011]/g, "-");
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function parseNum(raw: string): NumVal | null {
  let trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  if (/^-?0,\d+(?:\s*%?)?(?:\s*[*†‡a-c]+)?$/.test(trimmed)) {
    trimmed = trimmed.replace(",", ".");
  } else if (/^-?\d{1,3},\d{1,2}(?:\s*%?)?(?:\s*[*†‡a-c]+)?$/.test(trimmed)) {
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
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡]+)?\s*[[(]/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function parsePVal(raw: string): ParsedP | null {
  let trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/\s*[*†‡a-c]+$/i, "")
    .trim();
  if (!trimmed) return null;
  let op: ParsedP["op"] = "=";
  const opM = trimmed.match(/^(<=|>=|≤|≥|<|>)\s*(.+)$/);
  if (opM?.[1] && opM[2]) {
    if (opM[1] === "≤") op = "<=";
    else if (opM[1] === "≥") op = ">=";
    else op = opM[1] as ParsedP["op"];
    trimmed = opM[2].trim();
  }
  if (/^0,\d+$/.test(trimmed)) trimmed = trimmed.replace(",", ".");
  if (!/^(?:0?\.\d+|1(?:\.0+)?|0)$/.test(trimmed)) return null;
  const val = Number(trimmed);
  if (!Number.isFinite(val) || val < 0 || val > 1) return null;
  const dot = trimmed.indexOf(".");
  const decimals = dot === -1 ? 0 : trimmed.length - dot - 1;
  return {
    val,
    raw: raw.trim(),
    op,
    decimals,
    halfUlp: 0.5 * Math.pow(10, -decimals),
  };
}

function intervalProduct(
  aLo: number,
  aHi: number,
  bLo: number,
  bHi: number,
): [number, number] {
  const p1 = aLo * bLo;
  const p2 = aLo * bHi;
  const p3 = aHi * bLo;
  const p4 = aHi * bHi;
  return [Math.min(p1, p2, p3, p4), Math.max(p1, p2, p3, p4)];
}

function normPathNode(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/^(?:path|ind(?:irect)?|in|h)\s*\d+\s*[:.)\-–—]?\s*/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function splitArrowChain(raw: string): string[] | null {
  if (!/(?:→|⇒|->|—>|–>)/.test(raw)) return null;
  const cleaned = raw.replace(/^(?:path|ind(?:irect)?|in|m|h)\s*\d*\s*[:.)\-–—]\s*/i, "");
  const parts = cleaned
    .split(/\s*(?:→|⇒|->|—>|–>)\s*/)
    .map((p) => normPathNode(p))
    .filter((p) => p.length > 0);
  return parts.length >= 2 ? parts : null;
}

function sameNode(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const ta = a.split(" ").filter((w) => w.length > 1);
  const tb = b.split(" ").filter((w) => w.length > 1);
  if (ta.length === 0 || tb.length === 0) return false;
  const shared = ta.filter((w) => tb.includes(w)).length;
  return shared / Math.min(ta.length, tb.length) >= 0.75;
}

export function computeSobelSe(a: number, seA: number, b: number, seB: number): number {
  if (
    !Number.isFinite(a) ||
    !Number.isFinite(seA) ||
    !Number.isFinite(b) ||
    !Number.isFinite(seB) ||
    seA <= 0 ||
    seB <= 0
  ) {
    return Number.NaN;
  }
  return Math.sqrt(b * b * seA * seA + a * a * seB * seB);
}

export function computeAroianSe(a: number, seA: number, b: number, seB: number): number {
  if (
    !Number.isFinite(a) ||
    !Number.isFinite(seA) ||
    !Number.isFinite(b) ||
    !Number.isFinite(seB) ||
    seA <= 0 ||
    seB <= 0
  ) {
    return Number.NaN;
  }
  return Math.sqrt(b * b * seA * seA + a * a * seB * seB + seA * seA * seB * seB);
}

export function computeGoodmanSe(a: number, seA: number, b: number, seB: number): number {
  if (
    !Number.isFinite(a) ||
    !Number.isFinite(seA) ||
    !Number.isFinite(b) ||
    !Number.isFinite(seB) ||
    seA <= 0 ||
    seB <= 0
  ) {
    return Number.NaN;
  }
  return Math.sqrt(Math.max(0, b * b * seA * seA + a * a * seB * seB - seA * seA * seB * seB));
}

export function computeSobelZ(a: number, seA: number, b: number, seB: number): {
  sobelZ: number;
  aroianZ: number;
  goodmanZ: number;
  sobelSe: number;
  aroianSe: number;
  goodmanSe: number;
} {
  const sobelSe = computeSobelSe(a, seA, b, seB);
  const aroianSe = computeAroianSe(a, seA, b, seB);
  const goodmanSe = computeGoodmanSe(a, seA, b, seB);
  const prod = a * b;
  return {
    sobelZ: sobelSe > 0 ? prod / sobelSe : Number.NaN,
    aroianZ: aroianSe > 0 ? prod / aroianSe : Number.NaN,
    goodmanZ: goodmanSe > 0 ? prod / goodmanSe : Number.NaN,
    sobelSe,
    aroianSe,
    goodmanSe,
  };
}

const NONLINEAR_MEDIATION_RE =
  /\b(?:logistic|logit|probit|poisson|negative\s+binomial|cox\s+(?:regression|proportional|model)|odds\s+ratio|hazard\s+ratio|risk\s+ratio|relative\s+risk|\bOR\b|\baOR\b|\bHR\b|\bRR\b|binary\s+(?:outcome|dependent|mediator)|dichotomous\s+(?:outcome|dependent|mediator)|ordinal\s+(?:outcome|regression|logistic)|multilevel\s+mediation|two[- ]?level|three[- ]?level|\bHLM\b|\bKHB\b|counterfactual|natural\s+(?:direct|indirect)\s+effect|controlled\s+direct\s+effect|exposure[- ]mediator\s+interaction|survival\s+(?:analysis|model))\b/i;

const CONTRAST_ROW_RE =
  /\b(?:contrast|comparison|compare|diff(?:erence)?|vs\.?|c\s*\d+|ind\s*\d+\s*(?:minus|vs\.?|−|–|-)\s*ind\s*\d+|path\s*\d+\s*(?:minus|vs\.?|−|–|-)\s*path\s*\d+|m\s*\d+\s*(?:minus|vs\.?|−|–|-)\s*m\s*\d+)\b|\(\s*c\s*\d+\s*\)/i;

const NON_SPECIFIC_ROW_RE =
  /\b(?:path\s*[abc]\b|sobel|aroian|goodman|ratio\s+of\s+indirect|proportion\s+mediated|mediation\s+proportion|percentage\s+mediated|model\s+r\s*2|r\s*2\b|r²|constant|intercept|index\s+of\s+moderated|conditional\s+indirect|aggregate\s+effect|total\s+prediction|direct\s+prediction)\b/i;

const SUBTOTAL_ROW_RE =
  /\b(?:simple\s+indirect|parallel\s+indirect|serial\s+indirect|chain\s+indirect|total\s+simple|total\s+serial|subtotal|sub-total|specific\s+indirect\s+total)\b/i;

interface MedSummaryRow {
  kind: "total" | "direct" | "total_indirect" | "specific" | "other";
  label: string;
  effs: Array<NumVal | null>;
  pct: NumVal | null;
  pctIsProp: boolean;
  line: string;
}

function countArrows(s: string): number {
  return (s.match(/(?:→|⇒|->|—>|–>)/g) ?? []).length;
}

function classifyMedRow(cell0: string, label: string): MedSummaryRow["kind"] {
  const c0 = cell0.trim();
  const clean = label.trim();
  if (!clean) return "other";
  if (CONTRAST_ROW_RE.test(clean)) return "other";
  if (/\b(?:total\s+indirect|sum\s+of\s+indirect|overall\s+indirect|total\s+mediation\s+effect)\b/i.test(clean)) {
    return "total_indirect";
  }
  if (
    /^(?:total\s+effect|total\s+prediction|aggregate\s+effect|overall\s+effect|total(?:\s*\(\s*c\s*\))?)(?:\s*[:(\-–—|].*)?$/i.test(
      c0 || clean,
    ) ||
    /\b(?:total\s+effect|path\s*c\s*\(\s*total|aggregate\s+effect|total\s+prediction)\b/i.test(c0 || clean)
  ) {
    if (!/\btotal\s+indirect\b/i.test(c0 || clean)) return "total";
  }
  if (
    /^(?:direct\s+effect|direct\s+prediction|direct(?:\s*\(\s*c['′]?\s*\))?)(?:\s*[:(\-–—|].*)?$/i.test(
      c0 || clean,
    ) ||
    /\b(?:direct\s+effect|direct\s+prediction|path\s*c['′]\b|\(c['′]\))\b/i.test(clean)
  ) {
    if (!/\bindirect\b/i.test(c0 || clean)) return "direct";
  }
  if (/\btotal\s+mediat(?:ing|ion)\s+effect\b/i.test(clean)) {
    return "total_indirect";
  }
  if (NON_SPECIFIC_ROW_RE.test(clean) || SUBTOTAL_ROW_RE.test(clean)) return "other";

  if (
    /\b(?:specific\s+indirect|indirect\s+effect\s*\d+|ind(?:irect)?\s*\d+|in\s*\d+|path\s*\d+|mediat(?:ing|ion)\s+path\s*\d+)\b/i.test(
      clean,
    )
  ) {
    return "specific";
  }

  const arrows = countArrows(clean);
  if (arrows === 1) return "other";

  if (
    /^(?:indirect\s+effect(?:s)?)(?:\s*\(\s*(?:total|overall|all|sum|a\s*[×x*·]\s*b|ab|clpm|total,\s*clpm)\s*\))?$/i.test(
      clean,
    )
  ) {
    return "total_indirect";
  }
  if (/^indirect\s+effect\s*\([^)]+\)/i.test(clean)) {
    return "specific";
  }
  if (arrows >= 2) return "specific";
  if (
    /\b(?:via\b|through\b)\b/i.test(clean) ||
    /^[-•–—]\s*[A-Za-z]/.test(clean) ||
    /^m\s*\d+\b/i.test(clean)
  ) {
    return "specific";
  }
  return "other";
}

export function scanParallelMediationSum(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/indirect\s+effect|total\s+indirect|mediat/i.test(norm)) return findings;
  const docIsNonlinear =
    /\b(?:logistic\s+regression|binary\s+logistic|multinomial\s+logistic|ordinal\s+logistic|binary\s+(?:outcome|dependent)|dichotomous\s+(?:outcome|dependent)|cox\s+proportional|poisson\s+regression|multilevel\s+mediation|\bKHB\b)\b/i.test(
      norm,
    );

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;

    const effCols: number[] = [];
    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      if (
        /^(?:effect(?:\s+size|\s+value)?|est(?:imate)?|point\s+est(?:imate)?|b|β(?:\s*ind)?|beta|std\.?\s*(?:est(?:imate)?|coeff(?:icient)?|β)|unstd\.?\s*(?:est(?:imate)?|b)|coeff(?:icient)?|value|indirect\s+effect|standardized\s+effect|unstandardized\s+effect)(?:\s*\([^)]*\))?$/i.test(
          h,
        ) &&
        !/type|path|ratio|%|prop|se|err|ci|ll|ul/i.test(h)
      ) {
        effCols.push(c);
      }
    }
    if (effCols.length === 0) continue;

    const pctCol = hdr.findIndex((h) =>
      /(?:relative\s+(?:mediat(?:ing|ion)\s+|intermediary\s+)?effect|proportion\s*(?:mediated|of\s+total(?:\s+effect)?)?|effect\s*(?:ratio|proportion|percentage|%)|%\s*of\s*total|percentage(?:\s+of\s+(?:total|effect))?|ratio\s+of\s+indirect|mediat(?:ing|ion)\s+(?:ratio|proportion|percentage|%)|p[_\s]*m\b|contribution(?:\s*\(%\))?)/i.test(
        h,
      ),
    );
    const pctHdrIsPercent = pctCol >= 0 && /%|percent/i.test(hdr[pctCol] ?? "");

    const firstEffCol = effCols[0] ?? 1;
    const labelCols: number[] = [];
    for (let c = 0; c < Math.min(firstEffCol, 2); c++) {
      labelCols.push(c);
    }
    if (labelCols.length === 0) continue;

    let startR = i + 1;
    const subLine = lines[startR] ?? "";
    if (
      subLine.includes("\t") &&
      /\b(?:llci|ulci|llcl|ulcl|lower|upper|ll|ul)\b/i.test(subLine) &&
      !parseNum(subLine.split("\t")[firstEffCol] ?? "")
    ) {
      startR++;
    }

    const hasGroupCol = firstEffCol >= 2;
    const rawRows: MedSummaryRow[] = [];
    let endR = startR;
    let sawEmptyCol0 = false;
    let currentGroup = "";
    for (let r = startR; r < Math.min(lines.length, startR + 55); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      endR = r;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const c0 = cells[0] ?? "";
      const c1 = cells[1] ?? "";
      const effs = effCols.map((c) => parseLeadingNum(cells[c] ?? ""));
      const label = labelCols
        .map((c) => cells[c] ?? "")
        .filter(Boolean)
        .join(" | ");
      if (effs.every((e) => e === null)) {
        const isSectionDivider =
          /\b(?:panel\s+[a-z0-9]|model\s+\d|outcome\b|predictor\b|contrast|comparison|boot\s*se|llci|ulci)\b/i.test(
            rl,
          ) ||
          (/\beffect\b/i.test(cells[firstEffCol] ?? "") && /\b(?:se|ci|ll|ul)\b/i.test(rl));
        if (isSectionDivider) {
          rawRows.push({
            kind: "other",
            label: "__RESET__",
            effs: [],
            pct: null,
            pctIsProp: false,
            line: rl,
          });
        }
        continue;
      }
      if (hasGroupCol) {
        if (c0 === "") {
          sawEmptyCol0 = true;
        } else if (
          sawEmptyCol0 &&
          c0 !== currentGroup &&
          c1 !== "" &&
          !/^(?:total|direct|indirect|specific|ind\d|path|c\d)/i.test(c0)
        ) {
          rawRows.push({
            kind: "other",
            label: "__RESET__",
            effs: [],
            pct: null,
            pctIsProp: false,
            line: rl,
          });
        }
        if (c0 !== "") currentGroup = c0;
      }

      const primaryLabel = hasGroupCol && c1 !== "" && !/^(?:total|direct|indirect|specific)/i.test(c0) ? c1 : c0;
      let kind = classifyMedRow(primaryLabel, label);
      if (
        kind === "other" &&
        !CONTRAST_ROW_RE.test(label) &&
        !SUBTOTAL_ROW_RE.test(label) &&
        !NON_SPECIFIC_ROW_RE.test(label) &&
        countArrows(label) !== 1
      ) {
        const prevRow = rawRows[rawRows.length - 1];
        if (
          prevRow &&
          prevRow.label !== "__RESET__" &&
          (prevRow.kind === "total_indirect" || prevRow.kind === "specific") &&
          primaryLabel.length > 0 &&
          !/\b(?:total|direct|aggregate|note|r2|f\b|index|moderated|conditional)\b/i.test(label)
        ) {
          kind = "specific";
        }
      }
      const pctCellRaw = pctCol >= 0 ? (cells[pctCol] ?? "") : "";
      const pctNum = pctCellRaw ? parseLeadingNum(pctCellRaw) : null;
      const pctIsProp = Boolean(
        pctNum && !pctNum.isPercent && !pctHdrIsPercent && Math.abs(pctNum.val) <= 1.05,
      );
      rawRows.push({ kind, label, effs, pct: pctNum, pctIsProp, line: rl });
    }

    if (rawRows.length < 3) continue;

    const tblCtx = lines
      .slice(Math.max(0, i - 5), Math.min(lines.length, endR + 8))
      .join(" ");
    if (NONLINEAR_MEDIATION_RE.test(tblCtx)) continue;
    if (/\b(?:only\s+significant|selected\s+indirect|significant\s+paths\s+only|omitted\s+non-?significant|non-?significant\s+paths?\s+(?:are|were)\s+not\s+shown)\b/i.test(tblCtx)) {
      continue;
    }

    const blocks: MedSummaryRow[][] = [];
    let current: MedSummaryRow[] = [];
    for (const row of rawRows) {
      if (row.label === "__RESET__") {
        if (current.length > 0) blocks.push(current);
        current = [];
        continue;
      }
      if (
        (row.kind === "total" || row.kind === "direct" || row.kind === "total_indirect") &&
        current.some((x) => x.kind === row.kind)
      ) {
        blocks.push(current);
        current = [];
      }
      current.push(row);
    }
    if (current.length > 0) blocks.push(current);

    for (const block of blocks) {
      const hasExplicitTotalIndirect = block.some(
        (r) => r.kind === "total_indirect" && /\btotal\s+indirect\b/i.test(r.label),
      );
      if (hasExplicitTotalIndirect) {
        for (const r of block) {
          if (
            r.kind === "total_indirect" &&
            /\btotal\s+mediat(?:ing|ion)\s+effect\b/i.test(r.label)
          ) {
            r.kind = "total";
          }
        }
      }

      const totalRow = block.find((r) => r.kind === "total");
      const directRow = block.find((r) => r.kind === "direct");
      const totalIndRow = block.find((r) => r.kind === "total_indirect");
      const specRows = block.filter((r) => r.kind === "specific");
      const isMultiMed = specRows.length >= 2 || (Boolean(totalIndRow) && specRows.length >= 1);
      if (!isMultiMed && !(totalRow && directRow && totalIndRow)) continue;

      for (let eIdx = 0; eIdx < effCols.length; eIdx++) {
        const tot = totalRow?.effs[eIdx] ?? null;
        const dir = directRow?.effs[eIdx] ?? null;
        const totInd = totalIndRow?.effs[eIdx] ?? null;
        const specs = specRows
          .map((r) => ({ row: r, val: r.effs[eIdx] ?? null }))
          .filter((x): x is { row: MedSummaryRow; val: NumVal } => x.val !== null);

        if (totInd && specs.length >= 2) {
          let sumVal = 0;
          let sumLo = 0;
          let sumHi = 0;
          for (const s of specs) {
            sumVal += s.val.val;
            sumLo += s.val.val - s.val.halfUlp;
            sumHi += s.val.val + s.val.halfUlp;
          }
          const tiLo = totInd.val - totInd.halfUlp;
          const tiHi = totInd.val + totInd.halfUlp;
          const scale = Math.max(Math.abs(totInd.val), Math.abs(sumVal), 0.01);
          const margin = Math.max(0.015, 0.03 * scale);
          const gap =
            tiHi + margin < sumLo
              ? sumLo - tiHi
              : sumHi + margin < tiLo
                ? tiLo - sumHi
                : 0;
          if (gap > 0) {
            const key = `par-ind-sum:${totInd.raw}:${sumVal.toFixed(4)}:${specs.length}`;
            if (!seen.has(key)) {
              seen.add(key);
              const dp = Math.max(totInd.decimals, ...specs.map((s) => s.val.decimals), 3);
              findings.push({
                id: `psych-par-ind-${findings.length + 1}`,
                detector: "psych_parallel_mediation_sum",
                label: "Total indirect effect contradicts sum of specific indirect paths",
                severity: gap > 0.05 ? "CRITICAL" : "HIGH",
                excerpt: `${totalIndRow?.line.replace(/\s+/g, " ").trim().slice(0, 140)} | Σ(${specs.length} paths) = ${sumVal.toFixed(dp)}`,
                reported: `Total indirect = ${totInd.raw} (${specs.map((s) => s.val.raw).join(" + ")})`,
                computed: `Σ Specific indirect = ${sumVal.toFixed(dp)} (interval [${sumLo.toFixed(dp)}, ${sumHi.toFixed(dp)}])`,
                explanation: `In a linear multiple-mediation model, the total indirect effect must equal the sum of all specific indirect paths (${specs.map((s) => s.val.raw).join(" + ")} = ${sumVal.toFixed(dp)}), contradicting reported Total indirect = ${totInd.raw}.`,
                assumption:
                  "Applies when all specific indirect paths from the linear parallel/serial mediation model are listed on the same scale.",
              });
            }
          }
        }

        if (!docIsNonlinear && tot && dir && totInd) {
          const sumVal = dir.val + totInd.val;
          const sumLo = dir.val - dir.halfUlp + (totInd.val - totInd.halfUlp);
          const sumHi = dir.val + dir.halfUlp + (totInd.val + totInd.halfUlp);
          const totLo = tot.val - tot.halfUlp;
          const totHi = tot.val + tot.halfUlp;
          const scale = Math.max(Math.abs(tot.val), Math.abs(dir.val) + Math.abs(totInd.val), 0.01);
          const margin = Math.max(0.015, 0.03 * scale);
          const gap =
            totHi + margin < sumLo
              ? sumLo - totHi
              : sumHi + margin < totLo
                ? totLo - sumHi
                : 0;
          if (gap > 0) {
            const key = `par-tot-sum:${tot.raw}:${dir.raw}:${totInd.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const dp = Math.max(tot.decimals, dir.decimals, totInd.decimals, 3);
              findings.push({
                id: `psych-par-tot-${findings.length + 1}`,
                detector: "psych_parallel_mediation_sum",
                label: "Total effect contradicts Direct + Total indirect in mediation summary table",
                severity: gap > 0.05 ? "CRITICAL" : "HIGH",
                excerpt: `${totalRow?.line.replace(/\s+/g, " ").trim().slice(0, 90)} | ${directRow?.line.replace(/\s+/g, " ").trim().slice(0, 90)} | ${totalIndRow?.line.replace(/\s+/g, " ").trim().slice(0, 90)}`,
                reported: `Total = ${tot.raw}, Direct = ${dir.raw}, Total indirect = ${totInd.raw}`,
                computed: `Direct + Total indirect = ${sumVal.toFixed(dp)} (interval [${sumLo.toFixed(dp)}, ${sumHi.toFixed(dp)}])`,
                explanation: `In linear OLS/SEM mediation, Total effect (c) = Direct (c') + Total indirect = ${dir.raw} + ${totInd.raw} = ${sumVal.toFixed(dp)}, contradicting reported Total effect = ${tot.raw}.`,
                assumption:
                  "Applies to continuous-outcome linear mediation models with identical covariate sets across direct, indirect, and total equations.",
              });
            }
          }
        }
      }

      if (pctCol >= 0 && totalRow) {
        const primaryTot = totalRow.effs.find((e): e is NumVal => e !== null) ?? null;
        const primaryDir = directRow?.effs.find((e): e is NumVal => e !== null) ?? null;
        const primaryTi = totalIndRow?.effs.find((e): e is NumVal => e !== null) ?? null;
        if (!primaryTot || Math.abs(primaryTot.val) < 0.02) continue;

        const totSign = Math.sign(primaryTot.val);
        const hasSuppression =
          (primaryDir !== null && Math.sign(primaryDir.val) !== 0 && Math.sign(primaryDir.val) !== totSign) ||
          (primaryTi !== null && Math.sign(primaryTi.val) !== 0 && Math.sign(primaryTi.val) !== totSign) ||
          specRows.some((sr) => {
            const e = sr.effs.find((x): x is NumVal => x !== null);
            return e !== undefined && Math.abs(e.val) > 0.005 && Math.sign(e.val) !== totSign;
          });
        if (hasSuppression) continue;

        const tiPctVal = totalIndRow?.pct
          ? totalIndRow.pctIsProp
            ? totalIndRow.pct.val * 100
            : totalIndRow.pct.val
          : null;
        const specPcts = specRows
          .filter((r) => r.pct !== null)
          .map((r) => ({
            row: r,
            pctVal: r.pctIsProp ? (r.pct?.val ?? 0) * 100 : (r.pct?.val ?? 0),
            pctHalf: r.pctIsProp ? (r.pct?.halfUlp ?? 0) * 100 : (r.pct?.halfUlp ?? 0),
          }));
        const sumSpecPct = specPcts.reduce((s, x) => s + x.pctVal, 0);
        const specsSumTo100 =
          specPcts.length >= 2 &&
          Math.abs(sumSpecPct - 100) <= 2.0 &&
          (tiPctVal === null || Math.abs(tiPctVal - 100) <= 2.0 || tiPctVal < 95);

        const rowsToCheck = [
          ...(directRow?.pct ? [directRow] : []),
          ...(totalIndRow?.pct ? [totalIndRow] : []),
          ...(!specsSumTo100 ? specRows.filter((r) => r.pct !== null) : []),
        ];

        for (const r of rowsToCheck) {
          if (!r.pct) continue;
          const repPct = r.pctIsProp ? r.pct.val * 100 : r.pct.val;
          const repHalf = r.pctIsProp ? r.pct.halfUlp * 100 : r.pct.halfUlp;
          if (repPct < 0 || repPct > 105) continue;
          if (r.kind === "total_indirect" && Math.abs(repPct - 100) <= 0.5 && specsSumTo100) continue;

          let bestGap = Number.POSITIVE_INFINITY;
          let bestExpPct = 0;
          let bestEffRaw = "";
          let bestTotRaw = "";

          for (let eIdx = 0; eIdx < effCols.length; eIdx++) {
            const eff = r.effs[eIdx];
            const tVal = totalRow.effs[eIdx];
            if (!eff || !tVal || Math.abs(tVal.val) < 0.01) continue;
            const denoms: Array<{ val: number; half: number; raw: string }> = [
              { val: tVal.val, half: tVal.halfUlp, raw: tVal.raw },
            ];
            const dVal = directRow?.effs[eIdx];
            const tiVal = totalIndRow?.effs[eIdx];
            if (dVal && tiVal && Math.abs(dVal.val + tiVal.val) >= 0.01) {
              denoms.push({
                val: dVal.val + tiVal.val,
                half: dVal.halfUlp + tiVal.halfUlp,
                raw: `${dVal.raw}+${tiVal.raw}`,
              });
            }
            for (const den of denoms) {
              const absNumLo = Math.max(0, Math.abs(eff.val) - eff.halfUlp);
              const absNumHi = Math.abs(eff.val) + eff.halfUlp;
              const absDenLo = Math.max(1e-6, Math.abs(den.val) - den.half);
              const absDenHi = Math.abs(den.val) + den.half;
              const pctLo = (absNumLo / absDenHi) * 100;
              const pctHi = (absNumHi / absDenLo) * 100;
              const gap =
                repPct + repHalf < pctLo
                  ? pctLo - (repPct + repHalf)
                  : repPct - repHalf > pctHi
                    ? repPct - repHalf - pctHi
                    : 0;
              if (gap < bestGap) {
                bestGap = gap;
                bestExpPct = (Math.abs(eff.val) / Math.abs(den.val)) * 100;
                bestEffRaw = eff.raw;
                bestTotRaw = den.raw;
              }
            }
          }

          if (bestGap > 2.5) {
            const key = `par-pct:${r.label}:${bestEffRaw}:${bestTotRaw}:${r.pct.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-par-pct-${findings.length + 1}`,
                detector: "psych_parallel_mediation_sum",
                label: `Reported proportion mediated contradicts Effect / Total (${r.label.slice(0, 48)})`,
                severity: bestGap > 6 ? "CRITICAL" : "HIGH",
                excerpt: r.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${r.label}: Effect = ${bestEffRaw}, Total = ${bestTotRaw}, Proportion = ${r.pct.raw}${r.pct.isPercent ? "%" : ""}`,
                computed: `Effect / Total = ${bestExpPct.toFixed(1)}%`,
                explanation: `In consistent (same-sign) mediation, the relative effect equals |Effect / Total| = |${bestEffRaw} / ${bestTotRaw}| = ${bestExpPct.toFixed(1)}%, contradicting reported ${repPct.toFixed(1)}% (discrepancy ${bestGap.toFixed(1)} percentage points beyond rounding bounds).`,
                assumption:
                  "Applies to consistent (non-suppression) linear mediation tables reporting percentage/proportion of the total effect.",
              });
            }
          }
        }

        if (tiPctVal !== null && specPcts.length >= 2 && specPcts.length === specRows.length && !specsSumTo100) {
          const sumHalf = specPcts.reduce((s, x) => s + x.pctHalf, 0);
          const tiHalf = totalIndRow?.pct
            ? totalIndRow.pctIsProp
              ? totalIndRow.pct.halfUlp * 100
              : totalIndRow.pct.halfUlp
            : 0;
          const diff = Math.abs(sumSpecPct - tiPctVal);
          if (diff > sumHalf + tiHalf + 2.5) {
            const key = `par-pct-sum:${tiPctVal.toFixed(2)}:${sumSpecPct.toFixed(2)}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-par-pctsum-${findings.length + 1}`,
                detector: "psych_parallel_mediation_sum",
                label: "Specific mediation percentages do not sum to Total indirect percentage",
                severity: diff > 6 ? "CRITICAL" : "HIGH",
                excerpt: `${totalIndRow?.line.replace(/\s+/g, " ").trim().slice(0, 120)} | Σ% = ${sumSpecPct.toFixed(1)}%`,
                reported: `Total indirect = ${tiPctVal.toFixed(1)}%, Specific paths = ${specPcts.map((x) => `${x.pctVal.toFixed(1)}%`).join(" + ")}`,
                computed: `Σ Specific % = ${sumSpecPct.toFixed(1)}% (diff ${diff.toFixed(1)} pp)`,
                explanation: `In consistent multiple mediation, the relative percentages of all specific indirect paths sum to ${sumSpecPct.toFixed(1)}%, contradicting reported Total indirect = ${tiPctVal.toFixed(1)}%.`,
                assumption:
                  "Applies when all specific indirect paths are reported as percentages of the same total effect without suppression.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanMediationProduct(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/mediat|indirect|a\s*[×x*·]\s*b/i.test(norm)) return findings;

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;

    const aCol = hdr.findIndex((h) =>
      /^(?:path\s*a|a\s*path|a(?:\s*\([^)]*\))?|x\s*(?:→|->)\s*m)$/i.test(h),
    );
    const bCol = hdr.findIndex((h) =>
      /^(?:path\s*b|b\s*path|b(?:\s*\([^)]*\))?|m\s*(?:→|->)\s*y)$/i.test(h),
    );
    const abCol = hdr.findIndex((h) =>
      /^(?:a\s*[×x*·]\s*b|ab|indirect(?:\s+effect)?(?:\s*\(\s*a\s*[×x*·]?\s*b\s*\))?|mediation\s+effect)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );

    if (aCol !== -1 && bCol !== -1 && abCol !== -1) {
      const aHdr = hdr[aCol] ?? "";
      const bHdr = hdr[bCol] ?? "";
      const abHdr = hdr[abCol] ?? "";
      const allBareLetters =
        /^a$/i.test(aHdr) && /^b$/i.test(bHdr) && /^ab$/i.test(abHdr);
      const localCtx = lines
        .slice(Math.max(0, i - 8), Math.min(lines.length, i + 12))
        .join(" ");
      if (allBareLetters) {
        // Guard against Tukey/Duncan/LSD compact-letter-display superscript lines
        // (e.g. "a\tb\tab\tc" extracted immediately above an ANOVA treatment-means row).
        const nonEmptyHdr = hdr.filter((h) => h.length > 0);
        const allTukeyTokens =
          nonEmptyHdr.length >= 3 &&
          nonEmptyHdr.every((h) => /^[a-g]{1,3}$/i.test(h));
        const hasLocalMediationCue =
          /\b(?:mediat\w*|indirect\s+effect|sobel|aroian|goodman|path\s+a\b|path\s+b\b|process\s+model|x\s*(?:→|->)\s*m)\b/i.test(
            localCtx,
          );
        const hasAnovaSuperscriptCue =
          /\b(?:tukey|duncan|lsd|bonferroni|superscript|means?\s+with\s+different|within\s+a\s+row|sem\b|rmse\b|pooled\s+se|lsmeans?)\b/i.test(
            localCtx,
          );
        if (allTukeyTokens || !hasLocalMediationCue || hasAnovaSuperscriptCue) {
          continue;
        }
      }
      const ctx = lines
        .slice(Math.max(0, i - 5), Math.min(lines.length, i + 25))
        .join(" ");
      if (NONLINEAR_MEDIATION_RE.test(ctx) || /\b(?:conditional\s+indirect|moderated\s+mediation)\b/i.test(ctx)) {
        continue;
      }

      for (let r = i + 1; r < Math.min(lines.length, i + 35); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
        if (cells.length <= Math.max(aCol, bCol, abCol)) continue;
        const aVal = parseLeadingNum(cells[aCol] ?? "");
        const bVal = parseLeadingNum(cells[bCol] ?? "");
        const abVal = parseLeadingNum(cells[abCol] ?? "");
        if (!aVal || !bVal || !abVal) continue;

        const [pLo, pHi] = intervalProduct(
          aVal.val - aVal.halfUlp,
          aVal.val + aVal.halfUlp,
          bVal.val - bVal.halfUlp,
          bVal.val + bVal.halfUlp,
        );
        const exact = aVal.val * bVal.val;
        const repLo = abVal.val - abVal.halfUlp;
        const repHi = abVal.val + abVal.halfUlp;
        const scale = Math.max(Math.abs(exact), Math.abs(abVal.val), 0.01);
        const margin = Math.max(0.015, 0.05 * scale);
        const gap =
          repHi + margin < pLo
            ? pLo - repHi
            : pHi + margin < repLo
              ? repLo - pHi
              : 0;
        if (gap > 0) {
          const key = `prod-col:${aVal.raw}:${bVal.raw}:${abVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            const dp = Math.max(abVal.decimals, 3);
            findings.push({
              id: `psych-med-prod-${findings.length + 1}`,
              detector: "psych_mediation_product",
              label: "Reported indirect effect contradicts path product a × b",
              severity: gap > 0.05 || (Math.sign(exact) !== Math.sign(abVal.val) && Math.abs(exact) > 0.02) ? "CRITICAL" : "HIGH",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `a = ${aVal.raw}, b = ${bVal.raw}, indirect (a×b) = ${abVal.raw}`,
              computed: `a × b = ${exact.toFixed(dp)} (interval [${pLo.toFixed(dp)}, ${pHi.toFixed(dp)}])`,
              explanation: `Multiplying component paths a (${aVal.raw}) × b (${bVal.raw}) yields ${exact.toFixed(dp)} (rounding interval [${pLo.toFixed(dp)}, ${pHi.toFixed(dp)}]), contradicting reported indirect effect ${abVal.raw}.`,
              assumption:
                "Applies to linear continuous-outcome mediation where a, b, and a×b are reported on the same scale (all unstandardized or all standardized).",
            });
          }
        }
      }
      continue;
    }

    const estCol = hdr.findIndex((h) =>
      /^(?:effect(?:\s+size)?|est(?:imate)?|b|β|beta|path\s+coeff(?:icient)?|std\.?\s*est(?:imate)?|coeff(?:icient)?|original\s+sample(?:\s*\(o\))?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    if (estCol === -1) continue;

    const directEdges: Array<{ src: string; dst: string; val: NumVal; line: string }> = [];
    const indirectChains: Array<{ nodes: string[]; val: NumVal; line: string }> = [];
    let endR = i + 1;
    for (let r = i + 1; r < Math.min(lines.length, i + 45); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      endR = r;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      if (cells.length <= estCol) continue;
      const num = parseLeadingNum(cells[estCol] ?? "");
      if (!num) continue;
      let pathText = "";
      for (let c = 0; c < Math.min(estCol, 2); c++) {
        if (/(?:→|⇒|->|—>|–>)/.test(cells[c] ?? "")) {
          pathText = cells[c] ?? "";
          break;
        }
      }
      if (!pathText) continue;
      if (CONTRAST_ROW_RE.test(rl)) continue;
      const nodes = splitArrowChain(pathText);
      if (!nodes) continue;
      if (nodes.length === 2) {
        directEdges.push({ src: nodes[0] ?? "", dst: nodes[1] ?? "", val: num, line: rl });
      } else if (nodes.length === 3 || nodes.length === 4) {
        indirectChains.push({ nodes, val: num, line: rl });
      }
    }

    if (directEdges.length < 2 || indirectChains.length === 0) continue;
    const tblCtx = lines
      .slice(Math.max(0, i - 5), Math.min(lines.length, endR + 8))
      .join(" ");
    if (
      NONLINEAR_MEDIATION_RE.test(tblCtx) ||
      /\b(?:conditional\s+indirect|moderated\s+mediation|different\s+scales?|standardized.*unstandardized|unstandardized.*standardized)\b/i.test(
        tblCtx,
      )
    ) {
      continue;
    }

    for (const chain of indirectChains) {
      const steps: Array<{ val: NumVal; rawPair: string }> = [];
      let allMatched = true;
      for (let k = 0; k < chain.nodes.length - 1; k++) {
        const s = chain.nodes[k] ?? "";
        const d = chain.nodes[k + 1] ?? "";
        const matches = directEdges.filter((e) => sameNode(e.src, s) && sameNode(e.dst, d));
        if (matches.length !== 1 || !matches[0]) {
          allMatched = false;
          break;
        }
        steps.push({ val: matches[0].val, rawPair: `${s}→${d}=${matches[0].val.raw}` });
      }
      if (!allMatched || steps.length < 2) continue;

      let pLo = 1;
      let pHi = 1;
      let exact = 1;
      for (const st of steps) {
        exact *= st.val.val;
        [pLo, pHi] = intervalProduct(pLo, pHi, st.val.val - st.val.halfUlp, st.val.val + st.val.halfUlp);
      }
      const repLo = chain.val.val - chain.val.halfUlp;
      const repHi = chain.val.val + chain.val.halfUlp;
      const scale = Math.max(Math.abs(exact), Math.abs(chain.val.val), 0.01);
      const margin = Math.max(0.015, 0.05 * scale);
      const gap =
        repHi + margin < pLo
          ? pLo - repHi
          : pHi + margin < repLo
            ? repLo - pHi
            : 0;
      if (gap > 0) {
        const key = `prod-chain:${chain.nodes.join(">")}:${chain.val.raw}:${exact.toFixed(4)}`;
        if (!seen.has(key)) {
          seen.add(key);
          const dp = Math.max(chain.val.decimals, 3);
          findings.push({
            id: `psych-med-prod-${findings.length + 1}`,
            detector: "psych_mediation_product",
            label: `Indirect path ${chain.nodes.join(" → ")} contradicts product of component paths`,
            severity: gap > 0.05 || (Math.sign(exact) !== Math.sign(chain.val.val) && Math.abs(exact) > 0.02) ? "CRITICAL" : "HIGH",
            excerpt: chain.line.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `${chain.nodes.join(" → ")} = ${chain.val.raw} (components: ${steps.map((s) => s.rawPair).join(", ")})`,
            computed: `Product = ${exact.toFixed(dp)} (interval [${pLo.toFixed(dp)}, ${pHi.toFixed(dp)}])`,
            explanation: `In this same-table mediation summary, multiplying component paths (${steps.map((s) => s.val.raw).join(" × ")}) yields ${exact.toFixed(dp)} (rounding interval [${pLo.toFixed(dp)}, ${pHi.toFixed(dp)}]), contradicting reported indirect effect ${chain.val.raw}.`,
            assumption:
              "Applies when direct paths and indirect paths in the same table are estimated on the same scale from one linear model.",
          });
        }
      }
    }
  }

  return findings;
}

export function scanSobelReplay(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/\b(?:sobel|aroian|goodman)\b/i.test(norm)) return findings;

  const checkSobelQuad = (
    a: NumVal,
    seA: NumVal,
    b: NumVal,
    seB: NumVal,
    zRep: NumVal,
    excerpt: string,
    labelHint: string,
  ) => {
    if (seA.val <= 0 || seB.val <= 0 || seA.val - seA.halfUlp <= 0 || seB.val - seB.halfUlp <= 0) {
      return;
    }
    const { sobelZ, aroianZ, goodmanZ } = computeSobelZ(a.val, seA.val, b.val, seB.val);
    if (!Number.isFinite(sobelZ)) return;

    const absALo = Math.max(0, Math.abs(a.val) - a.halfUlp);
    const absAHi = Math.abs(a.val) + a.halfUlp;
    const absBLo = Math.max(0, Math.abs(b.val) - b.halfUlp);
    const absBHi = Math.abs(b.val) + b.halfUlp;
    const seALo = Math.max(1e-6, seA.val - seA.halfUlp);
    const seAHi = seA.val + seA.halfUlp;
    const seBLo = Math.max(1e-6, seB.val - seB.halfUlp);
    const seBHi = seB.val + seB.halfUlp;

    const maxSe = computeAroianSe(absAHi, seAHi, absBHi, seBHi);
    const minSe = computeGoodmanSe(absALo, seALo, absBLo, seBLo);
    const minAbsZ = maxSe > 0 ? (absALo * absBLo) / maxSe : 0;
    const maxAbsZ = minSe > 1e-6 ? (absAHi * absBHi) / minSe : Number.POSITIVE_INFINITY;

    const absZRep = Math.abs(zRep.val);
    const tol = zRep.halfUlp + Math.max(0.12, 0.05 * Math.max(absZRep, Math.abs(sobelZ)));
    const outsideBand =
      absZRep + tol < minAbsZ ||
      (Number.isFinite(maxAbsZ) && absZRep - tol > maxAbsZ);

    if (outsideBand) {
      const key = `sobel-quad:${a.raw}:${seA.raw}:${b.raw}:${seB.raw}:${zRep.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        const gap = absZRep < minAbsZ ? minAbsZ - absZRep : absZRep - maxAbsZ;
        findings.push({
          id: `psych-sobel-quad-${findings.length + 1}`,
          detector: "psych_sobel_replay",
          label: `Sobel/Aroian/Goodman z contradicts component paths (${labelHint})`,
          severity: gap > 0.5 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.replace(/\s+/g, " ").trim().slice(0, 180),
          reported: `a = ${a.raw} (SE = ${seA.raw}), b = ${b.raw} (SE = ${seB.raw}), z = ${zRep.raw}`,
          computed: `Sobel z = ${sobelZ.toFixed(3)}, Aroian z = ${aroianZ.toFixed(3)}, Goodman z = ${Number.isFinite(goodmanZ) ? goodmanZ.toFixed(3) : "n/a"}`,
          explanation: `Replaying (a = ${a.raw}, SE_a = ${seA.raw}, b = ${b.raw}, SE_b = ${seB.raw}) yields |z| ∈ [${minAbsZ.toFixed(2)}, ${Number.isFinite(maxAbsZ) ? maxAbsZ.toFixed(2) : "∞"}] across Sobel (${sobelZ.toFixed(3)}), Aroian (${aroianZ.toFixed(3)}), and Goodman (${Number.isFinite(goodmanZ) ? goodmanZ.toFixed(3) : "n/a"}) formulas with rounding, contradicting reported z = ${zRep.raw}.`,
          assumption:
            "Applies when a, SE_a, b, and SE_b are unstandardized (or identically scaled) inputs to the Sobel/Aroian/Goodman test.",
        });
      }
    }
  };

  const SOBEL_BOOTSTRAP_RE =
    /\b(?:bootstrapp\w*|boot\s+se|boot\s+ci|percentile\s+(?:boot|ci)|bias[-\s]?corrected|bc\s*a?\s*ci|process\s+macro|resampl\w*|monte\s+carlo\s+ci)\b/i;

  const checkSobelZP = (zVal: NumVal, pVal: ParsedP, excerpt: string, labelHint: string) => {
    if (SOBEL_BOOTSTRAP_RE.test(excerpt)) return;
    const absZ = Math.abs(zVal.val);
    if (absZ > 25) return;
    const zLo = Math.max(0, absZ - zVal.halfUlp);
    const zHi = absZ + zVal.halfUlp;
    const p2Hi = pFromZ(zLo);
    const p2Lo = pFromZ(zHi);
    const p1Hi = p2Hi / 2;
    const p1Lo = p2Lo / 2;
    const pExact2 = pFromZ(absZ);

    let contradiction = false;
    if (pVal.op === "=") {
      const pLo = Math.max(0, pVal.val - pVal.halfUlp);
      const pHi = Math.min(1, pVal.val + pVal.halfUlp);
      const tol = 0.015;
      const matchesTwo = pHi + tol >= p2Lo && pLo - tol <= p2Hi;
      const matchesOne = pHi + tol >= p1Lo && pLo - tol <= p1Hi;
      if (!matchesTwo && !matchesOne && Math.abs(pVal.val - pExact2) > 0.025) {
        contradiction = true;
      }
    } else if (pVal.op === "<" || pVal.op === "<=") {
      if (p1Lo > pVal.val + 0.015) contradiction = true;
    } else if (pVal.op === ">" || pVal.op === ">=") {
      if (p2Hi < pVal.val - 0.015) contradiction = true;
    }

    if (contradiction) {
      const key = `sobel-zp:${zVal.raw}:${pVal.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        const decisionFlip =
          (pExact2 < 0.05 && pVal.val >= 0.05 && (pVal.op === "=" || pVal.op === ">" || pVal.op === ">=")) ||
          (pExact2 >= 0.05 && pVal.val < 0.05 && (pVal.op === "=" || pVal.op === "<" || pVal.op === "<="));
        findings.push({
          id: `psych-sobel-zp-${findings.length + 1}`,
          detector: "psych_sobel_replay",
          label: `Sobel z-statistic and p-value contradict each other (${labelHint})`,
          severity: decisionFlip ? "CRITICAL" : "HIGH",
          excerpt: excerpt.replace(/\s+/g, " ").trim().slice(0, 180),
          reported: `Sobel z = ${zVal.raw}, p ${pVal.op === "=" ? "=" : pVal.op} ${pVal.raw.replace(/^[<>≤≥=]+\s*/, "")}`,
          computed: `Two-tailed normal p = ${pExact2.toFixed(4)} (one-tailed ${(pExact2 / 2).toFixed(4)})`,
          explanation: `A Sobel z-statistic of ${zVal.raw} corresponds to two-tailed normal p = ${pExact2.toFixed(4)} (one-tailed ${(pExact2 / 2).toFixed(4)}), contradicting reported p ${pVal.raw}.`,
          assumption:
            "Applies to unadjusted normal-approximation Sobel/Aroian/Goodman z-tests (not Bonferroni/FDR-adjusted p-values).",
        });
      }
    }
  };

  const hasAdjPCue = /\b(?:bonferroni|fdr|benjamini|holm|adjusted\s+p|q[- ]?value)\b/i.test(norm);

  const proseQuadRe =
    /\b(?:sobel|aroian|goodman)[^.\n]{0,160}?\ba\s*=\s*(-?\d*\.?\d+)[^.\n]{0,30}?\b(?:se[_\s]?a|s\.?e\.?\s*\(\s*a\s*\)|se)\s*=\s*(\d*\.?\d+)[^.\n]{0,40}?\bb\s*=\s*(-?\d*\.?\d+)[^.\n]{0,30}?\b(?:se[_\s]?b|s\.?e\.?\s*\(\s*b\s*\)|se)\s*=\s*(\d*\.?\d+)[^.\n]{0,60}?\bz\s*=\s*(-?\d+(?:\.\d+)?)/gi;

  for (const m of norm.matchAll(proseQuadRe)) {
    const idx = m.index ?? 0;
    const localCtx = norm.slice(Math.max(0, idx - 120), Math.min(norm.length, idx + m[0].length + 120));
    if (SOBEL_BOOTSTRAP_RE.test(localCtx)) continue;
    const a = parseNum(m[1] ?? "");
    const seA = parseNum(m[2] ?? "");
    const b = parseNum(m[3] ?? "");
    const seB = parseNum(m[4] ?? "");
    const zRep = parseNum(m[5] ?? "");
    if (a && seA && b && seB && zRep) {
      checkSobelQuad(a, seA, b, seB, zRep, m[0], "inline Sobel formula");
    }
  }

  if (!hasAdjPCue) {
    const proseZpRe =
      /\b(?:sobel|aroian|goodman)(?:'s|’s)?\s+(?:test|mediation\s+test|z[- ]?(?:test|statistic|value|score))?[^.;\n]{0,55}?\b[zZ]\s*=\s*([−–—-]?\s*\d+(?:[.,]\d+)?)\s*[,;](?:[^.;\n]{0,35}?)\b[pP]\s*([<>≤≥=])\s*(0?[.,]\d+)/gi;
    for (const m of norm.matchAll(proseZpRe)) {
      const idx = m.index ?? 0;
      const localCtx = norm.slice(Math.max(0, idx - 120), Math.min(norm.length, idx + m[0].length + 120));
      if (SOBEL_BOOTSTRAP_RE.test(localCtx)) continue;
      const zVal = parseNum(m[1] ?? "");
      const pVal = parsePVal(`${m[2] === "=" ? "" : m[2]}${m[3]}`);
      if (zVal && pVal) {
        checkSobelZP(zVal, pVal, m[0], "prose Sobel test");
      }
    }
  }

  const lines = norm.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;

    const aCol = hdr.findIndex((h) => /^(?:a|path\s*a)$/i.test(h));
    const seACol = hdr.findIndex((h) => /^(?:se[_\s]?a|s\.?e\.?\s*\(?a\)?)$/i.test(h));
    const bCol = hdr.findIndex((h) => /^(?:b|path\s*b)$/i.test(h));
    const seBCol = hdr.findIndex((h) => /^(?:se[_\s]?b|s\.?e\.?\s*\(?b\)?)$/i.test(h));
    const zCol = hdr.findIndex((h) =>
      /^(?:sobel\s*(?:z|test|stat(?:istic)?)|z(?:[- ]?(?:val(?:ue)?|stat(?:istic)?|score))?|test\s+stat(?:istic)?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const pCol = hdr.findIndex((h) => /^(?:sobel\s*p|p(?:[- ]?val(?:ue)?)?|sig\.?)$/i.test(h));
    const valCol = hdr.findIndex((h) =>
      /^(?:value|effect|point\s+effect|indirect(?:\s+effect)?|est(?:imate)?)$/i.test(h),
    );
    const seCol = hdr.findIndex((h) =>
      /^(?:se|s\.?e\.?|std\.?\s*err(?:or)?|sobel\s*se)$/i.test(h),
    );

    if (aCol !== -1 && seACol !== -1 && bCol !== -1 && seBCol !== -1 && zCol !== -1) {
      for (let r = i + 1; r < Math.min(lines.length, i + 30); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
        if (cells.length <= Math.max(aCol, seACol, bCol, seBCol, zCol)) continue;
        const a = parseLeadingNum(cells[aCol] ?? "");
        const seA = parseLeadingNum(cells[seACol] ?? "");
        const b = parseLeadingNum(cells[bCol] ?? "");
        const seB = parseLeadingNum(cells[seBCol] ?? "");
        const zRep = parseLeadingNum(cells[zCol] ?? "");
        if (a && seA && b && seB && zRep) {
          checkSobelQuad(a, seA, b, seB, zRep, rl, cells[0] || `Row ${r - i}`);
        }
      }
    }

    const tblHeadCtx = lines
      .slice(Math.max(0, i - 3), Math.min(lines.length, i + 2))
      .join(" ");
    const isSobelTable = /\b(?:sobel|aroian|goodman)\b/i.test(tblHeadCtx);
    if (zCol !== -1) {
      for (let r = i + 1; r < Math.min(lines.length, i + 25); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const isSobelRow = isSobelTable || /\b(?:sobel|aroian|goodman)\b/i.test(rl);
        if (!isSobelRow) continue;
        const cells = rl.split("\t").map((c) => c.trim());
        const zVal = parseLeadingNum(cells[zCol] ?? "");
        if (!zVal) continue;

        if (!hasAdjPCue && pCol !== -1) {
          const pVal = parsePVal(cells[pCol] ?? "");
          if (pVal) {
            checkSobelZP(zVal, pVal, rl, cells[0] || "Sobel table");
          }
        }

        if (
          valCol !== -1 &&
          seCol !== -1 &&
          valCol !== zCol &&
          seCol !== zCol &&
          !/boot/i.test(hdr[seCol] ?? "")
        ) {
          const eff = parseLeadingNum(cells[valCol] ?? "");
          const se = parseLeadingNum(cells[seCol] ?? "");
          if (eff && se && se.val > 0 && se.val - se.halfUlp > 0) {
            const absEffLo = Math.max(0, Math.abs(eff.val) - eff.halfUlp);
            const absEffHi = Math.abs(eff.val) + eff.halfUlp;
            const seLo = Math.max(1e-6, se.val - se.halfUlp);
            const seHi = se.val + se.halfUlp;
            const zLo = absEffLo / seHi;
            const zHi = absEffHi / seLo;
            const absZ = Math.abs(zVal.val);
            const tol = zVal.halfUlp + Math.max(0.12, 0.05 * Math.max(absZ, Math.abs(eff.val / se.val)));
            if (absZ + tol < zLo || absZ - tol > zHi) {
              const key = `sobel-ratio:${eff.raw}:${se.raw}:${zVal.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                const calcZ = eff.val / se.val;
                findings.push({
                  id: `psych-sobel-ratio-${findings.length + 1}`,
                  detector: "psych_sobel_replay",
                  label: "Sobel test z contradicts reported indirect effect / Sobel SE",
                  severity: Math.abs(Math.abs(calcZ) - absZ) > 0.5 ? "CRITICAL" : "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `Effect = ${eff.raw}, SE = ${se.raw}, Sobel z = ${zVal.raw}`,
                  computed: `Effect / SE = ${calcZ.toFixed(3)} (interval [${zLo.toFixed(2)}, ${zHi.toFixed(2)}])`,
                  explanation: `In a normal-theory Sobel test table, z = Effect / SE = ${eff.raw} / ${se.raw} = ${calcZ.toFixed(3)} (rounding interval [${zLo.toFixed(2)}, ${zHi.toFixed(2)}]), contradicting reported z = ${zVal.raw}.`,
                  assumption:
                    "Applies when Effect, SE, and Sobel z are on the same scale from the same Sobel/Aroian/Goodman calculation.",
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

const NONLINEAR_JN_RE =
  /\b(?:quadratic|curvilinear|polynomial|spline|nonlinear|non-linear|logistic|logit|probit|poisson|odds\s+ratio|hazard\s+ratio|three[- ]?way|3[- ]?way|two\s+moderators?|w\s*²|w\^2|m\s*²|m\^2|x\s*²|x\^2)\b/i;

const NON_95_ALPHA_RE =
  /\b(?:90\s*%|99\s*%|bonferroni|holm|fdr|adjusted\s+p|α\s*=\s*0?\.01|alpha\s*=\s*0?\.01|α\s*=\s*0?\.10|alpha\s*=\s*0?\.10|one[- ]?tailed)\b/i;

interface JnRow {
  w: NumVal | null;
  eff: NumVal;
  se: NumVal | null;
  t: NumVal | null;
  p: ParsedP | null;
  llci: NumVal | null;
  ulci: NumVal | null;
  line: string;
}

export function scanJohnsonNeymanBoundary(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/johnson[\s\-–—]*neyman|\bllci\b|\bulci\b|conditional\s+effect/i.test(norm)) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    if (hdr.length < 4) continue;

    const effCols: number[] = [];
    for (let c = 0; c < hdr.length; c++) {
      if (
        /^(?:effect(?:\s*\([^)]*\))?|conditional\s+effect(?:\s*\([^)]*\))?|simple\s+slope(?:\s*\([^)]*\))?|b|β|slope|est(?:imate)?)$/i.test(
          hdr[c] ?? "",
        )
      ) {
        effCols.push(c);
      }
    }
    if (effCols.length === 0) continue;

    const ctxBefore = lines
      .slice(Math.max(0, i - 10), Math.min(lines.length, i + 2))
      .join(" ");
    const isJnOrConditional =
      /johnson[\s\-–—]*neyman|conditional\s+effect|simple\s+slope|moderator\s+value|significance\s+region|focal\s+predictor/i.test(
        ctxBefore,
      );
    if (!isJnOrConditional) continue;
    if (/conditional\s+indirect|bootllci|bootulci/i.test(line)) continue;

    const jnThresholds: number[] = [];
    for (let back = Math.max(0, i - 8); back < i; back++) {
      const bl = lines[back] ?? "";
      if (/johnson[\s\-–—]*neyman/i.test(bl)) {
        for (let f = back + 1; f < i; f++) {
          const fl = lines[f] ?? "";
          if (!fl.includes("\t")) continue;
          const fc = fl.split("\t").map((c) => c.trim());
          const v0 = parseNum(fc[0] ?? "");
          const v1 = parseNum(fc[1] ?? "");
          const v2 = parseNum(fc[2] ?? "");
          if (v0 && v1 && v2 && Math.abs(v1.val + v2.val - 100) <= 1.5) {
            jnThresholds.push(v0.val);
          }
        }
      }
    }

    for (let panelIdx = 0; panelIdx < effCols.length; panelIdx++) {
      const effCol = effCols[panelIdx] ?? -1;
      const nextEffCol = effCols[panelIdx + 1] ?? hdr.length;
      const panelStart = Math.max(0, effCol - 2);
      const panelEnd = nextEffCol;

      let seCol = -1;
      let tCol = -1;
      let pCol = -1;
      let llCol = -1;
      let ulCol = -1;
      for (let c = effCol + 1; c < panelEnd; c++) {
        const h = hdr[c] ?? "";
        if (!h) continue;
        if (seCol === -1 && /^(?:se|s\.?e\.?|boot\s*se|std\.?\s*err(?:or)?)$/i.test(h)) {
          seCol = c;
        } else if (tCol === -1 && /^(?:t(?:[- ]?(?:val(?:ue)?|stat(?:istic)?))?|z)$/i.test(h)) {
          tCol = c;
        } else if (pCol === -1 && /^p(?:[- ]?val(?:ue)?)?$/i.test(h)) {
          pCol = c;
        } else if (llCol === -1 && /^(?:\*+\s*)?(?:llci|lower|ll|95%\s*llci)(?:\s*\*+)?$/i.test(h)) {
          llCol = c;
        } else if (ulCol === -1 && /^(?:\*+\s*)?(?:ulci|upper|ul|95%\s*ulci)(?:\s*\*+)?$/i.test(h)) {
          ulCol = c;
        }
      }

      if (llCol === -1 || ulCol === -1) continue;
      if (seCol === -1 && tCol === -1 && pCol === -1 && effCols.length === 1 && jnThresholds.length === 0) {
        if (!/johnson[\s\-–—]*neyman/i.test(ctxBefore)) continue;
      }

      let wCol = effCol - 1;
      while (wCol > panelStart && (hdr[wCol] ?? "") === "") wCol--;
      if (wCol < 0) wCol = 0;

      const rows: JnRow[] = [];
      let endR = i + 1;
      for (let r = i + 1; r < Math.min(lines.length, i + 60); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        endR = r;
        const trimmedLine = rl.replace(/\t/g, "").trim();
        if (/^[⋮.…\s]+$/.test(trimmedLine)) continue;
        if (/\b(?:moderator\s+value|conditional\s+indirect|index\s+of\s+moderated|johnson[\s\-–—]*neyman)\b/i.test(rl)) {
          break;
        }
        const cells = rl.split("\t").map((c) => c.trim());
        if (cells.length <= Math.max(effCol, llCol, ulCol)) continue;
        const eff = parseLeadingNum(cells[effCol] ?? "");
        if (!eff) continue;
        const w = parseLeadingNum(cells[wCol] ?? "");
        const se = seCol >= 0 ? parseLeadingNum(cells[seCol] ?? "") : null;
        const t = tCol >= 0 ? parseLeadingNum(cells[tCol] ?? "") : null;
        const p = pCol >= 0 ? parsePVal(cells[pCol] ?? "") : null;
        const llci = parseLeadingNum(cells[llCol] ?? "");
        const ulci = parseLeadingNum(cells[ulCol] ?? "");
        rows.push({ w, eff, se, t, p, llci, ulci, line: rl });
      }

      if (rows.length < 3) continue;
      const fullCtx = lines
        .slice(Math.max(0, i - 10), Math.min(lines.length, endR + 8))
        .join(" ");
      const skipAlpha = NON_95_ALPHA_RE.test(fullCtx);

      if (seCol !== -1 && tCol !== -1) {
        const ratioRows = rows.filter((r) => r.se && r.t && r.se.val > 0);
        const isCoherent = (r: JnRow): boolean => {
          if (!r.se || !r.t || r.se.val <= 0 || r.se.val - r.se.halfUlp <= 0) return true;
          const eLo = r.eff.val - r.eff.halfUlp;
          const eHi = r.eff.val + r.eff.halfUlp;
          const sLo = Math.max(1e-6, r.se.val - r.se.halfUlp);
          const sHi = r.se.val + r.se.halfUlp;
          const cands = [eLo / sLo, eLo / sHi, eHi / sLo, eHi / sHi];
          const tLo = Math.min(...cands);
          const tHi = Math.max(...cands);
          const tol = r.t.halfUlp + Math.max(0.05, 0.03 * Math.max(Math.abs(r.t.val), Math.abs(r.eff.val / r.se.val)));
          return r.t.val + tol >= tLo && r.t.val - tol <= tHi;
        };
        const coherentCount = ratioRows.filter(isCoherent).length;
        if (ratioRows.length >= 3 && coherentCount >= 2 && coherentCount / ratioRows.length >= 0.6) {
          for (const r of ratioRows) {
            if (!isCoherent(r) && r.se && r.t) {
              const calcT = r.eff.val / r.se.val;
              const key = `jn-ratio:${r.w?.raw ?? ""}:${r.eff.raw}:${r.se.raw}:${r.t.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-jn-t-${findings.length + 1}`,
                  detector: "psych_jn_boundary",
                  label: "Johnson-Neyman / conditional effect row violates Effect / SE = t",
                  severity: Math.abs(calcT - r.t.val) > 0.3 ? "CRITICAL" : "HIGH",
                  excerpt: r.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `${r.w ? `W = ${r.w.raw}, ` : ""}Effect = ${r.eff.raw}, SE = ${r.se.raw}, t = ${r.t.raw}`,
                  computed: `Effect / SE = ${calcT.toFixed(4)}`,
                  explanation: `In this ratio-coherent conditional-effect probing table (${coherentCount}/${ratioRows.length} rows match Effect / SE = t), this row gives ${r.eff.raw} / ${r.se.raw} = ${calcT.toFixed(4)}, contradicting reported t = ${r.t.raw}.`,
                  assumption:
                    "Applies to conditional-effect / Johnson-Neyman probing tables where Effect, SE, and t are reported on the same scale.",
                });
              }
            }
          }
        }
      }

      if (!skipAlpha) {
        for (const r of rows) {
          if (!r.llci || !r.ulci) continue;
          const ciWidth = r.ulci.val - r.llci.val;
          if (ciWidth <= 0) continue;
          const isBoundaryP = Boolean(r.p && r.p.op === "=" && Math.abs(r.p.val - 0.05) <= 0.0015);
          const isBoundaryW = Boolean(
            r.w && jnThresholds.some((th) => Math.abs(th - (r.w?.val ?? 999999)) <= 0.002),
          );

          if (isBoundaryP || isBoundaryW) {
            const minAbsBound = Math.min(Math.abs(r.llci.val), Math.abs(r.ulci.val));
            const ciHalf = Math.max(r.llci.halfUlp, r.ulci.halfUlp);
            const tol = ciHalf + Math.max(0.015, 0.05 * ciWidth);
            if (minAbsBound > tol) {
              const key = `jn-bound:${r.w?.raw ?? ""}:${r.llci.raw}:${r.ulci.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-jn-bound-${findings.length + 1}`,
                  detector: "psych_jn_boundary",
                  label: "Johnson-Neyman significance boundary CI does not touch zero",
                  severity: "CRITICAL",
                  excerpt: r.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `${r.w ? `W = ${r.w.raw}, ` : ""}${r.p ? `p = ${r.p.raw}, ` : ""}95% CI [${r.llci.raw}, ${r.ulci.raw}]`,
                  computed: "At the J-N α = 0.05 boundary, either LLCI = 0 or ULCI = 0",
                  explanation: `At a Johnson-Neyman α = 0.05 significance boundary, the 95% confidence interval must touch zero (LLCI ≈ 0 or ULCI ≈ 0). Reported [${r.llci.raw}, ${r.ulci.raw}] stays at least ${minAbsBound.toFixed(4)} away from zero.`,
                  assumption:
                    "Applies to two-tailed α = 0.05 Johnson-Neyman boundaries with matching 95% confidence intervals.",
                });
              }
            }
            if (isBoundaryP && r.t && Math.abs(r.t.val) + r.t.halfUlp < 1.90) {
              const key = `jn-tcrit:${r.w?.raw ?? ""}:${r.t.raw}:${r.p?.raw ?? ""}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-jn-tcrit-${findings.length + 1}`,
                  detector: "psych_jn_boundary",
                  label: "Johnson-Neyman p = 0.05 boundary has impossible |t| < 1.96",
                  severity: "CRITICAL",
                  excerpt: r.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `${r.w ? `W = ${r.w.raw}, ` : ""}t = ${r.t.raw}, p = ${r.p?.raw ?? "0.05"}`,
                  computed: "|t_crit(df, α = 0.05)| ≥ 1.960 for all finite df",
                  explanation: `For any two-tailed t-test at α = 0.05, the critical statistic satisfies |t| ≥ 1.960. Reported t = ${r.t.raw} at p = ${r.p?.raw ?? "0.05"} is mathematically impossible.`,
                  assumption: "Applies to two-tailed α = 0.05 Johnson-Neyman significance tests.",
                });
              }
            }
          }
        }
      }

      if (!NONLINEAR_JN_RE.test(fullCtx) && /johnson[\s\-–—]*neyman|significance\s+region/i.test(fullCtx)) {
        const wRows = rows.filter((r): r is JnRow & { w: NumVal } => r.w !== null);
        if (wRows.length >= 4) {
          let segStart = 0;
          const checkSegment = (seg: Array<JnRow & { w: NumVal }>) => {
            if (seg.length < 4) return;
            const effs = seg.map((r) => r.eff.val);
            const effRange = Math.max(...effs) - Math.min(...effs);
            if (effRange < 0.05) return;
            let maxPos = 0;
            let maxNeg = 0;
            let posRow: JnRow | null = null;
            let negRow: JnRow | null = null;
            for (let k = 1; k < seg.length; k++) {
              const prev = seg[k - 1];
              const curr = seg[k];
              if (!prev || !curr) continue;
              const delta = curr.eff.val - prev.eff.val;
              const slack = prev.eff.halfUlp + curr.eff.halfUlp;
              if (delta > slack && delta > maxPos) {
                maxPos = delta;
                posRow = curr;
              }
              if (delta < -slack && -delta > maxNeg) {
                maxNeg = -delta;
                negRow = curr;
              }
            }
            const revThreshold = Math.max(0.025, 0.06 * effRange);
            if (maxPos > revThreshold && maxNeg > revThreshold && posRow && negRow) {
              const key = `jn-mono:${seg[0]?.w.raw}:${seg[seg.length - 1]?.w.raw}:${maxPos.toFixed(3)}:${maxNeg.toFixed(3)}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-jn-mono-${findings.length + 1}`,
                  detector: "psych_jn_boundary",
                  label: "Linear Johnson-Neyman conditional effects are non-monotonic across ordered W",
                  severity: "HIGH",
                  excerpt: `${posRow.line.replace(/\s+/g, " ").trim().slice(0, 90)} | ${negRow.line.replace(/\s+/g, " ").trim().slice(0, 90)}`,
                  reported: `Ordered W from ${seg[0]?.w.raw} to ${seg[seg.length - 1]?.w.raw} has both +${maxPos.toFixed(3)} increase and −${maxNeg.toFixed(3)} decrease in Effect`,
                  computed: "Linear conditional effect θ(W) = b₁ + b₃W must be strictly monotonic in W",
                  explanation: `In a linear moderation model probed via Johnson-Neyman, the conditional slope θ(W) = b₁ + b₃W must change monotonically across ordered moderator values W. Here Effect both increases by ${maxPos.toFixed(3)} and decreases by ${maxNeg.toFixed(3)}.`,
                  assumption:
                    "Applies to linear two-way moderation models (not quadratic, spline, or nonlinear interaction terms).",
                });
              }
            }
          };

          let dir = 0;
          for (let k = 1; k < wRows.length; k++) {
            const prevW = wRows[k - 1]?.w.val ?? 0;
            const currW = wRows[k]?.w.val ?? 0;
            const stepDir = Math.sign(currW - prevW);
            if (stepDir === 0 || (dir !== 0 && stepDir !== dir)) {
              checkSegment(wRows.slice(segStart, k));
              segStart = k;
              dir = 0;
            } else {
              dir = stepDir;
            }
          }
          checkSegment(wRows.slice(segStart));
        }
      }
    }
  }

  return findings;
}

export function scanPsychometricsWave8Preacher(text: string): AdvancedFinding[] {
  return [
    ...scanParallelMediationSum(text),
    ...scanMediationProduct(text),
    ...scanSobelReplay(text),
    ...scanJohnsonNeymanBoundary(text),
  ];
}
