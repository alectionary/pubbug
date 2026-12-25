import { z } from "zod";
import {
  pFromT,
  pFromF,
  pFromR,
  pFromChi2,
  pFromZ,
} from "./forensics/statcheck";
import { checkClosureFourWay } from "./forensics/closure-core";
import { assertNever } from "./guards";

export const methods = {
  product: ["Multiplication", "Factor", "Multiplier"],
  ratio: ["Ratio", "Numerator", "Denominator"],
  percent: ["Percentage", "Count", "Total"],
  sum: ["Sum", "First value", "Second value"],
  sum4: ["Four-group total", "Group 1", "Group 2", "Group 3", "Group 4"],
  f1Bound: [
    "Mean F1 upper bound",
    "Precision (0 to 1)",
    "Recall (0 to 1)",
    "Input decimal places",
  ],
  accuracyRange: [
    "Binary accuracy range",
    "Sensitivity",
    "Specificity",
    "Input decimal places",
  ],
  ciBound: ["Confidence interval bound", "Lower limit", "Upper limit"],
  oddsRatio2x2: [
    "2×2 odds ratio",
    "Group 1 events",
    "Group 1 non-events",
    "Group 2 events",
    "Group 2 non-events",
  ],
  fisher2x2: [
    "2×2 Fisher exact test",
    "Group 1 events",
    "Group 1 total",
    "Group 2 events",
    "Group 2 total",
  ],
  ppv: [
    "Positive predictive value",
    "Sensitivity",
    "Specificity",
    "Prevalence",
  ],
  npv: [
    "Negative predictive value",
    "Sensitivity",
    "Specificity",
    "Prevalence",
  ],
  difference: ["Difference", "First value", "Second value"],
  frequency: ["Whole-person percentage", "Group size"],
  grim: ["GRIM integer mean", "Sample size"],
  closureFeasibility: [
    "CLOSURE discrete-scale feasibility",
    "Reported mean",
    "Mean decimal places",
    "Sample size",
    "Scale minimum",
    "Scale maximum",
  ],
  eta: ["Partial η²", "F statistic", "Effect df", "Error df"],
  t: ["Two-sided t test", "t statistic", "Degrees of freedom"],
  F: ["F test", "F statistic", "Numerator df", "Denominator df"],
  chi2: ["Chi-squared test", "χ² statistic", "Degrees of freedom"],
  r: ["Two-sided correlation", "Pearson r", "Degrees of freedom"],
  z: ["Two-sided z test", "z statistic"],
  sum3: ["Three-part sum", "First value", "Second value", "Third value"],
  product3: [
    "Three-factor product",
    "First factor",
    "Second factor",
    "Third factor",
  ],
  reciprocal: ["Reciprocal (1 ÷ x)", "Value"],
  veFromRatio: ["Vaccine efficacy (1 − ratio) × 100%", "Risk or hazard ratio"],
  diceIou: ["Dice from IoU (2·IoU ÷ (1 + IoU))", "IoU (0 to 1)"],
  log2FoldChange: ["Fold change from log2FC (2^x)", "log2 fold change"],
  negLog10P: ["−log10(p) transform", "p-value"],
  halfLifeRate: ["Half-life / doubling time (ln 2 ÷ rate)", "Rate constant"],
  gibbsFreeEnergy: [
    "Gibbs free energy (ΔH − T·ΔS ÷ 1000)",
    "ΔH (kJ/mol)",
    "Temperature (K)",
    "ΔS (J/mol·K)",
  ],
  shannonEvenness: [
    "Pielou evenness (H' ÷ ln S)",
    "Shannon H'",
    "Species richness S",
  ],
  nseRsr: ["NSE from RSR (1 − RSR²)", "RSR"],
  kge: [
    "Kling-Gupta Efficiency",
    "Correlation r",
    "Variability ratio α",
    "Bias ratio β",
  ],
  olsAdjR2: ["Adjusted R²", "R²", "Sample size n", "Predictors k"],
  did2x2: [
    "2×2 Difference-in-Differences",
    "Treated pre",
    "Treated post",
    "Control pre",
    "Control post",
  ],
} as const satisfies Record<string, readonly [string, ...string[]]>;

export type ProofMethod = keyof typeof methods;

