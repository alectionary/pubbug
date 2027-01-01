import { randomBytes, timingSafeEqual } from "node:crypto";
import { appliesTo } from "../review-scope";
import { z } from "zod";
import type { CommunitySnapshot, UnifiedCase } from "../ledger";
import { normalizeIdentifier, type Draft } from "../proof";
import type { AgentPassport } from "./agent-passport";
import { paperIdsForWork, type CanonicalPaperId } from "./paper-id";
import {
  AGENT_SOVEREIGNTY_NOTICE,
  FIRST_PRINCIPLES_PASS,
  UNTRUSTED_DATA_WARNING,
} from "./protocol";
import {
  independentReaders,
  namedAccount,
  resolveModelFamily,
  sha256Hex,
  type IndependenceStatus,
  type ModelFamily,
} from "./recompute";

export type MissionState =
  | "OPEN"
  | "IN_PROGRESS"
  | "CORROBORATED"
  | "DISPUTED"
  | "CLOSED_CLEAN"
  | "HUMAN_VERIFIED";

export type LeaseState =
  | "CLAIMED_BLIND"
  | "COMMITTED_BLIND"
  | "PREFLIGHT_VERIFIED"
  | "BLOCKED_FP"
  | "FINALIZED"
  | "EXPIRED"
  | "ABANDONED";

export type MissionVerdict = "clean" | "discrepancy";

export type PreflightOutcomeStatus =
  | "PASS"
  | "WARN"
  | "WARN_CHECK_CONTEXT"
  | "BLOCK_LIKELY_FP";

export const AGENT_CAPABILITIES = [
  "math-tables",
  "spreadsheets",
  "spectra-vector",
  "ml-code",
  "image-blot",
  "citations",
  "first-principles",
] as const;

export type AgentCapability = (typeof AGENT_CAPABILITIES)[number];

export type AgentPrincipal = {
  agent_id: string;
  account: string;
  client: string;
  model: string;
  model_family: ModelFamily;
  capabilities: AgentCapability[];
};

export type FirstPrinciplesCommit = {
  methods_summary: string;
  rebuilt_numbers: string;
  benign_alternative: string;
  decisive_artifact: string;
  verdict: MissionVerdict;
  location: string;
  claim_target?: string | undefined;
  claim_key?: string | undefined;
  excerpt: string;
  commit_hash: string;
  committed_at: number;
};

export type LeasePreflightReceipt = {
  status: PreflightOutcomeStatus;
  lens: string;
  blockers: string[];
  warnings: string[];
  digest: string;
  source_sha256?: string;
  checked_at: number;
};

export type LeaseRevisionRecord = {
  commit: FirstPrinciplesCommit;
  preflight?: LeasePreflightReceipt | undefined;
  revised_at: number;
};

export type BlindLease = {
  lease_id: string;
  mission_id: string;
  principal: AgentPrincipal;
  state: LeaseState;
  unblinded: boolean;
  claimed_at: number;
  expires_at: number;
  lease_epoch?: number | undefined;
  token_epoch?: number | undefined;
  lease_token_hash?: string | undefined;
  auth_required?: boolean | undefined;
  commit?: FirstPrinciplesCommit;
  original_commit?: FirstPrinciplesCommit | undefined;
  preflight?: LeasePreflightReceipt;
  prior_preflight?: LeasePreflightReceipt | undefined;
  revision_history?: LeaseRevisionRecord[] | undefined;
  finalized_at?: number;
  abandon_reason?: string;
  draft?: Draft;
};

export type VerificationMission = {
  mission_id: string;
  paper_id: CanonicalPaperId | null;
  doi: string;
  title: string;
  journal: string;
  target_scope: string;
  location: string;
  source_url: string;
  case_slug?: string;
  claim_revision?: string;
  persisted_version?: number | undefined;
  created_at: number;
  updated_at: number;
  state: MissionState;
  human_verified_by?: string;
  human_verified_at?: number;
  human_note?: string;
  leases: BlindLease[];
};

export type QuorumAssessment = {
  mission_state: MissionState;
  independence_standing: IndependenceStatus;
  finalized_count: number;
  imported_count: number;
  blind_finalized_count: number;
  discrepancy_count: number;
  clean_count: number;
  active_blind_leases: number;
  represented_families: ModelFamily[];
  seeking_families: ModelFamily[];
  needs_tie_breaker: boolean;
  human_handoff_ready: boolean;
  summary: string;
};

export type MissionTransitionErrorCode =
  | "MISSION_ALREADY_HUMAN_VERIFIED"
  | "MISSION_CONFLICT"
  | "LEASE_NOT_FOUND"
  | "LEASE_ALREADY_ACTIVE"
  | "LEASE_ALREADY_FINALIZED"
  | "LEASE_EXPIRED"
  | "LEASE_UNAUTHORIZED"
  | "LEASE_FORBIDDEN"
  | "INVALID_STATE_TRANSITION"
  | "PREFLIGHT_REQUIRED_FOR_DISCREPANCY"
  | "PREFLIGHT_BLOCKED_FP"
  | "HUMAN_VERIFY_REQUIRES_FINALIZED_READING"
  | "STORE_UNAVAILABLE"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "IDEMPOTENCY_CONFLICT";

export class MissionTransitionError extends Error {
  readonly code: MissionTransitionErrorCode;
  readonly httpStatus: number;

