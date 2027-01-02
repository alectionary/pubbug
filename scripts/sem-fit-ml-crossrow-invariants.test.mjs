import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { scanSemFitIndices } = tsReq("../src/lib/forensics/sem-fit.ts");

test("scanSemFit detects same-dataset ML df and BIC outliers in raw PDF-kerned CFA tables", () => {
  // Real-world PDF-extracted layout (with split χ\n2 header and decimal kerning "0 .952", "0 .05 0")
  // modeled on Bedford (2020, DOI 10.12794/metadc1707346) Table 4.
  const bedfordPdfText = [
    "Table 4",
    "Confirmatory Factor Analysis Model Fit Statistics",
    "Models χ",
    "2",
    "df p CFI TLI RMSEA 90% CI LL 90% CI UL SRMR AIC BIC",
    "SONA",
    "DSM-5 496.763 164 <0.001 0.898 0.882 0.089 0.080 0.098 0 .051 14544.169 14777.892",
    "Dysphoria 508.378 164 <0.001 0.895 0.878 0.091 0.082 0.100 0 .05 0 14555.784 14789.507",
    "Dysphoric Arousal 450.485 160 <0.001 0 .911 0.895 0.084 0.075 0.094 0 .048 14505.891 14753.780",
    "Anhedonia 353.499 155 <0.001 0 .939 0 .926 0 .071 0.061 0.081 0 .042 14418.905 14684.500",
    "Ex Behavior 405.252 155 <0.001 0 .924 0 .906 0.080 0.070 0.089 0 .046 14470.658 14736.253",
    "Hybrid 307.286 149 <0.001 0 .952 0 .938 0 .065 0.054 0.075 0 .038 14384.692 14671.535",
    "MTURK",
    "DSM-5 534.642 164 <0.001 0 .927 0 .915 0.085 0.077 0.093 0 .04 0 16581.993 16829.872",
    "Dysphoria 512.472 164 <0.001 0 .931 0 .92 0 0.082 0.074 0.090 0 .038 16559.823 16807.702",
    "Dysphoric Arousal 478.266 160 <0.001 0 .937 0 .925 0 .079 0.071 0.088 0 .038 16533.617 16796.519",
    "Anhedonia 424.660 190 <0.001 0 .947 0 .935 0 .074 0.066 0.083 0 .035 16490.010 16771.691",
    "Ex Behavior 446.846 155 <0.001 0 .942 0 .929 0 .077 0.069 0.086 0 .037 16512.197 16555.997",
    "Hybrid 387.397 149 <0.001 0 .953 0 .94 0 0 .071 0.063 0.080 0 .033 16464.748 16768.963",
    "Note: CFA fit indices.",
  ].join("\n");

  const findings = scanSemFitIndices(bedfordPdfText).filter(
    (f) => f.detector === "sem_fit_algebra" && /same-dataset/i.test(f.label),
  );

  // SONA panel is 100% consistent (0 flags); MTURK panel has exactly 2 bugs:
  // 1) Anhedonia df=190 (true df=155), 2) Ex Behavior BIC=16555.997 (expected 16793.878)
  assert.equal(
    findings.length,
    2,
    `Expected exactly 2 cross-row invariant flags on Bedford Table 4, got ${JSON.stringify(findings)}`,
  );
  const dfHit = findings.find((f) => /df violates/i.test(f.label));
  const bicHit = findings.find((f) => /BIC violates/i.test(f.label));
  assert.ok(dfHit, "Expected df invariant hit on MTURK Anhedonia");
  assert.ok(dfHit.reported.includes("Anhedonia") && dfHit.computed.includes("155"));
  assert.ok(bicHit, "Expected BIC invariant hit on MTURK Ex Behavior");
  assert.ok(bicHit.reported.includes("Ex Behavior") && bicHit.computed.includes("16793.878"));
  assert.ok(!findings.some((f) => f.reported.includes("14544.169")), "Clean SONA panel must produce 0 flags");
});

test("scanSemFit detects same-dataset ML invariants in pipe-delimited tables without false-flagging MLR or clean tables", () => {
  const pipeTable = [
    "Table 2. CFA Fit Comparison (N = 316)",
    "Model | chi2 | df | CFI | RMSEA | AIC | BIC",
    "DSM-5 | 534.642 | 164 | 0.927 | 0.085 | 16581.993 | 16829.872",
    "Dysphoria | 512.472 | 164 | 0.931 | 0.082 | 16559.823 | 16807.702",
    "Dysphoric Arousal | 478.266 | 160 | 0.937 | 0.079 | 16533.617 | 16796.519",
    "Anhedonia | 424.660 | 190 | 0.947 | 0.074 | 16490.010 | 16771.691",
    "Ex Behavior | 446.846 | 155 | 0.942 | 0.077 | 16512.197 | 16555.997",
    "Hybrid | 387.397 | 149 | 0.953 | 0.071 | 16464.748 | 16768.963",
  ].join("\n");

  const pipeHits = scanSemFitIndices(pipeTable).filter(
    (f) => f.detector === "sem_fit_algebra" && /same-dataset/i.test(f.label),
  );
  assert.equal(pipeHits.length, 2, `Expected 2 pipe-table hits, got ${JSON.stringify(pipeHits)}`);

  // Robust MLR table with varying scaling factors c_i across models must produce 0 false positives
  const mlrTable = [
    "Table 3. Robust MLR CFA Comparison (N = 400)",
    "Model\tχ²\tdf\tCFI\tRMSEA\tAIC\tBIC",
    "M1\t420.10\t164\t0.910\t0.062\t18120.50\t18384.00",
    "M2\t395.40\t160\t0.922\t0.059\t18088.10\t18367.57",
    "M3\t341.20\t155\t0.935\t0.054\t18020.40\t18319.83",
    "M4\t308.90\t149\t0.948\t0.051\t17998.90\t18322.28",
  ].join("\n");
  const mlrHits = scanSemFitIndices(mlrTable).filter(
    (f) => f.detector === "sem_fit_algebra" && /same-dataset/i.test(f.label),
  );
  assert.equal(mlrHits.length, 0, `MLR varying-scaling table must produce 0 FPs, got ${JSON.stringify(mlrHits)}`);
});
