import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeRsaSurfaceParams,
  computeRescaledRwPct,
  computeHunterSchmidtCv80,
  computeRwgSingle,
  computeRwgMultiItem,
  computeRwgSpearmanBrown,
  computeProportionMediated,
  computeSelectionRatio,
  computeAdverseImpactRatio,
  scanOrgRsaPolynomial,
  scanOrgRelativeWeights,
  scanOrgHunterSchmidtVg,
  scanOrgRwgAgreementBounds,
  scanOrgMediationVafIndirect,
  scanOrgSelectionAdverseImpact,
  scanFieldOrgPsych,
} = tsReq("../src/lib/forensics/field-org-psych.ts");
const { scanRegressionTables } = tsReq("../src/lib/forensics/stat-table.ts");
const { scanRegressionCi, scanSymmetricCiMidpoint } = tsReq("../src/lib/forensics/advanced.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure Organizational Psychology math helpers satisfy Edwards, Tonidandel-LeBreton, Hunter-Schmidt, Bliese, and HR identities", () => {
  const rsa = computeRsaSurfaceParams(0.4, 0.25, -0.1, 0.3, -0.05);
  assert.ok(Math.abs(rsa.a1 - 0.65) < 1e-9);
  assert.ok(Math.abs(rsa.a2 - 0.15) < 1e-9);
  assert.ok(Math.abs(rsa.a3 - 0.15) < 1e-9);
  assert.ok(Math.abs(rsa.a4 - -0.45) < 1e-9);
  assert.ok(Math.abs(rsa.a5 - -0.05) < 1e-9);

  assert.ok(Math.abs(computeRescaledRwPct(0.12, 0.4) - 30) < 1e-9);
  assert.ok(Number.isNaN(computeRescaledRwPct(0.12, 0)));

  const [cvLo, cvHi] = computeHunterSchmidtCv80(0.35, 0.1);
  assert.ok(Math.abs(cvLo - 0.221845) < 1e-5);
  assert.ok(Math.abs(cvHi - 0.478155) < 1e-5);

  assert.ok(Math.abs(computeRwgSingle(0.6, 2.0) - 0.7) < 1e-9);
  assert.ok(Math.abs(computeRwgMultiItem(4, 0.6, 2.0) - (4 * 0.7) / (4 * 0.7 + 0.3)) < 1e-9);
  assert.ok(Math.abs(computeRwgSpearmanBrown(4, 0.7) - 2.8 / 3.1) < 1e-9);

  assert.ok(Math.abs(computeProportionMediated(0.15, 0.6) - 0.25) < 1e-9);
  assert.ok(Math.abs(computeSelectionRatio(45, 150) - 0.3) < 1e-9);
  assert.ok(Math.abs(computeAdverseImpactRatio(0.24, 0.4) - 0.6) < 1e-9);
});

test("org_rsa_polynomial: catches a1-a5 mismatches, t != a/SE, and out-of-CI RSA parameters (positive)", () => {
  const badRsa = [
    "Table 3. Polynomial regression and response surface analysis predicting job satisfaction",
    "Parameter\tModel 1\tSE\tt\t95% CI",
    "b1 (X)\t0.29\t0.18\t1.61\t[-0.06, 0.64]",
    "b2 (Y)\t1.04\t0.13\t8.00\t[0.79, 1.29]",
    "b3 (X²)\t-0.08\t0.29\t-0.28\t[-0.65, 0.49]",
    "b4 (XY)\t-0.93\t0.39\t-2.38\t[-1.69, -0.17]",
    "b5 (Y²)\t0.02\t0.26\t0.08\t[-0.49, 0.53]",
    "a1\t1.60\t0.20\t8.00\t[1.21, 1.99]",
    "a2\t-0.99\t0.39\t-2.54\t[-1.75, -0.23]",
    "a3\t-1.02\t0.24\t-1.10\t[-1.49, -0.55]",
    "a4\t0.87\t0.53\t1.64\t[0.95, 1.90]",
    "a5\t0.10\t0.30\t0.33\t[-0.49, 0.69]",
  ].join("\n");
  const hits = scanOrgRsaPolynomial(badRsa);
  assert.ok(hits.length >= 5);
  assert.ok(hits.every((h) => h.detector === "org_rsa_polynomial"));
  assert.ok(hits.some((h) => /\ba1\b/.test(h.label)));
  assert.ok(hits.some((h) => /\ba3\b/.test(h.label) && /contradicts polynomial/.test(h.label)));
  assert.ok(hits.some((h) => /\ba3\b/.test(h.label) && /t-statistic/.test(h.label)));
  assert.ok(hits.some((h) => /\ba4\b/.test(h.label) && /outside its own 95% CI/.test(h.label)));
  assert.ok(hits.some((h) => /\ba5\b/.test(h.label)));
});

