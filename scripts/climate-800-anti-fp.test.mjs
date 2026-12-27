import test from "node:test";
import assert from "node:assert/strict";
import { require as tsRequire } from "./load-engine.mjs";

const { scanEarthHydroNseRsr } = tsRequire("../src/lib/forensics/field-earth-env.ts");
const {
  scanEngEePowerRf,
  scanEngBatteryStorage,
  scanEngChemeReactorBalance,
  scanEngSysPerfScaling,
} = tsRequire("../src/lib/forensics/field-ee-cheme-sys.ts");
const {
  parseTablesFromText,
  scanExtremeSmdTables,
  scanTablePointOutsideCi,
  scanProseRatioCiBounds,
} = tsRequire("../src/lib/forensics/clinical-tables.ts");
const { scanMixtureEnumerationTables } = tsRequire("../src/lib/forensics/sem-advanced.ts");
const { scanPhysParticleFitStats } = tsRequire("../src/lib/forensics/field-physics-astro.ts");
const {
  scanEcoQuantgenHeritability,
  scanEcoPopgenFstats,
} = tsRequire("../src/lib/forensics/field-ecology-genetics.ts");
const { scanMlRegressionMetrics } = tsRequire("../src/lib/forensics/field-ml-benchmarks.ts");
const { scanThermalEnergyBounds } = tsRequire("../src/lib/forensics/field-eng-omics.ts");
const { scanChemAnalyticalValidation } = tsRequire(
  "../src/lib/forensics/field-chemistry-materials.ts",
);
const { runLogicChecks } = tsRequire("../src/lib/forensics/logic-checks.ts");

test("1. earth_hydro_nse_rsr: aligns repeating NSE/RMSE/MAE & NSE/RVE offset tables, skips collapsed cells & % improvements, preserves real NSE > 1", () => {
  const repeatingOffsetTable = [
    "Hydrological watershed discharge Nash-Sutcliffe model evaluation.",
    "Table 4.3: Comparison of ERA-Interim 2 m temperature with meteorological stations.",
    "Group 1\tGarmisch (719 m)\tZugspitzplatt (2250 m)\tZugspitze (2964 m)",
    "NSE\tRMSE\tMAE\tNSE\tRMSE\tMAE\tNSE\tRMSE\tMAE",
    "T3h\t0.85\t3.45\t2.93\t0.45\t5.55\t4.84\t-1.00\t9.92\t9.22",
    "Tday\t0.88\t3.10\t2.60\t0.50\t5.12\t4.40\t-0.79\t8.61\t7.78",
  ].join("\n");
  assert.equal(scanEarthHydroNseRsr(repeatingOffsetTable).length, 0);

  const alternatingNseRve = [
    "Hydrological SWAT catchment discharge Nash-Sutcliffe calibration.",
    "NSE\tRVE\tNSE\tRVE\tNSE\tRVE",
    "Calibration\t0.39\t-0.7\t0.78\t-4\t0.5\t-19.3",
    "Validation\t0.76\t4.2\t0.78\t11.1\t0.51\t-2.4",
  ].join("\n");
  assert.equal(scanEarthHydroNseRsr(alternatingNseRve).length, 0);

  const collapsedPdfRow = [
    "Hydrological discharge Nash-Sutcliffe coefficient (NS).",
    "RMSE\tRE\tNS\tRMSE\tRE\tNS\tRMSE\tRE\tNS",
    "2001-2002\t143.94 12.74 0.942 36.32 3.751 0.996\t46.47\t4.11\t0.994",
  ].join("\n");
  assert.equal(scanEarthHydroNseRsr(collapsedPdfRow).length, 0);

  const pctImprovementTable = [
    "Hydrological streamflow watershed RMSE and MAE improvements.",
    "Table 2.2 RMSE and MAE improvements relative to the conventional KM method",
    "Station\tKM\tKM\tImprovements in RM + KM\tImprovements in RM + KM\tImprovements in KMRM\tImprovements in KMRM",
    "Station\tRMSE (m)\tMAE (m)\tRMSE\tMAE\tRMSE\tMAE",
    "Srisailam\t0.13\t0.10\t-585%\t-640%\t31%\t50%",
    "Sariakandi\t0.10\t0.05\t40%\t40%\t50%\t40%",
    "Annapurnaghat\t0.28\t0.23\t4%\t4%\t36%\t43%",
  ].join("\n");
  assert.equal(scanEarthHydroNseRsr(pctImprovementTable).length, 0);

  // TP preservation: genuine NSE > 1.0 in an offset multi-station table STILL fires once!
  const genuineOffsetTp = [
    "Hydrological watershed discharge Nash-Sutcliffe model evaluation.",
    "NSE\tRMSE\tMAE\tNSE\tRMSE\tMAE",
    "StationA\t0.85\t3.45\t2.93\t1.25\t5.55\t4.84",
  ].join("\n");
  const tpHits = scanEarthHydroNseRsr(genuineOffsetTp);
  assert.equal(tpHits.length, 1);
  assert.match(tpHits[0]?.reported ?? "", /NSE = 1\.25/);
});

