"use client";
import type { CommunityFeed, Entry, WatchItem } from "./community";

export const SESSION_HINT_COOKIE = "pubbug_has_session";
const COMMUNITY_CACHE_TTL_MS = 30_000;

export type AccountMe = {
  qualified?: boolean;
  orcid?: string;
  handle: string | null;
  entries: Entry[];
  watchlist?: WatchItem[];
};

let communityInFlight: Promise<CommunityFeed | null> | null = null;
let communityCache: { data: CommunityFeed; fetchedAt: number } | null = null;
let accountInFlight: Promise<{ ok: boolean; status: number; data: unknown }> | null = null;

export function hasSessionHint(): boolean {
  if (typeof document === "undefined") return false;
  return /(?:^|;\s*)pubbug_has_session=1(?:;|$)/.test(document.cookie);
}

export function invalidateCommunityCache(): void {
  communityCache = null;
}

export function fetchCommunity(force = false): Promise<CommunityFeed | null> {
  if (!force && communityCache && Date.now() - communityCache.fetchedAt < COMMUNITY_CACHE_TTL_MS) {
    return Promise.resolve(communityCache.data);
  }
  if (communityInFlight) return communityInFlight;
  const req = fetch("/api/community", {cache:"no-store"})
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as CommunityFeed;
      communityCache = { data, fetchedAt: Date.now() };
      return data;
    })
    .catch(() => null)
    .finally(() => {
      if (communityInFlight === req) communityInFlight = null;
    });
  communityInFlight = req;
  return req;
}

export function fetchAccountSnapshot(): Promise<{ ok: boolean; status: number; data: unknown }> {
  if (accountInFlight) return accountInFlight;
  const req = fetch("/api/account", { cache: "no-store" })
    .then(async (res) => ({
      ok: res.ok,
      status: res.status,
      data: await res.json().catch(() => ({})),
    }))
    .finally(() => {
      if (accountInFlight === req) accountInFlight = null;
    });
  accountInFlight = req;
  return req;
}
