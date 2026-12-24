import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { require } from "./load-engine.mjs";

const { verifyExtract, replay } = require("../src/lib/domain/spectra.ts");
const bytes = gunzipSync(readFileSync("public/spectra.csv.gz"));

test("the browser reproduces the workbook replay and one-draw control", async()=>{
  const {total, misses, shifted, sample} = await verifyExtract(bytes);
  assert.equal(total,59744);
  assert.equal(total - misses.length,59733);
  assert.equal(shifted,0);
  assert.deepEqual(sample.map(r=>r.day),[0,3,6,9]);
  assert.ok(Math.abs(sample[1].reading - sample[1].first + 0.2) < 1e-10);
  assert.ok(Math.abs(sample[1].expected - 0.24835707650561634) < 1e-14);
  assert.equal(misses.filter(r=>r.col==="D" && [2,7470].includes(r.row)).length,8);
  assert.deepEqual(misses.filter(r=>r.row!==2 && r.row!==7470).map(r=>r.day),[3,3,3]);
  assert.equal(misses.filter(r=>Math.abs(r.reading-r.first-r.expected)<1.4e-8).length,2);
});

test("incomplete or altered data cannot produce a successful replay",async()=>{
  const csv = bytes.toString();
  assert.throws(()=>replay(csv.slice(0,1000)));
  assert.throws(()=>replay(csv.replace("0,2,","0,3,")));
  const changed = Uint8Array.from(bytes);
  changed[100] ^= 1;
  await assert.rejects(verifyExtract(changed),/Unexpected extract/);
});
