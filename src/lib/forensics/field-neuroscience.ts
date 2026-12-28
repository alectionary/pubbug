import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";
import { pFromT, pFromZ } from "./statcheck";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

interface ParsedPVal {
  op: "=" | "<" | ">" | "<=" | ">=";
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
}

const NORM_CHAR_RE = /[\u00a0\u2009\u202f\u2007\u2010-\u2014]/;

function normalizeText(text: string): string {
  if (!NORM_CHAR_RE.test(text)) return text;
  return text
    .replace(/[\u00a0\u2009\u202f\u2007]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-")
    .replace(/[\u2010\u2011]/g, "-");
}

interface SharedNeuroContext {
  norm: string;
  blocks?: ReturnType<typeof parseTableBlocks>;
}

function getSharedBlocks(ctx: SharedNeuroContext): ReturnType<typeof parseTableBlocks> {
  if (!ctx.blocks) ctx.blocks = parseTableBlocks(ctx.norm.split(/\r?\n/));
  return ctx.blocks;
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function parseNum(raw: string): NumVal | null {
  let trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/\u00b7/g, ".");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  trimmed = trimmed.replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  const m = trimmed.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡a-c]+)?$/);
  if (!m?.[1]) return null;
  const numStr = m[1].replace(/^\+/, "");
  const val = Number(numStr);
  if (!Number.isFinite(val)) return null;
  const dot = numStr.indexOf(".");
  const decimals = dot === -1 ? 0 : numStr.length - dot - 1;
  return {
    val,
    raw: numStr,
    decimals,
    halfUlp: 0.5 * Math.pow(10, -decimals),
    isPercent: Boolean(m[2]),
  };
}

function parseLeadingNum(raw: string): NumVal | null {
  const direct = parseNum(raw);
  if (direct) return direct;
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/\u00b7/g, ".")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡]+)?\s*(?:±|\+\/-|\+\s*\/\s*-|[[(,;])/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function parsePVal(raw: string): ParsedPVal | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/\s*[*†‡a-c]+$/, "")
    .trim();
  if (!cleaned) return null;
  const m = cleaned.match(/^(<=|>=|≤|≥|<|>|=)?\s*(0?\.\d+|1(?:\.0+)?)(?:[eE]([+-]?\d+))?$/);
  if (!m?.[2]) return null;
  const opRaw = m[1] ?? "=";
  const op: ParsedPVal["op"] =
    opRaw === "≤" || opRaw === "<="
      ? "<="
      : opRaw === "≥" || opRaw === ">="
        ? ">="
        : opRaw === "<"
          ? "<"
          : opRaw === ">"
            ? ">"
            : "=";
  const fullNum = m[3] ? `${m[2]}e${m[3]}` : m[2];
  const val = Number(fullNum);
  if (!Number.isFinite(val) || val < 0 || val > 1) return null;
  const dot = m[2].indexOf(".");
  const decimals = m[3] ? Math.max(0, -Number(m[3]) + (dot === -1 ? 0 : m[2].length - dot - 1)) : dot === -1 ? 0 : m[2].length - dot - 1;
  return {
    op,
    val,
    raw: cleaned,
    decimals,
    halfUlp: 0.5 * Math.pow(10, -Math.min(decimals, 12)),
  };
}

function hasPlusMinus(s: string): boolean {
  return /±|\+\/-|\(\s*\d+(?:\.\d+)?\s*\)/.test(s);
}

export function computeNormInv(p: number): number {
  if (!Number.isFinite(p) || p <= 0 || p >= 1) return Number.NaN;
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
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) / ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return ((((((a1 * r + a2) * r + a3) * r + a4) * r + a5) * r + a6) * q) / (((((b1 * r + b2) * r + b3) * r + b4) * r + b5) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) / ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
}

export function computeNormCdf(z: number): number {
  if (!Number.isFinite(z)) return Number.NaN;
  const p2 = pFromZ(Math.abs(z));
  if (!Number.isFinite(p2)) return Number.NaN;
  return z >= 0 ? 1 - 0.5 * p2 : 0.5 * p2;
}

export function computeSdtMetrics(
  hitRate: number,
  faRate: number,
): {
  dPrime: number;
  dPrime2Afc: number;
  criterion: number;
  beta: number;
  aPrime: number;
  pr: number;
} {
  if (
    !Number.isFinite(hitRate) ||
    !Number.isFinite(faRate) ||
    hitRate < 0 ||
    hitRate > 1 ||
    faRate < 0 ||
    faRate > 1
  ) {
    return {
      dPrime: Number.NaN,
      dPrime2Afc: Number.NaN,
      criterion: Number.NaN,
      beta: Number.NaN,
      aPrime: Number.NaN,
      pr: Number.NaN,
    };
  }
  const pr = hitRate - faRate;
  let aPrime = Number.NaN;
  if (hitRate >= faRate) {
    const denom = 4 * hitRate * (1 - faRate);
    aPrime = denom > 0 ? 0.5 + ((hitRate - faRate) * (1 + hitRate - faRate)) / denom : 1;
  } else {
    const denom = 4 * faRate * (1 - hitRate);
    aPrime = denom > 0 ? 0.5 - ((faRate - hitRate) * (1 + faRate - hitRate)) / denom : 0;
  }
  if (hitRate <= 0 || hitRate >= 1 || faRate <= 0 || faRate >= 1) {
    return {
      dPrime: Number.NaN,
      dPrime2Afc: Number.NaN,
      criterion: Number.NaN,
      beta: Number.NaN,
      aPrime,
      pr,
    };
  }
  const zH = computeNormInv(hitRate);
  const zF = computeNormInv(faRate);
  const dPrime = zH - zF;
  const dPrime2Afc = dPrime / Math.SQRT2;
  const criterion = -0.5 * (zH + zF);
  const beta = Math.exp(dPrime * criterion);
  return { dPrime, dPrime2Afc, criterion, beta, aPrime, pr };
}

export function computeDtiMd(ad: number, rd: number): number {
  if (!Number.isFinite(ad) || !Number.isFinite(rd)) return Number.NaN;
  return (ad + 2 * rd) / 3;
}

export function computeDtiMdFromEigenvalues(l1: number, l2: number, l3: number): number {
  if (!Number.isFinite(l1) || !Number.isFinite(l2) || !Number.isFinite(l3)) return Number.NaN;
  return (l1 + l2 + l3) / 3;
}

export function computeDtiFaFromEigenvalues(l1: number, l2: number, l3: number): number {
  if (!Number.isFinite(l1) || !Number.isFinite(l2) || !Number.isFinite(l3)) return Number.NaN;
  const denomSq = l1 * l1 + l2 * l2 + l3 * l3;
  if (denomSq <= 0) return Number.NaN;
  const md = (l1 + l2 + l3) / 3;
  const numSq = (l1 - md) * (l1 - md) + (l2 - md) * (l2 - md) + (l3 - md) * (l3 - md);
  return Math.sqrt(1.5 * (numSq / denomSq));
}

export function computeTToZ(t: number, df: number): number {
  if (!Number.isFinite(t) || !Number.isFinite(df) || df <= 0) return Number.NaN;
  if (t === 0) return 0;
  const p2 = pFromT(Math.abs(t), df);
  if (!Number.isFinite(p2) || p2 <= 0) return Number.NaN;
  const pOne = Math.min(0.5, Math.max(1e-15, p2 * 0.5));
  const zMag = -computeNormInv(pOne);
  return t >= 0 ? zMag : -zMag;
}

export function computeSmallWorldSigma(gamma: number, lambda: number): number {
  if (!Number.isFinite(gamma) || !Number.isFinite(lambda) || lambda === 0) return Number.NaN;
  return gamma / lambda;
}

export function computeLateralityIndex(left: number, right: number): number {
  if (!Number.isFinite(left) || !Number.isFinite(right)) return Number.NaN;
  const sum = left + right;
  if (sum === 0) return Number.NaN;
  return (left - right) / sum;
}

export function computeWeberFraction(deltaI: number, baseI: number): number {
  if (!Number.isFinite(deltaI) || !Number.isFinite(baseI) || baseI === 0) return Number.NaN;
  return deltaI / baseI;
}

const STAT_OR_DIFF_HEADER =
  /\b(?:t[- ]?val(?:ue)?s?|t[- ]?stat(?:istic)?s?|t[- ]?score|t\s*\/\s*u|mann[- ]?whitney|wilcoxon|friedman|kruskal|f[- ]?val(?:ue)?s?|f[- ]?stat(?:istic)?s?|f\s*critical|p\s*[-–]?\s*val(?:ue)?s?|p[- ]?fdr|p[- ]?fwe|q[- ]?val(?:ue)?s?|z[- ]?score|z[- ]?stat|cohen|hedges|effect\s*sizes?|size\s+effect|eta|correlation|\br\b|rho|ρ|beta|slope|diff(?:erence)?|percent\s*diff(?:erence)?|change|annuali[sz]ed|delta|Δ|ratio|se\b|sd\b|sds\b|std\.?\s*dev|standard\s+dev|sem\b|ci\b|icc|cv\b|coef\.?\s*of\s*variation|loadings?|est\b|logistic|odds\s+ratio|\bor\b|auc|nrmse|rmse|mae\b|pca\b|pv\b|sensitivity|specificity|accuracy|ancova|anova|post[- ]?hoc|wilks|estimate|raw\s+p|adj(?:usted)?\s+p|bonf|fdr|fwe|median|iqr|95%|cluster\s+size|number\s+of\s+voxels|voxels|histogram\s+width|f\(|t\()\b|^p\s+|\bp$|^(?:p|f|t|z|q|r|sd|se|df|u|h|w|chi2|χ2)(?:\s*\([^)]*\))?(?:\s*[*†‡]+|\s+[a-c])?$/i;

const ROW_SKIP_CUE =
  /\b(?:p\s*[-–]?\s*val(?:ue)?s?|t\s*[-–]?\s*val(?:ue)?s?|f\s*[-–]?\s*val(?:ue)?s?|f\s*critical|diff(?:erence)?|percent\s*diff|change|anova|ancova|correlation|effect\s*size|number\s+of\s+(?:studies|voxels)|total\s+number|cluster\s+size|histogram\s+width|std\.?\s*dev|standard\s+dev|nrmse|rmse|sensitivity|specificity|signal\s+peaks|pca\s+\d|annuali[sz]ed|patients[- ]hc|fsl\s+vs)\b|^(?:p|f|t|z|q|r|sd|se|df)(?:\s*\([^)]*\))?$/i;

function parseTableBlocks(lines: string[]): Array<{ startLine: number; caption: string; foot: string; rows: string[][] }> {
  const blocks: Array<{ startLine: number; caption: string; foot: string; rows: string[][] }> = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) {
      i++;
      continue;
    }
    const startLine = i;
    const rows: string[][] = [];
    while (i < lines.length && (lines[i] ?? "").includes("\t")) {
      rows.push(stripTrailingEmpty((lines[i] ?? "").split("\t").map((c) => c.trim())));
      i++;
    }
    if (rows.length >= 2) {
      const hdr = rows[0] ?? [];
      const dataSample = rows.slice(1).filter((r) => r.filter((c) => c !== "").length >= 2);
      const shifted1Count = dataSample.filter((r) => r.length === hdr.length + 1 && !parseLeadingNum(r[0] ?? "")).length;
      const shifted2Count = dataSample.filter(
        (r) => r.length === hdr.length + 2 && !parseLeadingNum(r[0] ?? "") && !parseLeadingNum(r[1] ?? ""),
      ).length;
      if (
        hdr.length >= 2 &&
        hdr[0] !== "" &&
        !STUB_HEADER_CUE.test(hdr[0] ?? "") &&
        dataSample.length >= 2
      ) {
        if (shifted1Count / dataSample.length >= 0.65) {
          rows[0] = ["", ...hdr];
        } else if (shifted2Count / dataSample.length >= 0.5) {
          rows[0] = ["", "", ...hdr];
        }
      }
      const caption = lines.slice(Math.max(0, startLine - 5), startLine).join(" ");
      const foot = lines.slice(i, Math.min(lines.length, i + 4)).join(" ");
      blocks.push({ startLine, caption, foot, rows });
    }
  }
  return blocks;
}

const STUB_HEADER_CUE =
  /\b(?:groups?|conditions?|regions?|tracts?|rois?|clusters?|structures?|areas?|anatomy|measures?|metrics?|variables?|parameters?|indices|index|bands?|channels?|electrodes?|subjects?|participants?|patients?|models?|tasks?|experiments?|phases?|levels?|factors?|items?|names?|labels?|features?|categories|category|domains?|timepoints?|hemispheres?|sides?|locations?|contrasts?|sites?|previews?|stimuli|stimulus)\b/i;

function isRealSubHeader(row: string[]): boolean {
  const nonEmpty = row.filter((c) => c !== "");
  if (nonEmpty.length < 2) return false;
  return row.filter((c) => parseLeadingNum(c) !== null).length === 0;
}

