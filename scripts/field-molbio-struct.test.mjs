import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeCatalyticEfficiency,
  computeChengPrusoffKi,
  computeBindingDeltaG,
  computeQpcrDeltaCt,
  computeQpcrDeltaDeltaCt,
  computeQpcrFoldChange,
  computeSpikeRecoveryPct,
  computeOligoStats,
  scanMolbioEnzymeKinetics,
  scanMolbioQpcrFoldChange,
  scanMolbioCellFlowPartition,
  scanMolbioStructTable1Closure,
  scanMolbioViabilityElisaBounds,
  scanMolbioReagentCelllineCheck,
  scanFieldMolbioStruct,
} = tsReq("../src/lib/forensics/field-molbio-struct.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure Field 15 math helpers satisfy enzyme kinetics, qPCR, recovery, and IUPAC oligo identities", () => {
  assert.ok(Math.abs(computeCatalyticEfficiency(24, 6) - 4) < 1e-12);
  assert.ok(Number.isNaN(computeCatalyticEfficiency(10, 0)));

  assert.ok(Math.abs(computeChengPrusoffKi(100, 30, 10) - 25) < 1e-12);
  assert.ok(Number.isNaN(computeChengPrusoffKi(100, 10, 0)));

  const dgKj = computeBindingDeltaG(1e-6, 298.15, false);
  const dgKcal = computeBindingDeltaG(1e-6, 298.15, true);
  assert.ok(Math.abs(dgKj - -34.247) < 0.02);
  assert.ok(Math.abs(dgKcal - -8.185) < 0.01);

  assert.ok(Math.abs(computeQpcrDeltaCt(24.5, 18.2) - 6.3) < 1e-12);
  assert.ok(Math.abs(computeQpcrDeltaDeltaCt(4.3, 6.3) - -2.0) < 1e-12);
  assert.ok(Math.abs(computeQpcrFoldChange(-2.0) - 4.0) < 1e-12);
  assert.ok(Math.abs(computeQpcrFoldChange(1.0) - 0.5) < 1e-12);

  assert.ok(Math.abs(computeSpikeRecoveryPct(95, 100) - 95) < 1e-12);
  assert.ok(Math.abs(computeSpikeRecoveryPct(60, 50, 12.5) - 95) < 1e-12);

  const exactOligo = computeOligoStats("ATGGCTCGTAATCGATCCGA");
  assert.equal(exactOligo.length, 20);
  assert.equal(exactOligo.gcCount, 10);
  assert.equal(exactOligo.gcExactPct, 50);
  assert.equal(exactOligo.invalidChars.length, 0);

  const degOligo = computeOligoStats("ATGGCTRYNNATCGATCCGA");
  assert.equal(degOligo.length, 20);
  assert.equal(degOligo.degenerateCount, 4);
  assert.equal(degOligo.gcMinPct, 40);
  assert.equal(degOligo.gcMaxPct, 60);
  assert.equal(degOligo.invalidChars.length, 0);

  const badOligo = computeOligoStats("ATGGCTXQCGTAATCG");
  assert.deepEqual(badOligo.invalidChars, ["X", "Q"]);
});

