import { externalReports } from "../external-reports";
import {
  compareImpact,
  matchesImpactFilter,
  type CaseImpactSummary,
  type ImpactFilter,
} from "../impact";
import {
  DETECTOR_CALIBRATIONS,
  LEDGER_SCHEMA,
  LEDGER_SCHEMA_REVISION,
  VISIBILITY_POLICY,
  type CaseStatus,
  type DetectorCalibration,
  type EpistemicClass,
  type PriorityTier,
  type ProofStandard,
  type StructuralSeverity,
  type TriageAssessment,
  type UnifiedCase,
} from "../ledger";
import { normalizeIdentifier } from "../proof";

export const CLEARINGHOUSE_SCHEMA = "pubbug.clearinghouse.v1" as const;
export const MAX_BATCH_DOIS = 500;
export const ABSENCE_IS_NOT_CLEAN_NOTE =
  "No PubBug or Bunsen record exists for this DOI. Absence of a record is not a clean bill of health.";

const PRIORITY_RANK: Record<PriorityTier, number> = {
  P0: 0,
  P1: 1,
  P2: 2,
  P3: 3,
};

const CALIBRATION_BY_ID = new Map<string, DetectorCalibration>(
  DETECTOR_CALIBRATIONS.map((c) => [c.detectorId, c]),
);

function fallbackTriage(c: UnifiedCase): TriageAssessment {
  const structuralSeverity: StructuralSeverity = "panel-or-table-integrity";
  const citations = c.works[0]?.citations ?? null;
  const isClinical = /(clinical|trial|medical|medicine|nejm|lancet|jama|bmj|guideline)/i.test(
    `${c.journal} ${c.paperTitle}`,
  );
  const domainRisk = isClinical ? "clinical-guideline" : "other";
  const priorityTier: PriorityTier = "P2";
  return {
    structuralSeverity,
    downstreamImpact: {
      domainRisk,
      guidelineOrTrialRefs: 0,
      metaAnalysisCitations: 0,
      totalCitations: citations,
      citationsPerYear: null,
    },
    priorityTier,
    xEligible: false,
    rationale: `${structuralSeverity} in ${domainRisk} -> ${priorityTier}`,
  };
}

function fallbackProofStandard(c: UnifiedCase): ProofStandard {
  const hasMathProof = Boolean(c.proof || c.investigationPacket.reproducerUrl);
  const detectorId =
    c.epistemicClass === "mathematical-contradiction"
      ? "table_math_contradiction"
      : c.evidenceBlocks.some((b) => b.kind === "figure_image")
        ? "figure_panel_overlap"
        : c.evidenceBlocks.some((b) => b.kind === "data_workbook")
          ? "supp_xlsx_affine_clone"
          : "clinical_methods_conflict";
  const cal = CALIBRATION_BY_ID.get(detectorId);
  const openScriptPresent = hasMathProof;
  const coordinatesPresent = Boolean(c.location && c.location.trim().length > 0);
  const calibrationPresent = Boolean(cal);
  const impactPresent = false;
  const clusterPresent = false;
  const missing: string[] = [];
  if (!openScriptPresent) missing.push("openScript");
  if (!coordinatesPresent) missing.push("coordinates");
  if (!calibrationPresent) missing.push("calibration");
  if (!impactPresent) missing.push("impactTest");
  if (!clusterPresent) missing.push("clusterCheck");

  return {
    openScript: {
      present: openScriptPresent,
      url: c.investigationPacket.reproducerUrl || null,
      runtime: c.proof ? "pubbug-proof-ts" : "python3-stdlib",
      reproducibleOffline: openScriptPresent,
    },
    coordinates: {
      present: coordinatesPresent,
      items: coordinatesPresent
        ? [
            {
              artifactName: c.investigationPacket.sourceArtifacts[0]?.name || null,
              artifactSha256: c.investigationPacket.sourceArtifacts[0]?.sha256 || null,
              artifactType: c.evidenceBlocks[0]?.kind === "data_workbook" ? "xlsx" : "jats-xml",
              location: c.location,
              sheet: null,
              cellRange: null,
              tableRef: null,
              figurePanel: null,
            },
          ]
        : [],
    },
    calibration: {
      present: calibrationPresent,
      detectorId,
      detectorVersion: cal?.version || null,
      benchmarkCorpusId: cal?.benchmarkCorpusId || "uncalibrated",
      benchmarkRef: cal?.benchmarkRef || null,
      negativeControlsTested: cal?.negativeControlsTested ?? 0,
      empiricalFpr: cal?.empiricalFpr ?? null,
      fprUpper95Ci: cal?.fprUpper95Ci ?? null,
      status: cal?.status || "uncalibrated",
    },
    impactTest: {
      present: impactPresent,
      outcome: c.impact.impactOutcome,
      counterfactualSummary: c.investigationPacket.whatStillStands || c.assumption || null,
      whatStillStands: c.investigationPacket.whatStillStands || null,
      scriptTested: false,
    },
    clusterCheck: {
      present: false,
      scope: "not-yet-screened",
      linkedCaseIds: [],
    },
    completeness: {
      score: 5 - missing.length,
      total: 5,
      complete: missing.length === 0,
      missing,
    },
  };
}

