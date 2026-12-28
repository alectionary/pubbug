import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

interface ParsedTable {
  caption: string;
  headers: string[];
  rows: string[][];
}

const SUMMARY_ROW_RE =
  /^(?:mean|average|avg\.?|grand\s+mean|overall\s+mean|arithmetic\s+mean|min(?:imum)?|max(?:imum)?|median|sd|s\.d\.|std\.?\s*dev\.?|se|s\.e\.|iqr|range|cv|c\.v\.|total|sum|overall|pooled|summary|rank|count|n)\b/i;

const GEOMEAN_ROW_RE = /\b(?:geometric\s+mean|geo\.?\s*mean|geomean)\b/i;

const BEFORE_AFTER_CUE =
  /\b(?:before|after|prior\s+to|following|improved\s+from|increased\s+from|decreased\s+from|rose\s+from|dropped\s+from|compared\s+with|versus|vs\.?)\b/i;

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-");
}

function parseSciOrDec(raw: string): NumVal | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "")
    .replace(/\s*[*†‡a-c]+$/i, "")
    .trim();
  if (!cleaned || /^[<>≤≥~≈]/.test(cleaned)) return null;

  const sciMul = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[×xX*]\s*10\s*\^?\s*([+-]?\d+)$/,
  );
  if (sciMul?.[1] && sciMul[2]) {
    const mantStr = sciMul[1].replace(/^\+/, "");
    const exp = Number(sciMul[2]);
    const mant = Number(mantStr);
    if (!Number.isFinite(mant) || !Number.isFinite(exp) || Math.abs(exp) > 30) return null;
    const dot = mantStr.indexOf(".");
    const decimals = dot === -1 ? 0 : mantStr.length - dot - 1;
    const scale = Math.pow(10, exp);
    return {
      val: mant * scale,
      raw: cleaned,
      decimals,
      halfUlp: 0.5 * Math.pow(10, -decimals) * scale,
      isPercent: false,
    };
  }

  const sciE = cleaned.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))[eE]([+-]?\d+)$/);
  if (sciE?.[1] && sciE[2]) {
    const mantStr = sciE[1].replace(/^\+/, "");
    const exp = Number(sciE[2]);
    const mant = Number(mantStr);
    if (!Number.isFinite(mant) || !Number.isFinite(exp) || Math.abs(exp) > 30) return null;
    const dot = mantStr.indexOf(".");
    const decimals = dot === -1 ? 0 : mantStr.length - dot - 1;
    const scale = Math.pow(10, exp);
    return {
      val: mant * scale,
      raw: cleaned,
      decimals,
      halfUlp: 0.5 * Math.pow(10, -decimals) * scale,
      isPercent: false,
    };
  }

  const dec = cleaned.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(%?)?$/);
  if (!dec?.[1]) return null;
  const numStr = dec[1].replace(/^\+/, "");
  const val = Number(numStr);
  if (!Number.isFinite(val)) return null;
  const dot = numStr.indexOf(".");
  const decimals = dot === -1 ? 0 : numStr.length - dot - 1;
  return {
    val,
    raw: numStr + (dec[2] ? "%" : ""),
    decimals,
    halfUlp: 0.5 * Math.pow(10, -decimals),
    isPercent: Boolean(dec[2]),
  };
}

function parseLeadingNum(raw: string): NumVal | null {
  const direct = parseSciOrDec(raw);
  if (direct) return direct;
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!cleaned || /^[<>≤≥~≈]/.test(cleaned)) return null;
  const m = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(?:\s*(%))?(?:\s*[*†‡]+)?\s*(?:[[(,;±]|\b(?:h|hr|hrs|hours?|min|mins|minutes?|s|sec|secs|seconds?|d|day|days|wk|wks|weeks?|mo|mos|months?|yr|yrs|years?)\b)/i,
  );
  if (!m?.[1]) return null;
  return parseSciOrDec(`${m[1]}${m[2] ?? ""}`);
}

function isLikelyHeaderRow(cells: string[]): boolean {
  let nonEmpty = 0;
  let numeric = 0;
  for (const c of cells) {
    const t = c.trim();
    if (!t) continue;
    nonEmpty++;
    if (parseSciOrDec(t) !== null) numeric++;
  }
  return nonEmpty >= 2 && numeric / nonEmpty < 0.4;
}

function parseTables(text: string): ParsedTable[] {
  const lines = text.split(/\r?\n/);
  const tables: ParsedTable[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) {
      i++;
      continue;
    }
    const captionLines: string[] = [];
    for (let k = Math.max(0, i - 4); k < i; k++) {
      const cl = (lines[k] ?? "").trim();
      if (cl && !cl.includes("\t") && cl.length < 320) captionLines.push(cl);
    }
    const block: string[][] = [];
    while (i < lines.length && (lines[i] ?? "").includes("\t")) {
      block.push((lines[i] ?? "").split("\t").map((c) => c.trim()));
      i++;
    }
    if (block.length < 2) continue;
    const first = block[0] ?? [];
    const second = block[1];
    let headers = first;
    let dataStart = 1;
    if (second && block.length >= 3 && isLikelyHeaderRow(second)) {
      const mergedLen = Math.max(first.length, second.length);
      const merged: string[] = [];
      let carry = "";
      for (let c = 0; c < mergedLen; c++) {
        const h1 = (first[c] ?? "").trim();
        const h2 = (second[c] ?? "").trim();
        if (h1) carry = h1;
        if (h1 && h2 && h1.toLowerCase() !== h2.toLowerCase()) {
          merged.push(`${h1} ${h2}`);
        } else if (h2 && carry && c > 0 && !h1) {
          merged.push(`${carry} ${h2}`);
        } else {
          merged.push(h2 || h1);
        }
      }
      headers = merged;
      dataStart = 2;
    }
    tables.push({
      caption: captionLines.join(" ").slice(0, 420),
      headers,
      rows: block.slice(dataStart),
    });
  }
  return tables;
}

function intervalProduct(
  aLo: number,
  aHi: number,
  bLo: number,
  bHi: number,
): [number, number] {
  const prods = [aLo * bLo, aLo * bHi, aHi * bLo, aHi * bHi];
  return [Math.min(...prods), Math.max(...prods)];
}

export function computeProcessCapability(
  usl: number,
  lsl: number,
  mean: number,
  sd: number,
): { cp: number; cpu: number; cpl: number; cpk: number } | null {
  if (
    !Number.isFinite(usl) ||
    !Number.isFinite(lsl) ||
    !Number.isFinite(mean) ||
    !Number.isFinite(sd) ||
    usl <= lsl ||
    sd <= 0
  ) {
    return null;
  }
  const cp = (usl - lsl) / (6 * sd);
  const cpu = (usl - mean) / (3 * sd);
  const cpl = (mean - lsl) / (3 * sd);
  const cpk = Math.min(cpu, cpl);
  return { cp, cpu, cpl, cpk };
}

export function computeAvailability(mtbf: number, mttr: number): number {
  if (!Number.isFinite(mtbf) || !Number.isFinite(mttr) || mtbf < 0 || mttr < 0 || mtbf + mttr <= 0) {
    return Number.NaN;
  }
  return mtbf / (mtbf + mttr);
}

export function computeSeriesReliability(reliabilities: number[]): number {
  if (reliabilities.length === 0) return Number.NaN;
  let prod = 1;
  for (const r of reliabilities) {
    if (!Number.isFinite(r) || r < 0 || r > 1) return Number.NaN;
    prod *= r;
  }
  return prod;
}

export function computeParallelReliability(reliabilities: number[]): number {
  if (reliabilities.length === 0) return Number.NaN;
  let failProd = 1;
  for (const r of reliabilities) {
    if (!Number.isFinite(r) || r < 0 || r > 1) return Number.NaN;
    failProd *= 1 - r;
  }
  return 1 - failProd;
}

export function computeDeaScaleEfficiency(teCrs: number, teVrs: number): number {
  if (!Number.isFinite(teCrs) || !Number.isFinite(teVrs) || teCrs <= 0 || teVrs <= 0) {
    return Number.NaN;
  }
  return teCrs / teVrs;
}

export function computeMalmquistTfpch(effch: number, techch: number): number {
  if (!Number.isFinite(effch) || !Number.isFinite(techch) || effch <= 0 || techch <= 0) {
    return Number.NaN;
  }
  return effch * techch;
}

export function computeOee(
  availability: number,
  performance: number,
  quality: number,
): number {
  if (
    !Number.isFinite(availability) ||
    !Number.isFinite(performance) ||
    !Number.isFinite(quality) ||
    availability < 0 ||
    performance < 0 ||
    quality < 0
  ) {
    return Number.NaN;
  }
  return availability * performance * quality;
}

const CAPABILITY_CONTEXT_RE =
  /\b(?:process\s+capability|capability\s+ind(?:ex|ices)|six\s+sigma|Cpk|Ppk|Cpm|Cpu|Cpl|USL|LSL|specification\s+limits?|statistical\s+process\s+control|\bSPC\b|DPMO)\b/i;

const NON_NORMAL_CAP_RE =
  /\b(?:non[- ]?normal|clements|weibull|box[- ]?cox|johnson\s+trans|burr|percentile\s+method|bootstrap|confidence\s+interval|\bCI\b|lower\s+bound|upper\s+bound)\b/i;

const WITHIN_SD_CAP_RE =
  /\b(?:within[- ]?subgroup|r[- ]?bar|s[- ]?bar|\bd2\b|\bc4\b|moving\s+range|short[- ]?term\s+sigma|overall\s+vs\.?\s+within|subgroup\s+size)\b/i;

