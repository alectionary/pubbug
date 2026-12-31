import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import test from "node:test";
import { promisify } from "node:util";

test("card checks limit parallel renders and finish every ID after failures", async (t) => {
  const cases = JSON.parse(readFileSync(new URL("../data/cases.json", import.meta.url)));
  const seen = [];
  let active = 0;
  let peak = 0;
  const server = createServer((request, response) => {
    const id = request.url.split("/").at(-1);
    seen.push(id);
    peak = Math.max(peak, ++active);
    const png = Buffer.alloc(24);
    png.write("89504e470d0a1a0a", "hex");
    png.writeUInt32BE(id === "lab" ? 600 : 1200, 16);
    png.writeUInt32BE(630, 20);
    setTimeout(() => {
      active--;
      response.writeHead(id === "challenge" ? 503 : 200).end(png);
    }, 20);
  });
  server.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  await assert.rejects(
    promisify(execFile)(process.execPath, ["scripts/check-cards.mjs"], {
      env: { ...process.env, PUBBUG_API_URL: base },
    }),
    (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /challenge card HTTP 503/);
      assert.match(error.stderr, /lab width/);
      return true;
    },
  );
  assert.ok(peak <= 4);
  assert.deepEqual(seen.toSorted(), [
    ...cases.map(({ id }) => id), "PB-021", "challenge", "great-ai-audit", "supplements", "lab",
    "tool-grim-test", "tool-p-value-checker", "tool-source-data-checker",
    "page-audit", "page-cases", "page-studio",
  ].toSorted());
});
