import { records } from "../challenge";
import { commentKinds, paperLink, type CommentKind, type publicData } from "../community";
import { STATIC_CASES, type UnifiedCase } from "../ledger";
import { isProofMethod, methods, normalizeIdentifier, type ProofMethod } from "../proof";
import type {
  AssessmentItem,
  AssessmentState,
  AssessmentSubmissionType,
  AssessmentTopic,
} from "./assessments-client";
import { caseReading } from "./case-reading";

export {
  ASSESSMENT_FULL_PAGE_SIZE,
  ASSESSMENT_HOME_PAGE_SIZE,
  ASSESSMENT_SORTS,
  ASSESSMENT_STATE_BADGES,
  ASSESSMENT_STATE_LABELS,
  ASSESSMENT_STATE_ORDER,
  ASSESSMENT_TOPICS,
  ASSESSMENT_TYPE_LABELS,
  ASSESSMENT_TYPE_ORDER,
  DEFAULT_ASSESSMENT_QUERY,
  buildAssessmentUrl,
  computeAssessmentFacets,
  filterAssessments,
  hasActiveAssessmentFilters,
  isAssessmentSort,
  isAssessmentState,
  isAssessmentSubmissionType,
  isAssessmentTopic,
  parseAssessmentQuery,
  sortAssessments,
} from "./assessments-client";

export type {
  AssessmentFacetOption,
  AssessmentFacets,
  AssessmentItem,
  AssessmentQuery,
  AssessmentSort,
  AssessmentState,
  AssessmentSubmissionType,
  AssessmentTopic,
} from "./assessments-client";

type CommunityData = ReturnType<typeof publicData>;

function proofMethodTag(method: ProofMethod): string {
  switch (method) {
    case "ratio":
      return "Ratio";
    case "ciBound":
      return "Confidence interval";
    case "percent":
    case "frequency":
      return "Percentage";
    case "product":
    case "product3":
      return "Multiplication";
    case "sum":
    case "sum3":
    case "sum4":
      return "Table total";
    case "difference":
      return "Difference";
    case "t":
    case "F":
    case "chi2":
    case "r":
    case "z":
    case "fisher2x2":
    case "eta":
      return "Statistical test";
    case "oddsRatio2x2":
    case "veFromRatio":
      return "Effect ratio";
    case "accuracyRange":
    case "f1Bound":
    case "ppv":
    case "npv":
    case "diceIou":
      return "Classification metric";
    case "grim":
    case "closureFeasibility":
      return "Granularity check";
    case "reciprocal":
    case "log2FoldChange":
    case "negLog10P":
    case "halfLifeRate":
    case "gibbsFreeEnergy":
    case "shannonEvenness":
    case "nseRsr":
    case "kge":
    case "olsAdjR2":
    case "did2x2":
      return methods[method][0];
  }
}

function topicFromCommentKind(kind: CommentKind): AssessmentTopic {
  switch (kind) {
    case "statistical":
      return "Statistics";
    case "data":
      return "Data";
    case "figure":
      return "Figures";
    case "methodology":
    case "trial":
    case "citation":
    case "correction":
      return "Methods";
    case "author-response":
    case "general":
      return "Discussion";
  }
}

function topicFromCaseGroup(group: UnifiedCase["group"] | undefined, hasMethod: boolean): AssessmentTopic {
  if (group === "Statistics" || group === "Data" || group === "Figures" || group === "Methods") {
    return group;
  }
  return hasMethod ? "Statistics" : "Discussion";
}

function addUnique(list: string[], value: string | null | undefined) {
  if (value && !list.includes(value)) list.push(value);
}

