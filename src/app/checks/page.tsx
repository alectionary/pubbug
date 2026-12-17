import { board } from "@/lib/checks";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";
import { Board } from "@/components/Board";
import { JsonLd } from "@/components/JsonLd";
import { SyncStatus } from "@/components/SurfaceChrome";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = buildMetadata({
  title: "Open checks in published papers",
  description:
    "Browse open figure, spreadsheet, and math checks across Nature, Science, Cell, and medical journals on PubBug. Reproduce a discrepancy or post a benign explanation.",
  path: "/checks",
  ogImage: {
    url: "/api/og/page-checks",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Open Checks in Published Papers on PubBug",
  },
});

export default async function Page() {
  const data = await community().catch(() => null);
  return (
    <div className="narrow-wide">
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "Open Research Checks on PubBug",
            description:
              "Published figures, tables, spreadsheets, and calculations open for independent verification.",
            path: "/checks",
            items: unifiedCases(data).slice(0, 40).map((c) => ({
              name: `${c.paperTitle} (${c.journal}, ${c.year})`,
              path: c.canonicalPath,
              description: c.question,
            })),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Open checks", path: "/checks" },
          ]),
        ]}
      />
      <div className="page-head">
        <div>
          <div className="eyebrow-row">
            <a className="kicker" href="/start" style={{ marginBottom: 0 }}>
              Try a 2-minute guided check →
            </a>
            {!data && <SyncStatus state="static-ledger" />}
          </div>
          <h1>Open checks in published papers</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Pick a question in your field and check the original table, figure, or source file. Confirming a discrepancy or posting the benign explanation that clears it strengthens the record.
          </p>
        </div>
        <div className="actions">
          <a className="run" href="/cases">
            All cases ledger
          </a>
          <a className="cta" href="/contribute">
            Report a check →
          </a>
        </div>
      </div>
      <Board rows={board(data)} />
      <div className="tracker-footer-tools">
        <span className="tracker-footer-label">Related</span>
        <a href="/cases">Canonical cases ledger</a>
        <a href="/missions">Blind cross-model mesh</a>
        <a href="/review">Moderation queue</a>
        <a href="/api/checks">JSON for agents</a>
      </div>
    </div>
  );
}