test("org_rsa_polynomial: 0 FPs on valid RSA tables, non-standard b4=Y²/b5=XY numbering, and robust SE / CI columns (negative)", () => {
  const cleanRsa = [
    "Table 2. Response surface analysis results (Edwards 2002)",
    "Parameter\tEstimate\trobust SE\t95%CI (lower)\t95%CI (upper)",
    "b1 ~ resilience\t-1.028\t0.250\t-1.518\t-0.538",
    "b2 ~ social support\t-1.593\t0.258\t-2.099\t-1.087",
    "b3 ~ resilience 2\t-0.574\t0.201\t-0.968\t-0.180",
    "b4 ~ social support 2\t-0.281\t0.243\t-0.757\t0.195",
    "b5 ~ resilience * social support\t0.265\t0.262\t-0.249\t0.779",
    "a1\t-2.621\t0.286\t-3.182\t-2.060",
    "a2\t-0.590\t0.272\t-1.123\t-0.057",
    "a3\t0.565\t0.423\t-0.264\t1.394",
    "a4\t-1.120\t0.457\t-2.016\t-0.224",
    "a5\t-0.293\t0.355\t-0.989\t0.403",
  ].join("\n");
  assert.equal(scanOrgRsaPolynomial(cleanRsa).length, 0);
});

test("org_relative_weights: catches ΣRW != R², Σ%RW > 100%, %RW != 100*RW/R², negative RW, bad subtotal, and out-of-CI RW (positive)", () => {
  const badRwa = [
    "Table 4. Relative weight analysis predicting job performance (R² = 0.25)",
    "Predictor\tRaw RW\t95% CI\tRescaled %RW",
    "Autonomy\t0.12\t[0.05, 0.19]\t48.0",
    "Support\t0.18\t[0.22, 0.30]\t40.0",
    "Workload\t-0.04\t[-0.08, 0.00]\t25.0",
    "Totals\t0.35\t\t113.0",
  ].join("\n");
  const hits = scanOrgRelativeWeights(badRwa);
  assert.ok(hits.length >= 4);
  assert.ok(hits.every((h) => h.detector === "org_relative_weights"));
  assert.ok(hits.some((h) => /Negative relative weight/.test(h.label)));
  assert.ok(hits.some((h) => /outside its own 95% CI/.test(h.label)));
  assert.ok(hits.some((h) => /not sum to 100%/.test(h.label)));
  assert.ok(hits.some((h) => /subtotal contradicts/.test(h.label)));
});

test("org_relative_weights: 0 FPs on valid multi-panel RWA, Adjusted R-squared bottom rows, and citation rows (negative)", () => {
  const cleanRwa = [
    "Table 5. Relative weight analysis across outcomes (Tonidandel & LeBreton)",
    "Predictor\tRW\t95% CI\tRS-RW (%)",
    "DV: Burnout",
    "Autonomy\t0.07\t[0.04, 0.10]\t15.56",
    "Workload\t0.13\t[0.09, 0.18]\t28.89",
    "Support\t0.25\t[0.18, 0.32]\t55.55",
    "R²\t0.45\t\t",
    "Adjusted R-squared\t0.43\t\t",
    "DV: Job satisfaction",
    "Autonomy\t0.10\t[0.05, 0.16]\t40.00",
    "Workload\t0.05\t[0.02, 0.09]\t20.00",
    "Support\t0.10\t[0.05, 0.16]\t40.00",
    "R²\t0.25\t\t",
  ].join("\n");
  assert.equal(scanOrgRelativeWeights(cleanRwa).length, 0);
});