export type JournalActionHint =
  | "retracted"
  | "corrected"
  | "expression-of-concern-review"
  | "source-data-request"
  | "erratum-candidate"
  | "disputed-under-review";

export type ClearinghouseRecord = {
  schema: typeof CLEARINGHOUSE_SCHEMA;
  caseId: string;
  slug: string;
  canonicalUrl: string;
  bunsenUrl: string | null;
  correspondence: UnifiedCase["correspondence"] | null;
  publicUpdates: string[];
  editorialUpdate: { date: string; clarification: string } | null;
  revisionNote: string | null;
  publication: UnifiedCase["publication"] | null;
  publishedAt: string | null;
  history: string[];
  journalAction: "corrected" | "retracted" | null;
  packetUrl: string;
  origin: UnifiedCase["origin"];
  doi: string;
  works: UnifiedCase["works"];
  journal: string;
  year: number;
  title: string;
  paperTitle: string;
  status: CaseStatus;
  epistemicClass: EpistemicClass;
  claimRevisionHash: string | null;
  triage: TriageAssessment;
  impact: CaseImpactSummary;
  proofStandard: ProofStandard;
  evidenceBlocks: UnifiedCase["evidenceBlocks"];
  journalActionHint: JournalActionHint;
  dialogue: {
    reproductions: number;
    challenges: number;
    comments: number;
    rightOfReplyUrl: string;
  };
};

export function journalActionHintFor(c: UnifiedCase, triage: TriageAssessment): JournalActionHint {
  if ((c.sourceStatus ?? c.status) === "retracted") return "retracted";
  if ((c.sourceStatus ?? c.status) === "corrected") return "corrected";
  if (c.status === "disputed") return "disputed-under-review";
  if (triage.priorityTier === "P0" || triage.structuralSeverity === "synthetic-artifact") {
    return "expression-of-concern-review";
  }
  if (c.epistemicClass === "artifact-anomaly") return "source-data-request";
  return "erratum-candidate";
}

export function toClearinghouseRecord(c: UnifiedCase): ClearinghouseRecord {
  const sourceStatus = c.sourceStatus ?? c.baseStatus;
  const triage = c.triage || fallbackTriage(c);
  const proofStandard = c.proofStandard || fallbackProofStandard(c);
  return {
    schema: CLEARINGHOUSE_SCHEMA,
    caseId: c.caseId,
    slug: c.slug,
    canonicalUrl: c.canonicalUrl,
    bunsenUrl: c.credit || null,
    correspondence: c.correspondence || null,
    publicUpdates: c.publicUpdates || [],
    editorialUpdate: c.editorialUpdate || null,
    revisionNote: c.revisionNote || null,
    publication: c.publication || null,
    publishedAt: c.publishedAt || null,
    history: c.history || [],
    journalAction: sourceStatus === "corrected" || sourceStatus === "retracted" ? sourceStatus : null,
    packetUrl: `https://pubbug.org/api/v1/cases/${encodeURIComponent(c.caseId)}/packet`,
    origin: c.origin,
    doi: c.doi,
    works: c.works,
    journal: c.journal,
    year: c.year,
    title: c.title,
    paperTitle: c.paperTitle,
    status: c.status,
    epistemicClass: c.epistemicClass,
    claimRevisionHash: c.claimRevisionHash || null,
    triage,
    impact: c.impact,
    proofStandard,
    evidenceBlocks: c.evidenceBlocks,
    journalActionHint: journalActionHintFor(c, triage),
    dialogue: {
      reproductions: c.reproductions,
      challenges: c.challenges,
      comments: c.commentCount,
      rightOfReplyUrl: c.canonicalUrl,
    },
  };
}

