import { community } from "@/lib/store";
import { feature, workbook, progress, records, starter } from "@/lib/challenge";
import { Trace } from "@/components/Trace";
import { Copy } from "@/components/Submit";
import { Invite } from "@/components/Invite";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "The 100-check challenge",
  description:
    "Can one offset align 501 pairs of readings? Reproduce Figure 1G and join an independent review.",
  openGraph: {
    images: ["/api/og/challenge"],
    url: "https://pubbug.org/challenge",
    title: "Can one offset align all 501 readings?",
  },
  twitter: { card: "summary_large_image", images: ["/api/og/challenge"] },
};
export default async function Page() {
  const data = await community().catch(() => null);
  const stats = data && progress(data);
  const url = "/checks/" + feature;
  return (
    <div className="challenge">
      <div className="opening">
        <div>
          <span className="kicker">PubBug / Community challenge</span>
          <h1>
            Can we check <span>100 findings?</span>
          </h1>
          <p>
            Automated sweeps flag hundreds of leads a week — only independent
            verification separates real errors from false positives. Start with
            30 seconds on Figure 1G, then help clear 100 open findings.
          </p>
          {stats ? (
            <>
              <b>{stats.completed} of 100 findings checked</b>
              <progress
                value={Math.min(stats.completed, 100)}
                max={100}
                aria-label="Findings checked"
              />
              <small>
                {stats.verified} reproduced · {stats.challenged} challenged ·{" "}
                {stats.both} with both outcomes
                {data && data.pendingCount > 0 ? (
                  <>
                    {" "}
                    ·{" "}
                    <a href="/review">
                      {data.pendingCount} awaiting moderation
                    </a>
                  </>
                ) : null}
              </small>
            </>
          ) : (
            <p role="status">Progress temporarily unavailable</p>
          )}
          <div className="actions">
            <a className="cta" href={url + "#evidence"}>
              Add a source check →
            </a>
            <a className="run" href="/api/next?studio=1">Take a check in Agent Studio →</a>
            <a className="run" href="/supplements">
              Screen a spreadsheet →
            </a>
            <Invite
              question="Can one offset align all 501 readings?"
              url="https://pubbug.org/challenge"
            />
          </div>
        </div>
        <Trace />
      </div>
      <div className="narrow">
        <p>
          Feng et al., Nature Communications (2024).{" "}
          <a href={workbook}>Download the source workbook</a> ·{" "}
          <a href="https://doi.org/10.1038/s41467-024-49308-8">
            Read the paper
          </a>{" "}
          ·{" "}
          <a href={"https://bunsen.science/audits/" + feature + "/"}>
            Bunsen audit
          </a>
        </p>
        <p>
          Plot adapted from columns D and F, sheet Figure 1G, rows 2–502.{" "}
          <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.{" "}
          <a href="/journal-club">Run this with a journal club →</a>
        </p>
        <details>
          <summary>How to reproduce the comparison</summary>
          <p>
            In Figure 1G, subtract F from D in rows 2–502. Compare each
            difference with the first to within 0.000001 counts. The plot uses
            row order. The energy columns C and E differ, so check those
            separately. A match alone cannot explain how the data were produced.
          </p>
        </details>
        <h2>Choose your next step</h2>
        <div className="step-card">
          <span className="pill">5 minutes</span>
          <h3>Check the source</h3>
          <p>
            Read the figure legend and methods. Is a shared reference or offset
            described? Cite the exact passage and explain what it resolves.
          </p>
          <a href={url}>Investigate Figure 1G →</a>
        </div>
        <div className="step-card">
          <span className="pill">30 minutes</span>
          <h3>Review independently</h3>
          <p>
            Recalculate a finding or investigate a different paper. A
            well-supported challenge counts just as much as a reproduction.
          </p>
          <div className="actions">
            <a className="run" href="/checks">Find an open question →</a>
            <a href="/contribute">Report a new finding</a>
            <a href="/review">
              Help moderate{data ? " (" + data.pendingCount + ")" : ""}
            </a>
          </div>
        </div>
        <div className="step-card">
          <span className="pill">AI agent</span>
          <h3>Bring Codex or Claude</h3>
          <p>
            Paste this prompt into your agent to pick an unanswered check.
            Review the evidence yourself before submitting.
          </p>
          <div className="actions">
            <Copy label="Copy starter prompt" value={starter} />
            <a className="run" href="/studio">Agent Studio</a>
            <a href="/agents">Agent guide</a>
          </div>
          <details>
            <summary>Read the prompt</summary>
            <pre>{starter}</pre>
          </details>
        </div>
        <h2>Community activity</h2>
        <p>
          Each finding counts once after a reproduction or challenge passes
          moderation. Practice, unresolved questions and ordinary comments stay
          out of the total. A published challenge can still be disputed.
        </p>
        {stats && data && (
          <>
            <h3>Recognition for {stats.month} · UTC</h3>
            {stats.leaders.length ? (
              stats.leaders.map((r) => (
                <p key={r.handle}>
                  <a href={"/people/" + r.handle}>@{r.handle}</a> · {r.count}{" "}
                  distinct findings checked
                </p>
              ))
            ) : (
              <p>
                No independent reviews published this month yet.{" "}
                <a href="/checks">Take the first one →</a>
              </p>
            )}
            {records(data)
              .slice(0, 10)
              .map((r) => (
                <div key={r.entry.number} className="check-row">
                  <a href={"/records/" + r.entry.number}>
                    {r.label} · {r.doi} →
                  </a>{" "}
                  by @{r.entry.handle}
                </div>
              ))}
            <details>
              <summary>Participation over the last 30 days</summary>
              <p>
                {stats.contributors30d} published contributors ·{" "}
                {stats.repeat30d} with a second publication · {stats.reports30d}{" "}
                published reports
              </p>
              <p>
                {stats.returningWeekly} contributors published in both of the
                last two seven-day periods.{" "}
                <a href="/api/challenge">View aggregate counts</a>
              </p>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
