import type { AdvancedFinding } from "./advanced";

function decimalsOf(raw: string): number {
  const dot = raw.indexOf(".");
  return dot === -1 ? 0 : raw.length - dot - 1;
}

function halfUlp(raw: string): number {
  return 0.5 * Math.pow(10, -decimalsOf(raw));
}

function cleanNumStr(raw: string): string {
  return raw.replace(/[−–—]/g, "-").replace(/\s+/g, "").trim();
}

function normLabel(raw: string): string {
  return raw
    .trim()
    .replace(/^[(["'\s]+|[)\]"':\s]+$/g, "")
    .toLowerCase();
}

export function computeStudentT(
  m1: number,
  s1: number,
  n1: number,
  m2: number,
  s2: number,
  n2: number,
): number {
  const df = n1 + n2 - 2;
  if (df <= 0 || n1 < 2 || n2 < 2 || s1 < 0 || s2 < 0) return Number.NaN;
  const sp2 = ((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / df;
  const se = Math.sqrt(sp2 * (1 / n1 + 1 / n2));
  if (se <= 1e-12) return Number.NaN;
  return (m1 - m2) / se;
}

export function computeWelchT(
  m1: number,
  s1: number,
  n1: number,
  m2: number,
  s2: number,
  n2: number,
): number {
  if (n1 < 2 || n2 < 2 || s1 < 0 || s2 < 0) return Number.NaN;
  const se = Math.sqrt((s1 * s1) / n1 + (s2 * s2) / n2);
  if (se <= 1e-12) return Number.NaN;
  return (m1 - m2) / se;
}

export function twoSampleTRoundingBand(
  m1: number,
  s1: number,
  m2: number,
  s2: number,
  dm1: number,
  ds1: number,
  dm2: number,
  ds2: number,
  nPairs: Array<[number, number]>,
): { minAbs: number; maxAbs: number; centerStudent: number; centerWelch: number } | null {
  let minAbs = Infinity;
  let maxAbs = -Infinity;
  const firstPair = nPairs[0];
  if (!firstPair) return null;

  for (const [n1, n2] of nPairs) {
    for (const a of [-1, 0, 1]) {
      const mm1 = m1 + a * dm1;
      for (const b of [-1, 1]) {
        const ss1 = Math.max(1e-8, s1 + b * ds1);
        for (const c of [-1, 0, 1]) {
          const mm2 = m2 + c * dm2;
          for (const d of [-1, 1]) {
            const ss2 = Math.max(1e-8, s2 + d * ds2);
            const ts = Math.abs(computeStudentT(mm1, ss1, n1, mm2, ss2, n2));
            const tw = Math.abs(computeWelchT(mm1, ss1, n1, mm2, ss2, n2));
            if (Number.isFinite(ts)) {
              if (ts < minAbs) minAbs = ts;
              if (ts > maxAbs) maxAbs = ts;
            }
            if (Number.isFinite(tw)) {
              if (tw < minAbs) minAbs = tw;
              if (tw > maxAbs) maxAbs = tw;
            }
          }
        }
      }
    }
  }
  if (!Number.isFinite(minAbs) || !Number.isFinite(maxAbs)) return null;
  return {
    minAbs,
    maxAbs,
    centerStudent: Math.abs(computeStudentT(m1, s1, firstPair[0], m2, s2, firstPair[1])),
    centerWelch: Math.abs(computeWelchT(m1, s1, firstPair[0], m2, s2, firstPair[1])),
  };
}

export function pairedTFeasibilityBox(
  m1: number,
  s1: number,
  m2: number,
  s2: number,
  dm1: number,
  ds1: number,
  dm2: number,
  ds2: number,
  n: number,
  absTRep: number,
  dt: number,
): {
  tMin: number;
  tMax: number;
  rMin: number;
  rMax: number;
  impliedRCenter: number;
} | null {
  if (n < 3 || s1 <= 0 || s2 <= 0 || absTRep <= 0) return null;
  const sqrtN = Math.sqrt(n);

  let diffMin = Infinity;
  let diffMax = 0;
  for (const a of [-1, 1]) {
    for (const c of [-1, 1]) {
      const d = Math.abs(m1 + a * dm1 - (m2 + c * dm2));
      if (d < diffMin) diffMin = d;
      if (d > diffMax) diffMax = d;
    }
  }
  if ((m1 - dm1 - (m2 + dm2)) * (m1 + dm1 - (m2 - dm2)) <= 0) {
    diffMin = 0;
  }

  let sdSumMax = 0;
  let sdDiffMin = Infinity;
  for (const b of [-1, 1]) {
    const ss1 = Math.max(1e-8, s1 + b * ds1);
    for (const d of [-1, 1]) {
      const ss2 = Math.max(1e-8, s2 + d * ds2);
      if (ss1 + ss2 > sdSumMax) sdSumMax = ss1 + ss2;
      if (Math.abs(ss1 - ss2) < sdDiffMin) sdDiffMin = Math.abs(ss1 - ss2);
    }
  }
  if ((s1 - ds1 - (s2 + ds2)) * (s1 + ds1 - (s2 - ds2)) <= 0) {
    sdDiffMin = 0;
  }

  const tMin = sdSumMax > 0 ? (diffMin * sqrtN) / sdSumMax : 0;
  const tMax = sdDiffMin > 1e-9 ? (diffMax * sqrtN) / sdDiffMin : Infinity;

  let rMin = Infinity;
  let rMax = -Infinity;
  for (const a of [-1, 0, 1]) {
    const mm1 = m1 + a * dm1;
    for (const b of [-1, 1]) {
      const ss1 = Math.max(1e-8, s1 + b * ds1);
      for (const c of [-1, 0, 1]) {
        const mm2 = m2 + c * dm2;
        for (const d of [-1, 1]) {
          const ss2 = Math.max(1e-8, s2 + d * ds2);
          for (const e of [-1, 1]) {
            const tt = Math.max(1e-6, absTRep + e * dt);
            const sdD = (Math.abs(mm1 - mm2) * sqrtN) / tt;
            const r = (ss1 * ss1 + ss2 * ss2 - sdD * sdD) / (2 * ss1 * ss2);
            if (r < rMin) rMin = r;
            if (r > rMax) rMax = r;
          }
        }
      }
    }
  }
  const sdDCenter = (Math.abs(m1 - m2) * sqrtN) / absTRep;
  const impliedRCenter =
    (s1 * s1 + s2 * s2 - sdDCenter * sdDCenter) / (2 * s1 * s2);

  return { tMin, tMax, rMin, rMax, impliedRCenter };
}

export function compute2x2Chi2Variants(
  a: number,
  n1: number,
  c: number,
  n2: number,
): { pearson: number; yates: number; g2: number; mh: number } | null {
  const b = n1 - a;
  const d = n2 - c;
  if (a < 0 || b < 0 || c < 0 || d < 0) return null;
  const N = n1 + n2;
  const r1 = a + b;
  const r2 = c + d;
  const c1 = a + c;
  const c2 = b + d;
  const denom = r1 * r2 * c1 * c2;
  if (N <= 1 || denom <= 0) return null;
  const det = Math.abs(a * d - b * c);
  const pearson = (N * det * det) / denom;
  const yatesNum = Math.max(0, det - N / 2);
  const yates = (N * yatesNum * yatesNum) / denom;
  const mh = ((N - 1) / N) * pearson;

  const cells: Array<[number, number]> = [
    [a, (r1 * c1) / N],
    [b, (r1 * c2) / N],
    [c, (r2 * c1) / N],
    [d, (r2 * c2) / N],
  ];
  let g2 = 0;
  for (const [obs, exp] of cells) {
    if (obs > 0 && exp > 0) g2 += 2 * obs * Math.log(obs / exp);
  }
  return { pearson, yates, g2, mh };
}

interface GroupSizeDecl {
  map: Map<string, Set<number>>;
  participantPairs: Set<string>;
  pairs: Array<{ a: string; nA: number; b: string; nB: number }>;
}

const PAIRED_GROUP_SIZE_RE =
  /\b(\d{1,5})\s+([A-Za-z][A-Za-z0-9-]{1,16})\s+and\s+(\d{1,5})\s+([A-Za-z][A-Za-z0-9-]{1,16})\s+(participants?|patients?|subjects?|individuals?|adults?|children|students?|controls?|volunteers?|adjectives?|words?|stimuli|items?|trials?|animals?|mice|rats)\b/gi;

const PAREN_GROUP_SIZE_RE = /\b([A-Za-z][A-Za-z0-9-]{1,16})\s*\(\s*[nN]\s*=\s*(\d{1,5})\s*\)/g;

const CHI2_PROSE_RE =
  /([A-Za-z][A-Za-z0-9-]{1,16})\s*:\s*(\d{1,5})(?:\s*\/\s*(\d{1,5}))?(?:\s+[a-z][a-z-]{1,18})?\s*[,;]\s*([A-Za-z][A-Za-z0-9-]{1,16})\s*:\s*(\d{1,5})(?:\s*\/\s*(\d{1,5}))?(?:\s+[a-z][a-z-]{1,18})?\s*[,;]\s*(?:χ\s*2|χ²|chi[- ]?square|chi2)\s*\(\s*1\s*(?:,\s*(?:[Nn]\s*=\s*)?(\d{2,6}))?\s*\)\s*=\s*(\d+(?:\.\d+)?)/gi;

function extractDeclaredGroupSizes(normText: string): GroupSizeDecl {
  const map = new Map<string, Set<number>>();
  const participantPairs = new Set<string>();
  const pairs: Array<{ a: string; nA: number; b: string; nB: number }> = [];

  const add = (label: string, n: number) => {
    if (!Number.isInteger(n) || n < 3 || n > 100000) return;
    const key = normLabel(label);
    if (key.length < 2 || /^(?:of|in|to|at|by|or|an|as|on|no|vs|df|sd|se|ci)$/i.test(key)) {
      return;
    }
    const set = map.get(key) ?? new Set<number>();
    set.add(n);
    map.set(key, set);
  };

  for (const m of normText.matchAll(PAIRED_GROUP_SIZE_RE)) {
    const nA = parseInt(m[1] ?? "0", 10);
    const a = m[2] ?? "";
    const nB = parseInt(m[3] ?? "0", 10);
    const b = m[4] ?? "";
    const unit = m[5] ?? "";
    if (a && b && nA >= 3 && nB >= 3) {
      add(a, nA);
      add(b, nB);
      pairs.push({ a: normLabel(a), nA, b: normLabel(b), nB });
      if (/^(?:participants?|patients?|subjects?|individuals?|adults?|children|students?|controls?|volunteers?|animals?|mice|rats)$/i.test(unit)) {
        participantPairs.add(pairKey(a, b));
      }
    }
  }

  for (const m of normText.matchAll(PAREN_GROUP_SIZE_RE)) {
    if (m[1] && m[2]) add(m[1], parseInt(m[2], 10));
  }

  return { map, participantPairs, pairs };
}

function lineBoundsAt(text: string, pos: number): [number, number] {
  const clamped = Math.max(0, Math.min(text.length, pos));
  const start = clamped === 0 ? 0 : text.lastIndexOf("\n", clamped - 1) + 1;
  const nextNl = text.indexOf("\n", clamped);
  const end = nextNl === -1 ? text.length : nextNl;
  return [start, end];
}

function isTabularLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (trimmed.includes("\t") || trimmed.includes("|")) return true;
  if (/\S {2,}\S/.test(trimmed)) {
    const withoutSentenceDoubleSpace = trimmed.replace(/([.!?]) {2}(?=[A-Z])/g, "$1 ");
    if (/\S {2,}\S/.test(withoutSentenceDoubleSpace)) return true;
  }
  return false;
}

function isListStartLine(line: string): boolean {
  return /^\s*(?:[-*•–—▪◦]|\d+[.)]|[a-z][.)])\s+/.test(line);
}

const HEADING_MINOR_WORDS = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "by",
  "for",
  "from",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
  "vs",
  "with",
]);

function isStrongHeadingLine(trimmed: string): boolean {
  if (!trimmed || trimmed.length > 80) return false;
  if (/[,;:\-–—(=]$/.test(trimmed) || /[=<>]/.test(trimmed)) return false;
  if (!/[A-Za-z]/.test(trimmed)) return false;
  if (
    trimmed.length >= 3 &&
    trimmed === trimmed.toUpperCase() &&
    trimmed !== trimmed.toLowerCase()
  ) {
    return true;
  }
  const words = trimmed.split(/\s+/);
  if (words.length > 10) return false;
  return /^(?:(?:Chapter|Section|Part|Study|Experiment|Table|Figure|Fig\.?|Appendix)\s+[A-Za-z0-9]+(?:[.:—–-]|\s+[A-Z])|[1-9]\d*(?:\.\d+)+\.?\s+[A-Z])/.test(
    trimmed,
  );
}

function isSoftHeadingLine(trimmed: string): boolean {
  if (!trimmed || trimmed.length > 65) return false;
  if (/[,;:\-–—(=]$/.test(trimmed) || /[=<>]/.test(trimmed)) return false;
  if (/[.!?]["')\]”’]*$/.test(trimmed)) return false;
  if (/[,;()]/.test(trimmed) || !/[A-Za-z]/.test(trimmed)) return false;

  const words = trimmed.split(/\s+/);
  if (words.length <= 3 && trimmed.length <= 32 && /^[A-Z]/.test(trimmed)) {
    return true;
  }
  if (words.length >= 2 && words.length <= 8) {
    let contentCount = 0;
    let titledCount = 0;
    for (let i = 0; i < words.length; i++) {
      const w = words[i] ?? "";
      const clean = w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
      if (!clean || !/[A-Za-z]/.test(clean)) continue;
      if (i > 0 && HEADING_MINOR_WORDS.has(clean.toLowerCase())) continue;
      contentCount++;
      if (/^[A-Z]/.test(clean)) titledCount++;
    }
    if (contentCount >= 2 && titledCount / contentCount >= 0.75) {
      return true;
    }
  }
  return false;
}

function endsWithTerminalPunctuation(line: string): boolean {
  const trimmed = line.trimEnd();
  const m = trimmed.match(/([.!?])["')\]”’]*$/);
  if (!m) return false;
  if (m[1] !== ".") return true;
  const dotIdx = trimmed.lastIndexOf(".");
  const before = trimmed.slice(Math.max(0, dotIdx - 8), dotIdx);
  return !/\b(?:vs|et\s+al|Fig|Table|No|Dr|St|e\.g|i\.e|Eq|Ref|Ch|Sec)\s*$/i.test(before);
}

function isProseLineWrap(prevLine: string, nextLine: string): boolean {
  const prev = prevLine.trim();
  const next = nextLine.trim();
  if (!prev || !next) return false;
  if (isTabularLine(prev) || isTabularLine(next)) return false;
  if (isListStartLine(next)) return false;
  if (isStrongHeadingLine(prev) || isStrongHeadingLine(next)) return false;
  if (isSoftHeadingLine(next)) return false;
  if (isSoftHeadingLine(prev) && !/^[a-z]/.test(next)) return false;
  if (endsWithTerminalPunctuation(prev)) return false;
  return true;
}

function spansNonProseLineBreak(normText: string, idx: number, matchLen: number): boolean {
  const matchEnd = idx + matchLen;
  let nl = normText.indexOf("\n", idx);
  while (nl !== -1 && nl < matchEnd) {
    const [prevStart, prevEnd] = lineBoundsAt(normText, nl);
    const [nextStart, nextEnd] = lineBoundsAt(normText, nl + 1);
    const prevLine = normText.slice(prevStart, prevEnd);
    const nextLine = normText.slice(nextStart, nextEnd);
    if (!isProseLineWrap(prevLine, nextLine)) {
      return true;
    }
    nl = normText.indexOf("\n", nl + 1);
  }
  return false;
}

function extractEnclosingSentence(normText: string, idx: number, matchLen: number): string {
  const minStart = Math.max(0, idx - 420);
  let [currStart, currEnd] = lineBoundsAt(normText, idx);
  let sStart = Math.max(minStart, currStart);

  while (currStart > minStart) {
    const prevNl = currStart - 1;
    if (prevNl < 0 || normText[prevNl] !== "\n") break;
    const [prevStart, prevEnd] = lineBoundsAt(normText, prevNl);
    const prevLine = normText.slice(prevStart, prevEnd);
    const currLine = normText.slice(currStart, currEnd);
    if (!isProseLineWrap(prevLine, currLine)) break;
    currStart = prevStart;
    currEnd = prevEnd;
    sStart = Math.max(minStart, currStart);
  }

  for (let p = idx - 1; p >= sStart + 1; p--) {
    const ch = normText[p];
    if (ch !== "." && ch !== "!" && ch !== "?") continue;
    const next = normText[p + 1] ?? "";
    const nextNonWs = normText.slice(p + 1, p + 10).match(/^["')\]”’]*\s+["'(“‘[]*([A-Z])/);
    if (!nextNonWs) continue;
    if (/\d/.test(next)) continue;
    const beforeWord = normText.slice(Math.max(0, p - 6), p);
    if (/\b(?:vs|et\s+al|Fig|Table|No|Dr|St|p\s*[<>=])\s*$/i.test(beforeWord)) continue;
    sStart = p + 1;
    break;
  }

  const maxEnd = Math.min(normText.length, idx + matchLen + 180);
  let [fwdStart, fwdEnd] = lineBoundsAt(normText, idx + matchLen);
  let sEnd = Math.min(maxEnd, fwdEnd);

  while (fwdEnd < maxEnd) {
    if (fwdEnd >= normText.length || normText[fwdEnd] !== "\n") break;
    const [nextStart, nextEnd] = lineBoundsAt(normText, fwdEnd + 1);
    const currLine = normText.slice(fwdStart, fwdEnd);
    const nextLine = normText.slice(nextStart, nextEnd);
    if (!isProseLineWrap(currLine, nextLine)) break;
    fwdStart = nextStart;
    fwdEnd = nextEnd;
    sEnd = Math.min(maxEnd, fwdEnd);
  }

  for (let p = idx + matchLen; p < sEnd; p++) {
    const ch = normText[p];
    if (ch !== "." && ch !== "!" && ch !== "?") continue;
    const next = normText[p + 1] ?? "";
    if (/\d/.test(next)) continue;
    if (p + 1 === normText.length || /\s/.test(next)) {
      sEnd = p + 1;
      break;
    }
  }
  return normText.slice(sStart, sEnd).replace(/\s+/g, " ").trim();
}

const EXCLUDE_TWO_SAMPLE_CUE =
  /\b(?:paired[- ]samples?|paired\s+t|within[- ]subjects?|repeated[- ]measures|dependent[- ]samples?|cross[- ]?over|treatment\s+periods?|wash[- ]?out|ANCOVA|MANCOVA|covariate|adjusted\s+for|controlling\s+for|mixed[- ]effects|linear\s+mixed|LMM\b|GLMM\b|Satterthwaite|Kenward[- ]?Roger|multilevel|GEE\b|bootstrap(?:ped)?|permutation|Mann[- ]?Whitney|Wilcoxon|log[- ]?transform|Tukey(?:'s)?|Bonferroni|Sidak|Šidák|Dunnett(?:'s)?|Games[- ]?Howell|Scheff[eé]|post[- ]?hoc|planned\s+contrast|estimated\s+marginal|emmeans|LSMeans|SE\s*=|SEM\s*=|standard\s+error|median|IQR)\b/i;

const PAIRED_CUE =
  /\b(?:paired[- ]samples?|paired\s+t(?:-?test)?s?|within[- ]subjects?|repeated[- ]measures|dependent[- ]samples?|follow-?up\s+paired)\b/i;

const TWO_GROUP_INLINE_RE =
  /([A-Za-z][A-Za-z0-9/-]{1,18})\s*:\s*(?:M|mean)\s*=\s*([−–—-]?\d+(?:\.\d+)?)(?:\s+[a-z]{1,12})?\s*[,;]\s*SD\s*=\s*(\d+(?:\.\d+)?)\s*[,;]\s*([A-Za-z][A-Za-z0-9/-]{1,18})\s*:\s*(?:M|mean)\s*=\s*([−–—-]?\d+(?:\.\d+)?)(?:\s+[a-z]{1,12})?\s*[,;]\s*SD\s*=\s*(\d+(?:\.\d+)?)\s*[,;]\s*t\s*\(\s*(\d+(?:\.\d+)?)\s*\)\s*=\s*([−–—-]?\s*\d+(?:\.\d+)?)(?![\d.])(?!\s*(?:[×xX*·]\s*10|[eE][+-]?\d))/gi;

function pairKey(a: string, b: string): string {
  return [normLabel(a), normLabel(b)].toSorted().join("|");
}

export function scanInlineStats(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const normText = text.replace(/\r\n?/g, "\n").replace(/[\u2009\u00a0\u202f]/g, " ");

  const decl = extractDeclaredGroupSizes(normText);

  const establishedTwoSamplePairs = new Set<string>();

  interface InlineTMatch {
    idx: number;
    raw: string;
    lbl1: string;
    lbl2: string;
    m1Raw: string;
    s1Raw: string;
    m2Raw: string;
    s2Raw: string;
    dfRaw: string;
    tRaw: string;
    sent: string;
  }

  const matches: InlineTMatch[] = [];
  for (const m of normText.matchAll(TWO_GROUP_INLINE_RE)) {
    const idx = m.index ?? 0;
    if (spansNonProseLineBreak(normText, idx, m[0].length)) continue;
    const lbl1 = m[1] ?? "";
    const m1Raw = cleanNumStr(m[2] ?? "");
    const s1Raw = cleanNumStr(m[3] ?? "");
    const lbl2 = m[4] ?? "";
    const m2Raw = cleanNumStr(m[5] ?? "");
    const s2Raw = cleanNumStr(m[6] ?? "");
    const dfRaw = m[7] ?? "";
    const tRaw = cleanNumStr(m[8] ?? "");
    if (!lbl1 || !lbl2 || !m1Raw || !s1Raw || !m2Raw || !s2Raw || !dfRaw || !tRaw) continue;

    const sent = extractEnclosingSentence(normText, idx, m[0].length);

    matches.push({ idx, raw: m[0], lbl1, lbl2, m1Raw, s1Raw, m2Raw, s2Raw, dfRaw, tRaw, sent });

    const dfVal = Number(dfRaw);
    const k1 = normLabel(lbl1);
    const k2 = normLabel(lbl2);
    const ns1 = decl.map.get(k1);
    const ns2 = decl.map.get(k2);
    if (ns1 && ns2 && Number.isInteger(dfVal)) {
      for (const n1 of ns1) {
        for (const n2 of ns2) {
          if (Math.abs(n1 + n2 - 2 - dfVal) <= 1) {
            establishedTwoSamplePairs.add(pairKey(k1, k2));
          }
        }
      }
    }
  }

  for (const item of matches) {
    const m1 = Number(item.m1Raw);
    const s1 = Number(item.s1Raw);
    const m2 = Number(item.m2Raw);
    const s2 = Number(item.s2Raw);
    const df = Number(item.dfRaw);
    const tVal = Number(item.tRaw);
    if (
      !Number.isFinite(m1) ||
      !Number.isFinite(s1) ||
      !Number.isFinite(m2) ||
      !Number.isFinite(s2) ||
      !Number.isFinite(df) ||
      !Number.isFinite(tVal) ||
      s1 <= 0 ||
      s2 <= 0 ||
      df < 4 ||
      df > 100000
    ) {
      continue;
    }

    const k1 = normLabel(item.lbl1);
    const k2 = normLabel(item.lbl2);
    const isPairedSent = PAIRED_CUE.test(item.sent);
    const absT = Math.abs(tVal);

    if (
      !isPairedSent &&
      Number.isInteger(df) &&
      k1 !== k2 &&
      establishedTwoSamplePairs.has(pairKey(k1, k2)) &&
      (decl.participantPairs.size === 0 || decl.participantPairs.has(pairKey(k1, k2))) &&
      !/\b(?:matched[- ]pairs?|subsample|subset|missing|excluded|half\s+of)\b/i.test(item.sent)
    ) {
      const ns1 = decl.map.get(k1);
      const ns2 = decl.map.get(k2);
      if (ns1 && ns2) {
        const matchedFull = [...ns1].some((n1) =>
          [...ns2].some((n2) => Math.abs(n1 + n2 - 2 - df) <= 2),
        );
        const matchedHalf = [...ns1].some((n1) =>
          [...ns2].some(
            (n2) => n1 >= 5 && n2 >= 5 && (df === n1 - 1 || df === n2 - 1),
          ),
        );
        if (!matchedFull && matchedHalf) {
          const n1Rep = [...ns1][0];
          const n2Rep = [...ns2][0];
          if (n1Rep === undefined || n2Rep === undefined) continue;
          const expectedDf = n1Rep + n2Rep - 2;
          const key = `bg-df:${pairKey(k1, k2)}:${df}:${item.tRaw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `inline-bg-df-${findings.length + 1}`,
              detector: "inline_t_replay",
              label: `Between-group t-test uses paired-sample df = ${df} instead of N − 2 = ${expectedDf}`,
              severity: "HIGH",
              excerpt: item.raw.slice(0, 200),
              reported: `${item.lbl1} vs ${item.lbl2}: t(${item.dfRaw}) = ${item.tRaw}`,
              computed: `Expected between-group df = n₁ + n₂ − 2 = ${n1Rep} + ${n2Rep} − 2 = ${expectedDf} (printed ${df} = n − 1)`,
              explanation: `Elsewhere in the paper, ${item.lbl1} (n = ${n1Rep}) vs ${item.lbl2} (n = ${n2Rep}) is a between-subjects comparison with df = ${expectedDf}, yet this comparison prints t(${df}) = ${item.tRaw} (matching paired-test df = n − 1).`,
              assumption:
                "Applies when both group labels refer to the same independent groups without unstated 50% missingness or paired matching.",
            });
          }
          continue;
        }
      }
    }

    if (
      isPairedSent &&
      Number.isInteger(df) &&
      absT >= 0.05 &&
      !/\b(?:ANCOVA|covariate|adjusted|mixed[- ]effects|SE\s*=|SEM\s*=|standard\s+error)\b/i.test(
        item.sent,
      )
    ) {
      const n = df + 1;
      const box = pairedTFeasibilityBox(
        m1,
        s1,
        m2,
        s2,
        halfUlp(item.m1Raw),
        halfUlp(item.s1Raw),
        halfUlp(item.m2Raw),
        halfUlp(item.s2Raw),
        n,
        absT,
        halfUlp(item.tRaw),
      );
      if (box) {
        const ht = halfUlp(item.tRaw);
        const tooLow = absT + ht < box.tMin - 0.02 && box.rMax < -1.02;
        const tooHigh =
          Number.isFinite(box.tMax) && absT - ht > box.tMax + 0.02 && box.rMin > 1.02;
        if (tooLow || tooHigh) {
          const key = `paired-t:${item.m1Raw}:${item.s1Raw}:${item.m2Raw}:${item.s2Raw}:${df}:${item.tRaw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `inline-paired-t-${findings.length + 1}`,
              detector: "inline_paired_t_bounds",
              label: "Paired t-statistic impossible for printed marginal means and SDs (|r| > 1)",
              severity: "CRITICAL",
              excerpt: item.raw.slice(0, 200),
              reported: `t(${df}) = ${item.tRaw} (M₁=${item.m1Raw}, SD₁=${item.s1Raw}; M₂=${item.m2Raw}, SD₂=${item.s2Raw})`,
              computed: `Feasible |t| ∈ [${box.tMin.toFixed(2)}, ${Number.isFinite(box.tMax) ? box.tMax.toFixed(2) : "∞"}]; implied r ∈ [${box.rMin.toFixed(2)}, ${box.rMax.toFixed(2)}]`,
              explanation: `For a paired t-test with n = ${n}, the SD of differences must lie in [|SD₁ − SD₂|, SD₁ + SD₂], forcing |r| ≤ 1. Across the full half-digit rounding box, printed t(${df}) = ${item.tRaw} implies correlation r ∈ [${box.rMin.toFixed(2)}, ${box.rMax.toFixed(2)}], outside [-1, 1].`,
              assumption:
                "Applies to standard paired-samples t-tests computed on the same n = df + 1 cases whose marginal M and SD are printed.",
            });
          }
        }
      }
      continue;
    }

    if (EXCLUDE_TWO_SAMPLE_CUE.test(item.sent)) continue;
    const nPairs: Array<[number, number]> = [];
    const ns1 = decl.map.get(k1);
    const ns2 = decl.map.get(k2);
    if (ns1 && ns2) {
      for (const n1 of ns1) {
        for (const n2 of ns2) {
          if (Number.isInteger(df) && n1 + n2 - 2 === df) {
            nPairs.push([n1, n2]);
          } else if (!Number.isInteger(df) && df >= Math.min(n1, n2) - 1 && df <= n1 + n2 - 2) {
            nPairs.push([n1, n2]);
          }
        }
      }
    }
    if (nPairs.length === 0) {
      const wideCtx = normText.slice(
        Math.max(0, item.idx - 320),
        Math.min(normText.length, item.idx + item.raw.length + 240),
      );
      if (
        /\b(?:cross[- ]?over|treatment\s+periods?|wash[- ]?out|period\s+1\b[\s\S]{0,80}\bperiod\s+2\b|within[- ]subjects?|repeated[- ]measures|paired[- ]samples?|Tukey(?:'s)?|Bonferroni|Sidak|Šidák|Dunnett(?:'s)?|Games[- ]?Howell|Scheff[eé]|post[- ]?hoc|planned\s+contrast|estimated\s+marginal|emmeans|LSMeans|Satterthwaite|Kenward[- ]?Roger|linear\s+mixed)\b/i.test(
          wideCtx,
        )
      ) {
        continue;
      }
      if (Number.isInteger(df)) {
        const singleN = df + 1;
        const singleNRe = new RegExp(
          `\\b(?:of\\s+the\\s+${singleN}\\s+(?:participants?|patients?|subjects?|individuals?)|(?:n|N)\\s*=\\s*${singleN}\\b)`,
          "i",
        );
        if (singleNRe.test(wideCtx)) continue;
      }
    }
    if (nPairs.length === 0 && Number.isInteger(df)) {
      const totalN = df + 2;
      for (const p of decl.pairs) {
        if (p.nA + p.nB === totalN) {
          nPairs.push([p.nA, p.nB]);
          if (p.nA !== p.nB) nPairs.push([p.nB, p.nA]);
        }
      }
      if (nPairs.length === 0) {
        const loN = Math.max(3, Math.floor(totalN * 0.2));
        const hiN = Math.min(totalN - 3, Math.ceil(totalN * 0.8));
        const midN = Math.floor(totalN / 2);
        const candidates = new Set<number>([loN, midN, totalN - midN, hiN]);
        for (const n1 of candidates) {
          const n2 = totalN - n1;
          if (n1 >= 3 && n2 >= 3) nPairs.push([n1, n2]);
        }
      }
    }
    if (nPairs.length === 0) continue;

    const band = twoSampleTRoundingBand(
      m1,
      s1,
      m2,
      s2,
      halfUlp(item.m1Raw),
      halfUlp(item.s1Raw),
      halfUlp(item.m2Raw),
      halfUlp(item.s2Raw),
      nPairs,
    );
    if (!band) continue;

    const ht = halfUlp(item.tRaw);
    const gap =
      absT + ht < band.minAbs
        ? band.minAbs - (absT + ht)
        : absT - ht > band.maxAbs
          ? absT - ht - band.maxAbs
          : 0;

    if (gap > 0.15 && gap > 0.15 * Math.max(absT, band.maxAbs)) {
      const key = `t-replay:${item.m1Raw}:${item.s1Raw}:${item.m2Raw}:${item.s2Raw}:${item.dfRaw}:${item.tRaw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `inline-t-${findings.length + 1}`,
          detector: "inline_t_replay",
          label: `Two-sample t-statistic contradicts printed group means and SDs (${item.lbl1} vs ${item.lbl2})`,
          severity: gap > 0.5 ? "CRITICAL" : "HIGH",
          excerpt: item.raw.slice(0, 200),
          reported: `t(${item.dfRaw}) = ${item.tRaw} (${item.lbl1}: M=${item.m1Raw}, SD=${item.s1Raw}; ${item.lbl2}: M=${item.m2Raw}, SD=${item.s2Raw})`,
          computed: `|t| = ${band.centerStudent.toFixed(3)} (Student) / ${band.centerWelch.toFixed(3)} (Welch); full rounding band [${band.minAbs.toFixed(3)}, ${band.maxAbs.toFixed(3)}]`,
          explanation: `Recomputing both Student and Welch two-sample t-statistics from the printed means and SDs over the half-digit rounding box yields |t| ∈ [${band.minAbs.toFixed(3)}, ${band.maxAbs.toFixed(3)}], contradicting reported |t(${item.dfRaw})| = ${absT.toFixed(2)} by ${gap.toFixed(3)}.`,
          assumption:
            "Assumes an unadjusted independent-samples t-test on the printed raw group means and SDs (not SEs, covariate-adjusted means, or transformed scores).",
        });
      }
    }
  }

  for (const m of normText.matchAll(CHI2_PROSE_RE)) {
    const lbl1 = m[1] ?? "";
    const a = parseInt(m[2] ?? "-1", 10);
    const explicitN1 = m[3] ? parseInt(m[3], 10) : null;
    const lbl2 = m[4] ?? "";
    const c = parseInt(m[5] ?? "-1", 10);
    const explicitN2 = m[6] ? parseInt(m[6], 10) : null;
    const statedN = m[7] ? parseInt(m[7], 10) : null;
    const chiRaw = m[8] ?? "";
    const repChi = Number(chiRaw);
    if (!Number.isFinite(repChi) || a < 0 || c < 0) continue;

    const candPairs: Array<[number, number]> = [];
    if (explicitN1 !== null && explicitN2 !== null) {
      if (statedN === null || explicitN1 + explicitN2 === statedN) {
        candPairs.push([explicitN1, explicitN2]);
      }
    } else {
      const ns1 = decl.map.get(normLabel(lbl1));
      const ns2 = decl.map.get(normLabel(lbl2));
      if (ns1 && ns2) {
        for (const n1 of ns1) {
          for (const n2 of ns2) {
            if (statedN === null || n1 + n2 === statedN) {
              candPairs.push([n1, n2]);
            }
          }
        }
      }
    }
    if (candPairs.length === 0) continue;

    let anyConsistent = false;
    let bestVariant: { n1: number; n2: number; vars: NonNullable<ReturnType<typeof compute2x2Chi2Variants>>; minDiff: number } | null = null;

    for (const [n1, n2] of candPairs) {
      if (a > n1 || c > n2) continue;
      const vars = compute2x2Chi2Variants(a, n1, c, n2);
      if (!vars) continue;
      const minDiff = Math.min(
        Math.abs(repChi - vars.pearson),
        Math.abs(repChi - vars.yates),
        Math.abs(repChi - vars.g2),
        Math.abs(repChi - vars.mh),
      );
      const refScale = Math.max(repChi, Math.min(vars.pearson, vars.yates));
      if (minDiff <= Math.max(0.5, 0.2 * refScale) + halfUlp(chiRaw)) {
        anyConsistent = true;
        break;
      }
      if (!bestVariant || minDiff < bestVariant.minDiff) {
        bestVariant = { n1, n2, vars, minDiff };
      }
    }

    if (!anyConsistent && bestVariant) {
      const key = `prose-chi2:${a}:${bestVariant.n1}:${c}:${bestVariant.n2}:${chiRaw}`;
      if (!seen.has(key)) {
        seen.add(key);
        const { n1, n2, vars } = bestVariant;
        findings.push({
          id: `inline-chi2-${findings.length + 1}`,
          detector: "inline_prose_chi2",
          label: `Inline 2×2 χ² contradicts group binary counts (${lbl1} vs ${lbl2})`,
          severity: bestVariant.minDiff > 1.5 ? "CRITICAL" : "HIGH",
          excerpt: m[0].slice(0, 200),
          reported: `${lbl1} ${a}/${n1} vs ${lbl2} ${c}/${n2}, χ²(1, N=${n1 + n2}) = ${chiRaw}`,
          computed: `Pearson χ² = ${vars.pearson.toFixed(3)}, Yates = ${vars.yates.toFixed(3)}, G² = ${vars.g2.toFixed(3)}`,
          explanation: `From the 2×2 table (${a}/${n1} vs ${c}/${n2}), Pearson χ² = ${vars.pearson.toFixed(3)}, Yates-corrected χ² = ${vars.yates.toFixed(3)}, and likelihood-ratio G² = ${vars.g2.toFixed(3)}, all disagreeing substantially with reported χ² = ${chiRaw}.`,
          assumption:
            "Applies to unweighted 2×2 contingency tables on the declared group sizes.",
        });
      }
    }
  }

  return findings;
}
