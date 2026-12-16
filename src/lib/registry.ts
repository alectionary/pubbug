import cases from "../../data/cases.json";
import identifiers from "../../data/identifiers.json";
import {
  calculate,
  methods,
  normalizeIdentifier,
  ProofSchema,
} from "./proof";
import { source, type publicData } from "./community";

type ExtraIds = { pmid?: string; pmcid?: string };
const idMap = identifiers as Record<string, ExtraIds>;

function buildItem(c: (typeof cases)[number]) {
  const extra = idMap[c.id] || {};
  const proof = ProofSchema.parse(c.proof);
  return {
    ...c,
    proof,
    corrected: Boolean("corrected" in c && c.corrected),
    pmid: extra.pmid,
    pmcid: extra.pmcid,
    category: methods[proof.method][0],
    run: calculate(proof),
  };
}

export const items: ReturnType<typeof buildItem>[] = [];
for (const c of cases) {
  items.push(buildItem(c));
}

export const findCase = (id: string) =>
  items.find((c) => c.id === id || c.legacy === id);

export const byDoi = (raw: string) => {
  const normalized = normalizeIdentifier(raw).toLowerCase();
  const pmcMatch = raw.trim().match(/^(PMC\d+)$/i)?.[1]?.toLowerCase();
  const pmidDigits = normalized.startsWith("pmid:")
    ? normalized.slice(5)
    : undefined;
  return items.filter((c) => {
    if (c.doi.toLowerCase() === normalized) return true;
    if (pmidDigits && c.pmid === pmidDigits) return true;
    if (pmcMatch && c.pmcid?.toLowerCase() === pmcMatch) return true;
    return false;
  });
};

export function reviewQueue(
  reviews: { finding: string }[],
  communityQueue: ReturnType<typeof publicData>["queue"] = [],
) {
  const counts = new Map<string, number>();
  for (const { finding } of reviews)
    counts.set(finding, 1 + (counts.get(finding) || 0));
  const curated = items.map(
    ({ id, doi, question, location, source: src, credit, title, journal }) => ({
      id,
      doi,
      title,
      journal,
      question,
      location,
      source: src,
      credit,
      publishedReviews: counts.get(id) || 0,
      url: "https://pubbug.org/pcve/" + id,
    }),
  );
  const communityEntries = communityQueue.map(({ number, draft }) => {
    const id = "C-" + number;
    const category = methods[draft.proof.method][0];
    return {
      id,
      doi: draft.doi,
      title: category + " · " + draft.location,
      journal: draft.meta?.journal || "Community report",
      question:
        "Does the source at " +
        draft.location +
        " confirm these numbers, or is there another explanation?",
      location: draft.location,
      source: draft.meta?.source || source(draft.doi),
      credit: undefined as string | undefined,
      publishedReviews: counts.get(id) || 0,
      url: "https://pubbug.org/pcve/" + id,
    };
  });
  return [...curated, ...communityEntries].toSorted(
    (a, b) =>
      a.publishedReviews - b.publishedReviews || b.id.localeCompare(a.id),
  );
}
