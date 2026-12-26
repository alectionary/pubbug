const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL || "http://127.0.0.1:3973";

(async () => {
  const browser = await chromium.launch({args:["--no-sandbox"]});
  try {
    for (const [width, slug] of [[390,"wang-2020-mask-coefficients"],[1366,"PB-003"],[320,"PB-006"]]) {
      const page = await browser.newPage({viewport:{width,height:900},permissions:["clipboard-read","clipboard-write"]});
      page.setDefaultTimeout(10000);
      const local = base === "http://127.0.0.1:3973" && process.env.PUBBUG_DB && process.env.PUBBUG_STORE_URL === "http://127.0.0.1:3978";
      const stages = [];
      if (local) {
        await page.addInitScript(()=>Object.defineProperty(navigator,"webdriver",{get:()=>false}));
        page.on("response",response=>{
          if (!response.url().endsWith("/api/participation") || response.status()!==204) return;
          const event = response.request().postDataJSON();
          assert.deepEqual(Object.keys(event).toSorted(),["source","stage"]);
          stages.push(event.stage);
        });
      }
      const errors = [];
      page.on("pageerror",e=>errors.push(e.message));
      const button = name=>page.getByRole("button",{name,exact:true});
      const url = base+"/map?case="+slug;
      await page.goto(url,{timeout:60000});
      const question = page.locator("h2[aria-live]");
      const text = await question.innerText();
      assert.ok((await question.boundingBox()).y < 440);
      assert.equal(await page.locator('meta[property="og:url"]').getAttribute("content"),"https://pubbug.org/map?case="+slug);
      assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"),"https://pubbug.org/map");
      assert.ok((await page.title()).includes(text.slice(0,25)));
      if (process.env.MAP_CAPTURE) console.log("linked"+width+" "+(await page.screenshot({type:"jpeg",quality:80})).toString("base64"));
      const reading = await page.getByRole("link",{name:"Check privately by hand"}).getAttribute("href");
      await button("Copy question link").click();
      await page.getByText("Copied",{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),url);
      await button("Copy prompt for my agent").click();
      await button("Prompt copied").waitFor();
      const prompt = await page.evaluate(()=>navigator.clipboard.readText());
      const ref = JSON.parse(prompt.split("\n\n").find(x=>x.startsWith('{"pubbug"'))).pubbug;
      assert.equal(await page.evaluate(()=>localStorage.getItem("pubbug-map-question")),ref);
      await page.goto(base+"/map",{timeout:60000});
      const resume = page.getByRole("link",{name:/Continue your review/});
      assert.ok((await resume.innerText()).includes(text));
      assert.ok(prompt.includes("https://pubbug.org"+await resume.getAttribute("href")));
      await resume.click();
      await page.waitForURL("**/cases/**#verify");
      assert.equal(await page.getByRole("link",{name:"Check with an agent",exact:true}).getAttribute("href"),"/map?case="+slug);
      await button("Copy invitation for a colleague").click();
      const invite = await page.evaluate(()=>navigator.clipboard.readText());
      assert.ok(invite.endsWith("https://pubbug.org"+reading+"?via=invite"));
      assert.ok(!invite.includes("/cases/") && !invite.includes("#verify"));
      const rail = page.locator("#verify");
      const trigger = rail.getByText("Paste an agent draft",{exact:true});
      await trigger.click();
      const entry = rail.getByPlaceholder("Paste the block your agent returned");
      const data = {pubbug:ref,evidence:"Test location and source values, row A",reasoning:"Example working for an isolated test. Missing values may explain the difference.",agent:"Test assistant"};
      await entry.fill(JSON.stringify({...data,pubbug:"PB-wrong"}));
      await rail.getByText(/another question or an earlier version/).waitFor();
      await entry.fill(JSON.stringify(data));
      const fill = button("Fill my draft");
      assert.ok(await fill.isDisabled());
      const choice = rail.getByLabel("What did you find when you checked the source?");
      await choice.selectOption("Challenge");
      assert.equal(await rail.locator("details").filter({has:page.getByText("Paste an agent draft",{exact:true})}).getByRole("combobox").count(),1);
      if (process.env.MAP_CAPTURE) {
        await fill.evaluate(e=>e.closest("details").scrollIntoView({behavior:"instant",block:"center"}));
        console.log("draft"+width+" "+(await page.screenshot({type:"jpeg",quality:80})).toString("base64"));
      }
      await fill.click();
      await trigger.waitFor({state:"detached"});
      const proof = slug.startsWith("PB-");
      const source = rail.getByLabel(proof?"Source and assumptions":"Source values or exact passage");
      const reasoning = rail.getByLabel(proof?"Independent calculation":"Your reasoning");
      assert.equal(await source.inputValue(),data.evidence);
      assert.equal(await reasoning.inputValue(),data.reasoning);
      assert.equal(await rail.getByLabel("AI tool used").inputValue(),"AI: Test assistant");
      if (proof) assert.equal(await rail.getByRole("combobox",{name:/^What did you find/}).inputValue(),"Challenge");
      else assert.equal(await rail.getByRole("button",{name:"I found a different result or explanation"}).getAttribute("aria-pressed"),"true");
      await reasoning.fill(data.reasoning+" Edited.");
      await page.reload({timeout:60000});
      await rail.getByLabel("AI tool used").waitFor();
      assert.equal(await reasoning.inputValue(),data.reasoning+" Edited.");
      assert.equal(await trigger.count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if (local && width !== 320) {
        await rail.getByLabel("PubBug name").fill("mapreader-"+width);
        await rail.getByLabel("Password",{exact:true}).fill("isolated-test-passphrase");
        await rail.getByRole("button",{name:"Create account",exact:true}).click();
        const published = page.waitForResponse(response=>response.url().endsWith("/api/participation") && response.request().postDataJSON().stage==="map_published");
        await rail.getByRole("button",{name:proof?"Submit challenge":"Submit comment",exact:true}).click();
        assert.equal((await published).status(),204);
        await rail.getByText(/Published #/).waitFor();

        for (const stage of ["map_link","map_prompt","map_resume","map_import","map_published"]) {
          assert.equal(stages.filter(x=>x===stage).length,1,stage+" in "+stages.join(", "));
        }
        console.log("Published isolated draft and verified participation events",slug);
      } else {
        await page.goto(base+"/map",{timeout:60000});
        await button("Remove saved question").click();
        await resume.waitFor({state:"detached"});
      }
      assert.equal(await page.evaluate(()=>localStorage.getItem("pubbug-map-question")),null);
      await page.goto(base+reading+"?via=invite",{timeout:60000});
      assert.ok(invite.includes(await page.locator("h1").innerText()));
      await page.getByText("Private until you share",{exact:true}).waitFor();
      assert.deepEqual(errors,[]);
      console.log("Passed question share, resume, wrong draft, explicit verdict, field transfer, reload and dismissal",slug,width);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