test("org_hunter_schmidt_vg: catches disattenuation shrinkage, sign flip, bad 80% CV, out-of-CI ρ̂, negative SD_ρ, and SD_ρ > 0 at %Var >= 100% (positive)", () => {
  const badHs = [
    "Table 2. Hunter and Schmidt psychometric meta-analysis (validity generalization)",
    "Relationship\tk\tN\tr̄\tSD_r\tρ̂\tSD_ρ\t80% CV\t95% CI\t%Var",
    "Shrinkage\t15\t4200\t0.32\t0.10\t0.21\t0.08\t[0.11, 0.31]\t[0.15, 0.27]\t42.0",
    "SignFlip\t12\t3100\t0.25\t0.09\t-0.31\t0.05\t[-0.37, -0.25]\t[-0.38, -0.24]\t55.0",
    "BadCV\t20\t5000\t0.28\t0.11\t0.35\t0.10\t[0.05, 0.65]\t[0.29, 0.41]\t30.0",
    "OutCI\t14\t3800\t0.03\t0.02\t0.09\t0.02\t[0.01, 0.07]\t[0.02, 0.06]\t85.0",
    "ZeroVar\t11\t2200\t0.20\t0.05\t0.24\t0.08\t[0.14, 0.34]\t[0.18, 0.30]\t104.5",
    "NegSD\t10\t1900\t0.18\t0.06\t0.22\t-0.05\t[0.16, 0.28]\t[0.17, 0.27]\t-5.0",
  ].join("\n");
  const hits = scanOrgHunterSchmidtVg(badHs);
  assert.ok(hits.length >= 6);
  assert.ok(hits.every((h) => h.detector === "org_hunter_schmidt_vg"));
  assert.ok(hits.some((h) => /Shrinkage/.test(h.label) && /smaller than observed/.test(h.label)));
  assert.ok(hits.some((h) => /SignFlip/.test(h.label) && /opposite sign/.test(h.label)));
  assert.ok(hits.some((h) => /BadCV/.test(h.label) && /80% CV contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /OutCI/.test(h.label) && /outside its own 95% CI/.test(h.label)));
  assert.ok(hits.some((h) => /ZeroVar/.test(h.label) && /Non-zero SD_ρ/.test(h.label)));
  assert.ok(hits.some((h) => /NegSD/.test(h.label) && /negative SD_ρ/.test(h.label)));
});

test("org_hunter_schmidt_vg: 0 FPs on valid H&S VG, Fisher-z intervals, magnitude-ordered negative CIs, and moderator Cor(ρ,y) tables (negative)", () => {
  const cleanHs = [
    "Table 1. Hunter & Schmidt validity generalization meta-analysis",
    "Construct\tk\tN\tr̄\tSD_r\tρ̂\tSD_ρ\t80% CV\t95% CI\t%Var",
    "Conscientiousness\t25\t6120\t0.22\t0.09\t0.28\t0.08\t[0.18, 0.38]\t[0.24, 0.32]\t45.0",
    "Turnover\t15\t10865\t-0.31\t0.09\t-0.35\t0.09\t[-0.24; -0.46]\t[-0.30; -0.40]\t38.0",
    "",
    "Table 2. Fisher's z-transformed random-effects meta-analysis",
    "Construct\tk\tN\tr̄\tρ̂\tSD_ρ\t80% CV\t95% CI",
    "Engagement\t18\t4200\t0.40\t0.48\t0.15\t[0.20, 0.72]\t[0.40, 0.56]",
  ].join("\n");
  assert.equal(scanOrgHunterSchmidtVg(cleanHs).length, 0);
});

test("org_rwg_agreement_bounds: catches r_wg > 1, a_wg outside [-1,1], AD_M < 0, r_wg(j) < r_wg(1), and s²/σ²_E mismatch (positive)", () => {
  const badRwg = [
    "Aggregation analysis following James, Demaree, & Wolf (1984), Bliese (2000), and LeBreton & Senter (2008).",
    "For safety climate, r_wg(j) = 1.14, a_wg = 1.18, and AD_M = -0.22.",
    "Table 1. Interrater agreement indices",
    "Construct\tJ\ts²\tσ²_E\tr_wg(1)\tr_wg(j)\tAD_M",
    "Team climate\t5\t0.80\t2.00\t0.60\t0.42\t0.51",
    "Leadership\t4\t1.00\t2.00\t0.50\t0.55\t-0.12",
  ].join("\n");
  const hits = scanOrgRwgAgreementBounds(badRwg);
  assert.ok(hits.length >= 6);
  assert.ok(hits.every((h) => h.detector === "org_rwg_agreement_bounds"));
  assert.ok(hits.some((h) => /r_wg\(j\) > 1\.00/.test(h.label)));
  assert.ok(hits.some((h) => /a_wg outside \[-1, 1\]/.test(h.label)));
  assert.ok(hits.some((h) => /negative average deviation/i.test(h.label)));
  assert.ok(hits.some((h) => /Multi-item r_wg\(j\) < single-item/.test(h.label)));
  assert.ok(hits.some((h) => /contradicts variance formula/.test(h.label)));
});

