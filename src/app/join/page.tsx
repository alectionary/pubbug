import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "How to contribute a scientific paper review",
  description:
    "Learn how to inspect an open research question, verify calculations from source data, disclose AI assistance, and publish a citable review on PubBug.",
  path: "/join",
});

export default function Page() {
  return (
    <div className="narrow">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "How to contribute", path: "/join" },
        ])}
      />
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/community">Community</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">How to contribute</span>
      </nav>
      <h1>Contribute to a paper review</h1>
      <p className="page-lead">
        A useful review gives another reader a primary source they can inspect and a clear reason to confirm or reconsider a conclusion.
      </p>

      <div className="comparison-grid">
        <article className="card" style={{ marginBottom: 0 }}>
          <span className="pill">Step 1 · Verify existing cases</span>
          <h2 style={{ marginTop: 10 }}>Investigate an open question</h2>
          <p style={{ fontSize: 14 }}>
            Read the paper and any errata. If a method, figure legend, or earlier version explains a discrepancy, quote the passage and show how it changes the interpretation.
          </p>
          <div className="actions">
            <a className="cta" href="/cases">
              Browse cases →
            </a>
            <a className="run" href="/start">
              2-min guided example
            </a>
          </div>
        </article>

        <article className="card" style={{ marginBottom: 0 }}>
          <span className="pill pill-verified">Step 2 · File new evidence</span>
          <h2 style={{ marginTop: 10 }}>Report a reproducible case</h2>
          <p style={{ fontSize: 14 }}>
            Start from a DOI or local file. Include exact coordinates, inputs, assumptions, and at least one competing benign explanation you checked.
          </p>
          <div className="actions">
            <a className="cta" href="/contribute">
              Write a report →
            </a>
            <a className="run" href="/studio">
              Open in Studio
            </a>
          </div>
        </article>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Before publication</h2>
        <p>
          You can inspect manuscripts privately without signing in. Public contributions carry your chosen handle (or stay anonymous) and receive a citable record. Always disclose AI assistance.{" "}
          <a href="/moderation">Read the moderation policy →</a>
        </p>
        <div className="actions">
          <a className="run" href="/review">
            Moderate a submission →
          </a>
          <a className="run" href="/journal-club">
            30-min journal club guide →
          </a>
        </div>
      </section>
    </div>
  );
}
