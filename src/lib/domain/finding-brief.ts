import { assertNever } from "../guards";
import type {
  ArtifactCoordinate,
  ClusterScope,
  DomainRisk,
  EvidenceBlock,
  EvidenceBlockKind,
  ImpactTestOutcome,
  PriorityTier,
  StructuralSeverity,
  UnifiedCase,
} from "../ledger";
import { normalizeIdentifier } from "../proof";

export type PriorityMeta = {
  label: string;
  shortLabel: string;
  description: string;
  tone: "critical" | "high" | "medium" | "low";
  rank: number;
};

export type SeverityMeta = {
  label: string;
  shortLabel: string;
  description: string;
  isHeadline: boolean;
  rank: number;
};

export type ImpactOutcomeMeta = {
  label: string;
  tone: "critical" | "high" | "neutral";
};

export const PRIORITY_META: Record<PriorityTier, PriorityMeta> = {
  P0: {
    label: "Priority 0 · Immediate review",
    shortLabel: "P0",
    description:
      "High-impact clinical, guideline, or foundational finding that challenges a main claim.",
    tone: "critical",
    rank: 0,
  },
  P1: {
    label: "Priority 1 · High impact",
    shortLabel: "P1",
    description:
      "A main claim or the independence of important measurements needs review.",
    tone: "high",
    rank: 1,
  },
  P2: {
    label: "Priority 2 · Targeted check",
    shortLabel: "P2",
    description:
      "Localized panel, table, or methodological defect that needs source verification.",
    tone: "medium",
    rank: 2,
  },
  P3: {
    label: "Priority 3 · Minor reporting",
    shortLabel: "P3",
    description: "Contained reporting discrepancy with limited downstream impact.",
    tone: "low",
    rank: 3,
  },
};

export const SEVERITY_META: Record<StructuralSeverity, SeverityMeta> = {
  "headline-reversing": {
    label: "Reverses main claim",
    shortLabel: "Headline",
    description:
      "Reported numbers or calculations contradict the study's central conclusion.",
    isHeadline: true,
    rank: 0,
  },
  "synthetic-artifact": {
    label: "Measurement overlap",
    shortLabel: "Overlap",
    description:
      "Values or image regions match across labels. The original measurements could clarify why.",
    isHeadline: true,
    rank: 1,
  },
  "panel-or-table-integrity": {
    label: "Panel or table integrity",
    shortLabel: "Panel / table",
    description:
      "Duplicated figure panel, mismatched table entry, or localized reporting conflict.",
    isHeadline: false,
    rank: 2,
  },
  "minor-reporting": {
    label: "Minor reporting issue",
    shortLabel: "Minor",
    description:
      "Contained reporting discrepancy that does not overturn the main result.",
    isHeadline: false,
    rank: 3,
  },
};

export const IMPACT_OUTCOME_META: Record<ImpactTestOutcome, ImpactOutcomeMeta> = {
  "reverses-headline": {
    label: "Reverses headline claim",
    tone: "critical",
  },
  "alters-effect-size": {
    label: "Alters reported effect size",
    tone: "high",
  },
  "invalidates-panel-only": {
    label: "Invalidates specific panel or table",
    tone: "high",
  },
  "no-material-effect": {
    label: "No material effect on conclusion",
    tone: "neutral",
  },
  "untestable-without-raw-data": {
    label: "Needs raw data to test impact",
    tone: "neutral",
  },
};

export const DOMAIN_RISK_LABELS: Record<DomainRisk, string> = {
  "clinical-guideline": "Clinical guideline",
  "drug-or-diagnostics": "Drug or diagnostics",
  "public-health-policy": "Public health policy",
  "foundational-method-or-software": "Foundational method or software",
  "preclinical-or-materials": "Preclinical or materials",
  other: "General research",
};

export const CLUSTER_SCOPE_LABELS: Record<ClusterScope, string> = {
  "isolated-paper": "Isolated paper",
  "first-author-cohort": "First-author cohort",
  "corresponding-lab-cohort": "Corresponding-lab cohort",
  "shared-template-or-journal": "Shared template or journal",
  "not-yet-screened": "Not yet screened",
};

export type TriagePresetId =
  | "all"
  | "headline"
  | "p0"
  | "cited"
  | "figures"
  | "needs-check";

