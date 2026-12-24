import { useEffect, useRef } from "react";
import { Check, CircleCheck, Info } from "lucide-react";
import type { CalculationMatch, CalculationReview } from "@/lib/domain/calculation-review";
import type { PaperAuditReport } from "@/lib/forensics/audit";
import styles from "./PassedChecks.module.css";

function CheckRows({ rows }: { rows: CalculationMatch[] }) {
  return (
    <ul className={styles.rows} aria-label="Calculations that passed">
      {rows.map(({ label, quote, reason, where }) => (
        <li key={JSON.stringify([where, label, quote, reason])}>
          <Check size={18} strokeWidth={3} aria-hidden="true" />
          <span>{where && where + " · "}{quote}</span>
          <span>{reason}</span>
        </li>
      ))}
    </ul>
  );
}

export function PassedChecks({ review, flags, limit, references = 0, reveal = false, heading: Heading = "h3" }: {
  review: CalculationReview;
  flags: number;
  limit?: string | undefined;
  references?: number;
  reveal?: boolean;
  heading?: "h2" | "h3";
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (reveal && panel.current && panel.current.getBoundingClientRect().bottom > window.innerHeight) {
      panel.current.scrollIntoView({ block: "center", behavior: "instant" });
    }
  }, [reveal]);
  const { matches, inconclusive } = review;
  const count = matches.length;
  const clear = count > 0 && !flags && !limit && !inconclusive;
  const title = count === 1 ? "1 numerical check passed" : count + " numerical checks passed";
  const first = clear ? 5 : 3;
  const list = <>
    <CheckRows rows={matches.slice(0, first)} />
    {count > first && <details>
      <summary>Show {count - first} more</summary>
      <CheckRows rows={matches.slice(first)} />
    </details>}
  </>;

  if (flags) {
    return count ? <details className={styles.mixed}>
      <summary>{title}</summary>
      {list}
    </details> : null;
  }

  return (
    <section ref={panel} className={styles.panel} data-outcome={clear ? "passed" : "limited"}>
      <div role="status"><Heading className={styles.title}>
        {clear ? <CircleCheck size={24} aria-hidden="true" /> : <Info size={20} aria-hidden="true" />}
        {clear && count > 1 ? "All " + title : count ? title :
          inconclusive ? "The numbers need more context" : "No calculations to verify"}
      </Heading></div>
      {count > 0 && list}
      {references > 0 && <div className={styles.references}>
        <Check size={18} strokeWidth={3} aria-hidden="true" />
        No retractions found in {references === 1 ? "the reference checked" : "the " + references + " references checked"}.
      </div>}
      {limit && <p>{limit}</p>}
      {inconclusive > 0 && <p>{inconclusive} {inconclusive === 1 ? "calculation was" : "calculations were"} inconclusive. Check the original values and assumptions.</p>}
      {clear && <p>These checks cover the reported numbers. The study design and source data need separate review.</p>}
      {!count && !inconclusive && !limit && <p>PubBug couldn’t recognise a calculation in this text. Include a count with its percentage or a test statistic with its p-value.</p>}
    </section>
  );
}

export function PaperChecks({ report, flags = report.totalFlags, incomplete = false }: {
  report: PaperAuditReport;
  flags?: number;
  incomplete?: boolean;
}) {
  const { paper, coverage, calculationReview } = report;
  if (!report.scannedCharCount || !calculationReview) return null;
  const excerpt = paper.fullTextSource.endsWith("+ User Excerpt");
  const limit = coverage.detectorErrors.length || incomplete ? "Some checks could not finish."
    : paper.isRetracted || paper.retractedReferences.length ? "Review the retraction notice before using these results."
    : report.existingFindings.length ? "PubBug has published findings on this paper. Read them alongside these checks."
    : paper.updates.length ? "The publisher has issued an update. Check the notice alongside these results."
    : coverage.scope === "abstract_only" ? (excerpt ? "Only the abstract and the text you supplied were checked." : "Only the abstract was checked. Supply the results section to check more numbers.")
    : coverage.scope === "metadata_only" ? "Only the text you supplied could be checked."
    : coverage.missingPages ? "Some PDF pages had no readable text. These checks cover only the pages PubBug could read."
    : paper.fullTextTruncated || paper.fullTextFallbackReason ? "Only part of the paper was available to check."
    : report.contextGuardrails.length ? "Check the assumptions below before drawing conclusions."
    : undefined;
  return <PassedChecks reveal review={calculationReview} flags={flags} limit={limit}
    references={paper.retractedReferences.length ? 0 : paper.totalReferencesChecked} />;
}
