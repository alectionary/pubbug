import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeGibbsFreeEnergy,
  computeVantHoffGibbs,
  computeCylindricalPoreDiameterNm,
  computeLangmuirRL,
  computePsoInitialRate,
  computeAdsorptionRemovalPct,
  computeAdsorptionQe,
  computeSupercapEnergyWhKg,
  computeSupercapPowerWKg,
  computeImpedanceMagnitude,
  computeAnalyticalRsdPct,
  normalizeConcUnitScale,
  scanChemGibbsVantHoff,
  scanChemBetPorosity,
  scanChemAdsorptionIsotherm,
  scanChemElectrochemistryStorage,
  scanChemCompositionYieldPh,
  scanChemAnalyticalValidation,
  scanFieldChemistryMaterials,
} = tsReq("../src/lib/forensics/field-chemistry-materials.ts");
const { runGrimScan } = tsReq("../src/lib/forensics/grim.ts");
const { scanInlineStats } = tsReq("../src/lib/forensics/inline-stats.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure chemistry/materials math helpers satisfy Bard, Conway, Thommes/Rouquerol, Ho/McKay, and Simon identities", () => {
  assert.ok(Math.abs(computeGibbsFreeEnergy(18.4, 298.15, 79.2, true) - (18.4 - 298.15 * 0.0792)) < 1e-9);
  assert.ok(Math.abs(computeGibbsFreeEnergy(18.4, 298.15, 0.0792, false) - (18.4 - 298.15 * 0.0792)) < 1e-9);
  assert.ok(Math.abs(computeVantHoffGibbs(298.15, 2.5, false) - (-0.008314462618 * 298.15 * 2.5)) < 1e-9);

  assert.ok(Math.abs(computeCylindricalPoreDiameterNm(0.6, 800) - 3.0) < 1e-9);
  assert.ok(Number.isNaN(computeCylindricalPoreDiameterNm(0.6, 0)));

  assert.ok(Math.abs(computeLangmuirRL(0.05, 100) - 1 / 6) < 1e-9);
  assert.ok(Math.abs(computePsoInitialRate(0.004, 50) - 10) < 1e-9);
  assert.ok(Math.abs(computeAdsorptionRemovalPct(100, 12.5) - 87.5) < 1e-9);
  assert.ok(Math.abs(computeAdsorptionQe(100, 20, 0.05, 0.1) - 40) < 1e-9);

  assert.ok(Math.abs(computeSupercapEnergyWhKg(180, 1.2, false) - 36.0) < 1e-9);
  assert.ok(Math.abs(computeSupercapEnergyWhKg(180, 1.2, true) - 9.0) < 1e-9);
  assert.ok(Math.abs(computeSupercapPowerWKg(20, 72) - 1000) < 1e-9);
  assert.ok(Math.abs(computeImpedanceMagnitude(3, 4) - 5) < 1e-9);
  assert.ok(Math.abs(computeAnalyticalRsdPct(50, 1.5) - 3.0) < 1e-9);

  const ngMl = normalizeConcUnitScale("ng/mL");
  const ugMl = normalizeConcUnitScale("µg/mL");
  assert.ok(ngMl && ugMl && ngMl.dim === ugMl.dim);
  assert.ok(Math.abs(ugMl.scale / ngMl.scale - 1000) < 1e-9);
});

