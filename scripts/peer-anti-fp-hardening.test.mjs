import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const {
  parseTablesFromText,
  scanBayesDiagnosticTables,
  scanCorrelationMatrices,
  scanRct2x2Tables,
  scanSummaryTableChiSquare,
} = tsReq("../src/lib/forensics/clinical-tables.ts");
const { decimalPlacesOf, halfUlpOf } = tsReq("../src/lib/forensics/hussey-forensics.ts");
const { scanEffectTToDR } = tsReq("../src/lib/forensics/psychometrics-wave14-effects.ts");
const { scanSobelReplay } = tsReq("../src/lib/forensics/psychometrics-wave8-preacher.ts");
const { assessPdfTextDecodability } = tsReq("../src/lib/forensics/pdf-extract.ts");
const { stripTitleMarkup } = tsReq("../src/lib/forensics/paper-fetch.ts");
const { runAntiFalsePositivePreflight } = tsReq("../src/lib/forensics/anti-fp.ts");
const { analyzeSheets, buildDemoWorkbook } = tsReq("../src/lib/forensics/spreadsheet.ts");
const {
  auditReplicationScript,
  preprocessStataSource,
} = tsReq("../src/lib/forensics/replication-sensitivity.ts");

test("1. CV_DIAG_TABLE_RE suppresses true k-fold CV while preserving fold-change / dilution / risk captions", () => {
  const cvTableText = [
    "Table 1. Diagnostic performance under 5-fold cross-validation",
    "Model\tSensitivity\tSpecificity\tAccuracy",
    "Model A\t80.0%\t85.0%\t94.0%",
  ].join("\n");
  assert.equal(scanBayesDiagnosticTables(parseTablesFromText(cvTableText)).length, 0);

  const foldHigherText = [
    "Table 2. Diagnostic accuracy in cohort with 10-fold higher risk and 4-fold dilution",
    "Model\tSensitivity\tSpecificity\tAccuracy",
    "Model B\t80.0%\t85.0%\t94.0%",
  ].join("\n");
  const hits = scanBayesDiagnosticTables(parseTablesFromText(foldHigherText));
  assert.ok(hits.length >= 1, "Fold-change caption must not be mistaken for k-fold CV");

  const decimalFoldText = [
    "Table 3. Assay evaluated at 1.5-fold enrichment",
    "Model\tSensitivity\tSpecificity\tAccuracy",
    "Model C\t80.0%\t85.0%\t94.0%",
  ].join("\n");
  assert.ok(scanBayesDiagnosticTables(parseTablesFromText(decimalFoldText)).length >= 1);
});

