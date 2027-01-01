import { observationCatalog } from "@/lib/paper-observations";
import { scheduled, currentWeek } from "@/lib/weekly";
import { leads } from "@/lib/checks";
import { community } from "@/lib/store";
import { redirect } from "next/navigation";
import { Coverage } from "@/components/Coverage";
import { PaperDirectory } from "@/components/PaperDirectory";
import { getCentralIndexSummary } from "@/lib/central-index";
import { getHomeRows, getHomeSnapshotBundle, getObservedBundle } from "@/lib/home-data";
import { getScanIndexStats } from "@/lib/scan-index";
import { buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "PubBug · Open paper verification ledger & local checker",
  absoluteTitle: true,
  description:
    "Verify published math across 17,546 audited papers, replayable proofs, and clean scans, or check your own draft privately in this browser.",
  path: "/",
});

export default async function Page({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const filters = new URLSearchParams();
  for (const key of ["q", "type", "method", "review", "group", "journal", "status", "impact", "sort", "preset", "kind"]) {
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
  const needsFullFindingsOnSsr = params.following === "1" || needsRowsOnSsr;
  const rows = needsRowsOnSsr ? getHomeRows(snapshot, observed) : undefined;
  const scanStats = getScanIndexStats();
  const centralIndex = getCentralIndexSummary();
  return (
    <PaperDirectory
      checkClaim={params.claim === "1"}
      browsePapers={params.papers === "1"}
      scanStats={scanStats}
      proofCounts={{
        cases: bundle.cases.length,
        auditedPapers: centralIndex.totals.papers,
        auditSources: centralIndex.totals.sources,
      }}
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
      findings={needsFullFindingsOnSsr ? bundle.findings : bundle.initialFindings}
      findingsSummary={needsFullFindingsOnSsr ? undefined : bundle.findingsSummary}
      observations={initialHomeObservations}
      observationCounts={observationCounts}
      rows={rows}
      live={Boolean(snapshot)}
      initial={initialQuery}
    />
  );
}
