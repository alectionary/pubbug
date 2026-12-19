import { regularizedBeta } from "./forensics/stat-table";

const z = 1.959963984540054;
const show = (x: number) => Number(x.toPrecision(6)).toString();
const probability = (p: number) => (p < 1e-12 ? "< 1e-12" : "= " + show(p));

export function wilsonLimits(x: number, n: number) {
  const p = x / n;
  const center = (x + (z * z) / 2) / (n + z * z);
  const half = (z * Math.sqrt(n * p * (1 - p) + (z * z) / 4)) / (n + z * z);
  return [x === 0 ? 0 : center - half, x === n ? 1 : center + half] as const;
}

export function fisher(a: number, n: number, b: number, m: number) {
  const cases = a + b;
  const lo = Math.max(0, cases - m);
  const hi = Math.min(n, cases);
  if (!Number.isSafeInteger(n + m) || hi === lo || hi - lo > 20000) return "";
  const weights = [0];
  let logWeight = 0;
  let peak = 0;
  for (let k = lo; k < hi; k++) {
    logWeight += Math.log(
      ((n - k) * (cases - k)) / ((k + 1) * (m - cases + k + 1)),
    );
    weights.push(logWeight);
    peak = Math.max(peak, logWeight);
  }
  const observed = weights[a - lo];
  if (observed === undefined) return "";
  let sum = 0;
  let extreme = 0;
  for (const w of weights) {
    const mass = Math.exp(w - peak);
    sum += mass;
    if (w <= observed + 1e-7) extreme += mass;
  }
  return " · two-sided Fisher exact p " + probability(extreme / sum);
}

export function riskPrecision(a: number, n: number, b: number, m: number) {
  const left = a / n,
    right = b / m;
  const [l1, u1] = wilsonLimits(a, n);
  const [l2, u2] = wilsonLimits(b, m);
  const low = left - right - Math.hypot(left - l1, u2 - right);
  const high = left - right + Math.hypot(u1 - left, right - l2);
  return (
    " · Newcombe 95% CI for the difference " +
    show(low * 100) +
    " to " +
    show(high * 100) +
    " percentage points" +
    fisher(a, n, b, m) +
    ". Assumes independent groups, with no adjustment for covariates, clustering or multiple tests."
  );
}

export function pairedMargins(first: number, last: number, n: number) {
  if (
    ![first, last, n].every(Number.isSafeInteger) ||
    n <= 0 ||
    n > 100000 ||
    first < 0 ||
    last < 0 ||
    first > n ||
    last > n
  )
    return;
  const diff = last - first,
    min = Math.abs(diff),
    max = Math.min(first + last, 2 * n - first - last);
  const exact = (d: number) => {
    const k = (d - min) / 2;
    return min <= 1 ? 1 : Math.min(1, 2 * regularizedBeta(0.5, d - k, k + 1));
  };
  return (
    "Second minus first = " +
    show((100 * diff) / n) +
    " percentage points · discordant pairs " +
    min +
    " to " +
    max +
    (max === 0
      ? ". No discordant pairs to test."
      : " · two-sided exact McNemar p " +
        probability(exact(min)) +
        (max > min
          ? " at minimum discordance and p " +
            probability(exact(max)) +
            " at maximum discordance."
          : " with known discordance.") +
        (min === 0
          ? " With zero discordant pairs, p = 1 by convention."
          : "")) +
    " Assumes the same independent pairs, complete binary measurements and no weighting. The margins alone do not tell us who changed."
  );
}

export function differencePrecision(
  a: number,
  sa: number,
  b: number,
  sb: number,
) {
  if (!(sa > 0 && sb > 0)) return;
  const gap = a - b;
  const se = Math.hypot(sa, sb);
  const threshold = (sa * sa + sb * sb - (gap / z) ** 2) / (2 * sa * sb);
  const range = (s: number) => show(gap - z * s) + " to " + show(gap + z * s);
  const verdict =
    threshold >= 1
      ? "No admissible correlation gives an interval excluding zero."
      : threshold < -1
        ? "The interval excludes zero even at the largest SE."
        : "Excluding zero requires correlation above " +
          show(threshold) +
          " between the two estimates.";
  return (
    "First minus second = " +
    show(gap) +
    " · SE " +
    show(Math.abs(sa - sb)) +
    " to " +
    show(sa + sb) +
    " as correlation ranges from +1 to −1 · normal 95% CI if independent " +
    range(se) +
    " · widest interval " +
    range(sa + sb) +
    ". " +
    verdict +
    " Requires commensurate estimates and standard errors. The actual covariance and reference distribution may be unknown."
  );
}
