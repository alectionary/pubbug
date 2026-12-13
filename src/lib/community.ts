import { validate, type Draft } from "./proof";
export type Credit = {
  id: string;
  handle: string;
  role: "report" | "verify" | "correct";
  issue: number;
};
export function leaderboard(rows: Credit[]) {
  const points = { report: 10, verify: 4, correct: 8 };
  const seen = new Set<string>();
  const scores = new Map<
    string,
    { handle: string; points: number; work: Credit[] }
  >();
  for (const r of [...rows].sort((a, b) => points[b.role] - points[a.role])) {
    if (
      r.role === "verify" &&
      rows.some(
        (x) =>
          x.id === r.id &&
          x.role === "report" &&
          x.handle.toLowerCase() === r.handle.toLowerCase(),
      )
    )
      continue;
    const handle = r.handle.toLowerCase(),
      key = handle + "/" + r.id;
    if (
      seen.has(key) ||
      !Object.hasOwn(points, r.role) ||
      !/^[-a-z0-9]{1,39}$/.test(handle) ||
      !Number.isSafeInteger(r.issue) ||
      r.issue < 1
    )
      continue;
    seen.add(key);
    const user = scores.get(handle) ?? {
      handle,
      points: 0,
      work: [] as Credit[],
    };
    user.points += points[r.role];
    user.work.push(r);
    scores.set(handle, user);
  }
  return [...scores.values()].sort(
    (a, b) => b.points - a.points || a.handle.localeCompare(b.handle),
  );
}
export type ReviewData = {
  finding: string;
  action: "Verify" | "Challenge";
  independentCalculation: string;
  evidence: string;
  agent: string;
};
export type Entry = {
  number: number;
  handle: string;
  created: number;
  votes?: number;
  split?: boolean;
  reasons?: string[];
  status: "pending" | "published" | "declined";
} & ({ draft: Draft; finding?: never } | (ReviewData & { draft?: never }));
export function publicData(entries: Entry[]) {
  const queue = entries.flatMap((e) =>
    e.draft ? [{ ...e, draft: e.draft, run: validate(e.draft) }] : [],
  );
  const reviews = entries.flatMap((e) =>
    e.finding ? [{ ...e, finding: e.finding }] : [],
  );
  const people = leaderboard(
    entries.map((e) => ({
      issue: e.number,
      handle: e.handle,
      id: e.finding || "C-" + e.number,
      role: e.draft ? "report" : e.action === "Verify" ? "verify" : "correct",
    })),
  );
  return { queue, reviews, people };
}
export function link(id: string) {
  return id.startsWith("C-") ? "/community#" + id : "/pcve/" + id;
}
export function source(doi: string) {
  return /^PMID:/i.test(doi)
    ? "https://pubmed.ncbi.nlm.nih.gov/" + doi.slice(5)
    : "https://doi.org/" + doi;
}

export const reasons = {
  source: "Source or assumptions unsupported",
  math: "Calculation needs correction",
  duplicate: "Duplicate contribution",
  conduct: "Personal claims, private information or spam",
};
