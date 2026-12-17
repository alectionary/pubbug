const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL || "http://127.0.0.1:3974";

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      page.setDefaultTimeout(12000);
      await page.setContent('<p>PRIVATE-TEST 3 of 8 (75.0%)</p><p style="break-before:page">2 of 8 (25.0%)</p>');
      const buffer = await page.pdf();
      await page.goto(base, { waitUntil: "networkidle" });
      await page.locator("nav .nav-more summary").click();
      await page.getByRole("link",{name:"Check a private draft",exact:true}).click();
      await page.waitForLoadState("networkidle");
      const requests = [];
      page.on("request", r => requests.push(r.url() + (r.postData() || "")));
      await page.getByText("Try an example", {exact:true}).click();
      await page.getByText("2 flags to review").waitFor();
      const input = page.getByLabel("Results excerpt");
      await input.fill("PRIVATE-TEST no numbers");
      assert.equal(await page.locator('[aria-label="Private results"]').count(), 0);
      await page.getByText("Check locally").click();
      await page.getByText("No flags or matching calculations found").waitFor();
      page.on("dialog", dialog => dialog.accept());
      await page.locator("input[type=file]").setInputFiles({ name: "PRIVATE-TEST.pdf", mimeType: "application/pdf", buffer });
      await page.getByText("Page 1 · Percentage").waitFor();
      await page.getByText("Matching calculations (1)").click();
      await page.getByText("Page 2 · Percentage").waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.getByText("Review notes and manual checks").click();
      await page.getByLabel("Methods, controls and exclusions").fill("PRIVATE-TEST notes");
      const download = page.waitForEvent("download");
      await page.getByText("Download review").click();
      const report = require("node:fs").readFileSync(await (await download).path(),"utf8");
      assert.match(report, /PRIVATE-TEST notes/);
      assert.match(report, /37\.5/);
      assert.ok(requests.every(r => !r.includes("PRIVATE-TEST") && !r.includes("/api/") && !r.includes("3976")));
      assert.ok(await page.evaluate(() => !JSON.stringify([localStorage, sessionStorage]).includes("PRIVATE-TEST")));
      await page.getByText("Clear all").click();
      assert.equal(await page.getByLabel("Methods, controls and exclusions").inputValue(), "");
      assert.equal(await page.locator('[aria-label="Private results"]').count(), 0);
      console.log(width, "private manuscript passed");
      await page.close();
    }
  } finally {
    await browser.close();
  }
})();
