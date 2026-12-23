export interface GrimFinding {
  id: string;
  rawMatch: string;
  mean: number;
  n: number;
  decimals: number;
  nearestPossibleLow: number;
  nearestPossibleHigh: number;
  severity: "HIGH" | "MEDIUM";
  explanation: string;
}

function roundHalfAway(x: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.sign(x) * Math.floor(Math.abs(x) * factor + 0.5 + 1e-10) / factor;
}

export function checkGrimSingle(
  mean: number,
  n: number,
  decimals = 2,
): { possible: boolean; low: number; high: number } {
  if (!Number.isInteger(n) || n <= 0 || n >= Math.pow(10, decimals)) {
    return { possible: true, low: mean, high: mean };
  }
  const scaled = mean * n;
  const floorInt = Math.floor(scaled);
  const ceilInt = Math.ceil(scaled);
  const factor = Math.pow(10, decimals);
  const low = Math.round((floorInt / n) * factor) / factor;
  const high = Math.round((ceilInt / n) * factor) / factor;
  const tol = 0.5 / factor + 1e-9;
  const matchesFloor = Math.abs(floorInt / n - mean) <= tol;
  const matchesCeil = Math.abs(ceilInt / n - mean) <= tol;
  return {
    possible: matchesFloor || matchesCeil,
    low,
    high,
  };
}

export function feasibleIntegerSums(
  mean: number,
  n: number,
  decimals = 2,
): number[] {
  if (!Number.isInteger(n) || n < 2 || n >= Math.pow(10, decimals)) return [];
  const factor = Math.pow(10, decimals);
  const halfUlp = 0.5 / factor;
  const lo = Math.floor((mean - halfUlp) * n) - 1;
  const hi = Math.ceil((mean + halfUlp) * n) + 1;
  const out: number[] = [];
  for (let L = lo; L <= hi; L++) {
    const exact = L / n;
    if (
      Math.abs(exact - mean) <= halfUlp + 1e-9 ||
      Math.abs(roundHalfAway(exact, decimals) - mean) < 1e-9
    ) {
      out.push(L);
    }
  }
  return out;
}

export function minSampleSdForIntegerSum(L: number, n: number): number {
  if (!Number.isInteger(n) || n < 2 || !Number.isInteger(L)) return 0;
  const r = ((L % n) + n) % n;
  if (r === 0) return 0;
  return Math.sqrt((r * (n - r)) / (n * (n - 1)));
}

function parseDecimalScaled(raw: string): { scaled: bigint; decimals: number } | null {
  const s = raw.trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(s)) return null;
  const neg = s.startsWith("-");
  const body = neg ? s.slice(1) : s;
  const parts = body.split(".");
  const d = parts[1]?.length ?? 0;
  const effD = d >= 1 && body.endsWith("0") ? d - 1 : d;
  const scale = 10n ** BigInt(effD);
  const whole = BigInt(parts[0] ?? "0");
  const fracStr = (parts[1] ?? "").slice(0, effD).padEnd(effD, "0");
  const frac = fracStr ? BigInt(fracStr) : 0n;
  const mag = whole * scale + frac;
  return { scaled: neg ? -mag : mag, decimals: effD };
}

function exactBounds(
  raw: string,
  allowTruncation: boolean,
): { loNum: bigint; hiNum: bigint; den: bigint; hiOpen: boolean } | null {
  const parsed = parseDecimalScaled(raw);
  if (!parsed) return null;
  const den = 2n * 10n ** BigInt(parsed.decimals);
  const center = 2n * parsed.scaled;
  if (!allowTruncation) {
    return { loNum: center - 1n, hiNum: center + 1n, den, hiOpen: false };
  }
  if (parsed.scaled >= 0n) {
    return { loNum: center - 1n, hiNum: center + 2n, den, hiOpen: true };
  }
  return { loNum: center - 2n, hiNum: center + 1n, den, hiOpen: false };
}

function ceilDivBig(a: bigint, b: bigint): bigint {
  if (a >= 0n) return (a + b - 1n) / b;
  return a / b;
}

function floorDivBig(a: bigint, b: bigint): bigint {
  if (a >= 0n) return a / b;
  return (a - b + 1n) / b;
}

