import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  isValidICvi,
  isValidAnySmallDenomICvi,
  isValidLawsheCvr,
  computeCttSem,
  computeMdc,
  computeSpearmanBrown,
  computeDisattenuatedR,
  scanCviCvr,
  scanInvarianceLadder,
  scanCttErrorIdentities,
  scanPsychometrics,
} = tsReq("../src/lib/forensics/psychometrics.ts");

test("psychometrics pure helpers compute exact CVI/CVR granularity and CTT error identities", () => {
  assert.equal(isValidICvi(0.8, 2, 10), true);
  assert.equal(isValidICvi(0.75, 2, 10), false);
  assert.equal(isValidICvi(0.81, 2, 10), false);
  assert.equal(isValidAnySmallDenomICvi(0.81, 2, 10), false);
  assert.equal(isValidAnySmallDenomICvi(0.86, 2, 10), true); // 6/7 = 0.857
  assert.equal(isValidLawsheCvr(0.8, 2, 10), true);
  assert.equal(isValidLawsheCvr(0.73, 2, 10), false);
  assert.ok(Math.abs(computeCttSem(10, 0.75) - 5) < 1e-9);
  assert.ok(Math.abs(computeMdc(13.03, 95) - 36.1173) < 0.01);
  assert.ok(Math.abs(computeMdc(10, 90) - 23.2617) < 0.01);
  assert.ok(Math.abs(computeSpearmanBrown(0.7) - (1.4 / 1.7)) < 1e-9);
  assert.ok(Math.abs(computeDisattenuatedR(0.45, 0.81, 0.64) - 0.625) < 1e-9);
});

test("psych_cvi_cvr catches impossible I-CVI granularity (Wahi et al. 2026), S-CVI/UA > S-CVI/Ave, and CVR granularity while passing clean panels", () => {
  // Exact Table 2 from 10.1186/s12912-026-05372-7 (PMC13779660, n = 10 experts):
  const wahiTable2 = [
    "Table 2. Summary content validity findings (n = 10 experts)",
    "Domain\tItem Range\tI-CVI Range\tS-CVI/Ave\tInterpretation",
    "Knowledge\tQ1-Q10\t0.75–1.00\t0.97\tGood to high content validity",
    "Attitude\tQ11-Q20\t0.81–1.00\t0.95\tGood content validity",
    "Preventive Measure\tQ21-Q33\t0.80–1.00\t0.95\tGood content validity",
  ].join("\n");
  const hits = scanCviCvr(wahiTable2);
  assert.equal(hits.length, 2);
  assert.ok(hits.some((h) => h.reported.includes("0.75") && h.severity === "HIGH"));
  assert.ok(hits.some((h) => h.reported.includes("0.81") && h.severity === "CRITICAL"));

  // S-CVI/UA > S-CVI/Ave and S-CVI/Ave outside I-CVI range
  const badScvi = [
    "Table 1. Content validity (n = 8 experts)",
    "Domain\tI-CVI Range\tS-CVI/Ave\tS-CVI/UA",
    "Scale A\t0.75–1.00\t0.70\t0.88",
  ].join("\n");
  const scviHits = scanCviCvr(badScvi);
  assert.ok(scviHits.some((h) => /S-CVI\/UA exceeds S-CVI\/Ave/i.test(h.label)));
  assert.ok(scviHits.some((h) => /outside printed I-CVI range/i.test(h.label)));

  // Impossible Lawshe CVR granularity for N = 10 experts (steps of 0.20)
  const badCvr = [
    "Table 2. Lawshe CVR results from 10 experts",
    "Item\tCVR",
    "Item 1\t0.73",
  ].join("\n");
  assert.equal(scanCviCvr(badCvr).length, 1);

  // Negative controls: valid N=7 fractions (6/7=0.86), threshold prose, modified kappa, multi-round ambiguous N
  const cleanCvi = [
    "Content validity was evaluated by seven experts. Items with I-CVI >= 0.78 were retained.",
    "Table 2. Content validity (n = 7 experts)",
    "Domain\tI-CVI Range\tS-CVI/Ave\tS-CVI/UA",
    "Scale A\t0.86–1.00\t0.95\t0.75",
    "In Round 1, 10 experts and in Round 2, 8 experts rated items; I-CVI ranged from 0.75 to 1.00.",
    "Using modified kappa (k*), values ranged from 0.75 to 1.00 among 10 experts.",
  ].join("\n");
  assert.equal(scanCviCvr(cleanCvi).length, 0);
});

