const assert=require("node:assert/strict");
const {chromium}=require("playwright");
const pairs=require("../data/figure7a.json");
const base=process.env.PUBBUG_API_URL;
assert.equal(base,"http://127.0.0.1:3973");
assert.equal(process.env.PUBBUG_STORE_URL,"http://127.0.0.1:3978");
assert.ok(process.env.PUBBUG_DB);
(async()=>{
  const browser=await chromium.launch({args:["--no-sandbox"]});
  try{
    for(const width of [390,1280]){
      const page=await browser.newPage({viewport:{width,height:844}});
      page.setDefaultTimeout(10000);
      await page.goto(base+"/row?via=bunsen",{waitUntil:"networkidle"});
      const index=async()=>Number((await page.locator("h2").filter({hasText:"Figure 7A"}).innerText()).match(/Row (\d+)/)[1])-2;
      const i=await index();
      const [v,w,x]=pairs[i];
      const answer=Number(v===w)+2*Number(w===x);
      const submit=()=>page.getByText("Submit anonymous check").click();
      await page.getByRole("radio").nth((answer+1)%4).check();
      await submit();
      await page.getByRole("alert").waitFor();
      await page.getByRole("radio").nth(answer).check();
      await submit();
      await page.getByText("Your check is counted.").waitFor();
      const data={mode:"compare",index:i,source:"bunsen",answer};
      const post=(data,origin=base)=>page.request.post(base+"/api/row",{data,headers:{origin}});
      assert.equal((await (await post(data)).json()).added,false);
      assert.equal((await post({...data,index:51})).status(),400);
      assert.equal((await post(data,"https://invalid.example")).status(),403);
      await page.getByText("Check another row").click();
      await page.getByRole("radio").first().waitFor();
      assert.notEqual(await index(),i);
      await page.getByText("Check the original workbook").click();
      await page.getByRole("spinbutton").waitFor();
      await page.getByRole("spinbutton").fill(String(pairs[await index()][0]));
      await submit();
      await page.getByText("Your check is counted.").waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      const stats=await (await page.request.get(base+"/api/row?mode=workbook")).json();
      assert.equal(stats.values,null);
      assert.equal(stats.compare,width===390?1:2);
      assert.equal(stats.workbook,stats.compare);
      await page.close();
      console.log("Anonymous comparison, duplicate, workbook and invalid submission passed",width);
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
