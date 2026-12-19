const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL || "http://127.0.0.1:3974";

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      page.setDefaultTimeout(12000);
      await page.setContent('<p>PRIVATE-TEST 3 of 8 (75.0%)</p><p style="break-before:page">2 of 8 (25.0%)</p>');
      const buffer = await page.pdf();
      await page.goto(base, { waitUntil: "networkidle" });
      await page.locator("nav .nav-more summary").click();
      await page.getByRole("link",{name:"Check a private draft",exact:true}).click();
      await page.waitForLoadState("networkidle");
      await page.getByText("Nothing you check here is published.").waitFor();
      const requests = [];
      page.on("request", r => requests.push(r.url() + (r.postData() || "")));
      await page.getByText("Try an example", {exact:true}).click();
      await page.getByText("2 flags to review").waitFor();
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.getByText("Copy draft and review instructions").click();
      await page.getByText("Copied", { exact: true }).waitFor();
      const prompt = await page.evaluate(() => navigator.clipboard.readText());
      const reviewId = JSON.parse(prompt.split("Return ONLY")[1].split("\n\n")[1]).reviewId;
      assert.ok(reviewId && prompt.includes("3 of 8 (75.0%)"));
      const reply = page.getByLabel("Agent’s JSON reply");
      const agentResult = {
        reviewId, summary: "Check the response rate.", verdict: "issues_found",
        mathFindings: [{
          location: "Results", excerpt: "3 of 8 (75.0%)", assumption: "Direct ratio.",
          proof: { method: "percent", inputs: [3, 8], operator: "=", reported: "75.0%" },
        }],
        qualitativeFindings: [],
      };
      await reply.fill(JSON.stringify({ ...agentResult, reviewId: "another-draft" }));
      await page.getByText("Check agent reply").click();
      await page.getByText(/Use the complete JSON reply/).waitFor();
      await reply.fill(JSON.stringify(agentResult));
      await page.getByText("Check agent reply").click();
      await page.getByText("Reproduced math issues (1)").waitFor();
      const input = page.getByLabel("Results excerpt");
      await input.fill("PRIVATE-TEST no numbers");
      assert.equal(await page.locator('[aria-label="Private results"]').count(), 0);
      assert.equal(await reply.count(), 0);
      assert.equal(await page.locator('[aria-label="Private AI audit results"]').count(), 0);
      await page.getByText("Check locally").click();
      await page.getByText("No flags or matching calculations found").waitFor();
      page.on("dialog", dialog => dialog.accept());
      await page.locator("input[type=file]").setInputFiles({ name: "PRIVATE-TEST.pdf", mimeType: "application/pdf", buffer });
      await page.getByText("Page 1 · Percentage").waitFor();
      await page.getByText("Matching calculations (1)").click();
      await page.getByText("Page 2 · Percentage").waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.getByText("Review notes and manual checks").click();
      await page.getByLabel("Methods, controls and exclusions").fill("PRIVATE-TEST notes");
      const question = page.getByLabel("Optional focus question");
      await question.fill("PRIVATE-TEST why?");
      await page.getByRole("tab", { name: /Your own AI/ }).click();
      const send = page.getByRole("button", { name: /Run private AI review/ });
      assert.ok(await send.isDisabled());
      await page.getByLabel(/I agree to send draft text/).check();
      await question.fill("PRIVATE-TEST revised question");
      assert.ok(await send.isDisabled());
      const download = page.waitForEvent("download");
      await page.getByText("Download review").click();
      const report = require("node:fs").readFileSync(await (await download).path(),"utf8");
      assert.match(report, /PRIVATE-TEST notes/);
      assert.match(report, /37\.5/);
      assert.ok(requests.every(r => !r.includes("PRIVATE-TEST") && !r.includes("/api/") && !r.includes("3976")));
      assert.ok(await page.evaluate(() => !JSON.stringify([localStorage, sessionStorage]).includes("PRIVATE-TEST")));
      await page.getByRole("button", { name: "Clear all", exact: true }).click();
      assert.equal(await question.inputValue(), "");
      assert.equal(await page.getByRole("button", { name: "Undo", exact: true }).count(), 0);
      assert.equal(await page.getByLabel("Methods, controls and exclusions").inputValue(), "");
      assert.equal(await page.locator('[aria-label="Private results"]').count(), 0);
      console.log(width, "private manuscript passed");
      await page.close();
    }
  } finally {
    await browser.close();
  }
})();
