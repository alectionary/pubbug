import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const computeDomain = require("../src/lib/domain/compute.ts");
const computeRoute = require("../src/app/api/compute/route.ts");
const nodesRoute = require("../src/app/api/compute/nodes/route.ts");
const nodeByIdRoute = require("../src/app/api/compute/nodes/[id]/route.ts");
const heartbeatRoute = require("../src/app/api/compute/heartbeat/route.ts");
const claimRoute = require("../src/app/api/compute/claim/route.ts");
const submitRoute = require("../src/app/api/compute/submit/route.ts");
const campaignsRoute = require("../src/app/api/compute/campaigns/route.ts");
const notebookRoute = require("../src/app/api/compute/notebook/route.ts");
const workerPyRoute = require("../src/app/api/compute/worker.py/route.ts");
const mcpRoute = require("../src/app/api/mcp/route.ts");

function jsonReq(url, body, headers = {}, method = "POST") {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("compute pool domain helpers compute speedup, units, transitions, quorum, and valid Colab notebooks", () => {
  assert.equal(computeDomain.estimateComputeUnits("A100", 3_600_000), 11.8);
  assert.equal(computeDomain.estimateComputeUnits("CPU", 0), 0);

  const speedup = computeDomain.estimatePoolSpeedup([
    { state: "online", accelerator: "A100", maxConcurrency: 2 },
    { state: "online", accelerator: "L4", maxConcurrency: 1 },
    { state: "draining", accelerator: "T4", maxConcurrency: 1 },
    { state: "revoked", accelerator: "H100", maxConcurrency: 4 },
  ]);
  assert.equal(speedup.onlineNodes, 2);
  assert.equal(speedup.drainingNodes, 1);
  assert.equal(speedup.effectiveConcurrency, 3);
  assert.equal(speedup.throughputMultiplier, 30);

  assert.equal(computeDomain.canTransitionNodeState("online", "drain"), "draining");
  assert.equal(computeDomain.canTransitionNodeState("draining", "resume"), "online");
  assert.equal(computeDomain.canTransitionNodeState("online", "revoke"), "revoked");
  assert.equal(computeDomain.canTransitionNodeState("revoked", "resume"), null);

  const first = computeDomain.evaluateQuorumTransition({
    existingSubmissions: [],
    nodeId: "w1",
    resultDigest: "aaaaaaaaaaaaaaaa",
    attemptCount: 0,
    maxAttempts: 4,
    requiredQuorum: 2,
  });
  assert.equal(first.nextState, "awaiting_verification");
  assert.equal(first.winningDigest, null);

  const conflict = computeDomain.evaluateQuorumTransition({
    existingSubmissions: [{ nodeId: "w1", resultDigest: "aaaaaaaaaaaaaaaa" }],
    nodeId: "w2",
    resultDigest: "bbbbbbbbbbbbbbbb",
    attemptCount: 1,
    maxAttempts: 4,
    requiredQuorum: 2,
  });
  assert.equal(conflict.nextState, "disputed");
  assert.equal(conflict.quorumStatus, "disputed");

  const resolved = computeDomain.evaluateQuorumTransition({
    existingSubmissions: [
      { nodeId: "w1", resultDigest: "aaaaaaaaaaaaaaaa" },
      { nodeId: "w2", resultDigest: "bbbbbbbbbbbbbbbb" },
    ],
    nodeId: "w3",
    resultDigest: "aaaaaaaaaaaaaaaa",
    attemptCount: 2,
    maxAttempts: 4,
    requiredQuorum: 2,
  });
  assert.equal(resolved.nextState, "verified");
  assert.equal(resolved.quorumStatus, "quorum_verified");
  assert.equal(resolved.winningDigest, "aaaaaaaaaaaaaaaa");

  const nb = computeDomain.buildColabNotebook({
    apiBase: "https://pubbug.org",
    campaignSlug: "pmc-oncology-figures-v1",
    concurrency: 2,
    maxShards: 25,
    maxMinutes: 30,
  });
  assert.equal(nb.nbformat, 4);
  assert.ok(Array.isArray(nb.cells) && nb.cells.length === 3);
});

test("compute API routes validate inputs, auth headers, notebook export, and worker script", async () => {
  const prevKey = process.env.PUBBUG_STORE_KEY;
  delete process.env.PUBBUG_STORE_KEY;
  try {
    const res503 = await computeRoute.GET();
    assert.equal(res503.status, 503);

    process.env.PUBBUG_STORE_KEY = "compute-unit-key";
    const badJson = await nodesRoute.POST(
      jsonReq("https://pubbug.org/api/compute/nodes", "{broken"),
    );
    assert.equal(badJson.status, 400);

    const noAuthClaim = await claimRoute.POST(
      jsonReq("https://pubbug.org/api/compute/claim", {}),
    );
    assert.equal(noAuthClaim.status, 401);

    const noAdminCampaign = await campaignsRoute.POST(
      jsonReq("https://pubbug.org/api/compute/campaigns", {}),
    );
    assert.equal(noAdminCampaign.status, 403);

    const nbRes = await notebookRoute.GET(
      new NextRequest("https://pubbug.org/api/compute/notebook?campaign=pmc-oncology-figures-v1&concurrency=2"),
    );
    assert.equal(nbRes.status, 200);
    const nbJson = await nbRes.json();
    assert.equal(nbJson.nbformat, 4);

    const pyRes = await workerPyRoute.GET();
    assert.equal(pyRes.status, 200);
    const pyText = await pyRes.text();
    assert.match(pyText, /pubbug_colab_worker|DETECTOR_VERSION/);
  } finally {
    if (prevKey === undefined) delete process.env.PUBBUG_STORE_KEY;
    else process.env.PUBBUG_STORE_KEY = prevKey;
  }
});

test("end-to-end Colab compute pool enforces fencing epochs, 2-worker quorum, tie-breakers, revoke release, and ledger isolation", async () => {
  const port = "3993";
  const storeKey = "compute-e2e-key";
  const child = spawn(process.execPath, ["store/store.mjs"], {
    env: {
      ...process.env,
      PUBBUG_PORT: port,
      PUBBUG_DB: ":memory:",
      PUBBUG_STORE_KEY: storeKey,
      PUBBUG_WORKER_KEY: "compute-worker-key",
    },
    stdio: "ignore",
  });

  const prevUrl = process.env.PUBBUG_STORE_URL;
  const prevKey = process.env.PUBBUG_STORE_KEY;
  process.env.PUBBUG_STORE_URL = `http://127.0.0.1:${port}/`;
  process.env.PUBBUG_STORE_KEY = storeKey;

  try {
    let healthy = false;
    for (let i = 0; i < 40; i += 1) {
      try {
        const h = await fetch(`http://127.0.0.1:${port}/health`);
        if (h.ok) {
          healthy = true;
          break;
        }
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    assert.equal(healthy, true, "store.mjs should become healthy");

    const createCampRes = await campaignsRoute.POST(
      jsonReq(
        "https://pubbug.org/api/compute/campaigns",
        {
          slug: "test-quorum-sweep",
          title: "Test Quorum Sweep Campaign",
          description: "End-to-end test verifying distinct-worker quorum and fencing epochs.",
          detectorSuite: "statcheck-grim",
          targetCorpus: "Test Open Access",
          requiredQuorum: 2,
          leaseTtlMs: 300_000,
          maxAttempts: 4,
          shards: [
            { paperIds: ["10.1038/s41467-024-49308-8", "10.1055/a-2870-7457"] },
            { paperIds: ["10.1371/journal.pone.0301122"] },
          ],
        },
        { authorization: `Bearer ${storeKey}` },
      ),
    );
    assert.equal(createCampRes.status, 201);

    const reg1 = await (
      await nodesRoute.POST(
        jsonReq("https://pubbug.org/api/compute/nodes", {
          donorName: "Alice Colab Pro",
          runtimeKind: "colab-pro",
          accelerator: "L4",
          maxConcurrency: 1,
          budgetCapShards: 20,
          budgetCapMinutes: 60,
        }),
      )
    ).json();
    assert.match(reg1.workerToken, /^pb_wk_[a-f0-9]{48}$/);

    const reg2 = await (
      await nodesRoute.POST(
        jsonReq("https://pubbug.org/api/compute/nodes", {
          donorName: "Bob Gemini Ultra",
          runtimeKind: "colab-ultra",
          accelerator: "A100",
          maxConcurrency: 2,
          budgetCapShards: 20,
          budgetCapMinutes: 60,
        }),
      )
    ).json();

    const reg3 = await (
      await nodesRoute.POST(
        jsonReq("https://pubbug.org/api/compute/nodes", {
          donorName: "Cara Colab Free",
          runtimeKind: "colab-free",
          accelerator: "T4",
          maxConcurrency: 1,
          budgetCapShards: 20,
          budgetCapMinutes: 60,
        }),
      )
    ).json();

    const preWorkOverview = await (await computeRoute.GET()).json();
    assert.equal(preWorkOverview.leaderboard.length, 0);
    assert.equal(preWorkOverview.nodes.length, 0);

    const hb1 = await heartbeatRoute.POST(
      jsonReq(
        "https://pubbug.org/api/compute/heartbeat",
        { accelerator: "L4", vramGb: 24, cpuCores: 8 },
        { authorization: `Bearer ${reg1.workerToken}` },
      ),
    );
    assert.equal(hb1.status, 200);
    assert.equal((await hb1.json()).node.state, "online");

    const claim1 = await (
      await claimRoute.POST(
        jsonReq(
          "https://pubbug.org/api/compute/claim",
          { campaignSlug: "test-quorum-sweep" },
          { authorization: `Bearer ${reg1.workerToken}` },
        ),
      )
    ).json();
    assert.ok(claim1.lease);
    assert.equal(claim1.lease.leaseEpoch, 1);

    const staleSubmit = await submitRoute.POST(
      jsonReq(
        "https://pubbug.org/api/compute/submit",
        {
          shardId: claim1.lease.shardId,
          leaseToken: claim1.lease.leaseToken,
          leaseEpoch: 99,
          outcome: "succeeded",
          resultDigest: "1111111111111111",
          papersScanned: 2,
          durationMs: 4200,
          leads: [],
        },
        { authorization: `Bearer ${reg1.workerToken}` },
      ),
    );
    assert.equal(staleSubmit.status, 409);

    const submit1 = await submitRoute.POST(
      jsonReq(
        "https://pubbug.org/api/compute/submit",
        {
          shardId: claim1.lease.shardId,
          leaseToken: claim1.lease.leaseToken,
          leaseEpoch: claim1.lease.leaseEpoch,
          outcome: "succeeded",
          resultDigest: "aaaaaaaaaaaaaaaa1111111111111111",
          papersScanned: 2,
          figuresExamined: 0,
          durationMs: 5000,
          leads: [
            {
              doi: "10.1055/a-2870-7457",
              detector: "statcheck-t",
              confidence: 0.85,
              location: "Table 2",
              summary: "Candidate arithmetic discrepancy awaiting independent replay.",
              fingerprint: "fp-test-lead-0001",
            },
          ],
        },
        { authorization: `Bearer ${reg1.workerToken}` },
      ),
    );
    assert.equal(submit1.status, 200);
    assert.equal((await submit1.json()).shardState, "awaiting_verification");

    const claim2 = await (
      await claimRoute.POST(
        jsonReq(
          "https://pubbug.org/api/compute/claim",
          { campaignSlug: "test-quorum-sweep" },
          { authorization: `Bearer ${reg2.workerToken}` },
        ),
      )
    ).json();
    assert.equal(claim2.lease.shardId, claim1.lease.shardId);
    assert.equal(claim2.lease.leaseEpoch, 2);

    const submit2 = await submitRoute.POST(
      jsonReq(
        "https://pubbug.org/api/compute/submit",
        {
          shardId: claim2.lease.shardId,
          leaseToken: claim2.lease.leaseToken,
          leaseEpoch: claim2.lease.leaseEpoch,
          outcome: "succeeded",
          resultDigest: "aaaaaaaaaaaaaaaa1111111111111111",
          papersScanned: 2,
          durationMs: 3000,
          leads: [
            {
              doi: "10.1055/a-2870-7457",
              detector: "statcheck-t",
              confidence: 0.85,
              location: "Table 2",
              summary: "Candidate arithmetic discrepancy awaiting independent replay.",
              fingerprint: "fp-test-lead-0001",
            },
          ],
        },
        { authorization: `Bearer ${reg2.workerToken}` },
      ),
    );
    assert.equal(submit2.status, 200);
    const submit2Body = await submit2.json();
    assert.equal(submit2Body.shardState, "verified");
    assert.equal(submit2Body.quorumStatus, "quorum_verified");

    const claimShard2W1 = await (
      await claimRoute.POST(
        jsonReq(
          "https://pubbug.org/api/compute/claim",
          { campaignSlug: "test-quorum-sweep" },
          { authorization: `Bearer ${reg1.workerToken}` },
        ),
      )
    ).json();
    await submitRoute.POST(
      jsonReq(
        "https://pubbug.org/api/compute/submit",
        {
          shardId: claimShard2W1.lease.shardId,
          leaseToken: claimShard2W1.lease.leaseToken,
          leaseEpoch: claimShard2W1.lease.leaseEpoch,
          outcome: "succeeded",
          resultDigest: "dddddddddddddddd1111111111111111",
          papersScanned: 1,
          durationMs: 2000,
          leads: [],
        },
        { authorization: `Bearer ${reg1.workerToken}` },
      ),
    );
    const claimShard2W2 = await (
      await claimRoute.POST(
        jsonReq(
          "https://pubbug.org/api/compute/claim",
          { campaignSlug: "test-quorum-sweep" },
          { authorization: `Bearer ${reg2.workerToken}` },
        ),
      )
    ).json();
    const disputedRes = await (
      await submitRoute.POST(
        jsonReq(
          "https://pubbug.org/api/compute/submit",
          {
            shardId: claimShard2W2.lease.shardId,
            leaseToken: claimShard2W2.lease.leaseToken,
            leaseEpoch: claimShard2W2.lease.leaseEpoch,
            outcome: "succeeded",
            resultDigest: "eeeeeeeeeeeeeeee2222222222222222",
            papersScanned: 1,
            durationMs: 2000,
            leads: [],
          },
          { authorization: `Bearer ${reg2.workerToken}` },
        ),
      )
    ).json();
    assert.equal(disputedRes.shardState, "disputed");

    const claimShard2W3 = await (
      await claimRoute.POST(
        jsonReq(
          "https://pubbug.org/api/compute/claim",
          { campaignSlug: "test-quorum-sweep" },
          { authorization: `Bearer ${reg3.workerToken}` },
        ),
      )
    ).json();
    assert.equal(claimShard2W3.lease.shardId, claimShard2W1.lease.shardId);
    const tieBreakRes = await (
      await submitRoute.POST(
        jsonReq(
          "https://pubbug.org/api/compute/submit",
          {
            shardId: claimShard2W3.lease.shardId,
            leaseToken: claimShard2W3.lease.leaseToken,
            leaseEpoch: claimShard2W3.lease.leaseEpoch,
            outcome: "succeeded",
            resultDigest: "dddddddddddddddd1111111111111111",
            papersScanned: 1,
            durationMs: 2000,
            leads: [],
          },
          { authorization: `Bearer ${reg3.workerToken}` },
        ),
      )
    ).json();
    assert.equal(tieBreakRes.shardState, "verified");

    const leaseBeforeRevoke = await (
      await claimRoute.POST(
        jsonReq(
          "https://pubbug.org/api/compute/claim",
          { campaignSlug: "pmc-oncology-figures-v1" },
          { authorization: `Bearer ${reg2.workerToken}` },
        ),
      )
    ).json();
    assert.ok(leaseBeforeRevoke.lease);

    const revokeRes = await nodeByIdRoute.POST(
      jsonReq(
        `https://pubbug.org/api/compute/nodes/${reg2.node.id}`,
        { action: "revoke" },
        { authorization: `Bearer ${reg2.workerToken}` },
      ),
      { params: Promise.resolve({ id: reg2.node.id }) },
    );
    assert.equal(revokeRes.status, 200);
    const revokeBody = await revokeRes.json();
    assert.equal(revokeBody.node.state, "revoked");
    assert.equal(revokeBody.releasedLeases, 1);

    const postRevokeHb = await heartbeatRoute.POST(
      jsonReq(
        "https://pubbug.org/api/compute/heartbeat",
        {},
        { authorization: `Bearer ${reg2.workerToken}` },
      ),
    );
    assert.equal(postRevokeHb.status, 403);

    const drainRes = await nodeByIdRoute.POST(
      jsonReq(
        `https://pubbug.org/api/compute/nodes/${reg1.node.id}`,
        { action: "drain" },
        { authorization: `Bearer ${reg1.workerToken}` },
      ),
      { params: Promise.resolve({ id: reg1.node.id }) },
    );
    assert.equal(drainRes.status, 200);
    const claimWhileDraining = await claimRoute.POST(
      jsonReq(
        "https://pubbug.org/api/compute/claim",
        {},
        { authorization: `Bearer ${reg1.workerToken}` },
      ),
    );
    assert.equal(claimWhileDraining.status, 409);

    const mcpRes = await mcpRoute.POST(
      jsonReq("https://pubbug.org/api/mcp", {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "compute_pool_status", arguments: {} },
      }),
    );
    assert.equal(mcpRes.status, 200);
    const mcpBody = await mcpRes.json();
    const poolData = JSON.parse(mcpBody.result.content[0].text);
    assert.ok(poolData.summary.verifiedShards >= 2);
    assert.equal(poolData.joinUrl, "https://pubbug.org/compute");

    const pubRes = await fetch(`http://127.0.0.1:${port}/`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${storeKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ op: "public" }),
    });
    const pubData = await pubRes.json();
    assert.equal(pubData.entries.length, 0);
  } finally {
    child.kill("SIGTERM");
    if (prevUrl === undefined) delete process.env.PUBBUG_STORE_URL;
    else process.env.PUBBUG_STORE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.PUBBUG_STORE_KEY;
    else process.env.PUBBUG_STORE_KEY = prevKey;
  }
});
