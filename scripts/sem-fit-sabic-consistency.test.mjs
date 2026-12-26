import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { scanSemFitIndices } = tsReq("../src/lib/forensics/sem-fit.ts");

test("scanSemFit detects Adjusted BIC (SABIC) copy-pasted from AIC and SABIC >= BIC while passing valid SABIC rows", () => {
  // Brown (2024) Table 5 (p. 26): 4 rows have Adjusted BIC === AIC; Higher Order has valid SABIC
  const brownTable5 = [
    "Table 5",
    "Structural Models Fit Summary – GPCM Models",
    "Model\tAIC\tBIC\tAdjusted BIC",
    "Baseline\t19513.087\t19859.392\t19513.087",
    "Higher Order\t19470.185\t19830.343\t19582.663",
    "Bi-Factor\t19343.966\t19759.533\t19343.966",
    "Composite\t19469.832\t19829.99\t19469.832",
    "Structured Constructs 443\t20000.178\t20461.918\t20000.178",
  ].join("\n");

  const findings = scanSemFitIndices(brownTable5).filter(
    (f) => f.detector === "sem_fit_algebra",
  );
  assert.equal(
    findings.length,
    4,
    `Expected exactly 4 SABIC===AIC flags (excluding valid Higher Order row), got ${JSON.stringify(findings)}`,
  );
  assert.ok(
    findings.every((f) => /Adjusted BIC \(SABIC\) is identical to AIC/i.test(f.label)),
  );
  assert.ok(
    !findings.some((f) => f.reported.includes("Higher Order")),
    "Valid Higher Order SABIC row (19582.663 between 19470.185 and 19830.343) must not be flagged",
  );

  // Also catch impossible SABIC >= BIC
  const invertedTable = [
    "Model\tAIC\tBIC\tSABIC",
    "Model A\t1200.0\t1260.0\t1280.0",
    "Model B\t1180.0\t1240.0\t1205.0",
  ].join("\n");
  const invFindings = scanSemFitIndices(invertedTable).filter(
    (f) => f.detector === "sem_fit_algebra",
  );
  assert.equal(invFindings.length, 1);
  assert.match(invFindings[0]?.label ?? "", /not smaller than BIC/i);
});
