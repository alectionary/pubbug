import { ReferenceMonitor } from "@/components/ReferenceMonitor";
import { Account } from "@/components/Account";
import { PrivacyBadge } from "@/components/SurfaceChrome";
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
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/">Papers</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">My papers</span>
      </nav>
      <div className="eyebrow-row">
        <PrivacyBadge boundary="local-browser" compact />
        <span className="pill">No account needed for local tools</span>
      </div>
      <h1>My papers and contributions</h1>
      <p className="page-lead">
        Watch a paper to see new replies here. Sign in to track your reports and check who reviewed them.
      </p>
      <p><a href="/?following=1">See case, topic and journal updates saved in this browser →</a></p>
      <p><a href="/screen">Recheck a saved reference list for new findings or retractions →</a></p>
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
