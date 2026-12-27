const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL || "http://127.0.0.1:3973";
(async()=>{
  const browser = await chromium.launch({args:["--no-sandbox"]});
  try {
    const firstPaint = await browser.newPage({javaScriptEnabled:false});
    await firstPaint.goto(base+"/investigations/blacklight#PMC13166171",{waitUntil:"domcontentloaded"});
    assert.ok(await firstPaint.getByRole("region",{name:"Rice straw calculation"}).getByRole("button").isDisabled());
    await firstPaint.close();
    for (const width of [390,1280]) {
      const page = await browser.newPage({viewport:{width,height:850}});
      page.setDefaultTimeout(12000);
      const fit = async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),page.url());
      await page.goto(base+"/?claim=1",{waitUntil:"networkidle"});
      await page.getByText("Try a Blacklight report").click();
      const recheck=page.getByText("59,733 of 59,744 values matched",{exact:true});
      await recheck.waitFor();
      assert.ok(await recheck.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
      assert.equal(await page.getByText("See the recheck →").getAttribute("href"),"/investigations/blacklight#PMC13166171");
      await fit();
      const replay = page.getByRole("region",{name:"Rice straw calculation"});
      if(width===390){
        await page.route("**/spectra.csv.gz", route=>route.fulfill({body:"incomplete"}), {times:1});
        await replay.getByRole("button",{name:"Recheck 59,744 offsets"}).click();
        await replay.getByRole("alert").waitFor();
        await replay.getByRole("button",{name:"Try again"}).click();
      } else await replay.getByText("Recheck 59,744 offsets").click();
      await replay.getByText("0 of 59,744",{exact:true}).waitFor();
      await replay.getByText("Outside tolerance").waitFor();
      assert.equal(await replay.locator("option").count(),14);
      await replay.locator("select").selectOption("Day 0 · C3");
      await replay.getByText("Within tolerance").waitFor();
      await fit();
      await page.getByText("Clear input",{exact:true}).click();
      await page.route("**/api/audit-source?*",route=>route.fulfill({json:{text:"Example 3 of 8 (75%).",preview:true}}));
      await page.getByLabel("Claim, X post").fill("https://x.com/example/status/12345?s=private");
      await page.getByText("Read post",{exact:true}).click();
      await page.getByText(/X supplied a preview/).waitFor();
      await page.getByText("Back to papers",{exact:false}).click();
      assert.equal(new URL(page.url()).searchParams.has("claim"),false);
      await page.goto(base,{waitUntil:"networkidle"});
      await page.getByRole("button",{name:"Check a claim",exact:true}).click();
      const requests=[];
      page.on("request",r=>requests.push(r.url()+(r.postData() || "")));
      await page.getByLabel("Claim, X post").fill("PRIVATE-TEST 3 of 8 (75.0%).\nThe effect persists.");
      await page.getByText("The numbers differ",{exact:true}).waitFor();
      await page.getByLabel("Claim review",{exact:true}).getByText("37.5%",{exact:true}).waitFor();
      assert.ok(await page.getByLabel("Claim review",{exact:true}).getByText("37.5%",{exact:true}).evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
      await page.getByLabel("What did you reproduce").fill("PRIVATE-TEST calculation");
      await page.getByText("Next statement",{exact:true}).click();
      await page.getByText("The effect persists.",{exact:true}).waitFor();
      await fit();
      await page.getByText("Previous",{exact:true}).click();
      assert.equal(await page.getByLabel("What did you reproduce").inputValue(),"PRIVATE-TEST calculation");
      await page.getByText("Back to papers",{exact:false}).click();
      await page.getByText("Resume review",{exact:true}).click();
      assert.equal(await page.getByLabel("What did you reproduce").inputValue(),"PRIVATE-TEST calculation");
      const download = page.waitForEvent("download");
      await page.getByText("Download review").click();
      assert.match(require("node:fs").readFileSync(await (await download).path(),"utf8"),/PRIVATE-TEST calculation/);
      await page.getByLabel("Claim, X post").fill("A separate result.");
      const other = page.waitForEvent("download");
      await page.getByText("Download review").click();
      assert.doesNotMatch(require("node:fs").readFileSync(await (await other).path(),"utf8"),/PRIVATE-TEST/);
      assert.ok(!requests.some(r=>r.includes("PRIVATE-TEST")));
      for (const path of ["/investigations","/investigations/blacklight","/outcomes"]) {
        const response=await page.goto(base+path,{waitUntil:"domcontentloaded"});
        assert.equal(response.status(),200);
        await page.locator("main").waitFor();
        if (path==="/outcomes") {
          const history = page.locator('a[href="https://bunsen.science/audits/corrections/#ortel-2020-d-dimer-baseline"]');
          assert.ok(await history.count());
          assert.doesNotMatch(await page.locator("body").innerText(),/Last contact/);
          const summary=await page.locator("#accountability").innerText();
          assert.match(summary,/\d+ revision notes explicitly/);
          assert.match(summary,/\d+ whole cases withdrawn/);
        }
        await fit();
      }
      console.log("Audit review, private notes, download and investigations passed",width);
      await page.close();
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
