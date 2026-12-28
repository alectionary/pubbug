import type { AdvancedFinding } from "./advanced";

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

function parseIntStrict(raw: string): number | null {
  const trimmed = raw
    .trim()
    .replace(/(?<=\d),(?=\d{3}(?:\b|$))/g, "");
  if (!/^\d{1,6}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) ? n : null;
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
  const end = Math.min(text.length, idx + len + 100);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function normalizeNodeKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[_\s–—-]+/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function extractNodeKeys(label: string): string[] {
  const keys = new Set<string>();
  const trimmed = label.trim();
  const full = normalizeNodeKey(trimmed);
  if (full.length >= 2) keys.add(full);
  const parenM = trimmed.match(/\(([^()]{1,20})\)/);
  if (parenM?.[1]) {
    const pk = normalizeNodeKey(parenM[1]);
    if (pk.length >= 2) keys.add(pk);
  }
  const colonM = trimmed.match(/^([A-Za-z0-9._-]{2,16})\s*[:–—-]/);
  if (colonM?.[1]) {
    const ck = normalizeNodeKey(colonM[1]);
    if (ck.length >= 2) keys.add(ck);
  }
  return [...keys];
}

function isDirectedContext(ctx: string): boolean {
  return /\b(?:directed|DAG|directed\s+acyclic|CLPN|cross-?lagged\s+panel|temporal\s+network|VAR\b|mlVAR|GVAR|vector\s+autoregress|Granger|in-?strength|out-?strength|in-?expected|out-?expected|asymmetric|bayesian\s+network|bnlearn|autoregressive\s+edges?|self-?loops?)\b/i.test(
    ctx,
  );
}

function isRestrictedEdgeContext(ctx: string): boolean {
  return /\b(?:bipartite|inter-?community|between-?community|cross-?community|cross-?domain|bridge\s+edges?|two-?mode|multiplex|multi-?layer|ego\s+network|sub-?network|within-?community|co-?occurrence)\b|\(\s*\d{1,3}\s*[×x]\s*\d{1,3}\s*\)/i.test(
    ctx,
  );
}

export function computeMaxUndirectedEdges(nodes: number): number {
  if (!Number.isInteger(nodes) || nodes < 2) return Number.NaN;
  return (nodes * (nodes - 1)) / 2;
}

export function computeMaxDirectedEdges(nodes: number): number {
  if (!Number.isInteger(nodes) || nodes < 2) return Number.NaN;
  return nodes * (nodes - 1);
}

export function computeNetworkDensity(edges: number, maxEdges: number): number {
  if (!Number.isFinite(edges) || !Number.isFinite(maxEdges) || maxEdges <= 0 || edges < 0) {
    return Number.NaN;
  }
  return edges / maxEdges;
}

export function computeNodeStrengthFromRow(weights: number[], selfIndex: number): number {
  let sum = 0;
  for (let j = 0; j < weights.length; j++) {
    if (j === selfIndex) continue;
    const w = weights[j];
    if (w !== undefined && Number.isFinite(w)) sum += Math.abs(w);
  }
  return sum;
}

export function computeNodeEiFromRow(weights: number[], selfIndex: number): number {
  let sum = 0;
  for (let j = 0; j < weights.length; j++) {
    if (j === selfIndex) continue;
    const w = weights[j];
    if (w !== undefined && Number.isFinite(w)) sum += w;
  }
  return sum;
}

function isTriangularNumber(n: number): boolean {
  if (!Number.isInteger(n) || n < 3) return false;
  const disc = 1 + 8 * n;
  const root = Math.round(Math.sqrt(disc));
  return root * root === disc && (root + 1) % 2 === 0;
}

function isStandardizedOrDiffHeader(h: string): boolean {
  return /\b(?:z-?score|z\b|std\b|standardi[sz]ed|normali[sz]ed|scaled|relative|rank|diff(?:erence)?|change|invariance|p-?value|nct|se\b|ci\b|cs\b|stability|boot|mean\s+diff|two-?step|2-?step|ei\s*2|bei\s*2)\b|^[Δ∆△]|^C_|^\(z\)/i.test(
    h,
  );
}

function isStandardizedContext(ctx: string): boolean {
  return /\b(?:z-?score[ds]?|z-?standardi[sz]ed|standardi[sz]ed\s+(?:centrality|strength|bridge|expected\s+influence|values?|estimates?|scores?|indices)|normali[sz]ed\s+(?:centrality|strength|bridge)|centrality\s+(?:values?|indices|estimates?)\s+(?:are|were)\s+(?:reported\s+as\s+)?(?:z-?scores?|standardi[sz]ed)|relative\s+(?:centrality|strength)|difference\s+in\s+(?:node\s+)?centrality|between-?group\s+differences?\s+in\s+node\s+centrality|centrality\s+invariance\s+test)\b/i.test(
    ctx,
  );
}

function pearsonR(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 3 || ys.length !== n) return Number.NaN;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i] ?? 0;
    my += ys[i] ?? 0;
  }
  mx /= n;
  my /= n;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = (xs[i] ?? 0) - mx;
    const dy = (ys[i] ?? 0) - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  if (dx2 <= 1e-12 || dy2 <= 1e-12) return Number.NaN;
  return num / Math.sqrt(dx2 * dy2);
}

function meanAndSd(xs: number[]): { mean: number; sd: number } {
  if (xs.length === 0) return { mean: Number.NaN, sd: Number.NaN };
  let sum = 0;
  for (const x of xs) sum += x;
  const mean = sum / xs.length;
  let v = 0;
  for (const x of xs) v += (x - mean) * (x - mean);
  const sd = xs.length > 1 ? Math.sqrt(v / (xs.length - 1)) : 0;
  return { mean, sd };
}

