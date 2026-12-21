import type { AdvancedFinding } from "./advanced";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
}

function parseNum(raw: string): NumVal | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!cleaned || /^[<>≤≥]/.test(cleaned)) return null;
  const m = cleaned.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(?:\s*[*†‡]+)?$/);
  if (!m?.[1]) return null;
  const numStr = m[1];
  const val = Number(numStr);
  if (!Number.isFinite(val)) return null;
  const dot = numStr.indexOf(".");
  const decimals = dot === -1 ? 0 : numStr.length - dot - 1;
  return {
    val,
    raw: numStr,
    decimals,
    halfUlp: 0.5 * Math.pow(10, -decimals),
  };
}

function parseLeadingNum(raw: string): NumVal | null {
  const trimmed = raw.trim().replace(/[−–—]/g, "-");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const direct = parseNum(trimmed);
  if (direct) return direct;
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))\s*\(/);
  if (!m?.[1]) return null;
  return parseNum(m[1]);
}

function parsePackedChi2Df(raw: string): { chi2: NumVal; df: NumVal } | null {
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  const m = trimmed.match(/^(\d+(?:\.\d+)?)\s*\(\s*(\d+)\s*\)/);
  if (!m?.[1] || !m[2]) return null;
  const chi2 = parseNum(m[1]);
  const df = parseNum(m[2]);
  if (!chi2 || !df) return null;
  return { chi2, df };
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + len + 90);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

const NUMBER_WORDS: Record<string, number> = {
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
};

// --- Pure Psychometric Helpers (exported for unit tests) ---

export function isValidICvi(
  val: number,
  decimals: number,
  nExperts: number,
): boolean {
  if (!Number.isInteger(nExperts) || nExperts < 2 || val < 0 || val > 1) {
    return false;
  }
  const tol = 0.5 * Math.pow(10, -decimals) + 1e-6;
  const nearest = Math.round(val * nExperts);
  return (
    nearest >= 0 &&
    nearest <= nExperts &&
    Math.abs(nearest / nExperts - val) <= tol
  );
}

export function isValidAnySmallDenomICvi(
  val: number,
  decimals: number,
  maxN: number,
): boolean {
  if (!Number.isInteger(maxN) || maxN < 2 || val < 0 || val > 1) return false;
  for (let d = 2; d <= maxN; d++) {
    if (isValidICvi(val, decimals, d)) return true;
  }
  return false;
}

export function isValidLawsheCvr(
  val: number,
  decimals: number,
  nExperts: number,
): boolean {
  if (!Number.isInteger(nExperts) || nExperts < 2 || val < -1 || val > 1) {
    return false;
  }
  const tol = 0.5 * Math.pow(10, -decimals) + 1e-6;
  const ne = Math.round(((val + 1) * nExperts) / 2);
  return (
    ne >= 0 &&
    ne <= nExperts &&
    Math.abs((2 * ne) / nExperts - 1 - val) <= tol
  );
}

export function computeCttSem(sd: number, reliability: number): number {
  if (
    !Number.isFinite(sd) ||
    !Number.isFinite(reliability) ||
    sd < 0 ||
    reliability < 0 ||
    reliability > 1
  ) {
    return Number.NaN;
  }
  return sd * Math.sqrt(1 - reliability);
}

export function computeMdc(sem: number, confidence: 90 | 95 = 95): number {
  if (!Number.isFinite(sem) || sem < 0) return Number.NaN;
  const z = confidence === 90 ? 1.6448536 : 1.959964;
  return z * Math.SQRT2 * sem;
}

export function computeSpearmanBrown(rHalf: number): number {
  if (!Number.isFinite(rHalf) || rHalf <= -1 || rHalf > 1) return Number.NaN;
  return (2 * rHalf) / (1 + rHalf);
}

export function computeDisattenuatedR(
  rObs: number,
  rxx: number,
  ryy: number,
): number {
  if (
    !Number.isFinite(rObs) ||
    !Number.isFinite(rxx) ||
    !Number.isFinite(ryy) ||
    rxx <= 0 ||
    ryy <= 0 ||
    rxx > 1 ||
    ryy > 1
  ) {
    return Number.NaN;
  }
  return rObs / Math.sqrt(rxx * ryy);
}

// --- 1. Content Validity Index (I-CVI / S-CVI) & Lawshe CVR ---

const THRESHOLD_CUE_RE =
  /(?:threshold|cut[- ]?off|minimum|recommended|criterion|criteria|acceptable|at\s+least|should\s+be|must\s+be|required|retain(?:ed)?|deleted?|removed?|below|above|exceed(?:ing|ed)?|greater\s+than|higher\s+than|more\s+than|less\s+than|lawshe(?:'s|’s)?\s+(?:table|value|critical)|critical\s+value|[≥≤<>])\s*$/i;

const MODIFIED_KAPPA_CUE_RE = /(?:modified\s+kappa|\bk\s*\*|κ\s*\*|\bkappa\b)/i;

function extractLocalExpertCount(window: string): number | null {
  const counts = new Set<number>();

  const digitExpertRe =
    /\b(?:panel\s+of\s+|group\s+of\s+|committee\s+of\s+|total\s+of\s+|from\s+|by\s+|among\s+|with\s+|invited\s+)?(\d{1,2})\s+(?:(?:content|clinical|academic|independent|nursing|medical|multidisciplinary|external|international|bilingual|panel|subject[- ]matter)\s+){0,2}(?:experts?|panelists?|judges?|content\s+reviewers?)\b/gi;
  for (const m of window.matchAll(digitExpertRe)) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n >= 3 && n <= 25) counts.add(n);
  }

  const parenExpertRe =
    /\b(?:content\s+validity|expert\s+panel|experts?|panelists?)\b[^.\n]{0,55}\(\s*[nN]\s*=\s*(\d{1,2})\s*\)/gi;
  for (const m of window.matchAll(parenExpertRe)) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n >= 3 && n <= 25) counts.add(n);
  }

  const wordExpertRe =
    /\b(three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\s+(?:(?:content|clinical|academic|independent|nursing|medical|multidisciplinary|external|international|bilingual|panel|subject[- ]matter)\s+){0,2}(?:experts?|panelists?|judges?)\b/gi;
  for (const m of window.matchAll(wordExpertRe)) {
    const w = m[1]?.toLowerCase();
    const n = w ? NUMBER_WORDS[w] : undefined;
    if (n !== undefined && n >= 3 && n <= 25) counts.add(n);
  }

  return counts.size === 1 ? [...counts][0] ?? null : null;
}

