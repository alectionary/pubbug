import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  angularDistanceDeg,
  isAngleInCircularArc,
  computeSsmParameters,
  computeFalconerH2,
  computeBhatiaDavisMaxSd,
  computeLongitudinalDBounds,
  scanCircumplexSsm,
  scanTwinAceBounds,
  scanFacetDomainComposite,
  scanLikertRangeBounds,
  scanProfileAgreementBounds,
  scanChangeDBounds,
  scanFieldPersonalityPsych,
} = tsReq("../src/lib/forensics/field-personality-psych.ts");
const { runLogicChecks } = tsReq("../src/lib/forensics/logic-checks.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure personality psychology math helpers satisfy SSM, Falconer, Bhatia-Davis, and longitudinal d identities", () => {
  const perfectCosine = [90, 135, 180, 225, 270, 315, 0, 45].map(
    (deg) => 0.25 + 0.4 * Math.cos(((deg - 135) * Math.PI) / 180),
  );
  const ssm = computeSsmParameters(perfectCosine);
  assert.ok(Math.abs(ssm.elevation - 0.25) < 1e-9);
  assert.ok(Math.abs(ssm.amplitude - 0.4) < 1e-9);
  assert.ok(angularDistanceDeg(ssm.displacement, 135) < 1e-9);
  assert.ok(Math.abs(ssm.rSquared - 1.0) < 1e-9);

  assert.equal(isAngleInCircularArc(35.05, 290.15, 125.92), true);
  assert.equal(isAngleInCircularArc(258.31, 105.49, 50.66), true);
  assert.equal(isAngleInCircularArc(200.0, 290.15, 125.92), false);
  assert.equal(isAngleInCircularArc(180.0, 160.0, 200.0), true);
  assert.equal(isAngleInCircularArc(90.0, 160.0, 200.0), false);

  assert.ok(Math.abs(computeFalconerH2(0.54, 0.26) - 0.56) < 1e-9);
  const bd = computeBhatiaDavisMaxSd(3.1, 1, 5, 1000);
  assert.ok(bd !== null && Math.abs(bd - Math.sqrt(3.99 * (1000 / 999))) < 1e-6);
  assert.equal(computeBhatiaDavisMaxSd(5.5, 1, 5, 100), null);

  const db = computeLongitudinalDBounds(3.0, 0.8, 3.4, 1.0, 0.6);
  assert.ok(db !== null);
  assert.ok(Math.abs(db.delta - 0.4) < 1e-9);
  assert.ok(Math.abs(db.dT1 - 0.5) < 1e-9);
  assert.ok(Math.abs(db.dChange - 0.4 / 0.6) < 1e-9);
});

