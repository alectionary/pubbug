import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

const {
  evaluateBoxWitnessBound,
  checkCorrelationBoxPsd,
  scanSoundInconsistentTriples,
  checkDisattenuatedCorrelationBoxPsd,
  checkUConsistency,
  computeMannWhitneyPBounds,
  mannWhitneyMinTiedN,
  scanMannWhitneyGrimu,
  sdMaxSpanN,
  sdMaxStructureS,
  sdMinInteger,
  sdMinQuasiInteger,
  sdMinTwoPin,
  sdMinOnePin,
  feasibleMeanBand,
  scanAttainedExtremeSdBounds,
  recalcMissingSubgroup,
  recalcAlphaFromCorSd,
  diagnoseBetaLabel,
  scanMissingSubgroupVariance,
} = require("../src/lib/forensics/hussey-forensics.ts");
const {
  parseTablesFromText,
  scanCorrelationMatrices,
  scanBoundedScaleVariance,
  scanClinicalAndMatrixTables,
} = require("../src/lib/forensics/clinical-tables.ts");
const {
  checkClosureFourWay,
  analyzeClosureBounds,
} = require("../src/lib/forensics/closure-core.ts");

test("port: certified box-witness PSD detects impossible rounded matrices and passes valid rounded PSD matrices", () => {
  const impossible3 = [
    [1, 0.9, 0.9],
    [0.9, 1, -0.9],
    [0.9, -0.9, 1],
  ];
  const resBad = checkCorrelationBoxPsd(impossible3, 0.005);
  assert.equal(resBad.verdict, "inconsistent");
  assert.ok(resBad.bUpper < -0.7, `Expected B_upper < -0.7, got ${resBad.bUpper}`);
  assert.equal(resBad.soundTriples.length, 1);
  assert.ok(resBad.singleSignFlipFix !== null, "Single sign flip should restore PSD");

  // Genuine rounded PSD matrix must never be flagged inconsistent.
  const valid4 = [
    [1.0, 0.42, 0.35, -0.18],
    [0.42, 1.0, 0.51, -0.22],
    [0.35, 0.51, 1.0, 0.08],
    [-0.18, -0.22, 0.08, 1.0],
  ];
  const resOk = checkCorrelationBoxPsd(valid4, 0.005);
  assert.equal(resOk.verdict, "consistent_or_undecided");
  assert.ok(resOk.bUpper >= 0);
  assert.equal(resOk.soundTriples.length, 0);

  // Subtle moderate violation (minEig ~ -0.09, previously missed by -0.15 cutoff)
  const moderate4 = [
    [1.0, 0.72, 0.72, 0.72],
    [0.72, 1.0, 0.72, 0.72],
    [0.72, 0.72, 1.0, -0.1],
    [0.72, 0.72, -0.1, 1.0],
  ];
  const resMod = checkCorrelationBoxPsd(moderate4, 0.005);
  assert.equal(resMod.verdict, "inconsistent");
  assert.ok(resMod.bUpper < -0.02);

  // Near-singular composite matrix rounded to 2dp has slightly negative raw eigenvalue
  // but must be consistent within its rounding box (0 FPs on valid rounded tables).
  const nearSingular = [
    [1.0, 0.5, 0.87],
    [0.5, 1.0, 0.87],
    [0.87, 0.87, 1.0],
  ];
  const resNear = checkCorrelationBoxPsd(nearSingular, 0.005);
  assert.equal(resNear.verdict, "consistent_or_undecided");
  assert.equal(scanSoundInconsistentTriples(nearSingular, [[0, 0.005, 0.005], [0.005, 0, 0.005], [0.005, 0.005, 0]]).length, 0);

  const wb = evaluateBoxWitnessBound(impossible3, [1, -1, -1], [
    [0, 0.005, 0.005],
    [0.005, 0, 0.005],
    [0.005, 0.005, 0],
  ]);
  assert.ok(wb.bUpper < 0);
});

test("port: disattenuated correlation PSD flags impossible reliability-corrected construct matrix and integration in scanCorrelationMatrices", () => {
  // Observed matrix is strictly PSD (min eig > 0), but with diagonal reliabilities 0.50
  // D_12 = 0.75 / 0.50 = 1.50 > 1 (impossible construct correlation).
  const obs = [
    [1.0, 0.75, 0.3, 0.2],
    [0.75, 1.0, 0.25, 0.15],
    [0.3, 0.25, 1.0, 0.2],
    [0.2, 0.15, 0.2, 1.0],
  ];
  const dMat = obs.map((r, i) => r.map((_, j) => (i === j ? 0 : 0.005)));
  const disatt = checkDisattenuatedCorrelationBoxPsd(
    obs,
    dMat,
    [0.5, 0.5, 0.8, 0.8],
    [0.005, 0.005, 0.005, 0.005],
  );
  assert.ok(disatt !== null);
  assert.equal(disatt.verdict, "inconsistent");
  assert.ok(disatt.maxMinAbsDisattenuated > 1.4);

  const tableText = [
    "Table 2. Intercorrelations and Cronbach's alpha reliabilities on the diagonal",
    "Variable\t1\t2\t3\t4",
    "1. Stress\t0.50\t\t\t",
    "2. Burnout\t0.75\t0.50\t\t",
    "3. Coping\t0.30\t0.25\t0.80\t",
    "4. Sleep\t0.20\t0.15\t0.20\t0.80",
  ].join("\n");
  const tables = parseTablesFromText(tableText);
  const findings = scanCorrelationMatrices(tables);
  assert.ok(
    findings.some((f) => f.id.startsWith("corr-disatt-psd-")),
    "Should emit reliability-disattenuated PSD finding when diagonal reports Cronbach's alpha",
  );
});

