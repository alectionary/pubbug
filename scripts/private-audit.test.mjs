import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { require } from "./load-engine.mjs";

const {
  buildPrivateManuscriptPrompt,
  parsePrivateAiAudit,
  synthesizeCrossModelAudit,
  exportPrivateReview,
} = require("@/lib/domain/private-audit");
const {
  sanitizeCreditMetadata,
  canTransitionCreditRun,
  tierCreditCost,
} = require("@/lib/domain/credits");

function makeCrossModelFixture(model, extraMath) {
  return parsePrivateAiAudit(
    JSON.stringify({
      verdict: "issues_found",
      summary: `Review by ${model}`,
      limitations: "Text only.",
      mathFindings: [
        {
          location: "Table 1",
          excerpt: "3 of 8 (75.0%)",
          assumption: "Direct ratio.",
          proof: {
            method: "percent",
            inputs: [3, 8],
            operator: "=",
            reported: "75.0%",
          },
        },
        ...extraMath,
      ],
      qualitativeFindings: [],
      reviewerQuestions: ["Clarify blinding."],
    }),
    {
      custodyClass: "pubbug-zero-retention",
      providerLabel: "PubBug Managed AI",
      modelsUsed: [model],
      focus: "presubmit",
      durationMs: 900,
    },
  );
}

test("private AI parser verifies real math discrepancies and filters hallucinated math", () => {
  const prompt = buildPrivateManuscriptPrompt({
    manuscriptText:
      "Results: 3 of 8 (75.0%) patients responded. Control had 2 of 8 (25.0%).",
    focus: "presubmit",
    preScanFlags: [
      {
        where: "Line 1",
        label: "Percentage",
        quote: "3 of 8 (75.0%)",
        reason: "3/8 = 37.5%",
      },
    ],
  });
  assert.match(prompt, /untrusted scientific draft content/i);
  assert.match(prompt, /3 of 8 \(75\.0%\)/);

  const rawModelOutput = JSON.stringify({
    verdict: "issues_found",
    summary: "One real percentage discrepancy and one cohort mismatch.",
    limitations: "Raw patient spreadsheets were not attached.",
    mathFindings: [
      {
        location: "Results, paragraph 1",
        excerpt: "3 of 8 (75.0%) patients responded",
        assumption: "Percentage is computed directly as 3/8 without weighting.",
        suggestedFix: "Correct 75.0% to 37.5% or check the numerator.",
        proof: {
          method: "percent",
          inputs: [3, 8],
          operator: "=",
          reported: "75.0%",
        },
      },
      {
        location: "Results, control",
        excerpt: "2 of 8 (25.0%)",
        assumption: "Hallucinated error claim on an actually consistent ratio.",
        suggestedFix: "Should be rejected by PubBug replay.",
        proof: {
          method: "percent",
          inputs: [2, 8],
          operator: "=",
          reported: "25.0%",
        },
      },
    ],
    qualitativeFindings: [
      {
        severity: "high",
        category: "sample-size-drift",
        location: "Abstract vs Methods",
        quote: "N = 20 enrolled; 16 analysed",
        issue: "Four participants are missing without an exclusion criterion.",
        benignCheck: "Checked for lost-to-follow-up mention; none reported.",
        suggestedFix: "Add a CONSORT flow sentence accounting for the 4 exclusions.",
      },
    ],
    preScanTriage: [
      {
        flagQuote: "3 of 8 (75.0%)",
        assessment: "likely_real_issue",
        explanation: "No weighting or imputation is mentioned.",
      },
    ],
    reviewerQuestions: [
      "How were the 4 excluded participants handled in the intention-to-treat analysis?",
    ],
  });

  const parsed = parsePrivateAiAudit(rawModelOutput, {
    custodyClass: "user-managed-ai",
    providerLabel: "OpenAI API",
    modelsUsed: ["gpt-5.4"],
    focus: "presubmit",
    durationMs: 1200,
  });

  assert.equal(parsed.verdict, "issues_found");
  assert.equal(parsed.verifiedMathFindings.length, 1);
  assert.equal(parsed.verifiedMathFindings[0].computed, "37.5");
  assert.equal(parsed.rejectedMathClaims.length, 1);
  assert.match(
    parsed.rejectedMathClaims[0].reason,
    /Consistent at printed precision/,
  );
  assert.equal(parsed.qualitativeFindings.length, 1);
  assert.equal(parsed.preScanTriage.length, 1);
  assert.equal(parsed.reviewerQuestions.length, 1);

  const exported = exportPrivateReview({
    limits: "Verify flags against raw data.",
    aiAudit: parsed,
    noteFields: ["Notes"],
    notes: ["Author check"],
  });
  assert.match(exported, /AI verified math findings \(1\)/);
  assert.match(exported, /Predicted reviewer questions/i);
  assert.match(exported, /Author check/);
});

