import { leads } from "@/lib/checks";
import type { NextRequest } from "next/server";
import { items } from "@/lib/registry";
import { community } from "@/lib/store";
import { methods, normalizeIdentifier } from "@/lib/proof";
import { byline, commentKinds, paperLink } from "@/lib/community";

const xml = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const doiFilter = req.nextUrl.searchParams.get("doi");
  const journalFilter = req.nextUrl.searchParams.get("journal");
  const normDoi = doiFilter ? normalizeIdentifier(doiFilter).toLowerCase() : "";
  const normJournal = journalFilter ? journalFilter.trim().toLowerCase() : "";

  const communityData = await community().catch(() => null);

  const communityLinks = (communityData?.queue || [])
    .filter(({ draft }) => {
      if (normDoi && normalizeIdentifier(draft.doi).toLowerCase() !== normDoi)
        return false;
      if (
        normJournal &&
        !(draft.meta?.journal || "").toLowerCase().includes(normJournal)
      )
        return false;
      return true;
    })
    .map(({ number, handle, created, draft }) => {
      const id = "C-" + number;
      const url = "https://pubbug.org/cases/" + id;
      const cat = methods[draft.proof.method][0];
      const title = cat + " · " + (draft.meta?.paperTitle || draft.doi);
      return `<item><title>${xml(title)}</title><link>${url}</link><guid>${url}</guid><pubDate>${new Date(created).toUTCString()}</pubDate><description>${xml([draft.doi, draft.location, draft.excerpt, draft.assumption, "Reported by " + byline(handle)].join(" · "))}</description></item>`;
    });

  const commentLinks = (communityData?.comments || [])
    .filter(({ comment }) => {
      if (normDoi && normalizeIdentifier(comment.doi).toLowerCase() !== normDoi)
        return false;
      if (
        normJournal &&
        !(comment.meta?.journal || "").toLowerCase().includes(normJournal)
      )
        return false;
      return true;
    })
    .map(({ number, handle, created, comment }) => {
      const url =
        "https://pubbug.org" + paperLink(comment.doi) + "#comment-" + number;
      const label = commentKinds[comment.kind] || "Comment";
      const title = label + " · " + (comment.meta?.paperTitle || comment.doi);
      return `<item><title>${xml(title)}</title><link>${url}</link><guid>${url}</guid><pubDate>${new Date(created).toUTCString()}</pubDate><description>${xml([comment.doi, comment.location, comment.body, "By " + byline(handle)].join(" · "))}</description></item>`;
    });

  const curatedLinks = [...items]
    .filter((c) => {
      if (normDoi && normalizeIdentifier(c.doi).toLowerCase() !== normDoi)
        return false;
      if (normJournal && !c.journal.toLowerCase().includes(normJournal))
        return false;
      return true;
    })
    .toSorted((a, b) => b.id.localeCompare(a.id))
    .map((c) => {
      const url = "https://pubbug.org/cases/" + c.id;
      return `<item><title>${xml(c.title)}</title><link>${url}</link><guid>${url}</guid><description>${xml([c.paperTitle, c.location, c.excerpt, c.assumption, c.question].join(" · "))}</description></item>`;
    });

  const questions = leads
    .filter(
      (c) =>
        (!normDoi || c.doi.toLowerCase() === normDoi) &&
        (!normJournal || c.journal.toLowerCase().includes(normJournal)),
    )
    .map(
      (c) =>
        `<item><title>Open check · ${xml(c.question)}</title><link>https://pubbug.org/cases/${c.slug}</link><guid>https://pubbug.org/cases/${c.slug}</guid><description>${xml(c.location + " · " + c.steps)}</description></item>`,
    );

  const feedTitle = doiFilter
    ? "PubBug · " + doiFilter
    : journalFilter
      ? "PubBug · " + journalFilter
      : "PubBug findings & discussion";

  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${xml(feedTitle)}</title><link>https://pubbug.org/</link><description>Reproducible calculations and post-publication peer review on PubBug</description>${[...communityLinks, ...commentLinks, ...questions, ...curatedLinks].join("")}</channel></rss>`,
    {
      headers: {
        "Content-Type": "application/rss+xml; charset=utf-8",
        "Cache-Control": "public, s-maxage=300",
      },
    },
  );
}
