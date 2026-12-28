import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readFallbackDataText } from "./data-file";
import { priority, type ReviewPriority } from "./domain/review-priority";
import { rowProminence, type RowModel } from "./domain/row-model";
import type { Observation, ObservedPaper } from "./paper-observations";

type EvidenceRow = {
  rule: "outside" | "coefficient" | "mean_square" | "fraction" | "meta_i2" | "ml_accuracy" | "ml_f1";
  nums: [string, string, string];
  row: number;
  anchor: string;
  cols: number[];
};

type RowContextMap = Record<string, Record<string, [number[], number, string[], string, string[]]>>;
type RowRelease = { method: string; fitted?: RowModel & { high: number } };

let modelCache: RowRelease | undefined;
let bySourceCache: RowContextMap | undefined;

function getModel(): RowRelease {
  if (!modelCache) {
    let raw: string;
    try {
      raw = readFileSync(join(process.cwd(), "data", "row-prominence.json"), "utf8");
    } catch (error) {
      raw = readFallbackDataText("row-prominence.json", error);
    }
    modelCache = JSON.parse(raw) as RowRelease;
  }
  return modelCache;
}

function getBySource(): RowContextMap {
  if (!bySourceCache) {
    let raw: string;
    try {
      raw = readFileSync(join(process.cwd(), "data", "row-context.json"), "utf8");
    } catch (error) {
      raw = readFallbackDataText("row-context.json", error);
    }
    bySourceCache = JSON.parse(raw) as RowContextMap;
  }
  return bySourceCache;
}

function evidence(row: EvidenceRow) {
  const [a, b, c] = row.nums.map(Number) as [number, number, number];
  if (row.rule === "outside") {
    const gap = Math.max(b - a, a - c);
    const opposite = (a < 1 && b > 1) || (a > 1 && c < 1);
    const relative = gap / Math.min(a, a < b ? b : c);
    const fraction = gap / (c - b);
    const small = (a > 1 && b > 1 || a < 1 && c < 1) && relative <= 0.05 && fraction <= 0.1;
    const size = Math.min(1, fraction, relative * 4);
    const distance = Number(gap.toPrecision(3));
    return { opposite, small, size, reason: opposite
      ? "The estimate and its entire interval fall on opposite sides of 1. They suggest opposite directions."
      : small ? `The estimate misses the interval by ${distance}. Both are on the same side of 1.`
        : `The estimate falls ${distance} outside its interval. The table alone can’t tell us which number to correct.` };
  }
  if (row.rule === "ml_f1" || row.rule === "ml_accuracy" || row.rule === "fraction" || row.rule === "meta_i2") {
    const scale = Math.max(a, b, c) > 1 ? 1 : 100;
    const points = row.rule === "ml_f1" ? (c - 2 * a * b / (a + b)) * scale
      : row.rule === "ml_accuracy" ? Math.min(Math.abs(c - a), Math.abs(c - b)) * scale
      : row.rule === "fraction" ? Math.abs(100 * a / b - c)
      : Math.abs(Math.max(0, 100 * (a - b) / a) - c);
    const metric = row.rule === "ml_f1" ? "F1 score" : row.rule === "ml_accuracy" ? "accuracy" : row.rule === "meta_i2" ? "I² value" : "percentage";
    return { opposite: false, small: points <= 1, size: Math.min(1, points / 10),
      reason: `The reported ${metric} differs from what the other numbers allow by ${Number(points.toPrecision(3))} percentage points.` };
  }
  const value = a / b;
  const opposite = value * c < 0;
  const size = Math.abs(value - c) / Math.max(Math.abs(c), Math.abs(value));
  return { opposite, small: false, size: Math.min(1, size), reason: opposite
    ? "The printed test statistic and the coefficient have opposite signs."
    : row.rule === "coefficient" ? "The coefficient and its standard error imply a different test statistic."
      : "This value feeds into the next statistical test. The printed numbers don’t show which input is wrong." };
}

export function assessRow(hash: string, row: EvidenceRow): ReviewPriority {
  const key = [row.anchor, row.row, row.rule, row.cols.join(",")].join(":");
  const entry = getBySource()[hash]?.[key];
  const model = getModel();
  const matched = entry && row.nums.every((value, i) => value === entry[2][i]);
  const prominence = matched && model.fitted ? rowProminence(model.fitted, entry[0]) : null;
  const prominent = prominence !== null && model.fitted && prominence >= model.fitted.high;
  const { opposite, small, size, reason: comparison } = evidence(row);
  const column = matched && entry[3] === "unadjusted" ? "This is an unadjusted comparison. " : "";
  const adjusted = matched && entry[4].length === 3
    ? ` The adjusted estimate in the same row, ${entry[4][0]}, falls inside its interval (${entry[4][1]}–${entry[4][2]}).` : "";
  const reason = column + comparison + adjusted;
  const order = prominence === null || !model.fitted ? size
    : 0.45 * size + 0.55 * prominence / (prominence + model.fitted.high);
  const inAbstract = matched && entry[1] === 3;
  const repeated = " These three numbers appear together in the abstract.";
  if (opposite) return priority("first", reason + (inAbstract ? repeated : ""), 0.65 + 0.34 * order);
  if (inAbstract) return priority("first", reason + repeated, 0.45 + 0.2 * order);
  if (!matched) return priority("unknown", "We couldn’t match this row to the paper’s text. " + reason);
  if (entry[1] === 2) {
    return priority("review", reason + " Some of these numbers also appear in the abstract. Check whether they refer to the same result.", order);
  }
  const subjectOverlap = (entry[0][6] ?? 0) > 0;
  if (prominent && subjectOverlap && !adjusted && (small || size >= 0.5)) {
    const why = " The row label shares words with the abstract. Our model suggests checking whether the conclusion depends on this result.";
    return small ? priority("review", reason + why, order) : priority("first", reason + why, 0.44 * order);
  }
  if (small) return priority("small", reason, order);
  return priority("review", reason, order);
}

export function notePriority(note: Observation) {
  if ("audit" in note) return priority("unknown", note.audit.limit);
  if (note.review) return note.review;
  if ("workbook" in note) {
    return priority("unknown", "Check how the authors used these cells. A pattern in a spreadsheet alone can’t tell us which conclusions depend on it.");
  }
  const odds = /^\(\d+ × \d+\) ÷ \(\d+ × \d+\) ≈ ([\d.]+)$/.exec(note.calculation);
  if (odds && (Number(odds[1]) - 1) * (Number(note.reported) - 1) < 0) {
    return priority("first", "The printed odds ratio and the counts point in opposite directions. Check which group the authors used for comparison.", 0.8);
  }
  return priority("unknown", "The calculation shows a discrepancy. Its effect on the paper’s conclusion is still unclear.");
}

export function paperPriority(paper: ObservedPaper) {
  const rows = paper.notes.map((note, index) => ({ index, note, ...notePriority(note) }));
  const top = rows.toSorted((a, b) => b.rank - a.rank)[0];
  if (!top) return null;
  const count = rows.length;
  const tables = new Set(rows.map(r => r.note.anchor)).size;
  const spread = "workbook" in top.note ? "" : tables > 1 ? `We found discrepancies in ${tables} tables. ` : count > 1 ? `We found ${count} discrepancies. ` : "";
  const repeated = count > 1 && top.level === "small";
  return {
    note: top.note,
    index: top.index,
    review: repeated ? priority("review", spread + "Each gap is small, but the pattern repeats.", top.rank)
      : { level: top.level, reason: spread + top.reason, rank: top.rank },
  };
}
