import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  chiSquareUpperTail,
  computeHigginsI2FromQ,
  computeH2FromI2,
  computeIcc2FromIcc1AndK,
  computeDeffFromIcc1AndK,
  computeDeffFromIcc1AndIcc2,
  computeIcc2FromIcc1AndDeff,
  computeBlandAltmanLoa,
  computeHunterSchmidtCv80,
  scanMetaHeterogeneity,
  scanBlandAltmanAndSrm,
  scanMultilevelIcc,
  scanMokkenAndNetwork,
  scanPsychometricsWave5,
} = tsReq("../src/lib/forensics/psychometrics-wave5.ts");

test("Pure psychometric wave-5 math helpers satisfy textbook identities", () => {
  assert.ok(Math.abs(chiSquareUpperTail(14.16, 3) - 0.002695) < 1e-4);
  assert.ok(Math.abs(chiSquareUpperTail(3.841459, 1) - 0.05) < 1e-4);
  assert.equal(chiSquareUpperTail(0, 5), 1);

  assert.ok(Math.abs(computeHigginsI2FromQ(14.16, 3) - 78.813559) < 1e-4);
  assert.equal(computeHigginsI2FromQ(2.5, 5), 0);
  assert.ok(Math.abs(computeH2FromI2(75) - 4.0) < 1e-9);

  const icc2 = computeIcc2FromIcc1AndK(0.18, 16);
  const deff = computeDeffFromIcc1AndK(0.18, 16);
  assert.ok(Math.abs(icc2 - 2.88 / 3.7) < 1e-9);
  assert.ok(Math.abs(deff - 3.7) < 1e-9);
  assert.ok(Math.abs(computeDeffFromIcc1AndIcc2(0.18, icc2) - deff) < 1e-9);
  assert.ok(Math.abs(computeIcc2FromIcc1AndDeff(0.18, deff) - icc2) < 1e-9);

  const loa = computeBlandAltmanLoa(1.0, 2.0, 1.96);
  assert.ok(Math.abs(loa.lower - -2.92) < 1e-9);
  assert.ok(Math.abs(loa.upper - 4.92) < 1e-9);

  const cv = computeHunterSchmidtCv80(0.4, 0.1);
  assert.ok(Math.abs(cv.lower - 0.271845) < 1e-4);
  assert.ok(Math.abs(cv.upper - 0.528155) < 1e-4);
});

test("psych_meta_heterogeneity: flags Q/p, DL Q/I2, PI inside CI, and p<0.01 with I2=0% while skipping REML and eOR scales", () => {
  const badMeta = [
    "Meta-analysis using DerSimonian and Laird random effects.",
    "Outcome\tk\tSMD (95% CI)\t95% PI\tI 2 (%)\tCochran Q (p)",
    "Pain\t4\t-0.78 (-1.27 to -0.29)\t-2.10 to 0.54\t78.8\t14.16 (0.003)",
    "Anxiety\t4\t-0.50 (-0.90 to -0.10)\t-1.40 to 0.40\t78.8\t14.16 (0.450)",
    "RCT\t9\t1.02 (0.81–1.29)\t0.84–1.24\t32\t11.80 (0.160)",
    "GBR\t8\t0.50 (0.20–0.80)\t-0.10–1.10\t74.11\t44.185 (<0.001)",
  ].join("\n");
  const hits = scanMetaHeterogeneity(badMeta);
  assert.equal(hits.length, 3);
  assert.ok(hits.some((f) => f.label.includes("Anxiety") && f.label.includes("p-value")));
  assert.ok(hits.some((f) => f.label.includes("RCT") && f.label.includes("95% PI narrower")));
  assert.ok(hits.some((f) => f.label.includes("GBR") && f.label.includes("Cochran's Q and df")));

  const badZeroI2 =
    "Meta-analysis results showed Significant heterogeneity (p < 0.01; I 2 = 0%) across k = 7 studies.";
  assert.equal(scanMetaHeterogeneity(badZeroI2).length, 1);

  const validRemlAndEor = [
    "Umbrella meta-analysis with REML in metafor and equivalent odds ratios (eOR).",
    "Outcome\tk\tSMD (95% CI)\t95% PI\tI 2 (%)\tCochran Q (p)",
    "IA\t4\t-0.658 (-1.29 to -0.026)\t(0.002, 57.896)\t88.1\t14.16 (0.003)",
  ].join("\n");
  assert.equal(scanMetaHeterogeneity(validRemlAndEor).length, 0);
});

