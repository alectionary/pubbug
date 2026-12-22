import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeHedgesJ,
  computeHedgesJApprox,
  computeHedgesG,
  computeCohenDFromIndepT,
  computeCohenDzFromPairedT,
  computeRFromT,
  computeCohenF2FromR2,
  computeLocalF2,
  computeEta2FromSS,
  scanEffectDHedgesG,
  scanEffectTToDR,
  scanEffectF2R2,
  scanAnovaEffectOrder,
  scanPsychometricsWave14Effects,
} = tsReq("../src/lib/forensics/psychometrics-wave14-effects.ts");
const { scanRegressionTables } = tsReq("../src/lib/forensics/stat-table.ts");
const { scanAnovaEta, scanRegressionCi, scanSymmetricCiMidpoint } = tsReq(
  "../src/lib/forensics/advanced.ts",
);
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure Wave 14 math helpers satisfy Cohen (1988), Hedges (1981), and Lakens (2013) identities", () => {
  const j20 = computeHedgesJ(20);
  const j20Approx = computeHedgesJApprox(20);
  assert.ok(Math.abs(j20 - 0.961944) < 1e-4);
  assert.ok(Math.abs(j20Approx - 0.962025) < 1e-4);
  assert.ok(j20 > 0 && j20 < 1);
  assert.ok(Number.isNaN(computeHedgesJ(1)));

  const g20 = computeHedgesG(0.8, 20);
  assert.ok(Math.abs(g20 - 0.769555) < 1e-4);

  const dInd = computeCohenDFromIndepT(2.5, 30, 30);
  assert.ok(Math.abs(dInd - 0.645497) < 1e-4);
  assert.ok(Number.isNaN(computeCohenDFromIndepT(2.5, 0, 30)));

  const dz = computeCohenDzFromPairedT(3.0, 24);
  assert.ok(Math.abs(dz - 0.6) < 1e-6);

  const r = computeRFromT(2.45, 48);
  assert.ok(Math.abs(r - 0.33336) < 1e-4);

  const f2 = computeCohenF2FromR2(0.25);
  assert.ok(Math.abs(f2 - 1 / 3) < 1e-6);
  assert.ok(Number.isNaN(computeCohenF2FromR2(1.0)));

  const localF2 = computeLocalF2(0.4, 0.25);
  assert.ok(Math.abs(localF2 - 0.25) < 1e-6);
  assert.ok(Number.isNaN(computeLocalF2(0.2, 0.3)));

  const eta2 = computeEta2FromSS(50, 200);
  assert.ok(Math.abs(eta2 - 0.25) < 1e-6);
  assert.ok(Number.isNaN(computeEta2FromSS(50, 0)));
});

test("psych_effect_d_hedges_g: flags |g| > |d|, opposite sign, J(df) mismatch, out-of-CI estimate, inverted CI, and off-center Wald CI (positive)", () => {
  const badTable = [
    "Table 2. Treatment effect sizes (independent groups)",
    "Outcome\tdf\tCohen's d\tHedges' g\tHedges' g 95% CI",
    "Symptom A\t20\t0.50\t0.65\t[0.10, 1.20]",
    "Symptom B\t20\t0.60\t-0.58\t[-1.10, -0.06]",
    "Symptom C\t10\t1.00\t0.70\t[0.20, 1.20]",
    "Symptom D\t50\t0.43\t0.42\t[-0.933, 0.227]",
    "Symptom E\t50\t0.50\t0.49\t[0.80, 0.20]",
  ].join("\n");
  const hits = scanEffectDHedgesG(badTable);
  assert.equal(hits.length, 5);
  assert.ok(hits.every((h) => h.detector === "psych_effect_d_hedges_g"));
  assert.ok(hits.some((h) => /Symptom A/.test(h.label) && /exceeds Cohen/.test(h.label)));
  assert.ok(hits.some((h) => /Symptom B/.test(h.label) && /Opposite signs/.test(h.label)));
  assert.ok(hits.some((h) => /Symptom C/.test(h.label) && /J\(df\)/.test(h.label)));
  assert.ok(hits.some((h) => /Symptom D/.test(h.label) && /outside its own CI/.test(h.label)));
  assert.ok(hits.some((h) => /Symptom E/.test(h.label) && /Inverted/.test(h.label)));

  const badProse = [
    "At end of class, Cohen's d = 0.72, 95% CI (0.84, 1.30).",
    "Using symmetric Wald 95% CI, Cohen's d = 0.65 (95% CI [0.10, 0.80]).",
  ].join("\n");
  const proseHits = scanEffectDHedgesG(badProse);
  assert.equal(proseHits.length, 2);
});

