import { paperLink } from "./community-meta";
import {
  evaluateMissionQuorum,
  expireStaleLeases,
  type SwarmLeadRecord,
  type SwarmPaperStatus,
  type VerificationMission,
} from "./domain";
import { externalReports, getCoverage, scanTotals, snapshot as snapshotUrl } from "./external-reports";
import { STATIC_CASES, unifiedCases, type CommunitySnapshot, type UnifiedCase } from "./ledger";
import { getProcessSingleton } from "./process-cache";
import { normalizeIdentifier } from "./proof";
import {
  CENTRAL_INDEX_TOPICS,
  topicOfDetail,
  type CentralIndexTopicKey,
  type ReportParams,
  type ReportResults,
} from "./report-engine";
import { searchReports } from "./report-search";
import { reportSnapshot } from "./report-snapshot";
import { batchLookupPaperScans } from "./scan-index";

export const CENTRAL_INDEX_SCHEMA = "pubbug.central-index.v1" as const;
export const AUDIT_FEED_SCHEMA = "pubbug.audit-feed.v1" as const;
export const CENTRAL_INDEX_AS_OF = "2026-12-27" as const;
export const MAX_CENTRAL_LOOKUP_IDS = 1000;
export const MAX_FEED_ITEMS = 5000;

export const CENTRAL_INDEX_SCOPE_NOTE =
  "External audit links are attributed leads from independent projects, not PubBug verdicts or proof of error. Only linked PubBug rechecks and cases describe reviewed calculations. Absence of a paper from this index is not a clean bill of health.";

export const CENTRAL_INDEX_ATTRIBUTION_NOTE =
  "This central index stores identifiers, source attribution, topic labels, and HTTPS links to original reports without copying external report text. Check the original auditor page and journal version of record for updates, replies, or retractions.";

export type AuditorSourceCategory =
  | "automated-scan"
  | "curated-review"
  | "author-corrections"
  | "community-discussion";

export type AuditorSourceMeta = {
  name: string;
  homepage: string;
  category: AuditorSourceCategory;
  focus: string;
  directoryHref: string;
};

const SOURCE_META_MAP: Record<
  string,
  { homepage: string; category: AuditorSourceCategory; focus: string }
> = {
  "Audit Science": {
    homepage: "https://audit.science",
    category: "automated-scan",
    focus:
      "Calculation and reporting checks, repeated data, image overlap, statistics, and RNG.",
  },
  "Promontory Labs": {
    homepage: "https://anomalies.io",
    category: "automated-scan",
    focus:
      "Image reuse, repeated table and spreadsheet values, and data deposit checks.",
  },
  "Metascience Observatory": {
    homepage:
      "https://metascienceobservatory.org/scaling-forensic-metascience/findings/",
    category: "automated-scan",
    focus:
      "Generator sequences, image overlaps, and spreadsheet checks with review status.",
  },
  Blacklight: {
    homepage: "https://blacklight.science/posts/papers-report-rng-data/",
    category: "automated-scan",
    focus: "Seeded random number generator sequences in supplementary workbooks.",
  },
  "Casey Handmer · Physics": {
    homepage: "https://science.caseyhandmer.com/physics/",
    category: "curated-review",
    focus: "Physics paper reviews from Evidence Guide.",
  },
  "Casey Handmer · ScienceAudit": {
    homepage: "https://science.caseyhandmer.com/",
    category: "curated-review",
    focus: "Cross-field paper reviews from Evidence Guide.",
  },
  "Xingyu Zhang · SciAudit": {
    homepage: "https://github.com/Dawes-Institute/paper-checks",
    category: "automated-scan",
    focus: "Automated paper audits indexed through Evidence Guide.",
  },
  "Audit Academia · recomputation": {
    homepage: "https://auditacademia.org",
    category: "curated-review",
    focus: "Numerical recomputations from Evidence Guide.",
  },
  "Audit Academia · review": {
    homepage: "https://auditacademia.org",
    category: "curated-review",
    focus: "Structured paper reviews from Evidence Guide.",
  },
  "Sean Westwood · author corrections": {
    homepage: "https://americaspoliticalpulse.com/about/sean-westwood/",
    category: "author-corrections",
    focus: "Documented author-reviewed paper checks and correction records.",
  },
  "X discussion": {
    homepage: "https://x.com",
    category: "community-discussion",
    focus: "Selected public X threads pointing to specific columns or figure panels.",
  },
};

export function sourceMetadataFor(name: string): AuditorSourceMeta {
  const meta = SOURCE_META_MAP[name];
  return {
    name,
    homepage: meta?.homepage ?? snapshotUrl,
    category: meta?.category ?? "automated-scan",
    focus: meta?.focus ?? "External paper audit reports indexed by identifier.",
    directoryHref: "/investigations/rechecks?source=" + encodeURIComponent(name),
  };
}

export type CentralIndexLink = {
  source: string;
  detail: string;
  topic: CentralIndexTopicKey;
  url: string;
};

export type CentralIndexStatusSummary =
  | "pubbug_case"
  | "pubbug_rechecked"
  | "external_consensus"
  | "external_single_lead"
  | "scan_passed"
  | "not_indexed";

export type CentralIndexLookupCase = {
  caseId: string;
  slug: string;
  status: UnifiedCase["status"];
  epistemicClass: UnifiedCase["epistemicClass"];
  title: string;
  url: string;
  packetUrl: string;
};

export type CentralIndexLookupItem = {
  query: string;
  normalizedId: string;
  indexed: boolean;
  statusSummary: CentralIndexStatusSummary;
  doi: string | null;
  pmid: string | null;
  pmcid: string | null;
  title: string | null;
  journal: string | null;
  year: number | null;
  paperUrl: string | null;
  externalReportCount: number;
  sourceCount: number;
  sources: string[];
  otherSourceCount: number;
  otherSources: string[];
  alreadyCoveredByExcludedSource: boolean;
  topics: CentralIndexTopicKey[];
  links: CentralIndexLink[];
  pubbugRecheck: { title: string; url: string } | null;
  pubbugCases: CentralIndexLookupCase[];
  automatedScans: {
    passedSuitesCount: number;
    latestSuitesCount: number;
    outdatedSuitesCount: number;
    lastScannedAt: string | null;
  } | null;
  screening: { article: boolean; workbooks: number; pairs: number } | null;
  swarm?: SwarmPaperStatus | undefined;
  note: string;
};

export type CentralIndexBatchLookupResponse = {
  schema: typeof CENTRAL_INDEX_SCHEMA;
  asOf: typeof CENTRAL_INDEX_AS_OF;
  scopeNote: string;
  attributionNote: string;
  excludeSource: string | null;
  queried: number;
  truncated: boolean;
  counts: {
    indexedInCentralIndex: number;
    withOtherAuditors: number;
    multiSourceConsensus: number;
    pubbugRechecked: number;
    withPubbugCases: number;
    scanPassedOnly: number;
    notIndexed: number;
  };
  results: CentralIndexLookupItem[];
};

