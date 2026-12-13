import { community } from "@/lib/store";
import { methods, normalizeIdentifier } from "@/lib/proof";
import bundled from "../../../../extension/index.json";

export const dynamic = "force-dynamic";

export async function GET() {
  const data = await community().catch(() => null);
  if (!data) {
    return Response.json(
      bundled.map((r) => ({ ...r, challenged: false })),
      { headers: { "Cache-Control": "public, s-maxage=60" } },
    );
  }
  const { queue, reviews } = data;
  const challenged = new Set(
    reviews.filter((r) => r.action === "Challenge").map((r) => r.finding),
  );
  const rows = queue.map(({ number, draft }) => {
    const key = normalizeIdentifier(draft.doi).toLowerCase();
    const matched = bundled.find((r) => r.keys.includes(key));
    const keys = new Set<string>(matched?.keys || [key]);
    if (draft.meta?.pmid) keys.add("pmid:" + draft.meta.pmid);
    if (draft.meta?.pmcid) keys.add(draft.meta.pmcid.toLowerCase());
    return {
      id: "C-" + number,
      keys: [...keys],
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
}