test("2. extractIndependentArms handles Total/Overall column, Combined-therapy 3-arm guard, named vs P header, spanned header, and multi-P scoping", () => {
  // 2a. Total column whose N and counts add up is dropped, catching real Drug A vs Drug B contradiction
  const withTotal = [
    "Table 1. Clinical outcomes",
    "Outcome\tTotal (n=100)\tDrug A (n=50)\tDrug B (n=50)\tP value",
    "Event 1\t50 (50.0%)\t25 (50.0%)\t25 (50.0%)\t1.00",
    "Event 2\t30 (30.0%)\t15 (30.0%)\t15 (30.0%)\t0.001",
  ].join("\n");
  const totalHits = scanRct2x2Tables(parseTablesFromText(withTotal));
  assert.equal(totalHits.length, 1);
  assert.match(totalHits[0]?.excerpt ?? "", /Event 2/);

  // 2b. Same Total column works in scanSummaryTableChiSquare
  const chi2WithTotal = [
    "Table 2. Chi-square outcomes",
    "Outcome\tOverall (n=100)\tDrug A (n=50)\tDrug B (n=50)\tχ²",
    "Event 1\t50 (50.0%)\t25 (50.0%)\t25 (50.0%)\t0.00",
    "Event 2\t40 (40.0%)\t20 (40.0%)\t20 (40.0%)\t14.50",
  ].join("\n");
  const chi2Hits = scanSummaryTableChiSquare(parseTablesFromText(chi2WithTotal));
  assert.equal(chi2Hits.length, 1);
  assert.match(chi2Hits[0]?.excerpt ?? "", /Event 2/);

  // 2c. 3-arm trial where "Combined therapy (n=100)" is a third arm whose counts do NOT sum Drug A + Drug B -> 0 FPs
  const threeArmCombined = [
    "Table 3. Three-arm trial",
    "Outcome\tCombined therapy (n=100)\tDrug A (n=50)\tDrug B (n=50)\tP value",
    "Event 1\t70 (70.0%)\t10 (20.0%)\t12 (24.0%)\t0.001",
    "Event 2\t65 (65.0%)\t15 (30.0%)\t15 (30.0%)\t0.001",
  ].join("\n");
  assert.equal(scanRct2x2Tables(parseTablesFromText(threeArmCombined)).length, 0);

  // 2d. Named pairwise P header "P (Drug A vs Drug B)" selects those 2 arms among 3 arms
  const namedPair = [
    "Table 4. Pairwise comparison",
    "Outcome\tDrug A (n=50)\tDrug B (n=50)\tPlacebo (n=50)\tP (Drug A vs Drug B)",
    "Event 1\t25 (50.0%)\t25 (50.0%)\t10 (20.0%)\t1.00",
    "Event 2\t20 (40.0%)\t20 (40.0%)\t5 (10.0%)\t0.001",
  ].join("\n");
  const namedHits = scanRct2x2Tables(parseTablesFromText(namedPair));
  assert.equal(namedHits.length, 1);
  assert.match(namedHits[0]?.excerpt ?? "", /Event 2/);

  // 2e. Spanned identical header over two subcolumns ("Derivation (n = 1566)") -> 0 FPs
  const spannedHeader = [
    "Table 5. Derivation cohort",
    "Characteristic\tDerivation (n = 1566)\tDerivation (n = 1566)\tP value",
    "Metric\tTotal, No.\tNo. (%)\t",
    "Event 1\t500 (31.9%)\t500 (31.9%)\t0.001",
  ].join("\n");
  assert.equal(scanRct2x2Tables(parseTablesFromText(spannedHeader)).length, 0);

  // 2f. Multi-P side-by-side table scopes candidate arms left of first P column
  const multiPanelP = [
    "Table 6. Side-by-side cohort outcomes",
    "Outcome\tCohort 1 A (n=50)\tCohort 1 B (n=50)\tP value\tCohort 2 A (n=60)\tCohort 2 B (n=60)\tP value",
    "Event 1\t25 (50.0%)\t25 (50.0%)\t1.00\t30 (50.0%)\t10 (16.7%)\t0.001",
    "Event 2\t20 (40.0%)\t20 (40.0%)\t0.001\t35 (58.3%)\t12 (20.0%)\t0.001",
  ].join("\n");
  const multiHits = scanRct2x2Tables(parseTablesFromText(multiPanelP));
  assert.equal(multiHits.length, 1);
  assert.match(multiHits[0]?.excerpt ?? "", /Event 2/);
});