test("psych_effect_d_hedges_g: 0 FPs on valid Hedges g, asymmetric non-central t CIs, and raw mean-difference CIs (negative)", () => {
  const cleanText = [
    "Table 1. Valid effect sizes with asymmetric non-central t 95% CIs",
    "Outcome\tdf\tCohen's d\tHedges' g\tHedges' g 95% CI",
    "Anxiety\t20\t0.80\t0.77\t[0.12, 1.54]",
    "Mood\t50\t-0.45\t-0.44\t[-0.98, 0.08]",
    "",
    "Table 2. Group means with raw mean-difference 95% CI next to Cohen's d",
    "Dimension\tXAI M (SD)\tControl M (SD)\tt\tp\tCohen's d\t95% CI",
    "Posture\t8.4 (0.76)\t7.1 (0.89)\t6.28\t< 0.001\t1.57\t[0.89, 1.71]",
    "Total\t31.7 (2.84)\t26.9 (3.21)\t6.32\t< 0.001\t1.58\t[3.28, 6.32]",
    "",
    "Non-central t interval: Cohen's d = 1.20 (95% CI [0.52, 2.04]).",
  ].join("\n");
  assert.equal(scanEffectDHedgesG(cleanText).length, 0);
});

test("psych_effect_t_to_d_r: flags dz != t/sqrt(df+1), indep d != t*sqrt(1/n1+1/n2), AM-GM violation, and r != t/sqrt(t^2+df) (positive)", () => {
  const badProse = [
    "Paired test showed improvement, t(24) = 3.00, p = .006, Cohen's dz = 1.15.",
    "With n1 = 30 and n2 = 30, independent t(58) = 2.50, p = .015, Cohen's d = 1.45.",
    "The bivariate test yielded t(48) = 2.45, p = .018, effect size r = 0.72.",
    "Correlation was r(48) = 0.65, t(48) = 2.10.",
  ].join("\n");
  const hits = scanEffectTToDR(badProse);
  assert.equal(hits.length, 4);
  assert.ok(hits.every((h) => h.detector === "psych_effect_t_to_d_r"));

  const badTable = [
    "Table 3. Independent-samples t-test results",
    "Outcome\tt\tdf\tCohen's d",
    "Memory\t4.00\t34\t0.40",
  ].join("\n");
  const tblHits = scanEffectTToDR(badTable);
  assert.equal(tblHits.length, 1);
  assert.ok(/2\|t\|\/√\(df \+ 2\)/.test(tblHits[0]?.label ?? ""));
});

test("psych_effect_t_to_d_r: 0 FPs on valid dz, valid indep d, valid t-to-r, and paired d_av/d_rm (negative)", () => {
  const cleanProse = [
    "Paired test showed improvement, t(24) = 3.00, p = .006, Cohen's dz = 0.60.",
    "Paired comparison gave t(24) = 3.00, p = .006, Cohen's d = 0.35 (using pooled pre-post SD, dav).",
    "With n1 = 30 and n2 = 30, independent t(58) = 2.50, p = .015, Cohen's d = 0.65.",
    "The bivariate test yielded t(48) = 2.45, p = .018, effect size r = 0.33.",
    "Correlation was r(48) = 0.33, t(48) = 2.42.",
    "Welch's t(41.2) = 2.50, p = .016, Cohen's d = 0.42.",
  ].join("\n");
  assert.equal(scanEffectTToDR(cleanProse).length, 0);
});

test("psych_effect_f2_r2: flags negative f², overall R² vs f² mismatch, and hierarchical ΔR²/(1-R²) mismatch (positive)", () => {
  const badText = [
    "The regression model explained R² = 0.25, Cohen's f² = 0.65.",
    "Effect size was Cohen's f² = -0.12.",
    "",
    "Table 4. Hierarchical regression summary",
    "Step\tR²\tΔR²\tf²",
    "Step 2\t0.40\t0.15\t0.55",
    "",
    "Table 5. Overall regression model effect sizes",
    "Model\tR²\tf²",
    "Model A\t0.20\t0.60",
  ].join("\n");
  const hits = scanEffectF2R2(badText);
  assert.equal(hits.length, 4);
  assert.ok(hits.every((h) => h.detector === "psych_effect_f2_r2"));
});

