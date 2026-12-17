#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const writeMode = args.includes("--write");
const positional = args.find((a) => !a.startsWith("--"));
const BUNSEN_ROOT = path.resolve(
  positional || path.join(process.env.HOME || "", "Documents/GitHub/bunsen-site"),
);
const ledgerSourcePath = path.join(BUNSEN_ROOT, "public/audits/ledger.json");
const ledgerOutPath = path.join(ROOT, "data/ledger.json");
const checksPath = path.join(ROOT, "data/checks.json");
const casesPath = path.join(ROOT, "data/cases.json");

if (!fs.existsSync(ledgerSourcePath)) {
  throw Error(`Missing canonical ledger at ${ledgerSourcePath}`);
}

const rawLedger = JSON.parse(fs.readFileSync(ledgerSourcePath, "utf8"));
if (rawLedger.schema !== "bunsen.case.ledger.v1") {
  throw Error(`Unexpected ledger schema: ${String(rawLedger.schema)}`);
}

const paperCases = (rawLedger.cases || []).filter((c) => c.type === "paper");
const compactLedger = {
  schema: rawLedger.schema,
  schemaRevision: rawLedger.schemaRevision || "1.2",
  visibilityPolicy: rawLedger.visibilityPolicy,
  calibrations: rawLedger.calibrations || [],
  summary: rawLedger.summary,
  cases: paperCases,
};

const checks = JSON.parse(fs.readFileSync(checksPath, "utf8"));
const cases = JSON.parse(fs.readFileSync(casesPath, "utf8"));

const existingSlugs = new Set([
  ...checks.map((c) => c.slug),
  ...cases
    .map((c) => c.credit || "")
    .filter((u) => u.includes("/audits/"))
    .map((u) => u.replace(/\/+$/, "").split("/").pop()),
]);

function groupFor(entry) {
  const kinds = new Set((entry.evidenceBlocks || []).map((b) => b.kind));
  if (kinds.has("data_workbook")) return "Data";
  if (kinds.has("figure_image")) return "Figures";
  if (kinds.has("executable_math")) return "Statistics";
  return "Methods";
}

const missing = [];
for (const entry of paperCases) {
  const slug = entry.slug;
  if (existingSlugs.has(slug) || existingSlugs.has(entry.publicSlug)) continue;
  const work = (entry.works || [])[0] || {};
  const packet = entry.investigationPacket || {};
  const location = String(packet.location || entry.headline || "Published result").slice(0, 120);
  const rawQuestion = String(
    packet.question || `Can you reproduce the reported finding at ${location}?`,
  ).trim();
  const question = rawQuestion.endsWith("?")
    ? rawQuestion
    : `Can you verify whether this holds: ${rawQuestion.replace(/[.!]+$/, "")}?`;
  const steps = String(
    [
      entry.summary,
      packet.whatStillStands,
      "Check the primary source, supplementary files and any publisher corrections.",
    ]
      .filter(Boolean)
      .join(" "),
  );
  missing.push({
    slug,
    group: groupFor(entry),
    question,
    steps,
    location,
    doi: entry.doi || work.doi || "",
    title: work.title || entry.headline || slug,
    journal: work.journal || "Published article",
    year: Number(work.year || 0),
  });
}

if (writeMode) {
  fs.writeFileSync(ledgerOutPath, JSON.stringify(compactLedger, null, 2) + "\n");
  if (missing.length > 0) {
    const merged = [...checks, ...missing];
    fs.writeFileSync(checksPath, JSON.stringify(merged, null, 2) + "\n");
  }
  console.log(
    `Synced ${paperCases.length} paper cases to data/ledger.json and appended ${missing.length} new check(s) to data/checks.json (total checks: ${checks.length + missing.length}).`,
  );
} else {
  console.log(
    `Ledger has ${paperCases.length} paper cases; ${missing.length} missing from data/checks.json.`,
  );
  for (const m of missing) console.log(`  - ${m.slug} (${m.doi})`);
  console.log("Pass --write to sync data/ledger.json and data/checks.json.");
}
