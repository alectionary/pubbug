import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { scanSemFitIndices } = tsReq("../src/lib/forensics/sem-fit.ts");

test("scanSemFit detects Adjusted BIC (SABIC) copy-pasted from AIC and SABIC >= BIC while passing valid SABIC rows", () => {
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

  // Wrapped 2-line LCA header ("# of\nParameters") with sparse 1-class row must not shift k into AIC
  const wrappedLcaTable = [
    "Table 3",
    "# of\tLMR-LRT p\tVLMR-LRT\tBLRT",
    "Classes\tLoglikelihood\tAIC\tBIC\tSABIC\tEntropy",
    "Parameters\tvalue\tp value\tp value",
    "1\t-28278.20\t13\t56582.39\t56663.03\t56621.73",
    "2\t-27285.04\t27\t54624.09\t54791.58\t54705.78\t< 0.001\t< 0.001\t< 0.001\t0.803",
    "3\t-26784.02\t41\t53650.05\t53904.38\t53774.10\t< 0.001\t< 0.001\t< 0.001\t0.873",
  ].join("\n");
  const wrappedFindings = scanSemFitIndices(wrappedLcaTable).filter(
    (f) => f.detector === "sem_fit_algebra",
  );
  assert.equal(
    wrappedFindings.length,
    0,
    `Wrapped 2-line LCA header must not false-flag SABIC >= BIC, got ${JSON.stringify(wrappedFindings)}`,
  );
});

test("scanSemFit detects BIC copy-pasted verbatim from AIC (including MH-RM +/- SE cells and omitted model header)", () => {
  const loiselleTable3 = [
    "Table 3. Model Fit Statistics",
    "AIC\tBIC\t-2LL\tParameters",
    "Positive Items",
    "Unidimensional\t41066.47\t41370.14\t40956.47\t55",
    "Correlated\t40716.71\t41036.95\t40600.71\t58",
    "3 factors",
    "Full MAPS Scale",
    "Unidimensional\t96863.75\t97526.31\t96623.75\t120",
    "Correlated 5\t91511.55 +/-\t91511.55 +/-\t91251.55 +/-\t130",
    "factors\t19.31\t19.31\t19.31",
    "Correlated 6\t91467.91 +/-\t91467.91 +/-\t91197.91 +/-\t135",
    "factors\t20.39\t20.39\t20.39",
    "Two-tier bifactor\t91134.46\t91935.05\t90844.46\t145",
  ].join("\n");

  const hits = scanSemFitIndices(loiselleTable3).filter(
    (f) => f.detector === "sem_fit_algebra" && /BIC is identical to AIC/i.test(f.label),
  );
  assert.equal(hits.length, 2, `Expected 2 BIC===AIC hits on Loiselle Table 3, got ${JSON.stringify(hits)}`);
  assert.ok(hits.some((h) => h.reported.includes("91511.55")));
  assert.ok(hits.some((h) => h.reported.includes("91467.91")));

  // Clean AIC/BIC table must produce 0 hits
  const cleanTable = [
    "Model\tAIC\tBIC\tParameters",
    "M1\t1200.40\t1250.80\t12",
    "M2\t1180.10\t1240.60\t15",
    "M3\t1175.00\t1248.90\t18",
  ].join("\n");
  assert.equal(
    scanSemFitIndices(cleanTable).filter((f) => f.detector === "sem_fit_algebra").length,
    0,
  );
});
