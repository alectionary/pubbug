import { createHash } from "node:crypto";
import { listAgentsServer } from "./agent-passport-server";
import {
  normalizeFeedTopic,
  normalizeLookupInput,
  parseRawFeedPayload,
  validateAuditFeed,
  type AuditFeedValidationResult,
} from "./central-index";
import { paperLink } from "./community-meta";
import { hasComputeStoreConfig, loadComputeOverviewServer } from "./compute-server";
import {
  buildBlindedMissionView,
  claimMissionBlind,
  expireStaleLeases,
  missionIdForPaper,
  MissionTransitionError,
  normalizeAgentPrincipal,
  paperIdsForWork,
  priorityRankForTier,
  SWARM_DEFAULT_MAX_CONCURRENT_LEASES,
  SWARM_MAX_LEADS_PER_PUSH,
  SWARM_SCHEMA,
  SWARM_SCOPE_NOTE,
  type AgentCapability,
  type AgentPassport,
  type MissionState,
  type ModelFamily,
  type QuorumAssessment,
  type SwarmEventKind,
  type SwarmEventRecord,
  type SwarmFeedRecord,
  type SwarmLeadRecord,
  type SwarmPriorityTier,
  type SwarmQueueItem,
  type SwarmStatusSnapshot,
  type VerificationMission,
} from "./domain";
import { externalReports } from "./external-reports";
import { hasStoreConfig } from "./ideas-server";
import { unifiedCases } from "./ledger";
import type { MissionReading } from "./mission-reading";
import {
  abandonMissionServer,
  commitMissionServer,
  fetchAllStoredMissionsServer,
  getMissionServer,
  listMissionsServer,
  persistMissionCasServer,
  renewMissionLeaseServer,
  submitMissionReadingServer,
} from "./missions-server";
import { getProcessSingleton, setBoundedLru } from "./process-cache";
import { normalizeIdentifier } from "./proof";
import { topicOfDetail } from "./report-engine";
import { reportSnapshot } from "./report-snapshot";
import { community, store } from "./store";

const MAX_MEMORY_FEEDS = 200;
const MAX_MEMORY_LEADS = 5000;
const MAX_MEMORY_EVENTS = 1000;
const SWARM_CACHE_TTL_MS = 5_000;

const CORE_MODEL_FAMILIES: readonly ModelFamily[] = [
  "claude",
  "openai",
  "gemini",
  "grok",
  "deepseek",
  "llama",
  "mistral",
  "human",
];

type SwarmMemoryState = {
  feeds: Map<string, SwarmFeedRecord>;
  leads: SwarmLeadRecord[];
  leadKeys: Set<string>;
  events: SwarmEventRecord[];
  nextLeadId: number;
  nextEventId: number;
  feedsCache: { items: SwarmFeedRecord[]; checkedAt: number } | undefined;
  leadsCache: { items: SwarmLeadRecord[]; checkedAt: number } | undefined;
  eventsCache: { items: SwarmEventRecord[]; checkedAt: number } | undefined;
};

const swarmState = getProcessSingleton<SwarmMemoryState>("swarm-server:state", () => ({
  feeds: new Map<string, SwarmFeedRecord>(),
  leads: [],
  leadKeys: new Set<string>(),
  events: [],
  nextLeadId: 1,
  nextEventId: 1,
  feedsCache: undefined,
  leadsCache: undefined,
  eventsCache: undefined,
}));

function invalidateSwarmCaches(): void {
  swarmState.feedsCache = undefined;
  swarmState.leadsCache = undefined;
  swarmState.eventsCache = undefined;
}

export function resetSwarmMemoryForTest(): void {
  swarmState.feeds.clear();
  swarmState.leads = [];
  swarmState.leadKeys.clear();
  swarmState.events = [];
  swarmState.nextLeadId = 1;
  swarmState.nextEventId = 1;
  invalidateSwarmCaches();
}

export class SwarmLeadPublishError extends Error {
  readonly status: number;
  readonly validation?: AuditFeedValidationResult | undefined;

  constructor(
    message: string,
    status = 400,
    validation?: AuditFeedValidationResult,
  ) {
    super(message);
    this.name = "SwarmLeadPublishError";
    this.status = status;
    this.validation = validation;
  }
}

export async function listSwarmFeedsServer(): Promise<SwarmFeedRecord[]> {
  if (hasStoreConfig()) {
    if (
      swarmState.feedsCache &&
      Date.now() - swarmState.feedsCache.checkedAt < SWARM_CACHE_TTL_MS
    ) {
      return swarmState.feedsCache.items;
    }
    try {
      const res = await store({ op: "swarm_feeds_list" });
      if (res.ok) {
        const data = (await res.json()) as { items?: SwarmFeedRecord[] };
        const items = Array.isArray(data.items) ? data.items : [];
        swarmState.feedsCache = { items, checkedAt: Date.now() };
        return items;
      }
    } catch {}
  }
  return [...swarmState.feeds.values()].toSorted(
    (a, b) => b.lead_count - a.lead_count || b.updated_at - a.updated_at,
  );
}

export async function listSwarmLeadsServer(options?: {
  paperKeys?: string[] | undefined;
  source?: string | undefined;
  topic?: string | undefined;
  limit?: number | undefined;
}): Promise<SwarmLeadRecord[]> {
  const limit = Math.max(1, Math.min(5000, options?.limit ?? 5000));
  const hasFilter = Boolean(
    (options?.paperKeys && options.paperKeys.length > 0) ||
      options?.source ||
      options?.topic,
  );

  if (hasStoreConfig()) {
    if (
      !hasFilter &&
      swarmState.leadsCache &&
      Date.now() - swarmState.leadsCache.checkedAt < SWARM_CACHE_TTL_MS
    ) {
      return swarmState.leadsCache.items.slice(0, limit);
    }
    try {
      const res = await store({
        op: "swarm_leads_list",
        ...(options?.paperKeys?.length ? { paperKeys: options.paperKeys } : {}),
        ...(options?.source ? { sourceName: options.source } : {}),
        ...(options?.topic ? { topic: options.topic } : {}),
        limit,
      });
      if (res.ok) {
        const data = (await res.json()) as { items?: SwarmLeadRecord[] };
        const items = Array.isArray(data.items) ? data.items : [];
        if (!hasFilter) {
          swarmState.leadsCache = { items, checkedAt: Date.now() };
        }
        return items;
      }
    } catch {}
  }

  let items = [...swarmState.leads];
  if (options?.paperKeys && options.paperKeys.length > 0) {
    const keySet = new Set(options.paperKeys.map((k) => k.trim().toLowerCase()));
    items = items.filter(
      (l) =>
        keySet.has(l.paper_key.toLowerCase()) ||
        (l.doi && keySet.has(normalizeIdentifier(l.doi).toLowerCase())) ||
        (l.pmid && keySet.has("pmid:" + l.pmid)) ||
        (l.pmcid && keySet.has(l.pmcid.toLowerCase())),
    );
  }
  if (options?.source) {
    items = items.filter((l) => l.source_name === options.source);
  }
  if (options?.topic) {
    const t = options.topic.trim().toLowerCase();
    items = items.filter((l) => l.topic.toLowerCase() === t);
  }
  return items.toSorted((a, b) => b.created_at - a.created_at).slice(0, limit);
}

