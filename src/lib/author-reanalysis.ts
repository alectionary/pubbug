import {
  pairedMargins,
  differencePrecision,
  fisher,
  wilsonLimits,
} from "./author-inference";
import { missingGroups } from "./author-allocation";
import { pFromChi2, pFromZ } from "./forensics/stat-table";

export const reanalysisInputs = {
  differencePrecision: ["Estimate A", "SE of A", "Estimate B", "SE of B"],
  pairedMargins: ["Positive at first", "Positive at second", "Complete pairs"],
  paired: [
    "Mean before",
    "SD before",
    "Mean after",
    "SD after",
    "Complete pairs",
  ],
  combined: [],
  overlap: ["Count A", "Count B", "Total"],
  attrition: [
    "Events A",
    "Observed A",
    "Assigned A",
    "Events B",
    "Observed B",
    "Assigned B",
  ],
  logit: ["Coefficient", "Standard error"],
  table: [],
  missingGroups: ["Full sample", "Full event count"],
  proportionSize: [
    "Population",
    "Expected %",
    "Margin in percentage points",
    "Confidence %",
  ],
  diagnostic: [
    "Total tested",
    "Reference positive",
    "Sensitivity %",
    "Specificity %",
  ],
  interval: ["Estimate", "Lower 95% limit", "Upper 95% limit"],
  logInterval: ["Ratio", "Lower 95% limit", "Upper 95% limit"],
};

export const reanalysisTask = `For design-specific checks use these additional methods. All inputs must be printed in the supplied text. Never invent correlations or paired tests.
pairedMargins [positive count first,positive count second,number of complete pairs] limits on discordance and exact McNemar inference when only binary margins on the same people are reported. Do not mix independent groups or changing denominators.
differencePrecision [estimate A,SE A,estimate B,SE B] contrast under unknown covariance, normal interval if independent and correlation needed to exclude zero. Use reported standard errors only, never SDs. Match units, sign, endpoint and scale. Do not subtract untransformed ratios.
missingGroups [full sample size,full event count,events A,non-events A,events B,non-events B,...] enumerate all allocations when the grouping variable is missing for some people but binary outcomes are known. Prioritize this check for incomplete cross-tabs including when only the full non-event count is printed (reverse event coding throughout). Name the coding. Both totals and all cells must be printed. No adjustment. Limited to 10,000 allocations.
overlap [count A,count B,total] sharp limits for the joint count and for either event in the same people when cross-classification is unknown. Use for composite outcomes or overlapping conditions.
attrition [events A,observed A,assigned A,events B,observed B,assigned B] worst and best case risk difference for a binary endpoint with missing follow-up. Never treat a mean or a number of visits as a participant count.
paired [mean before,SD before,mean after,SD after,n paired] bounds on SE for two measurements of the same units. Name the order. Do not mix independent groups or different follow-up populations.
combined [mean,SD,n,mean,SD,n,...] pool disjoint subgroups, reconstruct overall mean and sample SD including between-group variation. Compare to the stated total.
logit [logistic coefficient,standard error] recover Wald inference and odds ratio.
table [events A,non-events A,events B,non-events B,...] independent categories, Pearson test and crude 2x2 odds ratio. Enter actual cell counts, NEVER group totals. Identify event and reference. No adjusted inference.
proportionSize [population,expected percent,absolute margin in percentage points,confidence percent] finite sample size at 95 percent confidence, inputs on the 0-100 scale.
diagnostic [total tested,reference positive count,sensitivity percent,specificity percent] reconstruct the confusion matrix and uncertainty for the same cutoff and sample. Prefer this over isolated percentages. Do not substitute screen positives for reference positives.
interval [estimate,lower,upper] approximate two-sided p for a symmetric normal 95% confidence interval for a difference. logInterval same for positive ratios (log scale). Only apply to approximate Wald intervals, never prediction intervals or bootstrap bounds. Check null inclusion separately.
`;

const show = (n: number) => Number(n.toPrecision(6)).toString();
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const prob = (n: number) => (n < 1e-12 ? "< 1e-12" : "= " + show(n));
const critical = 1.959963984540054;

