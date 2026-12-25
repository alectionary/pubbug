import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { require as tsReq } from "./load-engine.mjs";

const { auditJuliaCodeFile } = tsReq("../src/lib/forensics/julia-code-audit.ts");
const { auditMlCodeFiles } = tsReq("../src/lib/forensics/code-audit.ts");
const { LOCAL_DOSSIER_EXTENSIONS } = tsReq("../src/lib/local-dossier.ts");
const { validateDisagreementRecords } = tsReq(
  "../src/lib/forensics/dissertation-inventory.ts",
);

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBBUG_CLI = path.join(ROOT_DIR, "bin", "pubbug.mjs");
const DISSERTATION_CLI = path.join(ROOT_DIR, "bin", "dissertation.mjs");

test("PUBBUG_OFFLINE_ONLY=1 blocks remote CLI commands while allowing offline commands and exposing offline-lock capability", () => {
  const verOut = execFileSync(process.execPath, [PUBBUG_CLI, "version", "--json"], {
    encoding: "utf8",
    env: { ...process.env, PUBBUG_OFFLINE_ONLY: "1" },
  });
  const ver = JSON.parse(verOut);
  assert.ok(ver.capabilities.includes("offline-lock"));

  const remoteCmds = [
    ["audit", "10.1000/test"],
    ["lookup", "10.1000/test"],
    ["screen-citations", "10.1000/test"],
    ["code-audit", "https://github.com/example/repo"],
    ["ideas"],
    ["compute", "status"],
  ];

  for (const args of remoteCmds) {
    const res = spawnSync(process.execPath, [PUBBUG_CLI, ...args], {
      encoding: "utf8",
      env: { ...process.env, PUBBUG_OFFLINE_ONLY: "1", PUBBUG_API_URL: "http://127.0.0.1:1" },
    });
    assert.equal(res.status, 1, `Expected exit 1 for offline-blocked "${args.join(" ")}"`);
    assert.match(
      res.stderr,
      /PUBBUG_OFFLINE_ONLY=1 blocked remote network request/i,
      `Expected offline-lock message for "${args.join(" ")}"`,
    );
  }
});

test("Julia (.jl) code audit catches pre-split leakage, circular selection, seed scanning, and unseeded RNG with zero FPs", () => {
  assert.equal(LOCAL_DOSSIER_EXTENSIONS.has(".jl"), true);

  const leakyJl = [
    "using StatsBase, MLJ",
    "dt = fit(ZScoreTransform, X, dims=2)",
    "train, test = partition(eachindex(y), 0.8)",
    "p_values = feature_tests(X, y)",
    "sel = findall(p_values .< 0.05)",
    "mach = machine(model, X[:, sel], y)",
    "for seed in 1:50",
    "  Random.seed!(seed)",
    "end",
  ].join("\n");

  const findings = auditJuliaCodeFile({ name: "scripts/leaky.jl", content: leakyJl });
  const rules = new Set(findings.map((f) => f.rule));
  assert.ok(rules.has("julia_presplit_preprocess"));
  assert.ok(rules.has("julia_circular_feature_selection"));
  assert.ok(rules.has("julia_seed_scan_loop"));

  // Unseeded top-level RNG is flagged, while nested comments and pure function helpers stay clean
  const unseededJl = [
    "#= Random.seed!(42) #= nested comment =# =#",
    "draws = randn(100)",
  ].join("\n");
  const unseeded = auditMlCodeFiles([{ name: "sim.jl", content: unseededJl }], "sim.jl");
  assert.equal(unseeded.findings.length, 1);
  assert.equal(unseeded.findings[0].rule, "julia_unseeded_rng");

  const cleanSeededJl = [
    "using Random",
    "Random.seed!(202604)",
    "draws = randn(100)",
  ].join("\n");
  assert.deepEqual(auditJuliaCodeFile({ name: "clean.jl", content: cleanSeededJl }), []);

  const pureHelperJl = [
    "function draw_sample(n)",
    "  return randn(n)",
    "end",
  ].join("\n");
  assert.deepEqual(auditJuliaCodeFile({ name: "helper.jl", content: pureHelperJl }), []);
});

