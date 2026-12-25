import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const {
  scanMolbioEnzymeKinetics,
  scanMolbioViabilityElisaBounds,
  scanMolbioReagentCelllineCheck,
} = tsReq("../src/lib/forensics/field-molbio-struct.ts");
const {
  scanEngEePowerRf,
  scanEngChemeReactorBalance,
} = tsReq("../src/lib/forensics/field-ee-cheme-sys.ts");
const {
  scanTrialOncologyRecist,
  scanClinicalPhysioMetabolic,
} = tsReq("../src/lib/forensics/field-bayesian-trials.ts");

test("1. molbio_enzyme_kinetics: JATS spaced Km, small-caps mm, and partial eff units produce 0 FPs while preserving C-526 TP", () => {
  // PMC13311991 shape: JATS "K M (mM)" + "k cat / K M (s −1 mM −1 )"
  const jatsSpacedKm = [
    "Table 2 Determination of kinetic parameters of Gt AOX variants.",
    "Enzyme\tSpecific activity (U/mg)\tk cat (s −1 )\tK M (mM)\tk cat / K M (s −1 mM −1 )\tFold",
    "WT\t12.4\t8.9\t3.7\t2.4\t1.0",
    "M2\t21.0\t14.2\t2.8\t5.1\t2.1",
  ].join("\n");
  assert.equal(scanMolbioEnzymeKinetics(jatsSpacedKm).length, 0);

  // PMC13835017 shape: JATS small-caps "K M (m m )" and "k cat / K M (s −1 ·m m −1 )"
  const smallCapsMm = [
    "Table 2 Steady-state kinetic parameters of PcPOx WT and H158Y.",
    "Substrate\tK M (m m )\tk cat (s −1 )\tk cat / K M (s −1 ·m m −1 )",
    "D-Glucose\t0.88\t18\t21",
    "D-Galactose\t4.2\t9.5\t2.3",
  ].join("\n");
  assert.equal(scanMolbioEnzymeKinetics(smallCapsMm).length, 0);

  // PMC13852957 shape: "K M,app (μM)", "k cat (min −1 )", "k cat / K M,app (M −1 s −1 )"
  const kmAppMin = [
    "Table 1 Steady-state kinetic characterization of TrpD and mutants.",
    "Varied substrate\tK M,app (μM)\tk cat (min −1 )\tk cat / K M,app (M −1 s −1 )",
    "WT\t43\t15\t5900",
    "R193A\t120\t24\t3300",
  ].join("\n");
  assert.equal(scanMolbioEnzymeKinetics(kmAppMin).length, 0);

  // PMC13864138 shape: author omitted -1 on μM in kcat/Km unit "(min −1 μM)"
  const missingInvExp = [
    "Table 2 Kinetic parameters of TbADAT2/3.",
    "Enzyme\tk cat (min −1 )\tK M (μM)\tk cat /K M (min −1 μM)",
    "Wild type\t1.9\t1.8\t1.04",
    "H300K\t0.18\t1.3\t0.15",
  ].join("\n");
  assert.equal(scanMolbioEnzymeKinetics(missingInvExp).length, 0);

  // TP retention (C-526 / PMC13806659 shape): 10x kcat/Km error must still fire
  const tpKinetics = [
    "Table 2 SpCAPADH steady-state kinetics.",
    "Enzyme\tSubstrate\tk cat-app (s −1 )\tK m (µM)\tk cat / K m (M −1 s −1 )",
    "SpDH\tNADPH\t3.6\t36\t1.0 × 10 6",
  ].join("\n");
  const tpHits = scanMolbioEnzymeKinetics(tpKinetics);
  assert.ok(tpHits.length >= 1, "must preserve 10x catalytic efficiency error TP");
});

