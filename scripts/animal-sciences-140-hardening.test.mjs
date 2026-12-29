import test from "node:test";
import assert from "node:assert/strict";
import { require as tsRequire } from "./load-engine.mjs";

const { scanMediationProduct } = tsRequire("../src/lib/forensics/psychometrics-wave8-preacher.ts");
const { scanMlIcReplay } = tsRequire("../src/lib/forensics/psychometrics-wave6.ts");
const { scanNetworkDensity } = tsRequire("../src/lib/forensics/psychometrics-wave10-borsboom.ts");
const { scanMolbioReagentCelllineCheck } = tsRequire("../src/lib/forensics/field-molbio-struct.ts");
const {
  parseTablesFromText,
  scanWbcDifferentialSums,
  scanNegativeRSquaredTables,
  scanProseRatioCiBounds,
  scanClinicalAndMatrixTables,
} = tsRequire("../src/lib/forensics/clinical-tables.ts");
const { scanNumbers } = tsRequire("../src/lib/forensics/numbers.ts");
const { runLogicChecks } = tsRequire("../src/lib/forensics/logic-checks.ts");
const { scanEngChemeReactorBalance } = tsRequire("../src/lib/forensics/field-ee-cheme-sys.ts");

test("1. psych_mediation_product: suppresses Tukey ANOVA superscript lines (a/b/ab) while preserving real mediation product bugs", () => {
  const tukeyAnova = [
    "In Chapter 1 we note that cytokines mediate indirect immune responses.",
    "",
    "Table 3.7 Effect of dietary treatment on pig ADG (means with different superscripts differ, Tukey P < 0.05).",
    "Item\tControl\tLow\tMed\tHigh\tSEM\tP-value",
    "\ta\tb\tab\ta\t\t",
    "Low BW\t0.97\t0.92\t0.89\t0.88\t0.02\t0.041",
    "\ta\tb\tab\tb\t\t",
    "Acetate\t82.3\t102.8\t110.4\t98.5\t3.01\t<0.001",
    "\ta\tb\tab\t\t\t",
    "ME:DE\t0.88\t0.86\t0.84\t0.77\t0.008\t<0.01",
  ].join("\n");
  assert.equal(scanMediationProduct(tukeyAnova).length, 0);

  const realMediation = [
    "Table 2. Linear mediation analysis of stress on burnout via coping (PROCESS model 4).",
    "Outcome\tPath a\tPath b\ta × b\tSE",
    "Burnout\t0.40\t0.50\t0.65\t0.05",
  ].join("\n");
  const hits = scanMediationProduct(realMediation);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detector, "psych_mediation_product");

  const bareHeaderMediation = [
    "Table 3. Mediation analysis showing indirect effect of leadership on retention.",
    "Model\ta\tb\tab\t95% CI",
    "M1\t0.40\t0.50\t0.65\t[0.45, 0.85]",
  ].join("\n");
  assert.equal(scanMediationProduct(bareHeaderMediation).length, 1);
});

test("2. molbio_reagent_cellline_check: strips space-separated F/R primer prefixes while still flagging genuine non-IUPAC bases", () => {
  const spacePrefixedPrimers = [
    "Table 3.1 Primers used for porcine RT-qPCR.",
    "Gene\tPrimer sequence (5'-3')\tLength (bp)",
    "IL6\tF GGAAATGTCGAGGCTGTGCAGATT\t24",
    "COX2\tF AAGCGAGGACCAGCTTTCACCAAA\t24",
    "ITGA3\tR ATCATTTGCGAGCTGGGGAAC\t21",
  ].join("\n");
  const fpHits = scanMolbioReagentCelllineCheck(spacePrefixedPrimers).filter((f) =>
    f.id.startsWith("molbio-oligo-iupac"),
  );
  assert.equal(fpHits.length, 0);

  const genuineBadBase = [
    "Table 3.2 Primers used for porcine RT-qPCR.",
    "Gene\tPrimer sequence (5'-3')",
    "IL6\tF GGAAATGTCGAGZCTGTGCAGATT",
  ].join("\n");
  const tpHits = scanMolbioReagentCelllineCheck(genuineBadBase).filter((f) =>
    f.id.startsWith("molbio-oligo-iupac"),
  );
  assert.equal(tpHits.length, 1);
});

