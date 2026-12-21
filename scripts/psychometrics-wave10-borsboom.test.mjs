import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeMaxUndirectedEdges,
  computeMaxDirectedEdges,
  computeNetworkDensity,
  computeNodeStrengthFromRow,
  computeNodeEiFromRow,
  scanNetworkDensity,
  scanNetworkEdgeCentrality,
  scanNetworkBridgeBounds,
  scanNetworkCsStability,
  scanPsychometricsWave10Borsboom,
} = tsReq("../src/lib/forensics/psychometrics-wave10-borsboom.ts");

test("Pure network psychometrics wave-10 math helpers satisfy exact graph identities", () => {
  assert.equal(computeMaxUndirectedEdges(15), 105);
  assert.equal(computeMaxUndirectedEdges(17), 136);
  assert.equal(computeMaxDirectedEdges(15), 210);
  assert.ok(Number.isNaN(computeMaxUndirectedEdges(1)));
  assert.ok(Math.abs(computeNetworkDensity(63, 105) - 0.6) < 1e-12);
  assert.ok(Number.isNaN(computeNetworkDensity(10, 0)));

  const row = [0, 0.354, -0.106, 0.166, -0.116];
  assert.ok(Math.abs(computeNodeStrengthFromRow(row, 0) - 0.742) < 1e-9);
  assert.ok(Math.abs(computeNodeEiFromRow(row, 0) - 0.298) < 1e-9);
});

test("psych_network_density: flags E_max != p(p-1)/2, E > E_max, E+ + E- != E, and D != E/E_max (positive)", () => {
  const badColTable = [
    "Table 2. Network structure metrics (EBICglasso)",
    "Network\tNodes\tPossible edges\tNonzero edges\tPositive edges\tNegative edges\tDensity",
    "Group A\t15\t112\t63\t50\t13\t0.600",
    "Group B\t10\t45\t48\t40\t8\t0.900",
    "Group C\t10\t45\t30\t20\t15\t0.667",
    "Group D\t15\t105\t63\t50\t13\t0.410",
  ].join("\n");
  const colHits = scanNetworkDensity(badColTable);
  assert.ok(colHits.some((h) => /Possible edge count/.test(h.label)));
  assert.ok(colHits.some((h) => /exceeds maximum possible edges/.test(h.label)));
  assert.ok(colHits.some((h) => /Positive \+ negative edges/.test(h.label)));
  assert.ok(colHits.some((h) => /Network density contradicts/.test(h.label)));

  const badRowTable = [
    "With 15 nodes and 105 possible edges, EBICglasso networks were estimated across four classes.",
    "Property\tClass 1\tClass 2",
    "Density\t0.560\t0.364",
    "Non-zero edges\t63\t41",
  ].join("\n");
  const rowHits = scanNetworkDensity(badRowTable);
  assert.equal(rowHits.length, 2);
  assert.ok(rowHits.every((h) => h.detector === "psych_network_density"));

  const badProse =
    "The EBICglasso symptom network had 11 nodes and 43 of 55 possible edges (87.27%) exhibiting non-zero weights, including 30 positive and 18 negative edges.";
  const proseHits = scanNetworkDensity(badProse);
  assert.ok(proseHits.some((h) => /78\.18%/.test(h.computed)));

  const badPosNegProse =
    "The EBICglasso network contained 52 non-zero edges, including 38 positive and 20 negative edges.";
  assert.equal(scanNetworkDensity(badPosNegProse).length, 1);

  const badPossibleProse =
    "The undirected EBICglasso symptom network comprised 16 nodes and 128 possible edges.";
  assert.equal(scanNetworkDensity(badPossibleProse).length, 1);
});

test("psych_network_density: 0 FPs on valid undirected, directed/CLPN, and bipartite networks (negative)", () => {
  const cleanText = [
    "The EBICglasso network only has 78 non-zero edges out of 136 possible edges (57.35%).",
    "Each subgroup network comprised 16 nodes and 120 possible edges.",
    "From T1 to T2 in the cross-lagged panel network (CLPN), 121 of the 225 possible edges (53.78%) were nonzero.",
    "Edge weights are co-occurrence counts; each bipartite graph comprised 18 nodes and up to 72 possible edges (6 × 12).",
    "Network\tNodes\tNonzero edges\tDensity",
    "Full sample\t15\t80\t0.76",
    "Class 1\t36\t214\t0.340",
    "",
    "Property\tGroup 1\tGroup 2",
    "Number of non-zero edges\t231\t186",
    "Network density\t0.569\t0.458",
    "Positive non-zero edges, n\t203\t183",
    "Negative non-zero edges, n\t28\t3",
  ].join("\n");
  assert.equal(scanNetworkDensity(cleanText).length, 0);
});