export type ClearinghouseQuery = {
  priorityTier?: string | undefined;
  minPriority?: string | undefined;
  impact?: string | undefined;
  sort?: string | undefined;
  severity?: string | undefined;
  epistemicClass?: string | undefined;
  status?: string | undefined;
  proofComplete?: boolean | undefined;
  maxFpr?: number | undefined;
  issn?: string | undefined;
  funder?: string | undefined;
  doi?: string | undefined;
  q?: string | undefined;
};

type ClearinghouseIndex = {
  records: ClearinghouseRecord[];
  byDoi: Map<string, ClearinghouseRecord[]>;
};

const clearinghouseIndexCache = new WeakMap<UnifiedCase[], ClearinghouseIndex>();

function compareDefaultOrder(a: ClearinghouseRecord, b: ClearinghouseRecord): number {
  return (
    PRIORITY_RANK[a.triage.priorityTier] - PRIORITY_RANK[b.triage.priorityTier] ||
    compareImpact(a.impact, b.impact) ||
    a.caseId.localeCompare(b.caseId)
  );
}

function getClearinghouseIndex(cases: UnifiedCase[]): ClearinghouseIndex {
  const cached = clearinghouseIndexCache.get(cases);
  if (cached) return cached;

  const unsorted: ClearinghouseRecord[] = [];
  const byDoi = new Map<string, ClearinghouseRecord[]>();
  for (const c of cases) {
    const rec = toClearinghouseRecord(c);
    unsorted.push(rec);
    const keys = new Set<string>();
    if (c.doi) keys.add(normalizeIdentifier(c.doi).toLowerCase());
    for (const w of c.works) {
      if (w.doi) keys.add(normalizeIdentifier(w.doi).toLowerCase());
    }
    for (const key of keys) {
      const list = byDoi.get(key);
      if (list) list.push(rec);
      else byDoi.set(key, [rec]);
    }
  }

  const records = unsorted.toSorted(compareDefaultOrder);
  for (const [key, list] of byDoi) {
    if (list.length > 1) {
      byDoi.set(
        key,
        list.toSorted(
          (a, b) => PRIORITY_RANK[a.triage.priorityTier] - PRIORITY_RANK[b.triage.priorityTier],
        ),
      );
    }
  }

  const index: ClearinghouseIndex = { records, byDoi };
  clearinghouseIndexCache.set(cases, index);
  return index;
}

