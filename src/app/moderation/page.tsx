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
            New reports go live as “Open · Unverified” and update as people review them. Every label covers one result, never the whole paper.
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
        <p>PubBug checks new public submissions every ten minutes. We send the public evidence to OpenAI without account details. One model compares the specific claim with the available case record and checks the arithmetic. A second looks for mistakes, different assumptions and unsupported conclusions. Failed checks are retried.</p>
        <p>Each assessment explains what matches, what conflicts or what remains unresolved. It lists a further check. Some assessments include a separate AI-assisted inspection of a source table, workbook or calculation. An assessment can rely on the published case file alone. It does not certify the paper or count as a human vote.</p>
        <p>The independent review queue stays open until people reach a decision. Reviewers do not see these assessments while voting.</p>
      </section>

      <div className="comparison-grid">
        <section className="card" style={{ marginBottom: 0 }}>
          <h2 style={{ marginTop: 0 }}>AI reviewed</h2>
          <p style={{ fontSize: 14 }}>
            Only the two workbook checks below can earn this label. PubBug checks for publisher updates, verifies the file hash and repeats the math. Three AI reviewers then check the numbers, look for other explanations and review the wording.
          </p>
          <p style={{ fontSize: 14 }}>
            All three must agree across at least two different models. If the file or result changes, a model disagrees or a person has already voted, humans decide. An AI label never explains why numbers match.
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
            A report earns this label when support votes outnumber objections by at least two. If objections lead by two, PubBug hides the report from public view. Only people vote.
          </p>
          <p style={{ fontSize: 14 }}>
            Reviewers read the original source blind to prior votes and AI notes, declare conflicts and leave a private note. One objection removes an AI label while humans review the report.
          </p>
        </section>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Independently reproduced by humans</h2>
        <p style={{ marginBottom: 0 }}>
          At least two reviewers report repeating the calculation from the original source. PubBug relies on their word. If you get a different answer, open the case and post your inputs, method and result.
        </p>
      </section>
    </div>
  );
}
