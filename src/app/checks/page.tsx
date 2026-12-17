import { board } from "@/lib/checks";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";
import { Board } from "@/components/Board";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = buildMetadata({
  title: "Open Bugs in Published Papers",
  description:
    "Browse open figure, spreadsheet, and math bugs across Nature, Science, Cell, and medical journals on PubBug. Reproduce a bug or post a benign explanation.",
  path: "/checks",
  ogImage: {
    url: "/api/og/page-checks",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Open Bugs in Published Papers on PubBug",
  },
});

export default async function Page() {
  const data = await community().catch(() => null);
  return (
    <div className="narrow">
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
      <a className="kicker" href="/start">
        Try a 2-minute guided check →
      </a>
      <h1>Open bugs in published papers</h1>
      <p className="page-lead">
        Pick a paper in your field and check the original table, figure, or source file. Confirming a bug or posting the benign explanation that resolves it makes the public record stronger.
      </p>
      {!data && (
        <p role="status" className="notice">
          Community submissions and counts are temporarily unavailable.
        </p>
      )}
      <Board rows={board(data)} />
      <div className="actions">
        <a href="/contribute">Report a bug →</a>
        <a href="/review">Moderate submissions</a>
        <a href="/api/checks">JSON for agents</a>
      </div>
    </div>
  );
}
