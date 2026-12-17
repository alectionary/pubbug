import type {
  DomainRisk,
  EpistemicClass,
  EvidenceBlock,
  ImpactTestOutcome,
  StructuralSeverity,
  TriageAssessment,
} from "./ledger";

export type ImpactTier = "high" | "major" | "bounded";

export type ImpactFilter = "all" | ImpactTier | "core";

export interface CaseImpactSummary {
  impactTier: ImpactTier;
  impactRank: number;
  impactOutcome: ImpactTestOutcome;
  coreOverturn: boolean;
  domainRisk: DomainRisk;
  totalCitations: number | null;
  citationsPerYear: number | null;
  guidelineOrTrialRefs: number;
  impactNote?: string | undefined;
}

export const IMPACT_TIER_LABELS: Record<ImpactTier, string> = {
  high: "High impact",
  major: "Major impact",
  bounded: "Bounded impact",
};

export const IMPACT_TIER_SHORT: Record<ImpactTier, string> = {
  high: "High",
  major: "Major",
  bounded: "Bounded",
};

export const DOMAIN_RISK_LABELS: Record<DomainRisk, string> = {
  "clinical-guideline": "Clinical guideline & trials",
  "drug-or-diagnostics": "Drugs & diagnostics",
  "public-health-policy": "Public health & policy",
  "foundational-method-or-software": "Methods & software",
  "preclinical-or-materials": "Preclinical & materials",
  other: "General research",
};

export const IMPACT_OUTCOME_LABELS: Record<ImpactTestOutcome, string> = {
  "reverses-headline": "Reverses headline",
  "alters-effect-size": "Shifts effect size",
  "invalidates-panel-only": "Panel or table only",
  "no-material-effect": "Minor reporting",
  "untestable-without-raw-data": "Needs raw data",
};

const IMPACT_CLAIM_WEIGHT: Record<string, number> = {
  "reverses-headline": 1.0,
  "synthetic-artifact": 0.92,
  "alters-effect-size": 0.72,
  "invalidates-panel-only": 0.45,
  "untestable-without-raw-data": 0.45,
  "no-material-effect": 0.18,
};

const IMPACT_DOMAIN_MULTIPLIER: Record<DomainRisk, number> = {
  "clinical-guideline": 1.3,
  "drug-or-diagnostics": 1.22,
  "public-health-policy": 1.2,
  "foundational-method-or-software": 1.12,
  "preclinical-or-materials": 1.0,
  other: 0.95,
};

const IMPACT_TIER_ORDER: Record<ImpactTier, number> = {
  high: 3,
  major: 2,
  bounded: 1,
};

export function inferDomainRisk(journal: string, paperTitle: string): DomainRisk {
  const hay = `${journal} ${paperTitle}`;
  if (/(clinical|guideline|trial|medical|cardiology|oncology|neurology|icu|dialysis|nejm|lancet|jama|bmj|circulation|stroke)/i.test(hay)) {
    return "clinical-guideline";
  }
  if (/(diagnostic|imaging|toxicology|drug|vaccine|pharma|therapeutic)/i.test(hay)) {
    return "drug-or-diagnostics";
  }
  if (/(public health|epidemiolog|policy|hesitancy|economic|climate)/i.test(hay)) {
    return "public-health-policy";
  }
  if (/(method|software|benchmark|protocol|algorithm)/i.test(hay)) {
    return "foundational-method-or-software";
  }
  if (/(nature|science|cell|materials|catalysis|energy|battery|biology|cancer|chem)/i.test(hay)) {
    return "preclinical-or-materials";
  }
  return "other";
}

export function computeImpactRank(input: {
  structuralSeverity: StructuralSeverity;
  impactOutcome: ImpactTestOutcome;
  domainRisk: DomainRisk;
  totalCitations: number | null;
  citationsPerYear: number | null;
  guidelineOrTrialRefs: number;
  metaAnalysisCitations?: number;
}): number {
  const claimWeight: number =
    input.impactOutcome === "reverses-headline"
      ? 1.0
      : input.structuralSeverity === "synthetic-artifact"
        ? 0.92
        : (IMPACT_CLAIM_WEIGHT[input.impactOutcome] ??
          (input.structuralSeverity === "headline-reversing"
            ? 0.9
            : input.structuralSeverity === "minor-reporting"
              ? 0.18
              : 0.45));
  const totalCitations = Math.max(0, Number(input.totalCitations || 0));
  const citationsPerYear = Math.max(0, Number(input.citationsPerYear || 0));
  const effectiveReach =
    0.65 * Math.log10(2 + totalCitations) + 0.35 * Math.log10(2 + citationsPerYear * 5);
  const baseDomain = IMPACT_DOMAIN_MULTIPLIER[input.domainRisk] ?? 1.0;
  const guidelineBonus = input.guidelineOrTrialRefs > 0 ? 0.15 : 0;
  const metaBonus = Math.min(0.12, (input.metaAnalysisCitations || 0) * 0.03);
  return Math.round(claimWeight * effectiveReach * (baseDomain + guidelineBonus + metaBonus) * 1000) / 1000;
}

