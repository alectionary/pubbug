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
    | "r_as_numeric_factor"
    | "r_presplit_preprocess"
    | "r_omics_raw_pvalue_as_fdr"
    | "r_seed_scan_loop"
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
}

export function parseNotebook(raw: string): ParsedNotebook | null {
  try {
    const nb = JSON.parse(raw) as {
      cells?: Array<{
        cell_type?: string;
        source?: string[] | string;
        execution_count?: number | null;
      }>;
    };
    if (!Array.isArray(nb.cells)) return null;
    const codeParts: string[] = [];
    const executionCounts: number[] = [];
    for (const cell of nb.cells) {
      if (cell.cell_type !== "code") continue;
      codeParts.push(
        Array.isArray(cell.source) ? cell.source.join("") : cell.source || "",
      );
      if (typeof cell.execution_count === "number") {
        executionCounts.push(cell.execution_count);
      }
    }
    return {
      code: codeParts.join("\n\n"),
      executionCounts,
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

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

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
