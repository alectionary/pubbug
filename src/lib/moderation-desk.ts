import { STATIC_CASES } from "./ledger";
import type { Entry } from "./community";
import { appliesTo } from "./review-scope";

export function moderationTarget(entry: Entry) {
  if (entry.draft) return;
  const id = entry.finding || entry.comment?.caseId;
  if (!id || id.startsWith("C-")) return;
  const c = STATIC_CASES.find(row => [row.caseId, row.pbId, row.slug].includes(id));
  if (!c || !appliesTo(c, entry)) return;
  const { title, doi, source, location, excerpt, assumption, question, proof, revisionNote } = c;
  return { title, doi, source, location, excerpt, assumption, question, proof, revisionNote };
}

export function blindJob(entry: Entry) {
  const { created, agentMeta, handle, ...job } = entry;
  return { ...job, original: moderationTarget(entry) };
}