test("psych_bland_altman_srm: flags LoA asymmetry, SD width errors, and SRM mismatches while skipping non-parametric LoA and ergometers", () => {
  const badBa = [
    "Table 3. Bland-Altman agreement analysis",
    "Subgroup\tn\tBias (%)\tLower LOA (%)\tUpper LOA (%)\tLOA Range",
    "Cardiomyopathy\t21\t−46.4\t−64.0\t−28.8\t35.2",
    "Weight <95th\t27\t−43.8\t−67.5\t20.1\t87.6",
  ].join("\n");
  const hitsBa = scanBlandAltmanAndSrm(badBa);
  assert.equal(hitsBa.length, 1);
  assert.ok(hitsBa[0]?.label.includes("Weight <95th"));

  const badBaSd = [
    "Table 2. Bland-Altman limits of agreement",
    "Variable\tMean Diff (SD)\tLoA lower\tLoA upper",
    "Step time\t-0.002 (0.027)\t-0.055\t0.050",
    "Stride\t0.010 (0.080)\t-0.050\t0.070",
  ].join("\n");
  const hitsSd = scanBlandAltmanAndSrm(badBaSd);
  assert.equal(hitsSd.length, 1);
  assert.ok(hitsSd[0]?.label.includes("Stride"));

  const badProseBa =
    "Bland-Altman analysis for stroke volume had a mean difference of -0.68 mL (LOA: -2.58 to 2.03 mL).";
  assert.equal(scanBlandAltmanAndSrm(badProseBa).length, 1);

  const nonParamBa = [
    "Table 2. Non-parametric Bland-Altman 2.5th and 97.5th percentile limits of agreement",
    "Measure\tBias\tLower LoA\tUpper LoA",
    "Score\t-0.85\t-19.04\t10.39",
  ].join("\n");
  assert.equal(scanBlandAltmanAndSrm(nonParamBa).length, 0);

  const badSrm = [
    "Responsiveness evaluated using Standardized Response Mean (SRM).",
    "Domain\tMean change (SD)\tSRM",
    "Physical\t4.0 (8.0)\t0.50",
    "Mental\t4.0 (8.0)\t1.25",
  ].join("\n");
  const hitsSrm = scanBlandAltmanAndSrm(badSrm);
  assert.equal(hitsSrm.length, 1);
  assert.ok(hitsSrm[0]?.label.includes("Mental"));

  const ergometer = [
    "Table 1. Lode vs SRM ergometer power output",
    "Metric\tMean change (SD)\tSRM",
    "Power\t10 (20)\t898",
  ].join("\n");
  assert.equal(scanBlandAltmanAndSrm(ergometer).length, 0);
});