test("cross-model blind synthesis merges verified math agreements and distinct findings", () => {
  const a = makeCrossModelFixture("Anthropic claude-sonnet-4-6", []);
  const b = makeCrossModelFixture("OpenAI gpt-5.4", [
    {
      location: "Results",
      excerpt: "t(28) = 1.20, p = 0.004",
      assumption: "Two-sided t-test.",
      proof: {
        method: "t",
        inputs: [1.2, 28],
        operator: "=",
        reported: "0.004",
      },
    },
  ]);

  const combined = synthesizeCrossModelAudit(a, b, "pa-test-1");
  assert.equal(combined.modelsUsed.length, 2);
  assert.equal(combined.verifiedMathFindings.length, 2);
  assert.equal(combined.crossModel?.agreedMathCount, 1);
  assert.equal(combined.crossModel?.singleModelMathCount, 1);
});

test("credit metadata sanitizer drops manuscript text and guards run transitions", () => {
  const sanitized = sanitizeCreditMetadata({
    packId: "pack-5",
    tier: "standard",
    model: "claude-sonnet-4-6",
    manuscriptText: "SECRET UNPUBLISHED DATA",
    filename: "secret.pdf",
    findings: "should never be stored",
  });
  assert.deepEqual(sanitized, {
    packId: "pack-5",
    tier: "standard",
    model: "claude-sonnet-4-6",
  });

  assert.equal(tierCreditCost("standard"), 1);
  assert.equal(tierCreditCost("cross_model"), 2);
  assert.equal(canTransitionCreditRun("reserved", "settled"), true);
  assert.equal(canTransitionCreditRun("reserved", "refunded"), true);
  assert.equal(canTransitionCreditRun("settled", "refunded"), false);
  assert.equal(canTransitionCreditRun("refunded", "settled"), false);
});

