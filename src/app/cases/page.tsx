import { ArrowRight } from "lucide-react";
import { JsonLd } from "@/components/JsonLd";
import {
  EPISTEMIC_LABELS,
  STATUS_LABELS,
  unifiedCases,
  type CaseStatus,
} from "@/lib/ledger";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

const SHORT_STATUS: Record<CaseStatus, string> = {
  open: "Needs check",
  reproduced: "Reproduced",
  disputed: "Disputed",
  overturned: "Overturned",
  withdrawn: "Withdrawn",
  corrected: "Corrected",
  retracted: "Retracted",
};

function statusPillClass(status: CaseStatus) {
  if (status === "disputed" || status === "overturned" || status === "withdrawn") {
    return "pill pill-challenge";
  }
  if (status === "reproduced") return "pill pill-verified";
  if (status === "corrected") return "pill pill-corrected";
  if (status === "retracted") return "pill pill-retracted";
  return "pill";
}

function statusDotClass(status: CaseStatus) {
  if (status === "reproduced") return "tracker-dot dot-verified";
  if (status === "disputed" || status === "overturned" || status === "withdrawn") {
    return "tracker-dot dot-challenge";
  }
  if (status === "corrected") return "tracker-dot dot-corrected";
  if (status === "retracted") return "tracker-dot dot-retracted";
  return "tracker-dot dot-open";
}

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
      <div className="tracker-box">
        <div className="tracker-list">
          {cases.map((c) => (
            <article key={c.slug} className="tracker-row">
              <span
                className={statusDotClass(c.status)}
                title={STATUS_LABELS[c.status]}
                aria-hidden="true"
              />
              <div className="tracker-main">
                <h3>
                  <a href={c.canonicalPath}>{c.title}</a>
                </h3>
                <div className="tracker-meta">
                  <span>
                    {c.journal}
                    {c.year > 0 ? ` · ${c.year}` : ""}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{EPISTEMIC_LABELS[c.epistemicClass]}</span>
                  {c.pbId && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tracker-id">{c.pbId}</span>
                    </>
                  )}
                </div>
              </div>
              <span className={statusPillClass(c.status) + " tracker-status"}>
                {SHORT_STATUS[c.status]}
              </span>
              <ArrowRight
                size={15}
                className="tracker-chevron"
                aria-hidden="true"
              />
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
