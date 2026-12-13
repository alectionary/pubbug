const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.PUBBUG_API_URL || "https://pubbug.vercel.app";
async function main() {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 860 } });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const fit = async () =>
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          page.url(),
        );
      await page.goto(base, { waitUntil: "networkidle" });
      await fit();
      await page.getByText("Run proof").first().click();
      await page.getByText("98.1 or 100.0", { exact: true }).waitFor();
      await fit();
      await page.getByText("Check source").first().click();
      await page.getByText("Write a verification or challenge").waitFor();
      await page.waitForLoadState("networkidle");
      await page.getByText("Write a verification or challenge").click();
      await page
        .getByLabel("Independent calculation")
        .fill("51 divided by 52 gives 98.1%");
      await page
        .getByLabel("Source and assumptions")
        .fill("Results, unweighted groups");
      const review = new URL(
        await page.getByText("Review draft on GitHub").getAttribute("href"),
      );
      assert.match(review.searchParams.get("body"), /51 divided by 52/);
      await fit();
      await page.getByText("Change inputs").click();
      await page.waitForLoadState("networkidle");
      const draft = page.getByText("Review draft on GitHub");
      const link = new URL(await draft.getAttribute("href"));
      assert.equal(link.hostname, "github.com");
      assert.match(link.searchParams.get("body"), /10.1055\/a-2870-7457/);
      await fit();
      await page.getByLabel("Reported value").fill("100.0");
      assert.match(await page.getByRole("status").innerText(), /Consistent/);
      await page.getByText("Complete report to submit").waitFor();
      await page.goto(base + "/audit", { waitUntil: "networkidle" });
      await page.getByText("Try example text").click();
      await page.getByText("Run checks").click();
      await page.getByText("2 leads to review").waitFor();
      await page.getByText("Inspect calculation").first().click();
      await page.getByText("Build a reproducible report").waitFor();
      await fit();
      await page.goto(base + "/community", { waitUntil: "networkidle" });
      await fit();
      await page.goto(base + "/agents", { waitUntil: "networkidle" });
      await fit();
      assert.deepEqual(errors, []);
      console.log("Passed browser checks at", width);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
