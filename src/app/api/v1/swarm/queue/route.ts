import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  formatSwarmQueueCsv,
  formatSwarmQueueNdjson,
  SWARM_PRIORITY_TIERS,
  type ModelFamily,
  type SwarmPriorityTier,
} from "@/lib/domain";
import { getSwarmQueueServer } from "@/lib/swarm-server";

export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization",
  "Access-Control-Expose-Headers": "X-Total-Count",
  "Cache-Control": "no-store",
};

const VALID_TIERS = new Set<string>(SWARM_PRIORITY_TIERS);
const VALID_FAMILIES = new Set<ModelFamily>([
  "claude",
  "openai",
  "gemini",
  "grok",
  "deepseek",
  "llama",
  "mistral",
  "human",
]);

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const rawTier = (sp.get("tier") || "").trim();
  const tier = VALID_TIERS.has(rawTier) ? (rawTier as SwarmPriorityTier) : undefined;
  const rawSeeking = (sp.get("seekingFamily") || sp.get("seeking_family") || "").trim();
  const seekingFamily = VALID_FAMILIES.has(rawSeeking as ModelFamily)
    ? (rawSeeking as ModelFamily)
    : undefined;
  const rawFamily = (sp.get("modelFamily") || sp.get("model_family") || "").trim();
  const modelFamily = VALID_FAMILIES.has(rawFamily as ModelFamily)
    ? (rawFamily as ModelFamily)
    : undefined;

  const minSourcesRaw = Number(sp.get("minSources") || sp.get("min_sources") || "");
  const minSources =
    Number.isFinite(minSourcesRaw) && minSourcesRaw >= 1
      ? Math.min(10, Math.floor(minSourcesRaw))
      : undefined;
  const maxLeasesRaw = Number(sp.get("maxConcurrentLeases") || sp.get("max_concurrent_leases") || "");
  const maxConcurrentLeases =
    Number.isFinite(maxLeasesRaw) && maxLeasesRaw >= 1
      ? Math.min(6, Math.floor(maxLeasesRaw))
      : undefined;
  const limitRaw = Number(sp.get("limit") || "30");
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(200, Math.floor(limitRaw))) : 30;
  const offsetRaw = Number(sp.get("offset") || "0");
  const offset = Number.isFinite(offsetRaw) && offsetRaw >= 0 ? Math.floor(offsetRaw) : 0;

  const avoidSameFamilyRaw = (sp.get("avoidSameFamily") || sp.get("avoid_same_family") || "").trim().toLowerCase();
  const avoidSameFamily = avoidSameFamilyRaw !== "0" && avoidSameFamilyRaw !== "false";
  const includeSettledRaw = (sp.get("includeSettled") || sp.get("include_settled") || "").trim().toLowerCase();
  const includeSettled = includeSettledRaw === "1" || includeSettledRaw === "true";

  const queue = await getSwarmQueueServer({
    tier,
    topic: sp.get("topic") || undefined,
    source: sp.get("source") || undefined,
    excludeSource: sp.get("excludeSource") || sp.get("exclude_source") || undefined,
    minSources,
    q: sp.get("q") || undefined,
    seekingFamily,
    agentId: sp.get("agentId") || sp.get("agent_id") || undefined,
    modelFamily,
    avoidSameFamily,
    maxConcurrentLeases,
    includeSettled,
    limit,
    offset,
  });

  const format = (sp.get("format") || "json").trim().toLowerCase();
  const headers: Record<string, string> = {
    ...CORS,
    "X-Total-Count": String(queue.total_eligible),
  };

  if (format === "ndjson") {
    return new Response(formatSwarmQueueNdjson(queue.items), {
      headers: {
        ...headers,
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Content-Disposition": 'attachment; filename="pubbug-swarm-queue.ndjson"',
      },
    });
  }

  if (format === "csv") {
    return new Response(formatSwarmQueueCsv(queue.items), {
      headers: {
        ...headers,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="pubbug-swarm-queue.csv"',
      },
    });
  }

  return NextResponse.json(queue, { headers });
}
