import { classification } from "./author-classification";
import { derivation, derive, derivationTask } from "./author-derivation";
import { riskPrecision, wilsonLimits } from "./author-inference";
import { reanalyze, reanalysisTask } from "./author-reanalysis";
import { pFromF, pFromT, pFromChi2 } from "./forensics/stat-table";
import { z } from "zod";

export const calculation = z
  .object({
    label: z.string().trim().min(1),
    method: z.enum([
      "percent",
      "ratio",
      "change",
      "difference",
      "contrast",
      "sum",
      "risk",
      "means",
      "anova",
      "t",
      "f",
      "chiSquare",
      "sample",
      "correlation",
      "diagnostic",
      "classification",
      "paired",
      "combined",
      "table",
      "logit",
      "interval",
      "logInterval",
      "proportionSize",
      "attrition",
      "missingGroups",
      "overlap",
      "pairedMargins",
      "differencePrecision",
      "derive",
    ]),
    values: z.array(z.number().finite()).min(1).max(24),
    sources: z
      .array(
        z.object({
          file: z.number().int().nonnegative(),
          quote: z.string().trim().min(5),
          decimal: z.literal("comma").optional(),
        }),
      )
      .min(1),
    assumption: z.string().trim().min(1),
    work: derivation.optional(),
    precision: z.array(z.number().int().min(0).max(4)).max(21).optional(),
  })
  .refine((item) => (item.method === "derive") === !!item.work);
export type Calculation = z.infer<typeof calculation>;
export const calculationTask = `Design arithmetic checks for a local calculator. Return ONLY JSON {"calculations":[{"label":"specific claim or quantity, groups and order","method":"percent","values":[5,20],"sources":[{"file":0,"quote":"exact continuous passage"}],"assumption":"what must hold and what this cannot establish"}]}. No invented or derived inputs. You can derive intermediate quantities inside the derive method. Quote every input number from a unique contiguous passage, file indices start at zero. Use multiple sources when needed. If a quoted passage uses a decimal comma, add "decimal":"comma" to that source only, preserve its punctuation and supply ordinary JSON numbers with the correct scale. Do not mix decimal conventions in one quote. Use actual numeric values, no percent symbols. Aim for 4 to 12 genuinely useful, distinct checks if possible. Prefer important contrasts, denominators, losses and inconsistent totals. Include checks that may support the authors. If no check applies return an empty array. Methods and ordered input values:
${reanalysisTask}
${derivationTask}
Prioritize checks of the primary scientific claim over isolated percentages. Reproduce estimates and uncertainty by independent routes when available. Choose logit for reported regression coefficients and interval reconstruction for pooled effects. An integer written as a single English word or hyphenated number from one through ninety-nine can serve as a count. For derive or difference, a spelled-out count must directly name its unit. Keep the original words in the quotation.
classification [upper limit on sample size, accuracy %, sensitivity %, specificity %, accuracy %, sensitivity %, specificity %, ...] search for integer class counts compatible with all reported rates on the SAME binary test set. Use one to seven rows with metrics in this order on the 0–100 scale. Quote the full printed decimals. Use tight source passages for one cutoff or several models, with sample bound at most 10,000. Identify every row in the label. This is a conditional test of ordinary unweighted rates, not a reconstruction of macro-averaged or cross-validated performance. Do not mix train and test splits or confuse precision with specificity.
percent [count,total] gives percentage and descriptive Wilson interval
ratio [numerator,denominator] includes ratios of odds ratios with shared reference
change [before,after] relative percent change
difference [first,second] subtraction
contrast [A1,B1,A2,B2] gives (A1-B1)-(A2-B2). For a subgroup comparison over time, prioritize an eight-mean contrast [baseline A1,B1,A2,B2, follow-up A1,B1,A2,B2] returning the change in this interaction. State the two arms and both subgroups in order in the label. Descriptive only.
sum [mutually exclusive counts]
risk [events A,total A,events B,total B] crude difference with Newcombe interval and Fisher exact test for small tables, risk and odds ratios for independent groups
Prioritize reported hypothesis tests when the required inputs are available. For ANOVA or t tests on independent groups, use summary statistics to actually reconstruct the test, even when the reported p looks plausible. Include allocation counts from Methods when explicitly confirmed for the analysis.
anova [mean A,SD A,n A,mean B,SD B,n B,...] 2 to 8 groups. Classic equal-variance one-way test of independent groups, exploratory when clustering is possible.
t [reported t, degrees of freedom] two-sided
f [reported F,numerator df,denominator df] upper tail
chiSquare [reported chi-square,df] upper tail
means [mean A,SD A,n A,mean B,SD B,n B] independent groups, mean difference, standard error and Welch test
sample [population size,chi square critical value,assumed proportion as fraction,margin as fraction] finite population simple random sample size
correlation [Pearson r,number of independent pairs] Fisher z interval.
Never treat odds ratios as risks, SEs as SDs, or paired observations as independent. If group sizes are known but analytic denominators are missing, ALSO run the primary test as an explicitly conditional sensitivity analysis with the reported group sizes. Start its label with “If all assigned observations were analysed” and state that any missing values or dependencies could change the result. Never claim these are confirmed outcome denominators. Exclude references, dates and unrelated populations. Do not select numbers from this instruction.`;

