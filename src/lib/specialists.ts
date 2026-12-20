import { wilsonLimits } from "./author-inference";
import { reanalyze } from "./author-reanalysis";

type Finding = {
  title: string;
  evidence: string;
  detail: string;
  action: string;
  kind: "calculation" | "risk" | "question";
};

const show = (x: number) => Number(x.toPrecision(4)).toString();
const people = "(?:participants|subjects|pupils|students|patients|adults|children|people|individuals)";
const label = "(intervention|treatment|experimental|tutoring|active|therapy|drug|vaccine|group A|arm A)";
const reference = "(control|placebo|usual care|comparison|group B|arm B)";
const frequency = "(\\d{1,8})\\s*(?:of|/)\\s*(\\d{1,8})(?![\\d,.]\\d)\\b(?:\\s*\\(\\d{1,3}(?:\\.\\d+)?%\\))?";
const trialCounts = new RegExp(
  "\\b(?:we randomly assigned|we randomi[sz]ed)\\s+(\\d{1,8})\\s+" + people +
  "\\s+(?:in equal numbers|equally|1:1|in two equal groups|in equal proportions)\\b" +
  "([^!?]{0,350}?)\\b" + label + ":\\s*" + frequency +
  "[.;,\\s]+" + reference + ":\\s*" + frequency + "(?![\\w%/])",
  "gi",
);

function attrition(text: string, add: (f: Finding) => void) {
  for (const match of text.matchAll(trialCounts)) {
    const [evidence, total, context = "", arm, a, b, control, d, e] = match;
    if (/\b(?:subgroup|weighted|imputed|adjusted|stratum|subset|cluster|crossover|three|four|male|female|men|women)\b/i.test(context)) continue;
    const n = Number(total) / 2;
    const counts = [Number(a), Number(b), n, Number(d), Number(e), n];
    if (Number(b) === n && Number(e) === n) continue;
    const bounds = reanalyze("attrition", counts);
    if (!bounds) continue;
    const lo = Number(a) - (n - Number(e) + Number(d));
    const hi = n - Number(b) + Number(a) - Number(d);
    const tie = lo <= 0 && hi >= 0;
    add({
      kind: "calculation",
      title: tie ? "Missing outcomes could leave both groups tied" : "How far could missing outcomes move the difference?",
      evidence,
      detail: `If these are the two assigned arms with one binary outcome per person, each started with ${n}. A is ${arm} and B is ${control}. ${bounds}` +
        (tie ? ` A tie is possible with ${Math.max(Number(a), Number(d))} events in each arm if we add only enough events to equalise the counts.` : " Neither extreme reverses the direction."),
      action: "Confirm the allocation and whether the denominator gaps are missing outcomes or planned exclusions. Compare these bounds with the prespecified analysis.",
    });
  }
}

function eValue(ratio: number) {
  const r = Math.max(ratio, 1 / ratio);
  return show(r + Math.sqrt(r * (r - 1)));
}

function confounding(text: string, add: (f: Finding) => void) {
  for (const match of text.matchAll(/\b(?:adjusted risk ratio|adjusted relative risk|adjusted RR)\s*(?:was|of|=|:)?\s*(\d{1,5}(?:\.\d+)?)\s*[,([]?\s*95\s*%\s*(?:CI|confidence interval)\s*[:=,]?\s*([0-9]+(?:\.\d+)?)\s*(?:to|[-–—]|,)\s*([0-9]+(?:\.\d+)?)(?![\w%]|\.\d)[\])]?/gi)) {
    const [evidence, estimate, lower, upper] = match;
    const rr = Number(estimate), lo = Number(lower), hi = Number(upper);
    if (!(lo > 0 && lo <= rr && rr <= hi && lo < hi && hi < 100000 && rr !== 1 && Number.isFinite(1 / lo))) continue;
    const nearest = lo > 1 ? lo : hi < 1 ? hi : 1;
    add({
      kind: "calculation",
      title: "How strong would unmeasured confounding need to be?",
      evidence,
      detail: `For a risk ratio of ${rr}, the E-value is ${eValue(rr)}. This is the common strength of association with both exposure and outcome, on the risk ratio scale beyond measured covariates, that could explain the estimate. ` +
        (nearest === 1 ? "The interval already includes 1, so its E-value is 1." : `For the confidence limit closest to 1 (${nearest}), the E-value is ${eValue(nearest)}.`) +
        " This calculation cannot establish that such a confounder exists.",
      action: "Compare with plausible omitted factors. Verify RR denotes a risk ratio, not a rate ratio. Assess selection and measurement bias separately.",
    });
  }
}

