import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const { scanMolbioStructTable1Closure } = tsReq(
  "../src/lib/forensics/field-molbio-struct.ts",
);
const {
  computeRietveldGofFromChi2,
  scanChemRietveldGof,
  scanFieldChemistryMaterials,
} = tsReq("../src/lib/forensics/field-chemistry-materials.ts");
const { scanOmicsDegFdrClosure } = tsReq(
  "../src/lib/forensics/field-eng-omics.ts",
);
const { scanSemPathTableCoherence, scanNormalityMomentBounds } = tsReq(
  "../src/lib/forensics/sem-advanced.ts",
);

test("1. molbio_struct_table1_closure: crystallographic Multiplicity ≈ Total / Unique catches >25% overall & outer-shell divergence while excluding STARANISO and clean tables", () => {
  // Space-separated crystallographic Table 1 (Rezaei Table 4 pattern: overall 11.21 vs 11.2 ok, outer shell 30232/915 = 33.04 vs 14.4)
  const rezaeiTable4 = [
    "Table 4. Crystallography data processing statistics",
    "Crystallographic data collection and refinement",
    "Space group I 2 2 2",
    "Total reflections 427,824 (30232)",
    "Unique reflections 38,173 (915)",
    "Multiplicity 11.2 (14.4)",
    "Completeness (%) 83.96 (22.75)",
    "R-work 0.244 (0.2832)",
    "R-free 0.302 (0.3039)",
  ].join("\n");
  const spaceHits = scanMolbioStructTable1Closure(rezaeiTable4);
  assert.equal(spaceHits.length, 1);
  assert.equal(spaceHits[0].detector, "molbio_struct_table1_closure");
  assert.equal(spaceHits[0].severity, "CRITICAL");
  assert.match(spaceHits[0].label, /outer shell/i);
  assert.match(spaceHits[0].computed, /33\.04/);

  // Tab-separated row-oriented Table 1 with overall + outer-shell errors on Col 2 only
  const tabTable1 = [
    "Table 1. X-ray crystallography data collection statistics.",
    "Statistic\tNative-Clean\tLigand-Broken",
    "Total reflections\t240,000 (18,000)\t180,000 (30,232)",
    "Unique reflections\t20,000 (1,500)\t30,000 (915)",
    "Redundancy\t12.0 (12.0)\t11.5 (14.4)",
  ].join("\n");
  const tabHits = scanMolbioStructTable1Closure(tabTable1);
  assert.equal(tabHits.length, 2);
  assert.ok(tabHits.every((h) => h.label.includes("Ligand-Broken")));
  assert.ok(tabHits.some((h) => h.label.includes("overall")));
  assert.ok(tabHits.some((h) => h.label.includes("outer shell")));

  // Column-oriented tab Table 1
  const colOriented = [
    "Table 2. Diffraction data collection summary.",
    "Crystal\tTotal reflections\tUnique reflections\tMultiplicity",
    "Apo\t120,000\t15,000\t8.0",
    "Mutant\t120,000\t15,000\t4.2",
  ].join("\n");
  const colHits = scanMolbioStructTable1Closure(colOriented);
  assert.equal(colHits.length, 1);
  assert.ok(colHits[0].label.includes("Mutant"));

  // Negative: within 25% tolerance
  const withinTol = [
    "Table 1. Crystallography data collection.",
    "Metric\tCrystal-A",
    "Total reflections\t120,000 (10,000)",
    "Unique reflections\t10,000 (1,000)",
    "Multiplicity\t10.5 (8.8)",
  ].join("\n");
  assert.equal(scanMolbioStructTable1Closure(withinTol).length, 0);

  // Negative: STARANISO / anisotropic / ellipsoidal truncation excluded
  const staranisoTable = [
    "Diffraction data were anisotropically truncated using STARANISO (ellipsoidal resolution cutoff).",
    tabTable1,
  ].join("\n");
  assert.equal(scanMolbioStructTable1Closure(staranisoTable).length, 0);

  // Negative: SAD anomalous Friedel factor-of-2 convention excluded
  const sadTable = [
    "Table 1. Se-Met SAD anomalous diffraction data collection (Friedel pairs kept separate).",
    "Metric\tSeMet-SAD",
    "Total reflections\t240,000 (18,000)",
    "Unique reflections\t40,000 (3,000)",
    "Multiplicity\t12.0 (12.0)",
  ].join("\n");
  assert.equal(scanMolbioStructTable1Closure(sadTable).length, 0);

  // Negative: Anomalous multiplicity row must not match standard Multiplicity
  const anomRowOnly = [
    "Table 1. Crystallography data collection.",
    "Metric\tNative",
    "Total reflections\t240,000",
    "Unique reflections\t20,000",
    "Anomalous multiplicity\t6.0",
  ].join("\n");
  assert.equal(scanMolbioStructTable1Closure(anomRowOnly).length, 0);
});