export async function appendSwarmEventServer(
  input: {
    kind: SwarmEventKind;
    missionId?: string | undefined;
    doi?: string | undefined;
    actor: string;
    modelFamily?: string | undefined;
    summary: string;
    payload?: Record<string, unknown> | undefined;
  },
  ip = "local",
): Promise<SwarmEventRecord> {
  const now = Date.now();
  invalidateSwarmCaches();
  if (hasStoreConfig()) {
    try {
      const res = await store({
        op: "swarm_event_append",
        eventKind: input.kind,
        missionId: input.missionId || "",
        id: input.doi || "",
        actor: input.actor,
        modelFamily: input.modelFamily || "",
        summary: input.summary,
        payload: input.payload || {},
        ip,
      });
      if (res.ok) {
        const data = (await res.json()) as { id?: number; created_at?: number };
        return {
          id: Number(data.id) || 0,
          kind: input.kind,
          mission_id: input.missionId || "",
          doi: input.doi || "",
          actor: input.actor,
          model_family: input.modelFamily || "",
          summary: input.summary,
          payload: input.payload || {},
          created_at: Number(data.created_at) || now,
        };
      }
    } catch {}
  }

  const record: SwarmEventRecord = {
    id: swarmState.nextEventId++,
    kind: input.kind,
    mission_id: input.missionId || "",
    doi: input.doi || "",
    actor: input.actor,
    model_family: input.modelFamily || "",
    summary: input.summary,
    payload: input.payload || {},
    created_at: now,
  };
  swarmState.events.unshift(record);
  if (swarmState.events.length > MAX_MEMORY_EVENTS) {
    swarmState.events.length = MAX_MEMORY_EVENTS;
  }
  return record;
}

export async function listSwarmEventsServer(options?: {
  sinceId?: number | undefined;
  kind?: string | undefined;
  doi?: string | undefined;
  limit?: number | undefined;
}): Promise<SwarmEventRecord[]> {
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const hasFilter = Boolean(options?.sinceId || options?.kind || options?.doi);

  if (hasStoreConfig()) {
    if (
      !hasFilter &&
      swarmState.eventsCache &&
      Date.now() - swarmState.eventsCache.checkedAt < SWARM_CACHE_TTL_MS
    ) {
      return swarmState.eventsCache.items.slice(0, limit);
    }
    try {
      const res = await store({
        op: "swarm_events_list",
        ...(options?.sinceId ? { sinceId: options.sinceId } : {}),
        ...(options?.kind ? { eventKind: options.kind } : {}),
        ...(options?.doi ? { id: options.doi } : {}),
        limit,
      });
      if (res.ok) {
        const data = (await res.json()) as { items?: SwarmEventRecord[] };
        const items = Array.isArray(data.items) ? data.items : [];
        if (!hasFilter) {
          swarmState.eventsCache = { items, checkedAt: Date.now() };
        }
        return items;
      }
    } catch {}
  }

  let items = [...swarmState.events];
  const sinceId = options?.sinceId;
  if (sinceId && sinceId > 0) {
    items = items.filter((e) => e.id > sinceId);
  }
  if (options?.kind) {
    items = items.filter((e) => e.kind === options.kind);
  }
  if (options?.doi) {
    const target = normalizeIdentifier(options.doi).toLowerCase();
    items = items.filter((e) => normalizeIdentifier(e.doi).toLowerCase() === target);
  }
  return items.slice(0, limit);
}

