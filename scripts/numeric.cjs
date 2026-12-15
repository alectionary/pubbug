const assert=require("node:assert/strict");
const { chromium }=require("playwright");
const spec=require("../data/replays.json").figure7a;
async function main(){
  const base=process.env.PUBBUG_API_URL;
  assert.equal(base,"http://127.0.0.1:3973");
  assert.equal(process.env.PUBBUG_WORKER_KEY,"only-test");
  const browser=await chromium.launch({args:["--no-sandbox"]});
  try {
    const page=await browser.newPage({viewport:{width:390,height:840}});
    page.setDefaultTimeout(12000);
    await page.goto(base+"/checks/williams-2019-cephalopod-pigment-ph-duplication",{waitUntil:"networkidle"});
    const form=page.locator("#numerical");
    await form.locator("summary").click();
    await form.getByLabel(spec.fields[0]).fill("51");
    await form.getByLabel(spec.fields[1]).fill("14");
    await form.getByText(/Your values differ/).waitFor();
    assert.equal(await form.locator("button").count(),0);
    await form.getByLabel(spec.fields[1]).fill("15");
    await form.getByRole("checkbox").check();
    await form.getByLabel("PubBug name").fill("worksheet-reader");
    await form.getByLabel("Password",{exact:true}).fill("only-for-isolated-test");
    await form.getByRole("button",{name:"Create account"}).click();
    await form.getByRole("button",{name:"Submit comment"}).click();
    await form.getByText(/Awaiting moderation/).waitFor();
    const worker=async data=>{
      const r=await fetch("http://127.0.0.1:3978/review-worker",{method:"POST",headers:{authorization:"Bearer only-test"},body:JSON.stringify(data)});
      assert.equal(r.status,200);
      return r.json();
    };
    const {number,lease,body}=await worker({op:"claim"});
    assert.equal(body.comment.body,spec.body);
    const reviews=["Reproducer","Challenger","Editor"].map((role,i)=>({role,model:i===1?"gpt-5.6-terra":"gpt-5.6-luna",verdict:"support",reason:["supported","alternative","scoped"][i]}));
    assert.equal((await worker({op:"finish",number,lease,report:{sha256:spec.sha256,answers:spec.answers,reviews}})).state,"auto");
    await page.goto(base+"/records/"+number);
    await page.getByText("AI reviewed",{exact:true}).waitFor();
    await page.getByText(/AI review ·/).first().click();
    await page.getByText(/Challenger · support/).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.goto(base+"/people/worksheet-reader");
    await page.getByText(/AI reviewed/).first().waitFor();
    console.log("Numerical submission, mismatch, simulated publication, mobile proof and profile passed");
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