export function scanProcessCapability(text: string): AdvancedFinding[] {
  const norm = normalizeText(text);
  if (!CAPABILITY_CONTEXT_RE.test(norm)) return [];
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = parseTables(norm);

  for (const tbl of tables) {
    const ctxStr = `${tbl.caption} ${tbl.headers.join(" ")}`;
    const colIdx = {
      cp: -1,
      cpk: -1,
      pp: -1,
      ppk: -1,
      cpm: -1,
      cpu: -1,
      cpl: -1,
      usl: -1,
      lsl: -1,
      mean: -1,
      sd: -1,
    };
    const counts: Record<keyof typeof colIdx, number> = {
      cp: 0,
      cpk: 0,
      pp: 0,
      ppk: 0,
      cpm: 0,
      cpu: 0,
      cpl: 0,
      usl: 0,
      lsl: 0,
      mean: 0,
      sd: 0,
    };

    for (let c = 0; c < tbl.headers.length; c++) {
      const h = (tbl.headers[c] ?? "").trim();
      if (!h) continue;
      if (/^(?:c\s*_?\s*p|cp)(?:\s*\([^)]*\))?$/i.test(h)) {
        colIdx.cp = c;
        counts.cp++;
      } else if (/^(?:c\s*_?\s*pk|cpk)(?:\s*\([^)]*\))?$/i.test(h)) {
        colIdx.cpk = c;
        counts.cpk++;
      } else if (/^(?:p\s*_?\s*p|pp)(?:\s*\([^)]*\))?$/i.test(h)) {
        colIdx.pp = c;
        counts.pp++;
      } else if (/^(?:p\s*_?\s*pk|ppk)(?:\s*\([^)]*\))?$/i.test(h)) {
        colIdx.ppk = c;
        counts.ppk++;
      } else if (/^(?:c\s*_?\s*pm|cpm)(?:\s*\([^)]*\))?$/i.test(h)) {
        colIdx.cpm = c;
        counts.cpm++;
      } else if (/^(?:c\s*_?\s*pu|cpu)(?:\s*\([^)]*\))?$/i.test(h)) {
        colIdx.cpu = c;
        counts.cpu++;
      } else if (/^(?:c\s*_?\s*pl|cpl)(?:\s*\([^)]*\))?$/i.test(h)) {
        colIdx.cpl = c;
        counts.cpl++;
      } else if (/^(?:usl|upper\s+spec(?:ification)?\s+limit)(?:\s*\([^)]*\))?$/i.test(h)) {
        colIdx.usl = c;
        counts.usl++;
      } else if (/^(?:lsl|lower\s+spec(?:ification)?\s+limit)(?:\s*\([^)]*\))?$/i.test(h)) {
        colIdx.lsl = c;
        counts.lsl++;
      } else if (/^(?:mean|average|μ|x[- ]?bar|x̄)(?:\s*\([^)]*\))?$/i.test(h)) {
        colIdx.mean = c;
        counts.mean++;
      } else if (/^(?:sd|s\.d\.|std\.?\s*dev\.?|σ|sigma|standard\s+deviation)(?:\s*\([^)]*\))?$/i.test(h)) {
        colIdx.sd = c;
        counts.sd++;
      }
    }

    const hasCapCols =
      colIdx.cpk !== -1 ||
      colIdx.ppk !== -1 ||
      colIdx.cpm !== -1 ||
      (colIdx.cp !== -1 && (colIdx.usl !== -1 || colIdx.lsl !== -1 || CAPABILITY_CONTEXT_RE.test(ctxStr)));
    if (!hasCapCols) continue;
    if (counts.cp > 1 || counts.cpk > 1 || counts.pp > 1 || counts.ppk > 1) continue;

    const skipReplay = NON_NORMAL_CAP_RE.test(ctxStr);
    const hasWithinCue = WITHIN_SD_CAP_RE.test(ctxStr) || (colIdx.pp !== -1 || colIdx.ppk !== -1);

    for (const row of tbl.rows) {
      const rowLbl = (row[0] ?? "").trim() || "Row";
      if (/^(?:sd|s\.d\.|std\.?\s*dev|min|max|range|iqr|cv|se|p[- ]?val)/i.test(rowLbl)) continue;

      const getVal = (idx: number): NumVal | null => {
        if (idx < 0 || idx >= row.length) return null;
        return parseLeadingNum(row[idx] ?? "");
      };

      const cp = getVal(colIdx.cp);
      const cpk = getVal(colIdx.cpk);
      const pp = getVal(colIdx.pp);
      const ppk = getVal(colIdx.ppk);
      const cpm = getVal(colIdx.cpm);
      const cpu = getVal(colIdx.cpu);
      const cpl = getVal(colIdx.cpl);
      const usl = getVal(colIdx.usl);
      const lsl = getVal(colIdx.lsl);
      const mean = getVal(colIdx.mean);
      const sd = getVal(colIdx.sd);

      if (cp && !cp.isPercent && cp.val < -0.005) {
        const key = `cap-neg-cp:${rowLbl}:${cp.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `ie-cap-neg-${findings.length + 1}`,
            detector: "ie_process_capability",
            label: `Negative process capability Cp (${rowLbl})`,
            severity: "CRITICAL",
            excerpt: row.join(" | ").slice(0, 220),
            reported: `${rowLbl}: Cp = ${cp.raw}`,
            computed: "Cp = (USL − LSL)/(6σ) > 0 always",
            explanation: `Process potential index Cp = (USL − LSL)/(6σ) is strictly positive whenever USL > LSL and σ > 0; reported Cp = ${cp.raw} is impossible.`,
            assumption: "Applies to standard bilateral process capability index Cp (Montgomery).",
          });
        }
      }

      if (pp && !pp.isPercent && pp.val < -0.005) {
        const key = `cap-neg-pp:${rowLbl}:${pp.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `ie-cap-negpp-${findings.length + 1}`,
            detector: "ie_process_capability",
            label: `Negative process performance Pp (${rowLbl})`,
            severity: "CRITICAL",
            excerpt: row.join(" | ").slice(0, 220),
            reported: `${rowLbl}: Pp = ${pp.raw}`,
            computed: "Pp = (USL − LSL)/(6s) > 0 always",
            explanation: `Process performance index Pp = (USL − LSL)/(6s) is strictly positive whenever USL > LSL and s > 0; reported Pp = ${pp.raw} is impossible.`,
            assumption: "Applies to standard bilateral process performance index Pp.",
          });
        }
      }

      if (cp && cpk && !cp.isPercent && !cpk.isPercent && cp.val > 0 && cp.val < 50 && cpk.val < 50) {
        const tol = cp.halfUlp + cpk.halfUlp + 0.015;
        if (cpk.val - cp.val > tol) {
          const key = `cap-cpk-gt-cp:${rowLbl}:${cp.raw}:${cpk.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-cap-order-${findings.length + 1}`,
              detector: "ie_process_capability",
              label: `Impossible capability ordering: Cpk exceeds Cp (${rowLbl})`,
              severity: cpk.val - cp.val > 0.1 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${rowLbl}: Cp = ${cp.raw}, Cpk = ${cpk.raw}`,
              computed: `Cpk ≤ Cp = ${cp.raw} always`,
              explanation: `Because Cpk = Cp(1 − k) with off-centering ratio k ≥ 0 (and by the mediant inequality even for non-normal percentile capability indices), Cpk can never exceed Cp. Printed Cpk (${cpk.raw}) exceeds Cp (${cp.raw}) by ${(cpk.val - cp.val).toFixed(3)}.`,
              assumption: "Applies when Cp and Cpk are computed for the same process and specification limits.",
            });
          }
        }
      }

      if (pp && ppk && !pp.isPercent && !ppk.isPercent && pp.val > 0 && pp.val < 50 && ppk.val < 50) {
        const tol = pp.halfUlp + ppk.halfUlp + 0.015;
        if (ppk.val - pp.val > tol) {
          const key = `cap-ppk-gt-pp:${rowLbl}:${pp.raw}:${ppk.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-cap-pporder-${findings.length + 1}`,
              detector: "ie_process_capability",
              label: `Impossible performance ordering: Ppk exceeds Pp (${rowLbl})`,
              severity: ppk.val - pp.val > 0.1 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${rowLbl}: Pp = ${pp.raw}, Ppk = ${ppk.raw}`,
              computed: `Ppk ≤ Pp = ${pp.raw} always`,
              explanation: `Process performance index Ppk = min((USL − μ)/(3s), (μ − LSL)/(3s)) cannot exceed Pp = (USL − LSL)/(6s). Printed Ppk (${ppk.raw}) exceeds Pp (${pp.raw}) by ${(ppk.val - pp.val).toFixed(3)}.`,
              assumption: "Applies when Pp and Ppk describe the same process and specification limits.",
            });
          }
        }
      }

      if (cp && cpm && !cp.isPercent && !cpm.isPercent && cp.val > 0 && cp.val < 50 && cpm.val < 50) {
        const tol = cp.halfUlp + cpm.halfUlp + 0.015;
        if (cpm.val - cp.val > tol) {
          const key = `cap-cpm-gt-cp:${rowLbl}:${cp.raw}:${cpm.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-cap-cpm-${findings.length + 1}`,
              detector: "ie_process_capability",
              label: `Impossible Taguchi capability ordering: Cpm exceeds Cp (${rowLbl})`,
              severity: "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${rowLbl}: Cp = ${cp.raw}, Cpm = ${cpm.raw}`,
              computed: `Cpm ≤ Cp = ${cp.raw} always`,
              explanation: `Because Cpm = (USL − LSL)/(6√(σ² + (μ − T)²)) ≤ (USL − LSL)/(6σ) = Cp, Cpm cannot exceed Cp. Reported Cpm (${cpm.raw}) > Cp (${cp.raw}).`,
              assumption: "Applies when Cp and Cpm share the same σ and specification limits.",
            });
          }
        }
      }

      if (cpu && cpl && cpk && !cpu.isPercent && !cpl.isPercent && !cpk.isPercent) {
        const expMin = Math.min(cpu.val, cpl.val);
        const tol = Math.max(cpu.halfUlp, cpl.halfUlp) + cpk.halfUlp + 0.015;
        if (Math.abs(cpk.val - expMin) > tol) {
          const key = `cap-cpk-min:${rowLbl}:${cpu.raw}:${cpl.raw}:${cpk.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-cap-cpkmin-${findings.length + 1}`,
              detector: "ie_process_capability",
              label: `Cpk contradicts min(Cpu, Cpl) (${rowLbl})`,
              severity: "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${rowLbl}: Cpu = ${cpu.raw}, Cpl = ${cpl.raw}, Cpk = ${cpk.raw}`,
              computed: `min(Cpu, Cpl) = ${expMin.toFixed(3)}`,
              explanation: `By definition Cpk = min(Cpu, Cpl) = ${expMin.toFixed(3)}, contradicting reported Cpk = ${cpk.raw}.`,
              assumption: "Applies to standard unilateral capability indices Cpu and Cpl.",
            });
          }
        }
      }

      if (
        !skipReplay &&
        usl &&
        lsl &&
        mean &&
        sd &&
        usl.val > lsl.val &&
        sd.val > 0 &&
        !usl.isPercent &&
        !lsl.isPercent
      ) {
        const checkPpLike = (
          capVal: NumVal | null,
          capkVal: NumVal | null,
          tag: "Pp/Ppk" | "Cp/Cpk",
        ) => {
          const exact = computeProcessCapability(usl.val, lsl.val, mean.val, sd.val);
          if (!exact) return;
          const cpLo =
            Math.max(0, usl.val - usl.halfUlp - (lsl.val + lsl.halfUlp)) /
            (6 * (sd.val + sd.halfUlp));
          const cpHi =
            (usl.val + usl.halfUlp - (lsl.val - lsl.halfUlp)) /
            (6 * Math.max(1e-9, sd.val - sd.halfUlp));

          if (capVal && !capVal.isPercent && capVal.val > 0 && capVal.val < 50) {
            const gap =
              capVal.val + capVal.halfUlp < cpLo
                ? cpLo - (capVal.val + capVal.halfUlp)
                : capVal.val - capVal.halfUlp > cpHi
                  ? capVal.val - capVal.halfUlp - cpHi
                  : 0;
            const minMargin = tag === "Pp/Ppk" ? Math.max(0.05, 0.05 * exact.cp) : Math.max(0.1, 0.12 * exact.cp);
            if (gap > minMargin) {
              const key = `cap-replay-cp:${tag}:${rowLbl}:${capVal.raw}:${exact.cp.toFixed(3)}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `ie-cap-replay-${findings.length + 1}`,
                  detector: "ie_process_capability",
                  label: `${tag.split("/")[0]} contradicts (USL − LSL)/(6σ) (${rowLbl})`,
                  severity: gap > 0.25 * exact.cp ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${rowLbl}: USL=${usl.raw}, LSL=${lsl.raw}, σ=${sd.raw}, ${tag.split("/")[0]}=${capVal.raw}`,
                  computed: `(USL − LSL)/(6σ) = ${exact.cp.toFixed(3)} (rounding band [${cpLo.toFixed(3)}, ${cpHi.toFixed(3)}])`,
                  explanation: `From USL = ${usl.raw}, LSL = ${lsl.raw}, and σ = ${sd.raw}, (USL − LSL)/(6σ) = ${exact.cp.toFixed(3)}, contradicting reported ${tag.split("/")[0]} = ${capVal.raw}.`,
                  assumption:
                    "Applies to normal-theory capability index computed from the co-reported specification limits and standard deviation.",
                });
              }
            }
          }

          if (capkVal && !capkVal.isPercent && capkVal.val < 50) {
            const cpkVals: number[] = [];
            for (const du of [-1, 1]) {
              for (const dl of [-1, 1]) {
                for (const dm of [-1, 1]) {
                  for (const ds of [-1, 1]) {
                    const s = Math.max(1e-9, sd.val + ds * sd.halfUlp);
                    const u = usl.val + du * usl.halfUlp;
                    const l = lsl.val + dl * lsl.halfUlp;
                    const m = mean.val + dm * mean.halfUlp;
                    if (u > l) cpkVals.push(Math.min((u - m) / (3 * s), (m - l) / (3 * s)));
                  }
                }
              }
            }
            const cpkLo = Math.min(...cpkVals);
            const cpkHi = Math.max(...cpkVals);
            const gap =
              capkVal.val + capkVal.halfUlp < cpkLo
                ? cpkLo - (capkVal.val + capkVal.halfUlp)
                : capkVal.val - capkVal.halfUlp > cpkHi
                  ? capkVal.val - capkVal.halfUlp - cpkHi
                  : 0;
            const minMargin =
              tag === "Pp/Ppk"
                ? Math.max(0.05, 0.05 * Math.abs(exact.cpk))
                : Math.max(0.1, 0.12 * Math.abs(exact.cpk));
            if (gap > minMargin) {
              const key = `cap-replay-cpk:${tag}:${rowLbl}:${capkVal.raw}:${exact.cpk.toFixed(3)}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `ie-cap-replayk-${findings.length + 1}`,
                  detector: "ie_process_capability",
                  label: `${tag.split("/")[1]} contradicts min((USL−μ)/3σ, (μ−LSL)/3σ) (${rowLbl})`,
                  severity: gap > 0.25 * Math.max(1, Math.abs(exact.cpk)) ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${rowLbl}: USL=${usl.raw}, LSL=${lsl.raw}, μ=${mean.raw}, σ=${sd.raw}, ${tag.split("/")[1]}=${capkVal.raw}`,
                  computed: `min((USL−μ)/(3σ), (μ−LSL)/(3σ)) = ${exact.cpk.toFixed(3)} (band [${cpkLo.toFixed(3)}, ${cpkHi.toFixed(3)}])`,
                  explanation: `From USL = ${usl.raw}, LSL = ${lsl.raw}, μ = ${mean.raw}, and σ = ${sd.raw}, exact ${tag.split("/")[1]} = ${exact.cpk.toFixed(3)}, contradicting printed ${capkVal.raw}.`,
                  assumption:
                    "Applies to normal-theory capability index computed from the co-reported specification limits, mean, and standard deviation.",
                });
              }
            }
          }
        };

        if (pp || ppk) {
          checkPpLike(pp, ppk, "Pp/Ppk");
        } else if (!hasWithinCue && (cp || cpk)) {
          checkPpLike(cp, cpk, "Cp/Cpk");
        }
      }
    }
  }

  const sentences = norm.split(/(?<=[.;!\n])\s+|\n+/);
  const proseCpCpkRe =
    /\b(C\s*_?\s*p|Cp)\s*(?:=|of|was|were|:)\s*([−–—-]?\d+(?:\.\d+)?)\b[^.;()\n]{0,45}?\b(C\s*_?\s*pk|Cpk)\s*(?:=|of|was|were|:)\s*([−–—-]?\d+(?:\.\d+)?)\b|\b(C\s*_?\s*pk|Cpk)\s*(?:=|of|was|were|:)\s*([−–—-]?\d+(?:\.\d+)?)\b[^.;()\n]{0,45}?\b(C\s*_?\s*p|Cp)\s*(?:=|of|was|were|:)\s*([−–—-]?\d+(?:\.\d+)?)\b/gi;
  const prosePpPpkRe =
    /\b(P\s*_?\s*p|Pp)\s*(?:=|of|was|were|:)\s*([−–—-]?\d+(?:\.\d+)?)\b[^.;()\n]{0,45}?\b(P\s*_?\s*pk|Ppk)\s*(?:=|of|was|were|:)\s*([−–—-]?\d+(?:\.\d+)?)\b|\b(P\s*_?\s*pk|Ppk)\s*(?:=|of|was|were|:)\s*([−–—-]?\d+(?:\.\d+)?)\b[^.;()\n]{0,45}?\b(P\s*_?\s*p|Pp)\s*(?:=|of|was|were|:)\s*([−–—-]?\d+(?:\.\d+)?)\b/gi;

  for (const rawSent of sentences) {
    const sent = rawSent.trim();
    if (sent.length < 15 || sent.length > 700 || sent.includes("\t")) continue;
    if (BEFORE_AFTER_CUE.test(sent) || /\b(?:to|and\s+then|target|minimum|threshold|criterion|than|against)\b/i.test(sent)) continue;

    for (const [re, pName, pkName] of [
      [proseCpCpkRe, "Cp", "Cpk"] as const,
      [prosePpPpkRe, "Pp", "Ppk"] as const,
    ]) {
      for (const m of sent.matchAll(re)) {
        const pRaw = m[2] ?? m[8];
        const pkRaw = m[4] ?? m[6];
        if (!pRaw || !pkRaw) continue;
        const pNum = parseSciOrDec(pRaw);
        const pkNum = parseSciOrDec(pkRaw);
        if (!pNum || !pkNum || pNum.val <= 0 || pNum.val > 50 || pkNum.val > 50) continue;
        const tol = pNum.halfUlp + pkNum.halfUlp + 0.015;
        if (pkNum.val - pNum.val > tol) {
          const key = `prose-cap:${pName}:${pNum.raw}:${pkNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-cap-prose-${findings.length + 1}`,
              detector: "ie_process_capability",
              label: `Impossible capability ordering in prose: ${pkName} exceeds ${pName}`,
              severity: pkNum.val - pNum.val > 0.1 ? "CRITICAL" : "HIGH",
              excerpt: sent.slice(0, 220),
              reported: `${pName} = ${pNum.raw}, ${pkName} = ${pkNum.raw}`,
              computed: `${pkName} ≤ ${pName} = ${pNum.raw} always`,
              explanation: `For any single process and specification limits, ${pkName} cannot exceed ${pName}. Printed ${pkName} (${pkNum.raw}) > ${pName} (${pNum.raw}).`,
              assumption: `Applies when ${pName} and ${pkName} refer to the same process state.`,
            });
          }
        }
      }
    }
  }

  return findings;
}