export function scanCviCvr(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = text.replace(/[\u00a0\u2009\u202f]/g, " ");

  if (!/\b(?:I-?CVI|S-?CVI|CVR|content\s+validity\s+(?:index|ratio))\b/i.test(norm)) {
    return findings;
  }

  // 1a. Tabular I-CVI / S-CVI / CVR checks
  const lines = norm.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    const icviCol = hdr.findIndex((h) => /^i[- ]?cvi(?:\s+range)?$/i.test(h));
    const scviAveCol = hdr.findIndex((h) => /^s[- ]?cvi\s*\/\s*ave$/i.test(h));
    const scviUaCol = hdr.findIndex((h) => /^s[- ]?cvi\s*\/\s*ua$/i.test(h));
    const cvrCol = hdr.findIndex((h) => /^cvr$/i.test(h));
    if (icviCol === -1 && scviAveCol === -1 && scviUaCol === -1 && cvrCol === -1) {
      continue;
    }

    const captionWin = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
    const nExperts = extractLocalExpertCount(captionWin);

    for (let r = i + 1; r < Math.min(lines.length, i + 45); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = stripTrailingEmpty(rowLine.split("\t").map((c) => c.trim()));
      if (cells.length !== hdr.length) continue;
      if (MODIFIED_KAPPA_CUE_RE.test(rowLine)) continue;

      const rowLabel = cells[0] || `Row ${r - i}`;

      // Check S-CVI/UA <= S-CVI/Ave
      if (scviAveCol >= 0 && scviUaCol >= 0) {
        const ave = parseNum(cells[scviAveCol] ?? "");
        const ua = parseNum(cells[scviUaCol] ?? "");
        if (
          ave &&
          ua &&
          ave.val >= 0 &&
          ave.val <= 1 &&
          ua.val >= 0 &&
          ua.val <= 1 &&
          ua.val - ave.val > ave.halfUlp + ua.halfUlp + 0.005
        ) {
          const key = `tbl-scvi-ua-gt-ave:${ua.raw}:${ave.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-cvi-ua-${findings.length + 1}`,
              detector: "psych_cvi_cvr",
              label: "Impossible content validity: S-CVI/UA exceeds S-CVI/Ave",
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${rowLabel}: S-CVI/UA = ${ua.raw}, S-CVI/Ave = ${ave.raw}`,
              computed: "S-CVI/UA ≤ S-CVI/Ave always",
              explanation: `Universal Agreement (S-CVI/UA, the proportion of items with I-CVI = 1.00) can never exceed the mean of all I-CVI values (S-CVI/Ave). Reported S-CVI/UA (${ua.raw}) > S-CVI/Ave (${ave.raw}).`,
              assumption:
                "Applies to standard Lynn/Polit & Beck S-CVI/UA and S-CVI/Ave computed over the same item set.",
            });
          }
        }
      }

      // Check I-CVI range vs S-CVI/Ave containment + I-CVI granularity
      if (icviCol >= 0) {
        const rawCell = (cells[icviCol] ?? "").trim();
        const rangeM = rawCell.match(
          /^(\d?\.\d+)\s*[-–—to]+\s*(\d?\.\d+)$/i,
        );
        const vals: NumVal[] = [];
        if (rangeM?.[1] && rangeM[2]) {
          const lo = parseNum(rangeM[1]);
          const hi = parseNum(rangeM[2]);
          if (lo && hi) {
            vals.push(lo, hi);
            if (scviAveCol >= 0) {
              const ave = parseNum(cells[scviAveCol] ?? "");
              if (ave && ave.val >= 0 && ave.val <= 1) {
                const loMin = Math.min(lo.val, hi.val);
                const hiMax = Math.max(lo.val, hi.val);
                const tol = ave.halfUlp + Math.max(lo.halfUlp, hi.halfUlp) + 0.005;
                if (ave.val < loMin - tol || ave.val > hiMax + tol) {
                  const key = `tbl-scvi-outside:${ave.raw}:${lo.raw}:${hi.raw}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `psych-cvi-range-${findings.length + 1}`,
                      detector: "psych_cvi_cvr",
                      label: "S-CVI/Ave lies outside printed I-CVI range",
                      severity: "CRITICAL",
                      excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                      reported: `${rowLabel}: I-CVI range [${lo.raw}, ${hi.raw}], S-CVI/Ave = ${ave.raw}`,
                      computed: `${lo.raw} ≤ S-CVI/Ave ≤ ${hi.raw}`,
                      explanation: `Because S-CVI/Ave is the arithmetic mean of the domain's item-level I-CVI scores, it must lie within [${lo.raw}, ${hi.raw}]; reported ${ave.raw}.`,
                      assumption:
                        "Applies when the I-CVI range and S-CVI/Ave summarize the same domain's items.",
                    });
                  }
                }
              }
            }
          }
        } else {
          const single = parseNum(rawCell);
          if (single) vals.push(single);
        }

        for (const v of vals) {
          if (v.val > 1.005 || v.val < 0) {
            const key = `icvi-bound:${v.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-cvi-bound-${findings.length + 1}`,
                detector: "psych_cvi_cvr",
                label: "I-CVI outside theoretical [0, 1] range",
                severity: "CRITICAL",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${rowLabel}: I-CVI = ${v.raw}`,
                computed: "0 ≤ I-CVI ≤ 1",
                explanation: `I-CVI is a proportion of agreeing experts (n_agree / N) and cannot fall outside [0, 1]; reported ${v.raw}.`,
                assumption: "Applies to proportion-scaled I-CVI values.",
              });
            }
            continue;
          }

          if (
            nExperts !== null &&
            v.decimals >= 2 &&
            !isValidICvi(v.val, v.decimals, nExperts)
          ) {
            const impossibleAny = !isValidAnySmallDenomICvi(
              v.val,
              v.decimals,
              nExperts,
            );
            const nearest = Math.round(v.val * nExperts) / nExperts;
            const gap = Math.abs(v.val - nearest);
            if (impossibleAny || gap > v.halfUlp + 0.015) {
              const key = `icvi-gran:${nExperts}:${v.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                const kLo = Math.floor(v.val * nExperts);
                const kHi = Math.ceil(v.val * nExperts);
                findings.push({
                  id: `psych-cvi-gran-${findings.length + 1}`,
                  detector: "psych_cvi_cvr",
                  label: `Impossible I-CVI granularity for N = ${nExperts} experts`,
                  severity: impossibleAny ? "CRITICAL" : "HIGH",
                  excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `${rowLabel}: I-CVI = ${v.raw} (N = ${nExperts} experts)`,
                  computed: `Nearest valid multiples of 1/${nExperts}: ${kLo}/${nExperts} = ${(kLo / nExperts).toFixed(3)}, ${kHi}/${nExperts} = ${(kHi / nExperts).toFixed(3)}`,
                  explanation: `With N = ${nExperts} experts, I-CVI = n_agree / ${nExperts} must be an integer multiple of 1/${nExperts}. Reported ${v.raw} corresponds to ${(v.val * nExperts).toFixed(2)} experts${impossibleAny ? ` and cannot be formed by any integer fraction with denominator ≤ ${nExperts} (even with missing ratings)` : ""}.`,
                  assumption:
                    "Applies to Polit & Beck / Lynn I-CVI = n_agree / N computed from binary expert agreement ratings (not modified kappa k*).",
                });
              }
            }
          }
        }
      }

      // Check tabular CVR granularity
      if (cvrCol >= 0) {
        const cvr = parseNum(cells[cvrCol] ?? "");
        if (cvr) {
          if (cvr.val > 1.005 || cvr.val < -1.005) {
            const key = `cvr-bound:${cvr.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-cvr-bound-${findings.length + 1}`,
                detector: "psych_cvi_cvr",
                label: "Lawshe CVR outside theoretical [-1, 1] range",
                severity: "CRITICAL",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${rowLabel}: CVR = ${cvr.raw}`,
                computed: "-1 ≤ CVR ≤ 1",
                explanation: `Lawshe's Content Validity Ratio CVR = (2·n_e / N) − 1 is bounded in [−1, 1]; reported ${cvr.raw}.`,
                assumption: "Applies to Lawshe CVR scores.",
              });
            }
          } else if (
            nExperts !== null &&
            cvr.decimals >= 2 &&
            !isValidLawsheCvr(cvr.val, cvr.decimals, nExperts)
          ) {
            const ne = Math.round(((cvr.val + 1) * nExperts) / 2);
            const nearestCvr = (2 * ne) / nExperts - 1;
            if (Math.abs(cvr.val - nearestCvr) > cvr.halfUlp + 0.02) {
              const key = `cvr-gran:${nExperts}:${cvr.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-cvr-gran-${findings.length + 1}`,
                  detector: "psych_cvi_cvr",
                  label: `Impossible Lawshe CVR granularity for N = ${nExperts} experts`,
                  severity: "HIGH",
                  excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `${rowLabel}: CVR = ${cvr.raw} (N = ${nExperts} experts)`,
                  computed: `CVR = (2·n_e / ${nExperts}) − 1 must be a multiple of ${(2 / nExperts).toFixed(3)} (nearest: ${nearestCvr.toFixed(3)})`,
                  explanation: `For N = ${nExperts} experts, Lawshe's CVR takes discrete steps of 2/${nExperts} = ${(2 / nExperts).toFixed(3)}. Reported CVR = ${cvr.raw} implies n_e = ${(((cvr.val + 1) * nExperts) / 2).toFixed(2)} experts.`,
                  assumption:
                    "Applies to observed Lawshe CVR values computed over all N experts without missing ratings.",
                });
              }
            }
          }
        }
      }
    }
  }

  // 1b. Prose S-CVI/UA > S-CVI/Ave and S-CVI/Ave outside I-CVI range + I-CVI granularity
  const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
  for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
    const sent = sentences[sIdx] ?? "";
    if (!/\b(?:I-?CVI|S-?CVI)\b/i.test(sent)) continue;
    if (MODIFIED_KAPPA_CUE_RE.test(sent)) continue;

    // Prose S-CVI/UA vs S-CVI/Ave in same sentence
    const uaM = sent.match(
      /\bS-?CVI\s*\/\s*UA\s*(?:=|was|of|:)\s*(\d?\.\d+)/i,
    );
    const aveM = sent.match(
      /\bS-?CVI\s*\/\s*Ave\s*(?:=|was|of|:)\s*(\d?\.\d+)/i,
    );
    if (uaM?.[1] && aveM?.[1]) {
      const ua = parseNum(uaM[1]);
      const ave = parseNum(aveM[1]);
      if (
        ua &&
        ave &&
        ua.val <= 1 &&
        ave.val <= 1 &&
        ua.val - ave.val > ua.halfUlp + ave.halfUlp + 0.005
      ) {
        const key = `prose-scvi-ua:${ua.raw}:${ave.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-cvi-ua-${findings.length + 1}`,
            detector: "psych_cvi_cvr",
            label: "Impossible content validity: S-CVI/UA exceeds S-CVI/Ave",
            severity: "CRITICAL",
            excerpt: sent.trim().slice(0, 200),
            reported: `S-CVI/UA = ${ua.raw}, S-CVI/Ave = ${ave.raw}`,
            computed: "S-CVI/UA ≤ S-CVI/Ave always",
            explanation: `Universal Agreement (S-CVI/UA) can never exceed the mean of all I-CVI values (S-CVI/Ave); reported S-CVI/UA (${ua.raw}) > S-CVI/Ave (${ave.raw}).`,
            assumption:
              "Applies when S-CVI/UA and S-CVI/Ave summarize the same instrument.",
          });
        }
      }
    }

    // Prose I-CVI range granularity when expert panel N is explicitly in same or prior sentence
    const paraWin = [sentences[sIdx - 1], sent].filter(Boolean).join(" ");
    const nExperts = extractLocalExpertCount(paraWin);
    if (nExperts === null) continue;

    const icviRangeRe =
      /\bI-?CVI(?:\s+values?)?\s+(?:ranged\s+from|ranging\s+from|from|were|of|=|:)\s*(\d?\.\d+)\s*(?:to|[-–—])\s*(\d?\.\d+)/gi;
    for (const m of sent.matchAll(icviRangeRe)) {
      const idx = m.index ?? 0;
      const prefix = sent.slice(Math.max(0, idx - 35), idx);
      if (THRESHOLD_CUE_RE.test(prefix)) continue;
      for (const rawNum of [m[1], m[2]]) {
        if (!rawNum) continue;
        const v = parseNum(rawNum);
        if (
          !v ||
          v.decimals < 2 ||
          v.val < 0 ||
          v.val > 1 ||
          isValidICvi(v.val, v.decimals, nExperts)
        ) {
          continue;
        }
        const impossibleAny = !isValidAnySmallDenomICvi(
          v.val,
          v.decimals,
          nExperts,
        );
        const nearest = Math.round(v.val * nExperts) / nExperts;
        if (!impossibleAny && Math.abs(v.val - nearest) <= v.halfUlp + 0.015) {
          continue;
        }
        const key = `icvi-gran:${nExperts}:${v.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          const kLo = Math.floor(v.val * nExperts);
          const kHi = Math.ceil(v.val * nExperts);
          findings.push({
            id: `psych-cvi-gran-${findings.length + 1}`,
            detector: "psych_cvi_cvr",
            label: `Impossible I-CVI granularity for N = ${nExperts} experts`,
            severity: impossibleAny ? "CRITICAL" : "HIGH",
            excerpt: snippetAt(sent, idx, m[0].length),
            reported: `I-CVI = ${v.raw} (N = ${nExperts} experts)`,
            computed: `Nearest valid multiples of 1/${nExperts}: ${kLo}/${nExperts} = ${(kLo / nExperts).toFixed(3)}, ${kHi}/${nExperts} = ${(kHi / nExperts).toFixed(3)}`,
            explanation: `With N = ${nExperts} experts, I-CVI = n_agree / ${nExperts} must be a multiple of 1/${nExperts}. Reported ${v.raw} implies ${(v.val * nExperts).toFixed(2)} agreeing experts${impossibleAny ? ` and cannot be produced by any integer fraction with denominator ≤ ${nExperts}` : ""}.`,
            assumption:
              "Applies to standard I-CVI = n_agree / N computed from binary expert agreement ratings.",
          });
        }
      }
    }
  }

  return findings;
}

// --- 2. Multi-Group CFA Measurement Invariance Ladder ---

const INVARIANCE_ROBUST_CUE =
  /\b(?:wlsmv|wls|dwls|uls|gls|mlr|mlm|mlmv|satorra[- ]?bentler|yuan[- ]?bentler|s-?b\s*χ|sbχ|scaled|robust|difftest|weighted\s+least\s+squares)\b/i;

const CATEGORICAL_DELTA_CUE =
  /\b(?:wlsmv|dwls|ulsmv|weighted\s+least\s+squares|delta\s+parameterization|theta\s+parameterization|polychoric|tetrachoric|ordered\s+categorical|ordinal)\b/i;

interface InvRow {
  label: string;
  level: 1 | 2 | 3 | 4 | 5;
  isPartial: boolean;
  chi2: NumVal | null;
  df: NumVal | null;
  cfi: NumVal | null;
  rmsea: NumVal | null;
  srmr: NumVal | null;
  dChi2: NumVal | null;
  dDf: NumVal | null;
  dCfi: NumVal | null;
  dRmsea: NumVal | null;
  dSrmr: NumVal | null;
  rawLine: string;
}

function classifyInvarianceRow(label: string): {
  level: 1 | 2 | 3 | 4 | 5;
  isPartial: boolean;
} | null {
  const low = label.toLowerCase();
  if (/\b(?:vs\.?|versus|diff(?:erence)?)\b/i.test(low)) {
    return null;
  }
  if (/\b(?:1|2|3|4|5|one|two|three|four|five)[- ]?factor\b/i.test(low)) {
    return null;
  }
  const isPartial =
    /\b(?:partial|modified|freed|revised|adjusted|re-?specified)\b/i.test(low);
  if (/\bconfigural\b|\bunconstrained\b/i.test(low)) {
    return { level: 1, isPartial };
  }
  if (/\bthreshold/i.test(low) && !/\b(?:scalar|strong|metric|weak)\b/i.test(low)) {
    return { level: 2, isPartial };
  }
  if (/\bmetric\b|\bweak\b/i.test(low)) {
    return { level: 3, isPartial };
  }
  if (/\bscalar\b|\bstrong\b|\bintercept/i.test(low)) {
    return { level: 4, isPartial };
  }
  if (/\bstrict\b|\bresidual\b|\berror\s+variance\b/i.test(low)) {
    return { level: 5, isPartial };
  }
  if (isPartial && /\b(?:mi|invariance)\b/i.test(low)) {
    return { level: 3, isPartial: true };
  }
  return null;
}

type InvColKind =
  | "chi2_df"
  | "chi2"
  | "df"
  | "cfi"
  | "rmsea"
  | "srmr"
  | "dchi2"
  | "ddf"
  | "dcfi"
  | "drmsea"
  | "dsrmr";

function classifyInvHeader(raw: string): InvColKind | null {
  const h = raw
    .replace(/\\documentclass[\s\S]*?\\end\{document\}/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/[*†‡]+$/g, "")
    .trim();
  if (!h) return null;
  if (/^(?:[Δ∆δ]|delta\s*)\s*(?:(?:s-?b|sb|mlr|scaled)\s*)?(?:χ\s*2|χ²|x\s*2|chi[- ]?sq(?:uare)?|chi2)$/i.test(h)) {
    return "dchi2";
  }
  if (/^(?:[Δ∆δ]|delta\s*)\s*(?:d\.?f\.?|g\.?l\.?)$/i.test(h)) return "ddf";
  if (/^(?:[Δ∆δ]|delta\s*)\s*(?:robust\s+|scaled\s+)?cfi$/i.test(h)) return "dcfi";
  if (/^(?:[Δ∆δ]|delta\s*)\s*(?:robust\s+|scaled\s+)?r(?:msea|smea)$/i.test(h)) {
    return "drmsea";
  }
  if (/^(?:[Δ∆δ]|delta\s*)\s*srmr$/i.test(h)) return "dsrmr";
  if (/^(?:(?:s-?b|sb|mlr|scaled)\s*)?(?:χ\s*2|χ²|x\s*2|chi[- ]?sq(?:uare)?|chi2)\s*\(\s*(?:d\.?f\.?|g\.?l\.?)\s*\)$/i.test(h)) {
    return "chi2_df";
  }
  if (/^(?:(?:s-?b|sb|mlr|scaled)\s*)?(?:χ\s*2|χ²|x\s*2|chi[- ]?sq(?:uare)?|chi2)(?:\s*\([^)]*\))?$/i.test(h)) {
    return "chi2";
  }
  if (/^(?:df|d\.f\.|gl|g\.l\.)$/i.test(h)) return "df";
  if (/^(?:robust\s+|scaled\s+)?cfi$/i.test(h)) return "cfi";
  if (/^(?:robust\s+|scaled\s+)?r(?:msea|smea)(?:\s*\([^)]*\))?$/i.test(h)) {
    return "rmsea";
  }
  if (/^srmr$/i.test(h)) return "srmr";
  return null;
}

export function scanInvarianceLadder(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = text.replace(/[\u00a0\u2009\u202f]/g, " ");
  if (
    !/\bconfigural\b/i.test(norm) ||
    !/\b(?:metric|weak|scalar|strong|strict)\b/i.test(norm)
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    const colMap = new Map<InvColKind, number>();
    for (let c = 0; c < hdr.length; c++) {
      const k = classifyInvHeader(hdr[c] ?? "");
      if (k && !colMap.has(k)) colMap.set(k, c);
    }
    const hasDf = colMap.has("df") || colMap.has("chi2_df");
    const hasFit = colMap.has("cfi") || colMap.has("rmsea");
    if (!hasDf && !hasFit) continue;
    if (colMap.size < 2) continue;

    const firstIsMetric = classifyInvHeader(hdr[0] ?? "") !== null;
    const secondIsLabel =
      !firstIsMetric &&
      classifyInvHeader(hdr[1] ?? "") === null &&
      hdr.length >= 3;

    const isRobust = INVARIANCE_ROBUST_CUE.test(norm);
    const isCategoricalDelta = CATEGORICAL_DELTA_CUE.test(norm);

    const blocks: InvRow[][] = [];
    let curBlock: InvRow[] = [];
    let nonTabStreak = 0;

    for (let r = i + 1; r < Math.min(lines.length, i + 55); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) {
        const trimmed = rowLine.trim();
        if (
          trimmed.length > 0 &&
          trimmed.length <= 80 &&
          nonTabStreak < 1 &&
          !/^(?:note|table\s+\d|figure\s+\d)/i.test(trimmed)
        ) {
          if (curBlock.length >= 2) blocks.push(curBlock);
          curBlock = [];
          nonTabStreak++;
          continue;
        }
        break;
      }
      nonTabStreak = 0;
      const cells = stripTrailingEmpty(rowLine.split("\t").map((c) => c.trim()));
      const headerHitCount = cells.filter((c) => classifyInvHeader(c) !== null).length;
      if (headerHitCount >= 2) break;
      if (cells.length < 3) continue;

      let offset: number | null = null;
      if (
        firstIsMetric &&
        (cells[0] ?? "") !== "" &&
        parseLeadingNum(cells[0] ?? "") === null &&
        cells.length <= hdr.length + 1
      ) {
        offset = 1;
      } else if (cells.length === hdr.length) {
        offset = 0;
      } else if (
        secondIsLabel &&
        cells.length === hdr.length - 1 &&
        parseLeadingNum(cells[0] ?? "") === null
      ) {
        offset = -1;
      } else if (
        !firstIsMetric &&
        cells.length < hdr.length &&
        classifyInvarianceRow(cells[0] ?? "") !== null &&
        parseLeadingNum(cells[1] ?? "") !== null
      ) {
        offset = 0;
      }
      if (offset === null) continue;

      const labelCandidates =
        offset === 0 && secondIsLabel
          ? [cells[1] ?? "", cells[0] ?? ""]
          : [cells[0] ?? ""];
      let invInfo: { level: 1 | 2 | 3 | 4 | 5; isPartial: boolean } | null = null;
      let labelText = cells[0] ?? "";
      for (const cand of labelCandidates) {
        const res = classifyInvarianceRow(cand);
        if (res) {
          invInfo = res;
          labelText = cand;
          break;
        }
      }
      if (!invInfo) continue;

      const getCell = (k: InvColKind): string => {
        const idx = colMap.get(k);
        if (idx === undefined) return "";
        const ci = idx + offset;
        return ci >= 0 && ci < cells.length ? cells[ci] ?? "" : "";
      };

      let chi2: NumVal | null = null;
      let df: NumVal | null = null;
      if (colMap.has("chi2_df")) {
        const packed = parsePackedChi2Df(getCell("chi2_df"));
        if (packed) {
          chi2 = packed.chi2;
          df = packed.df;
        }
      }
      if (!chi2 && colMap.has("chi2")) {
        const rawChi = getCell("chi2");
        const packed = parsePackedChi2Df(rawChi);
        if (packed) {
          chi2 = packed.chi2;
          if (!df) df = packed.df;
        } else {
          chi2 = parseLeadingNum(rawChi);
        }
      }
      if (!df && colMap.has("df")) {
        const d = parseNum(getCell("df"));
        if (d && Number.isInteger(d.val) && d.val >= 0) df = d;
      }

      const parseUnitFit = (rawCell: string): NumVal | null => {
        const v = parseLeadingNum(rawCell);
        if (!v || v.val < 0 || v.val > 1.05) return null;
        return v;
      };

      const row: InvRow = {
        label: labelText,
        level: invInfo.level,
        isPartial: invInfo.isPartial,
        chi2,
        df,
        cfi: parseUnitFit(getCell("cfi")),
        rmsea: parseUnitFit(getCell("rmsea")),
        srmr: parseUnitFit(getCell("srmr")),
        dChi2: parseNum(getCell("dchi2")),
        dDf: parseNum(getCell("ddf")),
        dCfi: parseNum(getCell("dcfi")),
        dRmsea: parseNum(getCell("drmsea")),
        dSrmr: parseNum(getCell("dsrmr")),
        rawLine: rowLine,
      };

      const prev = curBlock[curBlock.length - 1];
      if (
        row.level === 1 ||
        (prev && row.level < prev.level && !row.isPartial)
      ) {
        if (curBlock.length >= 2) blocks.push(curBlock);
        curBlock = [row];
      } else {
        curBlock.push(row);
      }
    }
    if (curBlock.length >= 2) blocks.push(curBlock);

    for (const blk of blocks) {
      const fullRows = blk.filter((r) => !r.isPartial);
      const baseRow = fullRows[0];

      for (let idx = 1; idx < fullRows.length; idx++) {
        const cur = fullRows[idx];
        const prev = fullRows[idx - 1];
        if (!cur || !prev || cur.level <= prev.level) continue;
        const blkPos = blk.indexOf(cur);
        const priorAll = blk.slice(0, blkPos >= 0 ? blkPos : idx);

        // Check 2a: df must strictly increase across nested invariance steps
        // (exception: categorical WLSMV/DWLS delta parameterization where Scalar -> Strict fixes no extra df)
        const isDeltaScalarStrict =
          isCategoricalDelta &&
          prev.level === 4 &&
          cur.level === 5 &&
          cur.df !== null &&
          prev.df !== null &&
          cur.df.val === prev.df.val;
        if (!isDeltaScalarStrict && cur.df && prev.df && cur.df.val <= prev.df.val) {
          const key = `inv-df-mono:${prev.label}:${prev.df.raw}:${cur.label}:${cur.df.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-inv-df-${findings.length + 1}`,
              detector: "psych_invariance_ladder",
              label: `Multi-group invariance df fails to increase (${prev.label} → ${cur.label})`,
              severity: "CRITICAL",
              excerpt: `${prev.rawLine.replace(/\s+/g, " ").trim().slice(0, 85)} | ${cur.rawLine.replace(/\s+/g, " ").trim().slice(0, 85)}`,
              reported: `${prev.label}: df = ${prev.df.raw}; ${cur.label}: df = ${cur.df.raw}`,
              computed: `df(${cur.label}) > df(${prev.label}) strictly required`,
              explanation: `Adding cross-group equality constraints from ${prev.label} (df = ${prev.df.raw}) to ${cur.label} must strictly increase model degrees of freedom, yet printed df = ${cur.df.raw} (${cur.df.val === prev.df.val ? "identical — constraints were not applied or rows were duplicated" : "decreased"}).`,
              assumption:
                "Applies to standard nested multi-group CFA invariance ladders (configural < metric < scalar < strict) fitted on the same indicators.",
            });
          }
        }

        // Check 2b: Pasted RMSEA into CFI column (sudden CFI collapse matching RMSEA)
        if (
          prev.cfi &&
          cur.cfi &&
          cur.rmsea &&
          prev.cfi.val >= 0.7 &&
          cur.cfi.val < 0.25 &&
          Math.abs(cur.cfi.val - cur.rmsea.val) <= 0.002
        ) {
          const key = `inv-cfi-rmsea-paste:${cur.label}:${cur.cfi.raw}:${cur.rmsea.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-inv-paste-${findings.length + 1}`,
              detector: "psych_invariance_ladder",
              label: `Invariance table CFI collapses to RMSEA value (${cur.label})`,
              severity: "CRITICAL",
              excerpt: cur.rawLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${prev.label} CFI = ${prev.cfi.raw} → ${cur.label} CFI = ${cur.cfi.raw} (RMSEA = ${cur.rmsea.raw})`,
              computed: "CFI ≈ RMSEA after high baseline CFI indicates copy/paste column corruption",
              explanation: `After ${prev.label} reported CFI = ${prev.cfi.raw}, ${cur.label} prints CFI = ${cur.cfi.raw}, identically matching its printed RMSEA = ${cur.rmsea.raw}.`,
              assumption:
                "Applies to multi-group CFA invariance tables reporting CFI and RMSEA.",
            });
          }
        }

        // Check 2c: Exact Δdf subtraction against prev or baseline
        if (cur.dDf && Number.isInteger(cur.dDf.val) && cur.df && prev.df) {
          const curDfVal = cur.df.val;
          const curDDfVal = Math.abs(cur.dDf.val);
          const diffPrev = curDfVal - prev.df.val;
          const diffBase = baseRow?.df ? curDfVal - baseRow.df.val : diffPrev;
          const anyMatch = priorAll.some(
            (r) => r.df && Math.abs(curDfVal - r.df.val) === curDDfVal,
          );
          if (!anyMatch) {
            const key = `inv-ddf:${cur.label}:${cur.df.raw}:${cur.dDf.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-inv-ddf-${findings.length + 1}`,
                detector: "psych_invariance_ladder",
                label: `Multi-group invariance Δdf contradicts df subtraction (${cur.label})`,
                severity: "HIGH",
                excerpt: cur.rawLine.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${cur.label}: df = ${cur.df.raw}, Δdf = ${cur.dDf.raw} (prior df = ${prev.df.raw})`,
                computed: `df − df_prev = ${diffPrev}${diffBase !== diffPrev ? `, df − df_configural = ${diffBase}` : ""}`,
                explanation: `Reported Δdf = ${cur.dDf.raw} for ${cur.label} (df = ${cur.df.raw}) does not equal the difference against ${prev.label} (${diffPrev})${diffBase !== diffPrev ? ` or ${baseRow?.label} (${diffBase})` : ""}.`,
                assumption:
                  "Applies to nested multi-group invariance tables reporting df and Δdf.",
              });
            }
          }
        }

        // Check 2d: ΔCFI / ΔRMSEA / ΔSRMR exact row-subtraction replay
        for (const [name, curV, getRefV, dV] of [
          ["ΔCFI", cur.cfi, (r: InvRow) => r.cfi, cur.dCfi],
          ["ΔRMSEA", cur.rmsea, (r: InvRow) => r.rmsea, cur.dRmsea],
          ["ΔSRMR", cur.srmr, (r: InvRow) => r.srmr, cur.dSrmr],
        ] as const) {
          if (!curV || !dV) continue;
          const refs = priorAll
            .map((r) => getRefV(r))
            .filter((v): v is NumVal => v !== null);
          if (refs.length === 0) continue;
          const absRep = Math.abs(dV.val);
          let minErr = Infinity;
          let bestExp = 0;
          for (const ref of refs) {
            const exp = Math.abs(curV.val - ref.val);
            const tol = curV.halfUlp + ref.halfUlp + dV.halfUlp + 0.002;
            const err = Math.max(0, Math.abs(absRep - exp) - tol);
            if (err < minErr) {
              minErr = err;
              bestExp = exp;
            }
          }
          if (minErr >= 0.015) {
            const prevV = getRefV(prev) ?? refs[refs.length - 1];
            if (!prevV) continue;
            const key = `inv-delta:${name}:${cur.label}:${curV.raw}:${dV.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-inv-delta-${findings.length + 1}`,
                detector: "psych_invariance_ladder",
                label: `Multi-group invariance ${name} contradicts row subtraction (${cur.label})`,
                severity: "HIGH",
                excerpt: cur.rawLine.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${cur.label}: ${name} = ${dV.raw} (current = ${curV.raw}, prior = ${prevV.raw})`,
                computed: `|current − prior| = ${bestExp.toFixed(3)}`,
                explanation: `Subtracting ${prev.label} (${prevV.raw}) from ${cur.label} (${curV.raw}) yields |${name}| = ${bestExp.toFixed(3)}, contradicting printed ${name} = ${dV.raw} beyond rounding tolerance.`,
                assumption:
                  "Applies when Δfit indices compare the printed rows of the same invariance table.",
              });
            }
          }
        }

        // Check 2e: Unscaled ML χ² non-decreasing monotonicity
        if (
          !isRobust &&
          cur.chi2 &&
          prev.chi2 &&
          cur.df &&
          prev.df &&
          cur.df.val > prev.df.val &&
          cur.chi2.val < prev.chi2.val - 1.0
        ) {
          const key = `inv-chi2-mono:${prev.label}:${prev.chi2.raw}:${cur.label}:${cur.chi2.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-inv-chi2-${findings.length + 1}`,
              detector: "psych_invariance_ladder",
              label: `Non-monotone ML χ² in multi-group invariance ladder (${prev.label} → ${cur.label})`,
              severity: "HIGH",
              excerpt: `${prev.rawLine.replace(/\s+/g, " ").trim().slice(0, 85)} | ${cur.rawLine.replace(/\s+/g, " ").trim().slice(0, 85)}`,
              reported: `${prev.label}: χ²(${prev.df.raw}) = ${prev.chi2.raw}; ${cur.label}: χ²(${cur.df.raw}) = ${cur.chi2.raw}`,
              computed: "χ²(more constrained) ≥ χ²(less constrained) always under unscaled ML",
              explanation: `Under unscaled ML on the same data, adding equality constraints from ${prev.label} (df = ${prev.df.raw}) to ${cur.label} (df = ${cur.df.raw}) cannot decrease χ² from ${prev.chi2.raw} to ${cur.chi2.raw}.`,
              assumption:
                "Applies to unscaled ML multi-group CFA tables (skipped when MLR/WLSMV/Satorra-Bentler scaling is mentioned).",
            });
          }
        }
      }
    }
  }

  return findings;
}

