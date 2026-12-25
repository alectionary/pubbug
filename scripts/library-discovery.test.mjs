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