test("chem_gibbs_vant_hoff: catches Gibbs-Helmholtz sign flips, ΔG° != ΔH° - TΔS°, and Van 't Hoff mismatches", () => {
  const badGibbs = [
    "Table 4. Thermodynamic parameters for adsorption of Congo Red",
    "T (K)\tln Kc\tΔG° (kJ/mol)\tΔH° (kJ/mol)\tΔS° (J/(mol·K))",
    "298\t2.10\t-5.20\t24.50\t99.66",
    "308\t2.45\t55.19\t\t",
    "318\t2.75\t+12.40\t\t",
  ].join("\n");
  const hits = scanChemGibbsVantHoff(badGibbs);
  assert.ok(hits.length >= 2);
  assert.ok(hits.every((h) => h.detector === "chem_gibbs_vant_hoff"));
  assert.ok(hits.some((h) => /ΔH° \+ TΔS°/.test(h.label)));
  assert.ok(hits.some((h) => /−RT ln\(K\)/.test(h.label)));

  const cleanGibbs = [
    "Table 4. Thermodynamic parameters (Ho & McKay)",
    "T (K)\tln Kc\tΔG° (kJ/mol)\tΔH° (kJ/mol)\tΔS° (J/(mol·K))",
    "298\t2.10\t-5.20\t24.50\t99.66",
    "308\t2.42\t-6.20\t\t",
    "318\t2.72\t-7.19\t\t",
  ].join("\n");
  assert.equal(scanChemGibbsVantHoff(cleanGibbs).length, 0);
});

test("chem_bet_porosity: catches V_micro > V_total, S_micro > S_BET, and explicit 4V/S contradictions while ignoring BJH/DFT", () => {
  const badBet = [
    "Table 2. Textural properties of activated carbons",
    "Sample\tS_BET (m²/g)\tS_micro (m²/g)\tV_total (cm³/g)\tV_micro (cm³/g)\tAverage pore diameter (4V/S, nm)",
    "AC-1\t800\t990\t0.40\t0.55\t9.50",
  ].join("\n");
  const hits = scanChemBetPorosity(badBet);
  assert.ok(hits.length >= 3);
  assert.ok(hits.some((h) => /V_micro > V_total/.test(h.label)));
  assert.ok(hits.some((h) => /S_micro > S_BET/.test(h.label)));
  assert.ok(hits.some((h) => /4V_total \/ S_BET/.test(h.label)));

  const cleanBjh = [
    "Table 2. N2 adsorption-desorption textural properties (BJH desorption)",
    "Sample\tS_BET (m²/g)\tS_micro (m²/g)\tV_total (cm³/g)\tV_micro (cm³/g)\tBJH pore diameter (nm)",
    "MOF-1\t1200\t920\t0.60\t0.42\t12.4",
  ].join("\n");
  assert.equal(scanChemBetPorosity(cleanBjh).length, 0);
});

test("chem_adsorption_isotherm: catches PSO h != k2*qe^2, impossible RL > 1, RL mismatch, and R% > 100%", () => {
  const badPso = [
    "Table 3. Pseudo-second-order kinetic parameters",
    "C0 (mg/L)\tqe,cal (mg/g)\tk2 (g/mg·min)\th (mg/g·min)\tR²",
    "100\t50.0\t0.0040\t42.0\t0.999",
  ].join("\n");
  const psoHits = scanChemAdsorptionIsotherm(badPso);
  assert.equal(psoHits.length, 1);
  assert.equal(psoHits[0]?.detector, "chem_adsorption_isotherm");

  const badLangmuir = [
    "Table 5. Langmuir isotherm parameters",
    "C0 (mg/L)\tKL (L/mg)\tRL\tRemoval (%)",
    "50\t0.08\t1.42\t106.5",
  ].join("\n");
  const langHits = scanChemAdsorptionIsotherm(badLangmuir);
  assert.ok(langHits.length >= 2);

  const cleanAdsorption = [
    "Table 3. Pseudo-second-order kinetic and Langmuir parameters",
    "C0 (mg/L)\tCe (mg/L)\tRemoval (%)\tqe,cal (mg/g)\tk2 (g/mg·min)\th (mg/g·min)\tKL (L/mg)\tRL",
    "100\t12.0\t88.0\t50.0\t0.0040\t10.0\t0.08\t0.111",
  ].join("\n");
  assert.equal(scanChemAdsorptionIsotherm(cleanAdsorption).length, 0);
});

