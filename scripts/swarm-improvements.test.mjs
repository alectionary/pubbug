import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const casesRoute = require("../src/app/api/cases/route.ts");
const communityRoute = require("../src/app/api/community/route.ts");
const nextConfig = require("../next.config.ts").default;

const root = path.resolve(import.meta.dirname, "..");

test("client-safe leaf modules stay free of heavy server/validation imports", () => {
  const checks = [
    ["src/lib/constants.ts", [/from\s+["'].*proof/, /from\s+["']zod["']/]],
    [
      "src/lib/domain/reference-watch-client.ts",
      [/from\s+["'].*proof/, /from\s+["']zod["']/],
    ],
    [
      "src/components/CopyButton.tsx",
      [/from\s+["'].*proof/, /from\s+["'].*Submit/, /from\s+["']zod["']/],
    ],
    [
      "src/lib/domain/assessments-client.ts",
      [/from\s+["'].*ledger/, /from\s+["'].*proof/, /from\s+["']zod["']/, /\.json["']/],
    ],
    [
      "src/components/AssessmentsExplorer.tsx",
      [/from\s+["']@\/lib\/domain\/assessments["']/],
    ],
    ["src/components/Nav.tsx", [/from\s+["']@\/lib\/proof["']/]],
    ["src/components/Inbox.tsx", [/from\s+["']@\/lib\/domain\/reference-watch["']/]],
  ];
  for (const [rel, patterns] of checks) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    for (const pattern of patterns) {
      assert.equal(pattern.test(src), false, `${rel} matched forbidden import ${pattern}`);
    }
  }
});

test("next.config.ts disables poweredByHeader, sets cache headers, noindex API headers, and agent.txt rewrite", async () => {
  assert.equal(nextConfig.poweredByHeader, false);
  const rewrites = await nextConfig.rewrites();
  const agentTxt = rewrites.find((r) => r.destination === "/api/paper-record-txt/:paperId");
  assert.ok(agentTxt, "missing /paper/:paperId/agent.txt rewrite");
  assert.match(agentTxt.source, /agent\\\.txt|agent\.txt/);

  const headers = await nextConfig.headers();
  const fontRule = headers.find((h) => h.source === "/fonts/:path*");
  assert.ok(fontRule, "missing /fonts/:path* cache rule");
  assert.ok(
    fontRule.headers.some((h) => h.key === "Cache-Control" && h.value.includes("immutable")),
  );
  const apiNoIndex = headers.filter((h) =>
    h.headers.some((hdr) => hdr.key === "X-Robots-Tag" && hdr.value.includes("noindex")),
  );
  assert.ok(apiNoIndex.length >= 1, "missing X-Robots-Tag noindex rules");
  assert.equal(
    apiNoIndex.some((h) => h.source === "/api/og/:path*" || h.source === "/api/badge"),
    false,
    "OG and badge endpoints must remain indexable",
  );
});

test("/api/cases supports pagination and status=unresolved filter", async () => {
  const prevLive = process.env.PUBBUG_LIVE;
  process.env.PUBBUG_LIVE = "0";
  try {
    const pagedRes = await casesRoute.GET(
      new NextRequest("https://pubbug.org/api/cases?limit=5&offset=2"),
    );
    assert.equal(pagedRes.status, 200);
    const paged = await pagedRes.json();
    assert.equal(paged.cases.length, 5);
    assert.equal(paged.limit, 5);
    assert.equal(paged.offset, 2);
    assert.ok(paged.total > 50);

    const unresolvedRes = await casesRoute.GET(
      new NextRequest("https://pubbug.org/api/cases?status=unresolved&limit=10"),
    );
    assert.equal(unresolvedRes.status, 200);
    const unresolved = await unresolvedRes.json();
    assert.ok(unresolved.cases.length > 0);
    for (const item of unresolved.cases) {
      assert.notEqual(item.status, "corrected");
      assert.notEqual(item.status, "retracted");
      assert.notEqual(item.status, "withdrawn");
      assert.notEqual(item.status, "overturned");
    }
  } finally {
    if (prevLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = prevLive;
  }
});

test("/api/community?mode=inbox returns a slimmed payload with required inbox fields", async () => {
  const prevLive = process.env.PUBBUG_LIVE;
  process.env.PUBBUG_LIVE = "0";
  try {
    const res = await communityRoute.GET(
      new NextRequest("https://pubbug.org/api/community?mode=inbox"),
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.comments));
    assert.ok(Array.isArray(data.reviews));
    assert.ok(Array.isArray(data.updates));
    assert.ok(Array.isArray(data.curatedUpdates));
    assert.equal(data.queue, undefined);
  } finally {
    if (prevLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = prevLive;
  }
});
