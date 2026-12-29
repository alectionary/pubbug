import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
  hasSpread: boolean;
}

interface ParsedTabTable {
  caption: string;
  headers: string[];
  rows: string[][];
  startLine: number;
}

const NEEDS_NORM_RE = /[\u00a0\u2009\u202f\u2007\u2010-\u2014]/;

function normalizeText(text: string): string {
  if (!NEEDS_NORM_RE.test(text)) return text;
  return text
    .replace(/[\u00a0\u2009\u202f\u2007]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-")
    .replace(/[\u2010\u2011]/g, "-");
}

function cleanHdr(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().toLowerCase();
}

function parseNum(raw: string): NumVal | null {
  const pre = raw.trim();
  if (!pre || /^[<>≤≥~≈]/.test(pre) || /\\documentclass/.test(pre)) return null;
  if (/^[—–]\s+\d+$/.test(pre)) return null;
  let trimmed = pre
    .replace(/\u2212/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/\u00b7/g, ".");
  trimmed = trimmed.replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  const m = trimmed.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡a-c]+)?$/);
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
    hasSpread: false,
  };
}

function parseLeadingNum(raw: string): NumVal | null {
  const direct = parseNum(raw);
  if (direct) return direct;
  const pre = raw.trim();
  if (!pre || /^[<>≤≥~≈]/.test(pre) || /\\documentclass/.test(pre)) return null;
  if (/^[—–]\s+\d/.test(pre)) return null;
  const trimmed = pre
    .replace(/\u2212/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/\u00b7/g, ".")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (/(?:×|x|\*)\s*10\s*[\^−–-]|(?<=\d)e[+-]\d/i.test(trimmed)) return null;
  const spreadM = trimmed.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*(?:±|\+\/-|\(\s*±|\(\s*\d|\[\s*-?\d)/,
  );
  if (spreadM?.[1]) {
    const parsed = parseNum(`${spreadM[1]}${spreadM[2] ?? ""}`);
    if (parsed) {
      return {
        ...parsed,
        hasSpread: /(?:±|\+\/-|\[)/.test(trimmed),
      };
    }
  }
  const unitM = trimmed.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(%|dB|ms|s|fps|frames\/s|img\/s|images\/s)?(?:\s*[*†‡]+)?$/i,
  );
  if (unitM?.[1]) {
    const parsed = parseNum(`${unitM[1]}${unitM[2] === "%" ? "%" : ""}`);
    if (parsed) return parsed;
  }
  return null;
}

function parseSdSpread(raw: string): number | null {
  const trimmed = raw
    .trim()
    .replace(/\u2212/g, "-")
    .replace(/\u00b7/g, ".")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  const pmM = trimmed.match(
    /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*%?\s*(?:±|\+\/-|\(\s*±)\s*(\d+(?:\.\d+)?|\.\d+)\s*%?\s*\)?(?:\s*[*†‡a-c]+)?$/,
  );
  if (pmM?.[1]) {
    const v = Number(pmM[1]);
    return Number.isFinite(v) && v >= 0 ? v : null;
  }
  const parenM = trimmed.match(
    /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*%?\s*\(\s*(\d+(?:\.\d+)?|\.\d+)\s*%?\s*\)(?:\s*[*†‡a-c]+)?$/,
  );
  if (parenM?.[1]) {
    const v = Number(parenM[1]);
    return Number.isFinite(v) && v >= 0 ? v : null;
  }
  return null;
}

function parseIntCell(raw: string): number | null {
  const trimmed = raw
    .trim()
    .replace(/(?<=\d),(?=\d{3}(?:\b|$))/g, "")
    .replace(/\s*\([^)]*\)$/, "")
    .trim();
  if (!/^\d{1,9}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function isPipeRow(ln: string): boolean {
  const t = ln.trim();
  if (!t.includes("|")) return false;
  const pipes = (t.match(/\|/g) ?? []).length;
  return pipes >= 2;
}

function isPipeSep(cells: string[]): boolean {
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function splitPipeRow(ln: string): string[] {
  const t = ln.trim().replace(/^\|/, "").replace(/\|$/, "");
  return t.split("|").map((c) => c.trim());
}

function extractTabTables(text: string): ParsedTabTable[] {
  const lines = text.split(/\r?\n/);
  const tables: ParsedTabTable[] = [];
  const usedLine = new Set<number>();

  const pushBlock = (blockStart: number, rawRows: string[][]) => {
    if (rawRows.length < 2) return;
    const capParts: string[] = [];
    for (let k = Math.max(0, blockStart - 3); k < blockStart; k++) {
      const prev = (lines[k] ?? "").trim();
      if (prev && !prev.includes("\t") && !prev.includes("|") && prev.length < 360) {
        capParts.push(prev);
      }
    }

    let hdrIdx = 0;
    const firstRow = rawRows[0] ?? [];
    const secondRow = rawRows[1] ?? [];
    const firstNonEmpty = firstRow.filter((c) => c.length > 0);
    const secondNonEmpty = secondRow.filter((c) => c.length > 0);
    const secondLooksHeader =
      secondRow.length >= 2 &&
      secondNonEmpty.length >= 2 &&
      secondNonEmpty.filter((c) => parseLeadingNum(c) !== null).length === 0 &&
      firstNonEmpty.length <= secondNonEmpty.length;

    let headers = firstRow;
    if (secondLooksHeader && rawRows.length >= 3) {
      const mergedLen = Math.max(firstRow.length, secondRow.length);
      const merged: string[] = [];
      let carry = "";
      for (let c = 0; c < mergedLen; c++) {
        const top = firstRow[c] ?? "";
        if (top) carry = top;
        const bot = secondRow[c] ?? "";
        if (top && bot) merged.push(`${top} ${bot}`);
        else if (bot) merged.push(carry && c > 0 ? `${carry} ${bot}` : bot);
        else merged.push(top);
      }
      headers = merged;
      hdrIdx = 1;
    }

    const rows = rawRows.slice(hdrIdx + 1);
    if (rows.length >= 1) {
      tables.push({
        caption: capParts.join(" "),
        headers,
        rows,
        startLine: blockStart,
      });
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) {
      i++;
      continue;
    }
    const blockStart = i;
    const rawRows: string[][] = [];
    while (i < lines.length && (lines[i] ?? "").includes("\t")) {
      usedLine.add(i);
      rawRows.push((lines[i] ?? "").split("\t").map((c) => c.trim()));
      i++;
    }
    pushBlock(blockStart, rawRows);
  }

  let p = 0;
  while (p < lines.length) {
    if (usedLine.has(p) || !isPipeRow(lines[p] ?? "")) {
      p++;
      continue;
    }
    const blockStart = p;
    const rawRows: string[][] = [];
    while (p < lines.length && !usedLine.has(p) && isPipeRow(lines[p] ?? "")) {
      const cells = splitPipeRow(lines[p] ?? "");
      if (!isPipeSep(cells)) rawRows.push(cells);
      p++;
    }
    pushBlock(blockStart, rawRows);
  }

  return tables;
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + len + 90);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function isSummaryOrDispersionRow(label: string): boolean {
  return (
    /[Δδ]/.test(label) ||
    /\b(?:sd|s\.d\.|std(?:\.?\s*dev)?|variance|iqr|interquartile|p\s*[-–—−]?\s*val(?:ue)?|diff(?:erence)?|delta|gain|improv(?:e|ement)|change|reduc(?:tion|ed)|ratio|correlat|slope|intercept|se\b|sem\b|ci\b|cv\b|coefficient\s+of\s+variation|minimum|maximum|min\b|max\b|icc\b|chi-?square|χ²|bias|rauc|r\s*auc)\b/i.test(
      label,
    )
  );
}

function hasComparisonProseCue(sentence: string): boolean {
  return /\b(?:vs\.?|versus|whereas|while|however|compared\s+(?:to|with)|respectively|ranging\s+from|ranged\s+from|from\s+\d+(?:\.\d+)?\s*%?\s+to\s+\d|\d+(?:\.\d+)?\s*%?\s+to\s+\d|between\s+\d+(?:\.\d+)?\s*%?\s+and\s+\d|improved\s+by|increased\s+by|decreased\s+by|reduced\s+by|outperform\w*|best\s+individual|highest\s+individual|existing\s+methods|prior\s+(?:methods|studies|work)|across\s+all)\b/i.test(
    sentence,
  );
}

function normalizeUnitScale(
  vals: NumVal[],
  hdrIsPct: boolean,
): { scale: 1 | 100; unit: "" | "%" } | null {
  const anyPct = hdrIsPct || vals.some((v) => v.isPercent);
  const maxV = Math.max(...vals.map((v) => v.val));
  const minV = Math.min(...vals.map((v) => v.val));
  if (minV < -0.001 || maxV > 100.5) return null;
  if (anyPct) {
    if (vals.some((v) => !v.isPercent && v.val > 0 && v.val <= 1.005) && maxV > 1.5) {
      return null;
    }
    return { scale: 100, unit: "%" };
  }
  if (maxV <= 1.005) return { scale: 1, unit: "" };
  if (minV >= 1.05 && maxV <= 100.5) return { scale: 100, unit: "%" };
  return null;
}

export function computeDiceFromIou(iou: number): number {
  if (!Number.isFinite(iou) || iou < 0 || iou > 1) return Number.NaN;
  return (2 * iou) / (1 + iou);
}

export function computeIouFromDice(dice: number): number {
  if (!Number.isFinite(dice) || dice < 0 || dice > 1) return Number.NaN;
  return dice / (2 - dice);
}

export function computeMccFromRates(
  tpr: number,
  tnr: number,
  ppv: number,
  npv: number,
): number {
  if (
    ![tpr, tnr, ppv, npv].every((x) => Number.isFinite(x) && x >= 0 && x <= 1)
  ) {
    return Number.NaN;
  }
  const pos = Math.sqrt(Math.max(0, ppv * tpr * tnr * npv));
  const neg = Math.sqrt(
    Math.max(0, (1 - ppv) * (1 - tpr) * (1 - tnr) * (1 - npv)),
  );
  return pos - neg;
}

export function computeGMean(sens: number, spec: number): number {
  if (!Number.isFinite(sens) || !Number.isFinite(spec) || sens < 0 || spec < 0) {
    return Number.NaN;
  }
  return Math.sqrt(sens * spec);
}

export function computeFBeta(prec: number, rec: number, beta: number): number {
  if (
    !Number.isFinite(prec) ||
    !Number.isFinite(rec) ||
    !Number.isFinite(beta) ||
    prec < 0 ||
    rec < 0 ||
    beta <= 0
  ) {
    return Number.NaN;
  }
  const b2 = beta * beta;
  const denom = b2 * prec + rec;
  if (denom <= 0) return 0;
  return ((1 + b2) * prec * rec) / denom;
}

export function computeBalancedAccuracy(sens: number, spec: number): number {
  if (!Number.isFinite(sens) || !Number.isFinite(spec)) return Number.NaN;
  return (sens + spec) / 2;
}

export function computeMseFromRmse(rmse: number): number {
  if (!Number.isFinite(rmse) || rmse < 0) return Number.NaN;
  return rmse * rmse;
}

export function computeRmseFromMse(mse: number): number {
  if (!Number.isFinite(mse) || mse < 0) return Number.NaN;
  return Math.sqrt(mse);
}

export function computePsnrFromMse(mse: number, maxVal = 255): number {
  if (!Number.isFinite(mse) || mse <= 0 || !Number.isFinite(maxVal) || maxVal <= 0) {
    return Number.NaN;
  }
  return 10 * Math.log10((maxVal * maxVal) / mse);
}

export function computePerplexityFromNll(
  nll: number,
  base: "e" | "2" = "e",
): number {
  if (!Number.isFinite(nll)) return Number.NaN;
  return base === "2" ? Math.pow(2, nll) : Math.exp(nll);
}

export function computeFpsFromLatencyMs(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return Number.NaN;
  return 1000 / ms;
}

export function computeBinaryConfusionMetrics(
  tp: number,
  fp: number,
  tn: number,
  fn: number,
): {
  n: number;
  accuracy: number;
  sensitivity: number;
  specificity: number;
  precision: number;
  npv: number;
  f1: number;
  mcc: number;
  kappa: number;
  balancedAccuracy: number;
  dice: number;
  iou: number;
} {
  const n = tp + fp + tn + fn;
  const accuracy = n > 0 ? (tp + tn) / n : Number.NaN;
  const sensitivity = tp + fn > 0 ? tp / (tp + fn) : Number.NaN;
  const specificity = tn + fp > 0 ? tn / (tn + fp) : Number.NaN;
  const precision = tp + fp > 0 ? tp / (tp + fp) : Number.NaN;
  const npv = tn + fn > 0 ? tn / (tn + fn) : Number.NaN;
  const f1 = 2 * tp + fp + fn > 0 ? (2 * tp) / (2 * tp + fp + fn) : Number.NaN;
  const mccDen = Math.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn));
  const mcc = mccDen > 0 ? (tp * tn - fp * fn) / mccDen : Number.NaN;
  const pe =
    n > 0
      ? ((tp + fp) * (tp + fn) + (tn + fn) * (tn + fp)) / (n * n)
      : Number.NaN;
  const kappa =
    Number.isFinite(pe) && Math.abs(1 - pe) > 1e-12
      ? (accuracy - pe) / (1 - pe)
      : Number.NaN;
  const balancedAccuracy =
    Number.isFinite(sensitivity) && Number.isFinite(specificity)
      ? (sensitivity + specificity) / 2
      : Number.NaN;
  const dice = f1;
  const iou = tp + fp + fn > 0 ? tp / (tp + fp + fn) : Number.NaN;
  return {
    n,
    accuracy,
    sensitivity,
    specificity,
    precision,
    npv,
    f1,
    mcc,
    kappa,
    balancedAccuracy,
    dice,
    iou,
  };
}

export function computeMulticlassConfusionMetrics(matrix: number[][]): {
  n: number;
  accuracy: number;
  macroPrecision: number;
  macroRecall: number;
  macroF1: number;
  weightedF1: number;
  kappa: number;
} {
  const k = matrix.length;
  let n = 0;
  let diag = 0;
  const rowSums = Array.from({ length: k }, () => 0);
  const colSums = Array.from({ length: k }, () => 0);
  for (let r = 0; r < k; r++) {
    const row = matrix[r];
    if (!row || row.length !== k) {
      return {
        n: 0,
        accuracy: Number.NaN,
        macroPrecision: Number.NaN,
        macroRecall: Number.NaN,
        macroF1: Number.NaN,
        weightedF1: Number.NaN,
        kappa: Number.NaN,
      };
    }
    for (let c = 0; c < k; c++) {
      const v = row[c] ?? 0;
      n += v;
      rowSums[r] = (rowSums[r] ?? 0) + v;
      colSums[c] = (colSums[c] ?? 0) + v;
      if (r === c) diag += v;
    }
  }
  if (n <= 0) {
    return {
      n: 0,
      accuracy: Number.NaN,
      macroPrecision: Number.NaN,
      macroRecall: Number.NaN,
      macroF1: Number.NaN,
      weightedF1: Number.NaN,
      kappa: Number.NaN,
    };
  }
  const accuracy = diag / n;
  let sumP = 0;
  let sumR = 0;
  let sumF1 = 0;
  let sumWF1 = 0;
  let sumProd = 0;
  for (let i = 0; i < k; i++) {
    const tp = matrix[i]?.[i] ?? 0;
    const rs = rowSums[i] ?? 0;
    const cs = colSums[i] ?? 0;
    const p = cs > 0 ? tp / cs : 0;
    const r = rs > 0 ? tp / rs : 0;
    const f1 = p + r > 0 ? (2 * p * r) / (p + r) : 0;
    sumP += p;
    sumR += r;
    sumF1 += f1;
    sumWF1 += f1 * rs;
    sumProd += rs * cs;
  }
  const pe = sumProd / (n * n);
  const kappa = Math.abs(1 - pe) > 1e-12 ? (accuracy - pe) / (1 - pe) : Number.NaN;
  return {
    n,
    accuracy,
    macroPrecision: sumP / k,
    macroRecall: sumR / k,
    macroF1: sumF1 / k,
    weightedF1: sumWF1 / n,
    kappa,
  };
}

const SKIP_SEG_COL_RE =
  /[Δδ]|\\documentclass|@\s*iou|\biou\s*[>=≥]|\biou\s*0\.\d|\bbox\s+f|\b(?:loss|sd|std|se\b|rc\b|var|iqr|diff|delta|gain|improv|p\s*[-–—−]?\s*val|hd\d*|hausdorff|asd|assd|msd|distance|surface|boundary|centerline|cl-?dice|soft-?dice|generalized\s+dice|rank|weight|param|time|fps|memory|flops|size|count|num|number|n\b|ci\b)\b/i;

const DICE_HDR_RE =
  /\b(?:m?dice(?:\s*(?:score|coef(?:ficient)?|similarity|index|metric))?|m?dsc|dice\s*(?:similarity\s*)?(?:coefficient|index|score)?)\b/i;
const IOU_HDR_RE =
  /\b(?:m?iou(?:\s*(?:score|index|metric))?|jaccard(?:\s*(?:index|score|coefficient|similarity))?|m?ji\b|jsc\b)\b/i;

const STRICT_MIOU_HDR_RE = /\b(?:miou|mean\b[^a-z]*\w*\s*(?:iou|jaccard)|mjaccard)\b/i;
const STRICT_MDICE_HDR_RE = /\b(?:mdice|mdsc|mean\b[^a-z]*\w*\s*(?:dice|dsc))\b/i;

export function scanMlSegmentationOverlap(
  text: string,
  preNorm?: string,
  preTables?: ParsedTabTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = preNorm ?? normalizeText(text);
  const tables = preTables ?? (norm.includes("\t") ? extractTabTables(norm) : []);

  const checkPair = (
    diceNum: NumVal,
    iouNum: NumVal,
    hdrPct: boolean,
    labelCtx: string,
    excerpt: string,
    keyPrefix: string,
    allowIouGtDice = true,
  ) => {
    const scaled = normalizeUnitScale([diceNum, iouNum], hdrPct);
    if (!scaled) return;
    const { scale, unit } = scaled;
    const dice = diceNum.val / scale;
    const iou = iouNum.val / scale;
    if (dice <= 0.02 || iou <= 0.02 || dice > 1.005 || iou > 1.005) return;

    const hDice = diceNum.halfUlp / scale;
    const hIou = iouNum.halfUlp / scale;
    const tol = diceNum.hasSpread || iouNum.hasSpread ? 0.022 : 0.018;

    if (allowIouGtDice && iou - hIou > dice + hDice + tol) {
      const key = `${keyPrefix}:iou>dice:${diceNum.raw}:${iouNum.raw}`;
      if (seen.has(key)) return;
      seen.add(key);
      const gap = (iou - dice) * scale;
      findings.push({
        id: `ml-seg-iou-gt-dice-${findings.length + 1}`,
        detector: "ml_segmentation_overlap",
        label: `Segmentation IoU exceeds Dice (${labelCtx})`,
        severity: gap > (scale === 100 ? 3 : 0.03) ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 220),
        reported: `IoU = ${iouNum.raw}${unit}, Dice = ${diceNum.raw}${unit}`,
        computed: `IoU ≤ Dice always holds (from Dice = ${diceNum.raw}${unit}, IoU ≥ ${(computeIouFromDice(Math.min(1, dice)) * scale).toFixed(2)}${unit} and IoU ≤ ${diceNum.raw}${unit})`,
        explanation: `For every binary or multi-class segmentation mask (and any average across classes or test images), IoU = TP/(TP+FP+FN) ≤ 2TP/(2TP+FP+FN) = Dice. Printed IoU (${iouNum.raw}${unit}) exceeds Dice (${diceNum.raw}${unit}) by ${gap.toFixed(2)}${unit}.`,
        assumption:
          "Applies when Dice/DSC and IoU/Jaccard are evaluated on the same segmentation task, classes, and unit scale.",
      });
      return;
    }

    const iouHi = Math.min(1, iou + hIou);
    const maxPossibleDice = computeDiceFromIou(iouHi);
    const diceLo = Math.max(0, dice - hDice);
    if (Number.isFinite(maxPossibleDice) && diceLo > maxPossibleDice + tol) {
      const key = `${keyPrefix}:dice>jensen:${diceNum.raw}:${iouNum.raw}`;
      if (seen.has(key)) return;
      seen.add(key);
      const excess = (dice - computeDiceFromIou(Math.min(1, iou))) * scale;
      const minRequiredIou = computeIouFromDice(Math.min(1, dice)) * scale;
      findings.push({
        id: `ml-seg-dice-jensen-${findings.length + 1}`,
        detector: "ml_segmentation_overlap",
        label: `Segmentation Dice exceeds Jensen upper bound 2·IoU/(1+IoU) (${labelCtx})`,
        severity: excess > (scale === 100 ? 3 : 0.03) ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 220),
        reported: `Dice = ${diceNum.raw}${unit}, IoU = ${iouNum.raw}${unit}`,
        computed: `Dice ≤ 2·IoU/(1+IoU) = ${(computeDiceFromIou(Math.min(1, iou)) * scale).toFixed(2)}${unit} (or IoU ≥ ${minRequiredIou.toFixed(2)}${unit})`,
        explanation: `Because f(IoU) = 2·IoU/(1 + IoU) is strictly concave on [0, 1], Jensen's inequality guarantees Dice ≤ 2·IoU/(1 + IoU) even after averaging across classes or test images. From IoU = ${iouNum.raw}${unit}, Dice cannot exceed ${(computeDiceFromIou(Math.min(1, iou)) * scale).toFixed(2)}${unit}, contradicting printed ${diceNum.raw}${unit}.`,
        assumption:
          "Applies when Dice/DSC and IoU/Jaccard are evaluated on the same segmentation masks (same foreground/background class inclusion).",
        proof: buildVerifiedProof("diceIou", [Math.min(1, iou)], dice.toFixed(Math.max(diceNum.decimals, 4))),
      });
    }
  };

  for (const tbl of tables) {
    if (/\b(?:loss|standard\s+deviation|variance|dispersion|ablation\s+delta)\b/i.test(tbl.caption)) {
      continue;
    }
    const diceCols: number[] = [];
    const iouCols: number[] = [];
    for (let c = 0; c < tbl.headers.length; c++) {
      const h = tbl.headers[c] ?? "";
      if (SKIP_SEG_COL_RE.test(h)) continue;
      if (DICE_HDR_RE.test(h) && !IOU_HDR_RE.test(h)) diceCols.push(c);
      else if (IOU_HDR_RE.test(h) && !DICE_HDR_RE.test(h)) iouCols.push(c);
    }
    if (diceCols.length === 0 || iouCols.length === 0) continue;

    const pairs: Array<[number, number]> = [];
    if (diceCols.length === 1 && iouCols.length === 1) {
      const d0 = diceCols[0];
      const i0 = iouCols[0];
      if (d0 !== undefined && i0 !== undefined) pairs.push([d0, i0]);
    } else if (diceCols.length === iouCols.length) {
      for (let k = 0; k < diceCols.length; k++) {
        const dk = diceCols[k];
        const ik = iouCols[k];
        if (dk !== undefined && ik !== undefined) pairs.push([dk, ik]);
      }
    } else {
      continue;
    }

    const docBgIoUCue =
      /\b(?:background\s+class\s+dominance|including\s+(?:the\s+)?background|background\s+and\s+foreground\s+(?:iou|jaccard))\b/i.test(
        norm,
      );
    for (const [dCol, iCol] of pairs) {
      const dHdr = tbl.headers[dCol] ?? "";
      const iHdr = tbl.headers[iCol] ?? "";
      const dIsMean = STRICT_MDICE_HDR_RE.test(dHdr);
      const iIsMean = STRICT_MIOU_HDR_RE.test(iHdr);
      if (dIsMean !== iIsMean) continue;
      const allowIouGtDice = !iIsMean && !docBgIoUCue;
      const hdrPct = /%/.test(dHdr) || /%/.test(iHdr);
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        if (row.length !== tbl.headers.length) continue;
        const rowLabel = (row[0] ?? `Row ${r + 1}`).slice(0, 60);
        if (isSummaryOrDispersionRow(rowLabel)) continue;
        const dCell = row[dCol] ?? "";
        const iCell = row[iCol] ?? "";
        if (!dCell || !iCell) continue;
        const dNum = parseLeadingNum(dCell);
        const iNum = parseLeadingNum(iCell);
        if (!dNum || !iNum) continue;
        checkPair(
          dNum,
          iNum,
          hdrPct,
          rowLabel,
          `${rowLabel}: ${dHdr}=${dCell}, ${iHdr}=${iCell}`,
          `tbl-${tbl.startLine}-${r}-${dCol}-${iCol}`,
          allowIouGtDice,
        );
      }
    }
  }

  const sentences = norm.split(/(?<=[.;\n])\s+|\n{2,}/);
  for (const rawSent of sentences) {
    const sent = rawSent.trim();
    if (sent.length < 18 || sent.length > 500 || sent.includes("\t")) continue;
    if (hasComparisonProseCue(sent)) continue;
    if (/\b(?:loss|delta|Δ|gain|diff|threshold|cutoff|cut-?off|maximum|minimum|highest|lowest|miou|mean\s+iou|background)\b/i.test(sent)) continue;

    const diceMatches = [
      ...sent.matchAll(
        /\b(?:Dice(?:\s+(?:score|coefficient|similarity(?:\s+coefficient)?|index))?|DSC)\s*(?:=|of|:|was|were|reached|achieved)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/gi,
      ),
    ];
    const iouMatches = [
      ...sent.matchAll(
        /\b(?:IoU(?:\s+(?:score|index))?|Jaccard(?:\s+(?:index|score|coefficient|similarity))?)\s*(?:=|of|:|was|were|reached|achieved)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/gi,
      ),
    ];
    if (diceMatches.length !== 1 || iouMatches.length !== 1) continue;
    const dm = diceMatches[0];
    const im = iouMatches[0];
    if (!dm || !im) continue;
    const dIdx = dm.index ?? 0;
    const iIdx = im.index ?? 0;
    const between = sent.slice(Math.min(dIdx, iIdx), Math.max(dIdx, iIdx));
    if (/\[\s*\d+|\b(?:19|20)\d{2}\b|\b\d{1,3}\s+and\s+(?:a\s+)?(?:Jaccard|IoU|Dice)/i.test(between)) continue;
    const dNum = parseNum(`${dm[1] ?? ""}${dm[2] ?? ""}`);
    const iNum = parseNum(`${im[1] ?? ""}${im[2] ?? ""}`);
    if (!dNum || !iNum) continue;
    checkPair(dNum, iNum, false, "prose", sent, `prose`);
  }

  return findings;
}

