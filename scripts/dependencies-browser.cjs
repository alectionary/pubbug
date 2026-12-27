const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL || "https://pubbug.org";

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [390, 1280, 320]) {
      const page = await browser.newPage({
        viewport: { width, height: 900 },
        colorScheme: width === 320 ? "dark" : "light",
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const fit = async () =>
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), page.url());
      const search = async (value) => {
        await page.locator(".dep-search input").fill(value);
        await page.locator(".dep-search button").click();
      };
      await page.goto(base + "/dependencies", { timeout: 90000 });
      await page.locator(".dep-answer").waitFor();
      await page.evaluate(() => document.fonts.ready);
      if (process.env.DEP_CAPTURE)
        console.log(
          "image" + width + " " + (await page.screenshot({ type: "jpeg", quality: 80, caret: "initial" })).toString("base64"),
        );
      await fit();
      const result = page.locator(".dep-compare");
      console.log(width, await result.innerText());
      assert.match(await result.innerText(), /Without Willey 1988/);
      const values = page.locator(".dep-line strong");
      assert.ok(Number(await values.first().innerText()) > Number(await values.last().innerText()));
      await page.locator(".dep-picker summary").click();
      await page.locator(".dep-filter input").fill("Ayers");
      await page.locator(".dep-list button").first().click();
      await result.getByText(/Without Ayers/).waitFor();
      assert.ok(Number(await values.first().innerText()) < Number(await values.last().innerText()));
      assert.ok(await result.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight));
      await page.locator(".dep-values summary").click();
      await page.getByRole("button", { name: "Change values" }).click();
      await page.getByLabel("Standard error", { exact: true }).fill("0");
      await result.getByText(/Check the values/).waitFor();
      await fit();
      await search("https://pmc.ncbi.nlm.nih.gov/articles/PMC5435166/");
      await page.getByText("Results you can test").waitFor();
      await page.locator('a[href="/dependencies?row=language-326"]').first().click();
      await page.getByText(/Recalculate from means/).click();
      await page.getByText(/S1 Table/).waitFor();
      await page.getByLabel("First mean").fill("5100");
      await page.getByRole("button", { name: "Apply to group" }).click();
      await result.getByText("With your edit").waitFor();
      await fit();
      await search("diabetes");
      await page.locator(".dep article h3 a").first().click();
      await page.getByText("Open citation map").waitFor();
      await fit();
      assert.deepEqual(errors, []);
      console.log("Passed", width, page.url());
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
