const accountPage = require("./account-page.cjs");
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.PUBBUG_API_URL || "https://pubbug.org";
const local = base==="http://127.0.0.1:3973" && process.env.PUBBUG_DB && process.env.PUBBUG_STORE_URL==="http://127.0.0.1:3978";
const slug = "williams-2019-cephalopod-pigment-ph-duplication";
(async()=>{
  const browser = await chromium.launch({args:["--no-sandbox"]});
  try {
    for (const width of [390,1280]) {
      const page = await browser.newPage({viewport:{width,height:844}});
      if (base === "http://127.0.0.1:3973") await page.setExtraHTTPHeaders({"x-real-ip":"192.0.2.32"});
      page.setDefaultTimeout(15000);
      const visit = async path=>{
        const res = await accountPage(page, base + path);
        assert.equal(res.status(),200,path);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path);
      };
      if (local) await page.addInitScript(()=>Object.defineProperty(navigator,"webdriver",{get:()=>false}));
      await visit("/weekly/"+slug+"?via=club");
      await page.getByRole("heading",{name:"Evidence and discussion",exact:true}).waitFor();
      await page.getByText("Inspect all 51 rows here").click();
      assert.equal(await page.locator("tbody tr").count(),51);
      const answer = "I compared the columns independently and checked the adjacent control. Sample "+width;
      await page.getByText("Still unclear").click();
      await page.getByLabel("Your reasoning").fill(answer);
      assert.equal(await page.getByLabel("Your reasoning").inputValue(),answer);
      await page.getByLabel("Source values or exact passage").fill("Figure 7A, W2 and X2 both read 0.833.");
      await page.getByLabel("PubBug name").waitFor();
      if (local) {
        const handle = "launch-"+width;
        await page.getByLabel("PubBug name").fill(handle);
        await page.getByLabel("Password",{exact:true}).fill("only-for-testing");
        await page.getByText("Create account",{exact:true}).click();
        await page.getByText("Submit comment",{exact:true}).click();
        await page.getByText(/Published #\d+/).waitFor();
        const api = (path,data) => page.request.post(base+"/api/"+path,{headers:{origin:base},data});
        const profile = orcid=>api("account",{op:"profile",as:handle,orcid});
        assert.equal((await profile("0000-0002-1825-0098")).status(),400);
        assert.equal((await profile("0000-0002-1825-0097")).status(),200);
        assert.equal((await (await page.request.get(base+"/api/account")).json()).orcid,"0000-0002-1825-0097");
        assert.equal((await profile("")).status(),200);
        assert.equal((await api("participation",{stage:"draft",source:"club",text:"private"})).status(),400);
        assert.equal((await api("participation",{stage:"submitted",source:"club"})).status(),400);
      }
      const sent=[];
      page.on("request",r=>sent.push(r.url()+(r.postData()||"")));
      const excerpt = "PRIVATE-TEST 3 of 8 (75.0%)";
      const field = page.getByLabel("Results excerpt");
      if (local && width===1280) {
        let resume;
        const ready = new Promise(resolve=>{resume=resolve});
        const defer = async route=>{
          if (route.request().resourceType()==="script") await ready;
          await route.continue();
        };
        await page.route("**/*",defer);
        try {
          await page.goto(base+"/notebook",{waitUntil:"commit"});
          await field.fill(excerpt);
        } finally {
          resume();
        }
        await page.waitForLoadState("networkidle");
        await page.unroute("**/*",defer);
        assert.equal(await field.inputValue(),excerpt);
      } else {
        await visit("/notebook");
        await field.fill(excerpt);
      }
      await page.getByText("Check locally").click();
      await page.getByText(/37\.5/).waitFor();
      await page.getByText("Review notes and manual checks").click();
      await page.getByLabel("Methods, controls and exclusions").fill("PRIVATE-TEST");
      const download = page.waitForEvent("download");
      await page.getByText("Download review").click();
      const path = await (await download).path();
      assert.ok(require("node:fs").readFileSync(path,"utf8").includes("PRIVATE-TEST"));
      assert.ok(sent.every(s=>!s.includes("PRIVATE-TEST")));
      await visit("/join");
      await visit("/participation");
      if (local) {
        const sourceTable = page.locator("table").filter({hasText:"Activity by referral source"});
        const headers = await sourceTable.locator("thead th").allInnerTexts();
        const clubCol = headers.findIndex(h=>h.trim().toLowerCase()==="club") - 1;
        assert.ok(clubCol>=0,"Expected 'club' column in participation table, got "+JSON.stringify(headers));
        for(const label of ["Visited","Started a check","Began evidence","Reached sign-up","Accounts created","Submissions received"]) {
          const n=await sourceTable.getByRole("row").filter({hasText:label}).locator("td").nth(clubCol).innerText();
          assert.ok(Number(n)>=1,label+" "+n);
        }
      }
      await page.close();
      console.log("Launch paths passed", width);
    }
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
