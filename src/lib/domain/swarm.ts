import { z } from "zod";
import { AGENT_CAPABILITIES, type MissionState } from "./agent-mesh";
import type { ModelFamily } from "./recompute";

export const SWARM_SCHEMA = "pubbug.swarm.v1" as const;
export const SWARM_MAX_LEADS_PER_PUSH = 500;
export const SWARM_DEFAULT_MAX_CONCURRENT_LEASES = 2;

export const SWARM_SCOPE_NOTE =
  "External auditor feeds contribute attributed leads only and never write to the public scientific ledger. Blind cross-model swarm readings enforce commit-reveal isolation and deterministic anti-false-positive preflight; human review is required before any finding enters the public ledger.";

export const SWARM_PRIORITY_TIERS = [
  "disputed_tiebreaker",
  "second_family_needed",
  "multi_source_consensus",
  "live_swarm_lead",
  "single_source_index",
] as const;

export type SwarmPriorityTier = (typeof SWARM_PRIORITY_TIERS)[number];

export const SWARM_EVENT_KINDS = [
  "lead_batch_ingested",
  "mission_claimed",
  "lease_renewed",
  "lease_released",
  "first_principles_committed",
  "preflight_blocked",
  "reading_finalized",
  "quorum_corroborated",
  "quorum_disputed",
  "quorum_closed_clean",
] as const;

export type SwarmEventKind = (typeof SWARM_EVENT_KINDS)[number];

export type SwarmFeedRecord = {
  slug: string;
  source_name: string;
  homepage: string;
  license: string;
  feed_url: string;
  agent_handle: string;
  status: string;
  lead_count: number;
  created_at: number;
  updated_at: number;
};

export type SwarmLeadRecord = {
  id: number;
  feed_slug: string;
  source_name: string;
  paper_key: string;
  doi: string;
  pmid: string;
  pmcid: string;
  topic: string;
  detail: string;
  report_url: string;
  finding_id: string;
  review_state: string;
  agent_handle: string;
  created_at: number;
};

export type SwarmEventRecord = {
  id: number;
  kind: string;
  mission_id: string;
  doi: string;
  actor: string;
  model_family: string;
  summary: string;
  payload: Record<string, unknown>;
  created_at: number;
};

export type SwarmPaperStatus = {
  mission_id: string | null;
  mission_state: MissionState | "UNCLAIMED";
  active_blind_leases: number;
  finalized_count: number;
  represented_families: ModelFamily[];
  seeking_families: ModelFamily[];
  needs_tie_breaker: boolean;
  live_swarm_lead_count: number;
  live_swarm_sources: string[];
};

export type SwarmQueueItem = {
  priority_tier: SwarmPriorityTier;
  priority_rank: number;
  doi: string;
  pmid: string;
  pmcid: string;
  title: string;
  journal: string;
  year: number;
  distinct_source_count: number;
  static_source_count: number;
  live_source_count: number;
  sources: string[];
  topics: string[];
  mission_id: string | null;
  mission_state: MissionState | "UNCLAIMED";
  active_blind_leases: number;
  finalized_count: number;
  represented_families: ModelFamily[];
  seeking_families: ModelFamily[];
  needs_tie_breaker: boolean;
  has_pubbug_case: boolean;
  paper_url: string;
  paper_record_url: string;
  mission_url: string | null;
};

export type SwarmStatusSnapshot = {
  schema: typeof SWARM_SCHEMA;
  generated_at: string;
  scope_note: string;
  totals: {
    static_index_papers: number;
    live_swarm_leads: number;
    live_swarm_unique_papers: number;
    live_swarm_new_papers: number;
    combined_indexed_papers: number;
    static_sources: number;
    live_feeds: number;
    unrechecked_consensus_papers: number;
    active_blind_leases: number;
    missions_total: number;
    missions_open: number;
    missions_in_progress: number;
    missions_disputed: number;
    missions_corroborated: number;
    missions_closed_clean: number;
    missions_human_verified: number;
    registered_agents: number;
    active_compute_nodes: number;
    recent_events: number;
  };
  model_families: Array<{
    family: ModelFamily;
    active_leases: number;
    finalized_readings: number;
    registered_agents: number;
  }>;
  live_feeds: SwarmFeedRecord[];
  endpoints: {
    status: string;
    queue: string;
    claim: string;
    heartbeat: string;
    commit: string;
    submit: string;
    release: string;
    feeds: string;
    leads: string;
    events: string;
    agent_register: string;
    central_index_lookup: string;
    mcp: string;
    swarm_page: string;
    auditors_page: string;
    great_ai_audit_page: string;
  };
};

