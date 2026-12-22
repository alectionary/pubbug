import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

const {
  computeProcessCapability,
  computeAvailability,
  computeSeriesReliability,
  computeParallelReliability,
  computeDeaScaleEfficiency,
  computeMalmquistTfpch,
  computeOee,
  scanProcessCapability,
  scanDoeRsmAnova,
  scanReliabilityAvailability,
  scanDeaEfficiency,
  scanMalmquistIndex,
  scanOeeSixSigma,
  scanIndustrialEngineering,
} = require("../src/lib/forensics/field-industrial-eng.ts");
const { scanInlineStats } = require("../src/lib/forensics/inline-stats.ts");
const { runGrimScan, runGrimSummary } = require("../src/lib/forensics/grim.ts");
const { runDeterministicAudit } = require("../src/lib/forensics/audit.ts");

test("1. ie_process_capability: catches Cpk > Cp, Ppk > Pp, Cpm > Cp, Cp < 0, and exact USL/LSL replay while passing valid capability tables & non-normal controls", () => {
  const cap = computeProcessCapability(10.5, 9.5, 10.1, 0.1);
  assert.ok(cap && Math.abs(cap.cp - 1.6667) < 0.001 && Math.abs(cap.cpk - 1.3333) < 0.001);

  const badTable = [
    "Table 1. Process capability study for CNC shaft diameter.",
    "Feature\tUSL\tLSL\tMean\tSD\tCp\tCpk\tPp\tPpk\tCpm",
    "Bore A\t10.50\t9.50\t10.10\t0.10\t1.33\t1.58\t1.67\t1.33\t1.20",
    "Bore B\t10.50\t9.50\t10.00\t0.10\t1.67\t1.67\t1.20\t1.48\t1.67",
    "Bore C\t10.50\t9.50\t10.00\t0.10\t1.40\t1.35\t1.67\t1.67\t1.72",
    "Bore D\t10.50\t9.50\t10.00\t0.10\t-0.85\t-0.90\t1.67\t1.67\t0.50",
    "Bore E\t10.50\t9.50\t10.10\t0.10\t1.67\t1.33\t2.40\t1.33\t1.20",
  ].join("\n");
  const hits = scanProcessCapability(badTable);
  assert.ok(hits.some((f) => f.label.includes("Cpk exceeds Cp") && f.reported.includes("Bore A")));
  assert.ok(hits.some((f) => f.label.includes("Ppk exceeds Pp") && f.reported.includes("Bore B")));
  assert.ok(hits.some((f) => f.label.includes("Cpm exceeds Cp") && f.reported.includes("Bore C")));
  assert.ok(hits.some((f) => f.label.includes("Negative process capability") && f.reported.includes("Bore D")));
  assert.ok(hits.some((f) => f.label.includes("Pp contradicts") && f.reported.includes("Bore E")));

  const badProse =
    "Process capability analysis yielded Cp = 1.12 and Cpk = 1.45 for the final assembly line.";
  assert.equal(scanProcessCapability(badProse).length, 1);

  const validTable = [
    "Table 2. Valid process capability summary.",
    "Feature\tUSL\tLSL\tMean\tSD\tCp\tCpk\tPp\tPpk",
    "Pin 1\t10.50\t9.50\t10.10\t0.10\t1.67\t1.33\t1.67\t1.33",
    "Pin 2 (off-spec)\t10.50\t9.50\t10.60\t0.10\t1.67\t-0.33\t1.67\t-0.33",
  ].join("\n");
  assert.equal(scanProcessCapability(validTable).length, 0);

  const crossToolProse =
    "Process capability was higher for the coated tool (Cp = 3.50; Cpk = 3.17) than with the uncoated tool (Cp = 2.50; Cpk = 1.86).";
  assert.equal(scanProcessCapability(crossToolProse).length, 0);

  const nonCapHeat =
    "Specific heat capacity Cp = 4.18 J/gK and pressure coefficient Cp = 0.85 were measured.";
  assert.equal(scanProcessCapability(nonCapHeat).length, 0);
});

