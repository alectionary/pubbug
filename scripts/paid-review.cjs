const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createHmac, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { existsSync, mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { createServer } = require("node:http");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { chromium } = require("playwright");

const host = "127.0.0.1";
const base = "http://" + host + ":3983";
const store = "http://" + host + ":3984";
const signatureKey = randomUUID();
const draft = "PRIVATE-MARKER Results. Exactly 3 of 8 (75.0%) participants returned.";
const note = "PRIVATE-NOTES for this draft only";
const providers = [];
const fixture = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks).toString();
  providers.push({ path: req.url, body });
  res.setHeader("content-type", "application/json");
  if (req.url === "/stripe") {
    res.end(JSON.stringify({ id: "cs_test_review", url: "https://checkout.stripe.com/c/pay/cs_test_review" }));
    return;
  }
  const text = JSON.stringify({
    verdict: "issues_found", summary: "Check the response rate before submission.",
    mathFindings: [{
      location: "Results", excerpt: "3 of 8 (75.0%)", assumption: "Direct ratio.",
      proof: { method: "percent", inputs: [3, 8], operator: "=", reported: "75.0%" },
    }],
    qualitativeFindings: [],
  });
  const finishReason = providers.filter(p => p.path === "/neon").length === 1 ? "MAX_TOKENS" : "STOP";
  res.end(JSON.stringify({ candidates: [{ finishReason, content: { parts: [{ text }] } }] }));
});

async function webhook(session, type = "checkout.session.completed") {
  const body = JSON.stringify({ type, data: { object: session } });
  const ts = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", signatureKey).update(ts + "." + body).digest("hex");
  const res = await fetch(base + "/api/credits/webhook", {
    method: "POST", headers: { "stripe-signature": "t=" + ts + ",v1=" + sig }, body,
  });
  assert.equal(res.status, 200);
}

async function ready(server, url) {
  for (let attempt = 0; attempt < 50 && server.exitCode === null; attempt++) {
    if ((await fetch(url).catch(() => null))?.ok) return;
    await delay(200);
  }
  throw new Error("Test server failed to start at " + url);
}

