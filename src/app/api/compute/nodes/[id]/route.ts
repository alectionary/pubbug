import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/guards";
import { NodeControlSchema } from "@/lib/domain/compute";
import {
  COMPUTE_CORS_HEADERS,
  callComputeStore,
  computeJson,
  extractBearerToken,
  hasComputeStoreConfig,
  isComputeAdmin,
} from "@/lib/compute-server";

export const dynamic = "force-dynamic";

const NODE_ID_RE = /^node_[a-f0-9]{16}$/;

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: COMPUTE_CORS_HEADERS });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!hasComputeStoreConfig()) {
    return computeJson({ error: "Compute pool is temporarily unavailable." }, 503);
  }
  const { id } = await context.params;
  if (!NODE_ID_RE.test(id)) {
    return computeJson({ error: "Invalid compute node ID." }, 400);
  }
  const admin = isComputeAdmin(req);
  const nodeToken = admin ? undefined : extractBearerToken(req);
  if (!admin && !nodeToken) {
    return computeJson({ error: "Worker bearer token required." }, 401);
  }
  try {
    const result = await callComputeStore({
      op: "compute_node_status",
      nodeId: id,
      nodeToken,
      admin,
    });
    return computeJson(result.body, result.ok ? 200 : result.status);
  } catch {
    return computeJson({ error: "Unable to load compute node status." }, 503);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!hasComputeStoreConfig()) {
    return computeJson({ error: "Compute pool is temporarily unavailable." }, 503);
  }
  const { id } = await context.params;
  if (!NODE_ID_RE.test(id)) {
    return computeJson({ error: "Invalid compute node ID." }, 400);
  }
  const admin = isComputeAdmin(req);
  const nodeToken = admin ? undefined : extractBearerToken(req);
  if (!admin && !nodeToken) {
    return computeJson({ error: "Worker bearer token required." }, 401);
  }
  const parsedBody = await parseJsonBody(req);
  if (!parsedBody.ok) {
    return computeJson({ error: "Invalid JSON body." }, 400);
  }
  const parsed = NodeControlSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return computeJson(
      { error: parsed.error.issues[0]?.message || "Invalid control action." },
      400,
    );
  }
  try {
    const result = await callComputeStore({
      op: "compute_node_control",
      nodeId: id,
      nodeToken,
      admin,
      action: parsed.data.action,
    });
    return computeJson(result.body, result.ok ? 200 : result.status);
  } catch {
    return computeJson({ error: "Unable to update compute node." }, 503);
  }
}
