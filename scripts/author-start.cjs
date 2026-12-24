const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { zipSync, strToU8 } = require("fflate");
const base = process.env.PUBBUG_API_URL || "http://127.0.0.1:3974";

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.setDefaultTimeout(15000);
      const issues = [];
      page.on("pageerror", e => issues.push(e.message));
      page.on("dialog", dialog => dialog.accept());
      const fit = async name => {
        await page.evaluate(() => document.fonts.ready);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
        if (process.env.AUTHOR_SHOTS) console.log("AUTHOR" + name + width + " " + (await page.screenshot({ type: "jpeg", quality: 68 })).toString("base64"));
      };
      await page.setContent("<p>PRIVATE-MANUSCRIPT</p><p style='break-before:page'>3 of 8 (37.5%) returned.</p>");
      const pdf = await page.pdf();
      const docx = zipSync({ "word/document.xml": strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>PRIVATE-MANUSCRIPT</w:t></w:r></w:p><w:p><w:r><w:t>3 of 8 (75.0%) returned.</w:t></w:r></w:p><w:p><w:r><w:t>2 of 8 (25.0%) returned.</w:t></w:r></w:p><w:p><w:r><w:t>A one-sided test gave z = 1.96, p = .050.</w:t></w:r></w:p></w:body></w:document>') });
      await page.goto(base, { waitUntil: "networkidle" });
      await fit("home");
      page.on("request", r => {
        if ((r.url() + (r.postData() || "")).includes("PRIVATE-MANUSCRIPT") || r.method() === "POST") issues.push(r.url());
      });
      const button = name => page.getByRole("button", {name, exact:true});
      const report = page.getByRole("region", {name:"Manuscript checks"});
      await page.getByLabel("Choose manuscript", {exact:true}).setInputFiles({ name: "PRIVATE-MANUSCRIPT.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from(docx) });
      await report.waitFor();
      await fit("review");
      assert.match(await report.innerText(), /3 ÷ 8 × 100 ≈ 37.5%/);
      await report.getByRole("button", {name:/1 Passed/}).click();
      assert.match(await report.innerText(), /25% from the counts/);
      await report.getByRole("button", {name:/1 Inconclusive/}).click();
      assert.match(await report.innerText(), /different test/);
      await report.getByRole("button", {name:/1 To review/}).click();
      await button("Edit this passage in a new draft").click();
      const editor = page.getByLabel("Manuscript text", {exact:true});
      assert.equal(await editor.evaluate(el => el.value.slice(el.selectionStart,el.selectionEnd)), "3 of 8 (75.0%)");
      await editor.fill((await editor.inputValue()).replace("75.0%", "37.5%"));
      await button("Check numbers and wording on this device").click();
      await report.getByText("Compared with draft 1").waitFor();
      assert.equal(await report.count(), 1);
      assert.match(await report.innerText(), /1 no longer flagged/);
      await report.getByRole("button", {name:/2 Passed/}).waitFor();
      await fit("recheck");
      const save = page.waitForEvent("download");
      await button("Download review").click();
      const html = require("node:fs").readFileSync(await (await save).path(), "utf8");
      assert.match(html, /2 passed · 1 inconclusive/);
      await page.getByLabel("Revised manuscript file").setInputFiles({name:"PRIVATE-MANUSCRIPT.pdf",mimeType:"application/pdf",buffer:pdf});
      await report.getByText("Compared with draft 2").waitFor();
      assert.match(await report.innerText(), /Page 2/);
      await button("Clear review").click();
      await button("Back to PubBug").click();
      await button("Try a sample manuscript").click();
      await report.getByRole("button", {name:/1 Passed/}).waitFor();
      await button("Try in a new draft").click();
      assert.match(await editor.inputValue(), /3 of 8 \(37\.5%\)/);
      await button("Check numbers and wording on this device").click();
      await report.getByRole("button", {name:/2 Passed/}).waitFor();
      await button("Clear review").click();
      await button("Back to PubBug").click();
      await button("Paste text").click();
      await editor.fill("PRIVATE-MANUSCRIPT no figures here.");
      await button("Check numbers and wording on this device").click();
      await page.getByRole("heading", { name: "No calculations matched the local checks" }).waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem("pubbug.private.review.1")),null);
      assert.deepEqual(issues, []);
      console.log("Private Word, edit, comparison, download, PDF and example passed at", width);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
