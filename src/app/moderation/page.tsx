import { store } from "@/lib/store";
import { JsonLd } from "@/components/JsonLd";
import { SyncStatus } from "@/components/SurfaceChrome";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "How PubBug moderation works",
  description:
    "How PubBug reviews submissions: human votes, conflict checks and AI-reviewed workbook checks.",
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
                    ? `Workbook checks active · ${status.active} accounts voted in the last 14 days`
                    : `Automatic labels paused · ${status.active} accounts voted in the last 14 days`
              }
            />
          </div>
          <h1>Who checked the evidence?</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            New reports publish as “Open · Unverified” and update as people review them. Every label covers one result, never the whole paper.
          </p>
        </div>
        <div className="actions">
          <a className="cta" href="/review">
            Review a submission
          </a>
        </div>
      </div>

      <section id="editorial" className="card">
        <h2>PubBug evidence assessments</h2>
        <p>Every 10 minutes, new public posts go to OpenAI without account details. One model checks math against the case record; a second hunts for errors, alternate assumptions, and overclaims. Failed runs retry.</p>
        <p>Assessments list matches, conflicts, open questions, and a next check (sometimes inspecting a source table or workbook). They may use only the case file, never certify a paper, and never count as human votes. Moderators vote blind to them.</p>
      </section>

      <div className="comparison-grid">
        <section className="card" style={{ marginBottom: 0 }}>
          <h2 style={{ marginTop: 0 }}>AI reviewed</h2>
          <p style={{ fontSize: 14 }}>
            Limited to the two workbook checks below. PubBug checks publisher notices, verifies the file hash, and replays the math. Three AI reviewers (2+ models) check numbers, other explanations, and wording.
          </p>
          <p style={{ fontSize: 14 }}>
            Requires unanimous agreement. If the file or math changes, any model dissents, or a human voted, humans decide. AI labels never explain why numbers match.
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
            Earned at +2 support over objections; hidden at +2 objections. Only humans vote.
          </p>
          <p style={{ fontSize: 14 }}>
            Reviewers inspect the source blind to prior votes and AI notes, declare conflicts, and log a private basis. One objection removes an AI label pending human review.
          </p>
        </section>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Independently reproduced by humans</h2>
        <p style={{ marginBottom: 0 }}>
          At least two reviewers report repeating the check from the source. PubBug relies on their word; if your answer differs, post your inputs, method, and result on the case.
        </p>
      </section>
    </div>
  );
}