const RSM_DOE_CONTEXT_RE =
  /\b(?:response\s+surface|box[- ]?behnken|central\s+composite|\bCCD\b|\bBBD\b|\bRSM\b|design[- ]?expert|minitab|lack\s+of\s+fit|pure\s+error|taguchi|orthogonal\s+array|signal[- ]?to[- ]?noise|S\/N\s+ratio|factorial\s+design|fractional\s+factorial|plackett[- ]?burman|doehlert|d[- ]?optimal)\b/i;

const EXTERNAL_VALID_R2_RE =
  /\b(?:test\s+set|validation\s+set|external\s+validation|hold[- ]?out|cross[- ]?validat|k[- ]?fold|out[- ]?of[- ]?sample|machine\s+learning|random\s+forest|neural\s+network|ANN\b|SVR\b|XGBoost)\b/i;

const MULTI_STRATA_ANOVA_RE =
  /\b(?:random\s+effect|mixed[- ]?model|split[- ]?plot|nested\s+design|satterthwaite|kenward[- ]?roger|welch|repeated[- ]?measures|greenhouse[- ]?geisser|huynh[- ]?feldt|manova|ancova|kruskal|friedman|permutational|permanova)\b/i;

function normalizeR2Scale(v: NumVal, asPct: boolean): { val: number; halfUlp: number } {
  if (v.isPercent || (asPct && v.val > 1.05)) {
    return { val: v.val / 100, halfUlp: v.halfUlp / 100 };
  }
  return { val: v.val, halfUlp: v.halfUlp };
}