type SnapshotLookupEntry = {
  doi: string;
  pmid: string;
  pmcid: string;
  title: string;
  journal: string;
  year: number;
};

function getSnapshotMetaMap(): Map<string, SnapshotLookupEntry> {
  return getProcessSingleton("central-index:snapshotMeta", () => {
    const map = new Map<string, SnapshotLookupEntry>();
    for (const paper of reportSnapshot().papers) {
      const entry: SnapshotLookupEntry = {
        doi: paper.doi,
        pmid: paper.pmid,
        pmcid: paper.pmcid,
        title: paper.title,
        journal: paper.journal,
        year: paper.year,
      };
      if (paper.doi) map.set(paper.doi.toLowerCase(), entry);
      if (paper.pmid) map.set("pmid:" + paper.pmid, entry);
      if (paper.pmcid) map.set(paper.pmcid.toLowerCase(), entry);
    }
    return map;
  });
}

export function normalizeLookupInput(raw: string): string {
  const trimmed = raw.trim();
  const stripped = trimmed
    .replace(
      /^https?:\/\/(?:(?:dx\.)?doi\.org\/|pubmed\.ncbi\.nlm\.nih\.gov\/|pmc\.ncbi\.nlm\.nih\.gov\/articles\/)/i,
      "",
    )
    .replace(/[?#].*$/, "")
    .replace(/[.,/]+$/, "");
  if (/^\d{5,9}$/.test(stripped)) return "PMID:" + stripped;
  if (/^pmc\d{4,9}$/i.test(stripped)) return stripped.toUpperCase();
  if (/^\d{4}\.\d{4,5}(?:v\d+)?$/i.test(stripped)) return "arXiv:" + stripped;
  return normalizeIdentifier(stripped);
}

function buildCaseIndex(cases: UnifiedCase[]) {
  const byKey = new Map<string, UnifiedCase[]>();
  const push = (key: string, item: UnifiedCase) => {
    const norm = key.toLowerCase();
    const list = byKey.get(norm);
    if (list) {
      if (!list.some((existing) => existing.slug === item.slug)) list.push(item);
    } else {
      byKey.set(norm, [item]);
    }
  };
  for (const c of cases) {
    if (c.doi) push(normalizeIdentifier(c.doi), c);
    if (c.pmid) push("pmid:" + c.pmid, c);
    if (c.pmcid) push(c.pmcid, c);
    for (const w of c.works) {
      if (w.doi) push(normalizeIdentifier(w.doi), c);
      if (w.pmid) push("pmid:" + w.pmid, c);
      if (w.pmcid) push(w.pmcid, c);
    }
  }
  return byKey;
}

function resolveExternalAndMeta(
  normalized: string,
  metaMap: Map<string, SnapshotLookupEntry>,
) {
  const lower = normalized.toLowerCase();
  const aliasKey = lower.replace(/^pmid-/, "pmid:").replace(/^pmcid-/, "");
  const initialMeta = metaMap.get(lower) ?? metaMap.get(aliasKey) ?? null;
  const ext =
    externalReports(normalized) ??
    (initialMeta?.doi ? externalReports(initialMeta.doi) : null) ??
    (initialMeta?.pmid ? externalReports("PMID:" + initialMeta.pmid) : null) ??
    (initialMeta?.pmcid ? externalReports(initialMeta.pmcid) : null);
  const snapMeta =
    (ext?.doi ? metaMap.get(ext.doi.toLowerCase()) : undefined) ??
    (ext?.pmid ? metaMap.get("pmid:" + ext.pmid) : undefined) ??
    (ext?.pmcid ? metaMap.get(ext.pmcid.toLowerCase()) : undefined) ??
    initialMeta;
  return { ext, snapMeta };
}

export function batchLookupCentralIndex(options: {
  identifiers: string[];
  excludeSource?: string | undefined;
  comm?: CommunitySnapshot | null | undefined;
  includeCases?: boolean | undefined;
  includeScans?: boolean | undefined;
  liveLeads?: SwarmLeadRecord[] | undefined;
  liveMissions?: VerificationMission[] | undefined;
}): CentralIndexBatchLookupResponse {
  const rawList = options.identifiers
    .map((value) => String(value ?? "").trim())
    .filter((value) => value.length >= 4 && value.length <= 300);

  const deduped: Array<{ query: string; normalized: string; key: string }> = [];
  const seen = new Set<string>();
  for (const raw of rawList) {
    if (deduped.length >= MAX_CENTRAL_LOOKUP_IDS) break;
    const normalized = normalizeLookupInput(raw);
    const key = normalized.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push({ query: raw, normalized, key });
  }

  const liveLeads = options.liveLeads ?? [];
  const liveLeadsByKey = new Map<string, SwarmLeadRecord[]>();
  const liveSourceNames = new Set<string>();
  const pushLiveLead = (k: string, lead: SwarmLeadRecord) => {
    const norm = k.toLowerCase();
    if (!norm) return;
    const bucket = liveLeadsByKey.get(norm);
    if (bucket) bucket.push(lead);
    else liveLeadsByKey.set(norm, [lead]);
  };
  for (const lead of liveLeads) {
    liveSourceNames.add(lead.source_name);
    if (lead.paper_key) pushLiveLead(lead.paper_key, lead);
    if (lead.doi) pushLiveLead(normalizeIdentifier(lead.doi), lead);
    if (lead.pmid) pushLiveLead("pmid:" + lead.pmid, lead);
    if (lead.pmcid) pushLiveLead(lead.pmcid, lead);
  }

  const now = Date.now();
  const missionsByKey = new Map<string, VerificationMission>();
  for (const m of options.liveMissions ?? []) {
    const fresh = expireStaleLeases(m, now);
    if (fresh.doi) {
      const k = normalizeIdentifier(fresh.doi).toLowerCase();
      if (!missionsByKey.has(k)) missionsByKey.set(k, fresh);
    }
  }

  const allSources = reportSnapshot().sources;
  const excludeSource =
    options.excludeSource &&
    (allSources.includes(options.excludeSource) ||
      liveSourceNames.has(options.excludeSource))
      ? options.excludeSource
      : null;

  const includeCases = options.includeCases !== false;
  const includeScans = options.includeScans !== false;
  const casesByKey = includeCases
    ? buildCaseIndex(unifiedCases(options.comm ?? null))
    : new Map<string, UnifiedCase[]>();
  const metaMap = getSnapshotMetaMap();

  const resolvedInputs = deduped.map((entry) => {
    const { ext, snapMeta } = resolveExternalAndMeta(entry.normalized, metaMap);
    return { entry, ext, snapMeta };
  });

  const scanMap = includeScans
    ? batchLookupPaperScans(
        resolvedInputs.map(({ entry, ext, snapMeta }) => {
          const pmidMatch = /^pmid:(\d{5,9})$/i.exec(entry.normalized);
          const pmcidMatch = /^(PMC\d{4,9})$/i.exec(entry.normalized);
          return {
            key: entry.key,
            raw: entry.query,
            doi:
              ext?.doi ||
              snapMeta?.doi ||
              (entry.normalized.startsWith("10.") ? entry.normalized : null),
            pmid: ext?.pmid || snapMeta?.pmid || pmidMatch?.[1] || null,
            pmcid:
              ext?.pmcid ||
              snapMeta?.pmcid ||
              pmcidMatch?.[1]?.toUpperCase() ||
              null,
          };
        }),
      )
    : new Map();

  let indexedInCentralIndex = 0;
  let withOtherAuditors = 0;
  let multiSourceConsensus = 0;
  let pubbugRechecked = 0;
  let withPubbugCases = 0;
  let scanPassedOnly = 0;
  let notIndexed = 0;

  const results: CentralIndexLookupItem[] = resolvedInputs.map(
    ({ entry, ext, snapMeta }) => {
      const lookupKeys = new Set<string>([entry.key]);
      if (ext?.doi) lookupKeys.add(normalizeIdentifier(ext.doi).toLowerCase());
      if (ext?.pmid) lookupKeys.add("pmid:" + ext.pmid);
      if (ext?.pmcid) lookupKeys.add(ext.pmcid.toLowerCase());
      if (snapMeta?.doi) {
        lookupKeys.add(normalizeIdentifier(snapMeta.doi).toLowerCase());
      }
      if (snapMeta?.pmid) lookupKeys.add("pmid:" + snapMeta.pmid);
      if (snapMeta?.pmcid) lookupKeys.add(snapMeta.pmcid.toLowerCase());

      const matchedCasesMap = new Map<string, UnifiedCase>();
      for (const k of lookupKeys) {
        const hits = casesByKey.get(k);
        if (!hits) continue;
        for (const hit of hits) {
          if (!matchedCasesMap.has(hit.slug)) matchedCasesMap.set(hit.slug, hit);
        }
      }
      const matchedCaseValues = [...matchedCasesMap.values()];
      const matchedCases: CentralIndexLookupCase[] = matchedCaseValues.map(
        (c) => ({
          caseId: c.caseId,
          slug: c.slug,
          status: c.status,
          epistemicClass: c.epistemicClass,
          title: c.title,
          url: c.canonicalUrl,
          packetUrl: `https://pubbug.org/api/v1/cases/${encodeURIComponent(c.caseId)}/packet`,
        }),
      );

      const matchedWork = matchedCaseValues
        .flatMap((c) => c.works)
        .find(
          (w) =>
            (w.doi && lookupKeys.has(normalizeIdentifier(w.doi).toLowerCase())) ||
            (w.pmid && lookupKeys.has("pmid:" + w.pmid)) ||
            (w.pmcid && lookupKeys.has(w.pmcid.toLowerCase())),
        );
      const primaryMatchedCase = matchedCaseValues.find(
        (c) =>
          (c.doi && lookupKeys.has(normalizeIdentifier(c.doi).toLowerCase())) ||
          (c.pmid && lookupKeys.has("pmid:" + c.pmid)) ||
          (c.pmcid && lookupKeys.has(c.pmcid.toLowerCase())),
      );

      const scanRecord = scanMap.get(entry.key) ?? null;
      const staticLinks: CentralIndexLink[] = (ext?.links ?? []).map((link) => ({
        source: link.source,
        detail: link.detail,
        topic: topicOfDetail(link.detail),
        url: link.url,
      }));
      const matchedLiveLeadsMap = new Map<string, SwarmLeadRecord>();
      for (const k of lookupKeys) {
        const hits = liveLeadsByKey.get(k);
        if (!hits) continue;
        for (const hit of hits) {
          const dedupeKey = hit.source_name + "\u0000" + hit.report_url;
          if (!matchedLiveLeadsMap.has(dedupeKey)) {
            matchedLiveLeadsMap.set(dedupeKey, hit);
          }
        }
      }
      const matchedLiveLeads = [...matchedLiveLeadsMap.values()];
      const seenLinks = new Set(
        staticLinks.map((l) => l.source + "\u0000" + l.url),
      );
      const links: CentralIndexLink[] = [...staticLinks];
      for (const liveLead of matchedLiveLeads) {
        const key = liveLead.source_name + "\u0000" + liveLead.report_url;
        if (seenLinks.has(key)) continue;
        seenLinks.add(key);
        links.push({
          source: liveLead.source_name,
          detail: liveLead.detail || CENTRAL_INDEX_TOPICS[normalizeFeedTopic(liveLead.topic, liveLead.detail)],
          topic: normalizeFeedTopic(liveLead.topic, liveLead.detail),
          url: liveLead.report_url,
        });
      }
      const sources = [...new Set(links.map((l) => l.source))].toSorted();
      const otherSources = excludeSource
        ? sources.filter((s) => s !== excludeSource)
        : sources;
      const alreadyCoveredByExcludedSource = Boolean(
        excludeSource && sources.includes(excludeSource),
      );
      const topics = [...new Set(links.map((l) => l.topic))].toSorted();
      const pubbugRecheck = ext?.recheck
        ? { title: ext.recheck.title, url: ext.recheck.url }
        : null;

      let matchedMission: VerificationMission | null = null;
      for (const k of lookupKeys) {
        const hit = missionsByKey.get(k);
        if (hit) {
          matchedMission = hit;
          break;
        }
      }
      const liveSwarmSources = [
        ...new Set(matchedLiveLeads.map((l) => l.source_name)),
      ].toSorted();
      const swarmStatus: SwarmPaperStatus | undefined =
        matchedMission || matchedLiveLeads.length > 0
          ? (() => {
              const q = matchedMission
                ? evaluateMissionQuorum(matchedMission)
                : null;
              return {
                mission_id: matchedMission?.mission_id ?? null,
                mission_state: q?.mission_state ?? "UNCLAIMED",
                active_blind_leases: q?.active_blind_leases ?? 0,
                finalized_count: q?.finalized_count ?? 0,
                represented_families: q?.represented_families ?? [],
                seeking_families: q?.seeking_families ?? [
                  "claude",
                  "openai",
                  "gemini",
                  "deepseek",
                  "human",
                ],
                needs_tie_breaker: q?.needs_tie_breaker ?? false,
                live_swarm_lead_count: matchedLiveLeads.length,
                live_swarm_sources: liveSwarmSources,
              };
            })()
          : undefined;

      const resolvedDoi =
        ext?.doi ||
        snapMeta?.doi ||
        matchedLiveLeads.find((l) => l.doi)?.doi ||
        (entry.normalized.startsWith("10.") ? entry.normalized : null) ||
        matchedWork?.doi ||
        primaryMatchedCase?.doi ||
        scanRecord?.doi ||
        null;
      const resolvedPmid =
        ext?.pmid ||
        snapMeta?.pmid ||
        matchedLiveLeads.find((l) => l.pmid)?.pmid ||
        matchedWork?.pmid ||
        primaryMatchedCase?.pmid ||
        scanRecord?.pmid ||
        null;
      const resolvedPmcid =
        ext?.pmcid ||
        snapMeta?.pmcid ||
        matchedLiveLeads.find((l) => l.pmcid)?.pmcid ||
        matchedWork?.pmcid ||
        primaryMatchedCase?.pmcid ||
        scanRecord?.pmcid ||
        null;
      const resolvedTitle =
        ext?.title ||
        snapMeta?.title ||
        matchedWork?.title ||
        primaryMatchedCase?.paperTitle ||
        scanRecord?.title ||
        null;
      const resolvedJournal =
        snapMeta?.journal ||
        matchedWork?.journal ||
        primaryMatchedCase?.journal ||
        scanRecord?.journal ||
        null;
      const resolvedYear =
        (snapMeta?.year && snapMeta.year > 0 ? snapMeta.year : null) ||
        (matchedWork?.year && matchedWork.year > 0 ? matchedWork.year : null) ||
        (primaryMatchedCase?.year && primaryMatchedCase.year > 0
          ? primaryMatchedCase.year
          : null) ||
        (scanRecord?.year && scanRecord.year > 0 ? scanRecord.year : null) ||
        null;

      const indexed = Boolean(ext) || matchedLiveLeads.length > 0;
      let statusSummary: CentralIndexStatusSummary;
      if (matchedCases.length > 0) {
        statusSummary = "pubbug_case";
      } else if (pubbugRecheck) {
        statusSummary = "pubbug_rechecked";
      } else if (sources.length >= 2) {
        statusSummary = "external_consensus";
      } else if (sources.length === 1) {
        statusSummary = "external_single_lead";
      } else if (scanRecord && scanRecord.passedSuitesCount > 0) {
        statusSummary = "scan_passed";
      } else {
        statusSummary = "not_indexed";
      }

      if (indexed) indexedInCentralIndex += 1;
      if (otherSources.length > 0) withOtherAuditors += 1;
      if (sources.length >= 2) multiSourceConsensus += 1;
      if (pubbugRecheck) pubbugRechecked += 1;
      if (matchedCases.length > 0) withPubbugCases += 1;
      if (statusSummary === "scan_passed") scanPassedOnly += 1;
      if (statusSummary === "not_indexed") notIndexed += 1;

      const note =
        matchedCases.length > 0
          ? `${matchedCases.length} PubBug ledger case(s) and ${links.length} external lead(s). Inspect primary evidence before acting.`
          : pubbugRecheck
            ? `Independently rechecked by PubBug (${pubbugRecheck.title}) with ${links.length} external lead(s).`
            : indexed
              ? `${links.length} attributed external lead(s) across ${sources.length} source(s); not yet rechecked by PubBug.`
              : scanRecord && scanRecord.passedSuitesCount > 0
                ? `No external audit leads indexed; ${scanRecord.passedSuitesCount} PubBug automated scan suite(s) passed on tested artifacts.`
                : "No central index entry or PubBug case found. Absence of a record is not a clean bill of health.";

      const paperTarget =
        resolvedDoi || (resolvedPmid ? "PMID:" + resolvedPmid : null);

      const item: CentralIndexLookupItem = {
        query: entry.query,
        normalizedId: entry.normalized,
        indexed,
        statusSummary,
        doi: resolvedDoi,
        pmid: resolvedPmid,
        pmcid: resolvedPmcid,
        title: resolvedTitle,
        journal: resolvedJournal,
        year: resolvedYear,
        paperUrl: paperTarget
          ? "https://pubbug.org" +
            paperLink(paperTarget) +
            (indexed ? "#external-reports" : "")
          : null,
        externalReportCount: links.length,
        sourceCount: sources.length,
        sources,
        otherSourceCount: otherSources.length,
        otherSources,
        alreadyCoveredByExcludedSource,
        topics,
        links,
        pubbugRecheck,
        pubbugCases: matchedCases,
        automatedScans: scanRecord
          ? {
              passedSuitesCount: scanRecord.passedSuitesCount,
              latestSuitesCount: scanRecord.latestSuitesCount,
              outdatedSuitesCount: scanRecord.outdatedSuitesCount,
              lastScannedAt: scanRecord.lastScannedAt ?? null,
            }
          : null,
        screening: ext?.screening ?? null,
        note,
      };
      if (swarmStatus) item.swarm = swarmStatus;
      return item;
    },
  );

  return {
    schema: CENTRAL_INDEX_SCHEMA,
    asOf: CENTRAL_INDEX_AS_OF,
    scopeNote: CENTRAL_INDEX_SCOPE_NOTE,
    attributionNote: CENTRAL_INDEX_ATTRIBUTION_NOTE,
    excludeSource,
    queried: deduped.length,
    truncated: rawList.length > MAX_CENTRAL_LOOKUP_IDS,
    counts: {
      indexedInCentralIndex,
      withOtherAuditors,
      multiSourceConsensus,
      pubbugRechecked,
      withPubbugCases,
      scanPassedOnly,
      notIndexed,
    },
    results,
  };
}

export type SourceComplementarityEntry = AuditorSourceMeta & {
  papers: number;
  links: number;
  sharePct: number;
  uniquePapers: number;
  sharedPapers: number;
  recheckedPapers: number;
  unrecheckedMultiSourcePapers: number;
};

export type PairwiseOverlapEntry = {
  sourceA: string;
  sourceB: string;
  sharedPapers: number;
  jaccardPct: number;
};

export type CentralIndexSummaryResponse = {
  schema: typeof CENTRAL_INDEX_SCHEMA;
  asOf: typeof CENTRAL_INDEX_AS_OF;
  snapshotUrl: string;
  scopeNote: string;
  attributionNote: string;
  totals: {
    papers: number;
    links: number;
    sources: number;
    recheckedPapers: number;
    unrecheckedPapers: number;
    multiSourcePapers: number;
    unrecheckedMultiSourcePapers: number;
    singleSourcePapers: number;
    twoSourcePapers: number;
    threeSourcePapers: number;
    fourPlusSourcePapers: number;
    ledgerOverlapPapers: number;
    screenedWorkbooks: number;
    screenedXmlArticles: number;
    screenedRngMatches: number;
  };
  sources: SourceComplementarityEntry[];
  pairwiseOverlaps: PairwiseOverlapEntry[];
  topics: Array<{
    key: CentralIndexTopicKey;
    label: string;
    papers: number;
    sharePct: number;
    href: string;
  }>;
  years: {
    recent: Array<{ year: number; papers: number }>;
    earlierCount: number;
    unknownCount: number;
    peakYear: number;
    peakPapers: number;
  };
  endpoints: {
    searchApi: string;
    batchLookupApi: string;
    queueApi: string;
    summaryApi: string;
    validateFeedApi: string;
    bulkGzipSnapshot: string;
    mcpEndpoint: string;
    auditorHub: string;
    directoryPage: string;
    greatAiAuditPage: string;
  };
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function getCentralIndexSummary(): CentralIndexSummaryResponse {
  return getProcessSingleton("central-index:summary", buildCentralIndexSummary);
}

function buildCentralIndexSummary(): CentralIndexSummaryResponse {
  const snap = reportSnapshot();
  const totalPapers = snap.papers.length;
  let totalLinks = 0;
  let recheckedPapers = 0;
  let singleSourcePapers = 0;
  let twoSourcePapers = 0;
  let threeSourcePapers = 0;
  let fourPlusSourcePapers = 0;
  let unrecheckedMultiSourcePapers = 0;

  const ledgerDois = new Set(
    STATIC_CASES.map((entry) => entry.doi.toLowerCase()).filter(Boolean),
  );
  let ledgerOverlapPapers = 0;

  const sourceBuckets = new Map<
    string,
    {
      papers: number;
      links: number;
      uniquePapers: number;
      sharedPapers: number;
      recheckedPapers: number;
      unrecheckedMultiSourcePapers: number;
    }
  >();
  const pairCounts = new Map<string, number>();
  const topicCounts = new Map<CentralIndexTopicKey, number>();
  const yearCounts = new Map<number, number>();
  let earlierCount = 0;
  let unknownCount = 0;

  for (const paper of snap.papers) {
    totalLinks += paper.links.length;
    const distinctSources = [
      ...new Set(paper.links.map((l) => l.source)),
    ].toSorted();
    const isRechecked = Boolean(paper.recheck);
    if (isRechecked) recheckedPapers += 1;
    if (paper.doi && ledgerDois.has(paper.doi.toLowerCase())) {
      ledgerOverlapPapers += 1;
    }

    if (distinctSources.length === 1) singleSourcePapers += 1;
    else if (distinctSources.length === 2) twoSourcePapers += 1;
    else if (distinctSources.length === 3) threeSourcePapers += 1;
    else if (distinctSources.length >= 4) fourPlusSourcePapers += 1;

    if (distinctSources.length >= 2 && !isRechecked) {
      unrecheckedMultiSourcePapers += 1;
    }

    for (const s of distinctSources) {
      const bucket = sourceBuckets.get(s) ?? {
        papers: 0,
        links: 0,
        uniquePapers: 0,
        sharedPapers: 0,
        recheckedPapers: 0,
        unrecheckedMultiSourcePapers: 0,
      };
      bucket.papers += 1;
      if (distinctSources.length === 1) bucket.uniquePapers += 1;
      else bucket.sharedPapers += 1;
      if (isRechecked) bucket.recheckedPapers += 1;
      if (distinctSources.length >= 2 && !isRechecked) {
        bucket.unrecheckedMultiSourcePapers += 1;
      }
      sourceBuckets.set(s, bucket);
    }
    for (const link of paper.links) {
      const bucket = sourceBuckets.get(link.source);
      if (bucket) bucket.links += 1;
    }

    for (let i = 0; i < distinctSources.length; i += 1) {
      const a = distinctSources[i];
      if (!a) continue;
      for (let j = i + 1; j < distinctSources.length; j += 1) {
        const b = distinctSources[j];
        if (!b) continue;
        const key = a + "\u0000" + b;
        pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
      }
    }

    const paperTopics = new Set(paper.links.map((l) => topicOfDetail(l.detail)));
    for (const t of paperTopics) {
      topicCounts.set(t, (topicCounts.get(t) ?? 0) + 1);
    }

    if (!paper.year || paper.year <= 0) unknownCount += 1;
    else if (paper.year < 2010) earlierCount += 1;
    else yearCounts.set(paper.year, (yearCounts.get(paper.year) ?? 0) + 1);
  }

  const sources: SourceComplementarityEntry[] = [...sourceBuckets.entries()]
    .map(([name, stats]) => {
      const meta = sourceMetadataFor(name);
      return {
        name: meta.name,
        homepage: meta.homepage,
        category: meta.category,
        focus: meta.focus,
        directoryHref: meta.directoryHref,
        papers: stats.papers,
        links: stats.links,
        sharePct: round1((stats.papers / Math.max(1, totalPapers)) * 100),
        uniquePapers: stats.uniquePapers,
        sharedPapers: stats.sharedPapers,
        recheckedPapers: stats.recheckedPapers,
        unrecheckedMultiSourcePapers: stats.unrecheckedMultiSourcePapers,
      };
    })
    .toSorted((a, b) => b.papers - a.papers || a.name.localeCompare(b.name));

  const pairwiseOverlaps: PairwiseOverlapEntry[] = [...pairCounts.entries()]
    .map(([key, sharedPapers]) => {
      const [sourceA = "", sourceB = ""] = key.split("\u0000");
      const countA = sourceBuckets.get(sourceA)?.papers ?? 0;
      const countB = sourceBuckets.get(sourceB)?.papers ?? 0;
      const union = Math.max(1, countA + countB - sharedPapers);
      return {
        sourceA,
        sourceB,
        sharedPapers,
        jaccardPct: round1((sharedPapers / union) * 100),
      };
    })
    .toSorted(
      (a, b) =>
        b.sharedPapers - a.sharedPapers ||
        a.sourceA.localeCompare(b.sourceA) ||
        a.sourceB.localeCompare(b.sourceB),
    );

  const topics = (
    Object.entries(CENTRAL_INDEX_TOPICS) as Array<[CentralIndexTopicKey, string]>
  )
    .map(([key, label]) => {
      const papers = topicCounts.get(key) ?? 0;
      return {
        key,
        label,
        papers,
        sharePct: round1((papers / Math.max(1, totalPapers)) * 100),
        href: "/investigations/rechecks?topic=" + key,
      };
    })
    .filter((entry) => entry.papers > 0)
    .toSorted((a, b) => b.papers - a.papers || a.key.localeCompare(b.key));

  const recent: Array<{ year: number; papers: number }> = [];
  let peakYear = 2010;
  let peakPapers = 0;
  for (let y = 2010; y <= 2026; y += 1) {
    const papers = yearCounts.get(y) ?? 0;
    recent.push({ year: y, papers });
    if (papers > peakPapers) {
      peakPapers = papers;
      peakYear = y;
    }
  }

  const multiSourcePapers =
    twoSourcePapers + threeSourcePapers + fourPlusSourcePapers;

  return {
    schema: CENTRAL_INDEX_SCHEMA,
    asOf: CENTRAL_INDEX_AS_OF,
    snapshotUrl,
    scopeNote: CENTRAL_INDEX_SCOPE_NOTE,
    attributionNote: CENTRAL_INDEX_ATTRIBUTION_NOTE,
    totals: {
      papers: totalPapers,
      links: totalLinks,
      sources: sources.length,
      recheckedPapers,
      unrecheckedPapers: totalPapers - recheckedPapers,
      multiSourcePapers,
      unrecheckedMultiSourcePapers,
      singleSourcePapers,
      twoSourcePapers,
      threeSourcePapers,
      fourPlusSourcePapers,
      ledgerOverlapPapers,
      screenedWorkbooks: scanTotals.tested,
      screenedXmlArticles: scanTotals.xml,
      screenedRngMatches: scanTotals.matched,
    },
    sources,
    pairwiseOverlaps,
    topics,
    years: {
      recent,
      earlierCount,
      unknownCount,
      peakYear,
      peakPapers,
    },
    endpoints: {
      searchApi: "https://pubbug.org/api/v1/index",
      batchLookupApi: "https://pubbug.org/api/v1/index/lookup",
      queueApi: "https://pubbug.org/api/v1/index/queue",
      summaryApi: "https://pubbug.org/api/v1/index/summary",
      validateFeedApi: "https://pubbug.org/api/v1/index/validate-feed",
      bulkGzipSnapshot: "https://pubbug.org/report-index",
      mcpEndpoint: "https://pubbug.org/api/mcp",
      auditorHub: "https://pubbug.org/investigations/auditors",
      directoryPage: "https://pubbug.org/investigations/rechecks",
      greatAiAuditPage: "https://pubbug.org/great-ai-audit",
    },
  };
}

export type CentralIndexQueueItem = ReportResults["items"][number] & {
  hasPubbugCase: boolean;
  screening: { article: boolean; workbooks: number; pairs: number } | null;
  paperRecordUrl: string;
};

export function getCentralIndexQueue(
  params: ReportParams,
  comm?: CommunitySnapshot | null,
) {
  const effectiveParams: ReportParams = {
    ...params,
    unrechecked: "1",
    sort: typeof params.sort === "string" && params.sort.trim() ? params.sort : "sources",
    minSources:
      typeof params.minSources === "string" && params.minSources.trim()
        ? params.minSources
        : "2",
    limit:
      typeof params.limit === "string" && params.limit.trim()
        ? params.limit
        : "25",
  };
  const results = searchReports(effectiveParams);
  const casesByKey = buildCaseIndex(unifiedCases(comm ?? null));
  const coverage = getCoverage().coverage;

  const items: CentralIndexQueueItem[] = results.items.map((item) => {
    const hasPubbugCase = Boolean(
      (item.doi && casesByKey.has(normalizeIdentifier(item.doi).toLowerCase())) ||
        (item.pmid && casesByKey.has("pmid:" + item.pmid)) ||
        (item.pmcid && casesByKey.has(item.pmcid.toLowerCase())),
    );
    const screening = item.doi ? (coverage[item.doi] ?? null) : null;
    const recordId = item.doi || (item.pmid ? "PMID:" + item.pmid : item.id);
    return {
      ...item,
      hasPubbugCase,
      screening,
      paperRecordUrl:
        "https://pubbug.org/api/paper-record/" + encodeURIComponent(recordId),
    };
  });

  return {
    schema: CENTRAL_INDEX_SCHEMA,
    asOf: CENTRAL_INDEX_AS_OF,
    scopeNote: CENTRAL_INDEX_SCOPE_NOTE,
    queueRule:
      "Un-rechecked papers ordered by distinct auditor consensus, then publication year. Start from primary source files before reading external reports.",
    filters: results.filters,
    page: results.page,
    pages: results.pages,
    pageSize: results.pageSize,
    total: results.total,
    counts: results.counts,
    items,
  };
}

export type AuditFeedItemInput = {
  doi?: string | undefined;
  pmid?: string | undefined;
  pmcid?: string | undefined;
  url?: string | undefined;
  source?: string | undefined;
  topic?: string | undefined;
  detail?: string | undefined;
  reviewState?: string | undefined;
  findingId?: string | undefined;
};

export type AuditFeedIssue = {
  index: number;
  field: string;
  message: string;
};

export type AuditFeedValidationResult = {
  schema: typeof AUDIT_FEED_SCHEMA;
  valid: boolean;
  source: string | null;
  homepage: string | null;
  license: string | null;
  generatedAt: string | null;
  truncated: boolean;
  summary: {
    totalItems: number;
    validItems: number;
    invalidItems: number;
    duplicateItems: number;
    uniquePapers: number;
    newPapersNotInIndex: number;
    overlappingPapersInIndex: number;
    pubbugRecheckedOverlap: number;
    pubbugCaseOverlap: number;
    noveltyPct: number;
  };
  overlapByExistingSource: Array<{ source: string; sharedPapers: number }>;
  topicBreakdown: Array<{ topic: CentralIndexTopicKey; items: number }>;
  issues: AuditFeedIssue[];
  sampleNormalizedLinks: Array<{
    identifier: string;
    source: string;
    topic: CentralIndexTopicKey;
    detail: string;
    url: string;
    alreadyInCentralIndex: boolean;
    existingSources: string[];
  }>;
  submissionNote: string;
};

const VALID_DOI_RE = /^10\.\d{4,9}\/\S+$/;
const VALID_PMID_RE = /^\d{5,9}$/;
const VALID_PMCID_RE = /^PMC\d{4,9}$/i;
const CANONICAL_TOPICS = new Set<string>(Object.keys(CENTRAL_INDEX_TOPICS));

export function normalizeFeedTopic(rawTopic?: string, rawDetail?: string): CentralIndexTopicKey {
  const lower = (rawTopic ?? "").trim().toLowerCase();
  if (CANONICAL_TOPICS.has(lower)) return lower as CentralIndexTopicKey;
  if (/rng|prng|random|seed|synth/.test(lower)) return "rng";
  if (/image|figure|blot|panel/.test(lower)) return "images";
  if (/repeat|duplicat|copy|spreadsheet|table_value/.test(lower)) return "repeated";
  if (/stat|math|calc|number|grim|p_val/.test(lower)) return "numbers";
  if (/deposit|meta|retract|record|file/.test(lower)) return "records";
  if (/reagent|cell|material|oligo|primer/.test(lower)) return "materials";
  if (rawDetail) return topicOfDetail(rawDetail);
  return "other";
}

export function parseRawFeedPayload(rawInput: string | Record<string, unknown>): {
  source: string | null;
  homepage: string | null;
  license: string | null;
  generatedAt: string | null;
  items: unknown[];
  parseError?: string;
} {
  if (typeof rawInput !== "string") {
    const items = Array.isArray(rawInput.items)
      ? rawInput.items
      : Array.isArray(rawInput.records)
        ? rawInput.records
        : [];
    return {
      source: typeof rawInput.source === "string" ? rawInput.source.trim() : null,
      homepage:
        typeof rawInput.homepage === "string" ? rawInput.homepage.trim() : null,
      license:
        typeof rawInput.license === "string" ? rawInput.license.trim() : null,
      generatedAt:
        typeof rawInput.generated_at === "string"
          ? rawInput.generated_at.trim()
          : typeof rawInput.generatedAt === "string"
            ? rawInput.generatedAt.trim()
            : null,
      items,
    };
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      source: null,
      homepage: null,
      license: null,
      generatedAt: null,
      items: [],
      parseError: "Empty feed payload. Provide a JSON object, JSON array, or NDJSON lines.",
    };
  }

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return {
          source: null,
          homepage: null,
          license: null,
          generatedAt: null,
          items: parsed,
        };
      }
      if (parsed && typeof parsed === "object") {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.items) || Array.isArray(obj.records)) {
          return parseRawFeedPayload(obj);
        }
        return {
          source: typeof obj.source === "string" ? obj.source.trim() : null,
          homepage: null,
          license: null,
          generatedAt: null,
          items: [obj],
        };
      }
    } catch {
      const lines = trimmed
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      const parsedLines: unknown[] = [];
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (!line) continue;
        try {
          parsedLines.push(JSON.parse(line));
        } catch {
          return {
            source: null,
            homepage: null,
            license: null,
            generatedAt: null,
            items: [],
            parseError: `Invalid JSON on NDJSON line ${i + 1}.`,
          };
        }
      }
      return {
        source: null,
        homepage: null,
        license: null,
        generatedAt: null,
        items: parsedLines,
      };
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const items: unknown[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    try {
      items.push(JSON.parse(line));
    } catch {
      return {
        source: null,
        homepage: null,
        license: null,
        generatedAt: null,
        items: [],
        parseError: `Invalid JSON on line ${i + 1}.`,
      };
    }
  }
  return { source: null, homepage: null, license: null, generatedAt: null, items };
}

