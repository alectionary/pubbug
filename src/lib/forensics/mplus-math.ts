import type { AdvancedFinding } from "./advanced";

export interface MplusLoglikDiffResult {
  dfDiff: number;
  cd: number;
  tRd: number;
  tNaiveUnscaled: number;
  tSignFlipped: number;
}

export function computeMplusLoglikScaledDiff(
  l0: number,
  p0: number,
  c0: number,
  l1: number,
  p1: number,
  c1: number,
): MplusLoglikDiffResult | null {
  if (
    !Number.isFinite(l0) ||
    !Number.isFinite(p0) ||
    !Number.isFinite(c0) ||
    !Number.isFinite(l1) ||
    !Number.isFinite(p1) ||
    !Number.isFinite(c1) ||
    p1 <= p0 ||
    p0 <= 0 ||
    c0 <= 0 ||
    c1 <= 0
  ) {
    return null;
  }
  const dfDiff = p1 - p0;
  const cd = (p0 * c0 - p1 * c1) / (p0 - p1);
  if (!Number.isFinite(cd) || Math.abs(cd) < 1e-12) return null;
  const tNaiveUnscaled = -2 * (l0 - l1);
  return {
    dfDiff,
    cd,
    tRd: tNaiveUnscaled / cd,
    tNaiveUnscaled,
    tSignFlipped: -tNaiveUnscaled / cd,
  };
}

export function computeMultiGroupRmsea(
  chi2: number,
  df: number,
  nTotal: number,
  groups: number,
  useNMinusG = true,
): number {
  const denom = df * (useNMinusG ? nTotal - groups : nTotal);
  if (
    !Number.isFinite(chi2) ||
    !Number.isFinite(df) ||
    !Number.isFinite(nTotal) ||
    !Number.isFinite(groups) ||
    df <= 0 ||
    groups < 1 ||
    denom <= 0
  ) {
    return Number.NaN;
  }
  return Math.sqrt(groups * Math.max(0, (chi2 - df) / denom));
}

function parseCellNum(raw: string): { val: number; raw: string; halfStep: number } | null {
  let cleaned = raw
    .trim()
    .replace(/[†‡*]+$/g, "")
    .replace(/^[≈~]/, "")
    .replace(/[−–—]/g, "-")
    .trim();
  if (!cleaned) return null;
  if (/^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(cleaned)) {
    cleaned = cleaned.replace(/,/g, "");
  } else if (/^-?\d+,\d+$/.test(cleaned)) {
    cleaned = cleaned.replace(",", ".");
  }
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(cleaned)) return null;
  const val = Number(cleaned);
  if (!Number.isFinite(val)) return null;
  const dot = cleaned.indexOf(".");
  const dec = dot === -1 ? 0 : cleaned.length - dot - 1;
  return { val, raw: cleaned, halfStep: 0.5 * Math.pow(10, -dec) };
}

interface LlModelRow {
  label: string;
  ll: { val: number; raw: string; halfStep: number };
  p: number;
  c: { val: number; raw: string; halfStep: number };
  trd?: { val: number; raw: string; halfStep: number } | undefined;
  ddf?: number | undefined;
  rawLine: string;
}

function llSbRoundingBox(
  m0: LlModelRow,
  m1: LlModelRow,
): {
  cdLo: number;
  cdHi: number;
  numLo: number;
  numHi: number;
  trdLo: number;
  trdHi: number;
  naiveLo: number;
  naiveHi: number;
} | null {
  const dp = m1.p - m0.p;
  if (dp <= 0) return null;
  let cdLo = Infinity;
  let cdHi = -Infinity;
  let numLo = Infinity;
  let numHi = -Infinity;
  let trdLo = Infinity;
  let trdHi = -Infinity;
  let naiveLo = Infinity;
  let naiveHi = -Infinity;

  for (const sl0 of [-1, 1]) {
    const l0 = m0.ll.val + sl0 * m0.ll.halfStep;
    for (const sc0 of [-1, 1]) {
      const c0 = m0.c.val + sc0 * m0.c.halfStep;
      for (const sl1 of [-1, 1]) {
        const l1 = m1.ll.val + sl1 * m1.ll.halfStep;
        for (const sc1 of [-1, 1]) {
          const c1 = m1.c.val + sc1 * m1.c.halfStep;
          const cd = (m0.p * c0 - m1.p * c1) / (m0.p - m1.p);
          const num = -2 * (l0 - l1);
          if (cd < cdLo) cdLo = cd;
          if (cd > cdHi) cdHi = cd;
          if (num < numLo) numLo = num;
          if (num > numHi) numHi = num;
          if (num < naiveLo) naiveLo = num;
          if (num > naiveHi) naiveHi = num;
          if (cd > 1e-6) {
            const trd = num / cd;
            if (trd < trdLo) trdLo = trd;
            if (trd > trdHi) trdHi = trd;
          }
        }
      }
    }
  }
  if (!Number.isFinite(trdLo) || !Number.isFinite(trdHi)) return null;
  return { cdLo, cdHi, numLo, numHi, trdLo, trdHi, naiveLo, naiveHi };
}

