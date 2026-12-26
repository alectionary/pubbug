"use client";
import { mergeWatches, readWatches, samePaper, storeWatches, watchKey } from "@/lib/watchlist";
import { Assessment } from "./Assessment";
import { fetchAccountSnapshot, fetchCommunity, invalidateCommunityCache } from "@/lib/client-cache";
import { channel, count } from "@/lib/participation";
import { Invite } from "./Invite";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  byline,
  reasons,
  link,
  paperLink,
  commentKinds,
  type CommunityFeed,
  type CommentData,
  type Entry,
  type ReviewData,
  type WatchItem,
} from "@/lib/community";
import type { Draft } from "@/lib/proof";

export type ReceiptContext = {
  priorChecks?: number | undefined;
  priorMatches?: number | undefined;
  priorChallenges?: number | undefined;
  priorNotes?: number | undefined;
  nextHref?: string | undefined;
  nextLabel?: string | undefined;
};

type AccountState = {
  qualified?: boolean;
  orcid?: string;
  handle: string | null;
  entries: Entry[];
  watchlist?: WatchItem[];
};

type WatchedUpdateItem = {
  key: string;
  label: string;
  url: string;
  date: number;
  metaText: string;
  number?: number | undefined;
};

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

function modKeyFor(handle: string): string {
  return "pubbug_seen_mod_" + handle;
}

function readModSnapshot(handle: string): Record<string, string> | null {
  try {
    const raw = localStorage.getItem(modKeyFor(handle));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, string>;
  } catch {
    return null;
  }
}

function writeModSnapshot(handle: string, entries: Entry[]): Record<string, string> {
  const snap: Record<string, string> = {};
  for (const e of entries) {
    snap[String(e.number)] = modToken(e);
  }
  try {
    localStorage.setItem(modKeyFor(handle), JSON.stringify(snap));
  } catch {}
  return snap;
}

const RESUBMIT_DRAFT_KEY = "pubbug_resubmit_draft";
const RESUBMIT_REVIEW_KEY = "pubbug_resubmit_review";
const RESUBMIT_COMMENT_KEY = "pubbug_resubmit_comment";

const LOCAL_DRAFT_KEYS = [
  { key: "pubbug.notebook.baseline.v1", label: "Notebook draft", href: "/notebook" },
  { key: "pubbug.validate.baseline.v1", label: "Manuscript validation draft", href: "/validate?mode=draft" },
  { key: "pubbug.preflight.last.v1", label: "Preflight check", href: "/preflight" },
  { key: "pubbug.private.review.1", label: "Private author review", href: "/author-review" },
  { key: "pubbug.references.v1", label: "Reference list screening", href: "/screen" },
] as const;

type LocalDraftSummary = {
  key: string;
  label: string;
  href: string;
  summary: string;
};

function summarizeLocalDraft(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "{}" || trimmed === "[]" || trimmed === "null") return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      if (!parsed.length) return null;
      return `${parsed.length} ${parsed.length === 1 ? "item" : "items"}`;
    }
    if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      const keys = Object.keys(record);
      if (!keys.length) return null;
      for (const field of ["rows", "items", "references", "refs", "entries", "results", "findings"]) {
        const value = record[field];
        if (Array.isArray(value) && value.length > 0) {
          return `${value.length} ${value.length === 1 ? "item" : "items"}`;
        }
      }
      return "Saved draft";
    }
    return "Saved draft";
  } catch {
    return "Saved draft";
  }
}

function readLocalDrafts(): LocalDraftSummary[] {
  const found: LocalDraftSummary[] = [];
  for (const item of LOCAL_DRAFT_KEYS) {
    try {
      const raw = localStorage.getItem(item.key);
      if (!raw) continue;
      const summary = summarizeLocalDraft(raw);
      if (summary) found.push({ key: item.key, label: item.label, href: item.href, summary });
    } catch {}
  }
  return found;
}

function submittedPaper(body: ({ draft: Draft } | ReviewData | { comment: CommentData }) | undefined) {
  if (!body) return null;
  if ("draft" in body && body.draft.doi) {
    return { doi: body.draft.doi, title: body.draft.meta?.paperTitle || body.draft.doi };
  }
  if ("comment" in body && body.comment.doi) {
    return { doi: body.comment.doi, title: body.comment.meta?.paperTitle || body.comment.doi };
  }
  return null;
}