export function impactTierFor(input: {
  structuralSeverity: StructuralSeverity;
  impactOutcome: ImpactTestOutcome;
  domainRisk: DomainRisk;
  totalCitations: number | null;
  citationsPerYear: number | null;
  guidelineOrTrialRefs: number;
  impactRank: number;
}): ImpactTier {
  const citations = Math.max(0, Number(input.totalCitations || 0));
  const cpy = Math.max(0, Number(input.citationsPerYear || 0));
  const guidelineRefs = Number(input.guidelineOrTrialRefs || 0);
  const highRiskDomain =
    input.domainRisk === "clinical-guideline" ||
    input.domainRisk === "drug-or-diagnostics" ||
    input.domainRisk === "public-health-policy";
  const coreOverturn =
    input.impactOutcome === "reverses-headline" ||
    input.structuralSeverity === "synthetic-artifact";

  if (
    (coreOverturn &&
      (input.impactRank >= 2.6 ||
        (guidelineRefs > 0 && citations >= 100) ||
        (highRiskDomain && (citations >= 250 || cpy >= 50)))) ||
    (input.impactOutcome === "alters-effect-size" && guidelineRefs > 0 && citations >= 1000)
  ) {
    return "high";
  }
  if (
    (coreOverturn && (citations >= 20 || cpy >= 10 || guidelineRefs > 0)) ||
    (input.impactOutcome === "alters-effect-size" &&
      (citations >= 100 || guidelineRefs > 0 || input.impactRank >= 1.45)) ||
    input.impactRank >= 1.45 ||
    citations >= 500
  ) {
    return "major";
  }
  return "bounded";
}

export function deriveCaseImpact(input: {
  triage?: TriageAssessment | undefined;
  impactOutcome?: ImpactTestOutcome | undefined;
  epistemicClass: EpistemicClass;
  evidenceBlocks: EvidenceBlock[];
  journal: string;
  paperTitle: string;
  year: number;
  citations?: number | null | undefined;
}): CaseImpactSummary {
  const t = input.triage;
  const totalCitations =
    t?.downstreamImpact.totalCitations ??
    (typeof input.citations === "number" && Number.isFinite(input.citations)
      ? input.citations
      : null);
  const ageYears = input.year > 1900 ? Math.max(1, 2026 - input.year + 1) : null;
  const citationsPerYear =
    t?.downstreamImpact.citationsPerYear ??
    (totalCitations !== null && ageYears ? Number((totalCitations / ageYears).toFixed(1)) : null);
  const domainRisk: DomainRisk =
    t?.downstreamImpact.domainRisk || inferDomainRisk(input.journal, input.paperTitle);
  const guidelineOrTrialRefs = t?.downstreamImpact.guidelineOrTrialRefs ?? 0;
  const metaAnalysisCitations = t?.downstreamImpact.metaAnalysisCitations ?? 0;
  const structuralSeverity: StructuralSeverity =
    t?.structuralSeverity ||
    (input.epistemicClass === "mathematical-contradiction"
      ? "headline-reversing"
      : input.evidenceBlocks.some((b) => b.kind === "data_workbook")
        ? "synthetic-artifact"
        : "panel-or-table-integrity");
  const impactOutcome: ImpactTestOutcome =
    t?.impactOutcome ||
    input.impactOutcome ||
    (input.epistemicClass === "mathematical-contradiction" ||
    input.epistemicClass === "documented-record"
      ? "reverses-headline"
      : structuralSeverity === "synthetic-artifact"
        ? "reverses-headline"
        : "untestable-without-raw-data");
  const impactRank =
    typeof t?.impactRank === "number"
      ? t.impactRank
      : computeImpactRank({
          structuralSeverity,
          impactOutcome,
          domainRisk,
          totalCitations,
          citationsPerYear,
          guidelineOrTrialRefs,
          metaAnalysisCitations,
        });
  const impactTier: ImpactTier =
    t?.impactTier ||
    impactTierFor({
      structuralSeverity,
      impactOutcome,
      domainRisk,
      totalCitations,
      citationsPerYear,
      guidelineOrTrialRefs,
      impactRank,
    });
  const coreOverturn =
    typeof t?.coreOverturn === "boolean"
      ? t.coreOverturn
      : impactOutcome === "reverses-headline" || structuralSeverity === "synthetic-artifact";

  return {
    impactTier,
    impactRank,
    impactOutcome,
    coreOverturn,
    domainRisk,
    totalCitations,
    citationsPerYear,
    guidelineOrTrialRefs,
    impactNote: t?.impactNote || undefined,
  };
}

export function compareImpact(a: CaseImpactSummary, b: CaseImpactSummary): number {
  const ta = IMPACT_TIER_ORDER[a.impactTier] || 0;
  const tb = IMPACT_TIER_ORDER[b.impactTier] || 0;
  if (tb !== ta) return tb - ta;
  if (b.impactRank !== a.impactRank) return b.impactRank - a.impactRank;
  return (b.totalCitations ?? -1) - (a.totalCitations ?? -1);
}

export function matchesImpactFilter(impact: CaseImpactSummary, filter: ImpactFilter): boolean {
  if (filter === "all") return true;
  if (filter === "core") return impact.coreOverturn;
  return impact.impactTier === filter;
}

export function impactPillClass(tier: ImpactTier): string {
  if (tier === "high") return "pill pill-impact-high";
  if (tier === "major") return "pill pill-impact-major";
  return "pill pill-muted";
}

export function formatCitationsShort(
  totalCitations: number | null,
  citationsPerYear: number | null,
): string {
  if (totalCitations === null) return "";
  const formatted = totalCitations.toLocaleString("en-US");
  const cpy =
    citationsPerYear !== null && citationsPerYear >= 10
      ? ` (${Math.round(citationsPerYear).toLocaleString("en-US")}/yr)`
      : "";
  return `${formatted} ${totalCitations === 1 ? "citation" : "citations"}${cpy}`;
}
