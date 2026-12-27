import type { UnifiedCase } from "../ledger";
import type { FindingObservation } from "./finding-types";
import {
  FAILURE_MODES,
  classifyFailureModes,
  failureModeMeta,
  type FailureModeId,
  type FailureModeMeta,
} from "./failure-modes";
import {
  WORK_GRAPH,
  cleanGraphDoi,
  workContextForDoi,
  type WorkGraph,
} from "./work-graph";
import { caseReading } from "./case-reading";
import { paperLink } from "../community";

export type RemediationBucket = "corrected" | "retracted" | "responded" | "open";

export type PatternRecord = {
  id: string;
  kind: "paper-case" | "software-case" | "observation";
  title: string;
  path: string;
  paperPath: string | null;
  doi: string | null;
  journal: string;
  year: number;
  citations: number | null;
  isOa: boolean;
  remediation: RemediationBucket;
  hasCorrespondence: boolean;
  failureModes: FailureModeId[];
  domain: string | null;
  fieldId: string | null;
  fieldName: string | null;
  subfieldName: string | null;
  topicName: string | null;
  publisher: string | null;
  venueId: string | null;
  venueName: string | null;
  funderIds: string[];
  funderNames: string[];
  awardIds: string[];
  researcherIds: string[];
  orcidIds: string[];
  institutionIds: string[];
  packageName: string | null;
};

export type RemediationCounts = {
  open: number;
  responded: number;
  corrected: number;
  retracted: number;
};

export type ModeCount = {
  modeId: FailureModeId;
  label: string;
  shortLabel: string;
  count: number;
};

export type FailureModePattern = {
  meta: FailureModeMeta;
  recordCount: number;
  workCount: number;
  sharePct: number;
  remediation: RemediationCounts;
  topFields: Array<{ fieldId: string; name: string; count: number }>;
  examples: Array<{
    id: string;
    title: string;
    path: string;
    journal: string;
    year: number;
    remediation: RemediationBucket;
    fieldName: string | null;
  }>;
};

export type FieldPattern = {
  fieldId: string;
  name: string;
  domain: string;
  recordCount: number;
  workCount: number;
  remediation: RemediationCounts;
  modeCounts: Record<FailureModeId, number>;
  topModes: ModeCount[];
  topSubfields: Array<{ name: string; count: number }>;
};

export type VenuePattern = {
  venueId: string;
  name: string;
  issn: string | null;
  publisher: string | null;
  totalPublishedWorks: number | null;
  worksChecked: number;
  recordCount: number;
  remediation: RemediationCounts;
  correspondenceCount: number;
  topModes: ModeCount[];
};

export type PublisherPattern = {
  name: string;
  venuesCount: number;
  worksChecked: number;
  recordCount: number;
  remediation: RemediationCounts;
  correspondenceCount: number;
  topModes: ModeCount[];
  topFields: Array<{ name: string; count: number }>;
};

export type FunderPattern = {
  id: string;
  name: string;
  countryCode: string | null;
  ror: string | null;
  crossrefId: string | null;
  totalFundedWorks: number | null;
  worksChecked: number;
  recordCount: number;
  distinctAwards: number;
  sharedAwards: Array<{ awardId: string; workCount: number; dois: string[] }>;
  remediation: RemediationCounts;
  topFields: Array<{ name: string; count: number }>;
  topModes: ModeCount[];
};

export type SoftwarePattern = {
  id: string;
  name: string;
  title: string;
  path: string;
  journal: string;
  year: number;
  remediation: RemediationBucket;
  failureModes: FailureModeId[];
};

export type ResearcherContext = {
  id: string;
  name: string;
  orcid: string | null;
  institutions: string[];
  worksChecked: number;
  records: Array<{
    id: string;
    title: string;
    path: string;
    journal: string;
    year: number;
    position: string;
    remediation: RemediationBucket;
    failureModes: FailureModeId[];
  }>;
  topModes: ModeCount[];
};