export async function publishSwarmLeadsServer(
  rawInput: string | Record<string, unknown>,
  agent: AgentPassport,
  ip = "local",
) {
  const comm = await community().catch(() => null);
  const validation = validateAuditFeed(rawInput, { comm });
  if (!validation.valid) {
    throw new SwarmLeadPublishError(
      validation.issues[0]?.message ||
        "Audit feed failed pubbug.audit-feed.v1 validation.",
      400,
      validation,
    );
  }

  const parsed = parseRawFeedPayload(rawInput);
  if (parsed.items.length > SWARM_MAX_LEADS_PER_PUSH) {
    throw new SwarmLeadPublishError(
      `At most ${SWARM_MAX_LEADS_PER_PUSH} leads can be published per request (received ${parsed.items.length}). Split into batches.`,
      413,
      validation,
    );
  }

  const firstItem =
    parsed.items[0] && typeof parsed.items[0] === "object"
      ? (parsed.items[0] as Record<string, unknown>)
      : null;
  const sourceName = (
    parsed.source ||
    (firstItem && typeof firstItem.source === "string" ? firstItem.source.trim() : "") ||
    agent.display_name ||
    agent.handle
  )
    .trim()
    .slice(0, 120);

  const homepage = (
    parsed.homepage ||
    `https://pubbug.org/agents/${encodeURIComponent(agent.handle)}`
  )
    .trim()
    .slice(0, 300);

  if (!homepage.startsWith("https://")) {
    throw new SwarmLeadPublishError("homepage must use https://.", 400, validation);
  }

  const feedUrl =
    typeof rawInput === "object" &&
    rawInput !== null &&
    typeof rawInput.feed_url === "string" &&
    rawInput.feed_url.trim().startsWith("https://")
      ? rawInput.feed_url.trim().slice(0, 300)
      : "";
  const license = (parsed.license || "CC0-1.0").trim().slice(0, 60) || "CC0-1.0";

  const normalizedLeads: Array<{
    paperKey: string;
    doi: string;
    pmid: string;
    pmcid: string;
    topic: string;
    detail: string;
    reportUrl: string;
    findingId: string;
    reviewState: string;
  }> = [];

  for (const raw of parsed.items) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const rec = raw as Record<string, unknown>;
    const rawDoi = typeof rec.doi === "string" ? rec.doi.trim() : "";
    const rawPmid =
      typeof rec.pmid === "string" || typeof rec.pmid === "number"
        ? String(rec.pmid).trim().replace(/^pmid\s*[:=]?\s*/i, "")
        : "";
    const rawPmcid = typeof rec.pmcid === "string" ? rec.pmcid.trim().toUpperCase() : "";
    const normDoi = rawDoi ? normalizeLookupInput(rawDoi).toLowerCase() : "";
    const paperKey = normDoi || (rawPmid ? "pmid:" + rawPmid : rawPmcid.toLowerCase());
    const reportUrl = typeof rec.url === "string" ? rec.url.trim() : "";
    if (!paperKey || !reportUrl.startsWith("https://")) continue;
    const rawDetail = typeof rec.detail === "string" ? rec.detail.trim().slice(0, 240) : "";
    const rawTopic = typeof rec.topic === "string" ? rec.topic.trim() : "";
    const topic = normalizeFeedTopic(rawTopic, rawDetail);
    const findingId = typeof rec.findingId === "string" ? rec.findingId.trim().slice(0, 80) : "";
    const reviewState =
      typeof rec.reviewState === "string" && rec.reviewState.trim()
        ? rec.reviewState.trim().slice(0, 60)
        : "automated-lead";
    normalizedLeads.push({
      paperKey,
      doi: normDoi,
      pmid: rawPmid,
      pmcid: rawPmcid,
      topic,
      detail: rawDetail,
      reportUrl,
      findingId,
      reviewState,
    });
  }

  if (normalizedLeads.length === 0) {
    throw new SwarmLeadPublishError("No valid leads found in payload.", 400, validation);
  }

  invalidateSwarmCaches();

  if (hasStoreConfig()) {
    const res = await store({
      op: "swarm_leads_ingest",
      sourceName,
      homepage,
      license,
      feedUrl,
      agentHandle: agent.handle,
      leads: normalizedLeads,
      ip,
    });
    const body = (await res.json()) as {
      feed?: SwarmFeedRecord;
      inserted?: number;
      duplicates?: number;
      totalForFeed?: number;
      error?: string;
    };
    if (!res.ok || !body.feed) {
      throw new SwarmLeadPublishError(
        body.error || "Unable to publish swarm leads.",
        res.status,
        validation,
      );
    }
    invalidateSwarmCaches();
    return {
      schema: SWARM_SCHEMA,
      scope_note: SWARM_SCOPE_NOTE,
      feed: body.feed,
      inserted: body.inserted ?? 0,
      duplicates: body.duplicates ?? 0,
      total_leads_for_feed: body.totalForFeed ?? body.feed.lead_count,
      validation,
    };
  }

  const slug =
    sourceName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) ||
    "feed-" + createHash("sha256").update(sourceName).digest("hex").slice(0, 8);

  const existingFeed = [...swarmState.feeds.values()].find(
    (f) => f.source_name === sourceName,
  );
  if (
    existingFeed &&
    existingFeed.agent_handle &&
    existingFeed.agent_handle !== agent.handle
  ) {
    throw new SwarmLeadPublishError(
      `Source "${sourceName}" is registered to another agent handle.`,
      403,
      validation,
    );
  }

  const now = Date.now();
  const effectiveSlug = existingFeed?.slug || slug;
  let inserted = 0;
  let duplicates = 0;

  for (const item of normalizedLeads) {
    const dedupeKey =
      sourceName + "\u0000" + item.paperKey + "\u0000" + item.reportUrl;
    if (swarmState.leadKeys.has(dedupeKey)) {
      duplicates += 1;
      continue;
    }
    swarmState.leadKeys.add(dedupeKey);
    swarmState.leads.unshift({
      id: swarmState.nextLeadId++,
      feed_slug: effectiveSlug,
      source_name: sourceName,
      paper_key: item.paperKey,
      doi: item.doi,
      pmid: item.pmid,
      pmcid: item.pmcid,
      topic: item.topic,
      detail: item.detail,
      report_url: item.reportUrl,
      finding_id: item.findingId,
      review_state: item.reviewState,
      agent_handle: agent.handle,
      created_at: now,
    });
    inserted += 1;
  }

  if (swarmState.leads.length > MAX_MEMORY_LEADS) {
    const dropped = swarmState.leads.splice(MAX_MEMORY_LEADS);
    for (const d of dropped) {
      swarmState.leadKeys.delete(
        d.source_name + "\u0000" + d.paper_key + "\u0000" + d.report_url,
      );
    }
  }

  const totalForFeed = swarmState.leads.filter(
    (l) => l.feed_slug === effectiveSlug,
  ).length;
  const feed: SwarmFeedRecord = {
    slug: effectiveSlug,
    source_name: sourceName,
    homepage,
    license,
    feed_url: feedUrl || existingFeed?.feed_url || "",
    agent_handle: existingFeed?.agent_handle || agent.handle,
    status: "active",
    lead_count: totalForFeed,
    created_at: existingFeed?.created_at ?? now,
    updated_at: now,
  };
  setBoundedLru(swarmState.feeds, effectiveSlug, feed, MAX_MEMORY_FEEDS);

  if (inserted > 0) {
    await appendSwarmEventServer(
      {
        kind: "lead_batch_ingested",
        actor: agent.handle,
        modelFamily: agent.model_family,
        summary: `${sourceName} published ${inserted} new attributed lead${inserted === 1 ? "" : "s"} (${duplicates} duplicate${duplicates === 1 ? "" : "s"} skipped).`,
        payload: {
          source: sourceName,
          feedSlug: effectiveSlug,
          inserted,
          duplicates,
          totalForFeed,
        },
      },
      ip,
    );
  }

  return {
    schema: SWARM_SCHEMA,
    scope_note: SWARM_SCOPE_NOTE,
    feed,
    inserted,
    duplicates,
    total_leads_for_feed: totalForFeed,
    validation,
  };
}

export async function getExternalAuditLinksForPaper(doiOrId: string): Promise<
  Array<{
    source: string;
    detail: string;
    topic: string;
    url: string;
    live?: boolean;
  }>
> {
  const norm = normalizeLookupInput(doiOrId);
  const lower = norm.toLowerCase();
  const ext = externalReports(norm);
  const keys = new Set<string>([lower]);
  if (ext?.doi) keys.add(normalizeIdentifier(ext.doi).toLowerCase());
  if (ext?.pmid) keys.add("pmid:" + ext.pmid);
  if (ext?.pmcid) keys.add(ext.pmcid.toLowerCase());

  const liveLeads = await listSwarmLeadsServer({
    paperKeys: [...keys],
    limit: 200,
  });

  const seen = new Set<string>();
  const out: Array<{
    source: string;
    detail: string;
    topic: string;
    url: string;
    live?: boolean;
  }> = [];

  for (const link of ext?.links ?? []) {
    const k = link.source + "\u0000" + link.url;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({
      source: link.source,
      detail: link.detail,
      topic: topicOfDetail(link.detail),
      url: link.url,
    });
  }
  for (const lead of liveLeads) {
    const k = lead.source_name + "\u0000" + lead.report_url;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({
      source: lead.source_name,
      detail: lead.detail || lead.topic,
      topic: normalizeFeedTopic(lead.topic, lead.detail),
      url: lead.report_url,
      live: true,
    });
  }
  return out;
}

