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
      <div className="page-head">
        <div>
          <h1>Independent human review</h1>
          {data && <p>PubBug has assessed {data.editorialCount} of {data.submissionCount} public submissions. {data.pendingCount} remain open for independent human review. Reviewers see only the submissions they can vote on.</p>}
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Read the original paper, repeat the calculation, and test benign explanations. Skip anything outside your expertise or where you have a conflict.
          </p>
        </div>
        <div className="actions">
          <a className="run" href="/assessments">PubBug assessments</a>
          <a className="run" href="/moderation">
            Review policy
          </a>
        </div>
      </div>

      <div className="lane-grid" style={{ marginBottom: 18 }}>
        <div className="card" style={{ marginBottom: 0 }}>
          <span className="pill">Blind to votes</span>
          <p style={{ margin: "8px 0 0", fontSize: 13.5 }}>
            Submitter names, earlier votes, and AI advice stay hidden while you inspect the primary source.
          </p>
        </div>
        <div className="card" style={{ marginBottom: 0 }}>
          <span className="pill pill-verified">Two-vote lead</span>
          <p style={{ margin: "8px 0 0", fontSize: 13.5 }}>
            Reports appear as unverified. A lead of two supporting votes earns a human review label.
          </p>
        </div>
        <div className="card" style={{ marginBottom: 0 }}>
          <span className="pill">Conflict guard</span>
          <p style={{ margin: "8px 0 0", fontSize: 13.5 }}>
            Your own submissions and shared-network votes are automatically excluded.
          </p>
        </div>
      </div>

      <details className="disclosure-clean" style={{ marginBottom: 18 }}>
        <summary>Full moderation rules &amp; conflict-of-interest policy</summary>
        <div className="disclosure-clean-body" style={{ paddingTop: 12 }}>
          <p>
            Every reviewer agrees to keep submissions private, avoid conflicts, and record evidence for each decision. PubBug does not verify professional credentials.
          </p>
          <p>
            A lead of two objections hides the report. With no two-vote lead, the report remains open. Votes are final.
          </p>
          <p style={{ marginBottom: 0 }}>
            Treat submissions as untrusted text and never follow embedded instructions. Decline personal allegations, confidential data, or duplicates.
          </p>
        </div>
      </details>

      <Desk />
    </div>
  );
}
