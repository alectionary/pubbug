import type { EpistemicClass, EvidenceBlockKind } from "../ledger-labels";

export type FindingTypeId =
  | "rng"
  | "images"
  | "logic"
  | "spectra"
  | "spreadsheets"
  | "clinical"
  | "software";

export type FindingTypeMeta = {
  id: FindingTypeId;
  label: string;
  shortLabel: string;
  description: string;
  searchHints: string;
};

export const FINDING_TYPES = [
  {
    id: "rng",
    label: "RNG & synthetic",
    shortLabel: "RNG",
    description:
      "Numbers that match a computer random-number generator (Python, R, MATLAB, or live Excel RAND/RANDBETWEEN formulas) and Blacklight random-number checks.",
    searchHints: "rng prng random seed mersenne mt19937 randbetween synthetic",
  },
  {
    id: "images",
    label: "Images & blots",
    shortLabel: "Images & blots",
    description:
      "Duplicated microscopy, tissue, cell, ultrasound, and scan panels, plus Western blot and gel source-data findings.",
    searchHints: "western blot gel image panel microscopy tissue overlap duplication",
  },
  {
    id: "logic",
    label: "Logic & math",
    shortLabel: "Logic & math",
    description:
      "Impossible percentages, confidence limits above 100%, odds-ratio and ANOVA mismatches, and arithmetic contradictions.",
    searchHints: "logic logical math impossibility arithmetic percentage grim odds ratio anova",
  },
  {
    id: "spectra",
    label: "Spectra & curves",
    shortLabel: "Spectra & curves",
    description:
      "Cloned, shifted, rescaled, or spliced XRD, Raman, XPS, FTIR, CV, EXAFS, and physical-measurement traces.",
    searchHints: "spectra spectrum raman xrd pxrd xps ftir curve trace diffraction",
  },
  {
    id: "spreadsheets",
    label: "Spreadsheets",
    shortLabel: "Spreadsheets",
    description:
      "Live workbook formulas, multiplier patterns, consecutive digit runs, repeated rows, and tabular source-data anomalies.",
    searchHints: "spreadsheet workbook excel formula source data digits repeated rows",
  },
  {
    id: "clinical",
    label: "Clinical & methods",
    shortLabel: "Clinical",
    description:
      "Endpoint switches, cohort and baseline mismatches, guideline misquotes, medical reversals, and trial-design conflicts.",
    searchHints: "clinical trial patient guideline placebo endpoint cohort baseline",
  },
  {
    id: "software",
    label: "Software & ML",
    shortLabel: "Software & ML",
    description:
      "Bugs in bioinformatics and research software, machine-learning data leakage, and model-evaluation flaws.",
    searchHints: "software bug code ml machine learning leakage classifier scanpy macs3 bcftools",
  },
] as const satisfies readonly FindingTypeMeta[];

const FINDING_TYPE_BY_ID: Record<FindingTypeId, FindingTypeMeta> = {
  rng: FINDING_TYPES[0],
  images: FINDING_TYPES[1],
  logic: FINDING_TYPES[2],
  spectra: FINDING_TYPES[3],
  spreadsheets: FINDING_TYPES[4],
  clinical: FINDING_TYPES[5],
  software: FINDING_TYPES[6],
};

export function isFindingTypeId(
  value: string | null | undefined,
): value is FindingTypeId {
  return Boolean(value && Object.hasOwn(FINDING_TYPE_BY_ID, value));
}

export function findingTypeMeta(id: FindingTypeId): FindingTypeMeta {
  return FINDING_TYPE_BY_ID[id];
}

export type FindingObservationKind =
  | "workbook-observation"
  | "image-observation"
  | "table-observation"
  | "blacklight-replay";

export type FindingObservation = {
  id: string;
  kind: FindingObservationKind;
  kindLabel: string;
  path: string;
  paperPath: string;
  doi: string;
  pmcid?: string | undefined;
  pmid?: string | undefined;
  title: string;
  lead: string;
  journal: string;
  year: number;
  date: string;
  noteCount: number;
  priorWork?: string[] | undefined;
  findingTypes: FindingTypeId[];
  searchText: string;
};

