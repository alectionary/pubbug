import { feature, workbook } from "@/lib/challenge";
import { Invite } from "@/components/Invite";
import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "30-minute scientific journal club guide · Figure 1G",
  description:
    "Run a 30-minute lab journal club on published Source Data: compare two XPS spectra in pairs, check the original workbook, and publish a reproducible observation.",
  path: "/journal-club",
  ogImage: {
    url: "/api/og/page-journal-club",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "30-Minute Journal Club Guide on PubBug",
  },
});

export default function Page() {
  return (
    <div className="narrow-wide">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Journal club", path: "/journal-club" },
        ])}
      />
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/community">Community</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Journal club guide</span>
      </nav>

      <h1>Journal club exercises</h1>
      <section id="five-minutes" className="card">
        <h2>Five minutes with 52 patients</h2>
        <p>Start with the <a href="/try?via=club">patient question</a>. Let everyone choose in private. In pairs, have one reader calculate the two closest percentages and the other find how the study counted responses. Compare notes before reading the finding.</p>
        <p>Can a different group or weighting explain the number? If you find evidence, cite the passage and your calculation. Agree on a byline before one person publishes.</p>
        <a className="run" href="/journal-club-52.pdf" download>Download the one-page exercise</a>
      </section>
      <div className="page-head">
        <div>
          <h2>One figure, two reviewers</h2>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Figure 1G shows a constant difference of 255,000 counts across 501 paired rows, while energy axes differ by 0.05 eV. Inspect the workbook in pairs and check what the paper says.
          </p>
        </div>
        <div className="actions">
          <a className="run" href="/weekly?via=club">
            This week's paper
          </a>
          <a className="cta" href={workbook}>
            Download workbook
          </a>
        </div>
      </div>

      <div className="actions" style={{ marginBottom: 16 }}>
        <a
          className="run"
          href="https://doi.org/10.1038/s41467-024-49308-8"
          target="_blank"
          rel="noreferrer"
        >
          Feng et al. (2024) ↗
        </a>
        <a className="run" href={"/cases/" + feature + "#evidence"}>
          Share your evidence
        </a>
        <Invite
          question="Can your journal club check Figure 1G in 30 minutes?"
          url="https://pubbug.org/journal-club"
        />
      </div>

      <section className="lane-grid" style={{ marginBottom: 18 }}>
        <div className="card" style={{ marginBottom: 0 }}>
          <span className="pill">0 to 10 minutes</span>
          <h2 style={{ fontSize: 17, marginTop: 10 }}>1. Work separately</h2>
          <p style={{ fontSize: 14 }}>
            Reviewer A inspects the <a href="/start">calculation and traces</a> to see whether the two samples share energy coordinates or depend on row alignment.
          </p>
          <p style={{ fontSize: 14, marginBottom: 0 }}>
            Reviewer B reads the figure legend, methods, and corrections for how traces were calibrated and displayed, saving exact wording.
          </p>
        </div>

        <div className="card" style={{ marginBottom: 0 }}>
          <span className="pill">10 to 20 minutes</span>
          <h2 style={{ fontSize: 17, marginTop: 10 }}>2. Compare notes</h2>
          <p style={{ fontSize: 14, marginBottom: 0 }}>
            Open the <a href="/start">source comparison</a> together. Compare the row-by-row result against the workbook. Discuss how aligning by energy changes the difference and which benign explanations could fit.
          </p>
        </div>

        <div className="card" style={{ marginBottom: 0 }}>
          <span className="pill pill-verified">20 to 30 minutes</span>
          <h2 style={{ fontSize: 17, marginTop: 10 }}>3. Write one note</h2>
          <p style={{ fontSize: 14, marginBottom: 0 }}>
            Include sheet and cell coordinates, your method, what you observed, and one limitation. Disclose any AI assistance and agree who submits on behalf of the pair.
          </p>
        </div>
      </section>

      <details className="disclosure-clean">
        <summary>Running a group on shared lab Wi-Fi?</summary>
        <div className="disclosure-clean-body" style={{ paddingTop: 12 }}>
          <p style={{ marginBottom: 0 }}>
            Everyone can inspect the workbook privately without signing in. For groups larger than six who want to publish, ask members to create accounts beforehand (shared networks allow six new accounts per 15 minutes). Moderators must vote from a separate network from the submitter.
          </p>
        </div>
      </details>

      <p style={{ marginTop: 14, fontSize: 13.5 }}>
        Moderators must be independent. Colleagues on the same network may be excluded from voting on your submission.{" "}
        <a href="/review">Review a different paper</a>
      </p>
    </div>
  );
}
