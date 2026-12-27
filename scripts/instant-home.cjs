const assert = require("node:assert/strict");

async function instantHome(page, width) {
  const pattern=/\/api\/(?:discover|scans)\?/;
  const pending=Promise.withResolvers();
  await page.route(pattern,async route=>{
    await pending.promise;
    await route.abort().catch(()=>{});
  });
  const input=page.getByRole("searchbox",{name:"Find a paper"});
  try {
    const samples=[];
    for (const [query,target] of [
      ["corrections plastic",'[aria-label="Matching evidence"] a[href^="/cases/PB-001"]'],
      ["that study about black plastic kitchen utensils",'[aria-label="Related studies"] a[href*="143319"]'],
      ["Fabian Theis scanpy",'#papers article a[href*="s13059-017-1382-0"]'],
      ["Xia immunogenecity 2021",'#papers article a[href*="30831-8"]'],
      ["table handwashing",'[aria-label="Matching evidence"] a[href*="#observation-"]'],
    ]) {
      const elapsed=await input.evaluate(async(el,args)=>{
        const descriptor=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value");
        const start=performance.now();
        descriptor.set.call(el,args.query);
        el.dispatchEvent(new Event("input",{bubbles:true}));
        while (!document.querySelector(args.target)?.getClientRects().length) {
          if (performance.now()-start>5000) throw Error(args.query+" missing with remote requests held");
          await new Promise(resolve=>requestAnimationFrame(resolve));
        }
        await new Promise(resolve=>requestAnimationFrame(resolve));
        return Math.round(performance.now()-start);
      },{query,target});
      samples.push([query,elapsed]);
    }
    console.log("Input to matching frame with discovery and scan requests paused",width,JSON.stringify(samples));
  } finally {
    await input.fill("");
    pending.resolve();
    await page.unroute(pattern);
  }
  const stories=page.locator("article[data-finding-version]");
  const paths=()=>stories.locator("h3 a").evaluateAll(links=>links.map(a=>a.pathname));
  const before=await paths();
  assert.equal(before.length,6);
  await page.getByRole("button",{name:"Show different findings"}).click();
  const after=await paths();
  assert.equal(after.length,6);
  assert.ok(after.every(path=>!before.includes(path)),JSON.stringify({before,after}));
  await page.getByRole("button",{name:"Latest",exact:true}).click();
  await stories.first().getByText(/Finding · \d{4}-/).waitFor();
  await page.getByRole("button",{name:"Impact",exact:true}).click();
  await stories.first().getByText("High impact",{exact:true}).waitFor();
  await page.getByRole("button",{name:"For you",exact:true}).click();
  await page.getByRole("button",{name:"Reset read history"}).click();
  assert.deepEqual(await paths(),before);
  console.log("Fresh and reset batches",width,JSON.stringify({before,after}));
}

module.exports={instantHome};
