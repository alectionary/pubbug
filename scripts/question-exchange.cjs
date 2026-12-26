const assert = require("node:assert/strict");

module.exports = async function exchange(page, base, root, post, width) {
  assert.equal(base, "http://127.0.0.1:3973");
  assert.equal(process.env.PUBBUG_STORE_KEY, "isolated-test");
  const reader = await page.context().browser().newPage({viewport: page.viewportSize()});
  try {
    await reader.setExtraHTTPHeaders({"x-real-ip":"192.0.2."+(width === 390 ? 94 : 95)});
    await post.getByRole("button",{name:"Follow replies",exact:true}).click();
    await post.getByRole("button",{name:"Following replies",exact:true}).waitFor();
    await post.getByRole("button",{name:"Share with a colleague"}).click();
    const message = await post.getByLabel("Invitation message").inputValue();
    const url = new URL(message.split("\n").at(-1));
    assert.equal(url.origin,"https://pubbug.org");
    assert.match(url.pathname,/^\/records\/\d+$/);
    await reader.goto(base+"/discussions?view=unanswered");
    const link = reader.locator("article h2 a").filter({hasText:root});
    await link.waitFor();
    assert.equal(await link.getAttribute("href"),url.pathname);
    assert.ok(await reader.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
    await reader.goto(base+url.pathname+url.search,{waitUntil:"networkidle"});
    assert.equal(await reader.locator("h1").first().innerText(),root);
    const feed = await reader.getByRole("link",{name:"Thread RSS"}).getAttribute("href");
    assert.equal(feed,url.pathname+"/feed.xml");
    const actions = await reader.locator("#paper-details > a").evaluateAll(anchors =>
      anchors.map(anchor => {
        const { top, bottom, height } = anchor.getBoundingClientRect();
        return { top, bottom, height };
      }));
    assert.ok(actions.length >= 2);
    assert.ok(actions.every((link,i) => link.height >= 44 && (!i || link.top >= actions[i-1].bottom)));
    const header = reader.locator("[data-reader]");
    assert.equal(await header.getByText(root,{exact:true}).count(),1);
    await header.getByRole("button",{name:"Follow replies",exact:true}).click();
    await header.getByRole("link",{name:"See replies"}).waitFor();
    assert.equal(await header.locator('a[href$="/feed.xml"]').count(),1);
    assert.ok(await reader.evaluate(()=>Boolean(document.querySelector("#discussion").compareDocumentPosition(document.querySelector("#record-files")) & Node.DOCUMENT_POSITION_FOLLOWING)));
    await reader.getByRole("link",{name:"Reply to this post"}).click();
    const composer = reader.locator("#compose-comment");
    const reply = "Table 5 gives the total for all rows, including the final group. " + width;
    await composer.getByLabel("Add a comment").fill(reply);
    await composer.getByLabel("PubBug name").fill("second-reader-"+width);
    await composer.getByLabel("Password",{exact:true}).fill("only-for-isolated-test");
    await composer.getByRole("button",{name:"Create account"}).click();
    await composer.getByRole("button",{name:"Post reply",exact:true}).click();
    await reader.locator("#discussion article").getByText(reply,{exact:true}).waitFor();
    await reader.goto(base+"/discussions?view=active");
    await reader.locator("article").filter({hasText:root}).getByText(reply,{exact:true}).waitFor();
    await reader.goto(base+"/discussions?view=unanswered");
    assert.equal(await link.count(),0);
    await page.bringToFront();
    await page.goto(base+"/me#questions");
    const questions = page.locator("#questions");
    await questions.getByText(reply,{exact:true}).waitFor().catch(async error=>{
      console.error("Followed questions",await questions.innerText(),await page.evaluate(()=>document.visibilityState));
      throw error;
    });
    await page.locator("#questions").getByText("New reply",{exact:true}).first().waitFor();
    assert.equal(await questions.getByRole("link",{name:/RSS for discussion/}).getAttribute("href"),feed);
    const rss = await reader.request.get(base+feed);
    assert.equal(rss.status(),200);
    assert.match(rss.headers()["content-type"],/application\/rss\+xml/);
    const xml = await rss.text();
    assert.ok(xml.includes(root) && xml.includes(reply));
    console.log(width,"public question, distinct reader reply, filters, local alert and thread RSS passed");
  } finally {
    await reader.close();
  }
};