test("2. eng_cheme_reactor_balance: suppresses currency, financial dividend yield, sensitivity, floated exponents, Height/replicate/proximate+ultimate FPs while keeping reactor TPs", () => {
  const currencyTable = [
    "Reactor conversion study with techno-economic currency conversion.",
    "Table 2. Currency exchange rates (conversion to USD)",
    "Currency\tCode\tConversion",
    "Euro\tEUR\t1.0968",
    "Great British Pound\tGBP\t1.3077",
  ].join("\n");
  assert.equal(scanEngChemeReactorBalance(currencyTable).length, 0);

  const dividendYieldTable = [
    "Catalytic investment and financial dividend yield evaluation.",
    "Table 5. Dividend Yield Regressions",
    "Factor\tDividend Yield\tT-Stat",
    "−0.18\t−0.23\t0.18",
    "−0.15\t−0.11\t0.11",
  ].join("\n");
  assert.equal(scanEngChemeReactorBalance(dividendYieldTable).length, 0);

  const sensitivityTable = [
    "Reactor conversion and input sensitivity analysis.",
    "Table 4. Input sensitivity analysis",
    "Conversion\tEnergy (GWh)\tSaved (GWh)\tCO2 (Mt)",
    "10%\t3,055.8\t918.8\t3.780",
    "- 5%\t2,639.1\t502.1\t2.066",
    "- 10%\t2,500.2\t363.2\t1.494",
  ].join("\n");
  assert.equal(scanEngChemeReactorBalance(sensitivityTable).length, 0);

  const floatedExponentTable = [
    "Reactor yield and soil carbon stock (kg TOC m^-2).",
    "Table 3. Soil carbon yield (kg TOC m^-2)",
    "Horizon\tYield\tDepth\tFlux",
    "Horizon\t-2\t-2\t-2",
    "Active\t0.45\t20\t0.12",
  ].join("\n");
  assert.equal(scanEngChemeReactorBalance(floatedExponentTable).length, 0);

  const heightPlusWtPct = [
    "Table A.1 Major element composition (wt%).",
    "Sample #\tHeight (m)\tSiO2\tTiO2\tAl2O3\tFe2O3\tMgO\tCaO",
    "HSTOC_250\t250\t54.854\t1.059\t22.442\t8.206\t4.750\t8.620",
  ].join("\n");
  assert.equal(scanEngChemeReactorBalance(heightPlusWtPct).length, 0);

  const replicateSpotTable = [
    "Table 4.7 Pyrite microanalysis. Values are wt. %.",
    "Element\t1\t2\t3\tMean\tSMD",
    "S\t51.69\t51.74\t51.76\t51.73\t0.03",
  ].join("\n");
  assert.equal(scanEngChemeReactorBalance(replicateSpotTable).length, 0);

  const proximateAndUltimate = [
    "Table 4.2 Proximate and ultimate analyses of raw biochar (wt%)",
    "Sample\tMoisture\tAsh\tVolatile Matter\tFixed Carbon\tC\tH\tN\tS\tO",
    "BC-AT\t8.52\t4.56\t11.38\t75.54\t82.1\t1.33\t0.44\t0.05\t3.38",
  ].join("\n");
  assert.equal(scanEngChemeReactorBalance(proximateAndUltimate).length, 0);

  // TP preservation: genuine reactor conversion > 100% and composition sum > 100% still fire
  const genuineReactorTp = [
    "Catalytic reactor conversion and selectivity study.",
    "Catalyst\tConversion (%)\tSelectivity (%)\tYield (%)",
    "Ni/Al2O3\t112.4\t85.0\t72.0",
  ].join("\n");
  assert.ok(scanEngChemeReactorBalance(genuineReactorTp).some((f) => f.id.startsWith("cheme-oob-")));

  const genuineCompOverTp = [
    "Table 2. Syngas composition (mol %).",
    "Stream\tH2\tCO\tCO2\tCH4\tN2",
    "Outlet\t45.0\t35.0\t25.0\t15.0\t10.0",
  ].join("\n");
  assert.ok(
    scanEngChemeReactorBalance(genuineCompOverTp).some((f) => f.id.startsWith("cheme-comp-rowover-")),
  );
});

