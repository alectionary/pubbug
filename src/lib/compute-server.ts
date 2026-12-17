import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { store, type StorePayload } from "./store";
import type { ComputePoolOverview } from "./domain/compute";

export const COMPUTE_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control": "no-store",
};

export function hasComputeStoreConfig(): boolean {
  return Boolean(process.env.PUBBUG_STORE_KEY);
}

export function hashComputeIp(req: NextRequest): string {
  const storeKey = process.env.PUBBUG_STORE_KEY || "";
  const rawIp =
    req.headers.get("x-real-ip") ||
    req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local";
  return createHmac("sha256", storeKey).update(rawIp).digest("hex");
}

export function extractBearerToken(req: NextRequest): string | null {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function isComputeAdmin(req: NextRequest): boolean {
  const storeKey = process.env.PUBBUG_STORE_KEY;
  if (!storeKey) return false;
  const token = extractBearerToken(req);
  if (!token) return false;
  const provided = Buffer.from(token);
  const expected = Buffer.from(storeKey);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

export function computeJson(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: COMPUTE_CORS_HEADERS });
}

export async function callComputeStore(payload: StorePayload): Promise<{
  ok: boolean;
  status: number;
  body: Record<string, unknown>;
}> {
  const res = await store(payload);
  const body = (await res.json()) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, body };
}

export async function loadComputeOverviewServer(): Promise<ComputePoolOverview> {
  const res = await store({ op: "compute_overview" });
  if (!res.ok) throw new Error("Compute pool temporarily unavailable");
  return (await res.json()) as ComputePoolOverview;
}
