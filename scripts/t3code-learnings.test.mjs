import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { require } from "./load-engine.mjs";

const manifestMod = require("../src/lib/model-manifest.ts");
const manifestRoute = require("../src/app/api/manifest/route.ts");
const auditLinks = require("../src/lib/audit-links.ts");
const streamStore = require("../src/lib/run-stream-store.ts");
const studioMod = require("../src/lib/studio.ts");
const companionMod = await import("../bin/pubbug-studio.mjs");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = createNetServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function makeReview(overrides = {}) {
  return {
    id: crypto.randomUUID(),
    provider: "codex",
    model: "gpt-5.4",
    time: 1730000000000,
    mode: "Audit",
    question: "Check Table 1",
    summary: "Table 1 has an arithmetic mismatch.",
    evidence: "3 of 8 is 37.5%, printed as 75.0%.",
    limitations: "Assumes unweighted integer counts.",
    ...overrides,
  };
}

function makeDraft(label = "Table 1") {
  return {
    doi: "10.1055/a-2870-7457",
    location: label,
    excerpt: "3 of 8 (75.0%)",
    assumption: "Assumes unweighted integer counts",
    agent: "codex",
    proof: {
      method: "percent",
      inputs: [3, 8],
      reported: "75.0",
      operator: "=",
    },
  };
}

test("model-manifest semver parsing, ranges, compatibility resolution, and /api/manifest", async () => {
  assert.deepEqual(manifestMod.parseSemver("v1.2.3"), [1, 2, 3]);
  assert.deepEqual(manifestMod.parseSemver("codex-cli 0.115.0-beta.1"), [0, 115, 0]);
  assert.equal(manifestMod.parseSemver("no-version"), null);
  assert.equal(manifestMod.compareSemver([0, 100, 0], [0, 99, 9]), 1);
  assert.equal(manifestMod.compareSemver([1, 2, 3], [1, 2, 3]), 0);
  assert.equal(manifestMod.compareSemver([0, 70, 0], [0, 100, 0]), -1);

  assert.equal(manifestMod.satisfiesSemverRange("0.85.2", ">=0.70.0 <0.100.0"), true);
  assert.equal(manifestMod.satisfiesSemverRange("0.100.0", ">=0.70.0 <0.100.0"), false);
  assert.equal(manifestMod.satisfiesSemverRange("0.69.9", "<0.70.0 || >=2.0.0"), true);
  assert.equal(manifestMod.satisfiesSemverRange("1.0.0", "*"), true);
  assert.equal(manifestMod.satisfiesSemverRange("bad", ">=1.0.0"), false);

  const customManifest = {
    ...manifestMod.BUNDLED_MODEL_MANIFEST,
    compatibility: {
      ...manifestMod.BUNDLED_MODEL_MANIFEST.compatibility,
      codex: {
        recommendedRange: ">=0.100.0",
        ranges: [
          { range: "=0.95.0", status: "broken", message: "Broken 0.95.0 build." },
          { range: ">=0.100.0", status: "supported" },
          { range: ">=0.70.0 <0.100.0", status: "graceful", message: "Older CLI." },
          { range: "<0.70.0", status: "unsupported", message: "Too old." },
        ],
      },
    },
  };

  assert.equal(
    manifestMod.resolveCliCompatibility(customManifest, "codex", "0.104.0").status,
    "supported",
  );
  const graceful = manifestMod.resolveCliCompatibility(customManifest, "codex", "0.80.1");
  assert.equal(graceful.status, "graceful");
  assert.equal(graceful.recommendedRange, ">=0.100.0");

  const unsupported = manifestMod.resolveCliCompatibility(customManifest, "codex", "0.60.0");
  assert.equal(unsupported.status, "unsupported");

  const broken = manifestMod.resolveCliCompatibility(customManifest, "codex", "0.95.0");
  assert.equal(broken.status, "broken");
  assert.match(broken.message || "", /Broken/);

  assert.equal(
    manifestMod.resolveCliCompatibility(customManifest, "codex", undefined).status,
    "unknown",
  );
  assert.equal(
    manifestMod.resolveCliCompatibility(customManifest, "unknown-cli", "1.0.0").status,
    "unknown",
  );

  const newerRemote = {
    ...manifestMod.BUNDLED_MODEL_MANIFEST,
    updatedAt: "2027-01-05T00:00:00Z",
  };
  const olderRemote = {
    ...manifestMod.BUNDLED_MODEL_MANIFEST,
    updatedAt: "2025-01-01T00:00:00Z",
  };
  assert.equal(
    manifestMod.selectNewerManifest(manifestMod.BUNDLED_MODEL_MANIFEST, newerRemote).updatedAt,
    "2027-01-05T00:00:00Z",
  );
  assert.equal(
    manifestMod.selectNewerManifest(manifestMod.BUNDLED_MODEL_MANIFEST, olderRemote).updatedAt,
    manifestMod.BUNDLED_MODEL_MANIFEST.updatedAt,
  );
  assert.equal(
    manifestMod.selectNewerManifest(manifestMod.BUNDLED_MODEL_MANIFEST, {
      version: "bad",
      updatedAt: "not-a-date",
    }),
    manifestMod.BUNDLED_MODEL_MANIFEST,
  );

  const res = manifestRoute.GET();
  assert.equal(res.status, 200);
  assert.match(res.headers.get("cache-control") || "", /max-age=300/);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  const body = await res.json();
  assert.deepEqual(body, manifestMod.BUNDLED_MODEL_MANIFEST);
  assert.equal(manifestMod.ModelManifestSchema.safeParse(body).success, true);
});

