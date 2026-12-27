import type { AdvancedFinding } from "./advanced";

interface ParsedNum {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f\u2007]/g, " ")
    .replace(/[\u2010\u2011]/g, "-")
    .replace(/(?<![A-Za-z])[\u2212\u2012\u2013\u2014](?=\s*\.?\d)/g, "-");
}

function parseCellNum(raw: string): ParsedNum | null {
  let s = raw
    .trim()
    .replace(/[\u2212\u2012\u2013\u2014]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-");
  if (!s || /^[<>≤≥~≈]/.test(s)) return null;
  if (/^(?:nd|na|n\/a|ns|nil|none|-+|—+|_+)$/i.test(s)) return null;
  if (/\d\s*(?:–|—|-|\bto\b)\s*-?\d/i.test(s) && !/[eE]\s*-\d/.test(s)) {
    return null;
  }
  s = s.replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  const m = s.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡]+)?$/);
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

function formatNum(x: number): string {
  if (!Number.isFinite(x)) return String(x);
  return Number(x.toFixed(4)).toString();
}

const SUMMARY_ROW_RE =
  /^(?:mean|average|avg\.?|median|min(?:imum)?|max(?:imum)?|range|sd|std\.?|s\.d\.|se|sem|cv|iqr|q[1-3]|p\d{1,2}|percentile|overall|all\s+(?:sites|stations|models|basins|catchments|samples)|threshold|limit|standard|guideline|criteri(?:on|a)|rating|class(?:ification)?|very\s+good|good|satisfactory|unsatisfactory|poor|benchmark|goal|target|note|notes|source)(?:\b|$)/i;

const HYDRO_DOC_CUE_RE =
  /\b(?:nash[- ]?sutcliffe|nse\b|kling[- ]?gupta|kge\b|hydrolog\w*|watershed|catchment|streamflow|runoff|discharge|baseflow|evapotranspiration|swat\b|hec[- ]?hms|hbv\b|vic\b|rainfall[- ]?runoff|hydrograph|moriasi|pbias|rsr\b|inflow|outflow|reservoir|groundwater|flood|river|basin)\b/i;

const HYDRO_BLOCK_CTX_RE =
  /\b(?:neuron[- ]?specific|enolase|serum|plasma|biomarker|tumor|cancer|ccme|normalized\s+sum\s+of\s+(?:excursions?|errors?)|log[- ]?nse|ln[- ]?nse|nse[-_ ]?(?:log|ln|sqrt)|lnse\b|box[- ]?cox|spearman|kendall|rank\s+corr|ranking|rank\s+table|scoring|score\s+matrix|friedman|topsis|ahp|percent\s+nse|nse\s*\(\s*%\s*\))\b/i;

const AQ_NONNEG_CTX_RE =
  /\b(?:cmaq|wrf[- ]?chem|geos[- ]?chem|camx|chimere|polyphemus|mozart|air\s+quality|pollutant|tropospheric|aerosol|particulate|pm2\.?5|pm10|o3|ozone|no2|nox|so2|co\b|nh3|vocs?|hcho|ch4|aod\b|ppbv?|ppb|ppm|μg\/m|ug\/m|ng\/m|molec\/cm|normalized\s+mean\s+bias|normalised\s+mean\s+bias)\b/i;

const SIGNED_VAR_RE =
  /\b(?:temp(?:erature)?|t2m|t_?2|sst\b|°\s*c|deg\s*c|celsius|anomal(?:y|ies)|net\s+(?:flux|radiation|ecosystem|carbon|exchange)|sensible\s+heat|latent\s+heat|radiative\s+forcing|u[- ]?wind|v[- ]?wind|zonal|meridional|sea[- ]?level|vorticity|divergence|delta|change|trend|bias\s+diff)\b/i;

function extractPhaseTag(header: string): string {
  const low = header.toLowerCase();
  if (/\b(?:cal(?:ib(?:ration)?)?|train(?:ing)?)\b/.test(low)) return "cal";
  if (/\b(?:val(?:id(?:ation)?)?|test(?:ing)?|verif(?:ication)?)\b/.test(low)) return "val";
  return "";
}

function isHydroNseHeader(raw: string): boolean {
  const s = raw.replace(/\s+/g, " ").trim().toLowerCase();
  if (!s) return false;
  if (
    /[%Δ]|\b(?:percent|log|ln|sqrt|mod|m[- ]?nse|diff|delta|rank|score|std|sd|se|min|max|nrmse)\b|log[- ]?nse|ln[- ]?nse|nse[-_ ]?(?:log|ln|sqrt)/.test(
      s,
    )
  ) {
    return false;
  }
  return /^(?:nse|e_?ns|ns\s*efficiency|nash[- ]?sutcliffe(?:\s+model)?(?:\s+efficiency)?(?:\s+coeff(?:icient)?)?(?:\s*\(\s*nse\s*\))?)(?:\s*\((?:cal\w*|val\w*|train\w*|test\w*|daily|monthly|annual)\))?$/.test(
    s,
  );
}

function isHydroR2Header(raw: string): boolean {
  const s = raw.replace(/\s+/g, " ").trim().toLowerCase();
  if (!s) return false;
  if (
    /[%Δ]|\b(?:percent|adj|adjusted|pseudo|mcfadden|nagelkerke|partial|diff|delta|rank|score|std|sd|se|min|max|spearman|kendall)\b/.test(
      s,
    )
  ) {
    return false;
  }
  return /^(?:r2|r²|r\^2|coeff(?:icient)?\.?\s+of\s+det(?:ermination)?(?:\s*\(\s*r[²2]\s*\))?|cod)(?:\s*\((?:cal\w*|val\w*|train\w*|test\w*|daily|monthly|annual)\))?$/.test(
    s,
  );
}

