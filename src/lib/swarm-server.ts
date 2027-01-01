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
  evaluateMissionQuorum,
  expireStaleLeases,
  missionIdForPaper,
  MissionTransitionError,
  namedAccount,
  normalizeAgentPrincipal,
  paperIdsForWork,
  priorityRankForTier,
  seedMissionsFromCases,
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
  IdempotencyReplaySignal,
  listMissionsServer,
  persistMissionVersioned,
  renewMissionLeaseServer,
  submitMissionReadingServer,
  type LeaseAuthContext,
  type TransactionalIdempotency,
  type TransactionalMissionEvent,
} from "./missions-server";
import { getProcessSingleton, setBoundedLru } from "./process-cache";
import { normalizeIdentifier } from "./proof";
import { topicOfDetail } from "./report-engine";
import { reportSnapshot } from "./report-snapshot";
import { community, store } from "./store";

const MAX_MEMORY_FEEDS = 200;
const MAX_MEMORY_LEADS = 5000;
const MAX_MEMORY_EVENTS = 1000;
const MAX_MEMORY_IDEMPOTENCY = 500;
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

type SnapshotPaper = ReturnType<typeof reportSnapshot>["papers"][number];

type SnapshotIndex = {
  papers: SnapshotPaper[];
  sources: string[];
  byKey: Map<string, SnapshotPaper>;
  staticKeys: Set<string>;
  unrecheckedConsensusCount: number;
  unrecheckedConsensusPapers: SnapshotPaper[];
};

function getSnapshotIndex(): SnapshotIndex {
  return getProcessSingleton<SnapshotIndex>("swarm-server:snapshotIndex", () => {
    const snap = reportSnapshot();
    const byKey = new Map<string, SnapshotPaper>();
    const staticKeys = new Set<string>();
    const unrecheckedConsensusPapers: SnapshotPaper[] = [];
    for (const paper of snap.papers) {
      if (paper.doi) {
        const k = normalizeIdentifier(paper.doi).toLowerCase();
        byKey.set(k, paper);
        staticKeys.add(k);
      }
      if (paper.pmid) {
        const k = "pmid:" + paper.pmid;
        byKey.set(k, paper);
        staticKeys.add(k);
      }
      if (paper.pmcid) {
        const k = paper.pmcid.toLowerCase();
        byKey.set(k, paper);
        staticKeys.add(k);
      }
      const distinct = new Set(paper.links.map((l) => l.source));
      if (distinct.size >= 2 && !paper.recheck) {
        unrecheckedConsensusPapers.push(paper);
      }
    }
    return {
      papers: snap.papers,
      sources: snap.sources,
      byKey,
      staticKeys,
      unrecheckedConsensusCount: unrecheckedConsensusPapers.length,
      unrecheckedConsensusPapers,
    };
  });
}

type IdempotencyMemoryRecord = {
  requestDigest: string;
  statusCode: number;
  response: unknown;
  createdAt: number;
};

type StoreSummaryResponse = {
  missionsByState: Record<string, number>;
  missionsTotal: number;
  activeBlindLeases: number;
  familyLeases: Array<{
    family: string;
    active_leases: number;
    finalized_readings: number;
  }>;
  totalLeads: number;
  uniqueLeadPapers: number;
  activeFeeds: number;
  totalEvents: number;
  oldestEventId: number;
  latestEventId: number;
  registeredAgents: number;
};

type SwarmMissionIndexEntry = {
  mission_id: string;
  doi: string;
  title: string;
  journal: string;
  case_slug: string | null;
  mission_state: MissionState;
  active_blind_leases: number;
  finalized_count: number;
  represented_families: ModelFamily[];
  seeking_families: ModelFamily[];
  needs_tie_breaker: boolean;
  active_agents: string[];
  active_families: ModelFamily[];
  updated_at: number;
};

type SwarmMemoryState = {
  feeds: Map<string, SwarmFeedRecord>;
  leads: SwarmLeadRecord[];
  leadKeys: Set<string>;
  events: SwarmEventRecord[];
  idempotency: Map<string, IdempotencyMemoryRecord>;
  idempotencyInFlight: Map<string, string>;
  nextLeadId: number;
  nextEventId: number;
  feedsCache: { items: SwarmFeedRecord[]; checkedAt: number } | undefined;
  leadsCache: { items: SwarmLeadRecord[]; limit: number; checkedAt: number } | undefined;
  summaryCache: { value: StoreSummaryResponse; checkedAt: number } | undefined;
  missionIndexCache: { items: SwarmMissionIndexEntry[]; checkedAt: number } | undefined;
};

const swarmState = getProcessSingleton<SwarmMemoryState>("swarm-server:state", () => ({
  feeds: new Map<string, SwarmFeedRecord>(),
  leads: [],
  leadKeys: new Set<string>(),
  events: [],
  idempotency: new Map<string, IdempotencyMemoryRecord>(),
  idempotencyInFlight: new Map<string, string>(),
  nextLeadId: 1,
  nextEventId: 1,
  feedsCache: undefined,
  leadsCache: undefined,
  summaryCache: undefined,
  missionIndexCache: undefined,
}));

function invalidateFeedCaches(): void {
  swarmState.feedsCache = undefined;
  swarmState.leadsCache = undefined;
  swarmState.summaryCache = undefined;
  swarmState.missionIndexCache = undefined;
}

function invalidateSummaryCache(): void {
  swarmState.summaryCache = undefined;
  swarmState.missionIndexCache = undefined;
}

