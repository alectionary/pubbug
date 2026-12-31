import {
  CENTRAL_INDEX_AS_OF,
  CENTRAL_INDEX_ATTRIBUTION_NOTE,
  CENTRAL_INDEX_SCHEMA,
  CENTRAL_INDEX_SCOPE_NOTE,
  formatReportItemsCsv,
  formatReportItemsNdjson,
} from "@/lib/central-index";
import type { ReportParams } from "@/lib/report-engine";
import { searchReports } from "@/lib/report-search";

export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
  "Access-Control-Expose-Headers": "X-Total-Count, X-Page, X-Pages",
};

const SEARCH_PARAM_KEYS = [
  "q",
  "source",
  "excludeSource",
  "topic",
  "period",
  "journal",
  "minSources",
  "multiple",
  "rechecked",
  "unrechecked",
  "sort",
  "page",
  "limit",
] as const;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const params: ReportParams = {};
  for (const key of SEARCH_PARAM_KEYS) {
    const value = searchParams.get(key);
    if (value !== null) params[key] = value;
  }

  const format = (searchParams.get("format") ?? "json").trim().toLowerCase();
  const results = searchReports(params);
  const headers: Record<string, string> = {
    ...CORS,
    "X-Total-Count": String(results.total),
    "X-Page": String(results.page),
    "X-Pages": String(results.pages),
    "Cache-Control": "public, max-age=60, s-maxage=60",
  };

  if (format === "ndjson") {
    return new Response(formatReportItemsNdjson(results.items), {
      headers: {
        ...headers,
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Content-Disposition": 'attachment; filename="pubbug-central-index.ndjson"',
      },
    });
  }

  if (format === "csv") {
    return new Response(formatReportItemsCsv(results.items), {
      headers: {
        ...headers,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="pubbug-central-index.csv"',
      },
    });
  }

  return Response.json(
    {
      schema: CENTRAL_INDEX_SCHEMA,
      asOf: CENTRAL_INDEX_AS_OF,
      scopeNote: CENTRAL_INDEX_SCOPE_NOTE,
      attributionNote: CENTRAL_INDEX_ATTRIBUTION_NOTE,
      ...results,
    },
    { headers },
  );
}
