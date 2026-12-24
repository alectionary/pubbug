import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

interface ParsedEstCi {
  est: NumVal;
  lo: NumVal;
  hi: NumVal;
}

interface ParsedMeanSd {
  mean: NumVal;
  sd: NumVal;
}

export interface SsmParameters {
  elevation: number;
  x: number;
  y: number;
  amplitude: number;
  displacement: number;
  rSquared: number;
}

export interface LongitudinalDBounds {
  delta: number;
  dT1: number;
  dT2: number;
  dPooled: number;
  dAv: number;
  dChange: number | null;
  minPossibleDenom: number;
  maxPossibleDenom: number;
}

const SSM_OCTANT_KEYS = ["PA", "BC", "DE", "FG", "HI", "JK", "LM", "NO"] as const;
const SSM_OCTANT_ANGLES_DEG = [90, 135, 180, 225, 270, 315, 0, 45] as const;

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-");
}

function parseNum(raw: string): NumVal | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/°/g, "")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!cleaned || /^[<>≤≥]/.test(cleaned)) return null;
  const m = cleaned.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡a-c]+)?$/);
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
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/°/g, "")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!cleaned || /^[<>≤≥]/.test(cleaned)) return null;
  const m = cleaned.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡a-c]+)?\s*[[(,;]/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function parseEstWithCi(raw: string): ParsedEstCi | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/°/g, "")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  const m = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡a-c]+)?\s*[[(]\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*(?:,|;|to|\s-\s|(?<=\d)-(?=-?\d))\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*[\])]/i,
  );
  if (!m?.[1] || !m[3] || !m[5]) return null;
  const est = parseNum(`${m[1]}${m[2] ?? ""}`);
  const lo = parseNum(`${m[3]}${m[4] ?? ""}`);
  const hi = parseNum(`${m[5]}${m[6] ?? ""}`);
  if (!est || !lo || !hi) return null;
  return { est, lo, hi };
}

function parseCiCell(raw: string): { lo: NumVal; hi: NumVal } | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/°/g, "")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  const m = cleaned.match(
    /^[[(]?\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*(?:,|;|to|\s-\s|(?<=\d)-(?=-?\d))\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*[\])]?$/i,
  );
  if (!m?.[1] || !m[3]) return null;
  const lo = parseNum(`${m[1]}${m[2] ?? ""}`);
  const hi = parseNum(`${m[3]}${m[4] ?? ""}`);
  if (!lo || !hi) return null;
  return { lo, hi };
}

function parseMeanSdCell(raw: string): ParsedMeanSd | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  const pm = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*±\s*(\d+(?:\.\d+)?|\.\d+)(?:\s*[*†‡a-c]+)?$/,
  );
  if (pm?.[1] && pm[2]) {
    const mean = parseNum(pm[1]);
    const sd = parseNum(pm[2]);
    if (mean && sd && sd.val >= 0) return { mean, sd };
  }
  const paren = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?:\s*[*†‡a-c]+)?\s*\(\s*(\d+(?:\.\d+)?|\.\d+)\s*\)(?:\s*[*†‡a-c]+)?$/,
  );
  if (paren?.[1] && paren[2]) {
    const mean = parseNum(paren[1]);
    const sd = parseNum(paren[2]);
    if (mean && sd && sd.val >= 0) return { mean, sd };
  }
  return null;
}

function parseRangeCell(raw: string): { lo: NumVal; hi: NumVal } | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  const m = cleaned.match(
    /^[[(]?\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:-|to|,|;)\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[\])]?$/i,
  );
  if (!m?.[1] || !m[2]) return null;
  const lo = parseNum(m[1]);
  const hi = parseNum(m[2]);
  if (!lo || !hi) return null;
  if (hi.val <= lo.val) return null;
  return { lo, hi };
}

function hasNonBlankMissingToken(raw: string): boolean {
  return raw.length > 0 && !/^[-–—−.]+$|^na$|^n\/a$|^fixed$/i.test(raw);
}

function normalizeAngleDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

export function angularDistanceDeg(a: number, b: number): number {
  const d = Math.abs(normalizeAngleDeg(a) - normalizeAngleDeg(b));
  return Math.min(d, 360 - d);
}

export function isAngleInCircularArc(
  angle: number,
  lo: number,
  hi: number,
  tol = 0.5,
): boolean {
  const a = normalizeAngleDeg(angle);
  const l = normalizeAngleDeg(lo);
  const h = normalizeAngleDeg(hi);
  if (l <= h) {
    return a >= l - tol && a <= h + tol;
  }
  return a >= l - tol || a <= h + tol;
}

export function computeSsmParameters(
  octants: readonly [number, number, number, number, number, number, number, number],
): SsmParameters {
  let sum = 0;
  let xSum = 0;
  let ySum = 0;
  for (let i = 0; i < 8; i++) {
    const s = octants[i] ?? 0;
    const rad = ((SSM_OCTANT_ANGLES_DEG[i] ?? 0) * Math.PI) / 180;
    sum += s;
    xSum += s * Math.cos(rad);
    ySum += s * Math.sin(rad);
  }
  const elevation = sum / 8;
  const x = xSum / 4;
  const y = ySum / 4;
  const amplitude = Math.hypot(x, y);
  const displacement = normalizeAngleDeg((Math.atan2(y, x) * 180) / Math.PI);
  let ssTot = 0;
  for (let i = 0; i < 8; i++) {
    const d = (octants[i] ?? 0) - elevation;
    ssTot += d * d;
  }
  const rSquared = ssTot > 1e-12 ? (4 * amplitude * amplitude) / ssTot : Number.NaN;
  return { elevation, x, y, amplitude, displacement, rSquared };
}

export function computeFalconerH2(rMz: number, rDz: number): number {
  if (!Number.isFinite(rMz) || !Number.isFinite(rDz)) return Number.NaN;
  return 2 * (rMz - rDz);
}

export function computeBhatiaDavisMaxSd(
  mean: number,
  min: number,
  max: number,
  n?: number | null,
): number | null {
  if (
    !Number.isFinite(mean) ||
    !Number.isFinite(min) ||
    !Number.isFinite(max) ||
    max <= min ||
    mean < min ||
    mean > max
  ) {
    return null;
  }
  const factor =
    n !== undefined && n !== null && Number.isFinite(n) && n >= 2 ? n / (n - 1) : 1.05;
  return Math.sqrt((max - mean) * (mean - min) * factor);
}

export function computeLongitudinalDBounds(
  m1: number,
  sd1: number,
  m2: number,
  sd2: number,
  sdChange?: number | null,
): LongitudinalDBounds | null {
  if (
    !Number.isFinite(m1) ||
    !Number.isFinite(sd1) ||
    !Number.isFinite(m2) ||
    !Number.isFinite(sd2) ||
    sd1 <= 0 ||
    sd2 <= 0
  ) {
    return null;
  }
  const delta = m2 - m1;
  const sdPooled = Math.sqrt((sd1 * sd1 + sd2 * sd2) / 2);
  const sdAv = (sd1 + sd2) / 2;
  const diffFloor = Math.abs(sd1 - sd2);
  const minPossibleDenom =
    sdChange !== undefined && sdChange !== null && Number.isFinite(sdChange) && sdChange > 0
      ? Math.min(sd1, sd2, sdChange)
      : diffFloor > 0
        ? Math.min(sd1, sd2, diffFloor)
        : 0;
  const maxPossibleDenom =
    sdChange !== undefined && sdChange !== null && Number.isFinite(sdChange) && sdChange > 0
      ? Math.max(sd1, sd2, sdChange)
      : sd1 + sd2;
  return {
    delta,
    dT1: delta / sd1,
    dT2: delta / sd2,
    dPooled: delta / sdPooled,
    dAv: delta / sdAv,
    dChange:
      sdChange !== undefined && sdChange !== null && Number.isFinite(sdChange) && sdChange > 0
        ? delta / sdChange
        : null,
    minPossibleDenom,
    maxPossibleDenom,
  };
}

function getContextWindow(lines: string[], idx: number, back = 5, fwd = 3): string {
  return lines
    .slice(Math.max(0, idx - back), Math.min(lines.length, idx + fwd + 1))
    .join(" ");
}

function matchOctantCode(header: string): number {
  const h = header.trim();
  for (let i = 0; i < SSM_OCTANT_KEYS.length; i++) {
    const code = SSM_OCTANT_KEYS[i] ?? "";
    if (
      new RegExp(`^(?:[A-Z0-9-]{2,8}\\s+)?${code}(?:\\s*\\([^)]*\\))?$`, "i").test(h) ||
      new RegExp(`\\b${code}\\b\\s*(?:\\(|:|–|-|$)`).test(h)
    ) {
      return i;
    }
  }
  if (/^(?:domineering|assured[- /]dominant|dominant)$/i.test(h)) return 0;
  if (/^(?:vindictive|arrogant[- /]calculating|self[- ]serving)$/i.test(h)) return 1;
  if (/^(?:cold(?:[- ]hearted)?|cold[- /]distant)$/i.test(h)) return 2;
  if (/^(?:socially\s+avoidant|avoidant|aloof[- /]introverted)$/i.test(h)) return 3;
  if (/^(?:non[- ]?assertive|unassured[- /]submissive|submissive)$/i.test(h)) return 4;
  if (/^(?:exploitable|unassuming[- /]ingenuous|overly\s+accommodating)$/i.test(h)) return 5;
  if (/^(?:overly[- ]?nurturant|warm[- /]agreeable|self[- ]sacrificing)$/i.test(h)) return 6;
  if (/^(?:intrusive|gregarious[- /]extraverted|needy)$/i.test(h)) return 7;
  return -1;
}

