import { pFromChi2 } from "./forensics/stat-table";

const limit = 10000;
function allocations(n: number, groups: number) {
  let k = 1;
  for (let i = 1; i < groups; i++) {
    k *= (n + i) / i;
    if (k > limit + 1) return Infinity;
  }
  return Math.round(k);
}

function tail(x: number, df: number) {
  const p = pFromChi2(x, df);
  return p < 1e-12 ? "< 1e-12" : Number(p.toPrecision(6)).toString();
}

function contribution(yes: number, no: number, p: number) {
  return (yes - (yes + no) * p) ** 2 / ((yes + no) * p * (1 - p));
}

export function missingGroups(values: number[]) {
  if (
    !values.every((n) => Number.isSafeInteger(n) && n >= 0) ||
    values.length % 2 !== 0 ||
    values.length < 6 ||
    values.length > 24
  )
    return;
  const [total = 0, events = 0] = values;
  if (!events || events >= total) return;
  const groups = values.length / 2 - 1;
  let observed = 0,
    cases = 0,
    smallest = Infinity;
  const cells: { yes: number; no: number }[] = [];
  for (let i = 2; i < values.length; i += 2) {
    const yes = values[i] ?? 0,
      no = values[i + 1] ?? 0;
    if (!(yes + no)) return;
    smallest = Math.min(smallest, yes + no);
    observed += yes + no;
    cases += yes;
    cells.push({ yes, no });
  }
  const u = events - cases,
    v = total - events - (observed - cases);
  if (u < 0 || v < 0 || !(u + v) || !cases || observed === cases) return;
  const options = allocations(u, groups) * allocations(v, groups);
  if (options > limit) return;
  const share = events / total,
    current = cases / observed;
  const baseline = cells.reduce(
    (sum, { yes, no }) => sum + contribution(yes, no, current),
    0,
  );
  let min = Infinity,
    max = -Infinity;
  function assign(i: number, a: number, b: number, x: number) {
    const cell = cells[i];
    if (!cell) return;
    if (i === groups - 1) {
      const result = x + contribution(cell.yes + a, cell.no + b, share);
      min = Math.min(min, result);
      max = Math.max(max, result);
      return;
    }
    for (let j = 0; j <= a; j++) {
      for (let k = 0; k <= b; k++) {
        const term = contribution(cell.yes + j, cell.no + k, share);
        assign(i + 1, a - j, b - k, x + term);
      }
    }
  }
  assign(0, u, v, 0);
  const df = groups - 1;
  const sparse = smallest * Math.min(share, 1 - share, current, 1 - current) < 5;
  return (
    "Complete cases · " +
    observed +
    "/" +
    total +
    " · Pearson p " +
    tail(baseline, df) +
    ". Missing group labels for " +
    u +
    (u === 1 ? " event and " : " events and ") +
    v +
    (v === 1 ? " non-event. Across all " : " non-events. Across all ") +
    options +
    " possible count allocations, asymptotic p ranges from " +
    tail(max, df) +
    " to " +
    tail(min, df) +
    " (df " +
    df +
    "). Assumes fixed outcomes and mutually exclusive, exhaustive groups. These extremes do not measure likelihood or account for confounding." +
    (sparse ? " Small expected counts may make this approximation unreliable." : "")
  );
}
