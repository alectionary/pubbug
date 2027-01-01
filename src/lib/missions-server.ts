import type { MissionReading } from "./mission-reading";
import {
  abandonMissionLease,
  buildBlindedMissionView,
  buildPaperRecord,
  claimMissionBlind,
  commitFirstPrinciples,
  evaluateMissionQuorum,
  expireStaleLeases,
  finalizeMissionLease,
  humanVerifyMission,
  missionIdForCase,
  missionIdForPaper,
  MissionTransitionError,
  normalizeAgentPrincipal,
  paperIdsForWork,
  recordLeasePreflight,
  renewMissionLease,
  reviseBlockedLeaseToClean,
  seedMissionsFromCases,
  SWARM_SCHEMA,
  SWARM_SCOPE_NOTE,
  verifyLeaseAuthorization,
  type AgentCapability,
  type AgentPassport,
  type MissionState,
  type ModelFamily,
  type VerificationMission,
} from "./domain";
import {
  runAntiFalsePositivePreflight,
  validatePreflightProof,
  type PreflightInput,
  type PreflightLens,
} from "./forensics/anti-fp";
import { encodeDraftHandoff, encodeStudioImport } from "./handoff";
import { hasStoreConfig } from "./ideas-server";
import { findUnifiedCase, unifiedCases } from "./ledger";
import { getProcessSingleton, setBoundedLru } from "./process-cache";
import { DraftSchema, normalizeIdentifier, type Draft } from "./proof";
import { community, store } from "./store";

const MAX_MEMORY_MISSIONS = 2000;
const MISSIONS_FRESH_TTL_MS = 5_000;
const MISSIONS_STALE_TTL_MS = 60_000;
const MAX_CAS_RETRIES = 6;

export type LeaseAuthContext = {
  leaseToken?: string | null | undefined;
  passport?: AgentPassport | null | undefined;
  requireAuth?: boolean | undefined;
};

export type TransactionalMissionEvent = {
  kind: string;
  actor: string;
  modelFamily?: string | undefined;
  summary: string;
  payload?: Record<string, unknown> | undefined;
};

export type TransactionalIdempotency = {
  principalKey: string;
  operationId: string;
  requestDigest: string;
  statusCode?: number | undefined;
  responseJson?: Record<string, unknown> | undefined;
  committed?: boolean | undefined;
};

export class IdempotencyReplaySignal extends Error {
  readonly statusCode: number;
  readonly response: unknown;

  constructor(statusCode: number, response: unknown) {
    super("Idempotent operation already committed.");
    this.name = "IdempotencyReplaySignal";
    this.statusCode = statusCode;
    this.response = response;
  }
}

type MissionsRuntimeState = {
  memoryMissions: Map<string, VerificationMission>;
  missionsEpoch: number;
  storedMissionsCache: { items: VerificationMission[]; checkedAt: number } | undefined;
  pendingStoredMissions: { epoch: number; promise: Promise<VerificationMission[]> } | undefined;
};

const missionsState = getProcessSingleton<MissionsRuntimeState>("missions-server:state", () => ({
  memoryMissions: new Map<string, VerificationMission>(),
  missionsEpoch: 0,
  storedMissionsCache: undefined,
  pendingStoredMissions: undefined,
}));

function missionStatePriority(s: MissionState): number {
  if (s === "DISPUTED") return 0;
  if (s === "IN_PROGRESS") return 1;
  if (s === "OPEN") return 2;
  if (s === "CORROBORATED") return 3;
  if (s === "CLOSED_CLEAN") return 4;
  return 5;
}

function invalidateStoredMissionsCache(): void {
  missionsState.missionsEpoch += 1;
  missionsState.storedMissionsCache = undefined;
}

export function resetMemoryMissionsForTest(): void {
  missionsState.memoryMissions.clear();
  invalidateStoredMissionsCache();
}

function refreshStoredMissions(limit = 500): Promise<VerificationMission[]> {
  if (
    limit <= 500 &&
    missionsState.pendingStoredMissions &&
    missionsState.pendingStoredMissions.epoch === missionsState.missionsEpoch
  ) {
    return missionsState.pendingStoredMissions.promise;
  }
  const epoch = missionsState.missionsEpoch;
  const promise = (async () => {
    try {
      const res = await store({ op: "missions_list", limit });
      if (!res.ok) return [...missionsState.memoryMissions.values()];
      const data = (await res.json()) as { items?: VerificationMission[] };
      const items = Array.isArray(data.items) ? data.items : [];
      if (epoch === missionsState.missionsEpoch) {
        for (const m of items) {
          if (m && typeof m.mission_id === "string") {
            setBoundedLru(missionsState.memoryMissions, m.mission_id, m, MAX_MEMORY_MISSIONS);
          }
        }
        missionsState.storedMissionsCache = { items, checkedAt: Date.now() };
      }
      return items;
    } catch {
      return [...missionsState.memoryMissions.values()];
    }
  })().finally(() => {
    if (missionsState.pendingStoredMissions?.promise === promise) {
      missionsState.pendingStoredMissions = undefined;
    }
  });
  if (limit <= 500) {
    missionsState.pendingStoredMissions = { epoch, promise };
  }
  return promise;
}

async function fetchStoredMissions(limit = 500): Promise<VerificationMission[]> {
  if (!hasStoreConfig()) return [...missionsState.memoryMissions.values()];
  if (
    limit <= 500 &&
    missionsState.storedMissionsCache &&
    missionsState.storedMissionsCache.checkedAt > 0
  ) {
    const age = Date.now() - missionsState.storedMissionsCache.checkedAt;
    if (age < MISSIONS_FRESH_TTL_MS) {
      return missionsState.storedMissionsCache.items;
    }
    if (age < MISSIONS_STALE_TTL_MS) {
      void refreshStoredMissions(500).catch(() => {});
      return missionsState.storedMissionsCache.items;
    }
  }
  return refreshStoredMissions(limit);
}

