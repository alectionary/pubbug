import type { EpistemicClass, EvidenceBlockKind } from "../ledger-labels";
import type { FindingTypeId } from "./finding-types";

export type FailureModeId =
  | "impossible-metric-bound"
  | "count-denominator-mismatch"
  | "stat-test-mismatch"
  | "base-rate-confusion"
  | "scaled-or-shifted-trace"
  | "workbook-formula-or-pattern"
  | "panel-or-blot-overlap"
  | "clinical-endpoint-or-citation"
  | "ml-evaluation-or-leakage"
  | "research-software-defect";

export type FailureModeMeta = {
  id: FailureModeId;
  label: string;
  shortLabel: string;
  group: "Numbers & Statistics" | "Data & Figures" | "Methods & Software";
  summary: string;
  howItHappens: string;
  howToPrevent: string;
  checkToolHref: string;
  checkToolLabel: string;
};

export const FAILURE_MODES = [
  {
    id: "impossible-metric-bound",
    label: "Impossible metric or interval bound",
    shortLabel: "Metric / CI bound",
    group: "Numbers & Statistics",
    summary:
      "A reported number breaks a math bound: an odds ratio outside its 95% CI, accuracy outside sensitivity and specificity, or F1 above the harmonic mean of precision and recall.",
    howItHappens:
      "Rows get spliced during drafting, meta-analyses pool different study subsets, or metrics average unevenly across folds.",
    howToPrevent:
      "Check every estimate sits inside its CI, confirm accuracy lies between sensitivity and specificity on the same set, and state macro vs. micro F1.",
    checkToolHref: "/preflight",
    checkToolLabel: "Run pre-submission check",
  },
  {
    id: "count-denominator-mismatch",
    label: "Count, total, or denominator mismatch",
    shortLabel: "Counts & totals",
    group: "Numbers & Statistics",
    summary:
      "Percentages cannot come from whole counts at the stated N, subgroups do not sum to their total, or a mean disagrees with integer scores (GRIM/GRIMMER).",
    howItHappens:
      "Unreported missing data shifts the denominator, late edits leave stale totals, or a decimal slips during transcription.",
    howToPrevent:
      "Generate percentages and totals from code, label row-level missing data, and run a granularity check on small-N tables.",
    checkToolHref: "/author-review",
    checkToolLabel: "Check manuscript tables",
  },
  {
    id: "stat-test-mismatch",
    label: "Test statistic and p-value mismatch",
    shortLabel: "Test stat / p-value",
    group: "Numbers & Statistics",
    summary:
      "A printed test statistic and degrees of freedom (t, F, chi-square, r, Fisher exact, or 2×2 counts) yield a different p-value or odds ratio than reported.",
    howItHappens:
      "A p-value copies from an adjacent row or adjusted model, 2×2 reference coding flips, or one- and two-sided tests get mixed.",
    howToPrevent:
      "Generate inline statistics from code and separate unadjusted tests from multivariable or survival models.",
    checkToolHref: "/tools/p-value-checker",
    checkToolLabel: "Open p-value checker",
  },
  {
    id: "base-rate-confusion",
    label: "Base-rate or predictive-value mismatch",
    shortLabel: "Base rate / PPV",
    group: "Numbers & Statistics",
    summary:
      "Reported PPV or NPV disagrees with Bayes' rule given the paper's printed sensitivity, specificity, and prevalence.",
    howItHappens:
      "A diagnostic calculator defaults to 50% prevalence instead of the cohort's rate, or predictive values swap with sensitivity or specificity.",
    howToPrevent:
      "Compute PPV and NPV straight from TP, FP, TN, and FN, and state the prevalence for any standardized rate.",
    checkToolHref: "/tools",
    checkToolLabel: "Open diagnostic calculators",
  },
  {
    id: "scaled-or-shifted-trace",
    label: "Scaled, shifted, or overlapping curve",
    shortLabel: "Spectra & curves",
    group: "Data & Figures",
    summary:
      "Spectral, electrochemical, or time-series traces (XRD, Raman, XPS, FTIR, CV, UV-Vis, Seahorse) match closely after a constant offset or linear scale across conditions.",
    howItHappens:
      "Origin or Excel columns mis-link, one baseline exports under two labels, or copy-paste slips occur while assembling source workbooks.",
    howToPrevent:
      "Keep raw exports separate from plotting sheets, match column headers to run timestamps, and check pairwise correlations across tabs.",
    checkToolHref: "/tools/duplicate-spectrum-checker",
    checkToolLabel: "Compare curves locally",
  },
  {
    id: "workbook-formula-or-pattern",
    label: "Spreadsheet formula or numeric pattern",
    shortLabel: "Workbook structure",
    group: "Data & Figures",
    summary:
      "Source workbooks hold live formulas (including volatile random functions), repeated blocks, fixed multipliers, or seeded PRNG streams matching printed series.",
    howItHappens:
      "Draft formulas or test columns stay in a supplement, or simulated curves export alongside lab data without labels.",
    howToPrevent:
      "Check supplements for hidden sheets and live formulas before upload, and separate simulations from raw measurements.",
    checkToolHref: "/tools/source-data-checker",
    checkToolLabel: "Inspect workbook locally",
  },
  {
    id: "panel-or-blot-overlap",
    label: "Overlapping image or blot panel",
    shortLabel: "Images & blots",
    group: "Data & Figures",
    summary:
      "Microscopy fields, tissue sections, AFM scans, or Western blot lanes share image regions across panels labelled as separate conditions.",
    howItHappens:
      "Similar raw filenames get mixed up while assembling multi-panel figures or revisions.",
    howToPrevent:
      "Tie each panel to an immutable raw filename and archive uncropped full-membrane blots before layout.",
    checkToolHref: "/lab",
    checkToolLabel: "Compare images in Lab",
  },
  {
    id: "clinical-endpoint-or-citation",
    label: "Endpoint, registry, or guideline drift",
    shortLabel: "Clinical & guideline",
    group: "Methods & Software",
    summary:
      "Published clinical results diverge from the trial registry, stopping rule, cohort allocation, or derivation paper cited in a guideline.",
    howItHappens:
      "Protocol amendments go unrecorded, denominators switch between intention-to-treat and per-protocol, or numbers slip when compiling guideline tables.",
    howToPrevent:
      "Check primary outcomes and denominators against ClinicalTrials.gov or the protocol, and verify guideline tables against primary sources.",
    checkToolHref: "/screen",
    checkToolLabel: "Screen paper references",
  },
  {
    id: "ml-evaluation-or-leakage",
    label: "ML evaluation or data leakage",
    shortLabel: "ML & leakage",
    group: "Methods & Software",
    summary:
      "Models show train/test leakage, artifact shortcuts (file headers or image dimensions separating classes), or incompatible validation metrics.",
    howItHappens:
      "Scaling, SMOTE, or patient-level splits happen before creating the holdout set, or classes come from different hospitals or image formats.",
    howToPrevent:
      "Fit preprocessing inside cross-validation folds, split by patient or site, and test whether file metadata predicts the label.",
    checkToolHref: "/lab",
    checkToolLabel: "Audit code in Lab",
  },
  {
    id: "research-software-defect",
    label: "Research software defect",
    shortLabel: "Software defect",
    group: "Methods & Software",
    summary:
      "A reproducible bug in a scientific library, bioinformatics tool, or statistical package that gives wrong outputs on valid inputs.",
    howItHappens:
      "Numerical edge cases, silent NaN or zero handling, off-by-one indexing, or unverified defaults carry into downstream analyses.",
    howToPrevent:
      "Pin package versions, test edge cases against reference values, and watch upstream issue trackers for core libraries.",
    checkToolHref: "/lab",
    checkToolLabel: "Check software in Lab",
  },
] as const satisfies readonly FailureModeMeta[];