test("psych_effect_f2_r2: 0 FPs on valid overall/hierarchical f², PLS-SEM local f², EFA F2 loadings, and ΔR² prose (negative)", () => {
  const cleanText = [
    "The regression model explained R² = 0.25, Cohen's f² = 0.33.",
    "Adding depressive symptoms improved prediction, ΔR² = 0.148, Cohen's f² = 0.29 (full R² = 0.493).",
    "Benchmarks for Cohen's f² are small (0.02), medium (0.15), and large (0.35), with R² = 0.13.",
    "",
    "Table 1. Hierarchical regression summary",
    "Step\tR²\tΔR²\tf²",
    "Step 1\t0.25\t0.25\t0.33",
    "Step 2\t0.40\t0.15\t0.25",
    "",
    "Table 2. Factor structure of the scale (EFA)",
    "Item\tF1\tF2",
    "Item 1\t0.72\t-0.31",
    "Item 2\t0.65\t-0.22",
  ].join("\n");
  assert.equal(scanEffectF2R2(cleanText).length, 0);

  const plsText = [
    "We estimated the structural model in SmartPLS (PLS-SEM).",
    "Path\tβ\tR²\tf²",
    "X -> Y\t0.35\t0.36\t0.14",
  ].join("\n");
  assert.equal(scanEffectF2R2(plsText).length, 0);
});

test("psych_anova_effect_order: flags η²/ηp² > 1, η² > ηp², ω² > η²/ηp², SS mismatch, and orthogonal Ση² > 1 (positive)", () => {
  const badTable = [
    "Table 1. One-Way ANOVA results",
    "Source\tSS\tdf\tMS\tF\tp\tη²\tPartial η²\tOmega squared",
    "Factor A\t40.0\t2\t20.0\t5.00\t.010\t0.45\t0.35\t0.40",
    "Factor B\t20.0\t1\t20.0\t5.00\t.030\t0.10\t1.25\t0.08",
    "Error\t140.0\t35\t4.0\t\t\t\t\t",
    "Total\t200.0\t38\t\t\t\t\t\t",
  ].join("\n");
  const hits = scanAnovaEffectOrder(badTable);
  assert.ok(hits.length >= 4);
  assert.ok(hits.every((h) => h.detector === "psych_anova_effect_order"));
  assert.ok(hits.some((h) => /η² exceeds partial ηp²/.test(h.label)));
  assert.ok(hits.some((h) => /ω² exceeds partial ηp²/.test(h.label)));
  assert.ok(hits.some((h) => /outside \[0, 1\]/.test(h.label)));
  assert.ok(hits.some((h) => /contradicts SS_effect \/ SS_total/.test(h.label)));

  const badOrtho = [
    "Table 2. Orthogonal two-way ANOVA",
    "Source\tSS\tdf\tη²",
    "Factor A\t120.0\t2\t0.65",
    "Factor B\t60.0\t2\t0.45",
    "Error\t20.0\t20\t",
    "Total\t200.0\t24\t",
  ].join("\n");
  const orthoHits = scanAnovaEffectOrder(badOrtho);
  assert.ok(orthoHits.some((h) => /sums above 1\.0/.test(h.label)));

  const badProse = "ANOVA gave η² = 0.38, partial η² = 0.22; subgroup partial η² = 003.";
  assert.equal(scanAnovaEffectOrder(badProse).length, 2);
});

test("psych_anova_effect_order: 0 FPs on valid ANOVA, negative ω² when F < 1, multi-DV MANOVA, and repeated-measures contrasts (negative)", () => {
  const cleanText = [
    "Table 1. Valid two-way ANOVA",
    "Source\tSS\tdf\tMS\tF\tp\tη²\tPartial η²\tOmega squared",
    "Factor A\t40.0\t2\t20.0\t5.00\t.010\t0.200\t0.222\t0.157",
    "Factor B\t2.0\t1\t2.0\t0.50\t.484\t0.010\t0.014\t-0.010",
    "Error\t140.0\t35\t4.0\t\t\t\t\t",
    "Total\t200.0\t38\t\t\t\t\t\t",
    "",
    "Table 2. Repeated-measures ANOVA with polynomial contrasts (Greenhouse-Geisser)",
    "Source\tSS\tdf\tMS\tF\tp\tPartial η²",
    "Time\t14.93\t2\t7.47\t43.32\t<0.001\t0.357",
    "Linear contrast\t11.03\t1\t11.03\t47.48\t<0.001\t0.378",
    "Error (time)\t26.89\t156\t0.17\t\t\t",
    "",
    "Table 3. Tests of Between-Subjects Effects (MANOVA)",
    "Source\tDependent Variable\tType III Sum of Squares\tDf\tMean Square\tF\tSig.\tPartial Eta Squared",
    "Group\tLiteral\t16.783\t1\t16.783\t15.478\t.000\t.220",
    "\tInferential\t17.544\t1\t17.544\t12.522\t.001\t.185",
    "Error\tLiteral\t59.638\t55\t1.084\t\t\t",
    "\tInferential\t77.062\t55\t1.401\t\t\t",
  ].join("\n");
  assert.equal(scanAnovaEffectOrder(cleanText).length, 0);
});

