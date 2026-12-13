import cases from "../../data/cases.json";
import { calculate, methods } from "./proof";
export const items = cases.map((c) => ({
  ...c,
  category: methods[c.proof.method as keyof typeof methods][0],
  run: calculate(c.proof),
}));
export const findCase = (id: string) =>
  items.find((c) => c.id === id || c.legacy === id);
export const byDoi = (doi: string) =>
  items.filter(
    (c) =>
      c.doi.toLowerCase() ===
      doi
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\/doi.org\//, ""),
  );
export function reviewQueue(reviews: { finding: string }[]) {
  const counts = new Map<string, number>();
  for (const { finding } of reviews)
    counts.set(finding, 1 + (counts.get(finding) || 0));
  return items
    .map(({ id, doi, question, location, source, credit, title, journal }) => ({
      id,
      doi,
      title,
      journal,
      question,
      location,
      source,
      credit,
      publishedReviews: counts.get(id) || 0,
      url: "https://pubbug.org/pcve/" + id,
    }))
    .sort(
      (a, b) =>
        a.publishedReviews - b.publishedReviews || b.id.localeCompare(a.id),
    );
}
