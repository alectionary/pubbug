import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const checkRoute = require("../src/app/api/check/route.ts");
const preflightRoute = require("../src/app/api/preflight/route.ts");
const auditRoute = require("../src/app/api/audit/route.ts");
const codeAuditRoute = require("../src/app/api/code-audit/route.ts");
const mcpRoute = require("../src/app/api/mcp/route.ts");
const lookupRoute = require("../src/app/api/lookup/route.ts");
const accountRoute = require("../src/app/api/account/route.ts");
const driveRoute = require("../src/app/api/drive/route.ts");
const datasetRoute = require("../src/app/api/dataset/route.ts");
const versionRoute = require("../src/app/api/version/route.ts");
const badgeRoute = require("../src/app/api/badge/route.ts");
const casesRoute = require("../src/app/api/cases/route.ts");
const caseDetailRoute = require("../src/app/api/cases/[id]/route.ts");
const ledgerLib = require("../src/lib/ledger.ts");

function jsonReq(url, body, headers = {}) {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("/api/check validates proofs, drafts, and rejects malformed JSON with 400", async () => {
  const okRes = await checkRoute.POST(
    jsonReq("https://pubbug.org/api/check", {
      method: "frequency",
      inputs: [52],
      reported: "99.7",
      operator: "=",
    }),
  );
  assert.equal(okRes.status, 200);
  assert.equal((await okRes.json()).mismatch, true);

  for (const bad of ["{not-json", "null", "[]", JSON.stringify({ method: "constructor", inputs: [1], reported: "1", operator: "=" })]) {
    const res = await checkRoute.POST(jsonReq("https://pubbug.org/api/check", bad));
    assert.equal(res.status, 400, `expected 400 for ${bad}`);
  }
});

test("/api/preflight returns 400 on malformed JSON or invalid proof lens and 200 on valid check", async () => {
  const badJson = await preflightRoute.POST(
    jsonReq("https://pubbug.org/api/preflight", "{bad"),
  );
  assert.equal(badJson.status, 400);

  const wrongLens = await preflightRoute.POST(
    jsonReq("https://pubbug.org/api/preflight", {
      lens: "Spectra / Vector",
      location: "Fig. 2",
      summary: "Duplicated spectrum curves with constant offset.",
      proof: {
        method: "difference",
        inputs: [10, 5],
        reported: "5",
        operator: "=",
        claim: "arithmetic_mismatch",
      },
    }),
  );
  assert.equal(wrongLens.status, 400);

  const goodRes = await preflightRoute.POST(
    jsonReq("https://pubbug.org/api/preflight", {
      lens: "Math / Tables",
      location: "Table 1",
      summary: "Reported 99.7% of 52 patients cannot arise from an integer count.",
      competingExplanationsTested: ["Checked unweighted integer counts"],
      proof: {
        method: "frequency",
        inputs: [52],
        reported: "99.7",
        operator: "=",
        claim: "arithmetic_mismatch",
      },
    }),
  );
  assert.equal(goodRes.status, 200);
  const payload = await goodRes.json();
  assert.equal(payload.status, "PASS");
});

test("/api/audit handles raw text audit and rejects malformed JSON with 400", async () => {
  const badJson = await auditRoute.POST(jsonReq("https://pubbug.org/api/audit", "{broken"));
  assert.equal(badJson.status, 400);

  const shortInput = await auditRoute.POST(jsonReq("https://pubbug.org/api/audit", { input: "ab" }));
  assert.equal(shortInput.status, 400);

  const okRes = await auditRoute.POST(
    jsonReq("https://pubbug.org/api/audit", {
      input: "Results showed 99.7% of 52 patients and t(28) = 1.20, p = .004.",
    }),
  );
  assert.equal(okRes.status, 200);
  const report = await okRes.json();
  assert.equal(report.numberChecks.length, 1);
  assert.equal(report.statChecks.length, 1);
});

test("/api/code-audit detects ML leakage and rejects malformed JSON with 400", async () => {
  const badJson = await codeAuditRoute.POST(
    jsonReq("https://pubbug.org/api/code-audit", "{broken"),
  );
  assert.equal(badJson.status, 400);

  const empty = await codeAuditRoute.POST(jsonReq("https://pubbug.org/api/code-audit", {}));
  assert.equal(empty.status, 400);

  const leaky = await codeAuditRoute.POST(
    jsonReq("https://pubbug.org/api/code-audit", {
      filename: "train.py",
      code: "X_s = StandardScaler().fit_transform(X)\nX_tr, X_te = train_test_split(X_s)\n",
    }),
  );
  assert.equal(leaky.status, 200);
  const report = await leaky.json();
  assert.equal(report.findings.length, 1);
  assert.equal(report.findings[0].rule, "presplit_scaling");
});

test("/api/mcp handles JSON-RPC lifecycle, tools, notifications, and malformed inputs", async () => {
  const opt = await mcpRoute.OPTIONS();
  assert.equal(opt.status, 204);

  const info = await mcpRoute.GET(new NextRequest("https://pubbug.org/api/mcp"));
  assert.equal(info.status, 200);
  assert.ok((await info.json()).tools.length >= 10);

  const init = await mcpRoute.POST(
    jsonReq("https://pubbug.org/api/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18" },
    }),
  );
  assert.equal(init.status, 200);
  assert.equal((await init.json()).result.protocolVersion, "2025-06-18");

  const notif = await mcpRoute.POST(
    jsonReq("https://pubbug.org/api/mcp", {
      jsonrpc: "2.0",
      method: "notifications/initialized",
    }),
  );
  assert.equal(notif.status, 202);

  const callProof = await mcpRoute.POST(
    jsonReq("https://pubbug.org/api/mcp", {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "check_proof",
        arguments: {
          proof: { method: "product", inputs: [7000, 60], reported: "42000", operator: "=" },
        },
      },
    }),
  );
  assert.equal(callProof.status, 200);
  const callData = await callProof.json();
  assert.equal(JSON.parse(callData.result.content[0].text).mismatch, true);

  const badJson = await mcpRoute.POST(jsonReq("https://pubbug.org/api/mcp", "{broken"));
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).error.code, -32700);

  const nullBody = await mcpRoute.POST(jsonReq("https://pubbug.org/api/mcp", "null"));
  assert.equal(nullBody.status, 400);
  assert.equal((await nullBody.json()).error.code, -32600);

  const unknownMethod = await mcpRoute.POST(
    jsonReq("https://pubbug.org/api/mcp", { jsonrpc: "2.0", id: 3, method: "nope" }),
  );
  assert.equal(unknownMethod.status, 400);
  assert.equal((await unknownMethod.json()).error.code, -32601);
});

