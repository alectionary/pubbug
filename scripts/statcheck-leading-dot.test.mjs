import assert from "node:assert/strict";
import test from "node:test";
import { runStatCheckSummary } from "../src/lib/forensics/statcheck.ts";

test("statcheck matches APA leading-dot decimals for t, F, chi2, z, and non-APA formats", () => {
  // Sanguras (2017) p. 26: consistent leading-dot negative t-statistic
  const consistentT = runStatCheckSummary("t (1035) = -.99, p = .32");
  assert.equal(consistentT.checked, 1);
  assert.equal(consistentT.consistent, 1);
  assert.equal(consistentT.findings.length, 0);

  // Leading-dot negative t-statistic with CRITICAL decision error
  const errorT = runStatCheckSummary("t(1035) = -.99, p = .01");
  assert.equal(errorT.checked, 1);
  assert.equal(errorT.consistent, 0);
  assert.equal(errorT.findings.length, 1);
  assert.equal(errorT.findings[0]?.severity, "CRITICAL");
  assert.equal(errorT.findings[0]?.statistic, -0.99);

  // Leading-dot positive F-statistic (consistent and error)
  const consistentF = runStatCheckSummary("F(1, 50) = .32, p = .57");
  assert.equal(consistentF.checked, 1);
  assert.equal(consistentF.consistent, 1);

  const errorF = runStatCheckSummary("F(1, 50) = .32, p = .01");
  assert.equal(errorF.checked, 1);
  assert.equal(errorF.findings.length, 1);
  assert.equal(errorF.findings[0]?.severity, "CRITICAL");

  // Leading-dot chi-square statistic (consistent and error)
  const consistentChi = runStatCheckSummary("χ²(2) = .40, p = .82");
  assert.equal(consistentChi.checked, 1);
  assert.equal(consistentChi.consistent, 1);

  const errorChi = runStatCheckSummary("χ²(2) = .40, p = .01");
  assert.equal(errorChi.checked, 1);
  assert.equal(errorChi.findings.length, 1);
  assert.equal(errorChi.findings[0]?.severity, "CRITICAL");

  // Leading-dot signed z-statistic (consistent and error)
  const consistentZ = runStatCheckSummary("z = -.45, p = .65");
  assert.equal(consistentZ.checked, 1);
  assert.equal(consistentZ.consistent, 1);

  const errorZ = runStatCheckSummary("z = -.45, p = .01");
  assert.equal(errorZ.checked, 1);
  assert.equal(errorZ.findings.length, 1);
  assert.equal(errorZ.findings[0]?.severity, "CRITICAL");

  // Non-APA leading-dot t, F, chi-square
  const nonApaT = runStatCheckSummary("t = -.99, df = 1035, p = .01");
  assert.equal(nonApaT.checked, 1);
  assert.equal(nonApaT.findings.length, 1);

  const nonApaF = runStatCheckSummary("F = .32, df = 1, 50, p = .01");
  assert.equal(nonApaF.checked, 1);
  assert.equal(nonApaF.findings.length, 1);

  const nonApaChi = runStatCheckSummary("χ² = .40, df = 2, p = .01");
  assert.equal(nonApaChi.checked, 1);
  assert.equal(nonApaChi.findings.length, 1);
});

test("statcheck matches APA nested-parenthesis square-bracket df syntax (F[df1, df2], t[df], r[df], chi2[df])", () => {
  // Lee (2021) p. 58: CRITICAL decision error inside outer parentheses
  const critF = runStatCheckSummary("(R² = .007, F[1, 1189] = 0.851, p < .001)");
  assert.equal(critF.checked, 1);
  assert.equal(critF.findings.length, 1);
  assert.equal(critF.findings[0]?.severity, "CRITICAL");
  assert.equal(critF.findings[0]?.isDecisionError, true);

  // Lee (2021) p. 55 & p. 62: HIGH p-value errors + consistent square-bracket F
  const highF = runStatCheckSummary(
    "(R² = .016, F[5, 1185] = 3.76, p < .001). (R² = .006, F[1, 1189] = 6.955, p < .001). (R² = .0007, F[1, 1189] = .851, p = .357).",
  );
  assert.equal(highF.checked, 3);
  assert.equal(highF.consistent, 1);
  assert.equal(highF.findings.length, 2);
  assert.ok(highF.findings.every((f) => f.severity === "HIGH"));

  // Square-bracket t, r, chi2
  const bracketT = runStatCheckSummary("(t[48] = 0.50, p < .01)");
  assert.equal(bracketT.checked, 1);
  assert.equal(bracketT.findings.length, 1);
  assert.equal(bracketT.findings[0]?.severity, "CRITICAL");

  const bracketR = runStatCheckSummary("(r[50] = .05, p < .01)");
  assert.equal(bracketR.checked, 1);
  assert.equal(bracketR.findings.length, 1);

  const bracketChi = runStatCheckSummary("(χ²[2] = 0.40, p < .01)");
  assert.equal(bracketChi.checked, 1);
  assert.equal(bracketChi.findings.length, 1);
});
