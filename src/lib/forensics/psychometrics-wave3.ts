import type { AdvancedFinding } from "./advanced";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

function parseNum(raw: string): NumVal | null {
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡a-c]+)?$/);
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
    isPercent: Boolean(m[2]),
  };
}

function parseLeadingNum(raw: string): NumVal | null {
  const direct = parseNum(raw);
  if (direct) return direct;
  const trimmed = raw.trim().replace(/[−–—]/g, "-");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*[[(]/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-");
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + len + 90);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

// --- Pure Psychometric Wave-3 Helpers (exported for unit tests) ---

/** Holland & Thayer (1988) ETS Mantel-Haenszel DIF Delta: Δ_MH = -2.35 * ln(α_MH). */
export function computeEtsDeltaMh(alphaMh: number): number {
  if (!Number.isFinite(alphaMh) || alphaMh <= 0) return Number.NaN;
  return -2.35 * Math.log(alphaMh);
}

/** Inverse ETS Mantel-Haenszel DIF: α_MH = exp(-Δ_MH / 2.35). */
export function computeAlphaMhFromDelta(deltaMh: number): number {
  if (!Number.isFinite(deltaMh)) return Number.NaN;
  return Math.exp(-deltaMh / 2.35);
}

/** Spearman-Brown prophecy formula: r_kk = k * r_11 / (1 + (k - 1) * r_11). */
export function computeSpearmanBrown(rHalf: number, k = 2): number {
  if (!Number.isFinite(rHalf) || !Number.isFinite(k) || k <= 0) return Number.NaN;
  const denom = 1 + (k - 1) * rHalf;
  if (denom <= 0) return Number.NaN;
  return (k * rHalf) / denom;
}

/** Spearman (1904) disattenuated correlation: r_true = r_xy / sqrt(r_xx * r_yy). */
export function computeDisattenuatedR(rObs: number, rxx: number, ryy = 1): number {
  if (
    !Number.isFinite(rObs) ||
    !Number.isFinite(rxx) ||
    !Number.isFinite(ryy) ||
    rxx <= 0 ||
    rxx > 1 ||
    ryy <= 0 ||
    ryy > 1
  ) {
    return Number.NaN;
  }
  return rObs / Math.sqrt(rxx * ryy);
}

/** Thorndike (1949) Case II restriction-of-range correction (u = s_x / S_X, 0 < u < 1). */
export function computeThorndikeCase2(rRestricted: number, uRatio: number): number {
  if (
    !Number.isFinite(rRestricted) ||
    !Number.isFinite(uRatio) ||
    uRatio <= 0 ||
    Math.abs(rRestricted) >= 1
  ) {
    return Number.NaN;
  }
  const bigU = 1 / uRatio;
  const num = bigU * rRestricted;
  const den = Math.sqrt(1 - rRestricted * rRestricted + bigU * bigU * rRestricted * rRestricted);
  return num / den;
}

/** Rodriguez, Reise & Haviland (2016) Bifactor Relative Omega (PRV = ω_H / ω). */
export function computeRelativeOmega(omegaH: number, omegaTotal: number): number {
  if (
    !Number.isFinite(omegaH) ||
    !Number.isFinite(omegaTotal) ||
    omegaTotal <= 0 ||
    omegaH < 0
  ) {
    return Number.NaN;
  }
  return omegaH / omegaTotal;
}

// --- 1. Mantel-Haenszel DIF (ETS Δ_MH = -2.35 ln(α_MH) & ETS A/B/C Bounds) ---

export function scanDifMantelHaenszel(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/mantel[\s-]*haenszel|\bMH[\s-]*D(?:IF)?\b|Δ\s*MH|\bD-DIF\b/i.test(norm)) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  // 1a. Tabular Mantel-Haenszel DIF checks
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;

    const alphaCol = hdr.findIndex((h) =>
      /^(?:α\s*_?\s*mh|mh\s*α|mh\s*alpha|alpha[\s_-]*mh|mh[\s_-]*or|mantel[\s-]*haenszel\s*(?:or|odds\s*ratio|α|alpha)|common\s*odds\s*ratio|odds\s*ratio(?:\s*\(mh\))?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const deltaCol = hdr.findIndex((h) =>
      /^\|?(?:[Δ∆△]\s*_?\s*mh|mh[\s_-]*[Δ∆△]|mh[\s_-]*d(?:[\s_-]*dif)?|d[\s_-]*dif|ets\s*(?:delta|[Δ∆△])|delta[\s_-]*mh)\|?(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const etsCol = hdr.findIndex((h) =>
      /^(?:ets(?:\s*(?:class(?:ification)?|cat(?:egory)?|level|dif|es))?|dif\s*(?:class(?:ification)?|cat(?:egory)?|level|magnitude)|es)$/i.test(
        h,
      ),
    );

    // Collect all adjacent (|ΔMH|, ETS) column pairs for multi-dataset tables (e.g., PMC12842562)
    const etsPairs: Array<{ dCol: number; eCol: number }> = [];
    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      if (
        /^\|?(?:[Δ∆△]\s*_?\s*mh|mh[\s_-]*[Δ∆△]|mh[\s_-]*d(?:[\s_-]*dif)?|d[\s_-]*dif|ets\s*(?:delta|[Δ∆△])|delta[\s_-]*mh)\|?(?:\s*\([^)]*\))?$/i.test(
          h,
        )
      ) {
        for (let off = 1; off <= 2 && c + off < hdr.length; off++) {
          if (
            /^(?:ets(?:\s*(?:class(?:ification)?|cat(?:egory)?|level|dif|es))?|dif\s*(?:class(?:ification)?|cat(?:egory)?|level|magnitude)|es)$/i.test(
              hdr[c + off] ?? "",
            )
          ) {
            etsPairs.push({ dCol: c, eCol: c + off });
            break;
          }
        }
      }
    }
    if (etsPairs.length === 0 && deltaCol !== -1 && etsCol !== -1) {
      etsPairs.push({ dCol: deltaCol, eCol: etsCol });
    }

    if (deltaCol === -1) continue;
    if (alphaCol === -1 && etsCol === -1) continue;

    // Require DIF context near table when generic "ES" header is matched
    if (alphaCol === -1) {
      const ctx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
      if (!/mantel|mh|dif|ets/i.test(ctx)) continue;
    }

    for (let r = i + 1; r < Math.min(lines.length, i + 120); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const deltaCell = cells[deltaCol] ?? "";
      const delta = parseLeadingNum(deltaCell);
      if (!delta || Math.abs(delta.val) > 25) continue;
      const rowLabel = cells[0] || cells[1] || `Row ${r - i}`;

      // Check |Δ_MH| = 2.35 * |ln(α_MH)| (convention-invariant magnitude identity)
      if (alphaCol !== -1) {
        const alpha = parseLeadingNum(cells[alphaCol] ?? "");
        if (alpha && alpha.val > 0.01 && alpha.val < 100) {
          const aLo = Math.max(1e-4, alpha.val - alpha.halfUlp);
          const aHi = alpha.val + alpha.halfUlp;
          const dMagLo = Math.min(
            Math.abs(computeEtsDeltaMh(aLo)),
            Math.abs(computeEtsDeltaMh(aHi)),
          );
          const dMagHi = Math.max(
            Math.abs(computeEtsDeltaMh(aLo)),
            Math.abs(computeEtsDeltaMh(aHi)),
          );
          const dMid = Math.abs(computeEtsDeltaMh(alpha.val));
          const repMag = Math.abs(delta.val);
          // Account for sign change when interval crosses 1.0
          const effectiveLo = aLo <= 1 && aHi >= 1 ? 0 : dMagLo;
          if (
            repMag + delta.halfUlp < effectiveLo - 0.12 ||
            repMag - delta.halfUlp > dMagHi + 0.12
          ) {
            const key = `mh-alpha-delta:${rowLabel}:${alpha.raw}:${delta.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const signedExact = computeEtsDeltaMh(alpha.val);
              findings.push({
                id: `psych-dif-mh-${findings.length + 1}`,
                detector: "psych_dif_mantel_haenszel",
                label: `Mantel–Haenszel Δ_MH contradicts α_MH (${rowLabel})`,
                severity: Math.abs(repMag - dMid) > 0.5 ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `α_MH = ${alpha.raw}, Δ_MH = ${delta.raw}`,
                computed: `|Δ_MH| = 2.35·|ln(α_MH)| = ${dMid.toFixed(3)} (signed −2.35 ln = ${signedExact.toFixed(3)})`,
                explanation: `By Holland & Thayer (1988), ETS Mantel–Haenszel DIF satisfies Δ_MH = −2.35·ln(α_MH); α_MH = ${alpha.raw} yields |Δ_MH| = ${dMid.toFixed(3)}, contradicting printed Δ_MH = ${delta.raw}.`,
                assumption:
                  "Applies to dichotomous Mantel–Haenszel odds ratio α_MH and ETS delta metric Δ_MH = −2.35 ln(α_MH) on the same item.",
              });
            }
          }
        }
      }

      // Check ETS A/B/C classification minimum magnitude bounds across all (ΔMH, ETS) pairs
      for (const pair of etsPairs) {
        const pairDelta = parseLeadingNum(cells[pair.dCol] ?? "");
        if (!pairDelta || Math.abs(pairDelta.val) > 25) continue;
        const rawCat = (cells[pair.eCol] ?? "").trim();
        const catM = rawCat.match(/^([BC])(?:[+-])?$/);
        if (catM?.[1]) {
          const cat = catM[1];
          const minThreshold = cat === "C" ? 1.5 : 1.0;
          const repMag = Math.abs(pairDelta.val);
          if (repMag + pairDelta.halfUlp < minThreshold - 0.05) {
            const key = `mh-ets-cat:${rowLabel}:${pair.dCol}:${pairDelta.raw}:${cat}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-dif-ets-${findings.length + 1}`,
                detector: "psych_dif_mantel_haenszel",
                label: `ETS DIF category ${cat} contradicts |Δ_MH| threshold (${rowLabel})`,
                severity: "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Δ_MH = ${pairDelta.raw}, ETS Category = ${rawCat}`,
                computed: `ETS Category ${cat} requires |Δ_MH| ≥ ${minThreshold.toFixed(1)}`,
                explanation: `Under ETS Mantel–Haenszel DIF criteria, category ${cat} requires |Δ_MH| ≥ ${minThreshold.toFixed(1)}, contradicting printed Δ_MH = ${pairDelta.raw} (|Δ_MH| = ${repMag.toFixed(3)}).`,
                assumption:
                  "Applies when the effect-size column uses standard ETS A/B/C Mantel–Haenszel Δ_MH cutoffs (|Δ_MH| ≥ 1.0 for B, ≥ 1.5 for C).",
              });
            }
          }
        }
      }
    }
  }

  // 1b. Prose α_MH <-> Δ_MH pairing in a single sentence
  const proseMhRe =
    /(?:α\s*_?\s*mh|mh\s*alpha|mantel[\s-]*haenszel\s*(?:odds\s*ratio|α|alpha))\s*(?:=|was|of|:)\s*(\d+(?:\.\d+)?)\b(?:[^.;\n]|\.(?=\d)){0,75}?(?:[Δ∆△]\s*_?\s*mh|mh[\s_-]*d[\s_-]*dif|ets\s*delta)\s*(?:=|was|of|:)\s*([−–—-]?\d+(?:\.\d+)?)/gi;
  for (const m of norm.matchAll(proseMhRe)) {
    const alpha = parseNum(m[1] ?? "");
    const delta = parseNum(m[2] ?? "");
    if (!alpha || !delta || alpha.val <= 0.01 || alpha.val >= 100 || Math.abs(delta.val) > 25) {
      continue;
    }
    const aLo = Math.max(1e-4, alpha.val - alpha.halfUlp);
    const aHi = alpha.val + alpha.halfUlp;
    const dMagLo = aLo <= 1 && aHi >= 1 ? 0 : Math.min(Math.abs(computeEtsDeltaMh(aLo)), Math.abs(computeEtsDeltaMh(aHi)));
    const dMagHi = Math.max(Math.abs(computeEtsDeltaMh(aLo)), Math.abs(computeEtsDeltaMh(aHi)));
    const dMid = Math.abs(computeEtsDeltaMh(alpha.val));
    const repMag = Math.abs(delta.val);
    if (repMag + delta.halfUlp < dMagLo - 0.12 || repMag - delta.halfUlp > dMagHi + 0.12) {
      const key = `prose-mh:${alpha.raw}:${delta.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-dif-mh-${findings.length + 1}`,
          detector: "psych_dif_mantel_haenszel",
          label: "Prose Mantel–Haenszel Δ_MH contradicts α_MH",
          severity: Math.abs(repMag - dMid) > 0.5 ? "CRITICAL" : "HIGH",
          excerpt: snippetAt(norm, m.index ?? 0, m[0].length),
          reported: `α_MH = ${alpha.raw}, Δ_MH = ${delta.raw}`,
          computed: `|Δ_MH| = 2.35·|ln(α_MH)| = ${dMid.toFixed(3)}`,
          explanation: `From α_MH = ${alpha.raw}, Holland & Thayer's ETS formula yields |Δ_MH| = 2.35·|ln(${alpha.raw})| = ${dMid.toFixed(3)}, contradicting reported Δ_MH = ${delta.raw}.`,
          assumption: "Applies when α_MH and Δ_MH describe the same dichotomous DIF item.",
        });
      }
    }
  }

  return findings;
}

