import { auditSemCodeFile } from "./sem-code-audit";
import { auditCifFile } from "./cif-audit";
import { auditBarcodeFile, auditSeqspecFile } from "./genomics-qc";
import { auditStataCodeFile, isStataFile } from "./stata-code-audit";
import { auditRGeneralCodeFile, isRGeneralFile } from "./r-general-code-audit";
import { auditMatlabCodeFile, isMatlabFile } from "./matlab-code-audit";
import { auditJuliaCodeFile, isJuliaFile } from "./julia-code-audit";
import { auditBidsFiles, isLikelyBidsFile } from "./bids-audit";
import { auditChemStructureFile } from "./chem-structure-audit";

export interface CodeAuditFinding {
  id: string;
  file: string;
  line: number;
  rule:
    | "presplit_oversampling"
    | "presplit_scaling"
    | "presplit_feature_selection"
    | "train_set_eval"
    | "test_leakage_early_stop"
    | "preprocess_outside_cv"
    | "resample_outside_cv"
    | "fit_on_eval_data"
    | "tuning_on_test_data"
    | "tuning_before_split"
    | "target_encode_before_split"
    | "fillna_before_split"
    | "manual_scale_before_split"
    | "future_target_shift"
    | "temporal_split_shuffle"
    | "group_cv_missing_groups"
    | "notebook_out_of_order_execution"
    | "cif_atomic_overlap"
    | "cif_overcoordinated_hydrogen"
    | "cif_overcoordinated_carbon"
    | "cif_floating_atom"
    | "r_rnorm_variance_as_sd"
    | "sas_fiml_bic_varset_compare"
    | "mplus_out_diagnostic_warning"
    | "mplus_out_heywood_estimate"
    | "mplus_out_ic_mismatch"
    | "mplus_out_chi2_ll_mismatch"
    | "mplus_out_bayes_contradiction"
    | "mplus_out_undeclared_missing"
    | "mplus_out_r2_resid_mismatch"
    | "mplus_unused_usevariables"
    | "mplus_or_lavaan_estimator_pitfall"
    | "lavaan_bare_no_autovar"
    | "lavaan_naive_fit_under_robust"
    | "lavaan_total_self_add"
    | "sem_bow_nonidentified"
    | "sem_duplicate_path_or_var"
    | "seqspec_validation"
    | "qcbc_barcode_qc"
    | "stata_missing_gt_trap"
    | "stata_hardcoded_row_replace"
    | "stata_presplit_egen"
    | "stata_seed_loop"
    | "stata_honestdid_negative_index"
    | "stata_honestdid_csdid_base_period"
    | "stata_merge_mm"
    | "stata_hardcoded_id_drops"
    | "stata_poisson_log_outcome"
    | "stata_unstable_sort_order_dep"
    | "stata_unseeded_stochastic"
    | "stata_duplicates_drop_force"
    | "stata_destring_force"
    | "stata_default_float_id"
    | "stata_cond_bool_missing_gt"
    | "stata_contradictory_if"
    | "stata_local_scope_in_program"
    | "stata_inlist_string_limit"
    | "stata_negative_macro_varname"
    | "stata_summarize_multivar_r_return"
    | "stata_bare_if_truthy_after_merge"
    | "stata_sequential_scaling_shadow"
    | "stata_if_cmd_on_var"
    | "stata_misplaced_div_paren"
    | "stata_spaced_relational_op"
    | "stata_svy_if_instead_of_subpop"
    | "stata_manual_interaction_before_margins"
    | "stata_mi_disjoint_add"
    | "stata_mi_unpooled_est"
    | "stata_missing_lt_rhs_var"
    | "stata_undefined_local_in_est"
    | "stata_recode_else_missing_to_zero"
    | "stata_event_study_unbinned_endpoints"
    | "r_as_numeric_factor"
    | "r_presplit_preprocess"
    | "r_omics_raw_pvalue_as_fdr"
    | "r_seed_scan_loop"
    | "r_fixest_silent_vcov_fix"
    | "r_honestdid_did_base_period"
    | "r_poisson_log_outcome"
    | "r_variadic_mean"
    | "r_uncentered_r2_through_origin"
    | "r_overlap_pvalue_excludes_observation"
    | "overlap_pvalue_excludes_observation"
    | "scanpy_raw_count_expm1_dge_overflow"
    | "uncentered_or_inverted_r2"
    | "metric_assignment_mismatch"
    | "test_threshold_tuning"
    | "target_in_features"
    | "matlab_presplit_preprocess"
    | "matlab_presplit_filtfilt"
    | "matlab_circular_roi_selection"
    | "julia_presplit_preprocess"
    | "julia_circular_feature_selection"
    | "julia_seed_scan_loop"
    | "julia_unseeded_rng"
    | "bids_dataset_description_invalid"
    | "bids_participants_tsv_mismatch"
    | "bids_events_tsv_invalid"
    | "bids_bold_sidecar_bounds"
    | "chem_mol_valence_violation"
    | "chem_mol_atom_overlap"
    | "chem_mol_disconnected_salt"
    | "chem_smiles_syntax_or_valence"
    | "reproai_absolute_path"
    | "reproai_parent_dir_escape"
    | "reproai_unpinned_git_install"
    | "reproai_llm_provenance_incomplete"
    | "reproai_stata_console_prompt"
    | "reproai_stata_hash_comment"
    | "reproai_stata_empty_cd"
    | "reproai_stata_reghdfe_iv_syntax"
    | "reproai_stata_rdrobust_deprecated_bw"
    | "reproai_r_deprecated_package"
    | "reproai_r_nonreproducible_dopar";
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
  title: string;
  snippet: string;
  explanation: string;
}

export interface CodeAuditReport {
  source: string;
  filesScanned: number;
  findings: CodeAuditFinding[];
}

export interface ParsedNotebook {
  code: string;
  executionCounts: number[];
  stderrStreams?: Array<{ cellIndex: number; line: number; text: string }>;
}

