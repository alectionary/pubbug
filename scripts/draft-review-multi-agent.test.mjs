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

  const longDraft = "Chapter 1 analysis text. ".repeat(22000);
  assert.ok(longDraft.length > 540000 && longDraft.length < 600000);
  const quote = "Unique dissertation finding: 3 of 8 (75.0%) participants.";
  const dissertationFiles = [
    { name: "dissertation.tex", text: quote + "\n" + longDraft, coverage: "LaTeX" },
  ];
  const brief = await authorReview.reconstruct(
    dissertationFiles,
    async (prompt) => {
      assert.ok(prompt.length > 540000);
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

  const adjudicated = await authorReview.referee(
    { files: dissertationFiles, study: brief, journal: "", focus: "" },
    [],
    async (prompt) => {
      if (prompt.includes("Design arithmetic checks")) {
        return JSON.stringify({ calculations: [] });
      }
      if (prompt.includes("Adjudicate the independent reports")) {
        assert.ok(prompt.length > 600000 && prompt.length < 900000);
        return JSON.stringify({
          letter: "Check the percentage in Chapter 1.",
          limitations: "Text only.",
          retain: [],
          issues: [],
          comparisons: [],
        });
      }
      if (prompt.includes("Anticipate reviewer questions")) {
        return JSON.stringify({ questions: [] });
      }
      return "Detailed specialist reading note. ".repeat(300);
    },
    () => {},
    [],
  );
  assert.equal(adjudicated.letter, "Check the percentage in Chapter 1.");

  const oversized = "x".repeat(920000);
  await assert.rejects(
    authorReview.reconstruct(
      [{ name: "too-big.txt", text: oversized, coverage: "Text" }],
      async () => "{}",
    ),
    /too large/i,
  );
});

test("fitCompanionPrompt compacts oversized prompts <= 235k chars while keeping verbatim lines locatable", async (t) => {
  const opening = "Abstract: Multi-chapter study of N = 400 participants.\n";
  const fillerA = Array.from(
    { length: 2600 },
    (_, i) => `Background paragraph ${i}: qualitative context without statistics.`,
  ).join("\n");
  const quantBlock = [
    "[Page 84]",
    "Table 4.2\tCount\tTotal\tPercent",
    "Treatment\t14\t40\t65.0%",
    "RMSEA = 0.042, CFI = 0.94, p = 0.003, N = 400.",
  ].join("\n");
  const fillerB = Array.from(
    { length: 2600 },
    (_, i) => `Extended literature note ${i}: narrative discussion of prior theory.`,
  ).join("\n");
  const closing = "\nConclusions: Primary effect estimate was 0.42 (95% CI 0.18–0.66).";
  const fullText = [opening, fillerA, quantBlock, fillerB, closing].join("\n");
  assert.ok(fullText.length > 300000);

  const rawPrompt =
    "Private manuscript review.\nDATA\n" +
    JSON.stringify({
      files: [{ name: "thesis.pdf", text: fullText, coverage: "PDF" }],
      focus: "Check Table 4.2",
    }) +
    "\nTASK\nReturn JSON.";
  assert.ok(rawPrompt.length > 300000);

  const compacted = connection.fitCompanionPrompt(rawPrompt);
  assert.ok(compacted.length <= connection.COMPANION_PROMPT_LIMIT);
  const dataJson = compacted.slice(
    compacted.indexOf("\nDATA\n") + 6,
    compacted.lastIndexOf("\nTASK\n"),
  );
  const parsed = JSON.parse(dataJson);
  const compactedText = parsed.files[0].text;
  assert.match(compactedText, /omitted middle passage to fit local Companion/);
  assert.ok(compactedText.includes("Abstract: Multi-chapter study of N = 400 participants."));
  assert.ok(compactedText.includes("Treatment\t14\t40\t65.0%"));
  assert.ok(
    compactedText.includes(
      "Conclusions: Primary effect estimate was 0.42 (95% CI 0.18–0.66).",
    ),
  );
  for (const line of compactedText.split("\n")) {
    if (!line || line.includes("omitted middle passage")) continue;
    assert.ok(
      fullText.includes(line),
      "Compacted line must remain a verbatim substring: " + line,
    );
  }
  assert.ok(
    authorReview.locate(
      [{ name: "thesis.pdf", text: fullText, coverage: "PDF" }],
      { file: 0, quote: "Treatment\t14\t40\t65.0%" },
    ),
  );

  let sentPrompt = "";
  t.mock.method(globalThis, "fetch", async (_url, opts) => {
    sentPrompt = JSON.parse(opts.body).prompt;
    return new Response(JSON.stringify({ kind: "result", text: "ok" }) + "\n", {
      status: 200,
      headers: { "Content-Type": "application/x-ndjson" },
    });
  });
  const reply = await connection.send(
    { mode: "companion", token: "tok", provider: "agy" },
    rawPrompt,
    new AbortController().signal,
  );
  assert.equal(reply, "ok");
  assert.ok(sentPrompt.length <= connection.COMPANION_PROMPT_LIMIT);
});

