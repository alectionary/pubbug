const accountPage = require("./account-page.cjs");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const base = process.env.PUBBUG_API_URL;
  assert.equal(base,"http://127.0.0.1:3973");
  assert.equal(process.env.PUBBUG_STORE_KEY,"isolated-test");
  const browser = await chromium.launch({args:["--no-sandbox"]});
  try {
    for (const width of [390,1280]) {
      const page = await browser.newPage({viewport:{width,height:844}});
      await page.setExtraHTTPHeaders({"x-real-ip":"192.0.2." + (width === 390 ? 65 : 66)});
      page.setDefaultTimeout(30000);
      page.on("pageerror",error=>console.error("Discussion error",error));
      await page.goto(base + "/cases/PB-007#discussion",{waitUntil:"networkidle"});
      const thread = page.locator("#discussion");
      const editor = thread.getByLabel("Add a comment");
      const root = "Which row? " + width;
      await editor.fill(root);
      await thread.getByRole("button",{name:"Preview",exact:true}).click();
      assert.equal(await thread.locator(".thread-preview .thread-text").innerText(),root);
      await thread.getByRole("button",{name:"Edit draft",exact:true}).click();
      const handle = "thread-reader-" + width;
      await thread.getByLabel("PubBug name").fill(handle);
      await thread.getByLabel("Password",{exact:true}).fill("only-for-isolated-test");
      await thread.getByRole("button",{name:"Create account"}).click();
      await thread.getByRole("button",{name:"Comment",exact:true}).click();
      const post = thread.locator("article").filter({hasText:root});
      await post.waitFor();
      assert.equal(await editor.inputValue(),"");
      await editor.fill("Independent draft");
      await post.getByRole("button",{name:"Reply",exact:true}).click();
      const reply = thread.getByLabel("Reply to @" + handle);
      await reply.fill("Table 5." + width);
      await thread.getByRole("button",{name:"Cancel",exact:true}).click();
      await post.getByRole("button",{name:"Reply",exact:true}).click();
      await page.waitForFunction(n=>document.querySelector('[aria-label^="Reply to @"]')?.value==="Table 5." + n,width);
      await thread.getByRole("button",{name:"Post reply",exact:true}).click();
      await thread.locator(".thread-child").getByText("Table 5." + width,{exact:true}).waitFor();
      assert.equal(await editor.inputValue(),"Independent draft");
      const search = thread.getByLabel("Search comments");
      await search.fill("Table 5." + width);
      await post.getByText("Context",{exact:true}).waitFor();
      await thread.getByText("1 match",{exact:false}).first().waitFor();
      await search.fill("no-results-in-this-thread");
      await thread.getByText("No matching comments",{exact:false}).waitFor();
      await thread.getByText("Clear filters").click();
      await accountPage(page);
      await post.getByText("Hide reply").click();
      assert.equal(await thread.locator(".thread-child").getByText("Table 5." + width,{exact:true}).count(),0);
      await post.getByText("Show reply").click();
      await thread.locator(".thread-child").getByText("Table 5." + width,{exact:true}).first().waitFor();
      assert.equal(await editor.inputValue(),"Independent draft");
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
      await require("./question-exchange.cjs")(page,base,root,post,width);
      await require("./reply-check.cjs")(page,base);
      await page.close();
      console.log(width,"comment, short reply, cancel, drafts, reload and folding passed");
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
