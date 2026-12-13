import { z } from "zod";

export const ErrorCategorySchema = z.enum([
  "ARITHMETIC",
  "STATISTICAL_NHST",
  "STATISTICAL_GRIM",
  "SPREADSHEET_CODE",
  "IMAGE_FORENSICS",
  "DATA_IMPOSSIBILITY",
  "CITATION_MISMATCH",
  "AI_FABRICATION",
]);

export const SeveritySchema = z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]);

export const StatusSchema = z.enum([
  "VERIFIED",
  "CORRIGENDUM_ISSUED",
  "RETRACTED",
  "DISPUTED_PUBLISHED",
  "UNDER_REVIEW",
]);

export const ProofAssertionSchema = z.object({
  label: z.string(),
  paperClaimed: z.string(),
  recomputed: z.string(),
  discrepancy: z.string(),
  expression: z.string().optional(),
  expectedValue: z.number().optional(),
  claimedValue: z.number().optional(),
  tolerance: z.number().optional(),
});

export const PaperCVESchema = z.object({
  id: z.string().regex(/^PCVE-\d{4}-\d{4,}$/),
  title: z.string().min(5),
  paperTitle: z.string().min(3),
  doi: z.string().min(3),
  arxivId: z.string().optional(),
  journal: z.string(),
  publishedYear: z.number().int(),
  authors: z.array(z.string()).min(1),
  field: z.string(),
  citationsAtDiscovery: z.number().int().nonnegative(),
  category: ErrorCategorySchema,
  severity: SeveritySchema,
  status: StatusSchema,
  summary: z.string(),
  quotedPassage: z.string(),
  locationInPaper: z.string(),
  impactSummary: z.string(),
  discoveryMethod: z.object({
    mode: z.enum(["HUMAN", "AI_ASSISTED", "DETERMINISTIC_SCRIPT"]),
    discoverer: z.string(),
    pipeline: z.string().optional(),
    discoveredAt: z.string(),
  }),
  proof: z.object({
    kind: z.enum(["EXECUTABLE_MATH", "GRIM_CHECK", "STAT_CHECK", "FORENSIC_RECORD"]),
    language: z.enum(["javascript", "python", "forensic"]).default("javascript"),
    code: z.string(),
    assertions: z.array(ProofAssertionSchema).min(1),
    evidenceLinks: z.array(
      z.object({
        label: z.string(),
        url: z.string().url(),
      })
    ),
  }),
  verifications: z.object({
    confirmed: z.number().int().nonnegative(),
    disputed: z.number().int().nonnegative(),
    reproducedRuns: z.number().int().nonnegative(),
  }),
  tags: z.array(z.string()),
});

export type PaperCVE = z.infer<typeof PaperCVESchema>;
export type ErrorCategory = z.infer<typeof ErrorCategorySchema>;
export type Severity = z.infer<typeof SeveritySchema>;
export type Status = z.infer<typeof StatusSchema>;
export type ProofAssertion = z.infer<typeof ProofAssertionSchema>;

export const CATEGORY_META: Record<
  ErrorCategory,
  { label: string; short: string; description: string }
> = {
  ARITHMETIC: {
    label: "Arithmetic & Unit Error",
    short: "Arithmetic",
    description: "Verifiable calculation, scaling, or unit-conversion blunder.",
  },
  STATISTICAL_NHST: {
    label: "StatCheck p-Value Mismatch",
    short: "StatCheck",
    description: "Reported p-value contradicts test statistic and degrees of freedom.",
  },
  STATISTICAL_GRIM: {
    label: "GRIM / Granularity Error",
    short: "GRIM",
    description: "Reported mean or percentage is mathematically impossible for integer sample size N.",
  },
  SPREADSHEET_CODE: {
    label: "Code / Spreadsheet Bug",
    short: "Code Bug",
    description: "Formula range omission, off-by-one bug, or data pipeline error.",
  },
  IMAGE_FORENSICS: {
    label: "Image Manipulation / Duplication",
    short: "Image Forensics",
    description: "Duplicated, rotated, spliced, or reused experimental panels.",
  },
  DATA_IMPOSSIBILITY: {
    label: "Impossible Data / Registry",
    short: "Impossible Data",
    description: "Dataset values contradict external physical, demographic, or epidemiological bounds.",
  },
  CITATION_MISMATCH: {
    label: "Citation / Claim Drift",
    short: "Citation Drift",
    description: "Cited source does not support the claim, is retracted, or does not exist.",
  },
  AI_FABRICATION: {
    label: "AI-Generated Fabrication",
    short: "AI Fabrication",
    description: "Unreviewed synthetic figures, tortured phrases, or leaked LLM artifacts.",
  },
};

export const STATUS_META: Record<Status, { label: string; tone: "emerald" | "amber" | "crimson" | "slate" }> = {
  VERIFIED: { label: "Proof Verified", tone: "emerald" },
  CORRIGENDUM_ISSUED: { label: "Corrigendum Issued", tone: "amber" },
  RETRACTED: { label: "Paper Retracted", tone: "crimson" },
  DISPUTED_PUBLISHED: { label: "Published Critique", tone: "amber" },
  UNDER_REVIEW: { label: "Under Review", tone: "slate" },
};
