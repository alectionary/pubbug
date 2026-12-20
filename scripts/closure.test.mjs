import test from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { require as tsReq } from "./load-engine.mjs";

const {
  checkClosureFeasible,
  analyzeClosureBounds,
  checkClosureFourWay,
  scanClosureFeasibility,
  extractClosureCandidates,
  passesGrimBounded,
  passesBhatiaDavisBound,
  STATUS_FEASIBLE,
  STATUS_IMPOSSIBLE,
  STATUS_BUDGET_EXCEEDED,
  STATUS_INVALID_INPUT,
  ROUNDING_HALF_AWAY_FROM_ZERO,
  ROUNDING_HALF_TO_EVEN,
  ROUNDING_BOTH,
  SD_SAMPLE,
  SD_POPULATION,
  SD_BOTH,
} = tsReq("../src/lib/forensics/closure.ts");
const { calculate } = tsReq("../src/lib/proof.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

// Independent brute-force histogram enumerator (oracle for N in [3,9], K in [3,5]).
function roundRat(num, den, mode) {
  const neg = num < 0n, a = neg ? -num : num, q = a / den, r = a % den, twoR = r * 2n;
  const mag = twoR < den ? q : twoR > den ? q + 1n : mode === 0 ? q + 1n : q % 2n === 0n ? q : q + 1n;
  return neg ? -mag : mag;
}
function bruteForceOracle(mean, sd, n, vmin, vmax, dM, dS, rm, sm) {
  const K = vmax - vmin + 1, pM = 10n ** BigInt(dM), pS = 10n ** BigInt(dS);
  const mS = BigInt(Math.round(mean * Number(pM))), sS = BigInt(Math.round(sd * Number(pS))), nB = BigInt(n);
  const rms = rm === 2 ? [0, 1] : [rm], sms = sm === 2 ? [0, 1] : [sm];
  const c = Array.from({ length: K }, () => 0), minC = Array.from({ length: K }, () => 1e9), maxC = Array.from({ length: K }, () => 0);
  let count = 0, unimodal = false;
  (function gen(i, rem) {
    if (i === K - 1) {
      c[i] = rem;
      let s = 0n, sq = 0n;
      for (let j = 0; j < K; j++) { const v = BigInt(vmin + j), cj = BigInt(c[j]); s += cj * v; sq += cj * v * v; }
      const w = nB * sq - s * s;
      let ok = false;
      for (const rMode of rms) {
        if (roundRat(s * pM, nB, rMode) !== mS) continue;
        for (const sMode of sms) {
          const b = nB * (sMode === 0 ? nB - 1n : nB), u = 4n * pS * pS * w;
          const lo = sS === 0n ? 0n : b * (2n * sS - 1n) ** 2n, hi = b * (2n * sS + 1n) ** 2n;
          const sdOk = rMode === 0 ? (sS === 0n ? u < hi : lo <= u && u < hi) : (sS === 0n ? u <= hi : sS % 2n === 0n ? lo <= u && u <= hi : lo < u && u < hi);
          if (sdOk) { ok = true; break; }
        }
        if (ok) break;
      }
      if (ok) {
        count++;
        for (let j = 0; j < K; j++) { if (c[j] < minC[j]) minC[j] = c[j]; if (c[j] > maxC[j]) maxC[j] = c[j]; }
        if (!unimodal) { let d = false, uOk = true; for (let j = 1; j < K; j++) { if (c[j] < c[j - 1]) d = true; else if (c[j] > c[j - 1] && d) { uOk = false; break; } } if (uOk) unimodal = true; }
      }
      return;
    }
    for (let x = 0; x <= rem; x++) { c[i] = x; gen(i + 1, rem - x); }
  })(0, n);
  const zeros = () => Array.from({ length: K }, () => 0);
  return { count, unimodal, minC: count ? minC : zeros(), maxC: count ? maxC : zeros() };
}

test("Brute-force oracle matches pure-TS CLOSURE engine across 1,200 random queries (N in [3,9], K in [3,5])", () => {
  let seed = 0x5eedc10512345678n;
  const nextRand = () => {
    seed = (seed * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n);
    return Number(seed >> 32n);
  };

  let feasibleCases = 0;
  let impossibleCases = 0;
  let grimPassBdPassClosureFail = 0;

  for (let idx = 0; idx < 1200; idx++) {
    const n = 3 + (nextRand() % 7);
    const k = 3 + (nextRand() % 3);
    const scaleMin = (nextRand() % 5) - 2;
    const scaleMax = scaleMin + k - 1;
    const meanDecimals = nextRand() % 3;
    const sdDecimals = nextRand() % 3;
    const roundingMode = nextRand() % 3;
    const sdMode = nextRand() % 3;

    let mean;
    let sd;
    const pM = 10 ** meanDecimals;
    const pS = 10 ** sdDecimals;
    if (idx % 2 === 0) {
      let sum = 0;
      let sumSq = 0;
      for (let i = 0; i < n; i++) {
        const v = scaleMin + (nextRand() % k);
        sum += v;
        sumSq += v * v;
      }
      const rawM = sum / n;
      const denom = sdMode === SD_POPULATION ? n : n - 1;
      const rawSd = Math.sqrt(Math.max(0, (sumSq - (sum * sum) / n) / denom));
      const perturb = idx % 4 === 0 ? 0 : 1 / pS;
      mean = Math.round(rawM * pM) / pM;
      sd = Math.round((rawSd + perturb) * pS) / pS;
    } else {
      const u1 = nextRand() / 2 ** 32;
      const u2 = nextRand() / 2 ** 32;
      const mRaw = scaleMin + u1 * (k - 1);
      const maxSd = Math.sqrt(
        (Math.max(0, (scaleMax - mRaw) * (mRaw - scaleMin)) * n) / (n - 1),
      );
      mean = Math.round(mRaw * pM) / pM;
      sd = Math.round(u2 * (maxSd + 0.2) * pS) / pS;
    }

    const oracle = bruteForceOracle(
      mean,
      sd,
      n,
      scaleMin,
      scaleMax,
      meanDecimals,
      sdDecimals,
      roundingMode,
      sdMode,
    );
    const expectedStatus = oracle.count > 0 ? STATUS_FEASIBLE : STATUS_IMPOSSIBLE;
    if (oracle.count > 0) {
      feasibleCases++;
    } else {
      impossibleCases++;
      if (
        passesGrimBounded(mean, meanDecimals, n, scaleMin, scaleMax) &&
        passesBhatiaDavisBound(mean, meanDecimals, sd, sdDecimals, n, scaleMin, scaleMax)
      ) {
        grimPassBdPassClosureFail++;
      }
    }

    const feas = checkClosureFeasible({
      mean,
      sd,
      n,
      scaleMin,
      scaleMax,
      meanDecimals,
      sdDecimals,
      roundingMode,
      sdMode,
    });
    assert.equal(feas, expectedStatus, `case ${idx} checkClosureFeasible mismatch`);

    const bounds = analyzeClosureBounds({
      mean,
      sd,
      n,
      scaleMin,
      scaleMax,
      meanDecimals,
      sdDecimals,
      roundingMode,
      sdMode,
    });
    assert.equal(bounds.status, expectedStatus);
    assert.equal(bounds.countFound, oracle.count, `case ${idx} countFound mismatch`);
    assert.equal(bounds.canBeUnimodal, oracle.unimodal, `case ${idx} unimodal mismatch`);
    assert.deepEqual(bounds.minCounts, oracle.minC, `case ${idx} minCounts mismatch`);
    assert.deepEqual(bounds.maxCounts, oracle.maxC, `case ${idx} maxCounts mismatch`);
  }

  assert.ok(feasibleCases > 300);
  assert.ok(impossibleCases > 300);
  assert.ok(grimPassBdPassClosureFail > 100);
});

test("CLOSURE respects node budget, invalid inputs, rounding ties, and population-SD guard", () => {
  assert.equal(
    checkClosureFeasible({
      mean: 4.0,
      sd: 1.85,
      n: 80,
      scaleMin: 1,
      scaleMax: 7,
      meanDecimals: 2,
      sdDecimals: 2,
      roundingMode: ROUNDING_BOTH,
      sdMode: SD_BOTH,
      maxNodes: 1,
    }),
    STATUS_BUDGET_EXCEEDED,
  );

  assert.equal(
    checkClosureFeasible({
      mean: Number.NaN,
      sd: 1.0,
      n: 10,
      scaleMin: 1,
      scaleMax: 5,
      meanDecimals: 2,
      sdDecimals: 2,
    }),
    STATUS_INVALID_INPUT,
  );

  // [2,2,3,3] -> exact mean 2.5 (tie at dM=0: HalfUp=3, HalfEven=2), sample SD = 0.58, pop SD = 0.50
  assert.equal(
    checkClosureFeasible({
      mean: 2.0,
      sd: 0.58,
      n: 4,
      scaleMin: 2,
      scaleMax: 3,
      meanDecimals: 0,
      sdDecimals: 2,
      roundingMode: ROUNDING_HALF_AWAY_FROM_ZERO,
      sdMode: SD_SAMPLE,
    }),
    STATUS_IMPOSSIBLE,
  );
  assert.equal(
    checkClosureFeasible({
      mean: 2.0,
      sd: 0.58,
      n: 4,
      scaleMin: 2,
      scaleMax: 3,
      meanDecimals: 0,
      sdDecimals: 2,
      roundingMode: ROUNDING_HALF_TO_EVEN,
      sdMode: SD_SAMPLE,
    }),
    STATUS_FEASIBLE,
  );

  const fourWayPopOnly = checkClosureFourWay({
    mean: 2.5,
    sd: 0.5,
    n: 4,
    scaleMin: 2,
    scaleMax: 3,
    meanDecimals: 2,
    sdDecimals: 2,
  });
  assert.equal(fourWayPopOnly.statuses.halfUpSample, STATUS_IMPOSSIBLE);
  assert.equal(fourWayPopOnly.statuses.halfUpPopulation, STATUS_FEASIBLE);
  assert.equal(fourWayPopOnly.allImpossible, false);
});

test("Prose extractor: positive true-impossible discrete-scale cases emit CRITICAL + valid proof", () => {
  const case1 =
    "Participants rated overall satisfaction on a 1 to 5 Likert scale (n = 10): M = 3.00, SD = 0.25.";
  const hits1 = scanClosureFeasibility(case1);
  assert.equal(hits1.length, 1);
  assert.equal(hits1[0].detector, "closure_feasibility");
  assert.equal(hits1[0].severity, "CRITICAL");
  assert.equal(hits1[0].proof?.method, "closureFeasibility");
  assert.deepEqual(hits1[0].proof?.inputs, [3, 2, 10, 1, 5]);
  assert.equal(hits1[0].proof?.reported, "0.25");
  const replay1 = calculate(hits1[0].proof);
  assert.equal(replay1.mismatch, true);
  assert.equal(replay1.inconclusive, false);

  const case2 =
    "Responses on the 5-point Likert scale (1–5) for the pilot cohort (n = 4) showed M = 3.00 (SD = 0.50).";
  assert.equal(scanClosureFeasibility(case2).length, 1);

  const case3 =
    "Pain intensity was rated on a 0–10 rating scale. In the control group (n = 10), M = 5.00, SD = 0.25.";
  const hits3 = scanClosureFeasibility(case3);
  assert.equal(hits3.length, 1);
  assert.deepEqual(hits3[0].proof?.inputs, [5, 2, 10, 0, 10]);

  const case4 =
    "The multi-item questionnaire had Cronbach's α = 0.86. In addition, a single-item global rating on a 1–5 Likert scale (n = 10) yielded M = 3.00, SD = 0.25.";
  assert.equal(scanClosureFeasibility(case4).length, 1);
});

test("Table extractor regression: Liu et al. 2020 (PMC7315680, retracted) 11-point numerical VAS", () => {
  const liuExcerpt = [
    "Postoperative pain was assessed at 2, 12, 24, and 48 hours after surgery based on an 11-point numerical VAS (0 = no pain, 10 = most severe pain).",
    "Table 2.",
    "VAS and Ramsay scores 48 hours after surgery.",
    "Variables\tTime points (hours)\tDexmedetomidine, n = 24\tEpidural blockade, n = 24\tCombined, n = 24\tControl, n = 24\tp -Value*",
    "VAS\t2\t3.0 ± 1.0 c,d\t3.1 ± 1.3 c,d\t1.8 ± 0.7 a,b,d\t5.4 ± 1.9 a,b,c\t<0.001",
    "\t12\t2.8 ± 0.6 d\t2.9 ± 0.7 d\t2.5 ± 0.7 d\t4.1 ± 0.9 a,b,c\t<0.001",
    "\t24\t2.1 ± 0.4 c,d\t2.1 ± 0.4 c,d\t1.5 ± 0.2 a,b,d\t2.9 ± 0.8 a,b,c\t<0.001",
    "\t48\t1.3 ± 0.5\t1.2 ± 0.5\t1.3 ± 0.4\t1.4 ± 0.4\t0.167",
    "Ramsay\t4\t1.8 ± 0.8 d\t1.3 ± 0.5 c\t2.3 ± 1.1 b,d\t1.1 ± 0.3 a,c\t<0.001",
    "*: Mean ± SD: one-way analysis of variance.",
  ].join("\n");

  const hits = scanClosureFeasibility(liuExcerpt);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].reported, "M = 1.5, SD = 0.2 (N = 24, scale 0–10)");
  assert.equal(hits[1].reported, "M = 1.4, SD = 0.4 (N = 24, scale 0–10)");
  assert.ok(!hits[0].excerpt.includes("1.8 ± 0.7"), "header must not absorb data rows");
  for (const h of hits) {
    assert.equal(calculate(h.proof).mismatch, true);
  }
});