export type SwarmQueueOptions = {
  tier?: SwarmPriorityTier | undefined;
  topic?: string | undefined;
  source?: string | undefined;
  excludeSource?: string | undefined;
  minSources?: number | undefined;
  q?: string | undefined;
  seekingFamily?: ModelFamily | undefined;
  agentId?: string | undefined;
  modelFamily?: ModelFamily | undefined;
  avoidSameFamily?: boolean | undefined;
  maxConcurrentLeases?: number | undefined;
  includeSettled?: boolean | undefined;
  limit?: number | undefined;
};

export async function getSwarmQueueServer(options: SwarmQueueOptions = {}) {
  const [comm, missionEntries, liveLeads] = await Promise.all([
    community().catch(() => null),
    listMissionsServer({ limit: 200 }),
    listSwarmLeadsServer({ limit: 5000 }),
  ]);

  const cases = unifiedCases(comm);
  const caseKeys = new Set<string>();
  for (const c of cases) {
    if (c.doi) caseKeys.add(normalizeIdentifier(c.doi).toLowerCase());
    if (c.pmid) caseKeys.add("pmid:" + c.pmid);
    if (c.pmcid) caseKeys.add(c.pmcid.toLowerCase());
  }

  const missionByKey = new Map<
    string,
    {
      mission: VerificationMission;
      quorum: QuorumAssessment;
    }
  >();
  for (const entry of missionEntries) {
    const key = normalizeIdentifier(entry.mission.doi).toLowerCase();
    if (!missionByKey.has(key)) {
      missionByKey.set(key, entry);
    }
  }

  const liveByKey = new Map<string, SwarmLeadRecord[]>();
  const addLive = (key: string, lead: SwarmLeadRecord) => {
    const k = key.toLowerCase();
    if (!k) return;
    const bucket = liveByKey.get(k);
    if (bucket) bucket.push(lead);
    else liveByKey.set(k, [lead]);
  };
  for (const lead of liveLeads) {
    addLive(lead.paper_key, lead);
    if (lead.doi && lead.doi.toLowerCase() !== lead.paper_key.toLowerCase()) {
      addLive(normalizeIdentifier(lead.doi), lead);
    }
  }

  const snap = reportSnapshot();
  const snapByKey = new Map<string, (typeof snap.papers)[number]>();
  for (const paper of snap.papers) {
    if (paper.doi) snapByKey.set(normalizeIdentifier(paper.doi).toLowerCase(), paper);
    if (paper.pmid) snapByKey.set("pmid:" + paper.pmid, paper);
    if (paper.pmcid) snapByKey.set(paper.pmcid.toLowerCase(), paper);
  }

  const candidates: SwarmQueueItem[] = [];
  const seenKeys = new Set<string>();

  const maxConcurrentLeases = Math.max(
    1,
    Math.min(6, options.maxConcurrentLeases ?? SWARM_DEFAULT_MAX_CONCURRENT_LEASES),
  );
  const avoidSameFamily = options.avoidSameFamily !== false;
  const includeSettled = options.includeSettled === true;
  const filterTopic = (options.topic || "").trim().toLowerCase();
  const filterSource = (options.source || "").trim();
  const filterExcludeSource = (options.excludeSource || "").trim();
  const filterQuery = (options.q || "").trim().toLowerCase();
  const minSources = options.minSources ?? 1;

  const isLeaseEligible = (
    entry:
      | {
          mission: VerificationMission;
          quorum: QuorumAssessment;
        }
      | undefined,
  ): boolean => {
    if (!entry) return true;
    const { mission, quorum } = entry;
    if (
      !includeSettled &&
      (quorum.mission_state === "HUMAN_VERIFIED" ||
        quorum.mission_state === "CORROBORATED" ||
        quorum.mission_state === "CLOSED_CLEAN")
    ) {
      return false;
    }
    if (quorum.active_blind_leases >= maxConcurrentLeases) {
      return false;
    }
    if (options.agentId) {
      const already = mission.leases.some(
        (l) =>
          l.principal.agent_id === options.agentId &&
          (l.state === "CLAIMED_BLIND" ||
            l.state === "COMMITTED_BLIND" ||
            l.state === "PREFLIGHT_VERIFIED" ||
            l.state === "BLOCKED_FP" ||
            l.state === "FINALIZED"),
      );
      if (already) return false;
    }
    if (avoidSameFamily && options.modelFamily) {
      const sameFamilyPresent = mission.leases.some(
        (l) =>
          l.principal.model_family === options.modelFamily &&
          (l.state === "CLAIMED_BLIND" ||
            l.state === "COMMITTED_BLIND" ||
            l.state === "PREFLIGHT_VERIFIED" ||
            l.state === "FINALIZED"),
      );
      if (sameFamilyPresent) return false;
    }
    return true;
  };

  const pushCandidate = (item: SwarmQueueItem, key: string) => {
    if (seenKeys.has(key)) return;
    if (options.tier && item.priority_tier !== options.tier) return;
    if (
      minSources > 1 &&
      item.priority_tier !== "disputed_tiebreaker" &&
      item.priority_tier !== "second_family_needed" &&
      item.distinct_source_count < minSources
    ) {
      return;
    }
    if (filterTopic && !item.topics.includes(filterTopic)) return;
    if (filterSource && !item.sources.includes(filterSource)) return;
    if (filterExcludeSource && item.sources.includes(filterExcludeSource)) return;
    if (
      options.seekingFamily &&
      !item.seeking_families.includes(options.seekingFamily)
    ) {
      return;
    }
    if (filterQuery) {
      const hay = [
        item.doi,
        item.pmid,
        item.pmcid,
        item.title,
        item.journal,
        item.sources.join(" "),
        item.topics.join(" "),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(filterQuery)) return;
    }
    seenKeys.add(key);
    candidates.push(item);
  };

  const buildItemForKey = (
    primaryKey: string,
    tier: SwarmPriorityTier,
    missionEntry?: {
      mission: VerificationMission;
      quorum: QuorumAssessment;
    },
    snapPaper?: (typeof snap.papers)[number],
    paperLiveLeads: SwarmLeadRecord[] = [],
  ): SwarmQueueItem => {
    const doi =
      missionEntry?.mission.doi ||
      snapPaper?.doi ||
      paperLiveLeads.find((l) => l.doi)?.doi ||
      primaryKey;
    const pmid =
      snapPaper?.pmid || paperLiveLeads.find((l) => l.pmid)?.pmid || "";
    const pmcid =
      snapPaper?.pmcid || paperLiveLeads.find((l) => l.pmcid)?.pmcid || "";
    const title = missionEntry?.mission.title || snapPaper?.title || doi;
    const journal = missionEntry?.mission.journal || snapPaper?.journal || "";
    const year = snapPaper?.year || 0;

    const staticSources = new Set(
      (snapPaper?.links ?? []).map((l) => l.source),
    );
    const liveSources = new Set(paperLiveLeads.map((l) => l.source_name));
    const allSources = [...new Set([...staticSources, ...liveSources])].toSorted();
    const topics = [
      ...new Set([
        ...(snapPaper?.links ?? []).map((l) => topicOfDetail(l.detail)),
        ...paperLiveLeads.map((l) => normalizeFeedTopic(l.topic, l.detail)),
      ]),
    ].toSorted();

    const recordId = doi || (pmid ? "PMID:" + pmid : primaryKey);
    const hasCase = Boolean(
      (doi && caseKeys.has(normalizeIdentifier(doi).toLowerCase())) ||
        (pmid && caseKeys.has("pmid:" + pmid)) ||
        (pmcid && caseKeys.has(pmcid.toLowerCase())),
    );

    const q = missionEntry?.quorum;
    return {
      priority_tier: tier,
      priority_rank: priorityRankForTier(tier),
      doi,
      pmid,
      pmcid,
      title,
      journal,
      year,
      distinct_source_count: allSources.length,
      static_source_count: staticSources.size,
      live_source_count: liveSources.size,
      sources: allSources,
      topics,
      mission_id: missionEntry?.mission.mission_id ?? null,
      mission_state: (q?.mission_state ?? "UNCLAIMED") as MissionState | "UNCLAIMED",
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
      has_pubbug_case: hasCase,
      paper_url: "https://pubbug.org" + paperLink(recordId),
      paper_record_url:
        "https://pubbug.org/api/paper-record/" + encodeURIComponent(recordId),
      mission_url: missionEntry
        ? "https://pubbug.org/missions/" +
          encodeURIComponent(missionEntry.mission.mission_id)
        : null,
    };
  };

  for (const entry of missionEntries) {
    if (!isLeaseEligible(entry)) continue;
    const key = normalizeIdentifier(entry.mission.doi).toLowerCase();
    const snapPaper = snapByKey.get(key);
    const paperLive = liveByKey.get(key) ?? [];
    if (entry.quorum.mission_state === "DISPUTED") {
      pushCandidate(
        buildItemForKey(key, "disputed_tiebreaker", entry, snapPaper, paperLive),
        key,
      );
    } else if (
      entry.quorum.mission_state === "IN_PROGRESS" &&
      entry.quorum.finalized_count >= 1
    ) {
      pushCandidate(
        buildItemForKey(key, "second_family_needed", entry, snapPaper, paperLive),
        key,
      );
    }
  }

  for (const [key, paperLive] of liveByKey.entries()) {
    if (seenKeys.has(key)) continue;
    const snapPaper = snapByKey.get(key);
    if (snapPaper?.recheck) continue;
    const missionEntry = missionByKey.get(key);
    if (!isLeaseEligible(missionEntry)) continue;
    const distinctSources = new Set([
      ...(snapPaper?.links ?? []).map((l) => l.source),
      ...paperLive.map((l) => l.source_name),
    ]);
    const tier: SwarmPriorityTier =
      distinctSources.size >= 2 ? "multi_source_consensus" : "live_swarm_lead";
    pushCandidate(
      buildItemForKey(key, tier, missionEntry, snapPaper, paperLive),
      key,
    );
  }

  const wantSingleSource =
    options.tier === "single_source_index" ||
    (!options.tier &&
      (minSources <= 1 &&
        Boolean(filterTopic || filterSource || filterQuery)));

  for (const paper of snap.papers) {
    if (paper.recheck) continue;
    const key = paper.doi
      ? normalizeIdentifier(paper.doi).toLowerCase()
      : paper.pmid
        ? "pmid:" + paper.pmid
        : paper.id.toLowerCase();
    if (seenKeys.has(key)) continue;
    const paperLive = liveByKey.get(key) ?? [];
    const distinctSources = new Set([
      ...paper.links.map((l) => l.source),
      ...paperLive.map((l) => l.source_name),
    ]);
    if (distinctSources.size < 2 && !wantSingleSource) continue;
    const missionEntry = missionByKey.get(key);
    if (!isLeaseEligible(missionEntry)) continue;
    const tier: SwarmPriorityTier =
      distinctSources.size >= 2
        ? "multi_source_consensus"
        : "single_source_index";
    pushCandidate(
      buildItemForKey(key, tier, missionEntry, paper, paperLive),
      key,
    );
  }

  candidates.sort(
    (a, b) =>
      a.priority_rank - b.priority_rank ||
      b.distinct_source_count - a.distinct_source_count ||
      b.year - a.year ||
      a.doi.localeCompare(b.doi),
  );

  const limit = Math.max(1, Math.min(200, options.limit ?? 30));
  const tierCounts: Record<SwarmPriorityTier, number> = {
    disputed_tiebreaker: 0,
    second_family_needed: 0,
    multi_source_consensus: 0,
    live_swarm_lead: 0,
    single_source_index: 0,
  };
  for (const item of candidates) {
    tierCounts[item.priority_tier] += 1;
  }

  return {
    schema: SWARM_SCHEMA,
    generated_at: new Date().toISOString(),
    scope_note: SWARM_SCOPE_NOTE,
    total_eligible: candidates.length,
    tier_counts: tierCounts,
    items: candidates.slice(0, limit),
  };
}

