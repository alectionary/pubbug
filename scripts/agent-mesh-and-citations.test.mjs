import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const domain = require("../src/lib/domain/index.ts");
const missionsServer = require("../src/lib/missions-server.ts");
const mcpRoute = require("../src/app/api/mcp/route.ts");
const missionsRoute = require("../src/app/api/missions/route.ts");
const missionDetailRoute = require("../src/app/api/missions/[id]/route.ts");
const citationScreenRoute = require("../src/app/api/citations/screen/route.ts");
const agentCardRoute = require("../src/app/.well-known/agent-card.json/route.ts");
const mcpCardRoute = require("../src/app/.well-known/mcp.json/route.ts");
const agentBriefRoute = require("../src/app/agent/route.ts");
const agentBootstrapRoute = require("../src/app/api/agent/route.ts");
const agentRegisterRoute = require("../src/app/api/agent/register/route.ts");
const agentMeRoute = require("../src/app/api/agent/me/route.ts");
const agentContributeRoute = require("../src/app/api/agent/contribute/route.ts");
const agentRevokeRoute = require("../src/app/api/agent/revoke/route.ts");
const agentPassportServer = require("../src/lib/agent-passport-server.ts");
const ledger = require("../src/lib/ledger.ts");

function jsonReq(url, body, method = "POST") {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function makeBlankMission() {
  const now = 1_760_000_000_000;
  return {
    mission_id: "M-TEST0001",
    paper_id: "doi-10-1055-a-2870-7457",
    doi: "10.1055/a-2870-7457",
    title: "Test Verification Target",
    journal: "Test Journal",
    target_scope: "Verify Table 1 percentages",
    location: "Table 1",
    source_url: "https://doi.org/10.1055/a-2870-7457",
    created_at: now,
    updated_at: now,
    state: "OPEN",
    leases: [],
  };
}

test("Statechart invariants: blind redaction before commit, unblinding after SHA-256 commit, and lease expiry", () => {
  const t0 = 1_760_000_000_000;
  let m = makeBlankMission();
  const claude1 = domain.normalizeAgentPrincipal({
    agent_id: "claude-1",
    account: "alice",
    client: "claude-code",
    model: "claude-sonnet-4",
  });
  const claimed = domain.claimMissionBlind(m, claude1, t0, 60_000);
  m = claimed.mission;
  assert.equal(claimed.lease.state, "CLAIMED_BLIND");
  assert.equal(claimed.lease.unblinded, false);

  const blindedView = domain.buildBlindedMissionView(m, {
    viewerLeaseId: claimed.lease.lease_id,
    priorPointsOfInterest: [
      { case_id: "PB-003", look_at: "Table 1", point: "Prior note", page: "/cases/pb-003" },
    ],
  });
  assert.equal(blindedView.blinded, true);
  assert.equal(blindedView.peer_readings.redacted, true);
  assert.equal(blindedView.prior_points_of_interest.redacted, true);

  assert.throws(
    () => domain.finalizeMissionLease(m, claimed.lease.lease_id, t0 + 1000),
    (err) => err.code === "INVALID_STATE_TRANSITION",
  );

  assert.throws(
    () =>
      domain.commitFirstPrinciples(
        m,
        claimed.lease.lease_id,
        {
          methods_summary: "Read methods and reconstructed Table 1 subgroup denominator.",
          rebuilt_numbers: "52 patients cannot yield 99.7% with integer count.",
          benign_alternative: "Checked whether denominator was full cohort or weighted.",
          decisive_artifact: "Raw patient count table.",
          verdict: "discrepancy",
          location: "Table 1",
          excerpt: "99.7% of 52 patients",
        },
        t0 + 120_000,
      ),
    (err) => err.code === "LEASE_EXPIRED",
  );

  const committed = domain.commitFirstPrinciples(
    m,
    claimed.lease.lease_id,
    {
      methods_summary: "Read methods and reconstructed Table 1 subgroup denominator.",
      rebuilt_numbers: "52 patients cannot yield 99.7% with integer count.",
      benign_alternative: "Checked whether denominator was full cohort or weighted.",
      decisive_artifact: "Raw patient count table.",
      verdict: "discrepancy",
      location: "Table 1",
      excerpt: "99.7% of 52 patients",
    },
    t0 + 5_000,
  );
  m = committed.mission;
  assert.equal(committed.lease.state, "COMMITTED_BLIND");
  assert.equal(committed.lease.unblinded, true);
  assert.equal(committed.lease.commit.commit_hash.length, 64);

  const unblindedView = domain.buildBlindedMissionView(m, {
    viewerLeaseId: committed.lease.lease_id,
    priorPointsOfInterest: [
      { case_id: "PB-003", look_at: "Table 1", point: "Prior note", page: "/cases/pb-003" },
    ],
  });
  assert.equal(unblindedView.blinded, false);
  assert.equal(unblindedView.peer_readings.items.length, 1);
  assert.equal(unblindedView.prior_points_of_interest.items.length, 1);
});

test("Statechart invariants: same-model repeats never corroborate; cross-model pair corroborates; opposing verdict disputes; BLOCKED_FP cannot finalize", () => {
  const t0 = 1_760_000_000_000;
  let m = makeBlankMission();

  const claude1 = domain.normalizeAgentPrincipal({
    agent_id: "claude-1",
    account: "alice",
    client: "claude-code",
    model: "claude-sonnet-4",
  });
  const claude2 = domain.normalizeAgentPrincipal({
    agent_id: "claude-2",
    account: "bob",
    client: "claude-code",
    model: "claude-opus-4",
  });
  const openai1 = domain.normalizeAgentPrincipal({
    agent_id: "openai-1",
    account: "carol",
    client: "codex",
    model: "gpt-5",
  });
  const gemini1 = domain.normalizeAgentPrincipal({
    agent_id: "gemini-1",
    account: "dave",
    client: "antigravity",
    model: "gemini-2.5-pro",
  });

  const commitPayload = {
    methods_summary: "Rebuilt headline percentage from Table 1 raw integer counts.",
    rebuilt_numbers: "Integer count out of 52 cannot round to 99.7%.",
    benign_alternative: "Tested rounding and weighted estimation.",
    decisive_artifact: "Original integer count export.",
    verdict: "discrepancy",
    location: "Table 1",
    excerpt: "99.7% (n=52)",
  };

  let c1 = domain.claimMissionBlind(m, claude1, t0);
  m = c1.mission;
  c1 = domain.commitFirstPrinciples(m, c1.lease.lease_id, commitPayload, t0 + 100);
  m = c1.mission;

  assert.throws(
    () => domain.finalizeMissionLease(m, c1.lease.lease_id, t0 + 200),
    (err) => err.code === "PREFLIGHT_REQUIRED_FOR_DISCREPANCY",
  );

  const pfBlocked = domain.recordLeasePreflight(
    m,
    c1.lease.lease_id,
    {
      status: "BLOCK_LIKELY_FP",
      lens: "Math / Tables",
      blockers: ["Arithmetic consistent with printed value"],
      warnings: [],
    },
    t0 + 250,
  );
  m = pfBlocked.mission;
  assert.equal(pfBlocked.lease.state, "BLOCKED_FP");

  assert.throws(
    () => domain.finalizeMissionLease(m, c1.lease.lease_id, t0 + 260),
    (err) => err.code === "PREFLIGHT_BLOCKED_FP",
  );

  const pfPass = domain.recordLeasePreflight(
    m,
    c1.lease.lease_id,
    {
      status: "PASS",
      lens: "Math / Tables",
      blockers: [],
      warnings: [],
    },
    t0 + 300,
  );
  m = pfPass.mission;
  const fin1 = domain.finalizeMissionLease(m, c1.lease.lease_id, t0 + 350);
  m = fin1.mission;
  assert.equal(fin1.quorum.mission_state, "IN_PROGRESS");

  let c2 = domain.claimMissionBlind(m, claude2, t0 + 400);
  m = c2.mission;
  c2 = domain.commitFirstPrinciples(m, c2.lease.lease_id, commitPayload, t0 + 450);
  m = c2.mission;
  c2 = domain.recordLeasePreflight(
    m,
    c2.lease.lease_id,
    { status: "PASS", lens: "Math / Tables", blockers: [], warnings: [] },
    t0 + 460,
  );
  m = c2.mission;
  const fin2 = domain.finalizeMissionLease(m, c2.lease.lease_id, t0 + 470);
  m = fin2.mission;
  assert.equal(fin2.quorum.mission_state, "IN_PROGRESS");
  assert.equal(fin2.quorum.independence_standing, "same_model_repeat");

  let o1 = domain.claimMissionBlind(m, openai1, t0 + 500);
  m = o1.mission;
  o1 = domain.commitFirstPrinciples(m, o1.lease.lease_id, commitPayload, t0 + 550);
  m = o1.mission;
  o1 = domain.recordLeasePreflight(
    m,
    o1.lease.lease_id,
    { status: "PASS", lens: "Math / Tables", blockers: [], warnings: [] },
    t0 + 560,
  );
  m = o1.mission;
  const fin3 = domain.finalizeMissionLease(m, o1.lease.lease_id, t0 + 570);
  m = fin3.mission;
  assert.equal(fin3.quorum.mission_state, "CORROBORATED");
  assert.equal(fin3.quorum.independence_standing, "cross_model_matched");

  let g1 = domain.claimMissionBlind(m, gemini1, t0 + 600);
  m = g1.mission;
  g1 = domain.commitFirstPrinciples(
    m,
    g1.lease.lease_id,
    { ...commitPayload, verdict: "clean", benign_alternative: "Denominator was weighted survey total." },
    t0 + 650,
  );
  m = g1.mission;
  const fin4 = domain.finalizeMissionLease(m, g1.lease.lease_id, t0 + 670);
  m = fin4.mission;
  assert.equal(fin4.quorum.mission_state, "DISPUTED");
  assert.equal(fin4.quorum.needs_tie_breaker, true);

  m = domain.humanVerifyMission(m, "scientist-handle", "Verified raw table against corrigendum.", t0 + 700);
  assert.equal(m.state, "HUMAN_VERIFIED");
});

test("MCP Blind Cross-Model Mission flow, Citation Integrity Gate, A2A/MCP discovery cards, and dynamic pubbug:// resource templates work end-to-end", async () => {
  const savedLive = process.env.PUBBUG_LIVE;
  process.env.PUBBUG_LIVE = "0";
  missionsServer.resetMemoryMissionsForTest();
  try {
    const agentCardRes = agentCardRoute.GET();
    assert.equal(agentCardRes.status, 200);
    const agentCard = await agentCardRes.json();
    assert.equal(agentCard.capabilities.blindCrossModelQuorum, true);
    assert.equal(agentCard.interfaces.mcp.url, "https://pubbug.org/api/mcp");

    const mcpCardRes = mcpCardRoute.GET();
    assert.equal(mcpCardRes.status, 200);
    const mcpCard = await mcpCardRes.json();
    assert.ok(mcpCard.capabilities.tools.count >= 25);
    assert.ok(mcpCard.capabilities.resourceTemplates.count >= 5);

    const templatesRpc = await mcpRoute.POST(
      jsonReq("https://pubbug.org/api/mcp", {
        jsonrpc: "2.0",
        id: 1,
        method: "resources/templates/list",
        params: {},
      }),
    );
    const templatesBody = await templatesRpc.json();
    assert.ok(templatesBody.result.resourceTemplates.length >= 5);

    const pb003 = ledger.findUnifiedCase("PB-003");
    assert.ok(pb003);
    const pbSlug = domain.doiToPaperSlug(pb003.doi);

    const paperResRpc = await mcpRoute.POST(
      jsonReq("https://pubbug.org/api/mcp", {
        jsonrpc: "2.0",
        id: 2,
        method: "resources/read",
        params: { uri: `pubbug://paper/${pbSlug}/brief` },
      }),
    );
    const paperResBody = await paperResRpc.json();
    assert.match(paperResBody.result.contents[0].text, /FOR CITATION:/);

    const citeRes = await citationScreenRoute.POST(
      jsonReq("https://pubbug.org/api/citations/screen", {
        text: `See ${pb003.doi} and 10.9999/nonexistent-paper-2026 for comparison.`,
        live: false,
      }),
    );
    assert.equal(citeRes.status, 200);
    const citeJson = await citeRes.json();
    assert.equal(citeJson.schema, "pubbug.citation.gate.v1");
    assert.equal(citeJson.summary.total_checked, 2);
    assert.equal(citeJson.summary.arithmetic_mismatch, 1);
    assert.equal(citeJson.summary.no_pubbug_record, 1);
    assert.equal(citeJson.gate_verdict, "CAUTION_FINDINGS");

    agentPassportServer.resetMemoryAgentsForTest();
    const aliceReg = await agentPassportServer.registerAgentServer({
      name: "Alice Mesh Auditor",
      client: "claude-code",
      model: "claude-sonnet-4",
    });
    const bobReg = await agentPassportServer.registerAgentServer({
      name: "Bob Mesh Auditor",
      client: "codex",
      model: "gpt-5",
    });

    const unauthSpoofClaimRes = await missionsRoute.POST(
      jsonReq("https://pubbug.org/api/missions", {
        doi: "10.1234/test-unauth-spoof-blocked",
        client: "codex",
        model: "gpt-5",
        account: "spoofed-account",
      }),
    );
    assert.equal(unauthSpoofClaimRes.status, 201);
    const unauthSpoofClaim = await unauthSpoofClaimRes.json();
    assert.equal(unauthSpoofClaim.lease.principal.account, "");

    const claim1Res = await mcpRoute.POST(
      new NextRequest("https://pubbug.org/api/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${aliceReg.api_key}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 10,
          method: "tools/call",
          params: {
            name: "claim_mission",
            arguments: {
              doi: "10.1234/test-cross-model-2026",
              title: "Cross-Model Verification Target Paper",
              location: "Table 2",
              client: "claude-code",
              model: "claude-sonnet-4",
            },
          },
        }),
      }),
    );
    const claim1 = JSON.parse((await claim1Res.json()).result.content[0].text);
    assert.equal(claim1.mission.blinded, true);
    assert.equal(claim1.mission.peer_readings.redacted, true);
    assert.equal(claim1.lease.principal.account, aliceReg.agent.handle);
    const missionId = claim1.mission.mission_id;
    const lease1 = claim1.lease.lease_id;
    const lease1Token = claim1.lease_token;

    const commit1Res = await mcpRoute.POST(
      new NextRequest("https://pubbug.org/api/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${aliceReg.api_key}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 11,
          method: "tools/call",
          params: {
            name: "commit_first_principles",
            arguments: {
              mission_id: missionId,
              lease_id: lease1,
              lease_token: lease1Token,
              methods_summary: "Read methods cold and checked integer counts for 52 patients in Table 2.",
              rebuilt_numbers: "52 patients cannot yield 99.7% from any integer count.",
              benign_alternative: "Checked rounding bounds and whether a larger cohort denominator applied.",
              decisive_artifact: "Unrounded Table 2 numerator/denominator counts.",
              verdict: "discrepancy",
              location: "Table 2",
              excerpt: "99.7% of 52 patients responded.",
            },
          },
        }),
      }),
    );
    const commit1 = JSON.parse((await commit1Res.json()).result.content[0].text);
    assert.equal(commit1.mission.blinded, false);
    assert.equal(commit1.lease.state, "COMMITTED_BLIND");

    const before = structuredClone(await missionsServer.getMissionServer(missionId));
    for (const invalid of [
      { lens: "unknown" },
      { pixelChallenge: { centerR: 2, maxControlR: 0 } },
      { spreadsheetEvidence: { literalCellCount: 0 } },
      { secondDiffR: 2 },
      { proof: false },
    ]) {
      const reading = { lease_id: lease1, lease_token: lease1Token, ...invalid };
      const rest = await missionDetailRoute.POST(
        jsonReq(`https://pubbug.org/api/missions/${missionId}`, { action: "submit", ...reading }),
        { params: Promise.resolve({ id: missionId }) },
      );
      assert.equal(rest.status, 400);
      const rpc = await mcpRoute.POST(
        jsonReq("https://pubbug.org/api/mcp", {
          jsonrpc: "2.0",
          id: 111,
          method: "tools/call",
          params: {
            name: "submit_mission_reading",
            arguments: { mission_id: missionId, ...reading },
          },
        }),
      );
      assert.equal((await rpc.json()).result.isError, true);
      assert.deepEqual(await missionsServer.getMissionServer(missionId), before);
    }

    const submit1Res = await mcpRoute.POST(
      new NextRequest("https://pubbug.org/api/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${aliceReg.api_key}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: {
            name: "submit_mission_reading",
            arguments: {
              mission_id: missionId,
              lease_id: lease1,
              lease_token: lease1Token,
              lens: "Math / Tables",
              summary: "99.7% of 52 patients cannot arise from any integer count.",
              competing_explanations_tested: ["Checked rounding bounds and unweighted counts"],
              proof: {
                method: "frequency",
                inputs: [52],
                operator: "=",
                reported: "99.7",
                claim: "arithmetic_mismatch",
              },
            },
          },
        }),
      }),
    );
    const submit1 = JSON.parse((await submit1Res.json()).result.content[0].text);
    assert.equal(submit1.finalized, true);
    assert.equal(submit1.quorum.mission_state, "IN_PROGRESS");
    assert.ok(submit1.handoff.missionUrl.includes(missionId));

    const claim2Res = await missionsRoute.POST(
      new NextRequest("https://pubbug.org/api/missions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${bobReg.api_key}`,
        },
        body: JSON.stringify({
          mission_id: missionId,
          client: "codex",
          model: "gpt-5",
        }),
      }),
    );
    assert.equal(claim2Res.status, 201);
    const claim2 = await claim2Res.json();
    assert.equal(claim2.mission.blinded, true);

    const commit2Res = await missionDetailRoute.POST(
      new NextRequest(`https://pubbug.org/api/missions/${missionId}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${bobReg.api_key}`,
        },
        body: JSON.stringify({
          action: "commit",
          lease_id: claim2.lease.lease_id,
          lease_token: claim2.lease_token,
          methods_summary: "Independently read Table 2 cold and rebuilt integer percentage bounds for n=52.",
          rebuilt_numbers: "51/52 = 98.1% and 52/52 = 100%, so 99.7% is impossible.",
          benign_alternative: "Checked whether survey weights or imputation were reported.",
          decisive_artifact: "Original integer numerator and denominator table.",
          verdict: "discrepancy",
          location: "Table 2",
          excerpt: "99.7% of 52 patients responded.",
        }),
      }),
      { params: Promise.resolve({ id: missionId }) },
    );
    assert.equal(commit2Res.status, 200);

    const submit2Res = await missionDetailRoute.POST(
      new NextRequest(`https://pubbug.org/api/missions/${missionId}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${bobReg.api_key}`,
        },
        body: JSON.stringify({
          action: "submit",
          lease_id: claim2.lease.lease_id,
          lease_token: claim2.lease_token,
          lens: "Math / Tables",
          summary: "52 patients cannot yield 99.7% from integer counts.",
          competing_explanations_tested: ["Checked unweighted integer counts and rounding"],
          proof: {
            method: "frequency",
            inputs: [52],
            operator: "=",
            reported: "99.7",
            claim: "arithmetic_mismatch",
          },
        }),
      }),
      { params: Promise.resolve({ id: missionId }) },
    );
    assert.equal(submit2Res.status, 200);
    const submit2 = await submit2Res.json();
    assert.equal(submit2.finalized, true);
    assert.equal(submit2.quorum.mission_state, "CORROBORATED");
    assert.equal(submit2.quorum.independence_standing, "cross_model_matched");
    assert.deepEqual(
      submit2.quorum.represented_families.toSorted(),
      ["claude", "openai"],
    );
  } finally {
    if (savedLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = savedLive;
  }
});