function isHydroRHeader(raw: string): boolean {
  const s = raw.replace(/\s+/g, " ").trim().toLowerCase();
  if (!s) return false;
  if (
    /[%Δ]|\b(?:percent|r2|r²|r\^2|rsr|rmse|spearman|kendall|rank|diff|delta|std|sd|se|min|max|ratio)\b/.test(
      s,
    )
  ) {
    return false;
  }
  return /^(?:r|cc|corr\.?\s*r|pearson(?:'s)?\s*r|(?:pearson(?:'s)?\s+)?corr(?:elation)?\.?\s+coeff(?:icient)?(?:\s*\(\s*r\s*\))?|correlation(?:\s*\(\s*r\s*\))?)(?:\s*\((?:cal\w*|val\w*|train\w*|test\w*|daily|monthly|annual)\))?$/.test(
    s,
  );
}

function parseNmbHeader(raw: string): { isPct: boolean } | null {
  const s = raw.replace(/\s+/g, " ").trim().toLowerCase();
  if (!s) return null;
  if (/[Δ]|\b(?:diff|delta|rank|score|std|sd|se|min|max|goal|criteria|benchmark)\b/.test(s)) return null;
  if (
    /^(?:nmb|normalized\s+mean\s+bias|normalised\s+mean\s+bias)(?:\s*[[(]\s*%\s*[\])]|\s*%|\s*\((?:cal\w*|val\w*|train\w*|test\w*)\))?$/.test(
      s,
    )
  ) {
    return { isPct: s.includes("%") };
  }
  return null;
}

function parseNmeHeader(raw: string): { isPct: boolean } | null {
  const s = raw.replace(/\s+/g, " ").trim().toLowerCase();
  if (!s) return null;
  if (/[Δ]|\b(?:diff|delta|rank|score|std|sd|se|min|max|goal|criteria|benchmark)\b/.test(s)) return null;
  if (
    /^(?:nme|normalized\s+mean\s+error|normalised\s+mean\s+error)(?:\s*[[(]\s*%\s*[\])]|\s*%|\s*\((?:cal\w*|val\w*|train\w*|test\w*)\))?$/.test(
      s,
    )
  ) {
    return { isPct: s.includes("%") };
  }
  return null;
}

function splitDelimitedRow(line: string, delim: "\t" | "|"): string[] {
  const cells = line.split(delim).map((c) => c.trim());
  if (delim === "|") {
    if (cells.length > 0 && cells[0] === "") cells.shift();
    if (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
  }
  while (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
  return cells;
}

function extractTrailingNumbers(line: string): { label: string; nums: ParsedNum[] } | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.includes("\t") || trimmed.includes("|")) return null;
  const parts = trimmed.split(/\s+/);
  if (parts.length < 3) return null;

  // Walk from right to left collecting contiguous numeric tokens
  const revNums: ParsedNum[] = [];
  let idx = parts.length - 1;
  while (idx >= 0) {
    const parsed = parseCellNum(parts[idx] ?? "");
    if (!parsed) break;
    revNums.push(parsed);
    idx--;
  }
  if (revNums.length < 2 || idx < 0) return null;
  const label = parts.slice(0, idx + 1).join(" ").trim();
  if (!label || !/[A-Za-z]/.test(label)) return null;
  if (label.length > 64) return null;
  return { label, nums: revNums.toReversed() };
}

type HydroHeaderTok = { kind: "NSE" | "R2" | "R" | "OTHER"; raw: string };