function readSeen(key: string): number {
  try {
    const value = Number(localStorage.getItem(key) || 0);
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}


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

function invited(){
 try{return sessionStorage.getItem("pubbug_invite")==="1"}catch{return false}
}
function editAndResubmit(e: Entry) {
  try {
    if (e.draft) {
      sessionStorage.setItem(RESUBMIT_DRAFT_KEY, JSON.stringify(e.draft));
      location.href = "/contribute";
    } else if (e.comment) {
      sessionStorage.setItem(RESUBMIT_COMMENT_KEY, JSON.stringify(e.comment));
      location.href = paperLink(e.comment.doi) + "#compose-comment";
    } else {
      sessionStorage.setItem(
        RESUBMIT_REVIEW_KEY,
        JSON.stringify({
          finding: e.finding,
          action: e.positions?.observation ?? e.action,
          impact: e.positions?.impact,
          target: e.positions?.target,
          claimRevisionHash: e.claimRevisionHash,
          independentCalculation: e.independentCalculation,
          evidence: e.evidence,
          agent: e.agent,
        }),
      );
      location.href = link(e.finding) + "#verify";
    }
  } catch {
    location.href = e.draft
      ? "/contribute"
      : e.comment
        ? paperLink(e.comment.doi) + "#compose-comment"
        : link(e.finding) + "#verify";
  }
}

export function Account({
  body, numeric=false, quick,
  joined,
  submitted,
  receiptContext,
}: {
  quick?: {
    label: string;
    posted: (number: number, handle: string) => void;
    pending: (busy: boolean) => void;
  };
  numeric?: boolean | undefined;
  joined?: ((handle: string) => void) | undefined;
  submitted?: (() => void) | undefined;
  receiptContext?: ReceiptContext | undefined;
  body?: ({ draft: Draft } | ReviewData | { comment: CommentData }) | undefined;
}) {
  const [anonymous, setAnonymous] = useState(false);
  const [assist,allow]=useState(false);
  const pwId = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  function suggestName() {
    const input = nameInput.current;
    if (!input) return;
    const words = ["Cedar","Ash","Aspen","Fennel","Pine","Moss","Birch","Oak","Pear","Iris"];
    const animals = ["Finch","Swift","Kite","Robin","Hare","Pipit","Wren","Moth","Lark","Otter"];
    const [first=0,second=0,number=0] = crypto.getRandomValues(new Uint32Array(3));
    input.value = [words[first % words.length],animals[second % animals.length],1000 + number % 9000].join("");
    input.focus();
    input.select();
  }
  const [user, set] = useState<AccountState>(),
    [localWatch, setLocalWatch] = useState<WatchItem[]>([]),
    [localDrafts, setLocalDrafts] = useState<LocalDraftSummary[]>([]),
    [seenBefore, setSeenBefore] = useState(0),
    [modSnap, setModSnap] = useState<Record<string, string> | null>(null),
    [unreadOnly, setUnreadOnly] = useState(false),
    [receiptWatching, setReceiptWatching] = useState(false),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [login, switchMode] = useState(!body),
    [showPassword, setShowPassword] = useState(false),
    [receipt, record] = useState<{ number: number; sent: string }>();

  const pending=user?.entries?.some(e=>e.moderation?.state==="queued" || e.moderation?.state==="running");
  useEffect(()=>{
    if(body || !pending) return;
    const timer=setInterval(() => { void api().then(set).catch(() => {}); }, 10000);
    return ()=>clearInterval(timer);
  },[body,pending]);
  const [activity, setActivity] = useState<CommunityFeed>();
  useEffect(() => {
    if (body || (!user?.handle && !localWatch.length)) return;
    fetchCommunity()
      .then((data) => setActivity(data ?? undefined))
      .catch(() => setActivity(undefined));
  }, [body, user?.handle, localWatch.length]);
  const joinedRef = useRef(joined);
  const hasBodyRef = useRef(Boolean(body));
  useEffect(() => {
    joinedRef.current = joined;
    hasBodyRef.current = Boolean(body);
  });
  const refresh = useCallback(async () => {
    const result = await api();
    try {
      setAnonymous(sessionStorage.getItem("pubbug_anonymous_"+result.handle)==="yes");
    } catch {}
    const account = result as AccountState;
    if (account.handle) {
      const existingSnap = readModSnapshot(account.handle);
      if (existingSnap) {
        setModSnap(existingSnap);
      } else {
        setModSnap(writeModSnapshot(account.handle, account.entries ?? []));
      }
    } else {
      setModSnap(null);
    }
    set(account);
    if (account.handle) joinedRef.current?.(account.handle);
    else if (hasBodyRef.current) count("signup");
  }, []);
  const standalone = !body;
  const quickPost = Boolean(quick);
  const seenKey = user?.handle ? "pubbug_seen_" + user.handle : "pubbug_seen:browser";
  useEffect(() => {
    const sync = () => {
      setLocalWatch(readWatches());
      setLocalDrafts(readLocalDrafts());
    };
    if (standalone) {
      sync();
      window.addEventListener("storage", sync);
      window.addEventListener(watchKey, sync);
    }
    const load = () => { void refresh().catch(() => warn("Could not load your account. Reload to try again.")); };
    const timer = setTimeout(load, 0);
    if (quickPost) window.addEventListener("pubbug-session-change", load);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pubbug-session-change", load);
      window.removeEventListener("storage", sync);
      window.removeEventListener(watchKey, sync);
    };
  }, [refresh, standalone, quickPost]);
  useEffect(() => {
    if (!standalone) return;
    const syncSeen = () => {
      setSeenBefore(readSeen(seenKey));
      if (user?.handle) {
        setModSnap(readModSnapshot(user.handle));
      }
    };
    const timer = setTimeout(syncSeen, 0);
    window.addEventListener("storage", syncSeen);
    window.addEventListener("pubbug_seen_updated", syncSeen);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("storage", syncSeen);
      window.removeEventListener("pubbug_seen_updated", syncSeen);
    };
  }, [standalone, seenKey, user?.handle]);
  async function perform(data: { op: string; [key: string]: unknown }) {
    wait(true);
    quick?.pending(true);
    warn("");
    try {
      const result = await api(data);
      if (["login","register","logout"].includes(data.op)) window.dispatchEvent(new Event("pubbug-session-change"));
      if (standalone && (data.op === "login" || data.op === "register")) {
        const next = new URLSearchParams(location.search).get("next");
        if (next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\")) {
          location.href = next;
          return;
        }
      }
      if (result.number) {
        const paper = submittedPaper(body);
        if (paper) {
          try {
            const list = readWatches();
            if (!list.some((x) => samePaper(x.doi, paper.doi))) {
              storeWatches([{ doi: paper.doi, title: paper.title, created: Date.now() }, ...list]);
            }
            setReceiptWatching(true);
          } catch {}
          if (user?.handle) {
            void api({ op: "watch", as: user.handle, doi: paper.doi, title: paper.title }).catch(() => {});
          }
        }
        record({ number: result.number, sent: JSON.stringify(data.body) });
        submitted?.();
        quick?.posted(result.number, anonymous ? "" : user?.handle || "");
      } else {
        await refresh();
      }
    } catch (e) {
      warn((e as Error).message);
    } finally {
      quick?.pending(false);
      wait(false);
    }
  }
  if (receipt && receipt.sent === JSON.stringify(body)) {
    const paper = submittedPaper(body);
    const bylineText = anonymous ? "Anonymous" : byline(user?.handle || "");
    const isDraft = Boolean(body && "draft" in body);
    const isReview = Boolean(body && !("draft" in body) && !("comment" in body));
    const priorChecks = receiptContext?.priorChecks;
    const priorMatches = receiptContext?.priorMatches;
    const priorNotes = receiptContext?.priorNotes;
    let receiptNote =
      "Published as " +
      bylineText +
      " with an Open · Unverified label. Peers can reproduce or challenge it.";
    if (isReview && body && !("draft" in body) && !("comment" in body)) {
      if (priorChecks === 0) {
        receiptNote =
          "1st independent check on this case — moved off the unreviewed queue. Published as " +
          bylineText +
          ".";
      } else if (body.action === "Verify" && priorMatches !== undefined && priorMatches > 0) {
        receiptNote =
          "Corroborates " +
          priorMatches +
          " prior " +
          (priorMatches === 1 ? "check" : "checks") +
          ". Published as " +
          bylineText +
          ".";
      } else if (body.action === "Challenge" && priorMatches !== undefined && priorMatches > 0) {
        receiptNote =
          "Diverges from " +
          priorMatches +
          " prior " +
          (priorMatches === 1 ? "match" : "matches") +
          " — flags an open disagreement for peers. Published as " +
          bylineText +
          ".";
      } else if (priorChecks !== undefined && priorChecks > 0) {
        receiptNote =
          "Joins " +
          priorChecks +
          " prior " +
          (priorChecks === 1 ? "check" : "checks") +
          " on this case. Published as " +
          bylineText +
          ".";
      }
    } else if (isDraft) {
      const existingCount =
        priorNotes !== undefined || priorChecks !== undefined
          ? (priorNotes ?? 0) + (priorChecks ?? 0)
          : undefined;
      if (existingCount === 0) {
        receiptNote =
          "First report on this paper. Published as " +
          bylineText +
          " (Open · Unverified).";
      } else if (existingCount !== undefined && existingCount > 0) {
        receiptNote =
          "Joins " +
          existingCount +
          " existing " +
          (existingCount === 1 ? "record" : "records") +
          " on this DOI. Published as " +
          bylineText +
          " (Open · Unverified).";
      }
    }
    return (
      <div className="output" role="status">
        <b>Published #{receipt.number} · Open for peer verification</b>
        {(assist || numeric) && (
          <p>
            <a href="/me">
              {isDraft
                ? "Queued for 3-model check — follow the verdict in /me"
                : "Follow your AI review and see feedback"}
            </a>
          </p>
        )}
        <p>{receiptNote}</p>
        {paper && (
          <p>
            {receiptWatching ? "Watching this paper for replies · " : "Not watching this paper · "}
            <button
              type="button"
              className="run"
              onClick={() => {
                try {
                  const list = readWatches();
                  if (receiptWatching) {
                    storeWatches(list.filter((x) => !samePaper(x.doi, paper.doi)));
                    setReceiptWatching(false);
                    if (user?.handle) {
                      void api({ op: "unwatch", as: user.handle, doi: paper.doi }).catch(() => {});
                    }
                  } else {
                    if (!list.some((x) => samePaper(x.doi, paper.doi))) {
                      storeWatches([{ doi: paper.doi, title: paper.title, created: Date.now() }, ...list]);
                    }
                    setReceiptWatching(true);
                    if (user?.handle) {
                      void api({ op: "watch", as: user.handle, doi: paper.doi, title: paper.title }).catch(() => {});
                    }
                  }
                } catch {}
              }}
            >
              {receiptWatching ? "Unwatch" : "Watch paper"}
            </button>
          </p>
        )}
        <div className="actions">
          <a className="cta" href={"/records/" + receipt.number}>View live record</a>
          <a className="run" href="/me">See replies & watched papers</a>
          {receiptContext?.nextHref ? (
            <a href={receiptContext.nextHref}>{receiptContext.nextLabel || "Next open check"}</a>
          ) : (
            <a href="/checks#first=1">Next unreviewed check</a>
          )}
          {paper && <a href={"/feed.xml?doi=" + encodeURIComponent(paper.doi)}>Paper RSS</a>}
          <a href={"/records/" + receipt.number + "/citation"}>Save citation</a>
          {body && !("draft" in body) && (
            <Invite
              question="What do the original sources show?"
              url={
                "https://pubbug.org" +
                (window.location.pathname.startsWith("/cases/") ||
                window.location.pathname.startsWith("/checks/") ||
                window.location.pathname.startsWith("/bug/")
                  ? window.location.pathname
                  : "comment" in body
                    ? paperLink(body.comment.doi)
                    : link(body.finding))
              }
            />
          )}
        </div>
      </div>
    );
  }
  const handle = user?.handle;
  const publications = activity?.updates || [];
  const curatedPublications = activity?.curatedUpdates || [];
  const saved = user?.watchlist ?? [];
  const missingWatches = handle ? localWatch.filter(lw => !saved.some(sw => samePaper(sw.doi, lw.doi))) : [];
  const mine = new Set((user?.entries ?? []).map(e => e.number));
  const papers = mergeWatches(saved,localWatch).map(w=>{
    const account = saved.some(row=>samePaper(row.doi,w.doi));
    const local = localWatch.some(row=>samePaper(row.doi,w.doi));
    const communityUpdates: WatchedUpdateItem[] = publications
      .filter(r => samePaper(r.doi, w.doi) && r.date > w.created)
      .map(r => ({
        key: "u:" + r.number,
        label: r.label,
        url: r.url,
        date: r.date,
        metaText: r.label + " by " + byline(r.handle),
        number: r.number,
      }));
    const curatedUpdates: WatchedUpdateItem[] = curatedPublications
      .filter(r => samePaper(r.doi, w.doi) && r.date > w.created - 86400000)
      .map(r => ({
        key: "c:" + r.id,
        label: r.label,
        url: r.url,
        date: r.date,
        metaText: r.label + " · " + r.sourceLabel,
      }));
    const updates = [...communityUpdates, ...curatedUpdates].toSorted((a,b)=>b.date-a.date);
    return {title:w.title,doi:w.doi,created:w.created,account,local,updates};
  }).toSorted((a,b)=>(b.updates[0]?.date || 0)-(a.updates[0]?.date || 0) || b.created-a.created);
  const unreadModSet = new Set<number>();
  if (handle && modSnap && user?.entries) {
    for (const e of user.entries) {
      const prior = modSnap[String(e.number)];
      if (prior && wasPendingToken(prior) && isSettledEntry(e)) {
        unreadModSet.add(e.number);
      }
    }
  }
  const responseDates = activity && handle ? [
    ...activity.comments
      .filter(e => e.comment.replyTo && mine.has(e.comment.replyTo))
      .map(e => ({ key: "u:" + e.number, date: e.publishedAt || e.created })),
    ...activity.reviews
      .filter(e => e.finding.startsWith("C-") && mine.has(Number(e.finding.slice(2))))
      .map(e => ({ key: "u:" + e.number, date: e.publishedAt || e.created })),
  ].filter(e => !mine.has(Number(e.key.slice(2)))) : [];
  const watchedDates = papers.flatMap(w =>
    w.updates
      .filter(r => r.number === undefined || !mine.has(r.number))
      .map(r => ({ key: r.key, date: r.date })),
  );
  const allUpdateDates = [...new Map([...responseDates, ...watchedDates].map(item => [item.key, item.date])).values()];
  const unreadCount = allUpdateDates.filter(d => d > seenBefore).length + unreadModSet.size;
  const visiblePapers = unreadOnly ? papers.filter(w => w.updates.some(r => r.date > seenBefore)) : papers;
  function markAllRead() {
    const latest = Math.max(seenBefore, ...allUpdateDates);
    try {
      localStorage.setItem(seenKey, String(latest));
    } catch {}
    if (handle && user?.entries) {
      setModSnap(writeModSnapshot(handle, user.entries));
    }
    setSeenBefore(latest);
    setUnreadOnly(false);
    window.dispatchEvent(new Event("pubbug_seen_updated"));
  }
  async function promoteWatches() {
    if (!handle || !missingWatches.length) return;
    wait(true);
    warn("");
    try {
      let failed = 0;
      for (const w of missingWatches) {
        try {
          await api({ op: "watch", as: handle, doi: w.doi, title: w.title });
        } catch {
          failed += 1;
        }
      }
      await refresh();
      if (failed) warn(`Could not save ${failed} ${failed === 1 ? "watch" : "watches"} to your account.`);
    } finally {
      wait(false);
    }
  }
  if (quick && body && handle) return (
    <div className="thread-send">
      <label>
        <input type="checkbox" checked={anonymous} disabled={busy} onChange={event => {
          setAnonymous(event.target.checked);
          try { sessionStorage.setItem("pubbug_anonymous_" + handle, event.target.checked ? "yes" : "no"); } catch {}
        }}/>
        Publish anonymously
      </label>
      <button type="button" className="cta" disabled={busy} onClick={() => perform({
        op: anonymous ? "submitAnonymous" : "submit", consent: true, aiReview: false, numeric: false, body, as: handle
      })}>{busy ? "Posting…" : quick.label}</button>
      <small>{anonymous ? "Public as Anonymous. PubBug keeps the account link." : "Public as @" + handle} · Appears immediately as unverified. PubBug sends public evidence to OpenAI for review without account details. Remove identifying details from the text and links. <a href="/privacy#byline" target="_blank" rel="noreferrer">Privacy</a> · <a href="/moderation" target="_blank" rel="noreferrer">How review works</a></small>
      {error && <p role="alert">{error}</p>}
    </div>
  );
  const published = user?.entries.some(e => e.status === "published" && !e.anonymous);
  return (
    <section className={body ? "account" : "account account-standalone"}>
      {!body && localDrafts.length > 0 && (
        <section className="section-block">
          <h2>Resume private checks</h2>
          <p>Stored only in this browser. Nothing here is shared unless you submit it.</p>
          <div className="actions">
            {localDrafts.map((d) => (
              <a key={d.key} className="run" href={d.href}>
                {d.label} ({d.summary}) →
              </a>
            ))}
          </div>
        </section>
      )}
      {!body && papers.length > 0 && (
        <section className="section-block">
          <h2>Watched papers</h2>
          {!handle && <p>Saved on this browser. Recent responses appear under each paper.</p>}
          <div className="actions">
            <a className="run" href={"/feed.xml?dois=" + encodeURIComponent(papers.map(w => w.doi).join(","))}>
              Personal RSS feed
            </a>
            {unreadCount > 0 && (
              <>
                <button
                  type="button"
                  className="run"
                  aria-pressed={unreadOnly}
                  onClick={() => setUnreadOnly(!unreadOnly)}
                >
                  {unreadOnly ? "Show all updates" : `Unread only (${unreadCount})`}
                </button>
                <button type="button" className="run" onClick={markAllRead}>
                  Mark updates as read
                </button>
              </>
            )}
            {handle && missingWatches.length > 0 && (
              <button type="button" className="cta" disabled={busy} onClick={() => void promoteWatches()}>
                Save {missingWatches.length} browser {missingWatches.length === 1 ? "watch" : "watches"} to account
              </button>
            )}
          </div>
          {unreadOnly && visiblePapers.length === 0 && (
            <p>No unread updates on your watched papers.</p>
          )}
          {visiblePapers.map(
            (w) => {
              const shownUpdates = unreadOnly ? w.updates.filter(r => r.date > seenBefore) : w.updates.slice(0, 5);
              return (
              <article key={w.doi} className="card">
                <div className="meta">
                  {w.account ? w.local ? "Account and browser" : "Account" : "This browser"} · <code>{w.doi}</code> ·{" "}
                  {new Date(w.created).toLocaleDateString()}
                </div>
                <h3>
                  <a href={paperLink(w.doi)}>{w.title}</a>
                </h3>
                <div className="actions">
                  {shownUpdates.map(r => (
                    <a key={r.key} href={r.url}>
                      {r.date > seenBefore && <><span className="pill pill-verified">New</span>{" "}</>}
                      {new Date(r.date).toLocaleDateString()} · {r.metaText}
                    </a>
                  ))}
                  <a href={paperLink(w.doi)}>View paper</a>
                  <a
                    href={"/feed.xml?doi=" + encodeURIComponent(w.doi)}
                  >
                    RSS
                  </a>
                  <button
                    type="button"
                    className="run"
                    disabled={busy}
                    onClick={() => {
                      if (handle && w.account) {
                        void perform({
                          op: "unwatch",
                          as: handle,
                          doi: w.doi,
                        });
                      } else {
                        try {
                          storeWatches(readWatches().filter(x=>!samePaper(x.doi,w.doi)));
                        } catch { warn("Could not remove the paper from this browser."); }
                      }
                    }}
                  >
                    {w.account && w.local ? "Unwatch on account" : "Unwatch"}
                  </button>
                </div>
              </article>
              );
            },
          )}
        </section>
      )}
      {!user ? (
        !error && <p>Loading account…</p>
      ) : !handle ? (
        <form
          id={quick ? "account-signin-" + pwId : "account-signin"}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void perform({
              op: login ? "login" : "register",
              invited: new URLSearchParams(location.search).get("via")==="invite" || invited(),
              handle: f.get("handle"),
              password: f.get("password"),
            });
          }}
        >
          <h3>{login ? "Sign in to PubBug" : quick ? "Choose a name to join in" : "Choose a public name"}</h3>
          <p>
            {login
              ? "Use your PubBug name and password."
              : quick ? "No email needed. Save your password. There’s no email reset." : "You can publish anonymously or use a pseudonym. No email or external account needed. Save your password in a password manager. There's no email reset."}
          </p>
          {quick && <p>Creating an account or signing in won’t post your draft. Next, choose a public name or “Anonymous”. PubBug keeps the account link. <a href="/privacy" target="_blank" rel="noreferrer">Privacy when posting</a></p>}
          <div className="credentials">
            <div className="field-group">
              <label>
                PubBug name
                <input
                  required
                  autoCapitalize="none"
                  autoComplete="username"
                  name="handle"
                  ref={nameInput}
                  pattern="[A-Za-z][A-Za-z0-9\-]{2,23}"
                  title="Start with a letter, then use letters, numbers or hyphens."
                  placeholder="e.g. datafinch"
                  maxLength={24}
                />
              </label>
              {!login && <button className="run" disabled={busy} type="button" onClick={suggestName}>Suggest a pseudonym</button>}
            </div>
            <div className="field-group">
              <label htmlFor={pwId}>Password</label>
              <div className="password-row">
                <input
                  id={pwId}
                  required
                  type={showPassword ? "text" : "password"}
                  name="password"
                  minLength={12}
                  maxLength={128}
                  placeholder="At least 12 characters"
                  autoComplete={login ? "current-password" : "new-password"}
                />
                <button
                  type="button"
                  className="run"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>
          </div>
          <div className="actions">
            <button disabled={busy}>
              {login ? "Sign in" : "Create account"}
            </button>
            <button
              type="button"
              className="run"
              disabled={busy}
              onClick={() => {
                switchMode(!login);
                warn("");
              }}
            >
              {login ? "Create an account" : "Already joined? Sign in"}
            </button>
          </div>
          {body && (
            <small>
              Signing in keeps your draft on this page. You'll confirm before submitting.
            </small>
          )}
        </form>
      ) : (
        <>
          <div className="actions">
            <b>@{handle}</b>
            <a href="/me">My work</a>
            <button
              type="button"
              className="run"
              disabled={busy}
              onClick={() => perform({ op: "logout" })}
            >
              Sign out
            </button>
          </div>
          {body ? (
            <>
              <label className="attest">
                <input type="checkbox" checked={anonymous} disabled={busy} onChange={e=>{
                  setAnonymous(e.target.checked);
                  try { sessionStorage.setItem("pubbug_anonymous_"+handle,e.target.checked?"yes":"no"); } catch {}
                }} />
                Publish anonymously
              </label>
              <p>
                Public byline · <b>{anonymous ? "Anonymous" : byline(handle)}</b>.{" "}
                {anonymous && "Your profile won't link to this post. PubBug keeps your account linked privately for peer review. "}
                Your submission appears immediately as Open · Unverified. Readers can check it or challenge it. PubBug checks public posts with AI after publication. We send the public evidence to OpenAI without your account details. Remove private details and claims about intent before you submit.
              </p>
              {numeric ? <p>PubBug sends the statement to OpenAI and may also send it to Anthropic, without your account name. If the workbook and calculation match and all three reviewers agree, PubBug may label this check <a href="/moderation">AI reviewed</a>.</p> :
              <label className="attest"><input type="checkbox" checked={assist} onChange={e=>allow(e.target.checked)}/>Request additional AI feedback. PubBug sends your submission to OpenAI and may also send it to Anthropic, without your account name. Only people vote on your report.</label>}
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  perform({ op: anonymous ? "submitAnonymous" : "submit", consent: true, aiReview:numeric || assist, numeric, body, as: handle })
                }
              >
                {busy
                  ? "Sending…"
                  : "draft" in body
                    ? "Submit report"
                    : "comment" in body
                      ? "Submit comment"
                      : body.action === "Verify"
                        ? "Submit verification"
                        : "Submit challenge"}
              </button>
            </>
          ) : (
            <>
              <div className="actions">
                <a href="/contribute">Report a finding</a>
                <a href="/screen">Screen references</a>
                <a href="/community">Verify or challenge findings</a>
                {published && <a href={"/people/" + handle}>Public profile</a>}
              </div>
              <a href="/review">
                {user.qualified
                  ? "Open moderation queue"
                  : "Review moderator responsibilities"}{" "}
              </a>
              <details>
                <summary>Public ORCID iD{user.orcid ? " · " + user.orcid : " (optional)"}</summary>
                <p>Linking an ORCID iD can reveal your identity. It will appear as self-reported on your profile after a named publication. Clear the field and save to remove it.</p>
                <form onSubmit={e => {
                  e.preventDefault();
                  void perform({op:"profile",as:handle,orcid:String(new FormData(e.currentTarget).get("orcid")).trim().toUpperCase()});
                }}>
                  <label>ORCID iD<input name="orcid" key={user.orcid} defaultValue={user.orcid} maxLength={19} placeholder="0000-0000-0000-000X" /></label>
                  <button disabled={busy}>Save profile</button>
                </form>
              </details>
              {activity && (
                <Responses
                  activity={activity}
                  user={user}
                  seenBefore={seenBefore}
                  unreadOnly={unreadOnly}
                  unreadCount={papers.length === 0 ? unreadCount : 0}
                  onToggleUnread={() => setUnreadOnly(!unreadOnly)}
                  onMarkRead={markAllRead}
                />
              )}
              {(() => {
                const entries = user.entries;
                if (!entries.length) return null;
                let reportCount = 0;
                let verifyCount = 0;
                let challengeCount = 0;
                let noteCount = 0;
                let awaitingSecond = 0;
                let splitCount = 0;
                let assessedCount = 0;
                let declinedCount = 0;
                const firstDeclined = entries.find(e => e.status === "declined");
                for (const e of entries) {
                  if (e.draft) {
                    reportCount += 1;
                    if (e.status === "published") {
                      const hasExternalReview = activity
                        ? activity.reviews.some(r => r.finding === "C-" + e.number && !mine.has(r.number))
                        : (e.votes || 0) > 0;
                      if (!hasExternalReview) awaitingSecond += 1;
                    }
                  } else if (e.comment) {
                    if (e.comment.outcome === "Verify") verifyCount += 1;
                    else if (e.comment.outcome === "Challenge") challengeCount += 1;
                    else noteCount += 1;
                  } else if (e.action === "Verify") {
                    verifyCount += 1;
                  } else {
                    challengeCount += 1;
                  }
                  if (e.split) splitCount += 1;
                  if (
                    e.reviewLabel === "Human reviewed" ||
                    e.reviewLabel === "AI reviewed" ||
                    e.reviewLabel === "Independently reproduced by humans"
                  ) {
                    assessedCount += 1;
                  }
                  if (e.status === "declined") {
                    declinedCount += 1;
                  }
                }
                const mixParts = [
                  reportCount ? `${reportCount} ${reportCount === 1 ? "report" : "reports"}` : "",
                  verifyCount ? `${verifyCount} ${verifyCount === 1 ? "reproduction" : "reproductions"}` : "",
                  challengeCount ? `${challengeCount} ${challengeCount === 1 ? "challenge" : "challenges"}` : "",
                  noteCount ? `${noteCount} ${noteCount === 1 ? "note" : "notes"}` : "",
                ].filter(Boolean);
                const stateParts = [
                  awaitingSecond ? `${awaitingSecond} awaiting 2nd check` : "",
                  splitCount ? `${splitCount} split peer review` : "",
                  assessedCount ? `${assessedCount} assessed` : "",
                  declinedCount ? `${declinedCount} declined` : "",
                ].filter(Boolean);
                return (
                  <section className="card" aria-label="Your calibration summary">
                    <h2 style={{ marginTop: 0, fontSize: 18 }}>Your calibration summary</h2>
                    <p style={{ marginBottom: 6 }}>
                      Private to your account. {mixParts.join(" · ") || "No contributions yet."}
                    </p>
                    <p style={{ marginTop: 0 }}>
                      {stateParts.length ? stateParts.join(" · ") : "No pending checks or disagreements."}
                      {unreadModSet.size > 0 && ` · ${unreadModSet.size} new ${unreadModSet.size === 1 ? "verdict" : "verdicts"}`}
                    </p>
                    <div className="actions">
                      {responseDates.length > 0 ? (
                        <a href="#responses">Review replies →</a>
                      ) : (
                        <a href="/checks#first=1">Next unreviewed check →</a>
                      )}
                      {unreadModSet.size > 0 && papers.length === 0 && responseDates.length === 0 && (
                        <button type="button" className="run" onClick={markAllRead}>
                          Mark verdicts as read
                        </button>
                      )}
                      {firstDeclined && (
                        <button type="button" className="run" onClick={() => editAndResubmit(firstDeclined)}>
                          Edit & resubmit declined item
                        </button>
                      )}
                    </div>
                  </section>
                );
              })()}
              <h2 id="submission-history">Submission history</h2>
              {!user.entries.length && (
                <p>
                  Your reports, comments, verifications and challenges will
                  appear here.
                </p>
              )}
              {user.entries.map((e) => (
                <article key={e.number} className="card">
                  <div className="meta">
                    {unreadModSet.has(e.number) && <><span className="pill pill-verified">New</span>{" "}</>}
                    #{e.number} · {e.anonymous && "Anonymous · "}{new Date(e.created).toLocaleDateString()} ·{" "}
                    {e.status === "declined"
                      ? "Declined"
                      : e.split
                        ? "Live · Split peer review"
                        : e.reviewLabel || "Published"}
                  </div>
                  <Assessment entry={e}/>
                  {e.reasons?.map((r) => (
                    <p key={r}>{reasons[r as keyof typeof reasons]}</p>
                  ))}
                  <h3>
                    {e.draft
                      ? e.draft.meta?.paperTitle || e.draft.doi
                      : e.comment
                        ? (commentKinds[e.comment.kind] || "Comment") +
                          " · " +
                          (e.comment.meta?.paperTitle || e.comment.doi)
                        : (e.action === "Verify"
                            ? "Verification"
                            : "Challenge") +
                          " · " +
                          e.finding}
                  </h3>
                  {e.draft ? (
                    <>
                      <p>
                        {e.draft.location} · {e.draft.excerpt}
                      </p>
                      <p>{e.draft.assumption}</p>
                      <code>
                        {e.draft.proof.method} (
                        {e.draft.proof.inputs.join(", ")}){" "}
                        {e.draft.proof.operator} {e.draft.proof.reported}
                      </code>
                    </>
                  ) : e.comment ? (
                    <>
                      <p>
                        <b>{e.comment.location}</b> · {e.comment.doi}
                      </p>
                      <p>{e.comment.body}</p>
                    </>
                  ) : (
                    <>
                      <p>{e.independentCalculation}</p>
                      <p>{e.evidence}</p>
                    </>
                  )}
                  <div className="actions">
                    {(e.finding || e.status === "published") && (
                      <a
                        href={
                          e.comment
                            ? paperLink(e.comment.doi) + "#comment-" + e.number
                            : link(e.finding || "C-" + e.number)
                        }
                      >
                        {e.comment ? "View discussion" : "View finding"}
                      </a>
                    )}
                    {e.status === "published" && (
                      <Invite
                        question="What do the original sources show?"
                        url={
                          "https://pubbug.org/records/" + e.number
                        }
                      />
                    )}
                    {e.status !== "declined" && (e.votes || 0) === 0 && (
                      <button
                        type="button"
                        className="run"
                        disabled={busy}
                        onClick={() =>
                          perform({
                            op: "withdraw",
                            as: handle,
                            number: e.number,
                          })
                        }
                      >
                        Withdraw
                      </button>
                    )}
                    {e.status === "declined" && (
                      <button
                        type="button"
                        className="run"
                        disabled={busy}
                        onClick={() => editAndResubmit(e)}
                      >
                        Edit & resubmit
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function Responses({
  activity,
  user,
  seenBefore,
  unreadOnly,
  unreadCount,
  onToggleUnread,
  onMarkRead,
}: {
  activity: CommunityFeed;
  user: AccountState;
  seenBefore: number;
  unreadOnly: boolean;
  unreadCount: number;
  onToggleUnread: () => void;
  onMarkRead: () => void;
}) {
  const mine = new Set(user.entries.map(e=>e.number));
  const comments = new Set(
    user.entries.filter((e) => e.comment).map((e) => e.number),
  );
  const reports = new Set(
    user.entries.filter((e) => e.draft).map((e) => "C-" + e.number),
  );
  const responses = [
    ...activity.comments
      .filter((e) => e.comment.replyTo && mine.has(e.comment.replyTo))
      .map((e) => ({
        number: e.number,
        handle: e.handle,
        created: e.publishedAt || e.created,
        url: paperLink(e.comment.doi) + "#comment-" + e.number,
        label: comments.has(e.comment.replyTo ?? 0) ? "replied to your comment" : "commented on your record",
      })),
    ...activity.reviews
      .filter((e) => reports.has(e.finding))
      .map((e) => ({
        number: e.number,
        handle: e.handle,
        created: e.publishedAt || e.created,
        url: link(e.finding) + "#review-" + e.number,
        label: "reviewed your finding",
      })),
  ]
    .filter((e) => !mine.has(e.number))
    .toSorted((a, b) => b.created - a.created);
  const shown = unreadOnly ? responses.filter(e => e.created > seenBefore) : responses;
  if (!responses.length) return null;
  return (
    <section id="responses" className="check-call">
      <h2>Replies to your work</h2>
      {unreadCount > 0 && (
        <div className="actions">
          <button type="button" className="run" aria-pressed={unreadOnly} onClick={onToggleUnread}>
            {unreadOnly ? "Show all updates" : `Unread only (${unreadCount})`}
          </button>
          <button type="button" className="run" onClick={onMarkRead}>
            Mark updates as read
          </button>
        </div>
      )}
      {shown.length === 0 && <p>No unread replies.</p>}
      {shown.map((e) => (
        <p key={e.number}>
          {e.created > seenBefore && <><span className="pill pill-verified">New</span>{" "}</>}
          <a href={e.url}>
            {byline(e.handle)} {e.label}
          </a>{" "}
          · {new Date(e.created).toLocaleDateString()}
        </p>
      ))}
    </section>
  );
}
