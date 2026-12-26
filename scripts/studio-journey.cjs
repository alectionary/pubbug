const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = "http://127.0.0.1:3974";

async function checkMenu(page, width) {
  const menu = page.locator("nav .nav-more");
  const button = menu.locator(":scope > summary");
  await button.press("Enter");
  await menu.locator(".nav-menu-panel").waitFor();
  await page.evaluate(() => document.fonts.ready);
  const checkItems = async () => {
    const clashes = await menu.locator(".nav-menu-item:visible").evaluateAll(links => links.flatMap(link => {
      const label = link.querySelector(".nav-item-label").getBoundingClientRect();
      const hint = link.querySelector(".nav-item-hint").getBoundingClientRect();
      return hint.top <= label.bottom || hint.left !== label.left ? [link.textContent] : [];
    }));
    assert.deepEqual(clashes, [], "Menu descriptions need their own aligned line at " + width);
  };
  if (width > 760) {
    await checkItems();
    const shape = await menu.evaluate(el => {
      const groups = [...el.querySelectorAll(".nav-section")];
      const panel = el.querySelector(".nav-menu-panel");
      return {
        rows:new Set(groups.map(g => g.getBoundingClientRect().top)).size,
        scrolls:panel.scrollHeight > panel.clientHeight,
        fits:panel.getBoundingClientRect().left >= 0 && panel.getBoundingClientRect().right <= innerWidth && panel.scrollWidth <= panel.clientWidth,
      };
    });
    assert.ok(shape.fits,"Menu fits at "+width);
    assert.equal(shape.rows,width >= 960 ? 1 : 2);
    if (width >= 960) assert.equal(shape.scrolls,false,"All desktop groups and links fit at "+width);
    assert.deepEqual(await page.locator('nav[aria-label="Primary"] > a[aria-current=page]').allTextContents(), ["Following"]);
  } else {
    await menu.getByRole("link",{name:"Following",exact:true}).waitFor();
    for (const toggle of await menu.getByRole("button").all()) {
      if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
      await checkItems();
    }
  }
  assert.deepEqual(await page.locator('nav[aria-label="Your updates"] > a[aria-current=page]').allTextContents(), ["Findings & topics"]);
  await page.keyboard.press("Escape");
  assert.ok(await button.evaluate(el => !el.parentElement.open && document.activeElement === el));
}

async function followTopic(page) {
  const panel = page.getByRole("region",{name:"Followed research"});
  await panel.getByRole("heading",{name:"Follow a topic"}).waitFor();
  const topic = panel.locator("button[aria-pressed=false]").first();
  const label = (await topic.innerText()).trim();
  await topic.click();
  await panel.getByRole("heading",{name:"Updates"}).waitFor();
  await page.reload({waitUntil:"domcontentloaded"});
  await panel.getByLabel("Show subscriptions").waitFor();
  assert.ok((await panel.locator("option").allTextContents()).includes("Topic · " + label));
  await panel.getByRole("button",{name:"Choose topics"}).click();
  const picked = panel.getByRole("button",{name:label,exact:true});
  assert.equal(await picked.getAttribute("aria-pressed"),"true");
  await picked.click();
  await panel.getByLabel("Show subscriptions").waitFor({state:"detached"});
}

async function checkThemeChange(page) {
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const colors = await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const body = getComputedStyle(document.body);
      const titles = [...document.querySelectorAll(".studio-head h1, .paper-heading h2")];
      return {
        ink: body.color,
        canvas: body.backgroundColor,
        titles: titles.map(title => getComputedStyle(title).color),
        moving: titles.filter(title => {
          const style = getComputedStyle(title);
          return style.transitionProperty !== "none" && style.transitionDuration !== "0s";
        }).map(title => title.tagName),
      };
    });
    assert.deepEqual(colors.moving, [], "Reduced motion must not delay inherited title colors");
    assert.notEqual(colors.ink, colors.canvas);
    assert.deepEqual(colors.titles, [colors.ink, colors.ink], "Both Studio titles should switch with the page");
  }
}

