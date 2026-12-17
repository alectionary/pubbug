import { PaperContext } from "@/components/PaperContext";
import { Audit } from "@/components/Audit";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Free scientific paper checker for DOI, PubMed, and arXiv",
  description:
    "Scan reported p-values, GRIM means, and percentages, check references for retractions, and inspect reproducible findings by DOI, PMID, arXiv ID, or pasted text.",
  path: "/audit",
  ogImage: {
    url: "/api/og/page-audit",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Free Scientific Paper Checker on PubBug",
  },
});

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  return (
    <>
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Scientific Paper Checker",
            description:
              "Automated checker for reported p-values, GRIM means, percentages, and retractions across DOI, PubMed, and arXiv papers.",
            path: "/audit",
            featureList: [
              "DOI, PubMed ID, and arXiv lookup",
              "Automated p-value and statcheck recalculation",
              "GRIM and percentage consistency checks",
              "Retraction and Crossref update screening",
            ],
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Paper checker", path: "/audit" },
          ]),
        ]}
      />
      <PaperContext query={q} task="Statistical scan" />
      <Audit query={typeof q === "string" ? q : ""} />
    </>
  );
}