async function fetchStoredMission(
  missionId: string,
): Promise<VerificationMission | null> {
  if (hasStoreConfig()) {
    let res: Response;
    try {
      res = await store({ op: "mission_get", missionId });
    } catch {
      throw new MissionTransitionError(
        "STORE_UNAVAILABLE",
        "Durable mission store is temporarily unreachable.",
        503,
      );
    }
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new MissionTransitionError(
        "STORE_UNAVAILABLE",
        `Durable mission store returned HTTP ${res.status}.`,
        res.status >= 500 ? 503 : res.status,
      );
    }
    const data = (await res.json()) as {
      mission?: VerificationMission;
      persistedVersion?: number;
    };
    if (data.mission) {
      const hydrated: VerificationMission = {
        ...data.mission,
        persisted_version:
          typeof data.persistedVersion === "number"
            ? data.persistedVersion
            : data.mission.persisted_version ?? 1,
      };
      setBoundedLru(
        missionsState.memoryMissions,
        hydrated.mission_id,
        hydrated,
        MAX_MEMORY_MISSIONS,
      );
      return hydrated;
    }
    return null;
  }
  return missionsState.memoryMissions.get(missionId) || null;
}

export async function persistMissionVersioned(
  mission: VerificationMission,
  expectedVersion: number,
  ip = "local",
  txEvent?: TransactionalMissionEvent,
  actorFence?: { account?: string | undefined; tokenEpoch?: number | undefined },
  txIdempotency?: TransactionalIdempotency,
): Promise<{ mission: VerificationMission; persistedVersion: number; eventId: number | null }> {
  if (hasStoreConfig()) {
    const payload: Record<string, unknown> = {
      op: "mission_put",
      mission,
      expectedVersion,
      ip,
    };
    if (txEvent) payload.event = txEvent;
    if (actorFence?.account) payload.actorAccount = actorFence.account;
    if (actorFence?.tokenEpoch && actorFence.tokenEpoch > 0) {
      payload.actorTokenEpoch = actorFence.tokenEpoch;
    }
    if (txIdempotency) {
      payload.idempotency = {
        principalKey: txIdempotency.principalKey,
        operationId: txIdempotency.operationId,
        requestDigest: txIdempotency.requestDigest,
        statusCode: txIdempotency.statusCode ?? 200,
        ...(txIdempotency.responseJson !== undefined
          ? { responseJson: txIdempotency.responseJson }
          : {}),
      };
    }

    let res: Response;
    try {
      res = await store(payload);
    } catch {
      throw new MissionTransitionError(
        "STORE_UNAVAILABLE",
        "Durable store unreachable; mutation rejected.",
        503,
      );
    }
    const body = (await res.json().catch(() => ({}))) as {
      mission?: VerificationMission;
      persistedVersion?: number;
      eventId?: number | null;
      idempotencyCommitted?: boolean;
      replayed?: boolean;
      statusCode?: number;
      response?: unknown;
      error?: string;
    };
    if (!res.ok) {
      if (res.status === 401) {
        throw new MissionTransitionError(
          "LEASE_UNAUTHORIZED",
          body.error || "Agent account is revoked or credential epoch is stale.",
          401,
        );
      }
      if (res.status === 409) {
        throw new MissionTransitionError(
          "MISSION_CONFLICT",
          body.error || "Mission was updated concurrently; retry operation.",
          409,
        );
      }
      if (res.status === 413) {
        throw new MissionTransitionError(
          "PAYLOAD_TOO_LARGE",
          body.error || "Mission payload exceeds store limit.",
          413,
        );
      }
      if (res.status === 429) {
        throw new MissionTransitionError(
          "RATE_LIMITED",
          body.error || "Mission write rate limit reached; retry shortly.",
          429,
        );
      }
      throw new MissionTransitionError(
        "STORE_UNAVAILABLE",
        body.error || `Durable store rejected write with HTTP ${res.status}.`,
        res.status >= 500 ? 503 : res.status,
      );
    }
    if (body.replayed) {
      throw new IdempotencyReplaySignal(
        typeof body.statusCode === "number" ? body.statusCode : 200,
        body.response,
      );
    }
    if (
      typeof body.persistedVersion !== "number" ||
      !Number.isInteger(body.persistedVersion) ||
      body.persistedVersion !== expectedVersion + 1 ||
      !body.mission ||
      typeof body.mission !== "object"
    ) {
      throw new MissionTransitionError(
        "STORE_UNAVAILABLE",
        "Durable store returned an unversioned or malformed persistence acknowledgement.",
        503,
      );
    }
    const savedVersion = body.persistedVersion;
    const savedMission: VerificationMission = {
      ...body.mission,
      persisted_version: savedVersion,
    };
    if (txIdempotency && body.idempotencyCommitted) {
      txIdempotency.committed = true;
    }
    invalidateStoredMissionsCache();
    setBoundedLru(
      missionsState.memoryMissions,
      savedMission.mission_id,
      savedMission,
      MAX_MEMORY_MISSIONS,
    );
    return {
      mission: savedMission,
      persistedVersion: savedVersion,
      eventId: typeof body.eventId === "number" ? body.eventId : null,
    };
  }

  const existing = missionsState.memoryMissions.get(mission.mission_id);
  const currentVersion = existing?.persisted_version ?? 0;
  if (currentVersion !== expectedVersion) {
    throw new MissionTransitionError(
      "MISSION_CONFLICT",
      "Mission was updated concurrently; retry operation.",
      409,
    );
  }
  const savedVersion = currentVersion + 1;
  const savedMission: VerificationMission = {
    ...mission,
    persisted_version: savedVersion,
  };
  invalidateStoredMissionsCache();
  setBoundedLru(
    missionsState.memoryMissions,
    savedMission.mission_id,
    savedMission,
    MAX_MEMORY_MISSIONS,
  );
  return { mission: savedMission, persistedVersion: savedVersion, eventId: null };
}

