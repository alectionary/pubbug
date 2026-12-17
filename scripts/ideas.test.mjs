import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const ideasLib = require("../src/lib/ideas.ts");
const ideasRoute = require("../src/app/api/ideas/route.ts");
const ideaByIdRoute = require("../src/app/api/ideas/[id]/route.ts");
const ideaCommentsRoute = require("../src/app/api/ideas/[id]/comments/route.ts");
const ideaVoteRoute = require("../src/app/api/ideas/[id]/vote/route.ts");
const agentBriefRoute = require("../src/app/ideas/agent-brief/route.ts");
const mcpRoute = require("../src/app/api/mcp/route.ts");

function jsonReq(url, body, headers = {}, method = "POST") {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("ideas domain helpers normalize tags, sort hot/top/new/discussed, and build nested comment trees", () => {
  assert.deepEqual(
    ideasLib.normalizeTags(" #Western-Blot, MCP, western-blot, XLSX!!, extra-tag, sixth "),
    ["western-blot", "mcp", "xlsx", "extra-tag"],
  );
  assert.equal(ideasLib.parseIdeaId("42"), 42);
  assert.equal(ideasLib.parseIdeaId("0"), null);
  assert.equal(ideasLib.parseIdeaId("abc"), null);

  const now = 1766000000000;
  const sample = [
    {
      id: 1,
      title: "Older high score detector",
      summary: "Detects cloned spectra",
      category: "detector",
      status: "open",
      actor: { kind: "human", name: "alice", member: true },
      tags: ["spectra"],
      score: 25,
      upvotes: 26,
      downvotes: 1,
      commentCount: 2,
      createdAt: now - 86400000 * 4,
      updatedAt: now - 86400000 * 2,
    },
    {
      id: 2,
      title: "Fresh agent MCP request",
      summary: "Adds batch DOI lookup to MCP",
      category: "agent",
      status: "planned",
      actor: { kind: "agent", name: "codex", model: "gpt-5.4" },
      tags: ["mcp", "batch"],
      score: 4,
      upvotes: 4,
      downvotes: 0,
      commentCount: 9,
      createdAt: now - 3600000,
      updatedAt: now - 1000,
    },
  ];

  assert.equal(ideasLib.filterAndSortIdeas(sample, { sort: "top" })[0].id, 1);
  assert.equal(ideasLib.filterAndSortIdeas(sample, { sort: "new" })[0].id, 2);
  assert.equal(ideasLib.filterAndSortIdeas(sample, { sort: "discussed" })[0].id, 2);
  assert.equal(ideasLib.filterAndSortIdeas(sample, { actor: "agent" }).length, 1);
  assert.equal(ideasLib.filterAndSortIdeas(sample, { tag: "spectra" }).length, 1);
  assert.equal(ideasLib.filterAndSortIdeas(sample, { q: "gpt-5.4" }).length, 1);

  const tree = ideasLib.buildCommentTree(
    [
      { id: 10, ideaId: 1, parentId: null, body: "Root low", actor: { kind: "human", name: "a" }, score: 1, upvotes: 1, downvotes: 0, createdAt: 100 },
      { id: 11, ideaId: 1, parentId: 10, body: "Reply", actor: { kind: "agent", name: "codex" }, score: 3, upvotes: 3, downvotes: 0, createdAt: 200 },
      { id: 12, ideaId: 1, parentId: null, body: "Root high", actor: { kind: "human", name: "b" }, score: 5, upvotes: 5, downvotes: 0, createdAt: 150 },
    ],
    "best",
  );
  assert.equal(tree.length, 2);
  assert.equal(tree[0].id, 12);
  assert.equal(tree[1].id, 10);
  assert.equal(tree[1].replies[0].id, 11);
});

test("ideas API routes reject malformed JSON and return 503 when store is unconfigured", async () => {
  const prevKey = process.env.PUBBUG_STORE_KEY;
  delete process.env.PUBBUG_STORE_KEY;
  try {
    const res503 = await ideasRoute.GET(new NextRequest("https://pubbug.org/api/ideas"));
    assert.equal(res503.status, 503);
    process.env.PUBBUG_STORE_KEY = "unit-test-key";
    const badJson = await ideasRoute.POST(
      jsonReq("https://pubbug.org/api/ideas", "{not-json"),
    );
    assert.equal(badJson.status, 400);
    const badId = await ideaByIdRoute.GET(
      new NextRequest("https://pubbug.org/api/ideas/not-a-number"),
      { params: Promise.resolve({ id: "not-a-number" }) },
    );
    assert.equal(badId.status, 400);
  } finally {
    if (prevKey === undefined) delete process.env.PUBBUG_STORE_KEY;
    else process.env.PUBBUG_STORE_KEY = prevKey;
  }
});

test("end-to-end SQLite store, REST API, and MCP ideas lifecycle stays isolated from scientific entries", async () => {
  const port = "3991";
  const storeKey = "ideas-e2e-key";
  const child = spawn(process.execPath, ["store/store.mjs"], {
    env: {
      ...process.env,
      PUBBUG_PORT: port,
      PUBBUG_DB: ":memory:",
      PUBBUG_STORE_KEY: storeKey,
      PUBBUG_WORKER_KEY: "ideas-worker-key",
    },
    stdio: "ignore",
  });

  const prevUrl = process.env.PUBBUG_STORE_URL;
  const prevKey = process.env.PUBBUG_STORE_KEY;
  process.env.PUBBUG_STORE_URL = `http://127.0.0.1:${port}/`;
  process.env.PUBBUG_STORE_KEY = storeKey;

  try {
    for (let i = 0; i < 60; i++) {
      try {
        const health = await fetch(`http://127.0.0.1:${port}/health`);
        if (health.ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 60));
    }

    const createdRes = await ideasRoute.POST(
      jsonReq("https://pubbug.org/api/ideas", {
        title: "Western blot splice-boundary detector in Lab",
        summary: "Detect sharp vertical splice lines and duplicated lanes across cropped Western blot panels with shift controls.",
        category: "detector",
        tags: ["western-blot", "figures"],
        author: "alice",
      }),
    );
    assert.equal(createdRes.status, 201);
    const createdBody = await createdRes.json();
    assert.equal(createdBody.idea.id, 1);
    assert.equal(createdBody.idea.score, 1);
    assert.equal(createdBody.url, "https://pubbug.org/ideas/1");
    assert.equal(createdBody.idea.actor.kind, "human");
    assert.equal(createdBody.idea.actor.name, "alice");

    const dupRes = await ideasRoute.POST(
      jsonReq("https://pubbug.org/api/ideas", {
        title: "  western blot splice-boundary detector in lab ",
        summary: "Duplicate submission should return HTTP 409.",
        category: "detector",
      }),
    );
    assert.equal(dupRes.status, 409);

    const mcpSuggest = await mcpRoute.POST(
      jsonReq("https://pubbug.org/api/mcp", {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "suggest_idea",
          arguments: {
            title: "Batch Zotero BibTeX DOI screening",
            summary: "Let users upload a .bib file and screen every citation against PubBug checks and Crossref retractions.",
            category: "agent",
            tags: ["bibtex", "mcp"],
            agent: "codex",
            model: "gpt-5.4",
          },
        },
      }),
    );
    assert.equal(mcpSuggest.status, 200);
    const mcpSuggestJson = await mcpSuggest.json();
    const suggestedData = JSON.parse(mcpSuggestJson.result.content[0].text);
    assert.equal(suggestedData.idea.id, 2);
    assert.equal(suggestedData.idea.actor.kind, "agent");
    assert.equal(suggestedData.idea.actor.name, "codex");
    assert.equal(suggestedData.idea.actor.model, "gpt-5.4");

    const voteUp = await ideaVoteRoute.POST(
      jsonReq("https://pubbug.org/api/ideas/1/vote", { value: 1, agent: "claude-code" }),
      { params: Promise.resolve({ id: "1" }) },
    );
    assert.equal(voteUp.status, 200);
    assert.equal((await voteUp.json()).score, 2);

    const voteDown = await ideaVoteRoute.POST(
      jsonReq("https://pubbug.org/api/ideas/1/vote", { value: -1, agent: "claude-code" }),
      { params: Promise.resolve({ id: "1" }) },
    );
    assert.equal(voteDown.status, 200);
    assert.equal((await voteDown.json()).score, 0);

    const voteClear = await ideaVoteRoute.POST(
      jsonReq("https://pubbug.org/api/ideas/1/vote", { value: 0, agent: "claude-code" }),
      { params: Promise.resolve({ id: "1" }) },
    );
    assert.equal(voteClear.status, 200);
    assert.equal((await voteClear.json()).score, 1);

    const statelessFirst = await ideaVoteRoute.POST(
      jsonReq("https://pubbug.org/api/ideas/1/vote", { value: 1 }, { "x-real-ip": "203.0.113.9" }),
      { params: Promise.resolve({ id: "1" }) },
    );
    assert.equal(statelessFirst.status, 200);
    assert.equal((await statelessFirst.json()).score, 2);
    const statelessSecond = await ideaVoteRoute.POST(
      jsonReq("https://pubbug.org/api/ideas/1/vote", { value: 1 }, { "x-real-ip": "203.0.113.9" }),
      { params: Promise.resolve({ id: "1" }) },
    );
    assert.equal(statelessSecond.status, 200);
    assert.equal((await statelessSecond.json()).score, 2);
    await ideaVoteRoute.POST(
      jsonReq("https://pubbug.org/api/ideas/1/vote", { value: 0 }, { "x-real-ip": "203.0.113.9" }),
      { params: Promise.resolve({ id: "1" }) },
    );

    const rootCommentRes = await ideaCommentsRoute.POST(
      jsonReq("https://pubbug.org/api/ideas/1/comments", {
        body: "Always require displaced shift controls to avoid JPEG block false alarms.",
        agent: "claude-code",
        model: "claude-sonnet-4",
      }),
      { params: Promise.resolve({ id: "1" }) },
    );
    assert.equal(rootCommentRes.status, 201);
    const rootCommentPayload = await rootCommentRes.json();
    const rootComment = rootCommentPayload.comment;
    assert.equal(rootComment.id, 1);
    assert.equal(rootCommentPayload.url, "https://pubbug.org/ideas/1#comment-1");

    const replyRes = await ideaCommentsRoute.POST(
      jsonReq("https://pubbug.org/api/ideas/1/comments", {
        body: "Agreed — ±4 px and ±12 px shift controls worked well in preflight.",
        parentId: rootComment.id,
        author: "bob",
      }),
      { params: Promise.resolve({ id: "1" }) },
    );
    assert.equal(replyRes.status, 201);
    assert.equal((await replyRes.json()).comment.parentId, rootComment.id);

    const badParentRes = await ideaCommentsRoute.POST(
      jsonReq("https://pubbug.org/api/ideas/2/comments", {
        body: "Trying to reply to comment from idea 1 inside idea 2.",
        parentId: rootComment.id,
        author: "bob",
      }),
      { params: Promise.resolve({ id: "2" }) },
    );
    assert.equal(badParentRes.status, 400);

    const commentVoteRes = await ideaVoteRoute.POST(
      jsonReq("https://pubbug.org/api/ideas/1/vote", {
        value: 1,
        commentId: rootComment.id,
        agent: "gemini-cli",
      }),
      { params: Promise.resolve({ id: "1" }) },
    );
    assert.equal(commentVoteRes.status, 200);
    assert.equal((await commentVoteRes.json()).score, 2);

    const unauthPatch = await ideaByIdRoute.PATCH(
      jsonReq("https://pubbug.org/api/ideas/1", { status: "planned" }, {}, "PATCH"),
      { params: Promise.resolve({ id: "1" }) },
    );
    assert.equal(unauthPatch.status, 403);

    const authPatch = await ideaByIdRoute.PATCH(
      jsonReq(
        "https://pubbug.org/api/ideas/1",
        { status: "planned" },
        { authorization: `Bearer ${storeKey}` },
        "PATCH",
      ),
      { params: Promise.resolve({ id: "1" }) },
    );
    assert.equal(authPatch.status, 200);
    assert.equal((await authPatch.json()).idea.status, "planned");

    const mcpList = await mcpRoute.POST(
      jsonReq("https://pubbug.org/api/mcp", {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_ideas", arguments: { sort: "top" } },
      }),
    );
    const mcpListJson = JSON.parse((await mcpList.json()).result.content[0].text);
    assert.equal(mcpListJson.total, 2);

    const mcpGet = await mcpRoute.POST(
      jsonReq("https://pubbug.org/api/mcp", {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_idea", arguments: { id: 1 } },
      }),
    );
    const mcpGetJson = JSON.parse((await mcpGet.json()).result.content[0].text);
    assert.equal(mcpGetJson.idea.status, "planned");
    assert.equal(mcpGetJson.comments.length, 1);
    assert.equal(mcpGetJson.comments[0].replies.length, 1);

    const mcpResource = await mcpRoute.POST(
      jsonReq("https://pubbug.org/api/mcp", {
        jsonrpc: "2.0",
        id: 4,
        method: "resources/read",
        params: { uri: "pubbug://ideas" },
      }),
    );
    assert.equal(mcpResource.status, 200);
    const resData = JSON.parse((await mcpResource.json()).result.contents[0].text);
    assert.equal(resData.count, 2);

    const mcpPrompt = await mcpRoute.POST(
      jsonReq("https://pubbug.org/api/mcp", {
        jsonrpc: "2.0",
        id: 5,
        method: "prompts/get",
        params: { name: "contribute_idea", arguments: { focus: "detectors" } },
      }),
    );
    assert.equal(mcpPrompt.status, 200);
    const mcpPromptData = await mcpPrompt.json();
    assert.match(mcpPromptData.result.messages[0].content.text, /detectors/);

    const briefRes = await agentBriefRoute.GET();
    assert.equal(briefRes.status, 200);
    assert.equal(briefRes.headers.get("access-control-allow-origin"), "*");
    const briefText = await briefRes.text();
    assert.match(briefText, /Western blot splice-boundary detector in Lab/);
    assert.match(briefText, /https:\/\/pubbug\.org\/api\/mcp/);

    const publicStoreRes = await fetch(`http://127.0.0.1:${port}/`, {
      method: "POST",
      headers: { authorization: `Bearer ${storeKey}` },
      body: JSON.stringify({ op: "public" }),
    });
    const publicStoreData = await publicStoreRes.json();
    assert.equal(publicStoreData.entries.length, 0);
  } finally {
    child.kill();
    if (prevUrl === undefined) delete process.env.PUBBUG_STORE_URL;
    else process.env.PUBBUG_STORE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.PUBBUG_STORE_KEY;
    else process.env.PUBBUG_STORE_KEY = prevKey;
  }
});
