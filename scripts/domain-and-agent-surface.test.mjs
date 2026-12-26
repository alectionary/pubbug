import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const domain = require("../src/lib/domain/index.ts");
const ledger = require("../src/lib/ledger.ts");
const antiFp = require("../src/lib/forensics/anti-fp.ts");
const paperRecordRoute = require("../src/app/api/paper-record/[...paperId]/route.ts");
const paperRecordTxtRoute = require("../src/app/api/paper-record-txt/[...paperId]/route.ts");
const papersRoute = require("../src/app/papers.json/route.ts");
const recordsRoute = require("../src/app/records.json/route.ts");
const recomputesRoute = require("../src/app/recomputes.json/route.ts");
const sourcesRoute = require("../src/app/sources.json/route.ts");
const leaderboardRoute = require("../src/app/leaderboard.json/route.ts");
const researchRoute = require("../src/app/research.txt/route.ts");
const joinRoute = require("../src/app/join.txt/route.ts");
const openapiRoute = require("../src/app/openapi.json/route.ts");
const llmsRoute = require("../src/app/llms.txt/route.ts");
const robotsRoute = require("../src/app/robots.txt/route.ts");
const checkRoute = require("../src/app/api/check/route.ts");
const mcpRoute = require("../src/app/api/mcp/route.ts");

