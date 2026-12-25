import { Suspense } from "react";
import { ObservationsExplorer } from "@/components/ObservationsExplorer";
import { buildFindingObservations } from "@/lib/domain/finding-observations";
import { observationCatalog } from "@/lib/paper-observations";
import { buildMetadata } from "@/lib/seo";
import styles from "@/components/PaperRecord.module.css";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  path: "/observations",
  title: "Statistical and workbook observations in published papers",
  description:
    "Filterable checks of published tables, seeded random-number streams, and source workbooks. Each observation links to the paper and shows the calculation.",
});

export default async function Observations({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; q?: string }>;
}) {
  const params = await searchParams;
  const papers = observationCatalog().papers;
  const items = buildFindingObservations(papers);
  const noteTotal = papers.reduce((sum, p) => sum + p.notes.length, 0);
  return (
    <div className={styles.record}>
      <div className={styles.back}>
        <a href="/?papers=1">Find a paper</a> / Observations
      </div>
      <h1>Statistical and workbook observations</h1>
      <p>
        {noteTotal} observations across {papers.length} papers, plus 3 Blacklight PRNG replays.
        Filter by finding type or search by DOI, seed, formula or method.
      </p>
      <Suspense fallback={<p role="status">Loading observations…</p>}>
        <ObservationsExplorer
          items={items}
          initialType={params.type}
          initialQuery={params.q || ""}
        />
      </Suspense>
    </div>
  );
}
