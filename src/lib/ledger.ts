import rawLedger from "../../data/ledger.json";
import { leads } from "./leads";
import { source as doiSource, type CommentData, type publicData } from "./community";
import {
  deriveCaseImpact,
  type CaseImpactSummary,
  type ImpactTier,
} from "./impact";
import { methods, normalizeIdentifier, type Proof } from "./proof";
import { items } from "./registry";

export type CaseStatus =
  | "open"
  | "reproduced"
  | "disputed"
  | "overturned"
  | "withdrawn"
  | "corrected"
  | "retracted";

export type EpistemicClass =
  | "mathematical-contradiction"
  | "artifact-anomaly"
  | "software-defect"
  | "documented-record";

export type EvidenceBlockKind =
  | "executable_math"
  | "data_workbook"
  | "figure_image"
  | "methods_text";

export type SourceArtifact = {
  name: string | null;
  url: string | null;
  sha256: string | null;
};

export type StructuralSeverity =
  | "minor-reporting"
  | "panel-or-table-integrity"
  | "headline-reversing"
  | "synthetic-artifact";

export type DomainRisk =
  | "clinical-guideline"
  | "drug-or-diagnostics"
  | "public-health-policy"
  | "foundational-method-or-software"
  | "preclinical-or-materials"
  | "other";

export type PriorityTier = "P0" | "P1" | "P2" | "P3";

export type ImpactTestOutcome =
  | "reverses-headline"
  | "alters-effect-size"
  | "invalidates-panel-only"
  | "no-material-effect"
  | "untestable-without-raw-data";

export type ClusterScope =
  | "isolated-paper"
  | "first-author-cohort"
  | "corresponding-lab-cohort"
  | "shared-template-or-journal"
  | "not-yet-screened";

export type DetectorCalibration = {
  detectorId: string;
  version: string;
  epistemicClass: EpistemicClass;
  evidenceBlockKind: EvidenceBlockKind;
  method?: string;
  benchmarkCorpusId: string;
  benchmarkRef?: string | null;
  negativeControlsTested: number;
  falsePositivesObserved?: number;
  empiricalFpr: number | null;
  fprUpper95Ci: number | null;
  status: string;
  caveats?: string;
};

export type TriageAssessment = {
  structuralSeverity: StructuralSeverity;
  downstreamImpact: {
    domainRisk: DomainRisk;
    guidelineOrTrialRefs: number;
    metaAnalysisCitations: number;
    totalCitations: number | null;
    citationsPerYear: number | null;
  };
  priorityTier: PriorityTier;
  impactTier?: ImpactTier | undefined;
  impactRank?: number | undefined;
  impactOutcome?: ImpactTestOutcome | undefined;
  coreOverturn?: boolean | undefined;
  impactNote?: string | null | undefined;
  xEligible: boolean;
  rationale: string;
};

export type ArtifactCoordinate = {
  artifactName: string | null;
  artifactSha256: string | null;
  artifactType: string;
  location: string;
  sheet: string | null;
  cellRange: string | null;
  tableRef: string | null;
  figurePanel: string | null;
};

export type ProofStandard = {
  openScript: {
    present: boolean;
    url?: string | null;
    runtime: string;
    reproducibleOffline: boolean;
  };
  coordinates: {
    present: boolean;
    items: ArtifactCoordinate[];
  };
  calibration: {
    present: boolean;
    detectorId: string;
    detectorVersion?: string | null;
    benchmarkCorpusId: string;
    benchmarkRef?: string | null;
    negativeControlsTested: number;
    empiricalFpr: number | null;
    fprUpper95Ci: number | null;
    status: string;
  };
  impactTest: {
    present: boolean;
    outcome: ImpactTestOutcome;
    counterfactualSummary?: string | null;
    whatStillStands?: string | null;
    scriptTested: boolean;
  };
  clusterCheck: {
    present: boolean;
    scope: ClusterScope;
    firstAuthorPapersChecked?: number | null;
    firstAuthorMatches?: number | null;
    seniorAuthorPapersChecked?: number | null;
    seniorAuthorMatches?: number | null;
    linkedCaseIds: string[];
  };
  completeness: {
    score: number;
    total: 5;
    complete: boolean;
    missing: string[];
  };
};

