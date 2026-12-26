import { AssessmentsExplorer } from "@/components/AssessmentsExplorer";
import { JsonLd } from "@/components/JsonLd";
import { ReviewStatus } from "@/components/ReviewStatus";
import {
  ASSESSMENT_FULL_PAGE_SIZE,
  computeAssessmentFacets,
  filterAssessments,
  parseAssessmentQuery,
} from "@/lib/domain/assessments-client";
import { getHomeSnapshotBundle } from "@/lib/home-data";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import { community } from "@/lib/store";
import s from "./results.module.css";

export const dynamic = "force-dynamic";
export const metadata = buildMetadata({
  title: "Evidence assessments",
  description:
    "Search and filter every PubBug evidence assessment by verdict, topic, tag, journal, or year. See what the evidence supports and what still needs checking.",
  path: "/assessments",
});

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, data] = await Promise.all([
    searchParams,
    community().catch(() => null),
  ]);
  const initialQuery = parseAssessmentQuery(params);
  const rawPage = typeof params.page === "string" ? Math.floor(Number(params.page)) : 1;
  const initialPage = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  if (!data) {
    return (
      <div className={s.desk}>
        <h1 id="evidence-assessments-heading">Evidence assessments</h1>
        <p className="page-lead">
          How reviewers assessed public submissions — what the evidence supports, what was challenged, and what still needs checking.
        </p>
        <p>
          We couldn’t load the assessment list. <a href="/assessments">Try again</a>
        </p>
      </div>
    );
  }
  const { assessments } = getHomeSnapshotBundle(data);
  const filtered = filterAssessments(assessments, initialQuery);
  const initialFacets = computeAssessmentFacets(assessments, initialQuery);
  const totalPages = Math.max(1, Math.ceil(filtered.length / ASSESSMENT_FULL_PAGE_SIZE));
  const safePage = Math.min(initialPage, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * ASSESSMENT_FULL_PAGE_SIZE,
    safePage * ASSESSMENT_FULL_PAGE_SIZE,
  );

  return (
    <>
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "Evidence assessments",
            description:
              "How reviewers assessed public submissions — what the evidence supports, what was challenged, and what still needs checking.",
            path: "/assessments",
            totalItems: filtered.length,
            items: filtered.slice(0, 50).map((item) => {
              const entry: { name: string; path: string; description?: string } = {
                name: item.title,
                path: item.recordUrl,
              };
              if (item.reason) entry.description = item.reason;
              return entry;
            }),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Evidence assessments", path: "/assessments" },
          ]),
        ]}
      />
      <div className={s.desk}>
        <nav className="breadcrumb-bar" aria-label="Breadcrumb">
          <a href="/">Home</a> / Evidence assessments
        </nav>
        <h1 id="evidence-assessments-heading">Evidence assessments</h1>
        <p className="page-lead">
          How reviewers assessed public submissions — what the evidence supports, what was challenged, and what still needs checking.
        </p>
        <ReviewStatus data={data} active="assessments" />
        <AssessmentsExplorer
          items={pageItems}
          mode="full"
          initialQuery={initialQuery}
          initialPage={safePage}
          initialFacets={initialFacets}
          totalCount={assessments.length}
          filteredTotalCount={filtered.length}
          lazySource="/api/home-data?part=assessments"
          live
        />
      </div>
    </>
  );
}