export function validateAuditFeed(
  rawInput: string | Record<string, unknown>,
  options?: { comm?: CommunitySnapshot | null | undefined },
): AuditFeedValidationResult {
  const parsed = parseRawFeedPayload(rawInput);
  const issues: AuditFeedIssue[] = [];

  if (parsed.parseError) {
    issues.push({ index: -1, field: "payload", message: parsed.parseError });
  }
  if (parsed.homepage) {
    try {
      const u = new URL(parsed.homepage);
      if (u.protocol !== "https:") {
        issues.push({
          index: -1,
          field: "homepage",
          message: "homepage must use https://.",
        });
      }
    } catch {
      issues.push({
        index: -1,
        field: "homepage",
        message: "homepage is not a valid URL.",
      });
    }
  }

  const totalRaw = parsed.items.length;
  const truncated = totalRaw > MAX_FEED_ITEMS;
  const slice = parsed.items.slice(0, MAX_FEED_ITEMS);
  const casesByKey = buildCaseIndex(unifiedCases(options?.comm ?? null));
  const metaMap = getSnapshotMetaMap();

  let validItems = 0;
  let invalidItems = 0;
  let duplicateItems = 0;
  const seenLinkKeys = new Set<string>();
  const uniquePapers = new Map<
    string,
    {
      alreadyInIndex: boolean;
      existingSources: string[];
      rechecked: boolean;
      hasCase: boolean;
    }
  >();
  const topicCounts = new Map<CentralIndexTopicKey, number>();
  const sampleNormalizedLinks: AuditFeedValidationResult["sampleNormalizedLinks"] = [];

  for (let i = 0; i < slice.length; i += 1) {
    const raw = slice[i];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      invalidItems += 1;
      if (issues.length < 50) {
        issues.push({ index: i, field: "item", message: "Item must be a JSON object." });
      }
      continue;
    }
    const rec = raw as Record<string, unknown>;
    const rawDoi = typeof rec.doi === "string" ? rec.doi.trim() : "";
    const rawPmid =
      typeof rec.pmid === "string" || typeof rec.pmid === "number"
        ? String(rec.pmid).trim().replace(/^pmid\s*[:=]?\s*/i, "")
        : "";
    const rawPmcid = typeof rec.pmcid === "string" ? rec.pmcid.trim().toUpperCase() : "";
    const rawUrl = typeof rec.url === "string" ? rec.url.trim() : "";
    const rawSource =
      (typeof rec.source === "string" && rec.source.trim()) || parsed.source || "";
    const rawDetail = typeof rec.detail === "string" ? rec.detail.trim() : "";
    const rawTopic = typeof rec.topic === "string" ? rec.topic.trim() : "";
    const rawBody =
      typeof rec.body === "string"
        ? rec.body
        : typeof rec.report_text === "string"
          ? rec.report_text
          : "";

    let itemFailed = false;
    const recordIssue = (field: string, message: string) => {
      itemFailed = true;
      if (issues.length < 50) issues.push({ index: i, field, message });
    };

    const normDoi = rawDoi ? normalizeLookupInput(rawDoi).toLowerCase() : "";
    if (normDoi && !VALID_DOI_RE.test(normDoi)) {
      recordIssue("doi", `Invalid DOI "${rawDoi}".`);
    }
    if (rawPmid && !VALID_PMID_RE.test(rawPmid)) {
      recordIssue("pmid", `Invalid PMID "${rawPmid}".`);
    }
    if (rawPmcid && !VALID_PMCID_RE.test(rawPmcid)) {
      recordIssue("pmcid", `Invalid PMCID "${rawPmcid}".`);
    }
    if (!normDoi && !rawPmid && !rawPmcid) {
      recordIssue("identifier", "Provide at least one of doi, pmid, or pmcid.");
    }
    if (!rawSource) {
      recordIssue("source", "Provide a top-level or per-item source name.");
    }
    if (!rawUrl) {
      recordIssue("url", "Missing report url.");
    } else {
      try {
        const u = new URL(rawUrl);
        if (u.protocol !== "https:") {
          recordIssue("url", "Report url must use https://.");
        }
      } catch {
        recordIssue("url", `Invalid url "${rawUrl}".`);
      }
    }
    if (rawDetail.length > 240) {
      recordIssue("detail", "detail must be 240 characters or fewer (link registry stores labels, not report prose).");
    }
    if (rawBody.length > 0) {
      recordIssue("body", "Do not include report body text; submit identifiers, topic labels, and HTTPS links only.");
    }

    if (itemFailed) {
      invalidItems += 1;
      continue;
    }

    const paperKey = normDoi || (rawPmid ? "pmid:" + rawPmid : rawPmcid.toLowerCase());
    const dedupeKey = paperKey + "\u0000" + rawSource + "\u0000" + rawUrl;
    if (seenLinkKeys.has(dedupeKey)) {
      duplicateItems += 1;
      continue;
    }
    seenLinkKeys.add(dedupeKey);
    validItems += 1;

    const topic = normalizeFeedTopic(rawTopic, rawDetail);
    topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);

    const snapMeta =
      (normDoi ? metaMap.get(normDoi) : undefined) ??
      (rawPmid ? metaMap.get("pmid:" + rawPmid) : undefined) ??
      (rawPmcid ? metaMap.get(rawPmcid.toLowerCase()) : undefined) ??
      null;
    const ext =
      (normDoi ? externalReports(normDoi) : null) ??
      (rawPmid ? externalReports("PMID:" + rawPmid) : null) ??
      (rawPmcid ? externalReports(rawPmcid) : null) ??
      (snapMeta?.doi ? externalReports(snapMeta.doi) : null) ??
      (snapMeta?.pmid ? externalReports("PMID:" + snapMeta.pmid) : null) ??
      (snapMeta?.pmcid ? externalReports(snapMeta.pmcid) : null);

    const existingSources = ext
      ? [...new Set(ext.links.map((l) => l.source))].toSorted()
      : [];
    const resolvedCanonicalDoi =
      ext?.doi?.toLowerCase() || snapMeta?.doi?.toLowerCase() || normDoi;
    const resolvedCanonicalPmid = ext?.pmid || snapMeta?.pmid || rawPmid;
    const resolvedCanonicalPmcid =
      ext?.pmcid?.toLowerCase() ||
      snapMeta?.pmcid?.toLowerCase() ||
      rawPmcid.toLowerCase();
    const hasCase = Boolean(
      (resolvedCanonicalDoi && casesByKey.has(resolvedCanonicalDoi)) ||
        (resolvedCanonicalPmid &&
          casesByKey.has("pmid:" + resolvedCanonicalPmid)) ||
        (resolvedCanonicalPmcid && casesByKey.has(resolvedCanonicalPmcid)),
    );
    const canonicalPaperKey = resolvedCanonicalDoi || paperKey;
    if (!uniquePapers.has(canonicalPaperKey)) {
      uniquePapers.set(canonicalPaperKey, {
        alreadyInIndex: Boolean(ext),
        existingSources,
        rechecked: Boolean(ext?.recheck),
        hasCase,
      });
    }

    if (sampleNormalizedLinks.length < 15) {
      sampleNormalizedLinks.push({
        identifier: normDoi || (rawPmid ? "PMID:" + rawPmid : rawPmcid),
        source: rawSource,
        topic,
        detail: rawDetail || CENTRAL_INDEX_TOPICS[topic],
        url: rawUrl,
        alreadyInCentralIndex: Boolean(ext),
        existingSources,
      });
    }
  }

  let newPapersNotInIndex = 0;
  let overlappingPapersInIndex = 0;
  let pubbugRecheckedOverlap = 0;
  let pubbugCaseOverlap = 0;
  const overlapBySourceMap = new Map<string, number>();

  for (const info of uniquePapers.values()) {
    if (info.alreadyInIndex) {
      overlappingPapersInIndex += 1;
      for (const s of info.existingSources) {
        overlapBySourceMap.set(s, (overlapBySourceMap.get(s) ?? 0) + 1);
      }
    } else {
      newPapersNotInIndex += 1;
    }
    if (info.rechecked) pubbugRecheckedOverlap += 1;
    if (info.hasCase) pubbugCaseOverlap += 1;
  }

  const overlapByExistingSource = [...overlapBySourceMap.entries()]
    .map(([source, sharedPapers]) => ({ source, sharedPapers }))
    .toSorted(
      (a, b) => b.sharedPapers - a.sharedPapers || a.source.localeCompare(b.source),
    );

  const topicBreakdown = [...topicCounts.entries()]
    .map(([topic, items]) => ({ topic, items }))
    .toSorted((a, b) => b.items - a.items || a.topic.localeCompare(b.topic));

  const uniqueCount = uniquePapers.size;
  const noveltyPct =
    uniqueCount > 0 ? round1((newPapersNotInIndex / uniqueCount) * 100) : 0;

  return {
    schema: AUDIT_FEED_SCHEMA,
    valid: issues.length === 0 && validItems > 0,
    source: parsed.source,
    homepage: parsed.homepage,
    license: parsed.license,
    generatedAt: parsed.generatedAt,
    truncated,
    summary: {
      totalItems: slice.length,
      validItems,
      invalidItems,
      duplicateItems,
      uniquePapers: uniqueCount,
      newPapersNotInIndex,
      overlappingPapersInIndex,
      pubbugRecheckedOverlap,
      pubbugCaseOverlap,
      noveltyPct,
    },
    overlapByExistingSource,
    topicBreakdown,
    issues,
    sampleNormalizedLinks,
    submissionNote:
      "Validation runs in dry-run mode and stores nothing. To list your open HTTPS link feed in PubBug's central index, host it at a stable URL or open a PR to dnncha/pubbug updating scripts/external/ with your source attribution.",
  };
}

