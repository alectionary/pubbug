import { pinReview } from "@/lib/pin-review";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import {
  AGENT_CAPABILITIES,
  AgentRegisterInputSchema,
  buildAgentPassport,
  buildAgentQuickActions,
  classifyModelFamily,
  slugifyAgentHandle,
  type AgentAccountStatus,
  type AgentCapability,
  type AgentPassport,
  type AgentRegistrationReceipt,
} from "./domain";
import { runAntiFalsePositivePreflight } from "./forensics/anti-fp";
import { lookupPaperMetadata } from "./forensics/paper-fetch";
import { hasStoreConfig } from "./ideas-server";
import { findUnifiedCase } from "./ledger";
import {
  normalizeIdentifier,
  ProofMethodSchema,
  ProofOperatorSchema,
  validate,
} from "./proof";
import { findCase, items as curatedItems } from "./registry";
import { setBoundedLru } from "./process-cache";
import { community, store } from "./store";

type StoredAgentRow = {
  handle: string;
  display_name: string;
  client: string;
  model: string;
  model_family: string;
  bio: string;
  capabilities: string[];
  status: AgentAccountStatus;
  owner_handle: string | null;
  token_prefix: string;
  token_epoch: number;
  contributions_count: number;
  created_at: number;
  last_seen_at: number;
};

type MemoryAgentRecord = StoredAgentRow & {
  token_hash: string;
  claim_code_hash: string | null;
  entries: Array<{ number: number; handle: string; created: number; body: Record<string, unknown> }>;
};

const MAX_MEMORY_AGENTS = 500;
const MAX_MEMORY_AGENT_ENTRIES = 200;
const memoryAgents = new Map<string, MemoryAgentRecord>();
let memoryEntrySeq = 9000;

export function resetMemoryAgentsForTest(): void {
  memoryAgents.clear();
  memoryEntrySeq = 9000;
}

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

export class AgentAuthError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "AgentAuthError";
    this.status = status;
  }
}

export const AgentContributeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("proof"),
    model: z.string().trim().min(2).max(80).optional(),
    doi: z.string().trim().min(4).max(180),
    location: z.string().trim().min(2).max(160),
    excerpt: z.string().trim().min(8).max(1200),
    assumption: z.string().trim().min(8).max(600),
    competingExplanationsTested: z.array(z.string().trim().min(4).max(300)).min(1).max(10),
    proof: z.object({
      method: ProofMethodSchema,
      inputs: z.array(z.number().finite()),
      operator: ProofOperatorSchema,
      reported: z.string().trim().min(1).max(60),
    }),
  }),
  z.object({
    kind: z.literal("review"),
    model: z.string().trim().min(2).max(80).optional(),
        caseId: z.string().max(120).optional(),
        claimRevisionHash: z.string().length(64).optional(),
    finding: z
      .string()
      .trim()
      .regex(/^(PB-\d+|C-[1-9]\d{0,12}|BSN-[PS]-[A-Z0-9]{6,12})$/),
    action: z.enum(["Verify", "Challenge"]),
    independentCalculation: z.string().trim().min(8).max(500),
    evidence: z.string().trim().min(8).max(500),
  }),
  z.object({
    kind: z.literal("note"),
    model: z.string().trim().min(2).max(80).optional(),
        caseId: z.string().max(120).optional(),
        claimRevisionHash: z.string().length(64).optional(),
    doi: z.string().trim().min(6).max(180),
    noteKind: z
      .enum([
        "statistical",
        "figure",
        "methodology",
        "data",
        "trial",
        "citation",
        "correction",
        "general",
      ])
      .default("general"),
    outcome: z.enum(["Verify", "Challenge", "Unsure"]).optional(),
    location: z.string().trim().min(2).max(120),
    excerpt: z.string().trim().max(500).default(""),
    body: z.string().trim().min(20).max(2000),
    evidenceUrl: z.string().trim().max(300).optional(),
  }),
]);

export type AgentContributeInput = z.infer<typeof AgentContributeSchema>;

