"use client";
import { count as track } from "@/lib/participation";
import { useEffect, useState } from "react";
import type { CommunityFeed, Entry, WatchItem } from "@/lib/community";

export function Inbox() {
  const [count, set] = useState(0);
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
      const res = await fetch("/api/account", { cache: "no-store" });
      if (!res.ok) return;
      const me: { handle: string | null; entries: Entry[]; watchlist?: WatchItem[] } = await res.json();
      if (!me.handle) {
        const saved = JSON.parse(localStorage.getItem("pubbug_local_watchlist") || "[]");
        if (!Array.isArray(saved) || !saved.length) return;
        me.watchlist = saved;
        me.entries = [];
      }
      const mine = new Set(me.entries.map((e) => e.number));
      const feed = await fetch("/api/community");
      if (!feed.ok) return;
      const data: CommunityFeed = await feed.json();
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
      } else set(dates.filter((d) => d > seen).length);
    }
    load().catch(() => {});
  }, []);
  return count ? (
    <a className="inbox-alert" href="/me">
      {count} new {count === 1 ? "update" : "updates"} on your work or watched papers
    </a>
  ) : null;
}
