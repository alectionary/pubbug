import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeRsrFromNse,
  computeNseFromRsr,
  computeKge,
  computeIgeoFromCf,
  computePli,
  computeHakansonEr,
  computeHakansonRi,
  computeModifiedCd,
  computeHazardQuotient,
  computeAdditiveRiskSum,
  computeSoilTextureSum,
  computeWaterBalanceResidual,
  scanEarthHydroNseRsr,
  scanEarthHydroKge,
  scanEarthGeochemIgeoPli,
  scanEarthEcoriskHakanson,
  scanEarthHealthRiskClosure,
  scanEarthSoilLulcBalance,
  scanFieldEarthEnv,
} = tsReq("../src/lib/forensics/field-earth-env.ts");
const { runLogicChecks } = tsReq("../src/lib/forensics/logic-checks.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure Earth, Environmental & Hydrological math helpers satisfy Nash-Sutcliffe, Moriasi, Gupta, Müller, Tomlinson, Hakanson, and EPA identities", () => {
  assert.ok(Math.abs(computeRsrFromNse(0.75) - 0.5) < 1e-9);
  assert.ok(Math.abs(computeNseFromRsr(0.5) - 0.75) < 1e-9);
  assert.ok(Number.isNaN(computeRsrFromNse(1.2)));
  assert.ok(Number.isNaN(computeNseFromRsr(-0.1)));

  assert.ok(Math.abs(computeKge(1, 1, 1) - 1) < 1e-9);
  assert.ok(Math.abs(computeKge(0.7, 1.4, 1.0) - 0.5) < 1e-9);

  assert.ok(Math.abs(computeIgeoFromCf(1.5) - 0) < 1e-9);
  assert.ok(Math.abs(computeIgeoFromCf(3.0) - 1) < 1e-9);
  assert.ok(Math.abs(computePli([1, 4, 16]) - 4) < 1e-9);
  assert.ok(Number.isNaN(computePli([1, 0, 4])));

  assert.ok(Math.abs(computeHakansonEr(30, 2.5) - 75) < 1e-9);
  assert.ok(Math.abs(computeHakansonRi([12.5, 45.0, 22.5]) - 80) < 1e-9);
  assert.ok(Math.abs(computeModifiedCd([1, 2, 3, 6]) - 3) < 1e-9);

  assert.ok(Math.abs(computeHazardQuotient(0.003, 0.001) - 3) < 1e-9);
  assert.ok(Math.abs(computeAdditiveRiskSum([1e-4, 2e-4, 5e-5]) - 3.5e-4) < 1e-12);

  assert.ok(Math.abs(computeSoilTextureSum(40, 35, 25) - 100) < 1e-9);
  assert.ok(Math.abs(computeWaterBalanceResidual(950, 520, 380) - 50) < 1e-9);
});

test("earth_hydro_nse_rsr: catches NSE > 1, RSR < 0, NSE + RSR² != 1, NSE > R², and RMSE < MAE while avoiding CCME WQI and NS FPs", () => {
  const badHydro = [
    "SWAT hydrological calibration results for the catchment.",
    "The RF model achieved an MAE of 0.93, an RMSE of 2.85, and an NSE of 8.14.",
    "Table 2. SWAT calibration and validation performance",
    "Model\tR2\tNSE\tRSR\tRMSE\tMAE",
    "Cal-1\t0.85\t0.83\t0.70\t1.20\t0.95",
    "Cal-2\t0.80\t0.92\t0.28\t0.85\t1.15",
    "Cal-3\t0.90\t1.18\t-0.12\t0.90\t0.65",
  ].join("\n");
  const hits = scanEarthHydroNseRsr(badHydro);
  assert.ok(hits.length >= 6);
  assert.ok(hits.every((h) => h.detector === "earth_hydro_nse_rsr"));
  assert.ok(hits.some((h) => /ceiling of 1\.0/.test(h.label)));
  assert.ok(hits.some((h) => /NSE \+ RSR² = 1/.test(h.label)));
  assert.ok(hits.some((h) => /exceeds linear R²/.test(h.label)));
  assert.ok(hits.some((h) => /strictly smaller than MAE/.test(h.label)));
  assert.ok(hits.some((h) => /negative RSR/.test(h.label)));

  const cleanHydro = [
    "SWAT watershed calibration performance.",
    "Table 1. Valid SWAT metrics",
    "Phase\tR²\tNSE\tRSR\tRMSE\tMAE",
    "Calibration\t0.86\t0.84\t0.40\t1.25\t0.92",
    "Validation\t0.79\t0.75\t0.50\t1.48\t1.10",
    "Table 2. CCME WQI ranking",
    "Site\tScope (F1)\tFrequency (F2)\tNormalized sum of errors (NSE)\tAmplitude (F3)",
    "S1\t55.56\t52.63\t1.57\t1.54",
    "Table 3. Ranking score matrix",
    "Model\tRMSE\tMAE\tTotal Score",
    "RF\t8\t10\t88",
  ].join("\n");
  assert.equal(scanEarthHydroNseRsr(cleanHydro).length, 0);
});

