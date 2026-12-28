import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

const catalog = JSON.parse(readFileSync(new URL("../data/article-comparisons.json", import.meta.url), "utf8"));

test("piano editions match the published revision and retain the original", () => {
  for (const [id, revisions] of Object.entries(catalog)) {
    for (const [revision, clip] of Object.entries(revisions)) {
      if (!clip.piano) continue;
      const base = `../public/proof/${id}/${revision}/comparison`;
      const movie = readFileSync(new URL(base + "-piano.mp4", import.meta.url));
      const original = readFileSync(new URL(base + ".mp4", import.meta.url));
      assert.equal(original.length, clip.bytes);
      assert.equal(movie.length, clip.piano.bytes);
      assert.equal(createHash("sha256").update(movie).digest("hex"), clip.piano.sha256);
      assert.ok(movie.includes(Buffer.from(clip.piano.title)));
    }
  }
});
