import { SourceDifferences } from "@/components/SourceDifferences";
import { buildMetadata } from "@/lib/seo";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";
import { caseParticipation } from "@/lib/review-scope";
import { caseReading } from "@/lib/domain/case-reading";
import { evidenceRecord } from "@/lib/domain/accountability";
import { decisions } from "@/lib/domain/decisions";
import styles from "@/app/investigations/reading.module.css";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Who checks PubBug?",
  description: "Read challenges, appeals, conflict disclosures, withdrawals and review decisions.",
  path: "/accountability",
});
export default async function AccountabilityPage() {
  const data = await community().catch(() => null);
  const cases = unifiedCases(data);
  const reversed = cases.filter((c) => ["overturned", "withdrawn"].includes(c.baseStatus));
  const rows = cases.map((c) => ({
    c,
    e: evidenceRecord(c, data),
    comments: caseParticipation(c, data).comments,
  }));
  const appeals = rows.flatMap(({ c, comments }) =>
    comments.filter((r) => /^Appeal request\s*[—:-]/i.test(r.comment.body)).map((r) => ({ c, r })),
  );
  return (
    <div className={styles.page}>
      <h1>Who checks PubBug?</h1>
      <p className="page-lead">
        Start with the cases where a reader disagreed. You can inspect the evidence, offer a different
        explanation or ask us to withdraw a claim.
      </p>
      <p>
        <a href="#challenges">Challenges</a> · <a href="#decisions">Decisions</a> ·{" "}
        <a href="/outcomes">Corrections</a> · <a href="/campaigns">Independent review sample</a>
      </p>
      <p><a href="/second-reading">Check our work privately</a> or <a href="/journal-club">run a journal club</a>. <a href="/right-to-check">Why we invite scrutiny</a>.</p>
      <h2 id="private-replies">Send evidence privately</h2>
      <p>
        Open a <a href="/cases">finding</a> and choose “Respond to this finding”. Use the private form at the top.
        Donncha reads the private inbox. Your message and optional email stay separate from public replies
        and automated reviews. Keep the receipt if you need to follow up.
      </p>
      <p>
        Messages travel over HTTPS. The inbox removes messages after 30 days. Backups may last longer.
        Leave out identifying patient details, confidential files and links that grant access to restricted data.
        To make a public statement, post a separate author response.
      </p>
      <h2>Ownership and conflicts</h2>
      <p>
        <a href="https://github.com/dnncha">Donncha (dnncha)</a> runs Bunsen and maintains PubBug in a personal capacity.
        His views are his own. He does not speak for his employer.
      </p>
      <p>
        Bunsen publishes investigations and contributes them
        here. The two projects share editorial control. A Bunsen report cannot serve as its own independent
        confirmation.
      </p>
      <p>
        Bunsen has paused requests for new contributions. Existing supporters can still manage their subscriptions.
        PubBug does not charge for paper checks. Optional AI reviews use the reader’s own agent, API key or local model. A complete funding and interests register is unavailable. Readers
        should consider that gap when assessing independence.
      </p>
      <p>
        Investigators choose topics, including leads that already look unusual. The home page includes
        editorial selections. <a href="/campaigns">Campaign records</a> describe which material was eligible
        and what was checked. The published cases cannot estimate how often papers contain errors.
      </p>
      <SourceDifferences />
      <h2>What counts as review?</h2>
      <p>
        Running the original code checks repeatability. Different AI models can share mistakes. A human
        assessment of a report is separate from an independent human reproduction. An author reply or a
        journal notice may concern only one part of a finding.
      </p>
      {data ? (
        <p>
          {rows.filter((r) => r.e.standing?.independent).length} cases have an independently reproduced human
          match. {rows.filter((r) => r.e.standing?.human).length} have human assessment of a report.{" "}
          {rows.filter((r) => r.e.agentMatches).length} have matches with disclosed agent use. Counts can
          overlap.
        </p>
      ) : (
        <p role="status">Live reports are unavailable. Challenges and appeals may be missing.</p>
      )}
      <h2 id="decisions">Findings overturned or withdrawn</h2>
      {reversed.length === 0 && (
        <p>
          No whole findings recorded in these categories.{" "}
          <a href="/outcomes#accountability">See individual statements we withdrew.</a>
        </p>
      )}
      {reversed.map((c) => (
        <p key={c.caseId}>
          <a href={c.canonicalPath}>{caseReading(c).title}</a> · {c.baseStatus} · {c.revisionNote}
        </p>
      ))}
      <h2>Review decisions and appeals</h2>
      <p>
        Use Appeal on the case page. Cite the decision, disputed wording, proposed remedy and source. An
        author can respond directly. Anyone may post under a name or anonymously under the{" "}
        <a href="/moderation">moderation rules</a>. Votes cannot settle a dispute.
      </p>
      <p>
        For a panel decision, publish the affected revision, supporting reports, reasons and sources, with two
        distinct reviewer statements and conflict disclosures. Investigators and the operator must stand
        aside. These records require human checks of identity and conflicts. The maintainer still controls
        publication.
      </p>
      {!decisions.length && <p>No panel decisions recorded. No independent board has been established.</p>}
      {decisions.map((d) => (
        <article className="card" key={d.caseId + d.subject + d.date}>
          <h3>
            <a href={"/cases/" + d.caseId}>{d.target}</a> · {d.disposition}
          </h3>
          <p>
            {d.date} · {d.editor} · {d.reason}
          </p>
          {d.reviewers.map((r) => (
            <p key={r.name}>
              <a href={r.statement}>{r.name}</a> · {r.affiliation} · {r.disclosure}
            </p>
          ))}
          {d.records.map((n) => (
            <a href={"/records/" + n} key={n}>
              Report {n}{" "}
            </a>
          ))}
        </article>
      ))}
      {data && <p>{appeals.length} public appeal requests on current versions</p>}
      {appeals.map(({ c, r }) => (
        <p key={r.number}>
          <a href={"/records/" + r.number}>Appeal #{r.number}</a> · {caseReading(c).title}
        </p>
      ))}
      <h2 id="challenges">Challenges and explanations</h2>
      {rows
        .filter(
          ({ e, comments }) => e.challenges || comments.some((r) => r.comment.contribution === "explanation"),
        )
        .map(({ c, e, comments }) => {
          const challenges = e.challenges ?? 0;
          const explanations = comments.filter(r => r.comment.contribution === "explanation").length;
          return (
            <article key={c.caseId} className="card">
              <h3>
                <a href={c.canonicalPath + "#discussion"}>{caseReading(c).title}</a>
              </h3>
              <p>
                {challenges > 0 && <>{challenges} {challenges === 1 ? "challenge" : "challenges"}</>}
                {challenges > 0 && explanations > 0 && " · "}
                {explanations > 0 && <>{explanations} proposed {explanations === 1 ? "explanation" : "explanations"}</>}
              </p>
              {caseParticipation(c, data)
                .assessments.filter((r) => r.outcome === "Challenge")
                .map(({ entry }) => (
                  <p key={entry.number}>
                    <a href={"/records/" + entry.number}>Challenge #{entry.number}</a> ·{" "}
                    {entry.anonymous || !entry.handle ? "Anonymous" : "@" + entry.handle}
                  </p>
                ))}
            </article>
          );
        })}
      <a href="/api/changes">Download current scopes, responses and revision histories</a>
    </div>
  );
}
