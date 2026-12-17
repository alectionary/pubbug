import { Account } from "@/components/Account";
import { PrivacyBadge } from "@/components/SurfaceChrome";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "My Contributions",
  description:
    "Track private submission receipts, moderation outcomes, watched papers, and replies to your published PubBug work.",
  path: "/me",
  robots: { index: false, follow: false },
});

export default function Page() {
  return (
    <div className="narrow">
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/community">Community</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">My work</span>
      </nav>
      <div className="eyebrow-row">
        <PrivacyBadge boundary="local-browser" compact />
        <span className="pill">No account needed for local tools</span>
      </div>
      <h1>My contributions</h1>
      <p className="page-lead">
        Sign in to track submission receipts, moderation outcomes, watched papers, and replies. Local PDF and spreadsheet checks in Studio and Forensic Lab never require an account.
      </p>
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
