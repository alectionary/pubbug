import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeCommunalityFromLoadings,
  computeUniquenessFromCommunality,
  computeVariancePctFromSs,
  computeStandardizedAlpha,
  computeMeanInterItemRFromAlpha,
  scanEfaCommunality,
  scanEfaSsVariance,
  scanAlphaMeanInterItemR,
  scanGuttmanAlphaOmega,
} = tsReq("../src/lib/forensics/psychometrics-wave7-revelle.ts");

test("Pure Revelle psychometric math helpers satisfy classical identities", () => {
  assert.ok(Math.abs(computeCommunalityFromLoadings([0.8, 0.3, -0.1]) - 0.74) < 1e-9);
  assert.ok(Math.abs(computeUniquenessFromCommunality(0.74) - 0.26) < 1e-9);
  assert.ok(Math.abs(computeVariancePctFromSs(3.21, 15) - 21.4) < 1e-9);
  assert.ok(Number.isNaN(computeVariancePctFromSs(3.21, 0)));

  assert.ok(Math.abs(computeStandardizedAlpha(7, 0.55) - 0.89534884) < 1e-6);
  assert.ok(Math.abs(computeStandardizedAlpha(37, 0.256) - 0.92717306) < 1e-6);
  assert.ok(Math.abs(computeMeanInterItemRFromAlpha(7, 0.89534884) - 0.55) < 1e-5);
  assert.ok(Number.isNaN(computeStandardizedAlpha(1, 0.5)));
});

test("psych_efa_communality: flags h² + u² != 1, Heywood h² > 1, and orthogonal h² != Σλ² (positive)", () => {
  const badH2U2 = [
    "Table 9. EFA factor coefficients",
    "Item\tFactor loading\tCommunality (h²)\tUniqueness (u²)",
    "M7\t0.817\t0.667\t0.333",
    "M9\t0.780\t0.0609\t0.0391",
    "M11\t0.824\t0.680\t0.320",
  ].join("\n");
  const h2u2Hits = scanEfaCommunality(badH2U2);
  assert.equal(h2u2Hits.length, 1);
  assert.equal(h2u2Hits[0]?.detector, "psych_efa_communality");
  assert.equal(h2u2Hits[0]?.severity, "CRITICAL");
  assert.match(h2u2Hits[0]?.label ?? "", /h² \+ u² = 1/);

  const badOrth = [
    "Table 3. Principal Component Analysis with Varimax rotation",
    "Symptom\tFactor 1\tFactor 2\tFactor 3\tFactor 4\tCommunality (h²)",
    "Appetite\t0.866\t0.102\t0.008\t0.042\t0.762",
    "Weight\t0.854\t0.101\t-0.013\t0.032\t0.741",
    "Sweats\t0.106\t0.739\t0.079\t-0.048\t0.566",
    "Itching\t0.074\t-0.163\t0.616\t-0.422\t0.698",
    "Cough\t-0.030\t0.023\t-0.032\t0.728\t1.142",
  ].join("\n");
  const orthHits = scanEfaCommunality(badOrth);
  assert.equal(orthHits.length, 2);
  assert.ok(orthHits.some((h) => /Itching/.test(h.label) && /0\.590/.test(h.computed)));
  assert.ok(orthHits.some((h) => /Cough/.test(h.label) && /h² > 1/.test(h.label)));
});