const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const show = (v: number) => Number(v.toPrecision(6)).toString();
const counts = (x: number, y: number) =>
  count(x) && count(y) && x <= y && y > 0;
const prob = (p: number) =>
  p >= 0 && p <= 1 ? (p < 1e-12 ? "< 1e-12" : "= " + show(p)) : "NaN";

function welchInterval(delta: number, se: number, df: number) {
  let lo = 0,
    hi = 16;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (pFromT(mid, df) > 0.05) lo = mid;
    else hi = mid;
  }
  const half = hi * se;
  return (
    " · Welch 95% CI " +
    show(delta - half) +
    " to " +
    show(delta + half) +
    " for the mean difference. Requires independent groups. Does not reproduce a rank test or establish equivalence."
  );
}

function estimate({ method, values, work, precision }: Calculation) {
  if (method === "classification") return classification(values, precision);
  if (method === "derive") return derive(values, work)?.result;
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = values;
  const exact = (length: number) => values.length === length;
  if (method === "contrast" && (exact(4) || exact(8))) {
    const initial = a - b - (c - d);
    const formula =
      "(" + show(a - b) + ") − (" + show(c - d) + ") = " + show(initial);
    if (exact(4))
      return "Difference in differences · " + formula + " · Descriptive only";
    const later = e - f - ((values[6] ?? 0) - (values[7] ?? 0));
    return (
      "Baseline · " +
      formula +
      " · Follow-up · (" +
      show(e - f) +
      ") − (" +
      show((values[6] ?? 0) - (values[7] ?? 0)) +
      ") = " +
      show(later) +
      " · Change in contrast = " +
      show(later - initial) +
      " · Descriptive only. Assumes comparable groups and measurements over time. Uncertainty requires additional data."
    );
  }
  if (method === "t" && exact(2) && b > 0)
    return "Two-sided t(" + b + ") = " + a + " · p " + prob(pFromT(a, b));
  if (method === "f" && exact(3) && a >= 0 && b > 0 && c > 0)
    return "F(" + b + ", " + c + ") = " + a + " · p " + prob(pFromF(a, b, c));
  if (method === "chiSquare" && exact(2) && a >= 0 && b > 0)
    return "χ²(" + b + ") = " + a + " · p " + prob(pFromChi2(a, b));
  if (method === "anova" && values.length >= 6 && values.length % 3 === 0) {
    const groups = [];
    for (let i = 0; i < values.length; i += 3) {
      const mean = values[i],
        sd = values[i + 1],
        n = values[i + 2];
      if (
        mean === undefined ||
        sd === undefined ||
        n === undefined ||
        !count(n) ||
        n < 2 ||
        sd < 0
      )
        return;
      groups.push({ mean, sd, n });
    }
    const N = groups.reduce((total, g) => total + g.n, 0);
    const grand = groups.reduce((total, g) => total + g.n * g.mean, 0) / N;
    const between = groups.reduce(
      (total, g) => total + g.n * (g.mean - grand) ** 2,
      0,
    );
    const within = groups.reduce(
      (total, g) => total + (g.n - 1) * g.sd ** 2,
      0,
    );
    if (!within) return;
    const df1 = groups.length - 1,
      df2 = N - groups.length;
    const stat = between / df1 / (within / df2);
    return (
      "One-way ANOVA · F(" +
      df1 +
      ", " +
      df2 +
      ") = " +
      show(stat) +
      " · p " +
      prob(pFromF(stat, df1, df2)) +
      " assuming independent observations and equal variances. Rounded inputs can shift the result."
    );
  }
  if (method === "percent" && exact(2) && counts(a, b)) {
    const [lower, upper] = wilsonLimits(a, b);
    return `${a} / ${b} = ${show(100 * (a / b))}% · Wilson 95% interval ${show(100 * lower)}–${show(100 * upper)}% assuming independent binomial observations`;
  }
  if (method === "ratio" && exact(2) && b !== 0)
    return `${a} / ${b} = ${show(a / b)}`;
  if (method === "change" && exact(2) && a > 0)
    return `100 × (${b} − ${a}) / ${a} = ${show((100 * (b - a)) / a)}%`;
  if (method === "difference" && exact(2))
    return `${a} − (${b}) = ${show(a - b)}`;
  if (method === "sum" && values.length >= 2 && values.every(count))
    return values.join(" + ") + " = " + show(values.reduce((x, y) => x + y, 0));
  if (method === "risk" && exact(4) && counts(a, b) && counts(c, d)) {
    const rr = c > 0 ? " · risk ratio " + show(a / b / (c / d)) : "";
    const or =
      c > 0 && a < b && c < d && a > 0
        ? " · odds ratio " + show((a * (d - c)) / (c * (b - a)))
        : "";
    return (
      `${a}/${b} vs ${c}/${d} · crude difference ${show(100 * (a / b - c / d))} percentage points` +
      rr +
      or +
      riskPrecision(a, b, c, d)
    );
  }
  if (
    method === "means" &&
    exact(6) &&
    count(c) &&
    count(f) &&
    c > 1 &&
    f > 1 &&
    b >= 0 &&
    e >= 0
  ) {
    const u = (b * b) / c,
      w = (e * e) / f;
    const df = (u + w) ** 2 / ((u * u) / (c - 1) + (w * w) / (f - 1));
    const extra =
      u + w > 0
        ? " · two-sided Welch p " +
          prob(pFromT((a - d) / Math.sqrt(u + w), df)) +
          welchInterval(a - d, Math.sqrt(u + w), df)
        : "";
    return (
      `${a} − (${d}) = ${show(a - d)} · independent groups SE √(${b}²/${c} + ${e}²/${f}) = ${show(Math.hypot(b / Math.sqrt(c), e / Math.sqrt(f)))}` +
      extra
    );
  }
  if (
    method === "sample" &&
    exact(4) &&
    count(a) &&
    a > 1 &&
    b > 0 &&
    c > 0 &&
    c < 1 &&
    d > 0 &&
    d < 1
  ) {
    const t = b * c * (1 - c);
    const n = (a * t) / (d * d * (a - 1) + t);
    return `Nχ²p(1−p) / [d²(N−1) + χ²p(1−p)] = ${show(n)} · round up to ${Math.ceil(n)} for simple random sampling`;
  }
  if (
    method === "correlation" &&
    exact(2) &&
    Math.abs(a) < 1 &&
    count(b) &&
    b > 3
  ) {
    const half = 1.959963984540054 / Math.sqrt(b - 3);
    return `Fisher 95% interval for r = ${a}, n = ${b} · ${show(Math.tanh(Math.atanh(a) - half))} to ${show(Math.tanh(Math.atanh(a) + half))} assuming independent bivariate normal pairs`;
  }
  return reanalyze(method, values);
}