test("earth_hydro_kge_replay: catches KGE > 1, 3-component replay mismatch, and KGE > r while sparing valid and weighted/non-parametric KGE", () => {
  const badKge = [
    "Kling-Gupta efficiency (KGE) evaluation of streamflow models.",
    "Table 3. Streamflow model KGE decomposition",
    "Model\tr\tα\tβ\tKGE",
    "SWAT-A\t0.80\t0.95\t1.05\t0.52",
    "SWAT-B\t0.65\t1.00\t1.00\t1.14",
    "Table 4. Validation summary",
    "Model\tKGE\tR\tRMSE",
    "SM2RAIN\t0.62\t0.46\t2.25",
  ].join("\n");
  const hits = scanEarthHydroKge(badKge);
  assert.ok(hits.length >= 3);
  assert.ok(hits.every((h) => h.detector === "earth_hydro_kge_replay"));
  assert.ok(hits.some((h) => /contradicts components/.test(h.label)));
  assert.ok(hits.some((h) => /KGE > 1\.0/.test(h.label)));
  assert.ok(hits.some((h) => /exceeds its correlation component/.test(h.label)));

  const cleanKge = [
    "Kling-Gupta efficiency (KGE) evaluation of watershed runoff.",
    "Table 2. Valid KGE decomposition",
    "Model\tr\tγ\tβ\tKGE'",
    "HBV\t0.80\t0.90\t1.10\t0.755",
    "SWAT\t0.90\t1.00\t1.00\t0.900",
  ].join("\n");
  assert.equal(scanEarthHydroKge(cleanKge).length, 0);

  const nonParamKge = [
    "We applied the non-parametric Kling-Gupta efficiency (KGE_np, Pool et al. 2018).",
    "Table 2. Model skill",
    "Model\tr\tKGE",
    "GR4J\t0.55\t0.64",
  ].join("\n");
  assert.equal(scanEarthHydroKge(nonParamKge).length, 0);
});

test("earth_geochem_igeo_pli: catches I_geo != log2(CF/1.5), PLI != GM(CF), and PLI > mC_d while sparing CD vs Cd and valid tables", () => {
  const badGeochem = [
    "Heavy metal geoaccumulation index (Igeo), contamination factor (CF), and pollution load index (PLI) in river sediment.",
    "Table 2. Metal CF and Igeo",
    "Metal\tCF\tIgeo",
    "Pb\t0.63\t-0.59",
    "Table 3. Contamination factors (CF) and PLI across sites",
    "Site\tPb\tCd\tZn\tCu\tCr\tPLI\tmCd",
    "S1\t2.00\t4.00\t1.00\t0.50\t2.00\t4.85\t1.90",
  ].join("\n");
  const hits = scanEarthGeochemIgeoPli(badGeochem);
  assert.ok(hits.length >= 3);
  assert.ok(hits.every((h) => h.detector === "earth_geochem_igeo_pli"));
  assert.ok(hits.some((h) => /Müller identity/.test(h.label)));
  assert.ok(hits.some((h) => /geometric mean/.test(h.label)));
  assert.ok(hits.some((h) => /AM–GM/.test(h.label)));

  const cleanGeochem = [
    "Heavy metal contamination factor (CF), geoaccumulation index (Igeo), and pollution load index (PLI) in soil.",
    "Table 1. Valid CF and Igeo",
    "Metal\tCF\tIgeo",
    "Cu\t1.50\t0.00",
    "Zn\t3.00\t1.00",
    "Table 2. Valid CF, PLI, and CD (Contamination Degree) across sites",
    "Site\tFe\tMn\tZn\tCu\tPb\tNi\tCo\tCd\tPLI\tCD",
    "AT1\t0.12\t0.26\t0.29\t0.50\t1.69\t0.16\t1.10\t2.58\t0.48\t6.70",
  ].join("\n");
  assert.equal(scanEarthGeochemIgeoPli(cleanGeochem).length, 0);
});

