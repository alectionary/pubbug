import pins from "../../data/review-pins.json";
import type { CommunitySnapshot, UnifiedCase } from "./ledger";

type ResponseEntry = CommunitySnapshot["reviews"][number] | CommunitySnapshot["comments"][number];

export function appliesTo(c: Pick<UnifiedCase,"caseId"|"doi"|"slug"|"claimRevisionHash"|"pbId">, entry: ResponseEntry) {
  const target = entry.comment ?? (entry as CommunitySnapshot["reviews"][number]);
  if (entry.comment && entry.comment.doi.toLowerCase() !== c.doi.toLowerCase()) return false;
  if (entry.finding && ![c.caseId, c.pbId, c.slug].includes(entry.finding)) return false;
  if (target.caseId || target.claimRevisionHash)
    return target.caseId === c.caseId && target.claimRevisionHash === c.claimRevisionHash;
  if (!c.claimRevisionHash) return Boolean(entry.finding);
  const pin = pins[String(entry.number) as keyof typeof pins];
  return Boolean(pin) && pin[0] === entry.created && pin[1] === c.caseId && pin[2] === c.claimRevisionHash;
}

export function caseDiscussion(c: UnifiedCase, comments: CommunitySnapshot["comments"]) {
  const thread = new Set<number>();
  if (c.origin === "community") thread.add(Number(c.slug.slice(2)));
  return comments.toSorted((a, b) => a.number - b.number).filter(entry => {
    const { comment } = entry;
    if (comment.doi.toLowerCase() !== c.doi.toLowerCase()) return false;
    const follows = comment.replyTo && thread.has(comment.replyTo) &&
      !comment.caseId && !comment.claimRevisionHash && !comment.outcome;
    if (!follows && !appliesTo(c, entry)) return false;
    thread.add(entry.number);
    return true;
  });
}