test("3. eng_ee_power_rf, eng_battery_storage & eng_sys_perf_scaling: suppress genetics S/P, overpotential mV, kWh/m2, page headers, axis ticks & non-parallel sp. while keeping TPs", () => {
  const mtdnaTable = [
    "Acoustic survey 40 dB and 2.4 GHz telemetry with mtDNA diversity.",
    "Table 3. Genetic diversity summary",
    "Population\tN\tH\th\tpi\tS\tP",
    "Warren (Wa)\t10\t5\t0.756\t0.003\t2\t10",
  ].join("\n");
  assert.equal(scanEngEePowerRf(mtdnaTable).length, 0);

  const overpotentialTable = [
    "Converter electrocatalyst performance.",
    "Table 2. OER overpotential summary",
    "Catalyst\tSubstrate\tj (mA/cm2)\tη (mV)",
    "Co(OH)2\tNF\t10\t298 ± 3",
    "CoOOH\tNF\t10\t340 ± 3",
  ].join("\n");
  assert.equal(scanEngEePowerRf(overpotentialTable).length, 0);

  const buildingDemand = [
    "Building microgrid inverter and efficiency scenarios.",
    "Scenario\tEfficiency\tCol2\tCol3",
    "Final energy demand [kWh/m²]: 332\t121\t109\t61",
  ].join("\n");
  assert.equal(scanEngEePowerRf(buildingDemand).length, 0);

  const pageHeaderText = [
    "Inverter and lithium-ion battery energy efficiency study.",
    "116\tenergy efficiency\tchapter 6\t117",
    "118\ton the way to climate-friendly farming\tchapter 6\t119",
  ].join("\n");
  assert.equal(scanEngEePowerRf(pageHeaderText).length, 0);
  assert.equal(scanEngBatteryStorage(pageHeaderText).length, 0);

  const axisTickBattery = [
    "Lithium-ion battery round-trip energy efficiency.",
    "Cycle\tEE\tCol3\tCol4\tCol5\tCol6",
    "100\t150\t200\t100\t150\t200",
  ].join("\n");
  assert.equal(scanEngBatteryStorage(axisTickBattery).length, 0);

  const speciesNonParallel = [
    "Parallel throughput latency study.",
    "Core\tCoordinates\tSpecies (sp.)\tStocks",
    '2\t22°55\'53"; 38°53\'21" Halophila stipulacea\t0\t0',
  ].join("\n");
  assert.equal(scanEngSysPerfScaling(speciesNonParallel).length, 0);

  const tickRowSpeedup = [
    "Parallel speedup scaling study.",
    "S_p\tCol2\tCol3\tCol4",
    "0\t10 20 30 40 50\t0\t10 20 30 40 50",
  ].join("\n");
  assert.equal(scanEngSysPerfScaling(tickRowSpeedup).length, 0);

  // TP preservation: genuine P > S with power units, battery EE > 100%, and negative parallel speedup
  const genuinePowerTp = [
    "AC inverter power triangle test.",
    "Load\tP (kW)\tS (kVA)",
    "Motor A\t12.5\t10.0",
  ].join("\n");
  assert.ok(scanEngEePowerRf(genuinePowerTp).some((f) => f.id.startsWith("ee-p-gt-s-")));

  const genuineBatTp = [
    "Lithium-ion battery round-trip energy efficiency.",
    "Cell\tEE (%)",
    "LFP-1\t114.5",
  ].join("\n");
  assert.ok(scanEngBatteryStorage(genuineBatTp).some((f) => f.id.startsWith("bat-ee-oob-")));

  const genuineSpeedupTp = [
    "MPI parallel strong scaling benchmark across CPU cores.",
    "Cores\tRuntime (s)\tSpeedup",
    "4\t12.4\t-1.5",
  ].join("\n");
  assert.ok(scanEngSysPerfScaling(genuineSpeedupTp).some((f) => f.id.startsWith("sys-sp-neg-")));
});

