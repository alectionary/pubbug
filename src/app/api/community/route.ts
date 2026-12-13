import { reviewQueue } from "@/lib/registry";
import { community } from "@/lib/store";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const data = await community();
    return Response.json(
      { ...data, reviewQueue: reviewQueue(data.reviews, data.queue) },
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch {
    return Response.json({ error: "Community unavailable" }, { status: 503 });
  }
}
