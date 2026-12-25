import {
  pairedMargins,
  differencePrecision,
  fisher,
  wilsonLimits,
} from "./author-inference";
import { missingGroups } from "./author-allocation";
import { pFromChi2, pFromZ } from "./forensics/stat-table";
import {
  reestimateMediationFromMoments,
  reestimateOlsFromMoments,
} from "./forensics/sufficient-stats";
import { compareMonteCarloCell } from "./forensics/mcse-compare";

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
  ols2: ["Sample N", "r(X1,Y)", "r(X2,Y)", "r(X1,X2)"],
  mediation3: ["Sample N", "r(X,M)", "r(X,Y)", "r(M,Y)"],
  mcseProp: [
    "Published proportion",
    "Published replications",
    "Replicated proportion",
    "Replicated replications",
  ],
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
ols2 [sample N,r(X1,Y),r(X2,Y),r(X1,X2)] re-estimate standardized 2-predictor OLS regression (betas, SEs, t, p, R^2, F, VIF) from printed correlations with ±0.005 rounding sensitivity bounds.
mediation3 [sample N,r(X,M),r(X,Y),r(M,Y)] re-estimate single-mediator path model (a, b, c, c', indirect ab, Sobel SE, z, p) from printed correlations with ±0.005 rounding sensitivity bounds.
mcseProp [published proportion,published replications,replicated proportion,replicated replications] compare Monte Carlo simulation proportions on the 0-1 scale using combined MCSE, exact Clopper-Pearson 95% CIs, and rounding-adjusted excess z/p.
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
  if (
    method === "ols2" &&
    len === 4 &&
    count(a) &&
    a > 3 &&
    Math.abs(b) < 1 &&
    Math.abs(c) < 1 &&
    Math.abs(d) < 1
  ) {
    const res = reestimateOlsFromMoments({
      n: a,
      variables: ["X1", "X2", "Y"],
      correlations: [
        [1, d, b],
        [d, 1, c],
        [b, c, 1],
      ],
      outcome: "Y",
      predictors: ["X1", "X2"],
      corrDecimals: 2,
    });
    if (!res.ok) {
      return (
        "Two-predictor OLS from correlations failed · " +
        (res.reason ?? "correlation matrix is not positive definite") +
        " Check for transcription errors or pairwise deletion."
      );
    }
    const c1 = res.coefficients[0];
    const c2 = res.coefficients[1];
    if (!c1 || !c2) return;
    return (
      "2-predictor standardized OLS (N = " +
      a +
      ") · β1 = " +
      show(c1.beta) +
      " (SE = " +
      show(c1.seBeta) +
      ", t = " +
      show(c1.t) +
      ", p " +
      prob(c1.p) +
      ", ±0.005 range " +
      show(c1.roundingEnvelope.beta.min) +
      " to " +
      show(c1.roundingEnvelope.beta.max) +
      ") · β2 = " +
      show(c2.beta) +
      " (SE = " +
      show(c2.seBeta) +
      ", t = " +
      show(c2.t) +
      ", p " +
      prob(c2.p) +
      ", ±0.005 range " +
      show(c2.roundingEnvelope.beta.min) +
      " to " +
      show(c2.roundingEnvelope.beta.max) +
      ") · R² = " +
      show(res.r2) +
      " (range " +
      show(res.r2Envelope.min) +
      " to " +
      show(res.r2Envelope.max) +
      ") · F(2, " +
      res.dfResidual +
      ") = " +
      show(res.fStatistic) +
      ", p " +
      prob(res.fPValue) +
      " · VIF = " +
      show(c1.vif) +
      (res.illConditioned
        ? ". High collinearity amplifies correlation rounding uncertainty."
        : ". Assumes complete-case Pearson correlations and standard OLS.")
    );
  }
  if (
    method === "mediation3" &&
    len === 4 &&
    count(a) &&
    a > 3 &&
    Math.abs(b) < 1 &&
    Math.abs(c) < 1 &&
    Math.abs(d) < 1
  ) {
    const res = reestimateMediationFromMoments({
      n: a,
      variables: ["X", "M", "Y"],
      correlations: [
        [1, b, c],
        [b, 1, d],
        [c, d, 1],
      ],
      x: "X",
      mediators: ["M"],
      y: "Y",
      corrDecimals: 2,
    });
    if (!res.ok) {
      return (
        "Single-mediator path check failed · " +
        (res.reason ?? "correlation matrix is not positive definite") +
        " Check for transcription errors or pairwise deletion."
      );
    }
    const spec = res.specificIndirect[0];
    if (!spec) return;
    return (
      "Single-mediator standardized paths (N = " +
      a +
      ") · a = " +
      show(spec.a.beta) +
      " (SE = " +
      show(spec.a.seBeta) +
      ") · b = " +
      show(spec.b.beta) +
      " (SE = " +
      show(spec.b.seBeta) +
      ") · total c = " +
      show(res.totalEffect.beta) +
      " · direct c' = " +
      show(res.directEffect.beta) +
      " · indirect ab = " +
      show(spec.indirectBeta) +
      " (Sobel SE = " +
      show(spec.sobelSeBeta) +
      ", z = " +
      show(spec.sobelZBeta) +
      ", p " +
      prob(spec.sobelPBeta) +
      ", ±0.005 range " +
      show(spec.indirectBetaEnvelope.min) +
      " to " +
      show(spec.indirectBetaEnvelope.max) +
      "). Assumes complete-case linear OLS mediation."
    );
  }
  if (
    method === "mcseProp" &&
    len === 4 &&
    a >= 0 &&
    a <= 1 &&
    count(b) &&
    b >= 1 &&
    c >= 0 &&
    c <= 1 &&
    count(d) &&
    d >= 1
  ) {
    const cmp = compareMonteCarloCell({
      metric: "proportion",
      publishedValue: a,
      publishedReplications: b,
      replicatedValue: c,
      replicatedReplications: d,
    });
    const pubCp = cmp.publishedProportion?.conservativeClopperPearson;
    const repCp = cmp.replicatedProportion?.conservativeClopperPearson;
    return (
      "Monte Carlo proportion comparison · published " +
      show(a) +
      " (R = " +
      b +
      ", MCSE = " +
      show(cmp.publishedMcse) +
      (pubCp
        ? ", exact 95% CI " + show(pubCp.lower) + "–" + show(pubCp.upper)
        : "") +
      ") vs replicated " +
      show(c) +
      " (R = " +
      d +
      ", MCSE = " +
      show(cmp.replicatedMcse) +
      (repCp
        ? ", exact 95% CI " + show(repCp.lower) + "–" + show(repCp.upper)
        : "") +
      ") · combined MCSE = " +
      show(cmp.combinedMcse) +
      " · excess z = " +
      (Number.isFinite(cmp.zExcess) ? show(cmp.zExcess) : "∞") +
      " · two-sided p " +
      prob(cmp.pExcess) +
      " · verdict " +
      cmp.verdict +
      ". Independent binomial replications adjusted for published rounding."
    );
  }
  return;
}