test("org_rwg_agreement_bounds: 0 FPs on valid r_wg/r_wg(j)/a_wg/AD_M and correlation matrix acronym ADM (negative)", () => {
  const cleanRwg = [
    "Within-group agreement was assessed with r_wg(j) (LeBreton & Senter, 2008): mean r_wg(j) = 0.84, a_wg = 0.72, AD_M = 0.45.",
    "Table 1. Aggregation statistics",
    "Construct\tJ\ts²\tσ²_E\tr_wg(1)\tr_wg(j)\ta_wg\tAD_M",
    "Team climate\t4\t0.60\t2.00\t0.70\t0.90\t0.71\t0.48",
    "",
    "Table 2. Construct correlations",
    "Variable\tMDM\tADM",
    "MDM\t1.00\t-0.112",
    "ADM\t-0.112\t1.00",
  ].join("\n");
  assert.equal(scanOrgRwgAgreementBounds(cleanRwg).length, 0);
});

test("org_mediation_vaf_indirect: catches horizontal Direct+Indirect!=Total, PM!=Indirect/Total, and out-of-CI / inverted mediation CIs (positive)", () => {
  const badMed = [
    "Cross-level 2-1-1 multilevel mediation with Monte Carlo 95% CI:",
    "The cross-level indirect effect was 0.25, 95% MC CI [0.04, 0.14].",
    "Table 3. Multilevel mediation summary",
    "Path\tDirect Effect\tIndirect Effect\tTotal Effect\tPM (%)\t95% MC CI",
    "Leadership -> Trust -> Performance\t-3.68\t3.36\t7.03\t22.0%\t[0.33, 6.38]",
    "Climate -> Efficacy -> OCB\t0.30\t0.20\t0.50\t65.0%\t[0.32, 0.08]",
  ].join("\n");
  const hits = scanOrgMediationVafIndirect(badMed);
  assert.ok(hits.length >= 4);
  assert.ok(hits.every((h) => h.detector === "org_mediation_vaf_indirect"));
  assert.ok(hits.some((h) => /point estimate lies outside its own CI/.test(h.label)));
  assert.ok(hits.some((h) => /Horizontal mediation Total ≠ Direct \+ Indirect/.test(h.label)));
  assert.ok(hits.some((h) => /Proportion mediated contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Inverted mediation CI/.test(h.label)));
});

test("org_mediation_vaf_indirect: 0 FPs on parallel horizontal mediation, Bootstrapped SE rows, dual B/β tables, and space-after-minus CIs (negative)", () => {
  const cleanMed = [
    "Multilevel mediation analysis showed an indirect effect of -0.094 (95% CI [-0.104, -0.084]).",
    "Table 4. Parallel mediation summary",
    "Path\tTotal Effect\tDirect Effect\tIndirect Effect\tSE\t95% CI",
    "X -> M1 -> Y\t0.177\t0.123\t-0.033\t0.012\t[− 0.057, − 0.009]",
    "X -> M2 -> Y\t0.177\t0.123\t0.077\t0.018\t[0.042, 0.115]",
    "X -> M3 -> Y\t0.177\t0.123\t0.010\t0.015\t[− 0.020, 0.040]",
    "Bootstrapped SE\t0.031\t0.029\t0.018\t\t",
    "",
    "Table 5. Mediation paths with unstandardized B and standardized β",
    "Path\tB\tSE\tβ\tt\t95% CI",
    "X -> Y\t0.739\t0.060\t0.538\t12.30\t[0.621, 0.857]",
  ].join("\n");
  assert.equal(scanOrgMediationVafIndirect(cleanMed).length, 0);
});

