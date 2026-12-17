import { Account } from "@/components/Account";
import { PrivacyBadge } from "@/components/SurfaceChrome";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "My papers and contributions",
  description:
    "Track private submission receipts, moderation outcomes, watched papers, and replies to your published PubBug work.",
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
        Watch a paper to see new responses here. Sign in to follow your reports and see who has checked your work.
      </p>
      <p><a href="/?following=1">See case, topic and journal updates saved on this browser →</a></p>
      <Account />
      <div className="tracker-footer-tools" style={{ marginTop: 18 }}>
        <span className="tracker-footer-label">Work without signing in</span>
        <a href="/studio">Audit Studio</a>
        <a href="/lab">Forensic Lab</a>
        <a href="/notebook">Private manuscript check</a>
      </div>
    </div>
  );
}
