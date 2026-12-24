import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const {
  auditPaperNumbersAgainstResults,
  auditReplicationPackage,
  auditReplicationReadme,
  auditReplicationScript,
  computeDmlResidualsSensitivity,
  computeHonestDiDBounds,
  computeOmvbRobustnessValue,
  computeOmvbSensitivityBounds,
} = require("../src/lib/forensics/replication-sensitivity.ts");
const { auditReplicationFindingsForGithub } = require("../src/lib/forensics/github-audit.ts");

// ============================================================================
// 1. reproai/reproai static replication-package checks
// ============================================================================

test("reproai: clean Stata & R scripts produce 0 diagnostics (no FPs on LaTeX escapes or #delimit)", () => {
  const cleanStata = `
version 18
clear all
#delimit ;
use "data/clean.dta", clear ;
* Table 1: Main results ;
reghdfe y treat, absorb(id year) vce(cluster id) ;
esttab using "output/table1.tex", replace ;
replace x = . ;
#delimit cr
`;
  const cleanR = `
library(fixest)
library(doRNG)
set.seed(2026)
# Figure 1: Event study
df <- readRDS("data/panel.rds")
tex_note <- "Jones:\\nmore \\\\tau_{1|2}"
pdf("output/fig1.pdf")
plot(df$x, df$y)
dev.off()
`;
  const rep = auditReplicationPackage([
    { path: "code/01_main.do", content: cleanStata },
    { path: "code/02_fig.R", content: cleanR },
  ]);
  assert.equal(rep.errorCount, 0);
  assert.equal(rep.warningCount, 0);
  assert.equal(rep.diagnostics.length, 0);
});

test("reproai: catches hardcoded paths, parent escape, Stata console prompt, deprecated options, missing version, %dopar% without doRNG, and incomplete LLM provenance", () => {
  const brokenStata = `
. reg y x
# invalid python comment in stata
cd ""
use "/Users/alice/Dropbox/paper/data.dta", clear
merge id using "../../outside/other.dta"
ssc install reghdfe
reghdfe y (x = z), absorb(id)
rdrobust y x, bwselect(CCT)
xtmixed y x || id:
* Table 2: Robustness
reg y x
`;
  const brokenR = `
library(rgdal)
remotes::install_github("user/pkg")
df <- read.csv("C:\\\\Users\\\\alice\\\\gpt4_survey.csv")
res <- foreach(i = 1:10) %dopar% { rnorm(5) }
`;

  const rep = auditReplicationPackage([
    { path: "analysis.do", content: brokenStata },
    { path: "run_llm.R", content: brokenR },
  ]);
  const types = new Set(rep.diagnostics.map((d) => d.checkType));
  for (const expected of [
    "reproai_stata_console_prompt",
    "reproai_stata_hash_comment",
    "reproai_stata_empty_cd",
    "reproai_absolute_path",
    "reproai_parent_dir_escape",
    "reproai_stata_old_merge_syntax",
    "reproai_stata_unpinned_ado_install",
    "reproai_stata_reghdfe_iv_syntax",
    "reproai_stata_rdrobust_deprecated_bw",
    "reproai_stata_legacy_command",
    "reproai_stata_missing_version",
    "reproai_exhibit_no_export",
    "reproai_r_deprecated_package",
    "reproai_unpinned_git_install",
    "reproai_r_nonreproducible_dopar",
    "reproai_llm_provenance_incomplete",
  ]) {
    assert.ok(types.has(expected), `Expected reproai diagnostic ${expected}`);
  }

  // LLM provenance passes when versioned model ID + temperature/seed are recorded
  const cleanLlmPy = `
# Generated with gpt-4o-2024-08-06, temperature=0.0, seed=42
import pandas as pd
df = pd.read_csv("data/gpt_labeled.csv")
`;
  const llmDiags = auditReplicationScript({ path: "score.py", content: cleanLlmPy });
  assert.equal(llmDiags.length, 0);
});

