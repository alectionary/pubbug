import { Copy } from "./Submit";
import { onMap } from "@/lib/research-map";
import { readingFor, readingInvitation } from "@/lib/domain/second-reading";
import { RevisionCompare } from "./RevisionCompare";
import type { UnifiedCase, CommunitySnapshot } from "@/lib/ledger";
import { evidenceRecord } from "@/lib/domain/accountability";
import { type interpretation, journalLabel, revisionLabel, sourceLinks } from "@/lib/domain/finding-context";
import { ReviewActions } from "./ReviewActions";
import { ResearchSupport } from "./ResearchSupport";
import { Authorship } from "./Authorship";

export function RevisionNotice({ item }: { item: UnifiedCase }) {
  const label = revisionLabel(item);
  if (!label) return null;
  return (
    <details id="revision" className="case-revision" open>
      <summary>{label}</summary>
      {item.revisionNote && <p>{item.revisionNote}</p>}
      <a href="#investigation">See the case history</a>
    </details>
  );
}

export function EvidenceRecord({
  compact = false,
  item: c,
  data,
  fair,
  citation,
  children,
}: {
  compact?: boolean;
  children: React.ReactNode;
  item: UnifiedCase;
  data: CommunitySnapshot | null;
  fair: ReturnType<typeof interpretation>;
  citation: string;
}) {
  const task = readingFor(c);
  const e = evidenceRecord(c, data);
  const links = sourceLinks(c);
  const source =
    c.origin === "bunsen"
      ? "Bunsen investigation"
      : c.origin === "community"
        ? "Community submission"
        : "Curated example";
  const standing = !e.standing
    ? "Review data unavailable"
    : e.standing.independent
      ? "Independent human reproduction recorded"
      : "No independent human confirmation yet";
  const check = e.context?.check || fair?.check || "";
  const support = <>
      {onMap(c) ? <div>
        <strong>What do you get from the source?</strong>
        <p>{task.place} · {task.question}</p>
        <div className="actions">
          <a className="cta" href={task.path}>Review the source privately</a>
          <Copy label="Copy invitation for a colleague" value={readingInvitation(task)}/>
          <a href={"/map?case="+encodeURIComponent(c.slug)}>Check with an agent</a>
        </div>
      </div> : <a href={task.path}>Review the source privately</a>}
      <ResearchSupport
        key={c.caseId + (e.revision || "")}
        item={{
          caseId: c.caseId,
          revision: e.revision || "original",
          source: links.paper,
          update: links.update,
          impactWithdrawn: e.impactWithdrawn,
          location: c.location,
          journal: journalLabel(c),
          inactive: e.inactive,
          check,
          citation,
          live: Boolean(data),
        }}
      />
  </>;
  return (
    <section className="result-check" id="evidence-record" aria-label="Evidence and limits">
      {(e.response || Boolean(e.authorResponses?.length)) && (
        <div id="author-replies">
          {e.response && (
            <blockquote>
              <strong>Author response</strong>
              <p>{e.response}</p>
            </blockquote>
          )}
          {e.authorResponses?.map((r) => (
            <blockquote key={r.number}>
              <a href={"/records/" + r.number}>Author response · self-declared</a>
              <p>{r.body}</p>
              {!r.anonymous && <Authorship number={r.number} />}
            </blockquote>
          ))}
        </div>
      )}
      {e.context && (
        <p>
          <strong>{e.context.question}</strong> {e.context.limit}
        </p>
      )}
      {!e.context && !e.inactive && !e.impactWithdrawn && <p>{e.caution}</p>}
      {e.challenges && !e.inactive ? (
        <p>
          <a href="#discussion">
            Read {e.challenges === 1 ? "the challenge" : "all " + e.challenges + " challenges"} to this
            version
          </a>
        </p>
      ) : null}
      {fair && !e.impactWithdrawn && (
        <details id="interpretation">
          <summary>What else could explain this?</summary>
          <p>{fair.alternative}</p>
          <p>
            <strong>What still holds</strong> {fair.stands}
          </p>
          <p>
            <strong>How to check</strong> {check}
          </p>
          <a href={c.source}>Read the source</a>
          {e.context && (
            <>
              {" "}
              · <a href={"/context#" + c.caseId}>Compare related claims</a>
            </>
          )}
        </details>
      )}
      {children}
      {compact ? <details><summary>Review privately, invite a colleague or report how you used this result</summary>{support}</details> : support}
      <details>
        <summary>
          {source} · {standing}
        </summary>
        <p>
          <a href={links.paper}>{c.paperTitle}</a> · {c.location}
        </p>
        {e.context && <p>{e.caution}</p>}
        {e.clinicalInterpretation && <p>No specialist assessment recorded for this version.</p>}
        {e.standing && (
          <p>
            {e.matches} reported matches, including {e.agentMatches} with disclosed agent use.{" "}
            {e.originatingAccountMatches} linked to the reporting account. Human reviewers assessed{" "}
            {e.standing.human} reports. Independent human reproduction of {e.standing.independent} matching
            reports.
          </p>
        )}
        <a href="/accountability">Who reviews these checks?</a> ·{" "}
        <a href={"/api/changes?case=" + encodeURIComponent(c.caseId)}>Follow changes as JSON</a>
      </details>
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
      {data && !compact && <ReviewActions />}
      {c.origin === "bunsen" && c.credit && (
        <RevisionCompare id={c.caseId} history={e.prior} current={c.summary} source={c.credit} />
      )}
    </section>
  );
}