test("2. molbio_viability_elisa_bounds: MIC ug/mL, narrative review tables, and relative zone of inhibition produce 0 FPs while preserving TPs", () => {
  // PMC13818863 shape: merged header "Inhibitory concentrations (µg/ml)" over "MIC"
  const micTable = [
    "Table 4 Antimicrobial susceptibility results.",
    "Isolate\tInhibitory concentrations (µg/ml)\t",
    "\tMIC\tMBC",
    "Strain A\t256\t512",
    "Strain B\t128\t256",
  ].join("\n");
  assert.equal(scanMolbioViabilityElisaBounds(micTable).length, 0);

  // PMC13860913 shape: narrative literature review column mentioning both viability and inhibition
  const narrativeReview = [
    "Table 1 Summary of quercetin studies in glioblastoma.",
    "Year\tRef\tConcentrations Used and Respective Effects",
    "2019\t[12]\t25, 50, 100 µM. Reduced proliferation with 40-60% inhibition and no loss of MTT viability.",
    "2020\t[13]\t30, 50, 100 µM. Induced apoptosis and cell cycle arrest with 70% inhibition.",
  ].join("\n");
  assert.equal(scanMolbioViabilityElisaBounds(narrativeReview).length, 0);

  // PMC13890436 shape: % Mean Zone of Inhibition relative to reference standard (>100% valid)
  const zoneInhib = [
    "Table 5 Antibacterial activity relative to ciprofloxacin standard.",
    "Sample\tMean Zone (mm)\t% Mean Zone of Inhibition",
    "Sample 1\t24.1\t109.05",
    "Standard\t22.1\t100.00",
  ].join("\n");
  assert.equal(scanMolbioViabilityElisaBounds(zoneInhib).length, 0);

  // TP retention: genuine cytotoxicity > 100% and viability + mortality != 100%
  const tpViab = [
    "Table 3 Cytotoxicity assay results (MTT).",
    "Treatment\tCell Viability (%)\tCytotoxicity (%)",
    "Drug 10 uM\t72.0\t45.0",
    "Drug 50 uM\t10.0\t128.5",
  ].join("\n");
  const tpHits = scanMolbioViabilityElisaBounds(tpViab);
  assert.ok(tpHits.length >= 2, "must preserve genuine viability/cytotoxicity TPs");
});

test("3. molbio_reagent_cellline_check: paired F-/R- primer prefixes and third-party ICLAC citations produce 0 FPs while preserving TPs", () => {
  // PMC13873083 shape: F-/R- prefixed paired primers (both spaced and JATS break-stripped)
  const pairedPrimers = [
    "Table 1 qRT-PCR primer sequences.",
    "Gene\tPrimer sequence",
    "TNFa\tF-CAGAGACGCCTCAGTCGAAG R-GAGACGTTTGCTGGTTTCCATG",
    "IL6\tF-GGTTCGTTACTGCCCTTTCCR-CGATTGTGTGAAGCTCCTGG",
  ].join("\n");
  assert.equal(scanMolbioReagentCelllineCheck(pairedPrimers).length, 0);

  // PMC13789366 shape: third-party literature citation of ICLAC line SMMC-7721
  const citedIclac =
    "Introduction. Sun et al. showed that GA inhibits the proliferation of HepG2 and SMMC-7721 human hepatocellular carcinoma cells by inducing apoptosis. In our study we used primary mouse hepatocytes.";
  assert.equal(scanMolbioReagentCelllineCheck(citedIclac).length, 0);

  // TP retention: genuine non-IUPAC typo after F- prefix AND authors' own experimental SMMC-7721 use
  const tpPrimer = [
    "Table 1 Primer sequences.",
    "Gene\tPrimer sequence",
    "ACTB\tF-CAGAGACGCXTCAGTCGAAG",
  ].join("\n");
  assert.ok(
    scanMolbioReagentCelllineCheck(tpPrimer).some((f) => /Non-IUPAC/i.test(f.label)),
    "must preserve non-IUPAC nucleotide detection after stripping F- prefix",
  );

  const tpIclac =
    "Methods. Human hepatocellular carcinoma SMMC-7721 cells were obtained from the cell bank and cultured in DMEM supplemented with 10% FBS.";
  assert.ok(
    scanMolbioReagentCelllineCheck(tpIclac).some((f) => /SMMC-7721/i.test(f.label)),
    "must preserve experimental ICLAC cell line warning",
  );
});

