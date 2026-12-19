"use client";
import { count as track } from "@/lib/participation";
import { fetchAccountSnapshot, fetchCommunity, hasSessionHint, type AccountMe } from "@/lib/client-cache";
import { useEffect, useState } from "react";
import type { WatchItem } from "@/lib/community";

export function Inbox() {
  const [count, set] = useState<number | null>(null);
  useEffect(() => {
    if (location.pathname === "/notebook") return;
    track("visit");
    if (!navigator.webdriver && navigator.doNotTrack !== "1") {
      try {
        const today = new Date().toISOString().slice(0,10);
        const first = localStorage.getItem("pubbug:first-day");
        if (!first) localStorage.setItem("pubbug:first-day",today);
        else if (first < today) track("return_day");
      } catch {}
    }
    if (location.pathname.startsWith("/weekly/")) track("weekly");
    if (location.pathname === "/journal-club") track("club");
    if (location.pathname === "/review") track("review");
    try {
      if (new URLSearchParams(location.search).get("via") === "invite")
        sessionStorage.setItem("pubbug_invite", "1");
    } catch {}
    async function load() {
      let localWatchlist: WatchItem[] = [];
      try {
        const parsed = JSON.parse(localStorage.getItem("pubbug_local_watchlist") || "[]");
        if (Array.isArray(parsed)) localWatchlist = parsed;
      } catch {}
      let me: AccountMe = { handle: null, entries: [], watchlist: localWatchlist };
      if (hasSessionHint()) {
        const res = await fetchAccountSnapshot();
        if (!res.ok) return;
        const account = res.data as AccountMe;
        if (account.handle) {
          me = account;
        } else if (!localWatchlist.length) {
          return;
        }
      } else if (!localWatchlist.length) {
        return;
      }
      const unread = (me as AccountMe & {library?:{alerts?:unknown[]}}).library?.alerts?.length || 0;
      if (unread && location.pathname!=="/me") set(unread);
      const mine = new Set(me.entries.map((e) => e.number));
      const data = await fetchCommunity();
      if (!data) return;
      const key = me.handle ? "pubbug_seen_" + me.handle : "pubbug_seen:browser";
      const seen = Number(localStorage.getItem(key) || 0);
      const events = [
        ...data.comments.filter(
          (e) => e.comment.replyTo && mine.has(e.comment.replyTo),
        ),
        ...data.reviews.filter(
          (e) =>
            e.finding.startsWith("C-") && mine.has(Number(e.finding.slice(2))),
        ),
      ].filter((e) => !mine.has(e.number));
      const watched = (data.updates || []).filter(r => !mine.has(r.number) && me.watchlist?.some(w =>
        w.doi.toLowerCase() === r.doi.toLowerCase() && r.date > w.created));
      const dates = [...new Map([...events,...watched.map(r => ({number:r.number, publishedAt:r.date, created:r.date}))].map(e => [e.number, e.publishedAt || e.created])).values()];
      if (location.pathname === "/me") {
        localStorage.setItem(key, String(Math.max(seen, ...dates)));
      } else set(unread+dates.filter((d) => d > seen).length);
    }
    load().catch(() => {});
  }, []);
  if (count === null) return null;
  return count ? (
    <a className="inbox-alert" href="/me">
      {count} new {count === 1 ? "update" : "updates"} on your work or watched papers
    </a>
  ) : <output hidden aria-label="Unread updates">0</output>;
}
