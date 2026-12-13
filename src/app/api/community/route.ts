import { leaderboard, reviews, proposals, type Credit } from "@/lib/community";
import credits from "../../../../data/credits.json";
export const dynamic = "force-dynamic";
export async function GET() {
  let queue = null,
    pending = null;
  try {
    const res = await fetch(
      "https://api.github.com/repos/dnncha/papercve/issues?state=open&per_page=100&sort=updated",
      { next: { revalidate: 90 }, signal: AbortSignal.timeout(6000) },
    );
    if (res.ok) {
      const tickets = await res.json();
      queue = proposals(tickets);
      pending = reviews(tickets);
    }
  } catch {}
  return Response.json(
    { queue, reviews: pending, people: leaderboard(credits as Credit[]) },
    {
      headers: {
        "Cache-Control": "public, s-maxage=90, stale-while-revalidate=180",
      },
    },
  );
}