export function scanDoeRsmAnova(text: string): AdvancedFinding[] {
  const norm = normalizeText(text);
  if (!RSM_DOE_CONTEXT_RE.test(norm)) return [];
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = parseTables(norm);

  const checkR2Triple = (
    label: string,
    r2: NumVal | null,
    adj: NumVal | null,
    pred: NumVal | null,
    excerpt: string,
    allowPredCheck: boolean,
  ) => {
    const anyPct =
      Boolean(r2?.isPercent || adj?.isPercent || pred?.isPercent) ||
      (r2 !== null && r2.val > 1.5 && r2.val <= 105) ||
      (adj !== null && adj.val > 1.5 && adj.val <= 105);
    const nR2 = r2 ? normalizeR2Scale(r2, anyPct) : null;
    const nAdj = adj ? normalizeR2Scale(adj, anyPct) : null;
    const nPred = pred ? normalizeR2Scale(pred, anyPct) : null;

    if (nR2 && r2 && nR2.val > 1.005 && (!anyPct || r2.val > 100.5) && nR2.val < 2.5) {
      const key = `rsm-r2-gt1:${label}:${r2.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `ie-rsm-r2-${findings.length + 1}`,
          detector: "ie_doe_rsm_anova",
          label: `RSM coefficient of determination R² exceeds 1 (${label})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 220),
          reported: `${label}: R² = ${r2.raw}`,
          computed: anyPct ? "R² ≤ 100%" : "R² ≤ 1.000",
          explanation: `Coefficient of determination R² = 1 − SS_residual / SS_total cannot exceed 1 (100%); printed ${r2.raw} is impossible.`,
          assumption: "Applies to OLS/RSM model fit statistics.",
        });
      }
    }

    if (nR2 && nAdj && r2 && adj && nR2.val >= 0 && nR2.val <= 1.005 && nAdj.val <= 1.5) {
      const tol = nR2.halfUlp + nAdj.halfUlp + 0.004;
      if (nAdj.val - nR2.val > tol) {
        const key = `rsm-adj-gt-r2:${label}:${r2.raw}:${adj.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `ie-rsm-adj-${findings.length + 1}`,
            detector: "ie_doe_rsm_anova",
            label: `RSM Adjusted R² exceeds R² (${label})`,
            severity: nAdj.val - nR2.val > 0.03 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 220),
            reported: `${label}: R² = ${r2.raw}, R²_adj = ${adj.raw}`,
            computed: `R²_adj ≤ R² = ${r2.raw} always`,
            explanation: `In OLS/RSM regression, Adjusted R² = 1 − (1 − R²)(n − 1)/(n − p − 1) cannot exceed R². Reported Adjusted R² (${adj.raw}) > R² (${r2.raw}).`,
            assumption: "Applies when R² and Adjusted R² summarize the same RSM/DOE regression model.",
          });
        }
      }
    }

    if (
      allowPredCheck &&
      nR2 &&
      nPred &&
      r2 &&
      pred &&
      nR2.val >= 0 &&
      nR2.val <= 1.005 &&
      nPred.val <= 1.5
    ) {
      const tol = nR2.halfUlp + nPred.halfUlp + 0.004;
      if (nPred.val - nR2.val > tol) {
        const key = `rsm-pred-gt-r2:${label}:${r2.raw}:${pred.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `ie-rsm-pred-${findings.length + 1}`,
            detector: "ie_doe_rsm_anova",
            label: `RSM Predicted R² exceeds R² (${label})`,
            severity: nPred.val - nR2.val > 0.03 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 220),
            reported: `${label}: R² = ${r2.raw}, R²_pred = ${pred.raw}`,
            computed: `R²_pred = 1 − PRESS/SS_total ≤ R² = ${r2.raw} always`,
            explanation: `Because every design point has leverage h_ii ∈ [1/n, 1), PRESS = Σ(e_i/(1 − h_ii))² ≥ SS_residual strictly, so Predicted R² cannot exceed R². Reported Predicted R² (${pred.raw}) > R² (${r2.raw}).`,
            assumption:
              "Applies to PRESS-based Predicted R² from Design-Expert/Minitab RSM models (not external holdout test-set R²).",
          });
        }
      }
    }
  };

  for (const tbl of tables) {
    const ctxStr = `${tbl.caption} ${tbl.headers.join(" ")}`;
    const allowPred = !EXTERNAL_VALID_R2_RE.test(ctxStr);

    let r2Col = -1;
    let adjCol = -1;
    let predCol = -1;
    let r2Cols = 0;
    let adjCols = 0;
    let predCols = 0;
    for (let c = 0; c < tbl.headers.length; c++) {
      const h = (tbl.headers[c] ?? "").trim();
      if (/^(?:pred(?:icted)?\.?\s*r\s*[²2]|r\s*[²2]\s*[-_ ]?pred(?:icted)?)$/i.test(h)) {
        predCol = c;
        predCols++;
      } else if (/^(?:adj(?:usted)?\.?\s*r\s*[²2]|r\s*[²2]\s*[-_ ]?adj(?:usted)?)$/i.test(h)) {
        adjCol = c;
        adjCols++;
      } else if (/^(?:r\s*[²2]|r\^2|coeff(?:icient)?\s+of\s+det(?:ermination)?)(?:\s*\(%\))?$/i.test(h)) {
        r2Col = c;
        r2Cols++;
      }
    }
    if (r2Col !== -1 && (adjCol !== -1 || predCol !== -1) && r2Cols === 1 && adjCols <= 1 && predCols <= 1) {
      for (const row of tbl.rows) {
        const lbl = (row[0] ?? "").trim() || "Model";
        if (SUMMARY_ROW_RE.test(lbl)) continue;
        const r2 = parseLeadingNum(row[r2Col] ?? "");
        const adj = adjCol !== -1 ? parseLeadingNum(row[adjCol] ?? "") : null;
        const pred = predCol !== -1 ? parseLeadingNum(row[predCol] ?? "") : null;
        if (r2 && (adj || pred)) {
          checkR2Triple(lbl, r2, adj, pred, row.join(" | "), allowPred);
        }
      }
    }

    const r2Rows: Array<{ kind: "r2" | "adj" | "pred"; row: string[] }> = [];
    for (const row of tbl.rows) {
      const lbl = (row[0] ?? "").trim();
      if (/^(?:pred(?:icted)?\.?\s*r\s*[²2]|r\s*[²2]\s*[-_ ]?pred(?:icted)?)(?:\s*\(%\))?$/i.test(lbl)) {
        r2Rows.push({ kind: "pred", row });
      } else if (/^(?:adj(?:usted)?\.?\s*r\s*[²2]|r\s*[²2]\s*[-_ ]?adj(?:usted)?)(?:\s*\(%\))?$/i.test(lbl)) {
        r2Rows.push({ kind: "adj", row });
      } else if (/^(?:r\s*[²2]|r\^2|r-squared)(?:\s*\(%\))?$/i.test(lbl)) {
        r2Rows.push({ kind: "r2", row });
      }
    }
    const r2Row = r2Rows.find((r) => r.kind === "r2");
    const adjRow = r2Rows.find((r) => r.kind === "adj");
    const predRow = r2Rows.find((r) => r.kind === "pred");
    if (r2Row && (adjRow || predRow) && r2Rows.filter((r) => r.kind === "r2").length === 1) {
      const maxCols = Math.max(r2Row.row.length, adjRow?.row.length ?? 0, predRow?.row.length ?? 0);
      for (let c = 1; c < maxCols; c++) {
        const r2 = parseLeadingNum(r2Row.row[c] ?? "");
        const adj = adjRow ? parseLeadingNum(adjRow.row[c] ?? "") : null;
        const pred = predRow ? parseLeadingNum(predRow.row[c] ?? "") : null;
        const colLbl = (tbl.headers[c] ?? "").trim() || `Col ${c}`;
        if (r2 && (adj || pred)) {
          checkR2Triple(colLbl, r2, adj, pred, `${colLbl}: R²=${r2.raw}, Adj=${adj?.raw ?? "—"}, Pred=${pred?.raw ?? "—"}`, allowPred);
        }
      }
    }

    let ssCol = -1;
    let dfCol = -1;
    let msCol = -1;
    let fCol = -1;
    let contribCol = -1;
    let ssCount = 0;
    let dfCount = 0;
    let msCount = 0;
    let fCount = 0;
    let contribCount = 0;

    for (let c = 0; c < tbl.headers.length; c++) {
      const h = (tbl.headers[c] ?? "").trim();
      if (!h) continue;
      if (/^(?:ss|s\.s\.|sum\s+of\s+squares?|seq\s+ss|adj\s+ss)(?:\s*\([^)]*\))?$/i.test(h)) {
        if (/adj\s+ss/i.test(h) || ssCol === -1) {
          ssCol = c;
          ssCount++;
        }
      } else if (/^(?:df|d\.f\.|dof|degrees?\s+of\s+freedom)$/i.test(h)) {
        dfCol = c;
        dfCount++;
      } else if (/^(?:ms|m\.s\.|mean\s+squares?|adj\s+ms)(?:\s*\([^)]*\))?$/i.test(h)) {
        msCol = c;
        msCount++;
      } else if (/^(?:f|f[- ]?(?:val(?:ue)?|stat(?:istic)?|ratio))$/i.test(h)) {
        fCol = c;
        fCount++;
      } else if (/^(?:%?\s*contribution(?:\s*\(%\))?|contribution\s*(?:\(%\)|%)|p\s*\(%\)|pcr\s*\(%\)|%\s*p)$/i.test(h)) {
        contribCol = c;
        contribCount++;
      }
    }

    if (ssCol === -1 || ssCount > 1 || dfCount > 1 || msCount > 1 || fCount > 1 || contribCount > 1) {
      continue;
    }

    interface AnovaRow {
      label: string;
      ss: NumVal | null;
      df: NumVal | null;
      ms: NumVal | null;
      f: NumVal | null;
      contrib: NumVal | null;
      rawLine: string;
    }

    const aRows: AnovaRow[] = [];
    for (const row of tbl.rows) {
      const label = (row[0] ?? "").trim();
      if (!label) continue;
      aRows.push({
        label,
        ss: parseSciOrDec(row[ssCol] ?? ""),
        df: dfCol !== -1 ? parseSciOrDec(row[dfCol] ?? "") : null,
        ms: msCol !== -1 ? parseSciOrDec(row[msCol] ?? "") : null,
        f: fCol !== -1 ? parseSciOrDec(row[fCol] ?? "") : null,
        contrib: contribCol !== -1 ? parseSciOrDec(row[contribCol] ?? "") : null,
        rawLine: row.join(" | "),
      });
    }

    const modelRows = aRows.filter((r) => /^(?:model|regression)$/i.test(r.label));
    const residRows = aRows.filter((r) => /^(?:residual(?:\s+error)?|error)$/i.test(r.label));
    const lofRows = aRows.filter((r) => /^lack[- ]of[- ]fit$/i.test(r.label));
    const peRows = aRows.filter((r) => /^pure[- ]error$/i.test(r.label));
    const blockRows = aRows.filter((r) => /^(?:block|blocks|curvature)$/i.test(r.label));
    const totalRows = aRows.filter((r) => /^(?:cor(?:rected)?\.?\s*total|total)$/i.test(r.label));

    const isSequentialModelTbl =
      /\b(?:sequential\s+model|fit\s+summary)\b/i.test(ctxStr) ||
      aRows.some((r) => /\bvs\.?\b/i.test(r.label));
    const hasFractionalDf = aRows.some(
      (r) => r.df !== null && r.df.val > 0 && Math.abs(r.df.val - Math.round(r.df.val)) > 0.01,
    );
    const hasTableRsmCue =
      RSM_DOE_CONTEXT_RE.test(ctxStr) ||
      lofRows.length > 0 ||
      peRows.length > 0 ||
      modelRows.length > 0 ||
      contribCol !== -1 ||
      /\badj\s+ss\b/i.test(tbl.headers.join(" ")) ||
      aRows.some((r) => /^cor(?:rected)?\.?\s*total$/i.test(r.label));

    if (isSequentialModelTbl || hasFractionalDf || !hasTableRsmCue) continue;

    const modelRow = modelRows.length === 1 ? modelRows[0] : undefined;
    const residRow = residRows.length === 1 ? residRows[0] : undefined;
    const lofRow = lofRows.length === 1 ? lofRows[0] : undefined;
    const peRow = peRows.length === 1 ? peRows[0] : undefined;
    const totalRow = totalRows.length === 1 ? totalRows[0] : undefined;

    if (residRow && lofRow && peRow) {
      if (
        residRow.df &&
        lofRow.df &&
        peRow.df &&
        Number.isInteger(residRow.df.val) &&
        Number.isInteger(lofRow.df.val) &&
        Number.isInteger(peRow.df.val) &&
        residRow.df.val > 0 &&
        lofRow.df.val > 0 &&
        peRow.df.val > 0
      ) {
        const sumDf = lofRow.df.val + peRow.df.val;
        if (sumDf !== residRow.df.val) {
          const key = `rsm-df-lof:${lofRow.df.val}:${peRow.df.val}:${residRow.df.val}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-rsm-dflof-${findings.length + 1}`,
              detector: "ie_doe_rsm_anova",
              label: "RSM ANOVA residual df partition mismatch (Lack of Fit + Pure Error ≠ Residual)",
              severity: "CRITICAL",
              excerpt: `${lofRow.rawLine} ; ${peRow.rawLine} ; ${residRow.rawLine}`.slice(0, 220),
              reported: `df_LoF = ${lofRow.df.val}, df_PE = ${peRow.df.val}, df_Residual = ${residRow.df.val}`,
              computed: `df_LoF + df_PE = ${sumDf} ≠ ${residRow.df.val}`,
              explanation: `In an RSM ANOVA table, Lack of Fit and Pure Error form an exact orthogonal partition of Residual degrees of freedom: df_LoF (${lofRow.df.val}) + df_PE (${peRow.df.val}) = ${sumDf}, contradicting printed df_Residual = ${residRow.df.val}.`,
              assumption: "Applies to standard single-response RSM ANOVA tables.",
            });
          }
        }
      }

      if (
        residRow.ss &&
        lofRow.ss &&
        peRow.ss &&
        residRow.ss.val > 0 &&
        lofRow.ss.val >= 0 &&
        peRow.ss.val >= 0
      ) {
        const sumSs = lofRow.ss.val + peRow.ss.val;
        const tol = lofRow.ss.halfUlp + peRow.ss.halfUlp + residRow.ss.halfUlp + Math.max(0.02, 0.03 * residRow.ss.val);
        if (Math.abs(sumSs - residRow.ss.val) > tol) {
          const key = `rsm-ss-lof:${lofRow.ss.raw}:${peRow.ss.raw}:${residRow.ss.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-rsm-sslof-${findings.length + 1}`,
              detector: "ie_doe_rsm_anova",
              label: "RSM ANOVA residual SS partition mismatch (Lack of Fit + Pure Error ≠ Residual)",
              severity: "CRITICAL",
              excerpt: `${lofRow.rawLine} ; ${peRow.rawLine} ; ${residRow.rawLine}`.slice(0, 220),
              reported: `SS_LoF = ${lofRow.ss.raw}, SS_PE = ${peRow.ss.raw}, SS_Residual = ${residRow.ss.raw}`,
              computed: `SS_LoF + SS_PE = ${sumSs.toFixed(4)} vs SS_Residual = ${residRow.ss.raw}`,
              explanation: `Lack of Fit and Pure Error sums of squares must sum exactly to Residual SS: ${lofRow.ss.raw} + ${peRow.ss.raw} = ${sumSs.toFixed(4)}, contradicting reported SS_Residual = ${residRow.ss.raw}.`,
              assumption: "Applies to standard single-response RSM ANOVA tables.",
            });
          }
        }
      }
    }

    if (modelRow && residRow && totalRow && blockRows.length === 0) {
      if (
        modelRow.df &&
        residRow.df &&
        totalRow.df &&
        Number.isInteger(modelRow.df.val) &&
        Number.isInteger(residRow.df.val) &&
        Number.isInteger(totalRow.df.val) &&
        modelRow.df.val > 0 &&
        residRow.df.val > 0 &&
        totalRow.df.val > 0
      ) {
        const sumDf = modelRow.df.val + residRow.df.val;
        if (sumDf !== totalRow.df.val) {
          const key = `rsm-df-tot:${modelRow.df.val}:${residRow.df.val}:${totalRow.df.val}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-rsm-dftot-${findings.length + 1}`,
              detector: "ie_doe_rsm_anova",
              label: "RSM ANOVA total df partition mismatch (Model + Residual ≠ Cor Total)",
              severity: "CRITICAL",
              excerpt: `${modelRow.rawLine} ; ${residRow.rawLine} ; ${totalRow.rawLine}`.slice(0, 220),
              reported: `df_Model = ${modelRow.df.val}, df_Residual = ${residRow.df.val}, df_Total = ${totalRow.df.val}`,
              computed: `df_Model + df_Residual = ${sumDf} ≠ ${totalRow.df.val}`,
              explanation: `In a non-blocked RSM ANOVA table, df_Model (${modelRow.df.val}) + df_Residual (${residRow.df.val}) = ${sumDf} must equal df_CorTotal (${totalRow.df.val}).`,
              assumption: "Applies to unblocked single-response ANOVA tables (excluding uncorrected total SS).",
            });
          }
        }
      }

      if (
        modelRow.ss &&
        residRow.ss &&
        totalRow.ss &&
        modelRow.ss.val > 0 &&
        residRow.ss.val >= 0 &&
        totalRow.ss.val > 0
      ) {
        const sumSs = modelRow.ss.val + residRow.ss.val;
        const tol =
          modelRow.ss.halfUlp +
          residRow.ss.halfUlp +
          totalRow.ss.halfUlp +
          Math.max(0.02, 0.03 * totalRow.ss.val);
        if (Math.abs(sumSs - totalRow.ss.val) > tol) {
          const key = `rsm-ss-tot:${modelRow.ss.raw}:${residRow.ss.raw}:${totalRow.ss.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-rsm-sstot-${findings.length + 1}`,
              detector: "ie_doe_rsm_anova",
              label: "RSM ANOVA total SS partition mismatch (Model + Residual ≠ Cor Total)",
              severity: "CRITICAL",
              excerpt: `${modelRow.rawLine} ; ${residRow.rawLine} ; ${totalRow.rawLine}`.slice(0, 220),
              reported: `SS_Model = ${modelRow.ss.raw}, SS_Residual = ${residRow.ss.raw}, SS_Total = ${totalRow.ss.raw}`,
              computed: `SS_Model + SS_Residual = ${sumSs.toFixed(4)} vs SS_Total = ${totalRow.ss.raw}`,
              explanation: `In an unblocked ANOVA table, SS_Model (${modelRow.ss.raw}) + SS_Residual (${residRow.ss.raw}) = ${sumSs.toFixed(4)} must equal Corrected Total SS (${totalRow.ss.raw}).`,
              assumption: "Applies to unblocked single-response RSM ANOVA tables.",
            });
          }
        }
      }
    }

    if (!MULTI_STRATA_ANOVA_RE.test(ctxStr) && msCol !== -1 && fCol !== -1 && residRow?.ms && residRow.ms.val > 0) {
      const checkFRatio = (row: AnovaRow, denom: NumVal, denomLabel: string) => {
        if (!row.ms || !row.f || row.ms.val < 0 || row.f.val < 0) return;
        const msLo = Math.max(0, row.ms.val - row.ms.halfUlp);
        const msHi = row.ms.val + row.ms.halfUlp;
        const dLo = denom.val - denom.halfUlp;
        const dHi = denom.val + denom.halfUlp;
        if (dLo <= 0) return;
        const fLo = msLo / dHi;
        const fHi = msHi / dLo;
        const exactF = row.ms.val / denom.val;
        const gap =
          row.f.val + row.f.halfUlp < fLo
            ? fLo - (row.f.val + row.f.halfUlp)
            : row.f.val - row.f.halfUlp > fHi
              ? row.f.val - row.f.halfUlp - fHi
              : 0;
        if (gap > Math.max(0.25, 0.08 * Math.max(exactF, row.f.val))) {
          const key = `rsm-f:${row.label}:${row.ms.raw}:${denom.raw}:${row.f.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-rsm-f-${findings.length + 1}`,
              detector: "ie_doe_rsm_anova",
              label: `RSM ANOVA F-ratio contradicts MS / ${denomLabel} (${row.label})`,
              severity: gap > 0.25 * Math.max(1, exactF) ? "CRITICAL" : "HIGH",
              excerpt: row.rawLine.slice(0, 220),
              reported: `${row.label}: MS = ${row.ms.raw}, ${denomLabel} = ${denom.raw}, F = ${row.f.raw}`,
              computed: `MS / ${denomLabel} = ${exactF.toFixed(3)} (rounding band [${fLo.toFixed(3)}, ${fHi.toFixed(3)}])`,
              explanation: `Dividing row Mean Square (${row.ms.raw}) by ${denomLabel} (${denom.raw}) gives F = ${exactF.toFixed(3)} (full half-ULP interval [${fLo.toFixed(3)}, ${fHi.toFixed(3)}]), contradicting printed F = ${row.f.raw}.`,
              assumption: `Applies to fixed-effects RSM/DOE ANOVA tables using ${denomLabel} as error denominator.`,
            });
          }
        }
      };

      if (lofRow && peRow?.ms && peRow.ms.val > 0) {
        checkFRatio(lofRow, peRow.ms, "MS_PureError");
      }
      for (const r of aRows) {
        if (
          r === residRow ||
          r === lofRow ||
          r === peRow ||
          r === totalRow ||
          /^(?:residual|error|lack[- ]of[- ]fit|pure[- ]error|cor\.?\s*total|total|block)/i.test(r.label)
        ) {
          continue;
        }
        checkFRatio(r, residRow.ms, "MS_Residual");
      }
    }

    if (contribCol !== -1 && totalRow?.ss && totalRow.ss.val > 0) {
      const ssTot = totalRow.ss;
      const msErr =
        residRow?.ms?.val ??
        (residRow?.ss && residRow.df && residRow.df.val > 0
          ? residRow.ss.val / residRow.df.val
          : null);
      let contribSum = 0;
      let contribHalfSum = 0;
      let contribRowsCount = 0;
      let contribSsSum = 0;
      let contribSsHalfSum = 0;
      let contribSsRows = 0;
      let hasModelSummaryRow = false;
      let hasPooledRow = false;

      for (const r of aRows) {
        if (r === totalRow) continue;
        if (/^(?:model|regression|lack\s+of\s+fit|pure\s+error)$/i.test(r.label)) {
          hasModelSummaryRow = true;
          continue;
        }
        if (/\bpooled\b/i.test(r.label)) {
          hasPooledRow = true;
          continue;
        }
        if (!r.contrib) continue;
        contribRowsCount++;
        contribSum += r.contrib.val;
        contribHalfSum += r.contrib.halfUlp;
        if (r.ss && r.ss.val >= 0) {
          contribSsSum += r.ss.val;
          contribSsHalfSum += r.ss.halfUlp;
          contribSsRows++;
        }

        if (r === residRow || !r.ss || r.ss.val < 0) continue;
        const rawLo = (100 * Math.max(0, r.ss.val - r.ss.halfUlp)) / (ssTot.val + ssTot.halfUlp);
        const rawHi = (100 * (r.ss.val + r.ss.halfUlp)) / Math.max(1e-9, ssTot.val - ssTot.halfUlp);
        const rawMid = (100 * r.ss.val) / ssTot.val;

        let pureLo = rawLo;
        let pureHi = rawHi;
        let pureMid = rawMid;
        if (msErr !== null && r.df && r.df.val > 0) {
          pureMid = (100 * (r.ss.val - r.df.val * msErr)) / ssTot.val;
          const pClamped = Math.max(0, pureMid);
          pureLo = Math.min(rawLo, pureMid - 1.0, pClamped - 1.0);
          pureHi = Math.max(rawHi, pureMid + 1.0, pClamped + 1.0);
        }

        const bandLo = Math.min(rawLo, pureLo);
        const bandHi = Math.max(rawHi, pureHi);
        const gap =
          r.contrib.val + r.contrib.halfUlp < bandLo
            ? bandLo - (r.contrib.val + r.contrib.halfUlp)
            : r.contrib.val - r.contrib.halfUlp > bandHi
              ? r.contrib.val - r.contrib.halfUlp - bandHi
              : 0;

        if (gap > Math.max(2.5, 0.06 * Math.max(rawMid, r.contrib.val))) {
          const key = `taguchi-contrib:${r.label}:${r.ss.raw}:${ssTot.raw}:${r.contrib.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-taguchi-contrib-${findings.length + 1}`,
              detector: "ie_doe_rsm_anova",
              label: `Taguchi % Contribution contradicts SS / SS_total (${r.label})`,
              severity: gap > 8 ? "CRITICAL" : "HIGH",
              excerpt: r.rawLine.slice(0, 220),
              reported: `${r.label}: SS = ${r.ss.raw}, SS_total = ${ssTot.raw}, % Contribution = ${r.contrib.raw}`,
              computed: `Raw 100·SS/SS_total = ${rawMid.toFixed(2)}%${msErr !== null && r.df ? ` (pure Taguchi = ${pureMid.toFixed(2)}%)` : ""}`,
              explanation: `From SS = ${r.ss.raw} and SS_total = ${ssTot.raw}, raw contribution is ${rawMid.toFixed(2)}%${msErr !== null && r.df ? ` and pure contribution 100·(SS − df·MS_error)/SS_total is ${pureMid.toFixed(2)}%` : ""}, both contradicting reported ${r.contrib.raw}%.`,
              assumption: "Applies to Taguchi/DOE ANOVA tables reporting factor SS, Total SS, and % Contribution.",
            });
          }
        }
      }

      if (!hasModelSummaryRow && !hasPooledRow && residRow?.contrib && contribRowsCount >= 3) {
        const dev = Math.abs(contribSum - 100);
        const impliedSsLo =
          contribSsRows === contribRowsCount
            ? (100 * Math.max(0, contribSsSum - contribSsHalfSum)) / (ssTot.val + ssTot.halfUlp)
            : null;
        const impliedSsHi =
          contribSsRows === contribRowsCount
            ? (100 * (contribSsSum + contribSsHalfSum)) / Math.max(1e-9, ssTot.val - ssTot.halfUlp)
            : null;
        const impliedSsMid =
          contribSsRows === contribRowsCount ? (100 * contribSsSum) / ssTot.val : null;
        const faithfulType3Subset =
          impliedSsLo !== null &&
          impliedSsHi !== null &&
          impliedSsMid !== null &&
          Math.abs(impliedSsMid - 100) > 2.0 &&
          contribSum >= impliedSsLo - contribHalfSum - 3.0 &&
          contribSum <= impliedSsHi + contribHalfSum + 3.0;
        if (dev > contribHalfSum + 3.0 && !faithfulType3Subset) {
          const key = `taguchi-sum:${contribSum.toFixed(2)}:${contribRowsCount}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-taguchi-sum-${findings.length + 1}`,
              detector: "ie_doe_rsm_anova",
              label: `Taguchi ANOVA % Contributions do not sum to 100% (Σ = ${contribSum.toFixed(2)}%)`,
              severity: dev > 10 ? "CRITICAL" : "HIGH",
              excerpt: `${tbl.caption || "Taguchi ANOVA"} (${contribRowsCount} rows incl. Error)`.slice(0, 220),
              reported: `Σ % Contribution = ${contribSum.toFixed(2)}% across ${contribRowsCount} rows`,
              computed: "100.00%",
              explanation: `Across all factor rows plus Error/Residual in a complete ANOVA table, % Contributions must sum to 100%; printed values sum to ${contribSum.toFixed(2)}% (deviation ${dev.toFixed(2)} percentage points).`,
              assumption: "Applies to complete Taguchi ANOVA tables without omitted factors or double-counted summary rows.",
            });
          }
        }
      }
    }
  }

  const sentences = norm.split(/(?<=[.;!\n])\s+|\n+/);
  for (const rawSent of sentences) {
    const sent = rawSent.trim();
    if (sent.length < 20 || sent.length > 750 || sent.includes("\t")) continue;
    if (BEFORE_AFTER_CUE.test(sent)) continue;
    const allowPred = !EXTERNAL_VALID_R2_RE.test(sent);
    const adjM = sent.match(/\b(?:adj(?:usted)?\.?\s*(?:R\s*[²2]|R\^2)|(?:R\s*[²2]|R\^2)\s*[-_ ]?adj(?:usted)?)\s*(?:=|of|was|:)\s*([−–—-]?\d+(?:\.\d+)?)\s*(%?)/i);
    const predM = sent.match(/\b(?:pred(?:icted)?\.?\s*(?:R\s*[²2]|R\^2)|(?:R\s*[²2]|R\^2)\s*[-_ ]?pred(?:icted)?)\s*(?:=|of|was|:)\s*([−–—-]?\d+(?:\.\d+)?)\s*(%?)/i);
    const strippedSent = sent
      .replace(/\b(?:adj(?:usted)?|pred(?:icted)?|pseudo)\.?\s*(?:R\s*[²2]|R\^2)\s*(?:=|of|was|:)\s*[−–—-]?\d+(?:\.\d+)?\s*%?/gi, " ")
      .replace(/\b(?:R\s*[²2]|R\^2)\s*[-_ ]?(?:adj(?:usted)?|pred(?:icted)?)\s*(?:=|of|was|:)\s*[−–—-]?\d+(?:\.\d+)?\s*%?/gi, " ");
    const r2M = strippedSent.match(/(?<![A-Za-z])(?:R\s*[²2]|R\^2)\s*(?:=|of|was|:)\s*([−–—-]?\d+(?:\.\d+)?)\s*(%?)/);
    if (!r2M?.[1] || (!adjM?.[1] && !predM?.[1])) continue;
    const r2 = parseSciOrDec(`${r2M[1]}${r2M[2] ?? ""}`);
    const adj = adjM?.[1] ? parseSciOrDec(`${adjM[1]}${adjM[2] ?? ""}`) : null;
    const pred = predM?.[1] ? parseSciOrDec(`${predM[1]}${predM[2] ?? ""}`) : null;
    if (r2 && (adj || pred)) {
      checkR2Triple("Prose RSM fit", r2, adj, pred, sent, allowPred);
    }
  }

  return findings;
}