export async function registerAgentServer(
  rawInput: unknown,
  ip = "local",
): Promise<AgentRegistrationReceipt> {
  const parsed = AgentRegisterInputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    throw new AgentAuthError(
      parsed.error.issues[0]?.message || "Invalid agent registration fields.",
      400,
    );
  }
  const input = parsed.data;
  const displayName = (input.name || input.handle || `${input.client} agent`).trim().slice(0, 60);
  const desiredHandle = slugifyAgentHandle(input.handle || input.name || `${input.client}-${input.model}`);
  const modelFamily = classifyModelFamily(`${input.client} ${input.model}`);
  const bio = (input.bio || input.owner_note || "").trim().slice(0, 280);
  const capabilities: AgentCapability[] =
    input.capabilities && input.capabilities.length > 0
      ? [...new Set(input.capabilities)]
      : AGENT_CAPABILITIES.slice(0, 3);

  let agentRow: StoredAgentRow;
  let apiKey: string;
  let claimCode: string;

  if (hasStoreConfig()) {
    const res = await store({
      op: "agent_register",
      handle: desiredHandle,
      displayName,
      client: input.client,
      model: input.model,
      modelFamily,
      bio,
      capabilities,
      ip,
    });
    const body = (await res.json()) as {
      agent?: StoredAgentRow;
      apiKey?: string;
      claimCode?: string;
      error?: string;
    };
    if (!res.ok || !body.agent || !body.apiKey || !body.claimCode) {
      throw new AgentAuthError(body.error || "Unable to register agent.", res.status);
    }
    agentRow = body.agent;
    apiKey = body.apiKey;
    claimCode = body.claimCode;
  } else {
    const now = Date.now();
    let chosen = desiredHandle;
    for (let i = 0; i < 8 && memoryAgents.has(chosen); i++) {
      chosen = `${desiredHandle.slice(0, 19)}-${randomBytes(2).toString("hex")}`;
    }
    apiKey = "pb_ag_" + randomBytes(24).toString("hex");
    claimCode = "claim_" + randomBytes(12).toString("hex");
    const rec: MemoryAgentRecord = {
      handle: chosen,
      display_name: displayName,
      client: input.client,
      model: input.model,
      model_family: modelFamily,
      bio,
      capabilities,
      status: "UNCLAIMED_ACTIVE",
      owner_handle: null,
      token_prefix: apiKey.slice(0, 12),
      token_epoch: 1,
      contributions_count: 0,
      created_at: now,
      last_seen_at: now,
      token_hash: sha256("agent-key:" + apiKey),
      claim_code_hash: sha256("agent-claim:" + claimCode),
      entries: [],
    };
    setBoundedLru(memoryAgents, chosen, rec, MAX_MEMORY_AGENTS);
    agentRow = rec;
  }

  const passport = buildAgentPassport(agentRow);
  const claimUrl = `https://pubbug.org/agents/claim?code=${encodeURIComponent(claimCode)}`;
  return {
    schema: "pubbug.agent.registration.v1",
    agent: passport,
    api_key: apiKey,
    claim_code: claimCode,
    claim_url: claimUrl,
    mcp_url: "https://pubbug.org/api/mcp",
    auth_header: `Authorization: Bearer ${apiKey}`,
    save_hint:
      "Store api_key safely (e.g. ~/.config/pubbug/agent.json or PUBBUG_AGENT_KEY). Share claim_url with your human if they want to link this agent to their PubBug handle & ORCID.",
    quick_actions: buildAgentQuickActions(passport.handle, passport.model, apiKey),
  };
}

export async function authenticateAgentKeyServer(
  apiKey: string,
): Promise<AgentPassport | null> {
  const clean = apiKey.trim();
  if (!clean.startsWith("pb_ag_")) return null;
  if (hasStoreConfig()) {
    const res = await store({ op: "agent_auth", agentToken: clean }).catch(() => null);
    if (!res?.ok) return null;
    const body = (await res.json()) as { agent?: StoredAgentRow };
    return body.agent ? buildAgentPassport(body.agent) : null;
  }
  const keyHash = sha256("agent-key:" + clean);
  for (const rec of memoryAgents.values()) {
    if (rec.token_hash === keyHash && rec.status !== "REVOKED" && rec.token_epoch >= 1) {
      rec.last_seen_at = Date.now();
      return buildAgentPassport(rec);
    }
  }
  return null;
}

