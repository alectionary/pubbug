const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");

async function run() {
  const baseURL = process.env.PUBBUG_API_URL || "http://127.0.0.1:3973";
  const browser = await (process.env.PUBBUG_WEBKIT ? webkit : chromium).launch();
  try {
    const page = await browser.newPage({baseURL});
    const requests=[];
    const errors=[];
    page.on("pageerror",error=>errors.push(String(error)));
    page.on("request",r=>requests.push([r.url(),r.postData()]));
    await page.goto("/zotero");
    await page.getByText("Public index loaded").waitFor();
    const button = name=>page.getByRole("button",{name});
    const link = name=>page.getByRole("link",{name});
    await page.getByText("4 references · 3 matched").waitFor();
    await link("Watch the 30-second demo").click();
    const movie=page.locator("dialog video");
    await movie.waitFor();
    assert.equal(new URL(page.url()).hash,"#walkthrough");
    assert.equal(await movie.getAttribute("src"),"/pubbug-zotero-demo.mp4");
    if (await movie.evaluate(el=>!!el.canPlayType('video/mp4; codecs="avc1.640028"'))) {
      await page.waitForFunction(()=>document.querySelector("dialog video").currentTime>0);
      assert.ok(Math.abs((await movie.evaluate(el=>el.duration))-30)<1);
      console.log("Zotero video played");
    }
    await page.keyboard.press("Escape");
    await movie.waitFor({state:"hidden"});
    await page.waitForFunction(()=>document.querySelector("dialog video")?.paused === true);
    assert.equal(await movie.evaluate(el=>el.paused),true);
    await button("52 patients").click();
    assert.match(await page.locator("output[aria-live]").innerText(),/100\.0%/);
    await button("51 patients").click();
    assert.match(await page.locator("output[aria-live]").innerText(),/98\.1%/);
    for (const [label,path] of [["Vaccine acceptance","PB-014"],["Jikei","mochizuki-2007-jikei-heart"],["Discomfort during","PB-003"]]) {
      await button(new RegExp(label)).click();
      assert.equal(await link("Inspect the evidence").getAttribute("href"),"/cases/"+path);
    }
    await button(/PRISMA/).click();
    await page.getByText("No record in this index").waitFor();
    assert.equal(await link("Inspect the evidence").count(),0);
    for (const width of [1440,1024,768,390,320]) {
      await page.setViewportSize({width,height:900});
      await button(/Discomfort during/).click();
      await page.evaluate(()=>document.fonts.ready);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false,"Overflow at "+width);
      if (process.env.PUBBUG_CAPTURE && [1440,390].includes(width)) {
        await page.evaluate(()=>window.scrollTo(0,0));
        const shot=await page.screenshot({fullPage:true,type:"jpeg",quality:75});
        console.log("ZOTERO_IMAGE_"+width+" "+shot.toString("base64"));
      }
    }
    await page.goto("/zotero#walkthrough");
    await movie.waitFor();
    assert.ok(await page.locator("dialog[open]").evaluate(el=>el.scrollWidth<=el.clientWidth));
    await button("Close demo").click();
    await movie.waitFor({state:"hidden"});
    const sample=await page.request.get("/zotero/sample.ris");
    assert.equal(sample.ok(),true);
    const file=await sample.body();
    assert.equal(file.toString().match(/TY  - JOUR/g)?.length,4);
    await button("My references").click();
    await page.locator('form input[type="file"]').setInputFiles({name:"sample.ris",mimeType:"text/plain",buffer:file});
    await page.getByText("4 unique IDs").waitFor();
    const check=button("Check on this device");
    await check.click();
    await page.getByText("4 IDs · 3 matched").waitFor();
    assert.match(await page.locator("output[aria-live]").innerText(),/98\.1%/);
    await button(/The PRISMA 2020 statement/).click();
    await button("Show matches only").click();
    assert.equal(await button(/PRISMA/).count(),0);
    await button(/Jikei/).click();
    await page.getByText("The journal retracted this trial").waitFor();
    await button("Show all IDs").click();
    await button("Edit list").click();
    const field=page.locator("#references");
    await field.fill("TY  - JOUR\nTI  - Private Zotero control\nN1  - See 10.1055/a-2870-7457\nER  -\nTY  - JOUR\nTI  - Local title\nDO  - 10.1000/other\nER  -");
    await page.getByText(/1 reference skipped/).click();
    await page.getByText("Private Zotero control",{exact:true}).waitFor();
    await check.click();
    await page.getByText("1 ID · 0 matched").waitFor();
    await button("Edit list").click();
    await field.fill("@article{a, title={Local paper}, doi={10.1055/a-2870-7457}}\n@book{b, title={No ID}, note={See 10.1000/other}}");
    await page.getByText(/1 reference skipped/).waitFor();
    await check.click();
    await button(/Local paper/).click();
    await page.getByText("1 ID · 1 matched").waitFor();
    await button("Edit list").click();
    await field.fill([
      "@article{a, title={Preprint}, url={https://arxiv.org/abs/2402.01000}}",
      "@article{b, title={Encoded}, doi={https://doi.org/10.1016%2FS0140-6736(07)60669-2}}",
      "@article{c, title={PubMed}, url={https://pubmed.ncbi.nlm.nih.gov/17467513/}}",
      "@article{d, title={Second preprint}, archivePrefix={arXiv}, eprint={2501.01234v2}}"
    ].join("\n"));
    await page.getByText("4 unique IDs").waitFor();
    await check.click();
    await button(/Preprint.*10\.48550\/arXiv\.2402\.01000/).waitFor();
    await button(/Encoded.*Retracted/).waitFor();
    await button(/PubMed.*PMID:17467513/).waitFor();
    await button(/Second preprint.*10\.48550\/arXiv\.2501\.01234/).waitFor();
    await button("Edit list").click();
    assert.ok(!JSON.stringify(requests).includes("Private Zotero control"));
    await field.fill(Array.from({length:101},(_,i)=>"10.1000/test"+i).join("\n"));
    assert.equal(await check.isDisabled(),true);
    await field.fill("10.1000/private-zotero-probe\n10.1000/PRIVATE-ZOTERO-PROBE\nPMID: 17467513");
    await check.click();
    await page.getByText("2 IDs · 1 matched").waitFor();
    await button(/Review my IDs/).click();
    await page.waitForURL("**/screen");
    await page.getByText(/Review these IDs before screening/).waitFor();
    assert.match(await page.locator("#screener-list-input").inputValue(),/private-zotero-probe/);
    assert.ok(!JSON.stringify(requests).toLowerCase().includes("private-zotero-probe"));
    assert.ok(!requests.some(([url])=>url.includes("/api/lookup")));
    await page.route("**/api/extension",route=>route.fulfill({status:503,body:"Unavailable"}));
    await page.goto("/zotero");
    await page.getByText(/Live index unavailable/).waitFor();
    assert.equal(await page.getByText("4 references · 3 matched").count(),1,"The sample must preserve the three matches without the live index");
    for (const [label,path] of [[/Jikei.*Retracted/,"mochizuki-2007-jikei-heart"],[/Vaccine acceptance.*Correction/,"PB-014"],[/Discomfort during.*Finding/,"PB-003"]]) {
      await button(label).click();
      assert.equal(await link("Inspect the evidence").getAttribute("href"),"/cases/"+path);
    }
    await button(/PRISMA.*No match/).click();
    assert.equal(await link("Inspect the evidence").count(),0);
    await button("My references").click();
    await field.fill("10.1000/offline");
    assert.equal(await check.isDisabled(),true);
    await page.unroute("**/api/extension");
    await button("Retry").click();
    await page.getByText("Public index loaded").waitFor();
    assert.equal(await check.isEnabled(),true);
    assert.deepEqual(errors,[]);
    console.log("Zotero sample, RIS, local matches, handoff privacy, responsive layout and recovery passed");
  } finally {await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