test("unified SQLite credit runs enforce atomic reservation, terminal settlement/refund, guest shot tokens, and zero public writes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pubbug-credits-test-"));
  const port = 3989;
  const storeKey = "test-credits-store-key";
  const child = spawn(process.execPath, ["store/store.mjs"], {
    env: {
      ...process.env,
      PUBBUG_DB: join(dir, "credits.sqlite"),
      PUBBUG_PORT: String(port),
      PUBBUG_STORE_KEY: storeKey,
    },
    stdio: "pipe",
  });

  const call = async (payload) => {
    const res = await fetch(`http://127.0.0.1:${port}/`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${storeKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    return { status: res.status, body: await res.json() };
  };

  try {
    for (let i = 0; i < 30; i++) {
      try {
        const h = await fetch(`http://127.0.0.1:${port}/health`);
        if (h.ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }

    const reg = await call({
      op: "register",
      handle: "alice-author",
      password: "secure-password-1234",
      ip: "test-ip-1",
    });
    assert.equal(reg.status, 200);
    const token = reg.body.token;
    assert.ok(token);

    const w0 = await call({ op: "credits_balance", token });
    assert.equal(w0.body.balance, 0);

    const p1 = await call({
      op: "credits_grant",
      handle: "alice-author",
      amount: 5,
      kind: "stripe",
      ref: "cs_test_abc123",
    });
    assert.equal(p1.status, 200);
    assert.equal(p1.body.duplicate, false);
    assert.equal(p1.body.balance, 5);

    const p1Dup = await call({
      op: "credits_grant",
      handle: "alice-author",
      amount: 5,
      kind: "stripe",
      ref: "cs_test_abc123",
    });
    assert.equal(p1Dup.body.duplicate, true);
    assert.equal(p1Dup.body.balance, 5);

    const r1 = await call({
      op: "credit_reserve",
      token,
      runId: "pa-run-1",
      tier: "standard",
      cost: 1,
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.body.remaining, 4);

    const s1 = await call({
      op: "credit_settle",
      runId: "pa-run-1",
      model: "Anthropic claude-sonnet-4-6",
    });
    assert.equal(s1.status, 200);
    assert.equal(s1.body.state, "settled");
    assert.equal(s1.body.remaining, 4);

    const refundAfterSettle = await call({
      op: "credit_refund",
      runId: "pa-run-1",
      reason: "late refund attempt",
    });
    assert.equal(refundAfterSettle.status, 409);

    const r2 = await call({
      op: "credit_reserve",
      token,
      runId: "pa-run-2",
      tier: "cross_model",
      cost: 2,
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.body.remaining, 2);

    const rf2 = await call({
      op: "credit_refund",
      runId: "pa-run-2",
      reason: "Upstream timeout",
    });
    assert.equal(rf2.status, 200);
    assert.equal(rf2.body.state, "refunded");
    assert.equal(rf2.body.remaining, 4);

    const rf2Dup = await call({
      op: "credit_refund",
      runId: "pa-run-2",
      reason: "Duplicate refund attempt",
    });
    assert.equal(rf2Dup.body.duplicate, true);
    assert.equal(rf2Dup.body.remaining, 4);

    const settleAfterRefund = await call({
      op: "credit_settle",
      runId: "pa-run-2",
      model: "gpt-5.4",
    });
    assert.equal(settleAfterRefund.status, 409);

    await call({
      op: "credit_reserve",
      token,
      runId: "pa-run-3",
      tier: "cross_model",
      cost: 2,
    });
    await call({
      op: "credit_reserve",
      token,
      runId: "pa-run-4",
      tier: "cross_model",
      cost: 2,
    });
    const over = await call({
      op: "credit_reserve",
      token,
      runId: "pa-run-5",
      tier: "standard",
      cost: 1,
    });
    assert.equal(over.status, 402);

    const shot = await call({
      op: "shot_token_create",
      amount: 2,
      stripeSessionId: "cs_test_guest_1",
      email: "guest@example.org",
    });
    assert.equal(shot.status, 200);
    const guestReserve = await call({
      op: "credit_reserve",
      shotToken: shot.body.shotToken,
      runId: "pa-guest-1",
      tier: "cross_model",
      cost: 2,
    });
    assert.equal(guestReserve.status, 200);
    assert.equal(guestReserve.body.remaining, 0);
    const guestRefund = await call({
      op: "credit_refund",
      runId: "pa-guest-1",
      reason: "Provider 502",
    });
    assert.equal(guestRefund.status, 200);
    assert.equal(guestRefund.body.remaining, 2);

    const pub = await call({ op: "public" });
    assert.equal(pub.body.entries.length, 0);
  } finally {
    child.kill("SIGTERM");
    rmSync(dir, { recursive: true, force: true });
  }
});

test("author handoff binds the review to the draft and replays calculations", () => {
  const meta = {
    strict: true, reviewId: "draft-1", manuscriptText: "Results: 3 of 8 (75.0%) responded.",
    custodyClass: "user-managed-ai", providerLabel: "Your agent", modelsUsed: ["Imported review"],
    focus: "presubmit", durationMs: 0,
  };
  assert.match(buildPrivateManuscriptPrompt(meta), /"reviewId":"draft-1"/);
  const review = {
    reviewId: meta.reviewId, verdict: "clean", summary: "Check this count.",
    mathFindings: [{
      location: "Results", excerpt: "3 of 8 (75.0%)", assumption: "Direct ratio.",
      proof: { method: "percent", inputs: [3, 8], operator: "=", reported: "75.0%" },
    }],
    qualitativeFindings: [],
  };
  const raw = JSON.stringify(review);
  const audit = parsePrivateAiAudit(raw, meta);
  assert.equal(audit.verdict, "issues_found");
  assert.equal(audit.verifiedMathFindings.length, 1);
  assert.throws(() => parsePrivateAiAudit(raw, { ...meta, reviewId: "draft-2" }), /complete JSON/);
  assert.throws(() => parsePrivateAiAudit(raw, { ...meta, manuscriptText: "Different draft" }), /quote/);
  assert.throws(() => parsePrivateAiAudit("{}", meta), /complete JSON/);
});

test("managed OpenAI check requests bounded output and rejects unstructured replies", async t => {
  const { runManagedPrivateAudit } = require("@/lib/managed-ai");
  const saved = { ...process.env };
  const fetchBefore = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = fetchBefore;
    for (const key of ["PUBBUG_HOSTED_LLM_KEY", "PUBBUG_HOSTED_LLM_PROVIDER", "PUBBUG_HOSTED_LLM_MODEL"]) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
  process.env.PUBBUG_HOSTED_LLM_KEY = "fixture";
  process.env.PUBBUG_HOSTED_LLM_PROVIDER = "openai";
  delete process.env.PUBBUG_HOSTED_LLM_MODEL;
  let content = "Incomplete response";
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    const body = JSON.parse(options.body);
    assert.equal(body.model, "gpt-6.3-astra");
    assert.equal(body.store, false);
    assert.ok(body.max_completion_tokens > 0);
    return Response.json({ choices: [{ message: { content } }] });
  };
  const input = { runId: "fixture", tier: "standard", focus: "presubmit", promptText: "Check this draft", manuscriptText: "Draft" };
  await assert.rejects(runManagedPrivateAudit(input), /complete JSON/);
  content = JSON.stringify({ summary: "No issues found", verdict: "clean", mathFindings: [], qualitativeFindings: [] });
  assert.equal((await runManagedPrivateAudit(input)).audit.verdict, "clean");
});