test("org_selection_adverse_impact: catches SR outside [0,1], selected > applied, SR != selected/applied, negative AIR, and AIR != SR_focal/SR_ref (positive)", () => {
  const badSel = [
    "Table 2. Personnel selection adverse impact analysis (four-fifths rule)",
    "Group\tApplied\tSelected\tSelection Ratio\tAIR",
    "Majority\t200\t100\t0.50\t1.00",
    "Focal A\t150\t45\t0.42\t0.84",
    "Focal B\t100\t30\t0.30\t0.92",
    "Focal C\t80\t90\t1.13\t-0.20",
  ].join("\n");
  const hits = scanOrgSelectionAdverseImpact(badSel);
  assert.ok(hits.length >= 5);
  assert.ok(hits.every((h) => h.detector === "org_selection_adverse_impact"));
  assert.ok(hits.some((h) => /Focal A/.test(h.label) && /Selection ratio contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Focal B/.test(h.label) && /Adverse Impact Ratio contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Focal C/.test(h.label) && /outside \[0, 1\]/.test(h.label)));
  assert.ok(hits.some((h) => /Focal C/.test(h.label) && /Selected count exceeds/.test(h.label)));
  assert.ok(hits.some((h) => /Focal C/.test(h.label) && /negative Adverse Impact Ratio/.test(h.label)));
});

test("org_selection_adverse_impact: 0 FPs on valid selection ratios and AIR including focal AIR > 1.00 (negative)", () => {
  const cleanSel = [
    "Table 1. Personnel selection ratios and Adverse Impact Ratio (4/5 rule)",
    "Group\tApplied\tSelected\tSelection Ratio\tAIR",
    "Reference\t400\t160\t0.40\t1.00",
    "Group A\t200\t68\t0.34\t0.85",
    "Group B\t100\t44\t0.44\t1.10",
  ].join("\n");
  assert.equal(scanOrgSelectionAdverseImpact(cleanSel).length, 0);
});

