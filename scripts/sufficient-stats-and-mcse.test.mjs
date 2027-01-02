import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { require } from "./load-engine.mjs";
import { runMatrixReanalysisCli } from "../bin/reanalyze-matrix.mjs";

const {
  compareReportedOlsToMoments,
  diagnoseMomentMatrix,
  evaluateImpliedCovarianceFit,
  jacobiEigenSymmetric,
  reestimateMediationFromMoments,
  reestimateOlsFromMoments,
} = require("../src/lib/forensics/sufficient-stats.ts");

const {
  clopperPearsonInterval,
  compareMonteCarloCell,
  compareMonteCarloGrid,
  computeContinuousMcse,
  computeProportionMcse,
  regularizedIncompleteBeta,
  wilsonInterval,
} = require("../src/lib/forensics/mcse-compare.ts");

const { reanalysisInputs, reanalysisTask, reanalyze } = require(
  "../src/lib/author-reanalysis.ts",
);
const { pFromF, pFromT } = require("../src/lib/forensics/stat-table.ts");

function createPrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextNormal(rng) {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function computeRawMoments(columns) {
  const p = columns.length;
  const n = columns[0].length;
  const means = columns.map((col) => col.reduce((a, b) => a + b, 0) / n);
  const covariances = Array.from({ length: p }, () => Array(p).fill(0));
  for (let i = 0; i < p; i++) {
    for (let j = i; j < p; j++) {
      let sum = 0;
      for (let r = 0; r < n; r++) {
        sum += (columns[i][r] - means[i]) * (columns[j][r] - means[j]);
      }
      const cov = sum / (n - 1);
      covariances[i][j] = cov;
      covariances[j][i] = cov;
    }
  }
  const sds = covariances.map((row, i) => Math.sqrt(row[i]));
  const correlations = Array.from({ length: p }, (_row, i) =>
    Array.from({ length: p }, (_col, j) =>
      i === j ? 1 : covariances[i][j] / (sds[i] * sds[j]),
    ),
  );
  return { n, means, sds, covariances, correlations };
}

function solveLinearGauss(matrix, rhs) {
  const n = matrix.length;
  const aug = matrix.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(aug[r][col]) > Math.abs(aug[pivotRow][col])) pivotRow = r;
    }
    [aug[col], aug[pivotRow]] = [aug[pivotRow], aug[col]];
    const pivot = aug[col][col];
    for (let c = col; c <= n; c++) aug[col][c] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      for (let c = col; c <= n; c++) aug[r][c] -= factor * aug[col][c];
    }
  }
  return aug.map((row) => row[n]);
}

function invertMatrixGauss(matrix) {
  const n = matrix.length;
  const cols = Array.from({ length: n }, (_col, j) => {
    const ej = Array.from({ length: n }, (_row, i) => (i === j ? 1 : 0));
    return solveLinearGauss(matrix, ej);
  });
  return Array.from({ length: n }, (_row, i) =>
    Array.from({ length: n }, (_col, j) => cols[j][i]),
  );
}

function fitRawOls(xCols, yCol) {
  const n = yCol.length;
  const k = xCols.length;
  const m = k + 1;
  const xtx = Array.from({ length: m }, () => Array(m).fill(0));
  const xty = Array(m).fill(0);
  for (let r = 0; r < n; r++) {
    const row = [1, ...xCols.map((col) => col[r])];
    for (let i = 0; i < m; i++) {
      xty[i] += row[i] * yCol[r];
      for (let j = 0; j < m; j++) xtx[i][j] += row[i] * row[j];
    }
  }
  const xtxInv = invertMatrixGauss(xtx);
  const coefs = solveLinearGauss(xtx, xty);
  const meanY = yCol.reduce((a, b) => a + b, 0) / n;
  let sse = 0;
  let sst = 0;
  for (let r = 0; r < n; r++) {
    let pred = coefs[0];
    for (let j = 0; j < k; j++) pred += coefs[j + 1] * xCols[j][r];
    sse += (yCol[r] - pred) ** 2;
    sst += (yCol[r] - meanY) ** 2;
  }
  const dfResidual = n - k - 1;
  const sigma2 = sse / dfResidual;
  const r2 = 1 - sse / sst;
  const adjR2 = 1 - ((1 - r2) * (n - 1)) / dfResidual;
  const fStatistic = (r2 / k) / ((1 - r2) / dfResidual);
  const fPValue = pFromF(fStatistic, k, dfResidual);
  const ses = xtxInv.map((row, i) => Math.sqrt(sigma2 * row[i]));
  const ts = coefs.map((c, i) => c / ses[i]);
  const ps = ts.map((t) => pFromT(t, dfResidual));

  const moments = computeRawMoments([...xCols, yCol]);
  const sdY = moments.sds[k];
  const betas = xCols.map((_, j) => coefs[j + 1] * (moments.sds[j] / sdY));
  const seBetas = xCols.map((_, j) => ses[j + 1] * (moments.sds[j] / sdY));

  return {
    b0: coefs[0],
    seB0: ses[0],
    t0: ts[0],
    p0: ps[0],
    b: coefs.slice(1),
    seB: ses.slice(1),
    t: ts.slice(1),
    p: ps.slice(1),
    beta: betas,
    seBeta: seBetas,
    r2,
    adjR2,
    fStatistic,
    fPValue,
    residualSd: Math.sqrt(sigma2),
    moments,
  };
}