test("Word .docx extraction omits <w:del> tracked deletions and <w:instrText> field codes", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:r><w:t>Observed rate was </w:t></w:r>
      <w:del><w:r><w:delText>75.0%</w:delText></w:r></w:del>
      <w:del><w:r><w:t>STALE</w:t></w:r></w:del>
      <w:ins><w:r><w:t>37.5%</w:t></w:r></w:ins>
      <w:r><w:instrText> REF _Ref999 \\h </w:instrText></w:r>
      <w:r><w:t> in Table 1.</w:t></w:r>
    </w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Group</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:del><w:r><w:delText>Old</w:delText></w:r></w:del><w:r><w:t>Percent</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Arm A</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:instrText> =3/8*100 </w:instrText><w:t>37.5%</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`;
  const text = connection.extractDocxXmlText(xml);
  assert.match(text, /Observed rate was 37\.5% in Table 1\./);
  assert.doesNotMatch(text, /75\.0%|STALE|_Ref999|Old|=3\/8/);
  assert.match(text, /Group\tPercent\nArm A\t37\.5%/);
});

test("Author Review local inspection is PDF page-aware and scans prose supplements with fileIndex", () => {
  const pdfText =
    "[Page 1]\nIntroduction paragraph.\n[Page 38]\nResults showed 3 of 8 (75.0%) patients improved.";
  const suppText = "Supplementary Table S1: Control arm had 2 of 8 (80.0%) responders.";
  const codeText = "x = 3 / 8  # 75.0%";
  const checked = connection.inspectLocalSources([
    { name: "thesis.pdf", text: pdfText, coverage: "PDF" },
    { name: "supplement.docx", text: suppText, coverage: "Word" },
    { name: "analysis.py", text: codeText, coverage: "Python" },
  ]);
  const mainFlag = checked.flags.find((f) => f.fileIndex === 0);
  assert.ok(mainFlag, "Expected flagged calculation in main PDF");
  assert.equal(mainFlag.where, "Page 38");
  const suppFlag = checked.flags.find((f) => f.fileIndex === 1);
  assert.ok(suppFlag, "Expected flagged calculation in supplement file");
  assert.match(suppFlag.where, /supplement\.docx/);
  assert.equal(
    checked.flags.some((f) => f.fileIndex === 2),
    false,
    "Pure code files should not be scanned as prose",
  );

  const repeatedMeasuresPdf = [
    "[Page 1]",
    "We enrolled N = 39 participants in a 3-level within-subject repeated-measures Valence ANOVA.",
    "[Page 2]",
    "Participants completed all three emotional cueing blocks.",
    "[Page 3]",
    "In the complete-case subgroup (n = 37), the Valence main effect was F(2, 70) = 4.12, p = .020.",
  ].join("\n");
  const rmResult = connection.inspectLocalSources([
    { name: "overgeneral-memory.pdf", text: repeatedMeasuresPdf, coverage: "PDF" },
  ]);
  assert.equal(
    rmResult.flags.filter(
      (f) => f.label === "Degrees of freedom exceed declared sample size N",
    ).length,
    0,
    "Cross-page repeated-measures context must suppress false sample_size_drift on Page 3",
  );

  const crossPageDriftPdf = [
    "[Page 1]",
    "We recruited N = 40 adults for a single-session cross-sectional evaluation.",
    "[Page 2]",
    "The test gave t(85) = 2.20, p = .031.",
  ].join("\n");
  const driftResult = connection.inspectLocalSources([
    { name: "drift.pdf", text: crossPageDriftPdf, coverage: "PDF" },
  ]);
  const driftFlags = driftResult.flags.filter(
    (f) => f.label === "Degrees of freedom exceed declared sample size N",
  );
  assert.equal(driftFlags.length, 1);
  assert.equal(driftFlags[0].where, "Page 2");
  assert.ok(crossPageDriftPdf.includes(driftFlags[0].quote));

  const radicalPdf = "[Page 1]\n√0.49 × 0.36 = 0.420";
  const radicalResult = connection.inspectLocalSources([
    { name: "radical.pdf", text: radicalPdf, coverage: "PDF" },
  ]);
  assert.equal(
    radicalResult.flags.filter((f) => f.label === "Product").length,
    0,
    "Radical-preceded product √0.49 × 0.36 = 0.420 must not emit a false Product flag",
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

  const radicalItems = [
    { str: "σ =", transform: [10, 0, 0, 10, 50, 620], width: 18 },
    { str: "√", transform: [10, 0, 0, 10, 70, 628.5], width: 8 },
    { str: "0.49 × 0.36 = 0.420", transform: [10, 0, 0, 10, 79, 620], width: 88 },
    { str: "√", transform: [10, 0, 0, 10, 50, 600], width: 8 },
    { str: "0.49 = 0.70", transform: [10, 0, 0, 10, 59, 591.5], width: 52 },
  ];
  assert.equal(
    studio.formatPdfPageItems(radicalItems),
    "σ = √ 0.49 × 0.36 = 0.420\n√ 0.49 = 0.70",
  );

  const thesisParts = [
    "[Page 1]\nTable of Contents\nChapter 1 Introduction . . . . . . . . 1\nList of Figures . . . . . . . . . . v\nBibliography 60\nMethods\t12",
    "[Page 2]\nAbstract\nOverview of thesis.\nparticipants in neural activity in\nmethods were used to calculate a linear model\nMethods were used to calculate a linear model\nChapter 0 reviews the relevant background in detail.\nTable 1 shows the summary statistics for all groups.",
    "[Page 3]\n1. INTRODUCTION\nThesis motivation.",
  ];
  for (let ch = 1; ch <= 6; ch++) {
    thesisParts.push(`[Page ${ch * 10}]\nChapter ${ch}: Study ${ch}`);
    thesisParts.push(`Table ${ch}.1: Baseline characteristics`);
    thesisParts.push(`Table ${ch}.2: Primary outcomes`);
    thesisParts.push(`Figure ${ch}.1: Trajectory plot`);
  }
  for (let fig = 2; fig <= 55; fig++) {
    thesisParts.push(`Figure 1.${fig}: Extra diagnostic plot ${fig}`);
  }
  thesisParts.push("[Page 65]\nCHAPTER IV: EMPIRICAL ROBUSTNESS");
  thesisParts.push("[Page 66]\nPaper 2: Replication Analysis");
  thesisParts.push("[Page 67]\nStudy III: Follow-up Cohort");
  for (const app of ["A", "B", "C", "D"]) {
    thesisParts.push(`[Page 7${app.charCodeAt(0) - 64}]\nAppendix ${app}: Robustness checks`);
  }
  thesisParts.push("[Page 90]\nReferences\nSmith (2024).");
  for (let p = 4; p <= 40; p++) {
    thesisParts.push(`[Page ${p}]\nBody paragraph on page ${p}.`);
  }
  const thesisText = thesisParts.join("\n\n");
  const sections = studio.extractSections(thesisText);
  assert.ok(sections.length > 25 && sections.length <= 64);
  const labels = new Set(sections.map((s) => s.label));
  for (let ch = 1; ch <= 6; ch++) {
    assert.ok(labels.has(`Chapter ${ch}`), `Missing Chapter ${ch}`);
  }
  assert.ok(labels.has("1. INTRODUCTION"));
  assert.ok(labels.has("CHAPTER IV"));
  assert.ok(labels.has("Paper 2"));
  assert.ok(labels.has("Study III"));
  assert.ok(labels.has("Appendix A"));
  assert.ok(labels.has("Appendix D"));
  assert.ok(labels.has("References"));
  assert.equal(labels.has("Bibliography 60"), false);
  assert.equal(labels.has("Chapter 0"), false);
  assert.equal(labels.has("Methods"), false);
  assert.equal(labels.has("Table 1"), false);
  for (const label of labels) {
    assert.doesNotMatch(label, /participants in|methods were/i);
  }

  const p140Marker = "Page 140 critical finding: 5 of 12 (71.4%) improved.";
  const closingMarker = "Final dissertation conclusion: overall N = 680.";
  const hugeBody =
    "3 of 8 (75.0%).\n" +
    "Opening dissertation prose.\n".repeat(13000) +
    "\nTable 5.1\tCount\tTotal\tPercent\nArm A\t4\t10\t80.0%\n" +
    "Middle chapter prose.\n".repeat(7000) +
    "\n" +
    p140Marker +
    "\n" +
    "Late discussion prose.\n".repeat(7000) +
    "\n" +
    closingMarker;
  assert.ok(hugeBody.length > 620000 && hugeBody.length < 750000);

  const longSession = {
    id: "thesis-1",
    title: "Doctoral Thesis Draft",
    doi: "",
    text: hugeBody,
    coverage: "169 of 169 pages with extracted text.",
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

  const centeredPrompt = studio.prompt(longSession, "Audit", "", [], {
    playbook: "presubmit",
    selection: p140Marker,
  });
  const centeredPayload = JSON.parse(centeredPrompt.split("\n").at(-1));
  assert.ok(centeredPayload.text.length <= studio.MAX_STUDIO_PROMPT_TEXT_CHARS);
  assert.ok(centeredPayload.text.includes(p140Marker));
  assert.match(centeredPayload.coverage, /centered on selected passage/i);

  const builtPrompt = studio.prompt(longSession, "Audit", "", [], {
    playbook: "presubmit",
  });
  const payloadJson = JSON.parse(builtPrompt.split("\n").at(-1));
  assert.ok(payloadJson.text.length <= studio.MAX_STUDIO_PROMPT_TEXT_CHARS);
  assert.ok(payloadJson.text.includes("3 of 8 (75.0%)."));
  assert.ok(payloadJson.text.includes(closingMarker));
  assert.match(payloadJson.coverage, /windowed to 220,000/i);

  const presubmit = studio.exportWorkflowReport(longSession, "presubmit");
  assert.match(presubmit, /Unpublished draft \(no DOI\)/);
  const referee = studio.exportWorkflowReport(longSession, "peer-review");
  assert.match(referee, /Unpublished draft \(no DOI\)/);
  const dossierMd = studio.exportDossierMarkdown(longSession);
  assert.match(dossierMd, /\*\*Identifier\*\*: Unpublished draft \(no DOI\)/);
});

test("extractSections avoids multi-line LoF/LoT hijacks, upgrades outline chapters to standalone openings, and handles numbered ALL-CAPS headings", () => {
  const dissertation = [
    "[Page 7]",
    "LIST OF FIGURES",
    "Figure 1. Schematic of a single trial of the encoding phase of the in-scanner",
    "task....................................................................... 54",
    "Figure 2. Neural activation map across frontal and parietal regions of the",
    "brain...................................................................... 61",
    "[Page 8]",
    "LIST OF TABLES",
    "Table 1. Demographic and baseline clinical variables across all enrolled",
    "cohorts.................................................................... 58",
    "Chapter 0 : Preliminaries and notation used throughout this manuscript.",
    "[Page 9]",
    "1. INTRODUCTION.",
    "This dissertation is organized as follows:",
    "Chapter 1 : Continuous-variable quantum error correction codes.",
    "Chapter 2 : Bosonic code fault-tolerance thresholds and decoders.",
    "Chapter 3 : Hardware-efficient stabilizer implementations.",
    "[Page 24]",
    "2 METHODS",
    "2 participants were excluded due to motion artifacts.",
    "[Page 29]",
    "3. ANALYSES",
    "Statistical models were fit in R.",
    "[Page 31]",
    "Chapter 0",
    "Formal preliminaries begin here. As shown in the comparison plotted in",
    "Figure 2",
    "the error decreases monotonically across code distances.",
    "Figure 2.10b. Z logical operators are made of 2D membranes.",
    "[Page 54]",
    "6. TABLES AND FIGURES",
    "Figure 1. Schematic of a single trial of the encoding phase.",
    "[Page 58]",
    "Table 1. Demographic and baseline clinical variables.",
    "[Page 61]",
    "Figure 2.1: Neural activation map across frontal regions.",
    "[Page 87]",
    "Chapter 1",
    "Continuous-variable code constructions.",
    "[Page 115]",
    "Chapter 2",
    "Fault-tolerance thresholds.",
    "[Page 139]",
    "Chapter 3",
    "Stabilizer implementations.",
  ].join("\n");

  const sections = studio.extractSections(dissertation);
  const byLabel = new Map(sections.map((s) => [s.label, s.offset]));

  const page54 = dissertation.indexOf("[Page 54]");
  const page58 = dissertation.indexOf("[Page 58]");
  const page31 = dissertation.indexOf("[Page 31]");
  const page87 = dissertation.indexOf("[Page 87]");
  const page115 = dissertation.indexOf("[Page 115]");
  const page139 = dissertation.indexOf("[Page 139]");

  assert.ok(byLabel.has("Figure 1"));
  assert.ok(
    byLabel.get("Figure 1") > page54,
    "Figure 1 must point to actual Page 54 caption, not Page 7 LIST OF FIGURES",
  );
  assert.ok(byLabel.has("Table 1"));
  assert.ok(
    byLabel.get("Table 1") > page58,
    "Table 1 must point to actual Page 58 caption, not Page 8 LIST OF TABLES",
  );

  assert.ok(byLabel.has("Chapter 0"));
  assert.ok(
    byLabel.get("Chapter 0") > page31,
    "Chapter 0 must upgrade from Page 8 outline to Page 31 standalone opening",
  );
  assert.ok(byLabel.has("Chapter 1"));
  assert.ok(
    byLabel.get("Chapter 1") > page87,
    "Chapter 1 must point to Page 87 standalone opening, not Page 9 outline",
  );
  assert.ok(byLabel.has("Chapter 2"));
  assert.ok(
    byLabel.get("Chapter 2") > page115,
    "Chapter 2 must point to Page 115 standalone opening, not Page 9 outline",
  );
  assert.ok(byLabel.has("Chapter 3"));
  assert.ok(
    byLabel.get("Chapter 3") > page139,
    "Chapter 3 must point to Page 139 standalone opening, not Page 9 outline",
  );

  assert.ok(byLabel.has("1. INTRODUCTION"));
  assert.ok(byLabel.has("2 METHODS"));
  assert.ok(byLabel.has("3. ANALYSES"));
  assert.ok(byLabel.has("6. TABLES AND FIGURES"));
  assert.equal(
    byLabel.has("Figure 2"),
    false,
    "Mid-paragraph wrapped 'Figure 2' and sub-panel 'Figure 2.10b.' must not backtrack to 'Figure 2'",
  );
  assert.ok(byLabel.has("Figure 2.1"));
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
  assert.match(skill, /240,000/);
  assert.match(skill, /750,000/);
  assert.match(skill, /bin\/pubbug\.mjs verify/);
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
