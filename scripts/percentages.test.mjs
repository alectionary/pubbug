import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const frame = JSON.parse(readFileSync(new URL("../public/reports/percentages/results.json",import.meta.url),"utf8"));
const hash = value => createHash("sha256").update(value).digest("hex");

test("percentage report preserves the first hundred ranked DOIs and exact rounding boundaries", () => {
  assert.equal(frame.scanned,17524);
  assert.equal(new Set(frame.eligible).size,203);
  const order = frame.eligible.toSorted((a,b) => hash(a).localeCompare(hash(b),"en"));
  assert.deepEqual(frame.sample.map(row=>row.doi),order.slice(0,100));
  const totals = {};
  for (const row of frame.sample) {
    const scale = 10n ** BigInt(row.reported.split(".")[1]?.length ?? 0);
    const printed = BigInt(row.reported.replace(".",""));
    const scaled = 100n * scale * BigInt(row.count);
    const total = BigInt(row.total);
    const delta = 2n * (scaled - printed * total);
    const label = row.status === "context" ? "context" :
      delta >= -total && delta <= total ? "compatible" : "outside";
    assert.equal(row.status,label,row.doi);
    assert.equal(row.truncated,label === "outside" && scaled / total === printed);
    const group = row.truncated ? "truncated" : label;
    totals[group] = (totals[group] ?? 0)+1;
  }
  assert.deepEqual(totals,{compatible:93,truncated:3,context:3,outside:1});
});
