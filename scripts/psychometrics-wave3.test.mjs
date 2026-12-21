import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeEtsDeltaMh,
  computeAlphaMhFromDelta,
  computeSpearmanBrown,
  computeDisattenuatedR,
  computeThorndikeCase2,
  computeRelativeOmega,
  scanDifMantelHaenszel,
  scanSplitHalfSpearmanBrown,
  scanBifactorIndices,
  scanDisattenuationAndRange,
  scanPsychometricsWave3,
} = tsReq("../src/lib/forensics/psychometrics-wave3.ts");

test("Pure psychometric wave-3 math helpers satisfy textbook identities", () => {
  // Holland & Thayer (1988) ETS Δ_MH = -2.35 ln(α_MH)
  const dMh = computeEtsDeltaMh(2.0);
  assert.ok(Math.abs(dMh - -2.35 * Math.log(2.0)) < 1e-9);
  assert.ok(Math.abs(computeAlphaMhFromDelta(dMh) - 2.0) < 1e-9);
  assert.ok(Number.isNaN(computeEtsDeltaMh(0)));

  // Spearman-Brown prophecy r_SB = 2 r / (1 + r)
  assert.ok(Math.abs(computeSpearmanBrown(0.769, 2) - 0.86941775) < 1e-6);
  assert.ok(Math.abs(computeSpearmanBrown(0.815, 2) - 0.89807163) < 1e-6);
  assert.ok(Number.isNaN(computeSpearmanBrown(0.5, 0)));

  // Spearman (1904) attenuation correction
  assert.ok(Math.abs(computeDisattenuatedR(0.4, 0.8, 0.8) - 0.5) < 1e-9);
  assert.ok(Number.isNaN(computeDisattenuatedR(0.4, 1.2, 0.8)));

  // Thorndike (1949) Case II range restriction (u = 0.5 -> U = 2)
  const rUnrest = computeThorndikeCase2(0.3, 0.5);
  assert.ok(rUnrest > 0.5 && rUnrest < 0.6);

  // Bifactor Relative Omega = ω_H / ω
  assert.ok(Math.abs(computeRelativeOmega(0.85, 0.93) - 0.91397849) < 1e-6);
  assert.ok(Number.isNaN(computeRelativeOmega(0.5, 0)));
});

test("psych_dif_mantel_haenszel: flags α_MH <-> Δ_MH contradictions and ETS A/B/C violations (positive)", () => {
  const badTable = [
    "Table 2. Mantel-Haenszel DIF analysis",
    "Item\tα_MH\tΔ_MH\tETS",
    "Item 1\t2.00\t-1.63\tC",
    "Item 2\t2.00\t-0.71\tA",
    "Item 3\t1.35\t-0.71\tC",
    "Item 4\t1.20\t-0.43\tB",
  ].join("\n");
  const hits = scanDifMantelHaenszel(badTable);
  // Item 2: wrong base-10 log (-2.35*log10(2)=-0.71 instead of -1.63); Item 3: C with |Δ|=0.71; Item 4: B with |Δ|=0.43
  assert.equal(hits.length, 3);
  assert.ok(hits.every((h) => h.detector === "psych_dif_mantel_haenszel"));
  assert.ok(hits.some((h) => /Item 2/.test(h.label) && /1\.629/.test(h.computed)));
  assert.ok(hits.some((h) => /category C/.test(h.label)));
  assert.ok(hits.some((h) => /category B/.test(h.label)));

  const badProse =
    "For Item 9, Mantel-Haenszel odds ratio was 2.50 with ETS delta = -0.94.";
  assert.equal(scanDifMantelHaenszel(badProse).length, 1);
});

test("psych_dif_mantel_haenszel: 0 FPs on valid PMC13816731 and multi-dataset PMC12842562 tables (negative)", () => {
  const cleanTable = [
    "Table 3. Mantel-Haenszel DIF results",
    "Test\tItem\tMH χ²\tAdj. p\tΔMH\tES",
    "Short form\tr3\t1.935\t0.274\t2.389\tC",
    "Short form\tr6\t0.865\t0.453\t−1.409\tB",
    "Short form\tr9\t10.018\t0.014\t−4.886\tC",
    "",
    "Item\t|ΔMH|\tETS\t|ΔMH|\tETS",
    "Q1\t0.42\tA\t1.65\tC",
    "Q2\t1.20\tB\t1.75\tB",
  ].join("\n");
  assert.equal(scanDifMantelHaenszel(cleanTable).length, 0);
});