test("analyticgrimu: Mann-Whitney U bounds, rank-sum W disambiguation, exact+tie p bounds, and prose scanner", () => {
  const ok = checkUConsistency(10, 12, 30);
  assert.equal(ok.possible, true);
  assert.equal(ok.looksLikeW, false);

  const badGran = checkUConsistency(10, 12, 30.3);
  assert.equal(badGran.possible, false);
  assert.equal(badGran.granularityConsistent, false);

  // 130 > 120 = n1*n2, but 130 - 10*11/2 = 75 is a valid rank sum W.
  const rankSumW = checkUConsistency(10, 12, 130);
  assert.equal(rankSumW.possible, false);
  assert.equal(rankSumW.looksLikeW, true);
  assert.equal(rankSumW.wImpliedU, 75);

  // n1=10, n2=12, U=30 -> max attainable p is ~0.056 (ties only shrink variance -> smaller p).
  const bounds = computeMannWhitneyPBounds(10, 12, 30);
  assert.ok(bounds !== null);
  assert.ok(bounds.pTwoSidedMax < 0.07, `Expected max p < 0.07, got ${bounds.pTwoSidedMax}`);
  assert.equal(mannWhitneyMinTiedN(24, 20), 3);

  const badProse =
    "A Mann-Whitney U test comparing treatment (n = 10) and control (n = 12) yielded U = 30, p = 0.200.";
  const hitsBad = scanMannWhitneyGrimu(badProse);
  assert.equal(hitsBad.length, 1);
  assert.match(hitsBad[0].label, /Mann-Whitney U and p-value are incompatible/);

  // Consistent U=30, p=0.052 must not trigger.
  const okProse =
    "A Mann-Whitney U test comparing treatment (n = 10) and control (n = 12) yielded U = 30, p = 0.052.";
  assert.equal(scanMannWhitneyGrimu(okProse).length, 0);

  // Rank-sum W mislabeled as U=130 (implied U=75, p~0.33) must be suppressed as benign W mislabeling.
  const wMislabeledProse =
    "A Mann-Whitney U test comparing treatment (n = 10) and control (n = 12) yielded U = 130, p = 0.330.";
  assert.equal(scanMannWhitneyGrimu(wMislabeledProse).length, 0);

  // Multiplicity-adjusted p must be suppressed.
  const adjProse =
    "A Mann-Whitney U test (n = 10 vs n = 12) gave Bonferroni-adjusted U = 30, p = 0.200.";
  assert.equal(scanMannWhitneyGrimu(adjProse).length, 0);
});

