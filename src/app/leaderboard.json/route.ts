import { NextResponse } from "next/server";
import { buildNeutralLeaderboard } from "@/lib/domain";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const comm = await community().catch(() => null);
  const cases = unifiedCases(comm);
  const board = buildNeutralLeaderboard(cases, comm);
  return NextResponse.json(board, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, s-maxage=60",
    },
  });
}
