import { NextResponse } from "next/server";
import { buildPapersIndex } from "@/lib/domain";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const comm = await community().catch(() => null);
  const cases = unifiedCases(comm);
  const index = buildPapersIndex(cases, comm);
  return NextResponse.json(
    {
      site: index.site,
      schema: index.schema,
      updated: index.updated,
      unique_papers: index.unique_papers,
      resolvable_ids: index.resolvable_ids,
      how_to_use: index.how_to_use,
      papers: index.papers,
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300",
      },
    },
  );
}