export function checkGrimmerExact(
  meanStr: string,
  sdStr: string,
  n: number,
  options: { allowTruncation?: boolean; testPopulationSd?: boolean } = {},
): { possible: boolean; feasibleSums: number[] } {
  if (!Number.isInteger(n) || n < 2) {
    return { possible: true, feasibleSums: [] };
  }
  const allowTrunc = options.allowTruncation ?? true;
  const testPop = options.testPopulationSd ?? true;
  const mB = exactBounds(meanStr, allowTrunc);
  const sB = exactBounds(sdStr, allowTrunc);
  if (!mB || !sB) return { possible: true, feasibleSums: [] };
  const bn = BigInt(n);
  const aT = ceilDivBig(mB.loNum * bn, mB.den);
  const bT = mB.hiOpen
    ? ceilDivBig(mB.hiNum * bn, mB.den) - 1n
    : floorDivBig(mB.hiNum * bn, mB.den);
  const sums: number[] = [];
  for (let T = aT; T <= bT && sums.length < 100; T++) {
    sums.push(Number(T));
  }
  if (sums.length === 0) return { possible: false, feasibleSums: [] };

  const sloNum = sB.loNum > 0n ? sB.loNum : 0n;
  const shiNum = sB.hiNum > 0n ? sB.hiNum : 0n;
  const sDen2 = sB.den * sB.den;
  const divisors = testPop ? [bn - 1n, bn] : [bn - 1n];

  for (const TNum of sums) {
    const T = BigInt(TNum);
    const t2 = T * T;
    for (const dv of divisors) {
      const commonDen = sDen2 * bn;
      const qLoNum = sloNum * sloNum * dv * bn + t2 * sDen2;
      const qHiNum = shiNum * shiNum * dv * bn + t2 * sDen2;
      let q = ceilDivBig(qLoNum, commonDen);
      const qParity = ((q % 2n) + 2n) % 2n;
      const tParity = ((T % 2n) + 2n) % 2n;
      if (qParity !== tParity) q += 1n;
      const fits = sB.hiOpen ? q * commonDen < qHiNum : q * commonDen <= qHiNum;
      if (fits) {
        return { possible: true, feasibleSums: sums };
      }
    }
  }
  return { possible: false, feasibleSums: sums };
}

export function checkGrimmerMinSd(
  mean: number,
  sd: number,
  n: number,
  meanDecimals = 2,
  sdDecimals = 2,
): { possible: boolean; minSd: number; feasibleSums: number[] } {
  const sums = feasibleIntegerSums(mean, n, meanDecimals);
  if (sums.length === 0) {
    return { possible: true, minSd: 0, feasibleSums: [] };
  }
  let minSd = Infinity;
  for (const L of sums) {
    const s = minSampleSdForIntegerSum(L, n);
    if (s < minSd) minSd = s;
  }
  if (!Number.isFinite(minSd)) {
    return { possible: true, minSd: 0, feasibleSums: sums };
  }
  const sdHalfUlp = 0.5 * Math.pow(10, -sdDecimals);
  return {
    possible: sd + sdHalfUlp >= minSd - 1e-6,
    minSd,
    feasibleSums: sums,
  };
}