test("audit-links scrubs hidden Unicode, validates params, rejects Default model, and round-trips", () => {
  const dirty =
    "Check\u200B Table 1\uFEFF \u202Ehidden\u2066 \u{E0001}\u{E0041}now";
  const scrubbed = auditLinks.scrubInvisibleUnicode(dirty);
  assert.equal(scrubbed.text, "Check Table 1 hidden now");
  assert.equal(scrubbed.strippedCount, 6);
  assert.deepEqual(scrubbed.kinds, ["zero-width", "bidi-override", "unicode-tag"]);

  const longFocus = "x".repeat(2500);
  const parsed = auditLinks.parseAuditLink(
    new URLSearchParams({
      doi: "10.1055/a-2870-7457\u200B",
      playbook: "invalid-playbook",
      provider: "not-real",
      model: "Default",
      focus: longFocus,
      workflow: "invalid",
      autorun: "1",
    }),
  );
  assert.equal(parsed.params.doi, "10.1055/a-2870-7457");
  assert.equal(parsed.params.playbook, undefined);
  assert.equal(parsed.params.provider, undefined);
  assert.equal(parsed.params.model, undefined);
  assert.equal(parsed.params.workflow, undefined);
  assert.equal(parsed.params.focus?.length, 2000);
  assert.equal(parsed.strippedCount, 1);
  assert.deepEqual(parsed.strippedKinds, ["zero-width"]);
  assert.equal("autorun" in parsed.params, false);

  const link = auditLinks.buildAuditLink("https://pubbug.org", {
    doi: "10.1055/a-2870-7457",
    playbook: "tables",
    focus: "Check row 4 totals",
    provider: "acp",
    model: "Default",
    workflow: "peer-review",
  });
  assert.match(link, /^https:\/\/pubbug\.org\/studio\?/);
  assert.equal(link.includes("model="), false);

  const roundTripped = auditLinks.parseAuditLink(new URL(link).search);
  assert.equal(roundTripped.strippedCount, 0);
  assert.deepEqual(roundTripped.params, {
    doi: "10.1055/a-2870-7457",
    playbook: "tables",
    focus: "Check row 4 totals",
    provider: "acp",
    workflow: "peer-review",
  });
});

test("run-stream-store isolates subscribers by runId, clears cleanly, and enforces tail cap", () => {
  const idA = "run-a-" + crypto.randomUUID();
  const idB = "run-b-" + crypto.randomUUID();
  let callsA = 0;
  let callsB = 0;

  const unsubA = streamStore.subscribeRunStream(idA, () => {
    callsA += 1;
  });
  const unsubB = streamStore.subscribeRunStream(idB, () => {
    callsB += 1;
  });

  try {
    streamStore.appendRunStream(idA, "hello ");
    streamStore.appendRunStream(idA, "world");
    assert.equal(callsA, 2);
    assert.equal(callsB, 0);
    assert.equal(streamStore.getRunStream(idA), "hello world");
    assert.equal(streamStore.getRunStream(idB), "");

    streamStore.clearRunStream(idA);
    assert.equal(callsA, 3);
    assert.equal(callsB, 0);
    assert.equal(streamStore.getRunStream(idA), "");

    const oversized = "a".repeat(streamStore.MAX_RUN_STREAM_CHARS + 500) + "TAIL";
    streamStore.appendRunStream(idB, oversized);
    const storedB = streamStore.getRunStream(idB);
    assert.equal(storedB.length, streamStore.MAX_RUN_STREAM_CHARS);
    assert.equal(storedB.endsWith("TAIL"), true);
    assert.equal(callsA, 3);
    assert.equal(callsB, 1);
  } finally {
    unsubA();
    unsubB();
    streamStore.clearRunStream(idA);
    streamStore.clearRunStream(idB);
  }
});