export type PatternsReport = {
  schema: "pubbug.patterns.v1";
  generatedAt: string;
  samplingCaveat: string;
  summary: {
    totalRecords: number;
    paperCases: number;
    softwareCases: number;
    observations: number;
    uniqueWorks: number;
    enrichedWorks: number;
    fieldsCount: number;
    publishersCount: number;
    venuesCount: number;
    fundersCount: number;
    institutionsCount: number;
    orcidAuthorsCount: number;
    withCorrespondence: number;
    remediation: RemediationCounts;
    openAccessWorks: number;
  };
  failureModes: FailureModePattern[];
  fields: FieldPattern[];
  publishers: PublisherPattern[];
  venues: VenuePattern[];
  funders: FunderPattern[];
  software: SoftwarePattern[];
  records: PatternRecord[];
};

export const SAMPLING_CAVEAT =
  "Counts reflect open-access records and targeted checks inspected by PubBug, not prevalence across science or rankings of people, institutions, or funders.";

function emptyRemediation(): RemediationCounts {
  return { open: 0, responded: 0, corrected: 0, retracted: 0 };
}

function emptyModeMap(): Record<FailureModeId, number> {
  return Object.fromEntries(FAILURE_MODES.map((m) => [m.id, 0])) as Record<FailureModeId, number>;
}

function caseRemediation(c: UnifiedCase, isRetractedGraph: boolean, hasCorrectionUpdate: boolean): RemediationBucket {
  if (c.status === "retracted" || isRetractedGraph) return "retracted";
  if (c.status === "corrected" || hasCorrectionUpdate) return "corrected";
  const dialogue = c.correspondence?.status || "";
  if (
    Boolean(c.response) ||
    ["author-responded", "resolved", "clarified", "editor-engaged"].includes(dialogue) ||
    (c.correspondence?.eventCount ?? 0) > 0
  ) {
    return "responded";
  }
  return "open";
}

function topModeCounts(counts: Map<FailureModeId, number>, limit = 4): ModeCount[] {
  return [...counts.entries()]
    .filter(([, n]) => n > 0)
    .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([modeId, count]) => {
      const meta = failureModeMeta(modeId);
      return { modeId, label: meta.label, shortLabel: meta.shortLabel, count };
    });
}

function topNameCounts(counts: Map<string, number>, limit = 4): Array<{ name: string; count: number }> {
  return [...counts.entries()]
    .filter(([, n]) => n > 0)
    .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }));
}

function extractPackageName(c: UnifiedCase): string | null {
  if (c.epistemicClass !== "software-defect") return null;
  const slugHead = c.slug.split("-")[0];
  const j = c.journal && !/^(software|github|pypi|cran)$/i.test(c.journal) ? c.journal : null;
  return j || slugHead || null;
}

const patternsReportCache = new WeakMap<
  readonly UnifiedCase[],
  WeakMap<readonly FindingObservation[], WeakMap<WorkGraph, PatternsReport>>
>();

const researcherRecordsCache = new WeakMap<
  PatternsReport,
  Map<string, PatternRecord[]>
>();

const graphResearchersCache = new WeakMap<
  WorkGraph,
  Array<WorkGraph["researchers"][string]>
>();

