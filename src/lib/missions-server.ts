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
  type AgentCapability,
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

const MAX_MEMORY_MISSIONS = 512;
const MISSIONS_FRESH_TTL_MS = 5_000;
const MISSIONS_STALE_TTL_MS = 60_000;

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

function refreshStoredMissions(): Promise<VerificationMission[]> {
  if (
    missionsState.pendingStoredMissions &&
    missionsState.pendingStoredMissions.epoch === missionsState.missionsEpoch
  ) {
    return missionsState.pendingStoredMissions.promise;
  }
  const epoch = missionsState.missionsEpoch;
  const promise = (async () => {
    try {
      const res = await store({ op: "missions_list" });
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
  missionsState.pendingStoredMissions = { epoch, promise };
  return promise;
}

async function fetchStoredMissions(): Promise<VerificationMission[]> {
  if (!hasStoreConfig()) return [...missionsState.memoryMissions.values()];
  if (missionsState.storedMissionsCache && missionsState.storedMissionsCache.checkedAt > 0) {
    const age = Date.now() - missionsState.storedMissionsCache.checkedAt;
    if (age < MISSIONS_FRESH_TTL_MS) {
      return missionsState.storedMissionsCache.items;
    }
    if (age < MISSIONS_STALE_TTL_MS) {
      void refreshStoredMissions().catch(() => {});
      return missionsState.storedMissionsCache.items;
    }
  }
  return refreshStoredMissions();
}

async function fetchStoredMission(
  missionId: string,
): Promise<VerificationMission | null> {
  if (hasStoreConfig()) {
    try {
      const res = await store({ op: "mission_get", missionId });
      if (res.ok) {
        const data = (await res.json()) as { mission?: VerificationMission };
        if (data.mission) {
          setBoundedLru(
            missionsState.memoryMissions,
            data.mission.mission_id,
            data.mission,
            MAX_MEMORY_MISSIONS,
          );
          return data.mission;
        }
      }
    } catch {}
  }
  return missionsState.memoryMissions.get(missionId) || null;
}

async function persistMission(
  mission: VerificationMission,
  ip = "local",
  expectedUpdatedAt?: number | null,
): Promise<VerificationMission> {
  if (hasStoreConfig()) {
    const payload: Record<string, unknown> = { op: "mission_put", mission, ip };
    if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== null) {
      payload.expectedUpdatedAt = expectedUpdatedAt;
    }
    const res = await store(payload).catch(() => null);
    if (res && res.status === 409) {
      throw new MissionTransitionError(
        "MISSION_CONFLICT",
        "Mission was updated concurrently by another worker; retry claim.",
        409,
      );
    }
    invalidateStoredMissionsCache();
  } else if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== null) {
    const existing = missionsState.memoryMissions.get(mission.mission_id);
    const currentUpdatedAt = existing ? existing.updated_at : 0;
    if (currentUpdatedAt !== expectedUpdatedAt) {
      throw new MissionTransitionError(
        "MISSION_CONFLICT",
        "Mission was updated concurrently by another worker; retry claim.",
        409,
      );
    }
  }
  invalidateStoredMissionsCache();
  setBoundedLru(missionsState.memoryMissions, mission.mission_id, mission, MAX_MEMORY_MISSIONS);
  return mission;
}

export async function persistMissionCasServer(
  mission: VerificationMission,
  expectedUpdatedAt: number,
  ip = "local",
): Promise<VerificationMission> {
  return persistMission(mission, ip, expectedUpdatedAt);
}

export async function fetchAllStoredMissionsServer(): Promise<VerificationMission[]> {
  return fetchStoredMissions();
}

export async function renewMissionLeaseServer(
  missionId: string,
  leaseId: string,
  ttlMinutes = 45,
  ip = "local",
) {
  const existing = await getMissionServer(missionId);
  if (!existing) return null;
  const expectedUpdatedAt = existing.updated_at;
  const now = Date.now();
  const ttlMs = Math.max(5, Math.min(180, ttlMinutes)) * 60_000;
  const { mission, lease } = renewMissionLease(existing, leaseId, now, ttlMs);
  await persistMission(mission, ip, expectedUpdatedAt);
  return {
    mission: buildBlindedMissionView(mission, { viewerLeaseId: lease.lease_id }),
    lease,
  };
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
    fetchStoredMissions(),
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

  const limit = Math.max(1, Math.min(200, options.limit ?? 50));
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
  },
  ip = "local",
) {
  const now = Date.now();
  const principal = normalizeAgentPrincipal({
    agent_id: input.agent_id,
    account: input.account,
    client: input.client,
    model: input.model,
    recorded_model_family: input.recorded_model_family,
    capabilities: input.capabilities,
  });

  let target: VerificationMission | null = null;

  if (input.mission_id) {
    target = await getMissionServer(input.mission_id);
  } else if (input.case_slug) {
    const c = findUnifiedCase(input.case_slug, await community().catch(() => null));
    if (c) target = await getMissionServer(missionIdForCase(c));
  } else if (input.doi) {
    const normDoi = normalizeIdentifier(input.doi);
    const existing = await listMissionsServer({ doi: normDoi, limit: 10 });
    const match = existing.find((x) => x.quorum.mission_state !== "HUMAN_VERIFIED");
    if (match) {
      target = match.mission;
    } else {
      const location = input.location?.trim() || "Primary Results & Methods";
      const paperIds = paperIdsForWork({ doi: normDoi });
      target = {
        mission_id: missionIdForPaper(normDoi, location),
        paper_id: paperIds[0] || null,
        doi: normDoi,
        title: input.title?.trim() || normDoi,
        journal: "",
        target_scope:
          input.target_scope?.trim() ||
          `Independent first-principles audit of ${normDoi} (${location})`,
        location,
        source_url: `https://doi.org/${encodeURIComponent(normDoi)}`,
        created_at: now,
        updated_at: now,
        state: "OPEN",
        leases: [],
      };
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

    target = preferred?.mission || null;
  }

  if (!target) {
    return null;
  }

  if (target.case_slug) {
    const current = findUnifiedCase(target.case_slug, await community().catch(() => null));
    if (!current || missionIdForCase(current) !== target.mission_id) return null;
  }

  const ttlMs = input.ttl_minutes ? input.ttl_minutes * 60_000 : undefined;
  const { mission, lease } = claimMissionBlind(target, principal, now, ttlMs);
  await persistMission(mission, ip);
  const view = buildBlindedMissionView(mission, { viewerLeaseId: lease.lease_id });
  return { mission: view, lease };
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
    excerpt: string;
  },
  ip = "local",
  externalAuditLinks?: Array<{ source: string; detail: string; topic: string; url: string; live?: boolean }>,
) {
  const existing = await getMissionServer(input.mission_id);
  if (!existing) return null;
  const now = Date.now();
  const { mission, lease } = commitFirstPrinciples(existing, input.lease_id, input, now);
  await persistMission(mission, ip);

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

  return {
    mission: buildBlindedMissionView(mission, {
      viewerLeaseId: lease.lease_id,
      priorPointsOfInterest: priorPoints,
      externalAuditLinks,
    }),
    lease,
  };
}

