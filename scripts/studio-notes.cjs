const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: {width: 390, height: 844} });
    page.setDefaultTimeout(10000);
    await page.addInitScript(() => {
      window.reads = 0;
      const read = IDBObjectStore.prototype.getAll;
      IDBObjectStore.prototype.getAll = function(...args) {
        window.reads++;
        return read.apply(this, args);
      };
    });
    const click = name => page.getByRole("button", {name, exact:true}).first().click();
    const tab = name => page.getByRole("tab", {name}).click();
    await page.goto((process.env.PUBBUG_API_URL || "http://127.0.0.1:3974") + "/studio", {waitUntil:"networkidle"});
    await click("Paste text / table");
    await page.getByLabel("Paper or table text").fill("Table 1\n3 of 8 (75.0%)\nResults\nGroup A. Group B.");
    await click("Open in Studio");
    await page.locator(".paper-heading").waitFor();
    assert.ok(await page.evaluate(() => {
      const title = document.querySelector(".paper-heading").getBoundingClientRect();
      return title.top >= document.querySelector("header").getBoundingClientRect().bottom && title.bottom < innerHeight;
    }), "New audit must open with the paper title in view");
    await tab(/Paper & Forensics/);
    await click("Pin to Findings");
    const notes = page.getByRole("textbox",{name:/scratchpad/i});
    await notes.waitFor();
    const start = await page.evaluate(() => window.reads);
    const text = "Check denominator";
    await notes.pressSequentially(text);
    await notes.blur();
    await page.waitForFunction(value => new Promise(resolve => {
      const open = indexedDB.open("pubbug-studio");
      open.onsuccess = () => {
        const db = open.result;
        const cursor = db.transaction("papers").objectStore("papers").openCursor();
        cursor.onsuccess = () => {resolve(cursor.result?.value.notes === value); db.close()};
      };
    }), text);
    const extra = await page.evaluate(() => window.reads) - start;
    console.log("Library reads during", text.length, "keystrokes:", extra);
    assert.equal(extra, 0, "Editing one paper should not reread the entire library");
    await page.reload({waitUntil:"networkidle"});
    await page.locator(".session-list button").first().click();
    await tab(/Paper & Forensics/);
    await tab(/Findings/);
    assert.equal(await notes.inputValue(),text);
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function() {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Test storage failure", "QuotaExceededError");
      };
    });
    await notes.fill("Recovered observation");
    await click("Retry save");
    await page.getByText("Saved locally", {exact:true}).waitFor();
    await click("To review 1");
    await click("Retain");
    await page.getByText("All findings reviewed").waitFor();
    await click("Retained 1");
    await page.getByText("Copy retained evidence").waitFor();
    await tab(/^Paper$/);
    await click("Results");
    assert.equal(await page.locator("mark.studio-mark-active").innerText(), "Results");
    const search = page.getByLabel("Search paper text");
    await search.fill("Group");
    await search.press("Enter");
    await page.getByText("2/2", {exact:true}).waitFor();
    await search.press("Shift+Enter");
    await page.getByText("1/2", {exact:true}).waitFor();
    await search.fill("Absent");
    await page.getByText("No matches", {exact:true}).waitFor();
    await search.press("Escape");
    assert.equal(await search.inputValue(), "");
    await page.reload({waitUntil:"networkidle"});
    await page.locator(".session-list button").first().click();
    assert.equal(await notes.inputValue(),"Recovered observation");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log("Notes, retry, filters, exact sections and keyboard navigation passed");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
