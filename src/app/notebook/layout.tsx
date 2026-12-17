import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Check Your Manuscript Privately Before Submission",
  description:
    "Open a draft PDF or paste manuscript text to check reported statistics, p-values, percentages, and wording locally in your browser. No upload or account required.",
  path: "/notebook",
  ogImage: {
    url: "/api/og/page-notebook",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Private Pre-Submission Manuscript Checker on PubBug",
  },
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Pre-Submission Manuscript Checker",
            description:
              "Private browser-local statistical and numerical consistency checker for draft manuscripts before journal submission.",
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
