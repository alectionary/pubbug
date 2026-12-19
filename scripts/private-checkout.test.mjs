import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { readFileSync } from "node:fs";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const checkout = require("@/app/api/credits/checkout/route.ts");
const webhook = require("@/app/api/credits/webhook/route.ts");
const review = require("@/app/api/private-audit/route.ts");
const origin = "https://pubbug.org";

function request(path, data, headers = {}) {
  return new NextRequest(origin + path, {
    method: "POST",
    headers: { "content-type": "application/json", origin, host: "pubbug.org", ...headers },
    body: JSON.stringify(data),
  });
}

test("private purchases pay for the chosen pack and only the model receives draft text", async t => {
  const prior = process.env;
  const original = globalThis.fetch;
  t.after(() => {
    process.env = prior;
    globalThis.fetch = original;
  });
  process.env = {
    ...prior, STRIPE_SECRET_KEY: "test", STRIPE_WEBHOOK_SECRET: "fixture",
    PUBBUG_PRIVATE_OPENAI_KEY: "model-fixture", PUBBUG_STORE_KEY: "ledger-fixture",
    PUBBUG_STORE_URL: "https://ledger.invalid",
  };
  const draft = "PRIVATE-MARKER This is an unpublished manuscript.";
  const ledger = [];
  let payment;
  let modelRequest;
  globalThis.fetch = async (url, init) => {
    if (url === "https://api.stripe.com/v1/checkout/sessions") {
      payment = Object.fromEntries(new URLSearchParams(init.body));
      return Response.json({ url: "https://checkout.stripe.com/fixture", id: "cs_fixture" });
    }
    if (url === "https://api.openai.com/v1/chat/completions") {
      modelRequest = JSON.parse(init.body);
      const content = JSON.stringify({ verdict: "clean", summary: "Review complete.", mathFindings: [], qualitativeFindings: [] });
      return Response.json({ choices: [{ message: { content } }] });
    }
    assert.equal(url, "https://ledger.invalid");
    ledger.push(JSON.parse(init.body));
    return Response.json({ handle: "author", remaining: 0 });
  };
  const pack = { packId: "shot-1", returnPath: "/notebook", manuscriptText: draft };
  const signedIn = { cookie: "pubbug_session=fixture" };
  assert.equal((await checkout.POST(request("/api/credits/checkout", pack))).status, 401);
  assert.equal((await checkout.POST(request("/api/credits/checkout", pack, signedIn))).status, 200);
  assert.equal(payment["line_items[0][price_data][unit_amount]"], "900");
  assert.ok(!JSON.stringify(payment).includes("PRIVATE-MARKER"));
  const metadata = Object.fromEntries(Object.entries(payment).filter(([k]) => k.startsWith("metadata[")).map(([k, v]) => [k.slice(9, -1), v]));
  const grant = (change = {}, signature = true) => {
    const event = { type: "checkout.session.completed", data: { object: {
      id: "cs_fixture", payment_status: "paid", amount_total: 900, mode: "payment", currency: "usd", metadata, ...change,
    } } };
    const ts = Math.floor(Date.now() / 1000);
    const mac = createHmac("sha256", "fixture").update(ts + "." + JSON.stringify(event)).digest("hex");
    return webhook.POST(request("/api/credits/webhook", event, { "stripe-signature": signature ? `t=${ts},v1=${mac}` : "" }));
  };
  assert.equal((await grant({}, false)).status, 400);
  assert.equal((await grant({ amount_total: 9 })).status, 400);
  assert.equal((await grant({ currency: "eur" })).status, 400);
  await grant({ payment_status: "unpaid" });
  await grant({ metadata: { product: "other" } });
  assert.equal(ledger.length, 1);
  assert.equal((await grant()).status, 200);
  assert.equal(ledger[1].amount, 1);
  assert.equal(ledger[1].handle, "author");
  const result = await review.POST(request("/api/private-audit", { manuscriptText: draft }, signedIn));
  assert.equal(result.status, 200);
  assert.ok(modelRequest.messages[0].content.includes(draft));
  assert.equal(modelRequest.store, false);
  assert.deepEqual(ledger.map(entry => entry.op), ["credits_balance", "credits_grant", "credit_reserve", "credit_settle"]);
  assert.ok(!JSON.stringify(ledger).includes("PRIVATE-MARKER"));
  const old = { ...metadata };
  delete old.product;
  await grant({ metadata: old, success_url: "https://other.invalid/notebook?checkout=success&pack=shot-1&session_id=123" });
  assert.equal(ledger.length, 4);
  await grant({ metadata: old, id: "cs_old", success_url: "https://pubbug.org/notebook?checkout=success&pack=shot-1&session_id={CHECKOUT_SESSION_ID}" });
  assert.equal(ledger[4].ref, "cs_old");
});

test("Neon receives only the private review and incomplete answers return the credit", async t => {
  const prior = process.env;
  const original = globalThis.fetch;
  t.after(() => {
    process.env = prior;
    globalThis.fetch = original;
  });
  process.env = {
    PUBBUG_NEON_API_KEY: "neon-fixture", PUBBUG_PRIVATE_OPENAI_KEY: "unused",
    PUBBUG_STORE_KEY: "ledger-fixture", PUBBUG_STORE_URL: "https://ledger.invalid",
  };
  const { getManagedAiCapabilities } = require("@/lib/managed-ai");
  assert.equal(getManagedAiCapabilities().managedAiConfigured, false);
  process.env.PUBBUG_NEON_PAID = "1";
  assert.equal(getManagedAiCapabilities().standardModelLabel, "Google Gemini 4 Neon");
  const draft = "PRIVATE-MARKER Unpublished test draft.";
  const ledger = [];
  const calls = [];
  let finishReason = "STOP";
  globalThis.fetch = async (url, init) => {
    if (url === "https://ledger.invalid") {
      ledger.push(JSON.parse(init.body));
      return Response.json({ remaining: 0 });
    }
    calls.push({url, init});
    const text = JSON.stringify({ verdict: "clean", summary: "Review complete.", mathFindings: [], qualitativeFindings: [] });
    return Response.json({ candidates: [{ finishReason, content: { parts: [{ thought: true, text: "internal" }, { text }] } }] });
  };
  const run = () => review.POST(request("/api/private-audit", { manuscriptText: draft, shotToken: "fixture" }));
  assert.equal((await run()).status, 200);
  finishReason = "MAX_TOKENS";
  assert.equal((await run()).status, 502);
  assert.deepEqual(ledger.map(entry => entry.op), ["credit_reserve", "credit_settle", "credit_reserve", "credit_refund"]);
  assert.ok(!JSON.stringify(ledger).includes("PRIVATE-MARKER"));
  assert.equal(calls.length, 2);
  for (const {url, init} of calls) {
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent");
    assert.equal(init.headers["x-goog-api-key"], "neon-fixture");
    assert.equal(init.redirect, "error");
    assert.ok(init.body.includes(draft));
  }
});

test("both credit screens preserve the current tab at checkout", () => {
  for (const screen of ["ManuscriptChecker", "DeepAuditRunner"]) {
    const source = readFileSync(new URL("../src/components/" + screen + ".tsx", import.meta.url), "utf8");
    assert.doesNotMatch(source, /window\.location(?:\.(?:assign|replace)\(|(?:\.href)?\s*=)|["']\/api\/credits\/checkout["']/, screen);
    assert.match(source, /useCreditCheckout\(/, screen);
  }
});
