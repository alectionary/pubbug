import { readFileSync, writeFileSync } from "node:fs";
import { rowProminence } from "../../src/lib/domain/row-model.ts";

const data = JSON.parse(readFileSync(process.argv[2], "utf8"));
const samples = data.golden;
const x = samples.map(r => rowProminence(data.model, r.x));
const y = samples.map(r => r.expected);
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
const start = performance.now();
for (let i = 0; i < 2500; i++) for (const row of samples) rowProminence(data.model, row.x);
const manifest = {
  model_id: "pubbug-row-prominence-v1",
  baseline_metric: data.metrics.external.baseline,
  candidate_metric: data.metrics.external.auc,
  real_holdout_metric: data.metrics.external.auc,
  target_runtime_latency_ms: (performance.now() - start) / (2500 * samples.length),
  target_runtime_rss_mb: process.memoryUsage().rss / 1048576,
  colab_units_spent: Number(process.argv[3]),
  dataset_composition: data.metrics.training,
};
writeFileSync("parity.json", JSON.stringify(report));
writeFileSync("manifest.json", JSON.stringify(manifest));
console.log(report, manifest);
