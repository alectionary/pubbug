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
    console.log("Notes survived reload");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