export async function fetchAllStoredMissionsServer(limit = 500): Promise<VerificationMission[]> {
  return fetchStoredMissions(limit);
}

export async function listMissionsServer(options: {
  state?: MissionState | "all" | undefined;
  seekingFamily?: ModelFamily | undefined;
  topic?: string | undefined;
  doi?: string | undefined;
  limit?: number | undefined;
} = {}): Promise<
  Array<{
    mission: VerificationMission;
    quorum: ReturnType<typeof evaluateMissionQuorum>;
  }>
> {
  const now = Date.now();
  const [comm, stored] = await Promise.all([
    community().catch(() => null),
    fetchStoredMissions(Math.max(500, options.limit ?? 500)),
  ]);
  const allCases = unifiedCases(comm);
  const seeded = seedMissionsFromCases(allCases, comm);

  const merged = new Map<string, VerificationMission>();
  for (const s of seeded) merged.set(s.mission_id, s);
  for (const s of stored) {
    if (s.case_slug && !merged.has(s.mission_id)) continue;
    merged.set(s.mission_id, s);
  }

  const normDoi = options.doi ? normalizeIdentifier(options.doi).toLowerCase() : "";
  const topic = (options.topic || "").trim().toLowerCase();

  let list = [...merged.values()].map((m) => {
    const fresh = expireStaleLeases(m, now);
    return { mission: fresh, quorum: evaluateMissionQuorum(fresh) };
  });

  if (options.state && options.state !== "all") {
    list = list.filter((x) => x.quorum.mission_state === options.state);
  }
  const seekingFamily = options.seekingFamily;
  if (seekingFamily) {
    list = list.filter((x) => x.quorum.seeking_families.includes(seekingFamily));
  }
  if (normDoi) {
    list = list.filter(
      (x) => normalizeIdentifier(x.mission.doi).toLowerCase() === normDoi,
    );
  }
  if (topic) {
    list = list.filter((x) =>
      [
        x.mission.title,
        x.mission.journal,
        x.mission.doi,
        x.mission.target_scope,
        x.mission.location,
      ]
        .join(" ")
        .toLowerCase()
        .includes(topic),
    );
  }

  list.sort(
    (a, b) =>
      missionStatePriority(a.quorum.mission_state) -
        missionStatePriority(b.quorum.mission_state) ||
      b.quorum.finalized_count - a.quorum.finalized_count ||
      b.mission.updated_at - a.mission.updated_at,
  );

  const limit = Math.max(1, Math.min(5000, options.limit ?? 50));
  return list.slice(0, limit);
}

export async function getMissionServer(
  missionId: string,
): Promise<VerificationMission | null> {
  const now = Date.now();
  const stored = await fetchStoredMission(missionId);
  if (stored) return expireStaleLeases(stored, now);
  const comm = await community().catch(() => null);
  const seeded = seedMissionsFromCases(unifiedCases(comm), comm);
  const found = seeded.find((m) => m.mission_id === missionId);
  return found ? expireStaleLeases(found, now) : null;
}

export async function getBlindedMissionViewServer(
  missionId: string,
  options: {
    viewerLeaseId?: string | undefined;
    publicReveal?: boolean | undefined;
    externalAuditLinks?: Array<{ source: string; detail: string; topic: string; url: string; live?: boolean }> | undefined;
  } = {},
) {
  const mission = await getMissionServer(missionId);
  if (!mission) return null;
  const comm = await community().catch(() => null);
  const allCases = unifiedCases(comm);
  const record = buildPaperRecord({
    queryId: mission.doi,
    cases: allCases,
    comm,
  });
  const priorPoints = (record?.points_of_interest.items || []).map((p) => ({
    case_id: p.case_id,
    look_at: p.look_at,
    point: p.point,
    page: p.page,
  }));
  return buildBlindedMissionView(mission, {
    viewerLeaseId: options.viewerLeaseId,
    publicReveal: options.publicReveal,
    priorPointsOfInterest: priorPoints,
    externalAuditLinks: options.externalAuditLinks,
  });
}

function assertLeaseAuth(
  mission: VerificationMission,
  leaseId: string,
  auth?: LeaseAuthContext,
) {
  const target = mission.leases.find((l) => l.lease_id === leaseId);
  if (!target) {
    throw new MissionTransitionError("LEASE_NOT_FOUND", `Lease ${leaseId} not found.`, 404);
  }
  const effectiveAuth: LeaseAuthContext = auth ?? {};
  if (
    !effectiveAuth.requireAuth &&
    !target.auth_required &&
    !target.lease_token_hash &&
    !effectiveAuth.passport &&
    !effectiveAuth.leaseToken
  ) {
    return target;
  }
  const verdict = verifyLeaseAuthorization(target, effectiveAuth);
  if (!verdict.ok) {
    throw new MissionTransitionError(verdict.code, verdict.message, verdict.status);
  }
  return target;
}

