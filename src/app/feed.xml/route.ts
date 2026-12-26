import { leads } from "@/lib/checks";
import type { NextRequest } from "next/server";
import { unifiedCases, type UnifiedCase } from "@/lib/ledger";
import { items } from "@/lib/registry";
import { community } from "@/lib/store";
import { methods, normalizeIdentifier } from "@/lib/proof";
import { byline } from "@/lib/community";
import { records } from "@/lib/challenge";
import { discussionIndex } from "@/lib/domain/discussion-search";
import { postItem, publisherFeed, rssItem, xml } from "@/lib/domain/discussion-rss";

type CommunityData = NonNullable<Awaited<ReturnType<typeof community>>>;

const DEFAULT_FEED_TTL_MS = 60_000;
const defaultFeedCache = new WeakMap<CommunityData, { body: string; builtAt: number }>();

const RSS_CACHED_HEADERS = {
  "Content-Type": "application/rss+xml; charset=utf-8",
  "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
} as const;

const toUtcDate = (raw?: string | number | null): string => {
  if (typeof raw === "number") {
    if (Number.isFinite(raw) && raw > 1000 && raw < 3000) {
      return new Date(Date.UTC(raw, 0, 1)).toUTCString();
    }
    return "";
  }
  if (!raw) return "";
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toUTCString() : "";
};

const caseDate = (c?: UnifiedCase, fallbackYear?: number): string => {
  if (c) {
    const candidates = [
      c.editorialUpdate?.date,
      c.correspondence?.lastEventDate,
      ...(c.journalEvents || []).map((e) => e.date),
      c.publishedAt,
    ]
      .filter((v): v is string => Boolean(v))
      .map((v) => Date.parse(v))
      .filter((ms) => Number.isFinite(ms));
    if (candidates.length > 0) {
      return new Date(Math.max(...candidates)).toUTCString();
    }
    const yearDate = toUtcDate(c.year);
    if (yearDate) return yearDate;
  }
  return toUtcDate(fallbackYear);
};

const caseRevision = (c?: UnifiedCase): string => {
  if (!c) return "";
  const parts = [
    c.status,
    c.claimRevisionHash ? c.claimRevisionHash.slice(0, 12) : "",
    c.editorialUpdate?.date || "",
    c.correspondence?.lastEventDate || "",
    c.journalEvents?.length ? "ev" + c.journalEvents.length : "",
    c.response ? "reply" : "",
    c.revisionNote ? "rev" : "",
  ].filter(Boolean);
  return parts.join(":");
};

const guidTag = (url: string, rev?: string): string =>
  rev
    ? `<guid isPermaLink="false">${xml(url + "#" + rev)}</guid>`
    : `<guid>${xml(url)}</guid>`;

