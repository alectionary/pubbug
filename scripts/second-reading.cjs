const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL;

async function checkAdditionalCases(browser, reader, outside) {
  const author = await browser.newPage({extraHTTPHeaders:{"x-real-ip":"192.0.2.83"}});
  const submit = (page, data) => page.request.post(base+"/api/account", {headers:{origin:base}, data});
  const authorHandle = "worksheet-author";
  assert.ok((await submit(author,{op:"register",handle:authorHandle,password:"test-only-submitter"})).ok());
  const draft = {doi:"10.1234/second-reading",location:"Table 7 · hidden submitter conclusion",
    excerpt:"3 of 8 participants",assumption:"All eight participants gave one response.",agent:"manual",
    proof:{method:"percent",inputs:[3,8],operator:"=",reported:"75.0"}};
  const posted = await submit(author,{op:"submitAnonymous",consent:true,as:authorHandle,body:{draft}});
  assert.ok(posted.ok(),await posted.text());
  const id = "C-"+(await posted.json()).number;
  await author.goto(base+"/second-reading",{waitUntil:"networkidle"});
  await author.getByLabel("Find a question").fill(id);
  await author.locator('main a[href="/second-reading/'+id+'"]').click();
  assert.ok(!(await author.locator("main").innerText()).includes("hidden submitter conclusion"));
  const stale = await author.request.get(base+"/api/second-reading/"+id+"?revision=stale");
  assert.equal(stale.status(),409);
  for (const item of [{caseId:id,doi:draft.doi},outside]) {
    const path = "/second-reading/"+item.caseId;
    if (item === outside) await author.goto(base+path,{waitUntil:"networkidle"});
    await author.getByLabel("Your interpretation").fill("My reading of the source.");
    const comparison = author.waitForResponse(r => r.url().includes("/api"+path+"?revision="));
    await author.getByRole("button",{name:"Compare with PubBug"}).click();
    const result = await (await comparison).json();
    assert.equal(result.location,item === outside ? outside.location : draft.location);
    const comment = {doi:item.doi,caseId:item.caseId,claimRevisionHash:item.claimRevisionHash,
      kind:"methodology",location:result.location,agent:"manual",excerpt:"Values at the indicated location.",
      outcome:"Challenge",positions:{observation:"Challenge",target:result.target},
      body:"I read this comparison differently after accounting for the reference group."};
    const post = (page,as,changes) => submit(page,{op:"submit",consent:true,as,body:{comment:{...comment,...changes}}});
    const reply = (changes) => post(reader,"reader-studytest",changes);
    if (item !== outside) assert.equal((await post(author,authorHandle)).status(),400);
    assert.equal((await reply({location:"A different table"})).status(),400);
    assert.equal((await reply({doi:"10.1234/different"})).status(),400);
    assert.equal((await reply({claimRevisionHash:"a".repeat(64)})).status(),400);
    const accepted = await reply();
    assert.ok(accepted.ok(),await accepted.text());
    const live = await (await author.request.get(base+"/api/cases")).json();
    assert.equal(live.cases.find(c => c.caseId === item.caseId).challenges,(item.challenges || 0)+1);
  }
  await author.close();
}