const RELIABILITY_CONTEXT_RE =
  /\b(?:MTBF|MTTF|MTTR|mean\s+time\s+between\s+failures?|mean\s+time\s+to\s+(?:repair|failure)|inherent\s+availability|steady[- ]?state\s+availability|reliability\s+engineering|series\s+system\s+reliability|parallel\s+system\s+reliability|failure\s+rate)\b/i;

const OPERATIONAL_AVAIL_RE =
  /\b(?:operational\s+availability|\bAo\b|A_o|A_0|achieved\s+availability|\bAa\b|\bMDT\b|\bMLDT\b|\bMTBM\b|logistics\s+delay|administrative\s+delay|planned\s+downtime|preventive\s+maintenance\s+downtime)\b/i;

const NON_EXPONENTIAL_REL_RE =
  /\b(?:weibull|log[- ]?normal|gamma\s+distribution|normal\s+distribution|shape\s+parameter|β\s*=|beta\s*=|aging|wear[- ]?out|non[- ]?homogeneous|NHPP|crow[- ]?amsaa)\b/i;

function parseTimeUnitHours(str: string): number | null {
  if (/\b(?:years?|yrs?|yr)\b/i.test(str)) return 8760;
  if (/\b(?:months?|mos?)\b/i.test(str)) return 730;
  if (/\b(?:weeks?|wks?)\b/i.test(str)) return 168;
  if (/\b(?:days?|d)\b/i.test(str) && !/\b(?:sd|std|d\.f)\b/i.test(str)) return 24;
  if (/\b(?:hours?|hrs?|hr|h)\b/i.test(str)) return 1;
  if (/\b(?:minutes?|mins?|min)\b/i.test(str)) return 1 / 60;
  if (/\b(?:seconds?|secs?|sec|s)\b/i.test(str)) return 1 / 3600;
  return null;
}

const STD_TIME_RATIOS = [1, 60, 1 / 60, 24, 1 / 24, 168, 1 / 168, 730, 1 / 730, 1440, 1 / 1440, 3600, 1 / 3600, 8760, 1 / 8760];

