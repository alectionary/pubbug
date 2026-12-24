import { pFromZ } from "./stat-table";

export type ContinuousMcseMetric =
  | "bias"
  | "mean_estimate"
  | "relative_bias"
  | "emp_se"
  | "rmse";

export type ProportionMcseMetric =
  | "proportion"
  | "type1_error"
  | "power"
  | "coverage";

export type MonteCarloMetric = ProportionMcseMetric | ContinuousMcseMetric;

export type MonteCarloValueSource = "table" | "prose" | "figure_digitized";

export type MonteCarloVerdict =
  | "replicated"
  | "within_mcse_and_rounding"
  | "within_digitize_error"
  | "serlin_equivalent"
  | "discrepant";

export interface ConfidenceInterval {
  lower: number;
  upper: number;
  alpha: number;
}

export interface BradleyAssessment {
  nominalTarget: number;
  alpha0: number;
  liberalBand: { lower: number; upper: number };
  stringentBand: { lower: number; upper: number };
  withinLiberal: boolean;
  withinStringent: boolean;
  ciIncludesNominal: boolean;
}

export interface ProportionMcseResult {
  proportion: number;
  replications: number;
  roundedCount: number;
  countFloor: number;
  countCeil: number;
  mcse: number;
  clopperPearson: ConfidenceInterval;
  conservativeClopperPearson: ConfidenceInterval;
  wilson: ConfidenceInterval;
  bradley?: BradleyAssessment | undefined;
}

export interface ContinuousMcseInput {
  replications: number;
  empSd: number;
  bias?: number | undefined;
  trueValue?: number | undefined;
  rmse?: number | undefined;
}

export interface ContinuousMcseResult {
  metric: ContinuousMcseMetric;
  replications: number;
  mcse: number;
  formula: string;
}

export interface MonteCarloCellInput {
  label?: string | undefined;
  metric: MonteCarloMetric;
  publishedValue: number;
  publishedDecimals?: number | undefined;
  publishedReplications: number;
  publishedEmpSd?: number | undefined;
  publishedBias?: number | undefined;
  replicatedValue: number;
  replicatedReplications: number;
  replicatedEmpSd?: number | undefined;
  replicatedBias?: number | undefined;
  trueValue?: number | undefined;
  valueSource?: MonteCarloValueSource | undefined;
  digitizedReadingError?: number | undefined;
  nominalTarget?: number | undefined;
  equivalenceMargin?: number | undefined;
  zThreshold?: number | undefined;
  alpha?: number | undefined;
}

export interface SerlinEquivalenceResult {
  margin: number;
  alpha: number;
  tostZ: number;
  tostP: number;
  equivalent: boolean;
}

export interface MonteCarloCellComparison {
  label: string;
  metric: MonteCarloMetric;
  valueSource: MonteCarloValueSource;
  publishedValue: number;
  replicatedValue: number;
  publishedReplications: number;
  replicatedReplications: number;
  publishedMcse: number;
  replicatedMcse: number;
  combinedMcse: number;
  usedReplicatedSdForPublished: boolean;
  publishedDecimals: number;
  roundingError: number;
  digitizedReadingError: number;
  deterministicError: number;
  difference: number;
  absDifference: number;
  excessDifference: number;
  zRaw: number;
  zExcess: number;
  pExcess: number;
  zThreshold: number;
  publishedProportion?: ProportionMcseResult | undefined;
  replicatedProportion?: ProportionMcseResult | undefined;
  serlinEquivalence?: SerlinEquivalenceResult | undefined;
  verdict: MonteCarloVerdict;
  detail: string;
}

export interface MonteCarloGridCellResult extends MonteCarloCellComparison {
  bonferroniPValue: number;
  holmPValue: number;
  bhAdjustedPValue: number;
  bhSignificant: boolean;
  holmSignificant: boolean;
}

