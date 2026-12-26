const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL || "https://pubbug.org";

(async()=>{
  const browser = await chromium.launch({args:["--no-sandbox"]});
  try {
    for (const width of [390,1280]) {
      const page = await browser.newPage({viewport:{width,height:844}});
      const fit = async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),page.url());
      const button = name=>page.getByRole("button",{name,exact:true});
      await page.goto(base,{waitUntil:"networkidle"});
      await button("Investigate another result").click();
      const picker = page.getByRole("region",{name:"Pick an investigation"});
      await picker.getByRole("button",{name:"Check math"}).click();
      await picker.locator(".math-check").waitFor();
      await fit();
      await picker.getByText("Write a verification or challenge").click();
      await picker.getByLabel("Independent calculation").fill("My private working");
      await picker.getByLabel("Source and assumptions").fill("Original results table");
      await fit();
      await picker.getByText("Follow updates",{exact:true}).click();
      await picker.getByRole("button",{name:"+ This case",exact:true}).click();
      const path = await picker.locator("h2 a").getAttribute("href");
      await picker.getByText("✓ This case").waitFor();
      await button("30 min · Read the source").click();
      await picker.getByText("Compare the evidence").waitFor();
      await button("Use my AI agent").click();
      for (const agent of ["Codex","Claude"]) {
        const link = await picker.getByText("Open in "+agent).getAttribute("href");
        assert.ok(link.includes("check=") && link.endsWith("&agent="+agent.toLowerCase()+"#load"));
      }
      await fit();
      await page.getByRole("region",{name:"Findings",exact:true}).getByRole("link",{name:"Following",exact:true}).click();
      await page.waitForURL(/following=1/);
      await page.reload({waitUntil:"networkidle"});
      await page.locator('article h3 a[href="'+path+'"]').waitFor();
      await fit();
      await page.locator("article h3 a").first().click();
      await page.locator('.case-primary-actions a[href="#case-evidence"]').click();
      await page.locator("summary").filter({hasText:/^Following$/}).waitFor();
      await page.getByText("Download share image").waitFor();
      await fit();
      console.log("Investigation, agent handoff links and following passed",width,path);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
