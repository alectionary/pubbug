"use client";
import { count as track } from "@/lib/participation";
import { fetchAccountSnapshot, hasSessionHint, type AccountMe } from "@/lib/client-cache";
import type { CommentKind, Entry } from "@/lib/community-meta";
import type { PublishedComment } from "@/lib/domain/discussion";
import {
  questionActivity,
  questionInbox,
  questionWatchKey,
  readQuestionWatches,
} from "@/lib/domain/question-watch";
import {
  readWatch,
  watchKey as referenceWatchKey,
} from "@/lib/domain/reference-watch-client";
import { useEffect, useState } from "react";
import { mergeWatches, readWatches, watchKey } from "@/lib/watchlist";
import { followingKey, readFollowingUnread } from "./Following";

type InboxCommentRow = {
  number: number;
  status: "pending" | "published" | "declined";
  created: number;
  publishedAt?: number;
  comment: {
    doi: string;
    kind: CommentKind;
    replyTo?: number;
    caseId?: string;
    claimRevisionHash?: string;
    authorDeclared?: boolean;
  };
};

type InboxReviewRow = {
  number: number;
  finding: string;
  created: number;
  publishedAt?: number;
};

type InboxUpdateRow = {
  number: number;
  doi: string;
  date: number;
};

type InboxCuratedUpdateRow = {
  id: string;
  doi: string;
  date: number;
};

type InboxFeed = {
  comments: InboxCommentRow[];
  reviews: InboxReviewRow[];
  updates?: InboxUpdateRow[];
  curatedUpdates?: InboxCuratedUpdateRow[];
};

const INBOX_CACHE_TTL_MS = 5_000;
let inboxInFlight: Promise<InboxFeed | null> | null = null;
let inboxCache: { data: InboxFeed; fetchedAt: number } | null = null;

function fetchInboxFeed(force = false): Promise<InboxFeed | null> {
  if (!force && inboxCache && Date.now() - inboxCache.fetchedAt < INBOX_CACHE_TTL_MS) {
    return Promise.resolve(inboxCache.data);
  }
  if (!force && inboxInFlight) return inboxInFlight;
  const req = fetch("/api/community?mode=inbox", { cache: "no-store" })
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as InboxFeed;
      inboxCache = { data, fetchedAt: Date.now() };
      return data;
    })
    .catch(() => null)
    .finally(() => {
      if (inboxInFlight === req) inboxInFlight = null;
    });
  inboxInFlight = req;
  return req;
}

function toPublishedComments(rows: InboxCommentRow[]): PublishedComment[] {
  return rows.map((row) => ({
    number: row.number,
    handle: "",
    status: row.status,
    created: row.created,
    ...(row.publishedAt !== undefined ? { publishedAt: row.publishedAt } : {}),
    comment: {
      doi: row.comment.doi,
      kind: row.comment.kind,
      location: "",
      excerpt: "",
      body: "",
      agent: "",
      ...(row.comment.replyTo !== undefined ? { replyTo: row.comment.replyTo } : {}),
      ...(row.comment.caseId !== undefined ? { caseId: row.comment.caseId } : {}),
      ...(row.comment.claimRevisionHash !== undefined
        ? { claimRevisionHash: row.comment.claimRevisionHash }
        : {}),
      ...(row.comment.authorDeclared !== undefined
        ? { authorDeclared: row.comment.authorDeclared }
        : {}),
    },
  }));
}

function modToken(entry: Entry): string {
  return entry.status + ":" + (entry.moderation?.state || "");
}

function isSettledEntry(entry: Entry): boolean {
  return (
    entry.status === "published" ||
    entry.status === "declined" ||
    entry.moderation?.state === "auto" ||
    entry.moderation?.state === "human"
  );
}

function wasPendingToken(token: string): boolean {
  const parts = token.split(":");
  return parts[0] === "pending" || parts[1] === "queued" || parts[1] === "running";
}