test("pers_circumplex_ssm: flags octant replay mismatches, out-of-bounds SSM params, and CI containment errors (positive)", () => {
  const badReplay = [
    "Table 2. Interpersonal Circumplex SSM parameters from 8 octant scores",
    "Scale\tPA\tBC\tDE\tFG\tHI\tJK\tLM\tNO\tElevation\tAmplitude\tDisplacement\tR2",
    "Grandiosity\t0.65\t0.53\t0.25\t-0.03\t-0.15\t-0.03\t0.25\t0.53\t0.55\t0.40\t90.0\t1.00",
    "Coldness\t0.25\t0.53\t0.65\t0.53\t0.25\t-0.03\t-0.15\t-0.03\t0.25\t0.82\t180.0\t1.00",
    "Avoidance\t0.25\t0.53\t0.65\t0.53\t0.25\t-0.03\t-0.15\t-0.03\t0.25\t0.40\t45.0\t1.00",
    "Submission\t0.25\t0.53\t0.65\t0.53\t0.25\t-0.03\t-0.15\t-0.03\t0.25\t0.40\t180.0\t0.52",
  ].join("\n");
  const hits = scanCircumplexSsm(badReplay);
  assert.ok(hits.some((h) => /Elevation contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Amplitude contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Displacement contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /R² contradicts/.test(h.label)));

  const badParams = [
    "Table 1. Structural parameters with 95% CI for AMPD scales in the IIP-C space.",
    "Scale\tElevation\tAmplitude\tAngular displacement\tR 2",
    "LPFS-BF 2.0 total score\t45 [0.35, 0.53]\t0.09 [0.02, 0.19]\t121.9 [63.0, 206.9]\t0.82",
    "NegAmp\t0.20 [0.10, 0.30]\t-0.18 [-0.25, -0.10]\t120.0 [100.0, 140.0]\t0.90",
    "BadR2\t0.20 [0.10, 0.30]\t0.25 [0.15, 0.35]\t120.0 [100.0, 140.0]\t1.18",
    "BadCircCi\t0.20 [0.10, 0.30]\t0.32 [0.22, 0.42]\t120.0 [200.0, 260.0]\t0.95",
  ].join("\n");
  const pHits = scanCircumplexSsm(badParams);
  assert.ok(pHits.some((h) => /LPFS-BF/.test(h.label) && /Elevation outside/.test(h.label)));
  assert.ok(pHits.some((h) => /Negative SSM amplitude/.test(h.label)));
  assert.ok(pHits.some((h) => /R² outside/.test(h.label)));
  assert.ok(pHits.some((h) => /displacement outside its circular CI/.test(h.label)));
});

test("pers_circumplex_ssm: 0 FPs on valid octant replay, 0/360 wrap-around CIs, low-R2 flat profiles, and difference contrasts (negative)", () => {
  const cleanSsm = [
    "Table 5. Study 2 SSM Results for the PSCI With the CSIV.",
    "Scale\tElevation\tAmplitude\tDisplacement (θ)\tR 2",
    "CSIV PA\t0.001 (−0.01, 0.01)\t0.07 (0.02, 0.18)\t35.05 (290.15, 125.92)\t.75",
    "CSIV HI\t−0.004 (−0.01, 0.004)\t0.02 (0.01, 0.13)\t296.65 (133.19, 94.64)\t.21",
    "Past-90-Day Cannabis\t−0.01 (−0.03, 0.01)\t0.03 (0.01, 0.14)\t129.61 (238.23, 279.39)\t.13",
    "CSIV DE\t−0.01 (−0.02, 0.00)\t0.24 (0.16, 0.32)\t168.64 (147.62, 187.83)\t.95",
    "",
    "Table 6. Valid 8-octant SSM replay",
    "Scale\tPA\tBC\tDE\tFG\tHI\tJK\tLM\tNO\tElevation\tAmplitude\tDisplacement\tR2",
    "Warmth\t0.25\t-0.03\t-0.15\t-0.03\t0.25\t0.53\t0.65\t0.53\t0.25\t0.40\t0.0\t1.00",
    "",
    "Table 7. Group contrast (difference between clinical and control SSM parameters)",
    "Scale\tElevation\tAmplitude\tDisplacement\tR 2",
    "IIP-C\t-0.12 (-0.20, -0.04)\t-0.08 (-0.15, -0.01)\t-15.2 (-30.0, 2.1)\t-0.04",
  ].join("\n");
  assert.equal(scanCircumplexSsm(cleanSsm).length, 0);
});

