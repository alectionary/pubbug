import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeHalfLifeFromLambdaZ,
  computeLambdaZFromHalfLife,
  computeAucExtrapPct,
  computeVdFromClAndHalfLife,
  computeClFromDoseAndAuc,
  computeBioequivGmrMidpoint,
  computeSelectivityIndex,
  computeFici,
  computeVeFromRatio,
  computeVeCiFromRatioCi,
  computeHerdImmunityThreshold,
  computeDoublingTime,
  computeRatePct,
  scanPharmaNcaPk,
  scanPharmaPdSiFic,
  scanPharmaAmrMicBounds,
  scanIdVaccineEfficacy,
  scanIdEpidemGrowthR0,
  scanIdCfrAttackRate,
  scanFieldPharmaId,
} = tsReq("../src/lib/forensics/field-pharma-id.ts");
const { scanMetaHeterogeneity, scanBlandAltmanAndSrm } = tsReq(
  "../src/lib/forensics/psychometrics-wave5.ts",
);
const { scanEffectDHedgesG, scanAnovaEffectOrder } = tsReq(
  "../src/lib/forensics/psychometrics-wave14-effects.ts",
);
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure Field 13 math helpers satisfy Rowland-Tozer, Gibaldi, Gabrielsson, Anderson-May, and Ferguson identities", () => {
  assert.ok(Math.abs(computeHalfLifeFromLambdaZ(0.1) - Math.LN2 / 0.1) < 1e-9);
  assert.ok(Math.abs(computeLambdaZFromHalfLife(6.9314718056) - 0.1) < 1e-8);
  assert.ok(Number.isNaN(computeHalfLifeFromLambdaZ(0)));

  assert.ok(Math.abs(computeAucExtrapPct(1000, 850) - 15) < 1e-9);
  assert.ok(Number.isNaN(computeAucExtrapPct(0, 850)));

  assert.ok(Math.abs(computeVdFromClAndHalfLife(10, Math.LN2 * 5) - 50) < 1e-9);
  assert.ok(Math.abs(computeClFromDoseAndAuc(500, 25) - 20) < 1e-9);
  assert.ok(Math.abs(computeBioequivGmrMidpoint(80, 125) - 100) < 1e-9);

  assert.ok(Math.abs(computeSelectivityIndex(120, 6) - 20) < 1e-9);
  assert.ok(Math.abs(computeFici(0.25, 0.125) - 0.375) < 1e-9);

  assert.ok(Math.abs(computeVeFromRatio(0.22) - 78) < 1e-9);
  const veCi = computeVeCiFromRatioCi(0.15, 0.4);
  assert.ok(Math.abs(veCi.lo - 60) < 1e-9);
  assert.ok(Math.abs(veCi.hi - 85) < 1e-9);

  assert.ok(Math.abs(computeHerdImmunityThreshold(4) - 75) < 1e-9);
  assert.ok(Number.isNaN(computeHerdImmunityThreshold(0.9)));

  assert.ok(Math.abs(computeDoublingTime(0.1) - Math.LN2 / 0.1) < 1e-9);
  assert.ok(Math.abs(computeRatePct(15, 300) - 5) < 1e-9);
});

test("pharma_nca_pk: flags AUC0-inf < AUC0-t, %AUC_extrap, t1/2 vs lambda_z, and BE 90% CI violations (positive)", () => {
  const badPk = [
    "Table 2. Non-compartmental pharmacokinetics after single oral dose",
    "Parameter\tGeometric Mean (Test)\tGeometric Mean (Ref)",
    "AUC 0-t (ng·h/mL)\t1850.0\t1720.0",
    "AUC 0-inf (ng·h/mL)\t1520.0\t1900.0",
    "%AUC_extrap (%)\t18.5\t42.0",
    "t 1/2 (h)\t219.83\t12.0",
    "λ z (1/h)\t0.0757\t0.0578",
    "",
    "Table 3. Bioequivalence assessment of geometric mean ratios",
    "Parameter\tTest\tReference\tGMR (%)\t90% CI (%)\tPower (%)",
    "AUC 0-inf (ng·h/mL)\t1771.23\t1839.42\t96.29\t99.30–99.38\t100.00",
    "AUC 0-72 (ng·h/mL)\t685\t562\t129.93\t101.09–147.07\t99.5",
  ].join("\n");
  const hits = scanPharmaNcaPk(badPk);
  assert.ok(hits.length >= 5);
  assert.ok(hits.every((h) => h.detector === "pharma_nca_pk"));
  assert.ok(hits.some((h) => /AUC0-∞ < AUC0-t/.test(h.label)));
  assert.ok(hits.some((h) => /%AUC_extrap contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Half-life t1\/2 contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /outside its own 90% CI/.test(h.label)));
  assert.ok(hits.some((h) => /log-symmetric 90% CI/.test(h.label)));
});

