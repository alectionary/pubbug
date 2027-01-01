export type StandingTone =
  | "retracted"
  | "corrected"
  | "disputed"
  | "reproduced"
  | "open"
  | "passed"
  | "unchecked";

export type StandingSlot = {
  label: string;
  value: string;
  detail: string;
  href?: string | undefined;
  tone: "alert" | "ok" | "warn" | "neutral";
};

export type PaperStandingInput = {
  doi: string;
  title: string;
  journal?: string | undefined;
  year?: number | undefined;
  canonicalUrl: string;
  asOfDate: string;
  isRetracted: boolean;
  noticesCount: number;
  noticeLabels: string[];
  casesCount: number;
  reproducedCount: number;
  disputedCount: number;
  correctedCount: number;
  recomputedMismatchesCount: number;
  observationsCount: number;
  passedScansCount: number;
  totalScanSuites: number;
  commentsCount: number;
  authorResponsesCount: number;
  hasExternalReports: boolean;
  liveMetaChecked: boolean;
  liveCommunityAvailable: boolean;
  citationNote?: string | undefined;
};

export type PaperStandingSummary = {
  tone: StandingTone;
  badge: string;
  headline: string;
  scopeLine: string;
  slots: StandingSlot[];
  plainCitation: string;
  markdownCitation: string;
  bibtexAnnote: string;
};

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function escapeBibtex(value: string): string {
  return value.replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
}