export const TRIAGE_PRESETS: readonly {
  id: TriagePresetId;
  label: string;
  description: string;
}[] = [
  {
    id: "all",
    label: "All findings",
    description: "Every recorded check across papers and community submissions.",
  },
  {
    id: "headline",
    label: "Headline-reversing",
    description: "Findings that contradict a main claim or show matching measurements across groups.",
  },
  {
    id: "p0",
    label: "Priority P0",
    description: "Highest-priority checks in clinical, guideline, or heavily cited work.",
  },
  {
    id: "cited",
    label: "100+ citations",
    description: "Findings in papers with at least 100 downstream citations.",
  },
  {
    id: "figures",
    label: "Figures & images",
    description: "Findings with figure-panel or image-overlap evidence.",
  },
  {
    id: "needs-check",
    label: "Needs first check",
    description: "Open findings with no reported matches or challenges.",
  },
];

export function caseCitations(c: Pick<UnifiedCase, "triage" | "works">) {
  return c.triage?.downstreamImpact.totalCitations ?? c.works[0]?.citations ?? null;
}

export type TriagePresetInput = Pick<
  UnifiedCase,
  "triage" | "works" | "evidenceBlocks" | "status" | "reproductions" | "challenges"
>;

export function matchesTriagePreset(
  c: TriagePresetInput,
  preset: TriagePresetId,
): boolean {
  switch (preset) {
    case "all":
      return true;
    case "headline":
      return (
        c.triage?.structuralSeverity === "headline-reversing" ||
        c.triage?.structuralSeverity === "synthetic-artifact"
      );
    case "p0":
      return c.triage?.priorityTier === "P0";
    case "cited":
      return (caseCitations(c) ?? 0) >= 100;
    case "figures":
      return c.evidenceBlocks.some((b) => b.kind === "figure_image");
    case "needs-check":
      return c.status === "open" && c.reproductions === 0 && c.challenges === 0;
    default:
      return assertNever(preset, "Unknown triage preset");
  }
}

const UNRANKED = 99;

export function compareCasesByImpact(a: UnifiedCase, b: UnifiedCase): number {
  const priorityA = a.triage ? PRIORITY_META[a.triage.priorityTier].rank : UNRANKED;
  const priorityB = b.triage ? PRIORITY_META[b.triage.priorityTier].rank : UNRANKED;
  if (priorityA !== priorityB) return priorityA - priorityB;

  const severityA = a.triage
    ? SEVERITY_META[a.triage.structuralSeverity].rank
    : UNRANKED;
  const severityB = b.triage
    ? SEVERITY_META[b.triage.structuralSeverity].rank
    : UNRANKED;
  if (severityA !== severityB) return severityA - severityB;

  const citationsA = caseCitations(a) ?? 0;
  const citationsB = caseCitations(b) ?? 0;
  if (citationsA !== citationsB) return citationsB - citationsA;

  return b.year - a.year;
}

export function isHeadlineFinding(c: Pick<UnifiedCase, "triage">): boolean {
  if (!c.triage) return false;
  return (
    c.triage.priorityTier === "P0" ||
    SEVERITY_META[c.triage.structuralSeverity].isHeadline
  );
}

export function partitionPaperFindings<T extends Pick<UnifiedCase, "triage">>(
  cases: readonly T[],
): { headline: T[]; diagnostic: T[] } {
  const headline: T[] = [];
  const diagnostic: T[] = [];
  for (const item of cases) {
    if (isHeadlineFinding(item)) {
      headline.push(item);
    } else {
      diagnostic.push(item);
    }
  }
  return { headline, diagnostic };
}

export type CorrectionScope =
  | "addresses-finding"
  | "separate-issue"
  | "unverified-update";

export type PostCorrectionRef =
  | string
  | {
      doi?: string | null | undefined;
      addressesFinding?: boolean | undefined;
      addressed?: boolean | undefined;
    };

export type CorrectionScopeCase = Pick<UnifiedCase, "corrected" | "status"> & {
  postCorrections?: readonly PostCorrectionRef[] | undefined;
};

const SEPARATE_ISSUE_PATTERN =
  /\b(authorship|affiliations?|funding|acknowledg\w*|grants?|typos?|corrigendum to.*only|separate|unrelated|author list|competing interests?)\b/i;

