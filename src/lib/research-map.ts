import { sha256Hex } from "./domain/recompute";
import { missionIdForCase } from "./domain/agent-mesh";
import type { UnifiedCase, CommunitySnapshot } from "./ledger";
import { reviewStanding } from "./domain/result-check";

export const topics = ["Data", "Figures", "Methods", "Statistics", "Percentages", "Arithmetic"] as const;
export type Topic = typeof topics[number];

function topic(c: UnifiedCase): Topic {
  if (c.proof) {
    const method = c.proof.method;
    if (method === "frequency" || method === "percent") return "Percentages";
    if (["sum", "sum4", "difference", "product", "ratio"].includes(method)) return "Arithmetic";
    return "Statistics";
  }
  return c.group === "Community" ? "Statistics" : c.group;
}

export function reviewReference(c: UnifiedCase) {
  return "PB-" + sha256Hex(JSON.stringify([c.slug, c.claimRevisionHash, c.doi, c.source, c.location, c.question])).slice(0, 16);
}

export function onMap(c: UnifiedCase) {
  return Boolean(
    ["open", "disputed", "reproduced"].includes(c.status) &&
    !c.corrected && !c.impactWithdrawn && c.location && c.question &&
    /^https?:\/\//i.test(c.source)
  );
}

export function mapCases(cases: UnifiedCase[], data: CommunitySnapshot | null) {
  return cases.filter(onMap).map(c => {
    const standing = reviewStanding(c, data);
    return {
      reference: reviewReference(c), mission: missionIdForCase(c), slug: c.slug, title: c.paperTitle || c.title, journal: c.journal,
      doi: c.doi, year: c.year, source: c.source, location: c.location,
      reading: "/second-reading/" + encodeURIComponent(c.caseId),
      topic: topic(c), origin: c.origin, question: c.question, path: c.canonicalPath,
      revision: c.claimRevisionHash ?? null,
      reviews: data ? c.reproductions + c.challenges : null,
      human: standing?.human ?? null,
      disputed: c.status === "disputed",
    };
  }).toSorted((a,b) => Number(a.origin !== "bunsen") - Number(b.origin !== "bunsen") ||
    Number(!!a.reviews) - Number(!!b.reviews) || a.question.length - b.question.length);
}

export type MapCase = ReturnType<typeof mapCases>[number];