test("3. Correlation matrix disattenuation excludes composite/total subscales, supports mixed demographic diagonals, and includes multi-error caution on singleSignFlipFix", () => {
  // 3a. Shared-item composite/total score alongside subscales must NOT trigger disattenuated PSD FP
  const compositeMatrix = [
    "Table 1. Intercorrelations with Cronbach's alpha on diagonal",
    "Variable\t1\t2\t3\t4",
    "1. Anxiety Total\t0.70\t0.82\t0.80\t0.78",
    "2. Somatic\t0.82\t0.70\t0.50\t0.48",
    "3. Cognitive\t0.80\t0.50\t0.70\t0.52",
    "4. Avoidance\t0.78\t0.48\t0.52\t0.70",
  ].join("\n");
  assert.equal(scanCorrelationMatrices(parseTablesFromText(compositeMatrix)).length, 0);

  // 3b. Mixed demographic diagonal (3 reliabilities + 1 demographic variable with 1.00 or —) catches impossible disattenuation
  const mixedDemoMatrix = [
    "Table 2. Scale correlations with Cronbach's alpha on diagonal",
    "Variable\t1\t2\t3\t4",
    "1. Scale A\t0.65\t0.78\t0.20\t0.10",
    "2. Scale B\t0.78\t0.65\t0.25\t0.12",
    "3. Scale C\t0.20\t0.25\t0.82\t0.08",
    "4. Age\t0.10\t0.12\t0.08\t—",
  ].join("\n");
  const disattHits = scanCorrelationMatrices(parseTablesFromText(mixedDemoMatrix));
  assert.equal(disattHits.length, 1);
  assert.match(disattHits[0]?.label ?? "", /disattenuated/i);

  // 3c. Single sign-flip localization includes multi-error caution
  const signFlipMatrix = [
    "Table 3. Pearson correlation matrix",
    "Variable\t1\t2\t3\t4",
    "1. V1\t1.00\t0.85\t0.85\t0.20",
    "2. V2\t0.85\t1.00\t-0.85\t0.20",
    "3. V3\t0.85\t-0.85\t1.00\t0.20",
    "4. V4\t0.20\t0.20\t0.20\t1.00",
  ].join("\n");
  const psdHits = scanCorrelationMatrices(parseTablesFromText(signFlipMatrix));
  assert.equal(psdHits.length, 1);
  assert.match(psdHits[0]?.explanation ?? "", /assumes a single sign-flip error/i);
  assert.match(psdHits[0]?.explanation ?? "", /multiple signs/i);
});

test("4. Excel IEEE-754 false-precision guard normalizes >15 significant digits in decimalPlacesOf and halfUlpOf", () => {
  assert.equal(decimalPlacesOf("0.28999999999999998"), 2);
  assert.equal(halfUlpOf("0.28999999999999998"), 0.005);
  assert.equal(decimalPlacesOf("0.15000000000000002"), 2);
  assert.equal(halfUlpOf("0.15000000000000002"), 0.005);
  assert.equal(decimalPlacesOf("0.30000000000000004"), 1);
  assert.equal(halfUlpOf("0.30000000000000004"), 0.05);
  assert.equal(decimalPlacesOf("1.0000000000000002"), 0);
  // Intentional trailing zeros with <=15 sig digits are preserved
  assert.equal(decimalPlacesOf("0.50"), 2);
  assert.equal(decimalPlacesOf("0.290"), 3);
  assert.ok(decimalPlacesOf("0.123456789012345678") <= 15);
});

test("5. psychometrics-wave14-effects suppresses unequal-SD d inside recalc envelope while flagging explicit Student's t and outside-envelope TPs", () => {
  // n1=20, n2=80, df=98, t=2.50: equal-SD d=0.625, unequal-SD envelope ~ [0.309, 1.270]
  const insideEnvelopeUnspecified =
    "Comparing groups with n1 = 20 and n2 = 80 yielded t(98) = 2.50, p = .014, Cohen's d = 0.85.";
  assert.equal(scanEffectTToDR(insideEnvelopeUnspecified).length, 0);

  // Explicit Student's t / pooled SD still flags d = 0.85
  const explicitStudent =
    "An independent Student's t-test with pooled SD (n1 = 20 and n2 = 80) gave t(98) = 2.50, p = .014, Cohen's d = 0.85.";
  assert.equal(scanEffectTToDR(explicitStudent).length, 1);

  // Outside the entire unequal-SD envelope (d = 1.80 > 1.270) still flags even without Student's t mention
  const outsideEnvelope =
    "Comparing groups with n1 = 20 and n2 = 80 yielded t(98) = 2.50, p = .014, Cohen's d = 1.80.";
  assert.equal(scanEffectTToDR(outsideEnvelope).length, 1);

  // Equal n1 = n2 still flags (envelope collapses to exact formula)
  const equalNBad =
    "With n1 = 30 and n2 = 30, independent t(58) = 2.50, p = .015, Cohen's d = 0.95.";
  assert.equal(scanEffectTToDR(equalNBad).length, 1);
});

