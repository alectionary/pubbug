const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.PUBBUG_API_URL || "https://pubbug.org";

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ permissions: ["clipboard-read", "clipboard-write"], viewport: { width, height: 860 } });
      page.setDefaultTimeout(10000);
      await page.goto(base + "/workbench#PB-003", { waitUntil: "networkidle" });
      const field = page.getByLabel("Group size");
      const result = page.locator(".scenario");
      await field.fill("286");
      await result.getByText(/Consistent/).waitFor();
      await page.getByText("Copy comparison link").click();
      await page.waitForFunction(async () => (await navigator.clipboard.readText()).includes("?inputs="));
      const link = new URL(await page.evaluate(() => navigator.clipboard.readText()));
      await page.goto(base + "/workbench#PB-003?inputs=invalid", { waitUntil: "networkidle" });
      await page.getByText(/Invalid comparison/).waitFor();
      await result.getByText(/Discrepancy/).waitFor();
      await page.goto(base + link.pathname + link.hash);
      await page.reload({ waitUntil: "networkidle" });
      await page.getByText(/Shared comparison loaded/).waitFor();
      assert.equal(await field.inputValue(), "286");
      await result.getByText(/Consistent/).waitFor();
      const download = page.waitForEvent("download");
      await page.getByText("Export comparison").click();
      const path = await (await download).path();
      await page.getByText("Reset", { exact: true }).click();
      await result.getByText(/Discrepancy/).waitFor();
      await page.locator('input[type="file"]').setInputFiles(path);
      await page.getByText(/Comparison loaded/).waitFor();
      assert.equal(await field.inputValue(), "286");
      await result.getByText(/Consistent/).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.close();
      console.log("Workbench comparison round trip passed", width);
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