test("earth_ecorisk_hakanson: catches RI != ΣEr, Cd != ΣCF, mCd != mean(CF), and Er != Tr*CF while sparing paired Cf/Er tables and correlations", () => {
  const badEco = [
    "Potential ecological risk index (RI) assessment of soil heavy metals following Hakanson (1980).",
    "Table 4. Potential ecological risk factors (Er) and RI",
    "Site\tAs\tCd\tCr\tCu\tPb\tZn\tRI",
    "S1\t15.0\t45.0\t2.0\t10.0\t8.0\t2.0\t145.0",
    "Table 5. Single-metal Er replay",
    "Metal\tCF\tTr\tEr",
    "Cd\t2.50\t30\t95.0",
    "Table 6. Contamination factor (CF), CD and mCd",
    "Site\tAs\tCd\tCr\tCu\tCD\tmCd",
    "S2\t1.00\t2.00\t3.00\t4.00\t13.50\t3.80",
  ].join("\n");
  const hits = scanEarthEcoriskHakanson(badEco);
  assert.ok(hits.length >= 4);
  assert.ok(hits.every((h) => h.detector === "earth_ecorisk_hakanson"));
  assert.ok(hits.some((h) => /Hakanson Risk Index/.test(h.label)));
  assert.ok(hits.some((h) => /contradicts T_r × CF/.test(h.label)));
  assert.ok(hits.some((h) => /C_d contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /mC_d contradicts/.test(h.label)));

  const cleanEco = [
    "Potential ecological risk assessment (Hakanson 1980) for heavy metals in sediments.",
    "Table 3. Ecological risk assessment with paired Cf and Er columns",
    "Sample\tCu\t\tZn\t\tCr\t\tNi\t\tRI",
    "\tCf\tEr\tCf\tEr\tCf\tEr\tCf\tEr\t",
    "SS\t2.23\t11.14\t1.33\t1.33\t0.14\t0.27\t9.08\t54.47\t67.21",
    "Table 4. Pearson correlation matrix between metals and RI",
    "Var\tAs\tCd\tCr\tCu\tRI",
    "TOC\t0.71**\t0.68**\t0.76**\t0.58**\t0.60**",
  ].join("\n");
  assert.equal(scanEarthEcoriskHakanson(cleanEco).length, 0);
});

test("earth_health_risk_closure: catches HI != ΣHQ and TCR != ΣCR with scientific notation while sparing valid multi-panel tables", () => {
  const badHr = [
    "Human health risk assessment using US EPA hazard quotient (HQ), hazard index (HI), and carcinogenic risk (CR).",
    "Table 3. Non-carcinogenic health risk",
    "Metal\tHQ ing\tHQ inh\tHQ der\tHI",
    "Mean\t5.82E-05\t1.54E-05\t1.23E-06\t1.54E-05",
    "Cd\t6.40 × 10⁻⁴\t6.02 × 10⁻⁸\t3.20 × 10⁻³\t3.84 × 10⁻⁴",
    "Table 4. Carcinogenic risk",
    "Metal\tCRing\tCRinh\tCRdermal\tTCR",
    "Ni\t1.26 × 10⁻⁵\t1.67 × 10⁻¹⁵\t1.03 × 10⁻⁵\t5.13 × 10⁻⁵",
  ].join("\n");
  const hits = scanEarthHealthRiskClosure(badHr);
  assert.equal(hits.length, 3);
  assert.ok(hits.every((h) => h.detector === "earth_health_risk_closure"));
  assert.ok(hits.some((h) => /TCR contradicts/.test(h.label)));

  const cleanHr = [
    "Human health risk assessment using US EPA HQ, HI, and TCR.",
    "Table 3. Multi-panel non-carcinogenic risk for children and adults",
    "Metal\tHQ ing\tHQ inh\tHQ der\tHI\tHQ ing\tHQ inh\tHQ der\tHI",
    "As\t2.29 × 10 −2\t5.55 × 10 −6\t3.63 × 10 −2\t5.92 × 10 −2\t1.98 × 10 −2\t4.54 × 10 −6\t2.97 × 10 −2\t4.95 × 10 −2",
    "Min\t1.00 × 10 −3\t1.00 × 10 −6\t2.00 × 10 −3\t5.50 × 10 −3\t1.00 × 10 −3\t1.00 × 10 −6\t2.00 × 10 −3\t5.50 × 10 −3",
  ].join("\n");
  assert.equal(scanEarthHealthRiskClosure(cleanHr).length, 0);
});

