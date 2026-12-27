import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const { scanNumbers } = tsReq("../src/lib/forensics/numbers.ts");
const { runStatCheck } = tsReq("../src/lib/forensics/statcheck.ts");
const { scanSemFitIndices } = tsReq("../src/lib/forensics/sem-fit.ts");
const {
  scanEarthBounds,
  scanEarthHydroNseR2,
  scanEarthAirQualityNmbNme,
} = tsReq("../src/lib/forensics/earth-bounds.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Detector 1 (numbers.ts): reversed p% (n / N) catches genuine errors and spares approximate, ±SE, rounded, and date forms", () => {
  // True positives (including c4233-seis-5bc)
  const tpText = [
    "River I bathing rates were 30% (61 / 257) (manual) and 36% (88 / 257) (dirichlet).",
    "Only 45% (12 of 40) responded, and 60.0% (12 out of 30) passed.",
    "Overall 75% (n = 15/30) met the threshold.",
  ].join("\n");
  const hits = scanNumbers(tpText).filter(
    (n) => n.proof.method === "percent" && /%\s*\(/.test(n.excerpt),
  );
  assert.equal(hits.length, 5, `Expected 5 reversed-percent hits, got ${JSON.stringify(hits)}`);
  assert.ok(hits.some((h) => h.excerpt.includes("61 / 257")));
  assert.ok(hits.some((h) => h.excerpt.includes("88 / 257")));
  assert.ok(hits.some((h) => h.excerpt.includes("12 of 40")));
  assert.ok(hits.some((h) => h.excerpt.includes("12 out of 30")));
  assert.ok(hits.some((h) => h.excerpt.includes("15/30")));

  // Negative controls
  const cleanText = [
    "Properly rounded: 24% (61 / 257), 23.7% (61 / 257), 34.24% (88 / 257), 73% (8 / 11).",
    "Floor truncation under 1 pp: 72% (8 / 11).",
    "Approximate qualifiers: less than 30% (61 / 257), more than 20% (61 / 257), greater than 20% (61 / 257),",
    "at least 20% (61 / 257), at most 30% (61 / 257), over 20% (61 / 257), under 30% (61 / 257),",
    "above 20% (61 / 257), below 30% (61 / 257), nearly 30% (61 / 257), almost 30% (61 / 257),",
    "about 30% (61 / 257), around 30% (61 / 257), approximately 30% (61 / 257), roughly 30% (61 / 257),",
    "~30% (61 / 257), ≈ 30% (61 / 257), < 30% (61 / 257), > 20% (61 / 257), ≤ 30% (61 / 257), ≥ 20% (61 / 257),",
    "up to 30% (61 / 257), between 20% and 30% (61 / 257).",
    "Mean ± SE before fraction: failure was 39.4% ± 8.5% (13/33) and 55% ± 6.4% (33/60).",
    "Small N < 5: 50% (1/3), 30% (1/4).",
    "Dates / leading zero: 10% (3/2020), 25% (01/12).",
    "Weighted or adjusted: weighted 30% (61 / 257), adjusted 30% (61 / 257).",
    "Impossible count n > N: 50% (30/20), zero count: 5% (0/20).",
  ].join("\n");
  const fpHits = scanNumbers(cleanText).filter(
    (n) => n.proof.method === "percent" && /%\s*\(/.test(n.excerpt),
  );
  assert.equal(fpHits.length, 0, `Unexpected FPs: ${JSON.stringify(fpHits)}`);
});

test("Detector 2 (statcheck.ts): catches impossible negative F-statistics while sparing ΔF, log F, units, and positive F", () => {
  const tpText = [
    "Egg predation GLMM gave F(1, 57) = -0.171, p = 0.776.",
    "LaTeX subscript form: $F_{1,57} = -0.245, p = 0.62$.",
    "Compact subscript form with Unicode minus: F1,250 = −0.97, p = 0.331.",
    "Bracket form with en-dash and significant p: F[2, 250] = –1.45, p = 0.02.",
  ].join("\n");
  const hits = runStatCheck(tpText).filter((f) => f.testType === "F" && f.statistic < 0);
  assert.equal(hits.length, 4, `Expected 4 negative-F findings, got ${JSON.stringify(hits)}`);
  assert.ok(hits.every((h) => h.severity === "CRITICAL" && Number.isFinite(h.computedP)));
  assert.equal(hits.find((h) => h.statistic === -1.45)?.isDecisionError, true);
  assert.equal(hits.find((h) => h.statistic === -0.171)?.isDecisionError, false);

  const cleanText = [
    "Valid positive ANOVA: F(1, 57) = 0.171, p = 0.681; F(1, 57) = 0.00; F(1, 57) = -0.00.",
    "Change / delta / log: ΔF(1, 57) = -0.171; delta F(1, 57) = -0.171; change in F(1, 57) = -0.171;",
    "diff F(1, 57) = -0.171; log F(1, 57) = -0.171; ln F(1, 57) = -0.171.",
    "Physical units: F(1, 57) = -10 °F; F(1, 57) = -5.2 kJ; F(1, 57) = -3.4 N; F(1, 57) = -2.1 m;",
    "F(1, 57) = -12 Hz; F(1, 57) = -4.5 V; F(1, 57) = -1.2 W; F(1, 57) = -0.8 mol; F(1, 57) = -10 Fahrenheit;",
    "F(1, 57) = -10 deg.",
    "Lowercase math function: f(1, 57) = -0.171.",
    "Zero df: F(0, 57) = -0.171.",
  ].join("\n");
  const fpHits = runStatCheck(cleanText).filter((f) => f.testType === "F" && f.statistic < 0);
  assert.equal(fpHits.length, 0, `Unexpected negative-F FPs: ${JSON.stringify(fpHits)}`);
});

test("Detector 3 (sem-fit.ts): catches CFA CR < AVE in inline headers and tables while avoiding C.R. critical ratios and construct abbreviations", () => {
  const inlineTp = [
    "Table 1. Confirmatory factor analysis and convergent validity.",
    "Management of climate risks (∝= 0.916; CR=0.917; AVE= 0.786)",
    "Level of skills in planning and organizing (∝= 0.897; CR= 0.748; AVE= 0.899)",
    "Level of interest in adapting to climate change (∝= 0.708; CR= 0.726; AVE= 0.575)",
  ].join("\n");
  const inlineHits = scanSemFitIndices(inlineTp).filter((f) => f.id.startsWith("sem-cr-ave-"));
  assert.equal(inlineHits.length, 1);
  assert.equal(inlineHits[0].severity, "CRITICAL");
  assert.match(inlineHits[0].reported, /CR = 0\.748, AVE = 0\.899/);

  const pipeTableTp = [
    "Table 2. CFA Composite Reliability and AVE.",
    "| Construct | Cronbach's alpha | CR | AVE |",
    "| --- | --- | --- | --- |",
    "| Planning | 0.897 | 0.748 | 0.899 |",
    "| Risk-taking | 0.917 | 0.918 | 0.848 |",
  ].join("\n");
  const pipeHits = scanSemFitIndices(pipeTableTp).filter((f) => f.id.startsWith("sem-cr-ave-"));
  assert.equal(pipeHits.length, 1);
  assert.match(pipeHits[0].reported, /Planning/);

  const spaceTableTp = [
    "Table 3. Confirmatory factor analysis validity metrics.",
    "Construct Alpha CR AVE",
    "Planning 0.897 0.748 0.899",
    "Innovativeness 0.865 0.871 0.693",
  ].join("\n");
  const spaceHits = scanSemFitIndices(spaceTableTp).filter((f) => f.id.startsWith("sem-cr-ave-"));
  assert.equal(spaceHits.length, 1);

  // Negative controls
  const cleanSem = [
    "Table 2. Reliability, validity, and correlation matrix (CFA).",
    "Cronbach's α\tAVE\tComposite reliability\tEE\tEI\tCR\tEM",
    "EE\t0.819\t0.593\t0.851\t0.770",
    "CR\t0.858\t0.625\t0.892\t0.241\t0.328\t0.791",
    "EM\t0.905\t0.613\t0.908\t0.175\t0.399\t0.290\t0.783",
    "",
    "AMOS parameter critical ratio table (CFA).",
    "Construct\tC.R.\tAVE",
    "Trust\t4.52\t0.68",
    "Risk\t0.42\t0.65",
    "",
    "Single-item / within tolerance (CFA): Construct Z (CR = 0.750; AVE = 0.755).",
    "Bifactor specific factor (CFA): Specific mood (CR = 0.52; AVE = 0.74).",
    "Unrelated business metrics: Conversion rate CR = 0.45, Ave. = 0.62.",
  ].join("\n");
  const fpHits = scanSemFitIndices(cleanSem).filter((f) => f.id.startsWith("sem-cr-ave-"));
  assert.equal(fpHits.length, 0, `Unexpected CR<AVE FPs: ${JSON.stringify(fpHits)}`);
});

test("Detector 4a (earth-bounds.ts): catches Hydrology NSE > r² in wrapped PDF and delimited tables while sparing valid, log-NSE, Spearman, and summary rows", () => {
  const biswasTable = [
    "Table 3.2 Calibration and Validation results of base hydrological model",
    "Station Calibration (2004-2012) Validation (2013-2018)",
    "Correlation",
    "Coefficient",
    "Root Mean",
    "Square",
    "Error (m3/s)",
    "Nash-",
    "Sutcliffe",
    "Efficiency",
    "Correlation",
    "Coefficient",
    "Root Mean",
    "Square",
    "Error (m3/s)",
    "Nash-",
    "Sutcliffe",
    "Efficiency",
    "Amalshid 0.84 758.83 0.78 0.81 795.9 0.75",
    "Laurergarh 0.76 466.36 0.65 0.78 489.87 0.63",
    "Manu-RB 0.68 111.1 0.56 0.71 102.32 0.54",
    "Sarighat 0.82 182.5 0.74 0.78 205.43 0.71",
    "Nakuagaon 0.59 105.25 0.58 0.58 77.58 0.59",
    "Durgapur 0.81 81.24 0.65 0.84 75.19 0.64",
  ].join("\n");
  const bisHits = scanEarthHydroNseR2(biswasTable);
  assert.equal(bisHits.length, 9, `Expected 9 station-period NSE>r² hits, got ${bisHits.length}`);
  assert.ok(bisHits.every((h) => h.detector === "earth_hydro_nse_r2_bound"));
  assert.ok(!bisHits.some((h) => h.reported.includes("Durgapur")));

  const pipeHydro = [
    "SWAT watershed calibration performance",
    "| Basin | R² | NSE | RMSE |",
    "| --- | --- | --- | --- |",
    "| Upper | 0.72 | 0.84 | 12.4 |",
    "| Lower | 0.85 | 0.82 | 9.1 |",
  ].join("\n");
  const pipeHits = scanEarthHydroNseR2(pipeHydro);
  assert.equal(pipeHits.length, 1);
  assert.match(pipeHits[0].reported, /Upper/);

  const cleanHydro = [
    "Hydrology calibration using log-NSE and Spearman correlation.",
    "| Basin | R² | log-NSE |",
    "| --- | --- | --- |",
    "| North | 0.70 | 0.85 |",
    "",
    "SWAT watershed summary with valid rows and Mean row.",
    "| Basin | r | NSE |",
    "| --- | --- | --- |",
    "| Alpha | 0.85 | 0.70 |",
    "| Beta | 0.90 | 0.80 |",
    "| Mean | 0.70 | 0.65 |",
    "",
    "Percentage-scaled hydrology efficiency.",
    "| Basin | R² | NSE (%) |",
    "| --- | --- | --- |",
    "| Gamma | 0.85 | 78.5 |",
    "",
    "Clinical biomarker neuron-specific enolase (NSE) serum panel.",
    "| Cohort | R² | NSE |",
    "| --- | --- | --- |",
    "| Patient | 0.40 | 0.85 |",
  ].join("\n");
  assert.equal(scanEarthHydroNseR2(cleanHydro).length, 0);
});

test("Detector 4b (earth-bounds.ts): catches Air-Quality NMB < -100% and |NMB| > NME while sparing valid CMAQ rows and signed temperature variables", () => {
  const benishWrapped = [
    "Table 4.1. Statistics of the baseline and adjusted CMAQ performance compared with ARIAs",
    "aircraft measurements over the NCP. Courtesy of Dr. Hao He.",
    "Run Mean",
    "Diff",
    "(ppbv)",
    "Slope STD",
    "(ppbv)",
    "Corr. R NMB",
    "(%)",
    "NME",
    "(%)",
    "RMSE",
    "(ppbv)",
    "Mean",
    "Ratio",
    "O3 Baseline -21.35 0.56 13.25 0.37 -25.14 25.86 25.10 0.75",
    "Adjusted -15.18 0.81 14.83 0.33 -17.87 20.33 21.18 0.82",
    "CO Baseline -183.56 0.21 165.92 0.23 -60.26 60.26 246.98 0.40",
    "Adjusted -10.445 0.52 175.48 0.21 -34.29 45.03 203.6 0.66",
    "NO2 Baseline -1.72 0.31 3.09 0.58 -593.9",
    "64.59 3.52 0.40",
    "1",
    "113",
    "",
    "Adjusted -1.47 0.38 3.01 0.59 -51.23 61.62 3.33 0.49",
    "NO Baseline -0.25 0.99 0.47 0.68 -32.23 45.4 0.53 0.68",
    "Adjusted -0.16 1.13 0.52 0.67 -20.31 45.46 0.54 0.80",
  ].join("\n");
  const benHits = scanEarthAirQualityNmbNme(benishWrapped);
  assert.equal(benHits.length, 1);
  assert.equal(benHits[0].detector, "earth_air_quality_nmb_nme");
  assert.match(benHits[0].reported, /NO2 Baseline.*-593\.9%/);

  const unwrappedTsv = [
    "WRF-Chem evaluation of PM2.5 and O3 concentrations (μg/m³).",
    "Species\tNMB (%)\tNME (%)\tR",
    "O3\t-25.14\t25.86\t0.75",
    "PM2.5\t-48.20\t31.40\t0.62",
    "NO2\t-593.91\t64.59\t0.58",
  ].join("\n");
  const tsvHits = scanEarthAirQualityNmbNme(unwrappedTsv);
  assert.equal(tsvHits.length, 3, `Expected 3 hits (PM2.5 |NMB|>NME + NO2 NMB<-100% + NO2 |NMB|>NME), got ${JSON.stringify(tsvHits)}`);

  const inlineAq = "For CMAQ PM2.5, NMB = -125.4% in winter, while O3 had NMB = -42.5% and NME = 28.1%.";
  assert.equal(scanEarthAirQualityNmbNme(inlineAq).length, 2);

  // Negative controls: signed temperature in °C and borderline rounding
  const cleanAq = [
    "WRF-Chem evaluation of meteorological 2m temperature (°C) and air quality.",
    "Variable\tNMB (%)\tNME (%)",
    "Temperature (°C)\t-135.2\t150.0",
    "Net radiation flux\t-120.4\t130.0",
    "O3\t-40.2\t40.0",
    "PM10\t-60.26\t60.26",
  ].join("\n");
  assert.equal(scanEarthAirQualityNmbNme(cleanAq).length, 0);
});

test("End-to-end runDeterministicAudit wires all 4 new detectors cleanly with zero detectorErrors", async () => {
  const combined = [
    "Bathing rate was 30% (61 / 257). ANOVA gave F(1, 57) = -0.171, p = 0.776.",
    "Confirmatory factor analysis construct Planning (∝= 0.897; CR= 0.748; AVE= 0.899).",
    "SWAT watershed calibration performance",
    "| Basin | R² | NSE |",
    "| --- | --- | --- |",
    "| Upper | 0.72 | 0.84 |",
    "CMAQ NO2 evaluation gave NMB = -145.2% and NME = 64.5%.",
  ].join("\n");
  const report = await runDeterministicAudit("", combined);
  assert.equal(report.coverage.detectorErrors.length, 0);
  assert.ok(report.numberChecks.some((n) => n.excerpt.includes("61 / 257")));
  assert.ok(report.statChecks.some((s) => s.testType === "F" && s.statistic === -0.171));
  assert.ok(report.advancedChecks.some((f) => f.id.startsWith("sem-cr-ave-")));
  assert.ok(report.advancedChecks.some((f) => f.detector === "earth_hydro_nse_r2_bound"));
  assert.ok(report.advancedChecks.some((f) => f.detector === "earth_air_quality_nmb_nme"));
  assert.ok(scanEarthBounds(combined).length >= 2);
});
