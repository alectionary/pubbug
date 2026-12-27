import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";
import { parseTablesFromText, type ParsedTextTable } from "./clinical-tables";
import { pFromChi2 } from "./statcheck";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

interface ParsedP {
  op: "=" | "<" | ">" | "<=" | ">=";
  val: number;
  raw: string;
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
    .replace(/\s*[*†‡§¶#]+$/, "")
    .replace(/\s+[a-d]$/, "")
    .trim();
  if (!s || /^[<>≤≥]/.test(s)) return null;
  if (/^-?\d{1,3},\d{3}(?:,\d{3})*(?:\.\d+)?%?$/.test(s)) {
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
    .replace(/[−–—‐‑]/g, "-");
  if (!s || /^[<>≤≥]/.test(s)) return null;
  const m = s.match(
    /^([+-]?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡]+)?(?:\s*[[(,;/]|$)/,
  );
  if (!m?.[1]) return null;
  return parseStrictNum(`${m[1]}${m[2] ?? ""}`);
}

function parseMeanSdCell(raw: string): { mean: NumVal; sd: NumVal; sep: "pm" | "paren" } | null {
  const s = raw
    .trim()
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/[−–—‐‑]/g, "-");
  if (!s || /\b(?:iqr|median|range|min|max|q1|q3)\b/i.test(s) || s.includes("[")) return null;
  const pmM = s.match(
    /^([+-]?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+))\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?|\.\d+)$/,
  );
  if (pmM?.[1] && pmM[2]) {
    const mean = parseStrictNum(pmM[1]);
    const sd = parseStrictNum(pmM[2]);
    if (mean && sd && sd.val > 0) return { mean, sd, sep: "pm" };
  }
  const parM = s.match(
    /^([+-]?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+))\s*\(\s*(\d+(?:\.\d+)?|\.\d+)\s*\)$/,
  );
  if (parM?.[1] && parM[2]) {
    if (/%/.test(s)) return null;
    const mean = parseStrictNum(parM[1]);
    const sd = parseStrictNum(parM[2]);
    if (mean && sd && sd.val > 0) return { mean, sd, sep: "paren" };
  }
  return null;
}

function parseCountPctCell(raw: string): { count: number; pct: NumVal } | null {
  const s = raw
    .trim()
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/[−–—‐‑]/g, "-");
  const m = s.match(/^(\d{1,3}(?:,\d{3})+|\d+)\s*\(\s*(\d+(?:\.\d+)?)\s*%?\s*\)$/);
  if (!m?.[1] || !m[2]) return null;
  const count = Number(m[1].replace(/,/g, ""));
  const pct = parseStrictNum(m[2]);
  if (!Number.isInteger(count) || count < 0 || !pct || pct.val < 0 || pct.val > 100) return null;
  return { count, pct };
}

function parsePValue(raw: string): ParsedP | null {
  const s = raw
    .trim()
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/[−–—‐‑]/g, "-")
    .replace(/\s*[*†‡a-d]+$/, "")
    .trim();
  if (!s) return null;
  const m = s.match(/^(<=|>=|≤|≥|<|>|=)?\s*(0?\.\d+|1(?:\.0+)?|\d+(?:\.\d+)?e[-+]\d+)$/i);
  if (!m?.[2]) return null;
  const val = Number(m[2]);
  if (!Number.isFinite(val) || val < 0 || val > 1) return null;
  const opRaw = m[1] ?? "=";
  const op: ParsedP["op"] =
    opRaw === "≤" || opRaw === "<="
      ? "<="
      : opRaw === "≥" || opRaw === ">="
        ? ">="
        : opRaw === "<"
          ? "<"
          : opRaw === ">"
            ? ">"
            : "=";
  return { op, val, raw: s };
}

function isSpanningRow(row: string[]): boolean {
  const nonEmpty = row.filter((c) => c.trim().length > 0);
  return nonEmpty.length <= 1;
}

function isYearSubheaderRow(row: string[]): boolean {
  const firstEmpty = (row[0] ?? "").trim().length === 0;
  if (!firstEmpty) return false;
  const nonEmpty = row.slice(1).filter((c) => c.trim().length > 0);
  if (nonEmpty.length < 2) return false;
  const yearOrLabelCount = nonEmpty.filter((c) =>
    /^(?:19\d{2}|20\d{2})(?:\b|,)|^[a-zA-Z]/.test(c.trim()),
  ).length;
  return yearOrLabelCount >= Math.ceil(nonEmpty.length * 0.75);
}

function parseHeaderN(header: string): number | null {
  const m = header.match(/\bn\s*=\s*(\d{1,3}(?:,\d{3})+|\d+)\b/i);
  if (!m?.[1]) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isInteger(n) && n >= 5 ? n : null;
}

function extractExplicitRateScale(text: string): number | null {
  const s = text.replace(/,/g, "").replace(/\s+/g, " ");
  if (/(?:per|\/)\s*1000000\b|10\s*\^\s*6|10⁶/i.test(s)) return 1_000_000;
  if (/(?:per|\/)\s*100000\b|10\s*\^\s*5|10⁵|\b100000\s*person/i.test(s)) return 100_000;
  if (/(?:per|\/)\s*10000\b|10\s*\^\s*4|10⁴|\b10000\s*person/i.test(s)) return 10_000;
  if (/(?:per|\/)\s*1000\b|10\s*\^\s*3|10³|\b1000\s*person/i.test(s)) return 1_000;
  if (/(?:per|\/)\s*100\b|\b100\s*person/i.test(s)) return 100;
  return null;
}

function extractPyMultiplier(header: string): number {
  const s = header.replace(/,/g, "").replace(/\s+/g, " ");
  if (/(?:×|x|\*|in)\s*100000\b|10\s*\^\s*5|10⁵/i.test(s)) return 100_000;
  if (/(?:×|x|\*|in)\s*10000\b|10\s*\^\s*4|10⁴/i.test(s)) return 10_000;
  if (/(?:×|x|\*|in)\s*1000\b|\bthousands\b|10\s*\^\s*3|10³|\(1000s?\)/i.test(s)) return 1_000;
  if (/(?:×|x|\*|in)\s*100\b|\(100s?\)/i.test(s)) return 100;
  return 1;
}

function resolveTableHeaders(tbl: ParsedTextTable): { headers: string[]; startRow: number } {
  const r0 = tbl.rows[0];
  if (!r0 || r0.length < 3) return { headers: tbl.headers, startRow: 0 };
  if (isYearSubheaderRow(r0)) {
    const merged = r0.map((sub, idx) => {
      const top = (tbl.headers[idx] ?? "").trim();
      const bot = sub.trim();
      if (top && bot && top.toLowerCase() !== bot.toLowerCase()) return `${top} ${bot}`;
      return bot || top;
    });
    return { headers: merged, startRow: 1 };
  }
  const numericInR0 = r0.filter((c) => parseStrictNum(c) !== null).length;
  const headerKeywordsInR0 = r0.filter((c) =>
    /\b(?:events?|cases?|deaths?|person|py|rate|irr|aic|bic|ll|log|df|param|mean|sd|smd|std\.?\s*diff|or|rr|chi|g2|p[\s-]*val|within|between|overall|sigma|rho|quintile|gini)\b/i.test(
      c,
    ),
  ).length;
  if (numericInR0 === 0 && headerKeywordsInR0 >= 2) {
    const merged = r0.map((sub, idx) => {
      const top = (tbl.headers[idx] ?? "").trim();
      const bot = sub.trim();
      if (top && bot && top.toLowerCase() !== bot.toLowerCase()) return `${top} ${bot}`;
      return bot || top;
    });
    return { headers: merged, startRow: 1 };
  }
  return { headers: tbl.headers, startRow: 0 };
}

export function computeIncidenceRate(events: number, personYears: number, scale: number): number {
  if (!Number.isFinite(events) || !Number.isFinite(personYears) || personYears <= 0 || scale <= 0) {
    return Number.NaN;
  }
  return (events / personYears) * scale;
}