test("chem_electrochemistry_storage: catches P != 3600E/dt, forgotten 3.6 factor in E, Nyquist |Z| mismatch, and FE/CE > 100%", () => {
  const badSupercap = [
    "Table 2. Symmetric supercapacitor electrochemical performance",
    "Sample\tC_s (F/g)\tΔV (V)\tEnergy density (Wh/kg)\tPower density (W/kg)\tDischarge time (s)",
    "SC-1\t200\t1.0\t100.0\t1200\t100",
  ].join("\n");
  const hits = scanChemElectrochemistryStorage(badSupercap);
  assert.ok(hits.length >= 2);
  assert.ok(hits.some((h) => /3600·E \/ Δt/.test(h.label)));
  assert.ok(hits.some((h) => /3\.6/.test(h.label)));

  const badEis = [
    "Table 3. EIS Nyquist parameters",
    "Sample\tZ' (Ω)\tZ'' (Ω)\t|Z| (Ω)",
    "E1\t30.0\t40.0\t85.0",
  ].join("\n");
  assert.equal(scanChemElectrochemistryStorage(badEis).length, 1);

  const cleanSupercap = [
    "Table 2. Symmetric supercapacitor electrochemical performance",
    "Sample\tC_s (F/g)\tΔV (V)\tEnergy density (Wh/kg)\tPower density (W/kg)\tDischarge time (s)",
    "SC-1\t200\t1.0\t6.94\t250\t100",
    "SC-2\t200\t1.0\t27.78\t1000\t100",
  ].join("\n");
  assert.equal(scanChemElectrochemistryStorage(cleanSupercap).length, 0);
});

test("chem_composition_yield_ph: catches elemental wt%/at% overflow, yield > 100%, pH+pOH != 14, and impossible pH", () => {
  const badComp = [
    "Table 1. XPS elemental composition (at%)",
    "Sample\tC\tN\tO\tFe",
    "Cat-1\t68.4\t14.2\t29.8\t8.5",
  ].join("\n");
  assert.equal(scanChemCompositionYieldPh(badComp).length, 1);

  const badProse =
    "The isolated yield was 114.5%. In aqueous buffer solution, pH = 74 was maintained, with pH = 4.0 and pOH = 7.5 at 25 °C.";
  const proseHits = scanChemCompositionYieldPh(badProse);
  assert.ok(proseHits.length >= 3);

  const cleanComp = [
    "Table 1. XPS elemental composition (at%)",
    "Sample\tC\tN\tO\tFe",
    "Cat-1\t68.4\t10.2\t16.4\t5.0",
  ].join("\n");
  assert.equal(scanChemCompositionYieldPh(cleanComp).length, 0);
});

test("chem_analytical_validation: catches LOD > LOQ (with unit conversion), tabular R² > 1, and RSD% != 100*SD/Mean", () => {
  const badVal = [
    "Table 2. HPLC-MS/MS analytical method validation",
    "Analyte\tR²\tLOD (ng/mL)\tLOQ (ng/mL)\tMean (ng/mL)\tSD\tRSD (%)",
    "Caffeine\t1.042\t12.5\t4.2\t50.0\t2.5\t18.4",
  ].join("\n");
  const hits = scanChemAnalyticalValidation(badVal);
  assert.ok(hits.length >= 3);

  const cleanUnitConverted = [
    "Table 2. LC-MS validation",
    "Analyte\tR²\tLOD (ng/mL)\tLOQ (µg/mL)\tMean\tSD\tRSD (%)",
    "Analyte A\t0.9994\t50.0\t0.15\t100.0\t2.4\t2.40",
  ].join("\n");
  assert.equal(scanChemAnalyticalValidation(cleanUnitConverted).length, 0);
});

