import type { ContextGuardrail } from "../forensics/advanced";

export interface PreflightCheck {
  id: string;
  label: string;
  outcome: "pass" | "warn" | "block";
  detail: string;
}

export interface PreflightResult {
  status: "PASS" | "WARN_CHECK_CONTEXT" | "BLOCK_LIKELY_FP";
  readinessScore: number;
  blockers: PreflightCheck[];
  warnings: PreflightCheck[];
  passed: PreflightCheck[];
  contextGuardrails: ContextGuardrail[];
  existingFindings: Array<{
    id: string;
    title: string;
    challenged?: boolean | undefined;
  }>;
  publisherUpdates: Array<{
    label: string;
    doi: string;
    date?: string | undefined;
  }>;
  isRetracted: boolean;
  pubpeerSearchUrl?: string | undefined;
  sanitizedSummary: string;
}

const ACCUSATORY_TERMS = [
  { re: /\bfraud(?:ulent|ulently)?\b/gi, safe: "unexplained discrepancy" },
  {
    re: /\bfabricat(?:ed|ion|ing)\b/gi,
    safe: "inconsistent with reported inputs",
  },
  { re: /\bfalsif(?:ied|ication|ying)\b/gi, safe: "discrepant" },
  { re: /\bmanipulat(?:ed|ion|ing)\b/gi, safe: "altered or duplicated" },
  { re: /\bmisconduct\b/gi, safe: "data-integrity concern" },
  { re: /\bcheat(?:ed|ing)\b/gi, safe: "irregularity" },
  { re: /\bfak(?:ed|ing|e)\b/gi, safe: "synthetic-appearing" },
  { re: /\bdeliberately\b/gi, safe: "apparently" },
  { re: /\bintentionally\b/gi, safe: "apparently" },
];

export function sanitizeNeutralTone(text: string): {
  cleaned: string;
  flaggedTerms: string[];
} {
  const flagged: string[] = [];
  let cleaned = text;
  for (const { re, safe } of ACCUSATORY_TERMS) {
    const matches = cleaned.match(re);
    if (matches) {
      for (const m of matches) {
        if (!flagged.includes(m.toLowerCase())) flagged.push(m.toLowerCase());
      }
      cleaned = cleaned.replace(re, safe);
    }
  }
  return { cleaned, flaggedTerms: flagged };
}