export function scanNetworkDensity(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:EBICglasso|bootnet|qgraph|network\s+analysis|Gaussian\s+graphical\s+model|symptom\s+network|partial\s+correlation\s+network|non-?zero\s+edges?|possible\s+edges?|network\s+density)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 3) continue;

    const nodesCol = hdr.findIndex((h) =>
      /^(?:number\s+of\s+)?(?:nodes?|vertices|items|variables)(?:\s*\([pkvn]\))?$/i.test(h),
    );
    const edgesCol = hdr.findIndex((h) =>
      /^(?:number\s+of\s+)?(?:non-?zero\s+)?(?:edges?|links?|connections?)(?:\s*\([em]\))?$/i.test(
        h,
      ),
    );
    const maxEdgesCol = hdr.findIndex((h) =>
      /^(?:possible|potential|max(?:imum)?|total\s+possible)\s+edges?$/i.test(h),
    );
    const densityCol = hdr.findIndex((h) =>
      /^(?:network\s+|edge\s+|graph\s+)?density(?:\s*\(%\))?$/i.test(h),
    );
    const posCol = hdr.findIndex((h) =>
      /^(?:number\s+of\s+)?positive(?:\s+non-?zero)?\s+edges?(?:\s*,?\s*n)?$/i.test(h),
    );
    const negCol = hdr.findIndex((h) =>
      /^(?:number\s+of\s+)?negative(?:\s+non-?zero)?\s+edges?(?:\s*,?\s*n)?$/i.test(h),
    );

    if (
      edgesCol !== -1 &&
      (nodesCol !== -1 || maxEdgesCol !== -1 || densityCol !== -1 || (posCol !== -1 && negCol !== -1))
    ) {
      const ctx = lines.slice(Math.max(0, i - 4), Math.min(lines.length, i + 4)).join(" ");
      if (/\b(?:multi[- ]?edge|parallel\s+edges?|multigraph|self[- ]?loops?)\b/i.test(ctx)) {
        continue;
      }
      const directed = isDirectedContext(ctx);
      const restricted = isRestrictedEdgeContext(ctx);
      const densityHeaderPct = densityCol !== -1 && /%/.test(hdr[densityCol] ?? "");

      for (let r = i + 1; r < Math.min(lines.length, i + 45); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
        if (cells.length < 2) continue;
        if (/^note\s*[:.]/i.test(cells[0] ?? "")) continue;

        const rowLabel = cells[0] || `Row ${r - i}`;
        const pVal = nodesCol !== -1 ? parseIntStrict(cells[nodesCol] ?? "") : null;
        const eVal = parseIntStrict(cells[edgesCol] ?? "");
        const maxVal = maxEdgesCol !== -1 ? parseIntStrict(cells[maxEdgesCol] ?? "") : null;
        const dVal = densityCol !== -1 ? parseLeadingNum(cells[densityCol] ?? "") : null;
        const posVal = posCol !== -1 ? parseIntStrict(cells[posCol] ?? "") : null;
        const negVal = negCol !== -1 ? parseIntStrict(cells[negCol] ?? "") : null;

        if (eVal === null) continue;

        let eMax: number | null = maxVal;
        if (pVal !== null && pVal >= 3 && pVal <= 500 && !restricted) {
          const undirMax = computeMaxUndirectedEdges(pVal);
          const dirMax = computeMaxDirectedEdges(pVal);
          if (maxVal !== null) {
            const ok = directed
              ? maxVal === dirMax || maxVal === pVal * pVal || maxVal === undirMax
              : maxVal === undirMax;
            if (!ok) {
              pushFinding(`col-emax:${rowLabel}:${pVal}:${maxVal}`, {
                id: `psych-net-density-col-emax-${findings.length + 1}`,
                detector: "psych_network_density",
                label: `Possible edge count contradicts node count (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: rl.slice(0, 220),
                reported: `p = ${pVal} nodes, E_max = ${maxVal}`,
                computed: directed
                  ? `Directed E_max = p(p−1) = ${dirMax} (or p² = ${pVal * pVal})`
                  : `Undirected E_max = p(p−1)/2 = ${undirMax}`,
                explanation: `A simple ${directed ? "directed" : "undirected"} network with ${pVal} nodes has ${directed ? dirMax : undirMax} possible edges, not ${maxVal}.`,
                assumption: "Simple network without duplicate multi-edges.",
              });
            }
          } else if (!directed) {
            eMax = undirMax;
          }
        }

        if (eMax !== null && eVal > eMax && !restricted) {
          const allowedMax = directed && pVal !== null ? pVal * pVal : eMax;
          if (eVal > allowedMax) {
            pushFinding(`col-ebound:${rowLabel}:${eVal}:${allowedMax}`, {
              id: `psych-net-density-col-ebound-${findings.length + 1}`,
              detector: "psych_network_density",
              label: `Nonzero edge count exceeds maximum possible edges (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: rl.slice(0, 220),
              reported: `E = ${eVal} nonzero edges, E_max = ${allowedMax}`,
              computed: `E ≤ ${allowedMax}`,
              explanation: `Reported nonzero edge count (${eVal}) exceeds the maximum possible edge count (${allowedMax}).`,
              assumption: "Simple graph edge count upper bound.",
            });
          }
        }

        if (posVal !== null && negVal !== null && posVal + negVal !== eVal) {
          pushFinding(`col-posneg:${rowLabel}:${eVal}:${posVal}:${negVal}`, {
            id: `psych-net-density-col-posneg-${findings.length + 1}`,
            detector: "psych_network_density",
            label: `Positive + negative edges do not sum to total nonzero edges (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: rl.slice(0, 220),
            reported: `E = ${eVal}, E+ = ${posVal}, E− = ${negVal}`,
            computed: `E+ + E− = ${posVal + negVal} ≠ ${eVal}`,
            explanation: `Every nonzero edge weight is strictly positive or negative, so E+ + E− must equal E (${eVal}), not ${posVal + negVal}.`,
            assumption: "All nonzero edges partitioned into positive and negative counts.",
          });
        }

        if (dVal && eMax !== null && eMax > 0 && eVal <= eMax && !restricted) {
          const isPct = dVal.isPercent || densityHeaderPct || (dVal.val > 1.0001 && dVal.val <= 100);
          const repProp = isPct ? dVal.val / 100 : dVal.val;
          const repHalfUlp = isPct ? dVal.halfUlp / 100 : dVal.halfUlp;
          if (repProp > 1.001 || repProp < -0.001) {
            pushFinding(`col-dbound:${rowLabel}:${dVal.raw}`, {
              id: `psych-net-density-col-dbound-${findings.length + 1}`,
              detector: "psych_network_density",
              label: `Network density outside [0, 1] (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: rl.slice(0, 220),
              reported: `Density = ${dVal.raw}${dVal.isPercent ? "%" : ""}`,
              computed: "Density ∈ [0, 1]",
              explanation: `Network density is the proportion E / E_max and cannot lie outside [0, 1].`,
              assumption: "Standard graph density proportion.",
            });
          } else {
            const candidates =
              directed && pVal !== null
                ? [eVal / computeMaxDirectedEdges(pVal), eVal / (pVal * pVal), eVal / computeMaxUndirectedEdges(pVal)]
                : [computeNetworkDensity(eVal, eMax)];
            const minErr = Math.min(...candidates.map((c) => Math.abs(repProp - c)));
            const tol = Math.max(repHalfUlp * 2.1, dVal.decimals <= 2 ? 0.012 : 0.005);
            if (minErr > tol) {
              const expProp = computeNetworkDensity(eVal, eMax);
              pushFinding(`col-dens:${rowLabel}:${eVal}:${eMax}:${dVal.raw}`, {
                id: `psych-net-density-col-dens-${findings.length + 1}`,
                detector: "psych_network_density",
                label: `Network density contradicts E / E_max (${rowLabel})`,
                severity: "HIGH",
                excerpt: rl.slice(0, 220),
                reported: `E = ${eVal}, E_max = ${eMax}, Density = ${dVal.raw}${dVal.isPercent ? "%" : ""}`,
                computed: `E / E_max = ${isPct ? `${(expProp * 100).toFixed(2)}%` : expProp.toFixed(3)}`,
                explanation: `Reported density (${dVal.raw}${dVal.isPercent ? "%" : ""}) contradicts E / E_max = ${eVal} / ${eMax} = ${expProp.toFixed(4)}.`,
                assumption: "Unweighted proportion of nonzero edges D = E / E_max.",
              });
            }
          }
        }
      }
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const blockStart = i;
    const blockRows: string[][] = [];
    while (i < lines.length && (lines[i] ?? "").includes("\t")) {
      blockRows.push(stripTrailingEmpty((lines[i] ?? "").split("\t").map((c) => c.trim())));
      i++;
    }
    if (blockRows.length < 2) continue;

    let nodesRow: string[] | null = null;
    let edgesRow: string[] | null = null;
    let maxEdgesRow: string[] | null = null;
    let densityRow: string[] | null = null;
    let posRow: string[] | null = null;
    let negRow: string[] | null = null;

    for (const row of blockRows) {
      const lbl = (row[0] ?? "").trim();
      if (/^(?:number\s+of\s+)?(?:nodes?|vertices)(?:\s*,?\s*n)?$/i.test(lbl)) nodesRow = row;
      else if (/^(?:number\s+of\s+)?(?:non-?zero\s+)?edges?(?:\s*,?\s*n)?$/i.test(lbl)) edgesRow = row;
      else if (/^(?:number\s+of\s+)?(?:possible|potential|max(?:imum)?)\s+edges?(?:\s*,?\s*n)?$/i.test(lbl))
        maxEdgesRow = row;
      else if (/^(?:network\s+|edge\s+|graph\s+)?density(?:\s*\(%\))?$/i.test(lbl)) densityRow = row;
      else if (/^(?:number\s+of\s+)?positive(?:\s+non-?zero)?\s+edges?(?:\s*,?\s*n)?$/i.test(lbl))
        posRow = row;
      else if (/^(?:number\s+of\s+)?negative(?:\s+non-?zero)?\s+edges?(?:\s*,?\s*n)?$/i.test(lbl))
        negRow = row;
    }

    if (!edgesRow) continue;
    if (!nodesRow && !maxEdgesRow && !densityRow && !(posRow && negRow)) continue;

    const ctx = lines.slice(Math.max(0, blockStart - 5), blockStart + 2).join(" ");
    const blockText = blockRows.map((row) => row.join(" ")).join(" ");
    if (
      /\b(?:multi[- ]?edge|parallel\s+edges?|multigraph|self[- ]?loops?)\b/i.test(
        `${ctx} ${blockText}`,
      )
    ) {
      continue;
    }
    const directed = isDirectedContext(ctx);
    const restricted = isRestrictedEdgeContext(ctx);
    const hdrRow = blockRows[0] ?? [];

    let inferredPFromDoc: number | null = null;
    let inferredEmaxFromDoc: number | null = null;
    if (!nodesRow && !maxEdgesRow && densityRow && !directed && !restricted) {
      const explicitPairs = [
        ...norm.matchAll(
          /\b(\d{1,3})\s+(?:nodes?|items?|variables?|symptoms?)\s+and\s+(\d{1,5})\s+(?:possible|potential)\s+edges?\b/gi,
        ),
      ];
      const validPairs = explicitPairs
        .map((m) => ({ p: Number(m[1]), eMax: Number(m[2]) }))
        .filter((x) => x.p >= 3 && x.p <= 500 && computeMaxUndirectedEdges(x.p) === x.eMax);
      const uniqueP = [...new Set(validPairs.map((x) => x.p))];
      if (uniqueP.length === 1 && uniqueP[0] !== undefined) {
        inferredPFromDoc = uniqueP[0];
        inferredEmaxFromDoc = computeMaxUndirectedEdges(inferredPFromDoc);
      }
    }

    const colCount = Math.max(
      edgesRow.length,
      nodesRow?.length ?? 0,
      maxEdgesRow?.length ?? 0,
      densityRow?.length ?? 0,
      posRow?.length ?? 0,
      negRow?.length ?? 0,
    );

    for (let c = 1; c < colCount; c++) {
      const colLabel = hdrRow[c] || `Col ${c}`;
      const eVal = parseIntStrict(edgesRow[c] ?? "");
      if (eVal === null) continue;
      const pVal = nodesRow ? parseIntStrict(nodesRow[c] ?? "") : inferredPFromDoc;
      const maxVal = maxEdgesRow ? parseIntStrict(maxEdgesRow[c] ?? "") : null;
      const dVal = densityRow ? parseLeadingNum(densityRow[c] ?? "") : null;
      const posVal = posRow ? parseIntStrict(posRow[c] ?? "") : null;
      const negVal = negRow ? parseIntStrict(negRow[c] ?? "") : null;

      if (posVal !== null && negVal !== null && posVal + negVal !== eVal) {
        pushFinding(`row-posneg:${blockStart}:${c}:${eVal}:${posVal}:${negVal}`, {
          id: `psych-net-density-row-posneg-${findings.length + 1}`,
          detector: "psych_network_density",
          label: `Positive + negative edges contradict total nonzero edges (${colLabel})`,
          severity: "CRITICAL",
          excerpt: `${edgesRow.join(" | ")} ; ${posRow?.join(" | ") ?? ""} ; ${negRow?.join(" | ") ?? ""}`.slice(
            0,
            240,
          ),
          reported: `E = ${eVal}, E+ = ${posVal}, E− = ${negVal}`,
          computed: `E+ + E− = ${posVal + negVal} ≠ ${eVal}`,
          explanation: `Reported positive (${posVal}) and negative (${negVal}) nonzero edges sum to ${posVal + negVal}, contradicting total nonzero edges (${eVal}).`,
          assumption: "All nonzero edges partitioned into positive and negative counts.",
        });
      }

      const eMax =
        maxVal !== null
          ? maxVal
          : pVal !== null && pVal >= 3 && pVal <= 500 && !directed && !restricted
            ? computeMaxUndirectedEdges(pVal)
            : inferredEmaxFromDoc;

      if (dVal && eMax !== null && eMax > 0 && eVal <= eMax && !restricted) {
        const isPct = dVal.isPercent || /%/.test(densityRow?.[0] ?? "") || (dVal.val > 1.0001 && dVal.val <= 100);
        const repProp = isPct ? dVal.val / 100 : dVal.val;
        const repHalfUlp = isPct ? dVal.halfUlp / 100 : dVal.halfUlp;
        const expProp = computeNetworkDensity(eVal, eMax);
        const tol = Math.max(repHalfUlp * 2.1, dVal.decimals <= 2 ? 0.012 : 0.005);
        if (repProp >= 0 && repProp <= 1 && Math.abs(repProp - expProp) > tol) {
          const impliedDenom = repProp > 0 ? eVal / repProp : Number.NaN;
          const matchesOtherTri =
            !nodesRow &&
            !maxEdgesRow &&
            Number.isFinite(impliedDenom) &&
            isTriangularNumber(Math.round(impliedDenom)) &&
            Math.abs(eVal / Math.round(impliedDenom) - repProp) <= tol;
          if (!matchesOtherTri) {
            const pNote = pVal !== null ? `p = ${pVal} nodes (E_max = ${eMax})` : `E_max = ${eMax}`;
            pushFinding(`row-dens:${blockStart}:${c}:${eVal}:${eMax}:${dVal.raw}`, {
              id: `psych-net-density-row-dens-${findings.length + 1}`,
              detector: "psych_network_density",
              label: `Network density contradicts E / E_max (${colLabel})`,
              severity: "HIGH",
              excerpt: `${edgesRow.join(" | ")} ; ${densityRow?.join(" | ") ?? ""}`.slice(0, 240),
              reported: `${pNote}, E = ${eVal}, Density = ${dVal.raw}${dVal.isPercent ? "%" : ""}`,
              computed: `E / E_max = ${isPct ? `${(expProp * 100).toFixed(2)}%` : expProp.toFixed(3)}`,
              explanation: `With ${pNote} and ${eVal} nonzero edges, undirected network density is ${eVal}/${eMax} = ${expProp.toFixed(4)}, contradicting reported ${dVal.raw}${dVal.isPercent ? "%" : ""}.`,
              assumption: "Simple undirected graph density D = E / [p(p − 1)/2].",
            });
          }
        }
      }
    }
  }

  const sentences = norm.split(/(?<=[.!?])\s+|\n{2,}/);
  for (const sent of sentences) {
    if (sent.length < 20 || sent.length > 900) continue;
    if (!/\bedges?\b/i.test(sent)) continue;
    const directed = isDirectedContext(sent);
    const restricted = isRestrictedEdgeContext(sent);

    for (const m of sent.matchAll(
      /\b(\d{1,5})(?:\s*(?:non-?zero|present|retained|estimated)\s+(?:edges?|connections?|links?))?\s*(?:of|out\s+of|\/)\s*(?:the\s+)?(?:all\s+)?(?:possible\s+|potential\s+|total\s+)?(\d{1,5})\s*(?:possible|potential|total\s+possible|available)?\s*(?:edges?|connections?|links?)(?:\s*\(\s*(\d{1,3}(?:\.\d+)?)\s*%\s*\)|\s*,?\s*(?:accounting\s+for|representing|or|yielding|corresponding\s+to|with\s+(?:a\s+)?(?:network\s+)?density\s*(?:of|=|:))\s*(\d{1,3}(?:\.\d+)?)\s*(%?))?/gi,
    )) {
      const fullStr = m[0];
      const eVal = Number(m[1]);
      const eMax = Number(m[2]);
      const pctStr = m[3] ?? m[4];
      const hasPctSign = Boolean(m[3]) || m[5] === "%";
      if (!Number.isInteger(eVal) || !Number.isInteger(eMax) || eMax < 3 || eVal < 0) continue;
      if (
        !/possible|potential|non-?zero|retained|present|density|edges?\s+were\s+non-?zero/i.test(
          sent.slice(Math.max(0, (m.index ?? 0) - 55), (m.index ?? 0) + fullStr.length + 55),
        )
      ) {
        continue;
      }

      if (eVal > eMax) {
        pushFinding(`prose-ebound:${eVal}:${eMax}`, {
          id: `psych-net-density-prose-ebound-${findings.length + 1}`,
          detector: "psych_network_density",
          label: "Nonzero edge count exceeds possible edges",
          severity: "CRITICAL",
          excerpt: snippetAt(sent, m.index ?? 0, fullStr.length),
          reported: `${eVal} of ${eMax} possible edges`,
          computed: `E ≤ ${eMax}`,
          explanation: `Reported nonzero edges (${eVal}) exceed the stated maximum possible edges (${eMax}).`,
          assumption: "Simple network edge count cannot exceed E_max.",
        });
      }

      if (pctStr && eVal <= eMax && eMax >= 6) {
        const dParsed = parseNum(`${pctStr}${hasPctSign ? "%" : ""}`);
        if (dParsed) {
          const isPct = dParsed.isPercent || dParsed.val > 1.001;
          const repProp = isPct ? dParsed.val / 100 : dParsed.val;
          const repHalfUlp = isPct ? dParsed.halfUlp / 100 : dParsed.halfUlp;
          const expProp = eVal / eMax;
          const compProp = 1 - expProp;
          const tol = Math.max(repHalfUlp * 2.1, isPct && dParsed.decimals === 0 ? 0.011 : 0.008);
          const nearZeroContext = /\b(?:zero\s+edges?|absent|missing|sparsity)\b/i.test(
            sent.slice(Math.max(0, (m.index ?? 0) - 40), (m.index ?? 0) + fullStr.length + 30),
          );
          if (
            repProp <= 1.001 &&
            Math.abs(repProp - expProp) > tol &&
            !(nearZeroContext && Math.abs(repProp - compProp) <= tol)
          ) {
            pushFinding(`prose-dens:${eVal}:${eMax}:${pctStr}`, {
              id: `psych-net-density-prose-dens-${findings.length + 1}`,
              detector: "psych_network_density",
              label: "Reported edge proportion / density contradicts E / E_max",
              severity: "HIGH",
              excerpt: snippetAt(sent, m.index ?? 0, fullStr.length),
              reported: `${eVal} / ${eMax} (${pctStr}${isPct ? "%" : ""})`,
              computed: isPct ? `${(expProp * 100).toFixed(2)}%` : expProp.toFixed(4),
              explanation: `${eVal} / ${eMax} = ${(expProp * 100).toFixed(2)}% (${expProp.toFixed(4)}), contradicting reported ${pctStr}${isPct ? "%" : ""}.`,
              assumption: "Density / nonzero edge proportion D = E / E_max.",
            });
          }
        }
      }

      if (!restricted && !directed) {
        const nodeMatches = [
          ...sent.matchAll(
            /\b(\d{1,3})\s+(?:nodes?|items?|symptoms?|variables?|dimensions?|factors?)\b/gi,
          ),
        ]
          .map((nm) => Number(nm[1]))
          .filter((p) => Number.isInteger(p) && p >= 3 && p <= 400);
        if (nodeMatches.length > 0) {
          const anyMatches = nodeMatches.some((p) => computeMaxUndirectedEdges(p) === eMax);
          const anyDirMatches = nodeMatches.some((p) => computeMaxDirectedEdges(p) === eMax);
          const pPrimary = nodeMatches[0];
          if (pPrimary !== undefined && !anyMatches && !anyDirMatches && !isTriangularNumber(eMax)) {
            const expectedMax = computeMaxUndirectedEdges(pPrimary);
            pushFinding(`prose-emax:${pPrimary}:${eMax}`, {
              id: `psych-net-density-prose-emax-${findings.length + 1}`,
              detector: "psych_network_density",
              label: "Possible edge count contradicts p(p − 1)/2",
              severity: "CRITICAL",
              excerpt: snippetAt(sent, m.index ?? 0, fullStr.length),
              reported: `p = ${pPrimary} nodes, E_max = ${eMax} possible edges`,
              computed: `p(p − 1)/2 = ${expectedMax} (and ${eMax} is not a triangular number)`,
              explanation: `For an undirected network of ${pPrimary} nodes, the number of possible edges is p(p − 1)/2 = ${expectedMax}; moreover ${eMax} cannot equal p(p − 1)/2 for any integer p.`,
              assumption: "Undirected simple graph without self-loops.",
            });
          } else if (pPrimary !== undefined && !anyMatches && nodeMatches.length === 1 && !anyDirMatches) {
            const expectedMax = computeMaxUndirectedEdges(pPrimary);
            const explicitSameNet =
              /\b(?:consist(?:ed|ing)|compris(?:ed|ing)|contain(?:ed|ing)|includ(?:ed|ing)|had|with)\s+(?:of\s+)?\d{1,3}\s+nodes?\b/i.test(
                sent,
              ) && !/\b(?:subscale|community|communities|domain|cluster|dimension|factor|group)\b/i.test(sent);
            if (explicitSameNet) {
              pushFinding(`prose-emax-exact:${pPrimary}:${eMax}`, {
                id: `psych-net-density-prose-emax-${findings.length + 1}`,
                detector: "psych_network_density",
                label: "Possible edge count contradicts p(p − 1)/2",
                severity: "CRITICAL",
                excerpt: snippetAt(sent, m.index ?? 0, fullStr.length),
                reported: `p = ${pPrimary} nodes, E_max = ${eMax} possible edges`,
                computed: `p(p − 1)/2 = ${expectedMax}`,
                explanation: `An undirected network with ${pPrimary} nodes has exactly ${pPrimary}×${pPrimary - 1}/2 = ${expectedMax} possible edges, not ${eMax}.`,
                assumption: "Undirected simple graph without self-loops.",
              });
            }
          }
        }
      }
    }

    for (const m of sent.matchAll(
      /\b(\d{1,3})\s+nodes?\s+and\s+(\d{1,5})\s+(?:possible|potential|maximum)\s+edges?\b/gi,
    )) {
      const pVal = Number(m[1]);
      const eMax = Number(m[2]);
      if (!Number.isInteger(pVal) || pVal < 3 || pVal > 400 || restricted) continue;
      const undirMax = computeMaxUndirectedEdges(pVal);
      const dirMax = computeMaxDirectedEdges(pVal);
      const ok = directed
        ? eMax === dirMax || eMax === pVal * pVal || eMax === undirMax
        : eMax === undirMax;
      if (!ok) {
        pushFinding(`prose-nodes-emax:${pVal}:${eMax}`, {
          id: `psych-net-density-prose-nodes-emax-${findings.length + 1}`,
          detector: "psych_network_density",
          label: "Possible edge count contradicts node count",
          severity: "CRITICAL",
          excerpt: snippetAt(sent, m.index ?? 0, m[0].length),
          reported: `${pVal} nodes and ${eMax} possible edges`,
          computed: directed
            ? `p(p − 1) = ${dirMax} (or p² = ${pVal * pVal})`
            : `p(p − 1)/2 = ${undirMax}`,
          explanation: `A simple ${directed ? "directed" : "undirected"} network with ${pVal} nodes has ${directed ? dirMax : undirMax} possible edges, not ${eMax}.`,
          assumption: "Simple network combinatorics.",
        });
      }
    }

    for (const m of sent.matchAll(
      /\b(\d{1,5})\s+(?:non-?zero|present|retained|estimated)\s+edges?\b[^.;]{0,90}?\b(?:including|comprising|consisting\s+of|with|of\s+which)\s+(\d{1,5})\s+positive(?:\s+edges?)?\s+and\s+(\d{1,5})\s+negative(?:\s+edges?)?\b/gi,
    )) {
      const eTot = Number(m[1]);
      const ePos = Number(m[2]);
      const eNeg = Number(m[3]);
      if (
        Number.isInteger(eTot) &&
        Number.isInteger(ePos) &&
        Number.isInteger(eNeg) &&
        eTot > 0 &&
        ePos + eNeg !== eTot &&
        !/%/.test(m[0]) &&
        !/\b(?:strong|significant|most|top|prominent|bridge|between)\b/i.test(m[0])
      ) {
        pushFinding(`prose-posneg:${eTot}:${ePos}:${eNeg}`, {
          id: `psych-net-density-prose-posneg-${findings.length + 1}`,
          detector: "psych_network_density",
          label: "Positive and negative edge counts do not sum to total nonzero edges",
          severity: "CRITICAL",
          excerpt: snippetAt(sent, m.index ?? 0, m[0].length),
          reported: `E = ${eTot}, E+ = ${ePos}, E− = ${eNeg}`,
          computed: `E+ + E− = ${ePos + eNeg} ≠ ${eTot}`,
          explanation: `Positive (${ePos}) plus negative (${eNeg}) edges sum to ${ePos + eNeg}, contradicting the stated total of ${eTot} nonzero edges.`,
          assumption: "Every nonzero edge weight is strictly positive or negative.",
        });
      }
    }
  }

  return findings;
}

interface ParsedWeightMatrix {
  lineIndex: number;
  caption: string;
  labels: string[];
  labelKeys: string[][];
  weights: number[][];
  halfUlps: number[][];
}

interface ParsedCentralityTable {
  lineIndex: number;
  caption: string;
  rows: Array<{
    label: string;
    keys: string[];
    strength: NumVal | null;
    ei: NumVal | null;
    rawLine: string;
  }>;
  strengthRaw: boolean;
  eiRaw: boolean;
}

function parseNetworkWeightMatrices(lines: string[]): ParsedWeightMatrix[] {
  const matrices: ParsedWeightMatrix[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 5 || hdr.length > 65) continue;

    const ctx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
    if (
      !/\b(?:edge\s+weights?|weight\s+matrix|weighted\s+adjacency|adjacency\s+matrix|partial\s+correlation|EBICglasso|glasso|network\s+matrix|network\s+model|regularized\s+partial)\b/i.test(
        ctx,
      )
    ) {
      continue;
    }
    if (
      /\b(?:zero-?order|bivariate|pearson\s+correlation|spearman\s+correlation|kendall|intercorrelation|covariance\s+matrix|bootstrap|inclusion\s+frequenc|number\s+of\s+times|temporal|directed|lag(?:ged)?|CLPN|VAR\b|difference|p-?value|invariance)\b/i.test(
        ctx,
      )
    ) {
      continue;
    }

    const colStart = hdr[0] === "" || /^(?:node|item|variable|symptom|dimension|factor|id|label)$/i.test(hdr[0] ?? "")
      ? 1
      : 1;
    const colLabels = hdr.slice(colStart);
    if (colLabels.length < 4) continue;
    const p = colLabels.length;

    const dataRows: string[][] = [];
    for (let r = i + 1; r < Math.min(lines.length, i + p + 10); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      if (cells.length === 0) continue;
      if (/^note\s*[:.]/i.test(cells[0] ?? "")) continue;
      dataRows.push(cells);
    }

    if (dataRows.length < p || dataRows.length > p + 2) continue;
    const rows = dataRows.slice(0, p);

    let labelMatches = 0;
    const colKeys = colLabels.map((l) => extractNodeKeys(l));
    for (let r = 0; r < p; r++) {
      const rKeys = extractNodeKeys(rows[r]?.[0] ?? "");
      const cKeys = colKeys[r] ?? [];
      if (rKeys.some((k) => cKeys.includes(k))) labelMatches++;
    }
    if (labelMatches < Math.max(4, Math.ceil(p * 0.7))) continue;

    const rawVals: Array<Array<NumVal | null>> = [];
    let diagOnes = 0;
    let upperCount = 0;
    let lowerCount = 0;
    let bigValCount = 0;

    for (let r = 0; r < p; r++) {
      const rowArr: Array<NumVal | null> = [];
      for (let c = 0; c < p; c++) {
        const cell = rows[r]?.[colStart + c] ?? "";
        const parsed = cell === "" || /^[-–—.]$/.test(cell) ? null : parseNum(cell);
        rowArr.push(parsed);
        if (parsed) {
          if (Math.abs(parsed.val) > 2.5) bigValCount++;
          if (r === c && Math.abs(parsed.val - 1) < 0.01) diagOnes++;
          if (c > r) upperCount++;
          if (r > c) lowerCount++;
        }
      }
      rawVals.push(rowArr);
    }

    if (diagOnes >= 2 || bigValCount > p) continue;
    if (upperCount + lowerCount < p) continue;

    const isLowerTri = upperCount === 0 && lowerCount >= p;
    const isUpperTri = lowerCount === 0 && upperCount >= p;

    if (!isLowerTri && !isUpperTri) {
      let pairChecks = 0;
      let symOk = 0;
      for (let r = 0; r < p; r++) {
        for (let c = r + 1; c < p; c++) {
          const a = rawVals[r]?.[c];
          const b = rawVals[c]?.[r];
          if (a && b) {
            pairChecks++;
            if (Math.abs(a.val - b.val) <= Math.max(a.halfUlp + b.halfUlp + 0.01, 0.02)) {
              symOk++;
            }
          }
        }
      }
      if (pairChecks >= 3 && symOk / pairChecks < 0.85) continue;
    }

    const weights: number[][] = Array.from({ length: p }, () => Array(p).fill(0) as number[]);
    const halfUlps: number[][] = Array.from({ length: p }, () => Array(p).fill(0) as number[]);

    for (let r = 0; r < p; r++) {
      for (let c = 0; c < p; c++) {
        if (r === c) continue;
        let cell = rawVals[r]?.[c] ?? null;
        if (!cell && isLowerTri && c > r) cell = rawVals[c]?.[r] ?? null;
        if (!cell && isUpperTri && r > c) cell = rawVals[c]?.[r] ?? null;
        const wRow = weights[r];
        const uRow = halfUlps[r];
        if (cell && wRow && uRow) {
          wRow[c] = cell.val;
          uRow[c] = cell.val === 0 && cell.decimals === 0 ? 0 : cell.halfUlp;
        }
      }
    }

    matrices.push({
      lineIndex: i,
      caption: ctx,
      labels: colLabels,
      labelKeys: colKeys,
      weights,
      halfUlps,
    });
    i += p;
  }

  return matrices;
}

