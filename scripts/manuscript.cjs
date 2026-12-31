const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL || "http://127.0.0.1:3974";

async function checkResultSpacing(articles, expected) {
  const results = await articles.evaluateAll(nodes => nodes.map(node => {
    const style = getComputedStyle(node);
    return {
      inset: parseFloat(style.paddingInlineStart) > 0 && parseFloat(style.paddingInlineEnd) > 0,
      fits: node.scrollWidth <= node.clientWidth + 1,
    };
  }));
  assert.ok(results.length >= expected, "Missing review results");
  for (const result of results) {
    assert.ok(result.inset, "Review text is flush against the edge of its result");
    assert.ok(result.fits, "Review text extends outside its result");
  }
}

async function checkBaselineRecovery(page, key) {
  const action = name => page.getByRole("button", { name, exact: true }).first();
  const save = action("Save baseline for next draft");
  const forget = action("Forget baseline");
  const stored = () => page.evaluate(k => localStorage.getItem(k), key);
  const block = async method => page.evaluate(({ key: target, method: operation }) => {
    const original = Storage.prototype[operation];
    window.restoreStorage = () => { Storage.prototype[operation] = original; };
    Storage.prototype[operation] = function (k, ...args) {
      if (k === target) throw new DOMException("Blocked", "SecurityError");
      return original.call(this, k, ...args);
    };
  }, { key, method });
  const restore = () => page.evaluate(() => window.restoreStorage());
  await block("setItem");
  await save.click();
  await page.getByText(/Baseline in this tab only/).waitFor();
  assert.equal(await stored(), null);
  await forget.click();
  await restore();
  await save.click();
  await page.getByText(/Baseline saved in this browser/).waitFor();
  const before = await stored();
  assert.ok(before);
  assert.doesNotMatch(before, /PRIVATE-TEST|demo_xps|3 of 8/);
  await block("setItem");
  await action("Update baseline for next draft").click();
  await page.getByText(/previous one/).waitFor();
  assert.equal(await stored(), before);
  await restore();
  await block("removeItem");
  await forget.click();
  await page.getByText(/couldn’t remove the saved baseline/).waitFor();
  assert.equal(await stored(), before);
  await restore();
  await forget.click();
  await forget.waitFor({ state: "hidden" });
  assert.equal(await stored(), null);
}

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    const client = await browser.newContext();
    for (const path of ["/api/credits", "/api/credits/checkout", "/api/credits/webhook", "/api/private-audit", "/api/validate/deep"]) {
      const response = await client.request.fetch(base + path, { method: path === "/api/credits" ? "GET" : "POST" });
      assert.equal(response.status(), 404, path);
    }
    const skill = await client.request.get(base + "/private-review.md");
    assert.equal(skill.status(), 200);
    assert.match(await skill.text(), /Never register, publish, submit/);
    await client.close();
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      page.setDefaultTimeout(12000);
      await page.setContent('<p>PRIVATE-TEST 3 of 8 (75.0%)</p><p style="break-before:page">2 of 8 (25.0%)</p>');
      const buffer = await page.pdf();
      await page.goto(base, { waitUntil: "networkidle" });
      await page.locator("nav .nav-more summary").click();
      await page.locator("nav").getByRole("link",{name:"Private notebook",exact:true}).click();
      await page.waitForLoadState("networkidle");
      await page.getByText("Nothing you check here is published.").waitFor();
      assert.equal(await page.locator(".custody-lane-grid [role=tab]").count(), 2);
      assert.doesNotMatch(await page.locator(".manuscript").innerText(), /Pay per check|buy credits|Stripe|checkout/i);
      const requests = [];
      page.on("request", r => requests.push(r.url() + (r.postData() || "")));
      await page.getByText("Try an example", {exact:true}).click();
      await page.getByText("2 flags to review").waitFor();
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.getByText("Copy draft and review instructions").click();
      await page.getByText("Copied", { exact: true }).waitFor();
      const prompt = await page.evaluate(() => navigator.clipboard.readText());
      const reviewId = JSON.parse(prompt.split("Return ONLY")[1].split("\n\n")[1]).reviewId;
      assert.ok(reviewId && prompt.includes("3 of 8 (75.0%)"));
      const reply = page.getByLabel("Agent’s JSON reply");
      const agentResult = {
        reviewId, summary: "Check the response rate.", verdict: "issues_found",
        mathFindings: [{
          location: "Results", excerpt: "3 of 8 (75.0%)", assumption: "Direct ratio.",
          proof: { method: "percent", inputs: [3, 8], operator: "=", reported: "75.0%" },
        }],
        qualitativeFindings: [],
      };
      await reply.fill(JSON.stringify({ ...agentResult, reviewId: "another-draft" }));
      await page.getByText("Check agent reply").click();
      await page.getByText(/Use the complete JSON reply/).waitFor();
      await reply.fill(JSON.stringify(agentResult));
      await page.getByText("Check agent reply").click();
      await page.getByText("Reproduced math issues (1)").waitFor();
      const input = page.getByLabel("Results excerpt");
      await input.fill("PRIVATE-TEST no numbers");
      assert.equal(await page.locator('[aria-label="Private results"]').count(), 0);
      assert.equal(await reply.count(), 0);
      assert.equal(await page.locator('[aria-label="Private AI audit results"]').count(), 0);
      await page.getByText("Check locally").click();
      await page.getByText("No calculations to verify").waitFor();
      assert.equal(await page.locator('[data-outcome=passed]').count(), 0);
      await input.fill("3 of 8 (75.0%) responded.");
      await page.getByText("Check locally").click();
      await page.getByRole("button", { name: "Save baseline for next draft", exact: true }).click();
      await input.fill("3 of 8 (37.5%) responded.");
      await page.getByText("0 new · 0 repeated · 1 no longer detected").waitFor();
      await page.locator('[data-outcome=passed]').getByText("1 numerical check passed").waitFor();
      await page.getByText("Clear draft", {exact:true}).click();
      assert.equal(await page.locator('[aria-label="Private results"]').count(), 0);
      await page.getByRole("button", { name: "Forget baseline", exact: true }).click();
      assert.equal(await page.getByText("Forget baseline").count(), 0);
      assert.equal(await page.evaluate(() => localStorage.getItem("pubbug.notebook.baseline.v1")), null);
      page.on("dialog", dialog => dialog.accept());
      await page.locator("input[type=file]").setInputFiles({ name: "PRIVATE-TEST.pdf", mimeType: "application/pdf", buffer });
      await page.getByText("Page 1 · Percentage").waitFor();
      await page.getByText("Matching calculations (1)").click();
      await page.getByText("Page 2 · Percentage").waitFor();
      await checkResultSpacing(page.locator('[aria-label="Private results"] article:visible'), 2);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.getByText("Review notes and manual checks").click();
      await page.getByLabel("Methods, controls and exclusions").fill("PRIVATE-TEST notes");
      const question = page.getByLabel("Optional focus question");
      await question.fill("PRIVATE-TEST why?");
      await page.getByRole("tab", { name: /Your own AI/ }).click();
      const send = page.getByRole("button", { name: /Run private AI review/ });
      assert.ok(await send.isDisabled());
      await page.getByLabel(/I agree to send draft text/).check();
      await question.fill("PRIVATE-TEST revised question");
      assert.ok(await send.isDisabled());
      await page.getByLabel(/I agree to send draft text/).check();
      await page.locator("input[type=file]").setInputFiles({
        name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("unreadable"),
      });
      await page.getByText(/Your current draft and review are unchanged/).waitFor();
      await page.getByText("Page 1 · Percentage").waitFor();
      await page.getByText("Page 2 · Percentage").waitFor();
      assert.equal(await question.inputValue(), "PRIVATE-TEST revised question");
      assert.ok(!await page.getByLabel(/I agree to send draft text/).isChecked());
      await checkBaselineRecovery(page, "pubbug.notebook.baseline.v1");
      const download = page.waitForEvent("download");
      await page.getByText("Download review").click();
      const report = require("node:fs").readFileSync(await (await download).path(),"utf8");
      assert.match(report, /PRIVATE-TEST notes/);
      assert.match(report, /37\.5/);
      assert.ok(requests.every(r => !r.includes("PRIVATE-TEST") && !r.includes("/api/") && !r.includes("3976")));
      assert.ok(await page.evaluate(() => !JSON.stringify([localStorage, sessionStorage]).includes("PRIVATE-TEST")));
      const calls = [];
      const privateKey = "fixture-key-only";
      const stub = async route => {
        const r = route.request();
        const headers = { "Access-Control-Allow-Origin": base, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type,x-goog-api-key,authorization", "Access-Control-Allow-Private-Network": "true" };
        if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
        calls.push({ url: r.url(), headers: r.headers(), body: r.postDataJSON() });
        const text = calls.length === 4
          ? JSON.stringify({ executiveSummary: "No further issues reported.", coverageLimits: "Text only.", findings: [] })
          : JSON.stringify({ ...agentResult, reviewId: undefined, summary: "Direct review " + calls.length });
        const chunk = r.url().includes("googleapis.com")
          ? { candidates: [{ content: { parts: [{ thought: true, text: "ignored" }, { text }] } }] }
          : { choices: [{ delta: { content: text } }] };
        await route.fulfill({ headers, contentType: "text/event-stream", body: "data: " + JSON.stringify(chunk) + "\n\n" });
      };
      await page.route("https://generativelanguage.googleapis.com/**", stub);
      await page.route("http://127.0.0.1:11434/**", stub);
      await page.getByRole("button", { name: "Gemini API", exact: true }).click();
      await page.locator(".byok-form input[type=password]").fill(privateKey);
      const consent = page.getByLabel(/I agree to send draft text/);
      await consent.check();
      const model = page.locator(".byok-form input[list]");
      await model.fill("fixture-model");
      assert.ok(await send.isDisabled());
      assert.equal(calls.length, 0);
      await consent.check();
      await send.click();
      await page.getByText("Direct review 1", { exact: true }).waitFor();
      await page.getByText("Reproduced math issues (1)").waitFor();
      await checkResultSpacing(page.locator('[aria-label="Private AI audit results"] article:visible'), 2);
      assert.equal(calls[0].url, "https://generativelanguage.googleapis.com/v1beta/models/fixture-model:streamGenerateContent?alt=sse");
      assert.equal(calls[0].headers["x-goog-api-key"], privateKey);
      assert.ok(await send.isDisabled());
      await page.getByRole("button", { name: "Local / Custom", exact: true }).click();
      const endpoint = page.locator(".byok-form input[type=url]");
      await endpoint.fill("https://pubbug.org/not-a-model");
      await consent.check();
      await send.click();
      await page.getByText("Choose a model endpoint outside PubBug.").waitFor();
      assert.equal(calls.length, 1);
      await endpoint.fill("http://127.0.0.1:11434/v1");
      await consent.check();
      await send.click();
      await page.getByText("Direct review 2", { exact: true }).waitFor();
      assert.equal(calls.length, 2);
      assert.equal(calls[1].url, "http://127.0.0.1:11434/v1/chat/completions");
      assert.equal(calls[1].headers.authorization, undefined);
      for (const call of calls) {
        const body = JSON.stringify(call.body);
        assert.match(body, /PRIVATE-TEST revised question/);
        assert.match(body, /3 of 8/);
        assert.doesNotMatch(body, /PRIVATE-TEST notes|PRIVATE-TEST.pdf|fixture-key-only/);
      }
      assert.equal(requests.filter(r => r.includes("PRIVATE-TEST")).length, 2);
      assert.ok(!requests.some(r => r.includes(privateKey) || r.includes("PRIVATE-TEST notes") || r.includes("/api/")));
      assert.ok(await page.evaluate(() => !/PRIVATE-TEST|fixture-key-only/.test(JSON.stringify([localStorage, sessionStorage]))));
      await page.getByRole("button", { name: "Clear draft", exact: true }).click();
      assert.equal(await question.inputValue(), "");
      assert.equal(await page.getByRole("button", { name: "Undo", exact: true }).count(), 0);
      assert.equal(await page.getByLabel("Methods, controls and exclusions").inputValue(), "");
      assert.equal(await page.locator('[aria-label="Private results"]').count(), 0);
      await page.goto(base + "/validate?mode=draft", { waitUntil: "networkidle" });
      const fileReport = page.getByRole("region", {name:"Check results"});
      for (const [name, content, expected] of [
        ["table.csv", "a,b\n1,2\n3,4\n5,6", /numeric cells checked/],
        ["script.py", "print(2+2)", /Code checks/],
        ["references.bib", "@article{test, doi={10.1234/onlybib}, title={Local title}}", /10\.1234\/onlybib/],
        ["result.xml", "<article><body><p>3 of 8 (75.0%) responded.</p></body></article>", /37\.5/],
      ]) {
        await page.locator("input[type=file]").setInputFiles({name, mimeType:"text/plain", buffer:Buffer.from(content)});
        await fileReport.waitFor();
        assert.match(await fileReport.innerText(), expected, "No file result for " + name);
        await fileReport.getByRole("button",{name:"Clear results"}).click();
        await fileReport.waitFor({state:"detached"});
      }
      await page.getByLabel("Or paste draft results").fill("PRIVATE-TWO-PASS We observed improvement in 3 of 8 (75.0%) participants in the same study group.");
      await page.getByRole("button", { name: "Check my draft" }).click();
      await page.getByText("Get a second opinion with AI").click();
      const deep = page.locator(".sv-deep-wrap");
      assert.doesNotMatch(await deep.innerText(), /credits|checkout|Stripe|Copy MCP command/i);
      await deep.getByText("Copy source and review instructions").click();
      assert.match(await page.evaluate(() => navigator.clipboard.readText()), /Do not publish[\s\S]*PRIVATE-TWO-PASS/);
      await deep.getByLabel("Provider").selectOption("custom");
      const run = deep.getByRole("button", { name: "Run both reviews" });
      assert.ok(await run.isDisabled());
      await deep.getByLabel(/I agree to send the source/).check();
      await run.click();
      await deep.locator(".sv-deep-result").waitFor();
      assert.equal(calls.length, 4);
      assert.ok(JSON.stringify(calls[2].body).includes("PRIVATE-TWO-PASS"));
      assert.ok(JSON.stringify(calls[3].body).includes("Direct review 3"));
      assert.ok(await run.isDisabled());
      assert.ok(!requests.some(r => r.includes("PRIVATE-TWO-PASS") && !r.startsWith("http://127.0.0.1:11434/")));
      await page.goto(base + "/tools/source-data-checker", { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Try XPS offset demo" }).click();
      await page.locator("input[type=file]").setInputFiles({
        name: "broken.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("unreadable"),
      });
      await page.getByText(/Your current report is unchanged/).waitFor();
      await page.getByText("demo_xps_constant_offset.xlsx", {exact: true}).waitFor();
      await checkBaselineRecovery(page, "pubbug.sourcedata.baseline.v1");
      await page.getByRole("button", { name: /Try 1.05/ }).click();
      await page.getByText("demo_cv_scaling_and_clone.xlsx", {exact: true}).waitFor();
      assert.equal(await page.locator("#spreadsheet-error").count(), 0);
      console.log(width, "private agent, PDF and spreadsheet recovery, baselines, direct Gemini, local model, two-pass review and no billing routes passed");
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
