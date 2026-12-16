import { fetchOpenAlexBatch } from "@/lib/batch";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { parseJsonBody } from "@/lib/guards";
import { byDoi } from "@/lib/registry";
import { leads } from "@/lib/checks";
import { community } from "@/lib/store";
import { methods, normalizeIdentifier } from "@/lib/proof";
import { paperLink } from "@/lib/community";

const LookupPostSchema = z.object({
  identifiers: z.array(z.string()).optional(),
  sourceDoi: z.string().optional(),
  checkRetractions: z.boolean().optional(),
});

export const dynamic = "force-dynamic";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

async function fetchPaperReferences(sourceId: string): Promise<{
  sourceTitle: string;
  sourceDoi: string;
  references: string[];
  total: number;
}> {
  const norm = normalizeIdentifier(sourceId);
  const url = /^PMID:/i.test(norm)
    ? `https://api.openalex.org/works/pmid:${encodeURIComponent(norm.slice(5))}`
    : `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(norm)}`;
  const r = await fetch(url, {
    headers: { "User-Agent": "PubBug/1 (https://pubbug.org)" },
    signal: AbortSignal.timeout(7000),
  });
  if (!r.ok) throw Error("Reference lookup failed");
  const work = (await r.json()) as {
    title?: string;
    doi?: string;
    referenced_works?: string[];
  };
  const refIds = (work.referenced_works || [])
    .slice(0, 100)
    .map((x) => x.replace("https://openalex.org/", ""))
    .filter(Boolean);
  if (!refIds.length) {
    return {
      sourceTitle: work.title || norm,
      sourceDoi: work.doi?.replace("https://doi.org/", "") || norm,
      references: [], total: 0,
    };
  }
  const refChunks: string[][] = [];
  for (let i = 0; i < refIds.length; i += 40)
    refChunks.push(refIds.slice(i, i + 40));
  const dois: string[] = [];
  await Promise.all(
    refChunks.map(async (chunk) => {
      try {
        const res = await fetch(
          `https://api.openalex.org/works?filter=${encodeURIComponent("openalex:" + chunk.join("|"))}&select=doi,ids&per-page=40`,
          {
            headers: { "User-Agent": "PubBug/1 (https://pubbug.org)" },
            signal: AbortSignal.timeout(7000),
          },
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          results?: Array<{ doi?: string; ids?: { pmid?: string } }>;
        };
        for (const item of data.results || []) {
          if (item.doi) dois.push(item.doi.replace("https://doi.org/", ""));
          else if (item.ids?.pmid) {
            const m = item.ids.pmid.match(/(\d{5,9})\/?$/);
            if (m) dois.push("PMID:" + m[1]);
          }
        }
      } catch {}
    }),
  );
  return {
    sourceTitle: work.title || norm,
    sourceDoi: work.doi?.replace("https://doi.org/", "") || norm,
    references: [...new Set(dois)], total: work.referenced_works?.length || 0,
  };
}