test("pharma_nca_pk: 0 FPs on valid NCA, scientific-notation lambda_z, Jensen arithmetic means, RSABE, and reduced-n AUC0-inf (negative)", () => {
  const cleanPk = [
    "Table 1. Non-compartmental pharmacokinetic parameters",
    "Parameter\tMean ± SD\tCV (%)\tGeometric Mean",
    "AUC 0-t (ng·h/mL)\t1000 ± 210\t21.0\t980",
    "AUC 0-inf (ng·h/mL)\t1120 ± 230\t20.5\t1100",
    "%AUC_extrap (%)\t10.7\t45.0\t10.9",
    "t 1/2 (day)\t9.12 ± 3.08\t33.8\t8.65",
    "λ z (×10-3 /h)\t3.45 ± 1.09\t31.6\t3.34",
    "",
    "Table 2. Bioequivalence with RSABE and Tmax",
    "Parameter\tTest\tRef\tGMR (%)\t90% CI (%)\tCritical Bound",
    "C max (ng/mL)\t105.0\t100.0\t105.00\t96.50–114.25\t-0.042",
    "T max (h)\t2.0\t1.5\t0.50\t0.00–1.50\t",
  ].join("\n");
  assert.equal(scanPharmaNcaPk(cleanPk).length, 0);
});

test("pharma_pd_si_fic: flags bad SI, IC90 < IC50, and FICI != FICA + FICB while respecting multi-stage assays and Mode rows", () => {
  const badPd = [
    "Table 1. Antiviral selectivity index",
    "Compound\tIC 50 (µg/mL)\tCC 50 (µg/mL)\tSI",
    "Amphotericin B\t0.54 ± 0.12\t4.9 ± 1.2\t90.7",
    "Ribavirin\t593.7\t1882\t0.315",
    "",
    "Table 2. Checkerboard synergy FICI",
    "Strain\tFIC of 3HQ\tFIC of TQ\tFICI",
    "Strain 1\t0.146\t0.169\t0.315",
    "Strain 3\t0.167\t0.169\t0.365",
    "Mode\t0.5\t0.5\t0.75",
    "",
    "Table 3. Concentration-response potency",
    "Compound\tIC 50 (µM)\tIC 90 (µM)",
    "Drug X\t12.5\t4.2",
  ].join("\n");
  const hits = scanPharmaPdSiFic(badPd);
  assert.equal(hits.length, 4);
  assert.ok(hits.every((h) => h.detector === "pharma_pd_si_fic"));
  assert.equal(hits.some((h) => /Mode/.test(h.label)), false);

  const cleanMultiStage = [
    "Table 4. Antileishmanial selectivity index",
    "Compound\tPromastigotes IC 50 (µM)\tAmastigotes (µM)\tMacrophage CC 50 (µM)\tSI",
    "Benznidazole\t17.7 ± 1.9\t5.0 ± 1.5\t190.6 ± 13.4\t38.1",
    "Censored drug\t>100\t>100\t500\t<5",
  ].join("\n");
  assert.equal(scanPharmaPdSiFic(cleanMultiStage).length, 0);
});

