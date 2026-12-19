const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL;
(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(7000);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(base + "/context", { waitUntil: "networkidle" });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const example = page.locator("#BSN-P-D58EA847");
    await example.getByRole("button", { name: "Copy answer with sources" }).click();
    await example.getByText("Copied", { exact: true }).waitFor();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(copied, /^Both counts are for placebo groups/);
    assert.ok(copied.includes("https://doi.org/") && copied.includes("#evidence-record"));
    await example.getByRole("link", { name: "Inspect or challenge this check" }).click();
    await page.locator("#evidence-record").getByText(/Both counts are for placebo groups/).waitFor();
    assert.match(await page.locator('meta[property="og:description"]').getAttribute("content"), /^Both counts are for placebo groups/);
    for (const path of ["/accountability", "/campaigns?q=PB-001", "/cases/PB-001"]) {
      const response = await page.goto(base + path, { waitUntil: "networkidle" });
      assert.equal(response.status(), 200);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), path);
      console.log(path, await page.locator("h1").first().innerText());
    }
    const record = page.locator("#evidence-record");
    await record.getByText("Challenge", { exact: true }).click();
    assert.equal(
      await page.locator('#verify select:has(option[value="Challenge"])').first().inputValue(),
      "Challenge",
    );
    await record.getByText("Reproduce", { exact: true }).click();
    assert.equal(
      await page.locator('#verify select:has(option[value="Challenge"])').first().inputValue(),
      "Verify",
    );
    await record.getByText("Explain", { exact: true }).click();
    assert.equal(
      await page.locator('#compose-comment select[aria-label="Contribution"]').inputValue(),
      "explanation",
    );
    await record.getByText("Are you an author or appealing a decision?").click();
    await record.getByText("Author response", { exact: true }).click();
    await page
      .locator("#compose-comment")
      .getByText(/self-declared author/)
      .waitFor();
    await record.getByText("Appeal", { exact: true }).click();
    assert.match(await page.locator("#compose-comment textarea").first().inputValue(), /^Appeal request/);
    const feed = await (await page.request.get(base + "/api/changes?case=PB-001")).json();
    assert.equal(feed.items.length, 1);
    assert.ok(feed.items[0].caution);
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
