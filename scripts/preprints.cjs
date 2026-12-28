const { chromium }=require("playwright");
const assert=require("node:assert/strict");
const base=process.env.PUBBUG_API_URL;
(async()=>{
  assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
  const browser=await chromium.launch({args:["--no-sandbox"]});
  try {
    const page=await browser.newPage({viewport:{width:390,height:850}});
    page.setDefaultTimeout(15000);
    const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),page.url());
    const click=name=>page.getByRole("button",{name,exact:true}).click();
    const marker="A private illustration of revision checks";
    const writes=[];
    page.on("request",r=>{if(r.postData()?.includes(marker)) writes.push(r.url());});
    await page.goto(base,{waitUntil:"networkidle"});
    await fit();
    await page.getByRole("link",{name:"Start a preprint"}).first().click();
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Title",{exact:true}).fill(marker);
    await page.getByLabel("Authors",{exact:true}).fill("Example author");
    await page.getByLabel("Abstract",{exact:true}).fill("A worked illustration.");
    const body="The illustration uses invented numbers for this manuscript. In our example, 3 of 8 (75%) returned.";
    await page.getByRole("textbox",{name:"Manuscript text",exact:true}).fill(body);
    await click("Check draft privately →");
    await page.getByText("Review needed",{exact:true}).waitFor();
    assert.deepEqual(writes,[]);
    await fit();
    await click("Create an account");
    await page.getByLabel("Public handle").fill("preprinttest");
    await page.getByLabel(/Password ·/).fill("isolated-test-account");
    await click("Create account");
    await page.getByLabel(/I have permission/).check();
    await click("Publish version 1 publicly");
    await page.waitForURL(/preprints\/.+\?v=1/);
    const first=page.url();
    await fit();
    await page.getByText("Publish a revision",{exact:true}).click();
    await page.waitForLoadState("networkidle");
    await page.getByRole("heading",{name:"Prepare a revision"}).waitFor();
    await page.getByRole("textbox",{name:"Manuscript text",exact:true}).fill(body.replace("75%","37.5%"));
    await page.getByLabel("What changed?").fill("Recalculated percentage");
    await click("Check draft privately →");
    await page.getByLabel(/I have permission/).check();
    await click("Publish version 2 publicly");
    await page.waitForURL(/preprints\/.+\?v=2/);
    await page.getByText("Checks passed",{exact:true}).waitFor();
    const download=await page.getByText("Download text",{exact:true}).getAttribute("href");
    assert.match(await (await page.request.get(base+download)).text(),/37.5%/);
    await page.goto(first);
    await page.getByText("Review needed",{exact:true}).waitFor();
    page.once("dialog",d=>d.accept());
    await click("Withdraw all versions");
    await page.getByText("Preprint withdrawn",{exact:true}).waitFor();
    assert.equal((await page.request.get(base+download)).status(),410);
    const pdf=require("node:fs").readFileSync("public/journal-club/first-reading.pdf");
    const attachment=await page.request.post(base+"/api/preprints",{headers:{origin:base},data:{
      op:"preprint_publish",as:"preprinttest",consent:true,number:0,
      body:{title:marker,authors:"Example",abstract:"File round trip",text:body,source:"",changes:"",pdf:pdf.toString("base64"),ai:false}
    }});
    assert.equal(attachment.status(),200);
    const {id}=await attachment.json();
    const response=await page.request.get(base+"/api/preprints/download?id="+id+"&v=1&format=pdf");
    assert.match(response.headers()["content-disposition"],/^attachment/);
    assert.deepEqual(await response.body(),pdf);
    console.log("Preprint PDF round trip passed");
    console.log("Preprint private preview, publication, revision, receipt, download and withdrawal passed");
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
