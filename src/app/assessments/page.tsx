import { AssessmentsExplorer } from "@/components/AssessmentsExplorer";
import { ReviewStatus } from "@/components/ReviewStatus";
import { buildAssessmentItems, parseAssessmentQuery } from "@/lib/domain/assessments";
import { unifiedCases } from "@/lib/ledger";
import { buildMetadata } from "@/lib/seo";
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
  const params = await searchParams;
  const initialQuery = parseAssessmentQuery(params);
  const rawPage = typeof params.page === "string" ? Math.floor(Number(params.page)) : 1;
  const initialPage = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const data = await community().catch(() => null);
  if (!data) {
    return (
      <div className={s.desk}>
        <h1 id="evidence-assessments-heading">Evidence assessments</h1>
        <p>
          We couldn’t load the assessment list. <a href="/assessments">Try again</a>
        </p>
      </div>
    );
  }
  const cases = unifiedCases(data);
  const items = buildAssessmentItems(data, cases);
  return (
    <div className={s.desk}>
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/">Home</a> / Evidence assessments
      </nav>
      <h1 id="evidence-assessments-heading">Evidence assessments</h1>
      <ReviewStatus data={data} active="assessments" />
      <AssessmentsExplorer
        items={items}
        mode="full"
        initialQuery={initialQuery}
        initialPage={initialPage}
        live
      />
    </div>
  );
}
