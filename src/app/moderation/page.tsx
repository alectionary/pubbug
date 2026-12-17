import { store } from "@/lib/store";
import { JsonLd } from "@/components/JsonLd";
import { SyncStatus } from "@/components/SurfaceChrome";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "How PubBug Moderation & Independent Review Works",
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
                  ? "Live queue status offline · human moderators always have override"
                  : status.enabled
                    ? `AI numeric pre-review active · ${status.active} active human reviewers`
                    : `Human-only moderation · ${status.active} active reviewers`
              }
            />
          </div>
          <h1>Who checked the evidence?</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Every published verification discloses whether it was checked by independent humans, deterministic workbook replay, or blinded cross-model review.
          </p>
        </div>
        <div className="actions">
          <a className="cta" href="/review">
            Review a submission →
          </a>
        </div>
      </div>

      <div className="comparison-grid">
        <section className="card" style={{ marginBottom: 0 }}>
          <span className="pill">Bounded automation</span>
          <h2 style={{ marginTop: 10 }}>AI reviewed</h2>
          <p style={{ fontSize: 14 }}>
            Only fixed numerical statements qualify. PubBug checks Crossref for linked updates, verifies the original workbook’s SHA-256 hash, and recalculates every row. Three separate sessions check the math, challenge the interpretation, and review neutral wording.
          </p>
          <p style={{ fontSize: 14 }}>
            All three must agree before publication. A changed file, missing evidence, disagreement, or any human objection leaves the decision with human moderators.
          </p>
          <div className="actions" style={{ marginTop: 12 }}>
            <a className="run compact-btn" href="/cases/williams-2019-cephalopod-pigment-ph-duplication#numerical">
              Figure 7A · Absorbance
            </a>
            <a className="run compact-btn" href="/start#numerical">
              Figure 1G · XPS spectra
            </a>
          </div>
        </section>

        <section className="card" style={{ marginBottom: 0 }}>
          <span className="pill pill-verified">Default standard</span>
          <h2 style={{ marginTop: 10 }}>Human reviewed</h2>
          <p style={{ fontSize: 14 }}>
            Free text, images, clinical interpretations, and all disputes require human moderation. AI never casts a moderation vote.
          </p>
          <p style={{ fontSize: 14 }}>
            Reviewers declare conflicts of interest, inspect primary evidence blind to earlier votes or AI advice, and record a private source note. A two-vote lead decides publication or return, and a single human objection pauses any AI publication.
          </p>
        </section>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Independently reproduced by humans</h2>
        <p style={{ marginBottom: 0 }}>
          Two approving reviewers also stated that they repeated the calculation directly from the primary source. This is a self-declaration — to dispute or overturn any result, post your evidence on the case page.
        </p>
      </section>
    </div>
  );
}