export type ScholarlyWorkRef = {
  role: "primary" | "companion";
  doi: string;
  pmcid?: string | null | undefined;
  pmid?: string | null | undefined;
  shortCitation?: string | null | undefined;
  title?: string | null | undefined;
  journal?: string | null | undefined;
  year?: number | null | undefined;
  citations?: number | null | undefined;
  issn?: string | null | undefined;
  funders?: string[] | undefined;
  openAccessUrls: string[];
};

export type EvidenceBlock = {
  kind: EvidenceBlockKind;
  formulas?: string[] | undefined;
  hasStdlibReproducer?: boolean | undefined;
  url?: string | null | undefined;
  sheet?: string | null | undefined;
  labels?: string[] | null | undefined;
  locations?: string[] | undefined;
  proof?: Proof | undefined;
};

export type InvestigationPacket = {
  question: string;
  location: string;
  whatStillStands?: string | undefined;
  sourceArtifacts: SourceArtifact[];
  reproducerUrl?: string | null | undefined;
  evidenceUrl?: string | null | undefined;
};

type LedgerEntryRaw = {
  caseId: string;
  type: string;
  slug: string;
  publicSlug: string;
  canonicalUrl: string;
  aliases: string[];
  doi?: string | null;
  pmcid?: string | null;
  works?: ScholarlyWorkRef[];
  publishedAt?: string;
  status: string;
  epistemicClass: string;
  auditKind?: string;
  headline?: string;
  summary?: string;
  claimRevisionHash: string;
  revised?: boolean;
  revisionNote?: string | null;
  evidenceBlocks?: EvidenceBlock[];
  triage?: TriageAssessment;
  proofStandard?: ProofStandard;
  investigationPacket?: InvestigationPacket;
};

export type UnifiedCase = {
  caseId: string;
  slug: string;
  publicSlug: string;
  pbId?: string | undefined;
  aliases: string[];
  canonicalPath: string;
  canonicalUrl: string;
  origin: "bunsen" | "curated" | "community";
  group: "Data" | "Statistics" | "Figures" | "Methods" | "Community";
  doi: string;
  pmcid?: string | undefined;
  pmid?: string | undefined;
  works: ScholarlyWorkRef[];
  title: string;
  paperTitle: string;
  journal: string;
  year: number;
  location: string;
  question: string;
  summary: string;
  steps: string;
  excerpt: string;
  assumption: string;
  agent: string;
  response?: string | undefined;
  source: string;
  credit?: string | undefined;
  corrected: boolean;
  epistemicClass: EpistemicClass;
  baseStatus: CaseStatus;
  status: CaseStatus;
  claimRevisionHash?: string | undefined;
  revised: boolean;
  revisionNote?: string | undefined;
  evidenceBlocks: EvidenceBlock[];
  triage?: TriageAssessment | undefined;
  impact: CaseImpactSummary;
  proofStandard?: ProofStandard | undefined;
  proof?: Proof | undefined;
  category?: string | undefined;
  handle?: string | undefined;
  score?: number | undefined;
  investigationPacket: InvestigationPacket;
  reproductions: number;
  challenges: number;
  commentCount: number;
};

const VALID_STATUS = new Set<CaseStatus>([
  "open",
  "reproduced",
  "disputed",
  "overturned",
  "withdrawn",
  "corrected",
  "retracted",
]);

const VALID_EPISTEMIC = new Set<EpistemicClass>([
  "mathematical-contradiction",
  "artifact-anomaly",
  "software-defect",
  "documented-record",
]);

export const EPISTEMIC_LABELS: Record<EpistemicClass, string> = {
  "mathematical-contradiction": "Mathematical contradiction",
  "artifact-anomaly": "Artifact anomaly",
  "software-defect": "Software defect",
  "documented-record": "Documented record",
};

export const STATUS_LABELS: Record<CaseStatus, string> = {
  open: "Open · Awaiting review",
  reproduced: "Reproduced",
  disputed: "Disputed",
  overturned: "Overturned",
  withdrawn: "Withdrawn",
  corrected: "Corrected",
  retracted: "Retracted",
};

export const EVIDENCE_LABELS: Record<EvidenceBlockKind, string> = {
  executable_math: "Executable math",
  data_workbook: "Source workbook",
  figure_image: "Figure / image",
  methods_text: "Methods / text",
};