test("psych_invariance_ladder catches flat df (PMC11276598), RMSEA-pasted-in-CFI (PMC11515111), Δdf/ΔCFI errors, and ML χ² inversion while passing WLSMV/partial ladders", () => {
  // PMC11276598 layout (Spanish gl = df, trailing blank Δ columns on Configural)
  const flatDf = [
    "Model\tX 2\tgl\tRMSEA\tCFI\tSRMR\tΔRMSEA\tΔCFI\tΔSRMR",
    "Configural Invariance\t3314.33\t30\t0.05\t0.99\t0.02\t\t\t",
    "Metric Invariance\t3314.35\t30\t0.05\t0.99\t0.02\t0.00\t0.01\t0.00",
    "Scalar Invariance\t3314.35\t30\t0.05\t0.99\t0.03\t0.00\t0.00\t0.01",
  ].join("\n");
  const flatHits = scanInvarianceLadder(flatDf);
  assert.equal(flatHits.length, 2);
  assert.ok(flatHits.every((h) => /df fails to increase/i.test(h.label)));

  // PMC11515111 layout (1-col subheader + packed chi2(df) + RMSEA pasted into CFI)
  const pastedCfi = [
    "Table 4. Measurement invariance using MLR.",
    "Model\tX 2 (df)\tRMSEA (90%CI)*\tCFI\tSRMR\tAIC",
    "Three-factor model WEMWBS",
    "Configural\t746.71 (148)\t0.084 (0.077–0.092)\t0.948\t0.045\t29164.923",
    "Metric\t758.92 (159)\t0.081 (0.074–0.088)\t0.948\t0.048\t29155.133",
    "Scalar\t793.45 (170)\t0.080 (0.073–0.087)\t0.080\t0.050\t29167.661",
  ].join("\n");
  const pasteHits = scanInvarianceLadder(pastedCfi);
  assert.equal(pasteHits.length, 1);
  assert.match(pasteHits[0].label, /CFI collapses to RMSEA/i);

  // Unscaled ML non-monotone χ² + Δdf/ΔCFI errors
  const badMl = [
    "Model\tχ²\tdf\tΔdf\tCFI\tΔCFI\tRMSEA",
    "Configural\t120.5\t40\t-\t0.960\t-\t0.050",
    "Metric\t110.2\t50\t14\t0.955\t0.045\t0.048",
  ].join("\n");
  const mlHits = scanInvarianceLadder(badMl);
  assert.ok(mlHits.some((h) => /Δdf contradicts/i.test(h.label)));
  assert.ok(mlHits.some((h) => /ΔCFI contradicts/i.test(h.label)));
  assert.ok(mlHits.some((h) => /Non-monotone ML χ²/i.test(h.label)));

  // Negative controls: WLSMV non-monotone χ² (PMC11300701) + partial scalar + stacked Sex/Age blocks
  const cleanWlsmv = [
    "We fitted multi-group CFA using WLSMV estimation.",
    "Variable\tInvariance\tX 2\tdf\tp-value\tCFI\tΔ CFI\tRMSEA\tΔ RMSEA",
    "Sex\t1. Configural\t31.742\t28\t-\t0.992\t-\t0.079\t-",
    "2. Metric\t37.643\t34\t0.665\t0.994\t0.002\t0.062\t0.017",
    "3. Strong\t52.986\t47\t0.028\t0.991\t0.003\t0.064\t0.002",
    "Partial scalar\t41.000\t45\t0.500\t0.993\t0.001\t0.058\t0.006",
    "4. Strict\t57.715\t54\t0.831\t0.992\t0.002\t0.055\t0.009",
    "Civil status\t1. Configural\t30.754\t28\t-\t0.992\t-\t0.078\t-",
    "2. Metric\t49.397\t34\t0.035\t0.990\t0.002\t0.080\t0.002",
    "3. Strong\t47.144\t47\t1.000\t0.993\t0.003\t0.057\t0.023",
  ].join("\n");
  assert.equal(scanInvarianceLadder(cleanWlsmv).length, 0);

  // Additional real-world calibration guardrails:
  // (a) Wu & Estabrook ordinal Configural -> Threshold -> Metric -> Scalar
  // (b) Comparison-only "vs." table directly below fit table
  // (c) Partial MI intermediate row referenced by Scalar Δdf
  // (d) Categorical WLSMV delta parameterization Scalar -> Strict (Δdf = 0)
  const cleanOrdinalAndPartial = [
    "Multi-group CFA used WLSMV estimation with delta parameterization for ordinal items.",
    "Model\tχ²\tdf\tCFI\tRMSEA\tSRMR\tΔCFI\tΔRMSEA",
    "Configural\t55.93\t4\t0.997\t0.062\t0.015\t–\t–",
    "Threshold\t68.67\t12\t0.997\t0.038\t0.015\t0.000\t−0.025",
    "Metric\t83.57\t15\t0.997\t0.037\t0.018\t−0.001\t−0.001",
    "Scalar\t129.22\t18\t0.995\t0.043\t0.018\t−0.002\t0.006",
    "Strict\t129.22\t18\t0.995\t0.043\t0.018\t0.000\t0.000",
    "Comparison\tΔχ²\tΔdf\tp\tΔCFI\tΔRMSEA",
    "Threshold vs. Configural\t20.73\t8\t0.01\t0.000\t−0.024",
    "Metric vs. Threshold\t3.51\t3\t0.32\t0.000\t−0.001",
    "",
    "Model\tdf\tχ²\tCFI\tRMSEA\tΔχ²\tΔdf",
    "Configural\t130\t301.76\t0.94\t0.029\t—\t—",
    "Metric\t143\t361.87\t0.91\t0.033\t49.50\t13",
    "Partial MI: scissors\t138\t310.96\t0.93\t0.029\t13.27\t8",
    "Scalar\t150\t1032.71\t0.72\t0.056\t462.21\t12",
  ].join("\n");
  assert.equal(scanInvarianceLadder(cleanOrdinalAndPartial).length, 0);
});