function postCorrectionAddressesNotice(
  entry: PostCorrectionRef,
  normalizedNoticeDoi: string,
): boolean {
  if (typeof entry === "string") {
    if (!normalizedNoticeDoi) return false;
    const normalizedEntry = normalizeIdentifier(entry).toLowerCase();
    return (
      normalizedEntry === normalizedNoticeDoi ||
      entry.toLowerCase().includes(normalizedNoticeDoi)
    );
  }
  if (entry.addressesFinding === true || entry.addressed === true) {
    return true;
  }
  if (entry.doi && normalizedNoticeDoi) {
    return normalizeIdentifier(entry.doi).toLowerCase() === normalizedNoticeDoi;
  }
  return false;
}

export function classifyCorrectionScope(
  notice: { type: string; label: string; doi: string },
  cases: readonly CorrectionScopeCase[],
): CorrectionScope {
  const normalizedNoticeDoi = notice.doi
    ? normalizeIdentifier(notice.doi).toLowerCase()
    : "";

  for (const item of cases) {
    if (item.corrected === true || item.status === "corrected") {
      return "addresses-finding";
    }
    if (
      item.postCorrections?.some((entry) =>
        postCorrectionAddressesNotice(entry, normalizedNoticeDoi),
      )
    ) {
      return "addresses-finding";
    }
  }

  if (SEPARATE_ISSUE_PATTERN.test(`${notice.type} ${notice.label}`)) {
    return "separate-issue";
  }

  return "unverified-update";
}

export type FigureCompareSpec = {
  panelALabel: string;
  panelBLabel: string;
  panelAUrl: string | null;
  panelBUrl: string | null;
  location: string;
  sourceUrl: string | null;
  caption: string | null;
};

export type EvidenceMapEntry = {
  name: string;
  status: "affected" | "independent" | "artifact";
  statusLabel: string;
  detail: string;
  sha256Prefix: string | null;
};

export type FindingBrief = {
  study: {
    paperTitle: string;
    journal: string;
    year: number;
    citations: number | null;
    citationsPerYear: number | null;
    domainRiskLabel: string | null;
    priorityTier: PriorityTier | null;
    severityLabel: string | null;
    severityShortLabel: string | null;
    isHeadline: boolean;
    rationale: string | null;
  };
  finding: {
    location: string;
    headline: string;
    summary: string;
    excerpt: string;
    figureCompare: FigureCompareSpec | null;
  };
  scope: {
    outcomeLabel: string | null;
    outcomeTone: "critical" | "high" | "neutral";
    counterfactualSummary: string | null;
    whatStillStands: string | null;
    alternativeExplanation: string | null;
    whatWouldSettle: string;
    evidenceMap: EvidenceMapEntry[];
  };
  technical: {
    completenessScore: number | null;
    completenessTotal: number;
    detectorId: string | null;
    negativeControlsTested: number | null;
    empiricalFpr: number | null;
    fprUpper95Ci: number | null;
    calibrationStatus: string | null;
    clusterScopeLabel: string | null;
    openScriptUrl: string | null;
  };
};

type FigureBlockWithOptionalPanels = EvidenceBlock & {
  panelAUrl?: string | null | undefined;
  panelBUrl?: string | null | undefined;
  caption?: string | null | undefined;
};

const EVIDENCE_KIND_TITLES: Record<EvidenceBlockKind, string> = {
  executable_math: "Reported calculation",
  data_workbook: "Source workbook",
  figure_image: "Published figure",
  methods_text: "Methods and text",
};

function cleanText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function extractFigureCompare(c: UnifiedCase): FigureCompareSpec | null {
  const figureBlock: FigureBlockWithOptionalPanels | undefined =
    c.evidenceBlocks.find((b) => b.kind === "figure_image");
  if (!figureBlock) return null;

  const labels = (figureBlock.labels ?? [])
    .map((label) => cleanText(label))
    .filter((label): label is string => label !== null);

  const locations = (figureBlock.locations ?? [])
    .map((loc) => cleanText(loc))
    .filter((loc): loc is string => loc !== null);

  const caption =
    cleanText(figureBlock.caption) ??
    (labels.length > 2 ? labels.slice(2).join(" · ") : null);

  return {
    panelALabel: labels[0] ?? "Panel A",
    panelBLabel: labels[1] ?? "Panel B",
    panelAUrl: cleanText(figureBlock.panelAUrl),
    panelBUrl: cleanText(figureBlock.panelBUrl),
    location:
      locations.join(", ") || cleanText(c.location) || "Published figure",
    sourceUrl:
      cleanText(figureBlock.url) ??
      cleanText(c.investigationPacket.evidenceUrl) ??
      cleanText(c.source),
    caption,
  };
}