async function sourceReview(page) {
  const privateText = "Local sample 2048";
  const requests = [];
  page.on("request",request => requests.push(decodeURIComponent(request.url()) + (request.postData() || "")));
  const click = name => page.getByRole("button",{name,exact:true}).first().click();
  const tab = name => page.getByRole("tab",{name}).click();
  const checkWidth = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),"Studio fits viewport");
  await page.setViewportSize({width:1304,height:840});
  await page.goto(base + "/studio",{waitUntil:"networkidle"});
  await click("Open commands");
  const field = page.getByRole("combobox",{name:"Search commands"});
  await field.fill("workbook");
  await field.press("Escape");
  assert.ok(await page.getByRole("button",{name:"Open commands"}).evaluate(el=>el === document.activeElement));
  await click("Try this example");
  await page.getByRole("heading",{name:"1 of 2 calculations needs a closer look"}).waitFor();
  await checkThemeChange(page);
  assert.equal(await page.getByLabel("Audit type").count(),0);
  assert.equal(await page.locator(".thread-source mark").innerText(),"3 of 8 (75.0%)");
  await click("Compatible 1");
  assert.equal(await page.locator(".thread-source mark").innerText(),"6 of 8 (75.0%)");
  await click("To check 1");
  await click("Locate");
  assert.equal(await page.locator("mark.studio-mark-active").innerText(),"3 of 8 (75.0%)");
  await page.getByRole("tab",{name:"Paper",exact:true}).press("Home");
  await click("Pin to Findings");
  await click("Retain");
  assert.equal(await page.getByRole("button",{name:"Review for submission"}).count(),0);
  await tab(/^Checks/);
  await click("Recalculate");
  await page.getByLabel("Count",{exact:true}).fill("4");
  assert.ok(await page.getByRole("button",{name:"Pin to Findings"}).isDisabled());
  await click("New audit");
  await click("Try this example");
  await page.getByRole("heading",{name:"1 of 2 calculations needs a closer look"}).waitFor();
  assert.equal(await page.locator(".thread-source mark").innerText(),"3 of 8 (75.0%)");
  await click("New audit");
  await click("Paste text / table");
  await page.getByLabel("Paper or table text").fill(privateText+"\nGroup\tCount\tTotal\tPercent\nA\t3\t8\t75.0\nB\t6\t8\t75.0\nC\t2\t8\t49.0\nWeighted results were 4 of 8 (90%).");
  await click("Open in Studio");
  await page.getByRole("heading",{name:"2 of 4 calculations need a closer look"}).waitFor();
  await click("Next calculation");
  assert.match(await page.locator(".thread-context tr[aria-current=true]").innerText(),/49\.0/);
  await click("Previous calculation");
  await click("Inconclusive 1");
  assert.equal(await page.getByRole("button",{name:"Pin to Findings"}).count(),0);
  await click("To check 2");
  await click("Ask about this passage");
  await page.getByLabel("Question for the agent").fill(privateText);
  await click("Copy local link");
  const localLink = await page.evaluate(()=>navigator.clipboard.readText());
  assert.match(localLink,/\/studio#resume=[\w-]+$/);
  assert.doesNotMatch(localLink,/focus|2048|75\.0/);
  await click("Pin to Findings");
  const template = page.getByLabel("Export template");
  await template.selectOption("author-query");
  assert.equal(await page.getByRole("button",{name:"Copy template"}).count(),0);
  await page.getByLabel("Auditor scratchpad").fill("Private reviewer note");
  await click("Retain");
  await click("Preview");
  const preview = await page.getByLabel("Export preview").inputValue();
  assert.match(preview,/37\.5%/);
  assert.doesNotMatch(preview,/Private reviewer note|49\.0|90%/);
  await click("Explained");
  assert.equal(await page.getByLabel("Export preview").count(),0);
  await tab(/^Checks/);
  for (const width of [1304,1024,390,320]) {
    await page.setViewportSize({width,height:840});
    await checkWidth();
    await page.getByRole("button",{name:"To check 2",exact:true}).waitFor();
  }
  assert.ok(!requests.some(request => request.includes(privateText) || request.includes("Private reviewer note") || request.includes("/api/audit")));
  await click("New audit");
  await page.getByRole("button",{name:/Feng et al/}).click();
  await page.getByRole("heading",{name:/same two offsets/}).waitFor();
  await page.getByRole("slider").press("End");
  await click("Locate row");
  assert.match(await page.locator("mark.studio-mark-active").innerText(),/^502\b/);
  await checkWidth();
}