function roundTo(value, decimals) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

test("jacobiEigenSymmetric and diagnoseMomentMatrix classify PD, rounding-boundary, and non-PSD matrices", () => {
  const mat = [
    [1, 0.5, 0.25],
    [0.5, 1, 0.4],
    [0.25, 0.4, 1],
  ];
  const eig = jacobiEigenSymmetric(mat);
  assert.equal(eig.converged, true);
  assert.equal(eig.eigenvalues.length, 3);
  assert.ok(eig.eigenvalues[0] <= eig.eigenvalues[1]);
  assert.ok(eig.eigenvalues[1] <= eig.eigenvalues[2]);

  for (let k = 0; k < 3; k++) {
    const lam = eig.eigenvalues[k];
    const v = eig.eigenvectors[k];
    for (let i = 0; i < 3; i++) {
      const av = mat[i][0] * v[0] + mat[i][1] * v[1] + mat[i][2] * v[2];
      assert.ok(Math.abs(av - lam * v[i]) < 1e-11);
    }
  }

  const pdDiag = diagnoseMomentMatrix(mat, { isCorrelation: true, decimals: 2 });
  assert.equal(pdDiag.status, "positive_definite");
  assert.ok(pdDiag.minEigenvalue > 0);
  assert.ok(Math.abs(pdDiag.determinant - (1 - 0.25 - 0.0625 - 0.16 + 2 * 0.5 * 0.25 * 0.4)) < 1e-11);

  const boundaryMat = [
    [1, 0.71, 0.71],
    [0.71, 1, 0.0],
    [0.71, 0.0, 1],
  ];
  const boundaryDiag = diagnoseMomentMatrix(boundaryMat, { isCorrelation: true, decimals: 2 });
  assert.equal(boundaryDiag.status, "boundary_rounding_indefinite");
  assert.ok(boundaryDiag.minEigenvalue < 0);
  assert.ok(Math.abs(boundaryDiag.minEigenvalue) <= boundaryDiag.gershgorinRoundingTolerance);

  const impossibleMat = [
    [1, 0.9, 0.9],
    [0.9, 1, -0.9],
    [0.9, -0.9, 1],
  ];
  const badDiag = diagnoseMomentMatrix(impossibleMat, { isCorrelation: true, decimals: 2 });
  assert.equal(badDiag.status, "non_psd");
  assert.ok(badDiag.minEigenvalue < -0.5);
});

test("reestimateOlsFromMoments recovers exact raw-data OLS to < 1e-11 from correlations and covariances", () => {
  const rng = createPrng(20261224);
  const n = 120;
  const x1 = [];
  const x2 = [];
  const x3 = [];
  const y = [];
  for (let i = 0; i < n; i++) {
    const z1 = nextNormal(rng);
    const z2 = nextNormal(rng);
    const z3 = nextNormal(rng);
    const eps = nextNormal(rng);
    const v1 = 10 + 2.5 * z1;
    const v2 = -4 + 1.8 * (0.45 * z1 + Math.sqrt(1 - 0.45 ** 2) * z2);
    const v3 = 25 + 5.0 * (-0.3 * z1 + 0.25 * z2 + 0.9 * z3);
    const vy = 7.5 + 1.4 * v1 - 2.1 * v2 + 0.35 * v3 + 3.2 * eps;
    x1.push(v1);
    x2.push(v2);
    x3.push(v3);
    y.push(vy);
  }

  const truth = fitRawOls([x1, x2, x3], y);
  const vars = ["X1", "X2", "X3", "Y"];

  const fromCorr = reestimateOlsFromMoments({
    n,
    variables: vars,
    correlations: truth.moments.correlations,
    sds: truth.moments.sds,
    means: truth.moments.means,
    outcome: "Y",
    predictors: ["X1", "X2", "X3"],
    corrDecimals: Number.POSITIVE_INFINITY,
    sdDecimals: Number.POSITIVE_INFINITY,
    meanDecimals: Number.POSITIVE_INFINITY,
  });

  const fromCov = reestimateOlsFromMoments({
    n,
    variables: vars,
    covariances: truth.moments.covariances,
    means: truth.moments.means,
    outcome: 3,
    predictors: [0, 1, 2],
    corrDecimals: Number.POSITIVE_INFINITY,
    sdDecimals: Number.POSITIVE_INFINITY,
    meanDecimals: Number.POSITIVE_INFINITY,
  });

  for (const res of [fromCorr, fromCov]) {
    assert.equal(res.ok, true);
    assert.equal(res.impossibleJointMatrix, false);
    assert.ok(Math.abs(res.r2 - truth.r2) < 1e-11);
    assert.ok(Math.abs(res.adjR2 - truth.adjR2) < 1e-11);
    assert.ok(Math.abs(res.fStatistic - truth.fStatistic) < 1e-11);
    assert.ok(Math.abs(res.fPValue - truth.fPValue) < 1e-11);
    assert.ok(Math.abs(res.residualSd - truth.residualSd) < 1e-11);
    assert.ok(Math.abs(res.intercept.b0 - truth.b0) < 1e-11);
    assert.ok(Math.abs(res.intercept.seB0 - truth.seB0) < 1e-11);
    assert.ok(Math.abs(res.intercept.t - truth.t0) < 1e-11);
    assert.ok(Math.abs(res.intercept.p - truth.p0) < 1e-11);
    for (let j = 0; j < 3; j++) {
      const c = res.coefficients[j];
      assert.ok(Math.abs(c.beta - truth.beta[j]) < 1e-11);
      assert.ok(Math.abs(c.seBeta - truth.seBeta[j]) < 1e-11);
      assert.ok(Math.abs(c.b - truth.b[j]) < 1e-11);
      assert.ok(Math.abs(c.seB - truth.seB[j]) < 1e-11);
      assert.ok(Math.abs(c.t - truth.t[j]) < 1e-11);
      assert.ok(Math.abs(c.p - truth.p[j]) < 1e-11);
      assert.ok(c.vif >= 1 - 1e-12);
    }
  }
});

