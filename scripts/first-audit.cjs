const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL || "https://pubbug.org";

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      if (base === "http://127.0.0.1:3973") await page.setExtraHTTPHeaders({"x-real-ip":"192.0.2.31"});
      page.setDefaultTimeout(12000);
      const fit = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.goto(base, { waitUntil: "networkidle" });
      await page.getByText("More tools",{exact:true}).click();
      await page.getByRole("main").getByRole("link",{name:"Try a guided check"}).click();
      await page.waitForURL(base + "/start", { waitUntil: "networkidle" });
      await fit();
      await page.getByText("Inspect the underlying values").click();
      await page.getByRole("slider").press("End");
      await page.getByText(/Spreadsheet row 502/).waitFor();
      await page.getByText("501 of 501 energy gaps").waitFor();
      await page.getByText("Still unclear").click();
      await page.getByText("Use the rows I inspected").click();
      const excerpt = page.getByLabel("Source values or exact passage");
      assert.match(await excerpt.inputValue(), /row 502 .*921.05/);
      const reasoning = "I compared C and E in rows 2 and 502. I could not establish the calibration method. Test " + width;
      await page.getByLabel("Your reasoning").fill(reasoning);
      await page.getByText("Draft saved in this tab").waitFor();
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await page.getByLabel("Your reasoning").inputValue(), reasoning);
      assert.match(await excerpt.inputValue(), /row 502/);
      await fit();
      if (base === "http://127.0.0.1:3973" && process.env.PUBBUG_DB && process.env.PUBBUG_STORE_URL === "http://127.0.0.1:3978") {
        await page.getByLabel("PubBug name").fill("worksheet-" + width);
        await page.getByLabel("Password", { exact: true }).fill("isolated-test-account");
        await page.getByRole("button", { name: "Create account" }).click();
        await page.getByRole("button", { name: "Submit comment" }).click();
        await page.getByText(/Published #\d+/).waitFor();
        const account = await (await page.request.get(base + "/api/account")).json();
        assert.equal(account.entries.length, 1);
        assert.equal(account.entries[0].status, "published");
        assert.equal(account.entries[0].comment.outcome, "Unsure");
        assert.equal(account.entries[0].comment.body, reasoning);
        await page.reload({ waitUntil: "networkidle" });
        assert.equal(await page.getByLabel("Your reasoning").count(), 0);
      } else {
        page.once("dialog", dialog => dialog.accept());
        await page.getByText("Discard draft").click();
        await page.getByLabel("Your reasoning").waitFor({ state: "detached" });
      }
      await page.close();
      console.log("First audit passed", width);
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
