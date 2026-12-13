import {
  pFromT,
  pFromF,
  pFromR,
  pFromChi2,
  pFromZ,
} from "./forensics/statcheck";
export const methods = {
  product: ["Multiplication", "Factor", "Multiplier"],
  ratio: ["Ratio", "Numerator", "Denominator"],
  percent: ["Percentage", "Count", "Total"],
  sum: ["Sum", "First value", "Second value"],
  sum4: ["Four-group total", "Group 1", "Group 2", "Group 3", "Group 4"],
  f1Bound: [
    "Mean F1 upper bound",
    "Precision (0–1)",
    "Recall (0–1)",
    "Input decimal places",
  ],
  accuracyRange: [
    "Binary accuracy range",
    "Sensitivity",
    "Specificity",
    "Input decimal places",
  ],
  difference: ["Difference", "First value", "Second value"],
  frequency: ["Whole-person percentage", "Group size"],
  grim: ["GRIM integer mean", "Sample size"],
  eta: ["Partial η²", "F statistic", "Effect df", "Error df"],
  t: ["Two-sided t test", "t statistic", "Degrees of freedom"],
  F: ["F test", "F statistic", "Numerator df", "Denominator df"],
  chi2: ["Chi-squared test", "χ² statistic", "Degrees of freedom"],
  r: ["Two-sided correlation", "Pearson r", "Degrees of freedom"],
  z: ["Two-sided z test", "z statistic"],
};
export type Proof = {
  method: string;
  inputs: number[];
  reported: string;
  operator: string;
};
export type Draft = {
  doi: string;
  location: string;
  excerpt: string;
  assumption: string;
  agent: string;
  proof: Proof;
};
export const repo = "https://github.com/dnncha/papercve";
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
export function calculate(p: Proof) {
  const { method: m, inputs, operator: op, reported } = p;
  if (
    typeof m !== "string" ||
    !Object.hasOwn(methods, m) ||
    !Array.isArray(inputs) ||
    inputs.length !== methods[m as keyof typeof methods].length - 1 ||
    !inputs.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e12) ||
    typeof op !== "string" ||
    typeof reported !== "string" ||
    !/^-?(?:\d{1,13}(?:\.\d{1,9})?|\.\d{1,9})$/.test(reported) ||
    !["=", "<", ">", "<=", ">="].includes(op)
  )
    throw Error("Check the input numbers and reported precision.");
  const [a, b, c] = inputs,
    y = Number(reported),
    places = reported.split(".")[1]?.length || 0;
  const tolerance = 0.5 * 10 ** -places;
  if (m === "accuracyRange" || m === "f1Bound") {
    const scale = m === "f1Bound" ? 1 : 100;
    if (
      op !== "=" ||
      !Number.isInteger(c) ||
      c < 0 ||
      c > 9 ||
      [a, b, y].some((n) => n < 0 || n > scale) ||
      [a, b].some((n) => Number(n.toFixed(c)) !== n)
    )
      throw Error(
        "Use matching input precision and an equality. F1 uses values from 0 to 1.",
      );
    const pad = 0.5 * 10 ** -c;
    const lo = Math.max(0, Math.min(a, b) - pad),
      hi = Math.min(scale, Math.max(a, b) + pad);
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
      };
    const p = Math.min(1, a + pad),
      r = Math.min(1, b + pad),
      upper = (2 * p * r) / (p + r);
    return {
      formula:
        "Mean F1 ≤ 2 × " +
        Number(p.toFixed(c + 1)) +
        " × " +
        Number(r.toFixed(c + 1)) +
        " ÷ (" +
        Number(p.toFixed(c + 1)) +
        " + " +
        Number(r.toFixed(c + 1)) +
        ") with common weights",
      result: "≤ " + Math.ceil(upper * 1e10) / 1e10,
      mismatch: y - tolerance > upper + 1e-12,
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
      throw Error("Use an integer sample size and an exact reported value.");
    const step = (m === "frequency" ? 100 : 1) / a;
    const n = Math.round(y / step),
      possible = Math.abs(n * step - y) <= tolerance + 1e-9;
    const low = Math.floor(y / step),
      high = Math.ceil(y / step);
    return {
      mismatch: !possible,
      result: possible
        ? "Possible"
        : [low, high].map((i) => (i * step).toFixed(places)).join(" or "),
      formula: [low, high]
        .map((i) => i + " ÷ " + a + (m === "frequency" ? " × 100" : ""))
        .join("   ·   "),
    };
  }
  const stat = ["t", "F", "chi2", "r", "z"].includes(m);
  if (
    ((stat || m === "eta") &&
      (y < 0 || y > 1 || inputs.slice(1).some((n) => n <= 0 || n > 1e6))) ||
    (m === "eta" && a < 0) ||
    (m === "percent" && (a < 0 || b <= 0 || a > b))
  )
    throw Error("Check the statistic, degrees of freedom and reported range.");
  const [v, formula]: [number, string] = (
    {
      product: () => [a * b, a + " × " + b],
      sum4: () => [inputs.reduce((s, n) => s + n, 0), inputs.join(" + ")],
      sum: () => [a + b, a + " + " + b],
      difference: () => [a - b, a + " − " + b],
      ratio: () => [a / b, a + " ÷ " + b],
      percent: () => [(100 * a) / b, a + " ÷ " + b + " × 100"],
      eta: () => [
        (a * b) / (a * b + c),
        a + " × " + b + " ÷ (" + a + " × " + b + " + " + c + ")",
      ],
      t: () => [pFromT(a, b), "t(" + b + ") = " + a],
      F: () => [pFromF(a, b, c), "F(" + b + ", " + c + ") = " + a],
      r: () => [pFromR(a, b), "r(" + b + ") = " + a],
      chi2: () => [pFromChi2(a, b), "χ²(" + b + ") = " + a],
      z: () => [pFromZ(a), "z = " + a],
    } as Record<string, () => [number, string]>
  )[m]();
  if (
    !Number.isFinite(v) ||
    Math.abs(v) > 1e13 ||
    (stat && (v < 0 || v > 1.000001))
  )
    throw Error("Undefined result. Check the inputs.");
  const eps =
    Math.max(1, Math.abs(v), Math.abs(y)) * Number.EPSILON * 8 +
    (stat ? 1e-7 : 0);
  const mismatch =
    op === "="
      ? Math.abs(v - y) > tolerance + eps
      : op.startsWith("<")
        ? v > y + eps
        : v < y - eps;
  return { mismatch, result: String(Number(v.toPrecision(10))), formula };
}
export function validate(d: Draft) {
  const fields = [d.doi, d.location, d.excerpt, d.assumption, d.agent];
  if (
    fields.some(
      (f, i) =>
        typeof f !== "string" ||
        f.trim().length < [6, 3, 8, 8, 0][i] ||
        f.length > [180, 120, 400, 320, 60][i],
    ) ||
    (!/^PMID:\d{5,9}$/i.test(d.doi) &&
      !/^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(d.doi))
  )
    throw Error(
      "Add a DOI or PMID, precise location, short source excerpt and assumptions.",
    );
  const run = calculate(d.proof);
  if (!run.mismatch)
    throw Error("These values are consistent at the supplied precision.");
  return run;
}