test("2. ie_doe_rsm_anova: catches R²_pred > R², R²_adj > R², RSM SS/df partitions, F = MS/MS_error, and Taguchi % Contribution while passing valid RSM/Taguchi & sequential tables", () => {
  const badRsm = [
    "Table 3. Box-Behnken RSM ANOVA and fit statistics.",
    "Source\tSum of Squares\tdf\tMean Square\tF-value\tp-value",
    "Model\t94.29\t10\t9.43\t33.37\t<0.0001",
    "A-Temp\t34.75\t1\t34.75\t122.99\t<0.0001",
    "D-Time\t16.49\t1\t16.49\t35.58\t<0.0001",
    "Residual\t4.52\t16\t0.2826\t\t",
    "Lack of Fit\t4.02\t12\t0.3350\t1.33\t0.42",
    "Pure Error\t0.50\t2\t0.2500\t\t",
    "Cor Total\t110.00\t26\t\t\t",
    "",
    "Fit Summary (Box-Behnken Design)",
    "Metric\tValue",
    "R²\t0.9200",
    "Adjusted R²\t0.9550",
    "Predicted R²\t0.9610",
  ].join("\n");
  const hits = scanDoeRsmAnova(badRsm);
  assert.ok(hits.some((f) => f.label.includes("F-ratio contradicts") && f.reported.includes("D-Time")));
  assert.ok(hits.some((f) => f.label.includes("residual df partition")));
  assert.ok(hits.some((f) => f.label.includes("total SS partition")));
  assert.ok(hits.some((f) => f.label.includes("Adjusted R² exceeds R²")));
  assert.ok(hits.some((f) => f.label.includes("Predicted R² exceeds R²")));

  const badTaguchi = [
    "Table 4. Taguchi L9 orthogonal array ANOVA for wear rate.",
    "Source\tdf\tSS\tMS\tF\t% Contribution",
    "A: Load\t2\t60.00\t30.00\t30.00\t40.00",
    "B: Speed\t2\t30.00\t15.00\t15.00\t30.00",
    "C: Distance\t2\t8.00\t4.00\t4.00\t8.00",
    "Error\t2\t2.00\t1.00\t\t2.00",
    "Total\t8\t100.00\t\t\t",
  ].join("\n");
  const tHits = scanDoeRsmAnova(badTaguchi);
  assert.ok(tHits.some((f) => f.label.includes("% Contribution contradicts") && f.reported.includes("A: Load")));
  assert.ok(tHits.some((f) => f.label.includes("do not sum to 100%")));

  const validRsm = [
    "Table 5. Valid Central Composite Design RSM ANOVA.",
    "Source\tSum of Squares\tdf\tMean Square\tF-value\tp-value",
    "Model\t94.29\t10\t9.429\t33.37\t<0.0001",
    "A\t34.75\t1\t34.75\t122.97\t<0.0001",
    "Residual\t4.52\t16\t0.2826\t\t",
    "Lack-of-Fit\t4.02\t14\t0.2871\t1.14\t0.56",
    "Pure Error\t0.50\t2\t0.2513\t\t",
    "Cor Total\t98.81\t26\t\t\t",
    "",
    "The Predicted R² of 0.8815 is in reasonable agreement with the Adjusted R² of 0.9552 (R² = 0.9710).",
    "For another unequal-leverage CCD model, R² = 0.9400, Adjusted R² = 0.8600, and Predicted R² = 0.8900.",
  ].join("\n");
  assert.equal(scanDoeRsmAnova(validRsm).length, 0);

  const validSeqTbl = [
    "Table 6. Sequential Model Sum of Squares (Box-Behnken).",
    "Source\tSum of Squares\tdf\tMean Square\tF-value\tp-value",
    "Linear vs. Mean\t106.92\t3\t35.64\t2.00\t0.1540",
    "2FI vs. Linear\t179.56\t3\t59.85\t7.41\t0.0038",
    "Quadratic vs. 2FI\t103.26\t3\t34.42\t203.49\t<0.0001",
    "Residual\t0.95\t4\t0.2368\t\t",
  ].join("\n");
  assert.equal(scanDoeRsmAnova(validSeqTbl).length, 0);
});

