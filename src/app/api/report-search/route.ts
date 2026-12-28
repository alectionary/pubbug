import { searchReports } from "@/lib/report-search";

export function GET(request: Request) {
  return Response.json(
    searchReports(Object.fromEntries(new URL(request.url).searchParams)),
    {
      headers: {
        "X-Robots-Tag": "noindex",
        "Cache-Control": "private, max-age=60",
      },
    },
  );
}