test("molbio_enzyme_kinetics: catches kcat/Km, unit-scale, Cheng-Prusoff, and ΔG°=RT ln(Kd) contradictions while passing unit conversions and clean controls", () => {
  const badKinetics = [
    "Table 1. Steady-state Michaelis-Menten kinetic parameters of mutant enzymes",
    "Variant\tkcat (s⁻¹)\tKm (μM)\tkcat/Km (M⁻¹ s⁻¹)",
    "WT\t12.0\t4.0\t3.0 × 10^6",
    "Mut-A\t10.0\t5.0\t6.5 × 10^6",
    "Mut-B\t10.0\t5.0\t2.0",
  ].join("\n");
  const kHits = scanMolbioEnzymeKinetics(badKinetics);
  assert.equal(kHits.length, 2);
  assert.ok(kHits.every((h) => h.detector === "molbio_enzyme_kinetics"));
  assert.ok(kHits.some((h) => h.label.includes("Mut-A")));
  assert.ok(kHits.some((h) => h.label.includes("Mut-B")));

  const cleanUnitConversions = [
    "Table 1. Steady-state kinetic parameters across time and concentration units",
    "Variant\tkcat (min⁻¹)\tKm (μM)\tkcat/Km (×10⁴ M⁻¹ s⁻¹)",
    "WT\t600.0\t25.0\t40.0",
    "R120A\t120.0\t5.0\t40.0",
  ].join("\n");
  assert.equal(scanMolbioEnzymeKinetics(cleanUnitConversions).length, 0);

  const cleanNanomolarRowOriented = [
    "Table 1b. Transposed steady-state kinetics in nM",
    "Parameter\tWT\tMut-X",
    "kcat (s⁻¹)\t0.50\t0.50",
    "Km (nM)\t250\t250",
    "kcat/Km (M⁻¹ s⁻¹)\t2.0 × 10^6\t7.5 × 10^6",
  ].join("\n");
  const nmHits = scanMolbioEnzymeKinetics(cleanNanomolarRowOriented);
  assert.equal(nmHits.length, 1);
  assert.ok(nmHits[0].label.includes("Mut-X"));

  const cleanKcalAndTempBand = [
    "Table 3b. SPR binding free energy in kcal/mol at 37 °C",
    "Ligand\tKd (nM)\tΔG° (kcal/mol)",
    "L1\t10.0\t-11.35",
  ].join("\n");
  assert.equal(scanMolbioEnzymeKinetics(cleanKcalAndTempBand).length, 0);

  const cleanRoundingBoundary = [
    "Table 1. Kinetic parameters at rounding boundary",
    "Variant\tkcat (s⁻¹)\tKm (mM)\tkcat/Km (mM⁻¹ s⁻¹)",
    "E1\t10.0\t3.0\t3.3",
    "E2\t10.0\t3.0\t3.4",
  ].join("\n");
  assert.equal(scanMolbioEnzymeKinetics(cleanRoundingBoundary).length, 0);

  const badChengPrusoff = [
    "Table 2. Competitive inhibition of protease by small-molecule inhibitors",
    "Compound\tIC50 (nM)\t[S] (μM)\tKm (μM)\tKi (nM)",
    "Inh-1\t100.0\t30.0\t10.0\t25.0",
    "Inh-2\t100.0\t30.0\t10.0\t80.0",
    "Inh-3\t100.0\t30.0\t10.0\t140.0",
  ].join("\n");
  const cpHits = scanMolbioEnzymeKinetics(badChengPrusoff);
  assert.equal(cpHits.length, 2);
  assert.ok(cpHits.some((h) => h.label.includes("Inh-2")));
  assert.ok(cpHits.some((h) => h.label.includes("Inh-3") && h.severity === "CRITICAL"));

  const cleanNonCompetitive = [
    "Table 2. Non-competitive inhibition constants",
    "Compound\tIC50 (nM)\t[S] (μM)\tKm (μM)\tKi (nM)",
    "NC-1\t100.0\t30.0\t10.0\t100.0",
  ].join("\n");
  assert.equal(scanMolbioEnzymeKinetics(cleanNonCompetitive).length, 0);

  const badBindingDg = [
    "Table 3. ITC equilibrium binding thermodynamics at 25 °C (298.15 K)",
    "Ligand\tKd (μM)\tΔG° (kJ/mol)",
    "Lig-1\t1.00\t-34.25",
    "Lig-2\t1.00\t-8.19",
    "Lig-3\t1.00\t+34.25",
  ].join("\n");
  const dgHits = scanMolbioEnzymeKinetics(badBindingDg);
  assert.equal(dgHits.length, 2);
  assert.ok(dgHits.some((h) => h.explanation.includes("kcal/mol")));
  assert.ok(dgHits.some((h) => /impossible sign/.test(h.label)));

  const cleanDockingTable = [
    "Table 4. AutoDock Vina molecular docking predicted binding energy vs experimental SPR Kd",
    "Ligand\tKd (μM)\tΔG (kcal/mol)",
    "Cmpd-1\t1.00\t-11.8",
  ].join("\n");
  assert.equal(scanMolbioEnzymeKinetics(cleanDockingTable).length, 0);

  const cleanMassVolMismatch = [
    "Table 5. Enzyme kinetics with polymeric substrate",
    "Enzyme\tkcat (s⁻¹)\tKm (mg/mL)\tkcat/Km (M⁻¹ s⁻¹)",
    "CelA\t15.0\t2.5\t4.2 × 10^5",
  ].join("\n");
  assert.equal(scanMolbioEnzymeKinetics(cleanMassVolMismatch).length, 0);
});

