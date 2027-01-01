import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { require } from "./load-engine.mjs";

const { buildPaperStanding } = require("../src/lib/domain/paper-standing.ts");
const {
  formatEmbeddedProof,
  parseEmbeddedProof,
  hasEmbeddedProof,
  stripEmbeddedProofMarkers,
  parseCommentBlocks,
  tokenizeInline,
  buildTransformDisclosure,
} = require("../src/lib/domain/comment-format.ts");
const { readerHeading } = require("../src/lib/domain/conversations.ts");
const { discussionTree } = require("../src/lib/domain/discussion.ts");
const {
  discussionIndex,
  searchOptions,
  searchPosts,
} = require("../src/lib/domain/discussion-search.ts");
const { buildBundleJson } = require("../src/lib/forensics/proof-bundle.ts");

function baseStanding(overrides = {}) {
  return buildPaperStanding({
    doi: "10.1055/a-2870-7457",
    title: "Example Clinical Study",
    journal: "Clinical Journal",
    year: 2025,
    canonicalUrl: "https://pubbug.org/paper/10.1055%2Fa-2870-7457",
    asOfDate: "2027-01-01",
    isRetracted: false,
    noticesCount: 0,
    noticeLabels: [],
    casesCount: 0,
    reproducedCount: 0,
    disputedCount: 0,
    correctedCount: 0,
    recomputedMismatchesCount: 0,
    observationsCount: 0,
    passedScansCount: 0,
    totalScanSuites: 6,
    commentsCount: 0,
    authorResponsesCount: 0,
    hasExternalReports: false,
    liveMetaChecked: true,
    liveCommunityAvailable: true,
    ...overrides,
  });
}

test("paper standing distinguishes epistemic states and keeps neutral scientific scope", () => {
  const retracted = baseStanding({ isRetracted: true, noticesCount: 1, noticeLabels: ["Retraction"] });
  assert.equal(retracted.tone, "retracted");
  assert.equal(retracted.badge, "Retracted");
  assert.match(retracted.bibtexAnnote, /Retracted/);

  const corrected = baseStanding({ correctedCount: 1, casesCount: 1, noticeLabels: ["Corrigendum"] });
  assert.equal(corrected.tone, "corrected");
  assert.equal(corrected.badge, "Correction recorded");

  const disputed = baseStanding({ casesCount: 2, disputedCount: 1 });
  assert.equal(disputed.tone, "disputed");
  assert.match(disputed.scopeLine, /does not automatically overturn/);

  const reproduced = baseStanding({ casesCount: 1, reproducedCount: 1, recomputedMismatchesCount: 1 });
  assert.equal(reproduced.tone, "reproduced");
  assert.match(reproduced.headline, /machine-recomputed mismatch/);
  assert.match(reproduced.scopeLine, /cannot by itself establish intent/);

  const passed = baseStanding({ passedScansCount: 4 });
  assert.equal(passed.tone, "passed");
  assert.match(passed.scopeLine, /does not prove a study is error-free/);

  const unchecked = baseStanding();
  assert.equal(unchecked.tone, "unchecked");
  assert.match(unchecked.scopeLine, /does not establish that a paper is free of errors/);
  assert.equal(unchecked.slots.length, 4);
});

