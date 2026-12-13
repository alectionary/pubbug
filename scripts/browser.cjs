const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.PUBBUG_API_URL || "https://pubbug.org";
async function main() {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 860 } });
      const errors = [];
      page.setDefaultTimeout(12000);
      page.on("response", async (r) => {
        if (r.url().endsWith("/api/account") && r.status() >= 400)
          console.log("Account response", r.status(), (await r.json()).error);
      });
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
      const local = base === "http://127.0.0.1:3973" && process.env.PUBBUG_DB;
      const handle = "finch-" + width;
      const password = "example-long-passphrase";
      const button = (name) => page.getByRole("button", { name, exact: true });
      const auth = async (name) => {
        await page.getByLabel("PubBug name").fill(handle);
        await page.getByLabel("Password", { exact: true }).fill(password);
        await button(name).click();
      };
      const publish = async () => {
        const entry = await page.getByText(/Received #/).innerText();
        const number = entry.match(/#(\d+)/)[1];
        const visible = async () =>
          await (await page.request.get(base + "/api/community")).json();
        assert.ok(
          !JSON.stringify(await visible()).includes('"number":' + number + ","),
        );
        require("node:child_process").execFileSync(process.execPath, [
          "store/store.mjs",
          "publish",
          number,
        ]);
        assert.ok((await visible()).people.some((p) => p.handle === handle));
      };
      if (local) {
        await auth("Create account");
        await button("Submit verification").click();
        await publish();
      }
      await fit();
      await page.getByText("Change inputs").click();
      await page.waitForLoadState("networkidle");
      if (local) {
        await button("Submit report").click();
        await page.getByText(/Already listed/).waitFor();
        await page
          .getByLabel("Paper DOI or PMID")
          .fill("10.1234/fixture-" + width);
        await button("Submit report").click();
        await publish();
        await page.getByText("Track my contributions").click();
        await page.getByText(/14 points/).waitFor();
        await button("Sign out").click();
        await auth("Sign in");
        await page.getByText(/14 points/).waitFor();
        await page.goto(base + "/contribute?example=PB-003", {
          waitUntil: "networkidle",
        });
      }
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
      if (local) {
        const report = page
          .locator("article")
          .filter({ hasText: "fixture-390" })
          .first();
        await report.getByText("Write a verification or challenge").click();
        await report.getByLabel("What did you find?").selectOption("Challenge");
        await report
          .getByLabel("Independent calculation")
          .fill("Independent calculation with weighting");
        await report
          .getByLabel("Source and assumptions")
          .fill("Table 1, weighted percentages");
        await report.getByText("Submit challenge").click();
        if (width === 390)
          await page.getByText(/Choose another contributor/).waitFor();
        else {
          await publish();
          await page.goto(base + "/people/" + handle, {
            waitUntil: "networkidle",
          });
          await page.getByText(/22 points/).waitFor();
          await fit();
        }
      }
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