export const PROOF_METHODS = [
  "product",
  "ratio",
  "percent",
  "sum",
  "sum4",
  "f1Bound",
  "accuracyRange",
  "ciBound",
  "oddsRatio2x2",
  "fisher2x2",
  "ppv",
  "npv",
  "difference",
  "frequency",
  "grim",
  "closureFeasibility",
  "eta",
  "t",
  "F",
  "chi2",
  "r",
  "z",
  "sum3",
  "product3",
  "reciprocal",
  "veFromRatio",
  "diceIou",
  "log2FoldChange",
  "negLog10P",
  "halfLifeRate",
  "gibbsFreeEnergy",
  "shannonEvenness",
  "nseRsr",
  "kge",
  "olsAdjR2",
  "did2x2",
] as const satisfies readonly ProofMethod[];

export const PROOF_OPERATORS = ["=", "<", ">", "<=", ">="] as const;
export type ProofOperator = (typeof PROOF_OPERATORS)[number];

export function isProofMethod(value: unknown): value is ProofMethod {
  return typeof value === "string" && Object.hasOwn(methods, value);
}

export function isProofOperator(value: unknown): value is ProofOperator {
  return (
    typeof value === "string" &&
    (PROOF_OPERATORS as readonly string[]).includes(value)
  );
}

export const ProofMethodSchema = z.enum(PROOF_METHODS);
export const ProofOperatorSchema = z.enum(PROOF_OPERATORS);

export const ProofSchema = z.object({
  method: ProofMethodSchema,
  inputs: z.array(z.number().finite()).min(1).max(6),
  reported: z.string(),
  operator: ProofOperatorSchema,
});

export const DraftMetaSchema = z.object({
  paperTitle: z.string().optional(),
  journal: z.string().optional(),
  year: z.number().optional(),
  source: z.string().optional(),
  pmid: z.string().optional(),
  pmcid: z.string().optional(),
});

export const DraftSchema = z.object({
  doi: z.string(),
  location: z.string(),
  excerpt: z.string(),
  assumption: z.string(),
  agent: z.string(),
  proof: ProofSchema,
  meta: DraftMetaSchema.optional(),
});

export type Proof = {
  method: ProofMethod;
  inputs: number[];
  reported: string;
  operator: ProofOperator;
};

export type ProofResult = {
  mismatch: boolean;
  inconclusive: boolean;
  result: string;
  formula: string;
};

export type DraftMeta = {
  paperTitle?: string | undefined;
  journal?: string | undefined;
  year?: number | undefined;
  citations?: number | undefined;
  source?: string | undefined;
  pmid?: string | undefined;
  pmcid?: string | undefined;
};

export type Draft = {
  doi: string;
  location: string;
  excerpt: string;
  assumption: string;
  agent: string;
  proof: Proof;
  meta?: DraftMeta | undefined;
};

export function normalizeIdentifier(raw: string): string {
  const trimmed = raw.trim();
  const pmid = trimmed.match(
    /^(?:pmid[:\s]*|https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/)(\d{5,9})\/?$/i,
  );
  if (pmid?.[1]) return "PMID:" + pmid[1];
  const arxiv = trimmed.match(
    /^(?:arxiv:\s*|https?:\/\/arxiv\.org\/(?:abs|pdf|html)\/)(\d{4}\.\d{4,5})(?:v\d+)?\/?$/i,
  );
  if (arxiv?.[1]) return "10.48550/arXiv." + arxiv[1];
  const doi = trimmed.match(
    /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/[-._;()/:a-z0-9]+)$/i,
  );
  if (doi?.[1]) return doi[1];
  return trimmed;
}

