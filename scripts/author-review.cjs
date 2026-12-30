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
      const reviewOutput = page.locator('output:not([aria-label="Unread updates"])');
      await reviewOutput.waitFor();
      await fit();
      await capture("reading");
      await page.getByText("What supports each claim?").click();
      await page.locator("summary").filter({hasText:"1. Tutoring increased"}).click();
      await page.getByText(/Both groups then have/).waitFor();
      await fit();
      await page.getByText("What supports each claim?").click();
      await page.locator("summary").filter({hasText:"Prepare for co-author review"}).click();
      const recordDownload = page.waitForEvent("download");
      await btn("Download co-author record").click();
      assert.equal((await recordDownload).suggestedFilename(),"draft-1-handoff.txt");
      await page.getByRole("slider").press("End");
      assert.match(await reviewOutput.innerText(), /16.67/);
      await page.getByText("Review suggested edit", { exact: true }).click();
      await btn("Accept edit").click();
      await page.getByLabel("Assigned to").fill("Alex");
      const formatted = page.waitForEvent("download");
      await btn("Download review").click();
      const review = await formatted;
      assert.equal(review.suggestedFilename(), "pubbug-review.html");
      const offline = await browser.newPage({
        viewport: { width, height: 900 },
      });
      const outbound = [];
      offline.on("request", (r) => {
        if (/^https?:/.test(r.url())) outbound.push(r.url());
      });
      await offline.setContent(
        require("node:fs").readFileSync(await review.path(), "utf8"),
      );
      assert.match(await offline.locator("body").innerText(), /Alex/);
      assert.match(await offline.locator("body").innerText(), /Accepted edit/);
      await offline.locator(".index a").first().click();
      await offline.locator("#finding-1 .links a").first().click();
      assert.equal(await offline.evaluate(() => location.hash), "#source-1");
      assert.ok(
        await offline.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      assert.deepEqual(outbound, []);
      await offline.close();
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
      const manuscriptTitle =
        "Comparing outcomes after classroom assignment across several cohorts with different baseline characteristics and follow-up periods in a multicentre study";
      await page
        .getByLabel("Manuscript text")
        .fill(manuscriptTitle + "\n" + quote);
      await btn("Dissertation workspace").click();
      const saveText = btn("Save review text in this browser");
      await saveText.waitFor();
      const trackedCount = page.getByText("Tracked local files", { exact: true }).locator("+ span");
      const expectCount = async (count) => {
        await trackedCount.filter({ hasText: new RegExp("^" + count + "$") }).waitFor();
        await btn("Re-scan hashes & scripts").waitFor();
      };
      await expectCount(0);
      await saveText.click();
      await expectCount(1);
      await btn("Reset workspace").click();
      await expectCount(0);
      await btn("Hide workspace").click();
      await btn("Dissertation workspace").click();
      await saveText.waitFor();
      await expectCount(0);
      await btn("Hide workspace").click();
      assert.deepEqual(requests, []);
      await btn("Check numbers and wording on this device").click();
      await page
        .getByText(/1 local check/)
        .first()
        .waitFor();
      await page
        .getByRole("heading", { name: manuscriptTitle, exact: true })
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
          : prompt.includes("Design arithmetic checks")
            ? {
                calculations: [
                  {
                    label: "Observed percentage",
                    method: "percent",
                    values: [3, 8],
                    sources: [{ file: 0, quote }],
                    assumption: "Counts are complete.",
                  },
                  {
                    label: "Proportion remaining",
                    method: "derive",
                    values: [3, 8],
                    sources: [{ file: 0, quote }],
                    assumption: "One record per participant.",
                    work: {
                      inputs: ["Included", "Group size"],
                      steps: [
                        { label: "Remaining", formula: "x2-x1" },
                        { label: "Percent remaining", formula: "100*s1/x2" },
                      ],
                    },
                  },
                ],
              }
            : prompt.includes("Anticipate reviewer questions")
              ? {
                  questions: [
                    {
                      question: "How were cases defined?",
                      why: "Readers need criteria.",
                      prepare: "Bring the definition.",
                      evidence: { file: 0, quote },
                    },
                  ],
                }
              : prompt.includes("Adjudicate the independent reports")
                ? {
                    letter: "Check the denominator.",
                    retain: [1, 2],
                    limitations: "No raw data",
                    issues: [
                      {
                        priority: "Analysis",
                        title: "Count discrepancy",
                        checks: [2],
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
      const reason = page.getByText("The same numbers remain.", {exact:true});
      assert.equal(await reason.isVisible(), false);
      await page.getByText("Since draft 1").click();
      await page.getByText("Still open", { exact: true }).click();
      await reason.waitFor();
      await page.getByText("Since draft 1").click();
      await fit();
      await page.getByText("Check the arithmetic").click();
      await page.getByText("Observed percentage", { exact: true }).click();
      await page
        .getByText("Observed percentage", { exact: true })
        .locator("..")
        .getByText("Try different inputs")
        .click();
      await page.getByLabel("Count", { exact: true }).fill("4");
      await page.getByText(/Scenario · 4 \/ 8 = 50%/).waitFor();
      await btn("Reset inputs").click();
      await page.getByText("Check the arithmetic").click();
      const linked = page
        .locator("details")
        .filter({
          has: page.getByText("How the numbers work", { exact: true }),
        })
        .last();
      await linked.locator("summary").first().click();
      await linked.getByText("62.5", { exact: true }).waitFor();
      await linked.getByText("Try different inputs").click();
      await linked.getByLabel("Included", { exact: true }).fill("4");
      const row = linked.getByRole("row", { name: /Percent remaining/ });
      await row.getByRole("cell", { name: "62.5", exact: true }).waitFor();
      await row.getByRole("cell", { name: "50", exact: true }).waitFor();
      await fit();
      await linked.locator("summary").first().click();
      await page.getByText("Prepare for peer review").click();
      await page.getByText("How were cases defined?").click();
      await page.getByText("Bring the definition.").waitFor();
      await page.getByText("Prepare for peer review").click();
      await page.getByText("Challenge this concern").click();
      await page.getByLabel(/Where did you/).fill("Weighted?");
      await page.getByText("Connect a reviewer for challenges").click();
      await page.getByRole("checkbox", { name: /I can share/ }).check();
      await btn("Send for reassessment").click();
      await page.getByText("Uncertain", { exact: true }).waitFor();
      await page.getByText("After reassessment", { exact: true }).waitFor();
      assert.equal(
        await page.getByText("Check the denominator.").isVisible(),
        false,
      );
      await page.getByText("Save progress on this device").click();
      await btn("Enable local autosave").click();
      await page.getByLabel(/Where did you/).fill("An unfinished reply");
      await page.getByLabel("Assigned to").fill("Morgan");
      const snapshot = () =>
        page.evaluate(() => localStorage.getItem("pubbug.private.review.1"));
      await page.waitForFunction(() =>
        localStorage.getItem("pubbug.private.review.1")?.includes("Morgan"),
      );
      assert.doesNotMatch(
        await snapshot(),
        /test-only|sessionToken|apiKey|consent/,
      );
      await page.reload({ waitUntil: "networkidle" });
      await btn("Resume on this device").click();
      await page.getByText("After reassessment", { exact: true }).waitFor();
      assert.equal(await page.getByLabel("Assigned to").inputValue(), "Morgan");
      assert.equal(
        await page.getByLabel(/Where did you/).inputValue(),
        "An unfinished reply",
      );
      assert.ok(await btn("Send for reassessment").isDisabled());
      await btn("Clear review").click();
      await page.waitForFunction(
        () => !localStorage.getItem("pubbug.private.review.1"),
      );
      await btn("Paste text").click();
      await page.getByLabel("Manuscript text").fill("An unpublished paper");
      await page.getByText("Check a cutoff without sharing raw data").click();
      await page.getByLabel("Local data for summary").setInputFiles({
        name: "local.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("id,score\nPRIVATE-TRIAL,5\nother,6"),
      });
      await page.getByLabel("Score column").selectOption("1");
      await page.getByLabel("Cutoff", { exact: true }).fill("5");
      await page.getByText(/Above 5 · 1\/2/).waitFor();
      await btn("Add only this summary").click();
      await page.getByText(/Local data summary/).waitFor();
      assert.equal(await page.getByText(/PRIVATE-TRIAL/).count(), 0);
      await fit();
      await page.context().route("http://127.0.0.1:3976/**", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: '<button onclick="opener.postMessage({kind: &quot;connected&quot;,transport: &quot;http&quot;,sessionToken:&quot;mock-session&quot;,providers:{codex:true}},&quot;*&quot;)">Approve</button>',
        }),
      );
      const popup = page.waitForEvent("popup");
      await btn("Connect to Companion").click();
      const local = await popup;
      await local.getByRole("button", { name: "Approve" }).click();
      await btn("Pair again").waitFor();
      assert.equal(
        await page.getByRole("checkbox", { name: /I can share/ }).isChecked(),
        false,
      );
      await local.close();
      await btn("Pair again").click();
      assert.equal(requests.length, 12);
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