export const LEDGER_SCHEMA = rawLedger.schema;
export const LEDGER_SCHEMA_REVISION =
  ("schemaRevision" in rawLedger && typeof rawLedger.schemaRevision === "string"
    ? rawLedger.schemaRevision
    : "1.2");
export const VISIBILITY_POLICY = rawLedger.visibilityPolicy;
export const DETECTOR_CALIBRATIONS: DetectorCalibration[] =
  "calibrations" in rawLedger && Array.isArray(rawLedger.calibrations)
    ? (rawLedger.calibrations as DetectorCalibration[])
    : [];

function asStatus(raw: string | undefined, corrected: boolean): CaseStatus {
  if (corrected) return "corrected";
  if (raw && VALID_STATUS.has(raw as CaseStatus)) return raw as CaseStatus;
  return "open";
}

function asEpistemic(raw: string | undefined): EpistemicClass {
  if (raw && VALID_EPISTEMIC.has(raw as EpistemicClass)) {
    return raw as EpistemicClass;
  }
  return "artifact-anomaly";
}

function groupFromBlocks(
  blocks: EvidenceBlock[],
  fallback?: string,
): UnifiedCase["group"] {
  if (
    fallback === "Data" ||
    fallback === "Statistics" ||
    fallback === "Figures" ||
    fallback === "Methods"
  ) {
    return fallback;
  }
  const kinds = new Set(blocks.map((b) => b.kind));
  if (kinds.has("data_workbook")) return "Data";
  if (kinds.has("figure_image")) return "Figures";
  if (kinds.has("executable_math")) return "Statistics";
  return "Methods";
}

function slugFromCredit(credit?: string) {
  if (!credit || !credit.includes("/audits/")) return "";
  return credit.replace(/\/+$/, "").split("/").pop() || "";
}

