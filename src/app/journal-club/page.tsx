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
      <p>
        30 minutes · Pairs · Spreadsheet or browser · No account needed to take
        part
      </p>
      <p>
        Can a single offset align two intensity traces? If it can, what would
        you need to know before interpreting that result?
      </p>
      <div className="actions">
        <a className="cta" href={workbook}>
          Download the workbook
        </a>
        <a href="https://doi.org/10.1038/s41467-024-49308-8">
          Feng et al. (2024) ↗
        </a>
      </div>
      <h2>0–10 minutes · Work separately</h2>
      <p>
        One person opens Figure 1G in the workbook. In G2 enter{" "}
        <code>=D2-F2</code> and fill through G502. Compare the minimum with the
        maximum. Repeat for C minus E. Record units, precision and missing
        values.
      </p>
      <p>
        The other person reads the figure legend, methods and any corrections.
        Look for an explanation of how the traces were collected, calibrated,
        processed and displayed. Save the exact wording.
      </p>
      <h2>10–20 minutes · Compare notes</h2>
      <p>
        Open the <a href="/challenge">interactive plot</a>. Compare the
        row-by-row result with the workbook. Discuss how alignment by energy
        would change the comparison. What could explain the observation? What
        further information would distinguish the alternatives?
      </p>
      <h2>20–30 minutes · Write one response</h2>
      <p>
        Include the sheet and cells, your method, what you observed, and one
        limitation. Describe any agent assistance. Agree who will submit on
        behalf of the pair. Avoid duplicate posts, private details and claims
        about intent.
      </p>
      <div className="actions">
        <a className="cta" href={"/checks/" + feature + "#evidence"}>
          Share your evidence →
        </a>
        <Invite
          question="Can your journal club check Figure 1G in 30 minutes?"
          url="https://pubbug.org/journal-club"
        />
      </div>
      <p>
        Moderators must be independent. Colleagues on the same network may be
        excluded from voting on your submission.{" "}
        <a href="/review">Review a different paper →</a>
      </p>
    </div>
  );
}