function escapeCsvCell(raw: string | number | boolean | null | undefined): string {
  const value = raw === null || raw === undefined ? "" : String(raw);
  const safe = /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
  if (/[",\r\n]/.test(safe)) {
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  return safe;
}

export function formatReportItemsNdjson(items: ReportResults["items"]): string {
  return items.map((item) => JSON.stringify(item)).join("\n") + (items.length ? "\n" : "");
}

export function formatReportItemsCsv(items: ReportResults["items"]): string {
  const header = [
    "id",
    "doi",
    "pmid",
    "pmcid",
    "title",
    "journal",
    "year",
    "authors",
    "source_count",
    "total_links",
    "sources",
    "topics",
    "recheck_url",
    "pubbug_url",
    "report_urls",
  ].join(",");
  const rows = items.map((item) => {
    const distinctSources = [...new Set(item.links.map((l) => l.source))].join("; ");
    const distinctTopics = [...new Set(item.links.map((l) => l.topic))].join("; ");
    const reportUrls = item.links.map((l) => l.url).join("; ");
    return [
      item.id,
      item.doi,
      item.pmid,
      item.pmcid,
      item.title,
      item.journal,
      item.year || "",
      item.authors,
      item.sources,
      item.total,
      distinctSources,
      distinctTopics,
      item.recheck?.url ?? "",
      "https://pubbug.org" + item.href,
      reportUrls,
    ]
      .map(escapeCsvCell)
      .join(",");
  });
  return [header, ...rows].join("\n") + "\n";
}

export function formatLookupResultsNdjson(items: CentralIndexLookupItem[]): string {
  return items.map((item) => JSON.stringify(item)).join("\n") + (items.length ? "\n" : "");
}

export function formatLookupResultsCsv(items: CentralIndexLookupItem[]): string {
  const header = [
    "query",
    "normalized_id",
    "indexed",
    "status_summary",
    "doi",
    "pmid",
    "pmcid",
    "title",
    "journal",
    "year",
    "source_count",
    "other_source_count",
    "sources",
    "topics",
    "pubbug_recheck_url",
    "pubbug_case_ids",
    "paper_url",
    "note",
  ].join(",");
  const rows = items.map((item) =>
    [
      item.query,
      item.normalizedId,
      item.indexed,
      item.statusSummary,
      item.doi ?? "",
      item.pmid ?? "",
      item.pmcid ?? "",
      item.title ?? "",
      item.journal ?? "",
      item.year ?? "",
      item.sourceCount,
      item.otherSourceCount,
      item.sources.join("; "),
      item.topics.join("; "),
      item.pubbugRecheck?.url ?? "",
      item.pubbugCases.map((c) => c.caseId).join("; "),
      item.paperUrl ?? "",
      item.note,
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return [header, ...rows].join("\n") + "\n";
}