test("Synthetic mutation recall suite (12 mutations across all 6 detectors): 0% FP on clean baselines, 100% recall", () => {
  const cases = [
    {
      detector: "chem_gibbs_vant_hoff",
      clean: "Table 1. Adsorption thermodynamics\nT (K)\tΔG° (kJ/mol)\tΔH° (kJ/mol)\tΔS° (J/mol·K)\n298\t-5.20\t24.50\t99.66",
      mutated: "Table 1. Adsorption thermodynamics\nT (K)\tΔG° (kJ/mol)\tΔH° (kJ/mol)\tΔS° (J/mol·K)\n298\t54.20\t24.50\t99.66",
    },
    {
      detector: "chem_gibbs_vant_hoff",
      clean: "Table 1. Van 't Hoff parameters\nT (K)\tln K\tΔG° (kJ/mol)\n300\t2.00\t-4.99",
      mutated: "Table 1. Van 't Hoff parameters\nT (K)\tln K\tΔG° (kJ/mol)\n300\t2.00\t+4.99",
    },
    {
      detector: "chem_bet_porosity",
      clean: "Table 2. BET textural properties\nSample\tS_BET (m²/g)\tV_total (cm³/g)\tV_micro (cm³/g)\nC1\t900\t0.55\t0.32",
      mutated: "Table 2. BET textural properties\nSample\tS_BET (m²/g)\tV_total (cm³/g)\tV_micro (cm³/g)\nC1\t900\t0.32\t0.55",
    },
    {
      detector: "chem_bet_porosity",
      clean: "Table 2. BET textural properties\nSample\tS_BET (m²/g)\tV_total (cm³/g)\tAverage pore diameter (4V/S, nm)\nC1\t800\t0.40\t2.00",
      mutated: "Table 2. BET textural properties\nSample\tS_BET (m²/g)\tV_total (cm³/g)\tAverage pore diameter (4V/S, nm)\nC1\t800\t0.40\t8.50",
    },
    {
      detector: "chem_adsorption_isotherm",
      clean: "Table 3. Pseudo-second-order kinetics\nSample\tqe,cal (mg/g)\tk2 (g/mg·min)\th (mg/g·min)\nS1\t40.0\t0.005\t8.00",
      mutated: "Table 3. Pseudo-second-order kinetics\nSample\tqe,cal (mg/g)\tk2 (g/mg·min)\th (mg/g·min)\nS1\t40.0\t0.005\t24.00",
    },
    {
      detector: "chem_adsorption_isotherm",
      clean: "Table 4. Langmuir isotherm\nC0 (mg/L)\tKL (L/mg)\tRL\n50\t0.10\t0.167",
      mutated: "Table 4. Langmuir isotherm\nC0 (mg/L)\tKL (L/mg)\tRL\n50\t0.10\t1.350",
    },
    {
      detector: "chem_electrochemistry_storage",
      clean: "Table 5. Supercapacitor metrics\nDevice\tEnergy density (Wh/kg)\tPower density (W/kg)\tDischarge time (s)\nD1\t25.0\t900.0\t100.0",
      mutated: "Table 5. Supercapacitor metrics\nDevice\tEnergy density (Wh/kg)\tPower density (W/kg)\tDischarge time (s)\nD1\t25.0\t2400.0\t100.0",
    },
    {
      detector: "chem_electrochemistry_storage",
      clean: "Table 6. Nyquist EIS\nSample\tZ' (Ω)\tZ'' (Ω)\t|Z| (Ω)\nS1\t6.0\t8.0\t10.0",
      mutated: "Table 6. Nyquist EIS\nSample\tZ' (Ω)\tZ'' (Ω)\t|Z| (Ω)\nS1\t6.0\t8.0\t19.0",
    },
    {
      detector: "chem_composition_yield_ph",
      clean: "Table 1. EDS elemental composition (wt%)\nSample\tC\tO\tTi\nM1\t42.0\t28.0\t30.0",
      mutated: "Table 1. EDS elemental composition (wt%)\nSample\tC\tO\tTi\nM1\t62.0\t38.0\t30.0",
    },
    {
      detector: "chem_composition_yield_ph",
      clean: "The reaction gave an isolated yield of 92.4% in aqueous buffer at pH = 7.4 (pOH = 6.6).",
      mutated: "The reaction gave an isolated yield of 118.4% in aqueous buffer at pH = 7.4 (pOH = 6.6).",
    },
    {
      detector: "chem_analytical_validation",
      clean: "Table 2. Analytical method validation\nAnalyte\tLOD (ng/mL)\tLOQ (ng/mL)\nA1\t1.2\t3.9",
      mutated: "Table 2. Analytical method validation\nAnalyte\tLOD (ng/mL)\tLOQ (ng/mL)\nA1\t8.5\t3.9",
    },
    {
      detector: "chem_analytical_validation",
      clean: "Table 2. Precision validation\nAnalyte\tMean (mg/L)\tSD\tRSD (%)\nA1\t50.0\t1.5\t3.00",
      mutated: "Table 2. Precision validation\nAnalyte\tMean (mg/L)\tSD\tRSD (%)\nA1\t50.0\t1.5\t14.50",
    },
  ];

  let caught = 0;
  for (const c of cases) {
    assert.equal(scanFieldChemistryMaterials(c.clean).length, 0, `Clean baseline FP for ${c.detector}`);
    const hits = scanFieldChemistryMaterials(c.mutated).filter((h) => h.detector === c.detector);
    assert.ok(hits.length >= 1, `Mutation missed for ${c.detector}`);
    caught++;
  }
  assert.equal(caught, 12);
});

