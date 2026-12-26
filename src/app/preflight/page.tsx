import { JsonLd } from "@/components/JsonLd";
import { PreflightGate } from "@/components/PreflightGate";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

const preflightDescription =
  "Check Excel (.xlsx/.csv) and JATS XML (.xml/.nxml) files in your browser before you submit. Nothing is uploaded or written to the public record.";

export const metadata = buildMetadata({
  title: "Pre-submission check · Local Excel and JATS XML",
  description: preflightDescription,
  path: "/preflight",
  ogImage: "/api/og/page-preflight",
});

export default function Page() {
  return (
    <>
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Pre-submission Preflight",
            description: preflightDescription,
            path: "/preflight",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Pre-submission check", path: "/preflight" },
          ]),
        ]}
      />
      <PreflightGate />
    </>
  );
}
