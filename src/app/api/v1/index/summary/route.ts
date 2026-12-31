import { getCentralIndexSummary } from "@/lib/central-index";

export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export function GET() {
  return Response.json(getCentralIndexSummary(), {
    headers: {
      ...CORS,
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
}
