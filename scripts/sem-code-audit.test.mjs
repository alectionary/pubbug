import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const { auditMlCodeFiles } = tsReq("../src/lib/forensics/code-audit.ts");
const { parseGithubRepo, parseGithubTarget } = tsReq(
  "../src/lib/forensics/github-audit.ts",
);

test("parseGithubTarget preserves branch and subdir for monorepo paper URLs while parseGithubRepo stays backwards-compatible", () => {
  assert.deepEqual(
    parseGithubRepo("https://github.com/McIntyre-Lab/papers/tree/master/fear_sem_sd_2015"),
    { owner: "McIntyre-Lab", repo: "papers" },
  );
  assert.deepEqual(
    parseGithubTarget("https://github.com/McIntyre-Lab/semnet"),
    { owner: "McIntyre-Lab", repo: "semnet", branch: undefined, subdir: undefined },
  );
  assert.deepEqual(
    parseGithubTarget(
      "https://github.com/McIntyre-Lab/papers/tree/master/fear_sem_sd_2015",
    ),
    {
      owner: "McIntyre-Lab",
      repo: "papers",
      branch: "master",
      subdir: "fear_sem_sd_2015",
    },
  );
  assert.deepEqual(
    parseGithubTarget(
      "https://github.com/McIntyre-Lab/papers/blob/master/fear_sem_sd_2015/scripts/run_dspr_all_simulation.R",
    ),
    {
      owner: "McIntyre-Lab",
      repo: "papers",
      branch: "master",
      subdir: "fear_sem_sd_2015/scripts/run_dspr_all_simulation.R",
    },
  );
});

test("code-audit flags R rnorm(mean, variance) bug in Fear et al. DSPR simulation and skips fixed CEGS sqrt(x[2])", () => {
  const buggyDspr = `
library(lavaan)
allDat <- read.csv('dspr_all_mean_and_variances.csv', header=TRUE)
simAll <- function(mydat, numGenes){
    simDist <- mydat[sample(nrow(mydat), numGenes, replace=TRUE),]
    simDat <- apply(simDist, 1, function(x) rnorm(75, x[1], x[2]))
    return(simDat)
}
`;
  const fixedCegs = `
library(lavaan)
allDat <- read.csv('all_mean_and_variances.csv', header=TRUE)
simAll <- function(mydat, numGenes){
    simDist <- mydat[sample(nrow(mydat), numGenes, replace=TRUE),]
    simDat <- apply(simDist, 1, function(x) rnorm(75, x[1], sqrt(x[2])))
    return(simDat)
}
`;
  const directVarArg = `
gene_var <- var(expr)
sim <- rnorm(100, mean(expr), gene_var)
`;
  const directSdArg = `
gene_sd <- sd(expr)
sim <- rnorm(100, mean(expr), gene_sd)
`;

  const report = auditMlCodeFiles(
    [
      { name: "scripts/run_dspr_all_simulation.R", content: buggyDspr },
      { name: "scripts/run_cegs_all_simulation.R", content: fixedCegs },
      { name: "scripts/direct_var.R", content: directVarArg },
      { name: "scripts/direct_sd.R", content: directSdArg },
    ],
    "McIntyre-Lab/papers@master/fear_sem_sd_2015",
  );

  const varBugs = report.findings.filter(
    (f) => f.rule === "r_rnorm_variance_as_sd",
  );
  assert.equal(varBugs.length, 2);
  assert.ok(varBugs.some((f) => f.file.includes("run_dspr_all_simulation.R")));
  assert.ok(varBugs.some((f) => f.file.includes("direct_var.R")));
  assert.ok(!varBugs.some((f) => f.file.includes("run_cegs_all_simulation.R")));
  assert.ok(!varBugs.some((f) => f.file.includes("direct_sd.R")));
});

test("code-audit flags SAS PROC CALIS FIML baseline BIC subtraction across added genes", () => {
  const sasScript = `
data _null_;
    set SEM.cegsV_ag_yp2_stack_bic (obs = 38);
    where model eq 'Model_Baseline';
    call symput('BIC', BIC);
run;
data flag_add;
    set SEM.cegsV_ag_yp2_stack_bic;
    if model eq 'Model_Baseline' then flag_add = 0;
    else do;
        diff = &BIC - BIC;
        if diff ge 12 then flag_add = 1;
    end;
run;
`;
  const report = auditMlCodeFiles(
    [{ name: "cegsV_dist_models_adding_genes.sas", content: sasScript }],
    "test-sas",
  );
  assert.equal(report.findings.length, 1);
  assert.equal(report.findings[0].rule, "sas_fiml_bic_varset_compare");
  assert.equal(report.findings[0].severity, "HIGH");
});

test("code-audit flags Mplus .out non-positive-definite THETA/PSI and non-convergence warnings, skipping clean runs", () => {
  const badMplusOut = `
Mplus VERSION 8.10
MODEL ESTIMATION TERMINATED NORMALLY
WARNING: THE RESIDUAL COVARIANCE MATRIX (THETA) IS NOT POSITIVE DEFINITE.
THIS COULD INDICATE A NEGATIVE VARIANCE/RESIDUAL VARIANCE FOR AN OBSERVED VARIABLE.
`;
  const nonConvOut = `
Mplus VERSION 8.10
NO CONVERGENCE. NUMBER OF ITERATIONS EXCEEDED.
THE STANDARD ERRORS OF THE MODEL PARAMETER ESTIMATES COULD NOT BE COMPUTED.
`;
  const cleanMplusOut = `
Mplus VERSION 8.10
THE MODEL ESTIMATION TERMINATED NORMALLY
Chi-Square Test of Model Fit
  Value 42.150
  Degrees of Freedom 34
`;

  const report = auditMlCodeFiles(
    [
      { name: "cfa_heywood.out", content: badMplusOut },
      { name: "sem_nonconv.out", content: nonConvOut },
      { name: "cfa_clean.out", content: cleanMplusOut },
    ],
    "test-mplus",
  );
  const mplusHits = report.findings.filter(
    (f) => f.rule === "mplus_out_diagnostic_warning",
  );
  assert.equal(mplusHits.length, 3);
  assert.ok(!mplusHits.some((f) => f.file === "cfa_clean.out"));
});

test("code-audit flags duplicate SEM paths inside lavaan/semopy model definitions", () => {
  const dupModel = `
library(lavaan)
model <- '
  Sxl ~ snf + Spf45
  tra ~ Sxl + vir
  Sxl ~ snf
'
fit <- sem(model, data = df)
`;
  const cleanModel = `
library(lavaan)
model <- '
  Sxl ~ snf + Spf45
  tra ~ Sxl + vir
'
fit <- sem(model, data = df)
`;
  const report = auditMlCodeFiles(
    [
      { name: "dup_sem.R", content: dupModel },
      { name: "clean_sem.R", content: cleanModel },
    ],
    "test-lavaan",
  );
  const dupHits = report.findings.filter(
    (f) => f.rule === "sem_duplicate_path_or_var",
  );
  assert.equal(dupHits.length, 1);
  assert.equal(dupHits[0].file, "dup_sem.R");
});
