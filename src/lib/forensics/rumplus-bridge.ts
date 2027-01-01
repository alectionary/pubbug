/**
 * Optional forensic bridge to the clean-room, dual-licensed (MIT OR Apache-2.0)
 * RumPlus Rust Mplus SEM/WLSMV/Mixture/Multilevel/Bayesian engine
 * (https://github.com/alectionary/rumplus).
 *
 * Binary discovery order in {@link findRumplusBinary}:
 * 1. Explicit `binPath` option passed to a helper.
 * 2. `RUMPLUS_BIN` environment variable (e.g. `/path/to/rumplus`).
 * 3. `rumplus` on the system `PATH`.
 *
 * Every helper degrades gracefully by returning `null` when `rumplus` is not
 * installed, so Node/CI environments without Rust continue to pass cleanly.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AdvancedFinding } from "./advanced";
import type { CodeAuditFinding } from "./code-audit";

export interface RumplusFitJson {
  n_obs: number;
  n_groups: number;
  n_free_params: number;
  df: number;
  h0_loglik: number;
  h0_scaling: number | null;
  h1_loglik: number;
  h1_scaling: number | null;
  aic: number;
  bic: number;
  sabic: number;
  chi2: number;
  chi2_scaling: number | null;
  chi2_p: number;
  baseline_chi2: number;
  baseline_df: number;
  cfi: number;
  tli: number;
  rmsea: number;
  srmr: number;
}

export interface RumplusParamJson {
  group: string | null;
  relation: string;
  lhs: string;
  rhs: string | null;
  estimate: number;
  se: number | null;
  stdyx: number | null;
  is_fixed: boolean;
}

export interface RumplusRawFinding {
  rule: string;
  severity: "INFO" | "MEDIUM" | "HIGH" | "CRITICAL";
  title: string;
  explanation: string;
}

export interface RumplusIndirectJson {
  outcome: string;
  predictor: string;
  total: { estimate: number; se: number | null };
  total_indirect: {
    estimate: number;
    se: number | null;
    boot_ci_lo: number | null;
    boot_ci_hi: number | null;
  };
  direct: { estimate: number; se: number | null } | null;
  specific_indirect: Array<{
    label: string;
    estimate: number;
    se: number | null;
    boot_ci_lo: number | null;
    boot_ci_hi: number | null;
  }>;
}

export interface RumplusDerivedParamJson {
  name: string;
  expression: string;
  estimate: number;
  se: number | null;
  boot_ci_lo: number | null;
  boot_ci_hi: number | null;
}

export interface RumplusRunJson {
  engine: string;
  estimator: string;
  used_fiml: boolean;
  converged: boolean;
  iterations: number;
  admissible: {
    theta_not_pd: boolean;
    psi_not_pd: boolean;
    information_invertible: boolean;
    heywood_variables: Array<{ variable: string; estimate: number }>;
  };
  fit: RumplusFitJson;
  parameters: RumplusParamJson[];
  indirect_effects?: RumplusIndirectJson[] | undefined;
  derived_parameters?: RumplusDerivedParamJson[] | undefined;
  forensic_findings: RumplusRawFinding[];
}

export interface RumplusTwoLevelJson {
  engine: string;
  analysis_type: "TWOLEVEL";
  converged: boolean;
  iterations: number;
  n_obs: number;
  n_clusters: number;
  avg_cluster_size: number;
  iccs: number[];
  fit: {
    n_free_params: number;
    df: number;
    h0_loglik: number;
    h1_loglik: number;
    aic: number;
    bic: number;
    sabic: number;
    chi2: number;
    chi2_p: number;
    cfi: number;
    tli: number;
    rmsea: number;
    srmr_within: number;
    srmr_between: number;
  };
  forensic_findings: RumplusRawFinding[];
}

export interface RumplusBayesJson {
  engine: string;
  estimator: "BAYES";
  converged: boolean;
  n_obs: number;
  n_chains: number;
  post_burnin_draws: number;
  max_psr: number;
  acceptance_rate: number;
  fit: {
    n_free_params: number;
    ppp: number;
    pp_ci_lo: number;
    pp_ci_hi: number;
    pd: number;
    dic: number;
  };
  parameters: Array<{
    relation: string;
    lhs: string;
    rhs: string | null;
    median: number;
    post_sd: number;
    ci_lo: number;
    ci_hi: number;
    one_tailed_p: number;
    psr: number;
    is_fixed: boolean;
  }>;
  forensic_findings: RumplusRawFinding[];
}

export interface RumplusCheckJson {
  lowered_p: number | null;
  lowered_df: number | null;
  findings: RumplusRawFinding[];
}

export interface Table1ReportedFit {
  chi2?: number | undefined;
  df?: number | undefined;
  cfi?: number | undefined;
  tli?: number | undefined;
  rmsea?: number | undefined;
  srmr?: number | undefined;
}

export interface Table1SemSpec {
  label?: string | undefined;
  nObs: number;
  varNames: string[];
  /** Full square (`v x v`) correlation or covariance matrix. */
  matrix: number[][];
  matrixType: "CORRELATION" | "COVARIANCE";
  /** Optional standard deviations (used when `matrixType === "CORRELATION"`). */
  sds?: number[] | undefined;
  /** Optional variable means. */
  means?: number[] | undefined;
  /** Mplus `MODEL:` statements, e.g. `["f1 BY x1-x3;", "f2 BY x4-x6;"]`. */
  modelStatements: string[];
  /** Optional Table 2 reported fit indices to compare against the exact refit. */
  reportedFit?: Table1ReportedFit | undefined;
  /** Optional explicit path to the `rumplus` executable (overrides `RUMPLUS_BIN` / `PATH`). */
  binPath?: string | undefined;
}

export interface Table1RefitResult {
  run: RumplusRunJson;
  discrepancies: AdvancedFinding[];
}

export interface RumplusMixtureJson {
  engine: string;
  analysis_type: "MIXTURE";
  mixture_kind: "LPA" | "LCA";
  converged: boolean;
  iterations: number;
  n_obs: number;
  n_classes: number;
  n_free_params: number;
  h0_loglik: number;
  best_ll_replicated: boolean;
  aic: number;
  bic: number;
  sabic: number;
  entropy: number;
  avepp_matrix: number[][];
  lmr: {
    h0_k_minus_1: number;
    two_ll_diff: number;
    lmr_adjusted_value: number;
    df_diff: number;
  } | null;
  classes: Array<{
    class: number;
    posterior_proportion: number;
    posterior_count: number;
    modal_count: number;
    modal_proportion: number;
    means?: number[] | undefined;
    item_probs?: number[][] | undefined;
  }>;
  forensic_findings: RumplusRawFinding[];
}

