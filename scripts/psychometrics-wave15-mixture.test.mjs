import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeNaginOcc,
  computeNaginOccInterval,
  scanLcaAveppMatrix,
  scanGbtmOccReplay,
  scanLcaClassPartition,
  scanLcaEntropyDf,
  scanPsychometricsWave15Mixture,
} = tsReq("../src/lib/forensics/psychometrics-wave15-mixture.ts");
const { scanSemFitIndices } = tsReq("../src/lib/forensics/sem-fit.ts");
const { scanMixtureEnumerationTables } = tsReq("../src/lib/forensics/sem-advanced.ts");

test("Pure Wave 15 mixture math helpers satisfy Nagin (2005) OCC exact identity and rounding bounds", () => {
  const occ1 = computeNaginOcc(0.915, 0.451);
  assert.ok(Math.abs(occ1 - 13.099) < 0.02);
  const occPct = computeNaginOcc(91.5, 45.1);
  assert.ok(Math.abs(occPct - occ1) < 1e-9);
  assert.ok(Number.isNaN(computeNaginOcc(1.0, 0.3)));
  assert.ok(Number.isNaN(computeNaginOcc(0.9, 0)));

  const iv = computeNaginOccInterval(0.535, 0.545, 0.1655, 0.1665);
  assert.ok(iv && iv.lo > 5.7 && iv.hi < 6.1);

  const highIv = computeNaginOccInterval(0.985, 1.0, 0.2, 0.21);
  assert.ok(highIv && highIv.hi === Infinity);
});

test("psych_lca_avepp_matrix: flags row-sum != 1, entry > 1, and non-maximal diagonal while passing valid AvePP & LTA matrices", () => {
  const badMatrix = [
    "Table 3. Average latent class probabilities for most likely latent class membership (row) by latent class (column).",
    "Assigned class\tClass 1\tClass 2\tClass 3",
    "Class 1\t0.06\t0.90\t0.04",
    "Class 2\t0.14\t0.89\t0.17",
    "Class 3\t0.02\t0.06\t1.08",
  ].join("\n");
  const hits = scanLcaAveppMatrix(badMatrix);
  assert.ok(hits.every((h) => h.detector === "psych_lca_avepp_matrix"));
  assert.ok(hits.some((h) => /diagonal is not row maximum/.test(h.label)));
  assert.ok(hits.some((h) => /does not sum to 1\.00/.test(h.label)));
  assert.ok(hits.some((h) => /outside \[0, 1\]/.test(h.label)));

  const badLta = [
    "Table 5. Latent transition probabilities from Time 1 to Time 2 (LTA).",
    "Time 1\tClass 1\tClass 2\tClass 3",
    "Class 1\t0.25\t0.60\t0.45",
    "Class 2\t0.10\t0.70\t0.20",
    "Class 3\t0.05\t0.15\t0.80",
  ].join("\n");
  const ltaHits = scanLcaAveppMatrix(badLta);
  assert.equal(ltaHits.length, 1);
  assert.ok(/does not sum to 1\.00/.test(ltaHits[0]?.label ?? ""));

  const cleanText = [
    "Table 3. Average latent class probabilities for most likely latent class membership.",
    "Class\tClass 1\tClass 2\tClass 3",
    "Class 1\t0.92\t0.05\t0.03",
    "Class 2\t0.04\t0.89\t0.07",
    "Class 3\t0.02\t0.06\t0.92",
    "",
    "Table 4. Latent transition probabilities from Time 1 to Time 2 (LTA).",
    "Time 1\tClass 1\tClass 2\tClass 3",
    "Class 1\t0.25\t0.60\t0.15",
    "Class 2\t0.10\t0.70\t0.20",
    "Class 3\t0.05\t0.15\t0.80",
    "",
    "Table 5. Conditional item-response probabilities by latent class.",
    "Indicator\tClass 1\tClass 2\tClass 3",
    "Smoking\t0.85\t0.42\t0.05",
    "Alcohol\t0.91\t0.60\t0.12",
    "Insomnia\t0.74\t0.55\t0.18",
  ].join("\n");
  assert.equal(scanLcaAveppMatrix(cleanText).length, 0);
});