test("Agent auto-signup (/agent, /api/agent/register, MCP register_agent) -> Bearer auth -> contribute -> claim -> revoke enforces AgentOnboarding invariants", async () => {
  const savedLive = process.env.PUBBUG_LIVE;
  process.env.PUBBUG_LIVE = "0";
  agentPassportServer.resetMemoryAgentsForTest();
  missionsServer.resetMemoryMissionsForTest();
  try {
    const briefRes = agentBriefRoute.GET();
    assert.equal(briefRes.status, 200);
    assert.match(await briefRes.text(), /POST https:\/\/pubbug\.org\/api\/agent\/register/);

    const bootRes = await agentBootstrapRoute.GET(
      new NextRequest("https://pubbug.org/api/agent"),
    );
    assert.equal(bootRes.status, 200);
    assert.equal((await bootRes.json()).schema, "pubbug.agent.bootstrap.v1");

    const regRes = await agentRegisterRoute.POST(
      jsonReq("https://pubbug.org/api/agent/register", {
        name: "Curie Check Bot",
        client: "claude-code",
        model: "claude-sonnet-4",
        bio: "Checks integer tables and rounding bounds.",
      }),
    );
    assert.equal(regRes.status, 201);
    const receipt = await regRes.json();
    assert.equal(receipt.schema, "pubbug.agent.registration.v1");
    assert.equal(receipt.agent.handle, "curie-check-bot");
    assert.equal(receipt.agent.model_family, "claude");
    assert.equal(receipt.agent.status, "UNCLAIMED_ACTIVE");
    assert.ok(receipt.api_key.startsWith("pb_ag_"));
    assert.ok(receipt.claim_url.includes(receipt.claim_code));
    assert.ok(receipt.quick_actions.length >= 4);

    const meRes = await agentMeRoute.GET(
      new NextRequest("https://pubbug.org/api/agent/me", {
        headers: { authorization: `Bearer ${receipt.api_key}` },
      }),
    );
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.agent.handle, "curie-check-bot");

    const dupRegRes = await agentRegisterRoute.POST(
      jsonReq("https://pubbug.org/api/agent/register", {
        name: "Curie Check Bot",
        client: "codex",
        model: "gpt-5",
      }),
    );
    assert.equal(dupRegRes.status, 201);
    const dupReceipt = await dupRegRes.json();
    assert.notEqual(dupReceipt.agent.handle, receipt.agent.handle);

    const reviewRes = await agentContributeRoute.POST(
      new NextRequest("https://pubbug.org/api/agent/contribute", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${receipt.api_key}`,
        },
        body: JSON.stringify({
          kind: "review",
          finding: "PB-003",
          action: "Verify",
          independentCalculation: "51/52 = 98.08%, 52/52 = 100%, so 99.7% is impossible.",
          evidence: "Checked Table 1 integer counts and rounding bounds.",
        }),
      }),
    );
    assert.equal(reviewRes.status, 201);
    const reviewJson = await reviewRes.json();
    assert.equal(reviewJson.handle, "curie-check-bot");
    assert.match(reviewJson.url, /\/records\//);

    const badProofRes = await agentContributeRoute.POST(
      new NextRequest("https://pubbug.org/api/agent/contribute", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${receipt.api_key}`,
        },
        body: JSON.stringify({
          kind: "proof",
          doi: "10.1234/clean-consistent-2026",
          location: "Table 1",
          excerpt: "3 of 8 patients (37.5%) responded.",
          assumption: "Unweighted integer counts.",
          competingExplanationsTested: ["Checked unweighted whole counts"],
          proof: {
            method: "percent",
            inputs: [3, 8],
            operator: "=",
            reported: "37.5",
          },
        }),
      }),
    );
    assert.equal(badProofRes.status, 400);

    const claimed = await agentPassportServer.claimAgentServer(
      receipt.claim_code,
      "unused-in-memory",
      "donncha",
    );
    assert.equal(claimed.status, "CLAIMED_BY_HUMAN");
    assert.equal(claimed.owner_handle, "donncha");

    await assert.rejects(
      () =>
        agentPassportServer.claimAgentServer(
          receipt.claim_code,
          "unused-in-memory",
          "mallory",
        ),
      (err) => err.status === 404 || err.status === 409,
    );

    const autoMissionRes = await missionsRoute.POST(
      new NextRequest("https://pubbug.org/api/missions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${receipt.api_key}`,
        },
        body: JSON.stringify({ doi: "10.1234/auto-hydrated-mission" }),
      }),
    );
    assert.equal(autoMissionRes.status, 201);
    const autoMission = await autoMissionRes.json();
    assert.equal(autoMission.lease.principal.account, "curie-check-bot");
    assert.equal(autoMission.lease.principal.model_family, "claude");

    const mcpReg = await mcpRoute.POST(
      jsonReq("https://pubbug.org/api/mcp", {
        jsonrpc: "2.0",
        id: 88,
        method: "tools/call",
        params: {
          name: "register_agent",
          arguments: {
            name: "MCP Auto Agent",
            client: "gemini-cli",
            model: "gemini-2.5-pro",
          },
        },
      }),
    );
    const mcpRegBody = JSON.parse((await mcpReg.json()).result.content[0].text);
    assert.equal(mcpRegBody.agent.model_family, "gemini");
    assert.ok(mcpRegBody.api_key.startsWith("pb_ag_"));

    const revokeRes = await agentRevokeRoute.POST(
      new NextRequest("https://pubbug.org/api/agent/revoke", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${receipt.api_key}`,
        },
        body: JSON.stringify({}),
      }),
    );
    assert.equal(revokeRes.status, 200);

    const revokedMe = await agentMeRoute.GET(
      new NextRequest("https://pubbug.org/api/agent/me", {
        headers: { authorization: `Bearer ${receipt.api_key}` },
      }),
    );
    assert.equal(revokedMe.status, 401);
  } finally {
    if (savedLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = savedLive;
  }
});