const ML_CLASSIF_CTX_RE =
  /\b(?:sensitiv\w*|specific\w*|precision|recall|accuracy|f1(?:-?score)?|auroc|auc|confusion\s+matrix|classifier|classification|matthews|g-?mean|balanced\s+accuracy|ppv|npv)\b/i;

const MULTICLASS_CUE_RE =
  /\b(?:multi-?class|macro(?:-|\s)?avg|weighted(?:-|\s)?avg|macro(?:-|\s)?averaged|one-?vs-?rest|ovr\b|ovo\b|[3-9]-class|\d{2}-class|three-class|four-class|five-class)\b/i;

const CV_OR_AVG_CUE_RE =
  /\b(?:k-?fold|\d+-?fold|cross-?validation|mean\s*±|average\s+across|averaged\s+over|bootstrap|repeated|monte\s+carlo)\b/i;

const SKIP_ML_COL_RE =
  /[Δδ]|\\documentclass|\b(?:p\s*[-–—−]?\s*val|sd\b|std\b|se\b|sem\b|ci\b|95%|rank|diff|delta|gain|loss|cutoff|cut-?off|threshold|time|feature|param|n\b|count)\b/i;

export function scanMlMccGmeanFbeta(
  text: string,
  preNorm?: string,
  preTables?: ParsedTabTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = preNorm ?? normalizeText(text);
  const tables =
    preTables ?? (norm.includes("\t") || norm.includes("|") ? extractTabTables(norm) : []);
  const docIsCvOrAvg = CV_OR_AVG_CUE_RE.test(norm);

  for (const tbl of tables) {
    const tblContext = `${tbl.caption} ${tbl.headers.join(" ")}`;
    if (/\b(?:standard\s+deviation|variance|dispersion|correlation\s+matrix)\b/i.test(tbl.caption)) {
      continue;
    }

    let sensCol = -1;
    let specCol = -1;
    let precCol = -1;
    let npvCol = -1;
    let mccCol = -1;
    let gmeanCol = -1;
    const fbetaCols: Array<{ col: number; beta: number; hdr: string }> = [];

    const ABBREV_SENS_RE = /^(?:sn|sn\s*\/\s*re|rec\.?)(?:\s*\([^)]*\))?(?:\s*%)?$/i;
    const ABBREV_SPEC_RE = /^(?:sp)(?:\s*\([^)]*\))?(?:\s*%)?$/i;
    const ABBREV_PREC_RE = /^(?:pr|pre\.?)(?:\s*\([^)]*\))?(?:\s*%)?$/i;
    const ABBREV_ACC_OR_F1_RE = /^(?:ac|acc\.?|f1s)(?:\s*\([^)]*\))?(?:\s*%)?$/i;

    const normHdrs = tbl.headers.map((h) => cleanHdr(h.replace(/_/g, " ")));
    let abbrevMlHits = 0;
    for (let c = 0; c < tbl.headers.length; c++) {
      const h = tbl.headers[c] ?? "";
      if (SKIP_ML_COL_RE.test(h)) continue;
      const hl = normHdrs[c] ?? "";
      if (
        /\b(?:sensitivity|sens\.?|recall|tpr|specificity|spec\.?|tnr|precision|prec\.?|ppv|npv|accuracy|acc\.?|f1(?:-?score)?|mcc|matthews|g-?mean|auroc|auc)\b/i.test(hl) ||
        ABBREV_SENS_RE.test(hl) ||
        ABBREV_SPEC_RE.test(hl) ||
        ABBREV_PREC_RE.test(hl) ||
        ABBREV_ACC_OR_F1_RE.test(hl)
      ) {
        abbrevMlHits++;
      }
    }
    const allowAbbrev = abbrevMlHits >= 3;
    if (!ML_CLASSIF_CTX_RE.test(tblContext) && !allowAbbrev) continue;

    for (let c = 0; c < tbl.headers.length; c++) {
      const h = tbl.headers[c] ?? "";
      if (SKIP_ML_COL_RE.test(h)) continue;
      const hl = normHdrs[c] ?? "";
      if (
        sensCol === -1 &&
        (/\b(?:sensitivity|sens\.?|recall|tpr)\b/i.test(hl) || (allowAbbrev && ABBREV_SENS_RE.test(hl)))
      ) {
        sensCol = c;
      } else if (
        specCol === -1 &&
        (/\b(?:specificity|spec\.?|tnr)\b/i.test(hl) || (allowAbbrev && ABBREV_SPEC_RE.test(hl)))
      ) {
        specCol = c;
      } else if (
        precCol === -1 &&
        (/\b(?:precision|prec\.?|ppv)\b/i.test(hl) || (allowAbbrev && ABBREV_PREC_RE.test(hl)))
      ) {
        precCol = c;
      } else if (npvCol === -1 && /\b(?:npv|negative\s+predictive\s+value)\b/i.test(hl)) {
        npvCol = c;
      } else if (
        mccCol === -1 &&
        /\b(?:matthews\s+correlation(?:\s+coefficient)?|mcc)\b/i.test(hl) &&
        !/\b(?:nmcc|norm\w*)\b/i.test(hl)
      ) {
        mccCol = c;
      } else if (
        gmeanCol === -1 &&
        /\b(?:g-?mean|geometric\s+mean)\b/i.test(hl)
      ) {
        gmeanCol = c;
      } else {
        const fbM = hl.match(/^(?:f\s*_?\s*(0\.5|2(?:\.0)?)(?:\s*[- ]?(?:score|measure|index))?(?:\s*\([^)]*\))?)$|\b(?:f\s*_?\s*(0\.5|2(?:\.0)?)\s*[- ]?(?:score|measure|index))\b/i);
        const rawB = fbM?.[1] ?? fbM?.[2];
        if (rawB) {
          const beta = Number(rawB);
          if (Number.isFinite(beta) && beta > 0 && beta !== 1) {
            fbetaCols.push({ col: c, beta, hdr: h });
          }
        }
      }
    }

    const isMultiClass = MULTICLASS_CUE_RE.test(tblContext);
    const isCvTable = CV_OR_AVG_CUE_RE.test(tblContext);

    if (mccCol !== -1) {
      const mccHdr = tbl.headers[mccCol] ?? "";
      const mccHdrPct = /%/.test(mccHdr);
      const mccSamples: NumVal[] = [];
      for (const row of tbl.rows) {
        const v = parseLeadingNum(row[mccCol] ?? "");
        if (v) mccSamples.push(v);
      }
      const mccColIsPct =
        mccHdrPct ||
        mccSamples.some((v) => v.isPercent) ||
        (mccSamples.length >= 2 && mccSamples.every((v) => Math.abs(v.val) > 1.5 && Math.abs(v.val) <= 100.5));
      const mccScale = mccColIsPct ? 100 : 1;
      const mccUnit = mccColIsPct ? "%" : "";

      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        if (row.length !== tbl.headers.length) continue;
        const rowLabel = (row[0] ?? `Row ${r + 1}`).slice(0, 60);
        if (isSummaryOrDispersionRow(rowLabel)) continue;
        const rawMccCell = (row[mccCol] ?? "").trim();
        if (rawMccCell.startsWith("+") || /,\s*p\s*[=<]/i.test(rawMccCell)) continue;
        const mccNum = parseLeadingNum(rawMccCell);
        if (!mccNum) continue;
        const mccScaled = mccNum.val / mccScale;
        if (Math.abs(mccScaled) > 1.008 && Math.abs(mccScaled) < 10) {
          const key = `mcc-oob:${tbl.startLine}:${r}:${mccNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ml-mcc-oob-${findings.length + 1}`,
              detector: "ml_mcc_gmean_fbeta",
              label: `Matthews correlation coefficient outside [-1, 1] (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: `${rowLabel}: ${mccHdr}=${row[mccCol]}`,
              reported: `MCC = ${mccNum.raw}${mccUnit}`,
              computed: `MCC ∈ [-1, 1]${mccColIsPct ? " ([-100%, 100%])" : ""}`,
              explanation: `Matthews correlation coefficient is a Pearson phi correlation bounded strictly in [-1, 1]; reported MCC = ${mccNum.raw}${mccUnit} is mathematically impossible.`,
              assumption:
                "Applies to standard Matthews correlation coefficient (MCC) on [-1, 1] or percentage [-100%, 100%] scale.",
            });
          }
          continue;
        }

        if (isMultiClass || mccNum.hasSpread) continue;
        if (sensCol !== -1 && specCol !== -1 && !isCvTable) {
          const sNumSign = parseLeadingNum(row[sensCol] ?? "");
          const spNumSign = parseLeadingNum(row[specCol] ?? "");
          if (sNumSign && spNumSign && !sNumSign.hasSpread && !spNumSign.hasSpread) {
            const signScaleObj = normalizeUnitScale(
              [sNumSign, spNumSign],
              /%/.test(tbl.headers[sensCol] ?? "") || /%/.test(tbl.headers[specCol] ?? ""),
            );
            if (signScaleObj) {
              const sVal = sNumSign.val / signScaleObj.scale;
              const spVal = spNumSign.val / signScaleObj.scale;
              const sHalf = sNumSign.halfUlp / signScaleObj.scale;
              const spHalf = spNumSign.halfUlp / signScaleObj.scale;
              const mccHalf = mccNum.halfUlp / mccScale;
              const negForced = sVal + sHalf + spVal + spHalf < 0.985 && mccScaled - mccHalf > 0.015;
              const posForced = sVal - sHalf + spVal - spHalf > 1.015 && mccScaled + mccHalf < -0.015;
              if (negForced || posForced) {
                const key = `mcc-sign:${tbl.startLine}:${r}:${mccNum.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  const sumDisp = ((sVal + spVal) * signScaleObj.scale).toFixed(2);
                  const unitDisp = signScaleObj.scale === 100 ? "%" : "";
                  const threshDisp = signScaleObj.scale === 100 ? "100%" : "1.0";
                  findings.push({
                    id: `ml-mcc-sign-${findings.length + 1}`,
                    detector: "ml_mcc_gmean_fbeta",
                    label: `MCC sign contradicts Sensitivity + Specificity (${rowLabel})`,
                    severity: "CRITICAL",
                    excerpt: `${rowLabel}: ${tbl.headers[sensCol]}=${row[sensCol]}, ${tbl.headers[specCol]}=${row[specCol]}, ${mccHdr}=${row[mccCol]}`,
                    reported: `MCC = ${mccNum.raw}${mccUnit}`,
                    computed: negForced
                      ? `MCC < 0 (Sens + Spec = ${sumDisp}${unitDisp} < ${threshDisp})`
                      : `MCC > 0 (Sens + Spec = ${sumDisp}${unitDisp} > ${threshDisp})`,
                    explanation: `In any binary confusion matrix, the MCC numerator satisfies TP·TN − FP·FN = P·N·(Sensitivity + Specificity − 1), so sign(MCC) equals sign(Sens + Spec − 1) independently of class prevalence. Because Sens + Spec = ${sumDisp}${unitDisp} is strictly ${negForced ? "below" : "above"} ${threshDisp}, MCC must be ${negForced ? "negative" : "positive"}, contradicting reported MCC = ${mccNum.raw}${mccUnit}.`,
                    assumption:
                      "Applies to single-evaluation binary classification where Sensitivity, Specificity, and MCC come from the same 2×2 confusion matrix.",
                  });
                }
                continue;
              }
            }
          }
        }
        if (sensCol !== -1 && specCol !== -1 && precCol !== -1 && npvCol !== -1) {
          const sNum = parseLeadingNum(row[sensCol] ?? "");
          const spNum = parseLeadingNum(row[specCol] ?? "");
          const pNum = parseLeadingNum(row[precCol] ?? "");
          const nNum = parseLeadingNum(row[npvCol] ?? "");
          if (
            sNum &&
            spNum &&
            pNum &&
            nNum &&
            !sNum.hasSpread &&
            !spNum.hasSpread &&
            !pNum.hasSpread &&
            !nNum.hasSpread &&
            !isCvTable
          ) {
            const rateScaleObj = normalizeUnitScale(
              [sNum, spNum, pNum, nNum],
              /%/.test(tbl.headers[sensCol] ?? "") || /%/.test(tbl.headers[specCol] ?? ""),
            );
            if (rateScaleObj) {
              const rs = rateScaleObj.scale;
              const s = sNum.val / rs;
              const sp = spNum.val / rs;
              const p = pNum.val / rs;
              const n = nNum.val / rs;
              const hs = sNum.halfUlp / rs;
              const hsp = spNum.halfUlp / rs;
              const hp = pNum.halfUlp / rs;
              const hn = nNum.halfUlp / rs;
              const sCands = [Math.max(0, s - hs), Math.min(1, s + hs)];
              const spCands = [Math.max(0, sp - hsp), Math.min(1, sp + hsp)];
              const pCands = [Math.max(0, p - hp), Math.min(1, p + hp)];
              const nCands = [Math.max(0, n - hn), Math.min(1, n + hn)];
              let lo = Infinity;
              let hi = -Infinity;
              for (const sc of sCands) {
                for (const spc of spCands) {
                  for (const pc of pCands) {
                    for (const nc of nCands) {
                      const v = computeMccFromRates(sc, spc, pc, nc);
                      if (v < lo) lo = v;
                      if (v > hi) hi = v;
                    }
                  }
                }
              }
              const exactMid = computeMccFromRates(
                Math.min(1, Math.max(0, s)),
                Math.min(1, Math.max(0, sp)),
                Math.min(1, Math.max(0, p)),
                Math.min(1, Math.max(0, n)),
              );
              const hMcc = mccNum.halfUlp / mccScale;
              const normMid = (exactMid + 1) / 2;
              const matchesNorm = Math.abs(mccScaled - normMid) <= 0.025 + hMcc;
              const gap =
                mccScaled + hMcc < lo
                  ? lo - (mccScaled + hMcc)
                  : mccScaled - hMcc > hi
                    ? mccScaled - hMcc - hi
                    : 0;
              const minMccGap = docIsCvOrAvg ? 0.12 : 0.035;
              if (gap > minMccGap && !matchesNorm) {
                const key = `mcc-4rate:${tbl.startLine}:${r}:${mccNum.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `ml-mcc-replay-${findings.length + 1}`,
                    detector: "ml_mcc_gmean_fbeta",
                    label: `MCC contradicts Sens/Spec/PPV/NPV closure (${rowLabel})`,
                    severity: gap > 0.08 ? "CRITICAL" : "HIGH",
                    excerpt: `${rowLabel}: Sens=${row[sensCol]}, Spec=${row[specCol]}, PPV=${row[precCol]}, NPV=${row[npvCol]}, MCC=${row[mccCol]}`,
                    reported: `MCC = ${mccNum.raw}${mccUnit}`,
                    computed: `MCC = √(PPV·TPR·TNR·NPV) − √(FDR·FNR·FPR·FOR) = ${(exactMid * mccScale).toFixed(3)}${mccUnit} (rounding band [${(lo * mccScale).toFixed(3)}, ${(hi * mccScale).toFixed(3)}]${mccUnit})`,
                    explanation: `By the Powers/Chicco binary confusion-matrix identity, Sens (${row[sensCol]}), Spec (${row[specCol]}), PPV (${row[precCol]}), and NPV (${row[npvCol]}) uniquely determine MCC = ${(exactMid * mccScale).toFixed(3)}${mccUnit}, contradicting reported ${mccNum.raw}${mccUnit} by ${(gap * mccScale).toFixed(3)}${mccUnit}.`,
                    assumption:
                      "Applies to binary classification on a single evaluation confusion matrix (not multi-class or unweighted k-fold averages).",
                  });
                }
              }
            }
          }
        }
      }
    }

    if (gmeanCol !== -1 && sensCol !== -1 && specCol !== -1) {
      const gHdr = tbl.headers[gmeanCol] ?? "";
      const hdrPct =
        /%/.test(gHdr) ||
        /%/.test(tbl.headers[sensCol] ?? "") ||
        /%/.test(tbl.headers[specCol] ?? "");
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const rowLabel = (row[0] ?? `Row ${r + 1}`).slice(0, 60);
        if (isSummaryOrDispersionRow(rowLabel)) continue;
        const gNum = parseLeadingNum(row[gmeanCol] ?? "");
        const sNum = parseLeadingNum(row[sensCol] ?? "");
        const spNum = parseLeadingNum(row[specCol] ?? "");
        if (!gNum || !sNum || !spNum) continue;
        const scaled = normalizeUnitScale([gNum, sNum, spNum], hdrPct);
        if (!scaled) continue;
        const { scale, unit } = scaled;
        const g = gNum.val / scale;
        const s = sNum.val / scale;
        const sp = spNum.val / scale;
        if (s <= 0.01 || sp <= 0.01 || g <= 0.01) continue;

        const hs = sNum.halfUlp / scale;
        const hsp = spNum.halfUlp / scale;
        const hg = gNum.halfUlp / scale;
        const gHi = computeGMean(Math.min(1, s + hs), Math.min(1, sp + hsp));
        const gMid = computeGMean(Math.min(1, s), Math.min(1, sp));
        const gLo = computeGMean(Math.max(0, s - hs), Math.max(0, sp - hsp));

        let fmHi = -1;
        let fmLo = 2;
        if (precCol !== -1) {
          const pNum = parseLeadingNum(row[precCol] ?? "");
          if (pNum) {
            const pScaled = normalizeUnitScale([pNum, sNum], hdrPct);
            if (pScaled) {
              const p = pNum.val / pScaled.scale;
              const hp = pNum.halfUlp / pScaled.scale;
              fmHi = computeGMean(Math.min(1, p + hp), Math.min(1, s + hs));
              fmLo = computeGMean(Math.max(0, p - hp), Math.max(0, s - hs));
            }
          }
        }

        const maxBound = Math.max(gHi, fmHi);
        const tol = gNum.hasSpread || sNum.hasSpread || spNum.hasSpread ? 0.015 : 0.01;
        if (g - hg > maxBound + tol) {
          const key = `gmean-upper:${tbl.startLine}:${r}:${gNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            const excess = (g - gMid) * scale;
            findings.push({
              id: `ml-gmean-upper-${findings.length + 1}`,
              detector: "ml_mcc_gmean_fbeta",
              label: `G-Mean exceeds √(Sens·Spec) Jensen upper bound (${rowLabel})`,
              severity: excess > (scale === 100 ? 3 : 0.03) ? "CRITICAL" : "HIGH",
              excerpt: `${rowLabel}: Sens=${row[sensCol]}, Spec=${row[specCol]}, G-Mean=${row[gmeanCol]}`,
              reported: `G-Mean = ${gNum.raw}${unit}`,
              computed: `G-Mean ≤ √(Sens·Spec) = ${(gMid * scale).toFixed(2)}${unit}`,
              explanation: `Because √(Sens·Spec) is jointly concave, Jensen's inequality guarantees G-Mean ≤ √(Sens·Spec) = ${(gMid * scale).toFixed(2)}${unit} even after averaging across folds or classes. Reported ${gNum.raw}${unit} exceeds this upper bound by ${excess.toFixed(2)}${unit}.`,
              assumption:
                "Applies to binary or averaged G-Mean defined as √(Sensitivity·Specificity) (also checked against Fowlkes-Mallows √(Precision·Recall) when Precision is present).",
            });
          }
        } else if (
          !isCvTable &&
          !docIsCvOrAvg &&
          !isMultiClass &&
          !gNum.hasSpread &&
          !sNum.hasSpread &&
          !spNum.hasSpread &&
          g + hg < gLo - 0.025 &&
          !(g + hg >= fmLo - 0.025 && g - hg <= fmHi + 0.025)
        ) {
          const key = `gmean-exact:${tbl.startLine}:${r}:${gNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ml-gmean-exact-${findings.length + 1}`,
              detector: "ml_mcc_gmean_fbeta",
              label: `G-Mean contradicts √(Sens·Spec) (${rowLabel})`,
              severity: Math.abs(g - gMid) > 0.06 ? "CRITICAL" : "HIGH",
              excerpt: `${rowLabel}: Sens=${row[sensCol]}, Spec=${row[specCol]}, G-Mean=${row[gmeanCol]}`,
              reported: `G-Mean = ${gNum.raw}${unit}`,
              computed: `√(Sens·Spec) = ${(gMid * scale).toFixed(2)}${unit}`,
              explanation: `From Sensitivity (${row[sensCol]}) and Specificity (${row[specCol]}), G-Mean = √(Sens·Spec) = ${(gMid * scale).toFixed(2)}${unit}, contradicting printed ${gNum.raw}${unit}.`,
              assumption:
                "Applies to single-evaluation binary G-Mean = √(Sensitivity·Specificity) without cross-fold averaging.",
            });
          }
        }
      }
    }

    if (fbetaCols.length > 0 && precCol !== -1 && sensCol !== -1) {
      for (const fb of fbetaCols) {
        const hdrPct =
          /%/.test(fb.hdr) ||
          /%/.test(tbl.headers[precCol] ?? "") ||
          /%/.test(tbl.headers[sensCol] ?? "");
        for (let r = 0; r < tbl.rows.length; r++) {
          const row = tbl.rows[r] ?? [];
          const rowLabel = (row[0] ?? `Row ${r + 1}`).slice(0, 60);
          if (isSummaryOrDispersionRow(rowLabel)) continue;
          const fRawCell = row[fb.col] ?? "";
          const pRawCell = row[precCol] ?? "";
          const rRawCell = row[sensCol] ?? "";
          const fNum = parseLeadingNum(fRawCell);
          const pNum = parseLeadingNum(pRawCell);
          const rNum = parseLeadingNum(rRawCell);
          if (!fNum || !pNum || !rNum) continue;
          const scaled = normalizeUnitScale([fNum, pNum, rNum], hdrPct);
          if (!scaled) continue;
          const { scale, unit } = scaled;
          const f = fNum.val / scale;
          const p = pNum.val / scale;
          const rec = rNum.val / scale;
          if (p <= 0.01 || rec <= 0.01 || f <= 0.01) continue;
          const fSd = parseSdSpread(fRawCell);
          const pSd = parseSdSpread(pRawCell);
          const rSd = parseSdSpread(rRawCell);
          const hasMultiRunSd = fSd !== null && (rSd !== null || pSd !== null);
          if (
            hasMultiRunSd &&
            ((rSd !== null && rSd / scale > rec) || (pSd !== null && pSd / scale > p))
          ) {
            continue;
          }
          const hp = pNum.halfUlp / scale;
          const hr = rNum.halfUlp / scale;
          const hf = fNum.halfUlp / scale;
          const fbHi = computeFBeta(Math.min(1, p + hp), Math.min(1, rec + hr), fb.beta);
          const fbMid = computeFBeta(Math.min(1, p), Math.min(1, rec), fb.beta);
          const tol = fNum.hasSpread || pNum.hasSpread || rNum.hasSpread ? 0.015 : 0.01;
          if (f - hf > fbHi + tol) {
            const key = `fbeta:${tbl.startLine}:${r}:${fb.beta}:${fNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `ml-fbeta-upper-${findings.length + 1}`,
                detector: "ml_mcc_gmean_fbeta",
                label: `F${fb.beta} exceeds weighted harmonic upper bound (${rowLabel})`,
                severity: f - fbMid > 0.03 ? "CRITICAL" : "HIGH",
                excerpt: `${rowLabel}: P=${row[precCol]}, R=${row[sensCol]}, ${fb.hdr}=${row[fb.col]}`,
                reported: `F${fb.beta} = ${fNum.raw}${unit}`,
                computed: `F${fb.beta} ≤ (1+${fb.beta * fb.beta})PR/(${fb.beta * fb.beta}P+R) = ${(fbMid * scale).toFixed(2)}${unit}`,
                explanation: `By concavity of the weighted harmonic mean, F${fb.beta} cannot exceed ${(fbMid * scale).toFixed(2)}${unit} given Precision = ${row[precCol]} and Recall = ${row[sensCol]} (even under k-fold or macro averaging).`,
                assumption:
                  "Applies when Precision, Recall, and F_beta come from the same classifier evaluation.",
              });
            }
          }
        }
      }
    }
  }

  const sentences = norm.split(/(?<=[.;\n])\s+|\n{2,}/);
  for (const rawSent of sentences) {
    const sent = rawSent.trim();
    if (sent.length < 20 || sent.length > 500 || sent.includes("\t")) continue;
    if (hasComparisonProseCue(sent) || MULTICLASS_CUE_RE.test(sent)) continue;

    const sensM = sent.match(
      /\b(?:sensitivity|recall|TPR)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
    );
    const specM = sent.match(
      /\b(?:specificity|TNR)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
    );
    const balM = sent.match(
      /\b(?:balanced\s+accuracy|BACC|BAC)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
    );
    if (sensM?.[1] && specM?.[1] && balM?.[1]) {
      const sNum = parseNum(`${sensM[1]}${sensM[2] ?? ""}`);
      const spNum = parseNum(`${specM[1]}${specM[2] ?? ""}`);
      const bNum = parseNum(`${balM[1]}${balM[2] ?? ""}`);
      if (sNum && spNum && bNum) {
        const scaled = normalizeUnitScale([sNum, spNum, bNum], false);
        if (scaled) {
          const { scale, unit } = scaled;
          const s = sNum.val / scale;
          const sp = spNum.val / scale;
          const b = bNum.val / scale;
          const expected = computeBalancedAccuracy(s, sp);
          const slack = (sNum.halfUlp + spNum.halfUlp) / (2 * scale) + bNum.halfUlp / scale;
          const gap = Math.abs(b - expected);
          if (gap > slack + 0.015) {
            const key = `prose-balacc:${sNum.raw}:${spNum.raw}:${bNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `ml-prose-balacc-${findings.length + 1}`,
                detector: "ml_mcc_gmean_fbeta",
                label: "Prose balanced accuracy contradicts (Sens + Spec) / 2",
                severity: gap > 0.03 ? "CRITICAL" : "HIGH",
                excerpt: sent.slice(0, 220),
                reported: `Balanced accuracy = ${bNum.raw}${unit}`,
                computed: `(Sens + Spec)/2 = ${(expected * scale).toFixed(2)}${unit}`,
                explanation: `Binary balanced accuracy is the exact linear average (Sensitivity + Specificity) / 2 = ${(expected * scale).toFixed(2)}${unit} (holding even under k-fold CV averaging), contradicting printed ${bNum.raw}${unit}.`,
                assumption:
                  "Applies to binary balanced accuracy defined as (Sensitivity + Specificity) / 2 on the same evaluation set.",
              });
            }
          }
        }
      }
    }

    const gM = sent.match(
      /\b(?:G-?mean|geometric\s+mean)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
    );
    if (sensM?.[1] && specM?.[1] && gM?.[1] && !/\b(?:precision|ppv)\b/i.test(sent)) {
      const sNum = parseNum(`${sensM[1]}${sensM[2] ?? ""}`);
      const spNum = parseNum(`${specM[1]}${specM[2] ?? ""}`);
      const gNum = parseNum(`${gM[1]}${gM[2] ?? ""}`);
      if (sNum && spNum && gNum) {
        const scaled = normalizeUnitScale([sNum, spNum, gNum], false);
        if (scaled) {
          const { scale, unit } = scaled;
          const s = sNum.val / scale;
          const sp = spNum.val / scale;
          const g = gNum.val / scale;
          const hs = sNum.halfUlp / scale;
          const hsp = spNum.halfUlp / scale;
          const hg = gNum.halfUlp / scale;
          const gHi = computeGMean(Math.min(1, s + hs), Math.min(1, sp + hsp));
          const gMid = computeGMean(Math.min(1, s), Math.min(1, sp));
          if (g - hg > gHi + 0.012) {
            const key = `prose-gmean:${sNum.raw}:${spNum.raw}:${gNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `ml-prose-gmean-${findings.length + 1}`,
                detector: "ml_mcc_gmean_fbeta",
                label: "Prose G-Mean exceeds √(Sens·Spec) upper bound",
                severity: g - gMid > 0.03 ? "CRITICAL" : "HIGH",
                excerpt: sent.slice(0, 220),
                reported: `G-Mean = ${gNum.raw}${unit}`,
                computed: `≤ √(Sens·Spec) = ${(gMid * scale).toFixed(2)}${unit}`,
                explanation: `Reported G-Mean (${gNum.raw}${unit}) exceeds the concave upper bound √(Sens·Spec) = ${(gMid * scale).toFixed(2)}${unit}.`,
                assumption:
                  "Applies when Sensitivity, Specificity, and G-Mean refer to the same binary classifier evaluation.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

const MULTILABEL_CUE_RE =
  /\b(?:multi-?label|multilabel|multi-?tag|named\s+entity|\bNER\b|entity-?level|span-?level|object\s+detection|\bmAP\b|detection|segmentation|token-?level|annotation|overlapping\s+labels?)\b/i;

export function scanMlMulticlassAveraging(
  text: string,
  preNorm?: string,
  preTables?: ParsedTabTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = preNorm ?? normalizeText(text);
  const tables = preTables ?? (norm.includes("\t") ? extractTabTables(norm) : []);
  const docIsMultilabel = MULTILABEL_CUE_RE.test(norm);

  for (const tbl of tables) {
    const tblCtx = `${tbl.caption} ${tbl.headers.join(" ")}`;
    const isMultilabelTbl = MULTILABEL_CUE_RE.test(tblCtx) || docIsMultilabel;

    let precCol = -1;
    let recCol = -1;
    let f1Col = -1;
    let supCol = -1;
    let microPCol = -1;
    let microRCol = -1;
    let microF1Col = -1;
    let accCol = -1;

    for (let c = 0; c < tbl.headers.length; c++) {
      const h = tbl.headers[c] ?? "";
      if (SKIP_ML_COL_RE.test(h)) continue;
      const hl = cleanHdr(h);
      if (/\bmicro\b/i.test(hl)) {
        if (microPCol === -1 && /\b(?:precision|prec\.?)\b/i.test(hl)) microPCol = c;
        else if (microRCol === -1 && /\b(?:recall|rec\.?|sensitivity)\b/i.test(hl)) microRCol = c;
        else if (microF1Col === -1 && /\b(?:f1|f-?score|f-?measure)\b/i.test(hl)) microF1Col = c;
      } else {
        if (precCol === -1 && /^(?:precision|prec\.?|ppv)(?:\s*\([^)]*\))?$/i.test(hl)) precCol = c;
        else if (recCol === -1 && /^(?:recall|rec\.?|sensitivity|sens\.?)(?:\s*\([^)]*\))?$/i.test(hl)) recCol = c;
        else if (f1Col === -1 && /^(?:f1(?:\s*[- ]?(?:score|measure|index))?|f-?measure)(?:\s*\([^)]*\))?$/i.test(hl)) f1Col = c;
        else if (supCol === -1 && /^(?:support|samples?|count|instances?|cases?|n)(?:\s*\([^)]*\))?$/i.test(hl)) supCol = c;
        else if (accCol === -1 && /^(?:accuracy|acc\.?)(?:\s*\([^)]*\))?$/i.test(hl)) accCol = c;
      }
    }

    if (microPCol !== -1 && microRCol !== -1 && microF1Col !== -1) {
      const hdrPct =
        /%/.test(tbl.headers[microPCol] ?? "") ||
        /%/.test(tbl.headers[microRCol] ?? "") ||
        /%/.test(tbl.headers[microF1Col] ?? "");
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const rowLabel = (row[0] ?? `Row ${r + 1}`).slice(0, 60);
        if (isSummaryOrDispersionRow(rowLabel)) continue;
        const mp = parseLeadingNum(row[microPCol] ?? "");
        const mr = parseLeadingNum(row[microRCol] ?? "");
        const mf = parseLeadingNum(row[microF1Col] ?? "");
        if (!mp || !mr || !mf || mp.hasSpread || mr.hasSpread || mf.hasSpread) continue;
        const scaled = normalizeUnitScale([mp, mr, mf], hdrPct);
        if (!scaled) continue;
        const { scale, unit } = scaled;
        const p = mp.val / scale;
        const rec = mr.val / scale;
        const f1 = mf.val / scale;
        if (p <= 0.01 || rec <= 0.01 || f1 <= 0.01) continue;
        const hp = mp.halfUlp / scale;
        const hr = mr.halfUlp / scale;
        const hf = mf.halfUlp / scale;

        const hmLo = computeFBeta(Math.max(1e-6, p - hp), Math.max(1e-6, rec - hr), 1);
        const hmHi = computeFBeta(Math.min(1, p + hp), Math.min(1, rec + hr), 1);
        const hmMid = computeFBeta(p, rec, 1);
        if (f1 + hf < hmLo - 0.012 || f1 - hf > hmHi + 0.012) {
          const key = `micro-f1-hm:${tbl.startLine}:${r}:${mp.raw}:${mr.raw}:${mf.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ml-micro-f1-${findings.length + 1}`,
              detector: "ml_multiclass_averaging",
              label: `Micro-F1 contradicts harmonic mean of Micro-P and Micro-R (${rowLabel})`,
              severity: Math.abs(f1 - hmMid) > 0.03 ? "CRITICAL" : "HIGH",
              excerpt: `${rowLabel}: Micro-P=${row[microPCol]}, Micro-R=${row[microRCol]}, Micro-F1=${row[microF1Col]}`,
              reported: `Micro-F1 = ${mf.raw}${unit}`,
              computed: `2·Micro-P·Micro-R/(Micro-P+Micro-R) = ${(hmMid * scale).toFixed(3)}${unit}`,
              explanation: `Micro-F1 is computed from pooled TP/FP/FN counts and must strictly equal the harmonic mean of Micro-Precision (${mp.raw}${unit}) and Micro-Recall (${mr.raw}${unit}), i.e., ${(hmMid * scale).toFixed(3)}${unit}, contradicting reported ${mf.raw}${unit}.`,
              assumption:
                "Applies to both single-label and multi-label micro-averaged classification metrics on one evaluation set.",
            });
          }
        }

        if (!isMultilabelTbl && Math.abs(p - rec) > hp + hr + 0.015) {
          const key = `micro-eq:${tbl.startLine}:${r}:${mp.raw}:${mr.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ml-micro-eq-${findings.length + 1}`,
              detector: "ml_multiclass_averaging",
              label: `Single-label Micro-Precision differs from Micro-Recall (${rowLabel})`,
              severity: Math.abs(p - rec) > 0.04 ? "CRITICAL" : "HIGH",
              excerpt: `${rowLabel}: Micro-P=${row[microPCol]}, Micro-R=${row[microRCol]}, Micro-F1=${row[microF1Col]}`,
              reported: `Micro-P = ${mp.raw}${unit}, Micro-R = ${mr.raw}${unit}`,
              computed: "Micro-P = Micro-R = Micro-F1 = Accuracy",
              explanation: `In single-label multi-class classification, every false positive for one class is a false negative for another (ΣFP = ΣFN), forcing Micro-Precision = Micro-Recall = Micro-F1 = Accuracy. Printed values differ by ${(Math.abs(p - rec) * scale).toFixed(2)}${unit}.`,
              assumption:
                "Applies to mutually exclusive single-label multi-class classification (not multi-label or object detection).",
            });
          }
        }
      }
    }

    if (precCol === -1 || recCol === -1 || f1Col === -1) continue;
    const hdrPct =
      /%/.test(tbl.headers[precCol] ?? "") ||
      /%/.test(tbl.headers[recCol] ?? "") ||
      /%/.test(tbl.headers[f1Col] ?? "");

    const macroRowIdx = tbl.rows.findIndex((r) =>
      /^(?:macro(?:\s+avg\.?|\s+average|\s+mean)?|unweighted\s+avg\.?)$/i.test((r[0] ?? "").trim()),
    );
    const weightedRowIdx = tbl.rows.findIndex((r) =>
      /^(?:weighted(?:\s+avg\.?|\s+average|\s+mean)?)$/i.test((r[0] ?? "").trim()),
    );
    const microRowIdx = tbl.rows.findIndex((r) =>
      /^(?:micro(?:\s+avg\.?|\s+average|\s+mean)?)$/i.test((r[0] ?? "").trim()),
    );
    const accRowIdx = tbl.rows.findIndex((r) =>
      /^(?:accuracy|overall\s+accuracy|total\s+accuracy)$/i.test((r[0] ?? "").trim()),
    );

    if (macroRowIdx === -1 && weightedRowIdx === -1 && microRowIdx === -1) continue;
    const firstSummaryIdx = Math.min(
      ...[macroRowIdx, weightedRowIdx, microRowIdx, accRowIdx].filter((x) => x >= 0),
    );
    if (firstSummaryIdx < 2) continue;

    if (/\b(?:top-?\d+|selected|subset|abbreviated|representative)\b/i.test(tbl.caption)) {
      continue;
    }

    interface ClassMetricRow {
      label: string;
      p: NumVal;
      r: NumVal;
      f1: NumVal;
      sup: number | null;
    }
    const classRows: ClassMetricRow[] = [];
    let allClean = true;
    for (let r = 0; r < firstSummaryIdx; r++) {
      const row = tbl.rows[r] ?? [];
      const lbl = (row[0] ?? "").trim();
      if (!lbl || /^(?:class|label|category|model|metric)$/i.test(lbl)) continue;
      if (isSummaryOrDispersionRow(lbl)) {
        allClean = false;
        break;
      }
      const p = parseLeadingNum(row[precCol] ?? "");
      const rec = parseLeadingNum(row[recCol] ?? "");
      const f1 = parseLeadingNum(row[f1Col] ?? "");
      if (!p || !rec || !f1 || p.hasSpread || rec.hasSpread || f1.hasSpread) {
        allClean = false;
        break;
      }
      const sup = supCol !== -1 ? parseIntCell(row[supCol] ?? "") : null;
      classRows.push({ label: lbl, p, r: rec, f1, sup });
    }
    if (!allClean || classRows.length < 2) continue;

    const allClassNums = classRows.flatMap((c) => [c.p, c.r, c.f1]);
    const classScale = normalizeUnitScale(allClassNums, hdrPct);
    if (!classScale) continue;
    const { scale, unit } = classScale;

    if (macroRowIdx !== -1) {
      const mRow = tbl.rows[macroRowIdx] ?? [];
      const mP = parseLeadingNum(mRow[precCol] ?? "");
      const mR = parseLeadingNum(mRow[recCol] ?? "");
      const mF1 = parseLeadingNum(mRow[f1Col] ?? "");
      const k = classRows.length;
      if (mP && mR && mF1 && !mP.hasSpread && !mR.hasSpread && !mF1.hasSpread) {
        const mScale = normalizeUnitScale([mP, mR, mF1], hdrPct || scale === 100);
        if (mScale && mScale.scale === scale) {
          const avgP = classRows.reduce((s, c) => s + c.p.val / scale, 0) / k;
          const avgR = classRows.reduce((s, c) => s + c.r.val / scale, 0) / k;
          const avgF1 = classRows.reduce((s, c) => s + c.f1.val / scale, 0) / k;
          const hmMacro = computeFBeta(avgP, avgR, 1);

          const slackP =
            classRows.reduce((s, c) => s + c.p.halfUlp / scale, 0) / k + mP.halfUlp / scale;
          const slackR =
            classRows.reduce((s, c) => s + c.r.halfUlp / scale, 0) / k + mR.halfUlp / scale;
          const slackF1 =
            classRows.reduce((s, c) => s + c.f1.halfUlp / scale, 0) / k + mF1.halfUlp / scale;

          const pRep = mP.val / scale;
          const rRep = mR.val / scale;
          const fRep = mF1.val / scale;

          const checks: Array<{ name: string; rep: number; repRaw: string; exp: number; slack: number; altExp?: number }> = [
            { name: "Macro Precision", rep: pRep, repRaw: mP.raw, exp: avgP, slack: slackP },
            { name: "Macro Recall", rep: rRep, repRaw: mR.raw, exp: avgR, slack: slackR },
            { name: "Macro F1", rep: fRep, repRaw: mF1.raw, exp: avgF1, slack: slackF1, altExp: hmMacro },
          ];
          for (const chk of checks) {
            const diffMain = Math.abs(chk.rep - chk.exp);
            const diffAlt = chk.altExp !== undefined ? Math.abs(chk.rep - chk.altExp) : Infinity;
            const minDiff = Math.min(diffMain, diffAlt);
            if (minDiff > chk.slack + 0.015) {
              const key = `macro-replay:${tbl.startLine}:${chk.name}:${chk.repRaw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `ml-macro-replay-${findings.length + 1}`,
                  detector: "ml_multiclass_averaging",
                  label: `${chk.name} contradicts mean of per-class rows`,
                  severity: minDiff > 0.04 ? "CRITICAL" : "HIGH",
                  excerpt: `${mRow[0]}: P=${mRow[precCol]}, R=${mRow[recCol]}, F1=${mRow[f1Col]} (across ${k} classes)`,
                  reported: `${chk.name} = ${chk.repRaw}${unit}`,
                  computed: `Mean of ${k} classes = ${(chk.exp * scale).toFixed(3)}${unit}${chk.altExp !== undefined ? ` (harmonic variant = ${(chk.altExp * scale).toFixed(3)}${unit})` : ""}`,
                  explanation: `Averaging the ${k} printed class rows gives ${chk.name} = ${(chk.exp * scale).toFixed(3)}${unit}, which contradicts reported ${chk.repRaw}${unit} by ${(diffMain * scale).toFixed(2)}${unit}.`,
                  assumption:
                    "Applies when all classes included in the macro average are listed in the classification report table.",
                });
              }
            }
          }
        }
      }
    }

    if (weightedRowIdx !== -1 && supCol !== -1 && classRows.every((c) => c.sup !== null && c.sup > 0)) {
      const wRow = tbl.rows[weightedRowIdx] ?? [];
      const totalSup = classRows.reduce((s, c) => s + (c.sup ?? 0), 0);
      const printedSup = parseIntCell(wRow[supCol] ?? "");
      if (printedSup !== null && printedSup !== totalSup) {
        const key = `weighted-sup:${tbl.startLine}:${printedSup}:${totalSup}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `ml-support-sum-${findings.length + 1}`,
            detector: "ml_multiclass_averaging",
            label: "Classification report total support contradicts sum of class supports",
            severity: "CRITICAL",
            excerpt: `${wRow[0]}: printed support = ${printedSup}, sum of ${classRows.length} class supports = ${totalSup}`,
            reported: `Total support = ${printedSup}`,
            computed: `Σ class supports = ${totalSup}`,
            explanation: `The printed class support counts sum to ${totalSup}, contradicting the summary row support of ${printedSup}.`,
            assumption:
              "Applies when the classification report lists all mutually exclusive evaluation classes.",
          });
        }
      }

      if (printedSup === null || printedSup === totalSup) {
        const wP = parseLeadingNum(wRow[precCol] ?? "");
        const wR = parseLeadingNum(wRow[recCol] ?? "");
        const wF1 = parseLeadingNum(wRow[f1Col] ?? "");
        if (wP && wR && wF1 && !wP.hasSpread && !wR.hasSpread && !wF1.hasSpread) {
          const wRowIsDec =
            scale === 100 &&
            !wP.isPercent &&
            !wR.isPercent &&
            !wF1.isPercent &&
            wP.val <= 1.005 &&
            wR.val <= 1.005 &&
            wF1.val <= 1.005;
          const wEffScale = wRowIsDec ? 1 : scale;
          const wScale = wRowIsDec
            ? { scale: 1 as const, unit: "" as const }
            : normalizeUnitScale([wP, wR, wF1], hdrPct || scale === 100);
          if (wScale && wScale.scale === wEffScale && totalSup > 0) {
            const expWP = classRows.reduce((s, c) => s + (c.p.val / scale) * (c.sup ?? 0), 0) / totalSup;
            const expWR = classRows.reduce((s, c) => s + (c.r.val / scale) * (c.sup ?? 0), 0) / totalSup;
            const expWF1 = classRows.reduce((s, c) => s + (c.f1.val / scale) * (c.sup ?? 0), 0) / totalSup;
            const slackP =
              classRows.reduce((s, c) => s + (c.p.halfUlp / scale) * (c.sup ?? 0), 0) / totalSup +
              wP.halfUlp / wEffScale;
            const slackR =
              classRows.reduce((s, c) => s + (c.r.halfUlp / scale) * (c.sup ?? 0), 0) / totalSup +
              wR.halfUlp / wEffScale;
            const slackF1 =
              classRows.reduce((s, c) => s + (c.f1.halfUlp / scale) * (c.sup ?? 0), 0) / totalSup +
              wF1.halfUlp / wEffScale;

            const wChecks = [
              { name: "Weighted Precision", rep: wP.val / wEffScale, raw: wP.raw, exp: expWP, slack: slackP },
              { name: "Weighted Recall", rep: wR.val / wEffScale, raw: wR.raw, exp: expWR, slack: slackR },
              { name: "Weighted F1", rep: wF1.val / wEffScale, raw: wF1.raw, exp: expWF1, slack: slackF1 },
            ];
            for (const chk of wChecks) {
              const diff = Math.abs(chk.rep - chk.exp);
              if (diff > chk.slack + 0.015) {
                const key = `weighted-replay:${tbl.startLine}:${chk.name}:${chk.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `ml-weighted-replay-${findings.length + 1}`,
                    detector: "ml_multiclass_averaging",
                    label: `${chk.name} contradicts support-weighted average of classes`,
                    severity: diff > 0.04 ? "CRITICAL" : "HIGH",
                    excerpt: `${wRow[0]}: P=${wRow[precCol]}, R=${wRow[recCol]}, F1=${wRow[f1Col]} (N=${totalSup})`,
                    reported: `${chk.name} = ${chk.raw}${unit}`,
                    computed: `Support-weighted mean = ${(chk.exp * scale).toFixed(3)}${unit} (N = ${totalSup})`,
                    explanation: `Weighting the ${classRows.length} class rows by their printed support counts (N = ${totalSup}) yields ${chk.name} = ${(chk.exp * scale).toFixed(3)}${unit}, contradicting reported ${chk.raw}${unit}.`,
                    assumption:
                      "Applies when all classes and exact class support counts are reported in the table.",
                  });
                }
              }
            }

            if (!isMultilabelTbl && accRowIdx !== -1) {
              const aRow = tbl.rows[accRowIdx] ?? [];
              const accVal = [aRow[f1Col], aRow[recCol], aRow[precCol], aRow[1]]
                .map((x) => parseLeadingNum(x ?? ""))
                .find((x): x is NumVal => x !== null && !x.hasSpread);
              if (accVal) {
                const aScaled = normalizeUnitScale([accVal, wR], hdrPct || scale === 100);
                if (aScaled && aScaled.scale === scale) {
                  const aNum = accVal.val / scale;
                  const wrNum = wR.val / scale;
                  const gap = Math.abs(aNum - wrNum);
                  if (gap > accVal.halfUlp / scale + wR.halfUlp / scale + 0.012) {
                    const key = `acc-vs-wrec:${tbl.startLine}:${accVal.raw}:${wR.raw}`;
                    if (!seen.has(key)) {
                      seen.add(key);
                      findings.push({
                        id: `ml-acc-wrec-${findings.length + 1}`,
                        detector: "ml_multiclass_averaging",
                        label: "Classification report Accuracy contradicts Weighted Recall",
                        severity: gap > 0.03 ? "CRITICAL" : "HIGH",
                        excerpt: `Accuracy=${accVal.raw}${unit}, Weighted Recall=${wR.raw}${unit} (N=${totalSup})`,
                        reported: `Accuracy = ${accVal.raw}${unit}, Weighted Recall = ${wR.raw}${unit}`,
                        computed: "Accuracy = Weighted Recall (exact single-label identity)",
                        explanation: `In single-label multi-class classification, support-weighted recall Σ(n_c/N)·(TP_c/n_c) = ΣTP_c/N equals overall Accuracy identically. Printed values differ by ${(gap * scale).toFixed(2)}${unit}.`,
                        assumption:
                          "Applies to mutually exclusive single-label multi-class classification reports.",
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
  }

  return findings;
}

const PLS_SEM_CUE_RE =
  /\b(?:pls-?sem|smartpls|q²\s*predict|q2\s*predict|pls\s*predict|plspredict|structural\s+equation|path\s+coefficient|fornell-?larcker|htmt)\b/i;

const RELATIVE_ERR_RE =
  /\b(?:nrmse|rrmse|cv[\s-]*rmse|rel(?:ative)?\s*rmse|rmse\s*%|%\s*rmse|rmsle|log-?rmse|nmae|rmae|mae\s*%|%\s*mae|mape|smape|wmape|nmse|msle|log-?mse|mse\s*%|scaled|normalized|normalised|standardized|standardised|percent|percentage|%)\b/i;

const UNIT_SCALE_FACTOR_RE = /(?:×|x|\*)\s*10\s*[\^−–-]|10\s*[−–-]\d|e[−–-]\d|\(\s*10[−–-]\d\s*\)/i;

const QUANTUM_CHEM_GEOM_RE =
  /\b(?:ccsd\(?t\)?|ccsd|mp2|mp4|b3lyp|pbe0|m06-?2x|wb97x|ωb97x|dsdpbep86|aug-cc-pv[dtq5]z|cc-pv[dtq5]z|def2-?[stq]zvp|6-311?\+?g|basis\s+set|z-?matrix|bond\s+length|interatomic|dihedral|torsion|cartesian|hartree|angstrom|bohr)\b/i;

const RMSE_HDR_RE = /^(?:root\s+mean\s+square(?:d)?\s+error|rmse)(?:\s*\([^)]*\))?$/i;
const MAE_HDR_RE = /^(?:mean\s+absolute\s+error|mae)(?:\s*\([^)]*\))?$/i;
const MSE_HDR_RE = /^(?:mean\s+square(?:d)?\s+error|mse)(?:\s*\([^)]*\))?$/i;
const R2_HDR_RE = /^(?:r\s*²|r2|r\^2|r-?squared|coef(?:ficient)?\s+of\s+determination)(?:\s*\([^)]*\))?$/i;

function extractUnitParen(hdr: string): string {
  const m = hdr.match(/\(([^)]{1,24})\)/);
  return m?.[1] ? m[1].trim().toLowerCase() : "";
}