async function lookupJourney(page) {
  const button = name => page.getByRole("button",{name,exact:true}).first();
  const id = page.getByLabel("DOI, PMID or arXiv ID");
  const source = "GA (N=52)\tCS (n = 66)\nGA versus CS (99.7% vs. 50%)";
  await page.setViewportSize({width:1304,height:840});
  await button("New audit").click();
  await id.fill("10.1000/demo");
  let calls = 0;
  let delayed;
  await page.route("**/api/audit",async route=>{
    calls++;
    if (calls===1) {
      delayed = route;
      return;
    }
    if (calls===2) return route.fulfill({status:429,body:"Unavailable"});
    await route.fulfill({json:{paper:{
      doi:"10.1000/demo", title:"Two source passages", fullTextExcerpt:source, fullTextSource:"Abstract only", updates:[]
    },existingFindings:[{id:"PB-003"}]}});
  });
  const launched = page.waitForRequest("**/api/audit");
  await button("Load paper").click();
  await launched;
  await button("Cancel lookup").click();
  await button("Cancel lookup").waitFor({state:"detached"});
  await delayed.abort().catch(()=>{});
  assert.equal(await id.inputValue(),"10.1000/demo");
  await button("Load paper").click();
  await page.getByRole("alert").filter({hasText:"Too many paper lookups"}).waitFor();
  await button("Load paper").click();
  await page.locator(".paper-heading").getByText(/Abstract only/).waitFor();
  await button("1 existing report").click();
  await page.getByRole("link",{name:"PB-003",exact:true}).waitFor();
  await page.getByRole("tab",{name:/^Checks/}).click();
  await page.getByRole("button",{name:/Group size.*GA/}).click();
  assert.equal(await page.locator("mark.studio-mark-active").innerText(),"GA (N=52)");
  await page.getByRole("tab",{name:/^Checks/}).click();
  await button("Pin to Findings").click();
  await button("Retain").click();
  const kind = page.getByLabel("Audit type");
  await kind.selectOption("peer-review");
  assert.equal(await page.getByLabel("Export template").inputValue(),"peer-review");
  assert.equal(await button("Review for submission").count(),0);
  await button("Preview").click();
  const text = await page.getByLabel("Export preview").inputValue();
  assert.match(text,/GA \(N=52\)/);
  assert.match(text,/98\.1% or 100\.0%/);
  await kind.selectOption("presubmit");
  assert.equal(await page.getByLabel("Export template").inputValue(),"presubmit");
  assert.equal(await page.getByLabel("Export preview").count(),0);
  await button("New audit").click();
  await page.locator(".studio-start input[type=file]").setInputFiles({
    name:"example.csv",mimeType:"text/csv",buffer:Buffer.from("category,score\nA,1\nB,2")
  });
  await page.locator(".paper-heading").getByText(/Files only/).waitFor();
  assert.equal(await page.getByRole("tab",{name:/^Files/}).getAttribute("aria-selected"),"true");
  assert.ok(await button("Copy prompt").isDisabled());
  assert.equal(calls,3);
}

async function predictionTable(page) {
  const button = name => page.getByRole("button",{name,exact:true}).first();
  const source = "precision\trecall\tF1\tAUC\t\nRF\tNI\t0.94±0.06\t0.90±0.08\t0.93±0.07\t0.78±0.15\t\n\tI\t0.41±0.08\t0.87±0.05\t0.65±0.08\t\t";
  await button("New audit").click();
  if (!await page.getByLabel("Paper or table text").isVisible()) await button("Paste text / table").click();
  await page.getByLabel("Paper or table text").fill(source);
  await button("Open in Studio").click();
  await button("Next calculation").click();
  const panel = page.getByRole("complementary",{name:"Paper inspector"});
  await panel.getByText("Group above",{exact:true}).waitFor();
  await panel.getByText("≤ 0.563",{exact:true}).waitFor();
  assert.match(await page.locator(".thread-context tr[aria-current=true]").innerText(),/0\.65±0\.08/);
  for (const width of [1280,390,320]) {
    await page.setViewportSize({width,height:840});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),"F1 table fits at "+width);
  }
  await page.getByRole("tab",{name:"Agent Thread"}).click();
  const grid = page.getByRole("region",{name:"Source values"});
  const visibleLine = await grid.evaluate(async el => {
    el.scrollLeft = el.scrollWidth;
    await new Promise(resolve => requestAnimationFrame(resolve));
    const row = el.querySelector("tr[aria-current=true]");
    const line = row.querySelector("th");
    const frame = el.getBoundingClientRect();
    const first = line.getBoundingClientRect();
    const last = row.lastElementChild.getBoundingClientRect();
    return first.left >= frame.left && first.right <= last.left && last.right <= frame.right ? line.innerText : "";
  });
  assert.equal(visibleLine, "3", "The source line stays visible beside the last column on a phone");
  await page.getByRole("tab",{name:"Paper & Forensics"}).click();
  await button("Pin to Findings").click();
  await button("Retain").click();
  await button("Locate").click();
  assert.match(await page.locator("mark.studio-mark-active").innerText(),/0\.65±0\.08/);
}

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ permissions:["clipboard-read","clipboard-write"], reducedMotion:"reduce", colorScheme:"dark", viewport:{ width:1304,height:840 } });
    page.setDefaultTimeout(12000);
    page.setDefaultNavigationTimeout(60000);
    await page.goto(base + "/?following=1",{waitUntil:"networkidle"});
    for (const width of [1304,1024,960,959,768,761,760,390,320]) {
      await page.setViewportSize({width,height:840});
      await checkMenu(page,width);
    }
    await followTopic(page);
    console.log("Menu groups, labels, keyboard focus, active page and local following passed");
    await sourceReview(page);
    await lookupJourney(page);
    await predictionTable(page);
    console.log("Studio source alignment, worksheet, calculator guards, privacy, exports and responsive layouts passed");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