test("rounding-perturbation guard prevents false positives on 2-decimal well-conditioned and collinear models while flagging real contradictions", () => {
  const rng = createPrng(99173);
  const n = 220;

  const w1 = [];
  const w2 = [];
  const wy = [];
  for (let i = 0; i < n; i++) {
    const u1 = nextNormal(rng);
    const u2 = nextNormal(rng);
    const e = nextNormal(rng);
    const x1 = 5 + 1.7 * u1;
    const x2 = 12 + 2.4 * (0.35 * u1 + Math.sqrt(1 - 0.35 ** 2) * u2);
    const y = 3 + 0.9 * x1 - 0.55 * x2 + 1.8 * e;
    w1.push(x1);
    w2.push(x2);
    wy.push(y);
  }
  const wellTruth = fitRawOls([w1, w2], wy);
  const wellCorr2 = wellTruth.moments.correlations.map((row, i) =>
    row.map((v, j) => (i === j ? 1 : roundTo(v, 2))),
  );
  const wellSds2 = wellTruth.moments.sds.map((v) => roundTo(v, 2));

  const wellCmp = compareReportedOlsToMoments(
    {
      n,
      variables: ["X1", "X2", "Y"],
      correlations: wellCorr2,
      sds: wellSds2,
      outcome: "Y",
      predictors: ["X1", "X2"],
      corrDecimals: 2,
      sdDecimals: 2,
    },
    {
      r2: roundTo(wellTruth.r2, 2),
      coefficients: [
        {
          predictor: "X1",
          beta: roundTo(wellTruth.beta[0], 2),
          b: roundTo(wellTruth.b[0], 2),
          t: roundTo(wellTruth.t[0], 2),
        },
        {
          predictor: "X2",
          beta: roundTo(wellTruth.beta[1], 2),
          b: roundTo(wellTruth.b[1], 2),
          t: roundTo(wellTruth.t[1], 2),
        },
      ],
    },
  );
  assert.equal(wellCmp.ok, true);
  assert.equal(wellCmp.contradictionCount, 0);
  assert.ok(
    wellCmp.overallStatus === "consistent" ||
      wellCmp.overallStatus === "within_rounding_envelope",
  );

  const fabricatedCmp = compareReportedOlsToMoments(
    {
      n,
      variables: ["X1", "X2", "Y"],
      correlations: wellCorr2,
      sds: wellSds2,
      outcome: "Y",
      predictors: ["X1", "X2"],
      corrDecimals: 2,
      sdDecimals: 2,
    },
    {
      r2: 0.92,
      coefficients: [
        { predictor: "X1", beta: -0.45, t: -6.2 },
        { predictor: "X2", beta: roundTo(wellTruth.beta[1], 2) },
      ],
    },
  );
  assert.equal(fabricatedCmp.signReversalCount, 2);
  assert.equal(fabricatedCmp.overallStatus, "sign_reversal");
  assert.equal(
    fabricatedCmp.comparisons.find((c) => c.metric === "r2")?.status,
    "contradicts_moments",
  );

  const c1 = [];
  const c2 = [];
  const cy = [];
  for (let i = 0; i < n; i++) {
    const u1 = nextNormal(rng);
    const u2 = nextNormal(rng);
    const e = nextNormal(rng);
    const x1 = 2 + 1.5 * u1;
    const x2 = 4 + 1.5 * (0.96 * u1 + Math.sqrt(1 - 0.96 ** 2) * u2);
    const y = 1 + 0.85 * x1 - 0.35 * x2 + 1.4 * e;
    c1.push(x1);
    c2.push(x2);
    cy.push(y);
  }
  const colTruth = fitRawOls([c1, c2], cy);
  const colCorr2 = colTruth.moments.correlations.map((row, i) =>
    row.map((v, j) => (i === j ? 1 : roundTo(v, 2))),
  );
  const colSds2 = colTruth.moments.sds.map((v) => roundTo(v, 2));

  const colEst = reestimateOlsFromMoments({
    n,
    variables: ["X1", "X2", "Y"],
    correlations: colCorr2,
    sds: colSds2,
    outcome: "Y",
    predictors: ["X1", "X2"],
    corrDecimals: 2,
    sdDecimals: 2,
  });
  assert.equal(colEst.ok, true);
  assert.equal(colEst.illConditioned, true);
  assert.ok(colEst.maxVif >= 10);

  const colCmp = compareReportedOlsToMoments(
    {
      n,
      variables: ["X1", "X2", "Y"],
      correlations: colCorr2,
      sds: colSds2,
      outcome: "Y",
      predictors: ["X1", "X2"],
      corrDecimals: 2,
      sdDecimals: 2,
    },
    {
      r2: roundTo(colTruth.r2, 2),
      coefficients: [
        {
          predictor: "X1",
          beta: roundTo(colTruth.beta[0], 2),
          b: roundTo(colTruth.b[0], 2),
          t: roundTo(colTruth.t[0], 2),
        },
        {
          predictor: "X2",
          beta: roundTo(colTruth.beta[1], 2),
          b: roundTo(colTruth.b[1], 2),
          t: roundTo(colTruth.t[1], 2),
        },
      ],
    },
  );
  assert.equal(colCmp.contradictionCount, 0);
  for (const item of colCmp.comparisons) {
    assert.ok(
      item.status === "consistent" ||
        item.status === "within_rounding_envelope" ||
        item.status === "ill_conditioned_inconclusive",
      `Expected non-contradicting status on collinear raw truth, got ${item.status} for ${item.target}.${item.metric}`,
    );
  }

  const colFabricatedCmp = compareReportedOlsToMoments(
    {
      n,
      variables: ["X1", "X2", "Y"],
      correlations: colCorr2,
      sds: colSds2,
      outcome: "Y",
      predictors: ["X1", "X2"],
      corrDecimals: 2,
      sdDecimals: 2,
    },
    {
      r2: 0.95,
    },
  );
  assert.equal(
    colFabricatedCmp.comparisons.find((c) => c.metric === "r2")?.status,
    "contradicts_moments",
  );

  const nearSingularCmp = compareReportedOlsToMoments(
    {
      n: 200,
      variables: ["X1", "X2", "Y"],
      correlations: [
        [1, 0.995, 0.5],
        [0.995, 1, 0.49],
        [0.5, 0.49, 1],
      ],
      outcome: "Y",
      predictors: ["X1", "X2"],
      corrDecimals: 2,
    },
    {
      r2: 0.05,
      coefficients: [{ predictor: "X1", beta: 8.5 }],
    },
  );
  assert.equal(nearSingularCmp.estimation.rxxTouchesSingularity, true);
  assert.equal(
    nearSingularCmp.comparisons.find((c) => c.metric === "beta")?.status,
    "ill_conditioned_inconclusive",
  );
  assert.equal(
    nearSingularCmp.comparisons.find((c) => c.metric === "r2")?.status,
    "contradicts_moments",
  );

  const impossibleOls = reestimateOlsFromMoments({
    n: 100,
    variables: ["X1", "X2", "Y"],
    correlations: [
      [1, -0.8, 0.8],
      [-0.8, 1, 0.8],
      [0.8, 0.8, 1],
    ],
    outcome: "Y",
    predictors: ["X1", "X2"],
  });
  assert.equal(impossibleOls.ok, false);
  assert.equal(impossibleOls.impossibleJointMatrix, true);
  assert.equal(typeof impossibleOls.reason, "string");
  assert.equal("r2" in impossibleOls, false);
  assert.equal("coefficients" in impossibleOls, false);
  assert.equal("covBeta" in impossibleOls, false);
  assert.equal("r2Envelope" in impossibleOls, false);
});