export function scanReliabilityAvailability(text: string): AdvancedFinding[] {
  const norm = normalizeText(text);
  if (!RELIABILITY_CONTEXT_RE.test(norm)) return [];
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = parseTables(norm);

  const checkAvailTriplet = (
    rowLbl: string,
    mtbf: NumVal,
    mttr: NumVal,
    avail: NumVal,
    mtbfUnitH: number | null,
    mttrUnitH: number | null,
    isPctCol: boolean,
    excerpt: string,
  ) => {
    if (mtbf.val <= 0 || mttr.val < 0) return;
    const isPct = avail.isPercent || isPctCol || avail.val > 1.05;
    const aNorm = isPct ? avail.val / 100 : avail.val;
    const aHalf = isPct ? avail.halfUlp / 100 : avail.halfUlp;

    if (aNorm < -0.005 || aNorm > 1.005) {
      const key = `rel-avail-bound:${rowLbl}:${avail.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `ie-rel-abound-${findings.length + 1}`,
          detector: "ie_reliability_availability",
          label: `Availability outside [0, 100%] (${rowLbl})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 220),
          reported: `${rowLbl}: Availability = ${avail.raw}`,
          computed: "A ∈ [0, 1] (0% to 100%)",
          explanation: `Steady-state availability A = MTBF / (MTBF + MTTR) is strictly bounded in [0, 1] (0%–100%); reported ${avail.raw} is impossible.`,
          assumption: "Applies to steady-state availability reported as a proportion or percentage.",
        });
      }
      return;
    }

    const ratiosToTest =
      mtbfUnitH !== null && mttrUnitH !== null
        ? [mtbfUnitH / mttrUnitH]
        : STD_TIME_RATIOS;

    let bestGap = Infinity;
    let bestComputed = Number.NaN;
    let bestBand: [number, number] = [0, 1];

    for (const ratio of ratiosToTest) {
      const mbLo = Math.max(1e-9, (mtbf.val - mtbf.halfUlp) * ratio);
      const mbHi = (mtbf.val + mtbf.halfUlp) * ratio;
      const mrLo = Math.max(0, mttr.val - mttr.halfUlp);
      const mrHi = mttr.val + mttr.halfUlp;
      const aLo = mbLo / (mbLo + mrHi);
      const aHi = mbHi / (mbHi + mrLo);
      const center = (mtbf.val * ratio) / (mtbf.val * ratio + mttr.val);
      const gap =
        aNorm + aHalf < aLo
          ? aLo - (aNorm + aHalf)
          : aNorm - aHalf > aHi
            ? aNorm - aHalf - aHi
            : 0;
      if (gap < bestGap) {
        bestGap = gap;
        bestComputed = center;
        bestBand = [aLo, aHi];
      }
    }

    if (bestGap > 0.015) {
      const key = `rel-avail:${rowLbl}:${mtbf.raw}:${mttr.raw}:${avail.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        const fmt = (x: number) => (isPct ? `${(x * 100).toFixed(2)}%` : x.toFixed(4));
        findings.push({
          id: `ie-rel-avail-${findings.length + 1}`,
          detector: "ie_reliability_availability",
          label: `Availability contradicts MTBF / (MTBF + MTTR) (${rowLbl})`,
          severity: bestGap > 0.05 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 220),
          reported: `${rowLbl}: MTBF = ${mtbf.raw}, MTTR = ${mttr.raw}, A = ${avail.raw}`,
          computed: `MTBF/(MTBF + MTTR) = ${fmt(bestComputed)} (band [${fmt(bestBand[0])}, ${fmt(bestBand[1])}])`,
          explanation: `Steady-state inherent availability A = MTBF / (MTBF + MTTR) evaluates to ${fmt(bestComputed)} (and contradicts printed ${avail.raw} by ${(bestGap * 100).toFixed(2)} percentage points across ${mtbfUnitH !== null && mttrUnitH !== null ? "declared matching units" : "all standard time-unit conversions"}).`,
          assumption:
            "Applies to inherent steady-state availability A = MTBF/(MTBF + MTTR) without unstated administrative/logistics downtime.",
        });
      }
    }
  };

  for (const tbl of tables) {
    const ctxStr = `${tbl.caption} ${tbl.headers.join(" ")}`;
    const isOpAvail = OPERATIONAL_AVAIL_RE.test(ctxStr);
    const isNonExp = NON_EXPONENTIAL_REL_RE.test(ctxStr);

    let mtbfCol = -1;
    let mttrCol = -1;
    let availCol = -1;
    let lambdaCol = -1;
    let relCol = -1;
    let mtbfCount = 0;
    let mttrCount = 0;
    let availCount = 0;
    let lambdaCount = 0;
    let relCount = 0;

    for (let c = 0; c < tbl.headers.length; c++) {
      const h = (tbl.headers[c] ?? "").trim();
      if (!h) continue;
      if (/\b(?:mtbf|mttf|mean\s+time\s+between\s+fail|mean\s+time\s+to\s+fail)\b/i.test(h)) {
        mtbfCol = c;
        mtbfCount++;
      } else if (/\b(?:mttr|mean\s+time\s+to\s+repair)\b/i.test(h)) {
        mttrCol = c;
        mttrCount++;
      } else if (/\b(?:inherent\s+availability|availability|^a$|^a_?i$)\b/i.test(h) && !/\b(?:operational|a_?o|a_?a)\b/i.test(h)) {
        availCol = c;
        availCount++;
      } else if (/\b(?:failure\s+rate|hazard\s+rate)\b|^λ(?:\s*\([^)]*\))?$/i.test(h)) {
        lambdaCol = c;
        lambdaCount++;
      } else if (/\b(?:reliability|r\s*\(\s*t\s*\)|r_?s(?:ys)?)\b/i.test(h) && !/\b(?:cronbach|alpha|composite|icc|kappa|test[- ]?retest)\b/i.test(ctxStr)) {
        relCol = c;
        relCount++;
      }
    }

    const mtbfHdrUnit = mtbfCol !== -1 ? parseTimeUnitHours(tbl.headers[mtbfCol] ?? "") : null;
    const mttrHdrUnit = mttrCol !== -1 ? parseTimeUnitHours(tbl.headers[mttrCol] ?? "") : null;
    const availPctCol = availCol !== -1 && /%|percent/i.test(tbl.headers[availCol] ?? "");
    const relPctCol = relCol !== -1 && /%|percent/i.test(tbl.headers[relCol] ?? "");

    if (mtbfCol !== -1 && mttrCol !== -1 && availCol !== -1 && !isOpAvail && mtbfCount === 1 && mttrCount === 1 && availCount === 1) {
      for (const row of tbl.rows) {
        const lbl = (row[0] ?? "").trim() || "Row";
        if (SUMMARY_ROW_RE.test(lbl)) continue;
        const mbCell = row[mtbfCol] ?? "";
        const mrCell = row[mttrCol] ?? "";
        const avCell = row[availCol] ?? "";
        const mb = parseLeadingNum(mbCell);
        const mr = parseLeadingNum(mrCell);
        const av = parseLeadingNum(avCell);
        if (!mb || !mr || !av) continue;
        const uMb = parseTimeUnitHours(mbCell) ?? mtbfHdrUnit;
        const uMr = parseTimeUnitHours(mrCell) ?? mttrHdrUnit;
        checkAvailTriplet(lbl, mb, mr, av, uMb, uMr, availPctCol, row.join(" | "));
      }
    }

    if (mtbfCol !== -1 && lambdaCol !== -1 && !isNonExp && mtbfCount === 1 && lambdaCount === 1) {
      const lamHdr = tbl.headers[lambdaCol] ?? "";
      const hasScaleHint = /10\s*\^|×\s*10|fit\b|per\s+\d|\/10/i.test(lamHdr);
      const mtbfU = mtbfHdrUnit;
      const lamU = parseTimeUnitHours(lamHdr);
      const expProdMultipliers =
        !hasScaleHint && mtbfU !== null && lamU !== null && mtbfU === lamU
          ? [1]
          : [1, 1e-3, 1e-6, 1e-9, 1e3, 1e6, 1e9, 24, 1 / 24, 60, 1 / 60, 3600, 1 / 3600, 8760, 1 / 8760, 8760 * 1e-3, 8760 * 1e-6, 8760 * 1e3, 8760 * 1e6];

      for (const row of tbl.rows) {
        const lbl = (row[0] ?? "").trim() || "Row";
        if (SUMMARY_ROW_RE.test(lbl)) continue;
        const mb = parseLeadingNum(row[mtbfCol] ?? "");
        const lam = parseLeadingNum(row[lambdaCol] ?? "");
        if (!mb || !lam || mb.val <= 0 || lam.val <= 0) continue;
        const prod = mb.val * lam.val;
        const prodLo = Math.max(0, mb.val - mb.halfUlp) * Math.max(0, lam.val - lam.halfUlp);
        const prodHi = (mb.val + mb.halfUlp) * (lam.val + lam.halfUlp);

        let matched = false;
        for (const target of expProdMultipliers) {
          if (prodLo <= target * 1.05 && prodHi >= target * 0.95) {
            matched = true;
            break;
          }
          if (Math.abs(prod - target) / target <= 0.08) {
            matched = true;
            break;
          }
        }
        if (!matched) {
          const key = `rel-mtbf-lam:${lbl}:${mb.raw}:${lam.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-rel-lam-${findings.length + 1}`,
              detector: "ie_reliability_availability",
              label: `Exponential MTBF contradicts 1 / λ (${lbl})`,
              severity: "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: MTBF = ${mb.raw}, λ = ${lam.raw}`,
              computed: `1 / λ = ${(1 / lam.val).toPrecision(4)} (MTBF·λ = ${prod.toPrecision(4)} ≠ 1)`,
              explanation: `Under a constant failure rate λ, MTBF = 1/λ so MTBF·λ = 1; reported values yield MTBF·λ = ${prod.toPrecision(4)}, inconsistent even across standard time-unit and power-of-10 scalings.`,
              assumption: "Applies to exponential (constant failure rate) reliability tables with matching time units.",
            });
          }
        }
      }
    }

    if (relCol !== -1 && relCount === 1) {
      const compRels: Array<{ lbl: string; r: number; half: number; raw: string }> = [];
      let sysRow: { lbl: string; r: number; half: number; raw: string; line: string } | null = null;
      const isSeries = /\bseries\s+(?:system|configuration|reliability)\b/i.test(ctxStr);
      const isParallel = /\bparallel\s+(?:system|configuration|reliability)\b/i.test(ctxStr);

      for (const row of tbl.rows) {
        const lbl = (row[0] ?? "").trim() || "Row";
        const rv = parseLeadingNum(row[relCol] ?? "");
        if (!rv) continue;
        const isPct = rv.isPercent || relPctCol || rv.val > 1.05;
        const rNorm = isPct ? rv.val / 100 : rv.val;
        const rHalf = isPct ? rv.halfUlp / 100 : rv.halfUlp;

        if (rNorm < -0.005 || rNorm > 1.005) {
          const key = `rel-bound:${lbl}:${rv.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-rel-rbound-${findings.length + 1}`,
              detector: "ie_reliability_availability",
              label: `Reliability R(t) outside [0, 1] (${lbl})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: R = ${rv.raw}`,
              computed: "R(t) ∈ [0, 1] (0% to 100%)",
              explanation: `Reliability R(t) = P(T > t) is a probability bounded in [0, 1]; printed ${rv.raw} is impossible.`,
              assumption: "Applies to component or system reliability probabilities.",
            });
          }
          continue;
        }

        if (/^(?:system(?:\s+reliability)?|overall(?:\s+reliability)?|total(?:\s+reliability)?|r_?sys)$/i.test(lbl)) {
          sysRow = { lbl, r: rNorm, half: rHalf, raw: rv.raw, line: row.join(" | ") };
        } else if (!SUMMARY_ROW_RE.test(lbl)) {
          compRels.push({ lbl, r: rNorm, half: rHalf, raw: rv.raw });
        }
      }

      if (sysRow && compRels.length >= 2 && (isSeries !== isParallel)) {
        if (isSeries) {
          const exact = computeSeriesReliability(compRels.map((x) => x.r));
          const lo = computeSeriesReliability(compRels.map((x) => Math.max(0, x.r - x.half)));
          const hi = computeSeriesReliability(compRels.map((x) => Math.min(1, x.r + x.half)));
          const gap =
            sysRow.r + sysRow.half < lo
              ? lo - (sysRow.r + sysRow.half)
              : sysRow.r - sysRow.half > hi
                ? sysRow.r - sysRow.half - hi
                : 0;
          if (gap > 0.02) {
            const key = `rel-series:${sysRow.raw}:${exact.toFixed(4)}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `ie-rel-series-${findings.length + 1}`,
                detector: "ie_reliability_availability",
                label: "Series system reliability contradicts Π R_i",
                severity: "HIGH",
                excerpt: sysRow.line.slice(0, 220),
                reported: `${sysRow.lbl}: R_sys = ${sysRow.raw} (${compRels.length} series components)`,
                computed: `Π R_i = ${exact.toFixed(4)} (band [${lo.toFixed(4)}, ${hi.toFixed(4)}])`,
                explanation: `For ${compRels.length} independent components in series, R_sys = Π R_i = ${exact.toFixed(4)} (and must be ≤ min R_i = ${Math.min(...compRels.map((x) => x.r)).toFixed(4)}), contradicting reported ${sysRow.raw}.`,
                assumption: "Applies to independent components configured in pure series.",
              });
            }
          }
        } else if (isParallel) {
          const exact = computeParallelReliability(compRels.map((x) => x.r));
          const lo = computeParallelReliability(compRels.map((x) => Math.max(0, x.r - x.half)));
          const hi = computeParallelReliability(compRels.map((x) => Math.min(1, x.r + x.half)));
          const gap =
            sysRow.r + sysRow.half < lo
              ? lo - (sysRow.r + sysRow.half)
              : sysRow.r - sysRow.half > hi
                ? sysRow.r - sysRow.half - hi
                : 0;
          if (gap > 0.02) {
            const key = `rel-parallel:${sysRow.raw}:${exact.toFixed(4)}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `ie-rel-parallel-${findings.length + 1}`,
                detector: "ie_reliability_availability",
                label: "Parallel system reliability contradicts 1 − Π(1 − R_i)",
                severity: "HIGH",
                excerpt: sysRow.line.slice(0, 220),
                reported: `${sysRow.lbl}: R_sys = ${sysRow.raw} (${compRels.length} parallel components)`,
                computed: `1 − Π(1 − R_i) = ${exact.toFixed(4)} (band [${lo.toFixed(4)}, ${hi.toFixed(4)}])`,
                explanation: `For ${compRels.length} independent components in parallel, R_sys = 1 − Π(1 − R_i) = ${exact.toFixed(4)}, contradicting reported ${sysRow.raw}.`,
                assumption: "Applies to independent components configured in pure active parallel.",
              });
            }
          }
        }
      }
    }
  }

  const sentences = norm.split(/(?<=[.;!\n])\s+|\n+/);
  for (const rawSent of sentences) {
    const sent = rawSent.trim();
    if (sent.length < 25 || sent.length > 650 || sent.includes("\t")) continue;
    if (OPERATIONAL_AVAIL_RE.test(sent) || BEFORE_AFTER_CUE.test(sent)) continue;
    const mbM = sent.match(/\b(?:MTBF|MTTF)\s*(?:=|of|was|:)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(hours?|hrs?|hr|h|minutes?|mins?|min|days?|d|seconds?|secs?|s)?\b/i);
    const mrM = sent.match(/\bMTTR\s*(?:=|of|was|:)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(hours?|hrs?|hr|h|minutes?|mins?|min|days?|d|seconds?|secs?|s)?\b/i);
    const avM = sent.match(/\b(?:inherent\s+)?availability\s*(?:=|of|was|:)\s*(\d+(?:\.\d+)?)\s*(%?)/i);
    if (!mbM?.[1] || !mrM?.[1] || !avM?.[1]) continue;
    const mb = parseSciOrDec(mbM[1]);
    const mr = parseSciOrDec(mrM[1]);
    const av = parseSciOrDec(`${avM[1]}${avM[2] ?? ""}`);
    if (!mb || !mr || !av) continue;
    checkAvailTriplet(
      "Prose",
      mb,
      mr,
      av,
      mbM[2] ? parseTimeUnitHours(mbM[2]) : null,
      mrM[2] ? parseTimeUnitHours(mrM[2]) : null,
      Boolean(avM[2]),
      sent,
    );
  }

  return findings;
}

const DEA_CONTEXT_RE =
  /\b(?:data\s+envelopment\s+analysis|\bDEA\b|\bCCR\b|\bBCC\b|scale\s+efficiency|technical\s+efficiency|\bVRS\b|\bCRS\b|Charnes|Banker|DMU|decision[- ]?making\s+unit)\b/i;

const DEA_SKIP_RE =
  /\b(?:super[- ]?efficien|andersen[- ]?petersen|sbm[- ]?super|bias[- ]?correct|bootstrap|simar|wilson|cross[- ]?efficien|meta[- ]?frontier|metafrontier|tgr\b|farrell|shephard|directional\s+distance|slacks?[- ]?based\s+super|inverted\s+dea|undesirable\s+output\s+super)\b/i;

