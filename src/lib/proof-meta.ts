export { repo } from "./constants";

export const methods = {
  product: ["Multiplication", "Factor", "Multiplier"],
  ratio: ["Ratio", "Numerator", "Denominator"],
  percent: ["Percentage", "Count", "Total"],
  sum: ["Sum", "First value", "Second value"],
  sum4: ["Four-group total", "Group 1", "Group 2", "Group 3", "Group 4"],
  f1Bound: [
    "Mean F1 upper bound",
    "Precision (0 to 1)",
    "Recall (0 to 1)",
    "Input decimal places",
  ],
  accuracyRange: [
    "Binary accuracy range",
    "Sensitivity",
    "Specificity",
    "Input decimal places",
  ],
  ciBound: ["Confidence interval bound", "Lower limit", "Upper limit"],
  oddsRatio2x2: [
    "2×2 odds ratio",
    "Group 1 events",
    "Group 1 non-events",
    "Group 2 events",
    "Group 2 non-events",
  ],
  fisher2x2: [
    "2×2 Fisher exact test",
    "Group 1 events",
    "Group 1 total",
    "Group 2 events",
    "Group 2 total",
  ],
  ppv: [
    "Positive predictive value",
    "Sensitivity",
    "Specificity",
    "Prevalence",
  ],
  npv: [
    "Negative predictive value",
    "Sensitivity",
    "Specificity",
    "Prevalence",
  ],
  difference: ["Difference", "First value", "Second value"],
  frequency: ["Whole-person percentage", "Group size"],
  grim: ["GRIM integer mean", "Sample size"],
  closureFeasibility: [
    "CLOSURE discrete-scale feasibility",
    "Reported mean",
    "Mean decimal places",
    "Sample size",
    "Scale minimum",
    "Scale maximum",
  ],
  eta: ["Partial η²", "F statistic", "Effect df", "Error df"],
  t: ["Two-sided t test", "t statistic", "Degrees of freedom"],
  F: ["F test", "F statistic", "Numerator df", "Denominator df"],
  chi2: ["Chi-squared test", "χ² statistic", "Degrees of freedom"],
  r: ["Two-sided correlation", "Pearson r", "Degrees of freedom"],
  z: ["Two-sided z test", "z statistic"],
  sum3: ["Three-part sum", "First value", "Second value", "Third value"],
  product3: [
    "Three-factor product",
    "First factor",
    "Second factor",
    "Third factor",
  ],
  reciprocal: ["Reciprocal (1 ÷ x)", "Value"],
  veFromRatio: ["Vaccine efficacy (1 − ratio) × 100%", "Risk or hazard ratio"],
  diceIou: ["Dice from IoU (2·IoU ÷ (1 + IoU))", "IoU (0 to 1)"],
  log2FoldChange: ["Fold change from log2FC (2^x)", "log2 fold change"],
  negLog10P: ["−log10(p) transform", "p-value"],
  halfLifeRate: ["Half-life / doubling time (ln 2 ÷ rate)", "Rate constant"],
  gibbsFreeEnergy: [
    "Gibbs free energy (ΔH − T·ΔS ÷ 1000)",
    "ΔH (kJ/mol)",
    "Temperature (K)",
    "ΔS (J/mol·K)",
  ],
  shannonEvenness: [
    "Pielou evenness (H' ÷ ln S)",
    "Shannon H'",
    "Species richness S",
  ],
  nseRsr: ["NSE from RSR (1 − RSR²)", "RSR"],
  kge: [
    "Kling-Gupta Efficiency",
    "Correlation r",
    "Variability ratio α",
    "Bias ratio β",
  ],
  olsAdjR2: ["Adjusted R²", "R²", "Sample size n", "Predictors k"],
  did2x2: [
    "2×2 Difference-in-Differences",
    "Treated pre",
    "Treated post",
    "Control pre",
    "Control post",
  ],
} as const satisfies Record<string, readonly [string, ...string[]]>;

export type ProofMethod = keyof typeof methods;

export const PROOF_METHODS = [
  "product",
  "ratio",
  "percent",
  "sum",
  "sum4",
  "f1Bound",
  "accuracyRange",
  "ciBound",
  "oddsRatio2x2",
  "fisher2x2",
  "ppv",
  "npv",
  "difference",
  "frequency",
  "grim",
  "closureFeasibility",
  "eta",
  "t",
  "F",
  "chi2",
  "r",
  "z",
  "sum3",
  "product3",
  "reciprocal",
  "veFromRatio",
  "diceIou",
  "log2FoldChange",
  "negLog10P",
  "halfLifeRate",
  "gibbsFreeEnergy",
  "shannonEvenness",
  "nseRsr",
  "kge",
  "olsAdjR2",
  "did2x2",
] as const satisfies readonly ProofMethod[];

export const PROOF_OPERATORS = ["=", "<", ">", "<=", ">="] as const;
export type ProofOperator = (typeof PROOF_OPERATORS)[number];

export function isProofMethod(value: unknown): value is ProofMethod {
  return typeof value === "string" && Object.hasOwn(methods, value);
}

export function isProofOperator(value: unknown): value is ProofOperator {
  return (
    typeof value === "string" &&
    (PROOF_OPERATORS as readonly string[]).includes(value)
  );
}

export type Proof = {
  method: ProofMethod;
  inputs: number[];
  reported: string;
  operator: ProofOperator;
};

export type ProofResult = {
  mismatch: boolean;
  inconclusive: boolean;
  result: string;
  formula: string;
};

export type DraftMeta = {
  paperTitle?: string | undefined;
  journal?: string | undefined;
  year?: number | undefined;
  citations?: number | undefined;
  source?: string | undefined;
  pmid?: string | undefined;
  pmcid?: string | undefined;
};

export type Draft = {
  doi: string;
  location: string;
  excerpt: string;
  assumption: string;
  agent: string;
  proof: Proof;
  meta?: DraftMeta | undefined;
};

export function normalizeIdentifier(raw: string): string {
  const trimmed = raw.trim();
  const pmid = trimmed.match(
    /^(?:pmid[:\s]*|https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/)(\d{5,9})\/?$/i,
  );
  if (pmid?.[1]) return "PMID:" + pmid[1];
  const arxiv = trimmed.match(
    /^(?:arxiv:\s*|https?:\/\/arxiv\.org\/(?:abs|pdf|html)\/)(\d{4}\.\d{4,5})(?:v\d+)?\/?$/i,
  );
  if (arxiv?.[1]) return "10.48550/arXiv." + arxiv[1];
  const doi = trimmed.match(
    /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/[-._;()/:a-z0-9]+)$/i,
  );
  if (doi?.[1]) return doi[1];
  return trimmed;
}

export const blank: Draft = {
  doi: "",
  location: "",
  excerpt: "",
  assumption: "",
  agent: "",
  proof: {
    method: "product",
    inputs: [7000, 60],
    reported: "42000",
    operator: "=",
  },
};