export function filterClearinghouseCases(
  cases: UnifiedCase[],
  query: ClearinghouseQuery,
): ClearinghouseRecord[] {
  const index = getClearinghouseIndex(cases);
  let records = query.doi
    ? (index.byDoi.get(normalizeIdentifier(query.doi).toLowerCase()) ?? [])
    : index.records;

  if (query.priorityTier) {
    const target = query.priorityTier.toUpperCase();
    records = records.filter((r) => r.triage.priorityTier === target);
  }
  if (query.minPriority) {
    const ceiling = PRIORITY_RANK[query.minPriority.toUpperCase() as PriorityTier];
    if (ceiling !== undefined) {
      records = records.filter((r) => PRIORITY_RANK[r.triage.priorityTier] <= ceiling);
    }
  }
  if (query.impact) {
    const raw = query.impact.toLowerCase();
    if (raw === "high" || raw === "major" || raw === "bounded" || raw === "core") {
      records = records.filter((r) => matchesImpactFilter(r.impact, raw as ImpactFilter));
    }
  }
  if (query.severity) {
    const target = query.severity.toLowerCase();
    records = records.filter((r) => r.triage.structuralSeverity === target);
  }
  if (query.epistemicClass) {
    const target = query.epistemicClass.toLowerCase();
    records = records.filter((r) => r.epistemicClass === target);
  }
  if (query.status) {
    const target = query.status.toLowerCase();
    records = records.filter((r) => r.status === target);
  }
  if (query.proofComplete) {
    records = records.filter((r) => r.proofStandard.completeness.complete);
  }
  if (typeof query.maxFpr === "number" && Number.isFinite(query.maxFpr)) {
    const maxFpr = query.maxFpr;
    records = records.filter((r) => {
      const bound = r.proofStandard.calibration.fprUpper95Ci ?? r.proofStandard.calibration.empiricalFpr;
      return typeof bound === "number" && bound <= maxFpr;
    });
  }
  if (query.issn) {
    const needle = query.issn.trim().toLowerCase();
    records = records.filter((r) =>
      r.works.some((w) => (w.issn || "").toLowerCase() === needle),
    );
  }
  if (query.funder) {
    const needle = query.funder.trim().toLowerCase();
    records = records.filter((r) =>
      r.works.some((w) => (w.funders || []).some((f) => f.toLowerCase().includes(needle))),
    );
  }
  if (query.q) {
    const needle = query.q.trim().toLowerCase();
    records = records.filter((r) =>
      [r.caseId, r.slug, r.doi, r.journal, r.title, r.paperTitle, r.triage.rationale]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }

  const sort = (query.sort || "").toLowerCase();
  if (sort === "impact") {
    return records.toSorted(
      (a, b) => compareImpact(a.impact, b.impact) || a.caseId.localeCompare(b.caseId),
    );
  }
  if (sort === "citations") {
    return records.toSorted(
      (a, b) =>
        (b.impact.totalCitations ?? -1) - (a.impact.totalCitations ?? -1) ||
        compareImpact(a.impact, b.impact) ||
        a.caseId.localeCompare(b.caseId),
    );
  }
  if (sort === "velocity") {
    return records.toSorted(
      (a, b) =>
        (b.impact.citationsPerYear ?? -1) - (a.impact.citationsPerYear ?? -1) ||
        compareImpact(a.impact, b.impact) ||
        a.caseId.localeCompare(b.caseId),
    );
  }
  if (query.doi) {
    return records.toSorted(compareDefaultOrder);
  }
  return records === index.records ? records.slice() : records;
}

export type ExternalLeadsSummary = {
  count: number;
  sources: string[];
  recheckUrl: string | null;
  scope: string;
};

export function batchLookupDois(cases: UnifiedCase[], rawDois: string[]) {
  const uniqueInputs = [...new Set(rawDois.map((d) => String(d || "").trim()).filter(Boolean))].slice(
    0,
    MAX_BATCH_DOIS,
  );
  const byNormDoi = getClearinghouseIndex(cases).byDoi;

  const results: Record<
    string,
    {
      normalizedDoi: string;
      matched: boolean;
      highestPriority: PriorityTier | null;
      cases: ClearinghouseRecord[];
      externalLeads: ExternalLeadsSummary | null;
      note: string;
    }
  > = {};
  let matchedCount = 0;
  let externalLeadsMatched = 0;

  for (const raw of uniqueInputs) {
    const norm = normalizeIdentifier(raw).toLowerCase();
    const cachedHits = byNormDoi.get(norm);
    const hits = cachedHits ? cachedHits.slice() : [];
    const matched = hits.length > 0;
    if (matched) matchedCount += 1;
    const ext = externalReports(norm);
    if (ext) externalLeadsMatched += 1;
    const externalLeads: ExternalLeadsSummary | null = ext
      ? {
          count: ext.links.length,
          sources: [...new Set(ext.links.map((l) => l.source))].toSorted(),
          recheckUrl: ext.recheck?.url ?? null,
          scope: ext.scope,
        }
      : null;
    results[raw] = {
      normalizedDoi: norm,
      matched,
      highestPriority: hits[0]?.triage.priorityTier || null,
      cases: hits,
      externalLeads,
      note: matched
        ? `${hits.length} clearinghouse record(s) found; inspect proofStandard and right-of-reply before acting.`
        : ABSENCE_IS_NOT_CLEAN_NOTE,
    };
  }

  return {
    schema: CLEARINGHOUSE_SCHEMA,
    ledgerSchema: LEDGER_SCHEMA,
    ledgerSchemaRevision: LEDGER_SCHEMA_REVISION,
    visibilityPolicy: VISIBILITY_POLICY,
    queried: uniqueInputs.length,
    matched: matchedCount,
    unmatched: uniqueInputs.length - matchedCount,
    externalLeadsMatched,
    truncated: rawDois.length > MAX_BATCH_DOIS,
    results,
  };
}

export function formatNdjson(records: ClearinghouseRecord[]): string {
  return records.map((r) => JSON.stringify(r)).join("\n") + (records.length ? "\n" : "");
}
