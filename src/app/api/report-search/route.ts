import {
  formatReportItemsCsv,
  formatReportItemsNdjson,
} from "@/lib/central-index";
import { searchReports } from "@/lib/report-search";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const format = (searchParams.get("format") ?? "json").trim().toLowerCase();
  const results = searchReports(Object.fromEntries(searchParams));
  const baseHeaders = {
    ...CORS,
    "X-Robots-Tag": "noindex",
    "Cache-Control": "private, max-age=60",
  };

  if (format === "ndjson") {
    return new Response(formatReportItemsNdjson(results.items), {
      headers: {
        ...baseHeaders,
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Content-Disposition": 'attachment; filename="pubbug-report-search.ndjson"',
      },
    });
  }

  if (format === "csv") {
    return new Response(formatReportItemsCsv(results.items), {
      headers: {
        ...baseHeaders,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="pubbug-report-search.csv"',
      },
    });
  }

  return Response.json(results, { headers: baseHeaders });
}