test("molbio_qpcr_fold_change: catches ΔCt, ΔΔCt, 2^(-ΔΔCt), sign-flip, and log2FC contradictions while skipping Pfaffl and signed-FC conventions", () => {
  const badQpcr = [
    "Table 2. RT-qPCR gene expression analysis (Livak 2^-ΔΔCt method)",
    "Condition\tCt target\tCt GAPDH\tΔCt\tΔΔCt\t2^-ΔΔCt",
    "Control\t24.00\t18.00\t6.00\t0.00\t1.00",
    "Drug-A\t22.00\t18.00\t4.00\t-2.00\t4.00",
    "Drug-B\t22.00\t18.00\t2.50\t-3.50\t11.31",
    "Drug-C\t22.00\t18.00\t4.00\t-1.00\t2.00",
    "Drug-D\t22.00\t18.00\t4.00\t-2.00\t0.25",
    "Drug-E\t22.00\t18.00\t4.00\t-2.00\t7.50",
  ].join("\n");
  const hits = scanMolbioQpcrFoldChange(badQpcr);
  assert.ok(hits.every((h) => h.detector === "molbio_qpcr_fold_change"));
  assert.ok(hits.some((h) => h.label.includes("ΔCt contradicts") && h.label.includes("Drug-B")));
  assert.ok(hits.some((h) => h.label.includes("ΔΔCt contradicts") && h.label.includes("Drug-C")));
  assert.ok(hits.some((h) => h.label.includes("2^(+ΔΔCt)") && h.label.includes("Drug-D")));
  assert.ok(hits.some((h) => h.label.includes("contradicts 2^(−ΔΔCt)") && h.label.includes("Drug-E")));

  const badLog2 = [
    "Table 3. RT-qPCR log2 fold change summary",
    "Gene\tΔΔCt\tlog2(FC)",
    "IL6\t-2.50\t2.50",
    "TNF\t-3.00\t1.10",
  ].join("\n");
  const l2Hits = scanMolbioQpcrFoldChange(badLog2);
  assert.equal(l2Hits.length, 1);
  assert.ok(l2Hits[0].label.includes("TNF"));

  const cleanPfaffl = [
    "Table 4. RT-qPCR relative expression using Pfaffl efficiency-corrected method (primer efficiency 91%)",
    "Gene\tΔΔCt\tFold change",
    "MYC\t-2.00\t3.25",
  ].join("\n");
  assert.equal(scanMolbioQpcrFoldChange(cleanPfaffl).length, 0);

  const cleanSignedFcAndRounding = [
    "Table 5. RT-qPCR expression with signed fold-change for downregulation",
    "Gene\tCt target\tCt ACTB\tΔCt\tΔΔCt\tFold change",
    "Control\t25.00\t19.00\t6.00\t0.00\t1.00",
    "UpGene\t23.50\t19.00\t4.50\t-1.50\t2.83",
    "DownGene\t27.00\t19.00\t8.00\t2.00\t-4.00",
  ].join("\n");
  assert.equal(scanMolbioQpcrFoldChange(cleanSignedFcAndRounding).length, 0);

  const cleanReplicateSdJensen = [
    "Table 6. RT-qPCR biological replicate means ± SD",
    "Gene\tΔΔCt\tFold change",
    "VEGFA\t-1.00 ± 0.60\t2.25 ± 0.45",
  ].join("\n");
  assert.equal(scanMolbioQpcrFoldChange(cleanReplicateSdJensen).length, 0);
});

