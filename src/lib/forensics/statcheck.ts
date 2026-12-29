export interface StatCheckFinding {
  id: string;
  rawMatch: string;
  testType: "t" | "F" | "r" | "chi2" | "z";
  statistic: number;
  df1: number;
  df2?: number | undefined;
  reportedOperator: "=" | "<" | ">" | "<=" | ">=";
  reportedP: number;
  reportedPlaces: number;
  computedP: number;
  isError: boolean;
  isDecisionError: boolean;
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
  explanation: string;
}

function logGamma(z: number): number {
  const g = 7;
  const p = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const shifted = z - 1;
  let x = p[0] ?? 0;
  for (let i = 1; i < g + 2; i++) {
    x += (p[i] ?? 0) / (shifted + i);
  }
  const t = shifted + g + 0.5;
  return (
    0.5 * Math.log(2 * Math.PI) +
    (shifted + 0.5) * Math.log(t) -
    t +
    Math.log(x)
  );
}

function betacf(a: number, b: number, x: number): number {
  const maxIter = 200;
  const eps = 3e-12;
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
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

function regularizedBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) -
      logGamma(a) -
      logGamma(b) +
      a * Math.log(x) +
      b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

function regularizedGammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  if (x < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 200; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 3e-12) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
    return Math.max(0, Math.min(1, 1 - p));
  }
  let b = x + 1 - a;
  let c = 1 / 1e-30;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-12) break;
  }
  const q = Math.exp(-x + a * Math.log(x) - logGamma(a)) * h;
  return Math.max(0, Math.min(1, q));
}

export function pFromT(t: number, df: number): number {
  if (df <= 0 || !Number.isFinite(t)) return NaN;
  const x = df / (df + t * t);
  return regularizedBeta(x, df / 2, 0.5);
}

export function pFromF(f: number, df1: number, df2: number): number {
  if (f < 0 || df1 <= 0 || df2 <= 0) return NaN;
  const x = df2 / (df2 + df1 * f);
  return regularizedBeta(x, df2 / 2, df1 / 2);
}

export function pFromR(r: number, df: number): number {
  if (Math.abs(r) >= 1 || df <= 0) return NaN;
  const t = (r * Math.sqrt(df)) / Math.sqrt(1 - r * r);
  return pFromT(t, df);
}

export function pFromChi2(chi2: number, df: number): number {
  if (chi2 < 0 || df <= 0) return NaN;
  return regularizedGammaQ(df / 2, chi2 / 2);
}

export function pFromZ(z: number): number {
  if (!Number.isFinite(z)) return NaN;
  return Math.abs(z) > 40 ? 0 : regularizedGammaQ(0.5, (z * z) / 2);
}

function normalizeOp(raw: string): "=" | "<" | ">" | "<=" | ">=" {
  const cleaned = raw.trim();
  if (cleaned === "≤" || cleaned === "<=") return "<=";
  if (cleaned === "≥" || cleaned === ">=") return ">=";
  if (cleaned === "<") return "<";
  if (cleaned === ">") return ">";
  return "=";
}

function statHalfStep(raw: string): number {
  const idx = raw.indexOf(".");
  const decimals = idx === -1 ? 0 : raw.length - idx - 1;
  return 0.5 * 10 ** -decimals;
}

function checkInconsistency(
  computedP: number,
  pMin: number,
  pMax: number,
  reportedP: number,
  op: "=" | "<" | ">" | "<=" | ">=",
  places: number,
): { isError: boolean; isDecisionError: boolean } {
  if (
    !Number.isFinite(computedP) ||
    !Number.isFinite(pMin) ||
    !Number.isFinite(pMax) ||
    !Number.isFinite(reportedP)
  ) {
    return { isError: false, isDecisionError: false };
  }
  const tolerance = 0.5 * 10 ** -places + 1e-7;
  const isError = op === "="
    ? reportedP + tolerance < pMin || reportedP - tolerance > pMax
    : op.startsWith("<")
      ? pMin > reportedP + 1e-7
      : pMax < reportedP - 1e-7;
  const claimedSignificant = op === "="
    ? reportedP + tolerance < 0.05
    : (op === "<" && reportedP <= 0.05) || (op === "<=" && reportedP < 0.05);
  const claimedNonSignificant = op === "="
    ? reportedP - tolerance >= 0.05
    : op.startsWith(">") && reportedP >= 0.05;
  const actuallySignificant = pMax + 1e-7 < 0.05;
  const actuallyNonSignificant = pMin - 1e-7 >= 0.05;
  const isDecisionError =
    isError &&
    ((claimedSignificant && actuallyNonSignificant) ||
      (claimedNonSignificant && actuallySignificant));
  return { isError, isDecisionError };
}

const SUPERSCRIPT_MAP: Record<string, string> = {
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
  "⁻": "-",
  "⁺": "+",
};

const P_EXP = String.raw`[ \u00a0\u2009\u202f]?(?:\^(?:[+-]?\d+|[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)|[⁻⁺+-]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+|[⁻⁺+-]\d+)`;
const P_END = String.raw`(?!\d|\.\d|[⁰¹²³⁴⁵⁶⁷⁸⁹]|\s*[%％])`;
const P_VALUE = String.raw`(?:(?:\d+(?:\.\d+)?|\.\d+)(?:e(?:[+-]?\d+|[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)|\s*×\s*10${P_EXP})${P_END}|10${P_EXP}${P_END}|0?\.\d+(?!\d|\s*[%％]|\.\d|\s*[×*x]\s*10|e[+-]?\d|e[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]))`;

function decodeSuperscript(raw: string): string {
  return raw.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]/g, (ch) => SUPERSCRIPT_MAP[ch] ?? ch);
}

