import { community } from "@/lib/store";
import { methods } from "@/lib/proof";
import bundled from "../../../../extension/index.json";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const { queue, reviews } = await community();
    const challenged = new Set(
      reviews.filter((r) => r.action === "Challenge").map((r) => r.finding),
    );
    const rows = queue.map(({ number, draft }) => {
      const key = draft.doi.toLowerCase();
      return {
        id: "C-" + number,
        keys: bundled.find((r) => r.keys.includes(key))?.keys || [key],
        title:
          methods[draft.proof.method as keyof typeof methods][0] +
          " · " +
          draft.location,
        corrected: false,
      };
    });
    return Response.json(
      [...bundled, ...rows].map((r) => ({
        ...r,
        challenged: challenged.has(r.id),
      })),
      { headers: { "Cache-Control": "public, s-maxage=300" } },
    );
  } catch {
    return Response.json(
      { error: "Index temporarily unavailable" },
      { status: 503 },
    );
  }
}