test("psych_efa_communality: skips oblique pattern matrices and respects suppressed loading bounds (negative)", () => {
  const cleanOblique = [
    "Table 2. Pattern matrix from EFA with Promax oblique rotation",
    "Item\tFactor 1\tFactor 2\tCommunality",
    "I1\t0.810\t0.120\t0.795",
    "I2\t0.760\t-0.080\t0.510",
    "I3\t0.090\t0.840\t0.820",
    "I4\t0.050\t0.720\t0.690",
  ].join("\n");
  assert.equal(scanEfaCommunality(cleanOblique).length, 0);

  const cleanSuppressed = [
    "Table 3. Varimax PCA loadings (loadings < 0.40 are suppressed)",
    "Item\tPC1\tPC2\tCommunality",
    "Q1\t0.799\t-\t0.776",
    "Q2\t0.772\t-\t0.645",
    "Q3\t-\t0.812\t0.720",
    "Q4\t-\t0.740\t0.630",
  ].join("\n");
  assert.equal(scanEfaCommunality(cleanSuppressed).length, 0);

  // R psych::fa() table with omitted leftmost item header, trailing com column, and space-merged negative loadings
  const cleanPsychFa = [
    "Table 6: EFA Results",
    "PA1\tPA2\tPA3\th2\tu2\tcom",
    "i17\t0.97 -0.11\t0\t0.82\t0.18\t1",
    "i01\t0.66\t0.01\t0.04\t0.48\t0.52\t1",
    "i11\t-0.15\t0.96\t-0.03\t0.72\t0.28\t1",
    "i24\t-0.06\t0.95\t-0.08\t0.75\t0.25\t1",
    "i23\t0.25\t0.12\t0.32\t0.38\t0.62\t2.2",
  ].join("\n");
  assert.equal(scanEfaCommunality(cleanPsychFa).length, 0);

  // Genuine h2 + u2 != 1 error inside the same unlabeled-item psych::fa() layout must still be flagged
  const badPsychFa = [
    "Table 6: EFA Results",
    "PA1\tPA2\tPA3\th2\tu2\tcom",
    "i17\t0.97 -0.11\t0\t0.82\t0.18\t1",
    "i01\t0.66\t0.01\t0.04\t0.48\t0.32\t1",
    "i11\t-0.15\t0.96\t-0.03\t0.72\t0.28\t1",
  ].join("\n");
  const badPsychFaHits = scanEfaCommunality(badPsychFa);
  assert.equal(badPsychFaHits.length, 1);
  assert.match(badPsychFaHits[0]?.label ?? "", /i01/);
});

test("psych_efa_ss_variance: flags cumulative % step errors, Factor 1 mismatch, and orthogonal SS != Σλ² (positive)", () => {
  const badRowCum = [
    "Table 4. Varimax PCA summary",
    "Variance explained (%)\t15.29\t11.69\t10.87\t9.67\t8.56\t7.40\t6.84",
    "Cumulative variance (%)\t15.29\t26.98\t37.85\t47.52\t56.08\t63.48\t75.17",
  ].join("\n");
  const rowHits = scanEfaSsVariance(badRowCum);
  assert.equal(rowHits.length, 1);
  assert.equal(rowHits[0]?.detector, "psych_efa_ss_variance");
  assert.equal(rowHits[0]?.severity, "CRITICAL");
  assert.match(rowHits[0]?.computed ?? "", /70\.32/);

  const badColBlock = [
    "Component\tInitial Eigenvalues\t\t\tExtraction Sums of Square Loadings\t\t",
    "\tTotal\t% of Variance\tCumulative %\tTotal\t% of Variance\tCumulative %",
    "1\t2.46\t30.7\t30.74\t2.46\t30.7\t3.7",
    "2\t1.32\t16.5\t47.3\t1.32\t16.5\t47.3",
  ].join("\n");
  const blkHits = scanEfaSsVariance(badColBlock);
  assert.equal(blkHits.length, 1);
  assert.match(blkHits[0]?.label ?? "", /Factor 1 cumulative/);

  const badSs = [
    "Table 2. Unrotated PCA loadings",
    "Item\tPC1\tPC2",
    "I1\t0.80\t0.10",
    "I2\t0.70\t0.20",
    "I3\t0.10\t0.80",
    "I4\t0.20\t0.70",
    "SS loadings\t2.40\t1.18",
    "Proportion Var\t0.30\t0.30",
  ].join("\n");
  const ssHits = scanEfaSsVariance(badSs);
  assert.ok(ssHits.some((h) => /SS loadings contradicts Σλ²/.test(h.label)));
  assert.ok(ssHits.some((h) => /SS loadings \/ p contradicts/.test(h.label)));
});