test("6. scanSobelReplay skips bootstrapped / PROCESS macro indirect effects while still flagging pure Sobel contradictions", () => {
  const bootstrappedProse = [
    "Using the PROCESS macro with 5,000 bootstrapped samples (bias-corrected 95% CI), the Sobel test gave z = 2.40, p = 0.085.",
    "Indirect mediation via percentile CI resampling showed Sobel test a = 0.45, SE_a = 0.08, b = 0.36, SE_b = 0.06, z = 1.80.",
    "Monte Carlo CI confirmation: Sobel z = 3.10, p = 0.090.",
  ].join("\n\n");
  assert.equal(scanSobelReplay(bootstrappedProse).length, 0);

  const realSobelBug =
    "The normal-theory Sobel test indicated significant mediation (Sobel z = 4.25, p = 0.142).";
  const hits = scanSobelReplay(realSobelBug);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.severity, "CRITICAL");
});

test("7. assessPdfTextDecodability detects garbled ToUnicode CMap text layers without false-flagging clean or short text", () => {
  const garbled = "\uE001\uFFFD\u0007".repeat(80) + "NormalWord".repeat(25);
  const resGarbled = assessPdfTextDecodability(garbled);
  assert.equal(resGarbled.garbledTextLayer, true);
  assert.ok(resGarbled.nonWhitespaceCount >= 200);
  assert.ok(resGarbled.undecodableCharRatio >= 0.2);

  // Short text (< 200 non-whitespace chars) is not flagged
  const shortGarbled = "\uFFFD".repeat(50) + "abc".repeat(10);
  const resShort = assessPdfTextDecodability(shortGarbled);
  assert.equal(resShort.garbledTextLayer, false);

  // Clean scientific text with Greek/math symbols and whitespace is not flagged
  const cleanText =
    "The α = 0.05 threshold yielded β = 0.42 ± 0.08 (p < 0.001) across N = 450 participants. ".repeat(
      10,
    );
  const resClean = assessPdfTextDecodability(cleanText);
  assert.equal(resClean.garbledTextLayer, false);
  assert.equal(resClean.undecodableCharRatio, 0);
});

test("8. stripTitleMarkup cleans MathML/JATS/HTML title tags while preserving p < 0.05 and <T> cells", () => {
  const mathmlTitle =
    'Observation of<mml:math xmlns:mml="http://www.w3.org/1998/Math/MathML"><mml:semantics><mml:mi>X</mml:mi><mml:msub><mml:mi>c</mml:mi><mml:mn>2</mml:mn></mml:msub><mml:annotation encoding="application/x-tex">X_{c2}</mml:annotation></mml:semantics></mml:math>decay in <jats:italic>B</jats:italic> mesons';
  assert.equal(stripTitleMarkup(mathmlTitle), "Observation of Xc2 decay in B mesons");

  const htmlTitle = "Effects of <i>in vitro</i> H<sub>2</sub>O<sub>2</sub> &amp; Ca<sup>2+</sup>";
  assert.equal(stripTitleMarkup(htmlTitle), "Effects of in vitro H2O2 & Ca2+");

  const preservedTitle = "Why p &lt; 0.05 matters in &lt;T&gt; cells &amp; NK populations";
  assert.equal(
    stripTitleMarkup(preservedTitle),
    "Why p < 0.05 matters in <T> cells & NK populations",
  );
});