function wilson(x: number, n: number) {
  if (!n) return "undefined";
  const [low, high] = wilsonLimits(x, n);
  const p = x / n;
  return (
    show(100 * p) + "% (" + show(100 * low) + "–" + show(100 * high) + "%)"
  );
}

export function reanalyze(method: string, values: number[]) {
  const [a = 0, b = 0, c = 0, d = 0, e = 0] = values;
  const len = values.length;
  if (!values.every(Number.isFinite)) return;
  if (method === "pairedMargins" && len === 3) return pairedMargins(a, b, c);
  if (method === "differencePrecision" && len === 4)
    return differencePrecision(a, b, c, d);
  if (method === "missingGroups") return missingGroups(values);
  if (
    method === "overlap" &&
    len === 3 &&
    values.every(count) &&
    c > 0 &&
    a <= c &&
    b <= c
  ) {
    const low = Math.max(0, a - (c - b)),
      high = Math.min(a, b);
    return (
      "Both events · " +
      low +
      " to " +
      high +
      " of " +
      c +
      " · At least one · " +
      (a - high + b) +
      " to " +
      (a - low + b) +
      ". Bounds require the same population and complete classifications. Margins alone do not identify individual records."
    );
  }
  if (method === "attrition" && len === 6 && values.every(count)) {
    const f = values[5] ?? 0;
    if (!b || !e || a > b || b > c || d > e || e > f) return;
    const low = a / c - (f - e + d) / f;
    const high = (c - b + a) / c - d / f;
    return (
      "Risk A minus B · observed " +
      show(100 * (a / b - d / e)) +
      " percentage points · with " +
      (c - b) +
      " and " +
      (f - e) +
      " outcomes missing, bounds " +
      show(100 * low) +
      " to " +
      show(100 * high) +
      " percentage points. Assign every missing event to B and none to A, then reverse. These bounds describe missingness only and exclude sampling uncertainty."
    );
  }
  if (
    method === "paired" &&
    len === 5 &&
    count(e) &&
    e > 1 &&
    b >= 0 &&
    d >= 0
  ) {
    const se = (rho: number) =>
      show(Math.sqrt((b * b + d * d - 2 * rho * b * d) / e));
    return (
      "Second minus first = " +
      show(c - a) +
      " · SE of paired mean change ranges from " +
      se(1) +
      " to " +
      se(-1) +
      " across correlations +1 to −1. At r = 0.5, SE = " +
      se(0.5) +
      ". Requires the same complete pairs. A rank test cannot be reconstructed from these moments."
    );
  }
  if (method === "combined" && len >= 6 && len % 3 === 0) {
    let total = 0,
      mean = 0,
      ss = 0;
    for (let i = 0; i < len; i += 3) {
      const m = values[i] ?? Number.NaN,
        s = values[i + 1] ?? Number.NaN,
        n = values[i + 2] ?? Number.NaN;
      if (!count(n) || n < 2 || s < 0 || !count(total + n)) return;
      ss += (n - 1) * s * s + ((total * n) / (total + n)) * (m - mean) ** 2;
      mean += (n / (total + n)) * (m - mean);
      total += n;
    }
    return (
      "Combined n = " +
      total +
      " · weighted mean = " +
      show(mean) +
      " · sample SD = " +
      show(Math.sqrt(ss / (total - 1))) +
      " including between-group variation. Requires mutually exclusive groups and common units. Allow for rounding."
    );
  }
  if (method === "logit" && len === 2 && b > 0) {
    return (
      "Odds ratio = " +
      show(Math.exp(a)) +
      " · Wald 95% CI " +
      show(Math.exp(a - critical * b)) +
      " to " +
      show(Math.exp(a + critical * b)) +
      " · z = " +
      show(a / b) +
      " · two-sided p " +
      prob(pFromZ(a / b)) +
      ". This checks model output only."
    );
  }
  if (method === "table" && len >= 4 && len % 2 === 0 && values.every(count)) {
    let events = 0,
      total = 0;
    const sizes = [];
    for (let i = 0; i < len; i += 2) {
      const n = (values[i] ?? Number.NaN) + (values[i + 1] ?? Number.NaN);
      if (!n || !count(total + n)) return;
      sizes.push(n);
      total += n;
      events += values[i] ?? Number.NaN;
    }
    if (!events || events === total) return;
    let chi = 0,
      min = Infinity;
    for (const [i, n] of sizes.entries()) {
      const expected = (n * events) / total,
        other = (n * (total - events)) / total;
      min = Math.min(min, expected, other);
      chi +=
        ((values[i * 2] ?? Number.NaN) - expected) ** 2 / expected +
        ((values[i * 2 + 1] ?? Number.NaN) - other) ** 2 / other;
    }
    let odds = "";
    if (len === 4 && values.every((v) => v > 0)) {
      const or = (a * d) / (b * c),
        half = critical * Math.sqrt(1 / a + 1 / b + 1 / c + 1 / d);
      odds =
        " · crude odds ratio A vs B = " +
        show(or) +
        " (Wald 95% CI " +
        show(or * Math.exp(-half)) +
        " to " +
        show(or * Math.exp(half)) +
        ")";
    }
    const df = sizes.length - 1;
    const exact = len === 4 ? fisher(a, a + b, c, c + d) : "";
    return (
      "Independent counts · " +
      events +
      "/" +
      total +
      " events · Pearson χ²(" +
      df +
      ") = " +
      show(chi) +
      " · asymptotic p " +
      prob(pFromChi2(chi, df)) +
      odds +
      exact +
      " · smallest expected count " +
      show(min) +
      (min < 5
        ? exact
          ? ". Sparse cells. The Pearson approximation can be unreliable. Fisher conditions on the margins."
          : ". Sparse cells. Check exact inference before interpretation."
        : ". No continuity correction or adjustment.")
    );
  }
  if (
    method === "proportionSize" &&
    len === 4 &&
    count(a) &&
    a > 1 &&
    b > 0 &&
    b < 100 &&
    c > 0 &&
    c < 100 &&
    d === 95
  ) {
    const v = critical ** 2 * b * (100 - b);
    const n = (a * v) / ((a - 1) * c * c + v);
    return (
      "Simple random sample for one proportion · " +
      show(n) +
      " → " +
      Math.ceil(n) +
      " complete observations · " +
      show((n * b) / 100) +
      " expected events before rounding. Does not allow for nonresponse or justify regression precision."
    );
  }
  if (
    method === "diagnostic" &&
    len === 4 &&
    count(a) &&
    count(b) &&
    b > 0 &&
    a > b &&
    c >= 0 &&
    c <= 100 &&
    d >= 0 &&
    d <= 100
  ) {
    const neg = a - b,
      tp = Math.round((b * c) / 100),
      tn = Math.round((neg * d) / 100),
      fp = neg - tn,
      fn = b - tp;
    return (
      "Nearest integer reconstruction · TP " +
      tp +
      ", FN " +
      fn +
      ", TN " +
      tn +
      ", FP " +
      fp +
      " · sensitivity " +
      wilson(tp, b) +
      " · specificity " +
      wilson(tn, neg) +
      " · PPV " +
      wilson(tp, tp + fp) +
      " · NPV " +
      wilson(tn, tn + fn) +
      " · Youden J = " +
      show((tp * neg - fp * b) / (b * neg)) +
      ". Wilson 95% intervals for the four proportions conditional on these counts. Check rounding, weighting and denominators before comparing. Rounded rates may permit multiple tables."
    );
  }
  if (
    (method === "interval" || method === "logInterval") &&
    len === 3 &&
    b < a &&
    a < c
  ) {
    const log = method === "logInterval";
    if (log && b <= 0) return;
    const transform = (x: number) => (log ? Math.log(x) : x);
    const l = transform(b),
      r = transform(c),
      est = transform(a);
    const se = (r - l) / (2 * critical);
    const inclusion =
      "95% interval " +
      (l <= 0 && r >= 0 ? "includes" : "excludes") +
      " the null " +
      (log ? "1" : "0");
    if (Math.abs(est - (r + l) / 2) > (r - l) * 0.05)
      return (
        inclusion +
        ". Asymmetric on the analysis scale. Check the original interval method."
      );
    return (
      inclusion +
      " · approximate " +
      (log ? "log-scale " : "") +
      "SE = " +
      show(se) +
      " · two-sided p " +
      prob(pFromZ(est / se)) +
      " assuming a normal Wald interval. Rounding can affect borderline results."
    );
  }
  return;
}