test("psych_multilevel_icc: flags ICC(1)/ICC(2)/DEFF triangle impossibility, ICC(2)<ICC(1), and variance decomposition mismatch while respecting DEFT=sqrt(DEFF)", () => {
  const badMl = [
    "Table 5. Multilevel aggregation statistics",
    "Note: Design effect was calculated as 1 + (average cluster size - 1) × ICC(1).",
    "Variable\tICC(1)\tICC(2)\tDesign effect",
    "Teacher display\t0.29\t0.72\t2.50",
    "Classroom climate\t0.18\t0.78\t1.95",
    "Need satisfaction\t0.12\t0.73\t2.10",
    "Reversed\t0.35\t0.20\t2.00",
  ].join("\n");
  const hits = scanMultilevelIcc(badMl);
  assert.equal(hits.length, 3);
  assert.ok(hits.some((f) => f.label.includes("Classroom climate")));
  assert.ok(hits.some((f) => f.label.includes("Need satisfaction")));
  assert.ok(hits.some((f) => f.label.includes("Reversed") && f.label.includes("ICC(2) < ICC(1)")));

  const deftConsistent = [
    "Table 2. Aggregation statistics and multilevel justification",
    "Classroom-level construct\tICC(1)\tICC(2)\tDesign effect",
    "Reflective-dialogic classroom climate\t0.18\t0.78\t1.95",
  ].join("\n");
  assert.equal(scanMultilevelIcc(deftConsistent).length, 0);

  const badVar = [
    "Table 2. Multilevel null model variance components",
    "Outcome\tBetween variance\tWithin variance\tICC(1)",
    "Math\t0.20\t0.80\t0.20",
    "Reading\t0.20\t0.80\t0.45",
  ].join("\n");
  const hitsVar = scanMultilevelIcc(badVar);
  assert.equal(hitsVar.length, 1);
  assert.ok(hitsVar[0]?.label.includes("Reading"));

  const shroutFleiss = [
    "Table 3. Inter-rater reliability",
    "Measure\tICC(1,k)\tICC(2,k)",
    "PPT\t0.980\t0.888",
  ].join("\n");
  assert.equal(scanMultilevelIcc(shroutFleiss).length, 0);
});

test("psych_mokken_network: flags Mokken H outside item Hi range and unstandardized |EI| > Strength while skipping z-standardized tables and EI 2", () => {
  const badMokken = [
    "Table 2. Mokken scale analysis Loevinger scalability",
    "Scale and Items\th / h i (95% CI)",
    "Total Scale\t0.78 (0.74–0.82)",
    "Item 1\t0.52 (0.47–0.58)",
    "Item 2\t0.53 (0.48–0.58)",
    "Item 3\t0.56 (0.51–0.61)",
  ].join("\n");
  const hitsMok = scanMokkenAndNetwork(badMokken);
  assert.equal(hitsMok.length, 1);
  assert.ok(hitsMok[0]?.label.includes("Mokken scale H outside"));

  const badNet = [
    "Table 3. Network analysis centrality indices (qgraph)",
    "Node\tStrength\tEI\tEI 2\tPredictability (R 2 )",
    "EE\t1.301\t0.973\t2.29\t0.677",
    "DP\t1.076\t1.450\t2.10\t0.647",
    "PA\t1.004\t0.379\t1.50\t1.250",
  ].join("\n");
  const hitsNet = scanMokkenAndNetwork(badNet);
  assert.equal(hitsNet.length, 2);
  assert.ok(hitsNet.some((f) => f.label.includes("DP") && f.label.includes("Expected Influence")));
  assert.ok(hitsNet.some((f) => f.label.includes("PA") && f.label.includes("predictability")));

  const zStdNet = [
    "Table 4. Network analysis centrality indices",
    "Node\tStrength\tExpected influence",
    "DIS1\t1.246\t1.246",
    "DIS2\t-1.242\t-1.242",
    "DIS3\t0.100\t0.500",
  ].join("\n");
  assert.equal(scanMokkenAndNetwork(zStdNet).length, 0);
});

test("scanPsychometricsWave5 orchestrator and pure-MIT zero-dep source check", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "src/lib/forensics/psychometrics-wave5.ts"),
    "utf8",
  );
  const imports = [...src.matchAll(/^\s*import\s+[\s\S]*?from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.deepEqual(imports, ["./advanced"]);
  assert.equal(scanPsychometricsWave5("").length, 0);
  assert.equal(scanPsychometricsWave5("short text").length, 0);
});
