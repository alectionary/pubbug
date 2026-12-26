const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const base = process.env.PUBBUG_API_URL;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
const doi = "10.1016/j.chemosphere.2024.143319";
const url = "https://doi.org/"+doi;
const citation = "Liu et al. (2024). From e-waste to living space. Chemosphere. doi: "+doi+".";
async function score(browser,width) {
  const page = await browser.newPage({viewport:{width,height:844}});
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror",error=>errors.push(error.message));
  const results = {};
  const check = (group,name,passed) => {
    results[group] ??= {};
    results[group][name] = Boolean(passed);
  };
  const fit = () => page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
  const visit = async path=>{
    const response = await page.goto(base+path,{waitUntil:"networkidle",timeout:45000});
    assert.ok(response.ok(),path);
  };
  await visit("/");
  const search = page.getByLabel("Find a paper",{exact:true});
  const record = page.locator('#papers article a[href^="/paper/"]');
  for (const [name,text] of Object.entries({doi,url,tracking:url+"?utm_source=ref#abstract",citation})) {
    await search.fill(text);
    await record.first().waitFor({state:"visible"});
    check("Discovery",name,await record.count()===1 && decodeURIComponent(await record.first().getAttribute("href")).includes(doi));
    const discuss = page.getByRole("link",{name:/^Ask about this paper/});
    check("Discuss",name,await discuss.count()===1 && decodeURIComponent(await discuss.getAttribute("href"))==="/paper/"+doi+"?ask=1#compose-comment");
  }
  check("Layout","search",await fit());
  await search.fill(doi);
  check("Review","direct worksheet",await page.locator('#papers a[href^="/second-reading/"]').count()>0);
  await visit("/second-reading");
  const question = page.getByLabel("Find a question");
  for (const [name,text] of Object.entries({doi,keywords:"chemosphere flame 2024",citation})) {
    await question.fill(text);
    const links = page.locator('main li a[href^="/second-reading/"]');
    check("Review",name,await links.count()===1 && (await links.first().innerText()).includes("From e-waste"));
  }
  check("Layout","worksheet list",await fit());
  await visit("/screen");
  const posts = [];
  await page.route("**/api/lookup",route=>{
    posts.push(route.request().postDataJSON().identifiers);
    const records = [doi,"10.1234/other","10.1234/last"].map((id,i)=>({
      doi:id,query:id,title:["Reference A","Reference B","Reference C"][i],journal:"Example",year:2024,
      retractionChecked:i!==1,communityChecked:i!==2,findingsCount:0,openCheckCount:0,commentsCount:0,
      retracted:false,corrected:false,findings:[],paperUrl:"https://pubbug.org/paper/"+id
    }));
    return route.fulfill({json:{results:records,count:3,flaggedCount:0,retractedCount:0}});
  });
  const list = page.locator("main textarea");
  const submit = page.getByRole("button",{name:"Screen papers",exact:true});
  for (const [name,text,id] of [
    ["deduplicate",doi+"\n"+doi.toUpperCase(),doi],
    ["encoded URL",url.replace("/j.","%2Fj."),doi],
    ["arXiv PDF","https://arxiv.org/pdf/2401.12345v2.pdf","10.48550/arXiv.2401.12345"],
    ["balanced suffix","(doi:10.1234/abc(2)).","10.1234/abc(2)"]
  ]) {
    await list.fill(text);
    const before = posts.length;
    if (await submit.isEnabled()) await submit.click();
    await page.locator(".screen-row, [role=alert]").first().waitFor({timeout:2000}).catch(()=>{});
    check("Import",name,posts.length===before+1 && JSON.stringify(posts.at(-1))===JSON.stringify([id]));
  }
  await list.fill([doi,"10.1234/other","10.1234/last"].join("\n"));
  await submit.click();
  await page.locator(".screen-row").first().waitFor();
  const button = regex=>page.getByRole("button",{name:regex});
  check("Coverage","unknown retraction",await page.getByText("Retraction status unknown",{exact:true}).count()===1);
  check("Coverage","missing community per row",/community.*(unavailable|unchecked)/i.test(await page.locator(".screen-row").nth(2).innerText()));
  check("Coverage","complete negatives",await button(/^No alerts \(1\)/).count()===1);
  const incomplete = button(/^Incomplete \(2\)/);
  if (await incomplete.count()) await incomplete.click();
  check("Coverage","isolate incomplete",await page.locator(".screen-row").count()===2 && !(await page.locator(".screen-row").allInnerTexts()).join("").includes("Reference A"));
  check("Layout","screen results",await fit());
  const download = page.waitForEvent("download");
  await button(/Export CSV/).click();
  const csv = fs.readFileSync(await (await download).path(),"utf8");
  check("Export","identifier",csv.includes(doi));
  check("Export","unknown status",csv.includes('"unknown"'));
  check("Export","original query",csv.split("\n")[0].split(",").includes("query"));
  check("Export","coverage column",csv.split("\n")[0].split(",").includes("complete"));
  await list.fill(Array.from({length:101},(_,i)=>String(12345000+i)).join("\n"));
  const before = posts.length;
  if (await submit.isEnabled()) await submit.click();
  check("Privacy","oversize blocked",posts.length===before);
  await page.locator('input[type="file"]').first().setInputFiles({name:"notes.bib",mimeType:"text/plain",buffer:Buffer.from("@article{a,title={PRIVATE MARKER},doi={"+doi+"}}")});
  await page.waitForFunction(value=>document.querySelector("main textarea").value.includes(value),doi);
  await page.waitForLoadState("networkidle");
  check("Privacy","preview before sending",posts.length===before);
  check("Privacy","file text stays local",!JSON.stringify(posts).includes("PRIVATE MARKER"));
  check("Privacy","review extracted IDs",await list.inputValue()===doi);
  check("Layout","file preview",await fit());
  console.log("READER_SCORE",width,JSON.stringify(results));
  assert.deepEqual(errors,[]);
  await page.close();
  return results;
}
(async()=>{
  const browser = await chromium.launch({args:["--no-sandbox"]});
  try {
    for (const width of [390,1280]) {
      const results = await score(browser,width);
      if (!process.env.PUBBUG_BASELINE) assert.ok(Object.values(results).every(group=>Object.values(group).every(Boolean)));
    }
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
