import { records } from "@/lib/challenge";
import type { CuratedUpdate } from "@/lib/community";
import { currentReviewQueue, unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

type CommunitySnapshot = Awaited<ReturnType<typeof community>>;

const curatedUpdatesCache = new WeakMap<CommunitySnapshot, CuratedUpdate[]>();
const inboxJsonCache = new WeakMap<CommunitySnapshot, string>();

function parseEventDate(raw: string | null | undefined): number {
  if (!raw) return 0;
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw + "T23:59:59.999Z" : raw;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : 0;
}

function buildCuratedUpdates(data: CommunitySnapshot): CuratedUpdate[] {
  const cached = curatedUpdatesCache.get(data);
  if (cached) return cached;
  const out: CuratedUpdate[] = [];
  for (const c of unifiedCases(data)) {
    if (c.origin === "community" || !c.doi) continue;
    const latestJournal = c.journalEvents?.length
      ? c.journalEvents.toSorted((a, b) => parseEventDate(b.date) - parseEventDate(a.date))[0]
      : undefined;
    if (c.status === "corrected" || c.status === "retracted") {
      const date = parseEventDate(
        c.correspondence?.lastEventDate ||
          latestJournal?.date ||
          c.editorialUpdate?.date ||
          c.publishedAt ||
          c.publication?.discoveredAt,
      );
      if (date > 0) {
        out.push({
          id: "status:" + c.caseId + ":" + c.status,
          doi: c.doi,
          label: c.status === "retracted" ? "Paper retracted" : "Journal correction published",
          kind: "status",
          url: c.canonicalPath,
          date,
          sourceLabel: c.journal || "Journal notice",
        });
      }
    }
    if (c.editorialUpdate?.date) {
      const date = parseEventDate(c.editorialUpdate.date);
      if (date > 0) {
        out.push({
          id: "editorial:" + c.caseId + ":" + c.editorialUpdate.date,
          doi: c.doi,
          label: "Editorial clarification",
          kind: "editorial",
          url: c.canonicalPath,
          date,
          sourceLabel: "Editorial note",
        });
      }
    }
    if (c.correspondence && c.correspondence.status !== "none" && c.correspondence.lastEventDate) {
      const date = parseEventDate(c.correspondence.lastEventDate);
      if (date > 0) {
        out.push({
          id: "correspondence:" + c.caseId + ":" + c.correspondence.status + ":" + c.correspondence.lastEventDate,
          doi: c.doi,
          label: "Journal correspondence · " + c.correspondence.status,
          kind: "correspondence",
          url: c.canonicalPath,
          date,
          sourceLabel: c.correspondence.office || "Journal office",
        });
      }
    }
    if (latestJournal) {
      const date = parseEventDate(latestJournal.date);
      if (date > 0) {
        out.push({
          id: "journal:" + c.caseId + ":" + latestJournal.revision + ":" + latestJournal.date,
          doi: c.doi,
          label: latestJournal.detail ? latestJournal.kind + " · " + latestJournal.detail : latestJournal.kind,
          kind: "journal",
          url: c.canonicalPath,
          date,
          sourceLabel: c.journal || "Journal record",
        });
      }
    }
  }
  const sorted = out.toSorted((a, b) => b.date - a.date);
  curatedUpdatesCache.set(data, sorted);
  return sorted;
}

function buildInboxJson(data: CommunitySnapshot): string {
  const cached = inboxJsonCache.get(data);
  if (cached) return cached;
  const json = JSON.stringify({
    comments: data.comments.map((c) => ({
      number: c.number,
      status: c.status,
      created: c.created,
      ...(c.publishedAt !== undefined ? { publishedAt: c.publishedAt } : {}),
      comment: {
        doi: c.comment.doi,
        kind: c.comment.kind,
        ...(c.comment.replyTo !== undefined ? { replyTo: c.comment.replyTo } : {}),
        ...(c.comment.caseId !== undefined ? { caseId: c.comment.caseId } : {}),
        ...(c.comment.claimRevisionHash !== undefined
          ? { claimRevisionHash: c.comment.claimRevisionHash }
          : {}),
        ...(c.comment.authorDeclared !== undefined
          ? { authorDeclared: c.comment.authorDeclared }
          : {}),
      },
    })),
    reviews: data.reviews
      .filter((r) => r.finding.startsWith("C-"))
      .map((r) => {
        const item: {
          number: number;
          finding: string;
          created: number;
          publishedAt?: number;
        } = {
          number: r.number,
          finding: r.finding,
          created: r.created,
        };
        if (r.publishedAt !== undefined) item.publishedAt = r.publishedAt;
        return item;
      }),
    updates: records(data).map(({ entry, doi, date }) => ({
      number: entry.number,
      doi,
      date,
    })),
    curatedUpdates: buildCuratedUpdates(data).map(({ id, doi, date }) => ({
      id,
      doi,
      date,
    })),
  });
  inboxJsonCache.set(data, json);
  return json;
}

export async function GET(req?: Request) {
  try {
    const data = await community();
    const mode = req ? new URL(req.url).searchParams.get("mode") : null;
    if (mode === "inbox") {
      return new Response(buildInboxJson(data), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
        },
      });
    }
    return Response.json(
      {
        ...data,
        updates: records(data).map(({ entry, doi, label, url, date }) => ({
          number: entry.number,
          handle: entry.handle,
          doi,
          label,
          url,
          date,
        })),
        curatedUpdates: buildCuratedUpdates(data),
        reviewQueue: currentReviewQueue(data),
      },
      {
        headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120" },
      },
    );
  } catch {
    return Response.json(
      { error: "Community unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
