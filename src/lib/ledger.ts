import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readFallbackDataText, readHeadFromDataFile } from "./data-file";
import { applyDecisions } from "./domain/decisions";
import { scopeOfFinding } from "./domain/scope";
import { getProcessSingleton, getProcessSlot, getProcessWeakMap } from "./process-cache";
import { caseParticipation, communityScope, createScopeMatcher } from "./review-scope";
import { matchPaperCases } from "./domain/paper-id";
import { resolveModelFamily, type ModelFamily } from "./domain/recompute";
import type answersData from "../../data/editorial-answers.json";
import type rawLedgerData from "../../data/ledger.json";
import {
  classifyCaseFindingTypes,
  type FindingTypeId,
} from "./domain/finding-types";
import { leads } from "./leads";
import { source as doiSource, type publicData } from "./community";
import {
  deriveCaseImpact,
  type CaseImpactSummary,
  type ImpactTier,
} from "./impact";
import {
  EPISTEMIC_LABELS,
  EVIDENCE_LABELS,
  STATUS_LABELS,
  type CaseStatus,
  type EpistemicClass,
  type EvidenceBlockKind,
} from "./ledger-labels";
import { methods, type Proof } from "./proof";
import { items, reviewQueue } from "./registry";

export {
  EPISTEMIC_LABELS,
  EVIDENCE_LABELS,
  STATUS_LABELS,
  type CaseStatus,
  type EpistemicClass,
  type EvidenceBlockKind,
  type FindingTypeId,
};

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

type Correspondence = { status: string; office: string | null; eventCount: number; lastEventDate: string | null };
type Publication = { discoveredAt: string | null; archive: string; sha256: string };
type JournalEvent = { kind:string; detail:string; revision:string; date:string };
type LedgerEntryRaw = {
  journalEvents?: JournalEvent[];
  dialogue?: Correspondence;
  postCorrections?: string[];
  publication?: Publication;
  history?: string[];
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
  editorialUpdate?: { date: string; clarification: string } | undefined;
  revisionNote?: string | null;
  evidenceBlocks?: EvidenceBlock[];
  triage?: TriageAssessment;
  proofStandard?: ProofStandard;
  investigationPacket?: Omit<InvestigationPacket, "sourceArtifacts"> & {
    sourceArtifacts?: (SourceArtifact | string | null)[] | null;
  };
};

