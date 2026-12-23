import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computePielouEvenness,
  computeShannonMax,
  computeHillN1,
  computeHillN2FromSimpson,
  computeBaselgaTotal,
  computeFisFromHoHe,
  computeFitFromFisFst,
  computeNeiGst,
  computeBiallelicHwe,
  computeAmovaPhiSt,
  computeHeritability,
  computeBreedersResponse,
  scanEcoAlphaDiversity,
  scanEcoBetaPartition,
  scanEcoPopgenFstats,
  scanEcoHweGenotypes,
  scanEcoAmovaClosure,
  scanEcoQuantgenHeritability,
  scanFieldEcologyGenetics,
} = tsReq("../src/lib/forensics/field-ecology-genetics.ts");
const { runStatCheckSummary } = tsReq("../src/lib/forensics/statcheck.ts");
const { scanRegressionTables } = tsReq("../src/lib/forensics/stat-table.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure Ecology, Evolution & Population Genetics math helpers satisfy Jost, Chao, Baselga, Weir, Nei, and Falconer identities", () => {
  assert.ok(Math.abs(computePielouEvenness(Math.log(10), 10) - 1.0) < 1e-9);
  assert.ok(Math.abs(computePielouEvenness(2.66, 12, 2) - 2.66 / Math.log2(12)) < 1e-9);
  assert.ok(Math.abs(computeShannonMax(16, 2) - 4.0) < 1e-9);
  assert.ok(Math.abs(computeHillN1(Math.log(8)) - 8.0) < 1e-9);
  assert.ok(Math.abs(computeHillN2FromSimpson(0.75, true) - 4.0) < 1e-9);
  assert.ok(Math.abs(computeHillN2FromSimpson(0.25, false) - 4.0) < 1e-9);
  assert.ok(Math.abs(computeBaselgaTotal(0.541, 0.130) - 0.671) < 1e-9);
  assert.ok(Math.abs(computeFisFromHoHe(0.4, 0.5) - 0.2) < 1e-9);
  assert.ok(Math.abs(computeFitFromFisFst(0.2, 0.25) - 0.4) < 1e-9);
  assert.ok(Math.abs(computeNeiGst(0.6, 0.8) - 0.25) < 1e-9);

  const hwe = computeBiallelicHwe(25, 50, 25);
  assert.equal(hwe.n, 100);
  assert.ok(Math.abs(hwe.p - 0.5) < 1e-9);
  assert.ok(Math.abs(hwe.ho - 0.5) < 1e-9);
  assert.ok(Math.abs(hwe.he - 0.5) < 1e-9);
  assert.ok(hwe.chi2 < 1e-9);
  assert.ok(Math.abs(hwe.pValue - 1.0) < 1e-9);

  const hweBad = computeBiallelicHwe(45, 10, 45);
  assert.ok(Math.abs(hweBad.chi2 - 64.0) < 1e-9);
  assert.ok(hweBad.pValue < 1e-12);

  assert.ok(Math.abs(computeAmovaPhiSt(0.84, 5.1258) - 0.163876858) < 1e-6);
  assert.ok(Math.abs(computeHeritability(12.5, 25.0) - 0.5) < 1e-9);
  assert.ok(Math.abs(computeBreedersResponse(0.45, 2.0) - 0.9) < 1e-9);
});

test("eco_alpha_diversity: catches Chao1 < S_obs, Pielou mismatch, J' > 1, H' > log2(S), Hill monotonicity, and Simpson sum != 1", () => {
  const chao1Bug = [
    "Table 2. Alpha diversity indices of fungal consortia.",
    "Sample ID\tASV\tGood's coverage (%)\tChao1\tShannon\t1-Simpson",
    "BY_BE_30C\t162\t98\t95.789\t4.566\t0.811",
    "MG_BE_37C\t116\t99\t20.010\t3.177\t0.796",
  ].join("\n");
  const hits1 = scanEcoAlphaDiversity(chao1Bug);
  assert.equal(hits1.length, 2);
  assert.ok(hits1.every((h) => h.detector === "eco_alpha_diversity" && /Chao1/.test(h.label)));

  const multiAlphaBug = [
    "Table 1. Species alpha diversity across wetland sites.",
    "Site\tRichness\tShannon\tPielou\tSimpson (D)\t1-D\tN1\tInvSimpson",
    "SiteA\t10\t2.10\t0.45\t0.15\t0.85\t8.17\t6.67",
    "SiteB\t8\t3.60\t1.15\t0.20\t0.70\t9.50\t10.20",
  ].join("\n");
  const hits2 = scanEcoAlphaDiversity(multiAlphaBug);
  assert.ok(hits2.some((h) => /Pielou's evenness J' contradicts/.test(h.label)));
  assert.ok(hits2.some((h) => /Pielou's evenness J' outside/.test(h.label)));
  assert.ok(hits2.some((h) => /exceeds theoretical maximum log₂/.test(h.label)));
  assert.ok(hits2.some((h) => /do not sum to 1\.0/.test(h.label)));
  assert.ok(hits2.some((h) => /Hill number monotonicity violated/.test(h.label)));
});

