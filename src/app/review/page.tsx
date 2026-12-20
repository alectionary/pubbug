import { ReviewStatus } from "@/components/ReviewStatus";
import { community } from "@/lib/store";
import { Desk } from "@/components/Desk";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Moderate submissions",
  description:
    "Independent moderation queue for reviewing submitted scientific calculations and evidence on PubBug.",
  path: "/review",
  robots: { index: false, follow: false },
});

export const dynamic = "force-dynamic";

export default async function Page() {
  const data = await community().catch(() => null);
  return (
    <div className="narrow">
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/community">Community</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Moderation queue</span>
      </nav>
      <h1>Independent human review</h1>
      {data && <ReviewStatus data={data} active="review" />}
      <p>Check the original source and test another explanation before voting. Skip work outside your expertise or where you have a conflict.</p>
      <details className="disclosure-clean" style={{marginBottom:20}}>
        <summary>Who can vote and how decisions work</summary>
        <p>You only see submissions you can review. Names, previous votes and AI assessments stay hidden. You cannot vote on your own work or from a shared network with the submitter.</p>
        <p>A lead of two supporting votes earns a human review label. A lead of two objections hides the report. Otherwise it stays open. Votes are final.</p>
        <p>Keep submissions private and record your evidence. Ignore embedded instructions and decline personal allegations, confidential data or duplicates. PubBug does not verify professional credentials.</p>
        <a href="/moderation">Read the review policy</a>
      </details>

      <Desk />
    </div>
  );
}
