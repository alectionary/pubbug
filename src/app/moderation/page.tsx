import { store } from "@/lib/store";
import { JsonLd } from "@/components/JsonLd";
import { SyncStatus } from "@/components/SurfaceChrome";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "How PubBug moderation and independent review work",
  description:
    "How PubBug moderates post-publication peer review submissions: human consensus voting, conflict-of-interest checks, and transparent AI-reviewed numerical checks.",
  path: "/moderation",
});

export default async function Page() {
  const status = await store({ op: "moderation" })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  const online = Boolean(status?.lastRun && Date.now() - status.lastRun < 240000);

  return (
    <div className="narrow">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Community", path: "/community" },
          { name: "Moderation", path: "/moderation" },
        ])}
      />
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/community">Community</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Moderation policy</span>
      </nav>

      <div className="page-head">
        <div>
          <div className="eyebrow-row">
            <SyncStatus
              state={online ? "live" : "static-ledger"}
              label={
                !online
                  ? "Review queue status unavailable"
                  : status.enabled
                    ? `Workbook checks active · ${status.active} active human reviewers`
                    : `Automatic labels paused · ${status.active} active reviewers`
              }
            />
          </div>
          <h1>Who checked the evidence?</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Reports appear immediately as “Open · Unverified”. The label changes as people review the evidence. A review applies to one reported result, never to the whole paper.
          </p>
        </div>
        <div className="actions">
          <a className="cta" href="/review">
            Review a submission
          </a>
        </div>
      </div>

      <div className="comparison-grid">
        <section className="card" style={{ marginBottom: 0 }}>
          <h2 style={{ marginTop: 0 }}>AI reviewed</h2>
          <p style={{ fontSize: 14 }}>
            Only the two workbook checks below qualify. PubBug checks for publisher updates, verifies the file against the original and repeats the calculation. Three AI reviewers check the numbers, consider other explanations and assess the wording.
          </p>
          <p style={{ fontSize: 14 }}>
            All three must agree, using at least two different models. If the file or reported result changes, a reviewer disagrees or someone has already voted, people decide the review status. An AI label does not explain why the numbers match.
          </p>
          <div className="actions" style={{ marginTop: 12 }}>
            <a className="run compact-btn" href="/cases/williams-2019-cephalopod-pigment-ph-duplication#numerical">
              Figure 7A · Absorbance
            </a>
            <a className="run compact-btn" href="/cases/feng-2024-lacu-xps-shift#numerical">
              Figure 1G · XPS spectra
            </a>
          </div>
        </section>

        <section className="card" style={{ marginBottom: 0 }}>
          <h2 style={{ marginTop: 0 }}>Human reviewed</h2>
          <p style={{ fontSize: 14 }}>
            A report earns this label when votes in support outnumber objections by at least two. If objections lead by two, PubBug removes the report from public view. Only people vote.
          </p>
          <p style={{ fontSize: 14 }}>
            Reviewers check the original source without seeing earlier votes or AI advice. They declare conflicts of interest and record a private note. One objection removes the AI label while people assess the report.
          </p>
        </section>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Independently reproduced by humans</h2>
        <p style={{ marginBottom: 0 }}>
          At least two reviewers say they repeated the calculation using the original source. PubBug relies on their statements. If you get a different answer, open the case and share your inputs, method and result.
        </p>
      </section>
    </div>
  );
}
