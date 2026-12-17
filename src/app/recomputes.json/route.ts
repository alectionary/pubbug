import { NextResponse } from "next/server";
import { buildRecomputeRecordForCase, type RecomputeRecord } from "@/lib/domain";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const comm = await community().catch(() => null);
  const cases = unifiedCases(comm);
  const recomputes = cases
    .map((c) => buildRecomputeRecordForCase(c, comm))
    .filter((r): r is RecomputeRecord => r !== null);

  return NextResponse.json(
    {
      site: "https://pubbug.org/",
      schema: "pubbug.recomputes.v1",
      updated: new Date().toISOString().slice(0, 10),
      count: recomputes.length,
      note: "Printed numbers recomputed deterministically from typed inputs. The arithmetic is settled; whether the quoted words mean what the label says is for readers to verify against the primary paper.",
      recomputes,
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, s-maxage=60",
      },
    },
  );
}
