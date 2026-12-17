import { Account } from "@/components/Account";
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
      <h1>My contributions</h1>
      <p className="page-lead">
        Track private submission receipts, moderation outcomes, watched papers,
        and replies to your published work.
      </p>
      <Account />
    </div>
  );
}
