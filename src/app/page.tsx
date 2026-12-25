import { observationCatalog } from "@/lib/paper-observations";
import { scheduled, currentWeek } from "@/lib/weekly";
import { leads } from "@/lib/checks";
import { community } from "@/lib/store";
import { redirect } from "next/navigation";
import { Coverage } from "@/components/Coverage";
import { PaperDirectory } from "@/components/PaperDirectory";
import { getHomeRows, getHomeSnapshotBundle, getObservedBundle } from "@/lib/home-data";
import { getScanIndexStats } from "@/lib/scan-index";
import { buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "PubBug · Does the result hold up?",
  absoluteTitle: true,
  description:
    "Check your draft privately before you publish. Look up a paper by title or DOI to see what readers checked and whether the journal published a correction.",
  path: "/",
});

export default async function Page({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const filters = new URLSearchParams();
  for (const key of ["q", "type", "method", "review", "group", "journal", "status", "impact", "sort", "preset"]) {
    const value = params[key];
    if (typeof value === "string" && value) filters.set(key, value);
  }
  if (filters.size && !(filters.size === 1 && filters.has("q"))) redirect("/cases?" + filters);
  const snapshot = await community().catch(() => null);
  const bundle = getHomeSnapshotBundle(snapshot);
  const weekly = leads.find((item) => item.slug === scheduled(currentWeek()));
  const observed = observationCatalog().papers;
  const { initialHomeObservations, observationCounts } = getObservedBundle(observed);
  const initialQuery = filters.get("q") || "";
  const needsRowsOnSsr = params.papers === "1" || params.claim === "1" || Boolean(initialQuery);
  const rows = needsRowsOnSsr ? getHomeRows(snapshot, observed) : undefined;
  const scanStats = getScanIndexStats();
  return (
    <PaperDirectory
      checkClaim={params.claim === "1"}
      browsePapers={params.papers === "1"}
      scanStats={scanStats}
      coverage={
        <Coverage
          published={bundle.cases.length}
          corrected={bundle.correctedCount}
          retracted={bundle.retractedCount}
          cleanPasses={scanStats.totalPapers}
          groups={bundle.groups}
          years={bundle.yearBuckets}
        />
      }
      weekly={weekly ? { slug: weekly.slug, question: weekly.question } : null}
      following={params.following === "1"}
      findings={bundle.findings}
      observations={initialHomeObservations}
      observationCounts={observationCounts}
      assessments={bundle.homeAssessments.initialItems}
      assessmentFacets={bundle.homeAssessments.initialFacets}
      assessmentTotal={bundle.homeAssessments.totalCount}
      rows={rows}
      live={Boolean(snapshot)}
      initial={initialQuery}
    />
  );
}
