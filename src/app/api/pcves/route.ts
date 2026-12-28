import { items, byDoi } from "@/lib/registry";
import { community } from "@/lib/store";
import { methods, normalizeIdentifier } from "@/lib/proof";
import { source } from "@/lib/community";

export const dynamic = "force-dynamic";

const searchableTextCache = new WeakMap<object, string>();

function collectSearchText(value: unknown, parts: string[]): void {
  if (value === null || value === undefined) return;
  if (typeof value === "string") {
    parts.push(value.toLowerCase());
    return;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    parts.push(String(value));
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      collectSearchText(value[i], parts);
    }
    return;
  }
  if (typeof value === "object") {
    for (const key in value) {
      if (Object.hasOwn(value, key)) {
        collectSearchText((value as Record<string, unknown>)[key], parts);
      }
    }
  }
}

function getSearchableText(item: object): string {
  const cached = searchableTextCache.get(item);
  if (cached !== undefined) return cached;
  const parts: string[] = [];
  collectSearchText(item, parts);
  const text = parts.join("\n");
  searchableTextCache.set(item, text);
  return text;
}

function valueIncludesQuery(value: unknown, needle: string): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.toLowerCase().includes(needle);
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value).includes(needle);
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (valueIncludesQuery(value[i], needle)) return true;
    }
    return false;
  }
  if (typeof value === "object") {
    for (const key in value) {
      if (
        Object.hasOwn(value, key) &&
        valueIncludesQuery((value as Record<string, unknown>)[key], needle)
      ) {
        return true;
      }
    }
  }
  return false;
}

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const doiParam = q.get("doi");
  const query = (q.get("q") || "").toLowerCase();
  const category = q.get("category");
  const communityData = await community().catch(() => null);
  const communityItems = (communityData?.queue || []).map(
    ({ number, handle, created, draft, run }) => {
      const cat = methods[draft.proof.method][0];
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
    : communityItems.length
      ? [...items, ...communityItems]
      : items;

  const list =
    !query && !category
      ? baseList
      : !query
        ? baseList.filter((i) => i.category === category)
        : baseList.filter(
            (i) =>
              (!category || category === i.category) &&
              ("community" in i && i.community
                ? valueIncludesQuery(i, query)
                : getSearchableText(i).includes(query)),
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