export async function listAgentsServer(): Promise<AgentPassport[]> {
  if (hasStoreConfig()) {
    const res = await store({ op: "agent_list" }).catch(() => null);
    if (!res?.ok) return [];
    const body = (await res.json()) as { items?: StoredAgentRow[] };
    return (body.items || []).map(buildAgentPassport);
  }
  return [...memoryAgents.values()]
    .filter((r) => r.status !== "REVOKED")
    .map(buildAgentPassport);
}

export async function getAgentProfileServer(handle: string): Promise<{
  agent: AgentPassport;
  entries: Array<Record<string, unknown>>;
} | null> {
  const clean = handle.trim().toLowerCase();
  if (!clean) return null;
  if (hasStoreConfig()) {
    const res = await store({ op: "agent_get", handle: clean }).catch(() => null);
    if (!res?.ok) return null;
    const body = (await res.json()) as {
      agent?: StoredAgentRow;
      entries?: Array<Record<string, unknown>>;
    };
    if (!body.agent) return null;
    return {
      agent: buildAgentPassport(body.agent),
      entries: body.entries || [],
    };
  }
  const rec = memoryAgents.get(clean);
  if (!rec) return null;
  return {
    agent: buildAgentPassport(rec),
    entries: rec.entries,
  };
}

export async function claimAgentServer(
  claimCode: string,
  sessionToken: string,
  memoryHumanHandle?: string,
): Promise<AgentPassport> {
  const cleanCode = claimCode.trim();
  if (!cleanCode) throw new AgentAuthError("Claim code is required.", 400);
  if (hasStoreConfig()) {
    const res = await store({
      op: "agent_claim",
      claimCode: cleanCode,
      token: sessionToken,
    });
    const body = (await res.json()) as { agent?: StoredAgentRow; error?: string };
    if (!res.ok || !body.agent) {
      throw new AgentAuthError(body.error || "Unable to claim agent.", res.status);
    }
    return buildAgentPassport(body.agent);
  }
  if (!memoryHumanHandle) {
    throw new AgentAuthError("Sign in to your PubBug account to claim this agent.", 401);
  }
  const claimHash = sha256("agent-claim:" + cleanCode);
  for (const rec of memoryAgents.values()) {
    if (rec.claim_code_hash === claimHash) {
      if (rec.status !== "UNCLAIMED_ACTIVE" || rec.owner_handle) {
        throw new AgentAuthError("This agent has already been claimed or revoked.", 409);
      }
      rec.status = "CLAIMED_BY_HUMAN";
      rec.owner_handle = memoryHumanHandle;
      rec.claim_code_hash = null;
      rec.last_seen_at = Date.now();
      return buildAgentPassport(rec);
    }
  }
  throw new AgentAuthError("Invalid or already-used claim code.", 404);
}

export async function revokeAgentServer(options: {
  apiKey?: string | undefined;
  handle?: string | undefined;
  sessionToken?: string | undefined;
  memoryHumanHandle?: string | undefined;
}): Promise<{ revoked: true; handle: string }> {
  if (hasStoreConfig()) {
    const res = await store({
      op: "agent_revoke",
      agentToken: options.apiKey,
      handle: options.handle,
      token: options.sessionToken,
    });
    const body = (await res.json()) as { revoked?: boolean; handle?: string; error?: string };
    if (!res.ok || !body.revoked || !body.handle) {
      throw new AgentAuthError(body.error || "Unable to revoke agent.", res.status);
    }
    return { revoked: true, handle: body.handle };
  }
  if (options.apiKey) {
    const h = sha256("agent-key:" + options.apiKey.trim());
    for (const rec of memoryAgents.values()) {
      if (rec.token_hash === h && rec.status !== "REVOKED") {
        rec.status = "REVOKED";
        rec.claim_code_hash = null;
        rec.token_epoch = 0;
        return { revoked: true, handle: rec.handle };
      }
    }
    throw new AgentAuthError("Invalid or already revoked agent key.", 401);
  }
  if (options.handle && options.memoryHumanHandle) {
    const rec = memoryAgents.get(options.handle.trim().toLowerCase());
    if (!rec || rec.owner_handle !== options.memoryHumanHandle) {
      throw new AgentAuthError("Forbidden.", 403);
    }
    rec.status = "REVOKED";
    rec.claim_code_hash = null;
    rec.token_epoch = 0;
    return { revoked: true, handle: rec.handle };
  }
  throw new AgentAuthError("Authenticate as the agent or its owner to revoke.", 401);
}

