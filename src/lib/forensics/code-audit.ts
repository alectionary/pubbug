import { auditSemCodeFile } from "./sem-code-audit";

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
    | "sem_duplicate_path_or_var";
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

export function extractNotebookCode(raw: string): string {
  try {
    const nb = JSON.parse(raw) as {
      cells?: Array<{ cell_type?: string; source?: string[] | string }>;
    };
    if (!Array.isArray(nb.cells)) return raw;
    return nb.cells
      .filter((c) => c.cell_type === "code")
      .map((c) => (Array.isArray(c.source) ? c.source.join("") : c.source || ""))
      .join("\n\n");
  } catch {
    return raw;
  }
}

function indentOf(s: string): number {
  return s.length - s.trimStart().length;
}

export function auditMlCodeFiles(
  files: Array<{ name: string; content: string }>,
  source: string,
): CodeAuditReport {
  const findings: CodeAuditFinding[] = [];

  for (const file of files) {
    const text = file.name.endsWith(".ipynb")
      ? extractNotebookCode(file.content)
      : file.content;
    findings.push(...auditSemCodeFile({ name: file.name, content: text }));
    const lines = text.split(/\r?\n/);

    const splitLines: number[] = [];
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
        /\b(?:train_test_split|StratifiedKFold|KFold|GroupKFold|TimeSeriesSplit)\s*\(/.test(
          currentLine,
        )
      ) {
        splitLines.push(i);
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

    const oversamplers = new Set<string>();
    const scalers = new Set<string>();
    const selectors = new Set<string>();

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

      const overInit = trimmed.match(
        /^(\w+)\s*=\s*(?:SMOTE|ADASYN|BorderlineSMOTE|SVMSMOTE|RandomOverSampler|SMOTETomek|SMOTEENN)\s*\(/,
      );
      const overVar = overInit?.[1];
      if (overVar) oversamplers.add(overVar);

      const scaleInit = trimmed.match(
        /^(\w+)\s*=\s*(?:StandardScaler|MinMaxScaler|RobustScaler|MaxAbsScaler|QuantileTransformer|PowerTransformer|Normalizer|TfidfVectorizer|CountVectorizer|SimpleImputer|KNNImputer|PCA)\s*\(/,
      );
      const scaleVar = scaleInit?.[1];
      if (scaleVar) scalers.add(scaleVar);

      const selInit = trimmed.match(
        /^(\w+)\s*=\s*(?:SelectKBest|SelectFromModel|RFE|RFECV|VarianceThreshold)\s*\(/,
      );
      const selVar = selInit?.[1];
      if (selVar) selectors.add(selVar);

      const upcomingSplit = nextSplitInSameScope(i);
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