test("molbio_cell_flow_partition: catches apoptosis quadrant, total apoptosis, cell-cycle closure, and gating monotonicity errors while passing clean flow tables", () => {
  const badApop = [
    "Table 1. Annexin V-FITC/PI flow cytometry apoptosis quadrants (Q1-Q4)",
    "Group\tLive (%)\tEarly apoptosis (%)\tLate apoptosis (%)\tNecrotic (%)\tTotal apoptosis (%)",
    "Control\t92.4\t3.1\t2.8\t1.7\t5.9",
    "Dose-1\t65.0\t22.0\t18.0\t8.0\t40.0",
    "Dose-2\t50.0\t15.0\t12.0\t5.0\t35.0",
  ].join("\n");
  const aHits = scanMolbioCellFlowPartition(badApop);
  assert.ok(aHits.every((h) => h.detector === "molbio_cell_flow_partition"));
  assert.ok(aHits.some((h) => h.label.includes("exceed 100%") && h.label.includes("Dose-1")));
  assert.ok(aHits.some((h) => h.label.includes("fail to sum to 100%") && h.label.includes("Dose-2")));
  assert.ok(aHits.some((h) => h.label.includes("Total apoptosis contradicts") && h.label.includes("Dose-2")));

  const badCycle = [
    "Table 2. Flow cytometry cell-cycle phase distribution",
    "Treatment\tG0/G1 (%)\tS (%)\tG2/M (%)",
    "Vehicle\t54.2\t28.5\t17.3",
    "OverSum\t60.0\t30.0\t22.0",
    "UnderSum\t45.0\t20.0\t15.0",
  ].join("\n");
  const cHits = scanMolbioCellFlowPartition(badCycle);
  assert.equal(cHits.length, 2);
  assert.ok(cHits.some((h) => h.label.includes("exceed 100%") && h.label.includes("OverSum")));
  assert.ok(cHits.some((h) => h.label.includes("fail to sum to 100%") && h.label.includes("UnderSum")));

  const cleanCycleSubG1 = [
    "Table 3. Cell-cycle distribution with Sub-G1 fraction",
    "Group\tSub-G1 (%)\tG0/G1 (%)\tS (%)\tG2/M (%)",
    "Mode-A (4-part)\t10.0\t50.0\t25.0\t15.0",
    "Mode-B (3-part)\t8.5\t55.0\t27.0\t18.0",
  ].join("\n");
  assert.equal(scanMolbioCellFlowPartition(cleanCycleSubG1).length, 0);

  const badGating = [
    "Table 4. Flow cytometry sequential gating counts",
    "Gate\tEvents\t% of total",
    "All events\t100,000\t100.0",
    "Singlets\t88,000\t88.0",
    "Live cells\t92,500\t92.5",
    "CD45+\t45,000\t45.0",
    "CD3+\t51,000\t51.0",
  ].join("\n");
  const gHits = scanMolbioCellFlowPartition(badGating);
  assert.equal(gHits.length, 2);
  assert.ok(gHits.some((h) => h.label.includes("Live cells")));
  assert.ok(gHits.some((h) => h.label.includes("CD3+")));

  const cleanPctOfParent = [
    "Table 5. Flow cytometry gating hierarchy (% of parent)",
    "Gate\t% of parent",
    "All events\t100.0",
    "Singlets\t88.0",
    "Live cells\t95.0",
    "CD45+\t42.0",
    "CD3+\t74.0",
  ].join("\n");
  assert.equal(scanMolbioCellFlowPartition(cleanPctOfParent).length, 0);

  const badParentChildCols = [
    "Table 6. FACS parent vs gated subset counts",
    "Sample\tParent events\tGated events",
    "S1\t50,000\t18,400",
    "S2\t50,000\t54,200",
  ].join("\n");
  const pcHits = scanMolbioCellFlowPartition(badParentChildCols);
  assert.equal(pcHits.length, 1);
  assert.ok(pcHits[0].label.includes("S2"));
});

