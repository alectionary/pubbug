import {
  formatReportItemsCsv,
  formatReportItemsNdjson,
  getCentralIndexQueue,
} from "@/lib/central-index";
import type { ReportParams } from "@/lib/report-engine";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
  "Access-Control-Expose-Headers": "X-Total-Count, X-Page, X-Pages",
};

const QUEUE_PARAM_KEYS = [
  "minSources",
  "topic",
  "source",
  "excludeSource",
  "period",
  "journal",
  "sort",
  "page",
  "limit",
  "q",
] as const;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const params: ReportParams = {};
  for (const key of QUEUE_PARAM_KEYS) {
    const value = searchParams.get(key);
    if (value !== null) params[key] = value;
  }

  const format = (searchParams.get("format") ?? "json").trim().toLowerCase();
  const comm = await community().catch(() => null);
  const queue = getCentralIndexQueue(params, comm);

  const headers: Record<string, string> = {
    ...CORS,
    "X-Total-Count": String(queue.total),
    "X-Page": String(queue.page),
    "X-Pages": String(queue.pages),
    "Cache-Control": "public, max-age=60, s-maxage=60",
  };

  if (format === "ndjson") {
    return new Response(formatReportItemsNdjson(queue.items), {
      headers: {
        ...headers,
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Content-Disposition": 'attachment; filename="pubbug-central-queue.ndjson"',
      },
    });
  }

  if (format === "csv") {
    return new Response(formatReportItemsCsv(queue.items), {
      headers: {
        ...headers,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="pubbug-central-queue.csv"',
      },
    });
  }

  return Response.json(queue, { headers });
}