export function scanCircumplexSsm(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:circumplex|structural\s+summary|ssm|elevation|amplitude|displacement|octant|iip|csiv|csip|ias-?r|ipc)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const hasElev = hdr.some((h) => /\belevation\b/i.test(h));
    const hasAmp = hdr.some((h) => /\bamplitude\b/i.test(h));
    const hasDisp = hdr.some((h) => /\b(?:displacement|angle|angular|degree|θ|δ)\b/i.test(h));
    const hasR2 = hdr.some((h) => /^(?:r\s*2|r²|r\^2|fit(?:\s*\(?r\s*2\)?)?)$/i.test(h));
    const ssmColCount = (hasElev ? 1 : 0) + (hasAmp ? 1 : 0) + (hasDisp ? 1 : 0) + (hasR2 ? 1 : 0);
    if (ssmColCount < 3) continue;

    const ctx = getContextWindow(lines, i, 6, 2);
    const isDiffTable =
      /\b(?:difference|differences|contrast|contrasts|delta|Δ|comparison\s+between|minus)\b/i.test(
        `${ctx} ${line}`,
      );

    const octantCols = Array.from({ length: 8 }, () => -1);
    for (let c = 0; c < hdr.length; c++) {
      const oct = matchOctantCode(hdr[c] ?? "");
      if (oct >= 0 && octantCols[oct] === -1) {
        octantCols[oct] = c;
      }
    }
    const hasAll8Octants = octantCols.every((c) => c >= 0);

    interface SsmGroupCols {
      elevCol: number;
      ampCol: number;
      dispCol: number;
      r2Col: number;
    }
    const groups: SsmGroupCols[] = [];
    let cur: SsmGroupCols = { elevCol: -1, ampCol: -1, dispCol: -1, r2Col: -1 };
    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      if (/\belevation\b/i.test(h)) {
        if (cur.elevCol !== -1) {
          groups.push(cur);
          cur = { elevCol: -1, ampCol: -1, dispCol: -1, r2Col: -1 };
        }
        cur.elevCol = c;
      } else if (/\bamplitude\b/i.test(h)) {
        if (cur.ampCol !== -1) {
          groups.push(cur);
          cur = { elevCol: -1, ampCol: -1, dispCol: -1, r2Col: -1 };
        }
        cur.ampCol = c;
      } else if (
        /\b(?:displacement|angle|degree|θ|δ)\b/i.test(h) &&
        !/circular\s+(?:mean|variance|ci)/i.test(h)
      ) {
        if (cur.dispCol !== -1) {
          groups.push(cur);
          cur = { elevCol: -1, ampCol: -1, dispCol: -1, r2Col: -1 };
        }
        cur.dispCol = c;
      } else if (/^(?:r\s*2|r²|r\^2|fit(?:\s*\(?r\s*2\)?)?)$/i.test(h)) {
        if (cur.r2Col !== -1) {
          groups.push(cur);
          cur = { elevCol: -1, ampCol: -1, dispCol: -1, r2Col: -1 };
        }
        cur.r2Col = c;
      }
    }
    if (cur.elevCol !== -1 || cur.ampCol !== -1 || cur.dispCol !== -1 || cur.r2Col !== -1) {
      groups.push(cur);
    }

    let blankStreak = 0;
    for (let r = i + 1; r < Math.min(lines.length, i + 100); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) {
        if (/\btable\s+\d+\b/i.test(rowLine)) break;
        blankStreak++;
        if (blankStreak > 2) break;
        continue;
      }
      blankStreak = 0;
      const cells = rowLine.split("\t").map((c) => c.trim());
      if (cells.length < Math.min(hdr.length, 4)) continue;
      const rowLabel = cells[0] || `Row ${r - i}`;
      if (
        /^(?:note|abbreviation|scale|group|variable|measure|elevation|amplitude)\b/i.test(rowLabel)
      ) {
        continue;
      }
      if (/\b(?:difference|contrast|Δ|delta)\b/i.test(rowLabel)) continue;

      for (const grp of groups) {
        const elevRaw = grp.elevCol >= 0 ? (cells[grp.elevCol] ?? "") : "";
        const ampRaw = grp.ampCol >= 0 ? (cells[grp.ampCol] ?? "") : "";
        const dispRaw = grp.dispCol >= 0 ? (cells[grp.dispCol] ?? "") : "";
        const r2Raw = grp.r2Col >= 0 ? (cells[grp.r2Col] ?? "") : "";

        const elevCi = parseEstWithCi(elevRaw);
        const ampCi = parseEstWithCi(ampRaw);
        const dispCi = parseEstWithCi(dispRaw);
        const elevVal = elevCi?.est ?? parseLeadingNum(elevRaw);
        const ampVal = ampCi?.est ?? parseLeadingNum(ampRaw);
        const dispVal = dispCi?.est ?? parseLeadingNum(dispRaw);
        const r2Val = parseLeadingNum(r2Raw);

        if (r2Val && !r2Val.isPercent && !isDiffTable) {
          if (r2Val.val < -0.001 || r2Val.val > 1.001) {
            const key = `ssm-r2-oob:${rowLabel}:${r2Val.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pers-ssm-r2-${findings.length + 1}`,
                detector: "pers_circumplex_ssm",
                label: `SSM fit R² outside [0, 1] (${rowLabel.slice(0, 42)})`,
                severity: "CRITICAL",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `R² = ${r2Val.raw}`,
                computed: "0 ≤ R² ≤ 1",
                explanation: `Structural Summary Method goodness-of-fit R² is the proportion of octant profile variance explained by the cosine curve and must lie in [0, 1]; reported R² = ${r2Val.raw}.`,
                assumption:
                  "Applies to standard SSM profile R² (not percentage-scaled 0–100 or between-group difference ΔR²).",
              });
            }
          }
        }

        if (ampVal && !isDiffTable && ampVal.val < -0.001) {
          const key = `ssm-amp-neg:${rowLabel}:${ampVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `pers-ssm-amp-${findings.length + 1}`,
              detector: "pers_circumplex_ssm",
              label: `Negative SSM amplitude (${rowLabel.slice(0, 42)})`,
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `Amplitude = ${ampVal.raw}`,
              computed: "Amplitude = √(X² + Y²) ≥ 0",
              explanation: `SSM amplitude is a Euclidean vector length √(X² + Y²) and cannot be negative; reported Amplitude = ${ampVal.raw}.`,
              assumption:
                "Applies to single-profile SSM amplitude rather than a two-group contrast ΔAmplitude.",
            });
          }
        }

        if (dispVal && !isDiffTable && (dispVal.val < -0.01 || dispVal.val > 360.01)) {
          const key = `ssm-disp-oob:${rowLabel}:${dispVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `pers-ssm-disp-${findings.length + 1}`,
              detector: "pers_circumplex_ssm",
              label: `SSM displacement angle outside [0°, 360°] (${rowLabel.slice(0, 42)})`,
              severity: "HIGH",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `Displacement = ${dispVal.raw}°`,
              computed: "0° ≤ δ ≤ 360°",
              explanation: `Circumplex angular displacement δ must lie in [0°, 360°]; reported δ = ${dispVal.raw}°.`,
              assumption:
                "Applies to circular profile displacement rather than an angular difference contrast.",
            });
          }
        }

        const checkLinearCi = (paramName: string, parsed: ParsedEstCi | null) => {
          if (!parsed) return;
          const tol =
            Math.max(parsed.est.halfUlp, parsed.lo.halfUlp, parsed.hi.halfUlp) + 0.005;
          if (parsed.lo.val > parsed.hi.val + tol) {
            const key = `ssm-ci-inv:${rowLabel}:${paramName}:${parsed.lo.raw}:${parsed.hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pers-ssm-ci-${findings.length + 1}`,
                detector: "pers_circumplex_ssm",
                label: `Inverted SSM ${paramName} CI (${rowLabel.slice(0, 42)})`,
                severity: "HIGH",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `${paramName} = ${parsed.est.raw} (${parsed.lo.raw}, ${parsed.hi.raw})`,
                computed: "CI lower bound ≤ upper bound",
                explanation: `Reported ${paramName} confidence interval lower bound (${parsed.lo.raw}) exceeds its upper bound (${parsed.hi.raw}).`,
                assumption:
                  "Applies to standard linear bootstrap/analytic confidence intervals for Elevation or Amplitude.",
              });
            }
          } else if (parsed.est.val < parsed.lo.val - tol || parsed.est.val > parsed.hi.val + tol) {
            const key = `ssm-ci-oob:${rowLabel}:${paramName}:${parsed.est.raw}:${parsed.lo.raw}:${parsed.hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pers-ssm-ci-${findings.length + 1}`,
                detector: "pers_circumplex_ssm",
                label: `SSM ${paramName} outside its own CI (${rowLabel.slice(0, 42)})`,
                severity: "CRITICAL",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `${paramName} = ${parsed.est.raw} (${parsed.lo.raw}, ${parsed.hi.raw})`,
                computed: `${parsed.lo.raw} ≤ ${paramName} ≤ ${parsed.hi.raw}`,
                explanation: `Reported SSM ${paramName} (${parsed.est.raw}) falls strictly outside its own reported confidence interval [${parsed.lo.raw}, ${parsed.hi.raw}].`,
                assumption:
                  "Applies when the point estimate and confidence interval belong to the same SSM parameter.",
              });
            }
          }
        };

        checkLinearCi("Elevation", elevCi);
        checkLinearCi("Amplitude", ampCi);

        if (
          dispCi &&
          !isDiffTable &&
          ampVal &&
          ampVal.val >= 0.15 &&
          r2Val &&
          r2Val.val >= 0.7 &&
          dispCi.est.val >= 0 &&
          dispCi.est.val <= 360 &&
          dispCi.lo.val >= 0 &&
          dispCi.lo.val <= 360 &&
          dispCi.hi.val >= 0 &&
          dispCi.hi.val <= 360
        ) {
          const tol =
            Math.max(dispCi.est.halfUlp, dispCi.lo.halfUlp, dispCi.hi.halfUlp) + 0.5;
          if (!isAngleInCircularArc(dispCi.est.val, dispCi.lo.val, dispCi.hi.val, tol)) {
            const key = `ssm-disp-ci:${rowLabel}:${dispCi.est.raw}:${dispCi.lo.raw}:${dispCi.hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pers-ssm-dispci-${findings.length + 1}`,
                detector: "pers_circumplex_ssm",
                label: `SSM displacement outside its circular CI (${rowLabel.slice(0, 42)})`,
                severity: "HIGH",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `δ = ${dispCi.est.raw}° (${dispCi.lo.raw}°, ${dispCi.hi.raw}°), a = ${ampVal.raw}, R² = ${r2Val.raw}`,
                computed: `δ must lie on circular arc [${dispCi.lo.raw}°, ${dispCi.hi.raw}°]`,
                explanation: `For a well-differentiated prototypical profile (Amplitude = ${ampVal.raw}, R² = ${r2Val.raw}), displacement δ = ${dispCi.est.raw}° falls strictly outside its circular confidence arc [${dispCi.lo.raw}°, ${dispCi.hi.raw}°].`,
                assumption:
                  "Applies to circular displacement CIs with R² ≥ 0.70 and Amplitude ≥ 0.15 (accounting for 0°/360° wrap-around).",
              });
            }
          }
        }

        if (hasAll8Octants && groups.length === 1 && !isDiffTable) {
          const octNums: NumVal[] = [];
          let ok = true;
          for (let k = 0; k < 8; k++) {
            const v = parseLeadingNum(cells[octantCols[k] ?? -1] ?? "");
            if (!v) {
              ok = false;
              break;
            }
            octNums.push(v);
          }
          const [o0, o1, o2, o3, o4, o5, o6, o7] = octNums;
          if (ok && o0 && o1 && o2 && o3 && o4 && o5 && o6 && o7) {
            const tuple: [number, number, number, number, number, number, number, number] = [
              o0.val,
              o1.val,
              o2.val,
              o3.val,
              o4.val,
              o5.val,
              o6.val,
              o7.val,
            ];
            const comp = computeSsmParameters(tuple);
            const maxH = Math.max(...octNums.map((o) => o.halfUlp));

            if (elevVal) {
              const tolE = maxH + elevVal.halfUlp + 0.015;
              if (Math.abs(elevVal.val - comp.elevation) > tolE) {
                const key = `ssm-replay-e:${rowLabel}:${elevVal.raw}:${comp.elevation.toFixed(3)}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `pers-ssm-re-${findings.length + 1}`,
                    detector: "pers_circumplex_ssm",
                    label: `SSM Elevation contradicts 8 octant scores (${rowLabel.slice(0, 42)})`,
                    severity: "CRITICAL",
                    excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                    reported: `Elevation = ${elevVal.raw}`,
                    computed: `mean(PA..NO) = ${comp.elevation.toFixed(3)}`,
                    explanation: `The exact arithmetic mean of the 8 printed circumplex octant scores is ${comp.elevation.toFixed(3)}, contradicting reported Elevation = ${elevVal.raw}.`,
                    assumption:
                      "Applies when Elevation is computed directly from the 8 printed octant scores.",
                  });
                }
              }
            }

            if (ampVal) {
              const tolA = 2.0 * maxH + ampVal.halfUlp + 0.025;
              if (Math.abs(ampVal.val - comp.amplitude) > tolA) {
                const key = `ssm-replay-a:${rowLabel}:${ampVal.raw}:${comp.amplitude.toFixed(3)}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `pers-ssm-ra-${findings.length + 1}`,
                    detector: "pers_circumplex_ssm",
                    label: `SSM Amplitude contradicts 8 octant scores (${rowLabel.slice(0, 42)})`,
                    severity: "CRITICAL",
                    excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                    reported: `Amplitude = ${ampVal.raw}`,
                    computed: `√(X² + Y²) = ${comp.amplitude.toFixed(3)}`,
                    explanation: `From the 8 printed octant scores, X = ${comp.x.toFixed(3)} and Y = ${comp.y.toFixed(3)}, giving Amplitude = √(X² + Y²) = ${comp.amplitude.toFixed(3)}, contradicting reported ${ampVal.raw}.`,
                    assumption: "Applies to standard 8-octant circumplex scoring at 45° spacing.",
                  });
                }
              }
            }

            if (
              dispVal &&
              comp.amplitude >= 0.08 &&
              Number.isFinite(comp.rSquared) &&
              comp.rSquared >= 0.65
            ) {
              const angErrRad = Math.min(Math.PI, (2.2 * maxH) / Math.max(0.05, comp.amplitude));
              const tolDeg = (angErrRad * 180) / Math.PI + dispVal.halfUlp + 4.0;
              const distStd = angularDistanceDeg(dispVal.val, comp.displacement);
              const distAltCw = angularDistanceDeg(
                dispVal.val,
                normalizeAngleDeg(90 - comp.displacement),
              );
              if (distStd > tolDeg && distAltCw > tolDeg) {
                const key = `ssm-replay-d:${rowLabel}:${dispVal.raw}:${comp.displacement.toFixed(1)}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `pers-ssm-rd-${findings.length + 1}`,
                    detector: "pers_circumplex_ssm",
                    label: `SSM Displacement contradicts 8 octant scores (${rowLabel.slice(0, 42)})`,
                    severity: "HIGH",
                    excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                    reported: `Displacement = ${dispVal.raw}°`,
                    computed: `atan2(Y, X) = ${comp.displacement.toFixed(1)}°`,
                    explanation: `From the 8 printed octants (X = ${comp.x.toFixed(3)}, Y = ${comp.y.toFixed(3)}), standard IPC angular displacement is ${comp.displacement.toFixed(1)}° (off by ${distStd.toFixed(1)}° from reported ${dispVal.raw}°).`,
                    assumption:
                      "Applies under standard IPC octant orientation (LM = 0°, PA = 90°, DE = 180°, HI = 270°).",
                  });
                }
              }
            }

            if (r2Val && !r2Val.isPercent && Number.isFinite(comp.rSquared)) {
              let ssTot = 0;
              for (const v of tuple) ssTot += (v - comp.elevation) * (v - comp.elevation);
              if (ssTot > 0.01) {
                const ampLo = Math.max(0, comp.amplitude - 2.0 * maxH);
                const ampHi = comp.amplitude + 2.0 * maxH;
                const ssLo = Math.max(1e-6, ssTot - 8 * maxH * Math.sqrt(ssTot) * 0.6);
                const ssHi = ssTot + 8 * maxH * Math.sqrt(ssTot) * 0.6 + 8 * maxH * maxH;
                const r2Lo = Math.max(0, (4 * ampLo * ampLo) / ssHi);
                const r2Hi = Math.min(1, (4 * ampHi * ampHi) / ssLo);
                const margin = r2Val.halfUlp + 0.04;
                if (r2Val.val < r2Lo - margin || r2Val.val > r2Hi + margin) {
                  const key = `ssm-replay-r2:${rowLabel}:${r2Val.raw}:${comp.rSquared.toFixed(3)}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `pers-ssm-rr2-${findings.length + 1}`,
                      detector: "pers_circumplex_ssm",
                      label: `SSM R² contradicts 8 octant scores (${rowLabel.slice(0, 42)})`,
                      severity: "CRITICAL",
                      excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                      reported: `R² = ${r2Val.raw}`,
                      computed: `4a² / Σ(S_i − e)² = ${comp.rSquared.toFixed(3)}`,
                      explanation: `Replaying the SSM cosine fit from the 8 printed octant scores yields R² = ${comp.rSquared.toFixed(3)} (rounding range [${r2Lo.toFixed(3)}, ${r2Hi.toFixed(3)}]), contradicting reported R² = ${r2Val.raw}.`,
                      assumption:
                        "Applies when R² is computed from the 8 printed circumplex octant scores.",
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

export function scanTwinAceBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:monozygotic|dizygotic|heritability|twin|twins|ace\s+model|ade\s+model|falconer|additive\s+genetic|non-?shared\s+environment)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const ctx = getContextWindow(lines, i, 6, 2);
    const wideTableCtx = getContextWindow(lines, i, 8, 22);
    const twinCtx =
      /\b(?:monozygotic|dizygotic|mz\b|dz\b|twin|heritab|ace\b|ade\b|additive\s+genetic|shared\s+environment|unique\s+environment|falconer)\b/i.test(
        `${ctx} ${line}`,
      );
    if (!twinCtx) continue;

    const rMzCol = hdr.findIndex((h) =>
      /^(?:r\s*_?\s*mz|mz\s*r|mz\s+corr(?:elation)?s?|r\s*\(\s*mz\s*\)|rmz)$/i.test(h),
    );
    const rDzCol = hdr.findIndex((h) =>
      /^(?:r\s*_?\s*dz|dz\s*r|dz\s+corr(?:elation)?s?|r\s*\(\s*dz\s*\)|rdz)$/i.test(h),
    );
    const falcH2Col = hdr.findIndex((h) =>
      /^(?:h\s*2|h²|falconer['’]?s?\s*h\s*[2²]?|heritability\s*\(?h\s*[2²]?\)?)$/i.test(h),
    );
    const isFalconerCtx = /\bfalconer\b/i.test(`${ctx} ${line}`);

    const aCols: number[] = [];
    const cdCols: number[] = [];
    const eCols: number[] = [];
    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      if (
        /^(?:a\s*2|a²|a\^2|h\s*2|h²|a(?:\s*\((?:95%\s*)?ci\))?|a\s*\(%\)|additive\s+genetic(?:\s*\(a[2²]?\))?)$/i.test(
          h,
        )
      ) {
        aCols.push(c);
      } else if (
        /^(?:c\s*2|c²|c\^2|d\s*2|d²|d\^2|c(?:\s*\((?:95%\s*)?ci\))?|d(?:\s*\((?:95%\s*)?ci\))?|c\/d|c\s*\/\s*d|c\|d|c\s*\(%\)|d\s*\(%\)|shared\s+env(?:ironment)?(?:\s*\(c[2²]?\))?|dominance(?:\s*\(d[2²]?\))?)$/i.test(
          h,
        )
      ) {
        cdCols.push(c);
      } else if (
        /^(?:e\s*2|e²|e\^2|e(?:\s*\((?:95%\s*)?ci\))?|e\s*\(%\)|(?:non-?shared|unique)\s+env(?:ironment)?(?:\s*\(e[2²]?\))?)$/i.test(
          h,
        )
      ) {
        eCols.push(c);
      }
    }

    const isUnstdOrCorr =
      /\b(?:unstandardized|raw\s+variance|genetic\s+correlation|environmental\s+correlation|r\s*_?\s*[ace]\b|bivariate\s+correlation|cholesky|path\s+coefficient|cross-?trait|covariance|cross-?lagged|g\s*[×x]\s*e|moderation\s+model)\b/i.test(
        `${wideTableCtx} ${line}`,
      );
    const hasExtraVarComp = hdr.some((h) =>
      /^(?:t\s*2?|s\s*2?|m\s*2?|f\s*2?|error|specific|residual|b\s*2?|a1|c1|e1|total\s+phenotypic\s+proportion)$/i.test(
        h,
      ),
    );
    const hasTriple = aCols.length >= 1 && eCols.length >= 1 && !isUnstdOrCorr && !hasExtraVarComp;
    const hasTwinCorr = rMzCol >= 0 || rDzCol >= 0;
    if (!hasTriple && !hasTwinCorr) continue;

    const aceTriples: Array<{ aCol: number; cCol: number; dCol: number; eCol: number }> = [];
    if (hasTriple) {
      for (const ac of aCols) {
        const nextA = aCols.find((x) => x > ac) ?? hdr.length;
        const ec = eCols.find((x) => x > ac && x < nextA);
        if (ec === undefined) continue;
        const betweenCd = cdCols.filter((x) => x > ac && x < ec);
        aceTriples.push({
          aCol: ac,
          cCol: betweenCd[0] ?? -1,
          dCol: betweenCd[1] ?? -1,
          eCol: ec,
        });
      }
    }

    let blankStreak = 0;
    for (let r = i + 1; r < Math.min(lines.length, i + 120); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) {
        if (/\btable\s+\d+\b/i.test(rowLine)) break;
        blankStreak++;
        if (blankStreak > 2) break;
        continue;
      }
      blankStreak = 0;
      const cells = rowLine.split("\t").map((c) => c.trim());
      if (cells.length < 3) continue;
      const rowLabel = cells[0] || `Row ${r - i}`;
      if (
        /^(?:note|model|trait|variable|phenotype|domain|scale|a\s*2?|c\s*2?|e\s*2?)$/i.test(rowLabel)
      ) {
        continue;
      }
      if (
        /\b(?:correlation|covariance|r_?g|r_?a|r_?e|unstandardized|variance\s+total|moderation|cross-?lagged|stability|unique\s+effects|variance\s+specific)\b/i.test(
          rowLabel,
        )
      ) {
        continue;
      }

      if (rMzCol >= 0 || rDzCol >= 0) {
        const rmzRaw = rMzCol >= 0 ? (cells[rMzCol] ?? "") : "";
        const rdzRaw = rDzCol >= 0 ? (cells[rDzCol] ?? "") : "";
        const rmzCi = parseEstWithCi(rmzRaw);
        const rdzCi = parseEstWithCi(rdzRaw);
        const rmz = rmzCi?.est ?? parseLeadingNum(rmzRaw);
        const rdz = rdzCi?.est ?? parseLeadingNum(rdzRaw);

        for (const [tag, rVal, rCi] of [
          ["r_MZ", rmz, rmzCi],
          ["r_DZ", rdz, rdzCi],
        ] as const) {
          if (rVal && !rVal.isPercent && Math.abs(rVal.val) > 1.001 && Math.abs(rVal.val) < 10) {
            const key = `twin-r-oob:${rowLabel}:${tag}:${rVal.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pers-twin-r-${findings.length + 1}`,
                detector: "pers_twin_ace_bounds",
                label: `Twin correlation ${tag} exceeds |1.0| (${rowLabel.slice(0, 42)})`,
                severity: "CRITICAL",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `${tag} = ${rVal.raw}`,
                computed: "-1 ≤ r ≤ 1",
                explanation: `Twin correlation ${tag} = ${rVal.raw} exceeds the mathematical ceiling of 1.0.`,
                assumption:
                  "Applies to Pearson, intraclass, or tetrachoric/polychoric twin correlations.",
              });
            }
          }
          if (rCi) {
            const tol = Math.max(rCi.est.halfUlp, rCi.lo.halfUlp, rCi.hi.halfUlp) + 0.005;
            if (
              rCi.lo.val > rCi.hi.val + tol ||
              rCi.est.val < rCi.lo.val - tol ||
              rCi.est.val > rCi.hi.val + tol
            ) {
              const key = `twin-r-ci:${rowLabel}:${tag}:${rCi.est.raw}:${rCi.lo.raw}:${rCi.hi.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `pers-twin-rci-${findings.length + 1}`,
                  detector: "pers_twin_ace_bounds",
                  label: `Twin ${tag} outside its reported CI (${rowLabel.slice(0, 42)})`,
                  severity: "HIGH",
                  excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                  reported: `${tag} = ${rCi.est.raw} [${rCi.lo.raw}, ${rCi.hi.raw}]`,
                  computed: `${rCi.lo.raw} ≤ ${tag} ≤ ${rCi.hi.raw}`,
                  explanation: `Reported twin correlation ${tag} = ${rCi.est.raw} is inconsistent with its printed confidence interval [${rCi.lo.raw}, ${rCi.hi.raw}].`,
                  assumption: "Applies when estimate and CI correspond to the same twin correlation.",
                });
              }
            }
          }
        }

        if (isFalconerCtx && rmz && rdz && falcH2Col >= 0 && !rmz.isPercent && !rdz.isPercent) {
          const h2Val = parseLeadingNum(cells[falcH2Col] ?? "");
          if (h2Val && Math.abs(rmz.val) <= 1 && Math.abs(rdz.val) <= 1) {
            const h2Scaled = h2Val.isPercent ? h2Val.val / 100 : h2Val.val;
            const h2Half = h2Val.isPercent ? h2Val.halfUlp / 100 : h2Val.halfUlp;
            const rawFalc = computeFalconerH2(rmz.val, rdz.val);
            const clampedFalc = Math.max(0, Math.min(1, rawFalc));
            const tol = 2 * (rmz.halfUlp + rdz.halfUlp) + h2Half + 0.03;
            if (Math.abs(h2Scaled - rawFalc) > tol && Math.abs(h2Scaled - clampedFalc) > tol) {
              const key = `twin-falc:${rowLabel}:${rmz.raw}:${rdz.raw}:${h2Val.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `pers-twin-falc-${findings.length + 1}`,
                  detector: "pers_twin_ace_bounds",
                  label: `Falconer heritability h² contradicts 2(r_MZ − r_DZ) (${rowLabel.slice(0, 42)})`,
                  severity: "CRITICAL",
                  excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                  reported: `r_MZ = ${rmz.raw}, r_DZ = ${rdz.raw}, h² = ${h2Val.raw}`,
                  computed: `2(r_MZ − r_DZ) = ${rawFalc.toFixed(3)}`,
                  explanation: `Falconer's formula yields h² = 2(${rmz.raw} − ${rdz.raw}) = ${rawFalc.toFixed(3)} (clamped ${clampedFalc.toFixed(3)}), contradicting printed h² = ${h2Val.raw}.`,
                  assumption:
                    "Applies to tables explicitly reporting Falconer's heritability from the printed r_MZ and r_DZ.",
                  proof: buildVerifiedProof("product", [2, rmz.val - rdz.val], h2Scaled.toFixed(Math.max(h2Val.decimals, 3))),
                });
              }
            }
          }
        }
      }

      for (const tr of aceTriples) {
        const aRaw = cells[tr.aCol] ?? "";
        const cRaw = tr.cCol >= 0 ? (cells[tr.cCol] ?? "") : "";
        const dRaw = tr.dCol >= 0 ? (cells[tr.dCol] ?? "") : "";
        const eRaw = cells[tr.eCol] ?? "";

        const aCi = parseEstWithCi(aRaw);
        const cCi = parseEstWithCi(cRaw);
        const dCi = parseEstWithCi(dRaw);
        const eCi = parseEstWithCi(eRaw);

        const aVal = aCi?.est ?? parseLeadingNum(aRaw);
        const cVal = cCi?.est ?? parseLeadingNum(cRaw);
        const dVal = dCi?.est ?? parseLeadingNum(dRaw);
        const eVal = eCi?.est ?? parseLeadingNum(eRaw);

        const present: Array<{ name: string; v: NumVal; ci: ParsedEstCi | null; raw: string }> = [];
        if (aVal) present.push({ name: "A", v: aVal, ci: aCi, raw: aRaw });
        if (cVal) present.push({ name: "C/D", v: cVal, ci: cCi, raw: cRaw });
        if (dVal) present.push({ name: "D", v: dVal, ci: dCi, raw: dRaw });
        if (eVal) present.push({ name: "E", v: eVal, ci: eCi, raw: eRaw });

        if (present.length < 2 || !eVal) continue;
        const rawSum = present.reduce((acc, p) => acc + p.v.val, 0);
        const isPctScale =
          present.some((p) => p.v.isPercent) ||
          (rawSum > 5 && present.some((p) => p.v.val > 1.5 && p.v.val <= 100));
        const scaleMax = isPctScale ? 100 : 1;
        if (!isPctScale && present.some((p) => Math.abs(p.v.val) > 1.5)) continue;
        if (isPctScale && present.some((p) => Math.abs(p.v.val) > 125)) continue;

        const sumHalf = present.reduce((acc, p) => acc + p.v.halfUlp, 0);
        const tolSum = sumHalf + (isPctScale ? 2.5 : 0.035);
        const fitsUnity = Math.abs(rawSum - scaleMax) <= tolSum;

        let badComp = false;
        for (const comp of present) {
          const v = comp.v;
          const isUnconstrainedBoundary =
            !isPctScale &&
            fitsUnity &&
            v.val < 0 &&
            v.val >= -0.15 &&
            comp.ci !== null &&
            comp.ci.lo.val < 0 &&
            comp.ci.hi.val > 0;
          if (
            !isUnconstrainedBoundary &&
            (v.val < -0.005 || v.val > scaleMax + (isPctScale ? 0.5 : 0.005))
          ) {
            badComp = true;
            const key = `twin-comp-oob:${rowLabel}:${comp.name}:${v.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pers-twin-comp-${findings.length + 1}`,
                detector: "pers_twin_ace_bounds",
                label: `ACE/ADE variance component ${comp.name} outside [0, ${scaleMax}] (${rowLabel.slice(0, 42)})`,
                severity: "CRITICAL",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `${comp.name} = ${v.raw}${isPctScale ? "%" : ""}`,
                computed: `0 ≤ ${comp.name} ≤ ${scaleMax}${isPctScale ? "%" : ""}`,
                explanation: `Standardized twin variance component ${comp.name} is a proportion of phenotypic variance and must lie in [0, ${scaleMax}${isPctScale ? "%" : ""}]; reported ${v.raw}.`,
                assumption:
                  "Applies to standardized variance proportions (a², c², d², e²), not unstandardized variances or genetic correlations.",
              });
            }
          }
          if (comp.ci) {
            const tol =
              Math.max(comp.ci.est.halfUlp, comp.ci.lo.halfUlp, comp.ci.hi.halfUlp) +
              (isPctScale ? 0.2 : 0.005);
            if (
              comp.ci.lo.val > comp.ci.hi.val + tol ||
              comp.ci.est.val < comp.ci.lo.val - tol ||
              comp.ci.est.val > comp.ci.hi.val + tol
            ) {
              const key = `twin-comp-ci:${rowLabel}:${comp.name}:${comp.ci.est.raw}:${comp.ci.lo.raw}:${comp.ci.hi.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `pers-twin-ci-${findings.length + 1}`,
                  detector: "pers_twin_ace_bounds",
                  label: `ACE/ADE ${comp.name} outside its own CI (${rowLabel.slice(0, 42)})`,
                  severity: "HIGH",
                  excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                  reported: `${comp.name} = ${comp.ci.est.raw} (${comp.ci.lo.raw}, ${comp.ci.hi.raw})`,
                  computed: `${comp.ci.lo.raw} ≤ ${comp.name} ≤ ${comp.ci.hi.raw}`,
                  explanation: `Reported variance component ${comp.name} = ${comp.ci.est.raw} is incompatible with its printed confidence interval [${comp.ci.lo.raw}, ${comp.ci.hi.raw}].`,
                  assumption:
                    "Applies when estimate and confidence interval belong to the same ACE/ADE variance component.",
                });
              }
            }
          }
        }
        if (badComp) continue;

        if (
          (tr.aCol >= 0 && !aVal && hasNonBlankMissingToken(aRaw)) ||
          (tr.cCol >= 0 && !cVal && hasNonBlankMissingToken(cRaw)) ||
          (tr.dCol >= 0 && !dVal && hasNonBlankMissingToken(dRaw))
        ) {
          continue;
        }

        const sqSum = !isPctScale
          ? present.reduce((acc, p) => acc + p.v.val * p.v.val, 0)
          : Number.NaN;
        const fitsPathSquared = !isPctScale && Math.abs(sqSum - 1.0) <= 0.04;

        if (!fitsUnity && !fitsPathSquared) {
          const allZeroRow = present.every((p) => Math.abs(p.v.val) < 1e-6);
          if (allZeroRow) continue;
          const compList = present.map((p) => `${p.name}=${p.v.raw}`).join(", ");
          const key = `twin-sum:${rowLabel}:${compList}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `pers-twin-sum-${findings.length + 1}`,
              detector: "pers_twin_ace_bounds",
              label: `ACE/ADE variance components do not sum to ${scaleMax}${isPctScale ? "%" : ""} (${rowLabel.slice(0, 42)})`,
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `${compList} (sum = ${rawSum.toFixed(isPctScale ? 1 : 3)}${isPctScale ? "%" : ""})`,
              computed: `A + C/D + E = ${scaleMax}${isPctScale ? "%" : ""}`,
              explanation: `Standardized twin variance components (${compList}) sum to ${rawSum.toFixed(isPctScale ? 1 : 3)}${isPctScale ? "%" : ""} instead of ${scaleMax}${isPctScale ? "%" : ""} (and squared path sum ${Number.isFinite(sqSum) ? sqSum.toFixed(3) : "n/a"} also fails unity).`,
              assumption:
                "Applies to complete standardized univariate ACE/ADE variance decompositions without omitted residual/sibling-interaction components.",
            });
          }
        }
      }
    }
  }

  return findings;
}