test("molbio_struct_table1_closure: catches Rfree < Rwork, Ramachandran != 100%, and Rpim <= Rmerge <= Rmeas violations while passing clean Table 1 and MolProbity cumulative conventions", () => {
  const badTable1 = [
    "Table 1. X-ray crystallography data collection and refinement statistics",
    "Statistic\tApo-Enzyme\tHolo-Complex",
    "Resolution (Å)\t50.0-1.80 (1.86-1.80)\t50.0-2.10 (2.18-2.10)",
    "Rmerge\t0.062 (0.480)\t0.095 (0.620)",
    "Rmeas\t0.071 (0.550)\t0.082 (0.590)",
    "Rpim\t0.031 (0.240)\t0.110 (0.310)",
    "Rwork / Rfree\t0.182 (0.245) / 0.214 (0.289)\t0.228 (0.310) / 0.191 (0.265)",
    "Ramachandran favored (%)\t97.6\t94.2",
    "Ramachandran allowed (%)\t2.2\t3.1",
    "Ramachandran outliers (%)\t0.2\t0.4",
  ].join("\n");
  const hits = scanMolbioStructTable1Closure(badTable1);
  assert.ok(hits.every((h) => h.detector === "molbio_struct_table1_closure"));
  assert.ok(hits.some((h) => h.label.includes("Rpim > Rmerge") && h.label.includes("Holo-Complex")));
  assert.ok(hits.some((h) => h.label.includes("Rmerge > Rmeas") && h.label.includes("Holo-Complex") && h.label.includes("overall")));
  assert.ok(hits.some((h) => h.label.includes("Rmerge > Rmeas") && h.label.includes("Holo-Complex") && h.label.includes("outer shell")));
  assert.ok(hits.some((h) => h.label.includes("Refinement Rfree is lower than Rwork") && h.label.includes("Holo-Complex")));
  assert.ok(hits.some((h) => h.label.includes("High-resolution shell Rfree is lower than Rwork") && h.label.includes("Holo-Complex")));
  assert.ok(hits.some((h) => h.label.includes("Ramachandran plot percentages do not sum to 100%") && h.label.includes("Holo-Complex")));
  assert.equal(hits.some((h) => h.label.includes("Apo-Enzyme")), false);

  const cleanMolprobityCumulative = [
    "Table 1. Cryo-EM refinement and MolProbity validation statistics",
    "Parameter\tState-1\tState-2",
    "Rwork\t0.184\t0.195",
    "Rfree\t0.184\t0.228",
    "Rmerge\t0.085 (1.120)\t0.090 (1.050)",
    "Rmeas\t0.094 (1.280)\t0.098 (1.180)",
    "Rpim\t0.041 (0.580)\t0.044 (0.510)",
    "Ramachandran favored (%)\t97.4\t96.8",
    "Ramachandran allowed (%)\t99.8\t3.1",
    "Ramachandran outliers (%)\t0.2\t0.0",
  ].join("\n");
  assert.equal(scanMolbioStructTable1Closure(cleanMolprobityCumulative).length, 0);

  const procheckRamaAndPctR = [
    "Table 1. PROCHECK Ramachandran and percentage R-factors",
    "Metric\tClean-Xtal\tBroken-Xtal",
    "Rwork (%)\t18.2\t22.4",
    "Rfree (%)\t21.5\t19.1",
    "Ramachandran favored / allowed / generously allowed / disallowed (%)\t91.2 / 7.8 / 0.8 / 0.2\t88.0 / 6.0 / 1.0 / 0.5",
  ].join("\n");
  const pcRamaHits = scanMolbioStructTable1Closure(procheckRamaAndPctR);
  assert.equal(pcRamaHits.length, 2);
  assert.ok(pcRamaHits.every((h) => h.label.includes("Broken-Xtal")));
});

test("molbio_viability_elisa_bounds: catches viability+cytotoxicity mismatch, negative viability, >100% mortality/inhibition, and ELISA recovery errors while passing clean proliferation & dual-assay controls", () => {
  const badViab = [
    "Table 2. Trypan blue cell viability and mortality",
    "Dose\tCell viability (%)\tMortality (%)",
    "Control\t96.5\t3.5",
    "Low\t80.0\t35.0",
    "High\t-8.4\t108.4",
  ].join("\n");
  const vHits = scanMolbioViabilityElisaBounds(badViab);
  assert.ok(vHits.every((h) => h.detector === "molbio_viability_elisa_bounds"));
  assert.ok(vHits.some((h) => h.label.includes("fails 100% closure") && h.label.includes("Low")));
  assert.ok(vHits.some((h) => h.label.includes("Impossible negative cell viability") && h.label.includes("High")));
  assert.ok(vHits.some((h) => h.label.includes("Mortality / cell death exceeds 100%") && h.label.includes("High")));

  const badInhib = [
    "Table 3. Enzyme inhibition assay",
    "Compound\tInhibition (%)",
    "C1\t84.2",
    "C2\t126.5",
  ].join("\n");
  const iHits = scanMolbioViabilityElisaBounds(badInhib);
  assert.equal(iHits.length, 1);
  assert.ok(iHits[0].label.includes("C2"));

  const cleanProlifAndDual = [
    "Table 4. MTT cell viability and LDH cytotoxicity normalized to untreated control",
    "Dose\tCell viability (%)\tCytotoxicity (%)",
    "Control\t100.0 ± 2.1\t0.0 ± 1.0",
    "1 μM\t118.4 ± 4.2\t2.1 ± 1.5",
    "10 μM\t62.0 ± 3.0\t18.5 ± 2.2",
    "100 μM\t5.0 ± 1.2\t103.4 ± 3.8",
  ].join("\n");
  assert.equal(scanMolbioViabilityElisaBounds(cleanProlifAndDual).length, 0);

  const badElisa = [
    "Table 5. ELISA spike-and-recovery validation for IL-6 in human serum",
    "Level\tSpiked (pg/mL)\tMeasured (pg/mL)\tRecovery (%)",
    "Unspiked\t0\t12.5\t-",
    "Low\t50.0\t60.0\t95.0",
    "Mid\t100.0\t105.0\t92.5",
    "High\t200.0\t160.0\t114.0",
  ].join("\n");
  const eHits = scanMolbioViabilityElisaBounds(badElisa);
  assert.equal(eHits.length, 1);
  assert.ok(eHits[0].label.includes("High"));

  const cleanElisaMixedUnits = [
    "Table 6. ELISA spike recovery across ng/mL and pg/mL with explicit baseline",
    "Sample\tBaseline (pg/mL)\tSpiked (ng/mL)\tMeasured (pg/mL)\tRecovery (%)",
    "Serum-A\t50.0\t0.50\t540.0\t98.0",
  ].join("\n");
  assert.equal(scanMolbioViabilityElisaBounds(cleanElisaMixedUnits).length, 0);
});

