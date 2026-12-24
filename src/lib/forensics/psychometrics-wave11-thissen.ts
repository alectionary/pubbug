import type { AdvancedFinding } from "./advanced";
import { pFromChi2 } from "./statcheck";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

interface PVal {
  val: number;
  raw: string;
  op: "=" | "<" | "<=" | ">" | ">=";
  decimals: number;
  halfUlp: number;
}

const LOGISTIC_D_CONSTANTS = [
  { name: "D=1.702", d: 1.702 },
  { name: "D=π/√3", d: Math.PI / Math.sqrt(3) },
  { name: "D=1.0", d: 1.0 },
] as const;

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
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*[[(]/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function parsePVal(raw: string): PVal | null {
  const trimmed = raw.trim().replace(/[−–—]/g, "-");
  if (!trimmed) return null;
  const m = trimmed.match(/^(<=|>=|<|>|≤|≥|=)?\s*(0?\.\d+|1(?:\.0+)?|0)(?:\s*[*†‡]+)?$/);
  if (!m?.[2]) return null;
  const rawOp = m[1] ?? "=";
  const op: PVal["op"] =
    rawOp === "≤"
      ? "<="
      : rawOp === "≥"
        ? ">="
        : rawOp === "<=" || rawOp === ">=" || rawOp === "<" || rawOp === ">"
          ? rawOp
          : "=";
  const numStr = m[2];
  const val = Number(numStr);
  if (!Number.isFinite(val) || val < 0 || val > 1.0001) return null;
  const dot = numStr.indexOf(".");
  const decimals = dot === -1 ? 0 : numStr.length - dot - 1;
  return {
    val,
    raw: `${rawOp === "=" ? "" : rawOp}${numStr}`,
    op,
    decimals,
    halfUlp: 0.5 * Math.pow(10, -decimals),
  };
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

export function computeIrtBFromSlopeIntercept(a: number, d: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(d) || Math.abs(a) < 1e-12) {
    return Number.NaN;
  }
  return -d / a;
}

export function computeMirtMdisc(slopes: number[]): number {
  if (slopes.length === 0) return Number.NaN;
  let sumSq = 0;
  for (const a of slopes) {
    if (!Number.isFinite(a)) return Number.NaN;
    sumSq += a * a;
  }
  return Math.sqrt(sumSq);
}

export function computeMirtMdiff(d: number, mdisc: number): number {
  if (!Number.isFinite(d) || !Number.isFinite(mdisc) || mdisc <= 0) {
    return Number.NaN;
  }
  return -d / mdisc;
}

export function computeIrtLoadingFromA(a: number, scalingD = 1.702): number {
  if (!Number.isFinite(a) || !Number.isFinite(scalingD) || scalingD <= 0) {
    return Number.NaN;
  }
  return a / Math.sqrt(scalingD * scalingD + a * a);
}

export function computeIrtAFromLoading(lambda: number, scalingD = 1.702): number {
  if (
    !Number.isFinite(lambda) ||
    !Number.isFinite(scalingD) ||
    scalingD <= 0 ||
    Math.abs(lambda) >= 1
  ) {
    return Number.NaN;
  }
  return (scalingD * lambda) / Math.sqrt(1 - lambda * lambda);
}

export function computeIrtConditionalRelFromInfo(info: number): number {
  if (!Number.isFinite(info) || info <= 0) return Number.NaN;
  return 1 - 1 / info;
}

export function computeIrtConditionalRelFromSe(se: number): number {
  if (!Number.isFinite(se) || se < 0) return Number.NaN;
  return 1 - se * se;
}

export function computeIrtDifG2(llConstrained: number, llFree: number): number {
  if (!Number.isFinite(llConstrained) || !Number.isFinite(llFree)) {
    return Number.NaN;
  }
  return -2 * (llConstrained - llFree);
}

export function classifyDifDeltaR2(
  deltaR2: number,
  scheme: "zumbo_thomas" | "jodoin_gierl",
): "negligible" | "moderate" | "large" | null {
  if (!Number.isFinite(deltaR2) || deltaR2 < 0 || deltaR2 > 1) return null;
  if (scheme === "zumbo_thomas") {
    if (deltaR2 < 0.13) return "negligible";
    if (deltaR2 <= 0.26) return "moderate";
    return "large";
  }
  if (deltaR2 < 0.035) return "negligible";
  if (deltaR2 <= 0.07) return "moderate";
  return "large";
}

function isSummaryRow(label: string): boolean {
  return /^(?:mean|average|sd|std\.?\s*dev|median|min|max|range|total|sum|overall|note|mad|rmse|bias|md|se|variance)\b/i.test(
    label.trim(),
  );
}

function ratioInterval(
  num: NumVal,
  den: NumVal,
  negate: boolean,
): { lo: number; hi: number; mid: number } | null {
  const denLo = den.val - den.halfUlp;
  const denHi = den.val + den.halfUlp;
  if (denLo <= 0 && denHi >= 0) return null;
  const nLo = num.val - num.halfUlp;
  const nHi = num.val + num.halfUlp;
  const sign = negate ? -1 : 1;
  const corners = [
    (sign * nLo) / denLo,
    (sign * nLo) / denHi,
    (sign * nHi) / denLo,
    (sign * nHi) / denHi,
  ];
  return {
    lo: Math.min(...corners),
    hi: Math.max(...corners),
    mid: (sign * num.val) / den.val,
  };
}

export function scanIrtSlopeIntercept(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:MDISC|MDIFF|mirt|MIRT|item\s+response|graded\s+response|2PL|3PL|GRM|GPCM|slope|discrimination|intercept)\b/i.test(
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

    const prevSpanner = i > 0 && lines[i - 1]?.includes("\t") ? (lines[i - 1] ?? "") : "";
    const nextLine = i + 1 < lines.length && lines[i + 1]?.includes("\t") ? (lines[i + 1] ?? "") : "";
    if (nextLine && /\b(?:a\s*1|a\s*2|d\s*1|b\s*1|MDISC|MDIFF)\b/i.test(nextLine) && !/\d+\.\d+/.test(nextLine)) {
      continue;
    }
    const ctx = lines.slice(Math.max(0, i - 5), i + 1).join(" ");
    const isIrtCtx =
      /\b(?:MDISC|MDIFF|mirt|MIRT|item\s+response|IRT|2PL|3PL|GRM|GPCM|graded\s+response|polytomous|dichotomous|discrimination)\b/i.test(
        ctx,
      );
    if (!isIrtCtx) continue;
    if (/\b(?:recovery|RMSE|MAD|bias|simulation|criterion|convergence|growth\s+curve|LGM|regression\s+path|Est\.\/SE|distractor|response\s+frequencies)\b/i.test(ctx)) {
      continue;
    }
    const hasAlphaGrid =
      hdr.some((h) => /^A$/i.test(h)) &&
      hdr.some((h) => /^B$/i.test(h)) &&
      hdr.some((h) => /^C$/i.test(h)) &&
      hdr.some((h) => /^D$/i.test(h));
    if (hasAlphaGrid) continue;
    if (hdr.some((h) => /^(?:regression\s+path|est\.?\/se|key|distractor)$/i.test(h))) continue;

    const mdiscCol = hdr.findIndex((h) => /^MDISC(?:\s*\([^)]*\))?$/i.test(h));
    const mdiffCols: Array<{ col: number; idx: string }> = [];
    const slopeCols: Array<{ col: number; idx: string }> = [];
    const dCols: Array<{ col: number; idx: string }> = [];
    const bCols: Array<{ col: number; idx: string }> = [];

    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      const mdM = h.match(/^MDIFF\s*_?\s*(\d+)?(?:\s*\([^)]*\))?$/i);
      if (mdM) {
        mdiffCols.push({ col: c, idx: mdM[1] ?? "" });
        continue;
      }
      const aM = h.match(/^(?:a\s*_?\s*(\d*)|slope\s*(\d*)|discrimination\s*\(?a\s*_?\s*(\d*)\)?)$/i);
      if (aM && !/^a\s*\(/i.test(h) && !/^A$/.test(h)) {
        slopeCols.push({ col: c, idx: aM[1] || aM[2] || aM[3] || "" });
        continue;
      }
      const dM = h.match(/^(?:d\s*_?\s*(\d*)|intercept\s*\(?d?\s*_?\s*(\d*)\)?)$/i);
      if (dM && !/^df$/i.test(h) && !/^D$/.test(h)) {
        dCols.push({ col: c, idx: dM[1] || dM[2] || "" });
        continue;
      }
      const bM = h.match(/^(?:b\s*_?\s*(\d*)|difficulty\s*\(?b\s*_?\s*(\d*)\)?)$/i);
      if (bM && !/^B$/.test(h)) {
        bCols.push({ col: c, idx: bM[1] || bM[2] || "" });
      }
    }

    if (mdiscCol !== -1 && slopeCols.length < 2 && /discrimination|slope/i.test(prevSpanner)) {
      const spCells = prevSpanner.split("\t").map((c) => c.trim());
      let inDiscSpan = false;
      for (let c = 1; c < mdiscCol; c++) {
        const sp = spCells[c] ?? "";
        if (/discrimination|slope/i.test(sp)) inDiscSpan = true;
        else if (sp && !/discrimination|slope/i.test(sp)) inDiscSpan = false;
        if (inDiscSpan && hdr[c] && !/^(?:item|id|#|no\.?)$/i.test(hdr[c] ?? "")) {
          slopeCols.push({ col: c, idx: String(slopeCols.length + 1) });
        }
      }
    }

    if (
      mdiscCol === -1 &&
      !(slopeCols.length === 1 && dCols.length >= 1 && bCols.length >= 1)
    ) {
      continue;
    }

    const dataRows: Array<{ r: number; line: string; cells: string[]; label: string }> = [];
    for (let r = i + 1; r < Math.min(lines.length, i + 160); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      if (cells.length < 2) continue;
      const label = cells[0] || `Row ${r - i}`;
      if (isSummaryRow(label)) continue;
      dataRows.push({ r, line: rl, cells, label });
    }
    if (dataRows.length === 0) continue;

    if (mdiscCol !== -1) {
      for (const row of dataRows) {
        const repMdisc = parseLeadingNum(row.cells[mdiscCol] ?? "");
        if (!repMdisc) continue;
        if (repMdisc.val < -0.005) {
          const key = `mdisc-neg:${row.label}:${repMdisc.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-irt-si-${findings.length + 1}`,
              detector: "psych_irt_slope_intercept",
              label: `Negative MIRT MDISC (${row.label})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `MDISC = ${repMdisc.raw}`,
              computed: "MDISC = √(Σ a_j²) ≥ 0",
              explanation: `Multidimensional discrimination MDISC is a Euclidean norm √(Σ a_j²) and cannot be negative (reported ${repMdisc.raw}).`,
              assumption: "Applies to Reckase (2009) / mirt compensatory multidimensional IRT MDISC.",
            });
          }
        }
      }

      if (slopeCols.length >= 2) {
        const mdiscChecks: Array<{
          row: (typeof dataRows)[number];
          rep: NumVal;
          lo: number;
          hi: number;
          mid: number;
          slopes: NumVal[];
          dScaledMatch: boolean;
        }> = [];
        for (const row of dataRows) {
          const rep = parseLeadingNum(row.cells[mdiscCol] ?? "");
          if (!rep || rep.val < 0 || rep.val > 50) continue;
          const slopes: NumVal[] = [];
          let bad = false;
          for (const sc of slopeCols) {
            const rawCell = (row.cells[sc.col] ?? "").trim();
            if (!rawCell || rawCell === "-" || rawCell === "—" || rawCell === "–") {
              slopes.push({ val: 0, raw: "0", decimals: 2, halfUlp: 0, isPercent: false });
              continue;
            }
            const parsed = parseLeadingNum(rawCell);
            if (!parsed || Math.abs(parsed.val) > 50) {
              bad = true;
              break;
            }
            slopes.push(parsed);
          }
          if (bad || slopes.every((s) => s.val === 0)) continue;
          const mid = computeMirtMdisc(slopes.map((s) => s.val));
          const lo = computeMirtMdisc(
            slopes.map((s) => Math.max(0, Math.abs(s.val) - s.halfUlp)),
          );
          const hi = computeMirtMdisc(
            slopes.map((s) => Math.abs(s.val) + s.halfUlp),
          );
          const dScaledMatch =
            Math.abs(rep.val - mid / 1.702) <= Math.max(0.05, rep.halfUlp + 0.03 * mid) ||
            Math.abs(rep.val - mid * 1.702) <= Math.max(0.05, rep.halfUlp + 0.03 * mid);
          mdiscChecks.push({ row, rep, lo, hi, mid, slopes, dScaledMatch });
        }

        const totalValid = mdiscChecks.length;
        const exactOk = mdiscChecks.filter(
          (c) =>
            c.rep.val + c.rep.halfUlp >= c.lo - Math.max(0.04, 0.02 * c.mid) &&
            c.rep.val - c.rep.halfUlp <= c.hi + Math.max(0.04, 0.02 * c.mid),
        ).length;
        const dScaledCount = mdiscChecks.filter((c) => c.dScaledMatch).length;
        const isDscaledTable = totalValid >= 3 && dScaledCount / totalValid >= 0.7;
        const isObliqueTable =
          totalValid >= 4 &&
          exactOk / totalValid < 0.35 &&
          /oblique|correlated|promax|oblimin|geomin|covar/i.test(ctx);

        if (!isDscaledTable && !isObliqueTable) {
          for (const c of mdiscChecks) {
            const tol = Math.max(0.05, 0.025 * c.mid);
            if (
              c.rep.val + c.rep.halfUlp < c.lo - tol ||
              c.rep.val - c.rep.halfUlp > c.hi + tol
            ) {
              const key = `mdisc:${c.row.label}:${c.rep.raw}:${c.mid.toFixed(2)}`;
              if (!seen.has(key)) {
                seen.add(key);
                const slopeStr = c.slopes
                  .filter((s) => s.val !== 0)
                  .map((s) => s.raw)
                  .join(", ");
                findings.push({
                  id: `psych-irt-si-${findings.length + 1}`,
                  detector: "psych_irt_slope_intercept",
                  label: `MIRT MDISC contradicts √(Σ a_j²) (${c.row.label})`,
                  severity: Math.abs(c.rep.val - c.mid) > 0.25 ? "CRITICAL" : "HIGH",
                  excerpt: c.row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `MDISC = ${c.rep.raw} (a = [${slopeStr}])`,
                  computed: `MDISC = √(Σ a_j²) = ${c.mid.toFixed(3)}`,
                  explanation: `From printed slopes a = [${slopeStr}], Reckase's multidimensional discrimination is √(Σ a_j²) = ${c.mid.toFixed(3)}, contradicting reported MDISC = ${c.rep.raw}.`,
                  assumption:
                    "Applies to compensatory MIRT where MDISC = √(Σ a_j²) on the same slope scaling metric.",
                });
              }
            }
          }
        }
      }

      if (dCols.length >= 1 && mdiffCols.length >= 1) {
        const pairs: Array<{ dCol: number; mdiffCol: number; tag: string }> = [];
        if (dCols.length === 1 && mdiffCols.length === 1) {
          const d0 = dCols[0];
          const m0 = mdiffCols[0];
          if (d0 && m0) pairs.push({ dCol: d0.col, mdiffCol: m0.col, tag: "MDIFF" });
        } else {
          for (const mc of mdiffCols) {
            if (mc.idx) {
              const matchD = dCols.find((dc) => dc.idx === mc.idx);
              if (matchD) {
                pairs.push({ dCol: matchD.col, mdiffCol: mc.col, tag: `MDIFF${mc.idx}` });
              }
            }
          }
        }

        if (pairs.length > 0) {
          let negSignMatches = 0;
          let posSignMatches = 0;
          const evaluated: Array<{
            row: (typeof dataRows)[number];
            tag: string;
            d: NumVal;
            mdisc: NumVal;
            rep: NumVal;
            negInt: { lo: number; hi: number; mid: number };
            posInt: { lo: number; hi: number; mid: number };
          }> = [];

          for (const row of dataRows) {
            const mdisc = parseLeadingNum(row.cells[mdiscCol] ?? "");
            if (!mdisc || mdisc.val <= 0.1 || mdisc.val > 50) continue;
            for (const pair of pairs) {
              const d = parseLeadingNum(row.cells[pair.dCol] ?? "");
              const rep = parseLeadingNum(row.cells[pair.mdiffCol] ?? "");
              if (!d || !rep || Math.abs(d.val) > 50 || Math.abs(rep.val) > 50) continue;
              const negInt = ratioInterval(d, mdisc, true);
              const posInt = ratioInterval(d, mdisc, false);
              if (!negInt || !posInt) continue;
              const tol = Math.max(0.06, 0.03 * Math.abs(negInt.mid));
              const matchesNeg =
                rep.val + rep.halfUlp >= negInt.lo - tol &&
                rep.val - rep.halfUlp <= negInt.hi + tol;
              const matchesPos =
                rep.val + rep.halfUlp >= posInt.lo - tol &&
                rep.val - rep.halfUlp <= posInt.hi + tol;
              if (Math.abs(negInt.mid) >= 0.2) {
                if (matchesNeg && !matchesPos) negSignMatches++;
                if (matchesPos && !matchesNeg) posSignMatches++;
              }
              evaluated.push({ row, tag: pair.tag, d, mdisc, rep, negInt, posInt });
            }
          }

          const signConvNeg = negSignMatches >= 3 && negSignMatches > posSignMatches * 2;
          const signConvPos = posSignMatches >= 3 && posSignMatches > negSignMatches * 2;

          for (const ev of evaluated) {
            const tol = Math.max(0.06, 0.03 * Math.abs(ev.negInt.mid));
            const okNeg =
              ev.rep.val + ev.rep.halfUlp >= ev.negInt.lo - tol &&
              ev.rep.val - ev.rep.halfUlp <= ev.negInt.hi + tol;
            const okPos =
              ev.rep.val + ev.rep.halfUlp >= ev.posInt.lo - tol &&
              ev.rep.val - ev.rep.halfUlp <= ev.posInt.hi + tol;
            const magnitudeWrong = !okNeg && !okPos;
            const signFlip =
              (signConvNeg && !okNeg && okPos && Math.abs(ev.negInt.mid) >= 0.25) ||
              (signConvPos && !okPos && okNeg && Math.abs(ev.posInt.mid) >= 0.25);

            if (magnitudeWrong || signFlip) {
              const expected = signConvPos ? ev.posInt.mid : ev.negInt.mid;
              const key = `mdiff:${ev.row.label}:${ev.tag}:${ev.d.raw}:${ev.mdisc.raw}:${ev.rep.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-irt-si-${findings.length + 1}`,
                  detector: "psych_irt_slope_intercept",
                  label: `MIRT ${ev.tag} contradicts −d / MDISC (${ev.row.label})`,
                  severity: Math.abs(ev.rep.val - expected) > 0.3 ? "CRITICAL" : "HIGH",
                  excerpt: ev.row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `d = ${ev.d.raw}, MDISC = ${ev.mdisc.raw}, ${ev.tag} = ${ev.rep.raw}`,
                  computed: `${ev.tag} = −d / MDISC = ${ev.negInt.mid.toFixed(3)}`,
                  explanation: `From intercept d = ${ev.d.raw} and MDISC = ${ev.mdisc.raw}, multidimensional difficulty −d / MDISC = ${ev.negInt.mid.toFixed(3)}, contradicting reported ${ev.tag} = ${ev.rep.raw}.`,
                  assumption:
                    "Applies to MIRT slope–intercept parameterization where MDIFF = −d / MDISC.",
                });
              }
            }
          }
        }
      }
    }

    if (slopeCols.length === 1 && dCols.length >= 1 && bCols.length >= 1) {
      const aCol = slopeCols[0]?.col ?? -1;
      const pairs: Array<{ dCol: number; bCol: number; tag: string }> = [];
      if (dCols.length === 1 && bCols.length === 1) {
        const d0 = dCols[0];
        const b0 = bCols[0];
        if (d0 && b0) pairs.push({ dCol: d0.col, bCol: b0.col, tag: "b" });
      } else {
        for (const bc of bCols) {
          if (bc.idx) {
            const matchD = dCols.find((dc) => dc.idx === bc.idx);
            if (matchD) {
              pairs.push({ dCol: matchD.col, bCol: bc.col, tag: `b${bc.idx}` });
            }
          }
        }
      }

      if (aCol !== -1 && pairs.length > 0) {
        let negMatches = 0;
        let posMatches = 0;
        const rowsEval: Array<{
          row: (typeof dataRows)[number];
          tag: string;
          a: NumVal;
          d: NumVal;
          b: NumVal;
          negInt: { lo: number; hi: number; mid: number };
          posInt: { lo: number; hi: number; mid: number };
        }> = [];

        for (const row of dataRows) {
          const a = parseLeadingNum(row.cells[aCol] ?? "");
          if (!a || Math.abs(a.val) <= 0.1 || Math.abs(a.val) > 50) continue;
          for (const pair of pairs) {
            const d = parseLeadingNum(row.cells[pair.dCol] ?? "");
            const b = parseLeadingNum(row.cells[pair.bCol] ?? "");
            if (!d || !b || Math.abs(d.val) > 50 || Math.abs(b.val) > 50) continue;
            const negInt = ratioInterval(d, a, true);
            const posInt = ratioInterval(d, a, false);
            if (!negInt || !posInt) continue;
            const tol = Math.max(0.06, 0.03 * Math.abs(negInt.mid));
            const okNeg =
              b.val + b.halfUlp >= negInt.lo - tol && b.val - b.halfUlp <= negInt.hi + tol;
            const okPos =
              b.val + b.halfUlp >= posInt.lo - tol && b.val - b.halfUlp <= posInt.hi + tol;
            if (Math.abs(negInt.mid) >= 0.2) {
              if (okNeg && !okPos) negMatches++;
              if (okPos && !okNeg) posMatches++;
            }
            rowsEval.push({ row, tag: pair.tag, a, d, b, negInt, posInt });
          }
        }

        const tableNeg = negMatches >= 3 && negMatches > posMatches * 2;
        const tablePos = posMatches >= 3 && posMatches > negMatches * 2;

        for (const ev of rowsEval) {
          const tol = Math.max(0.06, 0.03 * Math.abs(ev.negInt.mid));
          const okNeg =
            ev.b.val + ev.b.halfUlp >= ev.negInt.lo - tol &&
            ev.b.val - ev.b.halfUlp <= ev.negInt.hi + tol;
          const okPos =
            ev.b.val + ev.b.halfUlp >= ev.posInt.lo - tol &&
            ev.b.val - ev.b.halfUlp <= ev.posInt.hi + tol;
          const magErr = !okNeg && !okPos;
          const signErr =
            (tableNeg && !okNeg && okPos && Math.abs(ev.negInt.mid) >= 0.25) ||
            (tablePos && !okPos && okNeg && Math.abs(ev.posInt.mid) >= 0.25);

          if (magErr || signErr) {
            const expVal = tablePos ? ev.posInt.mid : ev.negInt.mid;
            const key = `uni-b:${ev.row.label}:${ev.tag}:${ev.a.raw}:${ev.d.raw}:${ev.b.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-irt-si-${findings.length + 1}`,
                detector: "psych_irt_slope_intercept",
                label: `IRT difficulty ${ev.tag} contradicts −d / a (${ev.row.label})`,
                severity: Math.abs(ev.b.val - expVal) > 0.3 ? "CRITICAL" : "HIGH",
                excerpt: ev.row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `a = ${ev.a.raw}, d = ${ev.d.raw}, ${ev.tag} = ${ev.b.raw}`,
                computed: `${ev.tag} = −d / a = ${ev.negInt.mid.toFixed(3)}`,
                explanation: `In slope–intercept IRT parameterization (mirt), difficulty equals b = −d / a = −(${ev.d.raw}) / ${ev.a.raw} = ${ev.negInt.mid.toFixed(3)}, contradicting printed ${ev.tag} = ${ev.b.raw}.`,
                assumption:
                  "Applies to unidimensional 2PL/3PL/GRM/GPCM items where a is slope, d is intercept, and b is difficulty on the same θ metric.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanIrtLoadingA(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:item\s+response|IRT|mirt|IRTPRO|2PL|3PL|GRM|graded\s+response|discrimination|communality|factor\s+loading|F1)\b/i.test(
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

    const prevSpanner = i > 0 && lines[i - 1]?.includes("\t") ? (lines[i - 1] ?? "") : "";
    const nextLine = i + 1 < lines.length && lines[i + 1]?.includes("\t") ? (lines[i + 1] ?? "") : "";
    if (
      nextLine &&
      /\b(?:F\s*1|F\s*2|a\s*1|a\s*2|h\s*[2²]|λ\s*1|λ\s*2)\b/i.test(nextLine) &&
      !/\d+\.\d+/.test(nextLine)
    ) {
      continue;
    }

    const ctx = lines.slice(Math.max(0, i - 5), i + 1).join(" ");
    if (
      !/\b(?:item\s+response|IRT|mirt|IRTPRO|2PL|3PL|GRM|GPCM|graded\s+response|discrimination|difficulty|threshold)\b/i.test(
        ctx,
      )
    ) {
      continue;
    }
    const separateEfaSpan =
      /\b(?:EFA|CFA|factor\s+analysis)\b/i.test(prevSpanner) &&
      /\b(?:IRT|GRM|2PL|3PL|graded|graduated|response\s+model)\b/i.test(prevSpanner);
    const hasAlphaGrid =
      hdr.some((h) => /^A$/.test(h)) &&
      hdr.some((h) => /^B$/.test(h)) &&
      hdr.some((h) => /^C$/.test(h));
    if (hasAlphaGrid) continue;
    const hasBThresh = hdr.some((h) => /^b\s*_?\s*[12]$/i.test(h));

    const aCols: number[] = [];
    const lamCols: number[] = [];
    const h2Cols: number[] = [];
    let hasMultiFactor = false;

    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      if (/^(?:a\s*2|a\s*3|f\s*2|f\s*3|factor\s*2|factor\s*loading\s*\(f\s*2\)|λ\s*2|lambda\s*2)$/i.test(h)) {
        hasMultiFactor = true;
      }
      if (
        /^(?:a|a\s*1|slope|discrimination(?:\s*\(a\))?)$/i.test(h) &&
        (!/^A$/.test(h) || hasBThresh)
      ) {
        aCols.push(c);
      } else if (
        /^(?:f\s*1|λ|λ\s*1|lambda|factor\s*loading(?:\s*\((?:λ|f\s*1)\))?|loading(?:\s*\((?:λ|f\s*1)\))?|irt\s*loading|standardized\s*loading)$/i.test(
          h,
        )
      ) {
        lamCols.push(c);
      } else if (/^(?:h\s*[2²]|communality(?:\s*\(h\s*[2²]\))?|commonality)$/i.test(h)) {
        h2Cols.push(c);
      }
    }

    if (hasMultiFactor) continue;
    if (lamCols.length > 1 || h2Cols.length > 1) continue;
    const lamCol = lamCols.length === 1 ? (lamCols[0] ?? -1) : -1;
    const aCol = aCols.length === 1 ? (aCols[0] ?? -1) : -1;
    const h2Col = h2Cols.length === 1 ? (h2Cols[0] ?? -1) : -1;
    if (lamCol === -1 && !(aCol !== -1 && h2Col !== -1)) continue;
    if (lamCol !== -1 && aCol === -1 && h2Col === -1) continue;
    const hasFactorCol = hdr.some((h) => /^(?:factor(?:\s*name)?|subscale|dimension|domain)$/i.test(h));

    const dataRows: Array<{
      line: string;
      cells: string[];
      label: string;
      lam: NumVal | null;
      a: NumVal | null;
      h2: NumVal | null;
    }> = [];

    for (let r = i + 1; r < Math.min(lines.length, i + 160); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      if (cells.length < 3) continue;
      const label = cells[0] || `Row ${r - i}`;
      if (isSummaryRow(label)) continue;
      const lam = lamCol !== -1 ? parseLeadingNum(cells[lamCol] ?? "") : null;
      const a = aCol !== -1 ? parseLeadingNum(cells[aCol] ?? "") : null;
      const h2 = h2Col !== -1 ? parseLeadingNum(cells[h2Col] ?? "") : null;
      if (!lam && !(a && h2)) continue;
      dataRows.push({ line: rl, cells, label, lam, a, h2 });
    }
    if (dataRows.length === 0) continue;

    if (lamCol !== -1 && h2Col !== -1 && !hasFactorCol) {
      for (const row of dataRows) {
        if (!row.lam || !row.h2) continue;
        if (Math.abs(row.lam.val) > 1.005) continue;
        const lLo = Math.max(0, Math.abs(row.lam.val) - row.lam.halfUlp);
        const lHi = Math.abs(row.lam.val) + row.lam.halfUlp;
        const h2Lo = lLo * lLo;
        const h2Hi = lHi * lHi;
        const h2Mid = row.lam.val * row.lam.val;
        if (
          row.h2.val > 1.005 ||
          row.h2.val < -0.005 ||
          row.h2.val + row.h2.halfUlp < h2Lo - 0.025 ||
          row.h2.val - row.h2.halfUlp > h2Hi + 0.025
        ) {
          const key = `h2:${row.label}:${row.lam.raw}:${row.h2.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-irt-la-${findings.length + 1}`,
              detector: "psych_irt_loading_a",
              label: `IRT communality h² contradicts λ² (${row.label})`,
              severity: Math.abs(row.h2.val - h2Mid) > 0.08 ? "CRITICAL" : "HIGH",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `λ = ${row.lam.raw}, h² = ${row.h2.raw}`,
              computed: `h² = λ² = ${h2Mid.toFixed(3)}`,
              explanation: `In a unidimensional IRT/factor solution, communality equals h² = λ² = (${row.lam.raw})² = ${h2Mid.toFixed(3)}, contradicting reported h² = ${row.h2.raw}.`,
              assumption:
                "Applies to unidimensional standardized factor loading λ (or F1) and communality h² = λ².",
            });
          }
        }
      }
    }

    if (lamCol === -1 && aCol !== -1 && h2Col !== -1 && !hasFactorCol) {
      const ahRows = dataRows.filter(
        (r): r is typeof r & { a: NumVal; h2: NumVal } =>
          r.a !== null && r.h2 !== null && Math.abs(r.a.val) <= 30 && r.h2.val >= -0.05 && r.h2.val <= 1.25,
      );
      if (ahRows.length >= 2) {
        const dMatch = LOGISTIC_D_CONSTANTS.map((c) => {
          let ok = 0;
          for (const r of ahRows) {
            const lLo = computeIrtLoadingFromA(Math.max(0, Math.abs(r.a.val) - r.a.halfUlp), c.d);
            const lHi = computeIrtLoadingFromA(Math.abs(r.a.val) + r.a.halfUlp, c.d);
            if (
              r.h2.val + r.h2.halfUlp >= lLo * lLo - 0.035 &&
              r.h2.val - r.h2.halfUlp <= lHi * lHi + 0.035
            ) {
              ok++;
            }
          }
          return { ...c, ok };
        });
        dMatch.sort((x, y) => y.ok - x.ok);
        const bestD = dMatch[0];
        if (bestD && (ahRows.length < 4 || bestD.ok / ahRows.length >= 0.6)) {
          const active =
            ahRows.length >= 4 && bestD.ok / ahRows.length >= 0.7 ? [bestD] : [...LOGISTIC_D_CONSTANTS];
          for (const r of ahRows) {
            let matched = false;
            let closestDist = Number.POSITIVE_INFINITY;
            let closestH2 = Number.NaN;
            let closestName = "D=1.702";
            for (const c of active) {
              const lLo = computeIrtLoadingFromA(Math.max(0, Math.abs(r.a.val) - r.a.halfUlp), c.d);
              const lHi = computeIrtLoadingFromA(Math.abs(r.a.val) + r.a.halfUlp, c.d);
              const hMid = computeIrtLoadingFromA(r.a.val, c.d) ** 2;
              if (
                r.h2.val + r.h2.halfUlp >= lLo * lLo - 0.04 &&
                r.h2.val - r.h2.halfUlp <= lHi * lHi + 0.04
              ) {
                matched = true;
                break;
              }
              const dist = Math.abs(r.h2.val - hMid);
              if (dist < closestDist) {
                closestDist = dist;
                closestH2 = hMid;
                closestName = c.name;
              }
            }
            if (!matched && Number.isFinite(closestH2)) {
              const key = `a-h2:${r.label}:${r.a.raw}:${r.h2.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-irt-la-${findings.length + 1}`,
                  detector: "psych_irt_loading_a",
                  label: `IRT communality h² contradicts discrimination a (${r.label})`,
                  severity: closestDist > 0.1 ? "CRITICAL" : "HIGH",
                  excerpt: r.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `a = ${r.a.raw}, h² = ${r.h2.raw}`,
                  computed: `h² = a² / (D² + a²) = ${closestH2.toFixed(3)} (${closestName})`,
                  explanation: `From unidimensional IRT discrimination a = ${r.a.raw}, implied communality h² = a² / (D² + a²) = ${closestH2.toFixed(3)} (${closestName}), contradicting reported h² = ${r.h2.raw}.`,
                  assumption: "Applies to unidimensional IRT discrimination a and communality h².",
                });
              }
            }
          }
        }
      }
    }

    if (lamCol !== -1 && aCol !== -1 && !separateEfaSpan) {
      const aRows = dataRows.filter(
        (r): r is typeof r & { a: NumVal; lam: NumVal } =>
          r.a !== null && r.lam !== null && Math.abs(r.a.val) <= 30 && Math.abs(r.lam.val) <= 1.25,
      );
      if (aRows.length === 0) continue;

      const dMatchCounts = LOGISTIC_D_CONSTANTS.map((c) => {
        let ok = 0;
        for (const r of aRows) {
          const aLo = r.a.val - r.a.halfUlp;
          const aHi = r.a.val + r.a.halfUlp;
          const vLo = computeIrtLoadingFromA(aLo, c.d);
          const vHi = computeIrtLoadingFromA(aHi, c.d);
          const lo = Math.min(vLo, vHi);
          const hi = Math.max(vLo, vHi);
          if (
            r.lam.val + r.lam.halfUlp >= lo - 0.03 &&
            r.lam.val - r.lam.halfUlp <= hi + 0.03
          ) {
            ok++;
          }
        }
        return { ...c, ok };
      });

      dMatchCounts.sort((x, y) => y.ok - x.ok);
      const bestD = dMatchCounts[0];
      const hasExactDMatch =
        bestD !== undefined &&
        ((aRows.length >= 4 && bestD.ok / aRows.length >= 0.6) ||
          (aRows.length < 4 && (h2Col !== -1 || /\bmirt\b|\bIRTPRO\b|\bF1\b/i.test(ctx))));

      const isExplicitIrtConversion =
        hasExactDMatch ||
        h2Col !== -1 ||
        /\bmirt\b|\bIRTPRO\b|\bF1\b|slope\s*to\s*loading/i.test(ctx);

      if (!isExplicitIrtConversion) continue;

      const activeConstants =
        bestD && aRows.length >= 4 && bestD.ok / aRows.length >= 0.7
          ? [bestD]
          : [...LOGISTIC_D_CONSTANTS];

      for (const r of aRows) {
        if (Math.abs(r.lam.val) > 1.005) {
          const key = `lam-oob:${r.label}:${r.lam.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-irt-la-${findings.length + 1}`,
              detector: "psych_irt_loading_a",
              label: `IRT standardized factor loading |λ| > 1 (${r.label})`,
              severity: "CRITICAL",
              excerpt: r.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `a = ${r.a.raw}, λ = ${r.lam.raw}`,
              computed: `|λ| = |a / √(D² + a²)| < 1`,
              explanation: `A standardized IRT factor loading λ = a / √(D² + a²) is strictly bounded in (−1, 1), contradicting printed λ = ${r.lam.raw}.`,
              assumption: "Applies to standardized 2PL/GRM factor loadings derived from IRT slopes.",
            });
          }
          continue;
        }

        let matchedAny = false;
        let closestDist = Number.POSITIVE_INFINITY;
        let closestVal = Number.NaN;
        let closestName = "D=1.702";
        const tol = 0.04;

        for (const c of activeConstants) {
          const aLo = r.a.val - r.a.halfUlp;
          const aHi = r.a.val + r.a.halfUlp;
          const vLo = computeIrtLoadingFromA(aLo, c.d);
          const vHi = computeIrtLoadingFromA(aHi, c.d);
          const vMid = computeIrtLoadingFromA(r.a.val, c.d);
          const lo = Math.min(vLo, vHi);
          const hi = Math.max(vLo, vHi);
          if (
            r.lam.val + r.lam.halfUlp >= lo - tol &&
            r.lam.val - r.lam.halfUlp <= hi + tol
          ) {
            matchedAny = true;
            break;
          }
          const dist = Math.abs(r.lam.val - vMid);
          if (dist < closestDist) {
            closestDist = dist;
            closestVal = vMid;
            closestName = c.name;
          }
        }

        if (!matchedAny && Number.isFinite(closestVal)) {
          const key = `lam-a:${r.label}:${r.a.raw}:${r.lam.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            const l1702 = computeIrtLoadingFromA(r.a.val, 1.702);
            const lPi = computeIrtLoadingFromA(r.a.val, Math.PI / Math.sqrt(3));
            const l1 = computeIrtLoadingFromA(r.a.val, 1.0);
            findings.push({
              id: `psych-irt-la-${findings.length + 1}`,
              detector: "psych_irt_loading_a",
              label: `IRT loading λ contradicts discrimination a (${r.label})`,
              severity: closestDist > 0.12 ? "CRITICAL" : "HIGH",
              excerpt: r.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `a = ${r.a.raw}, λ = ${r.lam.raw}`,
              computed: `λ = ${l1702.toFixed(3)} (D=1.702), ${lPi.toFixed(3)} (D=π/√3), ${l1.toFixed(3)} (D=1.0)`,
              explanation: `From unidimensional IRT discrimination a = ${r.a.raw}, the implied standardized loading λ = a / √(D² + a²) is ${closestVal.toFixed(3)} (${closestName}), contradicting reported λ = ${r.lam.raw} across standard logistic and probit scalings.`,
              assumption:
                "Applies when λ (or F1) and a come from the same unidimensional 2PL/GRM IRT solution.",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanIrtMarginalRel(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:(?:marginal|empirical|conditional|IRT)\s+reliab(?:ility)?|test\s+information|TIF|mirt|item\s+response)\b/i.test(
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

    const ctx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
    const relCol = hdr.findIndex((h) =>
      /^(?:(?:conditional|marginal|empirical|irt|theta)\s*reliab(?:ility)?|r\s*_?\s*xx(?:\s*\(θ\))?|ρ\s*\(θ\)|reliab(?:ility)?(?:\s*\(θ\))?)$/i.test(
        h,
      ),
    );
    const infoCol = hdr.findIndex((h) =>
      /^(?:(?:test\s+)?information(?:\s*\(I\(θ\)\))?|I\s*\(θ\)|TIF(?:\s*\(θ\))?)$/i.test(h),
    );
    const seCol = hdr.findIndex((h) =>
      /^(?:SE(?:\s*\(θ\))?|SEM(?:\s*\(θ\))?|standard\s+error(?:\s*\(θ\))?|mean\s+SE(?:\s*\(θ\))?)$/i.test(
        h,
      ),
    );
    const thetaCol = hdr.findIndex((h) => /^(?:θ|theta|ability|trait\s*level)$/i.test(h));

    if (relCol === -1) continue;
    const relHdr = hdr[relCol] ?? "";
    const isIrtTable =
      infoCol !== -1 ||
      thetaCol !== -1 ||
      /marginal|empirical|conditional|irt|theta|θ/i.test(relHdr) ||
      /\b(?:IRT|item\s+response|mirt|graded\s+response|test\s+information|CAT)\b/i.test(ctx);
    if (!isIrtTable) continue;

    const seHdr = seCol !== -1 ? (hdr[seCol] ?? "") : "";
    const isMeanSe = /\b(?:mean|average|avg)\b/i.test(seHdr);
    const isSummary = /marginal|empirical/i.test(relHdr);
    const isTscoreScale = /\bT-?score\b|\bSD\s*=\s*10\b|\bmean\s*=\s*50\b/i.test(ctx);

    for (let r = i + 1; r < Math.min(lines.length, i + 120); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const rel = parseLeadingNum(cells[relCol] ?? "");
      if (!rel) continue;
      const rowLabel = cells[0] || `Row ${r - i}`;

      if (!rel.isPercent && (rel.val > 1.005 || rel.val < -0.005)) {
        const isMarginalOrEmp = /marginal|empirical/i.test(relHdr);
        if (rel.val > 1.005 && rel.val < 10) {
          const key = `mrel-oob:${rowLabel}:${rel.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-irt-mrel-${findings.length + 1}`,
              detector: "psych_irt_marginal_rel",
              label: `IRT reliability exceeds 1.0 (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${relHdr} = ${rel.raw}`,
              computed: "r_xx ∈ [0, 1]",
              explanation: `IRT reliability (${relHdr}) is a proportion of variance bounded in [0, 1]; reported value ${rel.raw} exceeds 1.`,
              assumption: "Applies to marginal, empirical, and conditional IRT reliability on a [0, 1] scale.",
            });
          }
          continue;
        }
        if (isMarginalOrEmp && rel.val < -0.005) {
          const key = `mrel-neg:${rowLabel}:${rel.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-irt-mrel-${findings.length + 1}`,
              detector: "psych_irt_marginal_rel",
              label: `Negative IRT ${relHdr} (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${relHdr} = ${rel.raw}`,
              computed: "r_xx ∈ [0, 1]",
              explanation: `Marginal/empirical IRT reliability cannot be negative (reported ${rel.raw}).`,
              assumption: "Applies to marginal or empirical IRT reliability.",
            });
          }
          continue;
        }
      }

      if (rel.isPercent || rel.val < 0 || rel.val > 1.005) continue;

      if (infoCol !== -1 && !isSummary && !isTscoreScale) {
        const info = parseLeadingNum(cells[infoCol] ?? "");
        if (info && info.val > 1.05 && info.val < 500) {
          const iLo = Math.max(1.0001, info.val - info.halfUlp);
          const iHi = info.val + info.halfUlp;
          const aLo = computeIrtConditionalRelFromInfo(iLo);
          const aHi = computeIrtConditionalRelFromInfo(iHi);
          const aMid = computeIrtConditionalRelFromInfo(info.val);
          const bLo = iLo / (iLo + 1);
          const bHi = iHi / (iHi + 1);
          const bMid = info.val / (info.val + 1);
          const tol = 0.04;
          const okA = rel.val + rel.halfUlp >= aLo - tol && rel.val - rel.halfUlp <= aHi + tol;
          const okB = rel.val + rel.halfUlp >= bLo - tol && rel.val - rel.halfUlp <= bHi + tol;
          if (!okA && !okB) {
            const key = `mrel-info:${rowLabel}:${info.raw}:${rel.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-irt-mrel-${findings.length + 1}`,
                detector: "psych_irt_marginal_rel",
                label: `IRT conditional reliability contradicts I(θ) (${rowLabel})`,
                severity: Math.min(Math.abs(rel.val - aMid), Math.abs(rel.val - bMid)) > 0.1 ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `I(θ) = ${info.raw}, r_xx(θ) = ${rel.raw}`,
                computed: `1 − 1/I(θ) = ${aMid.toFixed(3)} (or I/(I+1) = ${bMid.toFixed(3)})`,
                explanation: `On a standardized θ ~ N(0, 1) metric, test information I(θ) = ${info.raw} implies conditional reliability 1 − 1/I(θ) = ${aMid.toFixed(3)} (or I/(I+1) = ${bMid.toFixed(3)}), contradicting reported ${rel.raw}.`,
                assumption:
                  "Applies to standardized latent trait θ ~ N(0, 1) where SE(θ)² = 1/I(θ).",
              });
            }
          }
        }
      }

      if (seCol !== -1 && !isTscoreScale && (!isSummary || isMeanSe)) {
        const se = parseLeadingNum(cells[seCol] ?? "");
        if (se && se.val > 0.02 && se.val < 0.99) {
          const seLo = Math.max(0.0001, se.val - se.halfUlp);
          const seHi = se.val + se.halfUlp;
          const aLo = computeIrtConditionalRelFromSe(seHi);
          const aHi = computeIrtConditionalRelFromSe(seLo);
          const aMid = computeIrtConditionalRelFromSe(se.val);
          const bLo = 1 / (1 + seHi * seHi);
          const bHi = 1 / (1 + seLo * seLo);
          const bMid = 1 / (1 + se.val * se.val);
          const tol = 0.04;

          if (isMeanSe) {
            if (rel.val - rel.halfUlp > bHi + tol) {
              const key = `mrel-meanse:${rowLabel}:${se.raw}:${rel.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-irt-mrel-${findings.length + 1}`,
                  detector: "psych_irt_marginal_rel",
                  label: `Marginal reliability exceeds Jensen upper bound from Mean SE(θ) (${rowLabel})`,
                  severity: "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `Mean SE(θ) = ${se.raw}, Marginal r_xx = ${rel.raw}`,
                  computed: `r_xx ≤ 1 − Mean(SE)² = ${aMid.toFixed(3)} (or ≤ 1/(1+SE²) = ${bMid.toFixed(3)})`,
                  explanation: `By Jensen's inequality (E[SE²] ≥ E[SE]²) on a unit-variance θ metric, marginal reliability cannot exceed 1 − SE² = ${aMid.toFixed(3)} (or 1/(1+SE²) = ${bMid.toFixed(3)}), contradicting reported ${rel.raw}.`,
                  assumption: "Applies to standardized θ with Var(θ) = 1.",
                });
              }
            }
          } else {
            const okA = rel.val + rel.halfUlp >= aLo - tol && rel.val - rel.halfUlp <= aHi + tol;
            const okB = rel.val + rel.halfUlp >= bLo - tol && rel.val - rel.halfUlp <= bHi + tol;
            if (!okA && !okB) {
              const key = `mrel-se:${rowLabel}:${se.raw}:${rel.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-irt-mrel-${findings.length + 1}`,
                  detector: "psych_irt_marginal_rel",
                  label: `IRT conditional reliability contradicts SE(θ) (${rowLabel})`,
                  severity: Math.min(Math.abs(rel.val - aMid), Math.abs(rel.val - bMid)) > 0.1 ? "CRITICAL" : "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `SE(θ) = ${se.raw}, r_xx(θ) = ${rel.raw}`,
                  computed: `1 − SE(θ)² = ${aMid.toFixed(3)} (or 1/(1+SE²) = ${bMid.toFixed(3)})`,
                  explanation: `At SE(θ) = ${se.raw} on a standardized θ ~ N(0, 1) metric, conditional reliability is 1 − SE(θ)² = ${aMid.toFixed(3)} (or 1/(1+SE²) = ${bMid.toFixed(3)}), contradicting reported ${rel.raw}.`,
                  assumption: "Applies to conditional IRT reliability on a standardized θ ~ N(0, 1) metric.",
                });
              }
            }
          }
        }
      }
    }
  }

  const proseOobRe =
    /\b(marginal|empirical)\s+reliability\s*(?:=|was|of|:)\s*([−–—-]?\d+(?:\.\d+)?)\b(?!\.\d|\s*%)/gi;
  for (const m of norm.matchAll(proseOobRe)) {
    const kind = m[1] ?? "marginal";
    const num = parseNum(m[2] ?? "");
    if (!num) continue;
    if ((num.val > 1.005 && num.val < 10) || num.val < -0.005) {
      const key = `prose-mrel-oob:${kind}:${num.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-irt-mrel-${findings.length + 1}`,
          detector: "psych_irt_marginal_rel",
          label: `Impossible IRT ${kind} reliability outside [0, 1]`,
          severity: "CRITICAL",
          excerpt: snippetAt(norm, m.index ?? 0, m[0].length),
          reported: `${kind} reliability = ${num.raw}`,
          computed: "r_xx ∈ [0, 1]",
          explanation: `IRT ${kind} reliability is bounded in [0, 1], contradicting reported value ${num.raw}.`,
          assumption: "Applies to non-percentage marginal/empirical IRT reliability.",
        });
      }
    }
  }

  return findings;
}

