"use client";
import { fetchAccountSnapshot, invalidateCommunityCache } from "./client-cache";
import { channel } from "./participation";

export async function api(data?: object) {
  if (!data) {
    const res = await fetchAccountSnapshot();
    const result = res.data as { error?: string; [key: string]: unknown };
    if (!res.ok) throw Error(result.error || "Please try again.");
    return result;
  }
  const response = await fetch("/api/account", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-pubbug-source": channel() },
    body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Please try again.");
  invalidateCommunityCache();
  return result;
}
