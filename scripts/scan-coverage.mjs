import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import assert from "node:assert/strict";

const root = process.argv[2];
assert.ok(root, "Pass the Bunsen data directory");
const batches = [
  ["hyper-scan-20261216", ["gpu-img-2500","gpu-s3-flag-10k","gpu-s3-flag-2023","oa-flagship-w1","v42-s3-flag-1822"]],
  ["hyper-scan-wave2", ["w2-gpu-img-prestige","w2-gpu-img-prestige-v2","w2-xlsx-prestige"]],
];
const runs = batches.flatMap(([batch,names]) => names.map(name => {
  const bytes = readFileSync(join(root,batch,name,"summary.json"));
  const d = JSON.parse(bytes);
  const figures = d.figs_scanned !== undefined;
  const papers = d.papers_scanned;
  const checked = figures ? d.figs_scanned : d.files_scanned;
  const flags = figures ? d.flagged_raw : d.raw_hits;
  for (const n of [papers,checked,flags]) assert.ok(Number.isSafeInteger(n) && n >= 0);
  assert.ok(papers && checked);
  return {name,kind:figures ? "Figures" : "Files",papers,checked,flags,sha256:createHash("sha256").update(bytes).digest("hex")};
}));
assert.equal(new Set(runs.map(run=>run.sha256)).size,runs.length);
writeFileSync("public/scan-coverage.json", JSON.stringify(runs,null,2)+"\n");
