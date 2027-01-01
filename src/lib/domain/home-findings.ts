import type { Finding } from "@/components/Findings";
import { FINDING_TYPES, type FindingTypeId } from "./finding-types";

function hasActivity(item: Finding) {
  return Boolean(item.authorReply || item.response || item.change || item.revision);
}

export const HOME_FINDING_FILTERS = {
  Featured: (item: Finding) => Boolean(item.path),
  "Watch comparisons": (item: Finding) => Boolean(item.film),
  Walkthroughs: (item: Finding) => Boolean(item.walkthrough),
  "Run calculations": (item: Finding) => Boolean(item.proof && item.eligible),
  "Open questions": (item: Finding) => item.open,
  "Responses & revisions": (item: Finding) => hasActivity(item),
  "Agent reports": (item: Finding) => Boolean(item.standing?.agentReports),
  "Human-reviewed reports": (item: Finding) => Boolean(item.standing?.human),
  "Independent human reproductions": (item: Finding) => Boolean(item.standing?.independent),
  "Author responses": (item: Finding) => Boolean(item.authorReply || item.response),
  Challenges: (item: Finding) => Boolean(item.challenges),
} as const;

export type HomeFindingFilterName = keyof typeof HOME_FINDING_FILTERS;

export type HomeFindingsSummary = {
  total: number;
  independent: number;
  filters: Record<HomeFindingFilterName, number>;
  groups: Record<string, number>;
  types: Record<FindingTypeId, number>;
};

export const HOME_INITIAL_FINDINGS_LIMIT = 6;

export function summarizeHomeFindings(items: readonly Finding[]): HomeFindingsSummary {
  const filters = Object.fromEntries(
    Object.entries(HOME_FINDING_FILTERS).map(([name, test]) => [
      name,
      items.filter(test).length,
    ]),
  ) as Record<HomeFindingFilterName, number>;
  const groups: Record<string, number> = {};
  for (const item of items) {
    groups[item.group] = (groups[item.group] ?? 0) + 1;
  }
  const types = Object.fromEntries(
    FINDING_TYPES.map((t) => [
      t.id,
      items.filter((item) => item.findingTypes.includes(t.id)).length,
    ]),
  ) as Record<FindingTypeId, number>;
  return {
    total: items.length,
    independent: items.filter((item) => item.standing?.independent).length,
    filters,
    groups,
    types,
  };
}
