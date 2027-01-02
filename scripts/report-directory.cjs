const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.PUBBUG_API_URL || "http://127.0.0.1:3973";
const url = base + "/investigations/rechecks#directory";

async function auditGuide(browser) {
  const page = await browser.newPage({
    viewport: { width: 360, height: 800 },
    javaScriptEnabled: false,
  });
  await page.goto(base + "/great-ai-audit");
  assert.match(await page.title(), /Great AI Audit of Science/);
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), "https://pubbug.org/great-ai-audit");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.locator("#audit-query").fill("PMC11718251");
  await page.locator('form[role="search"] button').click();
  const result = page.locator("#directory ol h3 a");
  await result.waitFor();
  assert.match(await result.innerText(), /Bioinspired self-flowing wood/);
  await result.click();
  await page.locator("#external-reports").waitFor();
  assert.match(await page.locator("#external-reports").innerText(), /80 wood strength values/);
  assert.equal(await page.locator('meta[name="robots"][content*="noindex"]').count(), 0);
  await page.goto(base + "/paper/10.1038%2Fs41467-024-48851-8");
  assert.equal(await page.locator('meta[name="robots"][content*="noindex"]').count(), 0);
  assert.match(await page.locator("#external-reports").innerText(), /median stays the same/);
  await page.close();
}

async function auditGuideInteractive(browser) {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  await page.goto(base + "/great-ai-audit");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.locator("#audit-query").fill("PMC11718251");
  await page.getByText(/Bioinspired self-flowing wood/).first().waitFor();
  await page.getByRole("tab", { name: /Random seed vs\. shifted control/ }).click();
  await page.locator("#proof-panel-seeds").getByText(/59,733 \/ 59,744/).waitFor();
  assert.equal(await page.locator("#recheck-ledger article:visible").count(), 6);
  await page.getByRole("button", { name: /Show all 25 rechecks/ }).click();
  assert.equal(await page.locator("#recheck-ledger article:visible").count(), 25);
  await page.getByRole("button", { name: /Table or math gap/ }).click();
  assert.ok((await page.locator("#recheck-ledger article").count()) >= 10);
  await page.getByRole("tab", { name: /Multi-source overlap/ }).click();
  await page.locator("#landscape-panel-overlaps").getByText(/Papers flagged by all four major automated audits/).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.close();
}

async function offline(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  let calls = 0;
  page.on("request", (req) => {
    if (req.url().includes("/api/report-search")) calls++;
  });
  await page.goto(url);
  const dir = page.locator("#directory");
  await dir.locator('[data-local-search="true"]').waitFor();
  await page.context().setOffline(true);
  const input = dir.getByRole("searchbox");
  for (const q of [
    "wood",
    "PMC11718251",
    "Shi wood",
    "wood chemical treatment",
  ]) {
    await input.evaluate((element) => {
      element.addEventListener(
        "input",
        () => {
          window.searchStart = performance.now();
        },
        { once: true },
      );
    });
    await input.fill(q);
    const elapsed = await page.evaluate(
      (query) =>
        new Promise((resolve, reject) => {
          function check() {
            if (performance.now() - window.searchStart > 10000)
              return reject(new Error("Missing local results"));
            if (
              new URLSearchParams(location.search).get("q") === query &&
              document.querySelector('#directory [aria-busy="false"] ol h3')
            ) {
              requestAnimationFrame(() =>
                resolve(Math.round(performance.now() - window.searchStart)),
              );
            } else requestAnimationFrame(check);
          }
          requestAnimationFrame(check);
        }),
      q,
    );
    console.log("Offline input to visible results", q, elapsed, "ms");
  }
  await input.fill("no-results-9347991");
  await input.fill("https://doi.org/10.1038/S41467-024-55782-X");
  await page.waitForURL(/S41467/);
  await dir.getByText("1 paper", { exact: true }).waitFor();
  await dir
    .getByText(/Bioinspired self-flowing wood/)
    .first()
    .waitFor();
  await dir.getByRole("button", { name: "Filters", exact: true }).click();
  await dir.locator("[name=source]").selectOption("Audit Science");
  await dir.getByText("All 3 reports").waitFor();
  await dir.locator("[name=topic]").selectOption("images");
  await dir.getByText("No papers match this search").waitFor();
  await dir.getByText("Clear all").click();
  await dir.getByRole("link", { name: "Next", exact: true }).click();
  await page.waitForURL(/page=2/);
  await dir.locator('ol[start="16"]').waitFor();
  assert.equal(await dir.locator("ol").getAttribute("start"), "16");
  await page.goBack();
  await dir.locator('ol[start="1"]').waitFor();
  assert.equal(calls, 0);
  await page.close();
}

async function fallback(browser) {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.Worker = undefined;
  });
  await page.goto(url, { waitUntil: "networkidle" });
  const dir = page.locator("#directory");
  const response = page.waitForResponse((r) =>
    r.url().includes("/api/report-search?q=PMC11718251"),
  );
  await dir.getByRole("searchbox").fill("PMC11718251");
  assert.equal((await response).status(), 200);
  await dir.getByText("1 paper", { exact: true }).waitFor();
  await dir
    .getByText(/Bioinspired self-flowing wood/)
    .first()
    .waitFor();
  await page.close();
}

async function auditorWorkbench(browser) {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  await page.goto(base + "/investigations/auditors");
  assert.match(await page.title(), /Central audit index for AI auditors/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.getByRole("button", { name: "Load 5 sample papers" }).click();
  await page.getByRole("button", { name: "Check against central index" }).click();
  await page.locator("#workbench-panel-lookup").getByText(/PubBug paper record/).first().waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.getByRole("tab", { name: /Feed validator/ }).click();
  await page.getByRole("button", { name: "Load sample feed" }).click();
  await page.getByRole("button", { name: "Validate & benchmark feed" }).click();
  await page.locator("#workbench-panel-validate").getByText(/Valid pubbug\.audit-feed\.v1 feed/).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await auditGuide(browser);
    await auditGuideInteractive(browser);
    await auditorWorkbench(browser);
    await offline(browser);
    await fallback(browser);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
