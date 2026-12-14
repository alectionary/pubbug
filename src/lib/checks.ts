import checks from "../../data/checks.json";
import { reviewQueue } from "./registry";
import type { community } from "./store";

export const leads = checks.map((c) => ({
  ...c,
  url: "https://pubbug.org/checks/" + c.slug,
  source: "https://doi.org/" + c.doi,
  credit: "https://bunsen.science/audits/" + c.slug + "/",
}));

export function board(data: Awaited<ReturnType<typeof community>> | null) {
  const papers = leads.map((c) => ({
    ...c,
    replies: data
      ? data.comments.filter(
          (x) => x.comment.doi.toLowerCase() === c.doi.toLowerCase(),
        ).length
      : null,
    unit: "paper comment",
  }));
  const proofs = reviewQueue(data?.reviews || [], data?.queue || []).map(
    (c) => ({
      ...c,
      group: c.id.startsWith("C-") ? "Community" : "Proofs",
      replies: data ? c.publishedReviews : null,
      unit: "review",
    }),
  );
  return [
    ...proofs.filter((c) => c.group === "Community"),
    ...papers,
    ...proofs.filter((c) => c.group === "Proofs"),
  ].sort((a, b) => (a.replies ?? 0) - (b.replies ?? 0));
}