function multiplicity(text: string, add: (f: Finding) => void) {
  for (const match of text.matchAll(/\b(?:we (?:conducted|performed|ran)|we report)\s+(\d{1,6})\s+(?:independent\s+)?(?:unadjusted|uncorrected)\s+(?:hypothesis tests|comparisons|t[- ]tests|tests)\s+(?:each\s+)?(?:at|with)\s+(?:a significance level of|(?:α|alpha)\s*(?:of|=)?)\s*(0?\.\d+|\d+(?:\.\d+)?%)(?![\w%]|\.\d)/gi)) {
    const [evidence, count, level = ""] = match;
    const n = Number(count);
    const alpha = parseFloat(level) / (level.endsWith("%") ? 100 : 1);
    if (!(n > 1 && alpha > 0 && alpha < 1)) continue;
    const chance = -Math.expm1(n * Math.log1p(-alpha));
    add({
      kind: "calculation",
      title: "How often could one test cross the threshold by chance?",
      evidence,
      detail: `If all ${n} null hypotheses hold and tests are independent with exact size ${show(alpha)}, the chance of at least one rejection is 1 − (1 − ${show(alpha)})^${n}, about ${show(chance * 100)}%. Dependence can change this. This is not the probability that a particular result is false.`,
      action: `Identify which tests support a common claim. If all belong to one family, Bonferroni uses ${show(alpha / n)} per test for family error at most ${show(alpha)} even under dependence.`,
    });
  }
}

function splitOverlap(text: string, add: (f: Finding) => void) {
  for (const match of text.matchAll(/\b(?:of|among)\s+(\d{1,8})\s+(?:unique |distinct )?(patients|participants|subjects|individuals),\s*(\d{1,8})\s+(?:were (?:included )?in|contributed to)\s+(?:the )?training (?:set|cohort)\s*,?\s*and\s*(\d{1,8})\s+(?:were (?:included )?in |in |contributed to )?(?:the )?(?:test|testing|validation) (?:set|cohort)\b/gi)) {
    const [evidence, total, unit, train, test] = match;
    const n = Number(total), a = Number(train), b = Number(test);
    if (a > n || b > n || a + b <= n) continue;
    add({
      kind: "risk",
      title: "The split counts require overlap if they count distinct people",
      evidence,
      detail: `At least ${a} + ${b} − ${n} = ${a + b - n} ${unit} appear on both sides if these counts describe one split of the same population. Counts pooled across folds could explain this.`,
      action: "Check person IDs within each split. If predicting for new people, repeat evaluation with each person assigned to only one side.",
    });
  }
}

function nonresponse(text: string, add: (f: Finding) => void) {
  for (const match of text.matchAll(/\bof (?:the )?(\d{1,8}) (?:people|individuals|patients|participants|students|adults) invited (?:to (?:the|our) survey|to complete (?:the|our) survey),\s*(\d{1,8}) (?:responded|replied)[,.]?\s*(?:and )?(?:of (?:the|these) respondents,? )?(\d{1,8}) (?:of (?:these|them) )?(?:answered yes|endorsed|supported|agreed|reported)\b[^.?!\n]{0,80}/gi)) {
    const [evidence, invited, responded, positive] = match;
    const n = Number(invited), r = Number(responded), y = Number(positive);
    if (!(y <= r && r > 0 && r < n) || /\b(?:of \d|per |weighted|excluded)\b/i.test(evidence)) continue;
    add({
      kind: "calculation",
      title: "What can respondents tell us about everyone invited?",
      evidence,
      detail: `Among respondents, ${y}/${r} is ${show(100 * y / r)}%. If each answered the same binary question, the proportion among all ${n} invitees could range from ${show(100 * y / n)}% to ${show(100 * (y + n - r) / n)}%, depending on the ${n - r} nonrespondents. These are bounds for invitees only.`,
      action: "Check item-level missingness and survey weights. Distinguish respondent percentages from population estimates.",
    });
  }
}

