import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/guards";
import { CreateCampaignSchema } from "@/lib/domain/compute";
import {
  COMPUTE_CORS_HEADERS,
  callComputeStore,
  computeJson,
  hasComputeStoreConfig,
  isComputeAdmin,
} from "@/lib/compute-server";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: COMPUTE_CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  if (!hasComputeStoreConfig()) {
    return computeJson({ error: "Compute pool is temporarily unavailable." }, 503);
  }
  if (!isComputeAdmin(req)) {
    return computeJson({ error: "Forbidden." }, 403);
  }
  const parsedBody = await parseJsonBody(req);
  if (!parsedBody.ok) {
    return computeJson({ error: "Invalid JSON body." }, 400);
  }
  const parsed = CreateCampaignSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return computeJson(
      { error: parsed.error.issues[0]?.message || "Invalid campaign definition." },
      400,
    );
  }
  try {
    const result = await callComputeStore({
      op: "compute_campaign_create",
      admin: true,
      ...parsed.data,
    });
    return computeJson(result.body, result.ok ? 201 : result.status);
  } catch {
    return computeJson({ error: "Unable to create scan campaign." }, 503);
  }
}