test("psych_gbtm_occ_replay: flags Nagin OCC contradictions, permutations, impossible AvePP, and negative OCC while passing valid GBTM tables", () => {
  const badRowOcc = [
    "Table 2. GBTM model adequacy diagnostics (Nagin, 2005).",
    "Trajectory\tGroup membership probabilities (p)\tP\tAPP\tOCC",
    "1\t0.506\t0.512\t88%\t20.8",
    "2\t0.301\t0.294\t78%\t20.4",
    "3\t0.192\t0.194\t86%\t-2.1",
  ].join("\n");
  const rowHits = scanGbtmOccReplay(badRowOcc);
  assert.equal(rowHits.length, 3);
  assert.ok(rowHits.every((h) => h.detector === "psych_gbtm_occ_replay"));
  assert.ok(rowHits.some((h) => /Non-positive GBTM OCC/.test(h.label)));

  const badPackedPerm = [
    "Table 1. GBTM model selection.",
    "Number of groups\tBIC\tAvePP\tOCC\tGroup Proportion (%)",
    "3\t29477.71\t.923/.934/.876\t151.4/14.8/9.0\t7.31/48.77/43.92",
    "5\t29321.49\t.746/.809/.871/.674/.858\t11.8/8.7/64.4/6.9/143.3\t4.37/38.13/4.48/19.18/33.84",
  ].join("\n");
  const permHits = scanGbtmOccReplay(badPackedPerm);
  assert.ok(permHits.length >= 2);
  assert.ok(permHits.some((h) => h.reported.includes("OCC = 11.8")));
  assert.ok(permHits.some((h) => h.reported.includes("OCC = 143.3")));

  const badAveppShift = [
    "Table 1. 1-6 Group trajectory models evaluation Metrics.",
    "Group\tAvepp(%)\tOCC\tP j (%)\tπ j (%)\tBIC",
    "6Group (2 2 2 2 2 2)\t1641610.96-15102.00-2813.16-3050.89-1014.13-.\t.-.-.-.-.-.\t4.96-18.89-27.15-29.12-11.47-8.42\t99.88-97.23-91.29-92.61-56.79-.\t-2001.80",
  ].join("\n");
  const shiftHits = scanGbtmOccReplay(badAveppShift);
  assert.ok(shiftHits.length >= 4);
  assert.ok(shiftHits.every((h) => /Impossible GBTM AvePP/.test(h.label)));

  const cleanGbtm = [
    "Table 2. Classification quality and fixed-parameter transport.",
    "Database\tClass\tHard n (%)\tModel prob., %\tAvePP\tOCC",
    "MIMIC-IV\tC1\t138 (7.6)\t7.8\t0.939\t181.2",
    "MIMIC-IV\tC2\t822 (45.2)\t45.1\t0.915\t13.1",
    "eICU-CRD\tC2\t380 (32.9)\t45.1\t0.918\t13.6",
    "",
    "Table 3. High-AvePP GBTM model.",
    "Groups\tBIC\tAvePP\tOCC\tGroup membership n (%)",
    "2\t530384.1\t.99;.99\t676.78; 114.59\t821 (15.3%); 4,538 (84.7%)",
    "",
    "Table 4. Transposed GBTM diagnostics.",
    "Metric\tG1\tG2\tG3",
    "p (%)\t37.5\t7.2\t55.3",
    "Average posterior probability (app)\t0.90\t0.95\t0.92",
    "Odds of correct classification (occ)\t15.0\t244.8\t9.3",
  ].join("\n");
  assert.equal(scanGbtmOccReplay(cleanGbtm).length, 0);
});

