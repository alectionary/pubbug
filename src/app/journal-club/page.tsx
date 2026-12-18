import { feature, workbook } from "@/lib/challenge";
import { Invite } from "@/components/Invite";
import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "30-minute journal club guide · Figure 1G",
  description:
    "Run a 30-minute journal club on Figure 1G: inspect the workbook in pairs and publish one reproducible note.",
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

      <div className="page-head">
        <div>
          <h1>One figure, two reviewers</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Figure 1G shows a constant 255,000-count gap across 501 paired rows, while the energy axes differ by 0.05 eV. Check the workbook in pairs and compare what the paper says.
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
            Reviewer A checks the <a href="/start">calculation and traces</a>: do both curves share energy values, or only row positions?
          </p>
          <p style={{ fontSize: 14, marginBottom: 0 }}>
            Reviewer B reads the caption, methods and corrections for how the curves were calibrated and plotted, copying the exact text.
          </p>
        </div>

        <div className="card" style={{ marginBottom: 0 }}>
          <span className="pill">10 to 20 minutes</span>
          <h2 style={{ fontSize: 17, marginTop: 10 }}>2. Compare notes</h2>
          <p style={{ fontSize: 14, marginBottom: 0 }}>
            Open the <a href="/start">source comparison</a> together. Check the row-by-row gap against the workbook, then see what happens when you align by energy and list benign explanations.
          </p>
        </div>

        <div className="card" style={{ marginBottom: 0 }}>
          <span className="pill pill-verified">20 to 30 minutes</span>
          <h2 style={{ fontSize: 17, marginTop: 10 }}>3. Write one note</h2>
          <p style={{ fontSize: 14, marginBottom: 0 }}>
            Give the sheet and cell coordinates, your method, what you saw and one limitation. Disclose any AI help and pick one person to post for the pair.
          </p>
        </div>
      </section>

      <details className="disclosure-clean">
        <summary>Running a group on shared lab Wi-Fi?</summary>
        <div className="disclosure-clean-body" style={{ paddingTop: 12 }}>
          <p style={{ marginBottom: 0 }}>
            Anyone can inspect the workbook privately without an account. Shared networks allow six new accounts per 15 minutes, so larger groups should sign up ahead of time. Moderators must vote from a different network than the submitter.
          </p>
        </div>
      </details>

      <p style={{ marginTop: 14, fontSize: 13.5 }}>
        Colleagues on the same network may be barred from voting on your post.{" "}
        <a href="/review">Review a different paper</a>
      </p>
    </div>
  );
}