export function parseNotebook(raw: string): ParsedNotebook | null {
  try {
    const nb = JSON.parse(raw) as {
      cells?: Array<{
        cell_type?: string;
        source?: string[] | string;
        execution_count?: number | null;
        outputs?: Array<{
          output_type?: string;
          name?: string;
          text?: string[] | string;
        }>;
      }>;
    };
    if (!Array.isArray(nb.cells)) return null;
    const codeParts: string[] = [];
    const executionCounts: number[] = [];
    const stderrStreams: Array<{ cellIndex: number; line: number; text: string }> = [];
    let currentLine = 1;
    for (let ci = 0; ci < nb.cells.length; ci++) {
      const cell = nb.cells[ci];
      if (!cell || cell.cell_type !== "code") continue;
      const cellCode = Array.isArray(cell.source) ? cell.source.join("") : cell.source || "";
      const cellStartLine = currentLine;
      codeParts.push(cellCode);
      currentLine += cellCode.split(/\r?\n/).length + 1;
      if (typeof cell.execution_count === "number") {
        executionCounts.push(cell.execution_count);
      }
      if (Array.isArray(cell.outputs)) {
        for (const out of cell.outputs) {
          if (
            out &&
            out.output_type === "stream" &&
            (out.name === undefined || out.name === "stderr")
          ) {
            const msg = Array.isArray(out.text) ? out.text.join("") : out.text || "";
            if (msg) {
              stderrStreams.push({ cellIndex: ci + 1, line: cellStartLine, text: msg });
            }
          }
        }
      }
    }
    return {
      code: codeParts.join("\n\n"),
      executionCounts,
      stderrStreams,
    };
  } catch {
    return null;
  }
}

export function extractNotebookCode(raw: string): string {
  return parseNotebook(raw)?.code ?? raw;
}

function checkNotebookExecutionOrder(
  fileName: string,
  counts: number[],
): CodeAuditFinding | null {
  if (counts.length < 3) return null;
  for (let i = 1; i < counts.length; i++) {
    const prev = counts[i - 1] ?? 0;
    const curr = counts[i] ?? 0;
    if (curr < prev) {
      return {
        id: `nb-order-${fileName}`,
        file: fileName,
        line: 1,
        rule: "notebook_out_of_order_execution",
        severity: "MEDIUM",
        title: "Notebook cells executed out of order",
        snippet: `execution_count sequence: [${counts.slice(0, 12).join(", ")}${counts.length > 12 ? ", ..." : ""}] (cell ${i + 1}: ${curr} < ${prev})`,
        explanation:
          "Code cells were executed non-monotonically (eyadstein/leaklens rule). Out-of-order execution can leave stale in-memory state, hidden leakage, or irreproducible figures.",
      };
    }
  }
  return null;
}

function checkNotebookScanpyOverflow(
  fileName: string,
  streams: Array<{ cellIndex: number; line: number; text: string }> | undefined,
): CodeAuditFinding | null {
  if (!streams || streams.length === 0) return null;
  const ctxRe = /(?:scanpy[/\\]tools[/\\]_rank_genes_groups\.py|rank_genes_groups\b)/;
  const ovfRe = /RuntimeWarning:\s*overflow encountered in expm1\b/;
  for (const s of streams) {
    if (ctxRe.test(s.text) && ovfRe.test(s.text)) {
      const m =
        s.text.match(
          /(?:scanpy[/\\]tools[/\\]_rank_genes_groups\.py|rank_genes_groups\b)[^\n]*\s*RuntimeWarning:\s*overflow encountered in expm1\b|RuntimeWarning:\s*overflow encountered in expm1\b[^\n]*(?:scanpy[/\\]tools[/\\]_rank_genes_groups\.py|rank_genes_groups\b)/,
        ) ?? s.text.match(ovfRe);
      return {
        id: `scanpy-expm1-${fileName}-${s.cellIndex}`,
        file: fileName,
        line: s.line,
        rule: "scanpy_raw_count_expm1_dge_overflow",
        severity: "CRITICAL",
        title: "Saved Scanpy DGE stderr reports `overflow encountered in expm1`",
        snippet: (m?.[0] ?? s.text).trim().slice(0, 160),
        explanation: `Cell ${s.cellIndex} stderr shows a Scanpy \`_rank_genes_groups\` \`expm1\` overflow warning, indicating raw unlogged counts were passed to a log-normalized differential-expression routine (marcusbuffett/science-audit rule).`,
      };
    }
  }
  return null;
}

function indentOf(s: string): number {
  return s.length - s.trimStart().length;
}