export interface MonteCarloGridOptions {
  alpha?: number | undefined;
  zThreshold?: number | undefined;
  fdrAlpha?: number | undefined;
  fwerAlpha?: number | undefined;
}

export interface MonteCarloGridSummary {
  totalCells: number;
  fdrAlpha: number;
  fwerAlpha: number;
  counts: Record<MonteCarloVerdict, number>;
  discrepantCount: number;
  bhSignificantCount: number;
  holmSignificantCount: number;
  maxZExcess: number;
  minPExcess: number;
  overallStatus: "replicated" | "partially_discrepant" | "discrepant";
  cells: MonteCarloGridCellResult[];
}

const LANCZOS_G = 7;
const LANCZOS_COEFFS = [
  0.9999999999998099,
  676.5203681218851,
  -1259.1392167224028,
  771.3234287776531,
  -176.6150291621406,
  12.507343278686905,
  -0.13857109526572012,
  9.984369578019572e-6,
  1.5056327351493116e-7,
] as const;

const DEFAULT_Z_THRESHOLD = 2.5758293035489004;
const Z_95 = 1.959963984540054;
const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);

function logGamma(z: number): number {
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm1 = z - 1;
  let x = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i++) {
    const c = LANCZOS_COEFFS[i];
    if (c !== undefined) {
      x += c / (zm1 + i);
    }
  }
  const t = zm1 + LANCZOS_G + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm1 + 0.5) * Math.log(t) - t + Math.log(x);
}

function lentzBetaContinuedFraction(a: number, b: number, x: number): number {
  const maxIter = 300;
  const eps = 3e-14;
  const fpMin = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpMin) d = fpMin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < eps) break;
  }
  return h;
}

export function regularizedIncompleteBeta(x: number, a: number, b: number): number {
  if (!(a > 0 && b > 0) || !Number.isFinite(x)) return Number.NaN;
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const logFront =
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x);
  const bt = Math.exp(logFront);
  if (x < (a + 1) / (a + b + 2)) {
    return Math.max(0, Math.min(1, (bt * lentzBetaContinuedFraction(a, b, x)) / a));
  }
  return Math.max(0, Math.min(1, 1 - (bt * lentzBetaContinuedFraction(b, a, 1 - x)) / b));
}

export function inverseRegularizedBeta(p: number, a: number, b: number): number {
  if (!(a > 0 && b > 0) || !Number.isFinite(p) || p < 0 || p > 1) return Number.NaN;
  if (p === 0) return 0;
  if (p === 1) return 1;
  if (a === 1) return 1 - (1 - p) ** (1 / b);
  if (b === 1) return p ** (1 / a);

  const logBeta = logGamma(a) + logGamma(b) - logGamma(a + b);
  let lo = 0;
  let hi = 1;
  let x = a / (a + b);
  if (x <= 0 || x >= 1) x = 0.5;

  for (let iter = 0; iter < 80; iter++) {
    const fx = regularizedIncompleteBeta(x, a, b) - p;
    if (Math.abs(fx) <= 1e-14 || hi - lo <= 1e-14) break;
    if (fx < 0) lo = x;
    else hi = x;

    const logPdf = (a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x) - logBeta;
    const pdf = Math.exp(logPdf);
    const newtonStep = pdf > 1e-300 ? x - fx / pdf : Number.NaN;
    if (Number.isFinite(newtonStep) && newtonStep > lo && newtonStep < hi) {
      x = newtonStep;
    } else {
      x = 0.5 * (lo + hi);
    }
  }
  return x;
}

export function standardNormalCdf(z: number): number {
  if (!Number.isFinite(z)) {
    return z > 0 ? 1 : z < 0 ? 0 : Number.NaN;
  }
  if (z === 0) return 0.5;
  const tail = 0.5 * pFromZ(Math.abs(z));
  return z > 0 ? 1 - tail : tail;
}

