const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL || "https://pubbug.org";

(async()=>{
  const browser = await chromium.launch({args:["--no-sandbox"]});
  try {
    for (const width of [390,1280]) {
      const page = await browser.newPage({viewport:{width,height:844}, permissions:["clipboard-write","clipboard-read"]});
      page.setDefaultTimeout(12000);
      const local = base.startsWith("http://127.0.0.1:");
      const stages = new Set();
      if (local) {
        await page.addInitScript(()=>Object.defineProperty(navigator,"webdriver",{get:()=>false}));
        page.on("response",response=>{
          if (response.url().endsWith("/api/participation") && response.status()===204) {
            const event = response.request().postDataJSON();
            assert.deepEqual(Object.keys(event).toSorted(),["source","stage"]);
            stages.add(event.stage);
          }
        });
      }
      const capture = async name=>{
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),name);
        if (process.env.PUBBUG_CAPTURE) {
          const image = await page.screenshot({type:"jpeg",quality:80});
          console.log("SHOT"+name+width+" "+image.toString("base64"));
        }
      };
      await page.goto(base,{waitUntil:"networkidle"});
      const example = page.getByRole("region",{name:"Try a paper check"});
      await example.getByText("Neither",{exact:true}).waitFor();
      const diagram = example.getByRole("img",{name:/52 patients/});
      assert.equal(await diagram.locator("use").count(),52);
      assert.ok(await diagram.evaluate(svg=>Array.from(svg.querySelectorAll("use")).every(person=>person.getBoundingClientRect().width>0)));
      assert.equal(await example.locator("video").count(),0);
      await capture("home");
      const tools = page.getByText("More tools",{exact:true});
      await tools.click();
      for (const href of ["/start","/validate?mode=pdf","/notebook","/screen","/agents"]) {
        assert.ok(await page.locator('main details a[href="'+href+'"]').first().isVisible(),href);
      }
      await tools.click();
      for (const label of ["51 patients","52 patients","Neither"]) {
        await example.getByRole("button",{name:label,exact:true}).click();
        assert.equal(await diagram.locator('use[fill="none"]').count(),label==="51 patients" ? 1 : 0);
        await example.getByText("98.1%",{exact:true}).waitFor();
        await example.getByText("100.0%",{exact:true}).waitFor();
      }
      await capture("answer");
      if (local) {
        const toggle = example.getByText("Watch what one answer changes");
        await toggle.click();
        const film = example.locator("video");
        await film.waitFor();
        assert.match(await film.getAttribute("src"),/ohara-2026-enteroscopy-sedation/);
        assert.ok(await film.evaluate(video=>video.paused));
        await toggle.click();
        await film.waitFor({state:"hidden"});
      }
      const source = example.getByRole("link",{name:/Open the study/});
      assert.equal(await source.getAttribute("href"),"https://pmc.ncbi.nlm.nih.gov/articles/PMC13289828/");
      await page.route("https://pmc.ncbi.nlm.nih.gov/**",route=>route.abort());
      await source.evaluate(link=>{link.removeAttribute("target"); link.addEventListener("click",event=>event.preventDefault());});
      await source.click();
      await example.getByText("Add evidence from the study").click();
      await example.getByLabel("Independent calculation").fill("Private trial calculation");
      await example.getByLabel("Source and assumptions").fill("Private trial assumptions");
      await capture("draft");
      const shared = local && page.waitForResponse(response => response.url().endsWith("/api/participation") && response.request().postDataJSON().stage === "share");
      await example.getByRole("button",{name:"Share the question"}).click();
      await example.getByText("Invite copied").waitFor();
      if (shared) assert.equal((await shared).status(),204);
      const invite = await page.evaluate(()=>navigator.clipboard.readText());
      assert.ok(invite.includes("https://pubbug.org/try?via=invite") && !/Private|98\.1/.test(invite));
      await page.goto(base+"/try?via=club",{waitUntil:"networkidle"});
      await example.getByText("Neither",{exact:true}).waitFor();
      assert.equal(await example.getByText("98.1%",{exact:true}).count(),0);
      if (local) for(const key of ["try_view","try_answer","try_source","try_draft","share"]) assert.ok(stages.has(key),key);
      assert.ok(!stages.has("try_publish"));
      await page.close();
      console.log(width,"patient question, source, private draft, unsolved invite and club link passed");
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
