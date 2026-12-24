import type { AdvancedFinding } from "./advanced";
import { pFromChi2, pFromZ } from "./statcheck";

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
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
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

export function computeRubinTotalVariance(
  withinVar: number,
  betweenVar: number,
  m: number,
): number {
  if (
    !Number.isFinite(withinVar) ||
    !Number.isFinite(betweenVar) ||
    !Number.isFinite(m) ||
    withinVar < 0 ||
    betweenVar < 0 ||
    m < 2
  ) {
    return Number.NaN;
  }
  return withinVar + (1 + 1 / m) * betweenVar;
}

export function computeRubinRiv(
  withinVar: number,
  betweenVar: number,
  m: number,
): number {
  if (
    !Number.isFinite(withinVar) ||
    !Number.isFinite(betweenVar) ||
    !Number.isFinite(m) ||
    withinVar <= 0 ||
    betweenVar < 0 ||
    m < 2
  ) {
    return Number.NaN;
  }
  return ((1 + 1 / m) * betweenVar) / withinVar;
}

export function computeRubinLambdaFromRiv(riv: number): number {
  if (!Number.isFinite(riv) || riv < 0) return Number.NaN;
  return riv / (1 + riv);
}

export function computeRubinFmiFiniteDf(riv: number, df: number): number {
  if (!Number.isFinite(riv) || !Number.isFinite(df) || riv < 0 || df <= 0) {
    return Number.NaN;
  }
  return (riv + 2 / (df + 3)) / (1 + riv);
}

export function computeRubinRelativeEfficiency(fmi: number, m: number): number {
  if (
    !Number.isFinite(fmi) ||
    !Number.isFinite(m) ||
    fmi < 0 ||
    fmi > 1 ||
    m < 1
  ) {
    return Number.NaN;
  }
  return 1 / (1 + fmi / m);
}

export function computeLittleMcarP(chi2: number, df: number): number {
  if (!Number.isFinite(chi2) || !Number.isFinite(df) || chi2 < 0 || df <= 0) {
    return Number.NaN;
  }
  if (chi2 === 0) return 1;
  if (df <= 2000) {
    return pFromChi2(chi2, df);
  }
  const h = 2 / (9 * df);
  const z = (Math.cbrt(chi2 / df) - (1 - h)) / Math.sqrt(h);
  if (!Number.isFinite(z)) return Number.NaN;
  if (z >= 0) return pFromZ(z) / 2;
  return 1 - pFromZ(-z) / 2;
}

interface ParsedTable {
  headerIdx: number;
  dataStartIdx: number;
  headers: string[];
  context: string;
  rows: Array<{ lineIdx: number; line: string; cells: string[] }>;
}

function extractTabTables(lines: string[]): ParsedTable[] {
  const tables: ParsedTable[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) {
      i++;
      continue;
    }
    const rawHdr1 = line.split("\t").map((c) => c.trim());
    const hdr1 = stripTrailingEmpty(rawHdr1);
    if (hdr1.length < 2) {
      i++;
      continue;
    }

    let combinedHeaders = rawHdr1;
    let dataStart = i + 1;
    const nextLine = lines[i + 1] ?? "";
    if (nextLine.includes("\t")) {
      const rawHdr2 = nextLine.split("\t").map((c) => c.trim());
      const nonEmpty2 = rawHdr2.filter(Boolean);
      const numeric2 = nonEmpty2.filter((c) => parseLeadingNum(c) !== null).length;
      const hasSubHdrCue =
        nonEmpty2.length >= 2 &&
        numeric2 === 0 &&
        /\b(?:between|within|total|low|high|lower|upper|fmi|riv|rvi|re|se|df|variance|efficiency|missing)\b/i.test(
          nonEmpty2.join(" "),
        );
      if (hasSubHdrCue) {
        const isBannerRow1 = hdr1.filter(Boolean).length <= 2 && nonEmpty2.length >= 4;
        if (isBannerRow1) {
          combinedHeaders = rawHdr2;
        } else {
          const maxLen = Math.max(rawHdr1.length, rawHdr2.length);
          const merged: string[] = [];
          let lastTop = "";
          for (let c = 0; c < maxLen; c++) {
            const top = rawHdr1[c] ?? "";
            const sub = rawHdr2[c] ?? "";
            if (top) lastTop = top;
            if (top && sub) {
              merged.push(`${top} ${sub}`);
            } else if (sub) {
              merged.push(lastTop && c > 0 ? `${lastTop} ${sub}` : sub);
            } else {
              merged.push(top);
            }
          }
          combinedHeaders = merged;
        }
        dataStart = i + 2;
      }
    }

    const rows: Array<{ lineIdx: number; line: string; cells: string[] }> = [];
    let r = dataStart;
    while (r < Math.min(lines.length, dataStart + 140)) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = rl.split("\t").map((c) => c.trim());
      const nonEmpty = cells.filter(Boolean);
      const numericCount = nonEmpty.filter((c) => parseLeadingNum(c) !== null).length;
      if (
        rows.length > 0 &&
        numericCount === 0 &&
        /^(?:parameter\s+estimates|variance\s+information|model\s+information|summary\s+statistics|data\s+summary)/i.test(
          nonEmpty[0] ?? "",
        )
      ) {
        break;
      }
      if (
        rows.length > 0 &&
        numericCount === 0 &&
        nonEmpty.length >= 2 &&
        Boolean(rawHdr1[0]) &&
        cells[0]?.toLowerCase() === rawHdr1[0]?.toLowerCase()
      ) {
        break;
      }
      if (
        rows.length > 0 &&
        nonEmpty.length >= 3 &&
        numericCount === 0 &&
        /\b(?:estimate|std\.?\s*err(?:or)?|confidence\s+limits|p[- ]?value|variance|between|within|total|fmi|riv|relative\s+efficiency|se|df)\b/i.test(
          nonEmpty.join(" "),
        )
      ) {
        break;
      }
      rows.push({
        lineIdx: r,
        line: rl,
        cells,
      });
      r++;
    }

    if (rows.length > 0) {
      const ctxLines: string[] = [];
      for (let k = i; k >= Math.max(0, i - 5); k--) {
        const cl = (lines[k] ?? "").trim();
        if (k < i && (!cl || (k < i - 1 && (lines[k] ?? "").includes("\t")))) break;
        ctxLines.unshift(cl);
      }
      const context = ctxLines.join(" ");
      tables.push({
        headerIdx: i,
        dataStartIdx: dataStart,
        headers: combinedHeaders,
        context,
        rows,
      });
    }
    i = Math.max(i + 1, r);
  }
  return tables;
}

const MI_CONTEXT_RE =
  /\b(?:multiple\s+imputation|imputations?|mianalyze|mi\s+estimate|rubin['’]?s?\s+rules?|fraction\s+(?:of\s+)?missing\s+info(?:rmation)?|relative\s+(?:increase\s+in\s+variance|variance\s+increase)|within[- ]?imputation|between[- ]?imputation|\bfmi\b|\briv\b|\brvi\b|blimp|\bmice\b)\b/i;

const NON_RUBIN_FMI_RE =
  /\b(?:fat\s+mass\s+index|free\s+fat\s+mass|ffmi|kg\/m|mindfulness|freiburg|energy\s+fmi|e-?fmi|e-?bfmi|bfmi|functional\s+mobility|family\s+mealtime|fetal\s+movement|food\s+market|foster)\b/i;

const NON_RUBIN_VAR_RE =
  /\b(?:sum\s+of\s+squares|mean\s+square|\banova\b|within[- ]?(?:group|person|subject|cluster|individual|level|class)|between[- ]?(?:group|person|subject|cluster|individual|level|class)|%\s+of\s+(?:total\s+)?variance|explained\s+variance|harman|eigenvalue|intraclass\s+correlation|\bicc\b)\b/i;

const NON_RUBIN_RE_TABLE_RE =
  /\b(?:gold\s+standard|naive|complete[- ]?case|\bcca\b|\bmse\b|\brmse\b|\bbias\b|\bese\b|\base\b|ps\s+adj|no\s+adj|d\/c|variance\s+ratio|ranked\s+set|hewma|data\s+envelopment|\bdea\b)\b/i;

const MONTE_CARLO_AVG_TABLE_RE =
  /\b(?:relative\s+bias|\brb\b|coverage(?:\s+rate)?|\bcr\b|average\s+(?:length|width)|\bal\b|\bbias\b|\brmse\b|\bmse\b|simulation\s+results?|monte\s+carlo)\b/i;

function extractTableImputationCount(context: string): number | null {
  const patterns = [
    /\(\s*(\d{1,4})\s+imputations?\s*\)/i,
    /\bnumber\s+of\s+imputations?\s*[:=\t ]+\s*(\d{1,4})\b/i,
    /\b[mM]\s*=\s*(\d{1,4})\s*(?:imputations?|imputed|datasets?|data\s+sets?)\b/,
    /\b(\d{1,4})\s+imputed\s+(?:data\s*sets?|datasets?)\b/i,
    /\bimputations?\s*\(\s*[mM]\s*=\s*(\d{1,4})\s*\)/i,
    /\b(?:mi|multiple\s+imputation)[^.;\n]{0,40}\(\s*[mM]\s*=\s*(\d{1,4})\s*\)/i,
  ];
  for (const re of patterns) {
    const m = context.match(re);
    if (m?.[1]) {
      const n = Number(m[1]);
      if (Number.isInteger(n) && n >= 2 && n <= 2000) return n;
    }
  }
  return null;
}

function isPercentColumn(
  header: string,
  rows: Array<{ cells: string[] }>,
  col: number,
): boolean {
  if (/%|percent/i.test(header)) return true;
  let pctTagged = 0;
  let gt1To100 = 0;
  let propVals = 0;
  for (const row of rows) {
    const n = parseLeadingNum(row.cells[col] ?? "");
    if (!n) continue;
    if (n.isPercent) pctTagged++;
    if (n.val > 1.005 && n.val <= 100) gt1To100++;
    else if (n.val > 0 && n.val <= 1) propVals++;
  }
  if (pctTagged > 0) return true;
  if (gt1To100 >= 2 && propVals === 0) return true;
  return false;
}

function isWithinVarHeader(h: string): boolean {
  return /^(?:variance\s+)?(?:within(?:[- ]?(?:imputation|imp\.?))?(?:\s+var(?:iance)?)?|v\s*_?\s*w|u\s*bar|ū)(?:\s*\([^)]*\))?(?:\s*[a-c*†‡])?$/i.test(
    h,
  );
}

function isBetweenVarHeader(h: string): boolean {
  return /^(?:variance\s+)?(?:between(?:[- ]?(?:imputation|imp\.?))?(?:\s+var(?:iance)?)?|v\s*_?\s*b)(?:\s*\([^)]*\))?(?:\s*[a-c*†‡])?$/i.test(
    h,
  );
}