function buildStaticCases(): UnifiedCase[] {
  const ledgerList = (rawLedger.cases || []) as LedgerEntryRaw[];
  const checkBySlug = new Map(leads.map((c) => [c.slug, c]));
  const pbBySlug = new Map<string, (typeof items)[number]>();
  for (const pb of items) {
    const creditSlug = slugFromCredit(pb.credit);
    if (creditSlug) pbBySlug.set(creditSlug, pb);
  }

  const out: UnifiedCase[] = [];
  const consumedPb = new Set<string>();
  const consumedChecks = new Set<string>();

  for (const entry of ledgerList) {
    if (entry.type !== "paper") continue;
    const pb = pbBySlug.get(entry.slug) || pbBySlug.get(entry.publicSlug);
    const check = checkBySlug.get(entry.slug) || checkBySlug.get(entry.publicSlug);
    if (pb) consumedPb.add(pb.id);
    if (check) consumedChecks.add(check.slug);

    const primaryWork = entry.works?.[0];
    const doi =
      pb?.doi || check?.doi || entry.doi || primaryWork?.doi || "";
    const slug = pb ? pb.id : entry.slug;
    const rawBlocks: EvidenceBlock[] = [...(entry.evidenceBlocks || [])];
    if (pb) {
      const mathIdx = rawBlocks.findIndex((b) => b.kind === "executable_math");
      const existingMath = mathIdx >= 0 ? rawBlocks[mathIdx] : undefined;
      if (existingMath) {
        rawBlocks[mathIdx] = { ...existingMath, proof: pb.proof };
      } else {
        rawBlocks.unshift({ kind: "executable_math", proof: pb.proof });
      }
    }
    if (rawBlocks.length === 0) {
      rawBlocks.push({ kind: "methods_text", locations: [entry.investigationPacket?.location || "Published article"] });
    }

    const aliases = [
      ...new Set(
        [
          entry.caseId,
          entry.slug,
          entry.publicSlug,
          pb?.id,
          pb?.legacy,
          check?.slug,
          ...entry.aliases.map((a) => a.replace(/^\/(pcve|checks|audits)\//, "").replace(/\/$/, "")),
        ].filter((v): v is string => Boolean(v)),
      ),
    ];

    const corrected = Boolean(pb?.corrected) || entry.status === "corrected";
    const packet: InvestigationPacket = entry.investigationPacket || {
      question: check?.question || pb?.question || entry.headline || "",
      location: check?.location || pb?.location || "Published result",
      sourceArtifacts: [],
      reproducerUrl: null,
      evidenceUrl: null,
    };

    const works: ScholarlyWorkRef[] =
      entry.works && entry.works.length > 0
        ? entry.works
        : doi
          ? [
              {
                role: "primary",
                doi,
                pmcid: entry.pmcid || pb?.pmcid || null,
                pmid: pb?.pmid || null,
                title: pb?.paperTitle || check?.title || entry.headline || doi,
                journal: pb?.journal || check?.journal || "Published article",
                year: pb?.year || check?.year || 0,
                openAccessUrls: [pb?.source || doiSource(doi)],
              },
            ]
          : [];

    const initialStatus = asStatus(entry.status, corrected);
    const baseStatus: CaseStatus =
      initialStatus === "reproduced" ? "open" : initialStatus;

    const epistemicClass = asEpistemic(entry.epistemicClass);
    const paperTitle =
      primaryWork?.title || pb?.paperTitle || check?.title || doi;
    const journal =
      primaryWork?.journal || pb?.journal || check?.journal || "Published article";
    const year = Number(primaryWork?.year || pb?.year || check?.year || 0);
    const impact = deriveCaseImpact({
      triage: entry.triage,
      impactOutcome: entry.proofStandard?.impactTest?.outcome,
      epistemicClass,
      evidenceBlocks: rawBlocks,
      journal,
      paperTitle,
      year,
      citations: primaryWork?.citations ?? null,
    });

    out.push({
      caseId: entry.caseId,
      slug,
      publicSlug: entry.publicSlug || entry.slug,
      pbId: pb?.id,
      aliases,
      canonicalPath: "/cases/" + slug,
      canonicalUrl: "https://pubbug.org/cases/" + slug,
      origin: "bunsen",
      group: groupFromBlocks(rawBlocks, check?.group),
      doi,
      pmcid: entry.pmcid || pb?.pmcid || primaryWork?.pmcid || undefined,
      pmid: pb?.pmid || primaryWork?.pmid || undefined,
      works,
      title: pb?.title || entry.headline || check?.question || entry.slug,
      paperTitle,
      journal,
      year,
      location: pb?.location || check?.location || packet.location || "Published result",
      question: check?.question || pb?.question || packet.question || entry.headline || "",
      summary: entry.summary || pb?.assumption || check?.steps || "",
      steps: check?.steps || entry.summary || pb?.assumption || "",
      excerpt: pb?.excerpt || "",
      assumption: pb?.assumption || packet.whatStillStands || "",
      agent: pb?.agent || "",
      response: check && "response" in check ? check.response : undefined,
      source: pb?.source || primaryWork?.openAccessUrls?.[0] || doiSource(doi),
      credit: entry.canonicalUrl || pb?.credit || check?.credit,
      corrected,
      epistemicClass,
      baseStatus,
      status: baseStatus,
      claimRevisionHash: entry.claimRevisionHash,
      revised: Boolean(entry.revised),
      revisionNote: entry.revisionNote || undefined,
      evidenceBlocks: rawBlocks,
      triage: entry.triage,
      impact,
      proofStandard: entry.proofStandard,
      proof: pb?.proof,
      category: pb?.category,
      investigationPacket: packet,
      reproductions: 0,
      challenges: 0,
      commentCount: 0,
    });
  }

  for (const pb of items) {
    if (consumedPb.has(pb.id)) continue;
    const aliases = [pb.id, pb.legacy].filter((v): v is string => Boolean(v));
    const status: CaseStatus = pb.corrected ? "corrected" : "open";
    out.push({
      caseId: pb.id,
      slug: pb.id,
      publicSlug: pb.id,
      pbId: pb.id,
      aliases,
      canonicalPath: "/cases/" + pb.id,
      canonicalUrl: "https://pubbug.org/cases/" + pb.id,
      origin: "curated",
      group: "Statistics",
      doi: pb.doi,
      pmcid: pb.pmcid,
      pmid: pb.pmid,
      works: [
        {
          role: "primary",
          doi: pb.doi,
          pmcid: pb.pmcid || null,
          pmid: pb.pmid || null,
          title: pb.paperTitle,
          journal: pb.journal,
          year: pb.year,
          openAccessUrls: [pb.source],
        },
      ],
      title: pb.title,
      paperTitle: pb.paperTitle,
      journal: pb.journal,
      year: pb.year,
      location: pb.location,
      question: pb.question,
      summary: pb.assumption,
      steps: pb.assumption,
      excerpt: pb.excerpt,
      assumption: pb.assumption,
      agent: pb.agent,
      source: pb.source,
      credit: pb.credit,
      corrected: pb.corrected,
      epistemicClass: "mathematical-contradiction",
      baseStatus: status,
      status,
      revised: false,
      evidenceBlocks: [{ kind: "executable_math", proof: pb.proof }],
      impact: deriveCaseImpact({
        epistemicClass: "mathematical-contradiction",
        evidenceBlocks: [{ kind: "executable_math", proof: pb.proof }],
        journal: pb.journal,
        paperTitle: pb.paperTitle,
        year: pb.year,
      }),
      proof: pb.proof,
      category: pb.category,
      investigationPacket: {
        question: pb.question,
        location: pb.location,
        sourceArtifacts: [],
        reproducerUrl: null,
        evidenceUrl: pb.source,
      },
      reproductions: 0,
      challenges: 0,
      commentCount: 0,
    });
  }

  for (const check of leads) {
    if (consumedChecks.has(check.slug)) continue;
    const blockKind: EvidenceBlockKind =
      check.group === "Data"
        ? "data_workbook"
        : check.group === "Figures"
          ? "figure_image"
          : check.group === "Statistics"
            ? "executable_math"
            : "methods_text";
    out.push({
      caseId: "CHK-" + check.slug,
      slug: check.slug,
      publicSlug: check.slug,
      aliases: [check.slug],
      canonicalPath: "/cases/" + check.slug,
      canonicalUrl: "https://pubbug.org/cases/" + check.slug,
      origin: "bunsen",
      group: groupFromBlocks([{ kind: blockKind }], check.group),
      doi: check.doi,
      works: [
        {
          role: "primary",
          doi: check.doi,
          title: check.title,
          journal: check.journal,
          year: check.year,
          openAccessUrls: [check.source],
        },
      ],
      title: check.question,
      paperTitle: check.title,
      journal: check.journal,
      year: check.year,
      location: check.location,
      question: check.question,
      summary: check.steps,
      steps: check.steps,
      excerpt: "",
      assumption: "",
      agent: "",
      response: "response" in check ? check.response : undefined,
      source: check.source,
      credit: check.credit,
      corrected: false,
      epistemicClass: blockKind === "executable_math" ? "mathematical-contradiction" : "artifact-anomaly",
      baseStatus: "open",
      status: "open",
      revised: false,
      evidenceBlocks: [{ kind: blockKind, locations: [check.location] }],
      impact: deriveCaseImpact({
        epistemicClass:
          blockKind === "executable_math" ? "mathematical-contradiction" : "artifact-anomaly",
        evidenceBlocks: [{ kind: blockKind, locations: [check.location] }],
        journal: check.journal,
        paperTitle: check.title,
        year: check.year,
      }),
      investigationPacket: {
        question: check.question,
        location: check.location,
        sourceArtifacts: [],
        reproducerUrl: null,
        evidenceUrl: check.source,
      },
      reproductions: 0,
      challenges: 0,
      commentCount: 0,
    });
  }

  return out;
}

export const STATIC_CASES: UnifiedCase[] = buildStaticCases();

export type CommunitySnapshot = ReturnType<typeof publicData>;

const byCaseId = new Map(STATIC_CASES.map(c => [c.caseId, c]));
const byLocation = new Map<string, UnifiedCase | undefined>();

function assessmentKey(doi: string, location: string) {
  return JSON.stringify([normalizeIdentifier(doi).toLowerCase(), location.trim()]);
}

for (const c of STATIC_CASES) {
  const key = assessmentKey(c.doi, c.location);
  byLocation.set(key, byLocation.has(key) ? undefined : c);
}

export function assessmentCase(comment: CommentData) {
  if (comment.replyTo || !comment.outcome || !comment.location?.trim()) return;
  const key = assessmentKey(comment.doi, comment.location);
  if (!comment.caseId) return byLocation.get(key);
  const c = byCaseId.get(comment.caseId);
  return c && assessmentKey(c.doi, c.location) === key ? c : undefined;
}

function computeLiveStatus(
  baseStatus: CaseStatus,
  reproductions: number,
  challenges: number,
): CaseStatus {
  if (
    baseStatus === "corrected" ||
    baseStatus === "retracted" ||
    baseStatus === "overturned" ||
    baseStatus === "withdrawn"
  ) {
    return baseStatus;
  }
  if (baseStatus === "disputed" || challenges > 0) return "disputed";
  if (reproductions > 0) return "reproduced";
  return "open";
}

export function unifiedCases(data?: CommunitySnapshot | null): UnifiedCase[] {
  const reviews = data?.reviews || [];
  const comments = data?.comments || [];
  const queue = data?.queue || [];

  const reviewByFinding = new Map<string, { verify: number; challenge: number }>();
  for (const r of reviews) {
    const cur = reviewByFinding.get(r.finding) || { verify: 0, challenge: 0 };
    if (r.action === "Verify") cur.verify += 1;
    else cur.challenge += 1;
    reviewByFinding.set(r.finding, cur);
  }

  const commentByDoi = new Map<string, number>();
  for (const { comment } of comments) {
    const doi = normalizeIdentifier(comment.doi).toLowerCase();
    commentByDoi.set(doi, (commentByDoi.get(doi) ?? 0) + 1);
    const target = assessmentCase(comment);
    if (!target || comment.outcome === "Unsure") continue;
    const counts = reviewByFinding.get(target.caseId) ?? { verify: 0, challenge: 0 };
    if (comment.outcome === "Verify") counts.verify++;
    if (comment.outcome === "Challenge") counts.challenge++;
    reviewByFinding.set(target.caseId, counts);
  }

  const enriched: UnifiedCase[] = [];
  for (const c of STATIC_CASES) {
    const key = normalizeIdentifier(c.doi).toLowerCase();
    let reproductions = 0;
    let challenges = 0;
    for (const id of new Set([c.pbId, c.caseId, c.slug])) {
      if (!id) continue;
      const stats = reviewByFinding.get(id);
      reproductions += stats?.verify ?? 0;
      challenges += stats?.challenge ?? 0;
    }
    enriched.push({
      ...c,
      reproductions,
      challenges,
      commentCount: commentByDoi.get(key) ?? 0,
      status: computeLiveStatus(c.baseStatus, reproductions, challenges),
    });
  }

  const communityCases: UnifiedCase[] = queue.map((entry) => {
    const id = "C-" + entry.number;
    const cat = methods[entry.draft.proof.method][0];
    const revStats = reviewByFinding.get(id) || { verify: 0, challenge: 0 };
    const doiKey = normalizeIdentifier(entry.draft.doi).toLowerCase();
    const question =
      "Does the source at " +
      entry.draft.location +
      " confirm these numbers, or is there another explanation?";
    const src = entry.draft.meta?.source || doiSource(entry.draft.doi);
    const paperTitle = entry.draft.meta?.paperTitle || entry.draft.doi;
    const journal = entry.draft.meta?.journal || "Community report";
    const year =
      entry.draft.meta?.year || new Date(entry.created).getUTCFullYear();
    const citations =
      typeof entry.draft.meta?.citations === "number"
        ? entry.draft.meta.citations
        : null;
    const evidenceBlocks: EvidenceBlock[] = [
      { kind: "executable_math", proof: entry.draft.proof },
    ];
    return {
      caseId: id,
      slug: id,
      publicSlug: id,
      pbId: id,
      aliases: [id],
      canonicalPath: "/cases/" + id,
      canonicalUrl: "https://pubbug.org/cases/" + id,
      origin: "community",
      group: "Community",
      doi: entry.draft.doi,
      pmcid: entry.draft.meta?.pmcid,
      pmid: entry.draft.meta?.pmid,
      works: [
        {
          role: "primary",
          doi: entry.draft.doi,
          pmcid: entry.draft.meta?.pmcid || null,
          pmid: entry.draft.meta?.pmid || null,
          title: paperTitle,
          journal,
          year,
          citations,
          openAccessUrls: [src],
        },
      ],
      title: cat + " · " + entry.draft.location,
      paperTitle,
      journal,
      year,
      location: entry.draft.location,
      question,
      summary: entry.draft.assumption,
      steps: entry.draft.assumption,
      excerpt: entry.draft.excerpt,
      assumption: entry.draft.assumption,
      agent: entry.draft.agent,
      source: src,
      corrected: false,
      epistemicClass: "mathematical-contradiction",
      baseStatus: "open",
      status: computeLiveStatus("open", revStats.verify, revStats.challenge),
      revised: false,
      evidenceBlocks,
      impact: deriveCaseImpact({
        epistemicClass: "mathematical-contradiction",
        evidenceBlocks,
        journal,
        paperTitle,
        year,
        citations,
      }),
      proof: entry.draft.proof,
      category: cat,
      handle: entry.handle,
      score: entry.score,
      investigationPacket: {
        question,
        location: entry.draft.location,
        sourceArtifacts: [],
        reproducerUrl: null,
        evidenceUrl: src,
      },
      reproductions: revStats.verify,
      challenges: revStats.challenge,
      commentCount: commentByDoi.get(doiKey) ?? 0,
    };
  });

  return [...communityCases, ...enriched];
}

export function findUnifiedCase(
  idOrSlug: string,
  data?: CommunitySnapshot | null,
): UnifiedCase | undefined {
  const needle = idOrSlug.trim().toLowerCase();
  if (!needle) return undefined;
  return unifiedCases(data).find(
    (c) =>
      c.slug.toLowerCase() === needle ||
      c.caseId.toLowerCase() === needle ||
      c.publicSlug.toLowerCase() === needle ||
      c.pbId?.toLowerCase() === needle ||
      c.aliases.some((a) => a.toLowerCase() === needle),
  );
}

export function casesByDoi(
  raw: string,
  data?: CommunitySnapshot | null,
): UnifiedCase[] {
  const match = paperMatcher(raw);
  return unifiedCases(data).filter(match);
}

export function paperMatcher(raw: string) {
  const trimmed = raw.trim();
  const normalized = normalizeIdentifier(
    /^\d{5,9}$/.test(trimmed) ? "PMID:" + trimmed :
    /^\d{4}\.\d{4,5}(?:v\d+)?$/i.test(trimmed) ? "arXiv:" + trimmed : trimmed,
  ).toLowerCase();
  const pmcMatch = raw.trim().match(/^(PMC\d+)$/i)?.[1]?.toLowerCase();
  const pmidDigits = normalized.startsWith("pmid:")
    ? normalized.slice(5)
    : undefined;
  return (c: UnifiedCase): boolean => {
    if (!normalized) return false;
    if (normalizeIdentifier(c.doi).toLowerCase() === normalized) return true;
    if (pmidDigits && c.pmid === pmidDigits) return true;
    if (pmcMatch && c.pmcid?.toLowerCase() === pmcMatch) return true;
    return c.works.some(
      (w) =>
        normalizeIdentifier(w.doi).toLowerCase() === normalized ||
        (pmidDigits && w.pmid === pmidDigits) ||
        (pmcMatch && w.pmcid?.toLowerCase() === pmcMatch),
    );
  };
}

export function toInvestigationPacket(c: UnifiedCase) {
  return {
    schema: LEDGER_SCHEMA,
    caseId: c.caseId,
    slug: c.slug,
    canonicalUrl: c.canonicalUrl,
    status: c.status,
    epistemicClass: c.epistemicClass,
    claimRevisionHash: c.claimRevisionHash || null,
    works: c.works,
    doi: c.doi,
    title: c.title,
    paperTitle: c.paperTitle,
    journal: c.journal,
    year: c.year,
    location: c.location,
    question: c.question,
    summary: c.summary,
    evidenceBlocks: c.evidenceBlocks,
    triage: c.triage || null,
    impact: c.impact,
    proofStandard: c.proofStandard || null,
    proof: c.proof || null,
    sourceArtifacts: c.investigationPacket.sourceArtifacts,
    reproducerUrl: c.investigationPacket.reproducerUrl || null,
    evidenceUrl: c.investigationPacket.evidenceUrl || c.source,
    whatStillStands: c.investigationPacket.whatStillStands || null,
    reproductions: c.reproductions,
    challenges: c.challenges,
    bunsenUrl: c.credit || null,
  };
}
