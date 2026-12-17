import { Workbench } from "@/components/Workbench";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Scientific audit workbench · Interactive proof replay",
  description:
    "Edit denominators, test competing assumptions, and replay published statistical calculations live in your browser on PubBug.",
  path: "/workbench",
  ogImage: {
    url: "/api/og/page-workbench",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug Scientific Audit Workbench",
  },
});

export default function Page() {
  return (
    <>
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Scientific Audit Workbench",
            description:
              "Interactive calculator workbench for testing assumptions and replaying published mathematical proofs.",
            path: "/workbench",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Workbench", path: "/workbench" },
          ]),
        ]}
      />
      <Workbench />
    </>
  );
}
