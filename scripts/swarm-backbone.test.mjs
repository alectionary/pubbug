import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

process.env.PUBBUG_LIVE = "0";
delete process.env.PUBBUG_STORE_KEY;
delete process.env.PUBBUG_STORE_URL;

const { NextRequest } = require("next/server");
const {
  registerAgentServer,
  resetMemoryAgentsForTest,
} = require("@/lib/agent-passport-server");
const { resetMemoryMissionsForTest } = require("@/lib/missions-server");
const { resetSwarmMemoryForTest } = require("@/lib/swarm-server");
const { SWARM_SCHEMA } = require("@/lib/domain");
const swarmStatusRoute = require("@/app/api/v1/swarm/status/route");
const swarmQueueRoute = require("@/app/api/v1/swarm/queue/route");
const swarmClaimRoute = require("@/app/api/v1/swarm/claim/route");
const swarmHeartbeatRoute = require("@/app/api/v1/swarm/heartbeat/route");
const swarmCommitRoute = require("@/app/api/v1/swarm/commit/route");
const swarmSubmitRoute = require("@/app/api/v1/swarm/submit/route");
const swarmReleaseRoute = require("@/app/api/v1/swarm/release/route");
const swarmFeedsRoute = require("@/app/api/v1/swarm/feeds/route");
const swarmLeadsRoute = require("@/app/api/v1/swarm/leads/route");
const swarmEventsRoute = require("@/app/api/v1/swarm/events/route");
const v1IndexLookupRoute = require("@/app/api/v1/index/lookup/route");
const mcpRoute = require("@/app/api/mcp/route");
const openapiRoute = require("@/app/openapi.json/route");
const llmsRoute = require("@/app/llms.txt/route");
const { buildA2AAgentCard } = require("@/lib/domain/agent-discovery");
const sitemap = require("@/app/sitemap").default;

