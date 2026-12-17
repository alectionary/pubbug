import { PaperContext } from "@/components/PaperContext";
import { community } from "@/lib/store";
import { SuperValidator } from "@/components/SuperValidator";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Check a paper, passage or private draft",
  description:
    "Look up a paper, check a calculation or read the evidence behind published findings.",
  path: "/validate",
  ogImage: {
    url: "/api/og/page-audit",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug Paper check",
  },
});

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; q?: string }>;
}) {
  const { mode, q } = await searchParams;
  const snapshot = await community().catch(() => null);
  const initialTarget =
    mode === "collaborator" || mode === "draft" ? mode : "paper";

  return (
    <>
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Paper check",
            description:
              "Check a paper and see the evidence behind each result.",
            path: "/validate",
            featureList: [
              "Paper validation by DOI, PMID, arXiv ID, PDF, or text",
              "Collaborator portfolio due diligence via OpenAlex, retractions, and PubBug ledger",
              "Private zero-upload draft validation for PDF, Excel/CSV, JATS XML, Python/Jupyter, and BibTeX",
              "Optional review with Codex, Claude Code or a hosted model",
            ],
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Paper check", path: "/validate" },
          ]),
        ]}
      />
      <PaperContext query={q} task="Check this paper" />
      <SuperValidator
        snapshot={snapshot}
        initialTarget={initialTarget}
        initialMode={mode === "text" ? "Paste text" : mode === "pdf" ? "PDF" : "Paper ID"}
        initialQuery={typeof q === "string" ? q : ""}
        showOverviewBand
      />
    </>
  );
}