export function auditMlCodeFiles(
  files: Array<{ name: string; content: string; parsedNotebook?: ParsedNotebook | null }>,
  source: string,
): CodeAuditReport {
  const findings: CodeAuditFinding[] = [];

  const bidsBatch = files.filter((f) => isLikelyBidsFile(f.name));
  if (bidsBatch.length > 0) {
    findings.push(...auditBidsFiles(files));
  }

  for (const file of files) {
    const lowerName = file.name.toLowerCase();
    if (isLikelyBidsFile(file.name)) {
      continue;
    }
    if (lowerName.endsWith(".cif")) {
      findings.push(...auditCifFile(file));
      continue;
    }
    if (
      lowerName.endsWith(".sdf") ||
      lowerName.endsWith(".mol") ||
      lowerName.endsWith(".smi") ||
      lowerName.endsWith(".smiles")
    ) {
      findings.push(...auditChemStructureFile(file));
      continue;
    }
    if (lowerName.endsWith(".yaml") || lowerName.endsWith(".yml")) {
      findings.push(...auditSeqspecFile(file));
      continue;
    }
    if (
      lowerName.endsWith(".txt") ||
      lowerName.endsWith(".tsv") ||
      lowerName.endsWith(".csv")
    ) {
      findings.push(...auditBarcodeFile(file));
      continue;
    }
    if (isStataFile(file.name, file.content)) {
      findings.push(...auditStataCodeFile(file));
      continue;
    }
    if (isMatlabFile(file.name, file.content)) {
      findings.push(...auditMatlabCodeFile(file));
      continue;
    }
    if (isJuliaFile(file.name, file.content)) {
      findings.push(...auditJuliaCodeFile(file));
      continue;
    }
    let text = file.content;
    if (lowerName.endsWith(".ipynb")) {
      const parsed =
        file.parsedNotebook !== undefined
          ? file.parsedNotebook
          : parseNotebook(file.content);
      if (parsed) {
        const nbOrder = checkNotebookExecutionOrder(
          file.name,
          parsed.executionCounts,
        );
        if (nbOrder) findings.push(nbOrder);
        const scanpyHit = checkNotebookScanpyOverflow(
          file.name,
          parsed.stderrStreams,
        );
        if (scanpyHit) findings.push(scanpyHit);
        text = parsed.code;
      }
    }
    findings.push(...auditSemCodeFile({ name: file.name, content: text }));
    if (isRGeneralFile(file.name, text)) {
      findings.push(...auditRGeneralCodeFile({ name: file.name, content: text }));
      continue;
    }
    const lines = text.split(/\r?\n/);

    const splitLines: number[] = [];
    const cvLines: number[] = [];
    const defScopes: Array<{ start: number; end: number }> = [];
    for (let i = 0; i < lines.length; i++) {
      const currentLine = lines[i] ?? "";
      const trimmed = currentLine.trim();
      if (/^def\s+\w+\s*\(/.test(trimmed)) {
        const defIndent = indentOf(currentLine);
        let end = i;
        for (let j = i + 1; j < lines.length; j++) {
          const nextLine = lines[j] ?? "";
          const t = nextLine.trim();
          if (!t || t.startsWith("#")) continue;
          if (indentOf(nextLine) <= defIndent) break;
          end = j;
        }
        defScopes.push({ start: i, end });
      }
      if (
        /\b(?:train_test_split|StratifiedKFold|KFold|GroupKFold|StratifiedGroupKFold|GroupShuffleSplit|TimeSeriesSplit)\s*\(/.test(
          currentLine,
        )
      ) {
        splitLines.push(i);
      }
      if (/\b(?:cross_val_score|cross_validate|cross_val_predict)\s*\(/.test(currentLine)) {
        cvLines.push(i);
      }
    }

    const scopeOf = (lineIdx: number) =>
      defScopes.find((s) => lineIdx >= s.start && lineIdx <= s.end) || null;

    const nextSplitInSameScope = (lineIdx: number): number => {
      const sc = scopeOf(lineIdx);
      for (const sLine of splitLines) {
        if (sLine <= lineIdx) continue;
        if (scopeOf(sLine) === sc) return sLine;
      }
      return -1;
    };

    const nextCvInSameScope = (lineIdx: number): number => {
      const sc = scopeOf(lineIdx);
      for (const cLine of cvLines) {
        if (cLine <= lineIdx) continue;
        if (scopeOf(cLine) === sc) return cLine;
      }
      return -1;
    };

    const oversamplers = new Set<string>();
    const scalers = new Set<string>();
    const selectors = new Set<string>();
    const tuners = new Set<string>();
    const targetEncoders = new Set<string>();
    const groupSplitters = new Set<string>();
    const timeSortedVars = new Set<string>();
    const groupbyTargetMaps = new Set<string>();
    const overlapCountVars = new Set<string>();
    const uncenteredDenomVars = new Map<string, number>();
    const testCurveVars = new Set<string>();
    const testLabelVars = new Set<string>();
    const pendingHypergeomSf = new Map<
      string,
      { line: number; kExpr: string; snippet: string }
    >();

    const TEST_LABEL_NAME_RE =
      /^(?:(?:y|targets?|labels?)_?(?:test|holdout)|(?:test|holdout)_?(?:y|targets?|labels?))$/i;
    const FEATURE_NAME_RE = /^(?:x|features?)(?:_.*)?$/i;
    const R2_DEST_RE = /^(?:.*_)?(?:r_?2|r_squared|rsquared)(?:_.*)?$/i;
    const THRESH_DEST_RE = /^.*(?:thresh|cut_?off)/i;
    const UNCENTERED_Y_SUM_RE =
      /(?:(?:np|numpy|jnp|torch)\.)?sum\s*\(\s*(?:(?:np|numpy|torch)\.square\s*\(\s*(y(?:_?(?:true|test|actual|obs))?|target|actual|observed)\s*\)|(y(?:_?(?:true|test|actual|obs))?|target|actual|observed)\s*\*\*\s*2)\s*\)|(?:y(?:_?(?:true|test|actual|obs))?|target|actual|observed)\s*\*\*\s*2\s*\)\s*\.sum\s*\(\s*\)/i;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const codeOnly = trimmed.replace(/#.*$/, "").trim();
      if (!codeOnly) continue;

      const splitUnpack = codeOnly.match(
        /^(\w+)\s*,\s*(\w+)\s*,\s*(\w+)\s*,\s*(\w+)\s*=\s*train_test_split\s*\(/,
      );
      if (splitUnpack?.[4]) {
        testLabelVars.add(splitUnpack[4]);
      }

      const ovAssign = codeOnly.match(
        /^(\w+)\s*=\s*len\s*\(\s*(?:[^)]+&[^)]+|[^)]+\.intersection\s*\([^)]*\))\s*\)\s*$/,
      );
      if (ovAssign?.[1]) {
        overlapCountVars.add(ovAssign[1]);
      }

      const pmfAug = codeOnly.match(
        /^(\w+)\s*\+=\s*(?:[\w.]*\.)?hypergeom\.pmf\s*\(\s*([^,)]+)/,
      );
      if (pmfAug?.[1]) {
        pendingHypergeomSf.delete(pmfAug[1]);
      }

      const sfMatch = codeOnly.match(
        /(?:^(\w+)\s*=\s*)?.*?\bhypergeom\.sf\s*\(\s*((?:[^,()]|\([^()]*\))+)\s*,/,
      );
      if (sfMatch?.[2]) {
        const destVar = sfMatch[1] ?? "";
        const kExpr = sfMatch[2].replace(/^k\s*=\s*/, "").trim();
        const isDirectOverlap =
          /^len\s*\(\s*(?:[^)]+&[^)]+|[^)]+\.intersection\s*\([^)]*\))\s*\)$/.test(
            kExpr,
          );
        const isTrackedOverlap = overlapCountVars.has(kExpr);
        const subtractsOne = /-\s*1\b/.test(kExpr);
        const hasInlinePmf = /\+\s*(?:[\w.]*\.)?hypergeom\.pmf\s*\(/.test(codeOnly);
        if ((isDirectOverlap || isTrackedOverlap) && !subtractsOne && !hasInlinePmf) {
          if (destVar) {
            pendingHypergeomSf.set(destVar, {
              line: i + 1,
              kExpr,
              snippet: codeOnly.slice(0, 160),
            });
          } else {
            findings.push({
              id: `py-hypergeom-sf-${file.name}-${i + 1}`,
              file: file.name,
              line: i + 1,
              rule: "overlap_pvalue_excludes_observation",
              severity: "CRITICAL",
              title: "`hypergeom.sf(overlap, ...)` excludes the observed overlap (off-by-one)",
              snippet: codeOnly.slice(0, 160),
              explanation:
                "SciPy `hypergeom.sf(k, ...)` computes P(X > k) rather than P(X >= k). Pass `k - 1` or add `hypergeom.pmf(k, ...)` so the observed overlap is included in the enrichment p-value (marcusbuffett/science-audit rule).",
            });
          }
        }
      }

      const assignParts = codeOnly.match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/);
      if (assignParts?.[1] && assignParts[2]) {
        const dest = assignParts[1];
        const rhs = assignParts[2].trim();
        if (UNCENTERED_Y_SUM_RE.test(rhs)) {
          uncenteredDenomVars.set(dest, i + 1);
        }
        if (R2_DEST_RE.test(dest)) {
          const isUncenteredDirect =
            /^1(?:\.0)?\s*-\s*.+\/\s*(?:\(?\s*(?:(?:np|numpy|jnp|torch)\.)?sum\s*\(\s*(?:(?:np|numpy|torch)\.square\s*\(\s*(?:y(?:_?(?:true|test|actual|obs))?|target|actual|observed)\s*\)|(?:y(?:_?(?:true|test|actual|obs))?|target|actual|observed)\s*\*\*\s*2)\s*\)|\(?[^/]+\)?\s*\/\s*([A-Za-z_]\w*))/i.test(
              rhs,
            );
          const divMatch = rhs.match(/^1(?:\.0)?\s*-\s*[^/]+\/\s*\(?\s*([A-Za-z_]\w*)\s*\)?$/);
          const usesUncenteredVar =
            divMatch?.[1] !== undefined && uncenteredDenomVars.has(divMatch[1]);
          if (
            (/^1(?:\.0)?\s*-/.test(rhs) && UNCENTERED_Y_SUM_RE.test(rhs)) ||
            (isUncenteredDirect && usesUncenteredVar) ||
            usesUncenteredVar
          ) {
            findings.push({
              id: `py-uncentered-r2-${file.name}-${i + 1}`,
              file: file.name,
              line: i + 1,
              rule: "uncentered_or_inverted_r2",
              severity: "HIGH",
              title: "Uncentered R² denominator sums `y**2` without subtracting mean",
              snippet: codeOnly.slice(0, 160),
              explanation: `R² assigned to \`${dest}\` divides residual sum of squares by uncentered \`sum(y**2)\` instead of centered \`sum((y - y.mean())**2)\` (marcusbuffett/science-audit rule).`,
            });
          } else if (
            /^1(?:\.0)?\s*\+\s*[\w.]*(?:res|sse|rss)[\w.]*\s*\//i.test(rhs) ||
            /^[\w.]*(?:res|sse|rss)[\w.]*\s*\/\s*[\w.]+\s*-\s*1(?:\.0)?$/i.test(rhs)
          ) {
            findings.push({
              id: `py-inverted-r2-${file.name}-${i + 1}`,
              file: file.name,
              line: i + 1,
              rule: "uncentered_or_inverted_r2",
              severity: "CRITICAL",
              title: "Inverted sign in R² formula (`1 + sse / sst` or `sse / sst - 1`)",
              snippet: codeOnly.slice(0, 160),
              explanation: `R² assigned to \`${dest}\` uses an inverted sign on the residual ratio instead of \`1 - sse / sst\` (marcusbuffett/science-audit rule).`,
            });
          }
        }

        const negMetricMatch = rhs.match(
          /^-\s*(?:[\w.]*\.)?(accuracy_score|roc_auc_score|f1_score|r2_score)\s*\(/,
        );
        if (
          negMetricMatch?.[1] &&
          /^(?:.*_)?(?:scores?|results?|acc(?:uracy)?|auc|auroc|r2|f1)(?:_.*)?$/i.test(
            dest,
          )
        ) {
          findings.push({
            id: `py-neg-metric-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "metric_assignment_mismatch",
            severity: "HIGH",
            title: `Negated evaluation score (\`-${negMetricMatch[1]}\`) assigned to \`${dest}\``,
            snippet: codeOnly.slice(0, 160),
            explanation: `Assigning \`-${negMetricMatch[1]}(...)\` directly to \`${dest}\` negates an evaluation metric rather than storing the score (marcusbuffett/science-audit rule).`,
          });
        }
        const metricCallMatch = rhs.match(
          /^(?:[\w.]*\.)?(accuracy_score|roc_auc_score|f1_score|r2_score)\s*\(/,
        );
        if (metricCallMatch?.[1]) {
          const actual = metricCallMatch[1].replace(/_score$/, "");
          const destLow = dest.toLowerCase();
          const expected =
            destLow === "auc" || destLow === "auroc"
              ? "roc_auc"
              : destLow === "acc"
                ? "accuracy"
                : destLow;
          if (
            (expected === "accuracy" ||
              expected === "roc_auc" ||
              expected === "f1" ||
              expected === "r2") &&
            actual !== expected
          ) {
            findings.push({
              id: `py-metric-mismatch-${file.name}-${i + 1}`,
              file: file.name,
              line: i + 1,
              rule: "metric_assignment_mismatch",
              severity: "CRITICAL",
              title: `Metric mismatch: \`${metricCallMatch[1]}()\` assigned to \`${dest}\``,
              snippet: codeOnly.slice(0, 160),
              explanation: `\`${metricCallMatch[1]}()\` computes \`${actual}\` but is assigned to variable \`${dest}\` (expected \`${expected}\`) (marcusbuffett/science-audit rule).`,
            });
          }
        }

        const usesTestLabels = (() => {
          const idents = rhs.match(/\b[A-Za-z_]\w*\b/g) ?? [];
          return idents.some(
            (id) => TEST_LABEL_NAME_RE.test(id) || testLabelVars.has(id),
          );
        })();
        const usesTestCurve = (() => {
          const idents = rhs.match(/\b[A-Za-z_]\w*\b/g) ?? [];
          return idents.some((id) => testCurveVars.has(id));
        })();
        if (
          (usesTestLabels || usesTestCurve) &&
          /\b(?:roc_curve|precision_recall_curve)\s*\(/.test(rhs)
        ) {
          testCurveVars.add(dest);
        }
        if (
          THRESH_DEST_RE.test(dest) &&
          (usesTestLabels || usesTestCurve) &&
          (/\b(?:argmax|argmin|idxmax|idxmin|max|min)\s*\(/.test(rhs) ||
            (usesTestCurve && /\[[^\]]+\]/.test(rhs)))
        ) {
          findings.push({
            id: `py-test-thresh-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "test_threshold_tuning",
            severity: "CRITICAL",
            title: "Decision threshold selected directly from held-out test labels",
            snippet: codeOnly.slice(0, 160),
            explanation: `Threshold variable \`${dest}\` is optimized using held-out test labels/ROC curve at line ${i + 1}, leaking test-set outcomes into the classification cutoff (marcusbuffett/science-audit rule).`,
          });
        }

        const lambdaParams = new Set<string>();
        for (const lm of rhs.matchAll(/\blambda\s+([^:]+):/g)) {
          const paramList = lm[1] ?? "";
          for (const rawP of paramList.split(",")) {
            const pName = rawP.replace(/=.*$/, "").replace(/^\*+/, "").trim();
            if (/^[A-Za-z_]\w*$/.test(pName)) lambdaParams.add(pName);
          }
        }
        const rhsNoStrings = rhs.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, "''");
        const rhsIdents = (rhsNoStrings.match(/\b[A-Za-z_]\w*\b/g) ?? []).filter(
          (id) => !lambdaParams.has(id),
        );
        const hasTargetIdent = rhsIdents.some(
          (id) =>
            TEST_LABEL_NAME_RE.test(id) ||
            testLabelVars.has(id) ||
            id === "target" ||
            id === "labels" ||
            id === "y_train" ||
            id === "y_test",
        );
        const hasLabelSubscript = /\[\s*['"](?:y|target|label|y_test)['"]\s*\]/.test(rhs);
        if (
          FEATURE_NAME_RE.test(dest) &&
          (hasTargetIdent || hasLabelSubscript) &&
          /\b(?:concat|concatenate|column_stack|hstack|stack|cat|assign)\s*\(/.test(rhs)
        ) {
          findings.push({
            id: `py-target-feat-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "target_in_features",
            severity: "CRITICAL",
            title: "Target/label vector concatenated directly into feature matrix",
            snippet: codeOnly.slice(0, 160),
            explanation: `Feature matrix \`${dest}\` at line ${i + 1} concatenates target/label data directly into predictors, causing direct target leakage (marcusbuffett/science-audit rule).`,
          });
        }
      }

      const tupleCurve = codeOnly.match(
        /^([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)+)\s*=\s*(?:[\w.]*\.)?(?:roc_curve|precision_recall_curve)\s*\((.+)\)$/,
      );
      if (tupleCurve?.[1] && tupleCurve[2]) {
        const argIdents = tupleCurve[2].match(/\b[A-Za-z_]\w*\b/g) ?? [];
        if (argIdents.some((id) => TEST_LABEL_NAME_RE.test(id) || testLabelVars.has(id))) {
          for (const tv of tupleCurve[1].split(",")) {
            const v = tv.trim();
            if (v && v !== "_") testCurveVars.add(v);
          }
        }
      }

      const subFeatAssign = codeOnly.match(/^([A-Za-z_]\w*)\s*\[[^\]]+\]\s*=\s*(.+)$/);
      if (subFeatAssign?.[1] && subFeatAssign[2] && FEATURE_NAME_RE.test(subFeatAssign[1])) {
        const rhs = subFeatAssign[2];
        const lambdaParams = new Set<string>();
        for (const lm of rhs.matchAll(/\blambda\s+([^:]+):/g)) {
          const paramList = lm[1] ?? "";
          for (const rawP of paramList.split(",")) {
            const pName = rawP.replace(/=.*$/, "").replace(/^\*+/, "").trim();
            if (/^[A-Za-z_]\w*$/.test(pName)) lambdaParams.add(pName);
          }
        }
        const rhsNoStrings = rhs.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, "''");
        const rhsIdents = (rhsNoStrings.match(/\b[A-Za-z_]\w*\b/g) ?? []).filter(
          (id) => !lambdaParams.has(id),
        );
        const hasTargetIdent = rhsIdents.some(
          (id) =>
            TEST_LABEL_NAME_RE.test(id) ||
            testLabelVars.has(id) ||
            id === "target" ||
            id === "labels" ||
            id === "y_train" ||
            id === "y_test",
        );
        const hasLabelSubscript = /\[\s*['"](?:y|target|label|y_test)['"]\s*\]/.test(rhs);
        if (hasTargetIdent || hasLabelSubscript) {
          findings.push({
            id: `py-target-feat-col-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "target_in_features",
            severity: "CRITICAL",
            title: "Feature column derived directly from target/labels",
            snippet: codeOnly.slice(0, 160),
            explanation: `Feature column on \`${subFeatAssign[1]}\` at line ${i + 1} is computed directly from label/target values, causing target leakage (marcusbuffett/science-audit rule).`,
          });
        }
      }

      const overInit = trimmed.match(
        /^(\w+)\s*=\s*(?:SMOTE|ADASYN|BorderlineSMOTE|SVMSMOTE|RandomOverSampler|SMOTETomek|SMOTEENN)\s*\(/,
      );
      if (overInit?.[1]) oversamplers.add(overInit[1]);

      const scaleInit = trimmed.match(
        /^(\w+)\s*=\s*(?:StandardScaler|MinMaxScaler|RobustScaler|MaxAbsScaler|QuantileTransformer|PowerTransformer|Normalizer|TfidfVectorizer|CountVectorizer|SimpleImputer|KNNImputer|PCA)\s*\(/,
      );
      if (scaleInit?.[1]) scalers.add(scaleInit[1]);

      const selInit = trimmed.match(
        /^(\w+)\s*=\s*(?:SelectKBest|SelectFromModel|RFE|RFECV|VarianceThreshold)\s*\(/,
      );
      if (selInit?.[1]) selectors.add(selInit[1]);

      const tunerInit = trimmed.match(
        /^(\w+)\s*=\s*(?:GridSearchCV|RandomizedSearchCV|HalvingGridSearchCV|HalvingRandomSearchCV|BayesSearchCV)\s*\(/,
      );
      if (tunerInit?.[1]) tuners.add(tunerInit[1]);

      const teInit = trimmed.match(
        /^(\w+)\s*=\s*(?:TargetEncoder|WOEEncoder|CatBoostEncoder|LeaveOneOutEncoder|MEstimateEncoder)\s*\(/,
      );
      if (teInit?.[1]) targetEncoders.add(teInit[1]);

      const grpInit = trimmed.match(
        /^(\w+)\s*=\s*(?:GroupKFold|StratifiedGroupKFold|GroupShuffleSplit|LeaveOneGroupOut)\s*\(/,
      );
      if (grpInit?.[1]) groupSplitters.add(grpInit[1]);

      const sortMatch = trimmed.match(
        /^(\w+)\s*=\s*\w+\.sort_values\s*\([^)]*(?:date|time|timestamp|year|month|day|created|event)/i,
      );
      if (sortMatch?.[1]) timeSortedVars.add(sortMatch[1]);

      const grpMapMatch = trimmed.match(
        /^(\w+)\s*=\s*\w+\.groupby\s*\([^)]+\)\s*\[[^\]]+\]\s*\.\s*(?:mean|median|sum)\s*\(/,
      );
      if (grpMapMatch?.[1]) groupbyTargetMaps.add(grpMapMatch[1]);

      const upcomingSplit = nextSplitInSameScope(i);
      const upcomingCv = nextCvInSameScope(i);

      if (upcomingSplit > i) {
        const directOver =
          /(?:SMOTE|ADASYN|BorderlineSMOTE|RandomOverSampler|SMOTETomek)\s*\([^)]*\)\.fit_resample\s*\(/.test(
            trimmed,
          );
        const varOver = [...oversamplers].some((v) =>
          new RegExp(`\\b${v}\\.fit_resample\\s*\\(`).test(trimmed),
        );
        if ((directOver || varOver) && !/X_train/i.test(trimmed)) {
          findings.push({
            id: `over-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "presplit_oversampling",
            severity: "CRITICAL",
            title: "Oversampling before train/test split (data leakage)",
            snippet: trimmed.slice(0, 160),
            explanation: `Resampling runs at line ${i + 1}, before the split at line ${upcomingSplit + 1}. Synthetic neighbors generated from the full dataset leak into both train and test folds, severely inflating reported accuracy/AUC.`,
          });
        }

        const directScale =
          /(?:StandardScaler|MinMaxScaler|RobustScaler|PCA|TfidfVectorizer|KNNImputer)\s*\([^)]*\)\.fit_transform\s*\(/.test(
            trimmed,
          );
        const varScale = [...scalers].some((v) =>
          new RegExp(`\\b${v}\\.fit(?:_transform)?\\s*\\(`).test(trimmed),
        );
        if (
          (directScale || varScale) &&
          !/Pipeline\s*\(/.test(trimmed) &&
          !/X_train/i.test(trimmed)
        ) {
          findings.push({
            id: `scale-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "presplit_scaling",
            severity: "HIGH",
            title: "Preprocessing fitted before train/test split",
            snippet: trimmed.slice(0, 160),
            explanation: `Scaling, imputation, or dimensionality reduction fits on full data at line ${i + 1} before splitting at line ${upcomingSplit + 1}.`,
          });
        }

        const directSel =
          /(?:SelectKBest|SelectFromModel|RFE|RFECV)\s*\([^)]*\)\.fit_transform\s*\(/.test(
            trimmed,
          );
        const varSel = [...selectors].some((v) =>
          new RegExp(`\\b${v}\\.fit(?:_transform)?\\s*\\(`).test(trimmed),
        );
        if ((directSel || varSel) && !/X_train/i.test(trimmed)) {
          findings.push({
            id: `sel-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "presplit_feature_selection",
            severity: "CRITICAL",
            title: "Supervised feature selection before train/test split",
            snippet: trimmed.slice(0, 160),
            explanation: `Feature selection uses full-dataset labels at line ${i + 1} before splitting at line ${upcomingSplit + 1}, leaking test-set targets into feature choice.`,
          });
        }

        const directTuner =
          /(?:GridSearchCV|RandomizedSearchCV|HalvingGridSearchCV|BayesSearchCV)\s*\([^)]*\)\.fit\s*\(/.test(
            trimmed,
          );
        const varTuner = [...tuners].some((v) =>
          new RegExp(`\\b${v}\\.fit\\s*\\(`).test(trimmed),
        );
        if ((directTuner || varTuner) && !/X_train|X_test|X_val/i.test(trimmed)) {
          findings.push({
            id: `tune-pre-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "tuning_before_split",
            severity: "HIGH",
            title: "Hyperparameter search fitted before train/test split",
            snippet: trimmed.slice(0, 160),
            explanation: `Hyperparameter tuning runs on full data at line ${i + 1} before splitting at line ${upcomingSplit + 1} (eyadstein/leaklens rule), leaking held-out test performance into model selection.`,
          });
        }

        const directTe =
          /(?:TargetEncoder|WOEEncoder|CatBoostEncoder|LeaveOneOutEncoder)\s*\([^)]*\)\.fit(?:_transform)?\s*\(/.test(
            trimmed,
          );
        const varTe = [...targetEncoders].some((v) =>
          new RegExp(`\\b${v}\\.fit(?:_transform)?\\s*\\(`).test(trimmed),
        );
        const manualTe =
          /\.groupby\s*\([^)]+\)\s*\[[^\]]+\]\s*\.transform\s*\(\s*['"](?:mean|median|sum)['"]\s*\)/.test(
            trimmed,
          ) ||
          [...groupbyTargetMaps].some((v) => new RegExp(`\\.map\\s*\\(\\s*${v}\\b`).test(trimmed));
        if ((directTe || varTe || manualTe) && !/X_train/i.test(trimmed)) {
          findings.push({
            id: `te-pre-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "target_encode_before_split",
            severity: "CRITICAL",
            title: "Target or group-mean encoding computed before split",
            snippet: trimmed.slice(0, 160),
            explanation: `Target/group aggregate encoding at line ${i + 1} uses full-dataset outcomes before splitting at line ${upcomingSplit + 1} (eyadstein/leaklens rule).`,
          });
        }

        if (
          /\.fillna\s*\([^)]*\.(?:mean|median)\s*\(\s*\)/.test(trimmed) &&
          !/X_train|train_df/i.test(trimmed)
        ) {
          findings.push({
            id: `fillna-pre-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "fillna_before_split",
            severity: "MEDIUM",
            title: "Full-dataset mean/median imputation before split",
            snippet: trimmed.slice(0, 160),
            explanation: `Imputation via full-frame mean/median at line ${i + 1} occurs before the split at line ${upcomingSplit + 1} (eyadstein/leaklens rule).`,
          });
        }

        if (
          /\(\s*([A-Za-z_]\w*(?:\[[^\]]+\])?)\s*-\s*\1\.mean\s*\(\s*\)\s*\)\s*\/\s*\1\.std\s*\(\s*\)/.test(
            trimmed,
          ) &&
          !/X_train|train_df/i.test(trimmed)
        ) {
          findings.push({
            id: `manscale-pre-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "manual_scale_before_split",
            severity: "HIGH",
            title: "Manual z-score scaling on full dataset before split",
            snippet: trimmed.slice(0, 160),
            explanation: `Manual standardization (x - x.mean()) / x.std() at line ${i + 1} uses test-set moments before the split at line ${upcomingSplit + 1} (eyadstein/leaklens rule).`,
          });
        }

        if (/\.shift\s*\(\s*-\s*[1-9]\d*\s*\)/.test(trimmed) && !/target|label|y_/i.test(trimmed.split("=")[0] ?? "")) {
          findings.push({
            id: `shift-fut-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "future_target_shift",
            severity: "HIGH",
            title: "Negative shift(.shift(-k)) creates future-looking feature",
            snippet: trimmed.slice(0, 160),
            explanation: `A negative .shift(-k) at line ${i + 1} pulls future observations backward into the feature row before splitting at line ${upcomingSplit + 1} (eyadstein/leaklens rule).`,
          });
        }
      } else if (upcomingCv > i) {
        const directOverCv =
          /(?:SMOTE|ADASYN|BorderlineSMOTE|RandomOverSampler|SMOTETomek)\s*\([^)]*\)\.fit_resample\s*\(/.test(
            trimmed,
          );
        const varOverCv = [...oversamplers].some((v) =>
          new RegExp(`\\b${v}\\.fit_resample\\s*\\(`).test(trimmed),
        );
        if ((directOverCv || varOverCv) && !/Pipeline\s*\(/.test(trimmed) && !/X_train/i.test(trimmed)) {
          findings.push({
            id: `over-cv-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "resample_outside_cv",
            severity: "CRITICAL",
            title: "Oversampling fitted outside cross-validation",
            snippet: trimmed.slice(0, 160),
            explanation: `Resampling at line ${i + 1} precedes cross-validation at line ${upcomingCv + 1} without an imblearn Pipeline (eyadstein/leaklens rule), leaking synthetic minority copies across CV folds.`,
          });
        }

        const directScaleCv =
          /(?:StandardScaler|MinMaxScaler|RobustScaler|PCA|TfidfVectorizer|KNNImputer)\s*\([^)]*\)\.fit_transform\s*\(/.test(
            trimmed,
          );
        const varScaleCv = [...scalers].some((v) =>
          new RegExp(`\\b${v}\\.fit(?:_transform)?\\s*\\(`).test(trimmed),
        );
        if ((directScaleCv || varScaleCv) && !/Pipeline\s*\(/.test(trimmed) && !/X_train/i.test(trimmed)) {
          findings.push({
            id: `scale-cv-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "preprocess_outside_cv",
            severity: "HIGH",
            title: "Preprocessing fitted outside cross-validation",
            snippet: trimmed.slice(0, 160),
            explanation: `Preprocessing at line ${i + 1} is fitted on the entire dataset before cross-validation at line ${upcomingCv + 1} without wrapping inside Pipeline (eyadstein/leaklens rule).`,
          });
        }
      }

      const fitOnTest =
        [...scalers, ...selectors, ...targetEncoders].some((v) =>
          new RegExp(`\\b${v}\\.fit(?:_transform)?\\s*\\(\\s*(?:X_test|X_val|test_df)\\b`).test(
            trimmed,
          ),
        ) ||
        /(?:StandardScaler|MinMaxScaler|RobustScaler|PCA|TfidfVectorizer|SimpleImputer|KNNImputer|TargetEncoder)\s*\([^)]*\)\.fit(?:_transform)?\s*\(\s*(?:X_test|X_val|test_df)\b/.test(
          trimmed,
        );
      if (fitOnTest) {
        findings.push({
          id: `fit-eval-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "fit_on_eval_data",
          severity: "CRITICAL",
          title: "Preprocessor fitted on test/validation split",
          snippet: trimmed.slice(0, 160),
          explanation: `A transformer calls .fit() or .fit_transform() on held-out test/validation data at line ${i + 1} instead of .transform() (eyadstein/leaklens rule).`,
        });
      }

      const tuneOnTest =
        [...tuners].some((v) =>
          new RegExp(`\\b${v}\\.fit\\s*\\(\\s*(?:X_test|X_val)\\b`).test(trimmed),
        ) ||
        /(?:GridSearchCV|RandomizedSearchCV|HalvingGridSearchCV|BayesSearchCV)\s*\([^)]*\)\.fit\s*\(\s*(?:X_test|X_val)\b/.test(
          trimmed,
        );
      if (tuneOnTest) {
        findings.push({
          id: `tune-test-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "tuning_on_test_data",
          severity: "CRITICAL",
          title: "Hyperparameter search fitted directly on test split",
          snippet: trimmed.slice(0, 160),
          explanation: `Hyperparameter search calls .fit() on X_test/X_val at line ${i + 1} (eyadstein/leaklens rule), invalidating the held-out evaluation.`,
        });
      }

      if (/\btrain_test_split\s*\(/.test(trimmed)) {
        const splitBlock = lines.slice(i, Math.min(lines.length, i + 4)).join(" ");
        const usesSorted = [...timeSortedVars].some((v) =>
          new RegExp(`\\b${v}\\b`).test(splitBlock),
        );
        if (usesSorted && !/\bshuffle\s*=\s*False\b/.test(splitBlock)) {
          findings.push({
            id: `temp-shuf-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "temporal_split_shuffle",
            severity: "HIGH",
            title: "Time-ordered data passed to train_test_split without shuffle=False",
            snippet: trimmed.slice(0, 160),
            explanation: `A chronologically sorted DataFrame is split via train_test_split() without shuffle=False at line ${i + 1} (eyadstein/leaklens rule), leaking future timestamps into the training split.`,
          });
        }
      }

      for (const gv of groupSplitters) {
        const grpCall = trimmed.match(new RegExp(`\\b${gv}\\.split\\s*\\(([^)]*)\\)`));
        if (grpCall?.[1] !== undefined) {
          const args = grpCall[1]
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean);
          const hasGroupsKw = /\bgroups\s*=/.test(grpCall[1]);
          if (!hasGroupsKw && args.length < 3) {
            findings.push({
              id: `grp-cv-${file.name}-${i + 1}`,
              file: file.name,
              line: i + 1,
              rule: "group_cv_missing_groups",
              severity: "HIGH",
              title: "Group-aware CV splitter called without groups argument",
              snippet: trimmed.slice(0, 160),
              explanation: `${gv}.split() at line ${i + 1} omits the groups argument (eyadstein/leaklens rule), failing to keep repeated entities/patients separated across folds.`,
            });
          }
        }
      }

      if (
        /\b(?:accuracy_score|f1_score|roc_auc_score|classification_report|confusion_matrix)\s*\(\s*y_train\b/.test(
          trimmed,
        ) ||
        /\.(?:score|evaluate)\s*\(\s*X_train\s*,\s*y_train\b/.test(trimmed)
      ) {
        findings.push({
          id: `traineval-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "train_set_eval",
          severity: "MEDIUM",
          title: "Metric computed on training split",
          snippet: trimmed.slice(0, 160),
          explanation:
            "Performance metric is computed on X_train/y_train. Verify that paper tables report held-out test scores rather than training scores.",
        });
      }

      if (
        /\bvalidation_data\s*=\s*\(\s*X_test\s*,\s*y_test\s*\)/.test(trimmed) ||
        /\beval_set\s*=\s*\[\s*\(\s*X_test\s*,\s*y_test\s*\)\s*\]/.test(trimmed)
      ) {
        findings.push({
          id: `earlystop-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "test_leakage_early_stop",
          severity: "HIGH",
          title: "Test set passed as validation/early-stopping split",
          snippet: trimmed.slice(0, 160),
          explanation:
            "X_test/y_test is passed directly to training validation or early stopping, turning the held-out test set into a tuning set.",
        });
      }
    }

    for (const [, pending] of pendingHypergeomSf) {
      findings.push({
        id: `py-hypergeom-sf-${file.name}-${pending.line}`,
        file: file.name,
        line: pending.line,
        rule: "overlap_pvalue_excludes_observation",
        severity: "CRITICAL",
        title: "`hypergeom.sf(overlap, ...)` excludes the observed overlap (off-by-one)",
        snippet: pending.snippet,
        explanation: `SciPy \`hypergeom.sf(${pending.kExpr}, ...)\` computes P(X > k) rather than P(X >= k) without subtracting 1 or adding \`hypergeom.pmf(${pending.kExpr}, ...)\` (marcusbuffett/science-audit rule).`,
      });
    }
  }

  return {
    source,
    filesScanned: files.length,
    findings,
  };
}

export const SAMPLE_LEAKY_PYTHON = `import pandas as pd
from imblearn.over_sampling import SMOTE
from sklearn.preprocessing import StandardScaler
from sklearn.feature_selection import SelectKBest, f_classif
from sklearn.model_selection import train_test_split
from xgboost import XGBClassifier

df = pd.read_csv("clinical_cohort.csv")
X, y = df.drop("outcome", axis=1), df["outcome"]

scaler = StandardScaler()
X_scaled = scaler.fit_transform(X)

smote = SMOTE(random_state=42)
X_res, y_res = smote.fit_resample(X_scaled, y)

selector = SelectKBest(f_classif, k=12)
X_sel = selector.fit_transform(X_res, y_res)

X_train, X_test, y_train, y_test = train_test_split(X_sel, y_res, test_size=0.2, random_state=42)

model = XGBClassifier(n_estimators=400)
model.fit(X_train, y_train, eval_set=[(X_test, y_test)], verbose=False)
print("Score:", model.score(X_train, y_train))
`;