test("4. clinical-tables: suppresses geochemical EPMA SMD & max/5-95 percentile tables while preserving clinical SMD and prose OR/CI TPs", () => {
  const geochemSmdText = [
    "Table 4.7. Pyrite microanalysis. SMD = standard mean deviation. Values are wt. %.",
    "Oxide\t1\t2\t3\tMean\tSMD",
    "MgO\t48.9\t49.1\t49.0\t49.0\t49.0",
    "SiO2\t40.5\t40.8\t40.7\t40.7\t40.7",
  ].join("\n");
  assert.equal(scanExtremeSmdTables(parseTablesFromText(geochemSmdText)).length, 0);

  const percentileMaxTable = [
    "Table 4. Model efficiency across feasible parameter sets.",
    "Strategy\tE_NS,Q,max (E_NS,Q,5/95)\tD_E,max (D_E,5/95)",
    "Seasonal water storage\t0.78 (-2.3 -0.38)\t0.77 (-0.58 - 0.62)",
  ].join("\n");
  assert.equal(scanTablePointOutsideCi(parseTablesFromText(percentileMaxTable)).length, 0);

  // TP preservation: genuine clinical meta-analysis SMD & prose OR outside 95% CI
  const clinicalSmd = [
    "Table 2. Random-effects meta-analysis of depression scores.",
    "Study\tN\tSMD\t95% CI",
    "Smith 2021\t40\t14.2\t(11.1 to 17.3)",
  ].join("\n");
  assert.equal(scanExtremeSmdTables(parseTablesFromText(clinicalSmd)).length, 1);

  const proseOrTp =
    "The adjusted odds ratio was OR = 2.53, 95% CI: 0.51-1.35 and OR = 2.00; CI:0.88-1.63.";
  assert.equal(scanProseRatioCiBounds(proseOrTp).length, 2);
});