test("earth_soil_lulc_balance: catches soil ternary, LULC percentage, and water balance closures while sparing organic horizons and multi-panel tables", () => {
  const badBal = [
    "Table 1. Soil physical properties (%)",
    "Land use\tSand (%)\tSilt (%)\tClay (%)\tBD",
    "Forest\t32.0\t34.7\t43.3\t0.83",
    "Table 2. LULC statistics (2016–2023)",
    "LULC Class\t2016 km²\t2016%",
    "Built-up\t106.91\t6.42",
    "Forest\t44.90\t2.70",
    "Agriculture\t1418.55\t85.24",
    "Barren\t4.41\t0.26",
    "Sand\t32.50\t1.95",
    "Total\t1613.32\t100",
    "Table 3. Annual catchment water balance (mm/yr)",
    "Subbasin\tP (mm)\tET (mm)\tQ (mm)\tΔS (mm)",
    "Upper\t1200\t650\t420\t-45",
  ].join("\n");
  const hits = scanEarthSoilLulcBalance(badBal);
  assert.equal(hits.length, 3);
  assert.ok(hits.every((h) => h.detector === "earth_soil_lulc_balance"));
  assert.ok(hits.some((h) => /Soil texture ternary/.test(h.label)));
  assert.ok(hits.some((h) => /LULC class percentages/.test(h.label)));
  assert.ok(hits.some((h) => /Water balance/.test(h.label)));

  const cleanBal = [
    "Table 1. Multi-panel soil texture (%)",
    "Site\tSand %\tSilt %\tClay %\tBD\tSand %\tSilt %\tClay %",
    "NFL\t30 b\t19 ab\t51 a\t0.9\t24 d\t19 b\t57 a",
    "Organic Oh\t20.1\t29.0\t0.8\t0.16\t25.0\t25.0\t2.0",
    "Table 2. LULC area distribution",
    "LULC Class\tArea (ha)\tArea (%)",
    "Settlement\t1072.6\t11.2",
    "Forest\t3922.9\t41.0",
    "Cropland\t4569.3\t47.8",
    "Total\t9564.8\t100.0",
    "Table 3. Catchment water balance (mm/yr)",
    "Basin\tP (mm)\tET (mm)\tQ (mm)\tΔS (mm)",
    "B1\t1050\t610\t395\t45",
  ].join("\n");
  assert.equal(scanEarthSoilLulcBalance(cleanBal).length, 0);
});

