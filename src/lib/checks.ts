import checks from "../../data/checks.json";
import { reviewQueue } from "./registry";
import type { community } from "./store";

function buildLead(c: (typeof checks)[number]) {
  return {
    ...c,
    url: "https://pubbug.org/checks/" + c.slug,
    source: "https://doi.org/" + c.doi,
    credit: "https://bunsen.science/audits/" + c.slug + "/",
  };
}

export const leads: ReturnType<typeof buildLead>[] = [];
for (const c of checks) {
  leads.push(buildLead(c));
}

type Lead = (typeof leads)[number];
type QueueItem = ReturnType<typeof reviewQueue>[number];

export function board(data: Awaited<ReturnType<typeof community>> | null) {
  const papers: (Lead & { replies: number | null; unit: string })[] = [];
  for (const c of leads) {
    papers.push({
      ...c,
      replies: data
        ? data.comments.filter(
            (x) => x.comment.doi.toLowerCase() === c.doi.toLowerCase(),
          ).length
        : null,
      unit: "paper comment",
    });
  }
  const proofs: (QueueItem & {
    group: string;
    replies: number | null;
    unit: string;
  })[] = [];
  for (const c of reviewQueue(data?.reviews || [], data?.queue || [])) {
    proofs.push({
      ...c,
      group: c.id.startsWith("C-") ? "Community" : "Proofs",
      replies: data ? c.publishedReviews : null,
      unit: "review",
    });
  }
  return [
    ...proofs.filter((c) => c.group === "Community"),
    ...papers,
    ...proofs.filter((c) => c.group === "Proofs"),
  ].toSorted((a, b) => (a.replies ?? 0) - (b.replies ?? 0));
}