export interface MixtureRefitSpec {
  label?: string | undefined;
  kind: "LPA" | "LCA";
  varNames: string[];
  nClasses: number;
  starts?: [number, number] | undefined;
  /** Row-major observations (`null` for missing values handled via FIML-EM). */
  rows: Array<Array<number | null>>;
  reported?: {
    nFreeParams?: number | undefined;
    entropy?: number | undefined;
    bic?: number | undefined;
  } | undefined;
  binPath?: string | undefined;
}

export interface WlsmvRefitSpec {
  label?: string | undefined;
  varNames: string[];
  /** Raw integer Likert/categorical rows (`null` for missing). */
  rows: Array<Array<number | null>>;
  modelStatements: string[];
  reportedFit?: Table1ReportedFit | undefined;
  binPath?: string | undefined;
}

/**
 * Locate the `rumplus` binary via explicit override, `RUMPLUS_BIN` env var, or `PATH`.
 * Returns `null` when unavailable so PubBug degrades gracefully without throwing.
 */
export function findRumplusBinary(explicitPath?: string): string | null {
  const candidates: string[] = [];
  if (explicitPath) candidates.push(explicitPath);
  const envBin = process.env.RUMPLUS_BIN;
  if (envBin) candidates.push(envBin);
  candidates.push("rumplus");

  for (const bin of candidates) {
    try {
      execFileSync(bin, ["--help"], {
        stdio: "ignore",
        timeout: 3000,
      });
      return bin;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function mapRumplusRuleToCodeAudit(rule: string): CodeAuditFinding["rule"] {
  switch (rule) {
    case "mplus_out_aic_mismatch":
    case "mplus_out_bic_mismatch":
    case "mplus_out_sabic_mismatch":
      return "mplus_out_ic_mismatch";
    case "mplus_out_chi2_ll_mismatch":
    case "mplus_out_scaling_identity_mismatch":
      return "mplus_out_chi2_ll_mismatch";
    case "mplus_out_bayes_ppp_bounds":
    case "mplus_out_bayes_ppp_ci_mismatch":
      return "mplus_out_bayes_contradiction";
    case "mplus_out_negative_residual_variance":
    case "mplus_inp_fixed_zero_residual_variance":
    case "mplus_inp_negative_fixed_variance":
      return "mplus_out_heywood_estimate";
    case "mplus_inp_out_estimator_mismatch":
    case "mplus_inp_out_n_mismatch":
    case "mplus_inp_out_free_params_mismatch":
    case "mplus_inp_out_df_mismatch":
      return "mplus_or_lavaan_estimator_pitfall";
    default:
      return "mplus_out_diagnostic_warning";
  }
}

function mapSeverity(sev: RumplusRawFinding["severity"]): CodeAuditFinding["severity"] | null {
  if (sev === "CRITICAL") return "CRITICAL";
  if (sev === "HIGH") return "HIGH";
  if (sev === "MEDIUM") return "MEDIUM";
  return null;
}

/**
 * Cross-audit a paired Mplus `.inp` and `.out` file via `rumplus check --json`.
 * Returns `null` if the `rumplus` CLI is not installed.
 */
export function auditMplusPairWithRumplus(
  inpContent: string,
  outContent: string,
  opts?: { inpName?: string; outName?: string; binPath?: string },
): { loweredP: number | null; loweredDf: number | null; findings: CodeAuditFinding[] } | null {
  const bin = findRumplusBinary(opts?.binPath);
  if (!bin) return null;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-rumplus-"));
  const inpFile = path.join(tmpDir, "model.inp");
  const outFile = path.join(tmpDir, "model.out");
  try {
    fs.writeFileSync(inpFile, inpContent, "utf8");
    fs.writeFileSync(outFile, outContent, "utf8");
    const stdout = execFileSync(bin, ["check", "--json", inpFile, outFile], {
      encoding: "utf8",
      timeout: 10_000,
    });
    const parsed = JSON.parse(stdout) as RumplusCheckJson;
    const labelFile = opts?.outName ?? opts?.inpName ?? "model.out";
    const findings: CodeAuditFinding[] = [];
    for (let i = 0; i < parsed.findings.length; i++) {
      const f = parsed.findings[i];
      if (!f) continue;
      const sev = mapSeverity(f.severity);
      if (!sev) continue;
      findings.push({
        id: `rumplus-check-${f.rule}-${i + 1}`,
        file: labelFile,
        line: 1,
        rule: mapRumplusRuleToCodeAudit(f.rule),
        severity: sev,
        title: f.title,
        snippet: `[RumPlus ${f.rule}]`,
        explanation: f.explanation,
      });
    }
    return {
      loweredP: parsed.lowered_p,
      loweredDf: parsed.lowered_df,
      findings,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/**
 * Refit a paper's CFA/SEM directly from its published Table 1 correlation/covariance matrix
 * via `rumplus run-inline --json` (zero temp files) and compare against reported Table 2 fit indices.
 */
export function refitTable1SemWithRumplus(spec: Table1SemSpec): Table1RefitResult | null {
  const bin = findRumplusBinary(spec.binPath);
  if (!bin) return null;

  const v = spec.varNames.length;
  if (v < 2 || spec.matrix.length !== v) {
    throw new Error(`Expected ${v}x${v} summary matrix, got ${spec.matrix.length} rows`);
  }

  const typeParts: string[] = [
    spec.matrixType === "CORRELATION" ? "FULLCORR" : "FULLCOV",
  ];
  const dataLines: string[] = [];

  if (spec.means && spec.means.length === v) {
    typeParts.push("MEANS");
    dataLines.push(spec.means.map((x) => x.toString()).join(" "));
  }
  if (spec.matrixType === "CORRELATION" && spec.sds && spec.sds.length === v) {
    typeParts.push("STDEVIATIONS");
    dataLines.push(spec.sds.map((x) => x.toString()).join(" "));
  }
  for (const row of spec.matrix) {
    dataLines.push(row.map((x) => x.toString()).join(" "));
  }

  const inpText = [
    `TITLE: ${spec.label ?? "PubBug Table-1 Refit"};`,
    "DATA:",
    "  FILE = inline.dat;",
    `  TYPE = ${typeParts.join(" ")};`,
    `  NOBSERVATIONS = ${spec.nObs};`,
    "VARIABLE:",
    `  NAMES = ${spec.varNames.join(" ")};`,
    `  USEVARIABLES = ${spec.varNames.join(" ")};`,
    "ANALYSIS:",
    "  ESTIMATOR = ML;",
    "MODEL:",
    ...spec.modelStatements.map((s) => `  ${s.trim().endsWith(";") ? s.trim() : `${s.trim()};`}`),
    "OUTPUT: STDYX;",
  ].join("\n");

  const stdinPayload = `${inpText}\n---DATA---\n${dataLines.join("\n")}\n`;
  const stdout = execFileSync(bin, ["run-inline", "--json"], {
    input: stdinPayload,
    encoding: "utf8",
    timeout: 15_000,
  });
  const run = JSON.parse(stdout) as RumplusRunJson;
  const discrepancies: AdvancedFinding[] = [];
  const labelPrefix = spec.label ?? "Table-1 SEM";

  if (spec.reportedFit && run.converged) {
    const rep = spec.reportedFit;
    const fit = run.fit;

    if (rep.df !== undefined && rep.df !== fit.df) {
      discrepancies.push({
        id: `rumplus-refit-df-${fit.df}-${rep.df}`,
        detector: "sem_matrix_path_replay",
        label: `${labelPrefix}: reported df (${rep.df}) contradicts model specification df (${fit.df})`,
        severity: "HIGH",
        excerpt: `Reported df = ${rep.df} vs exact RumPlus df = ${fit.df} (p = ${fit.n_free_params})`,
        reported: `df = ${rep.df}`,
        computed: `df = ${fit.df} (free params p = ${fit.n_free_params})`,
        explanation: `Refitting the published model directly on the Table 1 matrix yields df = ${fit.df} (p = ${fit.n_free_params}), contradicting reported df = ${rep.df}. This typically indicates undisclosed correlated residuals, cross-loadings, equality constraints, or dropped items.`,
        assumption: "Assumes single-group continuous ML CFA/SEM matching the specified Mplus MODEL statements.",
      });
    }

    // Conservative tolerance on chi2 (allows minor Table-1 2-decimal rounding of correlations)
    if (rep.chi2 !== undefined) {
      const chiTol = Math.max(2.5, 0.12 * Math.max(fit.chi2, rep.chi2));
      if (Math.abs(rep.chi2 - fit.chi2) > chiTol) {
        discrepancies.push({
          id: `rumplus-refit-chi2-${rep.chi2.toFixed(2)}`,
          detector: "sem_matrix_path_replay",
          label: `${labelPrefix}: reported χ² (${rep.chi2}) contradicts Table-1 ML refit (${fit.chi2.toFixed(2)})`,
          severity: "HIGH",
          excerpt: `Reported χ² = ${rep.chi2} vs Table-1 refit χ² = ${fit.chi2.toFixed(3)} (df = ${fit.df})`,
          reported: `χ² = ${rep.chi2}`,
          computed: `χ² = ${fit.chi2.toFixed(3)}`,
          explanation: `Continuous ML refit of the published Table 1 summary matrix yields χ² = ${fit.chi2.toFixed(3)} (df = ${fit.df}), diverging substantially from reported χ² = ${rep.chi2}.`,
          assumption: "Assumes continuous ML on the reported Table 1 matrix; robust MLR/WLSMV or raw-data FIML can shift χ² modestly.",
        });
      }
    }

    if (rep.cfi !== undefined && Math.abs(rep.cfi - fit.cfi) > 0.03) {
      discrepancies.push({
        id: `rumplus-refit-cfi-${rep.cfi.toFixed(3)}`,
        detector: "sem_fit_algebra",
        label: `${labelPrefix}: reported CFI (${rep.cfi}) contradicts Table-1 ML refit (${fit.cfi.toFixed(3)})`,
        severity: "HIGH",
        excerpt: `Reported CFI = ${rep.cfi} vs Table-1 refit CFI = ${fit.cfi.toFixed(3)}`,
        reported: `CFI = ${rep.cfi}`,
        computed: `CFI = ${fit.cfi.toFixed(3)}`,
        explanation: `Refitting the specified model to Table 1 yields CFI = ${fit.cfi.toFixed(3)}, differing by ${Math.abs(rep.cfi - fit.cfi).toFixed(3)} from reported CFI = ${rep.cfi}.`,
        assumption: "Assumes continuous ML CFI on the same observed indicators and N.",
      });
    }

    if (rep.rmsea !== undefined && Math.abs(rep.rmsea - fit.rmsea) > 0.03) {
      discrepancies.push({
        id: `rumplus-refit-rmsea-${rep.rmsea.toFixed(3)}`,
        detector: "sem_fit_algebra",
        label: `${labelPrefix}: reported RMSEA (${rep.rmsea}) contradicts Table-1 ML refit (${fit.rmsea.toFixed(3)})`,
        severity: "MEDIUM",
        excerpt: `Reported RMSEA = ${rep.rmsea} vs Table-1 refit RMSEA = ${fit.rmsea.toFixed(3)}`,
        reported: `RMSEA = ${rep.rmsea}`,
        computed: `RMSEA = ${fit.rmsea.toFixed(3)}`,
        explanation: `Refitting the specified model to Table 1 yields RMSEA = ${fit.rmsea.toFixed(3)}, differing by ${Math.abs(rep.rmsea - fit.rmsea).toFixed(3)} from reported RMSEA = ${rep.rmsea}.`,
        assumption: "Assumes single-group Mplus continuous ML RMSEA.",
      });
    }
  }

  return { run, discrepancies };
}

/**
 * Refit an ordered-categorical CFA/SEM (`ESTIMATOR = WLSMV`) from raw Likert/ordinal data
 * via `rumplus run-inline --json` and compare against reported fit indices.
 */
export function refitWlsmvWithRumplus(spec: WlsmvRefitSpec): Table1RefitResult | null {
  const bin = findRumplusBinary(spec.binPath);
  if (!bin) return null;

  const inpText = [
    `TITLE: ${spec.label ?? "PubBug WLSMV Refit"};`,
    "DATA: FILE = inline.dat;",
    "VARIABLE:",
    `  NAMES = ${spec.varNames.join(" ")};`,
    `  USEVARIABLES = ${spec.varNames.join(" ")};`,
    `  CATEGORICAL ARE ${spec.varNames.join(" ")};`,
    "  MISSING ARE ALL (-999);",
    "ANALYSIS: ESTIMATOR = WLSMV;",
    "MODEL:",
    ...spec.modelStatements.map((s) => `  ${s.trim().endsWith(";") ? s.trim() : `${s.trim()};`}`),
    "OUTPUT: STDYX;",
  ].join("\n");

  const dataLines = spec.rows.map((r) => r.map((x) => (x === null ? "-999" : x.toString())).join(" "));
  const stdinPayload = `${inpText}\n---DATA---\n${dataLines.join("\n")}\n`;
  const stdout = execFileSync(bin, ["run-inline", "--json"], {
    input: stdinPayload,
    encoding: "utf8",
    timeout: 20_000,
  });
  const run = JSON.parse(stdout) as RumplusRunJson;
  const discrepancies: AdvancedFinding[] = [];
  const labelPrefix = spec.label ?? "WLSMV SEM";

  if (spec.reportedFit && run.converged) {
    const rep = spec.reportedFit;
    const fit = run.fit;
    if (rep.df !== undefined && rep.df !== fit.df) {
      discrepancies.push({
        id: `rumplus-wlsmv-df-${fit.df}-${rep.df}`,
        detector: "sem_matrix_path_replay",
        label: `${labelPrefix}: reported WLSMV df (${rep.df}) contradicts model df (${fit.df})`,
        severity: "HIGH",
        excerpt: `Reported df = ${rep.df} vs exact WLSMV df = ${fit.df}`,
        reported: `df = ${rep.df}`,
        computed: `df = ${fit.df}`,
        explanation: `Under Mplus Delta parameterization, the specified WLSMV model has df = ${fit.df}, contradicting reported df = ${rep.df}.`,
        assumption: "Assumes single-group Delta-parameterized WLSMV on the specified ordinal indicators.",
      });
    }
    if (rep.cfi !== undefined && Math.abs(rep.cfi - fit.cfi) > 0.04) {
      discrepancies.push({
        id: `rumplus-wlsmv-cfi-${rep.cfi.toFixed(3)}`,
        detector: "sem_fit_algebra",
        label: `${labelPrefix}: reported WLSMV CFI (${rep.cfi}) contradicts refit (${fit.cfi.toFixed(3)})`,
        severity: "HIGH",
        excerpt: `Reported CFI = ${rep.cfi} vs WLSMV refit CFI = ${fit.cfi.toFixed(3)}`,
        reported: `CFI = ${rep.cfi}`,
        computed: `CFI = ${fit.cfi.toFixed(3)}`,
        explanation: `Polychoric + scale-and-shift WLSMV refit yields CFI = ${fit.cfi.toFixed(3)}, contradicting reported CFI = ${rep.cfi}.`,
        assumption: "Assumes single-group WLSMV on the raw ordinal dataset.",
      });
    }
  }

  return { run, discrepancies };
}

/**
 * Refit an LPA or LCA mixture model (`TYPE = MIXTURE; CLASSES = c(K);`) via `rumplus run-inline --json`
 * and check free-parameter counts, entropy, and best-loglikelihood replication against reported tables.
 */
export function refitMixtureWithRumplus(
  spec: MixtureRefitSpec,
): { run: RumplusMixtureJson; discrepancies: AdvancedFinding[] } | null {
  const bin = findRumplusBinary(spec.binPath);
  if (!bin) return null;

  const [s1, s2] = spec.starts ?? [16, 4];
  const varLines = [
    `  NAMES = ${spec.varNames.join(" ")};`,
    `  USEVARIABLES = ${spec.varNames.join(" ")};`,
    `  CLASSES = c(${spec.nClasses});`,
    "  MISSING ARE ALL (-999);",
  ];
  if (spec.kind === "LCA") {
    varLines.push(`  CATEGORICAL ARE ${spec.varNames.join(" ")};`);
  }

  const inpText = [
    `TITLE: ${spec.label ?? `PubBug ${spec.kind} Refit`};`,
    "DATA: FILE = inline.dat;",
    "VARIABLE:",
    ...varLines,
    "ANALYSIS:",
    "  TYPE = MIXTURE;",
    `  STARTS = ${s1} ${s2};`,
  ].join("\n");

  const dataLines = spec.rows.map((r) => r.map((x) => (x === null ? "-999" : x.toString())).join(" "));
  const stdinPayload = `${inpText}\n---DATA---\n${dataLines.join("\n")}\n`;
  const stdout = execFileSync(bin, ["run-inline", "--json"], {
    input: stdinPayload,
    encoding: "utf8",
    timeout: 20_000,
  });
  const run = JSON.parse(stdout) as RumplusMixtureJson;
  const discrepancies: AdvancedFinding[] = [];
  const labelPrefix = spec.label ?? `${spec.kind} (${spec.nClasses}-class)`;

  if (!run.best_ll_replicated) {
    discrepancies.push({
      id: `rumplus-mix-localmax-${spec.nClasses}`,
      detector: "sem_mixture_enumeration",
      label: `${labelPrefix}: best loglikelihood was not replicated across random starts`,
      severity: "MEDIUM",
      excerpt: `H0 = ${run.h0_loglik.toFixed(3)} not replicated across top starts`,
      reported: `STARTS = ${s1} ${s2}`,
      computed: `best_ll_replicated = false (H0 = ${run.h0_loglik.toFixed(3)})`,
      explanation: "Multi-start EM did not replicate the best loglikelihood across final starts, indicating possible local maxima.",
      assumption: "Uses Mplus 0.05 loglikelihood replication threshold across final EM starts.",
    });
  }

  if (spec.reported) {
    if (
      spec.reported.nFreeParams !== undefined &&
      spec.reported.nFreeParams !== run.n_free_params
    ) {
      discrepancies.push({
        id: `rumplus-mix-p-${spec.reported.nFreeParams}-${run.n_free_params}`,
        detector: "sem_mixture_enumeration",
        label: `${labelPrefix}: reported free parameters (${spec.reported.nFreeParams}) contradicts Mplus ${spec.kind} count (${run.n_free_params})`,
        severity: "HIGH",
        excerpt: `Reported p = ${spec.reported.nFreeParams} vs exact Mplus ${spec.kind} p = ${run.n_free_params}`,
        reported: `p = ${spec.reported.nFreeParams}`,
        computed: `p = ${run.n_free_params}`,
        explanation: `Under Mplus default ${spec.kind} parameterization with K = ${spec.nClasses} classes, exact free parameter count is ${run.n_free_params}, contradicting reported ${spec.reported.nFreeParams}.`,
        assumption: "Assumes Mplus default LPA (class-invariant diagonal variances) or unconditional LCA parameterization.",
      });
    }
    if (
      spec.reported.entropy !== undefined &&
      Math.abs(spec.reported.entropy - run.entropy) > 0.08
    ) {
      discrepancies.push({
        id: `rumplus-mix-ent-${spec.reported.entropy.toFixed(3)}`,
        detector: "sem_mixture_enumeration",
        label: `${labelPrefix}: reported Entropy (${spec.reported.entropy}) contradicts refit (${run.entropy.toFixed(3)})`,
        severity: "HIGH",
        excerpt: `Reported Entropy = ${spec.reported.entropy} vs refit Entropy = ${run.entropy.toFixed(3)}`,
        reported: `Entropy = ${spec.reported.entropy}`,
        computed: `Entropy = ${run.entropy.toFixed(3)}`,
        explanation: `Refitting the ${spec.nClasses}-class ${spec.kind} yields Mplus relative entropy = ${run.entropy.toFixed(3)}, diverging from reported ${spec.reported.entropy}.`,
        assumption: "Assumes standard Mplus relative entropy E = 1 + sum(p ln p) / (N ln K).",
      });
    }
  }

  return { run, discrepancies };
}

export interface IndirectRefitSpec {
  label?: string | undefined;
  varNames: string[];
  rows: Array<Array<number | null>>;
  modelStatements: string[];
  indirectStatements: string[];
  constraintStatements?: string[] | undefined;
  estimator?: "ML" | "MLR" | undefined;
  bootstrap?: number | undefined;
  reported?: {
    totalIndirect?: number | undefined;
    totalIndirectSe?: number | undefined;
  } | undefined;
  binPath?: string | undefined;
}

/**
 * Refit a mediation model (`MODEL INDIRECT` / `MODEL CONSTRAINT`) via `rumplus run-inline --json`
 * and verify reported indirect effects and Sobel/delta-method SEs.
 */
export function refitIndirectWithRumplus(spec: IndirectRefitSpec): Table1RefitResult | null {
  const bin = findRumplusBinary(spec.binPath);
  if (!bin) return null;

  const analysisLines = [`  ESTIMATOR = ${spec.estimator ?? "ML"};`];
  if (spec.bootstrap && spec.bootstrap >= 10) {
    analysisLines.push(`  BOOTSTRAP = ${spec.bootstrap};`);
  }
  const sections = [
    `TITLE: ${spec.label ?? "PubBug Indirect Refit"};`,
    "DATA: FILE = inline.dat;",
    "VARIABLE:",
    `  NAMES = ${spec.varNames.join(" ")};`,
    `  USEVARIABLES = ${spec.varNames.join(" ")};`,
    "  MISSING ARE ALL (-999);",
    "ANALYSIS:",
    ...analysisLines,
    "MODEL:",
    ...spec.modelStatements.map((s) => `  ${s.trim().endsWith(";") ? s.trim() : `${s.trim()};`}`),
    "MODEL INDIRECT:",
    ...spec.indirectStatements.map((s) => `  ${s.trim().endsWith(";") ? s.trim() : `${s.trim()};`}`),
  ];
  if (spec.constraintStatements && spec.constraintStatements.length > 0) {
    sections.push("MODEL CONSTRAINT:");
    for (const c of spec.constraintStatements) {
      sections.push(`  ${c.trim().endsWith(";") ? c.trim() : `${c.trim()};`}`);
    }
  }

  const dataLines = spec.rows.map((r) => r.map((x) => (x === null ? "-999" : x.toString())).join(" "));
  const stdinPayload = `${sections.join("\n")}\n---DATA---\n${dataLines.join("\n")}\n`;
  const stdout = execFileSync(bin, ["run-inline", "--json"], {
    input: stdinPayload,
    encoding: "utf8",
    timeout: 20_000,
  });
  const run = JSON.parse(stdout) as RumplusRunJson;
  const discrepancies: AdvancedFinding[] = [];
  const labelPrefix = spec.label ?? "Mediation Indirect";
  const firstInd = run.indirect_effects?.[0];

  if (spec.reported && firstInd) {
    if (
      spec.reported.totalIndirect !== undefined &&
      Math.abs(spec.reported.totalIndirect - firstInd.total_indirect.estimate) >
        Math.max(0.03, 0.15 * Math.abs(firstInd.total_indirect.estimate))
    ) {
      discrepancies.push({
        id: `rumplus-ind-est-${spec.reported.totalIndirect.toFixed(3)}`,
        detector: "psych_mediation_product",
        label: `${labelPrefix}: reported indirect effect (${spec.reported.totalIndirect}) contradicts refit (${firstInd.total_indirect.estimate.toFixed(3)})`,
        severity: "HIGH",
        excerpt: `Reported indirect = ${spec.reported.totalIndirect} vs RumPlus = ${firstInd.total_indirect.estimate.toFixed(4)}`,
        reported: `indirect = ${spec.reported.totalIndirect}`,
        computed: `indirect = ${firstInd.total_indirect.estimate.toFixed(4)}`,
        explanation: `Refitting the specified mediation model yields total indirect effect = ${firstInd.total_indirect.estimate.toFixed(4)}, contradicting reported ${spec.reported.totalIndirect}.`,
        assumption: "Assumes unstandardized ML/MLR mediation paths on the provided dataset.",
      });
    }
    if (
      spec.reported.totalIndirectSe !== undefined &&
      firstInd.total_indirect.se !== null &&
      Math.abs(spec.reported.totalIndirectSe - firstInd.total_indirect.se) >
        Math.max(0.02, 0.25 * firstInd.total_indirect.se)
    ) {
      discrepancies.push({
        id: `rumplus-ind-se-${spec.reported.totalIndirectSe.toFixed(3)}`,
        detector: "psych_sobel_replay",
        label: `${labelPrefix}: reported indirect SE (${spec.reported.totalIndirectSe}) contradicts delta-method SE (${firstInd.total_indirect.se.toFixed(3)})`,
        severity: "MEDIUM",
        excerpt: `Reported SE = ${spec.reported.totalIndirectSe} vs delta-method SE = ${firstInd.total_indirect.se.toFixed(4)}`,
        reported: `SE = ${spec.reported.totalIndirectSe}`,
        computed: `SE = ${firstInd.total_indirect.se.toFixed(4)}`,
        explanation: `Delta-method SE of the indirect effect is ${firstInd.total_indirect.se.toFixed(4)}, differing from reported ${spec.reported.totalIndirectSe}.`,
        assumption: "Assumes asymptotic ML/MLR delta-method SE rather than a different bootstrap resample.",
      });
    }
  }

  return { run, discrepancies };
}

export interface TwoLevelRefitSpec {
  label?: string | undefined;
  varNames: string[];
  clusterIds: string[];
  rows: number[][];
  withinStatements: string[];
  betweenStatements: string[];
  reported?: {
    df?: number | undefined;
    maxIcc?: number | undefined;
  } | undefined;
  binPath?: string | undefined;
}

/**
 * Refit an unbalanced two-level multilevel SEM (`TYPE = TWOLEVEL`) via `rumplus run-inline --json`.
 */
export function refitTwoLevelWithRumplus(
  spec: TwoLevelRefitSpec,
): { run: RumplusTwoLevelJson; discrepancies: AdvancedFinding[] } | null {
  const bin = findRumplusBinary(spec.binPath);
  if (!bin) return null;

  const inpText = [
    `TITLE: ${spec.label ?? "PubBug Two-Level Refit"};`,
    "DATA: FILE = inline.dat;",
    "VARIABLE:",
    `  NAMES = cid ${spec.varNames.join(" ")};`,
    `  USEVARIABLES = ${spec.varNames.join(" ")};`,
    "  CLUSTER IS cid;",
    "ANALYSIS: TYPE = TWOLEVEL;",
    "MODEL:",
    "  %WITHIN%",
    ...spec.withinStatements.map((s) => `    ${s.trim().endsWith(";") ? s.trim() : `${s.trim()};`}`),
    "  %BETWEEN%",
    ...spec.betweenStatements.map((s) => `    ${s.trim().endsWith(";") ? s.trim() : `${s.trim()};`}`),
  ].join("\n");

  const dataLines = spec.rows.map((r, i) => `${spec.clusterIds[i] ?? "0"} ${r.join(" ")}`);
  const stdout = execFileSync(bin, ["run-inline", "--json"], {
    input: `${inpText}\n---DATA---\n${dataLines.join("\n")}\n`,
    encoding: "utf8",
    timeout: 20_000,
  });
  const run = JSON.parse(stdout) as RumplusTwoLevelJson;
  const discrepancies: AdvancedFinding[] = [];
  const labelPrefix = spec.label ?? "Two-Level SEM";

  if (spec.reported) {
    if (spec.reported.df !== undefined && spec.reported.df !== run.fit.df) {
      discrepancies.push({
        id: `rumplus-2l-df-${run.fit.df}-${spec.reported.df}`,
        detector: "sem_fit_algebra",
        label: `${labelPrefix}: reported two-level df (${spec.reported.df}) contradicts model df (${run.fit.df})`,
        severity: "HIGH",
        excerpt: `Reported df = ${spec.reported.df} vs exact two-level df = ${run.fit.df}`,
        reported: `df = ${spec.reported.df}`,
        computed: `df = ${run.fit.df}`,
        explanation: `Two-level within+between model lowering yields df = ${run.fit.df} (p = ${run.fit.n_free_params}), contradicting reported df = ${spec.reported.df}.`,
        assumption: "Assumes two-level continuous ML with %WITHIN% and %BETWEEN% specifications.",
      });
    }
    if (spec.reported.maxIcc !== undefined && run.iccs.length > 0) {
      const calcMaxIcc = Math.max(...run.iccs);
      if (Math.abs(spec.reported.maxIcc - calcMaxIcc) > 0.12) {
        discrepancies.push({
          id: `rumplus-2l-icc-${spec.reported.maxIcc.toFixed(3)}`,
          detector: "psych_multilevel_icc",
          label: `${labelPrefix}: reported max ICC (${spec.reported.maxIcc}) contradicts computed ICC (${calcMaxIcc.toFixed(3)})`,
          severity: "MEDIUM",
          excerpt: `Reported max ICC = ${spec.reported.maxIcc} vs Muthén ICC = ${calcMaxIcc.toFixed(3)}`,
          reported: `ICC = ${spec.reported.maxIcc}`,
          computed: `max ICC = ${calcMaxIcc.toFixed(3)}`,
          explanation: `Computed Muthén (1994) unbalanced ICCs peak at ${calcMaxIcc.toFixed(3)}, contradicting reported ${spec.reported.maxIcc}.`,
          assumption: "Uses Muthén (1994) unbalanced variance-component ICC.",
        });
      }
    }
  }

  return { run, discrepancies };
}

export interface BayesRefitSpec {
  label?: string | undefined;
  nObs: number;
  varNames: string[];
  matrix: number[][];
  matrixType: "CORRELATION" | "COVARIANCE";
  sds?: number[] | undefined;
  modelStatements: string[];
  iterations?: number | undefined;
  reported?: {
    ppp?: number | undefined;
    pd?: number | undefined;
  } | undefined;
  binPath?: string | undefined;
}

/**
 * Refit a Bayesian SEM (`ESTIMATOR = BAYES`) via `rumplus run-inline --json`
 * and verify Posterior Predictive P-Value (PPP) and effective parameters (pD).
 */
export function refitBayesWithRumplus(
  spec: BayesRefitSpec,
): { run: RumplusBayesJson; discrepancies: AdvancedFinding[] } | null {
  const bin = findRumplusBinary(spec.binPath);
  if (!bin) return null;

  const typeParts: string[] = [spec.matrixType === "CORRELATION" ? "FULLCORR" : "FULLCOV"];
  const dataLines: string[] = [];
  if (spec.matrixType === "CORRELATION" && spec.sds && spec.sds.length === spec.varNames.length) {
    typeParts.push("STDEVIATIONS");
    dataLines.push(spec.sds.join(" "));
  }
  for (const row of spec.matrix) {
    dataLines.push(row.join(" "));
  }

  const inpText = [
    `TITLE: ${spec.label ?? "PubBug BAYES Refit"};`,
    "DATA:",
    "  FILE = inline.dat;",
    `  TYPE = ${typeParts.join(" ")};`,
    `  NOBSERVATIONS = ${spec.nObs};`,
    "VARIABLE:",
    `  NAMES = ${spec.varNames.join(" ")};`,
    `  USEVARIABLES = ${spec.varNames.join(" ")};`,
    "ANALYSIS:",
    "  ESTIMATOR = BAYES;",
    `  ITERATIONS = ${spec.iterations ?? 2400};`,
    "MODEL:",
    ...spec.modelStatements.map((s) => `  ${s.trim().endsWith(";") ? s.trim() : `${s.trim()};`}`),
  ].join("\n");

  const stdout = execFileSync(bin, ["run-inline", "--json"], {
    input: `${inpText}\n---DATA---\n${dataLines.join("\n")}\n`,
    encoding: "utf8",
    timeout: 25_000,
  });
  const run = JSON.parse(stdout) as RumplusBayesJson;
  const discrepancies: AdvancedFinding[] = [];
  const labelPrefix = spec.label ?? "Bayesian SEM";

  if (spec.reported) {
    if (spec.reported.ppp !== undefined && (spec.reported.ppp < 0 || spec.reported.ppp > 1)) {
      discrepancies.push({
        id: `rumplus-bayes-ppp-bound-${spec.reported.ppp}`,
        detector: "bayes_mcmc_diagnostics",
        label: `${labelPrefix}: reported PPP (${spec.reported.ppp}) outside [0, 1]`,
        severity: "CRITICAL",
        excerpt: `Reported PPP = ${spec.reported.ppp} vs refit PPP = ${run.fit.ppp.toFixed(3)}`,
        reported: `PPP = ${spec.reported.ppp}`,
        computed: `PPP = ${run.fit.ppp.toFixed(3)} (bounded in [0, 1])`,
        explanation: "Posterior Predictive P-Value must lie in [0, 1].",
        assumption: "Standard Mplus Bayesian posterior predictive checking.",
      });
    } else if (
      spec.reported.ppp !== undefined &&
      Math.abs(spec.reported.ppp - run.fit.ppp) > 0.30
    ) {
      discrepancies.push({
        id: `rumplus-bayes-ppp-diff-${spec.reported.ppp.toFixed(3)}`,
        detector: "bayes_mcmc_diagnostics",
        label: `${labelPrefix}: reported PPP (${spec.reported.ppp}) diverges substantially from MCMC refit (${run.fit.ppp.toFixed(3)})`,
        severity: "MEDIUM",
        excerpt: `Reported PPP = ${spec.reported.ppp} vs RumPlus BAYES PPP = ${run.fit.ppp.toFixed(3)}`,
        reported: `PPP = ${spec.reported.ppp}`,
        computed: `PPP = ${run.fit.ppp.toFixed(3)} (95% PP CI [${run.fit.pp_ci_lo.toFixed(1)}, ${run.fit.pp_ci_hi.toFixed(1)}])`,
        explanation: `MCMC refit under diffuse priors yields PPP = ${run.fit.ppp.toFixed(3)}, differing by >0.30 from reported ${spec.reported.ppp}.`,
        assumption: "Assumes weakly informative diffuse priors matching Mplus BAYES defaults.",
      });
    }
  }

  return { run, discrepancies };
}

export interface MultiGroupLadderSpec {
  label?: string | undefined;
  varNames: string[];
  groupCodes: Array<{ code: string; name: string }>;
  groupValues: string[];
  rows: Array<Array<number | null>>;
  modelStatements: string[];
  reportedScalarDeltaChi2?: number | undefined;
  binPath?: string | undefined;
}

/**
 * Run a full Configural -> Metric -> Scalar multi-group invariance ladder via `rumplus run-inline --json`.
 */
export function refitMultiGroupInvarianceWithRumplus(spec: MultiGroupLadderSpec): {
  configural: RumplusRunJson;
  metric: RumplusRunJson;
  scalar: RumplusRunJson;
  discrepancies: AdvancedFinding[];
} | null {
  const bin = findRumplusBinary(spec.binPath);
  if (!bin) return null;

  const groupingStr = spec.groupCodes.map((g) => `${g.code}=${g.name}`).join(" ");
  const dataLines = spec.rows.map(
    (r, i) =>
      `${spec.groupValues[i] ?? "1"} ${r.map((x) => (x === null ? "-999" : x.toString())).join(" ")}`,
  );
  const dataText = dataLines.join("\n");

  const runMode = (mode: "CONFIGURAL" | "METRIC" | "SCALAR"): RumplusRunJson => {
    const inpText = [
      `TITLE: ${spec.label ?? "PubBug Multi-Group"} (${mode});`,
      "DATA: FILE = inline.dat;",
      "VARIABLE:",
      `  NAMES = grp ${spec.varNames.join(" ")};`,
      `  USEVARIABLES = ${spec.varNames.join(" ")};`,
      `  GROUPING IS grp (${groupingStr});`,
      "  MISSING ARE ALL (-999);",
      `ANALYSIS: MODEL = ${mode};`,
      "MODEL:",
      ...spec.modelStatements.map((s) => `  ${s.trim().endsWith(";") ? s.trim() : `${s.trim()};`}`),
    ].join("\n");
    const stdout = execFileSync(bin, ["run-inline", "--json"], {
      input: `${inpText}\n---DATA---\n${dataText}\n`,
      encoding: "utf8",
      timeout: 20_000,
    });
    return JSON.parse(stdout) as RumplusRunJson;
  };

  const configural = runMode("CONFIGURAL");
  const metric = runMode("METRIC");
  const scalar = runMode("SCALAR");
  const discrepancies: AdvancedFinding[] = [];
  const labelPrefix = spec.label ?? "Multi-Group Invariance";

  if (spec.reportedScalarDeltaChi2 !== undefined) {
    const actualDelta = scalar.fit.chi2 - metric.fit.chi2;
    const tol = Math.max(3.0, 0.15 * Math.abs(actualDelta));
    if (Math.abs(spec.reportedScalarDeltaChi2 - actualDelta) > tol) {
      discrepancies.push({
        id: `rumplus-mg-dchi2-${spec.reportedScalarDeltaChi2.toFixed(2)}`,
        detector: "psych_invariance_ladder",
        label: `${labelPrefix}: reported scalar Δχ² (${spec.reportedScalarDeltaChi2}) contradicts refit (${actualDelta.toFixed(2)})`,
        severity: "HIGH",
        excerpt: `Reported Δχ² = ${spec.reportedScalarDeltaChi2} vs refit Δχ² = ${actualDelta.toFixed(2)} (Δdf = ${scalar.fit.df - metric.fit.df})`,
        reported: `Δχ² = ${spec.reportedScalarDeltaChi2}`,
        computed: `Δχ² = ${actualDelta.toFixed(2)} (metric χ²=${metric.fit.chi2.toFixed(2)}, scalar χ²=${scalar.fit.chi2.toFixed(2)})`,
        explanation: `Refitting the metric and scalar invariance models yields Δχ² = ${actualDelta.toFixed(2)}, contradicting reported ${spec.reportedScalarDeltaChi2}.`,
        assumption: "Assumes unscaled ML multi-group metric and scalar invariance models.",
      });
    }
  }

  return { configural, metric, scalar, discrepancies };
}

export interface RumplusEfaJson {
  engine: string;
  analysis_type: "EFA";
  n_obs: number;
  solutions: Array<{
    n_factors: number;
    df: number;
    chi2: number;
    aic: number;
    bic: number;
    rmsea: number;
    srmr: number;
  }>;
}

export interface EfaRefitSpec {
  label?: string | undefined;
  varNames: string[];
  rows: number[][];
  minFactors: number;
  maxFactors: number;
  rotation?: "GEOMIN" | "VARIMAX" | "PROMAX" | "OBLIMIN" | undefined;
  reported?: {
    nFactors: number;
    df?: number | undefined;
    rmsea?: number | undefined;
  } | undefined;
  binPath?: string | undefined;
}

/**
 * Refit an Exploratory Factor Analysis (`TYPE = EFA k1 k2`) via `rumplus run-inline --json`
 * and verify reported factor degrees of freedom and RMSEA.
 */
export function refitEfaWithRumplus(
  spec: EfaRefitSpec,
): { run: RumplusEfaJson; discrepancies: AdvancedFinding[] } | null {
  const bin = findRumplusBinary(spec.binPath);
  if (!bin) return null;

  const inpText = [
    `TITLE: ${spec.label ?? "PubBug EFA Refit"};`,
    "DATA: FILE = inline.dat;",
    "VARIABLE:",
    `  NAMES = ${spec.varNames.join(" ")};`,
    `  USEVARIABLES = ${spec.varNames.join(" ")};`,
    "ANALYSIS:",
    `  TYPE = EFA ${spec.minFactors} ${spec.maxFactors};`,
    `  ROTATION = ${spec.rotation ?? "GEOMIN"};`,
  ].join("\n");
  const dataText = spec.rows.map((r) => r.join(" ")).join("\n");
  const stdout = execFileSync(bin, ["run-inline", "--json"], {
    input: `${inpText}\n---DATA---\n${dataText}\n`,
    encoding: "utf8",
    timeout: 20_000,
  });
  const run = JSON.parse(stdout) as RumplusEfaJson;
  const discrepancies: AdvancedFinding[] = [];
  const labelPrefix = spec.label ?? "EFA";

  if (spec.reported) {
    const sol = run.solutions.find((s) => s.n_factors === spec.reported?.nFactors);
    if (sol) {
      if (spec.reported.df !== undefined && spec.reported.df !== sol.df) {
        discrepancies.push({
          id: `rumplus-efa-df-${sol.n_factors}-${spec.reported.df}`,
          detector: "sem_fit_algebra",
          label: `${labelPrefix} (${sol.n_factors}-factor): reported df (${spec.reported.df}) contradicts exact EFA df (${sol.df})`,
          severity: "HIGH",
          excerpt: `Reported EFA df = ${spec.reported.df} vs exact df = ${sol.df}`,
          reported: `df = ${spec.reported.df}`,
          computed: `df = ${sol.df}`,
          explanation: `Maximum-likelihood ${sol.n_factors}-factor EFA on ${spec.varNames.length} indicators has exact df = ${sol.df}, contradicting reported df = ${spec.reported.df}.`,
          assumption: "Uses standard ML EFA df = ((v - k)^2 - v - k) / 2.",
        });
      }
      if (spec.reported.rmsea !== undefined && Math.abs(spec.reported.rmsea - sol.rmsea) > 0.04) {
        discrepancies.push({
          id: `rumplus-efa-rmsea-${sol.n_factors}-${spec.reported.rmsea.toFixed(3)}`,
          detector: "sem_fit_algebra",
          label: `${labelPrefix} (${sol.n_factors}-factor): reported RMSEA (${spec.reported.rmsea}) contradicts refit (${sol.rmsea.toFixed(3)})`,
          severity: "MEDIUM",
          excerpt: `Reported RMSEA = ${spec.reported.rmsea} vs refit RMSEA = ${sol.rmsea.toFixed(3)}`,
          reported: `RMSEA = ${spec.reported.rmsea}`,
          computed: `RMSEA = ${sol.rmsea.toFixed(3)}`,
          explanation: `Refitting the ${sol.n_factors}-factor ML EFA yields RMSEA = ${sol.rmsea.toFixed(3)}, differing by >0.04 from reported ${spec.reported.rmsea}.`,
          assumption: "Uses ML EFA chi-square and sample size.",
        });
      }
    }
  }

  return { run, discrepancies };
}

export interface RumplusDifftestJson {
  method: "WLSMV_DIFFTEST" | "SATORRA_BENTLER_MLR_LRT" | "ML_LRT";
  df_diff: number;
  chi2_diff: number;
  scaling_cd?: number | undefined;
  scale_a?: number | undefined;
  shift_b?: number | undefined;
  p_value: number;
}

/**
 * Run a nested model difference test (`rumplus difftest --json <h0.inp> <h1.inp>`)
 * supporting WLSMV DIFFTEST and ML/MLR Satorra-Bentler scaled LRT.
 */
export function runDifftestWithRumplus(
  h0InpContent: string,
  h1InpContent: string,
  dataContent: string,
  opts?: { dataFileName?: string; binPath?: string },
): RumplusDifftestJson | null {
  const bin = findRumplusBinary(opts?.binPath);
  if (!bin) return null;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-rumplus-diff-"));
  const dataName = opts?.dataFileName ?? "data.dat";
  try {
    fs.writeFileSync(path.join(tmpDir, dataName), dataContent, "utf8");
    const h0Path = path.join(tmpDir, "h0.inp");
    const h1Path = path.join(tmpDir, "h1.inp");
    fs.writeFileSync(h0Path, h0InpContent, "utf8");
    fs.writeFileSync(h1Path, h1InpContent, "utf8");
    const stdout = execFileSync(bin, ["difftest", "--json", h0Path, h1Path], {
      encoding: "utf8",
      timeout: 20_000,
    });
    return JSON.parse(stdout) as RumplusDifftestJson;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
