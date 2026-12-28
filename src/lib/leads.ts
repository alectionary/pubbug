import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readFallbackDataText } from "./data-file";
import type checksData from "../../data/checks.json";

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

const target: Lead[] = [];
let loaded = false;

function ensureLeads(): Lead[] {
  if (!loaded) {
    loaded = true;
    let raw: string;
    try {
      raw = readFileSync(join(process.cwd(), "data", "checks.json"), "utf8");
    } catch (error) {
      raw = readFallbackDataText("checks.json", error);
    }
    const checks = JSON.parse(raw) as CheckRow[];
    for (const c of checks) target.push(buildLead(c));
  }
  return target;
}

export const leads: Lead[] = new Proxy(target, {
  get(_target, prop) {
    const arr = ensureLeads();
    const val: unknown = Reflect.get(arr, prop, arr);
    return typeof val === "function" ? val.bind(arr) : val;
  },
  has(_target, prop) {
    return Reflect.has(ensureLeads(), prop);
  },
  ownKeys() {
    return Reflect.ownKeys(ensureLeads());
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(ensureLeads(), prop);
  },
});