test("molbio_reagent_cellline_check: catches primer length, GC%, non-IUPAC chars, and unacknowledged ICLAC cell lines while passing amplicon sizes, degenerate bases, probes, and STR-caveated mentions", () => {
  const badPrimers = [
    "Table S1. Oligonucleotide primers used for RT-qPCR",
    "Gene\tPrimer sequence (5'-3')\tLength (nt)\tGC (%)\tAmplicon size (bp)",
    "GAPDH-F\t5'-ATGGCTCGTAATCGATCCGA-3'\t20\t50.0\t145",
    "TP53-F\t5'-ATGGCTCGTAATCGATCCGAAA-3'\t20\t50.0\t180",
    "MYC-F\t5'-ATGGCTCGTAATCGATCCGA-3'\t20\t68.0\t210",
    "BAD-F\t5'-ATGGCTXQCGTAATCGATCC-3'\t20\t50.0\t160",
  ].join("\n");
  const pHits = scanMolbioReagentCelllineCheck(badPrimers);
  assert.ok(pHits.every((h) => h.detector === "molbio_reagent_cellline_check"));
  assert.ok(pHits.some((h) => h.label.includes("reported length contradicts") && h.label.includes("TP53-F")));
  assert.ok(pHits.some((h) => h.label.includes("GC% contradicts") && h.label.includes("MYC-F")));
  assert.ok(pHits.some((h) => h.label.includes("Non-IUPAC base") && h.label.includes("BAD-F")));
  assert.equal(pHits.some((h) => h.label.includes("GAPDH-F")), false);

  const cleanPrimersDegenerateAndProbe = [
    "Table S2. Degenerate primers and TaqMan probes",
    "Name\tOligo sequence\tLength (nt)\tGC (%)\tProduct size (bp)",
    "Deg-F\t5'-ATGGCTRYNNATCGATCCGA-3'\t20\t50.0\t240",
    "Probe-1\t[FAM]-ATGGCTCGTAATCGATCCGA-BHQ1\t20\t50.0\t240",
  ].join("\n");
  assert.equal(scanMolbioReagentCelllineCheck(cleanPrimersDegenerateAndProbe).length, 0);

  const cleanPeptideTable = [
    "Table S3. Synthetic peptide sequences used for epitope mapping",
    "ID\tPeptide sequence\tLength",
    "Pep-1\tMKTLLLTLVVVTIVCLDLGYT\t21",
  ].join("\n");
  assert.equal(scanMolbioReagentCelllineCheck(cleanPeptideTable).length, 0);

  const badIclacText = [
    "Methods: Human gastric cancer SGC-7901 cells and normal human liver L-02 cells were cultured in RPMI-1640.",
    "Human breast cancer MDA-MB-435 cells and human umbilical vein endothelial ECV304 cells were treated with compound X.",
    "Human laryngeal epidermoid carcinoma HEp-2 cells and KB human oral carcinoma cells were used for invasion assays.",
    "Human amnion WISH cells, normal human liver Chang liver cells, human embryonic intestinal INT 407 cells, hepatocellular carcinoma BEL-7402 and SMMC-7721 cells, and gastric carcinoma MGC-803 cells were maintained at 37 °C.",
  ].join(" ");
  const clHits = scanMolbioReagentCelllineCheck(badIclacText);
  assert.equal(clHits.length, 12);
  assert.ok(clHits.every((h) => h.severity === "MEDIUM"));

  const cleanIclacWithCaveats = [
    "Human breast cancer cell line MDA-MB-435 (known to be cross-contaminated with M14 melanoma per ICLAC) was excluded.",
    "We wish to thank the core facility. Memory footprint was 512 KB for sample L-02.",
  ].join(" ");
  assert.equal(scanMolbioReagentCelllineCheck(cleanIclacWithCaveats).length, 0);

  const cleanIclacStrCaveat =
    "SGC-7901 human gastric cancer cells were verified via STR authentication and noted to share markers with HeLa.";
  assert.equal(scanMolbioReagentCelllineCheck(cleanIclacStrCaveat).length, 0);
});