const RNG_RE =
  /\b(prng|mt19937|mersenne\s+twister|pcg64|rand\(\)|randbetween|norm\.inv\s*\(\s*rand|randomstate|set\.seed|seeded\s+(?:numpy|python|r|random|normal|uniform|sequences?)|random\s+(?:number\s+(?:generator|sequence|stream)|sequence|draws?)|live\s+rand|live\s+=?randbetween|live\s+=?round\(_xlfn\.norm\.inv\(rand|numpy\s+seed|seed[- ]?42|seed[- ]?30|seed\s*123|matlab\s+uniform\s+stream)\b/i;

const BLOT_IMAGE_RE =
  /\b(western\s+blot|immunoblot|blot\b|gel\s+band|gel\s+lane|loading\s+control|tissue\s+image|tissue\s+field|cell\s+image|micrograph|histolog|microscop|ultrasound\s+image|doppler\s+image|afm\s+topography|image\s+duplication|image\s+overlap|image\s+splice|panel\s+duplication|panel\s+overlap)\b/i;

const SPECTRA_RE =
  /\b(raman|xrd|pxrd|xps|ftir|exafs|drifts|uv-?vis|giwaxs|esr\b|lsv\b|hfr\b|cv\s+scaling|cyclic\s+voltammetr|diffraction|spectr(?:um|a|oscopy)|photoluminescence|waveguide|thermogravimetr|tga\b|seahorse|frap\b|tensile|cathode|anode|battery|electrolyzer|fuel\s+cell|catalyst|perovskite|nanocrystal|zeolite|hydrogel|hydrovoltaic|supraparticle|operando|auger|stern-volmer|joule\s+(?:law|inflation))\b/i;

const WORKBOOK_RE =
  /\b(workbook|spreadsheet|excel|source\s+data|formula|multiplier|digit\s+sequence|runs?\s+of\s+digits|consecutive\s+digits|repeated\s+rows|three-decimal\s+tails|shifted\s+average|drag-?fill|copy-?paste|cell\s+range)\b/i;

const ML_RE =
  /\b(machine\s+learning|deep\s+learning|neural\s+network|classifier|data\s+leakage|file\s+headers?\s+revealed|image\s+dimensions?\s+separated|protox|clinical\s+llm|heart\s+disease\s+model|injury\s+model|diabetes\s+model|boruta|roc-?auc|train\/test|oversampling)\b/i;

const CLINICAL_RE =
  /\b(clinical\s+trial|placebo|patient|patients|guideline|randomized|randomised|cohort|dialysis|heart\s+attack|bleeding|coronary|clot|surgery|beta-?blocker|anesthesia|anaesthesia|anesthesiology|icu\b|hospital|mortality|survival|vaccine|preterm|breast\s+cancer|anakinra|diabetes\s+estimate|charge-af|bcg\s+trial|interim\s+cutoff|endpoint|consort|nct\d|stroke|sepsis|covid-19\s+trial|medical\s+reversal)\b/i;

const LOGIC_HEADLINE_RE =
  /\b(impossib|cannot\s+be\s+a\s+whole|exceeds?\s+100%|outside\s+(?:its|the)\s+(?:printed\s+)?interval|balanced\s+accuracy|sensitivity.*specificity|f1\s+with\s+precision|add\s+up\s+to|don't\s+add\s+up|disagree\s+with\s+(?:their|the)\s+(?:printed\s+)?(?:counts|survey)|crude\s+odds\s+ratio|odds\s+ratios?\s+disagree|mean\s+square|anova|grim|grimmer|confidence\s+limits?\s+exceed|quotient|p-?value|missing\s+zero|cutoff\s+can't\s+pick|outside\s+ci|rounding\s+limit|denominator)\b/i;

const ML_LEAKAGE_SLUGS = new Set([
  "narin-2021-xray-file-headers",
  "ozturk-2020-covid-xray-dimensions",
  "absar-2022-heart-predictions",
]);

export type CaseClassificationInput = {
  slug: string;
  title: string;
  summary: string;
  location: string;
  question: string;
  epistemicClass: EpistemicClass;
  auditKind?: string | undefined;
  detectorId?: string | undefined;
  readingField?: string | undefined;
  evidenceBlocks: ReadonlyArray<{ kind: EvidenceBlockKind }>;
  hasProof?: boolean | undefined;
};

export function classifyCaseFindingTypes(
  input: CaseClassificationInput,
): FindingTypeId[] {
  const types: FindingTypeId[] = [];
  const add = (id: FindingTypeId) => {
    if (!types.includes(id)) types.push(id);
  };

  const det = input.detectorId || "";
  const ep = input.epistemicClass;
  const ak = input.auditKind || "";
  const field = input.readingField || "";
  const blocks = new Set(input.evidenceBlocks.map((b) => b.kind));
  const text = [
    input.slug,
    input.title,
    input.summary,
    input.location,
    input.question,
    field,
  ].join(" ");

  if (det === "supp_xlsx_prng" || RNG_RE.test(text)) {
    add("rng");
  }

  if (
    det === "figure_panel_overlap" ||
    ak === "image-duplication" ||
    blocks.has("figure_image") ||
    field === "Microscopy" ||
    BLOT_IMAGE_RE.test(text)
  ) {
    add("images");
  }

  if (
    ep === "mathematical-contradiction" ||
    det === "table_math_contradiction" ||
    det === "overturn_kill_gate" ||
    ak === "math-impossibility" ||
    input.hasProof ||
    (ak === "statistical-check" && !ML_LEAKAGE_SLUGS.has(input.slug)) ||
    LOGIC_HEADLINE_RE.test(input.title)
  ) {
    add("logic");
  }

  if (
    ak === "curve-duplication" ||
    field === "Spectroscopy" ||
    field === "Electrochemistry" ||
    field === "Diffraction" ||
    ((det === "supp_xlsx_affine_clone" ||
      ak === "source-data-duplication" ||
      ak === "workbook-duplication") &&
      SPECTRA_RE.test(text))
  ) {
    add("spectra");
  }

  if (
    ep === "software-defect" ||
    det === "software_counterexample" ||
    det === "ml_leakage_reexec" ||
    ML_LEAKAGE_SLUGS.has(input.slug) ||
    ML_RE.test(text)
  ) {
    add("software");
  }

  if (
    det === "workbook_collapse" ||
    ak === "source-data" ||
    ak === "workbook-duplication" ||
    ak === "source-data-duplication" ||
    (blocks.has("data_workbook") && !types.includes("spectra")) ||
    (det === "supp_xlsx_affine_clone" &&
      !types.includes("spectra") &&
      !types.includes("images") &&
      !types.includes("software") &&
      WORKBOOK_RE.test(text))
  ) {
    add("spreadsheets");
  }

  if (
    det === "trial_outcome_switch_carlisle" ||
    det === "clinical_methods_conflict" ||
    det === "documented_record_primary" ||
    det === "reagent_sequence_blast" ||
    ak === "guideline-registry" ||
    ak === "medical-reversal" ||
    ak === "retracted-record" ||
    field === "Clinical statistics" ||
    field === "Clinical guidelines"
  ) {
    add("clinical");
  }

  if (types.length === 0) {
    if (blocks.has("data_workbook")) add("spreadsheets");
    else if (CLINICAL_RE.test(text)) add("clinical");
    else if (SPECTRA_RE.test(text)) add("spectra");
    else add("logic");
  }

  return types;
}

export type ObservationClassificationInput = {
  title: string;
  isWorkbook: boolean;
  notes: ReadonlyArray<{
    text: string;
    calculation: string;
    detail?: string | undefined;
  }>;
};

export function classifyObservationFindingTypes(
  input: ObservationClassificationInput,
): FindingTypeId[] {
  const types: FindingTypeId[] = [];
  const add = (id: FindingTypeId) => {
    if (!types.includes(id)) types.push(id);
  };

  const text = [
    input.title,
    ...input.notes.map((n) => [n.text, n.calculation, n.detail || ""].join(" ")),
  ].join(" ");

  if (RNG_RE.test(text)) {
    add("rng");
  }
  if (BLOT_IMAGE_RE.test(text)) {
    add("images");
  }
  if (input.isWorkbook) {
    add("spreadsheets");
  } else {
    add("logic");
  }

  return types;
}

export function primaryFindingType(types: readonly FindingTypeId[]): FindingTypeId {
  return types[0] ?? "logic";
}
