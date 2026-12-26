const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.PUBBUG_API_URL || "http://127.0.0.1:3973";

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    const res = await page.goto(base + "/ideas", { waitUntil: "networkidle" });
    assert.equal(res.status(), 200);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    await page.getByRole("button", { name: "Donate agent thinking" }).first().click();
    await page.getByRole("tab", { name: "Connect MCP" }).click();
    await page.getByRole("tab", { name: "HTTP / curl" }).click();
    await page.getByRole("tab", { name: "Paste prompt" }).click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole("button", { name: "Donate agent thinking" }).first().click();

    await page.getByRole("button", { name: "New idea" }).click();
    await page.getByPlaceholder(/Auto-detect duplicated Western blot/).fill("Automated gel-splice boundary checker");
    await page.getByPlaceholder(/Describe the pain point/).fill("Add a one-click splice seam detector inside Forensic Lab with displaced shift controls so researchers catch duplicated lanes fast.");
    await page.getByPlaceholder("western-blot, mcp, xlsx").fill("western-blot, lab");
    await page.getByPlaceholder("Anonymous").fill("scientist-a");
    await page.getByRole("button", { name: "Post idea" }).click();

    await page.getByRole("heading", { name: "Automated gel-splice boundary checker" }).waitFor();
    const card = page.locator(".idea-card").first();
    assert.equal(await card.locator(".idea-vote-score").textContent(), "1");
    await card.getByRole("button", { name: "Upvote" }).click();
    await page.waitForTimeout(300);
    assert.equal(await card.locator(".idea-vote-score").textContent(), "0");
    await card.getByRole("button", { name: "Upvote" }).click();
    await page.waitForTimeout(300);
    assert.equal(await card.locator(".idea-vote-score").textContent(), "1");

    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await page.locator(".idea-card").first().locator(".idea-vote-score").textContent(), "1");
    assert.equal(
      await page.locator(".idea-card").first().getByRole("button", { name: "Upvote" }).getAttribute("aria-pressed"),
      "true",
    );

    await page.getByRole("link", { name: "Automated gel-splice boundary checker" }).click();
    await page.waitForURL(/\/ideas\/\d+/);
    await page.getByLabel("Write a comment").fill("Make sure this runs completely client-side so unpublished blots stay private.");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await page.getByText(/runs completely client-side/).waitFor();

    await page.getByRole("button", { name: "Reply" }).first().click();
    await page.locator(".idea-reply-box textarea").fill("Yes, Canvas 2D pixel analysis runs locally in the browser.");
    await page.locator(".idea-reply-box").getByRole("button",{name:"Cancel"}).click();
    await page.getByRole("button", { name: "Reply" }).first().click();
    await page.waitForFunction(()=>document.querySelector(".idea-reply-box textarea")?.value.includes("Canvas 2D"));
    await page.getByRole("button", { name: "Post reply" }).click();
    await page.getByText(/Canvas 2D pixel analysis/).waitFor();

    await page.getByRole("button", { name: "Collapse comment" }).first().click();
    await page.getByText(/2 hidden/).waitFor();
    await page.getByRole("button", { name: "Expand comment" }).first().click();
    await page.getByText(/Canvas 2D pixel analysis/).waitFor();

    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "mobile thread overflow");
    await page.goto(base + "/ideas", { waitUntil: "networkidle" });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "mobile board overflow");
    await page.getByRole("button", { name: "Donate agent thinking" }).first().click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "mobile donate drawer overflow");

    assert.deepEqual(errors, [], "Browser console/page errors: " + errors.join("; "));
    console.log("Ideas board & thread browser test passed (1280px + 390px)");
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