test("reestimateMediationFromMoments verifies single and parallel correlated 2-mediator exact decomposition and delta-method SEs", () => {
  const rng = createPrng(314159);
  const n = 250;
  const x = [];
  const m1 = [];
  const m2 = [];
  const y = [];
  for (let i = 0; i < n; i++) {
    const xv = nextNormal(rng) * 2 + 5;
    const shared = nextNormal(rng);
    const m1v = 0.6 * xv + 0.8 * shared + 0.7 * nextNormal(rng);
    const m2v = -0.45 * xv + 0.75 * shared + 0.8 * nextNormal(rng);
    const yv = 0.25 * xv + 0.55 * m1v + 0.4 * m2v + 1.2 * nextNormal(rng);
    x.push(xv);
    m1.push(m1v);
    m2.push(m2v);
    y.push(yv);
  }
  const moments = computeRawMoments([x, m1, m2, y]);

  const single = reestimateMediationFromMoments({
    n,
    variables: ["X", "M1", "M2", "Y"],
    correlations: moments.correlations,
    sds: moments.sds,
    x: "X",
    mediators: ["M1"],
    y: "Y",
    corrDecimals: Number.POSITIVE_INFINITY,
    sdDecimals: Number.POSITIVE_INFINITY,
  });
  assert.equal(single.ok, true);
  assert.ok(single.decompositionDiscrepancyBeta < 1e-13);
  assert.ok(single.decompositionDiscrepancyB < 1e-13);
  const s0 = single.specificIndirect[0];
  assert.ok(Math.abs(s0.sobelSeBeta - single.totalIndirectSeBeta) < 1e-13);
  assert.ok(s0.aroianSeBeta > s0.sobelSeBeta);

  const parallel = reestimateMediationFromMoments({
    n,
    variables: ["X", "M1", "M2", "Y"],
    correlations: moments.correlations,
    sds: moments.sds,
    x: "X",
    mediators: ["M1", "M2"],
    y: "Y",
    corrDecimals: Number.POSITIVE_INFINITY,
    sdDecimals: Number.POSITIVE_INFINITY,
  });
  assert.equal(parallel.ok, true);
  assert.equal(parallel.specificIndirect.length, 2);
  assert.ok(parallel.decompositionDiscrepancyBeta < 1e-13);
  assert.ok(parallel.decompositionDiscrepancyB < 1e-13);

  const [p1, p2] = parallel.specificIndirect;
  assert.ok(Math.abs(parallel.covABeta[0][1]) > 1e-4);
  assert.ok(Math.abs(parallel.covBBeta[0][1]) > 1e-4);

  const naiveIndepSe = Math.hypot(p1.sobelSeBeta, p2.sobelSeBeta);
  assert.ok(Math.abs(parallel.totalIndirectSeBeta - naiveIndepSe) > 1e-4);

  const a = [p1.a.beta, p2.a.beta];
  const b = [p1.b.beta, p2.b.beta];
  const quadA =
    b[0] * parallel.covABeta[0][0] * b[0] +
    2 * b[0] * parallel.covABeta[0][1] * b[1] +
    b[1] * parallel.covABeta[1][1] * b[1];
  const quadB =
    a[0] * parallel.covBBeta[0][0] * a[0] +
    2 * a[0] * parallel.covBBeta[0][1] * a[1] +
    a[1] * parallel.covBBeta[1][1] * a[1];
  assert.ok(Math.abs(parallel.totalIndirectSeBeta - Math.sqrt(quadA + quadB)) < 1e-13);

  const roundedMed = reestimateMediationFromMoments({
    n,
    variables: ["X", "M1", "M2", "Y"],
    correlations: moments.correlations.map((row, i) =>
      row.map((v, j) => (i === j ? 1 : roundTo(v, 2))),
    ),
    x: "X",
    mediators: ["M1", "M2"],
    y: "Y",
    corrDecimals: 2,
  });
  assert.equal(roundedMed.ok, true);
  assert.ok(
    parallel.totalIndirectBeta >= roundedMed.totalIndirectBetaEnvelope.min - 1e-9 &&
      parallel.totalIndirectBeta <= roundedMed.totalIndirectBetaEnvelope.max + 1e-9,
  );

  const failedMed = reestimateMediationFromMoments({
    n: 100,
    variables: ["X", "M", "Y"],
    correlations: [
      [1, -0.8, 0.8],
      [-0.8, 1, 0.8],
      [0.8, 0.8, 1],
    ],
    x: "X",
    mediators: ["M"],
    y: "Y",
  });
  assert.equal(failedMed.ok, false);
  assert.equal(typeof failedMed.reason, "string");
  assert.equal("totalEffect" in failedMed, false);
  assert.equal("directEffect" in failedMed, false);
  assert.equal("specificIndirect" in failedMed, false);
  assert.equal("covABeta" in failedMed, false);
});

