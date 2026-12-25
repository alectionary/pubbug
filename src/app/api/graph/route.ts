import { workContextForDoi, WORK_GRAPH } from "@/lib/domain/work-graph";
import { normalizeIdentifier } from "@/lib/proof";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const url = new URL(req.url);
  const rawDoi = url.searchParams.get("doi")?.trim() || "";
  if (!rawDoi) {
    return Response.json(
      {
        schema: WORK_GRAPH.schema,
        generatedAt: WORK_GRAPH.generatedAt,
        sources: WORK_GRAPH.sources,
        stats: WORK_GRAPH.stats,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  const normalized = normalizeIdentifier(rawDoi);
  const context = workContextForDoi(normalized);
  if (!context) {
    return Response.json(
      { error: "Work not indexed in static graph", doi: normalized },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json(
    {
      schema: WORK_GRAPH.schema,
      generatedAt: WORK_GRAPH.generatedAt,
      context,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
