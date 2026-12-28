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
      <div className={styles.eyebrow}>
        <span>Governance &amp; review</span>
        <span className={styles.statusBadge}>{data ? "Live reports connected" : "Saved ledger"}</span>
      </div>
      <h1>Who checks PubBug?</h1>
      <p className="page-lead">
        Start where readers disagreed. Inspect the evidence, offer another explanation, or ask us to withdraw a claim.
      </p>
      <nav className={styles.jumpNav} aria-label="Accountability sections">
        <a href="#challenges">Challenges</a>
        <a href="#decisions">Decisions</a>
        <a href="/outcomes">Corrections</a>
        <a href="/campaigns">Independent review sample</a>
      </nav>
      <p><a href="/second-reading">Check our work privately</a> or <a href="/journal-club">run a journal club</a>. <a href="/right-to-check">Why we invite scrutiny</a>.</p>
      <section className={styles.leadCard} id="private-replies">
        <h2>Send evidence privately</h2>
        <p>
          On any <a href="/cases">finding</a>, open “Respond to this finding” and use the top private form. Only Donncha reads this inbox; messages and optional emails stay off public threads and AI reviews. Keep your receipt.
        </p>
        <p>
          Sent over HTTPS and deleted after 30 days (backups may persist). Omit patient data, confidential files, and restricted links. Post an author response for public replies.
        </p>
      </section>
      <section>
        <h2>Ownership and conflicts</h2>
        <ul>
          <li><a href="https://github.com/dnncha">Donncha (dnncha)</a> runs Bunsen and maintains PubBug personally (views are his own, separate from his employer). Shared editorial control means a Bunsen report never counts as independent confirmation.</li>
          <li>Paper checks are free; optional AI checks use your own agent, API key, or local model. Bunsen paused new supporter requests (existing subscribers can manage plans). No full funding/interests register exists; weigh that gap.</li>
          <li>Leads are non-random and the home page includes editorial picks. <a href="/campaigns">Campaign records</a> log scope; published cases cannot estimate literature-wide error rates.</li>
        </ul>
      </section>
      <SourceDifferences />
      <section>
        <h2>What counts as review?</h2>
        <p>
          Rerunning code tests repeatability; distinct AI models can share errors. Human review of a report differs from independent human reproduction, and author or journal notices may cover only one part.
        </p>
        {data ? (
          <div className={styles.statStrip}>
            <div className={styles.statCard}><strong>{rows.filter((r) => r.e.standing?.independent).length}</strong><span>Independent human reproductions</span></div>
            <div className={styles.statCard}><strong>{rows.filter((r) => r.e.standing?.human).length}</strong><span>Human-reviewed reports</span></div>
            <div className={styles.statCard}><strong>{rows.filter((r) => r.e.agentMatches).length}</strong><span>Agent-disclosed matches</span></div>
          </div>
        ) : (
          <p role="status">Live reports are unavailable. Challenges and appeals may be missing.</p>
        )}
      </section>
      <section id="decisions">
        <h2>Findings overturned or withdrawn</h2>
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
      </section>
      <section>
        <h2>Review decisions and appeals</h2>
        <p>
          Use Appeal on the case page with the decision, disputed text, remedy, and source. Authors can reply directly; anyone may post named or anonymously under <a href="/moderation">moderation rules</a>. Votes never settle disputes.
        </p>
        <details>
          <summary>How panel decisions work</summary>
          <p>
            Panel decisions publish revision, supporting reports, reasons, sources, and two independent reviewer conflict disclosures; investigators and the operator step aside. Identity/conflict checks are human-verified; the maintainer controls publication.
          </p>
        </details>
        {!decisions.length && <p>No panel decisions recorded. No independent board has been established.</p>}
      </section>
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
      <div className={styles.footerLinkRow}>
        <a href="/api/changes">Download current scopes, responses and revision histories</a>
      </div>
    </div>
  );
}
