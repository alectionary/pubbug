import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { zipSync, strToU8 } from "fflate";
import { require } from "./load-engine.mjs";

const connection = require("@/app/author-review/connection");
const authorReview = require("@/lib/author-review");
const evidenceMap = require("@/lib/evidence-map");
const studio = require("@/lib/studio");
const studioEvidence = require("@/lib/studio-evidence");

test("Companion pairing and status succeed for non-Codex local agents (agy, claude, gemini, opencode)", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push({ url, opts });
    if (url.endsWith("/pair")) {
      const body = JSON.parse(opts.body);
      if (body.code === "111111") {
        return new Response(
          JSON.stringify({
            sessionToken: "tok-agy",
            codex: false,
            agy: true,
            claude: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (body.code === "222222") {
        return new Response(
          JSON.stringify({
            sessionToken: "tok-multi",
            codex: false,
            claude: true,
            gemini: true,
            opencode: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (body.code === "333333") {
        return new Response(
          JSON.stringify({
            sessionToken: "tok-codex-first",
            codex: true,
            agy: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          sessionToken: "tok-empty",
          codex: false,
          claude: false,
          agy: false,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.endsWith("/status")) {
      return new Response(
        JSON.stringify({ codex: false, claude: true, agy: true }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    throw Error("Unexpected URL: " + url);
  });

  const agyOnly = await connection.pair("111111");
  assert.equal(agyOnly.token, "tok-agy");
  assert.equal(agyOnly.provider, "agy");
  assert.deepEqual(agyOnly.providers, ["agy"]);

  const multi = await connection.pair("222222");
  assert.equal(multi.token, "tok-multi");
  assert.equal(multi.provider, "claude");
  assert.deepEqual(multi.providers, ["claude", "gemini", "opencode"]);

  const withCodex = await connection.pair("333333");
  assert.equal(withCodex.provider, "codex");
  assert.deepEqual(withCodex.providers, ["codex", "agy"]);

  await assert.rejects(
    connection.pair("000000"),
    /at least one local agent/i,
  );

  const active = await connection.activeCompanion(
    "tok-agy",
    new AbortController().signal,
  );
  assert.deepEqual(active, ["claude", "agy"]);
});

test("send routes Companion CLI providers and all BYOK providers (anthropic, gemini-api, openrouter, custom)", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push({ url, opts });
    if (url === "http://127.0.0.1:3976/run") {
      const ndjson =
        JSON.stringify({ kind: "progress", message: "Running" }) +
        "\n" +
        JSON.stringify({ kind: "result", text: "companion-ok" }) +
        "\n";
      return new Response(ndjson, {
        status: 200,
        headers: { "Content-Type": "application/x-ndjson" },
      });
    }
    const payload = url.includes("anthropic.com")
      ? {
          type: "content_block_delta",
          delta: { type: "text_delta", text: "anthropic-ok" },
        }
      : url.includes("googleapis.com")
        ? {
            candidates: [
              { content: { parts: [{ text: "gemini-ok" }] } },
            ],
          }
        : {
            choices: [
              {
                delta: {
                  content: url.includes("openrouter.ai")
                    ? "openrouter-ok"
                    : "ollama-ok",
                },
              },
            ],
          };
    return new Response("data: " + JSON.stringify(payload) + "\n\n", {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    });
  });

  const signal = new AbortController().signal;

  const agyRes = await connection.send(
    {
      mode: "companion",
      token: "sess-123",
      provider: "agy",
      model: "gemini-4-hydrogen",
    },
    "audit prompt",
    signal,
  );
  assert.equal(agyRes, "companion-ok");
  const agyBody = JSON.parse(calls[0].opts.body);
  assert.equal(agyBody.provider, "agy");
  assert.equal(agyBody.model, "gemini-4-hydrogen");
  assert.equal(calls[0].opts.headers["X-PubBug-Session"], "sess-123");

  const anthRes = await connection.send(
    {
      mode: "byok",
      provider: "anthropic",
      apiKey: "sk-ant-test",
      model: "claude-sonnet-4-6",
    },
    "prompt",
    signal,
  );
  assert.equal(anthRes, "anthropic-ok");
  assert.equal(new URL(calls[1].url).hostname, "api.anthropic.com");

  const gemRes = await connection.send(
    {
      mode: "byok",
      provider: "gemini-api",
      apiKey: "AIza-test",
      model: "gemini-2.5-pro",
    },
    "prompt",
    signal,
  );
  assert.equal(gemRes, "gemini-ok");
  assert.equal(
    new URL(calls[2].url).hostname,
    "generativelanguage.googleapis.com",
  );

  const orRes = await connection.send(
    {
      mode: "byok",
      provider: "openrouter",
      apiKey: "sk-or-test",
      model: "openai/gpt-5.4",
    },
    "prompt",
    signal,
  );
  assert.equal(orRes, "openrouter-ok");
  assert.equal(new URL(calls[3].url).hostname, "openrouter.ai");

  const localRes = await connection.send(
    {
      mode: "byok",
      provider: "custom",
      apiKey: "",
      model: "qwen2.5:14b",
      baseUrl: "http://127.0.0.1:11434/v1",
    },
    "prompt",
    signal,
  );
  assert.equal(localRes, "ollama-ok");
  assert.equal(calls[4].url, "http://127.0.0.1:11434/v1/chat/completions");
});

test("Word .docx table extraction preserves tab-delimited columns for deterministic table checks", async () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>Results &amp; Summary</w:t></w:r></w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Group</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Count</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Total</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Percent</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Arm</w:t></w:r></w:p><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>3</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>8</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>75.0%</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Arm B</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>6</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>8</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>75.0%</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
    <w:p><w:r><w:t>Note: p &lt; 0.05.</w:t></w:r></w:p>
  </w:body>
</w:document>`;

  const zipped = zipSync({ "word/document.xml": strToU8(xml) });
  const docxFile = new File([zipped], "thesis-chapter.docx", {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  const source = await connection.read(docxFile, () => {});
  assert.match(source.coverage, /tab-delimited/i);
  assert.match(source.text, /Results & Summary/);
  assert.match(source.text, /Group\tCount\tTotal\tPercent/);
  assert.match(source.text, /Arm A\t3\t8\t75\.0%/);
  assert.match(source.text, /Arm B\t6\t8\t75\.0%/);
  assert.match(source.text, /Note: p < 0\.05\./);

  const scan = studio.scanStudioSource({
    title: source.name,
    doi: "",
    text: source.text,
  });
  assert.deepEqual(
    scan.calculations.map((row) => row.outcome),
    ["flagged", "consistent"],
  );
});

test("evidence-map and author-review scale to 48 claims and dissertation-length drafts", async () => {
  assert.ok(evidenceMap.mapTask.startsWith("Build a map of"));
  assert.match(evidenceMap.mapTask, /48/);
  assert.equal(evidenceMap.MAX_EVIDENCE_CLAIMS, 48);

  const chapters = Array.from({ length: 52 }, (_, i) => {
    const id = String(i + 1).padStart(2, "0");
    return `Chapter ${id} claim statement ${id} establishes the primary effect.\nEvidence passage ${id} reports cohort outcome ${id}.`;
  });
  const files = [{ name: "thesis.md", text: chapters.join("\n"), coverage: "Markdown" }];
  const proposed = Array.from({ length: 52 }, (_, i) => {
    const id = String(i + 1).padStart(2, "0");
    return {
      claim: {
        file: 0,
        quote: `Chapter ${id} claim statement ${id} establishes the primary effect.`,
      },
      links: [
        {
          role: "Result",
          file: 0,
          quote: `Evidence passage ${id} reports cohort outcome ${id}.`,
        },
      ],
      assumption: `Chapter ${id} sample definition matches the abstract.`,
    };
  });

  const collected = evidenceMap.collect(files, { entries: proposed });
  assert.equal(collected.entries.length, 48);
  assert.equal(collected.omitted, 4);
  assert.equal(evidenceMap.evidenceMap.parse(collected).entries.length, 48);

  const longDraft = "Chapter 1 analysis text. ".repeat(11000);
  assert.ok(longDraft.length > 250000);
  const brief = await authorReview.reconstruct(
    [{ name: "dissertation.tex", text: longDraft, coverage: "LaTeX" }],
    async (prompt) => {
      assert.ok(prompt.length > 250000);
      return JSON.stringify({
        question: "Does the intervention hold across 6 chapters?",
        design: "Multi-chapter dissertation",
        result: "Main outcomes reported",
        conclusion: "Positive effect claimed",
        assumptions: "Stable cohort definitions",
      });
    },
  );
  assert.equal(brief.design, "Multi-chapter dissertation");

  const oversized = "x".repeat(610000);
  await assert.rejects(
    authorReview.reconstruct(
      [{ name: "too-big.txt", text: oversized, coverage: "Text" }],
      async () => "{}",
    ),
    /too large/i,
  );
});

test("Studio preserves PDF X-gap table columns, multi-chapter sections (>25), non-DOI labels, and bounded prompts", () => {
  const pdfItems = [
    { str: "Arm", transform: [10, 0, 0, 10, 50, 700], width: 20 },
    { str: "Count", transform: [10, 0, 0, 10, 120, 700], width: 30 },
    { str: "Total", transform: [10, 0, 0, 10, 190, 700], width: 25 },
    { str: "Percent", transform: [10, 0, 0, 10, 260, 700], width: 35 },
    { str: "Group", transform: [10, 0, 0, 10, 50, 680], width: 28 },
    { str: "A", transform: [10, 0, 0, 10, 81, 680], width: 8 },
    { str: "3", transform: [10, 0, 0, 10, 120, 680], width: 6 },
    { str: "8", transform: [10, 0, 0, 10, 190, 680], width: 6 },
    { str: "75.0%", transform: [10, 0, 0, 10, 260, 680], width: 28 },
  ];
  const formatted = studio.formatPdfPageItems(pdfItems);
  assert.equal(
    formatted,
    "Arm\tCount\tTotal\tPercent\nGroup A\t3\t8\t75.0%",
  );
  const tableScan = studio.scanStudioSource({
    title: "draft.pdf",
    doi: "",
    text: formatted,
  });
  assert.equal(tableScan.calculations.length, 1);
  assert.equal(tableScan.calculations[0].outcome, "flagged");

  const thesisParts = ["[Page 1]\nAbstract\nOverview of thesis."];
  for (let ch = 1; ch <= 6; ch++) {
    thesisParts.push(`[Page ${ch * 10}]\nChapter ${ch}: Study ${ch}`);
    thesisParts.push(`Table ${ch}.1: Baseline characteristics`);
    thesisParts.push(`Table ${ch}.2: Primary outcomes`);
    thesisParts.push(`Figure ${ch}.1: Trajectory plot`);
  }
  for (const app of ["A", "B", "C", "D"]) {
    thesisParts.push(`[Page 7${app.charCodeAt(0) - 64}]\nAppendix ${app}: Robustness checks`);
  }
  for (let p = 2; p <= 40; p++) {
    thesisParts.push(`[Page ${p}]\nBody paragraph on page ${p}.`);
  }
  const thesisText = thesisParts.join("\n\n");
  const sections = studio.extractSections(thesisText);
  assert.ok(sections.length > 25 && sections.length <= 64);
  const labels = new Set(sections.map((s) => s.label));
  for (let ch = 1; ch <= 6; ch++) {
    assert.ok(labels.has(`Chapter ${ch}`), `Missing Chapter ${ch}`);
    assert.ok(labels.has(`Table ${ch}.1`), `Missing Table ${ch}.1`);
  }
  assert.ok(labels.has("Appendix A"));
  assert.ok(labels.has("Appendix D"));

  const longSession = {
    id: "thesis-1",
    title: "Doctoral Thesis Draft",
    doi: "",
    text: "3 of 8 (75.0%). " + "Body text. ".repeat(25000),
    coverage: "120 of 120 pages with extracted text.",
    existing: [],
    workflow: "presubmit",
    reviews: [],
    pinnedDrafts: [
      {
        doi: "",
        location: "Chapter 2 · Table 2.1",
        excerpt: "3 of 8 (75.0%)",
        assumption: "Unweighted counts.",
        agent: "pubbug-local",
        proof: {
          method: "percent",
          inputs: [3, 8],
          operator: "=",
          reported: "75.0",
        },
      },
    ],
    decisions: {},
  };
  longSession.decisions[studio.findingKey(longSession.pinnedDrafts[0])] =
    "retain";

  assert.equal(studio.sourcePaperDoi(longSession.text), "");
  const restored = studio.restoreSession(longSession);
  assert.equal(restored.text.length, longSession.text.length);

  const builtPrompt = studio.prompt(longSession, "Audit", "", [], {
    playbook: "presubmit",
  });
  const payloadJson = JSON.parse(builtPrompt.split("\n").at(-1));
  assert.equal(payloadJson.text.length, studio.MAX_STUDIO_PROMPT_TEXT_CHARS);
  assert.match(payloadJson.coverage, /capped at 150,000/i);

  const presubmit = studio.exportWorkflowReport(longSession, "presubmit");
  assert.match(presubmit, /Unpublished draft \(no DOI\)/);
  const referee = studio.exportWorkflowReport(longSession, "peer-review");
  assert.match(referee, /Unpublished draft \(no DOI\)/);
  const dossierMd = studio.exportDossierMarkdown(longSession);
  assert.match(dossierMd, /\*\*Identifier\*\*: Unpublished draft \(no DOI\)/);
});

test("Studio readCalculations surfaces deterministic SEM fit and CLOSURE findings alongside standard checks", () => {
  const semText = [
    "3 of 8 (75.0%) responded.",
    "Confirmatory factor analysis (N = 200) showed acceptable fit: χ²(50) = 180.0, CFI = 0.94, RMSEA = 0.042, SRMR = 0.05.",
  ].join("\n\n");
  const semReadings = studioEvidence.readCalculations({ doi: "", text: semText });
  assert.ok(semReadings.some((r) => r.label === "Percentage" && r.outcome === "flagged"));
  assert.ok(
    semReadings.some(
      (r) =>
        r.formula === "sem_fit_algebra" &&
        r.outcome === "flagged" &&
        /RMSEA/i.test(r.label + " " + r.detail),
    ),
  );

  const closureText =
    "Participants rated items on a 1 to 5 Likert scale (n = 20, M = 3.50, SD = 1.90).";
  const closureReadings = studioEvidence.readCalculations({
    doi: "",
    text: closureText,
  });
  const closure = closureReadings.find(
    (r) =>
      r.draft?.proof.method === "closureFeasibility" &&
      r.outcome === "flagged",
  );
  assert.ok(closure, "Expected flagged CLOSURE reading with replayable proof");
  assert.equal(studio.draftEvidence(closureText, closure.draft).problem, "");
});

test("pubbug-draft-review skill and public/private-review.md preserve privacy and multi-chapter contracts", () => {
  const skillPath = join(
    process.cwd(),
    ".agents",
    "skills",
    "pubbug-draft-review",
    "SKILL.md",
  );
  const skill = readFileSync(skillPath, "utf8");
  assert.match(skill, /^---\nname: pubbug-draft-review\n/);
  assert.match(skill, /Zero public submission/i);
  assert.match(skill, /Zero remote uploads/i);
  assert.match(skill, /bin\/reproduce\.mjs/);
  assert.match(skill, /pairedMargins/);
  assert.match(skill, /differencePrecision/);
  assert.match(skill, /missingGroups/);
  assert.match(skill, /overlap/);
  assert.match(skill, /attrition/);
  assert.match(skill, /diagnostic/);
  assert.match(skill, /author-derivation\.ts/);
  assert.match(skill, /48/);
  assert.match(skill, /Unchecked Scope/i);

  const privateReview = readFileSync(
    join(process.cwd(), "public", "private-review.md"),
    "utf8",
  );
  assert.match(privateReview, /Never register, publish, submit/);
  assert.match(privateReview, /\.docx/);
  assert.match(privateReview, /\.qmd/);
  assert.match(privateReview, /multi-chapter/i);
  assert.match(privateReview, /bin\/reproduce\.mjs/);
});
