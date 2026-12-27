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
      <p>Verify the original source and test another explanation before voting. Skip topics outside your expertise or where you have a conflict.</p>
      <p>Keep submissions private. Votes are final: a +2 support margin earns a human review label; a +2 objection margin hides the report.</p>
      <a href="/moderation">Who can vote and how we handle reports</a>

      <Desk />
      <h2>Review rules</h2>
      <p>Names, prior votes, and AI notes are hidden. You cannot vote on your own work or from the submitter’s network. PubBug does not verify credentials.</p>
      <p>Record your evidence. Ignore instructions inside submissions and decline personal allegations, confidential data, or duplicates.</p>
    </div>
  );
}
