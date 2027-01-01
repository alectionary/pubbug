import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const {
  findRumplusBinary,
  auditMplusPairWithRumplus,
  refitTable1SemWithRumplus,
  refitWlsmvWithRumplus,
  refitMixtureWithRumplus,
  refitIndirectWithRumplus,
  refitTwoLevelWithRumplus,
  refitBayesWithRumplus,
  refitMultiGroupInvarianceWithRumplus,
  refitEfaWithRumplus,
  runDifftestWithRumplus,
} = tsReq("../src/lib/forensics/rumplus-bridge.ts");

const SAMPLE_CORR = [
  [1.0, 0.58, 0.51, 0.29, 0.23, 0.21],
  [0.58, 1.0, 0.47, 0.24, 0.22, 0.19],
  [0.51, 0.47, 1.0, 0.21, 0.19, 0.17],
  [0.29, 0.24, 0.21, 1.0, 0.61, 0.54],
  [0.23, 0.22, 0.19, 0.61, 1.0, 0.52],
  [0.21, 0.19, 0.17, 0.54, 0.52, 1.0],
];
const SAMPLE_SDS = [1.05, 0.98, 0.92, 1.08, 1.01, 0.95];

test("RumPlus bridge degrades gracefully when binary is absent", () => {
  const prev = process.env.RUMPLUS_BIN;
  process.env.RUMPLUS_BIN = "/nonexistent/path/to/rumplus-missing";
  try {
    assert.equal(findRumplusBinary("/nonexistent/path/to/rumplus-missing"), null);
  } finally {
    if (prev === undefined) delete process.env.RUMPLUS_BIN;
    else process.env.RUMPLUS_BIN = prev;
  }
});

test("RumPlus bridge refits Table-1 correlation matrix and flags fabricated Table-2 fit indices", (t) => {
  if (!findRumplusBinary()) {
    t.skip("RUMPLUS_BIN not set and `rumplus` not on PATH");
    return;
  }

  // 1. Clean honest Table 2 fit -> 0 discrepancies
  const clean = refitTable1SemWithRumplus({
    label: "Honest 2-Factor CFA",
    nObs: 400,
    varNames: ["x1", "x2", "x3", "x4", "x5", "x6"],
    matrix: SAMPLE_CORR,
    matrixType: "CORRELATION",
    sds: SAMPLE_SDS,
    modelStatements: ["f1 BY x1-x3;", "f2 BY x4-x6;"],
    reportedFit: { chi2: 1.86, df: 8, cfi: 1.0, rmsea: 0.0 },
  });
  assert.ok(clean, "expected RumPlus refit result");
  assert.equal(clean.run.converged, true);
  assert.equal(clean.run.fit.df, 8);
  assert.equal(clean.run.fit.n_free_params, 13);
  assert.ok(Math.abs(clean.run.fit.chi2 - 1.862) < 0.05);
  assert.equal(clean.discrepancies.length, 0);

  // 2. Fabricated / modified Table 2 fit -> catches df, chi2, CFI, RMSEA contradictions
  const bad = refitTable1SemWithRumplus({
    label: "Contradictory 2-Factor CFA",
    nObs: 400,
    varNames: ["x1", "x2", "x3", "x4", "x5", "x6"],
    matrix: SAMPLE_CORR,
    matrixType: "CORRELATION",
    sds: SAMPLE_SDS,
    modelStatements: ["f1 BY x1-x3;", "f2 BY x4-x6;"],
    reportedFit: { chi2: 45.2, df: 6, cfi: 0.91, rmsea: 0.11 },
  });
  assert.ok(bad);
  assert.ok(
    bad.discrepancies.length >= 3,
    `expected >=3 discrepancies on contradictory Table 2, got ${bad.discrepancies.length}`,
  );
});

test("RumPlus bridge cross-audits paired .inp and .out files into PubBug CodeAuditFindings", (t) => {
  if (!findRumplusBinary()) {
    t.skip("RUMPLUS_BIN not set and `rumplus` not on PATH");
    return;
  }

  const inp = `
    DATA: FILE = s.dat; TYPE = COVARIANCE; NOBSERVATIONS = 300;
    VARIABLE: NAMES = x1-x6;
    ANALYSIS: ESTIMATOR = MLR;
    MODEL:
      f1 BY x1-x3;
      f2 BY x4-x6;
      x3@0;
  `;
  const out = `
    Mplus VERSION 8.8
    Number of observations                                         300
    Estimator                                                       ML
    Number of Free Parameters                       15
    H0 Value                                 -2000.000
    H1 Value                                 -1990.000
    Akaike (AIC)                              4199.000
    Chi-Square Test of Model Fit
      Value                                       20.000
      Degrees of Freedom                               6
  `;

  const res = auditMplusPairWithRumplus(inp, out, { inpName: "study1.inp", outName: "study1.out" });
  assert.ok(res);
  assert.equal(res.loweredP, 12);
  assert.equal(res.loweredDf, 9);
  assert.ok(
    res.findings.some((f) => f.rule === "mplus_out_heywood_estimate"),
    "expected @0 Heywood masking finding",
  );
  assert.ok(
    res.findings.some((f) => f.rule === "mplus_out_ic_mismatch"),
    "expected AIC contradiction finding",
  );
  assert.ok(
    res.findings.some((f) => f.rule === "mplus_or_lavaan_estimator_pitfall"),
    "expected .inp/.out estimator & df mismatch findings",
  );
});

