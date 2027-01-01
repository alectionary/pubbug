import AuthorReview from "./AuthorReview";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

const reviewDescription =
  "Catch percentage, p-value, total, and wording issues in a private draft before submission. Files stay on this device.";

export const metadata = buildMetadata({
  title: "Review your manuscript before submission",
  description: reviewDescription,
  path: "/author-review",
  ogImage: "/api/og/page-author-review",
});

export default function Page() {
  return (
    <>
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Pre-submission Review",
            description: reviewDescription,
            path: "/author-review",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Pre-submission review", path: "/author-review" },
          ]),
        ]}
      />
      <AuthorReview />
    </>
  );
}
