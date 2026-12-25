import { buildFindingObservations } from "@/lib/domain/finding-observations";
import {
  buildPatternsReport,
  lookupResearchers,
} from "@/lib/domain/patterns";
import { unifiedCases } from "@/lib/ledger";
import { observationCatalog } from "@/lib/paper-observations";
import { buildMetadata } from "@/lib/seo";
import { community } from "@/lib/store";
import { PatternsExplorer } from "./PatternsExplorer";
import "./patterns.css";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Patterns & failure modes in checked research",
  description:
    "Explore recurring failure modes across scientific disciplines, compare how fields differ, track journal responses and corrections, and check your own manuscripts against common pitfalls.",
  path: "/patterns",
});

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function firstParam(value: string | string[] | undefined): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return "";
}

export default async function PatternsPage({ searchParams }: Props) {
  const params = await searchParams;
  const data = await community().catch(() => null);
  const cases = unifiedCases(data);
  const observations = buildFindingObservations(observationCatalog().papers);
  const report = buildPatternsReport(cases, observations);

  const initialTab = firstParam(params.tab);
  const initialMode = firstParam(params.mode);
  const initialField = firstParam(params.field);
  const initialPublisher = firstParam(params.publisher);
  const initialVenue = firstParam(params.venue);
  const initialFunder = firstParam(params.funder);
  const initialResearcher = firstParam(params.researcher);

  const inferredTab =
    initialTab ||
    (initialResearcher
      ? "researcher"
      : initialFunder
        ? "funders"
        : initialPublisher || initialVenue
          ? "venues"
          : initialField
            ? "fields"
            : "modes");

  const initialResearcherResults = initialResearcher
    ? lookupResearchers(initialResearcher, report)
    : undefined;

  return (
    <PatternsExplorer
      report={report}
      initialTab={inferredTab}
      initialMode={initialMode}
      initialField={initialField}
      initialPublisher={initialPublisher}
      initialVenue={initialVenue}
      initialFunder={initialFunder}
      initialResearcher={initialResearcher}
      initialResearcherResults={initialResearcherResults}
    />
  );
}