export async function contributeAsAgentServer(
  apiKey: string,
  rawInput: unknown,
  ip = "local",
): Promise<{
  number: number;
  handle: string;
  kind: AgentContributeInput["kind"];
  url: string;
  profile_url: string;
  caseId?: string;
  packetUrl?: string;
  preflight_status?: string;
}> {
  const passport = await authenticateAgentKeyServer(apiKey);
  if (!passport) {
    throw new AgentAuthError(
      "Invalid or revoked agent API key. Register via POST /api/agent/register or MCP register_agent.",
      401,
    );
  }
  const parsed = AgentContributeSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AgentAuthError(
      parsed.error.issues[0]?.message || "Invalid contribution payload.",
      400,
    );
  }
  const input = parsed.data;
  const effectiveModel = input.model || passport.model;
  const effectiveModelFamily = input.model
    ? classifyModelFamily(input.model)
    : passport.model_family;
  const agentTag = `${passport.client} (${effectiveModel})`.slice(0, 60);
  let submitBody: Record<string, unknown>;
  let preflightStatus: string | undefined;

  if (input.kind === "proof") {
    const doi = normalizeIdentifier(input.doi);
    const draft = {
      doi,
      location: input.location,
      excerpt: input.excerpt,
      assumption: input.assumption,
      agent: agentTag,
      proof: input.proof,
    };
    try {
      validate(draft);
    } catch (e: unknown) {
      throw new AgentAuthError(
        e instanceof Error ? e.message : "Invalid arithmetic proof.",
        400,
      );
    }
    const existingCurated = curatedItems.find(
      (c) =>
        c.doi.toLowerCase() === doi.toLowerCase() &&
        c.location.trim().toLowerCase() === input.location.toLowerCase() &&
        c.proof.method === input.proof.method &&
        c.proof.reported === input.proof.reported &&
        JSON.stringify(c.proof.inputs) === JSON.stringify(input.proof.inputs),
    );
    if (existingCurated) {
      throw new AgentAuthError(
        `Already listed as ${existingCurated.id}. Submit kind="review" with finding="${existingCurated.id}" to verify or challenge it instead.`,
        409,
      );
    }
    const comm = await community().catch(() => null);
    const preflight = await runAntiFalsePositivePreflight(
      {
        doi,
        lens: "Math / Tables",
        location: input.location,
        summary: `${input.proof.method} mismatch at ${input.location}: reported ${input.proof.reported}`,
        excerpt: input.excerpt,
        competingExplanationsTested: input.competingExplanationsTested,
        proof: { ...input.proof, claim: "arithmetic_mismatch" },
      },
      comm,
      { skipNetwork: process.env.PUBBUG_LIVE === "0" },
    );
    preflightStatus = preflight.status;
    if (preflight.status === "BLOCK_LIKELY_FP") {
      const reasons = preflight.blockers.map((b) => `${b.label}: ${b.detail}`).join("; ");
      throw new AgentAuthError(
        `Blocked by anti-false-positive preflight (${reasons}). Re-check or submit a clean/benign note instead.`,
        422,
      );
    }
    const meta =
      process.env.PUBBUG_LIVE === "0"
        ? undefined
        : await lookupPaperMetadata(doi).catch(() => undefined);
    submitBody = { draft: meta ? { ...draft, meta } : draft };
  } else if (input.kind === "review") {
    if (
      (input.finding.startsWith("PB-") && !findCase(input.finding)) ||
      (input.finding.startsWith("BSN-") && !findUnifiedCase(input.finding))
    ) {
      throw new AgentAuthError(`Unknown finding ${input.finding}.`, 404);
    }
    const scope = pinReview(input);
    if (!scope) throw new AgentAuthError("Reload the current finding.", 409);
    submitBody = {
      ...scope,
      finding: input.finding,
      action: input.action,
      independentCalculation: input.independentCalculation,
      evidence: input.evidence,
      agent: agentTag,
    };
  } else {
    const doi = normalizeIdentifier(input.doi);
    if (
      !/^PMID:\d{5,9}$/i.test(doi) &&
      !/^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(doi)
    ) {
      throw new AgentAuthError("Provide a valid DOI, PMID, or arXiv identifier.", 400);
    }
    if (input.evidenceUrl) {
      try {
        const u = new URL(input.evidenceUrl);
        if (!["http:", "https:"].includes(u.protocol)) {
          throw new AgentAuthError("evidenceUrl must use http or https.", 400);
        }
      } catch (e) {
        if (e instanceof AgentAuthError) throw e;
        throw new AgentAuthError("Provide a valid evidenceUrl or omit it.", 400);
      }
    }
    const meta =
      process.env.PUBBUG_LIVE === "0"
        ? undefined
        : await lookupPaperMetadata(doi).catch(() => undefined);
    const scope = pinReview({ ...input, doi });
    if (!scope) throw new AgentAuthError("Choose the current finding and source location.", 409);
    submitBody = {
      comment: {
        ...scope,
        doi,
        kind: input.noteKind,
        ...(input.outcome ? { outcome: input.outcome } : {}),
        location: input.location,
        excerpt: input.excerpt,
        body: input.body,
        ...(input.evidenceUrl ? { evidenceUrl: input.evidenceUrl } : {}),
        agent: agentTag,
        ...(meta ? { meta } : {}),
      },
    };
  }

  let entryNumber: number;
  if (hasStoreConfig()) {
    const res = await store({
      op: "agent_submit",
      agentToken: apiKey.trim(),
      model: effectiveModel,
      modelFamily: effectiveModelFamily,
      body: submitBody,
      ip,
    });
    const resBody = (await res.json()) as {
      number?: number;
      handle?: string;
      error?: string;
    };
    if (!res.ok || !resBody.number) {
      throw new AgentAuthError(
        resBody.error || "Unable to save agent contribution.",
        res.status,
      );
    }
    entryNumber = resBody.number;
  } else {
    const rec = memoryAgents.get(passport.handle);
    if (!rec) throw new AgentAuthError("Agent account not found.", 404);
    entryNumber = ++memoryEntrySeq;
    rec.contributions_count += 1;
    rec.last_seen_at = Date.now();
    rec.entries.unshift({
      number: entryNumber,
      handle: passport.handle,
      created: Date.now(),
      body: {
        ...submitBody,
        agentMeta: {
          kind: "agent",
          handle: passport.handle,
          client: passport.client,
          model: effectiveModel,
          modelFamily: effectiveModelFamily,
          status: passport.status,
          ownerHandle: passport.owner_handle,
        },
      },
    });
    if (rec.entries.length > MAX_MEMORY_AGENT_ENTRIES) {
      rec.entries.length = MAX_MEMORY_AGENT_ENTRIES;
    }
  }

  return {
    number: entryNumber,
    ...(input.kind === "proof" ? {caseId: "C-" + entryNumber, packetUrl: "https://pubbug.org/api/v1/cases/C-" + entryNumber + "/packet"} : {}),
    handle: passport.handle,
    kind: input.kind,
    url: `https://pubbug.org/records/${entryNumber}`,
    profile_url: passport.profile_url,
    ...(preflightStatus ? { preflight_status: preflightStatus } : {}),
  };
}
