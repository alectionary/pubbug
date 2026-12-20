import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { require } from "./load-engine.mjs";
const { runDeterministicAudit } = require("@/lib/forensics/audit");
const { STATIC_CASES } = require("@/lib/ledger");
const { matchPaperCases } = require("@/lib/domain/paper-id");
const sample = new Map(JSON.parse(readFileSync("public/reports/percentages/results.json", "utf8")).sample.map(row => [row.doi, row]));
const records = JSON.parse(gunzipSync(readFileSync(process.argv[2])));
const seen = new Set();
const digest = value => createHash("sha256").update(value).digest("hex");
const output = [];

for (const paper of records.toSorted((a, b) => Number(b.source === "sample") - Number(a.source === "sample"))) {
  const { doi, pmid, pmcid, title, journal, year, source, tables, date, abstract, alert } = paper;
  const ids = [doi, pmid, pmcid].filter(Boolean);
  if (!ids.length || !title || ids.some(id => seen.has(id))) continue;
  if (matchPaperCases(STATIC_CASES, doi || pmcid, paper).length) continue;
  const entry = sample.get(doi);
  let matches = [];
  if (source === "sample") {
    if (entry?.pmid !== pmid || digest(abstract) !== entry.digest) throw Error("Source changed " + doi);
    if (entry.status !== "compatible") continue;
    const value = Number((100 * entry.count / entry.total).toFixed(4));
    matches = [{ label: "Percentage", quote: entry.excerpt, reason: value + "% from the counts" }];
  } else {
    if (entry || alert) continue;
    if (abstract) {
      const report = await runDeterministicAudit(abstract);
      if (report.paper.source !== "raw" || report.totalFlags || report.contextGuardrails.length ||
          report.coverage.detectorErrors.length || report.calculationReview.inconclusive) continue;
      matches = report.calculationReview.matches.map(({ label, quote, reason }) => ({ label, quote, reason }));
    }
  }
  for (const id of ids) seen.add(id);
  output.push({ doi, pmid, pmcid, title, journal, year, source, tables, date, matches,
    ...(alert ? { notice: true } : {}), ...(matches.length ? { digest: digest(abstract) } : {}) });
}

output.sort((a, b) => b.matches.length - a.matches.length || b.tables - a.tables || a.title.localeCompare(b.title, "en"));
for (const row of output) console.log(JSON.stringify(row));