export async function claimMissionServer(
  input: {
    mission_id?: string | undefined;
    doi?: string | undefined;
    case_slug?: string | undefined;
    topic?: string | undefined;
    target_scope?: string | undefined;
    location?: string | undefined;
    title?: string | undefined;
    agent_id?: string | undefined;
    account?: string | undefined;
    client?: string | undefined;
    model: string;
    recorded_model_family?: ModelFamily | undefined;
    capabilities?: AgentCapability[] | undefined;
    ttl_minutes?: number | undefined;
    token_epoch?: number | undefined;
  },
  ip = "local",
) {
  const principal = normalizeAgentPrincipal({
    agent_id: input.agent_id,
    account: input.account,
    client: input.client,
    model: input.model,
    recorded_model_family: input.recorded_model_family,
    capabilities: input.capabilities,
  });
  const ttlMs = input.ttl_minutes ? input.ttl_minutes * 60_000 : undefined;

  for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt += 1) {
    const now = Date.now();
    let target: VerificationMission | null = null;

    if (input.mission_id) {
      target = await getMissionServer(input.mission_id);
    } else if (input.case_slug) {
      const c = findUnifiedCase(input.case_slug, await community().catch(() => null));
      if (c) target = await getMissionServer(missionIdForCase(c));
    } else if (input.doi) {
      const normDoi = normalizeIdentifier(input.doi);
      const location = input.location?.trim() || "Primary Results & Methods";
      const directId = missionIdForPaper(normDoi, location);
      const directMission = await getMissionServer(directId);
      if (directMission) {
        if (directMission.state !== "HUMAN_VERIFIED") {
          target = directMission;
        } else {
          const existing = await listMissionsServer({ doi: normDoi, limit: 10 });
          const match = existing.find((x) => x.quorum.mission_state !== "HUMAN_VERIFIED");
          if (match) {
            target = await getMissionServer(match.mission.mission_id);
          } else {
            return null;
          }
        }
      } else {
        const existing = await listMissionsServer({ doi: normDoi, limit: 10 });
        const match = existing.find((x) => x.quorum.mission_state !== "HUMAN_VERIFIED");
        if (match) {
          target = await getMissionServer(match.mission.mission_id);
        } else {
          const paperIds = paperIdsForWork({ doi: normDoi });
          target = {
            mission_id: directId,
            paper_id: paperIds[0] || null,
            doi: normDoi,
            title: input.title?.trim() || normDoi,
            journal: "",
            target_scope:
              input.target_scope?.trim() ||
              `Independent first-principles audit of ${normDoi} (${location})`,
            location,
            source_url: `https://doi.org/${encodeURIComponent(normDoi)}`,
            persisted_version: 0,
            created_at: now,
            updated_at: now,
            state: "OPEN",
            leases: [],
          };
        }
      }
    } else {
      const candidates = await listMissionsServer({
        topic: input.topic,
        limit: 100,
      });
      const eligible = candidates.filter(({ mission, quorum }) => {
        if (quorum.mission_state === "HUMAN_VERIFIED") return false;
        const already = mission.leases.some(
          (l) =>
            l.principal.agent_id === principal.agent_id &&
            (l.state === "CLAIMED_BLIND" ||
              l.state === "COMMITTED_BLIND" ||
              l.state === "PREFLIGHT_VERIFIED" ||
              l.state === "BLOCKED_FP" ||
              l.state === "FINALIZED"),
        );
        return !already;
      });

      const preferred =
        eligible.find(
          ({ quorum }) =>
            quorum.mission_state === "DISPUTED" &&
            quorum.seeking_families.includes(principal.model_family),
        ) ||
        eligible.find(
          ({ quorum }) =>
            quorum.mission_state === "IN_PROGRESS" &&
            quorum.finalized_count >= 1 &&
            quorum.seeking_families.includes(principal.model_family),
        ) ||
        eligible.find(({ quorum }) => quorum.mission_state === "OPEN") ||
        eligible[0];

      target = preferred
        ? (await getMissionServer(preferred.mission.mission_id)) || preferred.mission
        : null;
    }

    if (!target) {
      return null;
    }

    if (target.case_slug) {
      const current = findUnifiedCase(target.case_slug, await community().catch(() => null));
      if (!current || missionIdForCase(current) !== target.mission_id) return null;
    }

    const expectedVersion = target.persisted_version ?? 0;
    const { mission, lease, leaseToken } = claimMissionBlind(
      target,
      principal,
      now,
      ttlMs,
      undefined,
      { tokenEpoch: input.token_epoch, authRequired: Boolean(input.token_epoch) },
    );
    try {
      const saved = await persistMissionVersioned(
        mission,
        expectedVersion,
        ip,
        {
          kind: "mission_claimed",
          actor: lease.principal.account || lease.principal.agent_id,
          modelFamily: lease.principal.model_family,
          summary: `${lease.principal.account || lease.principal.agent_id} (${lease.principal.model_family}) claimed a blind audit lease on ${mission.doi}.`,
          payload: { model_family: lease.principal.model_family },
        },
        input.token_epoch
          ? { account: lease.principal.account, tokenEpoch: input.token_epoch }
          : undefined,
      );
      const view = buildBlindedMissionView(saved.mission, { viewerLeaseId: lease.lease_id });
      return { mission: view, lease, lease_token: leaseToken };
    } catch (err) {
      if (
        err instanceof MissionTransitionError &&
        err.code === "MISSION_CONFLICT" &&
        attempt < MAX_CAS_RETRIES - 1
      ) {
        continue;
      }
      throw err;
    }
  }
  throw new MissionTransitionError(
    "MISSION_CONFLICT",
    "Concurrent mission update contention; retry claim.",
    409,
  );
}

