import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const casesRoute = require("../src/app/api/cases/route.ts");
const communityRoute = require("../src/app/api/community/route.ts");
const { buildFindingObservations } = require("../src/lib/domain/finding-observations.ts");
const { observedPapers } = require("../src/lib/paper-observations.ts");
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
  const prevUrl = process.env.PUBBUG_STORE_URL;
  const prevKey = process.env.PUBBUG_STORE_KEY;
  const server = http.createServer((_req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        version: "test-v1",
        entries: [
          {
            number: 1,
            handle: "alice",
            kind: "comment",
            status: "published",
            created: 1700000000000,
            publishedAt: 1700000000000,
            comment: {
              doi: "10.1055/a-2870-7457",
              kind: "question",
              location: "Table 1",
              excerpt: "Very long excerpt text that should not be sent to inbox",
              body: "Very long comment body that should not be sent to inbox",
            },
          },
        ],
        people: [{ handle: "alice", created: 1700000000000 }],
        votes: {},
        registrations30d: 1,
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  process.env.PUBBUG_STORE_URL = `http://127.0.0.1:${address.port}/`;
  process.env.PUBBUG_STORE_KEY = "test-inbox-key";
  try {
    const res = await communityRoute.GET(
      new NextRequest("https://pubbug.org/api/community?mode=inbox"),
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.comments));
    assert.equal(data.comments.length, 1);
    assert.equal(data.comments[0].comment.body, undefined);
    assert.ok(Array.isArray(data.reviews));
    assert.ok(Array.isArray(data.updates));
    assert.ok(Array.isArray(data.curatedUpdates));
    assert.equal(data.reviewQueue, undefined);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (prevUrl === undefined) delete process.env.PUBBUG_STORE_URL;
    else process.env.PUBBUG_STORE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.PUBBUG_STORE_KEY;
    else process.env.PUBBUG_STORE_KEY = prevKey;
  }
});

test("buildFindingObservations preserves later note text, locations, and calculations in searchText", () => {
  const obs = buildFindingObservations(observedPapers);
  const handwashing = obs.find((item) => item.doi === "10.3389/fpubh.2026.1958243");
  assert.ok(handwashing, "expected 10.3389/fpubh.2026.1958243 observation");
  assert.match(handwashing.searchText.toLowerCase(), /unemployed/);
  assert.match(handwashing.searchText.toLowerCase(), /table 5/);
  assert.match(handwashing.searchText, /163 × 74/);
});
