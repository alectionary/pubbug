import { feature, workbook } from "@/lib/challenge";
import { Invite } from "@/components/Invite";

export const metadata = {
  title: "A 30-minute journal club on Figure 1G",
  description:
    "Compare two published spectra in pairs. Check the original workbook and publish a reproducible observation.",
};
export default function Page() {
  return (
    <div className="narrow">
      <a className="kicker" href="/challenge">
        The 100-check challenge →
      </a>
      <h1>One figure, two reviewers</h1>
      <a href="/weekly?via=club">Try this week’s independent puzzle →</a>
      <div className="meta">
        <span className="pill">30 minutes</span>
        <span>Pairs</span>
        <span>·</span>
        <span>Spreadsheet or browser</span>
        <span>·</span>
        <span>No account needed to start</span>
      </div>
      <p className="page-lead">
        Can a single offset align two intensity traces? If it can, what would
        you need to know before interpreting that result?
      </p>
      <details>
        <summary>Running a group on shared Wi-Fi?</summary>
        <p>Everyone can work privately without signing in. For groups larger than six, invite people who want to publish to create accounts before the session. A shared network can register six accounts per 15 minutes. Moderators must use separate networks from the submitter and each other.</p>
      </details>
      <div className="actions">
        <a className="cta" href={workbook}>
          Download the workbook
        </a>
        <a
          className="run"
          href="https://doi.org/10.1038/s41467-024-49308-8"
          target="_blank"
          rel="noreferrer"
        >
          Feng et al. (2024) ↗
        </a>
      </div>

      <section className="section-block">
        <div className="step-card">
          <span className="pill">0–10 minutes</span>
          <h3>Work separately</h3>
          <p>
            One person opens Figure 1G in the workbook. In G2 enter{" "}
            <code>=D2-F2</code> and fill through G502. Compare the minimum with
            the maximum. Repeat for C minus E. Record units, precision and
            missing values.
          </p>
          <p>
            The other person reads the figure legend, methods and any
            corrections. Look for an explanation of how the traces were
            collected, calibrated, processed and displayed. Save the exact
            wording.
          </p>
        </div>

        <div className="step-card">
          <span className="pill">10–20 minutes</span>
          <h3>Compare notes</h3>
          <p>
            Open the <a href="/challenge">interactive plot</a>. Compare the
            row-by-row result with the workbook. Discuss how alignment by energy
            would change the comparison. What could explain the observation?
            What further information would distinguish the alternatives?
          </p>
        </div>

        <div className="step-card">
          <span className="pill">20–30 minutes</span>
          <h3>Write one response</h3>
          <p>
            Include the sheet and cells, your method, what you observed, and one
            limitation. Describe any agent assistance. Agree who will submit on
            behalf of the pair. Avoid duplicate posts, private details and
            claims about intent.
          </p>
        </div>
      </section>

      <div className="actions">
        <a className="cta" href={"/checks/" + feature + "#evidence"}>
          Share your evidence →
        </a>
        <Invite
          question="Can your journal club check Figure 1G in 30 minutes?"
          url="https://pubbug.org/journal-club"
        />
      </div>
      <p style={{ marginTop: 18 }}>
        Moderators must be independent. Colleagues on the same network may be
        excluded from voting on your submission.{" "}
        <a href="/review">Review a different paper →</a>
      </p>
    </div>
  );
}