test("Table extractor regression: Sigirci & Wansink 2015 (10.1186/s40795-015-0030-x, retracted) 9-point Likert", () => {
  const swExcerpt = [
    'Diners rated their agreement with a number of statements on 9-point Likert scales (1 = "strongly disagree"; 9 = "strongly agree").',
    "Table 2 How price paid influence overeating",
    "\t$4 (Discounted-price)\t$8 (Full-price)\tF-Statistics",
    "\tOne piece ( n = 18)\tTwo pieces ( n = 18)\tThree pieces ( n = 7)\tOne piece ( n = 17)\tTwo pieces ( n = 19)\tThree pieces ( n = 10)\tEffect of price",
    "I ate more pizza than I should have\t2.63 (2.06)\t4.82 (2.55)\t6.00 (2.00)\t1.76 (1.82)\t3.53 (2.39)\t4.40 (3.24)\t5.37*",
    "I feel guilty about how much I ate\t2.39 (1.94)\t3.44 (2.47)\t3.71 (1.49)\t2.26 (1.79)\t1.68 (1.42)\t2.90 (2.08)\t4.28*",
    "I am physically uncomfortable\t2.17 (1.88)\t2.94 (2.12)\t2.43 (1.51)\t1.97 (1.68)\t1.45 (0.94)\t2.25 (1.81)\t4.19*",
    "I overate\t2.11 (1.81)\t3.89 (2.59)\t3.71 (1.79)\t1.67 (1.28)\t1.67 (1.24)\t3.50 (2.74)\t5.02*",
    "I ate more than I should have\t2.50 (2.20)\t4.28 (2.44)\t4.57 (2.22)\t2.00 (1.45)\t2.14 (1.77)\t3.92 (2.81)\t6.20*",
    "* p < .05, ** p < .01 All scaled questions are measured on a Likert scale with 1 = strongly disagree and 9 = strongly agree. Standard deviations are in parentheses",
  ].join("\n");

  const hits = scanClosureFeasibility(swExcerpt);
  assert.equal(hits.length, 7);
  // Population-SD feasible cell (M=2.94, SD=2.12, N=18) must NOT be flagged
  assert.ok(!hits.some((h) => h.reported.includes("2.94")));
  for (const h of hits) {
    assert.equal(calculate(h.proof).mismatch, true);
  }
});