test("runDeterministicAudit wires scanFieldChemistryMaterials cleanly and preserves EXAMPLE_TEXT = 2 leads", async () => {
  const exampleText =
    "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";
  const exReport = await runDeterministicAudit(exampleText);
  assert.equal(exReport.coverage.detectorErrors.length, 0);
  assert.equal(exReport.totalFlags, 2);
  assert.equal(scanFieldChemistryMaterials(exampleText).length, 0);

  const badChem =
    "Table 1. Validation\nAnalyte\tLOD (ng/mL)\tLOQ (ng/mL)\nBenzene\t15.0\t4.5";
  const chemReport = await runDeterministicAudit(badChem);
  assert.equal(chemReport.coverage.detectorErrors.length, 0);
  assert.ok(chemReport.advancedChecks.some((f) => f.detector === "chem_analytical_validation"));
});

test("Disjoint -FP lane hardening (grim.ts & inline-stats.ts): eliminates scientific-notation, chemical-unit, and post-hoc ANOVA/LMM FPs with 0 TP loss", () => {
  const sciNotGrimFp =
    "Null maps (n = 41 simulations) mean = 1.03 × 10 −2 (s.d. = 3.29 × 10 −4); PVALB (n = 41 simulations) mean = 8.28 × 10 −3 (s.d. = 1.76 × 10 −4).";
  assert.equal(runGrimScan(sciNotGrimFp).length, 0);

  const chemUnitsGrimFp = [
    "Surface area measurement showed mean = 3.43 m²/g (n = 12).",
    "Solution concentration was M = 4.17 µg/mL, n = 12.",
    "Reactor temperature averaged mean = 25.43 °C (n = 12).",
    "Buffer acidity was M = 7.43 pH, n = 12.",
    "Nanoparticle diameter averaged mean = 14.43 nm (n = 12).",
    "Adsorption enthalpy was mean = 18.43 kJ/mol, n = 12.",
    "Electrode potential was mean = 1.43 mV, n = 12.",
    "Water trace metal concentration was mean = 2.43 ppm (n = 12).",
  ].join(" ");
  assert.equal(runGrimScan(chemUnitsGrimFp).length, 0);

  assert.equal(runGrimScan("For the 12 students, M = 3.43, n = 12.").length, 1);
  assert.equal(runGrimScan("Baseline NIHSS score showed M = 3.20, SD = 0.62, n = 5.").length, 1);

  const tukeyPostHocFp =
    "One-way ANOVA across four catalyst groups was followed by Tukey's post-hoc pairwise comparisons: CatA: M = 12.40, SD = 2.10, CatB: M = 15.80, SD = 2.30, t(56) = 3.12, p = .003.";
  assert.equal(scanInlineStats(tukeyPostHocFp).length, 0);

  const lmmSatterthwaiteFp =
    "Linear mixed-effects model with Satterthwaite degrees of freedom (emmeans): Low: M = 4.10, SD = 1.20, High: M = 5.40, SD = 1.35, t(44.2) = 2.45, p = .018.";
  assert.equal(scanInlineStats(lmmSatterthwaiteFp).length, 0);

  const sciNotTFp =
    "We enrolled 20 Control and 20 Treated participants. Control: M = 10.00, SD = 2.00, Treated: M = 10.01, SD = 2.00, t(38) = 1.58 × 10^-2.";
  assert.equal(scanInlineStats(sciNotTFp).length, 0);

  const trueBadInlineT =
    "We enrolled 20 Control and 20 Treated participants. Control: M = 10.00, SD = 2.00, Treated: M = 12.00, SD = 2.00, t(38) = 8.45, p < .001.";
  assert.ok(scanInlineStats(trueBadInlineT).some((f) => f.detector === "inline_t_replay"));

  const trueBadPairedT =
    "Paired-samples t-test (n = 25) showed Pre: M = 10.00, SD = 2.00, Post: M = 11.00, SD = 2.00, t(24) = 0.40, p = .69.";
  assert.ok(scanInlineStats(trueBadPairedT).some((f) => f.detector === "inline_paired_t_bounds"));
});