test("pubbug verify --ci scans Julia (.jl) supplements offline end-to-end", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-julia-verify-"));
  try {
    const leakyPath = path.join(tmpDir, "analysis.jl");
    const cleanPath = path.join(tmpDir, "clean.jl");
    fs.writeFileSync(
      leakyPath,
      "using StatsBase\ndt = fit(ZScoreTransform, X)\ntrain, test = partition(eachindex(y), 0.8)\n",
      "utf8",
    );
    fs.writeFileSync(cleanPath, "using Random\nRandom.seed!(1)\nx = randn(10)\n", "utf8");

    const badRes = spawnSync(process.execPath, [PUBBUG_CLI, "verify", leakyPath, "--ci"], {
      encoding: "utf8",
      env: { ...process.env, PUBBUG_OFFLINE_ONLY: "1" },
    });
    assert.equal(badRes.status, 1);
    const badReceipt = JSON.parse(badRes.stdout);
    assert.ok(badReceipt.flagged >= 1);
    assert.ok(badReceipt.findings.some((f) => f.ruleId === "code.julia_presplit_preprocess"));

    const okRes = spawnSync(process.execPath, [PUBBUG_CLI, "verify", cleanPath, "--ci"], {
      encoding: "utf8",
      env: { ...process.env, PUBBUG_OFFLINE_ONLY: "1" },
    });
    assert.equal(okRes.status, 0);
    const okReceipt = JSON.parse(okRes.stdout);
    assert.equal(okReceipt.flagged, 0);
    assert.equal(okReceipt.files.length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("validateDisagreementRecords supports author_draft vs external_replication modes and workbench hypothesis normalization", () => {
  // 1. Open manual author_draft entry passes under mode: "author_draft"
  const openManual = {
    disagreements: [
      {
        id: "dis-open-1",
        exhibit: "Table 2.1",
        reported: "p = 0.045",
        computed: "p = 0.052",
        status: "open",
        source_detector: "ui",
      },
    ],
  };
  assert.equal(
    validateDisagreementRecords(openManual, { mode: "author_draft" }).valid,
    true,
  );
  // Same open entry fails under default strict external_replication mode
  assert.equal(validateDisagreementRecords(openManual).valid, false);

  // 2. AI-assisted open entry still enforces strict Two-Hypothesis check even in author_draft mode
  const openAi = {
    disagreements: [
      {
        id: "dis-ai-1",
        exhibit: "Table 2.1",
        reported: "p = 0.045",
        computed: "p = 0.052",
        status: "open",
        source_detector: "ai-helper",
      },
    ],
  };
  assert.equal(validateDisagreementRecords(openAi, { mode: "author_draft" }).valid, false);

  // 3. Closed workbench disagreement with hypotheses ("ours"/"check" + "draft"/"source") validates strictly
  const closedWorkbench = {
    disagreements: [
      {
        id: "dis-closed-1",
        exhibit: "Table 3.2",
        reported: "CFI = 0.961",
        computed: "CFI = 0.948",
        status: "fixed_in_prose",
        hypotheses: [
          {
            side: "check",
            statement: "Estimator mismatch between ML and MLR scaling in lavaan refit",
            tested: true,
            outcome: "Both ML and MLR reproduce CFI = 0.948 across printed covariance matrix",
          },
          {
            side: "draft",
            statement: "Printed CFI in Table 3.2 was copied from preliminary unrefined model",
            tested: true,
            outcome: "Matches Table 3.1 unrefined model CFI = 0.961",
          },
        ],
      },
    ],
  };
  const strictRes = validateDisagreementRecords(closedWorkbench, { mode: "external_replication" });
  assert.equal(strictRes.valid, true, strictRes.errors.join("; "));
  assert.equal(strictRes.verifiedDiscrepancies, 1);

  // 4. CLI `dissertation validate --disagreements ... --mode author_draft` vs default strict mode
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-dis-mode-"));
  try {
    const disPath = path.join(tmpDir, "disagreements.json");
    fs.writeFileSync(disPath, JSON.stringify(openManual, null, 2), "utf8");

    const draftCli = spawnSync(
      process.execPath,
      [DISSERTATION_CLI, "validate", "--disagreements", disPath, "--mode", "author_draft"],
      { encoding: "utf8" },
    );
    assert.equal(draftCli.status, 0, draftCli.stderr || draftCli.stdout);

    const strictCli = spawnSync(
      process.execPath,
      [DISSERTATION_CLI, "validate", "--disagreements", disPath],
      { encoding: "utf8" },
    );
    assert.equal(strictCli.status, 2);

    const badModeCli = spawnSync(
      process.execPath,
      [DISSERTATION_CLI, "validate", "--disagreements", disPath, "--mode", "bogus"],
      { encoding: "utf8" },
    );
    assert.equal(badModeCli.status, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Julia training-only and unknown selection scopes do not establish leakage", () => {
  for (const scores of ["feature_tests(Xtr, ytr)", "feature_tests(X[train, :], y[train])", "external_scores"]) {
    const content = [
      "train, test = partition(eachindex(y), 0.8)",
      "p_values = feature_tests(X, y)",
      "p_values = " + scores,
      "sel = findall(p_values .< 0.05)",
      "mach = machine(model, Xtr[:, sel], ytr)",
      "predict(mach, Xtest[:, sel])",
    ].join("\n");
    assert.ok(!auditJuliaCodeFile({ name: "holdout.jl", content }).some(f => f.rule === "julia_circular_feature_selection"));
  }
});