export function buildPatternsReport(
  cases: readonly UnifiedCase[],
  observations: readonly FindingObservation[],
  graph: WorkGraph = WORK_GRAPH,
): PatternsReport {
  let byObs = patternsReportCache.get(cases);
  if (byObs) {
    const byGraph = byObs.get(observations);
    const hit = byGraph?.get(graph);
    if (hit) return hit;
  }
  const records: PatternRecord[] = [];
  const seenWorkKeys = new Set<string>();
  const enrichedWorkKeys = new Set<string>();
  const oaWorkKeys = new Set<string>();
  const orcidSet = new Set<string>();
  const institutionSet = new Set<string>();
  const overallRemediation = emptyRemediation();

  let paperCases = 0;
  let softwareCases = 0;
  let withCorrespondence = 0;

  for (const c of cases) {
    const isSoftware = c.epistemicClass === "software-defect";
    if (isSoftware) softwareCases++;
    else paperCases++;

    const doiKey = cleanGraphDoi(c.doi);
    const ctx = doiKey ? workContextForDoi(doiKey, graph) : null;
    if (doiKey) {
      seenWorkKeys.add(doiKey);
      if (ctx) {
        enrichedWorkKeys.add(doiKey);
        if (ctx.work.isOa) oaWorkKeys.add(doiKey);
      }
    }

    const hasCorrectionUpdate = Boolean(
      ctx?.work.updates.some((u) => /correct|errat|corrig/i.test(u.type + " " + u.label)),
    );
    const remediation = caseRemediation(c, Boolean(ctx?.work.isRetracted), hasCorrectionUpdate);
    overallRemediation[remediation]++;
    const hasCorr = Boolean(
      c.response ||
        (c.correspondence?.eventCount ?? 0) > 0 ||
        ["author-responded", "resolved", "clarified", "editor-engaged"].includes(c.correspondence?.status || ""),
    );
    if (hasCorr) withCorrespondence++;

    const failureModes = classifyFailureModes({
      slug: c.slug,
      title: caseReading(c).title,
      summary: c.summary,
      location: c.location,
      question: c.question,
      epistemicClass: c.epistemicClass,
      auditKind: c.auditKind,
      detectorId: c.proofStandard?.calibration?.detectorId,
      proofMethod: c.proof?.method,
      findingTypes: c.findingTypes,
      evidenceBlockKinds: c.evidenceBlocks.map((b) => b.kind),
    });

    const researcherIds: string[] = [];
    const orcidIds: string[] = [];
    const instIds = new Set<string>();
    if (ctx) {
      for (const a of ctx.authorships) {
        researcherIds.push(a.researcher.id);
        if (a.researcher.orcid) {
          orcidIds.push(a.researcher.orcid);
          orcidSet.add(a.researcher.orcid);
        }
        for (const inst of a.institutions) {
          instIds.add(inst.id);
          institutionSet.add(inst.id);
        }
      }
    }

    const funderIds = ctx ? ctx.funders.map((f) => f.funder.id) : [];
    const funderNames = ctx ? ctx.funders.map((f) => f.funder.name) : [];
    const awardIds = ctx
      ? [...new Set(ctx.funders.flatMap((f) => f.awardIds))]
      : [];

    records.push({
      id: c.caseId,
      kind: isSoftware ? "software-case" : "paper-case",
      title: caseReading(c).title,
      path: c.canonicalPath,
      paperPath: doiKey ? paperLink(c.doi) : null,
      doi: doiKey || null,
      journal: ctx?.venue?.name || c.journal || "",
      year: c.year || ctx?.work.year || 0,
      citations: ctx?.work.citedByCount ?? c.impact.totalCitations ?? null,
      isOa: Boolean(ctx?.work.isOa),
      remediation,
      hasCorrespondence: hasCorr,
      failureModes,
      domain: ctx?.field?.domain || (isSoftware ? "Research Software" : null),
      fieldId: ctx?.field?.id || (isSoftware ? "software" : null),
      fieldName: ctx?.field?.name || (isSoftware ? "Research Software" : null),
      subfieldName: ctx?.subfield?.name || null,
      topicName: ctx?.topic?.name || null,
      publisher: ctx?.publisher || null,
      venueId: ctx?.venue?.id || null,
      venueName: ctx?.venue?.name || (c.journal || null),
      funderIds,
      funderNames,
      awardIds,
      researcherIds,
      orcidIds,
      institutionIds: [...instIds],
      packageName: extractPackageName(c),
    });
  }

  for (const obs of observations) {
    const doiKey = cleanGraphDoi(obs.doi);
    const ctx = doiKey ? workContextForDoi(doiKey, graph) : null;
    if (doiKey) {
      seenWorkKeys.add(doiKey);
      if (ctx) {
        enrichedWorkKeys.add(doiKey);
        if (ctx.work.isOa) oaWorkKeys.add(doiKey);
      }
    }

    const hasCorrectionUpdate = Boolean(
      ctx?.work.updates.some((u) => /correct|errat|corrig/i.test(u.type + " " + u.label)),
    );
    const remediation: RemediationBucket = ctx?.work.isRetracted
      ? "retracted"
      : hasCorrectionUpdate
        ? "corrected"
        : "open";
    overallRemediation[remediation]++;

    const failureModes = classifyFailureModes({
      title: obs.title,
      summary: obs.lead,
      findingTypes: obs.findingTypes,
    });

    const researcherIds: string[] = [];
    const orcidIds: string[] = [];
    const instIds = new Set<string>();
    if (ctx) {
      for (const a of ctx.authorships) {
        researcherIds.push(a.researcher.id);
        if (a.researcher.orcid) {
          orcidIds.push(a.researcher.orcid);
          orcidSet.add(a.researcher.orcid);
        }
        for (const inst of a.institutions) {
          instIds.add(inst.id);
          institutionSet.add(inst.id);
        }
      }
    }

    records.push({
      id: obs.id,
      kind: "observation",
      title: obs.title,
      path: obs.path,
      paperPath: obs.paperPath,
      doi: doiKey || null,
      journal: ctx?.venue?.name || obs.journal,
      year: obs.year || ctx?.work.year || 0,
      citations: ctx?.work.citedByCount ?? null,
      isOa: Boolean(ctx?.work.isOa),
      remediation,
      hasCorrespondence: false,
      failureModes,
      domain: ctx?.field?.domain || null,
      fieldId: ctx?.field?.id || null,
      fieldName: ctx?.field?.name || null,
      subfieldName: ctx?.subfield?.name || null,
      topicName: ctx?.topic?.name || null,
      publisher: ctx?.publisher || null,
      venueId: ctx?.venue?.id || null,
      venueName: ctx?.venue?.name || (obs.journal || null),
      funderIds: ctx ? ctx.funders.map((f) => f.funder.id) : [],
      funderNames: ctx ? ctx.funders.map((f) => f.funder.name) : [],
      awardIds: ctx ? [...new Set(ctx.funders.flatMap((f) => f.awardIds))] : [],
      researcherIds,
      orcidIds,
      institutionIds: [...instIds],
      packageName: null,
    });
  }

  const totalRecords = records.length;

  const failureModes: FailureModePattern[] = FAILURE_MODES.map((meta) => {
    const matching = records.filter((r) => r.failureModes.includes(meta.id));
    const works = new Set(matching.map((r) => r.doi || r.id));
    const rem = emptyRemediation();
    const fieldCounts = new Map<string, { fieldId: string; name: string; count: number }>();

    for (const r of matching) {
      rem[r.remediation]++;
      if (r.fieldId && r.fieldName) {
        const cur = fieldCounts.get(r.fieldId) ?? { fieldId: r.fieldId, name: r.fieldName, count: 0 };
        cur.count++;
        fieldCounts.set(r.fieldId, cur);
      }
    }

    const topFields = [...fieldCounts.values()]
      .toSorted((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 5);

    const examples = matching
      .toSorted((a, b) => (b.citations ?? -1) - (a.citations ?? -1) || b.year - a.year)
      .slice(0, 6)
      .map((r) => ({
        id: r.id,
        title: r.title,
        path: r.path,
        journal: r.journal,
        year: r.year,
        remediation: r.remediation,
        fieldName: r.fieldName,
      }));

    return {
      meta,
      recordCount: matching.length,
      workCount: works.size,
      sharePct: totalRecords ? Math.round((matching.length / totalRecords) * 1000) / 10 : 0,
      remediation: rem,
      topFields,
      examples,
    };
  }).toSorted((a, b) => b.recordCount - a.recordCount || a.meta.label.localeCompare(b.meta.label));

  const fieldAcc = new Map<
    string,
    {
      fieldId: string;
      name: string;
      domain: string;
      recordCount: number;
      works: Set<string>;
      remediation: RemediationCounts;
      modeCounts: Record<FailureModeId, number>;
      modeMap: Map<FailureModeId, number>;
      subfields: Map<string, number>;
    }
  >();

  for (const r of records) {
    if (!r.fieldId || !r.fieldName) continue;
    const cur = fieldAcc.get(r.fieldId) ?? {
      fieldId: r.fieldId,
      name: r.fieldName,
      domain: r.domain || "Other",
      recordCount: 0,
      works: new Set<string>(),
      remediation: emptyRemediation(),
      modeCounts: emptyModeMap(),
      modeMap: new Map<FailureModeId, number>(),
      subfields: new Map<string, number>(),
    };
    cur.recordCount++;
    cur.works.add(r.doi || r.id);
    cur.remediation[r.remediation]++;
    for (const m of r.failureModes) {
      cur.modeCounts[m]++;
      cur.modeMap.set(m, (cur.modeMap.get(m) ?? 0) + 1);
    }
    if (r.subfieldName) {
      cur.subfields.set(r.subfieldName, (cur.subfields.get(r.subfieldName) ?? 0) + 1);
    }
    fieldAcc.set(r.fieldId, cur);
  }

  const fields: FieldPattern[] = [...fieldAcc.values()]
    .map((f) => ({
      fieldId: f.fieldId,
      name: f.name,
      domain: f.domain,
      recordCount: f.recordCount,
      workCount: f.works.size,
      remediation: f.remediation,
      modeCounts: f.modeCounts,
      topModes: topModeCounts(f.modeMap, 4),
      topSubfields: topNameCounts(f.subfields, 4),
    }))
    .toSorted((a, b) => b.recordCount - a.recordCount || a.name.localeCompare(b.name));

  const venueAcc = new Map<
    string,
    {
      venueId: string;
      name: string;
      issn: string | null;
      publisher: string | null;
      totalPublishedWorks: number | null;
      works: Set<string>;
      recordCount: number;
      remediation: RemediationCounts;
      correspondenceCount: number;
      modeMap: Map<FailureModeId, number>;
    }
  >();

  const pubAcc = new Map<
    string,
    {
      name: string;
      venues: Set<string>;
      works: Set<string>;
      recordCount: number;
      remediation: RemediationCounts;
      correspondenceCount: number;
      modeMap: Map<FailureModeId, number>;
      fieldMap: Map<string, number>;
    }
  >();

  for (const r of records) {
    if (r.kind === "software-case") continue;
    if (r.venueId && r.venueName) {
      const node = graph.venues[r.venueId];
      const v = venueAcc.get(r.venueId) ?? {
        venueId: r.venueId,
        name: r.venueName,
        issn: node?.issn ?? null,
        publisher: r.publisher,
        totalPublishedWorks: node?.worksCount ?? null,
        works: new Set<string>(),
        recordCount: 0,
        remediation: emptyRemediation(),
        correspondenceCount: 0,
        modeMap: new Map<FailureModeId, number>(),
      };
      v.works.add(r.doi || r.id);
      v.recordCount++;
      v.remediation[r.remediation]++;
      if (r.hasCorrespondence) v.correspondenceCount++;
      for (const m of r.failureModes) v.modeMap.set(m, (v.modeMap.get(m) ?? 0) + 1);
      venueAcc.set(r.venueId, v);
    }

    if (r.publisher) {
      const p = pubAcc.get(r.publisher) ?? {
        name: r.publisher,
        venues: new Set<string>(),
        works: new Set<string>(),
        recordCount: 0,
        remediation: emptyRemediation(),
        correspondenceCount: 0,
        modeMap: new Map<FailureModeId, number>(),
        fieldMap: new Map<string, number>(),
      };
      if (r.venueId) p.venues.add(r.venueId);
      p.works.add(r.doi || r.id);
      p.recordCount++;
      p.remediation[r.remediation]++;
      if (r.hasCorrespondence) p.correspondenceCount++;
      for (const m of r.failureModes) p.modeMap.set(m, (p.modeMap.get(m) ?? 0) + 1);
      if (r.fieldName) p.fieldMap.set(r.fieldName, (p.fieldMap.get(r.fieldName) ?? 0) + 1);
      pubAcc.set(r.publisher, p);
    }
  }

  const venues: VenuePattern[] = [...venueAcc.values()]
    .map((v) => ({
      venueId: v.venueId,
      name: v.name,
      issn: v.issn,
      publisher: v.publisher,
      totalPublishedWorks: v.totalPublishedWorks,
      worksChecked: v.works.size,
      recordCount: v.recordCount,
      remediation: v.remediation,
      correspondenceCount: v.correspondenceCount,
      topModes: topModeCounts(v.modeMap, 3),
    }))
    .toSorted((a, b) => b.worksChecked - a.worksChecked || a.name.localeCompare(b.name));

  const publishers: PublisherPattern[] = [...pubAcc.values()]
    .map((p) => ({
      name: p.name,
      venuesCount: p.venues.size,
      worksChecked: p.works.size,
      recordCount: p.recordCount,
      remediation: p.remediation,
      correspondenceCount: p.correspondenceCount,
      topModes: topModeCounts(p.modeMap, 3),
      topFields: topNameCounts(p.fieldMap, 3),
    }))
    .toSorted((a, b) => b.worksChecked - a.worksChecked || a.name.localeCompare(b.name));

  const funderAcc = new Map<
    string,
    {
      id: string;
      name: string;
      countryCode: string | null;
      ror: string | null;
      crossrefId: string | null;
      totalFundedWorks: number | null;
      works: Set<string>;
      recordCount: number;
      awardsToDois: Map<string, Set<string>>;
      remediation: RemediationCounts;
      fieldMap: Map<string, number>;
      modeMap: Map<FailureModeId, number>;
    }
  >();

  for (const r of records) {
    if (!r.doi) continue;
    const work = graph.works[r.doi];
    if (!work) continue;
    const seenFundersOnRecord = new Set<string>();
    for (const award of work.awards) {
      const fNode = graph.funders[award.funderId];
      if (!fNode) continue;
      const cur = funderAcc.get(fNode.id) ?? {
        id: fNode.id,
        name: fNode.name,
        countryCode: fNode.countryCode,
        ror: fNode.ror,
        crossrefId: fNode.crossrefId,
        totalFundedWorks: fNode.worksCount,
        works: new Set<string>(),
        recordCount: 0,
        awardsToDois: new Map<string, Set<string>>(),
        remediation: emptyRemediation(),
        fieldMap: new Map<string, number>(),
        modeMap: new Map<FailureModeId, number>(),
      };
      cur.works.add(r.doi);
      if (award.awardId) {
        const set = cur.awardsToDois.get(award.awardId) ?? new Set<string>();
        set.add(r.doi);
        cur.awardsToDois.set(award.awardId, set);
      }
      if (!seenFundersOnRecord.has(fNode.id)) {
        seenFundersOnRecord.add(fNode.id);
        cur.recordCount++;
        cur.remediation[r.remediation]++;
        if (r.fieldName) cur.fieldMap.set(r.fieldName, (cur.fieldMap.get(r.fieldName) ?? 0) + 1);
        for (const m of r.failureModes) cur.modeMap.set(m, (cur.modeMap.get(m) ?? 0) + 1);
      }
      funderAcc.set(fNode.id, cur);
    }
  }

  const funders: FunderPattern[] = [...funderAcc.values()]
    .map((f) => {
      const sharedAwards = [...f.awardsToDois.entries()]
        .filter(([, dois]) => dois.size >= 2)
        .map(([awardId, dois]) => ({
          awardId,
          workCount: dois.size,
          dois: [...dois].toSorted(),
        }))
        .toSorted((a, b) => b.workCount - a.workCount || a.awardId.localeCompare(b.awardId));
      return {
        id: f.id,
        name: f.name,
        countryCode: f.countryCode,
        ror: f.ror,
        crossrefId: f.crossrefId,
        totalFundedWorks: f.totalFundedWorks,
        worksChecked: f.works.size,
        recordCount: f.recordCount,
        distinctAwards: f.awardsToDois.size,
        sharedAwards,
        remediation: f.remediation,
        topFields: topNameCounts(f.fieldMap, 3),
        topModes: topModeCounts(f.modeMap, 3),
      };
    })
    .toSorted((a, b) => b.worksChecked - a.worksChecked || a.name.localeCompare(b.name));

  const software: SoftwarePattern[] = records
    .filter((r) => r.kind === "software-case")
    .map((r) => ({
      id: r.id,
      name: r.packageName || r.journal || r.id,
      title: r.title,
      path: r.path,
      journal: r.journal,
      year: r.year,
      remediation: r.remediation,
      failureModes: r.failureModes,
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name) || b.year - a.year);

  const report: PatternsReport = {
    schema: "pubbug.patterns.v1",
    generatedAt: graph.generatedAt,
    samplingCaveat: SAMPLING_CAVEAT,
    summary: {
      totalRecords,
      paperCases,
      softwareCases,
      observations: observations.length,
      uniqueWorks: seenWorkKeys.size,
      enrichedWorks: enrichedWorkKeys.size,
      fieldsCount: fields.length,
      publishersCount: publishers.length,
      venuesCount: venues.length,
      fundersCount: funders.length,
      institutionsCount: institutionSet.size,
      orcidAuthorsCount: orcidSet.size,
      withCorrespondence,
      remediation: overallRemediation,
      openAccessWorks: oaWorkKeys.size,
    },
    failureModes,
    fields,
    publishers,
    venues,
    funders,
    software,
    records,
  };

  if (!byObs) {
    byObs = new WeakMap();
    patternsReportCache.set(cases, byObs);
  }
  let byGraph = byObs.get(observations);
  if (!byGraph) {
    byGraph = new WeakMap();
    byObs.set(observations, byGraph);
  }
  byGraph.set(graph, report);

  return report;
}

function getResearcherRecordIndex(
  report: PatternsReport,
): Map<string, PatternRecord[]> {
  const cached = researcherRecordsCache.get(report);
  if (cached) return cached;
  const index = new Map<string, PatternRecord[]>();
  for (const r of report.records) {
    const seen = new Set<string>();
    for (const rid of r.researcherIds) {
      if (seen.has(rid)) continue;
      seen.add(rid);
      const list = index.get(rid);
      if (list) list.push(r);
      else index.set(rid, [r]);
    }
  }
  researcherRecordsCache.set(report, index);
  return index;
}

function getGraphResearchers(graph: WorkGraph) {
  const cached = graphResearchersCache.get(graph);
  if (cached) return cached;
  const list = Object.values(graph.researchers);
  graphResearchersCache.set(graph, list);
  return list;
}

export function lookupResearchers(
  rawQuery: string,
  report: PatternsReport,
  graph: WorkGraph = WORK_GRAPH,
  limit = 12,
): ResearcherContext[] {
  const q = rawQuery.trim().toLowerCase();
  if (q.length < 2) return [];
  const orcidClean = q.replace(/^https?:\/\/orcid\.org\//i, "");

  const matchedIds = getGraphResearchers(graph)
    .filter(
      (r) =>
        r.id.toLowerCase() === q ||
        (r.orcid && r.orcid.toLowerCase().includes(orcidClean)) ||
        r.name.toLowerCase().includes(q),
    )
    .slice(0, 60);

  const byResearcher = getResearcherRecordIndex(report);
  const results: ResearcherContext[] = [];
  for (const researcher of matchedIds) {
    const matchingRecords = byResearcher.get(researcher.id);
    if (!matchingRecords || !matchingRecords.length) continue;

    const instNames = new Set<string>();
    const works = new Set<string>();
    const modeMap = new Map<FailureModeId, number>();
    const rows = matchingRecords.map((r) => {
      if (r.doi) works.add(r.doi);
      for (const m of r.failureModes) modeMap.set(m, (modeMap.get(m) ?? 0) + 1);
      const work = r.doi ? graph.works[r.doi] : null;
      const edge = work?.authorships.find((a) => a.researcherId === researcher.id);
      if (edge) {
        for (const instId of edge.institutionIds) {
          const inst = graph.institutions[instId];
          if (inst) instNames.add(inst.name);
        }
      }
      return {
        id: r.id,
        title: r.title,
        path: r.path,
        journal: r.journal,
        year: r.year,
        position: edge?.position || "author",
        remediation: r.remediation,
        failureModes: r.failureModes,
      };
    });

    results.push({
      id: researcher.id,
      name: researcher.name,
      orcid: researcher.orcid,
      institutions: [...instNames].slice(0, 4),
      worksChecked: works.size || rows.length,
      records: rows.toSorted((a, b) => b.year - a.year || a.title.localeCompare(b.title)),
      topModes: topModeCounts(modeMap, 3),
    });
  }

  return results
    .toSorted(
      (a, b) =>
        Number(Boolean(b.orcid)) - Number(Boolean(a.orcid)) ||
        b.worksChecked - a.worksChecked ||
        a.name.localeCompare(b.name),
    )
    .slice(0, limit);
}