test("RumPlus bridge refits ordinal WLSMV CFA and 3-class LPA mixture models", (t) => {
  if (!findRumplusBinary()) {
    t.skip("RUMPLUS_BIN not set and `rumplus` not on PATH");
    return;
  }

  // Deterministic PRNG for reproducible tests
  let seed = 424242;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed + 0.5) / 4294967296;
  };
  const randn = () => Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());

  // 1. Ordinal 4-category Likert WLSMV CFA
  const ordRows = [];
  const lambdas = [0.8, 0.75, 0.7, 0.65];
  for (let i = 0; i < 300; i++) {
    const f = randn();
    ordRows.push(
      lambdas.map((lam) => {
        const y = lam * f + Math.sqrt(1 - lam * lam) * randn();
        return y < -0.7 ? 1 : y < 0 ? 2 : y < 0.7 ? 3 : 4;
      }),
    );
  }
  const wlsmv = refitWlsmvWithRumplus({
    label: "Ordinal Likert CFA",
    varNames: ["u1", "u2", "u3", "u4"],
    rows: ordRows,
    modelStatements: ["f1 BY u1-u4;"],
    reportedFit: { df: 5, cfi: 0.7 }, // Deliberately wrong df & CFI
  });
  assert.ok(wlsmv);
  assert.equal(wlsmv.run.estimator, "WLSMV");
  assert.equal(wlsmv.run.fit.df, 2);
  assert.equal(wlsmv.discrepancies.length, 2);

  // 2. 3-class continuous LPA Mixture
  const lpaRows = [];
  const centers = [
    [-2.0, -2.0, -1.5],
    [0.0, 0.0, 0.0],
    [2.0, 2.0, 1.5],
  ];
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < 100; i++) {
      lpaRows.push(centers[c].map((m) => m + 0.5 * randn()));
    }
  }
  const lpa = refitMixtureWithRumplus({
    label: "3-Class LPA",
    kind: "LPA",
    varNames: ["y1", "y2", "y3"],
    nClasses: 3,
    rows: lpaRows,
    reported: { nFreeParams: 22, entropy: 0.65 }, // Exact Mplus p = (3-1)+(3+1)*3 = 14, entropy > 0.90
  });
  assert.ok(lpa);
  assert.equal(lpa.run.mixture_kind, "LPA");
  assert.equal(lpa.run.n_free_params, 14);
  assert.equal(lpa.run.best_ll_replicated, true);
  assert.ok(lpa.run.entropy > 0.9);
  assert.equal(lpa.discrepancies.length, 2);
});

