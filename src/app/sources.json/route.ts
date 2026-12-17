import { NextResponse } from "next/server";
import { buildSharedSourceIndex } from "@/lib/domain";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const comm = await community().catch(() => null);
  const cases = unifiedCases(comm);
  const index = buildSharedSourceIndex(cases);
  const allIdentifiers = [...index.byIdentifier.values()].toSorted(
    (a, b) => b.paper_count - a.paper_count || a.id.localeCompare(b.id),
  );

  return NextResponse.json(
    {
      site: "https://pubbug.org/",
      schema: "pubbug.sources.v1",
      updated: new Date().toISOString().slice(0, 10),
      note: "Dataset, trial registry, archive, and code repository identifiers detected across PubBug records. Papers drawing on one dataset or cohort are one piece of evidence, not independent replications.",
      shared_source_count: index.sharedGroups.length,
      total_identifier_count: allIdentifiers.length,
      shared_sources: index.sharedGroups,
      identifiers: allIdentifiers,
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, s-maxage=60",
      },
    },
  );
}