function parseRawCentralityTables(lines: string[]): ParsedCentralityTable[] {
  const tables: ParsedCentralityTable[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;

    const ctx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
    if (isStandardizedContext(ctx)) continue;

    const strCol = hdr.findIndex(
      (h) =>
        /^(?:node\s*)?strength(?:\s*\(raw\)|\s*\(unstandardi[sz]ed\))?$/i.test(h) &&
        !isStandardizedOrDiffHeader(h) &&
        !/bridge|in-|out-|global/i.test(h),
    );
    const eiCol = hdr.findIndex(
      (h) =>
        /^(?:(?:1-?step|one-?step)\s+)?(?:expected\s*influence|ei)(?:\s*\(1-?step\)|\s*\(raw\))?$/i.test(
          h,
        ) &&
        !isStandardizedOrDiffHeader(h) &&
        !/bridge|in-|out-|2-?step|two-?step/i.test(h),
    );

    if (strCol === -1 && eiCol === -1) continue;

    const rows: ParsedCentralityTable["rows"] = [];
    for (let r = i + 1; r < Math.min(lines.length, i + 120); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      if (cells.length < 2 || /^note\s*[:.]/i.test(cells[0] ?? "")) continue;
      const label = cells[0] || cells[1] || "";
      const keys = [...extractNodeKeys(cells[0] ?? ""), ...extractNodeKeys(cells[1] ?? "")];
      const strength = strCol !== -1 ? parseLeadingNum(cells[strCol] ?? "") : null;
      const ei = eiCol !== -1 ? parseLeadingNum(cells[eiCol] ?? "") : null;
      if (!strength && !ei) continue;
      rows.push({ label, keys: [...new Set(keys)], strength, ei, rawLine: rl });
    }

    if (rows.length < 4) continue;

    const strVals = rows.map((r) => r.strength?.val).filter((v): v is number => v !== undefined);
    const eiVals = rows.map((r) => r.ei?.val).filter((v): v is number => v !== undefined);
    const strMs = meanAndSd(strVals);
    const eiMs = meanAndSd(eiVals);

    const strengthRaw =
      strVals.length >= 4 &&
      strVals.every((v) => v >= -0.001) &&
      !(Math.abs(strMs.mean) < 0.12 && strMs.sd > 0.7 && strMs.sd < 1.3);
    const eiRaw =
      eiVals.length >= 4 &&
      !(Math.abs(eiMs.mean) < 0.12 && eiMs.sd > 0.7 && eiMs.sd < 1.3 && !strengthRaw);

    if (!strengthRaw && !eiRaw) continue;
    tables.push({ lineIndex: i, caption: ctx, rows, strengthRaw, eiRaw });
    i += rows.length;
  }

  return tables;
}

