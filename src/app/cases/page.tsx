import { Plus } from "lucide-react";
import { Explorer } from "@/components/Explorer";
import { JsonLd } from "@/components/JsonLd";
import { SyncStatus } from "@/components/SurfaceChrome";
import { resolutionCounts, unifiedCases } from "@/lib/ledger";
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
  const counts = resolutionCounts(cases);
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
                  ? "Community reviews included"
                  : "Saved cases only · Community reviews unavailable"
              }
            />
          </div>
          <h1>Investigation cases</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Open a case to see how someone checked a result. Choose the paper’s title to read all its cases and comments.
          </p>
        </div>
        <div className="actions">
          <a className="run" href="/checks">
            Find a case to review
          </a>
          <a className="run" href="/literature">Explore later papers</a>
          <a className="run" href="/api/cases">
            JSON API
          </a>
          <a className="cta" href="/contribute">
            <Plus size={15} aria-hidden="true" /> Report a calculation
          </a>
        </div>
      </div>

      <p className="actions" aria-label="Case outcomes">
        <strong>{counts.outstanding} still open</strong>
        {Object.entries(counts).filter(([status, total]) => status !== "outstanding" && total > 0).map(([status,total]) =>
          <a key={status} href={"/cases?status="+status}>{total} {status}</a>)}
      </p>
      <Explorer snapshot={data} />
    </div>
  );
}
