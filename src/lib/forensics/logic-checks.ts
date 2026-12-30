export interface LogicFinding {
  id: string;
  detector:
    | "impossible_metric_bound"
    | "sample_size_drift"
    | "duplicate_numeric_row"
    | "percentage_sum_overflow"
    | "temporal_contradiction"
    | "threshold_contradiction"
    | "ic_definition_slip"
    | "attrition_inflation";
  label: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
  excerpt: string;
  reported: string;
  expected: string;
  explanation: string;
  assumption: string;
}

const REPEATED_MEASURES_CUE =
  /\b(?:repeated[- ]measures|longitudinal|mixed[- ]effects|hierarchical|multilevel|observations|trials|epochs|person[- ]years|measurements|within[- ]subject|clustered|pooled|meta[- ]analysis|intraclass\s+correlation|\bicc\b|inter[- ]?rater|test[- ]?retest)\b/i;

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 55);
  const end = Math.min(text.length, idx + len + 75);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function scanImpossibleBounds(text: string): LogicFinding[] {
  const findings: LogicFinding[] = [];
  const seen = new Set<string>();

  const pDimensionCtxRe =
    /\b(?:p\s*[×x]\s*(?:1|p|q|k|n|m|\d+)|(?:1|n|m|q)\s*[×x]\s*p|p[- ]?dimensional|p\s+(?:variables?|traits?|indicators?|items?|factors?|predictors?|parameters?|endogenous|exogenous|observed|dimensions?|columns?|rows?|groups?|classes?|components?|features?|lags?|order|degrees?)|order\s+p|dimension\s+p|vector|matrix|matrices|endogenous|exogenous|indicators?|items?|factors?|predictors?|parameters?|autoregressive|ARIMA|Minkowski|p[- ]?norm)\b/i;
  const pStatTestBeforeRe =
    /(?:\b[tFrzUWH]\s*\([^)]{0,24}\)\s*=|\b(?:chi[- ]?square|chi2|χ²|χ2)\s*(?:\([^)]{0,24}\))?\s*=|\b[rzZt]\s*=\s*-?\d|\b(?:OR|HR|RR|aOR|aHR|IRR)\s*=|\bp[- ]?value\b|\bstatistically\s+significant\b|\bsignificance\b)/i;

  const pPattern =
    /(?:^|[\s(,;])p\s*=\s*(-?\d+(?:\.\d+)?)(?!\d)(?!\.\d)(?!\s*%)(?!\s*(?:mg|kg|mm|cm|ml|ms|hz|nm|um|μm|ug|μg|ng|pg|pa|kpa|mpa|hpa|mbar|bar|atm|psi|mmhg|torr|w|mw|v|mv|a|ma|k|c|°|ppm|ppb|nml|g\s*cm))/gi;
  const pSciAfterRe =
    /^\s*(?:[×x*·⋅∙]\s*;?\s*(?:10(?:\s*\^)?)?|e)\s*[−–—‐‑⁻+-]?\s*[\d⁰¹²³⁴⁵⁶⁷⁸⁹]|^e(?=$|[\s),.;])|^\s*[-−–—]\d{1,2}(?=$|[\s),.;])/i;
  const pBareTenExpAfterRe = /^\s*(?:\^\s*)?[−–—‐‑⁻-]\s*[\d⁰¹²³⁴⁵⁶⁷⁸⁹]/;
  const pLogOrEffectBeforeRe =
    /(?:[-−–—]?\s*(?:log\s*(?:10)?|ln)(?:\s*\(\s*)?(?:\s*(?:adjusted|adj\.?))?|(?:[ηƞω]\s*2|[ηƞω]²|eta\s*2|omega\s*2)|(?:σ|sigma|ρ|rho)\s*|(?:^|[\s(,;])(?:[A-Z]|RPD)\s+)$/i;
  const pChemOrFormulaCtxRe =
    /\b(?:log\s*k\s*p|log\s*p|pollution\s+level|nemerow|psychrometric|vapour\s+pressure|vapor\s+pressure|particle\s+density|methane\s+potential|microwave\s+digestion|detection\s+limit|limit\s+of\s+quantification|loq\s*=|lod\s*=)\b|(?:Mg|Ca|Cu|Ni|Pb|Zn|Cd|Fe|Mn|Na|Al|Si|As|Cr|Hg|K)\s*=\s*\d/i;
  for (const m of text.matchAll(pPattern)) {
    const raw = m[1];
    if (!raw) continue;
    const val = Number(raw);
    if (!Number.isFinite(val)) continue;
    if (val > 1.0001 || val < 0) {
      const idx = m.index ?? 0;
      const after = text.slice(idx + m[0].length, Math.min(text.length, idx + m[0].length + 28));
      const afterClean = Array.from(after, (ch) =>
        ch.charCodeAt(0) < 32 || ch === "\uFFFD" ? "-" : ch,
      ).join("");
      if (
        pSciAfterRe.test(afterClean) ||
        (raw === "10" && pBareTenExpAfterRe.test(after)) ||
        /^\s*%/.test(after) ||
        /^\s*\/\s*\d+/.test(after) ||
        /^\s*[×x*]\s*(?:e\s*x\s*p|\(|[A-Za-z])/.test(after) ||
        /^\s*,\s*p\s*[<≤]/i.test(after)
      ) {
        continue;
      }
      const beforeShort = text.slice(Math.max(0, idx - 40), idx);
      if (pLogOrEffectBeforeRe.test(beforeShort.trimEnd())) continue;
      if (/(?:^|[\s(,;])(?:[A-Za-zρσμτθλγ]|RPD)$/.test(beforeShort)) continue;
      if (
        !raw.includes(".") &&
        val >= 2 &&
        m[0].includes("P") &&
        (/^\s*[,;]?\s*[IJKNM]\s*=\s*\d+\b/.test(after) ||
          /\b[IJKNM]\s*=\s*\d+\s*[,;]?\s*$/.test(beforeShort))
      ) {
        continue;
      }
      const ctx = text.slice(
        Math.max(0, idx - 90),
        Math.min(text.length, idx + m[0].length + 90),
      );
      if (pDimensionCtxRe.test(ctx) || pChemOrFormulaCtxRe.test(ctx)) continue;
      if (!raw.includes(".") && val > 1) {
        const before = text.slice(Math.max(0, idx - 80), idx);
        if (!pStatTestBeforeRe.test(before)) continue;
      }
      const key = `p:${raw}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: `logic-p-${findings.length + 1}`,
        detector: "impossible_metric_bound",
        label: "Impossible p-value outside [0, 1]",
        severity: "CRITICAL",
        excerpt: snippetAt(text, idx, m[0].length),
        reported: `p = ${raw}`,
        expected: "0 ≤ p ≤ 1",
        explanation: `A probability (p-value) must lie between 0 and 1; reported p = ${raw} is mathematically impossible.`,
        assumption:
          "Applies when p denotes a statistical p-value rather than a physical parameter such as pressure, power, or momentum.",
      });
    }
  }

  const corrPattern =
    /(?:^|[\s(,;])(?:pearson['’]?s?\s+|spearman['’]?s?\s+|correlation\s+)?r\s*(?:\(\s*\d+\s*\))?\s*=\s*(-?\d+\.\d+)/gi;
  for (const m of text.matchAll(corrPattern)) {
    const raw = m[1];
    if (!raw) continue;
    const val = Number(raw);
    if (!Number.isFinite(val)) continue;
    const idx = m.index ?? 0;
    const beforeShort = text.slice(Math.max(0, idx - 12), idx + 2);
    const afterR = text.slice(idx + m[0].length, Math.min(text.length, idx + m[0].length + 20));
    if (
      /^\s*%/.test(afterR) ||
      /^\s*(?:\(\s*\d+\s*[−–—+-]|[A-Z]\s+[a-z]|[A-Z]{2,}\b|\d+\.\d+\s*[×x*])/.test(afterR) ||
      /^\s*(?:μm|µm|um|nm|mm|cm|dm|m|km|pm|fm|Å|å|au|pc|ly|in|ft|mi|ohm|Ω|kΩ|MΩ|mΩ|kg|g|mg|s|ms|min|h|hr|hz|khz|mhz|ghz|pa|kpa|mpa|bar|v|mv|a|ma|w|kw|mw|j|kj|mj|k|°c|mol|m\/s|km\/h)\b/i.test(
        afterR,
      )
    ) {
      continue;
    }
    if (/(?:^|[\s(,;])[A-Za-zθτρωσλμγδ]\s+[rR]$/.test(beforeShort.trimEnd())) continue;
    if (/1\s*[−–—-]\s*r$/i.test(beforeShort.trimEnd())) continue;
    if (/\bd\s+r$/i.test(beforeShort.trimEnd()) || /\bd\s+r\s*=/i.test(text.slice(Math.max(0, idx - 3), idx + m[0].length))) {
      continue;
    }
    const snippet = snippetAt(text, idx, m[0].length);
    const wideR = text.slice(
      Math.max(0, idx - 120),
      Math.min(text.length, idx + m[0].length + 120),
    );
    if (
      Math.abs(val) > 1.001 &&
      Math.abs(val) < 10 &&
      !/\b(?:radius|resistance|ohm|ratio|rate|rank|molar|gas\s+constant|bpm|mmhg|erosivity|froude|1:1\s+line|flux(?:es)?|iqr\s*=|heywood|inadmissible|exceeded\s+1\.0|exceeded\s+unity|excessively\s+high|greater\s+than\s+1(?:\.00?)?|above\s+1(?:\.00?)?|bound\s+of\s+1(?:\.00?)?|non[- ]?distinguishab\w*|negative\s+(?:minimum\s+)?eigenvalue|improper\s+solution|latent\s+variable\s+correlation)\b/i.test(
        wideR,
      ) &&
      !(/\bR\s*=/.test(m[0]) && /\d\s*[×x]\s*10\s*[−–—-]/.test(afterR))
    ) {
      const key = `r:${raw}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: `logic-r-${findings.length + 1}`,
        detector: "impossible_metric_bound",
        label: "Correlation |r| exceeds 1.0",
        severity: "CRITICAL",
        excerpt: snippet,
        reported: `r = ${raw}`,
        expected: "-1 ≤ r ≤ 1",
        explanation: `A Pearson or Spearman correlation coefficient cannot exceed 1.0 in magnitude; reported r = ${raw}.`,
        assumption:
          "Applies when r is a correlation coefficient rather than a physical radius, ratio, or standardized regression coefficient.",
      });
    }
  }

  const r2Pattern =
    /\b(?:R²|R\^2|R2|adjusted\s+R²|AUROC|AUC)\s*=\s*(-?\d+(?:\.\d+)?)\s*(%?)/gi;
  for (const m of text.matchAll(r2Pattern)) {
    const raw = m[1];
    if (!raw) continue;
    const val = Number(raw);
    const afterR2 = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 22);
    const isRangePct = /^\s*(?:[–—~-]|\bto\b)\s*-?\d+(?:\.\d+)?\s*%/i.test(afterR2);
    const isPct = Boolean(m[2]) || isRangePct;
    if (!Number.isFinite(val)) continue;
    const maxVal = isPct ? 100 : 1;
    if (val > maxVal + 0.001 || (val < 0 && /AUC/i.test(m[0]))) {
      const snippet = snippetAt(text, m.index ?? 0, m[0].length);
      if (
        /^r2\b/i.test(m[0].trim()) &&
        (/\br1\s*[:=]/i.test(snippet) ||
          /^\s*\/\s*\d+/.test(afterR2) ||
          /^\s*(?:μm|µm|um|nm|mm|cm|dm|m|km|pm|fm|Å|å|ohm|Ω|kΩ|MΩ)\b/i.test(afterR2))
      ) {
        continue;
      }
      if (
        /^AUC\b/i.test(m[0].trim()) &&
        !/\b(?:AUROC|ROC|receiver\s+operating|discrimination|sensitivity|specificity|classifier|C[- ]?statistic|Youden)\b/i.test(
          snippet,
        ) &&
        /\b(?:symptom\s+burden|timepoint|pharmacokinetic|plasma|serum|concentration|glucose|insulin|cortisol|dose|infusion|arm|versus|mg\/|ng\/|μg\/|pg\/|mmol)\b/i.test(
          snippet,
        )
      ) {
        continue;
      }
      const key = `r2:${m[0]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: `logic-r2-${findings.length + 1}`,
        detector: "impossible_metric_bound",
        label: "Metric exceeds theoretical upper bound",
        severity: "CRITICAL",
        excerpt: snippet,
        reported: m[0].trim(),
        expected: isPct ? "0% to 100%" : "0 to 1",
        explanation: `Reported ${m[0].trim()} exceeds the mathematical ceiling of ${maxVal}${isPct ? "%" : ""}.`,
        assumption:
          "Check whether the value was reported on a 0 to 100 percentage scale without a % symbol.",
      });
    }
  }

  const negSdPattern =
    /\b(?:SD|standard\s+deviation)\s*=\s*(-\d+(?:\.\d+)?)/gi;
  for (const m of text.matchAll(negSdPattern)) {
    const raw = m[1];
    if (!raw) continue;
    const val = Number(raw);
    if (!Number.isFinite(val) || val >= 0) continue;
    const idx = m.index ?? 0;
    const beforeSd = text.slice(Math.max(0, idx - 24), idx);
    const afterSd = text.slice(idx + m[0].length, Math.min(text.length, idx + m[0].length + 16));
    if (/(?:mean|median|\bm)\s*(?:±|\+\/-)\s*$/i.test(beforeSd) || /^\s*(?:±|\+\/-)/.test(afterSd)) {
      continue;
    }
    const key = `sd:${raw}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `logic-sd-${findings.length + 1}`,
      detector: "impossible_metric_bound",
      label: "Negative standard deviation",
      severity: "CRITICAL",
      excerpt: snippetAt(text, m.index ?? 0, m[0].length),
      reported: `SD = ${raw}`,
      expected: "SD ≥ 0",
      explanation: `Standard deviation is a square root of variance and cannot be negative (reported SD = ${raw}).`,
      assumption:
        "Verify whether the minus sign is a typographical dash or z-score shorthand (e.g. -1.5 SD below mean).",
    });
  }

  const zeroDfChi2Pattern =
    /(?:Δ|∆)?\s*(?:χ\s*[2²]|chi[- ]?(?:2|square))\s*\(\s*0\s*\)\s*=\s*(\d+(?:\.\d+)?)\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(0?\.\d+)/gi;
  for (const m of text.matchAll(zeroDfChi2Pattern)) {
    const statRaw = m[1];
    const opRaw = m[2];
    const pRaw = m[3];
    if (!statRaw || !opRaw || !pRaw) continue;
    const statVal = Number(statRaw);
    const pVal = Number(pRaw);
    if (!Number.isFinite(statVal) || statVal <= 0.001 || !Number.isFinite(pVal) || pVal >= 0.99) {
      continue;
    }
    const key = `zero-df-chi2:${statRaw}:${opRaw}:${pRaw}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `logic-zero-df-${findings.length + 1}`,
      detector: "impossible_metric_bound",
      label: "Zero degrees of freedom in χ² test",
      severity: "HIGH",
      excerpt: snippetAt(text, m.index ?? 0, m[0].length),
      reported: m[0].trim(),
      expected: "df ≥ 1 (positive degrees of freedom)",
      explanation: `Reported ${m[0].trim()} specifies df = 0 with a non-zero test statistic (${statRaw}) and p ${opRaw} ${pRaw}. A chi-square test with 0 degrees of freedom is mathematically undefined (typically caused by running a Δχ² test between non-nested models with identical df).`,
      assumption:
        "Chi-square and nested-model Δχ² likelihood-ratio tests require strictly positive degrees of freedom (df ≥ 1).",
    });
  }

  const ciPattern =
    /(?:95%|90%|99%)\s*(?:CI|confidence\s+interval)\s*(?:=|:|of)?\s*[[(]?\s*(-?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?))(?!\d)(?!\.\s*\d)\s*(to|,|;)\s*(-?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?))(?!\d)(?!\.\s*\d)(?!,\d{3})(?!\s+\d{3}\b)\s*[\])]?/gi;
  for (const m of text.matchAll(ciPattern)) {
    const loRaw = m[1];
    const sep = m[2] ?? "";
    const hiRaw = m[3];
    if (!loRaw || !hiRaw) continue;
    const afterCi = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 18);
    if (/^\s*(?:[–—~-]|\bto\b)\s*-?\d/i.test(afterCi)) {
      continue;
    }
    if (
      sep === "," &&
      !loRaw.includes(".") &&
      !loRaw.includes(",") &&
      !hiRaw.includes(".") &&
      !hiRaw.includes(",") &&
      /^\d{3}$/.test(hiRaw) &&
      m[0].includes(`${loRaw},${hiRaw}`)
    ) {
      continue;
    }
    const lo = Number(loRaw.replace(/,/g, ""));
    const hi = Number(hiRaw.replace(/,/g, ""));
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) continue;
    if (lo > hi + 1e-6) {
      const key = `ci:${loRaw}:${hiRaw}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: `logic-ci-${findings.length + 1}`,
        detector: "impossible_metric_bound",
        label: "Inverted confidence interval (lower > upper)",
        severity: "HIGH",
        excerpt: snippetAt(text, m.index ?? 0, m[0].length),
        reported: `[${loRaw}, ${hiRaw}]`,
        expected: "lower bound ≤ upper bound",
        explanation: `Reported confidence interval lower bound (${loRaw}) is strictly greater than its upper bound (${hiRaw}).`,
        assumption:
          "Check for a dropped minus sign on the lower bound or reversed contrast direction.",
      });
    }
  }

  const chainedInequalityPatterns: Array<{
    re: RegExp;
    dir: "asc" | "desc";
  }> = [
    {
      re: /(?<![\d.\w−–/^-])(?<![-−–]\s)((?:[-−–]\s?)?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?))\s*(<=|≤|<)\s*([A-Za-z][A-Za-z0-9_.-]{0,18})\s*(<=|≤|<)\s*((?:[-−–]\s?)?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?))(?![\d%eE/*^²³])(?!\.\d)(?!,\d{3})(?!\s*[×x]\s*10)/g,
      dir: "asc",
    },
    {
      re: /(?<![\d.\w−–/^-])(?<![-−–]\s)((?:[-−–]\s?)?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?))\s*(>=|≥|>)\s*([A-Za-z][A-Za-z0-9_.-]{0,18})\s*(>=|≥|>)\s*((?:[-−–]\s?)?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?))(?![\d%eE/*^²³])(?!\.\d)(?!,\d{3})(?!\s*[×x]\s*10)/g,
      dir: "desc",
    },
  ];
  for (const { re, dir } of chainedInequalityPatterns) {
    for (const m of text.matchAll(re)) {
      const loRaw = m[1];
      const op1 = m[2];
      const varName = m[3];
      const op2 = m[4];
      const hiRaw = m[5];
      if (!loRaw || !op1 || !varName || !op2 || !hiRaw) continue;
      const a = Number(loRaw.replace(/,/g, "").replace(/[−–]/g, "-").replace(/\s+/g, ""));
      const b = Number(hiRaw.replace(/,/g, "").replace(/[−–]/g, "-").replace(/\s+/g, ""));
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      const strict = op1 === "<" || op2 === "<" || op1 === ">" || op2 === ">";
      const inverted =
        dir === "asc"
          ? a > b + 1e-9 || (Math.abs(a - b) <= 1e-9 && strict)
          : a < b - 1e-9 || (Math.abs(a - b) <= 1e-9 && strict);
      if (!inverted) continue;
      const key = `chained:${dir}:${a}:${varName}:${b}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: `logic-ineq-${findings.length + 1}`,
        detector: "impossible_metric_bound",
        label: "Inverted chained inequality (empty interval)",
        severity: "HIGH",
        excerpt: snippetAt(text, m.index ?? 0, m[0].length),
        reported: m[0],
        expected:
          dir === "asc"
            ? `${Math.min(a, b)} ${op1} ${varName} ${op2} ${Math.max(a, b)}`
            : `${Math.max(a, b)} ${op1} ${varName} ${op2} ${Math.min(a, b)}`,
        explanation: `Chained inequality "${m[0]}" defines an empty interval (${loRaw} ${dir === "asc" ? ">" : "<"} ${hiRaw}).`,
        assumption:
          "Check for reversed lower/upper cutoff endpoints or a dropped minus sign.",
      });
    }
  }

  return findings;
}

function scanSampleSizeDrift(text: string): LogicFinding[] {
  if (REPEATED_MEASURES_CUE.test(text)) return [];
  const findings: LogicFinding[] = [];
  const declaredNs: number[] = [];

  const totalNPatterns = [
    /\b(?:total\s+of|enrolled|recruited|included|analyzed|sample\s+of|cohort\s+of)\s+(\d{1,3}(?:,\d{3})+|\d{1,5})\s+(?:patients|participants|subjects|individuals|volunteers|adults|children|mice|rats|animals|samples|respondents|students)\b/gi,
    /\b(\d{1,3}(?:,\d{3})+|\d{3,5})\s+(?:patients|participants|subjects|individuals|volunteers|adults|children|respondents|students|undergraduates|employees|workers)\b/gi,
    /(?:^|[\s(,;])N\s*=\s*(\d{1,3}(?:,\d{3})+|\d{1,5})(?:\s*(?:patients|participants|subjects|individuals|total))?(?=[),.;\s]|$)/g,
  ];

  for (const pat of totalNPatterns) {
    for (const m of text.matchAll(pat)) {
      const raw = m[1];
      if (!raw) continue;
      const n = Number(raw.replace(/,/g, ""));
      if (Number.isInteger(n) && n >= 6 && n <= 200000) {
        declaredNs.push(n);
      }
    }
  }

  if (declaredNs.length === 0) return [];
  const maxDeclaredN = Math.max(...declaredNs);
  const isMultiStudy =
    /\b(?:both\s+samples|two\s+samples|combined\s+sample|across\s+(?:both|all)\s+(?:studies|samples)|study\s+[2-9]|sample\s+[2-9])\b/i.test(
      text,
    );
  const uniqueNs = [...new Set(declaredNs)];
  const effectiveMaxN =
    isMultiStudy && uniqueNs.length >= 2
      ? Math.min(maxDeclaredN * 4, uniqueNs.reduce((a, b) => a + b, 0))
      : maxDeclaredN;
  const seen = new Set<string>();

  const dfPattern =
    /\b(?:t|r)\s*\(\s*(\d+(?:\.\d+)?)\s*\)\s*=|\bF\s*\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)\s*=/g;
  for (const m of text.matchAll(dfPattern)) {
    const dfRaw = m[1] ?? m[3];
    if (!dfRaw) continue;
    const df = Number(dfRaw);
    if (!Number.isFinite(df)) continue;
    if (dfRaw.includes(".")) continue;
    if (df > effectiveMaxN + 2 && df < effectiveMaxN * 40) {
      const key = `df:${dfRaw}:${effectiveMaxN}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: `logic-df-${findings.length + 1}`,
        detector: "sample_size_drift",
        label: "Degrees of freedom exceed declared sample size N",
        severity: "HIGH",
        excerpt: snippetAt(text, m.index ?? 0, m[0].length),
        reported: `df = ${dfRaw}`,
        expected: `df ≤ ${effectiveMaxN - 1} (for max declared N = ${effectiveMaxN})`,
        explanation: `Reported degrees of freedom (${dfRaw}) exceed the largest declared sample size in the text (N = ${effectiveMaxN}), suggesting sample-size drift, unstated repeated measures, or a misreported statistic.`,
        assumption:
          "Applies to single-observation-per-participant designs; repeated-measures, clustered, or Satterthwaite/pooled analyses can legitimately yield df > N.",
      });
    }
  }

  return findings;
}

function normalizeRowLabelForDup(raw: string): string {
  const lead = raw.split(/[\t|]|  +/)[0] ?? "";
  return lead
    .replace(/\b(?:ml|kg|hour|hours|hr|hrs|min|mins|mg|dl|mm|cm|l|h)\b/gi, "")
    .replace(/[^a-z]+/gi, "")
    .toLowerCase();
}

function isPureNumericOrCi(s: string): boolean {
  return !/[A-Za-z]/.test(s);
}

function hasInterleavedProse(s: string): boolean {
  const beforeFirstNum = s.split(/(?:-?\d|\[\s*[−–—-]?\s*\d)/)[0] ?? "";
  const words = beforeFirstNum.match(/[A-Za-z]{2,}/g) ?? [];
  return /[.?!]\s+/.test(beforeFirstNum) || words.length >= 5;
}

function extractTableTags(blk: string[]): Set<string> {
  const tags = new Set<string>();
  for (const ln of blk) {
    const tm = ln.match(/\bTable\s+(\d+[A-Za-z]?)\s*[.:]\s*([A-Za-z][A-Za-z\s]{5,40})/i);
    if (tm?.[1] && tm[2]) {
      tags.add(`tbl:${tm[1].toLowerCase()}:${tm[2].replace(/\s+/g, "").toLowerCase().slice(0, 18)}`);
    }
    const tTrim = ln.trim();
    if (tTrim.includes("\t") && !/\d/.test(tTrim) && tTrim.length >= 12) {
      tags.add(`hdr:${tTrim.replace(/\s+/g, "").toLowerCase()}`);
    }
  }
  return tags;
}

function isR2Lead(s: string): boolean {
  return /^(?:r\s*(?:2|²|\^2)|r-?squared)$/i.test(s.trim());
}

function isAdjR2Lead(s: string): boolean {
  return /^(?:adj(?:usted)?\.?\s+r\s*(?:2|²|\^2)|r\s*(?:2|²|\^2)\s*adj\.?)$/i.test(s.trim());
}

const DUP_UNIT_COL_HDR_RE =
  /^\d+(?:\.\d+)?\s*(?:t|t\/ha|kg|kg\/ha|g|mg|m|cm|mm|km|l|ml|w|kw|mw|kwh|hz|khz|mhz|ghz|°c|bar|kpa|mpa|\$\/[a-z]+)$/i;

function isUnitOnlyMonotonicHdr(cs: string[]): boolean {
  const nonEmpty = cs.filter(Boolean);
  if (nonEmpty.length < 3) return false;
  const unitTokens = nonEmpty.flatMap(
    (c) =>
      c.match(
        /\d+(?:\.\d+)?\s*(?:t\/ha|kg\/ha|\$\/[a-z]+|t|kg|g|mg|m|cm|mm|km|l|ml|w|kw|mw|kwh|hz|khz|mhz|ghz|°c|bar|kpa|mpa)\b/gi,
      ) ?? [],
  );
  if (unitTokens.length < 3) return false;
  const allCellsAreUnitTokens = nonEmpty.every((c) => {
    const parts = c.split(/\s+(?=\d)/).map((p) => p.trim()).filter(Boolean);
    return parts.length > 0 && parts.every((p) => DUP_UNIT_COL_HDR_RE.test(p));
  });
  if (!allCellsAreUnitTokens) return false;
  const uVals = unitTokens.map((t) => Number.parseFloat(t));
  return uVals.every((v, idx) => Number.isFinite(v) && (idx === 0 || v > (uVals[idx - 1] ?? -Infinity)));
}

function scanDuplicateNumericRows(text: string): LogicFinding[] {
  const findings: LogicFinding[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const seenRows = new Map<string, { lineNo: number; raw: string }>();
  const flaggedFingerprints = new Set<string>();

  const DUP_NONDATA_LINE_RE =
    /^(?:note\b|notes\b|table\s+\d|fig(?:ure)?\.?\s+\d|source\b|abbreviation|values\s+are\b|characteristics\s+of\b|prevalence\s+of\b|pooled\s+prevalence\b|proportion\s+of\b)|\*\s*p\s*[<≤]|0\.05.*0\.01.*0\.001|[≤≥]\s*(?:CFI|TLI|NNFI|RMSEA|SRMR|GFI|AGFI|NFI)\s*[≤≥]/i;
  const DUP_CODE_SYNTAX_RE =
    /(?:=~|~~|<-|:=|%>%|\|>)|\) *\* *[A-Za-z_]\w*|(?:\d|\)) *\* *[A-Za-z_]\w*[ \t]*\+|\b[A-Za-z_]\w* *\| *\(?\s*-?(?:\d|\.\d)+\s*\)? *\*/;
  const DUP_EQUIV_ROW_RE =
    /^(?:mean|medium\s*\(\s*m\s*\)|moderate(?:\s+\w+)?|simple\s+slope\b|conditional\s+indirect\b|indirect\s+association\s+at\s+mean|index\s+of\s+moderated\s+mediation|first[-‐‑ ]?order\b|second[-‐‑ ]?order\b|total\b|number\b|over\s*all\b|all\s+studies\b|pooled\b|full\s+analytic\b|adjusted\s+model\b|structural\s+model\b|corrected\s+model\b|observed\b|actual\b|measured\b|reference\b|current\s+study\b|this\s+study\b|present\s+study\b|min(?:imum)?\b|max(?:imum)?\b|control\b|baseline\b|rfd)/i;
  const DUP_SEM_CONSOLE_OPEN_RE =
    /^(?:MODEL\s+FIT\s+INFORMATION|MODEL\s+RESULTS|STDYX\s+Standardization|STDY\s+Standardization|STD\s+Standardization|lavaan\s+\d+\.\d+[\w.-]*\s+ended\s+normally|Optimization\s+method\s+NLMINB|Parameter\s+Estimates:|Two-Tailed\s+Estimate\s+S\.E\.\s+Est\.\/S\.E\.\s+P-Value|Estimate\s+Std\.Err\s+z-value\s+P\(>\|z\|\)|Estimate\s+S\.E\.\s+Est\.\/S\.E\.\s+P-Value)/i;
  const DUP_SEM_CONSOLE_CLOSE_RE =
    /^(?:Table\s+\d|Figure\s+\d|Chapter\s+\d|References\b|Bibliography\b|TITLE:|DATA:|VARIABLE:|MODEL:|ANALYSIS:|OUTPUT:|\d+(?:\.\d+)+\s+[A-Z])/i;

  let inSemConsoleOutput = false;

  for (let i = 0; i < lines.length; i++) {
    const raw = (lines[i] ?? "").trim();
    if (DUP_SEM_CONSOLE_OPEN_RE.test(raw)) {
      inSemConsoleOutput = true;
      continue;
    }
    if (inSemConsoleOutput && DUP_SEM_CONSOLE_CLOSE_RE.test(raw)) {
      inSemConsoleOutput = false;
    }
    if (inSemConsoleOutput) continue;
    if (raw.length < 16 || raw.length > 500) continue;
    if (DUP_CODE_SYNTAX_RE.test(raw)) continue;
    const hasExplicitDelim = raw.includes("\t") || raw.includes("|");
    const hasMultiSpaceCols =
      !hasExplicitDelim &&
      (raw.match(/\S\s{2,}(?=\S)/g)?.length ?? 0) >= 3 &&
      !hasInterleavedProse(raw);
    if (!hasExplicitDelim && !hasMultiSpaceCols) continue;
    if (DUP_NONDATA_LINE_RE.test(raw)) continue;
    if (
      /\b(?:ISSN|ISBN|DOI|ORCID|URN)\b/i.test(raw) ||
      /\b97[89]-\d{1,5}-\d{1,7}-\d{1,7}-[\dX]\b/i.test(raw) ||
      /\b\d{4}-\d{3}[\dX]\s*\(\s*(?:print|online|pdf|paperback|electronic|nid\.?|painettu|verkkojulkaisu)\s*\)/i.test(
        raw,
      )
    ) {
      continue;
    }
    if ((raw.match(/\b[nN]\s*=\s*\d+/g)?.length ?? 0) >= 2) continue;
    const cells = hasExplicitDelim
      ? raw.split(/[\t|]/).map((c) => c.trim())
      : raw.split(/\s{2,}/).map((c) => c.trim());
    const numericDataCells = cells.filter(
      (c) =>
        c.length > 0 &&
        /^(?:[<>≤≥~≈]\s*)?[−–—-]?(?:\d|\.\d|\[\s*[−–—-]?\d|\(\s*[−–—-]?\d)/.test(c) &&
        !/^(?:90|95|99)%\s*(?:CI|LoA|PI|CrI|confidence)\b/i.test(c) &&
        c.split(/\s+/).length <= 7,
    );
    if (numericDataCells.length < 2) continue;
    if (cells.some((c) => c.split(/\s+/).length >= 12 && /\d/.test(c))) continue;
    const singleDigitRatings = cells.filter((c) => /^[1-4]$/.test(c));
    if (singleDigitRatings.length >= 5) continue;
    if (/\d+\s*[°º]\s*\d+\s*['′’]|\d+\s*['′’]\s*\d+(?:\.\d+)?\s*(?:["″”]|''|’’)\s*[NSEW]\b/i.test(raw)) {
      continue;
    }

    const normRaw = raw
      .replace(/\[\s*\d+(?:\s*[,–—-]\s*\d+)*\s*\]/g, " ")
      .replace(/(?<![A-Za-z0-9_])[−–](?=\d|\.\d)/g, "-")
      .replace(/(\d+(?:\.\d+)?)\s*(?:[×x*·∙])\s*10\s*(?:\^\s*)?[−–—-]?\s*\d+/gi, "$1");
    const nums = normRaw.match(/(?<![A-Za-z0-9_.])-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![A-Za-z0-9_])/g);
    if (!nums || nums.length < 4) continue;
    if (nums.includes("999.000")) continue;
    const isRoundMonotonicGrid =
      nums.length >= 4 &&
      nums.every((n) => !n.includes(".") && Number(n) > 0 && Number(n) % 5 === 0) &&
      nums.every((n, idx) => idx === 0 || Number(n) > Number(nums[idx - 1]));
    if (isRoundMonotonicGrid) continue;
    if (nums.length >= 5) {
      const vals = nums.map(Number);
      const step0 = (vals[1] ?? 0) - (vals[0] ?? 0);
      if (
        step0 > 1e-6 &&
        vals.every((v, idx) => idx === 0 || Math.abs(v - (vals[idx - 1] ?? 0) - step0) <= 1e-4)
      ) {
        continue;
      }
    }
    if (
      nums.length <= 5 &&
      nums.every((n) => /^-?\d+\.\d{1,2}$/.test(n))
    ) {
      const vals = nums.map(Number);
      const span = Math.max(...vals) - Math.min(...vals);
      const distinct = new Set(vals).size;
      if (span <= 0.025 + 1e-9 && distinct <= 3) {
        continue;
      }
    }
    const nonYearNums = nums.filter((n) => !/^(?:19|20)\d{2}$/.test(n));
    const decimalOrLarge = nonYearNums.filter(
      (n) => n.includes(".") || Math.abs(Number(n)) >= 15,
    );
    if (decimalOrLarge.length < 3) continue;
    const uniqueNums = new Set(nums);
    if (uniqueNums.size < 3) continue;
    const withoutParenPcts = normRaw.replace(/\(\s*\d+(?:\.\d+)?\s*%?\s*\)/g, " ");
    const bareNums =
      withoutParenPcts.match(/(?<![A-Za-z0-9_.])-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![A-Za-z0-9_])/g) ?? [];
    const hadParenPcts = withoutParenPcts !== normRaw;
    if (
      hadParenPcts &&
      bareNums.length <= 4 &&
      bareNums.every(
        (n) =>
          (!n.includes(".") && Number(n) >= 0 && Number(n) <= 50) ||
          /^0?\.(?:999|000|001|05|01)$/.test(n),
      )
    ) {
      continue;
    }
    if (
      hadParenPcts &&
      bareNums.length === 2 &&
      bareNums.includes("0") &&
      /(?:100(?:\.0+)?%?)/.test(normRaw)
    ) {
      continue;
    }
    const smallInts = bareNums.filter(
      (n) => !n.includes(".") && Number(n) >= 0 && Number(n) <= 3,
    );
    const nonSmallBare = bareNums.filter(
      (n) => n.includes(".") || Number(n) < 0 || Number(n) > 3,
    );
    if (
      smallInts.length >= 2 &&
      nonSmallBare.length <= 1 &&
      nonSmallBare.every((n) => Number(n) >= 0 && Number(n) <= 1.0001)
    ) {
      continue;
    }
    const hasPThreshold = /[<>≤≥]\s*0?\.0(?:01|1|5)\b/.test(normRaw);
    const nonThresholdNums = hasPThreshold
      ? nums.filter((n) => !/^0?\.0(?:01|1|5)$/.test(n))
      : nums;
    const coarseDecimals = nonThresholdNums.every((n) => {
      const dot = n.indexOf(".");
      return dot === -1 ? Math.abs(Number(n)) < 20 : n.length - dot - 1 <= 2 && Math.abs(Number(n)) < 10;
    });
    if (hasPThreshold && nonThresholdNums.length <= 3 && coarseDecimals) {
      continue;
    }
    const zeroCount = nums.filter((n) => Math.abs(Number(n)) < 1e-9).length;
    const nonZeroNums = nums.filter((n) => Math.abs(Number(n)) >= 1e-9);
    const nonZeroDecimals = nonZeroNums.filter((n) => n.includes("."));
    if (zeroCount >= 2 && (nonZeroNums.length <= 2 || nonZeroDecimals.length <= 1)) {
      continue;
    }
    if (nums.length === 4) {
      const [n0, n1, n2, n3] = nums.map(Number);
      if (
        n0 !== undefined &&
        n1 !== undefined &&
        n2 !== undefined &&
        n3 !== undefined &&
        Math.abs(n0) <= 1 &&
        n1 >= 0 &&
        n1 <= 0.05 &&
        n2 <= n0 + 0.002 &&
        n0 <= n3 + 0.002 &&
        Math.abs(n2) <= 1 &&
        Math.abs(n3) <= 1
      ) {
        continue;
      }
      if (
        n0 !== undefined &&
        n1 !== undefined &&
        n2 !== undefined &&
        n3 !== undefined &&
        n1 > 0 &&
        n1 < Math.abs(n0) + 1 &&
        (nums[0]?.split(".")[1]?.length ?? 0) <= 2 &&
        (nums[1]?.split(".")[1]?.length ?? 0) <= 2 &&
        Math.abs(n2 - (n0 - 1.96 * n1)) <= 0.03 &&
        Math.abs(n3 - (n0 + 1.96 * n1)) <= 0.03
      ) {
        continue;
      }
      if (
        n0 !== undefined &&
        n1 !== undefined &&
        n2 !== undefined &&
        n3 !== undefined &&
        !nums[0]?.includes(".") &&
        /^\s*(?:model|step|block)\s+\d+/i.test(raw) &&
        n1 >= 50 &&
        n1 <= 100 &&
        n2 >= 0 &&
        n2 <= 50 &&
        n1 + n2 >= 85 &&
        n1 + n2 <= 100.2 &&
        n3 >= 0.5 &&
        n3 <= 1.0 &&
        Math.abs(n3 - (n1 + 0.5 * Math.max(0, 100 - n1 - n2)) / 100) <= 0.015
      ) {
        continue;
      }
      if (
        nums[0] === "1" &&
        n1 !== undefined &&
        n2 !== undefined &&
        n3 !== undefined &&
        nums.slice(1).every((v) => /^-?\d+\.\d{1,2}$/.test(v)) &&
        Math.max(Math.abs(n1), Math.abs(n2), Math.abs(n3)) <= 0.15 &&
        [n1, n2, n3].filter((v) => Math.abs(v) <= 0.03).length >= 2
      ) {
        continue;
      }
    }
    if (
      nums.length <= 5 &&
      hadParenPcts &&
      bareNums.length <= 4 &&
      /\d+(?:\.\d+)?\s*[–—-]\s*\d+(?:\.\d+)?/.test(normRaw)
    ) {
      continue;
    }
    if (
      hadParenPcts &&
      bareNums.length <= 5 &&
      bareNums.every(
        (n) =>
          (!n.includes(".") && Number(n) >= 0 && Number(n) <= 15) ||
          (Number(n) >= 0 && Number(n) <= 1.0001),
      )
    ) {
      continue;
    }
    if (cells.length >= 6) {
      let altTextCoarsePairs = 0;
      for (let k = 0; k + 1 < cells.length; k += 2) {
        if (
          /[A-Za-z]{3,}/.test(cells[k] ?? "") &&
          /^[−–—-]?0?\.\d{2}$/.test(cells[k + 1] ?? "")
        ) {
          altTextCoarsePairs++;
        }
      }
      if (altTextCoarsePairs >= 3) continue;
    }

    const isCoarseGridValues = nums.every(
      (n) => !n.includes(".") || /^-?\d+\.\d{1,2}$/.test(n),
    );
    if (nums.length >= 4 && isCoarseGridValues) {
      let isPeriodicGridHeader = false;
      for (let period = 2; period <= Math.floor(nums.length / 2); period++) {
        if (nums.length % period !== 0) continue;
        if (nums.every((val, idx) => val === nums[idx % period])) {
          isPeriodicGridHeader = true;
          break;
        }
      }
      if (isPeriodicGridHeader) continue;
    }

    if (
      nums.length >= 4 &&
      nums.every((n) => /^-?\d+(?:\.[05])?$/.test(n) && Math.abs(Number(n)) <= 10)
    ) {
      const rowLabel = normalizeRowLabelForDup(raw);
      if (rowLabel === "" || rowLabel === "sd" || rowLabel === "true" || rowLabel === "estimate") {
        continue;
      }
    }

    const hasSparseSlots =
      hasExplicitDelim && cells.some((c) => c === "" || /^[-—–]+$|^na$|^n\/a$/i.test(c));
    const fingerprint = hasSparseSlots
      ? cells
          .map((c, ci) => {
            const cn = c
              .replace(/\[\s*\d+(?:\s*[,–—-]\s*\d+)*\s*\]/g, " ")
              .replace(/(?<![A-Za-z0-9_])[−–](?=\d|\.\d)/g, "-")
              .replace(/(\d+(?:\.\d+)?)\s*(?:[×x*·∙])\s*10\s*(?:\^\s*)?[−–—-]?\s*\d+/gi, "$1");
            const cNums = cn.match(/(?<![A-Za-z0-9_.])-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![A-Za-z0-9_])/g);
            return cNums && cNums.length > 0 ? `${ci}:${cNums.join(",")}` : "";
          })
          .filter(Boolean)
          .join("|")
      : nums.join("|");
    const prev = seenRows.get(fingerprint);
    if (prev && prev.raw !== raw && i - prev.lineNo >= 1) {
      if (prev.raw.replace(/\s+/g, " ") === raw.replace(/\s+/g, " ")) {
        continue;
      }
      const prevLabel = normalizeRowLabelForDup(prev.raw);
      const currLabel = normalizeRowLabelForDup(raw);
      if (
        prevLabel.length >= 6 &&
        currLabel.length >= 6 &&
        (prevLabel === currLabel || prevLabel.includes(currLabel) || currLabel.includes(prevLabel))
      ) {
        continue;
      }
      const prevCells = prev.raw.split(/[\t|]/).map((c) => c.trim());
      const currCells = raw.split(/[\t|]/).map((c) => c.trim());
      const prevLead = prevCells[0] ?? "";
      const currLead = currCells[0] ?? "";
      const prevLead2 = prevCells[1] ?? "";
      const currLead2 = currCells[1] ?? "";
      const prevLead3 = prevCells[2] ?? "";
      const currLead3 = currCells[2] ?? "";
      if (
        DUP_EQUIV_ROW_RE.test(prevLead) ||
        DUP_EQUIV_ROW_RE.test(currLead) ||
        DUP_EQUIV_ROW_RE.test(prevLead2) ||
        DUP_EQUIV_ROW_RE.test(currLead2) ||
        DUP_EQUIV_ROW_RE.test(prevLead3) ||
        DUP_EQUIV_ROW_RE.test(currLead3) ||
        prevCells.some((c) => /^(?:current\s+study|this\s+study|present\s+study)$/i.test(c)) ||
        currCells.some((c) => /^(?:current\s+study|this\s+study|present\s+study)$/i.test(c))
      ) {
        continue;
      }
      if (/\(see\s+h\d|\(same\s+as\b/i.test(prevLead) || /\(see\s+h\d|\(same\s+as\b/i.test(currLead)) {
        continue;
      }
      const prevNorm2 = prevLead2.replace(/[^a-z]+/gi, "").toLowerCase();
      const currNorm2 = currLead2.replace(/[^a-z]+/gi, "").toLowerCase();
      if (
        (prevNorm2.length >= 4 && currLabel.length >= 4 && prevNorm2 === currLabel) ||
        (currNorm2.length >= 4 && prevLabel.length >= 4 && currNorm2 === prevLabel) ||
        (prevNorm2.length >= 6 && currLabel.length >= 6 && (prevNorm2.includes(currLabel) || currLabel.includes(prevNorm2))) ||
        (currNorm2.length >= 6 && prevLabel.length >= 6 && (currNorm2.includes(prevLabel) || prevLabel.includes(currNorm2)))
      ) {
        continue;
      }
      if (
        (isR2Lead(prevLead) && isAdjR2Lead(currLead)) ||
        (isAdjR2Lead(prevLead) && isR2Lead(currLead))
      ) {
        continue;
      }
      if (isUnitOnlyMonotonicHdr(prevCells) || isUnitOnlyMonotonicHdr(currCells)) {
        continue;
      }
      if (
        (/\b(?:three[- ]factor|3[- ]factor)\b/i.test(prevLead) && /\b(?:higher[- ]order|second[- ]order)\b/i.test(currLead)) ||
        (/\b(?:higher[- ]order|second[- ]order)\b/i.test(prevLead) && /\b(?:three[- ]factor|3[- ]factor)\b/i.test(currLead)) ||
        (/\bepsilon\s+squared\b/i.test(prevLead) && /\bomega\s+squared\b/i.test(currLead)) ||
        (/\bomega\s+squared\b/i.test(prevLead) && /\bepsilon\s+squared\b/i.test(currLead))
      ) {
        continue;
      }
      const prevTextTokens = prevCells.filter((c) => /^[A-Za-z][A-Za-z0-9_-]{1,20}$/.test(c));
      const currTextTokens = currCells.filter((c) => /^[A-Za-z][A-Za-z0-9_-]{1,20}$/.test(c));
      if (
        prevTextTokens.length === 2 &&
        currTextTokens.length === 2 &&
        prevTextTokens[0] === currTextTokens[1] &&
        prevTextTokens[1] === currTextTokens[0]
      ) {
        continue;
      }
      if (
        /^(?:n|participants.*\(\s*n\s*\)|sample\s+size)$/i.test(prevLead) &&
        /^(?:n|participants.*\(\s*n\s*\)|sample\s+size)$/i.test(currLead)
      ) {
        continue;
      }
      const firstNumInt = Number(nums[0]);
      if (
        !nums[0]?.includes(".") &&
        firstNumInt >= 1 &&
        firstNumInt <= 4 &&
        /\(\s*-?\d+\.\d+\s*(?:to|–|—|-|,)\s*-?\d+\.\d+\s*\)/.test(normRaw)
      ) {
        continue;
      }
      if (
        (/\babsolute\s+agreement\b/i.test(prevLead) && /\bconsistency\b/i.test(currLead)) ||
        (/\bconsistency\b/i.test(prevLead) && /\babsolute\s+agreement\b/i.test(currLead))
      ) {
        continue;
      }
      // In single-label multiclass classification, weighted-average and micro-average Recall
      // are algebraically identical to Accuracy (sum_c (n_c/N)*(TP_c/n_c) = sum_c TP_c / N).
      if (
        ((/\baccuracy\b/i.test(prevLead) && /\brecall\b/i.test(currLead)) ||
          (/\brecall\b/i.test(prevLead) && /\baccuracy\b/i.test(currLead))) &&
        nums.every((s) => {
          const v = Number(s);
          return Number.isFinite(v) && v >= 0 && v <= 100;
        })
      ) {
        continue;
      }
      if (
        (/\b(?:forward|fwd|sense)\b/i.test(prevLead) &&
          /\b(?:reverse|rev|antisense)\b/i.test(currLead) &&
          /\b(?:primer|oligo)\b/i.test(`${prevLead} ${currLead}`)) ||
        (/\b(?:reverse|rev|antisense)\b/i.test(prevLead) &&
          /\b(?:forward|fwd|sense)\b/i.test(currLead) &&
          /\b(?:primer|oligo)\b/i.test(`${prevLead} ${currLead}`))
      ) {
        continue;
      }

      if (i - prev.lineNo <= 35) {
        if (
          (isPureNumericOrCi(prev.raw) && hasInterleavedProse(raw)) ||
          (isPureNumericOrCi(raw) && hasInterleavedProse(prev.raw))
        ) {
          continue;
        }
        const beforeBlock = lines.slice(Math.max(0, prev.lineNo - 15), prev.lineNo + 1);
        const betweenBlock = lines.slice(prev.lineNo + 1, i + 1);
        const beforeTags = extractTableTags(beforeBlock);
        const betweenTags = extractTableTags(betweenBlock);
        let hasRepeatedTableLayer = false;
        for (const tag of beforeTags) {
          if (betweenTags.has(tag)) {
            hasRepeatedTableLayer = true;
            break;
          }
        }
        if (hasRepeatedTableLayer) continue;
      }

      if (flaggedFingerprints.has(fingerprint)) continue;
      flaggedFingerprints.add(fingerprint);
      findings.push({
        id: `logic-duprow-${findings.length + 1}`,
        detector: "duplicate_numeric_row",
        label: "Identical multi-number sequence across distinct rows",
        severity: "HIGH",
        excerpt: `Line ${prev.lineNo + 1}: ${prev.raw.slice(0, 120)} || Line ${i + 1}: ${raw.slice(0, 120)}`,
        reported: `${nums.length} identical numbers (${nums.slice(0, 5).join(", ")}${nums.length > 5 ? "…" : ""})`,
        expected: "Distinct measurements for distinct rows or labels",
        explanation: `Two differently labeled rows (lines ${prev.lineNo + 1} and ${i + 1}) share the exact same ${nums.length}-value numeric sequence.`,
        assumption:
          "Confirm in the source table whether one row is a deliberate reference/baseline repeat rather than a copy-paste error.",
      });
    } else if (!prev) {
      seenRows.set(fingerprint, { lineNo: i, raw });
    }
  }

  return findings;
}

function scanPercentageSumOverflow(text: string): LogicFinding[] {
  const findings: LogicFinding[] = [];
  const seen = new Set<string>();
  const patterns = [
    /\b(?:male|men|boys|female|women|girls)\b(?![^.;\n]{0,45}?\b(?:male|men|boys|female|women|girls)\b)[^.;%\n]{0,45}?(\d{1,3}(?:\.\d+)?)\s*%(?!\s*(?:bootstrap\w*\s+)?(?:ci|confidence))[^.;\n]{0,55}?\b(?:male|men|boys|female|women|girls)\b(?![^.;\n]{0,45}?\b(?:male|men|boys|female|women|girls)\b)[^.;%\n]{0,45}?(\d{1,3}(?:\.\d+)?)\s*%(?!\s*(?:bootstrap\w*\s+)?(?:ci|confidence))/gi,
    /(\d{1,3}(?:\.\d+)?)\s*%\s*(?:were\s+)?\b(?:male|men|boys|female|women|girls)\b[^.;\n]{0,45}?(\d{1,3}(?:\.\d+)?)\s*%\s*(?:were\s+)?\b(?:male|men|boys|female|women|girls)\b/gi,
  ];

  for (const pairRe of patterns) {
    for (const m of text.matchAll(pairRe)) {
      const aRaw = m[1];
      const bRaw = m[2];
      if (!aRaw || !bRaw) continue;
      const matchText = m[0];
      const idx = m.index ?? 0;
      const wideCtx = text.slice(
        Math.max(0, idx - 35),
        Math.min(text.length, idx + matchText.length + 45),
      );
      const beforeMatch = text.slice(Math.max(0, idx - 65), idx);
      if (
        !/^\d/.test(matchText) &&
        /\d+(?:\.\d+)?\s*%\s*(?:\)?\s*)(?:\([^)]{0,28}\)\s*)?(?:of\s+(?:the\s+)?(?:patients|participants|subjects|sample|respondents|children|adults)\s+)?(?:are\s+|were\s+)?(?:(?:presumed|assigned|identified\s+as)\s+)?$/i.test(
          beforeMatch,
        )
      ) {
        continue;
      }
      if (
        /\d+(?:\.\d+)?\s*%\s+of\s+(?:(?:[A-Za-z/-]+\s+){0,2})?(?:male|men|boys|female|women|girls)\b/i.test(
          wideCtx,
        ) ||
        /\b(?:in|for|among|with|to|than|compared\s+to|whereas\s+in)\s+(?:the\s+)?(?:(?:[A-Za-z/-]+\s+){0,2})?(?:male|men|boys|female|women|girls)(?:['’]s)?\b/i.test(
          wideCtx,
        ) ||
        /\b(?:higher|lower|greater|more|less)\s+(?:in|among|proportion\s+of)\s+(?:(?:[A-Za-z/-]+\s+){0,2})?(?:male|men|boys|female|women|girls)\b/i.test(
          wideCtx,
        ) ||
        /\b(?:survival|mortality|prevalence|incidence|compliance|disability|gender\s+gap|chi[- ]?square|χ²|class\s+\d|cluster\s+\d|profile\s+\d|trajectory\s+group|partners?|partnerships?|attracted|attractions?|sexual\s+behaviors?|majority\s+of|half\s+of|diagnosis\s+of|history\s+of|reported\s+(?:having|being))\b/i.test(
          wideCtx,
        ) ||
        /\b(?:male|men|boys|female|women|girls)\s+\d+(?:\.\d+)?\s*%\s+(?:within|with|had|were|showed|met|achieved|reported)\b/i.test(
          wideCtx,
        ) ||
        (/\(\s*\d+(?:\.\d+)?\s*%\s*\)\s*(?:were\s+)?(?:(?:presumed|assigned)\s+)?(?:male|men|boys|female|women|girls)\b/i.test(
          wideCtx,
        ) &&
          !/^\d/.test(matchText))
      ) {
        continue;
      }
      const hasMale = /\b(?:male|men|boys)\b/i.test(matchText);
      const hasFemale = /\b(?:female|women|girls)\b/i.test(matchText);
      if (!hasMale || !hasFemale) continue;
      const a = Number(aRaw);
      const b = Number(bRaw);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      const total = a + b;
      if (
        total > 102.5 &&
        total <= 200 &&
        !/\b(?:arm|group|cohort|respectively|vs\.?|versus|department|departments|specialty|specialties|ward|clinic|center|centre|hospital|subgroup)\b/i.test(
          matchText,
        ) &&
        !/\d\s*[–—-]\s*\d+(?:\.\d+)?\s*%/.test(matchText) &&
        !/\)\s*(?:,|;|and)\s+[A-Z]/.test(matchText)
      ) {
        const key = `sexpct:${aRaw}:${bRaw}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({
          id: `logic-pctsum-${findings.length + 1}`,
          detector: "percentage_sum_overflow",
          label: "Mutually exclusive sex percentages sum above 100%",
          severity: "HIGH",
          excerpt: snippetAt(text, m.index ?? 0, matchText.length),
          reported: `${aRaw}% + ${bRaw}% = ${total.toFixed(1)}%`,
          expected: "≤ 100% (within rounding)",
          explanation: `Reported male and female proportions sum to ${total.toFixed(1)}%, exceeding 100% beyond rounding tolerance.`,
          assumption:
            "Check whether the two percentages come from two separate study arms rather than one cohort.",
        });
      }
    }
  }

  return findings;
}

function scanTemporalContradictions(text: string): LogicFinding[] {
  const findings: LogicFinding[] = [];
  const seen = new Set<string>();
  const rangeRe =
    /\b(?:between|from)\s+((?:19|20)\d{2})\s+(?:and|to|through|-|–)\s+((?:19|20)\d{2})\b/gi;
  for (const m of text.matchAll(rangeRe)) {
    const y1Raw = m[1];
    const y2Raw = m[2];
    if (!y1Raw || !y2Raw) continue;
    const y1 = Number(y1Raw);
    const y2 = Number(y2Raw);
    if (y1 > y2) {
      const idx = m.index ?? 0;
      const afterRange = text.slice(idx + m[0].length, Math.min(text.length, idx + m[0].length + 14));
      if (/^\s*[–—-]\s*(?:19|20)\d{2}/.test(afterRange)) continue;
      const ctx = text.slice(Math.max(0, idx - 160), Math.min(text.length, idx + m[0].length + 65));
      if (
        /\b(?:differen\w*|chang\w*|anomal\w*|compar\w*|contrast\w*|ratio|reduct\w*|decreas\w*|increas\w*|shift|minus|subtract\w*|versus|vs\.?|relative\s+to|project\w*|scenario|baseline|sediment\s+core|core\s+depth|upper\s+\d+\s*cm|migration\s+of\s+samples)\b/i.test(
          ctx,
        )
      ) {
        continue;
      }
      const key = `yr:${y1}:${y2}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: `logic-yr-${findings.length + 1}`,
        detector: "temporal_contradiction",
        label: "Reversed study date range",
        severity: "MEDIUM",
        excerpt: snippetAt(text, m.index ?? 0, m[0].length),
        reported: `${y1} to ${y2}`,
        expected: "Start year ≤ end year",
        explanation: `Date range runs backward from ${y1} to ${y2}, indicating a typo or copy-paste error in study timeline reporting.`,
        assumption:
          "Verify whether the range intentionally lists a reverse-chronological decrease rather than a calendar interval.",
      });
    }
  }
  return findings;
}

function scanThresholdContradictions(text: string): LogicFinding[] {
  const findings: LogicFinding[] = [];
  const fdrRe = /\bFDR\s*(?:<=|≤|<|=|cutoff\s+of|threshold\s+of)\s*(0?\.\d+)/gi;

  const scopeGroups: Array<{
    name: string;
    cue: RegExp;
    values: Map<string, { val: number; snippet: string }>;
  }> = [
    {
      name: "differential expression / exonic region",
      cue: /\b(?:differential(?:ly)?\s+express(?:ed|ion)|exonic\s+region|control\s+comparisons?|knockout|mutant)\b/i,
      values: new Map(),
    },
    {
      name: "graphical Gaussian network (GGN)",
      cue: /\b(?:ggn|graphical\s+gaussian|partial[- ]correlation\s+network)\b/i,
      values: new Map(),
    },
  ];

  const sentences = text.split(/(?<=[.!?])\s+|\n+/);
  for (const sent of sentences) {
    if (/\b(?:respectively|sensitivity|stringent|relaxed|ranging\s+from)\b/i.test(sent)) {
      continue;
    }
    for (const m of sent.matchAll(fdrRe)) {
      const raw = m[1];
      if (!raw) continue;
      const val = Number(raw);
      if (!Number.isFinite(val) || val <= 0 || val >= 1) continue;
      for (const grp of scopeGroups) {
        if (!grp.cue.test(sent)) continue;
        const normKey = val.toFixed(4);
        if (!grp.values.has(normKey)) {
          grp.values.set(normKey, {
            val,
            snippet: sent.replace(/\s+/g, " ").trim().slice(0, 110),
          });
        }
      }
    }
  }

  for (const grp of scopeGroups) {
    if (grp.values.size < 2) continue;
    const entries = [...grp.values.values()].toSorted((a, b) => a.val - b.val);
    const low = entries[0];
    const high = entries[entries.length - 1];
    if (!low || !high || high.val / low.val < 1.5) continue;
    findings.push({
      id: `logic-fdr-${findings.length + 1}`,
      detector: "threshold_contradiction",
      label: `Conflicting FDR cutoffs reported for ${grp.name}`,
      severity: "MEDIUM",
      excerpt: `${low.snippet} … vs … ${high.snippet}`.slice(0, 220),
      reported: `FDR ≤ ${low.val} and FDR ≤ ${high.val}`,
      expected: "Single consistent FDR threshold for the same analysis",
      explanation: `Two different FDR cutoffs (${low.val} vs ${high.val}) are reported for the same ${grp.name} analysis across the manuscript, suggesting an internal Methods/Results discrepancy.`,
      assumption:
        "Verify whether the two thresholds refer to distinct subsets or secondary sensitivity analyses rather than the same reported gene list.",
    });
  }

  const pPctRe =
    /(?:^|[\s(,;])(p(?:\s*[- ]?\s*value)?\s*(?:<=|≤|<)\s*(0\.0[15])\s*%)/gi;
  const pPctSigCueRe =
    /\b(?:significan(?:t|ce)|level|threshold|cutoff|alpha|α|correlat(?:ion|ed)|regression|stippl|hatch|shad(?:ed|ing)|test|anova|wilcoxon|mann[- ]whitney|t[- ]test|chi[- ]?square|p[- ]?value|confidence|bold(?:ed)?|asterisk|star)\b/i;
  const pPctNonStatRe =
    /\b(?:phosphorus|porosity|pressure|prevalence|proportion|probability\s+of\s+detection|percentile|concentration|mass\s+fraction|wt\s*%|mol\s*%|at\s*%|purity|impurity)\b/i;

  const pPctHits = new Map<
    string,
    { rawVal: string; firstExpr: string; firstSnippet: string; count: number }
  >();
  for (const m of text.matchAll(pPctRe)) {
    const rawExpr = m[1];
    const rawVal = m[2];
    if (!rawExpr || !rawVal) continue;
    const matchIdx = m.index ?? 0;
    const exprOffset = m[0].indexOf(rawExpr);
    const exprIdx = matchIdx + Math.max(0, exprOffset);
    const ctx = text.slice(
      Math.max(0, exprIdx - 100),
      Math.min(text.length, exprIdx + rawExpr.length + 100),
    );
    if (!pPctSigCueRe.test(ctx) || pPctNonStatRe.test(ctx)) continue;

    const existing = pPctHits.get(rawVal);
    if (existing) {
      existing.count += 1;
    } else {
      pPctHits.set(rawVal, {
        rawVal,
        firstExpr: rawExpr.replace(/\s+/g, " ").trim(),
        firstSnippet: snippetAt(text, exprIdx, rawExpr.length),
        count: 1,
      });
    }
  }

  for (const hit of pPctHits.values()) {
    const intendedAlpha = Number(hit.rawVal);
    const literalProb = intendedAlpha / 100;
    const intendedPct = Math.round(intendedAlpha * 100);
    const countSuffix = hit.count > 1 ? ` (${hit.count} occurrences)` : "";
    findings.push({
      id: `logic-p-pct-${findings.length + 1}`,
      detector: "threshold_contradiction",
      label: `Significance threshold combines decimal p-value with percent sign (${hit.firstExpr})`,
      severity: "MEDIUM",
      excerpt: hit.firstSnippet,
      reported: `${hit.firstExpr}${countSuffix}`,
      expected: `Check whether the planned threshold was ${hit.rawVal}% or ${intendedPct}%.`,
      explanation: `The threshold in "${hit.firstExpr}" is ${literalProb.toFixed(4)} as a probability. A threshold of ${hit.rawVal} without the percent sign equals ${intendedPct}%, which is 100 times larger. Compare the caption with the methods or analysis plan to see which threshold applies.`,
      assumption:
        "A deliberately chosen percentage can be valid. This check flags a possible unit mix-up.",
    });
  }

  // High-precision polarity contradiction: explicit "(at p < 0.05)" / "statistically significant"
  // claim paired in the same unnegated clause with a clearly non-significant bare p >= 0.10.
  const explicitSigClauseRe =
    /(?:\(\s*at\s+p\s*[<≤]\s*0?\.0[15]\s*\)|statistically\s+significant(?:ly)?(?:\s+(?:difference|effect|higher|lower|greater|better|worse|more|less|increase|decrease|improvement|reduction))?)((?:\.\d|[^.?!;\n]){0,180}?)(?:\b|\()p\s*=\s*(0?\.\d{2,4})(?!\d|\s*%)/gi;
  const polarityNegationOrExceptionRe =
    /\b(?:no|not|non[- ]?significan\w*|neither|nor|without|fail(?:ed|s|ing)?|did\s+not|was\s+not|were\s+not|didn['’]t|wasn['’]t|weren['’]t|however|whereas|while|although|though|but|unlike|except|ns|n\.s\.|trend|marginal(?:ly)?|borderline|respectively|versus|vs\.?|bonferroni|holm|sidak|šidák|fdr|equivalence|tost|non[- ]?inferiority|goodness[- ]of[- ]fit|shapiro|levene|hosmer|mauchly|box['’]s|bartlett|heterogeneity)\b/i;
  const seenPolarity = new Set<string>();
  for (const m of text.matchAll(explicitSigClauseRe)) {
    const between = m[1] ?? "";
    const pRaw = m[2];
    if (!pRaw) continue;
    const pVal = Number(pRaw);
    if (!Number.isFinite(pVal) || pVal < 0.1 || pVal >= 1) continue;
    const idx = m.index ?? 0;
    const preRaw = text.slice(Math.max(0, idx - 90), idx);
    const lastSentEnd = Math.max(
      preRaw.lastIndexOf("."),
      preRaw.lastIndexOf("?"),
      preRaw.lastIndexOf("!"),
      preRaw.lastIndexOf("\n\n"),
    );
    const preClause = lastSentEnd >= 0 ? preRaw.slice(lastSentEnd + 1) : preRaw;
    if (
      polarityNegationOrExceptionRe.test(between) ||
      /\b(?:no|not|non[- ]?significan\w*|neither|nor|without|fail(?:ed|s|ing)?|did\s+not|was\s+not|were\s+not|didn['’]t|wasn['’]t|weren['’]t|never|lack(?:ed|ing|s)?|absence\s+of|whether|if|unless|expect(?:ed|ing)?|predict(?:ed|ing)?)\b/i.test(
        preClause,
      )
    ) {
      continue;
    }
    const key = `pol:${pRaw}:${between.trim().slice(0, 30)}`;
    if (seenPolarity.has(key)) continue;
    seenPolarity.add(key);
    findings.push({
      id: `logic-sigpol-${findings.length + 1}`,
      detector: "threshold_contradiction",
      label: `Non-significant p = ${pRaw} reported under an explicit significance claim`,
      severity: "CRITICAL",
      excerpt: snippetAt(text, idx, m[0].length),
      reported: `p = ${pRaw} alongside explicit significance claim`,
      expected: "p < 0.05 for a statistically significant result",
      explanation: `The clause reports p = ${pRaw} (well above α = 0.05) directly under an explicit significance claim without negation, indicating a narrative/p-value polarity contradiction or transcription error.`,
      assumption: `Verify in the source PDF whether p = ${pRaw} belongs to a different comparison or reflects a dropped zero (e.g. 0.0178 → 0.178).`,
    });
  }

  return findings;
}

function scanIcDefinitionSlips(text: string): LogicFinding[] {
  const findings: LogicFinding[] = [];
  const caicAsAiccRe =
    /\bCAIC\s+is\s+(?:a\s+)?small[- ]sample\s+(?:version|correction|variant)\s+of\s+AIC\b/i;
  const m = text.match(caicAsAiccRe);
  if (m && m.index !== undefined) {
    findings.push({
      id: "logic-caic-aicc-1",
      detector: "ic_definition_slip",
      label: "CAIC misdefined as small-sample AIC (AICc)",
      severity: "MEDIUM",
      excerpt: snippetAt(text, m.index, m[0].length),
      reported: m[0],
      expected: "CAIC = -2lnL + k(ln N + 1) (Bozdogan 1987); AICc = AIC + 2k(k+1)/(N-k-1)",
      explanation:
        "Consistent AIC (Bozdogan's CAIC) adds a sample-size-growing penalty k(ln N + 1) for asymptotic consistency, whereas small-sample corrected AIC is AICc (Sugiura 1978; Hurvich & Tsai 1989). Defining CAIC as small-sample AIC conflates two distinct criteria.",
      assumption:
        "Check whether software output actually computed Bozdogan CAIC (e.g., SAS PROC CALIS) while Methods described AICc.",
    });
  }
  return findings;
}

function scanAttritionInflation(text: string): LogicFinding[] {
  const findings: LogicFinding[] = [];
  const seen = new Set<string>();
  const norm = text.replace(/[\u2009\u00a0\u202f]/g, " ");
  const attritionCue =
    /\b(?:attrition|drop[- ]?out|loss\s+to\s+follow[- ]?up|lost\s+to\s+follow[- ]?up|non[- ]?response|withdraw(?:al|n)?|incomplete\s+data)\b/i;
  if (!attritionCue.test(norm)) return findings;

  const planningCue =
    /\b(?:sample[- ]?size|power\s+analysis|g\*?power|minimum\s+(?:required\s+)?sample|target\s+sample|required\s+sample|calculat(?:ed|ing)\s+(?:a\s+)?(?:minimum\s+)?sample|necessary|needed|adjusted\s+to|final\s+target|enrolled\s+target|to\s+recruit|plan(?:ned|ning)\s+to)\b/i;
  const observedRetentionCue =
    /\b(?:retention\s+rates?|cumulative\s+attrition|from\s+t1\s+to\s+t\d|completed\s+all|simulation|stratified\s+random\s+sampling)\b/i;

  const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
  for (let i = 0; i < sentences.length; i++) {
    const sent = sentences[i] ?? "";
    if (!attritionCue.test(sent)) continue;
    const prevSent = i > 0 ? (sentences[i - 1] ?? "") : "";
    const nextSent = sentences[i + 1] ?? "";
    const chunk = [prevSent, sent, nextSent].filter(Boolean).join(" ").slice(0, 520);
    if (!planningCue.test(chunk) || observedRetentionCue.test(chunk)) continue;

    const rateMatch = chunk.match(
      /\b(\d{1,2}(?:\.\d+)?)\s*%\s*(?:expected\s+|anticipated\s+|estimated\s+)?(?:attrition|drop[- ]?out|loss\s+to\s+follow[- ]?up|lost\s+to\s+follow[- ]?up|non[- ]?response|withdraw(?:al)?)|\b(?:attrition|drop[- ]?out|loss\s+to\s+follow[- ]?up|non[- ]?response)(?:\s+rate)?\s+(?:of\s+)?(\d{1,2}(?:\.\d+)?)\s*%|\b(?:add(?:ing|ed)?|inflat(?:e|ed|ing)|increas(?:e|ed|ing))\s+(?:by\s+)?(\d{1,2}(?:\.\d+)?)\s*%/i,
    );
    const rateRaw = rateMatch?.[1] ?? rateMatch?.[2] ?? rateMatch?.[3];
    if (!rateRaw) continue;
    const ratePct = Number(rateRaw);
    if (!Number.isFinite(ratePct) || ratePct < 5 || ratePct > 50) continue;
    const r = ratePct / 100;

    const stripped = chunk
      .replace(/\[\s*\d+(?:\s*[,–—-]\s*\d+)*\s*\]/g, " ")
      .replace(/\b(?:literature|studies|difference|formula|model)\s*,?\s*(?:\d{1,3}\s+){1,4}\d{1,3}\b/gi, " ")
      .replace(/\)\s+\d{1,3}\s+(?:between|to|for|in|of|and|with)\b/gi, ") ")
      .replace(/\b\d+(?:\.\d+)?\s*[–—-]\s*\d+(?:\.\d+)?\b/g, " ")
      .replace(/\b\d+(?:\.\d+)?\s*%/g, " ")
      .replace(/\b\d+\s+(?:core\s+)?(?:nodes?|items?|parameters?|thresholds?|pairs?|classes?|clusters?|schools?|waves?|studies?|variables?)\b/gi, " ")
      .replace(/\b(?:19|20)\d{2}\b/g, " ");
    const intMatches = [...stripped.matchAll(/\b(\d{2,6})\b/g)]
      .map((m) => Number(m[1]))
      .filter((n) => Number.isInteger(n) && n >= 20 && n <= 100000);
    if (intMatches.length < 2) continue;

    let matchedChunk = false;
    for (let a = 0; a < intMatches.length && !matchedChunk; a++) {
      for (let b = a + 1; b < intMatches.length; b++) {
        const nTarget = intMatches[a];
        const nEnroll = intMatches[b];
        if (nTarget === undefined || nEnroll === undefined || nEnroll <= nTarget) continue;
        const wrongFormula = nTarget * (1 + r);
        if (Math.abs(nEnroll - wrongFormula) > Math.max(1.0, 0.008 * nTarget)) continue;

        const expectedCompleters = nEnroll * (1 - r);
        const shortfall = nTarget - expectedCompleters;
        const requiredEnroll = Math.ceil(nTarget / (1 - r));
        if (shortfall >= 1.0 && nEnroll < requiredEnroll) {
          if (intMatches.includes(requiredEnroll)) continue;
          const key = `attrition:${nTarget}:${rateRaw}:${nEnroll}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `logic-attrition-${findings.length + 1}`,
              detector: "attrition_inflation",
              label: "Sample-size attrition inflation multiplies by (1 + r) instead of dividing by (1 − r)",
              severity: "MEDIUM",
              excerpt: chunk.replace(/\s+/g, " ").trim().slice(0, 220),
              reported: `Target N = ${nTarget}, rate = ${rateRaw}%, enrolled N = ${nEnroll}`,
              expected: `N_enroll = ceil(${nTarget} / (1 − ${r.toFixed(2)})) = ${requiredEnroll} (enrolled ${nEnroll} yields only ${expectedCompleters.toFixed(1)} completers)`,
              explanation: `Multiplying target N = ${nTarget} by (1 + ${r.toFixed(2)}) gives ${nEnroll}, but losing ${rateRaw}% of ${nEnroll} leaves only ${nEnroll} × ${(1 - r).toFixed(2)} = ${expectedCompleters.toFixed(1)} completers (short by ${shortfall.toFixed(1)}). Retaining ${nTarget} completers under ${rateRaw}% attrition requires N_enroll = ceil(${nTarget} / ${(1 - r).toFixed(2)}) = ${requiredEnroll}.`,
              assumption:
                "Applies when the stated attrition percentage is a proportion of enrolled participants lost to follow-up rather than an additive over-recruitment margin.",
            });
          }
          matchedChunk = true;
          break;
        }
      }
    }
  }

  return findings;
}

function scanExcelOverflowCells(text: string): LogicFinding[] {
  const findings: LogicFinding[] = [];
  const seen = new Set<string>();
  const overflowRe = /(?:\d+(?:\.\d+)?|∞)[ \t]+(#{3,})[ \t]+(?:\d+(?:\.\d+)?|∞)/;
  const hashAsSigDoc =
    /#{1,4}\s*(?:p\s*[<≤]|vs\.?\b|versus\b|significant|compared\s+(?:to|with))/i.test(text);
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^#{1,6}\s/.test(line)) continue;
    const m = overflowRe.exec(line);
    if (!m?.[1]) continue;
    if (
      m[1].length === 3 &&
      (hashAsSigDoc ||
        (/±/.test(line) &&
          /(?:\*{1,4}|†|‡|\$)(?:\s|$)/.test(line) &&
          /±\s*\d+(?:\.\d+)?[ \t]+###\b/.test(line)))
    ) {
      continue;
    }
    const numericTokens = line.match(/-?\d+(?:\.\d+)?/g) ?? [];
    if (numericTokens.length < 3) continue;
    const key = line.slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `logic-excel-hash-${findings.length + 1}`,
      detector: "impossible_metric_bound",
      label: "Excel column-width overflow (####) in numeric table row",
      severity: "HIGH",
      excerpt: line.replace(/\s+/g, " ").slice(0, 220),
      reported: m[1],
      expected: "Formatted numeric value (untruncated column)",
      explanation: `Table row contains literal spreadsheet column-width overflow "${m[1]}" between numeric entries, indicating an unreported/truncated value exported directly from Excel.`,
      assumption:
        "Applies to numeric data rows where ###/#### replaces a formatted number rather than Markdown headings or footnote markers.",
    });
    if (findings.length >= 6) break;
  }
  return findings;
}

function scanNonzeroPrevalenceZeroMean(text: string): LogicFinding[] {
  const findings: LogicFinding[] = [];
  const seen = new Set<string>();
  const re =
    /\b([1-9]\d{0,3})\s*\/\s*([1-9]\d{0,3})\s*\(\s*0(?:\.0+)?\s*(?:±|\+\/-)\s*0(?:\.0+)?\s*\)/g;
  const posMetricCtx =
    /\b(?:viremi\w*|viral\s+load|titer|titre|copies|cfu|pfu|log\s*10|genomic\s+equivalents?|shedding|concentration|load|pcv\d*|prrs\w*|elisa|pcr|positive|shedders?|lesion|score)\b/i;
  const signedCtx =
    /\b(?:change|diff(?:erence)?|delta|Δ|gain|loss|residual|z[- ]?score|log2\s*fc|fold[- ]change|bias|error)\b/i;
  for (const m of text.matchAll(re)) {
    const k = Number(m[1]);
    const n = Number(m[2]);
    if (!Number.isInteger(k) || !Number.isInteger(n) || k < 1 || n < 3 || k > n) {
      continue;
    }
    const idx = m.index ?? 0;
    const ctx = text.slice(Math.max(0, idx - 220), Math.min(text.length, idx + 220));
    if (!posMetricCtx.test(ctx) || signedCtx.test(ctx)) continue;
    const key = `${k}/${n}:${m[0]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `logic-pos-zeromean-${findings.length + 1}`,
      detector: "impossible_metric_bound",
      label: `Nonzero positive count (${k}/${n}) paired with 0.00 ± 0.0 mean`,
      severity: "CRITICAL",
      excerpt: m[0],
      reported: m[0],
      expected: `Positive mean and nonzero dispersion when ${k}/${n} samples are positive`,
      explanation: `Cell reports ${k} of ${n} positive samples (${((100 * k) / n).toFixed(1)}%) alongside an exact mean and SD/SE of 0.00 ± 0.0, which is impossible for a strictly positive-valued viral load, titer, or concentration.`,
      assumption:
        "Applies to non-negative measurements (viral load, titer, copies, concentration, score) where positive detections have strictly positive magnitude.",
    });
    if (findings.length >= 6) break;
  }
  return findings;
}

export function runLogicChecks(text: string): LogicFinding[] {
  if (!text || text.trim().length < 6) return [];
  return [
    ...scanImpossibleBounds(text),
    ...scanSampleSizeDrift(text),
    ...scanDuplicateNumericRows(text),
    ...scanPercentageSumOverflow(text),
    ...scanTemporalContradictions(text),
    ...scanThresholdContradictions(text),
    ...scanIcDefinitionSlips(text),
    ...scanAttritionInflation(text),
    ...scanExcelOverflowCells(text),
    ...scanNonzeroPrevalenceZeroMean(text),
  ];
}
