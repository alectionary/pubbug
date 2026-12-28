import { JsonLd } from "@/components/JsonLd";
import { ObservationsExplorer } from "@/components/ObservationsExplorer";
import styles from "@/components/PaperRecord.module.css";
import {
  FINDING_TYPES,
  findingTypeMeta,
  isFindingTypeId,
  type FindingObservation,
  type FindingTypeId,
} from "@/lib/domain/finding-types";
import { getObservedBundle } from "@/lib/home-data";
import { observationCatalog } from "@/lib/paper-observations";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  path: "/observations",
  title: "Image, table and workbook observations in published papers",
  description:
    "Filterable checks of published figures, tables, seeded random-number streams, and source workbooks. Each observation links to the paper and shows the comparison.",
});

const INITIAL_LIMIT = 40;

function matchesObservationQuery(item: FindingObservation, rawQuery: string): boolean {
  const words = rawQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = [
    item.id,
    item.title,
    item.lead,
    item.doi,
    item.pmcid ?? "",
    item.pmid ? "pmid:" + item.pmid : "",
    item.journal,
    item.year > 0 ? String(item.year) : "",
    item.kindLabel,
    item.searchText,
    ...(item.priorWork ?? []),
    ...item.findingTypes.map((id) => {
      const meta = findingTypeMeta(id);
      return `${meta.label} ${meta.searchHints}`;
    }),
  ]
    .join(" ")
    .toLowerCase();
  return words.every((word) => haystack.includes(word));
}

export default async function Observations({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; q?: string }>;
}) {
  const params = await searchParams;
  const papers = observationCatalog().papers;
  const { observations } = getObservedBundle(papers);
  const noteTotal = papers.reduce((sum, p) => sum + p.notes.length, 0);

  const initialType: "all" | FindingTypeId = isFindingTypeId(params.type)
    ? params.type
    : "all";
  const initialQuery = (params.q || "").trim();

  const queryMatched = initialQuery
    ? observations.filter((item) => matchesObservationQuery(item, initialQuery))
    : observations;
  const visible =
    initialType === "all"
      ? queryMatched
      : queryMatched.filter((item) => item.findingTypes.includes(initialType));

  const availableTypeIds = FINDING_TYPES.filter((meta) =>
    observations.some((item) => item.findingTypes.includes(meta.id)),
  ).map((meta) => meta.id);
  const initialTypeCounts = Object.fromEntries(
    availableTypeIds.map((id) => [
      id,
      queryMatched.filter((item) => item.findingTypes.includes(id)).length,
    ]),
  ) as Partial<Record<FindingTypeId, number>>;

  const initialSlice = visible.slice(0, INITIAL_LIMIT);

  return (
    <>
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "Image, table and workbook observations",
            description:
              "Image, table, random-number, and spreadsheet observations linked directly to published papers for verification.",
            path: "/observations",
            totalItems: observations.length,
            items: observations.slice(0, 50).map((item) => ({
              name: item.title,
              path: item.path,
              description: item.lead,
            })),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Observations", path: "/observations" },
          ]),
        ]}
      />
      <div className={styles.record} style={{ overflowWrap: "anywhere" }}>
        <div className={styles.back} style={{ minHeight: 36, display: "flex", alignItems: "center", gap: 6 }}>
          <a href="/?papers=1" style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }}>Find a paper</a> / Observations
        </div>
        <h1>Image, table and workbook observations</h1>
        <p className="page-lead" style={{ maxWidth: "66ch", lineHeight: 1.55 }}>
          {noteTotal} observations across {papers.length} papers, plus three random-number replays. Open the <a href="/image-audits">image audits</a> for side-by-side comparisons, or browse <a href="/cases">full findings</a>. Filter by type or search by DOI, seed, formula, or method.
        </p>
        <ObservationsExplorer
          items={initialSlice}
          initialType={initialType}
          initialQuery={initialQuery}
          totalCount={observations.length}
          initialAllCount={queryMatched.length}
          filteredTotalCount={visible.length}
          initialTypeCounts={initialTypeCounts}
          availableTypeIds={availableTypeIds}
          lazySource="/api/home-data?part=observations"
        />
      </div>
    </>
  );
}