test("Synthetic mutation recall suite (14 mutations across all 6 Field 9 detectors): 0% FP on clean baselines, 100% recall on mutations", () => {
  const cases = [
    {
      detector: "earth_hydro_nse_rsr",
      clean: "SWAT watershed model achieved MAE of 0.93, RMSE of 2.85, and NSE of 0.84.",
      mutated: "SWAT watershed model achieved MAE of 0.93, RMSE of 2.85, and NSE of 8.14.",
    },
    {
      detector: "earth_hydro_nse_rsr",
      clean: "SWAT watershed\nPhase\tR2\tNSE\tRSR\nCalibration\t0.86\t0.84\t0.40",
      mutated: "SWAT watershed\nPhase\tR2\tNSE\tRSR\nCalibration\t0.86\t0.84\t0.72",
    },
    {
      detector: "earth_hydro_nse_rsr",
      clean: "SWAT watershed\nModel\tR2\tNSE\nRF\t0.88\t0.82",
      mutated: "SWAT watershed\nModel\tR2\tNSE\nRF\t0.78\t0.91",
    },
    {
      detector: "earth_hydro_nse_rsr",
      clean: "Hydrological runoff model\nModel\tRMSE\tMAE\nANN\t0.21\t0.17",
      mutated: "Hydrological runoff model\nModel\tRMSE\tMAE\nANN\t0.11\t0.21",
    },
    {
      detector: "earth_hydro_kge_replay",
      clean: "Kling-Gupta efficiency\nModel\tr\tα\tβ\tKGE\nHBV\t0.80\t0.90\t1.10\t0.755",
      mutated: "Kling-Gupta efficiency\nModel\tr\tα\tβ\tKGE\nHBV\t0.80\t0.90\t1.10\t0.912",
    },
    {
      detector: "earth_hydro_kge_replay",
      clean: "Kling-Gupta efficiency\nModel\tKGE\tR\nSM2RAIN\t0.52\t0.65",
      mutated: "Kling-Gupta efficiency\nModel\tKGE\tR\nSM2RAIN\t0.68\t0.51",
    },
    {
      detector: "earth_geochem_igeo_pli",
      clean: "Heavy metal sediment Igeo and CF\nMetal\tCF\tIgeo\nPb\t1.50\t0.00",
      mutated: "Heavy metal sediment Igeo and CF\nMetal\tCF\tIgeo\nPb\t1.50\t1.35",
    },
    {
      detector: "earth_geochem_igeo_pli",
      clean: "Heavy metal sediment CF and PLI\nSite\tAs\tCd\tCr\tCu\tPLI\nS1\t1.00\t4.00\t1.00\t4.00\t2.00",
      mutated: "Heavy metal sediment CF and PLI\nSite\tAs\tCd\tCr\tCu\tPLI\nS1\t1.00\t4.00\t1.00\t4.00\t5.10",
    },
    {
      detector: "earth_ecorisk_hakanson",
      clean: "Hakanson ecological risk index (RI)\nSite\tAs\tCd\tCr\tPb\tRI\nS1\t12.0\t48.0\t4.0\t16.0\t80.0",
      mutated: "Hakanson ecological risk index (RI)\nSite\tAs\tCd\tCr\tPb\tRI\nS1\t12.0\t48.0\t4.0\t16.0\t142.0",
    },
    {
      detector: "earth_ecorisk_hakanson",
      clean: "Heavy metal contamination factor (CF) and CD\nSite\tAs\tCd\tCr\tCu\tCD\nS1\t1.20\t2.40\t0.80\t1.60\t6.00",
      mutated: "Heavy metal contamination factor (CF) and CD\nSite\tAs\tCd\tCr\tCu\tCD\nS1\t1.20\t2.40\t0.80\t1.60\t8.90",
    },
    {
      detector: "earth_health_risk_closure",
      clean: "US EPA hazard quotient (HQ) and hazard index (HI)\nMetal\tHQing\tHQinh\tHQderm\tHI\nPb\t1.20E-02\t3.00E-04\t1.50E-03\t1.38E-02",
      mutated: "US EPA hazard quotient (HQ) and hazard index (HI)\nMetal\tHQing\tHQinh\tHQderm\tHI\nPb\t1.20E-02\t3.00E-04\t1.50E-03\t4.10E-03",
    },
    {
      detector: "earth_health_risk_closure",
      clean: "US EPA carcinogenic risk (CR and TCR)\nMetal\tCRing\tCRinh\tCRderm\tTCR\nAs\t4.00 × 10⁻⁵\t2.00 × 10⁻⁶\t8.00 × 10⁻⁶\t5.00 × 10⁻⁵",
      mutated: "US EPA carcinogenic risk (CR and TCR)\nMetal\tCRing\tCRinh\tCRderm\tTCR\nAs\t4.00 × 10⁻⁵\t2.00 × 10⁻⁶\t8.00 × 10⁻⁶\t9.20 × 10⁻⁵",
    },
    {
      detector: "earth_soil_lulc_balance",
      clean: "Soil physical properties\nSite\tSand (%)\tSilt (%)\tClay (%)\nS1\t42.5\t33.5\t24.0",
      mutated: "Soil physical properties\nSite\tSand (%)\tSilt (%)\tClay (%)\nS1\t42.5\t43.5\t24.0",
    },
    {
      detector: "earth_soil_lulc_balance",
      clean: "Catchment water balance\nBasin\tP (mm)\tET (mm)\tQ (mm)\tΔS (mm)\nB1\t980\t540\t390\t50",
      mutated: "Catchment water balance\nBasin\tP (mm)\tET (mm)\tQ (mm)\tΔS (mm)\nB1\t980\t540\t390\t190",
    },
  ];

  let caught = 0;
  for (const c of cases) {
    assert.equal(scanFieldEarthEnv(c.clean).length, 0, `Clean fixture failed for ${c.detector}`);
    const hits = scanFieldEarthEnv(c.mutated).filter((h) => h.detector === c.detector);
    assert.ok(hits.length >= 1, `Mutation missed for ${c.detector}`);
    caught++;
  }
  assert.equal(caught, 14);
});

