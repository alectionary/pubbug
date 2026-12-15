const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
async function run() {
  const dir = path.resolve(".browsertest/unpacked");
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-extensions-except=" + dir,
      "--load-extension=" + dir,
    ],
  });
  try {
    const worker =
      context.serviceWorkers()[0] ||
      (await context.waitForEvent("serviceworker", { timeout: 12000 }));
    const ext = worker.url().split("/")[2];
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    let html = "";
    const calls = [];
    await context.route("https://**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith("https://pubbug.org/")) {
        calls.push(url);
        return route.abort();
      }
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><html>" + html + "</html>",
      });
    });
    const bundledRows = require(path.join(dir, "index.json"));
    assert.ok(bundledRows.some((r) => r.id.startsWith("CHK-")));
    const article = async (url, content) => {
      html = content;
      await page.goto(url);
    };
    const card = page.locator("[data-pubbug]");
    await article(
      "https://pubmed.ncbi.nlm.nih.gov/42344379/",
      "<body>Reference DOI 10.1016/j.chemosphere.2024.143319</body>",
    );
    await card.getByText(/99.7%/).waitFor();
    assert.equal(
      await card.getByRole("link").first().getAttribute("href"),
      "https://pubbug.org/pcve/PB-003",
    );
    await card.getByRole("button").click();
    await card.waitFor({ state: "detached" });
    await article(
      "https://pmc.ncbi.nlm.nih.gov/articles/PMC6059460/table/T2/",
      "<body>Full text</body>",
    );
    await card.getByText(/PB-008/).waitFor();
    await article(
      "https://www.nature.com/articles/multi-meta",
      '<head><meta name="citation_doi" content="10.1055/a-2870-7457"><meta name="dc.identifier" content="10.9999/other"></head><body>Article</body>',
    );
    await card.getByText(/PB-003/).waitFor();
    await worker.evaluate(
      (rows) => chrome.storage.local.set({ rows }),
      bundledRows,
    );
    await article(
      "https://www.nature.com/articles/s41467-024-49308-8",
      '<head><meta name="citation_doi" content="10.1038/s41467-024-49308-8"></head><body>Article</body>',
    );
    await card.getByText(/Open check/).waitFor();
    assert.match(
      (await card.getByRole("link").first().getAttribute("href")) || "",
      /^https:\/\/pubbug\.org\/checks\//,
    );
    await article(
      "https://pubmed.ncbi.nlm.nih.gov/?term=example",
      '<body><article class="full-docsum"><span class="docsum-pmid">39271080</span></article><article class="full-docsum"><span class="docsum-pmid">11111111</span></article></body>',
    );
    await page.getByText(/PubBug · Corrected/).waitFor();
    assert.equal(await page.locator("[data-pubbug-results]").count(), 1);
    await article(
      "https://www.nature.com/articles/test",
      '<head><meta name="citation_doi" content="10.1234/nomatch"></head><body>References 10.1055/a-2870-7457</body>',
    );
    await page.waitForTimeout(500);
    assert.equal(await card.count(), 0);
    await page
      .locator("meta[name=citation_doi]")
      .evaluate(
        (m) => (m.content = "https://doi.org/10.1016/S1473-3099(20)30831-8"),
      );
    await card.getByText(/PB-007/).waitFor();
    await page
      .locator("meta[name=citation_doi]")
      .evaluate((m) => (m.content = "10.1234/other"));
    await card.waitFor({ state: "detached" });
    await worker.evaluate(() =>
      chrome.storage.local.set({
        rows: [
          {
            keys: ["10.1234/other"],
            id: "C-123",
            title: "A new community finding",
            challenged: true,
          },
        ],
      }),
    );
    await card.getByText(/Challenge published/).waitFor();
    assert.equal(
      await card.getByRole("link").first().getAttribute("href"),
      "https://pubbug.org/pcve/C-123",
    );
    const popup = await context.newPage();
    await popup.goto("chrome-extension://" + ext + "/popup.html");
    await page.bringToFront();
    await popup.evaluate(() => show());
    assert.equal(
      await popup.locator("#audit").getAttribute("href"),
      "https://pubbug.org/audit?q=10.1234%2Fother",
    );
    assert.equal(
      await popup.locator("#lab").getAttribute("href"),
      "https://pubbug.org/lab?q=10.1234%2Fother",
    );
    assert.ok(calls.every((url) => url === "https://pubbug.org/api/extension"));
    console.log(
      "Extension ZIP loaded in Chromium. PubMed, PMC, search results, corrected status, citation exclusion, dynamic DOI, storage update, popup and local matching passed.",
    );
  } finally {
    await context.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