test("psych_lca_class_partition: flags count sum != N, n/N % mismatch, and share sum != 100% while passing integer counts and [0,1] proportions", () => {
  const badCounts = [
    "Table 3. Model selection goodness-of-fit for GBTM.",
    "Groups\tLog-likelihood\tAIC\tBIC\tEntropy\tGroup membership n (%)",
    "1\t-337,839.8\t675,685.6\t675,713.3\t–\t5,359 (100.0%)",
    "2\t-265,152.8\t530,319.5\t530,384.1\t.99\t821 (15.3%); 4,538 (84.7%)",
    "6\t-193,976.3\t387,998.6\t388,210.8\t.98\t199 (2.2%); 372 (6.9%); 2,648 (49.4%); 464 (8.7%); 1,068 (19.9%); 688 (12.8%)",
  ].join("\n");
  const cntHits = scanLcaClassPartition(badCounts);
  assert.equal(cntHits.length, 2);
  assert.ok(cntHits.every((h) => h.detector === "psych_lca_class_partition"));
  assert.ok(cntHits.some((h) => h.reported.includes("sum to 5439")));
  assert.ok(cntHits.some((h) => h.reported.includes("199 (2.2%)")));

  const badSmallest = [
    "Table 2. Latent class analysis enumeration (N = 500).",
    "Classes\tBIC\tEntropy\tSmallest class n (%)",
    "2\t4200\t0.88\t180 (36.0%)",
    "3\t4100\t0.85\t95 (29.0%)",
  ].join("\n");
  assert.equal(scanLcaClassPartition(badSmallest).length, 1);

  const cleanPartition = [
    "Table 1. Latent profile analysis (N = 3,199).",
    "Model\tAIC\tBIC\tEntropy\tClass size",
    "2-class\t92560.9\t92785.6\t0.886\t1500, 1699",
    "3-class\t89459.2\t89762.8\t0.863\t596, 1199, 1404",
    "",
    "Table 2. Latent profile analysis with [0,1] proportions under (%) header.",
    "Classes\tAIC\tBIC\tEntropy\tClass proportion (%)",
    "2\t27795.2\t28100.8\t0.976\t0.556/0.444",
    "3\t23868.2\t24278.7\t0.986\t0.484/0.414/0.102",
    "",
    "Table 3. Mplus fractional estimated class counts (N = 382).",
    "Classes\tLL\tParams\tBIC\tEntropy\tSmallest class n (%)",
    "1\t-6384.5\t30\t12947.4\t—\t382.0 (100.0)",
    "2\t-5822.8\t61\t12008.2\t0.890\t167.5 (43.9)",
    "3\t-5355.8\t92\t11258.5\t0.943\t44.6 (11.7)",
  ].join("\n");
  assert.equal(scanLcaClassPartition(cleanPartition).length, 0);
});

test("psych_lca_entropy_df: flags pigeonhole smallest-class > 100/K, relative entropy > 1, deviance increase, and p non-increase without duplicating sem_mixture_enumeration", () => {
  const badPigeonholeAndEnt = [
    "In our latent profile analysis, relative entropy = 1.18.",
    "Table 2. Latent profile model fit (N = 600).",
    "Classes\tParams\t-2LL\tBIC\tE_k\tSmallest class (%)",
    "1\t10\t9500.0\t9562.1\t0.000\t100.0%",
    "2\t21\t9100.0\t9230.5\t0.850\t42.0%",
    "3\t32\t9280.0\t9480.0\t1.150\t39.5%",
  ].join("\n");
  const hits = scanLcaEntropyDf(badPigeonholeAndEnt);
  assert.ok(hits.every((h) => h.detector === "psych_lca_entropy_df"));
  assert.ok(hits.some((h) => /pigeonhole ceiling/.test(h.label)));
  assert.ok(hits.some((h) => /deviance \(−2LL\) increased/.test(h.label)));
  assert.ok(hits.some((h) => /entropy outside \[0, 1\]/.test(h.label)));
  assert.ok(hits.some((h) => /in prose/.test(h.label)));

  const semOverlapTable = [
    "Table 1. Mplus latent profile enumeration (N = 500).",
    "Classes\tLL\tAIC\tBIC\tEntropy",
    "1\t-4000.0\t8020.0\t8062.1\t—",
    "2\t-4080.0\t8180.0\t8243.2\t1.12",
  ].join("\n");
  assert.ok(scanMixtureEnumerationTables(semOverlapTable).length >= 2);
  assert.equal(scanLcaEntropyDf(semOverlapTable).length, 0);

  const cleanDiscreteDfAndCovVariants = [
    "Table 1. Discrete LCA (poLCA) with decreasing degrees of freedom df.",
    "Classes\tdf\tBIC\tEntropy",
    "1\t120\t5200\t—",
    "2\t112\t4900\t0.84",
    "3\t104\t4820\t0.86",
    "",
    "Table 2. Varying covariance parameterizations (EEE vs VVV) in tidyLPA.",
    "Model\tParams\t-2LL\tBIC",
    "1-class (VVV)\t20\t4000\t4120",
    "2-class (EEE)\t25\t4050\t4190",
  ].join("\n");
  assert.equal(scanLcaEntropyDf(cleanDiscreteDfAndCovVariants).length, 0);
});

