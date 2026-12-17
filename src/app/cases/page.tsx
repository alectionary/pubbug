import { JsonLd } from "@/components/JsonLd";
import { paperLink } from "@/lib/community";
import {
  EPISTEMIC_LABELS,
  STATUS_LABELS,
  unifiedCases,
} from "@/lib/ledger";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Open Investigation Cases · Reproducible Scientific Ledger",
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
  const byClass = new Map<string, number>();
  for (const c of cases) {
    byClass.set(c.epistemicClass, 1 + (byClass.get(c.epistemicClass) ?? 0));
  }
  return (
    <div className="narrow">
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
      <a className="kicker" href="/checks">
        Filter by topic or journal →
      </a>
      <h1>Investigation cases ({cases.length})</h1>
      <p className="page-lead">
        Every scientific verification case in one neutral ledger — from open
        questions to reproduced calculations, corrections, and author responses.
      </p>
      <div className="meta" style={{ marginBottom: 16 }}>
        {(Object.keys(EPISTEMIC_LABELS) as (keyof typeof EPISTEMIC_LABELS)[]).map(
          (key) => {
            const count = byClass.get(key) ?? 0;
            if (!count) return null;
            return (
              <span key={key} className="pill">
                {EPISTEMIC_LABELS[key]}: {count}
              </span>
            );
          },
        )}
      </div>
      <div className="actions" style={{ marginBottom: 20 }}>
        <a className="cta" href="/checks">
          Search &amp; filter checks →
        </a>
        <a className="run" href="/contribute">
          Report a case →
        </a>
        <a className="run" href="/api/cases">
          JSON ledger
        </a>
      </div>
      {cases.map((c) => (
        <article key={c.slug} className="card finding-card">
          <div className="meta">
            <span className="pill">{STATUS_LABELS[c.status]}</span>
            <span className="pill">{EPISTEMIC_LABELS[c.epistemicClass]}</span>
            <span>{c.caseId}</span>
            <span>
              · {c.journal}
              {c.year > 0 ? ` · ${c.year}` : ""}
            </span>
          </div>
          <h2>
            <a href={c.canonicalPath}>{c.title}</a>
          </h2>
          <p>
            <a href={paperLink(c.doi)}>{c.paperTitle}</a> · {c.location}
          </p>
          <div className="actions">
            <a href={c.canonicalPath}>Open case →</a>
            <a href={paperLink(c.doi)}>Paper dossier</a>
          </div>
        </article>
      ))}
    </div>
  );
}
