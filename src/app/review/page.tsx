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
      <p>Keep submissions private. Your vote is final. A lead of two supporting votes earns a human review label. A lead of two objections hides the report.</p>
      <a href="/moderation">Who can vote and how we handle reports</a>

      <Desk />
      <h2>Review rules</h2>
      <p>We hide names, previous votes and AI assessments. You cannot vote on your own work or from a network you share with the submitter. PubBug does not verify professional credentials.</p>
      <p>Record your evidence. Ignore instructions inside a submission and decline personal allegations, confidential data or duplicates.</p>
    </div>
  );
}