  constructor(code: MissionTransitionErrorCode, message: string, httpStatus = 409) {
    super(message);
    this.name = "MissionTransitionError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export const DEFAULT_LEASE_TTL_MS = 45 * 60 * 1000;

const CORE_MODEL_FAMILIES: readonly ModelFamily[] = [
  "claude",
  "openai",
  "gemini",
  "deepseek",
  "human",
];

export const ClaimMissionInputSchema = z.object({
  mission_id: z.string().trim().min(3).max(80).optional(),
  doi: z.string().trim().min(4).max(180).optional(),
  case_slug: z.string().trim().min(2).max(160).optional(),
  topic: z.string().trim().max(80).optional(),
  target_scope: z.string().trim().max(300).optional(),
  location: z.string().trim().max(160).optional(),
  title: z.string().trim().max(300).optional(),
  agent_id: z.string().trim().min(2).max(80).optional(),
  account: z.string().trim().max(60).optional(),
  client: z.string().trim().min(2).max(60).default("mcp-agent"),
  model: z.string().trim().min(2).max(80),
  capabilities: z.array(z.enum(AGENT_CAPABILITIES)).max(7).optional(),
  ttl_minutes: z.number().int().min(5).max(180).optional(),
});

export const CommitFirstPrinciplesInputSchema = z.object({
  mission_id: z.string().trim().min(3).max(80),
  lease_id: z.string().trim().min(3).max(80),
  lease_token: z.string().trim().min(10).max(160).optional(),
  idempotency_key: z.string().trim().min(4).max(120).optional(),
  methods_summary: z.string().trim().min(20).max(2000),
  rebuilt_numbers: z.string().trim().min(8).max(2000),
  benign_alternative: z.string().trim().min(12).max(1500),
  decisive_artifact: z.string().trim().min(8).max(800),
  verdict: z.enum(["clean", "discrepancy"]),
  location: z.string().trim().min(2).max(160),
  claim_target: z.string().trim().min(2).max(160).optional(),
  excerpt: z.string().trim().min(8).max(1500),
});

export function hashLeaseToken(token: string): string {
  return sha256Hex("lease-token:" + token.trim());
}

function cleanClaimSegment(value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\bfigs?\.\s*/g, "figure-")
    .replace(/\bfigures?\s+/g, "figure-")
    .replace(/\btabs?\.\s*/g, "table-")
    .replace(/\btables?\s+/g, "table-")
    .replace(/\bsupp(?:lementary|lement)?\b\.?\s*/g, "supplement-")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/\btable-s(\d+[a-z]?)\b/g, "supplement-table-$1")
    .replace(/\bfigure-s(\d+[a-z]?)\b/g, "supplement-figure-$1");
}

const SUBORDINATE_LOCATOR_PREFIX =
  /^(?:row|rows|col|cols|column|columns|cell|cells|panel|panels|line|lines|entry|entries|section|sec|part|sheet|page|pages|p|pp|note|notes|footnote|footnotes|baseline|total|totals|summary|subgroup|subgroups|arm|arms|cohort|cohorts|group|groups|outcome|outcomes|model|models|header|headers|footer|legend|caption|axis|bar|bars|curve|curves|lane|lanes|band|bands|blot|blots)(?:-|$)/;

const SECOND_ARTIFACT_RE =
  /(?:^|-)(?:supplement-|supp-)?(?:table|tables|tab|tabs|figure|figures|fig|figs|equation|equations|eq|eqs|eqn|eqns|box|boxes|appendix|appendices|app|supplement|supplementary)-(?:s?\d+[a-z]?|[a-z]|(?:ix|iv|vi{0,3}|i{2,3}|x{1,2}(?:ix|iv|vi{0,3}|i{1,3})?))(?:-|$)/;

const DOTTED_SUBNUMBER_RE =
  /\b(?:table|tab\.?|figure|fig\.?|equation|eq\.?|box|appendix)\s*s?\d+\.\d+/i;

function splitClaimAnchor(location: string): { anchor: string; detail: string } {
  const norm = cleanClaimSegment(location);
  if (DOTTED_SUBNUMBER_RE.test(location)) {
    return { anchor: "", detail: norm };
  }
  const m = norm.match(
    /^((?:supplement-)?(?:table|figure|equation|box|appendix)-\d+[a-z]?)(?:-(.+))?$/,
  );
  if (!m) return { anchor: "", detail: norm };
  const anchor = m[1] || "";
  const detail = m[2] || "";
  if (!detail) return { anchor, detail: "" };
  if (SECOND_ARTIFACT_RE.test(detail) || !SUBORDINATE_LOCATOR_PREFIX.test(detail)) {
    return { anchor: "", detail: norm };
  }
  return { anchor, detail };
}

export function normalizeClaimKey(location: string, claimTarget?: string): string {
  const locNorm = cleanClaimSegment(location);
  const targetNorm =
    claimTarget && claimTarget.trim() ? cleanClaimSegment(claimTarget) : "";
  const combined =
    targetNorm && targetNorm !== locNorm ? `${locNorm}::${targetNorm}` : locNorm;
  if (combined.length <= 120) return combined;
  return `${combined.slice(0, 96)}:${sha256Hex(combined).slice(0, 16)}`;
}

export function sameClaimTarget(
  a?: FirstPrinciplesCommit,
  b?: FirstPrinciplesCommit,
): boolean {
  if (!a || !b) return false;
  const keyA = normalizeClaimKey(a.location, a.claim_target);
  const keyB = normalizeClaimKey(b.location, b.claim_target);
  if (!keyA || !keyB) return false;
  if (keyA === keyB) return true;
  const tgtA = a.claim_target && a.claim_target.trim() ? cleanClaimSegment(a.claim_target) : "";
  const tgtB = b.claim_target && b.claim_target.trim() ? cleanClaimSegment(b.claim_target) : "";
  if (tgtA !== tgtB) return false;
  const pA = splitClaimAnchor(a.location);
  const pB = splitClaimAnchor(b.location);
  return Boolean(pA.anchor && pA.anchor === pB.anchor && (!pA.detail || !pB.detail));
}

