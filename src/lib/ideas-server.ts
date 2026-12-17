import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { store, type StorePayload } from "./store";
import type { IdeaDetailResponse, IdeaListResponse } from "./ideas";

export const SESSION_COOKIE = "pubbug_session";
export const VOTER_COOKIE = "pubbug_voter";

export const IDEAS_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-PubBug-Agent",
  "Cache-Control": "no-store",
};

export function hasStoreConfig(): boolean {
  return Boolean(process.env.PUBBUG_STORE_KEY);
}

export function hashClientIp(req: NextRequest): string {
  const storeKey = process.env.PUBBUG_STORE_KEY || "";
  const rawIp =
    req.headers.get("x-real-ip") ||
    req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local";
  return createHmac("sha256", storeKey).update(rawIp).digest("hex");
}

function hashVoterToken(token: string): string {
  const storeKey = process.env.PUBBUG_STORE_KEY || "";
  return createHmac("sha256", storeKey).update("voter:" + token).digest("hex").slice(0, 32);
}

export function resolveRequestVoter(
  req: NextRequest,
  options: { agentName?: string | undefined; ensureCookie?: boolean | undefined } = {},
): {
  token: string | undefined;
  ip: string;
  voter: string;
  newVoterCookie: string | undefined;
} {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const ip = hashClientIp(req);
  const explicitAgent = (
    options.agentName ||
    req.headers.get("x-pubbug-agent") ||
    ""
  )
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .slice(0, 40);

  if (explicitAgent) {
    return {
      token,
      ip,
      voter: `agent:${explicitAgent}:${ip.slice(0, 16)}`,
      newVoterCookie: undefined,
    };
  }

  const existingCookie = req.cookies.get(VOTER_COOKIE)?.value;
  if (existingCookie && /^[a-f0-9]{32,64}$/i.test(existingCookie)) {
    return {
      token,
      ip,
      voter: `anon:${hashVoterToken(existingCookie)}`,
      newVoterCookie: undefined,
    };
  }

  const isBrowserRequest = Boolean(
    req.headers.get("sec-fetch-mode") || req.headers.get("origin"),
  );

  if (options.ensureCookie && isBrowserRequest) {
    const fresh = randomBytes(24).toString("hex");
    return {
      token,
      ip,
      voter: `anon:${hashVoterToken(fresh)}`,
      newVoterCookie: fresh,
    };
  }

  return {
    token,
    ip,
    voter: `ip:${ip.slice(0, 24)}`,
    newVoterCookie: undefined,
  };
}

export function attachVoterCookie(
  res: NextResponse,
  req: NextRequest,
  freshToken: string | undefined,
): NextResponse {
  if (freshToken) {
    res.cookies.set(VOTER_COOKIE, freshToken, {
      secure: req.nextUrl.protocol === "https:",
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 31536000,
    });
  }
  return res;
}

export function isAdminRequest(req: NextRequest): boolean {
  const storeKey = process.env.PUBBUG_STORE_KEY;
  if (!storeKey) return false;
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  const provided = Buffer.from(auth.slice(7));
  const expected = Buffer.from(storeKey);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

export function ideasJson(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: IDEAS_CORS_HEADERS });
}

export async function callIdeasStore(payload: StorePayload): Promise<{
  ok: boolean;
  status: number;
  body: Record<string, unknown>;
}> {
  const res = await store(payload);
  const body = (await res.json()) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, body };
}

export function voterFromCookies(
  sessionCookie: string | undefined,
  voterCookie: string | undefined,
): { token: string | undefined; voter: string | undefined } {
  const voter =
    voterCookie && /^[a-f0-9]{32,64}$/i.test(voterCookie)
      ? `anon:${hashVoterToken(voterCookie)}`
      : undefined;
  return { token: sessionCookie, voter };
}

export async function loadIdeasListServer(
  token?: string,
  voter?: string,
): Promise<IdeaListResponse> {
  const res = await store({ op: "ideas_list", token, voter });
  if (!res.ok) throw new Error("Ideas board temporarily unavailable");
  return (await res.json()) as IdeaListResponse;
}

export async function loadIdeaDetailServer(
  id: number,
  token?: string,
  voter?: string,
): Promise<IdeaDetailResponse | null> {
  const res = await store({ op: "idea_get", id, token, voter });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Idea temporarily unavailable");
  return (await res.json()) as IdeaDetailResponse;
}
