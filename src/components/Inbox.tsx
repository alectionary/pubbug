"use client";
import { count as track } from "@/lib/participation";
import { fetchAccountSnapshot, fetchCommunity, hasSessionHint, type AccountMe } from "@/lib/client-cache";
import { useEffect, useState } from "react";
import { mergeWatches, readWatches, watchKey } from "@/lib/watchlist";
import { followingKey, readFollowingUnread } from "./Following";

export function Inbox() {
  const [accountUnread, setAccountUnread] = useState<number | null>(null);
  const [followingUnread, setFollowingUnread] = useState(0);

  useEffect(() => {
    if (location.pathname === "/notebook") return;
    track("visit");
    if (!navigator.webdriver && navigator.doNotTrack !== "1") {
      try {
        const today = new Date().toISOString().slice(0, 10);
        const first = localStorage.getItem("pubbug:first-day");
        if (!first) localStorage.setItem("pubbug:first-day", today);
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
  }, []);

  useEffect(() => {
    if (location.pathname === "/notebook") return;
    let active = true;

    const isOnFollowing = () =>
      location.pathname === "/" &&
      new URLSearchParams(location.search).get("following") === "1";

    const syncFollowing = () => {
      if (!active) return;
      setFollowingUnread(isOnFollowing() ? 0 : readFollowingUnread());
    };

    async function load() {
      syncFollowing();
      const localWatchlist = readWatches();
      let me: AccountMe = { handle: null, entries: [], watchlist: localWatchlist };
      if (hasSessionHint()) {
        const res = await fetchAccountSnapshot();
        if (!res.ok) {
          if (active) setAccountUnread(0);
          return;
        }
        const account = res.data as AccountMe;
        if (account.handle) {
          me = { ...account, watchlist: mergeWatches(account.watchlist ?? [], localWatchlist) };
        } else if (!localWatchlist.length) {
          if (active) setAccountUnread(0);
          return;
        }
      } else if (!localWatchlist.length) {
        if (active) setAccountUnread(0);
        return;
      }
      const unread = (me as AccountMe & { library?: { alerts?: unknown[] } }).library?.alerts?.length || 0;
      if (active && unread && location.pathname !== "/me") setAccountUnread(unread);
      const mine = new Set(me.entries.map((e) => e.number));
      const data = await fetchCommunity();
      if (!data || !active) return;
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
      const watched = (data.updates || []).filter(
        (r) =>
          !mine.has(r.number) &&
          me.watchlist?.some(
            (w) => w.doi.toLowerCase() === r.doi.toLowerCase() && r.date > w.created,
          ),
      );
      const dates = [
        ...new Map(
          [
            ...events,
            ...watched.map((r) => ({ number: r.number, publishedAt: r.date, created: r.date })),
          ].map((e) => [e.number, e.publishedAt || e.created]),
        ).values(),
      ];
      if (!active) return;
      setAccountUnread(location.pathname === "/me" ? 0 : unread + dates.filter((d) => d > seen).length);
    }

    const onChange = () => {
      void load().catch(() => {});
    };

    void load().catch(() => {});
    window.addEventListener("pubbug_seen_updated", onChange);
    window.addEventListener(watchKey, onChange);
    window.addEventListener("pubbug-session-change", onChange);
    window.addEventListener(followingKey, syncFollowing);
    window.addEventListener("storage", onChange);
    return () => {
      active = false;
      window.removeEventListener("pubbug_seen_updated", onChange);
      window.removeEventListener(watchKey, onChange);
      window.removeEventListener("pubbug-session-change", onChange);
      window.removeEventListener(followingKey, syncFollowing);
      window.removeEventListener("storage", onChange);
    };
  }, []);

  const mineCount = accountUnread ?? 0;
  const total = mineCount + followingUnread;
  if (accountUnread === null && followingUnread === 0) return null;
  if (!total) return <output hidden aria-label="Unread updates">0</output>;
  if (mineCount > 0 && followingUnread > 0) {
    return (
      <a className="inbox-alert" href="/me">
        {total} new {total === 1 ? "update" : "updates"} on your papers and followed topics
      </a>
    );
  }
  if (mineCount > 0) {
    return (
      <a className="inbox-alert" href="/me">
        {mineCount} new {mineCount === 1 ? "update" : "updates"} on your work or watched papers
      </a>
    );
  }
  return (
    <a className="inbox-alert" href="/?following=1">
      {followingUnread} new {followingUnread === 1 ? "update" : "updates"} in topics you follow
    </a>
  );
}