test("9. anti-fp enforces severity-scope invariant and warns on pre-transformed image crops", async () => {
  const base = {
    lens: "Math / Tables",
    location: "Table 2, row 4",
    summary: "Reported ratio differs from printed counts.",
    competingExplanationsTested: ["Checked rounding intervals and exact Fisher/chi2 variants."],
  };

  const critPeripheral = await runAntiFalsePositivePreflight(
    { ...base, severity: "CRITICAL", scope: "peripheral" },
    null,
    { skipNetwork: true },
  );
  assert.equal(critPeripheral.status, "BLOCK_LIKELY_FP");
  assert.ok(critPeripheral.blockers.some((b) => b.id === "severity-scope-invariant"));

  const critMinor = await runAntiFalsePositivePreflight(
    { ...base, severity: "CRITICAL", scope: "minor_reporting_error" },
    null,
    { skipNetwork: true },
  );
  assert.equal(critMinor.status, "BLOCK_LIKELY_FP");
  assert.ok(critMinor.blockers.some((b) => b.id === "severity-scope-invariant"));

  const highMinor = await runAntiFalsePositivePreflight(
    { ...base, severity: "HIGH", scope: "minor_reporting_error" },
    null,
    { skipNetwork: true },
  );
  assert.equal(highMinor.status, "WARN_CHECK_CONTEXT");
  assert.ok(highMinor.warnings.some((w) => w.id === "severity-scope-invariant"));

  const critCentral = await runAntiFalsePositivePreflight(
    { ...base, severity: "CRITICAL", scope: "central" },
    null,
    { skipNetwork: true },
  );
  assert.equal(critCentral.status, "PASS");
  assert.ok(critCentral.passed.some((p) => p.id === "severity-scope-invariant"));

  const preTransformed = await runAntiFalsePositivePreflight(
    {
      lens: "Image / Blot",
      location: "Figure 3B vs 3C",
      summary: "Panel 3C crop was rotated 180 degrees for comparison against Panel 3B.",
      competingExplanationsTested: ["Checked caption for shared control disclosure; none present."],
    },
    null,
    { skipNetwork: true },
  );
  assert.ok(preTransformed.warnings.some((w) => w.id === "pre-transformed-image-crop"));

  const verbatimImage = await runAntiFalsePositivePreflight(
    {
      lens: "Image / Blot",
      location: "Figure 3B vs 3C",
      summary: "Panel 3C in the published figure appears rotated 90 degrees relative to Panel 3B.",
      competingExplanationsTested: ["Checked caption for shared control disclosure; none present."],
    },
    null,
    { skipNetwork: true },
  );
  assert.ok(!verbatimImage.warnings.some((w) => w.id === "pre-transformed-image-crop"));
});