test("psych_ctt_error catches MDC95/SEM mismatch, SEM > SD, and Spearman-Brown error while passing clean CTT and Mean±SEM tables", () => {
  const badCtt = [
    "Measurement error was assessed via Standard Error of Measurement (SEM) and MDC95 = 1.96 × √2 × SEM.",
    "Subscale\tSD\tICC\tSEM\tMDC95",
    "Pain\t10.0\t0.75\t5.00\t22.50",
    "Function\t8.0\t0.80\t9.50\t26.33",
    "The split-half correlation was 0.72 and the Spearman-Brown coefficient was 0.65.",
  ].join("\n");
  const hits = scanCttErrorIdentities(badCtt);
  assert.ok(hits.some((h) => /MDC₉₅ contradicts SEM/i.test(h.label)));
  assert.ok(hits.some((h) => /SEM exceeds SD/i.test(h.label)));
  assert.ok(hits.some((h) => /Spearman–Brown/i.test(h.label)));

  // Negative controls: valid SEM/MDC95 (PMC11657515), valid MDC90, Mean±SEM (not measurement error), MDC%
  const cleanCtt = [
    "Standard Error of Measurement (SEM) and MDC95 = 1.96 × √2 × SEM were computed.",
    "Subscale\tSD\tICC\tSEM\tMDC95\tMDC%",
    "Function\t23.60\t0.695\t13.03\t36.11\t58.3",
    "The split-half correlation was 0.70 and the Spearman-Brown coefficient was 0.824.",
    "For unequal-length halves, split-half correlation was 0.70 and Spearman-Brown was 0.800.",
  ].join("\n");
  assert.equal(scanCttErrorIdentities(cleanCtt).length, 0);

  const meanSemOnly = [
    "Table 1. Group means and standard error of the mean.",
    "Group\tMean\tSD\tSEM",
    "Control\t12.4\t3.2\t0.45",
  ].join("\n");
  assert.equal(scanCttErrorIdentities(meanSemOnly).length, 0);
});

test("psychometrics module has zero external dependencies and runs cleanly via scanPsychometrics", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "src/lib/forensics/psychometrics.ts"),
    "utf8",
  );
  const imports = [...src.matchAll(/^\s*import\s+.*?from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.ok(imports.every((imp) => imp.startsWith("./") || imp.startsWith("../")));
  assert.deepEqual(scanPsychometrics(""), []);
});