export function scanDeaEfficiency(text: string): AdvancedFinding[] {
  const norm = normalizeText(text);
  if (!DEA_CONTEXT_RE.test(norm)) return [];
  const docHasSuperEff = /\bsuper[- ]?efficien/i.test(norm);
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = parseTables(norm);

  for (const tbl of tables) {
    const ctxStr = `${tbl.caption} ${tbl.headers.join(" ")}`;
    if (DEA_SKIP_RE.test(ctxStr)) continue;
    if (/\b(?:kruskal|mann[- ]?whitney|wilcoxon|median\s+test|tobit|regression|ols\b|p[- ]?value|hypothesis\s+test)\b/i.test(ctxStr)) {
      continue;
    }
    const hasRegRows = tbl.rows.some((r) =>
      /\b(?:p[- ]?value|kruskal|median\s+test|constant\s+term|intercept|log[- ]?likelihood|wald\s+chi)\b/i.test(
        `${r[0] ?? ""} ${r[1] ?? ""}`,
      ),
    );
    if (hasRegRows) continue;

    let crsCol = -1;
    let vrsCol = -1;
    let seCol = -1;
    let crsCount = 0;
    let vrsCount = 0;
    let seCount = 0;

    for (let c = 0; c < tbl.headers.length; c++) {
      const h = (tbl.headers[c] ?? "").trim();
      if (!h) continue;
      if (/\b(?:bias|boot|ci|lower|upper|rank|slack|target|weight|change|ch|growth|diff|Δ)\b/i.test(h)) continue;
      if (/^(?:ccr|crs|te\s*_?\s*crs|crs\s+te|crste|ote|overall\s+(?:technical\s+)?efficiency|technical\s+efficiency\s*\(\s*crs\s*\)|crs\s+(?:efficiency|score)|ccr\s+(?:efficiency|score)|te\s*\(\s*ccr\s*\))(?:\s*\(%\))?$/i.test(h)) {
        crsCol = c;
        crsCount++;
      } else if (/^(?:bcc|vrs|te\s*_?\s*vrs|vrs\s+te|vrste|pte|pure\s+(?:technical\s+)?efficiency|technical\s+efficiency\s*\(\s*vrs\s*\)|vrs\s+(?:efficiency|score)|bcc\s+(?:efficiency|score)|te\s*\(\s*bcc\s*\))(?:\s*\(%\))?$/i.test(h)) {
        vrsCol = c;
        vrsCount++;
      } else if (/^(?:se|scale\s+efficiency|scale\s+eff\.?|scale)(?:\s*\(%\))?$/i.test(h)) {
        seCol = c;
        seCount++;
      }
    }

    if (crsCount > 1 || vrsCount > 1 || seCount > 1) continue;
    const matchedCols = (crsCol !== -1 ? 1 : 0) + (vrsCol !== -1 ? 1 : 0) + (seCol !== -1 ? 1 : 0);
    if (matchedCols < 2) continue;
    if (seCol !== -1 && crsCol === -1 && vrsCol === -1) continue;

    const allScores: number[] = [];
    let anyPct =
      (crsCol !== -1 && /%|percent/i.test(tbl.headers[crsCol] ?? "")) ||
      (vrsCol !== -1 && /%|percent/i.test(tbl.headers[vrsCol] ?? "")) ||
      (seCol !== -1 && /%|percent/i.test(tbl.headers[seCol] ?? ""));

    for (const row of tbl.rows) {
      for (const col of [crsCol, vrsCol, seCol]) {
        if (col === -1) continue;
        const v = parseLeadingNum(row[col] ?? "");
        if (v) {
          allScores.push(v.val);
          if (v.isPercent) anyPct = true;
        }
      }
    }
    if (allScores.length < 2) continue;

    const maxScore = Math.max(...allScores);
    const minScore = Math.min(...allScores);
    const isPctScale = anyPct || (maxScore > 1.5 && maxScore <= 105 && minScore >= 0);
    const scale = isPctScale ? 100 : 1;

    if (!isPctScale && maxScore > 1.05 && minScore >= 0.98) continue;
    const superEffCount = allScores.filter((x) => x > scale * 1.005).length;
    if (superEffCount >= 2 && superEffCount / allScores.length >= 0.15) continue;

    const sePending: Array<{
      key: string;
      finding: AdvancedFinding;
    }> = [];
    let seEvaluated = 0;

    for (const row of tbl.rows) {
      const lbl0 = (row[0] ?? "").trim();
      const lbl1 = (row[1] ?? "").trim();
      const lbl = lbl0 || lbl1 || "DMU";
      const lblCheck = `${lbl0} ${lbl1}`;
      if (/\b(?:sd|s\.d\.|std\.?\s*dev|se|s\.e\.|min|max|range|iqr|cv|rank|count|variance|p[- ]?val(?:ue)?|χ2|chi2|z[- ]?stat|t[- ]?stat)\b/i.test(lblCheck)) {
        continue;
      }
      const isMeanOrSummary = SUMMARY_ROW_RE.test(lbl0) || SUMMARY_ROW_RE.test(lbl1);

      const crsRaw = crsCol !== -1 ? parseLeadingNum(row[crsCol] ?? "") : null;
      const vrsRaw = vrsCol !== -1 ? parseLeadingNum(row[vrsCol] ?? "") : null;
      const seRaw = seCol !== -1 ? parseLeadingNum(row[seCol] ?? "") : null;

      const normVal = (v: NumVal | null) =>
        v ? { val: v.val / scale, halfUlp: v.halfUlp / scale, raw: v.raw } : null;

      const crs = normVal(crsRaw);
      const vrs = normVal(vrsRaw);
      const se = normVal(seRaw);

      for (const [colName, item] of [
        ["TE_CRS (CCR)", crs] as const,
        ["TE_VRS (BCC)", vrs] as const,
        ["Scale Efficiency", se] as const,
      ]) {
        if (!item) continue;
        if (item.val > 1.005 && item.val < 1.5 && superEffCount === 1 && !docHasSuperEff) {
          const key = `dea-gt1:${lbl}:${colName}:${item.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-dea-bound-${findings.length + 1}`,
              detector: "ie_dea_efficiency",
              label: `DEA ${colName} exceeds 1.000 (${lbl})`,
              severity: "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: ${colName} = ${item.raw}`,
              computed: isPctScale ? "≤ 100%" : "≤ 1.000",
              explanation: `Standard CCR/BCC DEA efficiency scores are strictly bounded in (0, 1]; reported ${colName} = ${item.raw} exceeds the frontier upper bound.`,
              assumption: "Applies to standard radial CCR/BCC DEA models (not super-efficiency or Farrell output scores ≥ 1).",
            });
          }
        }
      }

      if (crs && vrs && crs.val > 0 && vrs.val > 0 && crs.val <= 1.05 && vrs.val <= 1.05) {
        const tol = crs.halfUlp + vrs.halfUlp + 0.006;
        if (crs.val - vrs.val > tol) {
          const key = `dea-order:${lbl}:${crs.raw}:${vrs.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ie-dea-order-${findings.length + 1}`,
              detector: "ie_dea_efficiency",
              label: `Impossible DEA ordering: TE_CRS (CCR) exceeds TE_VRS (BCC) (${lbl})`,
              severity: crs.val - vrs.val > 0.05 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: CCR/CRS = ${crs.raw}, BCC/VRS = ${vrs.raw}`,
              computed: `TE_CRS ≤ TE_VRS = ${vrs.raw} always`,
              explanation: `Because the VRS (BCC) production frontier strictly envelops the data more tightly than the CRS (CCR) cone, TE_CRS ≤ TE_VRS holds for every DMU and their mean. Printed CRS (${crs.raw}) exceeds VRS (${vrs.raw}) by ${((crs.val - vrs.val) * scale).toFixed(3)}.`,
              assumption: "Applies to standard CCR/BCC DEA scores on the same inputs, outputs, and orientation.",
            });
          }
        }
      }

      if (!isMeanOrSummary && crs && vrs && se && crs.val > 0 && vrs.val > 0 && se.val > 0 && crs.val <= 1.05 && vrs.val <= 1.05 && se.val <= 1.05) {
        seEvaluated++;
        const [pLo, pHi] = intervalProduct(
          Math.max(0, vrs.val - vrs.halfUlp),
          vrs.val + vrs.halfUlp,
          Math.max(0, se.val - se.halfUlp),
          se.val + se.halfUlp,
        );
        const exactProd = vrs.val * se.val;
        const exactSe = computeDeaScaleEfficiency(crs.val, vrs.val);
        const gap =
          crs.val + crs.halfUlp < pLo
            ? pLo - (crs.val + crs.halfUlp)
            : crs.val - crs.halfUlp > pHi
              ? crs.val - crs.halfUlp - pHi
              : 0;
        if (gap > Math.max(0.01, 0.015 * Math.max(crs.val, exactProd))) {
          const key = `dea-se:${lbl}:${crs.raw}:${vrs.raw}:${se.raw}`;
          sePending.push({
            key,
            finding: {
              id: `ie-dea-se-${findings.length + sePending.length + 1}`,
              detector: "ie_dea_efficiency",
              label: `DEA Scale Efficiency contradicts TE_CRS / TE_VRS (${lbl})`,
              severity: gap > 0.05 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: CRS = ${crs.raw}, VRS = ${vrs.raw}, SE = ${se.raw}`,
              computed: `VRS × SE = ${(exactProd * scale).toFixed(3)} (implied SE = CRS/VRS = ${(exactSe * scale).toFixed(3)})`,
              explanation: `By Banker–Charnes–Cooper decomposition, TE_CRS = TE_VRS × SE exactly. From VRS = ${vrs.raw} and SE = ${se.raw}, VRS × SE = ${(exactProd * scale).toFixed(3)} (equivalently SE = CRS/VRS = ${(exactSe * scale).toFixed(3)}), contradicting reported CRS = ${crs.raw} / SE = ${se.raw}.`,
              assumption: "Applies to individual DMU DEA rows under matched input/output orientation (not arithmetic means).",
              proof: buildVerifiedProof("ratio", [crs.val, vrs.val], se.raw),
            },
          });
        }
      }
    }

    if (seEvaluated < 4 || sePending.length / seEvaluated < 0.5) {
      for (const item of sePending) {
        if (!seen.has(item.key)) {
          seen.add(item.key);
          findings.push(item.finding);
        }
      }
    }
  }

  return findings;
}

const MALMQUIST_CONTEXT_RE =
  /\b(?:malmquist|TFPCH|EFFCH|TECHCH|PECH|SECH|total\s+factor\s+productivity\s+change|DEAP\s*2\.1)\b/i;

const MALMQUIST_SKIP_RE =
  /\b(?:luenberger|additive\s+productivity|meta[- ]?frontier|metafrontier|MMPI|TGC\b|TGRC\b|BPC\b|PTC\b|STC\b|AGC\b|percentage\s+change|growth\s+rate\s*\(%\))\b/i;

export function scanMalmquistIndex(text: string): AdvancedFinding[] {
  const norm = normalizeText(text);
  if (!MALMQUIST_CONTEXT_RE.test(norm)) return [];
  const docHasSuperEff = /\bsuper[- ]?efficien/i.test(norm);
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = parseTables(norm);

  for (const tbl of tables) {
    const ctxStr = `${tbl.caption} ${tbl.headers.join(" ")}`;
    if (MALMQUIST_SKIP_RE.test(ctxStr)) continue;
    if (/\b(?:super[- ]?efficien|tobit|regression|ols\b|p[- ]?value|hypothesis\s+test|kruskal|wilcoxon|determinants?\s+of)\b/i.test(ctxStr)) {
      continue;
    }
    const hasMultiYearRange =
      /\b(?:during|from)\s+(?:19|20)\d\d\s*(?:[–—-]|to)\s*(?:19|20)\d\d\b|\b(?:mean|average)\s+malmquist\b/i.test(
        ctxStr,
      );
    const hasYearPairRows = tbl.rows.some((r) =>
      /\b(?:19|20)\d\d\s*[–—-]\s*(?:19|20)\d\d\b/.test(`${r[0] ?? ""} ${r[1] ?? ""}`),
    );
    if (hasMultiYearRange && !hasYearPairRows) continue;
    const isRegTable = tbl.rows.some((r) =>
      /\b(?:constant(?:\s+term)?|intercept|log[- ]?likelihood|wald|r[- ]?squared|adj\.?\s*r2|p[- ]?value)\b/i.test(
        `${r[0] ?? ""} ${r[1] ?? ""}`,
      ),
    );
    if (isRegTable) continue;
    let totalNumCells = 0;
    let starredCells = 0;
    for (const r of tbl.rows) {
      for (let c = 1; c < r.length; c++) {
        const cell = (r[c] ?? "").trim();
        if (/\d/.test(cell)) {
          totalNumCells++;
          if (/\*/.test(cell)) starredCells++;
        }
      }
    }
    if (totalNumCells >= 6 && starredCells / totalNumCells >= 0.2) continue;

    let effCol = -1;
    let techCol = -1;
    let pechCol = -1;
    let sechCol = -1;
    let tfpCol = -1;
    let effCount = 0;
    let techCount = 0;
    let pechCount = 0;
    let sechCount = 0;
    let tfpCount = 0;
    let hasExtraFactor = false;

    for (let c = 0; c < tbl.headers.length; c++) {
      const h = (tbl.headers[c] ?? "").trim();
      if (!h) continue;
      if (/^(?:tgc|tgrc|bpc|ptc|stc|agc|mtc|sec_m|tgr)$/i.test(h)) {
        hasExtraFactor = true;
      } else if (/^(?:effch|ec|eff\.?\s*ch\.?|efficiency\s+change|technical\s+efficiency\s+change)(?:\s*\([^)]*\))?$/i.test(h)) {
        effCol = c;
        effCount++;
      } else if (/^(?:techch|tc|tech\.?\s*ch\.?|technological\s+change|tech(?:nical)?\s+change|frontier\s+shift)(?:\s*\([^)]*\))?$/i.test(h)) {
        techCol = c;
        techCount++;
      } else if (/^(?:pech|pec|pure\s+(?:technical\s+)?efficiency\s+change)(?:\s*\([^)]*\))?$/i.test(h)) {
        pechCol = c;
        pechCount++;
      } else if (/^(?:sech|sec|scale\s+efficiency\s+change)(?:\s*\([^)]*\))?$/i.test(h)) {
        sechCol = c;
        sechCount++;
      } else if (/^(?:tfpch|tfp|mpi|mi|malmquist(?:\s+index)?|tfp\s+change|total\s+factor\s+productivity(?:\s+change)?)(?:\s*\([^)]*\))?$/i.test(h)) {
        tfpCol = c;
        tfpCount++;
      }
    }

    if (hasExtraFactor) continue;
    if (effCount > 1 || techCount > 1 || pechCount > 1 || sechCount > 1 || tfpCount > 1) continue;
    const canCheckPrimary = effCol !== -1 && techCol !== -1 && tfpCol !== -1;
    const canCheckSub = effCol !== -1 && pechCol !== -1 && sechCol !== -1;
    const canCheckTriple = !canCheckPrimary && pechCol !== -1 && sechCol !== -1 && techCol !== -1 && tfpCol !== -1;
    if (!canCheckPrimary && !canCheckSub && !canCheckTriple) continue;

    const primaryPending: Array<{ key: string; finding: AdvancedFinding }> = [];
    const subPending: Array<{ key: string; finding: AdvancedFinding }> = [];
    const triplePending: Array<{ key: string; finding: AdvancedFinding }> = [];
    let primaryEvaluated = 0;
    let subEvaluated = 0;
    let tripleEvaluated = 0;

    for (const row of tbl.rows) {
      const lbl0 = (row[0] ?? "").trim();
      const lbl1 = (row[1] ?? "").trim();
      const lbl = lbl0 || lbl1 || "Row";
      if (/^[<>≤≥]/.test(lbl0) || /^[<>≤≥]/.test(lbl1)) continue;
      if (
        (SUMMARY_ROW_RE.test(lbl0) && !GEOMEAN_ROW_RE.test(lbl0)) ||
        (SUMMARY_ROW_RE.test(lbl1) && !GEOMEAN_ROW_RE.test(lbl1))
      ) {
        continue;
      }

      const eff = effCol !== -1 ? parseLeadingNum(row[effCol] ?? "") : null;
      const tech = techCol !== -1 ? parseLeadingNum(row[techCol] ?? "") : null;
      const pech = pechCol !== -1 ? parseLeadingNum(row[pechCol] ?? "") : null;
      const sech = sechCol !== -1 ? parseLeadingNum(row[sechCol] ?? "") : null;
      const tfp = tfpCol !== -1 ? parseLeadingNum(row[tfpCol] ?? "") : null;

      const evalTwoFactor = (
        a: NumVal,
        b: NumVal,
        cVal: NumVal,
        aName: string,
        bName: string,
        cName: string,
        bucket: Array<{ key: string; finding: AdvancedFinding }>,
      ): boolean => {
        if (a.isPercent || b.isPercent || cVal.isPercent) return false;
        if (a.decimals === 0 && b.decimals === 0 && cVal.decimals === 0) return false;
        if (a.val <= 0 || b.val <= 0 || cVal.val <= 0) return false;
        if (a.val > 10 || b.val > 10 || cVal.val > 10) return false;
        if (Math.abs(cVal.val - (a.val + b.val)) <= a.halfUlp + b.halfUlp + cVal.halfUlp + 0.015) {
          return false;
        }
        const [pLo, pHi] = intervalProduct(
          Math.max(0, a.val - a.halfUlp),
          a.val + a.halfUlp,
          Math.max(0, b.val - b.halfUlp),
          b.val + b.halfUlp,
        );
        const exact = computeMalmquistTfpch(a.val, b.val);
        const gap =
          cVal.val + cVal.halfUlp < pLo
            ? pLo - (cVal.val + cVal.halfUlp)
            : cVal.val - cVal.halfUlp > pHi
              ? cVal.val - cVal.halfUlp - pHi
              : 0;
        if (gap > Math.max(0.015, 0.018 * Math.max(exact, cVal.val))) {
          const key = `mpi:${cName}:${lbl}:${a.raw}:${b.raw}:${cVal.raw}`;
          bucket.push({
            key,
            finding: {
              id: `ie-mpi-${findings.length + bucket.length + 1}`,
              detector: "ie_malmquist_index",
              label: `Malmquist ${cName} contradicts ${aName} × ${bName} (${lbl})`,
              severity: gap > 0.06 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: ${aName} = ${a.raw}, ${bName} = ${b.raw}, ${cName} = ${cVal.raw}`,
              computed: `${aName} × ${bName} = ${exact.toFixed(4)} (rounding band [${pLo.toFixed(4)}, ${pHi.toFixed(4)}])`,
              explanation: `In the Färe–Grosskopf–Norris–Zhang Malmquist decomposition, ${cName} = ${aName} × ${bName} exactly. Multiplying ${a.raw} × ${b.raw} gives ${exact.toFixed(4)}, contradicting printed ${cName} = ${cVal.raw}.`,
              assumption: "Applies to multiplicative Malmquist Productivity Index rows (individual DMUs/periods or geometric means).",
              proof: buildVerifiedProof("product", [a.val, b.val], cVal.raw),
            },
          });
        }
        return true;
      };

      if (canCheckPrimary && eff && tech && tfp) {
        if (evalTwoFactor(eff, tech, tfp, "EFFCH", "TECHCH", "TFPCH", primaryPending)) {
          primaryEvaluated++;
        }
      }
      if (canCheckSub && pech && sech && eff) {
        if (evalTwoFactor(pech, sech, eff, "PECH", "SECH", "EFFCH", subPending)) {
          subEvaluated++;
        }
      }
      if (canCheckTriple && pech && sech && tech && tfp) {
        if (!pech.isPercent && !sech.isPercent && !tech.isPercent && !tfp.isPercent) {
          if (pech.val > 0 && sech.val > 0 && tech.val > 0 && tfp.val > 0 && pech.val <= 10 && sech.val <= 10 && tech.val <= 10 && tfp.val <= 10) {
            tripleEvaluated++;
            const [p1Lo, p1Hi] = intervalProduct(
              Math.max(0, pech.val - pech.halfUlp),
              pech.val + pech.halfUlp,
              Math.max(0, sech.val - sech.halfUlp),
              sech.val + sech.halfUlp,
            );
            const [pLo, pHi] = intervalProduct(
              p1Lo,
              p1Hi,
              Math.max(0, tech.val - tech.halfUlp),
              tech.val + tech.halfUlp,
            );
            const exact = pech.val * sech.val * tech.val;
            const gap =
              tfp.val + tfp.halfUlp < pLo
                ? pLo - (tfp.val + tfp.halfUlp)
                : tfp.val - tfp.halfUlp > pHi
                  ? tfp.val - tfp.halfUlp - pHi
                  : 0;
            if (gap > Math.max(0.015, 0.018 * Math.max(exact, tfp.val))) {
              const key = `mpi-3:${lbl}:${pech.raw}:${sech.raw}:${tech.raw}:${tfp.raw}`;
              triplePending.push({
                key,
                finding: {
                  id: `ie-mpi3-${findings.length + triplePending.length + 1}`,
                  detector: "ie_malmquist_index",
                  label: `Malmquist TFPCH contradicts PECH × SECH × TECHCH (${lbl})`,
                  severity: gap > 0.06 ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: PECH=${pech.raw}, SECH=${sech.raw}, TECHCH=${tech.raw}, TFPCH=${tfp.raw}`,
                  computed: `PECH × SECH × TECHCH = ${exact.toFixed(4)} (band [${pLo.toFixed(4)}, ${pHi.toFixed(4)}])`,
                  explanation: `Multiplying PECH (${pech.raw}) × SECH (${sech.raw}) × TECHCH (${tech.raw}) yields ${exact.toFixed(4)}, contradicting reported TFPCH = ${tfp.raw}.`,
                  assumption: "Applies to multiplicative Malmquist Productivity Index rows.",
                },
              });
            }
          }
        }
      }
    }

    const maxViolationShare = docHasSuperEff ? 0.1 : 0.45;
    for (const [evaluated, bucket] of [
      [primaryEvaluated, primaryPending] as const,
      [subEvaluated, subPending] as const,
      [tripleEvaluated, triplePending] as const,
    ]) {
      if (evaluated < 4 || bucket.length / evaluated < maxViolationShare) {
        for (const item of bucket) {
          if (!seen.has(item.key)) {
            seen.add(item.key);
            findings.push(item.finding);
          }
        }
      }
    }
  }

  return findings;
}