test("pers_twin_ace_bounds: flags ACE sum violations, out-of-bounds components, CI violations, and Falconer errors (positive)", () => {
  const badTwin = [
    "Table 1. Univariate ACE estimates for personality traits in twins",
    "Trait\ta 2\tc 2\te 2",
    "Conscientiousness\t.40*\t.13\t.27*",
    "Openness\t1.12\t0.05\t0.10",
    "Neuroticism\t0.45 [0.50, 0.62]\t0.10 [0.00, 0.20]\t0.45 [0.35, 0.55]",
    "",
    "Table 2. Twin correlations and Falconer's heritability estimates",
    "Trait\trMZ\trDZ\tFalconer h2",
    "Extraversion\t0.52\t0.24\t0.22",
    "Agreeableness\t1.15\t0.30\t0.50",
  ].join("\n");
  const hits = scanTwinAceBounds(badTwin);
  assert.ok(hits.some((h) => /do not sum to 1/.test(h.label) && /Conscientiousness/.test(h.label)));
  assert.ok(hits.some((h) => /outside \[0, 1\]/.test(h.label) && /Openness/.test(h.label)));
  assert.ok(hits.some((h) => /outside its own CI/.test(h.label) && /Neuroticism/.test(h.label)));
  assert.ok(hits.some((h) => /Falconer heritability/.test(h.label) && /Extraversion/.test(h.label)));
  assert.ok(hits.some((h) => /Twin correlation r_MZ exceeds/.test(h.label)));
});

test("pers_twin_ace_bounds: 0 FPs on valid ACE/ADE/AE, percentage scale, path loadings, OpenMx negative boundary, GxE moderation, and cross-lagged tables (negative)", () => {
  const cleanTwin = [
    "Table 1. Standardized univariate ACE/AE twin models for Big Five traits",
    "Trait\ta 2\tc 2\te 2",
    "Extraversion\t.70*\t.00\t.30*",
    "Agreeableness\t.53*\t.24\t.23*",
    "Neuroticism (AE)\t.46*\t—\t.54*",
    "",
    "Table 2. Heritability variance percentages in twin sample",
    "Trait\tA (%)\tC (%)\tE (%)",
    "Openness\t52%\t8%\t40%",
    "",
    "Table 3. Standardized twin path loadings (a² + c² + e² = 1)",
    "Trait\tA\tC\tE",
    "Conscientiousness\t0.60\t0.00\t0.80",
    "",
    "Table 4. Unconstrained direct-symmetric OpenMx ACE model",
    "Trait\tA\tC|D\tE",
    "Aesthetic\t−0.03 [−0.31; 0.37]\t0.32 [0.05; 0.55]\t0.71 [0.63; 0.80]",
    "",
    "Table 5. Unstandardized G×E moderation model for callous-unemotional traits",
    "Model\tA\tA1\tC\tC1\tE\tE1",
    "ACE moderation\t0.67 [0.46, 0.88]\t−0.12 [−1.15, 0.92]\t−0.21 [−0.72, 0.30]\t0.72 [−1.00, 2.44]\t0.63 [0.53, 0.72]\t0.59 [0.00, 1.08]",
    "",
    "Table 6. Cross-lagged twin decomposition",
    "Component\tA\tE\tTotal phenotypic proportion",
    "Unique effects of wave 2 BMI (stability)\t0.51\t0.11\t0.62",
  ].join("\n");
  assert.equal(scanTwinAceBounds(cleanTwin).length, 0);
});

test("pers_facet_domain_composite: flags domain mean outside facet hull and Cauchy-Schwarz SD ceiling violations (positive)", () => {
  const badFacets = [
    "Table 2. BFI-2 domain and facet descriptives",
    "Trait\tMean (SD)\tr",
    "Conscientiousness\t3.61 (0.63)\t0.004",
    "Organization\t3.54 (0.82)\t-0.050",
    "Productiveness\t3.15 (0.76)\t0.033",
    "Responsibility\t3.39 (0.69)\t0.032",
    "Neuroticism\t3.17 (1.25)\t0.083",
    "Anxiety\t3.62 (0.75)\t0.057",
    "Depression\t2.93 (0.86)\t0.033",
    "Emotional Volatility\t2.99 (0.82)\t0.122",
    "Dark Triad\t36.00 (18.50)\t0.10",
    "Machiavellianism\t12.00 (4.00)\t0.08",
    "Narcissism\t13.00 (4.50)\t0.09",
    "Psychopathy\t11.00 (4.20)\t0.11",
  ].join("\n");
  const hits = scanFacetDomainComposite(badFacets);
  assert.ok(hits.some((h) => /Conscientiousness domain Mean contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Neuroticism average-domain SD exceeds/.test(h.label)));
  assert.ok(hits.some((h) => /Dark Triad summed-domain SD exceeds/.test(h.label)));
});

