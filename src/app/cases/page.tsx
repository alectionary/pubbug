import { Plus } from "lucide-react";
import { CasesDirectory } from "@/components/CasesDirectory";
import { JsonLd } from "@/components/JsonLd";
import { SyncStatus } from "@/components/SurfaceChrome";
import { unifiedCases } from "@/lib/ledger";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Open investigation cases · Reproducible scientific ledger",
  description:
    "Browse PubBug's open scientific investigation ledger: reproducible math proofs, source-data anomalies, figure checks, and methods questions indexed by DOI.",
  path: "/cases",
  ogImage: {
    url: "/api/og/page-cases",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug Open Investigation Cases",
  },
});

export default async function Page() {
  const data = await community().catch(() => null);
  const cases = unifiedCases(data);
  const rows = cases.map((c) => ({
    slug: c.slug,
    caseId: c.caseId,
    pbId: c.pbId,
    canonicalPath: c.canonicalPath,
    title: c.title,
    paperTitle: c.paperTitle,
    doi: c.doi,
    journal: c.journal,
    year: c.year,
    location: c.location,
    status: c.status,
    epistemicClass: c.epistemicClass,
    hasProof: Boolean(c.proof),
    priorityTier: c.triage?.priorityTier,
    structuralSeverity: c.triage?.structuralSeverity,
    totalCitations:
      c.triage?.downstreamImpact.totalCitations ?? c.works[0]?.citations ?? 0,
    evidenceKinds: c.evidenceBlocks.map((b) => b.kind),
    reproductions: c.reproductions,
    challenges: c.challenges,
    impact: c.impact,
  }));

  return (
    <div className="narrow-wide">
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "PubBug Open Investigation Cases",
            description:
              "Unified ledger of scientific verification cases indexed by DOI with typed evidence blocks and epistemic status.",
            path: "/cases",
            items: cases.slice(0, 50).map((c) => ({
              name: `${c.title} (${c.journal}${c.year > 0 ? `, ${c.year}` : ""})`,
              path: c.canonicalPath,
              description: c.summary || c.question,
            })),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Cases", path: "/cases" },
          ]),
        ]}
      />
      <div className="page-head">
        <div>
          <div className="eyebrow-row">
            <SyncStatus
              state={data ? "live" : "static-ledger"}
              label={
                data
                  ? "Canonical DOI ledger · Live"
                  : "Canonical DOI ledger · Synced snapshot"
              }
            />
          </div>
          <h1>Investigation cases</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Every open verification case in one neutral ledger. Inspect the exact table, figure, or calculation and reproduce or challenge it.
          </p>
        </div>
        <div className="actions">
          <a className="run" href="/checks">
            Question queue
          </a>
          <a className="run" href="/api/cases">
            JSON API
          </a>
          <a className="cta" href="/contribute">
            <Plus size={15} aria-hidden="true" /> Report a case
          </a>
        </div>
      </div>

      <CasesDirectory cases={rows} />
    </div>
  );
}
