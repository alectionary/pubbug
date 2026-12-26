const { chromium } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const width of [390, 1280, 320]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, colorScheme: width === 390 ? "dark" : "light" });
      for (const path of ["/cases/patel-2011-rocket-af-bleeding?via=bunsen#review", "/", "/cases", "/cases/PB-001", "/cases/wang-2020-mask-coefficients#verify", "/tools", "/validate", "/?following=1"]) {
        await page.goto(process.env.PUBBUG_API_URL + path, { waitUntil: "networkidle" });
        await page.evaluate(() => document.fonts.ready);
        const info = await page.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          heads: document.querySelectorAll("main h1").length,
          panes: [...document.querySelectorAll(".case-pane")].filter(el=>el.offsetWidth).map(el=>el.className),
          details: [...document.querySelectorAll("main details")].filter(el=>el.offsetWidth).length
        }));
        console.log(width, path, info);
        if (process.env.READER_CAPTURE && width !== 320) console.log("SHOT"+width+" "+path+" "+(await page.screenshot({type:"jpeg", quality:69})).toString("base64"));
        assert.ok(info.width <= width + 1, path);
        if (path === "/" || path === "/cases" || path.endsWith("#review") || path.endsWith("PB-001")) assert.equal(info.details,0);
        if (path.startsWith("/cases/")) assert.equal(info.panes.length,1);
      }
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