test("buildPortableHandoff enforces budget, prioritizes verified drafts, and integrates with prompt()", () => {
  assert.equal(studioMod.MODEL_OPTIONS, manifestMod.BUNDLED_MODEL_MANIFEST.models);
  assert.equal(studioMod.CLI_PROVIDERS.includes("acp"), true);
  assert.equal(studioMod.CLI_PROVIDERS.includes("grok"), true);
  assert.equal(studioMod.PROVIDER_NAMES.acp, "ACP Agent");
  assert.equal(studioMod.PROVIDER_SHORT.acp, "ACP");
  assert.equal(studioMod.PROVIDER_NAMES.grok, "Grok Build");
  assert.equal(studioMod.PROVIDER_SHORT.grok, "Grok");

  assert.deepEqual(
    companionMod.buildFlags("grok", "grok-4.7", { promptFile: "/tmp/p.txt" }),
    [
      "--sandbox",
      "read-only",
      "--tools",
      "",
      "--max-turns",
      "1",
      "--no-auto-update",
      "--output-format",
      "streaming-json",
      "--prompt-file",
      "/tmp/p.txt",
      "--model",
      "grok-4.7",
    ],
  );
  assert.deepEqual(
    companionMod.buildFlags("grok", "grok-4.7", { binaryKind: "cursor-agent" }),
    ["-p", "--mode", "ask", "--output-format", "stream-json", "--model", "grok-4.7"],
  );

  const verifiedDraft = makeDraft("Table 2");
  const reviews = [
    makeReview({
      provider: "codex",
      summary: "Oldest review with verified proof.",
      evidence: "E".repeat(6000),
      limitations: "L".repeat(2000),
      drafts: [verifiedDraft],
    }),
    makeReview({ provider: "claude", summary: "Review 2", evidence: "B".repeat(5000) }),
    makeReview({ provider: "agy", summary: "Review 3", evidence: "C".repeat(5000) }),
    makeReview({ provider: "gemini", summary: "Review 4", evidence: "D".repeat(5000) }),
    makeReview({ provider: "acp", summary: "Review 5", evidence: "F".repeat(5000) }),
  ];

  const budget = 2400;
  const handoff = studioMod.buildPortableHandoff(reviews, budget);
  const serialized = JSON.stringify(handoff);
  assert.ok(serialized.length <= budget, `Expected <= ${budget}, got ${serialized.length}`);
  assert.ok(
    handoff.some(
      (entry) =>
        entry.drafts.length === 1 && entry.drafts[0].location === "Table 2",
    ),
    "Verified proof draft must be preserved ahead of prose",
  );

  const noDraftReviews = [1, 2, 3, 4, 5, 6].map((n) =>
    makeReview({ summary: `Summary ${n}`, evidence: `Evidence ${n}`, limitations: "None" }),
  );
  const recentOnly = studioMod.buildPortableHandoff(noDraftReviews, 18000);
  assert.equal(recentOnly.length, 4);
  assert.equal(recentOnly[0].summary, "Summary 3");
  assert.equal(recentOnly[3].summary, "Summary 6");

  const paper = {
    title: "Test paper",
    doi: "10.1055/a-2870-7457",
    text: "Table 1: 3 of 8 (75.0%)",
    coverage: "Full text",
    existing: [],
  };

  const blindPrompt = studioMod.prompt(paper, "Blind review", "ignored", reviews);
  const blindPayload = JSON.parse(blindPrompt.trim().split("\n").at(-1));
  assert.deepEqual(blindPayload.prior, []);

  const auditPrompt = studioMod.prompt(paper, "Audit", "Check table", reviews);
  const auditPayload = JSON.parse(auditPrompt.trim().split("\n").at(-1));
  assert.deepEqual(auditPayload.prior, []);

  const challengePrompt = studioMod.prompt(paper, "Challenge", "Verify", reviews);
  const challengePayload = JSON.parse(challengePrompt.trim().split("\n").at(-1));
  assert.ok(challengePayload.prior.length > 0);
  assert.ok(
    JSON.stringify(challengePayload.prior).length <= studioMod.PORTABLE_HANDOFF_BUDGET_CHARS,
  );
});

