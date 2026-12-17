import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  buildPaperRecord,
  buildSharedSourceIndex,
  NO_LINKED_NOTICE_SCOPE_NOTE,
  parsePaperSlugId,
  renderPaperAgentBrief,
} from "@/lib/domain";
import { fetchPaperDossier } from "@/lib/forensics/paper-fetch";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ paperId: string }> },
) {
  const { paperId } = await context.params;
  const raw = decodeURIComponent(paperId || "").replace(/\.json$/i, "").trim();
  const format = req.nextUrl.searchParams.get("format");
  const liveParam = req.nextUrl.searchParams.get("live");

  if (!raw) {
    return NextResponse.json(
      { error: "Missing paper identifier." },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  const comm = await community().catch(() => null);
  const cases = unifiedCases(comm);
  const sharedIndex = buildSharedSourceIndex(cases);

  let record = buildPaperRecord({
    queryId: raw,
    cases,
    comm,
    sharedIndex,
  });

  const allowNetwork =
    process.env.PUBBUG_LIVE !== "0" && liveParam !== "0";

  if (allowNetwork && (liveParam === "1" || !record)) {
    const parsed = parsePaperSlugId(raw);
    const lookupKey =
      record?.work.doi || parsed?.normalizedQuery || (parsed ? undefined : raw);
    if (lookupKey) {
      const liveDossier = await fetchPaperDossier(lookupKey).catch(() => null);
      if (liveDossier) {
        record = buildPaperRecord({
          queryId: record ? record.work.doi : lookupKey,
          cases,
          comm,
          sharedIndex,
          liveDossier,
        });
      }
    }
  }

  if (!record) {
    const body = {
      schema: "pubbug.paper.record.v1",
      record: false,
      query: raw,
      error: "No PubBug record exists for this identifier.",
      scope_note: NO_LINKED_NOTICE_SCOPE_NOTE,
      next_steps: [
        "A 404 says nothing about the paper, good or bad.",
        "Check Crossref and PubMed directly for official corrections, expressions of concern, and retractions.",
        "Run POST https://pubbug.org/api/audit with the DOI, PMID, or arXiv ID to run PubBug's deterministic forensic scan.",
      ],
      research_guide: "https://pubbug.org/research.txt",
    };
    if (format === "txt") {
      return new Response(
        `PUBBUG PAPER BRIEF: NOT FOUND (${raw})\n\n${NO_LINKED_NOTICE_SCOPE_NOTE}\nCheck Crossref and PubMed yourself, or run POST https://pubbug.org/api/audit.\nResearch guide: https://pubbug.org/research.txt\n`,
        {
          status: 404,
          headers: {
            ...CORS_HEADERS,
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, s-maxage=60",
          },
        },
      );
    }
    return NextResponse.json(body, {
      status: 404,
      headers: {
        ...CORS_HEADERS,
        "Cache-Control": "public, s-maxage=60",
      },
    });
  }

  if (format === "txt") {
    return new Response(renderPaperAgentBrief(record), {
      headers: {
        ...CORS_HEADERS,
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, s-maxage=60",
      },
    });
  }

  return NextResponse.json(record, {
    headers: {
      ...CORS_HEADERS,
      "Cache-Control": "public, s-maxage=60",
    },
  });
}