const words = new Map<string, number>();
const units =
  "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
units.forEach((v, i) => words.set(v, i + 1));
"twenty thirty forty fifty sixty seventy eighty ninety"
  .split(" ")
  .forEach((t, i) => {
    const n = 10 * (i + 2);
    words.set(t, n);
    units.slice(0, 9).forEach((u, j) => words.set(t + "-" + u, n + j + 1));
  });
function countSlot(method: string, index: number) {
  if (
    [
      "sum",
      "risk",
      "pairedMargins",
      "percent",
      "table",
      "attrition",
      "overlap",
      "missingGroups",
    ].includes(method)
  )
    return true;
  if (["combined", "means", "anova"].includes(method)) return index % 3 === 2;
  if (method === "diagnostic") return index < 2;
  return method === "paired" && index === 4;
}

export function replay(files: { text: string }[], candidate: unknown) {
  const parsed = calculation.safeParse(candidate);
  if (!parsed.success) return;
  const spec = parsed.data;
  const tokens: number[] = [];
  const seen = new Set<string>();
  const precision = new Map<number, number>();
  for (const source of spec.sources) {
    const text = files[source.file]?.text;
    if (!text) return;
    const start = text.indexOf(source.quote);
    if (start < 0 || start !== text.lastIndexOf(source.quote)) return;
    const comma = source.decimal === "comma";
    if (comma && !/\d,\d/.test(source.quote)) return;
    const numerals =
      spec.method === "f"
        ? text.replace(
            /\bF\s*(?:\(\s*\d+\s*,\s*\d+\s*\)|\[\s*\d+\s*,\s*\d+\s*\])/gi,
            (pair) => pair.replace(",", " "),
          )
        : text;
    const span = comma
      ? numerals.replace(/[.,]/g, (c) => (c === "," ? "." : ","))
      : numerals;
    for (const m of span.matchAll(
      /(?<![\w.])[-−+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?(?!\w)|(?<![\w.])[-−+]?\.\d+(?!\w)/g,
    )) {
      if (
        m.index < start ||
        m.index + m[0].length > start + source.quote.length
      )
        continue;
      if (
        /^[+−-]?0,/.test(m[0]) ||
        /\d,$/.test(span.slice(Math.max(0, m.index - 2), m.index)) ||
        /^,\d/.test(
          span.slice(m.index + m[0].length, m.index + m[0].length + 2),
        )
      )
        continue;
      const key = source.file + "." + m.index;
      if (!seen.has(key)) {
        seen.add(key);
        const token = m[0].replaceAll(",", "").replace("−", "-");
        const value = Number(token);
        if (spec.method === "classification") {
          const places = /e/i.test(token)
            ? -1
            : (token.split(".")[1]?.length ?? 0);
          const existing = precision.get(value);
          precision.set(
            value,
            existing === undefined || existing === places ? places : -1,
          );
        }
        tokens.push(value);
      }
    }
  }
  if (spec.method === "classification") {
    const places = spec.values.slice(1).map((n) => precision.get(n) ?? -1);
    if (
      places.some((d) => d < 0 || d > 4) ||
      (spec.precision && spec.precision.join() !== places.join())
    )
      return;
    spec.precision = places;
  } else if (spec.precision) return;
  const writtenCounts = new Map<number, number>();
  const locations = new Set<string>();
  for (const source of spec.sources) {
    const text = files[source.file]?.text;
    if (!text) return;
    const start = text.indexOf(source.quote);
    for (const m of source.quote.matchAll(/\b[a-z]+(?:[-‐‑][a-z]+)?\b/gi)) {
      const n = words.get(m[0].toLowerCase().replace(/[‐‑]/g, "-"));
      if (!n) continue;
      const pos = start + m.index;
      const left = text.slice(Math.max(0, pos - 30), pos);
      const right = text.slice(pos + m[0].length, pos + m[0].length + 32);
      if (
        /[\w‐‑-]$/.test(left) ||
        /^[\w‐‑-]/.test(right) ||
        /^(?:\s+)(?:hundred|thousand|million|billion|point|percent|per cent|half|third|quarter)\b/i.test(
          right,
        ) ||
        /\b(?:hundred|thousand|million|billion|point|and)\s+$/i.test(left)
      )
        continue;
      if (
        words.has(left.toLowerCase().trim().split(/\s+/).at(-1) ?? "") ||
        words.has(right.trim().toLowerCase().split(/\W+/)[0] ?? "")
      )
        continue;
      if (spec.method === "derive" || spec.method === "difference") {
        const phrase = source.quote.slice(m.index + m[0].length);
        if (
          !/^\s+(?:(?:machine|ML|learning|supervised|randomized|included|eligible|independent|complete|observed|reported|distinct|individual|paired|clinical)\s+){0,3}(?:study|studies|participants?|patients?|cases?|subjects?|samples?|observations?|pairs?|items?|measurements?|reports?|records?|groups?|classes?|sites?|arms?|schools?|models?|algorithms?|approaches|trials?|cohorts?|raters?|events?|outcomes?|tests?)\b(?![-‐‑])/i.test(
            phrase,
          )
        )
          continue;
      }
      const key = source.file + "." + pos;
      if (locations.has(key)) continue;
      locations.add(key);
      writtenCounts.set(n, (writtenCounts.get(n) ?? 0) + 1);
    }
  }
  const shared = new Set<number>();
  if (spec.method === "means" || spec.method === "anova") {
    for (const source of spec.sources) {
      for (const m of source.quote.matchAll(
        /\bn\s*=\s*(\d+)\s+(?:per|in each)\s+(?:group|arm|cell|cohort)\b/gi,
      )) {
        shared.add(Number(m[1]));
      }
    }
  }
  const sizes = new Set<number>();
  for (const [index, number] of spec.values.entries()) {
    if (index % 3 === 2 && shared.has(number)) {
      if (sizes.has(number)) continue;
      sizes.add(number);
    }
    const pos = tokens.indexOf(number);
    if (pos < 0) {
      const remaining = writtenCounts.get(number);
      if (
        !remaining ||
        !(
          countSlot(spec.method, index) ||
          spec.method === "difference" ||
          spec.method === "derive"
        )
      )
        return;
      writtenCounts.set(number, remaining - 1);
      continue;
    }
    tokens.splice(pos, 1);
  }
  const result = estimate(spec);
  if (!result || /Infinity|NaN/.test(result)) return;
  return { spec, result };
}

export function scenario(spec: Calculation, entries: string[]) {
  if (
    entries.length !== spec.values.length ||
    entries.some((t) => !t.trim() || !Number.isFinite(Number(t)))
  )
    return;
  const result = estimate({ ...spec, values: entries.map(Number) });
  return result && !/NaN|Infinity/.test(result) ? result : undefined;
}