interface DomainSpec {
  name: string;
  domainRe: RegExp;
  facetRe: RegExp;
  equalItemFacets: boolean;
  minFacets: number;
  maxFacets: number;
}

const DOMAIN_SPECS: readonly DomainSpec[] = [
  {
    name: "Neuroticism",
    domainRe:
      /^(?:neo[- ]?(?:pi|ffi)[- ]?[r3]?\s+)?(?:bfi[- ]?2\s+)?(?:ipip[- ]?(?:neo\s+)?)?(?:neuroticism|negative\s+emotionality)(?:\s*\([nN]\))?$/i,
    facetRe:
      /^(?:n\d[:.\s]+)?(?:anxiety|anxiousness|angry\s+hostility|anger|depression|depressiveness|self[- ]consciousness|impulsiveness|immoderation|vulnerability|emotional\s+volatility)$/i,
    equalItemFacets: true,
    minFacets: 3,
    maxFacets: 6,
  },
  {
    name: "Extraversion",
    domainRe:
      /^(?:neo[- ]?(?:pi|ffi)[- ]?[r3]?\s+)?(?:bfi[- ]?2\s+)?(?:ipip[- ]?(?:neo\s+)?)?extraversion(?:\s*\([eE]\))?$/i,
    facetRe:
      /^(?:e\d[:.\s]+)?(?:warmth|friendliness|gregariousness|sociability|assertiveness|activity(?:\s+level)?|energy\s+level|excitement[- ]seeking|positive\s+emotions?|cheerfulness|social\s+self[- ]esteem|social\s+boldness|liveliness)$/i,
    equalItemFacets: false,
    minFacets: 3,
    maxFacets: 6,
  },
  {
    name: "Openness",
    domainRe:
      /^(?:neo[- ]?(?:pi|ffi)[- ]?[r3]?\s+)?(?:bfi[- ]?2\s+)?(?:ipip[- ]?(?:neo\s+)?)?(?:openness(?:\s+to\s+experience)?|open[- ]mindedness)(?:\s*\([oO]\))?$/i,
    facetRe:
      /^(?:o\d[:.\s]+)?(?:fantasy|imagination|aesthetics|aesthetic\s+(?:appreciation|sensitivity)|artistic\s+interests|feelings|emotionality|actions|adventurousness|ideas|intellect|intellectual\s+curiosity|values|liberalism|inquisitiveness|creativity|creative\s+imagination|unconventionality)$/i,
    equalItemFacets: false,
    minFacets: 3,
    maxFacets: 6,
  },
  {
    name: "Agreeableness",
    domainRe:
      /^(?:neo[- ]?(?:pi|ffi)[- ]?[r3]?\s+)?(?:bfi[- ]?2\s+)?(?:ipip[- ]?(?:neo\s+)?)?agreeableness(?:\s*\([aA]\))?$/i,
    facetRe:
      /^(?:a\d[:.\s]+)?(?:trust|straightforwardness|morality|altruism|compliance|cooperation|modesty|tender[- ]mindedness|sympathy|compassion|respectfulness|forgivingness|forgiveness|gentleness|flexibility|patience)$/i,
    equalItemFacets: false,
    minFacets: 3,
    maxFacets: 6,
  },
  {
    name: "Conscientiousness",
    domainRe:
      /^(?:neo[- ]?(?:pi|ffi)[- ]?[r3]?\s+)?(?:bfi[- ]?2\s+)?(?:ipip[- ]?(?:neo\s+)?)?conscientiousness(?:\s*\([cC]\))?$/i,
    facetRe:
      /^(?:c\d[:.\s]+)?(?:competence|self[- ]efficacy|order|orderliness|dutifulness|achievement[- ]striving|self[- ]discipline|deliberation|cautiousness|organization|productiveness|responsibility|diligence|perfectionism|prudence)$/i,
    equalItemFacets: false,
    minFacets: 3,
    maxFacets: 6,
  },
  {
    name: "Honesty-Humility",
    domainRe: /^(?:hexaco\s+)?honesty[- ]humility(?:\s*\([hH]\))?$/i,
    facetRe: /^(?:sincerity|fairness|greed[- ]avoidance|modesty)$/i,
    equalItemFacets: false,
    minFacets: 4,
    maxFacets: 4,
  },
  {
    name: "Emotionality",
    domainRe: /^(?:hexaco\s+)?emotionality(?:\s*\([eE]\))?$/i,
    facetRe: /^(?:fearfulness|anxiety|dependence|sentimentality)$/i,
    equalItemFacets: false,
    minFacets: 4,
    maxFacets: 4,
  },
  {
    name: "Dark Triad",
    domainRe: /^(?:dark\s+triad(?:\s+(?:total|composite|score))?|sd3\s+total|dirty\s+dozen\s+total)$/i,
    facetRe: /^(?:machiavellianism|narcissism|psychopathy)$/i,
    equalItemFacets: true,
    minFacets: 3,
    maxFacets: 3,
  },
];