test("4. eng_ee_power_rf: qRT-PCR amplification efficiency (90-110%) produces 0 FPs while preserving converter efficiency >100% TP", () => {
  // PMC13857790 shape: biology paper mentioning RF/amplifier with qPCR Amplification Efficiency >100%
  const qpcrTable = [
    "Methods: Signal was routed through an RF amplifier. Quantitative PCR used SYBR Green.",
    "Table 1 List of qRT-PCR primers used in this study.",
    "Gene\tForward Primer\tReverse Primer\tAmplification Efficiency",
    "GAPDH\tATGCTAGCTAGCTAGC\tGCTAGCTAGCTAGCAT\t103.5%",
    "ACTB\tTTGGCCAATTGGCCAA\tCCAATTGGCCAATTGG\t101.8%",
  ].join("\n");
  assert.equal(scanEngEePowerRf(qpcrTable).length, 0);

  // TP retention: DC-DC buck converter efficiency > 100%
  const tpConverter = [
    "Table 2 Measured DC-DC buck converter performance.",
    "Load\tP_in (W)\tP_out (W)\tEfficiency (%)",
    "Full load\t100.0\t95.0\t106.4%",
  ].join("\n");
  assert.ok(scanEngEePowerRf(tpConverter).length >= 1, "must preserve converter efficiency >100% TP");
});

test("5. eng_cheme_reactor_balance: agronomic mass yield, XRD/Raman additive loading, and OLED host-dopant tables produce 0 FPs while preserving TPs", () => {
  // PMC13780160 shape: agronomic mulching yield table with (g), (t ha-1), and C.D statistical row
  const agroTable = [
    "Table 7 Effect of mulching material on the harvested weight of plant.",
    "Treatment\tYield\t\t",
    "\tPlant + Head (g)\tHead (g)\tyield (t ha-1)",
    "Black mulch\t1450.2\t980.5\t42.3",
    "C.D (p ≤ 0.05)\t115.433\t88.210\t3.4",
  ].join("\n");
  assert.equal(scanEngChemeReactorBalance(agroTable).length, 0);

  // PMC13853963 shape: XRD/Raman crystallite table with "2.5 wt % Additive Loading" in caption
  const xrdTable = [
    "Table 3 Crystallite Parameters Obtained from XRD and Raman Profiles of Starch Biopolymer Modified with Gr at 2.5 wt % Additive Loading.",
    "Sample\td002 [Å]\tfwhm [deg]\tLc (using 002) [nm]\tLa (using 110) [nm]\tg\tLa [nm]",
    "SGO10 (2.5 wt %)\t3.360\t0.31\t25.94\t77.9\t0.86\t76.1 ± 2.0",
  ].join("\n");
  assert.equal(scanEngChemeReactorBalance(xrdTable).length, 0);

  // PMC13841641 shape: OLED doped film rate constants with "50 wt%" in column 0 header
  const oledTable = [
    "Table 2 Rate constants of PXB-Cz and PXB-DiCz doped films.",
    "SiCzCz:N-type (40 nm:50 wt%)\tΦ total (%)\tΦ p (%)\tΦ d (%)\tτ p (ns)\tτ d (µs)\tk r (10 7 s −1 )",
    "PXB-Cz\t70\t67\t3\t20.1\t2.4\t3.31",
    "PXB-DiCz\t79\t77\t2\t16.6\t2.1\t4.62",
  ].join("\n");
  assert.equal(scanEngChemeReactorBalance(oledTable).length, 0);

  // TP retention: catalytic reactor yield >100% and syngas composition >100%
  const tpReactor = [
    "Table 1 Catalytic CO2 hydrogenation reactor performance.",
    "Catalyst\tConversion (%)\tSelectivity (%)\tYield (%)",
    "Cu/ZnO\t42.0\t85.0\t112.4",
  ].join("\n");
  assert.ok(scanEngChemeReactorBalance(tpReactor).length >= 1, "must preserve reactor yield >100% TP");

  const tpComp = [
    "Table 2 Syngas product composition (mol %).",
    "Run\tH2\tCO\tCO2\tCH4",
    "Run 1\t45.0\t35.0\t25.5\t13.0",
  ].join("\n");
  assert.ok(scanEngChemeReactorBalance(tpComp).length >= 1, "must preserve composition row >100% TP");
});