test("Disjoint FP hardening (logic-checks.ts): eliminates Earth/Env structural FPs with 0 TP loss", () => {
  assert.equal(
    runLogicChecks("Peak stress reached 1,051.80 (95% CI [864.13, 1,239.47]) Pa and 2,085 (95% CI: 880, 2,929) deaths.").length,
    0,
  );
  assert.equal(
    runLogicChecks("An estimated 10 043 notifications (95% CI 7219 to 12 457) were attributed.").length,
    0,
  );
  assert.ok(
    runLogicChecks("Effect was -2.58 mmHg (95% CI: -0.62 to -4.55, p = 0.010).").some(
      (f) => f.detector === "impossible_metric_bound",
    ),
  );
  assert.ok(
    runLogicChecks("Policy avoided 811 (95% CI: 1,360, 1,280) premature deaths.").some(
      (f) => f.detector === "impossible_metric_bound",
    ),
  );

  assert.equal(
    runLogicChecks("Stream variability declined over the period (mean ± SD = -45.9 ± 39%).").length,
    0,
  );
  assert.ok(
    runLogicChecks("Group score had SD = -2.45 across 40 trials.").some(
      (f) => f.detector === "impossible_metric_bound",
    ),
  );

  assert.equal(
    runLogicChecks("The RF model (AUROC = 90.74–96.32%, TSS = 0.79–0.85) performed best.").length,
    0,
  );
  assert.ok(
    runLogicChecks("Classifier discrimination was AUROC = 1.28 on the test set.").some(
      (f) => f.detector === "impossible_metric_bound",
    ),
  );

  assert.equal(
    runLogicChecks(
      "Hydrophobic deltamethrin (log P = 6.2), soil particle density ρ p = 2.65 g cm-3, max. P = 30 bar, RPD P = 2.46, S V P = 6.112 × exp(x), and ICP-MS Mg = 2.25, K = 0.21, P = 1.5, Cd = 0.32.",
    ).length,
    0,
  );
  assert.equal(
    runLogicChecks("RB41 (p = 1.62x − 13) and correlation (p = -0.23, p < 0.001).").length,
    0,
  );
  assert.ok(
    runLogicChecks("Group difference was significant, t(42) = 2.31, p = 1.45.").some(
      (f) => f.detector === "impossible_metric_bound",
    ),
  );

  assert.equal(
    runLogicChecks("Erosivity R = 2.21 P m 1.36, moisture w r = 5.3%, Froude F r = 1.480 (1 - C r), and 1 − r = 1.26.").length,
    0,
  );
  assert.ok(
    runLogicChecks("Pearson correlation between X and Y was r = 1.42 (p < 0.01).").some(
      (f) => f.detector === "impossible_metric_bound",
    ),
  );

  assert.equal(
    runLogicChecks(
      "Atmospheric pollutant anomalies between 2020 and 2019 and concentration differences between 2023 and 2019, plus largest difference between 2020 and 2016–2019.",
    ).length,
    0,
  );
  assert.ok(
    runLogicChecks("Participants were recruited between 2022 and 2019 across three clinics.").some(
      (f) => f.detector === "temporal_contradiction",
    ),
  );

  const sparseAndBenchDup = [
    "(SH, JS, AH)\t1\t1\t—\t0.53\t—\t2.53\t2.00",
    "(SH, ZJ, AH)\t1\t—\t1\t0.53\t—\t2.53\t2.00",
    "MLP-GAO\tTraining\tObserved\t95.05\t443.3\t0\t98.45\t1.03",
    "MLP-PSO\tTraining\tObserved\t95.05\t443.3\t0\t98.45\t1.03",
    "Return period A\t10\t20\t30\t40\t50\t100",
    "Return period B\t10\t20\t30\t40\t50\t100",
    "Species A\tSite 1\t70°25′13.4″N, 30°59′57″E\t485.97",
    "Species B\tSite 1\t70°25′13.4″N, 30°59′57″E\t485.97",
  ].join("\n");
  assert.equal(
    runLogicChecks(sparseAndBenchDup).filter((f) => f.detector === "duplicate_numeric_row").length,
    0,
  );

  const trueDupRows = [
    "Station Alpha\t14.28\t3.91\t0.842\t112.45\t0.031",
    "Station Beta\t14.28\t3.91\t0.842\t112.45\t0.031",
  ].join("\n");
  assert.equal(
    runLogicChecks(trueDupRows).filter((f) => f.detector === "duplicate_numeric_row").length,
    1,
  );
});