test("Synthetic mutation benchmark: 12/12 (100%) recall across all 6 Field 15 detectors with 0% FP on clean baselines", () => {
  const cases = [
    {
      detector: "molbio_enzyme_kinetics",
      clean: "Enzyme kinetics\nVariant\tkcat (s⁻¹)\tKm (μM)\tkcat/Km (M⁻¹ s⁻¹)\nWT\t10.0\t2.0\t5.0 × 10^6",
      mutated: "Enzyme kinetics\nVariant\tkcat (s⁻¹)\tKm (μM)\tkcat/Km (M⁻¹ s⁻¹)\nWT\t10.0\t2.0\t9.5 × 10^6",
    },
    {
      detector: "molbio_enzyme_kinetics",
      clean: "Competitive inhibition\nDrug\tIC50 (nM)\t[S] (μM)\tKm (μM)\tKi (nM)\nD1\t120\t20\t10\t40",
      mutated: "Competitive inhibition\nDrug\tIC50 (nM)\t[S] (μM)\tKm (μM)\tKi (nM)\nD1\t120\t20\t10\t90",
    },
    {
      detector: "molbio_qpcr_fold_change",
      clean: "RT-qPCR results\nSample\tCt target\tCt GAPDH\tΔCt\tΔΔCt\t2^-ΔΔCt\nCtrl\t24.0\t18.0\t6.0\t0.0\t1.00\nTreated\t22.0\t18.0\t4.0\t-2.0\t4.00",
      mutated: "RT-qPCR results\nSample\tCt target\tCt GAPDH\tΔCt\tΔΔCt\t2^-ΔΔCt\nCtrl\t24.0\t18.0\t6.0\t0.0\t1.00\nTreated\t22.0\t18.0\t4.0\t-2.0\t8.50",
    },
    {
      detector: "molbio_qpcr_fold_change",
      clean: "RT-qPCR results\nSample\tCt target\tCt ACTB\tΔCt\nTreated\t23.4\t18.1\t5.3",
      mutated: "RT-qPCR results\nSample\tCt target\tCt ACTB\tΔCt\nTreated\t23.4\t18.1\t3.2",
    },
    {
      detector: "molbio_cell_flow_partition",
      clean: "Annexin V/PI apoptosis flow cytometry (Q1-Q4)\nGroup\tLive\tEarly apoptosis\tLate apoptosis\tNecrotic\nCtrl\t90.0\t5.0\t3.0\t2.0",
      mutated: "Annexin V/PI apoptosis flow cytometry (Q1-Q4)\nGroup\tLive\tEarly apoptosis\tLate apoptosis\tNecrotic\nCtrl\t90.0\t15.0\t13.0\t2.0",
    },
    {
      detector: "molbio_cell_flow_partition",
      clean: "Cell cycle flow cytometry\nGroup\tG0/G1 (%)\tS (%)\tG2/M (%)\nCtrl\t55.0\t27.0\t18.0",
      mutated: "Cell cycle flow cytometry\nGroup\tG0/G1 (%)\tS (%)\tG2/M (%)\nCtrl\t65.0\t32.0\t18.0",
    },
    {
      detector: "molbio_struct_table1_closure",
      clean: "Table 1. Crystallography refinement statistics\nMetric\tWT\nRwork\t0.185\nRfree\t0.218\nRamachandran favored (%)\t97.5\nRamachandran allowed (%)\t2.3\nRamachandran outliers (%)\t0.2",
      mutated: "Table 1. Crystallography refinement statistics\nMetric\tWT\nRwork\t0.218\nRfree\t0.185\nRamachandran favored (%)\t97.5\nRamachandran allowed (%)\t2.3\nRamachandran outliers (%)\t0.2",
    },
    {
      detector: "molbio_struct_table1_closure",
      clean: "Table 1. Diffraction data collection\nMetric\tNative\nRpim\t0.032\nRmerge\t0.068\nRmeas\t0.075",
      mutated: "Table 1. Diffraction data collection\nMetric\tNative\nRpim\t0.082\nRmerge\t0.068\nRmeas\t0.075",
    },
    {
      detector: "molbio_viability_elisa_bounds",
      clean: "Trypan blue viability assay\nGroup\tCell viability (%)\tMortality (%)\nDrug\t68.0\t32.0",
      mutated: "Trypan blue viability assay\nGroup\tCell viability (%)\tMortality (%)\nDrug\t68.0\t48.0",
    },
    {
      detector: "molbio_viability_elisa_bounds",
      clean: "ELISA spike recovery\nSample\tSpiked (ng/mL)\tMeasured (ng/mL)\tRecovery (%)\nS1\t100.0\t96.0\t96.0",
      mutated: "ELISA spike recovery\nSample\tSpiked (ng/mL)\tMeasured (ng/mL)\tRecovery (%)\nS1\t100.0\t96.0\t118.0",
    },
    {
      detector: "molbio_reagent_cellline_check",
      clean: "Primer list\nGene\tPrimer sequence\tLength (nt)\tGC (%)\nACTB\t5'-ATGGCTCGTAATCGATCCGA-3'\t20\t50.0",
      mutated: "Primer list\nGene\tPrimer sequence\tLength (nt)\tGC (%)\nACTB\t5'-ATGGCTCGTAATCGATCCGA-3'\t22\t50.0",
    },
    {
      detector: "molbio_reagent_cellline_check",
      clean: "Human gastric cancer AGS cells were cultured in Ham's F-12K medium.",
      mutated: "Human gastric cancer BGC-823 cells were cultured in RPMI-1640 medium.",
    },
  ];

  let caught = 0;
  for (const c of cases) {
    assert.equal(scanFieldMolbioStruct(c.clean).length, 0, `Clean baseline FP for ${c.detector}`);
    const hits = scanFieldMolbioStruct(c.mutated).filter((h) => h.detector === c.detector);
    assert.ok(hits.length >= 1, `Mutation missed for ${c.detector}`);
    caught++;
  }
  assert.equal(caught, 12);
});

