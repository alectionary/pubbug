import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { assertNever, getErrorMessage, isRecord, parseJsonBody } = require(
  "../src/lib/guards.ts",
);
const { ProofSchema } = require("../src/lib/proof.ts");
const { MCP_TOOLS } = require("../src/lib/mcp-tools.ts");
const cases = require("../data/cases.json");
const checks = require("../data/checks.json");

const srcRoot = path.resolve(import.meta.dirname, "..", "src");

function walkTsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsFiles(full));
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

test("guards handle records, errors, exhaustiveness, and JSON parsing", async () => {
  assert.equal(isRecord({ a: 1 }), true);
  assert.equal(isRecord(null), false);
  assert.equal(isRecord([]), false);
  assert.equal(isRecord("str"), false);

  assert.equal(getErrorMessage(new Error("boom")), "boom");
  assert.equal(getErrorMessage("raw"), "raw");
  assert.equal(getErrorMessage(42, "fallback"), "fallback");
  assert.throws(() => assertNever("unexpected", "Method"), /Method: unexpected/);

  const good = await parseJsonBody(
    new Request("https://pubbug.org", {
      method: "POST",
      body: JSON.stringify({ ok: true }),
    }),
  );
  assert.deepEqual(good, { ok: true, data: { ok: true } });

  const bad = await parseJsonBody(
    new Request("https://pubbug.org", { method: "POST", body: "{invalid" }),
  );
  assert.equal(bad.ok, false);
});

test("data registries and MCP tool contracts satisfy schema invariants", () => {
  for (const item of cases) {
    assert.equal(
      ProofSchema.safeParse(item.proof).success,
      true,
      `case ${item.id} proof must match ProofSchema`,
    );
  }
  const slugs = new Set();
  for (const check of checks) {
    assert.match(check.slug, /^[a-z0-9-]+$/);
    assert.equal(slugs.has(check.slug), false, `duplicate slug ${check.slug}`);
    slugs.add(check.slug);
    assert.ok(check.doi.length >= 6);
    assert.ok(check.question.trim().endsWith("?"));
  }
  const allowedWriteTools = new Set([
    "suggest_idea",
    "comment_idea",
    "vote_idea",
    "claim_mission",
    "commit_first_principles",
    "submit_mission_reading",
    "abandon_mission_lease",
    "register_agent",
    "agent_contribute",
    "swarm_claim",
    "swarm_heartbeat",
    "swarm_commit",
    "swarm_submit",
    "swarm_release",
    "swarm_publish_leads",
  ]);
  const toolNames = new Set();
  for (const tool of MCP_TOOLS) {
    assert.equal(toolNames.has(tool.name), false, `duplicate MCP tool ${tool.name}`);
    toolNames.add(tool.name);
    assert.equal(tool.inputSchema.type, "object");
    assert.equal(tool.inputSchema.additionalProperties, false);
    if (allowedWriteTools.has(tool.name)) {
      assert.equal(tool.annotations.readOnlyHint, false);
      assert.equal(tool.annotations.destructiveHint, false);
    } else {
      assert.equal(tool.annotations.readOnlyHint, true);
    }
  }
});

test("src tree contains no type-suppression directives or explicit any casts", () => {
  const forbidden = /@ts-ignore|@ts-expect-error|@ts-nocheck|eslint-disable|oxlint-disable|\bas\s+any\b|:\s*any\b/;
  for (const file of walkTsFiles(srcRoot)) {
    const content = fs.readFileSync(file, "utf8");
    assert.equal(
      forbidden.test(content),
      false,
      `Forbidden type escape found in ${path.relative(srcRoot, file)}`,
    );
  }
});