function pairMetricCols(aCols: number[], bCols: number[]): Array<[number, number]> {
  if (aCols.length === 1 && bCols.length === 1) {
    const a0 = aCols[0];
    const b0 = bCols[0];
    return a0 !== undefined && b0 !== undefined ? [[a0, b0]] : [];
  }
  if (aCols.length > 0 && aCols.length === bCols.length) {
    const out: Array<[number, number]> = [];
    for (let idx = 0; idx < aCols.length; idx++) {
      const a = aCols[idx];
      const b = bCols[idx];
      if (a !== undefined && b !== undefined) out.push([a, b]);
    }
    return out;
  }
  return [];
}

export function scanMlRegressionMetrics(
  text: string,
  preNorm?: string,
  preTables?: ParsedTabTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = preNorm ?? normalizeText(text);
  const tables = preTables ?? (norm.includes("\t") ? extractTabTables(norm) : []);
  const docIsCvOrAvg = CV_OR_AVG_CUE_RE.test(norm);

  for (const tbl of tables) {
    const tblCtx = `${tbl.caption} ${tbl.headers.join(" ")}`;
    if (PLS_SEM_CUE_RE.test(tblCtx)) continue;
    if (/\b(?:standard\s+deviation|variance|dispersion|difference|change|improvement|ablation\s+delta)\b/i.test(tbl.caption)) {
      continue;
    }

    const colHasNegative = (col: number): boolean =>
      tbl.rows.some((row) => {
        if (row.length !== tbl.headers.length) return false;
        const v = parseLeadingNum(row[col] ?? "");
        return v !== null && v.val < -0.001;
      });

    const rmseCols: number[] = [];
    const maeCols: number[] = [];
    const mseCols: number[] = [];
    const r2Cols: number[] = [];

    for (let c = 0; c < tbl.headers.length; c++) {
      const h = (tbl.headers[c] ?? "").trim();
      if (SKIP_ML_COL_RE.test(h)) continue;
      if (RELATIVE_ERR_RE.test(h) || UNIT_SCALE_FACTOR_RE.test(h)) continue;
      const stripped = h.replace(/^(?:train(?:ing)?|test(?:ing)?|val(?:idation)?|cv|external|internal|overall|mean|average)\s+/i, "");
      if (RMSE_HDR_RE.test(stripped) && !colHasNegative(c)) rmseCols.push(c);
      else if (MAE_HDR_RE.test(stripped) && !colHasNegative(c)) maeCols.push(c);
      else if (MSE_HDR_RE.test(stripped) && !colHasNegative(c)) mseCols.push(c);
      else if (R2_HDR_RE.test(stripped) && !/\b(?:adj|adjusted|pseudo|nagelkerke|cox|mcfadden)\b/i.test(h)) {
        r2Cols.push(c);
      }
    }

    for (const [rmseCol, maeCol] of pairMetricCols(rmseCols, maeCols)) {
      const rHdr = tbl.headers[rmseCol] ?? "";
      const mHdr = tbl.headers[maeCol] ?? "";
      const rUnit = extractUnitParen(rHdr);
      const mUnit = extractUnitParen(mHdr);
      if (rUnit && mUnit && rUnit !== mUnit) continue;

      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        if (row.length !== tbl.headers.length) continue;
        const rowLabel = (row[0] ?? `Row ${r + 1}`).slice(0, 60);
        if (isSummaryOrDispersionRow(rowLabel)) continue;
        const rNum = parseLeadingNum(row[rmseCol] ?? "");
        const mNum = parseLeadingNum(row[maeCol] ?? "");
        if (!rNum || !mNum || rNum.isPercent !== mNum.isPercent) continue;
        if (rNum.val <= 0 || mNum.val <= 0) continue;

        const rHi = rNum.val + rNum.halfUlp;
        const mLo = mNum.val - mNum.halfUlp;
        const absTol = Math.max(0.004, 0.015 * mNum.val);
        if (rHi < mLo - absTol) {
          const key = `rmse<mae:${tbl.startLine}:${r}:${rNum.raw}:${mNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            const relGap = ((mNum.val - rNum.val) / mNum.val) * 100;
            findings.push({
              id: `ml-rmse-lt-mae-${findings.length + 1}`,
              detector: "ml_regression_metrics",
              label: `Regression RMSE < MAE violates Cauchy-Schwarz inequality (${rowLabel})`,
              severity: relGap > 5 ? "CRITICAL" : "HIGH",
              excerpt: `${rowLabel}: ${rHdr}=${row[rmseCol]}, ${mHdr}=${row[maeCol]}`,
              reported: `RMSE = ${rNum.raw}, MAE = ${mNum.raw}`,
              computed: `RMSE ≥ MAE (must be ≥ ${mNum.raw})`,
              explanation: `By the Cauchy-Schwarz / Jensen inequality, √(mean(eᵢ²)) ≥ mean(|eᵢ|) holds on every dataset and every k-fold CV average. Printed RMSE (${rNum.raw}) is ${relGap.toFixed(1)}% smaller than MAE (${mNum.raw}).`,
              assumption:
                "Applies when RMSE and MAE are computed on the same prediction errors in the same units.",
            });
          }
        }
      }
    }

    const isCvTable = CV_OR_AVG_CUE_RE.test(tblCtx);
    for (const [mseCol, rmseCol] of pairMetricCols(mseCols, rmseCols)) {
      const mHdr = tbl.headers[mseCol] ?? "";
      const rHdr = tbl.headers[rmseCol] ?? "";
      if (UNIT_SCALE_FACTOR_RE.test(mHdr) || UNIT_SCALE_FACTOR_RE.test(rHdr)) continue;

      const hdrIsAvg = /\b(?:mean|average|avg|cv)\b/i.test(`${mHdr} ${rHdr}`);
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        if (row.length !== tbl.headers.length) continue;
        const rowLabel = (row[0] ?? `Row ${r + 1}`).slice(0, 60);
        if (isSummaryOrDispersionRow(rowLabel)) continue;
        const mNum = parseLeadingNum(row[mseCol] ?? "");
        const rNum = parseLeadingNum(row[rmseCol] ?? "");
        if (!mNum || !rNum || mNum.isPercent || rNum.isPercent) continue;
        if (mNum.val <= 0 || rNum.val <= 0) continue;

        const rLo = Math.max(0, rNum.val - rNum.halfUlp);
        const rHi = rNum.val + rNum.halfUlp;
        const expLo = rLo * rLo;
        const expHi = rHi * rHi;
        const expMid = computeMseFromRmse(rNum.val);
        const mLo = Math.max(0, mNum.val - mNum.halfUlp);
        const mHi = mNum.val + mNum.halfUlp;

        const belowJensen = mHi < expLo - Math.max(0.003, 0.025 * expMid);
        const aboveExact =
          !isCvTable &&
          !docIsCvOrAvg &&
          !hdrIsAvg &&
          !mNum.hasSpread &&
          !rNum.hasSpread &&
          mLo > expHi + Math.max(0.005, 0.035 * expMid);

        if (belowJensen || aboveExact) {
          const ratio = Math.max(mNum.val / expMid, expMid / mNum.val);
          if (ratio < 1.04) continue;
          const powerTenRatio = Math.log10(ratio);
          if (Math.abs(powerTenRatio - Math.round(powerTenRatio)) < 0.02 && Math.round(powerTenRatio) >= 2) {
            continue;
          }
          const key = `mse-rmse2:${tbl.startLine}:${r}:${mNum.raw}:${rNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ml-mse-rmse-${findings.length + 1}`,
              detector: "ml_regression_metrics",
              label: belowJensen
                ? `Regression MSE < RMSE² violates Jensen inequality (${rowLabel})`
                : `Regression MSE contradicts RMSE² (${rowLabel})`,
              severity: ratio > 1.15 ? "CRITICAL" : "HIGH",
              excerpt: `${rowLabel}: ${mHdr}=${row[mseCol]}, ${rHdr}=${row[rmseCol]}`,
              reported: `MSE = ${mNum.raw}, RMSE = ${rNum.raw}`,
              computed: `RMSE² = ${expMid.toFixed(Math.max(mNum.decimals, 3))} (√MSE = ${computeRmseFromMse(mNum.val).toFixed(Math.max(rNum.decimals, 3))})`,
              explanation: belowJensen
                ? `Because x² is strictly convex, MSE = mean(RMSE²) ≥ (mean(RMSE))² = ${expMid.toFixed(4)} holds even under k-fold averaging. Reported MSE (${mNum.raw}) is strictly below RMSE² (${expMid.toFixed(4)}).`
                : `On a single evaluation set, MSE must equal RMSE² = ${expMid.toFixed(4)}, contradicting reported MSE = ${mNum.raw}.`,
              assumption:
                "Applies when MSE and RMSE are computed on the same unscaled target variable in matching units.",
              proof: buildVerifiedProof("product", [rNum.val, rNum.val], mNum.raw),
            });
          }
        }
      }
    }

    const isPermanovaOrAnovaTable =
      /\b(?:sumsofsqs|sumofsqs|f\.model|pr\s*\(\s*>\s*f\s*\)|permanova|adonis2?|pairwise\.adonis)\b/i.test(
        tblCtx,
      ) ||
      (tbl.headers.some((hdr) => /^(?:df|d\.f\.)$/i.test(hdr.trim())) &&
        tbl.headers.some((hdr) => /^(?:f|f\.model|f[- ]?val(?:ue)?|pr\s*\(\s*>\s*f\s*\))$/i.test(hdr.trim())));

    const isQuantumChemGeomTable =
      QUANTUM_CHEM_GEOM_RE.test(tblCtx) ||
      tbl.rows.some((row) => QUANTUM_CHEM_GEOM_RE.test(row[0] ?? ""));
    const hasR1OrR3Col = tbl.headers.some((hdr) => /^R\s*[13]$/i.test(hdr.trim()));

    for (const r2Col of r2Cols) {
      if (isPermanovaOrAnovaTable || isQuantumChemGeomTable) continue;
      const h = tbl.headers[r2Col] ?? "";
      if (hasR1OrR3Col && /^R2$/i.test(h.trim())) continue;
      if (/%/.test(h)) continue;
      const colVals = tbl.rows
        .filter((row) => row.length === tbl.headers.length)
        .map((row) => parseLeadingNum(row[r2Col] ?? ""))
        .filter((v): v is NumVal => v !== null);
      if (colVals.length === 0) continue;
      const isPctCol =
        colVals.some((v) => v.isPercent) ||
        colVals.some((v) => v.val > 2.5 && v.val <= 100.5);
      const maxAllow = isPctCol ? 100.5 : 1.005;

      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        if (row.length !== tbl.headers.length) continue;
        const rowLabel = (row[0] ?? `Row ${r + 1}`).slice(0, 60);
        if (isSummaryOrDispersionRow(rowLabel)) continue;
        const v = parseLeadingNum(row[r2Col] ?? "");
        if (!v) continue;
        if (v.val > maxAllow && (isPctCol || v.val < 2.5)) {
          const key = `r2-gt1:${tbl.startLine}:${r}:${v.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ml-r2-gt1-${findings.length + 1}`,
              detector: "ml_regression_metrics",
              label: `Coefficient of determination R² exceeds upper bound (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: `${rowLabel}: ${h}=${row[r2Col]}`,
              reported: `R² = ${v.raw}${isPctCol ? "%" : ""}`,
              computed: `R² ≤ ${isPctCol ? "100%" : "1.0"}`,
              explanation: `Because R² = 1 − SSE/SST and SSE ≥ 0, R² cannot exceed ${isPctCol ? "100%" : "1.0"}. Printed R² = ${v.raw}${isPctCol ? "%" : ""} is mathematically impossible.`,
              assumption:
                "Applies to standard coefficient of determination R² (not scaled percentage or unnormalized ratio).",
            });
          }
        }
      }
    }
  }

  const sentences = norm.split(/(?<=[.;\n])\s+|\n{2,}/);
  for (const rawSent of sentences) {
    const sent = rawSent.trim();
    if (sent.length < 18 || sent.length > 480 || sent.includes("\t")) continue;
    if (
      hasComparisonProseCue(sent) ||
      RELATIVE_ERR_RE.test(sent) ||
      PLS_SEM_CUE_RE.test(sent) ||
      UNIT_SCALE_FACTOR_RE.test(sent)
    ) {
      continue;
    }

    const rmseMatches = [
      ...sent.matchAll(
        /\bRMSE\s*(?:=|of|:|was|were|\()?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\b(?!\s*(?:%|×\s*10|x\s*10|e[+-]\d))/gi,
      ),
    ];
    const maeMatches = [
      ...sent.matchAll(
        /\bMAE\s*(?:=|of|:|was|were|\()?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\b(?!\s*(?:%|×\s*10|x\s*10|e[+-]\d))/gi,
      ),
    ];
    if (rmseMatches.length === 1 && maeMatches.length === 1) {
      const rm = rmseMatches[0];
      const mm = maeMatches[0];
      const isFloatingSuperscriptMatch = (m: RegExpMatchArray | undefined): boolean => {
        if (!m || m.index === undefined) return false;
        const full = m[0];
        const tail = sent.slice(m.index + full.length);
        return (
          /\n\s*\d+$/.test(full) &&
          (/^\s*\n\s*(?:of|=|:|was|were)\b/i.test(tail) ||
            /^\s*(?:[-−–]\s*\d+\s*)?\n\s*\d+(?:\.\d+)?/.test(tail))
        );
      };
      if (isFloatingSuperscriptMatch(rm) || isFloatingSuperscriptMatch(mm)) {
        continue;
      }
      const dist = Math.abs((rm?.index ?? 0) - (mm?.index ?? 0));
      const between = sent.slice(
        Math.min(rm?.index ?? 0, mm?.index ?? 0),
        Math.max(rm?.index ?? 0, mm?.index ?? 0),
      );
      if (dist <= 90 && !/\)\s+and\s+[a-z]/i.test(between)) {
        const rNum = parseNum(rm?.[1] ?? "");
        const mNum = parseNum(mm?.[1] ?? "");
        if (rNum && mNum && rNum.val > 0 && mNum.val > 0) {
          const absTol = Math.max(0.004, 0.015 * mNum.val);
          if (rNum.val + rNum.halfUlp < mNum.val - mNum.halfUlp - absTol) {
            const key = `prose-rmse<mae:${rNum.raw}:${mNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `ml-prose-rmse-lt-mae-${findings.length + 1}`,
                detector: "ml_regression_metrics",
                label: "Prose RMSE < MAE violates Cauchy-Schwarz inequality",
                severity: (mNum.val - rNum.val) / mNum.val > 0.05 ? "CRITICAL" : "HIGH",
                excerpt: sent.slice(0, 220),
                reported: `RMSE = ${rNum.raw}, MAE = ${mNum.raw}`,
                computed: `RMSE ≥ MAE (must be ≥ ${mNum.raw})`,
                explanation: `On any dataset or k-fold average, RMSE cannot be strictly smaller than MAE; reported RMSE = ${rNum.raw} < MAE = ${mNum.raw}.`,
                assumption:
                  "Applies when both RMSE and MAE refer to the same regression model and target units.",
              });
            }
          }
        }
      }
    }

    const mseMatches = [
      ...sent.matchAll(
        /\bMSE\s*(?:=|of|:|was|were|\()?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\b(?!\s*(?:%|×\s*10|x\s*10|e[+-]\d))/gi,
      ),
    ];
    if (rmseMatches.length === 1 && mseMatches.length === 1 && !CV_OR_AVG_CUE_RE.test(sent)) {
      const rm = rmseMatches[0];
      const mm = mseMatches[0];
      const dist = Math.abs((rm?.index ?? 0) - (mm?.index ?? 0));
      if (dist <= 90) {
        const rNum = parseNum(rm?.[1] ?? "");
        const mNum = parseNum(mm?.[1] ?? "");
        if (rNum && mNum && rNum.val > 0 && mNum.val > 0) {
          const expLo = Math.pow(Math.max(0, rNum.val - rNum.halfUlp), 2);
          const expMid = rNum.val * rNum.val;
          const mHi = mNum.val + mNum.halfUlp;
          if (mHi < expLo - Math.max(0.004, 0.03 * expMid) && expMid / mNum.val > 1.06) {
            const key = `prose-mse<rmse2:${mNum.raw}:${rNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `ml-prose-mse-rmse-${findings.length + 1}`,
                detector: "ml_regression_metrics",
                label: "Prose MSE < RMSE² violates Jensen inequality",
                severity: expMid / mNum.val > 1.15 ? "CRITICAL" : "HIGH",
                excerpt: sent.slice(0, 220),
                reported: `MSE = ${mNum.raw}, RMSE = ${rNum.raw}`,
                computed: `MSE ≥ RMSE² = ${expMid.toFixed(4)}`,
                explanation: `Reported MSE (${mNum.raw}) is strictly below RMSE² (${expMid.toFixed(4)}), which is impossible even under cross-validation averaging.`,
                assumption:
                  "Applies when MSE and RMSE refer to the same regression model and unscaled target units.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

const VISION_CTX_RE =
  /\b(?:psnr|ssim|image|pixel|reconstruct\w*|denois\w*|super-?resolution|deblur\w*|inpaint\w*|compress\w*|steganograph\w*|watermark\w*|mri|ct\b|radiograph|ultrasound|tomograph\w*|video|frame)\b/i;

const LM_CTX_RE =
  /\b(?:perplexity|language\s+model|\bLLM\b|transformer|token|nll|negative\s+log-?likelihood|cross-?entropy|corpus|wikitext|penn\s+treebank|ptb|vocab)\b/i;

const STANDARD_MAX_VALS = [1, 2, 100, 255, 1000, 1023, 4095, 65535];

export function scanMlVisionLmBenchmarks(
  text: string,
  preNorm?: string,
  preTables?: ParsedTabTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = preNorm ?? normalizeText(text);
  const tables = preTables ?? (norm.includes("\t") ? extractTabTables(norm) : []);
  const docHasVision = VISION_CTX_RE.test(norm);
  const docHasLm = LM_CTX_RE.test(norm);

  for (const tbl of tables) {
    const tblCtx = `${tbl.caption} ${tbl.headers.join(" ")}`;
    if (/\b(?:standard\s+deviation|variance|dispersion|delta|difference|gain)\b/i.test(tbl.caption)) {
      continue;
    }

    let psnrCol = -1;
    let mseCol = -1;
    let ssimCol = -1;
    let pplCol = -1;
    let nllCol = -1;
    let fpsCol = -1;
    let latCol = -1;
    let latIsSeconds = false;

    for (let c = 0; c < tbl.headers.length; c++) {
      const h = (tbl.headers[c] ?? "").trim();
      if (SKIP_ML_COL_RE.test(h)) continue;
      const hl = cleanHdr(h);
      if (psnrCol === -1 && /\bpsnr\b/i.test(hl) && !/\b(?:gain|diff|delta|Δ|improv)\b/i.test(hl)) {
        psnrCol = c;
      } else if (
        mseCol === -1 &&
        !RELATIVE_ERR_RE.test(h) &&
        !UNIT_SCALE_FACTOR_RE.test(h) &&
        MSE_HDR_RE.test(hl)
      ) {
        mseCol = c;
      } else if (
        ssimCol === -1 &&
        /\b(?:ms-?)?ssim\b/i.test(hl) &&
        !/\b(?:loss|1\s*-|diff|delta|Δ|gain|improv|×|x\s*10)\b/i.test(hl)
      ) {
        ssimCol = c;
      } else if (
        pplCol === -1 &&
        /^(?:(?:test|val(?:idation)?|eval(?:uation)?|mean|avg\.?)\s+)?(?:perplexity|ppl)(?:\s*\([^)]*\))?$/i.test(
          hl,
        ) &&
        !/\b(?:pro|ai|sonar|delta|diff|Δ|gain|drop|change)\b/i.test(hl)
      ) {
        pplCol = c;
      } else if (
        nllCol === -1 &&
        /\b(?:nll|negative\s+log-?likelihood|cross-?entropy(?:\s+loss)?|ce\s+loss)\b/i.test(hl) &&
        !/\b(?:bpb|bits?\s*per\s*byte)\b/i.test(hl)
      ) {
        nllCol = c;
      } else if (
        fpsCol === -1 &&
        /\b(?:fps|frames?\s*\/\s*s(?:ec)?|frames?\s+per\s+second)\b/i.test(hl) &&
        !/\b(?:batch|throughput|input\s+frame|video\s+frame|target)\b/i.test(hl)
      ) {
        fpsCol = c;
      } else if (
        latCol === -1 &&
        /\b(?:latency|inference\s+time|time\s*\/\s*(?:img|image|frame))\b/i.test(hl) &&
        /\b(?:ms|msec|millisecond)\b/i.test(hl) &&
        !/\b(?:train\w*|epoch|total\s+time|hour|min\b|p90|p95|p99|median|max|preprocess|postprocess|nms|runtime)\b/i.test(
          hl,
        )
      ) {
        latCol = c;
        latIsSeconds = false;
      }
    }

    if (ssimCol !== -1 && (docHasVision || VISION_CTX_RE.test(tblCtx))) {
      const sHdr = tbl.headers[ssimCol] ?? "";
      const isImageFusion = /\b(?:image\s+fusion|fused\s+image|q\s*ab|scd\b|u2fusion|swinfusion|cddfuse|emfusion|ddcgan|vif\b.*mi\b)\b/i.test(
        `${tblCtx} ${norm.slice(0, 6000)}`,
      );
      const colVals = tbl.rows
        .map((row) => (row.length === tbl.headers.length ? parseLeadingNum(row[ssimCol] ?? "") : null))
        .filter((v): v is NumVal => v !== null);
      const looksLikePaperCounts =
        !/%/.test(sHdr) &&
        !colVals.some((v) => v.isPercent) &&
        colVals.length > 0 &&
        colVals.every((v) => v.decimals === 0 && v.val >= 2);
      if (looksLikePaperCounts) continue;
      const isPctCol =
        /%/.test(sHdr) ||
        colVals.some((v) => v.isPercent) ||
        colVals.some((v) => v.val > 2.5 && v.val <= 100.5);
      const maxAllow = isPctCol ? 100.5 : isImageFusion ? 2.005 : 1.005;
      const minAllow = isPctCol ? -100.5 : isImageFusion ? -2.005 : -1.005;
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        if (row.length !== tbl.headers.length) continue;
        const rowLabel = (row[0] ?? `Row ${r + 1}`).slice(0, 60);
        if (isSummaryOrDispersionRow(rowLabel)) continue;
        const v = parseLeadingNum(row[ssimCol] ?? "");
        if (!v) continue;
        if (
          (v.val > maxAllow && (isPctCol || (v.val < 2.5 && !isImageFusion))) ||
          v.val < minAllow
        ) {
          const key = `ssim-oob:${tbl.startLine}:${r}:${v.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ml-ssim-oob-${findings.length + 1}`,
              detector: "ml_vision_lm_benchmarks",
              label: `SSIM outside mathematical bounds [-1, 1] (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: `${rowLabel}: ${sHdr}=${row[ssimCol]}`,
              reported: `SSIM = ${v.raw}${isPctCol ? "%" : ""}`,
              computed: isPctCol ? "SSIM ∈ [-100%, 100%]" : "SSIM ∈ [-1, 1]",
              explanation: `The Structural Similarity Index (SSIM) is mathematically bounded in [-1, 1] (or [-100%, 100%] on percentage scale); printed SSIM = ${v.raw}${isPctCol ? "%" : ""} is impossible.`,
              assumption:
                "Applies to standard SSIM / MS-SSIM without rescaling.",
            });
          }
        }
      }
    }

    if (psnrCol !== -1 && mseCol !== -1 && (docHasVision || VISION_CTX_RE.test(tblCtx))) {
      const pHdr = tbl.headers[psnrCol] ?? "";
      const mHdr = tbl.headers[mseCol] ?? "";
      const explicit8Bit = /\b(?:8-?bit|255|uint8)\b/i.test(norm);
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const rowLabel = (row[0] ?? `Row ${r + 1}`).slice(0, 60);
        if (isSummaryOrDispersionRow(rowLabel)) continue;
        const pNum = parseLeadingNum(row[psnrCol] ?? "");
        const mNum = parseLeadingNum(row[mseCol] ?? "");
        if (!pNum || !mNum || pNum.val <= 0 || mNum.val <= 0) continue;
        if (pNum.isPercent || mNum.isPercent) continue;

        const mHi = mNum.val + mNum.halfUlp;
        const pHi = pNum.val + pNum.halfUlp;
        if (mNum.val <= 1.0) {
          const minPsnrUnit = computePsnrFromMse(mHi, 1);
          if (Number.isFinite(minPsnrUnit) && pHi < minPsnrUnit - 1.5) {
            const key = `psnr-below-unit:${tbl.startLine}:${r}:${pNum.raw}:${mNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `ml-psnr-mse-${findings.length + 1}`,
                detector: "ml_vision_lm_benchmarks",
                label: `PSNR impossibly low for reported MSE (${rowLabel})`,
                severity: minPsnrUnit - pNum.val > 4 ? "CRITICAL" : "HIGH",
                excerpt: `${rowLabel}: ${pHdr}=${row[psnrCol]}, ${mHdr}=${row[mseCol]}`,
                reported: `PSNR = ${pNum.raw} dB, MSE = ${mNum.raw}`,
                computed: `PSNR ≥ 10·log10(1²/MSE) = ${computePsnrFromMse(mNum.val, 1).toFixed(2)} dB (even at MAX=1; 8-bit MAX=255 gives ${computePsnrFromMse(mNum.val, 255).toFixed(2)} dB)`,
                explanation: `By convexity of −log₁₀(MSE), mean PSNR ≥ 10·log₁₀(MAX²/mean(MSE)) holds for every image dynamic range MAX ≥ 1. Even for normalized [0, 1] images (MAX = 1), MSE = ${mNum.raw} requires PSNR ≥ ${computePsnrFromMse(mNum.val, 1).toFixed(2)} dB, contradicting reported ${pNum.raw} dB.`,
                assumption:
                  "Applies when PSNR (dB) and MSE are measured on the same reconstructed images with dynamic range MAX ≥ 1.",
              });
            }
          }
        } else if (explicit8Bit && mNum.val > 1.0 && mNum.val < 65025) {
          const minPsnr255 = computePsnrFromMse(mHi, 255);
          const caption8Bit = /\b(?:8-?bit|255|uint8)\b/i.test(tblCtx);
          const matchesAnySmaller =
            !caption8Bit &&
            STANDARD_MAX_VALS.filter((mx) => mx < 255).some((mx) => {
              const v = computePsnrFromMse(mNum.val, mx);
              return Number.isFinite(v) && Math.abs(pNum.val - v) <= 1.2;
            });
          if (Number.isFinite(minPsnr255) && pHi < minPsnr255 - 1.8 && !matchesAnySmaller) {
            const key = `psnr-below-255:${tbl.startLine}:${r}:${pNum.raw}:${mNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `ml-psnr-255-${findings.length + 1}`,
                detector: "ml_vision_lm_benchmarks",
                label: `8-bit PSNR below Jensen lower bound for reported MSE (${rowLabel})`,
                severity: minPsnr255 - pNum.val > 4 ? "CRITICAL" : "HIGH",
                excerpt: `${rowLabel}: ${pHdr}=${row[psnrCol]}, ${mHdr}=${row[mseCol]}`,
                reported: `PSNR = ${pNum.raw} dB, MSE = ${mNum.raw}`,
                computed: `PSNR ≥ 10·log10(255²/MSE) = ${computePsnrFromMse(mNum.val, 255).toFixed(2)} dB`,
                explanation: `For 8-bit images (MAX = 255), convexity of −log₁₀(MSE) forces PSNR ≥ 10·log₁₀(255²/${mNum.raw}) = ${computePsnrFromMse(mNum.val, 255).toFixed(2)} dB, contradicting reported ${pNum.raw} dB.`,
                assumption:
                  "Applies to 8-bit image PSNR (MAX = 255) paired with unnormalized pixel MSE.",
              });
            }
          }
        }
      }
    }

    if (pplCol !== -1 && (docHasLm || LM_CTX_RE.test(tblCtx))) {
      const pplHdr = tbl.headers[pplCol] ?? "";
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        if (row.length !== tbl.headers.length) continue;
        const rowLabel = (row[0] ?? `Row ${r + 1}`).slice(0, 60);
        if (
          isSummaryOrDispersionRow(rowLabel) ||
          /\b(?:accuracy|precision|recall|sensitivity|specificity|f1|ppv|npv|negative\s+predictive|positive\s+predictive|auc|roc)\b/i.test(
            rowLabel,
          )
        ) {
          continue;
        }
        const pplNum = parseLeadingNum(row[pplCol] ?? "");
        if (!pplNum || pplNum.isPercent) continue;
        if (pplNum.val > 0 && pplNum.val + pplNum.halfUlp < 0.995) {
          const key = `ppl-lt1:${tbl.startLine}:${r}:${pplNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ml-ppl-lt1-${findings.length + 1}`,
              detector: "ml_vision_lm_benchmarks",
              label: `Language model perplexity < 1.0 is impossible (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: `${rowLabel}: ${pplHdr}=${row[pplCol]}`,
              reported: `Perplexity = ${pplNum.raw}`,
              computed: "Perplexity = exp(NLL) ≥ 1.0",
              explanation: `Because discrete cross-entropy / negative log-likelihood is non-negative (H ≥ 0), perplexity = exp(H) (or 2^H) can never be less than 1.0; printed ${pplNum.raw} is mathematically impossible.`,
              assumption:
                "Applies to standard discrete token/word language-modeling perplexity.",
            });
          }
          continue;
        }
        if (nllCol !== -1 && !pplNum.hasSpread) {
          const nllNum = parseLeadingNum(row[nllCol] ?? "");
          if (!nllNum || nllNum.hasSpread || nllNum.val <= 0 || nllNum.val > 20) continue;
          const nllLo = Math.max(0, nllNum.val - nllNum.halfUlp);
          const nllHi = nllNum.val + nllNum.halfUlp;
          const expELo = computePerplexityFromNll(nllLo, "e");
          const expEHi = computePerplexityFromNll(nllHi, "e");
          const exp2Lo = computePerplexityFromNll(nllLo, "2");
          const exp2Hi = computePerplexityFromNll(nllHi, "2");
          const pLo = pplNum.val - pplNum.halfUlp;
          const pHi = pplNum.val + pplNum.halfUlp;
          const matchesE = pHi >= expELo * 0.96 - 0.05 && pLo <= expEHi * 1.04 + 0.05;
          const matches2 = pHi >= exp2Lo * 0.96 - 0.05 && pLo <= exp2Hi * 1.04 + 0.05;
          const belowMinBound = pHi < Math.min(expELo, exp2Lo) * 0.95 - 0.05;
          if (!matchesE && !matches2 && (belowMinBound || !CV_OR_AVG_CUE_RE.test(tblCtx))) {
            const key = `ppl-nll:${tbl.startLine}:${r}:${pplNum.raw}:${nllNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const expE = computePerplexityFromNll(nllNum.val, "e");
              const exp2 = computePerplexityFromNll(nllNum.val, "2");
              findings.push({
                id: `ml-ppl-nll-${findings.length + 1}`,
                detector: "ml_vision_lm_benchmarks",
                label: `Perplexity contradicts NLL / Cross-Entropy (${rowLabel})`,
                severity: belowMinBound ? "CRITICAL" : "HIGH",
                excerpt: `${rowLabel}: ${tbl.headers[nllCol]}=${row[nllCol]}, ${pplHdr}=${row[pplCol]}`,
                reported: `PPL = ${pplNum.raw}, Loss = ${nllNum.raw}`,
                computed: `exp(${nllNum.raw}) = ${expE.toFixed(2)} (or 2^${nllNum.raw} = ${exp2.toFixed(2)})`,
                explanation: `Perplexity must equal exp(NLL) = ${expE.toFixed(2)} (natural log) or 2^H = ${exp2.toFixed(2)} (base-2 cross-entropy), contradicting printed ${pplNum.raw}.`,
                assumption:
                  "Applies when Perplexity and NLL/Cross-Entropy are evaluated on the same tokenization and test split.",
              });
            }
          }
        }
      }
    }

    if (
      fpsCol !== -1 &&
      latCol !== -1 &&
      !/\b(?:batch\s*size\s*(?:=|of)?\s*(?:[2-9]|\d{2,})|batched|multi-?gpu|parallel\s+streams?)\b/i.test(
        tblCtx,
      )
    ) {
      const fHdr = tbl.headers[fpsCol] ?? "";
      const lHdr = tbl.headers[latCol] ?? "";
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const rowLabel = (row[0] ?? `Row ${r + 1}`).slice(0, 60);
        if (isSummaryOrDispersionRow(rowLabel)) continue;
        const fNum = parseLeadingNum(row[fpsCol] ?? "");
        const lNum = parseLeadingNum(row[latCol] ?? "");
        if (!fNum || !lNum || fNum.val <= 0 || lNum.val <= 0) continue;
        const msVal = latIsSeconds ? lNum.val * 1000 : lNum.val;
        const msHalf = (latIsSeconds ? lNum.halfUlp * 1000 : lNum.halfUlp);
        const msLo = Math.max(1e-6, msVal - msHalf);
        const msHi = msVal + msHalf;
        const expFpsLo = computeFpsFromLatencyMs(msHi);
        const expFpsHi = computeFpsFromLatencyMs(msLo);
        const expFpsMid = computeFpsFromLatencyMs(msVal);

        const ratio = Math.max(fNum.val / expFpsMid, expFpsMid / fNum.val);
        const batchRatio = fNum.val / expFpsMid;
        const explicitSingleBatch = /\b(?:single[- ]?(?:image|frame)|batch\s*size\s*(?:=|of)?\s*1\b|bs\s*=\s*1\b)\b/i.test(
          tblCtx,
        );
        const nearCleanBatch =
          !explicitSingleBatch &&
          batchRatio >= 1.8 &&
          [2, 4, 8, 16, 32, 64, 128, 256].some(
            (b) => Math.abs(batchRatio - b) / b < 0.035,
          );
        const exceedsSingleFrameBound =
          fNum.val - fNum.halfUlp > expFpsHi * 1.15 &&
          fNum.val / expFpsMid > 1.35 &&
          !nearCleanBatch;
        const extremeSlowMismatch =
          explicitSingleBatch &&
          fNum.val + fNum.halfUlp < expFpsLo * 0.65 &&
          expFpsMid / fNum.val > 1.6;
        if (exceedsSingleFrameBound || extremeSlowMismatch) {
          const key = `fps-lat:${tbl.startLine}:${r}:${fNum.raw}:${lNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ml-fps-lat-${findings.length + 1}`,
              detector: "ml_vision_lm_benchmarks",
              label: `Inference FPS contradicts latency reciprocity 1000/ms (${rowLabel})`,
              severity: ratio > 1.8 ? "CRITICAL" : "HIGH",
              excerpt: `${rowLabel}: ${lHdr}=${row[latCol]}, ${fHdr}=${row[fpsCol]}`,
              reported: `FPS = ${fNum.raw}, Latency = ${lNum.raw}${latIsSeconds ? " s" : " ms"}`,
              computed: `1000 / ${msVal.toFixed(2)} ms = ${expFpsMid.toFixed(1)} FPS`,
              explanation: `For single-frame inference (batch size = 1), throughput FPS = 1000 / latency(ms) = ${expFpsMid.toFixed(1)} FPS, contradicting printed ${fNum.raw} FPS (${ratio.toFixed(2)}× discrepancy).`,
              assumption:
                "Applies to single-image (batch size = 1) inference latency and FPS measured on the same pipeline stage and hardware.",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanMlConfusionMatrix(
  text: string,
  preNorm?: string,
  preTables?: ParsedTabTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = preNorm ?? normalizeText(text);
  const tables =
    preTables ?? (norm.includes("\t") || norm.includes("|") ? extractTabTables(norm) : []);

  const checkDerivedFromCounts = (
    tp: number,
    fp: number,
    tn: number,
    fn: number,
    reportedMetrics: Array<{
      name: string;
      val: NumVal;
      computed: number;
      hdrPct: boolean;
      allowNeg?: boolean;
      exactUnity?: boolean;
    }>,
    ctxLabel: string,
    excerpt: string,
    keyPrefix: string,
  ) => {
    const n = tp + fp + tn + fn;
    if (n <= 0) return;
    for (const m of reportedMetrics) {
      if (!Number.isFinite(m.computed) || m.val.hasSpread) continue;
      const isPct =
        m.hdrPct ||
        m.val.isPercent ||
        (!m.allowNeg && m.val.val > 1.05 && m.val.val <= 100.5) ||
        (Boolean(m.allowNeg) && Math.abs(m.val.val) > 1.05 && Math.abs(m.val.val) <= 100.5);
      const scale = isPct ? 100 : 1;
      const unit = isPct ? "%" : "";
      const rep = m.val.val / scale;
      if (!m.allowNeg && (rep < 0 || rep > 1.005)) continue;
      if (m.allowNeg && (rep < -1.005 || rep > 1.005)) continue;
      const isExactUnityViolation =
        Boolean(m.exactUnity) &&
        Math.abs(m.computed - 1) < 1e-12 &&
        rep < 1 - m.val.halfUlp / scale - 0.001;
      const slack = m.val.halfUlp / scale + 0.012;
      const gap = Math.abs(rep - m.computed);
      if (gap > slack || isExactUnityViolation) {
        const key = `${keyPrefix}:${m.name}:${tp}:${fp}:${tn}:${fn}:${m.val.raw}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({
          id: `ml-cm-${findings.length + 1}`,
          detector: "ml_confusion_matrix",
          label: isExactUnityViolation
            ? `Zero-error confusion matrix counts force 100% ${m.name} (${ctxLabel})`
            : `Confusion matrix counts contradict ${m.name} (${ctxLabel})`,
          severity: isExactUnityViolation || gap > 0.04 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 220),
          reported: `${m.name} = ${m.val.raw}${unit}`,
          computed: `${m.name} = ${(m.computed * scale).toFixed(3)}${unit} from (TP=${tp}, FP=${fp}, TN=${tn}, FN=${fn})`,
          explanation: isExactUnityViolation
            ? `With zero errors in the printed confusion matrix (TP=${tp}, FP=${fp}, TN=${tn}, FN=${fn}, N=${n}), ${m.name} is identically ${(m.computed * scale).toFixed(1)}${unit} and cannot round down to ${m.val.raw}${unit}.`
            : `Exact replay of the printed confusion matrix (TP=${tp}, FP=${fp}, TN=${tn}, FN=${fn}, N=${n}) yields ${m.name} = ${(m.computed * scale).toFixed(3)}${unit}, contradicting reported ${m.val.raw}${unit} by ${(gap * scale).toFixed(2)}${unit}.`,
          assumption:
            "Applies when TP, FP, TN, FN are exact integer counts for the same binary confusion matrix as the derived metrics.",
        });
      }
    }
  };

  for (const tbl of tables) {
    let tpCol = -1;
    let fpCol = -1;
    let tnCol = -1;
    let fnCol = -1;
    let accCol = -1;
    let sensCol = -1;
    let specCol = -1;
    let precCol = -1;
    let npvCol = -1;
    let f1Col = -1;
    let mccCol = -1;
    let kappaCol = -1;

    for (let c = 0; c < tbl.headers.length; c++) {
      const h = (tbl.headers[c] ?? "").trim();
      const hl = cleanHdr(h);
      if (tpCol === -1 && /^(?:tp|true\s+positives?)(?:\s*\([^)]*\))?$/i.test(hl)) tpCol = c;
      else if (fpCol === -1 && /^(?:fp|false\s+positives?)(?:\s*\([^)]*\))?$/i.test(hl)) fpCol = c;
      else if (tnCol === -1 && /^(?:tn|true\s+negatives?)(?:\s*\([^)]*\))?$/i.test(hl)) tnCol = c;
      else if (fnCol === -1 && /^(?:fn|false\s+negatives?)(?:\s*\([^)]*\))?$/i.test(hl)) fnCol = c;
      else if (SKIP_ML_COL_RE.test(h)) continue;
      else if (accCol === -1 && /^(?:accuracy|acc\.?)(?:\s*\([^)]*\))?$/i.test(hl)) accCol = c;
      else if (sensCol === -1 && /^(?:sensitivity|sens\.?|recall|tpr)(?:\s*\([^)]*\))?$/i.test(hl)) sensCol = c;
      else if (specCol === -1 && /^(?:specificity|spec\.?|tnr)(?:\s*\([^)]*\))?$/i.test(hl)) specCol = c;
      else if (precCol === -1 && /^(?:precision|prec\.?|ppv)(?:\s*\([^)]*\))?$/i.test(hl)) precCol = c;
      else if (npvCol === -1 && /^(?:npv|negative\s+predictive\s+value)(?:\s*\([^)]*\))?$/i.test(hl)) npvCol = c;
      else if (f1Col === -1 && /^(?:f1(?:\s*[- ]?(?:score|measure))?|f-?measure)(?:\s*\([^)]*\))?$/i.test(hl)) f1Col = c;
      else if (mccCol === -1 && /^(?:mcc|matthews\s+correlation(?:\s+coefficient)?)(?:\s*\([^)]*\))?$/i.test(hl)) mccCol = c;
      else if (
        kappaCol === -1 &&
        /^(?:kappa|cohen['’]?s?\s*kappa|κ)(?:\s*\([^)]*\))?$/i.test(hl) &&
        !/\b(?:weighted|quadratic|linear|fleiss)\b/i.test(hl)
      ) {
        kappaCol = c;
      }
    }

    if (tpCol !== -1 && fpCol !== -1 && tnCol !== -1 && fnCol !== -1) {
      const hasAnyMetric = [accCol, sensCol, specCol, precCol, npvCol, f1Col, mccCol, kappaCol].some(
        (c) => c !== -1,
      );
      if (hasAnyMetric) {
        for (let r = 0; r < tbl.rows.length; r++) {
          const row = tbl.rows[r] ?? [];
          const rowLabel = (row[0] ?? `Row ${r + 1}`).slice(0, 60);
          if (isSummaryOrDispersionRow(rowLabel)) continue;
          const tp = parseIntCell(row[tpCol] ?? "");
          const fp = parseIntCell(row[fpCol] ?? "");
          const tn = parseIntCell(row[tnCol] ?? "");
          const fn = parseIntCell(row[fnCol] ?? "");
          if (tp === null || fp === null || tn === null || fn === null) continue;
          if (tp + fp + tn + fn < 4) continue;
          const m = computeBinaryConfusionMetrics(tp, fp, tn, fn);
          const checks: Array<{
            name: string;
            val: NumVal;
            computed: number;
            hdrPct: boolean;
            allowNeg?: boolean;
            exactUnity?: boolean;
          }> = [];
          const isPooledOvr =
            fp === fn &&
            fp > 0 &&
            tp + fn > 0 &&
            (tn + fp) % (tp + fn) === 0 &&
            (tn + fp) / (tp + fn) >= 2;
          const nTot = m.n;
          const posSup = tp + fn;
          const negSup = tn + fp;
          const f1Neg = 2 * tn + fp + fn > 0 ? (2 * tn) / (2 * tn + fp + fn) : Number.NaN;
          const wPrec =
            nTot > 0 && Number.isFinite(m.precision) && Number.isFinite(m.npv)
              ? (posSup * m.precision + negSup * m.npv) / nTot
              : Number.NaN;
          const macroPrec =
            Number.isFinite(m.precision) && Number.isFinite(m.npv)
              ? (m.precision + m.npv) / 2
              : Number.NaN;
          const wF1 =
            nTot > 0 && Number.isFinite(m.f1) && Number.isFinite(f1Neg)
              ? (posSup * m.f1 + negSup * f1Neg) / nTot
              : Number.NaN;
          const macroF1 =
            Number.isFinite(m.f1) && Number.isFinite(f1Neg)
              ? (m.f1 + f1Neg) / 2
              : Number.NaN;

          const matchesAny = (
            v: NumVal,
            hdrPct: boolean,
            cands: number[],
          ): boolean => {
            const isPct =
              hdrPct || v.isPercent || (v.val > 1.05 && v.val <= 100.5);
            const sc = isPct ? 100 : 1;
            const rep = v.val / sc;
            const sl = v.halfUlp / sc + 0.014;
            return cands.some((c) => Number.isFinite(c) && Math.abs(rep - c) <= sl);
          };

          const pushIf = (
            col: number,
            name: string,
            computed: number,
            allowNeg = false,
            altCands: number[] = [],
            exactUnity = false,
          ) => {
            if (col === -1) return;
            const v = parseLeadingNum(row[col] ?? "");
            if (!v) return;
            const hdrPct = /%/.test(tbl.headers[col] ?? "");
            if (altCands.length > 0 && !exactUnity && matchesAny(v, hdrPct, altCands)) return;
            checks.push({ name, val: v, computed, hdrPct, allowNeg, exactUnity });
          };
          const zeroAllErr = fp === 0 && fn === 0 && tp > 0 && tn > 0;
          pushIf(accCol, "Accuracy", m.accuracy, false, isPooledOvr ? [m.sensitivity] : [], zeroAllErr);
          const sensHdr = tbl.headers[sensCol] ?? "";
          const sensIsGenericRecall =
            sensCol !== -1 &&
            !/\b(?:sensitivity|sens\.?|tpr)\b/i.test(sensHdr);
          pushIf(
            sensCol,
            "Sensitivity/Recall",
            m.sensitivity,
            false,
            sensIsGenericRecall
              ? [m.specificity, m.accuracy, m.balancedAccuracy]
              : [],
            fn === 0 && tp > 0,
          );
          pushIf(specCol, "Specificity", m.specificity, false, [], fp === 0 && tn > 0);
          const precHdr = tbl.headers[precCol] ?? "";
          const precIsGeneric = precCol !== -1 && !/\b(?:ppv)\b/i.test(precHdr);
          pushIf(
            precCol,
            "Precision/PPV",
            m.precision,
            false,
            precIsGeneric ? [m.npv, wPrec, macroPrec] : [],
            fp === 0 && tp > 0,
          );
          pushIf(npvCol, "NPV", m.npv, false, [], fn === 0 && tn > 0);
          pushIf(f1Col, "F1-score", m.f1, false, [f1Neg, wF1, macroF1], zeroAllErr);
          pushIf(mccCol, "MCC", m.mcc, true, [], zeroAllErr);
          pushIf(kappaCol, "Cohen's kappa", m.kappa, true);
          checkDerivedFromCounts(
            tp,
            fp,
            tn,
            fn,
            checks,
            rowLabel,
            `${rowLabel}: TP=${tp}, FP=${fp}, TN=${tn}, FN=${fn}`,
            `tbl-cm-${tbl.startLine}-${r}`,
          );
        }
      }
      continue;
    }

    if (/\bconfusion\s+matrix\b/i.test(`${tbl.caption} ${tbl.headers.join(" ")}`)) {
      const totalColIdx = tbl.headers.findIndex((h) => /^(?:total|sum|all|support)$/i.test(cleanHdr(h)));
      const totalRowIdx = tbl.rows.findIndex((r) => /^(?:total|sum|all)$/i.test(cleanHdr(r[0] ?? "")));
      if (totalColIdx >= 3 || totalRowIdx >= 2) {
        const dataEndRow = totalRowIdx >= 2 ? totalRowIdx : tbl.rows.length;
        const dataEndCol = totalColIdx >= 3 ? totalColIdx : tbl.headers.length;
        const kRows = dataEndRow;
        const kCols = dataEndCol - 1;
        if (kRows >= 2 && kRows <= 15 && kRows === kCols) {
          const mat: number[][] = [];
          let validMat = true;
          for (let r = 0; r < kRows; r++) {
            const row = tbl.rows[r] ?? [];
            const nums: number[] = [];
            for (let c = 1; c < dataEndCol; c++) {
              const v = parseIntCell(row[c] ?? "");
              if (v === null) {
                validMat = false;
                break;
              }
              nums.push(v);
            }
            if (!validMat) break;
            mat.push(nums);
          }
          if (validMat && mat.length === kRows) {
            if (totalColIdx >= 3) {
              for (let r = 0; r < kRows; r++) {
                const printed = parseIntCell(tbl.rows[r]?.[totalColIdx] ?? "");
                const actual = (mat[r] ?? []).reduce((a, b) => a + b, 0);
                if (printed !== null && printed !== actual) {
                  const key = `cm-rowsum:${tbl.startLine}:${r}:${printed}:${actual}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `ml-cm-rowsum-${findings.length + 1}`,
                      detector: "ml_confusion_matrix",
                      label: `Confusion matrix row total contradicts cell sum (${tbl.rows[r]?.[0] ?? `Row ${r + 1}`})`,
                      severity: "CRITICAL",
                      excerpt: `${tbl.rows[r]?.[0] ?? `Row ${r + 1}`}: cells [${(mat[r] ?? []).join(", ")}], printed total = ${printed}`,
                      reported: `Row total = ${printed}`,
                      computed: `Sum of row cells = ${actual}`,
                      explanation: `The integer cells in confusion-matrix row "${tbl.rows[r]?.[0] ?? r + 1}" sum to ${actual}, contradicting the printed row total ${printed}.`,
                      assumption:
                        "Applies to integer count confusion matrices with row totals.",
                    });
                  }
                }
              }
            }
            if (totalRowIdx >= 2) {
              const totRow = tbl.rows[totalRowIdx] ?? [];
              for (let c = 1; c < dataEndCol; c++) {
                const printed = parseIntCell(totRow[c] ?? "");
                let actual = 0;
                for (let r = 0; r < kRows; r++) actual += mat[r]?.[c - 1] ?? 0;
                if (printed !== null && printed !== actual) {
                  const key = `cm-colsum:${tbl.startLine}:${c}:${printed}:${actual}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `ml-cm-colsum-${findings.length + 1}`,
                      detector: "ml_confusion_matrix",
                      label: `Confusion matrix column total contradicts cell sum (${tbl.headers[c] ?? `Col ${c}`})`,
                      severity: "CRITICAL",
                      excerpt: `Column ${tbl.headers[c] ?? c}: printed total = ${printed}, sum of cells = ${actual}`,
                      reported: `Column total = ${printed}`,
                      computed: `Sum of column cells = ${actual}`,
                      explanation: `The integer cells in confusion-matrix column "${tbl.headers[c] ?? c}" sum to ${actual}, contradicting the printed column total ${printed}.`,
                      assumption:
                        "Applies to integer count confusion matrices with column totals.",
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

  const sentences = norm.split(/(?<=[.;\n])\s+|\n{2,}/);
  for (const rawSent of sentences) {
    const sent = rawSent.trim();
    if (sent.length < 24 || sent.length > 550 || sent.includes("\t")) continue;
    if (hasComparisonProseCue(sent)) continue;

    const tpM = sent.match(/\b(?:TP|true\s+positives?)\s*(?:=|of|:|was|were)?\s*(\d{1,7})\b/i);
    const fpM = sent.match(/\b(?:FP|false\s+positives?)\s*(?:=|of|:|was|were)?\s*(\d{1,7})\b/i);
    const tnM = sent.match(/\b(?:TN|true\s+negatives?)\s*(?:=|of|:|was|were)?\s*(\d{1,7})\b/i);
    const fnM = sent.match(/\b(?:FN|false\s+negatives?)\s*(?:=|of|:|was|were)?\s*(\d{1,7})\b/i);
    if (!tpM?.[1] || !fpM?.[1] || !tnM?.[1] || !fnM?.[1]) continue;

    const tp = Number(tpM[1]);
    const fp = Number(fpM[1]);
    const tn = Number(tnM[1]);
    const fn = Number(fnM[1]);
    if (![tp, fp, tn, fn].every((x) => Number.isSafeInteger(x) && x >= 0)) continue;
    if (tp + fp + tn + fn < 4) continue;

    const m = computeBinaryConfusionMetrics(tp, fp, tn, fn);
    const checks: Array<{
      name: string;
      val: NumVal;
      computed: number;
      hdrPct: boolean;
      allowNeg?: boolean;
    }> = [];
    const matchMetric = (re: RegExp, name: string, computed: number, allowNeg = false) => {
      const hit = sent.match(re);
      if (hit?.[1]) {
        const v = parseNum(`${hit[1]}${hit[2] ?? ""}`);
        if (v) checks.push({ name, val: v, computed, hdrPct: false, allowNeg });
      }
    };
    matchMetric(
      /\b(?:accuracy|ACC)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
      "Accuracy",
      m.accuracy,
    );
    const recHit = sent.match(
      /\b(?:sensitivity|recall|TPR)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
    );
    if (recHit?.[1]) {
      const v = parseNum(`${recHit[1]}${recHit[2] ?? ""}`);
      if (v) {
        const sc = v.isPercent || v.val > 1.05 ? 100 : 1;
        const rep = v.val / sc;
        const matchesSpec =
          Number.isFinite(m.specificity) &&
          Math.abs(rep - m.specificity) <= v.halfUlp / sc + 0.012;
        if (!matchesSpec) {
          checks.push({
            name: "Sensitivity/Recall",
            val: v,
            computed: m.sensitivity,
            hdrPct: false,
          });
        }
      }
    }
    matchMetric(
      /\b(?:specificity|TNR)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
      "Specificity",
      m.specificity,
    );
    matchMetric(
      /\b(?:precision|PPV)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
      "Precision/PPV",
      m.precision,
    );
    matchMetric(
      /\b(?:F1(?:-?score|\s+score)?|F-?measure)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
      "F1-score",
      m.f1,
    );
    matchMetric(
      /\b(?:MCC|Matthews\s+correlation(?:\s+coefficient)?)\s*(?:=|of|:|was|were)?\s*(-?\d{1,3}(?:\.\d+)?)\s*(%?)/i,
      "MCC",
      m.mcc,
      true,
    );

    if (checks.length > 0) {
      checkDerivedFromCounts(
        tp,
        fp,
        tn,
        fn,
        checks,
        "prose",
        snippetAt(sent, 0, sent.length),
        `prose-cm`,
      );
    }
  }

  return findings;
}

const BOUNDED_ML_METRIC_SPECS: Array<{
  name: string;
  re: RegExp;
  min: number;
  max: number;
}> = [
  { name: "SSIM", re: /\b(?:ms-?)?ssim\b/i, min: -1, max: 1 },
  { name: "Dice", re: /\b(?:dice(?:\s*(?:score|coeff\w*|index|similarity))?|dsc)\b/i, min: 0, max: 1 },
  { name: "IoU", re: /\b(?:m?iou|jaccard(?:\s*(?:index|score|coeff\w*))?)\b/i, min: 0, max: 1 },
  { name: "AUROC", re: /\b(?:auroc|auc[\s-]*roc|roc[\s-]*auc)\b/i, min: 0, max: 1 },
];

export function scanMlBoundedMetricVariance(
  text: string,
  preNorm?: string,
  preTables?: ParsedTabTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = preNorm ?? normalizeText(text);
  const tables =
    preTables ?? (norm.includes("\t") || norm.includes("|") ? extractTabTables(norm) : []);

  for (const tbl of tables) {
    const tblHeaderText = `${tbl.caption} ${tbl.headers.join(" ")}`;
    if (/\b(?:sem|s\.?e\.?m\.?|standard\s+error|variance|delta|diff(?:erence)?|change)\b/i.test(tblHeaderText)) {
      continue;
    }
    const capN = tblHeaderText.match(/\bn\s*=\s*(\d{1,6})\b/i);
    const parsedCapN = capN?.[1] ? Number(capN[1]) : null;
    const nCol = tbl.headers.findIndex((h) => /^n$/i.test(cleanHdr(h)));

    const metricCols: Array<{ col: number; spec: (typeof BOUNDED_ML_METRIC_SPECS)[number]; hdr: string }> = [];
    for (let c = 0; c < tbl.headers.length; c++) {
      const h = tbl.headers[c] ?? "";
      if (/%/.test(h) || SKIP_ML_COL_RE.test(h)) continue;
      const spec = BOUNDED_ML_METRIC_SPECS.find((s) => s.re.test(h));
      if (spec) metricCols.push({ col: c, spec, hdr: h });
    }
    if (metricCols.length === 0) continue;

    for (let r = 0; r < tbl.rows.length; r++) {
      const row = tbl.rows[r] ?? [];
      const rowLabel = (row[0] ?? `Row ${r + 1}`).slice(0, 60);
      if (isSummaryOrDispersionRow(rowLabel)) continue;
      let nVal = parsedCapN && parsedCapN >= 5 ? parsedCapN : null;
      if (nCol !== -1) {
        const rn = parseIntCell(row[nCol] ?? "");
        if (rn !== null && rn >= 5) nVal = rn;
      }
      // Conservative sample multiplier: exact sqrt(n/(n-1)) when n>=5 is known, else sqrt(5/4) assuming n>=5.
      const sampleN = nVal ?? 5;
      const sampleFactor = Math.sqrt(sampleN / (sampleN - 1));

      for (const { col, spec, hdr } of metricCols) {
        const rawCell = (row[col] ?? "").trim();
        if (!rawCell || /%/.test(rawCell)) continue;
        const pmM = rawCell.match(
          /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?|\.\d+)(?:\s*[*†‡a-c]+)?$/,
        );
        if (!pmM?.[1] || !pmM[2]) continue;
        const meanStr = pmM[1].replace(/^\+/, "");
        const sdStr = pmM[2];
        const mean = Number(meanStr);
        const sd = Number(sdStr);
        if (!Number.isFinite(mean) || !Number.isFinite(sd) || sd <= 0) continue;
        if (mean < spec.min || mean > spec.max) continue;

        const mDot = meanStr.indexOf(".");
        const hMean = 0.5 * 10 ** -(mDot === -1 ? 0 : meanStr.length - mDot - 1);
        const sDot = sdStr.indexOf(".");
        const hSd = 0.5 * 10 ** -(sDot === -1 ? 0 : sdStr.length - sDot - 1);

        const muLo = Math.max(spec.min, mean - hMean);
        const muHi = Math.min(spec.max, mean + hMean);
        if (muLo > muHi) continue;
        const mid = (spec.min + spec.max) / 2;
        const muWorst = Math.min(Math.max(mid, muLo), muHi);
        const popMax = Math.sqrt(Math.max(0, (spec.max - muWorst) * (muWorst - spec.min)));
        const maxSd = popMax * sampleFactor;
        const sdLo = Math.max(0, sd - hSd);
        if (sdLo > maxSd * 1.05 + 0.005) {
          const key = `ml-bd:${tbl.startLine}:${r}:${col}:${meanStr}:${sdStr}`;
          if (seen.has(key)) continue;
          seen.add(key);
          findings.push({
            id: `ml-bd-${findings.length + 1}`,
            detector:
              spec.name === "SSIM"
                ? "ml_vision_lm_benchmarks"
                : spec.name === "AUROC"
                  ? "ml_metrics"
                  : "ml_segmentation_overlap",
            label: `${spec.name} dispersion exceeds Bhatia–Davis ceiling (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: `${rowLabel}: ${hdr}=${rawCell}`,
            reported: `${spec.name} = ${meanStr} ± ${sdStr}`,
            computed: `SD ≤ ${maxSd.toFixed(4)} on [${spec.min}, ${spec.max}]${nVal ? ` (n=${nVal})` : " (n≥5)"}`,
            explanation: `By the Bhatia–Davis inequality on [${spec.min}, ${spec.max}], a variable with displayed mean ${meanStr} (worst-case μ = ${muWorst.toFixed(4)} within rounding) has population SD ≤ ${popMax.toFixed(4)} and sample SD ≤ ${maxSd.toFixed(4)}${nVal ? ` (n=${nVal})` : " (for n ≥ 5)"}, contradicting reported ± ${sdStr}.`,
            assumption: `Applies when ${spec.name} lies in [${spec.min}, ${spec.max}], the ± value is a standard deviation (not a scaled percentage or 95% CI half-width), and the evaluation set has n ≥ ${sampleN}.`,
          });
        }
      }
    }
  }
  return findings;
}

export function scanFieldMlBenchmarks(text: string): AdvancedFinding[] {
  const norm = normalizeText(text);
  const tables =
    norm.includes("\t") || norm.includes("|") ? extractTabTables(norm) : [];
  return [
    ...scanMlSegmentationOverlap(text, norm, tables),
    ...scanMlMccGmeanFbeta(text, norm, tables),
    ...scanMlMulticlassAveraging(text, norm, tables),
    ...scanMlRegressionMetrics(text, norm, tables),
    ...scanMlVisionLmBenchmarks(text, norm, tables),
    ...scanMlConfusionMatrix(text, norm, tables),
    ...scanMlBoundedMetricVariance(text, norm, tables),
  ];
}