test("5. sem_mixture_enumeration: suppresses thermodynamic state-point entropy tables while preserving LPA/LCA entropy > 1 TP", () => {
  const thermoTable = [
    "Table 4.4. State point of model 1.",
    "State\tMass\tPressure\tTemperature\tEnthalpy\tEntropy\tExergy",
    "\t(kg/s)\t(kPa)\t(K)\t(kJ/kg)\t(kJ/kg.K)\t(MW)",
    "1\t72.08\t10000\t823\t3505\t6.764\t109",
    "2\t72.08\t4000\t681.9\t3238\t6.808\t88.88",
  ].join("\n");
  assert.equal(scanMixtureEnumerationTables(thermoTable).length, 0);

  const lpaTp = [
    "Table 3. Latent profile analysis class enumeration.",
    "Classes\tAIC\tBIC\tEntropy",
    "2-class\t4120.5\t4180.2\t0.84",
    "3-class\t3980.1\t4060.8\t1.35",
  ].join("\n");
  assert.ok(scanMixtureEnumerationTables(lpaTp).some((f) => f.id.startsWith("sem-mix-ent-")));
});

test("6. phys_particle_fit_stats: requires HEP/nuclear decay context and skips regression bF, conformer kJ mol-1 & log ticks while preserving HEP BR > 1 TP", () => {
  const isotopeSlopeTable = [
    "Stable carbon isotopes in alpine streams with least-squares regression.",
    "Site\tYear\tn\tR2\tbC\tSE\tP\tR2\tbF\tSE\tP",
    "VAD\t2016\t59\t0.77\t-0.124\t0.01\t<0.05\t0.42\t-0.024\t0.00\t<0.05",
  ].join("\n");
  assert.equal(scanPhysParticleFitStats(isotopeSlopeTable).length, 0);

  const conformerTable = [
    "Rotational isomers and spectral fit.",
    "Conformer\tB\tDegeneracy\tD1345\tWeight",
    "Conformer\t-1\tDegeneracy\tD1345\tWeight",
    "A\t0\t2\t97.3\t0.58",
  ].join("\n");
  assert.equal(scanPhysParticleFitStats(conformerTable).length, 0);

  const logTickTable = [
    "Branching ratios in GeV decay studies.",
    "A\tB\tC\tD",
    "1\t10\t100\t1000",
  ].join("\n");
  assert.equal(scanPhysParticleFitStats(logTickTable).length, 0);

  const hepTp = [
    "LHCb measurement of B meson decay branching fractions at 13 TeV.",
    "Decay Mode\tBR",
    "B+ -> K+ pi0\t1.18",
    "B+ -> K+ eta\t0.22",
  ].join("\n");
  assert.ok(scanPhysParticleFitStats(hepTp).some((f) => f.id.startsWith("phys-fit-br-")));
});

test("7. field-ecology-genetics: suppresses electrocatalysis H2 & curve-fit Fit while preserving heritability H² and Wright F_IT TPs", () => {
  const electrocatTable = [
    "Electrocatalytic CO2 reduction Faradaic efficiency (%).",
    "Electrode\tV vs SHE\tCH4\tC2H4\tCO\tHCOOH\tH2\tTotal",
    "Cu\t-1.44\t33.3\t25.5\t1.3\t9.4\t20.5\t103.5",
  ].join("\n");
  assert.equal(scanEcoQuantgenHeritability(electrocatTable).length, 0);

  const photocatalysisTable = [
    "Photocatalytic CO2 reduction TON H2 and HCOOH.",
    "Cat\tTON\tH2\tHCOOH\tSelectivity",
    "0.02\t0.02\t480\t620\t54",
  ].join("\n");
  assert.equal(scanEcoQuantgenHeritability(photocatalysisTable).length, 0);

  const curveFitLegend = [
    "Aerosol size distribution Fit comparison.",
    "SMPS\tAPS\tFit",
    "0.01\t0.10\t10.00",
    "0.02\t0.20\t10.00",
  ].join("\n");
  assert.equal(scanEcoPopgenFstats(curveFitLegend).length, 0);

  // TP preservation
  const genuineH2Tp = [
    "Broad-sense heritability estimates for maize grain yield.",
    "Trait\tV_G\tV_P\tH²",
    "Plant height\t12.4\t10.0\t1.24",
  ].join("\n");
  assert.ok(scanEcoQuantgenHeritability(genuineH2Tp).length >= 1);

  const genuineFitTp = [
    "Table 2. Microsatellite heterozygosity and Wright's F-statistics.",
    "Locus\tH_o\tH_e\tF_IS\tF_IT\tF_ST",
    "Loc1\t0.42\t0.55\t0.24\t1.35\t0.12",
  ].join("\n");
  assert.ok(scanEcoPopgenFstats(genuineFitTp).some((f) => f.reported.includes("F_IT = 1.35")));
});