test("3. ie_reliability_availability: catches A ≠ MTBF/(MTBF+MTTR), MTBF ≠ 1/λ, bounds, and series/parallel errors while respecting mixed time units & Weibull", () => {
  assert.ok(Math.abs(computeAvailability(950, 50) - 0.95) < 1e-9);
  assert.ok(Math.abs(computeSeriesReliability([0.9, 0.8]) - 0.72) < 1e-9);
  assert.ok(Math.abs(computeParallelReliability([0.9, 0.8]) - 0.98) < 1e-9);

  const badRel = [
    "Table 7. Reliability and inherent availability of pump subsystems.",
    "Subsystem\tMTBF (h)\tMTTR (h)\tAvailability (%)\tFailure rate (1/h)",
    "Pump A\t200\t50\t92.50%\t0.0050",
    "Pump B\t400\t20\t95.24%\t0.0085",
    "Pump C\t500\t10\t104.20%\t0.0020",
  ].join("\n");
  const hits = scanReliabilityAvailability(badRel);
  assert.ok(hits.some((f) => f.label.includes("Availability contradicts") && f.reported.includes("Pump A")));
  assert.ok(hits.some((f) => f.label.includes("Exponential MTBF contradicts") && f.reported.includes("Pump B")));
  assert.ok(hits.some((f) => f.label.includes("Availability outside") && f.reported.includes("Pump C")));

  const badSeries = [
    "Table 8. Series system reliability of turbine stages.",
    "Component\tReliability",
    "Stage 1\t0.90",
    "Stage 2\t0.85",
    "Stage 3\t0.92",
    "System\t0.88",
  ].join("\n");
  assert.equal(scanReliabilityAvailability(badSeries).length, 1);

  const validMixedUnits = [
    "Table 9. Valid inherent availability with MTBF in hours and MTTR in minutes.",
    "Unit\tMTBF (h)\tMTTR (min)\tAvailability (%)",
    "Line 1\t100\t30\t99.50%",
    "Line 2\t50\t60\t98.04%",
  ].join("\n");
  assert.equal(scanReliabilityAvailability(validMixedUnits).length, 0);

  const validWeibull = [
    "Table 10. Weibull reliability parameters (beta = 2.4, wear-out phase).",
    "Unit\tMTBF (h)\tFailure rate (1/h)",
    "Bearing 1\t1000\t0.0025",
  ].join("\n");
  assert.equal(scanReliabilityAvailability(validWeibull).length, 0);
});

test("4. ie_dea_efficiency: catches TE_CRS > TE_VRS and SE ≠ TE_CRS / TE_VRS while skipping super-efficiency, bootstrap, and arithmetic-mean rows", () => {
  assert.ok(Math.abs(computeDeaScaleEfficiency(0.72, 0.90) - 0.80) < 1e-9);

  const badDea = [
    "Table 11. DEA CCR, BCC, and Scale Efficiency scores for manufacturing plants.",
    "DMU\tCCR\tBCC\tSE",
    "Plant 1\t0.880\t0.820\t1.000",
    "Plant 2\t0.720\t0.900\t0.920",
    "Plant 3\t0.810\t0.900\t0.900",
  ].join("\n");
  const hits = scanDeaEfficiency(badDea);
  assert.ok(hits.some((f) => f.label.includes("TE_CRS (CCR) exceeds TE_VRS") && f.reported.includes("Plant 1")));
  assert.ok(hits.some((f) => f.label.includes("Scale Efficiency contradicts") && f.reported.includes("Plant 2")));
  assert.ok(!hits.some((f) => f.reported.includes("Plant 3")));

  const validDeaWithMean = [
    "Table 12. Valid DEA scores with arithmetic Mean row.",
    "DMU\tCRS\tVRS\tScale Efficiency",
    "DMU 1\t0.500\t1.000\t0.500",
    "DMU 2\t0.600\t0.600\t1.000",
    "Mean\t0.550\t0.800\t0.750",
  ].join("\n");
  assert.equal(scanDeaEfficiency(validDeaWithMean).length, 0);

  const superEffDea = [
    "Table 13. Super-efficiency Andersen-Petersen DEA scores.",
    "DMU\tCCR\tBCC\tSE",
    "DMU 1\t1.245\t1.310\t0.950",
    "DMU 2\t1.120\t1.050\t1.067",
  ].join("\n");
  assert.equal(scanDeaEfficiency(superEffDea).length, 0);
});

