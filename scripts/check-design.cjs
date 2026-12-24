const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const origin = process.env.PUBBUG_API_URL || "https://pubbug.org";
(async()=>{
  const browser=await chromium.launch({args:["--no-sandbox"]});
  try {
    for(const width of [390,1280]){
      const page=await browser.newPage({viewport:{width,height:900},colorScheme:width===390?"dark":"light",deviceScaleFactor:width===390?1:0.65});
      page.setDefaultTimeout(12000);
      for(const path of ["/","/lab","/studio","/checks","/supplements","/pcve/PB-003","/workbench","/audit","/community","/start","/join","/weekly","/review","/journal-club","/participation","/moderation","/tools/p-value-checker"]){
        const response=await page.goto(origin+path,{waitUntil:"load"});
        assert.equal(response.status(),200,path);
        await page.evaluate(()=>document.fonts.ready);
        if(path==="/"){
          await page.locator(".example-row").getByText("100.0%",{exact:true}).waitFor();
          await page.locator(".example-row").getByText("98.1%",{exact:true}).waitFor();
          assert.equal(await page.locator(".example button").count(),0);
          if(width===390){
            await page.locator(".nav-more summary").click();
            await page.getByRole("button",{name:"Take part",exact:true}).click();
            await page.locator(".nav-more a[href='/checks']").waitFor();
            await page.locator(".nav-more summary").click();
          }
        }
        if(path==="/studio"){
          await page.getByRole("button",{name:"Companion setup"}).click();
          await page.getByRole("link",{name:/Download for Mac/}).waitFor();
        }
        assert.doesNotMatch(await page.locator("body").innerText(),/100-check challenge|founding contributor|practice check|earn points|weekly puzzle|leaderboard|practice complete|check one row/i);
        const actual=await page.evaluate(()=>document.documentElement.scrollWidth);
        console.log(width,path,actual);
        assert.ok(actual<=width+1,path);
        if(process.env.PUBBUG_CAPTURE && ["/","/studio"].includes(path))console.log("SHOT"+(await page.screenshot({type:"jpeg",quality:58})).toString("base64")+"ENDSHOT");
      }
      await page.close();
    }
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