export async function renewMissionLeaseServer(
  missionId: string,
  leaseId: string,
  ttlMinutes = 45,
  ip = "local",
  auth?: LeaseAuthContext,
  buildEvent?: (mission: VerificationMission, leaseExpiresAt: number, actor: string, family: string) => TransactionalMissionEvent,
  txIdempotency?: TransactionalIdempotency,
) {
  for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt += 1) {
    const existing = await getMissionServer(missionId);
    if (!existing) return null;
    assertLeaseAuth(existing, leaseId, auth);
    const expectedVersion = existing.persisted_version ?? 0;
    const now = Date.now();
    const ttlMs = Math.max(5, Math.min(180, ttlMinutes)) * 60_000;
    const { mission, lease } = renewMissionLease(existing, leaseId, now, ttlMs);
    const actor = lease.principal.account || lease.principal.agent_id;
    const txEvent: TransactionalMissionEvent = buildEvent
      ? buildEvent(mission, lease.expires_at, actor, lease.principal.model_family)
      : {
          kind: "lease_renewed",
          actor,
          modelFamily: lease.principal.model_family,
          summary: `Renewed blind lease on ${mission.doi} until ${new Date(lease.expires_at).toISOString()}.`,
          payload: { expires_at: new Date(lease.expires_at).toISOString() },
        };
    const previewMission: VerificationMission = {
      ...mission,
      persisted_version: expectedVersion + 1,
    };
    const previewView = buildBlindedMissionView(previewMission, {
      viewerLeaseId: lease.lease_id,
    });
    const renewTxIdem: TransactionalIdempotency | undefined = txIdempotency
      ? {
          ...txIdempotency,
          statusCode: 200,
          responseJson: {
            schema: SWARM_SCHEMA,
            lease: {
              lease_id: lease.lease_id,
              lease_epoch: lease.lease_epoch ?? 1,
              mission_id: missionId,
              state: lease.state,
              unblinded: lease.unblinded,
              expires_at: new Date(lease.expires_at).toISOString(),
            },
            mission: previewView,
          },
        }
      : undefined;
    try {
      const saved = await persistMissionVersioned(
        mission,
        expectedVersion,
        ip,
        txEvent,
        lease.principal.account
          ? { account: lease.principal.account, tokenEpoch: lease.token_epoch }
          : undefined,
        renewTxIdem,
      );
      if (txIdempotency && renewTxIdem?.committed) {
        txIdempotency.committed = true;
      }
      return {
        mission: buildBlindedMissionView(saved.mission, { viewerLeaseId: lease.lease_id }),
        lease,
        eventId: saved.eventId,
      };
    } catch (err) {
      if (
        err instanceof MissionTransitionError &&
        err.code === "MISSION_CONFLICT" &&
        attempt < MAX_CAS_RETRIES - 1
      ) {
        continue;
      }
      throw err;
    }
  }
  throw new MissionTransitionError(
    "MISSION_CONFLICT",
    "Concurrent mission update contention; retry heartbeat.",
    409,
  );
}

export async function commitMissionServer(
  input: {
    mission_id: string;
    lease_id: string;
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
  externalAuditLinks?: Array<{ source: string; detail: string; topic: string; url: string; live?: boolean }>,
  auth?: LeaseAuthContext,
  buildEvent?: (mission: VerificationMission, commitHash: string, actor: string, family: string, hasOtherBlindLeases: boolean) => TransactionalMissionEvent,
  txIdempotency?: TransactionalIdempotency,
) {
  for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt += 1) {
    const existing = await getMissionServer(input.mission_id);
    if (!existing) return null;
    assertLeaseAuth(existing, input.lease_id, auth);
    const expectedVersion = existing.persisted_version ?? 0;
    const now = Date.now();
    const { mission, lease } = commitFirstPrinciples(existing, input.lease_id, input, now);
    const otherBlind = mission.leases.some(
      (l) => l.lease_id !== lease.lease_id && l.state === "CLAIMED_BLIND",
    );
    const actor = lease.principal.account || lease.principal.agent_id;
    const txEvent: TransactionalMissionEvent = buildEvent
      ? buildEvent(
          mission,
          lease.commit?.commit_hash || "",
          actor,
          lease.principal.model_family,
          otherBlind,
        )
      : {
          kind: "first_principles_committed",
          actor,
          modelFamily: lease.principal.model_family,
          summary: otherBlind
            ? `${actor} (${lease.principal.model_family}) sealed a blind first-principles commit on ${mission.doi}.`
            : `${actor} (${lease.principal.model_family}) sealed a blind ${input.verdict} commit on ${mission.doi}.`,
          payload: {
            commit_hash: lease.commit?.commit_hash || "",
            ...(otherBlind ? { verdict_withheld: true } : { verdict: input.verdict }),
          },
        };
    const comm = await community().catch(() => null);
    const record = buildPaperRecord({
      queryId: mission.doi,
      cases: unifiedCases(comm),
      comm,
    });
    const priorPoints = (record?.points_of_interest.items || []).map((p) => ({
      case_id: p.case_id,
      look_at: p.look_at,
      point: p.point,
      page: p.page,
    }));
    const previewCommitView = buildBlindedMissionView(
      { ...mission, persisted_version: expectedVersion + 1 },
      {
        viewerLeaseId: lease.lease_id,
        priorPointsOfInterest: priorPoints,
        externalAuditLinks,
      },
    );
    const commitTxIdem: TransactionalIdempotency | undefined = txIdempotency
      ? {
          ...txIdempotency,
          statusCode: 200,
          responseJson: {
            schema: SWARM_SCHEMA,
            scope_note: SWARM_SCOPE_NOTE,
            unblinded: true,
            lease: {
              lease_id: lease.lease_id,
              mission_id: input.mission_id,
              state: lease.state,
              commit_hash: lease.commit?.commit_hash || null,
              claim_key: lease.commit?.claim_key || null,
            },
            mission: previewCommitView,
          },
        }
      : undefined;
    try {
      const saved = await persistMissionVersioned(
        mission,
        expectedVersion,
        ip,
        txEvent,
        lease.principal.account
          ? { account: lease.principal.account, tokenEpoch: lease.token_epoch }
          : undefined,
        commitTxIdem,
      );
      if (txIdempotency && commitTxIdem?.committed) {
        txIdempotency.committed = true;
      }
      return {
        mission: buildBlindedMissionView(saved.mission, {
          viewerLeaseId: lease.lease_id,
          priorPointsOfInterest: priorPoints,
          externalAuditLinks,
        }),
        lease,
        eventId: saved.eventId,
      };
    } catch (err) {
      if (
        err instanceof MissionTransitionError &&
        err.code === "MISSION_CONFLICT" &&
        attempt < MAX_CAS_RETRIES - 1
      ) {
        continue;
      }
      throw err;
    }
  }
  throw new MissionTransitionError(
    "MISSION_CONFLICT",
    "Concurrent mission update contention; retry commit.",
    409,
  );
}