function logFactorial(n: number): number {
  if (n <= 1) return 0;
  let sum = 0;
  if (n <= 50) {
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

function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  return logFactorial(n) - logFactorial(k) - logFactorial(n - k);
}

export function pFromFisher2x2(
  a: number,
  n1: number,
  b: number,
  n2: number,
): number {
  if (
    !Number.isInteger(a) ||
    !Number.isInteger(n1) ||
    !Number.isInteger(b) ||
    !Number.isInteger(n2) ||
    a < 0 ||
    b < 0 ||
    n1 <= 0 ||
    n2 <= 0 ||
    a > n1 ||
    b > n2 ||
    n1 + n2 > 200000
  )
    return NaN;
  const s = a + b;
  const lo = Math.max(0, s - n2);
  const hi = Math.min(n1, s);
  const logDenom = logChoose(n1 + n2, s);
  const logObs = logChoose(n1, a) + logChoose(n2, b) - logDenom;
  const cutoff = logObs + 1e-12;
  let p = 0;
  for (let k = lo; k <= hi; k++) {
    const lp = logChoose(n1, k) + logChoose(n2, s - k) - logDenom;
    if (lp <= cutoff) p += Math.exp(lp);
  }
  return Math.min(1, p);
}

export const repo = "https://github.com/dnncha/pubbug";

export const blank: Draft = {
  doi: "",
  location: "",
  excerpt: "",
  assumption: "",
  agent: "",
  proof: {
    method: "product",
    inputs: [7000, 60],
    reported: "42000",
    operator: "=",
  },
};

function compare(
  value: number,
  reported: number,
  op: ProofOperator,
  rounding: number,
  approximate: boolean,
): { mismatch: boolean; inconclusive: boolean } {
  const margin =
    Math.max(1, Math.abs(value), Math.abs(reported)) * Number.EPSILON * 8 +
    (approximate ? 1e-7 : 0);
  const delta = value - reported;
  if (op === "=")
    return { mismatch: Math.abs(delta) > rounding + margin, inconclusive: false };
  const strict = op === "<" || op === ">";
  const excess = op.startsWith("<") ? delta : -delta;
  if (!approximate && delta === 0)
    return { mismatch: strict, inconclusive: false };
  return { mismatch: excess > margin, inconclusive: Math.abs(delta) <= margin };
}

export function calculate(p: Proof): ProofResult {
  const { method: m, inputs, operator: op, reported } = p;
  if (
    !isProofMethod(m) ||
    !Array.isArray(inputs) ||
    inputs.length !== methods[m].length - 1 ||
    !inputs.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e12) ||
    !isProofOperator(op) ||
    typeof reported !== "string" ||
    !/^-?(?:\d{1,13}(?:\.\d{1,9})?|\.\d{1,9})$/.test(reported)
  )
    throw new Error("Check the input numbers and reported precision.");
  const a = inputs[0] ?? NaN;
  const b = inputs[1] ?? NaN;
  const c = inputs[2] ?? NaN;
  const d = inputs[3] ?? NaN;
  const e = inputs[4] ?? NaN;
  const y = Number(reported);
  const places = reported.split(".")[1]?.length ?? 0;
  const tolerance = 0.5 * 10 ** -places;
  if (m === "ciBound") {
    if (op !== "=" || a > b)
      throw new Error("Use an equality and ensure lower limit ≤ upper limit.");
    const lo = a;
    const hi = b;
    return {
      formula: "Point estimate must sit inside [" + lo + ", " + hi + "]",
      result: lo + " to " + hi,
      mismatch: y + tolerance < lo - 1e-12 || y - tolerance > hi + 1e-12,
      inconclusive: false,
    };
  }
  if (m === "ppv" || m === "npv") {
    if ([a, b, c, y].some((n) => n < 0))
      throw new Error(
        "Use non-negative values for sensitivity, specificity, prevalence and predictive value.",
      );
    const isPercent = Math.max(a, b, c, y) > 1;
    const scale = isPercent ? 100 : 1;
    if (
      [a, b, c, y].some((n) => n > scale) ||
      (isPercent &&
        ((a > 0 && a < 1 && b > 0 && b < 1) ||
          (Math.min(a, b) > 0 && Math.min(a, b) < 1 && Math.max(a, b) >= 10)))
    )
      throw new Error(
        "Use one scale throughout for sensitivity, specificity, prevalence and predictive value (either 0 to 1 or 0 to 100).",
      );
    const sens = a / scale;
    const spec = b / scale;
    const prev = c / scale;
    const denom =
      m === "ppv"
        ? sens * prev + (1 - spec) * (1 - prev)
        : spec * (1 - prev) + (1 - sens) * prev;
    if (denom <= 0)
      throw new Error("Undefined predictive value for these inputs.");
    const val =
      (m === "ppv" ? (sens * prev) / denom : (spec * (1 - prev)) / denom) *
      scale;
    return {
      ...compare(val, y, op, tolerance, true),
      result: String(Number(val.toPrecision(6))) + (isPercent ? "%" : ""),
      formula:
        m === "ppv"
          ? "PPV = (Sens × Prev) ÷ (Sens × Prev + (1 − Spec) × (1 − Prev))"
          : "NPV = (Spec × (1 − Prev)) ÷ (Spec × (1 − Prev) + (1 − Sens) × Prev)",
    };
  }
  if (m === "oddsRatio2x2") {
    if (
      [a, b, c, d].some((n) => !Number.isInteger(n) || n < 0) ||
      b === 0 ||
      c === 0
    )
      throw new Error(
        "Use non-negative integer counts with non-zero denominators.",
      );
    const val = (a * d) / (b * c);
    return {
      ...compare(val, y, op, tolerance, false),
      result: String(Number(val.toPrecision(6))),
      formula: "(" + a + " × " + d + ") ÷ (" + b + " × " + c + ")",
    };
  }
  if (m === "fisher2x2") {
    if (y < 0 || y > 1)
      throw new Error("Reported p-value must be between 0 and 1.");
    const val = pFromFisher2x2(a, b, c, d);
    if (!Number.isFinite(val))
      throw new Error(
        "Use [events1, total1, events2, total2] with non-negative integer event counts ≤ group totals.",
      );
    return {
      ...compare(val, y, op, tolerance, true),
      result: String(Number(val.toPrecision(6))),
      formula:
        "Two-sided Fisher exact test for " +
        a +
        "/" +
        b +
        " vs. " +
        c +
        "/" +
        d,
    };
  }
  if (m === "accuracyRange" || m === "f1Bound") {
    if (
      op !== "=" ||
      !Number.isInteger(c) ||
      c < 0 ||
      c > 9 ||
      [a, b, y].some((n) => n < 0) ||
      [a, b].some((n) => Number(n.toFixed(c)) !== n)
    )
      throw new Error(
        "Use matching input precision and an equality. F1 uses values from 0 to 1.",
      );
    let scale = 1;
    if (m === "accuracyRange") {
      if (
        (Math.max(a, b) <= 1 && y > 1) ||
        (Math.min(a, b) > 1 && y <= 1) ||
        (Math.min(a, b) <= 1 && Math.max(a, b) > 1 && Math.max(a, b) >= 10)
      )
        throw new Error(
          "Use one scale throughout for sensitivity, specificity, and accuracy (either 0 to 1 or 0 to 100).",
        );
      scale = Math.max(a, b, y) <= 1 ? 1 : 100;
    }
    if ([a, b, y].some((n) => n > scale))
      throw new Error(
        "Use matching input precision and an equality. F1 uses values from 0 to 1.",
      );
    const pad = 0.5 * 10 ** -c;
    const lo = Math.max(0, Math.min(a, b) - pad);
    const hi = Math.min(scale, Math.max(a, b) + pad);
    if (m === "accuracyRange")
      return {
        formula:
          "Accuracy lies between sensitivity and specificity (" +
          a +
          ", " +
          b +
          "), allowing ±" +
          pad +
          " for input rounding.",
        result: Number(lo.toFixed(c + 1)) + " to " + Number(hi.toFixed(c + 1)),
        mismatch: y + tolerance < lo - 1e-12 || y - tolerance > hi + 1e-12,
        inconclusive: false,
      };
    const prec = Math.min(1, a + pad);
    const rec = Math.min(1, b + pad);
    const upper = prec + rec === 0 ? 0 : (2 * prec * rec) / (prec + rec);
    return {
      formula:
        "Mean F1 ≤ 2 × " +
        Number(prec.toFixed(c + 1)) +
        " × " +
        Number(rec.toFixed(c + 1)) +
        " ÷ (" +
        Number(prec.toFixed(c + 1)) +
        " + " +
        Number(rec.toFixed(c + 1)) +
        ") with common weights",
      result: "≤ " + Math.ceil(upper * 1e10) / 1e10,
      mismatch: y - tolerance > upper + 1e-12,
      inconclusive: false,
    };
  }
  if (m === "grim" || m === "frequency") {
    if (
      !Number.isInteger(a) ||
      a < 2 ||
      a > 1e7 ||
      op !== "=" ||
      Math.abs(y) > 1e6 ||
      (m === "frequency" && (y < 0 || y > 100))
    )
      throw new Error("Use an integer sample size and an exact reported value.");
    const ceiling = (m === "frequency" ? 100 : 1) * 10 ** places;
    if (a >= ceiling)
      return {
        mismatch: false,
        inconclusive: true,
        result: "Inconclusive",
        formula:
          "With N = " +
          a +
          " at " +
          places +
          " decimal place" +
          (places === 1 ? "" : "s") +
          ", every rounded value is achievable (granularity test requires N < " +
          ceiling +
          ").",
      };
    const step = (m === "frequency" ? 100 : 1) / a;
    const n = Math.round(y / step);
    const possible = Math.abs(n * step - y) <= tolerance + 1e-9;
    const low = Math.floor(y / step);
    const high = Math.ceil(y / step);
    return {
      mismatch: !possible,
      inconclusive: false,
      result: possible
        ? "Possible"
        : [low, high].map((i) => (i * step).toFixed(places)).join(" or "),
      formula: [low, high]
        .map((i) => i + " ÷ " + a + (m === "frequency" ? " × 100" : ""))
        .join("   ·   "),
    };
  }
  if (m === "closureFeasibility") {
    if (
      op !== "=" ||
      !Number.isInteger(b) ||
      b < 0 ||
      b > 6 ||
      !Number.isInteger(c) ||
      c < 2 ||
      c > 10_000 ||
      !Number.isInteger(d) ||
      !Number.isInteger(e) ||
      d >= e ||
      e - d + 1 > 64 ||
      y < 0 ||
      places > 6 ||
      Math.abs(Number(a.toFixed(b)) - a) > 1e-9
    )
      throw new Error(
        "Use [mean, meanDecimals, N, scaleMin, scaleMax] with integer N ≥ 2, integer scale bounds, non-negative SD, and equality.",
      );
    const width = e - d + 1;
    const meanFmt = a.toFixed(b);
    const formula =
      "CLOSURE(M = " +
      meanFmt +
      ", SD = " +
      reported +
      ", N = " +
      c +
      ", scale = [" +
      d +
      ", " +
      e +
      "])";
    if (c > 120 || width > 20) {
      return {
        mismatch: false,
        inconclusive: true,
        result: "Inconclusive",
        formula:
          formula +
          " — outside deterministic low-FP bounds (N ≤ 120, scale width ≤ 20).",
      };
    }
    const fourWay = checkClosureFourWay({
      mean: a,
      sd: y,
      n: c,
      scaleMin: d,
      scaleMax: e,
      meanDecimals: b,
      sdDecimals: places,
    });
    if (fourWay.anyFeasible) {
      return {
        mismatch: false,
        inconclusive: false,
        result: "Feasible",
        formula,
      };
    }
    if (fourWay.anyBudgetExceeded || fourWay.anyInvalid) {
      return {
        mismatch: false,
        inconclusive: true,
        result: "Inconclusive",
        formula: formula + " — search node budget reached before exhausting space.",
      };
    }
    return {
      mismatch: true,
      inconclusive: false,
      result: "0 feasible integer samples",
      formula,
    };
  }
  const stat =
    m === "t" || m === "F" || m === "chi2" || m === "r" || m === "z";
  const approx =
    stat ||
    m === "diceIou" ||
    m === "log2FoldChange" ||
    m === "negLog10P" ||
    m === "halfLifeRate" ||
    m === "shannonEvenness" ||
    m === "kge" ||
    m === "olsAdjR2";
  if (
    ((stat || m === "eta") &&
      (y < 0 || y > 1 || inputs.slice(1).some((n) => n <= 0 || n > 1e6))) ||
    (m === "eta" && a < 0) ||
    (m === "percent" && (a < 0 || b <= 0 || a > b)) ||
    (m === "reciprocal" && a === 0) ||
    (m === "veFromRatio" && a < 0) ||
    (m === "diceIou" && (a < 0 || a > 1 || y < 0 || y > 1)) ||
    (m === "log2FoldChange" && (Math.abs(a) > 40 || y <= 0)) ||
    (m === "negLog10P" && (a <= 0 || a > 1)) ||
    (m === "halfLifeRate" && a <= 0) ||
    (m === "gibbsFreeEnergy" && b <= 0) ||
    (m === "shannonEvenness" && (a < 0 || !Number.isInteger(b) || b < 2)) ||
    (m === "nseRsr" && a < 0) ||
    (m === "kge" && (a < -1 || a > 1 || b < 0)) ||
    (m === "olsAdjR2" &&
      (a < 0 ||
        a > 1 ||
        !Number.isInteger(b) ||
        !Number.isInteger(c) ||
        c < 1 ||
        b <= c + 1))
  )
    throw new Error("Check the statistic, degrees of freedom and reported range.");
  let v: number;
  let formula: string;
  switch (m) {
    case "product":
      v = a * b;
      formula = a + " × " + b;
      break;
    case "product3":
      v = a * b * c;
      formula = a + " × " + b + " × " + c;
      break;
    case "sum4":
      v = inputs.reduce((s, n) => s + n, 0);
      formula = inputs.join(" + ");
      break;
    case "sum3":
      v = a + b + c;
      formula = a + " + " + b + " + " + c;
      break;
    case "sum":
      v = a + b;
      formula = a + " + " + b;
      break;
    case "difference":
      v = a - b;
      formula = a + " − " + b;
      break;
    case "ratio":
      v = a / b;
      formula = a + " ÷ " + b;
      break;
    case "reciprocal":
      v = 1 / a;
      formula = "1 ÷ " + a;
      break;
    case "percent":
      v = (100 * a) / b;
      formula = a + " ÷ " + b + " × 100";
      break;
    case "veFromRatio":
      v = 100 * (1 - a);
      formula = "(1 − " + a + ") × 100";
      break;
    case "diceIou":
      v = (2 * a) / (1 + a);
      formula = "2 × " + a + " ÷ (1 + " + a + ")";
      break;
    case "log2FoldChange":
      v = 2 ** a;
      formula = "2^(" + a + ")";
      break;
    case "negLog10P":
      v = -Math.log10(a);
      formula = "−log10(" + a + ")";
      break;
    case "halfLifeRate":
      v = Math.LN2 / a;
      formula = "ln(2) ÷ " + a;
      break;
    case "gibbsFreeEnergy":
      v = a - b * (c / 1000);
      formula = a + " − " + b + " × (" + c + " ÷ 1000)";
      break;
    case "shannonEvenness":
      v = a / Math.log(b);
      formula = a + " ÷ ln(" + b + ")";
      break;
    case "nseRsr":
      v = 1 - a * a;
      formula = "1 − " + a + "²";
      break;
    case "kge":
      v = 1 - Math.hypot(a - 1, b - 1, c - 1);
      formula = "1 − √((" + a + " − 1)² + (" + b + " − 1)² + (" + c + " − 1)²)";
      break;
    case "olsAdjR2":
      v = 1 - ((1 - a) * (b - 1)) / (b - c - 1);
      formula = "1 − (1 − " + a + ") × (" + (b - 1) + " ÷ " + (b - c - 1) + ")";
      break;
    case "did2x2":
      v = b - a - (d - c);
      formula = "(" + b + " − " + a + ") − (" + d + " − " + c + ")";
      break;
    case "eta":
      v = (a * b) / (a * b + c);
      formula = a + " × " + b + " ÷ (" + a + " × " + b + " + " + c + ")";
      break;
    case "t":
      v = pFromT(a, b);
      formula = "t(" + b + ") = " + a;
      break;
    case "F":
      v = pFromF(a, b, c);
      formula = "F(" + b + ", " + c + ") = " + a;
      break;
    case "r":
      v = pFromR(a, b);
      formula = "r(" + b + ") = " + a;
      break;
    case "chi2":
      v = pFromChi2(a, b);
      formula = "χ²(" + b + ") = " + a;
      break;
    case "z":
      v = pFromZ(a);
      formula = "z = " + a;
      break;
    default:
      assertNever(m, "Unsupported proof method");
  }
  if (
    !Number.isFinite(v) ||
    Math.abs(v) > 1e13 ||
    (stat && (v < 0 || v > 1.000001))
  )
    throw new Error("Undefined result. Check the inputs.");
  return {
    ...compare(v, y, op, tolerance, approx),
    result: String(Number(v.toPrecision(10))),
    formula,
  };
}

