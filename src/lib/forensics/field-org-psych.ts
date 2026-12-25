import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

interface CiBounds {
  lo: NumVal;
  hi: NumVal;
}

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f\u2007]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-")
    .replace(/[\u2010\u2011]/g, "-");
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function parseNum(raw: string): NumVal | null {
  let trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/\u00b7/g, ".");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  trimmed = trimmed.replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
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
    .replace(/[−–—]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/\u00b7/g, ".")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡]+)?\s*[[(,;]/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function parseParenNum(raw: string): NumVal | null {
  const trimmed = raw.trim();
  const m = trimmed.match(/^\(\s*([+-]?[−–—-]?\s*(?:\d+(?:\.\d+)?|\.\d+))\s*(%?)\s*\)$/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function parseInlineParenNum(raw: string): NumVal | null {
  const m = raw.match(/\(\s*([+-]?[−–—-]?\s*(?:\d+(?:\.\d+)?|\.\d+))\s*\)/);
  if (!m?.[1]) return null;
  return parseNum(m[1]);
}

function parseCiCell(raw: string): CiBounds | null {
  const cleaned = raw
    .trim()
    .replace(/\u00b7/g, ".")
    .replace(/([−–—-])\s+(?=\d|\.\d)/g, "-");
  const m = cleaned.match(
    /[[(]?\s*([+-]?[−–—-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:,|;|\s+to\s+|\s*[–—]\s*|(?<=\d)\s*-\s*(?=-?\d|\.\d))\s*([+-]?[−–—-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[\])]?/,
  );
  if (!m?.[1] || !m[2]) return null;
  const lo = parseNum(m[1]);
  const hi = parseNum(m[2]);
  if (!lo || !hi) return null;
  return { lo, hi };
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 65);
  const end = Math.min(text.length, idx + len + 95);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function cleanHdr(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().toLowerCase();
}

function intervalGap(aLo: number, aHi: number, bLo: number, bHi: number): number {
  if (aHi < bLo) return bLo - aHi;
  if (bHi < aLo) return aLo - bHi;
  return 0;
}

export function computeRsaSurfaceParams(
  b1: number,
  b2: number,
  b3: number,
  b4: number,
  b5: number,
): { a1: number; a2: number; a3: number; a4: number; a5: number } {
  return {
    a1: b1 + b2,
    a2: b3 + b4 + b5,
    a3: b1 - b2,
    a4: b3 - b4 + b5,
    a5: b3 - b5,
  };
}

export function computeRescaledRwPct(rawRw: number, totalR2: number): number {
  if (!Number.isFinite(rawRw) || !Number.isFinite(totalR2) || totalR2 <= 0) {
    return Number.NaN;
  }
  return (100 * rawRw) / totalR2;
}

export function computeHunterSchmidtCv80(
  rho: number,
  sdRho: number,
  zQuantile = 1.28155,
): [number, number] {
  if (!Number.isFinite(rho) || !Number.isFinite(sdRho) || sdRho < 0) {
    return [Number.NaN, Number.NaN];
  }
  const half = zQuantile * sdRho;
  return [rho - half, rho + half];
}

export function computeRwgSingle(itemVar: number, nullVar: number): number {
  if (!Number.isFinite(itemVar) || !Number.isFinite(nullVar) || itemVar < 0 || nullVar <= 0) {
    return Number.NaN;
  }
  return 1 - itemVar / nullVar;
}

export function computeRwgMultiItem(j: number, meanItemVar: number, nullVar: number): number {
  if (
    !Number.isFinite(j) ||
    !Number.isFinite(meanItemVar) ||
    !Number.isFinite(nullVar) ||
    j < 1 ||
    meanItemVar < 0 ||
    nullVar <= 0
  ) {
    return Number.NaN;
  }
  const ratio = meanItemVar / nullVar;
  const num = j * (1 - ratio);
  const den = num + ratio;
  if (den <= 0) return Number.NaN;
  return num / den;
}

export function computeRwgSpearmanBrown(j: number, rwg1: number): number {
  if (!Number.isFinite(j) || !Number.isFinite(rwg1) || j < 1) return Number.NaN;
  const den = 1 + (j - 1) * rwg1;
  if (den <= 0) return Number.NaN;
  return (j * rwg1) / den;
}

export function computeProportionMediated(indirect: number, total: number): number {
  if (!Number.isFinite(indirect) || !Number.isFinite(total) || total === 0) {
    return Number.NaN;
  }
  return indirect / total;
}

export function computeSelectionRatio(selected: number, applied: number): number {
  if (
    !Number.isFinite(selected) ||
    !Number.isFinite(applied) ||
    applied <= 0 ||
    selected < 0
  ) {
    return Number.NaN;
  }
  return selected / applied;
}

export function computeAdverseImpactRatio(srFocal: number, srRef: number): number {
  if (
    !Number.isFinite(srFocal) ||
    !Number.isFinite(srRef) ||
    srFocal < 0 ||
    srRef <= 0
  ) {
    return Number.NaN;
  }
  return srFocal / srRef;
}

type RsaKey = "b1" | "b2" | "b3" | "b4" | "b5" | "a1" | "a2" | "a3" | "a4" | "a5";

function classifyRsaRowLabel(
  raw: string,
  hasSeenSquare: boolean,
): { key: RsaKey; explicit: boolean } | null {
  const s = raw.replace(/\s+/g, " ").trim();
  const low = s.toLowerCase();
  if (
    /^a\s*_?\s*1\b|\ba\s*_?\s*1\s*(?:=|\(|:|—|-)|\bslope\s*:\s*a\s*_?\s*1\b|\bslope\s+(?:along\s+)?(?:the\s+)?(?:line\s+of\s+)?(?:congruence|agreement|fit)\b/i.test(
      s,
    )
  ) {
    return { key: "a1", explicit: /\ba\s*_?\s*1\b/i.test(s) };
  }
  if (
    /^a\s*_?\s*2\b|\ba\s*_?\s*2\s*(?:=|\(|:|—|-)|\bcurvature\s*:\s*a\s*_?\s*2\b|\bcurvature\s+(?:along\s+)?(?:the\s+)?(?:line\s+of\s+)?(?:congruence|agreement|fit)\b/i.test(
      s,
    )
  ) {
    return { key: "a2", explicit: /\ba\s*_?\s*2\b/i.test(s) };
  }
  if (
    /^a\s*_?\s*3\b|\ba\s*_?\s*3\s*(?:=|\(|:|—|-)|\bslope\s*:\s*a\s*_?\s*3\b|\bslope\s+(?:along\s+)?(?:the\s+)?(?:line\s+of\s+)?(?:incongruence|disagreement|misfit)\b/i.test(
      s,
    )
  ) {
    return { key: "a3", explicit: /\ba\s*_?\s*3\b/i.test(s) };
  }
  if (
    /^a\s*_?\s*4\b|\ba\s*_?\s*4\s*(?:=|\(|:|—|-)|\bcurvature\s*:\s*a\s*_?\s*4\b|\bcurvature\s+(?:along\s+)?(?:the\s+)?(?:line\s+of\s+)?(?:incongruence|disagreement|misfit)\b/i.test(
      s,
    )
  ) {
    return { key: "a4", explicit: /\ba\s*_?\s*4\b/i.test(s) };
  }
  if (/^a\s*_?\s*5\b|\ba\s*_?\s*5\s*(?:=|\(|:|—|-)/i.test(s)) {
    return { key: "a5", explicit: true };
  }

  const hasInteractionToken =
    /[×*·]/.test(s) ||
    /\b(?:x\s*y|interaction)\b/i.test(low) ||
    /\(\s*x\s*[×x*]\s*y\s*\)/i.test(low);
  const hasSquareToken =
    /[²]|\^2\b|\bsquared\b|\b[a-z]{2,}\s+2(?:\s*\(se\))?$/i.test(low);

  if (hasInteractionToken) {
    return { key: "b4", explicit: /\bb\s*_?\s*4\b/i.test(s) };
  }
  if (hasSquareToken) {
    if (/\bb\s*_?\s*3\b|\bx\s*[²2]|\bx\^2/i.test(low)) {
      return { key: "b3", explicit: /\bb\s*_?\s*3\b/i.test(s) };
    }
    if (/\bb\s*_?\s*5\b|\by\s*[²2]|\by\^2/i.test(low)) {
      return { key: "b5", explicit: /\bb\s*_?\s*5\b/i.test(s) };
    }
    return { key: hasSeenSquare ? "b5" : "b3", explicit: false };
  }

  if (/\bb\s*_?\s*1\b|\(b1\)/i.test(s) && !/\bb\s*_?\s*[2-5]\b/i.test(s)) {
    return { key: "b1", explicit: true };
  }
  if (/\bb\s*_?\s*2\b|\(b2\)/i.test(s) && !/\bb\s*_?\s*[1345]\b/i.test(s)) {
    return { key: "b2", explicit: true };
  }
  if (/\bb\s*_?\s*3\b|\(b3\)/i.test(s) && !/\bb\s*_?\s*[1245]\b/i.test(s)) {
    return { key: "b3", explicit: true };
  }
  if (/\bb\s*_?\s*4\b|\(b4\)/i.test(s) && !/\bb\s*_?\s*[1235]\b/i.test(s)) {
    return { key: "b4", explicit: true };
  }
  if (/\bb\s*_?\s*5\b|\(b5\)/i.test(s) && !/\bb\s*_?\s*[1234]\b/i.test(s)) {
    return { key: "b5", explicit: true };
  }
  if (/^(?:x|\(?x\)?)$/i.test(low) || /\(\s*x\s*\)$/i.test(low)) {
    return { key: "b1", explicit: false };
  }
  if (/^(?:y|\(?y\)?)$/i.test(low) || /\(\s*y\s*\)$/i.test(low)) {
    return { key: "b2", explicit: false };
  }
  return null;
}

function detectSymbolicQuadraticMap(
  bodyLines: Array<{ line: string; cells: string[] }>,
): Map<number, RsaKey> {
  const out = new Map<number, RsaKey>();
  const singleLetterIdx: Array<{ idx: number; sym: string }> = [];
  for (let idx = 0; idx < bodyLines.length; idx++) {
    const lbl = (bodyLines[idx]?.cells[0] ?? "").trim();
    const m = lbl.match(/^([A-Za-z])$/);
    if (m?.[1]) singleLetterIdx.push({ idx, sym: m[1].toUpperCase() });
  }
  if (singleLetterIdx.length !== 2) return out;
  const first = singleLetterIdx[0];
  const second = singleLetterIdx[1];
  if (!first || !second) return out;
  const a = first.sym;
  const b = second.sym;
  let b3Idx = -1;
  let b4Idx = -1;
  let b5Idx = -1;
  for (let idx = 0; idx < bodyLines.length; idx++) {
    const lbl = (bodyLines[idx]?.cells[0] ?? "").replace(/\s+/g, "").toUpperCase();
    if (lbl === `${a}2` || lbl === `${a}²` || lbl === `${a}^2`) b3Idx = idx;
    else if (lbl === `${b}2` || lbl === `${b}²` || lbl === `${b}^2`) b5Idx = idx;
    else if (
      lbl === `${a}${b}` ||
      lbl === `${b}${a}` ||
      lbl === `${a}×${b}` ||
      lbl === `${a}*${b}`
    ) {
      b4Idx = idx;
    }
  }
  if (b3Idx !== -1 && b4Idx !== -1 && b5Idx !== -1) {
    out.set(first.idx, "b1");
    out.set(second.idx, "b2");
    out.set(b3Idx, "b3");
    out.set(b4Idx, "b4");
    out.set(b5Idx, "b5");
  }
  return out;
}

export function scanOrgRsaPolynomial(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  const hasRsaDocCue =
    /\b(?:response\s+surface|polynomial\s+regression|line\s+of\s+(?:congruence|incongruence)|edwards\s*(?:\(?\s*(?:1994|2001|2002|2007)|&|and))\b/i.test(
      norm,
    );
  if (!hasRsaDocCue) return findings;

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;

    const tblCtx = lines.slice(Math.max(0, i - 6), i + 2).join(" ");
    const prevHdr = i > 0 && (lines[i - 1] ?? "").includes("\t") ? lines[i - 1] ?? "" : "";
    const hasTableRsaCue =
      /\b(?:response\s+surface|polynomial|congruence|incongruence|surface\s+test|surface\s+param|a1|a2|a3|a4)\b/i.test(
        `${tblCtx} ${prevHdr}`,
      );

    const bodyLines: Array<{ line: string; cells: string[] }> = [];
    let endRow = i + 1;
    for (let r = i + 1; r < Math.min(lines.length, i + 90); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      if (/^table\s+\d/i.test(rl.trim())) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      bodyLines.push({ line: rl, cells });
      endRow = r;
    }
    if (bodyLines.length < 5) continue;

    const bodyText = bodyLines.map((b) => b.cells[0] ?? "").join(" ");
    if (
      !hasTableRsaCue &&
      !/\ba\s*_?\s*1\b.*\ba\s*_?\s*4\b|\bline\s+of\s+congruence\b/i.test(bodyText)
    ) {
      continue;
    }

    const cleanH = hdr.map(cleanHdr);
    const estCols: number[] = [];
    const seCols = new Map<number, number>();
    const tCols = new Map<number, number>();
    const ciCols = new Map<number, number>();

    const hasExplicitUnstd = cleanH.some((h) =>
      /^(?:b|unstd\.?\s*b|est(?:imate)?|coef(?:ficient)?|value|b\s*\(se\))$/i.test(h),
    );
    const nonEstColRe =
      /\b(?:se|s\.?e\.?|std\.?\s*err(?:or)?|robust\s*se|boot\s*se|t|t[- ]?val(?:ue)?|t[- ]?stat(?:istic)?|z|z[- ]?val(?:ue)?|p|p[- ]?val(?:ue)?|sig\.?|ci|95%\s*ci|90%\s*ci|lower|upper|ll|ul|llci|ulci|r2|r²|f|df|vif)\b/i;

    for (let c = 1; c < cleanH.length; c++) {
      const h = cleanH[c] ?? "";
      const isParenSeEst = /\(se\)/i.test(h) && !/^(?:robust\s*)?se\b/i.test(h);
      if (!isParenSeEst && nonEstColRe.test(h)) {
        continue;
      }
      if (
        hasExplicitUnstd &&
        /^(?:β|beta|std\.?\s*β|std\.?\s*est(?:imate)?|standardized)$/i.test(h)
      ) {
        continue;
      }
      estCols.push(c);
      if (
        c + 1 < cleanH.length &&
        /^(?:robust\s+)?(?:se|s\.?e\.?|std\.?\s*err(?:or)?)$/i.test(cleanH[c + 1] ?? "")
      ) {
        seCols.set(c, c + 1);
      }
      for (let k = c + 1; k <= Math.min(cleanH.length - 1, c + 3); k++) {
        const hk = cleanH[k] ?? "";
        if (
          !tCols.has(c) &&
          /^(?:t|t[- ]?val(?:ue)?|t[- ]?stat(?:istic)?|z|z[- ]?val(?:ue)?)$/i.test(hk)
        ) {
          tCols.set(c, k);
        }
        if (!ciCols.has(c) && /^(?:95%\s*ci|ci)$/.test(hk)) {
          ciCols.set(c, k);
        }
      }
    }

    if (estCols.length === 0) continue;

    const symMap = detectSymbolicQuadraticMap(bodyLines);
    const prevCells = prevHdr ? stripTrailingEmpty(prevHdr.split("\t").map((c) => c.trim())) : [];

    for (const col of estCols) {
      const params = new Map<
        RsaKey,
        {
          val: NumVal;
          explicit: boolean;
          se: NumVal | null;
          t: NumVal | null;
          ci: CiBounds | null;
          line: string;
          label: string;
        }
      >();
      let duplicateHit = false;
      let hasSeenSquare = false;

      for (let rIdx = 0; rIdx < bodyLines.length; rIdx++) {
        const bRow = bodyLines[rIdx];
        if (!bRow) continue;
        const lbl = bRow.cells[0] ?? "";
        const symKey = symMap.get(rIdx);
        const cls = symKey
          ? { key: symKey, explicit: false }
          : classifyRsaRowLabel(lbl, hasSeenSquare);
        if (!cls) continue;
        if (cls.key === "b3") hasSeenSquare = true;
        const cellRaw = bRow.cells[col] ?? "";
        const num = parseLeadingNum(cellRaw);
        if (!num) continue;
        if (params.has(cls.key)) {
          duplicateHit = true;
          break;
        }
        const seColIdx = seCols.get(col);
        const tColIdx = tCols.get(col);
        const ciColIdx = ciCols.get(col);
        const seVal =
          seColIdx !== undefined
            ? parseNum(bRow.cells[seColIdx] ?? "") ?? parseParenNum(bRow.cells[seColIdx] ?? "")
            : parseInlineParenNum(cellRaw);
        const tVal = tColIdx !== undefined ? parseNum(bRow.cells[tColIdx] ?? "") : null;
        const ciVal = ciColIdx !== undefined ? parseCiCell(bRow.cells[ciColIdx] ?? "") : null;
        params.set(cls.key, {
          val: num,
          explicit: cls.explicit,
          se: seVal,
          t: tVal,
          ci: ciVal,
          line: bRow.line,
          label: lbl,
        });
      }

      if (duplicateHit) continue;
      const b1 = params.get("b1");
      const b2 = params.get("b2");
      const b3 = params.get("b3");
      const b4 = params.get("b4");
      const b5 = params.get("b5");
      const a1 = params.get("a1");
      const a2 = params.get("a2");
      const a3 = params.get("a3");
      const a4 = params.get("a4");
      const a5 = params.get("a5");

      const colName =
        (hdr[col] && !/^(?:b|β|beta|est(?:imate)?)$/i.test(hdr[col] ?? "")
          ? hdr[col]
          : prevCells[col] || hdr[col]) || `Col ${col}`;

      if (b1 && b2 && b3 && b4 && b5 && (a1 || a2 || a3 || a4)) {
        const exp = computeRsaSurfaceParams(
          b1.val.val,
          b2.val.val,
          b3.val.val,
          b4.val.val,
          b5.val.val,
        );
        const isSwappedXY =
          !b1.explicit &&
          !b2.explicit &&
          a3 !== undefined &&
          Math.abs(a3.val.val - (b2.val.val - b1.val.val)) <
            Math.abs(a3.val.val - (b1.val.val - b2.val.val)) - 0.03;

        const checkLinearCombo = (
          aKey: "a1" | "a2" | "a3" | "a4" | "a5",
          aEntry: NonNullable<typeof a1> | undefined,
          formulaText: string,
          expected: number,
          parts: NumVal[],
          altExpected?: number,
        ) => {
          if (!aEntry) return;
          const sumHalf = parts.reduce((acc, p) => acc + p.halfUlp, 0);
          const repLo = aEntry.val.val - aEntry.val.halfUlp;
          const repHi = aEntry.val.val + aEntry.val.halfUlp;
          const expLo = expected - sumHalf;
          const expHi = expected + sumHalf;
          let gap = intervalGap(repLo, repHi, expLo, expHi);
          if (altExpected !== undefined) {
            const altGap = intervalGap(repLo, repHi, altExpected - sumHalf, altExpected + sumHalf);
            if (altGap < gap) gap = altGap;
          }
          const scale = Math.max(Math.abs(expected), Math.abs(aEntry.val.val), 0.1);
          const tol = Math.max(0.025, 0.03 * scale);
          if (gap > tol) {
            const key = `rsa:${colName}:${aKey}:${aEntry.val.raw}:${expected.toFixed(4)}`;
            if (!seen.has(key)) {
              seen.add(key);
              const dp = Math.max(aEntry.val.decimals, ...parts.map((p) => p.decimals), 2);
              findings.push({
                id: `org-rsa-${findings.length + 1}`,
                detector: "org_rsa_polynomial",
                label: `RSA surface parameter ${aKey} contradicts polynomial coefficients (${colName})`,
                severity: gap > 0.08 ? "CRITICAL" : "HIGH",
                excerpt: `${aEntry.line.replace(/\s+/g, " ").trim().slice(0, 140)} | b=[${b1.val.raw}, ${b2.val.raw}, ${b3.val.raw}, ${b4.val.raw}, ${b5.val.raw}]`,
                reported: `${aKey} = ${aEntry.val.raw}`,
                computed: `${formulaText} = ${expected.toFixed(dp)} (interval [${expLo.toFixed(dp)}, ${expHi.toFixed(dp)}])`,
                explanation: `Under Edwards (2002) polynomial regression and response surface analysis, ${formulaText} = ${expected.toFixed(dp)}, contradicting reported ${aKey} = ${aEntry.val.raw} (gap ${gap.toFixed(dp)} beyond half-ULP rounding).`,
                assumption:
                  "Applies when surface parameters a1–a5 are derived from the co-reported unstandardized quadratic polynomial regression coefficients (b1–b5) in the same model.",
              });
            }
          }
        };

        checkLinearCombo("a1", a1, "a1 = b1 + b2", exp.a1, [b1.val, b2.val]);
        checkLinearCombo("a2", a2, "a2 = b3 + b4 + b5", exp.a2, [b3.val, b4.val, b5.val]);
        checkLinearCombo(
          "a3",
          a3,
          "a3 = b1 − b2",
          exp.a3,
          [b1.val, b2.val],
          isSwappedXY ? b2.val.val - b1.val.val : undefined,
        );
        checkLinearCombo("a4", a4, "a4 = b3 − b4 + b5", exp.a4, [b3.val, b4.val, b5.val]);
        checkLinearCombo(
          "a5",
          a5,
          "a5 = b3 − b5",
          exp.a5,
          [b3.val, b5.val],
          isSwappedXY ? b5.val.val - b3.val.val : undefined,
        );
      }

      for (const aKey of ["a1", "a2", "a3", "a4", "a5"] as const) {
        const entry = params.get(aKey);
        if (!entry) continue;
        if (entry.se && entry.t && entry.se.val > 0.0005 && Math.abs(entry.val.val) >= 0.01) {
          const seLo = Math.max(1e-6, entry.se.val - entry.se.halfUlp);
          const seHi = entry.se.val + entry.se.halfUlp;
          const aLo = entry.val.val - entry.val.halfUlp;
          const aHi = entry.val.val + entry.val.halfUlp;
          const ratios = [aLo / seLo, aLo / seHi, aHi / seLo, aHi / seHi];
          const tLo = Math.min(...ratios);
          const tHi = Math.max(...ratios);
          const repLo = entry.t.val - entry.t.halfUlp;
          const repHi = entry.t.val + entry.t.halfUlp;
          const gap = intervalGap(repLo, repHi, tLo, tHi);
          const absGap = intervalGap(
            Math.abs(entry.t.val) - entry.t.halfUlp,
            Math.abs(entry.t.val) + entry.t.halfUlp,
            Math.min(Math.abs(tLo), Math.abs(tHi)),
            Math.max(Math.abs(tLo), Math.abs(tHi)),
          );
          const tMid = entry.val.val / entry.se.val;
          if (
            absGap > Math.max(0.25, 0.08 * Math.abs(tMid)) &&
            gap > Math.max(0.25, 0.08 * Math.abs(tMid))
          ) {
            const key = `rsa-t:${colName}:${aKey}:${entry.val.raw}:${entry.se.raw}:${entry.t.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `org-rsa-t-${findings.length + 1}`,
                detector: "org_rsa_polynomial",
                label: `RSA ${aKey} t-statistic contradicts a/SE (${colName})`,
                severity: absGap > 1.0 ? "CRITICAL" : "HIGH",
                excerpt: entry.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${aKey} = ${entry.val.raw}, SE = ${entry.se.raw}, t = ${entry.t.raw}`,
                computed: `t = ${aKey} / SE = ${tMid.toFixed(2)} (interval [${tLo.toFixed(2)}, ${tHi.toFixed(2)}])`,
                explanation: `From surface parameter ${aKey} = ${entry.val.raw} and SE = ${entry.se.raw}, exact t = ${tMid.toFixed(2)}, contradicting reported t = ${entry.t.raw}.`,
                assumption: "Applies to Wald/OLS response surface t = a_k / SE(a_k) on the same estimate.",
              });
            }
          }
        }
        if (entry.ci) {
          const { lo, hi } = entry.ci;
          const est = entry.val;
          if (lo.val - lo.halfUlp > hi.val + hi.halfUlp + 0.01) {
            const key = `rsa-ci-inv:${colName}:${aKey}:${lo.raw}:${hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `org-rsa-ci-${findings.length + 1}`,
                detector: "org_rsa_polynomial",
                label: `Inverted RSA 95% CI for ${aKey} (${colName})`,
                severity: "CRITICAL",
                excerpt: entry.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${aKey} = ${est.raw}, 95% CI [${lo.raw}, ${hi.raw}]`,
                computed: "CI lower bound must be ≤ upper bound",
                explanation: `Reported RSA 95% CI [${lo.raw}, ${hi.raw}] has lower bound strictly greater than upper bound.`,
                assumption: "Applies to ordered confidence intervals [L, U].",
              });
            }
          } else if (
            est.val + est.halfUlp < lo.val - lo.halfUlp - 0.015 ||
            est.val - est.halfUlp > hi.val + hi.halfUlp + 0.015
          ) {
            const key = `rsa-ci-out:${colName}:${aKey}:${est.raw}:${lo.raw}:${hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `org-rsa-ci-${findings.length + 1}`,
                detector: "org_rsa_polynomial",
                label: `RSA ${aKey} lies outside its own 95% CI (${colName})`,
                severity: "CRITICAL",
                excerpt: entry.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${aKey} = ${est.raw}, 95% CI [${lo.raw}, ${hi.raw}]`,
                computed: `${aKey} must satisfy ${lo.raw} ≤ ${aKey} ≤ ${hi.raw}`,
                explanation: `Reported RSA parameter ${aKey} = ${est.raw} falls strictly outside its own confidence interval [${lo.raw}, ${hi.raw}].`,
                assumption: "Applies to any confidence interval (Wald, bootstrap, or Monte Carlo) bracketing the reported point estimate.",
              });
            }
          }
        }
      }
    }

    i = Math.max(i, endRow);
  }

  return findings;
}

interface RwaRow {
  label: string;
  rawRw: NumVal | null;
  pctRw: NumVal | null;
  ci: CiBounds | null;
  line: string;
}

interface RwaPanel {
  name: string;
  reportedR2: NumVal | null;
  reportedPctTotal: NumVal | null;
  subtotals: Array<{
    label: string;
    rawRw: NumVal | null;
    pctRw: NumVal | null;
    precedingCount: number;
    line: string;
  }>;
  rows: RwaRow[];
}

export function scanOrgRelativeWeights(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  const hasRwaDocCue =
    /\b(?:relative\s+weights?|relative\s+importance|rescaled\s+(?:relative\s+)?weight|dominance\s+analysis|general\s+dominance|tonidandel|lebreton|budescu|azen)\b/i.test(
      norm,
    );
  if (!hasRwaDocCue) return findings;

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;
    const cleanH = hdr.map(cleanHdr);

    const rawRwCol = cleanH.findIndex((h) =>
      /^(?:raw\s*(?:rw|relative\s*weights?)|rw|raw\s*weights?|general\s+dominance(?:\s+weights?)?|gen\.?\s*dom\.?|dominance\s+weights?|relative\s+weights?(?:\s*\(rw\))?)$/i.test(
        h,
      ),
    );
    const pctRwCol = cleanH.findIndex((h) =>
      /^(?:rescaled\s*(?:%?\s*rw|relative\s*weights?|weights?)?(?:\s*\(%?\))?|%\s*(?:of\s*)?(?:r2|r²|rw|variance|explained)|rs-?rw(?:\s*\(%?\))?|relative\s*%(?:\s*r2)?|standardized\s+dominance(?:\s*\(%?\))?|%\s*dominance|rescaled\s*(?:\(%?\))?)$/i.test(
        h,
      ),
    );
    const ciCol = cleanH.findIndex((h) =>
      /^(?:95%\s*ci|ci|raw\s*rw\s*95%\s*ci|rw\s*95%\s*ci|\[?rw\s*ci\]?|boot\w*\s*95%\s*ci)$/i.test(h),
    );

    if (rawRwCol === -1 && pctRwCol === -1) continue;

    const tblCtx = lines.slice(Math.max(0, i - 6), i + 2).join(" ");
    const hasTableCue =
      /\b(?:relative\s+weights?|rescaled|dominance\s+analysis|general\s+dominance|rs-?rw|tonidandel|r\s*[2²]|variance\s+explained)\b/i.test(
        tblCtx,
      );
    if (!hasTableCue && rawRwCol === -1) continue;
    if (
      /\b(?:top\s+\d+|selected\s+predictors|subset\s+of|significant\s+predictors\s+only|omitted)\b/i.test(
        tblCtx,
      )
    ) {
      continue;
    }

    const extractR2FromStr = (s: string): NumVal | null => {
      const m = s.match(/\b(?:full\s+|total\s+|model\s+)?R\s*(?:²|2|\^2)\s*=\s*(0?\.\d+)\b/i);
      if (!m?.[1]) return null;
      const p = parseNum(m[1]);
      return p && p.val > 0 && p.val <= 1 ? p : null;
    };

    const panels: RwaPanel[] = [];
    let current: RwaPanel = {
      name: `Table ${i}`,
      reportedR2: extractR2FromStr(lines.slice(Math.max(0, i - 2), i + 1).join(" ")),
      reportedPctTotal: null,
      subtotals: [],
      rows: [],
    };
    let panelLabels = new Set<string>();
    let endRow = i + 1;

    const flushPanel = (nextName: string, nextR2: NumVal | null) => {
      if (current.rows.length > 0) panels.push(current);
      current = {
        name: nextName,
        reportedR2: nextR2,
        reportedPctTotal: null,
        subtotals: [],
        rows: [],
      };
      panelLabels = new Set<string>();
    };

    for (let r = i + 1; r < Math.min(lines.length, i + 90); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      if (/^table\s+\d/i.test(rl.trim())) break;
      endRow = r;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const lbl = cells[0] ?? "";
      const lblNorm = lbl.replace(/\s+/g, " ").trim();
      const lblLow = lblNorm.toLowerCase();

      if (/\bet\s+al\.?\b/i.test(lblNorm)) {
        current.rows = [];
        break;
      }

      const rowR2 = extractR2FromStr(lblNorm);
      const isSectionBanner =
        /^(?:criterion|outcome|dependent\s+variable|model\s+\d|panel\s+[a-z]|sample\s+\d|dv\s*:)/i.test(
          lblNorm,
        ) ||
        (rowR2 !== null &&
          (rawRwCol === -1 || parseLeadingNum(cells[rawRwCol] ?? "") === null));

      if (isSectionBanner) {
        if (current.rows.length > 0) {
          flushPanel(lblNorm.slice(0, 50), rowR2);
        } else {
          current.name = lblNorm.slice(0, 50);
          current.reportedR2 = rowR2;
        }
        continue;
      }

      if (
        /^(?:intercept|constant|f(?:\s*[[(][^)\]]*[\])])?|df|n|p|observations|aic|bic|(?:adj\.?|adjusted)\s*r\s*(?:[2²]|-?\s*squared))$/i.test(
          lblLow.replace(/[:=].*$/, "").trim(),
        )
      ) {
        continue;
      }

      if (
        /^(?:totals?|subtotal|sum|r\s*(?:[2²]|-?\s*squared)|total\s+r\s*(?:[2²]|-?\s*squared)|overall\s+r\s*(?:[2²]|-?\s*squared)|model\s+r\s*(?:[2²]|-?\s*squared))$/i.test(
          lblLow.replace(/[:=].*$/, "").trim(),
        )
      ) {
        const totRaw = rawRwCol !== -1 ? parseLeadingNum(cells[rawRwCol] ?? "") : null;
        const totPct = pctRwCol !== -1 ? parseLeadingNum(cells[pctRwCol] ?? "") : null;
        if (/^(?:total\s+|overall\s+|model\s+)?r\s*(?:[2²]|-?\s*squared)$/i.test(lblLow.replace(/[:=].*$/, "").trim())) {
          if (totRaw && totRaw.val > 0 && totRaw.val <= 1.05) current.reportedR2 = totRaw;
          if (totPct && totPct.val > 0) current.reportedPctTotal = totPct;
        } else {
          current.subtotals.push({
            label: lblNorm,
            rawRw: totRaw,
            pctRw: totPct,
            precedingCount: current.rows.length,
            line: rl,
          });
        }
        continue;
      }

      const rawRw = rawRwCol !== -1 ? parseLeadingNum(cells[rawRwCol] ?? "") : null;
      const pctRw = pctRwCol !== -1 ? parseLeadingNum(cells[pctRwCol] ?? "") : null;
      const ci = ciCol !== -1 ? parseCiCell(cells[ciCol] ?? "") : null;
      if (!rawRw && !pctRw) continue;
      if (rawRw && rawRw.val > 1.05) continue;

      if (rowR2 && current.rows.length > 0 && current.reportedR2 && rowR2.raw !== current.reportedR2.raw) {
        flushPanel(lblNorm.slice(0, 50), rowR2);
      } else if (lblLow && panelLabels.has(lblLow) && current.rows.length >= 2) {
        flushPanel(`Panel ${panels.length + 2}`, rowR2);
      }
      if (rowR2 && !current.reportedR2) current.reportedR2 = rowR2;
      if (lblLow) panelLabels.add(lblLow);
      current.rows.push({ label: lblNorm || `Row ${current.rows.length + 1}`, rawRw, pctRw, ci, line: rl });
    }
    if (current.rows.length > 0) panels.push(current);

    for (const panel of panels) {
      const rows = panel.rows;
      if (rows.length < 2) continue;

      const rawRows = rows.filter((r): r is typeof r & { rawRw: NumVal } => r.rawRw !== null);
      const pctRows = rows.filter((r): r is typeof r & { pctRw: NumVal } => r.pctRw !== null);
      const pctScaleIsProp =
        pctRows.length >= 2 &&
        pctRows.every((r) => Math.abs(r.pctRw.val) <= 1.01) &&
        !pctRows.some((r) => r.pctRw.isPercent) &&
        pctRows.reduce((s, r) => s + r.pctRw.val, 0) <= 1.15;

      for (const sub of panel.subtotals) {
        if (sub.rawRw && sub.precedingCount >= 2) {
          const preRaw = rows
            .slice(0, sub.precedingCount)
            .filter((r): r is typeof r & { rawRw: NumVal } => r.rawRw !== null);
          if (preRaw.length >= 2) {
            const preSum = preRaw.reduce((s, r) => s + r.rawRw.val, 0);
            const preHalf = preRaw.reduce((s, r) => s + r.rawRw.halfUlp, 0);
            const subLo = sub.rawRw.val - sub.rawRw.halfUlp;
            const subHi = sub.rawRw.val + sub.rawRw.halfUlp;
            const gap = intervalGap(subLo, subHi, preSum - preHalf, preSum + preHalf);
            const exceedsPanelR2 =
              panel.reportedR2 !== null &&
              subLo > panel.reportedR2.val + panel.reportedR2.halfUlp + 0.02;
            if (gap > Math.max(0.03, 0.06 * Math.max(sub.rawRw.val, preSum)) || exceedsPanelR2) {
              const key = `rwa-sub:${i}:${panel.name}:${sub.rawRw.raw}:${preSum.toFixed(3)}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `org-rwa-sub-${findings.length + 1}`,
                  detector: "org_relative_weights",
                  label: `Relative weights subtotal contradicts preceding predictors (${panel.name})`,
                  severity: exceedsPanelR2 || gap > 0.08 ? "CRITICAL" : "HIGH",
                  excerpt: `${sub.line.replace(/\s+/g, " ").trim().slice(0, 140)} | Σ(${preRaw.length})=${preSum.toFixed(3)}`,
                  reported: `${sub.label} RW = ${sub.rawRw.raw}${panel.reportedR2 ? ` (model R² = ${panel.reportedR2.raw})` : ""}`,
                  computed: `Σ preceding Raw RW (${preRaw.length} predictors) = ${preSum.toFixed(3)}`,
                  explanation: `The printed ${sub.label} raw relative weight (${sub.rawRw.raw}) contradicts the sum of its ${preRaw.length} preceding predictor weights (${preSum.toFixed(3)})${exceedsPanelR2 && panel.reportedR2 ? ` and exceeds total model R² = ${panel.reportedR2.raw}` : ""}.`,
                  assumption: "Applies to additive R² decompositions in Relative Weights and Dominance Analysis.",
                });
              }
            }
          }
        }
      }

      for (const row of rawRows) {
        if (row.rawRw.val < -0.015) {
          const key = `rwa-neg:${i}:${panel.name}:${row.label}:${row.rawRw.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `org-rwa-neg-${findings.length + 1}`,
              detector: "org_relative_weights",
              label: `Negative relative weight / dominance weight (${row.label})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `Raw RW = ${row.rawRw.raw}`,
              computed: "Raw RW ≥ 0 always (variance decomposition)",
              explanation: `Relative weights (Tonidandel & LeBreton 2011) are sums of squared standardized orthogonal weights and must be non-negative; reported ${row.rawRw.raw} < 0.`,
              assumption: "Applies to OLS/linear relative weights and general dominance R² decompositions.",
            });
          }
        }
        if (row.ci) {
          const { lo, hi } = row.ci;
          if (lo.val - lo.halfUlp > hi.val + hi.halfUlp + 0.01) {
            const key = `rwa-ci-inv:${i}:${panel.name}:${row.label}:${lo.raw}:${hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `org-rwa-ci-${findings.length + 1}`,
                detector: "org_relative_weights",
                label: `Inverted 95% CI for relative weight (${row.label})`,
                severity: "CRITICAL",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `RW = ${row.rawRw.raw}, 95% CI [${lo.raw}, ${hi.raw}]`,
                computed: "CI lower bound must be ≤ upper bound",
                explanation: `Reported 95% CI [${lo.raw}, ${hi.raw}] has lower bound strictly exceeding upper bound.`,
                assumption: "Applies to ordered confidence intervals [L, U].",
              });
            }
          } else if (
            row.rawRw.val + row.rawRw.halfUlp < lo.val - lo.halfUlp - 0.015 ||
            row.rawRw.val - row.rawRw.halfUlp > hi.val + hi.halfUlp + 0.015
          ) {
            const key = `rwa-ci-out:${i}:${panel.name}:${row.label}:${row.rawRw.raw}:${lo.raw}:${hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `org-rwa-ci-${findings.length + 1}`,
                detector: "org_relative_weights",
                label: `Relative weight lies outside its own 95% CI (${row.label})`,
                severity: "CRITICAL",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `RW = ${row.rawRw.raw}, 95% CI [${lo.raw}, ${hi.raw}]`,
                computed: `RW must satisfy ${lo.raw} ≤ RW ≤ ${hi.raw}`,
                explanation: `Reported relative weight ${row.rawRw.raw} falls strictly outside its own 95% confidence interval [${lo.raw}, ${hi.raw}].`,
                assumption: "Applies when the 95% CI column brackets Raw RW (not a difference-from-random-variable test).",
              });
            }
          }
        }
      }

      const sumRaw = rawRows.reduce((s, r) => s + r.rawRw.val, 0);
      const sumRawHalf = rawRows.reduce((s, r) => s + r.rawRw.halfUlp, 0);
      const sumPct = pctRows.reduce(
        (s, r) => s + (pctScaleIsProp ? r.pctRw.val * 100 : r.pctRw.val),
        0,
      );
      const sumPctHalf = pctRows.reduce(
        (s, r) => s + (pctScaleIsProp ? r.pctRw.halfUlp * 100 : r.pctRw.halfUlp),
        0,
      );

      const pctProvesComplete =
        (pctRows.length >= 2 && Math.abs(sumPct - 100) <= Math.max(3.5, sumPctHalf + 1.5)) ||
        (panel.reportedPctTotal !== null &&
          Math.abs(
            (pctScaleIsProp ? panel.reportedPctTotal.val * 100 : panel.reportedPctTotal.val) - 100,
          ) <= 1.5);

      if (
        panel.reportedR2 &&
        rawRows.length >= 2 &&
        rawRows.every((r) => r.rawRw.val >= 0 && r.rawRw.val <= 1.01)
      ) {
        const r2Lo = panel.reportedR2.val - panel.reportedR2.halfUlp;
        const r2Hi = panel.reportedR2.val + panel.reportedR2.halfUlp;
        const sumLo = sumRaw - sumRawHalf;
        const sumHi = sumRaw + sumRawHalf;
        const exceedsR2 = sumLo > r2Hi + Math.max(0.03, 0.05 * panel.reportedR2.val);
        const shortOfR2WhenComplete =
          pctProvesComplete && sumHi < r2Lo - Math.max(0.03, 0.05 * panel.reportedR2.val);
        if (exceedsR2 || shortOfR2WhenComplete) {
          const key = `rwa-sum-r2:${i}:${panel.name}:${sumRaw.toFixed(4)}:${panel.reportedR2.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `org-rwa-sum-${findings.length + 1}`,
              detector: "org_relative_weights",
              label: `Sum of raw relative weights contradicts model R² (${panel.name})`,
              severity: Math.abs(sumRaw - panel.reportedR2.val) > 0.08 ? "CRITICAL" : "HIGH",
              excerpt: `${rawRows.slice(0, 4).map((r) => `${r.label}=${r.rawRw.raw}`).join("; ")} | R²=${panel.reportedR2.raw}`,
              reported: `Σ Raw RW (${rawRows.length} predictors) = ${sumRaw.toFixed(3)}, R² = ${panel.reportedR2.raw}`,
              computed: `Identity Σ RW_j = R² = ${panel.reportedR2.raw} (interval [${sumLo.toFixed(3)}, ${sumHi.toFixed(3)}])`,
              explanation: `In Relative Weights and Dominance Analysis, non-negative predictor weights partition model variance so Σ RW_j = R². Here the printed raw weights sum to ${sumRaw.toFixed(3)}, contradicting model R² = ${panel.reportedR2.raw}.`,
              assumption: "Applies to additive R² decompositions across all predictors in a single model.",
            });
          }
        }
      }

      if (pctRows.length >= 2) {
        const exceeds100 = sumPct - sumPctHalf > 103.5;
        const badDeclaredTotal =
          panel.reportedPctTotal !== null &&
          Math.abs(
            sumPct -
              (pctScaleIsProp ? panel.reportedPctTotal.val * 100 : panel.reportedPctTotal.val),
          ) > Math.max(3.5, sumPctHalf + 1.5);
        if (exceeds100 || badDeclaredTotal) {
          const target = panel.reportedPctTotal
            ? pctScaleIsProp
              ? panel.reportedPctTotal.val * 100
              : panel.reportedPctTotal.val
            : 100;
          const key = `rwa-pct-sum:${i}:${panel.name}:${sumPct.toFixed(2)}:${target.toFixed(1)}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `org-rwa-pctsum-${findings.length + 1}`,
              detector: "org_relative_weights",
              label: `Rescaled relative weight percentages do not sum to 100% (${panel.name})`,
              severity: Math.abs(sumPct - target) > 8 ? "CRITICAL" : "HIGH",
              excerpt: pctRows.slice(0, 4).map((r) => `${r.label}=${r.pctRw.raw}`).join("; "),
              reported: `Σ Rescaled %RW (${pctRows.length} predictors) = ${sumPct.toFixed(1)}%`,
              computed: `Expected ${target.toFixed(1)}% (Σ %RW_j = 100% of R²)`,
              explanation: `Rescaled relative weights (% of R²) must sum to ${target.toFixed(1)}% (and can never exceed 100% even for a predictor subset). The printed values sum to ${sumPct.toFixed(1)}%.`,
              assumption: "Applies to single-model rescaled relative weight or standardized dominance columns.",
            });
          }
        }
      }

      if (rawRows.length >= 2 && pctRows.length >= 2 && sumRaw > 0.02) {
        const denomCandidates: Array<{ val: number; half: number }> = [
          { val: sumRaw, half: sumRawHalf },
        ];
        if (panel.reportedR2 && panel.reportedR2.val > 0.02) {
          denomCandidates.push({ val: panel.reportedR2.val, half: panel.reportedR2.halfUlp });
        }
        const impliedR2s = rows
          .filter((r) => r.rawRw && r.pctRw && r.rawRw.val >= 0.01)
          .map((r) => {
            const p = pctScaleIsProp ? (r.pctRw?.val ?? 0) * 100 : (r.pctRw?.val ?? 0);
            return p > 1 ? ((r.rawRw?.val ?? 0) * 100) / p : Number.NaN;
          })
          .filter((x) => Number.isFinite(x) && x > 0.01 && x <= 1.05);
        if (impliedR2s.length >= 2) {
          const medImplied = impliedR2s.toSorted((a, b) => a - b)[Math.floor(impliedR2s.length / 2)];
          if (medImplied !== undefined && Math.abs(sumPct - 100) > 4 && !panel.reportedR2) {
            denomCandidates.push({ val: medImplied, half: 0.01 });
          }
        }

        for (const row of rows) {
          if (!row.rawRw || !row.pctRw || row.rawRw.val < 0) continue;
          const repPct = pctScaleIsProp ? row.pctRw.val * 100 : row.pctRw.val;
          const repHalf = pctScaleIsProp ? row.pctRw.halfUlp * 100 : row.pctRw.halfUlp;
          let minGap = Number.POSITIVE_INFINITY;
          let bestExp = computeRescaledRwPct(row.rawRw.val, panel.reportedR2?.val ?? sumRaw);
          for (const d of denomCandidates) {
            const rwLo = Math.max(0, row.rawRw.val - row.rawRw.halfUlp);
            const rwHi = row.rawRw.val + row.rawRw.halfUlp;
            const dLo = Math.max(1e-6, d.val - d.half);
            const dHi = d.val + d.half;
            const expLo = (100 * rwLo) / dHi;
            const expHi = (100 * rwHi) / dLo;
            const g = intervalGap(repPct - repHalf, repPct + repHalf, expLo, expHi);
            if (g < minGap) {
              minGap = g;
              bestExp = (100 * row.rawRw.val) / d.val;
            }
          }
          if (minGap > Math.max(4.5, 0.08 * Math.max(repPct, bestExp))) {
            const key = `rwa-share:${i}:${panel.name}:${row.label}:${row.rawRw.raw}:${row.pctRw.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `org-rwa-share-${findings.length + 1}`,
                detector: "org_relative_weights",
                label: `Rescaled %RW contradicts 100 × Raw RW / R² (${row.label})`,
                severity: minGap > 8 ? "CRITICAL" : "HIGH",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Raw RW = ${row.rawRw.raw}, Rescaled %RW = ${repPct.toFixed(1)}%`,
                computed: `100 × RW / R² = ${bestExp.toFixed(1)}%`,
                explanation: `Rescaled relative weight equals 100 × RW_j / R² (or 100 × RW_j / ΣRW) = ${bestExp.toFixed(1)}%, contradicting reported ${repPct.toFixed(1)}% by ${minGap.toFixed(1)} percentage points.`,
                assumption: "Applies when Raw RW and Rescaled %RW refer to the same regression model.",
              });
            }
          }
        }
      }
    }

    i = Math.max(i, endRow);
  }

  return findings;
}

export function scanOrgHunterSchmidtVg(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  const hasHsDocCue =
    /\b(?:hunter\s*(?:&|and)\s*schmidt|schmidt\s*(?:&|and)\s*hunter|validity\s+generalization|credibility\s+interval|80%\s*cv|80%\s*cr|%\s*var(?:iance)?\s*(?:art|accounted|explained)|psychometric\s+meta-?analysis|disattenuated\s+correlation)\b/i.test(
      norm,
    );
  if (!hasHsDocCue) return findings;

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;
    const cleanH = hdr.map(cleanHdr);

    const kCol = cleanH.findIndex((h) => /^k$/.test(h));
    const rBarCol = cleanH.findIndex((h) =>
      /^(?:r̄|r\s*bar|r\s*m|mean\s*r|r\s*obs|r_?obs|observed\s*r|r\s*\(obs\)|r)$/.test(h),
    );
    const rhoCol = cleanH.findIndex((h) =>
      /^(?:ρ̂|ρ|rho|r_?c|r̄_?c|rc|mean\s*ρ|corrected\s*r|r\s*\(corr\)|r\s*corr|ρ\s*hat|true[- ]?score\s*r)$/.test(
        h,
      ),
    );
    const sdRCol = cleanH.findIndex((h) => /^(?:sd_?r|sdr|sd\s*\(r\)|s_?r)$/.test(h));
    const sdRhoCol = cleanH.findIndex((h) =>
      /^(?:sd_?ρ|sd_?rho|sdρ|sdrho|sd_?rc|sdrc|sd\s*\(ρ\)|sd\s*\(rc\))$/.test(h),
    );
    const cvCol = cleanH.findIndex((h) =>
      /^(?:80%\s*(?:cv|cr|cr\.?\s*i\.?|cred(?:ibility)?\s*(?:int(?:erval)?|cv)?)|cv\s*80%?)$/i.test(
        h,
      ),
    );
    const cvLoCol = cleanH.findIndex((h) =>
      /^(?:80%\s*(?:cv|cr)\s*(?:ll|lo|low|lower)|ll\s*80%\s*(?:cv|cr)|cv\s*ll|cv_?l|80%\s*cv\s*l)$/i.test(
        h,
      ),
    );
    const cvHiCol = cleanH.findIndex((h) =>
      /^(?:80%\s*(?:cv|cr)\s*(?:ul|hi|high|upper)|ul\s*80%\s*(?:cv|cr)|cv\s*ul|cv_?u|80%\s*cv\s*u)$/i.test(
        h,
      ),
    );
    const ciCol = cleanH.findIndex((h) => /^(?:95%\s*ci|ci\s*95%?)$/.test(h));
    const ciLoCol = cleanH.findIndex((h) =>
      /^(?:95%\s*ci\s*(?:ll|lo|lower)|ci\s*ll|ci_?l|ll\s*95%\s*ci)$/i.test(h),
    );
    const ciHiCol = cleanH.findIndex((h) =>
      /^(?:95%\s*ci\s*(?:ul|hi|upper)|ci\s*ul|ci_?u|ul\s*95%\s*ci)$/i.test(h),
    );
    const pctVarCol = cleanH.findIndex((h) =>
      /^(?:%\s*var(?:iance)?(?:\s*art)?|%\s*art(?:ifacts?)?|%v|%\s*se|%\s*acc(?:ounted)?|var\s*%)$/i.test(
        h,
      ),
    );

    const hasCv = cvCol !== -1 || (cvLoCol !== -1 && cvHiCol !== -1);
    if (rhoCol === -1 && !hasCv && sdRhoCol === -1) continue;

    const ciAnchorCol = ciCol !== -1 ? ciCol : ciLoCol;
    const hasInterveningOtherEst =
      rhoCol !== -1 &&
      ciAnchorCol > rhoCol + 1 &&
      cleanH
        .slice(rhoCol + 1, ciAnchorCol)
        .some((h) => /\b(?:cor\s*\(|beta|β|slope|moderat)/i.test(h));

    const tblCtx = lines.slice(Math.max(0, i - 6), i + 2).join(" ");
    const isFisherZ =
      /\b(?:fisher['’]?s?\s*z|r-?to-?z|z-?transform|tanh|random[- ]effects\s+prediction\s+interval|t-?distribution|bayesian)\b/i.test(
        tblCtx,
      );
    const isBiasAdjusted =
      /\b(?:trim[- ]and[- ]fill|pet[- ]peese|publication\s+bias|partial\s+r|multivariate|range\s+enhancement|sensitivity\s+analysis|outlier)\b/i.test(
        tblCtx,
      );

    const isMagnitudeOrderedNegInterval = (
      lo: NumVal,
      hi: NumVal,
      center: NumVal | null,
      altCenter: NumVal | null,
    ): boolean => {
      if (!(lo.val < 0 && hi.val < 0 && lo.val > hi.val)) return false;
      if (lo.decimals === 0 || hi.decimals === 0) return false;
      const mid = 0.5 * (lo.val + hi.val);
      const halfSpan = 0.5 * Math.abs(lo.val - hi.val);
      const nearCenter = (c: NumVal | null) =>
        c !== null && c.val <= lo.val + 0.02 && c.val >= hi.val - 0.02 && Math.abs(c.val - mid) <= Math.max(0.06, 0.35 * halfSpan);
      return nearCenter(center) || nearCenter(altCenter);
    };

    let endRow = i + 1;
    for (let r = i + 1; r < Math.min(lines.length, i + 80); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      if (/^table\s+\d/i.test(rl.trim())) break;
      endRow = r;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const numCellCount = cells.filter((c) => parseLeadingNum(c) !== null).length;
      const subHdrKwCount = cells.filter((c) =>
        /^(?:effect|est(?:imate)?|b|β|beta|se|s\.?e\.?|boot\s*se|llci|ulci|bootllci|bootulci|9[059]%\s*ci|t|p|p[- ]?value|indirect|direct|total)$/i.test(
          c.trim(),
        ),
      ).length;
      if (numCellCount === 0 && subHdrKwCount >= 2) {
        endRow = r - 1;
        break;
      }
      const lbl = cells[0] || `Row ${r - i}`;

      const kVal = kCol !== -1 ? parseLeadingNum(cells[kCol] ?? "") : null;
      const rBar = rBarCol !== -1 ? parseLeadingNum(cells[rBarCol] ?? "") : null;
      const rho = rhoCol !== -1 ? parseLeadingNum(cells[rhoCol] ?? "") : null;
      const sdR = sdRCol !== -1 ? parseLeadingNum(cells[sdRCol] ?? "") : null;
      const sdRho = sdRhoCol !== -1 ? parseLeadingNum(cells[sdRhoCol] ?? "") : null;
      const pctVar = pctVarCol !== -1 ? parseLeadingNum(cells[pctVarCol] ?? "") : null;

      let cv: CiBounds | null = null;
      if (cvCol !== -1) cv = parseCiCell(cells[cvCol] ?? "");
      else if (cvLoCol !== -1 && cvHiCol !== -1) {
        const lo = parseNum(cells[cvLoCol] ?? "");
        const hi = parseNum(cells[cvHiCol] ?? "");
        if (lo && hi) cv = { lo, hi };
      }

      let ci: CiBounds | null = null;
      if (!hasInterveningOtherEst) {
        if (ciCol !== -1) ci = parseCiCell(cells[ciCol] ?? "");
        else if (ciLoCol !== -1 && ciHiCol !== -1) {
          const lo = parseNum(cells[ciLoCol] ?? "");
          const hi = parseNum(cells[ciHiCol] ?? "");
          if (lo && hi) ci = { lo, hi };
        }
      }

      if (rBar && Math.abs(rBar.val) > 1.005) {
        const key = `hs-rbar-bound:${i}:${lbl}:${rBar.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `org-hs-bound-${findings.length + 1}`,
            detector: "org_hunter_schmidt_vg",
            label: `Observed mean correlation r̄ exceeds [-1, 1] (${lbl})`,
            severity: "CRITICAL",
            excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `r̄ = ${rBar.raw}`,
            computed: "Observed correlation must satisfy |r̄| ≤ 1.00",
            explanation: `Observed sample-weighted mean correlation r̄ = ${rBar.raw} exceeds the mathematical correlation bound [-1, 1].`,
            assumption: "Applies to observed correlation columns r̄ (not Fisher z or standardized d).",
          });
        }
      }

      if (sdR && sdR.val < -0.001) {
        const key = `hs-neg-sdr:${i}:${lbl}:${sdR.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `org-hs-sd-${findings.length + 1}`,
            detector: "org_hunter_schmidt_vg",
            label: `Impossible negative SD_r in meta-analysis table (${lbl})`,
            severity: "CRITICAL",
            excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `SD_r = ${sdR.raw}`,
            computed: "SD_r ≥ 0 always",
            explanation: `Standard deviation SD_r cannot be negative (reported ${sdR.raw}).`,
            assumption: "Applies to standard deviation columns in psychometric meta-analysis tables.",
          });
        }
      }

      if (sdRho && sdRho.val < -0.001) {
        const key = `hs-neg-sdrho:${i}:${lbl}:${sdRho.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `org-hs-sdrho-${findings.length + 1}`,
            detector: "org_hunter_schmidt_vg",
            label: `Impossible negative SD_ρ in Hunter–Schmidt table (${lbl})`,
            severity: "CRITICAL",
            excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `SD_ρ = ${sdRho.raw}`,
            computed: "SD_ρ ≥ 0 always",
            explanation: `Residual true-score standard deviation SD_ρ cannot be negative (reported ${sdRho.raw}).`,
            assumption: "Applies to Hunter–Schmidt SD_ρ columns.",
          });
        }
      }

      if (pctVar && pctVar.val < -0.5) {
        const key = `hs-neg-pvar:${i}:${lbl}:${pctVar.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `org-hs-pvar-${findings.length + 1}`,
            detector: "org_hunter_schmidt_vg",
            label: `Impossible negative %Var accounted for by artifacts (${lbl})`,
            severity: "CRITICAL",
            excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `%Var = ${pctVar.raw}`,
            computed: "%Var_art ≥ 0 always",
            explanation: `The percentage of observed variance accounted for by sampling error and measurement artifacts must be non-negative (reported ${pctVar.raw}).`,
            assumption: "Applies to Hunter–Schmidt %Var artifact columns.",
          });
        }
      }

      if (pctVar && sdRho && pctVar.val >= 100.5 && sdRho.val > 0.025) {
        const key = `hs-pvar-sdrho:${i}:${lbl}:${pctVar.raw}:${sdRho.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `org-hs-pvar-zero-${findings.length + 1}`,
            detector: "org_hunter_schmidt_vg",
            label: `Non-zero SD_ρ despite %Var_art ≥ 100% (${lbl})`,
            severity: "HIGH",
            excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `%Var_art = ${pctVar.raw}%, SD_ρ = ${sdRho.raw}`,
            computed: "SD_ρ = 0 whenever %Var_art ≥ 100%",
            explanation: `When statistical artifacts account for ≥ 100% of observed variance (${pctVar.raw}%), residual true-score variance is zero so SD_ρ must be 0, contradicting reported SD_ρ = ${sdRho.raw}.`,
            assumption: "Applies to Hunter–Schmidt psychometric meta-analysis tables where %Var_art = 100 · Var_art / Var_r.",
          });
        }
      }

      if (rBar && rho && !isBiasAdjusted && Math.abs(rBar.val) <= 1.0 && Math.abs(rho.val) <= 1.5) {
        const rAbsLo = Math.max(0, Math.abs(rBar.val) - rBar.halfUlp);
        const rhoAbsHi = Math.abs(rho.val) + rho.halfUlp;
        const oppositeSign =
          Math.abs(rBar.val) > 0.03 &&
          Math.abs(rho.val) > 0.03 &&
          Math.sign(rBar.val) !== Math.sign(rho.val);
        const shrank = rAbsLo > rhoAbsHi + 0.025;
        if (oppositeSign || shrank) {
          const key = `hs-disatt:${i}:${lbl}:${rBar.raw}:${rho.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `org-hs-disatt-${findings.length + 1}`,
              detector: "org_hunter_schmidt_vg",
              label: oppositeSign
                ? `Corrected ρ̂ has opposite sign to observed r̄ (${lbl})`
                : `Artifact-corrected |ρ̂| is smaller than observed |r̄| (${lbl})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `r̄ = ${rBar.raw}, ρ̂ = ${rho.raw}`,
              computed: oppositeSign
                ? "sign(ρ̂) = sign(r̄) under artifact correction"
                : `|ρ̂| ≥ |r̄| = ${Math.abs(rBar.val).toFixed(3)} (attenuation factor A ≤ 1)`,
              explanation: oppositeSign
                ? `Hunter–Schmidt disattenuation divides r̄ by a positive artifact multiplier (√(r_xx·r_yy) and range-restriction factor) and cannot flip the sign from ${rBar.raw} to ${rho.raw}.`
                : `Correcting observed correlation r̄ = ${rBar.raw} for unreliability (r_xx, r_yy ≤ 1) and direct range restriction (u ≤ 1) cannot reduce correlation magnitude to |ρ̂| = ${Math.abs(rho.val).toFixed(3)}.`,
              assumption: "Applies to Hunter–Schmidt unreliability and direct range-restriction corrections (not indirect range enhancement or trim-and-fill).",
            });
          }
        }
      }

      if (cv) {
        if (
          cv.lo.val - cv.lo.halfUlp > cv.hi.val + cv.hi.halfUlp + 0.01 &&
          !isMagnitudeOrderedNegInterval(cv.lo, cv.hi, rho, rBar)
        ) {
          const key = `hs-cv-inv:${i}:${lbl}:${cv.lo.raw}:${cv.hi.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `org-hs-cv-${findings.length + 1}`,
              detector: "org_hunter_schmidt_vg",
              label: `Inverted 80% credibility interval (${lbl})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `80% CV [${cv.lo.raw}, ${cv.hi.raw}]`,
              computed: "CV lower bound must be ≤ upper bound",
              explanation: `Reported 80% credibility interval [${cv.lo.raw}, ${cv.hi.raw}] has lower bound strictly exceeding upper bound.`,
              assumption: "Applies to ordered credibility intervals [L, U].",
            });
          }
        } else if (rho && cv.lo.val <= cv.hi.val) {
          const outsideRho =
            rho.val + rho.halfUlp < cv.lo.val - cv.lo.halfUlp - 0.015 ||
            rho.val - rho.halfUlp > cv.hi.val + cv.hi.halfUlp + 0.015;
          const insideRBar =
            rBar !== null &&
            rBar.val + rBar.halfUlp >= cv.lo.val - cv.lo.halfUlp - 0.015 &&
            rBar.val - rBar.halfUlp <= cv.hi.val + cv.hi.halfUlp + 0.015;
          if (outsideRho && !insideRBar) {
            const key = `hs-cv-out:${i}:${lbl}:${rho.raw}:${cv.lo.raw}:${cv.hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `org-hs-cv-out-${findings.length + 1}`,
                detector: "org_hunter_schmidt_vg",
                label: `Corrected ρ̂ lies outside its own 80% credibility interval (${lbl})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `ρ̂ = ${rho.raw}, 80% CV [${cv.lo.raw}, ${cv.hi.raw}]`,
                computed: `ρ̂ must lie within [${cv.lo.raw}, ${cv.hi.raw}]`,
                explanation: `Reported mean true-score correlation ρ̂ = ${rho.raw} falls strictly outside its own 80% credibility interval [${cv.lo.raw}, ${cv.hi.raw}].`,
                assumption: "Applies to Hunter–Schmidt credibility intervals centered on ρ̂.",
              });
            }
          } else if (
            !isFisherZ &&
            sdRho &&
            sdRho.val >= 0 &&
            Math.abs(cv.lo.val) < 0.99 &&
            Math.abs(cv.hi.val) < 0.99 &&
            (!kVal || kVal.val >= 10)
          ) {
            const [expLo, expHi] = computeHunterSchmidtCv80(rho.val, sdRho.val);
            const mid = 0.5 * (cv.lo.val + cv.hi.val);
            const halfW = 0.5 * (cv.hi.val - cv.lo.val);
            const expHalfW = 1.28155 * sdRho.val;
            const halfTol =
              1.28155 * sdRho.halfUlp + 0.5 * (cv.lo.halfUlp + cv.hi.halfUlp) + 0.035;
            const midTol = rho.halfUlp + 0.5 * (cv.lo.halfUlp + cv.hi.halfUlp) + 0.03;
            const midOff = Math.abs(mid - rho.val) > midTol;
            const widthOff = Math.abs(halfW - expHalfW) > Math.max(halfTol, 0.12 * expHalfW);
            const matches90or95 =
              Math.abs(halfW - 1.64485 * sdRho.val) <= halfTol ||
              Math.abs(halfW - 1.95996 * sdRho.val) <= halfTol;
            if ((midOff || widthOff) && !matches90or95) {
              const key = `hs-cv-sym:${i}:${lbl}:${rho.raw}:${sdRho.raw}:${cv.lo.raw}:${cv.hi.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `org-hs-cv-width-${findings.length + 1}`,
                  detector: "org_hunter_schmidt_vg",
                  label: `80% CV contradicts ρ̂ ± 1.2816·SD_ρ (${lbl})`,
                  severity:
                    Math.abs(halfW - expHalfW) > 0.1 || Math.abs(mid - rho.val) > 0.08
                      ? "HIGH"
                      : "MEDIUM",
                  excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `ρ̂ = ${rho.raw}, SD_ρ = ${sdRho.raw}, 80% CV [${cv.lo.raw}, ${cv.hi.raw}]`,
                  computed: `ρ̂ ± 1.2816·SD_ρ = [${expLo.toFixed(3)}, ${expHi.toFixed(3)}]`,
                  explanation: `In Hunter–Schmidt meta-analysis (k ≥ 10), the untrimmed 80% credibility interval is ρ̂ ± 1.2816·SD_ρ = [${expLo.toFixed(3)}, ${expHi.toFixed(3)}], contradicting reported [${cv.lo.raw}, ${cv.hi.raw}].`,
                  assumption: "Applies to normal-approximation Hunter–Schmidt 80% credibility intervals (not Fisher-z, t-distribution, or truncated intervals).",
                });
              }
            }
          }
        }
      }

      if (ci) {
        if (
          ci.lo.val - ci.lo.halfUlp > ci.hi.val + ci.hi.halfUlp + 0.01 &&
          !isMagnitudeOrderedNegInterval(ci.lo, ci.hi, rho, rBar)
        ) {
          const key = `hs-ci-inv:${i}:${lbl}:${ci.lo.raw}:${ci.hi.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `org-hs-ci-${findings.length + 1}`,
              detector: "org_hunter_schmidt_vg",
              label: `Inverted 95% confidence interval (${lbl})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `95% CI [${ci.lo.raw}, ${ci.hi.raw}]`,
              computed: "CI lower bound must be ≤ upper bound",
              explanation: `Reported 95% CI [${ci.lo.raw}, ${ci.hi.raw}] has lower bound strictly greater than upper bound.`,
              assumption: "Applies to ordered confidence intervals [L, U].",
            });
          }
        } else if ((rho || rBar) && ci.lo.val <= ci.hi.val) {
          const inRho =
            rho !== null &&
            rho.val + rho.halfUlp >= ci.lo.val - ci.lo.halfUlp - 0.015 &&
            rho.val - rho.halfUlp <= ci.hi.val + ci.hi.halfUlp + 0.015;
          const inRBar =
            rBar !== null &&
            rBar.val + rBar.halfUlp >= ci.lo.val - ci.lo.halfUlp - 0.015 &&
            rBar.val - rBar.halfUlp <= ci.hi.val + ci.hi.halfUlp + 0.015;
          const rhoOutsideBoth =
            rho !== null &&
            !inRho &&
            cv !== null &&
            cv.lo.val <= cv.hi.val &&
            (rho.val + rho.halfUlp < cv.lo.val - cv.lo.halfUlp - 0.005 ||
              rho.val - rho.halfUlp > cv.hi.val + cv.hi.halfUlp + 0.005);
          if ((!inRho && !inRBar) || rhoOutsideBoth) {
            const estLabel = rho ? `ρ̂ = ${rho.raw}` : `r̄ = ${rBar?.raw ?? ""}`;
            const key = `hs-ci-out:${i}:${lbl}:${estLabel}:${ci.lo.raw}:${ci.hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `org-hs-ci-out-${findings.length + 1}`,
                detector: "org_hunter_schmidt_vg",
                label: `Meta-analytic correlation lies outside its own 95% CI (${lbl})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `${rBar ? `r̄ = ${rBar.raw}, ` : ""}${rho ? `ρ̂ = ${rho.raw}, ` : ""}95% CI [${ci.lo.raw}, ${ci.hi.raw}]`,
                computed: `Point estimate must fall within [${ci.lo.raw}, ${ci.hi.raw}]`,
                explanation: rhoOutsideBoth
                  ? `Reported corrected correlation ρ̂ = ${rho?.raw ?? ""} falls strictly outside BOTH its 95% CI [${ci.lo.raw}, ${ci.hi.raw}] and its 80% CV [${cv?.lo.raw ?? ""}, ${cv?.hi.raw ?? ""}].`
                  : `Neither reported ρ̂ nor r̄ lies inside the reported 95% confidence interval [${ci.lo.raw}, ${ci.hi.raw}].`,
                assumption: "Applies when the 95% CI column brackets either ρ̂ or r̄ in the same meta-analytic row.",
              });
            }
          }
        }
      }
    }

    i = Math.max(i, endRow);
  }

  return findings;
}

export function scanOrgRwgAgreementBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  const hasRwgDocCue =
    /\b(?:r_?wg(?:\s*\(\s*j\s*\))?|a_?wg(?:\s*\(\s*j\s*\))?|ad_?m(?:d)?|interrater\s+agreement|within[- ]group\s+agreement|james[,\s]+demaree|lebreton\s*(?:&|and)\s*senter|bliese)\b/i.test(
      norm,
    );
  if (!hasRwgDocCue) return findings;

  const rwgInlineRe =
    /\b(r_?wg(?:\s*\(\s*[jJ1-9]\s*\))?|a_?wg(?:\s*\(\s*[jJ]\s*\))?|AD_M(?:d)?|AD\s+M(?:d)?)\s*(?:=|of|:|was|were)\s*([+-]?(?:\d+\.\d+|\.\d+))(?:\s*(?:%|percent))?/gi;
  for (const m of norm.matchAll(rwgInlineRe)) {
    const idxName = m[1] ?? "";
    const rawVal = m[2] ?? "";
    if (/%|percent/i.test(m[0])) continue;
    const num = parseNum(rawVal);
    if (!num) continue;
    const isAd = /^ad/i.test(idxName);
    const isAwg = /^a_?wg/i.test(idxName);
    const isRwg = /^r_?wg/i.test(idxName);

    if (isRwg && num.val > 1.005 && num.val < 10) {
      const key = `rwg-in-hi:${idxName.toLowerCase()}:${num.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `org-rwg-bound-${findings.length + 1}`,
          detector: "org_rwg_agreement_bounds",
          label: `Impossible interrater agreement ${idxName} > 1.00`,
          severity: "CRITICAL",
          excerpt: snippetAt(norm, m.index ?? 0, m[0].length),
          reported: `${idxName} = ${num.raw}`,
          computed: `${idxName} ≤ 1.00 always (since item variance s² ≥ 0)`,
          explanation: `James–Demaree–Wolf interrater agreement ${idxName} is mathematically bounded above by 1.00 (attained only when s² = 0); reported ${num.raw} > 1.00 is impossible.`,
          assumption: "Applies to r_wg and r_wg(j) on the standard [−∞, 1] index scale.",
        });
      }
    } else if (isAwg && (num.val > 1.005 || num.val < -1.005) && Math.abs(num.val) < 10) {
      const key = `awg-in-bnd:${num.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `org-awg-bound-${findings.length + 1}`,
          detector: "org_rwg_agreement_bounds",
          label: `Impossible interrater agreement ${idxName} outside [-1, 1]`,
          severity: "CRITICAL",
          excerpt: snippetAt(norm, m.index ?? 0, m[0].length),
          reported: `${idxName} = ${num.raw}`,
          computed: "a_wg ∈ [-1, 1] always",
          explanation: `Brown & Hauenstein's a_wg is bounded in [-1, 1]; reported ${num.raw} violates this mathematical bound.`,
          assumption: "Applies to a_wg interrater agreement indices.",
        });
      }
    } else if (isAd && num.val < -0.005) {
      const key = `adm-in-neg:${num.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `org-adm-bound-${findings.length + 1}`,
          detector: "org_rwg_agreement_bounds",
          label: `Impossible negative average deviation ${idxName}`,
          severity: "CRITICAL",
          excerpt: snippetAt(norm, m.index ?? 0, m[0].length),
          reported: `${idxName} = ${num.raw}`,
          computed: `${idxName} ≥ 0 always (mean absolute deviation)`,
          explanation: `Burke, Finkelstein & Dusig's ${idxName} is a mean absolute deviation around the mean/median and cannot be negative (reported ${num.raw}).`,
          assumption: "Applies to AD_M / AD_Md interrater agreement indices.",
        });
      }
    }
  }

  const lines = norm.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;
    const cleanH = hdr.map(cleanHdr);

    const rwgCols: Array<{
      col: number;
      isSingle: boolean;
      isMulti: boolean;
      isAwg: boolean;
      isAd: boolean;
      name: string;
    }> = [];
    for (let c = 1; c < cleanH.length; c++) {
      const h = cleanH[c] ?? "";
      if (/^(?:mean\s+|median\s+)?r_?wg\s*\(\s*1\s*\)$/i.test(h)) {
        rwgCols.push({ col: c, isSingle: true, isMulti: false, isAwg: false, isAd: false, name: hdr[c] ?? h });
      } else if (
        /^(?:mean\s+|median\s+)?r_?wg\s*\(\s*j\s*\)(?:\s*(?:mean|median|uniform|slightly\s+skewed))?$/i.test(
          h,
        )
      ) {
        rwgCols.push({ col: c, isSingle: false, isMulti: true, isAwg: false, isAd: false, name: hdr[c] ?? h });
      } else if (/^(?:mean\s+|median\s+)?r_?wg(?:\s*(?:mean|median))?$/i.test(h)) {
        rwgCols.push({ col: c, isSingle: true, isMulti: false, isAwg: false, isAd: false, name: hdr[c] ?? h });
      } else if (/^(?:mean\s+|median\s+)?a_?wg(?:\s*\(\s*j\s*\))?$/i.test(h)) {
        rwgCols.push({ col: c, isSingle: false, isMulti: false, isAwg: true, isAd: false, name: hdr[c] ?? h });
      } else if (/^(?:mean\s+|median\s+)?(?:ad_m(?:d)?|ad\s+m(?:d)?|ad\s*\(\s*m(?:d)?\s*\)|ad_?m(?:d)?\s*\(\s*j\s*\)|average\s+deviation(?:\s+index)?)$/i.test(h)) {
        rwgCols.push({ col: c, isSingle: false, isMulti: false, isAwg: false, isAd: true, name: hdr[c] ?? h });
      }
    }

    if (rwgCols.length === 0) continue;

    const varCol = cleanH.findIndex((h) =>
      /^(?:s[2²]|s_?x[2²]|item\s*var(?:iance)?|obs(?:erved)?\s*var(?:iance)?|var(?:iance)?)$/i.test(
        h,
      ),
    );
    const nullVarCol = cleanH.findIndex((h) =>
      /^(?:σ[2²]_?e|sigma[2²]_?e|null\s*var(?:iance)?|expected\s*var(?:iance)?|σ_?eu[2²])$/i.test(
        h,
      ),
    );
    const jCol = cleanH.findIndex((h) => /^(?:j|items|k\s*items|#\s*items|n\s*items)$/i.test(h));

    const singleCol = rwgCols.find((x) => x.isSingle && !x.isMulti);
    const multiCol = rwgCols.find((x) => x.isMulti);

    let endRow = i + 1;
    for (let r = i + 1; r < Math.min(lines.length, i + 70); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      if (/^table\s+\d/i.test(rl.trim())) break;
      endRow = r;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const numCellCount = cells.filter((c) => parseLeadingNum(c) !== null).length;
      const subHdrKwCount = cells.filter((c) =>
        /^(?:effect|est(?:imate)?|b|β|beta|se|s\.?e\.?|boot\s*se|llci|ulci|bootllci|bootulci|9[059]%\s*ci|t|p|p[- ]?value|indirect|direct|total)$/i.test(
          c.trim(),
        ),
      ).length;
      if (numCellCount === 0 && subHdrKwCount >= 2) {
        endRow = r - 1;
        break;
      }
      const lbl = cells[0] || `Row ${r - i}`;

      for (const rc of rwgCols) {
        const val = parseLeadingNum(cells[rc.col] ?? "");
        if (!val || val.isPercent) continue;
        if ((rc.isSingle || rc.isMulti) && val.val > 1.005 && val.val < 10) {
          const key = `rwg-tbl-hi:${i}:${lbl}:${rc.col}:${val.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `org-rwg-tbl-${findings.length + 1}`,
              detector: "org_rwg_agreement_bounds",
              label: `Impossible ${rc.name} > 1.00 (${lbl})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${rc.name} = ${val.raw}`,
              computed: `${rc.name} ≤ 1.00 always`,
              explanation: `Interrater agreement ${rc.name} cannot exceed 1.00; reported ${val.raw} violates the upper bound.`,
              assumption: "Applies to r_wg and r_wg(j) columns.",
            });
          }
        } else if (rc.isAwg && (val.val > 1.005 || val.val < -1.005) && Math.abs(val.val) < 10) {
          const key = `awg-tbl-bnd:${i}:${lbl}:${rc.col}:${val.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `org-awg-tbl-${findings.length + 1}`,
              detector: "org_rwg_agreement_bounds",
              label: `Impossible ${rc.name} outside [-1, 1] (${lbl})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${rc.name} = ${val.raw}`,
              computed: "a_wg ∈ [-1, 1] always",
              explanation: `Interrater agreement ${rc.name} = ${val.raw} lies outside its mathematical range [-1, 1].`,
              assumption: "Applies to a_wg columns.",
            });
          }
        } else if (rc.isAd && val.val < -0.005) {
          const key = `adm-tbl-neg:${i}:${lbl}:${rc.col}:${val.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `org-adm-tbl-${findings.length + 1}`,
              detector: "org_rwg_agreement_bounds",
              label: `Impossible negative ${rc.name} (${lbl})`,
              severity: "CRITICAL",
              excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${rc.name} = ${val.raw}`,
              computed: `${rc.name} ≥ 0 always`,
              explanation: `Average deviation index ${rc.name} = ${val.raw} cannot be negative.`,
              assumption: "Applies to AD_M / AD_Md columns.",
            });
          }
        }
      }

      if (singleCol && multiCol) {
        const r1 = parseLeadingNum(cells[singleCol.col] ?? "");
        const rj = parseLeadingNum(cells[multiCol.col] ?? "");
        if (r1 && rj && r1.val > 0.03 && r1.val < 0.99 && rj.val <= 1.0) {
          if (rj.val + rj.halfUlp < r1.val - r1.halfUlp - 0.025) {
            const key = `rwg-sb-ord:${i}:${lbl}:${r1.raw}:${rj.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `org-rwg-sb-${findings.length + 1}`,
                detector: "org_rwg_agreement_bounds",
                label: `Multi-item r_wg(j) < single-item r_wg(1) (${lbl})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `r_wg(1) = ${r1.raw}, r_wg(j) = ${rj.raw}`,
                computed: "r_wg(j) ≥ r_wg(1) always for J ≥ 2 and r_wg(1) > 0",
                explanation: `By the Spearman–Brown step-up formula r_wg(J) = J·r_wg(1)/[1 + (J−1)·r_wg(1)], multi-item r_wg(j) must be ≥ r_wg(1) whenever r_wg(1) > 0, contradicting ${rj.raw} < ${r1.raw}.`,
                assumption: "Applies when r_wg(1) and r_wg(j) use the same null variance distribution on the same construct.",
              });
            }
          }
        }
      }

      if (varCol !== -1 && nullVarCol !== -1) {
        const s2 = parseLeadingNum(cells[varCol] ?? "");
        const sigE = parseLeadingNum(cells[nullVarCol] ?? "");
        const jNum = jCol !== -1 ? parseLeadingNum(cells[jCol] ?? "") : null;
        const targetCol = multiCol ?? singleCol;
        const repRwg = targetCol ? parseLeadingNum(cells[targetCol.col] ?? "") : null;
        if (s2 && sigE && repRwg && s2.val >= 0 && sigE.val > 0 && repRwg.val <= 1) {
          const jVal = jNum && jNum.val >= 1 ? jNum.val : multiCol ? null : 1;
          if (jVal !== null) {
            const expVal =
              jVal === 1
                ? computeRwgSingle(s2.val, sigE.val)
                : computeRwgMultiItem(jVal, s2.val, sigE.val);
            if (Number.isFinite(expVal)) {
              const expTrunc = Math.max(0, expVal);
              const s2Lo = Math.max(0, s2.val - s2.halfUlp);
              const s2Hi = s2.val + s2.halfUlp;
              const sigLo = Math.max(1e-6, sigE.val - sigE.halfUlp);
              const sigHi = sigE.val + sigE.halfUlp;
              const cands = [
                jVal === 1 ? computeRwgSingle(s2Lo, sigHi) : computeRwgMultiItem(jVal, s2Lo, sigHi),
                jVal === 1 ? computeRwgSingle(s2Hi, sigLo) : computeRwgMultiItem(jVal, s2Hi, sigLo),
              ].filter(Number.isFinite);
              if (cands.length === 2) {
                const eLo = Math.min(...cands);
                const eHi = Math.max(...cands);
                const gapRaw = intervalGap(
                  repRwg.val - repRwg.halfUlp,
                  repRwg.val + repRwg.halfUlp,
                  eLo,
                  eHi,
                );
                const gapTrunc = intervalGap(
                  repRwg.val - repRwg.halfUlp,
                  repRwg.val + repRwg.halfUlp,
                  Math.max(0, eLo),
                  Math.max(0, eHi),
                );
                const gap = Math.min(gapRaw, gapTrunc);
                if (gap > 0.04) {
                  const key = `rwg-replay:${i}:${lbl}:${s2.raw}:${sigE.raw}:${repRwg.raw}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `org-rwg-replay-${findings.length + 1}`,
                      detector: "org_rwg_agreement_bounds",
                      label: `Reported ${targetCol?.name ?? "r_wg"} contradicts variance formula (${lbl})`,
                      severity: gap > 0.1 ? "CRITICAL" : "HIGH",
                      excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                      reported: `s² = ${s2.raw}, σ²_E = ${sigE.raw}${jVal > 1 ? `, J = ${jVal}` : ""}, r_wg = ${repRwg.raw}`,
                      computed: `r_wg = ${expVal.toFixed(3)} (truncated ${expTrunc.toFixed(3)})`,
                      explanation: `From observed item variance s² = ${s2.raw} and null variance σ²_E = ${sigE.raw}${jVal > 1 ? ` with J = ${jVal} items` : ""}, exact James–Demaree–Wolf r_wg = ${expVal.toFixed(3)}, contradicting reported ${repRwg.raw}.`,
                      assumption: "Applies to exact James–Demaree–Wolf r_wg / r_wg(j) computed from co-reported s² and σ²_E.",
                    });
                  }
                }
              }
            }
          }
        }
      }
    }

    i = Math.max(i, endRow);
  }

  return findings;
}

function isMedEstColHdr(h: string): boolean {
  return /^(?:effect|est(?:imate)?|indirect\s+effect|direct\s+effect|total\s+effect|point\s+est(?:imate)?|b|β|beta|ab)$/i.test(
    h,
  );
}

function isMedAuxColHdr(h: string): boolean {
  return /^(?:se|s\.?e\.?|boot\s*se|std\.?\s*err(?:or)?|t|t[- ]?val(?:ue)?|z|z[- ]?val(?:ue)?|cr|p|p[- ]?val(?:ue)?|sig\.?|pm(?:\s*\(%?\))?|proportion\s+mediated(?:\s*\(%?\))?|%\s*mediated|vaf(?:\s*\(%?\))?)$/i.test(
    h,
  );
}

export function scanOrgMediationVafIndirect(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  const hasMedDocCue =
    /\b(?:indirect\s+effect|mediation|mediating|proportion\s+mediated|cross[- ]level|multilevel\s+mediation|2-1-1|2-2-1|monte\s+carlo\s+(?:95%\s*)?ci|bayesian\s+(?:95%\s*)?(?:ci|cri))\b/i.test(
      norm,
    );
  if (!hasMedDocCue) return findings;

  const docIsNonlinear =
    /\b(?:logistic\s+regression|logit|odds\s+ratio|hazard\s+ratio|cox\s+regression|poisson|negative\s+binomial|binary\s+outcome|probit)\b/i.test(
      norm,
    );

  const inlineMedCiRe =
    /\b((?:indirect|direct|total|cross[- ]level\s+indirect|within[- ]level\s+indirect|between[- ]level\s+indirect)\s+effect(?:\s+of\s+[A-Za-z][A-Za-z\s-]{0,30})?)\s*(?:was|is|of|=|:)\s*(?:(?:b|β|beta|ab|estimate|est\.?)\s*=\s*)?([+-]?[−–—-]?(?:\d+\.\d+|\.\d+))\s*[,;]?\s*(?:\(\s*)?(?:9[059]%\s*(?:MC|Monte\s+Carlo|boot(?:strap(?:ped)?)?|BCa|Bayesian|credible|CrI)?\s*(?:CI|CrI|confidence\s+interval|credible\s+interval)\s*[:=]?\s*[[(]?\s*)([+-]?[−–—-]?\s*(?:\d+\.\d+|\.\d+))\s*(?:,|;|\s+to\s+)\s*([+-]?[−–—-]?\s*(?:\d+\.\d+|\.\d+))\s*[\])]/gi;

  for (const m of norm.matchAll(inlineMedCiRe)) {
    const label = m[1] ?? "indirect effect";
    const est = parseNum(m[2] ?? "");
    const lo = parseNum((m[3] ?? "").replace(/\s+/g, ""));
    const hi = parseNum((m[4] ?? "").replace(/\s+/g, ""));
    if (!est || !lo || !hi) continue;
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 80), Math.min(norm.length, idx + m[0].length + 80));
    if (
      /\b(?:standardized\s+[^,.;]{0,30}unstandardized|unstandardized\s+[^,.;]{0,30}standardized)\b/i.test(
        ctx,
      )
    ) {
      continue;
    }
    if (lo.val - lo.halfUlp > hi.val + hi.halfUlp + 0.01) {
      const key = `org-med-in-inv:${est.raw}:${lo.raw}:${hi.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `org-med-ci-${findings.length + 1}`,
          detector: "org_mediation_vaf_indirect",
          label: `Inverted mediation confidence interval (${label.slice(0, 48)})`,
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: `${label} = ${est.raw}, CI [${lo.raw}, ${hi.raw}]`,
          computed: "CI lower bound must be ≤ upper bound",
          explanation: `Reported mediation confidence interval [${lo.raw}, ${hi.raw}] has lower bound strictly greater than upper bound.`,
          assumption: "Applies to ordered Monte Carlo, bootstrap, Bayesian, or Wald mediation CIs.",
        });
      }
    } else if (
      est.val + est.halfUlp < lo.val - lo.halfUlp - 0.015 ||
      est.val - est.halfUlp > hi.val + hi.halfUlp + 0.015
    ) {
      const key = `org-med-in-out:${est.raw}:${lo.raw}:${hi.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `org-med-ci-${findings.length + 1}`,
          detector: "org_mediation_vaf_indirect",
          label: `Mediation point estimate lies outside its own CI (${label.slice(0, 48)})`,
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: `${label} = ${est.raw}, CI [${lo.raw}, ${hi.raw}]`,
          computed: `Estimate must satisfy ${lo.raw} ≤ est ≤ ${hi.raw}`,
          explanation: `Reported ${label} = ${est.raw} falls strictly outside its own confidence interval [${lo.raw}, ${hi.raw}].`,
          assumption: "Applies when the point estimate and CI are on the same scale (both unstandardized or both standardized).",
        });
      }
    }
  }

  const lines = norm.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;
    const cleanH = hdr.map(cleanHdr);

    const directCol = cleanH.findIndex((h) =>
      /^(?:direct(?:\s+effect)?|c['’]|direct\s*\(c['’]\))$/i.test(h),
    );
    const indirectCol = cleanH.findIndex((h) =>
      /^(?:indirect(?:\s+effect)?|ab|a\s*[×x*]\s*b|indirect\s*\(ab\))$/i.test(h),
    );
    const totalCol = cleanH.findIndex((h) =>
      /^(?:total(?:\s+effect)?|c|total\s*\(c\))$/i.test(h),
    );
    const pmCol = cleanH.findIndex((h) =>
      /^(?:pm(?:\s*\(%?\))?|proportion\s+mediated(?:\s*\(%?\))?|%\s*mediated|mediated\s*%|vaf(?:\s*\(%?\))?|mediation\s+ratio|p_?m(?:\s*\(%?\))?)$/i.test(
        h,
      ),
    );

    const ciPairs: Array<{ estCol: number; ciCol: number; llCol: number; ulCol: number }> = [];
    for (let c = 1; c < cleanH.length; c++) {
      const h = cleanH[c] ?? "";
      const isSingleCi =
        /^(?:9[059]%\s*(?:mc|monte\s+carlo|boot(?:strap)?|bca|bayesian)?\s*(?:ci|cri)|ci\s*95%|llci.*ulci|\[?ll.*ul\]?)$/i.test(
          h,
        );
      const isLl =
        /^(?:llci|ll|lower(?:\s*95%?\s*ci)?|bootllci|2\.5%|ci\s*low(?:er)?|lci)$/i.test(h) &&
        c + 1 < cleanH.length &&
        /^(?:ulci|ul|upper(?:\s*95%?\s*ci)?|bootulci|97\.5%|ci\s*high|ci\s*upper|uci)$/i.test(
          cleanH[c + 1] ?? "",
        );
      if (!isSingleCi && !isLl) continue;

      let matchedEst = -1;
      for (let k = c - 1; k >= Math.max(1, c - 3); k--) {
        const hk = cleanH[k] ?? "";
        if (isMedEstColHdr(hk)) {
          const between = cleanH.slice(k + 1, c);
          if (between.every((bh) => isMedAuxColHdr(bh))) {
            matchedEst = k;
          }
          break;
        }
        if (!isMedAuxColHdr(hk)) break;
      }
      if (matchedEst !== -1) {
        ciPairs.push({
          estCol: matchedEst,
          ciCol: isSingleCi ? c : -1,
          llCol: isLl ? c : -1,
          ulCol: isLl ? c + 1 : -1,
        });
      }
    }

    const hasHorizontalMed =
      (directCol !== -1 && indirectCol !== -1 && totalCol !== -1) ||
      (indirectCol !== -1 && totalCol !== -1 && pmCol !== -1);

    if (!hasHorizontalMed && ciPairs.length === 0) continue;

    const tblCtx = lines.slice(Math.max(0, i - 6), i + 2).join(" ");
    const isMedTable =
      /\b(?:mediat\w*|indirect\s+effect|cross[- ]level|multilevel|2-1-1|2-2-1|monte\s+carlo|bootstrap|vaf|proportion\s+mediated)\b/i.test(
        `${tblCtx} ${line}`,
      );
    if (!isMedTable) continue;
    const tblNonlinear =
      docIsNonlinear ||
      /\b(?:odds\s+ratio|hazard\s+ratio|logistic|logit|binary|probit|poisson|standardized.*unstandardized|unstandardized.*standardized)\b/i.test(
        tblCtx,
      );

    const horizRows: Array<{
      lbl: string;
      dir: NumVal | null;
      ind: NumVal | null;
      tot: NumVal | null;
      pm: NumVal | null;
      line: string;
    }> = [];

    let endRow = i + 1;
    for (let r = i + 1; r < Math.min(lines.length, i + 70); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      if (/^table\s+\d/i.test(rl.trim())) break;
      endRow = r;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const numCellCount = cells.filter((c) => parseLeadingNum(c) !== null).length;
      const subHdrKwCount = cells.filter((c) =>
        /^(?:effect|est(?:imate)?|b|β|beta|se|s\.?e\.?|boot\s*se|llci|ulci|bootllci|bootulci|9[059]%\s*ci|t|p|p[- ]?value|indirect|direct|total)$/i.test(
          c.trim(),
        ),
      ).length;
      if (numCellCount === 0 && subHdrKwCount >= 2) {
        endRow = r - 1;
        break;
      }
      const lbl = cells[0] || `Row ${r - i}`;

      if (hasHorizontalMed && !tblNonlinear) {
        if (
          !/^(?:difference|diff|contrast|comparison|index\s+of)/i.test(lbl) &&
          !/\b(?:se|s\.?e\.?|std\.?\s*err(?:or)?|boot\w*\s*se|9[059]%\s*ci|ci|p[- ]?val(?:ue)?|t[- ]?val(?:ue)?|z[- ]?val(?:ue)?)\b/i.test(
            lbl,
          )
        ) {
          const dir = directCol !== -1 ? parseLeadingNum(cells[directCol] ?? "") : null;
          const ind = indirectCol !== -1 ? parseLeadingNum(cells[indirectCol] ?? "") : null;
          const tot = totalCol !== -1 ? parseLeadingNum(cells[totalCol] ?? "") : null;
          const pm = pmCol !== -1 ? parseLeadingNum(cells[pmCol] ?? "") : null;
          if ((dir && ind && tot) || (ind && tot && pm)) {
            horizRows.push({ lbl, dir, ind, tot, pm, line: rl });
          }
        }
      }

      if (ciPairs.length > 0 && cells.length >= hdr.length) {
        for (const pair of ciPairs) {
          const est = parseLeadingNum(cells[pair.estCol] ?? "");
          let ci: CiBounds | null = null;
          if (pair.ciCol !== -1) ci = parseCiCell(cells[pair.ciCol] ?? "");
          else if (pair.llCol !== -1 && pair.ulCol !== -1) {
            const lo = parseNum((cells[pair.llCol] ?? "").replace(/([−–—-])\s+(?=\d|\.\d)/g, "-"));
            const hi = parseNum((cells[pair.ulCol] ?? "").replace(/([−–—-])\s+(?=\d|\.\d)/g, "-"));
            if (lo && hi) ci = { lo, hi };
          }
          if (!est || !ci) continue;
          if (ci.lo.val - ci.lo.halfUlp > ci.hi.val + ci.hi.halfUlp + 0.01) {
            const key = `org-med-tbl-inv:${i}:${lbl}:${pair.estCol}:${ci.lo.raw}:${ci.hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `org-med-tbl-ci-${findings.length + 1}`,
                detector: "org_mediation_vaf_indirect",
                label: `Inverted mediation CI in table (${lbl})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Estimate = ${est.raw}, CI [${ci.lo.raw}, ${ci.hi.raw}]`,
                computed: "CI lower bound must be ≤ upper bound",
                explanation: `Reported mediation confidence interval [${ci.lo.raw}, ${ci.hi.raw}] is inverted (lower bound > upper bound).`,
                assumption: "Applies to ordered Monte Carlo, bootstrap, Bayesian, or Wald CIs.",
              });
            }
          } else if (
            est.val + est.halfUlp < ci.lo.val - ci.lo.halfUlp - 0.015 ||
            est.val - est.halfUlp > ci.hi.val + ci.hi.halfUlp + 0.015
          ) {
            const ciAnchor = pair.ciCol !== -1 ? pair.ciCol : pair.llCol;
            let otherEstMatchesCi = false;
            for (let cIdx = Math.max(1, ciAnchor - 5); cIdx < ciAnchor; cIdx++) {
              if (cIdx === pair.estCol) continue;
              const ch = cleanH[cIdx] ?? "";
              if (isMedAuxColHdr(ch) || /^(?:r2|r²|f|df|n|vif|%)$/i.test(ch)) continue;
              const alt = parseLeadingNum(cells[cIdx] ?? "");
              if (!alt) continue;
              if (
                alt.val + alt.halfUlp >= ci.lo.val - ci.lo.halfUlp - 0.015 &&
                alt.val - alt.halfUlp <= ci.hi.val + ci.hi.halfUlp + 0.015
              ) {
                otherEstMatchesCi = true;
                break;
              }
            }
            if (otherEstMatchesCi) continue;
            const key = `org-med-tbl-out:${i}:${lbl}:${pair.estCol}:${est.raw}:${ci.lo.raw}:${ci.hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `org-med-tbl-ci-${findings.length + 1}`,
                detector: "org_mediation_vaf_indirect",
                label: `Mediation estimate lies outside its own CI (${lbl})`,
                severity: "CRITICAL",
                excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Estimate = ${est.raw}, CI [${ci.lo.raw}, ${ci.hi.raw}]`,
                computed: `Estimate must satisfy ${ci.lo.raw} ≤ est ≤ ${ci.hi.raw}`,
                explanation: `Reported mediation effect ${est.raw} falls strictly outside its own confidence interval [${ci.lo.raw}, ${ci.hi.raw}].`,
                assumption: "Applies when the estimate and CI column are on the same unstandardized or standardized scale.",
              });
            }
          }
        }
      }
    }

    if (horizRows.length > 0) {
      const groupedByTotDir = new Map<string, typeof horizRows>();
      for (const hr of horizRows) {
        if (hr.dir && hr.ind && hr.tot) {
          const gk = `${hr.tot.raw}|${hr.dir.raw}`;
          const list = groupedByTotDir.get(gk) ?? [];
          list.push(hr);
          groupedByTotDir.set(gk, list);
        }
      }
      for (const list of groupedByTotDir.values()) {
        const first = list[0];
        if (!first?.dir || !first.tot) continue;
        if (list.length === 1 && first.ind) {
          const sumVal = first.dir.val + first.ind.val;
          const sumLo = first.dir.val - first.dir.halfUlp + (first.ind.val - first.ind.halfUlp);
          const sumHi = first.dir.val + first.dir.halfUlp + (first.ind.val + first.ind.halfUlp);
          const gap = intervalGap(
            first.tot.val - first.tot.halfUlp,
            first.tot.val + first.tot.halfUlp,
            sumLo,
            sumHi,
          );
          const scale = Math.max(
            Math.abs(first.tot.val),
            Math.abs(first.dir.val) + Math.abs(first.ind.val),
            0.05,
          );
          if (gap > Math.max(0.025, 0.04 * scale)) {
            const key = `org-med-hsum:${i}:${first.lbl}:${first.dir.raw}:${first.ind.raw}:${first.tot.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const dp = Math.max(first.dir.decimals, first.ind.decimals, first.tot.decimals, 3);
              findings.push({
                id: `org-med-sum-${findings.length + 1}`,
                detector: "org_mediation_vaf_indirect",
                label: `Horizontal mediation Total ≠ Direct + Indirect (${first.lbl})`,
                severity: gap > 0.08 ? "CRITICAL" : "HIGH",
                excerpt: first.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Direct = ${first.dir.raw}, Indirect = ${first.ind.raw}, Total = ${first.tot.raw}`,
                computed: `Direct + Indirect = ${sumVal.toFixed(dp)} (interval [${sumLo.toFixed(dp)}, ${sumHi.toFixed(dp)}])`,
                explanation: `In linear single- or multilevel mediation, Total effect = Direct + Indirect = ${first.dir.raw} + ${first.ind.raw} = ${sumVal.toFixed(dp)}, contradicting reported Total = ${first.tot.raw}.`,
                assumption: "Applies to linear mediation tables where Direct, Indirect, and Total are on the same scale with identical covariates.",
              });
            }
          }
        } else if (list.length >= 2) {
          const indSum = list.reduce((s, r) => s + (r.ind?.val ?? 0), 0);
          const indHalf = list.reduce((s, r) => s + (r.ind?.halfUlp ?? 0), 0);
          const sumVal = first.dir.val + indSum;
          const sumLo = first.dir.val - first.dir.halfUlp + (indSum - indHalf);
          const sumHi = first.dir.val + first.dir.halfUlp + (indSum + indHalf);
          const gap = intervalGap(
            first.tot.val - first.tot.halfUlp,
            first.tot.val + first.tot.halfUlp,
            sumLo,
            sumHi,
          );
          const scale = Math.max(Math.abs(first.tot.val), Math.abs(first.dir.val) + Math.abs(indSum), 0.05);
          if (gap > Math.max(0.03, 0.05 * scale)) {
            const key = `org-med-hpar:${i}:${first.dir.raw}:${indSum.toFixed(4)}:${first.tot.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const dp = Math.max(first.dir.decimals, first.tot.decimals, 3);
              findings.push({
                id: `org-med-sum-${findings.length + 1}`,
                detector: "org_mediation_vaf_indirect",
                label: `Parallel horizontal mediation Total ≠ Direct + Σ Indirect (${list.length} paths)`,
                severity: gap > 0.08 ? "CRITICAL" : "HIGH",
                excerpt: first.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Direct = ${first.dir.raw}, Σ Indirect (${list.length} paths) = ${indSum.toFixed(dp)}, Total = ${first.tot.raw}`,
                computed: `Direct + Σ Indirect = ${sumVal.toFixed(dp)}`,
                explanation: `Across ${list.length} parallel mediation paths sharing Direct = ${first.dir.raw} and Total = ${first.tot.raw}, Direct + Σ Indirect = ${sumVal.toFixed(dp)}, contradicting Total = ${first.tot.raw}.`,
                assumption: "Applies when all parallel indirect paths between the same X and Y are listed in the table.",
              });
            }
          }
        }
      }

      for (const hr of horizRows) {
        if (hr.ind && hr.tot && hr.pm && Math.abs(hr.tot.val) >= 0.03) {
          const sameSign =
            Math.sign(hr.ind.val) === Math.sign(hr.tot.val) &&
            (hr.dir === null ||
              Math.abs(hr.dir.val) < 0.005 ||
              Math.sign(hr.dir.val) === Math.sign(hr.tot.val));
          if (sameSign && hr.pm.val > 0) {
            const pmIsPct =
              hr.pm.isPercent || /%|vaf/i.test(cleanH[pmCol] ?? "") || Math.abs(hr.pm.val) > 1.05;
            const repProp = pmIsPct ? hr.pm.val / 100 : hr.pm.val;
            const repHalf = pmIsPct ? hr.pm.halfUlp / 100 : hr.pm.halfUlp;
            const expProp = computeProportionMediated(hr.ind.val, hr.tot.val);
            const indLo = Math.abs(hr.ind.val) - hr.ind.halfUlp;
            const indHi = Math.abs(hr.ind.val) + hr.ind.halfUlp;
            const totLo = Math.max(1e-6, Math.abs(hr.tot.val) - hr.tot.halfUlp);
            const totHi = Math.abs(hr.tot.val) + hr.tot.halfUlp;
            const expLo = Math.max(0, indLo) / totHi;
            const expHi = indHi / totLo;
            const gap = intervalGap(repProp - repHalf, repProp + repHalf, expLo, expHi);
            if (gap > Math.max(0.04, 0.06 * Math.abs(expProp))) {
              const key = `org-med-pm:${i}:${hr.lbl}:${hr.ind.raw}:${hr.tot.raw}:${hr.pm.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `org-med-pm-${findings.length + 1}`,
                  detector: "org_mediation_vaf_indirect",
                  label: `Proportion mediated contradicts Indirect / Total (${hr.lbl})`,
                  severity: gap > 0.12 ? "CRITICAL" : "HIGH",
                  excerpt: hr.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `Indirect = ${hr.ind.raw}, Total = ${hr.tot.raw}, PM = ${hr.pm.raw}${pmIsPct ? "%" : ""}`,
                  computed: `Indirect / Total = ${(expProp * 100).toFixed(1)}% (${expProp.toFixed(3)})`,
                  explanation: `For consistent mediation, proportion mediated PM = Indirect / Total = ${hr.ind.raw} / ${hr.tot.raw} = ${(expProp * 100).toFixed(1)}%, contradicting reported ${hr.pm.raw}${pmIsPct ? "%" : ""}.`,
                  assumption: "Applies to consistent (non-suppression) linear mediation models.",
                  proof: buildVerifiedProof("ratio", [hr.ind.val, hr.tot.val], repProp.toFixed(Math.max(hr.pm.decimals, 4))),
                });
              }
            }
          }
        }
      }
    }

    i = Math.max(i, endRow);
  }

  return findings;
}

export function scanOrgSelectionAdverseImpact(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  const hasSelDocCue =
    /\b(?:adverse\s+impact|disparate\s+impact|selection\s+ratio|four[- ]fifths\s+rule|4\/5(?:ths)?\s+rule|impact\s+ratio|hiring\s+rate|pass\s+rate|personnel\s+selection)\b/i.test(
      norm,
    );
  if (!hasSelDocCue) return findings;

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;
    const cleanH = hdr.map(cleanHdr);

    const appliedCol = cleanH.findIndex((h) =>
      /^(?:applied|applicants|n\s*applied|total\s*applicants|candidates|n\s*\(applied\)|tested|n\s*tested)$/i.test(
        h,
      ),
    );
    const selectedCol = cleanH.findIndex((h) =>
      /^(?:selected|hired|passed|admitted|n\s*selected|n\s*hired|n\s*passed|offers)$/i.test(h),
    );
    const srCol = cleanH.findIndex((h) =>
      /^(?:sr|selection\s+ratio|selection\s+rate(?:\s*\(%?\))?|hiring\s+rate(?:\s*\(%?\))?|pass\s+rate(?:\s*\(%?\))?|offer\s+rate(?:\s*\(%?\))?)$/i.test(
        h,
      ),
    );
    const airCol = cleanH.findIndex((h) =>
      /^(?:air|ai\s*ratio|adverse\s+impact(?:\s+ratio)?|impact\s+ratio|disparate\s+impact(?:\s+ratio)?|di\s*ratio|ir)$/i.test(
        h,
      ),
    );

    if (srCol === -1 && airCol === -1) continue;

    const tblCtx = lines.slice(Math.max(0, i - 6), i + 2).join(" ");
    const hasTableCue =
      /\b(?:adverse\s+impact|disparate\s+impact|selection\s+ratio|selection\s+rate|hiring\s+rate|pass\s+rate|impact\s+ratio|four[- ]fifths|applicant|hiring|personnel)\b/i.test(
        `${tblCtx} ${line}`,
      );
    if (!hasTableCue) continue;

    const rows: Array<{
      label: string;
      applied: NumVal | null;
      selected: NumVal | null;
      sr: NumVal | null;
      air: NumVal | null;
      line: string;
    }> = [];
    let endRow = i + 1;

    for (let r = i + 1; r < Math.min(lines.length, i + 70); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      if (/^table\s+\d/i.test(rl.trim())) break;
      endRow = r;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const numCellCount = cells.filter((c) => parseLeadingNum(c) !== null).length;
      const subHdrKwCount = cells.filter((c) =>
        /^(?:effect|est(?:imate)?|b|β|beta|se|s\.?e\.?|boot\s*se|llci|ulci|bootllci|bootulci|9[059]%\s*ci|t|p|p[- ]?value|indirect|direct|total)$/i.test(
          c.trim(),
        ),
      ).length;
      if (numCellCount === 0 && subHdrKwCount >= 2) {
        endRow = r - 1;
        break;
      }
      const lbl = cells[0] || `Row ${r - i}`;
      const applied = appliedCol !== -1 ? parseLeadingNum(cells[appliedCol] ?? "") : null;
      const selected = selectedCol !== -1 ? parseLeadingNum(cells[selectedCol] ?? "") : null;
      const sr = srCol !== -1 ? parseLeadingNum(cells[srCol] ?? "") : null;
      const air = airCol !== -1 ? parseLeadingNum(cells[airCol] ?? "") : null;
      if (!sr && !air) continue;
      rows.push({ label: lbl, applied, selected, sr, air, line: rl });
    }

    if (rows.length === 0) {
      i = Math.max(i, endRow);
      continue;
    }

    const srHdrIsPct = srCol !== -1 && /%|percent|rate/i.test(cleanH[srCol] ?? "");
    const srIsPct =
      srHdrIsPct && rows.some((r) => r.sr !== null && (r.sr.isPercent || r.sr.val > 1.01));

    const validSrs: Array<{ label: string; srProp: number; srHalf: number }> = [];

    for (const row of rows) {
      if (row.sr) {
        const isRowPct = row.sr.isPercent || (srIsPct && row.sr.val > 1.005);
        const srProp = isRowPct ? row.sr.val / 100 : row.sr.val;
        const srHalf = isRowPct ? row.sr.halfUlp / 100 : row.sr.halfUlp;
        if (srProp < -0.005 || srProp > 1.005) {
          const key = `sel-sr-bnd:${i}:${row.label}:${row.sr.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `org-sel-sr-bnd-${findings.length + 1}`,
              detector: "org_selection_adverse_impact",
              label: `Impossible selection ratio outside [0, 1] (${row.label})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `SR = ${row.sr.raw}${isRowPct ? "%" : ""}`,
              computed: "Selection ratio SR = selected / applied must lie in [0, 1] ([0%, 100%])",
              explanation: `Reported selection ratio ${row.sr.raw}${isRowPct ? "%" : ""} falls outside the valid probability range [0, 1].`,
              assumption: "Applies to selection ratio / pass rate columns.",
            });
          }
        } else {
          validSrs.push({ label: row.label, srProp, srHalf });
        }

        if (
          row.applied &&
          row.selected &&
          Number.isInteger(row.applied.val) &&
          Number.isInteger(row.selected.val) &&
          row.applied.val >= 5 &&
          row.selected.val >= 0
        ) {
          if (row.selected.val > row.applied.val) {
            const key = `sel-cnt-gt:${i}:${row.label}:${row.selected.raw}:${row.applied.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `org-sel-cnt-${findings.length + 1}`,
                detector: "org_selection_adverse_impact",
                label: `Selected count exceeds applicant count (${row.label})`,
                severity: "CRITICAL",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `Selected = ${row.selected.raw}, Applied = ${row.applied.raw}`,
                computed: "n_selected ≤ n_applied always",
                explanation: `Number selected (${row.selected.raw}) strictly exceeds number of applicants (${row.applied.raw}).`,
                assumption: "Applies when selected candidates are drawn from the reported applicant pool.",
              });
            }
          } else {
            const expSr = computeSelectionRatio(row.selected.val, row.applied.val);
            const gap = Math.abs(srProp - expSr);
            if (gap > Math.max(srHalf + 0.015, 0.02)) {
              const key = `sel-sr-calc:${i}:${row.label}:${row.selected.raw}:${row.applied.raw}:${row.sr.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `org-sel-sr-${findings.length + 1}`,
                  detector: "org_selection_adverse_impact",
                  label: `Selection ratio contradicts Selected / Applied (${row.label})`,
                  severity: gap > 0.05 ? "CRITICAL" : "HIGH",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `Selected = ${row.selected.raw}, Applied = ${row.applied.raw}, SR = ${row.sr.raw}${isRowPct ? "%" : ""}`,
                  computed: `SR = ${row.selected.raw} / ${row.applied.raw} = ${isRowPct ? `${(expSr * 100).toFixed(1)}%` : expSr.toFixed(3)}`,
                  explanation: `Exact selection ratio is ${row.selected.raw} / ${row.applied.raw} = ${expSr.toFixed(3)}, contradicting printed ${row.sr.raw}${isRowPct ? "%" : ""}.`,
                  assumption: "Applies to unweighted selection counts n_selected / n_applied.",
                  proof: buildVerifiedProof("ratio", [row.selected.val, row.applied.val], srProp.toFixed(Math.max(row.sr.decimals, 4))),
                });
              }
            }
          }
        }
      }

      if (row.air && row.air.val < -0.005) {
        const key = `sel-air-neg:${i}:${row.label}:${row.air.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `org-sel-air-neg-${findings.length + 1}`,
            detector: "org_selection_adverse_impact",
            label: `Impossible negative Adverse Impact Ratio (${row.label})`,
            severity: "CRITICAL",
            excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `AIR = ${row.air.raw}`,
            computed: "AIR = SR_focal / SR_ref ≥ 0 always",
            explanation: `Adverse Impact Ratio is a ratio of two non-negative selection ratios and cannot be negative (reported ${row.air.raw}).`,
            assumption: "Applies to Adverse Impact Ratio (AIR / disparate impact ratio) columns.",
          });
        }
      }
    }

    if (airCol !== -1 && srCol !== -1 && validSrs.length >= 2) {
      const refCandidates = validSrs.filter((x) => x.srProp > 0.01);
      if (refCandidates.length >= 2) {
        const maxSr = Math.max(...refCandidates.map((x) => x.srProp));
        for (const row of rows) {
          if (!row.sr || !row.air || row.air.val < 0) continue;
          const isRowPct = row.sr.isPercent || (srIsPct && row.sr.val > 1.005);
          const srProp = isRowPct ? row.sr.val / 100 : row.sr.val;
          const srHalf = isRowPct ? row.sr.halfUlp / 100 : row.sr.halfUlp;
          if (srProp < 0 || srProp > 1) continue;
          const airIsPct = row.air.isPercent || /%/.test(cleanH[airCol] ?? "");
          const airVal = airIsPct ? row.air.val / 100 : row.air.val;
          const airHalf = airIsPct ? row.air.halfUlp / 100 : row.air.halfUlp;

          let bestGap = Number.POSITIVE_INFINITY;
          for (const ref of refCandidates) {
            if (ref.label === row.label) {
              const selfGap = Math.abs(airVal - 1);
              if (selfGap <= airHalf + 0.015) bestGap = 0;
              continue;
            }
            const srLo = Math.max(0, srProp - srHalf);
            const srHi = srProp + srHalf;
            const refLo = Math.max(1e-6, ref.srProp - ref.srHalf);
            const refHi = ref.srProp + ref.srHalf;
            const airLo = srLo / refHi;
            const airHi = srHi / refLo;
            const g = intervalGap(airVal - airHalf, airVal + airHalf, airLo, airHi);
            if (g < bestGap) bestGap = g;
          }
          if (bestGap > Math.max(0.035, 0.05 * Math.max(airVal, 0.5))) {
            const expMax = computeAdverseImpactRatio(srProp, maxSr);
            const key = `sel-air-calc:${i}:${row.label}:${row.sr.raw}:${row.air.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `org-sel-air-${findings.length + 1}`,
                detector: "org_selection_adverse_impact",
                label: `Adverse Impact Ratio contradicts SR_focal / SR_ref (${row.label})`,
                severity: bestGap > 0.1 ? "CRITICAL" : "HIGH",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `SR = ${row.sr.raw}${isRowPct ? "%" : ""}, AIR = ${row.air.raw}${airIsPct ? "%" : ""}`,
                computed: `SR / max(SR) = ${expMax.toFixed(3)} (incompatible with every reference SR in table)`,
                explanation: `Adverse Impact Ratio (AIR = SR_focal / SR_ref) for ${row.label} (${row.air.raw}) does not match SR / SR_ref for any group's selection ratio in the table (vs. max SR = ${maxSr.toFixed(3)}, expected ${expMax.toFixed(3)}).`,
                assumption: "Applies when AIR is computed from the co-reported selection ratios in the same table.",
              });
            }
          }
        }
      }
    }

    i = Math.max(i, endRow);
  }

  return findings;
}

export function scanFieldOrgPsych(text: string): AdvancedFinding[] {
  if (!text || text.length < 20) return [];
  return [
    ...scanOrgRsaPolynomial(text),
    ...scanOrgRelativeWeights(text),
    ...scanOrgHunterSchmidtVg(text),
    ...scanOrgRwgAgreementBounds(text),
    ...scanOrgMediationVafIndirect(text),
    ...scanOrgSelectionAdverseImpact(text),
  ];
}