test("6. trial_oncology_recist: meta-analysis Trials/I2 columns and multi-section response tables produce 0 FPs while catching within-panel C-530 TP", () => {
  // PMC13856543 shape: meta-analysis summary with Trials (n) and I2 columns
  const metaTable = [
    "Table 2 Meta-analysis of RECIST response endpoints.",
    "Outcome\tTrials (n)\tEvents\tRR (95% CI)\tP value\tI 2",
    "Complete response\t5\t20/477 vs 4/350\t2.97 (1.13–7.83)\t0.027\t0%",
    "Partial response\t5\t273/477 vs 129/350\t1.60 (1.37–1.88)\t<0.0001\t30%",
    "Stable disease\t5\t110/477 vs 140/350\t0.62 (0.45–0.85)\t0.003\t44%",
    "ORR\t7\t293/477 vs 133/350\t1.72 (1.41–2.10)\t<0.0001\t15%",
    "DCR\t7\t403/477 vs 273/350\t1.15 (1.02–1.30)\t0.02\t64%",
  ].join("\n");
  assert.equal(scanTrialOncologyRecist(metaTable).length, 0);

  // PMC13873964 shape: multi-section table (RECIST 1.1 sums to 100.0%, followed by Clinical and Biochemical sections)
  const multiSectionClean = [
    "Table 2 Treatment response assessment.",
    "Response category\tn (%)",
    "RECIST 1.1 response\t",
    "CR\t1 (0.8%)",
    "PR\t31 (24.2%)",
    "SD\t66 (51.6%)",
    "PD\t16 (12.5%)",
    "Not evaluable\t14 (10.9%)",
    "Clinical response\t",
    "Improved\t72 (56.3%)",
    "Stable\t40 (31.3%)",
    "Biochemical response (chromogranin A)\t",
    "Unknown\t29 (22.7%)",
  ].join("\n");
  assert.equal(scanTrialOncologyRecist(multiSectionClean).length, 0);

  // TP retention (C-530 / PMC13797351 shape): within-panel Symptomatic CR 66% + PR 64% = 130% while clean Hormonal/Radiological panels stay quiet
  const multiSectionTp = [
    "Complete response (CR), partial response (PR), stable disease (SD), and progressive disease (PD) were assessed per RECIST.",
    "Table 3 Response to radionuclide therapy.",
    "Response\t131 I-MIBG\t177 Lu-DOTATATE\tP value\tCombined",
    "Symptomatic\t\t\t\t",
    "CR\t2/3 (67%)\t4/6 (66%)\t1.0\t6/9 (67%)",
    "PR\t0/3 (−)\t2/6 (64%)\t0.3\t2/9 (22%)",
    "SD\t1/3 (33%)\t0/6 (−)\t0.1\t1/9 (11%)",
    "PD\t0/3 (−)\t0/6 (−)\t1.0\t0/9 (−)",
    "Radiological response\t\t\t\t",
    "CR\t0/6 (−)\t0/7 (−)\t—\t0/13 (−)",
    "PR\t1/6 (17%)\t0/7 (−)\t0.26\t1/13 (8%)",
    "SD\t5/6 (83%)\t7/7 (100%)\t0.16\t12/13 (92%)",
    "PD\t0/6 (−)\t0/7 (−)\t—\t0/13 (−)",
  ].join("\n");
  const recistHits = scanTrialOncologyRecist(multiSectionTp);
  assert.equal(recistHits.length, 1, "must flag only the genuine Symptomatic 177Lu-DOTATATE 130% panel");
  assert.match(recistHits[0].label, /177 Lu-DOTATATE.*Symptomatic/i);
  assert.match(recistHits[0].reported, /130\.0%/);
});

test("7. clinical_physio_metabolic: exposure duration / half-life tables in days produce 0 FPs while preserving lipid conservation TP", () => {
  // PMC13875259 shape: biological half-life / weather exposure duration table
  const halfLifeTable = [
    "Table 1 Estimated biological half-life of the metabolic outcomes.",
    "Metabolic outcome\tDuration of weather exposure, half-life, lifespan or exposure-period",
    "Total cholesterol\t90 days and 7 days*",
    "HDL\t90 days and 7 days*",
    "Triglycerides\t90 days and 7 days*",
    "LDL\t90 days and 7 days*",
  ].join("\n");
  assert.equal(scanClinicalPhysioMetabolic(halfLifeTable).length, 0);

  // TP retention: genuine LDL + HDL > TC conservation violation
  const tpLipid = [
    "Table 2 Fasting lipid panel (mg/dL).",
    "Parameter\tIntervention\tControl",
    "Total cholesterol\t180.0\t195.0",
    "HDL-C\t65.0\t52.0",
    "LDL-C\t135.0\t118.0",
    "Triglycerides\t110.0\t125.0",
  ].join("\n");
  assert.ok(
    scanClinicalPhysioMetabolic(tpLipid).some((f) => /LDL \+ HDL exceeds Total Cholesterol/i.test(f.label)),
    "must preserve genuine lipid conservation TP",
  );
});

