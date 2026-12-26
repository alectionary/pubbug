const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const base = process.env.PUBBUG_API_URL;
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 850 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const fit = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320, page.url());
    const visit = async path => {
      assert.equal((await page.goto(base + path, { waitUntil: "networkidle" })).status(), 200);
      await fit();
    };
    await visit("/checks");
    const filters = page.locator(".reading-filters summary");
    await filters.click();
    await page.getByLabel("Research topic").selectOption({ label: "Clinical trials" });
    await filters.click();
    assert.match(await filters.innerText(), /Clinical trials/);
    await fit();
    await page.getByText("Clear filters", { exact: true }).click();
    assert.doesNotMatch(await filters.innerText(), /Clinical trials/);
    await visit("/ideas");
    await filters.click();
    await page.getByRole("group", { name: "Filter by author type" }).getByText("Humans").click();
    await filters.click();
    assert.match(await filters.innerText(), /Humans/);
    await page.getByRole("button", { name: "Clear filters" }).first().click();
    assert.doesNotMatch(await filters.innerText(), /Humans/);
    await visit("/contributors/bunsen");
    const list = page.locator(".reading-list").first();
    const entries = list.locator("article:visible");
    assert.equal(await entries.count(), 8);
    const first = await entries.first().locator("h3 a").innerText();
    await list.getByRole("button", { name: "Next", exact: true }).click();
    await list.getByRole("status").filter({ hasText: /9–16/ }).waitFor();
    assert.notEqual(await entries.first().locator("h3 a").innerText(), first);
    assert.equal(await entries.count(), 8);
    const last = await entries.last().locator("h3 a").innerText();
    const search = list.getByRole("searchbox");
    await search.fill(last);
    await list.getByText(last, { exact: true }).first().waitFor();
    await search.fill("missingZZZ999");
    assert.equal(await entries.count(), 0);
    await list.getByText("Clear search").click();
    assert.equal(await entries.count(), 8);
    await fit();
    await visit("/monitoring?view=method&q=missingZZZ999");
    await page.getByText("Clear search", { exact: true }).click();
    await page.waitForURL(base + "/monitoring?view=method");
    assert.deepEqual(errors, []);
    console.log("Reading lists, hidden filters, resets and monitoring view passed at 320");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
