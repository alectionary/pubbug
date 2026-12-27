import assert from "node:assert/strict";
import test from "node:test";
import { runLogicChecks } from "../src/lib/forensics/logic-checks.ts";

test("threshold_contradiction flags 100x p-value percent typos (p < 0.05%, p <= 0.01%) and aggregates repeats", () => {
  const bischofCaptions = [
    "Figure 3.16: Correlation between winter SIC and spring MLD anomalies (1989-2018). The black stippled area shows correlations significant at p<0.05% level.",
    "Figure 3.17: Regression between winter SIC and spring MLD anomalies (1989-2018). The black stippled area shows correlations significant at p<0.05% level.",
    "Figure 3.18: Decadal correlations. The black stippled area shows correlations significant at p<0.05% level.",
  ].join("\n\n");

  const findings = runLogicChecks(bischofCaptions).filter(
    (f) => f.detector === "threshold_contradiction" && f.id.startsWith("logic-p-pct-"),
  );
  assert.equal(findings.length, 1, `Expected 1 aggregated finding, got ${JSON.stringify(findings)}`);
  assert.match(findings[0].reported, /3 occurrences/);
  assert.match(findings[0].explanation, /0\.0005/);

  const p001 = "Linear regression slopes bolded where statistically significant at p ≤ 0.01% threshold.";
  const findings001 = runLogicChecks(p001).filter(
    (f) => f.detector === "threshold_contradiction" && f.id.startsWith("logic-p-pct-"),
  );
  assert.equal(findings001.length, 1, "Expected p <= 0.01% in significance context to be flagged");
  assert.match(findings001[0].explanation, /0\.0001/);
  assert.match(findings001[0].expected, /0\.01% or 1%/);
  assert.doesNotMatch(findings001[0].expected, /p </);
});

test("threshold_contradiction ignores valid p-values, 5%/1% levels, and non-statistical P < 0.05% chemistry contexts", () => {
  const cleanTexts = [
    "Correlations significant at p < 0.05 (5% level) are stippled.",
    "Regression slopes are highlighted at p < 5% and p ≤ 1% significance levels.",
    "Steel alloy impurity specification requires phosphorus concentration P < 0.05% wt% after annealing.",
    "The prevalence p = 0.05% was observed in the screening cohort.",
    "Sensor drift dp < 0.05% remained within calibration tolerances at the 95% confidence level.",
  ];

  for (const sample of cleanTexts) {
    const findings = runLogicChecks(sample).filter(
      (f) => f.detector === "threshold_contradiction" && f.id.startsWith("logic-p-pct-"),
    );
    assert.equal(
      findings.length,
      0,
      `Clean text must not flag p-value percent typo: "${sample}" -> ${JSON.stringify(findings)}`,
    );
  }
});