export type UnifiedCase = {
  answer?: (typeof answersData)[number] | undefined;
  caseId: string;
  slug: string;
  publicSlug: string;
  pbId?: string | undefined;
  aliases: string[];
  canonicalPath: string;
  canonicalUrl: string;
  correspondence?: Correspondence | undefined;
  publicUpdates?: string[] | undefined;
  publication?: Publication | undefined;
  history?: string[] | undefined;
  journalEvents?: JournalEvent[] | undefined;
  publishedAt?: string | undefined;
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
  modelFamily?: ModelFamily | undefined;
  response?: string | undefined;
  source: string;
  credit?: string | undefined;
  corrected: boolean;
  epistemicClass: EpistemicClass;
  auditKind?: string | undefined;
  findingTypes: FindingTypeId[];
  sourceStatus?: CaseStatus;
  impactWithdrawn?: boolean;
  baseStatus: CaseStatus;
  status: CaseStatus;
  claimRevisionHash?: string | undefined;
  revised: boolean;
  editorialUpdate?: { date: string; clarification: string } | undefined;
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

type RawLedger = typeof rawLedgerData;
type EditorialAnswer = (typeof answersData)[number];
type LedgerHeader = {
  schema: string;
  schemaRevision: string;
  visibilityPolicy: RawLedger["visibilityPolicy"];
};

function getRawLedger(): RawLedger {
  return getProcessSingleton("ledger:rawLedger", () => {
    let raw: string;
    try {
      raw = readFileSync(join(process.cwd(), "data", "ledger.json"), "utf8");
    } catch (error) {
      raw = readFallbackDataText("ledger.json", error);
    }
    return JSON.parse(raw) as RawLedger;
  });
}

function getAnswers(): EditorialAnswer[] {
  return getProcessSingleton("ledger:answers", () => {
    let raw: string;
    try {
      raw = readFileSync(join(process.cwd(), "data", "editorial-answers.json"), "utf8");
    } catch (error) {
      raw = readFallbackDataText("editorial-answers.json", error);
    }
    return JSON.parse(raw) as EditorialAnswer[];
  });
}

function getReadingFields(): Record<string, { field?: string }> {
  return getProcessSingleton("ledger:readingFields", () => {
    let raw: string;
    try {
      raw = readFileSync(join(process.cwd(), "data", "reading-prompts.json"), "utf8");
    } catch (error) {
      raw = readFallbackDataText("reading-prompts.json", error);
    }
    return JSON.parse(raw) as Record<string, { field?: string }>;
  });
}

function readLedgerHeader(): LedgerHeader {
  const head = readHeadFromDataFile(
    join(process.cwd(), "data", "ledger.json"),
    "ledger.json",
    1024,
  );
  if (head) {
    const schemaMatch = /"schema"\s*:\s*"([^"]+)"/.exec(head);
    const revMatch = /"schemaRevision"\s*:\s*"([^"]+)"/.exec(head);
    const policyMatch = /"visibilityPolicy"\s*:\s*(\{[^{}]*\})/.exec(head);
    if (schemaMatch?.[1] && policyMatch?.[1]) {
      return {
        schema: schemaMatch[1],
        schemaRevision: revMatch?.[1] ?? "1.2",
        visibilityPolicy: JSON.parse(policyMatch[1]) as RawLedger["visibilityPolicy"],
      };
    }
  }
  const full = getRawLedger();
  return {
    schema: full.schema,
    schemaRevision:
      "schemaRevision" in full && typeof full.schemaRevision === "string"
        ? full.schemaRevision
        : "1.2",
    visibilityPolicy: full.visibilityPolicy,
  };
}

function lazyArrayProxy<T>(load: () => T[]): T[] {
  const target: T[] = [];
  let loaded = false;
  function ensure() {
    if (!loaded) {
      loaded = true;
      target.push(...load());
    }
    return target;
  }
  return new Proxy(target, {
    get(_target, prop) {
      const arr = ensure();
      const val: unknown = Reflect.get(arr, prop, arr);
      return typeof val === "function" ? val.bind(arr) : val;
    },
    has(_target, prop) {
      return Reflect.has(ensure(), prop);
    },
    ownKeys() {
      return Reflect.ownKeys(ensure());
    },
    getOwnPropertyDescriptor(_target, prop) {
      return Reflect.getOwnPropertyDescriptor(ensure(), prop);
    },
  });
}

const ledgerHeader = readLedgerHeader();
export const LEDGER_SCHEMA = ledgerHeader.schema;
export const LEDGER_SCHEMA_REVISION = ledgerHeader.schemaRevision;
export const VISIBILITY_POLICY = ledgerHeader.visibilityPolicy;
export const DETECTOR_CALIBRATIONS: DetectorCalibration[] = lazyArrayProxy(() => {
  const full = getRawLedger();
  return "calibrations" in full && Array.isArray(full.calibrations)
    ? (full.calibrations as DetectorCalibration[])
    : [];
});