// --- 2. Split-Half Spearman-Brown Prophecy Identity (r_SB = 2 r_hh / (1 + r_hh)) ---

export function scanSplitHalfSpearmanBrown(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/spearman[\s-]*brown/i.test(norm)) return findings;

  const checkPair = (
    rHalf: NumVal,
    rSb: NumVal,
    excerpt: string,
    labelCtx: string,
    isUnequal: boolean,
  ): void => {
    if (rHalf.val <= 0.02 || rHalf.val >= 0.995 || rSb.val <= -0.5 || rSb.val > 1.05) return;
    // Always impossible: for positive r_hh in (0, 1), Spearman-Brown cannot be smaller than r_hh
    if (rSb.val < rHalf.val - rHalf.halfUlp - rSb.halfUlp - 0.015) {
      const key = `sb-lt-r:${labelCtx}:${rHalf.raw}:${rSb.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        const exact = computeSpearmanBrown(rHalf.val, 2);
        findings.push({
          id: `psych-sb-${findings.length + 1}`,
          detector: "psych_split_half_sb",
          label: `Impossible split-half reliability: Spearman–Brown < half-test correlation (${labelCtx})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 190),
          reported: `r_half = ${rHalf.raw}, Spearman–Brown = ${rSb.raw}`,
          computed: `Equal-length r_SB = 2r/(1+r) = ${exact.toFixed(3)} (> ${rHalf.raw})`,
          explanation: `For any positive split-half correlation r = ${rHalf.raw}, the Spearman–Brown full-length reliability must exceed r (equal-length r_SB = ${exact.toFixed(3)}), contradicting printed ${rSb.raw}.`,
          assumption:
            "Applies to standard full-length Spearman–Brown prophecy from a split-half correlation on the same scale.",
        });
      }
      return;
    }

    // Exact equal-length formula check (skip if explicitly unequal-length or non-2x length multiplier)
    if (isUnequal) return;
    const rLo = Math.max(0.001, rHalf.val - rHalf.halfUlp);
    const rHi = Math.min(0.999, rHalf.val + rHalf.halfUlp);
    const sbLo = computeSpearmanBrown(rLo, 2);
    const sbHi = computeSpearmanBrown(rHi, 2);
    const sbMid = computeSpearmanBrown(rHalf.val, 2);
    if (rSb.val + rSb.halfUlp < sbLo - 0.025 || rSb.val - rSb.halfUlp > sbHi + 0.025) {
      const key = `sb-exact:${labelCtx}:${rHalf.raw}:${rSb.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-sb-${findings.length + 1}`,
          detector: "psych_split_half_sb",
          label: `Spearman–Brown coefficient contradicts split-half correlation (${labelCtx})`,
          severity: Math.abs(rSb.val - sbMid) > 0.08 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 190),
          reported: `r_half = ${rHalf.raw}, Spearman–Brown = ${rSb.raw}`,
          computed: `r_SB = 2r/(1+r) = ${sbMid.toFixed(3)} (interval [${sbLo.toFixed(3)}, ${sbHi.toFixed(3)}])`,
          explanation: `By the Spearman–Brown formula, r_SB = 2(${rHalf.raw}) / (1 + ${rHalf.raw}) = ${sbMid.toFixed(3)}, contradicting printed Spearman–Brown = ${rSb.raw}.`,
          assumption:
            "Applies to equal-length split-half Spearman–Brown correction (k = 2) on the same halves.",
        });
      }
    }
  };

  const lines = norm.split(/\r?\n/);

  // 2a. Column-oriented split-half tables
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    const halfCol = hdr.findIndex((h) =>
      /^(?:correlation\s*between\s*(?:forms|halves)|r\s*_?\s*(?:hh|half|sh)|uncorrected\s*split[\s-]*half|split[\s-]*half\s*r)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const sbCol = hdr.findIndex((h) =>
      /^(?:spearman[\s-]*brown(?:\s*(?:coefficient|reliability|r|equal\s*length))?|r\s*_?\s*sb)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    if (halfCol === -1 || sbCol === -1) continue;
    const isUnequal = /unequal/i.test(hdr[sbCol] ?? "");
    for (let r = i + 1; r < Math.min(lines.length, i + 80); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const rHalf = parseLeadingNum(cells[halfCol] ?? "");
      const rSb = parseLeadingNum(cells[sbCol] ?? "");
      if (!rHalf || !rSb) continue;
      checkPair(rHalf, rSb, rl.replace(/\s+/g, " ").trim(), cells[0] || `Row ${r - i}`, isUnequal);
    }
  }

  // 2b. Row-oriented SPSS Reliability Statistics tables ("Correlation Between Forms" followed by "Spearman-Brown ... Equal Length")
  for (let i = 0; i < lines.length; i++) {
    const l1 = lines[i] ?? "";
    if (!l1.includes("\t")) continue;
    const c1 = stripTrailingEmpty(l1.split("\t").map((c) => c.trim()));
    if (!/correlation\s*between\s*(?:forms|halves)/i.test(c1[0] ?? "")) continue;
    for (let k = 1; k <= 3 && i + k < lines.length; k++) {
      const lk = lines[i + k] ?? "";
      if (!lk.includes("\t")) break;
      const ck = stripTrailingEmpty(lk.split("\t").map((c) => c.trim()));
      const lbl = ck.slice(0, 2).join(" ");
      if (!/spearman[\s-]*brown|equal\s*length/i.test(lbl)) continue;
      const isUnequal = /unequal/i.test(lbl);
      const lim = Math.min(c1.length, ck.length);
      for (let col = 1; col < lim; col++) {
        const rHalf = parseLeadingNum(c1[col] ?? "");
        const rSb = parseLeadingNum(ck[col] ?? "");
        if (!rHalf || !rSb) continue;
        checkPair(
          rHalf,
          rSb,
          `${l1.replace(/\s+/g, " ").trim()} | ${lk.replace(/\s+/g, " ").trim()}`,
          `Col ${col}`,
          isUnequal,
        );
      }
      break;
    }
  }

  // 2c. Prose single-sentence split-half r <-> Spearman-Brown pairing
  const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
  for (const sent of sentences) {
    if (!/spearman[\s-]*brown/i.test(sent)) continue;
    if (/unequal|odd\s*number|shortened|lengthened|tripled|quadrupled|k\s*=\s*[3-9]/i.test(sent)) {
      continue;
    }
    const mHalf = sent.match(
      /\b(?:correlation\s+between\s+(?:the\s+)?(?:two\s+)?(?:forms|halves)|uncorrected\s+split[\s-]*half(?:\s+correlation)?|half[\s-]*test\s+correlation)\s*(?:was|of|=|:|\()?\s*(?:r\s*=\s*)?(\d?\.\d+)/i,
    );
    const mSb = sent.match(
      /\b(?:equal[\s-]*length\s+)?spearman[\s-]*brown(?:\s+(?:corrected|adjusted|prophecy|split[\s-]*half)?\s*(?:coefficient|reliability|value|estimate))?\s*(?:was|of|=|:)\s*(?:r\s*=\s*)?(\d?\.\d+)/i,
    );
    if (mHalf?.[1] && mSb?.[1]) {
      const rHalf = parseNum(mHalf[1]);
      const rSb = parseNum(mSb[1]);
      if (rHalf && rSb) {
        checkPair(rHalf, rSb, sent.trim(), "Prose", false);
      }
    }
  }

  return findings;
}

// --- 3. Bifactor Psychometric Indices (ω_H <= ω, ω_HS <= ω_S, PRV = ω_H / ω, Bounds) ---

export function scanBifactorIndices(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/\bbifactor\b|omega\s*hierarchical|ω\s*_?\s*h\b/i.test(norm)) return findings;

  const checkOmegaOrder = (
    wTot: NumVal,
    wHier: NumVal,
    excerpt: string,
    ctxLabel: string,
    isSubscale: boolean,
  ): void => {
    if (wTot.val <= 0 || wTot.val > 1.05 || wHier.val < 0 || wHier.val > 1.05) return;
    if (wHier.val - wTot.val > wTot.halfUlp + wHier.halfUlp + 0.008) {
      const symH = isSubscale ? "ω_HS" : "ω_H";
      const symT = isSubscale ? "ω_S" : "ω";
      const key = `bif-ord:${ctxLabel}:${wHier.raw}:${wTot.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-bif-ord-${findings.length + 1}`,
          detector: "psych_bifactor_omega",
          label: `Impossible bifactor reliability: ${symH} exceeds ${symT} (${ctxLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 190),
          reported: `${symH} = ${wHier.raw}, ${symT} = ${wTot.raw}`,
          computed: `${symH} ≤ ${symT} always (hierarchical variance is a subset of total reliable variance)`,
          explanation: `In a bifactor model, ${symH} (${wHier.raw}) measures variance attributable to a single factor alone and cannot exceed total reliable variance ${symT} (${wTot.raw}).`,
          assumption:
            "Applies when ω and ω_H (or ω_S and ω_HS) summarize the same bifactor model and factor/scale.",
        });
      }
    }
  };

  const checkRelativeOmega = (
    wTot: NumVal,
    wHier: NumVal,
    prvRaw: NumVal,
    headerIsPercent: boolean,
    excerpt: string,
    ctxLabel: string,
  ): void => {
    if (wTot.val <= 0.05 || wTot.val > 1 || wHier.val < 0 || wHier.val > wTot.val + 0.01) return;
    const isPct = prvRaw.isPercent || headerIsPercent || (prvRaw.val > 1.05 && prvRaw.val <= 100.5);
    const prvVal = isPct ? prvRaw.val / 100 : prvRaw.val;
    const prvHalf = isPct ? prvRaw.halfUlp / 100 : prvRaw.halfUlp;
    if (prvVal < 0 || prvVal > 1.05) return;
    const hLo = Math.max(0, wHier.val - wHier.halfUlp);
    const hHi = Math.min(1, wHier.val + wHier.halfUlp);
    const tLo = Math.max(0.05, wTot.val - wTot.halfUlp);
    const tHi = Math.min(1, wTot.val + wTot.halfUlp);
    const expLo = hLo / tHi;
    const expHi = Math.min(1, hHi / tLo);
    const expMid = computeRelativeOmega(wHier.val, wTot.val);
    if (prvVal + prvHalf < expLo - 0.025 || prvVal - prvHalf > expHi + 0.025) {
      const key = `bif-prv:${ctxLabel}:${wHier.raw}:${wTot.raw}:${prvRaw.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-bif-prv-${findings.length + 1}`,
          detector: "psych_bifactor_omega",
          label: `Bifactor Relative Omega (PRV) contradicts ω_H / ω (${ctxLabel})`,
          severity: Math.abs(prvVal - expMid) > 0.08 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 190),
          reported: `ω_H = ${wHier.raw}, ω = ${wTot.raw}, Relative ω = ${prvRaw.raw}${isPct ? "%" : ""}`,
          computed: `ω_H / ω = ${expMid.toFixed(3)} (${(expMid * 100).toFixed(1)}%)`,
          explanation: `Relative Omega (proportion of reliable variance attributable to the general factor) equals ω_H / ω = ${wHier.raw} / ${wTot.raw} = ${expMid.toFixed(3)}, contradicting reported ${prvRaw.raw}${isPct ? "%" : ""}.`,
          assumption:
            "Applies when Relative Omega / PRV is defined as ω_H / ω on the same bifactor model.",
        });
      }
    }
  };

  const lines = norm.split(/\r?\n/);

  // 3a. Column-oriented bifactor tables (e.g., PMC13653943: Scale | ... | Omega total | Omega_H | ECV)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;

    const wTotCol = hdr.findIndex((h) =>
      /^(?:ω|omega)(?:\s*(?:total|t|s|subscale))?(?:\s*\([^)]*\))?$/i.test(h) &&
      !/hier|ω\s*_?\s*h|omega\s*_?\s*h|rel|prv/i.test(h),
    );
    const wHierCol = hdr.findIndex((h) =>
      /^(?:ω\s*_?\s*h(?:s)?|omega\s*_?\s*h(?:s)?|omega\s*hierarchical(?:\s*subscale)?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const prvCol = hdr.findIndex((h) =>
      /^(?:relative\s*(?:ω|omega)|rel\.?\s*(?:ω|omega)|prv|%\s*reliable\s*variance|ω\s*_?\s*h\s*\/\s*ω)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    if (wTotCol === -1 || wHierCol === -1) continue;
    const isSubHdr = /ω\s*_?\s*hs|omega\s*_?\s*hs|subscale/i.test(hdr[wHierCol] ?? "");
    const prvHdrPct = prvCol !== -1 && /%|percent/i.test(hdr[prvCol] ?? "");

    for (let r = i + 1; r < Math.min(lines.length, i + 80); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const wTot = parseLeadingNum(cells[wTotCol] ?? "");
      const wHier = parseLeadingNum(cells[wHierCol] ?? "");
      if (!wTot || !wHier) continue;
      const rowLabel = cells[0] || `Row ${r - i}`;
      checkOmegaOrder(wTot, wHier, rl.replace(/\s+/g, " ").trim(), rowLabel, isSubHdr);
      if (prvCol !== -1) {
        const prv = parseLeadingNum(cells[prvCol] ?? "");
        if (prv) {
          checkRelativeOmega(wTot, wHier, prv, prvHdrPct, rl.replace(/\s+/g, " ").trim(), rowLabel);
        }
      }
    }
  }

  // 3b. Row-oriented bifactor tables (e.g., PMC13481498 & Dueber Bifactor Indices Calculator: Omega/OmegaS, OmegaH/OmegaHS, Relative Omega)
  const omegaRowRe =
    /^(?:ω|omega)(?:\s*(?:total|t|s))?(?:\s*\/\s*(?:ω|omega)\s*_?\s*s)?$/i;
  const omegaHRowRe =
    /^(?:ω\s*_?\s*h(?:s)?|omega\s*_?\s*h(?:s)?|omega\s*hierarchical)(?:\s*\/\s*(?:ω|omega)\s*_?\s*hs)?$/i;
  const relOmegaRowRe =
    /^(?:relative\s*(?:ω|omega)|rel\.?\s*(?:ω|omega)|prv|%\s*reliable\s*variance|ω\s*_?\s*h\s*\/\s*ω)$/i;

  for (let i = 0; i < lines.length; i++) {
    const l1 = lines[i] ?? "";
    if (!l1.includes("\t")) continue;
    const c1 = stripTrailingEmpty(l1.split("\t").map((c) => c.trim()));
    const lbl1 = c1[0] ?? "";
    const isOmegaRow = omegaRowRe.test(lbl1);
    const isOmegaHRow = omegaHRowRe.test(lbl1);
    if (!isOmegaRow && !isOmegaHRow) continue;

    for (let k = 1; k <= 3 && i + k < lines.length; k++) {
      const lk = lines[i + k] ?? "";
      if (!lk.includes("\t")) break;
      const ck = stripTrailingEmpty(lk.split("\t").map((c) => c.trim()));
      const lblk = ck[0] ?? "";
      const partnerIsH = isOmegaRow && omegaHRowRe.test(lblk);
      const partnerIsTot = isOmegaHRow && omegaRowRe.test(lblk);
      if (!partnerIsH && !partnerIsTot) continue;

      const totCells = isOmegaRow ? c1 : ck;
      const hierCells = isOmegaRow ? ck : c1;
      // Optional Relative Omega row within 3 lines after the pair
      let prvCells: string[] | null = null;
      for (let p = 1; p <= 4 && i + k + p < lines.length; p++) {
        const lp = lines[i + k + p] ?? "";
        if (!lp.includes("\t")) break;
        const cp = stripTrailingEmpty(lp.split("\t").map((c) => c.trim()));
        if (relOmegaRowRe.test(cp[0] ?? "")) {
          prvCells = cp;
          break;
        }
      }

      // Locate nearest table header row above to skip Difference/Delta/SE/Cutoff columns (e.g., PMC13653943)
      let colHeaders: string[] | null = null;
      for (let h = i - 1; h >= Math.max(0, i - 12); h--) {
        const hl = lines[h] ?? "";
        if (!hl.includes("\t")) break;
        const hc = stripTrailingEmpty(hl.split("\t").map((c) => c.trim()));
        if (
          hc.length >= 2 &&
          hc.slice(1).some((cell) => /[a-z]/i.test(cell) && !parseLeadingNum(cell))
        ) {
          colHeaders = hc;
          break;
        }
      }
      const skipColHdrRe =
        /\b(?:diff(?:erence)?|delta|change|discrepancy|bias|se|sd|p[- ]?val(?:ue)?|threshold|cut[- ]?off|criterion|benchmark|recommended|target|min|max|note|interpretation)\b|[Δ∆△]/i;

      const lim = Math.min(totCells.length, hierCells.length);
      for (let col = 1; col < lim; col++) {
        const colHdr = colHeaders?.[col] ?? "";
        if (colHdr && skipColHdrRe.test(colHdr)) continue;
        const wTot = parseLeadingNum(totCells[col] ?? "");
        const wHier = parseLeadingNum(hierCells[col] ?? "");
        if (!wTot || !wHier) continue;
        // Skip unlabeled difference columns where ω_total is tiny and equals |col_a - col_b|
        if (col >= 3 && wTot.val < 0.2) {
          const tPrev1 = parseLeadingNum(totCells[col - 1] ?? "");
          const tPrev2 = parseLeadingNum(totCells[col - 2] ?? "");
          if (tPrev1 && tPrev2 && Math.abs(wTot.val - Math.abs(tPrev1.val - tPrev2.val)) <= 0.005) {
            continue;
          }
        }
        const pairExcerpt = `${l1.replace(/\s+/g, " ").trim()} | ${lk.replace(/\s+/g, " ").trim()}`;
        checkOmegaOrder(
          wTot,
          wHier,
          pairExcerpt,
          colHdr || `Col ${col}`,
          col > 1 && /s/i.test(`${lbl1} ${lblk}`),
        );
        if (prvCells && col < prvCells.length) {
          const prv = parseLeadingNum(prvCells[col] ?? "");
          if (prv) {
            checkRelativeOmega(
              wTot,
              wHier,
              prv,
              /%|percent/i.test(prvCells[0] ?? ""),
              `${pairExcerpt} | ${prvCells.join(" ").slice(0, 60)}`,
              colHdr || `Col ${col}`,
            );
          }
        }
      }
      break;
    }
  }

  // 3c. Prose ω_H > ω in the same sentence
  const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
  for (const sent of sentences) {
    if (!/omega|ω/i.test(sent)) continue;
    // Require exactly one ω_H and one ω total mention to avoid comparing different scales/models
    const hMatches = [
      ...sent.matchAll(/\b(?:ω\s*_?\s*h|omega\s*_?\s*h|omega\s+hierarchical)\s*(?:=|was|of|:)\s*(\d?\.\d+)/gi),
    ];
    const tMatches = [
      ...sent.matchAll(/\b(?:ω\s*_?\s*t(?:otal)?|omega\s+total|total\s+omega)\s*(?:=|was|of|:)\s*(\d?\.\d+)/gi),
    ];
    if (hMatches.length === 1 && tMatches.length === 1) {
      const wHier = parseNum(hMatches[0]?.[1] ?? "");
      const wTot = parseNum(tMatches[0]?.[1] ?? "");
      if (wHier && wTot) {
        checkOmegaOrder(wTot, wHier, sent.trim(), "Prose", false);
      }
    }
  }

  return findings;
}

// --- 4. Spearman Disattenuation & Thorndike Range-Restriction Monotonicity/Replay ---

export function scanDisattenuationAndRange(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/disattenuat|attenuation|thorndike|range\s*restriction/i.test(norm)) {
    return findings;
  }

  const checkDisattPair = (
    rObs: NumVal,
    rDis: NumVal,
    excerpt: string,
    ctxLabel: string,
    rxx?: NumVal | null,
    ryy?: NumVal | null,
  ): void => {
    if (Math.abs(rObs.val) < 0.03 || Math.abs(rObs.val) >= 1.0) return;
    if (Math.abs(rDis.val) > 1.5) return;

    // 1. Opposite sign impossibility
    if (
      Math.abs(rObs.val) > 0.08 &&
      Math.abs(rDis.val) > 0.08 &&
      Math.sign(rObs.val) !== Math.sign(rDis.val)
    ) {
      const key = `dis-sign:${ctxLabel}:${rObs.raw}:${rDis.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-dis-sign-${findings.length + 1}`,
          detector: "psych_disattenuation",
          label: `Impossible disattenuation: sign flipped (${ctxLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 190),
          reported: `Observed r = ${rObs.raw}, Disattenuated r = ${rDis.raw}`,
          computed: "Disattenuation divides by √(r_xx·r_yy) > 0 and preserves sign",
          explanation: `Spearman attenuation correction divides observed r (${rObs.raw}) by positive reliability square roots and cannot reverse its sign to ${rDis.raw}.`,
          assumption:
            "Applies when observed and disattenuated correlations refer to the same variable pair without reverse-scoring.",
        });
      }
      return;
    }

    // 2. Monotonicity: |r_disattenuated| >= |r_observed| always
    const absObs = Math.abs(rObs.val);
    const absDis = Math.abs(rDis.val);
    if (absDis + rDis.halfUlp < absObs - rObs.halfUlp - 0.015) {
      const key = `dis-shrink:${ctxLabel}:${rObs.raw}:${rDis.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-dis-shrink-${findings.length + 1}`,
          detector: "psych_disattenuation",
          label: `Impossible disattenuation: |r_disattenuated| < |r_observed| (${ctxLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 190),
          reported: `Observed r = ${rObs.raw}, Disattenuated r = ${rDis.raw}`,
          computed: `|r_disattenuated| ≥ |r_observed| (${absObs.toFixed(3)}) always`,
          explanation: `Because reliabilities lie in (0, 1], dividing by √(r_xx·r_yy) ≤ 1 always moves a correlation away from zero; disattenuated ${rDis.raw} cannot be smaller in magnitude than observed ${rObs.raw}.`,
          assumption:
            "Applies to classical Spearman/Hunter–Schmidt attenuation correction (not shrinkage/cross-validation or range-restriction attenuation).",
        });
      }
      return;
    }

    // 3. Exact formula replay when both reliabilities are supplied
    if (rxx && ryy && rxx.val > 0.1 && rxx.val <= 1 && ryy.val > 0.1 && ryy.val <= 1) {
      const fullLo =
        Math.max(0, absObs - rObs.halfUlp) /
        Math.sqrt(Math.min(1, rxx.val + rxx.halfUlp) * Math.min(1, ryy.val + ryy.halfUlp));
      const fullHi =
        (absObs + rObs.halfUlp) /
        Math.sqrt(Math.max(0.05, rxx.val - rxx.halfUlp) * Math.max(0.05, ryy.val - ryy.halfUlp));
      const oneXLo = Math.max(0, absObs - rObs.halfUlp) / Math.sqrt(Math.min(1, rxx.val + rxx.halfUlp));
      const oneXHi = (absObs + rObs.halfUlp) / Math.sqrt(Math.max(0.05, rxx.val - rxx.halfUlp));
      const oneYLo = Math.max(0, absObs - rObs.halfUlp) / Math.sqrt(Math.min(1, ryy.val + ryy.halfUlp));
      const oneYHi = (absObs + rObs.halfUlp) / Math.sqrt(Math.max(0.05, ryy.val - ryy.halfUlp));
      const fitsFull = absDis + rDis.halfUlp >= fullLo - 0.025 && absDis - rDis.halfUlp <= fullHi + 0.025;
      const fitsOneX = absDis + rDis.halfUlp >= oneXLo - 0.025 && absDis - rDis.halfUlp <= oneXHi + 0.025;
      const fitsOneY = absDis + rDis.halfUlp >= oneYLo - 0.025 && absDis - rDis.halfUlp <= oneYHi + 0.025;
      if (!fitsFull && !fitsOneX && !fitsOneY) {
        const exactFull = computeDisattenuatedR(rObs.val, rxx.val, ryy.val);
        const key = `dis-exact:${ctxLabel}:${rObs.raw}:${rxx.raw}:${ryy.raw}:${rDis.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-dis-exact-${findings.length + 1}`,
            detector: "psych_disattenuation",
            label: `Disattenuated correlation contradicts Spearman formula (${ctxLabel})`,
            severity: "HIGH",
            excerpt: excerpt.slice(0, 190),
            reported: `r = ${rObs.raw}, r_xx = ${rxx.raw}, r_yy = ${ryy.raw}, r_true = ${rDis.raw}`,
            computed: `r / √(r_xx·r_yy) = ${exactFull.toFixed(3)}`,
            explanation: `Spearman's formula gives r_true = ${rObs.raw} / √(${rxx.raw}·${ryy.raw}) = ${exactFull.toFixed(3)} (and single-variable corrections give ${(rObs.val / Math.sqrt(rxx.val)).toFixed(3)} / ${(rObs.val / Math.sqrt(ryy.val)).toFixed(3)}), contradicting printed ${rDis.raw}.`,
            assumption:
              "Applies when no additional range-restriction correction is combined with attenuation correction.",
          });
        }
      }
    }
  };

  const lines = norm.split(/\r?\n/);

  // 4a. Tabular observed r vs disattenuated r (excluding combined range-restriction shrinkage or partial/adjusted columns)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;

    const obsCol = hdr.findIndex((h) =>
      /^(?:observed\s*(?:r|ρ|correlation)|uncorrected\s*(?:r|ρ)|raw\s*(?:r|ρ)|r\s*_?\s*(?:obs|xy)|r)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const disCol = hdr.findIndex((h) =>
      /^(?:disattenuated(?:\s*(?:r|ρ|correlation))?|attenuation[\s-]*corrected(?:\s*(?:r|ρ))?|r\s*_?\s*(?:true|disatt|c)|ρ\s*_?\s*(?:true|disatt))(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    if (obsCol === -1 || disCol === -1) continue;
    const tblCtx = lines.slice(Math.max(0, i - 3), i + 1).join(" ");
    if (/indirect\s+range|shrinkage|cross[\s-]*validat|partial\s+corr/i.test(tblCtx)) continue;

    for (let r = i + 1; r < Math.min(lines.length, i + 80); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const rObs = parseLeadingNum(cells[obsCol] ?? "");
      const rDis = parseLeadingNum(cells[disCol] ?? "");
      if (!rObs || !rDis) continue;
      checkDisattPair(rObs, rDis, rl.replace(/\s+/g, " ").trim(), cells[0] || `Row ${r - i}`);
    }
  }

  // 4b. Inline parenthetical prose pairs: "r = 0.18 (disattenuated r = 0.21)" or "ρ = 0.06 (disattenuated ρ = 0.08)"
  const parenDisRe =
    /(?:^|[\s,;])(?:r|ρ)\s*=\s*([−–—-]?\d?\.\d+)\s*\(\s*(?:disattenuated|attenuation[\s-]*corrected)\s*(?:r|ρ|correlation)?\s*(?:=|of)?\s*([−–—-]?\d?\.\d+)/gi;
  for (const m of norm.matchAll(parenDisRe)) {
    const idx = m.index ?? 0;
    const wider = norm.slice(Math.max(0, idx - 80), Math.min(norm.length, idx + m[0].length + 60));
    if (/range\s*restriction|shrinkage|adjusted\s+for\s+(?:age|sex|covariat)/i.test(wider)) continue;
    const rObs = parseNum(m[1] ?? "");
    const rDis = parseNum(m[2] ?? "");
    if (rObs && rDis) {
      checkDisattPair(rObs, rDis, snippetAt(norm, idx, m[0].length), "Prose");
    }
  }

  return findings;
}

export function scanPsychometricsWave3(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanDifMantelHaenszel(text),
    ...scanSplitHalfSpearmanBrown(text),
    ...scanBifactorIndices(text),
    ...scanDisattenuationAndRange(text),
  ];
}