test("Wave 14 mutation recall: 100% recall across all 4 new detectors (8/8 mutated clean fixtures)", () => {
  const mutations = [
    {
      detector: "psych_effect_d_hedges_g",
      clean: "Outcome\tdf\tCohen's d\tHedges' g\nScore\t20\t0.80\t0.77",
      mutated: "Outcome\tdf\tCohen's d\tHedges' g\nScore\t20\t0.80\t0.92",
    },
    {
      detector: "psych_effect_d_hedges_g",
      clean: "Results: Cohen's d = 0.72, 95% CI (0.44, 1.00).",
      mutated: "Results: Cohen's d = 0.72, 95% CI (0.84, 1.30).",
    },
    {
      detector: "psych_effect_t_to_d_r",
      clean: "Paired test: t(24) = 3.00, p = .006, Cohen's dz = 0.60.",
      mutated: "Paired test: t(24) = 3.00, p = .006, Cohen's dz = 0.95.",
    },
    {
      detector: "psych_effect_t_to_d_r",
      clean: "Bivariate test: t(48) = 2.45, p = .018, effect size r = 0.33.",
      mutated: "Bivariate test: t(48) = 2.45, p = .018, effect size r = 0.61.",
    },
    {
      detector: "psych_effect_f2_r2",
      clean: "Multiple regression: R² = 0.25, Cohen's f² = 0.33.",
      mutated: "Multiple regression: R² = 0.25, Cohen's f² = 0.58.",
    },
    {
      detector: "psych_effect_f2_r2",
      clean: "Step\tR²\tΔR²\tf²\nStep 2\t0.40\t0.15\t0.25",
      mutated: "Step\tR²\tΔR²\tf²\nStep 2\t0.40\t0.15\t0.52",
    },
    {
      detector: "psych_anova_effect_order",
      clean: "Source\tSS\tdf\tη²\tPartial η²\tOmega squared\nGroup\t40\t2\t0.20\t0.22\t0.16\nError\t140\t35\t\t\t\nTotal\t200\t38\t\t\t",
      mutated: "Source\tSS\tdf\tη²\tPartial η²\tOmega squared\nGroup\t40\t2\t0.20\t0.22\t0.35\nError\t140\t35\t\t\t\nTotal\t200\t38\t\t\t",
    },
    {
      detector: "psych_anova_effect_order",
      clean: "Source\tSS\tdf\tPartial η²\nGroup\t40\t2\t0.222\nError\t140\t35\t",
      mutated: "Source\tSS\tdf\tPartial η²\nGroup\t40\t2\t0.480\nError\t140\t35\t",
    },
  ];

  let caught = 0;
  for (const m of mutations) {
    assert.equal(scanPsychometricsWave14Effects(m.clean).length, 0, `Clean fixture failed for ${m.detector}`);
    const hits = scanPsychometricsWave14Effects(m.mutated);
    if (hits.some((h) => h.detector === m.detector)) caught++;
  }
  assert.equal(caught, mutations.length);
});