export function runGrimSummary(
  text: string,
  visit?: (rawMatch: string, mean: string, n: number, position: number) => void,
): {
  checked: number;
  consistent: number;
  findings: GrimFinding[];
} {
  const findings: GrimFinding[] = [];
  const seen = new Set<string>();
  const value = String.raw`\b(?:M|mean)\s*=\s*(\d+\.\d{2})\b(?!\s*(?:[%％]|[×xX*·]\s*10|[eE][+-]?\d))`;
  const sample = String.raw`\bn\s*=\s*(\d{1,2})\b(?![.,]\d|[ \u2009\u00a0\u202f'’]\d{3}|\s*[-–−/]\s*\d)`;
  const gap = String.raw`(?:(?!\b(?:M|mean|N)\s*=)[^.;\n]){0,40}`;
  const pair = new RegExp(`${value}${gap}${sample}|${sample}${gap}${value}`, "gi");
  for (const m of text.matchAll(pair)) {
    const meanStr = m[1] ?? m[4];
    const nStr = m[2] ?? m[3];
    if (!meanStr || !nStr) continue;
    const mean = parseFloat(meanStr);
    const n = parseInt(nStr, 10);
    if (n < 2 || n > 99) continue;
    const matchText = m[0];
    if (/\)[^()]*\(/.test(matchText)) {
      const mIdx = m.index ?? 0;
      const tail = text.slice(mIdx + matchText.length, Math.min(text.length, mIdx + matchText.length + 50));
      if (
        m[3] !== undefined &&
        (/^\s*[,;]?\s*(?:SD\s*[:=]?\s*\d+(?:\.\d+)?\s*[,;]?\s*)?n\s*=\s*\d+/i.test(tail) ||
          /\b(?:than|followed\s+by|versus|vs\.?|compared\s+with|and\s+the|or\s+(?:the\s+)?[a-z]|with\s+ages)\b/i.test(matchText))
      ) {
        continue;
      }
    }
    const mIdx = m.index ?? 0;
    const key = `${meanStr}:${n}`;
    visit?.(m[0], meanStr, n, m.index);
    const localCtx = text.slice(Math.max(0, mIdx - 90), Math.min(text.length, mIdx + matchText.length + 60));
    if (CONTINUOUS_OR_NONINTEGER_CUE.test(localCtx)) continue;
    if (
      /\b(?:at\s+least\s+\d+\s+of\s+\d+\s+(?:components|items|dimensions)|prorated\s+(?:score|composite))\b/i.test(
        text,
      ) &&
      /\b(?:sleep\s+health|composite)\b/i.test(localCtx)
    ) {
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    const result = checkGrimSingle(mean, n, 2);
    if (!result.possible) {
      findings.push({
        id: `grim-${findings.length + 1}`,
        rawMatch: m[0].trim(),
        mean,
        n,
        decimals: 2,
        nearestPossibleLow: result.low,
        nearestPossibleHigh: result.high,
        severity: "HIGH",
        explanation: `For an integer scale with N = ${n}, mean M = ${meanStr} is mathematically impossible (closest possible integer-sum means are ${result.low.toFixed(2)} and ${result.high.toFixed(2)}).`,
      });
    }
  }

  return {
    checked: seen.size,
    consistent: Math.max(0, seen.size - findings.length),
    findings,
  };
}

const INTEGER_COUNT_OR_SCALE_CUE =
  /\b(?:(?:total\s+)?number\s+of\s+(?:[a-z-]+\s+){0,4}(?:words?|turns?|trials?|items?|errors?|matches?|responses?|questions?|attempts?|hits?|misses?|events?|children|pregnancies|births|episodes|teeth|lesions|relapses|exacerbations|admissions|hospitali[sz]ations|falls|comorbidities|medications|drugs|attacks|seizures|cigarettes|siblings)|(?:words?|items?|trials?)\s+(?:matched|solved|recalled|recognized|selected|completed|answered)|(?:total|raw|sum)\s+scores?|\b(?:BDI(?:-?II)?|PANAS|PHQ-?\s?[289]|GAD-?\s?7|CES-?D|STAI|MMSE|MoCA|HAM-?[DA]|HAMD(?:-?17|-?21)?|HDRS|HARS|MADRS|HADS|SCL-?90|BAI|PSS(?:-?10)?|RSES|SWLS|NIHSS|GCS|Glasgow\s+Coma|APGAR|Barthel|PSQI|ISI|Insomnia\s+Severity\s+Index|ESS|Epworth|K-?(?:6|10)|DASS-?21|PCL-?5|EPDS|Edinburgh\s+Postnatal|AUDIT-?C?|Fagerstr[oö]m|FTND|Charlson|CCI|PANSS|YMRS|MDS-?UPDRS|UPDRS|mRS|Modified\s+Rankin|SPPB|Katz|Lawton|GDS(?:-?15)?|IPSS|IIEF|mMRC|DMFT|DMFS)\b(?:\s+scores?)?|integer\s+(?:score|count|scale))\b/i;

const AMBIG_SCALE_ACRONYM_RE = /\b(?:mrs|ess|isi|cci|gds|pss|audit)\b/i;
const SCALE_CONTEXT_WORD_RE =
  /\b(?:score|scale|total|questionnaire|index|inventory|rankin|epworth|insomnia|charlson|depression|stress|alcohol)\b/i;

export function hasUnambiguousIntegerScaleCue(ctx: string): boolean {
  if (!INTEGER_COUNT_OR_SCALE_CUE.test(ctx)) return false;
  const stripped = ctx.replace(AMBIG_SCALE_ACRONYM_RE, "");
  if (!INTEGER_COUNT_OR_SCALE_CUE.test(stripped) && !SCALE_CONTEXT_WORD_RE.test(ctx)) {
    return false;
  }
  return true;
}

const CONTINUOUS_OR_NONINTEGER_CUE =
  /\b(?:minutes?|mins?|seconds|secs?|msec|ms\b|hours?|hrs?|days?|weeks?|months?|years?|yrs?|aged?\b|ages\b|ratio|ratios|proportion|percent(?:age)?|rate|rates|latency|duration|reaction\s+time|\bRT\b|mg\b|kg\b|cm\b|mm\b|nm\b|ml\b|mmol|μmol|µmol|umol|nmol|pmol|mol\b|molar(?:ity)?|μg|µg|ug\b|ng\b|pg\b|fg\b|μL|µL|uL\b|μm|µm|um\b|ppm|ppb|ppt|pH\b|kJ\b|kcal\b|eV\b|mV\b|mA\b|μA|µA|uA\b|ohm|kPa|MPa|GPa|kDa|Hz\b|BMI|GPA|IQs?\b|z[- ]?scores?|t[- ]?scores?|standardized|normali[sz]ed|weighted|adjusted|imputed|prorated|estimated\s+marginal|averaged?\s+(?:across|over)|mean\s+(?:item|rating|likert)|subscale\s+mean|per\s+(?:item|trial|minute|hour|day|second)|mid[- ]?point\s+cut[- ]?off|turns\s+prior\s+to\s+the\s+mid[- ]?point|half\s+of\s+the\s+turns|simulations?|null\s+maps?|permutations?|bootstrap(?:ped)?|concentration|absorbance|wavelength|wavenumber|temperature|capacitance|impedance)\b|[%°℃ÅΩ]|(?:\b(?:wt|at)\s*%|\b(?:m2|m²|cm3|cm³|Wh|W|F)\s*\/\s*k?g\b)/i;

const PRIOR_STUDY_OR_POWER_CUE =
  /\b(?:sample\s+size\s+(?:was\s+)?(?:calculat|estimat|determin)|power\s+(?:analysis|calculation)|a\s+priori\s+power|G\*?Power|et\s+al\.?)\b/i;

const DOC_WEIGHTING_OR_IMPUTATION_CUE =
  /\b(?:survey[- ]?weighted|inverse\s+probability\s+weight|multiple\s+imputation|prorated\s+scores?|item[- ]level\s+mean)\b/i;

function runDocumentScopedGrimAndGrimmer(
  text: string,
  alreadySeenKeys: Set<string>,
): GrimFinding[] {
  const findings: GrimFinding[] = [];
  if (DOC_WEIGHTING_OR_IMPUTATION_CUE.test(text)) return findings;

  const norm = text.replace(/[\u2009\u00a0\u202f]/g, " ");

  const inlineTripleRe =
    /\b(?:M|mean)\s*=\s*(\d+\.\d{2})(?!\s*(?:[%％]|[×xX*·]\s*10|[eE][+-]?\d))\s*[,;]\s*SD\s*=\s*(\d+\.\d{1,3})\s*[,;() ]{1,12}\bn\s*=\s*(\d{1,2})\b(?![.,]\d)/gi;
  for (const m of norm.matchAll(inlineTripleRe)) {
    const meanStr = m[1];
    const sdStr = m[2];
    const nStr = m[3];
    if (!meanStr || !sdStr || !nStr) continue;
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 120), Math.min(norm.length, idx + m[0].length + 60));
    if (!hasUnambiguousIntegerScaleCue(ctx) || CONTINUOUS_OR_NONINTEGER_CUE.test(ctx)) {
      continue;
    }
    const mean = Number(meanStr);
    const sd = Number(sdStr);
    const n = parseInt(nStr, 10);
    if (n < 2 || n > 99 || sd < 0) continue;
    const sdDec = sdStr.split(".")[1]?.length ?? 2;
    const grimRes = checkGrimSingle(mean, n, 2);
    if (grimRes.possible) {
      const grimmer = checkGrimmerMinSd(mean, sd, n, 2, sdDec);
      const exactGrimmer =
        grimmer.possible && n <= 40 && sdDec >= 2
          ? checkGrimmerExact(meanStr, sdStr, n, { allowTruncation: true, testPopulationSd: true })
          : { possible: true, feasibleSums: grimmer.feasibleSums };
      if (!grimmer.possible || !exactGrimmer.possible) {
        const key = `grimmer:${meanStr}:${sdStr}:${n}`;
        if (!alreadySeenKeys.has(key)) {
          alreadySeenKeys.add(key);
          findings.push({
            id: `grimmer-${findings.length + 1}`,
            rawMatch: m[0].trim(),
            mean,
            n,
            decimals: 2,
            nearestPossibleLow: grimmer.minSd,
            nearestPossibleHigh: grimmer.minSd,
            severity: "HIGH",
            explanation: !grimmer.possible
              ? `GRIMMER minimum-SD violation: for an integer-valued variable with n = ${n} and M = ${meanStr} (feasible integer sums L ∈ {${grimmer.feasibleSums.join(", ")}}), the smallest mathematically attainable sample SD is ${grimmer.minSd.toFixed(4)}, contradicting reported SD = ${sdStr}.`
              : `GRIMMER parity violation: for an integer-valued variable with n = ${n} and M = ${meanStr} (feasible integer sums T ∈ {${exactGrimmer.feasibleSums.join(", ")}}), no integer sum-of-squares Q ≡ T (mod 2) produces SD = ${sdStr} under either sample (n-1) or population (n) divisors.`,
          });
        }
      }
    }
  }

  const groupNs = new Map<string, Set<number>>();
  const addGroupN = (rawLabel: string, nVal: number) => {
    if (!Number.isInteger(nVal) || nVal < 2 || nVal > 99) return;
    const key = rawLabel.trim().toLowerCase();
    if (
      key.length < 2 ||
      /^(?:of|in|to|at|by|or|an|as|on|no|vs|df|sd|se|ci|ms|kg|mg|group|groups|sample|cohort|total|all|overall|combined|participants?|patients?|subjects?)$/i.test(
        key,
      )
    ) {
      return;
    }
    const set = groupNs.get(key) ?? new Set<number>();
    set.add(nVal);
    groupNs.set(key, set);
  };

  const pairedDeclRe =
    /\b(\d{1,2})\s+([A-Z][A-Za-z0-9-]{1,12})\s+and\s+(\d{1,2})\s+([A-Z][A-Za-z0-9-]{1,12})\s+(?:participants?|patients?|subjects?|individuals?|adults?|children|students?|controls?|volunteers?)\b/g;
  for (const m of norm.matchAll(pairedDeclRe)) {
    if (m[1] && m[2]) addGroupN(m[2], parseInt(m[1], 10));
    if (m[3] && m[4]) addGroupN(m[4], parseInt(m[3], 10));
  }

  const parenDeclRe =
    /\b([A-Za-z][A-Za-z0-9-]{1,14})\s*\(\s*[nN]\s*=\s*(\d{1,2})\s*\)/g;
  for (const m of norm.matchAll(parenDeclRe)) {
    if (m[1] && m[2]) addGroupN(m[1], parseInt(m[2], 10));
  }

  if (groupNs.size === 0) return findings;

  const sentences = norm.split(/(?<!\b(?:et\s+al|e\.g|i\.e|vs|fig|no|dr|st)\.)(?<=[.!?])\s+|\n+/i);
  const labeledMeanRe =
    /\b([A-Za-z][A-Za-z0-9-]{1,14})\s*:\s*M\s*=\s*(\d+\.\d{2})(?!\d)(?!\s*(?:[%％]|[×xX*·]\s*10|[eE][+-]?\d))(?:\s*,\s*SD\s*=\s*(\d+\.\d{1,3}))?/g;

  for (const sent of sentences) {
    if (sent.length < 20 || sent.length > 1500) continue;
    if (!hasUnambiguousIntegerScaleCue(sent)) continue;
    if (PRIOR_STUDY_OR_POWER_CUE.test(sent)) continue;

    const tDfMatches = [...sent.matchAll(/\bt\s*\(\s*(\d{1,3})\s*\)\s*=/g)].map((tm) =>
      parseInt(tm[1] ?? "0", 10),
    );

    const matches = [...sent.matchAll(labeledMeanRe)];
    if (matches.length === 0) continue;

    for (const lm of matches) {
      const grpLabel = lm[1];
      const meanStr = lm[2];
      const sdStr = lm[3];
      if (!grpLabel || !meanStr) continue;
      const grpKey = grpLabel.toLowerCase();
      const candNs = groupNs.get(grpKey);
      if (!candNs || candNs.size === 0) continue;

      const localStart = Math.max(0, (lm.index ?? 0) - 180);
      const localEnd = Math.min(sent.length, (lm.index ?? 0) + lm[0].length + 60);
      const localCtx = sent.slice(localStart, localEnd);
      if (CONTINUOUS_OR_NONINTEGER_CUE.test(localCtx)) continue;

      let nsToTest = [...candNs];
      if (tDfMatches.length > 0 && nsToTest.length > 1) {
        const pinned = nsToTest.filter((n) =>
          tDfMatches.some((df) => df === 2 * n - 2 || df === n - 1),
        );
        if (pinned.length > 0) nsToTest = pinned;
      }

      const mean = Number(meanStr);
      const grimResults = nsToTest.map((n) => ({ n, res: checkGrimSingle(mean, n, 2) }));
      const allImpossible = grimResults.every((g) => !g.res.possible);

      if (allImpossible && grimResults[0]) {
        const chosen = grimResults[0];
        const key = `doc-grim:${grpKey}:${meanStr}:${chosen.n}`;
        if (!alreadySeenKeys.has(key)) {
          alreadySeenKeys.add(key);
          findings.push({
            id: `grim-doc-${findings.length + 1}`,
            rawMatch: `${grpLabel}: M = ${meanStr} (declared n = ${chosen.n})`,
            mean,
            n: chosen.n,
            decimals: 2,
            nearestPossibleLow: chosen.res.low,
            nearestPossibleHigh: chosen.res.high,
            severity: "HIGH",
            explanation: `Document-scoped GRIM inconsistency: for integer-count/score variable in group ${grpLabel} (declared n = ${chosen.n}), reported M = ${meanStr} implies sum ${(mean * chosen.n).toFixed(2)}, which cannot be an integer (nearest possible means are ${chosen.res.low.toFixed(2)} and ${chosen.res.high.toFixed(2)}).`,
          });
        }
        continue;
      }

      if (sdStr) {
        const sd = Number(sdStr);
        const sdDec = sdStr.split(".")[1]?.length ?? 2;
        const feasibleNs = grimResults.filter((g) => g.res.possible).map((g) => g.n);
        if (feasibleNs.length > 0) {
          const grimmerChecks = feasibleNs.map((n) => ({
            n,
            g: checkGrimmerMinSd(mean, sd, n, 2, sdDec),
          }));
          if (grimmerChecks.every((x) => !x.g.possible) && grimmerChecks[0]) {
            const c = grimmerChecks[0];
            const key = `doc-grimmer:${grpKey}:${meanStr}:${sdStr}:${c.n}`;
            if (!alreadySeenKeys.has(key)) {
              alreadySeenKeys.add(key);
              findings.push({
                id: `grimmer-doc-${findings.length + 1}`,
                rawMatch: `${grpLabel}: M = ${meanStr}, SD = ${sdStr} (declared n = ${c.n})`,
                mean,
                n: c.n,
                decimals: 2,
                nearestPossibleLow: c.g.minSd,
                nearestPossibleHigh: c.g.minSd,
                severity: "HIGH",
                explanation: `Document-scoped GRIMMER minimum-SD violation: for integer-valued group ${grpLabel} (n = ${c.n}, M = ${meanStr}, feasible sums L ∈ {${c.g.feasibleSums.join(", ")}}), the minimum attainable sample SD is ${c.g.minSd.toFixed(4)}, contradicting reported SD = ${sdStr}.`,
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

export function runGrimScan(text: string): GrimFinding[] {
  const inline = runGrimSummary(text);
  const seenKeys = new Set(inline.findings.map((f) => `${f.mean.toFixed(2)}:${f.n}`));
  const docScoped = runDocumentScopedGrimAndGrimmer(text, seenKeys);
  return [...inline.findings, ...docScoped];
}