test("runDeterministicAudit wires scanFieldMolbioStruct cleanly and preserves /audit EXAMPLE_TEXT (0 new findings, 2 total leads)", async () => {
  const exampleText =
    "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";
  const exampleReport = await runDeterministicAudit(exampleText);
  assert.equal(exampleReport.coverage.detectorErrors.length, 0);
  assert.equal(scanFieldMolbioStruct(exampleText).length, 0);
  assert.equal(exampleReport.totalFlags, 2);

  const structSample = [
    "Table 1. Crystallographic refinement statistics",
    "Parameter\tCrystal-A",
    "Rwork\t0.235",
    "Rfree\t0.192",
  ].join("\n");
  const structReport = await runDeterministicAudit(structSample);
  assert.equal(structReport.coverage.detectorErrors.length, 0);
  assert.ok(
    structReport.advancedChecks.some((f) => f.detector === "molbio_struct_table1_closure"),
  );
});

test("field-molbio-struct.ts: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve(import.meta.dirname, "../src/lib/forensics/field-molbio-struct.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+.*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.ok(imports.every((i) => i.startsWith(".")));
  assert.equal(/^\s*\/\//m.test(src), false, "Inline // comments are disallowed");
  assert.equal(/\/\*/.test(src), false, "Inline /* */ comments are disallowed");
});