function isTotalVarHeader(h: string): boolean {
  return /^(?:variance\s+)?(?:total(?:\s+(?:imputation\s+)?)?var(?:iance)?|variance\s+total|v\s*_?\s*t|total)(?:\s*\([^)]*\))?(?:\s*[a-c*†‡])?$/i.test(
    h,
  );
}

function isWithinSeHeader(h: string): boolean {
  return /^(?:within(?:[- ]?(?:imputation|imp\.?))?\s*(?:se|s\.e\.|std\.?\s*err(?:or)?|standard\s+error)|se\s*_?\s*within|se\s*_?\s*w)(?:\s*\([^)]*\))?$/i.test(
    h,
  );
}

function isBetweenSeHeader(h: string): boolean {
  return /^(?:between(?:[- ]?(?:imputation|imp\.?))?\s*(?:se|s\.e\.|std\.?\s*err(?:or)?|standard\s+error)|se\s*_?\s*between|se\s*_?\s*b)(?:\s*\([^)]*\))?$/i.test(
    h,
  );
}

function isTotalSeHeader(h: string): boolean {
  return /^(?:(?:total|pooled|combined|mi)\s*(?:se|s\.e\.|std\.?\s*err(?:or)?|standard\s+error)|se\s*_?\s*(?:total|t|pooled)|std\.?\s*err(?:or)?|standard\s+error|se)(?:\s*\([^)]*\))?$/i.test(
    h,
  );
}

function isRivHeader(h: string): boolean {
  return /^(?:relative\s+(?:increase\s+in\s+variance|variance\s+increase|increase\s+variance)|riv|rvi)(?:\s*\((?:riv|rvi|%)\))?(?:\s*[a-c*†‡])?$/i.test(
    h,
  );
}

function isFmiHeader(h: string): boolean {
  return /^(?:fraction\s+(?:of\s+)?missing\s+info(?:rmation)?\.?|fmi|fraction\s+missing\s+info\.?)(?:\s*\((?:fmi|λ|γ|%)\))?(?:\s*[a-c*†‡])?$/i.test(
    h,
  );
}

function isReHeader(h: string): boolean {
  return /^(?:relative\s+efficiency|re)(?:\s*\((?:re|%)\))?(?:\s*[a-c*†‡])?$/i.test(
    h,
  );
}

function isDfHeader(h: string): boolean {
  return /^(?:df|d\.f\.|degrees\s+of\s+freedom|ν|nu|mi\s*df)(?:\s*\([^)]*\))?$/i.test(
    h,
  );
}

function isMColHeader(h: string): boolean {
  return /^(?:m|imputations?|n\s*imp(?:utations?)?|#\s*imp(?:utations?)?)$/i.test(
    h,
  );
}