export function buildAssessmentItems(
  data: CommunityData,
  cases: readonly UnifiedCase[] = STATIC_CASES,
): AssessmentItem[] {
  const byId = new Map<string, UnifiedCase>();
  const byDoi = new Map<string, UnifiedCase>();
  for (const c of cases) {
    for (const key of [c.caseId, c.pbId, c.slug, ...c.aliases]) {
      if (key) byId.set(key.toLowerCase(), c);
    }
    if (c.doi) {
      const normalized = normalizeIdentifier(c.doi).toLowerCase();
      if (!byDoi.has(normalized)) byDoi.set(normalized, c);
    }
  }

  return records(data).map(({ entry, doi, label, outcome, date }) => {
    const ref = entry.comment ?? entry.draft;
    const explicitId =
      entry.comment?.caseId ||
      ("caseId" in entry ? entry.caseId : undefined) ||
      ("finding" in entry ? entry.finding : undefined) ||
      (entry.draft ? "C-" + entry.number : "");
    const linkedCase = explicitId ? byId.get(explicitId.toLowerCase()) : undefined;
    const normalizedDoi = doi ? normalizeIdentifier(doi) : linkedCase?.doi ? normalizeIdentifier(linkedCase.doi) : "";
    const doiCase = normalizedDoi ? byDoi.get(normalizedDoi.toLowerCase()) : undefined;
    const metaCase = linkedCase ?? doiCase;

    const rawMethod = entry.draft?.proof?.method ?? linkedCase?.proof?.method;
    const proofMethod = isProofMethod(rawMethod) ? rawMethod : null;
    const methodLabel = proofMethod ? methods[proofMethod][0] : null;

    const submissionType: AssessmentSubmissionType =
      entry.reviewLabel === "AI reviewed"
        ? "ai-check"
        : entry.draft
          ? "finding"
          : outcome === "Verify"
            ? "reproduction"
            : outcome === "Challenge"
              ? "challenge"
              : "discussion";

    const topic: AssessmentTopic = entry.comment?.kind
      ? topicFromCommentKind(entry.comment.kind)
      : topicFromCaseGroup(linkedCase?.group, Boolean(proofMethod));

    const tags: string[] = [];
    if (proofMethod) addUnique(tags, proofMethodTag(proofMethod));
    if (entry.comment?.kind && entry.comment.kind !== "general") {
      addUnique(tags, commentKinds[entry.comment.kind]);
    }
    if (entry.draft?.proof) addUnique(tags, "Executable calculation");
    if (submissionType === "reproduction") addUnique(tags, "Reproduction");
    if (submissionType === "challenge") addUnique(tags, "Challenge");
    if (entry.comment?.authorDeclared) addUnique(tags, "Author declared");
    if (entry.editorial?.method === "panel") addUnique(tags, "Multi-model panel");
    else if (entry.editorial?.method === "editor") addUnique(tags, "Editorial review");
    if (linkedCase) addUnique(tags, "Linked case");

    const paperTitle = ref?.meta?.paperTitle?.trim() || metaCase?.paperTitle?.trim() || "";
    const caseTitle = linkedCase ? caseReading(linkedCase).title.trim() || linkedCase.title.trim() : "";
    const title = caseTitle || paperTitle || ref?.location?.trim() || normalizedDoi || label;
    const secondaryPaperTitle = paperTitle && paperTitle.toLowerCase() !== title.toLowerCase() ? paperTitle : null;

    const journal = ref?.meta?.journal?.trim() || metaCase?.journal?.trim() || "";
    const year = ref?.meta?.year || metaCase?.year || 0;
    const location = ref?.location?.trim() || linkedCase?.location?.trim() || "";
    const excerpt = ref?.excerpt?.trim() || "";
    const state: AssessmentState = entry.editorial?.decision ?? "waiting";

    return {
      number: entry.number,
      state,
      submissionType,
      label,
      topic,
      tags,
      title,
      paperTitle: secondaryPaperTitle,
      doi: normalizedDoi,
      journal,
      year,
      location,
      excerpt,
      reason: entry.editorial?.reason?.trim() || "",
      next: entry.editorial?.next?.trim() || "",
      reviewMethod: entry.editorial?.method ?? null,
      assessedDate: entry.editorial?.date ?? null,
      created: date,
      handle: entry.handle || "",
      recordUrl: "/records/" + entry.number,
      paperUrl: normalizedDoi ? paperLink(normalizedDoi) : null,
      caseId: linkedCase ? linkedCase.pbId || linkedCase.caseId : null,
      caseUrl: linkedCase ? linkedCase.canonicalPath : null,
      methodLabel,
    };
  });
}
