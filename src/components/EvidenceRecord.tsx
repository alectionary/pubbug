import { currentDurability } from "@/lib/domain/durability";
import { currentRocket, type ReadingSource } from "@/lib/domain/reading-sources";
import { Copy } from "./Submit";
import { onMap } from "@/lib/research-map";
import { readingFor, readingInvitation } from "@/lib/domain/second-reading";
import { RevisionCompare } from "./RevisionCompare";
import type { UnifiedCase, CommunitySnapshot } from "@/lib/ledger";
import { evidenceRecord } from "@/lib/domain/accountability";
import { type interpretation, journalLabel, revisionLabel } from "@/lib/domain/finding-context";
import { ReviewActions } from "./ReviewActions";
import { ResearchSupport } from "./ResearchSupport";
import { Authorship } from "./Authorship";

export function RevisionNotice({ item }: { item: UnifiedCase }) {
  const label = revisionLabel(item);
  if (!label) return null;
  const compact = currentDurability(item) && item.revisionNote;
  return (
    <aside id="revision" className="case-revision">
      <strong>{label}</strong>
      {compact ? (
        <>
          <p>We withdrew our inference about intent and responsibility. Five of the 345 pairs also fell outside our original error limit.</p>
          <details>
            <summary>Read the full correction</summary>
            <p>{item.revisionNote}</p>
          </details>
        </>
      ) : item.revisionNote && <p>{item.revisionNote}</p>}
      <a href="#investigation">{compact ? "Case history" : "See the case history"}</a>
    </aside>
  );
}

type EvidenceProps = {
  item: UnifiedCase;
  data: CommunitySnapshot | null;
  fair: ReturnType<typeof interpretation>;
  citation: string;
};

export function ReaderLinks() {
  return (
    <div className="reader-links">
      <a href="#reliance">I used this result</a>
      <a href="#respond">Respond to this finding</a>
    </div>
  );
}

export function ReviewResources({ item: c }: { item: UnifiedCase }) {
  const task = readingFor(c);
  return (
    <div className="review-resources">
      <ReaderLinks />
      <h3>Check independently</h3>
      <a href={task.path}>Review the source privately →</a>
      {onMap(c) && (
        <div className="actions">
          <Copy label="Copy invitation for a colleague" value={readingInvitation(task)} />
          <a href={"/map?case=" + encodeURIComponent(c.slug)}>Check with an agent</a>
        </div>
      )}
    </div>
  );
}

export function ReaderSupport({
  item: c,
  data,
  fair,
  citation,
  sources,
}: EvidenceProps & { sources: readonly ReadingSource[] }) {
  const e = evidenceRecord(c, data);
  const check = e.context?.check || fair?.check || "";
  return (
    <ResearchSupport
      key={c.caseId + (e.revision || "")}
      item={{
        caseId: c.caseId,
        revision: e.revision || "original",
        sources,
        impactWithdrawn: e.impactWithdrawn,
        journal: journalLabel(c),
        inactive: e.inactive,
        check,
        citation,
        live: Boolean(data),
      }}
    />
  );
}

export function EvidenceRecord({
  item: c,
  data,
  fair,
  children,
}: Omit<EvidenceProps, "citation"> & { children: React.ReactNode }) {
  const e = evidenceRecord(c, data);
  const check = e.context?.check || fair?.check || "";
  return (
    <section className="story-evidence" aria-label="Evidence and limits">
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
      {children}
      {e.context && (
        <p className="story-caution">
          <strong>{e.context.question}</strong> {e.context.limit}
        </p>
      )}
      {!e.context && !e.inactive && !e.impactWithdrawn && <p className="story-caution">{e.caution}</p>}
      {e.challenges && !e.inactive ? (
        <p>
          <a href="#discussion">
            Read {e.challenges === 1 ? "the challenge" : "all " + e.challenges + " challenges"} to this
            version
          </a>
        </p>
      ) : null}
      {fair && !e.impactWithdrawn && !e.inactive && (
        <section id="interpretation" className="story-limit">
          {currentRocket(c) ? (
            <>
              <h2>What would settle it?</h2>
              <p>
                The trial gives both measures. The question is which one the guideline authors meant to use. A
                note explaining the time period for those two figures would clear that up.
              </p>
            </>
          ) : (
            <>
              <h2>What could change this finding?</h2>
              <p>{fair.alternative}</p>
              {fair.stands && fair.stands !== fair.alternative && <p>{fair.stands}</p>}
              {check && check !== fair.alternative && check !== fair.stands && <p>{check}</p>}
            </>
          )}
          {e.context && <a href={"/context#" + c.caseId}>Compare related claims</a>}
        </section>
      )}
      {e.assessments.map((r) => (
        <section key={r.statement}>
          <h3>Specialist assessment · {r.reviewer}</h3>
          <p>
            {r.expertise} · {r.affiliation} · {r.disclosure}
          </p>
          <p>{r.interpretation}</p>
          <p>
            {r.comparator} {r.endpoints} {r.statistics} {r.corrections} {r.widerEvidence}
          </p>
          <a href={r.statement}>Public assessment · {r.date}</a>
        </section>
      ))}
    </section>
  );
}

export function EvidenceHistory({ item: c, data }: Pick<EvidenceProps, "item" | "data">) {
  const e = evidenceRecord(c, data);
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
  return (
    <section className="story-history">
      <h2>{source}</h2>
      <p>{standing}</p>
      {e.context && <p>{e.caution}</p>}
      {e.clinicalInterpretation && <p>No specialist assessment recorded for this version.</p>}
      {e.standing && ((e.matches ?? 0) > 0 || e.standing.human > 0) && (
        <p>
          {e.matches} reported matches, including {e.agentMatches} with disclosed agent use.{" "}
          {e.originatingAccountMatches} linked to the reporting account. Human reviewers assessed{" "}
          {e.standing.human} reports. Independent human reproduction of {e.standing.independent} matching
          reports.
        </p>
      )}
      <a href="/accountability">Who reviews these checks?</a> ·{" "}
      <a href={"/api/changes?case=" + encodeURIComponent(c.caseId)}>Follow changes as JSON</a>
      {data && <ReviewActions />}
      {c.origin === "bunsen" && c.credit && (
        <RevisionCompare id={c.caseId} history={e.prior} current={c.summary} source={c.credit} />
      )}
    </section>
  );
}