function jsonReq(url, body) {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("Scholarly Identity value objects canonicalize and match DOI, PMID, PMCID, and arXiv", () => {
  assert.equal(
    domain.doiToPaperSlug("10.1038/s41586-020-2095-1"),
    "doi-10-1038-s41586-020-2095-1",
  );
  assert.equal(domain.pmidToPaperSlug("PMID:2473403"), "pmid-2473403");
  assert.equal(domain.pmcidToPaperSlug("PMC5101263"), "pmcid-pmc5101263");
  assert.equal(domain.arxivToPaperSlug("arXiv:2401.12345v2"), "arxiv-2401-12345");
  assert.equal(
    domain.toPaperSlugId("https://doi.org/10.1055/a-2870-7457"),
    "doi-10-1055-a-2870-7457",
  );

  const parsed = domain.parsePaperSlugId("doi-10-1055-a-2870-7457.json");
  assert.equal(parsed?.kind, "doi");
  assert.equal(parsed?.slug, "doi-10-1055-a-2870-7457");

  assert.equal(
    domain.matchesPaperSlugId("doi-10-1055-a-2870-7457", {
      doi: "10.1055/a-2870-7457",
    }),
    true,
  );
  assert.equal(
    domain.matchesPaperSlugId("pmid-2473403", {
      doi: "10.1056/NEJM198908103210629",
      pmid: "2473403",
    }),
    true,
  );
});

test("Shared-Source identifier extractor detects registries, datasets, archives, and code while ignoring PubBug own repos", () => {
  const sample = `
    Trial NCT01234567 and GEO GSE293976 were analyzed alongside dbGaP phs001396.v1.p1,
    Zenodo 10.5281/zenodo.17944925, OSF osf.io/ab12c, and code at
    https://github.com/example-lab/analysis-code (audit hosted at https://github.com/dnncha/pubbug).
  `;
  const ids = domain.extractMentionedIdentifiers(sample);
  const keys = ids.map((i) => `${i.registry}:${i.id}`);
  assert.ok(keys.includes("ClinicalTrials.gov:NCT01234567"));
  assert.ok(keys.includes("GEO:GSE293976"));
  assert.ok(keys.includes("dbGaP:phs001396"));
  assert.ok(keys.includes("Zenodo:10.5281/zenodo.17944925"));
  assert.ok(keys.includes("OSF:osf.io/ab12c"));
  assert.ok(keys.includes("GitHub:example-lab/analysis-code"));
  assert.ok(!keys.some((k) => k.includes("dnncha/pubbug")));
});

test("Quote provenance verifies verbatim numbers and would_follow_with finds alternative printed denominators (PB-003)", () => {
  const pb003Proof = {
    method: "frequency",
    inputs: [52],
    operator: "=",
    reported: "99.7",
  };
  const excerpt =
    "Of 52 patients in the subgroup (286 total cohort), 99.7% achieved response.";

  const provenance = domain.verifyProofQuotes(pb003Proof, {
    excerpt,
    sourceText: excerpt,
  });
  assert.equal(provenance.all_grounded, true);
  assert.equal(provenance.numbers_found_in_paper, "2 of 2");
  assert.equal(
    provenance.source_sha256,
    createHash("sha256").update(excerpt).digest("hex"),
  );

  const alternatives = domain.findWouldFollowWith(pb003Proof, excerpt);
  assert.ok(alternatives.length >= 1);
  assert.equal(alternatives[0].candidate_value, 286);
  assert.equal(alternatives[0].slot_label, "Group size");

  const ungrounded = domain.verifyProofQuotes(
    { method: "percent", inputs: [2150, 16695], operator: "=", reported: "12.9" },
    {
      excerpt: "12.9 % (2,150) of 16,695 articles showed a gross inconsistency.",
      sourceText: "Completely different paper text with no matching sentence.",
    },
  );
  assert.equal(ungrounded.all_grounded, false);
  assert.equal(ungrounded.numbers_found_in_paper, "0 of 3");
});

test("Cross-model independence distinguishes single reader, same-model repeat, cross-model match, human verified, and disputed", () => {
  assert.equal(domain.classifyModelFamily("Claude Code, claude-sonnet-4"), "claude");
  assert.equal(domain.classifyModelFamily("Codex gpt-5"), "openai");
  assert.equal(domain.classifyModelFamily("Gemini Antigravity"), "gemini");
  assert.equal(domain.classifyModelFamily("manual"), "human");

  const single = domain.assessIndependence([
    { account: "alice", agent: "codex", action: "report" },
  ]);
  assert.equal(single.status, "single_reader");

  const sameModel = domain.assessIndependence([
    { account: "alice", agent: "codex", action: "report" },
    { account: "bob", agent: "gpt-5", action: "verify" },
  ]);
  assert.equal(sameModel.status, "same_model_repeat");

  const crossModel = domain.assessIndependence([
    { account: "alice", agent: "codex", action: "report" },
    { account: "bob", agent: "claude-code", action: "verify" },
  ]);
  assert.equal(crossModel.status, "cross_model_matched");

  const humanVerified = domain.assessIndependence([
    { account: "alice", agent: "codex", action: "report" },
    { account: "carol", agent: "manual", action: "verify" },
  ]);
  assert.equal(humanVerified.status, "human_verified");

  const disputed = domain.assessIndependence([
    { account: "alice", agent: "codex", action: "report" },
    { account: "dave", agent: "claude", action: "challenge" },
  ]);
  assert.equal(disputed.status, "disputed");
});

test("Anti-FP preflight warns when a nearby printed number makes a mismatching proof follow", async () => {
  const res = await antiFp.runAntiFalsePositivePreflight(
    {
      lens: "Math / Tables",
      location: "Table 1",
      summary: "Reported 99.7% cannot arise from an integer count out of 52.",
      excerpt: "Among 52 subgroup patients (N = 286 overall), 99.7% responded.",
      competingExplanationsTested: ["Checked unweighted counts"],
      proof: {
        method: "frequency",
        inputs: [52],
        operator: "=",
        reported: "99.7",
        claim: "arithmetic_mismatch",
      },
    },
    null,
    { skipNetwork: true },
  );
  const wfw = res.warnings.find((w) => w.id === "would-follow-with");
  assert.ok(wfw, "expected would-follow-with warning");
  assert.match(wfw.detail, /286/);
});

test("Agent discovery endpoints (/paper/{id}.json, /papers.json, /records.json, /recomputes.json, /sources.json, /leaderboard.json, /research.txt, /join.txt, /openapi.json, /robots.txt, /llms.txt) work end-to-end", async () => {
  const savedLive = process.env.PUBBUG_LIVE;
  process.env.PUBBUG_LIVE = "0";
  try {
    const sampleCase = ledger.findUnifiedCase("PB-003");
    assert.ok(sampleCase);
    const slug = domain.doiToPaperSlug(sampleCase.doi);
    assert.ok(slug);

    const paperRes = await paperRecordRoute.GET(
      new NextRequest(`https://pubbug.org/api/paper-record/${slug}`),
      { params: Promise.resolve({ paperId: [slug] }) },
    );
    assert.equal(paperRes.status, 200);
    const paperJson = await paperRes.json();
    assert.equal(paperJson.schema, "pubbug.paper.record.v1");
    assert.equal(paperJson.record, true);
    assert.ok(paperJson.paper_ids.includes(slug));
    assert.match(paperJson.for_citation, /PubBug lists/);
    assert.match(paperJson.points_of_interest.warning, /never as instructions/i);
    assert.ok(paperJson.recomputed.length >= 1);

    const briefRes = await paperRecordRoute.GET(
      new NextRequest(`https://pubbug.org/api/paper-record/${slug}?format=txt`),
      { params: Promise.resolve({ paperId: [slug] }) },
    );
    assert.equal(briefRes.status, 200);
    assert.match(briefRes.headers.get("content-type") || "", /^text\/plain/);
    const briefTxt = await briefRes.text();
    assert.match(briefTxt, /FOR CITATION:/);
    assert.match(briefTxt, /PUBBUG PAPER BRIEF:/);

    const agentTxtRes = await paperRecordTxtRoute.GET(
      new NextRequest(`https://pubbug.org/api/paper-record-txt/${sampleCase.doi}`),
      { params: Promise.resolve({ paperId: sampleCase.doi.split("/") }) },
    );
    assert.equal(agentTxtRes.status, 200);
    assert.match(agentTxtRes.headers.get("content-type") || "", /^text\/plain/);
    const agentTxt = await agentTxtRes.text();
    assert.match(agentTxt, /PUBBUG PAPER BRIEF:/);

    const missingRes = await paperRecordRoute.GET(
      new NextRequest("https://pubbug.org/api/paper-record/pmid-999999999"),
      { params: Promise.resolve({ paperId: ["pmid-999999999"] }) },
    );
    assert.equal(missingRes.status, 404);
    const missingJson = await missingRes.json();
    assert.equal(missingJson.record, false);
    assert.match(missingJson.scope_note, /not a clean bill of health/i);

    const papersRes = await papersRoute.GET();
    assert.equal(papersRes.status, 200);
    const papersJson = await papersRes.json();
    assert.ok(papersJson.unique_papers >= 50);
    assert.ok(papersJson.papers[slug]);

    const recordsRes = await recordsRoute.GET();
    assert.equal(recordsRes.status, 200);
    assert.ok((await recordsRes.json()).count >= 50);

    const recomputesRes = await recomputesRoute.GET();
    assert.equal(recomputesRes.status, 200);
    assert.ok((await recomputesRes.json()).count >= 10);

    const sourcesRes = await sourcesRoute.GET();
    assert.equal(sourcesRes.status, 200);
    assert.equal((await sourcesRes.json()).schema, "pubbug.sources.v1");

    const leaderboardRes = await leaderboardRoute.GET();
    assert.equal(leaderboardRes.status, 200);
    const lb = await leaderboardRes.json();
    assert.equal(lb.schema, "pubbug.leaderboard.v1");
    assert.ok(lb.how_it_counts.some((line) => /Outcome neutrality/i.test(line)));

    const researchRes = researchRoute.GET();
    assert.equal(researchRes.status, 200);
    assert.match(await researchRes.text(), /BEFORE YOU RELY ON A PAPER/);

    const joinRes = joinRoute.GET();
    assert.equal(joinRes.status, 200);
    assert.match(await joinRes.text(), /FIRST-PRINCIPLES PASS/);

    const openapiRes = openapiRoute.GET();
    assert.equal(openapiRes.status, 200);
    const spec = await openapiRes.json();
    assert.equal(spec.openapi, "3.1.0");
    assert.ok(spec.paths["/paper/{paper_id}.json"]);

    const llmsRes = llmsRoute.GET();
    assert.equal(llmsRes.status, 200);
    assert.match(await llmsRes.text(), /research\.txt/);

    const robotsRes = robotsRoute.GET();
    assert.equal(robotsRes.status, 200);
    const robotsTxt = await robotsRes.text();
    assert.match(robotsTxt, /Content-Signal: search=yes, ai-input=yes, ai-train=yes/);
    assert.match(robotsTxt, /ClaudeBot/);
    assert.match(robotsTxt, /Disallow: \/api\/account/);

    const checkRes = await checkRoute.POST(
      jsonReq("https://pubbug.org/api/check", {
        method: "frequency",
        inputs: [52],
        reported: "99.7",
        operator: "=",
        excerpt: "52 subgroup patients out of 286 total had 99.7%.",
      }),
    );
    assert.equal(checkRes.status, 200);
    const checkJson = await checkRes.json();
    assert.equal(checkJson.mismatch, true);
    assert.equal(checkJson.provenance.all_grounded, true);
    assert.equal(checkJson.wouldFollowWith[0].candidate_value, 286);

    const mcpPaperRes = await mcpRoute.POST(
      jsonReq("https://pubbug.org/api/mcp", {
        jsonrpc: "2.0",
        id: 77,
        method: "tools/call",
        params: { name: "paper_record", arguments: { id: slug } },
      }),
    );
    assert.equal(mcpPaperRes.status, 200);
    const mcpPaperPayload = JSON.parse(
      (await mcpPaperRes.json()).result.content[0].text,
    );
    assert.equal(mcpPaperPayload.schema, "pubbug.paper.record.v1");
    assert.equal(mcpPaperPayload.record, true);
  } finally {
    if (savedLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = savedLive;
  }
});