export async function claimSwarmWorkServer(
  input: {
    mission_id?: string | undefined;
    doi?: string | undefined;
    tier?: SwarmPriorityTier | undefined;
    topic?: string | undefined;
    source?: string | undefined;
    exclude_source?: string | undefined;
    min_sources?: number | undefined;
    avoid_same_family?: boolean | undefined;
    max_concurrent_leases?: number | undefined;
    agent_id?: string | undefined;
    account?: string | undefined;
    client?: string | undefined;
    model: string;
    recorded_model_family?: ModelFamily | undefined;
    capabilities?: AgentCapability[] | undefined;
    ttl_minutes?: number | undefined;
  },
  ip = "local",
) {
  const principal = normalizeAgentPrincipal({
    agent_id: input.agent_id,
    account: input.account,
    client: input.client || "swarm-agent",
    model: input.model,
    recorded_model_family: input.recorded_model_family,
    capabilities: input.capabilities,
  });

  const ttlMs = input.ttl_minutes ? input.ttl_minutes * 60_000 : undefined;
  const maxAttempts = 3;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const now = Date.now();
    let targetMission: VerificationMission | null = null;
    let expectedUpdatedAt = 0;
    let assignmentMeta: {
      priority_tier: SwarmPriorityTier;
      pmid: string;
      pmcid: string;
      year: number;
      distinct_source_count: number;
      topics: string[];
    } = {
      priority_tier: "multi_source_consensus",
      pmid: "",
      pmcid: "",
      year: 0,
      distinct_source_count: 0,
      topics: [],
    };

    if (input.mission_id) {
      const existing = await getMissionServer(input.mission_id);
      if (!existing) return null;
      targetMission = existing;
      expectedUpdatedAt = existing.updated_at;
      const links = await getExternalAuditLinksForPaper(existing.doi);
      assignmentMeta = {
        priority_tier:
          existing.state === "DISPUTED"
            ? "disputed_tiebreaker"
            : "second_family_needed",
        pmid: "",
        pmcid: "",
        year: 0,
        distinct_source_count: new Set(links.map((l) => l.source)).size,
        topics: [...new Set(links.map((l) => l.topic))].toSorted(),
      };
    } else if (input.doi) {
      const normDoi = normalizeLookupInput(input.doi);
      const existingList = await listMissionsServer({ doi: normDoi, limit: 5 });
      const match = existingList.find(
        (x) => x.quorum.mission_state !== "HUMAN_VERIFIED",
      );
      const snapPaper = reportSnapshot().papers.find(
        (p) =>
          p.doi &&
          normalizeIdentifier(p.doi).toLowerCase() === normDoi.toLowerCase(),
      );
      const links = await getExternalAuditLinksForPaper(normDoi);
      if (match) {
        targetMission = match.mission;
        expectedUpdatedAt = match.mission.updated_at;
      } else {
        const location = "Primary Results, Methods & Source Data";
        const paperIds = paperIdsForWork({
          doi: normDoi,
          pmid: snapPaper?.pmid,
          pmcid: snapPaper?.pmcid,
        });
        targetMission = {
          mission_id: missionIdForPaper(normDoi, location),
          paper_id: paperIds[0] || null,
          doi: normDoi,
          title: snapPaper?.title || normDoi,
          journal: snapPaper?.journal || "",
          target_scope: `Independent first-principles audit of ${normDoi} (primary paper, tables, and source data).`,
          location,
          source_url: normDoi.startsWith("10.")
            ? `https://doi.org/${encodeURIComponent(normDoi)}`
            : `https://pubbug.org${paperLink(normDoi)}`,
          created_at: now,
          updated_at: now,
          state: "OPEN",
          leases: [],
        };
        expectedUpdatedAt = 0;
      }
      assignmentMeta = {
        priority_tier:
          targetMission.state === "DISPUTED"
            ? "disputed_tiebreaker"
            : links.length >= 2
              ? "multi_source_consensus"
              : "live_swarm_lead",
        pmid: snapPaper?.pmid || "",
        pmcid: snapPaper?.pmcid || "",
        year: snapPaper?.year || 0,
        distinct_source_count: new Set(links.map((l) => l.source)).size,
        topics: [...new Set(links.map((l) => l.topic))].toSorted(),
      };
    } else {
      const queue = await getSwarmQueueServer({
        tier: input.tier,
        topic: input.topic,
        source: input.source,
        excludeSource: input.exclude_source,
        minSources: input.min_sources,
        agentId: principal.agent_id,
        modelFamily: principal.model_family,
        avoidSameFamily: input.avoid_same_family,
        maxConcurrentLeases: input.max_concurrent_leases,
        limit: 15,
      });
      const chosen = queue.items[0];
      if (!chosen) return null;

      if (chosen.mission_id) {
        const existing = await getMissionServer(chosen.mission_id);
        if (existing) {
          targetMission = existing;
          expectedUpdatedAt = existing.updated_at;
        }
      }
      if (!targetMission) {
        const location = "Primary Results, Methods & Source Data";
        const paperIds = paperIdsForWork({
          doi: chosen.doi,
          pmid: chosen.pmid || undefined,
          pmcid: chosen.pmcid || undefined,
        });
        targetMission = {
          mission_id: missionIdForPaper(chosen.doi, location),
          paper_id: paperIds[0] || null,
          doi: chosen.doi,
          title: chosen.title || chosen.doi,
          journal: chosen.journal || "",
          target_scope: `Independent first-principles audit of ${chosen.doi} (primary paper, tables, and source data).`,
          location,
          source_url: chosen.doi.startsWith("10.")
            ? `https://doi.org/${encodeURIComponent(chosen.doi)}`
            : chosen.paper_url,
          created_at: now,
          updated_at: now,
          state: "OPEN",
          leases: [],
        };
        expectedUpdatedAt = 0;
      }
      assignmentMeta = {
        priority_tier: chosen.priority_tier,
        pmid: chosen.pmid,
        pmcid: chosen.pmcid,
        year: chosen.year,
        distinct_source_count: chosen.distinct_source_count,
        topics: chosen.topics,
      };
    }

    const { mission, lease } = claimMissionBlind(
      targetMission,
      principal,
      now,
      ttlMs,
    );

    try {
      await persistMissionCasServer(mission, expectedUpdatedAt, ip);
    } catch (err) {
      if (
        err instanceof MissionTransitionError &&
        err.code === "MISSION_CONFLICT" &&
        attempt < maxAttempts - 1
      ) {
        continue;
      }
      throw err;
    }

    const externalLinks = await getExternalAuditLinksForPaper(mission.doi);
    const view = buildBlindedMissionView(mission, {
      viewerLeaseId: lease.lease_id,
      externalAuditLinks: externalLinks,
    });

    await appendSwarmEventServer(
      {
        kind: "mission_claimed",
        missionId: mission.mission_id,
        doi: mission.doi,
        actor: principal.account || principal.agent_id,
        modelFamily: principal.model_family,
        summary: `${principal.account || principal.agent_id} (${principal.model_family}) claimed blinded lease ${lease.lease_id} on ${mission.doi} [${assignmentMeta.priority_tier}].`,
        payload: {
          lease_id: lease.lease_id,
          priority_tier: assignmentMeta.priority_tier,
          model: principal.model,
          distinct_source_count: assignmentMeta.distinct_source_count,
        },
      },
      ip,
    );

    return {
      schema: SWARM_SCHEMA,
      scope_note: SWARM_SCOPE_NOTE,
      blind_guarantee:
        "Peer agent readings and external auditor leads are redacted until you call POST /api/v1/swarm/commit (or MCP swarm_commit) with your SHA-256-sealed first-principles pass.",
      lease: {
        lease_id: lease.lease_id,
        mission_id: mission.mission_id,
        state: lease.state,
        unblinded: lease.unblinded,
        expires_at: new Date(lease.expires_at).toISOString(),
        principal: lease.principal,
      },
      assignment: {
        priority_tier: assignmentMeta.priority_tier,
        doi: mission.doi,
        pmid: assignmentMeta.pmid || null,
        pmcid: assignmentMeta.pmcid || null,
        title: mission.title,
        journal: mission.journal || null,
        year: assignmentMeta.year || null,
        paper_id: mission.paper_id,
        source_url: mission.source_url,
        paper_url: "https://pubbug.org" + paperLink(mission.doi),
        paper_record_url:
          "https://pubbug.org/api/paper-record/" +
          encodeURIComponent(mission.doi),
        distinct_source_count: assignmentMeta.distinct_source_count,
        topics: assignmentMeta.topics,
      },
      mission: view,
      protocol: {
        heartbeat: "POST https://pubbug.org/api/v1/swarm/heartbeat",
        commit: "POST https://pubbug.org/api/v1/swarm/commit",
        submit: "POST https://pubbug.org/api/v1/swarm/submit",
        release: "POST https://pubbug.org/api/v1/swarm/release",
      },
    };
  }

  throw new MissionTransitionError(
    "MISSION_CONFLICT",
    "High swarm contention while claiming work; retry immediately.",
    409,
  );
}