test("pers_facet_domain_composite: 0 FPs on valid average-scored, sum-scored, and T-score domain/facet tables (negative)", () => {
  const cleanFacets = [
    "Table 2. Valid BFI-2 domain and facet descriptives",
    "Trait\tMean (SD)",
    "Openness to Experience\t3.68 (0.59)",
    "Intellectual Curiosity\t3.85 (0.68)",
    "Aesthetic Sensitivity\t3.66 (0.81)",
    "Creative Imagination\t3.52 (0.73)",
    "Extraversion\t3.08 (0.68)",
    "Sociability\t2.90 (0.87)",
    "Assertiveness\t2.99 (0.83)",
    "Energy Level\t3.35 (0.76)",
    "",
    "Table 3. Valid sum-scored NEO-PI-R domain and facets",
    "Scale\tMean\tSD",
    "Neuroticism\t96.0\t22.4",
    "Anxiety\t17.2\t5.1",
    "Angry Hostility\t15.0\t4.8",
    "Depression\t16.4\t5.3",
    "Self-Consciousness\t16.1\t4.6",
    "Impulsiveness\t16.8\t4.5",
    "Vulnerability\t14.5\t4.2",
    "",
    "Table 4. Standardized T-score NEO-PI-R profile (M = 50, SD = 10)",
    "Scale\tMean\tSD",
    "Conscientiousness\t58.4\t10.2",
    "Competence\t52.0\t9.5",
    "Order\t53.0\t9.8",
    "Dutifulness\t54.0\t9.1",
  ].join("\n");
  assert.equal(scanFacetDomainComposite(cleanFacets).length, 0);
});

test("pers_likert_range_bounds: flags out-of-range Mean and Bhatia-Davis SD ceiling violations (positive)", () => {
  const badRange = [
    "Table 1. Descriptive statistics for personality and emotion scales (N = 420)",
    "Variable\tMean\tSD\tRange",
    "Adolescent empathy\t3.78\t0.76\t1–5",
    "Adolescent emotion regulation\t5.78\t0.70\t1–5",
    "",
    "Table 2. PROMIS Global Health item descriptives (N = 1000)",
    "Item\tMean (SD)\tRange",
    "Global04: mental health\t3.1 (1.0)\t1–5",
    "Global07: pain on average\t3.1 (2.7)\t1–5",
  ].join("\n");
  const hits = scanLikertRangeBounds(badRange);
  assert.equal(hits.length, 2);
  assert.ok(hits.some((h) => /Mean outside its reported \[1–5\]/.test(h.label)));
  assert.ok(hits.some((h) => /SD exceeds Bhatia–Davis ceiling/.test(h.label)));
});

test("pers_likert_range_bounds: 0 FPs on valid Likert ranges, IQR tables, and separate Min/Max tables (negative)", () => {
  const cleanRange = [
    "Table 1. Valid BFI-2 descriptives (N = 500)",
    "Variable\tMean\tSD\tRange",
    "Neuroticism\t2.94\t0.81\t1–5",
    "Extraversion\t3.41\t0.74\t1–5",
    "Openness\t3.82\t0.65\t1–5",
    "",
    "Table 2. Separate Min and Max columns (handled by sem_normality_bounds)",
    "Variable\tMean\tSD\tMin\tMax",
    "Trait X\t6.00\t1.00\t1\t5",
    "",
    "Table 3. Median (IQR) descriptive table",
    "Variable\tMean\tSD\tRange",
    "Scale A (median and IQR)\t6.00\t1.00\t2–4",
  ].join("\n");
  assert.equal(scanLikertRangeBounds(cleanRange).length, 0);
});