test("8. ml_regression_metrics: suppresses quantum chemistry Z-matrix R2 & floated unit-exponent RMSE lines while preserving real R2 > 1 and RMSE < MAE TPs", () => {
  const zMatrixTable = [
    "Table 3. Optimized bond lengths (Angstrom).",
    "Method\tR1\tR2\tA1",
    "ccsd(t)/aug-cc-pvtz\t1.0912\t1.1375\t109.5",
    "DSDPBEP86/Def2TZVP\t1.0890\t1.1315\t109.4",
  ].join("\n");
  assert.equal(scanMlRegressionMetrics(zMatrixTable).length, 0);

  const floatedUnitProse =
    "EPR\n3 -1\nshowed the largest errors among the four models, with an MAE of 34.94 m ·d and RMSE of\n3 -1\n46.43 m ·d .";
  assert.equal(scanMlRegressionMetrics(floatedUnitProse).length, 0);

  // TP preservation
  const genuineMlTp =
    "The XGBoost regression model achieved MAE of 34.94 and RMSE of 21.10 on the test set.";
  assert.ok(scanMlRegressionMetrics(genuineMlTp).some((f) => f.id.startsWith("ml-prose-rmse-lt-mae-")));
});

test("9. eng_thermal_energy_bounds & chem_analytical_validation: suppress shifted solar P_mp, misaligned Tmin [°C], and multi-panel finance R2 while preserving real TPs", () => {
  const shiftedSolarTable = [
    "Table 7.1 Summary of the key performance metrics of photovoltaic solar cells.",
    "JSC [mA/cm2]\tVOC [V]\tJMP [mA/cm2]\tVMP [V]\tPMP [mW]\tFF",
    "Fraunhofer ISE 3-J\t12.5\t2.58\t11.74\t2.17\t101.9\t0.79",
    "AZUR 5-J\t9.0\t4.51\t8.75\t4.06\t142.1\t0.88",
  ].join("\n");
  assert.equal(scanThermalEnergyBounds(shiftedSolarTable).length, 0);

  const misalignedThermalTable = [
    "Table 3. Power cycle thermal efficiency comparison (Tmin [°C], Tmax [°C], η_th [%]).",
    "Cycle\tPmin [MPa]\tPmax [MPa]\tTmin [°C]\tη_th [%]",
    "1\tQuasi-combined\t0.1\t15.6\t−70\t1300\t65.6",
    "2\tR2 − IC\t0.1\t17.5\t−62\t1200\t63",
  ].join("\n");
  assert.equal(scanThermalEnergyBounds(misalignedThermalTable).length, 0);

  const financePanelTable = [
    "Table 5.1: Predicting Six-month Future Macroeconomic Activity Using Theme Index (linear regression)",
    "Coeff.\tT-Stats\tR2\tTheme\tCoeff.\tT-Stats\tR2",
    "Economic Recovery\t0.43\t0.182\tFinancial Sector\t0.37\t2.32\t0.135",
    "Credit\t0.42\t0.175\tManufacturing\t0.34\t3.08\t0.112",
    "Financial Sector\t0.13**\t2.25\t0.090\tTechnology\t0.16*** 3.04\t0.064",
  ].join("\n");
  assert.equal(scanChemAnalyticalValidation(financePanelTable).length, 0);

  // TP preservation
  const genuineSolarTp = [
    "Photovoltaic solar cell J-V characterization under AM1.5G.",
    "Device\tJsc (mA/cm2)\tVoc (V)\tFF (%)\tPCE (%)",
    "Cell A\t21.5\t1.12\t112.4\t19.8",
  ].join("\n");
  assert.ok(scanThermalEnergyBounds(genuineSolarTp).some((f) => f.id.startsWith("eng-pv-ff-")));

  const genuineChemR2Tp = [
    "Table 1. HPLC calibration curve validation parameters.",
    "Analyte\tSlope\tIntercept\tR²",
    "Caffeine\t1240\t12.5\t0.9992",
    "Theophylline\t980\t8.1\t1.245",
  ].join("\n");
  assert.ok(scanChemAnalyticalValidation(genuineChemR2Tp).some((f) => f.id.startsWith("chem-tab-r2-")));
});