const SB_2010_OR_DIFFTEST_CUE =
  /\b(?:satorra\s*(?:&|and)\s*bentler\s*\(?\s*2010|satorra\.bentler\.2010|strictly\s+positive\s+satorra|difftest|wlsmv|mlmv)\b/i;

export function scanMplusLoglikScaledDiff(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const normText = text.replace(/[\u2009\u00a0\u202f]/g, " ");
  if (
    !/\b(?:mplus|mlr|satorra[-–—\s]*bentler|yuan[-–—\s]*bentler|scaling(?:\s+(?:correction|factor))?|scf|trd|loglikelihood|log[- ]?likelihood)\b/i.test(
      normText,
    )
  ) {
    return findings;
  }

  const lines = normText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());

    const llCol = hdr.findIndex((h) =>
      /^(?:h0\s*)?(?:ll|log[- ]?l(?:ik(?:elihood)?)?|lnl|log\s*lik)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const pCol = hdr.findIndex((h) =>
      /^(?:p|k|npar|params?|#?\s*(?:free\s+)?param(?:eter)?s?|free\s+par(?:am(?:eter)?s?)?)$/i.test(h),
    );
    const cCol = hdr.findIndex((h) =>
      /^(?:c|scf|h0\s*scf|scaling(?:\s+(?:correction|factor))?|scale(?:\s+factor)?)$/i.test(h),
    );
    const trdCol = hdr.findIndex((h) =>
      /^(?:trd|sb\s*trd|scaled\s*(?:Δ\s*χ²?|lrt|diff(?:erence)?)|Δ\s*(?:χ\s*2|χ²|chi[- ]?sq(?:uare)?)|-?2\s*Δ\s*ll(?:\s*\(?scaled\)?)?|lrt\s*diff)$/i.test(
        h,
      ),
    );
    const ddfCol = hdr.findIndex((h) => /^(?:Δ\s*df|Δ\s*p|df\s*diff|diff\s*df)$/i.test(h));
    const hasChi2Col = hdr.some((h) =>
      /^(?:(?:s[- ]?b|sb|mlr|scaled)\s+)?(?:χ\s*2|χ²|chi[- ]?sq(?:uare)?|chi2)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const hasDfCol = hdr.some((h) => /^(?:df|d\.f\.)$/i.test(h));

    if (llCol === -1 || pCol === -1 || cCol === -1 || trdCol === -1) continue;
    if (hasChi2Col && hasDfCol) continue;

    const ctx = lines.slice(Math.max(0, i - 10), Math.min(lines.length, i + 12)).join(" ");
    if (SB_2010_OR_DIFFTEST_CUE.test(ctx)) continue;

    const rows: LlModelRow[] = [];
    for (let r = i + 1; r < Math.min(lines.length, i + 25); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      const off = cells.length === hdr.length ? 0 : cells.length === hdr.length - 1 ? -1 : null;
      if (off === null) continue;
      const getAt = (idx: number) => (idx + off >= 0 && idx + off < cells.length ? cells[idx + off] ?? "" : "");
      const ll = parseCellNum(getAt(llCol));
      const pNum = parseCellNum(getAt(pCol));
      const c = parseCellNum(getAt(cCol));
      if (!ll || !pNum || !c) continue;
      if (!Number.isInteger(pNum.val) || pNum.val <= 0 || pNum.val > 5000) continue;
      if (ll.val >= 0 || c.val <= 0 || c.val > 25) continue;

      const trdRawStr = getAt(trdCol);
      let trd = parseCellNum(trdRawStr);
      let ddf: number | undefined;
      if (!trd) {
        const parenM = trdRawStr.match(/^([−–—-]?\d+(?:\.\d+)?)\s*\(\s*(\d+)\s*\)/);
        if (parenM?.[1] && parenM[2]) {
          trd = parseCellNum(parenM[1]);
          ddf = Number(parenM[2]);
        }
      }
      if (ddfCol >= 0) {
        const ddfCell = parseCellNum(getAt(ddfCol));
        if (ddfCell && Number.isInteger(ddfCell.val) && ddfCell.val > 0) ddf = ddfCell.val;
      }

      rows.push({
        label: off === 0 ? cells[0] || `Row ${r - i}` : `Row ${r - i}`,
        ll,
        p: pNum.val,
        c,
        trd: trd ?? undefined,
        ddf,
        rawLine: rowLine,
      });
    }
    if (rows.length < 2) continue;

    for (let r = 1; r < rows.length; r++) {
      const cur = rows[r];
      if (!cur || !cur.trd) continue;

      const cands: Array<{
        prev: LlModelRow;
        m0: LlModelRow;
        m1: LlModelRow;
        res: MplusLoglikDiffResult;
        box: NonNullable<ReturnType<typeof llSbRoundingBox>>;
      }> = [];
      for (let q = 0; q < r; q++) {
        const prev = rows[q];
        if (!prev || prev.p === cur.p) continue;
        const m0 = prev.p < cur.p ? prev : cur;
        const m1 = prev.p < cur.p ? cur : prev;
        const res = computeMplusLoglikScaledDiff(m0.ll.val, m0.p, m0.c.val, m1.ll.val, m1.p, m1.c.val);
        const box = llSbRoundingBox(m0, m1);
        if (res && box && box.cdLo > 0.05) {
          cands.push({ prev, m0, m1, res, box });
        }
      }
      if (cands.length === 0) continue;

      const repTrd = cur.trd.val;
      const repDdf = cur.ddf;
      const dfMatches = repDdf !== undefined ? cands.filter((c) => c.res.dfDiff === repDdf) : cands;
      const trdHalf = cur.trd.halfStep;
      const anyConsistent = dfMatches.some((c) => {
        const slack = Math.max(0.35, trdHalf + 0.025 * Math.abs(c.res.tRd));
        return repTrd >= c.box.trdLo - slack && repTrd <= c.box.trdHi + slack;
      });
      if (anyConsistent) continue;

      if (repTrd < -0.05 && cands.every((c) => c.box.numLo > 0 && c.box.cdLo > 0.05)) {
        const best = dfMatches[dfMatches.length - 1] ?? cands[cands.length - 1];
        if (!best) continue;
        const key = `mplus-ll-sb-neg:${cur.label}:${cur.trd.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `mplus-ll-sb-neg-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: `Negative Mplus loglikelihood-form Satorra–Bentler TRd (${cur.label})`,
            severity: "CRITICAL",
            excerpt: cur.rawLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `TRd${repDdf !== undefined ? `(${repDdf})` : ""} = ${cur.trd.raw}`,
            computed: `TRd = -2(L₀ − L₁)/cd = ${best.res.tRd.toFixed(3)} on Δdf = ${best.res.dfDiff} (cd = ${best.res.cd.toFixed(3)})`,
            explanation: `With L₀ = ${best.m0.ll.raw} (p₀ = ${best.m0.p}, c₀ = ${best.m0.c.raw}) and L₁ = ${best.m1.ll.raw} (p₁ = ${best.m1.p}, c₁ = ${best.m1.c.raw}), both -2(L₀ − L₁) = ${best.res.tNaiveUnscaled.toFixed(3)} and cd = (p₀c₀ − p₁c₁)/(p₀ − p₁) = ${best.res.cd.toFixed(3)} are strictly positive, yielding TRd = ${best.res.tRd.toFixed(3)} rather than negative ${cur.trd.raw}.`,
            assumption: "Applies to nested Mplus MLR models compared via the statmodel.com loglikelihood-form Satorra–Bentler test.",
          });
        }
      } else if (repDdf !== undefined && dfMatches.length === 0) {
        const prev = rows[r - 1];
        if (prev) {
          const expDf = Math.abs(prev.p - cur.p);
          const key = `mplus-ll-sb-df:${cur.label}:${repDdf}:${expDf}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `mplus-ll-sb-df-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: `Mplus loglikelihood-form Δdf contradicts free-parameter difference (${cur.label})`,
              severity: "HIGH",
              excerpt: cur.rawLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `Δdf = ${repDdf}, TRd = ${cur.trd.raw}`,
              computed: `|p₁ − p₀| = ${expDf} (no prior row differs by ${repDdf} free parameters)`,
              explanation: `Reported Δdf = ${repDdf} does not match |p₁ − p₀| for any earlier nested model in the table (adjacent row gives |${prev.p} − ${cur.p}| = ${expDf}).`,
              assumption: "Applies when Δdf compares against an earlier nested model in the same table.",
            });
          }
        }
      } else if (dfMatches.length >= 1) {
        const naiveMatch = dfMatches.find(
          (c) => repTrd >= c.box.naiveLo - 0.2 && repTrd <= c.box.naiveHi + 0.2,
        );
        const ref = naiveMatch ?? dfMatches[dfMatches.length - 1];
        if (!ref) continue;
        const key = `mplus-ll-sb-val:${cur.label}:${cur.trd.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          const diagNote = naiveMatch
            ? ` Printed ${cur.trd.raw} matches the unscaled -2(L₀ − L₁) = ${naiveMatch.res.tNaiveUnscaled.toFixed(3)}, omitting division by cd = ${naiveMatch.res.cd.toFixed(3)}.`
            : "";
          findings.push({
            id: `mplus-ll-sb-val-${findings.length + 1}`,
            detector: "sem_fit_algebra",
            label: `Mplus loglikelihood-form Satorra–Bentler TRd contradicts formula (${cur.label})`,
            severity: "HIGH",
            excerpt: cur.rawLine.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `TRd(${ref.res.dfDiff}) = ${cur.trd.raw}`,
            computed: `TRd = -2(L₀ − L₁)/cd = ${ref.res.tRd.toFixed(3)} (interval [${ref.box.trdLo.toFixed(2)}, ${ref.box.trdHi.toFixed(2)}], cd = ${ref.res.cd.toFixed(3)})`,
            explanation: `Under Mplus's loglikelihood-form Satorra–Bentler test, cd = (p₀c₀ − p₁c₁)/(p₀ − p₁) = ${ref.res.cd.toFixed(3)} and TRd = -2(L₀ − L₁)/cd = ${ref.res.tRd.toFixed(3)}, contradicting printed ${cur.trd.raw}.${diagNote}`,
            assumption: "Applies to nested Mplus MLR models reporting H0 loglikelihood, free parameter counts, and H0 scaling correction factors.",
          });
        }
      }
    }
  }

  return findings;
}