test("pers_profile_agreement_bounds: flags out-of-bounds r, CI errors, and reliability-correction direction flips (positive)", () => {
  const badProfile = [
    "Table 2. Self-other cross-observer profile agreement and reliability-corrected correlations",
    "Trait\tObserved r\t95% CI\tCorrected r",
    "Extraversion\t1.14\t[0.40, 0.65]\t0.62",
    "Agreeableness\t0.42\t[0.50, 0.62]\t0.51",
    "Conscientiousness\t0.48\t[0.35, 1.12]\t0.58",
    "Neuroticism\t0.55\t[0.44, 0.64]\t0.32",
    "Openness\t0.38\t[0.25, 0.49]\t-0.44",
  ].join("\n");
  const hits = scanProfileAgreementBounds(badProfile);
  assert.ok(hits.some((h) => /exceeds \|1\.0\|/.test(h.label) && /Extraversion/.test(h.label)));
  assert.ok(hits.some((h) => /outside its own CI/.test(h.label) && /Agreeableness/.test(h.label)));
  assert.ok(hits.some((h) => /extends beyond \[-1, 1\]/.test(h.label) && /Conscientiousness/.test(h.label)));
  assert.ok(hits.some((h) => /smaller than observed r/.test(h.label) && /Neuroticism/.test(h.label)));
  assert.ok(hits.some((h) => /flips sign/.test(h.label) && /Openness/.test(h.label)));
});

test("pers_profile_agreement_bounds: 0 FPs on valid self-other tables, Overall descriptive M(SD) tables, and ICC negative lower CI bounds (negative)", () => {
  const cleanProfile = [
    "Table 1. Self-other profile agreement correlations",
    "Trait\tOverall r\tDistinctive r\tObserved r\t95% CI\tCorrected r",
    "Extraversion\t0.64\t0.41\t0.48\t[0.38, 0.57]\t0.56",
    "Neuroticism\t0.58\t0.35\t0.40\t[0.29, 0.50]\t0.49",
    "",
    "Table 2. Descriptive Information of the Study Sample (Overall M (SD))",
    "Variable\tOverall\tAdolescents",
    "Singlehood satisfaction, M (SD)\t6.64 (2.33)\t6.93 (2.26)",
    "Extraversion, M (SD)\t3.36 (0.85)\t3.40 (0.86)",
    "",
    "Table 3. Cross-observer average-measures ICC",
    "Domain\tICC\t95% CI",
    "Item 4\t0.202\t−1.527 to 0.905",
  ].join("\n");
  assert.equal(scanProfileAgreementBounds(cleanProfile).length, 0);
});

test("pers_change_d_bounds: flags sign flips, identical-mean non-zero d, SD_change mismatches, and triangle-inequality violations (positive)", () => {
  const badChange = [
    "Table 4. Longitudinal mean-level personality change (T2 − T1)",
    "Trait\tT1 M (SD)\tT2 M (SD)\td",
    "Conscientiousness\t3.52 (0.67)\t3.28 (0.72)\t-0.42",
    "Openness\t3.26 (0.51)\t3.18 (0.49)\t-0.16",
    "Neuroticism\t3.10 (0.70)\t3.45 (0.70)\t-0.50",
    "Extraversion\t3.00 (0.80)\t3.00 (0.80)\t0.48",
    "Agreeableness\t3.20 (0.50)\t3.40 (0.90)\t2.80",
    "",
    "Table 5. Longitudinal change with printed SD_change",
    "Trait\tT1 M\tT1 SD\tT2 M\tT2 SD\tSD_change\td",
    "Honesty\t3.00\t0.60\t3.30\t0.60\t0.50\t1.95",
  ].join("\n");
  const hits = scanChangeDBounds(badChange);
  assert.ok(hits.some((h) => /sign contradicts/.test(h.label) && /Neuroticism/.test(h.label)));
  assert.ok(hits.some((h) => /identical T1\/T2 means/.test(h.label) && /Extraversion/.test(h.label)));
  assert.ok(hits.some((h) => /triangle-inequality ceiling/.test(h.label) && /Agreeableness/.test(h.label)));
  assert.ok(hits.some((h) => /contradicts T1\/T2 means and SDs/.test(h.label) && /Honesty/.test(h.label)));
});

