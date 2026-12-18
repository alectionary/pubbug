import { records } from "@/lib/challenge";
import { currentReviewQueue } from "@/lib/ledger";
import { community } from "@/lib/store";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const data = await community();
    return Response.json(
      { ...data, updates: records(data).map(({entry,doi,label,url,date}) => ({number:entry.number, handle:entry.handle,doi,label,url,date})), reviewQueue: currentReviewQueue(data) },
      {
        headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120" },
      },
    );
  } catch {
    return Response.json(
      { error: "Community unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