export function normalQuantile(p: number): number {
  if (!Number.isFinite(p) || p <= 0 || p >= 1) {
    if (p === 0) return Number.NEGATIVE_INFINITY;
    if (p === 1) return Number.POSITIVE_INFINITY;
    return Number.NaN;
  }
  if (p === 0.5) return 0;

  const a1 = -3.969683028665376e1;
  const a2 = 2.209460984245205e2;
  const a3 = -2.759285104469687e2;
  const a4 = 1.38357751867269e2;
  const a5 = -3.066479806614716e1;
  const a6 = 2.506628277459239;

  const b1 = -5.447609879822406e1;
  const b2 = 1.615858368580409e2;
  const b3 = -1.556989798598866e2;
  const b4 = 6.680131188771972e1;
  const b5 = -1.328068155288572e1;

  const c1 = -7.784894002430293e-3;
  const c2 = -3.223964580411365e-1;
  const c3 = -2.400758277161838;
  const c4 = -2.549732539343734;
  const c5 = 4.374664141464968;
  const c6 = 2.938163982698783;

  const d1 = 7.784695709041462e-3;
  const d2 = 3.224671290700398e-1;
  const d3 = 2.445134137142996;
  const d4 = 3.754408661907416;

  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  let x: number;

  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    x =
      (((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) /
      ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
  } else if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    x =
      ((((((a1 * r + a2) * r + a3) * r + a4) * r + a5) * r + a6) * q) /
      (((((b1 * r + b2) * r + b3) * r + b4) * r + b5) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x =
      -(((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) /
      ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
  }

  for (let i = 0; i < 2; i++) {
    const err = standardNormalCdf(x) - p;
    const pdf = INV_SQRT_2PI * Math.exp(-0.5 * x * x);
    if (pdf > 1e-300) {
      const u = err / pdf;
      x -= u / (1 + 0.5 * x * u);
    }
  }
  return x;
}

export function clopperPearsonInterval(
  k: number,
  n: number,
  alpha = 0.05,
): ConfidenceInterval {
  if (
    !Number.isFinite(k) ||
    !Number.isFinite(n) ||
    n < 1 ||
    k < 0 ||
    k > n ||
    !(alpha > 0 && alpha < 1)
  ) {
    return { lower: Number.NaN, upper: Number.NaN, alpha };
  }
  const halfAlpha = alpha / 2;
  const lower =
    k <= 0
      ? 0
      : k >= n
        ? halfAlpha ** (1 / n)
        : inverseRegularizedBeta(halfAlpha, k, n - k + 1);
  const upper =
    k >= n
      ? 1
      : k <= 0
        ? 1 - halfAlpha ** (1 / n)
        : inverseRegularizedBeta(1 - halfAlpha, k + 1, n - k);
  return {
    lower: Math.max(0, Math.min(1, lower)),
    upper: Math.max(0, Math.min(1, upper)),
    alpha,
  };
}

export function wilsonInterval(
  k: number,
  n: number,
  alpha = 0.05,
): ConfidenceInterval {
  if (
    !Number.isFinite(k) ||
    !Number.isFinite(n) ||
    n <= 0 ||
    k < 0 ||
    k > n ||
    !(alpha > 0 && alpha < 1)
  ) {
    return { lower: Number.NaN, upper: Number.NaN, alpha };
  }
  const p = k / n;
  const z = normalQuantile(1 - alpha / 2);
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return {
    lower: Math.max(0, Math.min(1, center - half)),
    upper: Math.max(0, Math.min(1, center + half)),
    alpha,
  };
}

export function computeProportionMcse(
  proportion: number,
  replications: number,
  options?: { alpha?: number | undefined; nominalTarget?: number | undefined },
): ProportionMcseResult {
  const alpha = options?.alpha ?? 0.05;
  if (
    !Number.isFinite(proportion) ||
    proportion < 0 ||
    proportion > 1 ||
    !Number.isFinite(replications) ||
    replications < 1
  ) {
    throw new RangeError(
      `Invalid proportion (${proportion}) or replications (${replications}).`,
    );
  }
  const r = Math.round(replications);
  const mcse = Math.sqrt((proportion * (1 - proportion)) / r);
  const exactCount = proportion * r;
  const roundedCount = Math.max(0, Math.min(r, Math.round(exactCount)));
  const isIntegerCount = Math.abs(exactCount - roundedCount) <= 1e-9;
  const countFloor = isIntegerCount ? roundedCount : Math.max(0, Math.floor(exactCount));
  const countCeil = isIntegerCount ? roundedCount : Math.min(r, Math.ceil(exactCount));

  const cpExact = clopperPearsonInterval(roundedCount, r, alpha);
  const cpConservative = isIntegerCount
    ? cpExact
    : {
        lower: clopperPearsonInterval(countFloor, r, alpha).lower,
        upper: clopperPearsonInterval(countCeil, r, alpha).upper,
        alpha,
      };
  const wilson = wilsonInterval(exactCount, r, alpha);

  let bradley: BradleyAssessment | undefined;
  if (
    options?.nominalTarget !== undefined &&
    Number.isFinite(options.nominalTarget) &&
    options.nominalTarget > 0 &&
    options.nominalTarget < 1
  ) {
    const target = options.nominalTarget;
    const alpha0 = Math.min(target, 1 - target);
    const liberalBand = {
      lower: Math.max(0, target - 0.5 * alpha0),
      upper: Math.min(1, target + 0.5 * alpha0),
    };
    const stringentBand = {
      lower: Math.max(0, target - 0.1 * alpha0),
      upper: Math.min(1, target + 0.1 * alpha0),
    };
    bradley = {
      nominalTarget: target,
      alpha0,
      liberalBand,
      stringentBand,
      withinLiberal:
        proportion >= liberalBand.lower - 1e-12 &&
        proportion <= liberalBand.upper + 1e-12,
      withinStringent:
        proportion >= stringentBand.lower - 1e-12 &&
        proportion <= stringentBand.upper + 1e-12,
      ciIncludesNominal:
        target >= cpConservative.lower - 1e-12 &&
        target <= cpConservative.upper + 1e-12,
    };
  }

  return {
    proportion,
    replications: r,
    roundedCount,
    countFloor,
    countCeil,
    mcse,
    clopperPearson: cpExact,
    conservativeClopperPearson: cpConservative,
    wilson,
    bradley,
  };
}

export function computeContinuousMcse(
  metric: ContinuousMcseMetric,
  input: ContinuousMcseInput,
): ContinuousMcseResult {
  const r = input.replications;
  const s = input.empSd;
  if (!Number.isFinite(r) || r < 1 || !Number.isFinite(s) || s < 0) {
    throw new RangeError(`Invalid replications (${r}) or empirical SD (${s}).`);
  }

  if (metric === "bias" || metric === "mean_estimate") {
    return {
      metric,
      replications: r,
      mcse: s / Math.sqrt(r),
      formula: "S / sqrt(R)",
    };
  }

  if (metric === "relative_bias") {
    const tv = input.trueValue;
    if (tv === undefined || !Number.isFinite(tv) || Math.abs(tv) <= 1e-15) {
      throw new RangeError("relative_bias MCSE requires a finite non-zero trueValue.");
    }
    return {
      metric,
      replications: r,
      mcse: s / (Math.sqrt(r) * Math.abs(tv)),
      formula: "(S / sqrt(R)) / |theta_true|",
    };
  }

  if (metric === "emp_se") {
    if (r < 2) {
      throw new RangeError("emp_se MCSE requires replications >= 2.");
    }
    return {
      metric,
      replications: r,
      mcse: s / Math.sqrt(2 * (r - 1)),
      formula: "EmpSE / sqrt(2 * (R - 1))",
    };
  }

  if (r < 2) {
    throw new RangeError("rmse MCSE requires replications >= 2.");
  }
  const bias = input.bias ?? 0;
  const rmse = input.rmse ?? Math.sqrt(bias * bias + s * s);
  if (!(rmse > 0)) {
    return {
      metric: "rmse",
      replications: r,
      mcse: 0,
      formula: "0 (zero-RMSE guard)",
    };
  }
  const numerator = (bias * bias * s * s) / r + (s ** 4) / (2 * (r - 1));
  return {
    metric: "rmse",
    replications: r,
    mcse: Math.sqrt(Math.max(0, numerator) / (rmse * rmse)),
    formula: "sqrt((Bias^2 * S^2 / R + EmpSE^4 / (2 * (R - 1))) / RMSE^2)",
  };
}

function isProportionMetric(metric: MonteCarloMetric): metric is ProportionMcseMetric {
  return (
    metric === "proportion" ||
    metric === "type1_error" ||
    metric === "power" ||
    metric === "coverage"
  );
}

function inferReportedDecimals(value: number): number {
  if (!Number.isFinite(value)) return 3;
  const abs = Math.abs(value);
  if (abs === 0) return 3;
  const str = Number(abs.toPrecision(10)).toString();
  if (str.includes("e") || str.includes("E")) return 6;
  const dot = str.indexOf(".");
  if (dot === -1) return 0;
  return Math.min(6, str.length - dot - 1);
}

export function compareMonteCarloCell(
  input: MonteCarloCellInput,
): MonteCarloCellComparison {
  const label = input.label ?? input.metric;
  const valueSource: MonteCarloValueSource = input.valueSource ?? "table";
  const alpha = input.alpha ?? 0.05;
  const zThreshold =
    input.zThreshold ??
    (input.alpha !== undefined ? normalQuantile(1 - input.alpha / 2) : DEFAULT_Z_THRESHOLD);

  let publishedMcse: number;
  let replicatedMcse: number;
  let usedReplicatedSdForPublished = false;
  let publishedProportion: ProportionMcseResult | undefined;
  let replicatedProportion: ProportionMcseResult | undefined;

  if (isProportionMetric(input.metric)) {
    publishedProportion = computeProportionMcse(
      input.publishedValue,
      input.publishedReplications,
      { alpha, nominalTarget: input.nominalTarget },
    );
    replicatedProportion = computeProportionMcse(
      input.replicatedValue,
      input.replicatedReplications,
      { alpha, nominalTarget: input.nominalTarget },
    );
    publishedMcse = publishedProportion.mcse;
    replicatedMcse = replicatedProportion.mcse;
  } else {
    const repSd =
      input.metric === "emp_se"
        ? input.replicatedEmpSd ?? input.replicatedValue
        : input.replicatedEmpSd;
    if (repSd === undefined || !Number.isFinite(repSd) || repSd < 0) {
      throw new RangeError(
        `Metric "${input.metric}" requires replicatedEmpSd (non-negative).`,
      );
    }
    let pubSd: number;
    if (input.metric === "emp_se") {
      pubSd = input.publishedEmpSd ?? input.publishedValue;
    } else if (input.publishedEmpSd !== undefined) {
      pubSd = input.publishedEmpSd;
    } else if (
      input.metric === "rmse" &&
      input.publishedBias !== undefined &&
      input.publishedValue * input.publishedValue >= input.publishedBias * input.publishedBias
    ) {
      pubSd = Math.sqrt(
        input.publishedValue * input.publishedValue -
          input.publishedBias * input.publishedBias,
      );
    } else {
      pubSd = repSd;
      usedReplicatedSdForPublished = true;
    }

    publishedMcse = computeContinuousMcse(input.metric, {
      replications: input.publishedReplications,
      empSd: pubSd,
      bias: input.publishedBias ?? (input.metric === "bias" ? input.publishedValue : undefined),
      trueValue: input.trueValue,
      rmse: input.metric === "rmse" ? input.publishedValue : undefined,
    }).mcse;

    replicatedMcse = computeContinuousMcse(input.metric, {
      replications: input.replicatedReplications,
      empSd: repSd,
      bias: input.replicatedBias ?? (input.metric === "bias" ? input.replicatedValue : undefined),
      trueValue: input.trueValue,
      rmse: input.metric === "rmse" ? input.replicatedValue : undefined,
    }).mcse;
  }

  const combinedMcse = Math.hypot(publishedMcse, replicatedMcse);
  const publishedDecimals =
    input.publishedDecimals ?? inferReportedDecimals(input.publishedValue);
  const roundingError =
    publishedDecimals === Number.POSITIVE_INFINITY
      ? 0
      : 0.5 * 10 ** -Math.max(0, publishedDecimals);
  const digitizedReadingError =
    valueSource === "figure_digitized" ? Math.max(0, input.digitizedReadingError ?? 0) : 0;
  const deterministicError = roundingError + digitizedReadingError;

  const difference = input.replicatedValue - input.publishedValue;
  const absDifference = Math.abs(difference);
  const excessDifference = Math.max(0, absDifference - deterministicError);
  const zRaw =
    combinedMcse > 0
      ? absDifference / combinedMcse
      : absDifference <= 1e-12
        ? 0
        : Number.POSITIVE_INFINITY;
  const zExcess =
    combinedMcse > 0
      ? excessDifference / combinedMcse
      : excessDifference <= 1e-12
        ? 0
        : Number.POSITIVE_INFINITY;
  const pExcess = Number.isFinite(zExcess) ? pFromZ(zExcess) : 0;

  let serlinEquivalence: SerlinEquivalenceResult | undefined;
  if (
    input.equivalenceMargin !== undefined &&
    Number.isFinite(input.equivalenceMargin) &&
    input.equivalenceMargin > 0
  ) {
    const margin = input.equivalenceMargin;
    const worstGap = absDifference + deterministicError;
    const tostZ =
      combinedMcse > 0
        ? (margin - worstGap) / combinedMcse
        : worstGap < margin
          ? Number.POSITIVE_INFINITY
          : Number.NEGATIVE_INFINITY;
    const tostP = Number.isFinite(tostZ)
      ? 1 - standardNormalCdf(tostZ)
      : tostZ > 0
        ? 0
        : 1;
    serlinEquivalence = {
      margin,
      alpha,
      tostZ,
      tostP,
      equivalent: tostP < alpha,
    };
  }

  let verdict: MonteCarloVerdict;
  if (absDifference <= Z_95 * combinedMcse + 1e-12) {
    verdict = "replicated";
  } else if (absDifference <= roundingError + zThreshold * combinedMcse + 1e-12) {
    verdict = "within_mcse_and_rounding";
  } else if (digitizedReadingError > 0 && zExcess <= zThreshold + 1e-12) {
    verdict = "within_digitize_error";
  } else if (serlinEquivalence?.equivalent === true) {
    verdict = "serlin_equivalent";
  } else {
    verdict = "discrepant";
  }

  const detail = `${label}: published ${input.publishedValue} (R=${input.publishedReplications}, MCSE=${publishedMcse.toFixed(5)}) vs replicated ${input.replicatedValue} (R=${input.replicatedReplications}, MCSE=${replicatedMcse.toFixed(5)}); |diff|=${absDifference.toFixed(5)}, detErr=${deterministicError.toFixed(5)}, excess=${excessDifference.toFixed(5)}, z=${Number.isFinite(zExcess) ? zExcess.toFixed(3) : "Inf"}, p=${pExcess.toExponential(3)} -> ${verdict}.`;

  return {
    label,
    metric: input.metric,
    valueSource,
    publishedValue: input.publishedValue,
    replicatedValue: input.replicatedValue,
    publishedReplications: input.publishedReplications,
    replicatedReplications: input.replicatedReplications,
    publishedMcse,
    replicatedMcse,
    combinedMcse,
    usedReplicatedSdForPublished,
    publishedDecimals,
    roundingError,
    digitizedReadingError,
    deterministicError,
    difference,
    absDifference,
    excessDifference,
    zRaw,
    zExcess,
    pExcess,
    zThreshold,
    publishedProportion,
    replicatedProportion,
    serlinEquivalence,
    verdict,
    detail,
  };
}

export function compareMonteCarloGrid(
  cells: readonly MonteCarloCellInput[],
  options?: MonteCarloGridOptions,
): MonteCarloGridSummary {
  const fdrAlpha = options?.fdrAlpha ?? 0.05;
  const fwerAlpha = options?.fwerAlpha ?? 0.05;
  const rawResults = cells.map((cell, idx) =>
    compareMonteCarloCell({
      ...cell,
      label: cell.label ?? `Cell ${idx + 1}`,
      alpha: cell.alpha ?? options?.alpha,
      zThreshold: cell.zThreshold ?? options?.zThreshold,
    }),
  );

  const m = rawResults.length;
  const indexed = rawResults.map((res, idx) => ({ idx, p: res.pExcess }));
  const sorted = indexed.toSorted((a, b) => a.p - b.p);

  const holmAdjusted = Array.from({ length: m }, () => 1);
  let runningHolm = 0;
  for (let rank = 0; rank < m; rank++) {
    const item = sorted[rank];
    if (item === undefined) continue;
    const rawAdj = Math.min(1, item.p * (m - rank));
    runningHolm = Math.max(runningHolm, rawAdj);
    holmAdjusted[item.idx] = runningHolm;
  }

  const bhAdjusted = Array.from({ length: m }, () => 1);
  let runningBh = 1;
  for (let rank = m - 1; rank >= 0; rank--) {
    const item = sorted[rank];
    if (item === undefined) continue;
    const rawAdj = Math.min(1, (item.p * m) / (rank + 1));
    runningBh = Math.min(runningBh, rawAdj);
    bhAdjusted[item.idx] = runningBh;
  }

  const counts: Record<MonteCarloVerdict, number> = {
    replicated: 0,
    within_mcse_and_rounding: 0,
    within_digitize_error: 0,
    serlin_equivalent: 0,
    discrepant: 0,
  };

  let maxZExcess = 0;
  let minPExcess = 1;
  let bhSignificantCount = 0;
  let holmSignificantCount = 0;

  const gridCells: MonteCarloGridCellResult[] = [];
  for (let idx = 0; idx < rawResults.length; idx++) {
    const res = rawResults[idx];
    if (res === undefined) continue;
    counts[res.verdict] += 1;
    if (res.zExcess > maxZExcess) maxZExcess = res.zExcess;
    if (res.pExcess < minPExcess) minPExcess = res.pExcess;
    const bonferroniPValue = Math.min(1, res.pExcess * Math.max(1, m));
    const holmPValue = holmAdjusted[idx] ?? 1;
    const bhAdjustedPValue = bhAdjusted[idx] ?? 1;
    const reconciled =
      res.verdict === "within_digitize_error" || res.verdict === "serlin_equivalent";
    const bhSignificant = !reconciled && bhAdjustedPValue < fdrAlpha;
    const holmSignificant = !reconciled && holmPValue < fwerAlpha;
    if (bhSignificant) bhSignificantCount += 1;
    if (holmSignificant) holmSignificantCount += 1;
    gridCells.push({
      ...res,
      bonferroniPValue,
      holmPValue,
      bhAdjustedPValue,
      bhSignificant,
      holmSignificant,
    });
  }

  const discrepantCount = counts.discrepant;
  const overallStatus =
    discrepantCount === 0
      ? "replicated"
      : discrepantCount === m
        ? "discrepant"
        : "partially_discrepant";

  return {
    totalCells: m,
    fdrAlpha,
    fwerAlpha,
    counts,
    discrepantCount,
    bhSignificantCount,
    holmSignificantCount,
    maxZExcess,
    minPExcess: m > 0 ? minPExcess : 1,
    overallStatus,
    cells: gridCells,
  };
}