test("10. spreadsheet suppresses normalized asymmetry, prefix/suffix derived headers, and replication comparison headers while keeping demo XPS/CV TPs", () => {
  const n = 36;
  const raw = Array.from({ length: n }, (_, i) =>
    Number((50 + 12 * Math.sin(i * 0.45) + ((i * 7) % 11) * 0.9).toFixed(5)),
  );
  const m = raw.reduce((a, b) => a + b, 0) / n;
  const s = Math.sqrt(raw.reduce((a, v) => a + (v - m) ** 2, 0) / (n - 1));
  const mn = Math.min(...raw);
  const mx = Math.max(...raw);
  const zScored = raw.map((v) => Number(((v - m) / s).toFixed(6)));
  const centered = raw.map((v) => Number((v - m).toFixed(6)));
  const minMax = raw.map((v) => Number(((v - mn) / (mx - mn)).toFixed(6)));
  const scaled = raw.map((v) => Number((v * 1.25 + 3.5).toFixed(5)));

  // 10a. Normalized vs unnormalized asymmetry (z-scored, zero-centered, min-max [0,1]) -> 0 findings each
  for (const [label, transformed] of [
    ["ZScored", zScored],
    ["Centered", centered],
    ["MinMax", minMax],
  ]) {
    const normReport = analyzeSheets(
      [
        {
          name: label,
          rows: [
            ["OutcomeA", "OutcomeB"],
            ...raw.map((v, i) => [v, transformed[i]]),
          ],
        },
      ],
      `${label}.csv`,
    );
    assert.equal(normReport.findings.length, 0, `Raw vs ${label} should produce 0 findings`);
  }

  // 10b. Prefix/suffix derived headers (score vs score_std; score vs raw_score) -> 0 findings each
  const prefixReport = analyzeSheets(
    [
      {
        name: "DerivedPrefix",
        rows: [
          ["score", "score_std"],
          ...raw.map((v, i) => [v, scaled[i]]),
        ],
      },
    ],
    "derived_prefix.csv",
  );
  assert.equal(prefixReport.findings.length, 0);

  const suffixReport = analyzeSheets(
    [
      {
        name: "DerivedSuffix",
        rows: [
          ["score", "raw_score"],
          ...raw.map((v) => [v, v + 10]),
        ],
      },
    ],
    "derived_suffix.csv",
  );
  assert.equal(suffixReport.findings.length, 0);

  // 10c. Replication comparison headers -> 0 findings
  const replReport = analyzeSheets(
    [
      {
        name: "Replication",
        rows: [
          ["Original", "Replicated", "Published", "Reproduced", "Observed", "Predicted"],
          ...raw.map((v, i) => [v, v, v, v, v, scaled[i]]),
        ],
      },
    ],
    "replication.csv",
  );
  assert.equal(replReport.findings.length, 0);

  // 10d. Demo XPS & CV workbooks and distinct unnormalized columns still flag TPs
  assert.ok(
    analyzeSheets(buildDemoWorkbook("xps"), "demo_xps.xlsx").findings.some(
      (f) => f.kind === "constant_offset",
    ),
  );
  assert.ok(
    analyzeSheets(buildDemoWorkbook("cv"), "demo_cv.xlsx").findings.some(
      (f) => f.kind === "affine_scaling",
    ),
  );
  const distinctReport = analyzeSheets(
    [
      {
        name: "Distinct",
        rows: [
          ["Sample A", "Sample B"],
          ...raw.map((v, i) => [v, scaled[i]]),
        ],
      },
    ],
    "distinct.csv",
  );
  assert.ok(distinctReport.findings.some((f) => f.kind === "affine_scaling"));
});

test("11. replication-sensitivity Stata preprocessor strips /* */ block comments and joins /// continuations with exact line numbers", () => {
  const commentedOut = [
    "version 18",
    "/*",
    ". reg y x",
    "# invalid heading inside block comment",
    'use "/Users/alice/old.dta", clear',
    "xtmixed y x || id:",
    "*/",
    'use "data/clean.dta", clear // previously "/Users/alice/old.dta"',
    'copy "https://example.org/data.dta" "data/dl.dta"',
  ].join("\n");
  const cleanDiags = auditReplicationScript({ path: "code/clean.do", content: commentedOut });
  assert.equal(cleanDiags.length, 0);

  const continued = [
    "version 18",
    "rdrobust y x, ///",
    "    c(0) ///",
    "    bwselect(CCT)",
    'cd ""',
  ].join("\n");
  const preprocessed = preprocessStataSource(continued).split("\n");
  assert.equal(preprocessed.length, 5);
  assert.match(preprocessed[1] ?? "", /rdrobust.*bwselect\(CCT\)/);
  assert.equal(preprocessed[2], "");
  assert.equal(preprocessed[3], "");
  assert.equal(preprocessed[4], 'cd ""');

  const contDiags = auditReplicationScript({ path: "code/continued.do", content: continued });
  const rdDiag = contDiags.find((d) => d.checkType === "reproai_stata_rdrobust_deprecated_bw");
  const cdDiag = contDiags.find((d) => d.checkType === "reproai_stata_empty_cd");
  assert.ok(rdDiag, "Joined /// continuation must detect deprecated rdrobust bwselect(CCT)");
  assert.equal(rdDiag.line, 2);
  assert.ok(cdDiag, "Subsequent statement must retain exact line number");
  assert.equal(cdDiag.line, 5);
});