async function main() {
  const folder = mkdtempSync(join(tmpdir(), "pubbug-paid-"));
  const db = join(folder, "ledger.sqlite");
  const servers = [];
  let browser;
  try {
    fixture.listen(0, host);
    await once(fixture, "listening");
    const env = {
      ...process.env, PUBBUG_STORE_URL: store, PUBBUG_STORE_KEY: randomUUID(), PUBBUG_DB: db,
      PUBBUG_PORT: "3984", PUBBUG_LIVE: "0", NEXT_PUBLIC_SITE_URL: base,
      PUBBUG_NEON_API_KEY: "fixture", PUBBUG_NEON_PAID: "1", STRIPE_SECRET_KEY: "sk_test_fixture",
      STRIPE_WEBHOOK_SECRET: signatureKey, PUBBUG_TEST_PROVIDERS: "http://" + host + ":" + fixture.address().port,
    };
    const start = args => {
      const server = spawn(process.execPath, args, { env, stdio: "inherit" });
      servers.push(server);
      return server;
    };
    const ledger = start(["store/store.mjs"]);
    const app = start(["--require", "./scripts/paid-providers.cjs", "node_modules/next/dist/bin/next", process.argv.includes("--dev") ? "dev" : "start", "-H", host, "-p", "3983"]);
    await Promise.all([ready(ledger, store + "/health"), ready(app, base + "/api/version")]);
    browser = await chromium.launch({ args: ["--no-sandbox"] });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const requests = [];
    context.on("request", r => requests.push({ url: r.url(), data: r.postData() || "" }));
    await context.route("https://checkout.stripe.com/**", route => route.fulfill({ contentType: "text/html", body: "<title>Stripe fixture</title>" }));
    await page.goto(base + "/notebook", {waitUntil:"load"});
    await page.getByRole("tab", {name: /Pay per check/}).waitFor();
    const input = page.getByLabel("Results excerpt");
    await input.fill(draft);
    await page.getByText("Review notes and manual checks").click();
    const notes = page.getByLabel("Methods, controls and exclusions");
    await notes.fill(note);
    await page.getByRole("tab", { name: /Pay per check/ }).click();
    await page.getByRole("button", { name: "Need an account?" }).click();
    await page.getByLabel("PubBug handle").fill("draft-tester");
    await page.getByLabel("Password (12+ characters)").fill(randomUUID());
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await page.getByText("0 credits available", { exact: true }).waitFor();
    const send = page.getByRole("button", { name: /Send for private review/ });
    assert.ok(await send.isDisabled());
    const buy = page.getByRole("button", { name: /Buy Single Paper/ });
    await page.evaluate(() => { window.originalOpen = window.open; window.open = () => null; });
    await buy.click();
    await page.getByText(/Allow a new tab for Stripe checkout/).waitFor();
    assert.equal(providers.length, 0);
    assert.equal(await input.inputValue(), draft);
    await page.evaluate(() => { window.open = window.originalOpen; });
    const checkout = context.waitForEvent("page", { timeout: 10000 });
    await buy.click();
    const stripe = await checkout;
    await stripe.waitForURL("https://checkout.stripe.com/c/pay/cs_test_review");
    assert.equal(await stripe.evaluate(() => window.opener), null);
    assert.equal(await input.inputValue(), draft);
    assert.equal(await notes.inputValue(), note);
    assert.deepEqual(providers.map(p => p.path), ["/stripe"]);
    const form = Object.fromEntries(new URLSearchParams(providers[0].body));
    assert.equal(form["line_items[0][price_data][unit_amount]"], "900");
    assert.equal(form["metadata[pubbug_handle]"], "draft-tester");
    assert.equal(form.mode, "payment");
    assert.ok(!JSON.stringify(form).includes("PRIVATE-"));
    const metadata = Object.fromEntries(Object.entries(form).filter(([k]) => k.startsWith("metadata[")).map(([k, v]) => [k.slice(9, -1), v]));
    const session = { id: "cs_test_review", metadata, mode: "payment", currency: "usd", amount_total: 900, payment_status: "unpaid" };
    await webhook(session);
    const wallet = async () => (await context.request.get(base + "/api/credits")).json();
    assert.equal((await wallet()).balance, 0);
    await stripe.goto(form.success_url);
    assert.equal((await wallet()).balance, 0);
    session.payment_status = "paid";
    await webhook(session, "checkout.session.async_payment_succeeded");
    await webhook(session);
    assert.equal((await wallet()).balance, 1);
    await page.bringToFront();
    await page.getByText("1 credit available", { exact: true }).waitFor();
    assert.ok(await send.isDisabled());
    const consent = page.getByLabel(/I have permission to send this text to Google Gemini 4 Neon/);
    await consent.check();
    await send.click();
    await page.getByText(/Review failed. Your credits were returned./).waitFor();
    assert.equal((await wallet()).balance, 1);
    assert.ok(await send.isDisabled());
    await consent.check();
    await send.click();
    await page.getByText("Reproduced math issues (1)").waitFor();
    await page.getByText("0 credits available", { exact: true }).waitFor();
    assert.equal((await wallet()).balance, 0);
    const denied = await context.request.post(base + "/api/private-audit", { headers: { origin: base }, data: { manuscriptText: draft } });
    assert.equal(denied.status(), 402);
    assert.deepEqual(providers.map(p => p.path), ["/stripe", "/neon", "/neon"]);
    assert.ok(providers.slice(1).every(p => p.body.includes(draft) && !p.body.includes(note)));
    assert.ok(requests.every(r => !r.url.includes("PRIVATE-") && !r.data.includes(note) && (!r.data.includes("PRIVATE-MARKER") || r.url === base + "/api/private-audit")));
    assert.ok(await page.evaluate(() => !JSON.stringify([localStorage, sessionStorage]).includes("PRIVATE-")));
    for (const path of [db, db + "-wal"]) {
      if (existsSync(path)) assert.ok(!readFileSync(path).includes("PRIVATE-"));
    }
    console.log("Private checkout, signed late and duplicate delivery, refund, retry, verified finding, empty balance and draft isolation passed");
  } finally {
    await browser?.close();
    for (const server of servers) server.kill();
    fixture.close();
    rmSync(folder, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