export function scanRubinVariance(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!MI_CONTEXT_RE.test(norm)) return findings;

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (const tbl of tables) {
    const hdrJoined = tbl.headers.join(" ");
    const fullCtx = `${tbl.context} ${hdrJoined}`;
    if (NON_RUBIN_VAR_RE.test(fullCtx)) continue;

    const wCol = tbl.headers.findIndex((h) => isWithinVarHeader(h));
    const bCol = tbl.headers.findIndex((h) => isBetweenVarHeader(h));
    const tCol = tbl.headers.findIndex((h) => isTotalVarHeader(h));
    const wSeCol = tbl.headers.findIndex((h) => isWithinSeHeader(h));
    const bSeCol = tbl.headers.findIndex((h) => isBetweenSeHeader(h));
    const tSeCol = tbl.headers.findIndex((h) => isTotalSeHeader(h));
    const mCol = tbl.headers.findIndex((h) => isMColHeader(h));
    const hasRubinCol = tbl.headers.some((h) => isRivHeader(h) || isFmiHeader(h) || isReHeader(h));

    const hasExplicitImpHdr =
      /within[- ]?imp|between[- ]?imp|v\s*_?\s*w|v\s*_?\s*b|v\s*_?\s*t/i.test(hdrJoined);
    const hasTableMiCue = MI_CONTEXT_RE.test(fullCtx) || hasRubinCol || hasExplicitImpHdr;
    if (!hasTableMiCue) continue;

    const tableM = extractTableImputationCount(tbl.context);

    if (wCol !== -1 && bCol !== -1 && tCol !== -1 && wCol !== bCol && bCol !== tCol && wCol !== tCol) {
      const hasVarWord = /variance|var\b|v\s*_?\s*[wbt]/i.test(fullCtx);
      const isGenericTotalOnly = /^total$/i.test(tbl.headers[tCol] ?? "") && !hasVarWord && !hasRubinCol;
      if (!isGenericTotalOnly) {
        for (const row of tbl.rows) {
          const rowLabel = row.cells[0] || row.cells[1] || `Row ${row.lineIdx - tbl.headerIdx}`;
          const w = parseLeadingNum(row.cells[wCol] ?? "");
          const b = parseLeadingNum(row.cells[bCol] ?? "");
          const t = parseLeadingNum(row.cells[tCol] ?? "");
          if (!w || !b || !t) continue;
          if (w.isPercent || b.isPercent || t.isPercent) continue;

          if (w.val < -1e-9 || b.val < -1e-9 || t.val < -1e-9) {
            const key = `rubin-neg-var:${rowLabel}:${w.raw}:${b.raw}:${t.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-rubin-var-${findings.length + 1}`,
                detector: "psych_rubin_variance",
                label: `Negative Rubin imputation variance (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `W = ${w.raw}, B = ${b.raw}, T = ${t.raw}`,
                computed: "W ≥ 0, B ≥ 0, T ≥ 0",
                explanation: `Under Rubin's rules, within-imputation (W), between-imputation (B), and total (T) variances must all be non-negative; reported W = ${w.raw}, B = ${b.raw}, T = ${t.raw}.`,
                assumption: "Applies to Rubin's rules variance decomposition tables in multiple imputation.",
              });
            }
            continue;
          }

          const rowMNum = mCol !== -1 ? parseLeadingNum(row.cells[mCol] ?? "") : null;
          const m =
            rowMNum && Number.isInteger(rowMNum.val) && rowMNum.val >= 2
              ? rowMNum.val
              : tableM;

          const wLo = Math.max(0, w.val - w.halfUlp);
          const wHi = w.val + w.halfUlp;
          const bLo = Math.max(0, b.val - b.halfUlp);
          const bHi = b.val + b.halfUlp;
          const tLo = Math.max(0, t.val - t.halfUlp);
          const tHi = t.val + t.halfUlp;
          const slack = Math.max(1e-6, 0.005 * Math.max(t.val, w.val + b.val));

          if (tHi < wLo - slack) {
            const key = `rubin-t-lt-w:${rowLabel}:${w.raw}:${b.raw}:${t.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-rubin-var-${findings.length + 1}`,
                detector: "psych_rubin_variance",
                label: `Rubin total variance T < within-imputation variance W (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `W = ${w.raw}, B = ${b.raw}, T = ${t.raw}`,
                computed: `T = W + (1 + 1/m)·B ≥ W = ${w.raw}`,
                explanation: `Under Rubin's rules, total variance T = W + (1 + 1/m)·B can never be smaller than within-imputation variance W (${w.raw}), contradicting printed T = ${t.raw}.`,
                assumption: "Applies to Rubin's rules variance decomposition tables on the same parameter scale.",
              });
            }
            continue;
          }

          const minPossibleT = wLo + bLo;
          const maxPossibleT = wHi + 1.5 * bHi;

          if (tHi < minPossibleT - slack || tLo > maxPossibleT + slack) {
            const key = `rubin-var-bounds:${rowLabel}:${w.raw}:${b.raw}:${t.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const exactStr =
                m !== null
                  ? `T = ${computeRubinTotalVariance(w.val, b.val, m).toFixed(Math.max(t.decimals, 4))} (for m = ${m})`
                  : `T ∈ [${(w.val + b.val).toFixed(Math.max(t.decimals, 4))}, ${(w.val + 1.5 * b.val).toFixed(Math.max(t.decimals, 4))}] for any m ≥ 2`;
              findings.push({
                id: `psych-rubin-var-${findings.length + 1}`,
                detector: "psych_rubin_variance",
                label: `Rubin total variance T impossible for any m ≥ 2 (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `W = ${w.raw}, B = ${b.raw}, T = ${t.raw}`,
                computed: exactStr,
                explanation: `By Rubin's rules, T = W + (1 + 1/m)·B must satisfy W + B ≤ T ≤ W + 1.5·B for every finite imputation count m ≥ 2. Printed T = ${t.raw} lies outside the feasible range [${minPossibleT.toFixed(Math.max(t.decimals, 4))}, ${maxPossibleT.toFixed(Math.max(t.decimals, 4))}].`,
                assumption: "Applies to multiple imputation variance tables with m ≥ 2 imputed datasets.",
              });
            }
            continue;
          }

          if (m !== null && b.val > 0) {
            const factor = 1 + 1 / m;
            const tExpLo = wLo + factor * bLo;
            const tExpHi = wHi + factor * bHi;
            const tExact = computeRubinTotalVariance(w.val, b.val, m);
            const relTol = Math.max(slack, 0.005 * tExact);
            if (tHi < tExpLo - relTol || tLo > tExpHi + relTol) {
              const key = `rubin-var-m:${rowLabel}:${w.raw}:${b.raw}:${t.raw}:${m}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-rubin-var-${findings.length + 1}`,
                  detector: "psych_rubin_variance",
                  label: `Rubin total variance T contradicts W, B, and m = ${m} (${rowLabel})`,
                  severity: Math.abs(t.val - tExact) > 0.05 * Math.max(tExact, 1e-6) ? "CRITICAL" : "HIGH",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `W = ${w.raw}, B = ${b.raw}, T = ${t.raw} (m = ${m})`,
                  computed: `T = W + (1 + 1/${m})·B = ${tExact.toFixed(Math.max(t.decimals, 4))}`,
                  explanation: `With m = ${m} imputations, Rubin's rules give T = ${w.raw} + (1 + 1/${m})·${b.raw} = ${tExact.toFixed(Math.max(t.decimals, 4))}, contradicting printed T = ${t.raw}.`,
                  assumption: "Applies when the table header/caption reports the exact number of imputations m used in Rubin's pooling.",
                });
              }
            }
          }

          if (tSeCol !== -1 && tSeCol !== tCol && tSeCol !== wCol && tSeCol !== bCol) {
            const se = parseLeadingNum(row.cells[tSeCol] ?? "");
            if (se && se.val >= 0 && t.val > 4 * t.halfUlp) {
              const seExpLo = Math.sqrt(tLo);
              const seExpHi = Math.sqrt(tHi);
              const seExact = Math.sqrt(t.val);
              const seSlack = Math.max(se.halfUlp, 0.005 * seExact, 1e-5);
              if (se.val + se.halfUlp < seExpLo - seSlack || se.val - se.halfUlp > seExpHi + seSlack) {
                const key = `rubin-se-sqrt-t:${rowLabel}:${t.raw}:${se.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `psych-rubin-var-${findings.length + 1}`,
                    detector: "psych_rubin_variance",
                    label: `Pooled SE contradicts √T (${rowLabel})`,
                    severity: "CRITICAL",
                    excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                    reported: `T = ${t.raw}, SE = ${se.raw}`,
                    computed: `SE_total = √T = ${seExact.toFixed(Math.max(se.decimals, 4))}`,
                    explanation: `Total pooled standard error satisfies SE_total = √T = √${t.raw} = ${seExact.toFixed(Math.max(se.decimals, 4))}, contradicting printed SE = ${se.raw}.`,
                    assumption: "Applies when Total Variance T and Standard Error SE refer to the same parameter on the same scale.",
                  });
                }
              }
            }
          }
        }
      }
    }

    if (wSeCol !== -1 && tSeCol !== -1 && wSeCol !== tSeCol) {
      for (const row of tbl.rows) {
        const rowLabel = row.cells[0] || row.cells[1] || `Row ${row.lineIdx - tbl.headerIdx}`;
        const seW = parseLeadingNum(row.cells[wSeCol] ?? "");
        const seT = parseLeadingNum(row.cells[tSeCol] ?? "");
        if (!seW || !seT || seW.val < 0 || seT.val < 0) continue;
        const slack = Math.max(1e-5, 0.005 * seW.val);
        if (seT.val + seT.halfUlp < seW.val - seW.halfUlp - slack) {
          const key = `rubin-se-w-gt-t:${rowLabel}:${seW.raw}:${seT.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-rubin-var-${findings.length + 1}`,
              detector: "psych_rubin_variance",
              label: `Pooled SE_total < SE_within (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `SE_within = ${seW.raw}, SE_total = ${seT.raw}`,
              computed: `SE_total = √(SE_within² + (1 + 1/m)·B) ≥ ${seW.raw}`,
              explanation: `Under Rubin's rules, total pooled standard error SE_total = √T must be at least as large as within-imputation standard error SE_within = √W (${seW.raw}), contradicting printed SE_total = ${seT.raw}.`,
              assumption: "Applies to Rubin's rules pooled standard errors on the same parameter.",
            });
          }
        } else if (bSeCol !== -1 && bSeCol !== wSeCol && bSeCol !== tSeCol) {
          const seB = parseLeadingNum(row.cells[bSeCol] ?? "");
          if (seB && seB.val >= 0) {
            const wLo = Math.max(0, seW.val - seW.halfUlp) ** 2;
            const wHi = (seW.val + seW.halfUlp) ** 2;
            const bLo = Math.max(0, seB.val - seB.halfUlp) ** 2;
            const bHi = (seB.val + seB.halfUlp) ** 2;
            const tLo = Math.max(0, seT.val - seT.halfUlp) ** 2;
            const tHi = (seT.val + seT.halfUlp) ** 2;
            const minSe = Math.sqrt(wLo + bLo);
            const maxSe = Math.sqrt(wHi + 1.5 * bHi);
            const seSlack = Math.max(1e-5, 0.01 * maxSe);
            if (Math.sqrt(tHi) < minSe - seSlack || Math.sqrt(tLo) > maxSe + seSlack) {
              const key = `rubin-se-decomp:${rowLabel}:${seW.raw}:${seB.raw}:${seT.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-rubin-var-${findings.length + 1}`,
                  detector: "psych_rubin_variance",
                  label: `Pooled SE_total impossible from SE_within and SE_between (${rowLabel})`,
                  severity: "HIGH",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `SE_within = ${seW.raw}, SE_between = ${seB.raw}, SE_total = ${seT.raw}`,
                  computed: `SE_total ∈ [${minSe.toFixed(4)}, ${maxSe.toFixed(4)}] for m ≥ 2`,
                  explanation: `From SE_within = ${seW.raw} and SE_between = ${seB.raw}, Rubin's rules require SE_total = √(SE_w² + (1 + 1/m)·SE_b²) ∈ [${minSe.toFixed(4)}, ${maxSe.toFixed(4)}] for any m ≥ 2, contradicting printed ${seT.raw}.`,
                  assumption: "Applies when SE_within, SE_between, and SE_total are reported on the same parameter.",
                });
              }
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanRubinRivFmi(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!MI_CONTEXT_RE.test(norm)) return findings;

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (const tbl of tables) {
    const hdrJoined = tbl.headers.join(" ");
    const fullCtx = `${tbl.context} ${hdrJoined}`;
    if (NON_RUBIN_FMI_RE.test(fullCtx)) continue;

    const fmiCol = tbl.headers.findIndex((h) => isFmiHeader(h));
    const rivCol = tbl.headers.findIndex((h) => isRivHeader(h));
    const dfCol = tbl.headers.findIndex((h) => isDfHeader(h));
    const wCol = tbl.headers.findIndex((h) => isWithinVarHeader(h));
    const tCol = tbl.headers.findIndex((h) => isTotalVarHeader(h));

    if (fmiCol === -1 && rivCol === -1) continue;

    const isExplicitFmiTable =
      (fmiCol !== -1 && /fraction\s+(?:of\s+)?missing/i.test(tbl.headers[fmiCol] ?? "")) ||
      (rivCol !== -1 && /relative\s+(?:increase|variance)/i.test(tbl.headers[rivCol] ?? "")) ||
      (fmiCol !== -1 && rivCol !== -1) ||
      (fmiCol !== -1 && MI_CONTEXT_RE.test(fullCtx));
    if (!isExplicitFmiTable) continue;

    const fmiIsPct = fmiCol !== -1 ? isPercentColumn(tbl.headers[fmiCol] ?? "", tbl.rows, fmiCol) : false;
    const rivIsPct = rivCol !== -1 ? /%|percent/i.test(tbl.headers[rivCol] ?? "") : false;

    for (const row of tbl.rows) {
      const rowLabel = row.cells[0] || row.cells[1] || `Row ${row.lineIdx - tbl.headerIdx}`;
      const fmiRaw = fmiCol !== -1 ? parseLeadingNum(row.cells[fmiCol] ?? "") : null;
      const rivRaw = rivCol !== -1 ? parseLeadingNum(row.cells[rivCol] ?? "") : null;
      const dfRaw = dfCol !== -1 ? parseLeadingNum(row.cells[dfCol] ?? "") : null;

      if (fmiRaw) {
        const isPct = fmiIsPct || fmiRaw.isPercent;
        const maxBound = isPct ? 100 : 1;
        const boundSlack = isPct ? 0.2 : 0.005;
        if (fmiRaw.val < -boundSlack || fmiRaw.val > maxBound + boundSlack) {
          const key = `fmi-bounds:${rowLabel}:${fmiRaw.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-rubin-fmi-${findings.length + 1}`,
              detector: "psych_rubin_riv_fmi",
              label: `Impossible Fraction of Missing Information (FMI) outside [0, ${isPct ? "100%" : "1"}] (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `FMI = ${fmiRaw.raw}${fmiRaw.isPercent ? "%" : ""}`,
              computed: isPct ? "FMI ∈ [0%, 100%]" : "FMI ∈ [0, 1]",
              explanation: `Rubin's Fraction of Missing Information (FMI) is a proportion bounded strictly within [0, 1] (or [0%, 100%]); reported FMI = ${fmiRaw.raw}${fmiRaw.isPercent ? "%" : ""} is mathematically impossible.`,
              assumption: "Applies to Rubin's Fraction of Missing Information (FMI / λ / γ) in multiple imputation.",
            });
          }
        }
      }

      if (rivRaw && rivRaw.val < -0.005) {
        const key = `riv-neg:${rowLabel}:${rivRaw.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-rubin-fmi-${findings.length + 1}`,
            detector: "psych_rubin_riv_fmi",
            label: `Negative Relative Increase in Variance (RIV) (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `RIV = ${rivRaw.raw}`,
            computed: "RIV = (1 + 1/m)·B / W ≥ 0",
            explanation: `Relative Increase in Variance (RIV = (1 + 1/m)·B / W) is a ratio of non-negative variances and cannot be negative; reported RIV = ${rivRaw.raw}.`,
            assumption: "Applies to Rubin's rules RIV / RVI in multiple imputation.",
          });
        }
      }

      if (fmiRaw && rivRaw && rivRaw.val >= 0 && !MONTE_CARLO_AVG_TABLE_RE.test(fullCtx)) {
        const fmiPct = fmiIsPct || fmiRaw.isPercent;
        const fScale = fmiPct ? 100 : 1;
        const f = fmiRaw.val / fScale;
        const hf = fmiRaw.halfUlp / fScale;
        const rScale = rivIsPct || rivRaw.isPercent ? 100 : 1;
        const r = rivRaw.val / rScale;
        const hr = rivRaw.halfUlp / rScale;

        if (f >= 0 && f <= 1) {
          const rLo = Math.max(0, r - hr);
          const rHi = r + hr;
          const lamLo = computeRubinLambdaFromRiv(rLo);
          const lamExact = computeRubinLambdaFromRiv(r);

          const hasValidDf = dfRaw !== null && dfRaw.val > 0 && dfRaw.val < 1e9;
          const dfLo = hasValidDf ? Math.max(0.5, dfRaw.val - dfRaw.halfUlp) : null;
          const gammaHi =
            dfLo !== null
              ? computeRubinFmiFiniteDf(rHi, dfLo)
              : (rHi + 2 / 3) / (1 + rHi);
          const gammaExact =
            hasValidDf && dfRaw ? computeRubinFmiFiniteDf(r, dfRaw.val) : Number.NaN;

          const tol = Math.max(0.012, hf + 0.005);
          const belowLambda = f + hf < lamLo - tol;
          const aboveGamma = f - hf > gammaHi + tol;

          if (belowLambda || aboveGamma) {
            const key = `riv-fmi:${rowLabel}:${rivRaw.raw}:${fmiRaw.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const compStr = hasValidDf && dfRaw
                ? `λ = RIV/(1+RIV) = ${lamExact.toFixed(4)}, finite-df γ(ν=${dfRaw.raw}) = ${gammaExact.toFixed(4)}`
                : `λ = RIV/(1+RIV) = ${lamExact.toFixed(4)} ≤ FMI < ${( (r + 2 / 3) / (1 + r) ).toFixed(4)}`;
              const why = belowLambda
                ? `Rubin's finite-df FMI γ = (RIV + 2/(ν+3))/(1+RIV) is always ≥ large-sample λ = RIV/(1+RIV) = ${lamExact.toFixed(4)}. Reported FMI = ${f.toFixed(4)} falls strictly below this lower bound.`
                : `From RIV = ${rivRaw.raw}${hasValidDf && dfRaw ? ` and df = ${dfRaw.raw}` : ""}, Rubin's FMI cannot exceed ${gammaHi.toFixed(4)}, contradicting reported FMI = ${f.toFixed(4)}.`;
              findings.push({
                id: `psych-rubin-fmi-${findings.length + 1}`,
                detector: "psych_rubin_riv_fmi",
                label: `Rubin FMI contradicts RIV (${rowLabel})`,
                severity:
                  Math.abs(f - (belowLambda ? lamLo : gammaHi)) > 0.05
                    ? "CRITICAL"
                    : "HIGH",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `RIV = ${rivRaw.raw}, FMI = ${fmiRaw.raw}${fmiRaw.isPercent ? "%" : ""}${hasValidDf && dfRaw ? `, df = ${dfRaw.raw}` : ""}`,
                computed: compStr,
                explanation: why,
                assumption: "Applies to Rubin's rules RIV and FMI (either large-sample λ or finite-df γ) for the same parameter.",
              });
            }
          }
        }
      }

      if (
        wCol !== -1 &&
        tCol !== -1 &&
        wCol !== tCol &&
        !NON_RUBIN_VAR_RE.test(fullCtx) &&
        (rivRaw !== null || fmiRaw !== null)
      ) {
        const w = parseLeadingNum(row.cells[wCol] ?? "");
        const t = parseLeadingNum(row.cells[tCol] ?? "");
        if (w && t && w.val > 4 * w.halfUlp && t.val > 4 * t.halfUlp && t.val >= w.val) {
          const wLo = Math.max(1e-12, w.val - w.halfUlp);
          const wHi = w.val + w.halfUlp;
          const tLo = Math.max(1e-12, t.val - t.halfUlp);
          const tHi = t.val + t.halfUlp;

          if (rivRaw && rivRaw.val >= 0) {
            const rScale = rivIsPct || rivRaw.isPercent ? 100 : 1;
            const r = rivRaw.val / rScale;
            const hr = rivRaw.halfUlp / rScale;
            const rivFromWtLo = Math.max(0, (tLo - wHi) / wHi);
            const rivFromWtHi = Math.max(0, (tHi - wLo) / wLo);
            const rivFromWtMid = (t.val - w.val) / w.val;
            const slack = Math.max(0.015, 0.02 * Math.max(rivFromWtMid, r));
            if (r + hr < rivFromWtLo - slack || r - hr > rivFromWtHi + slack) {
              const key = `wt-riv:${rowLabel}:${w.raw}:${t.raw}:${rivRaw.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-rubin-fmi-${findings.length + 1}`,
                  detector: "psych_rubin_riv_fmi",
                  label: `Rubin RIV contradicts (T − W)/W (${rowLabel})`,
                  severity: Math.abs(r - rivFromWtMid) > 0.08 ? "CRITICAL" : "HIGH",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `W = ${w.raw}, T = ${t.raw}, RIV = ${rivRaw.raw}`,
                  computed: `RIV = (T − W)/W = ${rivFromWtMid.toFixed(4)} (rounding band [${rivFromWtLo.toFixed(4)}, ${rivFromWtHi.toFixed(4)}])`,
                  explanation: `From Rubin's identity T = W + (1 + 1/m)·B, RIV = (T − W)/W = (${t.raw} − ${w.raw})/${w.raw} = ${rivFromWtMid.toFixed(4)} independently of m, contradicting reported RIV = ${rivRaw.raw}.`,
                  assumption: "Applies to Rubin's variance decomposition tables with Within (W), Total (T), and RIV.",
                });
              }
            }
          }

          if (fmiRaw && rivRaw === null) {
            const fmiPct = fmiIsPct || fmiRaw.isPercent;
            const fScale = fmiPct ? 100 : 1;
            const f = fmiRaw.val / fScale;
            const hf = fmiRaw.halfUlp / fScale;
            if (f >= 0 && f <= 1) {
              const lamLo = Math.max(0, (tLo - wHi) / tHi);
              const lamHi = Math.min(1, Math.max(0, (tHi - wLo) / tLo));
              const lamMid = (t.val - w.val) / t.val;
              const rivHi = Math.max(0, (tHi - wLo) / wLo);
              const hasValidDf = dfRaw !== null && dfRaw.val > 0 && dfRaw.val < 1e9;
              const dfLo = hasValidDf ? Math.max(0.5, dfRaw.val - dfRaw.halfUlp) : null;
              const gammaHi =
                dfLo !== null
                  ? computeRubinFmiFiniteDf(rivHi, dfLo)
                  : (rivHi + 2 / 3) / (1 + rivHi);
              const tol = Math.max(0.015, hf + 0.005);
              if (f + hf < lamLo - tol || f - hf > Math.max(lamHi, gammaHi) + tol) {
                const key = `wt-fmi:${rowLabel}:${w.raw}:${t.raw}:${fmiRaw.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `psych-rubin-fmi-${findings.length + 1}`,
                    detector: "psych_rubin_riv_fmi",
                    label: `Rubin FMI contradicts (T − W)/T (${rowLabel})`,
                    severity: "CRITICAL",
                    excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                    reported: `W = ${w.raw}, T = ${t.raw}, FMI = ${fmiRaw.raw}`,
                    computed: `λ = (T − W)/T = ${lamMid.toFixed(4)} ≤ FMI ≤ ${gammaHi.toFixed(4)}`,
                    explanation: `From Within variance W = ${w.raw} and Total variance T = ${t.raw}, large-sample FMI is λ = (T − W)/T = ${lamMid.toFixed(4)} (finite-df upper bound ${gammaHi.toFixed(4)}), contradicting reported FMI = ${fmiRaw.raw}.`,
                    assumption: "Applies to Rubin's variance decomposition tables with Within (W), Total (T), and FMI.",
                  });
                }
              }
            }
          }
        }
      }
    }
  }

  const proseFmiBoundRe =
    /\b(?:fraction\s+of\s+missing\s+information(?:\s*\(FMI\))?)\s*(?:=|was|of|:)\s*(-?\d+(?:\.\d+)?)\s*(%?)/gi;
  for (const m of norm.matchAll(proseFmiBoundRe)) {
    const rawNum = m[1];
    const pct = Boolean(m[2]);
    if (!rawNum) continue;
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 120), Math.min(norm.length, idx + m[0].length + 120));
    if (NON_RUBIN_FMI_RE.test(ctx)) continue;
    const n = parseNum(`${rawNum}${pct ? "%" : ""}`);
    if (!n) continue;
    const maxB = pct ? 100 : 1;
    const slack = pct ? 0.2 : 0.005;
    if (n.val < -slack || n.val > maxB + slack) {
      const key = `prose-fmi-bound:${rawNum}:${pct}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-rubin-fmi-${findings.length + 1}`,
          detector: "psych_rubin_riv_fmi",
          label: `Prose FMI outside [0, ${pct ? "100%" : "1"}]`,
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: `FMI = ${rawNum}${pct ? "%" : ""}`,
          computed: pct ? "FMI ∈ [0%, 100%]" : "FMI ∈ [0, 1]",
          explanation: `Rubin's Fraction of Missing Information must lie in [0, 1] (or [0%, 100%]), contradicting reported ${rawNum}${pct ? "%" : ""}.`,
          assumption: "Applies to Rubin's Fraction of Missing Information reported in multiple imputation.",
        });
      }
    }
  }

  const summaryQualRe =
    /\b(?:max(?:imum)?|min(?:imum)?|mean|average|median|range[ds]?|up\s+to|at\s+most|at\s+least|below|above|under|over|exceed(?:ed|ing)?|less\s+than|greater\s+than|highest|lowest|largest|smallest|across)\b|[<>≤≥–—]/i;

  const prosePairRe =
    /\b(?:fraction\s+of\s+missing\s+information(?:\s*\(FMI\))?|FMI)\s*(?:=|was|of|:)\s*(\.?\d+(?:\.\d+)?)\s*(%?)(?:[^.;\n]|\.(?=\d)){0,85}?\b(?:relative\s+(?:increase\s+in\s+variance|variance\s+increase)(?:\s*\((?:RIV|RVI)\))?|RIV|RVI)\s*(?:=|was|of|:)\s*(\.?\d+(?:\.\d+)?)\b|\b(?:relative\s+(?:increase\s+in\s+variance|variance\s+increase)(?:\s*\((?:RIV|RVI)\))?|RIV|RVI)\s*(?:=|was|of|:)\s*(\.?\d+(?:\.\d+)?)\b(?:[^.;\n]|\.(?=\d)){0,85}?\b(?:fraction\s+of\s+missing\s+information(?:\s*\(FMI\))?|FMI)\s*(?:=|was|of|:)\s*(\.?\d+(?:\.\d+)?)\s*(%?)/gi;

  for (const m of norm.matchAll(prosePairRe)) {
    const idx = m.index ?? 0;
    const preCtx = norm.slice(Math.max(0, idx - 60), Math.min(norm.length, idx + m[0].length + 40));
    if (NON_RUBIN_FMI_RE.test(preCtx) || summaryQualRe.test(preCtx)) continue;
    const fmiStr = m[1] ?? m[5];
    const fmiPct = Boolean(m[2] || m[6]);
    const rivStr = m[3] ?? m[4];
    if (!fmiStr || !rivStr) continue;
    const fmiN = parseNum(`${fmiStr}${fmiPct ? "%" : ""}`);
    const rivN = parseNum(rivStr);
    if (!fmiN || !rivN || rivN.val < 0) continue;
    const f = fmiPct ? fmiN.val / 100 : fmiN.val;
    const hf = fmiPct ? fmiN.halfUlp / 100 : fmiN.halfUlp;
    if (f < 0 || f > 1) continue;
    const rLo = Math.max(0, rivN.val - rivN.halfUlp);
    const rHi = rivN.val + rivN.halfUlp;
    const lamLo = computeRubinLambdaFromRiv(rLo);
    const gammaHi = (rHi + 2 / 3) / (1 + rHi);
    const tol = Math.max(0.015, hf + 0.005);
    if (f + hf < lamLo - tol || f - hf > gammaHi + tol) {
      const key = `prose-riv-fmi:${rivStr}:${fmiStr}`;
      if (!seen.has(key)) {
        seen.add(key);
        const lamMid = computeRubinLambdaFromRiv(rivN.val);
        findings.push({
          id: `psych-rubin-fmi-${findings.length + 1}`,
          detector: "psych_rubin_riv_fmi",
          label: "Prose Rubin FMI contradicts RIV",
          severity: "HIGH",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: `RIV = ${rivStr}, FMI = ${fmiStr}${fmiPct ? "%" : ""}`,
          computed: `λ = RIV/(1+RIV) = ${lamMid.toFixed(4)} ≤ FMI < ${((rivN.val + 2 / 3) / (1 + rivN.val)).toFixed(4)}`,
          explanation: `For a single parameter with RIV = ${rivStr}, Rubin's FMI must satisfy λ = RIV/(1+RIV) = ${lamMid.toFixed(4)} ≤ FMI < ${((rivN.val + 2 / 3) / (1 + rivN.val)).toFixed(4)}, contradicting reported FMI = ${fmiStr}${fmiPct ? "%" : ""}.`,
          assumption: "Applies when RIV and FMI describe the same pooled parameter estimate (not separate summary maxima/averages).",
        });
      }
    }
  }

  return findings;
}

