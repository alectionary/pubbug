import AuthorReview from "./AuthorReview";
import { buildMetadata } from "@/lib/seo";
export const metadata = buildMetadata({
  title: "PubBug Review · Review your manuscript before submission",
  description:
    "Check a private draft, test your conclusions against the evidence and track changes across revisions.",
  path: "/author-review",
});
export default function Page() {
  return <AuthorReview />;
}