test("pers_change_d_bounds: 0 FPs on valid signed longitudinal tables, high-stability d_z, and unsigned |d| ANOVA tables (negative)", () => {
  const cleanChange = [
    "Table 4. Observed changes in personality from T1 to T2.",
    "\tT1\t\tT2\t\td",
    "Trait\tM\tSD\tM\tSD\t",
    "Conscientiousness\t3.52\t0.67\t3.28\t0.72\t−0.42",
    "Neuroticism\t3.14\t0.79\t3.24\t0.80\t0.12",
    "NEO-FFI C\t40.20\t16.40\t44.50\t17.30\t0.93",
    "",
    "Table 3. Repeated measures ANOVA reporting unsigned Cohen's d",
    "Variable\tT1 M (SD)\tT2 M (SD)\tCohen's d",
    "Burden\t62.76 (9.59)\t58.45 (11.49)\t0.41",
    "Hope\t35.01 (4.12)\t36.57 (4.08)\t0.38",
    "Dysregulation\t87.95 (17.22)\t81.71 (14.33)\t0.39",
  ].join("\n");
  assert.equal(scanChangeDBounds(cleanChange).length, 0);
});

test("Mutation recall: 0% FP on clean baselines and 100% recall across all 6 personality psychology detectors", () => {
  const cleanBaselines = [
    [
      "Table 1. Circumplex SSM replay",
      "Scale\tPA\tBC\tDE\tFG\tHI\tJK\tLM\tNO\tElevation\tAmplitude\tDisplacement\tR2",
      "Dominance\t0.65\t0.53\t0.25\t-0.03\t-0.15\t-0.03\t0.25\t0.53\t0.25\t0.40\t90.0\t1.00",
    ].join("\n"),
    [
      "Table 2. Twin ACE model",
      "Trait\ta 2\tc 2\te 2",
      "Neuroticism\t0.42\t0.08\t0.50",
    ].join("\n"),
    [
      "Table 3. BFI-2 Domain and Facets",
      "Scale\tMean (SD)",
      "Conscientiousness\t3.36 (0.63)",
      "Organization\t3.54 (0.82)",
      "Productiveness\t3.15 (0.76)",
      "Responsibility\t3.39 (0.69)",
    ].join("\n"),
    [
      "Table 4. Likert Scale Descriptives (N = 300)",
      "Scale\tMean\tSD\tRange",
      "Empathy\t3.78\t0.76\t1–5",
    ].join("\n"),
    [
      "Table 5. Self-other profile agreement reliability-corrected correlations",
      "Trait\tObserved r\t95% CI\tCorrected r",
      "Extraversion\t0.48\t[0.38, 0.57]\t0.56",
    ].join("\n"),
    [
      "Table 6. Longitudinal change (T2 − T1)",
      "Trait\tT1 M (SD)\tT2 M (SD)\td",
      "Conscientiousness\t3.52 (0.67)\t3.28 (0.72)\t-0.42",
      "Openness\t3.26 (0.51)\t3.18 (0.49)\t-0.16",
      "Neuroticism\t3.14 (0.79)\t3.24 (0.80)\t0.12",
    ].join("\n"),
  ];
  for (const clean of cleanBaselines) {
    assert.equal(scanFieldPersonalityPsych(clean).length, 0);
  }

  const mutations = [
    {
      detector: "pers_circumplex_ssm",
      text: cleanBaselines[0].replace("\t0.25\t0.40\t90.0\t1.00", "\t0.62\t0.40\t90.0\t1.00"),
    },
    {
      detector: "pers_circumplex_ssm",
      text: cleanBaselines[0].replace("\t0.25\t0.40\t90.0\t1.00", "\t0.25\t0.40\t90.0\t0.55"),
    },
    {
      detector: "pers_twin_ace_bounds",
      text: cleanBaselines[1].replace("0.42\t0.08\t0.50", "0.42\t0.08\t0.25"),
    },
    {
      detector: "pers_twin_ace_bounds",
      text: "Table 2. Twin Falconer heritability\nTrait\trMZ\trDZ\tFalconer h2\nNeuroticism\t0.52\t0.24\t0.18",
    },
    {
      detector: "pers_facet_domain_composite",
      text: cleanBaselines[2].replace("3.36 (0.63)", "3.85 (0.63)"),
    },
    {
      detector: "pers_facet_domain_composite",
      text: cleanBaselines[2].replace("3.36 (0.63)", "3.36 (1.15)"),
    },
    {
      detector: "pers_likert_range_bounds",
      text: cleanBaselines[3].replace("3.78\t0.76", "5.78\t0.76"),
    },
    {
      detector: "pers_likert_range_bounds",
      text: cleanBaselines[3].replace("3.78\t0.76", "3.10\t2.70"),
    },
    {
      detector: "pers_profile_agreement_bounds",
      text: cleanBaselines[4].replace("0.48\t[0.38, 0.57]\t0.56", "0.48\t[0.52, 0.65]\t0.56"),
    },
    {
      detector: "pers_profile_agreement_bounds",
      text: cleanBaselines[4].replace("0.48\t[0.38, 0.57]\t0.56", "0.48\t[0.38, 0.57]\t0.30"),
    },
    {
      detector: "pers_change_d_bounds",
      text: cleanBaselines[5].replace("3.14 (0.79)\t3.24 (0.80)\t0.12", "3.14 (0.79)\t3.44 (0.80)\t-0.38"),
    },
    {
      detector: "pers_change_d_bounds",
      text: cleanBaselines[5].replace("3.26 (0.51)\t3.18 (0.49)\t-0.16", "3.26 (0.51)\t3.26 (0.49)\t0.42"),
    },
  ];
  let detected = 0;
  for (const m of mutations) {
    const hits = scanFieldPersonalityPsych(m.text);
    assert.ok(
      hits.some((h) => h.detector === m.detector),
      `Mutation missed for ${m.detector}`,
    );
    detected++;
  }
  assert.equal(detected, mutations.length);
});