// --- 3. Classical Test Theory (CTT) Error & Attenuation Identities ---

const CTT_MEASUREMENT_ERROR_CUE =
  /\b(?:standard\s+error\s+of\s+measurement|minimal\s+detectable\s+change|smallest\s+detectable\s+change|mdc\s*9[05]?|sdc\s*9[05]?|intraclass\s+correlation|test[- ]retest)\b/i;

export function scanCttErrorIdentities(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = text.replace(/[\u00a0\u2009\u202f]/g, " ");

  const hasCttContext = CTT_MEASUREMENT_ERROR_CUE.test(norm);

  // 3a. Tabular SEM / MDC / SD / Reliability checks
  if (hasCttContext) {
    const lines = norm.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (!line.includes("\t")) continue;
      const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));

      const semCol = hdr.findIndex((h) =>
        /^sem(?:\s*\([^%)]*\))?$/i.test(h) && !/%/.test(h),
      );
      const mdcCol = hdr.findIndex(
        (h) =>
          /^(?:mdc|sdc)(?:\s*[-_]?\s*9[05])?(?:\s*\([^%)]*\))?$/i.test(h) &&
          !/%|group|grp|mean/i.test(h),
      );
      const sdCol = hdr.findIndex((h) => /^s\.?d\.?$/i.test(h));
      const relCols: number[] = [];
      for (let c = 0; c < hdr.length; c++) {
        if (/^(?:icc(?:\s*\([^)]*\))?|cronbach['’]?s?\s*(?:α|alpha)|α|alpha|r\s*tt)$/i.test(hdr[c] ?? "")) {
          relCols.push(c);
        }
      }

      if (semCol === -1 || (mdcCol === -1 && sdCol === -1)) continue;
      // Require either MDC column or ICC/reliability column in the table so SEM is Measurement Error, not Mean SE
      if (mdcCol === -1 && relCols.length === 0) continue;

      const mdcHdr = mdcCol >= 0 ? hdr[mdcCol] ?? "" : "";
      const isExplicit95 = /95/.test(mdcHdr) || /1\.96\s*[×x*]\s*(?:√\s*2|sqrt\s*\(\s*2\s*\)|1\.414)/i.test(norm);
      const isExplicit90 = /90/.test(mdcHdr) && !/95/.test(mdcHdr);

      for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
        const rowLine = lines[r] ?? "";
        if (!rowLine.includes("\t")) break;
        const cells = stripTrailingEmpty(rowLine.split("\t").map((c) => c.trim()));
        if (cells.length !== hdr.length) continue;

        const sem = parseLeadingNum(cells[semCol] ?? "");
        if (!sem || sem.val <= 0) continue;
        const rowLabel = cells[0] || `Row ${r - i}`;

        if (mdcCol >= 0) {
          const mdc = parseLeadingNum(cells[mdcCol] ?? "");
          if (mdc && mdc.val > 0) {
            const semLo = Math.max(1e-6, sem.val - sem.halfUlp);
            const semHi = sem.val + sem.halfUlp;
            const mdcLo = Math.max(0, mdc.val - mdc.halfUlp);
            const mdcHi = mdc.val + mdc.halfUlp;

            const allowedMults = isExplicit90
              ? [1.6448536 * Math.SQRT2]
              : isExplicit95
                ? [1.959964 * Math.SQRT2]
                : [1.959964 * Math.SQRT2, 1.6448536 * Math.SQRT2, 1.959964];

            const matchesAny = allowedMults.some((k) => {
              const expLo = k * semLo * 0.94;
              const expHi = k * semHi * 1.06;
              return mdcHi >= expLo && mdcLo <= expHi;
            });

            if (!matchesAny) {
              const exp95 = computeMdc(sem.val, isExplicit90 ? 90 : 95);
              const key = `ctt-mdc:${sem.raw}:${mdc.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-ctt-mdc-${findings.length + 1}`,
                  detector: "psych_ctt_error",
                  label: `Reported ${isExplicit90 ? "MDC₉₀" : "MDC₉₅"} contradicts SEM`,
                  severity: "HIGH",
                  excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `${rowLabel}: SEM = ${sem.raw}, MDC = ${mdc.raw}`,
                  computed: `${isExplicit90 ? "MDC₉₀ = 1.645·√2·SEM" : "MDC₉₅ = 1.96·√2·SEM"} = ${exp95.toFixed(2)}`,
                  explanation: `Individual Minimal Detectable Change satisfies ${isExplicit90 ? "MDC₉₀ = 1.645·√2·SEM = 2.326·SEM" : "MDC₉₅ = 1.96·√2·SEM = 2.772·SEM"} = ${exp95.toFixed(2)}, contradicting reported MDC = ${mdc.raw} (ratio MDC/SEM = ${(mdc.val / sem.val).toFixed(2)}).`,
                  assumption:
                    "Applies to individual-level MDC (not group-level MDC/√n or percentage MDC%).",
                });
              }
            }
          }
        }

        if (sdCol >= 0) {
          const sd = parseLeadingNum(cells[sdCol] ?? "");
          if (sd && sd.val > 0) {
            if (sem.val > sd.val + sem.halfUlp + sd.halfUlp + 0.05) {
              const key = `ctt-sem-gt-sd:${sem.raw}:${sd.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-ctt-semsd-${findings.length + 1}`,
                  detector: "psych_ctt_error",
                  label: "Impossible measurement error: SEM exceeds SD",
                  severity: "CRITICAL",
                  excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `${rowLabel}: SD = ${sd.raw}, SEM = ${sem.raw}`,
                  computed: "SEM = SD · √(1 − r) ≤ SD for any reliability r ≥ 0",
                  explanation: `The Standard Error of Measurement SEM = SD·√(1 − r) cannot exceed the score standard deviation SD (${sd.raw}) for any non-negative reliability; reported SEM = ${sem.raw}.`,
                  assumption:
                    "Applies when SEM denotes Standard Error of Measurement on the same score scale as SD.",
                });
              }
            } else if (relCols.length > 0) {
              const rels = relCols
                .map((c) => parseLeadingNum(cells[c] ?? ""))
                .filter((x): x is NumVal => x !== null && x.val > 0 && x.val < 0.999);
              if (rels.length > 0) {
                const fitsAny = rels.some((rel) => {
                  const exp = computeCttSem(sd.val, rel.val);
                  return (
                    Number.isFinite(exp) &&
                    Math.abs(sem.val - exp) <= Math.max(0.15, 0.2 * exp)
                  );
                });
                const bestRel = rels[0];
                if (!fitsAny && bestRel) {
                  const exp = computeCttSem(sd.val, bestRel.val);
                  const key = `ctt-sem-formula:${sd.raw}:${bestRel.raw}:${sem.raw}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `psych-ctt-sem-${findings.length + 1}`,
                      detector: "psych_ctt_error",
                      label: "Reported SEM contradicts SD · √(1 − r)",
                      severity: "HIGH",
                      excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
                      reported: `${rowLabel}: SD = ${sd.raw}, r = ${bestRel.raw}, SEM = ${sem.raw}`,
                      computed: `SEM = SD · √(1 − r) = ${exp.toFixed(2)}`,
                      explanation: `From SD = ${sd.raw} and reliability r = ${bestRel.raw}, classical test theory gives SEM = ${exp.toFixed(2)}, differing materially from printed SEM = ${sem.raw}.`,
                      assumption:
                        "Applies when SEM is computed as SD·√(1 − r) on the same scale and sample.",
                    });
                  }
                }
              }
            }
          }
        }
      }
    }

    // 3b. Prose SEM / MDC95 pairs (e.g. "SEM = 2.10, MDC95 = 9.50")
    const proseMdcRe =
      /\bSEM\s*(?:=|of|was|:)\s*(\d+(?:\.\d+)?)\b[^.;\n]{0,50}?\b(MDC\s*[-_]?\s*9[05]|SDC\s*[-_]?\s*9[05])\s*(?:=|of|was|:)\s*(\d+(?:\.\d+)?)(?!\s*%)/gi;
    for (const m of norm.matchAll(proseMdcRe)) {
      const sem = parseNum(m[1] ?? "");
      const tag = m[2] ?? "MDC95";
      const mdc = parseNum(m[3] ?? "");
      if (!sem || !mdc || sem.val <= 0 || mdc.val <= 0) continue;
      const is90 = /90/.test(tag);
      const mult = (is90 ? 1.6448536 : 1.959964) * Math.SQRT2;
      const expLo = mult * Math.max(1e-6, sem.val - sem.halfUlp) * 0.94;
      const expHi = mult * (sem.val + sem.halfUlp) * 1.06;
      if (mdc.val + mdc.halfUlp < expLo || mdc.val - mdc.halfUlp > expHi) {
        const exp = computeMdc(sem.val, is90 ? 90 : 95);
        const key = `prose-ctt-mdc:${sem.raw}:${mdc.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-ctt-mdc-${findings.length + 1}`,
            detector: "psych_ctt_error",
            label: `Reported ${tag} contradicts SEM in prose`,
            severity: "HIGH",
            excerpt: snippetAt(norm, m.index ?? 0, m[0].length),
            reported: `SEM = ${sem.raw}, ${tag} = ${mdc.raw}`,
            computed: `${tag} = ${is90 ? "1.645" : "1.96"}·√2·SEM = ${exp.toFixed(2)}`,
            explanation: `From SEM = ${sem.raw}, ${tag} should equal ${exp.toFixed(2)}, contradicting reported ${mdc.raw}.`,
            assumption:
              "Applies to individual-level MDC (not group MDC/√n or MDC%).",
          });
        }
      }
    }
  }

  // 3c. Spearman-Brown split-half exact replay
  if (/spearman[-–— ]?brown/i.test(norm)) {
    const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
    for (const sent of sentences) {
      if (!/spearman[-–— ]?brown/i.test(sent)) continue;
      if (/\bunequal[- ]?length\b/i.test(sent)) continue;

      const rHalfM = sent.match(
        /\b(?:split[- ]?half\s+correlation|correlation\s+between\s+(?:the\s+)?(?:two\s+)?halves|correlation\s+between\s+forms|uncorrected\s+split[- ]?half|r[_\s-]*hh)\s*(?:was|of|=|:)\s*(?:r\s*=\s*)?(-?\d?\.\d+)/i,
      );
      const rSbM = sent.match(
        /\bspearman[-–— ]?brown(?:\s+(?:coefficient|reliability|adjusted|corrected|value))?\s*(?:was|of|=|:)\s*(?:r\s*=\s*)?(-?\d?\.\d+)/i,
      );
      if (rHalfM?.[1] && rSbM?.[1]) {
        const rh = parseNum(rHalfM[1]);
        const rsb = parseNum(rSbM[1]);
        if (rh && rsb && rh.val > 0 && rh.val < 0.999 && rsb.val <= 1.05) {
          const expLo = computeSpearmanBrown(Math.max(0, rh.val - rh.halfUlp));
          const expHi = computeSpearmanBrown(Math.min(0.9999, rh.val + rh.halfUlp));
          const exp = computeSpearmanBrown(rh.val);
          if (
            rsb.val + rsb.halfUlp < expLo - 0.015 ||
            rsb.val - rsb.halfUlp > expHi + 0.015
          ) {
            const key = `ctt-sb:${rh.raw}:${rsb.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-ctt-sb-${findings.length + 1}`,
                detector: "psych_ctt_error",
                label: "Spearman–Brown coefficient contradicts split-half correlation",
                severity: rsb.val < rh.val ? "CRITICAL" : "HIGH",
                excerpt: sent.trim().slice(0, 200),
                reported: `r_hh = ${rh.raw}, Spearman–Brown = ${rsb.raw}`,
                computed: `2·r_hh / (1 + r_hh) = ${exp.toFixed(3)}`,
                explanation: `Under the equal-length Spearman–Brown prophecy formula, r_SB = 2·${rh.raw}/(1 + ${rh.raw}) = ${exp.toFixed(3)}, contradicting printed ${rsb.raw}.`,
                assumption:
                  "Applies to equal-length split-half Spearman–Brown adjustment.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanPsychometrics(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanCviCvr(text),
    ...scanInvarianceLadder(text),
    ...scanCttErrorIdentities(text),
  ];
}