const BY_ID: Record<FailureModeId, FailureModeMeta> = Object.fromEntries(
  FAILURE_MODES.map((m) => [m.id, m]),
) as Record<FailureModeId, FailureModeMeta>;

export function isFailureModeId(value: string | null | undefined): value is FailureModeId {
  return Boolean(value && Object.hasOwn(BY_ID, value));
}

export function failureModeMeta(id: FailureModeId): FailureModeMeta {
  return BY_ID[id];
}

export type FailureModeInput = {
  slug?: string | undefined;
  title: string;
  summary?: string | undefined;
  location?: string | undefined;
  question?: string | undefined;
  epistemicClass?: EpistemicClass | undefined;
  auditKind?: string | undefined;
  detectorId?: string | undefined;
  proofMethod?: string | undefined;
  findingTypes: readonly FindingTypeId[];
  evidenceBlockKinds?: readonly EvidenceBlockKind[] | undefined;
};

const BASE_RATE_RE = /\b(ppv|npv|predictive\s+value|bayes|prevalence)\b/i;
const BOUND_RE =
  /\b(confidence\s+interval|outside\s+(?:its|the)\s+(?:printed\s+)?(?:95%\s+)?(?:ci|interval)|confidence\s+limits?\s+exceed|exceeds?\s+100%|f1\b.*(?:precision|recall|rounding\s+limit|bound)|balanced\s+accuracy|accuracy.*sensitivity.*specificity|sensitivity.*specificity.*accuracy)\b/i;
