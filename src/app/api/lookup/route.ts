import { externalReports } from "@/lib/external-reports";
import { createHash } from "node:crypto";
import { subscription } from "@/lib/domain/investigations";
import { fetchOpenAlexBatch } from "@/lib/batch";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { parseJsonBody } from "@/lib/guards";
import { unifiedCases, type UnifiedCase } from "@/lib/ledger";
import { paperIdsForWork, toPaperSlugId, type CanonicalPaperId, type PaperIdentifierCarrier } from "@/lib/domain/paper-id";
import { caseReading } from "@/lib/domain/case-reading";
import { community } from "@/lib/store";
import { normalizeIdentifier } from "@/lib/proof";
import { paperLink } from "@/lib/community";
import { batchLookupPaperScans } from "@/lib/scan-index";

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

function pushBucket<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const existing = map.get(key);
  if (existing) existing.push(value);
  else map.set(key, [value]);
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

  const cases = unifiedCases(communityData);
  const comments = communityData?.comments || [];

  const casesByNormDoi = new Map<string, Array<{ idx: number; c: UnifiedCase }>>();
  const casesBySlugId = new Map<CanonicalPaperId, Array<{ idx: number; c: UnifiedCase }>>();
  for (const [idx, c] of cases.entries()) {
    const entry = { idx, c };
    const seenDois = new Set<string>();
    const seenSlugs = new Set<CanonicalPaperId>();
    const ingestWork = (work: PaperIdentifierCarrier) => {
      if (work.doi) {
        const normDoi = normalizeIdentifier(work.doi).toLowerCase();
        if (!seenDois.has(normDoi)) {
          seenDois.add(normDoi);
          pushBucket(casesByNormDoi, normDoi, entry);
        }
      }
      for (const slugId of paperIdsForWork(work)) {
        if (!seenSlugs.has(slugId)) {
          seenSlugs.add(slugId);
          pushBucket(casesBySlugId, slugId, entry);
        }
      }
    };
    ingestWork(c);
    for (const work of c.works) ingestWork(work);
  }

  type IndexedComment = { idx: number; entry: (typeof comments)[number] };
  const commentsByDoi = new Map<string, IndexedComment[]>();
  const commentsByPmid = new Map<string, IndexedComment[]>();
  const commentsByPmcid = new Map<string, IndexedComment[]>();
  for (const [idx, commentEntry] of comments.entries()) {
    const item = { idx, entry: commentEntry };
    const d = normalizeIdentifier(commentEntry.comment.doi).toLowerCase();
    if (d) pushBucket(commentsByDoi, d, item);
    const pmid = commentEntry.comment.meta?.pmid;
    if (pmid) pushBucket(commentsByPmid, pmid, item);
    const pmcid = commentEntry.comment.meta?.pmcid?.toLowerCase();
    if (pmcid) pushBucket(commentsByPmcid, pmcid, item);
  }

  const prepared = cleaned.map(([key, raw]) => {
    const normalized = normalizeIdentifier(raw);
    const oa = oaMap.get(key);
    const canonicalDoi = oa?.doi?.replace("https://doi.org/", "") || normalized;
    const canonicalLower = canonicalDoi.toLowerCase();
    const pmidDigits =
      (key.startsWith("pmid:") ? key.slice(5) : undefined) ||
      oa?.ids?.pmid?.match(/(\d{5,9})\/?$/)?.[1];
    const pmcidLower = oa?.ids?.pmcid?.match(/(PMC\d+)/i)?.[1]?.toLowerCase();
    return { key, raw, oa, canonicalDoi, canonicalLower, pmidDigits, pmcidLower };
  });

  const scanMap = batchLookupPaperScans(
    prepared.map((item) => ({
      key: item.key,
      raw: item.raw,
      doi: item.canonicalDoi,
      pmid: item.pmidDigits ?? null,
      pmcid: item.pmcidLower ? item.pmcidLower.toUpperCase() : null,
    })),
  );

  return prepared.map(({ key, raw, oa, canonicalDoi, canonicalLower, pmidDigits, pmcidLower }) => {
    const keys = new Set<string>();
    const aliases = new Set<CanonicalPaperId>();
    for (const candidate of [raw, canonicalDoi]) {
      if (!candidate?.trim()) continue;
      const trimmed = candidate.trim();
      const k = normalizeIdentifier(
        /^\d{5,9}$/.test(trimmed) ? "PMID:" + trimmed :
        /^\d{4}\.\d{4,5}(?:v\d+)?$/i.test(trimmed) ? "arXiv:" + trimmed : trimmed,
      ).toLowerCase();
      keys.add(k);
      if (!k.startsWith("10.") && !k.includes("%")) {
        const alias = toPaperSlugId(k);
        if (alias) aliases.add(alias);
      }
    }
    for (const alias of paperIdsForWork({ pmid: pmidDigits, pmcid: pmcidLower })) {
      aliases.add(alias);
    }

    const matchedMap = new Map<string, { idx: number; c: UnifiedCase }>();
    for (const k of keys) {
      const hits = casesByNormDoi.get(k);
      if (!hits) continue;
      for (const hit of hits) {
        if (!matchedMap.has(hit.c.slug)) matchedMap.set(hit.c.slug, hit);
      }
    }
    for (const alias of aliases) {
      const hits = casesBySlugId.get(alias);
      if (!hits) continue;
      for (const hit of hits) {
        if (!matchedMap.has(hit.c.slug)) matchedMap.set(hit.c.slug, hit);
      }
    }
    const matched =
      matchedMap.size > 1
        ? [...matchedMap.values()].toSorted((a, b) => a.idx - b.idx).map((x) => x.c)
        : [...matchedMap.values()].map((x) => x.c);

    const first = matched[0];
    const paper = matched.flatMap(c=>c.works).find(w=>w.doi?.toLowerCase()===canonicalLower || (pmidDigits && w.pmid===pmidDigits) || (pmcidLower && w.pmcid?.toLowerCase()===pmcidLower));
    const display = paper || first;

    const commentHits = new Map<number, (typeof comments)[number]>();
    for (const doiKey of key === canonicalLower ? [key] : [key, canonicalLower]) {
      const bucket = commentsByDoi.get(doiKey);
      if (!bucket) continue;
      for (const item of bucket) commentHits.set(item.idx, item.entry);
    }
    if (pmidDigits) {
      const bucket = commentsByPmid.get(pmidDigits);
      if (bucket) {
        for (const item of bucket) commentHits.set(item.idx, item.entry);
      }
    }
    if (pmcidLower) {
      const bucket = commentsByPmcid.get(pmcidLower);
      if (bucket) {
        for (const item of bucket) commentHits.set(item.idx, item.entry);
      }
    }
    const paperComments =
      commentHits.size > 1
        ? [...commentHits.entries()].toSorted((a, b) => a[0] - b[0]).map(([, entry]) => entry)
        : [...commentHits.values()];

    const findings = matched.map(c=>({
      id: c.pbId || (c.origin === "community" ? c.caseId : "CHK-" + c.slug),
      title: caseReading(c).title,
      category: c.group,
      corrected: c.corrected || c.baseStatus === "corrected",
      challenged: c.challenges > 0,
      status: c.status,
      revision: c.claimRevisionHash ?? null,
      update: createHash("sha256").update(subscription(c).version).digest("hex"),
      explanation: c.answer?.answer || c.revisionNote || "",
      url: c.canonicalUrl,
    }));

    const authorResponses = paperComments.filter(
      (c) => c.comment.kind === "author-response" || c.comment.authorDeclared,
    ).length;

    const firstComment = paperComments[0]?.comment.meta;
    const scanRecord = scanMap.get(key) ?? null;
    const title = oa?.title || paper?.title || first?.paperTitle || firstComment?.paperTitle || scanRecord?.title || canonicalDoi;
    const journal = oa?.primary_location?.source?.display_name || display?.journal || firstComment?.journal || scanRecord?.journal || "";
    const year = oa?.publication_year || display?.year || firstComment?.year || (scanRecord?.year || undefined);

    const retracted = Boolean(oa?.is_retracted) || matched.some(c=>c.baseStatus === "retracted" && c.doi.toLowerCase() === (paper?.doi || canonicalDoi).toLowerCase());
    const scanStatus = findings.length > 0 || retracted ? "findings" : scanRecord && scanRecord.passedSuitesCount > 0 ? "passed" : "not_scanned";

    return {
      query: raw,
      externalReports: externalReports(canonicalDoi),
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
      retracted,
      retractionChecked: typeof oa?.is_retracted === "boolean",
      communityChecked: communityData !== null,
      openCheckCount: matched.filter(c=>c.status==="open").length,
      scansPassedCount: scanRecord?.passedSuitesCount ?? 0,
      scansLatestCount: scanRecord?.latestSuitesCount ?? 0,
      scansOutdatedCount: scanRecord?.outdatedSuitesCount ?? 0,
      scanStatus,
      scanSuites: (scanRecord?.scans ?? []).map((s) => ({
        suiteId: s.suiteId,
        version: s.version,
        isLatest: s.isLatest,
        scannedAt: s.scannedAt,
        itemsChecked: s.itemsChecked,
        itemsUnit: s.itemsUnit,
      })),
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
