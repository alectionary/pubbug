import { reviewLine, reviewStanding } from "@/lib/domain/result-check";
import { PaperContext } from "@/components/PaperContext";
import { community } from "@/lib/store";
import { unifiedCases } from "@/lib/ledger";
import { SuperValidator, type PriorCaseSummary } from "@/components/SuperValidator";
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
  const cases: PriorCaseSummary[] = unifiedCases(snapshot).map((c) => ({
    review: reviewLine(reviewStanding(c,snapshot)),
    canonicalPath: c.canonicalPath,
    question: c.question,
    location: c.location,
    status: c.status,
    response: c.response,
    title: c.title,
    slug: c.slug,
    doi: c.doi,
    pmid: c.pmid,
    pmcid: c.pmcid,
    works: c.works.map((w) => ({
      doi: w.doi,
      pmid: w.pmid,
      pmcid: w.pmcid,
    })),
  }));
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
              "Check a paper by DOI, PMID, arXiv ID, PDF, or pasted text",
              "Look up a researcher's published papers via OpenAlex, retractions, and PubBug",
              "Check a private draft locally (PDF, Excel/CSV, JATS XML, Python/Jupyter, and BibTeX)",
              "Optional review with your agent, API key or local model",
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
        cases={cases}
        initialTarget={initialTarget}
        initialMode={mode === "text" ? "Paste text" : mode === "pdf" ? "PDF" : "Paper ID"}
        initialQuery={typeof q === "string" ? q : ""}
        showOverviewBand
      />
    </>
  );
}