function countModerationTransitions(handle: string, entries: Entry[]): number {
  const modKey = "pubbug_seen_mod_" + handle;
  try {
    const raw = localStorage.getItem(modKey);
    if (!raw) {
      const seeded: Record<string, string> = {};
      for (const e of entries) {
        seeded[String(e.number)] = modToken(e);
      }
      localStorage.setItem(modKey, JSON.stringify(seeded));
      return 0;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      const seeded: Record<string, string> = {};
      for (const e of entries) {
        seeded[String(e.number)] = modToken(e);
      }
      localStorage.setItem(modKey, JSON.stringify(seeded));
      return 0;
    }
    const prev = parsed as Record<string, string>;
    let count = 0;
    for (const e of entries) {
      const prior = prev[String(e.number)];
      if (prior && wasPendingToken(prior) && isSettledEntry(e)) {
        count += 1;
      }
    }
    return count;
  } catch {
    return 0;
  }
}

export function Inbox() {
  const [accountUnread, setAccountUnread] = useState<number | null>(null);
  const [screenedUnread, setScreenedUnread] = useState(0);
  const [questionAlert, setQuestionAlert] = useState("");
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
      if (new URLSearchParams(location.search).get("via") === "invite") {
        sessionStorage.setItem("pubbug_invite", "1");
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (location.pathname === "/notebook") return;
    let active = true;
    let generation = 0;

    const isOnFollowing = () =>
      location.pathname === "/" &&
      new URLSearchParams(location.search).get("following") === "1";

    const syncFollowing = () => {
      if (!active) return;
      setFollowingUnread(isOnFollowing() ? 0 : readFollowingUnread());
    };

    async function load(force = false) {
      const request = ++generation;
      const questions = readQuestionWatches() ?? [];
      syncFollowing();
      const localWatchlist = readWatches();
      let savedRefs: ReturnType<typeof readWatch> = null;
      try {
        savedRefs = readWatch(localStorage.getItem(referenceWatchKey));
      } catch {}
      let me: AccountMe = { handle: null, entries: [], watchlist: localWatchlist };
      if (hasSessionHint()) {
        const res = await fetchAccountSnapshot().catch(() => null);
        if (res && res.ok) {
          const account = res.data as AccountMe;
          if (account.handle) {
            me = { ...account, watchlist: mergeWatches(account.watchlist ?? [], localWatchlist) };
          }
        }
      }
      if (!active || request !== generation) return;
      const hasAnyWatch = Boolean(me.handle || localWatchlist.length || questions.length);
      if (!hasAnyWatch && !savedRefs) {
        if (active) {
          setQuestionAlert("");
          setAccountUnread(0);
          setScreenedUnread(0);
        }
        return;
      }
      const unread = (me as AccountMe & { library?: { alerts?: unknown[] } }).library?.alerts?.length || 0;
      if (active && unread && location.pathname !== "/me") setAccountUnread(unread);
      const mine = new Set(me.entries.map((e) => e.number));
      const modUnread = me.handle ? countModerationTransitions(me.handle, me.entries) : 0;
      const data = await fetchInboxFeed(force);
      if (!active || request !== generation) return;
      if (!data || !Array.isArray(data.comments)) {
        setQuestionAlert(questions.length ? "Couldn’t check followed questions. Try again" : "");
        return;
      }
      const { updates } = questionActivity(
        questions,
        toPublishedComments(data.comments),
        Date.now(),
      );
      const { keys: questionKeys, summary } = questionInbox(updates);
      setQuestionAlert(summary ? summary + " in discussions you follow" : "");
      const key = me.handle ? "pubbug_seen_" + me.handle : "pubbug_seen:browser";
      let seen = 0;
      try {
        seen = Number(localStorage.getItem(key) || 0);
      } catch {}
      const events = [
        ...data.comments.filter(
          (e) => e.comment.replyTo && mine.has(e.comment.replyTo),
        ),
        ...(data.reviews || []).filter(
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
      const curatedHits = (data.curatedUpdates || []).filter((r) =>
        me.watchlist?.some(
          (w) => w.doi.toLowerCase() === r.doi.toLowerCase() && r.date > w.created - 86400000,
        ),
      );
      const accountItems = new Map<string, number>();
      for (const e of events) {
        accountItems.set("u:" + e.number, e.publishedAt || e.created);
      }
      for (const r of watched) {
        accountItems.set("u:" + r.number, r.date);
      }
      for (const r of curatedHits) {
        accountItems.set("c:" + r.id, r.date);
      }
      const unreadAccountEvents = [...accountItems].filter(([id, date]) =>
        date > seen && !questionKeys.has(id),
      ).length;
      const nextAccountUnread =
        location.pathname === "/me" ? 0 : unread + unreadAccountEvents + modUnread;
      let nextScreenedUnread = 0;
      if (savedRefs && location.pathname !== "/screen") {
        const savedMs = Date.parse(savedRefs.date);
        const refDois = new Set(savedRefs.rows.map((row) => row.query.toLowerCase()));
        const refSeen = new Set<string>();
        for (const r of data.updates || []) {
          if (
            !mine.has(r.number) &&
            refDois.has(r.doi.toLowerCase()) &&
            r.date > savedMs &&
            r.date > seen
          ) {
            const itemKey = "u:" + r.number;
            if (!questionKeys.has(itemKey) && (!accountItems.has(itemKey) || location.pathname === "/me")) {
              refSeen.add(itemKey);
            }
          }
        }
        for (const r of data.curatedUpdates || []) {
          if (refDois.has(r.doi.toLowerCase()) && r.date > savedMs && r.date > seen) {
            const itemKey = "c:" + r.id;
            if (!accountItems.has(itemKey) || location.pathname === "/me") {
              refSeen.add(itemKey);
            }
          }
        }
        nextScreenedUnread = refSeen.size;
      }
      if (!active) return;
      setAccountUnread(nextAccountUnread);
      setScreenedUnread(nextScreenedUnread);
    }

    const onChange = () => {
      void load(false).catch(() => {});
    };

    const onForceRefresh = () => {
      void load(true).catch(() => {});
    };

    const onReturn = () => {
      if (!document.hidden && readQuestionWatches()?.length) onForceRefresh();
    };
    void load(false).catch(() => {});
    window.addEventListener(questionWatchKey, onChange);
    window.addEventListener("focus", onReturn);
    window.addEventListener("pageshow", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("pubbug_seen_updated", onChange);
    window.addEventListener(watchKey, onChange);
    window.addEventListener("pubbug-session-change", onForceRefresh);
    window.addEventListener(followingKey, syncFollowing);
    window.addEventListener("storage", onChange);
    return () => {
      active = false;
      window.removeEventListener(questionWatchKey, onChange);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("pageshow", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("pubbug_seen_updated", onChange);
      window.removeEventListener(watchKey, onChange);
      window.removeEventListener("pubbug-session-change", onForceRefresh);
      window.removeEventListener(followingKey, syncFollowing);
      window.removeEventListener("storage", onChange);
    };
  }, []);

  const showQuestions = Boolean(questionAlert) && location.pathname !== "/me";
  return (
    <>
      {showQuestions && <a className="inbox-alert" href="/me#questions">{questionAlert}</a>}
      <OtherUpdates
        accountUnread={accountUnread}
        screenedUnread={screenedUnread}
        followingUnread={followingUnread}
        hasQuestions={showQuestions}
      />
    </>
  );
}

function OtherUpdates({ accountUnread, screenedUnread, followingUnread, hasQuestions }: {
  accountUnread: number | null;
  screenedUnread: number;
  followingUnread: number;
  hasQuestions: boolean;
}) {
  const mineCount = accountUnread ?? 0;
  const total = mineCount + screenedUnread + followingUnread;
  if (accountUnread === null && screenedUnread === 0 && followingUnread === 0) return null;
  if (!total) return hasQuestions ? null : <output hidden aria-label="Unread updates">0</output>;
  if (mineCount > 0 && followingUnread > 0) {
    return (
      <a className="inbox-alert" href="/me">
        {total} new {total === 1 ? "update" : "updates"} on your papers and followed topics
      </a>
    );
  }
  if (mineCount > 0) {
    const combined = mineCount + screenedUnread;
    return (
      <a className="inbox-alert" href="/me">
        {combined} new {combined === 1 ? "update" : "updates"} on your work or watched papers
      </a>
    );
  }
  if (screenedUnread > 0) {
    return (
      <a className="inbox-alert" href="/screen">
        {screenedUnread} new {screenedUnread === 1 ? "update" : "updates"} on your screened references
      </a>
    );
  }
  return (
    <a className="inbox-alert" href="/?following=1">
      {followingUnread} new {followingUnread === 1 ? "update" : "updates"} in topics you follow
    </a>
  );
}