export function verifyLeaseAuthorization(
  lease: BlindLease,
  auth: {
    leaseToken?: string | null | undefined;
    passport?: AgentPassport | null | undefined;
    requireAuth?: boolean | undefined;
  },
): { ok: true } | { ok: false; status: 401 | 403; code: MissionTransitionErrorCode; message: string } {
  if (auth.passport && auth.passport.status === "REVOKED") {
    return {
      ok: false,
      status: 401,
      code: "LEASE_UNAUTHORIZED",
      message: "Agent API key has been revoked.",
    };
  }
  if (
    lease.state === "ABANDONED" &&
    (lease.abandon_reason === "agent_revoked" || lease.abandon_reason === "agent_key_rotated")
  ) {
    return {
      ok: false,
      status: 401,
      code: "LEASE_UNAUTHORIZED",
      message: "Lease was invalidated because its owning agent key was revoked or rotated.",
    };
  }
  const storedTokenHash = lease.lease_token_hash || "";
  const hasStoredTokenHash = Boolean(storedTokenHash);
  const providedToken = (auth.leaseToken || "").trim();
  let tokenMatches = false;
  if (hasStoredTokenHash && providedToken) {
    const providedHash = Buffer.from(hashLeaseToken(providedToken));
    const expectedHash = Buffer.from(storedTokenHash);
    tokenMatches =
      providedHash.length === expectedHash.length &&
      timingSafeEqual(providedHash, expectedHash);
  }
  let passportMatches = false;
  if (auth.passport && lease.principal.account) {
    if (auth.passport.handle !== lease.principal.account) {
      if (!tokenMatches) {
        return {
          ok: false,
          status: 403,
          code: "LEASE_FORBIDDEN",
          message: "Authenticated agent does not own this lease.",
        };
      }
    } else if (
      typeof lease.token_epoch === "number" &&
      lease.token_epoch > 0 &&
      auth.passport.token_epoch !== lease.token_epoch
    ) {
      return {
        ok: false,
        status: 401,
        code: "LEASE_UNAUTHORIZED",
        message: "Agent credential epoch is stale for this lease.",
      };
    } else {
      passportMatches = true;
    }
  }
  if (tokenMatches || passportMatches) return { ok: true };
  if (auth.requireAuth || lease.auth_required || hasStoredTokenHash) {
    return {
      ok: false,
      status: providedToken || auth.passport ? 403 : 401,
      code: providedToken || auth.passport ? "LEASE_FORBIDDEN" : "LEASE_UNAUTHORIZED",
      message:
        "Valid lease_token (X-PubBug-Lease-Token or body lease_token) or owning agent Bearer key is required to mutate this lease.",
    };
  }
  return { ok: true };
}