test("runDeterministicAudit wires scanFieldEarthEnv cleanly and preserves /audit EXAMPLE_TEXT at 2 leads with 0 Field 9 and 0 logicChecks findings", async () => {
  const exampleText =
    "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";
  const exReport = await runDeterministicAudit(exampleText);
  assert.equal(exReport.coverage.detectorErrors.length, 0);
  assert.equal(scanFieldEarthEnv(exampleText).length, 0);
  assert.equal(exReport.logicChecks.length, 0);
  assert.equal(exReport.totalFlags, 2);

  const sample = [
    "SWAT watershed calibration performance",
    "Phase\tR2\tNSE\tRSR",
    "Calibration\t0.85\t0.83\t0.70",
  ].join("\n");
  const report = await runDeterministicAudit(sample);
  assert.equal(report.coverage.detectorErrors.length, 0);
  assert.ok(report.advancedChecks.some((f) => f.detector === "earth_hydro_nse_rsr"));
});

test("scanFieldEarthEnv (Global Moran's I): catches inconsistent z-scores in vertical and tabular ArcGIS Pro output while sparing rounded and permutation outputs", () => {
  const arcgisPanels = [
    "Table 1. Global Moran's I (spatial autocorrelation) results for PM2.5/10.",
    "PM2.5 Mean\tPM10 Mean",
    "Morans\t-0.31\tMorans\t-0.3",
    "Index\tIndex",
    "Expected\t-0.07\tExpected\t-0.07",
    "Index\tIndex",
    "Variance\t0.03\tVariance\t0.03",
    "z-score\t-1.32\tz-score\t-0.72",
    "p-value\t0.19\tp-value\t0.47",
    "PM2.5 Max\tPM10 Max",
    "Morans\t-0.01\tMorans\t0.04",
    "Index\tIndex",
    "Expected\t-0.07\tExpected\t-0.07",
    "Index\tIndex",
    "Variance\t0.03\tVariance\t0.02",
    "z-score\t0.33\tz-score\t0.86",
    "p-value\t0.74\tp-value\t0.39",
  ].join("\n");
  const panelHits = scanFieldEarthEnv(arcgisPanels);
  assert.equal(panelHits.length, 1, `Expected exactly 1 Moran's I finding, got ${JSON.stringify(panelHits)}`);
  assert.equal(panelHits[0].detector, "earth_soil_lulc_balance");
  assert.match(panelHits[0].label, /PM10 Mean/);

  const tabularMoran = [
    "Global Moran's I summary across subbasins",
    "Variable\tMoran's I\tExpected Index\tVariance\tz-score\tp-value",
    "Clean_A\t0.42\t-0.02\t0.01\t4.40\t0.0001",
    "ZeroVar_B\t0.25\t-0.01\t0.00\t8.50\t0.0001",
    "Broken_C\t0.42\t-0.02\t0.01\t1.10\t0.271",
  ].join("\n");
  const tabHits = scanFieldEarthEnv(tabularMoran);
  assert.equal(tabHits.length, 1, `Expected 1 tabular Moran finding, got ${JSON.stringify(tabHits)}`);
  assert.match(tabHits[0].label, /Broken_C/);

  const permMoran = [
    "Global Moran's I with 999 Monte Carlo permutation pseudo-p values",
    "Variable\tMoran's I\tExpected Index\tVariance\tz-score\tp-value",
    "Perm_D\t0.42\t-0.02\t0.01\t1.10\t0.271",
  ].join("\n");
  assert.equal(scanFieldEarthEnv(permMoran).length, 0);
});