test("reproai anti-FP guards (ReproRepo benchmark): suppresses .ipynb JSON escapes, ~/.cache expanduser, and non-API ML files while keeping real TPs", () => {
  // FP 1 (ChemFlow): raw .ipynb JSON contains "score:\\n" / "e:\\n" strings — must unwrap code cells & reject \n escape false drives
  const ipynbJson = JSON.stringify({
    cells: [
      {
        cell_type: "code",
        source: ['print("value:\\n", score)\n', 'msg = "e:\\n" + "f:\\n"\n'],
      },
      {
        cell_type: "markdown",
        source: ["Compare with GPT and LLM baselines in /Users/example/docs"],
      },
    ],
  });
  assert.equal(
    auditReplicationScript({ path: "notebooks/optimization.ipynb", content: ipynbJson }).length,
    0,
  );

  // FP 2 (FETA): portable ~/.cache/clip and os.path.expanduser("~/...") must NOT be flagged
  const clipPy = `
import os
CACHE_DIR = os.path.expanduser("~/.cache/clip")
ALT_CACHE = "~/.cache"
`;
  assert.equal(auditReplicationScript({ path: "src/clip/clip.py", content: clipPy }).length, 0);

  // FP 3 (QueryStream / Game-RL / FETA): open-weights model definitions & non-API scripts mentioning llm/gpt must NOT trigger LLM provenance warning
  const hfModelPy = `
class Qwen2_5_VLForConditionalGeneration:
    # Compatible with llama / gpt style decoding
    def forward(self, input_ids):
        return input_ids
`;
  assert.equal(
    auditReplicationScript({ path: "qwen/modeling_qwen2_5_vl.py", content: hfModelPy }).length,
    0,
  );
  const visionTrainPy = `
def main(args):
    # train CLIP backbone (not an LLM API call)
    model_name = "clip-vit-b32-llm-align"
    return model_name
`;
  assert.equal(
    auditReplicationScript({ path: "src/training/main.py", content: visionTrainPy }).length,
    0,
  );

  // FP 4 (lrgb): ../../ from a file 2 directories deep (graphgps/loader/data-stats.ipynb) stays inside repo root!
  const nestedNb = JSON.stringify({
    cells: [{ cell_type: "code", source: ["ds = VOCSuperpixels(root='../../datasets/VOCSuperpixels')\n"] }],
  });
  assert.equal(
    auditReplicationScript({ path: "graphgps/loader/data-stats.ipynb", content: nestedNb }).length,
    0,
  );

  // TPs (PCRIL, VSOR, RED, FLUB) MUST still be caught via github-audit wiring!
  const ghFindings = auditReplicationFindingsForGithub([
    {
      name: "settings.py",
      content: 'DATA_ROOT = "E:\\\\wsCMRLab\\\\data\\\\processed\\\\flickr25k"\n',
    },
    {
      name: "tools/draw.py",
      content: 'OUT_DIR = "/home/zyf/code/Saliency-Ranking-main/tools/draw_TS/"\n',
    },
    {
      name: "human_coach_game.py",
      content: 'CKPT = "../../pretrained_models/executor_rnn.pt"\n',
    },
    {
      name: "code/openai_api.py",
      content: 'from openai import OpenAI\nclient = OpenAI()\nres = client.chat.completions.create(model=cfg.model, messages=msgs)\n',
    },
  ]);
  const rules = new Set(ghFindings.map((f) => f.rule));
  assert.ok(rules.has("reproai_absolute_path"));
  assert.ok(rules.has("reproai_parent_dir_escape"));
  assert.ok(rules.has("reproai_llm_provenance_incomplete"));
  assert.equal(ghFindings.length, 4);
});

test("readme-bot anti-FP guard: domain='auto' skips SSDE AEA checklist on ML conference repos while enforcing on social-science packages", () => {
  const mlReadme = `
# HDR-4DGS (ICLR 2026)
Official PyTorch implementation.
## Installation
\`\`\`bash
conda create -n hdr4dgs python=3.10
pip install -r requirements.txt
\`\`\`
## Training
\`\`\`bash
python train.py --config configs/default.yaml
\`\`\`
`;
  const mlAuto = auditReplicationReadme(mlReadme, { domain: "auto" });
  assert.equal(mlAuto.applicable, false);
  assert.equal(mlAuto.detectedDomain, "non-ssde");
  assert.equal(mlAuto.diagnostics.length, 0);

  const econAuto = auditReplicationReadme(
    "# Overview\nRun code/master.do in Stata 18 to replicate Table 1.\n",
    { domain: "auto" },
  );
  assert.equal(econAuto.applicable, true);
  assert.equal(econAuto.detectedDomain, "social-science");
  assert.ok(econAuto.diagnostics.some((d) => d.checkType === "ssde_readme_missing_sections"));
});