test("pharma_amr_mic_bounds: flags MIC90 < MIC50, MIC outside range, and S+I+R != 100% while skipping PTA tables", () => {
  const badAmr = [
    "Table 1. Antimicrobial susceptibility of clinical isolates (CLSI)",
    "Antibiotic\tMIC range (µg/mL)\tMIC 50 (µg/mL)\tMIC 90 (µg/mL)\tS (%)\tI (%)\tR (%)",
    "Lefamulin\t0.004–0.064\t0.32\t0.064\t90.0\t5.0\t5.0",
    "Clindamycin\t0.06 to >16\t0.012\t>16\t60.0\t0.0\t40.0",
    "Meropenem\t0.12–16\t1\t8\t55.0\t20.0\t45.0",
  ].join("\n");
  const hits = scanPharmaAmrMicBounds(badAmr);
  assert.ok(hits.length >= 4);
  assert.ok(hits.every((h) => h.detector === "pharma_amr_mic_bounds"));
  assert.ok(hits.some((h) => /MIC90 < MIC50/.test(h.label)));
  assert.ok(hits.some((h) => /outside reported MIC range/.test(h.label)));
  assert.ok(hits.some((h) => /S \+ I \+ R percentages/.test(h.label)));

  const cleanPta = [
    "Table 2. Probability of target attainment (PTA) at MIC50 and MIC90",
    "Regimen\tMIC 50\tMIC 90",
    "2 g q12h\t0.85\t0.12",
  ].join("\n");
  assert.equal(scanPharmaAmrMicBounds(cleanPta).length, 0);
});

test("id_vaccine_efficacy: flags VE > 100%, inverted CI, out-of-CI VE, and VE vs RR mismatches while respecting bounded negative VE", () => {
  const badVe = [
    "Table 2. Vaccine effectiveness against hospitalization",
    "Group\tAdjusted OR (95% CI)\tAdjusted VE (%)",
    "Program 3\t0.091 (0.022–0.384)\t90.8 (61.6–78.1)",
    "Over 100\t0.05 (0.01–0.20)\t104.5 (80.0–99.0)",
    "Bad transform\t0.30 (0.15–0.60)\t52.0 (40.0–85.0)",
    "",
    "In subgroup analysis, VE was 39% (95% CI 13–8%).",
  ].join("\n");
  const hits = scanIdVaccineEfficacy(badVe);
  assert.ok(hits.length >= 4);
  assert.ok(hits.every((h) => h.detector === "id_vaccine_efficacy"));

  const cleanBoundedNegVe = [
    "Table 3. Influenza vaccine effectiveness using bounded negative VE",
    "Outcome\tAdjusted HR (95% CI)\tAdjusted VE (%)",
    "Influenza A\t0.42 (0.28–0.63)\t58.0 (37.0–72.0)",
    "Influenza B\t0.83 (0.37–1.85)\t17.0 (-45.9–63.0)",
    "Co-infection\t1.20 (0.32–4.47)\t-16.7 (-77.6–68.0)",
  ].join("\n");
  assert.equal(scanIdVaccineEfficacy(cleanBoundedNegVe).length, 0);
});

test("id_epidem_growth_r0 & id_cfr_attack_rate: catch HIT, doubling time, R0 CI, CFR, AR, and IFR > CFR violations with 0 FPs on clean baselines", () => {
  const badEpi = [
    "During the epidemic outbreak, the basic reproduction number was R0 = 4.0, yielding a herd immunity threshold of 55.0%.",
    "The exponential growth rate was 0.14 per day, corresponding to a doubling time of 9.5 days.",
    "The effective reproduction number Rt = 2.40 (95% CI: 1.10–1.85).",
    "",
    "Table 1. Outbreak case fatality and attack rates",
    "District\tExposed\tCases\tDeaths\tCFR (%)\tIFR (%)\tAttack Rate (%)",
    "North\t500\t100\t12\t22.0\t15.0\t20.0",
    "South\t400\t80\t4\t5.0\t8.5\t35.0",
  ].join("\n");
  const epiHits = scanIdEpidemGrowthR0(badEpi);
  assert.equal(epiHits.length, 3);
  assert.ok(epiHits.every((h) => h.detector === "id_epidem_growth_r0"));

  const cfrHits = scanIdCfrAttackRate(badEpi);
  assert.equal(cfrHits.length, 3);
  assert.ok(cfrHits.every((h) => h.detector === "id_cfr_attack_rate"));

  const cleanEpi = [
    "During the outbreak, R0 = 4.0 implied a herd immunity threshold of 75.0%. With vaccine efficacy 80%, required coverage was 93.8%.",
    "The exponential growth rate was 0.14 per day, with doubling time 4.95 days. Rt = 1.45 (95% CI: 1.10–1.85).",
    "In oncology patients, R0 resection margin was achieved in 92% of cases.",
    "",
    "Table 2. Surveillance with resolved-case CFR and thousands comma spacing",
    "Variant\tDeaths\tCases\tRecovered\tResolved\tCFR (%)",
    "Delta\t1, 160\t27, 871\t26, 711\t27, 871\t4.16",
    "Kerala\t9\t36\t18\t27\t33.3",
  ].join("\n");
  assert.equal(scanIdEpidemGrowthR0(cleanEpi).length, 0);
  assert.equal(scanIdCfrAttackRate(cleanEpi).length, 0);
});