test("evaluateImpliedCovarianceFit gives zero discrepancy on exact CFA and exact chi2/SRMR/RMSEA on misspecified models", () => {
  const loadings = [[0.8], [0.75], [0.7], [0.65]];
  const uniquenesses = [0.36, 0.4375, 0.51, 0.5775];
  const exactObs = Array.from({ length: 4 }, (_row, i) =>
    Array.from({ length: 4 }, (_col, j) =>
      loadings[i][0] * loadings[j][0] + (i === j ? uniquenesses[i] : 0),
    ),
  );

  const exactFit = evaluateImpliedCovarianceFit({
    n: 400,
    observed: exactObs,
    loadings,
    uniquenesses,
    df: 2,
  });
  assert.equal(exactFit.ok, true);
  assert.ok(exactFit.fMl < 1e-12);
  assert.ok(exactFit.chi2Nm1 < 1e-10);
  assert.ok(exactFit.chi2N < 1e-10);
  assert.ok(exactFit.srmrFull < 1e-12);
  assert.ok(exactFit.srmrOffDiagonal < 1e-12);
  assert.equal(exactFit.rmsea, 0);
  assert.ok(Math.abs(exactFit.pValueNm1 - 1) < 1e-10);

  const misspecifiedObs = exactObs.map((row) => [...row]);
  misspecifiedObs[2][3] += 0.22;
  misspecifiedObs[3][2] += 0.22;

  const badFit = evaluateImpliedCovarianceFit({
    n: 400,
    observed: misspecifiedObs,
    loadings,
    uniquenesses,
    df: 2,
  });
  assert.equal(badFit.ok, true);
  assert.ok(badFit.fMl > 0.05);
  assert.ok(Math.abs(badFit.chi2Nm1 - 399 * badFit.fMl) < 1e-11);
  assert.ok(Math.abs(badFit.chi2N - 400 * badFit.fMl) < 1e-11);
  assert.ok(Math.abs(badFit.srmrOffDiagonal - Math.sqrt((0.22 ** 2) / 6)) < 1e-12);
  assert.ok(Math.abs(badFit.srmrFull - Math.sqrt((0.22 ** 2) / 10)) < 1e-12);
  assert.equal(badFit.largestCorrelationResidualPair.row, 3);
  assert.equal(badFit.largestCorrelationResidualPair.col, 2);
  assert.ok(badFit.rmsea > 0.1);
  assert.ok(badFit.pValueNm1 < 1e-4);

  const sds = [2, 3, 1.5, 2.5];
  const covFit = evaluateImpliedCovarianceFit({
    n: 300,
    observed: exactObs,
    implied: exactObs,
    isCorrelation: true,
    sds,
    df: 2,
  });
  assert.equal(covFit.ok, true);
  assert.ok(Math.abs(covFit.observedCovariance[0][0] - 4) < 1e-12);
  assert.ok(covFit.fMl < 1e-12);
});

