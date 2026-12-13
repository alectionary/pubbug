import { leaderboard, proposals, type Credit } from "@/lib/community";
import credits from "../../../../data/credits.json";
export const dynamic = "force-dynamic";
export async function GET() {
  let queue = null;
  try {
    const res = await fetch(
      "https://api.github.com/repos/dnncha/papercve/issues?state=open&per_page=100&sort=updated",
      { next: { revalidate: 90 }, signal: AbortSignal.timeout(6000) },
    );
    if (res.ok) queue = proposals(await res.json());
  } catch {}
  return Response.json(
    { queue, people: leaderboard(credits as Credit[]) },
    {
      headers: {
        "Cache-Control": "public, s-maxage=90, stale-while-revalidate=180",
      },
    },
  );
}