test("psych_network_edge_centrality: replays symmetric weight matrix to raw Strength and EI (positive)", () => {
  const badPaper = [
    "Table 1. Partial correlation matrix of the EBICglasso network nodes.",
    "\tN1\tN2\tN3\tN4\tN5",
    "N1\t0\t0.300\t-0.100\t0.200\t0",
    "N2\t0.300\t0\t0.250\t0\t0.150",
    "N3\t-0.100\t0.250\t0\t0.100\t-0.050",
    "N4\t0.200\t0\t0.100\t0\t0.400",
    "N5\t0\t0.150\t-0.050\t0.400\t0",
    "",
    "Table 2. Raw node centrality indices.",
    "Node\tStrength\tExpected Influence",
    "N1\t0.950\t0.400",
    "N2\t0.700\t0.700",
    "N3\t0.500\t0.520",
    "N4\t0.700\t0.700",
    "N5\t0.600\t0.500",
  ].join("\n");
  const hits = scanNetworkEdgeCentrality(badPaper);
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => h.detector === "psych_network_edge_centrality" && h.severity === "CRITICAL"));
  assert.ok(hits.some((h) => /Node Strength/.test(h.label) && /N1/.test(h.label) && /0\.600/.test(h.computed)));
  assert.ok(hits.some((h) => /Expected Influence/.test(h.label) && /N3/.test(h.label) && /0\.200/.test(h.computed)));
});

test("psych_network_edge_centrality: 0 FPs on matching raw tables, z-scored tables, and zero-order correlation matrices (negative)", () => {
  const cleanPaper = [
    "Table 1. Partial correlation matrix of the EBICglasso network nodes.",
    "\tN1\tN2\tN3\tN4\tN5",
    "N1\t0\t0.300\t-0.100\t0.200\t0",
    "N2\t0.300\t0\t0.250\t0\t0.150",
    "N3\t-0.100\t0.250\t0\t0.100\t-0.050",
    "N4\t0.200\t0\t0.100\t0\t0.400",
    "N5\t0\t0.150\t-0.050\t0.400\t0",
    "",
    "Table 2. Raw node centrality indices.",
    "Node\tStrength\tExpected Influence",
    "N1\t0.600\t0.400",
    "N2\t0.700\t0.700",
    "N3\t0.500\t0.200",
    "N4\t0.700\t0.700",
    "N5\t0.600\t0.500",
    "",
    "Table 3. Standardized centrality indices.",
    "Node\tStrength\tExpected Influence",
    "N1\t-0.25\t-0.10",
    "N2\t1.10\t1.20",
    "N3\t-1.30\t-1.40",
    "N4\t1.10\t1.20",
    "N5\t-0.65\t-0.90",
  ].join("\n");
  assert.equal(scanNetworkEdgeCentrality(cleanPaper).length, 0);

  const pearsonMatrix = [
    "Table 1. Pearson correlation matrix.",
    "\tN1\tN2\tN3\tN4",
    "N1\t1.000\t0.500\t0.400\t0.300",
    "N2\t0.500\t1.000\t0.450\t0.350",
    "N3\t0.400\t0.450\t1.000\t0.250",
    "N4\t0.300\t0.350\t0.250\t1.000",
    "",
    "Node\tStrength",
    "N1\t0.40",
    "N2\t0.35",
    "N3\t0.50",
    "N4\t0.20",
  ].join("\n");
  assert.equal(scanNetworkEdgeCentrality(pearsonMatrix).length, 0);
});

test("psych_network_bridge_bound: flags raw |Bridge EI| > Bridge Strength, Bridge Strength > Total Strength, and negative raw Bridge Strength (positive)", () => {
  const badBridgeTable = [
    "Table 2. Unstandardized raw centrality and bridge centrality indices.",
    "Node\tStrength\tBridge strength\tBridge expected influence (1-step)",
    "A1\t0.854\t0.051\t0.420",
    "A2\t0.145\t0.416\t0.016",
    "A3\t0.685\t0.199\t0.199",
    "A4\t0.507\t0.300\t0.300",
    "A5\t0.911\t0.143\t0.143",
    "A6\t0.816\t0.208\t0.208",
  ].join("\n");
  const hits = scanNetworkBridgeBounds(badBridgeTable);
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => h.detector === "psych_network_bridge_bound" && h.severity === "CRITICAL"));
  assert.ok(hits.some((h) => /\|Bridge EI\| exceeds Bridge Strength/.test(h.label) && /A1/.test(h.label)));
  assert.ok(hits.some((h) => /Bridge Strength exceeds Total Strength/.test(h.label) && /A2/.test(h.label)));

  const badNegRaw = [
    "Table 3. Raw unstandardized bridge strength values.",
    "Node\tBridge strength (raw)",
    "N1\t0.52",
    "N2\t0.48",
    "N3\t0.61",
    "N4\t0.55",
    "N5\t0.44",
    "N6\t-0.18",
  ].join("\n");
  const negHits = scanNetworkBridgeBounds(badNegRaw);
  assert.equal(negHits.length, 1);
  assert.match(negHits[0]?.label ?? "", /Negative raw Bridge Strength/);
});

