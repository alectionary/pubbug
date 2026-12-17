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
  const structuralSeverity: StructuralSeverity =
    c.epistemicClass === "mathematical-contradiction"
      ? "headline-reversing"
      : c.evidenceBlocks.some((b) => b.kind === "data_workbook")
        ? "synthetic-artifact"
        : "panel-or-table-integrity";
  const citations = c.works[0]?.citations ?? null;
  const isClinical = /(clinical|trial|medical|medicine|nejm|lancet|jama|bmj|guideline)/i.test(
    `${c.journal} ${c.paperTitle}`,
  );
  const domainRisk = isClinical ? "clinical-guideline" : "other";
  const priorityTier: PriorityTier =
    isClinical && structuralSeverity === "headline-reversing"
      ? "P0"
      : structuralSeverity === "headline-reversing" || structuralSeverity === "synthetic-artifact"
        ? "P1"
        : "P2";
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
    xEligible: priorityTier === "P0" || priorityTier === "P1",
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
  const impactPresent = Boolean(c.investigationPacket.whatStillStands || c.assumption);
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
      outcome:
        c.epistemicClass === "mathematical-contradiction"
          ? "reverses-headline"
          : "untestable-without-raw-data",
      counterfactualSummary: c.investigationPacket.whatStillStands || c.assumption || null,
      whatStillStands: c.investigationPacket.whatStillStands || null,
      scriptTested: Boolean(c.proof),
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
  if (c.status === "retracted") return "retracted";
  if (c.status === "corrected") return "corrected";
  if (c.status === "disputed") return "disputed-under-review";
  if (triage.priorityTier === "P0" || triage.structuralSeverity === "synthetic-artifact") {
    return "expression-of-concern-review";
  }
  if (c.epistemicClass === "artifact-anomaly") return "source-data-request";
  return "erratum-candidate";
}

export function toClearinghouseRecord(c: UnifiedCase): ClearinghouseRecord {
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
    revisionNote: c.revisionNote || null,
    publication: c.publication || null,
    publishedAt: c.publishedAt || null,
    history: c.history || [],
    journalAction: c.status === "corrected" || c.status === "retracted" ? c.status : null,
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

export function filterClearinghouseCases(
  cases: UnifiedCase[],
  query: ClearinghouseQuery,
): ClearinghouseRecord[] {
  let records = cases.map(toClearinghouseRecord);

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
  if (query.doi) {
    const norm = normalizeIdentifier(query.doi).toLowerCase();
    records = records.filter(
      (r) =>
        normalizeIdentifier(r.doi).toLowerCase() === norm ||
        r.works.some((w) => normalizeIdentifier(w.doi).toLowerCase() === norm),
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
  return records.toSorted(
    (a, b) =>
      PRIORITY_RANK[a.triage.priorityTier] - PRIORITY_RANK[b.triage.priorityTier] ||
      compareImpact(a.impact, b.impact) ||
      a.caseId.localeCompare(b.caseId),
  );
}

export function batchLookupDois(cases: UnifiedCase[], rawDois: string[]) {
  const uniqueInputs = [...new Set(rawDois.map((d) => String(d || "").trim()).filter(Boolean))].slice(
    0,
    MAX_BATCH_DOIS,
  );
  const byNormDoi = new Map<string, ClearinghouseRecord[]>();
  for (const c of cases) {
    const rec = toClearinghouseRecord(c);
    const keys = new Set<string>();
    if (c.doi) keys.add(normalizeIdentifier(c.doi).toLowerCase());
    for (const w of c.works) {
      if (w.doi) keys.add(normalizeIdentifier(w.doi).toLowerCase());
    }
    for (const key of keys) {
      const list = byNormDoi.get(key) || [];
      list.push(rec);
      byNormDoi.set(key, list);
    }
  }

  const results: Record<
    string,
    {
      normalizedDoi: string;
      matched: boolean;
      highestPriority: PriorityTier | null;
      cases: ClearinghouseRecord[];
      note: string;
    }
  > = {};
  let matchedCount = 0;

  for (const raw of uniqueInputs) {
    const norm = normalizeIdentifier(raw).toLowerCase();
    const hits = (byNormDoi.get(norm) || []).toSorted(
      (a, b) => PRIORITY_RANK[a.triage.priorityTier] - PRIORITY_RANK[b.triage.priorityTier],
    );
    const matched = hits.length > 0;
    if (matched) matchedCount += 1;
    results[raw] = {
      normalizedDoi: norm,
      matched,
      highestPriority: hits[0]?.triage.priorityTier || null,
      cases: hits,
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
    truncated: rawDois.length > MAX_BATCH_DOIS,
    results,
  };
}

export function formatNdjson(records: ClearinghouseRecord[]): string {
  return records.map((r) => JSON.stringify(r)).join("\n") + (records.length ? "\n" : "");
}