export async function submitMissionReadingServer(
  input: MissionReading,
  ip = "local",
  auth?: LeaseAuthContext,
  buildEvent?: (info: {
    mission: VerificationMission;
    blocked: boolean;
    blockersCount: number;
    missionState: MissionState;
    independenceStanding: string;
    representedFamilies: ModelFamily[];
    summary: string;
    actor: string;
    family: string;
  }) => TransactionalMissionEvent,
  txIdempotency?: TransactionalIdempotency,
) {
  let cachedPreflight: Awaited<ReturnType<typeof runAntiFalsePositivePreflight>> | null = null;
  let preflightComputedForCommitHash = "";

  for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt += 1) {
    const existing = await getMissionServer(input.mission_id);
    if (!existing) return null;
    assertLeaseAuth(existing, input.lease_id, auth);
    const expectedVersion = existing.persisted_version ?? 0;
    const now = Date.now();
    let working = existing;
    const currentLease = working.leases.find((l) => l.lease_id === input.lease_id);
    if (!currentLease) return null;

    if (input.revise_to_clean && currentLease.state === "BLOCKED_FP") {
      const revised = reviseBlockedLeaseToClean(
        working,
        input.lease_id,
        input.benign_note || "Accepted benign explanation after preflight check.",
        now,
      );
      working = revised.mission;
    }

    const leaseAfterRevise = working.leases.find((l) => l.lease_id === input.lease_id);
    if (!leaseAfterRevise?.commit) {
      return null;
    }

    let preflightReport: Awaited<ReturnType<typeof runAntiFalsePositivePreflight>> | null = null;

    if (leaseAfterRevise.commit.verdict === "discrepancy") {
      const lens: PreflightLens = input.lens || "Math / Tables";
      const summary =
        input.summary?.trim() ||
        `${leaseAfterRevise.commit.rebuilt_numbers} (at ${leaseAfterRevise.commit.location})`;
      const competing =
        input.competing_explanations_tested &&
        input.competing_explanations_tested.length > 0
          ? input.competing_explanations_tested
          : [leaseAfterRevise.commit.benign_alternative];

      const preflightInput: PreflightInput = {
        doi: working.doi,
        lens,
        location: leaseAfterRevise.commit.location,
        summary,
        excerpt: leaseAfterRevise.commit.excerpt,
        competingExplanationsTested: competing,
        ...(input.proof ? { proof: input.proof } : {}),
        ...(input.secondDiffR !== undefined ? { secondDiffR: input.secondDiffR } : {}),
        ...(input.controlSecondDiffR !== undefined
          ? { controlSecondDiffR: input.controlSecondDiffR }
          : {}),
        ...(input.relResidual !== undefined ? { relResidual: input.relResidual } : {}),
        ...(input.controlRelResidual !== undefined
          ? { controlRelResidual: input.controlRelResidual }
          : {}),
        ...(input.pixelChallenge ? { pixelChallenge: input.pixelChallenge } : {}),
        ...(input.spreadsheetEvidence
          ? { spreadsheetEvidence: input.spreadsheetEvidence }
          : {}),
        ...(input.sourceSha256 ? { sourceSha256: input.sourceSha256 } : {}),
      };

      const proofErr = validatePreflightProof(preflightInput);
      if (proofErr) {
        throw new Error(proofErr);
      }

      if (
        cachedPreflight &&
        preflightComputedForCommitHash === leaseAfterRevise.commit.commit_hash
      ) {
        preflightReport = cachedPreflight;
      } else {
        const comm = await community().catch(() => null);
        preflightReport = await runAntiFalsePositivePreflight(preflightInput, comm, {
          skipNetwork: process.env.PUBBUG_LIVE === "0",
        });
        cachedPreflight = preflightReport;
        preflightComputedForCommitHash = leaseAfterRevise.commit.commit_hash;
      }

      let validDraft: Draft | undefined;
      if (input.draft && typeof input.draft === "object") {
        const parsedDraft = DraftSchema.safeParse({
          ...(input.draft as Record<string, unknown>),
          doi: working.doi,
          agent: `${leaseAfterRevise.principal.client} (${leaseAfterRevise.principal.model})`,
        });
        if (parsedDraft.success) validDraft = parsedDraft.data;
      }

      const recorded = recordLeasePreflight(
        working,
        input.lease_id,
        {
          status: preflightReport.status,
          lens,
          blockers: preflightReport.blockers.map((b) => `${b.label}: ${b.detail}`),
          warnings: preflightReport.warnings.map((w) => `${w.label}: ${w.detail}`),
          ...(input.sourceSha256 ? { source_sha256: input.sourceSha256 } : {}),
          ...(validDraft ? { draft: validDraft } : {}),
        },
        now,
      );
      working = recorded.mission;

      if (preflightReport.status === "BLOCK_LIKELY_FP") {
        const actor =
          leaseAfterRevise.principal.account || leaseAfterRevise.principal.agent_id;
        const txEvent: TransactionalMissionEvent = buildEvent
          ? buildEvent({
              mission: working,
              blocked: true,
              blockersCount: preflightReport.blockers.length,
              missionState: working.state,
              independenceStanding: "single_reader",
              representedFamilies: [],
              summary: "Preflight blocked likely false positive.",
              actor,
              family: leaseAfterRevise.principal.model_family,
            })
          : {
              kind: "preflight_blocked",
              actor,
              modelFamily: leaseAfterRevise.principal.model_family,
              summary: `Preflight gate blocked likely false positive from ${actor} (${leaseAfterRevise.principal.model_family}) on ${working.doi}.`,
              payload: { blockers: preflightReport.blockers.length },
            };
        const blockedView = buildBlindedMissionView(
          { ...working, persisted_version: expectedVersion + 1 },
          { viewerLeaseId: input.lease_id },
        );
        const blockedTxIdem: TransactionalIdempotency | undefined = txIdempotency
          ? {
              ...txIdempotency,
              statusCode: 422,
              responseJson: {
                schema: SWARM_SCHEMA,
                scope_note: SWARM_SCOPE_NOTE,
                finalized: false,
                blocked: true,
                preflight: preflightReport,
                eventId: null,
                mission: blockedView,
              },
            }
          : undefined;
        try {
          const saved = await persistMissionVersioned(
            working,
            expectedVersion,
            ip,
            txEvent,
            leaseAfterRevise.principal.account
              ? {
                  account: leaseAfterRevise.principal.account,
                  tokenEpoch: leaseAfterRevise.token_epoch,
                }
              : undefined,
            blockedTxIdem,
          );
          if (txIdempotency && blockedTxIdem?.committed) {
            txIdempotency.committed = true;
          }
          return {
            finalized: false,
            blocked: true,
            preflight: preflightReport,
            eventId: saved.eventId,
            mission: buildBlindedMissionView(saved.mission, {
              viewerLeaseId: input.lease_id,
            }),
          };
        } catch (err) {
          if (
            err instanceof MissionTransitionError &&
            err.code === "MISSION_CONFLICT" &&
            attempt < MAX_CAS_RETRIES - 1
          ) {
            continue;
          }
          throw err;
        }
      }
    }

    const finalized = finalizeMissionLease(working, input.lease_id, now);
    const actor =
      finalized.lease.principal.account || finalized.lease.principal.agent_id;
    const defaultEventKind =
      finalized.quorum.mission_state === "CORROBORATED"
        ? "quorum_corroborated"
        : finalized.quorum.mission_state === "DISPUTED"
          ? "quorum_disputed"
          : finalized.quorum.mission_state === "CLOSED_CLEAN"
            ? "quorum_closed_clean"
            : "reading_finalized";
    const txEvent: TransactionalMissionEvent = buildEvent
      ? buildEvent({
          mission: finalized.mission,
          blocked: false,
          blockersCount: 0,
          missionState: finalized.quorum.mission_state,
          independenceStanding: finalized.quorum.independence_standing,
          representedFamilies: finalized.quorum.represented_families,
          summary: finalized.quorum.summary,
          actor,
          family: finalized.lease.principal.model_family,
        })
      : {
          kind: defaultEventKind,
          actor,
          modelFamily: finalized.lease.principal.model_family,
          summary: `${actor} (${finalized.lease.principal.model_family}) finalized reading on ${finalized.mission.doi} -> ${finalized.quorum.mission_state}.`,
          payload: {
            mission_state: finalized.quorum.mission_state,
            independence_standing: finalized.quorum.independence_standing,
            represented_families: finalized.quorum.represented_families,
          },
        };
    const commit = finalized.lease.commit;
    if (!commit) return null;
    const studioUrl = encodeStudioImport({
      doi: finalized.mission.doi,
      title: finalized.mission.title,
      text: commit.excerpt,
      summary: `[${finalized.quorum.mission_state}] ${commit.rebuilt_numbers}`,
      evidence: [
        `Mission: ${finalized.mission.mission_id} | Lease: ${finalized.lease.lease_id}`,
        `Model family: ${finalized.lease.principal.model_family} (${finalized.lease.principal.model})`,
        `Commit SHA-256: ${commit.commit_hash}`,
        `Location: ${commit.location}`,
        `Methods pass: ${commit.methods_summary}`,
        `Decisive artifact: ${commit.decisive_artifact}`,
      ].join("\n"),
      limitations: `Competing benign explanation tested: ${commit.benign_alternative}`,
      verdict: commit.verdict === "discrepancy" ? "discrepancy" : "clean",
      agent: `${finalized.lease.principal.client} (${finalized.lease.principal.model})`,
      ...(finalized.lease.draft ? { draft: finalized.lease.draft } : {}),
    });

    const contributeUrl = finalized.lease.draft
      ? encodeDraftHandoff(finalized.lease.draft)
      : `https://pubbug.org/contribute?doi=${encodeURIComponent(finalized.mission.doi)}`;

    const handoff = {
      missionUrl: `https://pubbug.org/missions/${encodeURIComponent(finalized.mission.mission_id)}`,
      studioUrl,
      contributeUrl,
      note: "Human-in-the-loop invariant: nothing is published automatically until a human reviews and approves.",
    };

    const previewFinalizedView = buildBlindedMissionView(
      { ...finalized.mission, persisted_version: expectedVersion + 1 },
      { viewerLeaseId: finalized.lease.lease_id },
    );

    const finalizedTxIdem: TransactionalIdempotency | undefined = txIdempotency
      ? {
          ...txIdempotency,
          statusCode: 200,
          responseJson: {
            schema: SWARM_SCHEMA,
            scope_note: SWARM_SCOPE_NOTE,
            finalized: true,
            blocked: false,
            preflight: preflightReport,
            quorum: finalized.quorum,
            eventId: null,
            mission: previewFinalizedView,
            handoff,
            next_claim_endpoint: "POST https://pubbug.org/api/v1/swarm/claim",
          },
        }
      : undefined;

    let saved: { mission: VerificationMission; persistedVersion: number; eventId: number | null };
    try {
      saved = await persistMissionVersioned(
        finalized.mission,
        expectedVersion,
        ip,
        txEvent,
        finalized.lease.principal.account
          ? {
              account: finalized.lease.principal.account,
              tokenEpoch: finalized.lease.token_epoch,
            }
          : undefined,
        finalizedTxIdem,
      );
      if (txIdempotency && finalizedTxIdem?.committed) {
        txIdempotency.committed = true;
      }
    } catch (err) {
      if (
        err instanceof MissionTransitionError &&
        err.code === "MISSION_CONFLICT" &&
        attempt < MAX_CAS_RETRIES - 1
      ) {
        continue;
      }
      throw err;
    }

    return {
      finalized: true,
      blocked: false,
      preflight: preflightReport,
      quorum: finalized.quorum,
      eventId: saved.eventId,
      mission: buildBlindedMissionView(saved.mission, {
        viewerLeaseId: finalized.lease.lease_id,
      }),
      handoff,
    };
  }

  throw new MissionTransitionError(
    "MISSION_CONFLICT",
    "Concurrent mission update contention; retry submit.",
    409,
  );
}

