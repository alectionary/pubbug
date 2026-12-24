import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeWaterBinderRatio,
  computeCarnotEfficiency,
  computeCarnotCopHeating,
  computeCarnotCopCooling,
  computeSolarFillFactor,
  computeSolarPcePercent,
  computeSafetyFactor,
  computeElasticModulus,
  computeFoldChangeFromLog2Fc,
  computeGwasNegLog10P,
  computeGwasWaldP,
  computeOraFoldEnrichment,
  scanConcreteMixClosure,
  scanThermalEnergyBounds,
  scanMechanicalLcaClosure,
  scanOmicsDegFdrClosure,
  scanOmicsGwasZPReplay,
  scanOmicsOraEnrichment,
  scanFieldEngOmics,
} = tsReq("../src/lib/forensics/field-eng-omics.ts");

const { scanFieldPsychometricsCapstone } = tsReq(
  "../src/lib/forensics/field-psychometrics-capstone.ts",
);
const { scanIndustrialEngineering } = tsReq(
  "../src/lib/forensics/field-industrial-eng.ts",
);
const { scanPsychometricsWave13Icc } = tsReq(
  "../src/lib/forensics/psychometrics-wave13-icc.ts",
);
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure Engineering & Omics math helpers satisfy exact physical and statistical identities", () => {
  assert.ok(Math.abs(computeWaterBinderRatio(180, 300, 100) - 0.45) < 1e-9);
  assert.ok(Math.abs(computeCarnotEfficiency(300, 600) - 0.5) < 1e-9);
  assert.ok(Math.abs(computeCarnotCopHeating(273.15, 313.15) - 313.15 / 40) < 1e-9);
  assert.ok(Math.abs(computeCarnotCopCooling(273.15, 313.15) - 273.15 / 40) < 1e-9);
  assert.ok(Math.abs(computeCarnotCopHeating(273.15, 313.15) - (computeCarnotCopCooling(273.15, 313.15) + 1)) < 1e-9);
  assert.ok(Math.abs(computeSolarFillFactor(21.12, 1.1, 24.0) - 0.8) < 1e-9);
  assert.ok(Math.abs(computeSolarPcePercent(1.1, 24.0, 0.8, 100) - 21.12) < 1e-9);
  assert.ok(Math.abs(computeSafetyFactor(250, 100) - 2.5) < 1e-9);
  assert.ok(Math.abs(computeElasticModulus(200, 0.001) - 200000) < 1e-9);
  assert.ok(Math.abs(computeFoldChangeFromLog2Fc(2, false) - 4) < 1e-9);
  assert.ok(Math.abs(computeFoldChangeFromLog2Fc(-2, false) - 0.25) < 1e-9);
  assert.ok(Math.abs(computeFoldChangeFromLog2Fc(-2, true) - -4) < 1e-9);
  assert.ok(Math.abs(computeGwasWaldP(1.95996398454) - 0.05) < 1e-4);
  assert.ok(Math.abs(computeGwasNegLog10P(9.42) - 20.349) < 0.02);
  assert.ok(Math.abs(computeOraFoldEnrichment(12, 150, 200, 20000) - 8.0) < 1e-9);
});

