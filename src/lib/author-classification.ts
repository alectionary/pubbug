type Rounding = { units: number; scale: number };
type Interval = { low: number; high: number };
type Counts = { total: number; ranges: Interval[] };

function interval(n: number, { units, scale }: Rounding): Interval {
  return {
    low: Math.max(0, Math.ceil((n * (2 * units - 1)) / (200 * scale))),
    high: Math.min(n, Math.floor((n * (2 * units + 1)) / (200 * scale))),
  };
}

function candidates(max: number, rates: Rounding[]) {
  const compatible: Counts[] = [];
  for (let n = 1; n < max; n++) {
    const ranges: Interval[] = [];
    for (const rate of rates) {
      const range = interval(n, rate);
      if (range.low > range.high) break;
      ranges.push(range);
    }
    if (ranges.length === rates.length) compatible.push({ total: n, ranges });
  }
  return compatible;
}

function consistent(
  positive: Counts,
  negative: Counts,
  accuracy: Rounding[],
  example?: string[],
) {
  const total = positive.total + negative.total;
  for (const [i, rate] of accuracy.entries()) {
    const p = positive.ranges[i],
      n = negative.ranges[i];
    if (!p || !n) return false;
    const a = interval(total, rate);
    const correct = Math.max(a.low, p.low + n.low);
    if (correct > Math.min(a.high, p.high + n.high)) return false;
    if (example) {
      const tp = Math.max(p.low, correct - n.high);
      const tn = correct - tp;
      example.push(
        "Row " +
          (i + 1) +
          " · TP " +
          tp +
          ", FN " +
          (positive.total - tp) +
          ", TN " +
          tn +
          ", FP " +
          (negative.total - tn),
      );
    }
  }
  return true;
}

export function classification(values: number[], digits?: number[]) {
  const [cap = 0, ...rates] = values;
  if (
    !Number.isSafeInteger(cap) ||
    cap < 2 ||
    cap > 10000 ||
    !digits ||
    rates.length !== digits.length ||
    !rates.length ||
    rates.length % 3 !== 0 ||
    rates.length > 21
  )
    return;
  const accuracy: Rounding[] = [],
    sensitivity: Rounding[] = [],
    specificity: Rounding[] = [];
  const rows = [accuracy, sensitivity, specificity];
  for (const [i, rate] of rates.entries()) {
    const d = digits[i] ?? -1;
    if (!Number.isInteger(d) || d < 0 || d > 4 || !(rate >= 0 && rate <= 100))
      return;
    const scale = 10 ** d;
    const units = Math.round(rate * scale);
    if (units / scale !== rate) return;
    rows[i % 3]?.push({ units, scale });
  }
  const pos = candidates(cap, sensitivity);
  const neg = candidates(cap, specificity);
  if (pos.length * neg.length * accuracy.length > 300000) return;
  const valid = new Set<number>();
  let splits = 0;
  let first: [Counts, Counts] | undefined;
  let fewest = Infinity;
  for (const p of pos) {
    for (const n of neg) {
      const total = p.total + n.total;
      if (total > cap) break;
      if (!consistent(p, n, accuracy)) continue;
      valid.add(total);
      splits++;
      if (total < fewest) {
        fewest = total;
        first = [p, n];
      }
    }
  }
  const totals = [...valid].toSorted((a, b) => a - b);
  const parts = [
    totals.length
      ? totals.length +
        (totals.length === 1 ? " possible total" : " possible totals") +
        " · " +
        totals.slice(0, 10).join(", ") +
        (totals.length > 10 ? " and " + (totals.length - 10) + " more." : ".")
      : "No possible totals from 2 through " + cap + ".",
  ];
  parts.push(
    cap + (valid.has(cap) ? " is compatible." : " is not compatible."),
  );
  if (first) {
    const [p, n] = first;
    parts.push(
      splits +
        (splits === 1 ? " class split fits." : " class splits fit.") +
        " Smallest example · " +
        p.total +
        " positive and " +
        n.total +
        " negative.",
    );
    consistent(p, n, accuracy, parts);
  }
  parts.push(
    "Assumes one shared binary test set, ordinary unweighted rates and rounding to the quoted precision, allowing ties either way. This does not identify the actual test set. Check the original predictions, exclusions and whether rates were averaged across folds of cross-validation.",
  );
  return parts.join("\n");
}