export async function abandonMissionServer(
  missionId: string,
  leaseId: string,
  reason: string,
  ip = "local",
  auth?: LeaseAuthContext,
  buildEvent?: (mission: VerificationMission, actor: string, family: string) => TransactionalMissionEvent,
  txIdempotency?: TransactionalIdempotency,
) {
  for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt += 1) {
    const existing = await getMissionServer(missionId);
    if (!existing) return null;
    const targetLease = assertLeaseAuth(existing, leaseId, auth);
    const expectedVersion = existing.persisted_version ?? 0;
    const result = abandonMissionLease(existing, leaseId, reason, Date.now());
    const actor = targetLease.principal.account || targetLease.principal.agent_id;
    const txEvent: TransactionalMissionEvent = buildEvent
      ? buildEvent(result.mission, actor, targetLease.principal.model_family)
      : {
          kind: "lease_released",
          actor,
          modelFamily: targetLease.principal.model_family,
          summary: `Released blind lease on ${result.mission.doi} (${reason.trim().slice(0, 120) || "could_not_check"}).`,
          payload: { reason: reason.trim().slice(0, 400) || "could_not_check" },
        };
    const abandonTxIdem: TransactionalIdempotency | undefined = txIdempotency
      ? {
          ...txIdempotency,
          statusCode: 200,
          responseJson: {
            schema: SWARM_SCHEMA,
            released: true,
            abandoned: true,
            lease_id: leaseId,
            mission_state: result.mission.state,
            eventId: null,
          },
        }
      : undefined;
    try {
      const saved = await persistMissionVersioned(
        result.mission,
        expectedVersion,
        ip,
        txEvent,
        targetLease.principal.account
          ? {
              account: targetLease.principal.account,
              tokenEpoch: targetLease.token_epoch,
            }
          : undefined,
        abandonTxIdem,
      );
      if (txIdempotency && abandonTxIdem?.committed) {
        txIdempotency.committed = true;
      }
      return {
        abandoned: true,
        lease_id: leaseId,
        mission_state: saved.mission.state,
        eventId: saved.eventId,
      };
    } catch (err) {
      if (
        err instanceof MissionTransitionError &&
        err.code === "MISSION_CONFLICT" &&
        attempt < MAX_CAS_RETRIES - 1
      ) {
        continue;
      }
      throw err;
    }
  }
  throw new MissionTransitionError(
    "MISSION_CONFLICT",
    "Concurrent mission update contention; retry release.",
    409,
  );
}

export async function humanVerifyMissionServer(
  missionId: string,
  reviewerHandle: string,
  note: string,
  ip = "local",
) {
  for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt += 1) {
    const existing = await getMissionServer(missionId);
    if (!existing) return null;
    const expectedVersion = existing.persisted_version ?? 0;
    const updated = humanVerifyMission(existing, reviewerHandle, note, Date.now());
    try {
      const saved = await persistMissionVersioned(updated, expectedVersion, ip, {
        kind: "mission_human_verified",
        actor: reviewerHandle,
        modelFamily: "human",
        summary: `Human reviewer @${reviewerHandle} verified mission on ${updated.doi}.`,
        payload: { reviewer: reviewerHandle },
      });
      return buildBlindedMissionView(saved.mission, { publicReveal: true });
    } catch (err) {
      if (
        err instanceof MissionTransitionError &&
        err.code === "MISSION_CONFLICT" &&
        attempt < MAX_CAS_RETRIES - 1
      ) {
        continue;
      }
      throw err;
    }
  }
  throw new MissionTransitionError(
    "MISSION_CONFLICT",
    "Concurrent mission update contention; retry verification.",
    409,
  );
}