const EXCLUDE_ROBUST_FIT_CUE =
  /\b(?:multi[- ]?groups?|groups|(?:two|three|four|five|six|seven|eight|nine|ten|\d+)[- ]group|measurement\s+invariance|configural|metric\s+invariance|scalar\s+invariance|strict\s+invariance|twolevel|two[- ]?level|multilevel|multi[- ]?level|mcfa|msem|bayes(?:ian)?|bsem|ppp|brmsea|bcfi|btli|bollen[- ]?stine|bootstrap(?:ped)?|subsample|split[- ]?sample|cross[- ]?validation|calibration\s+sample|validation\s+sample)\b/i;

const SUBGROUP_LABEL_CUE =
  /^(?:men|women|male|female|boys|girls|group\s*[a-z0-9]|sample\s*[a-z0-9]|cohort\s*[a-z0-9]|study\s*[a-z0-9]|wave\s*[a-z0-9]|t\d+|time\s*\d+|younger|older|clinical|control|patient|healthy|urban|rural|us|uk|china|germany|japan|spain|italy|france|brazil|canada|australia|n\s*=)/i;

export function scanMplusRobustFitTables(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const normText = text.replace(/[\u2009\u00a0\u202f]/g, " ");

  const hasRobust = /\b(?:mlr|mlm|wlsmv|wlsm)\b/i.test(normText);
  if (!hasRobust) return findings;

  const isExplicitMplus = /\bmplus\b/i.test(normText);
  const mentionsLavaanOrOther = /\b(?:lavaan|r\s+package\s+lavaan|rossee?l|amos|lisrel|eqs|proc\s+calis|openmx)\b/i.test(
    normText,
  );
  const hasWlsmv = /\bwlsmv\b/i.test(normText);

  const globalNs = new Set<number>();
  for (const nm of normText.matchAll(/\bN\s*=\s*(\d{2,6})\b/g)) {
    const nVal = Number(nm[1]);
    if (Number.isFinite(nVal) && nVal >= 20 && nVal <= 500_000) globalNs.add(nVal);
  }
  const singleGlobalN = globalNs.size === 1 ? [...globalNs][0] : undefined;

  const lines = normText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());

    const chiCol = hdr.findIndex((h) =>
      /^(?:(?:s[- ]?b|sb|mlr|wlsmv|scaled)\s+)?(?:χ\s*2|χ²|x\s*2|chi[- ]?sq(?:uare)?|chi2)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const dfCol = hdr.findIndex((h) => /^(?:df|d\.f\.)$/i.test(h));
    const cCol = hdr.findIndex((h) =>
      /^(?:c|scf|scaling(?:\s+(?:correction|factor))?|scale(?:\s+factor)?)$/i.test(h),
    );
    const cfiCol = hdr.findIndex((h) => /^(?:(?:scaled|robust)\s+)?cfi$/i.test(h));
    const rmseaCol = hdr.findIndex((h) => /^(?:(?:scaled|robust)\s+)?rmsea(?:\s*\([^)]*\))?$/i.test(h));
    if (chiCol === -1 || dfCol === -1) continue;

    const ctx = lines.slice(Math.max(0, i - 15), Math.min(lines.length, i + 15)).join("\n");
    if (!/\b(?:mlr|mlm|wlsmv|wlsm|scaled|satorra[- ]?bentler|yuan[- ]?bentler)\b/i.test(ctx)) {
      continue;
    }
    if (EXCLUDE_ROBUST_FIT_CUE.test(ctx)) continue;

    let localN = singleGlobalN;
    const localNs = [...ctx.matchAll(/\bN\s*=\s*(\d{2,6})\b/g)]
      .map((nm) => Number(nm[1]))
      .filter((v) => Number.isFinite(v) && v >= 20 && v <= 500_000);
    if (localNs.length === 1) localN = localNs[0];

    const unscaledLadder: Array<{
      label: string;
      df: number;
      chi2: { val: number; raw: string; halfStep: number };
      c: { val: number; raw: string; halfStep: number };
      prodLo: number;
      prodHi: number;
      prodMid: number;
    }> = [];
    const mplusD0Intervals: Array<{
      label: string;
      df: number;
      lo: number;
      hi: number;
      chi2: string;
      cfi: string;
    }> = [];

    for (let r = i + 1; r < Math.min(lines.length, i + 25); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      const off = cells.length === hdr.length ? 0 : cells.length === hdr.length - 1 ? -1 : null;
      if (off === null) continue;
      const getAt = (idx: number) => (idx >= 0 && idx + off >= 0 && idx + off < cells.length ? cells[idx + off] ?? "" : "");

      const rowLabel = off === 0 ? cells[0] ?? "" : "";
      if (SUBGROUP_LABEL_CUE.test(rowLabel) || SUBGROUP_LABEL_CUE.test(hdr[0] ?? "")) continue;
      if (EXCLUDE_ROBUST_FIT_CUE.test(rowLabel)) continue;
      if (/\b(?:cut[- ]?off|criteria|criterion|threshold|standard|recommended|rule\s+of\s+thumb)\b/i.test(rowLine)) {
        continue;
      }

      const chi2 = parseCellNum(getAt(chiCol));
      const df = parseCellNum(getAt(dfCol));
      const c = cCol >= 0 ? parseCellNum(getAt(cCol)) : null;
      const cfi = cfiCol >= 0 ? parseCellNum(getAt(cfiCol)) : null;
      const rmsea = rmseaCol >= 0 ? parseCellNum(getAt(rmseaCol)) : null;
      if (!chi2 || !df || df.val <= 0 || !Number.isInteger(df.val) || chi2.val < 0) continue;

      if (c && c.val > 0.1 && c.val < 20 && /\b\d+[- ]?factor\b/i.test(rowLabel)) {
        const lo = Math.max(0, chi2.val - chi2.halfStep) * Math.max(0.01, c.val - c.halfStep);
        const hi = (chi2.val + chi2.halfStep) * (c.val + c.halfStep);
        unscaledLadder.push({
          label: rowLabel,
          df: df.val,
          chi2,
          c,
          prodLo: lo,
          prodHi: hi,
          prodMid: chi2.val * c.val,
        });
      }

      if (
        isExplicitMplus &&
        !mentionsLavaanOrOther &&
        rmsea &&
        localN !== undefined &&
        localN >= 25 &&
        rmsea.val >= 0 &&
        rmsea.val <= 1.2
      ) {
        const cands: number[] = [
          Math.sqrt(Math.max(0, (chi2.val - df.val) / (df.val * localN))),
          Math.sqrt(Math.max(0, (chi2.val - df.val) / (df.val * (localN - 1)))),
        ];
        if (c && c.val > 0.1 && c.val < 20) {
          cands.push(
            Math.sqrt(Math.max(0, (c.val * (chi2.val - df.val)) / (df.val * localN))),
            Math.sqrt(Math.max(0, (c.val * (chi2.val - df.val)) / (df.val * (localN - 1)))),
            Math.sqrt(Math.max(0, (chi2.val * c.val - df.val) / (df.val * localN))),
            Math.sqrt(Math.max(0, (chi2.val * c.val - df.val) / (df.val * (localN - 1)))),
          );
        }
        const minDiff = Math.min(...cands.map((v) => Math.abs(rmsea.val - v)));
        const tol = Math.max(0.025, rmsea.halfStep + 0.005);
        if (Number.isFinite(minDiff) && minDiff > tol) {
          const mplusVal = cands[0] ?? Number.NaN;
          const key = `mplus-rob-rmsea:${chi2.raw}:${df.raw}:${localN}:${rmsea.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `mplus-rob-rmsea-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Mplus robust RMSEA inconsistent with scaled χ², df, and N",
              severity: minDiff > 0.05 ? "CRITICAL" : "HIGH",
              excerpt: rowLine.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `RMSEA = ${rmsea.raw} (scaled χ² = ${chi2.raw}, df = ${df.raw}, N = ${localN})`,
              computed: `Mplus scaled RMSEA = ${mplusVal.toFixed(4)} (min gap across scaled/robust variants = ${minDiff.toFixed(4)})`,
              explanation: `Mplus computes MLR/MLM/WLSMV RMSEA by plugging scaled χ² directly into sqrt(max(0, (χ² − df) / (df·N))), giving ${mplusVal.toFixed(4)} (vs. printed ${rmsea.raw}, differing by ${minDiff.toFixed(4)} even across N and N − 1${c ? " and Brosseau-Liard/Savalei scaling" : ""}).`,
              assumption: "Applies to single-group Mplus MLR/MLM/WLSMV models fitted to sample size N.",
            });
          }
        }
      }

      if (
        isExplicitMplus &&
        !mentionsLavaanOrOther &&
        !hasWlsmv &&
        cfi &&
        chi2.val > df.val + 5 &&
        cfi.val > 0.1 &&
        cfi.val < 0.992
      ) {
        const eps = cfi.halfStep + 0.0005;
        const denomMin = Math.max(0.001, 1 - (cfi.val + eps));
        const denomMax = 1 - Math.max(0, cfi.val - eps);
        mplusD0Intervals.push({
          label: rowLabel || `Row ${r - i}`,
          df: df.val,
          lo: (chi2.val - df.val) / denomMax,
          hi: (chi2.val - df.val) / denomMin,
          chi2: chi2.raw,
          cfi: cfi.raw,
        });
      }
    }

    if (unscaledLadder.length >= 2) {
      const sorted = unscaledLadder.toSorted((a, b) => a.df - b.df);
      for (let k = 0; k + 1 < sorted.length; k++) {
        const lessConstrained = sorted[k];
        const moreConstrained = sorted[k + 1];
        if (!lessConstrained || !moreConstrained) continue;
        if (
          moreConstrained.df > lessConstrained.df &&
          moreConstrained.prodHi < lessConstrained.prodLo - 2.0
        ) {
          const key = `mplus-unscaled-mono:${lessConstrained.label}:${moreConstrained.label}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `mplus-unscaled-mono-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Non-monotone recovered ML χ² (T·c) in nested robust factor ladder",
              severity: "HIGH",
              excerpt: `${lessConstrained.label} (T·c=${lessConstrained.prodMid.toFixed(1)}, df=${lessConstrained.df}) vs ${moreConstrained.label} (T·c=${moreConstrained.prodMid.toFixed(1)}, df=${moreConstrained.df})`,
              reported: `${moreConstrained.label}: χ²=${moreConstrained.chi2.raw} × c=${moreConstrained.c.raw} = ${moreConstrained.prodMid.toFixed(1)} < ${lessConstrained.label}: ${lessConstrained.prodMid.toFixed(1)}`,
              computed: "T₀·c₀ ≥ T₁·c₁ must hold for nested MLR/MLM models on the same data",
              explanation: `Even though scaled MLR χ² values can be non-monotone when scaling factors differ, multiplying each scaled χ² by its scaling factor recovers the ordinary ML χ² = T·c, which cannot decrease as constraints increase (df ${lessConstrained.df} → ${moreConstrained.df}).`,
              assumption: "Applies to nested k-factor MLR/MLM models fitted to identical observed variables and sample.",
            });
          }
        }
      }
    }

    if (mplusD0Intervals.length >= 2) {
      const dfVals = mplusD0Intervals.map((x) => x.df);
      const dfRatio = Math.max(...dfVals) / Math.max(1, Math.min(...dfVals));
      if (dfRatio <= 1.35) {
        let maxLo = mplusD0Intervals[0];
        let minHi = mplusD0Intervals[0];
        for (const iv of mplusD0Intervals) {
          if (maxLo && iv.lo > maxLo.lo) maxLo = iv;
          if (minHi && iv.hi < minHi.hi) minHi = iv;
        }
        if (maxLo && minHi && maxLo.lo > minHi.hi * 1.25) {
          const key = `mplus-rob-d0:${minHi.label}:${maxLo.label}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `mplus-rob-d0-${findings.length + 1}`,
              detector: "sem_fit_algebra",
              label: "Nested Mplus MLR rows imply incompatible scaled null-model baselines (χ²₀ − df₀)",
              severity: "HIGH",
              excerpt: `${minHi.label} (χ²=${minHi.chi2}, df=${minHi.df}, CFI=${minHi.cfi}) vs ${maxLo.label} (χ²=${maxLo.chi2}, df=${maxLo.df}, CFI=${maxLo.cfi})`,
              reported: `${minHi.label} implies D₀ ∈ [${Math.round(minHi.lo)}, ${Math.round(minHi.hi)}]; ${maxLo.label} implies D₀ ∈ [${Math.round(maxLo.lo)}, ${Math.round(maxLo.hi)}]`,
              computed: "Mplus MLR CFI = 1 − (T_scaled − df)/D₀ shares one constant scaled baseline D₀ across nested models",
              explanation: `In Mplus MLR/MLM, CFI plugs scaled χ² directly into 1 − (T_scaled − df)/D₀ using one shared independence baseline D₀ across nested models on the same items. Here ${minHi.label} and ${maxLo.label} imply disjoint baselines separated by >25%.`,
              assumption: "Applies to single-group nested Mplus MLR/MLM models fitted to the exact same observed items.",
            });
          }
        }
      }
    }
  }

  return findings;
}

const DF_CEILING_SKIP_CUE =
  /\b(?:multi[- ]?groups?|groups|(?:two|three|four|five|six|seven|eight|nine|ten|\d+)[- ]group|invariance|configural|metric|scalar|strict|twolevel|two[- ]?level|multilevel|multi[- ]?level|longitudinal|repeated\s+measures|growth\s+(?:curve|model)|lgcm|clpm|ri[- ]?clpm|cross[- ]?lagged|wave|time\s+point|mimic|covariate|structural\s+model|full\s+sem|mediation|moderation|path\s+model|bifactor|second[- ]?order|higher[- ]?order|multiple\s+scales?|battery|combined\s+cfa|all\s+constructs|all\s+variables)\b/i;

export function scanCfaDfCeiling(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const normText = text.replace(/[\u2009\u00a0\u202f]/g, " ");
  if (!/\b(?:cfa|confirmatory\s+factor)\b/i.test(normText)) return findings;

  const pats = [
    /\b(\d{1,2})[- ]?(?:item|indicator)s?\b[^.!?\n]{0,140}?(?:cfa|confirmatory\s+factor(?:\s+analysis)?)[^.!?\n]{0,160}?(?:χ\s*2|χ²|chi[- ]?square|chi2)\s*(?:\(\s*(?:df\s*[:=]\s*)?(\d{2,5})\s*(?:,\s*[Nn]\s*[:=]\s*\d+[^)]*)?\)\s*=\s*\d+(?:\.\d+)?|\s*[:=]\s*\d+(?:\.\d+)?\s*[,;]\s*d\.?f\.?\s*[:=]\s*(\d{2,5}))/gi,
    /\b(?:cfa|confirmatory\s+factor(?:\s+analysis)?)[^.!?\n]{0,90}?\b(\d{1,2})[- ]?(?:item|indicator)s?\b[^.!?\n]{0,160}?(?:χ\s*2|χ²|chi[- ]?square|chi2)\s*(?:\(\s*(?:df\s*[:=]\s*)?(\d{2,5})\s*(?:,\s*[Nn]\s*[:=]\s*\d+[^)]*)?\)\s*=\s*\d+(?:\.\d+)?|\s*[:=]\s*\d+(?:\.\d+)?\s*[,;]\s*d\.?f\.?\s*[:=]\s*(\d{2,5}))/gi,
  ];

  for (const pat of pats) {
    for (const m of normText.matchAll(pat)) {
      const p = Number(m[1]);
      const df = Number(m[2] ?? m[3]);
      if (!Number.isInteger(p) || p < 3 || p > 40 || !Number.isInteger(df) || df <= 0) continue;
      const idx = m.index ?? 0;
      const win = normText.slice(Math.max(0, idx - 220), Math.min(normText.length, idx + m[0].length + 220));
      if (DF_CEILING_SKIP_CUE.test(win)) continue;
      if ((win.match(/\b\d+[- ]?(?:item|indicator)s?\b/gi)?.length ?? 0) > 1) continue;
      const maxMoments = (p * (p + 3)) / 2;
      if (df > maxMoments) {
        const key = `cfa-df-ceil:${p}:${df}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({
          id: `cfa-df-ceil-${findings.length + 1}`,
          detector: "sem_fit_algebra",
          label: `CFA degrees of freedom (df = ${df}) exceed total sample moments for p = ${p} items`,
          severity: "CRITICAL",
          excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 180),
          reported: `p = ${p} items/indicators, df = ${df}`,
          computed: `Maximum possible sample moments = p(p + 3)/2 = ${maxMoments} (covariance-only: p(p + 1)/2 = ${(p * (p + 1)) / 2})`,
          explanation: `A single-group CFA on p = ${p} observed indicators has at most p(p + 1)/2 = ${(p * (p + 1)) / 2} covariance moments (or p(p + 3)/2 = ${maxMoments} including means), so model df = ${df} is mathematically impossible without additional indicators or groups.`,
          assumption: "Applies to a single-group CFA fitted solely to the named p-item scale.",
        });
      }
    }
  }

  return findings;
}

export function scanMplusMath(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanMplusLoglikScaledDiff(text),
    ...scanMplusRobustFitTables(text),
    ...scanCfaDfCeiling(text),
  ];
}
