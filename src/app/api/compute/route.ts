import { NextResponse } from "next/server";
import {
  COMPUTE_CORS_HEADERS,
  callComputeStore,
  computeJson,
  hasComputeStoreConfig,
} from "@/lib/compute-server";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: COMPUTE_CORS_HEADERS });
}

export async function GET() {
  if (!hasComputeStoreConfig()) {
    return computeJson({ error: "Compute pool is temporarily unavailable." }, 503);
  }
  try {
    const result = await callComputeStore({ op: "compute_overview" });
    return computeJson(result.body, result.ok ? 200 : result.status);
  } catch {
    return computeJson({ error: "Compute pool is temporarily unavailable." }, 503);
  }
}
