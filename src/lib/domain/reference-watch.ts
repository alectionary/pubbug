import { normalizeIdentifier } from "../proof";
import {
  readWatch,
  watchKey,
  type ReferenceWatch,
  type ReferenceWatchReport,
  type ReferenceWatchRow,
} from "./reference-watch-client";

export {
  readWatch,
  watchKey,
  type ReferenceWatch,
  type ReferenceWatchReport,
  type ReferenceWatchRow,
};

type Result = {
  query: string;
  retracted: boolean;
  retractionChecked: boolean;
  communityChecked: boolean;
  commentsCount: number;
  authorResponsesCount: number;
  findings: {
    id: string;
    status: string;
    revision: string | null;
    corrected: boolean;
    challenged: boolean;
    update?: string | undefined;
  }[];
};

export function snapshot(results: Result[], date: string): ReferenceWatch {
  return {
    date,
    rows: results.map((r) => ({
      query: r.query,
      retracted: r.retracted ? true : r.retractionChecked ? false : null,
      comments: r.communityChecked ? r.commentsCount : null,
      replies: r.communityChecked ? (r.authorResponsesCount ?? 0) : null,
      reports: r.findings.map((f) => ({
        id: f.id,
        state: JSON.stringify([f.status, f.revision, f.corrected, f.challenged, f.update]),
      })),
    })),
  };
}

export function compareWatch(saved: ReferenceWatch, results: Result[]) {
  const previous = new Map(saved.rows.map((r) => [r.query.toLowerCase(), r]));
  const next = snapshot(results, saved.date);
  if (
    next.rows.length !== previous.size ||
    next.rows.some((r) => !previous.has(r.query.toLowerCase()))
  ) {
    return null;
  }
  const changes = new Map<string, string[]>();
  let incomplete = false;
  for (const r of next.rows) {
    const old = previous.get(r.query.toLowerCase());
    if (!old) return null;
    const notes: string[] = [];
    if (r.retracted === null || r.comments === null) incomplete = true;
    if (r.retracted && !old.retracted) notes.push("Retraction now flagged");
    if (r.retracted === false && old.retracted) {
      notes.push("Retraction status changed. Verify with the journal.");
    }
    if (r.comments !== null && old.comments !== null) {
      if (r.replies !== old.replies) notes.push("Author response count changed");
      else if (r.comments !== old.comments) notes.push("Discussion changed");
    }
    const before = new Map(old.reports.map((f) => [f.id, f.state]));
    if (r.reports.some((f) => !before.has(f.id))) {
      notes.push("New finding on this list");
    }
    if (
      r.comments !== null &&
      old.comments !== null &&
      r.reports.some((f) => before.has(f.id) && before.get(f.id) !== f.state)
    ) {
      notes.push("Finding updated");
    }
    if (
      r.comments !== null &&
      old.comments !== null &&
      r.retracted !== null &&
      old.reports.some((f) => !r.reports.some((now) => now.id === f.id))
    ) {
      notes.push("A previous finding was not returned");
    }
    if (notes.length) changes.set(r.query, notes);
  }
  return { changes, incomplete };
}

export function monitorIds(raw: string[]) {
  return [
    ...new Set(
      raw
        .map((id) => normalizeIdentifier(id).toLowerCase())
        .filter(
          (id) =>
            id.length <= 200 &&
            /^(10\.\d{4,9}\/[-._;()/:a-z0-9]+|pmid:\d{5,9})$/i.test(id),
        ),
    ),
  ];
}
