const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.PUBBUG_API_URL || "https://pubbug.org";

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      page.setDefaultTimeout(45000);
      const fit = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), page.url());
      const search = page.getByRole("searchbox", { name: "Find a paper" });
      await page.goto(base, { waitUntil: "networkidle" });
      await fit();
      await page.getByRole("button", {name:"All papers",exact:true}).click();
      await page.getByRole("button", {name:"Several cases"}).click();
      await search.fill("https://doi.org/10.1016/S1473-3099(20)30831-8");
      await page.locator("#papers a").filter({hasText:/2 cases/}).waitFor();
      await page.getByRole("button", { name: "Open paper", exact: true }).waitFor();
      await search.press("Enter");
      await page.locator("#cases article").first().waitFor();
      assert.equal(await page.locator("#cases > article").count(), 2);
      await fit();
      await page.locator('#cases h3 a[href="/cases/PB-007"]').click();
      await page.locator(".case-back").click();
      await page.locator("#cases article:target").waitFor();
      await page.getByRole("link", {name:"Check this paper",exact:true}).click();
      await page.locator("#paper-id").waitFor();
      assert.match(await page.locator("#paper-id").inputValue(), /30831-8$/);
      await fit();
      await page.locator(".breadcrumb-bar a").first().click();
      await page.getByRole("link",{name:"All papers",exact:true}).click();
      await search.waitFor();
      await page.waitForLoadState("networkidle");
      await search.fill("PB-003");
      await page.locator("#papers a").filter({hasText:/1 case\b/}).waitFor();
      await page.getByRole("button", { name: "Open paper", exact: true }).waitFor();
      await search.press("Enter");
      await page.locator('#cases h3 a[href="/cases/PB-003"]').waitFor();
      await fit();
      await page.goto(base + "/?q=10.0000%2Fpubbug-unlisted", {waitUntil:"networkidle"});
      await page.getByRole("button",{name:"Open paper"}).click();
      const empty = page.locator("#cases");
      await empty.getByText(/No one has posted a case|No saved cases/).waitFor();
      assert.equal(await empty.locator("article").count(), 0);
      assert.equal(await empty.getByRole("link", { name: "Start a check" }).getAttribute("href"), "/validate?q=10.0000%2Fpubbug-unlisted");
      await fit();
      console.log(width, "paper search, two cases, evidence return, check, single case and unlisted paper passed");
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