export function scanRubinRe(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!MI_CONTEXT_RE.test(norm)) return findings;

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (const tbl of tables) {
    const hdrJoined = tbl.headers.join(" ");
    const fullCtx = `${tbl.context} ${hdrJoined}`;
    if (NON_RUBIN_RE_TABLE_RE.test(fullCtx) || NON_RUBIN_FMI_RE.test(fullCtx)) continue;

    const reCol = tbl.headers.findIndex((h) => isReHeader(h));
    const fmiCol = tbl.headers.findIndex((h) => isFmiHeader(h));
    const rivCol = tbl.headers.findIndex((h) => isRivHeader(h));
    const mCol = tbl.headers.findIndex((h) => isMColHeader(h));

    if (reCol === -1) continue;
    if (fmiCol === -1 && rivCol === -1) continue;

    const reIsPct = isPercentColumn(tbl.headers[reCol] ?? "", tbl.rows, reCol);
    const fmiIsPct = fmiCol !== -1 ? isPercentColumn(tbl.headers[fmiCol] ?? "", tbl.rows, fmiCol) : false;
    const tableM = extractTableImputationCount(tbl.context);

    for (const row of tbl.rows) {
      const rowLabel = row.cells[0] || row.cells[1] || `Row ${row.lineIdx - tbl.headerIdx}`;
      const reRaw = parseLeadingNum(row.cells[reCol] ?? "");
      if (!reRaw) continue;

      const isRePct = reIsPct || reRaw.isPercent;
      const reScale = isRePct ? 100 : 1;
      const reProp = reRaw.val / reScale;
      const hRe = reRaw.halfUlp / reScale;
      const boundSlack = isRePct ? 0.002 : 0.005;

      if (reProp <= 0 || reProp > 1 + boundSlack) {
        const key = `re-bounds:${rowLabel}:${reRaw.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-rubin-re-${findings.length + 1}`,
            detector: "psych_rubin_re",
            label: `Impossible Rubin Relative Efficiency outside (0, ${isRePct ? "100%" : "1"}] (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `RE = ${reRaw.raw}${reRaw.isPercent ? "%" : ""}`,
            computed: isRePct ? "RE = 100 / (1 + FMI/m) ∈ (0%, 100%]" : "RE = 1 / (1 + FMI/m) ∈ (0, 1]",
            explanation: `Rubin's multiple imputation relative efficiency RE = 1 / (1 + FMI/m) is strictly bounded in (0, 1] (or (0%, 100%]); reported RE = ${reRaw.raw}${reRaw.isPercent ? "%" : ""} is mathematically impossible.`,
            assumption: "Applies to Rubin's relative efficiency of m imputations relative to infinite imputations.",
          });
        }
        continue;
      }

      if (fmiCol === -1) continue;
      const fmiRaw = parseLeadingNum(row.cells[fmiCol] ?? "");
      if (!fmiRaw) continue;
      const fScale = fmiIsPct || fmiRaw.isPercent ? 100 : 1;
      const f = fmiRaw.val / fScale;
      const hf = fmiRaw.halfUlp / fScale;
      if (f < 0 || f > 1) continue;

      const fLo = Math.max(0, f - hf);
      const fHi = Math.min(1, f + hf);
      const reMinForM2 = computeRubinRelativeEfficiency(fHi, 2);

      if (reProp + hRe < reMinForM2 - 0.005) {
        const impliedM = f > 0 && reProp < 1 ? f / (1 / reProp - 1) : Number.NaN;
        const key = `re-below-m2:${rowLabel}:${fmiRaw.raw}:${reRaw.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-rubin-re-${findings.length + 1}`,
            detector: "psych_rubin_re",
            label: `Rubin RE too low for FMI at any m ≥ 2 (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `FMI = ${fmiRaw.raw}${fmiRaw.isPercent ? "%" : ""}, RE = ${reRaw.raw}${reRaw.isPercent ? "%" : ""}`,
            computed: `RE ≥ 1/(1 + FMI/2) = ${(reMinForM2 * reScale).toFixed(Math.max(reRaw.decimals, 3))}${isRePct ? "%" : ""} (implies m = ${Number.isFinite(impliedM) ? impliedM.toFixed(2) : "< 2"})`,
            explanation: `For FMI = ${fmiRaw.raw}${fmiRaw.isPercent ? "%" : ""}, Rubin's formula RE = 1/(1 + FMI/m) yields at least ${(reMinForM2 * reScale).toFixed(4)}${isRePct ? "%" : ""} even for m = 2 imputations, contradicting reported RE = ${reRaw.raw}${reRaw.isPercent ? "%" : ""} (which implies m ≈ ${Number.isFinite(impliedM) ? impliedM.toFixed(2) : "< 2"} < 2).`,
            assumption: "Applies to Rubin's relative efficiency RE = 1/(1 + FMI/m) with m ≥ 2 imputations.",
          });
        }
        continue;
      }

      const rowMNum = mCol !== -1 ? parseLeadingNum(row.cells[mCol] ?? "") : null;
      const m =
        rowMNum && Number.isInteger(rowMNum.val) && rowMNum.val >= 2
          ? rowMNum.val
          : tableM;

      if (m !== null) {
        const reExpLo = computeRubinRelativeEfficiency(fHi, m);
        const reExpHi = computeRubinRelativeEfficiency(fLo, m);
        const reExact = computeRubinRelativeEfficiency(f, m);
        const tol = Math.max(0.004, hRe + 0.001);
        if (reProp + hRe < reExpLo - tol || reProp - hRe > reExpHi + tol) {
          const key = `re-exact-m:${rowLabel}:${fmiRaw.raw}:${reRaw.raw}:${m}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-rubin-re-${findings.length + 1}`,
              detector: "psych_rubin_re",
              label: `Rubin RE contradicts FMI and m = ${m} (${rowLabel})`,
              severity: Math.abs(reProp - reExact) > 0.02 ? "CRITICAL" : "HIGH",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `FMI = ${fmiRaw.raw}${fmiRaw.isPercent ? "%" : ""}, RE = ${reRaw.raw}${reRaw.isPercent ? "%" : ""} (m = ${m})`,
              computed: `RE = 1/(1 + FMI/${m}) = ${(reExact * reScale).toFixed(Math.max(reRaw.decimals, 4))}${isRePct ? "%" : ""}`,
              explanation: `With m = ${m} imputations and FMI = ${fmiRaw.raw}${fmiRaw.isPercent ? "%" : ""}, Rubin's relative efficiency is 1/(1 + ${f.toFixed(4)}/${m}) = ${(reExact * reScale).toFixed(4)}${isRePct ? "%" : ""}, contradicting printed RE = ${reRaw.raw}${reRaw.isPercent ? "%" : ""}.`,
              assumption: "Applies when the table states the exact imputation count m used for Rubin's pooling.",
            });
          }
        }
      }
    }
  }

  const kvLineRe =
    /(?:relative\s+efficiency\s*(?:=|was|of|:)\s*(\.?\d+(?:\.\d+)?)\s*(%?)(?:[^\n]{0,120}?)(?:fraction\s+(?:of\s+)?missing\s+info(?:rmation)?|FMI)\s*(?:=|was|of|:)\s*(\.?\d+(?:\.\d+)?)\s*(%?)|(?:fraction\s+(?:of\s+)?missing\s+info(?:rmation)?|FMI)\s*(?:=|was|of|:)\s*(\.?\d+(?:\.\d+)?)\s*(%?)(?:[^\n]{0,120}?)relative\s+efficiency\s*(?:=|was|of|:)\s*(\.?\d+(?:\.\d+)?)\s*(%?))/gi;

  const summaryQualRe =
    /\b(?:max(?:imum)?|min(?:imum)?|mean|average|median|range[ds]?|up\s+to|at\s+most|at\s+least|below|above|under|over|exceed(?:ed|ing)?|less\s+than|greater\s+than|all\s+variables|across)\b|[<>≤≥]/i;

  for (const m of norm.matchAll(kvLineRe)) {
    const idx = m.index ?? 0;
    const clause = m[0];
    const lineStart = norm.lastIndexOf("\n", idx) + 1;
    const lineEndRaw = norm.indexOf("\n", idx + clause.length);
    const lineEnd = lineEndRaw === -1 ? norm.length : lineEndRaw;
    const sameLine = norm.slice(lineStart, lineEnd);
    const ctx = norm.slice(Math.max(0, idx - 80), Math.min(norm.length, idx + clause.length + 80));
    if (NON_RUBIN_RE_TABLE_RE.test(ctx) || NON_RUBIN_FMI_RE.test(ctx) || summaryQualRe.test(sameLine)) {
      continue;
    }
    const reStr = m[1] ?? m[7];
    const rePct = Boolean(m[2] || m[8]);
    const fmiStr = m[3] ?? m[5];
    const fmiPct = Boolean(m[4] || m[6]);
    if (!reStr || !fmiStr) continue;
    const reN = parseNum(`${reStr}${rePct ? "%" : ""}`);
    const fmiN = parseNum(`${fmiStr}${fmiPct ? "%" : ""}`);
    if (!reN || !fmiN) continue;
    const reScale = rePct || reN.val > 1.5 ? 100 : 1;
    const reProp = reN.val / reScale;
    const hRe = reN.halfUlp / reScale;
    const fScale = fmiPct ? 100 : 1;
    const f = fmiN.val / fScale;
    const hf = fmiN.halfUlp / fScale;
    if (f < 0 || f > 1) continue;

    if (reProp <= 0 || reProp > 1.005) {
      const key = `kv-re-bound:${reStr}:${fmiStr}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-rubin-re-${findings.length + 1}`,
          detector: "psych_rubin_re",
          label: `Impossible Rubin Relative Efficiency outside (0, ${rePct ? "100%" : "1"}]`,
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, clause.length),
          reported: `RE = ${reStr}${rePct ? "%" : ""}, FMI = ${fmiStr}${fmiPct ? "%" : ""}`,
          computed: rePct ? "RE ∈ (0%, 100%]" : "RE ∈ (0, 1]",
          explanation: `Rubin's relative efficiency RE = 1/(1 + FMI/m) must lie in (0, 1] (or (0%, 100%]), contradicting reported RE = ${reStr}${rePct ? "%" : ""}.`,
          assumption: "Applies to Rubin's relative efficiency for multiple imputation.",
        });
      }
      continue;
    }

    const fLo = Math.max(0, f - hf);
    const fHi = Math.min(1, f + hf);
    const reMinM2 = computeRubinRelativeEfficiency(fHi, 2);
    const localM = extractTableImputationCount(ctx);

    if (reProp + hRe < reMinM2 - 0.005) {
      const impliedM = f > 0 && reProp < 1 ? f / (1 / reProp - 1) : Number.NaN;
      const key = `kv-re-m2:${fmiStr}:${reStr}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-rubin-re-${findings.length + 1}`,
          detector: "psych_rubin_re",
          label: "Rubin RE mathematically impossible for FMI (implies m < 2)",
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, clause.length),
          reported: `FMI = ${fmiStr}${fmiPct ? "%" : ""}, RE = ${reStr}${rePct ? "%" : ""}`,
          computed: `RE ≥ 1/(1 + FMI/2) = ${(reMinM2 * reScale).toFixed(4)}${reScale === 100 ? "%" : ""} (implies m = ${Number.isFinite(impliedM) ? impliedM.toFixed(2) : "< 2"})`,
          explanation: `With FMI = ${fmiStr}${fmiPct ? "%" : ""}, Rubin's relative efficiency RE = 1/(1 + FMI/m) must be at least ${(reMinM2 * reScale).toFixed(4)}${reScale === 100 ? "%" : ""} for any m ≥ 2 imputations. Reported RE = ${reStr}${rePct ? "%" : ""} implies m = ${Number.isFinite(impliedM) ? impliedM.toFixed(2) : "< 2"} < 2.`,
          assumption: "Applies to Rubin's multiple imputation relative efficiency RE = 1/(1 + FMI/m).",
        });
      }
    } else if (localM !== null) {
      const reExpLo = computeRubinRelativeEfficiency(fHi, localM);
      const reExpHi = computeRubinRelativeEfficiency(fLo, localM);
      const reExact = computeRubinRelativeEfficiency(f, localM);
      const tol = Math.max(0.005, hRe + 0.001);
      if (reProp + hRe < reExpLo - tol || reProp - hRe > reExpHi + tol) {
        const key = `kv-re-m:${fmiStr}:${reStr}:${localM}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-rubin-re-${findings.length + 1}`,
            detector: "psych_rubin_re",
            label: `Rubin RE contradicts FMI and m = ${localM}`,
            severity: Math.abs(reProp - reExact) > 0.02 ? "CRITICAL" : "HIGH",
            excerpt: snippetAt(norm, idx, clause.length),
            reported: `FMI = ${fmiStr}${fmiPct ? "%" : ""}, RE = ${reStr}${rePct ? "%" : ""} (m = ${localM})`,
            computed: `RE = 1/(1 + FMI/${localM}) = ${(reExact * reScale).toFixed(4)}${reScale === 100 ? "%" : ""}`,
            explanation: `With m = ${localM} imputations and FMI = ${fmiStr}${fmiPct ? "%" : ""}, Rubin's formula yields RE = ${(reExact * reScale).toFixed(4)}${reScale === 100 ? "%" : ""}, contradicting reported RE = ${reStr}${rePct ? "%" : ""}.`,
            assumption: "Applies when FMI, RE, and imputation count m describe the same multiple imputation estimate.",
          });
        }
      }
    }
  }

  return findings;
}

