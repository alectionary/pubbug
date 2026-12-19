import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Check your manuscript privately before submission",
  description:
    "Check manuscript calculations in your browser for free. Choose whether to share text for an AI review. PubBug never publishes your draft or findings.",
  path: "/notebook",
  ogImage: {
    url: "/api/og/page-notebook",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Private AI Pre-Submission Manuscript Checker on PubBug",
  },
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Private Manuscript Checker",
            description:
              "Check draft calculations locally before submission. AI review is optional and nothing is published.",
            path: "/notebook",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Manuscript notebook", path: "/notebook" },
          ]),
        ]}
      />
      {children}
    </>
  );
}