function getHeaderScaleFactor(header: string): number {
  const m = header.match(/(?:×|x|\*)\s*10\s*\^?\s*([−–—-]?\d+)/i);
  if (m?.[1]) {
    const exp = Number(m[1].replace(/[−–—]/g, "-"));
    if (Number.isInteger(exp) && Math.abs(exp) <= 9) return Math.pow(10, exp);
  }
  const supM = header.match(/(?:×|x|\*)\s*10([⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/i);
  if (supM?.[1]) {
    const map: Record<string, string> = {
      "⁻": "-",
      "⁺": "+",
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
    };
    const dec = supM[1].replace(/[⁻⁺⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (ch) => map[ch] ?? ch);
    const exp = Number(dec);
    if (Number.isInteger(exp) && Math.abs(exp) <= 9) return Math.pow(10, exp);
  }
  if (/\b(?:μm|um)\s*[²2]\s*\/\s*ms\b/i.test(header)) return 1e-3;
  return 1;
}

function normalizeSdtRate(n: NumVal, hdrPct: boolean): { prop: number; halfUlp: number; isPct: boolean } {
  const isPct = n.isPercent || hdrPct;
  if (isPct) {
    return { prop: n.val / 100, halfUlp: n.halfUlp / 100, isPct: true };
  }
  return { prop: n.val, halfUlp: n.halfUlp, isPct: false };
}

type EegBandKey = "delta" | "theta" | "alpha" | "beta" | "gamma";

function matchCanonicalBand(h: string): { band: EegBandKey; isSub: boolean } | null {
  if (/\b(?:ratio|\/|asymmetry|coherence|plv|pli|entropy|peak\s+freq|frequency|hz\s+peak|p[- ]?val|t[- ]?val|f[- ]?val|z[- ]?score)\b/i.test(h)) return null;
  const clean = h.replace(/\s*\([^)]*\)/g, "").trim();
  if (/^(?:delta|δ)$/i.test(clean)) return { band: "delta", isSub: false };
  if (/^(?:theta|θ)$/i.test(clean)) return { band: "theta", isSub: false };
  if (/^(?:alpha|α)$/i.test(clean)) return { band: "alpha", isSub: false };
  if (/^(?:beta|β)$/i.test(clean)) return { band: "beta", isSub: false };
  if (/^(?:gamma|γ)$/i.test(clean)) return { band: "gamma", isSub: false };
  if (/^(?:(?:low|high|slow|fast)[-\s]*)?(?:alpha|α)[-\s]*[123]?$/i.test(clean) && !/^(?:alpha|α)$/i.test(clean)) {
    return { band: "alpha", isSub: true };
  }
  if (/^(?:(?:low|high|mid|middle|slow|fast)[-\s]*)?(?:beta|β)[-\s]*[123]?$/i.test(clean) && !/^(?:beta|β)$/i.test(clean)) {
    return { band: "beta", isSub: true };
  }
  if (/^(?:(?:low|high)[-\s]*)?(?:gamma|γ)[-\s]*[12]?$/i.test(clean) && !/^(?:gamma|γ)$/i.test(clean)) {
    return { band: "gamma", isSub: true };
  }
  return null;
}

type ConnectomeGraphMetric = "sigma" | "gamma" | "lambda" | "eglob" | "eloc" | "cp" | "lp" | "q" | "crand" | "lrand";

function matchGraphMetric(h: string): ConnectomeGraphMetric | null {
  if (STAT_OR_DIFF_HEADER.test(h)) return null;
  if (/\b(?:auc|area\s+under|a[-_]?sigma|a[-_]?gamma|a[-_]?lambda|a[-_]?eg|a[-_]?eloc|a[-_]?cp|a[-_]?lp|aσ|aγ|aλ|nodal)\b/i.test(h)) {
    return null;
  }
  const clean = h.replace(/\s*\([^)]*\)/g, "").trim();
  if (/^(?:small[- ]?world(?:ness)?(?:\s*index)?|σ|sigma)$/i.test(clean)) return "sigma";
  if (/^(?:normali[sz]ed\s+clustering(?:\s+coefficient)?|γ|gamma|c\s*\/\s*c\s*rand)$/i.test(clean)) return "gamma";
  if (/^(?:normali[sz]ed\s+(?:characteristic\s+)?path\s+length|λ|lambda|l\s*\/\s*l\s*rand)$/i.test(clean)) return "lambda";
  if (/^(?:global\s+efficiency|e\s*glob|e\s*g)$/i.test(clean)) return "eglob";
  if (/^(?:local\s+efficiency|e\s*loc)$/i.test(clean)) return "eloc";
  if (/^(?:clustering\s+coefficient|c\s*p)$/i.test(clean)) return "cp";
  if (/^(?:characteristic\s+path\s+length|shortest\s+path\s+length|l\s*p)$/i.test(clean)) return "lp";
  if (/^(?:modularity(?:\s+index)?|modularity\s+q|q)$/i.test(clean)) return "q";
  if (/^(?:c\s*rand|random\s+clustering)$/i.test(clean)) return "crand";
  if (/^(?:l\s*rand|random\s+path\s+length)$/i.test(clean)) return "lrand";
  return null;
}

function scanNeuroSdtReplayImpl(shared: SharedNeuroContext): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = shared.norm;
  if (
    !/\b(?:signal\s+detection|d['′]|d-?prime|dprime|hit\s+rates?|false\s+alarm|criterion\s+c\b|a['′]|a-?prime|sensitivity\s+index|macmillan)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const blocks = getSharedBlocks(shared);
  const is2AfcDoc = /\b(?:2afc|two[- ]?alternative\s+forced[- ]?choice|2[- ]?alternative|forced[- ]?choice)\b/i.test(norm);
  const docIsGroupSdt =
    /\b(?:for\s+each\s+(?:subject|participant)|averaged\s+over\s+subjects|anova\s+on\s+the\s+d['′])\b/i.test(norm);

  const evaluateSdtRow = (
    rowLabel: string,
    excerpt: string,
    hNum: NumVal | null,
    hPct: boolean,
    hExplicitRate: boolean,
    faNum: NumVal | null,
    faPct: boolean,
    faExplicitRate: boolean,
    dNum: NumVal | null,
    cNum: NumVal | null,
    aNum: NumVal | null,
    prNum: NumVal | null,
    prPct: boolean,
    betaNum: NumVal | null,
    isGroupMean: boolean,
    is2Afc: boolean,
    keyPrefix: string,
  ) => {
    if (hNum && hExplicitRate) {
      const hr = normalizeSdtRate(hNum, hPct);
      if (hr.prop < -0.005 || hr.prop > 1.005) {
        const looksCount = !hr.isPct && hNum.val > 1;
        if (!looksCount && Math.abs(hr.prop) < 50) {
          pushFinding(`${keyPrefix}:hbound:${hNum.raw}`, {
            id: `neuro-sdt-${findings.length + 1}`,
            detector: "neuro_sdt_replay",
            label: `Signal detection Hit Rate outside [0, 1] (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 220),
            reported: `Hit Rate = ${hNum.raw}${hr.isPct ? "%" : ""}`,
            computed: hr.isPct ? "Hit Rate ∈ [0%, 100%]" : "Hit Rate ∈ [0, 1]",
            explanation: `A signal detection hit rate is a proportion and cannot lie outside ${hr.isPct ? "[0%, 100%]" : "[0, 1]"} (reported ${hNum.raw}${hr.isPct ? "%" : ""}).`,
            assumption: "Hit rate reported as a proportion or percentage rather than raw trial count.",
          });
        }
      }
    }

    if (faNum && faExplicitRate) {
      const fr = normalizeSdtRate(faNum, faPct);
      if (fr.prop < -0.005 || fr.prop > 1.005) {
        const looksCount = !fr.isPct && faNum.val > 1;
        if (!looksCount && Math.abs(fr.prop) < 50) {
          pushFinding(`${keyPrefix}:fabound:${faNum.raw}`, {
            id: `neuro-sdt-${findings.length + 1}`,
            detector: "neuro_sdt_replay",
            label: `Signal detection False Alarm Rate outside [0, 1] (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 220),
            reported: `False Alarm Rate = ${faNum.raw}${fr.isPct ? "%" : ""}`,
            computed: fr.isPct ? "FA Rate ∈ [0%, 100%]" : "FA Rate ∈ [0, 1]",
            explanation: `A signal detection false alarm rate is a proportion and cannot lie outside ${fr.isPct ? "[0%, 100%]" : "[0, 1]"} (reported ${faNum.raw}${fr.isPct ? "%" : ""}).`,
            assumption: "False alarm rate reported as a proportion or percentage rather than raw trial count.",
          });
        }
      }
    }

    if (aNum && !aNum.isPercent && (aNum.val < -0.005 || aNum.val > 1.005) && Math.abs(aNum.val) < 10) {
      pushFinding(`${keyPrefix}:abound:${aNum.raw}`, {
        id: `neuro-sdt-${findings.length + 1}`,
        detector: "neuro_sdt_replay",
        label: `Nonparametric sensitivity A' outside [0, 1] (${rowLabel})`,
        severity: "CRITICAL",
        excerpt: excerpt.slice(0, 220),
        reported: `A' = ${aNum.raw}`,
        computed: "A' ∈ [0, 1]",
        explanation: `Pollack & Norman / Macmillan & Creelman nonparametric sensitivity A' is bounded in [0, 1]; reported A' = ${aNum.raw} is mathematically impossible.`,
        assumption: "Standard nonparametric A' sensitivity scale in [0, 1].",
      });
    }

    if (!hNum || !faNum) return;
    const hr = normalizeSdtRate(hNum, hPct);
    const fr = normalizeSdtRate(faNum, faPct);
    if (hr.prop < 0 || hr.prop > 1 || fr.prop < 0 || fr.prop > 1) return;

    if (prNum) {
      const pr = normalizeSdtRate(prNum, prPct || (hr.isPct && fr.isPct && Math.abs(prNum.val) > 1.05));
      if (pr.prop >= -1.01 && pr.prop <= 1.01) {
        const expPr = hr.prop - fr.prop;
        const tol = hr.halfUlp + fr.halfUlp + pr.halfUlp + 0.015;
        if (Math.abs(pr.prop - expPr) > tol) {
          pushFinding(`${keyPrefix}:pr:${hNum.raw}:${faNum.raw}:${prNum.raw}`, {
            id: `neuro-sdt-${findings.length + 1}`,
            detector: "neuro_sdt_replay",
            label: `Discrimination index Pr (H − FA) contradicts Hit and False Alarm rates (${rowLabel})`,
            severity: Math.abs(pr.prop - expPr) > 0.08 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 220),
            reported: `H = ${hNum.raw}${hr.isPct ? "%" : ""}, FA = ${faNum.raw}${fr.isPct ? "%" : ""}, Pr = ${prNum.raw}${pr.isPct ? "%" : ""}`,
            computed: `H − FA = ${pr.isPct ? `${(expPr * 100).toFixed(2)}%` : expPr.toFixed(3)}`,
            explanation: `The linear discrimination index Pr = H − FA equals ${expPr.toFixed(4)} (invariant even under subject averaging), contradicting reported ${pr.prop.toFixed(4)}.`,
            assumption: "Two-high-threshold discrimination Pr = H − FA on the same scale.",
          });
        }
      }
    }

    const interior = hr.prop >= 0.03 && hr.prop <= 0.97 && fr.prop >= 0.03 && fr.prop <= 0.97;
    if (!interior) return;

    const hLo = Math.max(0.005, hr.prop - hr.halfUlp);
    const hHi = Math.min(0.995, hr.prop + hr.halfUlp);
    const fLo = Math.max(0.005, fr.prop - fr.halfUlp);
    const fHi = Math.min(0.995, fr.prop + fr.halfUlp);

    const exact = computeSdtMetrics(hr.prop, fr.prop);
    const dMin = computeNormInv(hLo) - computeNormInv(fHi);
    const dMax = computeNormInv(hHi) - computeNormInv(fLo);

    if (dNum && Number.isFinite(exact.dPrime)) {
      const dTol = isGroupMean
        ? Math.max(0.55, dNum.halfUlp + 0.25 * Math.abs(exact.dPrime))
        : Math.max(0.12, dNum.halfUlp + 0.06);
      const matchesStd = dNum.val >= dMin - dTol && dNum.val <= dMax + dTol;
      const matches2Afc =
        is2Afc &&
        dNum.val >= dMin / Math.SQRT2 - dTol &&
        dNum.val <= dMax / Math.SQRT2 + dTol;
      const matchesYesNoScaled =
        dNum.val >= dMin / Math.SQRT2 - dTol * 0.7 &&
        dNum.val <= dMax / Math.SQRT2 + dTol * 0.7 &&
        isGroupMean;
      if (!matchesStd && !matches2Afc && !matchesYesNoScaled) {
        const gap = Math.min(Math.abs(dNum.val - dMin), Math.abs(dNum.val - dMax));
        if (!isGroupMean || gap > 0.65 || (exact.dPrime > 0.4 && dNum.val < -0.2) || (exact.dPrime < -0.4 && dNum.val > 0.2)) {
          pushFinding(`${keyPrefix}:dprime:${hNum.raw}:${faNum.raw}:${dNum.raw}`, {
            id: `neuro-sdt-${findings.length + 1}`,
            detector: "neuro_sdt_replay",
            label: `Signal detection d' contradicts Hit Rate and False Alarm Rate (${rowLabel})`,
            severity: gap > 0.8 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 220),
            reported: `H = ${hNum.raw}${hr.isPct ? "%" : ""}, FA = ${faNum.raw}${fr.isPct ? "%" : ""}, d' = ${dNum.raw}`,
            computed: `d' = Φ⁻¹(H) − Φ⁻¹(FA) = ${exact.dPrime.toFixed(3)} (rounding band [${dMin.toFixed(3)}, ${dMax.toFixed(3)}])`,
            explanation: `From H = ${hr.prop.toFixed(3)} and FA = ${fr.prop.toFixed(3)}, Macmillan & Creelman sensitivity is d' = ${exact.dPrime.toFixed(3)}, contradicting reported d' = ${dNum.raw}.`,
            assumption: isGroupMean
              ? "Standard equal-variance Gaussian SDT; discrepancy far exceeds plausible Jensen-averaging spread on interior rates."
              : "Standard equal-variance Gaussian SDT d' = Φ⁻¹(H) − Φ⁻¹(FA).",
          });
        }
      }
    }

    if (cNum && Number.isFinite(exact.criterion)) {
      const cVals = [
        -0.5 * (computeNormInv(hLo) + computeNormInv(fLo)),
        -0.5 * (computeNormInv(hHi) + computeNormInv(fHi)),
        -0.5 * (computeNormInv(hLo) + computeNormInv(fHi)),
        -0.5 * (computeNormInv(hHi) + computeNormInv(fLo)),
      ];
      const cMin = Math.min(...cVals);
      const cMax = Math.max(...cVals);
      const cTol = isGroupMean ? Math.max(0.45, cNum.halfUlp + 0.15) : Math.max(0.12, cNum.halfUlp + 0.05);
      const brVal = 1 - hr.prop + fr.prop > 0.02 ? fr.prop / (1 - hr.prop + fr.prop) : Number.NaN;
      const matchBr = Number.isFinite(brVal) && Math.abs(cNum.val - brVal) <= 0.12;
      const matchStd = cNum.val >= cMin - cTol && cNum.val <= cMax + cTol;
      const matchSignFlip = -cNum.val >= cMin - cTol && -cNum.val <= cMax + cTol;
      if (!matchStd && !matchSignFlip && !matchBr) {
        const gap = Math.min(Math.abs(cNum.val - cMin), Math.abs(cNum.val - cMax));
        if (!isGroupMean || gap > 0.5) {
          pushFinding(`${keyPrefix}:c:${hNum.raw}:${faNum.raw}:${cNum.raw}`, {
            id: `neuro-sdt-${findings.length + 1}`,
            detector: "neuro_sdt_replay",
            label: `Signal detection criterion c contradicts Hit Rate and False Alarm Rate (${rowLabel})`,
            severity: gap > 0.6 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 220),
            reported: `H = ${hNum.raw}${hr.isPct ? "%" : ""}, FA = ${faNum.raw}${fr.isPct ? "%" : ""}, c = ${cNum.raw}`,
            computed: `c = −0.5·[Φ⁻¹(H) + Φ⁻¹(FA)] = ${exact.criterion.toFixed(3)} (band [${cMin.toFixed(3)}, ${cMax.toFixed(3)}])`,
            explanation: `From H = ${hr.prop.toFixed(3)} and FA = ${fr.prop.toFixed(3)}, Macmillan & Creelman response criterion is c = ${exact.criterion.toFixed(3)} (magnitude ${Math.abs(exact.criterion).toFixed(3)}), contradicting reported c = ${cNum.raw}.`,
            assumption: "Equal-variance Gaussian SDT criterion c = −0.5·(z(H) + z(FA)).",
          });
        }
      }
    }

    if (betaNum && !isGroupMean && Number.isFinite(exact.beta) && exact.beta > 0 && exact.beta < 1e4) {
      const bLog = exact.dPrime * exact.criterion;
      const tolB = Math.max(0.15, betaNum.halfUlp + 0.15 * exact.beta);
      const tolLog = Math.max(0.15, betaNum.halfUlp + 0.08);
      if (Math.abs(betaNum.val - exact.beta) > tolB && Math.abs(betaNum.val - bLog) > tolLog && Math.abs(betaNum.val + bLog) > tolLog) {
        pushFinding(`${keyPrefix}:beta:${hNum.raw}:${faNum.raw}:${betaNum.raw}`, {
          id: `neuro-sdt-${findings.length + 1}`,
          detector: "neuro_sdt_replay",
          label: `Signal detection likelihood ratio β contradicts Hit and False Alarm rates (${rowLabel})`,
          severity: "HIGH",
          excerpt: excerpt.slice(0, 220),
          reported: `H = ${hNum.raw}${hr.isPct ? "%" : ""}, FA = ${faNum.raw}${fr.isPct ? "%" : ""}, β = ${betaNum.raw}`,
          computed: `β = exp(d'·c) = ${exact.beta.toFixed(3)} (ln β = ${bLog.toFixed(3)})`,
          explanation: `From H = ${hr.prop.toFixed(3)} and FA = ${fr.prop.toFixed(3)}, likelihood ratio criterion β = exp(d'·c) = ${exact.beta.toFixed(3)}, contradicting reported β = ${betaNum.raw}.`,
          assumption: "Equal-variance Gaussian SDT β = exp(d'·c) on single-observer or pooled rates.",
        });
      }
    }

    if (aNum && !aNum.isPercent && Number.isFinite(exact.aPrime) && aNum.val >= 0 && aNum.val <= 1) {
      const aVals = [
        computeSdtMetrics(hLo, fLo).aPrime,
        computeSdtMetrics(hLo, fHi).aPrime,
        computeSdtMetrics(hHi, fLo).aPrime,
        computeSdtMetrics(hHi, fHi).aPrime,
      ].filter(Number.isFinite);
      const aMin = Math.min(...aVals);
      const aMax = Math.max(...aVals);
      const aTol = isGroupMean ? 0.14 : Math.max(0.03, aNum.halfUlp + 0.015);
      if (aNum.val < aMin - aTol || aNum.val > aMax + aTol) {
        pushFinding(`${keyPrefix}:aprime:${hNum.raw}:${faNum.raw}:${aNum.raw}`, {
          id: `neuro-sdt-${findings.length + 1}`,
          detector: "neuro_sdt_replay",
          label: `Nonparametric sensitivity A' contradicts Hit and False Alarm rates (${rowLabel})`,
          severity: "HIGH",
          excerpt: excerpt.slice(0, 220),
          reported: `H = ${hNum.raw}${hr.isPct ? "%" : ""}, FA = ${faNum.raw}${fr.isPct ? "%" : ""}, A' = ${aNum.raw}`,
          computed: `A' = ${exact.aPrime.toFixed(3)} (band [${aMin.toFixed(3)}, ${aMax.toFixed(3)}])`,
          explanation: `From H = ${hr.prop.toFixed(3)} and FA = ${fr.prop.toFixed(3)}, Pollack & Norman A' = ${exact.aPrime.toFixed(3)}, contradicting reported A' = ${aNum.raw}.`,
          assumption: "Standard nonparametric sensitivity A' computed from hit and false alarm rates.",
        });
      }
    }
  };

  for (const blk of blocks) {
    const tblCtx = `${blk.caption} ${blk.rows[0]?.join(" ") ?? ""} ${blk.foot}`;
    if (/\b(?:diffusiv|DTI|fractional\s+anisotropy|heart\s+rate|hazard\s+ratio|blood\s+pressure)\b/i.test(tblCtx)) continue;
    const hdr = blk.rows[0] ?? [];
    const is2Afc = is2AfcDoc || /\b(?:2afc|forced[- ]?choice)\b/i.test(tblCtx);
    const isGroupTable =
      /\b(?:mean|sd|se|sem|m\s*\(\s*sd\s*\)|±)\b/i.test(tblCtx) ||
      docIsGroupSdt ||
      blk.rows.slice(1).some((r) => r.some(hasPlusMinus));

    const findCol = (re: RegExp, excludeRe?: RegExp): number =>
      hdr.findIndex((h) => {
        const clean = h.replace(/\s*\([^)]*\)/g, "").trim();
        if (STAT_OR_DIFF_HEADER.test(h)) return false;
        if (excludeRe && excludeRe.test(h)) return false;
        return re.test(clean) || re.test(h);
      });

    const hCol = findCol(/^(?:hit\s*rate|hits?|p\s*\(\s*hit\s*\)|hr|h)$/i, /\b(?:heart|hazard|hour|count|number|n\b|rt\b|ms\b)\b/i);
    const faCol = findCol(/^(?:false\s*alarm\s*rate|false\s*alarms?|fa\s*rate|far|p\s*\(\s*fa\s*\)|fa)$/i, /\b(?:fractional|anisotropy|count|number|n\b|rt\b|ms\b)\b/i);
    const dCol = findCol(/^(?:d['′]|d-?prime|dprime|sensitivity\s*(?:\(d['′]\)|d['′]))$/i);
    const cCol = findCol(/^(?:criterion(?:\s*c)?|response\s*(?:bias|criterion)\s*\(?c\)?|bias\s*\(?c\)?|c)$/i, /\b(?:control|cluster|count|channel|condition|b["″']|br\b)\b/i);
    const aCol = findCol(/^(?:a['′]|a-?prime|aprime|sensitivity\s*\(\s*a['′]\s*\))$/i);
    const prCol = findCol(/^(?:pr|h\s*[-−–]\s*fa|hits?\s*[-−–]\s*fa|corrected\s+recognition)$/i);
    const betaCol = hdr.findIndex((h) => {
      const clean = h.replace(/\s*\([^)]*\)/g, "").trim();
      if (/\b(?:power|band|eeg|hz|regression|std)\b/i.test(h)) return false;
      return /^(?:β|beta|ln\s*β|log\s*β|likelihood\s+ratio\s*(?:\(?β\)?)?)$/i.test(clean);
    });

    const hasExplicitSdt = dCol !== -1 || aCol !== -1 || prCol !== -1 || (hCol !== -1 && faCol !== -1 && /\b(?:hit|false\s+alarm|signal\s+detection|d['′]|criterion)\b/i.test(tblCtx));
    if (hasExplicitSdt && ((hCol !== -1 && faCol !== -1) || aCol !== -1)) {
      const hHdr = hdr[hCol] ?? "";
      const faHdr = hdr[faCol] ?? "";
      const hValsAll = hCol !== -1 ? blk.rows.slice(1).map((r) => parseLeadingNum(r[hCol] ?? "")?.val).filter((v): v is number => v !== undefined) : [];
      const faValsAll = faCol !== -1 ? blk.rows.slice(1).map((r) => parseLeadingNum(r[faCol] ?? "")?.val).filter((v): v is number => v !== undefined) : [];
      const hImplicitPct = hValsAll.length >= 2 && hValsAll.every((v) => v >= 0 && v <= 100) && hValsAll.some((v) => v > 1.5);
      const faImplicitPct = faValsAll.length >= 2 && faValsAll.every((v) => v >= 0 && v <= 100) && faValsAll.some((v) => v > 1.5);
      const hPct = (hCol !== -1 && /%|percent/i.test(hHdr)) || (hImplicitPct && /\brate\b/i.test(hHdr));
      const faPct = (faCol !== -1 && /%|percent/i.test(faHdr)) || (faImplicitPct && /\brate\b/i.test(faHdr));
      const hExplicitRate = hCol !== -1 && (/\b(?:rate|proportion|p\s*\(|%)\b/i.test(hHdr) || (hValsAll.length >= 2 && hValsAll.some((v) => v > 0 && v < 1)));
      const faExplicitRate = faCol !== -1 && (/\b(?:rate|proportion|p\s*\(|%)\b/i.test(faHdr) || (faValsAll.length >= 2 && faValsAll.some((v) => v > 0 && v < 1)));
      const prPct = prCol !== -1 && /%|percent/i.test(hdr[prCol] ?? "");
      for (let r = 1; r < blk.rows.length; r++) {
        const cells = blk.rows[r] ?? [];
        if (cells.length < 2 || /^note\s*[:.]/i.test(cells[0] ?? "")) continue;
        const rowLabel = cells[0] || `Row ${r}`;
        if (/\b(?:p[- ]?val|t[- ]?val|f[- ]?val|diff|change|anova)\b/i.test(rowLabel)) continue;
        const hVal = hCol !== -1 ? parseLeadingNum(cells[hCol] ?? "") : null;
        const faVal = faCol !== -1 ? parseLeadingNum(cells[faCol] ?? "") : null;
        const dVal = dCol !== -1 ? parseLeadingNum(cells[dCol] ?? "") : null;
        const cVal = cCol !== -1 ? parseLeadingNum(cells[cCol] ?? "") : null;
        const aVal = aCol !== -1 ? parseLeadingNum(cells[aCol] ?? "") : null;
        const prVal = prCol !== -1 ? parseLeadingNum(cells[prCol] ?? "") : null;
        const betaVal = betaCol !== -1 ? parseLeadingNum(cells[betaCol] ?? "") : null;
        const rowGroup = isGroupTable || cells.some(hasPlusMinus);
        evaluateSdtRow(
          rowLabel,
          cells.join("\t"),
          hVal,
          hPct,
          hExplicitRate,
          faVal,
          faPct,
          faExplicitRate,
          dVal,
          cVal,
          aVal,
          prVal,
          prPct,
          betaVal,
          rowGroup,
          is2Afc,
          `sdt-col:${blk.startLine}:${r}`,
        );
      }
    }

    let hRow: string[] | null = null;
    let faRow: string[] | null = null;
    let dRow: string[] | null = null;
    let cRow: string[] | null = null;
    let aRow: string[] | null = null;
    let prRow: string[] | null = null;
    let betaRow: string[] | null = null;

    for (const row of blk.rows) {
      const lbl = (row[0] ?? "").trim();
      const lblClean = lbl.replace(/\s*\([^)]*\)/g, "").trim();
      if (/^(?:hit\s*rate|hits?|p\s*\(\s*hit\s*\))$/i.test(lblClean) && !/\b(?:count|number|rt|ms)\b/i.test(lbl)) hRow = row;
      else if (/^(?:false\s*alarm\s*rate|false\s*alarms?|fa\s*rate|p\s*\(\s*fa\s*\))$/i.test(lblClean) && !/\b(?:count|number|rt|ms)\b/i.test(lbl)) faRow = row;
      else if (/^(?:d['′]|d-?prime|dprime|sensitivity\s*d['′])$/i.test(lblClean)) dRow = row;
      else if (/^(?:criterion(?:\s*c)?|response\s*(?:bias|criterion)\s*\(?c\)?|bias\s*\(?c\)?)$/i.test(lblClean) && !/\b(?:b["″']|br)\b/i.test(lbl)) cRow = row;
      else if (/^(?:a['′]|a-?prime|aprime)$/i.test(lblClean)) aRow = row;
      else if (/^(?:pr|h\s*[-−–]\s*fa|corrected\s+recognition)$/i.test(lblClean)) prRow = row;
      else if (/^(?:β|beta|likelihood\s+ratio)$/i.test(lblClean) && dRow) betaRow = row;
    }

    if (hRow && faRow && (dRow || cRow || aRow || prRow || betaRow)) {
      const hPct = /%|percent/i.test(hRow[0] ?? "");
      const faPct = /%|percent/i.test(faRow[0] ?? "");
      const hExplicitRate = /\b(?:rate|proportion|p\s*\(|%)\b/i.test(hRow[0] ?? "");
      const faExplicitRate = /\b(?:rate|proportion|p\s*\(|%)\b/i.test(faRow[0] ?? "");
      const prPct = prRow ? /%|percent/i.test(prRow[0] ?? "") : false;
      const maxCols = Math.max(hRow.length, faRow.length);
      for (let c = 1; c < maxCols; c++) {
        const colLbl = hdr[c] || `Col ${c}`;
        if (STAT_OR_DIFF_HEADER.test(colLbl)) continue;
        const hVal = parseLeadingNum(hRow[c] ?? "");
        const faVal = parseLeadingNum(faRow[c] ?? "");
        const dVal = dRow ? parseLeadingNum(dRow[c] ?? "") : null;
        const cVal = cRow ? parseLeadingNum(cRow[c] ?? "") : null;
        const aVal = aRow ? parseLeadingNum(aRow[c] ?? "") : null;
        const prVal = prRow ? parseLeadingNum(prRow[c] ?? "") : null;
        const betaVal = betaRow ? parseLeadingNum(betaRow[c] ?? "") : null;
        const colCells = [hRow[c], faRow[c], dRow?.[c], cRow?.[c]].filter(Boolean).join(" | ");
        const colGroup = isGroupTable || hasPlusMinus(colCells);
        evaluateSdtRow(
          colLbl,
          colCells,
          hVal,
          hPct,
          hExplicitRate,
          faVal,
          faPct,
          faExplicitRate,
          dVal,
          cVal,
          aVal,
          prVal,
          prPct,
          betaVal,
          colGroup,
          is2Afc,
          `sdt-row:${blk.startLine}:${c}`,
        );
      }
    }
  }

  const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
  for (const sent of sentences) {
    if (sent.length < 25 || sent.length > 700) continue;
    if (!/\bhit\s+rate\b/i.test(sent) || !/\bfalse\s+alarm\s+rate\b/i.test(sent)) continue;
    const hM = sent.match(/\bhit\s+rate\s*(?:of|was|is|=|:)\s*(\d+(?:\.\d+)?|\.\d+)\s*(%?)/i);
    const faM = sent.match(/\bfalse\s+alarm\s+rate\s*(?:of|was|is|=|:)\s*(\d+(?:\.\d+)?|\.\d+)\s*(%?)/i);
    const dM = sent.match(/\b(?:d['′]|d-?prime)\s*(?:of|was|is|=|:)\s*([+-−–—]?(?:\d+(?:\.\d+)?|\.\d+))/i);
    const cM = sent.match(/\bcriterion\s*(?:c\s*)?(?:of|was|is|=|:)\s*([+-−–—]?(?:\d+(?:\.\d+)?|\.\d+))/i);
    if (!hM?.[1] || !faM?.[1] || (!dM?.[1] && !cM?.[1])) continue;
    const hVal = parseNum(`${hM[1]}${hM[2] ?? ""}`);
    const faVal = parseNum(`${faM[1]}${faM[2] ?? ""}`);
    const dVal = dM?.[1] ? parseNum(dM[1]) : null;
    const cVal = cM?.[1] ? parseNum(cM[1]) : null;
    if (!hVal || !faVal) continue;
    const isGroup = /\b(?:mean|average|±|SD|SE|participants|subjects|group)\b/i.test(sent);
    evaluateSdtRow(
      "prose SDT",
      sent,
      hVal,
      Boolean(hM[2]),
      true,
      faVal,
      Boolean(faM[2]),
      true,
      dVal,
      cVal,
      null,
      null,
      false,
      null,
      isGroup,
      is2AfcDoc || /\b(?:2afc|forced[- ]?choice)\b/i.test(sent),
      `sdt-prose:${hVal.raw}:${faVal.raw}:${dVal?.raw ?? ""}:${cVal?.raw ?? ""}`,
    );
  }

  return findings;
}

function scanNeuroDtiTensorImpl(shared: SharedNeuroContext): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = shared.norm;
  if (
    !/\b(?:diffusivit(?:y|ies)|DTI|diffusion\s+tensor|fractional\s+anisotropy|radial\s+diffusivity|axial\s+diffusivity|mean\s+diffusivity|TBSS|tractography)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const blocks = getSharedBlocks(shared);

  const checkDtiTuple = (
    rowLabel: string,
    excerpt: string,
    adNum: NumVal | null,
    adScale: number,
    rdNum: NumVal | null,
    rdScale: number,
    mdNum: NumVal | null,
    mdScale: number,
    faNum: NumVal | null,
    faScale: number,
    l1Num: NumVal | null,
    l2Num: NumVal | null,
    l3Num: NumVal | null,
    isMedian: boolean,
    keyPrefix: string,
  ) => {
    if (
      faNum &&
      !faNum.isPercent &&
      faScale === 1 &&
      !/\b(?:to|ci|sd|sds|beta|β|wilks|cnn|count|coef|variation|loading|est)\b|Δ|[*†]/i.test(`${rowLabel} ${excerpt}`)
    ) {
      const looksIntCount = Number.isInteger(faNum.val) && faNum.val >= 2;
      const looksNegCorrOrBeta = faNum.val < 0 && !hasPlusMinus(excerpt);
      const looksStatCol = Math.abs(faNum.val) > 1.5 && !hasPlusMinus(excerpt);
      if (!looksIntCount && !looksNegCorrOrBeta && !looksStatCol && (faNum.val < -0.005 || faNum.val > 1.005) && Math.abs(faNum.val) < 10) {
        pushFinding(`${keyPrefix}:fabound:${faNum.raw}`, {
          id: `neuro-dti-${findings.length + 1}`,
          detector: "neuro_dti_tensor",
          label: `DTI Fractional Anisotropy (FA) outside [0, 1] (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 220),
          reported: `FA = ${faNum.raw}`,
          computed: "FA ∈ [0, 1]",
          explanation: `Fractional anisotropy is strictly bounded in [0, 1]; reported FA = ${faNum.raw} violates theoretical tensor bounds.`,
          assumption: "Raw unscaled Fractional Anisotropy on [0, 1] (not z-scored, percent change, or ×1000 integer scale).",
        });
      }
    }

    if (l1Num && l2Num && l3Num && l1Num.val >= 0 && l2Num.val >= 0 && l3Num.val >= 0) {
      const l1 = l1Num.val;
      const l2 = l2Num.val;
      const l3 = l3Num.val;
      if (mdNum && !isMedian) {
        const expMd = computeDtiMdFromEigenvalues(l1, l2, l3);
        const tol = (l1Num.halfUlp + l2Num.halfUlp + l3Num.halfUlp) / 3 + mdNum.halfUlp + Math.max(0.015 * Math.abs(expMd), 1e-5);
        if (Math.abs(mdNum.val - expMd) > tol) {
          pushFinding(`${keyPrefix}:eig-md:${l1Num.raw}:${l2Num.raw}:${l3Num.raw}:${mdNum.raw}`, {
            id: `neuro-dti-${findings.length + 1}`,
            detector: "neuro_dti_tensor",
            label: `DTI Mean Diffusivity contradicts eigenvalues (λ₁ + λ₂ + λ₃)/3 (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 220),
            reported: `λ₁ = ${l1Num.raw}, λ₂ = ${l2Num.raw}, λ₃ = ${l3Num.raw}, MD = ${mdNum.raw}`,
            computed: `MD = (λ₁ + λ₂ + λ₃)/3 = ${expMd.toFixed(Math.max(3, mdNum.decimals))}`,
            explanation: `Mean diffusivity is the exact linear mean of the three tensor eigenvalues: (${l1Num.raw} + ${l2Num.raw} + ${l3Num.raw})/3 = ${expMd.toFixed(4)}, contradicting reported MD = ${mdNum.raw}.`,
            assumption: "All eigenvalues and MD reported in the same diffusivity units.",
          });
        }
      }
      if (faNum && !faNum.isPercent && faScale === 1 && !isMedian && l1 + l2 + l3 > 0) {
        const expFa = computeDtiFaFromEigenvalues(l1, l2, l3);
        const tol = faNum.halfUlp + 0.04;
        if (Number.isFinite(expFa) && Math.abs(faNum.val - expFa) > tol && !hasPlusMinus(excerpt)) {
          pushFinding(`${keyPrefix}:eig-fa:${l1Num.raw}:${l2Num.raw}:${l3Num.raw}:${faNum.raw}`, {
            id: `neuro-dti-${findings.length + 1}`,
            detector: "neuro_dti_tensor",
            label: `DTI Fractional Anisotropy contradicts reported eigenvalues (${rowLabel})`,
            severity: "HIGH",
            excerpt: excerpt.slice(0, 220),
            reported: `λ₁ = ${l1Num.raw}, λ₂ = ${l2Num.raw}, λ₃ = ${l3Num.raw}, FA = ${faNum.raw}`,
            computed: `FA = ${expFa.toFixed(3)}`,
            explanation: `Computing FA directly from (λ₁, λ₂, λ₃) = (${l1Num.raw}, ${l2Num.raw}, ${l3Num.raw}) yields ${expFa.toFixed(3)}, contradicting reported FA = ${faNum.raw}.`,
            assumption: "Single-tensor or ROI eigenvalues co-reported with FA.",
          });
        }
      }
    }

    if (adNum && rdNum && mdNum) {
      if (adNum.isPercent || rdNum.isPercent || mdNum.isPercent) return;
      if (/\b(?:ci:|to\s+-?\d|p\s*[<=]|%)\b/i.test(excerpt)) return;
      if (/\(\s*-?\d+(?:\.\d+)?\s*(?:,|–|-)\s*-?\d+(?:\.\d+)?\s*\)/.test(excerpt)) return;
      const ad = adNum.val * adScale;
      const rd = rdNum.val * rdScale;
      const md = mdNum.val * mdScale;
      if (ad <= 0 || rd <= 0 || md <= 0) return;

      const adUlp = adNum.halfUlp * adScale;
      const rdUlp = rdNum.halfUlp * rdScale;
      const mdUlp = mdNum.halfUlp * mdScale;

      const expMd = computeDtiMd(ad, rd);
      const expLo = ((ad - adUlp) + 2 * (rd - rdUlp)) / 3;
      const expHi = ((ad + adUlp) + 2 * (rd + rdUlp)) / 3;

      if (ad < rd - (adUlp + rdUlp) - 0.03 * Math.max(ad, rd)) {
        const mdMatchesLinear = md >= expLo - 0.03 * expMd && md <= expHi + 0.03 * expMd;
        const looksScaleShift = rd / ad > 2.5 || ad / rd > 2.5;
        const looksStatOrDiff =
          looksScaleShift ||
          !hasPlusMinus(excerpt) ||
          (ad < 0.1 && rd < 0.1 && md < 0.1) ||
          (ad > 5 && rd > 5 && md > 5 && adScale === 1);
        if (!mdMatchesLinear && !looksStatOrDiff) {
          pushFinding(`${keyPrefix}:ad-lt-rd:${adNum.raw}:${rdNum.raw}`, {
            id: `neuro-dti-${findings.length + 1}`,
            detector: "neuro_dti_tensor",
            label: `DTI Axial Diffusivity is smaller than Radial Diffusivity (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 220),
            reported: `AD = ${adNum.raw}, RD = ${rdNum.raw}, MD = ${mdNum.raw}`,
            computed: "AD = λ₁ ≥ MD ≥ RD = (λ₂ + λ₃)/2",
            explanation: `Because diffusion tensor eigenvalues are ordered λ₁ ≥ λ₂ ≥ λ₃ ≥ 0, Axial Diffusivity (AD = ${adNum.raw}) can never be less than Radial Diffusivity (RD = ${rdNum.raw}).`,
            assumption: "AD, RD, and MD reported in identical physical diffusivity units.",
          });
        }
        return;
      }

      if (!isMedian) {
        const looksPOrStatTriple =
          !hasPlusMinus(excerpt) &&
          ((ad < 0.05 && rd < 0.05 && md < 0.05) ||
            (ad <= 1 && rd <= 1 && md <= 1 && /[*†‡]/.test(excerpt)) ||
            (ad > 0.01 && ad < 1 && rd > 0.01 && rd < 1 && md > 0.01 && md < 1 && adScale === 1 && !/\b(?:mm\s*[²2]\s*\/\s*s|diffusivity|eigenvalue)\b/i.test(rowLabel)) ||
            (Number.isInteger(adNum.val) && Number.isInteger(rdNum.val) && Number.isInteger(mdNum.val) && Math.max(adNum.val, rdNum.val, mdNum.val) >= 5));
        if (looksPOrStatTriple) return;
        const relTol = Math.max(0.03 * expMd, mdUlp + 1e-6);
        if (md < expLo - relTol || md > expHi + relTol) {
          const pctErr = (Math.abs(md - expMd) / expMd) * 100;
          if (pctErr > 5.2 && (pctErr > 8.5 || mdNum.decimals >= 2)) {
            const dispExp = expMd / mdScale;
            const dec = Math.max(3, mdNum.decimals);
            pushFinding(`${keyPrefix}:md-linear:${adNum.raw}:${rdNum.raw}:${mdNum.raw}`, {
              id: `neuro-dti-${findings.length + 1}`,
              detector: "neuro_dti_tensor",
              label: `DTI Mean Diffusivity contradicts (AD + 2·RD)/3 (${rowLabel})`,
              severity: pctErr > 10 ? "CRITICAL" : "HIGH",
              excerpt: excerpt.slice(0, 220),
              reported: `AD = ${adNum.raw}, RD = ${rdNum.raw}, MD = ${mdNum.raw}`,
              computed: `MD = (AD + 2·RD)/3 = ${dispExp.toFixed(dec)} (${pctErr.toFixed(1)}% discrepancy)`,
              explanation: `Because MD = (λ₁ + λ₂ + λ₃)/3 = (AD + 2·RD)/3 is an exact linear identity (invariant even under group averaging), AD = ${adNum.raw} and RD = ${rdNum.raw} require MD = ${dispExp.toFixed(dec)}, contradicting reported MD = ${mdNum.raw}.`,
              assumption: "AD, RD, and MD are arithmetic means (not medians) in identical diffusivity units.",
            });
          }
        }
      }
    }
  };

  for (const blk of blocks) {
    const tblCtx = `${blk.caption} ${blk.rows[0]?.join(" ") ?? ""} ${blk.foot}`;
    if (
      !/\b(?:diffusivit(?:y|ies)|diffusion\s+metric|DTI|fractional\s+anisotropy|radial|axial|mean\s+diffusivity|eigenvalue|white\s+matter|tract|corpus\s+callosum|fasciculus|corona\s+radiata|capsul|TBSS)\b/i.test(
        tblCtx,
      )
    ) {
      continue;
    }
    if (
      /\b(?:z[- ]?score|standardi[sz]ed|percent\s+change|%\s*change|annuali[sz]ed|progression\s+rates?|%\s*\/\s*year|percentage\s+of\s+|data\s+are\s+given\s+as\s+percentage|p[- ]?values?\s+(?:shown|for|of)|fdr\s+estimated|association\s+between\s+diffusion\s+parameters\s+and|correlation|regression|effect\s+size|cohen|beta|slope|t[- ]?value|f[- ]?value|noddi|generalized\s+q[- ]?imaging|nrmse|sensitivity|specificity|voxel\s+count|number\s+of\s+voxels)\b/i.test(
        `${blk.caption} ${blk.foot}`,
      )
    ) {
      continue;
    }

    const isMedian = /\b(?:median|iqr|interquartile)\b/i.test(tblCtx);
    const hdr = blk.rows[0] ?? [];
    const subHdr = blk.rows[1] ?? [];
    const hasSubHdr = isRealSubHeader(subHdr);

    const effHdrs: string[] = [];
    const maxC = Math.max(hdr.length, hasSubHdr ? subHdr.length : 0);
    let lastTop = "";
    for (let c = 0; c < maxC; c++) {
      const top = hdr[c] ?? "";
      if (top) lastTop = top;
      const sub = hasSubHdr ? (subHdr[c] ?? "") : "";
      effHdrs.push(hasSubHdr ? `${top || lastTop} ${sub}`.trim() : top);
    }

    const matchDtiMetric = (h: string): "AD" | "RD" | "MD" | "FA" | "L1" | "L2" | "L3" | null => {
      if (STAT_OR_DIFF_HEADER.test(h)) return null;
      const clean = h.replace(/\s*\([^)]*\)/g, "").trim();
      if (/^(?:λ\s*1|lambda\s*1|e1)$/i.test(clean)) return "L1";
      if (/^(?:λ\s*2|lambda\s*2|e2)$/i.test(clean)) return "L2";
      if (/^(?:λ\s*3|lambda\s*3|e3)$/i.test(clean)) return "L3";
      if (/^(?:AD|AxD|axial\s+diffusivity|λ\s*∥)$/i.test(clean)) return "AD";
      if (/^(?:RD|radial\s+diffusivity|λ\s*⊥)$/i.test(clean)) return "RD";
      if (/^(?:MD|ADC|mean\s+diffusivity)$/i.test(clean)) return "MD";
      if (/^(?:FA|fractional\s+anisotropy)$/i.test(clean)) return "FA";
      return null;
    };

    const metricCols: Array<{ col: number; metric: "AD" | "RD" | "MD" | "FA" | "L1" | "L2" | "L3"; group: string; scale: number }> = [];
    for (let c = 0; c < effHdrs.length; c++) {
      const fullH = effHdrs[c] ?? "";
      const subH = hasSubHdr ? (subHdr[c] ?? "") : fullH;
      const topH = hdr[c] ?? "";
      let m = matchDtiMetric(subH);
      let grp = hasSubHdr ? (topH || lastTop) : "default";
      if (!m && hasSubHdr) {
        m = matchDtiMetric(topH);
        grp = subH || "default";
      }
      if (!m) m = matchDtiMetric(fullH);
      if (m) {
        const scale = getHeaderScaleFactor(fullH);
        metricCols.push({ col: c, metric: m, group: grp.toLowerCase(), scale });
      }
    }

    const groups = new Map<string, typeof metricCols>();
    for (const mc of metricCols) {
      const list = groups.get(mc.group) ?? [];
      list.push(mc);
      groups.set(mc.group, list);
    }

    const dataStart = hasSubHdr ? 2 : 1;
    for (const [grpName, cols] of groups) {
      const adC = cols.find((x) => x.metric === "AD");
      const rdC = cols.find((x) => x.metric === "RD");
      const mdC = cols.find((x) => x.metric === "MD");
      const faC = cols.find((x) => x.metric === "FA");
      const l1C = cols.find((x) => x.metric === "L1");
      const l2C = cols.find((x) => x.metric === "L2");
      const l3C = cols.find((x) => x.metric === "L3");
      if (!(adC && rdC && mdC) && !(l1C && l2C && l3C) && !faC) continue;

      const faNumsAll = faC
        ? blk.rows
            .slice(dataStart)
            .map((r) => parseLeadingNum(r[faC.col] ?? "")?.val)
            .filter((v): v is number => v !== undefined)
        : [];
      const faLooksScaled1000 = faNumsAll.length >= 2 && faNumsAll.every((v) => v > 50 && v <= 1000);

      for (let r = dataStart; r < blk.rows.length; r++) {
        const cells = blk.rows[r] ?? [];
        if (cells.length < 2 || /^note\s*[:.]/i.test(cells[0] ?? "")) continue;
        const rowLabel = cells[0] || `Row ${r}`;
        if (ROW_SKIP_CUE.test(rowLabel) || (cells[1] && ROW_SKIP_CUE.test(cells[1]))) continue;
        if (STAT_OR_DIFF_HEADER.test(grpName)) continue;

        const adV = adC ? parseLeadingNum(cells[adC.col] ?? "") : null;
        const rdV = rdC ? parseLeadingNum(cells[rdC.col] ?? "") : null;
        const mdV = mdC ? parseLeadingNum(cells[mdC.col] ?? "") : null;
        const faV = faC && !faLooksScaled1000 ? parseLeadingNum(cells[faC.col] ?? "") : null;
        const l1V = l1C ? parseLeadingNum(cells[l1C.col] ?? "") : null;
        const l2V = l2C ? parseLeadingNum(cells[l2C.col] ?? "") : null;
        const l3V = l3C ? parseLeadingNum(cells[l3C.col] ?? "") : null;

        checkDtiTuple(
          grpName === "default" ? rowLabel : `${rowLabel} (${grpName})`,
          cells.join("\t"),
          adV,
          adC?.scale ?? 1,
          rdV,
          rdC?.scale ?? 1,
          mdV,
          mdC?.scale ?? 1,
          faV,
          faC?.scale ?? 1,
          l1V,
          l2V,
          l3V,
          isMedian,
          `dti-col:${blk.startLine}:${grpName}:${r}`,
        );
      }
    }

    const rowMap = new Map<string, { ad?: string[]; rd?: string[]; md?: string[]; fa?: string[]; l1?: string[]; l2?: string[]; l3?: string[]; startCol: number }>();
    let currentSection = "main";
    for (let r = dataStart; r < blk.rows.length; r++) {
      const row = blk.rows[r] ?? [];
      const rawLbl = (row[0] ?? "").trim();
      const nonEmpty = row.filter((c) => c !== "").length;
      const m = matchDtiMetric(rawLbl);
      if (!m && nonEmpty === 1 && rawLbl.length >= 2) {
        currentSection = rawLbl;
        continue;
      }
      if (!m) {
        const subM = row[1] ? matchDtiMetric(row[1]) : null;
        if (subM) {
          const secKey = rawLbl || currentSection;
          if (rawLbl) currentSection = rawLbl;
          const entry = rowMap.get(secKey) ?? { startCol: 2 };
          if (subM === "AD") entry.ad = row;
          else if (subM === "RD") entry.rd = row;
          else if (subM === "MD") entry.md = row;
          else if (subM === "FA") entry.fa = row;
          else if (subM === "L1") entry.l1 = row;
          else if (subM === "L2") entry.l2 = row;
          else if (subM === "L3") entry.l3 = row;
          rowMap.set(secKey, entry);
        }
        continue;
      }
      const subStub = (row[1] ?? "").trim();
      const hasTextSubCol = subStub !== "" && !parseLeadingNum(subStub);
      if (hasTextSubCol && ROW_SKIP_CUE.test(subStub)) continue;
      const secKey = hasTextSubCol ? `${currentSection}::${subStub}` : currentSection;
      const entry = rowMap.get(secKey) ?? { startCol: hasTextSubCol ? 2 : 1 };
      if (m === "AD") entry.ad = row;
      else if (m === "RD") entry.rd = row;
      else if (m === "MD") entry.md = row;
      else if (m === "FA") entry.fa = row;
      else if (m === "L1") entry.l1 = row;
      else if (m === "L2") entry.l2 = row;
      else if (m === "L3") entry.l3 = row;
      rowMap.set(secKey, entry);
    }

    for (const [sec, entry] of rowMap) {
      if (!(entry.ad && entry.rd && entry.md) && !(entry.l1 && entry.l2 && entry.l3)) continue;
      const adScale = getHeaderScaleFactor(entry.ad?.[0] ?? entry.ad?.[1] ?? "");
      const rdScale = getHeaderScaleFactor(entry.rd?.[0] ?? entry.rd?.[1] ?? "");
      const mdScale = getHeaderScaleFactor(entry.md?.[0] ?? entry.md?.[1] ?? "");
      const faScale = getHeaderScaleFactor(entry.fa?.[0] ?? entry.fa?.[1] ?? "");
      const colMax = Math.max(entry.ad?.length ?? 0, entry.rd?.length ?? 0, entry.md?.length ?? 0, entry.l1?.length ?? 0);
      for (let c = entry.startCol; c < colMax; c++) {
        const colLbl = effHdrs[c] || hdr[c] || `Col ${c}`;
        const subLbl = hasSubHdr ? (subHdr[c] ?? "") : "";
        if (STAT_OR_DIFF_HEADER.test(colLbl) || (subLbl && STAT_OR_DIFF_HEADER.test(subLbl))) continue;
        if (/\b(?:p[- ]?val|f[- ]?val|t[- ]?val|sd|se|iqr|pv|%\s*diff)\b/i.test(colLbl)) continue;
        const adRaw = entry.ad?.[c] ?? "";
        const rdRaw = entry.rd?.[c] ?? "";
        const mdRaw = entry.md?.[c] ?? "";
        if (/[<>≤≥]/.test(`${adRaw} ${rdRaw} ${mdRaw}`)) continue;
        if (/\b(?:t|f|p|r)\s*=/.test(`${adRaw} ${rdRaw} ${mdRaw}`)) continue;
        const adV = entry.ad ? parseLeadingNum(adRaw) : null;
        const rdV = entry.rd ? parseLeadingNum(rdRaw) : null;
        const mdV = entry.md ? parseLeadingNum(mdRaw) : null;
        const faV = entry.fa ? parseLeadingNum(entry.fa[c] ?? "") : null;
        const l1V = entry.l1 ? parseLeadingNum(entry.l1[c] ?? "") : null;
        const l2V = entry.l2 ? parseLeadingNum(entry.l2[c] ?? "") : null;
        const l3V = entry.l3 ? parseLeadingNum(entry.l3[c] ?? "") : null;
        const excerpt = `AD: ${adRaw} | RD: ${rdRaw} | MD: ${mdRaw}`;
        checkDtiTuple(
          sec === "main" ? colLbl : `${sec} — ${colLbl}`,
          excerpt,
          adV,
          adScale,
          rdV,
          rdScale,
          mdV,
          mdScale,
          faV,
          faScale,
          l1V,
          l2V,
          l3V,
          isMedian,
          `dti-row:${blk.startLine}:${sec}:${c}`,
        );
      }
    }
  }

  return findings;
}

function scanNeuroFmriClusterImpl(shared: SharedNeuroContext): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = shared.norm;
  if (
    !/\b(?:MNI|Talairach|fMRI|VBM|voxel|cluster|FWE|FDR|SPM|FSL|AFNI|Brodmann|hemisphere|activation|gray\s+matter|grey\s+matter|BOLD)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const isNonHumanDoc =
    /\b(?:rat\s+brain|mouse\s+brain|mice|rodent|macaque|rhesus|marmoset|zebrafish|c\.\s*elegans|drosophila|canine|porcine|paxinos|allen\s+brain\s+atlas)\b/i.test(
      norm,
    );

  const blocks = getSharedBlocks(shared);

  for (const blk of blocks) {
    const tblCtx = `${blk.caption} ${blk.rows[0]?.join(" ") ?? ""} ${blk.foot}`;
    const hdr = blk.rows[0] ?? [];
    const subHdr = blk.rows[1] ?? [];
    const hasSubHdr = isRealSubHeader(subHdr);

    const effHdrs: string[] = [];
    const maxC = Math.max(hdr.length, hasSubHdr ? subHdr.length : 0);
    let lastTop = "";
    for (let c = 0; c < maxC; c++) {
      const top = hdr[c] ?? "";
      if (top) lastTop = top;
      const sub = hasSubHdr ? (subHdr[c] ?? "") : "";
      effHdrs.push(hasSubHdr ? `${top || lastTop} ${sub}`.trim() : top);
    }

    const dataStart = hasSubHdr ? 2 : 1;
    const dataRows = blk.rows.slice(dataStart);
    if (dataRows.length === 0) continue;

    const isNeuroTable =
      /\b(?:MNI|Talairach|cluster|voxel|Brodmann|BA\b|hemisphere|peak|FWE|FDR|gyrus|cortex|lobe|hippocampus|amygdala|cerebellum|thalamus|putamen|caudate|insula|precuneus|cingulate)\b/i.test(
        `${tblCtx} ${dataRows.slice(0, 5).map((r) => r[0] ?? "").join(" ")}`,
      );
    if (!isNeuroTable) continue;

    const kCol = effHdrs.findIndex((h) =>
      /\b(?:k\s*e?|cluster\s*size|voxels?|extent|no\.\s*of\s*voxels?|#\s*voxels?)\b/i.test(h) &&
      !/\b(?:mm|cm|ml|vol|p[- ]?val|fwe|fdr|coord|mni|talairach)\b/i.test(h),
    );
    const volCol = effHdrs.findIndex((h, idx) => {
      if (idx === kCol) return false;
      return /\b(?:mm\s*[³3]|cm\s*[³3]|ml|volume\s*\(\s*(?:mm|cm|ml)|cluster\s+volume)\b/i.test(h);
    });

    if (kCol !== -1 && volCol !== -1) {
      const volHdr = effHdrs[volCol] ?? "";
      const volMult = /\b(?:cm\s*[³3]|ml)\b/i.test(volHdr) ? 1000 : 1;
      const pairs: Array<{ rowIdx: number; label: string; k: NumVal; vRaw: NumVal; vMm3: number; vMm3Ulp: number; ratio: number; rawLine: string }> = [];
      for (let r = 0; r < dataRows.length; r++) {
        const cells = dataRows[r] ?? [];
        const kVal = parseNum(cells[kCol] ?? "");
        const vVal = parseNum(cells[volCol] ?? "");
        if (!kVal || !vVal || !Number.isInteger(kVal.val) || kVal.val < 3 || vVal.val <= 0) continue;
        const vMm3 = vVal.val * volMult;
        const vMm3Ulp = vVal.halfUlp * volMult;
        pairs.push({
          rowIdx: r,
          label: cells[0] || `Cluster ${r + 1}`,
          k: kVal,
          vRaw: vVal,
          vMm3,
          vMm3Ulp,
          ratio: vMm3 / kVal.val,
          rawLine: cells.join("\t"),
        });
      }

      if (pairs.length >= 3) {
        const sortedRatios = pairs.map((p) => p.ratio).toSorted((a, b) => a - b);
        const medianRatio = sortedRatios[Math.floor(sortedRatios.length / 2)] ?? 0;
        if (medianRatio > 0.05 && medianRatio <= 250) {
          const inliers = pairs.filter((p) => {
            const expV = p.k.val * medianRatio;
            const tol = Math.max(p.vMm3Ulp * 2.5, 0.025 * expV, 0.5);
            return Math.abs(p.vMm3 - expV) <= tol;
          });
          if (inliers.length >= 2 && inliers.length / pairs.length >= 0.6) {
            const voxVol = inliers.reduce((acc, p) => acc + p.vMm3, 0) / inliers.reduce((acc, p) => acc + p.k.val, 0);
            for (const p of pairs) {
              const expV = p.k.val * voxVol;
              const tol = Math.max(p.vMm3Ulp * 2.5, 0.06 * expV, 1.5);
              if (Math.abs(p.vMm3 - expV) > tol) {
                const expDisp = expV / volMult;
                const unit = volMult === 1000 ? "cm³" : "mm³";
                pushFinding(`fmri-voxvol:${blk.startLine}:${p.rowIdx}:${p.k.raw}:${p.vRaw.raw}`, {
                  id: `neuro-fmri-${findings.length + 1}`,
                  detector: "neuro_fmri_cluster",
                  label: `Cluster volume contradicts voxel count k × voxel volume (${p.label})`,
                  severity: Math.abs(p.vMm3 - expV) / expV > 0.2 ? "CRITICAL" : "HIGH",
                  excerpt: p.rawLine.slice(0, 220),
                  reported: `k = ${p.k.raw} voxels, Volume = ${p.vRaw.raw} ${unit} (${p.ratio.toFixed(2)} mm³/voxel)`,
                  computed: `Expected ${expDisp.toFixed(Math.max(1, p.vRaw.decimals))} ${unit} at table voxel volume ${voxVol.toFixed(3)} mm³/voxel (${inliers.length}/${pairs.length} clusters exact)`,
                  explanation: `${inliers.length} of ${pairs.length} clusters in this table share an exact voxel volume of ${voxVol.toFixed(3)} mm³/voxel; k = ${p.k.raw} voxels therefore yields ${expDisp.toFixed(2)} ${unit}, contradicting reported ${p.vRaw.raw} ${unit}.`,
                  assumption: "All clusters in the same statistical map share a uniform voxel resolution.",
                });
              }
            }
          }
        }
      } else if (pairs.length >= 1) {
        const voxMatch = tblCtx.match(/(\d+(?:\.\d+)?)\s*[×x]\s*(\d+(?:\.\d+)?)\s*[×x]\s*(\d+(?:\.\d+)?)\s*mm/i);
        if (voxMatch?.[1] && voxMatch[2] && voxMatch[3]) {
          const voxVol = Number(voxMatch[1]) * Number(voxMatch[2]) * Number(voxMatch[3]);
          if (voxVol > 0.05 && voxVol <= 125) {
            for (const p of pairs) {
              const expV = p.k.val * voxVol;
              const tol = Math.max(p.vMm3Ulp * 2.5, 0.06 * expV, 1.5);
              if (Math.abs(p.vMm3 - expV) > tol) {
                const expDisp = expV / volMult;
                const unit = volMult === 1000 ? "cm³" : "mm³";
                pushFinding(`fmri-voxvol-explicit:${blk.startLine}:${p.rowIdx}:${p.k.raw}:${p.vRaw.raw}`, {
                  id: `neuro-fmri-${findings.length + 1}`,
                  detector: "neuro_fmri_cluster",
                  label: `Cluster volume contradicts stated voxel size (${p.label})`,
                  severity: "HIGH",
                  excerpt: p.rawLine.slice(0, 220),
                  reported: `k = ${p.k.raw} voxels, Volume = ${p.vRaw.raw} ${unit}`,
                  computed: `${p.k.raw} × ${voxVol.toFixed(3)} mm³ = ${expDisp.toFixed(Math.max(1, p.vRaw.decimals))} ${unit}`,
                  explanation: `With stated voxel resolution ${voxMatch[1]}×${voxMatch[2]}×${voxMatch[3]} mm³ (${voxVol.toFixed(3)} mm³/voxel), k = ${p.k.raw} voxels equals ${expDisp.toFixed(2)} ${unit}, contradicting ${p.vRaw.raw} ${unit}.`,
                  assumption: "Table cluster volume uses the stated voxel dimensions in the table caption.",
                });
              }
            }
          }
        }
      }
    }

    let xCol = -1;
    let yCol = -1;
    let zCoordCol = -1;
    for (let c = 0; c + 2 < effHdrs.length; c++) {
      const h0 = (hasSubHdr ? subHdr[c] ?? "" : hdr[c] ?? "").trim().toLowerCase();
      const h1 = (hasSubHdr ? subHdr[c + 1] ?? "" : hdr[c + 1] ?? "").trim().toLowerCase();
      const h2 = (hasSubHdr ? subHdr[c + 2] ?? "" : hdr[c + 2] ?? "").trim().toLowerCase();
      const e0 = (effHdrs[c] ?? "").trim().toLowerCase();
      const e1 = (effHdrs[c + 1] ?? "").trim().toLowerCase();
      const e2 = (effHdrs[c + 2] ?? "").trim().toLowerCase();
      const isX = /^(?:(?:mni|talairach)\s+)?x(?:\s*\(mm\))?$/.test(h0) || /^(?:(?:mni|talairach)\s+)?x(?:\s*\(mm\))?$/.test(e0);
      const isY = /^(?:(?:mni|talairach)\s+)?y(?:\s*\(mm\))?$/.test(h1) || /^(?:(?:mni|talairach)\s+)?y(?:\s*\(mm\))?$/.test(e1);
      const isZ = /^(?:(?:mni|talairach)\s+)?z(?:\s*\(mm\))?$/.test(h2) || /^(?:(?:mni|talairach)\s+)?z(?:\s*\(mm\))?$/.test(e2);
      if (isX && isY && isZ) {
        xCol = c;
        yCol = c + 1;
        zCoordCol = c + 2;
        break;
      }
    }

    if (
      !isNonHumanDoc &&
      xCol !== -1 &&
      yCol !== -1 &&
      zCoordCol !== -1 &&
      /\b(?:MNI|Talairach)\b/i.test(tblCtx) &&
      !/\b(?:voxel\s+coord|matrix\s+coord|index|indices|pixel)\b/i.test(tblCtx)
    ) {
      const sections: Array<Array<{ r: number; cells: string[]; xV: NumVal; yV: NumVal; zV: NumVal }>> = [[]];
      for (let r = 0; r < dataRows.length; r++) {
        const cells = dataRows[r] ?? [];
        const isRepeatedHdr =
          /^(?:x|y|z)$/i.test((cells[xCol] ?? "").trim()) &&
          /^(?:x|y|z)$/i.test((cells[yCol] ?? "").trim());
        if (isRepeatedHdr) {
          sections.push([]);
          continue;
        }
        const xV = parseNum(cells[xCol] ?? "");
        const yV = parseNum(cells[yCol] ?? "");
        const zV = parseNum(cells[zCoordCol] ?? "");
        if (
          xV &&
          yV &&
          zV &&
          Math.abs(xV.val) <= 5000 &&
          Math.abs(yV.val) <= 5000 &&
          Math.abs(zV.val) <= 5000
        ) {
          sections[sections.length - 1]?.push({ r, cells, xV, yV, zV });
        }
      }
      for (const parsedCoords of sections) {
        if (parsedCoords.length === 0) continue;
        const hasNegativeCoord = parsedCoords.some((c) => c.xV.val < 0 || c.yV.val < 0 || c.zV.val < 0);
        const looksLikeFslVoxelIndices =
          !hasNegativeCoord &&
          parsedCoords.every(
            (c) =>
              c.xV.val >= 0 &&
              c.xV.val <= 182 &&
              c.yV.val >= 0 &&
              c.yV.val <= 218 &&
              c.zV.val >= 0 &&
              c.zV.val <= 182,
          );
        const looksLikeShiftedVolCol = parsedCoords.length >= 3 && parsedCoords.every((c) => c.xV.val > 250);
        if (!looksLikeFslVoxelIndices && !looksLikeShiftedVolCol && hasNegativeCoord) {
          for (const c of parsedCoords) {
            if (Math.abs(c.xV.val) > 95 || Math.abs(c.yV.val) > 130 || Math.abs(c.zV.val) > 100) {
              const rowLabel = c.cells[0] || `Peak ${c.r + 1}`;
              pushFinding(`fmri-mni:${blk.startLine}:${c.r}:${c.xV.raw}:${c.yV.raw}:${c.zV.raw}`, {
                id: `neuro-fmri-${findings.length + 1}`,
                detector: "neuro_fmri_cluster",
                label: `MNI/Talairach coordinate outside human brain bounds (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: c.cells.join("\t").slice(0, 220),
                reported: `(x, y, z) = (${c.xV.raw}, ${c.yV.raw}, ${c.zV.raw}) mm`,
                computed: "Human MNI/Talairach bounds: |x| ≤ 95, |y| ≤ 130, |z| ≤ 100 mm",
                explanation: `Reported stereotactic coordinate (${c.xV.raw}, ${c.yV.raw}, ${c.zV.raw}) lies outside the human adult MNI/Talairach brain space (|x| ≤ 95, |y| ≤ 130, |z| ≤ 100 mm), indicating a typographical or column-shift error.`,
                assumption: "Human adult stereotactic MNI152 or Talairach coordinates in millimeters.",
              });
            }
          }
        }
      }
    }

    const tCol = effHdrs.findIndex((h, idx) => {
      if (idx === xCol || idx === yCol || idx === zCoordCol) return false;
      const clean = h.replace(/\s*\([^)]*\)/g, "").trim();
      return /^(?:t|peak\s*t|t[- ]?(?:val(?:ue)?|stat(?:istic)?|score|max)|max\s*t|spm\{t\})$/i.test(clean);
    });
    const zStatCol = effHdrs.findIndex((h, idx) => {
      if (idx === xCol || idx === yCol || idx === zCoordCol || idx === tCol) return false;
      const clean = h.replace(/\s*\([^)]*\)/g, "").trim();
      return /^(?:z[- ]?(?:val(?:ue)?|stat(?:istic)?|score|max|equiv(?:alent)?)|peak\s*z|max\s*z|spm\{z\}|z)$/i.test(clean);
    });

    if (tCol !== -1 && zStatCol !== -1 && !/\b(?:mann[- ]?whitney|wilcoxon|fisher|effect\s+size|standardized)\b/i.test(tblCtx)) {
      const zSamples = dataRows.map((r) => parseNum(r[zStatCol] ?? "")).filter((v): v is NumVal => Boolean(v));
      const tSamples = dataRows.map((r) => parseNum(r[tCol] ?? "")).filter((v): v is NumVal => Boolean(v));
      const zLooksLikeCoordAxis =
        zSamples.length >= 2 &&
        zSamples.every((v) => v.decimals === 0) &&
        tSamples.some((v) => v.decimals >= 1);
      if (zLooksLikeCoordAxis) continue;
      const dfMatches = [...`${blk.rows[0]?.join(" ") ?? ""} ${blk.foot}`.matchAll(/\bdf\s*=\s*(\d{1,4})\b/gi)];
      const exactDf = dfMatches.length === 1 && dfMatches[0]?.[1] ? Number(dfMatches[0][1]) : null;
      for (let r = 0; r < dataRows.length; r++) {
        const cells = dataRows[r] ?? [];
        const tV = parseNum(cells[tCol] ?? "");
        const zV = parseNum(cells[zStatCol] ?? "");
        if (!tV || !zV) continue;
        const absT = Math.abs(tV.val);
        const absZ = Math.abs(zV.val);
        const rowLabel = cells[0] || `Peak ${r + 1}`;
        const boundTol = tV.halfUlp + zV.halfUlp + 0.05;
        if (absZ > absT + boundTol && absT > 0.5 && absZ < 30) {
          pushFinding(`fmri-tz-bound:${blk.startLine}:${r}:${tV.raw}:${zV.raw}`, {
            id: `neuro-fmri-${findings.length + 1}`,
            detector: "neuro_fmri_cluster",
            label: `Peak |Z| exceeds peak |t| (impossible for finite df) (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: cells.join("\t").slice(0, 220),
            reported: `t = ${tV.raw}, Z = ${zV.raw}`,
            computed: `|Z| < |t| = ${absT.toFixed(2)} for every finite df > 0`,
            explanation: `Because Student's t-distribution has strictly heavier tails than the standard normal distribution for all finite degrees of freedom, the equivalent Gaussian Z-score (|Z| = ${absZ.toFixed(2)}) can never exceed |t| (${absT.toFixed(2)}).`,
            assumption: "Peak t and equivalent Z-score refer to the same statistical map voxel.",
          });
        } else if (exactDf !== null && exactDf >= 4 && exactDf <= 2000 && absT > 0.5 && absZ < 7.2) {
          const zLo = Math.abs(computeTToZ(Math.max(0.01, absT - tV.halfUlp), exactDf));
          const zHi = Math.abs(computeTToZ(absT + tV.halfUlp, exactDf));
          const zExact = Math.abs(computeTToZ(absT, exactDf));
          if (Number.isFinite(zLo) && Number.isFinite(zHi)) {
            const tol = zV.halfUlp + 0.15;
            if (absZ < zLo - tol || absZ > zHi + tol) {
              pushFinding(`fmri-tz-df:${blk.startLine}:${r}:${tV.raw}:${zV.raw}:${exactDf}`, {
                id: `neuro-fmri-${findings.length + 1}`,
                detector: "neuro_fmri_cluster",
                label: `Peak Z contradicts Student-t(df=${exactDf}) equivalent Z (${rowLabel})`,
                severity: Math.abs(absZ - zExact) > 0.5 ? "CRITICAL" : "HIGH",
                excerpt: cells.join("\t").slice(0, 220),
                reported: `t(${exactDf}) = ${tV.raw}, Z = ${zV.raw}`,
                computed: `Exact equivalent |Z| = ${zExact.toFixed(3)} (band [${zLo.toFixed(3)}, ${zHi.toFixed(3)}])`,
                explanation: `Transforming t(${exactDf}) = ${tV.raw} to an equivalent Gaussian Z-score yields |Z| = ${zExact.toFixed(3)}, contradicting reported Z = ${zV.raw}.`,
                assumption: `Exact SPM/FSL t-to-Z transformation with df = ${exactDf}.`,
              });
            }
          }
        }
      }
    }

    const pCols: Array<{ col: number; kind: "unc" | "fdr" | "fwe"; level: "peak" | "cluster" | "generic" }> = [];
    for (let c = 0; c < effHdrs.length; c++) {
      const h = effHdrs[c] ?? "";
      if (!/(?:^|[^a-z])(?:p|q|fwe|fdr|unc)(?:[^a-z]|$)/i.test(h)) continue;
      let kind: "unc" | "fdr" | "fwe" | null = null;
      if (/(?:^|[^a-z])(?:fwe|bonf(?:erroni)?)(?:[^a-z]|$)/i.test(h)) kind = "fwe";
      else if (/(?:^|[^a-z])(?:fdr|q[- _]?val|bh)(?:[^a-z]|$)/i.test(h)) kind = "fdr";
      else if (/(?:^|[^a-z])(?:unc(?:orr(?:ected)?)?|raw\s+p)(?:[^a-z]|$)/i.test(h)) kind = "unc";
      if (!kind) continue;
      const level: "peak" | "cluster" | "generic" = /(?:^|[^a-z])(?:cluster|extent)(?:[^a-z]|$)/i.test(h)
        ? "cluster"
        : /(?:^|[^a-z])(?:peak|voxel|set)(?:[^a-z]|$)/i.test(h)
          ? "peak"
          : "generic";
      pCols.push({ col: c, kind, level });
    }

    const fweHeightThresholdRe =
      /(?:(?:height|voxel|cluster[- ]forming|primary|initial)\s+threshold(?:[^.\n;]|\.\d){0,80}\bfwe\b|\bfwe[- ]corrected\s+(?:height|voxel|primary|cluster[- ]forming)\s+threshold|\bp\s*[<≤]\s*0?\.0?\d+\s*(?:\(\s*)?fwe\b(?:[^.\n;]|\.\d){0,40}\b(?:height|voxel|extent\s+threshold|k\s*=))/i;
    const hasFweHeightThreshold = fweHeightThresholdRe.test(tblCtx);

    for (const lvl of ["peak", "cluster", "generic"] as const) {
      const uncC = pCols.find((x) => x.level === lvl && x.kind === "unc");
      const fweC = pCols.find((x) => x.level === lvl && x.kind === "fwe");
      const fdrC = pCols.find((x) => x.level === lvl && x.kind === "fdr");
      const isClusterCapable = lvl === "cluster" || (lvl === "generic" && kCol !== -1);
      let isSpmEmLt1Cluster = isClusterCapable && hasFweHeightThreshold;
      if (!isSpmEmLt1Cluster && isClusterCapable && uncC && fweC && fdrC) {
        let rftOrderRows = 0;
        let fdrBelowUncRows = 0;
        for (const cells of dataRows) {
          const pUnc = parsePVal(cells[uncC.col] ?? "");
          const pFwe = parsePVal(cells[fweC.col] ?? "");
          const pFdr = parsePVal(cells[fdrC.col] ?? "");
          if (!pUnc || !pFwe || !pFdr) continue;
          if (pUnc.op === "<" || pUnc.op === "<=") continue;
          if (
            pFdr.op !== ">" &&
            pFdr.op !== ">=" &&
            pFdr.val + pFdr.halfUlp + 0.002 < pUnc.val - pUnc.halfUlp
          ) {
            fdrBelowUncRows++;
          }
          if (
            pFwe.op !== ">" &&
            pFwe.op !== ">=" &&
            pFwe.val < pUnc.val &&
            pFdr.op !== "<" &&
            pFdr.op !== "<=" &&
            pFdr.val > pUnc.val + 0.001
          ) {
            rftOrderRows++;
          }
        }
        if (rftOrderRows >= 2 && fdrBelowUncRows === 0) {
          isSpmEmLt1Cluster = true;
        }
      }
      if (isSpmEmLt1Cluster) continue;
      const pairsToCheck: Array<{ lo: typeof uncC; hi: typeof fweC; loName: string; hiName: string }> = [];
      if (uncC && fweC) pairsToCheck.push({ lo: uncC, hi: fweC, loName: "p_unc", hiName: "p_FWE" });

      for (const pair of pairsToCheck) {
        if (!pair.lo || !pair.hi) continue;
        for (let r = 0; r < dataRows.length; r++) {
          const cells = dataRows[r] ?? [];
          const pLo = parsePVal(cells[pair.lo.col] ?? "");
          const pHi = parsePVal(cells[pair.hi.col] ?? "");
          if (!pLo || !pHi) continue;
          if (pLo.op === "<" || pLo.op === "<=" || pHi.op === ">" || pHi.op === ">=") continue;
          const tol = pLo.halfUlp + pHi.halfUlp + 0.002;
          if (pLo.val > pHi.val + tol) {
            const rowLabel = cells[0] || `Cluster ${r + 1}`;
            pushFinding(`fmri-phier:${blk.startLine}:${r}:${pair.loName}:${pair.hiName}:${pLo.raw}:${pHi.raw}`, {
              id: `neuro-fmri-${findings.length + 1}`,
              detector: "neuro_fmri_cluster",
              label: `Multiple-comparison p-value hierarchy inverted (${pair.loName} > ${pair.hiName}, ${rowLabel})`,
              severity: "CRITICAL",
              excerpt: cells.join("\t").slice(0, 220),
              reported: `${pair.loName} = ${pLo.raw}, ${pair.hiName} = ${pHi.raw}`,
              computed: `Required same-level ordering: ${pair.loName} ≤ ${pair.hiName}`,
              explanation: `At the same ${lvl === "generic" ? "inference" : lvl} level, multiple-comparison adjustment cannot reduce a p-value: ${pair.loName} (${pLo.raw}) strictly exceeds ${pair.hiName} (${pHi.raw}).`,
              assumption: "Both p-values refer to the same inference level (peak-level or cluster-level) and contrast.",
            });
          }
        }
      }
    }
  }

  return findings;
}

function scanNeuroEegSpectralImpl(shared: SharedNeuroContext): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = shared.norm;
  if (
    !/\b(?:EEG|MEG|electroencephalogra|magnetoencephalogra|spectral\s+power|relative\s+power|band\s+power|power\s+spectrum)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const blocks = getSharedBlocks(shared);

  const checkBandClosure = (
    label: string,
    excerpt: string,
    items: Array<{ band: EegBandKey; isSub: boolean; val: NumVal; hdrPct: boolean }>,
    isRelative: boolean,
    isMedian: boolean,
    hasGammaInPaper: boolean,
    keyPrefix: string,
  ) => {
    if (!isRelative || items.length < 3) return;
    const byBand = new Map<EegBandKey, { main: NumVal[]; subs: NumVal[]; pct: boolean }>();
    for (const it of items) {
      const entry = byBand.get(it.band) ?? { main: [], subs: [], pct: false };
      if (it.isSub) entry.subs.push(it.val);
      else entry.main.push(it.val);
      if (it.val.isPercent || it.hdrPct) entry.pct = true;
      byBand.set(it.band, entry);
    }

    const chosen: Array<{ band: EegBandKey; vals: NumVal[]; pct: boolean }> = [];
    for (const [b, entry] of byBand) {
      if (entry.main.length === 1) {
        chosen.push({ band: b, vals: entry.main, pct: entry.pct });
      } else if (entry.main.length === 0 && entry.subs.length > 0) {
        chosen.push({ band: b, vals: entry.subs, pct: entry.pct });
      }
    }

    if (chosen.length < 4) return;
    const allVals = chosen.flatMap((c) => c.vals);
    if (allVals.some((v) => v.val < -0.001)) return;
    const hasExplicitPct = chosen.some((c) => c.pct);
    const allIntegerCounts = !hasExplicitPct && allVals.every((v) => v.decimals === 0 && v.val >= 0);
    if (allIntegerCounts) return;
    const maxVal = Math.max(...allVals.map((v) => v.val));
    if (!hasExplicitPct && maxVal > 1.05 && maxVal < 15) return;
    const isPctScale = hasExplicitPct || maxVal >= 15;
    const scaleMax = isPctScale ? 100 : 1;

    for (const c of chosen) {
      for (const v of c.vals) {
        if (v.val > scaleMax + v.halfUlp + (isPctScale ? 0.5 : 0.005)) {
          pushFinding(`${keyPrefix}:bandbound:${c.band}:${v.raw}`, {
            id: `neuro-eeg-${findings.length + 1}`,
            detector: "neuro_eeg_spectral",
            label: `Relative EEG/MEG ${c.band} band power exceeds ${isPctScale ? "100%" : "1.0"} (${label})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 220),
            reported: `${c.band} relative power = ${v.raw}${isPctScale ? "%" : ""}`,
            computed: `Relative band power ∈ [0, ${isPctScale ? "100%" : "1"}]`,
            explanation: `Relative spectral band power is a proportion of total power and cannot exceed ${isPctScale ? "100%" : "1.0"} (reported ${v.raw}${isPctScale ? "%" : ""}).`,
            assumption: "Relative spectral band power expressed as a proportion or percentage of total power.",
          });
        }
      }
    }

    if (isMedian) return;
    const sum = allVals.reduce((a, v) => a + v.val, 0);
    const sumUlp = allVals.reduce((a, v) => a + v.halfUlp, 0);
    const upperTol = sumUlp + (isPctScale ? 2.5 : 0.025);
    const lowerTol = sumUlp + (isPctScale ? 5.0 : 0.05);

    if (sum > scaleMax + upperTol) {
      pushFinding(`${keyPrefix}:sum-gt:${sum.toFixed(2)}`, {
        id: `neuro-eeg-${findings.length + 1}`,
        detector: "neuro_eeg_spectral",
        label: `Relative EEG/MEG spectral band powers sum above ${isPctScale ? "100%" : "1.0"} (${label})`,
        severity: sum > scaleMax * 1.08 ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 220),
        reported: `Sum of ${chosen.map((c) => c.band).join("+")} = ${sum.toFixed(2)}${isPctScale ? "%" : ""}`,
        computed: `Sum of disjoint relative spectral bands ≤ ${isPctScale ? "100%" : "1.00"}`,
        explanation: `Disjoint relative spectral band powers cannot sum above ${isPctScale ? "100%" : "1.00"} (invariant even under group averaging); the reported bands sum to ${sum.toFixed(2)}${isPctScale ? "%" : ""}.`,
        assumption: "Non-overlapping canonical frequency bands normalized to total spectral power.",
      });
    } else if (
      isPctScale &&
      sum < scaleMax - lowerTol &&
      sum > 0 &&
      byBand.has("delta") &&
      byBand.has("theta") &&
      byBand.has("alpha") &&
      byBand.has("beta") &&
      (byBand.has("gamma") || !hasGammaInPaper)
    ) {
      pushFinding(`${keyPrefix}:sum-lt:${sum.toFixed(2)}`, {
        id: `neuro-eeg-${findings.length + 1}`,
        detector: "neuro_eeg_spectral",
        label: `Relative EEG/MEG spectral band powers fail to sum to ${isPctScale ? "100%" : "1.0"} (${label})`,
        severity: sum < scaleMax * 0.85 ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 220),
        reported: `Sum of ${chosen.map((c) => c.band).join("+")} = ${sum.toFixed(2)}${isPctScale ? "%" : ""}`,
        computed: `Expected full-spectrum sum = ${isPctScale ? "100%" : "1.00"}`,
        explanation: `All canonical relative frequency bands (${chosen.map((c) => c.band).join(", ")}) sum to ${sum.toFixed(2)}${isPctScale ? "%" : ""}, far short of ${isPctScale ? "100%" : "1.00"}.`,
        assumption: "Reported bands partition the entire analyzed frequency spectrum.",
      });
    }
  };

  for (const blk of blocks) {
    const tblCtx = `${blk.caption} ${blk.rows[0]?.join(" ") ?? ""} ${blk.foot}`;
    const isRelative =
      /\b(?:relative\s+(?:spectral\s+|band\s+)?power|relative\s+band|power\s*\(\s*%\s*\)|%\s*(?:of\s+total\s+)?power)\b/i.test(
        tblCtx,
      ) &&
      !/\b(?:absolute\s+power|log[- ]?(?:transformed|power)|dB\b|decibel|μV\s*[²2]|uV\s*[²2]|coherence|asymmetry|change|difference|correlation|z[- ]?score)\b/i.test(
        `${blk.caption} ${blk.rows[0]?.join(" ") ?? ""}`,
      );
    const isMedian = /\b(?:median|iqr|interquartile)\b/i.test(tblCtx);
    const hasGamma = /\b(?:gamma|γ)\b/i.test(tblCtx);

    const hdr = blk.rows[0] ?? [];
    const bandCols: Array<{ col: number; band: EegBandKey; isSub: boolean; hdrPct: boolean }> = [];
    const ratioCols: Array<{ col: number; kind: "tbr" | "atr" | "dar" | "dtabr" }> = [];
    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      const bm = matchCanonicalBand(h);
      if (bm) {
        bandCols.push({ col: c, band: bm.band, isSub: bm.isSub, hdrPct: /%/.test(h) });
        continue;
      }
      if (/^(?:θ\s*\/\s*β|theta\s*\/\s*beta|tbr)(?:\s+ratio)?$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim())) {
        ratioCols.push({ col: c, kind: "tbr" });
      } else if (/^(?:α\s*\/\s*θ|alpha\s*\/\s*theta|atr)(?:\s+ratio)?$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim())) {
        ratioCols.push({ col: c, kind: "atr" });
      } else if (/^(?:δ\s*\/\s*α|delta\s*\/\s*alpha|dar)(?:\s+ratio)?$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim())) {
        ratioCols.push({ col: c, kind: "dar" });
      } else if (/^(?:\(\s*(?:δ|delta)\s*\+\s*(?:θ|theta)\s*\)\s*\/\s*\(\s*(?:α|alpha)\s*\+\s*(?:β|beta)\s*\)|dtabr)$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim())) {
        ratioCols.push({ col: c, kind: "dtabr" });
      }
    }

    if (bandCols.length >= 4 && isRelative) {
      for (let r = 1; r < blk.rows.length; r++) {
        const cells = blk.rows[r] ?? [];
        if (cells.length < 4 || /^note\s*[:.]/i.test(cells[0] ?? "")) continue;
        const rowLabel = cells[0] || `Row ${r}`;
        if (/\b(?:p[- ]?val|t[- ]?val|f[- ]?val|diff|change|anova|correlation)\b/i.test(rowLabel)) continue;
        const items = bandCols
          .map((bc) => {
            const v = parseLeadingNum(cells[bc.col] ?? "");
            return v ? { band: bc.band, isSub: bc.isSub, val: v, hdrPct: bc.hdrPct } : null;
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);
        checkBandClosure(rowLabel, cells.join("\t"), items, isRelative, isMedian, hasGamma, `eeg-col:${blk.startLine}:${r}`);
      }
    }

    if (ratioCols.length > 0 && bandCols.length >= 2) {
      const isGroupTable = /\b(?:mean|sd|se|sem|±)\b/i.test(tblCtx) || blk.rows.slice(1).some((r) => r.some(hasPlusMinus));
      if (!isGroupTable && !isMedian) {
        const colByBand = new Map<EegBandKey, number>();
        for (const bc of bandCols) {
          if (!bc.isSub && !colByBand.has(bc.band)) colByBand.set(bc.band, bc.col);
        }
        const getBandNum = (cells: string[], b: EegBandKey): NumVal | null => {
          const idx = colByBand.get(b);
          return idx !== undefined ? parseNum(cells[idx] ?? "") : null;
        };
        for (let r = 1; r < blk.rows.length; r++) {
          const cells = blk.rows[r] ?? [];
          if (cells.length < 3 || /^note\s*[:.]/i.test(cells[0] ?? "") || cells.some(hasPlusMinus)) continue;
          const rowLabel = cells[0] || `Row ${r}`;
          for (const rc of ratioCols) {
            const repRatio = parseNum(cells[rc.col] ?? "");
            if (!repRatio || repRatio.val <= 0) continue;
            let num: NumVal | null = null;
            let den: NumVal | null = null;
            let formulaName = "";
            if (rc.kind === "tbr") {
              num = getBandNum(cells, "theta");
              den = getBandNum(cells, "beta");
              formulaName = "θ/β";
            } else if (rc.kind === "atr") {
              num = getBandNum(cells, "alpha");
              den = getBandNum(cells, "theta");
              formulaName = "α/θ";
            } else if (rc.kind === "dar") {
              num = getBandNum(cells, "delta");
              den = getBandNum(cells, "alpha");
              formulaName = "δ/α";
            } else if (rc.kind === "dtabr") {
              const dV = getBandNum(cells, "delta");
              const tV = getBandNum(cells, "theta");
              const aV = getBandNum(cells, "alpha");
              const bV = getBandNum(cells, "beta");
              if (dV && tV && aV && bV && dV.val > 0 && tV.val > 0 && aV.val > 0 && bV.val > 0) {
                const expR = (dV.val + tV.val) / (aV.val + bV.val);
                const tol = repRatio.halfUlp + Math.max(0.06 * expR, 0.05);
                if (Math.abs(repRatio.val - expR) > tol) {
                  pushFinding(`eeg-ratio-dtabr:${blk.startLine}:${r}:${repRatio.raw}`, {
                    id: `neuro-eeg-${findings.length + 1}`,
                    detector: "neuro_eeg_spectral",
                    label: `EEG (δ+θ)/(α+β) ratio contradicts tabulated band powers (${rowLabel})`,
                    severity: "HIGH",
                    excerpt: cells.join("\t").slice(0, 220),
                    reported: `δ=${dV.raw}, θ=${tV.raw}, α=${aV.raw}, β=${bV.raw}, (δ+θ)/(α+β)=${repRatio.raw}`,
                    computed: `(δ+θ)/(α+β) = ${expR.toFixed(3)}`,
                    explanation: `Computing (δ+θ)/(α+β) directly from the tabulated band powers yields ${expR.toFixed(3)}, contradicting reported ${repRatio.raw}.`,
                    assumption: "Non-averaged spectral ratio computed directly from the tabulated band powers.",
                  });
                }
              }
              continue;
            }
            if (num && den && num.val > 0 && den.val > 0) {
              const expR = num.val / den.val;
              const rLo = Math.max(0, num.val - num.halfUlp) / (den.val + den.halfUlp);
              const rHi = (num.val + num.halfUlp) / Math.max(1e-9, den.val - den.halfUlp);
              const tol = repRatio.halfUlp + Math.max(0.05 * expR, 0.04);
              if (repRatio.val < rLo - tol || repRatio.val > rHi + tol) {
                pushFinding(`eeg-ratio:${blk.startLine}:${r}:${rc.kind}:${repRatio.raw}`, {
                  id: `neuro-eeg-${findings.length + 1}`,
                  detector: "neuro_eeg_spectral",
                  label: `EEG ${formulaName} spectral ratio contradicts tabulated band powers (${rowLabel})`,
                  severity: "HIGH",
                  excerpt: cells.join("\t").slice(0, 220),
                  reported: `${formulaName} = ${repRatio.raw} (num = ${num.raw}, den = ${den.raw})`,
                  computed: `${formulaName} = ${expR.toFixed(3)} (band [${rLo.toFixed(3)}, ${rHi.toFixed(3)}])`,
                  explanation: `Dividing the tabulated band powers (${num.raw} / ${den.raw}) gives ${expR.toFixed(3)}, contradicting reported ${formulaName} = ${repRatio.raw}.`,
                  assumption: "Direct ratio of co-tabulated spectral band powers.",
                });
              }
            }
          }
        }
      }
    }

    if (isRelative) {
      const subHdr = blk.rows[1] ?? [];
      const hasSubHdr = isRealSubHeader(subHdr);
      const effEegHdrs: string[] = [];
      let lastTop = "";
      const maxHdrLen = Math.max(hdr.length, hasSubHdr ? subHdr.length : 0);
      for (let c = 0; c < maxHdrLen; c++) {
        const top = hdr[c] ?? "";
        if (top) lastTop = top;
        const sub = hasSubHdr ? (subHdr[c] ?? "") : "";
        effEegHdrs.push(hasSubHdr ? `${top || lastTop} ${sub}`.trim() : top || lastTop);
      }
      const bandRows: Array<{ row: string[]; band: EegBandKey; isSub: boolean; hdrPct: boolean }> = [];
      for (let r = hasSubHdr ? 2 : 1; r < blk.rows.length; r++) {
        const row = blk.rows[r] ?? [];
        const bm = matchCanonicalBand(row[0] ?? "");
        if (bm) bandRows.push({ row, band: bm.band, isSub: bm.isSub, hdrPct: /%/.test(row[0] ?? "") });
      }
      if (bandRows.length >= 4) {
        const maxC = Math.max(...bandRows.map((br) => br.row.length));
        for (let c = 1; c < maxC; c++) {
          const colLbl = effEegHdrs[c] || hdr[c] || `Col ${c}`;
          const subLbl = hasSubHdr ? (subHdr[c] ?? "") : "";
          if (STAT_OR_DIFF_HEADER.test(colLbl) || (subLbl && STAT_OR_DIFF_HEADER.test(subLbl))) continue;
          const rawColCells = bandRows.map((br) => br.row[c] ?? "");
          if (rawColCells.some((s) => /[<>≤≥]/.test(s))) continue;
          const items = bandRows
            .map((br) => {
              const v = parseLeadingNum(br.row[c] ?? "");
              return v ? { band: br.band, isSub: br.isSub, val: v, hdrPct: br.hdrPct || /%/.test(colLbl) } : null;
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);
          const looksLikePCol =
            items.length >= 4 &&
            items.every((it) => !it.val.isPercent && it.val.val >= 0 && it.val.val <= 1) &&
            !rawColCells.some(hasPlusMinus) &&
            (items.some((it) => it.val.val >= 0.45) ||
              !items.some((it) => it.band === "delta") ||
              !/\brelative\s+(?:spectral\s+|band\s+)?power\b/i.test(blk.caption) ||
              items.every((it) => it.val.decimals >= 3) ||
              /\b(?:wilcoxon|friedman|kruskal|mann[- ]?whitney|p[- ]?value)\b/i.test(tblCtx));
          if (looksLikePCol) continue;
          const excerpt = bandRows.map((br) => `${br.band}=${br.row[c] ?? ""}`).join(" | ");
          checkBandClosure(colLbl, excerpt, items, isRelative, isMedian, hasGamma, `eeg-row:${blk.startLine}:${c}`);
        }
      }
    }
  }

  return findings;
}

function scanNeuroConnectomeGraphImpl(shared: SharedNeuroContext): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = shared.norm;
  if (
    !/\b(?:small[- ]?world(?:ness)?|connectome|global\s+efficiency|local\s+efficiency|clustering\s+coefficient|characteristic\s+path\s+length|modularity|graph\s+theor|brain\s+network|GRETNA|Brain\s+Connectivity\s+Toolbox)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const blocks = getSharedBlocks(shared);

  const checkGraphTuple = (
    label: string,
    excerpt: string,
    vals: Partial<Record<ConnectomeGraphMetric, NumVal>>,
    isAuc: boolean,
    isBinary: boolean,
    isGroupMean: boolean,
    isMedian: boolean,
    keyPrefix: string,
  ) => {
    if (isAuc) return;

    if (vals.q && !vals.q.isPercent && (vals.q.val < -0.505 || vals.q.val > 1.005) && Math.abs(vals.q.val) < 10) {
      pushFinding(`${keyPrefix}:qbound:${vals.q.raw}`, {
        id: `neuro-graph-${findings.length + 1}`,
        detector: "neuro_connectome_graph",
        label: `Graph modularity Q outside [-0.5, 1.0] (${label})`,
        severity: "CRITICAL",
        excerpt: excerpt.slice(0, 220),
        reported: `Q = ${vals.q.raw}`,
        computed: "Modularity Q ∈ [−0.5, 1.0)",
        explanation: `Newman–Girvan graph modularity Q is strictly bounded in [−0.5, 1.0); reported Q = ${vals.q.raw} is mathematically impossible.`,
        assumption: "Standard Newman–Girvan modularity Q on non-negative brain networks.",
      });
    }

    if (isBinary) {
      for (const mk of ["eglob", "eloc", "cp"] as const) {
        const v = vals[mk];
        if (!v || v.isPercent) continue;
        if ((v.val < -0.005 || v.val > 1.005) && Math.abs(v.val) < 10) {
          const name = mk === "eglob" ? "Global efficiency" : mk === "eloc" ? "Local efficiency" : "Clustering coefficient";
          pushFinding(`${keyPrefix}:${mk}:${v.raw}`, {
            id: `neuro-graph-${findings.length + 1}`,
            detector: "neuro_connectome_graph",
            label: `${name} outside [0, 1] for binary/normalized graph (${label})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 220),
            reported: `${name} = ${v.raw}`,
            computed: `${name} ∈ [0, 1]`,
            explanation: `For a binary or unit-normalized brain graph, ${name} is strictly bounded in [0, 1]; reported ${v.raw} violates theoretical bounds.`,
            assumption: "Binary or unit-normalized graph without AUC sparsity integration.",
          });
        }
      }
      if (vals.lp && !vals.lp.isPercent && vals.lp.val < 0.995 && vals.lp.val > -5) {
        pushFinding(`${keyPrefix}:lpbound:${vals.lp.raw}`, {
          id: `neuro-graph-${findings.length + 1}`,
          detector: "neuro_connectome_graph",
          label: `Unweighted characteristic path length Lp < 1 (${label})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 220),
          reported: `Lp = ${vals.lp.raw}`,
          computed: "Lp ≥ 1 for any unweighted graph with ≥ 2 nodes",
          explanation: `In an unweighted/binary graph, every shortest path between distinct nodes has length ≥ 1, so characteristic path length Lp cannot be ${vals.lp.raw} < 1.`,
          assumption: "Unweighted binary brain graph (non-AUC).",
        });
      }
    }

    if (vals.gamma && vals.lambda && vals.sigma && !isMedian) {
      const g = vals.gamma;
      const l = vals.lambda;
      const s = vals.sigma;
      if (g.val >= 0.5 && l.val >= 0.8 && (g.val >= 1.0 || l.val >= 0.95) && s.val > 0 && (!vals.eglob || vals.eglob.val >= 0) && (!vals.eloc || vals.eloc.val >= 0)) {
        const expS = computeSmallWorldSigma(g.val, l.val);
        const sLo = Math.max(0, g.val - g.halfUlp) / (l.val + l.halfUlp);
        const sHi = (g.val + g.halfUlp) / Math.max(1e-6, l.val - l.halfUlp);
        const tol = isGroupMean
          ? Math.max(s.halfUlp + 0.14 * expS, 0.14)
          : Math.max(s.halfUlp + 0.04 * expS, 0.04);
        if (s.val < sLo - tol || s.val > sHi + tol) {
          pushFinding(`${keyPrefix}:sigma:${g.raw}:${l.raw}:${s.raw}`, {
            id: `neuro-graph-${findings.length + 1}`,
            detector: "neuro_connectome_graph",
            label: `Small-worldness σ contradicts γ / λ (${label})`,
            severity: Math.abs(s.val - expS) / expS > 0.25 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 220),
            reported: `γ = ${g.raw}, λ = ${l.raw}, σ = ${s.raw}`,
            computed: `σ = γ / λ = ${expS.toFixed(3)} (band [${sLo.toFixed(3)}, ${sHi.toFixed(3)}])`,
            explanation: `Humphries & Gurney / Rubinov & Sporns small-worldness is defined as σ = γ / λ = ${g.raw} / ${l.raw} = ${expS.toFixed(3)}, contradicting reported σ = ${s.raw}.`,
            assumption: "Non-AUC raw small-worldness metrics σ = γ / λ.",
            proof: buildVerifiedProof("ratio", [g.val, l.val], s.raw),
          });
        }
      }
    }

    if (vals.cp && vals.crand && vals.gamma && !isGroupMean && !isMedian && vals.crand.val > 0) {
      const expG = vals.cp.val / vals.crand.val;
      const gLo = Math.max(0, vals.cp.val - vals.cp.halfUlp) / (vals.crand.val + vals.crand.halfUlp);
      const gHi = (vals.cp.val + vals.cp.halfUlp) / Math.max(1e-6, vals.crand.val - vals.crand.halfUlp);
      const tol = Math.max(vals.gamma.halfUlp + 0.04 * expG, 0.04);
      if (vals.gamma.val < gLo - tol || vals.gamma.val > gHi + tol) {
        pushFinding(`${keyPrefix}:gamma:${vals.cp.raw}:${vals.crand.raw}:${vals.gamma.raw}`, {
          id: `neuro-graph-${findings.length + 1}`,
          detector: "neuro_connectome_graph",
          label: `Normalized clustering γ contradicts Cp / Crand (${label})`,
          severity: "HIGH",
          excerpt: excerpt.slice(0, 220),
          reported: `Cp = ${vals.cp.raw}, Crand = ${vals.crand.raw}, γ = ${vals.gamma.raw}`,
          computed: `γ = Cp / Crand = ${expG.toFixed(3)}`,
          explanation: `Normalized clustering coefficient γ = Cp / Crand equals ${expG.toFixed(3)}, contradicting reported γ = ${vals.gamma.raw}.`,
          assumption: "Direct ratio γ = Cp / Crand on a single connectome.",
        });
      }
    }
  };

  for (const blk of blocks) {
    const tblCtx = `${blk.caption} ${blk.rows[0]?.join(" ") ?? ""} ${blk.foot}`;
    const hasGraphRowLabel = blk.rows.some((r) =>
      /\b(?:small[- ]?world|global\s+efficiency|local\s+efficiency|clustering\s+coefficient|characteristic\s+path\s+length|modularity)\b/i.test(
        r[0] ?? "",
      ),
    );
    if (
      !hasGraphRowLabel &&
      !/\b(?:small[- ]?world|connectome|global\s+efficiency|local\s+efficiency|clustering|path\s+length|modularity|graph|topolog|GRETNA|network)\b/i.test(
        tblCtx,
      )
    ) {
      continue;
    }
    if (/\b(?:correlation\s+between|mean\s+difference|percent\s*diff|change\s+in|regression|z[- ]?score)\b/i.test(blk.caption)) {
      continue;
    }
    const isAuc = /\b(?:auc|area\s+under\s+(?:the\s+)?curve|integrated\s+over\s+sparsity|across\s+sparsity|aσ|aγ|aλ)\b/i.test(tblCtx);
    const isMedian = /\b(?:median|iqr|interquartile)\b/i.test(tblCtx);
    const isBinary =
      /\b(?:binary|unweighted|binarized)\b/i.test(tblCtx) &&
      !/\b(?:weighted|streamline|fiber\s+number|braph)\b/i.test(`${tblCtx} ${norm.slice(0, 6000)}`);
    const isGroupTable = /\b(?:mean|sd|se|sem|±)\b/i.test(tblCtx) || blk.rows.slice(1).some((r) => r.some(hasPlusMinus));

    const hdr = blk.rows[0] ?? [];
    const metricCols: Array<{ col: number; metric: ConnectomeGraphMetric }> = [];
    for (let c = 0; c < hdr.length; c++) {
      const m = matchGraphMetric(hdr[c] ?? "");
      if (m) metricCols.push({ col: c, metric: m });
    }

    if (metricCols.length >= 2) {
      for (let r = 1; r < blk.rows.length; r++) {
        const cells = blk.rows[r] ?? [];
        if (cells.length < 2 || /^note\s*[:.]/i.test(cells[0] ?? "")) continue;
        const rowLabel = cells[0] || `Row ${r}`;
        if (ROW_SKIP_CUE.test(rowLabel)) continue;
        const vals: Partial<Record<ConnectomeGraphMetric, NumVal>> = {};
        for (const mc of metricCols) {
          const v = parseLeadingNum(cells[mc.col] ?? "");
          if (v) vals[mc.metric] = v;
        }
        checkGraphTuple(
          rowLabel,
          cells.join("\t"),
          vals,
          isAuc,
          isBinary,
          isGroupTable || cells.some(hasPlusMinus),
          isMedian,
          `graph-col:${blk.startLine}:${r}`,
        );
      }
    }

    const subHdr = blk.rows[1] ?? [];
    const hasSubHdr = isRealSubHeader(subHdr);
    const rowByMetric = new Map<ConnectomeGraphMetric, { row: string[]; startCol: number }>();
    for (let r = hasSubHdr ? 2 : 1; r < blk.rows.length; r++) {
      const row = blk.rows[r] ?? [];
      const m = matchGraphMetric(row[0] ?? "");
      if (m && !rowByMetric.has(m)) {
        const subStub = (row[1] ?? "").trim();
        const hasSubStub = subStub !== "" && !parseLeadingNum(subStub);
        rowByMetric.set(m, { row, startCol: hasSubStub ? 2 : 1 });
      }
    }
    if (rowByMetric.size >= 2) {
      const startCol = Math.max(...[...rowByMetric.values()].map((v) => v.startCol));
      const maxC = Math.max(...[...rowByMetric.values()].map((v) => v.row.length));
      for (let c = startCol; c < maxC; c++) {
        const colLbl = hdr[c] || `Col ${c}`;
        const subLbl = hasSubHdr ? (subHdr[c] ?? "") : "";
        const isFreqBandHdr = /^(?:delta|theta|alpha|beta|gamma)(?:\s*\([^)]*\))?$/i.test(colLbl.trim());
        if (!isFreqBandHdr && (STAT_OR_DIFF_HEADER.test(colLbl) || (subLbl && STAT_OR_DIFF_HEADER.test(subLbl)) || ROW_SKIP_CUE.test(colLbl))) continue;
        const rawColCells = [...rowByMetric.values()].map((v) => v.row[c] ?? "");
        if (rawColCells.some((s) => /[<>≤≥]/.test(s) || /\b(?:t|f|p)\s*=/.test(s))) continue;
        const vals: Partial<Record<ConnectomeGraphMetric, NumVal>> = {};
        const excerptParts: string[] = [];
        for (const [m, entry] of rowByMetric) {
          const raw = entry.row[c] ?? "";
          const v = parseLeadingNum(raw);
          if (v) {
            vals[m] = v;
            excerptParts.push(`${m}=${raw}`);
          }
        }
        const numVals = Object.values(vals).filter((v): v is NumVal => Boolean(v));
        const looksLikePCol =
          numVals.length >= 3 &&
          numVals.every((v) => v.val >= 0 && v.val <= 1) &&
          rawColCells.some((s) => /[*†]/.test(s)) &&
          !rawColCells.some(hasPlusMinus);
        if (looksLikePCol) continue;
        checkGraphTuple(
          colLbl,
          excerptParts.join(" | "),
          vals,
          isAuc,
          isBinary,
          isGroupTable || hasPlusMinus(excerptParts.join(" ")),
          isMedian,
          `graph-row:${blk.startLine}:${c}`,
        );
      }
    }
  }

  return findings;
}

function scanNeuroLateralityPsychophysicsImpl(shared: SharedNeuroContext): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = shared.norm;
  const hasDomainCue =
    /\b(?:laterality\s+index|lateralization\s+index|hemispheric\s+(?:dominance|asymmetry|laterality)|weber\s+fraction|just\s+noticeable\s+difference|\bJND\b|accuracy|error\s+rate|psychophysic)\b/i.test(
      norm,
    );
  if (!hasDomainCue) return findings;

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const blocks = getSharedBlocks(shared);

  for (const blk of blocks) {
    const tblCtx = `${blk.caption} ${blk.rows[0]?.join(" ") ?? ""} ${blk.foot}`;
    const hdr = blk.rows[0] ?? [];
    const isMedian = /\b(?:median|iqr|interquartile)\b/i.test(tblCtx);
    const isGroupTable = /\b(?:mean|sd|se|sem|±)\b/i.test(tblCtx) || blk.rows.slice(1).some((r) => r.some(hasPlusMinus));

    const liCol = hdr.findIndex((h) => {
      if (STAT_OR_DIFF_HEADER.test(h)) return false;
      const clean = h.replace(/\s*\([^)]*\)/g, "").trim();
      return /^(?:laterality\s+index|lateralization\s+index|li)$/i.test(clean);
    });
    const hasLiContext = /\b(?:laterality|lateralization)\b/i.test(tblCtx);

    if (liCol !== -1 && hasLiContext) {
      const liHdr = hdr[liCol] ?? "";
      const liIs100 = /%|100|−100|-100/i.test(liHdr) || /[-−]100\s*(?:to|,|–|-)\s*\+?100/i.test(tblCtx);
      const leftCol = hdr.findIndex((h, idx) => idx !== liCol && !STAT_OR_DIFF_HEADER.test(h) && /^(?:left(?:\s+(?:hemisphere|lh|voxels?|vol(?:ume)?|activation|fa|md))?|lh|l)$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim()));
      const rightCol = hdr.findIndex((h, idx) => idx !== liCol && !STAT_OR_DIFF_HEADER.test(h) && /^(?:right(?:\s+(?:hemisphere|rh|voxels?|vol(?:ume)?|activation|fa|md))?|rh|r)$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim()));

      for (let r = 1; r < blk.rows.length; r++) {
        const cells = blk.rows[r] ?? [];
        if (cells.length < 2 || /^note\s*[:.]/i.test(cells[0] ?? "")) continue;
        const rowLabel = cells[0] || `Row ${r}`;
        if (/\b(?:p[- ]?val|t[- ]?val|f[- ]?val|diff|change|anova)\b/i.test(rowLabel)) continue;
        const liV = parseLeadingNum(cells[liCol] ?? "");
        if (!liV) continue;

        const maxBound = liIs100 || liV.isPercent ? 100 : 1;
        if (Math.abs(liV.val) > maxBound + liV.halfUlp + (maxBound === 100 ? 0.5 : 0.005) && Math.abs(liV.val) < maxBound * 10) {
          pushFinding(`li-bound:${blk.startLine}:${r}:${liV.raw}`, {
            id: `neuro-lat-${findings.length + 1}`,
            detector: "neuro_laterality_psychophysics",
            label: `Laterality Index outside [${-maxBound}, +${maxBound}] (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: cells.join("\t").slice(0, 220),
            reported: `LI = ${liV.raw}${liV.isPercent ? "%" : ""}`,
            computed: `LI = (L − R)/(L + R) ∈ [${-maxBound}, +${maxBound}]`,
            explanation: `The standard hemispheric Laterality Index (L − R)/(L + R) is strictly bounded in [${-maxBound}, +${maxBound}]; reported LI = ${liV.raw} is impossible.`,
            assumption: "Standard Laterality Index computed from non-negative hemispheric measures.",
          });
          continue;
        }

        if (leftCol !== -1 && rightCol !== -1 && !isMedian) {
          const lV = parseLeadingNum(cells[leftCol] ?? "");
          const rV = parseLeadingNum(cells[rightCol] ?? "");
          if (lV && rV && lV.val >= 0 && rV.val >= 0 && lV.val + rV.val > 0) {
            const scale = liIs100 || liV.isPercent ? 100 : 1;
            const expLR = computeLateralityIndex(lV.val, rV.val) * scale;
            const expRL = -expLR;
            const rowGroup = isGroupTable || cells.some(hasPlusMinus);
            const tol = rowGroup ? Math.max(liV.halfUlp + 0.12 * scale, 0.12 * scale) : Math.max(liV.halfUlp + 0.03 * scale, 0.03 * scale);
            if (Math.abs(liV.val - expLR) > tol && Math.abs(liV.val - expRL) > tol) {
              pushFinding(`li-replay:${blk.startLine}:${r}:${lV.raw}:${rV.raw}:${liV.raw}`, {
                id: `neuro-lat-${findings.length + 1}`,
                detector: "neuro_laterality_psychophysics",
                label: `Laterality Index contradicts Left and Right values (${rowLabel})`,
                severity: Math.min(Math.abs(liV.val - expLR), Math.abs(liV.val - expRL)) > 0.25 * scale ? "CRITICAL" : "HIGH",
                excerpt: cells.join("\t").slice(0, 220),
                reported: `L = ${lV.raw}, R = ${rV.raw}, LI = ${liV.raw}`,
                computed: `(L − R)/(L + R) = ${expLR.toFixed(3)} (or (R − L)/(R + L) = ${expRL.toFixed(3)})`,
                explanation: `From L = ${lV.raw} and R = ${rV.raw}, the Laterality Index is ${expLR.toFixed(3)} (or ${expRL.toFixed(3)} under R−L convention), contradicting reported LI = ${liV.raw}.`,
                assumption: "Standard Laterality Index formula (L − R)/(L + R) or (R − L)/(R + L).",
              });
            }
          }
        }
      }
    }

    const accCol = hdr.findIndex((h) => !/\b(?:p[- ]?val|t[- ]?val|f[- ]?val|z[- ]?score|diff|change|ci\b|se\b|sd\b)\b/i.test(h) && /^(?:accuracy|acc|correct(?:\s+rate|\s+responses?)?)(?:\s*\(%\))?$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim()));
    const errCol = hdr.findIndex((h, idx) => idx !== accCol && !STAT_OR_DIFF_HEADER.test(h) && /^(?:error(?:\s+rate|s)?|incorrect(?:\s+rate|\s+responses?)?)(?:\s*\(%\))?$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim()));
    const omisCol = hdr.findIndex((h, idx) => idx !== accCol && idx !== errCol && !STAT_OR_DIFF_HEADER.test(h) && /^(?:omission(?:\s+rate|s)?|miss(?:es|\s+rate)?|timeout(?:s)?|no[- ]?response)(?:\s*\(%\))?$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim()));

    if (accCol !== -1 && errCol !== -1 && !isMedian) {
      const accPctHdr = /%|percent/i.test(hdr[accCol] ?? "");
      const errPctHdr = /%|percent/i.test(hdr[errCol] ?? "");
      const omisPctHdr = omisCol !== -1 && /%|percent/i.test(hdr[omisCol] ?? "");
      const hasOmissionCue = omisCol !== -1 || /\b(?:omission|miss(?:es|ed)?|timeout|no[- ]?response|unanswered|invalid\s+trial)\b/i.test(tblCtx);
      for (let r = 1; r < blk.rows.length; r++) {
        const cells = blk.rows[r] ?? [];
        if (cells.length < 3 || /^note\s*[:.]/i.test(cells[0] ?? "")) continue;
        const rowLabel = cells[0] || `Row ${r}`;
        if (/\b(?:p[- ]?val|t[- ]?val|f[- ]?val|diff|change|anova)\b/i.test(rowLabel)) continue;
        const aV = parseLeadingNum(cells[accCol] ?? "");
        const eV = parseLeadingNum(cells[errCol] ?? "");
        const oV = omisCol !== -1 ? parseLeadingNum(cells[omisCol] ?? "") : null;
        if (!aV || !eV || aV.val < 0 || eV.val < 0) continue;
        const isPct = aV.isPercent || eV.isPercent || accPctHdr || errPctHdr || aV.val > 1.05 || eV.val > 1.05;
        if (isPct && !aV.isPercent && !eV.isPercent && !accPctHdr && !errPctHdr && (aV.val > 100 || eV.val > 100)) continue;
        const aProp = isPct ? aV.val / 100 : aV.val;
        const eProp = isPct ? eV.val / 100 : eV.val;
        const oProp = oV ? (isPct || omisPctHdr || oV.isPercent ? oV.val / 100 : oV.val) : 0;
        if (aProp > 1.2 || eProp > 1.2 || oProp > 1.2) continue;
        const sum = aProp + eProp + oProp;
        const tol = (aV.halfUlp + eV.halfUlp + (oV?.halfUlp ?? 0)) / (isPct ? 100 : 1) + 0.025;
        if (sum > 1 + tol) {
          pushFinding(`acc-err-gt:${blk.startLine}:${r}:${aV.raw}:${eV.raw}`, {
            id: `neuro-lat-${findings.length + 1}`,
            detector: "neuro_laterality_psychophysics",
            label: `Accuracy + Error rate exceeds ${isPct ? "100%" : "1.0"} (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: cells.join("\t").slice(0, 220),
            reported: `Accuracy = ${aV.raw}${isPct ? "%" : ""}, Error = ${eV.raw}${isPct ? "%" : ""}${oV ? `, Omission = ${oV.raw}${isPct ? "%" : ""}` : ""}`,
            computed: `Sum = ${isPct ? `${(sum * 100).toFixed(2)}%` : sum.toFixed(3)} > ${isPct ? "100%" : "1.00"}`,
            explanation: `Disjoint trial outcomes (Accuracy + Error${oV ? " + Omission" : ""}) cannot exceed ${isPct ? "100%" : "1.00"} (invariant even under group averaging); reported sum is ${isPct ? `${(sum * 100).toFixed(2)}%` : sum.toFixed(3)}.`,
            assumption: "Accuracy and error rate represent disjoint proportions of the same trial set.",
          });
        } else if ((!hasOmissionCue || oV !== null) && sum < 1 - tol - 0.02) {
          pushFinding(`acc-err-lt:${blk.startLine}:${r}:${aV.raw}:${eV.raw}`, {
            id: `neuro-lat-${findings.length + 1}`,
            detector: "neuro_laterality_psychophysics",
            label: `Accuracy + Error rate fails to sum to ${isPct ? "100%" : "1.0"} (${rowLabel})`,
            severity: "HIGH",
            excerpt: cells.join("\t").slice(0, 220),
            reported: `Accuracy = ${aV.raw}${isPct ? "%" : ""}, Error = ${eV.raw}${isPct ? "%" : ""}${oV ? `, Omission = ${oV.raw}${isPct ? "%" : ""}` : ""}`,
            computed: `Sum = ${isPct ? `${(sum * 100).toFixed(2)}%` : sum.toFixed(3)} ≠ ${isPct ? "100%" : "1.00"}`,
            explanation: `Complementary accuracy and error rates${oV ? " (plus omissions)" : ""} sum to ${isPct ? `${(sum * 100).toFixed(2)}%` : sum.toFixed(3)}, contradicting ${isPct ? "100%" : "1.00"}.`,
            assumption: "All trials partitioned into correct and error outcomes (no unstated omission/timeout category).",
          });
        }
      }
    }

    const wfCol = hdr.findIndex((h) => !STAT_OR_DIFF_HEADER.test(h) && /^(?:weber\s+fraction|wf|weber\s+ratio|k\s*\(\s*weber\s*\))$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim()));
    const jndCol = hdr.findIndex((h) => !STAT_OR_DIFF_HEADER.test(h) && /^(?:jnd|Δi|delta\s*i|dl|difference\s+limen|threshold\s+increment)$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim()));
    const refCol = hdr.findIndex((h) => !STAT_OR_DIFF_HEADER.test(h) && /^(?:standard|reference|pedestal|base\s+intensity|stimulus\s+intensity|i\s*0?)$/i.test(h.replace(/\s*\([^)]*\)/g, "").trim()));

    if (wfCol !== -1 && jndCol !== -1 && refCol !== -1 && !isMedian) {
      const wfPctHdr = /%|percent/i.test(hdr[wfCol] ?? "");
      for (let r = 1; r < blk.rows.length; r++) {
        const cells = blk.rows[r] ?? [];
        if (cells.length < 3 || /^note\s*[:.]/i.test(cells[0] ?? "")) continue;
        const rowLabel = cells[0] || `Row ${r}`;
        const wfV = parseLeadingNum(cells[wfCol] ?? "");
        const jndV = parseLeadingNum(cells[jndCol] ?? "");
        const refV = parseLeadingNum(cells[refCol] ?? "");
        if (!wfV || !jndV || !refV || jndV.val <= 0 || refV.val <= 0) continue;
        const isPct = wfV.isPercent || wfPctHdr;
        const repProp = isPct ? wfV.val / 100 : wfV.val;
        const repHalf = isPct ? wfV.halfUlp / 100 : wfV.halfUlp;
        const expW = computeWeberFraction(jndV.val, refV.val);
        const wLo = Math.max(0, jndV.val - jndV.halfUlp) / (refV.val + refV.halfUlp);
        const wHi = (jndV.val + jndV.halfUlp) / Math.max(1e-9, refV.val - refV.halfUlp);
        const tol = repHalf + Math.max(0.05 * expW, 0.01);
        if (repProp < wLo - tol || repProp > wHi + tol) {
          pushFinding(`weber:${blk.startLine}:${r}:${jndV.raw}:${refV.raw}:${wfV.raw}`, {
            id: `neuro-lat-${findings.length + 1}`,
            detector: "neuro_laterality_psychophysics",
            label: `Weber fraction contradicts ΔI / I (${rowLabel})`,
            severity: "HIGH",
            excerpt: cells.join("\t").slice(0, 220),
            reported: `JND (ΔI) = ${jndV.raw}, Reference (I) = ${refV.raw}, Weber fraction = ${wfV.raw}${isPct ? "%" : ""}`,
            computed: `ΔI / I = ${isPct ? `${(expW * 100).toFixed(2)}%` : expW.toFixed(4)}`,
            explanation: `Weber's law defines k = ΔI / I = ${jndV.raw} / ${refV.raw} = ${expW.toFixed(4)}, contradicting reported ${wfV.raw}${isPct ? "%" : ""}.`,
            assumption: "Weber fraction computed as JND divided by reference intensity in matching units.",
          });
        }
      }
    }
  }

  return findings;
}

export function scanNeuroSdtReplay(text: string): AdvancedFinding[] {
  return scanNeuroSdtReplayImpl({ norm: normalizeText(text) });
}

export function scanNeuroDtiTensor(text: string): AdvancedFinding[] {
  return scanNeuroDtiTensorImpl({ norm: normalizeText(text) });
}

export function scanNeuroFmriCluster(text: string): AdvancedFinding[] {
  return scanNeuroFmriClusterImpl({ norm: normalizeText(text) });
}

export function scanNeuroEegSpectral(text: string): AdvancedFinding[] {
  return scanNeuroEegSpectralImpl({ norm: normalizeText(text) });
}

export function scanNeuroConnectomeGraph(text: string): AdvancedFinding[] {
  return scanNeuroConnectomeGraphImpl({ norm: normalizeText(text) });
}

export function scanNeuroLateralityPsychophysics(text: string): AdvancedFinding[] {
  return scanNeuroLateralityPsychophysicsImpl({ norm: normalizeText(text) });
}

export function scanFieldNeuroscience(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 16) return [];
  const shared: SharedNeuroContext = { norm: normalizeText(text) };
  return [
    ...scanNeuroSdtReplayImpl(shared),
    ...scanNeuroDtiTensorImpl(shared),
    ...scanNeuroFmriClusterImpl(shared),
    ...scanNeuroEegSpectralImpl(shared),
    ...scanNeuroConnectomeGraphImpl(shared),
    ...scanNeuroLateralityPsychophysicsImpl(shared),
  ];
}