const COUNT_RE =
  /\b(whole[- ]?(?:patient|person)|cannot\s+be\s+a\s+whole|add\s+up\s+to|don't\s+add\s+up|grim\b|grimmer\b|denominator|out\s+of\s+\d+|missing\s+zero|mean\s+square|quotient|percent(?:age)?s?\s+(?:disagree|mismatch|sum|exceed))\b/i;
const STAT_RE =
  /\b(p-?value|fisher\s+(?:exact|p)|chi-?square|odds\s+ratio|f\s+statistic|t\s+statistic|anova|correlation|disagree\s+with\s+(?:their|the)\s+(?:printed\s+)?counts)\b/i;
const ML_RE =
  /\b(data\s+leakage|file\s+headers?\s+revealed|image\s+dimensions?\s+separated|train\/test|oversampling|protox|machine\s+learning|deep\s+learning|classifier|clinical\s+llm|neural\s+network|boruta)\b/i;
const CLINICAL_RE =
  /\b(guideline|clinicaltrials|registry|stopping\s+rule|interim|medical\s+reversal|endpoint|placebo|randomized|randomised|cohort|dialysis|charge-af|kdigo|retracted)\b/i;
const TRACE_RE =
  /\b(raman|xrd|pxrd|xps|ftir|exafs|drifts|uv-?vis|giwaxs|esr\b|lsv\b|hfr\b|voltammogram|spectr(?:um|a|oscopy)|diffraction|curve|trace|scaling|scaled|offset|shifted|seahorse|frap\b|photoluminescence)\b/i;
const WORKBOOK_RE =
  /\b(workbook|spreadsheet|excel|formula|rand\(\)|randbetween|prng|mt19937|pcg64|mersenne|seeded|random\s+number|digit\s+run|consecutive\s+digits|repeated\s+rows|multiplier|source\s+data)\b/i;
const IMAGE_RE =
  /\b(western\s+blot|immunoblot|blot\b|gel\b|microscop|histolog|tissue\s+image|cell\s+image|ultrasound|afm\s+topography|image\s+(?:duplication|overlap|splice)|panel\s+(?:duplication|overlap))\b/i;

export function classifyFailureModes(input: FailureModeInput): FailureModeId[] {
  const modes: FailureModeId[] = [];
  const add = (id: FailureModeId) => {
    if (!modes.includes(id)) modes.push(id);
  };

  const text = [
    input.slug || "",
    input.title,
    input.summary || "",
    input.location || "",
    input.question || "",
  ].join(" ");
  const types = new Set(input.findingTypes);
  const blocks = new Set(input.evidenceBlockKinds || []);
  const pm = input.proofMethod || "";
  const det = input.detectorId || "";

  if (input.epistemicClass === "software-defect" || det === "software_counterexample") {
    add("research-software-defect");
  }

  if (pm === "ppv" || pm === "npv" || BASE_RATE_RE.test(text)) {
    add("base-rate-confusion");
  }

  if (pm === "ciBound" || pm === "accuracyRange" || pm === "f1Bound" || BOUND_RE.test(text)) {
    add("impossible-metric-bound");
  }

  if (
    pm === "frequency" ||
    pm === "grim" ||
    pm === "sum" ||
    pm === "sum4" ||
    pm === "percent" ||
    pm === "product" ||
    pm === "ratio" ||
    pm === "difference" ||
    COUNT_RE.test(text)
  ) {
    add("count-denominator-mismatch");
  }

  if (
    ["t", "F", "chi2", "r", "z", "eta", "fisher2x2", "oddsRatio2x2"].includes(pm) ||
    STAT_RE.test(text)
  ) {
    add("stat-test-mismatch");
  }

  if (types.has("spectra") || (det === "supp_xlsx_affine_clone" && TRACE_RE.test(text))) {
    add("scaled-or-shifted-trace");
  }

  if (
    types.has("rng") ||
    types.has("spreadsheets") ||
    det === "supp_xlsx_prng" ||
    det === "workbook_collapse" ||
    (blocks.has("data_workbook") && !modes.includes("scaled-or-shifted-trace")) ||
    WORKBOOK_RE.test(text)
  ) {
    if (!modes.includes("scaled-or-shifted-trace") || types.has("rng") || det === "supp_xlsx_prng" || det === "workbook_collapse") {
      add("workbook-formula-or-pattern");
    }
  }

  if (types.has("images") || det === "figure_panel_overlap" || blocks.has("figure_image") || IMAGE_RE.test(text)) {
    add("panel-or-blot-overlap");
  }

  if (
    det === "ml_leakage_reexec" ||
    (types.has("software") && input.epistemicClass !== "software-defect") ||
    (ML_RE.test(text) && input.epistemicClass !== "software-defect")
  ) {
    add("ml-evaluation-or-leakage");
  }

  if (
    types.has("clinical") ||
    det === "clinical_methods_conflict" ||
    det === "trial_outcome_switch_carlisle" ||
    det === "documented_record_primary" ||
    input.auditKind === "guideline-registry" ||
    input.auditKind === "medical-reversal" ||
    (CLINICAL_RE.test(text) && modes.length === 0)
  ) {
    add("clinical-endpoint-or-citation");
  }

  if (modes.length === 0) {
    if (types.has("software")) add("research-software-defect");
    else if (types.has("logic")) add("count-denominator-mismatch");
    else if (blocks.has("data_workbook")) add("workbook-formula-or-pattern");
    else add("clinical-endpoint-or-citation");
  }

  return modes;
}