const HYDRO_WRAP_METRIC_RE =
  /nash[- ]?sutcliffe(?:\s+model)?(?:\s+efficiency)?(?:\s+coeff(?:icient)?)?(?:\s*\([^)]{0,18}\))?|coeff(?:icient)?\.?\s+of\s+det(?:ermination)?(?:\s*\([^)]{0,14}\))?|(?:pearson(?:'s)?\s+)?corr(?:elation)?\.?\s+coeff(?:icient)?(?:\s*\([^)]{0,14}\))?|root\s+mean\s+square(?:d)?\s+error(?:\s*\([^)]{0,24}\))?|mean\s+absolute\s+(?:percentage\s+|relative\s+)?error(?:\s*\([^)]{0,24}\))?|mean\s+(?:square(?:d)?\s+error|bias(?:\s+error)?|diff(?:erence)?|ratio|error)(?:\s*\([^)]{0,24}\))?|percent(?:age)?\s+bias(?:\s*\([^)]{0,14}\))?|index\s+of\s+agreement(?:\s*\([^)]{0,14}\))?|kling[- ]?gupta(?:\s+efficiency)?(?:\s*\([^)]{0,14}\))?|corr\.?\s*r\b|pearson(?:'s)?\s*r\b|\b(?:n?r?rmse|rmse|mae|mape|mse|mbe|me|pbias|bias|rsr|kge['’]?|nse|ioa|nmb|nme|std|sd|slope|intercept|r²|r2|r\^2|cc)\b(?:\s*\([^)]{0,20}\))?|\b[rR]\b(?:\s*\([^)]{0,12}\))?/gi;

function parseHydroMetricSequence(headerText: string): HydroHeaderTok[] | null {
  const joined = headerText
    .replace(/([A-Za-z])-\s*\n\s*([A-Za-z])/g, "$1-$2")
    .replace(/\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!joined || HYDRO_BLOCK_CTX_RE.test(joined)) return null;

  const stripped = joined
    .replace(/^(?:table\s+[\d.a-z]+[^:.\n]{0,120}\s+)/i, "")
    .replace(
      /\b(?:station|site|basin|catchment|gauge|gauging|model|scenario|period|phase|location|watershed|subbasin|river|calibration|validation|training|testing|verification|daily|monthly|annual|seasonal|metrics?|statistics?|performance|parameter|variable|run|name|id)\b(?:\s*\([^)]{0,24}\))?/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();

  const tokens: HydroHeaderTok[] = [];
  let residual = stripped;
  for (const m of stripped.matchAll(HYDRO_WRAP_METRIC_RE)) {
    const tok = m[0].trim();
    if (/%|percent|log|ln|sqrt|spearman|kendall/i.test(tok)) {
      if (/\bnse\b|nash[- ]?sutcliffe/i.test(tok) || /\b(?:r²|r2|corr|pearson|r\b)/i.test(tok)) {
        return null;
      }
      tokens.push({ kind: "OTHER", raw: tok });
    } else if (/nash[- ]?sutcliffe|\bnse\b/i.test(tok)) {
      tokens.push({ kind: "NSE", raw: tok });
    } else if (/coeff(?:icient)?\.?\s+of\s+det|\b(?:r²|r2|r\^2)\b/i.test(tok)) {
      tokens.push({ kind: "R2", raw: tok });
    } else if (/corr|pearson|\bcc\b|^[rR](?:\s*\(|$)/i.test(tok)) {
      tokens.push({ kind: "R", raw: tok });
    } else {
      tokens.push({ kind: "OTHER", raw: tok });
    }
  }
  residual = stripped.replace(HYDRO_WRAP_METRIC_RE, " ").replace(/[()[\],;:/\-–—.\d%]+/g, " ").trim();
  // Reject if leftover header still has multiple unparsed words (could be prose or unknown extra columns)
  if (residual.split(/\s+/).filter((w) => w.length >= 2).length > 2) {
    return null;
  }
  const hasNse = tokens.some((t) => t.kind === "NSE");
  const hasR = tokens.some((t) => t.kind === "R" || t.kind === "R2");
  if (!hasNse || !hasR || tokens.length < 2 || tokens.length > 14) return null;
  return tokens;
}

type AqHeaderTok = { kind: "NMB" | "NME" | "OTHER"; isPct: boolean; raw: string };

const AQ_WRAP_METRIC_RE =
  /normali[sz]ed\s+mean\s+bias(?:\s*[[(]\s*%?\s*[\])]|\s*%)?|normali[sz]ed\s+mean\s+error(?:\s*[[(]\s*%?\s*[\])]|\s*%)?|mean\s+(?:diff(?:erence)?|bias(?:\s+error)?|error|ratio|absolute\s+error|fractional\s+(?:bias|error)|obs(?:erved)?|sim(?:ulated)?|mod(?:eled|elled)?)(?:\s*\([^)]{0,20}\))?|root\s+mean\s+square(?:d)?\s+error(?:\s*\([^)]{0,20}\))?|corr(?:elation)?\.?\s*(?:coeff(?:icient)?\.?|r\b)(?:\s*\([^)]{0,14}\))?|standard\s+dev(?:iation)?(?:\s*\([^)]{0,20}\))?|\b(?:nmb|nme|mfb|mfe|fb|fe|mb|me|rmse|nrmse|mae|mape|mse|pbias|ioa|fac2|nse|kge|std|sd|slope|intercept|r²|r2|r\^2|obs|sim|mod|n)\b(?:\s*[[(][^)\]]{0,16}[\])]|\s*%)?|\b[rR]\b(?:\s*\([^)]{0,10}\))?/gi;

function parseAqMetricSequence(headerText: string): AqHeaderTok[] | null {
  const joined = headerText
    .replace(/([A-Za-z])-\s*\n\s*([A-Za-z])/g, "$1-$2")
    .replace(/\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!joined || !/\b(?:nmb|nme|normali[sz]ed\s+mean\s+(?:bias|error))\b/i.test(joined)) return null;

  const stripped = joined
    .replace(
      /\b(?:run|species|pollutant|variable|site|station|region|season|period|model|case|scenario|metric|metrics|statistic|statistics|simulation|experiment|layer|height|altitude|month|year|name|id)\b(?:\s*\([^)]{0,20}\))?/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();

  const tokens: AqHeaderTok[] = [];
  for (const m of stripped.matchAll(AQ_WRAP_METRIC_RE)) {
    const tok = m[0].trim();
    const isPct = tok.includes("%");
    if (/normali[sz]ed\s+mean\s+bias|\bnmb\b/i.test(tok)) {
      tokens.push({ kind: "NMB", isPct, raw: tok });
    } else if (/normali[sz]ed\s+mean\s+error|\bnme\b/i.test(tok)) {
      tokens.push({ kind: "NME", isPct, raw: tok });
    } else {
      tokens.push({ kind: "OTHER", isPct, raw: tok });
    }
  }
  const residual = stripped
    .replace(AQ_WRAP_METRIC_RE, " ")
    .replace(/[()[\],;:/\-–—.\d%]+/g, " ")
    .trim();
  if (residual.split(/\s+/).filter((w) => w.length >= 2).length > 3) {
    return null;
  }
  if (!tokens.some((t) => t.kind === "NMB") || tokens.length < 2 || tokens.length > 14) {
    return null;
  }
  return tokens;
}