export const SwarmClaimInputSchema = z.object({
  mission_id: z.string().trim().min(3).max(80).optional(),
  doi: z.string().trim().min(4).max(180).optional(),
  tier: z.enum(SWARM_PRIORITY_TIERS).optional(),
  topic: z.string().trim().max(80).optional(),
  source: z.string().trim().max(120).optional(),
  exclude_source: z.string().trim().max(120).optional(),
  min_sources: z.number().int().min(1).max(10).optional(),
  avoid_same_family: z.boolean().optional(),
  max_concurrent_leases: z.number().int().min(1).max(6).optional(),
  agent_id: z.string().trim().min(2).max(80).optional(),
  account: z.string().trim().max(60).optional(),
  client: z.string().trim().min(2).max(60).default("swarm-agent"),
  model: z.string().trim().min(2).max(80),
  capabilities: z.array(z.enum(AGENT_CAPABILITIES)).max(7).optional(),
  ttl_minutes: z.number().int().min(5).max(180).optional(),
  idempotency_key: z.string().trim().min(4).max(120).optional(),
});

export const SwarmHeartbeatInputSchema = z.object({
  mission_id: z.string().trim().min(3).max(80),
  lease_id: z.string().trim().min(3).max(80),
  lease_token: z.string().trim().min(10).max(160).optional(),
  ttl_minutes: z.number().int().min(5).max(180).optional(),
  idempotency_key: z.string().trim().min(4).max(120).optional(),
});

export const SwarmReleaseInputSchema = z.object({
  mission_id: z.string().trim().min(3).max(80),
  lease_id: z.string().trim().min(3).max(80),
  lease_token: z.string().trim().min(10).max(160).optional(),
  reason: z.string().trim().max(400).optional(),
  idempotency_key: z.string().trim().min(4).max(120).optional(),
});

export function priorityRankForTier(tier: SwarmPriorityTier): number {
  switch (tier) {
    case "disputed_tiebreaker":
      return 1;
    case "second_family_needed":
      return 2;
    case "multi_source_consensus":
      return 3;
    case "live_swarm_lead":
      return 4;
    case "single_source_index":
      return 5;
  }
}

function escapeSwarmCsvCell(raw: string | number | boolean | null | undefined): string {
  const value = raw === null || raw === undefined ? "" : String(raw);
  const safe = /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
  if (/[",\r\n]/.test(safe)) {
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  return safe;
}

export function formatSwarmQueueNdjson(items: SwarmQueueItem[]): string {
  return items.map((item) => JSON.stringify(item)).join("\n") + (items.length ? "\n" : "");
}

export function formatSwarmQueueCsv(items: SwarmQueueItem[]): string {
  const header = [
    "priority_tier",
    "doi",
    "pmid",
    "pmcid",
    "title",
    "journal",
    "year",
    "distinct_source_count",
    "sources",
    "topics",
    "mission_id",
    "mission_state",
    "active_blind_leases",
    "finalized_count",
    "represented_families",
    "seeking_families",
    "paper_url",
    "mission_url",
  ].join(",");
  const rows = items.map((item) =>
    [
      item.priority_tier,
      item.doi,
      item.pmid,
      item.pmcid,
      item.title,
      item.journal,
      item.year || "",
      item.distinct_source_count,
      item.sources.join("; "),
      item.topics.join("; "),
      item.mission_id ?? "",
      item.mission_state,
      item.active_blind_leases,
      item.finalized_count,
      item.represented_families.join("; "),
      item.seeking_families.join("; "),
      item.paper_url,
      item.mission_url ?? "",
    ]
      .map(escapeSwarmCsvCell)
      .join(","),
  );
  return [header, ...rows].join("\n") + "\n";
}

export function formatSwarmEventsNdjson(items: SwarmEventRecord[]): string {
  return items.map((item) => JSON.stringify(item)).join("\n") + (items.length ? "\n" : "");
}