test("Prose & table negative controls produce 0 false positives", () => {
  const negativeControls = [
    // Prose controls
    "Participants rated agreement on a 1 to 5 Likert scale (n = 5): M = 3.00, SD = 1.58.",
    "Ratings on a 2–3 scale (n = 4) were M = 2.50, SD = 0.50.",
    "Ratings on a 1 to 5 Likert scale (n = 10) were M = 3.15, SD = 0.50.",
    "Ratings on a 1 to 5 Likert scale (n = 10) were M = 3.00, SD = 3.50.",
    "All 5 items of the trust construct were rated on a 1 to 5 Likert scale (Cronbach's α = 0.89). For n = 10, the composite score was M = 3.00, SD = 0.25.",
    "On a 1 to 5 Likert scale survey (n = 10), reaction time was M = 3.00 s, SD = 0.25 s, and accuracy was M = 3.00%, SD = 0.25%.",
    "Rated on a 1–5 Likert scale (n = 10), covariate-adjusted EMM was M = 3.00, SD = 0.25.",
    "Rated on a 1–5 Likert scale (n = 10), standardized z-score was M = 3.00, SD = 0.25.",
    "Rated on a 1–5 Likert scale (n = 10), multiple imputation pooled estimate was M = 3.00, SD = 0.25.",
    "Rated on a 1–5 Likert scale (n = 10), M = 3.00, SD = 0.25 (standard error of the mean).",
    "Ratings on a 1 to 5 Likert scale (n = 150) were M = 3.00, SD = 0.05.",
    "Ratings on a 1 to 5 Likert scale (n = 3) were M = 3.00, SD = 0.50.",
    "Participants completed a 5-point Likert scale (n = 10): M = 3.00, SD = 0.25.",
    "Part A used a 1–5 Likert scale and Part B used a 1–7 Likert scale. Results (n = 10): M = 3.00, SD = 0.25.",
    "Pain was rated on a 0–100 rating scale (n = 10): M = 50.00, SD = 0.25.",
    "Across the study (N = 80; group A n = 10, group B n = 12) on a 1–5 Likert scale, overall rating was M = 3.00, SD = 0.25.",
    "Items 1–5 scale scores (n = 10): M = 3.00, SD = 0.25.",
    // Table control 1: continuous 100-mm / 10-cm ruler VAS must NEVER be treated as integer [0, 10]
    [
      "Pain was measured on a 10-cm horizontal line VAS (0 = no pain, 10 = worst pain) measured in mm.",
      "Table 1. VAS scores",
      "Variable\tGroup A (n = 24)\tGroup B (n = 24)",
      "VAS\t1.5 ± 0.2\t1.4 ± 0.4",
      "Mean ± SD.",
    ].join("\n"),
    // Table control 2: multi-item composite / subscale Likert table with Cronbach's alpha
    [
      "Items were rated on a 1–5 Likert scale (Cronbach's α = 0.87 for all subscales).",
      "Table 2. Subscale scores",
      "Subscale\tControl (n = 18)\tTreatment (n = 18)",
      "Trust subscale\t3.00 (0.25)\t3.44 (2.47)",
      "Mean (SD) in parentheses.",
    ].join("\n"),
    // Table control 3: Standard error (SE) / SEM table
    [
      "Pain was rated on an 11-point numerical VAS (0 = no pain, 10 = most severe pain).",
      "Table 2. VAS scores",
      "Variable\tTreatment (n = 24)",
      "VAS\t1.5 ± 0.2",
      "Values are mean ± SEM.",
    ].join("\n"),
    // Table control 4: Parenthetical values without SD confirmation (could be median (IQR) or count (%))
    [
      "All scaled questions are measured on a Likert scale with 1 = strongly disagree and 9 = strongly agree.",
      "Table 2. Ratings",
      "Item\tGroup A (n = 18)",
      "I feel guilty about how much I ate\t3.44 (2.47)",
    ].join("\n"),
  ];

  for (const [idx, text] of negativeControls.entries()) {
    const hits = scanClosureFeasibility(text);
    assert.equal(
      hits.length,
      0,
      `Negative control #${idx + 1} unexpectedly flagged: ${JSON.stringify(hits)} | candidates=${JSON.stringify(extractClosureCandidates(text))}`,
    );
  }
});

