import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";
import { parseTablesFromText, type ParsedTextTable } from "./clinical-tables";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

interface CiBounds {
  lo: number;
  hi: number;
  loRaw: string;
  hiRaw: string;
  loHalf: number;
  hiHalf: number;
}

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f\u2008]/g, " ")
    .replace(/[−–—‐‑]/g, "-")
    .replace(/(?<=\d)[\u2013\u2014](?=\d)/g, "-");
}

function parseStrictNum(raw: string): NumVal | null {
  let s = raw
    .trim()
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/[−–—‐‑]/g, "-")
    .replace(/^(?:US|AU|CA|NZ|INT|HK|SG)?[$€£¥₹₩]\s*/i, "")
    .replace(/^(?:USD|EUR|GBP|CAD|AUD|CNY|RMB|JPY|INR|CHF|SEK|NOK|DKK|BRL|ZAR)\s+/i, "")
    .replace(/\s*[*†‡§¶#]+$/, "")
    .replace(/\s+[a-d]$/, "")
    .trim();
  if (!s || /^[<>≤≥]/.test(s)) return null;
  if (/^-?\d{1,3},\d{3}(?:,\d{3})*(?:\.\d+)?%?$/.test(s)) {
    s = s.replace(/,/g, "");
  } else if (/^-?\d{1,3},\d{4}(?:\.\d+)?%?$/.test(s)) {
    s = s.replace(/,/g, "");
  } else if (/^-?0,\d+%?$/.test(s)) {
    s = s.replace(",", ".");
  }
  const m = s.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?$/);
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
  const direct = parseStrictNum(raw);
  if (direct) return direct;
  const s = raw
    .trim()
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/[−–—‐‑]/g, "-")
    .replace(/^(?:US|AU|CA|NZ|INT|HK|SG)?[$€£¥₹₩]\s*/i, "")
    .replace(/^(?:USD|EUR|GBP|CAD|AUD|CNY|RMB|JPY|INR|CHF)\s+/i, "");
  if (!s || /^[<>≤≥]/.test(s)) return null;
  const m = s.match(
    /^([+-]?(?:\d{1,3}(?:,\d{3,4})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡]+)?(?:\s*[[(;/±]|$)/,
  );
  if (!m?.[1]) return null;
  return parseStrictNum(`${m[1]}${m[2] ?? ""}`);
}

function parseCiCell(raw: string): CiBounds | null {
  const s = raw
    .trim()
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/[−–—‐‑]/g, "-");
  if (!s) return null;
  if (parseStrictNum(s) !== null) return null;
  const m = s.match(
    /([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(?:\s*(?:,\s+|;\s*)|\s+(?:to|-)\s+|(?<=\d)-(?=-?\d))(?:(?:(?:US|INT)[$€£¥]?|[$€£¥])\s*)?([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)/,
  );
  if (!m?.[1] || !m[2]) return null;
  const loNum = parseStrictNum(m[1]);
  const hiNum = parseStrictNum(m[2]);
  if (!loNum || !hiNum || loNum.val >= hiNum.val) return null;
  return {
    lo: loNum.val,
    hi: hiNum.val,
    loRaw: loNum.raw,
    hiRaw: hiNum.raw,
    loHalf: loNum.halfUlp,
    hiHalf: hiNum.halfUlp,
  };
}

function isCountPctCell(raw: string): boolean {
  const s = raw.trim().replace(/[\u00a0\u2009\u202f]/g, " ");
  return /^\d{1,3}(?:,\d{3})*\s*\(\s*\d+(?:\.\d+)?\s*%?\s*\)$/.test(s) || /^\d+\s*\(\s*\d+(?:\.\d+)?\s*%?\s*\)$/.test(s);
}

function isUnitScale100CiMatch(est: number, lo: number, hi: number): boolean {
  const scaledDown = est / 100;
  if (scaledDown >= lo - 0.005 && scaledDown <= hi + 0.005) return true;
  const scaledUp = est * 100;
  if (scaledUp >= lo - 0.5 && scaledUp <= hi + 0.5) return true;
  return false;
}

function parseEstWithInlineCi(raw: string): { est: NumVal; ci: CiBounds } | null {
  const s = raw
    .trim()
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/[−–—‐‑]/g, "-");
  if (s.includes("±")) return null;
  const m = s.match(
    /^((?:US|INT)?[$€£¥]?\s*[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(?:\s*%)?(?:\s*[*†‡]+)?\s*([[(]\s*(?:9[059]%\s*(?:CI|CrI)\s*[:=]?\s*)?(?:US|INT)?[$€£¥]?\s*[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s*(?:,\s+|;\s*)|\s+(?:to|-)\s+)(?:(?:US|INT)?[$€£¥]?\s*)?[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s*%)?\s*[\])])$/i,
  );
  if (!m?.[1] || !m[2]) return null;
  const est = parseStrictNum(m[1]);
  const ci = parseCiCell(m[2]);
  if (!est || !ci) return null;
  return { est, ci };
}

function isSpanningRow(row: string[]): boolean {
  const nonEmpty = row.filter((c) => c.trim().length > 0);
  return nonEmpty.length <= 1;
}

function resolveTableHeaders(tbl: ParsedTextTable): { headers: string[]; startRow: number } {
  const r0 = tbl.rows[0];
  if (!r0 || r0.length < 2) return { headers: tbl.headers, startRow: 0 };
  const numericInR0 = r0.filter((c) => parseStrictNum(c) !== null).length;
  const nonEmptyR0 = r0.filter((c) => c.trim().length > 0).length;
  const hasSubKeywords = r0.some((c) =>
    /\b(?:pre|post|before|after|baseline|follow|diff|change|delta|Δ|did|cost|qaly|daly|lyg|icer|effect|explained|unexplained|endowment|coef\w*|elasticity|ci|contrib\w*|vif|tol\w*|r2|r²|se|s\.e\.|std\.?\s*err|standard\s+error|p[- ]?val\w*|t[- ]?stat|f[- ]?stat|first|reduced|wald|iv|2sls|share|hhi|cr4|cr8|palma|95%)\b/i.test(
      c,
    ),
  );
  if (numericInR0 === 0 && nonEmptyR0 >= 2 && hasSubKeywords) {
    let carry = "";
    const merged = r0.map((sub, idx) => {
      const top = (tbl.headers[idx] ?? "").trim();
      if (top) carry = top;
      const effTop = top || (idx > 0 ? carry : "");
      const bot = sub.trim();
      if (effTop && bot && effTop.toLowerCase() !== bot.toLowerCase()) {
        return `${effTop} ${bot}`;
      }
      return bot || effTop;
    });
    return { headers: merged, startRow: 1 };
  }
  return { headers: tbl.headers, startRow: 0 };
}

function extractUnitMultiplier(text: string): number {
  const s = text.replace(/,/g, "").replace(/\s+/g, " ");
  if (/\b(?:billions?|bn)\b|×\s*10\s*\^?\s*9|10⁹/i.test(s)) return 1_000_000_000;
  if (/\b(?:millions?|mn)\b|\(\$m\)|×\s*10\s*\^?\s*6|10⁶/i.test(s)) return 1_000_000;
  if (/\b(?:thousands?)\b|\(\$?1,?000s?\)|\(\$k\)|\b000s?\b|×\s*10\s*\^?\s*3|10³|\(1000\)/i.test(s)) {
    return 1_000;
  }
  return 1;
}

export function computeDid2x2(
  treatPre: number,
  treatPost: number,
  ctrlPre: number,
  ctrlPost: number,
): { deltaTreat: number; deltaCtrl: number; did: number } {
  if (
    !Number.isFinite(treatPre) ||
    !Number.isFinite(treatPost) ||
    !Number.isFinite(ctrlPre) ||
    !Number.isFinite(ctrlPost)
  ) {
    return { deltaTreat: Number.NaN, deltaCtrl: Number.NaN, did: Number.NaN };
  }
  const deltaTreat = treatPost - treatPre;
  const deltaCtrl = ctrlPost - ctrlPre;
  return { deltaTreat, deltaCtrl, did: deltaTreat - deltaCtrl };
}

export function computeWaldIv(reducedForm: number, firstStage: number): number {
  if (!Number.isFinite(reducedForm) || !Number.isFinite(firstStage) || firstStage === 0) {
    return Number.NaN;
  }
  return reducedForm / firstStage;
}

export function computeFirstStageF(tStat: number): number {
  if (!Number.isFinite(tStat)) return Number.NaN;
  return tStat * tStat;
}

export function computeOlsAdjustedR2(r2: number, n: number, k: number): number {
  if (
    !Number.isFinite(r2) ||
    !Number.isInteger(n) ||
    !Number.isInteger(k) ||
    k < 1 ||
    n <= k + 1
  ) {
    return Number.NaN;
  }
  return 1 - ((1 - r2) * (n - 1)) / (n - k - 1);
}

export function computeVifFromTolerance(tolerance: number): number {
  if (!Number.isFinite(tolerance) || tolerance <= 0 || tolerance > 1) return Number.NaN;
  return 1 / tolerance;
}

export function computeToleranceFromVif(vif: number): number {
  if (!Number.isFinite(vif) || vif < 1) return Number.NaN;
  return 1 / vif;
}

export function computeHhi(shares: readonly number[], isPercentScale = false): number {
  if (shares.length === 0) return Number.NaN;
  let sum = 0;
  for (const s of shares) {
    if (!Number.isFinite(s) || s < 0) return Number.NaN;
    sum += s * s;
  }
  return isPercentScale ? sum : sum;
}

export function computeHhiLowerBound(n: number, isPercentScale = false): number {
  if (!Number.isInteger(n) || n < 1) return Number.NaN;
  return (isPercentScale ? 10000 : 1) / n;
}

export function computePalmaRatio(top10Share: number, bottom40Share: number): number {
  if (!Number.isFinite(top10Share) || !Number.isFinite(bottom40Share) || bottom40Share <= 0) {
    return Number.NaN;
  }
  return top10Share / bottom40Share;
}

export function computeIcer(deltaCost: number, deltaEffect: number): number {
  if (!Number.isFinite(deltaCost) || !Number.isFinite(deltaEffect) || deltaEffect === 0) {
    return Number.NaN;
  }
  return deltaCost / deltaEffect;
}

export function computeOaxacaTotal(
  explained: number,
  unexplained: number,
  interaction = 0,
): number {
  if (!Number.isFinite(explained) || !Number.isFinite(unexplained) || !Number.isFinite(interaction)) {
    return Number.NaN;
  }
  return explained + unexplained + interaction;
}

export function computeWagstaffContribution(elasticity: number, ci: number): number {
  if (!Number.isFinite(elasticity) || !Number.isFinite(ci)) return Number.NaN;
  return elasticity * ci;
}

function isTreatHdr(h: string): boolean {
  return (
    /\b(?:treat(?:ed|ment)?|intervention|exposed|policy|reform|program(?:me)?|case|pilot|experimental|study\s+group)\b/i.test(
      h,
    ) && !/\b(?:control|comparison|unexposed|untreated|non[- ]?(?:treat|intervention|pilot))\b/i.test(h)
  );
}

function isCtrlHdr(h: string): boolean {
  return /\b(?:control|comparison|unexposed|untreated|non[- ]?(?:treat|intervention|pilot|exposed|reform)|reference\s+group)\b/i.test(
    h,
  );
}

function isPreHdr(h: string): boolean {
  return (
    /\b(?:pre(?:[- ]?(?:period|intervention|policy|reform|test|treatment))?|before|baseline|t0|wave\s*1)\b/i.test(
      h,
    ) && !/\b(?:post|after|follow[- ]?up|diff|change|delta)\b/i.test(h)
  );
}

function isPostHdr(h: string): boolean {
  return (
    /\b(?:post(?:[- ]?(?:period|intervention|policy|reform|test|treatment))?|after|follow[- ]?up|endline|t1|wave\s*2)\b/i.test(
      h,
    ) && !/\b(?:pre|before|baseline|diff|change|delta)\b/i.test(h)
  );
}

function isDiffHdr(h: string): boolean {
  return (
    /\b(?:diff(?:erence)?|change|delta|post\s*-\s*pre|pre\s*-\s*post|net\s+change)\b|^Δ$/i.test(h) &&
    !/\b(?:did|d-i-d|difference[- ]in[- ]difference|p[\s-]*val|se|sd|ci|95%)\b/i.test(h)
  );
}

function isPureCiHeader(h: string): boolean {
  const s = h.trim();
  return (
    /^(?:9[059]\s*%\s*(?:ci|ui|cri)|ci|ui|cri|confidence\s+interval|credible\s+interval|uncertainty\s+interval)(?:\s*\([^)]*\))?$/i.test(
      s,
    ) ||
    /^(?:net\s+effect|did|estimate|icer)\s+9[059]\s*%\s*(?:ci|ui|cri|confidence\s+interval)$/i.test(s)
  );
}

function isDidHdr(h: string): boolean {
  return (
    /(?:difference[- ]in[- ]difference(?:s)?|d-i-d|net\s+effect|net\s+did|\bdd\s*(?:estimate|effect)\b|\bdid\s*(?:estimate|effect|model|%|pp|\(|,)|^(?:unadjusted\s+|adjusted\s+|crude\s+|raw\s+)?did(?:\s+[a-d])?$)/i.test(
      h.trim(),
    ) &&
    !/\b(?:p[- ]?val|se|s\.e\.|std\.?\s*err|t[- ]?stat|z[- ]?stat|ci|95%|who\s+did|did\s+not)\b/i.test(
      h,
    )
  );
}

export function scanEconDid2x2Closure(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/difference[- ]in[- ]difference|\bdid\b|\bdd\b\s*(?:estimate|effect)|quasi[- ]?experimental|pre[- ]?(?:and|\/|to)[- ]?post/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const tables = parseTablesFromText(norm);
  const ADJUSTED_DID_RE =
    /\b(?:adjusted|a[\s-]?did|regression|model(?:ed|led)?|covariate|multivaria\w*|weighted|iptw|ipw|psm|propensity|matched|twfe|staggered|fixed[\s-]*effect|gee|mixed[\s-]*effect|glm|poisson|negative\s+binomial|logistic|odds\s+ratio|\bor\b|\baor\b|\birr\b|\bhr\b|\brr\b|ratio\s+of\s+ratios|relative\s+(?:change|effect|diff)|percent(?:age)?\s+change|log[\s-]*transformed|predicted|marginal)\b/i;

  for (const tbl of tables) {
    const { headers, startRow } = resolveTableHeaders(tbl);
    const tblCtx = `${tbl.caption} ${headers.join(" ")}`;
    if (!/difference[- ]in[- ]difference|\bdid\b|pre|before|baseline/i.test(tblCtx)) continue;

    let treatPreCol = -1;
    let treatPostCol = -1;
    let treatDiffCol = -1;
    let ctrlPreCol = -1;
    let ctrlPostCol = -1;
    let ctrlDiffCol = -1;
    let didCol = -1;
    let didCiCol = -1;

    for (let c = 1; c < headers.length; c++) {
      const h = (headers[c] ?? "").trim();
      if (!h) continue;
      if (isDidHdr(h) && didCol === -1) {
        didCol = c;
      } else if (
        didCol !== -1 &&
        didCiCol === -1 &&
        c === didCol + 1 &&
        isPureCiHeader(h)
      ) {
        didCiCol = c;
      } else if (isTreatHdr(h)) {
        if (isPreHdr(h) && treatPreCol === -1) treatPreCol = c;
        else if (isPostHdr(h) && treatPostCol === -1) treatPostCol = c;
        else if (isDiffHdr(h) && treatDiffCol === -1) treatDiffCol = c;
      } else if (isCtrlHdr(h)) {
        if (isPreHdr(h) && ctrlPreCol === -1) ctrlPreCol = c;
        else if (isPostHdr(h) && ctrlPostCol === -1) ctrlPostCol = c;
        else if (isDiffHdr(h) && ctrlDiffCol === -1) ctrlDiffCol = c;
      }
    }

    if (didCol !== -1) {
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || row.length !== headers.length || didCol >= row.length || isSpanningRow(row)) {
          continue;
        }
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
        if (/\b(?:m\s*\(\s*sd\s*\)|mean\s*\(\s*sd\s*\)|n\s*\(\s*%\s*\)|iqr|median)\b/i.test(rowLabel)) {
          continue;
        }
        const didCell = (row[didCol] ?? "").trim();
        if (isCountPctCell(didCell) || didCell.includes("±")) continue;
        const inlineCi = parseEstWithInlineCi(didCell);
        const adjCi = didCiCol !== -1 && didCiCol < row.length ? parseCiCell(row[didCiCol] ?? "") : null;
        const estNum = inlineCi ? inlineCi.est : parseLeadingNum(didCell);
        const ci = inlineCi ? inlineCi.ci : adjCi;
        if (estNum && ci && !isUnitScale100CiMatch(estNum.val, ci.lo, ci.hi)) {
          const tol = estNum.halfUlp + Math.max(ci.loHalf, ci.hiHalf) + 0.01;
          if (estNum.val < ci.lo - tol || estNum.val > ci.hi + tol) {
            const key = `did-ci:${tbl.id}:${rIdx}:${estNum.raw}:${ci.loRaw}:${ci.hiRaw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `econ-did-ci-${findings.length + 1}`,
                detector: "econ_did_2x2_closure",
                label: `DiD point estimate falls outside its printed 95% CI (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: `${tbl.id} · ${rowLabel}: DiD=${estNum.raw}, 95% CI=[${ci.loRaw}, ${ci.hiRaw}]`,
                reported: `DiD = ${estNum.raw} (95% CI: ${ci.loRaw} to ${ci.hiRaw})`,
                computed: `Point estimate must lie inside [${ci.loRaw}, ${ci.hiRaw}]`,
                explanation: `The printed Difference-in-Differences estimate (${estNum.raw}) lies strictly outside its own reported 95% confidence interval [${ci.loRaw}, ${ci.hiRaw}].`,
                assumption:
                  "Applies when the DiD estimate and 95% CI refer to the same estimator and scale.",
              });
            }
          }
        }
      }
    }

    const checkGroupDiff = (
      groupName: string,
      preCol: number,
      postCol: number,
      diffCol: number,
    ) => {
      if (preCol === -1 || postCol === -1 || diffCol === -1) return;
      const diffHdr = headers[diffCol] ?? "";
      if (/\b(?:%|percent|relative|ratio|adjusted|log|p[\s-]*val)\b/i.test(diffHdr)) return;
      if (ADJUSTED_DID_RE.test(diffHdr)) return;

      interface DiffRow {
        rIdx: number;
        rowLabel: string;
        pre: NumVal;
        post: NumVal;
        diff: NumVal;
      }
      const parsed: DiffRow[] = [];
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || Math.max(preCol, postCol, diffCol) >= row.length || isSpanningRow(row)) continue;
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
        if (/\b(?:n\b|sample\s+size|observations?|p[\s-]*val|r2|r²)\b/i.test(rowLabel)) continue;
        const preCell = (row[preCol] ?? "").trim();
        const postCell = (row[postCol] ?? "").trim();
        const diffCell = (row[diffCol] ?? "").trim();
        if (isCountPctCell(preCell) || isCountPctCell(postCell)) continue;
        const pre = parseLeadingNum(preCell);
        const post = parseLeadingNum(postCell);
        const diff = parseLeadingNum(diffCell);
        if (!pre || !post || !diff) continue;
        if (!pre.isPercent && !post.isPercent && diff.isPercent) continue;
        parsed.push({ rIdx, rowLabel, pre, post, diff });
      }
      if (parsed.length === 0) return;

      let posMatches = 0;
      let negMatches = 0;
      let absMatches = 0;
      for (const r of parsed) {
        const dPos = r.post.val - r.pre.val;
        const dNeg = r.pre.val - r.post.val;
        const tol = r.pre.halfUlp + r.post.halfUlp + r.diff.halfUlp + 0.02;
        if (Math.abs(r.diff.val - dPos) <= tol) posMatches++;
        if (Math.abs(r.diff.val - dNeg) <= tol) negMatches++;
        if (Math.abs(r.diff.val - Math.abs(dPos)) <= tol) absMatches++;
      }
      if (parsed.length >= 2 && Math.max(posMatches, negMatches, absMatches) === 0) return;
      const isUnsignedAbsDiffCol =
        parsed.every((r) => r.diff.val >= -0.001) &&
        absMatches > Math.max(posMatches, negMatches);
      const useReversed = negMatches > posMatches;

      for (const r of parsed) {
        const exp = isUnsignedAbsDiffCol
          ? Math.abs(r.post.val - r.pre.val)
          : useReversed
            ? r.pre.val - r.post.val
            : r.post.val - r.pre.val;
        const slack = r.pre.halfUlp + r.post.halfUlp + r.diff.halfUlp;
        const absTol = Math.max(slack + 0.025, Math.abs(exp) * 0.05);
        const gap = Math.abs(r.diff.val - exp);
        if (gap <= absTol) continue;
        if (gap < 0.05) continue;

        const key = `did-gdiff:${tbl.id}:${groupName}:${r.rIdx}:${r.pre.raw}:${r.post.raw}:${r.diff.raw}`;
        if (seen.has(key)) continue;
        seen.add(key);

        findings.push({
          id: `econ-did-gdiff-${findings.length + 1}`,
          detector: "econ_did_2x2_closure",
          label: `DiD ${groupName} change contradicts Post − Pre subtraction (${r.rowLabel})`,
          severity: gap >= Math.max(0.5, Math.abs(exp) * 0.25) ? "CRITICAL" : "HIGH",
          excerpt: `${tbl.id} · ${r.rowLabel}: ${groupName} Pre=${r.pre.raw}, Post=${r.post.raw}, Δ=${r.diff.raw}`,
          reported: `${groupName} Δ = ${r.diff.raw}`,
          computed: `${useReversed ? "Pre − Post" : "Post − Pre"} = ${exp.toFixed(Math.max(r.diff.decimals, 2))}`,
          explanation: `In the ${groupName} group, ${useReversed ? `${r.pre.raw} − ${r.post.raw}` : `${r.post.raw} − ${r.pre.raw}`} = ${exp.toFixed(Math.max(r.diff.decimals, 2))}, contradicting printed change ${r.diff.raw} (discrepancy ${gap.toFixed(3)}).`,
          assumption:
            "Applies to unadjusted group mean/rate differences (Post − Pre) computed directly from the printed Pre and Post columns.",
        });
      }
    };

    checkGroupDiff("Treatment", treatPreCol, treatPostCol, treatDiffCol);
    checkGroupDiff("Control", ctrlPreCol, ctrlPostCol, ctrlDiffCol);

    if (didCol !== -1) {
      const didHdr = headers[didCol] ?? "";
      const explicitlyAdjusted =
        ADJUSTED_DID_RE.test(didHdr) ||
        /\b(?:adjusted\s+did|regression[- ]adjusted|covariate[- ]adjusted|propensity|iptw|weighted\s+did)\b/i.test(
          tbl.caption,
        ) ||
        /\bdid\s+[a-d]$/i.test(didHdr.trim());
      const explicitlyUnadjusted =
        /\b(?:unadjusted|crude|raw)\s+(?:did|d-i-d|difference)\b/i.test(didHdr) &&
        !ADJUSTED_DID_RE.test(didHdr);

      const has4Cells =
        treatPreCol !== -1 && treatPostCol !== -1 && ctrlPreCol !== -1 && ctrlPostCol !== -1;
      const has2Diffs = treatDiffCol !== -1 && ctrlDiffCol !== -1;

      if (!explicitlyAdjusted && (has4Cells || has2Diffs)) {
        interface DidRow {
          rIdx: number;
          rowLabel: string;
          expDid: number;
          expNegDid: number;
          slack: number;
          did: NumVal;
          detailCells: string;
        }
        const didRows: DidRow[] = [];
        for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          if (!row || didCol >= row.length || isSpanningRow(row)) continue;
          const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
          if (/\b(?:n\b|sample\s+size|observations?|p[\s-]*val|r2|r²|adjusted)\b/i.test(rowLabel)) {
            continue;
          }
          const did = parseLeadingNum(row[didCol] ?? "");
          if (!did) continue;

          if (has4Cells) {
            const tpRaw = (row[treatPreCol] ?? "").trim();
            const tqRaw = (row[treatPostCol] ?? "").trim();
            const cpRaw = (row[ctrlPreCol] ?? "").trim();
            const cqRaw = (row[ctrlPostCol] ?? "").trim();
            if (
              isCountPctCell(tpRaw) ||
              isCountPctCell(tqRaw) ||
              isCountPctCell(cpRaw) ||
              isCountPctCell(cqRaw)
            ) {
              continue;
            }
            const tp = parseLeadingNum(tpRaw);
            const tq = parseLeadingNum(tqRaw);
            const cp = parseLeadingNum(cpRaw);
            const cq = parseLeadingNum(cqRaw);
            if (!tp || !tq || !cp || !cq) continue;
            if (!tp.isPercent && !tq.isPercent && !cp.isPercent && !cq.isPercent && did.isPercent) {
              continue;
            }
            const res = computeDid2x2(tp.val, tq.val, cp.val, cq.val);
            const slack = tp.halfUlp + tq.halfUlp + cp.halfUlp + cq.halfUlp + did.halfUlp;
            didRows.push({
              rIdx,
              rowLabel,
              expDid: res.did,
              expNegDid: -res.did,
              slack,
              did,
              detailCells: `T(${tp.raw}→${tq.raw}), C(${cp.raw}→${cq.raw})`,
            });
          } else if (has2Diffs) {
            const td = parseLeadingNum(row[treatDiffCol] ?? "");
            const cd = parseLeadingNum(row[ctrlDiffCol] ?? "");
            if (!td || !cd) continue;
            if (!td.isPercent && !cd.isPercent && did.isPercent) continue;
            const exp = td.val - cd.val;
            const slack = td.halfUlp + cd.halfUlp + did.halfUlp;
            didRows.push({
              rIdx,
              rowLabel,
              expDid: exp,
              expNegDid: -exp,
              slack,
              did,
              detailCells: `ΔT=${td.raw}, ΔC=${cd.raw}`,
            });
          }
        }

        if (didRows.length > 0) {
          let stdMatches = 0;
          let revMatches = 0;
          for (const dr of didRows) {
            const tol = Math.max(dr.slack + 0.03, Math.abs(dr.expDid) * 0.05);
            if (Math.abs(dr.did.val - dr.expDid) <= tol) stdMatches++;
            if (Math.abs(dr.did.val - dr.expNegDid) <= tol) revMatches++;
          }

          const hasSiblingCalibration =
            Math.max(stdMatches, revMatches) >= Math.max(2, Math.ceil(didRows.length * 0.6));
          if (hasSiblingCalibration || explicitlyUnadjusted) {
            const reversed = revMatches > stdMatches;
            for (const dr of didRows) {
              const target = reversed ? dr.expNegDid : dr.expDid;
              const absTol = Math.max(dr.slack + 0.035, Math.abs(target) * 0.08);
              const gap = Math.abs(dr.did.val - target);
              if (gap <= absTol || gap < 0.05) continue;

              const key = `did-2x2:${tbl.id}:${dr.rIdx}:${dr.did.raw}:${target.toFixed(3)}`;
              if (seen.has(key)) continue;
              seen.add(key);

              findings.push({
                id: `econ-did-2x2-${findings.length + 1}`,
                detector: "econ_did_2x2_closure",
                label: `Unadjusted 2×2 DiD contradicts cell-mean closure (${dr.rowLabel})`,
                severity: gap >= Math.max(0.5, Math.abs(target) * 0.25) ? "CRITICAL" : "HIGH",
                excerpt: `${tbl.id} · ${dr.rowLabel}: ${dr.detailCells}, DiD=${dr.did.raw}`,
                reported: `DiD = ${dr.did.raw}`,
                computed: `Exact 2×2 DiD = ${target.toFixed(Math.max(dr.did.decimals, 2))}`,
                explanation: `Replaying exact 2×2 Difference-in-Differences (${dr.detailCells}) yields DiD = ${target.toFixed(Math.max(dr.did.decimals, 2))}, differing by ${gap.toFixed(3)} from printed DiD = ${dr.did.raw}.`,
                assumption:
                  "Applies to unadjusted 2×2 Difference-in-Differences (Post_T − Pre_T) − (Post_C − Pre_C) on linear scale (not covariate-adjusted regression DiD or ratio-of-ratios).",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanEconIvWaldClosure(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:instrumental\s+variable|two[- ]?stage|2sls|wald\s+(?:ratio|estimat)|mendelian\s+randomi[sz]ation|first[- ]?stage|reduced[- ]?form|cragg[- ]?donald|kleibergen[- ]?paap)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const tables = parseTablesFromText(norm);
  const MULTI_IV_RE =
    /\b(?:ivw|inverse[- ]?variance[- ]?weighted|mr[- ]?egger|weighted\s+median|weighted\s+mode|mr[- ]?presso|overidentif|sargan|hansen\s+j|multiple\s+instruments?|polygenic|prs\b|grs\b|gmm\b|liml\b)\b/i;

  for (const tbl of tables) {
    const { headers, startRow } = resolveTableHeaders(tbl);
    const tblCtx = `${tbl.caption} ${headers.join(" ")}`;

    const ivEstCols: number[] = [];
    const ciColForEst = new Map<number, number>();
    let fsCol = -1;
    let rfCol = -1;
    let waldCol = -1;
    let fStatCol = -1;
    let seCol = -1;
    let tCol = -1;

    for (let c = 1; c < headers.length; c++) {
      const h = (headers[c] ?? "").trim();
      if (!h) continue;
      if (
        fsCol === -1 &&
        /\b(?:first[- ]?stage|fs\b|beta[\s_-]*exp(?:osure)?|β[\s_-]*exp(?:osure)?|snp[- ]?exposure|exposure\s+(?:beta|β|effect)|b[\s_-]*exp)\b/i.test(
          h,
        ) &&
        !/\b(?:f[\s-]*stat|se|p[\s-]*val|r2|r²|ci|95%)\b/i.test(h)
      ) {
        fsCol = c;
      } else if (
        rfCol === -1 &&
        /\b(?:reduced[- ]?form|rf\b|itt\b|intent[- ]?to[- ]?treat|beta[\s_-]*out(?:come)?|β[\s_-]*out(?:come)?|snp[- ]?outcome|outcome\s+(?:beta|β|effect)|b[\s_-]*out)\b/i.test(
          h,
        ) &&
        !/\b(?:f[\s-]*stat|se|p[\s-]*val|r2|r²|ci|95%)\b/i.test(h)
      ) {
        rfCol = c;
      } else if (
        waldCol === -1 &&
        /\b(?:wald(?:\s+ratio|\s+estimat\w*)?|2sls|iv\s*(?:estimate|coef\w*|effect|beta|β)?|late\b|mr\s*(?:estimate|beta|β|effect))\b/i.test(
          h,
        ) &&
        !/\b(?:se|std\.?\s*err|p[- ]?val\w*|ci|95%|f[- ]?stat\w*|chi|test|1st\s+stage|first[- ]?stage)\b/i.test(
          h,
        )
      ) {
        waldCol = c;
        ivEstCols.push(c);
      } else if (
        fStatCol === -1 &&
        /\b(?:first[- ]?stage\s*f|cragg[- ]?donald(?:\s*f)?|kleibergen[- ]?paap(?:\s*f)?|weak[- ]?instrument\s*f|f[- ]?stat(?:istic)?)\b|^f$/i.test(
          h,
        ) &&
        !/\b(?:p[\s-]*val|prob|df)\b/i.test(h)
      ) {
        fStatCol = c;
      } else if (seCol === -1 && /^(?:se|s\.e\.|std\.?\s*err(?:or)?)(?:\s*\([^)]*\))?$/i.test(h)) {
        seCol = c;
      } else if (tCol === -1 && /^(?:t|t[- ]?stat(?:istic)?|t[- ]?val(?:ue)?)$/i.test(h)) {
        tCol = c;
      } else if (isPureCiHeader(h)) {
        const prev = c - 1;
        if (ivEstCols.includes(prev)) ciColForEst.set(prev, c);
      }
    }

    if (fStatCol !== -1 && /\b(?:iv|2sls|first[- ]?stage|instrument|mendelian|snp)\b/i.test(tblCtx)) {
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || fStatCol >= row.length || isSpanningRow(row)) continue;
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
        const fNum = parseLeadingNum(row[fStatCol] ?? "");
        if (!fNum) continue;
        if (fNum.val < -0.005) {
          const key = `iv-neg-f:${tbl.id}:${rIdx}:${fNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `econ-iv-fneg-${findings.length + 1}`,
              detector: "econ_iv_wald_closure",
              label: `Impossible negative first-stage F-statistic (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: `${tbl.id} · ${rowLabel}: ${headers[fStatCol]}=${fNum.raw}`,
              reported: `F = ${fNum.raw}`,
              computed: "F ≥ 0 always (ratio of quadratic forms)",
              explanation: `An instrument first-stage F-statistic is strictly non-negative; printed F = ${fNum.raw}.`,
              assumption:
                "Applies to first-stage / Cragg–Donald / Kleibergen–Paap F-statistics in IV/2SLS or MR tables.",
            });
          }
        }
      }
    }

    for (const estCol of ivEstCols) {
      const ciCol = ciColForEst.get(estCol) ?? -1;
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || estCol >= row.length || isSpanningRow(row)) continue;
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
        const cell = (row[estCol] ?? "").trim();
        const inlineCi = parseEstWithInlineCi(cell);
        const adjCi = ciCol !== -1 && ciCol < row.length ? parseCiCell(row[ciCol] ?? "") : null;
        const estNum = inlineCi ? inlineCi.est : parseLeadingNum(cell);
        const ci = inlineCi ? inlineCi.ci : adjCi;
        if (estNum && ci && !isUnitScale100CiMatch(estNum.val, ci.lo, ci.hi)) {
          if (Math.abs(estNum.val) > 500 && ci.hi <= 5 && ci.lo >= -5) continue;
          const tol = estNum.halfUlp + Math.max(ci.loHalf, ci.hiHalf) + 0.01;
          if (estNum.val < ci.lo - tol || estNum.val > ci.hi + tol) {
            const key = `iv-ci:${tbl.id}:${rIdx}:${estCol}:${estNum.raw}:${ci.loRaw}:${ci.hiRaw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `econ-iv-ci-${findings.length + 1}`,
                detector: "econ_iv_wald_closure",
                label: `IV/2SLS estimate falls outside its printed 95% CI (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: `${tbl.id} · ${rowLabel}: IV=${estNum.raw}, 95% CI=[${ci.loRaw}, ${ci.hiRaw}]`,
                reported: `IV = ${estNum.raw} (95% CI: ${ci.loRaw} to ${ci.hiRaw})`,
                computed: `Point estimate must lie in [${ci.loRaw}, ${ci.hiRaw}]`,
                explanation: `The printed IV/2SLS/Wald estimate (${estNum.raw}) falls strictly outside its own reported 95% confidence interval [${ci.loRaw}, ${ci.hiRaw}].`,
                assumption:
                  "Applies when the IV point estimate and 95% CI belong to the same model and scale.",
              });
            }
          }
        }
      }
    }

    const hasOlsCol = headers.some((h) => /\bols\b/i.test(h));
    const hasBlankFsRowWithIv = tbl.rows.slice(startRow).some((row) => {
      if (!row || Math.max(fsCol, waldCol) >= row.length) return false;
      const fsEmpty = !(row[fsCol] ?? "").trim();
      const ivFilled = parseLeadingNum(row[waldCol] ?? "") !== null;
      return fsEmpty && ivFilled;
    });
    if (
      fsCol !== -1 &&
      rfCol !== -1 &&
      waldCol !== -1 &&
      !MULTI_IV_RE.test(tblCtx) &&
      !(hasOlsCol && hasBlankFsRowWithIv)
    ) {
      const waldIsOr = /\b(?:or|odds\s+ratio|exp)\b/i.test(headers[waldCol] ?? "");
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || Math.max(fsCol, rfCol, waldCol) >= row.length || isSpanningRow(row)) continue;
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
        if (MULTI_IV_RE.test(rowLabel)) continue;
        const fs = parseLeadingNum(row[fsCol] ?? "");
        const rf = parseLeadingNum(row[rfCol] ?? "");
        const wald = parseLeadingNum(row[waldCol] ?? "");
        if (!fs || !rf || !wald) continue;

        const fsAbsLo = Math.abs(fs.val) - fs.halfUlp;
        if (fsAbsLo <= 0.002) continue;

        const expLinear = computeWaldIv(rf.val, fs.val);
        const corners = [
          (rf.val - rf.halfUlp) / (fs.val - fs.halfUlp),
          (rf.val - rf.halfUlp) / (fs.val + fs.halfUlp),
          (rf.val + rf.halfUlp) / (fs.val - fs.halfUlp),
          (rf.val + rf.halfUlp) / (fs.val + fs.halfUlp),
        ].filter((v) => Number.isFinite(v));
        if (corners.length < 4) continue;
        const loLin = Math.min(...corners);
        const hiLin = Math.max(...corners);

        const fitsLinear =
          wald.val + wald.halfUlp >= loLin - Math.max(0.03, Math.abs(expLinear) * 0.1) &&
          wald.val - wald.halfUlp <= hiLin + Math.max(0.03, Math.abs(expLinear) * 0.1);
        const expOr = Math.exp(expLinear);
        const fitsOr =
          wald.val > 0 &&
          Math.abs(expLinear) < 10 &&
          Math.abs(wald.val - expOr) <= Math.max(0.05, expOr * 0.12);

        if (fitsLinear || (waldIsOr && fitsOr) || (!waldIsOr && fitsOr && wald.val > 0.2 && Math.abs(expLinear) > 0.15)) {
          continue;
        }
        const diff = Math.abs(wald.val - expLinear);
        const rel = diff / Math.max(Math.abs(expLinear), 0.1);
        if (diff < 0.04 || rel < 0.15) continue;

        const key = `iv-wald:${tbl.id}:${rIdx}:${rf.raw}:${fs.raw}:${wald.raw}`;
        if (seen.has(key)) continue;
        seen.add(key);

        findings.push({
          id: `econ-iv-wald-${findings.length + 1}`,
          detector: "econ_iv_wald_closure",
          label: `IV / Wald ratio contradicts Reduced Form / First Stage (${rowLabel})`,
          severity: rel >= 0.35 ? "CRITICAL" : "HIGH",
          excerpt: `${tbl.id} · ${rowLabel}: RF=${rf.raw}, FS=${fs.raw}, IV=${wald.raw}`,
          reported: `β_IV = ${wald.raw}`,
          computed: `β_RF / β_FS = ${rf.raw} / ${fs.raw} = ${expLinear.toFixed(3)}`,
          explanation: `For a single-instrument IV/2SLS estimator (Angrist & Imbens Wald identity), β_IV = β_RF / β_FS = ${rf.raw} / ${fs.raw} = ${expLinear.toFixed(3)}, contradicting printed ${wald.raw} (${(rel * 100).toFixed(1)}% discrepancy).`,
          assumption:
            "Applies to exact single-instrument Wald/2SLS estimation with identical control set in reduced form and first stage.",
        });
      }
    }

    if (
      fStatCol !== -1 &&
      (tCol !== -1 || (fsCol !== -1 && seCol !== -1)) &&
      !MULTI_IV_RE.test(tblCtx) &&
      !/\b(?:robust|cluster|kleibergen|hac|heteroskedastic|multiple\s+instrument|overidentif|instruments?\s*(?:=|≥|>)\s*[2-9])\b/i.test(
        tblCtx,
      )
    ) {
      const isSingleInstrumentTbl =
        /\b(?:single[- ]?instrument|one\s+instrument|1\s+instrument|wald\s+ratio|single[- ]?snp|1\s+snp|individual\s+snp)\b/i.test(
          tblCtx,
        ) ||
        headers.some((h) => /^snp$/i.test(h.trim()));

      if (isSingleInstrumentTbl) {
        for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          if (!row || fStatCol >= row.length || isSpanningRow(row)) continue;
          const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
          if (/\b(?:total|overall|all\s+snps?|pooled|combined|ivw)\b/i.test(rowLabel)) continue;
          const fNum = parseLeadingNum(row[fStatCol] ?? "");
          if (!fNum || fNum.val <= 0) continue;

          let fLo = Number.NaN;
          let fHi = Number.NaN;
          let fMid = Number.NaN;
          let srcDesc = "";

          if (tCol !== -1 && tCol < row.length) {
            const tNum = parseLeadingNum(row[tCol] ?? "");
            if (!tNum) continue;
            const tAbsLo = Math.max(0, Math.abs(tNum.val) - tNum.halfUlp);
            const tAbsHi = Math.abs(tNum.val) + tNum.halfUlp;
            fLo = computeFirstStageF(tAbsLo);
            fHi = computeFirstStageF(tAbsHi);
            fMid = computeFirstStageF(tNum.val);
            srcDesc = `t = ${tNum.raw}`;
          } else if (fsCol !== -1 && seCol !== -1 && Math.max(fsCol, seCol) < row.length) {
            const bNum = parseLeadingNum(row[fsCol] ?? "");
            const sNum = parseLeadingNum(row[seCol] ?? "");
            if (!bNum || !sNum || sNum.val - sNum.halfUlp <= 1e-6) continue;
            const bAbsLo = Math.max(0, Math.abs(bNum.val) - bNum.halfUlp);
            const bAbsHi = Math.abs(bNum.val) + bNum.halfUlp;
            fLo = computeFirstStageF(bAbsLo / (sNum.val + sNum.halfUlp));
            fHi = computeFirstStageF(bAbsHi / (sNum.val - sNum.halfUlp));
            fMid = computeFirstStageF(bNum.val / sNum.val);
            srcDesc = `β = ${bNum.raw}, SE = ${sNum.raw}`;
          }

          if (!Number.isFinite(fMid)) continue;
          if (fNum.val + fNum.halfUlp >= fLo * 0.78 - 1.5 && fNum.val - fNum.halfUlp <= fHi * 1.25 + 1.5) {
            continue;
          }
          const fold = Math.max(fNum.val / Math.max(fMid, 0.1), fMid / Math.max(fNum.val, 0.1));
          if (fold < 1.6 || Math.abs(fNum.val - fMid) < 3.0) continue;

          const key = `iv-fsf:${tbl.id}:${rIdx}:${fNum.raw}:${fMid.toFixed(1)}`;
          if (seen.has(key)) continue;
          seen.add(key);

          findings.push({
            id: `econ-iv-fsf-${findings.length + 1}`,
            detector: "econ_iv_wald_closure",
            label: `Single-instrument first-stage F contradicts t² = (β/SE)² (${rowLabel})`,
            severity: fold >= 2.5 ? "CRITICAL" : "HIGH",
            excerpt: `${tbl.id} · ${rowLabel}: ${srcDesc}, F=${fNum.raw}`,
            reported: `F = ${fNum.raw}`,
            computed: `F = t² = ${fMid.toFixed(2)} (rounding band [${fLo.toFixed(2)}, ${fHi.toFixed(2)}])`,
            explanation: `For a single excluded instrument (df₁ = 1), the first-stage F-statistic satisfies F = t² = (β/SE)² = ${fMid.toFixed(2)}, contradicting printed F = ${fNum.raw}.`,
            assumption:
              "Applies to single-excluded-instrument first-stage F-statistics paired with matching non-robust/identical SEs.",
          });
        }
      }
    }

    const rowMap = new Map<string, string[]>();
    for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || row.length < 2) continue;
      const lbl = (row[0] ?? "").trim();
      if (/^(?:first[- ]?stage|fs)(?:\s*\([^)]*\))?$/i.test(lbl)) rowMap.set("fs", row);
      else if (/^(?:reduced[- ]?form|rf|intent[- ]?to[- ]?treat|itt)(?:\s*\([^)]*\))?$/i.test(lbl)) {
        rowMap.set("rf", row);
      } else if (/^(?:2sls|iv(?:\s+estimate)?|wald(?:\s+ratio)?|late)(?:\s*\([^)]*\))?$/i.test(lbl)) {
        rowMap.set("iv", row);
      }
    }
    const rFs = rowMap.get("fs");
    const rRf = rowMap.get("rf");
    const rIv = rowMap.get("iv");
    if (rFs && rRf && rIv && !MULTI_IV_RE.test(tblCtx)) {
      const lim = Math.min(rFs.length, rRf.length, rIv.length);
      for (let c = 1; c < lim; c++) {
        const fs = parseLeadingNum(rFs[c] ?? "");
        const rf = parseLeadingNum(rRf[c] ?? "");
        const iv = parseLeadingNum(rIv[c] ?? "");
        if (!fs || !rf || !iv) continue;
        if (Math.abs(fs.val) - fs.halfUlp <= 0.002) continue;
        const exp = computeWaldIv(rf.val, fs.val);
        const corners = [
          (rf.val - rf.halfUlp) / (fs.val - fs.halfUlp),
          (rf.val - rf.halfUlp) / (fs.val + fs.halfUlp),
          (rf.val + rf.halfUlp) / (fs.val - fs.halfUlp),
          (rf.val + rf.halfUlp) / (fs.val + fs.halfUlp),
        ];
        const lo = Math.min(...corners);
        const hi = Math.max(...corners);
        if (
          iv.val + iv.halfUlp >= lo - Math.max(0.03, Math.abs(exp) * 0.1) &&
          iv.val - iv.halfUlp <= hi + Math.max(0.03, Math.abs(exp) * 0.1)
        ) {
          continue;
        }
        const diff = Math.abs(iv.val - exp);
        const rel = diff / Math.max(Math.abs(exp), 0.1);
        if (diff < 0.04 || rel < 0.15) continue;

        const colHdr = headers[c] || `Col ${c}`;
        const key = `iv-wald-row:${tbl.id}:${c}:${rf.raw}:${fs.raw}:${iv.raw}`;
        if (seen.has(key)) continue;
        seen.add(key);

        findings.push({
          id: `econ-iv-wald-row-${findings.length + 1}`,
          detector: "econ_iv_wald_closure",
          label: `Transposed 2SLS/IV estimate contradicts Reduced Form / First Stage (${colHdr})`,
          severity: rel >= 0.35 ? "CRITICAL" : "HIGH",
          excerpt: `${tbl.id} · ${colHdr}: RF=${rf.raw}, FS=${fs.raw}, 2SLS=${iv.raw}`,
          reported: `2SLS = ${iv.raw}`,
          computed: `RF / FS = ${rf.raw} / ${fs.raw} = ${exp.toFixed(3)}`,
          explanation: `Under exact identification with a single instrument, 2SLS = Reduced Form / First Stage = ${rf.raw} / ${fs.raw} = ${exp.toFixed(3)}, contradicting printed ${iv.raw}.`,
          assumption:
            "Applies to just-identified single-instrument 2SLS tables reporting Reduced Form, First Stage, and IV/2SLS across the same column specification.",
        });
      }
    }
  }

  return findings;
}

