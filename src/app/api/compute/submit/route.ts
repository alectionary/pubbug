import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/guards";
import { SubmitShardSchema } from "@/lib/domain/compute";
import {
  COMPUTE_CORS_HEADERS,
  callComputeStore,
  computeJson,
  extractBearerToken,
  hasComputeStoreConfig,
  hashComputeIp,
} from "@/lib/compute-server";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: COMPUTE_CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  if (!hasComputeStoreConfig()) {
    return computeJson({ error: "Compute pool is temporarily unavailable." }, 503);
  }
  const nodeToken = extractBearerToken(req);
  if (!nodeToken) {
    return computeJson({ error: "Missing worker bearer token." }, 401);
  }
  const parsedBody = await parseJsonBody(req);
  if (!parsedBody.ok) {
    return computeJson({ error: "Invalid JSON body." }, 400);
  }
  const parsed = SubmitShardSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return computeJson(
      { error: parsed.error.issues[0]?.message || "Invalid shard submission." },
      400,
    );
  }
  try {
    const result = await callComputeStore({
      op: "compute_shard_submit",
      nodeToken,
      ip: hashComputeIp(req),
      ...parsed.data,
    });
    return computeJson(result.body, result.ok ? 200 : result.status);
  } catch {
    return computeJson({ error: "Unable to submit shard result." }, 503);
  }
}