test("2. chem_analytical_validation: Rietveld GOF ≈ sqrt(chi²) catches MacCormick Tables 16 & 20 and tab tables while respecting GOF = chi² convention", () => {
  assert.equal(computeRietveldGofFromChi2(4), 2);
  assert.ok(Number.isNaN(computeRietveldGofFromChi2(-1)));

  // Space-separated MacCormick Table 16 & Table 20 patterns
  const maccormick = [
    "Table 16 Comparison of Rietveld refinement results for UO2 formed from uranium(IV) oxalate.",
    "Sample Crystallite size",
    "(nm) Rwp (%) Reduced χ2 GOF",
    "Lattice",
    "Parameter",
    "(Å)",
    "UO2*U(C2O4)2.6H2O 11.67 2.21 3.15 1.78 5.4711",
    "UO2*U(C2O4)2.6H2O ∆ H2 11.35 2.83 3.76 1.95 5.4695",
    "UO2*U(C2O4)2.6H2O/SiO2 7.49 2.091 4.51 2.12 5.4689",
    "UO2*U(C2O4)2.6H2O/SiO2 ∆ H2 8.02 2.26 4.31 4.31 5.4703",
    "UO2*U(C2O4)2 16.58 1.81 1.95 1.40 5.4664",
    "UO2*U(C2O4)2 ∆ H2 12.33 7.26 2.19 1.48 5.4645",
    "",
    "Table 20 Comparison of Rietveld refinement results for UO2 pre and post H2O treatment",
    "Sample Crystallite size",
    "(nm) Rwp (%) Reduced χ2 GOF",
    "Lattice",
    "Parameter",
    "(Å)",
    "UO2*U3O8 51.2 7.20 21.3 4.62 5.471",
    "UO2*U(C2O4)2 16.6 1.81 1.95 1.40 5.4664",
    "UO2*U(C2O4)2 ∆ H2 12.3 7.26 2.19 1.48 5.4645",
    "UO2*U(C2O4)2 ∆ H2O 14.9 2.13 2.37 1.54 5.4683",
    "UO2*U(C2O4)2 ∆ H2 + H2O 13.0 3.02 3.19 1.98 5.4683",
  ].join("\n");
  const macHits = scanFieldChemistryMaterials(maccormick);
  assert.equal(macHits.length, 2);
  assert.ok(macHits.every((h) => h.detector === "chem_analytical_validation"));
  assert.ok(
    macHits.some(
      (h) =>
        h.severity === "CRITICAL" &&
        h.reported.includes("4.31") &&
        h.label.includes("duplicates χ²"),
    ),
  );
  assert.ok(
    macHits.some(
      (h) =>
        h.severity === "HIGH" &&
        h.reported.includes("3.19") &&
        h.reported.includes("1.98"),
    ),
  );

  // Tab-separated Rietveld table using S header + Rwp
  const tabRietveld = [
    "Table 3. PXRD Rietveld refinement parameters (GSAS-II).",
    "Phase\tRwp (%)\tχ²\tS",
    "P1\t4.12\t2.25\t1.50",
    "P2\t4.55\t4.00\t2.00",
    "P3\t5.01\t3.61\t3.61",
  ].join("\n");
  const tabHits = scanChemRietveldGof(tabRietveld);
  assert.equal(tabHits.length, 1);
  assert.ok(tabHits[0].label.includes("P3"));

  // Single-row unconfirmed table violating BOTH sqrt(chi²) and chi²
  const singleRowBroken = [
    "Table 1. Powder XRD Rietveld refinement summary.",
    "Sample\tRwp (%)\tchi2\tGOF",
    "S1\t5.2\t4.00\t9.50",
  ].join("\n");
  assert.equal(scanChemRietveldGof(singleRowBroken).length, 1);

  // Negative: uniform GOF = chi² software convention passes cleanly
  const gofEqualsChi2Convention = [
    "Table 1. Rietveld refinement using FullProf (GOF reported as χ²).",
    "Sample\tRwp (%)\tχ²\tGOF",
    "A1\t5.1\t2.85\t2.85",
    "A2\t6.3\t4.12\t4.12",
    "A3\t4.8\t1.94\t1.94",
  ].join("\n");
  assert.equal(scanChemRietveldGof(gofEqualsChi2Convention).length, 0);

  // Negative: non-Rietveld table with χ² and S (entropy) must not fire
  const nonRietveld = [
    "Table 1. Statistical model comparison.",
    "Model\tχ²\tS",
    "M1\t12.4\t1.20",
    "M2\t18.9\t2.40",
  ].join("\n");
  assert.equal(scanChemRietveldGof(nonRietveld).length, 0);
});