export function buildPaperStanding(
  input: PaperStandingInput,
): PaperStandingSummary {
  const {
    doi,
    title,
    journal,
    year,
    canonicalUrl,
    asOfDate,
    isRetracted,
    noticesCount,
    noticeLabels,
    casesCount,
    reproducedCount,
    disputedCount,
    correctedCount,
    recomputedMismatchesCount,
    observationsCount,
    passedScansCount,
    totalScanSuites,
    commentsCount,
    authorResponsesCount,
    hasExternalReports,
    liveMetaChecked,
    liveCommunityAvailable,
  } = input;

  let tone: StandingTone = "unchecked";
  let badge = "No findings recorded";
  let headline =
    "No PubBug findings are recorded for this paper yet. Run an instant check below or inspect the original source.";
  let scopeLine =
    "Absence of a PubBug record does not establish that a paper is free of errors. Most published articles have not been audited.";

  if (isRetracted) {
    tone = "retracted";
    badge = "Retracted";
    headline =
      "Scholarly indexes mark this paper as retracted. Read the publisher’s retraction notice before relying on its results.";
    scopeLine =
      "Retraction status comes from Crossref, OpenAlex, or a verified journal notice linked on this record.";
  } else if (correctedCount > 0 || noticesCount > 0) {
    tone = "corrected";
    badge = "Correction recorded";
    const noticeText =
      noticeLabels.length > 0 ? noticeLabels.slice(0, 2).join(", ") : "correction";
    headline =
      casesCount > 0
        ? `A publisher ${noticeText.toLowerCase()} is recorded alongside ${plural(casesCount, "checked finding", "checked findings")} on this paper.`
        : `A publisher notice (${noticeText}) is linked in Crossref for this paper.`;
    scopeLine =
      "A correction on one result may leave other claims unchanged or may not address every recorded question. Check which table or figure the notice covers.";
  } else if (disputedCount > 0) {
    tone = "disputed";
    badge = "Disputed finding";
    headline = `${plural(disputedCount, "finding", "findings")} on this paper ${disputedCount === 1 ? "has" : "have"} an active challenge or competing explanation.`;
    scopeLine =
      "A challenge does not automatically overturn a finding, and an unresolved question does not invalidate the rest of the paper.";
  } else if (reproducedCount > 0) {
    tone = "reproduced";
    badge = "Reproduced finding";
    headline = `${plural(reproducedCount, "finding", "findings")} on this paper ${reproducedCount === 1 ? "was" : "were"} independently reproduced against the primary source${recomputedMismatchesCount > 0 ? ` (${plural(recomputedMismatchesCount, "machine-recomputed mismatch", "machine-recomputed mismatches")})` : ""}.`;
    scopeLine =
      "Each finding checks one specific result or file. It cannot by itself establish intent, clinical risk, or invalidate unaffected parts of the study.";
  } else if (casesCount > 0) {
    tone = "open";
    badge = "Open finding";
    headline = `${plural(casesCount, "finding is", "findings are")} recorded on this paper${recomputedMismatchesCount > 0 ? `, including ${plural(recomputedMismatchesCount, "machine-recomputed mismatch", "machine-recomputed mismatches")}` : ""}. Independent human review is still open.`;
    scopeLine =
      "Open findings await independent verification against the original article and supplementary files. Competing benign explanations should be tested first.";
  } else if (observationsCount > 0) {
    tone = "open";
    badge = "Audited observation";
    headline = `${plural(observationsCount, "statistical or figure observation is", "statistical or figure observations are")} recorded on this paper with source locations and replay details.`;
    scopeLine =
      "An observation describes a specific discrepancy or overlap in a table, workbook, or figure. Check the primary source before drawing broader conclusions.";
  } else if (hasExternalReports) {
    tone = "open";
    badge = "External report linked";
    headline =
      "External review reports are linked for this paper. Inspect the primary source and any linked PubBug recheck below.";
    scopeLine =
      "External reports reflect what third parties wrote and are not automatically verified by PubBug.";
  } else if (passedScansCount > 0) {
    tone = "passed";
    badge = `${plural(passedScansCount, "automated check", "automated checks")} passed`;
    headline = `${plural(passedScansCount, "automated check suite", "automated check suites")} ran on available open files and raised no flags.`;
    scopeLine =
      "Passing automated checks does not prove a study is error-free. Automated screens cannot inspect paywalled raw data, unpublished protocols, or every figure.";
  } else if (commentsCount > 0) {
    tone = "open";
    badge = "Reader discussion";
    headline = `${plural(commentsCount, "public comment", "public comments")} recorded on this paper${authorResponsesCount > 0 ? `, including ${plural(authorResponsesCount, "self-declared author reply", "self-declared author replies")}` : ""}.`;
    scopeLine =
      "Reader comments are community contributions and are separate from verified mathematical findings.";
  }

  const noticeSlot: StandingSlot = isRetracted
    ? {
        label: "Publisher status",
        value: "Retracted",
        detail:
          noticesCount > 0
            ? plural(noticesCount, "linked notice", "linked notices")
            : "Flagged in scholarly indexes",
        href: "#updates",
        tone: "alert",
      }
    : noticesCount > 0
      ? {
          label: "Publisher status",
          value: plural(noticesCount, "notice", "notices"),
          detail: noticeLabels.slice(0, 2).join(" · ") || "Linked in Crossref",
          href: "#notices",
          tone: "ok",
        }
      : {
          label: "Publisher status",
          value: liveMetaChecked ? "No notice found" : "Not checked live",
          detail: liveMetaChecked
            ? "No Crossref correction or retraction"
            : "Check publisher record directly",
          href: "#updates",
          tone: "neutral",
        };

  const findingsTotal = casesCount + observationsCount;
  const findingsSlot: StandingSlot =
    casesCount > 0
      ? {
          label: "Checked findings",
          value: plural(casesCount, "case", "cases"),
          detail: [
            recomputedMismatchesCount > 0
              ? plural(recomputedMismatchesCount, "math mismatch", "math mismatches")
              : "",
            reproducedCount > 0 ? `${reproducedCount} reproduced` : "",
            disputedCount > 0 ? `${disputedCount} disputed` : "",
          ]
            .filter(Boolean)
            .join(" · ") || "Open for independent review",
          href: "#cases",
          tone: disputedCount > 0 ? "warn" : "alert",
        }
      : observationsCount > 0
        ? {
            label: "Observations",
            value: plural(observationsCount, "note", "notes"),
            detail: "Source-linked checks",
            href: "#observations",
            tone: "warn",
          }
        : {
            label: "Checked findings",
            value: "0 recorded",
            detail: hasExternalReports
              ? "External reports linked below"
              : "Run instant check or report a finding",
            href: hasExternalReports ? "#external-reports" : "#cases",
            tone: "neutral",
          };

  const scansSlot: StandingSlot =
    passedScansCount > 0 && !isRetracted
      ? {
          label: "Automated scans",
          value: `${passedScansCount}/${totalScanSuites} passed`,
          detail: "No flags in screened open files",
          href: "#scans",
          tone: "ok",
        }
      : {
          label: "Automated scans",
          value: "Not in batch index",
          detail: "Run on-demand check below",
          href: "#instant-check",
          tone: "neutral",
        };

  const discussionSlot: StandingSlot = !liveCommunityAvailable
    ? {
        label: "Discussion",
        value: "Offline",
        detail: "Live comments unavailable",
        tone: "neutral",
      }
    : commentsCount > 0
      ? {
          label: "Discussion",
          value: plural(commentsCount, "comment", "comments"),
          detail:
            authorResponsesCount > 0
              ? plural(authorResponsesCount, "author reply", "author replies")
              : "Read or reply below",
          href: "#discussion",
          tone: authorResponsesCount > 0 ? "ok" : "neutral",
        }
      : {
          label: "Discussion",
          value: "No comments yet",
          detail: "Ask a question or attach a check",
          href: "#compose-comment",
          tone: "neutral",
        };

  const defaultPlain =
    input.citationNote ||
    `PubBug verification record for "${title}" (${[journal, year].filter(Boolean).join(", ") || doi}), checked ${asOfDate}: ${badge}. ${findingsTotal > 0 ? `${plural(findingsTotal, "recorded check", "recorded checks")}. ` : ""}${canonicalUrl}`;

  const markdownCitation = `[PubBug record (${badge}, checked ${asOfDate})](${canonicalUrl}) — ${defaultPlain}`;
  const bibtexAnnote = `annote = {PubBug verification record (${escapeBibtex(badge)}, checked ${asOfDate}): ${escapeBibtex(defaultPlain)} ${canonicalUrl}}`;

  return {
    tone,
    badge,
    headline,
    scopeLine,
    slots: [noticeSlot, findingsSlot, scansSlot, discussionSlot],
    plainCitation: defaultPlain,
    markdownCitation,
    bibtexAnnote,
  };
}