export function missingFields(d: Draft): string[] {
  const missing: string[] = [];
  const id = typeof d.doi === "string" ? normalizeIdentifier(d.doi) : "";
  if (
    id.length < 6 ||
    id.length > 180 ||
    (!/^PMID:\d{5,9}$/i.test(id) &&
      !/^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(id))
  )
    missing.push("Paper DOI or PMID");
  if (
    typeof d.location !== "string" ||
    d.location.trim().length < 3 ||
    d.location.length > 120
  )
    missing.push("Location");
  if (
    typeof d.excerpt !== "string" ||
    d.excerpt.trim().length < 8 ||
    d.excerpt.length > 400
  )
    missing.push("Source values");
  if (
    typeof d.assumption !== "string" ||
    d.assumption.trim().length < 8 ||
    d.assumption.length > 320
  )
    missing.push("Assumptions");
  if (typeof d.agent !== "string" || d.agent.length > 60)
    missing.push("Agent used");
  return missing;
}

export function validate(d: Draft): ProofResult {
  const missing = missingFields(d);
  if (missing.length)
    throw new Error("Check or add: " + missing.join(", ") + ".");
  const run = calculate(d.proof);
  if (run.inconclusive)
    throw new Error("The supplied precision cannot resolve this comparison.");
  if (!run.mismatch)
    throw new Error("These values are consistent at the supplied precision.");
  return run;
}