function parseReportedP(raw: string): { value: number; places: number } | null {
  let mantissa = "1";
  let expStr = "0";

  const eMatch = raw.match(
    /^(\d+(?:\.\d+)?|\.\d+)e([+-]?\d+|[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)$/i,
  );
  if (eMatch && eMatch[1] !== undefined && eMatch[2] !== undefined) {
    mantissa = eMatch[1];
    expStr = decodeSuperscript(eMatch[2]);
  } else {
    const timesMatch = raw.match(
      /^(\d+(?:\.\d+)?|\.\d+)\s*×\s*10[ \u00a0\u2009\u202f]?(?:\^([+-]?\d+|[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)|([⁻⁺+-]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+|[⁻⁺+-]\d+))$/,
    );
    const timesExp = timesMatch?.[2] ?? timesMatch?.[3];
    if (timesMatch && timesMatch[1] !== undefined && timesExp !== undefined) {
      mantissa = timesMatch[1];
      expStr = decodeSuperscript(timesExp);
    } else {
      const powMatch = raw.match(
        /^10[ \u00a0\u2009\u202f]?(?:\^([+-]?\d+|[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)|([⁻⁺+-]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+|[⁻⁺+-]\d+))$/,
      );
      const powExp = powMatch?.[1] ?? powMatch?.[2];
      if (powExp !== undefined) {
        expStr = decodeSuperscript(powExp);
      } else if (/^0?\.\d+$/.test(raw)) {
        mantissa = raw;
      } else {
        return null;
      }
    }
  }

  const exp = parseInt(expStr, 10);
  if (!Number.isFinite(exp)) return null;
  const value = Number(`${mantissa}e${exp}`);
  if (!Number.isFinite(value)) return null;
  const dotIdx = mantissa.indexOf(".");
  const mantissaDecimals = dotIdx === -1 ? 0 : mantissa.length - dotIdx - 1;
  return { value, places: mantissaDecimals - exp };
}

export type StatisticReading = Omit<StatCheckFinding, "id" | "severity" | "explanation">;

const PERMUTATION_F_CUE =
  /\b(?:permanova|permdisp|adonis2?|anosim|amova|betadisper|pseudo[- ]?f|permut(?:ation|ational|ed)|distlm|db[- ]?rda|\brda\b|\bcca\b|canonical\s+correspondence|redundancy\s+analysis|capscale|procrustes\s+anova|rrpp|bray[- ]?curtis|jaccard|unifrac|s[øo]rensen|dissimilarity|multivariate\s+dispersion|beta\s+diversity|taxonomic\s+turnover|species\s+turnover|nestedness)\b/i;

const RM_SPHERICITY_F_CUE =
  /\b(?:repeated[- ]?measures?\s+anova|rm[- ]?anova|greenhouse[- ]?geisser|huynh[- ]?feldt|sphericity)\b/i;

const NON_NORMAL_Z_CUE =
  /\b(?:null\s+model|permut(?:ation|ational|ed)|nodf\b|rayleigh|standardized\s+effect\s+size|\bses\b|mantel|procrustes|rrpp|procD\.lm)\b/i;

const MULTI_TEST_ADJ_CUE =
  /\b(?:bonferroni|holm|benjamini|fdr|false\s+discovery|fwe[- ]?corrected|dunn'?s?\s+(?:post[- ]?hoc|test)|tukey|emmeans|pairwise|dunnett|games[- ]?howell|scheff[eé]|tamhane|sidak|šidák|adjusted\s+p|p[- ]?adj(?:usted)?|padj|p_?adj|corrected\s+p|post[- ]?hoc)\b/i;

const ONE_TAILED_CUE =
  /\b(?:one[- ]?(?:tail(?:ed)?|sided)|directional\s+(?:test|hypothesis)|1[- ]?tail(?:ed)?)\b/i;

const SPEARMAN_R_CUE =
  /\b(?:spearman(?:'s|’s)?|rank[- ]?order\s+correlat|rank\s+correlat|kendall(?:'s|’s)?|polyserial|polychoric|tetrachoric|bicor|biweight\s+midcorrelat|r_?s|rho)\b|ρ/i;

const EXACT_OR_PERM_CHI2_CUE =
  /\b(?:monte\s+carlo|permut(?:ation|ational|ed)|exact\s+test|fisher'?s?\s+exact|yates'?s?\s+continuity|simulated\s+p|bootstrap(?:ped)?\s+p)\b/i;

const NON_BIVARIATE_R2_PREFIX_RE =
  /\b(?:adj(?:usted)?\.?|pseudo[- ]?|mcfadden'?s?|nagelkerke'?s?|cox[- ]?snell|marginal|conditional|partial|semi[- ]?partial|squared\s+multiple|incremental|cross[- ]?validated|out[- ]?of[- ]?sample|change\s+in)\s*$/i;

const NON_BIVARIATE_R2_CTX_RE =
  /\b(?:multiple\s+(?:linear\s+)?regression|multivariable|multivariate|mixed[- ]?(?:effects?|model)|lmm\b|glmm\b|lmer\b|glmer\b|\bgam\b|\bglm\b|generalized\s+(?:linear|additive)|polynomial|quadratic|cubic|phylogenetic|pgls\b|spatial\s+autocorrelation|\bgls\b|predictors?|covariates?|adjusted\s+for|controlling\s+for|partial\s+r|marginal\s+r|conditional\s+r|pseudo[- ]?r|nagelkerke|mcfadden|cox[- ]?snell|permut(?:ation|ed)|mantel|adonis|permanova|redundancy\s+analysis|random\s+forest|cross[- ]?validat|structural\s+equation|\bsem\b|path\s+model|r²[_ ]?[mc]\b|r2[_ ]?[mc]\b)/i;

const MNI_COORD_PREFIX_RE =
  /\bx\s*=\s*-?\d+(?:\.\d+)?\s*[,;]\s*y\s*=\s*-?\d+(?:\.\d+)?\s*[,;]\s*$/i;

const NEG_F_PREFIX_BLOCK_RE =
  /(?:[Δ∆δ]|delta|change\s+in|diff(?:erence)?\s*(?:in|of)?|log\s*\d*|ln\s*|log10|log2|partial|∂|d\s*\/\s*d[a-z]|∇)\s*$/i;

const NEG_F_UNIT_BLOCK_RE =
  /^\s*(?:°|º|deg(?:rees?)?|fahrenheit|hz|khz|mhz|ghz|kj|j\b|kcal|cal|m\b|cm|mm|km|nm|µm|μm|n\b|kn|v\b|mv|kv|w\b|mw|kw|mol|mmol|µmol|μmol|g\b|kg|mg|pa|kpa|mpa|bar|atm|k\b|c\b|s\b|ms|min|hr|h\b|%|ppm|ppb|db|ev|mev|gev|tesla|t\b|a\b|ma|ohm|Ω|f\b|µf|pf|nf)/i;

function isIntegerBonferroniMultiple(
  reportedP: number,
  computedP: number,
  places: number,
): boolean {
  if (computedP <= 0 || reportedP <= computedP) return false;
  const ratio = reportedP / computedP;
  if (ratio < 1.8 || ratio > 30.5) return false;
  const k = Math.round(ratio);
  const tol = 0.5 * 10 ** -places + 0.004;
  return Math.abs(reportedP - Math.min(1, k * computedP)) <= tol;
}

const STAT_SIGNED_NUM = String.raw`-?(?:\d+(?:\.\d+)?|\.\d+)`;
const STAT_UNSIGNED_NUM = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`;
const STAT_P_FAST_RE = /p\s*[=<>≤≥]/i;
const STAT_DASH_RE = /[−–\u2010\u2011\u2012\ufe63\uff0d]/;
const STAT_T_CUE_RE = /\bt\s*[[(]/i;
const STAT_F_CUE_RE = /\bF\s*[[(]/i;
const STAT_R_CUE_RE = /\br\s*[[(]/i;
const STAT_CHI_CUE_RE = /χ|chi/i;
const STAT_Z_CUE_RE = /\bz\s*=/i;
const STAT_DF_CUE_RE = /d\.?f\.?\s*=/i;
const STAT_R2_CUE_RE = /R\s*(?:2|²)\s*=/i;
const STAT_T_REGEX = new RegExp(
  String.raw`\bt\s*[\[(]\s*(\d+(?:\.\d+)?)\s*[\])]\s*=\s*\[?\s*(${STAT_SIGNED_NUM})\s*\]?\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(${P_VALUE})`,
  "gi",
);
const STAT_F_REGEX = new RegExp(
  String.raw`\bF\s*[\[(]\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*[\])]\s*=\s*\[?\s*(${STAT_UNSIGNED_NUM})\s*\]?\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(${P_VALUE})`,
  "gi",
);
const STAT_R_REGEX = new RegExp(
  String.raw`\br\s*[\[(]\s*(\d+)\s*[\])]\s*=\s*(-?0?\.\d+)\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(${P_VALUE})`,
  "gi",
);
const STAT_CHI_REGEX = new RegExp(
  String.raw`(?:χ2|χ²|chi2|chi-square)\s*[\[(]\s*(\d+)\s*(?:,\s*N\s*=\s*\d+)?\s*[\])]\s*=\s*(${STAT_UNSIGNED_NUM})\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(${P_VALUE})`,
  "gi",
);
const STAT_Z_REGEX = new RegExp(
  String.raw`\bz\s*=\s*(${STAT_SIGNED_NUM})\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(${P_VALUE})`,
  "gi",
);
const STAT_NON_APA_T_REGEX = new RegExp(
  String.raw`(?:\bt\s*=\s*(${STAT_SIGNED_NUM})\s*[,;]\s*d\.?f\.?\s*=\s*(\d+(?:\.\d+)?)|\bd\.?f\.?\s*=\s*(\d+(?:\.\d+)?)\s*[,;]\s*t\s*=\s*(${STAT_SIGNED_NUM}))\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(${P_VALUE})`,
  "gi",
);
const STAT_NON_APA_F_REGEX = new RegExp(
  String.raw`\bF\s*=\s*(${STAT_UNSIGNED_NUM})\s*[,;]\s*d\.?f\.?\s*=\s*(\d+(?:\.\d+)?)\s*[,;/]\s*(\d+(?:\.\d+)?)\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(${P_VALUE})`,
  "gi",
);
const STAT_ONE_DF_F_REGEX = new RegExp(
  String.raw`\bF\s*=\s*\[?\s*(${STAT_UNSIGNED_NUM})\s*\]?\s*[,;]\s*d\.?f\.?\s*=\s*(\d+)(?!\s*[,;/]\s*\d)\s*[,;]\s*p\s*(=|<|<=|≤)\s*(${P_VALUE})`,
  "gi",
);
const STAT_NON_APA_CHI_REGEX = new RegExp(
  String.raw`(?:(?:χ2|χ²|chi2|chi-square|chi-squared)\s*=\s*(${STAT_UNSIGNED_NUM})\s*[,;]\s*d\.?f\.?\s*=\s*(\d+)|\bd\.?f\.?\s*=\s*(\d+)\s*[,;]\s*(?:χ2|χ²|chi2|chi-square|chi-squared)\s*=\s*(${STAT_UNSIGNED_NUM}))(?:\s*[,;]\s*N\s*=\s*\d+)?\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(${P_VALUE})`,
  "gi",
);
const STAT_BIVARIATE_R2_REGEX = new RegExp(
  String.raw`(?<![A-Za-z_])R\s*(?:2|²)\s*=\s*(0?\.\d+)\s*[,;]\s*(?:n\s*=\s*(\d+)\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(${P_VALUE})|p\s*(=|<|>|<=|>=|≤|≥)\s*(${P_VALUE})\s*[,;]\s*n\s*=\s*(\d+))`,
  "gi",
);

function normalizeLatexStatDelimiters(text: string): string {
  let out = text;
  if (out.includes("\\")) {
    out = out
      .replace(/\\[()[\],;:!]/g, "  ")
      .replace(/\\chi\^\{2\}/g, "chi2    ")
      .replace(/\\chi\^2/g, "chi2  ")
      .replace(/\\leq(?![a-zA-Z])/g, "<=  ")
      .replace(/\\le(?![a-zA-Z])/g, "<= ")
      .replace(/\\geq(?![a-zA-Z])/g, ">=  ")
      .replace(/\\ge(?![a-zA-Z])/g, ">= ");
  }
  if (out.includes("~")) out = out.replace(/~/g, " ");
  if (out.includes("$")) {
    out = out.replace(/(?<!\\)\$([^$\n]{1,120})(?<!\\)\$/g, (full, inner: string) => {
      if (/[=<>^_\\]|[tFrzp]\s*\(|^\s*(?:[tFrzp]|chi2)\s*$/i.test(inner)) {
        return ` ${inner} `;
      }
      return full;
    });
  }
  return out;
}

const RANK_ROBUST_ANOVA_CUE =
  /\b(?:rank[- ]?based\s+robust\s+anova|robust\s+anova|aligned\s+rank\s+transform|art\s+anova|wrs2|rfit|yuen['’]?s?\s+test|trimmed\s+means?|permutation\s+t[- ]?test)\b/i;

function isLikelySampleSizeInParensR(
  normalized: string,
  matchIndex: number,
  df: number,
  statRaw: string,
  stat: number,
  op: "=" | "<" | ">" | "<=" | ">=",
  repP: number,
  places: number,
  isDecisionError: boolean,
): boolean {
  if (isDecisionError || df < 5) return false;
  const dfAlt = df - 2;
  const compAlt = pFromR(stat, dfAlt);
  const half = statHalfStep(statRaw);
  const absStat = Math.abs(stat);
  const pMinAlt = absStat + half >= 1 ? 0 : pFromR(absStat + half, dfAlt);
  const pMaxAlt = pFromR(Math.max(0, absStat - half), dfAlt);
  if (![compAlt, pMinAlt, pMaxAlt].every(Number.isFinite)) return false;
  const altCheck = checkInconsistency(compAlt, pMinAlt, pMaxAlt, repP, op, places);
  if (altCheck.isError) return false;
  const wideCtx = normalized.slice(
    Math.max(0, matchIndex - 2500),
    Math.min(normalized.length, matchIndex + 600),
  );
  const nRe = new RegExp(
    String.raw`(?:\b[Nn]\s*=\s*${df}\b|\b${df}\s+(?:participants?|students?|subjects?|patients?|individuals?|learners?|respondents?|cases?|samples?)\b)`,
    "i",
  );
  return nRe.test(wideCtx);
}

export function runStatCheckSummary(
  text: string,
  visit?: (reading: StatisticReading, position: number) => void,
): {
  checked: number;
  consistent: number;
  findings: StatCheckFinding[];
} {
  const findings: StatCheckFinding[] = [];
  const seen = new Set<string>();
  const latexNorm =
    text.includes("\\") || text.includes("~") || text.includes("$")
      ? normalizeLatexStatDelimiters(text)
      : text;
  const normalized = STAT_DASH_RE.test(latexNorm)
    ? latexNorm
        .replace(/−/g, "-")
        .replace(/–/g, "-")
        .replace(/(?<![\p{L}\d])[\u2010\u2011\u2012\ufe63\uff0d](?=\.?\d)/gu, "-")
        .replace(/(?<=[eE])[\u2010\u2011\u2012\ufe63\uff0d](?=\d)/g, "-")
        .replace(/(?<=10\s*)[\u2010\u2011\u2012\ufe63\uff0d](?=\d)/g, "-")
    : latexNorm;
  if (!STAT_P_FAST_RE.test(normalized)) {
    return { checked: 0, consistent: 0, findings };
  }
  const hasDf = STAT_DF_CUE_RE.test(normalized);
  const hasChi = STAT_CHI_CUE_RE.test(normalized);

  if (STAT_T_CUE_RE.test(normalized)) for (const m of normalized.matchAll(STAT_T_REGEX)) {
    const dfRaw = m[1];
    const statRaw = m[2];
    const opRaw = m[3];
    const repPRaw = m[4];
    if (
      dfRaw === undefined ||
      statRaw === undefined ||
      opRaw === undefined ||
      repPRaw === undefined
    ) {
      continue;
    }
    const df = parseFloat(dfRaw);
    const stat = parseFloat(statRaw);
    const op = normalizeOp(opRaw);
    const parsedP = parseReportedP(repPRaw);
    if (!parsedP) continue;
    const { value: repP, places } = parsedP;
    const key = `t:${df}:${statRaw}:${op}:${repP}:${places}`;
    if (df <= 0 || !Number.isFinite(df) || repP > 1) continue;
    const tCtx = normalized.slice(
      Math.max(0, m.index - 220),
      Math.min(normalized.length, m.index + m[0].length + 180),
    );
    const compP = pFromT(stat, df);
    const half = statHalfStep(statRaw);
    const absStat = Math.abs(stat);
    const pMin = pFromT(absStat + half, df);
    const pMax = pFromT(Math.max(0, absStat - half), df);
    if (![compP, pMin, pMax].every(Number.isFinite)) continue;
    if (RANK_ROBUST_ANOVA_CUE.test(tCtx)) {
      continue;
    }
    if ((op === "=" || op === ">" || op === ">=") && repP > compP && MULTI_TEST_ADJ_CUE.test(tCtx)) {
      continue;
    }
    if (ONE_TAILED_CUE.test(tCtx)) {
      const oneTail = checkInconsistency(
        compP / 2,
        pMin / 2,
        pMax / 2,
        repP,
        op,
        places,
      );
      if (!oneTail.isError) continue;
    }
    const { isError, isDecisionError } = checkInconsistency(
      compP,
      pMin,
      pMax,
      repP,
      op,
      places,
    );
    const reading: StatisticReading = {
      rawMatch: text.slice(m.index, m.index + m[0].length),
      testType: "t",
      statistic: stat,
      df1: df,
      reportedOperator: op,
      reportedP: repP,
      reportedPlaces: places,
      computedP: compP,
      isError,
      isDecisionError,
    };
    visit?.(reading, m.index);
    if (seen.has(key)) continue;
    seen.add(key);
    if (isError) {
      findings.push({
        id: `statcheck-${findings.length + 1}`,
        ...reading,
        severity: isDecisionError ? "CRITICAL" : "HIGH",
        explanation: isDecisionError
          ? `Decision error: paper reports p ${op} ${repP} but t(${df}) = ${stat} yields two-tailed p = ${compP.toPrecision(6)} (crosses α = 0.05).`
          : `Reported p ${op} ${repP} diverges from recomputed two-tailed p = ${compP.toPrecision(6)} for t(${df}) = ${stat}.`,
      });
    }
  }

  if (STAT_F_CUE_RE.test(normalized)) for (const m of normalized.matchAll(STAT_F_REGEX)) {
    const df1Raw = m[1];
    const df2Raw = m[2];
    const statRaw = m[3];
    const opRaw = m[4];
    const repPRaw = m[5];
    if (
      df1Raw === undefined ||
      df2Raw === undefined ||
      statRaw === undefined ||
      opRaw === undefined ||
      repPRaw === undefined
    ) {
      continue;
    }
    const df1 = parseFloat(df1Raw);
    const df2 = parseFloat(df2Raw);
    const stat = parseFloat(statRaw);
    const op = normalizeOp(opRaw);
    const parsedP = parseReportedP(repPRaw);
    if (!parsedP) continue;
    const { value: repP, places } = parsedP;
    const key = `F:${df1}:${df2}:${statRaw}:${op}:${repP}:${places}`;
    if (df1 <= 0 || df2 <= 0 || !Number.isFinite(df1 + df2) || repP > 1) continue;
    const fCtx = normalized.slice(
      Math.max(0, m.index - 340),
      Math.min(normalized.length, m.index + m[0].length + 180),
    );
    if (PERMUTATION_F_CUE.test(fCtx)) continue;
    const compP = pFromF(stat, df1, df2);
    const half = statHalfStep(statRaw);
    const pMin = pFromF(stat + half, df1, df2);
    const pMax = pFromF(Math.max(0, stat - half), df1, df2);
    if (![compP, pMin, pMax].every(Number.isFinite)) continue;
    if (
      df1 > 1 &&
      op === "=" &&
      RM_SPHERICITY_F_CUE.test(fCtx) &&
      repP >= pMin - 0.5 * 10 ** -places - 1e-7
    ) {
      const pGgMax = pFromF(Math.max(0, stat - half), 1, Math.max(1, df2 / df1));
      if (Number.isFinite(pGgMax) && repP <= pGgMax + 0.5 * 10 ** -places + 0.01) {
        continue;
      }
    }
    const { isError, isDecisionError } = checkInconsistency(
      compP,
      pMin,
      pMax,
      repP,
      op,
      places,
    );
    const reading: StatisticReading = {
      rawMatch: text.slice(m.index, m.index + m[0].length),
      testType: "F",
      statistic: stat,
      df1,
      df2,
      reportedOperator: op,
      reportedP: repP,
      reportedPlaces: places,
      computedP: compP,
      isError,
      isDecisionError,
    };
    visit?.(reading, m.index);
    if (seen.has(key)) continue;
    seen.add(key);
    if (isError) {
      findings.push({
        id: `statcheck-${findings.length + 1}`,
        ...reading,
        severity: isDecisionError ? "CRITICAL" : "HIGH",
        explanation: isDecisionError
          ? `Decision error: paper reports p ${op} ${repP} but F(${df1}, ${df2}) = ${stat} yields p = ${compP.toPrecision(6)} (crosses α = 0.05).`
          : `Reported p ${op} ${repP} diverges from recomputed p = ${compP.toPrecision(6)} for F(${df1}, ${df2}) = ${stat}.`,
      });
    }
  }

  const negFRegex = new RegExp(
    String.raw`(?<![A-Za-z0-9_Δ∆δ])F(?:\s*[\[(]\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*[\])]|_\{?\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\}?|(\d{1,3})\s*,\s*(\d{1,5}))\s*=\s*\[?\s*(-\s*(?:\d+(?:\.\d+)?|\.\d+))\s*\]?(?:\s*[,;]\s*[pP]\s*(=|<|>|<=|>=|≤|≥)\s*(${P_VALUE}))?`,
    "g",
  );
  for (const m of normalized.matchAll(negFRegex)) {
    const df1Raw = m[1] ?? m[3] ?? m[5];
    const df2Raw = m[2] ?? m[4] ?? m[6];
    const rawStatToken = m[7];
    const statRaw = rawStatToken?.replace(/\s+/g, "");
    const opRaw = m[8];
    const repPRaw = m[9];
    if (
      df1Raw === undefined ||
      df2Raw === undefined ||
      rawStatToken === undefined ||
      statRaw === undefined
    ) {
      continue;
    }
    const df1 = parseFloat(df1Raw);
    const df2 = parseFloat(df2Raw);
    const stat = parseFloat(statRaw);
    if (
      !Number.isFinite(df1) ||
      !Number.isFinite(df2) ||
      !Number.isFinite(stat) ||
      df1 < 1 ||
      df1 > 500 ||
      df2 < 1 ||
      df2 > 100_000 ||
      stat >= -1e-9
    ) {
      continue;
    }
    const idx = m.index ?? 0;
    const pre = normalized.slice(Math.max(0, idx - 30), idx);
    if (NEG_F_PREFIX_BLOCK_RE.test(pre)) continue;
    const statEnd = idx + m[0].length;
    const tokenOffset = m[0].indexOf(rawStatToken);
    const postRaw =
      opRaw !== undefined && tokenOffset >= 0
        ? normalized.slice(idx + tokenOffset + rawStatToken.length, statEnd)
        : normalized.slice(statEnd, statEnd + 24);
    if (NEG_F_UNIT_BLOCK_RE.test(postRaw)) continue;
    const parsedP = repPRaw !== undefined ? parseReportedP(repPRaw) : null;
    if (repPRaw !== undefined && parsedP && parsedP.value > 1) continue;
    const op = opRaw !== undefined ? normalizeOp(opRaw) : "=";
    const repP = parsedP ? parsedP.value : 1;
    const places = parsedP ? parsedP.places : 0;
    const key = `negF:${df1}:${df2}:${statRaw}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const isDecisionError =
      parsedP !== null &&
      ((op === "=" && repP < 0.05) ||
        (op === "<" && repP <= 0.05) ||
        (op === "<=" && repP < 0.05));
    findings.push({
      id: `statcheck-${findings.length + 1}`,
      rawMatch: text.slice(idx, idx + m[0].length),
      testType: "F",
      statistic: stat,
      df1,
      df2,
      reportedOperator: op,
      reportedP: repP,
      reportedPlaces: places,
      computedP: 1,
      isError: true,
      isDecisionError,
      severity: "CRITICAL",
      explanation: `Mathematically impossible negative F-statistic: F(${df1}, ${df2}) = ${stat}. Because F = MS_between / MS_within is a ratio of non-negative mean squares, F ≥ 0 always (this typically indicates a t- or z-statistic mislabeled as F, or a sign error).`,
    });
  }

  if (STAT_R_CUE_RE.test(normalized)) for (const m of normalized.matchAll(STAT_R_REGEX)) {
    const dfRaw = m[1];
    const statRaw = m[2];
    const opRaw = m[3];
    const repPRaw = m[4];
    if (
      dfRaw === undefined ||
      statRaw === undefined ||
      opRaw === undefined ||
      repPRaw === undefined
    ) {
      continue;
    }
    const df = parseInt(dfRaw, 10);
    const stat = parseFloat(statRaw);
    const op = normalizeOp(opRaw);
    const parsedP = parseReportedP(repPRaw);
    if (!parsedP) continue;
    const { value: repP, places } = parsedP;
    const key = `r:${df}:${statRaw}:${op}:${repP}:${places}`;
    if (df <= 0 || !Number.isFinite(df) || repP > 1 || Math.abs(stat) >= 1) continue;
    const rCtx = normalized.slice(
      Math.max(0, m.index - 220),
      Math.min(normalized.length, m.index + m[0].length + 180),
    );
    const compP = pFromR(stat, df);
    const half = statHalfStep(statRaw);
    const absStat = Math.abs(stat);
    const pMin = absStat + half >= 1 ? 0 : pFromR(absStat + half, df);
    const pMax = pFromR(Math.max(0, absStat - half), df);
    if (![compP, pMin, pMax].every(Number.isFinite)) continue;
    if ((op === "=" || op === ">" || op === ">=") && repP > compP && MULTI_TEST_ADJ_CUE.test(rCtx)) {
      continue;
    }
    if (ONE_TAILED_CUE.test(rCtx)) {
      const oneTail = checkInconsistency(
        compP / 2,
        pMin / 2,
        pMax / 2,
        repP,
        op,
        places,
      );
      if (!oneTail.isError) continue;
    }
    const { isError, isDecisionError } = checkInconsistency(
      compP,
      pMin,
      pMax,
      repP,
      op,
      places,
    );
    if (isError && SPEARMAN_R_CUE.test(rCtx)) {
      continue;
    }
    if (
      isError &&
      isLikelySampleSizeInParensR(
        normalized,
        m.index,
        df,
        statRaw,
        stat,
        op,
        repP,
        places,
        isDecisionError,
      )
    ) {
      continue;
    }
    const reading: StatisticReading = {
      rawMatch: text.slice(m.index, m.index + m[0].length),
      testType: "r",
      statistic: stat,
      df1: df,
      reportedOperator: op,
      reportedP: repP,
      reportedPlaces: places,
      computedP: compP,
      isError,
      isDecisionError,
    };
    visit?.(reading, m.index);
    if (seen.has(key)) continue;
    seen.add(key);
    if (isError) {
      findings.push({
        id: `statcheck-${findings.length + 1}`,
        ...reading,
        severity: isDecisionError ? "CRITICAL" : "HIGH",
        explanation: `Reported p ${op} ${repP} contradicts r(${df}) = ${stat}, which yields two-tailed p = ${compP.toPrecision(6)}.`,
      });
    }
  }

  if (hasChi) for (const m of normalized.matchAll(STAT_CHI_REGEX)) {
    const dfRaw = m[1];
    const statRaw = m[2];
    const opRaw = m[3];
    const repPRaw = m[4];
    if (
      dfRaw === undefined ||
      statRaw === undefined ||
      opRaw === undefined ||
      repPRaw === undefined
    ) {
      continue;
    }
    const df = parseInt(dfRaw, 10);
    const stat = parseFloat(statRaw);
    const op = normalizeOp(opRaw);
    const parsedP = parseReportedP(repPRaw);
    if (!parsedP) continue;
    const { value: repP, places } = parsedP;
    const key = `chi2:${df}:${statRaw}:${op}:${repP}:${places}`;
    if (df <= 0 || !Number.isFinite(df) || repP > 1) continue;
    const compP = pFromChi2(stat, df);
    const half = statHalfStep(statRaw);
    const pMin = pFromChi2(stat + half, df);
    const pMax = pFromChi2(Math.max(0, stat - half), df);
    if (![compP, pMin, pMax].every(Number.isFinite)) continue;
    const { isError, isDecisionError } = checkInconsistency(
      compP,
      pMin,
      pMax,
      repP,
      op,
      places,
    );
    const reading: StatisticReading = {
      rawMatch: text.slice(m.index, m.index + m[0].length),
      testType: "chi2",
      statistic: stat,
      df1: df,
      reportedOperator: op,
      reportedP: repP,
      reportedPlaces: places,
      computedP: compP,
      isError,
      isDecisionError,
    };
    visit?.(reading, m.index);
    if (seen.has(key)) continue;
    seen.add(key);
    if (isError) {
      findings.push({
        id: `statcheck-${findings.length + 1}`,
        ...reading,
        severity: isDecisionError ? "CRITICAL" : "HIGH",
        explanation: `Reported p ${op} ${repP} contradicts χ²(${df}) = ${stat}, which yields p = ${compP.toPrecision(6)}.`,
      });
    }
  }

  if (STAT_Z_CUE_RE.test(normalized)) for (const m of normalized.matchAll(STAT_Z_REGEX)) {
    const statRaw = m[1];
    const opRaw = m[2];
    const repPRaw = m[3];
    if (
      statRaw === undefined ||
      opRaw === undefined ||
      repPRaw === undefined
    ) {
      continue;
    }
    const stat = parseFloat(statRaw);
    const op = normalizeOp(opRaw);
    const parsedP = parseReportedP(repPRaw);
    if (!parsedP) continue;
    const { value: repP, places } = parsedP;
    const key = `z:${statRaw}:${op}:${repP}:${places}`;
    if (!Number.isFinite(stat) || repP > 1) continue;
    const zPre = normalized.slice(Math.max(0, m.index - 60), m.index);
    if (MNI_COORD_PREFIX_RE.test(zPre)) continue;
    const zPost = normalized.slice(m.index + m[0].length, m.index + m[0].length + 30);
    if (/^\s*[,;]\s*R\s*(?:2|²)\s*=/i.test(zPost)) continue;
    const zCtx = normalized.slice(
      Math.max(0, m.index - 260),
      Math.min(normalized.length, m.index + m[0].length + 220),
    );
    if (NON_NORMAL_Z_CUE.test(zCtx)) continue;
    const compP = pFromZ(stat);
    const zWideCtx = normalized.slice(
      Math.max(0, m.index - 520),
      Math.min(normalized.length, m.index + m[0].length + 520),
    );
    if (
      op === "=" &&
      repP > compP &&
      (MULTI_TEST_ADJ_CUE.test(zCtx) ||
        (/\bp\s*=\s*1(?:\.0+)?\b/i.test(zWideCtx) && isIntegerBonferroniMultiple(repP, compP, places)))
    ) {
      continue;
    }
    const half = statHalfStep(statRaw);
    const absStat = Math.abs(stat);
    const pMin = pFromZ(absStat + half);
    const pMax = pFromZ(Math.max(0, absStat - half));
    if (![compP, pMin, pMax].every(Number.isFinite)) continue;
    const { isError, isDecisionError } = checkInconsistency(
      compP,
      pMin,
      pMax,
      repP,
      op,
      places,
    );
    const reading: StatisticReading = {
      rawMatch: text.slice(m.index, m.index + m[0].length),
      testType: "z",
      statistic: stat,
      df1: 0,
      reportedOperator: op,
      reportedP: repP,
      reportedPlaces: places,
      computedP: compP,
      isError,
      isDecisionError,
    };
    visit?.(reading, m.index);
    if (seen.has(key)) continue;
    seen.add(key);
    if (isError) {
      findings.push({
        id: `statcheck-${findings.length + 1}`,
        ...reading,
        severity: isDecisionError ? "CRITICAL" : "HIGH",
        explanation: `Reported p ${op} ${repP} contradicts z = ${stat}, which yields two-tailed p = ${compP.toPrecision(6)}.`,
      });
    }
  }

  if (hasDf) for (const m of normalized.matchAll(STAT_NON_APA_T_REGEX)) {
    const statRaw = m[1] ?? m[4];
    const dfRaw = m[2] ?? m[3];
    const opRaw = m[5];
    const repPRaw = m[6];
    if (
      dfRaw === undefined ||
      statRaw === undefined ||
      opRaw === undefined ||
      repPRaw === undefined
    ) {
      continue;
    }
    const df = parseFloat(dfRaw);
    const stat = parseFloat(statRaw);
    const op = normalizeOp(opRaw);
    const parsedP = parseReportedP(repPRaw);
    if (!parsedP) continue;
    const { value: repP, places } = parsedP;
    const key = `t:${df}:${statRaw}:${op}:${repP}:${places}`;
    if (df <= 0 || !Number.isFinite(df) || repP > 1) continue;
    const tCtx = normalized.slice(
      Math.max(0, m.index - 220),
      Math.min(normalized.length, m.index + m[0].length + 180),
    );
    const compP = pFromT(stat, df);
    const half = statHalfStep(statRaw);
    const absStat = Math.abs(stat);
    const pMin = pFromT(absStat + half, df);
    const pMax = pFromT(Math.max(0, absStat - half), df);
    if (![compP, pMin, pMax].every(Number.isFinite)) continue;
    if (op === "=" && repP > compP && MULTI_TEST_ADJ_CUE.test(tCtx)) continue;
    if (ONE_TAILED_CUE.test(tCtx)) {
      const oneTail = checkInconsistency(
        compP / 2,
        pMin / 2,
        pMax / 2,
        repP,
        op,
        places,
      );
      if (!oneTail.isError) continue;
    }
    const { isError, isDecisionError } = checkInconsistency(
      compP,
      pMin,
      pMax,
      repP,
      op,
      places,
    );
    const reading: StatisticReading = {
      rawMatch: text.slice(m.index, m.index + m[0].length),
      testType: "t",
      statistic: stat,
      df1: df,
      reportedOperator: op,
      reportedP: repP,
      reportedPlaces: places,
      computedP: compP,
      isError,
      isDecisionError,
    };
    visit?.(reading, m.index);
    if (seen.has(key)) continue;
    seen.add(key);
    if (isError) {
      findings.push({
        id: `statcheck-${findings.length + 1}`,
        ...reading,
        severity: isDecisionError ? "CRITICAL" : "HIGH",
        explanation: isDecisionError
          ? `Decision error: paper reports p ${op} ${repP} but t = ${stat} (df = ${df}) yields two-tailed p = ${compP.toPrecision(6)} (crosses α = 0.05).`
          : `Reported p ${op} ${repP} diverges from recomputed two-tailed p = ${compP.toPrecision(6)} for t = ${stat} (df = ${df}).`,
      });
    }
  }

  if (hasDf) for (const m of normalized.matchAll(STAT_NON_APA_F_REGEX)) {
    const statRaw = m[1];
    const df1Raw = m[2];
    const df2Raw = m[3];
    const opRaw = m[4];
    const repPRaw = m[5];
    if (
      df1Raw === undefined ||
      df2Raw === undefined ||
      statRaw === undefined ||
      opRaw === undefined ||
      repPRaw === undefined
    ) {
      continue;
    }
    const df1 = parseFloat(df1Raw);
    const df2 = parseFloat(df2Raw);
    const stat = parseFloat(statRaw);
    const op = normalizeOp(opRaw);
    const parsedP = parseReportedP(repPRaw);
    if (!parsedP) continue;
    const { value: repP, places } = parsedP;
    const key = `F:${df1}:${df2}:${statRaw}:${op}:${repP}:${places}`;
    if (df1 <= 0 || df2 <= 0 || !Number.isFinite(df1 + df2) || repP > 1) continue;
    const fCtx = normalized.slice(
      Math.max(0, m.index - 340),
      Math.min(normalized.length, m.index + m[0].length + 180),
    );
    if (PERMUTATION_F_CUE.test(fCtx)) continue;
    const compP = pFromF(stat, df1, df2);
    const half = statHalfStep(statRaw);
    const pMin = pFromF(stat + half, df1, df2);
    const pMax = pFromF(Math.max(0, stat - half), df1, df2);
    if (![compP, pMin, pMax].every(Number.isFinite)) continue;
    if (op === "=" && repP > compP && MULTI_TEST_ADJ_CUE.test(fCtx)) continue;
    if (
      df1 > 1 &&
      op === "=" &&
      RM_SPHERICITY_F_CUE.test(fCtx) &&
      repP >= pMin - 0.5 * 10 ** -places - 1e-7
    ) {
      const pGgMax = pFromF(Math.max(0, stat - half), 1, Math.max(1, df2 / df1));
      if (Number.isFinite(pGgMax) && repP <= pGgMax + 0.5 * 10 ** -places + 0.01) {
        continue;
      }
    }
    const { isError, isDecisionError } = checkInconsistency(
      compP,
      pMin,
      pMax,
      repP,
      op,
      places,
    );
    const reading: StatisticReading = {
      rawMatch: text.slice(m.index, m.index + m[0].length),
      testType: "F",
      statistic: stat,
      df1,
      df2,
      reportedOperator: op,
      reportedP: repP,
      reportedPlaces: places,
      computedP: compP,
      isError,
      isDecisionError,
    };
    visit?.(reading, m.index);
    if (seen.has(key)) continue;
    seen.add(key);
    if (isError) {
      findings.push({
        id: `statcheck-${findings.length + 1}`,
        ...reading,
        severity: isDecisionError ? "CRITICAL" : "HIGH",
        explanation: isDecisionError
          ? `Decision error: paper reports p ${op} ${repP} but F = ${stat} (df = ${df1}, ${df2}) yields p = ${compP.toPrecision(6)} (crosses α = 0.05).`
          : `Reported p ${op} ${repP} diverges from recomputed p = ${compP.toPrecision(6)} for F = ${stat} (df = ${df1}, ${df2}).`,
      });
    }
  }

  if (hasDf) for (const m of normalized.matchAll(STAT_ONE_DF_F_REGEX)) {
    const statRaw = m[1];
    const df1Raw = m[2];
    const opRaw = m[3];
    const repPRaw = m[4];
    if (
      statRaw === undefined ||
      df1Raw === undefined ||
      opRaw === undefined ||
      repPRaw === undefined
    ) {
      continue;
    }
    const stat = parseFloat(statRaw);
    const df1 = parseInt(df1Raw, 10);
    const op = normalizeOp(opRaw);
    const parsedP = parseReportedP(repPRaw);
    if (!parsedP) continue;
    const { value: repP, places } = parsedP;
    if (
      !Number.isFinite(stat) ||
      stat < 0 ||
      !Number.isFinite(df1) ||
      df1 < 1 ||
      df1 > 50 ||
      repP > 0.1
    ) {
      continue;
    }
    const fCtx = normalized.slice(
      Math.max(0, m.index - 340),
      Math.min(normalized.length, m.index + m[0].length + 180),
    );
    if (PERMUTATION_F_CUE.test(fCtx)) continue;
    const half = statHalfStep(statRaw);
    const statHi = stat + half;
    const pAsympLo =
      statHi >= 1 ? pFromChi2(df1 * statHi, df1) : pFromChi2(df1, df1);
    const pAsympMid =
      stat >= 1 ? pFromChi2(df1 * stat, df1) : pFromChi2(df1, df1);
    if (!Number.isFinite(pAsympLo) || !Number.isFinite(pAsympMid)) continue;
    const pTol = op === "=" ? 0.5 * 10 ** -places + 0.002 : 0.002;
    if (repP + pTol >= pAsympLo) continue;
    const isDecisionError = repP <= 0.05 && pAsympLo > 0.05;
    if (!isDecisionError && pAsympLo - repP < 0.02) continue;
    const key = `F1df:${df1}:${statRaw}:${op}:${repP}:${places}`;
    const reading: StatisticReading = {
      rawMatch: text.slice(m.index, m.index + m[0].length),
      testType: "F",
      statistic: stat,
      df1,
      reportedOperator: op,
      reportedP: repP,
      reportedPlaces: places,
      computedP: pAsympMid,
      isError: true,
      isDecisionError,
    };
    visit?.(reading, m.index);
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `statcheck-${findings.length + 1}`,
      ...reading,
      severity: isDecisionError ? "CRITICAL" : "HIGH",
      explanation: isDecisionError
        ? `Decision error: paper reports p ${op} ${repP} for F = ${stat} (df = ${df1}), but for every denominator df2 ≥ 1, P(F(${df1}, df2) ≥ ${stat}) > P(χ²(${df1}) ≥ ${(df1 * stat).toFixed(2)}) = ${pAsympMid.toPrecision(4)} > 0.05.`
        : `Reported p ${op} ${repP} is strictly below the universal asymptotic lower bound P(χ²(${df1}) ≥ ${(df1 * stat).toFixed(2)}) = ${pAsympMid.toPrecision(4)} for F = ${stat} (df = ${df1}) across all finite denominator df2 ≥ 1.`,
    });
  }

  if (hasDf && hasChi) for (const m of normalized.matchAll(STAT_NON_APA_CHI_REGEX)) {
    const statRaw = m[1] ?? m[4];
    const dfRaw = m[2] ?? m[3];
    const opRaw = m[5];
    const repPRaw = m[6];
    if (
      dfRaw === undefined ||
      statRaw === undefined ||
      opRaw === undefined ||
      repPRaw === undefined
    ) {
      continue;
    }
    const df = parseInt(dfRaw, 10);
    const stat = parseFloat(statRaw);
    const op = normalizeOp(opRaw);
    const parsedP = parseReportedP(repPRaw);
    if (!parsedP) continue;
    const { value: repP, places } = parsedP;
    const key = `chi2:${df}:${statRaw}:${op}:${repP}:${places}`;
    if (df <= 0 || !Number.isFinite(df) || repP > 1) continue;
    const chiCtx = normalized.slice(
      Math.max(0, m.index - 220),
      Math.min(normalized.length, m.index + m[0].length + 180),
    );
    if (EXACT_OR_PERM_CHI2_CUE.test(chiCtx)) continue;
    const compP = pFromChi2(stat, df);
    const half = statHalfStep(statRaw);
    const pMin = pFromChi2(stat + half, df);
    const pMax = pFromChi2(Math.max(0, stat - half), df);
    if (![compP, pMin, pMax].every(Number.isFinite)) continue;
    if (op === "=" && repP > compP && MULTI_TEST_ADJ_CUE.test(chiCtx)) continue;
    const { isError, isDecisionError } = checkInconsistency(
      compP,
      pMin,
      pMax,
      repP,
      op,
      places,
    );
    const reading: StatisticReading = {
      rawMatch: text.slice(m.index, m.index + m[0].length),
      testType: "chi2",
      statistic: stat,
      df1: df,
      reportedOperator: op,
      reportedP: repP,
      reportedPlaces: places,
      computedP: compP,
      isError,
      isDecisionError,
    };
    visit?.(reading, m.index);
    if (seen.has(key)) continue;
    seen.add(key);
    if (isError) {
      findings.push({
        id: `statcheck-${findings.length + 1}`,
        ...reading,
        severity: isDecisionError ? "CRITICAL" : "HIGH",
        explanation: `Reported p ${op} ${repP} contradicts χ² = ${stat} (df = ${df}), which yields p = ${compP.toPrecision(6)}.`,
      });
    }
  }

  if (STAT_R2_CUE_RE.test(normalized)) for (const m of normalized.matchAll(STAT_BIVARIATE_R2_REGEX)) {
    const r2Raw = m[1];
    const nRaw = m[2] ?? m[7];
    const opRaw = m[3] ?? m[5];
    const repPRaw = m[4] ?? m[6];
    if (
      r2Raw === undefined ||
      nRaw === undefined ||
      opRaw === undefined ||
      repPRaw === undefined
    ) {
      continue;
    }
    const r2 = parseFloat(r2Raw);
    const n = parseInt(nRaw, 10);
    const op = normalizeOp(opRaw);
    const parsedP = parseReportedP(repPRaw);
    if (!parsedP) continue;
    const { value: repP, places } = parsedP;
    if (!Number.isFinite(r2) || r2 <= 0 || r2 >= 1 || !Number.isFinite(n) || n < 4 || n > 1_000_000 || repP > 1) {
      continue;
    }
    const prefix = normalized.slice(Math.max(0, m.index - 40), m.index);
    if (NON_BIVARIATE_R2_PREFIX_RE.test(prefix)) continue;
    const r2Ctx = normalized.slice(
      Math.max(0, m.index - 260),
      Math.min(normalized.length, m.index + m[0].length + 220),
    );
    if (NON_BIVARIATE_R2_CTX_RE.test(r2Ctx)) continue;
    const df = n - 2;
    const rAbs = Math.sqrt(r2);
    const fStat = (r2 * df) / (1 - r2);
    const compP = pFromF(fStat, 1, df);
    const half = statHalfStep(r2Raw);
    const r2Min = Math.max(0, r2 - half);
    const r2Max = Math.min(1 - 1e-12, r2 + half);
    const pMin = pFromF((r2Max * df) / (1 - r2Max), 1, df);
    const pMax = r2Min <= 0 ? 1 : pFromF((r2Min * df) / (1 - r2Min), 1, df);
    if (![compP, pMin, pMax].every(Number.isFinite)) continue;
    if (op === "=" && repP > compP && MULTI_TEST_ADJ_CUE.test(r2Ctx)) continue;
    const key = `r2:${df}:${r2Raw}:${op}:${repP}:${places}`;
    const { isError, isDecisionError } = checkInconsistency(
      compP,
      pMin,
      pMax,
      repP,
      op,
      places,
    );
    const reading: StatisticReading = {
      rawMatch: text.slice(m.index, m.index + m[0].length),
      testType: "r",
      statistic: Number(rAbs.toFixed(4)),
      df1: df,
      reportedOperator: op,
      reportedP: repP,
      reportedPlaces: places,
      computedP: compP,
      isError,
      isDecisionError,
    };
    visit?.(reading, m.index);
    if (seen.has(key)) continue;
    seen.add(key);
    if (isError) {
      findings.push({
        id: `statcheck-${findings.length + 1}`,
        ...reading,
        severity: isDecisionError ? "CRITICAL" : "HIGH",
        explanation: `Reported p ${op} ${repP} contradicts bivariate R² = ${r2Raw} at n = ${n} (F(1, ${df}) = ${fStat.toFixed(3)}, |r| = ${rAbs.toFixed(4)}), which yields p = ${compP.toPrecision(6)}.`,
      });
    }
  }

  return {
    checked: seen.size,
    consistent: Math.max(0, seen.size - findings.length),
    findings,
  };
}

export function runStatCheck(text: string): StatCheckFinding[] {
  return runStatCheckSummary(text).findings;
}