test("1. eng_concrete_mix_closure: catches w/c & w/b mismatches, impossible w/b, and Total mass mismatch while passing valid SCM and geopolymer mixes", () => {
  const badMix = [
    "Table 4. Mix proportion of pervious concrete (kg/m3).",
    "No.\tw/c\tCement (kg/m3)\tWater (kg/m3)\tCrushed Granite (kg/m3)\tTotal (kg/m3)",
    "PC20_0.25\t0.25\t480\t120\t1522\t2122",
    "PC20_0.30\t0.30\t441\t132\t1522\t2095",
    "PC15_0.33\t0.33\t498\t120\t1522\t2140",
    "PC15_0.35\t0.35\t483\t132\t1522\t2480",
    "PC_BAD\t-0.10\t400\t160\t1500\t2060",
  ].join("\n");
  const hits = scanConcreteMixClosure(badMix);
  assert.ok(hits.some((h) => /PC15_0\.33/.test(h.label)));
  assert.ok(hits.some((h) => /Total \(PC15_0\.35\)/.test(h.label)));
  assert.ok(hits.some((h) => /Impossible concrete w\/c/.test(h.label)));
  assert.ok(hits.every((h) => h.detector === "eng_concrete_mix_closure"));

  const cleanMixes = [
    "Table 1. Concrete mix proportions with SCMs and superplasticizer (kg/m3).",
    "Mix\tw/b\tCement (kg/m3)\tFly Ash (kg/m3)\tVolcanic Ash (kg/m3)\tWater (kg/m3)\tSP (kg/m3)\tSand (kg/m3)\tGravel (kg/m3)",
    "M1\t0.45\t320\t80\t0\t180\t4\t720\t1080",
    "M2\t0.50\t297.5\t0\t52.5\t175\t3\t750\t1050",
    "",
    "Table 2. Geopolymer alkali-activated concrete mix (NaOH and Na2SiO3).",
    "Mix\tw/b\tCement\tFly Ash\tWater",
    "GP1\t0.35\t0\t400\t100",
    "",
    "Table 3. Descriptive statistics of concrete ML training dataset.",
    "Split\tStat\tW/B\tCement\tWater\tFA\tCA\tCS (MPa)",
    "Training data\tCount\t400\t400\t400\t400\t400\t400",
    "\t25%\t0.27\t391\t149.6\t542.75\t995.75\t47.48",
    "\t50%\t0.30\t489\t179.0\t617.00\t1132.50\t56.42",
  ].join("\n");
  assert.equal(scanConcreteMixClosure(cleanMixes).length, 0);
});

test("2. eng_thermal_energy_bounds: catches PV PCE/FF contradictions, Carnot violations, and COP_h < COP_c while passing valid PV, indoor light, heat pump COP > 1, and LHV boilers", () => {
  const badThermal = [
    "Solar cells were evaluated under standard AM 1.5G (100 mW/cm2) illumination.",
    "Table 1. Photovoltaic performance of SnS solar cells.",
    "Device\tV_oc (V)\tJ_sc (mA/cm2)\tFF (%)\tPCE (%)",
    "Ref A\t0.820\t34.75\t83.6\t23.82",
    "Ref B\t1.002\t32.00\t84.2\t27.00",
    "Broken Copy\t0.887\t25.65\t85.6\t25.65",
    "Bad FF\t1.05\t22.0\t112.5\t25.9",
    "",
    "Table 2. Organic Rankine cycle thermal efficiency.",
    "Case\tT_h (K)\tT_c (K)\tThermal efficiency (%)",
    "ORC-1\t500\t300\t28.5",
    "ORC-Carnot\t500\t300\t55.0",
    "ORC-Over100\t600\t300\t125.0",
    "",
    "Table 3. Reversible vapor-compression heat pump cycle.",
    "Mode\tT_h (K)\tT_c (K)\tCOP_h\tCOP_c",
    "BadOrd\t320\t280\t3.20\t3.90",
    "BadCarnot\t320\t280\t12.50\t11.50",
  ].join("\n");
  const hits = scanThermalEnergyBounds(badThermal);
  assert.ok(hits.some((h) => /Broken Copy/.test(h.label)));
  assert.ok(hits.some((h) => /Fill Factor outside/.test(h.label)));
  assert.ok(hits.some((h) => /Carnot limit/.test(h.label)));
  assert.ok(hits.some((h) => /outside \[0, 100%\]/.test(h.label)));
  assert.ok(hits.some((h) => /Heating COP is less than Cooling COP/.test(h.label)));
  assert.ok(hits.some((h) => /COP exceeds Carnot/.test(h.label)));
  assert.ok(hits.every((h) => h.detector === "eng_thermal_energy_bounds"));

  const cleanThermal = [
    "Table 1. Perovskite solar cells under AM 1.5G (100 mW/cm2) with decimal FF in (%) header.",
    "Device\tV_oc (V)\tJ_sc (mA/cm2)\tFF (%)\tPCE (%)",
    "Cell A\t0.706\t15.82\t0.586\t6.54",
    "Cell B\t1.10\t24.00\t80.0\t21.12",
    "",
    "Table 2. Condensing boiler LHV thermal efficiency and heat pump COP.",
    "Unit\tThermal efficiency (%)\tCOP",
    "Condensing boiler (LHV)\t106.5\t-",
    "Air-source heat pump\t-\t3.85",
    "",
    "Table 3. Pearson correlation matrix of engine emissions and thermal efficiency.",
    "Metric\tNOx\tThermal efficiency",
    "NOx\t1.00\t-0.622",
    "Thermal efficiency\t-0.622\t1.00",
  ].join("\n");
  assert.equal(scanThermalEnergyBounds(cleanThermal).length, 0);
});

