const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const accountPage = require("./account-page.cjs");

(async()=>{
  const base=process.env.PUBBUG_API_URL;
  assert.equal(base,"http://127.0.0.1:3973");
  assert.equal(process.env.PUBBUG_STORE_KEY,"isolated-test");
  const browser=await chromium.launch({args:["--no-sandbox"]});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(15000);
    const visit=async path=>{
      assert.equal((await accountPage(page,base+path)).status(),200);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,path);
    };
    await visit("/monitoring?view=method&q=PB-010");
    const result=page.locator(".monitor article").first();
    await result.getByText("Report what you found").click();
    await result.locator("select").selectOption("Rule does not apply");
    await result.getByText(/Not applicable/).waitFor();
    await result.locator("textarea").fill("Isolated browser check of the source groups and weights.");
    await result.getByRole("button",{name:"Draft a comment"}).click();
    const editor=page.getByLabel("Add a comment");
    await page.waitForFunction(()=>document.querySelector('[aria-label="Add a comment"]')?.value.includes("Isolated browser"));
    assert.match(await editor.inputValue(),/Rule does not apply/);
    const register=await page.request.post(base+"/api/account",{headers:{origin:base},data:{op:"register",handle:"monitor-tester",password:"isolated-fixture-only"}});
    assert.equal(register.status(),200);
    await accountPage(page);
    await page.locator("#discussion").getByRole("button",{name:"Comment",exact:true}).click();
    await page.locator("#discussion article").filter({hasText:"Isolated browser"}).first().waitFor();
    await visit("/monitoring?view=method&q=PB-010");
    await page.getByText("Reported · Rule does not apply").waitFor();
    const submit=await page.request.post(base+"/api/account",{headers:{origin:base},data:{op:"submit",consent:true,as:"monitor-tester",body:{draft:{
      doi:"10.1000/follow",location:"Independent example",agent:"",excerpt:"Accuracy 99%, sensitivity 80%, specificity 90%.",assumption:"Single evaluation sample with a common threshold.",proof:{method:"accuracyRange",inputs:[80,90,0],operator:"=",reported:"99"}
    }}}});
    assert.equal(submit.status(),200);
    const community="/monitoring?view=method&case=C-"+(await submit.json()).number;
    await visit(community);
    await page.evaluate(()=>sessionStorage.setItem("pubbug_prefill_comment",JSON.stringify({doi:"10.1000/follow",body:"An earlier paper-level draft"})));
    await result.getByText("Report what you found").click();
    await result.locator("select").selectOption("Unclear");
    await result.locator("textarea").fill("Independent example needs the exact evaluation groups.");
    await result.getByRole("button",{name:"Draft a comment"}).click();
    await page.waitForFunction(()=>document.querySelector('[aria-label="Add a comment"]')?.value.includes("Independent example needs"));
    assert.match(await page.evaluate(()=>sessionStorage.getItem("pubbug_prefill_comment")),/earlier paper-level draft/);
    await page.locator("#discussion").getByRole("button",{name:"Comment",exact:true}).click();
    await page.locator("#discussion article").filter({hasText:"Independent example needs"}).first().waitFor();
    await visit(community);
    await page.getByText("Reported · Unclear").waitFor();
    await page.route("**/api/lookup",route=>route.fulfill({json:{count:1,results:[{query:"10.1000/sample",doi:"10.1000/sample",title:"Sample",paperUrl:"/paper/10.1000/sample",communityChecked:true,retractionChecked:true,retracted:false,findings:[],findingsCount:0,commentsCount:0,authorResponsesCount:0}],flaggedCount:0,retractedCount:0}}));
    await visit("/screen");
    await page.getByText("Try sample library").click();
    await page.getByRole("button",{name:/Monitor 1 reference/}).click();
    await page.getByText(/Waiting for the first successful lookup/).waitFor();
    await visit("/monitoring?view=mine");
    await page.getByRole("button",{name:"Stop daily checks"}).click();
    await page.getByRole("button",{name:"Stop and remove list"}).click();
    await page.getByText("Monitor my references",{exact:true}).last().waitFor();
    assert.equal((await (await page.request.get(base+"/api/account")).json()).library,null);
    await page.setViewportSize({width:1280,height:920});
    await visit("/monitoring?view=health");
    await page.getByText(/4 of 4 test examples/).waitFor();
    const method = page.locator(".mon-methods a").first();
    const name = await method.locator("span").first().innerText();
    await method.click();
    await page.locator("#register").filter({hasText:name}).waitFor();
    await page.getByRole("link",{name:"Show all cases",exact:true}).click();
    await page.locator("#register").filter({hasText:"Case register"}).waitFor();
    console.log("Monitoring draft, report, reference scheduling, removal and coverage passed.");
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