function normalizePString(raw: string): { value: number; places: number } | null {
  const cleaned = raw.trim().replace(/^\.\s+/, "0.").replace(/^\./, "0.");
  const m = cleaned.match(/^(\d+(?:\.\d+)?)$/);
  if (!m?.[1]) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val < 0 || val > 1) return null;
  const dot = m[1].indexOf(".");
  const places = dot === -1 ? 0 : m[1].length - dot - 1;
  return { value: val, places };
}

function normalizePOp(raw: string): "=" | "<" | ">" | "<=" | ">=" {
  const c = raw.trim();
  if (c === "≤" || c === "<=") return "<=";
  if (c === "≥" || c === ">=") return ">=";
  if (c === "<") return "<";
  if (c === ">") return ">";
  return "=";
}

function evaluateLittleMcarStat(
  chi2Raw: string,
  dfRaw: string,
  opRaw: string,
  pRaw: string,
  excerpt: string,
  seen: Set<string>,
  findings: AdvancedFinding[],
  sourceLabel: string,
): void {
  const chi2Clean = chi2Raw.replace(/,/g, "").trim();
  const dfClean = dfRaw.replace(/,/g, "").trim();
  const chi2N = parseNum(chi2Clean);
  const dfN = parseNum(dfClean);
  const pParsed = normalizePString(pRaw);
  if (!chi2N || !dfN || !pParsed) return;
  if (chi2N.val < 0 || dfN.val < 1 || !Number.isInteger(dfN.val) || dfN.val > 1e7) return;

  const op = normalizePOp(opRaw);
  const repP = pParsed.value;
  const chi2Lo = Math.max(0, chi2N.val - chi2N.halfUlp);
  const chi2Hi = chi2N.val + chi2N.halfUlp;
  const compP = computeLittleMcarP(chi2N.val, dfN.val);
  const pMin = computeLittleMcarP(chi2Hi, dfN.val);
  const pMax = computeLittleMcarP(chi2Lo, dfN.val);
  if (!Number.isFinite(compP) || !Number.isFinite(pMin) || !Number.isFinite(pMax)) return;

  const pHalf = 0.5 * Math.pow(10, -pParsed.places);

  const claimedSig =
    op === "="
      ? repP + pHalf < 0.05
      : (op === "<" && repP <= 0.05) || (op === "<=" && repP < 0.05);
  const claimedNonSig =
    op === "="
      ? repP - pHalf >= 0.05
      : (op === ">" || op === ">=") && repP >= 0.05;
  const actualSig = pMax < 0.049;
  const actualNonSig = pMin >= 0.051;
  const isDecisionFlip =
    (claimedSig && actualNonSig) || (claimedNonSig && actualSig);

  let isMismatch = false;
  if (op === "=") {
    const gap = repP < pMin ? pMin - repP : repP > pMax ? repP - pMax : 0;
    if (isDecisionFlip && gap > pHalf + 0.002) {
      isMismatch = true;
    } else if (gap > Math.max(pHalf + 0.008, 0.015)) {
      isMismatch = true;
    }
  } else if (op === "<" || op === "<=") {
    if (pMin > repP + Math.max(0.005, repP * 0.1)) {
      isMismatch = true;
    }
  } else if (op === ">" || op === ">=") {
    if (pMax < repP - Math.max(0.005, (1 - repP) * 0.05)) {
      isMismatch = true;
    }
  }

  if (!isMismatch) return;

  const key = `little-mcar:${chi2Clean}:${dfClean}:${op}:${pRaw.trim()}`;
  if (seen.has(key)) return;
  seen.add(key);

  const compFormatted = compP < 0.0001 ? compP.toExponential(2) : compP.toFixed(4);
  const flipText = isDecisionFlip
    ? claimedNonSig
      ? " — α = 0.05 decision flip (reported non-significant / MCAR plausible, but χ² actually rejects MCAR)"
      : " — α = 0.05 decision flip (reported significant / MCAR rejected, but χ² actually does not reject MCAR)"
    : "";

  findings.push({
    id: `psych-little-mcar-${findings.length + 1}`,
    detector: "psych_little_mcar_replay",
    label: isDecisionFlip
      ? `Little's MCAR χ²(df) p-value decision flip (${sourceLabel})`
      : `Little's MCAR χ²(df) p-value mismatch (${sourceLabel})`,
    severity: isDecisionFlip || Math.abs(repP - compP) > 0.1 ? "CRITICAL" : "HIGH",
    excerpt: excerpt.replace(/\s+/g, " ").trim().slice(0, 220),
    reported: `χ²(${dfClean}) = ${chi2Clean}, p ${op} ${pRaw.trim()}`,
    computed: `p = ${compFormatted} (rounding band [${pMin < 0.0001 ? pMin.toExponential(2) : pMin.toFixed(4)}, ${pMax < 0.0001 ? pMax.toExponential(2) : pMax.toFixed(4)}])`,
    explanation: `Exact chi-square replay for Little's MCAR test χ²(${dfClean}) = ${chi2Clean} gives p = ${compFormatted}, contradicting reported p ${op} ${pRaw.trim()}${flipText}.`,
    assumption: "Applies to Little's (1988) chi-square MCAR test statistic χ²(df) and its upper-tail p-value.",
  });
}