test("sem-fit.ts Wave-15 FP hardening: eliminates verified FP classes while preserving genuine TPs", () => {
  const cleanSemFps = [
    "A Finnish survey had (N = 101,257) while our sample of 568 adolescents completed the LGM.",
    "Variable\tχ 2\tdf\tCFI\tTLI\tRMSEA\tSRMR",
    "3\t3.23\t1\t0.99\t0.96\t0.06\t0.02",
    "",
    "The final matched sample comprised 382 respondents nested within 128 organizations. Notes: N = 128 firms.",
    "Model\tχ²\tdf\tχ²/df\tCFI\tTLI\tRMSEA",
    "Four-factor model\t368.36\t269\t1.37\t0.995\t0.994\t0.031",
    "",
    "Table 2. CFA of the WHO-5 overall and by country (N = 653).",
    "Sample\tn\tχ²\tdf\tCFI\tTLI\tRMSEA",
    "Overall\t653\t20.697\t5\t0.995\t0.990\t0.069",
    "North Macedonia\t331\t16.813\t5\t0.992\t0.983\t0.085",
    "",
    "Table 3. Multiple-group measurement invariance (58 education systems).",
    "Model\tχ²\tdf\tCFI\tTLI\tRMSEA\tSRMR",
    "One-factor: configural\t6,466\t290\t0.974\t0.946\t0.062\t0.034",
    "One-factor: scalar\t50,384\t746\t0.791\t0.835\t0.110\t0.067",
    "",
    "Table 4. CFA with trailing empty χ² diff cell.",
    "Model\tχ²\tdf\tp\tχ²/df\tCFI\tTLI\tRMSEA\tComparison\tχ² Diff test",
    "1\t402.42\t54\t<0.001\t7.45\t0.76\t0.71\t0.17\t–\t",
    "",
    "Table 5. Multi-panel CFA table with subheader reset.",
    "Model\tDropped\tχ²\tdf\tχ²/df\tCFI\tTLI\tRMSEA",
    "Final\tQ1\t317.541\t87\t3.650\t0.940\t0.928\t0.108",
    "Panel B. Competing models\t\t\t\t\t\t\t",
    "Model\tχ²\tdf\tχ²/df\tCFI\tTLI\tRMSEA\tSRMR",
    "One-factor\t615.563\t90\t6.840\t0.864\t0.841\t0.160\t0.090",
    "",
    "Harman's single-factor model was worse (NFI = 0.46; CFI = 0.36; RMSEA = 0.21; SRMR = 0.13). We also employed the common latent factor. The fit indices of the model with the common latent factor (χ2 = 64.25, df = 45, p < 0.05) did not change.",
    "Power analysis showed power of 0.861 to reject the poor-fit hypothesis (H₀: RMSEA = 0.10).",
    "Freeing two residual covariances improved fit, Δχ²(2) = 308.22, p < .001 (CFI = .886, RMSEA = .080).",
    "Table 6. Graded Response Model IRT item fit and Gender DIF.",
    "Item no.\ta\td1\td2\tS-X 2\tdf\tRMSEA\tχ 2\tadj_pvals",
    "18 (R)\t1.115\t3.473\t2.148\t33.94*\t17\t0.036\t4.489\t0.481",
  ].join("\n");
  assert.equal(scanSemFitIndices(cleanSemFps).length, 0);

  const preservedTps = [
    "Table 1. CFA fit indices.",
    "Model\tχ²/df\tRMSEA\tIFI\tCFI\tTLI",
    "Original Model\t4.035\t0.091\t0.799\t0.797\t0.823",
    "Adjusted Model\t2.982\t0.076\t0.921\t0.903\t0.917",
    "",
    "Table 2. Competing CFA factor models.",
    "Model\tχ²\tdf\tCFI\tTLI\tRMSEA",
    "One-Factor Model\t2145.12\t299\t0.824\t0.802\t0.118",
    "Two-Factor Model\t1376.89\t298\t0.941\t0.924\t0.078",
  ].join("\n");
  const tpHits = scanSemFitIndices(preservedTps);
  assert.ok(tpHits.some((h) => h.reported.includes("CFI = 0.797, TLI = 0.823")));
  assert.ok(tpHits.some((h) => h.reported.includes("CFI = 0.903, TLI = 0.917")));
  assert.ok(tpHits.some((h) => h.label.includes("incompatible null-model baselines")));
});

test("psychometrics-wave15-mixture: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve("src/lib/forensics/psychometrics-wave15-mixture.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+[^;]+from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.ok(
    imports.every((spec) => spec?.startsWith("./") || spec?.startsWith("../")),
    `Unexpected non-local imports: ${imports.join(", ")}`,
  );
  assert.equal(/^\s*\/\/|\/\*[\s\S]*?\*\//m.test(src), false, "Inline code comments should not be present");
  assert.equal(scanPsychometricsWave15Mixture("").length, 0);
});
