const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    await page.goto((process.env.PUBBUG_API_URL || "https://pubbug.org") + "/weekly", {waitUntil:"networkidle"});
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1080, 320, 390, 600, 760, 761, 768, 800, 959, 960, 961, 940, 941, 1024, 1040, 1041, 1100, 1170, 1171, 1280]) {
      await page.setViewportSize({width,height:844});
      const layout = await page.locator("nav").first().evaluate(nav => {
        const word = nav.querySelector(".brand span");
        return { lines: Math.round(word.offsetHeight/parseFloat(getComputedStyle(word).lineHeight)), overflow: nav.scrollWidth-nav.clientWidth };
      });
      const menu = page.locator("nav .nav-more").first();
      await menu.locator("summary").click();
      assert.equal(await page.locator('nav[aria-label="Primary"] a[href="/great-ai-audit"]:visible').count(),1,"Audit link at "+width);
      await page.keyboard.press("Escape");
      assert.equal(layout.lines,1,"Wordmark wrapped at "+width);
      assert.ok(layout.overflow<=1,"Navigation overflow at "+width+" by "+layout.overflow);
    }
    console.log("Header passed 20 viewport widths");
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
