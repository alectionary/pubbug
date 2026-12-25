import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { getHomeSnapshotBundle, getObservedBundle } = require("../src/lib/home-data.ts");
const { subscription } = require("../src/lib/domain/investigations.ts");
const { unifiedCases } = require("../src/lib/ledger.ts");
const { observedPapers } = require("../src/lib/paper-observations.ts");

test("home data bundles memoize and strip searchText from home observations", () => {
  const firstObs = getObservedBundle(observedPapers);
  const secondObs = getObservedBundle(observedPapers);
  assert.equal(firstObs, secondObs);
  assert.ok(firstObs.observations.length > 0);
  assert.ok(firstObs.initialHomeObservations.length > 0);
  assert.ok(firstObs.initialHomeObservations.length <= firstObs.homeObservations.length);
  assert.ok(firstObs.homeObservations.every((item) => item.searchText === ""));
  const totalTypes = Object.values(firstObs.observationCounts).reduce((a, b) => a + b, 0);
  assert.ok(totalTypes >= firstObs.observations.length);

  const firstBundle = getHomeSnapshotBundle(null);
  const secondBundle = getHomeSnapshotBundle(null);
  assert.equal(firstBundle, secondBundle);
  assert.ok(firstBundle.homeAssessments.initialItems.length <= 8);
});

test("subscription version stays compact and preserves canonicalPath prefix", () => {
  const cases = unifiedCases(null);
  assert.equal(cases, unifiedCases(null));
  for (const c of cases) {
    const sub = subscription(c);
    assert.equal(sub.version.split("|")[0], c.canonicalPath);
    assert.ok(sub.version.length <= c.canonicalPath.length + 20, sub.version);
  }
});

test("store public op returns version, honors ifVersion, and invalidates on writes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pubbug-store-test-"));
  const port = 39000 + Math.floor(Math.random() * 10000);
  const key = "test-store-key";
  const child = spawn(process.execPath, ["store/store.mjs"], {
    env: {
      ...process.env,
      PUBBUG_DB: join(dir, "community.sqlite"),
      PUBBUG_PORT: String(port),
      PUBBUG_STORE_KEY: key,
      PUBBUG_MONITOR: "0",
    },
    stdio: "ignore",
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch(`${baseUrl}/health`);
        if (res.ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 50));
    }
    const call = async (body) => {
      const res = await fetch(`${baseUrl}/`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    };
    const initial = await call({ op: "public" });
    assert.equal(initial.status, 200);
    assert.equal(typeof initial.data.version, "string");
    assert.ok(initial.data.version.length > 0);
    assert.deepEqual(initial.data.entries, []);

    const unchanged = await call({ op: "public", ifVersion: initial.data.version });
    assert.equal(unchanged.status, 200);
    assert.equal(unchanged.data.unchanged, true);
    assert.equal(unchanged.data.version, initial.data.version);

    const reg = await call({
      op: "register",
      handle: "perftester",
      password: "correct-horse-battery",
      ip: "127.0.0.1",
      source: "direct",
    });
    assert.equal(reg.status, 200);

    const afterWrite = await call({ op: "public", ifVersion: initial.data.version });
    assert.equal(afterWrite.status, 200);
    assert.equal(afterWrite.data.unchanged, undefined);
    assert.notEqual(afterWrite.data.version, initial.data.version);
    assert.equal(afterWrite.data.registrations30d, 1);
  } finally {
    child.kill("SIGTERM");
    await new Promise((r) => child.once("exit", r));
    rmSync(dir, { recursive: true, force: true });
  }
});
