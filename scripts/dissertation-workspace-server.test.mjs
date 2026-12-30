import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { initProject } = require("@/lib/dissertation-workspace/manifest");
const { createWorkbenchHandler } = require("@/lib/dissertation-workspace/server");

async function withTempDir(prefix, fn) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function invokeHandler(handler, { method = "GET", url = "/", headers = {}, body = null }) {
  const rawBody =
    body === null || body === undefined
      ? Buffer.alloc(0)
      : Buffer.isBuffer(body)
        ? body
        : Buffer.from(typeof body === "string" ? body : JSON.stringify(body), "utf8");
  const req = Readable.from(rawBody.length > 0 ? [rawBody] : []);
  req.method = method;
  req.url = url;
  req.headers = { host: "127.0.0.1:4321", ...headers };

  let statusCode = 200;
  const resHeaders = {};
  const chunks = [];
  const res = {
    setHeader(k, v) {
      resHeaders[String(k).toLowerCase()] = v;
    },
    writeHead(code, hdrs = {}) {
      statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) {
        resHeaders[String(k).toLowerCase()] = v;
      }
    },
    end(data) {
      if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
    },
  };

  await handler(req, res);
  const buf = Buffer.concat(chunks);
  const text = buf.toString("utf8");
  return {
    status: statusCode,
    headers: resHeaders,
    text,
    json() {
      return JSON.parse(text);
    },
  };
}

test("Local dissertation UI server enforces 127.0.0.1 + CSRF token and serves workspace APIs", async () => {
  await withTempDir("pubbug-dw-srv-", async (dir) => {
    writeFileSync(
      join(dir, "thesis.md"),
      [
        "# Chapter 1: Results",
        "Table 1.1: Outcomes",
        "Primary result t(38) = 4.20, p = 0.45.",
        "Cited work: 10.1126/science.abc1234",
      ].join("\n"),
      "utf8",
    );
    await initProject(dir, { mode: "author_draft" });

    const csrfToken = "test-csrf-token-123456";
    const handler = createWorkbenchHandler(dir, {
      workspaceDir: join(dir, ".hub"),
      examplesDir: null,
      csrfToken,
    });

    const htmlRes = await invokeHandler(handler, { url: "/" });
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.text, new RegExp(`<meta name="pubbug-csrf" content="${csrfToken}"`));

    // Mutating route without CSRF token must be rejected (403)
    const noToken = await invokeHandler(handler, {
      method: "POST",
      url: "/api/check",
      headers: { "content-type": "application/json" },
      body: {},
    });
    assert.equal(noToken.status, 403);

    // Non-loopback Host header must be rejected (403)
    const badHost = await invokeHandler(handler, {
      url: "/api/state",
      headers: { host: "evil.example.com:4321" },
    });
    assert.equal(badHost.status, 403);

    // Cross-site request must be rejected (403)
    const crossSite = await invokeHandler(handler, {
      url: "/api/state",
      headers: { "sec-fetch-site": "cross-site" },
    });
    assert.equal(crossSite.status, 403);

    // Authorized POST /api/check succeeds
    const checkRes = await invokeHandler(handler, {
      method: "POST",
      url: "/api/check",
      headers: { "content-type": "application/json", "x-pubbug": csrfToken },
      body: { useCache: false },
    });
    assert.equal(checkRes.status, 200);
    assert.ok(checkRes.json().rollup.totalFlags >= 1);

    // Authorized POST /api/pubbug/screen-references returns citation-ID-only /screen URL
    const screenRes = await invokeHandler(handler, {
      method: "POST",
      url: "/api/pubbug/screen-references",
      headers: { "content-type": "application/json", "x-pubbug": csrfToken },
      body: {},
    });
    assert.equal(screenRes.status, 200);
    const screenData = screenRes.json();
    assert.equal(screenData.ok, true);
    assert.ok(screenData.url.startsWith("https://pubbug.org/screen?ids="));

    // Path traversal on /api/preview is blocked (403)
    const trav = await invokeHandler(handler, { url: "/api/preview?path=../../etc/passwd" });
    assert.equal(trav.status, 403);

    // Export CODECHECK YAML succeeds
    const expRes = await invokeHandler(handler, { url: "/api/export?format=codecheck-yml" });
    assert.equal(expRes.status, 200);
    assert.equal(expRes.json().filename, "codecheck.yml");
  });
});