function parseDifEffectLabel(raw: string): "negligible" | "moderate" | "large" | null {
  const s = raw.trim().toLowerCase();
  if (/^(?:negligible|none|no\s*dif|trivial|a)$/.test(s)) return "negligible";
  if (/^(?:moderate|medium|b)$/.test(s)) return "moderate";
  if (/^(?:large|substantial|high|c)$/.test(s)) return "large";
  return null;
}

export function scanIrtDifLr(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:DIF|differential\s+item\s+functioning|lordif|IRTPRO|Zumbo|Jodoin)\b/i.test(norm)
  ) {
    return findings;
  }

  const hasZumboGlobal = /\bZumbo\b/i.test(norm);
  const hasJodoinGlobal = /\bJodoin\b/i.test(norm);
  const hasCustomLowCutoffGlobal =
    /(?:Δ\s*R\s*[2²]|R\s*[2²]\s*(?:change|-change)|McFadden)[^.;\n]{0,60}\b0\.0[12]\b|\b[12]%\b[^.;\n]{0,40}McFadden/i.test(
      norm,
    );

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;

    const prevSpanner = i > 0 && lines[i - 1]?.includes("\t") ? (lines[i - 1] ?? "") : "";
    const ctx = lines.slice(Math.max(0, i - 6), i + 1).join(" ");
    const isDifTable =
      /\b(?:DIF|differential\s+item|lordif|IRTPRO|uniform|non-?uniform|invariance|likelihood[\s-]*ratio)\b/i.test(
        ctx,
      );
    if (!isDifTable) continue;

    const isAdjustedAll =
      /\ball\s+p[\s-]*values?\s+(?:were|are)\s+(?:adjusted|corrected|Bonferroni|Holm|FDR|Benjamini)/i.test(
        ctx,
      ) || /\b(?:permutation|Monte\s+Carlo|bootstrap)\s+p/i.test(ctx);

    const lrTriples: Array<{
      statCol: number;
      dfCol: number;
      pCol: number;
      inlineDf: boolean;
      statName: string;
    }> = [];

    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      if (/^(?:p|p[\s-]*value|pr\s*\(>?\s*chi\)|sig\.?)$/i.test(h)) continue;
      const isStat =
        /^(?:G\s*[2²]|Δ\s*G\s*[2²]|[Δ∆]?\s*(?:χ\s*[2²]|chi\s*[2²]|X\s*[2²])|LR\s*(?:χ\s*[2²]|chi\s*[2²]|stat(?:istic)?)?|LRT|Wald\s*χ\s*[2²]|(?:uniform|non-?uniform|overall|total)\s*(?:χ\s*[2²]|G\s*[2²]|LR))(?:\s*\(df\))?(?:\s*\(LRT\))?$/i.test(
          h,
        );
      if (!isStat) continue;
      if (/p[\s-]*values?/i.test(prevSpanner)) continue;

      const inlineDf = /\(df\)/i.test(h);
      let dfCol = -1;
      let pCol = -1;

      if (inlineDf) {
        for (let off = 1; off <= 2 && c + off < hdr.length; off++) {
          const nh = hdr[c + off] ?? "";
          if (/^(?:p|p[\s-]*value|sig\.?|pr\s*\(>?\s*chi\))$/i.test(nh)) {
            pCol = c + off;
            break;
          }
        }
      } else {
        for (let off = 1; off <= 3 && c + off < hdr.length; off++) {
          const nh = hdr[c + off] ?? "";
          if (
            /^(?:G\s*[2²]|Δ\s*G\s*[2²]|[Δ∆]?\s*(?:χ\s*[2²]|chi\s*[2²]|X\s*[2²])|LR|LRT|Wald\s*χ\s*[2²])(?:\s*\([^)]*\))?$/i.test(
              nh,
            )
          ) {
            break;
          }
          if (dfCol === -1 && /^(?:[Δ∆]?\s*d\.?f\.?)$/i.test(nh)) {
            dfCol = c + off;
          } else if (
            pCol === -1 &&
            /^(?:p|p[\s-]*value|sig\.?|pr\s*\(>?\s*chi\))$/i.test(nh) &&
            !/adj|corr|fdr|holm|bonf/i.test(nh)
          ) {
            pCol = c + off;
            break;
          }
        }
      }

      if (pCol !== -1 && (dfCol !== -1 || inlineDf)) {
        lrTriples.push({ statCol: c, dfCol, pCol, inlineDf, statName: h });
      }
    }

    const llConCol = hdr.findIndex((h) =>
      /^(?:LL|log[\s-]*lik(?:elihood)?)[\s_-]*(?:constrained|compact|null|0|model\s*0|base|restricted)$/i.test(
        h,
      ),
    );
    const llFreeCol = hdr.findIndex((h) =>
      /^(?:LL|log[\s-]*lik(?:elihood)?)[\s_-]*(?:free|augmented|alt|1|model\s*1|full|unconstrained)$/i.test(
        h,
      ),
    );
    const neg2LlConCol = hdr.findIndex((h) =>
      /^(?:-\s*2\s*LL|G\s*[2²])[\s_-]*(?:constrained|compact|null|0|base|restricted)$/i.test(h),
    );
    const neg2LlFreeCol = hdr.findIndex((h) =>
      /^(?:-\s*2\s*LL|G\s*[2²])[\s_-]*(?:free|augmented|alt|1|full|unconstrained)$/i.test(h),
    );
    const g2Col = hdr.findIndex((h) =>
      /^(?:G\s*[2²]|Δ\s*G\s*[2²]|[Δ∆]\s*(?:χ\s*[2²]|chi\s*[2²]|-?2LL)|LR|LRT|X\s*[2²]|χ\s*[2²])$/i.test(
        h,
      ),
    );

    const r2M1Col = hdr.findIndex((h) => /^R\s*[2²]\s*(?:_?\s*1|\(?model\s*1\)?|\(?m1\)?)$/i.test(h));
    const r2M2Col = hdr.findIndex((h) => /^R\s*[2²]\s*(?:_?\s*2|\(?model\s*2\)?|\(?m2\)?)$/i.test(h));
    const r2M3Col = hdr.findIndex((h) => /^R\s*[2²]\s*(?:_?\s*3|\(?model\s*3\)?|\(?m3\)?)$/i.test(h));
    const dr212Col = hdr.findIndex((h) =>
      /^(?:(?:McFadden(?:'s|’s)?|Nagelkerke(?:'s|’s)?)\s*(?:pseudo[\s-]*)?)?[Δ∆]?\s*R\s*[2²]\s*_?\s*12$/i.test(
        h,
      ),
    );
    const dr223Col = hdr.findIndex((h) =>
      /^(?:(?:McFadden(?:'s|’s)?|Nagelkerke(?:'s|’s)?)\s*(?:pseudo[\s-]*)?)?[Δ∆]?\s*R\s*[2²]\s*_?\s*23$/i.test(
        h,
      ),
    );
    const dr213Col = hdr.findIndex((h) =>
      /^(?:(?:McFadden(?:'s|’s)?|Nagelkerke(?:'s|’s)?)\s*(?:pseudo[\s-]*)?)?[Δ∆]?\s*R\s*[2²]\s*_?\s*13$/i.test(
        h,
      ),
    );
    const dr2GenericCol = hdr.findIndex((h) =>
      /^(?:(?:highest\s+|max\s+)?(?:Nagelkerke|McFadden)?(?:'s|’s)?\s*(?:pseudo[\s-]*)?[Δ∆]\s*R\s*[2²]|R\s*[2²][\s-]*change)$/i.test(
        h,
      ),
    );
    const effSizeCol = hdr.findIndex((h) =>
      /^(?:effect\s*size|practical\s*impact|dif\s*(?:size|magnitude|level|class(?:ification)?)|magnitude|classification)$/i.test(
        h,
      ),
    );

    const hasAdjPCol = hdr.some((h) => /\b(?:adj|corr|fdr|holm|bonf|q[\s-]*val)\b/i.test(h));
    let tableEnd = i + 1;
    while (tableEnd < Math.min(lines.length, i + 160) && (lines[tableEnd] ?? "").includes("\t")) {
      tableEnd++;
    }
    const afterCtx = lines.slice(tableEnd, Math.min(lines.length, tableEnd + 5)).join(" ");
    const postNoteAdjusted =
      !hasAdjPCol &&
      /(?:p[\s-]*values?\s+(?:were\s+|are\s+)?(?:adjusted|corrected)|adjusted\s+p[\s-]*values?|Bonferroni[\s-]*(?:adjusted|corrected|correction)|Benjamini[\s-]*Hochberg|Holm[\s-]*(?:adjusted|corrected|correction)|FDR[\s-]*(?:adjusted|corrected))/i.test(
        afterCtx,
      );

    const anyCheck =
      lrTriples.length > 0 ||
      (g2Col !== -1 &&
        ((llConCol !== -1 && llFreeCol !== -1) ||
          (neg2LlConCol !== -1 && neg2LlFreeCol !== -1))) ||
      (dr212Col !== -1 && dr223Col !== -1 && dr213Col !== -1) ||
      (r2M2Col !== -1 && r2M3Col !== -1 && (dr223Col !== -1 || dr2GenericCol !== -1)) ||
      (dr2GenericCol !== -1 && effSizeCol !== -1);

    if (!anyCheck) continue;

    for (let r = i + 1; r < Math.min(lines.length, i + 160); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      if (cells.length < 3) continue;
      const rowLabel = cells[0] || `Row ${r - i}`;
      if (isSummaryRow(rowLabel)) continue;

      if (g2Col !== -1) {
        const g2 = parseLeadingNum(cells[g2Col] ?? "");
        if (g2 && g2.val < -0.05) {
          const key = `dif-g2-neg:${rowLabel}:${g2.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-irt-dif-${findings.length + 1}`,
              detector: "psych_irt_dif_lr",
              label: `Negative IRT-LR DIF statistic (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `G² = ${g2.raw}`,
              computed: "G² = −2(LL_constrained − LL_free) ≥ 0",
              explanation: `A likelihood-ratio DIF statistic comparing nested constrained and free models cannot be negative (reported ${g2.raw}).`,
              assumption: "Applies to nested IRT likelihood-ratio DIF tests.",
            });
          }
        }
        if (g2 && llConCol !== -1 && llFreeCol !== -1) {
          const llC = parseLeadingNum(cells[llConCol] ?? "");
          const llF = parseLeadingNum(cells[llFreeCol] ?? "");
          if (llC && llF) {
            const expected = computeIrtDifG2(llC.val, llF.val);
            const tol = Math.max(0.08, 2 * (llC.halfUlp + llF.halfUlp) + g2.halfUlp);
            if (Math.abs(g2.val - expected) > tol) {
              const key = `dif-g2-ll:${rowLabel}:${llC.raw}:${llF.raw}:${g2.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-irt-dif-${findings.length + 1}`,
                  detector: "psych_irt_dif_lr",
                  label: `IRT-LR DIF G² contradicts −2(LL_constrained − LL_free) (${rowLabel})`,
                  severity: Math.abs(g2.val - expected) > 1 ? "CRITICAL" : "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `LL_c = ${llC.raw}, LL_f = ${llF.raw}, G² = ${g2.raw}`,
                  computed: `G² = −2(LL_c − LL_f) = ${expected.toFixed(3)}`,
                  explanation: `From LL_constrained = ${llC.raw} and LL_free = ${llF.raw}, −2(LL_c − LL_f) = ${expected.toFixed(3)}, contradicting reported G² = ${g2.raw}.`,
                  assumption: "Applies to nested IRT likelihood-ratio DIF tests.",
                });
              }
            }
          }
        }
        if (g2 && neg2LlConCol !== -1 && neg2LlFreeCol !== -1) {
          const dC = parseLeadingNum(cells[neg2LlConCol] ?? "");
          const dF = parseLeadingNum(cells[neg2LlFreeCol] ?? "");
          if (dC && dF) {
            const expected = dC.val - dF.val;
            const tol = Math.max(0.08, dC.halfUlp + dF.halfUlp + g2.halfUlp);
            if (Math.abs(g2.val - expected) > tol) {
              const key = `dif-g2-2ll:${rowLabel}:${dC.raw}:${dF.raw}:${g2.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-irt-dif-${findings.length + 1}`,
                  detector: "psych_irt_dif_lr",
                  label: `IRT-LR DIF G² contradicts (−2LL_c) − (−2LL_f) (${rowLabel})`,
                  severity: Math.abs(g2.val - expected) > 1 ? "CRITICAL" : "HIGH",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `−2LL_c = ${dC.raw}, −2LL_f = ${dF.raw}, G² = ${g2.raw}`,
                  computed: `G² = ${expected.toFixed(3)}`,
                  explanation: `From −2LL_constrained = ${dC.raw} and −2LL_free = ${dF.raw}, Δ(−2LL) = ${expected.toFixed(3)}, contradicting reported G² = ${g2.raw}.`,
                  assumption: "Applies to nested IRT likelihood-ratio DIF tests.",
                });
              }
            }
          }
        }
      }

      if (!isAdjustedAll && !postNoteAdjusted) {
        for (const tr of lrTriples) {
          const rawStat = (cells[tr.statCol] ?? "").trim();
          let stat: NumVal | null = null;
          let dfVal: number | null = null;
          if (tr.inlineDf) {
            const m = rawStat.match(/^([−–—-]?\d+(?:\.\d+)?)\s*\((\d+)\)$/);
            if (m?.[1] && m?.[2]) {
              stat = parseNum(m[1]);
              dfVal = Number(m[2]);
            }
          } else {
            stat = parseLeadingNum(rawStat);
            const dfParsed = parseLeadingNum(cells[tr.dfCol] ?? "");
            if (dfParsed && Number.isInteger(dfParsed.val)) dfVal = dfParsed.val;
          }
          const p = parsePVal(cells[tr.pCol] ?? "");
          if (!stat || dfVal === null || !p || dfVal < 1 || dfVal > 100 || stat.val < 0) {
            continue;
          }
          const sLo = Math.max(0, stat.val - stat.halfUlp);
          const sHi = stat.val + stat.halfUlp;
          const pMax = pFromChi2(sLo, dfVal);
          const pMin = pFromChi2(sHi, dfVal);
          const pMid = pFromChi2(stat.val, dfVal);
          if (!Number.isFinite(pMid)) continue;

          let mismatch = false;
          if (p.op === "=") {
            const pRepLo = Math.max(0, p.val - p.halfUlp);
            const pRepHi = Math.min(1, p.val + p.halfUlp);
            const gap =
              pRepHi < pMin ? pMin - pRepHi : pRepLo > pMax ? pRepLo - pMax : 0;
            const decisionCross =
              (p.val < 0.05 && pMin > 0.06) || (p.val > 0.06 && pMax < 0.045);
            if (gap > 0.035 || (gap > 0.015 && decisionCross)) {
              mismatch = true;
            }
          } else if (p.op === "<" || p.op === "<=") {
            if (pMin > p.val + 0.025) mismatch = true;
          } else if (p.op === ">" || p.op === ">=") {
            if (pMax < p.val - 0.025) mismatch = true;
          }

          if (mismatch) {
            const key = `dif-lr-p:${rowLabel}:${tr.statCol}:${stat.raw}:${dfVal}:${p.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const decisionFlip =
                (p.val < 0.05 && pMid >= 0.05) || (p.val >= 0.05 && pMid < 0.05);
              const isItemFitCol =
                /\bS\s*-\s*X\s*[2²]|\bRMSEA\b|item\s+parameters\s+and\s+fit/i.test(
                  `${prevSpanner} ${hdr.join(" ")} ${ctx}`,
                );
              findings.push({
                id: `psych-irt-dif-${findings.length + 1}`,
                detector: "psych_irt_dif_lr",
                label: `${isItemFitCol ? "IRT χ²" : "IRT-LR DIF"} p-value contradicts ${tr.statName} (${rowLabel})`,
                severity: decisionFlip ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${tr.statName} = ${stat.raw}, df = ${dfVal}, p = ${p.raw}`,
                computed: `p(χ² = ${stat.raw}, df = ${dfVal}) = ${pMid < 0.0001 ? "< 0.0001" : pMid.toFixed(4)}`,
                explanation: `For χ²(df=${dfVal}) = ${stat.raw}, the exact upper-tail probability is ${pMid < 0.0001 ? "< 0.0001" : pMid.toFixed(4)}, contradicting reported p = ${p.raw}.`,
                assumption:
                  "Applies to unadjusted asymptotic χ² likelihood-ratio DIF and IRT χ² item-fit p-values.",
              });
            }
          }
        }
      }

      if (dr212Col !== -1 && dr223Col !== -1 && dr213Col !== -1) {
        const d12 = parseLeadingNum(cells[dr212Col] ?? "");
        const d23 = parseLeadingNum(cells[dr223Col] ?? "");
        const d13 = parseLeadingNum(cells[dr213Col] ?? "");
        if (d12 && d23 && d13 && d12.val >= 0 && d23.val >= 0 && d13.val >= 0) {
          const sum = d12.val + d23.val;
          const tol = Math.max(0.004, d12.halfUlp + d23.halfUlp + d13.halfUlp + 0.001);
          if (Math.abs(d13.val - sum) > tol) {
            const key = `dif-dr2-sum:${rowLabel}:${d12.raw}:${d23.raw}:${d13.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-irt-dif-${findings.length + 1}`,
                detector: "psych_irt_dif_lr",
                label: `Logistic DIF ΔR²_13 contradicts ΔR²_12 + ΔR²_23 (${rowLabel})`,
                severity: Math.abs(d13.val - sum) > 0.02 ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `ΔR²_12 = ${d12.raw}, ΔR²_23 = ${d23.raw}, ΔR²_13 = ${d13.raw}`,
                computed: `ΔR²_13 = ΔR²_12 + ΔR²_23 = ${sum.toFixed(4)}`,
                explanation: `In nested logistic-regression DIF (lordif Models 1–3), ΔR²_13 = (R²_3 − R²_1) = ΔR²_12 + ΔR²_23 = ${sum.toFixed(4)}, contradicting reported ${d13.raw}.`,
                assumption: "Applies to nested logistic-regression DIF pseudo-R² changes on the same item.",
              });
            }
          }
        }
      }

      if (r2M2Col !== -1 && r2M3Col !== -1) {
        const r2 = parseLeadingNum(cells[r2M2Col] ?? "");
        const r3 = parseLeadingNum(cells[r2M3Col] ?? "");
        const targetDr2Col = dr223Col !== -1 ? dr223Col : dr2GenericCol;
        const dr2 = targetDr2Col !== -1 ? parseLeadingNum(cells[targetDr2Col] ?? "") : null;
        if (r2 && r3 && dr2 && r2.val >= 0 && r2.val <= 1 && r3.val >= 0 && r3.val <= 1) {
          const diff = r3.val - r2.val;
          const r1 = r2M1Col !== -1 ? parseLeadingNum(cells[r2M1Col] ?? "") : null;
          const diff13 = r1 ? r3.val - r1.val : Number.NaN;
          const diff12 = r1 ? r2.val - r1.val : Number.NaN;
          const tol = Math.max(0.005, r2.halfUlp + r3.halfUlp + dr2.halfUlp + 0.001);
          const matches23 = Math.abs(dr2.val - diff) <= tol;
          const matches13 =
            dr223Col === -1 && Number.isFinite(diff13) && Math.abs(dr2.val - diff13) <= tol;
          const matches12 =
            dr223Col === -1 && Number.isFinite(diff12) && Math.abs(dr2.val - diff12) <= tol;
          if (!matches23 && !matches13 && !matches12) {
            const key = `dif-r2-sub:${rowLabel}:${r2.raw}:${r3.raw}:${dr2.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-irt-dif-${findings.length + 1}`,
                detector: "psych_irt_dif_lr",
                label: `Logistic DIF ΔR² contradicts R²_Model3 − R²_Model2 (${rowLabel})`,
                severity: Math.abs(dr2.val - diff) > 0.02 ? "CRITICAL" : "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `R²_2 = ${r2.raw}, R²_3 = ${r3.raw}, ΔR² = ${dr2.raw}`,
                computed: `R²_3 − R²_2 = ${diff.toFixed(4)}`,
                explanation: `Subtracting nested logistic-regression pseudo-R² values gives R²_Model3 − R²_Model2 = ${r3.raw} − ${r2.raw} = ${diff.toFixed(4)}, contradicting reported ΔR² = ${dr2.raw}.`,
                assumption: "Applies to nested Model 2 vs Model 3 logistic-regression DIF tables.",
              });
            }
          }
        }
      }

      if (effSizeCol !== -1) {
        const dr2ColToUse =
          dr2GenericCol !== -1 ? dr2GenericCol : dr213Col !== -1 ? dr213Col : -1;
        const dr2 = dr2ColToUse !== -1 ? parseLeadingNum(cells[dr2ColToUse] ?? "") : null;
        const effLabel = parseDifEffectLabel(cells[effSizeCol] ?? "");
        if (dr2 && effLabel && dr2.val >= 0 && dr2.val <= 1 && !dr2.isPercent) {
          const scheme: "zumbo_thomas" | "jodoin_gierl" | null =
            hasZumboGlobal && !hasJodoinGlobal && !hasCustomLowCutoffGlobal
              ? "zumbo_thomas"
              : hasJodoinGlobal && !hasZumboGlobal && !hasCustomLowCutoffGlobal
                ? "jodoin_gierl"
                : null;

          let contradiction: string | null = null;
          if (scheme) {
            const loClass = classifyDifDeltaR2(Math.max(0, dr2.val - dr2.halfUlp - 0.002), scheme);
            const hiClass = classifyDifDeltaR2(Math.min(1, dr2.val + dr2.halfUlp + 0.002), scheme);
            if (loClass && hiClass && loClass === hiClass && loClass !== effLabel) {
              contradiction =
                scheme === "zumbo_thomas"
                  ? `Zumbo–Thomas (1999) classifies ΔR² = ${dr2.raw} as ${loClass} (<0.13 negligible, 0.13–0.26 moderate, >0.26 large)`
                  : `Jodoin–Gierl (2001) classifies ΔR² = ${dr2.raw} as ${loClass} (<0.035 negligible, 0.035–0.070 moderate, >0.070 large)`;
            }
          } else if (
            (hasZumboGlobal || hasJodoinGlobal) &&
            !hasCustomLowCutoffGlobal &&
            ((effLabel === "large" && dr2.val + dr2.halfUlp < 0.03) ||
              (effLabel === "negligible" && dr2.val - dr2.halfUlp > 0.27))
          ) {
            contradiction = `Both Zumbo–Thomas (0.13/0.26) and Jodoin–Gierl (0.035/0.070) contradict labeling ΔR² = ${dr2.raw} as "${cells[effSizeCol]}"`;
          }

          if (contradiction) {
            const key = `dif-eff:${rowLabel}:${dr2.raw}:${effLabel}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-irt-dif-${findings.length + 1}`,
                detector: "psych_irt_dif_lr",
                label: `DIF effect-size label contradicts ΔR² threshold (${rowLabel})`,
                severity: "HIGH",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `ΔR² = ${dr2.raw}, Effect Size = ${cells[effSizeCol]}`,
                computed: contradiction,
                explanation: `${contradiction}, contradicting the printed effect-size classification "${cells[effSizeCol]}".`,
                assumption:
                  "Applies when logistic-regression DIF effect-size labels follow Zumbo–Thomas (1999) or Jodoin–Gierl (2001) ΔR² cutoffs.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanPsychometricsWave11Thissen(text: string): AdvancedFinding[] {
  return [
    ...scanIrtSlopeIntercept(text),
    ...scanIrtLoadingA(text),
    ...scanIrtMarginalRel(text),
    ...scanIrtDifLr(text),
  ];
}