const pubDateTag = (date: string): string =>
  date ? `<pubDate>${date}</pubDate>` : "";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const doiFilter = req.nextUrl.searchParams.get("doi");
  const doisFilter = req.nextUrl.searchParams.get("dois");
  const journalFilter = req.nextUrl.searchParams.get("journal");
  const groupFilter = req.nextUrl.searchParams.get("group");

  const doiSet = new Set<string>();
  if (doiFilter) {
    const n = normalizeIdentifier(doiFilter).toLowerCase();
    if (n) doiSet.add(n);
  }
  if (doisFilter) {
    for (const raw of doisFilter.split(",")) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const n = normalizeIdentifier(trimmed).toLowerCase();
      if (n) doiSet.add(n);
      if (doiSet.size >= 100) break;
    }
  }

  const normJournal = journalFilter ? journalFilter.trim().toLowerCase() : "";
  const normGroup = groupFilter ? groupFilter.trim().toLowerCase() : "";
  const isDefaultUnfiltered =
    !doiFilter && !doisFilter && !journalFilter && !groupFilter;

  const communityData = await community().catch(() => null);

  if (isDefaultUnfiltered && communityData) {
    const cached = defaultFeedCache.get(communityData);
    if (cached && Date.now() - cached.builtAt < DEFAULT_FEED_TTL_MS) {
      return new Response(cached.body, { headers: RSS_CACHED_HEADERS });
    }
  }

  const matchesId = (doi: string, pmid?: string, pmcid?: string) => {
    if (doiSet.size === 0) return true;
    if (doi && doiSet.has(normalizeIdentifier(doi).toLowerCase())) return true;
    if (pmid) {
      const lower = pmid.toLowerCase();
      if (doiSet.has(lower) || doiSet.has("pmid:" + lower)) return true;
    }
    if (pmcid && doiSet.has(pmcid.toLowerCase())) return true;
    return false;
  };
  const matchesJournal = (journal: string) =>
    !normJournal || journal.toLowerCase().includes(normJournal);
  const matchesGroup = (group: string) =>
    !normGroup || group.toLowerCase() === normGroup;

  const notices =
    normGroup || process.env.PUBBUG_LIVE === "0" || doiSet.size === 0
      ? { items: [], incomplete: false }
      : publisherFeed(doiSet, normJournal);
  const allCases = unifiedCases(communityData);
  const caseByKey = new Map<string, UnifiedCase>();
  const groupsByDoi = new Map<string, Set<string>>();
  for (const c of allCases) {
    caseByKey.set(c.caseId, c);
    caseByKey.set(c.slug, c);
    if (c.pbId) caseByKey.set(c.pbId, c);
    const key = normalizeIdentifier(c.doi).toLowerCase();
    const set = groupsByDoi.get(key) ?? new Set<string>();
    set.add(c.group.toLowerCase());
    groupsByDoi.set(key, set);
  }
  const seenCaseIds = new Set<string>();

  const communityLinks = (communityData?.queue || [])
    .filter(({ draft, status }) => {
      if (status !== "published") return false;
      if (!matchesGroup("Community")) return false;
      if (!matchesId(draft.doi, draft.meta?.pmid, draft.meta?.pmcid)) {
        return false;
      }
      if (!matchesJournal(draft.meta?.journal || "")) return false;
      return true;
    })
    .map(({ number, handle, anonymous, created, publishedAt, draft }) => {
      const id = "C-" + number;
      const matched = caseByKey.get(id);
      if (matched) seenCaseIds.add(matched.caseId);
      const url = "https://pubbug.org/cases/" + id;
      const cat = methods[draft.proof.method][0];
      const title = cat + " · " + (draft.meta?.paperTitle || draft.doi);
      const rev = caseRevision(matched);
      return `<item><title>${xml(title)}</title><link>${url}</link>${guidTag(url, rev)}<pubDate>${new Date(publishedAt ?? created).toUTCString()}</pubDate><description>${xml([draft.doi, draft.location, draft.excerpt, draft.assumption, "Reported by " + byline(anonymous ? "" : handle)].join(" · "))}</description></item>`;
    });

  const now = Date.now();
  const publicPosts = communityData
    ? records(communityData).filter((row) => !row.entry.draft)
    : [];
  const commentLinks = discussionIndex(publicPosts, allCases, now)
    .filter((post) => {
      if (
        normGroup &&
        !groupsByDoi.get(normalizeIdentifier(post.doi).toLowerCase())?.has(normGroup)
      ) {
        return false;
      }
      if (!matchesJournal(post.journal)) return false;
      return (
        !doiSet.size ||
        post.identifiers
          .split(" ")
          .some((id) => doiSet.has(id) || doiSet.has(id.replace(/^pmid:/, "")))
      );
    })
    .map((post) => postItem(post));

  const journalLinks = allCases
    .filter(
      (c) =>
        matchesGroup(c.group) &&
        matchesId(c.doi, c.pmid, c.pmcid) &&
        matchesJournal(c.journal),
    )
    .flatMap((c) =>
      (c.journalEvents || []).map((event) =>
        rssItem(
          c.canonicalUrl,
          event.kind + " · " + c.paperTitle,
          event.detail,
          Date.parse(event.date),
          [c.caseId, event.kind, event.date, event.revision].join("/"),
        ),
      ),
    );

  const curatedLinks = [...items]
    .filter((c) => {
      const matched = caseByKey.get(c.id);
      if (!matchesGroup(matched?.group || "Statistics")) return false;
      if (!matchesId(c.doi, c.pmid || matched?.pmid, c.pmcid || matched?.pmcid)) {
        return false;
      }
      if (!matchesJournal(c.journal)) return false;
      return true;
    })
    .toSorted((a, b) => b.id.localeCompare(a.id))
    .map((c) => {
      const matched = caseByKey.get(c.id);
      if (matched) seenCaseIds.add(matched.caseId);
      const url = "https://pubbug.org/cases/" + c.id;
      const date = caseDate(matched, c.year);
      const rev = caseRevision(matched);
      return `<item><title>${xml(c.title)}</title><link>${url}</link>${guidTag(url, rev)}${pubDateTag(date)}<description>${xml([c.paperTitle, c.location, c.excerpt, c.assumption, c.question].join(" · "))}</description></item>`;
    });

  const questions = leads
    .filter((c) => {
      const matched = caseByKey.get(c.slug);
      if (!matchesGroup(matched?.group || c.group)) return false;
      if (!matchesId(c.doi, matched?.pmid, matched?.pmcid)) return false;
      if (!matchesJournal(c.journal)) return false;
      return true;
    })
    .map((c) => {
      const matched = caseByKey.get(c.slug);
      if (matched) seenCaseIds.add(matched.caseId);
      const url = "https://pubbug.org/cases/" + c.slug;
      const date = caseDate(matched, c.year);
      const rev = caseRevision(matched);
      return `<item><title>Open check · ${xml(c.question)}</title><link>${url}</link>${guidTag(url, rev)}${pubDateTag(date)}<description>${xml(c.location + " · " + c.steps)}</description></item>`;
    });

  const ledgerLinks = allCases
    .filter((c) => {
      if (seenCaseIds.has(c.caseId)) return false;
      if (c.origin !== "bunsen") return false;
      if (!matchesGroup(c.group)) return false;
      if (!matchesId(c.doi, c.pmid, c.pmcid)) return false;
      if (!matchesJournal(c.journal)) return false;
      return true;
    })
    .map((c) => {
      const url = c.canonicalUrl || "https://pubbug.org" + c.canonicalPath;
      const date = caseDate(c, c.year);
      const rev = caseRevision(c);
      const desc = [c.paperTitle, c.location, c.summary || c.question]
        .filter(Boolean)
        .join(" · ");
      return `<item><title>${xml(c.title)}</title><link>${url}</link>${guidTag(url, rev)}${pubDateTag(date)}<description>${xml(desc)}</description></item>`;
    });

  const feedTitle = doiFilter
    ? "PubBug · " + doiFilter
    : groupFilter
      ? "PubBug · " + groupFilter
      : doisFilter && doiSet.size > 0
        ? "PubBug · " +
          doiSet.size +
          " watched " +
          (doiSet.size === 1 ? "paper" : "papers")
        : journalFilter
          ? "PubBug · " + journalFilter
          : "PubBug findings & discussion";

  const publisher = await notices;
  const entries = [
    ...commentLinks,
    ...publisher.items,
    ...journalLinks,
    ...communityLinks,
    ...questions,
    ...curatedLinks,
    ...ledgerLinks,
  ];
  const missing = [
    !communityData && "public posts",
    publisher.incomplete && "publisher notices",
  ].filter(Boolean);
  if (missing.length && !entries.length) {
    return new Response("Updates are temporarily unavailable. Please try again.", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "60" },
    });
  }
  const caution = missing.length
    ? " Some " + missing.join(" and ") + " may be missing. Try again shortly."
    : "";
  const querySuffix = req.nextUrl.searchParams.toString();
  const selfHref = querySuffix
    ? "https://pubbug.org/feed.xml?" + querySuffix
    : "https://pubbug.org/feed.xml";
  const lastBuildDate = new Date(now).toUTCString();
  const body = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${xml(feedTitle)}</title><link>https://pubbug.org/</link><atom:link href="${xml(selfHref)}" rel="self" type="application/rss+xml" /><description>Reproducible calculations and post-publication peer review on PubBug${caution}</description><lastBuildDate>${lastBuildDate}</lastBuildDate>${entries.join("")}</channel></rss>`;

  if (isDefaultUnfiltered && communityData && missing.length === 0) {
    defaultFeedCache.set(communityData, { body, builtAt: now });
  }

  return new Response(body, {
    headers: missing.length
      ? {
          "Content-Type": "application/rss+xml; charset=utf-8",
          "Cache-Control": "no-store",
        }
      : RSS_CACHED_HEADERS,
  });
}