test("mcse-compare implements exact Clopper-Pearson, Wilson, Bradley bands, Morris continuous MCSEs, TOST, digitized error, and BH-FDR grid", () => {
  assert.ok(Math.abs(regularizedIncompleteBeta(0.5, 2, 2) - 0.5) < 1e-12);

  const cpZero = clopperPearsonInterval(0, 100, 0.05);
  assert.equal(cpZero.lower, 0);
  assert.ok(Math.abs(cpZero.upper - (1 - 0.025 ** (1 / 100))) < 1e-12);

  const cpFull = clopperPearsonInterval(100, 100, 0.05);
  assert.ok(Math.abs(cpFull.lower - 0.025 ** (1 / 100)) < 1e-12);
  assert.equal(cpFull.upper, 1);

  const cp950 = clopperPearsonInterval(950, 1000, 0.05);
  assert.ok(Math.abs(cp950.lower - 0.93460951) < 1e-7);
  assert.ok(Math.abs(cp950.upper - 0.96266460) < 1e-7);
  assert.ok(Math.abs(regularizedIncompleteBeta(cp950.lower, 950, 51) - 0.025) < 1e-12);
  assert.ok(Math.abs(regularizedIncompleteBeta(cp950.upper, 951, 50) - 0.975) < 1e-12);

  const wilson950 = wilsonInterval(950, 1000, 0.05);
  assert.ok(wilson950.lower > cp950.lower && wilson950.upper < cp950.upper);

  const propType1 = computeProportionMcse(0.053, 1000, { nominalTarget: 0.05 });
  assert.ok(Math.abs(propType1.mcse - Math.sqrt((0.053 * 0.947) / 1000)) < 1e-12);
  assert.equal(propType1.bradley.withinLiberal, true);
  assert.equal(propType1.bradley.withinStringent, true);
  assert.ok(Math.abs(propType1.bradley.liberalBand.lower - 0.025) < 1e-12);
  assert.ok(Math.abs(propType1.bradley.liberalBand.upper - 0.075) < 1e-12);
  assert.ok(Math.abs(propType1.bradley.stringentBand.lower - 0.045) < 1e-12);
  assert.ok(Math.abs(propType1.bradley.stringentBand.upper - 0.055) < 1e-12);

  const propCov = computeProportionMcse(0.935, 500, { nominalTarget: 0.95 });
  assert.equal(propCov.countFloor, 467);
  assert.equal(propCov.countCeil, 468);
  assert.ok(propCov.conservativeClopperPearson.lower <= propCov.clopperPearson.lower);
  assert.ok(propCov.conservativeClopperPearson.upper >= propCov.clopperPearson.upper);
  assert.equal(propCov.bradley.withinLiberal, true);
  assert.equal(propCov.bradley.withinStringent, false);

  const biasMcse = computeContinuousMcse("bias", { replications: 1000, empSd: 0.25 });
  assert.ok(Math.abs(biasMcse.mcse - 0.25 / Math.sqrt(1000)) < 1e-12);
  const relBiasMcse = computeContinuousMcse("relative_bias", {
    replications: 1000,
    empSd: 0.25,
    trueValue: 2.0,
  });
  assert.ok(Math.abs(relBiasMcse.mcse - 0.25 / (Math.sqrt(1000) * 2)) < 1e-12);
  const empSeMcse = computeContinuousMcse("emp_se", { replications: 500, empSd: 0.4 });
  assert.ok(Math.abs(empSeMcse.mcse - 0.4 / Math.sqrt(2 * 499)) < 1e-12);
  const rmseMcse = computeContinuousMcse("rmse", {
    replications: 500,
    empSd: 0.4,
    bias: 0.3,
  });
  const expectedRmseMcse = Math.sqrt(
    ((0.3 ** 2 * 0.4 ** 2) / 500 + 0.4 ** 4 / (2 * 499)) / (0.3 ** 2 + 0.4 ** 2),
  );
  assert.ok(Math.abs(rmseMcse.mcse - expectedRmseMcse) < 1e-12);
  const zeroRmse = computeContinuousMcse("rmse", {
    replications: 500,
    empSd: 0,
    bias: 0,
  });
  assert.equal(zeroRmse.mcse, 0);

  const replicatedCell = compareMonteCarloCell({
    label: "Type1-ok",
    metric: "type1_error",
    publishedValue: 0.052,
    publishedDecimals: 3,
    publishedReplications: 1000,
    replicatedValue: 0.056,
    replicatedReplications: 1000,
    nominalTarget: 0.05,
  });
  assert.equal(replicatedCell.verdict, "replicated");

  const roundingCell = compareMonteCarloCell({
    label: "Power-rounded",
    metric: "power",
    publishedValue: 0.8,
    publishedDecimals: 1,
    publishedReplications: 5000,
    replicatedValue: 0.84,
    replicatedReplications: 5000,
  });
  assert.equal(roundingCell.verdict, "within_mcse_and_rounding");

  const digitizeCell = compareMonteCarloCell({
    label: "Fig2-digitized",
    metric: "coverage",
    publishedValue: 0.92,
    publishedDecimals: 2,
    publishedReplications: 2000,
    replicatedValue: 0.955,
    replicatedReplications: 2000,
    valueSource: "figure_digitized",
    digitizedReadingError: 0.03,
  });
  assert.equal(digitizeCell.verdict, "within_digitize_error");
  assert.ok(Math.abs(digitizeCell.deterministicError - 0.035) < 1e-12);

  const serlinCell = compareMonteCarloCell({
    label: "Bias-serlin",
    metric: "bias",
    publishedValue: 0.01,
    publishedDecimals: 3,
    publishedReplications: 5000,
    publishedEmpSd: 0.05,
    replicatedValue: 0.015,
    replicatedReplications: 5000,
    replicatedEmpSd: 0.05,
    equivalenceMargin: 0.012,
  });
  assert.equal(serlinCell.verdict, "serlin_equivalent");
  assert.equal(serlinCell.serlinEquivalence.equivalent, true);

  const discrepantCell = compareMonteCarloCell({
    label: "Type1-fail",
    metric: "type1_error",
    publishedValue: 0.05,
    publishedDecimals: 3,
    publishedReplications: 1000,
    replicatedValue: 0.18,
    replicatedReplications: 1000,
  });
  assert.equal(discrepantCell.verdict, "discrepant");
  assert.ok(discrepantCell.pExcess < 1e-10);

  const grid = compareMonteCarloGrid([
    {
      label: "C1",
      metric: "type1_error",
      publishedValue: 0.05,
      publishedDecimals: 3,
      publishedReplications: 1000,
      replicatedValue: 0.052,
      replicatedReplications: 1000,
    },
    {
      label: "C2",
      metric: "type1_error",
      publishedValue: 0.05,
      publishedDecimals: 3,
      publishedReplications: 1000,
      replicatedValue: 0.048,
      replicatedReplications: 1000,
    },
    {
      label: "C3",
      metric: "type1_error",
      publishedValue: 0.05,
      publishedDecimals: 3,
      publishedReplications: 1000,
      replicatedValue: 0.16,
      replicatedReplications: 1000,
    },
    {
      label: "C4",
      metric: "coverage",
      publishedValue: 0.95,
      publishedDecimals: 3,
      publishedReplications: 1000,
      replicatedValue: 0.85,
      replicatedReplications: 1000,
    },
  ]);
  assert.equal(grid.totalCells, 4);
  assert.equal(grid.discrepantCount, 2);
  assert.equal(grid.bhSignificantCount, 2);
  assert.equal(grid.holmSignificantCount, 2);
  assert.equal(grid.overallStatus, "partially_discrepant");
  assert.equal(grid.cells[0].bhSignificant, false);
  assert.equal(grid.cells[2].bhSignificant, true);
  assert.ok(grid.cells[2].bhAdjustedPValue <= grid.cells[2].holmPValue + 1e-12);
});