test("psych_split_half_sb: flags Spearman-Brown < r_half and exact formula contradictions (positive)", () => {
  const badColTable = [
    "Scale\tCorrelation between forms\tSpearman-Brown coefficient",
    "Scale A\t0.769\t0.869",
    "Scale B\t0.720\t0.650",
    "Scale C\t0.600\t0.890",
  ].join("\n");
  const hits = scanSplitHalfSpearmanBrown(badColTable);
  assert.equal(hits.length, 2);
  assert.ok(hits.some((h) => h.severity === "CRITICAL" && /< half-test/.test(h.label)));
  assert.ok(hits.some((h) => /contradicts split-half/.test(h.label)));

  const badSpssRows = [
    "Reliability Statistics",
    "Correlation Between Forms\t\t\t0.716",
    "Spearman–Brown Coefficient\tEqual Length\t\t0.920",
  ].join("\n");
  assert.equal(scanSplitHalfSpearmanBrown(badSpssRows).length, 1);

  const badProse =
    "The correlation between forms was 0.680 and the equal-length Spearman-Brown coefficient was 0.590.";
  assert.equal(scanSplitHalfSpearmanBrown(badProse).length, 1);
});

test("psych_split_half_sb: 0 FPs on valid SPSS Reliability Statistics outputs and unequal-length notes (negative)", () => {
  const cleanSpss = [
    "Reliability Statistics",
    "Correlation Between Forms\t\t\t0.769\t0.679",
    "Spearman–Brown Coefficient\tEqual Length\t\t0.869\t0.809",
    "\tUnequal Length\t\t0.869\t0.809",
    "",
    "Correlation Between Forms = 0.815\tEqual Length Spearman-Brown = 0.898",
  ].join("\n");
  assert.equal(scanSplitHalfSpearmanBrown(cleanSpss).length, 0);
});

test("psych_bifactor_omega: flags ω_H > ω and Relative Omega contradictions (positive)", () => {
  // Modeled on PMC13582241 (PUC accidentally pasted into General Relative ω)
  const badDueberRows = [
    "Table 4. Bifactor psychometric indices",
    "Index\tGeneral\tVC\tVS",
    "ω\t0.930\t0.857\t0.744",
    "ω H / ω HS\t0.850\t0.230\t0.208",
    "Relative ω\t0.819\t0.269\t0.279",
    "PUC\t0.819",
  ].join("\n");
  const dueberHits = scanBifactorIndices(badDueberRows);
  assert.equal(dueberHits.length, 1);
  assert.equal(dueberHits[0]?.detector, "psych_bifactor_omega");
  assert.equal(dueberHits[0]?.severity, "CRITICAL");
  assert.match(dueberHits[0]?.computed ?? "", /0\.914/);

  const badColTable = [
    "Bifactor model summary",
    "Scale\tOmega total\tOmega_H\tRelative Omega",
    "Total\t0.820\t0.890\t0.850",
  ].join("\n");
  const colHits = scanBifactorIndices(badColTable);
  assert.equal(colHits.length, 1);
  assert.match(colHits[0]?.label ?? "", /ω_H exceeds ω/);
});

test("psych_bifactor_omega: 0 FPs on valid bifactor tables and Absolute Difference columns like PMC13653943 (negative)", () => {
  const cleanBifactor = [
    "Panel C: Bifactor Index Comparison (Schmid-Leiman vs Bifactor CFA)",
    "Index\tSchmid-Leiman (psych)\tBifactor CFA\tAbsolute Difference",
    "Omega total\t.982\t.987\t.005",
    "Omega hierarchical\t.699\t.910\t.211",
    "ECV\t.712\t.923\t.211",
    "",
    "Index\tGeneral\tFactor 1\tFactor 2",
    "ω\t0.81\t0.95\t0.94",
    "ω h\t0.02\t0.03\t0.39",
  ].join("\n");
  assert.equal(scanBifactorIndices(cleanBifactor).length, 0);
});

test("psych_disattenuation: flags shrinking or sign-flipped disattenuated r and passes valid corrections (positive + negative)", () => {
  const badTable = [
    "Pair\tObserved r\tDisattenuated r",
    "A-B\t0.42\t0.54",
    "C-D\t0.52\t0.38",
    "E-F\t0.45\t-0.55",
  ].join("\n");
  const hits = scanDisattenuationAndRange(badTable);
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => h.detector === "psych_disattenuation" && h.severity === "CRITICAL"));

  const badProse =
    "Observed correlation was r = 0.48 (disattenuated r = 0.35) between the two scales.";
  assert.equal(scanDisattenuationAndRange(badProse).length, 1);

  const cleanProse =
    "At T0, correlations ranged from ρ = 0.06 (disattenuated ρ = 0.08) to ρ = 0.18 (disattenuated ρ = 0.21).";
  assert.equal(scanDisattenuationAndRange(cleanProse).length, 0);
});

test("psychometrics-wave3: pure MIT TypeScript with zero external package imports", () => {
  const srcPath = path.resolve("src/lib/forensics/psychometrics-wave3.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+[^;]+from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.ok(
    imports.every((spec) => spec?.startsWith("./") || spec?.startsWith("../")),
    `Unexpected non-local imports: ${imports.join(", ")}`,
  );
  assert.equal(scanPsychometricsWave3("").length, 0);
});