export function scanNetworkEdgeCentrality(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:strength|expected\s+influence|centrality)\b/i.test(norm) ||
    !/\b(?:edge\s+weights?|weight\s+matrix|adjacency|partial\s+correlation|EBICglasso|glasso|network)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);
  const matrices = parseNetworkWeightMatrices(lines);
  if (matrices.length === 0) return findings;
  const centTables = parseRawCentralityTables(lines);
  if (centTables.length === 0) return findings;

  for (const mat of matrices) {
    const p = mat.labels.length;
    const compStr = mat.weights.map((row, idx) => computeNodeStrengthFromRow(row, idx));
    const compEi = mat.weights.map((row, idx) => computeNodeEiFromRow(row, idx));
    const compUlp = mat.halfUlps.map((row, idx) => {
      let s = 0;
      for (let j = 0; j < row.length; j++) {
        if (j !== idx) s += row[j] ?? 0;
      }
      return s;
    });

    for (const ct of centTables) {
      const pairs: Array<{
        matIdx: number;
        row: ParsedCentralityTable["rows"][number];
      }> = [];
      const usedMat = new Set<number>();

      for (const row of ct.rows) {
        let bestIdx = -1;
        for (let m = 0; m < p; m++) {
          if (usedMat.has(m)) continue;
          const mKeys = mat.labelKeys[m] ?? [];
          if (row.keys.some((k) => mKeys.includes(k))) {
            bestIdx = m;
            break;
          }
        }
        if (bestIdx !== -1) {
          usedMat.add(bestIdx);
          pairs.push({ matIdx: bestIdx, row });
        }
      }

      if (pairs.length < Math.max(4, Math.ceil(p * 0.6))) continue;

      const checkMetric = (metric: "strength" | "ei") => {
        if (metric === "strength" && !ct.strengthRaw) return;
        if (metric === "ei" && !ct.eiRaw) return;
        const matched = pairs
          .map((pr) => ({
            matIdx: pr.matIdx,
            label: mat.labels[pr.matIdx] ?? pr.row.label,
            rep: metric === "strength" ? pr.row.strength : pr.row.ei,
            comp: metric === "strength" ? (compStr[pr.matIdx] ?? 0) : (compEi[pr.matIdx] ?? 0),
            ulp: compUlp[pr.matIdx] ?? 0,
            rawLine: pr.row.rawLine,
          }))
          .filter((x): x is typeof x & { rep: NumVal } => x.rep !== null);

        if (matched.length < 4) return;

        const repVals = matched.map((x) => x.rep.val);
        const compVals = matched.map((x) => x.comp);
        const maxRep = Math.max(...repVals.map(Math.abs));
        const maxComp = Math.max(...compVals.map(Math.abs));
        if (maxComp < 0.05) return;

        const rLin = pearsonR(repVals, compVals);
        let exactMatches = 0;
        const violations: typeof matched = [];

        for (const item of matched) {
          const tolMatch = item.ulp + item.rep.halfUlp + 0.015;
          const tolFlag = Math.max(0.05, item.ulp + item.rep.halfUlp + 0.025);
          const diff = Math.abs(item.rep.val - item.comp);
          if (diff <= tolMatch) exactMatches++;
          else if (diff > tolFlag) violations.push(item);
        }

        if (violations.length === 0) return;

        const isScaledCopy =
          Number.isFinite(rLin) &&
          rLin > 0.985 &&
          exactMatches === 0 &&
          (Math.abs(maxRep - 1) < 0.02 || Math.abs(maxRep / maxComp - 1) > 0.05);
        if (isScaledCopy) return;

        const hasStrongAnchor = exactMatches >= Math.max(2, Math.floor(matched.length * 0.4));
        const singleUnambiguous =
          matrices.length === 1 &&
          centTables.length === 1 &&
          (!Number.isFinite(rLin) || rLin < 0.96);

        if (!hasStrongAnchor && !singleUnambiguous) return;

        for (const v of violations.slice(0, 6)) {
          const key = `edge-cent:${metric}:${mat.lineIndex}:${ct.lineIndex}:${v.label}:${v.rep.raw}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const formula = metric === "strength" ? "Σ_{j≠i} |w_ij|" : "Σ_{j≠i} w_ij";
          const title = metric === "strength" ? "Node Strength" : "Expected Influence";
          findings.push({
            id: `psych-net-edge-cent-${findings.length + 1}`,
            detector: "psych_network_edge_centrality",
            label: `${title} contradicts published edge-weight matrix (${v.label})`,
            severity: "CRITICAL",
            excerpt: v.rawLine.slice(0, 220),
            reported: `${v.label} ${title} = ${v.rep.raw}`,
            computed: `${formula} = ${v.comp.toFixed(3)} (±${(v.ulp + v.rep.halfUlp).toFixed(3)})`,
            explanation: `Replaying ${title} directly from the published ${p}×${p} symmetric edge-weight matrix gives ${v.comp.toFixed(3)}, contradicting the tabulated value ${v.rep.raw} (|Δ| = ${Math.abs(v.rep.val - v.comp).toFixed(3)}).`,
            assumption: "Unstandardized node centrality computed from the published symmetric weight matrix W.",
          });
        }
      };

      checkMetric("strength");
      checkMetric("ei");
    }
  }

  return findings;
}

export function scanNetworkBridgeBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/\bbridge\s*(?:strength|expected\s*influence|ei|centrality)\b/i.test(norm)) {
    return findings;
  }

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr1 = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr1.length < 2) continue;

    const nextLine = lines[i + 1] ?? "";
    const hdr2 = nextLine.includes("\t")
      ? stripTrailingEmpty(nextLine.split("\t").map((c) => c.trim()))
      : [];
    const hasSubHeader =
      hdr2.length >= 2 &&
      hdr2.some((c) => c !== "" && !parseLeadingNum(c)) &&
      hdr2.filter((c) => parseLeadingNum(c) !== null).length === 0;

    const hdrHasBridge =
      hdr1.some((h) => /bridge/i.test(h)) ||
      (hasSubHeader && hdr2.some((h) => /bridge/i.test(h)));
    if (!hdrHasBridge) continue;

    const ctx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
    if (isStandardizedContext(ctx)) continue;

    const subHasMetrics =
      hasSubHeader &&
      hdr2.some((c) => /\b(?:bridge\s+strength|bridge\s*(?:expected\s*influence|ei)|strength)\b/i.test(c));

    const effHeaders: Array<{ major: string; sub: string; metric: string; group: string; full: string }> = [];
    const maxCols = Math.max(hdr1.length, hasSubHeader ? hdr2.length : 0);
    let lastMajor = "";
    for (let c = 0; c < maxCols; c++) {
      const m = hdr1[c] ?? "";
      if (m) lastMajor = m;
      const major = hasSubHeader ? (m || lastMajor) : m;
      const sub = hasSubHeader ? (hdr2[c] ?? "") : "";
      const metric = subHasMetrics ? sub : major;
      const group = subHasMetrics ? major.toLowerCase().trim() : hasSubHeader ? sub.toLowerCase().trim() : "";
      effHeaders.push({ major, sub, metric, group, full: sub ? `${major} ${sub}`.trim() : major });
    }

    const dataStart = hasSubHeader ? i + 2 : i + 1;
    const dataRows: Array<{ cells: string[]; rawLine: string }> = [];
    for (let r = dataStart; r < Math.min(lines.length, dataStart + 140); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      if (cells.length < 2 || /^note\s*[:.]/i.test(cells[0] ?? "")) continue;
      dataRows.push({ cells, rawLine: rl });
    }
    if (dataRows.length < 2) continue;

    const bsCols: Array<{ col: number; group: string; explicitRaw: boolean }> = [];
    const beiCols: Array<{ col: number; group: string }> = [];
    const tsCols: Array<{ col: number; group: string }> = [];

    let panelIdx = 0;
    const seenInPanel = new Set<string>();

    for (let c = 0; c < effHeaders.length; c++) {
      const eh = effHeaders[c];
      if (!eh) continue;
      const f = eh.full;
      const m = eh.metric;
      if (isStandardizedOrDiffHeader(f)) continue;
      if (
        /\b(?:p|p-?value|rank|overall\s+rank|community\s+rank|betweenness|closeness|predictability|r2|r²)\b/i.test(
          m,
        )
      ) {
        continue;
      }

      if (/^(?:node|item|variable|symptom|label|id)$/i.test(m) && c > 0) {
        panelIdx++;
        seenInPanel.clear();
        continue;
      }

      let kind: "bs" | "bei" | "ts" | null = null;
      if (/\bbridge\s+strength\b/i.test(m)) {
        if (!/\b(?:2-?step|two-?step)\b/i.test(f)) kind = "bs";
      } else if (
        /\bbridge\s*(?:expected\s*influence|ei)\b/i.test(m) ||
        /\b(?:1-?step|one-?step)\s+bridge\s*(?:expected\s*influence|ei)\b/i.test(m)
      ) {
        if (!/\b(?:2-?step|two-?step|ei\s*2|bei\s*2)\b/i.test(f)) kind = "bei";
      } else if (
        /^(?:node\s*)?strength(?:\s*\(raw\)|\s*\(unstandardi[sz]ed\))?$/i.test(m) &&
        !/bridge|in-|out-|global/i.test(f)
      ) {
        kind = "ts";
      }

      if (!kind) continue;

      let grp = eh.group;
      if (!grp) {
        if (seenInPanel.has(kind)) {
          panelIdx++;
          seenInPanel.clear();
        }
        seenInPanel.add(kind);
        grp = `panel_${panelIdx}`;
      }

      if (kind === "bs") {
        bsCols.push({
          col: c,
          group: grp,
          explicitRaw: /\b(?:raw|unstandardi[sz]ed)\b/i.test(`${ctx} ${f}`),
        });
      } else if (kind === "bei") {
        beiCols.push({ col: c, group: grp });
      } else {
        tsCols.push({ col: c, group: grp });
      }
    }

    const colNums = (col: number): NumVal[] =>
      dataRows
        .map((dr) => parseLeadingNum(dr.cells[col] ?? ""))
        .filter((v): v is NumVal => v !== null);

    const isColRawPositive = (vals: NumVal[]): boolean => {
      if (vals.length < 2) return false;
      const xs = vals.map((v) => v.val);
      if (xs.some((x) => x < -0.005)) return false;
      const ms = meanAndSd(xs);
      if (vals.length >= 4 && Math.abs(ms.mean) < 0.08 && ms.sd > 0.7 && ms.sd < 1.3) return false;
      return true;
    };

    const isColNormalized01 = (vals: NumVal[]): boolean => {
      if (vals.length < 4) return false;
      const xs = vals.map((v) => v.val);
      const mx = Math.max(...xs);
      const mn = Math.min(...xs);
      return Math.abs(mx - 1) < 1e-4 && mn >= 0 && mn <= 0.05;
    };

    for (const bs of bsCols) {
      const vals = colNums(bs.col);
      if (vals.length < 2) continue;
      const negs = vals.filter((v) => v.val < -0.005);
      const ms = meanAndSd(vals.map((v) => v.val));
      const looksZ =
        negs.length >= 2 ||
        (negs.length >= 1 && !bs.explicitRaw && (Math.abs(ms.mean) < 0.35 || vals.length < 6));
      if (negs.length > 0 && !looksZ) {
        for (const dr of dataRows) {
          const v = parseLeadingNum(dr.cells[bs.col] ?? "");
          if (!v || v.val >= -0.005) continue;
          const nodeLabel = dr.cells[0] || dr.cells[1] || "Node";
          pushFinding(`bridge-neg:${i}:${bs.col}:${nodeLabel}:${v.raw}`, {
            id: `psych-net-bridge-neg-${findings.length + 1}`,
            detector: "psych_network_bridge_bound",
            label: `Negative raw Bridge Strength (${nodeLabel})`,
            severity: "CRITICAL",
            excerpt: dr.rawLine.slice(0, 220),
            reported: `Bridge Strength = ${v.raw}`,
            computed: "Bridge Strength = Σ_{j∉C(i)} |w_ij| ≥ 0",
            explanation: `Raw unstandardized Bridge Strength is a sum of absolute edge weights and cannot be negative (${v.raw}).`,
            assumption: "Unstandardized raw networktools bridge centrality.",
          });
        }
      }
    }

    for (const bs of bsCols) {
      const bsVals = colNums(bs.col);
      if (!isColRawPositive(bsVals)) continue;

      const matchingBei = beiCols.find((b) => b.group === bs.group);
      if (matchingBei) {
        const beiVals = colNums(matchingBei.col);
        const beiMs = meanAndSd(beiVals.map((v) => v.val));
        const beiLooksZ =
          beiVals.length >= 4 &&
          Math.abs(beiMs.mean) < 0.12 &&
          beiMs.sd > 0.7 &&
          beiMs.sd < 1.3 &&
          beiVals.some((v) => v.val < -0.5);
        const beiExplicitOneStep = /\b(?:1-?step|one-?step|ei\s*1|bei\s*1)\b/i.test(
          effHeaders[matchingBei.col]?.full ?? "",
        );
        let pairedRows = 0;
        let allExceedPos = 0;
        for (const dr of dataRows) {
          const bsv = parseLeadingNum(dr.cells[bs.col] ?? "");
          const beiv = parseLeadingNum(dr.cells[matchingBei.col] ?? "");
          if (!bsv || !beiv) continue;
          pairedRows++;
          if (beiv.val > bsv.val + 0.01 && bsv.val > 0) allExceedPos++;
        }
        const looksLikeUnlabeledTwoStep =
          !beiExplicitOneStep && pairedRows >= 4 && allExceedPos / pairedRows >= 0.75;
        if (
          !beiLooksZ &&
          !looksLikeUnlabeledTwoStep &&
          !(isColNormalized01(bsVals) !== isColNormalized01(beiVals))
        ) {
          for (const dr of dataRows) {
            const bsv = parseLeadingNum(dr.cells[bs.col] ?? "");
            const beiv = parseLeadingNum(dr.cells[matchingBei.col] ?? "");
            if (!bsv || !beiv) continue;
            const tol = bsv.halfUlp + beiv.halfUlp + 0.005;
            if (Math.abs(beiv.val) > bsv.val + tol && Math.abs(beiv.val) - bsv.val > 0.015) {
              const nodeLabel = dr.cells[0] || dr.cells[1] || "Node";
              pushFinding(`bridge-ei-bs:${i}:${bs.col}:${matchingBei.col}:${nodeLabel}`, {
                id: `psych-net-bridge-ei-bs-${findings.length + 1}`,
                detector: "psych_network_bridge_bound",
                label: `|Bridge EI| exceeds Bridge Strength (${nodeLabel})`,
                severity: "CRITICAL",
                excerpt: dr.rawLine.slice(0, 220),
                reported: `Bridge Strength = ${bsv.raw}, Bridge EI = ${beiv.raw}`,
                computed: `|Bridge EI| ≤ Bridge Strength (${bsv.raw})`,
                explanation: `By the triangle inequality, |Σ w_ij| ≤ Σ |w_ij|, so unstandardized 1-step |Bridge EI| (${Math.abs(beiv.val).toFixed(3)}) cannot exceed Bridge Strength (${bsv.val.toFixed(3)}).`,
                assumption: "Unstandardized raw 1-step bridge centrality on the same network.",
              });
            }
          }
        }
      }

      const matchingTs = tsCols.find((t) => t.group === bs.group);
      if (matchingTs) {
        const tsVals = colNums(matchingTs.col);
        if (
          isColRawPositive(tsVals) &&
          !(isColNormalized01(bsVals) && !isColNormalized01(tsVals)) &&
          !(isColNormalized01(tsVals) && !isColNormalized01(bsVals))
        ) {
          for (const dr of dataRows) {
            const bsv = parseLeadingNum(dr.cells[bs.col] ?? "");
            const tsv = parseLeadingNum(dr.cells[matchingTs.col] ?? "");
            if (!bsv || !tsv) continue;
            const tol = bsv.halfUlp + tsv.halfUlp + 0.005;
            if (bsv.val > tsv.val + tol && bsv.val - tsv.val > 0.015) {
              const nodeLabel = dr.cells[0] || dr.cells[1] || "Node";
              pushFinding(`bridge-bs-ts:${i}:${bs.col}:${matchingTs.col}:${nodeLabel}`, {
                id: `psych-net-bridge-bs-ts-${findings.length + 1}`,
                detector: "psych_network_bridge_bound",
                label: `Bridge Strength exceeds Total Strength (${nodeLabel})`,
                severity: "CRITICAL",
                excerpt: dr.rawLine.slice(0, 220),
                reported: `Bridge Strength = ${bsv.raw}, Total Strength = ${tsv.raw}`,
                computed: `Bridge Strength ≤ Total Strength (${tsv.raw})`,
                explanation: `Bridge edges are a strict subset of all edges incident to a node, so raw Bridge Strength (${bsv.val.toFixed(3)}) cannot exceed Total Strength (${tsv.val.toFixed(3)}).`,
                assumption: "Both Bridge Strength and Total Strength reported on the same unstandardized raw scale.",
              });
            }
          }
        }
      }
    }

    if (bsCols.length === 0 && tsCols.length > 0 && beiCols.length > 0) {
      for (const ts of tsCols) {
        const tsVals = colNums(ts.col);
        if (!isColRawPositive(tsVals)) continue;
        const matchingBei = beiCols.find((b) => b.group === ts.group);
        if (!matchingBei) continue;
        const beiVals = colNums(matchingBei.col);
        const beiMs = meanAndSd(beiVals.map((v) => v.val));
        const beiLooksZ =
          beiVals.length >= 4 &&
          Math.abs(beiMs.mean) < 0.12 &&
          beiMs.sd > 0.7 &&
          beiMs.sd < 1.3 &&
          beiVals.some((v) => v.val < -0.5);
        if (beiLooksZ) continue;
        if (isColNormalized01(tsVals) !== isColNormalized01(beiVals)) continue;

        for (const dr of dataRows) {
          const tsv = parseLeadingNum(dr.cells[ts.col] ?? "");
          const beiv = parseLeadingNum(dr.cells[matchingBei.col] ?? "");
          if (!tsv || !beiv) continue;
          const tol = tsv.halfUlp + beiv.halfUlp + 0.005;
          if (Math.abs(beiv.val) > tsv.val + tol && Math.abs(beiv.val) - tsv.val > 0.015) {
            const nodeLabel = dr.cells[0] || dr.cells[1] || "Node";
            pushFinding(`bridge-bei-ts:${i}:${ts.col}:${matchingBei.col}:${nodeLabel}`, {
              id: `psych-net-bridge-bei-ts-${findings.length + 1}`,
              detector: "psych_network_bridge_bound",
              label: `|Bridge EI| exceeds Total Strength (${nodeLabel})`,
              severity: "CRITICAL",
              excerpt: dr.rawLine.slice(0, 220),
              reported: `Bridge EI = ${beiv.raw}, Total Strength = ${tsv.raw}`,
              computed: `|Bridge EI| ≤ Total Strength (${tsv.raw})`,
              explanation: `Raw 1-step |Bridge EI| (${Math.abs(beiv.val).toFixed(3)}) cannot exceed Total Strength (${tsv.val.toFixed(3)}) on the same unstandardized scale.`,
              assumption: "Both Bridge EI (1-step) and Total Strength reported on the same unstandardized raw scale.",
            });
          }
        }
      }
    }

    i = dataStart + dataRows.length - 1;
  }

  return findings;
}

export function scanNetworkCsStability(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:CS-?\s*coefficients?|correlation\s+stability\s+coefficients?|centrality\s+stability\s+coefficients?|corStability|case-?dropping|CS\s*\(\s*cor\s*=)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const usesBootnet = /\b(?:bootnet|corStability)/i.test(norm);
  const mentionsCustomCaseMax =
    /\b(?:caseMax|caseRange|caseMin)\b/i.test(norm) ||
    /\b(?:up\s+to|maximum(?:\s+of)?)\s*(?:80|85|90|95|99)\s*%/i.test(norm) ||
    /\b(?:0\.80|0\.85|0\.90|0\.95)\s*(?:maximum|max)\s*(?:drop|case)/i.test(norm);

  const checkCsValue = (
    num: NumVal,
    headerPct: boolean,
    labelCtx: string,
    excerpt: string,
    dedupeKey: string,
  ) => {
    const isPct = num.isPercent || headerPct;
    const prop = isPct ? num.val / 100 : num.val;
    if (prop < -0.0001 || prop > 1.0001) {
      pushFinding(`cs-bound:${dedupeKey}`, {
        id: `psych-net-cs-bound-${findings.length + 1}`,
        detector: "psych_network_cs_grid",
        label: `Impossible CS-coefficient outside [0, 1]${labelCtx ? ` (${labelCtx})` : ""}`,
        severity: "CRITICAL",
        excerpt: excerpt.slice(0, 220),
        reported: `CS = ${num.raw}${isPct ? "%" : ""}`,
        computed: "CS ∈ [0, 1] (proportion of cases dropped)",
        explanation: `The correlation stability (CS) coefficient is the maximum proportion of cases that can be dropped, so ${num.raw}${isPct ? "%" : ""} is mathematically impossible outside [0, 1].`,
        assumption: "Epskamp, Borsboom & Fried (2018) case-dropping CS-coefficient definition.",
      });
    } else if (prop > 0.9501 && prop <= 1.0001) {
      pushFinding(`cs-grid-hi:${dedupeKey}`, {
        id: `psych-net-cs-grid-${findings.length + 1}`,
        detector: "psych_network_cs_grid",
        label: `CS-coefficient exceeds maximum feasible case-dropping ceiling (0.95)${labelCtx ? ` (${labelCtx})` : ""}`,
        severity: "HIGH",
        excerpt: excerpt.slice(0, 220),
        reported: `CS = ${num.raw}${isPct ? "%" : ""}`,
        computed: "CS ≤ 0.75 (bootnet default) or ≤ 0.95 (even with custom caseMax)",
        explanation: `Reporting CS = ${num.raw}${isPct ? "%" : ""} exceeds even an extreme custom caseMax = 0.95 case-dropping ceiling (and bootnet's 0.75 default), strongly indicating confusion between a correlation r and the droppable case proportion CS.`,
        assumption: "Case-dropping stability grid bounded by caseMax ≤ 0.95 (default 0.75).",
      });
    } else if (usesBootnet && !mentionsCustomCaseMax && prop > 0.765 && prop <= 0.9501) {
      pushFinding(`cs-grid:${dedupeKey}`, {
        id: `psych-net-cs-grid-${findings.length + 1}`,
        detector: "psych_network_cs_grid",
        label: `CS-coefficient exceeds bootnet default caseMax = 0.75${labelCtx ? ` (${labelCtx})` : ""}`,
        severity: "HIGH",
        excerpt: excerpt.slice(0, 220),
        reported: `CS = ${num.raw}${isPct ? "%" : ""}`,
        computed: "bootnet default ceiling = 0.75 (without custom caseMax)",
        explanation: `bootnet's default case-dropping grid caps the maximum dropped proportion at caseMax = 0.75 (allowing discrete rounding up to ~0.76); reporting CS = ${num.raw}${isPct ? "%" : ""} without specifying a custom caseMax suggests either an unstated grid override or confusion with a correlation value.`,
        assumption: "Standard bootnet::bootnet(..., type = 'case') default caseMax = 0.75.",
      });
    }
  };

  const lines = norm.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;
    const ctx = lines.slice(Math.max(0, i - 3), i + 1).join(" ");

    const csCols: Array<{ col: number; corThresh: number | null; pct: boolean }> = [];
    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      if (
        /^(?:CS[-\s]*coefficients?|correlation\s+stability(?:\s+coefficients?)?|CS\s*\([^)]*\))(?:\s*\(%\))?(?:\s*[*†‡a-c]+)?$/i.test(
          h,
        ) ||
        (/^CS(?:\s*\(%\))?[*†‡]?$/i.test(h) && /stability|case-?drop|bootnet|centrality/i.test(ctx))
      ) {
        const corM = h.match(/(?:cor\s*=\s*|CS\s*\(\s*)(0?\.\d+)/i);
        csCols.push({
          col: c,
          corThresh: corM?.[1] ? Number(corM[1]) : null,
          pct: /%/.test(h),
        });
      }
    }
    if (csCols.length === 0) continue;

    for (let r = i + 1; r < Math.min(lines.length, i + 60); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      if (cells.length < 2 || /^note\s*[:.]/i.test(cells[0] ?? "")) continue;
      const rowLabel = cells[0] || `Row ${r - i}`;

      const rowVals: Array<{ cor: number | null; num: NumVal; pct: boolean }> = [];
      for (const cc of csCols) {
        const parsed = parseLeadingNum(cells[cc.col] ?? "");
        if (!parsed) continue;
        checkCsValue(parsed, cc.pct, rowLabel, rl, `tbl:${i}:${r}:${cc.col}:${parsed.raw}`);
        rowVals.push({ cor: cc.corThresh, num: parsed, pct: cc.pct });
      }

      const withCor = rowVals.filter((x): x is { cor: number; num: NumVal; pct: boolean } => x.cor !== null);
      for (let a = 0; a < withCor.length; a++) {
        const hi = withCor[a];
        if (!hi) continue;
        for (let b = 0; b < withCor.length; b++) {
          const lo = withCor[b];
          if (!lo || hi.cor <= lo.cor + 0.01) continue;
          const vHi = hi.num.isPercent || hi.pct ? hi.num.val / 100 : hi.num.val;
          const vLo = lo.num.isPercent || lo.pct ? lo.num.val / 100 : lo.num.val;
          const tol =
            (hi.num.isPercent || hi.pct ? hi.num.halfUlp / 100 : hi.num.halfUlp) +
            (lo.num.isPercent || lo.pct ? lo.num.halfUlp / 100 : lo.num.halfUlp) +
            0.005;
          if (vHi > vLo + tol) {
            pushFinding(`cs-mono-tbl:${i}:${r}:${hi.cor}:${lo.cor}`, {
              id: `psych-net-cs-mono-${findings.length + 1}`,
              detector: "psych_network_cs_grid",
              label: `CS-coefficient monotonicity violation (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: rl.slice(0, 220),
              reported: `CS(cor = ${hi.cor}) = ${hi.num.raw}, CS(cor = ${lo.cor}) = ${lo.num.raw}`,
              computed: `CS(cor = ${hi.cor}) ≤ CS(cor = ${lo.cor})`,
              explanation: `Requiring a stricter correlation threshold (cor = ${hi.cor} > ${lo.cor}) cannot yield a larger droppable case proportion (${hi.num.raw} > ${lo.num.raw}).`,
              assumption: "Same centrality index and case-dropping grid across thresholds.",
            });
          }
        }
      }
    }
  }

  const sentences = norm.split(/(?<=[.!?])\s+|\n{2,}/);
  for (const sent of sentences) {
    if (sent.length < 15 || sent.length > 900) continue;
    if (!/\b(?:CS|correlation\s+stability|centrality\s+stability)\b/i.test(sent)) continue;

    for (const m of sent.matchAll(
      /\b(?:CS[-\s]*coefficient|correlation\s+stability\s+coefficient|centrality\s+stability\s+coefficient|CS\s*\(\s*cor\s*=\s*0?\.\d+\s*\)|CS\s*\[\s*[A-Za-z\s-]{2,24}\s*\])\s*(?:(?:for|of)\s+[A-Za-z0-9\s-]{2,65}?)?\s*(?:was|were|is|=|:)\s*(-?\d+(?:\.\d+)?)\s*(%?)/gi,
    )) {
      const full = m[0];
      const valStr = m[1];
      const pctStr = m[2] ?? "";
      if (!valStr) continue;
      const before = sent.slice(Math.max(0, (m.index ?? 0) - 35), m.index ?? 0);
      if (/\b(?:recommended|threshold|cutoff|criteria|criterion|should|below|above|at\s+least|minimum|optimal|preferable|good\s+stability|simulated\s+datasets?)\b/i.test(`${before} ${full}`)) {
        continue;
      }
      const parsed = parseNum(`${valStr}${pctStr}`);
      if (!parsed) continue;
      checkCsValue(
        parsed,
        false,
        "",
        snippetAt(sent, m.index ?? 0, full.length),
        `prose:${valStr}${pctStr}:${m.index ?? 0}`,
      );
    }

    if (
      /\b(?:CS[-\s]*coefficients?|correlation\s+stability|centrality\s+stability|case-?dropping|stability)\b/i.test(
        sent,
      ) &&
      /\b(?:strength|expected\s+influence|bridge|closeness|betweenness|edge|centrality|predictability)\b/i.test(
        sent,
      )
    ) {
      for (const m of sent.matchAll(/\(\s*CS\s*=\s*(-?\d+(?:\.\d+)?)\s*(%?)\s*\)/g)) {
        const valStr = m[1];
        const pctStr = m[2] ?? "";
        if (!valStr) continue;
        const parsed = parseNum(`${valStr}${pctStr}`);
        if (!parsed) continue;
        const before = sent.slice(Math.max(0, (m.index ?? 0) - 45), m.index ?? 0);
        const metricM = before.match(
          /\b(Expected\s+Influence|Bridge\s+Expected\s+Influence|Bridge\s+Strength|Strength(?:\s+centrality)?|Closeness(?:\s+centrality)?|Betweenness(?:\s+centrality)?|Predictability|Edge(?:\s+weights?)?)\s*$/i,
        );
        checkCsValue(
          parsed,
          false,
          metricM?.[1] ?? "",
          snippetAt(sent, m.index ?? 0, m[0].length),
          `paren:${valStr}${pctStr}:${m.index ?? 0}`,
        );
      }
    }

    const corPairs: Array<{ cor: number; num: NumVal; idx: number; len: number }> = [];
    for (const m of sent.matchAll(
      /\bCS\s*\(\s*cor\s*=\s*(0?\.\d+)\s*\)\s*(?:was|is|=|:)\s*(-?\d+(?:\.\d+)?)\s*(%?)/gi,
    )) {
      const cor = Number(m[1]);
      const parsed = parseNum(`${m[2] ?? ""}${m[3] ?? ""}`);
      if (Number.isFinite(cor) && parsed) {
        corPairs.push({ cor, num: parsed, idx: m.index ?? 0, len: m[0].length });
      }
    }
    if (corPairs.length === 2) {
      const a = corPairs[0];
      const b = corPairs[1];
      if (!a || !b) continue;
      const [hi, lo] = a.cor > b.cor ? [a, b] : [b, a];
      if (hi.cor > lo.cor + 0.01) {
        const vHi = hi.num.isPercent ? hi.num.val / 100 : hi.num.val;
        const vLo = lo.num.isPercent ? lo.num.val / 100 : lo.num.val;
        const tol =
          (hi.num.isPercent ? hi.num.halfUlp / 100 : hi.num.halfUlp) +
          (lo.num.isPercent ? lo.num.halfUlp / 100 : lo.num.halfUlp) +
          0.005;
        if (vHi > vLo + tol) {
          pushFinding(`cs-mono-prose:${hi.cor}:${hi.num.raw}:${lo.cor}:${lo.num.raw}`, {
            id: `psych-net-cs-mono-prose-${findings.length + 1}`,
            detector: "psych_network_cs_grid",
            label: "CS-coefficient monotonicity violation",
            severity: "CRITICAL",
            excerpt: snippetAt(sent, Math.min(a.idx, b.idx), Math.abs(b.idx - a.idx) + b.len),
            reported: `CS(cor = ${hi.cor}) = ${hi.num.raw}, CS(cor = ${lo.cor}) = ${lo.num.raw}`,
            computed: `CS(cor = ${hi.cor}) ≤ CS(cor = ${lo.cor})`,
            explanation: `A stricter correlation threshold (cor = ${hi.cor} > ${lo.cor}) cannot produce a higher CS-coefficient (${hi.num.raw} > ${lo.num.raw}).`,
            assumption: "Both CS-coefficients refer to the same centrality metric and network.",
          });
        }
      }
    }
  }

  return findings;
}

export function scanPsychometricsWave10Borsboom(text: string): AdvancedFinding[] {
  return [
    ...scanNetworkDensity(text),
    ...scanNetworkEdgeCentrality(text),
    ...scanNetworkBridgeBounds(text),
    ...scanNetworkCsStability(text),
  ];
}
