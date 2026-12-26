import { FollowNavigation } from "@/components/FollowNavigation";
import { ReferenceMonitor } from "@/components/ReferenceMonitor";
import { QuestionUpdates } from "@/components/QuestionWatch";
import { Account } from "@/components/Account";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "My papers and contributions",
  description:
    "Follow your reports, watched papers, moderation results and replies on PubBug.",
  path: "/me",
  robots: { index: false, follow: false },
});

export default function Page() {
  return (
    <div className="narrow">
      <h1>My papers and replies</h1>
      <p className="page-lead">Follow replies and watch papers without signing in. Sign in to see who reviewed your reports.</p>
      <FollowNavigation active="papers"/>
      <QuestionUpdates />
      <Account />
      <ReferenceMonitor />
      <div className="tracker-footer-tools" style={{ marginTop: 18 }}>
        <span className="tracker-footer-label">Work without signing in</span>
        <a href="/studio">Audit Studio</a>
        <a href="/lab">Forensic Lab</a>
        <a href="/notebook">Private manuscript check</a>
      </div>
    </div>
  );
}
