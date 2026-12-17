import { SuperValidator } from "@/components/SuperValidator";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Super Paper Validator · Check a paper, collaborator, or draft",
  description:
    "Run every forensic, statistical, spreadsheet, ML code, citation, and logical check on any paper, collaborator, or private draft. Pay per shot or connect your own agent.",
  path: "/validate",
  ogImage: {
    url: "/api/og/page-audit",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug Super Paper Validator",
  },
});

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; q?: string }>;
}) {
  const { mode, q } = await searchParams;
  const initialTarget =
    mode === "collaborator" || mode === "draft" ? mode : "paper";

  return (
    <>
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Super Paper Validator",
            description:
              "All-in-one scientific paper, collaborator, and unpublished draft validator covering statistics, logic, spreadsheets, ML code, citations, and 2-pass Overturn-Challenged AI audits.",
            path: "/validate",
            featureList: [
              "Paper validation by DOI, PMID, arXiv ID, PDF, or text",
              "Collaborator portfolio due diligence via OpenAlex, retractions, and PubBug ledger",
              "Private zero-upload draft validation for PDF, Excel/CSV, JATS XML, Python/Jupyter, and BibTeX",
              "Pay-per-shot hosted 2-pass Overturn-Challenged AI audits or free BYO-agent MCP/API execution",
            ],
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Super Paper Validator", path: "/validate" },
          ]),
        ]}
      />
      <SuperValidator
        initialTarget={initialTarget}
        initialQuery={typeof q === "string" ? q : ""}
        showOverviewBand
      />
    </>
  );
}