test("3. omics_deg_fdr_closure: generalizes p_adj < p_raw outside DEG_DOC_RE for Holm/Bonferroni/BH/adj-p while excluding Storey q-values", () => {
  // Space-separated non-omics table (Mulà Table A-3.2 pattern)
  const mulaTable = [
    "Table A-3.2. Tests of conditional independence under alternative conditioning sets.",
    "“p value” is unadjusted; Holm is the Holm–Bonferroni adjusted p-value across this family of tests.",
    "Condition tested Method Estimate p value Holm",
    "Conspecific density ⟂ Habitat | Fish species ANCOVA/LM (drop1 F test) 0.07 0.93 1",
    "Conspecific density ⟂ Temperature | Fish species, Habitat Partial correlation",
    "(residuals) -0.06 0.41 1",
    "Conspecific density ⟂ Temperature | Fish species, Method Partial correlation",
    "(residuals) -0.06 0.42 0.1",
  ].join("\n");
  const mulaHits = scanOmicsDegFdrClosure(mulaTable);
  assert.equal(mulaHits.length, 1);
  assert.equal(mulaHits[0].detector, "omics_deg_fdr_closure");
  assert.equal(mulaHits[0].severity, "CRITICAL");
  assert.match(mulaHits[0].reported, /p = 0\.42, Holm = 0\.1/);

  // Tab-separated non-omics clinical/ecology table (NO DEG keywords at all)
  const tabNonOmics = [
    "Table 4. Pairwise habitat comparisons with Bonferroni-adjusted p-values.",
    "Contrast\tStatistic\tp-value\tBonferroni",
    "Reef vs Lagoon\t2.41\t0.016\t0.048",
    "Reef vs Seagrass\t0.85\t0.395\t0.050",
    "Lagoon vs Seagrass\t1.12\t0.263\t0.789",
  ].join("\n");
  const tabHits = scanOmicsDegFdrClosure(tabNonOmics);
  assert.equal(tabHits.length, 1);
  assert.ok(tabHits[0].label.includes("Reef vs Seagrass"));

  // Negative: non-omics table with bare q-value (no Holm/Bonf/BH/adj-p cue) must NOT fire
  const bareQOutsideDeg = [
    "Table 2. Ecological site comparisons.",
    "Site\tStat\tp-value\tq-value",
    "S1\t2.10\t0.040\t0.015",
    "S2\t1.90\t0.060\t0.030",
  ].join("\n");
  assert.equal(scanOmicsDegFdrClosure(bareQOutsideDeg).length, 0);

  // Negative: Storey pi0 < 1 guard suppresses FDR < p
  const storeyNonOmics = [
    "Multiple testing used Storey's qvalue package with estimated pi0 = 0.55.",
    "Site\tStat\tp-value\tFDR",
    "S1\t2.10\t0.040\t0.025",
  ].join("\n");
  assert.equal(scanOmicsDegFdrClosure(storeyNonOmics).length, 0);

  // Negative: clean Holm table passes
  const cleanHolm = [
    "Condition tested Method Estimate p value Holm",
    "A vs B ANOVA 1.25 0.012 0.036",
    "A vs C ANOVA 0.80 0.420 1.000",
    "B vs C ANOVA 0.55 0.580 1.000",
  ].join("\n");
  assert.equal(scanOmicsDegFdrClosure(cleanHolm).length, 0);
});