function asStatus(raw: string | undefined, corrected: boolean): CaseStatus {
  if (raw === "retracted" || raw === "withdrawn" || raw === "overturned") return raw;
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

function sourceArtifacts(packet: LedgerEntryRaw["investigationPacket"]): SourceArtifact[] {
  if (!Array.isArray(packet?.sourceArtifacts)) return [];
  return packet.sourceArtifacts.flatMap((source): SourceArtifact[] => {
    if (!source) return [];
    if (typeof source !== "string") return [source];
    if (!/^https?:\/\//i.test(source) || !URL.canParse(source)) return [];
    return [{ name: null, url: source, sha256: null }];
  });
}

function readingFieldFor(caseId: string, slug: string): string | undefined {
  const readingFields = getReadingFields();
  return readingFields[caseId]?.field || readingFields[slug]?.field;
}

function buildStaticCases(): UnifiedCase[] {
  const rawLedger = getRawLedger();
  const answers = getAnswers();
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
    if (entry.type !== "paper" && entry.type !== "software") continue;
    const pb = pbBySlug.get(entry.slug) || pbBySlug.get(entry.publicSlug);
    const check = checkBySlug.get(entry.slug) || checkBySlug.get(entry.publicSlug);
    if (pb) consumedPb.add(pb.id);
    if (check) consumedChecks.add(check.slug);

    const primaryWork = entry.works?.[0];
    const doi =
      pb?.doi || check?.doi || entry.doi || primaryWork?.doi || "";
    const answer = answers.find(a => a.caseId === entry.caseId && a.revision === entry.claimRevisionHash && a.doi === doi);
    const pbId = pb?.id || entry.aliases.find(a => /^\/pcve\/PB-\d+$/.test(a))?.slice(6);
    const slug = pbId || entry.slug;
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
    const original = entry.investigationPacket || {
      question: check?.question || pb?.question || entry.headline || "",
      location: check?.location || pb?.location || "Published result",
      reproducerUrl: null,
      evidenceUrl: null,
    };

    const artifacts = sourceArtifacts(entry.investigationPacket);
    const packet: InvestigationPacket = {
      ...original,
      question: answer ? answer.next : original.question,
      sourceArtifacts: answer ? [answer.source, ...artifacts] : artifacts,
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

    const epistemicClass = answer ? "documented-record" : asEpistemic(entry.epistemicClass);
    const paperTitle =
      primaryWork?.title || pb?.paperTitle || check?.title || doi;
    const journal =
      primaryWork?.journal || pb?.journal || check?.journal || "Published article";
    const year = Number(primaryWork?.year || pb?.year || check?.year || 0);
    const triage = answer && entry.triage ? { ...entry.triage, impactOutcome: "untestable-without-raw-data" as const, impactNote: answer.next } : entry.triage;
    const proofStandard = answer && entry.proofStandard ? {
      ...entry.proofStandard,
      impactTest: {...entry.proofStandard.impactTest, outcome:"untestable-without-raw-data" as const, counterfactualSummary: answer.next},
    } : entry.proofStandard;
    const impact = deriveCaseImpact({
      triage,
      impactOutcome: proofStandard?.impactTest?.outcome,
      epistemicClass,
      evidenceBlocks: rawBlocks,
      journal,
      paperTitle,
      year,
      citations: primaryWork?.citations ?? null,
    });

    const title = pb?.title || entry.headline || check?.question || entry.slug;
    const summary = entry.summary || pb?.assumption || check?.steps || "";
    const location = pb?.location || check?.location || packet.location || "Published result";
    const question = answer?.next || check?.question || pb?.question || packet.question || entry.headline || "";
    const findingTypes = classifyCaseFindingTypes({
      slug,
      title,
      summary,
      location,
      question,
      epistemicClass,
      auditKind: entry.auditKind,
      detectorId: proofStandard?.calibration?.detectorId,
      readingField: readingFieldFor(entry.caseId, slug),
      evidenceBlocks: rawBlocks,
      hasProof: Boolean(pb?.proof),
    });

    out.push({
      caseId: entry.caseId,
      slug,
      publicSlug: entry.publicSlug || entry.slug,
      pbId,
      answer,
      aliases,
      canonicalPath: "/cases/" + slug,
      canonicalUrl: "https://pubbug.org/cases/" + slug,
      origin: "bunsen",
      correspondence: entry.dialogue,
      publicUpdates: entry.postCorrections,
      publication: entry.publication,
      history: entry.history,
      journalEvents: entry.journalEvents,
      publishedAt: entry.publishedAt,
      group: groupFromBlocks(rawBlocks, check?.group),
      doi,
      pmcid: entry.pmcid || pb?.pmcid || primaryWork?.pmcid || undefined,
      pmid: pb?.pmid || primaryWork?.pmid || undefined,
      works,
      title,
      paperTitle,
      journal,
      year,
      location,
      question,
      summary,
      steps: check?.steps || entry.summary || pb?.assumption || "",
      excerpt: pb?.excerpt || "",
      assumption: answer?.answer || pb?.assumption || packet.whatStillStands || "",
      agent: pb?.agent || "",
      response: check && "response" in check ? check.response : undefined,
      source: pb?.source || primaryWork?.openAccessUrls?.[0] || doiSource(doi),
      credit: entry.canonicalUrl || pb?.credit || check?.credit,
      corrected,
      epistemicClass,
      auditKind: entry.auditKind,
      findingTypes,
      baseStatus,
      status: baseStatus,
      claimRevisionHash: entry.claimRevisionHash,
      revised: Boolean(entry.revised),
      editorialUpdate: entry.editorialUpdate,
      revisionNote: entry.revisionNote || undefined,
      evidenceBlocks: rawBlocks,
      triage,
      impact,
      proofStandard,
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
      findingTypes: classifyCaseFindingTypes({
        slug: pb.id,
        title: pb.title,
        summary: pb.assumption,
        location: pb.location,
        question: pb.question,
        epistemicClass: "mathematical-contradiction",
        readingField: readingFieldFor(pb.id, pb.id),
        evidenceBlocks: [{ kind: "executable_math" }],
        hasProof: true,
      }),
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
      findingTypes: classifyCaseFindingTypes({
        slug: check.slug,
        title: check.question,
        summary: check.steps,
        location: check.location,
        question: check.question,
        epistemicClass: blockKind === "executable_math" ? "mathematical-contradiction" : "artifact-anomaly",
        evidenceBlocks: [{ kind: blockKind }],
      }),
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

export const STATIC_CASES: UnifiedCase[] = lazyArrayProxy(() =>
  getProcessSingleton("ledger:staticCases", () =>
    buildStaticCases().map((c) => applyDecisions(c)),
  ),
);

export type CommunitySnapshot = ReturnType<typeof publicData>;

const reviewQueueCache = getProcessWeakMap<CommunitySnapshot, ReturnType<typeof reviewQueue>>(
  "ledger:reviewQueueCache",
);
const staticReviewQueueSlot = getProcessSlot<ReturnType<typeof reviewQueue>>(
  "ledger:staticReviewQueue",
);

export function currentReviewQueue(data?: CommunitySnapshot | null) {
  if (!data) {
    if (staticReviewQueueSlot.value) return staticReviewQueueSlot.value;
  } else {
    const cached = reviewQueueCache.get(data);
    if (cached) return cached;
  }
  const queue = data?.queue ?? [];
  const targets = [
    ...STATIC_CASES.filter(c => c.pbId),
    ...queue.map(communityScope),
  ];
  const matcher = createScopeMatcher(targets);
  const reviews = (data?.reviews ?? []).flatMap(entry => {
    const target = matcher.find(entry);
    return target?.pbId ? [{ finding: target.pbId }] : [];
  });
  const built = reviewQueue(reviews, queue);
  if (!data) staticReviewQueueSlot.value = built;
  else reviewQueueCache.set(data, built);
  return built;
}

export function caseDecision(status: CaseStatus) {
  switch (status) {
    case "corrected":
    case "retracted":
    case "overturned":
    case "withdrawn":
      return status;
    case "open":
    case "disputed":
    case "reproduced":
      return "outstanding";
  }
}

export function resolutionCounts(cases: UnifiedCase[]) {
  const counts = { outstanding:0, corrected:0, retracted:0, withdrawn:0, overturned:0 };
  for (const c of cases) counts[caseDecision(c.baseStatus)]++;
  return counts;
}

function computeLiveStatus(
  baseStatus: CaseStatus,
  reproductions: number,
  challenges: number,
): CaseStatus {
  if (caseDecision(baseStatus) !== "outstanding") return baseStatus;
  if (baseStatus === "disputed" || challenges > 0) return "disputed";
  if (reproductions > 0) return "reproduced";
  return "open";
}

const unifiedCasesCache = getProcessWeakMap<CommunitySnapshot, UnifiedCase[]>(
  "ledger:unifiedCasesCache",
);
const staticUnifiedCasesSlot = getProcessSlot<UnifiedCase[]>("ledger:staticUnifiedCases");

export function unifiedCases(data?: CommunitySnapshot | null): UnifiedCase[] {
  if (!data) {
    if (staticUnifiedCasesSlot.value) return staticUnifiedCasesSlot.value;
  } else {
    const cached = unifiedCasesCache.get(data);
    if (cached) return cached;
  }
  const queue = data?.queue || [];
  const communityCases: UnifiedCase[] = queue.map((entry) => {
    const id = "C-" + entry.number;
    const cat = methods[entry.draft.proof.method][0];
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
    const resolvedFamily = resolveModelFamily(
      entry.draft.agent || "",
      entry.agentMeta?.modelFamily,
    );
    return {
      caseId: id,
      slug: id,
      publicSlug: id,
      pbId: id,
      aliases: [id],
      canonicalPath: "/cases/" + id,
      canonicalUrl: "https://pubbug.org/cases/" + id,
      origin: "community",
      publishedAt: new Date(entry.publishedAt ?? entry.created).toISOString(),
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
      modelFamily: resolvedFamily !== "unknown" ? resolvedFamily : undefined,
      source: src,
      corrected: false,
      epistemicClass: "mathematical-contradiction",
      findingTypes: classifyCaseFindingTypes({
        slug: id,
        title: cat + " · " + entry.draft.location,
        summary: entry.draft.assumption,
        location: entry.draft.location,
        question,
        epistemicClass: "mathematical-contradiction",
        evidenceBlocks,
        hasProof: true,
      }),
      baseStatus: "open",
      status: "open",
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
      handle: entry.anonymous ? "" : entry.handle,
      score: entry.score,
      investigationPacket: {
        question,
        location: entry.draft.location,
        sourceArtifacts: [],
        reproducerUrl: null,
        evidenceUrl: src,
      },
      reproductions: 0,
      challenges: 0,
      commentCount: 0,
    };
  });

  const enriched: UnifiedCase[] = [];
  for (const c of [...communityCases.map(item=>applyDecisions(item)), ...STATIC_CASES]) {
    const { assessments, comments } = caseParticipation(c, data);
    const challenges = assessments.filter(a => a.outcome === "Challenge").length;
    const reproductions = assessments.length - challenges;
    enriched.push({
      ...c,
      challenges,
      reproductions,
      commentCount: comments.length,
      status: computeLiveStatus(c.baseStatus, reproductions, challenges),
    });
  }
  if (!data) staticUnifiedCasesSlot.value = enriched;
  else unifiedCasesCache.set(data, enriched);
  return enriched;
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
  return matchPaperCases(unifiedCases(data), raw);
}

export { paperMatcher } from "./domain/paper-id";

export function toInvestigationPacket(c: UnifiedCase) {
  return {
    schema: LEDGER_SCHEMA,
    scope: scopeOfFinding(c),
    caseId: c.caseId,
    slug: c.slug,
    canonicalUrl: c.canonicalUrl,
    editorialAnswer: c.answer ?? null,
    status: c.status,
    resolution: caseDecision(c.baseStatus),
    epistemicClass: c.epistemicClass,
    findingTypes: c.findingTypes,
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