test("Field 13 mutation recall: 100% recall across 14 synthetic mutations spanning all 6 detectors (0% FP on clean baselines)", () => {
  const cases = [
    {
      detector: "pharma_nca_pk",
      clean: "Single-dose pharmacokinetics\nParameter\tGeometric Mean\nAUC 0-t (ng·h/mL)\t1200\nAUC 0-inf (ng·h/mL)\t1350",
      mutated: "Single-dose pharmacokinetics\nParameter\tGeometric Mean\nAUC 0-t (ng·h/mL)\t1200\nAUC 0-inf (ng·h/mL)\t980",
    },
    {
      detector: "pharma_nca_pk",
      clean: "Single-dose pharmacokinetics\nParameter\tGeometric Mean\nAUC 0-t (ng·h/mL)\t800\nAUC 0-inf (ng·h/mL)\t1000\n%AUC_extrap (%)\t20.0",
      mutated: "Single-dose pharmacokinetics\nParameter\tGeometric Mean\nAUC 0-t (ng·h/mL)\t800\nAUC 0-inf (ng·h/mL)\t1000\n%AUC_extrap (%)\t45.0",
    },
    {
      detector: "pharma_nca_pk",
      clean: "Single-dose pharmacokinetics\nParameter\tGeometric Mean\nt 1/2 (h)\t6.93\nλ z (1/h)\t0.100",
      mutated: "Single-dose pharmacokinetics\nParameter\tGeometric Mean\nt 1/2 (h)\t6.93\nλ z (1/h)\t1.000",
    },
    {
      detector: "pharma_nca_pk",
      clean: "Bioequivalence study\nParameter\tTest\tRef\tGMR (%)\t90% CI (%)\nAUC 0-inf\t1000\t1000\t100.0\t90.00–111.11",
      mutated: "Bioequivalence study\nParameter\tTest\tRef\tGMR (%)\t90% CI (%)\nAUC 0-inf\t1000\t1000\t118.0\t90.00–111.11",
    },
    {
      detector: "pharma_pd_si_fic",
      clean: "Antiviral selectivity index\nDrug\tIC 50 (µM)\tCC 50 (µM)\tSI\nDrug A\t2.0\t80.0\t40.0",
      mutated: "Antiviral selectivity index\nDrug\tIC 50 (µM)\tCC 50 (µM)\tSI\nDrug A\t2.0\t80.0\t400.0",
    },
    {
      detector: "pharma_pd_si_fic",
      clean: "Checkerboard synergy\nIsolate\tFIC A\tFIC B\tFICI\nKP-1\t0.25\t0.125\t0.375",
      mutated: "Checkerboard synergy\nIsolate\tFIC A\tFIC B\tFICI\nKP-1\t0.25\t0.125\t0.625",
    },
    {
      detector: "pharma_amr_mic_bounds",
      clean: "Antimicrobial susceptibility\nDrug\tMIC range\tMIC 50\tMIC 90\nCefepime\t0.06–8\t0.5\t4",
      mutated: "Antimicrobial susceptibility\nDrug\tMIC range\tMIC 50\tMIC 90\nCefepime\t0.06–8\t4\t0.5",
    },
    {
      detector: "pharma_amr_mic_bounds",
      clean: "Antimicrobial susceptibility\nDrug\tMIC range\tMIC 50\tMIC 90\nCefepime\t0.06–8\t0.5\t4",
      mutated: "Antimicrobial susceptibility\nDrug\tMIC range\tMIC 50\tMIC 90\nCefepime\t0.06–8\t0.5\t32",
    },
    {
      detector: "pharma_amr_mic_bounds",
      clean: "Antimicrobial susceptibility\nDrug\tS (%)\tI (%)\tR (%)\nAmikacin\t80.0\t10.0\t10.0\nGentamicin\t70.0\t5.0\t25.0",
      mutated: "Antimicrobial susceptibility\nDrug\tS (%)\tI (%)\tR (%)\nAmikacin\t80.0\t10.0\t10.0\nGentamicin\t70.0\t15.0\t35.0",
    },
    {
      detector: "id_vaccine_efficacy",
      clean: "Vaccine effectiveness\nArm\tAdjusted OR (95% CI)\tAdjusted VE (%)\n2 doses\t0.20 (0.10–0.40)\t80.0 (60.0–90.0)",
      mutated: "Vaccine effectiveness\nArm\tAdjusted OR (95% CI)\tAdjusted VE (%)\n2 doses\t0.20 (0.10–0.40)\t80.0 (60.0–70.0)",
    },
    {
      detector: "id_vaccine_efficacy",
      clean: "Vaccine effectiveness\nArm\tAdjusted OR (95% CI)\tAdjusted VE (%)\n2 doses\t0.20 (0.10–0.40)\t80.0 (60.0–90.0)",
      mutated: "Vaccine effectiveness\nArm\tAdjusted OR (95% CI)\tAdjusted VE (%)\n2 doses\t0.20 (0.10–0.40)\t62.0 (60.0–90.0)",
    },
    {
      detector: "id_epidem_growth_r0",
      clean: "In the epidemic, R0 = 3.0 gave a herd immunity threshold of 66.7%.",
      mutated: "In the epidemic, R0 = 3.0 gave a herd immunity threshold of 42.0%.",
    },
    {
      detector: "id_epidem_growth_r0",
      clean: "During the outbreak, the exponential growth rate was 0.10 per day with doubling time 6.93 days.",
      mutated: "During the outbreak, the exponential growth rate was 0.10 per day with doubling time 14.5 days.",
    },
    {
      detector: "id_cfr_attack_rate",
      clean: "Outbreak surveillance\nRegion\tCases\tDeaths\tCFR (%)\tIFR (%)\nEast\t200\t10\t5.0\t1.2",
      mutated: "Outbreak surveillance\nRegion\tCases\tDeaths\tCFR (%)\tIFR (%)\nEast\t200\t10\t12.5\t1.2",
    },
  ];

  let caught = 0;
  for (const c of cases) {
    assert.equal(scanFieldPharmaId(c.clean).length, 0, `Clean fixture failed for ${c.detector}`);
    const hits = scanFieldPharmaId(c.mutated).filter((h) => h.detector === c.detector);
    assert.ok(hits.length >= 1, `Mutation missed for ${c.detector}`);
    caught++;
  }
  assert.equal(caught, 14);
});