// ============================================================================
// 2. social-science-data-editors/readme-bot SSDE README conformance
// ============================================================================

test("readme-bot: complete SSDE README scores 1.0 with 0 diagnostics; incomplete template triggers expected flags", () => {
  const completeReadme = `
# Overview
Replication package for Example Study (2026).

## Data Availability and Provenance Statements
All data are publicly available at Zenodo DOI 10.5281/zenodo.123456.

## Dataset List
- data/panel.csv (public, derived from Census)

## Computational Requirements
- Stata MP 18.0 and R 4.4.1
- Random seed set via \`set seed 202601\` in master.do.
- Approximate runtime: 15 minutes on 8-core laptop (16 GB RAM).

## Description of Programs/Code
- code/master.do runs cleaning, estimation, and exhibit export.

## Instructions to Replicators
1. Run \`stata-mp -b do code/master.do\`.

## List of Tables and Programs
- Table 1 -> code/01_main.do -> output/table1.tex

## References
Census Bureau (2025).
`;
  const cleanRep = auditReplicationReadme(completeReadme, { requiresRandomSeed: true });
  assert.equal(cleanRep.scoreFraction, 1);
  assert.equal(cleanRep.diagnostics.length, 0);

  const incompleteReadme = `
# Overview
Guidance: Delete this text before submitting.
[AUTHOR TO PROVIDE: data citation]
Run code/main.do to reproduce results.
`;
  const badRep = auditReplicationReadme(incompleteReadme, { requiresRandomSeed: true });
  const types = new Set(badRep.diagnostics.map((d) => d.checkType));
  assert.ok(types.has("ssde_readme_unremoved_placeholders"));
  assert.ok(types.has("ssde_readme_missing_sections"));
  assert.ok(types.has("ssde_readme_missing_software_version"));
  assert.ok(types.has("ssde_readme_missing_runtime"));
  assert.ok(types.has("ssde_readme_missing_seed_note"));
});

// ============================================================================
// 3. ASSERT-KTH/osaudit mechanical number traceability
// ============================================================================

test("osaudit: traces exact/derived numbers, catches untraced/mismatched derivations, and flags dense chance matches", () => {
  const results = {
    "survey.total": 400,
    "survey.passed": 300,
    "model.r2": 0.8421,
  };
  const claims = [
    { raw: "400", value: 400, decimals: 0, percent: false, location: "p.2" },
    { raw: "0.84", value: 0.84, decimals: 2, percent: false, location: "p.3" },
    { raw: "75.0%", value: 75.0, decimals: 1, percent: true, location: "p.4" }, // untraced directly, suggests survey.passed / survey.total
    { raw: "100", value: 100, decimals: 0, percent: false, location: "p.5" }, // derived: 400 - 300 = 100
    { raw: "0.51", value: 0.51, decimals: 2, percent: false, location: "p.6" }, // wrong declared derivation
  ];
  const derivations = [
    { printedRaw: "100", expression: "survey.total - survey.passed", computedValue: 100 },
    { printedRaw: "0.51", expression: "model.r2 / 2", computedValue: 0.42105 },
  ];

  const rep = auditPaperNumbersAgainstResults(claims, results, derivations);
  assert.equal(rep.tracedCount, 3);
  assert.equal(rep.untracedCount, 1);
  assert.equal(rep.deriveMismatchCount, 1);
  const untraced = rep.diagnostics.find((d) => d.checkType === "osaudit_untraced_number");
  assert.ok(untraced && untraced.message.includes("survey.passed / survey.total"));
  assert.ok(rep.diagnostics.some((d) => d.checkType === "osaudit_derive_mismatch"));

  // Dense results table triggers osaudit_chance_match (> 5 of 10 adjacent integers present)
  const denseResults = {};
  for (let k = 1; k <= 30; k += 1) denseResults[`row_${k}`] = k;
  const denseRep = auditPaperNumbersAgainstResults(
    [{ raw: "15", value: 15, decimals: 0, percent: false }],
    denseResults,
  );
  assert.equal(denseRep.chanceMatchCount, 1);
  assert.ok(denseRep.diagnostics.some((d) => d.checkType === "osaudit_chance_match"));
});

// ============================================================================
// 4. asheshrambachan/HonestDiD Rambachan-Roth sensitivity bounds
// ============================================================================

