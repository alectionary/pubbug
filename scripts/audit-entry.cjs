const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL || "http://127.0.0.1:3974";

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const [width, agent] of [[390,"claude"],[1280,"codex"]]) {
      const page = await browser.newPage({viewport:{width,height:900}});
      page.setDefaultTimeout(12000);
      const click = name => page.getByRole("button",{name,exact:true}).first().click();
      const fit = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), page.url());
      const home = async () => {
        await page.goto(base + "/validate",{waitUntil:"networkidle"});
        await page.getByText("Use an AI assistant", {exact:true}).click();
        await page.getByRole("combobox",{name:"Review with"}).selectOption(agent);
        await fit();
      };
      const requests = [];
      page.on("request", r => requests.push(r.url() + (r.postData() || "")));
      await page.setContent("<h1>Table 1</h1><p>3 of 8 (75.0%)</p>");
      const buffer = await page.pdf();
      await home();
      await page.getByLabel("DOI, PubMed ID or arXiv ID").fill("a private note");
      await click("Load paper");
      await page.locator(".audit-entry [role=alert]").waitFor();
      assert.ok(!requests.some(r => r.includes("private note")));
      if (width === 390) {
        await click("Paste text");
        await page.getByLabel("Paste a result or table").fill("3 of 8 (75.0%)");
        await click("Load text");
      } else {
        await click("PDF");
        await page.locator("input[type=file]").setInputFiles({name:"Example.pdf",mimeType:"application/pdf",buffer});
      }
      await page.locator(".audit-next, .audit-entry [role=alert], .studio [role=alert]").first().waitFor({timeout:45000});
      if (!(await page.locator(".audit-next").isVisible())) throw Error((await page.locator("main").innerText()).slice(0,1200));
      assert.ok(!requests.some(r => r.includes("75.0%") || r.includes("/api/audit") || r.includes("127.0.0.1:3976")));
      await fit();
      await click(agent === "claude" ? "Set up Claude Code" : "Set up Codex");
      await page.getByRole("link",{name:/Download for Mac/}).waitFor();
      const popup = page.waitForEvent("popup");
      await click("Connect agents");
      await (await popup).getByText("Connect this tab").click();
      await page.getByRole("button",{name:"Run audit",exact:true}).waitFor();
      assert.equal(await page.getByLabel("Agent",{exact:true}).inputValue(),agent);
      assert.equal(await page.getByText("Arithmetic reproduced").count(),0);
      await click("Run audit");
      await page.getByText("Arithmetic reproduced").waitFor();
      await fit();
      await click("Review findings");
      await page.locator(".studio-inspector").getByRole("button",{name:"Retain",exact:true}).first().click();
      await page.getByText("Copy retained evidence").waitFor();
      await page.locator(".studio-inspector").getByRole("button",{name:"Review for submission",exact:true}).first().click();
      await page.getByText("Build a reproducible report").waitFor();
      assert.equal(await page.getByLabel("Reported value").inputValue(),"75.0");
      await home();
      await page.locator(".audit-library a[href*='resume=']").first().click();
      await page.locator(".paper-heading").waitFor();
      await page.getByText("Copy retained evidence").waitFor();
      await home();
      await page.getByText("Open Figure 1G source data",{exact:false}).first().click();
      await page.locator(".paper-heading").getByText(/Figure 1G source data/).waitFor();
      await fit();
      await home();
      await page.route("**/api/audit", r => r.fulfill({json:{paper:{title:"Example study",doi:"10.1055/a-2870-7457",fullTextExcerpt:"3 of 8 (75.0%)",updates:[]},existingFindings:[]}}));
      await page.getByLabel("DOI, PubMed ID or arXiv ID").fill("10.1055/a-2870-7457");
      await click("Load paper");
      await page.locator(".paper-heading").getByText("Example study").waitFor();
      await fit();
      await page.close();
      console.log(width,agent,"home to evidence review passed");
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