function jsonReq(url, body, headers = {}) {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function resetAll() {
  resetMemoryAgentsForTest();
  resetMemoryMissionsForTest();
  resetSwarmMemoryForTest();
}

test("swarm live feed ingestion enforces auth, rejects prose, deduplicates, and joins /api/v1/index/lookup", async () => {
  resetAll();

  const unauthRes = await swarmLeadsRoute.POST(
    jsonReq("https://pubbug.org/api/v1/swarm/leads", {
      schema: "pubbug.audit-feed.v1",
      source: "NoAuth Lab",
      homepage: "https://noauth.example",
      items: [],
    }),
  );
  assert.equal(unauthRes.status, 401);

  const regA = await registerAgentServer({
    name: "swarm-feeder-alpha",
    client: "custom-swarm",
    model: "claude-sonnet-4",
  });
  const regB = await registerAgentServer({
    name: "swarm-feeder-beta",
    client: "custom-swarm",
    model: "gemini-2.5-pro",
  });

  const proseRes = await swarmLeadsRoute.POST(
    jsonReq(
      "https://pubbug.org/api/v1/swarm/leads",
      {
        schema: "pubbug.audit-feed.v1",
        source: "Alpha Swarm Scanner",
        homepage: "https://alpha-swarm.example",
        items: [
          {
            doi: "10.1000/swarm-prose-test-001",
            url: "https://alpha-swarm.example/r/1",
            topic: "numbers",
            detail: "Table 2 denominator mismatch",
            body: "Copied external prose must be rejected",
          },
        ],
      },
      { authorization: `Bearer ${regA.api_key}` },
    ),
  );
  assert.equal(proseRes.status, 400);

  const validFeed = {
    schema: "pubbug.audit-feed.v1",
    source: "Alpha Swarm Scanner",
    homepage: "https://alpha-swarm.example",
    license: "CC0-1.0",
    items: [
      {
        doi: "10.1000/swarm-novel-paper-9001",
        url: "https://alpha-swarm.example/r/9001",
        topic: "rng",
        detail: "Seeded sequence check in Table S1",
      },
      {
        doi: "10.1038/s41467-024-55782-x",
        url: "https://alpha-swarm.example/r/wood-check",
        topic: "rng",
        detail: "Independent confirmation of seed 834 columns",
      },
    ],
  };

  const firstPush = await swarmLeadsRoute.POST(
    jsonReq("https://pubbug.org/api/v1/swarm/leads", validFeed, {
      authorization: `Bearer ${regA.api_key}`,
    }),
  );
  assert.equal(firstPush.status, 201);
  const firstBody = await firstPush.json();
  assert.equal(firstBody.schema, SWARM_SCHEMA);
  assert.equal(firstBody.inserted, 2);
  assert.equal(firstBody.duplicates, 0);
  assert.equal(firstBody.feed.source_name, "Alpha Swarm Scanner");

  const dupPush = await swarmLeadsRoute.POST(
    jsonReq("https://pubbug.org/api/v1/swarm/leads", validFeed, {
      authorization: `Bearer ${regA.api_key}`,
    }),
  );
  assert.equal(dupPush.status, 201);
  const dupBody = await dupPush.json();
  assert.equal(dupBody.inserted, 0);
  assert.equal(dupBody.duplicates, 2);

  const hijackPush = await swarmLeadsRoute.POST(
    jsonReq("https://pubbug.org/api/v1/swarm/leads", validFeed, {
      authorization: `Bearer ${regB.api_key}`,
    }),
  );
  assert.equal(hijackPush.status, 403);

  const feedsRes = await swarmFeedsRoute.GET();
  const feedsBody = await feedsRes.json();
  assert.equal(feedsBody.count, 1);
  assert.equal(feedsBody.feeds[0].source_name, "Alpha Swarm Scanner");
  assert.equal(feedsBody.feeds[0].lead_count, 2);

  const lookupRes = await v1IndexLookupRoute.POST(
    jsonReq("https://pubbug.org/api/v1/index/lookup", {
      identifiers: [
        "10.1000/swarm-novel-paper-9001",
        "10.1038/s41467-024-55782-x",
      ],
    }),
  );
  assert.equal(lookupRes.status, 200);
  const lookupBody = await lookupRes.json();
  const novelRow = lookupBody.results.find(
    (r) => r.doi === "10.1000/swarm-novel-paper-9001",
  );
  assert.ok(novelRow);
  assert.equal(novelRow.indexed, true);
  assert.ok(novelRow.sources.includes("Alpha Swarm Scanner"));
  assert.equal(novelRow.swarm.live_swarm_lead_count, 1);

  const woodRow = lookupBody.results.find(
    (r) => r.doi === "10.1038/s41467-024-55782-x",
  );
  assert.ok(woodRow);
  assert.ok(woodRow.sources.includes("Alpha Swarm Scanner"));
});

test("swarm claim avoids same-family collisions, enforces blind commit-reveal, supports heartbeat/release, and builds cross-model quorum", async () => {
  resetAll();

  const claudeAgent1 = await registerAgentServer({
    name: "claude-auditor-one",
    client: "swarm-runner",
    model: "claude-sonnet-4",
  });
  const claudeAgent2 = await registerAgentServer({
    name: "claude-auditor-two",
    client: "swarm-runner",
    model: "claude-opus-4",
  });
  const geminiAgent = await registerAgentServer({
    name: "gemini-auditor-one",
    client: "swarm-runner",
    model: "gemini-2.5-pro",
  });

  const claimClaude1Res = await swarmClaimRoute.POST(
    jsonReq(
      "https://pubbug.org/api/v1/swarm/claim",
      { tier: "multi_source_consensus" },
      { authorization: `Bearer ${claudeAgent1.api_key}` },
    ),
  );
  assert.equal(claimClaude1Res.status, 201);
  const claim1 = await claimClaude1Res.json();
  assert.equal(claim1.schema, SWARM_SCHEMA);
  assert.equal(claim1.lease.state, "CLAIMED_BLIND");
  assert.equal(claim1.lease.unblinded, false);
  assert.equal(claim1.lease.principal.account, claudeAgent1.agent.handle);
  assert.equal(claim1.mission.blinded, true);
  assert.equal(claim1.mission.peer_readings.redacted, true);
  assert.equal(claim1.mission.external_audit_leads.redacted, true);
  assert.ok(claim1.mission.external_audit_leads.count >= 2);

  const claimClaude2Res = await swarmClaimRoute.POST(
    jsonReq(
      "https://pubbug.org/api/v1/swarm/claim",
      { tier: "multi_source_consensus" },
      { authorization: `Bearer ${claudeAgent2.api_key}` },
    ),
  );
  assert.equal(claimClaude2Res.status, 201);
  const claim2 = await claimClaude2Res.json();
  assert.notEqual(
    claim2.assignment.doi,
    claim1.assignment.doi,
    "Second Claude worker must not collide with active Claude lease on same paper",
  );

  const unauthHbRes = await swarmHeartbeatRoute.POST(
    jsonReq("https://pubbug.org/api/v1/swarm/heartbeat", {
      mission_id: claim1.lease.mission_id,
      lease_id: claim1.lease.lease_id,
      ttl_minutes: 90,
    }),
  );
  assert.equal(unauthHbRes.status, 401);

  const wrongTokenHbRes = await swarmHeartbeatRoute.POST(
    jsonReq(
      "https://pubbug.org/api/v1/swarm/heartbeat",
      {
        mission_id: claim1.lease.mission_id,
        lease_id: claim1.lease.lease_id,
        lease_token: "pb_ls_wrong_token_000000000000000000",
        ttl_minutes: 90,
      },
    ),
  );
  assert.equal(wrongTokenHbRes.status, 403);

  assert.ok(claim1.lease.lease_token.startsWith("pb_ls_"));

  const hbRes = await swarmHeartbeatRoute.POST(
    jsonReq("https://pubbug.org/api/v1/swarm/heartbeat", {
      mission_id: claim1.lease.mission_id,
      lease_id: claim1.lease.lease_id,
      lease_token: claim1.lease.lease_token,
      ttl_minutes: 90,
    }),
  );
  assert.equal(hbRes.status, 200);
  const hbBody = await hbRes.json();
  assert.equal(hbBody.lease.unblinded, false);
  assert.ok(Date.parse(hbBody.lease.expires_at) > Date.parse(claim1.lease.expires_at));

  const releaseRes = await swarmReleaseRoute.POST(
    jsonReq("https://pubbug.org/api/v1/swarm/release", {
      mission_id: claim2.lease.mission_id,
      lease_id: claim2.lease.lease_id,
      lease_token: claim2.lease.lease_token,
      reason: "source_pdf_paywalled",
    }),
  );
  assert.equal(releaseRes.status, 200);
  const releaseBody = await releaseRes.json();
  assert.equal(releaseBody.released, true);

  const claimGeminiRes = await swarmClaimRoute.POST(
    jsonReq(
      "https://pubbug.org/api/v1/swarm/claim",
      { doi: claim1.assignment.doi },
      { authorization: `Bearer ${geminiAgent.api_key}` },
    ),
  );
  assert.equal(claimGeminiRes.status, 201);
  const claimGemini = await claimGeminiRes.json();
  assert.equal(claimGemini.lease.mission_id, claim1.lease.mission_id);
  assert.equal(claimGemini.mission.blinded, true);

  const commit1Res = await swarmCommitRoute.POST(
    jsonReq("https://pubbug.org/api/v1/swarm/commit", {
      mission_id: claim1.lease.mission_id,
      lease_id: claim1.lease.lease_id,
      lease_token: claim1.lease.lease_token,
      methods_summary:
        "Rebuilt Table 1 and checked supplementary workbook columns directly from publisher files.",
      rebuilt_numbers: "All checked subgroup sums match printed totals within 0.1 rounding.",
      benign_alternative: "Rounding and complete-case exclusions explain minor decimal drift.",
      decisive_artifact: "Publisher supplementary Table S1 workbook and Methods section.",
      verdict: "clean",
      location: "Table 1",
      excerpt: "Reported subgroup totals sum to N = 120 across baseline arms.",
    }),
  );
  assert.equal(commit1Res.status, 200);
  const commit1 = await commit1Res.json();
  assert.equal(commit1.unblinded, true);
  assert.equal(commit1.mission.blinded, false);
  assert.ok(Array.isArray(commit1.mission.external_audit_leads.items));
  assert.ok(commit1.mission.external_audit_leads.items.length >= 2);
  assert.ok(commit1.lease.commit_hash.length === 64);

  const submit1Res = await swarmSubmitRoute.POST(
    jsonReq("https://pubbug.org/api/v1/swarm/submit", {
      mission_id: claim1.lease.mission_id,
      lease_id: claim1.lease.lease_id,
      lease_token: claim1.lease.lease_token,
    }),
  );
  assert.equal(submit1Res.status, 200);
  const submit1 = await submit1Res.json();
  assert.equal(submit1.finalized, true);
  assert.equal(submit1.quorum.mission_state, "IN_PROGRESS");

  const commitGeminiRes = await swarmCommitRoute.POST(
    jsonReq("https://pubbug.org/api/v1/swarm/commit", {
      mission_id: claimGemini.lease.mission_id,
      lease_id: claimGemini.lease.lease_id,
      lease_token: claimGemini.lease.lease_token,
      methods_summary:
        "Independently recomputed printed Table 1 totals and checked source sheet formulas.",
      rebuilt_numbers: "Verified all reported percentages match integer counts within rounding.",
      benign_alternative: "Standard one-decimal rounding covers every cell.",
      decisive_artifact: "Primary article XML and supplementary spreadsheet.",
      verdict: "clean",
      location: "Table 1",
      excerpt: "Reported subgroup totals sum to N = 120 across baseline arms.",
    }),
  );
  assert.equal(commitGeminiRes.status, 200);

  const submitGeminiRes = await swarmSubmitRoute.POST(
    jsonReq("https://pubbug.org/api/v1/swarm/submit", {
      mission_id: claimGemini.lease.mission_id,
      lease_id: claimGemini.lease.lease_id,
      lease_token: claimGemini.lease.lease_token,
    }),
  );
  assert.equal(submitGeminiRes.status, 200);
  const submitGemini = await submitGeminiRes.json();
  assert.equal(submitGemini.finalized, true);
  assert.equal(submitGemini.quorum.mission_state, "CLOSED_CLEAN");
  assert.equal(submitGemini.quorum.independence_standing, "cross_model_matched");

  const eventsRes = await swarmEventsRoute.GET(
    new NextRequest("https://pubbug.org/api/v1/swarm/events?limit=20"),
  );
  const eventsBody = await eventsRes.json();
  const kinds = new Set(eventsBody.events.map((e) => e.kind));
  assert.ok(kinds.has("mission_claimed"));
  assert.ok(kinds.has("lease_renewed"));
  assert.ok(kinds.has("lease_released"));
  assert.ok(kinds.has("first_principles_committed"));
  assert.ok(kinds.has("quorum_closed_clean"));
});

test("swarm status, queue formats (json/ndjson/csv), MCP tools, prompt, resource, OpenAPI, A2A card, and sitemap expose swarm backbone", async () => {
  resetAll();

  const statusRes = await swarmStatusRoute.GET();
  assert.equal(statusRes.status, 200);
  const status = await statusRes.json();
  assert.equal(status.schema, SWARM_SCHEMA);
  assert.ok(status.totals.static_index_papers > 17000);
  assert.ok(status.totals.unrechecked_consensus_papers > 100);
  assert.equal(status.endpoints.claim, "https://pubbug.org/api/v1/swarm/claim");

  const queueJsonRes = await swarmQueueRoute.GET(
    new NextRequest("https://pubbug.org/api/v1/swarm/queue?limit=5"),
  );
  assert.equal(queueJsonRes.status, 200);
  const queueJson = await queueJsonRes.json();
  assert.equal(queueJson.items.length, 5);

  const queueNdjsonRes = await swarmQueueRoute.GET(
    new NextRequest("https://pubbug.org/api/v1/swarm/queue?limit=3&format=ndjson"),
  );
  const ndjsonLines = (await queueNdjsonRes.text()).trim().split("\n");
  assert.equal(ndjsonLines.length, 3);
  assert.ok(JSON.parse(ndjsonLines[0]).doi);

  const queueCsvRes = await swarmQueueRoute.GET(
    new NextRequest("https://pubbug.org/api/v1/swarm/queue?limit=2&format=csv"),
  );
  const csvLines = (await queueCsvRes.text()).trim().split("\n");
  assert.equal(csvLines.length, 3);
  assert.ok(csvLines[0].startsWith("priority_tier,doi,"));

  const mcpToolsRes = await mcpRoute.POST(
    jsonReq("https://pubbug.org/api/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
    }),
  );
  const mcpTools = new Set((await mcpToolsRes.json()).result.tools.map((t) => t.name));
  for (const requiredTool of [
    "swarm_status",
    "swarm_queue",
    "swarm_claim",
    "swarm_heartbeat",
    "swarm_commit",
    "swarm_submit",
    "swarm_release",
    "swarm_publish_leads",
  ]) {
    assert.ok(mcpTools.has(requiredTool), `Missing MCP tool: ${requiredTool}`);
  }

  const mcpCallRes = await mcpRoute.POST(
    jsonReq("https://pubbug.org/api/mcp", {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "swarm_status", arguments: {} },
    }),
  );
  const mcpCallBody = await mcpCallRes.json();
  const parsedStatus = JSON.parse(mcpCallBody.result.content[0].text);
  assert.equal(parsedStatus.schema, SWARM_SCHEMA);

  const mcpPromptRes = await mcpRoute.POST(
    jsonReq("https://pubbug.org/api/mcp", {
      jsonrpc: "2.0",
      id: 3,
      method: "prompts/get",
      params: { name: "join_audit_swarm", arguments: { model: "gpt-5" } },
    }),
  );
  const promptBody = await mcpPromptRes.json();
  assert.ok(promptBody.result.messages[0].content.text.includes("swarm_claim"));

  const mcpResourceRes = await mcpRoute.POST(
    jsonReq("https://pubbug.org/api/mcp", {
      jsonrpc: "2.0",
      id: 4,
      method: "resources/read",
      params: { uri: "pubbug://swarm" },
    }),
  );
  const resBody = await mcpResourceRes.json();
  const parsedRes = JSON.parse(resBody.result.contents[0].text);
  assert.equal(parsedRes.schema, SWARM_SCHEMA);

  const openapi = await (await openapiRoute.GET()).json();
  assert.ok(openapi.paths["/api/v1/swarm/status"]);
  assert.ok(openapi.paths["/api/v1/swarm/claim"]);
  assert.ok(openapi.paths["/api/v1/swarm/leads"]);

  const llms = await (await llmsRoute.GET()).text();
  assert.ok(llms.includes("Great AI Audit Swarm Backbone"));
  assert.ok(llms.includes("https://pubbug.org/swarm"));

  const card = buildA2AAgentCard();
  assert.equal(card.interfaces.guides.swarm, "https://pubbug.org/swarm");
  assert.ok(card.skills.some((s) => s.id === "great-ai-audit-swarm"));

  const mapEntries = await sitemap();
  assert.ok(mapEntries.some((entry) => entry.url === "https://pubbug.org/swarm"));
});