test("3. psych_ml_ic_replay: aligns R anova(null, full) tables with missing Model header or extra blank tab while catching true AIC/deviance errors", () => {
  const rAnovaNoModelHdr = [
    "Table S3 Likelihood ratio test comparing null and full GLMM.",
    "npar\tAIC\tBIC\tlogLik\tdeviance\tChisq\tDf\tPr(>Chisq)",
    "Null\t11\t303.16\t336.64\t-140.58\t281.16",
    "Full\t14\t307.06\t349.67\t-139.53\t279.06\t2.098\t3\t0.552",
  ].join("\n");
  assert.equal(scanMlIcReplay(rAnovaNoModelHdr).length, 0);

  const rAnovaExtraBlankTab = [
    "Table S4 Likelihood ratio test comparing null and full GLMM.",
    "Model\tnpar\tAIC\tBIC\t\tlogLik\tdeviance\tChisq\tDf\tPr(>Chisq)",
    "Null\t11\t303.16\t336.64\t-140.58\t281.16",
    "Full\t14\t307.06\t349.67\t-139.53\t279.06\t2.098\t3\t0.552",
  ].join("\n");
  assert.equal(scanMlIcReplay(rAnovaExtraBlankTab).length, 0);

  const realIcError = [
    "Table 4 Model fit statistics.",
    "Model\tnpar\tAIC\tBIC\tlogLik\tdeviance",
    "M1\t10\t520.00\t550.00\t-200.00\t400.00",
  ].join("\n");
  const hits = scanMlIcReplay(realIcError);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detector, "psych_ml_ic_replay");
});

test("4. psych_network_density: skips Cytoscape multigraph tables with Multi-edge node pairs while preserving simple-graph density checks", () => {
  const cytoscapeMultigraph = [
    "Table 1 Topological parameters of microbial co-occurrence network analysis.",
    "Parameter\tC1\tC2\tC3",
    "Number of nodes\t325\t239\t264",
    "Number of edges\t3349\t2874\t3194",
    "Multi-edge node pairs\t778\t628\t756",
    "Network density\t0.041\t0.069\t0.058",
  ].join("\n");
  assert.equal(scanNetworkDensity(cytoscapeMultigraph).length, 0);

  const realSimpleNetwork = [
    "Table 2 Symptom network density summary (EBICglasso).",
    "Parameter\tBaseline",
    "Number of nodes\t20",
    "Number of edges\t95",
    "Network density\t0.850",
  ].join("\n");
  assert.equal(scanNetworkDensity(realSimpleNetwork).length, 1);
});

test("5. clinical_tables scanWbcDifferentialSums: skips n and Reference Interval columns while catching broken differential means", () => {
  const refIntervalTable = [
    "Table 1 Haematological reference intervals in piglets.",
    "Parameter\tP5 n\tP5 RI lower\tP5 mean\tP30 n",
    "Neutrophils (%)\t60\t22.77\t55.10\t63",
    "Lymphocytes (%)\t60\t33.45\t38.20\t64",
    "Eosinophils (%)\t57\t0.00\t0.80\t64",
    "Monocytes (%)\t59\t1.10\t3.70\t64",
    "Basophils (%)\t60\t0.00\t0.23\t63",
  ].join("\n");
  assert.equal(scanWbcDifferentialSums(parseTablesFromText(refIntervalTable)).length, 0);

  const brokenWbcTable = [
    "Table 2 Leukocyte differential.",
    "Parameter\tControl\tTreated",
    "Neutrophils (%)\t55.0\t40.0",
    "Lymphocytes (%)\t35.0\t25.0",
    "Eosinophils (%)\t2.0\t2.0",
    "Monocytes (%)\t7.0\t5.0",
    "Basophils (%)\t1.0\t1.0",
  ].join("\n");
  const hits = scanWbcDifferentialSums(parseTablesFromText(brokenWbcTable));
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detector, "clinical_rct_2x2");
});

test("6. numbers.ts: ignores leading-zero ribotype/typing codes (014/020 (39%)) while preserving real count/percent mismatches", () => {
  assert.equal(
    scanNumbers("Clostridium difficile ribotype 014/020 (39%) was predominant.").length,
    0,
  );
  assert.equal(
    scanNumbers("Among piglets, 10/22 (62%) tested positive.").length,
    1,
  );
});

