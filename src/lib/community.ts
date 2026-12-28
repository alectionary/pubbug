import { contributors, type Entry } from "./community-meta";
import { validate } from "./proof";

export * from "./community-meta";

export function publicData(entries: Entry[]) {
  const queue = entries.flatMap((e) =>
    e.draft ? [{ ...e, draft: e.draft, run: validate(e.draft) }] : [],
  );
  const reviews = entries.flatMap((e) =>
    e.finding ? [{ ...e, finding: e.finding }] : [],
  );
  const comments = entries.flatMap((e) =>
    e.comment ? [{ ...e, comment: e.comment }] : [],
  );
  const people = contributors(
    entries.filter((e) => e.handle && e.reviewLabel !== "AI reviewed").map((e) => ({
      issue: e.number,
      handle: e.handle,
      id: e.finding || (e.comment ? "D-" + e.number : "C-" + e.number),
      doi: e.comment?.doi || e.draft?.doi,
      role: e.draft
        ? "report"
        : e.comment
          ? e.comment.outcome === "Verify"
            ? "verify"
            : e.comment.outcome === "Challenge"
              ? "correct"
              : "comment"
          : e.action === "Verify"
            ? "verify"
            : "correct",
    })),
  );
  return { queue, reviews, comments, people };
}
