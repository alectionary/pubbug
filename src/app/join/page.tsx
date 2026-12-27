import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
import s from "./join.module.css";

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
        Strong reviews cite a checkable source and explain whether the conclusion holds or changes.
      </p>

      <div className="comparison-grid">
        <article className={`card ${s.stepCard}`}>
          <span className={s.stepLabel}>Step 1 · Check open cases</span>
          <h2>Investigate an open question</h2>
          <p className={s.stepBody}>
            Read the paper and any corrections. If a method, caption, or earlier version explains the gap, quote it and state how the takeaway changes.
          </p>
          <div className={`actions ${s.stepActions}`}>
            <a className="cta" href="/map">
              Explore the map
            </a>
            <a className="run" href="/start">
              Guided example
            </a>
          </div>
        </article>

        <article className={`card ${s.stepCard}`}>
          <span className={s.stepLabel}>Step 2 · Report new evidence</span>
          <h2>Report a calculation</h2>
          <p className={s.stepBody}>
            Start from a DOI or local file. Cite exact table or figure locations, inputs, assumptions, and one alternate explanation you tested.
          </p>
          <div className={`actions ${s.stepActions}`}>
            <a className="cta" href="/contribute">
              Write a report
            </a>
            <a className="run" href="/studio">
              Open in Studio
            </a>
          </div>
        </article>
      </div>

      <section className={`card ${s.publishCard}`}>
        <h2>Before you publish</h2>
        <p>
          Local tools need no account. Public posts use your handle or stay anonymous with a citable link. Disclose AI help.{" "}
          <a href="/moderation">Moderation policy</a>
        </p>
        <div className={`actions ${s.stepActions}`}>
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