test("7. duplicate_numeric_row: skips equimolar Forward/Reverse primer pairs while keeping real duplicated rows", () => {
  const primerPair = [
    "Table 2.1 qPCR reaction mixture.",
    "Component\tStock\tVolume\tFinal\tCycles",
    "Forward Primer*\t10.0\t0.50\t250.0\t40",
    "Reverse Primer*\t10.0\t0.50\t250.0\t40",
  ].join("\n");
  assert.equal(
    runLogicChecks(primerPair).filter((f) => f.detector === "duplicate_numeric_row").length,
    0,
  );

  const realDup = [
    "Table 4.5 Amino acid digestibility.",
    "Item\tT1\tT2\tT3\tSEM",
    "Lysine\t82.4\t84.1\t81.9\t0.45",
    "Threonine\t82.4\t84.1\t81.9\t0.45",
  ].join("\n");
  assert.equal(
    runLogicChecks(realDup).filter((f) => f.detector === "duplicate_numeric_row").length,
    1,
  );
});

test("8. eng_cheme_reactor_balance: skips Total-prefix rows across distinct sample columns", () => {
  const totalRowAcrossSamples = [
    "Table 3 Monosaccharide composition of RSM fractions (mol%).",
    "Sugar\tRSM1\tRSM2\tRSM3\tRSM4",
    "Total Ara\t34\t80\t29\t30",
    "Total Xyl\t22\t15\t41\t38",
  ].join("\n");
  assert.equal(scanEngChemeReactorBalance(totalRowAcrossSamples).length, 0);
});

test("9. negative R² extension: catches column-header R² and prose r² = -0.xx while sparing adjusted & zero-intercept R²", () => {
  const negR2ColTbl = [
    "Table 4.3 Linear regression of pig growth on dietary DON.",
    "Variable\tSlope\tR²\tP-value",
    "ADG vs DON\t-0.052\t-0.892\t0.001",
    "ADFI vs DON\t-0.041\t-0.415\t0.012",
  ].join("\n");
  const tblHits = scanNegativeRSquaredTables(parseTablesFromText(negR2ColTbl));
  assert.equal(tblHits.length, 1);
  assert.match(tblHits[0].excerpt, /-0\.892/);

  const zeroInterceptTbl = [
    "Table 5.4 Zero-intercept regression forced through the origin.",
    "Variable\tSlope\tR²\tP-value",
    "NH3 flux\t0.91\t-2.825\t0.001",
  ].join("\n");
  assert.equal(scanNegativeRSquaredTables(parseTablesFromText(zeroInterceptTbl)).length, 0);

  const proseNeg = scanClinicalAndMatrixTables(
    "Linear correlation between pain score and latency showed r² = -0.54 (p = 0.014).",
  ).findings;
  assert.equal(proseNeg.filter((f) => f.detector === "regression_table").length, 1);

  const proseAdj = scanClinicalAndMatrixTables(
    "The adjusted R² = -0.12 and zero-intercept R² = -2.825 were recorded.",
  ).findings;
  assert.equal(proseAdj.filter((f) => f.detector === "regression_table").length, 0);
});

test("10. scanProseRatioCiBounds: catches percentage outside 95% CI and unlabelled reversed ratio CI", () => {
  const text =
    "Overall prevalence was 14.3% (95% CI 25.2-43.9). Farrow-to-weaner herds had OR = 0.414 (0.154 - 0.110), p = 0.04.";
  const hits = scanProseRatioCiBounds(text);
  assert.equal(hits.length, 2);
  assert.ok(hits.some((h) => h.id.startsWith("clin-prose-pct-ci")));
  assert.ok(hits.some((h) => h.id.startsWith("clin-prose-rev-ci")));

  const valid =
    "Overall prevalence was 14.3% (95% CI 2.5-43.8). Farrow-to-weaner herds had OR = 0.414 (0.154 - 1.110).";
  assert.equal(scanProseRatioCiBounds(valid).length, 0);
});

test("11. logic-checks: catches nonzero prevalence with 0.00 +/- 0.0 mean in viral load tables while sparing signed differences", () => {
  const viralTbl = [
    "Table 4 PCV2 viremia (log10 genomic copies/mL) at 21 dpc.",
    "Group\tDay 21",
    "PRRSV-Intervet-PCV2\t2/10 (0.00±0.0)",
  ].join("\n");
  const hits = runLogicChecks(viralTbl).filter((f) => f.id.startsWith("logic-pos-zeromean"));
  assert.equal(hits.length, 1);

  const signedDiff = [
    "Table 5 Mean change in viral score (difference from baseline).",
    "Group\tDelta",
    "Treated\t2/10 (0.00±0.0)",
  ].join("\n");
  assert.equal(
    runLogicChecks(signedDiff).filter((f) => f.id.startsWith("logic-pos-zeromean")).length,
    0,
  );
});