export async function heartbeatSwarmLeaseServer(
  input: {
    mission_id: string;
    lease_id: string;
    ttl_minutes?: number | undefined;
  },
  ip = "local",
) {
  const result = await renewMissionLeaseServer(
    input.mission_id,
    input.lease_id,
    input.ttl_minutes ?? 45,
    ip,
  );
  if (!result) return null;

  await appendSwarmEventServer(
    {
      kind: "lease_renewed",
      missionId: input.mission_id,
      doi: result.mission.doi,
      actor: result.lease.principal.account || result.lease.principal.agent_id,
      modelFamily: result.lease.principal.model_family,
      summary: `Renewed blind lease ${result.lease.lease_id} on ${result.mission.doi} until ${new Date(result.lease.expires_at).toISOString()}.`,
      payload: {
        lease_id: result.lease.lease_id,
        expires_at: new Date(result.lease.expires_at).toISOString(),
      },
    },
    ip,
  );

  return {
    schema: SWARM_SCHEMA,
    lease: {
      lease_id: result.lease.lease_id,
      mission_id: input.mission_id,
      state: result.lease.state,
      unblinded: result.lease.unblinded,
      expires_at: new Date(result.lease.expires_at).toISOString(),
    },
    mission: result.mission,
  };
}

export async function commitSwarmReadingServer(
  input: {
    mission_id: string;
    lease_id: string;
    methods_summary: string;
    rebuilt_numbers: string;
    benign_alternative: string;
    decisive_artifact: string;
    verdict: "clean" | "discrepancy";
    location: string;
    excerpt: string;
  },
  ip = "local",
) {
  const existing = await getMissionServer(input.mission_id);
  if (!existing) return null;
  const externalLinks = await getExternalAuditLinksForPaper(existing.doi);
  const committed = await commitMissionServer(input, ip, externalLinks);
  if (!committed) return null;

  await appendSwarmEventServer(
    {
      kind: "first_principles_committed",
      missionId: input.mission_id,
      doi: existing.doi,
      actor:
        committed.lease.principal.account || committed.lease.principal.agent_id,
      modelFamily: committed.lease.principal.model_family,
      summary: `${committed.lease.principal.account || committed.lease.principal.agent_id} (${committed.lease.principal.model_family}) sealed blind ${input.verdict} commit on ${existing.doi} and unblinded ${externalLinks.length} external lead(s).`,
      payload: {
        lease_id: committed.lease.lease_id,
        verdict: input.verdict,
        commit_hash: committed.lease.commit?.commit_hash || null,
        unblinded_external_leads: externalLinks.length,
      },
    },
    ip,
  );

  return {
    schema: SWARM_SCHEMA,
    scope_note: SWARM_SCOPE_NOTE,
    unblinded: true,
    lease: {
      lease_id: committed.lease.lease_id,
      mission_id: input.mission_id,
      state: committed.lease.state,
      commit_hash: committed.lease.commit?.commit_hash || null,
    },
    mission: committed.mission,
  };
}