test("3. eng_mechanical_lca_closure: catches isotropic Poisson bounds, Safety Factor mismatch, and LCA Total mismatch while passing anisotropic composites and partial top-K tables", () => {
  const badMechLca = [
    "Table 1. Isotropic structural alloy mechanical properties.",
    "Material\tYoung's modulus (GPa)\tPoisson's ratio\tDensity (kg/m3)",
    "Steel A36\t200\t0.30\t7850",
    "Corrupt Al\t70\t0.68\t2700",
    "",
    "Table 2. Finite element stress analysis and safety factor.",
    "Component\tYield strength (MPa)\tMax von Mises stress (MPa)\tSafety factor",
    "Bracket A\t250\t100\t2.50",
    "Bracket B\t250\t125\t3.40",
    "",
    "Table 3. Life cycle assessment (LCA) greenhouse gas emissions (kg CO2-eq).",
    "Stage\tGWP (kg CO2-eq)\tShare (%)",
    "Raw materials\t40.0\t40.0",
    "Manufacturing\t30.0\t30.0",
    "Transport\t10.0\t10.0",
    "End of life\t5.0\t5.0",
    "Total\t105.0\t100.0",
  ].join("\n");
  const hits = scanMechanicalLcaClosure(badMechLca);
  assert.ok(hits.some((h) => /Poisson's ratio outside/.test(h.label)));
  assert.ok(hits.some((h) => /Safety factor contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /LCA \/ energy breakdown contradicts/.test(h.label)));
  assert.ok(hits.every((h) => h.detector === "eng_mechanical_lca_closure"));

  const cleanAniso = [
    "Table 1. Anisotropic orthotropic carbon fiber composite laminate properties.",
    "Material\tElastic modulus (GPa)\tPoisson's ratio",
    "CFRP ply\t140\t0.62",
    "",
    "Table 2. Hydrologic return period statistics (degrees of freedom).",
    "Metric\tMean\tν",
    "Q0.025\t4.70\t1.42",
  ].join("\n");
  assert.equal(scanMechanicalLcaClosure(cleanAniso).length, 0);
});

test("4. omics_deg_fdr_closure: catches log2FC/FC mismatch, FDR < p_raw, and p_adj > 1 while passing signed linear FC, unsigned |FC|, and Storey q-values", () => {
  const badDeg = [
    "RNA-seq differential expression analysis was performed with DESeq2 using Benjamini-Hochberg FDR.",
    "Table 1. Differentially expressed genes.",
    "Gene\tlog2FoldChange\tFold Change\tp -Value\tp adj",
    "TP53\t2.00\t4.00\t0.0001\t0.0025",
    "BRCA1\t-2.00\t0.25\t0.0010\t0.0150",
    "EGFR\t2.00\t8.50\t0.0020\t0.0300",
    "MYC\t1.50\t2.83\t0.0420\t0.0030",
    "miR-7\t1.13\t2.19\t4.08e-16\t4.4888",
  ].join("\n");
  const hits = scanOmicsDegFdrClosure(badDeg);
  assert.ok(hits.some((h) => /Fold-change contradicts 2\^\(log2FC\) \(EGFR\)/.test(h.label)));
  assert.ok(hits.some((h) => /smaller than raw p-value.*\(MYC\)/.test(h.label)));
  assert.ok(hits.some((h) => /outside \[0, 1\] \(miR-7\)/.test(h.label)));
  assert.ok(hits.every((h) => h.detector === "omics_deg_fdr_closure"));

  const cleanDeg = [
    "Differential expression with DESeq2 and signed linear fold change.",
    "Table 1. Clean DEGs.",
    "Gene\tlog2FC\tFC\tp-value\tFDR",
    "G1\t2.00\t4.00\t0.001\t0.012",
    "G2\t-2.00\t-4.00\t0.002\t0.020",
    "G3\t-1.00\t0.50\t0.005\t0.045",
    "",
    "Table 2. Storey qvalue package with pi0 = 0.65.",
    "Gene\tp-value\tq-value",
    "G4\t0.400\t0.320",
  ].join("\n");
  assert.equal(scanOmicsDegFdrClosure(cleanDeg).length, 0);
});

test("5. omics_gwas_z_p_replay: catches -log10(P) mismatch, Wald Z != beta/SE, Wald P mismatch, and EAF+OAF != 1 while passing clean GWAS and SNP QC count tables", () => {
  const badGwas = [
    "Genome-wide association study (GWAS) fixed-effects meta-analysis summary statistics.",
    "Table 1. Top associated SNPs.",
    "SNP\tBeta\tSE\tZ\tP-value\t-log10(P)\tEAF\tOAF",
    "rs35389\t0.352\t0.049\t7.18\t1.18E-12\t11.93\t0.046\t0.954",
    "rs2733836\t0.133\t0.018\t7.39\t1.37E-13\t12.86\t0.438\t0.562",
    "rs1126809\t-0.179\t0.019\t-9.42\t4.58E-13\t12.34\t0.272\t0.728",
    "rs999001\t0.100\t0.050\t4.50\t0.0455\t1.34\t0.300\t0.500",
    "rs999002\t0.200\t0.040\t5.00\t1.12E-12\t9.95\t0.400\t0.600",
  ].join("\n");
  const hits = scanOmicsGwasZPReplay(badGwas);
  assert.ok(hits.some((h) => /rs1126809/.test(h.label)));
  assert.ok(hits.some((h) => /Z-score contradicts β \/ SE \(rs999001\)/.test(h.label)));
  assert.ok(hits.some((h) => /EAF \+ OAF contradicts 1\.0 \(rs999001\)/.test(h.label)));
  assert.ok(hits.some((h) => /−log10\(P\) contradicts printed P-value \(rs999002\)/.test(h.label)));
  assert.ok(hits.every((h) => h.detector === "omics_gwas_z_p_replay"));

  const cleanGwas = [
    "GWAS SNP quality control filtering counts.",
    "Chr\tRaw SNPs\tMAF\tHWE",
    "1\t100453\t6268\t4847",
    "2\t98511\t6585\t5001",
  ].join("\n");
  assert.equal(scanOmicsGwasZPReplay(cleanGwas).length, 0);
});

test("6. omics_ora_enrichment: catches Count != GeneRatio num, k > n, k > M, Fold Enrichment mismatch, Observed/Expected mismatch, and ORA FDR < p while passing valid clusterProfiler/PANTHER tables", () => {
  const badOra = [
    "Gene Ontology (GO) and KEGG pathway over-representation analysis using clusterProfiler.",
    "Table 1. Enriched GO biological processes.",
    "Pathway\tGeneRatio\tBgRatio\tCount\tFold Enrichment\tpvalue\tp .adjust",
    "GO:0001\t12/150\t200/20000\t12\t8.00\t1.2e-6\t4.5e-5",
    "GO:0002\t15/150\t100/20000\t10\t20.00\t2.0e-8\t1.0e-6",
    "GO:0003\t10/150\t200/20000\t10\t14.50\t3.0e-4\t0.008",
    "GO:0004\t25/20\t20/20000\t25\t5.00\t0.015\t0.002",
    "",
    "Table 2. PANTHER GO enrichment.",
    "Pathway\tObserved\tExpected\tFold Enrichment\tp-value\tFDR",
    "Cell cycle\t18\t3.0\t9.50\t1e-5\t0.001",
  ].join("\n");
  const hits = scanOmicsOraEnrichment(badOra);
  assert.ok(hits.some((h) => /Count contradicts GeneRatio numerator \(GO:0002\)/.test(h.label)));
  assert.ok(hits.some((h) => /Fold Enrichment contradicts \(k\/n\)\/\(M\/N\) \(GO:0003\)/.test(h.label)));
  assert.ok(hits.some((h) => /k exceeds list total n \(GO:0004\)/.test(h.label)));
  assert.ok(hits.some((h) => /k exceeds pathway size M \(GO:0004\)/.test(h.label)));
  assert.ok(hits.some((h) => /smaller than raw p-value.*\(GO:0004\)/.test(h.label)));
  assert.ok(hits.some((h) => /Fold Enrichment contradicts Observed \/ Expected \(Cell cycle\)/.test(h.label)));
  assert.ok(hits.every((h) => h.detector === "omics_ora_enrichment"));

  const cleanOra = [
    "KEGG enrichment analysis via clusterProfiler.",
    "Pathway\tGeneRatio\tBgRatio\tCount\tFold Enrichment\tpvalue\tp.adjust",
    "hsa04110\t12/150\t200/20000\t12\t8.00\t1.2e-6\t4.5e-5",
    "hsa04115\t6/150\t100/20000\t6\t8.00\t3.4e-4\t0.006",
  ].join("\n");
  assert.equal(scanOmicsOraEnrichment(cleanOra).length, 0);
});

test("Mutation recall: 0% FP on 18 clean baselines and 100% recall across 18 synthetic mutations spanning all 6 Field 14 detectors", () => {
  const pairs = [
    {
      detector: "eng_concrete_mix_closure",
      clean: "Table 1. Concrete mix (kg/m3).\nMix\tw/c\tCement (kg/m3)\tWater (kg/m3)\tGravel (kg/m3)\nM1\t0.40\t400\t160\t1100\nM2\t0.45\t400\t180\t1100",
      mutated: "Table 1. Concrete mix (kg/m3).\nMix\tw/c\tCement (kg/m3)\tWater (kg/m3)\tGravel (kg/m3)\nM1\t0.40\t400\t160\t1100\nM2\t0.45\t400\t120\t1100",
    },
    {
      detector: "eng_concrete_mix_closure",
      clean: "Table 1. Concrete mix (kg/m3).\nMix\tw/b\tCement (kg/m3)\tFly Ash (kg/m3)\tWater (kg/m3)\tSand (kg/m3)\tTotal (kg/m3)\nM1\t0.40\t300\t100\t160\t740\t1300",
      mutated: "Table 1. Concrete mix (kg/m3).\nMix\tw/b\tCement (kg/m3)\tFly Ash (kg/m3)\tWater (kg/m3)\tSand (kg/m3)\tTotal (kg/m3)\nM1\t0.40\t300\t100\t160\t740\t1650",
    },
    {
      detector: "eng_concrete_mix_closure",
      clean: "Table 1. Mortar mix proportions.\nProperty\tM1\tM2\nCement (kg/m3)\t400\t450\nWater (kg/m3)\t180\t180\nw/c\t0.45\t0.40",
      mutated: "Table 1. Mortar mix proportions.\nProperty\tM1\tM2\nCement (kg/m3)\t400\t450\nWater (kg/m3)\t180\t180\nw/c\t0.45\t0.62",
    },
    {
      detector: "eng_thermal_energy_bounds",
      clean: "AM 1.5G (100 mW/cm2) perovskite solar cell.\nDevice\tV_oc (V)\tJ_sc (mA/cm2)\tFF (%)\tPCE (%)\nD1\t1.10\t24.0\t80.0\t21.12",
      mutated: "AM 1.5G (100 mW/cm2) perovskite solar cell.\nDevice\tV_oc (V)\tJ_sc (mA/cm2)\tFF (%)\tPCE (%)\nD1\t1.10\t24.0\t80.0\t24.00",
    },
    {
      detector: "eng_thermal_energy_bounds",
      clean: "Rankine cycle heat engine performance.\nCase\tT_h (K)\tT_c (K)\tThermal efficiency (%)\nC1\t600\t300\t38.0",
      mutated: "Rankine cycle heat engine performance.\nCase\tT_h (K)\tT_c (K)\tThermal efficiency (%)\nC1\t600\t300\t58.0",
    },
    {
      detector: "eng_thermal_energy_bounds",
      clean: "Heat pump thermodynamic cycle.\nCase\tT_h (K)\tT_c (K)\tCOP_h\tCOP_c\nHP1\t320\t280\t4.20\t3.20",
      mutated: "Heat pump thermodynamic cycle.\nCase\tT_h (K)\tT_c (K)\tCOP_h\tCOP_c\nHP1\t320\t280\t2.90\t3.80",
    },
    {
      detector: "eng_mechanical_lca_closure",
      clean: "Isotropic structural steel properties.\nMaterial\tElastic modulus (GPa)\tPoisson's ratio\nS1\t200\t0.30",
      mutated: "Isotropic structural steel properties.\nMaterial\tElastic modulus (GPa)\tPoisson's ratio\nS1\t200\t0.72",
    },
    {
      detector: "eng_mechanical_lca_closure",
      clean: "Finite element structural stress analysis.\nPart\tYield strength (MPa)\tMax von Mises stress (MPa)\tSafety factor\nP1\t300\t120\t2.50",
      mutated: "Finite element structural stress analysis.\nPart\tYield strength (MPa)\tMax von Mises stress (MPa)\tSafety factor\nP1\t300\t120\t4.10",
    },
    {
      detector: "eng_mechanical_lca_closure",
      clean: "Life cycle assessment (LCA) carbon footprint.\nStage\tGWP (kg CO2-eq)\nMaterials\t50\nProduction\t30\nTransport\t20\nTotal\t100",
      mutated: "Life cycle assessment (LCA) carbon footprint.\nStage\tGWP (kg CO2-eq)\nMaterials\t50\nProduction\t30\nTransport\t20\nTotal\t145",
    },
    {
      detector: "omics_deg_fdr_closure",
      clean: "DESeq2 differential expression analysis.\nGene\tlog2FC\tFC\tp-value\tpadj\nG1\t2.00\t4.00\t0.001\t0.015",
      mutated: "DESeq2 differential expression analysis.\nGene\tlog2FC\tFC\tp-value\tpadj\nG1\t2.00\t9.50\t0.001\t0.015",
    },
    {
      detector: "omics_deg_fdr_closure",
      clean: "limma RNA-seq differential expression.\nGene\tlog2FC\tp-value\tFDR\nG1\t1.80\t0.012\t0.045",
      mutated: "limma RNA-seq differential expression.\nGene\tlog2FC\tp-value\tFDR\nG1\t1.80\t0.045\t0.004",
    },
    {
      detector: "omics_deg_fdr_closure",
      clean: "DESeq2 miRNA differential expression.\nGene\tlog2FoldChange\tp -Value\tp adj\nmiR-7\t1.13\t4.08e-16\t4.49e-14",
      mutated: "DESeq2 miRNA differential expression.\nGene\tlog2FoldChange\tp -Value\tp adj\nmiR-7\t1.13\t4.08e-16\t4.49",
    },
    {
      detector: "omics_gwas_z_p_replay",
      clean: "GWAS summary statistics.\nSNP\tBeta\tSE\tZ\tP-value\nrs101\t0.20\t0.04\t5.00\t5.73e-7",
      mutated: "GWAS summary statistics.\nSNP\tBeta\tSE\tZ\tP-value\nrs101\t0.20\t0.04\t2.10\t5.73e-7",
    },
    {
      detector: "omics_gwas_z_p_replay",
      clean: "GWAS lead SNPs.\nSNP\tP-value\t-log10(P)\nrs102\t1.00e-8\t8.00",
      mutated: "GWAS lead SNPs.\nSNP\tP-value\t-log10(P)\nrs102\t1.00e-8\t6.00",
    },
    {
      detector: "omics_gwas_z_p_replay",
      clean: "GWAS meta-analysis.\nSNP\tBeta\tSE\tP-value\tEAF\tOAF\nrs103\t0.05\t0.05\t0.317\t0.30\t0.70",
      mutated: "GWAS meta-analysis.\nSNP\tBeta\tSE\tP-value\tEAF\tOAF\nrs103\t0.05\t0.05\t1.2e-8\t0.30\t0.70",
    },
    {
      detector: "omics_ora_enrichment",
      clean: "KEGG pathway enrichment via clusterProfiler.\nPathway\tGeneRatio\tBgRatio\tCount\tFold Enrichment\tpvalue\tp.adjust\nP1\t10/100\t200/10000\t10\t5.00\t0.001\t0.010",
      mutated: "KEGG pathway enrichment via clusterProfiler.\nPathway\tGeneRatio\tBgRatio\tCount\tFold Enrichment\tpvalue\tp.adjust\nP1\t10/100\t200/10000\t10\t11.50\t0.001\t0.010",
    },
    {
      detector: "omics_ora_enrichment",
      clean: "GO over-representation analysis.\nPathway\tGeneRatio\tBgRatio\tCount\tpvalue\tp.adjust\nP2\t8/100\t50/10000\t8\t0.002\t0.020",
      mutated: "GO over-representation analysis.\nPathway\tGeneRatio\tBgRatio\tCount\tpvalue\tp.adjust\nP2\t8/100\t50/10000\t14\t0.002\t0.020",
    },
    {
      detector: "omics_ora_enrichment",
      clean: "PANTHER GO enrichment.\nPathway\tObserved\tExpected\tFold Enrichment\tp-value\tFDR\nP3\t12\t3.0\t4.00\t0.001\t0.012",
      mutated: "PANTHER GO enrichment.\nPathway\tObserved\tExpected\tFold Enrichment\tp-value\tFDR\nP3\t12\t3.0\t4.00\t0.040\t0.004",
    },
  ];

  let detected = 0;
  for (const p of pairs) {
    const cleanHits = scanFieldEngOmics(p.clean);
    assert.equal(cleanHits.length, 0, `Unexpected clean FP on ${p.detector}: ${JSON.stringify(cleanHits)}`);
    const mutHits = scanFieldEngOmics(p.mutated);
    if (mutHits.some((h) => h.detector === p.detector)) detected++;
  }
  assert.equal(detected, pairs.length);
});

test("Disjoint -FP lane hardening: field-psychometrics-capstone.ts (PMC8024492 CDM::din), field-industrial-eng.ts (PMC13764230 unbalanced Type-III ANOVA), and wave13-icc clean baseline with 0 TP loss", () => {
  const pmc8024492UnconstrainedCdm = [
    "All the data analysis processes were completed in R, and the CDM package was used.",
    "Simultaneously, due to the small sample size, these estimates' standard deviation may be large, which brings some challenges to interpreting those extreme item parameter estimates.",
    "Table 7. Item information.",
    "Item\tPc\tg\ts\tRMSEA",
    "12\t0.500\t0.259\t0.260\t0.126",
    "13\t0.696\t0.730\t0.329\t0.126",
    "14\t0.980\t0.954\t0.000\t0.041",
  ].join("\n");
  assert.equal(scanFieldPsychometricsCapstone(pmc8024492UnconstrainedCdm).length, 0);

  const realCdmImpossible = [
    "All the data analysis processes were completed in R, and the CDM package was used.",
    "Table 7. Item information.",
    "Item\tg\ts\tIDI",
    "1\t1.15\t0.10\t0.75",
    "2\t0.20\t0.15\t0.40",
  ].join("\n");
  const cdmTp = scanFieldPsychometricsCapstone(realCdmImpossible);
  assert.ok(cdmTp.some((h) => /guessing probability/.test(h.label)));
  assert.ok(cdmTp.some((h) => /IDI contradicts/.test(h.label)));

  const pmc13764230Type3Anova = [
    "Taguchi ANOVA results regarding the spread values of the mixtures.",
    "Table 8. ANOVA results of the initial spread values.",
    "Source\tSum of Squares (SS)\tDegrees of Freedom (df)\tVariance (V)\tF\tp Value\tContribution (%)",
    "CC\t4\t3\t1.19\t2.60\t0.101\t29.20%",
    "TEA\t1\t3\t0.40\t0.87\t0.486\t9.73%",
    "FA\t3\t1\t2.45\t5.36\t0.039\t20.08%",
    "Error\t6\t12\t0.46\t\t\t44.98%",
    "Total\t12\t19\t\t\t\t",
    "",
    "Table 9. ANOVA results regarding the relative spread values.",
    "Source\tSum of Squares (SS)\tDegrees of Freedom (df)\tVariance (V)\tF\tp Value\tContribution (%)",
    "CC\t0.069\t3\t0.023\t3.08\t0.068\t37.99%",
    "TEA\t0.002\t3\t0.001\t0.10\t0.961\t1.18%",
    "FA\t0.008\t1\t0.008\t1.02\t0.334\t4.17%",
    "Error\t0.089\t12\t0.007\t\t\t49.29%",
    "Total\t0.181\t19\t\t\t\t",
  ].join("\n");
  assert.equal(scanIndustrialEngineering(pmc13764230Type3Anova).length, 0);

  const realTaguchiSumError = [
    "Taguchi orthogonal array ANOVA results.",
    "Source\tSS\tdf\tMS\tF\tContribution (%)",
    "A\t50.0\t2\t25.0\t10.0\t45.0%",
    "B\t30.0\t2\t15.0\t6.0\t30.0%",
    "Error\t20.0\t8\t2.5\t\t12.0%",
    "Total\t100.0\t12\t\t\t",
  ].join("\n");
  assert.ok(
    scanIndustrialEngineering(realTaguchiSumError).some(
      (h) => h.detector === "ie_doe_rsm_anova" && /do not sum to 100%/.test(h.label),
    ),
  );

  const cleanIcc = [
    "Table 1. Intraclass correlation coefficient (two-way random effects, consistency).",
    "Measure\tICC\tLower Bound\tUpper Bound\tF\tdf1\tdf2\tSig.",
    "Single Measures\t0.750\t0.600\t0.860\t7.000\t29\t29\t0.000",
    "Average Measures\t0.857\t0.750\t0.925\t7.000\t29\t29\t0.000",
  ].join("\n");
  assert.equal(scanPsychometricsWave13Icc(cleanIcc).length, 0);
});

test("End-to-end audit.ts wiring runs field_eng_omics cleanly and preserves /audit EXAMPLE_TEXT (0 new findings, 2 total leads)", async () => {
  const EXAMPLE_TEXT =
    "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";
  const exReport = await runDeterministicAudit(EXAMPLE_TEXT);
  const newOnEx = exReport.advancedChecks.filter((f) =>
    /^(?:eng_|omics_)/.test(f.detector),
  );
  assert.equal(newOnEx.length, 0);
  assert.equal(exReport.totalFlags, 2);

  const gwasText = [
    "GWAS summary table.",
    "SNP\tP-value\t-log10(P)",
    "rs12345\t1.12e-12\t9.95",
  ].join("\n");
  const report = await runDeterministicAudit(gwasText);
  assert.ok(report.advancedChecks.some((f) => f.detector === "omics_gwas_z_p_replay"));
});

test("field-eng-omics.ts: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const filePath = path.resolve(
    import.meta.dirname,
    "..",
    "src",
    "lib",
    "forensics",
    "field-eng-omics.ts",
  );
  const src = fs.readFileSync(filePath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+[\s\S]*?from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1] ?? "",
  );
  assert.ok(imports.every((spec) => spec.startsWith(".")));
  const stripped = src.replace(/\/(?:\\.|[^/\n\\])+\/[gimsuy]*/g, "");
  assert.equal(/\/\//.test(stripped), false);
  assert.equal(/\/\*/.test(stripped), false);
});