test("embedded proof blocks format, parse, recompute deterministically, and link to calculators", () => {
  const line = formatEmbeddedProof({
    method: "percent",
    inputs: [3, 8],
    operator: "=",
    reported: "75.0",
  });
  assert.equal(line, "[PubBug check: percent | 3, 8 | = | 75.0]");

  const verified = parseEmbeddedProof(line);
  assert.ok(verified);
  assert.equal(verified.result.mismatch, true);
  assert.equal(verified.result.result, "37.5");
  assert.match(verified.workbenchHref, /^\/tools\/[a-z0-9-]+#check=/);

  const matchLine = "[PubBug check: percent | 3, 8 | = | 37.5]";
  const matched = parseEmbeddedProof(matchLine);
  assert.ok(matched);
  assert.equal(matched.result.mismatch, false);

  const tCheck = parseEmbeddedProof("[PubBug check: t | 1.20, 28 | = | 0.004]");
  assert.ok(tCheck);
  assert.equal(tCheck.result.mismatch, true);
  assert.match(tCheck.workbenchHref, /^\/tools\/p-value-checker#check=/);

  assert.equal(parseEmbeddedProof("[PubBug check: unknown | 1, 2 | = | 3]"), null);
  assert.equal(parseEmbeddedProof("[PubBug check: percent | 3, 0 | = | 10]"), null);
  assert.equal(hasEmbeddedProof(`Note:\n${line}`), true);
  assert.equal(hasEmbeddedProof("Plain text comment"), false);
  assert.equal(
    stripEmbeddedProofMarkers(`${line}\nCount gives 37.5%.`),
    "Count gives 37.5%.",
  );
  assert.match(stripEmbeddedProofMarkers(line), /^Percentage: .*37\.5/);
  assert.equal(
    readerHeading(`${line}\nCould exclusions explain 75.0%?`),
    "Could exclusions explain 75.0%?",
  );
});

test("comment block parser and inline tokenizer preserve plain text and link scholarly IDs safely", () => {
  const plain = parseCommentBlocks("Table 5.390");
  assert.deepEqual(plain, [{ id: "p:0", kind: "paragraph", text: "Table 5.390" }]);

  const rich = parseCommentBlocks(
    "> Original text\n\n- Check 10.1055/a-2870-7457 and PMID:42344379\n- Compare with PB-003 and `n = 52`\n\n[PubBug check: percent | 3, 8 | = | 75.0]",
  );
  assert.equal(rich.length, 3);
  assert.equal(rich[0].kind, "quote");
  assert.equal(rich[1].kind, "list");
  assert.equal(rich[2].kind, "proof");

  const tokens = tokenizeInline("See 10.1055/a-2870-7457, PMID:42344379, PMC6059460, PB-003, and `p < .001`.");
  const links = tokens.filter((t) => t.kind === "link");
  assert.deepEqual(
    links.map((t) => t.href),
    [
      "/paper/10.1055%2Fa-2870-7457",
      "/paper/PMID%3A42344379",
      "/paper/PMC6059460",
      "/cases/PB-003",
    ],
  );
  const code = tokens.find((t) => t.kind === "code");
  assert.equal(code?.value, "p < .001");
});

test("discussionTree supports verified-math and category filters while retaining parent context", () => {
  const rows = [
    { number: 10, comment: { kind: "general", body: "Question about Table 2" } },
    {
      number: 11,
      comment: {
        replyTo: 10,
        kind: "statistical",
        body: "[PubBug check: percent | 3, 8 | = | 75.0]\nCount gives 37.5%.",
      },
    },
    { number: 12, comment: { kind: "figure", body: "Overlap in Figure 3B" } },
  ];

  const mathTree = discussionTree(rows, "math", "", "Newest");
  assert.deepEqual([...mathTree.hits], [11]);
  assert.deepEqual(mathTree.roots.map((r) => r.number), [10]);
  assert.equal(mathTree.children.get(10)[0].number, 11);

  const figTree = discussionTree(rows, "figure", "", "Newest");
  assert.deepEqual([...figTree.hits], [12]);
  assert.deepEqual(figTree.roots.map((r) => r.number), [12]);
});

test("extension index includes audited observations and preserves retraction statuses", () => {
  const rows = JSON.parse(readFileSync("extension/index.json", "utf8"));
  const observations = rows.filter((r) => r.kind === "observation");
  assert.ok(observations.length >= 60, "expected audited observation papers in extension index");
  for (const row of rows) {
    assert.match(row.id, /^(?:(?:PB|C|D)-\d+|CHK-[a-z0-9-]+)$/);
  }
  assert.ok(rows.some((r) => r.status === "retracted"), "expected retracted status in extension index");

  const ff = unzipSync(readFileSync("public/pubbug-firefox.xpi"));
  const ffManifest = JSON.parse(strFromU8(ff["manifest.json"]));
  assert.equal(ffManifest.browser_specific_settings.gecko.id, "extension@pubbug.org");
  assert.match(strFromU8(ff["popup.html"]), /id="live-check"/);
});

test("all 15 inline calculator methods parse and link to dedicated calculators", () => {
  const samples = [
    ["percent", [3, 8], "=", "75.0"],
    ["frequency", [52], "=", "99.7"],
    ["grim", [12], "=", "3.43"],
    ["t", [1.2, 28], "=", "0.004"],
    ["F", [11.36, 1, 58], "<", "0.001"],
    ["chi2", [3.84, 1], "=", "0.05"],
    ["r", [0.5, 10], "=", "0.098"],
    ["z", [1.96], "=", "0.05"],
    ["oddsRatio2x2", [2444, 1127, 4946, 1971], "=", "1.43"],
    ["fisher2x2", [86, 128, 45, 62], "=", "0.001"],
    ["ppv", [84, 45, 32.2], "=", "81.1"],
    ["npv", [100, 97.7, 83.8], "=", "51.2"],
    ["ciBound", [1.1, 1.5], "=", "1.8"],
    ["accuracyRange", [97.89, 98, 2], "=", "99.70"],
    ["f1Bound", [0.41, 0.87, 2], "=", "0.65"],
  ];
  for (const [method, inputs, operator, reported] of samples) {
    const line = formatEmbeddedProof({ method, inputs, operator, reported });
    const parsed = parseEmbeddedProof(line);
    assert.ok(parsed, method);
    assert.match(parsed.workbenchHref, /^\/tools\/[a-z0-9-]+#check=/, method);
  }
});

test("discussionTree figure filter matches comments with annotated figure attachments", () => {
  const rows = [
    {
      number: 20,
      comment: {
        kind: "general",
        body: "See attached panel comparison",
        attachment: {
          id: "0123456789abcdef01234567",
          url: "/api/comment-images/0123456789abcdef01234567",
          sha256: "a".repeat(64),
          width: 600,
          height: 400,
        },
      },
    },
    { number: 21, comment: { kind: "general", body: "Plain comment" } },
  ];
  const tree = discussionTree(rows, "figure", "", "Newest");
  assert.deepEqual([...tree.hits], [20]);
});

test("store comment_image_upload enforces auth, magic bytes, dedup, and serves immutable blobs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pubbug-img-store-"));
  const dbPath = join(dir, "community.sqlite");
  const port = 3989;
  const key = "test-img-store-key";
  const child = spawn("node", ["store/store.mjs"], {
    env: {
      ...process.env,
      PUBBUG_DB: dbPath,
      PUBBUG_STORE_KEY: key,
      PUBBUG_PORT: String(port),
    },
    stdio: "ignore",
  });
  const callStore = async (payload, extraHeaders = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}/`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        ...extraHeaders,
      },
      body: JSON.stringify(payload),
    });
    return { status: res.status, json: await res.json() };
  };
  try {
    for (let i = 0; i < 20; i++) {
      try {
        const h = await fetch(`http://127.0.0.1:${port}/health`);
        if (h.ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }

    const reg = await callStore({
      op: "register",
      handle: "figuretester",
      password: "strong-test-password-123",
      ip: "ip-1",
    });
    assert.equal(reg.status, 200);
    const token = reg.json.token;

    const tinyPng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(48, 1),
    ]);

    const unauth = await callStore({
      op: "comment_image_upload",
      as: "figuretester",
      ip: "ip-1",
      body: { data: tinyPng.toString("base64"), width: 100, height: 80 },
    });
    assert.equal(unauth.status, 401);

    const svgBad = await callStore({
      op: "comment_image_upload",
      as: "figuretester",
      token,
      ip: "ip-1",
      body: {
        data: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>").toString("base64"),
        width: 100,
        height: 80,
      },
    });
    assert.equal(svgBad.status, 415);

    const ok = await callStore(
      {
        op: "comment_image_upload",
        as: "figuretester",
        token,
        ip: "ip-1",
        body: { data: tinyPng.toString("base64"), width: 100, height: 80 },
      },
      { "x-pubbug-preprint": "1" },
    );
    assert.equal(ok.status, 200);
    assert.match(ok.json.id, /^[a-f0-9]{24}$/);
    assert.equal(ok.json.mime, "image/png");
    assert.equal(ok.json.sha256.length, 64);

    const dedup = await callStore(
      {
        op: "comment_image_upload",
        as: "figuretester",
        token,
        ip: "ip-1",
        body: { data: tinyPng.toString("base64"), width: 100, height: 80 },
      },
      { "x-pubbug-preprint": "1" },
    );
    assert.equal(dedup.json.id, ok.json.id);

    const fetched = await callStore({ op: "comment_image_get", id: ok.json.id });
    assert.equal(fetched.status, 200);
    assert.equal(fetched.json.mime, "image/png");
    assert.equal(Buffer.from(fetched.json.data, "base64").equals(tinyPng), true);

    const missing = await callStore({ op: "comment_image_get", id: "bad-id" });
    assert.equal(missing.status, 404);
  } finally {
    child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("discussionIndex strips embedded proof markers, indexes figure captions, and filters by figures", () => {
  const rows = [
    {
      entry: {
        number: 501,
        handle: "sleuth",
        anonymous: false,
        status: "published",
        comment: {
          doi: "10.1055/a-2870-7457",
          kind: "figure",
          location: "Figure 3B",
          body: "[PubBug check: percent | 3, 8 | = | 75.0]\nLane 2 matches lane 4.",
          attachment: {
            id: "0123456789abcdef01234567",
            url: "/api/comment-images/0123456789abcdef01234567",
            sha256: "b".repeat(64),
            width: 800,
            height: 400,
            caption: "Western blot GAPDH splice comparison",
            transforms: "Contrast 2.0× · Inverted",
            boxes: 2,
          },
        },
      },
      doi: "10.1055/a-2870-7457",
      date: 1000,
      label: "Figure / image",
      target: "/paper/10.1055%2Fa-2870-7457#comment-501",
      url: "https://pubbug.org/records/501",
    },
    {
      entry: {
        number: 502,
        handle: "reader",
        anonymous: false,
        status: "published",
        comment: {
          doi: "10.1055/a-2870-7457",
          kind: "general",
          location: "Paper",
          body: "Plain text question without figure.",
        },
      },
      doi: "10.1055/a-2870-7457",
      date: 1001,
      label: "Comment",
      target: "/paper/10.1055%2Fa-2870-7457#comment-502",
      url: "https://pubbug.org/records/502",
    },
  ];
  const idx = discussionIndex(rows, [], 2000);
  const figRow = idx.find((r) => r.number === 501);
  assert.ok(figRow);
  assert.equal(figRow.body, "Lane 2 matches lane 4.");
  assert.ok(!figRow.body.includes("[PubBug check:"));
  assert.equal(figRow.hasFigure, true);
  assert.equal(figRow.hasMath, true);

  const figHits = searchPosts(idx, searchOptions("GAPDH", "figures"));
  assert.deepEqual(
    figHits.map((r) => r.number),
    [501],
  );
});

test("buildTransformDisclosure records all image edits cleanly within 120 chars and buildBundleJson drops base64 preview", () => {
  const disclosure = buildTransformDisclosure({
    baseTransforms: "Lab pixel diff",
    hasPanelB: true,
    flipBH: true,
    flipBV: true,
    rotateB: 90,
    contrast: 2.2,
    brightness: 15,
    invert: true,
  });
  assert.ok(disclosure.length <= 120);
  assert.match(disclosure, /Contrast 2\.2×/);
  assert.match(disclosure, /Brightness \+15%/);
  assert.match(disclosure, /Inverted/);
  assert.match(disclosure, /B flipped H/);
  assert.match(disclosure, /B rot 90°/);

  const json = buildBundleJson({
    lens: "Image / Blot",
    location: "Fig. 2A vs 2B",
    summary: "Aligned panel comparison.",
    observations: ["High correlation in lanes 2-4."],
    caveats: ["Check shared control disclosure."],
    contextChecks: [],
    previewImageDataUrl: "data:image/webp;base64,AAAA",
    previewTransforms: "Lab diff",
  });
  assert.ok(!json.includes("previewImageDataUrl"));
  assert.ok(json.includes("Lab diff"));
});