test("5. ie_malmquist_index: catches TFPCH ≠ EFFCH × TECHCH and EFFCH ≠ PECH × SECH while passing valid DEAP tables, arithmetic means, and Luenberger", () => {
  assert.ok(Math.abs(computeMalmquistTfpch(1.05, 0.98) - 1.029) < 1e-9);

  const badMpi = [
    "Table 14. Malmquist Productivity Index decomposition (DEAP 2.1).",
    "Period\tEFFCH\tTECHCH\tPECH\tSECH\tTFPCH",
    "2020-2021\t1.050\t0.980\t1.050\t1.000\t1.180",
    "2021-2022\t0.960\t1.020\t1.080\t1.020\t0.979",
    "2022-2023\t1.020\t1.040\t1.000\t1.020\t1.061",
  ].join("\n");
  const hits = scanMalmquistIndex(badMpi);
  assert.ok(hits.some((f) => f.label.includes("TFPCH contradicts EFFCH × TECHCH") && f.reported.includes("2020-2021")));
  assert.ok(hits.some((f) => f.label.includes("EFFCH contradicts PECH × SECH") && f.reported.includes("2021-2022")));
  assert.ok(!hits.some((f) => f.reported.includes("2022-2023")));

  const validMpiWithArithMean = [
    "Table 15. Valid Malmquist Productivity Index summary.",
    "DMU\tEFFCH\tTECHCH\tTFPCH",
    "Firm A\t0.800\t1.200\t0.960",
    "Firm B\t1.200\t0.800\t0.960",
    "Mean\t1.000\t1.000\t0.960",
  ].join("\n");
  assert.equal(scanMalmquistIndex(validMpiWithArithMean).length, 0);

  const luenbergerTbl = [
    "Table 16. Luenberger additive productivity indicator.",
    "DMU\tEFFCH\tTECHCH\tTFPCH",
    "Firm A\t0.050\t0.030\t0.080",
  ].join("\n");
  assert.equal(scanMalmquistIndex(luenbergerTbl).length, 0);
});

test("6. ie_oee_six_sigma: catches OEE ≠ A × P × Q and bounds while allowing Performance > 100% when product matches and skipping Mean rows", () => {
  assert.ok(Math.abs(computeOee(0.9, 0.85, 0.98) - 0.7497) < 1e-9);

  const badOee = [
    "Table 17. Overall Equipment Effectiveness (OEE) by production line.",
    "Line\tAvailability (%)\tPerformance (%)\tQuality (%)\tOEE (%)",
    "Line A\t90.0%\t85.0%\t98.0%\t82.5%",
    "Line B\t106.0%\t85.0%\t98.0%\t88.3%",
    "Line C\t90.0%\t108.0%\t98.0%\t95.3%",
  ].join("\n");
  const hits = scanOeeSixSigma(badOee);
  assert.ok(hits.some((f) => f.label.includes("OEE contradicts") && f.reported.includes("Line A")));
  assert.ok(hits.some((f) => f.label.includes("Availability outside") && f.reported.includes("Line B")));
  assert.ok(!hits.some((f) => f.reported.includes("Line C")));

  const badOeeProse =
    "On Shift 1, Availability = 85.0%, Performance = 80.0%, Quality = 95.0%, giving OEE = 74.2%.";
  assert.equal(scanOeeSixSigma(badOeeProse).length, 1);

  const validOeeMean = [
    "Table 18. Valid OEE table with arithmetic average row.",
    "Month\tAvailability (%)\tPerformance (%)\tQuality (%)\tOEE (%)",
    "Jan\t60.0%\t100.0%\t100.0%\t60.0%",
    "Feb\t100.0%\t60.0%\t100.0%\t60.0%",
    "Average\t80.0%\t80.0%\t100.0%\t60.0%",
  ].join("\n");
  assert.equal(scanOeeSixSigma(validOeeMean).length, 0);
});