async function main() {
  assert.equal(base, "http://127.0.0.1:3973");
  assert.ok(process.env.PUBBUG_DB);
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({viewport:{width,height:844}, extraHTTPHeaders:{"x-real-ip":"192.0.2.81"}});
      page.setDefaultTimeout(12000);
      page.setDefaultNavigationTimeout(45000);
      const note = "Local worksheet marker " + width;
      const outbound = [];
      const comparisons = [];
      page.on("request", r => {
        if (r.url().includes("/api/second-reading/")) comparisons.push(r.url());
        if (decodeURI(r.url()).includes(note) || r.postData()?.includes(note)) outbound.push(r.url());
      });
      const fit = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1), page.url());
      const button = name => page.getByRole("button",{name,exact:true});
      await page.goto(base+"/right-to-check",{waitUntil:"domcontentloaded"});
      await page.getByRole("link",{name:"the calculations that agree"}).waitFor();
      await fit();
      await page.getByRole("link",{name:"the calculations that agree"}).click();
      await page.getByText("Still differs",{exact:false}).first().click();
      await page.getByRole("link",{name:"38/53"}).waitFor();
      await fit();
      await page.goto(base+"/standard/trial#author",{waitUntil:"domcontentloaded"});
      await page.getByText("Open a saved calculation",{exact:true}).click();
      const example = require("../public/standard/0.2/trial.json").find(item=>item.id==="SOCIAL").test;
      const buffer = Buffer.from(JSON.stringify(example));
      await page.getByLabel("Printed comparison JSON").setInputFiles({name:"test.json",mimeType:"application/json",buffer});
      await page.getByText("Review the source yourself").click();
      await page.getByRole("combobox",{name:"Your assessment"}).selectOption({index:2});
      await page.getByLabel("What did you check or what was missing?").fill(note);
      await page.getByLabel("Which assumptions or limits matter?").fill("Test limit");
      await page.getByLabel(/Prior involvement/).fill("Manual verification");
      await button("Prepare review").click();
      const review = page.waitForEvent("download");
      await page.getByRole("link",{name:"Download my review"}).click();
      const file = require("node:fs").readFileSync(await (await review).path(),"utf8");
      assert.ok(file.includes(note) && file.includes(require("node:crypto").createHash("sha256").update(buffer).digest("hex")));
      await fit();
      await page.goto(base+"/second-reading",{waitUntil:"networkidle"});
      if (process.env.PUBBUG_PROOF) await page.screenshot({path:".browsertest/check-"+width+".jpg",quality:86});
      await fit();
      const ledger = await (await page.request.get(base+"/api/cases")).json();
      const links = page.locator('main li a[href^="/second-reading/"]');
      assert.equal(await links.count(), 4);
      assert.equal(await page.getByText(/Look for Choi/).count(),0);
      await button("No").click();
      await page.getByText(/Look for Choi/).waitFor();
      await fit();
      await page.goto(base+"/second-reading?study=1",{waitUntil:"networkidle"});
      assert.equal(await page.getByLabel("Only show the accuracy study sample").isChecked(),true);
      assert.equal(await button("No").count(),0);
      await page.getByRole("link",{name:/Start with one table/}).waitFor();
      await button("Clear filters").click();
      for (let i=4; i<ledger.cases.length; i+=10) await button("More questions").click();
      assert.deepEqual((await links.evaluateAll(list => list.map(a => a.pathname))).toSorted(),
        ledger.cases.map(item => "/second-reading/"+item.caseId).toSorted());
      const search = page.getByLabel("Find a question");
      const outside = ledger.cases.find(item => item.caseId === "BSN-P-934C7723");
      await search.fill("https://doi.org/"+outside.doi);
      await page.locator('main a[href="/second-reading/BSN-P-934C7723"]').waitFor();
      await page.getByLabel("Only show the accuracy study sample").check();
      assert.equal(await page.locator('main a[href="/second-reading/BSN-P-934C7723"]').count(),0);
      await button("Clear filters").click();
      await search.fill("BSN-P-20055E30");
      await page.getByLabel("Area of expertise").selectOption("Diagnostic accuracy");
      assert.equal(await page.locator("main li").count(), 1);
      await page.getByRole("link",{name:/Start private reading/}).click();
      await page.getByLabel("Your interpretation").fill(note);
      await page.getByLabel("Evidence and method (optional)").fill("Source values for the OD row in Table 2.");
      assert.ok(!(await page.locator("main").innerText()).includes("84.7%"));
      await fit();
      await page.goto(base+"/second-reading",{waitUntil:"networkidle"});
      await button("Show my drafts").click();
      await page.getByRole("link",{name:/Resume private reading/}).click();
      await page.reload({waitUntil:"networkidle"});
      assert.equal(await page.getByLabel("Your interpretation").inputValue(),note);
      assert.deepEqual(comparisons, []);
      const download = page.waitForEvent("download");
      await button("Download my notes").click();
      assert.match((await download).suggestedFilename(), /-reading.txt$/);
      await button("Compare with PubBug").click();
      await page.getByText(/We withdraw the claim/).waitFor();
      assert.equal(comparisons.length,1);
      await page.getByLabel("What should PubBug keep", {exact:false}).fill("My reasoning concerns the study population and the reference group for this estimate.");
      await fit();
      await button("Draft private reply").click();
      const message = page.getByLabel(/What should we recheck/);
      assert.ok((await message.inputValue()).includes(note));
      assert.deepEqual(outbound, []);
      if (width === 390) {
        const sent = page.waitForResponse(base+"/api/private-reply");
        await button("Send privately").click();
        assert.equal((await sent).status(),201);
        await page.getByText(/Received privately · Nothing was published/).waitFor();
        assert.deepEqual(outbound,[base+"/api/private-reply"]);
        assert.ok(!(await (await page.request.get(base+"/api/community")).text()).includes(note));
      } else {
        await button("Draft public response").click();
        assert.equal(await page.getByLabel("What you checked and why it matters").inputValue(),"");
        assert.equal(await page.getByLabel("Evidence from the paper").inputValue(),"");
        await button("Use my response").click();
        await button("Use my evidence and method").click();
        await page.getByLabel("Tools or AI used").selectOption("manual");
        await page.getByLabel(/Had you seen/).selectOption({index:1});
        await page.getByLabel(/Any involvement/).selectOption({index:1});
        await page.getByLabel("Could you reproduce the observation?").selectOption("Unsure");
        await button("Preview public response").click();
        await page.locator('input[name="handle"]').fill("reader-studytest");
        await page.locator('input[name="password"]').fill("isolated-study-test-password");
        await button("Create account").click();
        await page.getByLabel("Publish anonymously").check();
        await button("Submit comment").click();
        await page.getByText(/Published #/).first().waitFor();
        assert.deepEqual(outbound, []);
        const entries = (await (await page.request.get(base+"/api/community")).json()).comments;
        const entry = entries.find(r => r.comment?.body.includes("My reasoning concerns the study population"));
        assert.ok(entry?.anonymous && entry.comment.caseId === "BSN-P-20055E30");
        assert.equal(entry.comment.outcome, "Unsure");
        assert.equal(entry.comment.claimRevisionHash.length, 64);
        await checkAdditionalCases(browser, page, outside);
      }
      await button("Clear notes").click();
      await button("Clear this draft").click();
      await page.reload({waitUntil:"networkidle"});
      assert.equal(await page.getByLabel("Your interpretation").inputValue(),"");
      await page.goto(base+"/journal-club",{waitUntil:"domcontentloaded"});
      await page.getByRole("link",{name:"Open reader sheet"}).waitFor();
      await fit();
      await page.getByRole("link",{name:"Open reader sheet"}).click();
      await page.getByLabel("Your interpretation").waitFor();
      await page.close();
      console.log("Second reading, private notes, comparison and consent passed",width);
    }
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