test("logic-checks FP hardening: eliminates 126 verified FPs across 8 sub-detectors with 0 TP loss", () => {
  const cleanFps = [
    "Interaction term was significant (interaction p = 8.1 ×; 10–7). On the widest mixture (σ P = 1.197).",
    "Meta-accuracy correlations converted to d values were d r = 1.06 (Uber request); d r = 1.16 (drink request).",
    "Significantly predicted S-V (AOR: R1 = 1.178, R2 = 1.124) and M2 (R1=41/80, R2=75/80).",
    "Increased risk of developing AKI (OR, 95% CI: 7.830, 6.123–10.130, p < 0.05).",
    "In both samples (N = 2,532 and N = 3,291), F(2, 2529) = 26.24, p < .001.",
    "One-month unadjusted survival for the cohort was 96% (96% women, 96% men). Class 1 had 83.0% women whilst Class 2 had 49.2% men. Gender gap (boys: 92.59%, girls: 97.62%; χ² = 2.258).",
    "Assuming SD of 5 based on previous literature, 24 26 to detect a clinical difference (1.5 points) 30 between arms with 25% attrition.",
    "Swear words\t−0.146\t0.000\t−0.183\t−0.109\nRisk\t−0.146\t0.000\t−0.183\t−0.109",
    "Three-factor\t474.106\t186\t0.969\t0.965\t0.046\t0.058 [0.052, 0.065]\nHigher-order\t474.106\t186\t0.969\t0.965\t0.046\t0.058 [0.052, 0.065]",
    "Epsilon squared\t0.099\t0.069\t0.132\t0.134\t0.097\t0.173\nFixed-effect omega squared\t0.099\t0.069\t0.132\t0.134\t0.097\t0.173",
    "Curiosity\t.79\tSelf-Discipline\t.79\tCreativity\t.81\tTrust\t.82\nKindness\t.79\tAngry Hostility\t.79\tGreed Avoid\t.81\tOrder\t.82",
    "12\t20\tTE\t0.01%\t0.00%\t0.00%\t0.00%\n12\t20\tCG\t0.01%\t0.00%\t0.00%\t0.00%",
    "AI → BCS\tDirect\t0.2326\t0.0403\t5.7708\t<0.001\t[0.1529, 0.3126]\n—\tAI → BCS\t0.2326\t0.0403\t5.7708\t<0.001\t[0.1529, 0.3126]\t—",
  ].join("\n");
  assert.equal(runLogicChecks(cleanFps).length, 0);

  const preservedTps = [
    "Direct effect on NSSI (β = -0.02, p = -0.15, 95% CI: −0.34, 0.29).",
    "Consumer emotions [F(1,113) = 1.80, p = 1.18].",
    "Main effect of session was not significant (p = 4.14).",
    "Effect sizes were similar for students (r = 1.31, p < 0.01).",
    "Study 1 recruited N = 200 adults and Study 2 recruited N = 250 adults. Across both samples, t(950) = 2.41, p = 0.016.",
    "The scale demonstrated significant discrimination (AUC = 85, p < .001, 95% CI: .77, .93).",
    "The cohort was 64.0% male and 48.0% female.",
    "A minimum sample size of 100 participants is required for EFA. Considering an anticipated attrition rate of 20.00%, at least 120 participants were necessary.",
    "AIC\t4621.763\t1875.429\t4412.355\t1863.381\nBIC\t4621.763\t1875.429\t4412.355\t1863.381",
  ].join("\n");
  const tpHits = runLogicChecks(preservedTps);
  assert.ok(tpHits.some((h) => h.reported === "p = -0.15"));
  assert.ok(tpHits.some((h) => h.reported === "p = 1.18"));
  assert.ok(tpHits.some((h) => h.reported === "p = 4.14"));
  assert.ok(tpHits.some((h) => h.reported === "r = 1.31"));
  assert.ok(tpHits.some((h) => h.detector === "sample_size_drift"));
  assert.ok(tpHits.some((h) => h.reported === "AUC = 85"));
  assert.ok(tpHits.some((h) => h.detector === "percentage_sum_overflow"));
  assert.ok(tpHits.some((h) => h.detector === "attrition_inflation"));
  assert.ok(tpHits.some((h) => h.detector === "duplicate_numeric_row"));
});

test("field-personality-psych: pure MIT TypeScript hygiene and end-to-end audit.ts wiring", async () => {
  const srcPath = path.resolve("src/lib/forensics/field-personality-psych.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+.*from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.ok(imports.length > 0);
  assert.ok(imports.every((imp) => imp?.startsWith(".")));
  assert.equal(/^\s*\/\//m.test(src), false);
  assert.equal(/\/\*/.test(src), false);
  assert.equal(scanFieldPersonalityPsych("").length, 0);

  const report = await runDeterministicAudit(
    "Table 1. Structural parameters in IIP-C space.\nScale\tElevation\tAmplitude\tAngular displacement\tR 2\nLPFS-BF 2.0 total score\t45 [0.35, 0.53]\t0.09 [0.02, 0.19]\t121.9 [63.0, 206.9]\t0.82",
  );
  assert.equal(report.coverage.detectorErrors.length, 0);
  assert.ok(report.advancedChecks.some((h) => h.detector === "pers_circumplex_ssm"));
});
