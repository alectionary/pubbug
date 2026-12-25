import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "How to review a paper on PubBug",
  description:
    "Check an open question from source data, disclose any AI help and publish a citable review on PubBug.",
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
        A good review points to a source anyone can check and explains why a conclusion holds or changes.
      </p>

      <div className="comparison-grid">
        <article className="card" style={{ marginBottom: 0 }}>
          <span className="pill">Step 1 · Check open cases</span>
          <h2 style={{ marginTop: 10 }}>Investigate an open question</h2>
          <p style={{ fontSize: 14 }}>
            Read the paper and any corrections. If a method, caption or earlier version explains the gap, quote it and say how it changes the takeaway.
          </p>
          <div className="actions">
            <a className="cta" href="/map">
              Explore the research map
            </a>
            <a className="run" href="/start">
              2-min guided example
            </a>
          </div>
        </article>

        <article className="card" style={{ marginBottom: 0 }}>
          <span className="pill pill-verified">Step 2 · Report new evidence</span>
          <h2 style={{ marginTop: 10 }}>Report a calculation</h2>
          <p style={{ fontSize: 14 }}>
            Start from a DOI or local file. Give exact table or figure locations, your inputs, assumptions and one other explanation you checked.
          </p>
          <div className="actions">
            <a className="cta" href="/contribute">
              Write a report
            </a>
            <a className="run" href="/studio">
              Open in Studio
            </a>
          </div>
        </article>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Before you publish</h2>
        <p>
          Local tools work without an account. Public posts use your handle or stay anonymous and get a citable link. Disclose any AI help.{" "}
          <a href="/moderation">Read the moderation policy</a>
        </p>
        <div className="actions">
          <a className="run" href="/review">
            Moderate a submission
          </a>
          <a className="run" href="/journal-club">
            30-min journal club guide
          </a>
        </div>
      </section>
    </div>
  );
}