function predictiveValue(text: string, add: (f: Finding) => void) {
  for (const match of text.matchAll(/\bsensitivity (?:was |of )?(\d{1,3}(?:\.\d+)?)%[,]? (?:and )?specificity (?:was |of )?(\d{1,3}(?:\.\d+)?)%[,]? (?:at|with|assuming) (?:a )?(?:target |population |disease )?prevalence (?:of )?(\d{1,3}(?:\.\d+)?)%/gi)) {
    const [evidence, sensitivity, specificity, prevalence] = match;
    const se = Number(sensitivity) / 100, sp = Number(specificity) / 100, p = Number(prevalence) / 100;
    if (!(se <= 1 && sp <= 1 && p > 0 && p < 1)) continue;
    const tp = se * p, fp = (1 - sp) * (1 - p);
    if (!(tp + fp > 0)) continue;
    add({
      kind: "calculation",
      title: "What fraction of positive tests would be true positives?",
      evidence,
      detail: `With ${prevalence}% prevalence, expect about ${show(10000 * tp)} true and ${show(10000 * fp)} false positives per 10,000 tested. The implied positive predictive value is ${show(100 * tp / (tp + fp))}%. This assumes the same threshold and stable sensitivity and specificity in the target population.`,
      action: "Verify the target prevalence and case mix. Use the same threshold throughout and propagate uncertainty in all three inputs.",
    });
  }
}

const numberCell = /^[+−-]?(?:\d{1,10}(?:\.\d{1,10})?|\.\d{1,10})$/;
const cellNumber = (cell: string) => numberCell.test(cell) ? Number(cell.replace("−", "-")) : NaN;

function difference(evidence: string, cells: string[], add: (f: Finding) => void) {
  const percent = cells.every(cell => cell.endsWith("%"));
  const values = cells.map(cell => cellNumber(percent ? cell.slice(0, -1) : cell));
  if (!values.every(Number.isFinite) || (percent && values.some(v => v < 0 || v > 100))) return;
  const [a = 0, b = 0, c = 0, d = 0] = values;
  const units = percent ? "percentage points" : "outcome units";
  const expected = a + (d - c);
  const contrast = (b - a) - (d - c);
  add({
    kind: "calculation",
    title: "How much of the change also occurred in controls?",
    evidence,
    detail: `The treated group changed by ${show(b - a)} and controls by ${show(d - c)}. If both would have changed equally without treatment, the treated group would have reached ${show(expected)}${percent ? "%" : ""} instead of ${b}${percent ? "%" : ""}. The unadjusted difference in differences is ${show(contrast)} ${units}.`,
    action: "Check earlier trends, timing and changes in group composition. Two periods cannot establish parallel trends. Compare on the same scale before interpreting any difference from an adjusted model.",
  });
}

