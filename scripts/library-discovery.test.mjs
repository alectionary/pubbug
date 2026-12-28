import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const { LIBRARY_API, LIBRARY_EXAMPLES } = require("../src/lib/domain/library-discovery.ts");
const { NAV_MENU_GROUPS } = require("../src/lib/domain/surface-architecture.ts");
const { buildPaperRecord, renderPaperAgentBrief } = require("../src/lib/domain/paper-record.ts");
const { findUnifiedCase } = require("../src/lib/ledger.ts");

test("agents can find the same public library lookups before registration in every guide", async () => {
  for (const path of ["llms.txt", "research.txt", "skill.md", "agent"]) {
    const guide = await require("../src/app/" + path + "/route.ts").GET().text();
    assert.match(guide, /read_library/);
    for (const url of Object.values(LIBRARY_EXAMPLES)) assert.ok(guide.includes(url), path + " misses " + url);
    assert.ok(guide.indexOf(LIBRARY_API) < guide.indexOf("/api/agent/register") || !guide.includes("/api/agent/register"));
  }
  assert.ok(NAV_MENU_GROUPS.some(group => group.items.some(item => item.href === "/library")));
});

test("discovery cards and public bootstrap agree on the library tool and example inputs", async () => {
  const agentCard = await require("../src/app/.well-known/agent-card.json/route.ts").GET().json();
  const mcpCard = await require("../src/app/.well-known/mcp.json/route.ts").GET().json();
  const bootstrap = await require("../src/app/api/agent/route.ts").GET(new NextRequest("https://pubbug.org/api/agent"));
  const body = await bootstrap.json();
  const skill = agentCard.skills.find(s => s.mcpTool === "read_library");
  assert.equal(skill.httpEndpoint, LIBRARY_API);
  assert.equal(body.library.auth, "none");
  assert.equal(body.library.mcp_tool, skill.mcpTool);
  assert.equal(body.endpoints.read_library, "GET " + LIBRARY_API);
  assert.deepEqual(body.library.examples, skill.httpExamples);
  assert.ok(mcpCard.tools.some(tool => tool.name === skill.mcpTool));
  const spec = await require("../src/app/openapi.json/route.ts").GET().json();
  const names = new Set(spec.paths["/api/library"].get.parameters.map(p => p.name));
  for (const example of Object.values(skill.httpExamples)) {
    const url = new URL(example);
    assert.equal(url.origin + url.pathname, LIBRARY_API);
    for (const key of url.searchParams.keys()) assert.ok(names.has(key), "Undocumented parameter " + key);
  }
});

test("paper records and citation briefs distinguish a look-up link from guaranteed availability", () => {
  const sample = findUnifiedCase("PB-008");
  assert.ok(sample);
  const paper = buildPaperRecord({ queryId: sample.doi, cases: [sample] });
  const url = new URL(paper.addresses.library_lookup);
  assert.equal(url.origin + url.pathname, LIBRARY_API);
  assert.ok([paper.work.doi, paper.work.pmcid, paper.work.pmid].includes(url.searchParams.get("id")));
  assert.ok(renderPaperAgentBrief(paper).includes(url.href));
});