test("psych_network_bridge_bound: 0 FPs on valid raw, z-scored Strength + raw Bridge, multi-panel, and 2-step bridge tables (negative)", () => {
  const cleanTables = [
    "Table 1. Raw centrality and bridge centrality.",
    "Nodes\tStrength\tExpected influence\tBridge strength\tBridge expected influence",
    "SRE\t0.854\t0.854\t0.051\t0.051",
    "E3\t0.685\t0.685\t0.199\t0.200",
    "VE\t0.145\t0.145\t0.016\t0.016",
    "",
    "Table 2. Z-scored Strength with raw Bridge Strength.",
    "Label\tStrength\tBridge Strength",
    "PPC\t0.274\t0.031",
    "PREOC\t-0.029\t0.058",
    "DECEP\t-1.455\t0.000",
    "",
    "Table 3. Multi-timepoint bridge centrality.",
    "Variable\tT1\t\tT2\t\tT3\t",
    "\tBridge strength\tBridge expected influence\tBridge strength\tBridge expected influence\tBridge strength\tBridge expected influence",
    "CSE1\t0.26\t-0.26\t0.19\t-0.14\t0.30\t-0.30",
    "CSE3\t0.10\t-0.10\t0.07\t-0.07\t0.13\t-0.13",
    "",
    "Table 4. Unlabeled 2-step bridge expected influence.",
    "Index\tBridge strength\tBridge expected influence",
    "N1\t0.85\t1.58",
    "N2\t0.82\t1.29",
    "N3\t0.66\t1.07",
    "N4\t0.71\t1.10",
  ].join("\n");
  assert.equal(scanNetworkBridgeBounds(cleanTables).length, 0);
});

test("psych_network_cs_grid: flags CS outside [0, 1], monotonicity violations, and bootnet ceiling violations (positive)", () => {
  const badCs = [
    "Network stability was evaluated using the bootnet package.",
    "Measure\tCS(cor = 0.5)\tCS(cor = 0.7)",
    "Strength\t0.42\t0.67",
    "Expected influence\t0.75\t1.15",
    "Closeness\t0.50\t-0.12",
    "",
    "Strength centrality (CS = 0.85) and bridge strength (CS = 0.90) both exceeded 0.75 for excellent stability.",
    "Case-dropping stability showed Expected Influence (CS = 0.98) remained robust.",
  ].join("\n");
  const hits = scanNetworkCsStability(badCs);
  assert.ok(hits.every((h) => h.detector === "psych_network_cs_grid"));
  assert.ok(hits.some((h) => h.severity === "CRITICAL" && /monotonicity/.test(h.label)));
  assert.ok(hits.some((h) => h.severity === "CRITICAL" && /1\.15/.test(h.reported)));
  assert.ok(hits.some((h) => h.severity === "CRITICAL" && /-0\.12/.test(h.reported)));
  assert.ok(hits.some((h) => h.severity === "HIGH" && /0\.85/.test(h.reported)));
  assert.ok(hits.some((h) => h.severity === "HIGH" && /0\.98/.test(h.reported)));
});

test("psych_network_cs_grid: 0 FPs on valid CS values, discrete 0.751 rounding, and custom caseMax (negative)", () => {
  const cleanDefault = [
    "Case-dropping bootstrap was conducted using bootnet.",
    "Measure\tCS(cor = 0.5)\tCS(cor = 0.7)",
    "Strength\t0.75\t0.67",
    "Expected influence\t0.751\t0.751",
    "The CS coefficient for strength was 0.751, exceeding the recommended threshold of 0.50.",
  ].join("\n");
  assert.equal(scanNetworkCsStability(cleanDefault).length, 0);

  const cleanCustomMax = [
    "Case-dropping bootstrap was run in bootnet with caseMax = 0.90.",
    "The CS-coefficient for strength centrality was 0.85.",
  ].join("\n");
  assert.equal(scanNetworkCsStability(cleanCustomMax).length, 0);
});

test("psychometrics-wave10-borsboom: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve("src/lib/forensics/psychometrics-wave10-borsboom.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+[^;]+from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.ok(
    imports.every((spec) => spec?.startsWith("./") || spec?.startsWith("../")),
    `Unexpected non-local imports: ${imports.join(", ")}`,
  );
  assert.equal(/^\s*\/\//m.test(src), false, "Inline // comments must not be present");
  assert.equal(/\/\*/.test(src), false, "Block /* */ comments must not be present");
  assert.equal(scanPsychometricsWave10Borsboom("").length, 0);
});
