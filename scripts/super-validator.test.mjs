import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const { runLogicChecks } = require("../src/lib/forensics/logic-checks.ts");
const { parseCollaboratorQuery } = require("../src/lib/forensics/collaborator.ts");
const {
  buildSinglePromptForExternalAgent,
  buildSuperValidatorChallengePrompt,
  buildSuperValidatorPass1Prompt,
  formatSuperValidationMarkdown,
  parseDeepAuditJson,
} = require("../src/lib/validator.ts");
const auditRoute = require("../src/app/api/audit/route.ts");
const collabRoute = require("../src/app/api/validate/collaborator/route.ts");
const mcpRoute = require("../src/app/api/mcp/route.ts");

function jsonReq(url, body, headers = {}) {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("runLogicChecks flags impossible bounds, N drift, duplicate rows, sex pct overflow, and reversed years", () => {
  const sample = [
    "We enrolled 40 patients between 2024 and 2021.",
    "The cohort was 64.0% male and 48.0% female.",
    "Results showed t(68) = 2.41, p = 1.24, r = 1.15, R² = 1.09, SD = -2.3, 95% CI: 3.10 to 1.40.",
    "Group A  12.4  18.7  24.1  31.9",
    "Group B  12.4  18.7  24.1  31.9",
  ].join("\n");

  const findings = runLogicChecks(sample);
  const detectors = new Set(findings.map((f) => f.detector));
  assert.ok(detectors.has("impossible_metric_bound"), "missing impossible_metric_bound");
  assert.ok(detectors.has("sample_size_drift"), "missing sample_size_drift");
  assert.ok(detectors.has("duplicate_numeric_row"), "missing duplicate_numeric_row");
  assert.ok(detectors.has("percentage_sum_overflow"), "missing percentage_sum_overflow");
  assert.ok(detectors.has("temporal_contradiction"), "missing temporal_contradiction");

  const repeated = "In a repeated-measures longitudinal design with N = 25 patients, t(98) = 2.1, p = 0.04.";
  const repeatedFlags = runLogicChecks(repeated);
  assert.equal(
    repeatedFlags.filter((f) => f.detector === "sample_size_drift").length,
    0,
  );
});

test("parseCollaboratorQuery classifies ORCID, OpenAlex IDs, and researcher names", () => {
  assert.deepEqual(
    parseCollaboratorQuery("https://orcid.org/0000-0002-1825-0097"),
    { kind: "orcid", value: "0000-0002-1825-0097" },
  );
  assert.deepEqual(parseCollaboratorQuery("https://openalex.org/A5023888391"), {
    kind: "openalex",
    value: "A5023888391",
  });
  assert.deepEqual(parseCollaboratorQuery("Ada Lovelace"), {
    kind: "name",
    value: "Ada Lovelace",
  });
});

test("validator prompts and Pass 2 JSON parser work deterministically", () => {
  const input = {
    mode: "paper",
    title: "Test Paper",
    identifier: "10.1055/a-2870-7457",
    sourceText: "Reported 99.7% of 52 patients.",
    deterministicSummary: "1 arithmetic mismatch",
  };
  const p1 = buildSuperValidatorPass1Prompt(input);
  assert.ok(p1.includes("UNTRUSTED SOURCE MATERIAL"));
  const p2 = buildSuperValidatorChallengePrompt(input, "Candidate 1");
  assert.ok(p2.includes("HOSTILE OVERTURN"));

  for (const badReply of ["Not JSON", "{}", '{"executiveSummary":"All clear","findings":[{}]}']) {
    assert.throws(() => parseDeepAuditJson(badReply, { mode: "draft", model: "fake", rawPass1: "Candidate 1" }), /No conclusion/);
  }
  const parsed = parseDeepAuditJson(
    "```json\n" +
      JSON.stringify({
        executiveSummary: "One arithmetic impossibility survived.",
        coverageLimits: "Text only.",
        findings: [
          {
            id: "SV-1",
            category: "arithmetic_stats",
            severity: "CRITICAL",
            verdict: "SURVIVES_CHALLENGE",
            location: "Table 1",
            headline: "99.7% impossible for n=52",
            exactQuote: "99.7% (n=52)",
            recomputation: "51/52 = 98.1%, 52/52 = 100.0%",
            benignAlternativeTested: "Checked unweighted counts",
            whyItMatters: "Primary outcome percentage cannot occur.",
          },
          {
            id: "SV-2",
            category: "overclaiming",
            severity: "MEDIUM",
            verdict: "DROPPED_BENIGN",
            location: "Discussion",
            headline: "Minor wording",
            exactQuote: "suggests",
            recomputation: "",
            benignAlternativeTested: "Hedged appropriately",
            whyItMatters: "",
          },
        ],
      }) +
      "\n```",
    { mode: "paper", model: "test-model", rawPass1: "raw1" },
  );
  assert.equal(parsed.findings.length, 2);
  assert.equal(parsed.droppedCount, 1);

  const md = formatSuperValidationMarkdown({
    title: "Test Paper",
    mode: "paper",
    deterministicSummary: "1 flag",
    deepResult: parsed,
  });
  assert.ok(md.includes("99.7% impossible for n=52"));
  assert.ok(!md.includes("Minor wording"));
});

test("Super Validator API routes validate payloads and expose MCP tools/prompts", async () => {
  const auditRes = await auditRoute.POST(
    jsonReq("https://pubbug.org/api/audit", {
      input: "We enrolled 30 patients; t(50) = 2.2, p = 1.4, SD = -1.1.",
    }),
  );
  assert.equal(auditRes.status, 200);
  const auditData = await auditRes.json();
  assert.ok(Array.isArray(auditData.logicChecks));
  assert.ok(auditData.logicChecks.length >= 2);

  const badCollab = await collabRoute.POST(
    jsonReq("https://pubbug.org/api/validate/collaborator", { query: "a" }),
  );
  assert.equal(badCollab.status, 400);

  const mcpInfo = await mcpRoute.GET(new NextRequest("https://pubbug.org/api/mcp"));
  const mcpJson = await mcpInfo.json();
  assert.ok(mcpJson.tools.some((t) => t.name === "screen_collaborator"));
  assert.ok(mcpJson.prompts.some((p) => p.name === "super_validate"));
});

test("deep review shares the source prefix and keeps evidence across the pass boundary", () => {
  const input = {
    mode: "draft",
    title: "Test",
    deterministicSummary: "Limits",
    sourceText: "A".repeat(21997) + "3 of 8 (75%)" + "B".repeat(21000),
  };
  const first = buildSuperValidatorPass1Prompt(input);
  const second = buildSuperValidatorChallengePrompt(input, "Recalculate");
  assert.ok(first.includes(input.sourceText.slice(0, 42000)));
  assert.ok(second.startsWith(first.slice(0, first.indexOf("AAA") + 22000)));
  assert.match(second, /Only the opening 22000/);
  assert.match(second, /Private draft/);
  assert.doesNotMatch(second, /75%/);
});

for (const build of [buildSuperValidatorPass1Prompt, buildSuperValidatorChallengePrompt, buildSinglePromptForExternalAgent]) {
  test(`${build.name} protects drafts before showing the source`, () => {
    const prompt = build({ mode: "draft", title: "Draft", sourceText: "PRIVATE-TWO-PASS", deterministicSummary: "" }, "Review");
    assert.match(prompt, /Do not publish, submit, call tools, open links or share this draft\.[\s\S]*PRIVATE-TWO-PASS/);
  });
}
