#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const BUNSEN_ROOT = path.resolve(
  process.argv[2] || path.join(process.env.HOME || "", "Documents/GitHub/bunsen-site"),
);
const auditsDir = path.join(BUNSEN_ROOT, "audits");
const checksPath = path.join(ROOT, "data/checks.json");
const casesPath = path.join(ROOT, "data/cases.json");

const checks = JSON.parse(fs.readFileSync(checksPath, "utf8"));
const cases = JSON.parse(fs.readFileSync(casesPath, "utf8"));

const existing = new Set([
  ...checks.map((c) => c.slug),
  ...cases
    .map((c) => c.credit || "")
    .filter((u) => u.includes("/audits/"))
    .map((u) => u.replace(/\/+$/, "").split("/").pop()),
]);

const auditFiles = fs
  .readdirSync(auditsDir)
  .filter((f) => f.endsWith(".json") && !f.startsWith("_"))
  .toSorted();

const missing = [];
for (const file of auditFiles) {
  const d = JSON.parse(fs.readFileSync(path.join(auditsDir, file), "utf8"));
  const slug = d.slug || file.replace(/\.json$/, "");
  if (existing.has(slug)) continue;
  const doc = d.auditedDocument || d.paper || {};
  const f0 = (d.findings || [])[0] || {};
  missing.push({
    slug,
    group: d.auditKind === "data-reanalysis" ? "Data" : "Figures",
    question: `Can you reproduce the reported discrepancy in ${f0.location || "the published figure"}?`,
    steps: `Inspect ${f0.location || "the primary source file"} and compare against the published values (${String(f0.published || "").slice(0, 120)}). Check for errata or alternative explanations.`,
    location: String(f0.location || "Published figure").slice(0, 80),
    doi: doc.doi || d.paper?.doi || "",
    title: doc.title || d.paper?.title || "",
    journal: doc.journal || d.paper?.journal || "",
    year: Number(doc.year || d.paper?.year || 0),
  });
}

if (!missing.length) {
  console.log(`In sync: all ${auditFiles.length} Bunsen audits exist on PubBug.`);
  process.exit(0);
}

if (process.argv.includes("--write")) {
  const merged = [...checks, ...missing];
  fs.writeFileSync(checksPath, JSON.stringify(merged, null, 2) + "\n");
  console.log(`Appended ${missing.length} audit(s) to data/checks.json (total ${merged.length}).`);
} else {
  console.log(`${missing.length} Bunsen audit(s) missing from PubBug:`);
  for (const m of missing) console.log(`  - ${m.slug} (${m.doi})`);
  console.log("Pass --write to append stub checks to data/checks.json.");
}
