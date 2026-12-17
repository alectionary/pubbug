export const title = "PubBug Community Moderation and AI Handover";

function voteSummary(votes) {
  const vals = Object.values(votes || {});
  let support = 0;
  let dissent = 0;
  for (const val of vals) {
    if (val === 1) support += 1;
    else if (val === -1) dissent += 1;
  }
  return { count: vals.length, score: support - dissent, dissent };
}

export function state(v) {
  if (v.status === "none") return "Not submitted";
  if (v.status === "withdrawn") return "Withdrawn by author";
  if (v.status === "declined") return "Declined by peers";
  const { score, dissent } = voteSummary(v.votes);
  const repro = (v.reproducers || []).length;
  if (repro >= 2 && score < 2) {
    return "Published: Reproduced badge (score < 2)";
  }
  if (repro >= 2) return "Published: Independently reproduced";
  if (score >= 2) return "Published: Human reviewed";
  if (v.assessment === "auto" && dissent > 0) {
    return "Published: AI reviewed (despite human dissent)";
  }
  if (v.assessment === "auto") return "Published: AI reviewed";
  return "Published: Open - Unverified";
}

export function group(v) {
  if (v.status === "none") return "Start";
  if (v.status === "withdrawn" || v.status === "declined") return "Removed";
  const { score, dissent } = voteSummary(v.votes);
  const repro = (v.reproducers || []).length;
  if ((repro >= 2 && score < 2) || (v.assessment === "auto" && dissent > 0)) {
    return "Broken";
  }
  if (score >= 2) return "Approved";
  if (v.assessment === "auto") return "AiReviewed";
  return "Open";
}

export const colors = {
  Start: "tan",
  Open: "blue",
  AiReviewed: "purple",
  Approved: "teal",
  Removed: "orange",
  Broken: "pink",
};

export function step(action, from, to) {
  if (action === "SubmitPlain") return "author submits (no AI)";
  if (action === "SubmitForAiReview") return "author submits for AI review";
  if (action === "WorkerClaim") return "AI worker claims lease";
  if (action === "LeaseExpires") return "AI worker lease expires";
  if (action === "WorkerFinishUnanimous") {
    return to.assessment === "auto"
      ? "AI approves unanimously"
      : "AI held for human review [votes exist]";
  }
  if (action === "WorkerFinishNeedsHuman") return "AI defers to human review";
  if (action === "AuthorWithdraw") return "author withdraws [0 votes]";
  if (action === "ReviewerVote") {
    const prev = voteSummary(from.votes);
    const next = voteSummary(to.votes);
    const prevRepro = (from.reproducers || []).length;
    const nextRepro = (to.reproducers || []).length;
    if (next.score < prev.score) return "reviewer dissents (-1)";
    if (nextRepro > prevRepro) return "reviewer supports + reproduces (+1)";
    return "reviewer supports (+1)";
  }
  if (action === "Done") return null;
  return action;
}