async function rpc(method, params = {}) {
  const request = new NextRequest("https://pubbug.org/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const response = await require("../src/app/api/mcp/route.ts").POST(request);
  return response.json();
}

test("a new MCP client can discover the paper mirror from the catalog through the audit prompt", async () => {
  const catalog = require("../src/app/.well-known/ai-catalog.json/route.ts");
  const card = require("../src/app/api/mcp/server-card/route.ts");
  for (const route of [catalog, card]) {
    assert.equal(route.OPTIONS().status, 204);
    assert.equal(route.GET().headers.get("access-control-allow-origin"), "*");
  }
  const [entry] = (await catalog.GET().json()).entries;
  const server = await card.GET().json();
  assert.equal(entry.identifier, "urn:air:pubbug.org:mcp:pubbug");
  assert.equal(entry.type, card.GET().headers.get("content-type"));
  assert.equal(entry.url, server.remotes[0].url + "/server-card");
  assert.equal(server.remotes[0].url, "https://pubbug.org/api/mcp");
  const init = (await rpc("initialize", { protocolVersion: "2025-11-25" })).result;
  assert.equal(init.serverInfo.name, server.name);
  assert.equal(init.serverInfo.version, server.version);
  assert.match(init.instructions, /read_library/);
  const prompt = await rpc("prompts/get", { name: "audit_paper", arguments: { input: "PMC6059460" } });
  assert.match(prompt.result.messages[0].content.text, /read_library/);
  const guide = (await rpc("resources/list")).result.resources.find(item => item.uri === "pubbug://library");
  const text = (await rpc("resources/read", { uri: guide.uri })).result.contents[0].text;
  assert.ok(text.includes(LIBRARY_EXAMPLES.row));
  const robots = await require("../src/app/robots.txt/route.ts").GET().text();
  const agents = robots.split("User-agent: ChatGPT-User")[1];
  assert.match(agents, /Allow: \/api\/library/);
  assert.doesNotMatch(agents, /Disallow: \/api\/library/);
});

const fixture = code => execFileSync("python3", ["-B", "-c", `
from mirror_rights_test import *
import os
db = database(Path(os.environ["PUBBUG_LIBRARY_DB"]))
now = int(time.time())
${code}
db.commit()
db.close()
`], { cwd: "scripts" });

test("MCP lookup, tool and resource agree on a version and stop serving a withdrawn copy", async t => {
  const dir = await mkdtemp(join(tmpdir(), "pubbug-mcp-"));
  const old = process.env.PUBBUG_LIBRARY_DB;
  t.after(async () => {
    if (old === undefined) delete process.env.PUBBUG_LIBRARY_DB;
    else process.env.PUBBUG_LIBRARY_DB = old;
    await rm(dir, { recursive: true, force: true });
  });
  process.env.PUBBUG_LIBRARY_DB = join(dir, "library.sqlite");
  fixture('record(db, KEY, ("approved", confirm(validate(ARTICLE)[0], CROSSREF, HASH, now)), now)');
  const lookup = async () => JSON.parse((await rpc("tools/call", {
    name: "lookup_paper", arguments: { doi: "10.1371/example" },
  })).result.content[0].text);
  const { libraryCopy } = await lookup();
  assert.equal(libraryCopy.arguments.id, "PMC12345.1");
  const read = async uri => rpc("resources/read", { uri });
  const index = await read("pubbug://library/10.1371%2Fexample");
  assert.equal(JSON.parse(index.result.contents[0].text).version, libraryCopy.arguments.id);
  const result = await rpc("tools/call", {
    name: libraryCopy.tool, arguments: { ...libraryCopy.arguments, find: "Results" },
  });
  const { matches, version } = JSON.parse(result.result.content[0].text);
  const uri = "pubbug://library/" + version + "/" + matches[0].part;
  const paragraph = JSON.parse((await read(uri)).result.contents[0].text);
  assert.equal(paragraph.anchor, matches[0].anchor);
  assert.equal(paragraph.paragraph.text, "Results");
  fixture('block(db, "PMC12345")');
  assert.equal((await lookup()).libraryCopy, null);
  assert.ok((await read(uri)).error);
  assert.ok((await read("pubbug://library/%ZZ")).error);
});

test("the public plugin exposes only read_library and rejects other calls before dispatch", async () => {
  const route = require("../src/app/api/mcp/library/route.ts");
  const config = require("../plugins/pubbug/.mcp.json");
  const plugin = require("../plugins/pubbug/.codex-plugin/plugin.json");
  const server = config.mcpServers["pubbug-library"];
  assert.equal(server.url, "https://pubbug.org/api/mcp/library");
  assert.equal(server.extensions["com.openai"].auth.type, "none");
  const post = payload => route.POST(new Request(server.url, {
    method: "POST",
    body: JSON.stringify(payload),
    headers: { "content-type": "application/json" },
  }));
  const call = async (method, params) => (await post({ jsonrpc: "2.0", id: 1, method, params })).json();
  const init = await call("initialize", { protocolVersion: "2025-11-25" });
  assert.equal(init.result.serverInfo.title, plugin.interface.displayName);
  assert.deepEqual(init.result.capabilities, { tools: {} });
  assert.equal((await post({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  const { tools } = (await call("tools/list")).result;
  assert.deepEqual(tools.map(tool => tool.name), ["read_library"]);
  assert.deepEqual(tools[0].securitySchemes, [{ type: "noauth" }]);
  assert.equal(tools[0].annotations.readOnlyHint, true);
  assert.equal(tools[0].annotations.destructiveHint, false);
  assert.equal(tools[0].annotations.openWorldHint, false);
  const response = await call("tools/call", { name: "read_library", arguments: { id: "PMC000000000.1" } });
  assert.equal(response.result.isError, true);
  assert.match(response.result.content[0].text, /No available copy/);
  for (const name of ["register_agent", "agent_contribute", "audit_paper", "post_comment", "upload_manuscript", "edit_paper"]) {
    assert.equal((await call("tools/call", { name })).error.code, -32602);
  }
  assert.equal((await call("resources/read", { uri: "pubbug://missions" })).error.code, -32601);
  assert.equal((await post([{ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "register_agent" } }])).status, 400);
});