export function scanEconOlsFitDiagnostics(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/(?:durbin[- ]?watson|\bd-?w\b|\btolerance\b|\bvif\b|\brmse\b|\bmse\b|adjusted\s+r\s*[²2]|adj\.?\s*r\s*[²2])/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const tables = parseTablesFromText(norm);

  for (const tbl of tables) {
    const { headers, startRow } = resolveTableHeaders(tbl);
    const tblCtx = `${tbl.caption} ${headers.join(" ")}`;

    const tolCol = headers.findIndex((h) => /^(?:tolerance|tol\.?|1\s*\/\s*vif)(?:\s*\([^)]*\))?$/i.test(h.trim()));
    const vifCol = headers.findIndex(
      (h) =>
        /^(?:vif|variance\s+inflation(?:\s+factor)?)(?:\s*\([^)]*\))?$/i.test(h.trim()) &&
        !/\bgvif\b|mean\s+vif|inner|outer/i.test(h),
    );
    if (tolCol !== -1 && vifCol !== -1 && !/\bgvif\b|adjusted\s+vif/i.test(tblCtx)) {
      let parsedPairs = 0;
      let shiftedTolOob = 0;
      let shiftedVifBelowOne = 0;
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || Math.max(tolCol, vifCol) >= row.length || isSpanningRow(row)) continue;
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
        if (/\b(?:mean|average|summary|total|range|min|max|sd|std)\b/i.test(rowLabel)) continue;
        const tolNum = parseLeadingNum(row[tolCol] ?? "");
        const vifNum = parseLeadingNum(row[vifCol] ?? "");
        if (!tolNum || !vifNum) continue;
        parsedPairs++;
        if (tolNum.val <= 0 || tolNum.val > 1.005) shiftedTolOob++;
        if (vifNum.val >= 0 && vifNum.val < 0.995) shiftedVifBelowOne++;
      }
      const isWholeColShift =
        parsedPairs >= 3 &&
        (shiftedTolOob * 2 > parsedPairs || shiftedVifBelowOne * 2 > parsedPairs);
      if (isWholeColShift) continue;

      let outOfBoundsTolCount = 0;
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || Math.max(tolCol, vifCol) >= row.length || isSpanningRow(row)) continue;
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
        if (/\b(?:mean|average|summary|total|range|min|max|sd|std)\b/i.test(rowLabel)) continue;
        const tolNum = parseLeadingNum(row[tolCol] ?? "");
        const vifNum = parseLeadingNum(row[vifCol] ?? "");
        if (!tolNum || !vifNum) continue;

        if (tolNum.val <= 0 || tolNum.val > 1.005) {
          outOfBoundsTolCount++;
          if (outOfBoundsTolCount > 2) continue;
          const key = `ols-tol-bound:${tbl.id}:${rIdx}:${tolNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `econ-ols-tol-${findings.length + 1}`,
              detector: "econ_ols_fit_diagnostics",
              label: `Collinearity Tolerance outside (0, 1] (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: `${tbl.id} · ${rowLabel}: Tolerance=${tolNum.raw}, VIF=${vifNum.raw}`,
              reported: `Tolerance = ${tolNum.raw}`,
              computed: "0 < Tolerance = 1 − R²_j ≤ 1 always",
              explanation: `Collinearity Tolerance = 1 − R²_j = 1 / VIF must lie strictly in (0, 1], contradicting printed Tolerance = ${tolNum.raw}.`,
              assumption: "Applies to OLS collinearity diagnostics tables (Tolerance and VIF).",
            });
          }
          continue;
        }

        if (vifNum.val < 0.995) {
          const key = `ols-vif-bound:${tbl.id}:${rIdx}:${vifNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `econ-ols-vif-${findings.length + 1}`,
              detector: "econ_ols_fit_diagnostics",
              label: `Collinearity VIF below 1.0 (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: `${tbl.id} · ${rowLabel}: Tolerance=${tolNum.raw}, VIF=${vifNum.raw}`,
              reported: `VIF = ${vifNum.raw}`,
              computed: "VIF = 1 / (1 − R²_j) ≥ 1.0 always",
              explanation: `Variance Inflation Factor VIF = 1 / Tolerance cannot be less than 1.0; printed VIF = ${vifNum.raw}.`,
              assumption: "Applies to standard OLS VIF = 1 / Tolerance.",
            });
          }
          continue;
        }

        const tolLo = Math.max(1e-6, tolNum.val - tolNum.halfUlp);
        const tolHi = Math.min(1, tolNum.val + tolNum.halfUlp);
        const expVifLo = 1 / tolHi;
        const expVifHi = 1 / tolLo;
        const expVif = computeVifFromTolerance(tolNum.val);
        const expTol = computeToleranceFromVif(vifNum.val);
        const vifGap =
          vifNum.val < expVifLo
            ? expVifLo - vifNum.val
            : vifNum.val > expVifHi
              ? vifNum.val - expVifHi
              : 0;
        const tolGap = Math.abs(tolNum.val - expTol);

        if (
          vifGap > vifNum.halfUlp + Math.max(0.08, expVif * 0.06) &&
          tolGap > tolNum.halfUlp + 0.03
        ) {
          const key = `ols-vif-tol:${tbl.id}:${rIdx}:${tolNum.raw}:${vifNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `econ-ols-viftol-${findings.length + 1}`,
              detector: "econ_ols_fit_diagnostics",
              label: `VIF contradicts 1 / Tolerance identity (${rowLabel})`,
              severity: tolGap >= 0.1 || vifGap >= 0.5 ? "CRITICAL" : "HIGH",
              excerpt: `${tbl.id} · ${rowLabel}: Tolerance=${tolNum.raw}, VIF=${vifNum.raw}`,
              reported: `Tolerance = ${tolNum.raw}, VIF = ${vifNum.raw}`,
              computed: `1 / Tolerance = ${expVif.toFixed(3)} (1 / VIF = ${expTol.toFixed(3)})`,
              explanation: `Because VIF = 1 / Tolerance identically in OLS regression, Tolerance = ${tolNum.raw} implies VIF = ${expVif.toFixed(3)} (interval [${expVifLo.toFixed(2)}, ${expVifHi.toFixed(2)}]), contradicting printed VIF = ${vifNum.raw}.`,
              assumption:
                "Applies to standard OLS collinearity diagnostics where Tolerance = 1 − R²_j and VIF = 1 / Tolerance for the same predictor row.",
              proof: buildVerifiedProof("reciprocal", [tolNum.val], vifNum.raw),
            });
          }
        }
      }
    }

    const dwCol = headers.findIndex(
      (h) =>
        /^(?:durbin[- ]?watson(?:\s*(?:stat(?:istic)?|d|test|value))?|d-?w\s*(?:stat(?:istic)?|test|value)?)$/i.test(
          h.trim(),
        ) && !/\bhausman\b|wu|p[\s-]*val|prob/i.test(h),
    );
    if (dwCol !== -1 && !/\bhausman\b|wu[- ]?hausman/i.test(tblCtx)) {
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || dwCol >= row.length || isSpanningRow(row)) continue;
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
        if (/\b(?:p[\s-]*val|hausman|wu|diff|change)\b/i.test(rowLabel)) continue;
        const dwNum = parseLeadingNum(row[dwCol] ?? "");
        if (!dwNum) continue;
        if (dwNum.val < -0.005 || dwNum.val > 4.005) {
          const key = `ols-dw-col:${tbl.id}:${rIdx}:${dwNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `econ-ols-dw-${findings.length + 1}`,
              detector: "econ_ols_fit_diagnostics",
              label: `Durbin–Watson statistic outside mathematical [0, 4] bounds (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: `${tbl.id} · ${rowLabel}: ${headers[dwCol]}=${dwNum.raw}`,
              reported: `Durbin–Watson = ${dwNum.raw}`,
              computed: "0 ≤ DW ≤ 4 always",
              explanation: `By Rayleigh quotient bounds on first-differenced residuals, the Durbin–Watson statistic is strictly bounded in [0, 4]; printed value is ${dwNum.raw}.`,
              assumption:
                "Applies to standard Durbin–Watson autocorrelation statistics (not Durbin–Wu–Hausman endogeneity χ²/F tests).",
            });
          }
        }
      }
    }

    for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || row.length < 2) continue;
      const r0 = (row[0] ?? "").trim();
      if (
        /^(?:durbin[- ]?watson(?:\s*(?:stat(?:istic)?|d|test|value))?|d-?w\s*(?:stat(?:istic)?|value))$/i.test(
          r0,
        ) &&
        !/\bhausman\b|wu|p[\s-]*val/i.test(r0) &&
        !/\bhausman\b/i.test(tblCtx)
      ) {
        for (let c = 1; c < row.length; c++) {
          const hdrC = headers[c] ?? "";
          if (/\b(?:p[\s-]*val|prob|df|sig)\b/i.test(hdrC)) continue;
          const dwNum = parseLeadingNum(row[c] ?? "");
          if (!dwNum) continue;
          if (dwNum.val < -0.005 || dwNum.val > 4.005) {
            const key = `ols-dw-row:${tbl.id}:${rIdx}:${c}:${dwNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `econ-ols-dw-${findings.length + 1}`,
                detector: "econ_ols_fit_diagnostics",
                label: `Durbin–Watson statistic outside mathematical [0, 4] bounds (${headers[c] || `Col ${c}`})`,
                severity: "CRITICAL",
                excerpt: `${tbl.id} · ${r0} (${headers[c] || `Col ${c}`}): ${dwNum.raw}`,
                reported: `Durbin–Watson = ${dwNum.raw}`,
                computed: "0 ≤ DW ≤ 4 always",
                explanation: `The Durbin–Watson statistic is mathematically bounded in [0, 4], contradicting printed ${dwNum.raw}.`,
                assumption:
                  "Applies to Durbin–Watson autocorrelation statistics (not Durbin–Wu–Hausman tests).",
              });
            }
          }
        }
      }
    }

    const mseCol = headers.findIndex(
      (h) =>
        /^(?:mse|mean\s+squared\s+error)(?:\s*\([^)]*\))?$/i.test(h.trim()) &&
        !/\b(?:n|r|log|ln|%|percent|ratio|diff|delta|change|se|sd)\b/i.test(h),
    );
    const rmseCol = headers.findIndex(
      (h) =>
        /^(?:rmse|root\s+mean\s+squared\s+error)(?:\s*\([^)]*\))?$/i.test(h.trim()) &&
        !/\b(?:nrmse|rrmse|log|ln|%|percent|ratio|diff|delta|change|se|sd)\b/i.test(h),
    );
    if (
      mseCol !== -1 &&
      rmseCol !== -1 &&
      !/\b(?:cross[- ]?validat|fold\s+average|mean\s+across|normalized|standardized|percentage)\b/i.test(
        tblCtx,
      )
    ) {
      const mseMult = extractUnitMultiplier(headers[mseCol] ?? "");
      const rmseMult = extractUnitMultiplier(headers[rmseCol] ?? "");
      const colHasNegative = (col: number): boolean =>
        tbl.rows.slice(startRow).some((row) => {
          if (!row || row.length !== headers.length || isSpanningRow(row)) return false;
          const n = parseLeadingNum(row[col] ?? "");
          return n !== null && n.val < -0.001;
        });
      if (
        mseMult === 1 &&
        rmseMult === 1 &&
        !colHasNegative(mseCol) &&
        !colHasNegative(rmseCol)
      ) {
        interface MseRow {
          rIdx: number;
          rowLabel: string;
          mse: NumVal;
          rmse: NumVal;
        }
        const mRows: MseRow[] = [];
        for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          if (!row || row.length !== headers.length || isSpanningRow(row)) continue;
          const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
          if (/\b(?:mean|average|overall|pooled|median|sd|std|diff|change|rank)\b/i.test(rowLabel)) {
            continue;
          }
          const mse = parseLeadingNum(row[mseCol] ?? "");
          const rmse = parseLeadingNum(row[rmseCol] ?? "");
          if (!mse || !rmse || mse.isPercent || rmse.isPercent) continue;
          if (mse.val < 0 || rmse.val < 0) continue;
          mRows.push({ rIdx, rowLabel, mse, rmse });
        }
        let exactMatches = 0;
        for (const r of mRows) {
          const exp = Math.sqrt(r.mse.val);
          const lo = Math.sqrt(Math.max(0, r.mse.val - r.mse.halfUlp));
          const hi = Math.sqrt(r.mse.val + r.mse.halfUlp);
          const tol = r.rmse.halfUlp + Math.max(0.01, exp * 0.05);
          if (r.rmse.val >= lo - tol && r.rmse.val <= hi + tol) exactMatches++;
        }
        if (mRows.length === 1 || exactMatches >= 1) {
          for (const r of mRows) {
            const exp = Math.sqrt(r.mse.val);
            const lo = Math.sqrt(Math.max(0, r.mse.val - r.mse.halfUlp));
            const hi = Math.sqrt(r.mse.val + r.mse.halfUlp);
            const tol = r.rmse.halfUlp + Math.max(0.025, exp * 0.1);
            if (r.rmse.val >= lo - tol && r.rmse.val <= hi + tol) continue;
            if (Math.abs(r.rmse.val - exp) < 0.03) continue;

            const key = `ols-rmse:${tbl.id}:${r.rIdx}:${r.mse.raw}:${r.rmse.raw}`;
            if (seen.has(key)) continue;
            seen.add(key);

            findings.push({
              id: `econ-ols-rmse-${findings.length + 1}`,
              detector: "econ_ols_fit_diagnostics",
              label: `RMSE contradicts √MSE identity (${r.rowLabel})`,
              severity: Math.abs(r.rmse.val - exp) / Math.max(exp, 0.1) >= 0.25 ? "CRITICAL" : "HIGH",
              excerpt: `${tbl.id} · ${r.rowLabel}: MSE=${r.mse.raw}, RMSE=${r.rmse.raw}`,
              reported: `MSE = ${r.mse.raw}, RMSE = ${r.rmse.raw}`,
              computed: `√MSE = ${exp.toFixed(4)}`,
              explanation: `Root Mean Squared Error is algebraically defined as RMSE = √MSE = √${r.mse.raw} = ${exp.toFixed(4)}, contradicting printed RMSE = ${r.rmse.raw}.`,
              assumption:
                "Applies to single-sample MSE and RMSE on identical target units (not cross-fold averages where E[√MSE] ≤ √E[MSE] by Jensen's inequality).",
            });
          }
        }
      }
    }

    const r2Col = headers.findIndex(
      (h) =>
        /^(?:r\s*[²2]|r-?squared)(?:\s*\([^)]*\))?$/i.test(h.trim()) &&
        !/\b(?:adj|pred|pseudo|within|between|marginal|conditional|nagelkerke|mcfadden|cox|delta|change)\b/i.test(
          h,
        ),
    );
    const adjCol = headers.findIndex((h) =>
      /^(?:adj(?:usted)?\.?\s*r\s*[²2]|r\s*[²2]\s*adj(?:usted)?|adjusted\s+r-?squared)(?:\s*\([^)]*\))?$/i.test(
        h.trim(),
      ),
    );
    const nCol = headers.findIndex((h) =>
      /^(?:n|obs(?:ervations?)?|sample\s+size)(?:\s*\([^)]*\))?$/i.test(h.trim()),
    );
    const kCol = headers.findIndex((h) =>
      /^(?:k|p|predictors?|regressors?|variables?|no\.?\s*of\s*(?:predictors?|variables?|regressors?))$/i.test(
        h.trim(),
      ),
    );
    if (
      r2Col !== -1 &&
      adjCol !== -1 &&
      nCol !== -1 &&
      kCol !== -1 &&
      !/\b(?:fixed[\s-]*effect|panel|xtreg|within|between|pseudo|weighted|wls|gls|2sls|iv|logistic|mixed|multilevel)\b/i.test(
        tblCtx,
      )
    ) {
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || Math.max(r2Col, adjCol, nCol, kCol) >= row.length || isSpanningRow(row)) {
          continue;
        }
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
        const r2 = parseLeadingNum(row[r2Col] ?? "");
        const adj = parseLeadingNum(row[adjCol] ?? "");
        const nNum = parseLeadingNum(row[nCol] ?? "");
        const kNum = parseLeadingNum(row[kCol] ?? "");
        if (!r2 || !adj || !nNum || !kNum) continue;
        if (!Number.isInteger(nNum.val) || !Number.isInteger(kNum.val)) continue;
        if (kNum.val < 1 || nNum.val <= kNum.val + 2) continue;

        const r2Scale = r2.isPercent ? 100 : 1;
        const adjScale = adj.isPercent ? 100 : r2Scale;
        const r2Unit = r2.val / r2Scale;
        const adjUnit = adj.val / adjScale;
        if (r2Unit <= 0 || r2Unit >= 1 || adjUnit > r2Unit) continue;

        const r2Lo = Math.max(0, r2Unit - r2.halfUlp / r2Scale);
        const r2Hi = Math.min(1, r2Unit + r2.halfUlp / r2Scale);
        const expLo = computeOlsAdjustedR2(r2Lo, nNum.val, kNum.val);
        const expHi = computeOlsAdjustedR2(r2Hi, nNum.val, kNum.val);
        const expMid = computeOlsAdjustedR2(r2Unit, nNum.val, kNum.val);
        const tol = adj.halfUlp / adjScale + 0.015;
        if (adjUnit < expLo - tol || adjUnit > expHi + tol) {
          const gap = Math.abs(adjUnit - expMid);
          if (gap < 0.025) continue;
          const key = `ols-adjr2:${tbl.id}:${rIdx}:${r2.raw}:${adj.raw}:${nNum.raw}:${kNum.raw}`;
          if (seen.has(key)) continue;
          seen.add(key);

          findings.push({
            id: `econ-ols-adjr2-${findings.length + 1}`,
            detector: "econ_ols_fit_diagnostics",
            label: `Adjusted R² contradicts Wooldridge OLS formula 1 − (1 − R²)(N − 1)/(N − k − 1) (${rowLabel})`,
            severity: gap >= 0.08 ? "CRITICAL" : "HIGH",
            excerpt: `${tbl.id} · ${rowLabel}: R²=${r2.raw}, Adj R²=${adj.raw}, N=${nNum.raw}, k=${kNum.raw}`,
            reported: `Adjusted R² = ${adj.raw}`,
            computed: `1 − (1 − ${r2Unit.toFixed(4)})·(${nNum.val} − 1)/(${nNum.val} − ${kNum.val} − 1) = ${expMid.toFixed(4)}`,
            explanation: `From OLS R² = ${r2.raw}, N = ${nNum.val}, and k = ${kNum.val} regressors, exact Adjusted R² = ${expMid.toFixed(4)}, contradicting printed ${adj.raw} (discrepancy ${gap.toFixed(4)}).`,
            assumption:
              "Applies to standard OLS regression with intercept and exactly k regressors on N observations.",
            proof: buildVerifiedProof("olsAdjR2", [r2Unit, nNum.val, kNum.val], adjUnit.toFixed(Math.max(adj.decimals, 4))),
          });
        }
      }
    }
  }

  const proseDwRe =
    /\bDurbin[- ]?Watson\s*(?:statistic|value|test(?:\s+statistic)?|d)?\s*(?:=|was|of|:)\s*([+-]?\d+(?:\.\d+)?)\b/gi;
  for (const m of norm.matchAll(proseDwRe)) {
    const rawVal = m[1];
    if (!rawVal) continue;
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 80), Math.min(norm.length, idx + m[0].length + 60));
    if (/\b(?:hausman|wu|p[\s-]*val|critical|table|range|between)\b/i.test(ctx)) continue;
    if (/\b0,\d{2,3}\b/.test(ctx) && /^\d{4}$/.test(rawVal)) continue;
    const v = Number(rawVal);
    if (!Number.isFinite(v)) continue;
    if (v < -0.005 || v > 4.005) {
      const key = `prose-dw:${rawVal}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `econ-ols-dw-prose-${findings.length + 1}`,
          detector: "econ_ols_fit_diagnostics",
          label: "Prose Durbin–Watson statistic outside mathematical [0, 4] bounds",
          severity: "CRITICAL",
          excerpt: ctx.replace(/\s+/g, " ").trim().slice(0, 180),
          reported: `Durbin–Watson = ${rawVal}`,
          computed: "0 ≤ DW ≤ 4 always",
          explanation: `The Durbin–Watson autocorrelation statistic is strictly bounded within [0, 4], contradicting printed ${rawVal}.`,
          assumption: "Applies to Durbin–Watson autocorrelation test statistics.",
        });
      }
    }
  }

  return findings;
}

export function scanEconInequalityConcentration(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:herfindahl|hhi|palma\s+ratio|s80\s*\/\s*s20|q5\s*\/\s*q1|d10\s*\/\s*d1|concentration\s+ratio|cr\s*[13458]|decile)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const tables = parseTablesFromText(norm);
  const SKIP_HHI_CTX_RE =
    /\b(?:change\s+in|delta|Δ|diff(?:erence)?|regression(?:\s+coef\w*)?|beta|β|slope|elasticity|effect\s+of|impact\s+of|log[\s-]*hhi|ln\s*\(?\s*hhi|standardized|z[- ]?score|t[- ]?stat|p[- ]?val|interaction|×\s*hhi|hhi\s*×)\b/i;

  for (const tbl of tables) {
    const { headers, startRow } = resolveTableHeaders(tbl);
    const tblCtx = `${tbl.caption} ${headers.join(" ")}`;

    const hhiCol = headers.findIndex(
      (h) =>
        /^(?:hhi|herfindahl(?:[- ]?hirschman)?(?:\s+index)?)(?:\s*\([^)]*\))?$/i.test(h.trim()) &&
        !SKIP_HHI_CTX_RE.test(h),
    );
    const nFirmsCol = headers.findIndex((h) =>
      /^(?:n|no\.?\s*of\s*(?:firms?|banks?|hospitals?|insurers?|plans?|providers?|competitors?|entities|categories)|firms?|competitors?)$/i.test(
        h.trim(),
      ),
    );
    if (hhiCol !== -1 && !SKIP_HHI_CTX_RE.test(tbl.caption)) {
      const isNormalizedHhi = /\b(?:normali[sz]ed|adjusted|standardized)\s+hhi\b|hhi\*/i.test(
        `${tbl.caption} ${headers[hhiCol] ?? ""}`,
      );
      const colVals: Array<{ rIdx: number; rowLabel: string; num: NumVal; nVal: number | null }> = [];
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || hhiCol >= row.length || isSpanningRow(row)) continue;
        const rawFirst = (row[0] ?? "").trim();
        const rowLabel = (rawFirst || `Row ${rIdx + 1}`).slice(0, 70);
        if (SKIP_HHI_CTX_RE.test(rowLabel)) continue;
        const num = parseLeadingNum(row[hhiCol] ?? "");
        if (!num) continue;
        if (!rawFirst && Number.isInteger(num.val) && num.val >= 1900 && num.val <= 2100) {
          continue;
        }
        let nVal: number | null = null;
        if (nFirmsCol !== -1 && nFirmsCol < row.length) {
          const nn = parseLeadingNum(row[nFirmsCol] ?? "");
          if (nn && Number.isInteger(nn.val) && nn.val >= 2 && nn.val <= 100000) nVal = nn.val;
        }
        colVals.push({ rIdx, rowLabel, num, nVal });
      }

      const hdrIs10k = /10,?000|0\s*-\s*10,?000|doj|ftc/i.test(`${tbl.caption} ${headers[hhiCol] ?? ""}`);
      const hdrIsUnit = /\b0\s*-\s*1\b|\[0\s*,\s*1\]|unit\s+scale/i.test(
        `${tbl.caption} ${headers[hhiCol] ?? ""}`,
      );
      const bigCount = colVals.filter((x) => x.num.val > 1.05 && x.num.val <= 10000.5).length;
      const unitCount = colVals.filter((x) => x.num.val >= 0 && x.num.val <= 1.005).length;
      const is10kScale =
        !isNormalizedHhi &&
        (hdrIs10k || (!hdrIsUnit && bigCount >= Math.max(1, Math.ceil(colVals.length * 0.4))));
      const upper = is10kScale ? 10000 : 1;

      for (const item of colVals) {
        if (item.num.val < -0.005 || item.num.val > upper + (is10kScale ? 5 : 0.005)) {
          if (!is10kScale && !hdrIsUnit && item.num.val > 1 && item.num.val <= 10000 && unitCount === 0) {
            continue;
          }
          const key = `econ-hhi-bound:${tbl.id}:${item.rIdx}:${item.num.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `econ-hhi-bound-${findings.length + 1}`,
              detector: "econ_inequality_concentration",
              label: `Herfindahl–Hirschman Index (HHI) outside [0, ${upper.toLocaleString("en-US")}] (${item.rowLabel})`,
              severity: "CRITICAL",
              excerpt: `${tbl.id} · ${item.rowLabel}: ${headers[hhiCol]}=${item.num.raw}`,
              reported: `HHI = ${item.num.raw}`,
              computed: `0 ≤ HHI ≤ ${upper.toLocaleString("en-US")}`,
              explanation: `The Herfindahl–Hirschman Index HHI = Σ s_i² is mathematically bounded in [0, ${upper.toLocaleString("en-US")}], contradicting printed HHI = ${item.num.raw}.`,
              assumption:
                "Applies to standard Herfindahl–Hirschman concentration indices on [0, 1] or [0, 10,000] scale.",
            });
          }
          continue;
        }

        if (!isNormalizedHhi && item.nVal !== null) {
          const lb = computeHhiLowerBound(item.nVal, is10kScale);
          const tol = item.num.halfUlp + (is10kScale ? 5 : 0.005);
          if (item.num.val < lb - tol) {
            const key = `econ-hhi-lb:${tbl.id}:${item.rIdx}:${item.num.raw}:${item.nVal}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `econ-hhi-lb-${findings.length + 1}`,
                detector: "econ_inequality_concentration",
                label: `HHI falls below Cauchy–Schwarz lower bound ${is10kScale ? "10,000/N" : "1/N"} (${item.rowLabel})`,
                severity: "CRITICAL",
                excerpt: `${tbl.id} · ${item.rowLabel}: N=${item.nVal}, HHI=${item.num.raw}`,
                reported: `HHI = ${item.num.raw} with N = ${item.nVal}`,
                computed: `HHI ≥ ${is10kScale ? `10,000 / ${item.nVal}` : `1 / ${item.nVal}`} = ${lb.toFixed(is10kScale ? 1 : 4)}`,
                explanation: `By Cauchy–Schwarz, the minimum possible HHI across N = ${item.nVal} entities occurs at equal shares (1/N), giving HHI ≥ ${lb.toFixed(is10kScale ? 1 : 4)}, contradicting printed ${item.num.raw}.`,
                assumption:
                  "Applies to unnormalized HHI = Σ s_i² across N exhaustive market participants (not normalized HHI* = (HHI − 1/N)/(1 − 1/N)).",
              });
            }
          }
        }
      }
    }

    const shareCol = headers.findIndex((h) =>
      /^(?:market\s+share|share(?:\s*\(%\))?|revenue\s+share|enrollment\s+share)(?:\s*\([^)]*\))?$/i.test(
        h.trim(),
      ),
    );
    if (shareCol !== -1 && /\b(?:hhi|herfindahl)\b/i.test(`${tbl.caption} ${tbl.rows.map((r) => r[0] ?? "").join(" ")}`)) {
      const shares: NumVal[] = [];
      let hhiReported: NumVal | null = null;
      let hhiRowLine = "";
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || row.length <= shareCol) continue;
        const r0 = (row[0] ?? "").trim();
        if (/^(?:hhi|herfindahl(?:[- ]?hirschman)?(?:\s+index)?)\b/i.test(r0)) {
          hhiReported = parseLeadingNum(row[shareCol] ?? "") ?? parseLeadingNum(row[1] ?? "");
          hhiRowLine = row.join(" ");
          continue;
        }
        if (/^(?:total|sum|all|other|others|rest)\b/i.test(r0)) {
          if (/^(?:other|others|rest)\b/i.test(r0)) {
            shares.length = 0;
            break;
          }
          continue;
        }
        const sh = parseLeadingNum(row[shareCol] ?? "");
        if (sh && sh.val >= 0) shares.push(sh);
      }
      if (hhiReported && shares.length >= 2) {
        const sumShares = shares.reduce((a, b) => a + b.val, 0);
        const pctMode = sumShares > 95 && sumShares < 105;
        const unitMode = sumShares > 0.95 && sumShares < 1.05;
        if (pctMode || unitMode) {
          const expHhi = computeHhi(
            shares.map((s) => s.val),
            pctMode,
          );
          const expUnit = pctMode ? expHhi / 10000 : expHhi;
          const exp10k = pctMode ? expHhi : expHhi * 10000;
          const repVal = hhiReported.val;
          const fits10k = Math.abs(repVal - exp10k) <= Math.max(hhiReported.halfUlp + 25, exp10k * 0.05);
          const fitsUnit = Math.abs(repVal - expUnit) <= Math.max(hhiReported.halfUlp + 0.015, expUnit * 0.05);
          if (!fits10k && !fitsUnit) {
            const target = repVal > 2 ? exp10k : expUnit;
            const key = `econ-hhi-sum:${tbl.id}:${hhiReported.raw}:${target.toFixed(2)}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `econ-hhi-sum-${findings.length + 1}`,
                detector: "econ_inequality_concentration",
                label: "Printed HHI contradicts sum of squared market shares Σ s_i²",
                severity: "CRITICAL",
                excerpt: `${tbl.id} · ${hhiRowLine.slice(0, 140)}`,
                reported: `HHI = ${hhiReported.raw}`,
                computed: `Σ s_i² = ${target.toFixed(repVal > 2 ? 1 : 4)}`,
                explanation: `Squaring and summing the ${shares.length} exhaustive market shares (summing to ${sumShares.toFixed(2)}${pctMode ? "%" : ""}) yields HHI = ${target.toFixed(repVal > 2 ? 1 : 4)}, contradicting printed HHI = ${hhiReported.raw}.`,
                assumption: "Applies when the table lists every market participant share exhaustively with no residual 'Other' bin.",
              });
            }
          }
        }
      }
    }

    const crCols: Array<{ k: number; col: number }> = [];
    for (let c = 1; c < headers.length; c++) {
      const m = (headers[c] ?? "").trim().match(/^cr\s*[-_]?\s*(\d{1,2})(?:\s*\(%\))?$/i);
      if (m?.[1]) {
        const k = Number(m[1]);
        if (k >= 1 && k <= 20) crCols.push({ k, col: c });
      }
    }
    if (crCols.length >= 2) {
      const sortedCr = crCols.toSorted((a, b) => a.k - b.k);
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || isSpanningRow(row)) continue;
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
        for (let idx = 0; idx + 1 < sortedCr.length; idx++) {
          const loCr = sortedCr[idx];
          const hiCr = sortedCr[idx + 1];
          if (!loCr || !hiCr || loCr.k >= hiCr.k) continue;
          const vLo = parseLeadingNum(row[loCr.col] ?? "");
          const vHi = parseLeadingNum(row[hiCr.col] ?? "");
          if (!vLo || !vHi || vLo.val < 0 || vHi.val < 0) continue;
          const tol = vLo.halfUlp + vHi.halfUlp + (vLo.val > 1 || vHi.val > 1 ? 0.5 : 0.005);
          if (vLo.val > vHi.val + tol) {
            const key = `econ-cr-mono:${tbl.id}:${rIdx}:${loCr.k}:${hiCr.k}:${vLo.raw}:${vHi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `econ-cr-mono-${findings.length + 1}`,
                detector: "econ_inequality_concentration",
                label: `Concentration ratio CR${loCr.k} exceeds CR${hiCr.k} (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: `${tbl.id} · ${rowLabel}: CR${loCr.k}=${vLo.raw}, CR${hiCr.k}=${vHi.raw}`,
                reported: `CR${loCr.k} = ${vLo.raw}, CR${hiCr.k} = ${vHi.raw}`,
                computed: `CR${loCr.k} ≤ CR${hiCr.k} always`,
                explanation: `The cumulative share of the top ${loCr.k} firms (CR${loCr.k} = ${vLo.raw}) cannot exceed the cumulative share of the top ${hiCr.k} firms (CR${hiCr.k} = ${vHi.raw}).`,
                assumption: "Applies to k-firm concentration ratios on the same market and scale.",
              });
            }
          }
        }
      }
    }

    const top10Col = headers.findIndex((h) =>
      /^(?:top\s*10\s*%?|d\s*10|decile\s*10|richest\s*10\s*%?|highest\s*10\s*%?)(?:\s*\([^)]*\))?$/i.test(
        h.trim(),
      ),
    );
    const bot40Col = headers.findIndex((h) =>
      /^(?:bottom\s*40\s*%?|poorest\s*40\s*%?|lowest\s*40\s*%?)(?:\s*\([^)]*\))?$/i.test(h.trim()),
    );
    const palmaCol = headers.findIndex((h) =>
      /^(?:palma(?:\s+ratio|\s+index)?)(?:\s*\([^)]*\))?$/i.test(h.trim()),
    );
    if (top10Col !== -1 && bot40Col !== -1 && palmaCol !== -1) {
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || Math.max(top10Col, bot40Col, palmaCol) >= row.length || isSpanningRow(row)) {
          continue;
        }
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
        const t10 = parseLeadingNum(row[top10Col] ?? "");
        const b40 = parseLeadingNum(row[bot40Col] ?? "");
        const pal = parseLeadingNum(row[palmaCol] ?? "");
        if (!t10 || !b40 || !pal || t10.val <= 0 || b40.val - b40.halfUlp <= 0 || pal.val <= 0) {
          continue;
        }
        const exp = computePalmaRatio(t10.val, b40.val);
        const lo = (t10.val - t10.halfUlp) / (b40.val + b40.halfUlp);
        const hi = (t10.val + t10.halfUlp) / (b40.val - b40.halfUlp);
        const tol = pal.halfUlp + Math.max(0.05, exp * 0.06);
        if (pal.val < lo - tol || pal.val > hi + tol) {
          const key = `econ-palma:${tbl.id}:${rIdx}:${t10.raw}:${b40.raw}:${pal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `econ-palma-${findings.length + 1}`,
              detector: "econ_inequality_concentration",
              label: `Palma ratio contradicts Top 10% / Bottom 40% shares (${rowLabel})`,
              severity: Math.abs(pal.val - exp) / exp >= 0.25 ? "CRITICAL" : "HIGH",
              excerpt: `${tbl.id} · ${rowLabel}: Top10%=${t10.raw}, Bottom40%=${b40.raw}, Palma=${pal.raw}`,
              reported: `Palma = ${pal.raw}`,
              computed: `Top 10% / Bottom 40% = ${t10.raw} / ${b40.raw} = ${exp.toFixed(3)}`,
              explanation: `The Palma ratio is algebraically defined as the income share of the richest 10% divided by that of the poorest 40%: ${t10.raw} / ${b40.raw} = ${exp.toFixed(3)}, contradicting printed ${pal.raw}.`,
              assumption: "Applies when Top 10%, Bottom 40%, and Palma ratio summarize the same income/consumption distribution.",
            });
          }
        }
      }
    }

    const q1Col = headers.findIndex((h) =>
      /^(?:q\s*1|quintile\s*1|poorest\s*20\s*%?|bottom\s*20\s*%?|lowest\s+quintile)(?:\s*\([^)]*\))?$/i.test(
        h.trim(),
      ),
    );
    const q5Col = headers.findIndex((h) =>
      /^(?:q\s*5|quintile\s*5|richest\s*20\s*%?|top\s*20\s*%?|highest\s+quintile)(?:\s*\([^)]*\))?$/i.test(
        h.trim(),
      ),
    );
    const s8020Col = headers.findIndex((h) =>
      /^(?:s\s*80\s*\/\s*s?\s*20|q\s*5\s*\/\s*q\s*1|20\s*[:/]\s*20\s*ratio|quintile\s+share\s+ratio)(?:\s*\([^)]*\))?$/i.test(
        h.trim(),
      ),
    );
    if (q1Col !== -1 && q5Col !== -1 && s8020Col !== -1) {
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || Math.max(q1Col, q5Col, s8020Col) >= row.length || isSpanningRow(row)) continue;
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
        const q1 = parseLeadingNum(row[q1Col] ?? "");
        const q5 = parseLeadingNum(row[q5Col] ?? "");
        const rat = parseLeadingNum(row[s8020Col] ?? "");
        if (!q1 || !q5 || !rat || q5.val <= 0 || q1.val - q1.halfUlp <= 0 || rat.val <= 0) continue;
        const exp = q5.val / q1.val;
        const lo = (q5.val - q5.halfUlp) / (q1.val + q1.halfUlp);
        const hi = (q5.val + q5.halfUlp) / (q1.val - q1.halfUlp);
        const tol = rat.halfUlp + Math.max(0.08, exp * 0.06);
        if (rat.val < lo - tol || rat.val > hi + tol) {
          const key = `econ-s8020:${tbl.id}:${rIdx}:${q5.raw}:${q1.raw}:${rat.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `econ-s8020-${findings.length + 1}`,
              detector: "econ_inequality_concentration",
              label: `Quintile share ratio (S80/S20 or Q5/Q1) contradicts Q5 / Q1 (${rowLabel})`,
              severity: Math.abs(rat.val - exp) / exp >= 0.25 ? "CRITICAL" : "HIGH",
              excerpt: `${tbl.id} · ${rowLabel}: Q1=${q1.raw}, Q5=${q5.raw}, Ratio=${rat.raw}`,
              reported: `${headers[s8020Col]} = ${rat.raw}`,
              computed: `Q5 / Q1 = ${q5.raw} / ${q1.raw} = ${exp.toFixed(2)}`,
              explanation: `Dividing top-quintile share Q5 (${q5.raw}) by bottom-quintile share Q1 (${q1.raw}) gives ${exp.toFixed(2)}, contradicting printed ${rat.raw}.`,
              assumption: "Applies when Q1, Q5, and S80/S20 (Q5/Q1) describe the same distribution.",
            });
          }
        }
      }
    }

    const isDecileShareTbl =
      /\b(?:income\s+shares?|wealth\s+shares?|consumption\s+shares?|decile\s+shares?|lorenz)\b/i.test(
        tblCtx,
      ) && !/\b(?:cumulative|prevalence|mortality|rate|mean|median|odds|hazard|sd|se|95%\s*ci)\b/i.test(tblCtx);
    if (isDecileShareTbl) {
      const dCols: number[] = Array(10).fill(-1);
      for (let c = 1; c < headers.length; c++) {
        const h = (headers[c] ?? "").trim();
        const dm = h.match(/^(?:d|decile)\s*(\d{1,2})(?:\s*\([^)]*\))?$/i);
        if (dm?.[1]) {
          const idx = Number(dm[1]) - 1;
          if (idx >= 0 && idx < 10) dCols[idx] = c;
        }
      }
      if (dCols.every((c) => c !== -1)) {
        for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          if (!row || isSpanningRow(row)) continue;
          const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
          if (/\b(?:cumulative|ratio|change|diff|p[\s-]*val|total)\b/i.test(rowLabel)) continue;
          const vals = dCols.map((c) => parseLeadingNum(row[c] ?? ""));
          if (vals.some((v) => v === null || v.val < 0)) continue;
          const nums = vals.filter((v): v is NumVal => v !== null);
          if (nums.length !== 10) continue;
          const sum = nums.reduce((a, b) => a + b.val, 0);
          const isProp = nums.every((x) => !x.isPercent && x.val <= 1) && sum <= 2.5;
          const target = isProp ? 1 : 100;
          const sumTol = isProp ? 0.04 : 4.0;
          if (Math.abs(sum - target) > sumTol) {
            const key = `econ-dec-sum:${tbl.id}:${rIdx}:${sum.toFixed(2)}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `econ-dec-sum-${findings.length + 1}`,
                detector: "econ_inequality_concentration",
                label: `Decile shares D1–D10 do not sum to ${isProp ? "1.00" : "100%"} (${rowLabel})`,
                severity: Math.abs(sum - target) > (isProp ? 0.1 : 10) ? "CRITICAL" : "HIGH",
                excerpt: `${tbl.id} · ${rowLabel}: D1..D10 sum=${sum.toFixed(2)}${isProp ? "" : "%"}`,
                reported: `Σ D1..D10 = ${sum.toFixed(2)}${isProp ? "" : "%"}`,
                computed: `Exact Lorenz decile share sum = ${isProp ? "1.00" : "100.0%"}`,
                explanation: `Exhaustive income/wealth decile shares D1–D10 must sum to ${isProp ? "1.00" : "100%"}, whereas printed values sum to ${sum.toFixed(2)}${isProp ? "" : "%"}.`,
                assumption: "Applies to non-cumulative shares across all 10 deciles.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanEconCeaIcerClosure(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:icer|icur|incremental\s+cost[- ]?effectiveness|cost[- ]?utility|qalys?|dalys?|lygs?|life[- ]?years?\s+gained)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const tables = parseTablesFromText(norm);
  const DOMINANCE_CELL_RE =
    /\b(?:dominat(?:ed|ing|ant)|cost[- ]?saving|less\s+costly|extended(?:ly)?|strong(?:ly)?|weak(?:ly)?|reference|baseline|comparator|^ref\.?$|^base$|^na$|^n\/a$)\b/i;

  for (const tbl of tables) {
    const { headers, startRow } = resolveTableHeaders(tbl);
    const tblCtx = `${tbl.caption} ${headers.join(" ")}`;
    if (!/\b(?:icer|icur|cost|qaly|daly|lyg|effectiveness|utility)\b/i.test(tblCtx)) continue;
    if (/^(?:study|author|first\s+author|article)(?:\s*[,(]|\s+year|\s+and\s+year|$)/i.test((headers[0] ?? "").trim())) {
      continue;
    }

    const isPsaTable =
      /\b(?:probabilistic|psa\b|monte\s*carlo|mean\s+of\s+icers?|median\s+icer|bootstrap)\b/i.test(
        tblCtx,
      );

    let costCol = -1;
    let dCostCol = -1;
    let effCol = -1;
    let dEffCol = -1;
    let icerCol = -1;
    let icerCiCol = -1;

    const icerCols: number[] = [];
    const dCostCols: number[] = [];
    const costCols: number[] = [];
    for (let c = 1; c < headers.length; c++) {
      const h = (headers[c] ?? "").trim();
      if (!h) continue;
      if (/\b(?:p[\s-]*val|prob(?:ability)?|willingness|wtp|nmb|inmb|net\s+monetary|nhb|ceac|rank)\b/i.test(h)) {
        continue;
      }
      if (
        /\b(?:icer|icur|incremental\s+cost[- ]?effectiveness|cost\s*(?:per|\/)\s*(?:qaly|daly|lyg?|life[- ]?year))\b/i.test(
          h,
        ) &&
        !/\b(?:ci|95%|ui|cri|range|interval|prob)\b/i.test(h)
      ) {
        icerCols.push(c);
      } else if (
        /(?:(?:incremental|delta|Δ|diff(?:erence)?|additional|net|change\s+in)\s*(?:total\s+|mean\s+|discounted\s+)?costs?|\bcost\s+(?:diff(?:erence)?|saving|change)\b|Δ\s*c\b)/i.test(
          h,
        ) &&
        !/\b(?:effectiveness|qaly|daly|icer|ratio|ci|95%)\b/i.test(h)
      ) {
        dCostCols.push(c);
      } else if (
        dEffCol === -1 &&
        /(?:(?:incremental|delta|Δ|diff(?:erence)?|additional|gained|averted|net)\s*(?:total\s+|mean\s+|discounted\s+)?(?:qalys?|dalys?|lygs?|lys?|life[- ]?years?|effectiveness|effect|utility|health\s+outcome)|\b(?:qaly|daly|lyg?|effect(?:iveness)?)\s*(?:diff(?:erence)?|gain(?:ed)?|averted|change|saved)\b|Δ\s*e\b)/i.test(
          h,
        ) &&
        !/\b(?:cost|icer|ratio|ci|95%)\b/i.test(h)
      ) {
        dEffCol = c;
      } else if (
        /\b(?:total\s+costs?|mean\s+costs?|expected\s+costs?|discounted\s+costs?|lifetime\s+costs?|costs?|arm\s*\(cost)\b/i.test(
          h,
        ) &&
        !/\b(?:incremental|delta|Δ|diff|saving|icer|per\s+qaly|per\s+daly|effectiveness|ratio|ci|95%|%)\b/i.test(
          h,
        )
      ) {
        costCols.push(c);
      } else if (
        effCol === -1 &&
        /\b(?:total\s+(?:qalys?|dalys?|lygs?|life[- ]?years?)|mean\s+(?:qalys?|dalys?|lygs?)|expected\s+(?:qalys?|dalys?)|discounted\s+(?:qalys?|dalys?)|qalys?|dalys?|lygs?|life[- ]?years?|effectiveness)\b/i.test(
          h,
        ) &&
        !/\b(?:incremental|delta|Δ|diff|gain|avert|cost|icer|ratio|ci|95%|%)\b/i.test(h)
      ) {
        effCol = c;
      }
    }

    if (icerCols.length > 0) {
      const primaryIcerCols = icerCols.filter(
        (c) => !/\b(?:relative\s+icer|incremental\s+icer|stepwise)\b/i.test(headers[c] ?? ""),
      );
      const candIcers = primaryIcerCols.length > 0 ? primaryIcerCols : icerCols;
      const qalyDalyIcer = candIcers.find((c) => /\b(?:qaly|daly)\b/i.test(headers[c] ?? ""));
      icerCol = qalyDalyIcer ?? candIcers[0] ?? -1;
      if (icerCol !== -1 && icerCol + 1 < headers.length && isPureCiHeader(headers[icerCol + 1] ?? "")) {
        icerCiCol = icerCol + 1;
      }
    }
    const prevIcerCol =
      icerCol !== -1 ? (icerCols.findLast((c) => c < icerCol) ?? 0) : 0;
    const hasCostOffsetCol = headers.some((h) =>
      /\b(?:costs?\s+saved|cost\s+offset|treatment\s+costs?\s+saved|savings)\b/i.test(h),
    );
    if (dCostCols.length > 0) {
      const sameBlockDCosts = dCostCols.filter(
        (c) => c > prevIcerCol && (icerCol === -1 || c < icerCol),
      );
      dCostCol =
        sameBlockDCosts[sameBlockDCosts.length - 1] ??
        (icerCol !== -1 ? dCostCols.findLast((c) => c < icerCol) : dCostCols[dCostCols.length - 1]) ??
        -1;
    }
    if (costCols.length === 1) {
      costCol = costCols[0] ?? -1;
    }

    const icerHdrText = icerCol !== -1 ? (headers[icerCol] ?? "") : "";
    const icerWantsQaly = /\bqaly/i.test(icerHdrText);
    const icerWantsDaly = /\bdaly/i.test(icerHdrText);
    const icerWantsLy = !icerWantsQaly && !icerWantsDaly && /\b(?:lyg?|life[- ]?year)/i.test(icerHdrText);

    const dEffCandidates: Array<{ col: number; priority: number }> = [];
    for (let c = Math.max(1, prevIcerCol + 1); c < (icerCol !== -1 ? icerCol : headers.length); c++) {
      if (c === icerCol || c === icerCiCol || c === dCostCol || c === costCol) continue;
      const h = (headers[c] ?? "").trim();
      if (
        !h ||
        /\b(?:cost|icer|ratio|ci|95%|p[\s-]*val|prob|wtp|nmb|ghg|carbon|co2|emission)\b|[$€£¥]\s*\/|\bper\s+(?:qaly|daly|ly)|\/\s*(?:qaly|daly|ly|evly)/i.test(
          h,
        )
      ) {
        continue;
      }
      const isExplicitDelta = /(?:incremental|delta|Δ|diff(?:erence)?|net\s+gain|additional|Δ\s*e\b)/i.test(h);
      const isEffWord = /(?:qalys?|dalys?|lygs?|lys?|life[- ]?years?|effectiveness|effect|utility|health\s+outcome)/i.test(h);
      const isGainWord = /(?:gained|averted|saved)/i.test(h);
      if (!isEffWord) continue;
      if (!isExplicitDelta && !(isGainWord && !/^effectiveness\b/i.test(h))) continue;
      let prio = isExplicitDelta ? 10 : 1;
      if (icerWantsQaly && /\bqaly/i.test(h)) prio += 20;
      else if (icerWantsDaly && /\bdaly/i.test(h)) prio += 20;
      else if (icerWantsLy && /\b(?:lyg?|life[- ]?year)/i.test(h)) prio += 20;
      else if (!icerWantsLy && /\b(?:qaly|daly)/i.test(h)) prio += 15;
      else if (icerWantsQaly && /\b(?:lyg?|life[- ]?year)/i.test(h) && !/\bqaly/i.test(h)) prio -= 5;
      dEffCandidates.push({ col: c, priority: prio });
    }
    if (dEffCandidates.length > 0) {
      dEffCandidates.sort((a, b) => b.priority - a.priority || a.col - b.col);
      dEffCol = dEffCandidates[0]?.col ?? -1;
    } else if (icerCols.length > 1) {
      dEffCol = -1;
    }

    if (hasCostOffsetCol) continue;
    if (icerCol === -1 && (dCostCol === -1 || costCol === -1)) continue;

    const costMult = costCol !== -1 ? extractUnitMultiplier(headers[costCol] ?? "") : 1;
    const dCostMult = dCostCol !== -1 ? extractUnitMultiplier(headers[dCostCol] ?? "") : 1;
    const dEffMult = dEffCol !== -1 ? extractUnitMultiplier(headers[dEffCol] ?? "") : 1;
    const icerMult = icerCol !== -1 ? extractUnitMultiplier(headers[icerCol] ?? "") : 1;
    const isDalyEff =
      /\bdalys?\b/i.test(`${headers[effCol] ?? ""} ${headers[dEffCol] ?? ""} ${headers[icerCol] ?? ""}`);

    interface CeaRow {
      rIdx: number;
      rowLabel: string;
      cost: NumVal | null;
      dCost: NumVal | null;
      eff: NumVal | null;
      dEff: NumVal | null;
      icer: NumVal | null;
      icerRaw: string;
      icerCi: CiBounds | null;
    }

    const rows: CeaRow[] = [];
    for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || isSpanningRow(row)) continue;
      const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
      if (/\b(?:scenario|sensitivity|subgroup|panel\s+[a-z]|willingness|wtp)\b/i.test(rowLabel) && row.filter((x) => x.trim()).length <= 2) {
        continue;
      }
      const icerRaw = icerCol !== -1 && icerCol < row.length ? (row[icerCol] ?? "").trim() : "";
      const inlineCi = icerRaw ? parseEstWithInlineCi(icerRaw) : null;
      const adjCi = icerCiCol !== -1 && icerCiCol < row.length ? parseCiCell(row[icerCiCol] ?? "") : null;
      const icerNum =
        icerRaw && !DOMINANCE_CELL_RE.test(icerRaw)
          ? inlineCi
            ? inlineCi.est
            : parseLeadingNum(icerRaw)
          : null;
      rows.push({
        rIdx,
        rowLabel,
        cost: costCol !== -1 && costCol < row.length ? parseLeadingNum(row[costCol] ?? "") : null,
        dCost: dCostCol !== -1 && dCostCol < row.length ? parseLeadingNum(row[dCostCol] ?? "") : null,
        eff: effCol !== -1 && effCol < row.length ? parseLeadingNum(row[effCol] ?? "") : null,
        dEff: dEffCol !== -1 && dEffCol < row.length ? parseLeadingNum(row[dEffCol] ?? "") : null,
        icer: icerNum,
        icerRaw,
        icerCi: inlineCi ? inlineCi.ci : adjCi,
      });
    }

      for (const r of rows) {
      if (r.icer && r.icerCi && !isUnitScale100CiMatch(r.icer.val, r.icerCi.lo, r.icerCi.hi)) {
        const tol = r.icer.halfUlp + Math.max(r.icerCi.loHalf, r.icerCi.hiHalf) + Math.max(1, Math.abs(r.icer.val) * 0.01);
        if (r.icer.val < r.icerCi.lo - tol || r.icer.val > r.icerCi.hi + tol) {
          const key = `cea-ci:${tbl.id}:${r.rIdx}:${r.icer.raw}:${r.icerCi.loRaw}:${r.icerCi.hiRaw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `econ-cea-ci-${findings.length + 1}`,
              detector: "econ_cea_icer_closure",
              label: `ICER estimate falls outside its printed 95% CI/UI (${r.rowLabel})`,
              severity: "CRITICAL",
              excerpt: `${tbl.id} · ${r.rowLabel}: ICER=${r.icer.raw}, 95% CI=[${r.icerCi.loRaw}, ${r.icerCi.hiRaw}]`,
              reported: `ICER = ${r.icer.raw} (95% CI: ${r.icerCi.loRaw} to ${r.icerCi.hiRaw})`,
              computed: `Point estimate must lie inside [${r.icerCi.loRaw}, ${r.icerCi.hiRaw}]`,
              explanation: `The printed ICER (${r.icer.raw}) falls strictly outside its own reported 95% interval [${r.icerCi.loRaw}, ${r.icerCi.hiRaw}].`,
              assumption: "Applies when the ICER and its uncertainty interval use the same units and strategy comparison.",
            });
          }
        }
      }
    }

    if (icerCol !== -1 && dCostCol !== -1 && dEffCol !== -1) {
      const scaleCandidates = [1, 1000, 0.001, 100, 0.01, 1e6, 1e-6];
      const scaleMatches = new Map<number, number>();
      const validIcerRows = rows.filter(
        (r) => r.dCost !== null && r.dEff !== null && r.icer !== null && Math.abs(r.dEff.val) > r.dEff.halfUlp,
      );

      for (const sc of scaleCandidates) {
        let hits = 0;
        for (const r of validIcerRows) {
          if (!r.dCost || !r.dEff || !r.icer) continue;
          const dc = r.dCost.val * dCostMult;
          const de = r.dEff.val * dEffMult;
          const ic = r.icer.val * icerMult;
          const rawRatio = Math.abs(dc / de) * sc;
          if (Math.abs(Math.abs(ic) - rawRatio) <= Math.max(50, rawRatio * 0.12)) hits++;
        }
        scaleMatches.set(sc, hits);
      }
      const unitHits = scaleMatches.get(1) ?? 0;
      let bestScale = 1;
      let bestHits = unitHits;
      if (unitHits === 0) {
        for (const [sc, h] of scaleMatches.entries()) {
          if (h > bestHits) {
            bestHits = h;
            bestScale = sc;
          }
        }
      }
      const effScale =
        unitHits > 0
          ? 1
          : bestHits >= Math.max(2, Math.ceil(validIcerRows.length * 0.6))
            ? bestScale
            : 1;

      for (const r of validIcerRows) {
        if (!r.dCost || !r.dEff || !r.icer) continue;
        if (r.dCost.isPercent || r.dEff.isPercent || r.icer.isPercent) continue;
        if (/\b(?:million|billion|thousand)\b/i.test(r.icerRaw)) continue;
        const dc = r.dCost.val * dCostMult;
        const dcHalf = r.dCost.halfUlp * dCostMult;
        const de = r.dEff.val * dEffMult;
        const deHalf = r.dEff.halfUlp * dEffMult;
        const ic = r.icer.val * icerMult;
        const icHalf = r.icer.halfUlp * icerMult;

        if (Math.abs(de) - deHalf <= 1e-5) continue;

        const corners = [
          ((dc - dcHalf) / (de - deHalf)) * effScale,
          ((dc - dcHalf) / (de + deHalf)) * effScale,
          ((dc + dcHalf) / (de - deHalf)) * effScale,
          ((dc + dcHalf) / (de + deHalf)) * effScale,
        ].filter((v) => Number.isFinite(v));
        if (corners.length < 4) continue;
        const rawExp = computeIcer(dc, de) * effScale;

        const loSigned = Math.min(...corners);
        const hiSigned = Math.max(...corners);
        const loAbs = Math.min(...corners.map((v) => Math.abs(v)));
        const hiAbs = Math.max(...corners.map((v) => Math.abs(v)));

        if (!isDalyEff && dc > dcHalf && de > deHalf && ic < -Math.max(10, icHalf)) {
          const key = `cea-sign:${tbl.id}:${r.rIdx}:${r.dCost.raw}:${r.dEff.raw}:${r.icer.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `econ-cea-sign-${findings.length + 1}`,
              detector: "econ_cea_icer_closure",
              label: `Positive ΔCost and ΔEffect yield negative printed ICER (${r.rowLabel})`,
              severity: "CRITICAL",
              excerpt: `${tbl.id} · ${r.rowLabel}: ΔCost=${r.dCost.raw}, ΔEffect=${r.dEff.raw}, ICER=${r.icer.raw}`,
              reported: `ΔCost = ${r.dCost.raw}, ΔEffect = ${r.dEff.raw}, ICER = ${r.icer.raw}`,
              computed: `ICER = ΔCost / ΔEffect = ${rawExp.toFixed(1)} > 0`,
              explanation: `Both incremental cost (${r.dCost.raw}) and incremental effectiveness (${r.dEff.raw}) are strictly positive, so ICER = ΔCost / ΔEffect must be positive (${rawExp.toFixed(1)}), contradicting printed ${r.icer.raw}.`,
              assumption: "Applies to cost-per-QALY/LYG tables where positive ΔEffect indicates health gain.",
              proof: buildVerifiedProof("ratio", [dc * effScale, de], r.icer.raw),
            });
          }
          continue;
        }

        const relMargin = isPsaTable ? 0.45 : 0.15;
        const absMargin = Math.max(icHalf + 50, Math.abs(rawExp) * relMargin);
        const fitsSigned = ic + icHalf >= loSigned - absMargin && ic - icHalf <= hiSigned + absMargin;
        const fitsAbsDaly =
          isDalyEff &&
          Math.abs(ic) + icHalf >= loAbs - absMargin &&
          Math.abs(ic) - icHalf <= hiAbs + absMargin;

        if (fitsSigned || fitsAbsDaly) continue;

        const isEuroThousandsIcer =
          /^-?\d{1,3}\.\d{3}$/.test(r.icer.raw) &&
          Math.abs(ic * 1000 - rawExp) <= Math.max(200, Math.abs(rawExp) * 0.12);
        const isThousandsScaleIcer =
          Math.abs(ic) > 0 &&
          Math.abs(ic) < 2000 &&
          Math.abs(ic * 1000 - rawExp) <= Math.max(500, Math.abs(rawExp) * 0.08);
        const isThousandsScaleDeff =
          Math.abs(de) > 0 &&
          Math.abs(de) < 500 &&
          Math.abs(rawExp / 1000 - ic) <= Math.max(200, Math.abs(ic) * 0.08);
        if (isEuroThousandsIcer || isThousandsScaleIcer || isThousandsScaleDeff) continue;

        let matchesFrontierPair = false;
        for (const other of rows) {
          if (other === r) continue;
          if (r.cost && r.eff && other.cost && other.eff) {
            const fDc = (r.cost.val - other.cost.val) * costMult;
            const fDe = r.eff.val - other.eff.val;
            if (Math.abs(fDe) > r.eff.halfUlp + other.eff.halfUlp + 1e-5) {
              const fIcer = fDc / fDe;
              const fSlack =
                ((r.eff.halfUlp + other.eff.halfUlp) / Math.max(1e-5, Math.abs(fDe))) *
                Math.abs(fIcer);
              if (
                Math.abs(ic - fIcer) <= Math.max(icHalf + fSlack + 200, Math.abs(fIcer) * 0.15) ||
                (isDalyEff &&
                  Math.abs(Math.abs(ic) - Math.abs(fIcer)) <=
                    Math.max(icHalf + fSlack + 200, Math.abs(fIcer) * 0.15))
              ) {
                matchesFrontierPair = true;
                break;
              }
            }
          }
          if (other.dCost && other.dEff) {
            const fDc = (r.dCost.val - other.dCost.val) * dCostMult;
            const fDe = (r.dEff.val - other.dEff.val) * dEffMult;
            const fDeHalf = (r.dEff.halfUlp + other.dEff.halfUlp) * dEffMult;
            if (Math.abs(fDe) > fDeHalf + 1e-5) {
              const fIcer = (fDc / fDe) * effScale;
              const fSlack = (fDeHalf / Math.max(1e-5, Math.abs(fDe))) * Math.abs(fIcer);
              if (
                Math.abs(ic - fIcer) <= Math.max(icHalf + fSlack + 250, Math.abs(fIcer) * 0.2) ||
                (isDalyEff &&
                  Math.abs(Math.abs(ic) - Math.abs(fIcer)) <=
                    Math.max(icHalf + fSlack + 250, Math.abs(fIcer) * 0.2))
              ) {
                matchesFrontierPair = true;
                break;
              }
            }
          }
        }
        if (matchesFrontierPair) continue;

        if (/\b(?:mg\/dl|mmhg|mmol|hbA1c|bmi|kg\/m|systolic|diastolic)\b/i.test(r.rowLabel)) {
          continue;
        }

        const targetExp = isDalyEff && rawExp < 0 && ic > 0 ? -rawExp : rawExp;
        const fold = Math.max(
          Math.abs(ic) / Math.max(Math.abs(targetExp), 1),
          Math.abs(targetExp) / Math.max(Math.abs(ic), 1),
        );
        const relDiff = Math.abs(ic - targetExp) / Math.max(Math.abs(targetExp), 1);
        if (isPsaTable && relDiff < 0.5) continue;
        if (relDiff < 0.18 || Math.abs(ic - targetExp) < 100) continue;

        const key = `cea-icer:${tbl.id}:${r.rIdx}:${r.dCost.raw}:${r.dEff.raw}:${r.icer.raw}`;
        if (seen.has(key)) continue;
        seen.add(key);

        findings.push({
          id: `econ-cea-icer-${findings.length + 1}`,
          detector: "econ_cea_icer_closure",
          label: `ICER contradicts ΔCost / ΔEffect ratio (${r.rowLabel})`,
          severity: fold >= 1.5 || relDiff >= 0.35 ? "CRITICAL" : "HIGH",
          excerpt: `${tbl.id} · ${r.rowLabel}: ΔCost=${r.dCost.raw}, ΔEffect=${r.dEff.raw}, ICER=${r.icer.raw}`,
          reported: `ICER = ${r.icer.raw}`,
          computed: `ΔCost / ΔEffect = ${targetExp.toFixed(1)} (rounding band [${(isDalyEff && targetExp > 0 ? loAbs : loSigned).toFixed(1)}, ${(isDalyEff && targetExp > 0 ? hiAbs : hiSigned).toFixed(1)}])`,
          explanation: `Dividing printed incremental cost (${r.dCost.raw}) by incremental effectiveness (${r.dEff.raw}) yields ICER = ${targetExp.toFixed(1)} (propagating half-ULP rounding bounds), contradicting printed ICER = ${r.icer.raw} (${(relDiff * 100).toFixed(1)}% discrepancy).`,
          assumption:
            "Applies to deterministic ratio-of-means ICER = ΔCost / ΔEffect on matching currency and effectiveness units.",
        });
      }
    }

    const isScenarioOrDisaggTbl =
      /\b(?:scenario|sensitivity|subgroup|one[- ]?way|deterministic\s+sensitivity|dsa\b|category|categories|component|resource\s+use|cost\s+breakdown|disaggregat|annual\s+cost|parameter|threshold)\b/i.test(
        tblCtx,
      );
    const hasBaselineRefRow = rows.some((r) => r.cost !== null && r.dCost === null);
    const hasZeroOrEmptyBaselineRow = rows.some((r) => r.cost === null && r.dCost === null);
    if (
      costCol !== -1 &&
      costCols.length === 1 &&
      dCostCol !== -1 &&
      costMult === dCostMult &&
      !isScenarioOrDisaggTbl &&
      hasBaselineRefRow &&
      rows.length >= 2
    ) {
      const costRows = rows.filter((r) => r.cost !== null);
      if (costRows.length >= 2) {
        let validSubs = 0;
        const badSubs: Array<{ row: CeaRow; closestDiff: number; nearestExp: number }> = [];
        for (let idx = 0; idx < rows.length; idx++) {
          const r = rows[idx];
          if (!r || !r.cost || !r.dCost || r.cost.isPercent || r.dCost.isPercent) continue;
          if (Math.abs(r.dCost.val) < 1e-6) continue;
          if (
            hasZeroOrEmptyBaselineRow &&
            Math.abs(r.dCost.val - r.cost.val) <= r.cost.halfUlp + r.dCost.halfUlp + 2
          ) {
            validSubs++;
            continue;
          }
          let matchedAny = false;
          let bestGap = Number.POSITIVE_INFINITY;
          let bestExp = 0;
          for (let j = 0; j < rows.length; j++) {
            if (j === idx) continue;
            const other = rows[j];
            if (!other || !other.cost) continue;
            const d1 = r.cost.val - other.cost.val;
            const d2 = other.cost.val - r.cost.val;
            const slack = r.cost.halfUlp + other.cost.halfUlp + r.dCost.halfUlp;
            const tol = Math.max(slack + 5, Math.abs(d1) * 0.04);
            const g1 = Math.abs(r.dCost.val - d1);
            const g2 = Math.abs(r.dCost.val - d2);
            if (g1 <= tol || g2 <= tol) {
              matchedAny = true;
              break;
            }
            if (g1 < bestGap) {
              bestGap = g1;
              bestExp = d1;
            }
          }
          if (matchedAny) validSubs++;
          else badSubs.push({ row: r, closestDiff: bestGap, nearestExp: bestExp });
        }

        if (validSubs >= 1 || (rows.length === 2 && badSubs.length === 1)) {
          for (const b of badSubs) {
            if (!b.row.dCost || !b.row.cost) continue;
            if (b.closestDiff < Math.max(25, Math.abs(b.nearestExp) * 0.1)) continue;
            const key = `cea-dcost:${tbl.id}:${b.row.rIdx}:${b.row.cost.raw}:${b.row.dCost.raw}`;
            if (seen.has(key)) continue;
            seen.add(key);

            findings.push({
              id: `econ-cea-dcost-${findings.length + 1}`,
              detector: "econ_cea_icer_closure",
              label: `CEA incremental cost ΔCost matches no pairwise Cost subtraction (${b.row.rowLabel})`,
              severity: b.closestDiff >= Math.max(200, Math.abs(b.nearestExp) * 0.25) ? "CRITICAL" : "HIGH",
              excerpt: `${tbl.id} · ${b.row.rowLabel}: Cost=${b.row.cost.raw}, ΔCost=${b.row.dCost.raw}`,
              reported: `ΔCost = ${b.row.dCost.raw}`,
              computed: `Nearest pairwise Cost difference = ${b.nearestExp.toFixed(1)}`,
              explanation: `Printed incremental cost ΔCost = ${b.row.dCost.raw} does not match Cost_i − Cost_j against any comparator strategy in the table (nearest pairwise difference = ${b.nearestExp.toFixed(1)}, gap ${b.closestDiff.toFixed(1)}).`,
              assumption:
                "Applies to CEA tables where incremental cost equals the difference between printed strategy costs on the same currency unit.",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanEconOaxacaDecomposition(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:oaxaca|blinder|wagstaff|concentration\s+index|endowments?\s+effect|explained[\s\S]{0,60}unexplained)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const tables = parseTablesFromText(norm);

  for (const tbl of tables) {
    const { headers, startRow } = resolveTableHeaders(tbl);
    const tblCtx = `${tbl.caption} ${headers.join(" ")}`;
    const isOaxacaCtx = /\b(?:oaxaca|blinder|fairlie|decomp|endowment|explained|unexplained)\b/i.test(
      `${tblCtx} ${tbl.rows.map((r) => r[0] ?? "").join(" ")}`,
    );

    if (isOaxacaCtx) {
      let totalCol = -1;
      let expCol = -1;
      let unexpCol = -1;
      let interCol = -1;
      let pctExpCol = -1;
      let pctUnexpCol = -1;

      for (let c = 1; c < headers.length; c++) {
        const h = (headers[c] ?? "").trim();
        if (!h) continue;
        if (/\b(?:se|std\.?\s*err|p[\s-]*val|t[\s-]*stat|z[\s-]*stat|ci|95%)\b/i.test(h)) continue;
        const isPct = /%|percent|share/i.test(h) && !/\d+(?:\.\d+)?\s*%/.test(h);
        if (!isPct && totalCol === -1 && /^(?:total(?:\s+(?:gap|diff(?:erence)?|disparity|effect))?|overall\s+(?:gap|diff(?:erence)?)|raw\s+(?:gap|diff(?:erence)?)|difference)$/i.test(h)) {
          totalCol = c;
        } else if (
          !isPct &&
          expCol === -1 &&
          /^(?:explained(?:\s+(?:component|gap|diff(?:erence)?|effect))?|endowments?(?:\s+effect)?|characteristics?(?:\s+effect)?)$/i.test(
            h,
          )
        ) {
          expCol = c;
        } else if (
          !isPct &&
          unexpCol === -1 &&
          /^(?:unexplained(?:\s+(?:component|gap|diff(?:erence)?|effect))?|coefficients?(?:\s+effect)?|returns?(?:\s+effect)?)$/i.test(
            h,
          )
        ) {
          unexpCol = c;
        } else if (
          !isPct &&
          interCol === -1 &&
          /^(?:interaction(?:\s+(?:component|effect))?)$/i.test(h)
        ) {
          interCol = c;
        } else if (
          isPct &&
          pctExpCol === -1 &&
          /\b(?:explained|endowments?|characteristics?)\b/i.test(h)
        ) {
          pctExpCol = c;
        } else if (
          isPct &&
          pctUnexpCol === -1 &&
          /\b(?:unexplained|coefficients?|returns?)\b/i.test(h)
        ) {
          pctUnexpCol = c;
        }
      }

      if (totalCol !== -1 && expCol !== -1 && unexpCol !== -1) {
        for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          if (!row || Math.max(totalCol, expCol, unexpCol) >= row.length || isSpanningRow(row)) {
            continue;
          }
          const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
          const tot = parseLeadingNum(row[totalCol] ?? "");
          const exp = parseLeadingNum(row[expCol] ?? "");
          const unexp = parseLeadingNum(row[unexpCol] ?? "");
          const inter =
            interCol !== -1 && interCol < row.length ? parseLeadingNum(row[interCol] ?? "") : null;
          if (!tot || !exp || !unexp) continue;
          const sum = computeOaxacaTotal(exp.val, unexp.val, inter ? inter.val : 0);
          const slack = tot.halfUlp + exp.halfUlp + unexp.halfUlp + (inter ? inter.halfUlp : 0);
          const tol = Math.max(slack + 0.015, Math.max(Math.abs(tot.val), Math.abs(sum)) * 0.05);
          const gap = Math.abs(tot.val - sum);
          if (gap > tol && gap >= 0.02) {
            const key = `oax-col:${tbl.id}:${rIdx}:${tot.raw}:${exp.raw}:${unexp.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `econ-oax-col-${findings.length + 1}`,
                detector: "econ_oaxaca_decomposition",
                label: `Oaxaca–Blinder decomposition components do not sum to Total gap (${rowLabel})`,
                severity: gap >= Math.max(0.05, Math.abs(tot.val) * 0.2) ? "CRITICAL" : "HIGH",
                excerpt: `${tbl.id} · ${rowLabel}: Total=${tot.raw}, Explained=${exp.raw}, Unexplained=${unexp.raw}${inter ? `, Interaction=${inter.raw}` : ""}`,
                reported: `Total = ${tot.raw}`,
                computed: `${exp.raw} + ${unexp.raw}${inter ? ` + ${inter.raw}` : ""} = ${sum.toFixed(Math.max(tot.decimals, 3))}`,
                explanation: `In Oaxaca–Blinder decomposition, Total Gap = Explained + Unexplained${inter ? " + Interaction" : ""} = ${sum.toFixed(Math.max(tot.decimals, 3))}, contradicting printed Total = ${tot.raw} (discrepancy ${gap.toFixed(4)}).`,
                assumption:
                  "Applies to additive two-fold or three-fold Oaxaca–Blinder decompositions reported on the same scale.",
              });
            }
          }
        }
      }

      const hasInteractionPctCol = headers.some(
        (h) => /%|percent|share/i.test(h) && /\binteraction\b/i.test(h),
      );
      if (pctExpCol !== -1 && pctUnexpCol !== -1 && interCol === -1 && !hasInteractionPctCol) {
        let alreadyHasValid100Total = false;
        for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          if (!row || Math.max(pctExpCol, pctUnexpCol) >= row.length) continue;
          const lbl = (row[0] ?? "").trim();
          if (!/(?:^total\b|total\s+(?:change|gap|disparity|explained)|^overall\b)/i.test(lbl)) {
            continue;
          }
          const pe = parseLeadingNum(row[pctExpCol] ?? "");
          const pu = parseLeadingNum(row[pctUnexpCol] ?? "");
          if (pe && pu && Math.abs(Math.abs(pe.val + pu.val) - 100) <= pe.halfUlp + pu.halfUlp + 2.5) {
            alreadyHasValid100Total = true;
            break;
          }
        }
        if (!alreadyHasValid100Total) {
          for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
            const row = tbl.rows[rIdx];
            if (!row || Math.max(pctExpCol, pctUnexpCol) >= row.length || isSpanningRow(row)) continue;
            const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
            const isSummaryRow = /^(?:total|overall|all|summary)$/i.test(rowLabel.trim());
            if (!isSummaryRow) continue;
            const pe = parseLeadingNum(row[pctExpCol] ?? "");
            const pu = parseLeadingNum(row[pctUnexpCol] ?? "");
            if (!pe || !pu) continue;
            if (Math.abs(pe.val - 100) <= 1.5 && Math.abs(pu.val - 100) <= 1.5) continue;
            const pSum = pe.val + pu.val;
            const tol = pe.halfUlp + pu.halfUlp + 2.5;
            if (Math.abs(Math.abs(pSum) - 100) > tol) {
              const key = `oax-pct:${tbl.id}:${rIdx}:${pe.raw}:${pu.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `econ-oax-pct-${findings.length + 1}`,
                  detector: "econ_oaxaca_decomposition",
                  label: `Two-fold Oaxaca–Blinder % Explained + % Unexplained ≠ 100% (${rowLabel})`,
                  severity: Math.abs(Math.abs(pSum) - 100) >= 10 ? "CRITICAL" : "HIGH",
                  excerpt: `${tbl.id} · ${rowLabel}: %Explained=${pe.raw}, %Unexplained=${pu.raw}`,
                  reported: `% Explained + % Unexplained = ${pSum.toFixed(1)}%`,
                  computed: "Must sum to 100.0%",
                  explanation: `In a two-fold Oaxaca–Blinder decomposition, Explained and Unexplained percentage shares must sum to 100% (even when signs oppose); printed shares sum to ${pSum.toFixed(1)}%.`,
                  assumption: "Applies to complete two-fold Oaxaca–Blinder percentage decompositions (without a separate third Interaction share).",
                });
              }
            }
          }
        }
      }

      let rowTotal: { rIdx: number; row: string[] } | null = null;
      let rowExp: { rIdx: number; row: string[] } | null = null;
      let rowUnexp: { rIdx: number; row: string[] } | null = null;
      let rowInter: { rIdx: number; row: string[] } | null = null;
      let rowGrp1: { rIdx: number; row: string[] } | null = null;
      let rowGrp2: { rIdx: number; row: string[] } | null = null;
      let multiplePanels = false;

      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || row.length < 2) continue;
        const r0 = (row[0] ?? "").trim();
        if (/^(?:total\s+(?:gap|diff(?:erence)?|disparity)|overall\s+(?:gap|diff(?:erence)?)|difference|gap)$/i.test(r0)) {
          if (rowTotal) multiplePanels = true;
          rowTotal = { rIdx, row };
        } else if (/^(?:(?:total\s+)?explained(?:\s+(?:component|gap|diff(?:erence)?|part))?|endowments?(?:\s+(?:component|effect))?|characteristics?(?:\s+(?:component|effect))?)$/i.test(r0)) {
          if (rowExp) multiplePanels = true;
          rowExp = { rIdx, row };
        } else if (/^(?:(?:total\s+)?unexplained(?:\s+(?:component|gap|diff(?:erence)?|part))?|coefficients?(?:\s+(?:component|effect))?|returns?(?:\s+(?:component|effect))?)$/i.test(r0)) {
          if (rowUnexp) multiplePanels = true;
          rowUnexp = { rIdx, row };
        } else if (/^(?:interaction(?:\s+(?:component|effect))?)$/i.test(r0)) {
          rowInter = { rIdx, row };
        } else if (/^(?:group\s*1|prediction\s*1)$/i.test(r0)) {
          rowGrp1 = { rIdx, row };
        } else if (/^(?:group\s*2|prediction\s*2)$/i.test(r0)) {
          rowGrp2 = { rIdx, row };
        }
      }

      if (!multiplePanels && rowTotal && rowExp && rowUnexp) {
        const lim = Math.min(rowTotal.row.length, rowExp.row.length, rowUnexp.row.length);
        for (let c = 1; c < lim; c++) {
          const hdrC = (headers[c] ?? "").trim();
          const hdrNoCi = hdrC.replace(/\b9[059]\s*%\s*(?:ci|cri|ui)\b/gi, "");
          if (
            /^(?:p|t|z|se|sd|ci|sig\.?|lower|upper|ll|ul|llci|ulci|lci|uci)$/i.test(hdrC) ||
            /(?:^|\s)(?:se|s\.e\.|std\.?\s*err\w*|standard\s+error|p[- ]?val(?:ue)?|p\s*>\s*[zt]|prob\s*>|t[- ]?stat\w*|z[- ]?stat\w*|sig\.?|lower\s*ci|upper\s*ci|ci\s*lower|ci\s*upper|llci|ulci|lci|uci|conf\.?\s*int\w*)(?:\s|$|\)|,)/i.test(
              hdrC,
            ) ||
            hdrC.length === 0
          ) {
            continue;
          }
          const isPctCol = /%|percent|share|contribution\s*\(%\)/i.test(hdrNoCi);
          const tot = parseLeadingNum(rowTotal.row[c] ?? "");
          const exp = parseLeadingNum(rowExp.row[c] ?? "");
          const unexp = parseLeadingNum(rowUnexp.row[c] ?? "");
          const inter =
            rowInter && c < rowInter.row.length ? parseLeadingNum(rowInter.row[c] ?? "") : null;
          if (!exp || !unexp) continue;

          if (isPctCol) {
            if (!tot || (!tot.isPercent && !exp.isPercent && !unexp.isPercent)) continue;
            if (Math.max(Math.abs(exp.val), Math.abs(unexp.val)) > 500) continue;
            const sumP = exp.val + unexp.val + (inter ? inter.val : 0);
            const tol = exp.halfUlp + unexp.halfUlp + (inter ? inter.halfUlp : 0) + 2.5;
            if (Math.abs(Math.abs(sumP) - 100) > tol) {
              const key = `oax-row-pct:${tbl.id}:${c}:${exp.raw}:${unexp.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `econ-oax-rowpct-${findings.length + 1}`,
                  detector: "econ_oaxaca_decomposition",
                  label: `Oaxaca–Blinder percentage decomposition does not sum to 100% (${hdrC || `Col ${c}`})`,
                  severity: Math.abs(Math.abs(sumP) - 100) >= 10 ? "CRITICAL" : "HIGH",
                  excerpt: `${tbl.id} · ${hdrC || `Col ${c}`}: Explained=${exp.raw}%, Unexplained=${unexp.raw}%${inter ? `, Interaction=${inter.raw}%` : ""}`,
                  reported: `Sum of shares = ${sumP.toFixed(1)}%`,
                  computed: "100.0%",
                  explanation: `Oaxaca–Blinder component percentage shares must sum to 100%, whereas printed shares sum to ${sumP.toFixed(1)}%.`,
                  assumption: "Applies to complete two-fold or three-fold Oaxaca–Blinder share columns.",
                });
              }
            }
            continue;
          }

          if (!tot) continue;
          if (/\b(?:geometric|exp\s*\(\s*b\s*\)|multiplicative|ratio)\b/i.test(`${tblCtx} ${hdrC}`)) {
            continue;
          }
          const prodMult = exp.val * unexp.val * (inter ? inter.val : 1);
          if (
            tot.val > 0 &&
            exp.val > 0 &&
            unexp.val > 0 &&
            Math.abs(tot.val - prodMult) <= Math.max(0.03, tot.val * 0.04)
          ) {
            continue;
          }
          const sum = computeOaxacaTotal(exp.val, unexp.val, inter ? inter.val : 0);
          const slack = tot.halfUlp + exp.halfUlp + unexp.halfUlp + (inter ? inter.halfUlp : 0);
          const tol = Math.max(slack + 0.015, Math.max(Math.abs(tot.val), Math.abs(sum)) * 0.05);
          const gap = Math.abs(tot.val - sum);
          if (gap > tol && gap >= 0.02) {
            const key = `oax-row:${tbl.id}:${c}:${tot.raw}:${exp.raw}:${unexp.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `econ-oax-row-${findings.length + 1}`,
                detector: "econ_oaxaca_decomposition",
                label: `Oaxaca–Blinder Explained + Unexplained contradicts Total difference (${hdrC || `Col ${c}`})`,
                severity: gap >= Math.max(0.05, Math.abs(tot.val) * 0.2) ? "CRITICAL" : "HIGH",
                excerpt: `${tbl.id} · ${hdrC || `Col ${c}`}: Diff=${tot.raw}, Explained=${exp.raw}, Unexplained=${unexp.raw}${inter ? `, Interaction=${inter.raw}` : ""}`,
                reported: `Difference = ${tot.raw}`,
                computed: `Explained + Unexplained${inter ? " + Interaction" : ""} = ${sum.toFixed(Math.max(tot.decimals, 3))}`,
                explanation: `Summing Oaxaca–Blinder components (${exp.raw} + ${unexp.raw}${inter ? ` + ${inter.raw}` : ""}) yields ${sum.toFixed(Math.max(tot.decimals, 3))}, contradicting printed Total difference ${tot.raw}.`,
                assumption: "Applies to additive Oaxaca–Blinder decomposition tables (Stata oaxaca / R oaxaca).",
              });
            }
          }

          if (rowGrp1 && rowGrp2 && c < rowGrp1.row.length && c < rowGrp2.row.length) {
            const g1 = parseLeadingNum(rowGrp1.row[c] ?? "");
            const g2 = parseLeadingNum(rowGrp2.row[c] ?? "");
            if (g1 && g2) {
              const gDiff = g1.val - g2.val;
              const gSlack = g1.halfUlp + g2.halfUlp + tot.halfUlp;
              const gTol = Math.max(gSlack + 0.015, Math.abs(gDiff) * 0.05);
              if (
                Math.abs(tot.val - gDiff) > gTol &&
                Math.abs(tot.val + gDiff) > gTol &&
                Math.abs(tot.val - gDiff) >= 0.02
              ) {
                const key = `oax-gdiff:${tbl.id}:${c}:${g1.raw}:${g2.raw}:${tot.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `econ-oax-gdiff-${findings.length + 1}`,
                    detector: "econ_oaxaca_decomposition",
                    label: `Oaxaca–Blinder Difference contradicts Group 1 − Group 2 (${hdrC || `Col ${c}`})`,
                    severity: "HIGH",
                    excerpt: `${tbl.id} · ${hdrC || `Col ${c}`}: Group1=${g1.raw}, Group2=${g2.raw}, Diff=${tot.raw}`,
                    reported: `Difference = ${tot.raw}`,
                    computed: `Group 1 − Group 2 = ${gDiff.toFixed(Math.max(tot.decimals, 3))}`,
                    explanation: `Subtracting Group 2 (${g2.raw}) from Group 1 (${g1.raw}) gives ${gDiff.toFixed(Math.max(tot.decimals, 3))}, contradicting printed Difference = ${tot.raw}.`,
                    assumption: "Applies to linear Oaxaca–Blinder group-mean differences.",
                  });
                }
              }
            }
          }
        }
      }
    }

    const elasCol = headers.findIndex((h) =>
      /^(?:elasticity|elasticities|η|η_?k|beta\s*\*\s*x\s*\/\s*mu)(?:\s*\([^)]*\))?$/i.test(h.trim()),
    );
    const ciCol = headers.findIndex(
      (h) =>
        /^(?:ci|c_?k|concentration\s+index|ci_?k|e\s*ci|w\s*ci)(?:\s*\([^)]*\))?$/i.test(h.trim()) &&
        !/\b(?:95%|contrib|%|percent|share)\b/i.test(h),
    );
    const absCol = headers.findIndex(
      (h) =>
        /^(?:(?:abs(?:olute)?\.?\s*)?contribution(?:s)?(?:\s+to\s+ci)?|ci\s+contribution|cc)(?:\s*\([^)]*\))?$/i.test(
          h.trim(),
        ) && !/%|percent|relative|share|summed/i.test(h),
    );
    const pctContribCol = headers.findIndex((h) =>
      /^(?:(?:%|percent(?:age)?|rel(?:ative)?\.?)\s*contribution(?:s)?|contribution\s*\(%\)|%\s*(?:share|of\s+ci)|share\s*\(%\))$/i.test(
        h.trim(),
      ),
    );

    if (elasCol !== -1 && ciCol !== -1 && absCol !== -1) {
      interface WagRow {
        rIdx: number;
        rowLabel: string;
        elas: NumVal;
        ci: NumVal;
        abs: NumVal;
        pct: NumVal | null;
      }
      const wRows: WagRow[] = [];
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || Math.max(elasCol, ciCol, absCol) >= row.length || isSpanningRow(row)) continue;
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
        if (/\b(?:total|subtotal|sum|residual|unexplained|explained|overall)\b/i.test(rowLabel)) {
          continue;
        }
        const elas = parseLeadingNum(row[elasCol] ?? "");
        const ci = parseLeadingNum(row[ciCol] ?? "");
        const abs = parseLeadingNum(row[absCol] ?? "");
        const pct =
          pctContribCol !== -1 && pctContribCol < row.length
            ? parseLeadingNum(row[pctContribCol] ?? "")
            : null;
        if (!elas || !ci || !abs) continue;
        if (Math.abs(ci.val) > 1.05) continue;
        wRows.push({ rIdx, rowLabel, elas, ci, abs, pct });
      }

      if (wRows.length >= 2) {
        let exactCount = 0;
        let nonTrivialCount = 0;
        const ratios: number[] = [];
        for (const r of wRows) {
          const prod = computeWagstaffContribution(r.elas.val, r.ci.val);
          if (Math.abs(prod) >= 0.002) {
            nonTrivialCount++;
            ratios.push(r.abs.val / prod);
            const tol =
              Math.abs(r.elas.val) * r.ci.halfUlp +
              Math.abs(r.ci.val) * r.elas.halfUlp +
              r.abs.halfUlp +
              Math.max(0.002, Math.abs(prod) * 0.08);
            if (Math.abs(r.abs.val - prod) <= tol) exactCount++;
          }
        }

        const sortedRatios = ratios.toSorted((a, b) => a - b);
        const medRatio =
          sortedRatios.length > 0 ? (sortedRatios[Math.floor(sortedRatios.length / 2)] ?? 1) : 1;
        const nearMedCount = ratios.filter(
          (x) => Math.abs(x - medRatio) <= Math.max(0.08, Math.abs(medRatio) * 0.15),
        ).length;
        const isNormalizedTable =
          Math.abs(medRatio - 1) > 0.12 &&
          ratios.length >= 2 &&
          nearMedCount >= Math.max(2, Math.ceil(ratios.length * 0.45));

        if (
          !isNormalizedTable &&
          nonTrivialCount >= 2 &&
          exactCount >= Math.max(2, Math.ceil(nonTrivialCount * 0.5))
        ) {
          for (const r of wRows) {
            const prod = computeWagstaffContribution(r.elas.val, r.ci.val);
            const corners = [
              (r.elas.val - r.elas.halfUlp) * (r.ci.val - r.ci.halfUlp),
              (r.elas.val - r.elas.halfUlp) * (r.ci.val + r.ci.halfUlp),
              (r.elas.val + r.elas.halfUlp) * (r.ci.val - r.ci.halfUlp),
              (r.elas.val + r.elas.halfUlp) * (r.ci.val + r.ci.halfUlp),
            ];
            const lo = Math.min(...corners);
            const hi = Math.max(...corners);
            const tol = r.abs.halfUlp + Math.max(0.004, Math.abs(prod) * 0.12);
            if (r.abs.val >= lo - tol && r.abs.val <= hi + tol) continue;
            const gap = Math.abs(r.abs.val - prod);
            if (gap < 0.008) continue;

            const key = `wag-prod:${tbl.id}:${r.rIdx}:${r.elas.raw}:${r.ci.raw}:${r.abs.raw}`;
            if (seen.has(key)) continue;
            seen.add(key);

            findings.push({
              id: `econ-wag-prod-${findings.length + 1}`,
              detector: "econ_oaxaca_decomposition",
              label: `Wagstaff CI contribution contradicts Elasticity × CI (${r.rowLabel})`,
              severity: gap >= Math.max(0.02, Math.abs(prod) * 0.35) ? "CRITICAL" : "HIGH",
              excerpt: `${tbl.id} · ${r.rowLabel}: Elasticity=${r.elas.raw}, CI=${r.ci.raw}, Contribution=${r.abs.raw}`,
              reported: `Contribution = ${r.abs.raw}`,
              computed: `Elasticity × CI = ${r.elas.raw} × ${r.ci.raw} = ${prod.toFixed(4)}`,
              explanation: `In Wagstaff concentration index decomposition, each factor's absolute contribution equals Elasticity (${r.elas.raw}) × Concentration Index (${r.ci.raw}) = ${prod.toFixed(4)}, contradicting printed ${r.abs.raw}.`,
              assumption:
                "Applies to standard Wagstaff concentration index decomposition tables (where sibling rows follow Contribution = Elasticity × CI without Erreygers/Wagstaff rescaling).",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanFieldEconometrics(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanEconDid2x2Closure(text),
    ...scanEconIvWaldClosure(text),
    ...scanEconOlsFitDiagnostics(text),
    ...scanEconInequalityConcentration(text),
    ...scanEconCeaIcerClosure(text),
    ...scanEconOaxacaDecomposition(text),
  ];
}