test("Disjoint FP hardening (psychometrics-wave5.ts & psychometrics-wave14-effects.ts): eliminates real-world FPs with 0 TP loss", () => {
  const deaI2Table = [
    "Evaluation of health resource allocation efficiency using Data Envelopment Analysis (DEA) and heterogeneity across regions.",
    "Year\tItems\tI 1\tI 2\tI 3\tO 1\tO 2",
    "2010\tMean\t1,292\t10,295.286\t16,604.643\t432.758\t20.878",
    "2010\tMax\t3,073\t28,184\t37,873\t1,341.202\t54.575",
    "2010\tMin\t232\t2,351\t4,388\t119.647\t5.585",
  ].join("\n");
  assert.equal(scanMetaHeterogeneity(deaI2Table).length, 0);

  const stackedSubgroupMeta = [
    "Table 1. Meta-analysis subgroup heterogeneity.",
    "Subgroup\tCategory\tPooled rate\tI2 (%)\tQ statistic (df)\tp of heterogeneity",
    "Income level\tHigh income (-) LMICs (7)\t- −3.45 [−3.82, −3.08]\t- 99.4\t- 6\t- < 0.001",
  ].join("\n");
  assert.equal(scanMetaHeterogeneity(stackedSubgroupMeta).length, 0);

  const prevalenceMetaTauZero = [
    "Random-effects meta-analysis of seroprevalence using Freeman-Tukey double-arcsine transformation.",
    "Year\tPrevalence (95% CI)\tτ²\tI² (%)\tp",
    "2011\t44.54 (42.91, 46.18)\t0.00\t50.82\t0.15",
    "2022\t57.24 (52.88, 61.55)\t0.00\t84.15\t0.03",
  ].join("\n");
  assert.equal(scanMetaHeterogeneity(prevalenceMetaTauZero).length, 0);

  const trueBadMetaI2 = [
    "Table 2. Random-effects meta-analysis heterogeneity summary",
    "Outcome\tk\tQ\tI² (%)\tτ²\tp_Q",
    "Depression\t10\t4.20\t124.5\t0.000\t0.89",
  ].join("\n");
  assert.ok(scanMetaHeterogeneity(trueBadMetaI2).length >= 1);

  const geomRatioBlandAltman =
    "Bland-Altman analysis showed mean bias = 1.06, LoA 0.59 to 1.91 and bias of 1.05 (n = 137, LoA 0.61 to 1.83).";
  assert.equal(scanBlandAltmanAndSrm(geomRatioBlandAltman).length, 0);

  const trueBadBlandAltman = [
    "Table 2. Bland-Altman agreement",
    "Variable\tComparison\tBias\t95% LoA",
    "LF/HF\tAR(16) vs. AR(BIC)\t-0.05\t-0.151–0.515",
  ].join("\n");
  assert.equal(scanBlandAltmanAndSrm(trueBadBlandAltman).length, 1);

  const adjMeanDiffCiTable = [
    "Table 5. Exploratory post-intervention effect-size estimates",
    "Outcome\tC vs. A mean difference (95% CI)\tCohen's d\tC vs. B mean difference (95% CI)\tCohen's d",
    "Total clinical performance\t10.3 (6.1 to 14.4)\t1.59\t7.8 (4.1 to 11.5)\t1.36",
    "Clinical decision making\t3.2 (2.3 to 4.1)\t2.18\t2.9 (2.1 to 3.7)\t2.35",
    "Communication\t2.8 (1.8 to 3.7)\t1.95\t2.1 (1.0 to 3.1)\t1.28",
  ].join("\n");
  assert.equal(scanEffectDHedgesG(adjMeanDiffCiTable).length, 0);

  const trueBadCohenDCi =
    "Post-hoc comparisons yielded Cohen's d = 0.72, 95% CI (0.84, 1.30), p = 0.01.";
  assert.equal(scanEffectDHedgesG(trueBadCohenDCi).length, 1);

  const multiPanelEtaToZTable = [
    "Table 7. Group comparisons: continuous and categorical demographics",
    "Characteristic\tn\tM\tSD\tn\tM\tSD\tF (df)\tηp²\tp\tp Holm",
    "Age\t97\t41.8\t11.7\t161\t44.7\t11.1\t3.92 (1,256)\t0.02\t.049\t.098",
    "\tn\t%\t\tn\t%\t\tχ² (df)\tz\tp\tp Holm",
    "Non-Hispanic White\t66\t68\t\t149\t88.7\t\t-\t4.1\t<.001\t.005",
    "Hispanic / Latino\t10\t10.3\t\t3\t1.8\t\t-\t3.1\t<.001\t.005",
  ].join("\n");
  assert.equal(scanAnovaEffectOrder(multiPanelEtaToZTable).length, 0);

  const trueBadEtaTable = [
    "Table 8. One-way ANOVA effect sizes",
    "Source\tSS\tdf\tF\tηp²\tp",
    "Treatment\t42.5\t2\t8.40\t1.35\t.001",
  ].join("\n");
  assert.equal(scanAnovaEffectOrder(trueBadEtaTable).length, 1);
});

