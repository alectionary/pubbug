const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL || "http://127.0.0.1:3974";
(async () => {
  const browser = await chromium.launch({args:["--no-sandbox"]});
  try {
    for (const width of [1366,390,320]) {
      const page = await browser.newPage({viewport:{width,height:900},permissions:["clipboard-read","clipboard-write"]});
      const errors = [];
      page.on("pageerror", e=>errors.push(e.message));
      page.on("console", m=>{if(m.type()==="error") console.error(m.text().slice(0,200));});
      await page.goto(base+"/map",{timeout:90000});
      await page.getByRole("heading",{name:"Research map",exact:true}).waitFor();
      await page.waitForTimeout(1000);
      if (process.env.MAP_CAPTURE) console.log("image"+width+" "+(await page.screenshot({type:"jpeg",quality:80})).toString("base64"));
      const button = name=>page.getByRole("button",{name,exact:true});
      const question = page.locator("h2[aria-live]");
      const first = await question.textContent();
      await button("Next question").click();
      await page.waitForFunction(t=>document.querySelector("h2[aria-live]").textContent!==t,first,{timeout:5000});
      await button("Copy prompt for my agent").click();
      await button("Prompt copied").waitFor();
      const prompt = await page.evaluate(()=>navigator.clipboard.readText());
      assert.ok(prompt.includes(await question.textContent()) && prompt.includes("#verify"));
      await button("Connected MCP").click();
      await button("Copy mission prompt").click();
      const mcp = await page.evaluate(()=>navigator.clipboard.readText());
      assert.match(mcp,/claim_mission/);
      assert.match(mcp,/M-[A-F0-9]{10}/);
      assert.ok(!mcp.includes(await question.textContent()));
      const url = page.url();
      const current = await question.textContent();
      await page.reload();
      assert.equal(await question.textContent(),current);
      await button("Zoom in").click();
      await button("Fit map").click();
      await page.getByRole("button",{name:/^Figures, /}).click();
      await button("List view").click();
      await page.locator("button[aria-pressed]").filter({has:page.locator("small")}).first().waitFor();
      const search = page.getByRole("searchbox",{name:"Search questions"});
      await search.fill("NO-MATCH-XYZ987");
      await button("Clear filters").click();
      await button("Map view").click();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.ok(url.includes("?case="));
      assert.deepEqual(errors,[]);
      console.log("Passed map, agent handoff, permalink, search and list",width);
      await page.close();
    }
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