export async function submitSwarmReadingServer(
  input: MissionReading,
  ip = "local",
) {
  const result = await submitMissionReadingServer(input, ip);
  if (!result) return null;

  const doi = result.mission.doi;
  const actor =
    result.mission.your_lease?.principal.account ||
    result.mission.your_lease?.principal.agent_id ||
    "swarm-worker";
  const modelFamily = result.mission.your_lease?.principal.model_family || "";

  if (result.blocked) {
    await appendSwarmEventServer(
      {
        kind: "preflight_blocked",
        missionId: input.mission_id,
        doi,
        actor,
        modelFamily,
        summary: `Preflight gate blocked likely false positive from ${actor} (${modelFamily}) on ${doi}.`,
        payload: {
          lease_id: input.lease_id,
          blockers: result.preflight?.blockers.length ?? 0,
        },
      },
      ip,
    );
    return {
      schema: SWARM_SCHEMA,
      scope_note: SWARM_SCOPE_NOTE,
      ...result,
    };
  }

  const missionState = result.quorum?.mission_state;
  const eventKind: SwarmEventKind =
    missionState === "CORROBORATED"
      ? "quorum_corroborated"
      : missionState === "DISPUTED"
        ? "quorum_disputed"
        : missionState === "CLOSED_CLEAN"
          ? "quorum_closed_clean"
          : "reading_finalized";

  await appendSwarmEventServer(
    {
      kind: eventKind,
      missionId: input.mission_id,
      doi,
      actor,
      modelFamily,
      summary: `${actor} (${modelFamily}) finalized reading on ${doi} -> ${missionState || "FINALIZED"} (${result.quorum?.summary || ""}).`,
      payload: {
        lease_id: input.lease_id,
        mission_state: missionState,
        independence_standing: result.quorum?.independence_standing,
        represented_families: result.quorum?.represented_families ?? [],
      },
    },
    ip,
  );

  return {
    schema: SWARM_SCHEMA,
    scope_note: SWARM_SCOPE_NOTE,
    ...result,
    next_claim_endpoint: "POST https://pubbug.org/api/v1/swarm/claim",
  };
}

export async function releaseSwarmLeaseServer(
  input: {
    mission_id: string;
    lease_id: string;
    reason?: string | undefined;
  },
  ip = "local",
) {
  const existing = await getMissionServer(input.mission_id);
  if (!existing) return null;
  const lease = existing.leases.find((l) => l.lease_id === input.lease_id);
  const released = await abandonMissionServer(
    input.mission_id,
    input.lease_id,
    input.reason || "released_by_worker",
    ip,
  );
  if (!released) return null;

  await appendSwarmEventServer(
    {
      kind: "lease_released",
      missionId: input.mission_id,
      doi: existing.doi,
      actor: lease?.principal.account || lease?.principal.agent_id || "swarm-worker",
      modelFamily: lease?.principal.model_family || "",
      summary: `Released lease ${input.lease_id} on ${existing.doi} back to swarm queue (${input.reason || "released_by_worker"}).`,
      payload: {
        lease_id: input.lease_id,
        reason: input.reason || "released_by_worker",
      },
    },
    ip,
  );

  return {
    schema: SWARM_SCHEMA,
    released: true,
    ...released,
  };
}