function cleanTraitLabel(raw: string): string {
  return raw
    .replace(/^\d+\s*[.)]\s*/, "")
    .replace(/\s*\(\s*\d+\s*items?\s*\)\s*$/i, "")
    .replace(/\s*[*†‡a-c]+$/, "")
    .trim();
}

export function scanFacetDomainComposite(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:neuroticism|extraversion|openness|agreeableness|conscientiousness|honesty[- ]humility|dark\s+triad|neo[- ]pi|hexaco|bfi-?2|ipip)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const ctx = getContextWindow(lines, i, 5, 2);
    if (
      /\b(?:t[- ]?score|z[- ]?score|standardized|factor\s+score|irt|theta|rasch|latent|pomp|median|iqr|percentile)\b/i.test(
        `${ctx} ${line}`,
      )
    ) {
      continue;
    }

    const meanCol = hdr.findIndex((h) =>
      /^(?:mean|m|average|m\s*\(sd\)|mean\s*\(sd\)|m\s*±\s*sd|mean\s*±\s*sd)$/i.test(h),
    );
    const sdCol = hdr.findIndex((h) => /^(?:sd|s\.d\.|std\.?\s*dev(?:iation)?)$/i.test(h));
    if (meanCol === -1) continue;
    const isCombinedMeanSd = /\(sd\)|±\s*sd/i.test(hdr[meanCol] ?? "");
    if (!isCombinedMeanSd && sdCol === -1) continue;

    const tableRows: Array<{
      lineNo: number;
      raw: string;
      label: string;
      mean: NumVal;
      sd: NumVal;
    }> = [];
    let blankStreak = 0;
    for (let r = i + 1; r < Math.min(lines.length, i + 110); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) {
        if (/\btable\s+\d+\b/i.test(rowLine)) break;
        blankStreak++;
        if (blankStreak > 2) break;
        continue;
      }
      blankStreak = 0;
      const cells = rowLine.split("\t").map((c) => c.trim());
      if (cells.length <= Math.max(meanCol, sdCol)) continue;
      const label = cleanTraitLabel(cells[0] ?? "");
      if (!label) continue;

      let mean: NumVal | null = null;
      let sd: NumVal | null = null;
      if (isCombinedMeanSd) {
        const parsed = parseMeanSdCell(cells[meanCol] ?? "");
        if (parsed) {
          mean = parsed.mean;
          sd = parsed.sd;
        }
      } else {
        const combined = parseMeanSdCell(cells[meanCol] ?? "");
        if (combined && sdCol === -1) {
          mean = combined.mean;
          sd = combined.sd;
        } else {
          mean = parseNum(cells[meanCol] ?? "");
          sd = sdCol >= 0 ? parseNum(cells[sdCol] ?? "") : null;
        }
      }
      if (!mean || !sd || sd.val <= 0) continue;
      tableRows.push({ lineNo: r, raw: rowLine, label, mean, sd });
    }

    if (tableRows.length < 4) continue;

    for (let idx = 0; idx < tableRows.length; idx++) {
      const domRow = tableRows[idx];
      if (!domRow) continue;
      const spec = DOMAIN_SPECS.find((s) => s.domainRe.test(domRow.label));
      if (!spec) continue;

      const facetsAfter: typeof tableRows = [];
      for (let k = idx + 1; k < Math.min(tableRows.length, idx + 1 + spec.maxFacets); k++) {
        const cand = tableRows[k];
        if (!cand) break;
        if (DOMAIN_SPECS.some((s) => s.domainRe.test(cand.label))) break;
        if (spec.facetRe.test(cand.label)) {
          facetsAfter.push(cand);
        } else {
          break;
        }
      }

      const facetsBefore: typeof tableRows = [];
      if (facetsAfter.length < spec.minFacets) {
        for (let k = idx - 1; k >= Math.max(0, idx - spec.maxFacets); k--) {
          const cand = tableRows[k];
          if (!cand) break;
          if (DOMAIN_SPECS.some((s) => s.domainRe.test(cand.label))) break;
          if (spec.facetRe.test(cand.label)) {
            facetsBefore.unshift(cand);
          } else {
            break;
          }
        }
      }

      const facets = facetsAfter.length >= spec.minFacets ? facetsAfter : facetsBefore;
      if (facets.length < spec.minFacets) continue;

      const sumMean = facets.reduce((a, f) => a + f.mean.val, 0);
      const sumMeanHalf = facets.reduce((a, f) => a + f.mean.halfUlp, 0);
      const avgMean = sumMean / facets.length;
      const minFacetMean = Math.min(...facets.map((f) => f.mean.val - f.mean.halfUlp));
      const maxFacetMean = Math.max(...facets.map((f) => f.mean.val + f.mean.halfUlp));

      const sumSd = facets.reduce((a, f) => a + f.sd.val, 0);
      const sumSdHalf = facets.reduce((a, f) => a + f.sd.halfUlp, 0);
      const avgSd = sumSd / facets.length;
      const maxFacetSd = Math.max(...facets.map((f) => f.sd.val + f.sd.halfUlp));

      const dm = domRow.mean;
      const dsd = domRow.sd;

      const nearSum =
        Math.abs(dm.val - sumMean) <=
        sumMeanHalf + dm.halfUlp + Math.max(0.08, 0.015 * Math.abs(sumMean));
      const inHull =
        dm.val + dm.halfUlp >= minFacetMean - 0.025 &&
        dm.val - dm.halfUlp <= maxFacetMean + 0.025;
      const ratioToSum = sumMean > 0.5 ? dm.val / sumMean : Number.NaN;
      const isIntegerScaledSum =
        Number.isFinite(ratioToSum) &&
        ratioToSum > 1.8 &&
        Math.abs(ratioToSum - Math.round(ratioToSum)) < 0.03;

      if (!nearSum && !inHull && !isIntegerScaledSum) {
        const key = `facet-mean:${spec.name}:${dm.raw}:${avgMean.toFixed(3)}:${sumMean.toFixed(3)}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `pers-facet-mean-${findings.length + 1}`,
            detector: "pers_facet_domain_composite",
            label: `${spec.name} domain Mean contradicts its ${facets.length} constituent facets`,
            severity: "CRITICAL",
            excerpt: `${domRow.label}: M=${dm.raw} (SD=${dsd.raw}) vs ${facets.length} facets [${minFacetMean.toFixed(2)}, ${maxFacetMean.toFixed(2)}]`,
            reported: `${spec.name} Mean = ${dm.raw}`,
            computed: `Facet avg = ${avgMean.toFixed(3)} (hull [${minFacetMean.toFixed(2)}, ${maxFacetMean.toFixed(2)}]); Facet sum = ${sumMean.toFixed(3)}`,
            explanation: `Domain Mean (${dm.raw}) lies strictly outside the convex hull [${minFacetMean.toFixed(2)}, ${maxFacetMean.toFixed(2)}] of its ${facets.length} constituent facets (impossible for any positive-weighted average) and also contradicts their sum (${sumMean.toFixed(3)}).`,
            assumption:
              "Applies when Domain and Facet rows are raw score averages or sums on the same sample without unprinted extra items.",
          });
        }
        continue;
      }

      if (nearSum && !inHull) {
        if (dsd.val - dsd.halfUlp > sumSd + sumSdHalf + 0.05) {
          const key = `facet-sd-sum:${spec.name}:${dsd.raw}:${sumSd.toFixed(3)}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `pers-facet-sd-${findings.length + 1}`,
              detector: "pers_facet_domain_composite",
              label: `${spec.name} summed-domain SD exceeds Cauchy–Schwarz ceiling`,
              severity: "CRITICAL",
              excerpt: `${domRow.label}: M=${dm.raw}, SD=${dsd.raw} vs Σ facet SD = ${sumSd.toFixed(2)}`,
              reported: `Domain SD = ${dsd.raw}`,
              computed: `SD_sum ≤ Σ SD_i = ${sumSd.toFixed(3)}`,
              explanation: `By the triangle/Cauchy–Schwarz inequality, the SD of a sum of ${facets.length} facets cannot exceed the sum of their SDs (${sumSd.toFixed(3)}); reported Domain SD = ${dsd.raw} is mathematically impossible.`,
              assumption:
                "Applies when the Domain score is the sum of the printed facet scores on the same sample.",
            });
          }
        }
      } else if (inHull && !nearSum) {
        const sdCeiling = spec.equalItemFacets ? avgSd + sumSdHalf / facets.length : maxFacetSd;
        if (dsd.val - dsd.halfUlp > sdCeiling + 0.04) {
          const key = `facet-sd-avg:${spec.name}:${dsd.raw}:${sdCeiling.toFixed(3)}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `pers-facet-sd-${findings.length + 1}`,
              detector: "pers_facet_domain_composite",
              label: `${spec.name} average-domain SD exceeds Cauchy–Schwarz ceiling`,
              severity: "CRITICAL",
              excerpt: `${domRow.label}: M=${dm.raw}, SD=${dsd.raw} vs facet SD ceiling ${sdCeiling.toFixed(2)}`,
              reported: `Domain SD = ${dsd.raw}`,
              computed: `SD_avg ≤ ${sdCeiling.toFixed(3)} (max facet SD = ${maxFacetSd.toFixed(3)})`,
              explanation: `By Cauchy–Schwarz, the SD of any positive-weighted average of ${facets.length} facets cannot exceed ${spec.equalItemFacets ? `the average of facet SDs (${avgSd.toFixed(3)})` : `the maximum facet SD (${maxFacetSd.toFixed(3)})`}; reported Domain SD = ${dsd.raw} is mathematically impossible.`,
              assumption:
                "Applies when the Domain score is a weighted or unweighted mean of the printed facet scores.",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanLikertRangeBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());

    const hasSeparateMin = hdr.some((h) => /^min(?:imum)?$/i.test(h));
    const hasSeparateMax = hdr.some((h) => /^max(?:imum)?$/i.test(h));
    if (hasSeparateMin && hasSeparateMax) continue;

    const rangeCol = hdr.findIndex((h) =>
      /^(?:(?:actual|observed|possible|scale|score|theoretical)\s+)?range$|^min\s*[-–—/]\s*max$|^range\s*\(\s*min\s*[-–—/]\s*max\s*\)$/i.test(
        h,
      ),
    );
    const meanCol = hdr.findIndex((h) =>
      /^(?:mean|m|m\s*\(sd\)|mean\s*\(sd\)|m\s*±\s*sd|mean\s*±\s*sd)$/i.test(h),
    );
    const sdCol = hdr.findIndex((h) => /^(?:sd|s\.d\.|std\.?\s*dev(?:iation)?)$/i.test(h));
    const nCol = hdr.findIndex((h) => /^n$/i.test(h));

    if (rangeCol === -1 || meanCol === -1) continue;
    const isCombinedMeanSd = /\(sd\)|±\s*sd/i.test(hdr[meanCol] ?? "");
    const ctx = getContextWindow(lines, i, 5, 2);
    if (
      /\b(?:iqr|interquartile|median|percentile|95%\s*ci|confidence\s+interval)\b/i.test(
        `${ctx} ${line}`,
      )
    ) {
      continue;
    }

    const nCtxMatch = ctx.match(/\b[nN]\s*=\s*(\d{2,6}(?:,\d{3})*)\b/);
    const nCtx = nCtxMatch?.[1] ? Number(nCtxMatch[1].replace(/,/g, "")) : null;

    let blankStreak = 0;
    for (let r = i + 1; r < Math.min(lines.length, i + 120); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) {
        if (/\btable\s+\d+\b/i.test(rowLine)) break;
        blankStreak++;
        if (blankStreak > 2) break;
        continue;
      }
      blankStreak = 0;
      const cells = rowLine.split("\t").map((c) => c.trim());
      if (cells.length <= Math.max(rangeCol, meanCol, sdCol)) continue;
      const rowLabel = cells[0] || `Row ${r - i}`;
      if (/^(?:note|variable|scale|measure|subscale|domain|facet|range|mean|m)$/i.test(rowLabel)) {
        continue;
      }
      if (
        /\b(?:age|year|income|hour|minute|day|month|bmi|weight|height|education)\b/i.test(rowLabel)
      ) {
        continue;
      }

      const rng = parseRangeCell(cells[rangeCol] ?? "");
      if (!rng) continue;

      let mean: NumVal | null = null;
      let sd: NumVal | null = null;
      if (isCombinedMeanSd) {
        const parsed = parseMeanSdCell(cells[meanCol] ?? "");
        if (parsed) {
          mean = parsed.mean;
          sd = parsed.sd;
        }
      } else {
        const combined = parseMeanSdCell(cells[meanCol] ?? "");
        if (combined && sdCol === -1) {
          mean = combined.mean;
          sd = combined.sd;
        } else {
          mean = parseNum(cells[meanCol] ?? "");
          sd = sdCol >= 0 ? parseNum(cells[sdCol] ?? "") : null;
        }
      }
      if (!mean) continue;

      const minBound = rng.lo.decimals === 0 ? rng.lo.val : rng.lo.val - rng.lo.halfUlp;
      const maxBound = rng.hi.decimals === 0 ? rng.hi.val : rng.hi.val + rng.hi.halfUlp;
      const tolM = mean.halfUlp + 0.015;

      if (mean.val < minBound - tolM || mean.val > maxBound + tolM) {
        const key = `likert-mean-oob:${rowLabel}:${rng.lo.raw}:${rng.hi.raw}:${mean.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `pers-likert-mean-${findings.length + 1}`,
            detector: "pers_likert_range_bounds",
            label: `Scale Mean outside its reported [${rng.lo.raw}–${rng.hi.raw}] range (${rowLabel.slice(0, 40)})`,
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
            reported: `Range = ${rng.lo.raw}–${rng.hi.raw}, Mean = ${mean.raw}`,
            computed: `${rng.lo.raw} ≤ Mean ≤ ${rng.hi.raw}`,
            explanation: `The arithmetic mean (${mean.raw}) cannot lie outside the printed score range [${rng.lo.raw}, ${rng.hi.raw}].`,
            assumption:
              "Applies when Range and Mean describe the same variable on the same scoring metric.",
          });
        }
        continue;
      }

      if (!sd || sd.val <= 0) continue;
      const nRow = nCol >= 0 ? parseNum(cells[nCol] ?? "") : null;
      const nUse = nRow && nRow.val >= 2 ? nRow.val : nCtx && nCtx >= 2 ? nCtx : null;
      const mid = (minBound + maxBound) / 2;
      const muLo = Math.max(minBound, mean.val - mean.halfUlp);
      const muHi = Math.min(maxBound, mean.val + mean.halfUlp);
      if (muLo > muHi) continue;
      const worstMean = Math.min(Math.max(mid, muLo), muHi);
      const bdMax = computeBhatiaDavisMaxSd(worstMean, minBound, maxBound, nUse);
      if (bdMax === null) continue;
      const sdMin = Math.max(0, sd.val - sd.halfUlp);
      if (sdMin > bdMax * 1.05 + 0.03) {
        const key = `likert-bd-sd:${rowLabel}:${rng.lo.raw}:${rng.hi.raw}:${mean.raw}:${sd.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `pers-likert-sd-${findings.length + 1}`,
            detector: "pers_likert_range_bounds",
            label: `Scale SD exceeds Bhatia–Davis ceiling for [${rng.lo.raw}–${rng.hi.raw}] (${rowLabel.slice(0, 40)})`,
            severity: "CRITICAL",
            excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
            reported: `Range = ${rng.lo.raw}–${rng.hi.raw}, Mean = ${mean.raw}, SD = ${sd.raw}`,
            computed: `Max possible SD ≤ ${bdMax.toFixed(3)}`,
            explanation: `By the Bhatia–Davis inequality on [${rng.lo.raw}, ${rng.hi.raw}] with Mean = ${mean.raw}, sample SD cannot exceed ${bdMax.toFixed(3)}; reported SD = ${sd.raw} is mathematically impossible.`,
            assumption:
              "Applies to raw sample descriptives where Range, Mean, and SD share the same scoring metric.",
          });
        }
      }
    }
  }

  return findings;
}

export function scanProfileAgreementBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:self[- ]other|cross[- ]observer|profile\s+(?:agreement|similarity|correlation|stability)|double[- ]entry|distinctive\s+(?:agreement|accuracy|profile)|overall\s+(?:agreement|accuracy|profile)|rank[- ]order\s+stability|informant\s+agreement)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const hasPsychDisattCue = /disattenuat|attenuation|thorndike|range\s*restriction/i.test(norm);
  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const ctx = getContextWindow(lines, i, 5, 2);
    const profCtx =
      /\b(?:self[- ]other|cross[- ]observer|profile\s+(?:agreement|similarity|correlation|stability)|double[- ]entry|distinctive\s+(?:agreement|accuracy|profile|r)|overall\s+(?:agreement|accuracy|profile|r)|rank[- ]order\s+stability|informant\s+agreement|r_?q\b|r_?de\b)\b/i.test(
        `${ctx} ${line}`,
      );
    if (!profCtx) continue;
    if (/\b(?:mean\s*\(sd\)|m\s*\(sd\)|median\s*\(iqr\)|descriptive\s+information)\b/i.test(`${ctx} ${line}`)) {
      continue;
    }

    const corrCols: Array<{
      col: number;
      label: string;
      isCorrected: boolean;
      isFisherZ: boolean;
      isIcc: boolean;
    }> = [];
    const ciColByCorr = new Map<number, number>();
    let rawCorrCol = -1;
    let relCorrCol = -1;

    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      if (
        /^(?:r|r_?q|r_?de|r_?tt|r_?obs|r_?raw|r_?c|r_?true|ρ|rho|icc|overall\s+(?:r|agreement|similarity|accuracy)|distinctive\s+(?:r|agreement|similarity|accuracy)|normative\s+(?:r|agreement|similarity|accuracy)|self[- ]other(?:\s+r)?|cross[- ]observer(?:\s+r)?|profile\s+(?:agreement|similarity)|rank[- ]order(?:\s+stability)?|(?:uncorrected|raw|observed)\s+r|(?:corrected|true[- ]score)\s+r)$/i.test(
          h,
        )
      ) {
        const isCorrected = /\b(?:corrected|true[- ]score|r_?c|r_?true|disattenuat)\b/i.test(h);
        const isFisherZ = /\bfisher|z_?r|\bz\b/i.test(h);
        const isIcc = /^icc\b/i.test(h);
        corrCols.push({ col: c, label: h, isCorrected, isFisherZ, isIcc });
        if (/\b(?:uncorrected|raw|observed|r_?obs|r_?raw)\b/i.test(h) && rawCorrCol === -1) {
          rawCorrCol = c;
        }
        if (isCorrected && relCorrCol === -1) {
          relCorrCol = c;
        }
        const nextH = hdr[c + 1] ?? "";
        if (/^(?:95%\s*)?ci$|^95%\s*ci\b/i.test(nextH)) {
          ciColByCorr.set(c, c + 1);
        }
      }
    }
    if (corrCols.length === 0) continue;

    const isCovariateAdj =
      /\b(?:partial|covariate|adjusted\s+for|controlled\s+for|residualized|regression)\b/i.test(
        `${ctx} ${line}`,
      );
    const isRelCorrected =
      /\b(?:reliability|unreliability|measurement\s+error|spearman|true[- ]score|corrected\s+for\s+unreliability|alpha)\b/i.test(
        `${ctx} ${line}`,
      );

    let blankStreak = 0;
    for (let r = i + 1; r < Math.min(lines.length, i + 100); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) {
        if (/\btable\s+\d+\b/i.test(rowLine)) break;
        blankStreak++;
        if (blankStreak > 2) break;
        continue;
      }
      blankStreak = 0;
      const cells = rowLine.split("\t").map((c) => c.trim());
      if (cells.length < 2) continue;
      const rowLabel = cells[0] || `Row ${r - i}`;
      if (/^(?:note|trait|scale|domain|facet|variable|measure|n\b)$/i.test(rowLabel)) continue;
      if (
        /\b(?:n\s*=|sample\s+size|age|mean\s+age|items?|k\b|mean\s*\(sd\)|m\s*\(sd\)|median)\b/i.test(
          rowLabel,
        )
      ) {
        continue;
      }

      for (const cc of corrCols) {
        if (cc.isFisherZ) continue;
        const cellRaw = cells[cc.col] ?? "";
        const embedded = parseEstWithCi(cellRaw);
        const val = embedded?.est ?? parseLeadingNum(cellRaw);
        if (!val || val.isPercent) continue;

        if (!cc.isCorrected && Math.abs(val.val) > 1.001 && Math.abs(val.val) < 10) {
          const key = `prof-r-oob:${rowLabel}:${cc.label}:${val.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `pers-prof-r-${findings.length + 1}`,
              detector: "pers_profile_agreement_bounds",
              label: `Profile/cross-observer correlation exceeds |1.0| (${rowLabel.slice(0, 40)})`,
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `${cc.label} = ${val.raw}`,
              computed: "-1 ≤ r ≤ 1",
              explanation: `Observed profile or cross-observer correlation (${cc.label} = ${val.raw}) exceeds the mathematical bound [-1, 1].`,
              assumption:
                "Applies to observed correlations (not Fisher-z transformed or reliability-disattenuated true-score correlations).",
            });
          }
        }

        const sepCiCol = ciColByCorr.get(cc.col);
        const ci = embedded
          ? { lo: embedded.lo, hi: embedded.hi }
          : sepCiCol !== undefined
            ? parseCiCell(cells[sepCiCol] ?? "")
            : null;
        if (ci && !cc.isCorrected) {
          const tol = Math.max(val.halfUlp, ci.lo.halfUlp, ci.hi.halfUlp) + 0.005;
          if (ci.lo.val > ci.hi.val + tol) {
            const key = `prof-ci-inv:${rowLabel}:${cc.label}:${ci.lo.raw}:${ci.hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pers-prof-ci-${findings.length + 1}`,
                detector: "pers_profile_agreement_bounds",
                label: `Inverted profile/agreement CI (${rowLabel.slice(0, 40)})`,
                severity: "HIGH",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `${cc.label} = ${val.raw} [${ci.lo.raw}, ${ci.hi.raw}]`,
                computed: "CI lower ≤ upper",
                explanation: `Reported confidence interval lower bound (${ci.lo.raw}) exceeds upper bound (${ci.hi.raw}).`,
                assumption: "Applies when estimate and confidence interval describe the same correlation.",
              });
            }
          } else if (val.val < ci.lo.val - tol || val.val > ci.hi.val + tol) {
            const key = `prof-ci-oob:${rowLabel}:${cc.label}:${val.raw}:${ci.lo.raw}:${ci.hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pers-prof-ci-${findings.length + 1}`,
                detector: "pers_profile_agreement_bounds",
                label: `Profile/agreement correlation outside its own CI (${rowLabel.slice(0, 40)})`,
                severity: "CRITICAL",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `${cc.label} = ${val.raw} [${ci.lo.raw}, ${ci.hi.raw}]`,
                computed: `${ci.lo.raw} ≤ r ≤ ${ci.hi.raw}`,
                explanation: `Reported profile/cross-observer correlation (${val.raw}) falls strictly outside its own confidence interval [${ci.lo.raw}, ${ci.hi.raw}].`,
                assumption: "Applies when point estimate and CI refer to the same correlation parameter.",
              });
            }
          } else if (ci.hi.val > 1.005 || (!cc.isIcc && ci.lo.val < -1.005)) {
            const key = `prof-ci-gt1:${rowLabel}:${cc.label}:${ci.lo.raw}:${ci.hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pers-prof-ci-${findings.length + 1}`,
                detector: "pers_profile_agreement_bounds",
                label: `Profile/agreement CI extends beyond [-1, 1] (${rowLabel.slice(0, 40)})`,
                severity: "HIGH",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `${cc.label} = ${val.raw} [${ci.lo.raw}, ${ci.hi.raw}]`,
                computed: "-1 ≤ CI_lo ≤ CI_hi ≤ 1",
                explanation: `Confidence interval [${ci.lo.raw}, ${ci.hi.raw}] for an observed correlation extends outside the mathematical bounds [-1, 1].`,
                assumption:
                  "Applies to back-transformed or bootstrap CIs on the r metric (not Fisher-z scale or average-measures ICC lower bounds).",
              });
            }
          }
        }
      }

      if (
        !hasPsychDisattCue &&
        rawCorrCol >= 0 &&
        relCorrCol >= 0 &&
        isRelCorrected &&
        !isCovariateAdj
      ) {
        const rRaw = parseLeadingNum(cells[rawCorrCol] ?? "");
        const rCor = parseLeadingNum(cells[relCorrCol] ?? "");
        if (
          rRaw &&
          rCor &&
          !rRaw.isPercent &&
          !rCor.isPercent &&
          Math.abs(rRaw.val) >= 0.05 &&
          Math.abs(rRaw.val) < 1
        ) {
          if (
            Math.abs(rRaw.val) > 0.08 &&
            Math.abs(rCor.val) > 0.08 &&
            Math.sign(rRaw.val) !== Math.sign(rCor.val)
          ) {
            const key = `prof-dis-sign:${rowLabel}:${rRaw.raw}:${rCor.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pers-prof-dis-${findings.length + 1}`,
                detector: "pers_profile_agreement_bounds",
                label: `Reliability-corrected agreement flips sign (${rowLabel.slice(0, 40)})`,
                severity: "CRITICAL",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `Observed r = ${rRaw.raw}, Corrected r = ${rCor.raw}`,
                computed: "Reliability correction preserves sign",
                explanation: `Dividing an observed cross-observer correlation (${rRaw.raw}) by √(r_xx·r_yy) > 0 cannot invert its sign to ${rCor.raw}.`,
                assumption: "Applies to reliability-corrected correlations without reverse-scoring.",
              });
            }
          } else if (
            Math.abs(rCor.val) + rCor.halfUlp < Math.abs(rRaw.val) - rRaw.halfUlp - 0.015
          ) {
            const key = `prof-dis-shrink:${rowLabel}:${rRaw.raw}:${rCor.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pers-prof-dis-${findings.length + 1}`,
                detector: "pers_profile_agreement_bounds",
                label: `Reliability-corrected agreement smaller than observed r (${rowLabel.slice(0, 40)})`,
                severity: "CRITICAL",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `Observed r = ${rRaw.raw}, Corrected r = ${rCor.raw}`,
                computed: `|r_corrected| ≥ |r_observed| (${Math.abs(rRaw.val).toFixed(3)})`,
                explanation: `Correcting for measurement unreliability divides by √(r_xx·r_yy) ≤ 1 and cannot shrink |r| from ${Math.abs(rRaw.val).toFixed(3)} to ${Math.abs(rCor.val).toFixed(3)}.`,
                assumption:
                  "Applies to reliability-corrected correlations (not partial or covariate-adjusted correlations).",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

interface ChangeBlock {
  m1Col: number;
  sd1Col: number;
  m2Col: number;
  sd2Col: number;
  sdChgCol: number;
  dCol: number;
  t1Combined: boolean;
  t2Combined: boolean;
}

export function scanChangeDBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const prevLine = i > 0 ? (lines[i - 1] ?? "") : "";
    const prevHdr = prevLine.includes("\t") ? prevLine.split("\t").map((c) => c.trim()) : [];

    const ctx = getContextWindow(lines, i, 5, 2);
    if (
      /\b(?:between[- ]group|adjusted\s+d|covariate|residualized|latent\s+change|difference[- ]in[- ]differences|interaction\s+d|standardized\s+slope|b\s*=\s*slope)\b/i.test(
        `${ctx} ${prevLine} ${line}`,
      )
    ) {
      continue;
    }

    const blocks: ChangeBlock[] = [];

    const t1Col = hdr.findIndex((h) =>
      /^(?:t1|time\s*1|wave\s*1|baseline|pre(?:[- ]?test)?)(?:\s*(?:m\s*\(sd\)|mean\s*\(sd\)|m\s*±\s*sd|mean\s*±\s*sd))?$/i.test(
        h,
      ),
    );
    const t2Col = hdr.findIndex((h) =>
      /^(?:t2|time\s*2|wave\s*2|follow[- ]?up|post(?:[- ]?test)?)(?:\s*(?:m\s*\(sd\)|mean\s*\(sd\)|m\s*±\s*sd|mean\s*±\s*sd))?$/i.test(
        h,
      ),
    );
    const dCols = hdr
      .map((h, idx) => ({ h, idx }))
      .filter(({ h }) =>
        /^(?:d|cohen['’]?s?\s*d|hedges['’]?\s*g|d\s*_?\s*(?:rm|av|z|change)?|smd)$/i.test(h),
      )
      .map((x) => x.idx);

    const firstDCol = dCols[0];
    if (t1Col >= 0 && t2Col > t1Col && dCols.length === 1 && firstDCol !== undefined && firstDCol > t2Col) {
      const sdChgCol = hdr.findIndex((h) =>
        /^(?:sd\s*_?\s*(?:diff|change|Δ)|change\s+sd)$/i.test(h),
      );
      blocks.push({
        m1Col: t1Col,
        sd1Col: -1,
        m2Col: t2Col,
        sd2Col: -1,
        sdChgCol,
        dCol: firstDCol,
        t1Combined: true,
        t2Combined: true,
      });
    }

    if (blocks.length === 0 && prevHdr.length > 0) {
      const meanCols: number[] = [];
      for (let c = 0; c < hdr.length; c++) {
        if (/^(?:m|mean)$/i.test(hdr[c] ?? "") && /^(?:sd|s\.d\.)$/i.test(hdr[c + 1] ?? "")) {
          meanCols.push(c);
        }
      }
      const prevHasT1T2 =
        /\b(?:t1|time\s*1|wave\s*1|baseline|pre(?:[- ]?test)?)\b/i.test(prevLine) &&
        /\b(?:t2|time\s*2|wave\s*2|follow[- ]?up|post(?:[- ]?test)?)\b/i.test(prevLine);
      const prevDCols = prevHdr
        .map((h, idx) => ({ h, idx }))
        .filter(({ h }) =>
          /^(?:d|cohen['’]?s?\s*d|hedges['’]?\s*g|d\s*_?\s*(?:rm|av|z|change)?|smd)$/i.test(h),
        )
        .map((x) => x.idx);
      const allDCols = [...new Set([...dCols, ...prevDCols])].toSorted((a, b) => a - b);

      if (prevHasT1T2 && meanCols.length >= 2 && allDCols.length >= 1) {
        const pairCount = Math.floor(meanCols.length / 2);
        if (allDCols.length === pairCount) {
          for (let b = 0; b < pairCount; b++) {
            const m1 = meanCols[b * 2];
            const m2 = meanCols[b * 2 + 1];
            const dc = allDCols[b];
            if (m1 !== undefined && m2 !== undefined && dc !== undefined && dc > m2 + 1) {
              blocks.push({
                m1Col: m1,
                sd1Col: m1 + 1,
                m2Col: m2,
                sd2Col: m2 + 1,
                sdChgCol: -1,
                dCol: dc,
                t1Combined: false,
                t2Combined: false,
              });
            }
          }
        }
      }
    }

    if (blocks.length === 0) {
      const m1 = hdr.findIndex((h) =>
        /^(?:t1|time\s*1|wave\s*1|baseline|pre)\s*(?:m|mean)$/i.test(h),
      );
      const sd1 = hdr.findIndex((h) => /^(?:t1|time\s*1|wave\s*1|baseline|pre)\s*sd$/i.test(h));
      const m2 = hdr.findIndex((h) =>
        /^(?:t2|time\s*2|wave\s*2|follow[- ]?up|post)\s*(?:m|mean)$/i.test(h),
      );
      const sd2 = hdr.findIndex((h) =>
        /^(?:t2|time\s*2|wave\s*2|follow[- ]?up|post)\s*sd$/i.test(h),
      );
      const sdChg = hdr.findIndex((h) =>
        /^(?:sd\s*_?\s*(?:diff|change|Δ)|change\s+sd)$/i.test(h),
      );
      if (
        m1 >= 0 &&
        sd1 >= 0 &&
        m2 >= 0 &&
        sd2 >= 0 &&
        dCols.length === 1 &&
        firstDCol !== undefined &&
        firstDCol > m2
      ) {
        blocks.push({
          m1Col: m1,
          sd1Col: sd1,
          m2Col: m2,
          sd2Col: sd2,
          sdChgCol: sdChg,
          dCol: firstDCol,
          t1Combined: false,
          t2Combined: false,
        });
      }
    }

    if (blocks.length === 0) continue;

    const explicitT2MinusT1 =
      /\b(?:t2\s*[−–-]\s*t1|follow[- ]?up\s*[−–-]\s*baseline|post\s*[−–-]\s*pre|wave\s*2\s*[−–-]\s*wave\s*1)\b/i.test(
        `${ctx} ${prevLine} ${line}`,
      );
    const explicitT1MinusT2 =
      /\b(?:t1\s*[−–-]\s*t2|baseline\s*[−–-]\s*follow[- ]?up|pre\s*[−–-]\s*post)\b/i.test(
        `${ctx} ${prevLine} ${line}`,
      );

    const parsedBlocks: Array<
      Array<{
        rowLine: string;
        rowLabel: string;
        m1: NumVal;
        sd1: NumVal;
        m2: NumVal;
        sd2: NumVal;
        sdChg: NumVal | null;
        d: NumVal;
      }>
    > = blocks.map(() => []);

    let blankStreak = 0;
    for (let r = i + 1; r < Math.min(lines.length, i + 100); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) {
        if (/\btable\s+\d+\b/i.test(rowLine)) break;
        blankStreak++;
        if (blankStreak > 2) break;
        continue;
      }
      blankStreak = 0;
      const cells = rowLine.split("\t").map((c) => c.trim());
      const rowLabel = cells[0] || `Row ${r - i}`;
      if (/^(?:note|trait|scale|variable|outcome|domain|m|mean)$/i.test(rowLabel)) continue;

      for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
        const blk = blocks[bIdx];
        const bucket = parsedBlocks[bIdx];
        if (!blk || !bucket || cells.length <= blk.dCol) continue;
        let m1: NumVal | null = null;
        let sd1: NumVal | null = null;
        let m2: NumVal | null = null;
        let sd2: NumVal | null = null;
        if (blk.t1Combined) {
          const p1 = parseMeanSdCell(cells[blk.m1Col] ?? "");
          if (p1) {
            m1 = p1.mean;
            sd1 = p1.sd;
          }
        } else {
          m1 = parseNum(cells[blk.m1Col] ?? "");
          sd1 = parseNum(cells[blk.sd1Col] ?? "");
        }
        if (blk.t2Combined) {
          const p2 = parseMeanSdCell(cells[blk.m2Col] ?? "");
          if (p2) {
            m2 = p2.mean;
            sd2 = p2.sd;
          }
        } else {
          m2 = parseNum(cells[blk.m2Col] ?? "");
          sd2 = parseNum(cells[blk.sd2Col] ?? "");
        }
        const dVal = parseLeadingNum(cells[blk.dCol] ?? "");
        const sdChg = blk.sdChgCol >= 0 ? parseNum(cells[blk.sdChgCol] ?? "") : null;
        if (!m1 || !sd1 || !m2 || !sd2 || !dVal || sd1.val <= 0 || sd2.val <= 0 || dVal.isPercent) {
          continue;
        }
        bucket.push({
          rowLine,
          rowLabel,
          m1,
          sd1,
          m2,
          sd2,
          sdChg,
          d: dVal,
        });
      }
    }

    for (const rows of parsedBlocks) {
      if (rows.length === 0) continue;
      let sameSignCount = 0;
      let oppSignCount = 0;
      let posDeltaRows = 0;
      let negDeltaRows = 0;
      let hasNegativeD = false;
      for (const row of rows) {
        const delta = row.m2.val - row.m1.val;
        const sdP = Math.sqrt((row.sd1.val * row.sd1.val + row.sd2.val * row.sd2.val) / 2);
        if (row.d.val < -0.005) hasNegativeD = true;
        if (
          Math.abs(delta) > Math.max(0.06 * sdP, row.m1.halfUlp + row.m2.halfUlp + 0.01) &&
          Math.abs(row.d.val) > 0.05
        ) {
          if (delta > 0) posDeltaRows++;
          else negDeltaRows++;
          if (Math.sign(delta) === Math.sign(row.d.val)) sameSignCount++;
          else oppSignCount++;
        }
      }
      const isUnsignedMagnitudeTable =
        !hasNegativeD && posDeltaRows >= 1 && negDeltaRows >= 1 && !explicitT2MinusT1 && !explicitT1MinusT2;
      const expectedSign = isUnsignedMagnitudeTable
        ? 0
        : sameSignCount >= 2 && sameSignCount > oppSignCount
          ? 1
          : oppSignCount >= 2 && oppSignCount > sameSignCount
            ? -1
            : explicitT2MinusT1
              ? 1
              : explicitT1MinusT2
                ? -1
                : rows.length === 1 && hasNegativeD
                  ? 1
                  : 0;

      for (const row of rows) {
        const { m1, sd1, m2, sd2, sdChg, d, rowLabel, rowLine } = row;
        const delta = m2.val - m1.val;
        const absDelta = Math.abs(delta);
        const deltaHalf = m1.halfUlp + m2.halfUlp;
        const sdP = Math.sqrt((sd1.val * sd1.val + sd2.val * sd2.val) / 2);

        if (absDelta < 1e-9 && Math.abs(d.val) - d.halfUlp >= 0.25) {
          const key = `chg-zero:${rowLabel}:${m1.raw}:${m2.raw}:${d.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `pers-chg-zero-${findings.length + 1}`,
              detector: "pers_change_d_bounds",
              label: `Non-zero longitudinal d despite identical T1/T2 means (${rowLabel.slice(0, 38)})`,
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `T1 = ${m1.raw} (${sd1.raw}), T2 = ${m2.raw} (${sd2.raw}), d = ${d.raw}`,
              computed: "ΔM = 0 → d = 0.00",
              explanation: `T1 Mean (${m1.raw}) and T2 Mean (${m2.raw}) are identical, so no standard denominator can yield standardized mean-level change d = ${d.raw}.`,
              assumption:
                "Applies to longitudinal mean-level change d computed from the printed T1 and T2 means.",
            });
          }
          continue;
        }

        if (
          expectedSign !== 0 &&
          absDelta > Math.max(0.08 * sdP, deltaHalf + 0.02) &&
          Math.abs(d.val) > 0.08 &&
          Math.sign(delta) * expectedSign !== Math.sign(d.val)
        ) {
          const key = `chg-sign:${rowLabel}:${m1.raw}:${m2.raw}:${d.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `pers-chg-sign-${findings.length + 1}`,
              detector: "pers_change_d_bounds",
              label: `Longitudinal d sign contradicts T1→T2 mean change (${rowLabel.slice(0, 38)})`,
              severity: "CRITICAL",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `T1 = ${m1.raw} (${sd1.raw}), T2 = ${m2.raw} (${sd2.raw}), d = ${d.raw}`,
              computed: `ΔM = ${(delta * expectedSign).toFixed(3)} → sign(d) must be ${delta * expectedSign > 0 ? "+" : "−"}`,
              explanation: `Following the table's ${expectedSign > 0 ? "T2 − T1" : "T1 − T2"} sign convention, the mean changed by ${(delta * expectedSign).toFixed(3)} yet reported d = ${d.raw} has the opposite sign.`,
              assumption:
                "Applies when all rows in the table follow a uniform signed longitudinal contrast direction.",
            });
          }
          continue;
        }

        const absD = Math.abs(d.val);
        const absDLo = Math.max(0, absD - d.halfUlp);
        const absDHi = absD + d.halfUlp;
        const maxDelta = absDelta + deltaHalf;
        const minDelta = Math.max(0, absDelta - deltaHalf);
        const sd1Lo = Math.max(1e-6, sd1.val - sd1.halfUlp);
        const sd2Lo = Math.max(1e-6, sd2.val - sd2.halfUlp);
        const sd1Hi = sd1.val + sd1.halfUlp;
        const sd2Hi = sd2.val + sd2.halfUlp;

        if (sdChg && sdChg.val > 0) {
          const sdCLo = Math.max(1e-6, sdChg.val - sdChg.halfUlp);
          const sdCHi = sdChg.val + sdChg.halfUlp;
          const denomLo = Math.min(sd1Lo, sd2Lo, sdCLo);
          const denomHi = Math.max(sd1Hi, sd2Hi, sdCHi);
          const maxPossD = maxDelta / denomLo;
          const minPossD = (minDelta / denomHi) * 0.85;
          if (
            absDLo > maxPossD * 1.06 + 0.04 ||
            (minDelta > 0.15 * sdP && absDHi < minPossD - 0.04)
          ) {
            const key = `chg-exact:${rowLabel}:${m1.raw}:${m2.raw}:${sdChg.raw}:${d.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pers-chg-mag-${findings.length + 1}`,
                detector: "pers_change_d_bounds",
                label: `Longitudinal d contradicts T1/T2 means and SDs (${rowLabel.slice(0, 38)})`,
                severity: "CRITICAL",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `T1 = ${m1.raw} (${sd1.raw}), T2 = ${m2.raw} (${sd2.raw}), SD_change = ${sdChg.raw}, d = ${d.raw}`,
                computed: `|d| ∈ [${minPossD.toFixed(3)}, ${maxPossD.toFixed(3)}] across SD_T1, SD_T2, SD_pooled, SD_change`,
                explanation: `Reported |d| = ${absD.toFixed(3)} contradicts every standard longitudinal denominator (SD_T1 = ${sd1.raw}, SD_T2 = ${sd2.raw}, SD_pooled = ${sdP.toFixed(2)}, SD_change = ${sdChg.raw}).`,
                assumption:
                  "Applies to unadjusted standardized mean-level change d computed from the printed T1/T2 descriptives.",
              });
            }
          }
          continue;
        }

        const sdDiffMin = Math.max(0, Math.abs(sd1.val - sd2.val) - sd1.halfUlp - sd2.halfUlp);
        if (sdDiffMin > 0.05 * Math.max(sd1.val, sd2.val)) {
          const minDenom = Math.min(sd1Lo, sd2Lo, sdDiffMin);
          const maxPossD = maxDelta / minDenom;
          if (absDLo > maxPossD * 1.1 + 0.06) {
            const key = `chg-upper:${rowLabel}:${m1.raw}:${sd1.raw}:${m2.raw}:${sd2.raw}:${d.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `pers-chg-upper-${findings.length + 1}`,
                detector: "pers_change_d_bounds",
                label: `Longitudinal |d| exceeds triangle-inequality ceiling (${rowLabel.slice(0, 38)})`,
                severity: "CRITICAL",
                excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `T1 = ${m1.raw} (${sd1.raw}), T2 = ${m2.raw} (${sd2.raw}), d = ${d.raw}`,
                computed: `|d| ≤ |ΔM| / |SD1 − SD2| = ${maxPossD.toFixed(3)}`,
                explanation: `For any test–retest correlation r ∈ [−1, 1], SD_change ≥ |SD1 − SD2| ≥ ${sdDiffMin.toFixed(3)} and SD_rm ≥ √(SD1·SD2), capping |d| at ${maxPossD.toFixed(3)}; reported d = ${d.raw} is mathematically impossible.`,
                assumption:
                  "Applies to standard longitudinal Cohen's d variants (d_T1, d_T2, d_pooled, d_av, d_rm, d_z).",
              });
            }
            continue;
          }
        }

        const relSdDiff = Math.abs(sd1.val - sd2.val) / Math.max(sd1.val, sd2.val);
        if (
          relSdDiff <= 0.1 &&
          minDelta / Math.max(sd1.val, sd2.val) >= 0.35 &&
          absDHi < (minDelta / (sd1Hi + sd2Hi)) * 0.5 - 0.04
        ) {
          const minDz = minDelta / (sd1Hi + sd2Hi);
          const key = `chg-lower:${rowLabel}:${m1.raw}:${sd1.raw}:${m2.raw}:${sd2.raw}:${d.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `pers-chg-lower-${findings.length + 1}`,
              detector: "pers_change_d_bounds",
              label: `Longitudinal |d| below triangle-inequality floor (${rowLabel.slice(0, 38)})`,
              severity: "HIGH",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `T1 = ${m1.raw} (${sd1.raw}), T2 = ${m2.raw} (${sd2.raw}), d = ${d.raw}`,
              computed: `|d| ≥ |ΔM| / (SD1 + SD2) = ${minDz.toFixed(3)}`,
              explanation: `Even under r = −1 (SD_change = SD1 + SD2 = ${(sd1Hi + sd2Hi).toFixed(2)}), |d| must be at least ${minDz.toFixed(3)}; reported d = ${d.raw} is impossibly small for ΔM = ${absDelta.toFixed(3)}.`,
              assumption: "Applies to unadjusted longitudinal Cohen's d on the same sample.",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanFieldPersonalityPsych(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanCircumplexSsm(text),
    ...scanTwinAceBounds(text),
    ...scanFacetDomainComposite(text),
    ...scanLikertRangeBounds(text),
    ...scanProfileAgreementBounds(text),
    ...scanChangeDBounds(text),
  ];
}