export function scanEarthHydroNseR2(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!HYDRO_DOC_CUE_RE.test(norm)) return findings;

  const lines = norm.split(/\r?\n/);

  const maybeEmitNseGtR2 = (
    rowLabel: string,
    nse: ParsedNum,
    partner: ParsedNum,
    partnerKind: "R" | "R2",
    excerpt: string,
    phaseHint: string,
  ) => {
    if (nse.isPercent || partner.isPercent) return;
    if (nse.val > 1.005 || nse.val < -50) return;
    if (partnerKind === "R2" && (partner.val < 0 || partner.val > 1.005)) return;
    if (partnerKind === "R" && Math.abs(partner.val) > 1.005) return;

    const r2Exact = partnerKind === "R" ? partner.val * partner.val : partner.val;
    const r2Upper =
      partnerKind === "R"
        ? Math.min(1, Math.abs(partner.val) + partner.halfUlp) ** 2
        : Math.min(1, partner.val + partner.halfUlp);
    const nseLower = nse.val - nse.halfUlp;
    const excess = nseLower - r2Upper;
    if (excess <= 0.02 || nse.val - r2Exact <= 0.02) return;

    const labelStr = [rowLabel, phaseHint].filter(Boolean).join(" — ");
    const key = `hydro-nse-r2:${labelStr.toLowerCase()}:${nse.raw}:${partnerKind}:${partner.raw}`;
    if (seen.has(key)) return;
    seen.add(key);

    const partnerDesc =
      partnerKind === "R"
        ? `r = ${partner.raw} (r² = ${formatNum(r2Exact)})`
        : `R² = ${partner.raw}`;
    findings.push({
      id: `earth-hydro-nse-r2-${findings.length + 1}`,
      detector: "earth_hydro_nse_r2_bound",
      label: `Hydrology Nash–Sutcliffe Efficiency exceeds r² bound${labelStr ? ` (${labelStr})` : ""}`,
      severity: excess > 0.08 ? "CRITICAL" : "HIGH",
      excerpt: excerpt.replace(/\s+/g, " ").trim().slice(0, 180),
      reported: `${labelStr ? `${labelStr}: ` : ""}NSE = ${nse.raw}, ${partnerDesc}`,
      computed: `Exact Murphy (1988) / Gupta et al. (2009) identity requires NSE ≤ r² = ${formatNum(r2Exact)}`,
      explanation: `For any paired observed and simulated series, NSE = r² − (α − r)² − β_n² ≤ r² identically. Reported NSE = ${nse.raw} strictly exceeds ${partnerDesc} by ${formatNum(nse.val - r2Exact)} (outside rounding bounds).`,
      assumption:
        "Applies when NSE and Pearson r / R² are computed on the same untransformed observed/simulated series (not log-NSE or Spearman rank correlation).",
    });
  };

  // 1. Delimited tables (\t or |)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const delim: "\t" | "|" | null = line.includes("\t") ? "\t" : line.includes("|") ? "|" : null;
    if (!delim) continue;
    if (!/\bnse\b|nash[- ]?sutcliffe/i.test(line)) continue;

    const hdr = splitDelimitedRow(line, delim);
    if (hdr.length < 3) continue;
    const prevHdr = i > 0 && (lines[i - 1] ?? "").includes(delim) ? splitDelimitedRow(lines[i - 1] ?? "", delim) : [];
    const mergedHdr = hdr.map((h, c) => (prevHdr[c] && !parseCellNum(prevHdr[c] ?? "") ? `${prevHdr[c]} ${h}`.trim() : h));

    const nseCols: number[] = [];
    const r2Cols: number[] = [];
    const rCols: number[] = [];
    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      const mh = mergedHdr[c] ?? h;
      if (isHydroNseHeader(h) || isHydroNseHeader(mh)) nseCols.push(c);
      else if (isHydroR2Header(h) || isHydroR2Header(mh)) r2Cols.push(c);
      else if (isHydroRHeader(h) || isHydroRHeader(mh)) rCols.push(c);
    }
    const partnerKind: "R2" | "R" | null =
      nseCols.length > 0 && nseCols.length === r2Cols.length
        ? "R2"
        : nseCols.length > 0 && nseCols.length === rCols.length
          ? "R"
          : null;
    if (!partnerKind) continue;
    const partnerCols = partnerKind === "R2" ? r2Cols : rCols;

    const blkCtx = lines.slice(Math.max(0, i - 6), Math.min(lines.length, i + 4)).join(" ");
    if (HYDRO_BLOCK_CTX_RE.test(blkCtx)) continue;

    const dataRows: Array<{ label: string; cells: string[]; raw: string }> = [];
    for (let r = i + 1; r < Math.min(lines.length, i + 50); r++) {
      const rl = lines[r] ?? "";
      if (!rl.trim() || !rl.includes(delim)) break;
      if (/^\s*\|?\s*[-:]+\s*\|/.test(rl)) continue;
      const cells = splitDelimitedRow(rl, delim);
      if (cells.length !== hdr.length) continue;
      const label = (cells[0] ?? "").trim();
      dataRows.push({ label, cells, raw: rl });
    }
    if (dataRows.length === 0) continue;

    // Validate column ranges across all rows to prevent shifted-column FPs
    let colInvalid = false;
    for (const row of dataRows) {
      if (SUMMARY_ROW_RE.test(row.label)) continue;
      for (const nc of nseCols) {
        const nv = parseCellNum(row.cells[nc] ?? "");
        if (nv && (nv.isPercent || nv.val > 1.05)) colInvalid = true;
      }
      for (const pc of partnerCols) {
        const pv = parseCellNum(row.cells[pc] ?? "");
        if (
          pv &&
          (pv.isPercent ||
            Math.abs(pv.val) > 1.05 ||
            (partnerKind === "R2" && pv.val < -0.01))
        ) {
          colInvalid = true;
        }
      }
      if (colInvalid) break;
    }
    if (colInvalid) continue;

    for (const row of dataRows) {
      if (SUMMARY_ROW_RE.test(row.label)) continue;
      for (let k = 0; k < nseCols.length; k++) {
        const nc = nseCols[k];
        const pc = partnerCols[k];
        if (nc === undefined || pc === undefined || Math.abs(nc - pc) > 5) continue;
        const pN = extractPhaseTag(mergedHdr[nc] ?? "");
        const pP = extractPhaseTag(mergedHdr[pc] ?? "");
        if (pN && pP && pN !== pP) continue;
        const nv = parseCellNum(row.cells[nc] ?? "");
        const pv = parseCellNum(row.cells[pc] ?? "");
        if (!nv || !pv) continue;
        maybeEmitNseGtR2(row.label, nv, pv, partnerKind, row.raw, pN || (nseCols.length > 1 ? `col ${k + 1}` : ""));
      }
    }
  }

  // 2. Space-separated PDF-extracted tables with single-line or wrapped multi-line headers
  for (let i = 0; i < lines.length; i++) {
    const firstRow = extractTrailingNumbers(lines[i] ?? "");
    if (!firstRow) continue;
    const prevRow = i > 0 ? extractTrailingNumbers(lines[i - 1] ?? "") : null;
    if (prevRow && prevRow.nums.length === firstRow.nums.length) continue;

    const kCols = firstRow.nums.length;
    if (kCols < 2 || kCols > 14) continue;

    // Collect consecutive rows of matching width
    const rows: Array<{ label: string; nums: ParsedNum[]; raw: string }> = [
      { ...firstRow, raw: lines[i] ?? "" },
    ];
    for (let r = i + 1; r < Math.min(lines.length, i + 45); r++) {
      const parsed = extractTrailingNumbers(lines[r] ?? "");
      if (!parsed || parsed.nums.length !== kCols) break;
      rows.push({ ...parsed, raw: lines[r] ?? "" });
    }
    if (rows.length < 2) continue;

    // Look backward up to 22 lines for header block
    const headerLines: string[] = [];
    let caption = "";
    for (let h = i - 1; h >= Math.max(0, i - 24); h--) {
      const hl = (lines[h] ?? "").trim();
      if (!hl) {
        if (headerLines.length > 0) break;
        continue;
      }
      if (/^table\s+[\d.a-z]+/i.test(hl)) {
        caption = hl;
        break;
      }
      // Stop at full prose sentences
      if (hl.length > 90 && /[.?!]\s+[A-Z]/.test(hl)) break;
      headerLines.unshift(hl);
    }
    if (headerLines.length === 0) continue;

    const rawHdrJoined = headerLines
      .join("\n")
      .replace(/([A-Za-z])-\s*\n\s*([A-Za-z])/g, "$1-$2");
    if (!/\bnse\b|nash[- ]?sutcliffe/i.test(rawHdrJoined)) continue;
    if (HYDRO_BLOCK_CTX_RE.test(`${caption} ${rawHdrJoined}`)) continue;

    let seq: HydroHeaderTok[] | null = null;
    let usedHdrBlock = "";
    for (let s = 0; s < headerLines.length; s++) {
      const candidateBlock = headerLines.slice(s).join("\n");
      const parsedSeq = parseHydroMetricSequence(candidateBlock);
      if (parsedSeq && parsedSeq.length === kCols) {
        seq = parsedSeq;
        usedHdrBlock = candidateBlock;
        break;
      }
    }
    if (!seq) continue;
    const rawHdrBlock = usedHdrBlock;

    const nseCols: number[] = [];
    const r2Cols: number[] = [];
    const rCols: number[] = [];
    seq.forEach((tok, idx) => {
      if (tok.kind === "NSE") nseCols.push(idx);
      else if (tok.kind === "R2") r2Cols.push(idx);
      else if (tok.kind === "R") rCols.push(idx);
    });
    const partnerKind: "R2" | "R" | null =
      nseCols.length > 0 && nseCols.length === r2Cols.length
        ? "R2"
        : nseCols.length > 0 && nseCols.length === rCols.length
          ? "R"
          : null;
    if (!partnerKind) continue;
    const partnerCols = partnerKind === "R2" ? r2Cols : rCols;

    // Strict alignment check across all rows
    let colInvalid = false;
    for (const row of rows) {
      if (SUMMARY_ROW_RE.test(row.label)) continue;
      for (const nc of nseCols) {
        const nv = row.nums[nc];
        if (!nv || nv.isPercent || nv.val > 1.05) colInvalid = true;
      }
      for (const pc of partnerCols) {
        const pv = row.nums[pc];
        if (
          !pv ||
          pv.isPercent ||
          Math.abs(pv.val) > 1.05 ||
          (partnerKind === "R2" && pv.val < -0.01)
        ) {
          colInvalid = true;
        }
      }
      if (colInvalid) break;
    }
    if (colInvalid) continue;

    for (const row of rows) {
      if (SUMMARY_ROW_RE.test(row.label)) continue;
      for (let k = 0; k < nseCols.length; k++) {
        const nc = nseCols[k];
        const pc = partnerCols[k];
        if (nc === undefined || pc === undefined || Math.abs(nc - pc) > 5) continue;
        const nv = row.nums[nc];
        const pv = row.nums[pc];
        if (!nv || !pv) continue;
        const phaseHint =
          nseCols.length === 2 && /calibrat/i.test(rawHdrBlock) && /validat/i.test(rawHdrBlock)
            ? k === 0
              ? "Calibration"
              : "Validation"
            : nseCols.length > 1
              ? `period ${k + 1}`
              : "";
        maybeEmitNseGtR2(row.label, nv, pv, partnerKind, row.raw, phaseHint);
      }
    }
  }

  return findings;
}

