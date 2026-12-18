const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, permissions:["clipboard-read","clipboard-write"] });
      page.setDefaultTimeout(12000);
      const click = name => page.getByRole("button", { name, exact:true }).first().click();
      const requests = [];
      page.on("request", r => requests.push(decodeURIComponent(r.url()) + (r.postData() || "")));
      await page.goto("http://127.0.0.1:3974/", {waitUntil:"networkidle"});
      await page.locator("nav .nav-more summary").click();
      await page.getByRole("link", { name: "Paste a result", exact: true }).click();
      await page.waitForURL("**/validate?mode=text", {waitUntil:"networkidle"});
      const input = page.getByLabel("Paste a result or table");
      await input.fill("3 of 8 (37.5%)");
      await click("Check text");
      await page.locator(".quick-check [data-state=consistent]").waitFor();
      await input.fill("3 of 8 (75.0%)");
      await click("Check text");
      await page.locator(".quick-check [data-state=mismatch]").getByText(/37\.5/).first().waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await click("Continue in Studio");
      await page.waitForFunction(() => document.querySelector(".studio-paste-box textarea")?.value === "3 of 8 (75.0%)");
      await click("Open in Studio");
      if (width === 390) await page.getByRole("tab",{name:/Paper & Forensics/}).click();
      await click("Pin to Findings");
      await click("Retain");
      await click("Copy retained evidence");
      assert.match(await page.evaluate(() => navigator.clipboard.readText()), /37\.5/);
      assert.ok(!requests.some(r => r.includes("75.0%") || r.includes("/api/audit")));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const blotUrl="http://127.0.0.1:3974/tools/western-blot-duplication-checker";
      const serverPage=await page.request.get(blotUrl);
      assert.equal(serverPage.status(),200);
      assert.doesNotMatch(await serverPage.text(),/<button[^>]*>Try sample Western blot/);
      await page.goto(blotUrl,{waitUntil:"domcontentloaded"});
      await click("Try sample Western blot");
      await page.locator("canvas.lens-canvas").waitFor();
      await page.close();
      console.log("Local replay, private Studio handoff, pin and selective export passed at", width);
    }
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
