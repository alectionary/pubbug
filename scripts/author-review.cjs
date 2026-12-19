const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL || "http://127.0.0.1:3974";
(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.setDefaultTimeout(7500);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const requests = [];
      page.on("request", (r) => {
        if ((r.postData() || "").includes("PRIVATE-TRIAL"))
          requests.push(r.url());
      });
      const btn = (name) => page.getByRole("button", { name, exact: true });
      const fit = async () =>
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          "horizontal overflow at " + width,
        );
      const capture = async (name) => {
        if (process.env.REVIEW_SHOTS)
          console.log(
            "SHOT" +
              name +
              width +
              " " +
              (await page.screenshot({ type: "jpeg", quality: 58 })).toString(
                "base64",
              ),
          );
      };
      await page.goto(base + "/author-review", { waitUntil: "networkidle" });
      await capture("start");
      await fit();
      await btn("Explore a sample review").click();
      await page.locator("output").waitFor();
      await fit();
      await capture("reading");
      await page.getByRole("slider").press("End");
      assert.match(await page.locator("output").innerText(), /16.67/);
      await page.getByText("Review suggested edit", { exact: true }).click();
      await btn("Accept edit").click();
      await page.getByLabel("Assigned to").fill("Alex");
      const download = page.waitForEvent("download");
      await btn("Save private history").click();
      const file = await (await download).path();
      await btn("Start draft 2 from latest review").click();
      assert.match(
        await page.getByLabel("Manuscript text").inputValue(),
        /Among pupils tested/,
      );
      await page.getByLabel("Manuscript files").setInputFiles([
        {
          name: "revision.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("Revised trial data."),
        },
        {
          name: "new.csv",
          mimeType: "text/csv",
          buffer: Buffer.from("new,counts"),
        },
      ]);
      await page.getByText(/new.csv/).waitFor();
      assert.equal(await page.getByText(/Attendance log/).count(), 0);
      await btn("Check numbers and wording on this device").click();
      await page.getByText("Since draft 1").waitFor();
      page.on("dialog", (d) => d.accept());
      await btn("Clear review").click();
      await page
        .getByLabel("Resume from a private history file")
        .setInputFiles(file);
      assert.equal(await page.getByLabel("Assigned to").inputValue(), "Alex");
      await btn("Clear review").click();
      await btn("Paste text").click();
      const quote = "PRIVATE-TRIAL 3 of 8 (75.0%)";
      await page.getByLabel("Manuscript text").fill(quote);
      await btn("Check numbers and wording on this device").click();
      await page
        .getByText(/1 local check/)
        .first()
        .waitFor();
      assert.deepEqual(requests, []);
      await btn("Start draft 2 from latest review").click();
      await btn("OpenAI API").click();
      await page.getByLabel(/API key/).fill("test-only");
      assert.ok(await btn("Send files for a study summary").isDisabled());
      await page.getByRole("checkbox", { name: /I can share/ }).check();
      await page.route("https://api.openai.com/**", async (route) => {
        const prompt = route.request().postDataJSON().messages[0].content;
        const reply = prompt.includes("Reconstruct the study before")
          ? {
              question: "Study?",
              design: "Design",
              result: "Result",
              conclusion: "Conclusion",
              assumptions: "Assumptions",
            }
          : prompt.includes("Adjudicate the independent reports")
            ? {
                letter: "Check the denominator.",
                limitations: "No raw data",
                issues: [
                  {
                    priority: "Analysis",
                    title: "Count discrepancy",
                    impact: "The rate may change",
                    action: "Check table",
                    defense: "Possible weights",
                    edit: "",
                    evidence: [{ file: 0, quote }],
                  },
                ],
                comparisons: [
                  {
                    index: 0,
                    status: "Still open",
                    reason: "The same numbers remain.",
                  },
                ],
              }
            : prompt.includes("Reconsider this specific")
              ? {
                  decision: "Uncertain",
                  answer: "Need raw counts",
                  file: 0,
                  quote,
                }
              : "Independent reading";
        await route.fulfill({
          json: { choices: [{ message: { content: JSON.stringify(reply) } }] },
        });
      });
      await btn("Send files for a study summary").click();
      await page.getByLabel("Research question").fill("Corrected question");
      await btn("Confirm summary and run review").click();
      await page.getByText("Check the denominator.").waitFor();
      assert.equal(await page.getByText("Since draft 1").count(), 1);
      const reason = page.getByText("The same numbers remain.");
      assert.equal(await reason.isVisible(), false);
      await page.getByText("Since draft 1").click();
      await page.getByText("Still open", { exact: true }).click();
      await reason.waitFor();
      await page.getByText("Since draft 1").click();
      await fit();
      await page.getByText("Challenge this concern").click();
      await page.getByLabel(/Where did you/).fill("Weighted?");
      await page.getByText("Connect a reviewer for challenges").click();
      await page.getByRole("checkbox", { name: /I can share/ }).check();
      await btn("Send for reassessment").click();
      await page.getByText("Uncertain", { exact: true }).waitFor();
      assert.equal(requests.length, 10);
      assert.ok(
        requests.every(
          (url) => url === "https://api.openai.com/v1/chat/completions",
        ),
      );
      assert.deepEqual(errors, []);
      console.log("Author review passed at", width);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