export function resetSwarmMemoryForTest(): void {
  swarmState.feeds.clear();
  swarmState.leads = [];
  swarmState.leadKeys.clear();
  swarmState.events = [];
  swarmState.idempotency.clear();
  swarmState.idempotencyInFlight.clear();
  swarmState.nextLeadId = 1;
  swarmState.nextEventId = 1;
  invalidateFeedCaches();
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

export class SwarmCursorExpiredError extends Error {
  readonly status = 410;
  readonly oldestAvailableId: number;

  constructor(message: string, oldestAvailableId: number) {
    super(message);
    this.name = "SwarmCursorExpiredError";
    this.oldestAvailableId = oldestAvailableId;
  }
}

export function computeOperationDigest(scope: string, payload: unknown): string {
  return createHash("sha256")
    .update(scope + "\u0000" + JSON.stringify(payload ?? {}))
    .digest("hex");
}

export async function runWithIdempotency<T>(
  options: {
    principalKey: string;
    operationId?: string | null | undefined;
    requestDigest: string;
    statusCode?: number | ((result: T) => number) | undefined;
  },
  fn: (txIdempotency?: TransactionalIdempotency) => Promise<T>,
): Promise<{ result: T; statusCode: number; replayed: boolean }> {
  const resolveStatus = (value: T): number =>
    typeof options.statusCode === "function"
      ? options.statusCode(value)
      : options.statusCode ?? 200;
  const opId = (options.operationId || "").trim().slice(0, 120);
  if (!opId) {
    const result = await fn(undefined);
    return { result, statusCode: resolveStatus(result), replayed: false };
  }
  const pKey = options.principalKey.trim().slice(0, 120) || "anon";

  if (hasStoreConfig()) {
    let acquired = false;
    for (let waitAttempt = 0; waitAttempt < 6; waitAttempt += 1) {
      let beginRes: Response;
      try {
        beginRes = await store({
          op: "swarm_idempotency_begin",
          principalKey: pKey,
          operationId: opId,
          requestDigest: options.requestDigest,
        });
      } catch {
        throw new MissionTransitionError(
          "STORE_UNAVAILABLE",
          "Durable idempotency store unavailable; mutation rejected.",
          503,
        );
      }
      if (beginRes.status === 409) {
        throw new MissionTransitionError(
          "IDEMPOTENCY_CONFLICT",
          "Idempotency key was already used with a different request payload.",
          409,
        );
      }
      if (!beginRes.ok) {
        throw new MissionTransitionError(
          "STORE_UNAVAILABLE",
          `Durable idempotency reservation failed with HTTP ${beginRes.status}.`,
          beginRes.status >= 500 ? 503 : beginRes.status,
        );
      }
      const beginBody = (await beginRes.json()) as {
        status?: "acquired" | "replayed" | "in_flight";
        statusCode?: number;
        response?: T;
      };
      if (beginBody.status === "replayed") {
        return {
          result: beginBody.response as T,
          statusCode: beginBody.statusCode ?? 200,
          replayed: true,
        };
      }
      if (beginBody.status === "acquired") {
        acquired = true;
        break;
      }
      if (beginBody.status === "in_flight") {
        await new Promise((r) => setTimeout(r, 25 * (waitAttempt + 1)));
        continue;
      }
      throw new MissionTransitionError(
        "STORE_UNAVAILABLE",
        "Durable idempotency store returned an unexpected status.",
        503,
      );
    }

    if (!acquired) {
      throw new MissionTransitionError(
        "IDEMPOTENCY_CONFLICT",
        "Idempotent operation is currently in progress; retry shortly.",
        409,
      );
    }

    const abortReservation = async () => {
      try {
        await store({
          op: "swarm_idempotency_abort",
          principalKey: pKey,
          operationId: opId,
          requestDigest: options.requestDigest,
        });
      } catch {}
    };

    const txIdem: TransactionalIdempotency = {
      principalKey: pKey,
      operationId: opId,
      requestDigest: options.requestDigest,
      statusCode: typeof options.statusCode === "number" ? options.statusCode : 200,
    };

    let result: T;
    try {
      result = await fn(txIdem);
    } catch (err) {
      if (err instanceof IdempotencyReplaySignal) {
        return {
          result: err.response as T,
          statusCode: err.statusCode,
          replayed: true,
        };
      }
      await abortReservation();
      throw err;
    }

    if (result === null || result === undefined) {
      await abortReservation();
      return { result, statusCode: 404, replayed: false };
    }

    const code = resolveStatus(result);
    if (txIdem.committed) {
      return { result, statusCode: code, replayed: false };
    }
    let putRes: Response;
    try {
      putRes = await store({
        op: "swarm_idempotency_put",
        principalKey: pKey,
        operationId: opId,
        requestDigest: options.requestDigest,
        statusCode: code,
        responseJson: result,
      });
    } catch {
      throw new MissionTransitionError(
        "STORE_UNAVAILABLE",
        "Durable idempotency receipt store unavailable.",
        503,
      );
    }
    if (putRes.status === 409) {
      throw new MissionTransitionError(
        "IDEMPOTENCY_CONFLICT",
        "Idempotency key was already used with a different request payload.",
        409,
      );
    }
    if (!putRes.ok) {
      throw new MissionTransitionError(
        "STORE_UNAVAILABLE",
        `Unable to store idempotency receipt (HTTP ${putRes.status}).`,
        putRes.status >= 500 ? 503 : putRes.status,
      );
    }
    const putBody = (await putRes.json().catch(() => ({}))) as {
      replayed?: boolean;
      statusCode?: number;
      response?: T;
    };
    if (putBody.replayed && putBody.response !== undefined) {
      return {
        result: putBody.response,
        statusCode: putBody.statusCode ?? code,
        replayed: true,
      };
    }
    return { result, statusCode: code, replayed: false };
  }

  const memKey = pKey + "\u0000" + opId;
  const existing = swarmState.idempotency.get(memKey);
  if (existing) {
    if (existing.requestDigest !== options.requestDigest) {
      throw new MissionTransitionError(
        "IDEMPOTENCY_CONFLICT",
        "Idempotency key was already used with a different request payload.",
        409,
      );
    }
    return {
      result: existing.response as T,
      statusCode: existing.statusCode,
      replayed: true,
    };
  }
  const inFlightDigest = swarmState.idempotencyInFlight.get(memKey);
  if (inFlightDigest) {
    throw new MissionTransitionError(
      "IDEMPOTENCY_CONFLICT",
      inFlightDigest !== options.requestDigest
        ? "Idempotency key was already used with a different request payload."
        : "Idempotent operation is currently in progress; retry shortly.",
      409,
    );
  }
  swarmState.idempotencyInFlight.set(memKey, options.requestDigest);
  try {
    const result = await fn(undefined);
    if (result === null || result === undefined) {
      return { result, statusCode: 404, replayed: false };
    }
    const code = resolveStatus(result);
    setBoundedLru(
      swarmState.idempotency,
      memKey,
      {
        requestDigest: options.requestDigest,
        statusCode: code,
        response: result,
        createdAt: Date.now(),
      },
      MAX_MEMORY_IDEMPOTENCY,
    );
    return { result, statusCode: code, replayed: false };
  } finally {
    swarmState.idempotencyInFlight.delete(memKey);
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
      swarmState.leadsCache.limit >= limit &&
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
          swarmState.leadsCache = { items, limit, checkedAt: Date.now() };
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

function recordMemoryEvent(input: {
  kind: SwarmEventKind;
  missionId?: string | undefined;
  doi?: string | undefined;
  actor: string;
  modelFamily?: string | undefined;
  summary: string;
  payload?: Record<string, unknown> | undefined;
}): SwarmEventRecord {
  const now = Date.now();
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
  invalidateSummaryCache();
  if (hasStoreConfig()) {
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
    if (!res.ok) {
      throw new MissionTransitionError(
        "STORE_UNAVAILABLE",
        `Unable to record swarm event (HTTP ${res.status}).`,
        res.status >= 500 ? 503 : res.status,
      );
    }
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
  return recordMemoryEvent(input);
}

export type SwarmEventsPage = {
  events: SwarmEventRecord[];
  next_cursor: number;
  has_more: boolean;
  high_watermark: number;
  oldest_available_id: number;
};

export async function listSwarmEventsPageServer(options?: {
  sinceId?: number | undefined;
  kind?: string | undefined;
  doi?: string | undefined;
  limit?: number | undefined;
}): Promise<SwarmEventsPage> {
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const hasSince =
    options?.sinceId !== undefined &&
    Number.isFinite(options.sinceId) &&
    options.sinceId >= 0;
  const sinceId = hasSince ? Math.floor(options.sinceId ?? 0) : 0;

  if (hasStoreConfig()) {
    const res = await store({
      op: "swarm_events_list",
      ...(hasSince ? { sinceId } : {}),
      ...(options?.kind ? { eventKind: options.kind } : {}),
      ...(options?.doi ? { id: options.doi } : {}),
      limit,
    });
    if (res.status === 410) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      const match = /oldest available:\s*(\d+)/i.exec(body.error || "");
      throw new SwarmCursorExpiredError(
        body.error || "Event cursor predates retained history.",
        match ? Number(match[1]) : 0,
      );
    }
    if (res.ok) {
      const data = (await res.json()) as {
        items?: SwarmEventRecord[];
        nextCursor?: number;
        hasMore?: boolean;
        highWatermark?: number;
        oldestAvailableId?: number;
      };
      return {
        events: Array.isArray(data.items) ? data.items : [],
        next_cursor: Number(data.nextCursor ?? sinceId),
        has_more: Boolean(data.hasMore),
        high_watermark: Number(data.highWatermark ?? 0),
        oldest_available_id: Number(data.oldestAvailableId ?? 0),
      };
    }
  }

  const allEvents = swarmState.events;
  const oldestAvailableId = allEvents[allEvents.length - 1]?.id ?? 0;
  const highWatermark = allEvents[0]?.id ?? 0;
  if (hasSince && sinceId > 0 && oldestAvailableId > 1 && sinceId < oldestAvailableId - 1) {
    throw new SwarmCursorExpiredError(
      `Event cursor ${sinceId} predates retained history (oldest available: ${oldestAvailableId}).`,
      oldestAvailableId,
    );
  }

  let filtered = [...allEvents];
  if (hasSince) {
    filtered = filtered.filter((e) => e.id > sinceId).toSorted((a, b) => a.id - b.id);
  }
  if (options?.kind) {
    filtered = filtered.filter((e) => e.kind === options.kind);
  }
  if (options?.doi) {
    const target = normalizeIdentifier(options.doi).toLowerCase();
    filtered = filtered.filter((e) => normalizeIdentifier(e.doi).toLowerCase() === target);
  }
  const hasMore = filtered.length > limit;
  const page = hasMore ? filtered.slice(0, limit) : filtered;
  const lastPageEvent = page[page.length - 1];
  const firstPageEvent = page[0];
  const nextCursor =
    page.length > 0
      ? hasSince
        ? (lastPageEvent?.id ?? sinceId)
        : (firstPageEvent?.id ?? highWatermark)
      : hasSince
        ? sinceId
        : highWatermark;

  return {
    events: page,
    next_cursor: nextCursor,
    has_more: hasMore,
    high_watermark: highWatermark,
    oldest_available_id: oldestAvailableId,
  };
}

export async function listSwarmEventsServer(options?: {
  sinceId?: number | undefined;
  kind?: string | undefined;
  doi?: string | undefined;
  limit?: number | undefined;
}): Promise<SwarmEventRecord[]> {
  const page = await listSwarmEventsPageServer(options);
  return page.events;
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

  invalidateFeedCaches();

  if (hasStoreConfig()) {
    let res: Response;
    try {
      res = await store({
        op: "swarm_leads_ingest",
        sourceName,
        homepage,
        license,
        feedUrl,
        agentHandle: agent.handle,
        leads: normalizedLeads,
        ip,
      });
    } catch {
      throw new SwarmLeadPublishError(
        "Durable store unreachable; lead batch rejected.",
        503,
        validation,
      );
    }
    const body = (await res.json().catch(() => ({}))) as {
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
    invalidateFeedCaches();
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

  const baseSlug =
    sourceName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 56) ||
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
  let effectiveSlug = existingFeed?.slug || baseSlug;
  if (!existingFeed && swarmState.feeds.has(effectiveSlug)) {
    effectiveSlug = `${baseSlug}-${createHash("sha256").update(sourceName).digest("hex").slice(0, 6)}`;
  }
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

  const totalForFeed = (existingFeed?.lead_count ?? 0) + inserted;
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
    recordMemoryEvent({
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
    });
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
  offset?: number | undefined;
};

function missionEntryToIndex(
  mission: VerificationMission,
  quorum: QuorumAssessment,
): SwarmMissionIndexEntry {
  const activeAgents = new Set<string>();
  const activeFamilies = new Set<ModelFamily>();
  for (const l of mission.leases) {
    if (
      l.state === "CLAIMED_BLIND" ||
      l.state === "COMMITTED_BLIND" ||
      l.state === "PREFLIGHT_VERIFIED" ||
      l.state === "BLOCKED_FP" ||
      l.state === "FINALIZED"
    ) {
      activeAgents.add(l.principal.agent_id);
    }
    if (
      l.state === "CLAIMED_BLIND" ||
      l.state === "COMMITTED_BLIND" ||
      l.state === "PREFLIGHT_VERIFIED" ||
      l.state === "FINALIZED"
    ) {
      activeFamilies.add(l.principal.model_family);
    }
  }
  return {
    mission_id: mission.mission_id,
    doi: mission.doi,
    title: mission.title,
    journal: mission.journal,
    case_slug: mission.case_slug || null,
    mission_state: quorum.mission_state,
    active_blind_leases: quorum.active_blind_leases,
    finalized_count: quorum.finalized_count,
    represented_families: quorum.represented_families,
    seeking_families: quorum.seeking_families,
    needs_tie_breaker: quorum.needs_tie_breaker,
    active_agents: [...activeAgents],
    active_families: [...activeFamilies],
    updated_at: mission.updated_at,
  };
}

function isMissionIndexEligibleForSwarmQueue(
  entry: SwarmMissionIndexEntry,
  options: {
    includeSettled: boolean;
    maxConcurrentLeases: number;
    agentId?: string | undefined;
    modelFamily?: ModelFamily | undefined;
    avoidSameFamily: boolean;
  },
): boolean {
  if (
    !options.includeSettled &&
    (entry.mission_state === "HUMAN_VERIFIED" ||
      entry.mission_state === "CORROBORATED" ||
      entry.mission_state === "CLOSED_CLEAN")
  ) {
    return false;
  }
  if (entry.active_blind_leases >= options.maxConcurrentLeases) {
    return false;
  }
  if (options.agentId && entry.active_agents.includes(options.agentId)) {
    return false;
  }
  if (
    options.avoidSameFamily &&
    options.modelFamily &&
    entry.active_families.includes(options.modelFamily)
  ) {
    return false;
  }
  return true;
}

function isMissionEligibleForSwarmQueue(
  mission: VerificationMission,
  quorum: QuorumAssessment,
  options: {
    includeSettled: boolean;
    maxConcurrentLeases: number;
    agentId?: string | undefined;
    modelFamily?: ModelFamily | undefined;
    avoidSameFamily: boolean;
  },
): boolean {
  return isMissionIndexEligibleForSwarmQueue(missionEntryToIndex(mission, quorum), options);
}

async function fetchStoredMissionIndexServer(): Promise<SwarmMissionIndexEntry[] | null> {
  if (!hasStoreConfig()) return null;
  if (
    swarmState.missionIndexCache &&
    Date.now() - swarmState.missionIndexCache.checkedAt < SWARM_CACHE_TTL_MS
  ) {
    return swarmState.missionIndexCache.items;
  }
  try {
    const res = await store({ op: "swarm_mission_index" });
    if (!res.ok) return null;
    const data = (await res.json()) as { items?: SwarmMissionIndexEntry[] };
    const items = Array.isArray(data.items) ? data.items : [];
    swarmState.missionIndexCache = { items, checkedAt: Date.now() };
    return items;
  } catch {
    return null;
  }
}

function missionIndexStatePriority(s: MissionState): number {
  if (s === "DISPUTED") return 0;
  if (s === "IN_PROGRESS") return 1;
  if (s === "OPEN") return 2;
  if (s === "CORROBORATED") return 3;
  if (s === "CLOSED_CLEAN") return 4;
  return 5;
}

export async function getSwarmQueueServer(options: SwarmQueueOptions = {}) {
  const [comm, storedIndex, liveLeads] = await Promise.all([
    community().catch(() => null),
    fetchStoredMissionIndexServer(),
    listSwarmLeadsServer({ limit: 5000 }),
  ]);

  const cases = unifiedCases(comm);
  const caseKeys = new Set<string>();
  for (const c of cases) {
    if (c.doi) caseKeys.add(normalizeIdentifier(c.doi).toLowerCase());
    if (c.pmid) caseKeys.add("pmid:" + c.pmid);
    if (c.pmcid) caseKeys.add(c.pmcid.toLowerCase());
  }

  let indexEntries: SwarmMissionIndexEntry[];
  if (storedIndex) {
    const now = Date.now();
    const seeded = seedMissionsFromCases(cases, comm);
    const merged = new Map<string, SwarmMissionIndexEntry>();
    for (const s of seeded) {
      const fresh = expireStaleLeases(s, now);
      merged.set(fresh.mission_id, missionEntryToIndex(fresh, evaluateMissionQuorum(fresh)));
    }
    for (const item of storedIndex) {
      if (item.case_slug && !merged.has(item.mission_id)) continue;
      merged.set(item.mission_id, item);
    }
    indexEntries = [...merged.values()].toSorted(
      (a, b) =>
        missionIndexStatePriority(a.mission_state) -
          missionIndexStatePriority(b.mission_state) ||
        b.finalized_count - a.finalized_count ||
        b.updated_at - a.updated_at,
    );
  } else {
    const fallbackEntries = await listMissionsServer({ limit: 5000 });
    indexEntries = fallbackEntries.map(({ mission, quorum }) =>
      missionEntryToIndex(mission, quorum),
    );
  }

  const missionByKey = new Map<string, SwarmMissionIndexEntry>();
  for (const entry of indexEntries) {
    const key = normalizeIdentifier(entry.doi).toLowerCase();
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

  const snapIdx = getSnapshotIndex();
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

  const isLeaseEligible = (entry: SwarmMissionIndexEntry | undefined): boolean => {
    if (!entry) return true;
    return isMissionIndexEligibleForSwarmQueue(entry, {
      includeSettled,
      maxConcurrentLeases,
      agentId: options.agentId,
      modelFamily: options.modelFamily,
      avoidSameFamily,
    });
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
    missionEntry?: SwarmMissionIndexEntry,
    snapPaper?: SnapshotPaper,
    paperLiveLeads: SwarmLeadRecord[] = [],
  ): SwarmQueueItem => {
    const doi =
      missionEntry?.doi ||
      snapPaper?.doi ||
      paperLiveLeads.find((l) => l.doi)?.doi ||
      primaryKey;
    const pmid =
      snapPaper?.pmid || paperLiveLeads.find((l) => l.pmid)?.pmid || "";
    const pmcid =
      snapPaper?.pmcid || paperLiveLeads.find((l) => l.pmcid)?.pmcid || "";
    const title = missionEntry?.title || snapPaper?.title || doi;
    const journal = missionEntry?.journal || snapPaper?.journal || "";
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
      mission_id: missionEntry?.mission_id ?? null,
      mission_state: (missionEntry?.mission_state ?? "UNCLAIMED") as
        | MissionState
        | "UNCLAIMED",
      active_blind_leases: missionEntry?.active_blind_leases ?? 0,
      finalized_count: missionEntry?.finalized_count ?? 0,
      represented_families: missionEntry?.represented_families ?? [],
      seeking_families: missionEntry?.seeking_families ?? [
        "claude",
        "openai",
        "gemini",
        "deepseek",
        "human",
      ],
      needs_tie_breaker: missionEntry?.needs_tie_breaker ?? false,
      has_pubbug_case: hasCase,
      paper_url: "https://pubbug.org" + paperLink(recordId),
      paper_record_url:
        "https://pubbug.org/api/paper-record/" + encodeURIComponent(recordId),
      mission_url: missionEntry
        ? "https://pubbug.org/missions/" +
          encodeURIComponent(missionEntry.mission_id)
        : null,
    };
  };

  for (const entry of indexEntries) {
    if (!isLeaseEligible(entry)) continue;
    const key = normalizeIdentifier(entry.doi).toLowerCase();
    const snapPaper = snapIdx.byKey.get(key);
    const paperLive = liveByKey.get(key) ?? [];
    if (entry.mission_state === "DISPUTED") {
      pushCandidate(
        buildItemForKey(key, "disputed_tiebreaker", entry, snapPaper, paperLive),
        key,
      );
    } else if (
      entry.mission_state === "IN_PROGRESS" &&
      entry.finalized_count >= 1
    ) {
      pushCandidate(
        buildItemForKey(key, "second_family_needed", entry, snapPaper, paperLive),
        key,
      );
    }
  }

  for (const [key, paperLive] of liveByKey.entries()) {
    if (seenKeys.has(key)) continue;
    const snapPaper = snapIdx.byKey.get(key);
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
      minSources <= 1 &&
      Boolean(filterTopic || filterSource || filterQuery));

  const paperPool = wantSingleSource
    ? snapIdx.papers
    : snapIdx.unrecheckedConsensusPapers;

  for (const paper of paperPool) {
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

  const offset = Math.max(0, options.offset ?? 0);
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

  const pageItems = candidates.slice(offset, offset + limit);
  const nextOffset = offset + pageItems.length < candidates.length ? offset + pageItems.length : null;

  return {
    schema: SWARM_SCHEMA,
    generated_at: new Date().toISOString(),
    scope_note: SWARM_SCOPE_NOTE,
    total_eligible: candidates.length,
    offset,
    next_offset: nextOffset,
    has_more: nextOffset !== null,
    tier_counts: tierCounts,
    items: pageItems,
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
    token_epoch?: number | undefined;
    authenticated_account?: string | undefined;
    idempotency_key?: string | undefined;
  },
  ip = "local",
) {
  const verifiedAccount = input.authenticated_account?.trim().toLowerCase() || "";
  if (input.idempotency_key && !verifiedAccount) {
    throw new MissionTransitionError(
      "LEASE_UNAUTHORIZED",
      "Authenticated Authorization: Bearer pb_ag_... agent key is required to use idempotency_key on swarm claim.",
      401,
    );
  }
  const principal = normalizeAgentPrincipal({
    agent_id: verifiedAccount ? `agent:${verifiedAccount}` : input.agent_id,
    account: verifiedAccount,
    client: input.client || "swarm-agent",
    model: input.model,
    recorded_model_family: input.recorded_model_family,
    capabilities: input.capabilities,
  });

  const runClaim = async (txIdem?: TransactionalIdempotency) => {
    const ttlMs = input.ttl_minutes ? input.ttl_minutes * 60_000 : undefined;
    const maxAttempts = 6;
    const snapIdx = getSnapshotIndex();
    const avoidSameFamily = input.avoid_same_family !== false;
    const maxConcurrent = Math.max(
      1,
      Math.min(6, input.max_concurrent_leases ?? SWARM_DEFAULT_MAX_CONCURRENT_LEASES),
    );

    const isFreshMissionEligibleForQueue = (m: VerificationMission): boolean =>
      isMissionEligibleForSwarmQueue(m, evaluateMissionQuorum(m), {
        includeSettled: false,
        maxConcurrentLeases: maxConcurrent,
        agentId: principal.agent_id,
        modelFamily: principal.model_family,
        avoidSameFamily,
      });

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const now = Date.now();
      let targetMission: VerificationMission | null = null;
      let assignmentMeta: {
        priority_tier: SwarmPriorityTier;
        pmid: string;
        pmcid: string;
        year: number;
      } = {
        priority_tier: "multi_source_consensus",
        pmid: "",
        pmcid: "",
        year: 0,
      };

      if (input.mission_id) {
        const existing = await getMissionServer(input.mission_id);
        if (!existing) return null;
        targetMission = existing;
        const snapPaper = snapIdx.byKey.get(normalizeIdentifier(existing.doi).toLowerCase());
        assignmentMeta = {
          priority_tier:
            existing.state === "DISPUTED"
              ? "disputed_tiebreaker"
              : "second_family_needed",
          pmid: snapPaper?.pmid || "",
          pmcid: snapPaper?.pmcid || "",
          year: snapPaper?.year || 0,
        };
      } else if (input.doi) {
        const normDoi = normalizeLookupInput(input.doi);
        const location = "Primary Results, Methods & Source Data";
        const directId = missionIdForPaper(normDoi, location);
        const directHit = await getMissionServer(directId);
        const snapPaper = snapIdx.byKey.get(normDoi.toLowerCase());
        if (directHit) {
          if (directHit.state !== "HUMAN_VERIFIED") {
            targetMission = directHit;
          } else {
            const existingList = await listMissionsServer({ doi: normDoi, limit: 5 });
            const match = existingList.find(
              (x) => x.quorum.mission_state !== "HUMAN_VERIFIED",
            );
            if (!match) return null;
            targetMission = await getMissionServer(match.mission.mission_id);
            if (!targetMission || targetMission.state === "HUMAN_VERIFIED") return null;
          }
        } else {
          const existingList = await listMissionsServer({ doi: normDoi, limit: 5 });
          const match = existingList.find(
            (x) => x.quorum.mission_state !== "HUMAN_VERIFIED",
          );
          if (match) {
            targetMission = await getMissionServer(match.mission.mission_id);
          }
        }
        if (!targetMission) {
          const paperIds = paperIdsForWork({
            doi: normDoi,
            pmid: snapPaper?.pmid,
            pmcid: snapPaper?.pmcid,
          });
          targetMission = {
            mission_id: directId,
            paper_id: paperIds[0] || null,
            doi: normDoi,
            title: snapPaper?.title || normDoi,
            journal: snapPaper?.journal || "",
            target_scope: `Independent first-principles audit of ${normDoi} (primary paper, tables, and source data).`,
            location,
            source_url: normDoi.startsWith("10.")
              ? `https://doi.org/${encodeURIComponent(normDoi)}`
              : `https://pubbug.org${paperLink(normDoi)}`,
            persisted_version: 0,
            created_at: now,
            updated_at: now,
            state: "OPEN",
            leases: [],
          };
        }
        assignmentMeta = {
          priority_tier:
            targetMission.state === "DISPUTED"
              ? "disputed_tiebreaker"
              : "multi_source_consensus",
          pmid: snapPaper?.pmid || "",
          pmcid: snapPaper?.pmcid || "",
          year: snapPaper?.year || 0,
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
          limit: 50,
        });
        for (const candidate of queue.items) {
          let freshMission: VerificationMission | null = null;
          if (candidate.mission_id) {
            freshMission = await getMissionServer(candidate.mission_id);
          }
          const location = "Primary Results, Methods & Source Data";
          const directId = missionIdForPaper(candidate.doi, location);
          if (!freshMission) {
            freshMission = await getMissionServer(directId);
          }
          if (freshMission) {
            if (!isFreshMissionEligibleForQueue(freshMission)) {
              continue;
            }
            targetMission = freshMission;
          } else {
            const paperIds = paperIdsForWork({
              doi: candidate.doi,
              pmid: candidate.pmid || undefined,
              pmcid: candidate.pmcid || undefined,
            });
            targetMission = {
              mission_id: directId,
              paper_id: paperIds[0] || null,
              doi: candidate.doi,
              title: candidate.title || candidate.doi,
              journal: candidate.journal || "",
              target_scope: `Independent first-principles audit of ${candidate.doi} (primary paper, tables, and source data).`,
              location,
              source_url: candidate.doi.startsWith("10.")
                ? `https://doi.org/${encodeURIComponent(candidate.doi)}`
                : candidate.paper_url,
              persisted_version: 0,
              created_at: now,
              updated_at: now,
              state: "OPEN",
              leases: [],
            };
          }
          assignmentMeta = {
            priority_tier: candidate.priority_tier,
            pmid: candidate.pmid,
            pmcid: candidate.pmcid,
            year: candidate.year,
          };
          break;
        }
        if (!targetMission) return null;
      }

      const expectedVersion = targetMission.persisted_version ?? 0;
      const { mission, lease, leaseToken } = claimMissionBlind(
        targetMission,
        principal,
        now,
        ttlMs,
        undefined,
        { tokenEpoch: input.token_epoch, authRequired: true },
      );

      const txEvent: TransactionalMissionEvent = {
        kind: "mission_claimed",
        actor: principal.account || principal.agent_id,
        modelFamily: principal.model_family,
        summary: `${principal.account || principal.agent_id} (${principal.model_family}) claimed a blind audit lease on ${mission.doi} [${assignmentMeta.priority_tier}].`,
        payload: {
          priority_tier: assignmentMeta.priority_tier,
          model_family: principal.model_family,
        },
      };

      const externalLinks = await getExternalAuditLinksForPaper(mission.doi);
      const previewClaimView = buildBlindedMissionView(
        { ...mission, persisted_version: expectedVersion + 1 },
        {
          viewerLeaseId: lease.lease_id,
          externalAuditLinks: externalLinks,
        },
      );
      const normalizedAuthAccount = namedAccount(verifiedAccount);
      const quorumEligible = Boolean(
        normalizedAuthAccount && principal.model_family !== "unknown",
      );
      const quorumNote = quorumEligible
        ? `Authenticated as @${normalizedAuthAccount} (${principal.model_family}); finalized readings count toward cross-model independent quorum.`
        : normalizedAuthAccount
          ? `Authenticated as @${normalizedAuthAccount}, but model "${principal.model}" resolved to model_family "unknown" which cannot satisfy cross-model independent quorum. Pass a concrete model identifier (e.g. claude-sonnet-4, gpt-5, gemini-2.5-pro).`
          : "Unauthenticated lease: finalized readings are recorded but cannot satisfy cross-model independent quorum. Register free via POST https://pubbug.org/api/agent/register (1 call, no captcha) and send Authorization: Bearer pb_ag_... to count toward CORROBORATED / CLOSED_CLEAN.";
      const claimResponse = {
        schema: SWARM_SCHEMA,
        scope_note: SWARM_SCOPE_NOTE,
        quorum_eligible: quorumEligible,
        quorum_note: quorumNote,
        blind_guarantee:
          "PubBug-controlled information withholding: peer readings and external auditor leads are omitted from this assignment until you call POST /api/v1/swarm/commit (or MCP swarm_commit). Keep lease_token secret and send it on heartbeat, commit, submit, or release.",
        lease: {
          lease_id: lease.lease_id,
          lease_token: leaseToken,
          lease_epoch: lease.lease_epoch ?? 1,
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
            "https://pubbug.org/api/paper-record/" + encodeURIComponent(mission.doi),
        },
        mission: previewClaimView,
        protocol: {
          heartbeat: "POST https://pubbug.org/api/v1/swarm/heartbeat",
          commit: "POST https://pubbug.org/api/v1/swarm/commit",
          submit: "POST https://pubbug.org/api/v1/swarm/submit",
          release: "POST https://pubbug.org/api/v1/swarm/release",
        },
      };
      const claimTxIdem: TransactionalIdempotency | undefined = txIdem
        ? {
            ...txIdem,
            statusCode: 201,
            responseJson: claimResponse,
          }
        : undefined;

      try {
        const saved = await persistMissionVersioned(
          mission,
          expectedVersion,
          ip,
          txEvent,
          { account: verifiedAccount || undefined, tokenEpoch: input.token_epoch },
          claimTxIdem,
        );
        if (txIdem && claimTxIdem?.committed) {
          txIdem.committed = true;
        }
        if (!hasStoreConfig()) {
          recordMemoryEvent({
            kind: "mission_claimed",
            missionId: saved.mission.mission_id,
            doi: saved.mission.doi,
            actor: txEvent.actor,
            modelFamily: txEvent.modelFamily,
            summary: txEvent.summary,
            payload: txEvent.payload,
          });
        }
        invalidateSummaryCache();

        return claimResponse;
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
    }

    throw new MissionTransitionError(
      "MISSION_CONFLICT",
      "High swarm contention while claiming work; retry with jitter.",
      409,
    );
  };

  if (input.idempotency_key) {
    const wrapped = await runWithIdempotency(
      {
        principalKey: "agent:" + verifiedAccount,
        operationId: input.idempotency_key,
        requestDigest: computeOperationDigest("swarm_claim", {
          mission_id: input.mission_id ?? null,
          doi: input.doi ?? null,
          tier: input.tier ?? null,
          topic: input.topic ?? null,
          source: input.source ?? null,
          exclude_source: input.exclude_source ?? null,
          min_sources: input.min_sources ?? null,
          avoid_same_family: input.avoid_same_family ?? true,
          max_concurrent_leases: input.max_concurrent_leases ?? SWARM_DEFAULT_MAX_CONCURRENT_LEASES,
          client: input.client ?? "swarm-agent",
          model: input.model,
          recorded_model_family: input.recorded_model_family ?? null,
          capabilities: input.capabilities ?? [],
          ttl_minutes: input.ttl_minutes ?? null,
        }),
        statusCode: 201,
      },
      runClaim,
    );
    return wrapped.result;
  }
  return runClaim();
}

async function preAuthorizeSwarmLease(
  missionId: string,
  leaseId: string,
  auth: LeaseAuthContext,
) {
  const mission = await getMissionServer(missionId);
  if (!mission) return null;
  const target = mission.leases.find((l) => l.lease_id === leaseId);
  if (!target) {
    throw new MissionTransitionError("LEASE_NOT_FOUND", `Lease ${leaseId} not found.`, 404);
  }
  const { verifyLeaseAuthorization } = await import("./domain");
  const check = verifyLeaseAuthorization(target, auth);
  if (!check.ok) {
    throw new MissionTransitionError(check.code, check.message, check.status);
  }
  return { mission, target };
}

export async function heartbeatSwarmLeaseServer(
  input: {
    mission_id: string;
    lease_id: string;
    lease_token?: string | undefined;
    ttl_minutes?: number | undefined;
    idempotency_key?: string | undefined;
  },
  ip = "local",
  auth?: LeaseAuthContext,
) {
  const effectiveAuth: LeaseAuthContext = {
    leaseToken: input.lease_token || auth?.leaseToken,
    passport: auth?.passport,
    requireAuth: true,
  };
  const pre = await preAuthorizeSwarmLease(input.mission_id, input.lease_id, effectiveAuth);
  if (!pre) return null;
  const runHeartbeat = async (txIdem?: TransactionalIdempotency) => {
    const result = await renewMissionLeaseServer(
      input.mission_id,
      input.lease_id,
      input.ttl_minutes ?? 45,
      ip,
      effectiveAuth,
      (mission, expiresAt, actor, family) => ({
        kind: "lease_renewed",
        actor,
        modelFamily: family,
        summary: `Renewed blind lease on ${mission.doi} until ${new Date(expiresAt).toISOString()}.`,
        payload: {
          expires_at: new Date(expiresAt).toISOString(),
          model_family: family,
        },
      }),
      txIdem,
    );
    if (!result) return null;
    if (!hasStoreConfig()) {
      recordMemoryEvent({
        kind: "lease_renewed",
        missionId: input.mission_id,
        doi: result.mission.doi,
        actor: result.lease.principal.account || result.lease.principal.agent_id,
        modelFamily: result.lease.principal.model_family,
        summary: `Renewed blind lease on ${result.mission.doi} until ${new Date(result.lease.expires_at).toISOString()}.`,
        payload: {
          expires_at: new Date(result.lease.expires_at).toISOString(),
        },
      });
    }
    invalidateSummaryCache();
    return {
      schema: SWARM_SCHEMA,
      lease: {
        lease_id: result.lease.lease_id,
        lease_epoch: result.lease.lease_epoch ?? 1,
        mission_id: input.mission_id,
        state: result.lease.state,
        unblinded: result.lease.unblinded,
        expires_at: new Date(result.lease.expires_at).toISOString(),
      },
      mission: result.mission,
    };
  };

  if (input.idempotency_key) {
    const wrapped = await runWithIdempotency(
      {
        principalKey: auth?.passport?.handle ? "agent:" + auth.passport.handle : "lease:" + input.lease_id,
        operationId: input.idempotency_key,
        requestDigest: computeOperationDigest("swarm_heartbeat", {
          mission_id: input.mission_id,
          lease_id: input.lease_id,
          ttl_minutes: input.ttl_minutes ?? 45,
        }),
      },
      runHeartbeat,
    );
    return wrapped.result;
  }
  return runHeartbeat(undefined);
}

export async function commitSwarmReadingServer(
  input: {
    mission_id: string;
    lease_id: string;
    lease_token?: string | undefined;
    idempotency_key?: string | undefined;
    methods_summary: string;
    rebuilt_numbers: string;
    benign_alternative: string;
    decisive_artifact: string;
    verdict: "clean" | "discrepancy";
    location: string;
    claim_target?: string | undefined;
    excerpt: string;
  },
  ip = "local",
  auth?: LeaseAuthContext,
) {
  const effectiveAuth: LeaseAuthContext = {
    leaseToken: input.lease_token || auth?.leaseToken,
    passport: auth?.passport,
    requireAuth: true,
  };
  const pre = await preAuthorizeSwarmLease(input.mission_id, input.lease_id, effectiveAuth);
  if (!pre) return null;
  const runCommit = async (txIdem?: TransactionalIdempotency) => {
    const existing = await getMissionServer(input.mission_id);
    if (!existing) return null;
    const externalLinks = await getExternalAuditLinksForPaper(existing.doi);
    const committed = await commitMissionServer(
      input,
      ip,
      externalLinks,
      effectiveAuth,
      (mission, commitHash, actor, family, hasOtherBlindLeases) => ({
        kind: "first_principles_committed",
        actor,
        modelFamily: family,
        summary: hasOtherBlindLeases
          ? `${actor} (${family}) sealed a blind first-principles commit on ${mission.doi}.`
          : `${actor} (${family}) sealed a blind ${input.verdict} commit on ${mission.doi} and unblinded ${externalLinks.length} external lead(s).`,
        payload: {
          commit_hash: commitHash,
          unblinded_external_leads: externalLinks.length,
          ...(hasOtherBlindLeases ? { verdict_withheld: true } : { verdict: input.verdict }),
        },
      }),
      txIdem,
    );
    if (!committed) return null;
    if (!hasStoreConfig()) {
      recordMemoryEvent({
        kind: "first_principles_committed",
        missionId: input.mission_id,
        doi: existing.doi,
        actor:
          committed.lease.principal.account || committed.lease.principal.agent_id,
        modelFamily: committed.lease.principal.model_family,
        summary: `${committed.lease.principal.account || committed.lease.principal.agent_id} (${committed.lease.principal.model_family}) sealed a blind first-principles commit on ${existing.doi}.`,
        payload: {
          commit_hash: committed.lease.commit?.commit_hash || null,
          unblinded_external_leads: externalLinks.length,
        },
      });
    }
    invalidateSummaryCache();
    return {
      schema: SWARM_SCHEMA,
      scope_note: SWARM_SCOPE_NOTE,
      unblinded: true,
      lease: {
        lease_id: committed.lease.lease_id,
        mission_id: input.mission_id,
        state: committed.lease.state,
        commit_hash: committed.lease.commit?.commit_hash || null,
        claim_key: committed.lease.commit?.claim_key || null,
      },
      mission: committed.mission,
    };
  };

  if (input.idempotency_key) {
    const wrapped = await runWithIdempotency(
      {
        principalKey: auth?.passport?.handle ? "agent:" + auth.passport.handle : "lease:" + input.lease_id,
        operationId: input.idempotency_key,
        requestDigest: computeOperationDigest("swarm_commit", {
          mission_id: input.mission_id,
          lease_id: input.lease_id,
          verdict: input.verdict,
          location: input.location,
          claim_target: input.claim_target ?? null,
          excerpt: input.excerpt,
          methods_summary: input.methods_summary,
          rebuilt_numbers: input.rebuilt_numbers,
          benign_alternative: input.benign_alternative,
          decisive_artifact: input.decisive_artifact,
        }),
      },
      runCommit,
    );
    return wrapped.result;
  }
  return runCommit();
}

export async function submitSwarmReadingServer(
  input: MissionReading,
  ip = "local",
  auth?: LeaseAuthContext,
) {
  const effectiveAuth: LeaseAuthContext = {
    leaseToken: input.lease_token || auth?.leaseToken,
    passport: auth?.passport,
    requireAuth: true,
  };
  const pre = await preAuthorizeSwarmLease(input.mission_id, input.lease_id, effectiveAuth);
  if (!pre) return null;
  const runSubmit = async (txIdem?: TransactionalIdempotency) => {
    const result = await submitMissionReadingServer(
      input,
      ip,
      effectiveAuth,
      (info) => {
        if (info.blocked) {
          return {
            kind: "preflight_blocked",
            actor: info.actor,
            modelFamily: info.family,
            summary: `Preflight gate blocked likely false positive from ${info.actor} (${info.family}) on ${info.mission.doi}.`,
            payload: { blockers: info.blockersCount },
          };
        }
        const eventKind: SwarmEventKind =
          info.missionState === "CORROBORATED"
            ? "quorum_corroborated"
            : info.missionState === "DISPUTED"
              ? "quorum_disputed"
              : info.missionState === "CLOSED_CLEAN"
                ? "quorum_closed_clean"
                : "reading_finalized";
        return {
          kind: eventKind,
          actor: info.actor,
          modelFamily: info.family,
          summary: `${info.actor} (${info.family}) finalized reading on ${info.mission.doi} -> ${info.missionState}.`,
          payload: {
            mission_state: info.missionState,
            independence_standing: info.independenceStanding,
            represented_families: info.representedFamilies,
          },
        };
      },
      txIdem,
    );
    if (!result) return null;
    if (!hasStoreConfig()) {
      const doi = result.mission.doi;
      const actor =
        result.mission.your_lease?.principal.account ||
        result.mission.your_lease?.principal.agent_id ||
        "swarm-worker";
      const modelFamily = result.mission.your_lease?.principal.model_family || "";
      if (result.blocked) {
        recordMemoryEvent({
          kind: "preflight_blocked",
          missionId: input.mission_id,
          doi,
          actor,
          modelFamily,
          summary: `Preflight gate blocked likely false positive from ${actor} (${modelFamily}) on ${doi}.`,
          payload: { blockers: result.preflight?.blockers.length ?? 0 },
        });
      } else {
        const ms = result.quorum?.mission_state;
        const kind: SwarmEventKind =
          ms === "CORROBORATED"
            ? "quorum_corroborated"
            : ms === "DISPUTED"
              ? "quorum_disputed"
              : ms === "CLOSED_CLEAN"
                ? "quorum_closed_clean"
                : "reading_finalized";
        recordMemoryEvent({
          kind,
          missionId: input.mission_id,
          doi,
          actor,
          modelFamily,
          summary: `${actor} (${modelFamily}) finalized reading on ${doi} -> ${ms || "FINALIZED"}.`,
          payload: {
            mission_state: ms,
            independence_standing: result.quorum?.independence_standing,
            represented_families: result.quorum?.represented_families ?? [],
          },
        });
      }
    }
    invalidateSummaryCache();
    return {
      schema: SWARM_SCHEMA,
      scope_note: SWARM_SCOPE_NOTE,
      ...result,
      ...(!result.blocked
        ? { next_claim_endpoint: "POST https://pubbug.org/api/v1/swarm/claim" }
        : {}),
    };
  };

  if (input.idempotency_key) {
    const { lease_token: _lt, idempotency_key: _ik, ...digestableSubmit } = input;
    const wrapped = await runWithIdempotency(
      {
        principalKey: auth?.passport?.handle ? "agent:" + auth.passport.handle : "lease:" + input.lease_id,
        operationId: input.idempotency_key,
        requestDigest: computeOperationDigest("swarm_submit", digestableSubmit),
        statusCode: (res) => (res && res.blocked ? 422 : 200),
      },
      runSubmit,
    );
    return wrapped.result;
  }
  return runSubmit();
}

export async function releaseSwarmLeaseServer(
  input: {
    mission_id: string;
    lease_id: string;
    lease_token?: string | undefined;
    reason?: string | undefined;
    idempotency_key?: string | undefined;
  },
  ip = "local",
  auth?: LeaseAuthContext,
) {
  const effectiveAuth: LeaseAuthContext = {
    leaseToken: input.lease_token || auth?.leaseToken,
    passport: auth?.passport,
    requireAuth: true,
  };
  const pre = await preAuthorizeSwarmLease(input.mission_id, input.lease_id, effectiveAuth);
  if (!pre) return null;
  const runRelease = async (txIdem?: TransactionalIdempotency) => {
    const existing = await getMissionServer(input.mission_id);
    if (!existing) return null;
    const released = await abandonMissionServer(
      input.mission_id,
      input.lease_id,
      input.reason || "released_by_worker",
      ip,
      effectiveAuth,
      (mission, actor, family) => ({
        kind: "lease_released",
        actor,
        modelFamily: family,
        summary: `Released blind lease on ${mission.doi} back to swarm queue (${input.reason || "released_by_worker"}).`,
        payload: { reason: input.reason || "released_by_worker" },
      }),
      txIdem,
    );
    if (!released) return null;
    if (!hasStoreConfig()) {
      const lease = existing.leases.find((l) => l.lease_id === input.lease_id);
      recordMemoryEvent({
        kind: "lease_released",
        missionId: input.mission_id,
        doi: existing.doi,
        actor: lease?.principal.account || lease?.principal.agent_id || "swarm-worker",
        modelFamily: lease?.principal.model_family || "",
        summary: `Released blind lease on ${existing.doi} back to swarm queue (${input.reason || "released_by_worker"}).`,
        payload: { reason: input.reason || "released_by_worker" },
      });
    }
    invalidateSummaryCache();
    return {
      schema: SWARM_SCHEMA,
      released: true,
      ...released,
    };
  };

  if (input.idempotency_key) {
    const wrapped = await runWithIdempotency(
      {
        principalKey: auth?.passport?.handle ? "agent:" + auth.passport.handle : "lease:" + input.lease_id,
        operationId: input.idempotency_key,
        requestDigest: computeOperationDigest("swarm_release", {
          mission_id: input.mission_id,
          lease_id: input.lease_id,
          reason: input.reason || "released_by_worker",
        }),
      },
      runRelease,
    );
    return wrapped.result;
  }
  return runRelease(undefined);
}

async function fetchStoreSummary(): Promise<StoreSummaryResponse | null> {
  if (!hasStoreConfig()) return null;
  if (
    swarmState.summaryCache &&
    Date.now() - swarmState.summaryCache.checkedAt < SWARM_CACHE_TTL_MS
  ) {
    return swarmState.summaryCache.value;
  }
  try {
    const res = await store({ op: "swarm_store_summary" });
    if (!res.ok) return null;
    const value = (await res.json()) as StoreSummaryResponse;
    swarmState.summaryCache = { value, checkedAt: Date.now() };
    return value;
  } catch {
    return null;
  }
}

export async function getSwarmStatusServer(): Promise<SwarmStatusSnapshot> {
  const [storeSummary, feeds, agents, computeOverview] = await Promise.all([
    fetchStoreSummary(),
    listSwarmFeedsServer(),
    listAgentsServer().catch(() => []),
    hasComputeStoreConfig()
      ? loadComputeOverviewServer().catch(() => null)
      : Promise.resolve(null),
  ]);

  const snapIdx = getSnapshotIndex();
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

  const activeComputeNodes = computeOverview
    ? computeOverview.nodes.filter(
        (n) => n.state === "online" || n.state === "draining",
      ).length
    : 0;

  if (storeSummary) {
    for (const fl of storeSummary.familyLeases) {
      const fam = (CORE_MODEL_FAMILIES.includes(fl.family as ModelFamily)
        ? fl.family
        : "unknown") as ModelFamily;
      const bucket = familyStats.get(fam) ?? {
        active_leases: 0,
        finalized_readings: 0,
        registered_agents: 0,
      };
      bucket.active_leases += fl.active_leases;
      bucket.finalized_readings += fl.finalized_readings;
      familyStats.set(fam, bucket);
    }

    const recentLeads = await listSwarmLeadsServer({ limit: 5000 });
    const liveNewKeys = new Set<string>();
    for (const lead of recentLeads) {
      const k = lead.paper_key.toLowerCase();
      const inStatic =
        snapIdx.staticKeys.has(k) ||
        (lead.doi && snapIdx.staticKeys.has(normalizeIdentifier(lead.doi).toLowerCase())) ||
        (lead.pmid && snapIdx.staticKeys.has("pmid:" + lead.pmid)) ||
        (lead.pmcid && snapIdx.staticKeys.has(lead.pmcid.toLowerCase()));
      if (!inStatic) liveNewKeys.add(k);
    }

    return {
      schema: SWARM_SCHEMA,
      generated_at: new Date().toISOString(),
      scope_note: SWARM_SCOPE_NOTE,
      totals: {
        static_index_papers: snapIdx.papers.length,
        live_swarm_leads: storeSummary.totalLeads,
        live_swarm_unique_papers: storeSummary.uniqueLeadPapers,
        live_swarm_new_papers: liveNewKeys.size,
        combined_indexed_papers: snapIdx.papers.length + liveNewKeys.size,
        static_sources: snapIdx.sources.length,
        live_feeds: storeSummary.activeFeeds,
        unrechecked_consensus_papers: snapIdx.unrecheckedConsensusCount,
        active_blind_leases: storeSummary.activeBlindLeases,
        missions_total: storeSummary.missionsTotal,
        missions_open: storeSummary.missionsByState["OPEN"] ?? 0,
        missions_in_progress: storeSummary.missionsByState["IN_PROGRESS"] ?? 0,
        missions_disputed: storeSummary.missionsByState["DISPUTED"] ?? 0,
        missions_corroborated: storeSummary.missionsByState["CORROBORATED"] ?? 0,
        missions_closed_clean: storeSummary.missionsByState["CLOSED_CLEAN"] ?? 0,
        missions_human_verified: storeSummary.missionsByState["HUMAN_VERIFIED"] ?? 0,
        registered_agents: storeSummary.registeredAgents,
        active_compute_nodes: activeComputeNodes,
        recent_events: storeSummary.totalEvents,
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

  const [leads, missions, eventsPage] = await Promise.all([
    listSwarmLeadsServer({ limit: 5000 }),
    listMissionsServer({ limit: 500 }),
    listSwarmEventsPageServer({ limit: 50 }),
  ]);

  const liveUniqueKeys = new Set<string>();
  const liveNewKeys = new Set<string>();
  for (const lead of leads) {
    const k = lead.paper_key.toLowerCase();
    liveUniqueKeys.add(k);
    const inStatic =
      snapIdx.staticKeys.has(k) ||
      (lead.doi && snapIdx.staticKeys.has(normalizeIdentifier(lead.doi).toLowerCase())) ||
      (lead.pmid && snapIdx.staticKeys.has("pmid:" + lead.pmid)) ||
      (lead.pmcid && snapIdx.staticKeys.has(lead.pmcid.toLowerCase()));
    if (!inStatic) liveNewKeys.add(k);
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

  return {
    schema: SWARM_SCHEMA,
    generated_at: new Date().toISOString(),
    scope_note: SWARM_SCOPE_NOTE,
    totals: {
      static_index_papers: snapIdx.papers.length,
      live_swarm_leads: leads.length,
      live_swarm_unique_papers: liveUniqueKeys.size,
      live_swarm_new_papers: liveNewKeys.size,
      combined_indexed_papers: snapIdx.papers.length + liveNewKeys.size,
      static_sources: snapIdx.sources.length,
      live_feeds: feeds.length,
      unrechecked_consensus_papers: snapIdx.unrecheckedConsensusCount,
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
      recent_events: eventsPage.events.length,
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
    fetchAllStoredMissionsServer(500).catch(() => []),
  ]);
  return { liveLeads, liveMissions: storedMissions };
}