export function scanSocSurvivalPyRate(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/person[\s-]*(?:year|yr|time|month|day)|\bpy\b|\bpyar\b/i.test(norm)) {
    return findings;
  }

  const tables = parseTablesFromText(norm);
  const ADJUSTED_RATE_RE =
    /\b(?:age[\s-]*standardi[sz]ed|age[\s-]*adjusted|direct[\s-]*standardi[sz]ed|standardi[sz]ed\s+(?:incidence|mortality|rate)|adjusted\s+(?:incidence|mortality|rate)|weighted|survey[\s-]*weighted|asir|asmr|asr\b|smr\b|sir\b|air\b|kaplan|cumulative\s+incidence|predicted|expected|imputed|poisson\s+predicted|marginal)\b/i;
  const EVENT_COL_RE =
    /^(?:no\.?\s*of\s*)?(?:events?|cases?|deaths?|incidents?|outcomes?|n\s*events?|n\s*cases?|cases\s*\/\s*total|events\s*\/\s*n|number\s+of\s+(?:events?|cases?|deaths?))(?:\s*\([^)]*\))?$/i;
  const PY_COL_RE =
    /\b(?:person[\s-]*(?:years?|yrs?|time)|pyar|follow[\s-]*up\s*(?:py|person[\s-]*years?))\b|^py(?:\s*\([^)]*\))?$/i;
  const RATE_COL_RE =
    /\b(?:incidence\s+rate|mortality\s+rate|event\s+rate|crude\s+rate|unadjusted\s+rate|hazard\s+rate|suicide\s+rate|death\s+rate|rate\s*(?:per|\/)\s*\d|ir\s*(?:per|\/|\())\b|^rate(?:\s*\([^)]*\))?$|^ir$/i;
  const CRUDE_IRR_COL_RE =
    /\b(?:crude|unadjusted)\s*(?:irr|incidence\s+rate\s+ratio|rate\s+ratio)\b/i;

  const scales = [1, 10, 100, 1000, 10000, 100000, 1000000];

  for (const tbl of tables) {
    const { headers, startRow } = resolveTableHeaders(tbl);
    const captionAndHeaders = `${tbl.caption} ${headers.join(" ")}`;
    if (!/person[\s-]*(?:year|yr|time)|\bpy\b|\bpyar\b/i.test(captionAndHeaders)) continue;
    if (ADJUSTED_RATE_RE.test(tbl.caption)) continue;
    if (
      /\bperson[\s-]*months?\b|\bperson[\s-]*days?\b/i.test(captionAndHeaders) &&
      /person[\s-]*years?/i.test(captionAndHeaders)
    ) {
      continue;
    }

    const eventCols: number[] = [];
    const pyCols: number[] = [];
    const rateCols: number[] = [];
    let crudeIrrCol = -1;

    for (let c = 0; c < headers.length; c++) {
      const h = (headers[c] ?? "").trim();
      if (!h) continue;
      if (ADJUSTED_RATE_RE.test(h)) continue;
      if (
        /\b(?:ratio|irr|hr|or|rr|ci|95%|p[\s-]*val|diff|change|%|percent)\b/i.test(h) &&
        !RATE_COL_RE.test(h)
      ) {
        if (CRUDE_IRR_COL_RE.test(h) && crudeIrrCol === -1) crudeIrrCol = c;
        continue;
      }
      if (RATE_COL_RE.test(h) && !/\bratio\b|\birr\b/i.test(h)) {
        rateCols.push(c);
      } else if (PY_COL_RE.test(h) && !/\brate\b|\bper\s+\d/i.test(h)) {
        pyCols.push(c);
      } else if (EVENT_COL_RE.test(h)) {
        eventCols.push(c);
      }
    }

    if (eventCols.length === 0 || pyCols.length === 0 || rateCols.length === 0) continue;

    const triplets: Array<{ eCol: number; pyCol: number; rCol: number }> = [];
    if (eventCols.length === pyCols.length && pyCols.length === rateCols.length) {
      for (let k = 0; k < eventCols.length; k++) {
        const eCol = eventCols[k];
        const pyCol = pyCols[k];
        const rCol = rateCols[k];
        if (eCol !== undefined && pyCol !== undefined && rCol !== undefined) {
          triplets.push({ eCol, pyCol, rCol });
        }
      }
    } else {
      continue;
    }

    for (const trip of triplets) {
      const pyHeader = headers[trip.pyCol] ?? "";
      const rateHeader = headers[trip.rCol] ?? "";
      const pyMult = extractPyMultiplier(pyHeader);
      const explicitScale =
        extractExplicitRateScale(rateHeader) ?? extractExplicitRateScale(tbl.caption);

      interface ParsedRateRow {
        rIdx: number;
        rowLabel: string;
        events: NumVal;
        py: NumVal;
        rate: NumVal;
        rawRow: string[];
      }

      const parsedRows: ParsedRateRow[] = [];
      for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        if (!row || Math.max(trip.eCol, trip.pyCol, trip.rCol) >= row.length || isSpanningRow(row)) {
          continue;
        }
        const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
        if (
          ADJUSTED_RATE_RE.test(rowLabel) ||
          /\b(?:p[\s-]*val|trend|diff|total\s+diff)\b/i.test(rowLabel)
        ) {
          continue;
        }
        const eCell = (row[trip.eCol] ?? "").trim();
        const pyCell = (row[trip.pyCol] ?? "").trim();
        const rCell = (row[trip.rCol] ?? "").trim();
        if (eCell.includes("±") || pyCell.includes("±") || rCell.includes("±")) continue;
        const ev = parseLeadingNum(eCell);
        const py = parseLeadingNum(pyCell);
        const rt = parseLeadingNum(rCell);
        if (!ev || !py || !rt) continue;
        if (ev.val < 0 || py.val <= 0 || rt.val < 0) continue;
        if (ev.isPercent || py.isPercent || rt.isPercent) continue;
        if (!Number.isInteger(ev.val) && ev.val < 10) continue;
        parsedRows.push({ rIdx, rowLabel, events: ev, py, rate: rt, rawRow: row });
      }

      if (parsedRows.length === 0) continue;

      const scaleVotes = new Map<number, number>();
      for (const sc of scales) {
        let matches = 0;
        for (const pr of parsedRows) {
          if (pr.events.val === 0 && pr.rate.val === 0) {
            matches++;
            continue;
          }
          const exp = computeIncidenceRate(pr.events.val, pr.py.val * pyMult, sc);
          const tol = Math.max(pr.rate.halfUlp + 0.05, exp * 0.06);
          if (Math.abs(pr.rate.val - exp) <= tol) matches++;
        }
        scaleVotes.set(sc, matches);
      }

      let chosenScale: number | null = explicitScale;
      let bestScale = 0;
      let bestMatches = 0;
      for (const [sc, cnt] of scaleVotes.entries()) {
        if (cnt > bestMatches) {
          bestMatches = cnt;
          bestScale = sc;
        }
      }

      if (chosenScale !== null) {
        const explicitMatches = scaleVotes.get(chosenScale) ?? 0;
        if (
          bestMatches > explicitMatches &&
          bestMatches >= Math.max(2, Math.ceil(parsedRows.length * 0.6))
        ) {
          chosenScale = bestScale;
        }
      } else if (bestMatches >= Math.max(2, Math.ceil(parsedRows.length * 0.6))) {
        chosenScale = bestScale;
      }

      if (chosenScale === null) continue;
      const establishedMatches = scaleVotes.get(chosenScale) ?? 0;
      if (parsedRows.length >= 2 && establishedMatches / parsedRows.length < 0.5) continue;

      for (const pr of parsedRows) {
        const effPy = pr.py.val * pyMult;
        const pyHalf = pr.py.halfUlp * pyMult;
        const exp = computeIncidenceRate(pr.events.val, effPy, chosenScale);
        const loExp = computeIncidenceRate(
          Math.max(0, pr.events.val - pr.events.halfUlp),
          effPy + pyHalf,
          chosenScale,
        );
        const hiExp = computeIncidenceRate(
          pr.events.val + pr.events.halfUlp,
          Math.max(1e-9, effPy - pyHalf),
          chosenScale,
        );
        const absTol = Math.max(pr.rate.halfUlp + 0.15, exp * 0.12);
        const outOfBounds = pr.rate.val < loExp - absTol || pr.rate.val > hiExp + absTol;
        if (!outOfBounds) continue;

        const absDiff = Math.abs(pr.rate.val - exp);
        const relDiff = exp > 0 ? absDiff / exp : absDiff;
        if (absDiff < 0.5 || relDiff < 0.15) continue;
        if (pr.events.val <= 2 && absDiff < 2.0) continue;

        const key = `pyrate:${tbl.id}:${trip.rCol}:${pr.rIdx}:${pr.events.raw}:${pr.py.raw}:${pr.rate.raw}`;
        if (seen.has(key)) continue;
        seen.add(key);

        findings.push({
          id: `soc-pyrate-${findings.length + 1}`,
          detector: "soc_survival_py_rate",
          label: `Person-years incidence rate contradicts events / PY × ${chosenScale.toLocaleString("en-US")} (${pr.rowLabel})`,
          severity: relDiff >= 0.35 || absDiff >= 5 ? "CRITICAL" : "HIGH",
          excerpt: `${tbl.id} · ${pr.rowLabel}: Events=${pr.events.raw}, PY=${pr.py.raw}, Rate=${pr.rate.raw}`,
          reported: `Rate = ${pr.rate.raw} per ${chosenScale.toLocaleString("en-US")} PY`,
          computed: `${pr.events.raw} / ${effPy} × ${chosenScale.toLocaleString("en-US")} = ${exp.toFixed(2)}`,
          explanation: `Dividing ${pr.events.raw} events by ${effPy} person-years and multiplying by ${chosenScale.toLocaleString("en-US")} yields ${exp.toFixed(2)}, contradicting printed incidence rate ${pr.rate.raw} (${(relDiff * 100).toFixed(1)}% discrepancy).`,
          assumption:
            "Applies to crude/unadjusted incidence rates computed directly from the printed event counts and person-years in the same row (not age-standardized or survey-weighted rates).",
          proof: buildVerifiedProof("ratio", [pr.events.val * chosenScale, effPy], pr.rate.raw),
        });
      }

      if (
        crudeIrrCol !== -1 &&
        triplets.length === 1 &&
        !/\b(?:adjusted|multivaria\w*|poisson|cox|weighted|airr)\b/i.test(
          `${tbl.caption} ${headers[crudeIrrCol] ?? ""}`,
        )
      ) {
        let refRate: NumVal | null = null;
        let siblingIrrMatches = 0;
        const irrRows: Array<{ pr: ParsedRateRow; irr: NumVal }> = [];

        for (const pr of parsedRows) {
          const irrCell = (pr.rawRow[crudeIrrCol] ?? "").trim();
          if (/^(?:ref(?:erence)?\.?|1(?:\.0+)?\s*\(?\s*ref\.?\)?)$/i.test(irrCell)) {
            if (pr.rate.val > 0) refRate = pr.rate;
            continue;
          }
          const irrNum = parseLeadingNum(irrCell);
          if (!irrNum || irrNum.val <= 0 || irrNum.val > 100) continue;
          if (irrNum.val === 1 && /\bref\b/i.test(`${pr.rowLabel} ${irrCell}`)) {
            if (pr.rate.val > 0) refRate = pr.rate;
            continue;
          }
          irrRows.push({ pr, irr: irrNum });
        }

        if (refRate && irrRows.length >= 2) {
          for (const item of irrRows) {
            const expIrr = item.pr.rate.val / refRate.val;
            if (Math.abs(item.irr.val - expIrr) <= Math.max(0.06, expIrr * 0.08)) {
              siblingIrrMatches++;
            }
          }
          if (siblingIrrMatches >= 1) {
            for (const item of irrRows) {
              const expIrr = item.pr.rate.val / refRate.val;
              const loIrr =
                Math.max(0, item.pr.rate.val - item.pr.rate.halfUlp) /
                (refRate.val + refRate.halfUlp);
              const hiIrr =
                (item.pr.rate.val + item.pr.rate.halfUlp) /
                Math.max(1e-9, refRate.val - refRate.halfUlp);
              const tol = Math.max(item.irr.halfUlp + 0.06, expIrr * 0.15);
              if (item.irr.val < loIrr - tol || item.irr.val > hiIrr + tol) {
                const ratio = Math.max(
                  item.irr.val / Math.max(expIrr, 1e-6),
                  expIrr / Math.max(item.irr.val, 1e-6),
                );
                if (ratio < 1.25) continue;
                const key = `pyirr:${tbl.id}:${item.pr.rIdx}:${item.irr.raw}`;
                if (seen.has(key)) continue;
                seen.add(key);
                findings.push({
                  id: `soc-pyirr-${findings.length + 1}`,
                  detector: "soc_survival_py_rate",
                  label: `Crude IRR contradicts ratio of printed incidence rates (${item.pr.rowLabel})`,
                  severity: ratio >= 1.5 ? "CRITICAL" : "HIGH",
                  excerpt: `${tbl.id} · ${item.pr.rowLabel}: Rate=${item.pr.rate.raw} vs Ref=${refRate.raw}, Crude IRR=${item.irr.raw}`,
                  reported: `Crude IRR = ${item.irr.raw}`,
                  computed: `Rate / Ref Rate = ${item.pr.rate.raw} / ${refRate.raw} = ${expIrr.toFixed(2)}`,
                  explanation: `Dividing printed incidence rate ${item.pr.rate.raw} by reference rate ${refRate.raw} yields IRR = ${expIrr.toFixed(2)}, contradicting printed Crude IRR = ${item.irr.raw}.`,
                  assumption:
                    "Applies to unadjusted/crude incidence rate ratios relative to the marked reference row in the same table.",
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

export function computeBic(neg2Ll: number, k: number, n: number): number {
  if (!Number.isFinite(neg2Ll) || !Number.isFinite(k) || !Number.isFinite(n) || n <= 1) {
    return Number.NaN;
  }
  return neg2Ll + k * Math.log(n);
}

export function scanSocBicLlReplay(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/\bbic\b/i.test(norm)) return findings;
  if (!/log[\s-]*likelihood|loglik|\bll\b|\bllik\b|-2\s*ll|\baic\b/i.test(norm)) return findings;

  const tables = parseTablesFromText(norm);
  const SKIP_BIC_CTX_RE =
    /\b(?:aicc|qaic|qic|waic|dic|caic|quasi[\s-]*likelihood|penali[sz]ed|gam\b|mgcv|effective\s*df|\bedf\b|sabic|ssabic|abic|bic'|raftery|deviance\s+bic|bic\s*=\s*g|weighted\s+bic|delta\s*bic|Δ\s*bic|bic\s+weight|bayesian\s+model\s+averag|pseudo[\s-]*likelihood|composite\s+likelihood|survey[\s-]*weighted|svy\b)\b/i;

  for (const tbl of tables) {
    const { headers, startRow } = resolveTableHeaders(tbl);
    const tblCtx = `${tbl.caption} ${headers.join(" ")}`;
    if (SKIP_BIC_CTX_RE.test(tblCtx)) continue;

    const bicCols: number[] = [];
    let llCol = -1;
    let devCol = -1;
    let aicCol = -1;
    let kCol = -1;
    let nCol = -1;
    let eventsCol = -1;
    const hasAltBicCol = headers.some((h) =>
      /\b(?:a[\s-]?bic|sabic|ssabic|ssa[\s-]?bic|adj[\s-]?bic|adjusted\s+bic|sample[\s-]*size[\s-]*adjusted\s+bic)\b/i.test(
        h,
      ),
    );
    const hasTestP = headers.some((h) =>
      /^(?:p|p[\s-]*val\w*|sig\.?|χ\s*2|x\s*2|chi2|g\s*2|lrt)$/i.test(h.trim()),
    );

    for (let c = 0; c < headers.length; c++) {
      const h = (headers[c] ?? "").trim();
      if (!h) continue;
      if (
        /^bic(?:\s*\([^)]*\))?$/i.test(h) &&
        !/a[\s-]?bic|sabic|ssabic|delta|Δ|diff|weight|'/i.test(h)
      ) {
        bicCols.push(c);
      } else if (
        llCol === -1 &&
        /^(?:log[\s-]*likelihood(?:\s*\([^)]*\))?|loglik|llik|log\s*\(\s*l\s*\)|ll(?:\s*\(model\))?)$/i.test(
          h,
        ) &&
        !/-2|deviance|ratio|\blr\b/i.test(h)
      ) {
        llCol = c;
      } else if (
        devCol === -1 &&
        /^(?:-\s*2\s*(?:×\s*)?(?:log[\s-]*likelihood|log\s*\(\s*l\s*\)|ll|llik)|deviance\s*\(\s*-2\s*ll\s*\))$/i.test(
          h,
        )
      ) {
        devCol = c;
      } else if (
        aicCol === -1 &&
        /^aic(?:\s*\([^)]*\))?$/i.test(h) &&
        !/aicc|qaic|waic|caic|delta|Δ|diff|weight/i.test(h)
      ) {
        aicCol = c;
      } else if (
        kCol === -1 &&
        (/^(?:npar|k|params?|parameters?|no\.?\s*of\s*parameters?(?:\s*\([^)]*\))?|free\s*parameters?|p\s*\(params?\))$/i.test(
          h,
        ) ||
          (/^df$/i.test(h) && !hasTestP))
      ) {
        kCol = c;
      } else if (
        nCol === -1 &&
        /^(?:n|obs|observations?|no\.?\s*of\s*observations?(?:\s*\(\s*n\s*\))?|sample\s*size(?:\s*\(\s*n\s*\))?)$/i.test(
          h,
        )
      ) {
        nCol = c;
      } else if (eventsCol === -1 && /^(?:events?|deaths?|failures?)$/i.test(h)) {
        eventsCol = c;
      }
    }

    const bicCol = bicCols[0];
    if (bicCols.length !== 1 || bicCol === undefined || (llCol === -1 && devCol === -1)) continue;
    const isMultilevelOrCox =
      /\b(?:cox|proportional\s+hazard|survival|multilevel|hierarchical|mixed[\s-]*effects?|random[\s-]*effects?|panel|xtreg|xtlogit|clusters?|nested|reml)\b/i.test(
        tblCtx,
      );

    let capN: number | null = null;
    const capNM = tbl.caption.match(/\b[Nn]\s*=\s*(\d{1,3}(?:,\d{3})+|\d+)\b/);
    if (capNM?.[1]) {
      const parsed = Number(capNM[1].replace(/,/g, ""));
      if (Number.isInteger(parsed) && parsed >= 10) capN = parsed;
    }

    for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || isSpanningRow(row)) continue;
      const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
      if (/^Δ|^delta\b|^diff/i.test(rowLabel)) continue;

      const bicNum = parseLeadingNum(row[bicCol] ?? "");
      const llNum = llCol !== -1 ? parseLeadingNum(row[llCol] ?? "") : null;
      const devNum = devCol !== -1 ? parseLeadingNum(row[devCol] ?? "") : null;
      const aicNum = aicCol !== -1 ? parseLeadingNum(row[aicCol] ?? "") : null;
      const kNum = kCol !== -1 ? parseLeadingNum(row[kCol] ?? "") : null;
      const nRowNum = nCol !== -1 ? parseLeadingNum(row[nCol] ?? "") : null;
      const evRowNum = eventsCol !== -1 ? parseLeadingNum(row[eventsCol] ?? "") : null;

      if (!bicNum) continue;
      const neg2Ll = devNum ? devNum.val : llNum ? -2 * llNum.val : Number.NaN;
      const neg2LlUlp = devNum ? devNum.halfUlp : llNum ? 2 * llNum.halfUlp : 0;
      if (!Number.isFinite(neg2Ll)) continue;
      if (
        llNum &&
        llNum.val > 0 &&
        bicNum.val > 0 &&
        Math.abs(bicNum.val - 2 * llNum.val) < Math.abs(bicNum.val + 2 * llNum.val)
      ) {
        continue;
      }

      const nVal =
        nRowNum && Number.isInteger(nRowNum.val) && nRowNum.val >= 10 ? nRowNum.val : capN;

      if (
        neg2Ll > 20 &&
        bicNum.val > 0 &&
        bicNum.val < neg2Ll - Math.max(1.5, bicNum.halfUlp + neg2LlUlp + 0.5)
      ) {
        const key = `bic-lt-dev:${tbl.id}:${rIdx}:${bicNum.raw}:${neg2Ll.toFixed(1)}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `soc-bic-bound-${findings.length + 1}`,
            detector: "soc_bic_ll_replay",
            label: `BIC is smaller than −2 × Log-Likelihood (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: `${tbl.id} · ${rowLabel}: ${llNum ? `LL=${llNum.raw}` : `-2LL=${devNum?.raw ?? ""}`}, BIC=${bicNum.raw}`,
            reported: `BIC = ${bicNum.raw}`,
            computed: `−2LL = ${neg2Ll.toFixed(2)} (BIC = −2LL + k·ln(N) must exceed −2LL for k ≥ 1, N ≥ 2)`,
            explanation: `For any maximum-likelihood model with k ≥ 1 parameters and N ≥ 2, BIC = −2LL + k·ln(N) must strictly exceed −2LL = ${neg2Ll.toFixed(2)}, contradicting printed BIC = ${bicNum.raw}.`,
            assumption:
              "Applies to standard ML BIC = −2LL + k·ln(N) (not Raftery deviance BIC' = G² − df·ln(N) or negative-sign BIC conventions).",
          });
        }
        continue;
      }

      if (
        aicNum &&
        neg2Ll > 20 &&
        aicNum.val > neg2Ll + 1.5 &&
        bicNum.val > 0 &&
        (nVal === null || nVal >= 10) &&
        bicNum.val < aicNum.val - Math.max(1.0, bicNum.halfUlp + aicNum.halfUlp + 0.5)
      ) {
        const key = `bic-lt-aic:${tbl.id}:${rIdx}:${aicNum.raw}:${bicNum.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `soc-bic-order-${findings.length + 1}`,
            detector: "soc_bic_ll_replay",
            label: `Standard BIC is smaller than AIC despite ln(N) > 2 (${rowLabel})`,
            severity: "HIGH",
            excerpt: `${tbl.id} · ${rowLabel}: AIC=${aicNum.raw}, BIC=${bicNum.raw}${nVal ? `, N=${nVal}` : ""}`,
            reported: `AIC = ${aicNum.raw}, BIC = ${bicNum.raw}`,
            computed: `BIC − AIC = k·(ln(N) − 2) > 0 for all N ≥ 8 and k ≥ 1`,
            explanation: `With standard ML definitions AIC = −2LL + 2k and BIC = −2LL + k·ln(N), BIC must exceed AIC whenever N ≥ 8 (ln(N) > 2), contradicting printed BIC = ${bicNum.raw} < AIC = ${aicNum.raw}.`,
            assumption:
              "Applies to standard ML AIC and BIC on the same sample with N ≥ 8 (not small-sample AICc or sample-size-adjusted SABIC when N < 176).",
          });
        }
        continue;
      }

      if (nVal !== null && nVal >= 10) {
        const candidateKs: number[] = [];
        if (kNum && Number.isInteger(kNum.val) && kNum.val >= 1 && kNum.val <= 500) {
          candidateKs.push(kNum.val, kNum.val + 1, kNum.val + 2);
          if (kNum.val >= 2) candidateKs.push(kNum.val - 1);
        }
        let kFromAic: number | null = null;
        if (aicNum && aicNum.val > neg2Ll + 1) {
          const rawK = (aicNum.val - neg2Ll) / 2;
          const roundedK = Math.round(rawK);
          if (roundedK >= 1 && roundedK <= 500 && Math.abs(rawK - roundedK) <= 0.25) {
            kFromAic = roundedK;
            if (!candidateKs.includes(roundedK)) candidateKs.push(roundedK);
          }
        }
        const primaryK = kNum ? kNum.val : kFromAic;
        if (candidateKs.length === 0 || primaryK === null) continue;

        const candidateNs: number[] = [nVal];
        if (evRowNum && evRowNum.val >= 10) candidateNs.push(evRowNum.val);

        let matchedAny = false;
        for (const ck of candidateKs) {
          for (const cn of candidateNs) {
            const expBic = computeBic(neg2Ll, ck, cn);
            const tol = Math.max(bicNum.halfUlp + neg2LlUlp + 1.5, Math.abs(expBic) * 0.002);
            if (Math.abs(bicNum.val - expBic) <= tol) {
              matchedAny = true;
              break;
            }
            if (!hasAltBicCol) {
              const sabicN = (cn + 2) / 24;
              if (sabicN > 1) {
                const expSabic = computeBic(neg2Ll, ck, sabicN);
                if (Math.abs(bicNum.val - expSabic) <= tol) {
                  matchedAny = true;
                  break;
                }
              }
            }
          }
          if (matchedAny) break;
        }

        if (!matchedAny && !isMultilevelOrCox) {
          const primaryExp = computeBic(neg2Ll, primaryK, nVal);
          const diff = Math.abs(bicNum.val - primaryExp);
          if (diff < 3.0) continue;
          const key = `bic-replay:${tbl.id}:${rIdx}:${neg2Ll.toFixed(1)}:${primaryK}:${nVal}:${bicNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `soc-bic-replay-${findings.length + 1}`,
              detector: "soc_bic_ll_replay",
              label: `BIC contradicts −2LL + k·ln(N) (${rowLabel})`,
              severity: diff >= 15 ? "CRITICAL" : "HIGH",
              excerpt: `${tbl.id} · ${rowLabel}: ${llNum ? `LL=${llNum.raw}` : `-2LL=${devNum?.raw ?? ""}`}, k=${primaryK}, N=${nVal}, BIC=${bicNum.raw}`,
              reported: `BIC = ${bicNum.raw}`,
              computed: `−2LL + ${primaryK}·ln(${nVal}) = ${primaryExp.toFixed(2)}`,
              explanation: `Evaluating BIC = −2LL + k·ln(N) with −2LL = ${neg2Ll.toFixed(2)}, k = ${primaryK} (checked k−1..k+2), and N = ${nVal} gives ${primaryExp.toFixed(2)}, differing by ${diff.toFixed(2)} from printed BIC = ${bicNum.raw}.`,
              assumption:
                "Applies to single-level ML BIC = −2LL + k·ln(N) where N matches the model estimation sample (not cluster-level BIC or Cox event-count BIC).",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanSocContingencyOr(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  const tables = parseTablesFromText(norm);

  const SKIP_CHI2_TBL_RE =
    /\b(?:sem\b|cfa\b|efa\b|irt\b|rmsea|cfi\b|tli\b|srmr|invariance|factor\s+loadings?|multiple\s+groups?|multi[\s-]*group|equality\s+constraints?|difference\s+test|satorra|bentler|yuan[\s-]*bentler|mlr\b|wlsmv|dwls|bootstrap|monte\s*carlo|permutat|exact\s+p|fisher|mantel[\s-]*haenszel|hosmer[\s-]*lemeshow|schoenfeld|hausman|sargan|hansen|arellano|breusch|white\s+test|wald|kruskal|friedman|mcnemar|cochran|trend|log[\s-]*rank|gehan|tarone|barton)\b/i;

  for (const tbl of tables) {
    const { headers, startRow } = resolveTableHeaders(tbl);
    const tblCtx = `${tbl.caption} ${headers.join(" ")}`;
    const hasDiffCol = headers.some((h) =>
      /(?:Δ|delta|diff(?:erence)?)\s*(?:χ|x|chi|g|df|d\.f\.)|(?:chi[\s-]*square|df)\s+diff(?:erence)?/i.test(
        h,
      ),
    );

    if (!SKIP_CHI2_TBL_RE.test(tblCtx) && !hasDiffCol) {
      const statCols: number[] = [];
      const dfCols: number[] = [];
      const pCols: number[] = [];
      for (let c = 0; c < headers.length; c++) {
        const h = (headers[c] ?? "").trim();
        if (!h) continue;
        if (
          /^(?:g\s*[²2]|l\s*[²2]|χ\s*[²2]|chi[\s-]*(?:square|sq|2|²)|lr\s*χ\s*[²2]|deviance\s*\(?g\s*[²2]\)?|pearson\s*χ\s*[²2])$/i.test(
            h,
          )
        ) {
          statCols.push(c);
        } else if (/^(?:df|d\.f\.|degrees?\s+of\s+freedom)$/i.test(h)) {
          dfCols.push(c);
        } else if (/^(?:p|p[\s-]*val(?:ue)?|sig\.?)$/i.test(h)) {
          pCols.push(c);
        }
      }
      const sCol = statCols[0];
      const dCol = dfCols[0];
      const pCol = pCols[0];
      const hasFOrCcaInertiaCue =
        headers.some((h) =>
          /^(?:f|f[- ]?val(?:ue)?|pseudo[- ]?f|pr\s*\(\s*>\s*f\s*\))$/i.test(h.trim()),
        ) ||
        /\b(?:anova\.cca|canonical\s+correspondence|constrained\s+correspondence|redundancy\s+analysis|\bcca\b|\brda\b|inertia|vegan)\b/i.test(
          tblCtx,
        );
      if (
        !hasFOrCcaInertiaCue &&
        statCols.length === 1 &&
        dfCols.length === 1 &&
        pCols.length === 1 &&
        sCol !== undefined &&
        dCol !== undefined &&
        pCol !== undefined
      ) {
        for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          if (!row || Math.max(sCol, dCol, pCol) >= row.length || isSpanningRow(row)) continue;
          const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
          if (SKIP_CHI2_TBL_RE.test(rowLabel)) continue;
          const stat = parseLeadingNum(row[sCol] ?? "");
          const df = parseLeadingNum(row[dCol] ?? "");
          const pv = parsePValue(row[pCol] ?? "");
          if (!stat || !df || !pv) continue;
          if (
            stat.val <= 0 ||
            stat.val > 10000 ||
            !Number.isInteger(df.val) ||
            df.val < 1 ||
            df.val > 500
          ) {
            continue;
          }
          const exactP = pFromChi2(stat.val, df.val);
          const loStatP = pFromChi2(stat.val + stat.halfUlp, df.val);
          const hiStatP = pFromChi2(Math.max(1e-9, stat.val - stat.halfUlp), df.val);
          if (!Number.isFinite(exactP)) continue;

          const falseSig =
            (pv.op === "=" || pv.op === "<" || pv.op === "<=") &&
            pv.val <= 0.01 &&
            loStatP > 0.25;
          const hiddenSig =
            (pv.op === "=" || pv.op === ">" || pv.op === ">=") &&
            pv.val >= 0.25 &&
            hiStatP < 0.002;
          if (!falseSig && !hiddenSig) continue;

          const key = `soc-chi2:${tbl.id}:${rIdx}:${stat.raw}:${df.raw}:${pv.raw}`;
          if (seen.has(key)) continue;
          seen.add(key);

          findings.push({
            id: `soc-chi2-${findings.length + 1}`,
            detector: "soc_contingency_or",
            label: `Contingency / log-linear χ²/G² statistic contradicts printed p-value (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: `${tbl.id} · ${rowLabel}: ${headers[sCol]}=${stat.raw}, df=${df.raw}, p=${pv.raw}`,
            reported: `p ${pv.op} ${pv.val}`,
            computed: `Exact χ²(${df.val}) = ${stat.raw} → p = ${exactP < 0.0001 ? exactP.toExponential(2) : exactP.toFixed(4)}`,
            explanation: `Evaluating the χ²(${df.val}) survival function at ${stat.raw} gives p = ${exactP < 0.0001 ? exactP.toExponential(2) : exactP.toFixed(4)}, sharply contradicting printed p ${pv.op} ${pv.val}.`,
            assumption:
              "Applies to standard asymptotic χ² / G² goodness-of-fit and contingency tests (not scaled, bootstrapped, or Monte Carlo p-values).",
          });
        }
      }
    }

    if (
      /\b(?:adjusted|aor|arr|multivaria\w*|weighted|survey[\s-]*weighted|nhanes|dhs|bdhs|brfss|propensity|matched|conditional|mantel[\s-]*haenszel|stratified|cox|hazard|person[\s-]*year|imputed|gee|mixed|multilevel)\b/i.test(
        tblCtx,
      )
    ) {
      continue;
    }

    const crudeRatioCols: Array<{ col: number; kind: "or" | "rr" }> = [];
    for (let c = 0; c < headers.length; c++) {
      const h = (headers[c] ?? "").trim();
      if (/\b(?:adjusted|aor|arr|ahr|multivaria\w*|hazard|hr|irr)\b/i.test(h)) continue;
      if (/\b(?:crude|unadjusted)\s*(?:or|odds\s+ratio)\b/i.test(h)) {
        crudeRatioCols.push({ col: c, kind: "or" });
      } else if (/\b(?:crude|unadjusted)\s*(?:rr|risk\s+ratio|relative\s+risk)\b/i.test(h)) {
        crudeRatioCols.push({ col: c, kind: "rr" });
      }
    }
    const singleRatio = crudeRatioCols[0];
    if (crudeRatioCols.length !== 1 || !singleRatio) continue;
    const { col: ratioCol, kind } = singleRatio;

    const eventCol = headers.findIndex(
      (h, idx) =>
        idx > 0 &&
        idx !== ratioCol &&
        /^(?:cases?|events?|yes|present|positive|exposed|outcome\s*\+?|deaths?)(?:\s*\([^)]*\))?$/i.test(
          h.trim(),
        ),
    );
    const nonEventCol = headers.findIndex(
      (h, idx) =>
        idx > 0 &&
        idx !== ratioCol &&
        idx !== eventCol &&
        /^(?:controls?|non[\s-]*cases?|non[\s-]*events?|no|absent|negative|unexposed|outcome\s*-|alive|survivors?)(?:\s*\([^)]*\))?$/i.test(
          h.trim(),
        ),
    );
    const totalCol =
      nonEventCol === -1
        ? headers.findIndex(
            (h, idx) =>
              idx > 0 &&
              idx !== ratioCol &&
              idx !== eventCol &&
              /^(?:total|n|all)(?:\s*\([^)]*\))?$/i.test(h.trim()),
          )
        : -1;

    if (eventCol === -1 || (nonEventCol === -1 && totalCol === -1)) continue;
    if (
      parseHeaderN(headers[eventCol] ?? "") !== null &&
      parseHeaderN(headers[nonEventCol] ?? "") !== null
    ) {
      continue;
    }

    interface Row2x2 {
      rIdx: number;
      rowLabel: string;
      a: number;
      b: number;
      isRef: boolean;
      ratioVal: number | null;
      ratioRaw: string;
    }

    const blocks: Row2x2[][] = [];
    let currentBlock: Row2x2[] = [];

    for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row || isSpanningRow(row)) {
        if (currentBlock.length >= 2) blocks.push(currentBlock);
        currentBlock = [];
        continue;
      }
      const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
      const aNum = parseLeadingNum(row[eventCol] ?? "");
      const bCol = nonEventCol !== -1 ? nonEventCol : totalCol;
      const bNum = parseLeadingNum(row[bCol] ?? "");
      if (!aNum || !bNum || !Number.isInteger(aNum.val) || !Number.isInteger(bNum.val)) continue;
      const a = aNum.val;
      const b = nonEventCol !== -1 ? bNum.val : bNum.val - a;
      if (a <= 2 || b <= 2) continue;

      const rCell = (row[ratioCol] ?? "").trim();
      const isRef =
        /^(?:ref(?:erence)?\.?|1(?:\.0+)?\s*\(?\s*ref\.?\)?)$/i.test(rCell) ||
        /\(\s*ref(?:erence)?\.?\s*\)/i.test(rowLabel);
      const rNum = isRef ? null : parseLeadingNum(rCell);
      currentBlock.push({
        rIdx,
        rowLabel,
        a,
        b,
        isRef,
        ratioVal: rNum && rNum.val > 0 && rNum.val <= 50 ? rNum.val : null,
        ratioRaw: rNum?.raw ?? rCell,
      });
    }
    if (currentBlock.length >= 2) blocks.push(currentBlock);

    for (const blk of blocks) {
      const refRows = blk.filter((r) => r.isRef);
      const ref = refRows[0];
      if (refRows.length !== 1 || !ref) continue;
      const testRows = blk.filter((r) => !r.isRef && r.ratioVal !== null);
      if (testRows.length === 0) continue;

      let siblingMatches = 0;
      for (const r of testRows) {
        const rv = r.ratioVal;
        if (rv === null) continue;
        const exp =
          kind === "or"
            ? (r.a * ref.b) / (r.b * ref.a)
            : r.a / (r.a + r.b) / (ref.a / (ref.a + ref.b));
        const err = Math.max(rv / exp, exp / rv);
        if (err <= 1.15) siblingMatches++;
      }
      if (testRows.length >= 2 && siblingMatches === 0) continue;

      for (const r of testRows) {
        const rv = r.ratioVal;
        if (rv === null) continue;
        const exp =
          kind === "or"
            ? (r.a * ref.b) / (r.b * ref.a)
            : r.a / (r.a + r.b) / (ref.a / (ref.a + ref.b));
        const err = Math.max(rv / exp, exp / rv);
        if (err <= 1.45) continue;

        const key = `soc-or:${tbl.id}:${r.rIdx}:${r.a}:${r.b}:${r.ratioRaw}`;
        if (seen.has(key)) continue;
        seen.add(key);

        findings.push({
          id: `soc-or-${findings.length + 1}`,
          detector: "soc_contingency_or",
          label: `Row-wise crude ${kind.toUpperCase()} contradicts contingency counts vs. reference row (${r.rowLabel})`,
          severity: err >= 1.8 ? "CRITICAL" : "HIGH",
          excerpt: `${tbl.id} · ${r.rowLabel} (${r.a}/${r.b}) vs Ref ${ref.rowLabel} (${ref.a}/${ref.b}): ${kind.toUpperCase()}=${r.ratioRaw}`,
          reported: `Crude ${kind.toUpperCase()} = ${r.ratioRaw}`,
          computed: `Exact ${kind.toUpperCase()} = ${exp.toFixed(2)}`,
          explanation: `From printed cell counts (${r.a} vs ${r.b} against reference ${ref.a} vs ${ref.b}), the exact unadjusted ${kind.toUpperCase()} is ${exp.toFixed(2)}, differing by ${((err - 1) * 100).toFixed(0)}% from printed ${r.ratioRaw}.`,
          assumption:
            "Applies to unadjusted row-vs-reference contingency tables without survey weighting, matching, or covariate adjustment.",
        });
      }
    }
  }

  return findings;
}

export function scanSocInequalityBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:gini|dissimilarity|theil|atkinson|concentration\s+index|lorenz|quintile)\b/i.test(norm)
  ) {
    return findings;
  }

  const SKIP_INEQ_CTX_RE =
    /\b(?:change\s+in|delta|Δ|diff(?:erence)?|net\s+wealth|debt|negative\s+income|regression(?:\s+coefficient)?|beta|β|elasticity|slope|effect\s+of|impact\s+on|contribution|decomposit|shapley|oaxaca|change\s+from|growth|ratio|odds|hazard|correlat|t[\s-]*stat|z[\s-]*stat|p[\s-]*val|log[\s-]*gini|eapc)\b/i;

  const tables = parseTablesFromText(norm);

  for (const tbl of tables) {
    const { headers, startRow } = resolveTableHeaders(tbl);
    const tblCtx = `${tbl.caption} ${headers.join(" ")}`;
    const isSkipTbl = SKIP_INEQ_CTX_RE.test(tbl.caption);

    interface IneqColSpec {
      col: number;
      metric: "gini" | "dissimilarity" | "atkinson" | "theil" | "concentration";
      isPctScale: boolean;
      label: string;
    }

    const ineqCols: IneqColSpec[] = [];
    for (let c = 1; c < headers.length; c++) {
      const h = (headers[c] ?? "").trim();
      if (!h || SKIP_INEQ_CTX_RE.test(h)) continue;
      const isPct = /%|0\s*-\s*100|0\s+to\s+100|\(×\s*100\)/i.test(h);
      if (
        /^(?:gini(?:\s*(?:coefficient|index))?)(?:\s*\([^)]*\))?(?:\s+(?:19|20)\d{2})?$/i.test(h)
      ) {
        ineqCols.push({ col: c, metric: "gini", isPctScale: isPct, label: "Gini coefficient" });
      } else if (
        /^(?:dissimilarity(?:\s+index)?|index\s+of\s+dissimilarity)(?:\s*\([^)]*\))?$/i.test(h)
      ) {
        ineqCols.push({
          col: c,
          metric: "dissimilarity",
          isPctScale: isPct,
          label: "Dissimilarity index",
        });
      } else if (/^(?:atkinson(?:\s+index)?)(?:\s*\([^)]*\))?$/i.test(h)) {
        ineqCols.push({
          col: c,
          metric: "atkinson",
          isPctScale: isPct,
          label: "Atkinson index",
        });
      } else if (/^(?:theil(?:\s*(?:index|t|l))?)(?:\s*\([^)]*\))?$/i.test(h)) {
        ineqCols.push({ col: c, metric: "theil", isPctScale: false, label: "Theil index" });
      } else if (
        /^(?:concentration\s+index|wagstaff(?:\s+ci)?|erreygers(?:\s+ci)?|ci\s*\(concentration\))(?:\s*\([^)]*\))?$/i.test(
          h,
        ) &&
        !/95\s*%/i.test(h)
      ) {
        ineqCols.push({
          col: c,
          metric: "concentration",
          isPctScale: isPct,
          label: "Concentration index",
        });
      }
    }

    if (!isSkipTbl) {
      for (const spec of ineqCols) {
        const colVals: Array<{ rIdx: number; rowLabel: string; num: NumVal }> = [];
        for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          if (!row) continue;
          if (isSpanningRow(row) && /\b(?:difference|change|influence|contrast|leave[\s-]*one|sensitivity|panel\s+[b-z])\b/i.test(row.join(" "))) {
            break;
          }
          if (row.length < headers.length && row.filter((c) => parseStrictNum(c) !== null).length === 0 && row.filter((c) => c.trim().length > 0).length >= 2) {
            break;
          }
          if (spec.col >= row.length || isSpanningRow(row) || isYearSubheaderRow(row)) {
            continue;
          }
          const rawFirst = (row[0] ?? "").trim();
          const rowLabel = (rawFirst || `Row ${rIdx + 1}`).slice(0, 70);
          if (SKIP_INEQ_CTX_RE.test(rowLabel)) continue;
          const num = parseLeadingNum(row[spec.col] ?? "");
          if (!num) continue;
          if (!rawFirst && Number.isInteger(num.val) && num.val >= 1900 && num.val <= 2100) {
            continue;
          }
          colVals.push({ rIdx, rowLabel, num });
        }
        const pctCount = colVals.filter(
          (x) => x.num.isPercent || (x.num.val >= 10 && x.num.val <= 100),
        ).length;
        const unitCount = colVals.filter((x) => !x.num.isPercent && Math.abs(x.num.val) <= 1).length;
        const colIs100Scale =
          spec.isPctScale ||
          (spec.metric !== "theil" &&
            pctCount >= Math.max(2, Math.ceil(colVals.length * 0.5)) &&
            unitCount === 0);
        const effHi = spec.metric === "theil" ? Number.POSITIVE_INFINITY : colIs100Scale ? 100 : 1;
        const effLo = spec.metric === "concentration" ? (colIs100Scale ? -100 : -1) : 0;

        for (const item of colVals) {
          const v = item.num.val;
          if (spec.metric !== "theil" && !colIs100Scale && v > 10 && v <= 100 && unitCount === 0) {
            continue;
          }
          const below = v < effLo - 0.005;
          const above = Number.isFinite(effHi) && v > effHi + (colIs100Scale ? 0.5 : 0.005);
          if (!below && !above) continue;

          const key = `ineq-tbl:${tbl.id}:${spec.col}:${item.rIdx}:${item.num.raw}`;
          if (seen.has(key)) continue;
          seen.add(key);

          findings.push({
            id: `soc-ineq-${findings.length + 1}`,
            detector: "soc_inequality_bounds",
            label: `${spec.label} outside mathematical bounds (${item.rowLabel})`,
            severity: "CRITICAL",
            excerpt: `${tbl.id} · ${item.rowLabel} (${headers[spec.col]}): ${item.num.raw}`,
            reported: `${spec.label} = ${item.num.raw}`,
            computed: Number.isFinite(effHi)
              ? `Must lie in [${effLo}, ${effHi}]`
              : `Must be ≥ ${effLo}`,
            explanation: `The ${spec.label} is mathematically bounded ${Number.isFinite(effHi) ? `within [${effLo}, ${effHi}]` : `by ≥ ${effLo}`}, contradicting printed value ${item.num.raw}.`,
            assumption:
              "Applies to standard non-negative income/wealth inequality or segregation indices (not net-worth Gini with debt or regression slopes on inequality).",
          });
        }
      }
    }

    const isQuintileShareTbl =
      /\b(?:income\s+shares?|wealth\s+shares?|share\s+of\s+(?:total\s+)?(?:income|wealth|earnings)|lorenz|quintile\s+shares?)\b/i.test(
        tblCtx,
      ) &&
      !/\b(?:cumulative|prevalence|mortality|rate|mean|median|odds|hazard|ratio|gini\s+by|sd|se|95%\s*ci)\b/i.test(
        tblCtx,
      );

    if (isQuintileShareTbl) {
      const qCols: number[] = [-1, -1, -1, -1, -1];
      for (let c = 1; c < headers.length; c++) {
        const h = (headers[c] ?? "").trim();
        if (
          /^(?:q\s*1|quintile\s*1|1st\s+quintile|lowest(?:\s+quintile)?|poorest(?:\s+quintile)?|bottom\s*20\s*%?)(?:\s*\([^)]*\))?$/i.test(
            h,
          )
        ) {
          qCols[0] = c;
        } else if (
          /^(?:q\s*2|quintile\s*2|2nd\s+quintile|second(?:\s+quintile)?)(?:\s*\([^)]*\))?$/i.test(
            h,
          )
        ) {
          qCols[1] = c;
        } else if (
          /^(?:q\s*3|quintile\s*3|3rd\s+quintile|third(?:\s+quintile)?|middle(?:\s+quintile)?)(?:\s*\([^)]*\))?$/i.test(
            h,
          )
        ) {
          qCols[2] = c;
        } else if (
          /^(?:q\s*4|quintile\s*4|4th\s+quintile|fourth(?:\s+quintile)?)(?:\s*\([^)]*\))?$/i.test(
            h,
          )
        ) {
          qCols[3] = c;
        } else if (
          /^(?:q\s*5|quintile\s*5|5th\s+quintile|highest(?:\s+quintile)?|richest(?:\s+quintile)?|top\s*20\s*%?)(?:\s*\([^)]*\))?$/i.test(
            h,
          )
        ) {
          qCols[4] = c;
        }
      }

      if (qCols.every((c) => c !== -1)) {
        for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          if (!row || isSpanningRow(row)) continue;
          const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
          if (/\b(?:cumulative|ratio|change|diff|p[\s-]*val|n\b|total)\b/i.test(rowLabel)) continue;
          const vals = qCols.map((c) => parseLeadingNum(row[c] ?? ""));
          if (vals.some((v) => v === null || v.val < 0)) continue;
          const nums = vals.filter((v): v is NumVal => v !== null);
          if (nums.length !== 5) continue;
          const sum = nums.reduce((acc, x) => acc + x.val, 0);
          const isProp = nums.every((x) => !x.isPercent && x.val <= 1) && sum <= 2.5;
          const target = isProp ? 1 : 100;
          const sumTol = isProp ? 0.04 : 4.0;
          const monoTol = isProp ? 0.015 : 1.5;

          if (Math.abs(sum - target) > sumTol) {
            const key = `quint-sum:${tbl.id}:${rIdx}:${sum.toFixed(2)}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `soc-quint-sum-${findings.length + 1}`,
                detector: "soc_inequality_bounds",
                label: `Income/wealth quintile shares do not sum to ${isProp ? "1.00" : "100%"} (${rowLabel})`,
                severity: Math.abs(sum - target) > (isProp ? 0.1 : 10) ? "CRITICAL" : "HIGH",
                excerpt: `${tbl.id} · ${rowLabel}: Q1..Q5 = [${nums.map((x) => x.raw).join(", ")}]`,
                reported: `Σ Q1..Q5 = ${sum.toFixed(2)}${isProp ? "" : "%"}`,
                computed: `Exact Lorenz quintile share sum = ${isProp ? "1.00" : "100.0%"}`,
                explanation: `Income/wealth shares across exhaustive quintiles Q1–Q5 must sum to ${isProp ? "1.00" : "100%"}, whereas printed values sum to ${sum.toFixed(2)}${isProp ? "" : "%"}.`,
                assumption:
                  "Applies to non-cumulative shares of total income or wealth across all five quintiles.",
              });
            }
          } else {
            const firstQ = nums[0];
            const lastQ = nums[4];
            if (!firstQ || !lastQ) continue;
            const ascending = lastQ.val >= firstQ.val;
            let violation: string | null = null;
            for (let k = 0; k < 4; k++) {
              const curItem = nums[k];
              const nxtItem = nums[k + 1];
              if (!curItem || !nxtItem) continue;
              if (ascending && curItem.val > nxtItem.val + monoTol) {
                violation = `Q${k + 1}=${curItem.raw} > Q${k + 2}=${nxtItem.raw}`;
                break;
              }
              if (!ascending && curItem.val < nxtItem.val - monoTol) {
                violation = `Q${k + 1}=${curItem.raw} < Q${k + 2}=${nxtItem.raw}`;
                break;
              }
            }
            if (violation) {
              const key = `quint-mono:${tbl.id}:${rIdx}:${violation}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `soc-quint-mono-${findings.length + 1}`,
                  detector: "soc_inequality_bounds",
                  label: `Income/wealth quintile shares violate Lorenz monotonicity (${rowLabel})`,
                  severity: "HIGH",
                  excerpt: `${tbl.id} · ${rowLabel}: Q1..Q5 = [${nums.map((x) => x.raw).join(", ")}]`,
                  reported: violation,
                  computed: ascending ? "Q1 ≤ Q2 ≤ Q3 ≤ Q4 ≤ Q5" : "Q1 ≥ Q2 ≥ Q3 ≥ Q4 ≥ Q5",
                  explanation: `By definition of ordered income/wealth quintiles, quantile shares must be monotonic across Q1–Q5; printed values violate monotonicity (${violation}).`,
                  assumption:
                    "Applies to ordered income or wealth quintile shares of total income/wealth.",
                });
              }
            }
          }
        }
      }
    }
  }

  const PROSE_INEQ_CI_RE =
    /\b(Gini\s+(?:coefficient|index)|dissimilarity\s+index|Atkinson\s+index|Theil\s+index|concentration\s+index)\s*(?:=|of|was|:)\s*([+-]?\d+(?:\.\d+)?)\s*(%?)\s*\(\s*(?:95\s*%\s*CI\s*[:=]?\s*)?([+-]?\d+(?:\.\d+)?)\s*(?:to|,|;|-)\s*([+-]?\d+(?:\.\d+)?)\s*%?\s*\)/gi;

  for (const m of norm.matchAll(PROSE_INEQ_CI_RE)) {
    const label = m[1];
    const estRaw = m[2];
    const loRaw = m[4];
    const hiRaw = m[5];
    if (!label || !estRaw || !loRaw || !hiRaw) continue;
    const est = Number(estRaw);
    const lo = Number(loRaw);
    const hi = Number(hiRaw);
    const ctx = norm.slice(
      Math.max(0, (m.index ?? 0) - 60),
      Math.min(norm.length, (m.index ?? 0) + m[0].length + 60),
    );
    if (SKIP_INEQ_CTX_RE.test(ctx)) continue;
    if (!Number.isFinite(est) || !Number.isFinite(lo) || !Number.isFinite(hi)) continue;
    const minB = Math.min(lo, hi);
    const maxB = Math.max(lo, hi);
    if (est < minB - 0.005 || est > maxB + 0.005) {
      const key = `ineq-ci:${label}:${estRaw}:${loRaw}:${hiRaw}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: `soc-ineq-ci-${findings.length + 1}`,
        detector: "soc_inequality_bounds",
        label: `${label} point estimate falls outside its printed 95% CI`,
        severity: "CRITICAL",
        excerpt: m[0].slice(0, 180),
        reported: `${label} = ${estRaw} (95% CI: ${loRaw} to ${hiRaw})`,
        computed: `Point estimate must lie in [${minB}, ${maxB}]`,
        explanation: `Printed ${label} estimate (${estRaw}) falls strictly outside its own reported 95% confidence interval [${minB}, ${maxB}].`,
        assumption:
          "Applies when the point estimate and confidence interval belong to the same inequality index.",
      });
    }
  }

  return findings;
}

export function computePanelRho(
  sigmaU: number,
  sigmaE: number,
  inputsAreVariances = false,
): number {
  if (!Number.isFinite(sigmaU) || !Number.isFinite(sigmaE) || sigmaU < 0 || sigmaE < 0) {
    return Number.NaN;
  }
  const vu = inputsAreVariances ? sigmaU : sigmaU * sigmaU;
  const ve = inputsAreVariances ? sigmaE : sigmaE * sigmaE;
  if (vu + ve <= 0) return Number.NaN;
  return vu / (vu + ve);
}

export function scanSocPanelR2Bounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/(?:within|between|overall)[\s\S]{0,120}(?:r2|r²|r-squared)|(?:r2|r²|r-squared)[\s\S]{0,60}(?:within|between|overall)|sigma_?u|σ_?u|σᵤ/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const tables = parseTablesFromText(norm);

  const PANEL_R2_ROW_RE =
    /^(?:(?:r\s*[²2]|r-?squared)\s*[:(]?\s*(?:within|between|overall)\)?|(?:within|between|overall)\s*(?:r\s*[²2]|r-?squared))$/i;
  const XTREG_R2_ROW_RE = /^(?:within|between|overall)\s*=\s*([+-]?\d+(?:\.\d+)?)\s*(%?)$/i;
  const SIGMA_U_RE = /^(?:sigma[_\s]*u|σ[_\s]*u|σᵤ)(?:\s*\([^)]*\))?$/i;
  const SIGMA_E_RE = /^(?:sigma[_\s]*e|σ[_\s]*e|σₑ)(?:\s*\([^)]*\))?$/i;
  const VAR_U_RE =
    /^(?:sigma[_\s]*u\s*[²2]|σ[_\s]*u\s*[²2]|σᵤ\s*[²2]|var\s*\(\s*u\s*\))(?:\s*\([^)]*\))?$/i;
  const VAR_E_RE =
    /^(?:sigma[_\s]*e\s*[²2]|σ[_\s]*e\s*[²2]|σₑ\s*[²2]|var\s*\(\s*e\s*\))(?:\s*\([^)]*\))?$/i;
  const RHO_ROW_RE = /^(?:rho|ρ)(?:\s*\((?:icc|fraction[^)]*)\))?$/i;

  for (const tbl of tables) {
    const { headers, startRow } = resolveTableHeaders(tbl);
    const tblText = `${tbl.caption} ${headers.join(" ")} ${tbl.rows.map((r) => r[0] ?? "").join(" ")}`;
    const isPanelTbl =
      /\b(?:xtreg|panel|fixed[\s-]*effects?|random[\s-]*effects?|gls\s+regression|within|between|overall|hausman|sigma_?u|σ_?u|σᵤ)\b/i.test(
        tblText,
      );
    if (!isPanelTbl) continue;

    const sigmaURows = new Map<number, { val: NumVal; isVar: boolean }>();
    const sigmaERows = new Map<number, { val: NumVal; isVar: boolean }>();
    const rhoRows = new Map<number, NumVal>();

    for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row) continue;
      const r0 = (row[0] ?? "").trim();

      const xtM = r0.match(XTREG_R2_ROW_RE);
      if (xtM?.[1]) {
        const v = Number(xtM[1]);
        const isPct = Boolean(xtM[2]);
        const hi = isPct ? 100 : 1;
        if (Number.isFinite(v) && (v < -0.005 || v > hi + (isPct ? 0.5 : 0.005))) {
          const key = `panel-r2-xt:${tbl.id}:${rIdx}:${xtM[1]}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `soc-panel-r2-${findings.length + 1}`,
              detector: "soc_panel_r2_bounds",
              label: `Panel R² outside [0, ${hi}] (${r0})`,
              severity: "CRITICAL",
              excerpt: `${tbl.id} · ${r0}`,
              reported: r0,
              computed: `Panel R² must lie in [0, ${hi}]`,
              explanation: `Panel regression R² (within/between/overall) is a squared correlation bounded in [0, ${hi}], contradicting printed ${r0}.`,
              assumption:
                "Applies to unadjusted panel within/between/overall R² from FE/RE estimation.",
            });
          }
        }
      }

      if (PANEL_R2_ROW_RE.test(r0) && !/\badj(?:usted)?\b|Δ|delta|change|diff|pseudo/i.test(r0)) {
        for (let c = 1; c < row.length; c++) {
          const cell = (row[c] ?? "").trim();
          const num = parseLeadingNum(cell);
          if (!num) continue;
          const isPct = num.isPercent || /%/.test(headers[c] ?? "");
          const hi = isPct ? 100 : 1;
          if (num.val < -0.005 || num.val > hi + (isPct ? 0.5 : 0.005)) {
            const key = `panel-r2:${tbl.id}:${rIdx}:${c}:${num.raw}`;
            if (seen.has(key)) continue;
            seen.add(key);
            findings.push({
              id: `soc-panel-r2-${findings.length + 1}`,
              detector: "soc_panel_r2_bounds",
              label: `Panel ${r0} outside [0, ${hi}] (${headers[c] || `Col ${c + 1}`})`,
              severity: "CRITICAL",
              excerpt: `${tbl.id} · ${r0} (${headers[c] || `Col ${c + 1}`}): ${cell}`,
              reported: `${r0} = ${num.raw}${isPct ? "%" : ""}`,
              computed: `Must lie in [0, ${hi}${isPct ? "%" : ""}]`,
              explanation: `Panel regression ${r0} is mathematically bounded in [0, ${hi}${isPct ? "%" : ""}], contradicting printed ${num.raw}.`,
              assumption:
                "Applies to standard Stata/panel R² within/between/overall (not adjusted R² or ΔR²).",
            });
          }
        }
      }

      if (SIGMA_U_RE.test(r0) || VAR_U_RE.test(r0)) {
        const isVar = VAR_U_RE.test(r0);
        for (let c = 1; c < row.length; c++) {
          const num = parseLeadingNum(row[c] ?? "");
          if (num && num.val >= 0) sigmaURows.set(c, { val: num, isVar });
        }
      } else if (SIGMA_E_RE.test(r0) || VAR_E_RE.test(r0)) {
        const isVar = VAR_E_RE.test(r0);
        for (let c = 1; c < row.length; c++) {
          const num = parseLeadingNum(row[c] ?? "");
          if (num && num.val >= 0) sigmaERows.set(c, { val: num, isVar });
        }
      } else if (RHO_ROW_RE.test(r0)) {
        for (let c = 1; c < row.length; c++) {
          const num = parseLeadingNum(row[c] ?? "");
          if (!num) continue;
          rhoRows.set(c, num);
          const isPct = num.isPercent || /%/.test(headers[c] ?? "");
          const hi = isPct ? 100 : 1;
          if (
            (sigmaURows.size > 0 ||
              sigmaERows.size > 0 ||
              /\b(?:xtreg|fraction\s+of\s+variance|icc|u_?i)\b/i.test(tblText)) &&
            !/\b(?:ar\s*\(?1\)?|autocorrel|serial\s+corr|spearman|pra[ií]s|cochrane)\b/i.test(
              tblText,
            )
          ) {
            if (num.val < -0.005 || num.val > hi + (isPct ? 0.5 : 0.005)) {
              const key = `panel-rho-bound:${tbl.id}:${rIdx}:${c}:${num.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `soc-panel-rho-bound-${findings.length + 1}`,
                  detector: "soc_panel_r2_bounds",
                  label: `Panel variance-share ρ (ICC) outside [0, ${hi}] (${headers[c] || `Col ${c + 1}`})`,
                  severity: "CRITICAL",
                  excerpt: `${tbl.id} · ${r0} (${headers[c] || `Col ${c + 1}`}): ${num.raw}`,
                  reported: `ρ = ${num.raw}${isPct ? "%" : ""}`,
                  computed: `ρ = σ_u² / (σ_u² + σ_e²) must lie in [0, ${hi}${isPct ? "%" : ""}]`,
                  explanation: `The panel intraclass variance share ρ = σ_u² / (σ_u² + σ_e²) is strictly bounded in [0, ${hi}], contradicting printed ${num.raw}.`,
                  assumption:
                    "Applies to panel random/fixed-effects variance share ρ (not AR(1) autocorrelation).",
                });
              }
            }
          }
        }
      }
    }

    for (const [c, rhoNum] of rhoRows.entries()) {
      const su = sigmaURows.get(c);
      const se = sigmaERows.get(c);
      if (!su || !se) continue;
      if (su.val.val === 0 && se.val.val === 0) continue;
      const isPct = rhoNum.isPercent || (rhoNum.val > 1 && rhoNum.val <= 100);
      const rhoUnit = isPct ? rhoNum.val / 100 : rhoNum.val;
      if (rhoUnit < 0 || rhoUnit > 1) continue;

      const expSd = computePanelRho(su.val.val, se.val.val, false);
      const expVar = computePanelRho(su.val.val, se.val.val, true);
      const primaryExp = su.isVar && se.isVar ? expVar : expSd;

      const suLo = Math.max(0, su.val.val - su.val.halfUlp);
      const suHi = su.val.val + su.val.halfUlp;
      const seLo = Math.max(0, se.val.val - se.val.halfUlp);
      const seHi = se.val.val + se.val.halfUlp;
      const loRho = computePanelRho(suLo, seHi, su.isVar && se.isVar);
      const hiRho = computePanelRho(suHi, seLo, su.isVar && se.isVar);
      const tol = (isPct ? rhoNum.halfUlp / 100 : rhoNum.halfUlp) + 0.02;

      if (rhoUnit >= loRho - tol && rhoUnit <= hiRho + tol) continue;
      if (Math.abs(rhoUnit - primaryExp) < 0.03) continue;

      const key = `panel-rho-id:${tbl.id}:${c}:${su.val.raw}:${se.val.raw}:${rhoNum.raw}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const usedVarHint =
        !su.isVar && !se.isVar && Math.abs(rhoUnit - expVar) <= tol
          ? " (printed ρ matches σ_u / (σ_u + σ_e) without squaring)"
          : "";

      findings.push({
        id: `soc-panel-rho-${findings.length + 1}`,
        detector: "soc_panel_r2_bounds",
        label: `Panel ρ contradicts σ_u² / (σ_u² + σ_e²) (${headers[c] || `Col ${c + 1}`})`,
        severity: Math.abs(rhoUnit - primaryExp) >= 0.1 ? "CRITICAL" : "HIGH",
        excerpt: `${tbl.id} · ${headers[c] || `Col ${c + 1}`}: σ_u=${su.val.raw}, σ_e=${se.val.raw}, ρ=${rhoNum.raw}`,
        reported: `ρ = ${rhoNum.raw}${isPct ? "%" : ""}`,
        computed: `σ_u² / (σ_u² + σ_e²) = ${(primaryExp * (isPct ? 100 : 1)).toFixed(3)}${isPct ? "%" : ""}`,
        explanation: `From printed σ_u = ${su.val.raw} and σ_e = ${se.val.raw}, the exact Stata xtreg variance-share identity yields ρ = ${(primaryExp * (isPct ? 100 : 1)).toFixed(3)}${isPct ? "%" : ""}, contradicting printed ρ = ${rhoNum.raw}${usedVarHint}.`,
        assumption:
          "Applies to standard panel FE/RE output where σ_u and σ_e are component standard deviations (or variances when explicitly squared) and ρ = σ_u² / (σ_u² + σ_e²).",
      });
    }
  }

  const INLINE_PANEL_R2_RE =
    /^(?:(?:r\s*[²2]|r-?squared)\s*[:(]?\s*(?:within|between|overall)\)?|(?:within|between|overall)\s*(?:r\s*[²2]|r-?squared))(?:\s*[=:]|\t)\s*([+-]?\d+(?:\.\d+)?)\s*(%?)$/i;
  for (const rawLine of norm.split(/\r?\n/)) {
    const line = rawLine.trim();
    const m = line.match(INLINE_PANEL_R2_RE);
    if (!m?.[1]) continue;
    const v = Number(m[1]);
    const isPct = Boolean(m[2]);
    const hi = isPct ? 100 : 1;
    if (Number.isFinite(v) && (v < -0.005 || v > hi + (isPct ? 0.5 : 0.005))) {
      const key = `panel-r2-line:${line.slice(0, 40)}:${m[1]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: `soc-panel-r2-line-${findings.length + 1}`,
        detector: "soc_panel_r2_bounds",
        label: `Panel R² outside [0, ${hi}] (${line.slice(0, 40)})`,
        severity: "CRITICAL",
        excerpt: line.slice(0, 120),
        reported: line.slice(0, 60),
        computed: `Panel R² must lie in [0, ${hi}${isPct ? "%" : ""}]`,
        explanation: `Panel regression R² (within/between/overall) is mathematically bounded in [0, ${hi}${isPct ? "%" : ""}], contradicting printed ${m[1]}${isPct ? "%" : ""}.`,
        assumption: "Applies to standard Stata/panel R² within/between/overall (not adjusted R² or ΔR²).",
      });
    }
  }

  const INLINE_XTREG_RE =
    /(?:sigma_?u|σ_?u|σᵤ)\s*[=|:]\s*(\d+(?:\.\d+)?)[\s\S]{0,80}?(?:sigma_?e|σ_?e|σₑ)\s*[=|:]\s*(\d+(?:\.\d+)?)[\s\S]{0,80}?(?:rho|ρ)\s*[=|:]\s*([+-]?\d+(?:\.\d+)?)/gi;

  for (const m of norm.matchAll(INLINE_XTREG_RE)) {
    const suRaw = m[1];
    const seRaw = m[2];
    const rhoRaw = m[3];
    if (!suRaw || !seRaw || !rhoRaw) continue;
    const su = parseStrictNum(suRaw);
    const se = parseStrictNum(seRaw);
    const rho = parseStrictNum(rhoRaw);
    if (!su || !se || !rho || su.val <= 0 || se.val <= 0) continue;
    if (rho.val < 0 || rho.val > 1) continue;
    const exp = computePanelRho(su.val, se.val, false);
    const tol = rho.halfUlp + 0.03;
    if (Math.abs(rho.val - exp) <= tol) continue;
    const key = `inline-rho:${su.raw}:${se.raw}:${rho.raw}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `soc-panel-rho-inline-${findings.length + 1}`,
      detector: "soc_panel_r2_bounds",
      label: "Panel xtreg ρ contradicts σ_u² / (σ_u² + σ_e²)",
      severity: Math.abs(rho.val - exp) >= 0.1 ? "CRITICAL" : "HIGH",
      excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 180),
      reported: `σ_u = ${su.raw}, σ_e = ${se.raw}, ρ = ${rho.raw}`,
      computed: `σ_u² / (σ_u² + σ_e²) = ${exp.toFixed(4)}`,
      explanation: `From printed σ_u = ${su.raw} and σ_e = ${se.raw}, exact panel ρ = σ_u² / (σ_u² + σ_e²) = ${exp.toFixed(4)}, contradicting printed ρ = ${rho.raw}.`,
      assumption:
        "Applies to Stata xtreg / panel FE/RE blocks reporting component SDs σ_u, σ_e and variance share ρ.",
    });
  }

  return findings;
}

export function computeAustinSmd(m1: number, sd1: number, m0: number, sd0: number): number {
  const denom = Math.sqrt((sd1 * sd1 + sd0 * sd0) / 2);
  if (!Number.isFinite(denom) || denom <= 0) return Number.NaN;
  return (m1 - m0) / denom;
}

export function scanSocPropensityBalance(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:smd|asmd|std\.?\s*diff|standardi[sz]ed\s+(?:mean\s+)?diff|propensity|iptw|ipw|effective\s+sample\s+size|\bess\b)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const tables = parseTablesFromText(norm);
  const SMD_COL_RE =
    /\b(?:smd|asmd|std\.?\s*(?:mean\s+)?diff(?:erence)?|standardi[sz]ed\s+(?:mean\s+)?diff(?:erence)?)\b/i;
  const SMD_MULTIARM_RE = /\b(?:max(?:imal|imum|\.)?|mean|average|overall|pairwise)\b/i;

  for (const tbl of tables) {
    const { headers, startRow } = resolveTableHeaders(tbl);
    const tblCtx = `${tbl.caption} ${headers.join(" ")}`;

    if (
      /\b(?:median|iqr|interquartile|se\b|std\.?\s*err|standard\s+error|adjusted\s+mean|ls\s*mean|marginal\s+mean|weighted\s+smd.*unweighted)\b/i.test(
        tbl.caption,
      )
    ) {
      continue;
    }

    const smdCols: number[] = [];
    for (let c = 2; c < headers.length; c++) {
      const h = (headers[c] ?? "").trim();
      if (
        SMD_COL_RE.test(h) &&
        !SMD_MULTIARM_RE.test(h) &&
        !/\b(?:p[\s-]*val|ci|95%|se|var(?:iance)?\s*ratio)\b/i.test(h)
      ) {
        smdCols.push(c);
      }
    }

    if (smdCols.length >= 1) {
      const blocks: Array<{ g1Col: number; g2Col: number; smdCol: number; isPctScale: boolean }> =
        [];
      for (const sc of smdCols) {
        const prev1 = sc - 1;
        const prev2 = sc - 2;
        if (prev2 < 1) continue;
        let g1 = prev2;
        let g2 = prev1;
        if (/\b(?:p[\s-]*val|sig\.?)\b/i.test(headers[prev1] ?? "") && prev2 >= 2) {
          g2 = prev2;
          g1 = prev2 - 1;
        }
        if (g1 < 1 || smdCols.includes(g1) || smdCols.includes(g2)) continue;
        const h1 = headers[g1] ?? "";
        const h2 = headers[g2] ?? "";
        if (/\b(?:se|std\.?\s*err|p[\s-]*val|ci|95%|diff|smd|ratio)\b/i.test(`${h1} ${h2}`)) {
          continue;
        }
        const isPctScale = /%|0\s*-\s*100/i.test(headers[sc] ?? "");
        blocks.push({ g1Col: g1, g2Col: g2, smdCol: sc, isPctScale });
      }

      const preBlockSds = new Map<number, { sd1: number; sd2: number }>();

      for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
        const blk = blocks[bIdx];
        if (!blk) continue;
        const n1 = parseHeaderN(headers[blk.g1Col] ?? "");
        const n2 = parseHeaderN(headers[blk.g2Col] ?? "");
        const isPostBlock =
          bIdx > 0 || /\b(?:after|post|matched|weighted)\b/i.test(headers[blk.smdCol] ?? "");

        const smdSampleVals: number[] = [];
        for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          if (!row || blk.smdCol >= row.length) continue;
          const v = parseLeadingNum(row[blk.smdCol] ?? "");
          if (v) smdSampleVals.push(Math.abs(v.val));
        }
        const pctScale =
          blk.isPctScale ||
          (smdSampleVals.length >= 3 &&
            smdSampleVals.filter((x) => x > 3).length >= Math.ceil(smdSampleVals.length * 0.4));
        const smdMult = pctScale ? 100 : 1;

        for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          if (
            !row ||
            Math.max(blk.g1Col, blk.g2Col, blk.smdCol) >= row.length ||
            isSpanningRow(row)
          ) {
            continue;
          }
          const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
          if (
            /\b(?:median|iqr|range|min|max|se\b|standard\s+error|p[\s-]*val|total|sample\s+size)\b|^n(?:\s*\([^)]*\))?$/i.test(
              rowLabel,
            )
          ) {
            continue;
          }
          const smdNum = parseLeadingNum(row[blk.smdCol] ?? "");
          if (!smdNum) continue;
          const c1 = (row[blk.g1Col] ?? "").trim();
          const c2 = (row[blk.g2Col] ?? "").trim();

          const ms1 = parseMeanSdCell(c1);
          const ms2 = parseMeanSdCell(c2);

          if (ms1 && ms2) {
            if (bIdx === 0) {
              preBlockSds.set(rIdx, { sd1: ms1.sd.val, sd2: ms2.sd.val });
            }
            if (ms1.sep === "paren" && ms2.sep === "paren") {
              if (
                !/\b(?:mean|sd|s\.d\.|±)\b/i.test(
                  `${tbl.caption} ${headers[blk.g1Col] ?? ""} ${headers[blk.g2Col] ?? ""} ${rowLabel}`,
                )
              ) {
                continue;
              }
              if (
                ms1.mean.val >= 1 &&
                Number.isInteger(ms1.mean.val) &&
                ms1.sd.val <= 100 &&
                ms2.mean.val >= 1 &&
                Number.isInteger(ms2.mean.val) &&
                ms2.sd.val <= 100
              ) {
                continue;
              }
            }

            const denoms: number[] = [
              Math.sqrt((ms1.sd.val * ms1.sd.val + ms2.sd.val * ms2.sd.val) / 2),
              ms1.sd.val,
              ms2.sd.val,
              Math.sqrt(ms1.sd.val * ms1.sd.val + ms2.sd.val * ms2.sd.val),
            ];
            if (n1 && n2 && n1 + n2 > 2) {
              const sp = Math.sqrt(
                ((n1 - 1) * ms1.sd.val * ms1.sd.val + (n2 - 1) * ms2.sd.val * ms2.sd.val) /
                  (n1 + n2 - 2),
              );
              denoms.push(sp);
              const J = 1 - 3 / (4 * (n1 + n2 - 2) - 1);
              if (J > 0) denoms.push(sp / J);
            }
            if (isPostBlock) {
              const pre = preBlockSds.get(rIdx);
              if (pre) {
                denoms.push(
                  Math.sqrt((pre.sd1 * pre.sd1 + pre.sd2 * pre.sd2) / 2),
                  pre.sd1,
                  pre.sd2,
                );
              }
            }

            const repAbs = Math.abs(smdNum.val) / smdMult;
            const repTol = smdNum.halfUlp / smdMult + 0.05;
            const dMinNum = Math.max(
              0,
              Math.abs(ms1.mean.val - ms2.mean.val) - ms1.mean.halfUlp - ms2.mean.halfUlp,
            );
            const dMaxNum =
              Math.abs(ms1.mean.val - ms2.mean.val) + ms1.mean.halfUlp + ms2.mean.halfUlp;
            const sdHalf = Math.max(ms1.sd.halfUlp, ms2.sd.halfUlp);

            let fitsAnyVariant = false;
            for (const den of denoms) {
              if (!Number.isFinite(den) || den <= 0) continue;
              const loSmd = dMinNum / (den + sdHalf);
              const hiSmd = dMaxNum / Math.max(1e-9, den - sdHalf);
              const midSmd = Math.abs(ms1.mean.val - ms2.mean.val) / den;
              const allow = Math.max(repTol, midSmd * 0.25);
              if (repAbs >= loSmd - allow && repAbs <= hiSmd + allow) {
                fitsAnyVariant = true;
                break;
              }
            }

            if (fitsAnyVariant) continue;
            const austin = Math.abs(
              computeAustinSmd(ms1.mean.val, ms1.sd.val, ms2.mean.val, ms2.sd.val),
            );
            if (Math.abs(repAbs - austin) < 0.08) continue;

            const key = `psm-cont:${tbl.id}:${blk.smdCol}:${rIdx}:${smdNum.raw}`;
            if (seen.has(key)) continue;
            seen.add(key);

            findings.push({
              id: `soc-psm-smd-${findings.length + 1}`,
              detector: "soc_propensity_balance",
              label: `Propensity balance SMD contradicts group means and SDs (${rowLabel})`,
              severity: Math.abs(repAbs - austin) >= 0.25 ? "CRITICAL" : "HIGH",
              excerpt: `${tbl.id} · ${rowLabel}: ${c1} vs ${c2}, ${headers[blk.smdCol]}=${smdNum.raw}`,
              reported: `SMD = ${smdNum.raw}${pctScale ? "%" : ""}`,
              computed: `Austin |SMD| = ${(austin * smdMult).toFixed(3)}${pctScale ? "%" : ""}`,
              explanation: `From printed means and SDs (${c1} vs ${c2}), standardized mean difference |SMD| = ${(austin * smdMult).toFixed(3)}${pctScale ? "%" : ""} (checked pooled, N-weighted, Hedges, Glass, and pre-matching SD denominators), contradicting printed ${smdNum.raw}.`,
              assumption:
                "Applies when the printed columns report mean (SD) and SMD on the same matching/weighting stage (not median/IQR or SE).",
            });
          } else {
            const cp1 = parseCountPctCell(c1);
            const cp2 = parseCountPctCell(c2);
            if (!cp1 || !cp2) continue;
            const nextRow = tbl.rows[rIdx + 1];
            const prevRow = rIdx > startRow ? tbl.rows[rIdx - 1] : null;
            const nextHasEmptySmd =
              nextRow &&
              !(nextRow[blk.smdCol] ?? "").trim() &&
              (nextRow[blk.g1Col] ?? "").trim().length > 0;
            const prevHasEmptySmd =
              prevRow &&
              !(prevRow[blk.smdCol] ?? "").trim() &&
              (prevRow[blk.g1Col] ?? "").trim().length > 0;
            if (nextHasEmptySmd || prevHasEmptySmd) continue;
            if (
              !/\b(?:female|male|women|men|sex|gender|yes|married|urban|rural|white|black|smoker|smoking|diabetes|hypertension|employed|college|high\s+school)\b/i.test(
                rowLabel,
              )
            ) {
              continue;
            }
            const p1 = cp1.pct.val / 100;
            const p2 = cp2.pct.val / 100;
            if (p1 <= 0.02 || p1 >= 0.98 || p2 <= 0.02 || p2 >= 0.98) continue;
            const v1 = p1 * (1 - p1);
            const v2 = p2 * (1 - p2);
            const denoms = [Math.sqrt((v1 + v2) / 2), Math.sqrt(v1), Math.sqrt(v2)];
            if (n1 && n2 && n1 + n2 > 2) {
              denoms.push(Math.sqrt(((n1 - 1) * v1 + (n2 - 1) * v2) / (n1 + n2 - 2)));
              const pPool = (p1 * n1 + p2 * n2) / (n1 + n2);
              denoms.push(Math.sqrt(pPool * (1 - pPool)));
            }
            const repAbs = Math.abs(smdNum.val) / smdMult;
            const pHalf = Math.max(cp1.pct.halfUlp, cp2.pct.halfUlp) / 100;
            const numMin = Math.max(0, Math.abs(p1 - p2) - 2 * pHalf);
            const numMax = Math.abs(p1 - p2) + 2 * pHalf;

            let fitsAny = false;
            for (const den of denoms) {
              if (!Number.isFinite(den) || den <= 0) continue;
              const mid = Math.abs(p1 - p2) / den;
              const lo = numMin / (den + 0.01);
              const hi = numMax / Math.max(1e-6, den - 0.01);
              const allow = Math.max(smdNum.halfUlp / smdMult + 0.05, mid * 0.25);
              if (repAbs >= lo - allow && repAbs <= hi + allow) {
                fitsAny = true;
                break;
              }
            }
            if (fitsAny) continue;
            const austinBin = Math.abs(p1 - p2) / Math.sqrt((v1 + v2) / 2);
            if (Math.abs(repAbs - austinBin) < 0.08) continue;

            const key = `psm-bin:${tbl.id}:${blk.smdCol}:${rIdx}:${smdNum.raw}`;
            if (seen.has(key)) continue;
            seen.add(key);

            findings.push({
              id: `soc-psm-bin-${findings.length + 1}`,
              detector: "soc_propensity_balance",
              label: `Binary covariate SMD contradicts printed proportions (${rowLabel})`,
              severity: Math.abs(repAbs - austinBin) >= 0.25 ? "CRITICAL" : "HIGH",
              excerpt: `${tbl.id} · ${rowLabel}: ${c1} vs ${c2}, ${headers[blk.smdCol]}=${smdNum.raw}`,
              reported: `SMD = ${smdNum.raw}${pctScale ? "%" : ""}`,
              computed: `Austin binary |SMD| = ${(austinBin * smdMult).toFixed(3)}${pctScale ? "%" : ""}`,
              explanation: `From binary proportions ${cp1.pct.raw}% vs ${cp2.pct.raw}%, Austin's binary |SMD| = ${(austinBin * smdMult).toFixed(3)}${pctScale ? "%" : ""}, contradicting printed ${smdNum.raw}.`,
              assumption:
                "Applies to binary covariates (not multi-level categorical variables using multivariate Mahalanobis SMD).",
            });
          }
        }
      }
    }

    const isIpwEssTbl =
      /\b(?:ipw|iptw|inverse\s+probability|propensity\s+score\s+weight|weighting|overlap\s+weight|kish)\b/i.test(
        tblCtx,
      ) &&
      !/\b(?:mcmc|stan|jags|bugs|bayesian|gibbs|rhat|r-hat|chain|posterior|draws|iterations|bootstrap|meta[\s-]*analysis)\b/i.test(
        tblCtx,
      );
    if (isIpwEssTbl) {
      const essCol = headers.findIndex((h) =>
        /\b(?:effective\s+sample\s+size|kish(?:'s)?\s+ess|^ess$)\b/i.test(h.trim()),
      );
      const nCol = headers.findIndex(
        (h, idx) =>
          idx !== essCol &&
          /^(?:n|actual\s*n|unweighted\s*n|original\s*n|sample\s*size(?:\s*\(\s*n\s*\))?|raw\s*n)$/i.test(
            h.trim(),
          ),
      );
      if (essCol !== -1 && nCol !== -1) {
        for (let rIdx = startRow; rIdx < tbl.rows.length; rIdx++) {
          const row = tbl.rows[rIdx];
          if (!row || Math.max(essCol, nCol) >= row.length || isSpanningRow(row)) continue;
          const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 70);
          const essNum = parseLeadingNum(row[essCol] ?? "");
          const nNum = parseLeadingNum(row[nCol] ?? "");
          if (!essNum || !nNum || nNum.val < 5) continue;
          if (essNum.val > nNum.val + Math.max(1.5, nNum.val * 0.015)) {
            const key = `ipw-ess:${tbl.id}:${rIdx}:${essNum.raw}:${nNum.raw}`;
            if (seen.has(key)) continue;
            seen.add(key);
            findings.push({
              id: `soc-ipw-ess-${findings.length + 1}`,
              detector: "soc_propensity_balance",
              label: `IPW Effective Sample Size (ESS) exceeds actual sample size N (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: `${tbl.id} · ${rowLabel}: N=${nNum.raw}, ESS=${essNum.raw}`,
              reported: `ESS = ${essNum.raw}, N = ${nNum.raw}`,
              computed: `Kish ESS = (Σw_i)² / Σw_i² ≤ N = ${nNum.raw}`,
              explanation: `By Cauchy–Schwarz, Kish's effective sample size ESS = (Σw_i)² / Σw_i² can never exceed actual unweighted sample size N = ${nNum.raw}, contradicting printed ESS = ${essNum.raw}.`,
              assumption:
                "Applies to Kish effective sample size under IPW/propensity weighting (distinct from pseudo-population sum of weights Σw_i).",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanFieldSociology(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanSocSurvivalPyRate(text),
    ...scanSocBicLlReplay(text),
    ...scanSocContingencyOr(text),
    ...scanSocInequalityBounds(text),
    ...scanSocPanelR2Bounds(text),
    ...scanSocPropensityBalance(text),
  ];
}
