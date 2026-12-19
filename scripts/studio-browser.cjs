const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 840 },
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36",
    });
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => console.error(e.message));
    page.on("console", (e) => {
      if (e.type() === "error") console.error(e.text().slice(0, 200));
    });
    await page.setContent("<h1>Table 1</h1><p>3 of 8 (75.0%)</p>");
    const buffer = await page.pdf();
    await page.goto(process.env.PUBBUG_LIVE === "1" ? "https://pubbug.org/studio" : "http://127.0.0.1:3974/studio", {
      waitUntil: "networkidle",
    });
    const launcher = page.getByRole("heading", { name: "Start a paper audit" });
    await launcher.waitFor();
    assert.equal(await page.locator(".companion-downloads").count(), 0);
    await page.getByRole("button", {name: "Companion setup"}).click();
    const setup = page.locator(".companion-downloads a").first();
    assert.equal(await setup.getAttribute("href"), "https://github.com/dnncha/pubbug/releases/download/windows-v1.1.0/PubBug-Setup.exe");
    await page.getByText(/Unknown publisher/).waitFor();
    assert.equal(await page.getByRole("link", {name:/Download for Mac/}).getAttribute("href"), "https://github.com/dnncha/pubbug/releases/download/companion-v1.1.0/PubBug-Companion.dmg");
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).first().click();
    const popup = page.waitForEvent("popup");
    await click("Connect agents");
    const bridge = await popup;
    await bridge.getByText("Connect this tab").click();
    await page.getByText("Reconnect", { exact: true }).waitFor();
    await page
      .locator("input[type=file]")
      .setInputFiles({
        name: "Example.pdf",
        mimeType: "application/pdf",
        buffer,
      });
    await page
      .getByText("Run audit", { exact: true })
      .waitFor()
      .catch(async (e) => {
        console.error(await page.locator("body").innerText());
        throw e;
      });
    await click("Run audit");
    await page.getByText("Arithmetic reproduced").waitFor();
    await page.locator(".studio-controls select").selectOption("claude");
    await click("Blind review");
    await page.getByText("Arithmetic reproduced").nth(1).waitFor();
    await click("Challenge findings");
    await page.getByText("Arithmetic reproduced").nth(2).waitFor();
    await click("Review findings");
    assert.ok(await page.getByRole("button", { name: "Review for submission" }).isDisabled());
    await click("Retain");
    await click("Review for submission");
    await page.getByText("Build a reproducible report").waitFor();
    assert.equal(await page.getByLabel("Reported value").inputValue(), "75.0");
    await page.getByRole("tab", { name: /^Checks/ }).click();
    await page.getByRole("button", { name: "Locate", exact: true }).first().click();
    await page.locator("mark.studio-mark-active").waitFor();
    await page.getByRole("button", { name: "Run both agents independently" }).click();
    await page.getByRole("tab", { name: /Codex blind/ }).waitFor();
    await page.getByRole("tab", { name: /Claude blind/ }).waitFor();
    await page.getByText("Arithmetic reproduced").first().waitFor();
    const composer = page.locator(".studio-thread-pane textarea").first();
    await composer.fill("Check group totals");
    await page.getByRole("tab", { name: /Claude blind/ }).click();
    assert.equal(await composer.inputValue(), "");
    assert.equal(await page.locator(".studio-controls select").inputValue(), "claude");
    await page.getByRole("tab", { name: /Codex blind/ }).click();
    assert.equal(await composer.inputValue(), "Check group totals");
    assert.equal(await page.locator(".studio-controls select").inputValue(), "codex");
    await page.getByRole("tab", { name: /Findings/ }).click();
    await page.getByText("Matched in both blind reviews").waitFor();
    await page.locator(".compare-reports summary").click();
    await page.getByText("Same passage and calculation in both").first().waitFor();
    await page.locator(".compare-reports summary").click();
    await click("Explained");
    assert.ok(await page.locator(".studio-inspector").getByRole("button", { name: "Review for submission" }).isDisabled());
    await click("Retain");
    await page.getByText("Copy retained evidence").waitFor();
    await page.getByRole("button", { name: "New audit" }).click();
    await page.getByRole("button", { name: /Feng et al/ }).click();
    await page.locator(".paper-heading").getByText(/Figure 1G source data/).waitFor();
    assert.match(await composer.inputValue(), /Compare C with E/);
    await click("Run audit");
    await click("Restore request");
    assert.match(await composer.inputValue(), /Compare C with E/);
    await click("Dismiss");
    await page.reload({ waitUntil: "networkidle" });
    await page.setViewportSize({ width: 390, height: 850 });
    await page
      .locator(".studio-sessions button")
      .filter({ hasText: "Example.pdf" })
      .click();
    await page.getByRole("tab", {name: /Agent Thread/}).click();
    await page.getByText("Arithmetic reproduced").nth(2).waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.getByRole("tab", { name: /Paper & Forensics/ }).click();
    await page.getByRole("tab", { name: /Findings/ }).click();
    await page.getByText("Copy retained evidence").waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log(
      "PDF, pairing, parallel dual-blind, forensics, paper highlight, blind matches, retained evidence, comparison, thread isolation, source workbook, request recovery, reload and mobile layout passed",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
