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
