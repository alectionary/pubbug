import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { rowProminence } from "../../src/lib/domain/row-model.ts";

const data = JSON.parse(readFileSync(process.argv[2], "utf8"));
const { fitted } = JSON.parse(readFileSync(new URL("../../data/row-prominence.json", import.meta.url), "utf8"));
assert.equal(fitted.corpus, data.sourceSha256);
const samples = data.golden;
const x = samples.map(r => rowProminence(fitted, r.x));
const y = samples.map(r => r.expected);
assert.ok([...x, ...y].every(Number.isFinite));
const diff = x.map((a, i) => Math.abs(a - y[i]));
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const center = a => a.map(v => v - a.reduce((s, n) => s + n, 0) / a.length);
const a = center(x);
const b = center(y);
const report = {
  real_samples: new Set(samples.map(r => r.uid)).size,
  max_abs_error: Math.max(...diff),
  max_rel_l2: Math.sqrt(dot(diff, diff) / dot(y, y)),
  polarity_corr: dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b)),
  real_holdout_score: data.metrics.external.auc,
};
const context = JSON.parse(readFileSync(new URL("../../data/row-context.json", import.meta.url), "utf8"));
const flagged = Object.values(context).flatMap(rows => Object.entries(rows)
  .filter(([key]) => key.includes(":outside:"))
  .map(([, [features, hits]]) => ({ hits, probability: rowProminence(fitted, features), references: features[0] })));
const repeated = flagged.filter(row => row.hits === 3);
const missing = flagged.filter(row => row.hits === 0);
function concordance(field) {
  let wins = 0;
  for (const positive of repeated) for (const negative of missing) {
    if (positive[field] > negative[field]) wins++;
    if (positive[field] === negative[field]) wins += 0.5;
  }
  return wins / (repeated.length * missing.length);
}
const exactIntervals = {
  repeated: repeated.length,
  absent: missing.length,
  auc: concordance("probability"),
  baseline: concordance("references"),
};
console.log({ exactIntervals });
const start = performance.now();
for (let i = 0; i < 2500; i++) for (const row of samples) rowProminence(fitted, row.x);
const manifest = {
  model_id: "pubbug-row-prominence-v1",
  baseline_metric: data.metrics.external.baseline,
  candidate_metric: data.metrics.external.auc,
  real_holdout_metric: data.metrics.external.auc,
  target_runtime_latency_ms: (performance.now() - start) / (2500 * samples.length),
  target_runtime_rss_mb: process.memoryUsage().rss / 1048576,
  colab_units_spent: Number(process.argv[3]),
  dataset_composition: data.metrics.training,
  flagged_intervals: exactIntervals,
};
writeFileSync("parity.json", JSON.stringify(report));
writeFileSync("manifest.json", JSON.stringify(manifest));
console.log(report, manifest);