async function resolveBatch(
  rawList: string[],
  checkRetractions: boolean,
) {
  const cleaned = [
    ...new Map(
      rawList
        .map((s) => s.trim())
        .filter((s) => s.length >= 4 && s.length <= 200)
        .map((raw) => [normalizeIdentifier(raw).toLowerCase(), raw]),
    ).entries(),
  ].slice(0, 100);

  const normalizedList = cleaned.map(([, raw]) => normalizeIdentifier(raw));
  const [communityData, oaMap] = await Promise.all([
    community().catch(() => null),
    fetchOpenAlexBatch(checkRetractions ? normalizedList : []),
  ]);

  const queue = communityData?.queue || [];
  const reviews = communityData?.reviews || [];
  const comments = communityData?.comments || [];
  const challengedIds = new Set(
    reviews.filter((r) => r.action === "Challenge").map((r) => r.finding),
  );

  return cleaned.map(([key, raw]) => {
    const normalized = normalizeIdentifier(raw);
    const oa = oaMap.get(key);
    const canonicalDoi =
      oa?.doi?.replace("https://doi.org/", "") || normalized;
    const canonicalLower = canonicalDoi.toLowerCase();
    const pmidDigits =
      (key.startsWith("pmid:") ? key.slice(5) : undefined) ||
      oa?.ids?.pmid?.match(/(\d{5,9})\/?$/)?.[1];
    const pmcidLower = oa?.ids?.pmcid
      ?.match(/(PMC\d+)/i)?.[1]
      ?.toLowerCase();

    const curated = [
      ...new Map(
        [
          ...byDoi(normalized),
          ...(canonicalLower !== key ? byDoi(canonicalDoi) : []),
          ...(pmidDigits ? byDoi("PMID:" + pmidDigits) : []),
          ...(pmcidLower ? byDoi(pmcidLower) : []),
        ].map((c) => [c.id, c]),
      ).values(),
    ];

    const commFindings = queue.filter((e) => {
      const d = normalizeIdentifier(e.draft.doi).toLowerCase();
      if (d === key || d === canonicalLower) return true;
      if (pmidDigits && e.draft.meta?.pmid === pmidDigits) return true;
      if (pmcidLower && e.draft.meta?.pmcid?.toLowerCase() === pmcidLower)
        return true;
      return false;
    });

    const paperComments = comments.filter((e) => {
      const d = normalizeIdentifier(e.comment.doi).toLowerCase();
      if (d === key || d === canonicalLower) return true;
      if (pmidDigits && e.comment.meta?.pmid === pmidDigits) return true;
      if (pmcidLower && e.comment.meta?.pmcid?.toLowerCase() === pmcidLower)
        return true;
      return false;
    });

    const openChecks = leads.filter((c) => {
      const d = normalizeIdentifier(c.doi).toLowerCase();
      return d === key || d === canonicalLower;
    });

    const findings = [
      ...curated.map((c) => ({
        id: c.id,
        title: c.title,
        category: c.category,
        corrected: c.corrected,
        challenged: challengedIds.has(c.id),
        url: "https://pubbug.org/pcve/" + c.id,
      })),
      ...commFindings.map((e) => ({
        id: "C-" + e.number,
        title:
          methods[e.draft.proof.method][0] +
          " · " +
          e.draft.location,
        category: methods[e.draft.proof.method][0],
        corrected: false,
        challenged: challengedIds.has("C-" + e.number),
        url: "https://pubbug.org/pcve/C-" + e.number,
      })),
      ...openChecks.map((c) => ({
        id: "CHK-" + c.slug,
        title: c.question,
        category: c.group,
        corrected: false,
        challenged: false,
        url: c.url,
      })),
    ];

    const authorResponses = paperComments.filter(
      (c) => c.comment.kind === "author-response" || c.comment.authorDeclared,
    ).length;

    const firstCurated = curated[0];
    const firstComm = commFindings[0];
    const firstCheck = openChecks[0];
    const firstComment = paperComments[0];
    const title =
      oa?.title ||
      firstCurated?.paperTitle ||
      firstComm?.draft.meta?.paperTitle ||
      firstCheck?.title ||
      firstComment?.comment.meta?.paperTitle ||
      canonicalDoi;
    const journal =
      oa?.primary_location?.source?.display_name ||
      firstCurated?.journal ||
      firstComm?.draft.meta?.journal ||
      firstCheck?.journal ||
      firstComment?.comment.meta?.journal ||
      "";
    const year =
      oa?.publication_year ||
      firstCurated?.year ||
      firstComm?.draft.meta?.year ||
      firstCheck?.year ||
      firstComment?.comment.meta?.year;

    return {
      query: raw,
      doi: canonicalDoi,
      title,
      journal,
      year,
      paperUrl: "https://pubbug.org" + paperLink(canonicalDoi),
      findingsCount: findings.length,
      commentsCount: paperComments.length,
      authorResponsesCount: authorResponses,
      corrected: findings.some((f) => f.corrected),
      challenged: findings.some((f) => f.challenged),
      retracted: Boolean(oa?.is_retracted),
      retractionChecked: typeof oa?.is_retracted === "boolean",
      communityChecked: communityData !== null,
      openCheckCount: openChecks.length,
      findings,
    };
  });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const single = q.get("doi") || q.get("id") || q.get("q") || "";
  const list = single
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!list.length) {
    return NextResponse.json(
      { error: "Provide ?doi=... or POST { identifiers: [...] }" },
      { status: 400, headers: corsHeaders },
    );
  }
  const results = await resolveBatch(
    list,
    q.get("retracted") !== "0",
  );
  return NextResponse.json(
    { count: results.length, results },
    {
      headers: {
        ...corsHeaders,
        "Cache-Control": "public, s-maxage=60",
      },
    },
  );
}

export async function POST(req: NextRequest) {
  try {
    const parsedBody = await parseJsonBody(req);
    if (!parsedBody.ok) {
      return NextResponse.json(
        { error: parsedBody.error },
        { status: 400, headers: corsHeaders },
      );
    }
    const parsed = LookupPostSchema.safeParse(parsedBody.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Provide an array of DOIs, PMIDs or arXiv IDs." },
        { status: 400, headers: corsHeaders },
      );
    }
    const body = parsed.data;
    let sourcePaper: { title: string; doi: string; total: number } | undefined;
    let identifiers: string[] = [];
    if (body.sourceDoi && body.sourceDoi.trim()) {
      const refResult = await fetchPaperReferences(body.sourceDoi.trim()).catch(() => null);
      if (!refResult) return NextResponse.json({error: "Could not retrieve references. Try again or paste the list."}, {status: 502, headers: corsHeaders});
      sourcePaper = { title: refResult.sourceTitle, doi: refResult.sourceDoi, total: refResult.total };
      identifiers = refResult.references;
    } else if (body.identifiers) {
      identifiers = body.identifiers;
    }
    if (!identifiers.length) {
      return NextResponse.json(
        {
          error: sourcePaper
            ? sourcePaper.total ? "No reference identifiers could be resolved. Paste the list to check it directly." : "No indexed references with DOIs or PMIDs were found for this paper."
            : "Provide an array of DOIs, PMIDs or arXiv IDs.",
          sourcePaper,
          count: 0, flaggedCount: 0, retractedCount: 0,
          results: [],
        },
        { status: sourcePaper ? 200 : 400, headers: corsHeaders },
      );
    }
    const results = await resolveBatch(
      identifiers,
      body.checkRetractions !== false,
    );
    return NextResponse.json(
      {
        sourcePaper,
        count: results.length,
        flaggedCount: results.filter(
          (r) => r.findingsCount > 0 || r.commentsCount > 0 || r.retracted,
        ).length,
        retractedCount: results.filter((r) => r.retracted).length,
        results,
      },
      { headers: { ...corsHeaders, "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Could not process lookup request." },
      { status: 400, headers: corsHeaders },
    );
  }
}