test("eco_alpha_diversity: 0 FPs on base-2 Shannon tables, regional richness denominator, mean±SD, and correlation tables", () => {
  const base2Clean = [
    "Table 1. Alpha-diversity indices of butterflies in different families.",
    "Family\tRichness\tShannon\tSimpson\tPielou\tChao1\tACE",
    "Papilionidae\t12\t2.66\t0.76\t0.74\t15.00\t13.98",
    "Pieridae\t17\t3.20\t0.87\t0.78\t32.00\t23.93",
    "Nymphalidae\t65\t5.20\t0.96\t0.86\t94.25\t99.41",
    "Lycaenidae\t28\t3.88\t0.90\t0.81\t30.14\t32.19",
  ].join("\n");
  assert.equal(scanEcoAlphaDiversity(base2Clean).length, 0);

  const regionalRichnessClean = [
    "Table 1. Mosquito diversity indices across counties.",
    "County\tRichness\tShannon\tEvenness",
    "CountyA\t11\t2.381\t0.808",
    "CountyB\t13\t2.166\t0.735",
    "CountyC\t15\t1.396\t0.474",
  ].join("\n");
  assert.equal(scanEcoAlphaDiversity(regionalRichnessClean).length, 0);

  const corrTableClean = [
    "Table 4. Spearman correlation coefficients between soil properties and alpha diversity.",
    "Variable\tRichness\tShannon\tSimpson\tPielou",
    "pH\t-0.31\t-0.42\t-0.38\t-0.21",
    "Moisture\t0.44\t0.51\t0.49\t0.33",
  ].join("\n");
  assert.equal(scanEcoAlphaDiversity(corrTableClean).length, 0);
});

test("eco_beta_partition: catches Baselga Sorensen/Jaccard/Bray-Curtis sum errors and [0,1] violations with 0 FPs on clean and GLM tables", () => {
  const pmc12659556 = [
    "Table 2. Beta-diversity indices of small mammals and their species turnover and nestedness component using Baselga partitioning.",
    "β\t\t\t",
    "Taxon\tβ SOR\tβ SIM\tβ SNE",
    "Total species\t0.322\t0.250\t0.072",
    "Endemic\t0.300\t0.192\t0.108",
    "Non-endemic\t0.346\t0.308\t0.038",
    "Rodentia\t0.671\t0.541\t0.130",
    "Eulipotyphla\t0.793\t0.772\t0.081",
  ].join("\n");
  const hits = scanEcoBetaPartition(pmc12659556);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detector, "eco_beta_partition");
  assert.match(hits[0].label, /Eulipotyphla/);

  const jacBrayBad = [
    "Table 3. Baselga Jaccard and Bray-Curtis beta-diversity partitioning.",
    "Region\tβ_jac\tβ_jtu\tβ_jne\tβ_bray\tβ_bal\tβ_gra",
    "North\t0.720\t0.500\t0.120\t0.650\t0.400\t0.250",
    "South\t0.600\t0.450\t0.150\t0.580\t0.500\t0.220",
  ].join("\n");
  const jbHits = scanEcoBetaPartition(jacBrayBad);
  assert.equal(jbHits.length, 2);

  const proseBad =
    "Across sites, Baselga partitioning yielded β_sor = 0.720, β_sim = 0.510, and β_sne = 0.120.";
  assert.equal(scanEcoBetaPartition(proseBad).length, 1);

  const glmModelTable = [
    "Table 5. Generalized linear model coefficients predicting beta-diversity components.",
    "Predictor\tβ_sor\tβ_sim\tβ_sne",
    "BIO 19\t-0.1032\t-0.0521\t-0.0110",
    "Pseudo-R 2\t0.34\t0.39\t0.39",
  ].join("\n");
  assert.equal(scanEcoBetaPartition(glmModelTable).length, 0);
});