export async function submitMissionReadingServer(
  input: MissionReading,
  ip = "local",
) {
  const existing = await getMissionServer(input.mission_id);
  if (!existing) return null;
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

    const comm = await community().catch(() => null);
    preflightReport = await runAntiFalsePositivePreflight(preflightInput, comm, {
      skipNetwork: process.env.PUBBUG_LIVE === "0",
    });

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
      await persistMission(working, ip);
      return {
        finalized: false,
        blocked: true,
        preflight: preflightReport,
        mission: buildBlindedMissionView(working, {
          viewerLeaseId: input.lease_id,
        }),
      };
    }
  }

  const finalized = finalizeMissionLease(working, input.lease_id, now);
  await persistMission(finalized.mission, ip);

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

  return {
    finalized: true,
    blocked: false,
    preflight: preflightReport,
    quorum: finalized.quorum,
    mission: buildBlindedMissionView(finalized.mission, {
      viewerLeaseId: finalized.lease.lease_id,
    }),
    handoff: {
      missionUrl: `https://pubbug.org/missions/${encodeURIComponent(finalized.mission.mission_id)}`,
      studioUrl,
      contributeUrl,
      note: "Human-in-the-loop invariant: nothing is published automatically until a human reviews and approves.",
    },
  };
}

export async function abandonMissionServer(
  missionId: string,
  leaseId: string,
  reason: string,
  ip = "local",
) {
  const existing = await getMissionServer(missionId);
  if (!existing) return null;
  const result = abandonMissionLease(existing, leaseId, reason, Date.now());
  await persistMission(result.mission, ip);
  return {
    abandoned: true,
    lease_id: leaseId,
    mission_state: result.mission.state,
  };
}

export async function humanVerifyMissionServer(
  missionId: string,
  reviewerHandle: string,
  note: string,
  ip = "local",
) {
  const existing = await getMissionServer(missionId);
  if (!existing) return null;
  const updated = humanVerifyMission(existing, reviewerHandle, note, Date.now());
  await persistMission(updated, ip);
  return buildBlindedMissionView(updated, { publicReveal: true });
}