test("Disjoint FP fixes (stat-table.ts & advanced.ts): eliminate systematic FPs with 0 TP loss", () => {
  const cleanRegTables = [
    "Table 1. Rowspan continuation rows with leading tab",
    "Outcome variable\tPredictor variable\tR 2\tF\tB\tt\tLLCI\tULCI",
    "Self-handicapping\t\t0.06\t6.86 ***\t\t\t\t",
    "\tSex\t\t\t0.53\t0.65\t−1.09\t2.16",
    "\tGrade\t\t\t0.34\t0.64\t−0.71\t1.39",
    "",
    "Table 2. Unsigned |t| SmartPLS/SPSS table",
    "Variable\tβ\tt\tβ\tt",
    "Age\t−0.17\t1.94\t−0.19\t2.22*",
    "Support\t−0.13\t2.58*\t−0.15\t2.94**",
    "",
    "Table 3. No-star table with explicit p column + side-by-side linear & logistic models (N = 100)",
    "Predictor\tB\tSE\tβ\tt\tp\tB\tOR\t95% CI\tp",
    "Marital Status\t2.903\t0.915\t0.380\t3.174\t0.002\t1.360\t3.896\t0.915–16.584\t0.066",
    "Anaesthesia\t0.425\t0.618\t0.062\t0.687\t0.494\t0.128\t1.136\t0.433–2.983\t0.796",
    "",
    "Table 4. Multi-panel logistic + non-OR interaction table",
    "Term\tCoefficient\tSE\tOR\tP-value",
    "Age\t0.077\t0.003\t1.08\t< 0.001",
    "Autoimmune\t1.652\t0.195\t5.22\t< 0.001",
    "Panel C: Disease × Sex Interaction Tests\t\t\t\t",
    "Interaction\tCoefficient\tSE\tP-value\tSignificant?",
    "RA × Male\t−0.047\t0.109\t0.67\tNo",
    "SLE × Male\t0.124\t0.181\t0.49\tNo",
    "",
    "Table 5. Regression table followed by sub-header mediation block",
    "DV\tIV\tUnstd. Est\tSE\tB\tT\tP\tR 2\tLLCI\tULCI",
    "DEP\tLAC\t−0.229\t0.084\t−0.288\t−2.713\t0.007\t0.017\t−0.395\t−0.063",
    "Effect\tEffect\tSE\tT\tP\tLLCI\tULCI",
    "Total effect\t−0.177\t0.076\t−2.326\t0.020\t−0.327\t−0.027",
  ].join("\n");
  assert.equal(scanRegressionTables(cleanRegTables).findings.length, 0);

  const realRegTps = [
    "Table 1. Real sign mismatch & logistic OR typo",
    "Predictor\tβ\tt\tp",
    "Var1\t−0.204\t−4.481\t<0.001",
    "Var2\t−0.068\t1.785\t0.075",
    "",
    "Factor\tB\tSE\tWald\tp\tOR",
    "Never\t−0.146\t0.057\t6.605\t0.010\t0.864",
    "1-3 days\t0.010\t0.069\t0.019\t0.889\t1.101",
  ].join("\n");
  const realHits = scanRegressionTables(realRegTps).findings;
  assert.ok(realHits.some((f) => f.detector === "regression_table"));
  assert.ok(realHits.some((f) => f.detector === "logistic_table"));

  const cleanAdv = [
    "MANOVA confirmed overall differences (Pillai's Trace = 0.922, F(8, 9460) = 1,010.37, p < 0.001, partial η² = 0.461).",
    "Welch ANOVA was used, F(4, 72.35) = 4.63, p = .002, partial η² = .062.",
    "Meta-analysis gave OR = 1.40, 95% CI 1.20–1.65, Log Odds Ratio = 0.34, 95% CI 0.18–0.50.",
    "On the log OR scale: log OR = 0.82, 95% CI: 0.37 to 1.26.",
    "The calculated average standardized mean difference, using the random-effects model, was RR = 0.3764 (95% CI: 0.0262 to 0.7267).",
    "NCT showed ΔS = 1.162, 95% CI [0.634, 1.690], and no difference in network structure (M = 0.278, 95% CI [0.176, 0.313], p = 0.119).",
  ].join("\n");
  assert.equal(scanAnovaEta(cleanAdv).length, 0);
  assert.equal(scanRegressionCi(cleanAdv).length, 0);
  assert.equal(scanSymmetricCiMidpoint(cleanAdv).length, 0);

  assert.ok(scanAnovaEta("Repeated-measures ANOVA gave F(2, 34) = 0.833, p = 0.444, partial η² = 0.23.").length > 0);
  assert.ok(scanRegressionCi("Risk increased (AOR = 4.74, 95% CI: 1.03, 6.67).").length > 0);
  assert.ok(scanSymmetricCiMidpoint("Knowledge score showed mean difference = 1.16, 95% CI: (0.72, 1.41).").length > 0);
});

test("runDeterministicAudit wires scanPsychometricsWave14Effects cleanly with zero detector errors", async () => {
  const sample = "End of class showed Cohen's d = 0.72, 95% CI (0.84, 1.30).";
  const report = await runDeterministicAudit(sample);
  assert.deepEqual(report.coverage.detectorErrors, []);
  assert.ok(report.advancedChecks.some((f) => f.detector === "psych_effect_d_hedges_g"));
});

test("psychometrics-wave14-effects: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve("src/lib/forensics/psychometrics-wave14-effects.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+[^;]+from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.ok(
    imports.every((spec) => spec?.startsWith("./") || spec?.startsWith("../")),
    `Unexpected non-local imports: ${imports.join(", ")}`,
  );
  assert.equal(
    /^\s*\/\/|\/\*[\s\S]*?\*\//m.test(src),
    false,
    "Inline code comments should not be present",
  );
  assert.equal(scanPsychometricsWave14Effects("").length, 0);
});
