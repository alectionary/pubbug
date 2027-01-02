const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const checkValidatorReady = require("./validator-ready.cjs");
const base = process.env.PUBBUG_API_URL || "https://pubbug.org";

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    await checkValidatorReady(browser, base);
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      page.setDefaultTimeout(10000);
      const visit = async path => {
        const res = await page.goto(base + path, { waitUntil: "domcontentloaded" });
        assert.equal(res.status(), 200, path);
        await page.locator("main").waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path);
      };
      const local = base.startsWith("http://127.0.0.1:");
      const stages = [];
      if (local) {
        await page.addInitScript(() => {
          if (location.search === "?via=bunsen") Object.defineProperty(navigator, "webdriver", { get: () => false });
        });
        await page.route("**/api/participation", async route => {
          stages.push(route.request().postDataJSON().stage);
          await route.fulfill({ status: 204 });
        });
      }
      await visit("/cases/patel-2011-rocket-af-bleeding?via=bunsen#review");
      const comparison = page.locator("#review .rocket table");
      assert.deepEqual(await comparison.locator("tbody td").allTextContents(), ["0.80%", "1.20%", "0.8%", "1.2%", "0.5", "0.7"]);
      assert.ok(await comparison.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight && el.getBoundingClientRect().top >= 0));
      assert.match(await page.locator(".case-body").innerText(), /7,111/);
      assert.equal(await page.locator(".case-shell details:visible").count(), 0);
      const section = async (id, target) => {
        await page.locator('.case-primary-actions a[href="#' + id + '"]').click();
        await page.locator(target).waitFor();
        assert.equal(await page.locator(".case-pane:visible").count(), 1);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      };
      const sourceLinks = page.locator(".rocket a");
      const targets = await sourceLinks.evaluateAll(links => links.map(link => link.href));
      assert.match(targets[0], /heart\.org.*#page=47$/);
      assert.match(targets[1], /ROCKET-AF.pdf#page=8$/);
      if (local) {
        await section("review", ".case-story");
        assert.ok(!stages.includes("evidence_open"));
        await sourceLinks.last().evaluate(a => a.addEventListener("click", event => event.preventDefault(), { once:true }));
        await Promise.all([page.waitForResponse(r => r.url().endsWith("/api/participation") && r.request().postDataJSON().stage === "evidence_open"), sourceLinks.last().click()]);
        assert.ok(stages.includes("evidence_open"));
        await page.unroute("**/api/participation");
      }
      await section("verify", "#verify");
      assert.deepEqual(await page.locator("#verify > .source-links a").evaluateAll(links => links.map(link => link.href)), targets);
      await page.getByText("Still unclear", {exact:true}).click();
      await section("case-evidence", ".case-citation");
      assert.deepEqual(await page.locator(".source-list a").evaluateAll(links => links.map(link => link.href)), targets);
      assert.ok(await page.locator(".source-list a").last().evaluate(a => a.getBoundingClientRect().bottom < innerHeight));
      await section("discussion", "#discussion");
      await section("review", ".case-body");
      await page.goBack();
      await page.locator("#discussion").waitFor();
      await section("verify", "#verify");
      assert.equal(await page.getByText("Still unclear", {exact:true}).getAttribute("aria-pressed"), "true");
      await visit("/validate");
      const paperId = page.locator("#paper-id");
      const prior = page.getByRole("region", { name: "Existing PubBug cases" });
      await page.getByRole("button", { name: "One more comfortable patient" }).click();
      const result = page.locator(".audit-library output");
      await result.getByText("100.0%", { exact: true }).waitFor();
      assert.equal(await result.innerText(), "52 of 52 = 100.0%");
      await page.getByRole("button", { name: "Try a published example" }).click();
      await prior.getByText("Read the evidence").waitFor();
      const evidence = await prior.getByText("Read the evidence").getAttribute("href");
      assert.match(evidence, /^\/cases\//);
      assert.equal(await prior.locator('a[href$="#verify"]').count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await paperId.fill("10.0000/unlisted");
      await prior.waitFor({ state: "detached" });
      await paperId.fill("https://doi.org/10.1038/S41586-020-03045-2");
      await prior.getByText("Author response", { exact: true }).waitFor();
      await prior.getByText("Read the evidence").click();
      await page.locator(".case-story").waitFor();
      await page.getByRole("link", {name:"Write a review",exact:true}).click();
      await page.locator("#verify").waitFor();
      await page.locator('.case-primary-actions a[href="#review"]').click();
      await page.getByRole("button", { name: "Watch paper", exact: true }).first().click();
      await page.getByRole("navigation", { name: "Primary" }).locator("summary").click();
      const explore = page.getByRole("button", { name: "Explore research", exact: true });
      if (await explore.isVisible() && await explore.getAttribute("aria-expanded") === "false") await explore.click();
      await page.getByRole("link", { name: "My papers", exact: true }).first().click();
      await page.getByRole("heading", { name: "Watched papers" }).waitFor();
      await page.getByRole("button", { name: "Unwatch", exact: true }).click();
      await page.getByRole("heading", { name: "Watched papers" }).waitFor({ state: "detached" });
      await visit("/validate");
      await page.getByRole("button", { name: "Paste text", exact: true }).click();
      await page.getByLabel("Paste a result or table").fill("A total of 3 of 8 (75.0%) participants.");
      await page.getByRole("button", { name: "Check text", exact: true }).click();
      await page.getByRole("button", { name: "Start a report" }).click();
      await page.getByText(/Your calculation is filled in/).waitFor();
      assert.equal(await page.getByLabel("Reported value").inputValue(), "75.0");
      assert.ok(!page.url().includes("75.0"));
      await visit("/patterns?tab=fields");
      const totalColumn = page.locator(".matrix-table thead").getByText("Total", { exact: true });
      assert.equal(await totalColumn.evaluate(cell => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        return range.getClientRects().length;
      }), 1, "The Total label must fit on one line");
      await visit("/");
      await page.locator('button[aria-controls="finding-filters"]').click();
      const lines = await page.locator("#finding-filters label").evaluateAll(labels => labels.map(label => {
        const range = document.createRange();
        range.selectNodeContents(label.firstChild);
        return range.getClientRects().length;
      }));
      assert.deepEqual(lines, [1, 1], "Short filter labels must fit on one line");
      const nav = page.getByRole("navigation", { name: "Primary" });
      await nav.locator("summary").click();
      await nav.getByRole("link", { name: "All tools", exact: true }).click();
      const calculators = page.getByRole("region", { name: "Statistical calculators" });
      const workbench = page.getByRole("region", { name: "Files and manuscripts" });
      const checks = page.getByRole("region", { name: "Check a specific result" });
      await checks.locator('a[href="/tools/duplicate-spectrum-checker"]').waitFor();
      assert.ok(await workbench.locator(".privacy-badge").count() >= 6);
      assert.equal(await calculators.locator("a").count(), 8);
      for (const directory of [calculators, workbench, checks]) {
        const crushed = await directory.locator("a").evaluateAll(links => links.filter(link => {
          const label = link.querySelector("h3, strong");
          const summary = link.querySelector("p") ?? label?.nextElementSibling;
          return !label || !summary || [label, summary].some(el => el.getBoundingClientRect().width < link.clientWidth / 2);
        }).map(link => link.pathname));
        assert.deepEqual(crushed, [], "Tool names and summaries must use the available line width at " + width);
      }
      const filter = page.getByRole("searchbox", { name: "Filter tools" });
      await filter.fill("GRIM");
      await calculators.getByRole("link", { name: "GRIM test" }).waitFor();
      await workbench.waitFor({ state: "detached" });
      await filter.fill("xlsx");
      await calculators.waitFor({ state: "detached" });
      await workbench.getByRole("link", { name: "Check submission files" }).waitFor();
      await filter.fill("absent tool xyz");
      await page.getByText("No tools match these filters.").waitFor();
      await page.getByRole("button", { name: "Show all tools" }).click();
      await calculators.getByRole("link", { name: "Percentages", exact: true }).click();
      await page.getByLabel("Group size").waitFor();

      await visit("/checks");
      await page.getByRole("button", { name: "Data", exact: true }).click();
      await page.getByLabel("Search checks").fill("52161-4");
      await page.waitForURL(/q=52161-4.*group=Data/);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.querySelector('[aria-label="Search checks"]')?.value === "52161-4" && document.querySelectorAll(".check-row").length === 1);
      assert.equal(await page.locator(".check-row").count(), 1);
      await page.getByText("Clear filters", { exact: true }).click();
      await page.waitForURL(base + "/checks");
      assert.ok(await page.locator(".check-row").count() > 1);

      await visit("/audit");
      await page.getByText("Try example text").click();
      const leads = page.getByText("2 leads to review");
      await leads.waitFor();
      await page.getByLabel("Paper identifier or text").fill("A different paper");
      await leads.waitFor({ state: "detached" });

      await visit("/screen");
      let requests = 0;
      const doi = "10.1038/s41467-024-52161-4";
      const link = "/checks/liu-2024-bivo4-esr-lsv-scaling";
      await page.route("**/api/lookup", route => {
        requests++;
        return route.fulfill({ json: {
          count: 1, flaggedCount: 1, retractedCount: 0,
          results: [{ doi, query: doi, title: "Test", findingsCount: 1, commentsCount: requests-1, authorResponsesCount:0, retracted:false,
            retractionChecked: false, communityChecked: true, openCheckCount: 1,
            findings: [{ id: "CHK-001", title: "Question", url: "https://pubbug.org" + link }] }],
        } });
      });
      const list = page.locator("main textarea");
      const screen = page.getByRole("button", { name: "Screen papers" });
      await list.fill(Array.from({ length: 101 }, (_, i) => String(12345000 + i)).join("\n"));
      await screen.click();
      await page.getByText(/Nothing was sent/).waitFor();
      assert.equal(requests, 0);
      await list.fill(doi);
      await screen.click();
      await page.locator('.screen-row a[href="' + link + '"]').waitFor();
      await page.getByText("Retraction status unknown", { exact: true }).waitFor();
      await page.getByRole("button",{name:"Save reference list"}).click();
      await page.getByRole("button",{name:"Recheck saved list"}).waitFor();
      await visit("/screen");
      assert.equal(requests,1);
      await page.getByRole("button",{name:"Recheck saved list"}).click();
      await page.getByText(/Discussion changed/).waitFor();
      assert.equal(requests,2);
      assert.ok(await page.getByRole("button",{name:"Use these results for future comparisons"}).isDisabled());
      await page.getByRole("button",{name:"Forget saved list"}).click();
      await page.getByRole("button",{name:"Save reference list"}).waitFor();
      assert.equal(await page.evaluate(()=>localStorage.getItem("pubbug.references.v1")),null);
      await list.fill("");
      assert.equal(await page.locator(".screen-row").count(), 0);
      await page.close();
      console.log("Navigation, filters, audit and screening passed", width);
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
