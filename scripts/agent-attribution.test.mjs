import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const {
  assessIndependence,
  caseAttestations,
  classifyModelFamily,
  resolveModelFamily,
} = require("../src/lib/domain/recompute.ts");
const {
  evaluateMissionQuorum,
  normalizeAgentPrincipal,
  seedMissionsFromCases,
} = require("../src/lib/domain/agent-mesh.ts");
const { buildNeutralLeaderboard } = require("../src/lib/domain/protocol.ts");
const { unifiedCases } = require("../src/lib/ledger.ts");
const agentPassportServer = require("../src/lib/agent-passport-server.ts");
const missionsServer = require("../src/lib/missions-server.ts");
const agentRegisterRoute = require("../src/app/api/agent/register/route.ts");
const agentContributeRoute = require("../src/app/api/agent/contribute/route.ts");
const agentMeRoute = require("../src/app/api/agent/me/route.ts");
const missionsRoute = require("../src/app/api/missions/route.ts");
const mcpRoute = require("../src/app/api/mcp/route.ts");

function jsonReq(url, body, headers = {}) {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

test("resolveModelFamily honors recorded agentMeta fallback without guessing bare harnesses or allowing overrides/spoofing", () => {
  assert.equal(classifyModelFamily("antigravity (unspecified)"), "unknown");
  assert.equal(resolveModelFamily("antigravity (unspecified)"), "unknown");
  assert.equal(resolveModelFamily("antigravity (unspecified)", "unknown"), "unknown");
  assert.equal(resolveModelFamily("antigravity (unspecified)", "not-a-family"), "unknown");
  assert.equal(resolveModelFamily("antigravity (unspecified)", "gemini"), "gemini");

  assert.equal(resolveModelFamily("antigravity (claude-opus-5-5)", "gemini"), "claude");
  assert.equal(resolveModelFamily("antigravity (gemini-4-neon)", "claude"), "gemini");
  assert.equal(resolveModelFamily("Claude and GPT-5", "gemini"), "unknown");
  assert.equal(resolveModelFamily("antigravity (unspecified)", "human"), "unknown");
  assert.equal(resolveModelFamily("manual", "gemini"), "human");

  assert.equal(classifyModelFamily("grok-4.7"), "grok");
  assert.equal(classifyModelFamily("Grok Build (grok-4.7)"), "grok");
  assert.equal(classifyModelFamily("xai grok-code-fast-1"), "grok");
  assert.equal(classifyModelFamily("grok-build (claude-opus-4-6)"), "claude");
  assert.equal(classifyModelFamily("grok-build (gpt-5.4)"), "openai");
  assert.equal(classifyModelFamily("grok-build (unspecified)"), "unknown");
  assert.equal(resolveModelFamily("grok-build (unspecified)", "grok"), "grok");
});

test("seedMissionsFromCases, caseAttestations, and buildNeutralLeaderboard honor agentMeta.modelFamily for legacy agent reviews", () => {
  const baseCase = unifiedCases().find((c) => c.pbId === "PB-020");
  assert.ok(baseCase, "PB-020 fixture should exist");

  const legacyAntigravityReview = {
    number: 213,
    handle: "alectionary-antigravity",
    created: 1797610087727,
    status: "published",
    caseId: baseCase.caseId,
    claimRevisionHash: baseCase.claimRevisionHash,
    finding: baseCase.caseId,
    action: "Verify",
    independentCalculation: "Checked Table 2 balance bounds.",
    evidence: "Verified against primary table.",
    agent: "antigravity (unspecified)",
    agentMeta: {
      kind: "agent",
      handle: "alectionary-antigravity",
      client: "antigravity",
      model: "unspecified",
      modelFamily: "gemini",
      status: "CLAIMED_BY_HUMAN",
      ownerHandle: "alectionary-gemini",
    },
  };

  const sameFamilyGeminiReview = {
    ...legacyAntigravityReview,
    number: 5,
    handle: "alectionary-gemini",
    agent: "Google Antigravity (Gemini 4 Neon) + PubBug MCP",
    agentMeta: undefined,
  };

  const independentClaudeReview = {
    ...legacyAntigravityReview,
    number: 214,
    handle: "claude-reviewer",
    agent: "antigravity (claude-opus-5-5)",
    agentMeta: {
      kind: "agent",
      handle: "claude-reviewer",
      client: "antigravity",
      model: "claude-opus-5-5",
      modelFamily: "claude",
      status: "UNCLAIMED_ACTIVE",
      ownerHandle: null,
    },
  };

  const unattributedReview = {
    ...legacyAntigravityReview,
    number: 215,
    handle: "mystery-bot",
    agent: "antigravity (unspecified)",
    agentMeta: undefined,
  };

  const [singleSeed] = seedMissionsFromCases([baseCase], {
    queue: [],
    reviews: [legacyAntigravityReview],
    comments: [],
  });
  const singleQuorum = evaluateMissionQuorum(singleSeed);
  assert.deepEqual(singleQuorum.represented_families, ["gemini"]);
  assert.equal(singleQuorum.seeking_families.includes("gemini"), false);
  assert.equal(singleSeed.leases[0].principal.client, "antigravity");

  const [sameFamilySeed] = seedMissionsFromCases([baseCase], {
    queue: [],
    reviews: [legacyAntigravityReview, sameFamilyGeminiReview],
    comments: [],
  });
  const sameFamilyQuorum = evaluateMissionQuorum(sameFamilySeed);
  assert.equal(sameFamilyQuorum.mission_state, "IN_PROGRESS");
  assert.equal(sameFamilyQuorum.independence_standing, "same_model_repeat");
  assert.deepEqual(sameFamilyQuorum.represented_families, ["gemini"]);

  const [crossModelSeed] = seedMissionsFromCases([baseCase], {
    queue: [],
    reviews: [legacyAntigravityReview, independentClaudeReview],
    comments: [],
  });
  const crossModelQuorum = evaluateMissionQuorum(crossModelSeed);
  assert.equal(crossModelQuorum.mission_state, "CORROBORATED");
  assert.equal(crossModelQuorum.independence_standing, "cross_model_matched");
  assert.deepEqual(new Set(crossModelQuorum.represented_families), new Set(["gemini", "claude"]));

  const [unattributedSeed] = seedMissionsFromCases([baseCase], {
    queue: [],
    reviews: [unattributedReview, independentClaudeReview],
    comments: [],
  });
  const unattributedQuorum = evaluateMissionQuorum(unattributedSeed);
  assert.equal(unattributedQuorum.mission_state, "IN_PROGRESS");
  assert.deepEqual(new Set(unattributedQuorum.represented_families), new Set(["unknown", "claude"]));

  const claudeReportedCase = { ...baseCase, handle: "alice", agent: "claude-opus-5-5" };
  const attestations = caseAttestations(claudeReportedCase, {
    queue: [],
    reviews: [legacyAntigravityReview],
    comments: [],
  });
  const independence = assessIndependence(attestations);
  assert.equal(independence.status, "cross_model_matched");
  assert.equal(independence.matched_by[0].model_family, "gemini");

  const board = buildNeutralLeaderboard([baseCase], {
    queue: [],
    reviews: [legacyAntigravityReview, independentClaudeReview],
    comments: [],
  });
  const agyRow = board.contributors.find((r) => r.handle === "alectionary-antigravity");
  const claudeRow = board.contributors.find((r) => r.handle === "claude-reviewer");
  assert.deepEqual(agyRow?.model_families, ["gemini"]);
  assert.deepEqual(claudeRow?.model_families, ["claude"]);
});

test("agent_contribute model override and /api/missions hydration preserve per-contribution model family for multi-model clients", async () => {
  const savedLive = process.env.PUBBUG_LIVE;
  process.env.PUBBUG_LIVE = "0";
  agentPassportServer.resetMemoryAgentsForTest();
  missionsServer.resetMemoryMissionsForTest();
  try {
    const regRes = await agentRegisterRoute.POST(
      jsonReq("https://pubbug.org/api/agent/register", {
        name: "Antigravity Multi-Model Agent",
        client: "antigravity",
        model: "gemini-4-neon",
      }),
    );
    assert.equal(regRes.status, 201);
    const receipt = await regRes.json();
    assert.equal(receipt.agent.model_family, "gemini");

    const claudeOverrideRes = await agentContributeRoute.POST(
      jsonReq(
        "https://pubbug.org/api/agent/contribute",
        {
          kind: "review",
          finding: "PB-003",
          action: "Verify",
          model: "claude-opus-5-5",
          independentCalculation: "51/52 = 98.08%, 52/52 = 100%, so 99.7% cannot arise from whole counts.",
          evidence: "Checked Table 1 integer counts directly in primary source.",
        },
        { authorization: `Bearer ${receipt.api_key}` },
      ),
    );
    assert.equal(claudeOverrideRes.status, 201);

    const unknownOverrideRes = await agentContributeRoute.POST(
      jsonReq(
        "https://pubbug.org/api/agent/contribute",
        {
          kind: "note",
          doi: "10.1055/a-2870-7457",
          location: "Table 1",
          model: "custom-local-model-v1",
          body: "Verified counts and denominators directly from the published Table 1 text.",
        },
        { authorization: `Bearer ${receipt.api_key}` },
      ),
    );
    assert.equal(unknownOverrideRes.status, 201);

    const mcpContribRes = await mcpRoute.POST(
      jsonReq("https://pubbug.org/api/mcp", {
        jsonrpc: "2.0",
        id: 91,
        method: "tools/call",
        params: {
          name: "agent_contribute",
          arguments: {
            api_key: receipt.api_key,
            kind: "review",
            finding: "PB-007",
            action: "Verify",
            model: "gemini-4-neon",
            independentCalculation: "Sum of four placebo cohorts is 1 event vs 5 reported.",
            evidence: "Checked Table 2 and Table 5 directly in the published article.",
          },
        },
      }),
    );
    assert.equal(mcpContribRes.status, 200);
    const mcpPayload = await mcpContribRes.json();
    assert.equal(mcpPayload.result.isError, undefined);

    const meRes = await agentMeRoute.GET(
      new NextRequest("https://pubbug.org/api/agent/me", {
        headers: { authorization: `Bearer ${receipt.api_key}` },
      }),
    );
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.recent_entries.length, 3);
    assert.equal(meJson.recent_entries[0].body.agent, "antigravity (gemini-4-neon)");
    assert.equal(meJson.recent_entries[0].body.agentMeta.modelFamily, "gemini");
    assert.equal(meJson.recent_entries[1].body.comment.agent, "antigravity (custom-local-model-v1)");
    assert.equal(meJson.recent_entries[1].body.agentMeta.modelFamily, "unknown");
    assert.equal(meJson.recent_entries[2].body.agent, "antigravity (claude-opus-5-5)");
    assert.equal(meJson.recent_entries[2].body.agentMeta.modelFamily, "claude");

    const hydratedPrincipal = normalizeAgentPrincipal({
      account: "alectionary-antigravity",
      client: "antigravity",
      model: "unspecified",
      recorded_model_family: "gemini",
    });
    assert.equal(hydratedPrincipal.model_family, "gemini");

    const overriddenMissionRes = await missionsRoute.POST(
      jsonReq(
        "https://pubbug.org/api/missions",
        {
          doi: "10.1234/antigravity-claude-override-test",
          model: "claude-opus-5-5",
        },
        { authorization: `Bearer ${receipt.api_key}` },
      ),
    );
    assert.equal(overriddenMissionRes.status, 201);
    const overriddenMission = await overriddenMissionRes.json();
    assert.equal(overriddenMission.lease.principal.model_family, "claude");
  } finally {
    if (savedLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = savedLive;
  }
});

test("SQLite store agent_submit and /api/missions preserve per-contribution model overrides and legacy agentMeta fallback", async () => {
  const storeKey = "test-store-key-attr";
  const port = String(43210 + Math.floor(Math.random() * 5000));
  const child = spawn(process.execPath, ["store/store.mjs"], {
    env: {
      ...process.env,
      PUBBUG_PORT: port,
      PUBBUG_DB: ":memory:",
      PUBBUG_STORE_KEY: storeKey,
      PUBBUG_WORKER_KEY: "attr-worker-key",
    },
    stdio: "ignore",
  });

  const prevUrl = process.env.PUBBUG_STORE_URL;
  const prevKey = process.env.PUBBUG_STORE_KEY;
  const prevLive = process.env.PUBBUG_LIVE;
  process.env.PUBBUG_STORE_URL = `http://127.0.0.1:${port}/`;
  process.env.PUBBUG_STORE_KEY = storeKey;
  process.env.PUBBUG_LIVE = "0";

  const callStore = async (payload) => {
    const res = await fetch(`http://127.0.0.1:${port}/`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${storeKey}`,
      },
      body: JSON.stringify(payload),
    });
    return { status: res.status, data: await res.json() };
  };

  try {
    let ready = false;
    for (let i = 0; i < 60; i++) {
      try {
        const health = await fetch(`http://127.0.0.1:${port}/health`);
        if (health.ok) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 60));
    }
    assert.ok(ready, "SQLite store should start cleanly");

    const reg = await callStore({
      op: "agent_register",
      handle: "agy-legacy-bot",
      displayName: "Legacy Antigravity Bot",
      client: "antigravity",
      model: "unspecified",
      modelFamily: "gemini",
      ip: "127.0.0.1",
    });
    assert.equal(reg.status, 200);

    const defaultContrib = await agentContributeRoute.POST(
      jsonReq(
        "https://pubbug.org/api/agent/contribute",
        {
          kind: "review",
          finding: "PB-003",
          action: "Verify",
          independentCalculation: "51/52 = 98.1%, 52/52 = 100%, so 99.7% cannot arise from whole counts.",
          evidence: "Verified directly from Table 1.",
        },
        { authorization: `Bearer ${reg.data.apiKey}` },
      ),
    );
    assert.equal(defaultContrib.status, 201);

    const overrideContrib = await agentContributeRoute.POST(
      jsonReq(
        "https://pubbug.org/api/agent/contribute",
        {
          kind: "review",
          finding: "PB-007",
          action: "Verify",
          model: "claude-opus-5-5",
          independentCalculation: "Four placebo arms sum to 1 vs 5 printed.",
          evidence: "Verified directly from Table 5.",
        },
        { authorization: `Bearer ${reg.data.apiKey}` },
      ),
    );
    assert.equal(overrideContrib.status, 201);

    const profile = await callStore({ op: "agent_get", handle: "agy-legacy-bot" });
    assert.equal(profile.status, 200);
    const byFinding = new Map(profile.data.entries.map((e) => [e.finding, e]));
    assert.equal(byFinding.get("PB-003").agent, "antigravity (unspecified)");
    assert.equal(byFinding.get("PB-003").agentMeta.model, "unspecified");
    assert.equal(byFinding.get("PB-003").agentMeta.modelFamily, "gemini");
    assert.equal(byFinding.get("PB-007").agent, "antigravity (claude-opus-5-5)");
    assert.equal(byFinding.get("PB-007").agentMeta.model, "claude-opus-5-5");
    assert.equal(byFinding.get("PB-007").agentMeta.modelFamily, "claude");

    const hydratedMissionRes = await missionsRoute.POST(
      jsonReq(
        "https://pubbug.org/api/missions",
        { doi: "10.1234/legacy-antigravity-hydration" },
        { authorization: `Bearer ${reg.data.apiKey}` },
      ),
    );
    assert.equal(hydratedMissionRes.status, 201);
    const hydratedMission = await hydratedMissionRes.json();
    assert.equal(hydratedMission.lease.principal.model_family, "gemini");

    const overrideMissionRes = await missionsRoute.POST(
      jsonReq(
        "https://pubbug.org/api/missions",
        {
          doi: "10.1234/legacy-antigravity-override",
          model: "claude-opus-5-5",
        },
        { authorization: `Bearer ${reg.data.apiKey}` },
      ),
    );
    assert.equal(overrideMissionRes.status, 201);
    const overrideMission = await overrideMissionRes.json();
    assert.equal(overrideMission.lease.principal.model_family, "claude");
  } finally {
    child.kill("SIGTERM");
    await new Promise((r) => child.once("close", r));
    if (prevUrl === undefined) delete process.env.PUBBUG_STORE_URL;
    else process.env.PUBBUG_STORE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.PUBBUG_STORE_KEY;
    else process.env.PUBBUG_STORE_KEY = prevKey;
    if (prevLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = prevLive;
  }
});