test("4a. sem_normality_bounds: multi-word Mean/Min/Max headers catch Neidermeier Table SM 4.1 while excluding IQR/CI/SD headers", () => {
  // Space-separated wrapped header (Neidermeier Table SM 4.1 exact structure)
  const neidermeier = [
    "Table SM 4.1: Statistical reporting on cell values for evaluated metrics.",
    "Metric SSP Scenario Mean cell",
    "Min cell",
    "Max cell",
    "value",
    "value",
    "value",
    "Burned SSP1 S0 1,631 500 33,650",
    "Area S1 792 173 20,611",
    "S2 1,724 533 34,602",
    "Rate of SSP1 S0 108 89 1,444",
    "Mean Fuel SSP1 S0 2,268 5,387 8,596",
    "Bulk Density S1 2,470 5,858 9,228",
  ].join("\n");
  const spaceHits = scanNormalityMomentBounds(neidermeier);
  assert.equal(spaceHits.length, 2);
  assert.ok(spaceHits.every((h) => h.detector === "sem_normality_bounds"));
  assert.match(spaceHits[0].reported, /Min = 5387, Max = 8596, Mean = 2268/);
  assert.match(spaceHits[1].reported, /Min = 5858, Max = 9228, Mean = 2470/);

  // Tab-separated multi-word single-row header
  const tabMultiWord = [
    "Metric\tSSP\tMean cell value\tMin cell value\tMax cell value",
    "Burned Area\tSSP1\t1,631\t500\t33,650",
    "Fuel Bulk Density\tSSP1\t2,268\t5,387\t8,596",
  ].join("\n");
  const tabHits = scanNormalityMomentBounds(tabMultiWord);
  assert.equal(tabHits.length, 1);
  assert.match(tabHits[0].reported, /Min = 5387, Max = 8596, Mean = 2268/);

  // Tab-separated 2-row wrapped header ("Mean cell" / "value")
  const tabWrapped = [
    "Metric\tSSP\tMean cell\tMin cell\tMax cell",
    "\t\tvalue\tvalue\tvalue",
    "Burned Area\tSSP1\t1,631\t500\t33,650",
    "Fuel Bulk Density\tSSP1\t2,268\t5,387\t8,596",
  ].join("\n");
  const wrapHits = scanNormalityMomentBounds(tabWrapped);
  assert.equal(wrapHits.length, 1);

  // Negative: IQR / CI / SD exclusions must not trigger
  const iqrExcluded = [
    "Variable\tMean value\tMin value\tMax value\tIQR",
    "V1\t10\t20\t30\t5",
  ].join("\n");
  assert.equal(scanNormalityMomentBounds(iqrExcluded).length, 0);

  const ciExcluded = [
    "Variable\tMean value\tMin value\tMax value\t95% CI",
    "V1\t10\t20\t30\t[8, 12]",
  ].join("\n");
  assert.equal(scanNormalityMomentBounds(ciExcluded).length, 0);
});

test("4b. sem_path_coherence: row-length and column-shift anti-FP guards eliminate Batch 16 klotz-665 FPs while preserving genuine path errors", () => {
  // Exact Batch 16 klotz-665 Table C1 column-shift patterns:
  // (a) Header has 9 columns (merged Lower/Upper Bound), full rows have 10 cells (+1 shift), continuation rows have 8 cells (-1 shift)
  const klotzMergedCiHeader = [
    "Table C1. Unadjusted Planned Comparisons of Adolescent Outcomes",
    "Behavior Outcome\tGroup 1\tGroup 2\tb\tSE\t95% CI\tβ\tt\tp",
    "Cognitive Empathy\tStable\tChanging\t0.020\t0.041\t-0.061\t0.102\t0.038\t0.490\t0.624",
    "Affective Empathy\tStable\tChanging\t0.031\t0.043\t-0.053\t0.115\t0.057\t0.726\t0.468",
    "Stable Moderate\tStable Low\t-0.084\t0.242\t-0.559\t0.391\t-0.158\t-0.347\t0.729",
    "Stable Moderate\tStable Low\t0.268\t0.250\t-0.221\t0.758\t0.489\t1.075\t0.283",
    "Internalizing Behavior\tStable\tChanging\t0.009\t0.024\t-0.038\t0.056\t0.029\t0.375\t0.707",
  ].join("\n");
  assert.equal(scanSemPathTableCoherence(klotzMergedCiHeader).length, 0);

  // (b) Same-length shift: merged Group 1+2 on left + split Lower/Upper CI on right (both 9 cells)
  const klotzSameLengthShift = [
    "Table C1. Unadjusted Planned Comparisons",
    "Outcome\tGroup 1\tGroup 2\tb\tSE\t95% CI\tβ\tt\tp",
    "Empathy\tStable Changing\t0.031\t0.043\t-0.053\t0.115\t0.057\t0.726\t0.468",
    "Behavior\tStable Moderate\t-0.084\t0.242\t-0.559\t0.391\t-0.158\t-0.347\t0.729",
  ].join("\n");
  assert.equal(scanSemPathTableCoherence(klotzSameLengthShift).length, 0);

  // Positive: properly aligned table with genuine sign flip & bad p-value still caught
  const genuinePathError = [
    "Path\tEstimate\tSE\tC.R.\tp",
    "X -> M\t-0.310\t0.074\t4.189\t0.001",
    "M -> Y\t0.200\t0.165\t1.212\t0.003",
  ].join("\n");
  const hits = scanSemPathTableCoherence(genuinePathError);
  assert.ok(hits.some((h) => h.label.includes("opposite signs")));
  assert.ok(hits.some((h) => h.label.includes("p-value inconsistent")));
});
