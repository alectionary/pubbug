import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const entries = JSON.parse(
  readFileSync(new URL("../data/cases.json", import.meta.url)),
);
const base = process.env.PUBBUG_API_URL || "https://pubbug.org";
const ids = [
  ...entries.map(({ id }) => id),
  "PB-021",
  "great-ai-audit",
  "challenge",
  "supplements",
  "lab",
  "tool-grim-test",
  "tool-p-value-checker",
  "tool-source-data-checker",
  "page-audit",
  "page-cases",
  "page-studio",
];
const pending = ids.values();
async function checkCards() {
  for (const id of pending) {
    try {
      const res = await fetch(base + "/api/og/" + id, {
        signal: AbortSignal.timeout(15000),
      });
      assert.equal(res.status, 200, id + " card HTTP " + res.status);
      const png = Buffer.from(await res.arrayBuffer());
      assert.equal(
        png.subarray(0, 8).toString("hex"),
        "89504e470d0a1a0a",
        id + " PNG",
      );
      assert.equal(png.readUInt32BE(16), 1200, id + " width");
      assert.equal(png.readUInt32BE(20), 630, id + " height");
      console.log(id, "1200 × 630 PNG");
    } catch (error) {
      console.error(id, error.message);
      process.exitCode = 1;
    }
  }
}

await Promise.all(Array.from({ length: 4 }, checkCards));