test("/api/lookup resolves curated DOIs and rejects invalid POST bodies", async () => {
  const emptyGet = await lookupRoute.GET(new NextRequest("https://pubbug.org/api/lookup"));
  assert.equal(emptyGet.status, 400);

  const knownGet = await lookupRoute.GET(
    new NextRequest("https://pubbug.org/api/lookup?doi=10.1055/a-2870-7457&retracted=0"),
  );
  assert.equal(knownGet.status, 200);
  const known = await knownGet.json();
  assert.equal(known.count, 1);
  assert.ok(known.results[0].findingsCount >= 1);

  const badPost = await lookupRoute.POST(jsonReq("https://pubbug.org/api/lookup", "{broken"));
  assert.equal(badPost.status, 400);

  const nullPost = await lookupRoute.POST(jsonReq("https://pubbug.org/api/lookup", "null"));
  assert.equal(nullPost.status, 400);
});

test("/api/account enforces origin check, anonymous GET, and safe 503 when store key is absent", async () => {
  const anon = await accountRoute.GET(new NextRequest("https://pubbug.org/api/account"));
  assert.equal(anon.status, 200);
  assert.deepEqual(await anon.json(), { handle: null, entries: [], watchlist: [] });

  const crossOrigin = await accountRoute.POST(
    jsonReq(
      "https://pubbug.org/api/account",
      { op: "logout" },
      { origin: "https://evil.example", host: "pubbug.org" },
    ),
  );
  assert.equal(crossOrigin.status, 403);

  const savedKey = process.env.PUBBUG_STORE_KEY;
  delete process.env.PUBBUG_STORE_KEY;
  try {
    const missingKey = await accountRoute.POST(
      jsonReq(
        "https://pubbug.org/api/account",
        { op: "logout" },
        { origin: "https://pubbug.org", host: "pubbug.org" },
      ),
    );
    assert.equal(missingKey.status, 503);
  } finally {
    if (savedKey !== undefined) process.env.PUBBUG_STORE_KEY = savedKey;
  }
});