test("psych_efa_ss_variance: 0 FPs on valid stacked multi-domain tables and rounded SPSS outputs (negative)", () => {
  const cleanStacked = [
    "Domain\tComponents\tInitial Eigenvalues\t\t\tRotation sums of squared loadings\t\t",
    "\t\tTotal\t% of variance\tCumulative %\tTotal\t% of variance\tCumulative %",
    "Understanding\t1\t5.808\t58.081\t58.081\t4.131\t41.308\t41.308",
    "\t2\t1.017\t10.168\t68.250\t2.694\t26.942\t68.250",
    "Attitude\t1\t3.095\t23.811\t23.811\t2.964\t22.802\t22.802",
    "\t2\t2.877\t22.129\t45.939\t2.962\t22.787\t45.588",
    "\t3\t1.694\t13.034\t58.973\t1.740\t13.385\t58.973",
  ].join("\n");
  assert.equal(scanEfaSsVariance(cleanStacked).length, 0);
});

test("psych_alpha_mean_r: flags α vs k·r̄/(1+(k-1)r̄) contradictions and impossible α > 1 (positive)", () => {
  const badRel = [
    "Table 3. Internal consistency",
    "Dimension\tNo. of items\tCronbach's alpha\tAverage inter-item correlation",
    "Overall\t37\t0.927\t0.256",
    "Subscale A\t7\t0.620\t0.550",
    "Subscale B\t5\t1.140\t0.420",
  ].join("\n");
  const hits = scanAlphaMeanInterItemR(badRel);
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => h.detector === "psych_alpha_mean_r"));
  assert.ok(hits.some((h) => /Subscale A/.test(h.label) && /0\.895/.test(h.computed)));
  assert.ok(hits.some((h) => /Subscale B/.test(h.label) && /α > 1/.test(h.label)));
});

test("psych_alpha_mean_r: 0 FPs on valid reliability tables, IRT slope α, and polychoric correlations (negative)", () => {
  const cleanRel = [
    "Dimension\tNo. of items\tCronbach's alpha\tAverage inter-item correlation",
    "Overall scale\t37\t0.927\t0.256",
    "Self-awareness\t7\t0.895\t0.550",
    "",
    "Table 2. Graded response model IRT discrimination (α) and threshold (b) parameters",
    "Item\tα\tb1\tb2\tb3\tb4",
    "q1\t2.36\t-2.82\t-2.06\t-1.05\t0.30",
    "q2\t2.24\t-3.11\t-2.25\t-0.92\t0.51",
  ].join("\n");
  assert.equal(scanAlphaMeanInterItemR(cleanRel).length, 0);
});

test("psych_guttman_alpha_omega: flags λ₃(α) > λ₂ and large α > ω_t reversals (positive)", () => {
  const badTable = [
    "Table 5. Scale reliability",
    "Scale\tItems\tα Cronbach\tω McDonald\tGuttman's λ2",
    "LCS\t7\t0,82\t0,83\t0,73",
    "STR\t8\t0.92\t0.68\t0.93",
  ].join("\n");
  const hits = scanGuttmanAlphaOmega(badTable);
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => h.detector === "psych_guttman_alpha_omega"));
  assert.ok(hits.some((h) => /LCS/.test(h.label) && /λ₂/.test(h.label)));
  assert.ok(hits.some((h) => /STR/.test(h.label) && /ω_t/.test(h.label)));
});

test("psych_guttman_alpha_omega: 0 FPs on valid Guttman λ1..λ6 SPSS tables, ω_h, and multi-sample tables (negative)", () => {
  const cleanTables = [
    "Table 4. Guttman reliability coefficients",
    "Lambda-1\t0.804",
    "Lambda-2\t0.859",
    "Lambda-3\t0.849",
    "Lambda-4\t0.817",
    "Lambda-6\t0.894",
    "",
    "Table 5. Multi-sample reliability",
    "\tUS\t\t\tCDN\t\t\t",
    "Scale\tM\tSD\tα\tM\tSD\tω\tα",
    "ICN\t4.92\t2.69\t0.26\t5.80\t2.41\t0.08\t-0.04",
    "",
    "Table 6. Bifactor reliability",
    "Scale\tCronbach's α\tMcDonald's ω_h",
    "General\t0.88\t0.71",
  ].join("\n");
  assert.equal(scanGuttmanAlphaOmega(cleanTables).length, 0);
});