function coordinateToEvidenceEntry(coord: ArtifactCoordinate): EvidenceMapEntry {
  const name =
    cleanText(coord.tableRef) ??
    cleanText(coord.figurePanel) ??
    cleanText(coord.sheet) ??
    cleanText(coord.artifactName) ??
    cleanText(coord.location) ??
    "Checked coordinate";

  const detailParts: string[] = [];
  const location = cleanText(coord.location);
  const sheet = cleanText(coord.sheet);
  const cellRange = cleanText(coord.cellRange);
  const artifactName = cleanText(coord.artifactName);

  if (location && location.toLowerCase() !== name.toLowerCase()) {
    detailParts.push(location);
  }
  if (sheet && sheet.toLowerCase() !== name.toLowerCase()) {
    detailParts.push(`Sheet ${sheet}`);
  }
  if (cellRange) {
    detailParts.push(`Cells ${cellRange}`);
  }
  if (artifactName && artifactName.toLowerCase() !== name.toLowerCase()) {
    detailParts.push(artifactName);
  }

  const detail =
    detailParts.join(" · ") ||
    location ||
    cleanText(coord.artifactType) ||
    name;

  return {
    name,
    status: "affected",
    statusLabel: "Checked coordinate",
    detail,
    sha256Prefix: cleanText(coord.artifactSha256)?.slice(0, 12) ?? null,
  };
}

function evidenceBlockToEntry(
  block: EvidenceBlock,
  fallbackLocation: string,
): EvidenceMapEntry {
  const locations = (block.locations ?? [])
    .map((loc) => cleanText(loc))
    .filter((loc): loc is string => loc !== null);
  const formulas = (block.formulas ?? [])
    .map((formula) => cleanText(formula))
    .filter((formula): formula is string => formula !== null);
  const labels = (block.labels ?? [])
    .map((label) => cleanText(label))
    .filter((label): label is string => label !== null);
  const sheet = cleanText(block.sheet);

  const name = locations[0] ?? EVIDENCE_KIND_TITLES[block.kind];
  const detailParts = [
    ...(locations.length > 1 ? locations.slice(1) : []),
    ...(sheet ? [`Sheet ${sheet}`] : []),
    ...formulas,
    ...labels,
  ];
  const detail =
    detailParts.join(" · ") ||
    (locations[0] ? EVIDENCE_KIND_TITLES[block.kind] : fallbackLocation);

  return {
    name,
    status: "affected",
    statusLabel: "Checked coordinate",
    detail,
    sha256Prefix: null,
  };
}

