import test from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { require as tsReq } from "./load-engine.mjs";

const {
  initClosureWasm,
  getClosureEngineBackend,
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
} = tsReq("../src/lib/forensics/closure-wasm.ts");
const { calculate } = tsReq("../src/lib/proof.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

// Independent 25-line JS brute-force histogram enumerator (oracle for N in [3,9], K in [3,5]).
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

test("CLOSURE engine initializes cleanly (WASM when compiled, pure-TS fallback otherwise)", async () => {
  await initClosureWasm();
  const backend = getClosureEngineBackend();
  assert.ok(backend === "wasm" || backend === "ts-fallback");
});

test("Brute-force oracle matches CLOSURE engine across 1,200 random queries (N in [3,9], K in [3,5])", async () => {
  await initClosureWasm();
  let seed = 0x5eedc10512345678n;
  const nextRand = () => {
    seed = (seed * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n);
    return Number(seed >> 32n);
  };

  let feasibleCases = 0;
  let impossibleCases = 0;
  let grimPassBdPassClosureFail = 0;

  for (let idx = 0; idx < 1200; idx++) {
    const n = 3 + (nextRand() % 7); // N in [3, 9]
    const k = 3 + (nextRand() % 3); // K in [3, 5]
    const scaleMin = (nextRand() % 5) - 2; // [-2, 2]
    const scaleMax = scaleMin + k - 1;
    const meanDecimals = nextRand() % 3; // 0..2
    const sdDecimals = nextRand() % 3; // 0..2
    const roundingMode = nextRand() % 3; // 0..2
    const sdMode = nextRand() % 3; // 0..2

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
    assert.equal(
      feas,
      expectedStatus,
      `checkClosureFeasible mismatch on case ${idx}: M=${mean} SD=${sd} N=${n} [${scaleMin},${scaleMax}] rm=${roundingMode} sm=${sdMode}`,
    );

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
    assert.equal(bounds.countFound, oracle.count, `countFound mismatch on case ${idx}`);
    assert.equal(bounds.canBeUnimodal, oracle.unimodal, `unimodal mismatch on case ${idx}`);
    assert.deepEqual(bounds.minCounts, oracle.minC, `minCounts mismatch on case ${idx}`);
    assert.deepEqual(bounds.maxCounts, oracle.maxC, `maxCounts mismatch on case ${idx}`);
  }

  assert.ok(feasibleCases > 300, `expected >300 feasible cases, got ${feasibleCases}`);
  assert.ok(impossibleCases > 300, `expected >300 impossible cases, got ${impossibleCases}`);
  assert.ok(
    grimPassBdPassClosureFail > 100,
    `expected >100 GRIM-pass/BD-pass/CLOSURE-fail edge cases, got ${grimPassBdPassClosureFail}`,
  );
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

test("TypeScript extractor & gate: positive true-impossible discrete-scale cases emit CRITICAL + valid proof", () => {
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
  const hits2 = scanClosureFeasibility(case2);
  assert.equal(hits2.length, 1);
  assert.equal(hits2[0].detector, "closure_feasibility");

  const case3 =
    "Pain intensity was rated on a 0–10 rating scale. In the control group (n = 10), M = 5.00, SD = 0.25.";
  const hits3 = scanClosureFeasibility(case3);
  assert.equal(hits3.length, 1);
  assert.deepEqual(hits3[0].proof?.inputs, [5, 2, 10, 0, 10]);

  // Explicit single-item override succeeds even when another construct mentions Cronbach's alpha
  const case4 =
    "The multi-item questionnaire had Cronbach's α = 0.86. In addition, a single-item global rating on a 1–5 Likert scale (n = 10) yielded M = 3.00, SD = 0.25.";
  const hits4 = scanClosureFeasibility(case4);
  assert.equal(hits4.length, 1);
});

test("TypeScript extractor & gate: negative controls produce 0 false positives", () => {
  const negativeControls = [
    // 1. Valid feasible integer sample ([1,2,3,4,5]: M=3.00, SD=1.58)
    "Participants rated agreement on a 1 to 5 Likert scale (n = 5): M = 3.00, SD = 1.58.",
    // 2. Population SD guard ([2,2,3,3]: M=2.50, pop SD=0.50, sample SD=0.58)
    "Ratings on a 2–3 scale (n = 4) were M = 2.50, SD = 0.50.",
    // 3. GRIM-fail cascade guard (M=3.15 impossible for N=10 -> left to GRIM)
    "Ratings on a 1 to 5 Likert scale (n = 10) were M = 3.15, SD = 0.50.",
    // 4. Bhatia-Davis-fail cascade guard (SD=3.50 exceeds continuous max 2.11 on 1..5)
    "Ratings on a 1 to 5 Likert scale (n = 10) were M = 3.00, SD = 3.50.",
    // 5. Multi-item composite / subscale / Cronbach's alpha / SEM construct average
    "All 5 items of the trust construct were rated on a 1 to 5 Likert scale (Cronbach's α = 0.89). For n = 10, the composite score was M = 3.00, SD = 0.25.",
    // 6. Continuous units (age, reaction time, %)
    "On a 1 to 5 Likert scale survey (n = 10), reaction time was M = 3.00 s, SD = 0.25 s, and accuracy was M = 3.00%, SD = 0.25%.",
    // 7. Adjusted / EMM / weighted / z-score / imputed / pooled / SE / IQR
    "Rated on a 1–5 Likert scale (n = 10), covariate-adjusted EMM was M = 3.00, SD = 0.25.",
    "Rated on a 1–5 Likert scale (n = 10), standardized z-score was M = 3.00, SD = 0.25.",
    "Rated on a 1–5 Likert scale (n = 10), multiple imputation pooled estimate was M = 3.00, SD = 0.25.",
    "Rated on a 1–5 Likert scale (n = 10), M = 3.00, SD = 0.25 (standard error of the mean).",
    // 8. Sample size outside [4, 120]
    "Ratings on a 1 to 5 Likert scale (n = 150) were M = 3.00, SD = 0.05.",
    "Ratings on a 1 to 5 Likert scale (n = 3) were M = 3.00, SD = 0.50.",
    // 9. Unspecified endpoints or conflicting scales in same window
    "Participants completed a 5-point Likert scale (n = 10): M = 3.00, SD = 0.25.",
    "Part A used a 1–5 Likert scale and Part B used a 1–7 Likert scale. Results (n = 10): M = 3.00, SD = 0.25.",
    // 10. Wide scale K > 20
    "Pain was rated on a 0–100 rating scale (n = 10): M = 50.00, SD = 0.25.",
    // 11. Ambiguous sample sizes in same sentence
    "Across the study (N = 80; group A n = 10, group B n = 12) on a 1–5 Likert scale, overall rating was M = 3.00, SD = 0.25.",
    // 12. Numbered items / tables must not be parsed as response scales
    "Items 1–5 scale scores (n = 10): M = 3.00, SD = 0.25.",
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

test("runDeterministicAudit wires closure_wasm inside runIsolated cleanly", async () => {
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

test("CLOSURE latency benchmark across typical Likert sizes (N = 10..120)", async () => {
  await initClosureWasm();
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
    `[CLOSURE benchmark backend=${getClosureEngineBackend()}] ${iters * queries.length} queries in ${elapsedMs.toFixed(2)}ms (${usPerQuery.toFixed(2)} us/query)`,
  );
  assert.ok(usPerQuery < 25_000, `expected <25ms/query, got ${usPerQuery} us`);
});