test("strait: sharp Structure-S ceiling, two-pin/one-pin floors, feasible mean band, and table scanner", () => {
  const sCeil = sdMaxStructureS(3.2, 30, 1, 5);
  assert.ok(sCeil !== null && sCeil > 1.9 && sCeil < 2.05);
  const spanOdd = sdMaxSpanN(1, 7, 31);
  const spanEven = sdMaxSpanN(1, 7, 30);
  assert.ok(spanOdd !== null && spanEven !== null && spanOdd < spanEven);
  assert.ok((sdMinInteger(3.5, 30) ?? 0) > 0.5);
  assert.ok((sdMinQuasiInteger(3.51, 30) ?? 0) > 0.4);
  const onePin = sdMinOnePin(7, 30, 3, "max", "continuous");
  const onePinMin = sdMinOnePin(1, 30, 5, "min", "continuous");
  const twoPin = sdMinTwoPin(1, 7, 30, 3, "continuous");
  assert.ok(onePin !== null && onePinMin !== null && Math.abs(onePin - onePinMin) < 1e-12);
  assert.ok(twoPin !== null && twoPin > onePin);
  const band = feasibleMeanBand(1, 7, true, true, 10);
  assert.deepEqual(band, [1.6, 6.4]);

  const badRangeTable = [
    "Table 1. Sample descriptives (n = 20)",
    "Variable\tMean\tSD\tMin\tMax",
    "ScoreA\t10.0\t0.50\t0\t100",
    "ScoreB\t99.5\t1.20\t0\t100",
    "ScoreC\t50.0\t12.50\t10\t90",
  ].join("\n");
  const tables = parseTablesFromText(badRangeTable);
  const rangeHits = scanAttainedExtremeSdBounds(tables);
  assert.ok(
    rangeHits.some((f) => f.id.includes("strait-sd-floor")),
    "Should catch SD below two-pin attained-extreme floor (ScoreA)",
  );
  assert.ok(
    rangeHits.some((f) => f.id.includes("strait-mean-band")),
    "Should catch mean outside attained min/max feasible band (ScoreB)",
  );
  assert.ok(
    !rangeHits.some((f) => f.excerpt.includes("ScoreC")),
    "Valid ScoreC row must not be flagged",
  );

  // Verify bounded clinical scale still works with Structure-S
  const mmseTable = [
    "Table 1. Cognitive scores",
    "Measure\tGroup A (n = 30)\tGroup B (n = 30)",
    "MMSE\t28.0 ± 12.0\t27.0 ± 1.5",
    "MoCA\t25.0 ± 2.0\t25.2 ± 1.8",
  ].join("\n");
  assert.equal(scanBoundedScaleVariance(parseTablesFromText(mmseTable)).length, 1);

  // Verify closure-core parity+Structure-S sandwich preserves exact verdicts
  // Impossible tuple (passes smooth bounds/GRIM/GRIMMER, no integer solution):
  const imp = checkClosureFourWay({
    mean: 1.3,
    sd: 0.9,
    n: 9,
    scaleMin: 1,
    scaleMax: 5,
    meanDecimals: 1,
    sdDecimals: 1,
  });
  assert.equal(imp.statuses.halfUpSample, 0);
  assert.equal(imp.statuses.halfEvenSample, 0);
  // Valid feasible tuple still returns feasible:
  const feas = analyzeClosureBounds({
    mean: 3.0,
    sd: 1.0,
    n: 10,
    scaleMin: 1,
    scaleMax: 5,
    meanDecimals: 1,
    sdDecimals: 1,
  });
  assert.equal(feas.status, 1);
});

test("recalc: missing-subgroup negative variance, alpha-from-cor-sd, beta-label diagnosis, and end-to-end integration", () => {
  // Total N=100, M=50, SD=5 => total SS = 99*25 = 2475.
  // Subgroup n=60, M=50, SD=10 => subgroup SS = 59*100 = 5900 > 2475 => impossible!
  const missBad = recalcMissingSubgroup(100, 50.0, 5.0, 60, 50.0, 10.0, 1, 1);
  assert.ok(missBad !== null);
  assert.equal(missBad.possible, false);
  assert.equal(missBad.possibleIfSem, false);

  // Valid consistent subgroup:
  const missOk = recalcMissingSubgroup(100, 50.0, 10.0, 60, 50.0, 9.5, 1, 1);
  assert.ok(missOk !== null && missOk.possible === true);

  // Table integration for missing subgroup variance:
  const subTable = [
    "Table 1. Baseline characteristics",
    "Variable\tTotal (n = 100)\tTreatment (n = 60)",
    "Biomarker\t50.0 ± 5.0\t50.0 ± 10.0",
    "Age\t45.0 ± 10.0\t44.8 ± 9.5",
  ].join("\n");
  const subHits = scanMissingSubgroupVariance(parseTablesFromText(subTable));
  assert.equal(subHits.length, 1);
  assert.match(subHits[0].excerpt, /Biomarker/);

  // Cronbach's alpha from 3x3 correlation matrix + item SDs:
  const R = [
    [1.0, 0.5, 0.4],
    [0.5, 1.0, 0.6],
    [0.4, 0.6, 1.0],
  ];
  const alphaRange = recalcAlphaFromCorSd(R, [1.2, 1.1, 0.9], 2, 2);
  assert.ok(alphaRange !== null);
  assert.ok(alphaRange[0] <= 0.76 && alphaRange[1] >= 0.73);

  // Standardized beta vs unstandardized b label diagnosis:
  const diag = diagnoseBetaLabel(
    [-0.39, 0.47],
    [-0.53, 0.61],
    [1.2, 0.5],
    1.4,
    0.49,
    2,
    2,
    1,
    2,
  );
  assert.ok(diag !== null);
  assert.equal(diag.consistentAsBeta, true);
  assert.equal(diag.consistentAsUnstdB, false);

  // End-to-end check through scanClinicalAndMatrixTables:
  const combined = scanClinicalAndMatrixTables(
    `${subTable}\n\nA Mann-Whitney U test (n = 10 vs n = 12) yielded U = 30, p = 0.200.`,
  );
  assert.ok(combined.findings.some((f) => f.id.startsWith("recalc-miss-sub-")));
  assert.ok(combined.findings.some((f) => f.id.startsWith("grimu-p-")));
});