function buildEvidenceMap(c: UnifiedCase): EvidenceMapEntry[] {
  const entries: EvidenceMapEntry[] = [];
  const seen = new Set<string>();

  const pushUnique = (entry: EvidenceMapEntry) => {
    const key = `${entry.status}:${entry.name.toLowerCase()}:${entry.detail.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    entries.push(entry);
  };

  const coordinates = c.proofStandard?.coordinates.items ?? [];
  if (coordinates.length > 0) {
    for (const coord of coordinates) {
      pushUnique(coordinateToEvidenceEntry(coord));
    }
  } else {
    const fallbackLocation = cleanText(c.location) ?? "Published result";
    for (const block of c.evidenceBlocks) {
      pushUnique(evidenceBlockToEntry(block, fallbackLocation));
    }
  }

  const stillStands =
    cleanText(c.proofStandard?.impactTest.whatStillStands) ??
    cleanText(c.investigationPacket.whatStillStands);
  if (stillStands) {
    pushUnique({
      name: "Unaffected scope",
      status: "independent",
      statusLabel: "Still stands",
      detail: stillStands,
      sha256Prefix: null,
    });
  }

  const seenArtifacts = new Set<string>();
  let artifactCount = 0;
  for (const artifact of c.investigationPacket.sourceArtifacts) {
    if (artifactCount >= 4) break;
    const name =
      cleanText(artifact.name) ?? cleanText(artifact.url) ?? "Source artifact";
    const detail =
      cleanText(artifact.url) ??
      cleanText(artifact.name) ??
      "Archived primary source";
    const sha256Prefix = cleanText(artifact.sha256)?.slice(0, 12) ?? null;
    const dedupeKey = sha256Prefix ?? `${name.toLowerCase()}:${detail.toLowerCase()}`;
    if (seenArtifacts.has(dedupeKey)) continue;
    seenArtifacts.add(dedupeKey);
    pushUnique({
      name,
      status: "artifact",
      statusLabel: "Source artifact",
      detail,
      sha256Prefix,
    });
    artifactCount += 1;
  }

  return entries;
}

function readerCalibration(c: UnifiedCase) {
  const value = c.proofStandard?.calibration;
  if (value?.detectorId !== "supp_xlsx_affine_clone") return value;
  const workbook = (name?: string | null) => Boolean(name && /\.xlsx(?:[?#]|$)/i.test(name));
  if (c.investigationPacket.sourceArtifacts.some(a => workbook(a.name) || workbook(a.url)) ||
      c.evidenceBlocks.some(block => block.kind === "data_workbook" && workbook(block.url))) return value;
  return undefined;
}

export function buildFindingBrief(c: UnifiedCase): FindingBrief {
  const triage = c.triage;
  const proofStandard = c.proofStandard;
  const calibration = readerCalibration(c);
  const impactTest = proofStandard?.impactTest;
  const outcomeMeta = impactTest ? IMPACT_OUTCOME_META[impactTest.outcome] : null;

  const assumption = cleanText(c.assumption);
  const summary = cleanText(c.summary);
  const alternativeExplanation =
    assumption && assumption.toLowerCase() !== (summary ?? "").toLowerCase()
      ? assumption
      : null;

  const whatStillStands =
    cleanText(impactTest?.whatStillStands) ??
    cleanText(c.investigationPacket.whatStillStands);

  const location = cleanText(c.location) ?? "Published result";
  const whatWouldSettle =
    cleanText(c.question) ??
    `Inspect the primary source at ${location} against the underlying data or original record.`;

  return {
    study: {
      paperTitle: c.paperTitle,
      journal: c.journal,
      year: c.year,
      citations: caseCitations(c),
      citationsPerYear: triage?.downstreamImpact.citationsPerYear ?? null,
      domainRiskLabel: triage
        ? DOMAIN_RISK_LABELS[triage.downstreamImpact.domainRisk]
        : null,
      priorityTier: triage?.priorityTier ?? null,
      severityLabel: triage
        ? SEVERITY_META[triage.structuralSeverity].label
        : null,
      severityShortLabel: triage
        ? SEVERITY_META[triage.structuralSeverity].shortLabel
        : null,
      isHeadline: isHeadlineFinding(c),
      rationale: cleanText(triage?.rationale),
    },
    finding: {
      location: c.location,
      headline: c.title,
      summary: c.summary,
      excerpt: c.excerpt,
      figureCompare: extractFigureCompare(c),
    },
    scope: {
      outcomeLabel: outcomeMeta?.label ?? null,
      outcomeTone: outcomeMeta?.tone ?? "neutral",
      counterfactualSummary: cleanText(impactTest?.counterfactualSummary),
      whatStillStands,
      alternativeExplanation,
      whatWouldSettle,
      evidenceMap: buildEvidenceMap(c),
    },
    technical: {
      completenessScore: proofStandard?.completeness.score ?? null,
      completenessTotal: proofStandard?.completeness.total ?? 5,
      detectorId: cleanText(calibration?.detectorId),
      negativeControlsTested: calibration?.negativeControlsTested ?? null,
      empiricalFpr: calibration?.empiricalFpr ?? null,
      fprUpper95Ci: calibration?.fprUpper95Ci ?? null,
      calibrationStatus: cleanText(calibration?.status),
      clusterScopeLabel: proofStandard
        ? CLUSTER_SCOPE_LABELS[proofStandard.clusterCheck.scope]
        : null,
      openScriptUrl:
        cleanText(proofStandard?.openScript.url) ??
        cleanText(c.investigationPacket.reproducerUrl),
    },
  };
}
