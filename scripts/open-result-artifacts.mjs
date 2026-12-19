import { readFileSync, writeFileSync } from "node:fs"
import { schema, reviewSchema, check, fingerprint } from "../public/standard/0.1/check.mjs"
import { project } from "../public/standard/0.1/mira.mjs"

const base = new URL("../public/standard/0.1/", import.meta.url)
export async function artifacts() {
  const bytes = readFileSync(new URL("example.json", base))
  const record = JSON.parse(bytes)
  check(record)
  const sha256 = await fingerprint(bytes)
  const review = {
    format: "open-result-review/0.1", record: record.record, sha256, claim: "weighting",
    contributor: { name: "PubBug", role: "Illustrative self-review" },
    kind: "reanalysis", outcome: "supports",
    method: "Give all the weight to the highest estimate, then compare with the original difference.",
    evidence: "The most favorable weighting gives 0.37 points, below 0.82.",
    limits: "This uses the example’s transcriptions. It supplies no independent data or source check.",
    lineage: record.sources.map(s => s.lineage),
  }
  const simulation = structuredClone(record)
  simulation.revision = 2
  simulation.previous = sha256
  simulation.change = "Simulation only. A hypothetical edit of the transcribed Lynott figure from 0.37 to 0.90 tests the response of the checker. The published paper has not changed."
  simulation.sources[1].series.entries.find(entry => entry.label === "Lynott").value = 0.90
  const derivative = structuredClone(record)
  derivative.record = "https://example.org/teaching/ratings"
  derivative.question = "Does any printed retest estimate reach half the original estimate?"
  derivative.scope = "Unpublished teaching example using the same two sets of printed ratings as the Open Result example."
  derivative.contributors = [{ name: "PubBug example", role: "AI-generated exercise in declaring a dependency. No new observations." }]
  derivative.sources[1].upstream = { record: record.record, claim: "largest", sha256 }
  Object.assign(derivative.claims[2], {
    id: "half",
    statement: "None of the 17 lab estimates reaches half of the 1988 estimate.",
    method: "Half of 0.82 is 0.41. Compare the maximum published retest estimate, 0.37, with that benchmark.",
    assumptions: ["The displayed estimates are comparable on the same rating scale."],
    wouldChange: "A maximum of 0.41 or greater, or a smaller original estimate whose half is no greater than the maximum, changes the answer.",
    uncertainty: "The halfway point is just a teaching example. It has no standing as a threshold for replication.",
  })
  return {
    "simulation.json": simulation, "derivative.json": derivative,
    "schema.json": schema, "review.schema.json": reviewSchema, "review.json": review,
    "example.jsonld": await project(bytes),
  }
}

if (process.argv.includes("--write")) {
  for (const [file, value] of Object.entries(await artifacts())) {
    writeFileSync(new URL(file, base), JSON.stringify(value, null, 2) + "\n")
  }
}