test("/api/drive, /api/dataset, /api/version, and /api/badge return well-formed responses", async () => {
  const badDrive = await driveRoute.GET(
    new NextRequest("https://pubbug.org/api/drive?url=https://example.com/nope"),
  );
  assert.equal(badDrive.status, 400);

  const ds = await datasetRoute.GET();
  assert.equal(ds.status, 200);
  assert.equal((await ds.json()).format, "pubbug/v1");

  const ver = await versionRoute.GET();
  assert.equal(ver.status, 200);
  assert.equal(typeof (await ver.json()).sha, "string");

  const badge = await badgeRoute.GET(
    new NextRequest("https://pubbug.org/api/badge?doi=10.1055/a-2870-7457"),
  );
  assert.equal(badge.status, 200);
  assert.match(badge.headers.get("content-type") || "", /image\/svg\+xml/);
  const svg = await badge.text();
  assert.match(svg, /<svg/);
  assert.match(svg, /finding/);
});

test("/api/cases, /api/cases/[id], and MCP get_case serve the unified bunsen.case.ledger.v1 model", async () => {
  const listRes = await casesRoute.GET(
    new NextRequest("https://pubbug.org/api/cases"),
  );
  assert.equal(listRes.status, 200);
  const list = await listRes.json();
  assert.equal(list.schema, "bunsen.case.ledger.v1");
  assert.equal(
    list.visibilityPolicy.pubbugCommunity,
    "immediate-visibility-status-promoted-by-peers",
  );
  assert.ok(list.count >= 133);

  const byCaseId = ledgerLib.findUnifiedCase("BSN-P-D61AEB14");
  assert.ok(byCaseId);
  assert.equal(byCaseId.pbId, "PB-021");

  const byPbId = await caseDetailRoute.GET(
    new NextRequest("https://pubbug.org/api/cases/PB-003"),
    { params: Promise.resolve({ id: "PB-003" }) },
  );
  assert.equal(byPbId.status, 200);
  const pb003 = await byPbId.json();
  assert.equal(pb003.canonicalUrl, "https://pubbug.org/cases/PB-003");
  assert.ok(pb003.proof);

  const byPublicSlug = await caseDetailRoute.GET(
    new NextRequest(
      "https://pubbug.org/api/cases/atanasov-2021-fuel-cell-hfr-voltage-relationship",
    ),
    {
      params: Promise.resolve({
        id: "atanasov-2021-fuel-cell-hfr-voltage-relationship",
      }),
    },
  );
  assert.equal(byPublicSlug.status, 200);
  const atanasov = await byPublicSlug.json();
  assert.equal(atanasov.caseId, "BSN-P-419CB60C");
  assert.ok(atanasov.evidenceBlocks.some((b) => b.kind === "data_workbook"));

  const mcpRes = await mcpRoute.POST(
    jsonReq("https://pubbug.org/api/mcp", {
      jsonrpc: "2.0",
      id: 99,
      method: "tools/call",
      params: { name: "get_case", arguments: { id: "BSN-P-419CB60C" } },
    }),
  );
  assert.equal(mcpRes.status, 200);
  const mcpPayload = await mcpRes.json();
  const parsed = JSON.parse(mcpPayload.result.content[0].text);
  assert.equal(parsed.case.caseId, "BSN-P-419CB60C");
});
