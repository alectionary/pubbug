import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { paperLink } from "@/lib/community";
import { isScanSuiteId, SCAN_SUITE_ORDER, SCAN_SUITES } from "@/lib/domain/scan-registry";
import {
  getScanIndexStats,
  getScanRuns,
  lookupPaperScans,
  missingSuitesFor,
  searchScanIndex,
  type ScanCurrencyFilter,
  type ScanSortMode,
} from "@/lib/scan-index";

export const dynamic = "force-dynamic";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const VALID_CURRENCIES = new Set<ScanCurrencyFilter>(["all", "latest", "outdated", "multi"]);
const VALID_SORTS = new Set<ScanSortMode>(["relevance", "checks", "citations", "recent", "year"]);

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const id = (sp.get("id") || sp.get("doi") || "").trim();

  if (id) {
    const started = performance.now();
    const paper = lookupPaperScans(id);
    const elapsedMs = Math.max(0.1, Number((performance.now() - started).toFixed(1)));
    return NextResponse.json(
      {
        schema: "pubbug.scan.lookup.v1",
        query: id,
        found: Boolean(paper),
        elapsedMs,
        paper: paper
          ? {
              ...paper,
              paperUrl: "https://pubbug.org" + paperLink(paper.paperKey),
              missingSuites: missingSuitesFor(paper),
            }
          : null,
        latestVersions: Object.fromEntries(
          SCAN_SUITE_ORDER.map((sid) => [sid, SCAN_SUITES[sid].latestVersion]),
        ),
      },
      {
        headers: {
          ...corsHeaders,
          "Cache-Control": "public, max-age=30, s-maxage=30, stale-while-revalidate=60",
        },
      },
    );
  }

  const q = (sp.get("q") || "").trim().slice(0, 240);
  const rawSuite = (sp.get("suite") || "").trim();
  const suite = rawSuite && isScanSuiteId(rawSuite) ? rawSuite : "";
  const rawCurrency = (sp.get("currency") || "all").trim() as ScanCurrencyFilter;
  const currency: ScanCurrencyFilter = VALID_CURRENCIES.has(rawCurrency) ? rawCurrency : "all";
  const rawSort = (sp.get("sort") || "relevance").trim() as ScanSortMode;
  const sort: ScanSortMode = VALID_SORTS.has(rawSort) ? rawSort : "checks";
  const page = Math.max(1, Number.parseInt(sp.get("page") || "1", 10) || 1);
  const limit = Math.max(1, Math.min(50, Number.parseInt(sp.get("limit") || "20", 10) || 20));
  const includeRuns = sp.get("runs") === "1";

  const stats = getScanIndexStats();
  const result = searchScanIndex({ q, suite, currency, sort, page, limit });

  return NextResponse.json(
    {
      schema: "pubbug.scan.index.v1",
      stats,
      suites: SCAN_SUITE_ORDER.map((sid) => ({
        id: sid,
        name: SCAN_SUITES[sid].name,
        shortName: SCAN_SUITES[sid].shortName,
        category: SCAN_SUITES[sid].category,
        latestVersion: SCAN_SUITES[sid].latestVersion,
        summary: SCAN_SUITES[sid].summary,
        stats: stats.bySuite[sid],
      })),
      query: { q, suite, currency, sort },
      corrections: result.corrections ?? [],
      total: result.total,
      page: result.page,
      pages: result.pages,
      limit: result.limit,
      elapsedMs: result.elapsedMs,
      papers: result.papers.map((paper) =>
        Object.assign(paper, { paperPath: paperLink(paper.paperKey) }),
      ),
      ...(includeRuns ? { runs: getScanRuns(50) } : {}),
    },
    {
      headers: {
        ...corsHeaders,
        "Cache-Control": "public, max-age=30, s-maxage=30, stale-while-revalidate=60",
      },
    },
  );
}