test("Field Org Psych mutation recall: 100% recall across all 6 new detectors (12/12 mutated clean fixtures)", () => {
  const cases = [
    {
      detector: "org_rsa_polynomial",
      clean: "Polynomial regression and response surface analysis\nParam\tModel 1\nb1\t0.40\nb2\t0.30\nb3\t0.10\nb4\t0.20\nb5\t0.05\na1\t0.70\na2\t0.35\na3\t0.10\na4\t-0.05\na5\t0.05",
      mutated: "Polynomial regression and response surface analysis\nParam\tModel 1\nb1\t0.40\nb2\t0.30\nb3\t0.10\nb4\t0.20\nb5\t0.05\na1\t0.98\na2\t0.35\na3\t0.10\na4\t-0.05\na5\t0.05",
    },
    {
      detector: "org_rsa_polynomial",
      clean: "Polynomial regression and response surface analysis\nParam\tModel 1\nb1\t0.40\nb2\t0.30\nb3\t0.10\nb4\t0.20\nb5\t0.05\na1\t0.70\na2\t0.35\na3\t0.10\na4\t-0.05\na5\t0.05",
      mutated: "Polynomial regression and response surface analysis\nParam\tModel 1\nb1\t0.40\nb2\t0.30\nb3\t0.10\nb4\t0.20\nb5\t0.05\na1\t0.70\na2\t0.35\na3\t0.10\na4\t0.42\na5\t0.05",
    },
    {
      detector: "org_relative_weights",
      clean: "Relative weight analysis (R² = 0.40)\nPredictor\tRaw RW\tRescaled %RW\nX1\t0.24\t60.0\nX2\t0.16\t40.0",
      mutated: "Relative weight analysis (R² = 0.40)\nPredictor\tRaw RW\tRescaled %RW\nX1\t0.24\t60.0\nX2\t0.32\t40.0",
    },
    {
      detector: "org_relative_weights",
      clean: "Relative weight analysis (R² = 0.40)\nPredictor\tRaw RW\tRescaled %RW\nX1\t0.24\t60.0\nX2\t0.16\t40.0",
      mutated: "Relative weight analysis (R² = 0.40)\nPredictor\tRaw RW\tRescaled %RW\nX1\t0.24\t82.0\nX2\t0.16\t18.0",
    },
    {
      detector: "org_hunter_schmidt_vg",
      clean: "Hunter and Schmidt meta-analysis\nVar\tk\tN\tr̄\tρ̂\tSD_ρ\t80% CV\t95% CI\nJobSat\t20\t4000\t0.28\t0.34\t0.08\t[0.24, 0.44]\t[0.28, 0.40]",
      mutated: "Hunter and Schmidt meta-analysis\nVar\tk\tN\tr̄\tρ̂\tSD_ρ\t80% CV\t95% CI\nJobSat\t20\t4000\t0.28\t0.19\t0.08\t[0.09, 0.29]\t[0.13, 0.25]",
    },
    {
      detector: "org_hunter_schmidt_vg",
      clean: "Hunter and Schmidt meta-analysis\nVar\tk\tN\tr̄\tρ̂\tSD_ρ\t80% CV\t95% CI\nJobSat\t20\t4000\t0.28\t0.34\t0.08\t[0.24, 0.44]\t[0.28, 0.40]",
      mutated: "Hunter and Schmidt meta-analysis\nVar\tk\tN\tr̄\tρ̂\tSD_ρ\t80% CV\t95% CI\nJobSat\t20\t4000\t0.28\t0.34\t0.08\t[0.02, 0.66]\t[0.28, 0.40]",
    },
    {
      detector: "org_rwg_agreement_bounds",
      clean: "Interrater agreement (Bliese 2000; LeBreton & Senter 2008)\nConstruct\tJ\ts²\tσ²_E\tr_wg(1)\tr_wg(j)\nClimate\t4\t0.60\t2.00\t0.70\t0.90",
      mutated: "Interrater agreement (Bliese 2000; LeBreton & Senter 2008)\nConstruct\tJ\ts²\tσ²_E\tr_wg(1)\tr_wg(j)\nClimate\t4\t0.60\t2.00\t0.70\t1.15",
    },
    {
      detector: "org_rwg_agreement_bounds",
      clean: "Interrater agreement (Bliese 2000; LeBreton & Senter 2008)\nConstruct\tJ\ts²\tσ²_E\tr_wg(1)\tr_wg(j)\nClimate\t4\t0.60\t2.00\t0.70\t0.90",
      mutated: "Interrater agreement (Bliese 2000; LeBreton & Senter 2008)\nConstruct\tJ\ts²\tσ²_E\tr_wg(1)\tr_wg(j)\nClimate\t4\t0.60\t2.00\t0.70\t0.52",
    },
    {
      detector: "org_mediation_vaf_indirect",
      clean: "Multilevel mediation\nPath\tDirect Effect\tIndirect Effect\tTotal Effect\tPM (%)\nX->M->Y\t0.30\t0.20\t0.50\t40.0%",
      mutated: "Multilevel mediation\nPath\tDirect Effect\tIndirect Effect\tTotal Effect\tPM (%)\nX->M->Y\t0.30\t0.20\t0.75\t40.0%",
    },
    {
      detector: "org_mediation_vaf_indirect",
      clean: "Multilevel mediation\nPath\tIndirect Effect\tSE\t95% MC CI\nX->M->Y\t0.18\t0.04\t[0.10, 0.26]",
      mutated: "Multilevel mediation\nPath\tIndirect Effect\tSE\t95% MC CI\nX->M->Y\t0.34\t0.04\t[0.10, 0.26]",
    },
    {
      detector: "org_selection_adverse_impact",
      clean: "Personnel selection adverse impact (four-fifths rule)\nGroup\tApplied\tSelected\tSelection Ratio\tAIR\nMajority\t200\t100\t0.50\t1.00\nFocal\t100\t35\t0.35\t0.70",
      mutated: "Personnel selection adverse impact (four-fifths rule)\nGroup\tApplied\tSelected\tSelection Ratio\tAIR\nMajority\t200\t100\t0.50\t1.00\nFocal\t100\t35\t0.55\t0.70",
    },
    {
      detector: "org_selection_adverse_impact",
      clean: "Personnel selection adverse impact (four-fifths rule)\nGroup\tApplied\tSelected\tSelection Ratio\tAIR\nMajority\t200\t100\t0.50\t1.00\nFocal\t100\t35\t0.35\t0.70",
      mutated: "Personnel selection adverse impact (four-fifths rule)\nGroup\tApplied\tSelected\tSelection Ratio\tAIR\nMajority\t200\t100\t0.50\t1.00\nFocal\t100\t35\t0.35\t0.92",
    },
  ];

  let caught = 0;
  for (const c of cases) {
    assert.equal(scanFieldOrgPsych(c.clean).length, 0, `Clean fixture failed for ${c.detector}`);
    const hits = scanFieldOrgPsych(c.mutated).filter((h) => h.detector === c.detector);
    assert.ok(hits.length >= 1, `Mutation missed for ${c.detector}`);
    caught++;
  }
  assert.equal(caught, 12);
});