export function scanEarthAirQualityNmbNme(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/\b(?:nmb|nme|normali[sz]ed\s+mean\s+(?:bias|error))\b/i.test(norm)) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);

  const emitNmbBelowNeg100 = (
    rowLabel: string,
    nmb: ParsedNum,
    isPctScale: boolean,
    excerpt: string,
    ctxText: string,
  ) => {
    if (!isPctScale && !nmb.isPercent) return;
    if (!AQ_NONNEG_CTX_RE.test(ctxText)) return;
    if (SIGNED_VAR_RE.test(`${rowLabel} ${excerpt}`)) return;
    if (SUMMARY_ROW_RE.test(rowLabel)) return;
    if (nmb.val + nmb.halfUlp >= -100.5) return;

    const key = `aq-nmb-lt-neg100:${rowLabel.toLowerCase()}:${nmb.raw}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({
      id: `earth-aq-nmb-bound-${findings.length + 1}`,
      detector: "earth_air_quality_nmb_nme",
      label: `Impossible air-quality NMB < −100%${rowLabel ? ` (${rowLabel})` : ""}`,
      severity: "CRITICAL",
      excerpt: excerpt.replace(/\s+/g, " ").trim().slice(0, 180),
      reported: `${rowLabel ? `${rowLabel}: ` : ""}NMB = ${nmb.raw}%`,
      computed: "NMB = [Σ(M − O) / ΣO] × 100% ≥ −100% strictly for non-negative concentrations",
      explanation: `For non-negative pollutant concentrations (M_i ≥ 0, O_i ≥ 0 with ΣO_i > 0), Normalized Mean Bias NMB = (ΣM_i / ΣO_i − 1) × 100% has a strict mathematical lower bound of −100% (attained only when M_i ≡ 0). Reported NMB = ${nmb.raw}% is mathematically impossible.`,
      assumption:
        "Applies to non-negative atmospheric/air-quality concentrations (e.g., O₃, NO₂, PM₂.₅, CO, SO₂, AOD) rather than signed quantities such as temperature (°C) or anomalies.",
    });
  };

  const emitAbsNmbGtNme = (
    rowLabel: string,
    nmb: ParsedNum,
    nme: ParsedNum,
    isPctScale: boolean,
    excerpt: string,
  ) => {
    if (SUMMARY_ROW_RE.test(rowLabel)) return;
    if (SIGNED_VAR_RE.test(`${rowLabel} ${excerpt}`)) return;
    if (nme.val < 0) return;
    if (nmb.isPercent !== nme.isPercent && !isPctScale) return;
    const pct = isPctScale || nmb.isPercent || nme.isPercent;
    const tol = pct ? 0.5 : 0.005;
    const excess = Math.abs(nmb.val) - nmb.halfUlp - (nme.val + nme.halfUlp);
    if (excess <= tol) return;

    const key = `aq-abs-nmb-gt-nme:${rowLabel.toLowerCase()}:${nmb.raw}:${nme.raw}`;
    if (seen.has(key)) return;
    seen.add(key);
    const unit = pct ? "%" : "";
    findings.push({
      id: `earth-aq-nmb-nme-${findings.length + 1}`,
      detector: "earth_air_quality_nmb_nme",
      label: `Triangle inequality violated: |NMB| > NME${rowLabel ? ` (${rowLabel})` : ""}`,
      severity: "CRITICAL",
      excerpt: excerpt.replace(/\s+/g, " ").trim().slice(0, 180),
      reported: `${rowLabel ? `${rowLabel}: ` : ""}NMB = ${nmb.raw}${unit}, NME = ${nme.raw}${unit}`,
      computed: `|NMB| = ${formatNum(Math.abs(nmb.val))}${unit} must satisfy |NMB| ≤ NME = ${nme.raw}${unit}`,
      explanation: `By the triangle inequality, |Σ(M_i − O_i)| ≤ Σ|M_i − O_i|, so |NMB| ≤ NME holds identically whenever ΣO_i > 0. Reported |NMB| = ${formatNum(Math.abs(nmb.val))}${unit} exceeds NME = ${nme.raw}${unit} by ${formatNum(Math.abs(nmb.val) - nme.val)}${unit}.`,
      assumption:
        "Applies when NMB and NME are evaluated on the same paired series in identical scale (% or fractional) with ΣO_i > 0.",
    });
  };

  // 1. Delimited tables (\t or |)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const delim: "\t" | "|" | null = line.includes("\t") ? "\t" : line.includes("|") ? "|" : null;
    if (!delim) continue;
    if (!/\b(?:nmb|normali[sz]ed\s+mean\s+bias)\b/i.test(line)) continue;

    const hdr = splitDelimitedRow(line, delim);
    if (hdr.length < 2) continue;
    const prevHdr = i > 0 && (lines[i - 1] ?? "").includes(delim) ? splitDelimitedRow(lines[i - 1] ?? "", delim) : [];
    const mergedHdr = hdr.map((h, c) => (prevHdr[c] && !parseCellNum(prevHdr[c] ?? "") ? `${prevHdr[c]} ${h}`.trim() : h));

    const nmbCols: Array<{ col: number; isPct: boolean }> = [];
    const nmeCols: Array<{ col: number; isPct: boolean }> = [];
    for (let c = 0; c < hdr.length; c++) {
      const nmbP = parseNmbHeader(hdr[c] ?? "") ?? parseNmbHeader(mergedHdr[c] ?? "");
      if (nmbP) nmbCols.push({ col: c, isPct: nmbP.isPct });
      const nmeP = parseNmeHeader(hdr[c] ?? "") ?? parseNmeHeader(mergedHdr[c] ?? "");
      if (nmeP) nmeCols.push({ col: c, isPct: nmeP.isPct });
    }
    if (nmbCols.length === 0) continue;

    const blkCtx = lines.slice(Math.max(0, i - 10), Math.min(lines.length, i + 25)).join(" ");
    const dataRows: Array<{ label: string; cells: string[]; raw: string }> = [];
    for (let r = i + 1; r < Math.min(lines.length, i + 50); r++) {
      const rl = lines[r] ?? "";
      if (!rl.trim() || !rl.includes(delim)) break;
      if (/^\s*\|?\s*[-:]+\s*\|/.test(rl)) continue;
      const cells = splitDelimitedRow(rl, delim);
      if (cells.length !== hdr.length) continue;
      dataRows.push({ label: (cells[0] ?? "").trim(), cells, raw: rl });
    }
    if (dataRows.length === 0) continue;

    // Validate NME non-negativity across rows if NME column present
    let invalidNme = false;
    for (const row of dataRows) {
      if (SUMMARY_ROW_RE.test(row.label)) continue;
      for (const ec of nmeCols) {
        const ev = parseCellNum(row.cells[ec.col] ?? "");
        if (ev && ev.val < -0.01) invalidNme = true;
      }
    }
    if (invalidNme) continue;

    for (const row of dataRows) {
      if (SUMMARY_ROW_RE.test(row.label)) continue;
      for (let k = 0; k < nmbCols.length; k++) {
        const bc = nmbCols[k];
        if (!bc) continue;
        const bv = parseCellNum(row.cells[bc.col] ?? "");
        if (!bv) continue;
        emitNmbBelowNeg100(row.label, bv, bc.isPct, row.raw, blkCtx);
        if (nmeCols.length === nmbCols.length) {
          const ec = nmeCols[k];
          if (ec && Math.abs(ec.col - bc.col) <= 4) {
            const ev = parseCellNum(row.cells[ec.col] ?? "");
            if (ev) {
              const isPct = bc.isPct || ec.isPct || bv.isPercent || ev.isPercent;
              if (bc.isPct === ec.isPct || bv.isPercent === ev.isPercent) {
                emitAbsNmbGtNme(row.label, bv, ev, isPct, row.raw);
              }
            }
          }
        }
      }
    }
  }

  // 2. Space-separated PDF-extracted tables (single-line or wrapped multi-line headers)
  for (let i = 0; i < lines.length; i++) {
    const firstRow = extractTrailingNumbers(lines[i] ?? "");
    if (!firstRow) continue;
    const prevRow = i > 0 ? extractTrailingNumbers(lines[i - 1] ?? "") : null;
    if (prevRow && prevRow.nums.length === firstRow.nums.length) continue;

    const kCols = firstRow.nums.length;
    if (kCols < 2 || kCols > 14) continue;

    // Look backward up to 24 lines for header block
    const headerLines: string[] = [];
    let caption = "";
    for (let h = i - 1; h >= Math.max(0, i - 26); h--) {
      const hl = (lines[h] ?? "").trim();
      if (!hl) {
        if (headerLines.length > 0) break;
        continue;
      }
      if (/^table\s+[\d.a-z]+/i.test(hl)) {
        caption = hl;
        break;
      }
      if (hl.length > 90 && /[.?!]\s+[A-Z]/.test(hl)) break;
      headerLines.unshift(hl);
    }
    if (headerLines.length === 0) continue;

    const rawHdrJoined = headerLines
      .join("\n")
      .replace(/([A-Za-z])-\s*\n\s*([A-Za-z])/g, "$1-$2");
    if (!/\b(?:nmb|normali[sz]ed\s+mean\s+bias)\b/i.test(rawHdrJoined)) continue;
    let seq: AqHeaderTok[] | null = null;
    let usedHdrBlock = "";
    for (let s = 0; s < headerLines.length; s++) {
      const candidateBlock = headerLines.slice(s).join("\n");
      const parsedSeq = parseAqMetricSequence(candidateBlock);
      if (parsedSeq && parsedSeq.length === kCols) {
        seq = parsedSeq;
        usedHdrBlock = candidateBlock;
        break;
      }
    }
    if (!seq) continue;
    const rawHdrBlock = usedHdrBlock;

    const nmbCols: Array<{ col: number; isPct: boolean }> = [];
    const nmeCols: Array<{ col: number; isPct: boolean }> = [];
    seq.forEach((tok, idx) => {
      if (tok.kind === "NMB") nmbCols.push({ col: idx, isPct: tok.isPct });
      else if (tok.kind === "NME") nmeCols.push({ col: idx, isPct: tok.isPct });
    });
    if (nmbCols.length === 0) continue;

    // Scan rows below header (allowing brief wrapped continuation lines or page numbers inside table)
    const fullRows: Array<{ label: string; nums: ParsedNum[]; raw: string }> = [];
    const partialRows: Array<{ label: string; nums: ParsedNum[]; raw: string }> = [];
    let nonDataStreak = 0;
    for (let r = i; r < Math.min(lines.length, i + 60); r++) {
      const rl = lines[r] ?? "";
      const trimmed = rl.trim();
      if (!trimmed) {
        nonDataStreak++;
        if (nonDataStreak >= 3) break;
        continue;
      }
      if (/^(?:table|figure)\s+\d/i.test(trimmed)) break;
      if (trimmed.length > 95 && /[.?!]\s+[A-Z]/.test(trimmed)) break;

      const parsed = extractTrailingNumbers(rl);
      if (parsed && parsed.nums.length === kCols) {
        fullRows.push({ ...parsed, raw: rl });
        nonDataStreak = 0;
      } else if (parsed && parsed.nums.length >= 2 && parsed.nums.length < kCols) {
        partialRows.push({ ...parsed, raw: rl });
        nonDataStreak = 0;
      } else {
        // Allow short wrapped fragments (e.g. wrapped digits or page numbers inside a PDF table)
        if (trimmed.length <= 40) {
          nonDataStreak++;
          if (nonDataStreak >= 4) break;
        } else {
          break;
        }
      }
    }
    if (fullRows.length < 2) continue;

    // Validate NME non-negativity across all full-width rows
    let invalidNme = false;
    for (const row of fullRows) {
      if (SUMMARY_ROW_RE.test(row.label)) continue;
      for (const ec of nmeCols) {
        const ev = row.nums[ec.col];
        if (!ev || ev.val < -0.01) invalidNme = true;
      }
    }
    if (invalidNme) continue;

    const blkCtx = `${caption} ${rawHdrBlock} ${fullRows.map((r) => r.label).join(" ")} ${lines.slice(Math.max(0, i - 15), Math.min(lines.length, i + 30)).join(" ")}`;

    for (const row of fullRows) {
      if (SUMMARY_ROW_RE.test(row.label)) continue;
      for (let k = 0; k < nmbCols.length; k++) {
        const bc = nmbCols[k];
        if (!bc) continue;
        const bv = row.nums[bc.col];
        if (!bv) continue;
        emitNmbBelowNeg100(row.label, bv, bc.isPct, row.raw, blkCtx);
        if (nmeCols.length === nmbCols.length) {
          const ec = nmeCols[k];
          if (ec && Math.abs(ec.col - bc.col) <= 4) {
            const ev = row.nums[ec.col];
            if (ev && (bc.isPct === ec.isPct || bv.isPercent === ev.isPercent)) {
              const isPct = bc.isPct || ec.isPct || bv.isPercent || ev.isPercent;
              emitAbsNmbGtNme(row.label, bv, ev, isPct, row.raw);
            }
          }
        }
      }
    }

    // Also inspect left-aligned wrapped rows whose prefix reaches nmbCol (e.g., cell wrapped mid-number)
    for (const row of partialRows) {
      if (SUMMARY_ROW_RE.test(row.label)) continue;
      for (let k = 0; k < nmbCols.length; k++) {
        const bc = nmbCols[k];
        if (!bc || row.nums.length <= bc.col) continue;
        const bv = row.nums[bc.col];
        if (!bv) continue;
        emitNmbBelowNeg100(row.label, bv, bc.isPct, row.raw, blkCtx);
        if (nmeCols.length === nmbCols.length) {
          const ec = nmeCols[k];
          if (ec && Math.abs(ec.col - bc.col) <= 4 && row.nums.length > ec.col) {
            const ev = row.nums[ec.col];
            if (ev && (bc.isPct === ec.isPct || bv.isPercent === ev.isPercent)) {
              const isPct = bc.isPct || ec.isPct || bv.isPercent || ev.isPercent;
              emitAbsNmbGtNme(row.label, bv, ev, isPct, row.raw);
            }
          }
        }
      }
    }
  }

  // 3. Inline prose NMB < -100% and |NMB| > NME
  const inlineNmbRe =
    /(?<![A-Za-z0-9_Δ∆δ])(?:NMB|normalized\s+mean\s+bias|normalised\s+mean\s+bias)\s*(?:=|:|of|was)\s*(-\d{3,5}(?:\.\d+)?)\s*%/gi;
  for (const m of norm.matchAll(inlineNmbRe)) {
    const rawNum = m[1];
    if (!rawNum) continue;
    const parsed = parseCellNum(`${rawNum}%`);
    if (!parsed) continue;
    const idx = m.index ?? 0;
    const pre = norm.slice(Math.max(0, idx - 40), idx);
    if (/(?:change|diff(?:erence)?|delta|[Δ∆δ]|from\s+-?\d)\s*$/i.test(pre)) continue;
    const ctx = norm.slice(Math.max(0, idx - 400), Math.min(norm.length, idx + 400));
    const snippet = norm.slice(Math.max(0, idx - 60), Math.min(norm.length, idx + m[0].length + 60));
    emitNmbBelowNeg100("", parsed, true, snippet, ctx);
  }

  const inlinePairRe =
    /(?<![A-Za-z0-9_Δ∆δ])NMB\s*(?:=|:|of)\s*([+-]?\d+(?:\.\d+)?)\s*%([^.\n?!]{0,55}?)(?<![A-Za-z0-9_Δ∆δ])NME\s*(?:=|:|of)\s*(\d+(?:\.\d+)?)\s*%/gi;
  for (const m of norm.matchAll(inlinePairRe)) {
    const nmbRaw = m[1];
    const between = m[2] ?? "";
    const nmeRaw = m[3];
    if (!nmbRaw || !nmeRaw) continue;
    if (/\b(?:vs\.?|versus|whereas|while|compared|ranged|ranging|to|from)\b/i.test(between)) continue;
    const nmb = parseCellNum(`${nmbRaw}%`);
    const nme = parseCellNum(`${nmeRaw}%`);
    if (!nmb || !nme) continue;
    const idx = m.index ?? 0;
    const snippet = norm.slice(Math.max(0, idx - 60), Math.min(norm.length, idx + m[0].length + 60));
    emitAbsNmbGtNme("", nmb, nme, true, snippet);
  }

  return findings;
}

export function scanEarthBounds(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 15) return [];
  return [...scanEarthHydroNseR2(text), ...scanEarthAirQualityNmbNme(text)];
}