test("HonestDiD: exact Delta^RM(Mbar) & Delta^SD(M) bounds and breakdown points on clean vs fragile event studies", () => {
  // Clean strong effect: pre-betas tiny (max jump = 0.02), post beta_1 = 0.25, SE = 0.03
  // RM breakdown point = 0.25 / 0.02 = 12.5; CI breakdown = (0.25 - 1.96*0.03) / 0.02 = 9.56
  const strong = computeHonestDiDBounds({
    preBetas: [-0.01, 0.01, -0.01],
    postBetas: [0.25, 0.28],
    postSe: 0.03,
  });
  assert.ok(Math.abs(strong.maxPreFirstDiff - 0.02) < 1e-12);
  assert.ok(Math.abs(strong.rmBreakdownPoint - 12.5) < 1e-9);
  assert.ok(strong.rmBreakdownCi > 9.5);
  assert.equal(strong.diagnostics.length, 0);

  // Fragile event study: pre-period jump = 0.20, post beta_1 = 0.12, SE = 0.04 (t = 3.0 looks significant!)
  // CI breakdown = (0.12 - 1.95996*0.04) / 0.20 = 0.208 < 0.5 -> flags fragile parallel trends!
  const fragile = computeHonestDiDBounds({
    preBetas: [-0.20, -0.20],
    postBetas: [0.12],
    postSe: 0.04,
  });
  assert.ok(Math.abs(fragile.maxPreFirstDiff - 0.20) < 1e-12);
  assert.ok(Math.abs(fragile.rmBreakdownPoint - 0.6) < 1e-9);
  assert.ok(fragile.rmBreakdownCi > 0.2 && fragile.rmBreakdownCi < 0.22);
  assert.ok(
    fragile.diagnostics.some((d) => d.checkType === "honestdid_fragile_parallel_trends"),
    "Expected fragile parallel-trends diagnostic",
  );
  // Delta^SD(M=0): linear extrapolation of lastPreSlope = 0 - (-0.20) = +0.20 shifts center to 0.12 - 0.20 = -0.08
  assert.ok(Math.abs(fragile.sdGrid[0].lb - -0.08) < 1e-9);
});

// ============================================================================
// 5. syrgkanislab/omvb causal-ML OVB sensitivity bounds & exact RV
// ============================================================================

test("omvb: exact sensitivity bounds, analytical RV, and LinearDML sample-residual parity", () => {
  // Analytical check: theta = 2.0, S = 1.0, eta_Y^2 = 0.2, eta_A^2 = 0.2 => C_A^2 = 0.25 => bias = sqrt(0.05)
  const res = computeOmvbSensitivityBounds({
    theta: 2.0,
    sigmaSq: 1.0,
    nuSq: 1.0,
    mode: "dr",
    etaYSq: 0.2,
    etaASq: 0.2,
  });
  assert.ok(Math.abs(res.biasBound - Math.sqrt(0.05)) < 1e-12);
  assert.equal(res.includesNull, false);
  // Check exact RV satisfies S * sqrt(RV^2 / (1 - RV)) == |theta|
  const rv = computeOmvbRobustnessValue(2.0, 1.0, 0);
  const checkBias = 1.0 * Math.sqrt((rv * rv) / (1 - rv));
  assert.ok(Math.abs(checkBias - 2.0) < 1e-12);

  // Fragile estimate (RV < 2%) triggers omvb_low_robustness_value warning
  const fragileOmvb = computeOmvbSensitivityBounds({
    theta: 0.01,
    sigmaSq: 1.0,
    nuSq: 1.0,
    mode: "dml",
    etaYSq: 0.05,
    etaASq: 0.05,
  });
  assert.ok(fragileOmvb.robustnessValue < 0.02);
  assert.ok(fragileOmvb.diagnostics.some((d) => d.checkType === "omvb_low_robustness_value"));

  // Sample-level LinearDML residual test: yRes = 2 * tRes + noise
  const tRes = [-2, -1, 1, 2, -2, -1, 1, 2];
  const yRes = [-3.9, -2.1, 2.1, 3.9, -4.1, -1.9, 1.9, 4.1];
  const dml = computeDmlResidualsSensitivity(yRes, tRes, 0.05, 0.05, 0.05);
  assert.ok(Math.abs(dml.theta - 2.0) < 1e-9);
  assert.equal(dml.includesNull, false);
  assert.equal(dml.ciIncludesNull, false);
  assert.ok(dml.seTheta > 0 && dml.seLower > 0 && dml.seUpper > 0);
});