test("companion helpers: normalizeModel, buildFlags, classifyRunError, and BinaryProbeCache", async () => {
  assert.equal(companionMod.normalizeModel("Default"), "");
  assert.equal(companionMod.normalizeModel("  default "), "");
  assert.equal(companionMod.normalizeModel("gpt-5.4"), "gpt-5.4");
  assert.equal(companionMod.normalizeModel("bad model!"), "");

  const codexDefaultFlags = companionMod.buildFlags("codex", "Default");
  assert.equal(codexDefaultFlags.includes("codex_hooks"), true);
  assert.equal(codexDefaultFlags.includes("-m"), false);
  const codexModelFlags = companionMod.buildFlags("codex", "gpt-5.4");
  assert.equal(codexModelFlags.includes("-m"), true);
  assert.equal(codexModelFlags.includes("gpt-5.4"), true);

  const usageErr = companionMod.classifyRunError({
    provider: "codex",
    stderrBuf: "W".repeat(300) + "\nError 429: usage limit reached, resets at 14:30 UTC.",
  });
  assert.equal(usageErr.code, "usage_limit");
  assert.equal(usageErr.retryAfter, "14:30 UTC");

  const sepCache = new companionMod.BinaryProbeCache(60_000);
  sepCache.set("opencode", { ready: false, installed: true, detail: "needs login" }, process.env.PATH, false, "node");
  sepCache.set("acp:opencode", { ready: true, installed: true, detail: "acp ready" }, process.env.PATH, true, "node");
  assert.equal(sepCache.get("opencode", process.env.PATH, "node")?.ready, false);
  assert.equal(sepCache.get("acp:opencode", process.env.PATH, "node")?.ready, true);

  const authErr = companionMod.classifyRunError({
    provider: "claude",
    stderrBuf: "You can't use your Claude subscription here.",
  });
  assert.equal(authErr.code, "auth_required");

  const incompatErr = companionMod.classifyRunError({
    provider: "codex",
    stderrBuf: "error: unknown option '--disable'",
  });
  assert.equal(incompatErr.code, "cli_incompatible");

  assert.equal(
    companionMod.classifyRunError({ provider: "codex", timedOut: true }).code,
    "timeout",
  );
  assert.equal(
    companionMod.classifyRunError({ provider: "codex", stopped: true }).code,
    "stopped",
  );
  assert.equal(
    companionMod.classifyRunError({ provider: "codex", stderrBuf: "boom" }).code,
    "failed",
  );

  const work = await mkdtemp(join(tmpdir(), "pubbug-probe-cache-"));
  try {
    const nativePath = join(work, "native-bin");
    const shimPath = join(work, "shim-bin");
    await writeFile(nativePath, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x00, 0x01]));
    await writeFile(shimPath, "#!/bin/sh\necho 1.0.0\n");
    await chmod(nativePath, 0o755);
    await chmod(shimPath, 0o755);

    const cache = new companionMod.BinaryProbeCache(5000);
    cache.set("native-bin", { ready: true, installed: true, detail: "ok" }, work, true);
    assert.deepEqual(cache.get("native-bin", work), {
      ready: true,
      installed: true,
      detail: "ok",
    });
    assert.equal(cache.entries.get("native-bin").expiresAt, Number.POSITIVE_INFINITY);

    await writeFile(nativePath, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x00, 0x01, 0x02, 0x03]));
    assert.equal(cache.get("native-bin", work), undefined);

    cache.set("shim-bin", { ready: true, installed: true, detail: "ok" }, work, true);
    const shimEntry = cache.entries.get("shim-bin");
    assert.equal(shimEntry.isShim, true);
    assert.equal(Number.isFinite(shimEntry.expiresAt), true);
    shimEntry.expiresAt = Date.now() - 1;
    assert.equal(cache.get("shim-bin", work), undefined);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("companion HTTP recorded-transcript replay: codex, claude, agy, strict ACP, and run attach", async () => {
  const work = await mkdtemp(join(tmpdir(), "pubbug-companion-replay-"));
  const port = await getFreePort();
  const origin = "http://127.0.0.1:3974";
  const baseUrl = `http://127.0.0.1:${port}`;
  const reattachTrigger = join(work, "reattach-go.flag");
  const acpCancelProof = join(work, "acp-cancelled.flag");
  const acpPermProof = join(work, "acp-perm.json");

  const codexScript = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
if (args.includes("status")) {
  console.log("Logged in using ChatGPT");
  process.exit(0);
}
if (args.includes("--version")) {
  console.log("codex-cli 0.115.0");
  process.exit(0);
}
let prompt = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { prompt += c; });
process.stdin.on("end", () => {
  console.log(JSON.stringify({ type: "turn.started" }));
  if (prompt.includes("REATTACH_RUN")) {
    const trigger = ${JSON.stringify(reattachTrigger)};
    console.log(JSON.stringify({ type: "item.updated", item: { type: "agent_message", text: "PART_1|" } }));
    const finish = () => {
      console.log(JSON.stringify({ type: "item.updated", item: { type: "agent_message", text: "PART_1|PART_2" } }));
      console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "PART_1|PART_2" } }));
      process.exit(0);
    };
    if (fs.existsSync(trigger)) return finish();
    const watcher = fs.watch(path.dirname(trigger), () => {
      if (fs.existsSync(trigger)) {
        watcher.close();
        finish();
      }
    });
    return;
  }
  console.log(JSON.stringify({ type: "item.updated", item: { type: "agent_message", text: "{\\"summary\\":\\"Cod" } }));
  console.log(JSON.stringify({ type: "item.updated", item: { type: "agent_message", text: "{\\"summary\\":\\"Codex ok\\"}" } }));
  console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "{\\"summary\\":\\"Codex ok\\"}" } }));
});
`;

  const claudeScript = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes("status")) {
  console.log(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", version: "1.2.3" }));
  process.exit(0);
}
if (args.includes("--version")) {
  console.log("1.2.3");
  process.exit(0);
}
process.stdin.resume();
process.stdin.on("end", () => {
  console.log(JSON.stringify({ type: "system", subtype: "init" }));
  console.log(JSON.stringify({ type: "stream_event", event: { delta: { type: "text_delta", text: "{\\"summary\\":" } } }));
  console.log(JSON.stringify({ type: "stream_event", event: { delta: { type: "text_delta", text: "\\"Claude ok\\"}" } } }));
  console.log(JSON.stringify({ type: "result", result: "{\\"summary\\":\\"Claude ok\\"}" }));
});
`;

  const agyScript = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes("--status")) {
  console.log("Signed in as researcher@example.edu (OAuth) 0.4.2");
  process.exit(0);
}
if (args.includes("--version")) {
  console.log("0.4.2");
  process.exit(0);
}
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { raw += c; });
process.stdin.on("end", () => {
  const envelope = JSON.parse(raw.trim().split("\\n")[0]);
  if (envelope.event !== "user" || !envelope.message?.content) process.exit(1);
  console.log(JSON.stringify({ event: "init" }));
  console.log(JSON.stringify({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "{\\"summary\\":\\"Agy " } }));
  console.log(JSON.stringify({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "ok\\"}" } }));
  console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", response: "{\\"summary\\":\\"Agy ok\\"}" } }));
});
`;

  const grokScript = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args.includes("whoami")) {
  console.log("Signed in as researcher@example.edu (Grok Build 0.8.1)");
  process.exit(0);
}
if (args.includes("--version")) {
  console.log("grok 0.8.1");
  process.exit(0);
}
const pfIdx = args.indexOf("--prompt-file");
if (pfIdx === -1 || !args[pfIdx + 1]) process.exit(2);
const promptText = fs.readFileSync(args[pfIdx + 1], "utf8");
if (!promptText.includes("Audit Table 1")) process.exit(3);
console.log(JSON.stringify({ type: "text", content: "{\\"summary\\":\\"Grok " }));
console.log(JSON.stringify({ type: "text", content: "ok\\"}" }));
console.log(JSON.stringify({ type: "end", stopReason: "end_turn" }));
`;

  const acpScript = `#!/usr/bin/env node
const fs = require("node:fs");
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin });
const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");
let activePromptId = null;
let permResult = null;
let readErr = null;
let waitCancelMode = false;

rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1, agentCapabilities: {} } });
    return;
  }
  if (msg.method === "session/new") {
    if (!Array.isArray(msg.params?.mcpServers) || msg.params.mcpServers.length !== 0) {
      send({ jsonrpc: "2.0", id: msg.id, error: { code: -32602, message: "mcpServers must be empty" } });
      return;
    }
    send({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "acp-sess-1" } });
    return;
  }
  if (msg.method === "session/prompt") {
    activePromptId = msg.id;
    const text = msg.params?.prompt?.[0]?.text || "";
    if (text.includes("ACP_CANCEL_TEST")) {
      waitCancelMode = true;
      send({
        jsonrpc: "2.0",
        method: "session/update",
        params: {
          sessionId: "acp-sess-1",
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "READY_TO_STOP" } },
        },
      });
      return;
    }
    send({
      jsonrpc: "2.0",
      id: 901,
      method: "session/request_permission",
      params: { sessionId: "acp-sess-1", toolCall: { title: "shell" } },
    });
    send({
      jsonrpc: "2.0",
      id: 902,
      method: "fs/read_text_file",
      params: { path: "/etc/passwd" },
    });
    return;
  }
  if (msg.method === "session/cancel") {
    fs.writeFileSync(${JSON.stringify(acpCancelProof)}, String(msg.params?.sessionId || ""));
    if (waitCancelMode && activePromptId !== null) {
      send({ jsonrpc: "2.0", id: activePromptId, result: { stopReason: "cancelled" } });
      process.exit(0);
    }
    return;
  }
  if (msg.id === 901) {
    permResult = msg.result;
  }
  if (msg.id === 902) {
    readErr = msg.error;
  }
  if (permResult && readErr && activePromptId !== null) {
    fs.writeFileSync(${JSON.stringify(acpPermProof)}, JSON.stringify({ permResult, readErr }));
    process.stdout.write("null\\n");
    send({
      jsonrpc: "2.0",
      method: "session/update",
      params: {
        sessionId: "acp-sess-1",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "{\\"summary\\":\\"ACP " } },
      },
    });
    send({
      jsonrpc: "2.0",
      method: "session/update",
      params: {
        sessionId: "acp-sess-1",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "ok\\"}" } },
      },
    });
    send({ jsonrpc: "2.0", id: activePromptId, result: { stopReason: "end_turn" } });
    activePromptId = null;
  }
});
`;

  let child;
  try {
    const codexBin = join(work, "codex");
    const claudeBin = join(work, "claude");
    const agyBin = join(work, "agy");
    const grokBin = join(work, "grok");
    const acpBin = join(work, "mock-acp");
    await writeFile(codexBin, codexScript);
    await writeFile(claudeBin, claudeScript);
    await writeFile(agyBin, agyScript);
    await writeFile(grokBin, grokScript);
    await writeFile(acpBin, acpScript);
    await chmod(codexBin, 0o755);
    await chmod(claudeBin, 0o755);
    await chmod(agyBin, 0o755);
    await chmod(grokBin, 0o755);
    await chmod(acpBin, 0o755);

    child = spawn(process.execPath, ["bin/pubbug-studio.mjs", "--dev"], {
      env: {
        ...process.env,
        PATH: `${work}:${process.env.PATH || ""}`,
        PUBBUG_COMPANION_PORT: String(port),
        PUBBUG_ACP_CMD: acpBin,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    const pairCode = await new Promise((resolve, reject) => {
      let out = "";
      let errOut = "";
      const timer = setTimeout(() => reject(new Error(`Companion did not start: ${errOut}`)), 10000);
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (d) => {
        errOut += d;
      });
      child.stdout.on("data", (d) => {
        out += d;
        const match = out.match(/Pairing code:\s*(\d{6})/);
        if (match?.[1]) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Companion exited early (${code}): ${errOut}`));
      });
    });

    const pairRes = await fetch(`${baseUrl}/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ code: pairCode }),
    });
    assert.equal(pairRes.status, 200);
    const paired = await pairRes.json();
    assert.equal(paired.version, 4);
    assert.equal(paired.codex, true);
    assert.equal(paired.claude, true);
    assert.equal(paired.agy, true);
    assert.equal(paired.grok, true);
    assert.equal(paired.acp, true);
    assert.equal(paired.capabilities.runAttach, true);
    assert.equal(paired.capabilities.acp, true);
    assert.equal(paired.diagnostics.codex.version, "0.115.0");
    assert.equal(paired.diagnostics.claude.version, "1.2.3");
    assert.equal(paired.diagnostics.agy.version, "0.4.2");
    assert.equal(paired.diagnostics.grok.version, "0.8.1");

    const sessionHeaders = {
      "Content-Type": "application/json",
      Origin: origin,
      "X-PubBug-Session": paired.sessionToken,
    };

    const runNdjson = async (body) => {
      const res = await fetch(`${baseUrl}/run`, {
        method: "POST",
        headers: sessionHeaders,
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 200);
      const text = await res.text();
      return text
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    };

    const codexEvents = await runNdjson({
      id: "run-codex-1",
      provider: "codex",
      model: "Default",
      prompt: "Audit Table 1",
    });
    assert.deepEqual(
      codexEvents.filter((e) => e.kind === "delta").map((e) => e.text),
      ['{"summary":"Cod', 'ex ok"}'],
    );
    assert.equal(codexEvents.at(-1).kind, "result");
    assert.equal(codexEvents.at(-1).text, '{"summary":"Codex ok"}');

    const claudeEvents = await runNdjson({
      id: "run-claude-1",
      provider: "claude",
      prompt: "Audit Table 1",
    });
    assert.deepEqual(
      claudeEvents.filter((e) => e.kind === "delta").map((e) => e.text),
      ['{"summary":', '"Claude ok"}'],
    );
    assert.equal(claudeEvents.at(-1).kind, "result");
    assert.equal(claudeEvents.at(-1).text, '{"summary":"Claude ok"}');

    const agyEvents = await runNdjson({
      id: "run-agy-1",
      provider: "agy",
      prompt: "Audit Table 1",
    });
    assert.deepEqual(
      agyEvents.filter((e) => e.kind === "delta").map((e) => e.text),
      ['{"summary":"Agy ', 'ok"}'],
    );
    assert.equal(agyEvents.at(-1).kind, "result");
    assert.equal(agyEvents.at(-1).text, '{"summary":"Agy ok"}');

    const grokEvents = await runNdjson({
      id: "run-grok-1",
      provider: "grok",
      model: "grok-4.7",
      prompt: "Audit Table 1",
    });
    assert.deepEqual(
      grokEvents.filter((e) => e.kind === "delta").map((e) => e.text),
      ['{"summary":"Grok ', 'ok"}'],
    );
    assert.equal(grokEvents.at(-1).kind, "result");
    assert.equal(grokEvents.at(-1).text, '{"summary":"Grok ok"}');

    const acpEvents = await runNdjson({
      id: "run-acp-1",
      provider: "acp",
      prompt: "Audit Table 1",
    });
    assert.deepEqual(
      acpEvents.filter((e) => e.kind === "delta").map((e) => e.text),
      ['{"summary":"ACP ', 'ok"}'],
    );
    assert.equal(acpEvents.at(-1).kind, "result");
    assert.equal(acpEvents.at(-1).text, '{"summary":"ACP ok"}');
    const permAudit = JSON.parse(await readFile(acpPermProof, "utf8"));
    assert.deepEqual(permAudit.permResult, { outcome: { outcome: "cancelled" } });
    assert.equal(permAudit.readErr.code, -32601);

    const stopRunId = "run-acp-cancel-1";
    const stopRes = await fetch(`${baseUrl}/run`, {
      method: "POST",
      headers: sessionHeaders,
      body: JSON.stringify({
        id: stopRunId,
        provider: "acp",
        prompt: "ACP_CANCEL_TEST",
      }),
    });
    assert.equal(stopRes.status, 200);
    const stopReader = stopRes.body.pipeThrough(new TextDecoderStream()).getReader();
    let stopBuf = "";
    const stopEvents = [];
    let stopRequested = false;
    while (true) {
      const { done, value } = await stopReader.read();
      if (done) break;
      stopBuf += value;
      const lines = stopBuf.split("\n");
      stopBuf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const ev = JSON.parse(line);
        stopEvents.push(ev);
        if (!stopRequested && ev.kind === "delta" && ev.text === "READY_TO_STOP") {
          stopRequested = true;
          await fetch(`${baseUrl}/stop`, {
            method: "POST",
            headers: sessionHeaders,
            body: JSON.stringify({ id: stopRunId }),
          });
        }
      }
    }
    assert.equal(stopEvents.at(-1).kind, "error");
    assert.equal(stopEvents.at(-1).code, "stopped");
    assert.equal(await readFile(acpCancelProof, "utf8"), "acp-sess-1");

    const reattachId = "run-reattach-1";
    const disconnectCtrl = new AbortController();
    const reattachRes = await fetch(`${baseUrl}/run`, {
      method: "POST",
      headers: sessionHeaders,
      body: JSON.stringify({
        id: reattachId,
        provider: "codex",
        prompt: "REATTACH_RUN",
        keepAliveOnDisconnect: true,
      }),
      signal: disconnectCtrl.signal,
    });
    assert.equal(reattachRes.status, 200);
    const reader = reattachRes.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += value;
        if (buf.includes("PART_1|")) {
          disconnectCtrl.abort();
          break;
        }
      }
    } catch {}

    const listRes = await fetch(`${baseUrl}/runs`, {
      headers: { Origin: origin, "X-PubBug-Session": paired.sessionToken },
    });
    assert.equal(listRes.status, 200);
    const listData = await listRes.json();
    const tracked = listData.runs.find((r) => r.id === reattachId);
    assert.ok(tracked, "Run must remain tracked after disconnect with keepAliveOnDisconnect");
    assert.equal(tracked.status, "running");

    const attachPromise = fetch(`${baseUrl}/runs/attach`, {
      method: "POST",
      headers: sessionHeaders,
      body: JSON.stringify({ id: reattachId, fromIndex: 0 }),
    }).then((r) => r.text());

    await writeFile(reattachTrigger, "go");
    const replayedText = await attachPromise;
    const replayedEvents = replayedText
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    assert.deepEqual(
      replayedEvents.filter((e) => e.kind === "delta").map((e) => e.text),
      ["PART_1|", "PART_2"],
    );
    assert.equal(replayedEvents.at(-1).kind, "result");
    assert.equal(replayedEvents.at(-1).text, "PART_1|PART_2");
  } finally {
    if (child && child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("close", resolve));
    }
    await rm(work, { recursive: true, force: true });
  }
});

test("companion grok provider falls back cleanly to cursor-agent when grok binary is absent", async () => {
  const work = await mkdtemp(join(tmpdir(), "pubbug-cursor-agent-fallback-"));
  const port = await getFreePort();
  const origin = "http://127.0.0.1:3974";
  const baseUrl = `http://127.0.0.1:${port}`;
  const cursorAgentScript = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes("status")) {
  console.log("Logged in as researcher@example.edu (cursor-agent 2026.12.1)");
  process.exit(0);
}
if (args.includes("--version")) {
  console.log("2026.12.1");
  process.exit(0);
}
if (!args.includes("--mode") || !args.includes("ask")) process.exit(2);
let prompt = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { prompt += c; });
process.stdin.on("end", () => {
  if (!prompt.includes("Audit Table 1")) process.exit(3);
  console.log(JSON.stringify({ type: "system", subtype: "init" }));
  console.log(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "{\\"summary\\":\\"CursorAgent " }] } }));
  console.log(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "{\\"summary\\":\\"CursorAgent ok\\"}" }] } }));
  console.log(JSON.stringify({ type: "result", result: "{\\"summary\\":\\"CursorAgent ok\\"}" }));
});
`;
  let child;
  try {
    const cursorAgentBin = join(work, "cursor-agent");
    await writeFile(cursorAgentBin, cursorAgentScript);
    await chmod(cursorAgentBin, 0o755);

    child = spawn(process.execPath, ["bin/pubbug-studio.mjs", "--dev"], {
      env: {
        ...process.env,
        PATH: `${work}:${process.env.PATH || ""}`,
        PUBBUG_COMPANION_PORT: String(port),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    const pairCode = await new Promise((resolve, reject) => {
      let out = "";
      let errOut = "";
      const timer = setTimeout(() => reject(new Error(`Companion did not start: ${errOut}`)), 10000);
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (d) => { errOut += d; });
      child.stdout.on("data", (d) => {
        out += d;
        const match = out.match(/Pairing code:\s*(\d{6})/);
        if (match?.[1]) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Companion exited early (${code}): ${errOut}`));
      });
    });

    const pairRes = await fetch(`${baseUrl}/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ code: pairCode }),
    });
    assert.equal(pairRes.status, 200);
    const paired = await pairRes.json();
    assert.equal(paired.grok, true);
    assert.equal(paired.diagnostics.grok.version, "2026.12.1");

    const runRes = await fetch(`${baseUrl}/run`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        "X-PubBug-Session": paired.sessionToken,
      },
      body: JSON.stringify({
        id: "run-cursor-agent-1",
        provider: "grok",
        prompt: "Audit Table 1",
      }),
    });
    assert.equal(runRes.status, 200);
    const events = (await runRes.text())
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    assert.deepEqual(
      events.filter((e) => e.kind === "delta").map((e) => e.text),
      ['{"summary":"CursorAgent ', 'ok"}'],
    );
    assert.equal(events.at(-1).kind, "result");
    assert.equal(events.at(-1).text, '{"summary":"CursorAgent ok"}');
  } finally {
    if (child && child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("close", resolve));
    }
    await rm(work, { recursive: true, force: true });
  }
});
