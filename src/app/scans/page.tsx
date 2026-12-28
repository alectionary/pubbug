import { FlaggedPapers } from "@/components/FlaggedPapers";
import { JsonLd } from "@/components/JsonLd";
import { paperLink } from "@/lib/community-meta";
import { flaggedPapers } from "@/lib/flagged-papers";
import { ScanIndexExplorer } from "@/components/ScanIndexExplorer";
import s from "@/components/ScanIndexExplorer.module.css";
import { isScanSuiteId, type ScanSuiteId } from "@/lib/domain/scan-registry";
import {
  getScanIndexStats,
  getScanRuns,
  searchScanIndex,
  type ScanCurrencyFilter,
  type ScanSortMode,
} from "@/lib/scan-index";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

const scansDescription =
  "Find papers that passed specific checks or raised a flag. See what PubBug checked and read the evidence behind each finding.";

export const metadata = buildMetadata({
  title: "Scanned papers",
  description: scansDescription,
  path: "/scans",
  ogImage: "/api/og/page-scans",
});

const VALID_CURRENCIES = new Set<ScanCurrencyFilter>(["all", "latest", "outdated", "multi"]);
const VALID_SORTS = new Set<ScanSortMode>(["relevance", "checks", "citations", "recent", "year"]);

export default async function ScansPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    result?: string;
    topic?: string;
    priority?: string;
    suite?: string;
    currency?: string;
    sort?: string;
    page?: string;
  }>;
}) {
  const params = await searchParams;
  const q = String(params.q || "").trim().slice(0, 240);
  if (params.result === "flagged") {
    const flagged = flaggedPapers();
    return (
      <>
        <JsonLd
          data={[
            collectionListJsonLd({
              name: "Scanned papers · Flagged",
              description: scansDescription,
              path: "/scans",
              totalItems: flagged.length,
              items: flagged.slice(0, 30).map((paper) => ({
                name: paper.title,
                path: paperLink(paper.doi),
              })),
            }),
            breadcrumbJsonLd([
              { name: "PubBug", path: "/" },
              { name: "Scanned papers", path: "/scans" },
            ]),
          ]}
        />
        <div className={s.crumbWrap}>
          <div className={s.crumbBar}>
            <a className={s.crumbLink} href={"/investigations/rechecks?q="+encodeURIComponent(q)+"#directory"}>Search external audit reports and rechecks →</a>
          </div>
        </div>
        <FlaggedPapers
          papers={flagged}
          initialQuery={q}
          initialTopic={String(params.topic || "")}
          initialPriority={String(params.priority || "")}
        />
      </>
    );
  }
  const rawSuite = String(params.suite || "").trim();
  const suite: ScanSuiteId | "" = rawSuite && isScanSuiteId(rawSuite) ? rawSuite : "";
  const rawCurrency = String(params.currency || "all").trim() as ScanCurrencyFilter;
  const currency: ScanCurrencyFilter = VALID_CURRENCIES.has(rawCurrency) ? rawCurrency : "all";
  const rawSort = String(params.sort || "relevance").trim() as ScanSortMode;
  const sort: ScanSortMode = VALID_SORTS.has(rawSort) ? rawSort : "checks";
  const page = Math.max(1, Number.parseInt(String(params.page || "1"), 10) || 1);

  const stats = getScanIndexStats();
  const runs = getScanRuns(50);
  const initialResult = searchScanIndex({ q, suite, currency, sort, page, limit: 20 });

  return (
    <>
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "Scanned papers",
            description: scansDescription,
            path: "/scans",
            totalItems: stats.totalPapers,
            items: initialResult.papers.map((paper) => ({
              name: paper.title,
              path: paperLink(paper.doi || paper.paperKey),
            })),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Scanned papers", path: "/scans" },
          ]),
        ]}
      />
      <div className={s.crumbWrap}>
        <div className={s.crumbBar}>
          <a className={s.crumbLink} href={"/investigations/rechecks?q="+encodeURIComponent(q)+"#directory"}>Search external audit reports and rechecks →</a>
        </div>
      </div>
      <ScanIndexExplorer
        stats={stats}
        runs={runs}
        initialResult={initialResult}
        initialQuery={q}
        initialSuite={suite}
        initialCurrency={currency}
        initialSort={sort}
      />
    </>
  );
}