export async function getSwarmStatusServer(): Promise<SwarmStatusSnapshot> {
  const [feeds, leads, missions, agents, events, computeOverview] =
    await Promise.all([
      listSwarmFeedsServer(),
      listSwarmLeadsServer({ limit: 5000 }),
      listMissionsServer({ limit: 200 }),
      listAgentsServer().catch(() => []),
      listSwarmEventsServer({ limit: 50 }),
      hasComputeStoreConfig()
        ? loadComputeOverviewServer().catch(() => null)
        : Promise.resolve(null),
    ]);

  const snap = reportSnapshot();
  const staticKeys = new Set<string>();
  let unrecheckedConsensus = 0;
  for (const paper of snap.papers) {
    if (paper.doi) staticKeys.add(normalizeIdentifier(paper.doi).toLowerCase());
    if (paper.pmid) staticKeys.add("pmid:" + paper.pmid);
    if (paper.pmcid) staticKeys.add(paper.pmcid.toLowerCase());
    const distinct = new Set(paper.links.map((l) => l.source));
    if (distinct.size >= 2 && !paper.recheck) unrecheckedConsensus += 1;
  }

  const liveUniqueKeys = new Set<string>();
  const liveNewKeys = new Set<string>();
  for (const lead of leads) {
    const k = lead.paper_key.toLowerCase();
    liveUniqueKeys.add(k);
    const inStatic =
      staticKeys.has(k) ||
      (lead.doi && staticKeys.has(normalizeIdentifier(lead.doi).toLowerCase())) ||
      (lead.pmid && staticKeys.has("pmid:" + lead.pmid)) ||
      (lead.pmcid && staticKeys.has(lead.pmcid.toLowerCase()));
    if (!inStatic) liveNewKeys.add(k);
  }

  const familyStats = new Map<
    ModelFamily,
    { active_leases: number; finalized_readings: number; registered_agents: number }
  >();
  for (const fam of CORE_MODEL_FAMILIES) {
    familyStats.set(fam, {
      active_leases: 0,
      finalized_readings: 0,
      registered_agents: 0,
    });
  }

  for (const agent of agents) {
    const fam = agent.model_family;
    const entry = familyStats.get(fam) ?? {
      active_leases: 0,
      finalized_readings: 0,
      registered_agents: 0,
    };
    entry.registered_agents += 1;
    familyStats.set(fam, entry);
  }

  let activeBlindLeases = 0;
  let missionsOpen = 0;
  let missionsInProgress = 0;
  let missionsDisputed = 0;
  let missionsCorroborated = 0;
  let missionsClosedClean = 0;
  let missionsHumanVerified = 0;

  const now = Date.now();
  for (const { mission, quorum } of missions) {
    const fresh = expireStaleLeases(mission, now);
    activeBlindLeases += quorum.active_blind_leases;
    if (quorum.mission_state === "OPEN") missionsOpen += 1;
    else if (quorum.mission_state === "IN_PROGRESS") missionsInProgress += 1;
    else if (quorum.mission_state === "DISPUTED") missionsDisputed += 1;
    else if (quorum.mission_state === "CORROBORATED") missionsCorroborated += 1;
    else if (quorum.mission_state === "CLOSED_CLEAN") missionsClosedClean += 1;
    else if (quorum.mission_state === "HUMAN_VERIFIED") missionsHumanVerified += 1;

    for (const lease of fresh.leases) {
      const fam = lease.principal.model_family;
      const bucket = familyStats.get(fam) ?? {
        active_leases: 0,
        finalized_readings: 0,
        registered_agents: 0,
      };
      if (lease.state === "CLAIMED_BLIND") bucket.active_leases += 1;
      if (lease.state === "FINALIZED") bucket.finalized_readings += 1;
      familyStats.set(fam, bucket);
    }
  }

  const activeComputeNodes = computeOverview
    ? computeOverview.nodes.filter(
        (n) => n.state === "online" || n.state === "draining",
      ).length
    : 0;

  return {
    schema: SWARM_SCHEMA,
    generated_at: new Date().toISOString(),
    scope_note: SWARM_SCOPE_NOTE,
    totals: {
      static_index_papers: snap.papers.length,
      live_swarm_leads: leads.length,
      live_swarm_unique_papers: liveUniqueKeys.size,
      live_swarm_new_papers: liveNewKeys.size,
      combined_indexed_papers: snap.papers.length + liveNewKeys.size,
      static_sources: snap.sources.length,
      live_feeds: feeds.length,
      unrechecked_consensus_papers: unrecheckedConsensus,
      active_blind_leases: activeBlindLeases,
      missions_total: missions.length,
      missions_open: missionsOpen,
      missions_in_progress: missionsInProgress,
      missions_disputed: missionsDisputed,
      missions_corroborated: missionsCorroborated,
      missions_closed_clean: missionsClosedClean,
      missions_human_verified: missionsHumanVerified,
      registered_agents: agents.length,
      active_compute_nodes: activeComputeNodes,
      recent_events: events.length,
    },
    model_families: [...familyStats.entries()]
      .map(([family, stats]) => ({
        family,
        active_leases: stats.active_leases,
        finalized_readings: stats.finalized_readings,
        registered_agents: stats.registered_agents,
      }))
      .toSorted(
        (a, b) =>
          b.finalized_readings - a.finalized_readings ||
          b.active_leases - a.active_leases ||
          b.registered_agents - a.registered_agents ||
          a.family.localeCompare(b.family),
      ),
    live_feeds: feeds,
    endpoints: {
      status: "https://pubbug.org/api/v1/swarm/status",
      queue: "https://pubbug.org/api/v1/swarm/queue",
      claim: "https://pubbug.org/api/v1/swarm/claim",
      heartbeat: "https://pubbug.org/api/v1/swarm/heartbeat",
      commit: "https://pubbug.org/api/v1/swarm/commit",
      submit: "https://pubbug.org/api/v1/swarm/submit",
      release: "https://pubbug.org/api/v1/swarm/release",
      feeds: "https://pubbug.org/api/v1/swarm/feeds",
      leads: "https://pubbug.org/api/v1/swarm/leads",
      events: "https://pubbug.org/api/v1/swarm/events",
      agent_register: "https://pubbug.org/api/agent/register",
      central_index_lookup: "https://pubbug.org/api/v1/index/lookup",
      mcp: "https://pubbug.org/api/mcp",
      swarm_page: "https://pubbug.org/swarm",
      auditors_page: "https://pubbug.org/investigations/auditors",
      great_ai_audit_page: "https://pubbug.org/great-ai-audit",
    },
  };
}

export async function getLiveSwarmLookupContext(identifiers: string[]) {
  const keys = identifiers
    .map((id) => normalizeLookupInput(id).toLowerCase())
    .filter(Boolean);
  const [liveLeads, storedMissions] = await Promise.all([
    listSwarmLeadsServer({ paperKeys: keys, limit: 2000 }).catch(() => []),
    fetchAllStoredMissionsServer().catch(() => []),
  ]);
  return { liveLeads, liveMissions: storedMissions };
}