test("runDeterministicAudit wires scanFieldPharmaId cleanly and preserves /audit EXAMPLE_TEXT (0 new flags, 2 total leads)", async () => {
  const sample = [
    "Antimicrobial susceptibility (CLSI)",
    "Drug\tMIC range (µg/mL)\tMIC 50 (µg/mL)\tMIC 90 (µg/mL)",
    "Lefamulin\t0.004–0.064\t0.32\t0.064",
  ].join("\n");
  const report = await runDeterministicAudit(sample);
  assert.equal(report.coverage.detectorErrors.length, 0);
  assert.ok(report.advancedChecks.some((f) => f.detector === "pharma_amr_mic_bounds"));

  const exampleText =
    "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";
  const exReport = await runDeterministicAudit(exampleText);
  assert.equal(exReport.coverage.detectorErrors.length, 0);
  assert.equal(scanFieldPharmaId(exampleText).length, 0);
  assert.equal(exReport.totalFlags, 2);
});

test("field-pharma-id.ts: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve(import.meta.dirname, "../src/lib/forensics/field-pharma-id.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+.*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.ok(imports.every((i) => i.startsWith(".")));
  assert.equal(/^\s*\/\//m.test(src), false, "Inline // comments are disallowed");
  assert.equal(/\/\*/.test(src), false, "Inline /* */ comments are disallowed");
});