function pool(evidence: string, rows: string[][], add: (f: Finding) => void) {
  const names = new Set<string>();
  const studies: { estimate: number; weight: number }[] = [];
  for (const [studyName = "", effect = "", error = ""] of rows) {
    const key = studyName.toLowerCase();
    const estimate = cellNumber(effect), se = cellNumber(error);
    if (!key || /\b(?:total|overall|combined|pooled|summary|subtotal|subgroup)\b/.test(key) ||
        names.has(key) || !Number.isFinite(estimate) || !(se > 0)) return;
    names.add(key);
    studies.push({ estimate, weight: 1 / (se * se) });
  }
  const weights = studies.reduce((acc, s) => acc + s.weight, 0);
  const mean = studies.reduce((acc, s) => acc + s.weight * s.estimate, 0) / weights;
  const half = 1.959963984540054 / Math.sqrt(weights);
  const omitted = studies.map(omittedStudy => {
    const rest = studies.filter(study => study !== omittedStudy);
    return rest.reduce((acc, s) => acc + s.weight * s.estimate, 0) /
      rest.reduce((acc, s) => acc + s.weight, 0);
  });
  const min = Math.min(...omitted), max = Math.max(...omitted);
  add({
    kind: "calculation",
    title: "How much does one study change the pooled mean difference?",
    evidence,
    detail: `Weighting these ${studies.length} rows by 1/SE² gives a common-effect estimate of ${show(mean)} (normal 95% interval ${show(mean - half)} to ${show(mean + half)}). Leaving out one row at a time gives estimates from ${show(min)} to ${show(max)}. This assumes independent studies, a shared effect and the same units and direction.`,
    action: "Verify the study list, overlapping samples, outcome direction and standard errors. Compare with the planned pooling method. A random-effects analysis can legitimately differ.",
  });
}

function studyTables(text: string, economics: (f: Finding) => void, synthesis: (f: Finding) => void) {
  for (const block of text.split(/\r?\n[ \t]*\r?\n/)) {
    if (block.length > 5000 || !/\b(?:study|group)\s*[,|\t]/i.test(block)) continue;
    const lines = block.trim().split(/\r?\n/);
    const start = lines.findIndex(line => /^\s*\|?\s*(study|group)\s*[,|\t]/i.test(line));
    if (start < 0) continue;
    const header = lines[start] ?? "";
    const delimiter = header.includes("|") ? "|" : header.includes("\t") ? "\t" : ",";
    const table = lines.slice(start).map(line => {
      const row = delimiter === "|" ? line.trim().replace(/^\||\|$/g, "") : line.trim();
      return row.split(delimiter).map(cell => cell.trim());
    });
    if (table.some(row => row.length !== 3)) continue;
    const columns = table.shift()?.join("|").toLowerCase();
    if (delimiter === "|" && table[0]?.every(cell => /^:?-{3,}:?$/.test(cell))) table.shift();
    if (table.length < 2 || table.length > 100) continue;
    const evidence = block.slice(block.indexOf(header)).trim();
    if (/^study\|(?:mean difference|md)\|(?:standard error|se)$/.test(columns ?? "")) {
      pool(evidence, table, synthesis);
    } else if (table.length === 2 && (columns === "group|before|after" || columns === "group|pre|post")) {
      const treated = table.find(row => /^(?:treatment|treated|intervention)$/i.test(row[0] ?? ""));
      const control = table.find(row => /^(?:control|untreated|comparison)$/i.test(row[0] ?? ""));
      if (treated && control) difference(evidence, [...treated.slice(1), ...control.slice(1)], economics);
    }
  }
}

function simulation(text: string, add: (f: Finding) => void) {
  for (const match of text.matchAll(/\b(?:in|of|across) (\d{1,9}) independent (?:Monte Carlo )?(?:simulations|replications|runs|replicates),\s*(\d{1,9}) (?:rejected (?:the )?null(?: hypothesis)?|converged|failed|succeeded|were significant|covered the true (?:value|parameter))(?=[.,;\n]|$)/gi)) {
    const [evidence, runs, events] = match;
    const n = Number(runs), x = Number(events);
    if (n < 2 || x > n) continue;
    const [lo, hi] = wilsonLimits(x, n);
    add({
      kind: "calculation",
      title: "How precise is the simulated event rate?",
      evidence,
      detail: `${x} of ${n} runs gives ${show(100 * x / n)}%. With independent runs at the same event probability, the Wilson 95% interval is ${show(100 * lo)}% to ${show(100 * hi)}%. This describes simulation uncertainty only.`,
      action: "Check that runs used independent random streams and identical conditions. Compare the interval with the precision needed for your conclusion.",
    });
  }
}

