import { items, byDoi } from "@/lib/registry";
import { community } from "@/lib/store";
import { methods, normalizeIdentifier } from "@/lib/proof";
import { source } from "@/lib/community";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const doiParam = q.get("doi");
  const query = (q.get("q") || "").toLowerCase();
  const category = q.get("category");
  const communityData = await community().catch(() => null);
  const communityItems = (communityData?.queue || []).map(
    ({ number, handle, created, draft, run }) => {
      const cat = methods[draft.proof.method as keyof typeof methods][0];
      return {
        id: "C-" + number,
        title: cat + " · " + draft.location,
        paperTitle: draft.meta?.paperTitle || draft.doi,
        journal: draft.meta?.journal || "Community report",
        year: draft.meta?.year || new Date(created).getUTCFullYear(),
        doi: draft.doi,
        pmid: draft.meta?.pmid,
        pmcid: draft.meta?.pmcid,
        location: draft.location,
        excerpt: draft.excerpt,
        assumption: draft.assumption,
        agent: draft.agent,
        source: draft.meta?.source || source(draft.doi),
        proof: draft.proof,
        category: cat,
        run,
        handle,
        community: true,
        corrected: false,
      };
    },
  );
  const normalized = doiParam
    ? normalizeIdentifier(doiParam).toLowerCase()
    : "";
  const pmcMatch = doiParam?.trim().match(/^(PMC\d+)$/i)?.[1]?.toLowerCase();
  const pmidDigits = normalized.startsWith("pmid:")
    ? normalized.slice(5)
    : undefined;
  const baseList = doiParam
    ? [
        ...byDoi(doiParam),
        ...communityItems.filter((c) => {
          if (normalizeIdentifier(c.doi).toLowerCase() === normalized)
            return true;
          if (pmidDigits && c.pmid === pmidDigits) return true;
          if (pmcMatch && c.pmcid?.toLowerCase() === pmcMatch) return true;
          return false;
        }),
      ]
    : [...items, ...communityItems];

  const list = baseList.filter(
    (i) =>
      JSON.stringify(i).toLowerCase().includes(query) &&
      (!category || category === i.category),
  );
  return Response.json(
    { count: list.length, items: list },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, s-maxage=60",
      },
    },
  );
}
