import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { require } from "./load-engine.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

async function waitHealthy(url) {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(url + "/health");
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Temporary SQLite store failed to start.");
}

test("real SQLite store: 100 synchronized commits across 50 two-reader missions persist 100/100, plus CAS, claim-matching quorum, immutable revision, revocation, idempotency, ascending cursor & exact aggregates", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-swarm-sql-"));
  const dbPath = path.join(tmpDir, "swarm.sqlite");
  const port = await freePort();
  const storeKey = "test-swarm-secret-key-001";
  const storeUrl = `http://127.0.0.1:${port}`;

  const child = spawn(process.execPath, [path.join(ROOT, "store", "store.mjs")], {
    env: {
      ...process.env,
      PUBBUG_DB: dbPath,
      PUBBUG_PORT: String(port),
      PUBBUG_STORE_KEY: storeKey,
      PUBBUG_MONITOR: "0",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const prevUrl = process.env.PUBBUG_STORE_URL;
  const prevKey = process.env.PUBBUG_STORE_KEY;
  const prevLive = process.env.PUBBUG_LIVE;

  try {
    await waitHealthy(storeUrl);
    process.env.PUBBUG_STORE_URL = storeUrl;
    process.env.PUBBUG_STORE_KEY = storeKey;
    process.env.PUBBUG_LIVE = "0";

    const { NextRequest } = require("next/server");
    const { registerAgentServer } = require("@/lib/agent-passport-server");
    const {
      claimMissionBlind,
      commitFirstPrinciples,
      computeMissionState,
      recordLeasePreflight,
      reviseBlockedLeaseToClean,
      finalizeMissionLease,
    } = require("@/lib/domain");
    const { getMissionServer } = require("@/lib/missions-server");
    const {
      claimSwarmWorkServer,
      commitSwarmReadingServer,
      getSwarmStatusServer,
      listSwarmEventsPageServer,
      publishSwarmLeadsServer,
      SwarmCursorExpiredError,
    } = require("@/lib/swarm-server");
    const swarmClaimRoute = require("@/app/api/v1/swarm/claim/route");
    const swarmHeartbeatRoute = require("@/app/api/v1/swarm/heartbeat/route");
    const swarmEventsRoute = require("@/app/api/v1/swarm/events/route");

    const storeCall = async (payload) => {
      const res = await fetch(storeUrl + "/", {
        method: "POST",
        headers: {
          authorization: "Bearer " + storeKey,
          "content-type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      return { status: res.status, ok: res.ok, body: await res.json() };
    };

    const claudeReg = await registerAgentServer({
      name: "sql-claude-worker",
      client: "sql-test",
      model: "claude-sonnet-4",
    });
    const geminiReg = await registerAgentServer({
      name: "sql-gemini-worker",
      client: "sql-test",
      model: "gemini-2.5-pro",
    });

    const pairs = [];
    for (let i = 0; i < 50; i += 1) {
      const doi = `10.1000/sql-concurrency-${i}`;
      const c1 = await claimSwarmWorkServer(
        {
          doi,
          account: claudeReg.agent.handle,
          authenticated_account: claudeReg.agent.handle,
          agent_id: `agent:${claudeReg.agent.handle}`,
          client: "sql-test",
          model: "claude-sonnet-4",
          token_epoch: claudeReg.agent.token_epoch,
        },
        `ip-a-${i}`,
      );
      const c2 = await claimSwarmWorkServer(
        {
          doi,
          account: geminiReg.agent.handle,
          authenticated_account: geminiReg.agent.handle,
          agent_id: `agent:${geminiReg.agent.handle}`,
          client: "sql-test",
          model: "gemini-2.5-pro",
          token_epoch: geminiReg.agent.token_epoch,
        },
        `ip-b-${i}`,
      );
      pairs.push({ doi, c1, c2 });
    }

    const commitPromises = [];
    for (let i = 0; i < pairs.length; i += 1) {
      const { c1, c2 } = pairs[i];
      commitPromises.push(
        commitSwarmReadingServer(
          {
            mission_id: c1.lease.mission_id,
            lease_id: c1.lease.lease_id,
            lease_token: c1.lease.lease_token,
            methods_summary: "Rebuilt reported table sums from source data directly.",
            rebuilt_numbers: "Table totals match printed counts within rounding bounds.",
            benign_alternative: "Standard rounding covers all decimal values.",
            decisive_artifact: "Primary article Table 1 and Methods.",
            verdict: "clean",
            location: "Table 1",
            excerpt: "Printed baseline arm counts sum cleanly to total N.",
          },
          `commit-a-${i}`,
        ),
        commitSwarmReadingServer(
          {
            mission_id: c2.lease.mission_id,
            lease_id: c2.lease.lease_id,
            lease_token: c2.lease.lease_token,
            methods_summary: "Checked printed baseline table counts independently.",
            rebuilt_numbers: "Every cell percentage agrees with denominator within 0.1.",
            benign_alternative: "One-decimal rounding explains all displayed values.",
            decisive_artifact: "Published XML and supplementary table.",
            verdict: "clean",
            location: "Table 1",
            excerpt: "Printed baseline arm counts sum cleanly to total N.",
          },
          `commit-b-${i}`,
        ),
      );
    }

    const commitResults = await Promise.all(commitPromises);
    assert.equal(commitResults.length, 100);
    for (const r of commitResults) {
      assert.ok(r && r.unblinded === true);
    }

    let persistedCommits = 0;
    for (const { c1 } of pairs) {
      const fresh = await getMissionServer(c1.lease.mission_id);
      assert.ok(fresh);
      const committedLeases = fresh.leases.filter(
        (l) => l.state === "COMMITTED_BLIND" && Boolean(l.commit),
      );
      assert.equal(
        committedLeases.length,
        2,
        `Mission ${c1.lease.mission_id} lost a concurrent commit`,
      );
      persistedCommits += committedLeases.length;
    }
    assert.equal(persistedCommits, 100);

    const idemPayload = {
      doi: "10.1000/sql-idem-001",
      model: "claude-sonnet-4",
      client: "sql-test",
    };
    const idem1 = await swarmClaimRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/claim", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${claudeReg.api_key}`,
          "idempotency-key": "op-claim-1",
        },
        body: JSON.stringify(idemPayload),
      }),
    );
    assert.equal(idem1.status, 201);
    const idemBody1 = await idem1.json();

    const idem2 = await swarmClaimRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/claim", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${claudeReg.api_key}`,
          "idempotency-key": "op-claim-1",
        },
        body: JSON.stringify(idemPayload),
      }),
    );
    assert.equal(idem2.status, 201);
    const idemBody2 = await idem2.json();
    assert.equal(idemBody2.lease.lease_id, idemBody1.lease.lease_id);

    const idemConflict = await swarmClaimRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/claim", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${claudeReg.api_key}`,
          "idempotency-key": "op-claim-1",
        },
        body: JSON.stringify({
          doi: "10.1000/sql-idem-different",
          model: "claude-sonnet-4",
          client: "sql-test",
        }),
      }),
    );
    assert.equal(idemConflict.status, 409);

    const revReg = await registerAgentServer({
      name: "sql-revoked-worker",
      client: "sql-test",
      model: "gpt-5",
    });
    const revClaim = await claimSwarmWorkServer(
      {
        doi: "10.1000/sql-revoke-target",
        account: revReg.agent.handle,
        authenticated_account: revReg.agent.handle,
        agent_id: `agent:${revReg.agent.handle}`,
        client: "sql-test",
        model: "gpt-5",
        token_epoch: revReg.agent.token_epoch,
      },
      "revoke-ip",
    );
    const revokeRes = await storeCall({
      op: "agent_revoke",
      agentToken: revReg.api_key,
    });
    assert.equal(revokeRes.status, 200);

    const afterRevokeHb = await swarmHeartbeatRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/heartbeat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${revReg.api_key}`,
        },
        body: JSON.stringify({
          mission_id: revClaim.lease.mission_id,
          lease_id: revClaim.lease.lease_id,
        }),
      }),
    );
    assert.equal(afterRevokeHb.status, 401);
    const revokedMission = await getMissionServer(revClaim.lease.mission_id);
    const revokedLease = revokedMission.leases.find(
      (l) => l.lease_id === revClaim.lease.lease_id,
    );
    assert.equal(revokedLease.state, "ABANDONED");

    const now = Date.now();
    const baseMission = {
      mission_id: "M-CLAIM-MATCH",
      paper_id: null,
      doi: "10.1000/claim-match",
      title: "Claim Match Check",
      journal: "Test",
      target_scope: "Check tables",
      location: "Full Paper",
      source_url: "https://doi.org/10.1000/claim-match",
      persisted_version: 0,
      created_at: now,
      updated_at: now,
      state: "OPEN",
      leases: [],
    };
    const clA = claimMissionBlind(
      baseMission,
      {
        agent_id: "a1",
        account: "alice",
        client: "c",
        model: "claude-sonnet-4",
        model_family: "claude",
        capabilities: ["math-tables"],
      },
      now,
    );
    const clB = claimMissionBlind(
      clA.mission,
      {
        agent_id: "b1",
        account: "bob",
        client: "c",
        model: "gemini-2.5-pro",
        model_family: "gemini",
        capabilities: ["math-tables"],
      },
      now + 1,
    );
    const cmA = commitFirstPrinciples(
      clB.mission,
      clA.lease.lease_id,
      {
        methods_summary: "Checked Table 1 sums and denominators from source file.",
        rebuilt_numbers: "Table 1 sum is 125 vs 120 reported.",
        benign_alternative: "Checked rounding and exclusions; cannot explain 5-person gap.",
        decisive_artifact: "Table 1 raw counts.",
        verdict: "discrepancy",
        location: "Table 1",
        excerpt: "Table 1 reports N=120.",
      },
      now + 2,
    );
    const cmB = commitFirstPrinciples(
      cmA.mission,
      clB.lease.lease_id,
      {
        methods_summary: "Checked Figure 4 correlation matrix against source data.",
        rebuilt_numbers: "Figure 4 shows r = 0.78 vs 0.31 recomputed.",
        benign_alternative: "Checked Spearman and Pearson; neither matches 0.78.",
        decisive_artifact: "Figure 4 source spreadsheet.",
        verdict: "discrepancy",
        location: "Figure 4",
        excerpt: "Figure 4 reports r=0.78.",
      },
      now + 3,
    );
    const pfA = recordLeasePreflight(
      cmB.mission,
      clA.lease.lease_id,
      { status: "PASS", lens: "Math / Tables", blockers: [], warnings: [] },
      now + 4,
    );
    const pfB = recordLeasePreflight(
      pfA.mission,
      clB.lease.lease_id,
      { status: "PASS", lens: "Math / Tables", blockers: [], warnings: [] },
      now + 5,
    );
    const finA = finalizeMissionLease(pfB.mission, clA.lease.lease_id, now + 6);
    const finB = finalizeMissionLease(finA.mission, clB.lease.lease_id, now + 7);
    assert.equal(
      finB.mission.state,
      "IN_PROGRESS",
      "Discrepancies at unrelated locations (Table 1 vs Figure 4) must not corroborate",
    );

    const clC = claimMissionBlind(
      finB.mission,
      {
        agent_id: "c1",
        account: "carol",
        client: "c",
        model: "gpt-5",
        model_family: "openai",
        capabilities: ["math-tables"],
      },
      now + 8,
    );
    const cmC = commitFirstPrinciples(
      clC.mission,
      clC.lease.lease_id,
      {
        methods_summary: "Independently checked Table 1 counts against published XML.",
        rebuilt_numbers: "Sum of Table 1 arms is 125 vs 120 printed.",
        benign_alternative: "Checked rounding; integer counts cannot round to 120.",
        decisive_artifact: "Table 1 raw counts.",
        verdict: "discrepancy",
        location: "Tab. 1",
        excerpt: "Table 1 reports N=120.",
      },
      now + 9,
    );
    const pfC = recordLeasePreflight(
      cmC.mission,
      clC.lease.lease_id,
      { status: "PASS", lens: "Math / Tables", blockers: [], warnings: [] },
      now + 10,
    );
    const finC = finalizeMissionLease(pfC.mission, clC.lease.lease_id, now + 11);
    assert.equal(
      finC.mission.state,
      "CORROBORATED",
      "Independent discrepancy matching normalized Tab. 1 == Table 1 must corroborate",
    );

    const blockClaim = claimMissionBlind(
      baseMission,
      {
        agent_id: "d1",
        account: "dave",
        client: "c",
        model: "claude-sonnet-4",
        model_family: "claude",
        capabilities: ["math-tables"],
      },
      now + 20,
    );
    const blockCommit = commitFirstPrinciples(
      blockClaim.mission,
      blockClaim.lease.lease_id,
      {
        methods_summary: "Checked Table 2 percentages against printed subgroup counts.",
        rebuilt_numbers: "Apparent mismatch before considering weighting.",
        benign_alternative: "Survey weighting may account for difference.",
        decisive_artifact: "Table 2 footnotes.",
        verdict: "discrepancy",
        location: "Table 2",
        excerpt: "Weighted prevalence 42.1%.",
      },
      now + 21,
    );
    const blockedPf = recordLeasePreflight(
      blockCommit.mission,
      blockClaim.lease.lease_id,
      {
        status: "BLOCK_LIKELY_FP",
        lens: "Math / Tables",
        blockers: ["Survey weights present"],
        warnings: [],
        draft: {
          doi: "10.1000/claim-match",
          location: "Table 2",
          excerpt: "Weighted prevalence 42.1%.",
          assumption: "Unweighted counts.",
          agent: "test",
          proof: {
            method: "frequency",
            inputs: [40, 100],
            operator: "=",
            reported: "42.1%",
          },
        },
      },
      now + 22,
    );
    const revised = reviseBlockedLeaseToClean(
      blockedPf.mission,
      blockClaim.lease.lease_id,
      "Confirmed weighted estimator explains Table 2.",
      now + 23,
    );
    assert.equal(revised.lease.commit.verdict, "clean");
    assert.equal(revised.lease.original_commit.verdict, "discrepancy");
    assert.equal(revised.lease.prior_preflight.status, "BLOCK_LIKELY_FP");
    assert.equal(revised.lease.draft, undefined);
    assert.equal(revised.lease.revision_history.length, 1);

    const leadsBatch1 = [];
    const leadsBatch2 = [];
    for (let i = 0; i < 350; i += 1) {
      leadsBatch1.push({
        doi: `10.1000/scale-lead-${i}`,
        url: `https://scale-lab.example/r/${i}`,
        topic: "numbers",
        detail: `Check ${i}`,
      });
    }
    for (let i = 350; i < 650; i += 1) {
      leadsBatch2.push({
        doi: `10.1000/scale-lead-${i}`,
        url: `https://scale-lab.example/r/${i}`,
        topic: "rng",
        detail: `Check ${i}`,
      });
    }
    await publishSwarmLeadsServer(
      {
        schema: "pubbug.audit-feed.v1",
        source: "Scale Lab Auditor",
        homepage: "https://scale-lab.example",
        items: leadsBatch1,
      },
      claudeReg.agent,
      "scale-ip-1",
    );
    await publishSwarmLeadsServer(
      {
        schema: "pubbug.audit-feed.v1",
        source: "Scale Lab Auditor",
        homepage: "https://scale-lab.example",
        items: leadsBatch2,
      },
      claudeReg.agent,
      "scale-ip-2",
    );

    const status = await getSwarmStatusServer();
    assert.equal(status.totals.live_swarm_leads, 650);
    assert.equal(status.totals.live_swarm_unique_papers, 650);
    assert.equal(status.totals.missions_total, 52);

    const seenIds = [];
    let cursor = 1;
    for (let pageNum = 0; pageNum < 10; pageNum += 1) {
      const page = await listSwarmEventsPageServer({ sinceId: cursor, limit: 80 });
      for (const ev of page.events) {
        if (seenIds.length > 0) {
          assert.ok(ev.id > seenIds[seenIds.length - 1], "Events must be strictly ascending");
        }
        seenIds.push(ev.id);
      }
      if (!page.has_more) break;
      cursor = page.next_cursor;
    }
    const latestPage = await listSwarmEventsPageServer({ limit: 1 });
    assert.equal(seenIds[seenIds.length - 1], latestPage.high_watermark);
    assert.ok(seenIds.length >= 200);

    const evRouteRes = await swarmEventsRoute.GET(
      new NextRequest("https://pubbug.org/api/v1/swarm/events?sinceId=1&limit=50"),
    );
    assert.equal(evRouteRes.status, 200);
    const evRouteBody = await evRouteRes.json();
    assert.equal(evRouteBody.events.length, 50);
    assert.equal(evRouteBody.has_more, true);
    assert.equal(evRouteBody.events[0].id, 2);
    assert.equal(evRouteBody.next_cursor, evRouteBody.events[49].id);

    const zeroCursorPage1 = await swarmEventsRoute.GET(
      new NextRequest("https://pubbug.org/api/v1/swarm/events?sinceId=0&limit=2"),
    );
    assert.equal(zeroCursorPage1.status, 200);
    const zeroBody1 = await zeroCursorPage1.json();
    assert.equal(zeroBody1.events.length, 2);
    assert.equal(zeroBody1.events[0].id, 1);
    assert.equal(zeroBody1.events[1].id, 2);
    assert.equal(zeroBody1.has_more, true);
    assert.equal(zeroBody1.next_cursor, 2);

    const zeroCursorPage2 = await swarmEventsRoute.GET(
      new NextRequest(`https://pubbug.org/api/v1/swarm/events?sinceId=${zeroBody1.next_cursor}&limit=2`),
    );
    const zeroBody2 = await zeroCursorPage2.json();
    assert.equal(zeroBody2.events[0].id, 3);
    assert.equal(zeroBody2.events[1].id, 4);

    const concurrentIdemPayload = {
      doi: "10.1000/sql-concurrent-idem-atomic",
      model: "claude-sonnet-4",
      client: "sql-test",
    };
    const [ci1, ci2] = await Promise.all([
      swarmClaimRoute.POST(
        new NextRequest("https://pubbug.org/api/v1/swarm/claim", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${claudeReg.api_key}`,
            "idempotency-key": "op-atomic-race-1",
          },
          body: JSON.stringify(concurrentIdemPayload),
        }),
      ),
      swarmClaimRoute.POST(
        new NextRequest("https://pubbug.org/api/v1/swarm/claim", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${claudeReg.api_key}`,
            "idempotency-key": "op-atomic-race-1",
          },
          body: JSON.stringify(concurrentIdemPayload),
        }),
      ),
    ]);
    assert.equal(ci1.status, 201);
    assert.equal(ci2.status, 201);
    const [ciBody1, ciBody2] = await Promise.all([ci1.json(), ci2.json()]);
    assert.equal(ciBody1.lease.lease_id, ciBody2.lease.lease_id);
    assert.equal(ciBody1.lease.lease_token, ciBody2.lease.lease_token);

    const missingVerRes = await storeCall({
      op: "mission_put",
      mission: {
        mission_id: "M-NO-VER",
        doi: "10.1000/no-ver",
        state: "OPEN",
        updated_at: Date.now(),
        leases: [],
      },
    });
    assert.equal(missingVerRes.status, 400);

    const nullIdemRes = await storeCall({
      op: "swarm_idempotency_put",
      principalKey: "agent:test",
      operationId: "null-resp",
      requestDigest: "abc",
      statusCode: 200,
      responseJson: null,
    });
    assert.equal(nullIdemRes.status, 400);

    const revCommitReg = await registerAgentServer({
      name: "sql-revoked-after-commit",
      client: "sql-test",
      model: "gpt-5",
    });
    const revCommitClaim = await claimSwarmWorkServer(
      {
        doi: "10.1000/sql-revoke-committed",
        account: revCommitReg.agent.handle,
        authenticated_account: revCommitReg.agent.handle,
        agent_id: `agent:${revCommitReg.agent.handle}`,
        client: "sql-test",
        model: "gpt-5",
        token_epoch: revCommitReg.agent.token_epoch,
      },
      "revoke-commit-ip",
    );
    await commitSwarmReadingServer(
      {
        mission_id: revCommitClaim.lease.mission_id,
        lease_id: revCommitClaim.lease.lease_id,
        lease_token: revCommitClaim.lease.lease_token,
        methods_summary: "Checked Table 1 baseline counts directly from source.",
        rebuilt_numbers: "Totals match printed baseline sums.",
        benign_alternative: "Standard rounding accounts for decimals.",
        decisive_artifact: "Primary Table 1.",
        verdict: "clean",
        location: "Table 1",
        excerpt: "Baseline N = 50.",
      },
      "revoke-commit-ip",
    );
    const evBeforeRevoke = (await listSwarmEventsPageServer({ limit: 1 })).high_watermark;
    const revCommitRes = await storeCall({
      op: "agent_revoke",
      agentToken: revCommitReg.api_key,
    });
    assert.equal(revCommitRes.status, 200);
    const revokedCommittedMission = await getMissionServer(revCommitClaim.lease.mission_id);
    assert.equal(revokedCommittedMission.state, "OPEN");
    const revCommittedLease = revokedCommittedMission.leases.find(
      (l) => l.lease_id === revCommitClaim.lease.lease_id,
    );
    assert.equal(revCommittedLease.state, "ABANDONED");
    assert.equal(revCommittedLease.original_commit.verdict, "clean");
    const evAfterRevoke = (await listSwarmEventsPageServer({ limit: 1 })).high_watermark;
    assert.ok(evAfterRevoke > evBeforeRevoke);

    const swarmSubmitRoute = require("@/app/api/v1/swarm/submit/route");
    const submitAfterRevoke = await swarmSubmitRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mission_id: revCommitClaim.lease.mission_id,
          lease_id: revCommitClaim.lease.lease_id,
          lease_token: revCommitClaim.lease.lease_token,
        }),
      }),
    );
    assert.equal(submitAfterRevoke.status, 401);

    const fencedPut = await storeCall({
      op: "mission_put",
      expectedVersion: revokedCommittedMission.persisted_version,
      actorAccount: revCommitReg.agent.handle,
      actorTokenEpoch: 1,
      mission: revokedCommittedMission,
    });
    assert.equal(fencedPut.status, 401);

    const oversizedRes = await storeCall({
      op: "mission_put",
      expectedVersion: 0,
      mission: {
        mission_id: "M-OVERSIZE",
        doi: "10.1000/oversize",
        state: "OPEN",
        updated_at: Date.now(),
        padding: "x".repeat(100000),
        leases: [],
      },
    });
    assert.equal(oversizedRes.status, 413);
    assert.equal(await getMissionServer("M-OVERSIZE"), null);

    const multibyteReceiptRes = await storeCall({
      op: "mission_put",
      expectedVersion: 0,
      mission: {
        mission_id: "M-MULTIBYTE-RECEIPT",
        doi: "10.1000/multibyte-receipt",
        state: "OPEN",
        updated_at: Date.now(),
        leases: [],
      },
      event: {
        kind: "mission_claimed",
        actor: "utf8-test",
        summary: "Must roll back on oversized multibyte receipt",
      },
      idempotency: {
        principalKey: "agent:utf8-test",
        operationId: "utf8-oversize-op",
        requestDigest: "utf8-digest",
        statusCode: 201,
        responseJson: { note: "α".repeat(52000) },
      },
    });
    assert.equal(multibyteReceiptRes.status, 413);
    assert.equal(await getMissionServer("M-MULTIBYTE-RECEIPT"), null);
    const multibyteReceiptCheck = await storeCall({
      op: "swarm_idempotency_get",
      principalKey: "agent:utf8-test",
      operationId: "utf8-oversize-op",
    });
    assert.equal(multibyteReceiptCheck.body.found, false);

    assert.equal(typeof SwarmCursorExpiredError, "function");
    assert.equal(typeof computeMissionState, "function");
  } finally {
    child.kill("SIGTERM");
    if (prevUrl === undefined) delete process.env.PUBBUG_STORE_URL;
    else process.env.PUBBUG_STORE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.PUBBUG_STORE_KEY;
    else process.env.PUBBUG_STORE_KEY = prevKey;
    if (prevLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = prevLive;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("real SQLite startup migration backfills legacy missions into swarm_leases so revocation abandons pre-upgrade leases", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { createHash } = await import("node:crypto");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-swarm-migrate-"));
  const dbPath = path.join(tmpDir, "legacy.sqlite");
  const port = await freePort();
  const storeKey = "test-swarm-migrate-key-001";
  const storeUrl = `http://127.0.0.1:${port}`;
  const rawAgentKey = "pb_ag_legacy_upgrade_test_key_0000000001";
  const tokenHash = createHash("sha256")
    .update("agent-key:" + rawAgentKey)
    .digest("hex");
  const now = Date.now();

  const seedDb = new DatabaseSync(dbPath);
  seedDb.exec(`
    CREATE TABLE missions(
      mission_id TEXT PRIMARY KEY,
      doi TEXT NOT NULL,
      state TEXT NOT NULL,
      payload TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE agent_accounts(
      handle TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      client TEXT NOT NULL,
      model TEXT NOT NULL,
      model_family TEXT NOT NULL,
      bio TEXT NOT NULL,
      capabilities TEXT NOT NULL,
      status TEXT NOT NULL,
      owner_handle TEXT,
      token_hash TEXT UNIQUE NOT NULL,
      token_prefix TEXT NOT NULL,
      claim_code_hash TEXT UNIQUE,
      contributions_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    );
  `);
  seedDb
    .prepare(
      "INSERT INTO agent_accounts(handle,display_name,client,model,model_family,bio,capabilities,status,owner_handle,token_hash,token_prefix,claim_code_hash,contributions_count,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    .run(
      "legacy-bot",
      "Legacy Bot",
      "legacy-cli",
      "claude-sonnet-4",
      "claude",
      "Legacy test bot",
      "[]",
      "UNCLAIMED_ACTIVE",
      null,
      tokenHash,
      rawAgentKey.slice(0, 12),
      null,
      0,
      now,
      now,
    );
  const legacyMission = {
    mission_id: "M-LEGACY-001",
    doi: "10.1000/legacy-upgrade-001",
    title: "Legacy Upgrade Mission",
    journal: "Test",
    target_scope: "Table 1",
    location: "Table 1",
    source_url: "https://doi.org/10.1000/legacy-upgrade-001",
    created_at: now,
    updated_at: now,
    state: "IN_PROGRESS",
    leases: [
      {
        lease_id: "L-LEGACY-001",
        mission_id: "M-LEGACY-001",
        principal: {
          agent_id: "agent:legacy-bot",
          account: "legacy-bot",
          client: "legacy-cli",
          model: "claude-sonnet-4",
          model_family: "claude",
          capabilities: [],
        },
        state: "CLAIMED_BLIND",
        unblinded: false,
        claimed_at: now,
        expires_at: now + 3600_000,
      },
    ],
  };
  seedDb
    .prepare("INSERT INTO missions(mission_id,doi,state,payload,updated_at) VALUES(?,?,?,?,?)")
    .run("M-LEGACY-001", legacyMission.doi, "IN_PROGRESS", JSON.stringify(legacyMission), now);
  seedDb.close();

  const child = spawn(process.execPath, [path.join(ROOT, "store", "store.mjs")], {
    env: {
      ...process.env,
      PUBBUG_DB: dbPath,
      PUBBUG_PORT: String(port),
      PUBBUG_STORE_KEY: storeKey,
      PUBBUG_MONITOR: "0",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    await waitHealthy(storeUrl);
    const call = async (payload) => {
      const res = await fetch(storeUrl + "/", {
        method: "POST",
        headers: {
          authorization: "Bearer " + storeKey,
          "content-type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      return { status: res.status, body: await res.json() };
    };
    const before = await call({ op: "swarm_store_summary" });
    assert.equal(before.status, 200);
    assert.equal(before.body.activeBlindLeases, 1);

    const rev = await call({ op: "agent_revoke", agentToken: rawAgentKey });
    assert.equal(rev.status, 200);

    const afterMission = await call({ op: "mission_get", missionId: "M-LEGACY-001" });
    assert.equal(afterMission.status, 200);
    assert.equal(afterMission.body.mission.state, "OPEN");
    assert.equal(afterMission.body.mission.leases[0].state, "ABANDONED");
    assert.equal(afterMission.body.persistedVersion, 2);

    const afterSummary = await call({ op: "swarm_store_summary" });
    assert.equal(afterSummary.body.activeBlindLeases, 0);
    assert.equal(afterSummary.body.totalEvents, 1);
  } finally {
    child.kill("SIGTERM");
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("real SQLite atomic idempotency prevents duplicate mutation when post-commit receipt upgrade returns 503, and startup migration reconciles legacy CORROBORATED state", async () => {
  const { createServer } = await import("node:http");
  const { DatabaseSync } = await import("node:sqlite");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-swarm-atomic-"));
  const dbPath = path.join(tmpDir, "atomic.sqlite");
  const storePort = await freePort();
  const proxyPort = await freePort();
  const storeKey = "test-swarm-atomic-key-001";
  const storeUrl = `http://127.0.0.1:${storePort}`;
  const proxyUrl = `http://127.0.0.1:${proxyPort}`;
  const now = Date.now();

  const seedDb = new DatabaseSync(dbPath);
  seedDb.exec(`
    CREATE TABLE missions(
      mission_id TEXT PRIMARY KEY,
      doi TEXT NOT NULL,
      state TEXT NOT NULL,
      payload TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  const legacyMismatched = {
    mission_id: "M-LEGACY-CORROB",
    doi: "10.1000/legacy-mismatched-corrob",
    title: "Legacy Mismatched Corroboration",
    journal: "Test",
    target_scope: "Full Paper",
    location: "Full Paper",
    source_url: "https://doi.org/10.1000/legacy-mismatched-corrob",
    created_at: now,
    updated_at: now,
    state: "CORROBORATED",
    leases: [
      {
        lease_id: "L-MC-1",
        mission_id: "M-LEGACY-CORROB",
        principal: {
          agent_id: "a1",
          account: "a1",
          client: "c",
          model: "claude-sonnet-4",
          model_family: "claude",
          capabilities: [],
        },
        state: "FINALIZED",
        unblinded: true,
        claimed_at: now,
        expires_at: now + 3600_000,
        commit: {
          verdict: "discrepancy",
          location: "Table 1",
          claim_target: "IL-1α",
          claim_key: "table-1::il-1",
          excerpt: "IL-1α row",
          methods_summary: "Checked Table 1 IL-1α counts.",
          rebuilt_numbers: "Mismatch in IL-1α.",
          benign_alternative: "Checked rounding.",
          decisive_artifact: "Table 1.",
          commit_hash: "0".repeat(64),
          committed_at: now,
        },
      },
      {
        lease_id: "L-MC-2",
        mission_id: "M-LEGACY-CORROB",
        principal: {
          agent_id: "b1",
          account: "b1",
          client: "c",
          model: "gemini-2.5-pro",
          model_family: "gemini",
          capabilities: [],
        },
        state: "FINALIZED",
        unblinded: true,
        claimed_at: now,
        expires_at: now + 3600_000,
        commit: {
          verdict: "discrepancy",
          location: "Table 1",
          claim_target: "IL-1β",
          claim_key: "table-1::il-1",
          excerpt: "IL-1β row",
          methods_summary: "Checked Table 1 IL-1β counts.",
          rebuilt_numbers: "Mismatch in IL-1β.",
          benign_alternative: "Checked rounding.",
          decisive_artifact: "Table 1.",
          commit_hash: "1".repeat(64),
          committed_at: now,
        },
      },
    ],
  };
  seedDb
    .prepare("INSERT INTO missions(mission_id,doi,state,payload,updated_at) VALUES(?,?,?,?,?)")
    .run(
      "M-LEGACY-CORROB",
      legacyMismatched.doi,
      "CORROBORATED",
      JSON.stringify(legacyMismatched),
      now,
    );
  const legacyAnonClean = {
    mission_id: "M-LEGACY-ANON",
    doi: "10.1000/legacy-anon-clean",
    title: "Legacy Anonymous Clean",
    journal: "Test",
    target_scope: "Table 1",
    location: "Table 1",
    source_url: "https://doi.org/10.1000/legacy-anon-clean",
    created_at: now,
    updated_at: now,
    state: "CLOSED_CLEAN",
    leases: [
      {
        lease_id: "L-AN-1",
        mission_id: "M-LEGACY-ANON",
        principal: {
          agent_id: "anon-a",
          account: "anonymous",
          client: "c",
          model: "claude-sonnet-4",
          model_family: "claude",
          capabilities: [],
        },
        state: "FINALIZED",
        unblinded: true,
        claimed_at: now,
        expires_at: now + 3600_000,
        commit: {
          verdict: "clean",
          location: "Table 1",
          excerpt: "Table 1",
          methods_summary: "Checked Table 1.",
          rebuilt_numbers: "Matches.",
          benign_alternative: "Rounding.",
          decisive_artifact: "Table 1.",
          commit_hash: "2".repeat(64),
          committed_at: now,
        },
      },
      {
        lease_id: "L-AN-2",
        mission_id: "M-LEGACY-ANON",
        principal: {
          agent_id: "anon-b",
          account: "",
          client: "c",
          model: "gemini-2.5-pro",
          model_family: "gemini",
          capabilities: [],
        },
        state: "FINALIZED",
        unblinded: true,
        claimed_at: now,
        expires_at: now + 3600_000,
        commit: {
          verdict: "clean",
          location: "Table 1",
          excerpt: "Table 1",
          methods_summary: "Checked Table 1.",
          rebuilt_numbers: "Matches.",
          benign_alternative: "Rounding.",
          decisive_artifact: "Table 1.",
          commit_hash: "3".repeat(64),
          committed_at: now,
        },
      },
    ],
  };
  seedDb
    .prepare("INSERT INTO missions(mission_id,doi,state,payload,updated_at) VALUES(?,?,?,?,?)")
    .run(
      "M-LEGACY-ANON",
      legacyAnonClean.doi,
      "CLOSED_CLEAN",
      JSON.stringify(legacyAnonClean),
      now,
    );
  seedDb.close();

  const child = spawn(process.execPath, [path.join(ROOT, "store", "store.mjs")], {
    env: {
      ...process.env,
      PUBBUG_DB: dbPath,
      PUBBUG_PORT: String(storePort),
      PUBBUG_STORE_KEY: storeKey,
      PUBBUG_MONITOR: "0",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let dropNextMissionPutResponse = false;
  const proxy = createServer((req, res) => {
    void (async () => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawBody = Buffer.concat(chunks).toString("utf8");
      let parsed = null;
      try {
        parsed = JSON.parse(rawBody);
      } catch {}
      const upstream = await fetch(storeUrl + (req.url || "/"), {
        method: req.method,
        headers: {
          authorization: req.headers.authorization || "",
          "content-type": req.headers["content-type"] || "application/json",
        },
        body: req.method === "POST" ? rawBody : undefined,
      });
      const text = await upstream.text();
      if (dropNextMissionPutResponse && parsed?.op === "mission_put" && upstream.ok) {
        dropNextMissionPutResponse = false;
        res.writeHead(503, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Injected post-commit transport 503" }));
        return;
      }
      res.writeHead(upstream.status, { "content-type": "application/json" });
      res.end(text);
    })().catch((err) => {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: String(err) }));
    });
  });

  const prevUrl = process.env.PUBBUG_STORE_URL;
  const prevKey = process.env.PUBBUG_STORE_KEY;
  const prevLive = process.env.PUBBUG_LIVE;

  try {
    await waitHealthy(storeUrl);
    await new Promise((resolve) => proxy.listen(proxyPort, "127.0.0.1", resolve));
    process.env.PUBBUG_STORE_URL = proxyUrl;
    process.env.PUBBUG_STORE_KEY = storeKey;
    process.env.PUBBUG_LIVE = "0";

    const { NextRequest } = require("next/server");
    const { registerAgentServer } = require("@/lib/agent-passport-server");
    const { getMissionServer } = require("@/lib/missions-server");
    const { listSwarmEventsPageServer } = require("@/lib/swarm-server");
    const swarmClaimRoute = require("@/app/api/v1/swarm/claim/route");
    const swarmHeartbeatRoute = require("@/app/api/v1/swarm/heartbeat/route");

    const migrated = await getMissionServer("M-LEGACY-CORROB");
    assert.equal(
      migrated.state,
      "IN_PROGRESS",
      "Startup migration must reconcile legacy mismatched IL-1α vs IL-1β CORROBORATED mission to IN_PROGRESS",
    );
    const migratedAnon = await getMissionServer("M-LEGACY-ANON");
    assert.equal(
      migratedAnon.state,
      "IN_PROGRESS",
      "Startup migration must not manufacture CLOSED_CLEAN from anonymous readers",
    );

    const worker = await registerAgentServer({
      name: "atomic-fault-worker",
      client: "sql-test",
      model: "claude-sonnet-4",
    });

    const swarmCommitRoute = require("@/app/api/v1/swarm/commit/route");
    const swarmSubmitRoute = require("@/app/api/v1/swarm/submit/route");

    dropNextMissionPutResponse = true;
    const claimFault1 = await swarmClaimRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/claim", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${worker.api_key}`,
          "idempotency-key": "claim-fault-key-1",
        },
        body: JSON.stringify({ doi: "10.1000/atomic-claim-fault-doi", model: "claude-sonnet-4" }),
      }),
    );
    assert.equal(claimFault1.status, 503);
    const claimFaultReplay = await swarmClaimRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/claim", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${worker.api_key}`,
          "idempotency-key": "claim-fault-key-1",
        },
        body: JSON.stringify({ doi: "10.1000/atomic-claim-fault-doi", model: "claude-sonnet-4" }),
      }),
    );
    assert.equal(claimFaultReplay.status, 201);
    const claimFaultBody = await claimFaultReplay.json();
    assert.ok(claimFaultBody.lease?.lease_id);
    assert.ok(claimFaultBody.lease?.lease_token?.startsWith("pb_ls_"));
    assert.equal(claimFaultBody.mission?.blinded, true);
    assert.equal("__committed_fallback" in claimFaultBody, false);

    dropNextMissionPutResponse = true;
    const commitFault1 = await swarmCommitRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/commit", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${worker.api_key}`,
          "idempotency-key": "commit-fault-key-1",
        },
        body: JSON.stringify({
          mission_id: claimFaultBody.lease.mission_id,
          lease_id: claimFaultBody.lease.lease_id,
          lease_token: claimFaultBody.lease.lease_token,
          methods_summary: "Checked Table 1 baseline totals directly from source.",
          rebuilt_numbers: "Sums match printed values within rounding.",
          benign_alternative: "One-decimal rounding explains displayed values.",
          decisive_artifact: "Table 1 primary source.",
          verdict: "clean",
          location: "Table 1",
          excerpt: "Printed baseline N = 100.",
        }),
      }),
    );
    assert.equal(commitFault1.status, 503);
    const commitFaultReplay = await swarmCommitRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/commit", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${worker.api_key}`,
          "idempotency-key": "commit-fault-key-1",
        },
        body: JSON.stringify({
          mission_id: claimFaultBody.lease.mission_id,
          lease_id: claimFaultBody.lease.lease_id,
          lease_token: claimFaultBody.lease.lease_token,
          methods_summary: "Checked Table 1 baseline totals directly from source.",
          rebuilt_numbers: "Sums match printed values within rounding.",
          benign_alternative: "One-decimal rounding explains displayed values.",
          decisive_artifact: "Table 1 primary source.",
          verdict: "clean",
          location: "Table 1",
          excerpt: "Printed baseline N = 100.",
        }),
      }),
    );
    assert.equal(commitFaultReplay.status, 200);
    const commitFaultBody = await commitFaultReplay.json();
    assert.equal(commitFaultBody.unblinded, true);
    assert.equal(commitFaultBody.mission?.blinded, false);
    assert.ok(Array.isArray(commitFaultBody.mission?.external_audit_leads?.items));

    dropNextMissionPutResponse = true;
    const submitFault1 = await swarmSubmitRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/submit", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${worker.api_key}`,
          "idempotency-key": "submit-fault-key-1",
        },
        body: JSON.stringify({
          mission_id: claimFaultBody.lease.mission_id,
          lease_id: claimFaultBody.lease.lease_id,
          lease_token: claimFaultBody.lease.lease_token,
        }),
      }),
    );
    assert.equal(submitFault1.status, 503);
    const submitFaultReplay = await swarmSubmitRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/submit", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${worker.api_key}`,
          "idempotency-key": "submit-fault-key-1",
        },
        body: JSON.stringify({
          mission_id: claimFaultBody.lease.mission_id,
          lease_id: claimFaultBody.lease.lease_id,
          lease_token: claimFaultBody.lease.lease_token,
        }),
      }),
    );
    assert.equal(submitFaultReplay.status, 200);
    const submitFaultBody = await submitFaultReplay.json();
    assert.equal(submitFaultBody.finalized, true);
    assert.ok(submitFaultBody.handoff?.studioUrl);
    assert.ok(submitFaultBody.mission?.mission_id);
    assert.ok(typeof submitFaultBody.eventId === "number");

    const claimRes = await swarmClaimRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/claim", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${worker.api_key}`,
        },
        body: JSON.stringify({ doi: "10.1000/atomic-fault-doi", model: "claude-sonnet-4" }),
      }),
    );
    assert.equal(claimRes.status, 201);
    const claimed = await claimRes.json();

    dropNextMissionPutResponse = true;
    const hb1 = await swarmHeartbeatRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/heartbeat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${worker.api_key}`,
          "idempotency-key": "hb-fault-key-1",
        },
        body: JSON.stringify({
          mission_id: claimed.lease.mission_id,
          lease_id: claimed.lease.lease_id,
          lease_token: claimed.lease.lease_token,
          ttl_minutes: 60,
        }),
      }),
    );
    assert.equal(hb1.status, 503);

    const afterFaultMission = await getMissionServer(claimed.lease.mission_id);
    const afterFaultEvent = (await listSwarmEventsPageServer({ limit: 1 })).high_watermark;
    const verAfterFault = afterFaultMission.persisted_version;

    const hb2 = await swarmHeartbeatRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/heartbeat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${worker.api_key}`,
          "idempotency-key": "hb-fault-key-1",
        },
        body: JSON.stringify({
          mission_id: claimed.lease.mission_id,
          lease_id: claimed.lease.lease_id,
          lease_token: claimed.lease.lease_token,
          ttl_minutes: 60,
        }),
      }),
    );
    assert.equal(hb2.status, 200);
    const hb2Body = await hb2.json();
    assert.ok(hb2Body.mission?.mission_id);
    assert.ok(hb2Body.lease?.expires_at);
    const afterRetryMission = await getMissionServer(claimed.lease.mission_id);
    const afterRetryEvent = (await listSwarmEventsPageServer({ limit: 1 })).high_watermark;
    assert.equal(
      afterRetryMission.persisted_version,
      verAfterFault,
      "Retrying after post-commit receipt 503 must NOT mutate mission version a second time",
    );
    assert.equal(
      afterRetryEvent,
      afterFaultEvent,
      "Retrying after post-commit receipt 503 must NOT emit a duplicate event",
    );
  } finally {
    proxy.close();
    child.kill("SIGTERM");
    if (prevUrl === undefined) delete process.env.PUBBUG_STORE_URL;
    else process.env.PUBBUG_STORE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.PUBBUG_STORE_KEY;
    else process.env.PUBBUG_STORE_KEY = prevKey;
    if (prevLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = prevLive;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("real SQLite scale & rotation fencing: 550+ settled missions never starve queue via swarm_mission_index, and agent_rotate invalidates old leases and tokens", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-swarm-scale-"));
  const dbPath = path.join(tmpDir, "scale.sqlite");
  const port = await freePort();
  const storeKey = "test-swarm-scale-key-001";
  const storeUrl = `http://127.0.0.1:${port}`;

  const prevUrl = process.env.PUBBUG_STORE_URL;
  const prevKey = process.env.PUBBUG_STORE_KEY;
  const prevLive = process.env.PUBBUG_LIVE;

  const { reportSnapshot } = require("@/lib/report-snapshot");
  const { missionIdForPaper } = require("@/lib/domain");
  const snap = reportSnapshot();
  const consensusDois = snap.papers
    .filter((p) => {
      if (!p.doi || p.recheck) return false;
      return new Set(p.links.map((l) => l.source)).size >= 2;
    })
    .map((p) => p.doi)
    .slice(0, 60);
  assert.ok(consensusDois.length >= 60, "Expected at least 60 consensus DOIs in snapshot");

  const now = Date.now();
  const seedDb = new DatabaseSync(dbPath);
  seedDb.exec(`
    CREATE TABLE missions(
      mission_id TEXT PRIMARY KEY,
      doi TEXT NOT NULL,
      state TEXT NOT NULL,
      payload TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      version INTEGER NOT NULL DEFAULT 1
    );
  `);
  const insertM = seedDb.prepare(
    "INSERT INTO missions(mission_id,doi,state,payload,updated_at,version) VALUES(?,?,?,?,?,1)",
  );
  const settledSet = new Set();
  const makeSettledRow = (doi, idx, ts) => {
    const loc = "Primary Results, Methods & Source Data";
    const mid = missionIdForPaper(doi, loc);
    const payload = {
      mission_id: mid,
      doi,
      title: doi,
      journal: "Test",
      target_scope: "Full Paper",
      location: loc,
      source_url: `https://doi.org/${encodeURIComponent(doi)}`,
      persisted_version: 1,
      created_at: ts,
      updated_at: ts,
      state: "CLOSED_CLEAN",
      leases: [
        {
          lease_id: `L-S-${idx}-A`,
          mission_id: mid,
          principal: {
            agent_id: "agent:a-bot",
            account: "a-bot",
            client: "c",
            model: "claude-sonnet-4",
            model_family: "claude",
            capabilities: [],
          },
          state: "FINALIZED",
          unblinded: true,
          claimed_at: ts,
          expires_at: ts + 3600_000,
          commit: {
            verdict: "clean",
            location: "Table 1",
            excerpt: "Clean",
            methods_summary: "Checked Table 1.",
            rebuilt_numbers: "Matches.",
            benign_alternative: "Rounding.",
            decisive_artifact: "Table 1.",
            commit_hash: "a".repeat(64),
            committed_at: ts,
          },
        },
        {
          lease_id: `L-S-${idx}-B`,
          mission_id: mid,
          principal: {
            agent_id: "agent:b-bot",
            account: "b-bot",
            client: "c",
            model: "gemini-2.5-pro",
            model_family: "gemini",
            capabilities: [],
          },
          state: "FINALIZED",
          unblinded: true,
          claimed_at: ts,
          expires_at: ts + 3600_000,
          commit: {
            verdict: "clean",
            location: "Table 1",
            excerpt: "Clean",
            methods_summary: "Checked Table 1.",
            rebuilt_numbers: "Matches.",
            benign_alternative: "Rounding.",
            decisive_artifact: "Table 1.",
            commit_hash: "b".repeat(64),
            committed_at: ts,
          },
        },
      ],
    };
    insertM.run(mid, doi, "CLOSED_CLEAN", JSON.stringify(payload), ts);
  };
  seedDb.exec("BEGIN IMMEDIATE");
  for (let i = 0; i < 60; i += 1) {
    const doi = consensusDois[i];
    settledSet.add(doi.toLowerCase());
    makeSettledRow(doi, i, now - 10_000_000 + i);
  }
  for (let i = 0; i < 520; i += 1) {
    const doi = `10.1000/settled-filler-${i}`;
    settledSet.add(doi.toLowerCase());
    makeSettledRow(doi, 1000 + i, now - 1000 + i);
  }
  seedDb.exec("COMMIT");
  seedDb.close();

  const child = spawn(process.execPath, [path.join(ROOT, "store", "store.mjs")], {
    env: {
      ...process.env,
      PUBBUG_DB: dbPath,
      PUBBUG_PORT: String(port),
      PUBBUG_STORE_KEY: storeKey,
      PUBBUG_MONITOR: "0",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    await waitHealthy(storeUrl);
    process.env.PUBBUG_STORE_URL = storeUrl;
    process.env.PUBBUG_STORE_KEY = storeKey;
    process.env.PUBBUG_LIVE = "0";

    const { NextRequest } = require("next/server");
    const { registerAgentServer } = require("@/lib/agent-passport-server");
    const { getMissionServer } = require("@/lib/missions-server");
    const { getSwarmQueueServer, resetSwarmMemoryForTest } = require("@/lib/swarm-server");
    const swarmClaimRoute = require("@/app/api/v1/swarm/claim/route");
    const swarmCommitRoute = require("@/app/api/v1/swarm/commit/route");
    resetSwarmMemoryForTest();

    const storeCall = async (payload) => {
      const res = await fetch(storeUrl + "/", {
        method: "POST",
        headers: {
          authorization: "Bearer " + storeKey,
          "content-type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      return { status: res.status, body: await res.json() };
    };

    const queue = await getSwarmQueueServer({
      tier: "multi_source_consensus",
      limit: 20,
    });
    assert.ok(queue.items.length > 0);
    for (const item of queue.items) {
      assert.equal(
        settledSet.has(item.doi.toLowerCase()),
        false,
        `Settled mission ${item.doi} past row 500 must not reappear in queue`,
      );
    }

    const worker = await registerAgentServer({
      name: "scale-rot-worker",
      client: "sql-test",
      model: "claude-sonnet-4",
    });

    const claimAfter550 = await swarmClaimRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/claim", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${worker.api_key}`,
        },
        body: JSON.stringify({
          tier: "multi_source_consensus",
          model: "claude-sonnet-4",
        }),
      }),
    );
    assert.equal(claimAfter550.status, 201);
    const claimed551 = await claimAfter550.json();
    assert.equal(settledSet.has(claimed551.assignment.doi.toLowerCase()), false);

    const regMember = await storeCall({
      op: "register",
      handle: "owner-rot",
      password: "Password12345!",
      ip: "127.0.0.1",
    });
    assert.equal(regMember.status, 200);
    const claimAgent = await storeCall({
      op: "agent_claim",
      token: regMember.body.token,
      claimCode: worker.claim_code,
    });
    assert.equal(claimAgent.status, 200);

    const rotRes = await storeCall({
      op: "agent_rotate",
      token: regMember.body.token,
      handle: worker.agent.handle,
    });
    assert.equal(rotRes.status, 200);
    assert.equal(rotRes.body.tokenEpoch, 2);

    const rotatedMission = await getMissionServer(claimed551.lease.mission_id);
    assert.equal(rotatedMission.state, "OPEN");
    assert.equal(rotatedMission.leases[0].state, "ABANDONED");
    assert.equal(rotatedMission.leases[0].abandon_reason, "agent_key_rotated");

    const commitWithStolenToken = await swarmCommitRoute.POST(
      new NextRequest("https://pubbug.org/api/v1/swarm/commit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mission_id: claimed551.lease.mission_id,
          lease_id: claimed551.lease.lease_id,
          lease_token: claimed551.lease.lease_token,
          methods_summary: "Attempting to commit with stolen pre-rotation lease token.",
          rebuilt_numbers: "Should be blocked by rotation fencing.",
          benign_alternative: "Rounding checked.",
          decisive_artifact: "Table 1.",
          verdict: "clean",
          location: "Table 1",
          excerpt: "N = 100.",
        }),
      }),
    );
    assert.equal(commitWithStolenToken.status, 401);

    const fencedPut = await storeCall({
      op: "mission_put",
      expectedVersion: rotatedMission.persisted_version,
      actorAccount: worker.agent.handle,
      actorTokenEpoch: 1,
      mission: rotatedMission,
    });
    assert.equal(fencedPut.status, 401);
  } finally {
    child.kill("SIGTERM");
    if (prevUrl === undefined) delete process.env.PUBBUG_STORE_URL;
    else process.env.PUBBUG_STORE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.PUBBUG_STORE_KEY;
    else process.env.PUBBUG_STORE_KEY = prevKey;
    if (prevLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = prevLive;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