test("author-reanalysis shortcuts ols2, mediation3, and mcseProp format summaries and reject out-of-range inputs", () => {
  assert.deepEqual(reanalysisInputs.ols2, ["Sample N", "r(X1,Y)", "r(X2,Y)", "r(X1,X2)"]);
  assert.deepEqual(reanalysisInputs.mediation3, ["Sample N", "r(X,M)", "r(X,Y)", "r(M,Y)"]);
  assert.deepEqual(reanalysisInputs.mcseProp, [
    "Published proportion",
    "Published replications",
    "Replicated proportion",
    "Replicated replications",
  ]);
  assert.match(reanalysisTask, /\bols2\b/);
  assert.match(reanalysisTask, /\bmediation3\b/);
  assert.match(reanalysisTask, /\bmcseProp\b/);

  const olsOut = reanalyze("ols2", [150, 0.5, 0.4, 0.3]);
  assert.match(olsOut, /2-predictor standardized OLS/);
  assert.match(olsOut, /β1 =/);
  assert.match(olsOut, /β2 =/);
  assert.match(olsOut, /VIF =/);
  assert.equal(reanalyze("ols2", [3, 0.5, 0.4, 0.3]), undefined);
  assert.equal(reanalyze("ols2", [150, 1.2, 0.4, 0.3]), undefined);

  const medOut = reanalyze("mediation3", [200, 0.5, 0.4, 0.6]);
  assert.match(medOut, /Single-mediator standardized paths/);
  assert.match(medOut, /indirect ab =/);
  assert.match(medOut, /Sobel SE =/);
  assert.equal(reanalyze("mediation3", [2, 0.5, 0.4, 0.6]), undefined);

  const mcseOut = reanalyze("mcseProp", [0.05, 1000, 0.054, 1000]);
  assert.match(mcseOut, /Monte Carlo proportion comparison/);
  assert.match(mcseOut, /exact 95% CI/);
  assert.match(mcseOut, /verdict replicated/);
  assert.equal(reanalyze("mcseProp", [1.05, 1000, 0.05, 1000]), undefined);
  assert.equal(reanalyze("mcseProp", [0.05, 0, 0.05, 1000]), undefined);
  assert.equal(reanalyze("mcseProp", [0.05, 1000.5, 0.05, 1000]), undefined);
});

