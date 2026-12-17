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
      schema: "pubbug.records.v1",
      updated: index.updated,
      count: index.records.length,
      how_to_use: index.how_to_use,
      records: index.records,
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, s-maxage=60",
      },
    },
  );
}
