import { NextRequest, NextResponse } from "next/server";
import { byDoi } from "@/lib/registry";
import { leads } from "@/lib/checks";
import { community } from "@/lib/store";
import { methods, normalizeIdentifier } from "@/lib/proof";
import { paperLink } from "@/lib/community";

export const dynamic = "force-dynamic";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

type OpenAlexBatchWork = {
  doi?: string;
  title?: string;
  publication_year?: number;
  is_retracted?: boolean;
  primary_location?: { source?: { display_name?: string } };
  ids?: { pmid?: string; pmcid?: string };
};

async function fetchOpenAlexBatch(identifiers: string[]) {
  const map = new Map<string, OpenAlexBatchWork>();
  const dois = identifiers
    .filter((id) => /^10\.\d{4,9}\//i.test(id))
    .slice(0, 100);
  const pmids = identifiers
    .filter((id) => /^PMID:\d{5,9}$/i.test(id))
    .map((id) => id.slice(5))
    .slice(0, 100);

  const chunks: string[][] = [];
  for (let i = 0; i < dois.length; i += 40) chunks.push(dois.slice(i, i + 40));

  await Promise.all([
    ...chunks.map(async (chunk) => {
      const filter = "doi:" + chunk.map((d) => "https://doi.org/" + d).join("|");
      try {
        const r = await fetch(
          `https://api.openalex.org/works?filter=${encodeURIComponent(filter)}&select=doi,title,publication_year,is_retracted,primary_location,ids&per-page=50`,
          {
            headers: { "User-Agent": "PubBug/1 (https://pubbug.org)" },
            signal: AbortSignal.timeout(7000),
          },
        );
        if (!r.ok) return;
        const data = (await r.json()) as { results?: OpenAlexBatchWork[] };
        for (const w of data.results || []) {
          const clean = w.doi?.replace("https://doi.org/", "").toLowerCase();
          if (clean) map.set(clean, w);
        }
      } catch {}
    }),
    pmids.length
      ? (async () => {
          const filter = "pmid:" + pmids.slice(0, 40).join("|");
          try {
            const r = await fetch(
              `https://api.openalex.org/works?filter=${encodeURIComponent(filter)}&select=doi,title,publication_year,is_retracted,primary_location,ids&per-page=50`,
              {
                headers: { "User-Agent": "PubBug/1 (https://pubbug.org)" },
                signal: AbortSignal.timeout(7000),
              },
            );
            if (!r.ok) return;
            const data = (await r.json()) as { results?: OpenAlexBatchWork[] };
            for (const w of data.results || []) {
              const p = w.ids?.pmid?.match(/(\d{5,9})\/?$/)?.[1];
              if (p) map.set("pmid:" + p, w);
              const clean = w.doi?.replace("https://doi.org/", "").toLowerCase();
              if (clean) map.set(clean, w);
            }
          } catch {}
        })()
      : Promise.resolve(),
  ]);
  return map;
}

async function fetchPaperReferences(sourceId: string): Promise<{
  sourceTitle: string;
  sourceDoi: string;
  references: string[];
}> {
  const norm = normalizeIdentifier(sourceId);
  const url = /^PMID:/i.test(norm)
    ? `https://api.openalex.org/works/pmid:${encodeURIComponent(norm.slice(5))}`
    : `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(norm)}`;
  const r = await fetch(url, {
    headers: { "User-Agent": "PubBug/1 (https://pubbug.org)" },
    signal: AbortSignal.timeout(7000),
  });
  if (!r.ok) return { sourceTitle: norm, sourceDoi: norm, references: [] };
  const work = (await r.json()) as {
    title?: string;
    doi?: string;
    referenced_works?: string[];
  };
  const refIds = (work.referenced_works || [])
    .slice(0, 80)
    .map((x) => x.replace("https://openalex.org/", ""))
    .filter(Boolean);
  if (!refIds.length) {
    return {
      sourceTitle: work.title || norm,
      sourceDoi: work.doi?.replace("https://doi.org/", "") || norm,
      references: [],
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
    references: [...new Set(dois)],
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
    checkRetractions
      ? fetchOpenAlexBatch(normalizedList)
      : Promise.resolve(new Map<string, OpenAlexBatchWork>()),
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
          methods[e.draft.proof.method as keyof typeof methods][0] +
          " · " +
          e.draft.location,
        category: methods[e.draft.proof.method as keyof typeof methods][0],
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
    const body = (await req.json()) as {
      identifiers?: unknown;
      sourceDoi?: unknown;
      checkRetractions?: boolean;
    };
    let sourcePaper: { title: string; doi: string } | undefined;
    let identifiers: string[] = [];
    if (typeof body.sourceDoi === "string" && body.sourceDoi.trim()) {
      const refResult = await fetchPaperReferences(body.sourceDoi.trim());
      sourcePaper = { title: refResult.sourceTitle, doi: refResult.sourceDoi };
      identifiers = refResult.references;
    } else if (Array.isArray(body.identifiers)) {
      identifiers = body.identifiers.filter(
        (x): x is string => typeof x === "string",
      );
    }
    if (!identifiers.length) {
      return NextResponse.json(
        {
          error: sourcePaper
            ? "No indexed references with DOIs or PMIDs were found for this paper."
            : "Provide an array of DOIs, PMIDs or arXiv IDs.",
          sourcePaper,
          count: 0,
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