test("bin/reanalyze-matrix.mjs CLI handles ols, mediation, cfa, mcse, --out, and --help", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pubbug-matrix-cli-"));
  try {
    const helpRes = await runMatrixReanalysisCli(["--help"]);
    assert.match(helpRes.help, /Usage:/);

    const olsPath = join(dir, "ols.json");
    const olsOutPath = join(dir, "ols-out.json");
    await writeFile(
      olsPath,
      JSON.stringify({
        n: 150,
        variables: ["X1", "X2", "Y"],
        correlations: [
          [1, 0.3, 0.5],
          [0.3, 1, 0.4],
          [0.5, 0.4, 1],
        ],
        outcome: "Y",
        predictors: ["X1", "X2"],
        reported: {
          r2: 0.32,
          coefficients: [{ predictor: "X1", beta: 0.42 }],
        },
      }),
      "utf8",
    );
    const olsRes = await runMatrixReanalysisCli(["ols", olsPath, "--out", olsOutPath]);
    assert.equal(olsRes.mode, "ols");
    assert.equal(olsRes.estimation.ok, true);
    assert.equal(olsRes.comparison.ok, true);
    const written = JSON.parse(await readFile(olsOutPath, "utf8"));
    assert.equal(written.mode, "ols");

    const medPath = join(dir, "med.json");
    await writeFile(
      medPath,
      JSON.stringify({
        n: 200,
        variables: ["X", "M", "Y"],
        correlations: [
          [1, 0.5, 0.4],
          [0.5, 1, 0.6],
          [0.4, 0.6, 1],
        ],
        x: "X",
        mediators: ["M"],
        y: "Y",
      }),
      "utf8",
    );
    const medRes = await runMatrixReanalysisCli(["mediation", medPath]);
    assert.equal(medRes.mode, "mediation");
    assert.equal(medRes.result.ok, true);

    const cfaPath = join(dir, "cfa.json");
    await writeFile(
      cfaPath,
      JSON.stringify({
        n: 300,
        observed: [
          [1, 0.56, 0.49],
          [0.56, 1, 0.42],
          [0.49, 0.42, 1],
        ],
        loadings: [[0.8], [0.7], [0.6]],
        uniquenesses: [0.36, 0.51, 0.64],
      }),
      "utf8",
    );
    const cfaRes = await runMatrixReanalysisCli(["cfa", cfaPath]);
    assert.equal(cfaRes.mode, "cfa");
    assert.equal(cfaRes.result.ok, true);

    const mcsePath = join(dir, "mcse.json");
    await writeFile(
      mcsePath,
      JSON.stringify({
        cells: [
          {
            label: "T1",
            metric: "type1_error",
            publishedValue: 0.05,
            publishedReplications: 1000,
            replicatedValue: 0.055,
            replicatedReplications: 1000,
          },
          {
            label: "T2",
            metric: "type1_error",
            publishedValue: 0.05,
            publishedReplications: 1000,
            replicatedValue: 0.14,
            replicatedReplications: 1000,
          },
        ],
      }),
      "utf8",
    );
    const mcseRes = await runMatrixReanalysisCli(["mcse", mcsePath]);
    assert.equal(mcseRes.mode, "mcse_grid");
    assert.equal(mcseRes.result.discrepantCount, 1);

    const mcseSinglePath = join(dir, "mcse-single.json");
    await writeFile(
      mcseSinglePath,
      JSON.stringify({
        label: "Single",
        metric: "proportion",
        publishedValue: 0.5,
        publishedReplications: 1000,
        replicatedValue: 0.51,
        replicatedReplications: 1000,
      }),
      "utf8",
    );
    const mcseSingleRes = await runMatrixReanalysisCli(["mcse", mcseSinglePath]);
    assert.equal(mcseSingleRes.mode, "mcse_cell");
    assert.equal(mcseSingleRes.result.verdict, "replicated");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