test("chem_bet_porosity & chem_gibbs_vant_hoff: suppress Micromeritics t-plot negative-intercept FPs (PMC13164738) and negated (-) ΔS° headers (PMC12769694) while preserving true TPs", () => {
  const pmc13164738Table1 = [
    "Table 1. The parameters of N2 adsorption-desorption isotherm.",
    "Sample\tS_BET (m²/g)\tS_micro (m²/g)\tS_ext (m²/g)\tV_total (cm³/g)\tD_average (nm)",
    "BBC\t49.44\t-\t63.01\t0.10\t8.01",
    "WSBC\t24.49\t4.57\t19.92\t0.04\t6.14",
    "RSBC\t496.77\t446.60\t50.17\t0.31\t2.50",
  ].join("\n");
  assert.equal(scanChemBetPorosity(pmc13164738Table1).length, 0);

  const trueBadSextLargeOvershoot = [
    "Table 1. N2 adsorption-desorption parameters",
    "Sample\tS_BET (m²/g)\tS_micro (m²/g)\tS_ext (m²/g)\tV_total (cm³/g)\tD_average (nm)",
    "BadOvershoot\t49.44\t-\t95.00\t0.10\t8.01",
    "BadHighArea\t250.0\t-\t310.0\t0.40\t6.40",
    "BadPositiveMicro\t49.44\t15.00\t63.01\t0.10\t8.01",
    "BadMicroporous\t49.44\t-\t63.01\t0.02\t1.90",
  ].join("\n");
  const betHits = scanChemBetPorosity(trueBadSextLargeOvershoot);
  assert.equal(betHits.length, 4);
  assert.ok(betHits.every((h) => h.detector === "chem_bet_porosity" && /S_ext > S_BET/.test(h.label)));

  const pmc12769694Table3 = [
    "Table 3. Thermodynamic parameters for MB adsorption onto natural zeolite.",
    "Dye\tΔH° (kJ/mol)\t(-) ΔS° (J/mol.K)\tΔG° (kJ/mol)\t\t",
    "\t\t\t298 K\t308 K\t318 K",
    "MB\t-44.081\t64.65\t-24.85\t-24.08\t-23.56",
  ].join("\n");
  assert.equal(scanChemGibbsVantHoff(pmc12769694Table3).length, 0);

  const trueBadNegHeaderGibbs = [
    "Table 3. Thermodynamic parameters for adsorption",
    "Dye\tΔH° (kJ/mol)\t(-) ΔS° (J/mol.K)\tΔG° (kJ/mol)\t\t",
    "\t\t\t298 K\t308 K\t318 K",
    "MB\t-44.081\t64.65\t-63.35\t-64.00\t-64.64",
  ].join("\n");
  assert.equal(scanChemGibbsVantHoff(trueBadNegHeaderGibbs).length, 3);
});

test("field-chemistry-materials.ts: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve(import.meta.dirname, "../src/lib/forensics/field-chemistry-materials.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+.*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.ok(imports.every((i) => i.startsWith(".")));
  assert.equal(/^\s*\/\//m.test(src), false, "Inline // comments are disallowed");
  assert.equal(/\/\*/.test(src), false, "Inline /* */ comments are disallowed");
});