test("runDeterministicAudit wires closure_feasibility cleanly", async () => {
  const sampleText =
    "Pilot single-item evaluation on a 1 to 5 Likert scale (n = 10) reported M = 3.00, SD = 0.25.";
  const report = await runDeterministicAudit(sampleText);
  assert.equal(report.coverage.detectorErrors.length, 0);
  const closureHits = report.advancedChecks.filter(
    (f) => f.detector === "closure_feasibility",
  );
  assert.equal(closureHits.length, 1);
  assert.equal(closureHits[0].severity, "CRITICAL");
  assert.equal(closureHits[0].proof?.method, "closureFeasibility");
});

test("Pure-TS CLOSURE latency benchmark across typical Likert sizes (N = 10..120)", () => {
  const queries = [
    { mean: 3.0, sd: 0.25, n: 10, scaleMin: 1, scaleMax: 5, meanDecimals: 2, sdDecimals: 2 },
    { mean: 3.4, sd: 1.12, n: 25, scaleMin: 1, scaleMax: 5, meanDecimals: 2, sdDecimals: 2 },
    { mean: 3.0, sd: 0.08, n: 60, scaleMin: 1, scaleMax: 5, meanDecimals: 2, sdDecimals: 2 },
    { mean: 3.25, sd: 1.05, n: 120, scaleMin: 1, scaleMax: 5, meanDecimals: 2, sdDecimals: 2 },
    { mean: 4.0, sd: 0.12, n: 40, scaleMin: 1, scaleMax: 7, meanDecimals: 2, sdDecimals: 2 },
    { mean: 4.15, sd: 1.42, n: 120, scaleMin: 1, scaleMax: 7, meanDecimals: 2, sdDecimals: 2 },
  ];
  const iters = 50;
  const t0 = performance.now();
  for (let i = 0; i < iters; i++) {
    for (const q of queries) {
      const st = checkClosureFeasible({ ...q, roundingMode: ROUNDING_BOTH, sdMode: SD_BOTH });
      assert.ok(st === STATUS_FEASIBLE || st === STATUS_IMPOSSIBLE);
    }
  }
  const elapsedMs = performance.now() - t0;
  const usPerQuery = (elapsedMs * 1000) / (iters * queries.length);
  console.log(
    `[CLOSURE pure-TS benchmark] ${iters * queries.length} queries in ${elapsedMs.toFixed(2)}ms (${usPerQuery.toFixed(2)} us/query)`,
  );
  assert.ok(usPerQuery < 25_000, `expected <25ms/query, got ${usPerQuery} us`);
});