test("7. 100% Mutation Recall across all 6 Industrial Engineering detectors", () => {
  const mutations = [
    {
      detector: "ie_process_capability",
      clean: "Table 1. Process capability.\nPart\tCp\tCpk\nA\t1.50\t1.20",
      mutated: "Table 1. Process capability.\nPart\tCp\tCpk\nA\t1.20\t1.50",
    },
    {
      detector: "ie_doe_rsm_anova",
      clean: "Table 2. Box-Behnken RSM ANOVA.\nSource\tSS\tdf\tMS\tF\nModel\t90.00\t9\t10.00\t20.00\nResidual\t5.00\t10\t0.50\t\nCor Total\t95.00\t19\t\t",
      mutated: "Table 2. Box-Behnken RSM ANOVA.\nSource\tSS\tdf\tMS\tF\nModel\t90.00\t9\t10.00\t12.00\nResidual\t5.00\t10\t0.50\t\nCor Total\t95.00\t19\t\t",
    },
    {
      detector: "ie_reliability_availability",
      clean: "Table 3. Reliability summary.\nUnit\tMTBF (h)\tMTTR (h)\tAvailability (%)\nU1\t180\t20\t90.00%",
      mutated: "Table 3. Reliability summary.\nUnit\tMTBF (h)\tMTTR (h)\tAvailability (%)\nU1\t180\t20\t96.50%",
    },
    {
      detector: "ie_dea_efficiency",
      clean: "Table 4. DEA scores.\nDMU\tCCR\tBCC\tSE\nD1\t0.720\t0.900\t0.800",
      mutated: "Table 4. DEA scores.\nDMU\tCCR\tBCC\tSE\nD1\t0.720\t0.900\t0.940",
    },
    {
      detector: "ie_malmquist_index",
      clean: "Table 5. Malmquist Productivity Index.\nDMU\tEFFCH\tTECHCH\tTFPCH\nF1\t1.050\t1.040\t1.092",
      mutated: "Table 5. Malmquist Productivity Index.\nDMU\tEFFCH\tTECHCH\tTFPCH\nF1\t1.050\t1.040\t1.210",
    },
    {
      detector: "ie_oee_six_sigma",
      clean: "Table 6. OEE summary.\nMachine\tAvailability (%)\tPerformance (%)\tQuality (%)\tOEE (%)\nM1\t90.0%\t90.0%\t95.0%\t76.95%",
      mutated: "Table 6. OEE summary.\nMachine\tAvailability (%)\tPerformance (%)\tQuality (%)\tOEE (%)\nM1\t90.0%\t90.0%\t95.0%\t86.50%",
    },
  ];

  let caught = 0;
  for (const m of mutations) {
    assert.equal(scanIndustrialEngineering(m.clean).length, 0, `Clean fixture failed for ${m.detector}`);
    const hits = scanIndustrialEngineering(m.mutated);
    assert.ok(
      hits.some((f) => f.detector === m.detector),
      `Mutation missed for ${m.detector}`,
    );
    caught++;
  }
  assert.equal(caught, mutations.length);
});

test("8. Disjoint FP hardening in inline-stats.ts and grim.ts eliminates real OA FPs with zero TP loss", () => {
  const crossoverFp =
    "Baseline connectivity was comparable across the two treatment periods (period 1: M = 0.096, SD = 0.065; period 2: M = 0.098, SD = 0.104) and did not differ significantly between conditions (CBD: M = 0.081, SD = 0.065; placebo: M = 0.113, SD = 0.101; t(17) = -1.08, P = 0.296). Of the 18 participants, 8 received CBD in the first period.";
  assert.equal(scanInlineStats(crossoverFp).length, 0);

  const validInlineTp =
    "A total of 24 MDD and 24 CTL participants completed the study. Arousal did not differ (MDD: M = 5.33, SD = 0.94; CTL: M = 5.29, SD = 1.01; t(46) = 0.52, p = 0.60).";
  assert.ok(scanInlineStats(validInlineTp).some((f) => f.detector === "inline_t_replay"));

  const crossParenGrimFp =
    "The high-achievement group scored higher (M = 46.42, SD = 5.32, n = 24) than the low-achievement group (M = 39.53, SD = 3.69, n = 17).";
  assert.equal(runGrimScan(crossParenGrimFp).length, 0);

  const threeDecGrimFp =
    "Participants were included in the Low-symptom group (N = 61) if they scored below 10 on GAD-7 and on the PSWQ total score (Low-symptom group: M = 34.639, SD = 3.578).";
  assert.equal(runGrimScan(threeDecGrimFp).length, 0);

  const powerCalcGrimFp =
    "Sample size was calculated using mean anxiety scores from Kizilirmak et al. [18] (intervention: M = 42.02, SD = 19.25; control: M = 58.48, SD = 20.36) for total scores. Intervention (n = 35) and control (n = 35) arms were planned.";
  assert.equal(runGrimScan(powerCalcGrimFp).length, 0);

  const ageGrimFp =
    "The sample consisted of N = 51 participants aged 12-18 years (M = 15.70, SD = 1.44).";
  assert.equal(runGrimScan(ageGrimFp).length, 0);

  assert.equal(runGrimScan("M = 3.43, n = 12").length, 1);
  assert.equal(runGrimSummary("Mean = 2.23 (N = 3)").checked, 1);
});

test("9. End-to-end audit.ts wiring runs field_industrial_eng cleanly", async () => {
  const sample = [
    "Table 1. Overall Equipment Effectiveness (OEE) audit.",
    "Line\tAvailability (%)\tPerformance (%)\tQuality (%)\tOEE (%)",
    "Line 1\t88.0%\t85.0%\t95.0%\t79.8%",
  ].join("\n");
  const report = await runDeterministicAudit(sample);
  assert.equal(report.coverage.detectorErrors.length, 0);
  assert.ok(report.advancedChecks.some((f) => f.detector === "ie_oee_six_sigma"));
});