test("10. logic-checks: preserves sci-notation tokens, skips ISSN/ISBN, R2/AdjR2, unit headers, Unicode cdot sci-notation, comma inequalities & radius units while preserving real TPs", () => {
  const sciNotRows = [
    "2\t1.20E+02\t1.57E+16\t1.59E+07\t5.76E+14\t4.94E+16\t1.74E+14\t2.56E+17",
    "2\t1.20E+02\t1.57E+16\t1.52E+07\t5.76E+14\t4.94E+16\t1.74E+14\t2.56E+17",
  ].join("\n");
  assert.equal(
    runLogicChecks(sciNotRows).filter((f) => f.detector === "duplicate_numeric_row").length,
    0,
  );

  const colophonRows = [
    "0782-6117 (print)\t978-952-336-184-3 (print)",
    "0782-6117 (painettu)\t978-952-336-184-3 (painettu)",
  ].join("\n");
  assert.equal(
    runLogicChecks(colophonRows).filter((f) => f.detector === "duplicate_numeric_row").length,
    0,
  );

  const r2AdjR2Pair = [
    "R2\t0.95\t0.949\t0.941\t0.944",
    "Adjusted R2\t0.95\t0.949\t0.941\t0.944",
  ].join("\n");
  assert.equal(
    runLogicChecks(r2AdjR2Pair).filter((f) => f.detector === "duplicate_numeric_row").length,
    0,
  );

  const unitHeaderRepeat = [
    "7.5 t\t18 t\t26 t\t40 t",
    "Company Case\t7.5 t\t18 t\t26 t\t40 t\tTotal",
  ].join("\n");
  assert.equal(
    runLogicChecks(unitHeaderRepeat).filter((f) => f.detector === "duplicate_numeric_row").length,
    0,
  );

  const boundsFpProse =
    "LMM: F1,13=20.82, P=5.26 ⋅ 10−4. Velocity between saprolite and bedrock is 474 < Vs < 1,232 m/s. " +
    "Droplets have r1 = 10μm and r2 = 20μm. Radar max range R = 3.353 km. " +
    "Estimate 6.153e ±1.411e, p=1.340e (Table 5).";
  assert.equal(
    runLogicChecks(boundsFpProse).filter((f) => f.detector === "impossible_metric_bound").length,
    0,
  );

  // TP preservation: genuine duplicate numeric rows, inverted inequalities, and impossible p/r
  const genuineDupRows = [
    "Climate-neutral\t0.30\t0.22\t0.30\t0.98",
    "Temperature-neutral\t0.30\t0.22\t0.30\t0.98",
  ].join("\n");
  assert.equal(
    runLogicChecks(genuineDupRows).filter((f) => f.detector === "duplicate_numeric_row").length,
    1,
  );

  const genuineInvertedIneq =
    "0.50 < SPEI < 0.50 Near normal conditions; 0.79 < SPEI < 0.51 Slightly dry; ** 0.01 ≤ p ≤ 0.001.";
  assert.equal(
    runLogicChecks(genuineInvertedIneq).filter((f) => f.detector === "impossible_metric_bound")
      .length,
    3,
  );
});