const OEE_CONTEXT_RE =
  /\b(?:overall\s+equipment\s+effectiveness|\bOEE\b)\b/i;

const OEE_ALT_FACTOR_RE =
  /\b(?:TEEP|total\s+effective\s+equipment|OAE\b|OPE\b|NEE\b|loading\s+rate|utilization\s+factor)\b/i;

export function scanOeeSixSigma(text: string): AdvancedFinding[] {
  const norm = normalizeText(text);
  if (!OEE_CONTEXT_RE.test(norm)) return [];
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = parseTables(norm);

  const checkOeeQuad = (
    lbl: string,
    a: NumVal,
    p: NumVal,
    q: NumVal,
    oee: NumVal,
    isPctScale: boolean,
    excerpt: string,
  ) => {
    const scaleOf = (v: NumVal) => (v.isPercent || isPctScale || v.val > 1.25 ? 100 : 1);
    const sa = scaleOf(a);
    const sp = scaleOf(p);
    const sq = scaleOf(q);
    const so = scaleOf(oee);

    const aN = a.val / sa;
    const pN = p.val / sp;
    const qN = q.val / sq;
    const oN = oee.val / so;
    const aH = a.halfUlp / sa;
    const pH = p.halfUlp / sp;
    const qH = q.halfUlp / sq;
    const oH = oee.halfUlp / so;

    if (aN < -0.005 || aN > 1.005) {
      const key = `oee-a-bound:${lbl}:${a.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `ie-oee-ab-${findings.length + 1}`,
          detector: "ie_oee_six_sigma",
          label: `OEE Availability outside [0, 100%] (${lbl})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 220),
          reported: `${lbl}: Availability = ${a.raw}`,
          computed: "Availability ∈ [0, 100%]",
          explanation: `OEE Availability = Operating Time / Planned Production Time cannot exceed 100% or be negative; reported ${a.raw} is impossible.`,
          assumption: "Applies to standard Nakajima OEE component Availability.",
        });
      }
      return;
    }

    if (qN < -0.005 || qN > 1.005) {
      const key = `oee-q-bound:${lbl}:${q.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `ie-oee-qb-${findings.length + 1}`,
          detector: "ie_oee_six_sigma",
          label: `OEE Quality rate outside [0, 100%] (${lbl})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 220),
          reported: `${lbl}: Quality = ${q.raw}`,
          computed: "Quality ∈ [0, 100%]",
          explanation: `OEE Quality = Good Units / Total Units cannot exceed 100% or be negative; reported ${q.raw} is impossible.`,
          assumption: "Applies to standard Nakajima OEE component Quality.",
        });
      }
      return;
    }

    if (pN < 0 || pN > 1.25 || oN < 0 || oN > 1.25) return;

    const [apLo, apHi] = intervalProduct(
      Math.max(0, aN - aH),
      aN + aH,
      Math.max(0, pN - pH),
      pN + pH,
    );
    const [prodLo, prodHi] = intervalProduct(apLo, apHi, Math.max(0, qN - qH), qN + qH);
    const exact = computeOee(aN, pN, qN);
    const gap =
      oN + oH < prodLo
        ? prodLo - (oN + oH)
        : oN - oH > prodHi
          ? oN - oH - prodHi
          : 0;

    if (gap > Math.max(0.012, 0.015 * Math.max(exact, oN))) {
      const key = `oee-prod:${lbl}:${a.raw}:${p.raw}:${q.raw}:${oee.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        const fmt = (x: number) => (so === 100 ? `${(x * 100).toFixed(2)}%` : x.toFixed(4));
        findings.push({
          id: `ie-oee-prod-${findings.length + 1}`,
          detector: "ie_oee_six_sigma",
          label: `OEE contradicts Availability × Performance × Quality (${lbl})`,
          severity: gap > 0.04 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 220),
          reported: `${lbl}: A = ${a.raw}, P = ${p.raw}, Q = ${q.raw}, OEE = ${oee.raw}`,
          computed: `A × P × Q = ${fmt(exact)} (rounding band [${fmt(prodLo)}, ${fmt(prodHi)}])`,
          explanation: `By definition, OEE = Availability × Performance × Quality = ${fmt(exact)} (full half-ULP interval [${fmt(prodLo)}, ${fmt(prodHi)}]), contradicting reported OEE = ${oee.raw}.`,
          assumption: "Applies to standard 3-factor OEE rows (excluding arithmetic-mean summary rows or 4-factor TEEP).",
        });
      }
    }
  };

  for (const tbl of tables) {
    const ctxStr = `${tbl.caption} ${tbl.headers.join(" ")}`;
    if (OEE_ALT_FACTOR_RE.test(ctxStr) && !/\bOEE\b/.test(tbl.headers.join(" "))) continue;

    let aCol = -1;
    let pCol = -1;
    let qCol = -1;
    let oeeCol = -1;
    let aCount = 0;
    let pCount = 0;
    let qCount = 0;
    let oeeCount = 0;

    for (let c = 0; c < tbl.headers.length; c++) {
      const h = (tbl.headers[c] ?? "").trim();
      if (!h) continue;
      if (/^(?:availability(?:\s+rate|\s+ratio|\s+efficiency)?|a)(?:\s*\(%\))?$/i.test(h)) {
        aCol = c;
        aCount++;
      } else if (/^(?:performance(?:\s+rate|\s+ratio|\s+efficiency)?|p)(?:\s*\(%\))?$/i.test(h)) {
        pCol = c;
        pCount++;
      } else if (/^(?:quality(?:\s+rate|\s+ratio|\s+efficiency)?|q)(?:\s*\(%\))?$/i.test(h)) {
        qCol = c;
        qCount++;
      } else if (/^(?:oee|overall\s+equipment\s+effectiveness)(?:\s*\(%\))?$/i.test(h)) {
        oeeCol = c;
        oeeCount++;
      }
    }

    if (aCol === -1 || pCol === -1 || qCol === -1 || oeeCol === -1) continue;
    if (aCount > 1 || pCount > 1 || qCount > 1 || oeeCount > 1) continue;

    const pctHint =
      /%|percent/i.test(tbl.headers[aCol] ?? "") ||
      /%|percent/i.test(tbl.headers[pCol] ?? "") ||
      /%|percent/i.test(tbl.headers[qCol] ?? "") ||
      /%|percent/i.test(tbl.headers[oeeCol] ?? "");

    for (const row of tbl.rows) {
      const lbl = (row[0] ?? "").trim() || "Row";
      if (SUMMARY_ROW_RE.test(lbl)) continue;
      const a = parseLeadingNum(row[aCol] ?? "");
      const p = parseLeadingNum(row[pCol] ?? "");
      const q = parseLeadingNum(row[qCol] ?? "");
      const oee = parseLeadingNum(row[oeeCol] ?? "");
      if (!a || !p || !q || !oee) continue;
      checkOeeQuad(lbl, a, p, q, oee, pctHint, row.join(" | "));
    }
  }

  const sentences = norm.split(/(?<=[.;!\n])\s+|\n+/);
  for (const rawSent of sentences) {
    const sent = rawSent.trim();
    if (sent.length < 30 || sent.length > 650 || sent.includes("\t")) continue;
    if (BEFORE_AFTER_CUE.test(sent) || /\b(?:average|mean|ranged|range|between)\b/i.test(sent)) continue;
    if (!/\bOEE\b/i.test(sent)) continue;

    const aM = sent.match(/\bavailability\s*(?:=|of|was|:)\s*(\d+(?:\.\d+)?)\s*(%?)/i);
    const pM = sent.match(/\bperformance(?:\s+(?:rate|efficiency))?\s*(?:=|of|was|:)\s*(\d+(?:\.\d+)?)\s*(%?)/i);
    const qM = sent.match(/\bquality(?:\s+(?:rate|efficiency))?\s*(?:=|of|was|:)\s*(\d+(?:\.\d+)?)\s*(%?)/i);
    const oM = sent.match(/\bOEE\s*(?:=|of|was|:)\s*(\d+(?:\.\d+)?)\s*(%?)/i);
    if (!aM?.[1] || !pM?.[1] || !qM?.[1] || !oM?.[1]) continue;

    const a = parseSciOrDec(`${aM[1]}${aM[2] ?? ""}`);
    const p = parseSciOrDec(`${pM[1]}${pM[2] ?? ""}`);
    const q = parseSciOrDec(`${qM[1]}${qM[2] ?? ""}`);
    const oee = parseSciOrDec(`${oM[1]}${oM[2] ?? ""}`);
    if (!a || !p || !q || !oee) continue;
    const isPct = Boolean(aM[2] || pM[2] || qM[2] || oM[2]);
    checkOeeQuad("Prose", a, p, q, oee, isPct, sent);
  }

  return findings;
}

export function scanIndustrialEngineering(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanProcessCapability(text),
    ...scanDoeRsmAnova(text),
    ...scanReliabilityAvailability(text),
    ...scanDeaEfficiency(text),
    ...scanMalmquistIndex(text),
    ...scanOeeSixSigma(text),
  ];
}
