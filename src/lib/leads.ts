import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readFallbackDataText } from "./data-file";
import type checksData from "../../data/checks.json";
import { getProcessLazyArray } from "./process-cache";

type CheckRow = (typeof checksData)[number];
type Lead = CheckRow & { url: string; source: string; credit: string };

function buildLead(c: CheckRow): Lead {
  return {
    ...c,
    url: "https://pubbug.org/checks/" + c.slug,
    source: "https://doi.org/" + c.doi,
    credit: "https://bunsen.science/audits/" + c.slug + "/",
  };
}

const { proxy: leads } = getProcessLazyArray<Lead>("leads:rows", () => {
  let raw: string;
  try {
    raw = readFileSync(join(process.cwd(), "data", "checks.json"), "utf8");
  } catch (error) {
    raw = readFallbackDataText("checks.json", error);
  }
  const checks = JSON.parse(raw) as CheckRow[];
  return checks.map(buildLead);
});

export { leads };
