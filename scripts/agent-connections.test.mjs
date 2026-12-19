import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const mcpRoute = require("../src/app/api/mcp/route.ts");
const handoff = require("../src/lib/handoff.ts");

function jsonReq(url, body, headers = {}) {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("/api/mcp enforces Streamable HTTP 405 for SSE GET, batches, prompts, resources, and handoff_review", async () => {
  const sseGet = await mcpRoute.GET(
    new NextRequest("https://pubbug.org/api/mcp", {
      headers: { accept: "text/event-stream" },
    }),
  );
  assert.equal(sseGet.status, 405);
  assert.match(sseGet.headers.get("allow") || "", /POST/);

  const jsonGet = await mcpRoute.GET(
    new NextRequest("https://pubbug.org/api/mcp", {
      headers: { accept: "application/json" },
    }),
  );
  assert.equal(jsonGet.status, 200);
  const info = await jsonGet.json();
  assert.ok(info.prompts.length >= 3);
  assert.ok(info.resources.length >= 3);

  const batchRes = await mcpRoute.POST(
    jsonReq("https://pubbug.org/api/mcp", [
      { jsonrpc: "2.0", id: 1, method: "prompts/list", params: {} },
      { jsonrpc: "2.0", id: 2, method: "resources/list", params: {} },
      { jsonrpc: "2.0", id: 3, method: "resources/templates/list", params: {} },
      { jsonrpc: "2.0", method: "notifications/initialized" },
    ]),
  );
  assert.equal(batchRes.status, 200);
  const batch = await batchRes.json();
  assert.equal(batch.length, 3);
  assert.ok(batch[0].result.prompts.some((p) => p.name === "audit_paper"));
  assert.ok(batch[1].result.resources.some((r) => r.uri === "pubbug://skill"));
  assert.ok(
    batch[2].result.resourceTemplates.some(
      (t) => t.uriTemplate === "pubbug://paper/{paper_id}",
    ),
  );
  assert.ok(
    batch[2].result.resourceTemplates.some(
      (t) => t.uriTemplate === "pubbug://mission/{mission_id}",
    ),
  );

  const promptGet = await mcpRoute.POST(
    jsonReq("https://pubbug.org/api/mcp", {
      jsonrpc: "2.0",
      id: 4,
      method: "prompts/get",
      params: { name: "audit_paper", arguments: { input: "10.1055/a-2870-7457" } },
    }),
  );
  assert.equal(promptGet.status, 200);
  const promptData = await promptGet.json();
  assert.match(promptData.result.messages[0].content.text, /10\.1055\/a-2870-7457/);

  const resRead = await mcpRoute.POST(
    jsonReq("https://pubbug.org/api/mcp", {
      jsonrpc: "2.0",
      id: 5,
      method: "resources/read",
      params: { uri: "pubbug://methods" },
    }),
  );
  assert.equal(resRead.status, 200);
  const methodsJson = JSON.parse((await resRead.json()).result.contents[0].text);
  assert.ok(methodsJson.frequency);

  const handoffRes = await mcpRoute.POST(
    jsonReq("https://pubbug.org/api/mcp", {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: {
        name: "handoff_review",
        arguments: {
          doi: "10.1055/a-2870-7457",
          title: "Sample clinical trial",
          summary: "Reported 99.7% of 52 patients is impossible for whole counts.",
          evidence: "Table 1 reports 99.7% (N=52); nearest integers are 98.1% and 100.0%.",
          limitations: "Assumes unweighted integer counts.",
          agent: "cursor",
          drafts: [
            {
              doi: "10.1055/a-2870-7457",
              location: "Table 1",
              excerpt: "99.7% of 52 patients",
              assumption: "Unweighted integer patient counts",
              agent: "cursor",
              proof: {
                method: "frequency",
                inputs: [52],
                reported: "99.7",
                operator: "=",
              },
            },
            {
              doi: "10.1055/a-2870-7457",
              location: "Table 2",
              excerpt: "3 of 8 (37.5%)",
              assumption: "Unweighted counts",
              agent: "cursor",
              proof: {
                method: "percent",
                inputs: [3, 8],
                reported: "37.5",
                operator: "=",
              },
            },
          ],
        },
      },
    }),
  );
  assert.equal(handoffRes.status, 200);
  const handoffPayload = JSON.parse((await handoffRes.json()).result.content[0].text);
  assert.equal(handoffPayload.verifiedDraftCount, 1);
  assert.equal(handoffPayload.rejectedDrafts.length, 1);
  assert.match(handoffPayload.studioUrl, /^https:\/\/pubbug\.org\/studio#import=/);
  assert.match(handoffPayload.contributeUrl, /^https:\/\/pubbug\.org\/contribute#draft=/);

  const decodedDraft = handoff.decodeDraftHandoff(new URL(handoffPayload.contributeUrl).hash);
  assert.equal(decodedDraft?.doi, "10.1055/a-2870-7457");
  assert.equal(decodedDraft?.proof.reported, "99.7");

  const decodedImport = handoff.decodeStudioImport(new URL(handoffPayload.studioUrl).hash);
  assert.equal(decodedImport?.agent, "cursor");
  assert.equal(decodedImport?.drafts?.length, 1);
});

test("handoff codecs reject malformed hashes and preserve Unicode", () => {
  const draft = {
    doi: "10.1000/test",
    location: "Table 1 · row 2",
    excerpt: "Mean ± SD = 3.45 (n = 8)",
    assumption: "Assumes unweighted integer Likert responses",
    agent: "claude-code",
    proof: {
      method: "grim",
      inputs: [8],
      reported: "3.45",
      operator: "=",
    },
  };
  const url = handoff.encodeDraftHandoff(draft);
  const parsed = handoff.decodeDraftHandoff(new URL(url).hash);
  assert.deepEqual(parsed, draft);
  assert.equal(handoff.decodeDraftHandoff("#draft=!!!invalid!!!"), null);
  assert.equal(handoff.decodeStudioImport("#import=not-valid-base64"), null);
});

test("public/mcp.tgz runs standalone local tools without repo checkout", async () => {
  const work = await mkdtemp(join(tmpdir(), "pubbug-mcp-standalone-"));
  try {
    execFileSync("tar", ["-xzf", "public/mcp.tgz", "-C", work]);
    const csvPath = join(work, "source.csv");
    const pyPath = join(work, "train.py");
    await writeFile(csvPath, "x,a,b\n1,10,10\n2,20,20\n3,30,30\n4,40,40\n5,50,50\n6,60,60\n");
    await writeFile(
      pyPath,
      "X_s = StandardScaler().fit_transform(X)\nX_tr, X_te = train_test_split(X_s)\n",
    );

    const mcpBin = join(work, "package", "mcp.mjs");
    const child = spawn(process.execPath, [mcpBin], {
      cwd: work,
      env: { ...process.env, PUBBUG_API_URL: "http://127.0.0.1:9" },
      stdio: ["pipe", "pipe", "pipe"],
    });

    const lines = [];
    let stdoutBuf = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdoutBuf += chunk;
      const parts = stdoutBuf.split("\n");
      stdoutBuf = parts.pop() ?? "";
      for (const p of parts) {
        if (p.trim()) lines.push(JSON.parse(p));
      }
    });

    const requests = [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "scan_local_folder", arguments: { folderPath: work } } },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "xray_local_file", arguments: { filePath: csvPath } } },
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "audit_local_code", arguments: { filePath: pyPath } } },
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "audit_local_dossier", arguments: { targetPath: pyPath } } },
    ];
    child.stdin.end(requests.map((r) => JSON.stringify(r)).join("\n") + "\n");

    await new Promise((resolve) => child.once("close", resolve));
    assert.equal(lines.length, 5);
    assert.equal(lines[0].result.serverInfo.name, "pubbug");
    const scanned = JSON.parse(lines[1].result.content[0].text);
    assert.ok(scanned.count >= 2);
    const xrayed = JSON.parse(lines[2].result.content[0].text);
    assert.equal(xrayed.filePath, csvPath);
    const audited = JSON.parse(lines[3].result.content[0].text);
    assert.equal(audited.findings.length, 1);
    const dossier = JSON.parse(lines[4].result.content[0].text);
    assert.equal(dossier.filesScanned, 1);
    assert.equal(dossier.receipt.status, "needs_review");
    assert.equal(dossier.codeFindings[0].rule, "presplit_scaling");
    assert.equal(audited.findings[0].rule, "presplit_scaling");
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("PUBBUG_LOCAL_FORENSICS=1 runs forensic MCP tools locally while keeping remote tools routed to PUBBUG_API_URL", async () => {
  const mcpBin = join(process.cwd(), "bin", "pubbug-mcp.mjs");
  const child = spawn(process.execPath, [mcpBin], {
    env: {
      ...process.env,
      PUBBUG_API_URL: "http://127.0.0.1:9",
      PUBBUG_LOCAL_FORENSICS: "1",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });

  const lines = [];
  let stdoutBuf = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdoutBuf += chunk;
    const parts = stdoutBuf.split("\n");
    stdoutBuf = parts.pop() ?? "";
    for (const p of parts) {
      if (p.trim()) lines.push(JSON.parse(p));
    }
  });

  const requests = [
    { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "instructions", arguments: {} } },
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "check_proof",
        arguments: { proof: { method: "product", inputs: [6, 7], reported: "42", operator: "=" } },
      },
    },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "next_paper", arguments: {} } },
  ];
  child.stdin.end(requests.map((r) => JSON.stringify(r)).join("\n") + "\n");

  await new Promise((resolve) => child.once("close", resolve));
  assert.equal(lines.length, 4);

  const toolNames = new Set(lines[0].result.tools.map((t) => t.name));
  assert.ok(toolNames.has("audit_paper"));
  assert.ok(toolNames.has("preflight_anti_fp"));
  assert.ok(toolNames.has("compare_local_spectra"));

  const instrText = lines[1].result.content[0].text;
  assert.ok(instrText.includes("within-group replicate duplicates"));

  const proofOut = JSON.parse(lines[2].result.content[0].text);
  assert.equal(proofOut.mismatch, false);

  assert.ok(lines[3].error, "non-forensic remote tools should still route to PUBBUG_API_URL");
});
