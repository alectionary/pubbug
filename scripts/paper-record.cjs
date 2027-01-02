const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { instantHome } = require("./instant-home.cjs");
const base = process.env.PUBBUG_API_URL || "https://pubbug.org";

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    const firstPaint = await browser.newPage({javaScriptEnabled:false, viewport:{width:390,height:844}});
    for (const route of ["/ci", "/"]) {
      await firstPaint.goto(base + route, {waitUntil:"load"});
      const frame = await firstPaint.locator(route === "/" ? "[data-home=true]" : ".pb-revision").boundingBox();
      assert.ok(frame && frame.x >= 0 && frame.x + frame.width <= 390, route + " manuscript outside phone before hydration " + JSON.stringify(frame));
      assert.equal(await firstPaint.evaluate(() => document.documentElement.scrollWidth), 390, route + " page overflow before hydration");
    }
    await firstPaint.close();
    await Promise.all([390, 1280].map(async (width) => {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      const page = await context.newPage();
      try {
      page.setDefaultTimeout(45000);
      const fit = async () => {
        await page.evaluate(async () => { await document.fonts.ready; });
        const layout = await page.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          viewport: innerWidth,
          overflow: Array.from(document.querySelectorAll("body *"))
            .filter(el => el.getBoundingClientRect().right > innerWidth + 1)
            .slice(0, 8).map(el => [el.tagName, el.className, el.getBoundingClientRect().right])
        }));
        assert.ok(layout.width <= layout.viewport + 1, page.url() + " " + JSON.stringify(layout));
      };
      const search = page.getByRole("searchbox", { name: "Find a paper" });
      const local = base.startsWith("http://127.0.0.1:");
      const stages = [];
      async function expectStages(expected) {
        if (!local) return;
        await Promise.all(expected.filter(stage=>!stages.includes(stage)).map(stage=>
          page.waitForResponse(response=>response.url().endsWith("/api/participation") &&
            response.request().postDataJSON().stage===stage && response.status()===204)
        ));
        for (const stage of expected)
          assert.equal(stages.filter(s=>s===stage).length,1,stage+" in "+stages);
      }
      if (local) {
        await page.addInitScript(() => Object.defineProperty(navigator,"webdriver",{get:()=>false}));
        page.on("response",response => {
          if (response.url().endsWith("/api/participation") && response.status() === 204) {
            const event = response.request().postDataJSON();
            assert.deepEqual(Object.keys(event).toSorted(), ["source","stage"]);
            stages.push(event.stage);
          }
        });
      }
      await page.goto(base, { waitUntil: "networkidle" });
      await fit();
      assert.equal(await page.locator('a[href^="/try"],[aria-label="Try a paper check"],[aria-label="Choose a count"]').count(),0);
      assert.ok(await search.isVisible());
      await page.getByRole("heading",{name:/Verify any paper’s math, published or in draft/}).waitFor();
      if (local) {
        await instantHome(page,width);
        const doi = "10.1234/isolated-test-unlisted";
        let scans = 0;
        await page.route("**/api/audit",async route=>{
          assert.equal(route.request().postDataJSON().input,doi);
          scans++;
          const response = await route.fetch({data:{input:"The printed result was F(1, 58) = 11.36, p < 0.001. The test compares self-regulation scores."}});
          const data = await response.json();
          assert.match(data.statChecks[0].consequence,/Both values are below/);
          data.paper.source="doi";
          data.paper.doi=doi;
          data.coverage.scope="full_text";
          await route.fulfill({json:data});
        });
        await search.fill(doi);
        await search.press("Enter");
        await page.waitForURL(/\/paper\//,{waitUntil:"domcontentloaded"});
        await page.locator("#compose-comment").waitFor();
        assert.equal(scans,0);
        await expectStages(["paper_open"]);
        await page.goto(base,{waitUntil:"networkidle"});
        await search.fill(doi);
        await page.getByRole("button",{name:"Run checks",exact:true}).click();
        await page.getByText(/Both values are below 0.05/).first().waitFor();
        await page.getByRole("button",{name:"This check changed my decision"}).click();
        await page.getByText(/We recorded your answer/).waitFor();
        await expectStages(["paper_completed","paper_new","decision_changed"]);
        await fit();
        await page.reload({waitUntil:"networkidle"});
        assert.equal(scans,1);
        await page.unroute("**/api/audit");
        await page.goto(base,{waitUntil:"networkidle"});
      }
      await page.getByRole("button",{name:"Check a results section"}).click();
      const draftCheck = page.getByRole("region", {name:"Check a results section"});
      const sentence = draftCheck.getByRole("textbox", {name:"Paste a paragraph"});
      const feedback = draftCheck.locator("[data-home-checker]");
      const requests = [];
      page.on("request", r => requests.push(r.url() + (r.postData() || "")));
      const paragraph = await sentence.inputValue();
      assert.match(await feedback.innerText(), /1 discrepancy/);
      await feedback.getByRole("button",{name:/Select result 1/}).click();
      assert.equal(await sentence.evaluate(el => el.value.slice(el.selectionStart,el.selectionEnd)), "F(1, 58) = 11.36, p < 0.001");
      assert.equal(await feedback.locator("mark").count(),1);
      assert.equal(await feedback.getByRole("link",{name:/PubBug analysis/}).getAttribute("href"),"/cases/PB-002");
      await sentence.fill("3 of 8 (75.0%) responded.");
      assert.equal(await feedback.getByRole("link",{name:/PubBug analysis/}).count(),0);
      await draftCheck.getByRole("button",{name:"Use 37.5%"}).click();
      assert.equal(await sentence.inputValue(), "3 of 8 (37.5%) responded.");
      assert.match(await feedback.innerText(), /1 check passed/);
      await draftCheck.getByRole("button",{name:"Undo change"}).click();
      assert.equal(await sentence.inputValue(), "3 of 8 (75.0%) responded.");
      await sentence.fill("6 of 8 (75.0%) responded.");
      assert.match(await feedback.innerText(), /1 check passed/);
      await sentence.fill("1 of 0 (10%)");
      assert.match(await feedback.innerText(), /greater than zero/);
      await sentence.fill("3 of 8 (37.5%) and 1 of 0 (10%)");
      assert.equal(await feedback.locator('[data-outcome="passed"]').count(), 0);
      assert.match(await feedback.innerText(), /1 unchecked/);
      await sentence.fill("No calculation");
      assert.match(await feedback.innerText(), /No supported results/);
      await sentence.fill("24 + 18 = 40");
      await draftCheck.getByRole("button",{name:"Use 42",exact:true}).click();
      assert.equal(await sentence.inputValue(), "24 + 18 = 42");
      await sentence.fill("t(28) = 1.20, p = .004");
      await feedback.getByRole("button",{name:/Select result 1/}).click();
      assert.match(await feedback.innerText(), /Two-sided p/);
      assert.equal(await feedback.getByRole("button",{name:/^Use /}).count(),0);
      await sentence.fill("OR = 1.8 (95% CI 1.1–1.5)");
      assert.match(await feedback.innerText(), /Outside CI/);
      await sentence.fill("PRIVATE-RESULT 3 of 8 (37.5%)\n45 / 12 = 3.25\nz = 1.96, p = .050");
      await draftCheck.getByRole("button",{name:"Use 3.75",exact:true}).click();
      assert.equal(await sentence.inputValue(), "PRIVATE-RESULT 3 of 8 (37.5%)\n45 / 12 = 3.75\nz = 1.96, p = .050");
      assert.match(await feedback.innerText(), /All 3 checks passed/);
      assert.equal(await feedback.locator('[data-outcome="passed"] [data-flag="false"] svg').count(), 3);
      await fit();
      await sentence.fill("PRIVATE-RESULT 7/20 (15%) responded.");
      await draftCheck.getByRole("button",{name:"Use 35.0%"}).click();
      assert.equal(await sentence.inputValue(), "PRIVATE-RESULT 7/20 (35.0%) responded.");
      assert.equal(await draftCheck.getByRole("link", {name:/Check a full draft/}).getAttribute("href"), "/author-review");
      assert.equal(await draftCheck.getByRole("link", {name:"Private notebook"}).getAttribute("href"), "/notebook");
      assert.ok(!requests.some(r => r.includes("PRIVATE-RESULT")));
      await draftCheck.getByRole("button",{name:"Clear",exact:true}).click();
      assert.equal(await sentence.inputValue(), "");
      await draftCheck.getByRole("button",{name:"Reset",exact:true}).click();
      assert.equal(await sentence.inputValue(), paragraph);
      await fit();
      await page.getByText("This week’s investigation",{exact:true}).waitFor();
      if (local) {
        let calls = 0;
        await page.route("https://api.crossref.org/**",route=>{
          calls++;
          return route.fulfill({headers:{"access-control-allow-origin":"*"},json:{message:{items:[{DOI:"10.1234/fixture",title:["Example result"]}]}}});
        });
        await search.fill("Xia immunogenecity 2021");
        const topHit = page.locator("#papers article a[data-paper-hit]").first();
        await topHit.locator("mark").filter({hasText:"immunogenicity"}).waitFor();
        assert.match(decodeURIComponent(await topHit.getAttribute("href")), /30831-8/i);
        await search.press("ArrowDown");
        assert.ok(await topHit.evaluate(el => el === document.activeElement));
        await topHit.press("Escape");
        assert.ok(await search.evaluate(el => el === document.activeElement));
        await fit();
        await search.fill("Fabian Theis scanpy");
        await topHit.filter({hasText:"Fabian J Theis"}).waitFor();
        await search.fill("corrections plastic");
        await page.getByRole("region",{name:"Matching evidence"}).getByRole("link",{name:/Open evidence/}).first().waitFor();
        await fit();
        await search.fill("that study about black plastic kitchen utensils");
        await page.getByRole("region",{name:"Related studies"}).getByRole("link",{name:/From e-waste/i}).waitFor();
        await fit();
        await search.fill("A title outside the local directory");
        await draftCheck.waitFor({state:"hidden"});
        const lookup = page.getByRole("button",{name:"Search Crossref by title"});
        await lookup.waitFor();
        assert.equal(calls,0);
        await lookup.click();
        await page.getByRole("link",{name:"Example result"}).waitFor();
        assert.equal(calls,1);
        await search.fill("");
      }
      await page.locator('a[href="/cases/PB-021#revision"]').click();
      await page.locator("#revision p").filter({hasText:/We withdraw/}).waitFor();
      await fit();
      await page.goto(base,{waitUntil:"networkidle"});
      await page.getByRole("button",{name:"Check a results section"}).click();
      assert.ok(await page.locator('main a[href="/notebook"]').first().isVisible());
      await page.locator('main a[href="/ci"]').click();
      await page.getByRole("heading", {name: "Check every manuscript revision"}).waitFor();
      await fit();
      const scene = page.locator(".pb-revision");
      await scene.scrollIntoViewIfNeeded();
      await scene.locator('.pb-check[data-phase="match"]').waitFor({timeout:20000});
      assert.equal(await scene.locator(".pb-rate").innerText(), "37.5");
      await page.getByRole("button",{name:"Replay",exact:true}).click();
      await scene.locator('.pb-check[data-phase="first"]').waitFor();
      await page.emulateMedia({reducedMotion:"reduce"});
      await scene.locator('.pb-check[data-phase="flag"]').waitFor();
      assert.equal(await scene.locator(".pb-rate").innerText(), "75.0");
      await page.emulateMedia({reducedMotion:"no-preference"});
      await page.getByRole("link",{name:"Set up GitHub Actions"}).click();
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.getByRole("button", {name: "Copy workflow"}).click();
      await page.getByText("Copied", {exact:true}).waitFor();
      const workflow = await page.evaluate(() => navigator.clipboard.readText());
      const download = page.waitForEvent("download");
      await page.getByRole("link", {name:"Download pubbug.yml"}).click();
      assert.equal(require("node:fs").readFileSync(await (await download).path(),"utf8"), workflow);
      await page.getByText("View workflow", {exact:true}).click();
      await fit();
      assert.match(workflow, /github.event.pull_request.base.sha/);
      assert.match(workflow, /node ..\/checker\/bin\/revision.mjs/);
      await page.goto(base,{waitUntil:"networkidle"});
      await page.getByRole("link",{name:"More tools",exact:true}).click();
      await page.waitForURL("**/tools");
      for (const href of ["/validate","/screen","/studio"]) {
        await page.locator('main a[href="'+href+'"]').first().waitFor();
      }
      await page.goto(base,{waitUntil:"networkidle"});
      const stories = page.getByRole("region",{name:"Findings"}).locator("article");
      const feature = stories.first();
      assert.equal(await feature.locator(".math-check, button:not([aria-pressed]):not([aria-expanded])").count(),0);
      assert.ok(await feature.getByRole("button",{name:"Follow this case"}).isVisible());
      assert.equal(await feature.getByText("Read the finding",{exact:true}).getAttribute("href"),await feature.locator("h3 a").getAttribute("href"));
      if (local) {
        await page.getByText("How we count",{exact:true}).click();
        await page.getByText("Download the scan totals by run").waitFor();
        await fit();
        await page.getByText("How we count",{exact:true}).click();
        await page.getByRole("button",{name:"Filter",exact:true}).click();
        const filmFilter = page.getByLabel("Filter findings",{exact:true});
        await filmFilter.selectOption("Watch comparisons");
        const film=stories.filter({has:page.locator('h3 a[href$="ozturk-2020-covid-xray-dimensions"]')});
        while (!await film.count() && await page.getByRole("button",{name:"More findings"}).count()) {
          await page.getByRole("button",{name:"More findings"}).click();
        }
        await film.getByText("Watch the comparison",{exact:true}).click();
        assert.match(await film.getByRole("link",{name:/Open the video/}).getAttribute("href"),/ozturk-2020-covid-xray-dimensions#film$/);
        await film.locator("video[controls] track[kind=captions]").waitFor({state:"attached"});
        await fit();
        await film.getByRole("button",{name:"Close video"}).click();
        await film.locator("video").waitFor({state:"detached"});
        const filter = page.getByLabel("Filter findings",{exact:true});
        await filter.selectOption("Run calculations");
        await feature.getByText("Run the calculation",{exact:true}).click();
        await feature.locator(".math-check code").waitFor();
        await fit();
        await page.getByRole("button",{name:"Filter",exact:true}).click();
        await page.getByRole("button",{name:"Clear filters",exact:true}).click();
        assert.equal(await stories.count(),6);
        await page.getByRole("button",{name:"Filter",exact:true}).click();
        const homeTypes = page.getByRole("group",{name:"Filter by finding type"});
        await homeTypes.getByRole("button",{name:/RNG & synthetic/}).click();
        assert.ok((await stories.count()) >= 1);
        await page.getByRole("link",{name:"Browse all in directory"}).waitFor();
        await fit();
        await homeTypes.getByRole("button",{name:/Images & blots/}).click();
        assert.ok((await stories.count()) >= 1);
        await fit();
        await page.getByRole("button",{name:"Clear filters",exact:true}).click();
        assert.equal(await stories.count(),6);
        await page.locator("body").click({position:{x:1,y:1}});
        await page.keyboard.press("/");
        assert.ok(await search.evaluate(el=>document.activeElement===el));
        await search.fill("black plastic");
        await page.locator('#papers a[href="/cases/PB-001"]').waitFor();
        await fit();
        await search.fill("");
      }
      const corrected = stories.filter({has:page.locator('h3 a[href="/cases/PB-001"]')});
      const more = page.getByRole("button",{name:"More findings",exact:true});
      while (!await corrected.count() && await more.count()) await more.click();
      assert.match(await corrected.innerText(), /black plastic/);
      assert.equal(await corrected.locator(".math-check, button:not([aria-pressed]):not([aria-expanded])").count(),0);
      await corrected.locator("h3 a").click();
      await page.waitForURL(/PB-001$/,{waitUntil:"domcontentloaded"});
      await page.getByRole("button",{name:"Copy finding with evidence"}).waitFor();
      if (local) {
        const stage = page.getByRole("figure",{name:"Calculation walkthrough"});
        await stage.scrollIntoViewIfNeeded();
        await stage.locator('[data-step="3"]').waitFor({timeout:18000});
        assert.match(await stage.innerText(), /420,000/);
        await fit();
        await stage.getByRole("button",{name:"Replay calculation"}).click();
        await stage.locator('[data-step="0"]').waitFor();
      }
      await page.locator(".case-body").getByText(/actual exposure/).scrollIntoViewIfNeeded();
      if (local) {
        await page.getByRole("button",{name:"I need more context"}).click();
        await page.getByText("Thanks for the feedback.").waitFor();
      }
      await page.getByRole("link",{name:"Write a review",exact:true}).click();
      await page.waitForURL(/PB-001#verify/);
      const fillStage = async (label, value, stage) => {
        const response = local && page.waitForResponse(r =>
          r.url().endsWith("/api/participation") && r.request().postDataJSON().stage === stage
        );
        await page.getByLabel(label).fill(value);
        if (response) assert.equal((await response).status(), 204, stage);
      };
      await fillStage("Independent calculation", "7000 times 60 = 420000", "writing");
      await fillStage("Source and assumptions", "Reference dose for a 60 kg adult.", "ready");
      await fit();
      await expectStages(["feed","opened","finding","story_end","unclear","review_open","writing","ready"]);
      await page.goto(base,{waitUntil:"networkidle"});
      await page.getByRole("button", {name:"All papers",exact:true}).click();
      await page.getByRole("button", {name:"Several cases"}).click();
      const lookups = [];
      page.on("request",request=>{
        if (new URL(request.url()).pathname === "/api/scans") lookups.push(request.url());
      });
      await search.fill("https://doi.org/10.1016/S1473-3099(20)30831-8");
      await page.locator("#papers a[data-paper-hit] [data-case-count]").filter({hasText:/^2 cases$/}).waitFor();
      await page.getByRole("button", { name: "Open paper", exact: true }).waitFor();
      await search.press("Enter");
      await page.waitForURL(/\/paper\//,{waitUntil:"domcontentloaded"});
      assert.deepEqual(lookups.filter(url=>url.includes("30831-8")),[]);
      await page.locator("#cases").waitFor();
      await page.getByRole("link",{name:"Authors and paper IDs",exact:true}).click();
      await page.locator("#authors:target").waitFor();
      await page.locator(".id-strip code").filter({hasText:"30831-8"}).waitFor();
      await fit();
      await page.locator("#cases article").first().waitFor();
      assert.equal(await page.locator("#cases > article").count(), 2);
      await fit();
      await page.waitForLoadState("networkidle");
      await expectStages(["paper_open"]);
      await page.locator('#cases h3 a[href="/cases/PB-007"]').click();
      await page.locator(".case-back").click();
      await page.locator("#cases article:target").waitFor();
      await page.getByRole("link", {name:"Check this paper",exact:true}).click();
      await page.locator("#paper-id").waitFor();
      await page.waitForLoadState("networkidle");
      assert.match(await page.locator("#paper-id").inputValue(), /30831-8$/);
      await fit();
      await page.locator(".breadcrumb-bar a").first().click();
      await page.getByRole("link",{name:"All papers",exact:true}).click();
      await search.waitFor();
      await page.waitForLoadState("networkidle");
      await page.getByRole("group",{name:"Filter papers"}).waitFor();
      await page.getByRole("button",{name:"Disputed",exact:true}).click();
      await page.getByRole("button",{name:"Disputed",exact:true,pressed:true}).waitFor();
      await search.fill("PB-001");
      await page.waitForURL(url => url.searchParams.get("q") === "PB-001");
      await page.getByRole("button",{name:"search all papers",exact:true}).click();
      await page.locator('#papers a[href="/cases/PB-001"]').waitFor();
      assert.equal(await search.inputValue(),"PB-001");
      await search.fill("PB-003");
      await page.locator("#papers a[data-paper-hit] [data-case-count]").filter({hasText:/^1 case$/}).waitFor();
      await page.getByRole("button", { name: "Open paper", exact: true }).waitFor();
      await search.press("Enter");
      await page.locator('#cases h3 a[href="/cases/PB-003"]').waitFor();
      await fit();
      await page.goto(base + "/?q=10.0000%2Fpubbug-unlisted", {waitUntil:"networkidle"});
      await page.getByRole("button",{name:"Open paper"}).click();
      const empty = page.locator("#cases");
      await empty.getByText(/We haven’t published a finding|No saved cases/).waitFor();
      assert.equal(await empty.locator("article").count(), 0);
      assert.equal(await empty.getByRole("link", { name: "Check a result" }).getAttribute("href"), "/validate?q=10.0000%2Fpubbug-unlisted");
      await fit();
      assert.equal(await empty.getByRole("link",{name:"Investigate with AI"}).getAttribute("href"),"/studio?q=10.0000%2Fpubbug-unlisted");
      console.log(width, "paper search, two cases, evidence return, check, single case and unlisted paper passed");
      await page.goto(base+"/passed?q=22232535");
      const summary = page.locator("main [data-passed]");
      await page.getByRole("link", {name:"Passed a check 1 paper",exact:true}).waitFor();
      await summary.getByText("Percentage", {exact:true}).first().waitFor();
      await summary.locator("summary").focus();
      await page.keyboard.press("Enter");
      assert.equal(await summary.locator("li:visible").count(), Number(await summary.getAttribute("data-passed")));
      await page.getByText("Outstanding checks", {exact:true}).waitFor();
      await fit();
      await page.getByRole("searchbox", {name:"Search checked papers"}).fill("");
      await page.getByLabel("Outstanding check", {exact:true}).selectOption("notice");
      await page.getByRole("button", {name:"Search", exact:true}).click();
      await page.waitForURL(/task=notice/);
      await page.locator("main article").first().getByText(/publisher’s correction/).waitFor();
      await page.goto(base+"/passed?show=screens");
      assert.equal(await summary.count(), 0);
      await page.getByText("No flags in the recorded screens").first().waitFor();
      await fit();
      await page.getByRole("searchbox", {name:"Search checked papers"}).fill("22232535");
      await page.getByRole("button", {name:"Search", exact:true}).click();
      await page.getByRole("link", {name:"View 1 paper with passed checks"}).click();
      await summary.waitFor();
      assert.equal(new URL(page.url()).searchParams.get("q"), "22232535");
      await page.goto(base + "/scans", {waitUntil:"domcontentloaded"});
      await page.getByRole("heading", {name: "Scanned papers", exact: true}).waitFor();
      await fit();
      await page.getByRole("link", {name:"Flagged", exact:true}).click();
      await page.getByRole("link", {name:"See the evidence"}).first().waitFor();
      await fit();
      await page.waitForLoadState("networkidle");
      const priorityFilter = page.getByRole("combobox", {name:"Priority", exact:true});
      await priorityFilter.selectOption("first");
      await page.locator("article").filter({hasText:"Check first"}).first().waitFor();
      await page.waitForURL(/priority=first/);
      await page.reload({waitUntil:"networkidle"});
      assert.equal(await priorityFilter.inputValue(), "first");
      await fit();
      await priorityFilter.selectOption("");
      const findingFilter = page.getByRole("combobox", {name:"Finding", exact:true});
      await findingFilter.selectOption({label:"Images"});
      await page.getByRole("searchbox", {name:"Search flagged papers"}).fill("10.31557/apjcp.2025.26.9.3229");
      await page.locator("article").filter({hasText:"Open for review"}).getByRole("link", {name:"See the evidence"}).first().waitFor();
      await findingFilter.selectOption({label:"All findings"});
      await page.getByRole("searchbox", {name:"Search flagged papers"}).fill("seed 42");
      await page.getByRole("link", {name:"See the evidence"}).first().waitFor();
      await page.locator('nav[aria-label="Scan results"] a[href*="seed"]').first().click();
      await page.waitForURL(/scans\?q=seed(%20|\+)42/);
      const scanSearch = page.getByRole("searchbox", {name: "Search scanned papers"});
      await scanSearch.fill("10.1136/bmj.d7894");
      await page.locator('a[href*="/paper/10.1136%2Fbmj.d7894#scans"]').first().waitFor();
      const scanRow = page.locator("article").filter({hasText:"10.1136/bmj.d7894"}).first();
      await scanRow.getByRole("link", {name:"See what we checked"}).waitFor();
      assert.doesNotMatch(await scanRow.innerText(), /CI badge|matrix|-v\d+\.|→/i);
      const scanApi = await page.evaluate(async () => (await fetch("/api/scans?id=10.1136/bmj.d7894")).json());
      assert.equal(scanApi.found, true);
      assert.ok(scanApi.paper.passedSuitesCount >= 1);
      if (local) {
        await scanSearch.fill("10.1234/absent-from-scans");
        await scanSearch.press("Enter");
        await page.locator('[aria-live="polite"]').filter({hasText:"0 papers matching"}).first().waitFor();
        assert.equal(new URL(page.url()).pathname, "/scans");
        await scanSearch.fill("prostate biopys");
        await page.getByText("Close matches for", {exact:false}).first().waitFor();
        assert.ok(await page.locator("article").filter({hasText:/biopsy/i}).count());
        await fit();
      }
      const badgeSvg = await page.evaluate(async () => (await fetch("/api/badge?doi=10.1136/bmj.d7894")).text());
      assert.match(badgeSvg, /#15803d/);
      assert.match(badgeSvg, /scan(?:s)? passed/);
      await page.goto(base + "/paper/10.1136/bmj.d7894#scans", {waitUntil:"domcontentloaded"});
      await page.locator("#scans").waitFor();
      await fit();
      await page.goto(base + "/observations?type=rng", {waitUntil:"networkidle"});
      await page.getByRole("searchbox",{name:"Search observations"}).waitFor();
      assert.equal(
        await page.getByRole("group",{name:"Filter observations by finding type"})
          .getByRole("button",{name:/RNG & synthetic/}).getAttribute("aria-pressed"),
        "true",
      );
      await page.getByRole("searchbox",{name:"Search observations"}).fill("seed 42");
      await page.locator("main article").first().waitFor();
      assert.ok((await page.locator("main article").count()) >= 1);
      await fit();
      if (local) {
        await page.goto(base + "/cases/lu-2023-ru-electrolyzer-durability-clone", {waitUntil:"domcontentloaded"});
        const plot = page.getByRole("figure", {name:"Figure 6e current density comparison"});
        await plot.getByText("1,772.70", {exact:true}).waitFor();
        await plot.getByText("899.25", {exact:true}).waitFor();
        await plot.getByText("Check the calculation for these readings").click();
        await plot.getByText(/Row 288 at 82.94486/).waitFor();
        for (const tick of ["1,860", "940", "88h"]) {
          const label = plot.getByText(tick, {exact:true});
          assert.ok(await label.evaluate(el => el.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight))), tick);
        }
        const slider = plot.getByRole("slider");
        await slider.press("ArrowRight");
        await plot.getByText(/Row 289 at 83.23286/).waitFor();
        await plot.getByRole("button", {name:"Inspect row 73"}).click();
        await plot.getByText("0.000007222", {exact:true}).waitFor();
        assert.equal(await plot.locator("polyline").first().evaluate(line => line.points.length), 345);
        await slider.press("End");
        await plot.getByText(/Row 347 at 99.93686/).waitFor();
        await fit();
        await plot.getByRole("button", {name:"Hours 80 to 88"}).click();
        await plot.getByText(/Row 288 at 82.94486/).waitFor();
        await page.getByText("Read the full correction").click();
        await page.locator("#revision").getByText(/original tolerance/).waitFor();
        await fit();
      }
      await page.goto(base+"/try?via=invite",{waitUntil:"domcontentloaded"});
      await page.waitForURL(/\/cases\/PB-003/);
      assert.equal(new URL(page.url()).pathname,"/cases/PB-003");
      assert.equal(await page.locator('[aria-label="Choose a count"]').count(),0);
      } finally {
        await context.close();
      }
    }));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