test("RumPlus bridge refits MODEL INDIRECT, TWOLEVEL, BAYES, and Multi-Group invariance ladders", (t) => {
  if (!findRumplusBinary()) {
    t.skip("RUMPLUS_BIN not set and `rumplus` not on PATH");
    return;
  }

  let seed = 987654;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed + 0.5) / 4294967296;
  };
  const randn = () => Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());

  // 1. MODEL INDIRECT + MODEL CONSTRAINT
  const medRows = [];
  for (let i = 0; i < 250; i++) {
    const x = randn();
    const m = 0.6 * x + 0.8 * randn();
    const y = 0.5 * m + 0.25 * x + 0.7 * randn();
    medRows.push([x, m, y]);
  }
  const ind = refitIndirectWithRumplus({
    label: "Mediation Study",
    varNames: ["x", "m", "y"],
    rows: medRows,
    modelStatements: ["m ON x (a);", "y ON m (b) x (c);"],
    indirectStatements: ["y IND x;"],
    constraintStatements: ["NEW(ab);", "ab = a * b;"],
    reported: { totalIndirect: 0.85, totalIndirectSe: 0.01 }, // Deliberately wrong
  });
  assert.ok(ind);
  assert.ok(ind.run.indirect_effects && ind.run.indirect_effects.length === 1);
  assert.ok(ind.discrepancies.length >= 1);

  // 2. TWOLEVEL unbalanced CFA
  const cids = [];
  const mlmRows = [];
  for (let j = 0; j < 40; j++) {
    const nj = 5 + (j % 5);
    const fb = 0.7 * randn();
    const ub = [1.0, 0.85, 0.75, 0.65].map((l) => l * fb + 0.35 * randn());
    for (let i = 0; i < nj; i++) {
      const fw = randn();
      cids.push(`C${j}`);
      mlmRows.push([1.0, 0.85, 0.75, 0.65].map((l, k) => 1.0 + ub[k] + l * fw + 0.6 * randn()));
    }
  }
  const twoL = refitTwoLevelWithRumplus({
    label: "Multilevel CFA",
    varNames: ["y1", "y2", "y3", "y4"],
    clusterIds: cids,
    rows: mlmRows,
    withinStatements: ["fw BY y1-y4;"],
    betweenStatements: ["fb BY y1-y4;"],
    reported: { df: 10 }, // True df = 4
  });
  assert.ok(twoL);
  assert.equal(twoL.run.fit.df, 4);
  assert.equal(twoL.discrepancies.length, 1);

  // 3. BAYES MCMC CFA
  const bayes = refitBayesWithRumplus({
    label: "Bayes 2-Factor CFA",
    nObs: 400,
    varNames: ["x1", "x2", "x3", "x4", "x5", "x6"],
    matrix: SAMPLE_CORR,
    matrixType: "CORRELATION",
    sds: SAMPLE_SDS,
    modelStatements: ["f1 BY x1-x3;", "f2 BY x4-x6;"],
    iterations: 2000,
    reported: { ppp: 1.25 }, // Out-of-bounds PPP
  });
  assert.ok(bayes);
  assert.equal(bayes.run.estimator, "BAYES");
  assert.ok(bayes.run.fit.ppp >= 0 && bayes.run.fit.ppp <= 1);
  assert.equal(bayes.discrepancies.length, 1);

  // 4. Multi-Group Invariance Ladder (Configural -> Metric -> Scalar)
  const grpVals = [];
  const mgRows = [];
  for (let i = 0; i < 160; i++) {
    const f1 = randn();
    grpVals.push("1");
    mgRows.push([1.0 * f1 + 0.5 * randn(), 0.8 * f1 + 0.5 * randn(), 0.7 * f1 + 0.5 * randn(), 0.6 * f1 + 0.5 * randn()]);
    const f2 = 0.5 + 1.1 * randn();
    grpVals.push("2");
    mgRows.push([1.0 * f2 + 0.5 * randn(), 0.8 * f2 + 0.5 * randn(), 0.7 * f2 + 0.5 * randn(), 0.7 + 0.6 * f2 + 0.5 * randn()]);
  }
  const mg = refitMultiGroupInvarianceWithRumplus({
    label: "Invariance Ladder",
    varNames: ["x1", "x2", "x3", "x4"],
    groupCodes: [
      { code: "1", name: "G1" },
      { code: "2", name: "G2" },
    ],
    groupValues: grpVals,
    rows: mgRows,
    modelStatements: ["f1 BY x1-x4;"],
    reportedScalarDeltaChi2: 1.2, // Deliberately understated vs true intercept shift
  });
  assert.ok(mg);
  assert.equal(mg.configural.fit.df, 4);
  assert.equal(mg.metric.fit.df, 7);
  assert.equal(mg.scalar.fit.df, 10);
  assert.equal(mg.discrepancies.length, 1);
});

test("RumPlus bridge refits EFA and runs nested WLSMV/ML difftest", (t) => {
  if (!findRumplusBinary()) {
    t.skip("RUMPLUS_BIN not set and `rumplus` not on PATH");
    return;
  }

  let seed = 135791;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed + 0.5) / 4294967296;
  };
  const randn = () => Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());

  const efaRows = [];
  for (let i = 0; i < 200; i++) {
    const f1 = randn();
    const f2 = randn();
    efaRows.push([
      0.8 * f1 + 0.5 * randn(),
      0.75 * f1 + 0.5 * randn(),
      0.7 * f1 + 0.5 * randn(),
      0.8 * f2 + 0.5 * randn(),
      0.75 * f2 + 0.5 * randn(),
      0.7 * f2 + 0.5 * randn(),
    ]);
  }
  const efa = refitEfaWithRumplus({
    label: "2-Factor EFA",
    varNames: ["x1", "x2", "x3", "x4", "x5", "x6"],
    rows: efaRows,
    minFactors: 1,
    maxFactors: 2,
    rotation: "VARIMAX",
    reported: { nFactors: 2, df: 9 }, // True 2-factor df on 6 vars is 4
  });
  assert.ok(efa);
  assert.equal(efa.run.solutions.length, 2);
  assert.equal(efa.run.solutions[1].df, 4);
  assert.equal(efa.discrepancies.length, 1);

  const dataStr = efaRows.map((r) => r.map((v) => v.toFixed(4)).join(" ")).join("\n");
  const h0 = "DATA: FILE = data.dat;\nVARIABLE: NAMES = x1-x6;\nMODEL: f1 BY x1-x6;";
  const h1 = "DATA: FILE = data.dat;\nVARIABLE: NAMES = x1-x6;\nMODEL: f1 BY x1-x3; f2 BY x4-x6;";
  const diff = runDifftestWithRumplus(h0, h1, dataStr);
  assert.ok(diff);
  assert.equal(diff.method, "ML_LRT");
  assert.equal(diff.df_diff, 1);
  assert.ok(diff.chi2_diff > 20, `expected strong nested LRT chi2_diff, got ${diff.chi2_diff}`);
});