test("Disjoint FP hardening (stat-table.ts & advanced.ts): eliminates systematic FPs with 0 TP loss", () => {
  const signedWaldZTable = [
    "Table 3. Growth mixture logistic parameters",
    "Parameter\tEstimate\tSE\tWald\tp",
    "Intercept class 2\t-1.347\t0.189\t-7.116\t0.000",
    "Intercept class 3\t-2.399\t0.289\t-8.312\t0.000",
    "Linear slope class 1\t0.091\t0.031\t2.889\t0.004",
  ].join("\n");
  assert.equal(scanRegressionTables(signedWaldZTable).findings.length, 0);

  const trueBadLogisticWald = [
    "Table 4. Binary logistic regression",
    "Predictor\tB\tSE\tWald\tOR\tp",
    "Major\t0.499\t0.153\t17.869\t1.648\t0.005",
    "Knowledge\t0.183\t0.032\t0.433\t1.200\t0.001",
  ].join("\n");
  assert.ok(
    scanRegressionTables(trueBadLogisticWald).findings.some((f) => f.detector === "logistic_table"),
  );

  const starsOnBetaTable = [
    "Model fit: χ2/df = 5.134, CFI = 0.927.",
    "Table 4. Regression analysis",
    "Predictor\tβ\tt",
    "Exercise adherence\t0.208***\t6.112",
    "Loneliness\t-0.348***\t-9.280",
    "Gender\t0.036\t1.208",
  ].join("\n");
  assert.equal(scanRegressionTables(starsOnBetaTable).findings.length, 0);

  const bayesianProse =
    "Models were fitted via Bayesian inference using Hamiltonian MCMC in Stan (brms). The steepest increase occurred around age 14 (M = 13.85, 95% CI = [9.5, 24.03]).";
  assert.equal(scanSymmetricCiMidpoint(bayesianProse).length, 0);

  const bicProseWithTrueBug =
    "Model fit used BIC. In block 2, B = 0.026, 95% CI [-0.018, 0.70], p = 0.243.";
  assert.equal(scanSymmetricCiMidpoint(bicProseWithTrueBug).length, 1);

  const heartRateText =
    "Heart rate (HR, beats·min-1) averaged 170.13 ± 5.77. Group difference HR 20.739 (2.77, 38.78).";
  assert.equal(scanRegressionCi(heartRateText).length, 0);

  const linearOrScaleText =
    "We conducted two-sided Wald tests on the OR scale: OR = 0.547, 95% CI [0.133, 0.961], p = 0.032.";
  assert.equal(scanRegressionCi(linearOrScaleText).length, 0);

  const negLogOrScaleText =
    "Significant difference [OR: -0.32 (95% CI: -0.55, -0.09), p = 0.005] and [OR: 0.54 (95% CI: 0.11, 0.96), p = 0.014].";
  assert.equal(scanRegressionCi(negLogOrScaleText).length, 0);

  const firthText =
    "Firth's penalized logistic regression (logistf) was used. Results: OR 7.407, 95% CI 1.374–77.621; P = 0.018.";
  assert.equal(scanRegressionCi(firthText).length, 0);

  const trueBadOrText = "Multivariable logistic regression yielded OR = 1.85 (95% CI 1.10 to 5.40).";
  assert.equal(scanRegressionCi(trueBadOrText).length, 1);
});

test("runDeterministicAudit wires scanFieldOrgPsych cleanly with zero detector errors", async () => {
  const sample = [
    "Polynomial regression and response surface analysis",
    "Param\tModel 1",
    "b1\t0.29",
    "b2\t1.04",
    "b3\t-0.08",
    "b4\t-0.93",
    "b5\t0.02",
    "a1\t1.60",
    "a2\t-0.99",
    "a3\t-1.02",
    "a4\t0.88",
  ].join("\n");
  const report = await runDeterministicAudit(sample);
  assert.equal(report.coverage.detectorErrors.length, 0);
  assert.ok(report.advancedChecks.some((f) => f.detector === "org_rsa_polynomial"));
});

test("field-org-psych.ts: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve(import.meta.dirname, "../src/lib/forensics/field-org-psych.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+.*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.ok(imports.every((i) => i.startsWith(".")));
  assert.equal(/^\s*\/\//m.test(src), false, "Inline // comments are disallowed");
  assert.equal(/\/\*/.test(src), false, "Inline /* */ comments are disallowed");
});
