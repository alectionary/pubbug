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