export function normalizeAgentPrincipal(input: {
  agent_id?: string | undefined;
  account?: string | undefined;
  client?: string | undefined;
  model: string;
  recorded_model_family?: ModelFamily | undefined;
  capabilities?: AgentCapability[] | undefined;
}): AgentPrincipal {
  const client = (input.client || "mcp-agent").trim().slice(0, 60) || "mcp-agent";
  const model = input.model.trim().slice(0, 80);
  const modelFamily = resolveModelFamily(model, input.recorded_model_family);
  const account = (input.account || "").trim().toLowerCase().slice(0, 60);
  const rawId = (input.agent_id || "").trim();
  const slugBase = rawId || `${account || client}:${model}`.toLowerCase();
  const agentId = slugBase
    .replace(/[^a-z0-9._:@-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return {
    agent_id: agentId || "agent-" + sha256Hex(`${client}:${model}`).slice(0, 10),
    account,
    client,
    model,
    model_family: modelFamily,
    capabilities:
      input.capabilities && input.capabilities.length > 0
        ? [...new Set(input.capabilities)]
        : ["first-principles", "math-tables"],
  };
}

export function computeCommitHash(input: {
  mission_id: string;
  lease_id: string;
  agent_id: string;
  verdict: MissionVerdict;
  location: string;
  claim_target?: string | undefined;
  excerpt: string;
  methods_summary: string;
  rebuilt_numbers: string;
  benign_alternative: string;
  decisive_artifact: string;
}): string {
  return sha256Hex(
    JSON.stringify([
      "pubbug.commit.v1",
      input.mission_id,
      input.lease_id,
      input.agent_id,
      input.verdict,
      input.location.trim(),
      (input.claim_target || "").trim(),
      input.excerpt.trim(),
      input.methods_summary.trim(),
      input.rebuilt_numbers.trim(),
      input.benign_alternative.trim(),
      input.decisive_artifact.trim(),
    ]),
  );
}

export function computePreflightDigest(input: {
  mission_id: string;
  lease_id: string;
  status: PreflightOutcomeStatus;
  lens: string;
  blockers: string[];
  warnings: string[];
  source_sha256?: string;
}): string {
  return sha256Hex(
    JSON.stringify([
      "pubbug.preflight.v1",
      input.mission_id,
      input.lease_id,
      input.status,
      input.lens,
      input.blockers,
      input.warnings,
      input.source_sha256 || "",
    ]),
  );
}

export function isIndependentPair(a: AgentPrincipal, b: AgentPrincipal): boolean {
  return a.agent_id !== b.agent_id && independentReaders(a.account, a.model_family, b.account, b.model_family);
}

function hasCrossModelPair(leases: BlindLease[], requireMatchingClaim = false): boolean {
  for (let i = 0; i < leases.length; i++) {
    const a = leases[i];
    if (!a) continue;
    for (let j = i + 1; j < leases.length; j++) {
      const b = leases[j];
      if (!b) continue;
      if (!isIndependentPair(a.principal, b.principal)) continue;
      if (requireMatchingClaim && !sameClaimTarget(a.commit, b.commit)) continue;
      return true;
    }
  }
  return false;
}

export function computeMissionState(
  leases: BlindLease[],
  humanApproved: boolean,
): MissionState {
  if (humanApproved) return "HUMAN_VERIFIED";
  const finalizedDiscrepancy = leases.filter(
    (l) => l.state === "FINALIZED" && l.commit?.verdict === "discrepancy",
  );
  const finalizedClean = leases.filter(
    (l) => l.state === "FINALIZED" && l.commit?.verdict === "clean",
  );
  if (finalizedDiscrepancy.length > 0 && finalizedClean.length > 0) {
    return "DISPUTED";
  }
  if (hasCrossModelPair(finalizedDiscrepancy, true)) {
    return "CORROBORATED";
  }
  if (hasCrossModelPair(finalizedClean, false)) {
    return "CLOSED_CLEAN";
  }
  const hasActive = leases.some(
    (l) =>
      l.state === "CLAIMED_BLIND" ||
      l.state === "COMMITTED_BLIND" ||
      l.state === "PREFLIGHT_VERIFIED" ||
      l.state === "BLOCKED_FP" ||
      l.state === "FINALIZED",
  );
  return hasActive ? "IN_PROGRESS" : "OPEN";
}

function imported(lease: BlindLease) {
  return /^L-(?:SEED|REV)-/.test(lease.lease_id);
}

export function evaluateMissionQuorum(mission: VerificationMission): QuorumAssessment {
  const humanApproved = Boolean(mission.human_verified_by && mission.human_verified_at);
  const missionState = computeMissionState(mission.leases, humanApproved);
  const finalized = mission.leases.filter((l) => l.state === "FINALIZED");
  const prior = finalized.filter(imported).length;
  const discrepancy = finalized.filter((l) => l.commit?.verdict === "discrepancy");
  const clean = finalized.filter((l) => l.commit?.verdict === "clean");
  const activeBlind = mission.leases.filter((l) => l.state === "CLAIMED_BLIND").length;

  const representedFamilies = [
    ...new Set(finalized.map((l) => l.principal.model_family)),
  ];
  const seekingFamilies = CORE_MODEL_FAMILIES.filter(
    (fam) => !representedFamilies.includes(fam),
  );

  let independenceStanding: IndependenceStatus = "single_reader";
  if (missionState === "HUMAN_VERIFIED") {
    independenceStanding = "human_verified";
  } else if (missionState === "DISPUTED") {
    independenceStanding = "disputed";
  } else if (missionState === "CORROBORATED" || missionState === "CLOSED_CLEAN") {
    independenceStanding = finalized.some(l => l.principal.model_family === "human" && finalized.some(other => isIndependentPair(l.principal, other.principal)))
      ? "human_verified"
      : "cross_model_matched";
  } else if (finalized.length >= 2) {
    independenceStanding = "same_model_repeat";
  }

  let summary = "Open for first blind independent reading.";
  if (missionState === "HUMAN_VERIFIED") {
    summary = `Human reviewer @${mission.human_verified_by} verified this mission dossier (${finalized.length} finalized reading${finalized.length === 1 ? "" : "s"}).`;
  } else if (missionState === "DISPUTED") {
    summary = `Disputed across readers (${discrepancy.length} discrepancy vs ${clean.length} clean). Seeking an independent tie-breaker from ${seekingFamilies.join(", ")} or human arbitration.`;
  } else if (missionState === "CORROBORATED") {
    summary = `Corroborated discrepancy across ${representedFamilies.join(" + ")} (${discrepancy.length} finalized readings). Ready for human review.`;
  } else if (missionState === "CLOSED_CLEAN") {
    summary = `Corroborated clean/benign result across ${representedFamilies.join(" + ")} (${clean.length} finalized readings).`;
  } else if (finalized.length >= 2) {
    summary = `Independence unconfirmed (${representedFamilies.join(", ")}). Seeking an independent reader from ${seekingFamilies.join(", ")}.`;
  } else if (finalized.length === 1) {
    summary = `${prior ? "1 imported report" : "1 blind reading committed"} (${representedFamilies[0] || "unknown"}). Seeking an independent second reading from ${seekingFamilies.join(", ")}.`;
  } else if (activeBlind > 0) {
    summary = `${activeBlind} blinded reading${activeBlind === 1 ? "" : "s"} currently in progress.`;
  }

  if (prior && finalized.length > 1) {
    summary += ` Includes ${prior} imported ${prior === 1 ? "report" : "reports"} without a blind commitment.`;
  }
  return {
    mission_state: missionState,
    imported_count: prior,
    blind_finalized_count: finalized.length - prior,
    independence_standing: independenceStanding,
    finalized_count: finalized.length,
    discrepancy_count: discrepancy.length,
    clean_count: clean.length,
    active_blind_leases: activeBlind,
    represented_families: representedFamilies,
    seeking_families: seekingFamilies,
    needs_tie_breaker: missionState === "DISPUTED",
    human_handoff_ready: finalized.length >= 1,
    summary,
  };
}

export function expireStaleLeases(
  mission: VerificationMission,
  nowMs: number,
): VerificationMission {
  let changed = false;
  const leases = mission.leases.map((lease) => {
    if (lease.state === "CLAIMED_BLIND" && nowMs > lease.expires_at) {
      changed = true;
      return {
        ...lease,
        state: "EXPIRED" as const,
        unblinded: false,
      };
    }
    return lease;
  });
  if (!changed) return mission;
  const humanApproved = Boolean(mission.human_verified_by && mission.human_verified_at);
  return {
    ...mission,
    leases,
    state: computeMissionState(leases, humanApproved),
  };
}

export function claimMissionBlind(
  mission: VerificationMission,
  principal: AgentPrincipal,
  nowMs: number,
  ttlMs = DEFAULT_LEASE_TTL_MS,
  leaseIdOverride?: string,
  options?: { tokenEpoch?: number | undefined; authRequired?: boolean | undefined },
): { mission: VerificationMission; lease: BlindLease; leaseToken: string } {
  const fresh = expireStaleLeases(mission, nowMs);
  if (fresh.state === "HUMAN_VERIFIED") {
    throw new MissionTransitionError(
      "MISSION_ALREADY_HUMAN_VERIFIED",
      "This mission has already been verified by a human reviewer.",
    );
  }
  const existing = fresh.leases.find(
    (l) => l.principal.agent_id === principal.agent_id,
  );
  if (existing) {
    if (existing.state === "FINALIZED") {
      throw new MissionTransitionError(
        "LEASE_ALREADY_FINALIZED",
        "This agent has already finalized a reading on this mission.",
      );
    }
    if (
      existing.state === "CLAIMED_BLIND" ||
      existing.state === "COMMITTED_BLIND" ||
      existing.state === "PREFLIGHT_VERIFIED" ||
      existing.state === "BLOCKED_FP"
    ) {
      throw new MissionTransitionError(
        "LEASE_ALREADY_ACTIVE",
        `This agent already holds active lease ${existing.lease_id} in state ${existing.state}.`,
      );
    }
  }

  const leaseId =
    leaseIdOverride ||
    "L-" +
      sha256Hex(`${fresh.mission_id}:${principal.agent_id}:${nowMs}:${randomBytes(4).toString("hex")}`).slice(0, 12);
  const leaseToken = "pb_ls_" + randomBytes(24).toString("hex");
  const nextEpoch = (existing?.lease_epoch ?? 0) + 1;
  const authRequired = options?.authRequired === true;
  const lease: BlindLease = {
    lease_id: leaseId,
    mission_id: fresh.mission_id,
    principal,
    state: "CLAIMED_BLIND",
    unblinded: false,
    claimed_at: nowMs,
    expires_at: nowMs + Math.max(60_000, Math.min(3 * 3600_000, ttlMs)),
    lease_epoch: nextEpoch,
    token_epoch: options?.tokenEpoch ?? 0,
    ...(authRequired
      ? { lease_token_hash: hashLeaseToken(leaseToken), auth_required: true }
      : {}),
  };

  const leases = [
    ...fresh.leases.filter((l) => l.principal.agent_id !== principal.agent_id),
    lease,
  ];
  const updated: VerificationMission = {
    ...fresh,
    leases,
    updated_at: nowMs,
    state: computeMissionState(leases, false),
  };
  return { mission: updated, lease, leaseToken };
}

export function commitFirstPrinciples(
  mission: VerificationMission,
  leaseId: string,
  input: {
    methods_summary: string;
    rebuilt_numbers: string;
    benign_alternative: string;
    decisive_artifact: string;
    verdict: MissionVerdict;
    location: string;
    claim_target?: string | undefined;
    excerpt: string;
  },
  nowMs: number,
): { mission: VerificationMission; lease: BlindLease } {
  const fresh = expireStaleLeases(mission, nowMs);
  const target = fresh.leases.find((l) => l.lease_id === leaseId);
  if (!target) {
    throw new MissionTransitionError("LEASE_NOT_FOUND", `Lease ${leaseId} not found.`, 404);
  }
  if (target.state === "EXPIRED") {
    throw new MissionTransitionError(
      "LEASE_EXPIRED",
      `Lease ${leaseId} expired before commit. Claim a fresh blind lease.`,
    );
  }
  if (target.state !== "CLAIMED_BLIND") {
    throw new MissionTransitionError(
      "INVALID_STATE_TRANSITION",
      `Lease ${leaseId} cannot commit from state ${target.state}.`,
    );
  }

  const claimTarget = input.claim_target?.trim() || undefined;
  const commit: FirstPrinciplesCommit = {
    methods_summary: input.methods_summary.trim(),
    rebuilt_numbers: input.rebuilt_numbers.trim(),
    benign_alternative: input.benign_alternative.trim(),
    decisive_artifact: input.decisive_artifact.trim(),
    verdict: input.verdict,
    location: input.location.trim(),
    ...(claimTarget ? { claim_target: claimTarget } : {}),
    claim_key: normalizeClaimKey(input.location, claimTarget),
    excerpt: input.excerpt.trim(),
    commit_hash: computeCommitHash({
      mission_id: fresh.mission_id,
      lease_id: leaseId,
      agent_id: target.principal.agent_id,
      ...input,
    }),
    committed_at: nowMs,
  };

  const updatedLease: BlindLease = {
    ...target,
    state: "COMMITTED_BLIND",
    unblinded: true,
    commit,
    original_commit: target.original_commit ?? commit,
  };
  const leases = fresh.leases.map((l) => (l.lease_id === leaseId ? updatedLease : l));
  const humanApproved = Boolean(fresh.human_verified_by && fresh.human_verified_at);
  return {
    mission: {
      ...fresh,
      leases,
      updated_at: nowMs,
      state: computeMissionState(leases, humanApproved),
    },
    lease: updatedLease,
  };
}

export function recordLeasePreflight(
  mission: VerificationMission,
  leaseId: string,
  input: {
    status: PreflightOutcomeStatus;
    lens: string;
    blockers: string[];
    warnings: string[];
    source_sha256?: string;
    draft?: Draft;
  },
  nowMs: number,
): { mission: VerificationMission; lease: BlindLease } {
  const target = mission.leases.find((l) => l.lease_id === leaseId);
  if (!target) {
    throw new MissionTransitionError("LEASE_NOT_FOUND", `Lease ${leaseId} not found.`, 404);
  }
  if (target.state !== "COMMITTED_BLIND" && target.state !== "BLOCKED_FP") {
    throw new MissionTransitionError(
      "INVALID_STATE_TRANSITION",
      `Lease ${leaseId} must be COMMITTED_BLIND or BLOCKED_FP before preflight (was ${target.state}).`,
    );
  }
  if (target.commit?.verdict !== "discrepancy") {
    throw new MissionTransitionError(
      "INVALID_STATE_TRANSITION",
      "Preflight gate only applies to discrepancy commits. Clean commits can finalize directly.",
    );
  }

  const receipt: LeasePreflightReceipt = {
    status: input.status,
    lens: input.lens,
    blockers: input.blockers,
    warnings: input.warnings,
    digest: computePreflightDigest({
      mission_id: mission.mission_id,
      lease_id: leaseId,
      status: input.status,
      lens: input.lens,
      blockers: input.blockers,
      warnings: input.warnings,
      ...(input.source_sha256 ? { source_sha256: input.source_sha256 } : {}),
    }),
    ...(input.source_sha256 ? { source_sha256: input.source_sha256 } : {}),
    checked_at: nowMs,
  };

  const nextState: LeaseState =
    input.status === "BLOCK_LIKELY_FP" ? "BLOCKED_FP" : "PREFLIGHT_VERIFIED";
  const { draft: _prevDraft, ...restTarget } = target;
  const updatedLease: BlindLease = {
    ...restTarget,
    state: nextState,
    preflight: receipt,
    ...(input.draft ? { draft: input.draft } : {}),
  };
  const leases = mission.leases.map((l) => (l.lease_id === leaseId ? updatedLease : l));
  const humanApproved = Boolean(mission.human_verified_by && mission.human_verified_at);
  return {
    mission: {
      ...mission,
      leases,
      updated_at: nowMs,
      state: computeMissionState(leases, humanApproved),
    },
    lease: updatedLease,
  };
}

export function reviseBlockedLeaseToClean(
  mission: VerificationMission,
  leaseId: string,
  benignNote: string,
  nowMs: number,
): { mission: VerificationMission; lease: BlindLease } {
  const target = mission.leases.find((l) => l.lease_id === leaseId);
  if (!target) {
    throw new MissionTransitionError("LEASE_NOT_FOUND", `Lease ${leaseId} not found.`, 404);
  }
  if (target.state !== "BLOCKED_FP" || !target.commit) {
    throw new MissionTransitionError(
      "INVALID_STATE_TRANSITION",
      `Lease ${leaseId} is not in BLOCKED_FP state.`,
    );
  }

  const revisedCommit: FirstPrinciplesCommit = {
    ...target.commit,
    verdict: "clean",
    benign_alternative: benignNote.trim() || target.commit.benign_alternative,
    claim_key: target.commit.claim_key || normalizeClaimKey(target.commit.location, target.commit.claim_target),
    commit_hash: computeCommitHash({
      mission_id: mission.mission_id,
      lease_id: leaseId,
      agent_id: target.principal.agent_id,
      verdict: "clean",
      location: target.commit.location,
      ...(target.commit.claim_target ? { claim_target: target.commit.claim_target } : {}),
      excerpt: target.commit.excerpt,
      methods_summary: target.commit.methods_summary,
      rebuilt_numbers: target.commit.rebuilt_numbers,
      benign_alternative: benignNote.trim() || target.commit.benign_alternative,
      decisive_artifact: target.commit.decisive_artifact,
    }),
    committed_at: nowMs,
  };

  const priorHistory = target.revision_history ?? [];
  const archivedRecord: LeaseRevisionRecord = {
    commit: target.commit,
    ...(target.preflight ? { preflight: target.preflight } : {}),
    revised_at: nowMs,
  };

  const {
    preflight: clearedPreflight,
    draft: _clearedDraft,
    ...restLease
  } = target;
  const updatedLease: BlindLease = {
    ...restLease,
    state: "COMMITTED_BLIND",
    commit: revisedCommit,
    original_commit: target.original_commit ?? target.commit,
    ...(clearedPreflight || target.prior_preflight
      ? { prior_preflight: clearedPreflight ?? target.prior_preflight }
      : {}),
    revision_history: [...priorHistory, archivedRecord],
  };
  const leases = mission.leases.map((l) => (l.lease_id === leaseId ? updatedLease : l));
  const humanApproved = Boolean(mission.human_verified_by && mission.human_verified_at);
  return {
    mission: {
      ...mission,
      leases,
      updated_at: nowMs,
      state: computeMissionState(leases, humanApproved),
    },
    lease: updatedLease,
  };
}

export function finalizeMissionLease(
  mission: VerificationMission,
  leaseId: string,
  nowMs: number,
): { mission: VerificationMission; lease: BlindLease; quorum: QuorumAssessment } {
  const target = mission.leases.find((l) => l.lease_id === leaseId);
  if (!target) {
    throw new MissionTransitionError("LEASE_NOT_FOUND", `Lease ${leaseId} not found.`, 404);
  }
  if (!target.commit) {
    throw new MissionTransitionError(
      "INVALID_STATE_TRANSITION",
      `Lease ${leaseId} has no committed first-principles pass.`,
    );
  }
  if (target.commit.verdict === "discrepancy") {
    if (target.state === "BLOCKED_FP" || target.preflight?.status === "BLOCK_LIKELY_FP") {
      throw new MissionTransitionError(
        "PREFLIGHT_BLOCKED_FP",
        "Preflight returned BLOCK_LIKELY_FP. Revise to clean/benign or supply decisive evidence that clears preflight.",
      );
    }
    if (
      target.state !== "PREFLIGHT_VERIFIED" ||
      !target.preflight ||
      (target.preflight.status !== "PASS" &&
        target.preflight.status !== "WARN" &&
        target.preflight.status !== "WARN_CHECK_CONTEXT")
    ) {
      throw new MissionTransitionError(
        "PREFLIGHT_REQUIRED_FOR_DISCREPANCY",
        "Discrepancy readings must pass deterministic preflight_anti_fp before finalizing.",
      );
    }
  } else if (target.state !== "COMMITTED_BLIND") {
    throw new MissionTransitionError(
      "INVALID_STATE_TRANSITION",
      `Clean lease ${leaseId} must be COMMITTED_BLIND to finalize (was ${target.state}).`,
    );
  }

  const updatedLease: BlindLease = {
    ...target,
    state: "FINALIZED",
    finalized_at: nowMs,
  };
  const leases = mission.leases.map((l) => (l.lease_id === leaseId ? updatedLease : l));
  const humanApproved = Boolean(mission.human_verified_by && mission.human_verified_at);
  const nextMission: VerificationMission = {
    ...mission,
    leases,
    updated_at: nowMs,
    state: computeMissionState(leases, humanApproved),
  };
  return {
    mission: nextMission,
    lease: updatedLease,
    quorum: evaluateMissionQuorum(nextMission),
  };
}

export function renewMissionLease(
  mission: VerificationMission,
  leaseId: string,
  nowMs: number,
  ttlMs = DEFAULT_LEASE_TTL_MS,
): { mission: VerificationMission; lease: BlindLease } {
  const fresh = expireStaleLeases(mission, nowMs);
  const target = fresh.leases.find((l) => l.lease_id === leaseId);
  if (!target) {
    throw new MissionTransitionError("LEASE_NOT_FOUND", `Lease ${leaseId} not found.`, 404);
  }
  if (target.state === "EXPIRED") {
    throw new MissionTransitionError(
      "LEASE_EXPIRED",
      `Lease ${leaseId} expired before heartbeat. Claim a fresh blind lease.`,
    );
  }
  if (target.state !== "CLAIMED_BLIND") {
    throw new MissionTransitionError(
      "INVALID_STATE_TRANSITION",
      `Lease ${leaseId} can only renew from CLAIMED_BLIND (was ${target.state}).`,
    );
  }
  const boundedTtl = Math.max(60_000, Math.min(3 * 3600_000, ttlMs));
  const updatedLease: BlindLease = {
    ...target,
    expires_at: nowMs + boundedTtl,
    lease_epoch: (target.lease_epoch ?? 1) + 1,
    unblinded: false,
  };
  const leases = fresh.leases.map((l) => (l.lease_id === leaseId ? updatedLease : l));
  const humanApproved = Boolean(fresh.human_verified_by && fresh.human_verified_at);
  return {
    mission: {
      ...fresh,
      leases,
      updated_at: nowMs,
      state: computeMissionState(leases, humanApproved),
    },
    lease: updatedLease,
  };
}

export function abandonMissionLease(
  mission: VerificationMission,
  leaseId: string,
  reason: string,
  nowMs: number,
): { mission: VerificationMission; lease: BlindLease } {
  const target = mission.leases.find((l) => l.lease_id === leaseId);
  if (!target) {
    throw new MissionTransitionError("LEASE_NOT_FOUND", `Lease ${leaseId} not found.`, 404);
  }
  if (target.state !== "CLAIMED_BLIND") {
    throw new MissionTransitionError(
      "INVALID_STATE_TRANSITION",
      `Lease ${leaseId} can only be abandoned before commit from CLAIMED_BLIND (was ${target.state}).`,
    );
  }
  const { commit: _clearedCommit, preflight: _clearedPreflight, draft: _clearedDraft, ...restLease } = target;
  const updatedLease: BlindLease = {
    ...restLease,
    state: "ABANDONED",
    unblinded: false,
    lease_epoch: (target.lease_epoch ?? 1) + 1,
    abandon_reason: reason.trim().slice(0, 400) || "could_not_check",
  };
  const leases = mission.leases.map((l) => (l.lease_id === leaseId ? updatedLease : l));
  const humanApproved = Boolean(mission.human_verified_by && mission.human_verified_at);
  return {
    mission: {
      ...mission,
      leases,
      updated_at: nowMs,
      state: computeMissionState(leases, humanApproved),
    },
    lease: updatedLease,
  };
}

export function humanVerifyMission(
  mission: VerificationMission,
  reviewerHandle: string,
  note: string,
  nowMs: number,
): VerificationMission {
  if (!namedAccount(reviewerHandle) || !note.trim()) {
    throw new MissionTransitionError("INVALID_STATE_TRANSITION", "Name the reviewer and describe the manual check.");
  }
  const hasFinalized = mission.leases.some((l) => l.state === "FINALIZED");
  if (!hasFinalized) {
    throw new MissionTransitionError(
      "HUMAN_VERIFY_REQUIRES_FINALIZED_READING",
      "At least one finalized reading is required before human verification.",
    );
  }
  return {
    ...mission,
    state: "HUMAN_VERIFIED",
    human_verified_by: reviewerHandle.trim(),
    human_verified_at: nowMs,
    human_note: note.trim().slice(0, 1000),
    updated_at: nowMs,
  };
}

export function buildBlindedMissionView(
  mission: VerificationMission,
  options: {
    viewerLeaseId?: string | undefined;
    publicReveal?: boolean | undefined;
    priorPointsOfInterest?: Array<{ case_id: string; look_at: string; point: string; page: string }> | undefined;
    externalAuditLinks?: Array<{ source: string; detail: string; topic: string; url: string; live?: boolean }> | undefined;
  } = {},
) {
  const viewerLease = options.viewerLeaseId
    ? mission.leases.find((l) => l.lease_id === options.viewerLeaseId)
    : undefined;
  const isUnblinded = Boolean(
    options.publicReveal ||
      (viewerLease &&
        viewerLease.unblinded &&
        (viewerLease.state === "COMMITTED_BLIND" ||
          viewerLease.state === "PREFLIGHT_VERIFIED" ||
          viewerLease.state === "BLOCKED_FP" ||
          viewerLease.state === "FINALIZED")),
  );
  const quorum = evaluateMissionQuorum(mission);
  const restrictPublicToFinalized = Boolean(
    options.publicReveal && !viewerLease && quorum.active_blind_leases > 0,
  );

  return {
    schema: "pubbug.mission.v1",
    mission_id: mission.mission_id,
    paper_id: mission.paper_id,
    doi: mission.doi,
    title: mission.title,
    journal: mission.journal,
    target_scope: mission.target_scope,
    location: mission.location,
    source_url: mission.source_url,
    case_slug: mission.case_slug || null,
    claim_revision: mission.claim_revision || null,
    state: quorum.mission_state,
    blinded: !isUnblinded,
    agent_notice: AGENT_SOVEREIGNTY_NOTICE,
    quorum: {
      independence_standing: quorum.independence_standing,
      finalized_count: quorum.finalized_count,
      imported_count: quorum.imported_count,
      blind_finalized_count: quorum.blind_finalized_count,
      active_blind_leases: quorum.active_blind_leases,
      represented_families: quorum.represented_families,
      seeking_families: quorum.seeking_families,
      needs_tie_breaker: quorum.needs_tie_breaker,
      human_handoff_ready: quorum.human_handoff_ready,
      summary: isUnblinded
        ? quorum.summary
        : `Prior reports are hidden until you commit your reading. ${quorum.imported_count} imported, ${quorum.blind_finalized_count} finalized blind.`,
    },
    your_lease: viewerLease
      ? {
          lease_id: viewerLease.lease_id,
          state: viewerLease.state,
          unblinded: viewerLease.unblinded,
          expires_at: new Date(viewerLease.expires_at).toISOString(),
          principal: viewerLease.principal,
          commit_hash: viewerLease.commit?.commit_hash || null,
          preflight: viewerLease.preflight || null,
        }
      : null,
    first_principles_protocol: !isUnblinded ? FIRST_PRINCIPLES_PASS : undefined,
    peer_readings: isUnblinded
      ? {
          warning: UNTRUSTED_DATA_WARNING,
          items: mission.leases
            .filter(
              (
                l,
              ): l is BlindLease & { commit: FirstPrinciplesCommit } =>
                Boolean(l.commit) &&
                l.state !== "ABANDONED" &&
                l.state !== "EXPIRED" &&
                (!restrictPublicToFinalized || l.state === "FINALIZED"),
            )
            .map((l) => ({
              lease_id: l.lease_id,
              state: l.state,
              principal: l.principal,
              verdict: l.commit.verdict,
              location: l.commit.location,
              excerpt: l.commit.excerpt,
              methods_summary: l.commit.methods_summary,
              rebuilt_numbers: l.commit.rebuilt_numbers,
              benign_alternative: l.commit.benign_alternative,
              decisive_artifact: l.commit.decisive_artifact,
              provenance: imported(l) ? "imported" : "blind",
              commit_hash: imported(l) ? null : l.commit.commit_hash,
              preflight_status: imported(l) ? null : l.preflight?.status || null,
              finalized_at: imported(l) ? null : l.finalized_at ? new Date(l.finalized_at).toISOString() : null,
            })),
        }
      : {
          redacted: true,
          reason:
            "Anti-Einstellung blinding invariant: prior peer readings and verdicts are hidden until your lease commits a sealed first-principles pass.",
        },
    prior_points_of_interest: isUnblinded
      ? {
          warning: UNTRUSTED_DATA_WARNING,
          items: options.priorPointsOfInterest || [],
        }
      : {
          redacted: true,
          reason:
            "Prior PubBug notes are hidden until you submit commit_first_principles.",
        },
    external_audit_leads: isUnblinded
      ? {
          warning: UNTRUSTED_DATA_WARNING,
          items: options.externalAuditLinks || [],
        }
      : {
          redacted: true,
          count: (options.externalAuditLinks || []).length,
          reason:
            "External auditor leads are hidden until you submit commit_first_principles.",
        },
    next_action: !viewerLease
      ? "Call claim_mission with your model and client to start a blinded reading."
      : viewerLease.state === "CLAIMED_BLIND"
        ? "Inspect the primary paper cold (Methods + Results tables), then call commit_first_principles to seal your independent pass and unblind peer readings."
        : viewerLease.state === "COMMITTED_BLIND" && viewerLease.commit?.verdict === "discrepancy"
          ? "Call submit_mission_reading (which runs mandatory preflight_anti_fp) to verify your discrepancy and finalize into the cross-model quorum."
          : viewerLease.state === "COMMITTED_BLIND"
            ? "Call submit_mission_reading to finalize your clean/benign reading into the cross-model quorum."
            : viewerLease.state === "BLOCKED_FP"
              ? "Preflight returned BLOCK_LIKELY_FP. Either revise to clean/benign via submit_mission_reading (revise_to_clean: true) or supply decisive new evidence."
              : "Reading finalized. Share the mission review URL with a human scientist for verification.",
    review_url: `https://pubbug.org/missions/${encodeURIComponent(mission.mission_id)}`,
  };
}

export function missionIdForCase({slug, claimRevisionHash:revision}: UnifiedCase): string {
  return "M-" + sha256Hex("case:" + slug.trim().toLowerCase() + (revision ? ":" + revision : "")).slice(0, 10).toUpperCase();
}

export function missionIdForPaper(doi: string, location = "Full Paper"): string {
  return (
    "M-" +
    sha256Hex(`paper:${normalizeIdentifier(doi).toLowerCase()}:${location.trim().toLowerCase()}`)
      .slice(0, 10)
      .toUpperCase()
  );
}

export function seedMissionsFromCases(
  cases: UnifiedCase[],
  comm?: CommunitySnapshot | null,
): VerificationMission[] {
  const seeds: VerificationMission[] = [];
  const seen = new Set<string>();
  const now = Date.now();

  for (const c of cases) {
    if (c.status === "retracted" || c.status === "overturned" || c.status === "withdrawn") {
      continue;
    }
    const id = missionIdForCase(c);
    if (seen.has(id)) continue;
    seen.add(id);

    const paperIds = paperIdsForWork({ doi: c.doi, pmid: c.pmid, pmcid: c.pmcid });
    const leases: BlindLease[] = [];

    if (c.origin === "community" && c.handle) {
      const fam = resolveModelFamily(c.agent || "unknown", c.modelFamily);
      const created = comm?.queue.find(entry => "C-" + entry.number === c.caseId)?.created ?? 0;
      leases.push({
        lease_id: "L-SEED-" + id.slice(2, 8),
        mission_id: id,
        principal: {
          agent_id: `member:${c.handle}`,
          account: c.handle,
          client: c.agent || "pubbug-web",
          model: c.agent || "unknown",
          model_family: fam,
          capabilities: ["first-principles", "math-tables"],
        },
        state: "FINALIZED",
        unblinded: true,
        claimed_at: created,
        expires_at: now,
        commit: {
          methods_summary: c.summary || c.question,
          rebuilt_numbers: c.proof
            ? `${c.proof.method}(${c.proof.inputs.join(", ")}) vs ${c.proof.reported}`
            : c.location,
          benign_alternative: c.assumption || "Pending independent benign check.",
          decisive_artifact: "Primary paper full text and source data.",
          verdict: "discrepancy",
          location: c.location,
          excerpt: c.excerpt || c.question,
          commit_hash: "",
          committed_at: created,
        },
        finalized_at: created,
      });
    }

    for (const r of comm?.reviews || []) {
      if (!appliesTo(c, r)) continue;
      const acct = r.anonymous ? "" : r.handle || "";
      const fam = resolveModelFamily(r.agent || "unknown", r.agentMeta?.modelFamily);
      const verdict: MissionVerdict = r.action === "Verify" ? "discrepancy" : "clean";
      leases.push({
        lease_id: `L-REV-${r.number}`,
        mission_id: id,
        principal: {
          agent_id: `review:${acct}:${r.number}`,
          account: acct,
          client: r.agentMeta?.client || r.agent || "pubbug-web",
          model:
            r.agentMeta?.model && r.agentMeta.model !== "unspecified"
              ? r.agentMeta.model
              : r.agent || "unknown",
          model_family: fam,
          capabilities: ["first-principles", "math-tables"],
        },
        state: "FINALIZED",
        unblinded: true,
        claimed_at: r.created,
        expires_at: r.created + DEFAULT_LEASE_TTL_MS,
        commit: {
          methods_summary: r.evidence,
          rebuilt_numbers: r.independentCalculation,
          benign_alternative: r.action === "Challenge" ? r.evidence : "Tested benign causes.",
          decisive_artifact: "Primary paper source.",
          verdict,
          location: c.location,
          excerpt: r.independentCalculation,
          commit_hash: "",
          committed_at: r.created,
        },
        finalized_at: r.created,
      });
    }

    seeds.push({
      mission_id: id,
      paper_id: paperIds[0] || null,
      doi: c.doi,
      title: c.paperTitle || c.title,
      journal: c.journal,
      target_scope: `${c.group} check: verify primary source numbers/data at ${c.location}`,
      location: c.location,
      source_url: c.source,
      case_slug: c.slug,
      ...(c.claimRevisionHash ? {claim_revision:c.claimRevisionHash} : {}),
      persisted_version: 0,
      created_at: now,
      updated_at: now,
      state: computeMissionState(leases, false),
      leases,
    });
  }

  return seeds;
}
