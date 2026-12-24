import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-");
}

function cleanHeader(raw: string): string {
  return raw
    .replace(/\\documentclass[\s\S]*?\\begin\{document\}/g, "")
    .replace(/\\end\{document\}/g, "")
    .replace(/\\boldsymbol\b|\\mathbf\b|\\mathrm\b|\\text\b|\\mathit\b/g, "")
    .replace(/\\chi/g, "χ")
    .replace(/\\Delta/g, "Δ")
    .replace(/\\kappa/g, "κ")
    .replace(/\\tau/g, "τ")
    .replace(/\\sigma/g, "σ")
    .replace(/\\rho/g, "ρ")
    .replace(/[$^{}]/g, " ")
    .replace(/[*†‡]+$/g, "")
    .replace(/\s+[a-d]$/i, (m, offset, str) =>
      /\b(?:mnsq|mn\s*sq|zstd|z[- ]?std|measure|ptmea|infit|outfit)\s*$/i.test(
        str.slice(0, offset),
      )
        ? ""
        : m,
    )
    .replace(/\s+/g, " ")
    .trim();
}

function parseNum(raw: string): NumVal | null {
  const trimmed = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/^-\s+(?=\d|\.)/, "-")
    .replace(/(?<=\d\.)\s+(?=\d)/g, "")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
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
    .replace(/[−–—‐‑]/g, "-")
    .replace(/^-\s+(?=\d|\.)/, "-")
    .replace(/(?<=\d\.)\s+(?=\d)/g, "")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡]+)?\s*[[(,;±]/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function toUnitProb(n: NumVal): { val: number; halfUlp: number; isPct: boolean } {
  if (n.isPercent) {
    return { val: n.val / 100, halfUlp: n.halfUlp / 100, isPct: true };
  }
  return { val: n.val, halfUlp: n.halfUlp, isPct: false };
}

export function computeDinaIdi(guess: number, slip: number): number {
  if (!Number.isFinite(guess) || !Number.isFinite(slip)) return Number.NaN;
  return 1 - slip - guess;
}

export function checkDinaMonotonicity(guess: number, slip: number): boolean {
  if (!Number.isFinite(guess) || !Number.isFinite(slip)) return false;
  return 1 - slip > guess;
}

export function computeCdmMarginalPrevalence(
  profiles: ReadonlyArray<{ bits: string; prob: number }>,
): number[] {
  if (profiles.length === 0) return [];
  const k = profiles[0]?.bits.length ?? 0;
  if (k === 0) return [];
  const marginals = Array.from({ length: k }, () => 0);
  for (const p of profiles) {
    if (p.bits.length !== k || !Number.isFinite(p.prob)) continue;
    for (let j = 0; j < k; j++) {
      if (p.bits[j] === "1") {
        marginals[j] = (marginals[j] ?? 0) + p.prob;
      }
    }
  }
  return marginals;
}

export function computeMultilevelTotalCorr(
  rB: number,
  rW: number,
  iccX: number,
  iccY: number,
): number {
  if (
    !Number.isFinite(rB) ||
    !Number.isFinite(rW) ||
    !Number.isFinite(iccX) ||
    !Number.isFinite(iccY) ||
    iccX < 0 ||
    iccX > 1 ||
    iccY < 0 ||
    iccY > 1
  ) {
    return Number.NaN;
  }
  return Math.sqrt(iccX * iccY) * rB + Math.sqrt((1 - iccX) * (1 - iccY)) * rW;
}

export function computeIccFromVariances(varB: number, varW: number): number {
  if (!Number.isFinite(varB) || !Number.isFinite(varW) || varB < 0 || varW < 0) {
    return Number.NaN;
  }
  const tot = varB + varW;
  if (tot <= 0) return Number.NaN;
  return varB / tot;
}

export function computeScaledChi2(chi2Ml: number, c: number): number {
  if (!Number.isFinite(chi2Ml) || !Number.isFinite(c) || c <= 0 || chi2Ml < 0) {
    return Number.NaN;
  }
  return chi2Ml / c;
}

export interface SatorraBentlerDiffResult {
  deltaDf: number;
  cd: number;
  deltaChi2Sb: number;
  naiveDiff: number;
}

export function computeSatorraBentlerDiff(
  chi2Restricted: number,
  dfRestricted: number,
  cRestricted: number,
  chi2Free: number,
  dfFree: number,
  cFree: number,
  inputsAreScaled = true,
): SatorraBentlerDiffResult | null {
  if (
    !Number.isFinite(chi2Restricted) ||
    !Number.isFinite(dfRestricted) ||
    !Number.isFinite(cRestricted) ||
    !Number.isFinite(chi2Free) ||
    !Number.isFinite(dfFree) ||
    !Number.isFinite(cFree) ||
    dfRestricted <= dfFree ||
    cRestricted <= 0 ||
    cFree <= 0 ||
    chi2Restricted < 0 ||
    chi2Free < 0
  ) {
    return null;
  }
  const deltaDf = dfRestricted - dfFree;
  const cd = (dfRestricted * cRestricted - dfFree * cFree) / deltaDf;
  if (!Number.isFinite(cd) || Math.abs(cd) < 1e-9) return null;
  const t0Ml = inputsAreScaled ? chi2Restricted * cRestricted : chi2Restricted;
  const t1Ml = inputsAreScaled ? chi2Free * cFree : chi2Free;
  return {
    deltaDf,
    cd,
    deltaChi2Sb: (t0Ml - t1Ml) / cd,
    naiveDiff: chi2Restricted - chi2Free,
  };
}

export function computeWilsonHilfertyZstd(mnsq: number, q: number): number {
  if (!Number.isFinite(mnsq) || !Number.isFinite(q) || mnsq <= 0 || q <= 0) {
    return Number.NaN;
  }
  return (Math.cbrt(mnsq) - 1) * (3 / q) + q / 3;
}

export function checkMnsqZstdCoherence(
  mnsq: number,
  zstd: number,
  mnsqHalf = 0.005,
  zstdHalf = 0.05,
): { coherent: boolean; direction?: "high_mnsq_neg_zstd" | "low_mnsq_pos_zstd" } {
  if (!Number.isFinite(mnsq) || !Number.isFinite(zstd) || mnsq <= 0) {
    return { coherent: true };
  }
  if (mnsq - mnsqHalf > 1.05 && zstd + zstdHalf < -0.25) {
    return { coherent: false, direction: "high_mnsq_neg_zstd" };
  }
  const mnsqUpper = mnsq + mnsqHalf;
  if (mnsqUpper < 0.95) {
    const a = 1 - Math.cbrt(mnsqUpper);
    const maxPlausibleZ = Math.max(0.65, 0.55 - 2.0 * a);
    if (zstd - zstdHalf > maxPlausibleZ) {
      return { coherent: false, direction: "low_mnsq_pos_zstd" };
    }
  }
  return { coherent: true };
}

export function computeConsistencyKappa(pc: number, pe: number): number {
  if (
    !Number.isFinite(pc) ||
    !Number.isFinite(pe) ||
    pc < 0 ||
    pc > 1 ||
    pe < 0 ||
    pe >= 1
  ) {
    return Number.NaN;
  }
  return (pc - pe) / (1 - pe);
}

function extractBinaryProfile(raw: string): string | null {
  const cleaned = raw.trim().replace(/^[[({]\s*/, "").replace(/\s*[\])}]$/, "").trim();
  if (/^[01]{2,6}$/.test(cleaned)) return cleaned;
  const spaced = cleaned.match(/^([01](?:[\s,;]+[01]){1,5})$/);
  if (spaced?.[1]) {
    const bits = spaced[1].replace(/[\s,;]+/g, "");
    if (bits.length >= 2 && bits.length <= 6) return bits;
  }
  const prefixM = cleaned.match(/^(?:profile|class|pattern|α|alpha)?\s*\(?([01]{2,6})\)?$/i);
  if (prefixM?.[1]) return prefixM[1];
  return null;
}

export function scanCdmDinaBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:dina|dino|g-?dina|gdina|lcdm|cdm|cognitive\s+diagnos(?:is|tic)\s+model|diagnostic\s+classification\s+model|q-?matrix|attribute\s+mastery)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const docHasUnconstrainedCdm =
    /\b(?:CDM\s+package|CDM::(?:din|gdina)|GDINA\s+package|GDINA::|din\s*\(|unconstrained\s+(?:EM|estimation|DINA|DINO|CDM)|mon(?:o|otonicity)?\.?constraint\s*=\s*FALSE|without\s+monotonicity\s+constraint)\b/i.test(
      norm,
    );

  const lines = norm.split(/\r?\n/);
  const profileTables: Array<{
    lineIdx: number;
    k: number;
    profiles: Array<{ bits: string; prob: number; raw: string; halfUlp: number }>;
    isPct: boolean;
  }> = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;
    const cleanHdr = hdr.map((h) => cleanHeader(h));
    const tblCtx = lines.slice(Math.max(0, i - 5), i + 1).join(" ");
    const hasLogitCue =
      /\b(?:logit|log-?odds|intercept|main\s+effect|interaction\s+effect|λ\s*_?\s*0|δ\s*_?\s*0|β\s*_?\s*0|gelman[-–—\s]*rubin|r\s*\^|r[- ]?hat|psrf|convergence\s+diag|effective\s+sample|mcse|bias|rmse|recovery)\b/i.test(
        tblCtx + " " + cleanHdr.join(" "),
      );

    const gCol = cleanHdr.findIndex((h) =>
      /^(?:g|g\s*_?\s*[ij]|guess(?:ing)?(?:\s*(?:param(?:eter)?|prob(?:ability)?|rate))?|p\s*\(\s*0\s*\)|p\s*\(\s*1\s*\|\s*0\s*\))(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const sCol = cleanHdr.findIndex((h) =>
      /^(?:s|s\s*_?\s*[ij]|slip(?:ping)?(?:\s*(?:param(?:eter)?|prob(?:ability)?|rate))?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const oneMinusSCol = cleanHdr.findIndex((h) =>
      /^(?:1\s*[-−–]\s*s(?:\s*_?\s*[ij])?|p\s*\(\s*1\s*\)|p\s*\(\s*1\s*\|\s*1\s*\))(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const idiCol = cleanHdr.findIndex((h) =>
      /^(?:idi|1\s*[-−–]\s*s\s*[-−–]\s*g|1\s*[-−–]\s*g\s*[-−–]\s*s|item\s+discrimination(?:\s+index)?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );

    const isCdmParamTable =
      !hasLogitCue &&
      ((gCol !== -1 && sCol !== -1) ||
        (gCol !== -1 && oneMinusSCol !== -1 && idiCol !== -1) ||
        (gCol !== -1 && /guess/i.test(cleanHdr[gCol] ?? "")) ||
        (sCol !== -1 && /slip/i.test(cleanHdr[sCol] ?? "")));

    if (isCdmParamTable) {
      const ackMonoViolation =
        docHasUnconstrainedCdm ||
        /\b(?:violat(?:ed|es|ing|ion)\s+monotonicity|negative\s+discrimination|poor(?:ly)?\s+discriminat|misfit(?:ting)?\s+item|reverse[- ]?coded|extreme\s+item\s+parameter|larger?\s+guessing\s+parameter|small\s+sample\s+size)\b/i.test(
          lines.slice(Math.max(0, i - 6), Math.min(lines.length, i + 40)).join(" "),
        );
      const hasFitCol = cleanHdr.some((h) => /\b(?:rmsea|s[- ]?x2|item\s+fit)\b/i.test(h));

      for (let r = i + 1; r < Math.min(lines.length, i + 120); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
        if (cells.length < 2) continue;
        const rowLabel = cells[0] || `Row ${r - i}`;
        if (/^(?:mean|average|sd|s\.?d\.?|min|max|median|total|summary|se|s\.?e\.?)$/i.test(rowLabel)) {
          continue;
        }
        const gNum = gCol !== -1 ? parseLeadingNum(cells[gCol] ?? "") : null;
        const sNum = sCol !== -1 ? parseLeadingNum(cells[sCol] ?? "") : null;
        const p1Num = oneMinusSCol !== -1 ? parseLeadingNum(cells[oneMinusSCol] ?? "") : null;
        const idiNum = idiCol !== -1 ? parseLeadingNum(cells[idiCol] ?? "") : null;

        if (gNum) {
          const gp = toUnitProb(gNum);
          if (gp.val < -0.005 || gp.val > 1.005) {
            const key = `cdm-g-oob:${i}:${rowLabel}:${gNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-cdm-g-${findings.length + 1}`,
                detector: "psych_cdm_dina_bounds",
                label: `Impossible CDM guessing probability g_j outside [0, 1] (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `g = ${gNum.raw}${gNum.isPercent ? "%" : ""}`,
                computed: "0 ≤ g_j ≤ 1 always (item guessing probability)",
                explanation: `In DINA/DINO/G-DINA cognitive diagnosis models, the guessing parameter g_j = P(X_ij = 1 | η_ij = 0) is a probability bounded in [0, 1]; reported ${gNum.raw} is impossible.`,
                assumption: "Applies to probability-scale CDM guessing parameters (not logit/log-odds intercepts).",
              });
            }
          }
        }

        if (sNum) {
          const sp = toUnitProb(sNum);
          if (sp.val < -0.005 || sp.val > 1.005) {
            const key = `cdm-s-oob:${i}:${rowLabel}:${sNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-cdm-s-${findings.length + 1}`,
                detector: "psych_cdm_dina_bounds",
                label: `Impossible CDM slip probability s_j outside [0, 1] (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `s = ${sNum.raw}${sNum.isPercent ? "%" : ""}`,
                computed: "0 ≤ s_j ≤ 1 always (item slipping probability)",
                explanation: `In DINA/DINO/G-DINA cognitive diagnosis models, the slipping parameter s_j = P(X_ij = 0 | η_ij = 1) is a probability bounded in [0, 1]; reported ${sNum.raw} is impossible.`,
                assumption: "Applies to probability-scale CDM slip parameters (not logit/log-odds parameters).",
              });
            }
          }
        }

        if (gNum && sNum) {
          const gp = toUnitProb(gNum);
          const sp = toUnitProb(sNum);
          if (gp.val >= 0 && gp.val <= 1 && sp.val >= 0 && sp.val <= 1) {
            const allowUnconstrainedOvershoot =
              ackMonoViolation || (idiCol === -1 && (hasFitCol || gp.val + sp.val <= 1.35));
            if (!allowUnconstrainedOvershoot && gp.val + sp.val - (gp.halfUlp + sp.halfUlp) > 1.02) {
              const key = `cdm-mono:${i}:${rowLabel}:${gNum.raw}:${sNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-cdm-mono-${findings.length + 1}`,
                  detector: "psych_cdm_dina_bounds",
                  label: `CDM monotonicity violation: g_j + s_j > 1 (${rowLabel})`,
                  severity: "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `g = ${gNum.raw}, s = ${sNum.raw} (g + s = ${(gp.val + sp.val).toFixed(3)})`,
                  computed: `1 − s = ${(1 - sp.val).toFixed(3)} < g = ${gp.val.toFixed(3)} (requires 1 − s > g, i.e., g + s < 1)`,
                  explanation: `DINA/DINO identifiability requires 1 − s_j > g_j (equivalently g_j + s_j < 1), so masters outperform non-masters. Here g + s = ${(gp.val + sp.val).toFixed(3)} > 1 yields negative item discrimination IDI = ${(1 - sp.val - gp.val).toFixed(3)}.`,
                  assumption: "Applies to identified DINA/DINO probability-scale guessing and slip parameters.",
                });
              }
            }

            if (idiNum) {
              const idip = toUnitProb(idiNum);
              const expIdi = computeDinaIdi(gp.val, sp.val);
              const lo = 1 - (sp.val + sp.halfUlp) - (gp.val + gp.halfUlp);
              const hi = 1 - Math.max(0, sp.val - sp.halfUlp) - Math.max(0, gp.val - gp.halfUlp);
              if (idip.val + idip.halfUlp < lo - 0.02 || idip.val - idip.halfUlp > hi + 0.02) {
                const key = `cdm-idi:${i}:${rowLabel}:${gNum.raw}:${sNum.raw}:${idiNum.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `psych-cdm-idi-${findings.length + 1}`,
                    detector: "psych_cdm_dina_bounds",
                    label: `CDM item discrimination IDI contradicts 1 − s_j − g_j (${rowLabel})`,
                    severity: Math.abs(idip.val - expIdi) > 0.08 ? "CRITICAL" : "HIGH",
                    excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                    reported: `g = ${gNum.raw}, s = ${sNum.raw}, IDI = ${idiNum.raw}`,
                    computed: `IDI = 1 − s − g = ${expIdi.toFixed(3)}`,
                    explanation: `By definition, the CDM item discrimination index IDI = (1 − s_j) − g_j = 1 − ${sp.val.toFixed(3)} − ${gp.val.toFixed(3)} = ${expIdi.toFixed(3)}, contradicting printed ${idiNum.raw}.`,
                    assumption: "Applies when g, s, and IDI = 1 − s − g are co-reported for the same DINA/DINO item.",
                  });
                }
              }
            }
          }
        } else if (gNum && p1Num && idiNum) {
          const gp = toUnitProb(gNum);
          const p1p = toUnitProb(p1Num);
          const idip = toUnitProb(idiNum);
          if (gp.val >= 0 && gp.val <= 1 && p1p.val >= 0 && p1p.val <= 1) {
            const expIdi = p1p.val - gp.val;
            const lo = p1p.val - p1p.halfUlp - (gp.val + gp.halfUlp);
            const hi = p1p.val + p1p.halfUlp - Math.max(0, gp.val - gp.halfUlp);
            if (idip.val + idip.halfUlp < lo - 0.02 || idip.val - idip.halfUlp > hi + 0.02) {
              const key = `cdm-idi-p1:${i}:${rowLabel}:${gNum.raw}:${p1Num.raw}:${idiNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-cdm-idi-${findings.length + 1}`,
                  detector: "psych_cdm_dina_bounds",
                  label: `CDM item discrimination IDI contradicts P(1|1) − P(1|0) (${rowLabel})`,
                  severity: Math.abs(idip.val - expIdi) > 0.08 ? "CRITICAL" : "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `P(1|0) = ${gNum.raw}, P(1|1) = ${p1Num.raw}, IDI = ${idiNum.raw}`,
                  computed: `IDI = P(1|1) − P(1|0) = ${expIdi.toFixed(3)}`,
                  explanation: `Item discrimination IDI = P(1|1) − P(1|0) = ${expIdi.toFixed(3)}, contradicting reported ${idiNum.raw}.`,
                  assumption: "Applies when P(1|0), P(1|1), and IDI are co-reported for the same CDM item.",
                });
              }
            }
          }
        }
      }
    }

    const probCol = cleanHdr.findIndex((h) =>
      /^(?:π|pi|p\s*\(\s*α\s*\)|prob(?:ability)?|class\s+prob(?:ability)?|profile\s+prob(?:ability)?|prevalence|proportion|%|percentage|mixing\s+proportion)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const profCol = cleanHdr.findIndex((h) =>
      /^(?:profile|pattern|attribute\s+(?:profile|pattern)|latent\s+class|class|α|alpha|mastery\s+(?:profile|pattern))(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    if (probCol !== -1) {
      const scanProfCol = profCol !== -1 ? profCol : 0;
      if (scanProfCol !== probCol) {
        const rowsFound: Array<{ bits: string; prob: number; raw: string; halfUlp: number; isPct: boolean; line: string }> = [];
        const bitSet = new Set<string>();
        let kLen: number | null = null;
        let isPctTable = /%/.test(cleanHdr[probCol] ?? "");
        for (let r = i + 1; r < Math.min(lines.length, i + 80); r++) {
          const rl = lines[r] ?? "";
          if (!rl.includes("\t")) break;
          const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
          const bits = extractBinaryProfile(cells[scanProfCol] ?? "");
          const pNum = parseLeadingNum(cells[probCol] ?? "");
          if (!bits || !pNum) continue;
          if (kLen === null) kLen = bits.length;
          if (bits.length !== kLen) continue;
          if (bitSet.has(bits)) continue;
          bitSet.add(bits);
          if (pNum.isPercent) isPctTable = true;
          rowsFound.push({
            bits,
            prob: pNum.val,
            raw: pNum.raw,
            halfUlp: pNum.halfUlp,
            isPct: pNum.isPercent,
            line: rl,
          });
        }
        if (kLen !== null && rowsFound.length === 1 << kLen) {
          const anyGt1 = rowsFound.some((x) => x.prob > 1.005);
          const pctMode = isPctTable || anyGt1;
          const normalized = rowsFound.map((x) => ({
            bits: x.bits,
            prob: pctMode ? x.prob / 100 : x.prob,
            raw: x.raw,
            halfUlp: pctMode ? x.halfUlp / 100 : x.halfUlp,
          }));
          const sum = normalized.reduce((s, x) => s + x.prob, 0);
          const sumHalf = normalized.reduce((s, x) => s + x.halfUlp, 0);
          const tol = sumHalf + 0.025;
          if (Math.abs(sum - 1) > tol) {
            const key = `cdm-prof-sum:${i}:${kLen}:${sum.toFixed(4)}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-cdm-profsum-${findings.length + 1}`,
                detector: "psych_cdm_dina_bounds",
                label: `CDM 2^${kLen} attribute-profile probabilities sum to ${pctMode ? `${(sum * 100).toFixed(2)}%` : sum.toFixed(4)} instead of ${pctMode ? "100%" : "1.00"}`,
                severity: Math.abs(sum - 1) > 0.08 ? "CRITICAL" : "HIGH",
                excerpt: rowsFound
                  .slice(0, 4)
                  .map((x) => `${x.bits}: ${x.raw}`)
                  .join("; ")
                  .slice(0, 180),
                reported: `Σ_{α∈{0,1}^${kLen}} π_α = ${pctMode ? `${(sum * 100).toFixed(2)}%` : sum.toFixed(4)} across all ${rowsFound.length} profiles`,
                computed: pctMode ? "Must sum to 100.0%" : "Must sum to 1.000",
                explanation: `All ${rowsFound.length} (= 2^${kLen}) mutually exclusive binary attribute-mastery profiles partition the population and must sum to 1.00 (100%); reported values sum to ${pctMode ? `${(sum * 100).toFixed(2)}%` : sum.toFixed(4)} (discrepancy ${pctMode ? `${((sum - 1) * 100).toFixed(2)}%` : (sum - 1).toFixed(4)}, exceeding rounding slack ${pctMode ? `${(sumHalf * 100).toFixed(2)}%` : sumHalf.toFixed(4)}).`,
                assumption: "Applies when all 2^K binary mastery profiles for a single sample are tabulated.",
              });
            }
          }
          profileTables.push({
            lineIdx: i,
            k: kLen,
            profiles: normalized,
            isPct: pctMode,
          });
        }
      }
    }
  }

  if (profileTables.length === 1) {
    const pt = profileTables[0];
    if (pt) {
      const marginals = computeCdmMarginalPrevalence(pt.profiles);
      const sumHalf = pt.profiles.reduce((s, x) => s + x.halfUlp, 0);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? "";
        if (!line.includes("\t")) continue;
        if (Math.abs(i - pt.lineIdx) < 3) continue;
        const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
        if (hdr.length < 2) continue;
        const cleanHdr = hdr.map((h) => cleanHeader(h));
        const attrCol = cleanHdr.findIndex((h) => /^(?:attribute|skill|α|alpha|domain)$/i.test(h));
        const prevCol = cleanHdr.findIndex((h) =>
          /^(?:mastery\s*(?:prob(?:ability)?|rate|prevalence|proportion|%)|marginal\s*(?:prob(?:ability)?|mastery|prevalence)|prevalence|proportion\s*of\s*masters)(?:\s*\([^)]*\))?$/i.test(
            h,
          ),
        );
        if (attrCol === -1 || prevCol === -1 || attrCol === prevCol) continue;
        const tblCtx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
        if (/\b(?:group\s*[12]|male|female|boys|girls|simulation|true\s+value|estimated\s+vs)\b/i.test(tblCtx)) {
          continue;
        }
        const matchedAttrs: Array<{ idx: number; val: number; halfUlp: number; raw: string; line: string }> = [];
        for (let r = i + 1; r < Math.min(lines.length, i + 20); r++) {
          const rl = lines[r] ?? "";
          if (!rl.includes("\t")) break;
          const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
          const aLbl = cells[attrCol] ?? "";
          const am = aLbl.match(/^(?:a|α|alpha|attribute|skill)\s*_?\s*(\d+)\b/i);
          if (!am?.[1]) continue;
          const idxNum = Number(am[1]);
          if (idxNum < 1 || idxNum > pt.k) continue;
          const pNum = parseLeadingNum(cells[prevCol] ?? "");
          if (!pNum) continue;
          const isPct = pNum.isPercent || /%/.test(cleanHdr[prevCol] ?? "") || pNum.val > 1.005;
          matchedAttrs.push({
            idx: idxNum,
            val: isPct ? pNum.val / 100 : pNum.val,
            halfUlp: isPct ? pNum.halfUlp / 100 : pNum.halfUlp,
            raw: pNum.raw + (isPct && !pNum.isPercent ? "%" : pNum.isPercent ? "%" : ""),
            line: rl,
          });
        }
        if (matchedAttrs.length === pt.k) {
          const allDistinct = new Set(matchedAttrs.map((a) => a.idx)).size === pt.k;
          if (allDistinct) {
            for (const a of matchedAttrs) {
              const expM = marginals[a.idx - 1];
              if (expM === undefined) continue;
              const tol = a.halfUlp + sumHalf + 0.03;
              if (Math.abs(a.val - expM) > tol) {
                const key = `cdm-marg:${i}:${a.idx}:${a.raw}:${expM.toFixed(3)}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `psych-cdm-marg-${findings.length + 1}`,
                    detector: "psych_cdm_dina_bounds",
                    label: `CDM marginal mastery prevalence for A${a.idx} contradicts profile sum`,
                    severity: Math.abs(a.val - expM) > 0.08 ? "CRITICAL" : "HIGH",
                    excerpt: a.line.replace(/\s+/g, " ").trim().slice(0, 180),
                    reported: `Marginal mastery A${a.idx} = ${a.raw}`,
                    computed: `Σ_{α: α_${a.idx}=1} π_α = ${expM.toFixed(4)}`,
                    explanation: `Summing the ${pt.profiles.length / 2} latent profile probabilities where attribute A${a.idx} = 1 gives ${expM.toFixed(4)}, contradicting reported marginal mastery ${a.raw}.`,
                    assumption: "Applies when the marginal attribute table and 2^K profile table describe the same CDM solution and sample.",
                  });
                }
              }
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanRiclpmWithinBetween(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:ri-?clpm|random[- ]intercept\s+cross[- ]lagged|dsem|dynamic\s+structural\s+equation|experience\s+sampling|ecological\s+momentary|within[- ]person|between[- ]person|multilevel)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;
    const cleanHdr = hdr.map((h) => cleanHeader(h));
    const tblCtx = lines.slice(Math.max(0, i - 5), i + 1).join(" ");
    const isThreeLevel =
      /\b(?:three[- ]?level|3[- ]?level|level\s*3|day[- ]?level\s+and\s+moment|beep[- ]?level|school[- ]?level)\b/i.test(
        tblCtx + " " + cleanHdr.join(" "),
      );
    const isNonLinear =
      /\b(?:logistic|logit|binary|bernoulli|poisson|negative\s+binomial|ordinal|probit|multinomial)\b/i.test(
        tblCtx,
      );
    const isConditional =
      /\b(?:conditional|residual\s+icc|after\s+controlling|adjusted\s+model|with\s+covariates)\b/i.test(
        tblCtx,
      );

    const varBCol = cleanHdr.findIndex((h) =>
      /^(?:between(?:[- ]?person|[- ]?level|[- ]?subject)?\s*var(?:iance)?|var(?:iance)?\s*(?:between|b|_?b)|τ\s*[2²]|tau\s*[2²]|random\s+intercept\s+var(?:iance)?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const varWCol = cleanHdr.findIndex((h) =>
      /^(?:within(?:[- ]?person|[- ]?level|[- ]?subject)?\s*var(?:iance)?|var(?:iance)?\s*(?:within|w|_?w)|σ\s*[2²]|sigma\s*[2²]|residual\s+var(?:iance)?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const varTotCol = cleanHdr.findIndex((h) =>
      /^(?:total\s*var(?:iance)?|var(?:iance)?\s*(?:total|tot|_?t)|overall\s*var(?:iance)?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const plainIccCol = cleanHdr.findIndex((h) => /^icc(?:\s*\(\s*%\s*\))?$/i.test(h));
    const hasIcc1Col = cleanHdr.some((h) => /^icc\s*\(\s*1\s*\)$/i.test(h));

    if (
      !isThreeLevel &&
      ((varBCol !== -1 && varWCol !== -1 && varTotCol !== -1) ||
        (varBCol !== -1 && varTotCol !== -1 && plainIccCol !== -1) ||
        (varBCol !== -1 && varWCol !== -1 && plainIccCol !== -1 && !hasIcc1Col && !isNonLinear && !isConditional))
    ) {
      for (let r = i + 1; r < Math.min(lines.length, i + 100); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
        const rowLabel = cells[0] || `Row ${r - i}`;
        const vB = varBCol !== -1 ? parseLeadingNum(cells[varBCol] ?? "") : null;
        const vW = varWCol !== -1 ? parseLeadingNum(cells[varWCol] ?? "") : null;
        const vT = varTotCol !== -1 ? parseLeadingNum(cells[varTotCol] ?? "") : null;
        const icc = plainIccCol !== -1 ? parseLeadingNum(cells[plainIccCol] ?? "") : null;

        if (vB && vW && vT && vB.val >= 0 && vW.val >= 0 && vT.val > 0) {
          const sum = vB.val + vW.val;
          const sumHalf = vB.halfUlp + vW.halfUlp;
          const tol = sumHalf + vT.halfUlp + Math.max(0.02, 0.025 * vT.val);
          if (Math.abs(sum - vT.val) > tol) {
            const key = `riclpm-vsum:${i}:${rowLabel}:${vB.raw}:${vW.raw}:${vT.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-riclpm-vsum-${findings.length + 1}`,
                detector: "psych_riclpm_within_between",
                label: `Within + Between variance contradicts Total variance (${rowLabel})`,
                severity: Math.abs(sum - vT.val) / vT.val > 0.1 ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Var_B = ${vB.raw}, Var_W = ${vW.raw}, Var_Total = ${vT.raw}`,
                computed: `Var_B + Var_W = ${sum.toFixed(3)}`,
                explanation: `In a two-level variance decomposition, Var_Total = Var_Between + Var_Within = ${vB.raw} + ${vW.raw} = ${sum.toFixed(3)}, contradicting reported Var_Total = ${vT.raw}.`,
                assumption: "Applies to two-level orthogonal between-person and within-person variance decomposition.",
              });
            }
          }
        }

        if (vB && vT && icc && vB.val >= 0 && vT.val > 0) {
          const iccUnit = toUnitProb(icc);
          const isPct = iccUnit.isPct || /%/.test(cleanHdr[plainIccCol] ?? "");
          const iccV = isPct && !iccUnit.isPct && icc.val > 1 ? icc.val / 100 : iccUnit.val;
          const iccH = isPct && !iccUnit.isPct && icc.val > 1 ? icc.halfUlp / 100 : iccUnit.halfUlp;
          if (iccV >= 0 && iccV <= 1) {
            const expIcc = vB.val / vT.val;
            const lo = Math.max(0, vB.val - vB.halfUlp) / (vT.val + vT.halfUlp);
            const hi = (vB.val + vB.halfUlp) / Math.max(1e-6, vT.val - vT.halfUlp);
            if (iccV + iccH < lo - 0.025 || iccV - iccH > hi + 0.025) {
              const key = `riclpm-icctot:${i}:${rowLabel}:${vB.raw}:${vT.raw}:${icc.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-riclpm-icc-${findings.length + 1}`,
                  detector: "psych_riclpm_within_between",
                  label: `ICC contradicts Var_Between / Var_Total (${rowLabel})`,
                  severity: Math.abs(iccV - expIcc) > 0.08 ? "CRITICAL" : "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `Var_B = ${vB.raw}, Var_Total = ${vT.raw}, ICC = ${icc.raw}`,
                  computed: `ICC = Var_B / Var_Total = ${expIcc.toFixed(3)}`,
                  explanation: `Dividing between-person variance (${vB.raw}) by total variance (${vT.raw}) gives ICC = ${expIcc.toFixed(3)}, contradicting reported ICC = ${icc.raw}.`,
                  assumption: "Applies to two-level variance decomposition where ICC = Var_B / Var_Total.",
                });
              }
            }
          }
        } else if (vB && vW && icc && !hasIcc1Col && !isNonLinear && !isConditional && vB.val >= 0 && vW.val > 0) {
          const iccUnit = toUnitProb(icc);
          const isPct = iccUnit.isPct || /%/.test(cleanHdr[plainIccCol] ?? "");
          const iccV = isPct && !iccUnit.isPct && icc.val > 1 ? icc.val / 100 : iccUnit.val;
          const iccH = isPct && !iccUnit.isPct && icc.val > 1 ? icc.halfUlp / 100 : iccUnit.halfUlp;
          if (iccV >= 0 && iccV <= 1) {
            const expIcc = computeIccFromVariances(vB.val, vW.val);
            const lo =
              Math.max(0, vB.val - vB.halfUlp) /
              (Math.max(0, vB.val - vB.halfUlp) + vW.val + vW.halfUlp);
            const hi =
              (vB.val + vB.halfUlp) /
              (vB.val + vB.halfUlp + Math.max(1e-6, vW.val - vW.halfUlp));
            if (iccV + iccH < lo - 0.03 || iccV - iccH > hi + 0.03) {
              const key = `riclpm-iccbw:${i}:${rowLabel}:${vB.raw}:${vW.raw}:${icc.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-riclpm-icc-${findings.length + 1}`,
                  detector: "psych_riclpm_within_between",
                  label: `Within/between variances contradict reported ICC (${rowLabel})`,
                  severity: Math.abs(iccV - expIcc) > 0.08 ? "CRITICAL" : "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `Var_B = ${vB.raw}, Var_W = ${vW.raw}, ICC = ${icc.raw}`,
                  computed: `ICC = Var_B / (Var_B + Var_W) = ${expIcc.toFixed(3)}`,
                  explanation: `From between-person variance (${vB.raw}) and within-person variance (${vW.raw}), ICC = Var_B / (Var_B + Var_W) = ${expIcc.toFixed(3)}, contradicting reported ICC = ${icc.raw}.`,
                  assumption: "Applies to unconditional two-level continuous random-intercept variance components.",
                });
              }
            }
          }
        }
      }
    }

    const rBCol = cleanHdr.findIndex((h) =>
      /^(?:r\s*_?\s*b(?:etween)?|between(?:[- ]?person|[- ]?level)?\s*r|between(?:[- ]?person|[- ]?level)?\s*corr(?:elation)?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const rWCol = cleanHdr.findIndex((h) =>
      /^(?:r\s*_?\s*w(?:ithin)?|within(?:[- ]?person|[- ]?level)?\s*r|within(?:[- ]?person|[- ]?level)?\s*corr(?:elation)?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const rTotCol = cleanHdr.findIndex((h) =>
      /^(?:r\s*_?\s*t(?:otal)?|total\s*r|overall\s*r|total\s*corr(?:elation)?|overall\s*corr(?:elation)?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const iccXCol = cleanHdr.findIndex((h) => /^icc\s*_?\s*[x1]$/i.test(h));
    const iccYCol = cleanHdr.findIndex((h) => /^icc\s*_?\s*[y2]$/i.test(h));

    if (rBCol !== -1 && rWCol !== -1 && rTotCol !== -1 && !isThreeLevel) {
      for (let r = i + 1; r < Math.min(lines.length, i + 100); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
        const rowLabel = cells[0] || `Row ${r - i}`;
        const rB = parseLeadingNum(cells[rBCol] ?? "");
        const rW = parseLeadingNum(cells[rWCol] ?? "");
        const rT = parseLeadingNum(cells[rTotCol] ?? "");
        if (!rB || !rW || !rT) continue;
        if (Math.abs(rB.val) > 1.005 || Math.abs(rW.val) > 1.005 || Math.abs(rT.val) > 1.005) {
          continue;
        }
        const iccX = iccXCol !== -1 ? parseLeadingNum(cells[iccXCol] ?? "") : null;
        const iccY = iccYCol !== -1 ? parseLeadingNum(cells[iccYCol] ?? "") : null;

        if (
          iccX &&
          iccY &&
          iccX.val >= 0 &&
          iccX.val <= 1 &&
          iccY.val >= 0 &&
          iccY.val <= 1
        ) {
          let lo = Infinity;
          let hi = -Infinity;
          for (const sb of [-1, 1]) {
            const vb = Math.max(-1, Math.min(1, rB.val + sb * rB.halfUlp));
            for (const sw of [-1, 1]) {
              const vw = Math.max(-1, Math.min(1, rW.val + sw * rW.halfUlp));
              for (const sx of [-1, 1]) {
                const vx = Math.max(0, Math.min(1, iccX.val + sx * iccX.halfUlp));
                for (const sy of [-1, 1]) {
                  const vy = Math.max(0, Math.min(1, iccY.val + sy * iccY.halfUlp));
                  const rt = computeMultilevelTotalCorr(vb, vw, vx, vy);
                  if (rt < lo) lo = rt;
                  if (rt > hi) hi = rt;
                }
              }
            }
          }
          const exact = computeMultilevelTotalCorr(rB.val, rW.val, iccX.val, iccY.val);
          if (rT.val + rT.halfUlp < lo - 0.04 || rT.val - rT.halfUlp > hi + 0.04) {
            const key = `riclpm-rtot-exact:${i}:${rowLabel}:${rB.raw}:${rW.raw}:${rT.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-riclpm-rtot-${findings.length + 1}`,
                detector: "psych_riclpm_within_between",
                label: `Multilevel total correlation r_total contradicts ICC-weighted decomposition (${rowLabel})`,
                severity: Math.abs(rT.val - exact) > 0.12 ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `r_B = ${rB.raw}, r_W = ${rW.raw}, ICC_X = ${iccX.raw}, ICC_Y = ${iccY.raw}, r_total = ${rT.raw}`,
                computed: `r_total = √(ICC_X·ICC_Y)·r_B + √((1−ICC_X)(1−ICC_Y))·r_W = ${exact.toFixed(3)}`,
                explanation: `By the exact Pedhazur / Snijders–Bosker multilevel correlation identity, r_total = √(${iccX.raw}·${iccY.raw})·(${rB.raw}) + √(${(1 - iccX.val).toFixed(2)}·${(1 - iccY.val).toFixed(2)})·(${rW.raw}) = ${exact.toFixed(3)}, contradicting reported r_total = ${rT.raw}.`,
                assumption: "Applies to two-level continuous variables on the same sample.",
              });
            }
          }
        } else {
          const minBound = Math.min(0, rB.val - rB.halfUlp, rW.val - rW.halfUlp);
          const maxBound = Math.max(0, rB.val + rB.halfUlp, rW.val + rW.halfUlp);
          if (rT.val + rT.halfUlp < minBound - 0.05 || rT.val - rT.halfUlp > maxBound + 0.05) {
            const key = `riclpm-rtot-conv:${i}:${rowLabel}:${rB.raw}:${rW.raw}:${rT.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-riclpm-rtot-${findings.length + 1}`,
                detector: "psych_riclpm_within_between",
                label: `Impossible multilevel total correlation outside convex envelope of {0, r_B, r_W} (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `r_B = ${rB.raw}, r_W = ${rW.raw}, r_total = ${rT.raw}`,
                computed: `r_total must lie in [${minBound.toFixed(3)}, ${maxBound.toFixed(3)}] for all ICC_X, ICC_Y ∈ [0, 1]`,
                explanation: `Since √(ICC_X·ICC_Y) + √((1−ICC_X)(1−ICC_Y)) ≤ 1 by Cauchy–Schwarz, r_total is a convex combination of {0, r_B, r_W} and cannot lie outside [${minBound.toFixed(3)}, ${maxBound.toFixed(3)}]; reported r_total = ${rT.raw}.`,
                assumption: "Applies to two-level total, between-person, and within-person Pearson correlations on the same sample.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanMokkenHijReplay(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:mokken|loevinger|invariant\s+item\s+ordering|\bii[o0]\b|scalability\s+coef)/i.test(norm)
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  const htProseRe =
    /\bH\s*(?:\^?\s*T|_T)\s*(?:=|was|of)\s*([−–—-]?\s*\d+(?:\.\d+)?)\b/g;
  for (const m of norm.matchAll(htProseRe)) {
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 180), Math.min(norm.length, idx + m[0].length + 180));
    if (!/\b(?:mokken|invariant\s+item\s+ordering|\biio\b|ligtvoet|sijtsma|scalability|loevinger)\b/i.test(ctx)) {
      continue;
    }
    const num = parseNum(m[1] ?? "");
    if (!num || num.isPercent) continue;
    if (num.val > 1.005) {
      const key = `mok-ht-prose:${num.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-mok-ht-${findings.length + 1}`,
          detector: "psych_mokken_hij_replay",
          label: `Impossible Mokken invariant item ordering coefficient H^T > 1`,
          severity: "CRITICAL",
          excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 180),
          reported: `H^T = ${num.raw}`,
          computed: "H^T ≤ 1.00 always (Ligtvoet–Sijtsma IIO upper bound)",
          explanation: `In Mokken Scale Analysis, the Invariant Item Ordering coefficient H^T = 1 − F_obs / F_exp has a strict mathematical ceiling of 1.00; reported H^T = ${num.raw} is impossible.`,
          assumption: "Applies to Mokken Invariant Item Ordering coefficient H^T (Ligtvoet et al., 2010).",
        });
      }
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;
    const cleanHdr = hdr.map((h) => cleanHeader(h));
    const tblCtx = lines.slice(Math.max(0, i - 5), i + 1).join(" ");

    const htCol = cleanHdr.findIndex((h) => /^(?:h\s*\^?\s*t|h\s*_\s*t|iio\s*h\s*t)$/i.test(h));
    if (
      htCol !== -1 &&
      /\b(?:mokken|invariant\s+item\s+ordering|\biio\b|ligtvoet|sijtsma|scalability|loevinger)\b/i.test(
        tblCtx,
      )
    ) {
      for (let r = i + 1; r < Math.min(lines.length, i + 60); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
        const num = parseLeadingNum(cells[htCol] ?? "");
        if (!num || num.isPercent) continue;
        if (num.val > 1.005) {
          const rowLabel = cells[0] || `Row ${r - i}`;
          const key = `mok-ht-tbl:${i}:${rowLabel}:${num.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-mok-ht-${findings.length + 1}`,
              detector: "psych_mokken_hij_replay",
              label: `Impossible Mokken H^T > 1 (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `H^T = ${num.raw}`,
              computed: "H^T ≤ 1.00 always",
              explanation: `Mokken Invariant Item Ordering coefficient H^T cannot exceed 1.00; reported ${num.raw}.`,
              assumption: "Applies to Mokken IIO coefficient H^T.",
            });
          }
        }
      }
    }

    const hasDecimalInHdr = cleanHdr.some((h) => /\d\.\d/.test(h));
    const prevLineIsNumericRow =
      i > 0 &&
      (lines[i - 1] ?? "").includes("\t") &&
      (lines[i - 1] ?? "")
        .split("\t")
        .filter((c) => /\d\.\d/.test(c)).length >= 2;
    const isHijContext =
      !hasDecimalInHdr &&
      !prevLineIsNumericRow &&
      /\b(?:h\s*_?\s*ij|pairwise\s+scalability|item[- ]?pair\s+scalability|scalability\s+matrix|mokken\s+matrix)\b/i.test(
        tblCtx + " " + cleanHdr.join(" "),
      ) &&
      !/\b(?:correlation\s+matrix|covariance\s+matrix|inter[- ]?item\s+correlation|polychoric|tetrachoric|standard\s+errors?\s+(?:above|below|in\s+the\s+upper|in\s+the\s+lower)|upper\s+triangle.*(?:se|p[- ]?value|correlation|z)|lower\s+triangle.*(?:se|p[- ]?value|correlation|z))\b/i.test(
        tblCtx,
      );

    const hasNonMatrixCols = cleanHdr.some((h) =>
      /^(?:m|mean|sd|s\.?d\.?|se|s\.?e\.?|citc|scale|aisp|std\.?\s*λ|loading|λ|α|alpha|ω|omega|h\s*_?\s*j|mokken|cfa|efa|study\s*#?\d*)$/i.test(
        h,
      ) || /\b(?:study\s*#?\d*|mokken|cfa|efa|n\s*=)\b/i.test(h),
    );
    const nextIsHeaderRow =
      i + 1 < lines.length &&
      (lines[i + 1] ?? "").includes("\t") &&
      /\b(?:scale|hi|h\s*_?\s*i|se|std|mean|sd|item)\b/i.test(lines[i + 1] ?? "") &&
      !(lines[i + 1] ?? "").split("\t").some((c) => /\d\.\d/.test(c));

    if (isHijContext && !hasNonMatrixCols && !nextIsHeaderRow && hdr.length >= 4) {
      const hiCol = cleanHdr.findIndex((h) => /^(?:h\s*_?\s*i|item\s*h|h_i)$/i.test(h));
      const itemCols: number[] = [];
      for (let c = 1; c < cleanHdr.length; c++) {
        if (c === hiCol) continue;
        if (/^(?:mean|sd|s\.?d\.?|se|s\.?e\.?|p|z|scale|aisp|n)$/i.test(cleanHdr[c] ?? "")) continue;
        itemCols.push(c);
      }
      if (itemCols.length >= 3) {
        const matRows: Array<{
          label: string;
          vals: Array<NumVal | null>;
          hi: NumVal | null;
          line: string;
        }> = [];
        for (let r = i + 1; r < Math.min(lines.length, i + 60); r++) {
          const rl = lines[r] ?? "";
          if (!rl.includes("\t")) break;
          const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
          const lbl = cells[0] ?? "";
          if (/^(?:total|scale|overall|h\s*$|mean|sd)/i.test(lbl)) break;
          const vals = itemCols.map((c) => parseLeadingNum(cells[c] ?? ""));
          const nonNullCount = vals.filter((v) => v !== null).length;
          if (nonNullCount === 0 && hiCol === -1) continue;
          const hiNum = hiCol !== -1 ? parseLeadingNum(cells[hiCol] ?? "") : null;
          matRows.push({ label: lbl || `Item ${matRows.length + 1}`, vals, hi: hiNum, line: rl });
        }

        const n = matRows.length;
        if (n >= 3 && n === itemCols.length) {
          let upperFilled = 0;
          let lowerFilled = 0;
          for (let r = 0; r < n; r++) {
            const rowObj = matRows[r];
            if (!rowObj) continue;
            for (let c = 0; c < n; c++) {
              if (r === c) continue;
              const v = rowObj.vals[c] ?? null;
              if (!v) continue;
              if (c > r) upperFilled++;
              else lowerFilled++;
              if (!v.isPercent && v.val > 1.005) {
                const key = `mok-hij-gt1:${i}:${r}:${c}:${v.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `psych-mok-hij-${findings.length + 1}`,
                    detector: "psych_mokken_hij_replay",
                    label: `Impossible Mokken pairwise scalability H_ij > 1 (${rowObj.label})`,
                    severity: "CRITICAL",
                    excerpt: rowObj.line.replace(/\s+/g, " ").trim().slice(0, 180),
                    reported: `H_(${r + 1},${c + 1}) = ${v.raw}`,
                    computed: "H_ij ≤ 1.00 always (Loevinger pairwise scalability bound)",
                    explanation: `Pairwise Loevinger scalability H_ij = Cov(X_i, X_j) / Cov_max(X_i, X_j) cannot exceed 1.00; reported ${v.raw}.`,
                    assumption: "Applies to Mokken pairwise scalability H_ij matrices.",
                  });
                }
              }
            }
          }

          if (upperFilled >= 3 && lowerFilled >= 3 && upperFilled === lowerFilled) {
            let symPairs = 0;
            let asymPairs = 0;
            const asymList: Array<{ r: number; c: number; a: NumVal; b: NumVal; rowLabel: string; line: string }> = [];
            for (let r = 0; r < n; r++) {
              for (let c = r + 1; c < n; c++) {
                const a = matRows[r]?.vals[c] ?? null;
                const b = matRows[c]?.vals[r] ?? null;
                if (!a || !b) continue;
                const tol = a.halfUlp + b.halfUlp + 0.015;
                if (Math.abs(a.val - b.val) <= tol) {
                  symPairs++;
                } else {
                  asymPairs++;
                  asymList.push({
                    r,
                    c,
                    a,
                    b,
                    rowLabel: `${matRows[r]?.label ?? r + 1} vs ${matRows[c]?.label ?? c + 1}`,
                    line: matRows[r]?.line ?? "",
                  });
                }
              }
            }
            if (symPairs >= 2 && asymPairs > 0 && symPairs >= asymPairs) {
              for (const d of asymList) {
                const key = `mok-hij-sym:${i}:${d.r}:${d.c}:${d.a.raw}:${d.b.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `psych-mok-sym-${findings.length + 1}`,
                    detector: "psych_mokken_hij_replay",
                    label: `Asymmetric Mokken pairwise H_ij matrix: H_ij ≠ H_ji (${d.rowLabel})`,
                    severity: "HIGH",
                    excerpt: d.line.replace(/\s+/g, " ").trim().slice(0, 180),
                    reported: `H_(${d.r + 1},${d.c + 1}) = ${d.a.raw} vs H_(${d.c + 1},${d.r + 1}) = ${d.b.raw}`,
                    computed: "H_ij = H_ji identically by symmetry of Cov(X_i, X_j) and Cov_max(X_i, X_j)",
                    explanation: `In a symmetric Mokken H_ij matrix (${symPairs} symmetric pairs), entry (${d.r + 1},${d.c + 1}) = ${d.a.raw} contradicts its mirror (${d.c + 1},${d.r + 1}) = ${d.b.raw}.`,
                    assumption: "Applies to symmetric full H_ij matrices where both triangles report pairwise H_ij.",
                  });
                }
              }
            }
          }

          const hasHiColumn = matRows.every((rowObj) => rowObj.hi !== null);
          if (hasHiColumn) {
            for (let r = 0; r < n; r++) {
              const rowObj = matRows[r];
              if (!rowObj || !rowObj.hi) continue;
              const hijList: NumVal[] = [];
              for (let c = 0; c < n; c++) {
                if (r === c) continue;
                const v = rowObj.vals[c] ?? matRows[c]?.vals[r] ?? null;
                if (v) hijList.push(v);
              }
              if (hijList.length === n - 1) {
                const minHij = Math.min(...hijList.map((v) => v.val));
                const maxHij = Math.max(...hijList.map((v) => v.val));
                const maxUlp = Math.max(...hijList.map((v) => v.halfUlp));
                const tol = rowObj.hi.halfUlp + maxUlp + 0.015;
                if (rowObj.hi.val < minHij - tol || rowObj.hi.val > maxHij + tol) {
                  const key = `mok-hi-conv:${i}:${r}:${rowObj.hi.raw}:${minHij.toFixed(3)}:${maxHij.toFixed(3)}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `psych-mok-hiconv-${findings.length + 1}`,
                      detector: "psych_mokken_hij_replay",
                      label: `Impossible Mokken item H_i outside its pairwise H_ij range (${rowObj.label})`,
                      severity: "CRITICAL",
                      excerpt: rowObj.line.replace(/\s+/g, " ").trim().slice(0, 180),
                      reported: `H_i = ${rowObj.hi.raw} (pairwise H_ij range: [${minHij.toFixed(3)}, ${maxHij.toFixed(3)}])`,
                      computed: `min_{j≠i} H_ij ≤ H_i ≤ max_{j≠i} H_ij always (convex weighted average)`,
                      explanation: `By Loevinger–Mokken algebra, item scalability H_i = Σ_{j≠i} w_ij H_ij with non-negative weights w_ij = Cov_max(X_i, X_j) / Σ Cov_max ≥ 0, so H_i (${rowObj.hi.raw}) cannot lie outside [${minHij.toFixed(3)}, ${maxHij.toFixed(3)}].`,
                      assumption: "Applies when all k − 1 pairwise H_ij entries for item i belong to the same scale as H_i.",
                    });
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  return findings;
}

function normModelRef(s: string): string {
  return s.toLowerCase().replace(/^vs\.?\s*/i, "").replace(/\s+/g, "");
}

function isRaschSummaryLabel(s: string): boolean {
  return /^(?:mean|average|s\.?\s*d\.?:?|p\.?\s*s\.?\s*d\.?:?|s\.?\s*s\.?\s*d\.?:?|std\.?\s*dev(?:iation)?:?|difference|delta|range|min(?:imum)?|max(?:imum)?|median|diff|person|item\s+summary|real\s+rmse|model\s+rmse|separation|reliability)$/i.test(
    s.trim(),
  );
}

const SB_2010_OR_MV_CUE =
  /\b(?:satorra\s*(?:&|and)\s*bentler\s*\(?\s*2010|satorra\.bentler\.2010|strictly\s+positive\s+satorra|difftest|wlsmv|mlmv|ulsmv|mean[- ]?and[- ]?variance[- ]?adjusted)\b/i;

export function scanLavaanScalingReplay(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:lavaan|satorra[-–—\s]*bentler|yuan[-–—\s]*bentler|scaling\s+(?:correction\s+)?factor|\bmlr\b|\bmlm\b|\beqs\b|\bmplus\b)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;
    const cleanHdr = hdr.map((h) => cleanHeader(h));
    const tblCtx = lines.slice(Math.max(0, i - 6), i + 1).join(" ");

    let cCol = cleanHdr.findIndex((h) =>
      /^(?:c|scf|(?:χ\s*2|χ²|chi2)\s*scf|scaling(?:\s*(?:correction\s*)?factor)?|scale\s*factor|c\s*_?\s*(?:mlr|sb|yb|f))(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    if (cCol === -1) {
      cCol = cleanHdr.findIndex((h) => /^(?:c\s*_?\s*d|cd)(?:\s*\([^)]*\))?$/i.test(h));
    }
    if (cCol === -1) continue;

    const mlChiCol = cleanHdr.findIndex((h) =>
      /^(?:(?:standard|unscaled|ml|naive)\s*(?:χ\s*2|χ²|x\s*2|chi[- ]?sq(?:uare)?|chi2|t)|(?:χ\s*2|χ²|x\s*2|chi[- ]?sq(?:uare)?|chi2)\s*(?:\(\s*(?:ml|standard|unscaled)\s*\)|_?\s*ml))(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const sbChiCol = cleanHdr.findIndex((h) =>
      /^(?:(?:s[- ]?b|sb|yb|y[- ]?b|mlr|mlm|scaled|robust)\s*(?:χ\s*2|χ²|x\s*2|chi[- ]?sq(?:uare)?|chi2|t)|(?:χ\s*2|χ²|x\s*2|chi[- ]?sq(?:uare)?|chi2)\s*(?:\(\s*(?:sb|s[- ]?b|mlr|mlm|yb|scaled|robust)\s*\)|_?\s*(?:sb|mlr|mlm|yb|scaled)))(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const genericChiCol = cleanHdr.findIndex((h) =>
      /^(?:χ\s*2|χ²|x\s*2|chi[- ]?sq(?:uare)?|chi2)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const dfCol = cleanHdr.findIndex((h) => /^(?:df|d\.f\.)$/i.test(h));
    const dChiCol = cleanHdr.findIndex((h) =>
      /^(?:Δ\s*(?:s[- ]?b[-–—\s]*|sb[-–—\s]*)?(?:χ\s*2|χ²|x\s*2|chi[- ]?sq(?:uare)?|chi2)|(?:s[- ]?b|sb|scaled|mlr)\s*Δ\s*(?:χ\s*2|χ²|x\s*2|chi2)|(?:χ\s*2|χ²|chi2)\s*diff(?:erence)?|trd|Δ\s*sb\s*χ\s*2)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const dDfCol = cleanHdr.findIndex((h) => /^(?:Δ\s*df|Δ\s*d\.f\.)$/i.test(h));
    const baseModelCol = cleanHdr.findIndex((h) =>
      /^(?:base\s*model|model\s*comparison|comp(?:arison|ared(?:\s+to|\s+with)?)?|ref(?:erence)?\s*model|vs\.?)$/i.test(
        h,
      ),
    );

    const isMvTable = SB_2010_OR_MV_CUE.test(tblCtx + " " + cleanHdr.join(" "));
    const hasSbCue = /\b(?:lavaan|satorra[-–—\s]*bentler|yuan[-–—\s]*bentler|scaling\s+(?:correction\s+)?factor|\bmlr\b|\bmlm\b|\beqs\b|\bmplus\b|scaled)\b/i.test(
      tblCtx + " " + cleanHdr.join(" "),
    );
    if (!hasSbCue) continue;

    interface ScalingRow {
      label: string;
      modelTag: string;
      baseRef: string;
      sectionId: number;
      chiMl: NumVal | null;
      chiSb: NumVal | null;
      chiGen: NumVal | null;
      df: NumVal | null;
      c: NumVal | null;
      dChi: NumVal | null;
      dDf: NumVal | null;
      line: string;
    }

    const parsedRows: ScalingRow[] = [];
    let sectionId = 0;
    const rawHdrLen = line.split("\t").length;
    for (let r = i + 1; r < Math.min(lines.length, i + 45); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const rawCells = rl.split("\t").map((c) => c.trim());
      if (rawCells.filter(Boolean).length <= 1) {
        sectionId++;
        continue;
      }
      const cells = rawCells.length === rawHdrLen ? rawCells : stripTrailingEmpty(rawCells);
      const off =
        rawCells.length === rawHdrLen
          ? 0
          : cells.length === hdr.length
            ? 0
            : cells.length === hdr.length - 1
              ? -1
              : null;
      if (off === null) continue;
      const rowArr = rawCells.length === rawHdrLen ? rawCells : cells;
      const getAt = (idx: number) =>
        idx >= 0 && idx + off >= 0 && idx + off < rowArr.length ? (rowArr[idx + off] ?? "") : "";
      const c0 = rowArr[0] ?? "";
      const c1 = rowArr[1] ?? "";
      const rowLabel =
        c0 && c1 && !parseLeadingNum(c1) ? `${c0} — ${c1}` : c0 || c1 || `Row ${r - i}`;
      const modelTag = (c1 && !parseLeadingNum(c1) ? c1 : c0).trim();
      const baseRef = baseModelCol !== -1 ? getAt(baseModelCol).trim() : "";
      const chiMl = mlChiCol !== -1 ? parseLeadingNum(getAt(mlChiCol)) : null;
      const chiSb = sbChiCol !== -1 ? parseLeadingNum(getAt(sbChiCol)) : null;
      const chiGen = genericChiCol !== -1 ? parseLeadingNum(getAt(genericChiCol)) : null;
      const df = dfCol !== -1 ? parseLeadingNum(getAt(dfCol)) : null;
      const c = parseLeadingNum(getAt(cCol));
      const dChiRaw = dChiCol !== -1 ? getAt(dChiCol) : "";
      const dChi = dChiRaw ? parseLeadingNum(dChiRaw) : null;
      let dDf = dDfCol !== -1 ? parseLeadingNum(getAt(dDfCol)) : null;
      if (!dDf && dChiRaw) {
        const embeddedDf = dChiRaw.match(/\(\s*(\d{1,4})\s*\)/);
        if (embeddedDf?.[1]) dDf = parseNum(embeddedDf[1]);
      }

      if (c && (chiMl || chiSb || chiGen) && c.val <= 0) {
        const key = `lavaan-c-nonpos:${i}:${rowLabel}:${c.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-lavaan-c-${findings.length + 1}`,
            detector: "psych_lavaan_scaling_replay",
            label: `Impossible non-positive robust scaling correction factor c ≤ 0 (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `c = ${c.raw}`,
            computed: "Scaling correction factor c must be strictly positive (c > 0)",
            explanation: `In Satorra–Bentler / Yuan–Bentler / MLR robust SEM, the scaling correction factor c = tr(UΓ)/df is strictly positive; reported c = ${c.raw} is impossible.`,
            assumption: "Applies to model-level MLR/MLM/Satorra–Bentler scaling correction factor c (not difference-test c_d).",
          });
        }
        continue;
      }

      if (!isMvTable && chiMl && chiSb && c && c.val > 0 && chiMl.val > 0 && chiSb.val > 0) {
        const expSb = computeScaledChi2(chiMl.val, c.val);
        const sbLo = Math.max(0, chiMl.val - chiMl.halfUlp) / (c.val + c.halfUlp);
        const sbHi = (chiMl.val + chiMl.halfUlp) / Math.max(1e-6, c.val - c.halfUlp);
        const tol = chiSb.halfUlp + Math.max(0.05, 0.015 * expSb);
        if (chiSb.val < sbLo - tol || chiSb.val > sbHi + tol) {
          const key = `lavaan-sb-ratio:${i}:${rowLabel}:${chiMl.raw}:${chiSb.raw}:${c.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-lavaan-sb-${findings.length + 1}`,
              detector: "psych_lavaan_scaling_replay",
              label: `Scaled χ² contradicts χ²_ML / c identity (${rowLabel})`,
              severity: Math.abs(chiSb.val - expSb) / Math.max(1, expSb) > 0.08 ? "CRITICAL" : "HIGH",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `χ²_ML = ${chiMl.raw}, c = ${c.raw}, χ²_scaled = ${chiSb.raw}`,
              computed: `χ²_scaled = χ²_ML / c = ${expSb.toFixed(2)} (implied c = ${(chiMl.val / chiSb.val).toFixed(3)})`,
              explanation: `In lavaan/EQS/Mplus MLR/MLM estimation, χ²_scaled = χ²_ML / c identically. Dividing ${chiMl.raw} by c = ${c.raw} yields ${expSb.toFixed(2)}, contradicting reported χ²_scaled = ${chiSb.raw}.`,
              assumption: "Applies to mean-adjusted Satorra–Bentler / Yuan–Bentler / MLR scaling (not WLSMV/MLMV shift-scale).",
              proof: buildVerifiedProof("ratio", [chiMl.val, c.val], chiSb.raw),
            });
          }
        }
      }

      parsedRows.push({
        label: rowLabel,
        modelTag,
        baseRef,
        sectionId,
        chiMl,
        chiSb,
        chiGen,
        df,
        c,
        dChi,
        dDf,
        line: rl,
      });
    }

    const matchBaseRow = (curIdx: number): ScalingRow | null => {
      const cur = parsedRows[curIdx];
      if (!cur) return null;
      if (cur.baseRef && cur.baseRef !== "-" && cur.baseRef !== "—" && cur.baseRef !== "–") {
        let rawTarget = cur.baseRef;
        const subM = rawTarget.match(/\b(?:subtract|minus|vs\.?|versus|compared\s+(?:to|with)|from)\s+([A-Za-z0-9_-]+)\b/i);
        if (subM?.[1]) rawTarget = subM[1];
        const target = normModelRef(rawTarget);
        const targetNum = /^\d+$/.test(target) ? target : null;
        for (let k = curIdx - 1; k >= 0; k--) {
          const cand = parsedRows[k];
          if (!cand || cand.sectionId !== cur.sectionId) continue;
          const candTag = normModelRef(cand.modelTag);
          const candLbl = normModelRef(cand.label);
          if (
            candTag === target ||
            candTag.includes(`(${target})`) ||
            candLbl.includes(`(${target})`) ||
            candTag.endsWith(target) ||
            (targetNum !== null &&
              (candTag.endsWith(`m${targetNum}`) ||
                candTag.endsWith(`model${targetNum}`) ||
                candTag === targetNum))
          ) {
            return cand;
          }
        }
        return null;
      }
      const prev = parsedRows[curIdx - 1];
      if (prev && prev.sectionId === cur.sectionId) return prev;
      return null;
    };

    if (!isMvTable && dfCol !== -1 && dChiCol !== -1 && parsedRows.length >= 2) {
      for (let r = 1; r < parsedRows.length; r++) {
        const cur = parsedRows[r];
        const prev = matchBaseRow(r);
        if (!cur || !prev) continue;
        if (!cur.dChi || !cur.df || !prev.df || !cur.c || !prev.c) continue;
        if (!Number.isInteger(cur.df.val) || !Number.isInteger(prev.df.val)) continue;
        const chiCur = cur.chiSb ?? cur.chiGen ?? cur.chiMl;
        const chiPrev = prev.chiSb ?? prev.chiGen ?? prev.chiMl;
        if (!chiCur || !chiPrev) continue;
        if (cur.df.val === prev.df.val) continue;

        const restricted = cur.df.val > prev.df.val ? cur : prev;
        const free = cur.df.val > prev.df.val ? prev : cur;
        const chiR = restricted.chiSb ?? restricted.chiGen ?? restricted.chiMl;
        const chiF = free.chiSb ?? free.chiGen ?? free.chiMl;
        if (!chiR || !chiF || !restricted.df || !free.df || !restricted.c || !free.c) continue;
        const expDdf = restricted.df.val - free.df.val;
        if (cur.dDf && Math.abs(cur.dDf.val - expDdf) > 0.5) continue;

        const modes: boolean[] =
          cur.chiSb !== null
            ? [true]
            : cur.chiMl !== null && cur.chiSb === null
              ? [false]
              : [true, false];

        let anyValid = false;
        let bestExpected = Number.NaN;
        let bestCd = Number.NaN;
        let bestGap = Infinity;

        for (const isScaled of modes) {
          let lo = Infinity;
          let hi = -Infinity;
          let minCd = Infinity;
          for (const s0 of [-1, 1]) {
            const x0 = Math.max(0, chiR.val + s0 * chiR.halfUlp);
            for (const sc0 of [-1, 1]) {
              const cc0 = Math.max(1e-4, restricted.c.val + sc0 * restricted.c.halfUlp);
              for (const s1 of [-1, 1]) {
                const x1 = Math.max(0, chiF.val + s1 * chiF.halfUlp);
                for (const sc1 of [-1, 1]) {
                  const cc1 = Math.max(1e-4, free.c.val + sc1 * free.c.halfUlp);
                  const res = computeSatorraBentlerDiff(
                    x0,
                    restricted.df.val,
                    cc0,
                    x1,
                    free.df.val,
                    cc1,
                    isScaled,
                  );
                  if (!res) continue;
                  if (res.cd < minCd) minCd = res.cd;
                  if (res.cd > 0.05) {
                    if (res.deltaChi2Sb < lo) lo = res.deltaChi2Sb;
                    if (res.deltaChi2Sb > hi) hi = res.deltaChi2Sb;
                  }
                }
              }
            }
          }
          if (minCd <= 0.05 || !Number.isFinite(lo) || !Number.isFinite(hi)) {
            anyValid = true;
            break;
          }
          const midRes = computeSatorraBentlerDiff(
            chiR.val,
            restricted.df.val,
            restricted.c.val,
            chiF.val,
            free.df.val,
            free.c.val,
            isScaled,
          );
          if (!midRes) {
            anyValid = true;
            break;
          }
          const tol = cur.dChi.halfUlp + Math.max(0.25, 0.03 * Math.abs(midRes.deltaChi2Sb));
          if (cur.dChi.val >= lo - tol && cur.dChi.val <= hi + tol) {
            anyValid = true;
            break;
          }
          const gap = Math.abs(cur.dChi.val - midRes.deltaChi2Sb);
          if (gap < bestGap) {
            bestGap = gap;
            bestExpected = midRes.deltaChi2Sb;
            bestCd = midRes.cd;
          }
        }

        if (!anyValid && Number.isFinite(bestExpected) && bestCd > 0.05) {
          const key = `lavaan-sbdiff:${i}:${cur.label}:${chiR.raw}:${chiF.raw}:${cur.dChi.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-lavaan-diff-${findings.length + 1}`,
              detector: "psych_lavaan_scaling_replay",
              label: `Satorra–Bentler Δχ²_SB contradicts nested χ², df, and scaling factors (${cur.label})`,
              severity: Math.abs(cur.dChi.val - bestExpected) > 2.0 ? "CRITICAL" : "HIGH",
              excerpt: cur.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `Δχ²_SB = ${cur.dChi.raw} (M0: χ²=${chiR.raw}, df=${restricted.df.raw}, c=${restricted.c.raw}; M1: χ²=${chiF.raw}, df=${free.df.raw}, c=${free.c.raw})`,
              computed: `c_d = ${bestCd.toFixed(3)}, Δχ²_SB = ${bestExpected.toFixed(2)} (Δdf = ${expDdf})`,
              explanation: `Under Satorra–Bentler (2001) scaled chi-square difference testing, c_d = (df_0·c_0 − df_1·c_1)/(df_0 − df_1) = ${bestCd.toFixed(3)} gives Δχ²_SB = ${bestExpected.toFixed(2)}, contradicting reported ${cur.dChi.raw}.`,
              assumption: "Applies to nested-model Satorra–Bentler (2001) scaled chi-square difference tests (not SB-2010 strictly positive or WLSMV DIFFTEST).",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanRaschFitBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:rasch|winsteps|facets|conquest|infit|outfit|mnsq|zstd|ptmea|pt-?measure)\b/i.test(norm)
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const rawHdr = line.split("\t").map((c) => c.trim());
    const hdr = stripTrailingEmpty(rawHdr);
    if (hdr.length < 2) continue;
    const cleanHdr = hdr.map((h) => cleanHeader(h));
    const nextLine = lines[i + 1] ?? "";
    const rawSubHdr = nextLine.includes("\t")
      ? nextLine.split("\t").map((c) => cleanHeader(c.trim()))
      : [];
    const subHdr = stripTrailingEmpty(rawSubHdr);

    let infitMnsqCol = cleanHdr.findIndex((h) =>
      /^(?:infit\s*(?:mnsq|mn\s*sq|mean[- ]?sq(?:uare)?|msq|ms)|mnsq\s*infit)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    let infitZstdCol = cleanHdr.findIndex((h) =>
      /^(?:infit\s*(?:zstd|z[- ]?std|zstandard|t[- ]?std|z|t)|zstd\s*infit)(?:\s*\([^)]*\))?$/i.test(h),
    );
    let outfitMnsqCol = cleanHdr.findIndex((h) =>
      /^(?:outfit\s*(?:mnsq|mn\s*sq|mean[- ]?sq(?:uare)?|msq|ms)|mnsq\s*outfit)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    let outfitZstdCol = cleanHdr.findIndex((h) =>
      /^(?:outfit\s*(?:zstd|z[- ]?std|zstandard|t[- ]?std|z|t)|zstd\s*outfit)(?:\s*\([^)]*\))?$/i.test(h),
    );
    let ptmeaCol = cleanHdr.findIndex((h) =>
      /^(?:ptmea(?:\s*(?:corr\.?|al|a|exp\.?))?|pt[- ]?measure(?:\s*(?:corr\.?|al|a|exp\.?))?|ptma|ptbis|point[- ]?measure(?:\s*corr(?:elation)?)?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );

    let dataStart = i + 1;
    let expectedCols = rawHdr.length;

    const hasSubFit =
      subHdr.length >= 2 &&
      subHdr.some((h) => /^(?:mnsq|mn\s*sq|mean[- ]?sq(?:uare)?|msq)$/i.test(h)) &&
      cleanHdr.some((h) => /\b(?:infit|outfit)\b/i.test(h));

    if (
      infitMnsqCol === -1 &&
      outfitMnsqCol === -1 &&
      hasSubFit &&
      Math.max(rawHdr.length, rawSubHdr.length) >= 4
    ) {
      dataStart = i + 2;
      const colCount = Math.max(rawHdr.length, rawSubHdr.length);
      expectedCols = colCount;
      let activeGroup: "infit" | "outfit" | "ptmea" | null = null;
      for (let c = 0; c < colCount; c++) {
        const top = cleanHeader(rawHdr[c] ?? "");
        const sub = rawSubHdr[c] ?? "";
        if (/\binfit\b/i.test(top)) activeGroup = "infit";
        else if (/\boutfit\b/i.test(top)) activeGroup = "outfit";
        else if (/\b(?:ptmea|pt[- ]?measure|point[- ]?measure|\bpt\b)\b/i.test(top)) activeGroup = "ptmea";
        else if (top !== "") activeGroup = null;

        if (activeGroup === "infit") {
          if (/^(?:mnsq|mn\s*sq|mean[- ]?sq(?:uare)?|msq)$/i.test(sub)) infitMnsqCol = c;
          else if (/^(?:zstd|z[- ]?std|zstandard|t[- ]?std|z|t)$/i.test(sub)) infitZstdCol = c;
        } else if (activeGroup === "outfit") {
          if (/^(?:mnsq|mn\s*sq|mean[- ]?sq(?:uare)?|msq)$/i.test(sub)) outfitMnsqCol = c;
          else if (/^(?:zstd|z[- ]?std|zstandard|t[- ]?std|z|t)$/i.test(sub)) outfitZstdCol = c;
        } else if (activeGroup === "ptmea") {
          if (/^(?:corr\.?|obs\.?|exp\.?|r|value|a|al|measure)$/i.test(sub)) ptmeaCol = c;
        }
      }
      if (ptmeaCol === -1) {
        ptmeaCol = rawHdr.findIndex((h) =>
          /^(?:ptmea(?:\s*(?:corr\.?|al|a|exp\.?))?|pt[- ]?measure(?:\s*(?:corr\.?|al|a|exp\.?))?|ptma|ptbis|point[- ]?measure(?:\s*corr(?:elation)?)?)$/i.test(
            cleanHeader(h),
          ),
        );
      }
    }

    if (infitMnsqCol === -1 && outfitMnsqCol === -1 && ptmeaCol === -1) continue;
    const tblCtx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
    if (/\b(?:difference|contrast|dif\s+contrast|change\s+in|Δ\s*mnsq|delta)\b/i.test(tblCtx)) {
      continue;
    }

    for (let r = dataStart; r < Math.min(lines.length, dataStart + 180); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const rawCells = rl.split("\t").map((c) => c.trim());
      const nonEmpty = rawCells.filter(Boolean);
      if (nonEmpty.length <= 1) continue;
      if (
        nonEmpty.some((c) => /^(?:reliability|separation|strata|cronbach|summary\s+(?:person|item))$/i.test(c))
      ) {
        break;
      }
      const cells = stripTrailingEmpty(rawCells);
      const firstCell = cells[0] ?? "";
      const secondCell = cells[1] ?? "";
      if (isRaschSummaryLabel(firstCell) || isRaschSummaryLabel(secondCell)) {
        continue;
      }
      const lenMatch =
        rawCells.length === expectedCols
          ? 0
          : cells.length === expectedCols
            ? 0
            : cells.length === hdr.length
              ? 0
              : null;
      if (lenMatch === null) continue;
      const rowCells = rawCells.length === expectedCols ? rawCells : cells;
      const getAt = (idx: number) => (idx >= 0 && idx < rowCells.length ? (rowCells[idx] ?? "") : "");
      const rowLabel = firstCell || `Row ${r - dataStart + 1}`;

      const checkFitPair = (
        kind: "Infit" | "Outfit",
        mCol: number,
        zCol: number,
      ): void => {
        if (mCol === -1) return;
        const mNum = parseLeadingNum(getAt(mCol));
        if (!mNum || mNum.isPercent) return;
        if (mNum.val < -0.005) {
          const key = `rasch-neg-mnsq:${i}:${kind}:${rowLabel}:${mNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-rasch-mnsq-${findings.length + 1}`,
              detector: "psych_rasch_fit_bounds",
              label: `Impossible negative Rasch ${kind} MNSQ < 0 (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${kind} MNSQ = ${mNum.raw}`,
              computed: "MNSQ > 0 always (mean of squared standardized residuals)",
              explanation: `Rasch ${kind} MNSQ is an average of squared standardized residuals and is strictly positive; reported ${mNum.raw} is impossible.`,
              assumption: "Applies to Rasch/Winsteps/TAM/eRm item or person fit MNSQ values (not differences or SDs).",
            });
          }
          return;
        }
        if (zCol !== -1 && mNum.val > 0) {
          const zNum = parseLeadingNum(getAt(zCol));
          if (!zNum || zNum.isPercent) return;
          if (Math.abs(zNum.val) > 25) return;
          const res = checkMnsqZstdCoherence(mNum.val, zNum.val, mNum.halfUlp, zNum.halfUlp);
          if (!res.coherent) {
            const key = `rasch-wh:${i}:${kind}:${rowLabel}:${mNum.raw}:${zNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const isHigh = res.direction === "high_mnsq_neg_zstd";
              findings.push({
                id: `psych-rasch-zstd-${findings.length + 1}`,
                detector: "psych_rasch_fit_bounds",
                label: `Impossible Rasch ${kind} MNSQ–ZSTD sign contradiction (${rowLabel})`,
                severity:
                  (isHigh && mNum.val > 1.15 && zNum.val < -1.0) ||
                  (!isHigh && mNum.val < 0.85 && zNum.val > 1.2)
                    ? "CRITICAL"
                    : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${kind} MNSQ = ${mNum.raw}, ${kind} ZSTD = ${zNum.raw}`,
                computed: isHigh
                  ? "MNSQ > 1 strictly requires ZSTD > 0 under Wilson–Hilferty cube-root transformation"
                  : `MNSQ = ${mNum.raw} < 0.95 cannot produce ZSTD = ${zNum.raw} under Wilson–Hilferty cube-root transformation`,
                explanation: isHigh
                  ? `Under Winsteps/TAM Wilson–Hilferty transformation ZSTD = (MNSQ^(1/3) − 1)·(3/q) + q/3 with q > 0, MNSQ > 1 forces both terms to be strictly positive (ZSTD > 0 always), contradicting printed ${kind} MNSQ = ${mNum.raw} with ZSTD = ${zNum.raw}.`
                  : `Under Winsteps/TAM Wilson–Hilferty transformation ZSTD = (MNSQ^(1/3) − 1)·(3/q) + q/3, MNSQ = ${mNum.raw} (< 0.95) cannot yield positive ZSTD = ${zNum.raw} (consistent with a dropped minus sign or swapped column).`,
                assumption: "Applies to Rasch/Winsteps/TAM/eRm MNSQ and Wilson–Hilferty ZSTD fit statistics on the same item.",
              });
            }
          }
        }
      };

      checkFitPair("Infit", infitMnsqCol, infitZstdCol);
      checkFitPair("Outfit", outfitMnsqCol, outfitZstdCol);

      if (ptmeaCol !== -1) {
        const ptNum = parseLeadingNum(getAt(ptmeaCol));
        if (ptNum && !ptNum.isPercent && Math.abs(ptNum.val) > 1.005) {
          const key = `rasch-ptmea:${i}:${rowLabel}:${ptNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-rasch-ptmea-${findings.length + 1}`,
              detector: "psych_rasch_fit_bounds",
              label: `Impossible Rasch Point-Measure correlation |PTMEA| > 1 (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `PTMEA = ${ptNum.raw}`,
              computed: "−1 ≤ PTMEA ≤ 1 always (Pearson correlation)",
              explanation: `Point-Measure correlation (PTMEA) is a Pearson correlation between item responses and Rasch person measures and is strictly bounded in [−1, 1]; reported ${ptNum.raw} is impossible.`,
              assumption: "Applies to Rasch Point-Measure correlation columns (not percent-scaled).",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanCatClassificationBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:classification\s+(?:accuracy|consistency)|decision\s+(?:accuracy|consistency)|livingston[-–—\s]*(?:&|and)\s*lewis|rudner|subkoviak)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;
    const cleanHdr = hdr.map((h) => cleanHeader(h));
    const tblCtx = lines.slice(Math.max(0, i - 5), i + 1).join(" ");

    const paCol = cleanHdr.findIndex((h) =>
      /^(?:p\s*_?\s*a|ca|da|(?:classification|decision)\s+accuracy(?:\s*\(\s*p\s*_?\s*a\s*\))?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const pcCol = cleanHdr.findIndex((h) =>
      /^(?:p\s*_?\s*c|cc|dc|(?:classification|decision)\s+consistency(?:\s*\(\s*p\s*_?\s*c\s*\))?)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const peCol = cleanHdr.findIndex((h) =>
      /^(?:p\s*_?\s*e|chance\s+(?:agreement|consistency))(?:\s*\([^)]*\))?$/i.test(h),
    );
    const kcCol = cleanHdr.findIndex((h) =>
      /^(?:κ\s*_?\s*c|k\s*_?\s*c|kappa\s*_?\s*c|consistency\s+kappa)(?:\s*\([^)]*\))?$/i.test(h),
    );

    if (paCol === -1 && pcCol === -1) continue;
    const hasExplicitClassCtx =
      /\b(?:classification\s+(?:accuracy|consistency)|decision\s+(?:accuracy|consistency)|livingston|rudner|subkoviak|cut[- ]?score|mastery|cdm|dina|g-?dina)\b/i.test(
        tblCtx + " " + cleanHdr.join(" "),
      );
    if (!hasExplicitClassCtx) continue;
    if (cleanHdr.some((h) => /^p\s*_?\s*o$/i.test(h))) continue;

    const isMisspecSim =
      /\b(?:misspecif|under[- ]?specif|over[- ]?specif|incorrect\s+q[- ]?matrix|biased\s+estimator|random\s+guess|\bdina\b|\bg-?dina\b|\bdino\b|\blcdm\b|\bcdm\b|\bdcm\b|cognitive\s+diagnos|diagnostic\s+classification|attribute\s+mastery|map\s+classif)\b/i.test(
        tblCtx,
      );

    for (let r = i + 1; r < Math.min(lines.length, i + 100); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const rowLabel = cells[0] || `Row ${r - i}`;
      if (/^(?:sd|s\.?d\.?|diff(?:erence)?|bias|rmse|mae|se|s\.?e\.?)$/i.test(rowLabel)) continue;

      const paNum = paCol !== -1 ? parseLeadingNum(cells[paCol] ?? "") : null;
      const pcNum = pcCol !== -1 ? parseLeadingNum(cells[pcCol] ?? "") : null;
      const peNum = peCol !== -1 ? parseLeadingNum(cells[peCol] ?? "") : null;
      const kcNum = kcCol !== -1 ? parseLeadingNum(cells[kcCol] ?? "") : null;

      const paPct = Boolean(paNum?.isPercent || /%/.test(cleanHdr[paCol] ?? ""));
      const pcPct = Boolean(pcNum?.isPercent || /%/.test(cleanHdr[pcCol] ?? ""));
      const pePct = Boolean(peNum?.isPercent || /%/.test(cleanHdr[peCol] ?? ""));

      const normProb = (n: NumVal | null, pctHdr: boolean) => {
        if (!n) return null;
        if (n.isPercent || pctHdr) {
          return { val: n.val / 100, halfUlp: n.halfUlp / 100, isPct: true, raw: n.raw };
        }
        return { val: n.val, halfUlp: n.halfUlp, isPct: false, raw: n.raw };
      };

      const pa = normProb(paNum, paPct);
      const pc = normProb(pcNum, pcPct);
      const pe = normProb(peNum, pePct);

      if (pa && (pa.val < -0.005 || pa.val > 1.005)) {
        const key = `cat-pa-oob:${i}:${rowLabel}:${pa.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-cat-pa-${findings.length + 1}`,
            detector: "psych_cat_classification_bounds",
            label: `Impossible classification accuracy P_a outside [0, 1] (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `P_a = ${pa.raw}${pa.isPct ? "%" : ""}`,
            computed: pa.isPct ? "0% ≤ P_a ≤ 100% always" : "0 ≤ P_a ≤ 1 always",
            explanation: `Classification/decision accuracy P_a is a probability bounded in [0, 1]; reported ${pa.raw} is impossible.`,
            assumption: "Applies to psychometric classification accuracy indices.",
          });
        }
      }

      if (pc && (pc.val < -0.005 || pc.val > 1.005)) {
        const key = `cat-pc-oob:${i}:${rowLabel}:${pc.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-cat-pc-${findings.length + 1}`,
            detector: "psych_cat_classification_bounds",
            label: `Impossible classification consistency P_c outside [0, 1] (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `P_c = ${pc.raw}${pc.isPct ? "%" : ""}`,
            computed: pc.isPct ? "0% ≤ P_c ≤ 100% always" : "0 ≤ P_c ≤ 1 always",
            explanation: `Classification/decision consistency P_c is a probability bounded in [0, 1]; reported ${pc.raw} is impossible.`,
            assumption: "Applies to psychometric classification consistency indices.",
          });
        }
      }

      if (
        !isMisspecSim &&
        pa &&
        pc &&
        pa.val >= 0.55 &&
        pa.val <= 1.005 &&
        pc.val >= 0 &&
        pc.val <= 1.005
      ) {
        const tol = pa.halfUlp + pc.halfUlp + 0.02;
        if (pc.val > pa.val + tol) {
          const key = `cat-order:${i}:${rowLabel}:${pa.raw}:${pc.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-cat-ord-${findings.length + 1}`,
              detector: "psych_cat_classification_bounds",
              label: `Classification consistency P_c exceeds classification accuracy P_a (${rowLabel})`,
              severity: pc.val - pa.val > 0.08 ? "CRITICAL" : "HIGH",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `P_a = ${pa.raw}, P_c = ${pc.raw}`,
              computed: "P_a ≥ P_c under unbiased Livingston–Lewis / Rudner / calibrated CDM classification",
              explanation: `Decision accuracy P_a compares one test form to the true score, whereas decision consistency P_c compares two independent noisy forms to each other (so P_c ≤ P_a for unbiased classification). Reported P_c (${pc.raw}) exceeds P_a (${pa.raw}) by ${(pc.val - pa.val).toFixed(3)}.`,
              assumption: "Applies when P_a and P_c are evaluated on the same cutscore/model under unbiased error (not misspecified Q-matrices or swapped columns).",
            });
          }
        }
      }

      if (pc && pe && kcNum && pc.val >= 0 && pc.val <= 1 && pe.val >= 0 && pe.val < 0.99) {
        const expKc = computeConsistencyKappa(pc.val, pe.val);
        let lo = Infinity;
        let hi = -Infinity;
        for (const sc of [-1, 1]) {
          const vc = Math.max(0, Math.min(1, pc.val + sc * pc.halfUlp));
          for (const se of [-1, 1]) {
            const ve = Math.max(0, Math.min(0.995, pe.val + se * pe.halfUlp));
            const k = computeConsistencyKappa(vc, ve);
            if (k < lo) lo = k;
            if (k > hi) hi = k;
          }
        }
        const tol = kcNum.halfUlp + 0.02;
        if (kcNum.val < lo - tol || kcNum.val > hi + tol) {
          const key = `cat-kc:${i}:${rowLabel}:${pc.raw}:${pe.raw}:${kcNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-cat-kc-${findings.length + 1}`,
              detector: "psych_cat_classification_bounds",
              label: `Consistency kappa κ_c contradicts (P_c − P_e) / (1 − P_e) (${rowLabel})`,
              severity: Math.abs(kcNum.val - expKc) > 0.08 ? "CRITICAL" : "HIGH",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `P_c = ${pc.raw}, P_e = ${pe.raw}, κ_c = ${kcNum.raw}`,
              computed: `κ_c = (P_c − P_e) / (1 − P_e) = ${expKc.toFixed(3)}`,
              explanation: `From classification consistency P_c = ${pc.raw} and chance agreement P_e = ${pe.raw}, Cohen's consistency kappa is (P_c − P_e)/(1 − P_e) = ${expKc.toFixed(3)}, contradicting reported κ_c = ${kcNum.raw}.`,
              assumption: "Applies to Livingston–Lewis / Rudner consistency kappa κ_c = (P_c − P_e)/(1 − P_e).",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanFieldPsychometricsCapstone(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanCdmDinaBounds(text),
    ...scanRiclpmWithinBetween(text),
    ...scanMokkenHijReplay(text),
    ...scanLavaanScalingReplay(text),
    ...scanRaschFitBounds(text),
    ...scanCatClassificationBounds(text),
  ];
}
