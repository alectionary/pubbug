const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL;
const inbox = (...args) =>
  require("node:child_process").execFileSync(process.execPath, ["scripts/private-inbox.mjs", ...args], {
    encoding: "utf8",
  });
(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(7000);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(base + "/context", { waitUntil: "domcontentloaded" });
    await page.locator("#BSN-P-D58EA847").waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const example = page.locator("#BSN-P-D58EA847");
    await example.getByRole("button", { name: "Copy answer with sources" }).click();
    await example.getByText("Copied", { exact: true }).waitFor();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(copied, /^Both counts are for placebo groups/);
    assert.ok(copied.includes("https://doi.org/") && copied.includes("#evidence-record"));
    await example.getByRole("link", { name: "Inspect or challenge this check" }).click();
    await page
      .locator("#evidence-record .case-story")
      .getByText(/Both counts are for placebo groups/)
      .waitFor();
    assert.match(
      await page.locator('meta[property="og:description"]').getAttribute("content"),
      /^Both counts are for placebo groups/,
    );
    const livePages = ["/accountability", "/methodology", "/investigations", "/outcomes"];
    for (const path of [...livePages, "/campaigns?q=PB-001", "/cases/PB-001"]) {
      const response = await page.goto(base + path, { waitUntil: "domcontentloaded" });
      assert.equal(response.status(), 200);
      await page.locator("h1").first().waitFor();
      if (livePages.includes(path)) {
        assert.notEqual(response.headers()["x-nextjs-prerender"], "1", path);
        assert.doesNotMatch(await page.locator("main").innerText(), /Live (reports|review counts) are unavailable|Reader activity is unavailable|Community reports are temporarily unavailable/, path);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), path);
      console.log(path, await page.locator("h1").first().innerText());
    }
    const record = page.locator("#evidence-record");
    const view = async hash => page.locator(`.case-primary-actions a[href="#${hash}"]`).click();
    await view("discussion");
    await record.getByText("Challenge", { exact: true }).click();
    assert.equal(
      await page.locator('#verify select:has(option[value="Challenge"])').first().inputValue(),
      "Challenge",
    );
    await view("discussion");
    await record.getByText("Reproduce", { exact: true }).click();
    assert.equal(
      await page.locator('#verify select:has(option[value="Challenge"])').first().inputValue(),
      "Verify",
    );
    await view("discussion");
    await record.getByText("Explain", { exact: true }).click();
    assert.equal(
      await page.locator('#compose-comment select[aria-label="Contribution"]').inputValue(),
      "explanation",
    );
    await view("review");
    await record.locator("#interpretation h2").waitFor();
    await record.locator("#interpretation").getByText(/corrected 420,000/).waitFor();
    await record.getByRole("link", { name: "I used this result", exact: true }).click();
    await record.getByLabel("I used a number").check();
    await record.getByLabel("Original estimate").fill("0.3");
    await record.getByLabel("After rerunning").fill("0.1");
    assert.match(await record.locator("output").innerText(), /decreased by 0.2/);
    const localNote = "My unpublished estimate";
    await record.getByLabel("What changes in your work?").fill(localNote);
    const download = page.waitForEvent("download");
    await record.getByRole("button", { name: "Download review note" }).click();
    const text = require("node:fs").readFileSync(await (await download).path(), "utf8");
    assert.equal(text.split("https://doi.org/10.1016/j.chemosphere.2024.143903").length, 2);
    assert.ok(
      text.includes(localNote) &&
        text.includes("10.1016/j.chemosphere.2024.143319") &&
        text.includes("Journal correction"),
    );
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await record.locator('#reliance a[href="#respond"]').click();
    await record.getByRole("heading", { name:"Send evidence privately" }).waitFor();
    if (
      base === "http://127.0.0.1:3973" &&
      process.env.PUBBUG_STORE_KEY === "isolated-test" &&
      process.env.PUBBUG_DB &&
      process.env.PUBBUG_STORE_URL === "http://127.0.0.1:3978"
    ) {
      const endpoint = base + "/api/private-reply";
      const message = "Synthetic private evidence for PB-001";
      const email = "author@example.org";
      const payload = { caseId: "PB-001", revision: "original", message, email };
      for (const [origin, data, status] of [
        ["https://example.org", payload, 403],
        [base, { ...payload, revision: "old" }, 409],
        [base, { ...payload, caseId: "missing" }, 404],
        [base, { ...payload, op: "public" }, 400],
        [base, { ...payload, message: " " }, 400],
      ]) {
        assert.equal((await page.request.post(endpoint, { headers: { origin }, data })).status(), status);
      }
      assert.equal((await page.request.get(endpoint)).status(), 405);
      const db = new (require("node:sqlite").DatabaseSync)(process.env.PUBBUG_DB, { readOnly: true });
      const entries = () => db.prepare("SELECT COUNT(*) AS n FROM entries").get().n;
      const count = entries();
      await record.getByLabel(/What should we recheck/).fill(message);
      await record.getByLabel(/Email for a reply/).fill(email);
      const response = page.waitForResponse(endpoint);
      await record.getByRole("button", { name: "Send privately" }).click();
      const sent = await response;
      assert.equal(sent.status(), 201);
      assert.match(sent.headers()["cache-control"], /no-store/);
      const receipt = await record.locator("#respond code").innerText();
      assert.match(receipt, /^[a-f0-9]{24}$/);
      assert.deepEqual(await sent.json(), { receipt });
      assert.equal(entries(), count);
      const row = db.prepare("SELECT * FROM private_replies WHERE receipt=?").get(receipt);
      assert.equal(row.case_id, "PB-001");
      assert.equal(row.doi, "10.1016/j.chemosphere.2024.143319");
      assert.equal(row.message, message);
      assert.equal(row.email, email);
      assert.equal(row.revision, "original");
      db.close();
      for (const path of ["/api/community", "/api/changes?case=PB-001", "/cases/PB-001"]) {
        const publicPage = await page.request.get(base + path);
        assert.equal(publicPage.status(), 200);
        const body = await publicPage.text();
        for (const value of [email, message, receipt, localNote]) assert.ok(!body.includes(value));
      }
      assert.ok(inbox().includes(receipt) && !inbox().includes(email));
      assert.equal(JSON.parse(inbox(receipt)).message, message);
      inbox(receipt, "reviewed");
      assert.ok(!inbox().includes(receipt));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    await record.getByRole("link", { name: "Author response", exact: true }).click();
    await page
      .locator("#compose-comment")
      .getByText(/self-declared author/)
      .waitFor();
    await view("verify");
    await record.getByRole("link", { name:"Respond to this finding", exact:true }).click();
    await record.getByRole("link", { name: "Appeal", exact: true }).click();
    assert.match(await page.locator("#compose-comment textarea").first().inputValue(), /^Appeal request/);
    const feed = await (await page.request.get(base + "/api/changes?case=PB-001")).json();
    assert.equal(feed.items.length, 1);
    assert.ok(feed.items[0].caution);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(base + "/cases/PB-021#reliance", { waitUntil: "domcontentloaded" });
      await page.locator("#reliance:visible").getByLabel("I relied on the conclusion").check();
      await page
        .locator("#reliance")
        .getByText(/remaining evidence/)
        .waitFor();
      await page
        .locator("#revision p")
        .filter({ hasText: /We withdraw/ })
        .waitFor();
      assert.match(await page.locator("#revision strong").innerText(), /Part of our claim withdrawn/);
      assert.match(await page.locator("#answer").innerText(), /11 estimates for accuracy/);
      assert.equal(await page.locator("#calculation").count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      await page.locator("#reliance").getByLabel("I cited the paper for background").check();
      await page
        .locator("#reliance")
        .getByText(/sentence around your citation/)
        .waitFor();
      await page.goto(base + "/cases/PB-001#respond", { waitUntil: "domcontentloaded" });
      await page.locator("#respond").getByLabel(/What should we recheck/).waitFor();
      assert.equal(await page.locator(".case-pane:visible").count(), 1);
      assert.equal(await page.locator(".case-pane details:visible").count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      console.log("Private reply, reliance and correction layout passed at", width);
    }
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