const INTERVENING_NON_MCAR_RE =
  /\b(?:cfi|tli|rmsea|srmr|cfa|sem|goodness[- ]of[- ]fit|hosmer|hawkins|jamshidian|missmech|bartlett|kmo|sphericity|levene|shapiro|kruskal|friedman|mcnemar|cochran|mantel|anova|regression)\b/i;

export function scanLittleMcarReplay(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/little[’'ʻ`]?s?\s+(?:(?:test\s+(?:of|for)\s+)?mcar|missing\s+completely\s+at\s+random|chi[- ]?square)/i.test(norm)) {
    return findings;
  }

  const cueRe =
    /little[’'ʻ`]?s?\s+(?:(?:test\s+(?:of|for)\s+)?(?:missing\s+completely\s+at\s+random(?:\s*\(mcar\))?|mcar)|chi[- ]?square)/gi;

  const chiStatA =
    /(?:χ\s*²|χ\s*2|chi[- ]?square(?:d)?|X\s*²|X\s*2)(?!\s*\/\s*df)\s*[[(]\s*(?:df\s*=\s*)?(\d{1,3}(?:,\d{3})*|\d+)\s*[\])]\s*=\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*[,;]\s*[pP]\s*([=<>≤≥]|<=|>=)\s*(\.?\s*\d+(?:\.\d+)?|\.\s*\d+)/g;

  const chiStatB =
    /(?:χ\s*²|χ\s*2|chi[- ]?square(?:d)?|X\s*²|X\s*2)(?!\s*\/\s*df)\s*(?:=|of|:)\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*[,;]\s*(?:df|d\.f\.|degrees\s+of\s+freedom)\s*(?:=|of|:)\s*(\d{1,3}(?:,\d{3})*|\d+)\s*[,;]\s*[pP]\s*([=<>≤≥]|<=|>=)\s*(\.?\s*\d+(?:\.\d+)?|\.\s*\d+)/gi;

  const chiStatC =
    /(?:df|d\.f\.|degrees\s+of\s+freedom)\s*(?:=|of|:)\s*(\d{1,3}(?:,\d{3})*|\d+)\s*[,;]\s*(?:χ\s*²|χ\s*2|chi[- ]?square(?:d)?|X\s*²|X\s*2)(?!\s*\/\s*df)\s*(?:=|of|:)\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*[,;]\s*[pP]\s*([=<>≤≥]|<=|>=)\s*(\.?\s*\d+(?:\.\d+)?|\.\s*\d+)/gi;

  for (const cue of norm.matchAll(cueRe)) {
    const startIdx = cue.index ?? 0;
    const rawWin = norm.slice(startIdx, Math.min(norm.length, startIdx + 340));
    const firstSentenceEnd = rawWin.search(
      /(?<!\b(?:et\s+al|vs|e\.g|i\.e|Fig|Tab|No|df|p|Little))\.\s+[A-Z]/,
    );
    let win = rawWin;
    if (firstSentenceEnd > 20) {
      const afterFirst = rawWin.slice(firstSentenceEnd + 2);
      const secondSentenceEnd = afterFirst.search(
        /(?<!\b(?:et\s+al|vs|e\.g|i\.e|Fig|Tab|No|df|p|Little))\.\s+[A-Z]/,
      );
      const secondSentence =
        secondSentenceEnd > 0 ? afterFirst.slice(0, secondSentenceEnd + 1) : afterFirst;
      if (/\b(?:mcar|missing\s+(?:completely|values?|data))\b/i.test(secondSentence)) {
        win = rawWin.slice(0, firstSentenceEnd + 2 + secondSentence.length);
      } else {
        win = rawWin.slice(0, firstSentenceEnd + 1);
      }
    }

    for (const m of win.matchAll(chiStatA)) {
      const prefix = win.slice(0, m.index ?? 0);
      if (INTERVENING_NON_MCAR_RE.test(prefix)) continue;
      evaluateLittleMcarStat(
        m[2] ?? "",
        m[1] ?? "",
        m[3] ?? "=",
        m[4] ?? "",
        win.slice(0, Math.min(win.length, (m.index ?? 0) + m[0].length + 40)),
        seen,
        findings,
        "prose",
      );
    }

    for (const m of win.matchAll(chiStatB)) {
      const prefix = win.slice(0, m.index ?? 0);
      if (INTERVENING_NON_MCAR_RE.test(prefix)) continue;
      evaluateLittleMcarStat(
        m[1] ?? "",
        m[2] ?? "",
        m[3] ?? "=",
        m[4] ?? "",
        win.slice(0, Math.min(win.length, (m.index ?? 0) + m[0].length + 40)),
        seen,
        findings,
        "prose",
      );
    }

    for (const m of win.matchAll(chiStatC)) {
      const prefix = win.slice(0, m.index ?? 0);
      if (INTERVENING_NON_MCAR_RE.test(prefix)) continue;
      evaluateLittleMcarStat(
        m[2] ?? "",
        m[1] ?? "",
        m[3] ?? "=",
        m[4] ?? "",
        win.slice(0, Math.min(win.length, (m.index ?? 0) + m[0].length + 40)),
        seen,
        findings,
        "prose",
      );
    }
  }

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (const tbl of tables) {
    const tableHasMcarCue = /little[’'ʻ`]?s?\s*(?:test\s*(?:of|for)\s*)?mcar/i.test(
      `${tbl.context} ${tbl.headers.join(" ")}`,
    );
    const chiCol = tbl.headers.findIndex((h) =>
      /^(?:little[’'ʻ`]?s?\s*)?(?:χ\s*²|χ\s*2|chi[- ]?square(?:d)?|x\s*²|x\s*2)(?:\s*(?:stat(?:istic)?|val(?:ue)?))?(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const dfCol = tbl.headers.findIndex((h) => isDfHeader(h));
    const pCol = tbl.headers.findIndex((h) =>
      /^(?:p|p[- ]?val(?:ue)?|sig\.?|significance)(?:\s*\([^)]*\))?$/i.test(h),
    );
    if (chiCol === -1 || dfCol === -1 || pCol === -1) continue;

    for (const row of tbl.rows) {
      const rowLabel = row.cells[0] || row.cells[1] || `Row ${row.lineIdx - tbl.headerIdx}`;
      const rowHasMcar = /little[’'ʻ`]?s?.*mcar|\bmcar\b/i.test(row.line);
      if (!tableHasMcarCue && !rowHasMcar) continue;

      const chiCell = (row.cells[chiCol] ?? "").trim();
      const dfCell = (row.cells[dfCol] ?? "").trim();
      const pCell = (row.cells[pCol] ?? "").trim();
      const pM = pCell.match(/^([=<>≤≥]|<=|>=)?\s*(\.?\s*\d+(?:\.\d+)?|\.\s*\d+)$/);
      if (!pM?.[2]) continue;

      evaluateLittleMcarStat(
        chiCell,
        dfCell,
        pM[1] ?? "=",
        pM[2],
        row.line,
        seen,
        findings,
        rowLabel,
      );
    }
  }

  return findings;
}

export function scanPsychometricsWave12Enders(text: string): AdvancedFinding[] {
  if (!text || text.length < 16) return [];
  return [
    ...scanRubinVariance(text),
    ...scanRubinRivFmi(text),
    ...scanRubinRe(text),
    ...scanLittleMcarReplay(text),
  ];
}
