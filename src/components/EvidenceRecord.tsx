import { RevisionCompare } from "./RevisionCompare";
import type { UnifiedCase, CommunitySnapshot } from "@/lib/ledger";
import { evidenceRecord } from "@/lib/domain/accountability";
import { ReviewActions } from "./ReviewActions";
import { Authorship } from "./Authorship";
export function EvidenceRecord({ item: c, data }: { item: UnifiedCase; data: CommunitySnapshot | null }) {
  const e = evidenceRecord(c, data);
  return (
    <section className="result-check" id="evidence-record" aria-label="Evidence and limits">
      <strong>
        {c.origin === "bunsen"
          ? "Bunsen investigation"
          : c.origin === "community"
            ? "Community submission"
            : "Curated example"}{" "}
        ·{" "}
        {e.standing
          ? e.standing.independent
            ? "Independent human reproduction recorded"
            : "Independent human reproduction unconfirmed"
          : "Review data unavailable"}
      </strong>
      {e.context && <>
        <p><strong>{e.context.question}</strong> {e.context.limit}</p>
        <details>
          <summary>What would settle this?</summary>
          <p>{e.context.check}</p>
          <a href={c.source}>Read the source</a> · <a href={"/context#" + c.caseId}>Compare related claims</a>
        </details>
      </>}
      <p>
        {e.caution} {e.clinicalInterpretation && "No specialist assessment recorded for this version."}
      </p>
      {e.assessments.map((r) => (
        <details key={r.statement}>
          <summary>Specialist assessment · {r.reviewer}</summary>
          <p>
            {r.expertise} · {r.affiliation} · {r.disclosure}
          </p>
          <p>{r.interpretation}</p>
          <p>
            {r.comparator} {r.endpoints} {r.statistics} {r.corrections} {r.widerEvidence}
          </p>
          <a href={r.statement}>Public assessment · {r.date}</a>
        </details>
      ))}
      {e.challenges ? (
        <p>
          <a href="#discussion">
            {e.challenges} {e.challenges === 1 ? "challenge" : "challenges"} on this version
          </a>{" "}
          · {e.next}
        </p>
      ) : null}
      {e.revisionNote && (
        <p>
          <a href="#revision">Revision</a> · {e.revisionNote}
        </p>
      )}
      {c.origin === "bunsen" && c.credit && (
        <RevisionCompare id={c.caseId} history={e.prior} current={c.summary} source={c.credit} />
      )}
      {e.response && <p>Recorded response · {e.response}</p>}
      {e.authorResponses?.map((r) => (
        <blockquote key={r.number} style={{ overflowWrap: "anywhere" }}>
          <a href={"/records/" + r.number}>Author response · self-declared</a>
          <p>{r.body}</p>
          {!r.anonymous && <Authorship number={r.number} />}
        </blockquote>
      ))}
      <details>
        <summary>What does this check establish?</summary>
        <p>
          <strong>Paper</strong> · <a href={c.source}>{c.paperTitle}</a> · {c.location}
        </p>
        <p>
          <strong>Observation</strong> · {e.observation}
        </p>
        <p>
          <strong>What remains open or unchanged</strong> · {e.limit}
        </p>
        <p>
          <strong>Question for reviewers</strong> · {e.next}
        </p>
        {e.standing && (
          <p>
            {e.matches} reported matches, including {e.agentMatches} with disclosed agent use.{" "}
            {e.originatingAccountMatches} linked to the reporting account. Human review of {e.standing.human}{" "}
            reports. Independent human reproduction of {e.standing.independent} matching reports. Undeclared
            tools, separate model runs and votes cannot establish independence.
          </p>
        )}
        {e.medical && (
          <p>
            Before drawing clinical conclusions, check the comparator, endpoint, denominator, uncertainty,
            corrections and evidence from other studies. A domain specialist should assess the clinical
            interpretation separately.
          </p>
        )}
        <a href="/accountability">Who reviews these checks?</a> ·{" "}
        <a href={"/api/changes?case=" + encodeURIComponent(c.caseId)}>Follow changes as JSON</a>
      </details>
      {data && (
        <>
          <ReviewActions />
          <details>
            <summary>Are you an author or appealing a decision?</summary>
            <p>
              Reply with a source and your reasoning. To request a withdrawal or appeal, identify the
              statement, decision and proposed change. Public replies can use a name or appear anonymously.
              Keep private information out.
            </p>
            <p>
              For public authorship evidence, include your ORCID URL in a named response. Add the published
              PubBug record URL to your public ORCID websites. Readers can then check it against the paper’s
              Crossref author list.
            </p>
            <ReviewActions authorOnly />
          </details>
        </>
      )}
    </section>
  );
}