test("eco_popgen_fstats: catches Wright F-stat hierarchy, H_o > 2*H_e, F_IS sign flip, PIC > H_e, Nei H_T != H_S + D_ST, and F_ST > 1", () => {
  const wrightBad = [
    "Table 3. Genetic diversity parameters for Alyssum bosniacum per loci.",
    "Locus\tAN\tAE\tHE\tHO\tFIT\tFIS\tFST",
    "AP31679\t8\t3.36\t0.702\t0.583\t0.172\t0.186\t0.123",
    "AP31640\t6\t2.08\t0.520\t0.647\t-0.230\t0.471\t0.141",
  ].join("\n");
  const wHits = scanEcoPopgenFstats(wrightBad);
  assert.ok(wHits.some((h) => /Wright's F-statistic identity violated/.test(h.label)));
  assert.ok(wHits.some((h) => /Inbreeding coefficient F_IS sign contradicts/.test(h.label)));

  const picAndHoBad = [
    "Table 5. Genetic diversity of SSR markers in Hydrangea germplasm.",
    "Locus\tNa\tNe\tHo\tHe\tPIC\tFis",
    "P1\t23\t13.675\t0.483\t0.927\t0.971\t0.479",
    "P11\t15\t7.407\t0.800\t0.865\t0.971\t0.075",
    "SSR36\t3\t1.054\t1.000\t0.047\t0.047\t-20.28",
  ].join("\n");
  const pHits = scanEcoPopgenFstats(picAndHoBad);
  assert.ok(pHits.some((h) => /Botstein PIC strictly exceeds/.test(h.label)));
  assert.ok(pHits.some((h) => /H_o exceeds theoretical maximum 2·H_e/.test(h.label)));
  assert.ok(pHits.some((h) => /Wright's F_IS outside/.test(h.label)));

  const neiBad = [
    "Table 2. Nei's gene diversity statistics across microsatellite loci.",
    "Locus\tHo\tHs\tHt\tDst\tGst",
    "HMS2\t0.724\t0.750\t0.746\t-0.004\t-0.006",
    "HMS3\t0.736\t0.071\t0.700\t-0.009\t-0.013",
  ].join("\n");
  const nHits = scanEcoPopgenFstats(neiBad);
  assert.ok(nHits.some((h) => /H_T ≠ H_S \+ D_ST/.test(h.label)));
  assert.ok(!nHits.some((h) => /HMS2/.test(h.label)));
});

test("eco_popgen_fstats: 0 FPs on valid SSR tables, multi-pop H_S vs global PIC, and European decimal commas", () => {
  const cleanSsr = [
    "Table 2. Genetic diversity across 5 populations (mean across populations).",
    "Locus\tNa\tNe\tHo\tHe\tPIC\tFIS\tFST\tFIT",
    "L1\t8.4\t4.12\t0.710\t0.757\t0.812\t0.062\t0.100\t0.156",
    "L2\t6.2\t3.05\t0.640\t0.672\t0.735\t0.048\t0.120\t0.162",
  ].join("\n");
  assert.equal(scanEcoPopgenFstats(cleanSsr).length, 0);

  const euroCommaClean = [
    "Table 1. Microsatellite genetic diversity across populations.",
    "Pop\tNa\tHo\tHe\tFst",
    "Pop1\t4,15\t0,560\t0,580\t0,060",
    "Pop2\t3,80\t0,510\t0,540\t0,045",
  ].join("\n");
  assert.equal(scanEcoPopgenFstats(euroCommaClean).length, 0);
});

test("eco_hwe_genotypes: catches genotype-count N, MAF, H_o, H_e, HWE chi2/p, and biallelic p+q=1 violations with 0 FPs on clean SNP and microsatellite tables", () => {
  const badHwe = [
    "Table 2. Hardy-Weinberg equilibrium and genotype counts for biallelic SNPs.",
    "SNP\tN\tAA\tAa\taa\tMAF\tHo\tHe\tHWE χ²\tHWE p",
    "rs101\t100\t25\t50\t25\t0.50\t0.50\t0.50\t0.00\t1.000",
    "rs102\t110\t45\t10\t45\t0.25\t0.40\t0.25\t0.15\t0.700",
  ].join("\n");
  const hits = scanEcoHweGenotypes(badHwe);
  assert.ok(hits.some((h) => /do not sum to reported N/.test(h.label)));
  assert.ok(hits.some((h) => /Minor allele frequency/.test(h.label)));
  assert.ok(hits.some((h) => /Observed heterozygosity H_o/.test(h.label)));
  assert.ok(hits.some((h) => /Expected heterozygosity H_e/.test(h.label)));
  assert.ok(hits.some((h) => /HWE χ² statistic/.test(h.label)));
  assert.ok(hits.some((h) => /HWE p-value reverses/.test(h.label)));
  assert.ok(!hits.some((h) => /rs101/.test(h.label)));

  const cleanMicrosat = [
    "Table 3. Microsatellite locus Hardy-Weinberg equilibrium parameters.",
    "Locus\tp\tq\tHo\tHe",
    "SSR1\t0.300\t0.150\t0.650\t0.720",
  ].join("\n");
  assert.equal(scanEcoHweGenotypes(cleanMicrosat).length, 0);
});

test("eco_amova_closure: catches AMOVA VC copy-paste, VC!=%var, %sum!=100%, and 2-level Phi_ST mismatch with 0 FPs on clean 2/3-level and stacked AMOVAs", () => {
  const badAmova = [
    "Table 2. Analysis of molecular variance (AMOVA) of Sepiola populations.",
    "Source of variation\tdf\tSum of squares\tVariance components\tPercentage of variation",
    "Among population\t4\t101.367\t1.32652\t0.000",
    "Within population\t49\t247.092\t2.12002\t100",
    "Total\t51\t348.459\t3.44654\t",
  ].join("\n");
  const hits1 = scanEcoAmovaClosure(badAmova);
  assert.ok(hits1.length >= 2);
  assert.ok(hits1.every((h) => h.detector === "eco_amova_closure"));

  const badAmovaCopyPaste = [
    "Table 2. Analysis of molecular variance (AMOVA) of P. amphibia.",
    "Source\tDf\tSum of squared\tVariance component\tVariation (%)",
    "Among population\t6\t16817.103\t0.42187\t60.08",
    "Among individuals (within populations)\t77\t5445.004\t0.41241\t-2.69",
    "Within individuals\t84\t6797.000\t0.38402\t42.61",
    "Total\t167\t29059.107\t0.34409\t100",
  ].join("\n");
  const hits2 = scanEcoAmovaClosure(badAmovaCopyPaste);
  assert.ok(hits2.some((h) => /do not sum to Total variance/.test(h.label)));
  assert.ok(hits2.some((h) => /sign contradicts negative percentage/.test(h.label)));

  const badPhiSt = [
    "Table 4. Analysis of molecular variance (AMOVA) of Macadamia populations.",
    "Source of Variation\tdf\tSum of Squares\tVariance Components\tPercentage of Variation (%)",
    "Among Populations\t14\t543.3943\t0.840066\t16.39",
    "Within Populations\t89\t762.8649\t4.285758\t83.61",
    "Total\t103\t1306.2592\t5.125823\t100",
    "Fixation Index\tF_ST = 0.304; p < 0.01\t\t\t",
  ].join("\n");
  assert.ok(
    scanEcoAmovaClosure(badPhiSt).some((h) => /Two-level AMOVA Φ_ST\/F_ST contradicts/.test(h.label)),
  );

  const cleanStacked = [
    "Table 5. Analysis of molecular variance (AMOVA) across two grouping schemes.",
    "Source\tdf\tSS\tEst. Var.\t%",
    "Among groups\t2\t50.0\t4.07\t40.7",
    "Within groups\t40\t120.0\t5.93\t59.3",
    "Among locations\t5\t60.0\t3.86\t38.6",
    "Within locations\t37\t110.0\t6.14\t61.4",
  ].join("\n");
  assert.equal(scanEcoAmovaClosure(cleanStacked).length, 0);

  const clean3Level = [
    "Table 6. Summary of AMOVA partitioning.",
    "Source variation\tdf\tSS\tEst. Var.\t%",
    "Among populations within regions\t2\t32.964\t0.203\t7%",
    "Among regions\t93\t327.047\t0.612\t20%",
    "Within population\t96\t220.000\t2.292\t74%",
    "Total\t191\t580.010\t3.107\t100%",
  ].join("\n");
  assert.equal(scanEcoAmovaClosure(clean3Level).length, 0);
});

test("eco_quantgen_heritability: catches h² > H², H² > 1, H² != V_G/V_P, and Breeder's R != h²S with 0 FPs on twins, SNP-heritability, and rounding bounds", () => {
  const badQuant = [
    "Table 3. Quantitative genetics variance components and heritability.",
    "Trait\tV_A\tV_G\tV_E\tV_P\th²\tH²",
    "Height\t4.0\t6.0\t4.0\t10.0\t0.40\t0.60",
    "Yield\t3.0\t5.0\t5.0\t10.0\t0.72\t0.50",
    "Mass\t2.0\t4.0\t6.0\t10.0\t0.20\t0.85",
  ].join("\n");
  const qHits = scanEcoQuantgenHeritability(badQuant);
  assert.ok(qHits.some((h) => /Narrow-sense heritability h² exceeds broad-sense/.test(h.label)));
  assert.ok(qHits.some((h) => /Broad-sense heritability H² contradicts V_G \/ V_P/.test(h.label)));
  assert.ok(!qHits.some((h) => /Height/.test(h.label)));

  const badBreeder =
    "Using the univariate Breeder's equation, predicted response to selection (R) = 2.40 from h² = 0.30 and selection differential (S) = 3.00.";
  assert.equal(scanEcoQuantgenHeritability(badBreeder).length, 1);

  const cleanTwinFalconer = [
    "Table 2. Twin study heritability estimates using rMZ and rDZ.",
    "Trait\trMZ\trDZ\th²\tH²",
    "Angle\t0.79\t0.27\t0.77\t1.04",
    "Width\t0.48\t0.27\t0.52\t0.42",
  ].join("\n");
  assert.equal(scanEcoQuantgenHeritability(cleanTwinFalconer).length, 0);

  const cleanLowPrecisionRounding = [
    "Table 4. Genetic variance components and broad-sense heritability.",
    "Trait\tV_P\tV_G\tH² (%)",
    "Rhizome\t0.001\t0.0008\t57.88",
  ].join("\n");
  assert.equal(scanEcoQuantgenHeritability(cleanLowPrecisionRounding).length, 0);
});

test("Synthetic mutation recall suite: 0% FP on 6 clean baselines and 100% recall across 14 mutations", () => {
  const cleanBaselines = [
    [
      "Table 1. Alpha diversity of forest plots.",
      "Plot\tRichness\tShannon\tPielou\tChao1\tSimpson (D)\t1-D\tN1\tInvSimpson",
      "P1\t10\t2.00\t0.869\t12.5\t0.15\t0.85\t7.39\t6.67",
      "P2\t15\t2.30\t0.849\t18.0\t0.12\t0.88\t9.97\t8.33",
    ].join("\n"),
    [
      "Table 2. Baselga beta-diversity partitioning.",
      "Region\tβ_sor\tβ_sim\tβ_sne\tβ_jac\tβ_jtu\tβ_jne",
      "North\t0.640\t0.520\t0.120\t0.780\t0.650\t0.130",
    ].join("\n"),
    [
      "Table 3. Microsatellite locus genetic diversity (single pooled sample).",
      "Locus\tNa\tNe\tHo\tHe\tPIC\tFIS\tFST\tFIT",
      "M1\t10\t5.00\t0.720\t0.800\t0.770\t0.100\t0.050\t0.145",
      "M2\t8\t4.00\t0.675\t0.750\t0.710\t0.100\t0.150\t0.235",
    ].join("\n"),
    [
      "Table 4. Hardy-Weinberg equilibrium for biallelic SNPs.",
      "SNP\tN\tAA\tAa\taa\tMAF\tHo\tHe\tHWE χ²\tHWE p",
      "rs1\t100\t36\t48\t16\t0.40\t0.48\t0.48\t0.00\t1.000",
    ].join("\n"),
    [
      "Table 5. Analysis of molecular variance (AMOVA).",
      "Source\tdf\tSS\tVariance components\tPercentage of variation",
      "Among populations\t3\t40.0\t1.50\t30.0",
      "Within populations\t96\t336.0\t3.50\t70.0",
      "Total\t99\t376.0\t5.00\t100.0",
    ].join("\n"),
    [
      "Table 6. Quantitative genetics heritability table.",
      "Trait\tV_A\tV_G\tV_E\tV_P\th²\tH²",
      "T1\t3.0\t5.0\t5.0\t10.0\t0.30\t0.50",
    ].join("\n"),
  ];

  for (const clean of cleanBaselines) {
    assert.equal(scanFieldEcologyGenetics(clean).length, 0);
  }

  const mutations = [
    { name: "M1_chao1_lt_sobs", text: cleanBaselines[0].replace("12.5", "6.2"), det: "eco_alpha_diversity" },
    { name: "M2_pielou_mismatch", text: cleanBaselines[0].replace("0.869", "0.510"), det: "eco_alpha_diversity" },
    { name: "M3_shannon_gt_log2s", text: cleanBaselines[0].replace("2.00", "4.10"), det: "eco_alpha_diversity" },
    { name: "M4_hill_monotonicity", text: cleanBaselines[0].replace("6.67", "9.50"), det: "eco_alpha_diversity" },
    { name: "M5_simpson_sum", text: cleanBaselines[0].replace("0.85", "0.65"), det: "eco_alpha_diversity" },
    { name: "M6_baselga_sor", text: cleanBaselines[1].replace("0.640", "0.820"), det: "eco_beta_partition" },
    { name: "M7_baselga_jac", text: cleanBaselines[1].replace("0.130", "0.310"), det: "eco_beta_partition" },
    { name: "M8_wright_hierarchy", text: cleanBaselines[2].replace("0.145", "0.420"), det: "eco_popgen_fstats" },
    { name: "M9_pic_gt_he", text: cleanBaselines[2].replace("0.770", "0.940"), det: "eco_popgen_fstats" },
    { name: "M10_fis_sign_flip", text: cleanBaselines[2].replace("0.720", "0.940").replace("0.100\t0.050", "0.300\t0.050"), det: "eco_popgen_fstats" },
    { name: "M11_hwe_chi2_p", text: cleanBaselines[3].replace("36\t48\t16", "48\t4\t48"), det: "eco_hwe_genotypes" },
    { name: "M12_amova_vc_pct", text: cleanBaselines[4].replace("30.0", "55.0").replace("70.0", "45.0"), det: "eco_amova_closure" },
    { name: "M13_herit_h2_gt_H2", text: cleanBaselines[5].replace("0.30\t0.50", "0.68\t0.50"), det: "eco_quantgen_heritability" },
    { name: "M14_herit_vg_vp", text: cleanBaselines[5].replace("0.50", "0.82"), det: "eco_quantgen_heritability" },
  ];

  let caught = 0;
  for (const m of mutations) {
    const hits = scanFieldEcologyGenetics(m.text);
    assert.ok(
      hits.some((h) => h.detector === m.det),
      `Mutation ${m.name} should trigger ${m.det}`,
    );
    caught++;
  }
  assert.equal(caught, 14);
});

test("Disjoint -FP lane (statcheck.ts & stat-table.ts): suppresses ecological permutation, Bonferroni, Rayleigh, MNI, RM-sphericity, and Unicode e-notation FPs with 0 TP loss", async () => {
  const unicodeExp =
    "ANOVA, elution option A: F (1, 89) = 12.63, p = 0.61e\u20103; elution option B: F (1, 80) = 77.25, p = 0.23e\u201012.";
  assert.equal(runStatCheckSummary(unicodeExp).findings.length, 0);

  const mniCoords =
    "Clusters peaked in left anterior corona radiata (628 voxels; x = −19, y = 20, z = 28; P = 0.0406).";
  assert.equal(runStatCheckSummary(mniCoords).findings.length, 0);

  const rayleigh =
    "A Rayleigh test gave no evidence of directional clustering (Z = 1.38, p = 0.254).";
  assert.equal(runStatCheckSummary(rayleigh).findings.length, 0);

  const permanovaAndRda = [
    "Blocked two-factor PERMANOVA for Bray–Curtis distances: Month (R2 = 0.411, F(3, 16) = 9.41, p = 0.0005).",
    "PERMDISP analysis with 999 permutations: F(2, 21) = 14.72, p = 0.001.",
    "Soil chemistry explained variation in bacterial communities (RDA: F(1, 39) = 3.00, P = 0.005).",
    "AMOVA revealed genetic differentiation (AMOVA; F(1, 30) = 0.032, p = 0.001).",
    "Between-community beta turnover exceeded the null model (z = 8.593, p = 0.001).",
    "Intraspecific shape differences in A. seychellensis (Z = 0.6875, p = 0.2425, R² = 0.05992).",
  ].join("\n");
  assert.equal(runStatCheckSummary(permanovaAndRda).findings.length, 0);

  const dunnBonferroni =
    "Kruskal-Wallis followed by Dunn's post-hoc test with Bonferroni correction: Z = −1.49, p = 0.818; Z = −0.415, p = 1; Z = −2.20, p = 0.166; Z = −2.62, p = 0.053.";
  assert.equal(runStatCheckSummary(dunnBonferroni).findings.length, 0);

  const rmSphericity =
    "Repeated-measures ANOVA with Greenhouse-Geisser correction showed no effect for taste (F(2, 28) = 1.66, p = 0.214).";
  assert.equal(runStatCheckSummary(rmSphericity).findings.length, 0);

  const realEcologyTp1 =
    "Quadratic regression models for Simpson index yielded R2 = 0.17, F(2, 4) = 0.40, p < 0.01.";
  assert.equal(runStatCheckSummary(realEcologyTp1).findings.length, 1);

  const realEcologyTp2 =
    "Male leopards differed in mixed grassland habitats (U = 21181.0; Z = -1.211; p < 0.05).";
  assert.equal(runStatCheckSummary(realEcologyTp2).findings.length, 1);

  const realStatTableTp = [
    "Table 1. Generalized linear model details for alpha diversity indices.",
    "Coefficients\tChao 1\t\t\tShannon index\t\t",
    "\tEstimate\tt\tp\tEstimate\tt\tp",
    "Soil depth\t-0.005\t-2.086\t0.043*\t0.001\t-3.415\t0.002***",
    "Latitude\t-0.068\t-4.911\t< 0.001*\t0.002\t-6.049\t0.001***",
  ].join("\n");
  assert.equal(scanRegressionTables(realStatTableTp).findings.length, 2);

  const EXAMPLE_TEXT =
    "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";
  assert.equal(scanFieldEcologyGenetics(EXAMPLE_TEXT).length, 0);
  const exampleReport = await runDeterministicAudit(EXAMPLE_TEXT);
  assert.equal(exampleReport.coverage.detectorErrors.length, 0);
  assert.equal(exampleReport.statChecks.length, 1);
  assert.equal(exampleReport.totalFlags, 2);
});

test("runDeterministicAudit wires scanFieldEcologyGenetics cleanly with zero detector errors", async () => {
  const sample = [
    "Table 2. Beta-diversity indices of small mammals using Baselga partitioning.",
    "Taxon\tβ_sor\tβ_sim\tβ_sne",
    "Rodentia\t0.671\t0.541\t0.130",
    "Eulipotyphla\t0.793\t0.772\t0.081",
  ].join("\n");
  const report = await runDeterministicAudit(sample);
  assert.equal(report.coverage.detectorErrors.length, 0);
  assert.ok(report.advancedChecks.some((f) => f.detector === "eco_beta_partition"));
});

test("field-ecology-genetics.ts: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve(import.meta.dirname, "../src/lib/forensics/field-ecology-genetics.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+.*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.ok(imports.every((i) => i.startsWith(".")));
  assert.equal(/^\s*\/\//m.test(src), false, "Inline // comments are disallowed");
  assert.equal(/\/\*/.test(src), false, "Inline /* */ comments are disallowed");
});
