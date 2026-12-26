import { NextResponse } from "next/server";
import {
  getExplorerCommentBundle,
  getHomeRows,
  getHomeSnapshotBundle,
  getObservedBundle,
} from "@/lib/home-data";
import { observationCatalog } from "@/lib/paper-observations";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

const CACHE_HEADERS = {
  "cache-control": "public, max-age=15, stale-while-revalidate=60",
};

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const part = searchParams.get("part");

  if (part === "observations") {
    const { homeObservations } = getObservedBundle(observationCatalog().papers);
    return NextResponse.json({ observations: homeObservations }, { headers: CACHE_HEADERS });
  }

  if (part === "assessments") {
    const snapshot = await community().catch(() => null);
    const { assessments } = getHomeSnapshotBundle(snapshot);
    return NextResponse.json({ items: assessments }, { headers: CACHE_HEADERS });
  }

  if (part === "comments") {
    const snapshot = await community().catch(() => null);
    const { comments } = getExplorerCommentBundle(snapshot);
    return NextResponse.json({ comments }, { headers: CACHE_HEADERS });
  }

  if (part === "findings") {
    const snapshot = await community().catch(() => null);
    const { findings } = getHomeSnapshotBundle(snapshot);
    return NextResponse.json({ findings }, { headers: CACHE_HEADERS });
  }

  if (part === "rows") {
    const snapshot = await community().catch(() => null);
    const rows = getHomeRows(snapshot, observationCatalog().papers);
    return NextResponse.json({ rows }, { headers: CACHE_HEADERS });
  }

  return NextResponse.json({ error: "Unknown part" }, { status: 400 });
}
