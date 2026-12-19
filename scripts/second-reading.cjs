const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL;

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
      await page.goto(base+"/second-reading",{waitUntil:"networkidle"});
      await fit();
      await page.getByLabel("Area of expertise").selectOption("Diagnostic accuracy");
      assert.equal(await page.locator("main li").count(), 1);
      await page.getByRole("link",{name:/Start private reading/}).click();
      await page.getByLabel("Your interpretation").fill(note);
      await page.getByLabel("Evidence and method (optional)").fill("Source values for the OD row in Table 2.");
      assert.ok(!(await page.locator("main").innerText()).includes("84.7%"));
      await fit();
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