const questions = [
  {
    design: "Machine learning",
    pattern: /\bwe (?:standardized|standardised|normalized|normalised|scaled|imputed) (?:all (?:features|variables)|the (?:features|variables|data)) (?:using (?:the )?(?:mean and standard deviation|means and standard deviations|statistics) (?:of|from) |(?:on|across|using) )(?:the )?(?:entire|full|whole) (?:dataset|data set|sample) before (?:splitting|partitioning|the train[-/]test split)\b/i,
    title: "Did held-out data influence preprocessing?",
    detail: "If preprocessing estimated parameters from the whole sample, information from held-out records could enter training. Fixed transformations specified in advance do not have this problem.",
    action: "Fit preprocessing within each training fold, apply the fitted values to held-out rows and compare performance.",
  },
  {
    design: "Repeated measures",
    pattern: /\bwe (?:treated|analy[sz]ed) (?:all )?(?:trials|observations|ratings|measurements|responses) (?:from|within) (?:the same|each) (?:person|subject|participant|individual|patient|child) as independent\b/i,
    title: "Do repeated observations carry independent information?",
    detail: "If outcomes from the same person are correlated, treating them as independent can distort uncertainty. A separate model for within-person dependence could address this.",
    action: "Identify the independent sampling unit. Compare uncertainty with a participant-level analysis or a model that accounts for repeated measurements.",
  },
  {
    design: "Cohort study",
    pattern: /\bwe classified (?:patients|participants|subjects|individuals) (?:who|that) (?:started|initiated|received) (?:therapy|treatment|medication) (?:during follow[- ]?up|after (?:enroll?ment|baseline|admission)) as (?:treated|exposed) (?:from|at) (?:baseline|admission|enroll?ment)\b/i,
    title: "When did exposed follow-up begin?",
    detail: "If participants had to survive until treatment, attributing earlier time to treatment can introduce immortal time bias. A later common start for outcome follow-up could resolve this.",
    action: "Compare eligibility, treatment and outcome dates. Recheck the estimate with exposure updated at initiation or justify a shared landmark.",
  },
];

export function investigate(files: { name: string; text: string }[]) {
  const designs = new Set<string>();
  const findings: Finding[] = [];
  const seen = new Set<string>();
  for (const { text: raw } of files) {
    const text = raw.split(/^[ \t]*(?:references|bibliography|works cited)[ \t]*$/im, 1)[0] ?? "";
    const run = (design: string) => (finding: Finding) => {
      designs.add(design);
      const key = finding.title + "\n" + finding.evidence;
      if (seen.has(key)) return;
      seen.add(key);
      findings.push(finding);
    };
    if (/\b(?:randomi[sz]ed (?:controlled )?trial|randomly assigned|we randomi[sz]ed)\b/i.test(text)) {
      designs.add("Randomised trial");
      attrition(text, run("Randomised trial"));
    }
    if (/\b(?:observational (?:study|analysis)|(?:prospective |retrospective )?cohort study)\b/i.test(text)) {
      designs.add("Observational study");
      confounding(text, run("Observational study"));
    }
    if (/\b(?:psycholog(?:y|ical)|psychometric|behavio[u]?ral experiment)\b/i.test(text)) designs.add("Psychology");
    if (/\b(?:machine learning|training set|cross-validation|neural network)\b/i.test(text)) designs.add("Machine learning");
    studyTables(text, run("Difference in differences"), run("Meta-analysis"));
    simulation(text, run("Computational simulation"));
    nonresponse(text, run("Survey"));
    predictiveValue(text, run("Diagnostic accuracy"));
    multiplicity(text, run("Multiple testing"));
    splitOverlap(text, run("Machine learning"));
    for (const q of questions) {
      const match = q.pattern.exec(text);
      if (!match) continue;
      const before = text.slice(Math.max(0, match.index - 100), match.index);
      if (before.trim() && !/[.!?\n]\s*$/.test(before)) continue;
      run(q.design)({ kind: "question", title: q.title, detail: q.detail, action: q.action, evidence: match[0] });
    }
  }
  return { designs: [...designs], findings };
}