test("8. Round 3 out-of-sample FP guards: Inhibition constant (uM), review-article ICLAC, RECIST Non-CR/non-PD DCR, and ICU 24h extrema anion gap", () => {
  // PMC12771116 shape: "Inhibition constant (μM)" (Ki from docking, not % inhibition)
  const kiDocking = [
    "Table 3 Molecular docking results.",
    "s.no.\tPDB ID\tBinding Energy (kcal/mol)\tInhibition constant (μM)",
    "2\tStaphylococcus aureus\t-4.87\t270.39",
  ].join("\n");
  assert.equal(scanMolbioViabilityElisaBounds(kiDocking).length, 0);

  // PMC12785003 shape: review article summarizing published SMMC-7721 studies without experimental culture methods
  const reviewIclac =
    "This review summarizes the pharmacology of hinokiflavone across cancer models. In SMMC-7721 and HepG2 HCC cell lines, exposure resulted in G0/G1 arrest [64].";
  assert.equal(scanMolbioReagentCelllineCheck(reviewIclac).length, 0);

  // PMC12752525 shape (C-533): RECIST 1.1 table with Non-CR/non-PD row
  // Col 2 (Within RT): 3+6+4+2 = 15 (88.2%) is valid RECIST 1.1 DCR -> 0 FP
  // Col 3 (Outside RT): 2+4+4+0 = 10 (58.8%) vs printed DCR 9 (52.9%) -> must still catch TP!
  const nonCrPdTable = [
    "Responses were assessed per RECIST v1.1.",
    "Table 2 Objective response rate.",
    "Response\tAll lesions (N = 17)\tWithin radiation field (N = 17)\tOutside radiation field (N = 17)",
    "Complete response\t2 (11.8)\t3 (17.6)\t2 (11.8)",
    "Partial response\t5 (29.4)\t6 (35.3)\t4 (23.5)",
    "Stable disease\t4 (23.5)\t4 (23.5)\t4 (23.5)",
    "Non-CR/non-PD\t0 (0)\t2 (11.8)\t0 (0)",
    "PD\t6 (35.3)\t2 (11.8)\t7 (41.2)",
    "ORR\t7 (41.2)\t9 (52.9)\t6 (35.3)",
    "DCR\t11 (64.7)\t15 (88.2)\t9 (52.9)",
  ].join("\n");
  const dcrHits = scanTrialOncologyRecist(nonCrPdTable);
  assert.equal(dcrHits.length, 1, "must pass Within RT (3+6+4+2=15) and flag only Outside RT (2+4+4+0=10 != 9)");
  assert.match(dcrHits[0].label, /Outside radiation field/i);

  // PMC12780399 shape: MIMIC-IV retrospective ICU table selecting most severe (highest/lowest) 24h lab values
  const mimicAg = [
    "Methods: From MIMIC-IV, laboratory indicators within the first 24 hours of ICU admission were selected to reflect the most severe degree of disease (highest or lowest value).",
    "Table 1 Baseline characteristics.",
    "Variable\tTotal\tNo steroid",
    "Anion gap (mmol/L)\t16.00 (4.32)\t16.02 (4.31)",
    "Bicarbonate (mmol/L)\t25.01 (6.02)\t24.78 (6.04)",
    "Chloride (mmol/L)\t102.95 (6.66)\t103.33 (6.68)",
    "Sodium (mEq/L)\t137.17 (5.32)\t137.30 (5.23)",
  ].join("\n");
  assert.equal(scanClinicalPhysioMetabolic(mimicAg).length, 0);

  // TP retention: standard simultaneous BMP anion gap mismatch must still fire
  const tpAg = [
    "Table 1 Admission serum electrolytes.",
    "Variable\tCohort A",
    "Sodium (mEq/L)\t138.0",
    "Chloride (mEq/L)\t103.0",
    "Bicarbonate (mEq/L)\t24.0",
    "Anion gap (mEq/L)\t18.5",
  ].join("\n");
  assert.ok(
    scanClinicalPhysioMetabolic(tpAg).some((f) => /Anion gap contradicts/i.test(f.label)),
    "must preserve standard simultaneous anion gap TP",
  );
});
