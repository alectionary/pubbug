import { PaperContext } from "@/components/PaperContext";
import { Screener } from "@/components/Screener";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Bulk reference, BibTeX, and retraction screener",
  description:
    "Screen up to 100 DOIs, PMIDs, BibTeX or RIS exports from Zotero, or a paper's reference list for PubBug findings, comments, and retractions for free.",
  path: "/screen",
  ogImage: {
    url: "/api/og/page-screen",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Bulk Reference and Retraction Screener on PubBug",
  },
});

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; ids?: string }>;
}) {
  const { source, ids } = await searchParams;
  return (
    <>
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Reference & Library Screener",
            description:
              "Screen up to 100 DOIs, PMIDs, or Zotero BibTeX/RIS files for retractions, open checks, and verified statistical findings.",
            path: "/screen",
            featureList: [
              "Bulk DOI and PubMed ID screening",
              "Zotero BibTeX and RIS file parsing",
              "Retraction and erratum alerts",
              "PubBug finding and comment lookup",
            ],
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Reference screener", path: "/screen" },
          ]),
        ]}
      />
      <PaperContext query={source} task="Check references" />
      <Screener initialSource={source || ""} initialIds={ids || ""} />
    </>
  );
}
