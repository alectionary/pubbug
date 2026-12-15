import { records } from "@/lib/challenge";
import { reviewQueue } from "@/lib/registry";
import { community } from "@/lib/store";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const data = await community();
    return Response.json(
      { ...data, updates: records(data).map(({entry,doi,label,url,date}) => ({number:entry.number, handle:entry.handle,doi,label,url,date})), reviewQueue: reviewQueue(data.reviews, data.queue) },
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch {
    return Response.json({ error: "Community unavailable" }, { status: 503 });
  }
}
