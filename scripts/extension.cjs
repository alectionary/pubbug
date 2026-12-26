const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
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
    const manifest = require(path.join(dir, "manifest.json"));
    assert.deepEqual(manifest.permissions, ["storage", "alarms"]);
    assert.deepEqual(manifest.host_permissions, ["https://pubbug.org/*"]);
    assert.ok(bundledRows.some((r) => r.id.startsWith("CHK-")));
    const article = async (url, content) => {
      html = content;
      await page.goto(url);
    };
    const card = page.locator("[data-pubbug]");
    const ask = card.getByRole("link", { name: /Ask about this paper/ });
    await article(
      "https://pubmed.ncbi.nlm.nih.gov/42344379/",
      "<body>Reference DOI 10.1016/j.chemosphere.2024.143319</body>",
    );
    await card.getByText(/99.7%/).waitFor();
    assert.equal(
      await card.getByRole("link", { name: /Inspect proof/ }).first().getAttribute("href"),
      "https://pubbug.org/pcve/PB-003",
    );
    assert.equal(await ask.getAttribute("href"), "https://pubbug.org/paper/10.1055%2Fa-2870-7457?ask=1#compose-comment");
    await card.getByRole("button", { name: "Dismiss PubBug" }).click();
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
      (await card.getByRole("link", { name: /Investigate open check/ }).first().getAttribute("href")) || "",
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
    const popup = await context.newPage();
    await popup.goto("chrome-extension://" + ext + "/popup.html");
    await popup.locator("#status:not(:empty)").waitFor();
    await page.bringToFront();
    await page.evaluate(() => window.getSelection().selectAllChildren(document.body));
    await popup.evaluate(() => show());
    assert.equal(await card.count(), 0);
    const discuss = popup.locator("#discuss");
    assert.equal(await discuss.isVisible(), true);
    assert.equal(await discuss.getAttribute("href"), "https://pubbug.org/paper/10.1234%2Fnomatch?ask=1#compose-comment");
    assert.match(await discuss.getAttribute("rel"), /noreferrer/);
    assert.equal(await popup.locator("#watch-btn").getAttribute("aria-pressed"), "false");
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
      await card.getByRole("link", { name: /Inspect proof/ }).getAttribute("href"),
      "https://pubbug.org/pcve/C-123",
    );
    await worker.evaluate(() => {
      const comment = { keys: ["10.1234/other"], doi: "10.1234/other", kind: "comment" };
      return chrome.storage.local.set({
        rows: [
          { ...comment, id: "D-98", title: "Automated check", reader: false },
          { ...comment, id: "D-99", title: "Older index entry" },
          { ...comment, id: "D-40", title: "Which table lists the exclusions?", reader: true },
          { ...comment, id: "D-41", title: "Table 2 lists them by site.", replyTo: 40, reader: true },
        ],
      });
    });
    await card.getByText(/Reader reply/).waitFor();
    assert.equal(await ask.getAttribute("href"), "https://pubbug.org/paper/10.1234%2Fother?ask=1#compose-comment");
    assert.match(await card.locator("article").first().textContent(), /Reader reply.*Table 2/);
    await popup.evaluate(() => show());
    const links = popup.locator("#results a");
    assert.equal(await links.first().getAttribute("href"), "https://pubbug.org/paper/10.1234%2Fother#comment-41");
    assert.deepEqual(await links.allTextContents(), [
      "Reader reply · Table 2 lists them by site.",
      "Reader question · Which table lists the exclusions?",
      "Comment · Older index entry",
      "Review activity · Automated check",
    ]);
    assert.equal(
      await popup.locator("#audit").getAttribute("href"),
      "https://pubbug.org/audit?q=10.1234%2Fother",
    );
    assert.equal(
      await popup.locator("#lab").getAttribute("href"),
      "https://pubbug.org/lab?q=10.1234%2Fother",
    );
    await article("https://www.nature.com/articles/no-doi", "<body>Reference DOI 10.1055/a-2870-7457</body>");
    await popup.evaluate(() => show());
    assert.equal(await discuss.isVisible(), false);
    assert.equal(await discuss.getAttribute("href"), null);
    assert.deepEqual(await worker.evaluate(async () => (await chrome.storage.local.get("watched")).watched || []), []);
    assert.ok(calls.every((url) => url === "https://pubbug.org/api/extension"));
    const source = readFileSync("src/app/extension/page.tsx", "utf8");
    const code = source.match(/const askBookmark = String\.raw\x60([^\x60]+)\x60/)[1].replace(/\n\s*/g, "");
    const runBookmark = () => page.evaluate((href) => {
      const a = document.createElement("a");
      a.href = href;
      a.click();
    }, code);
    await article("https://www.zotero.org/example/items/ABC", '<body><a href="https://doi.org/10.1234/Paper(1)">Item</a><p>Private notes</p></body>');
    await page.evaluate(() => {
      window.getSelection().selectAllChildren(document.querySelector("p"));
      window.open = (...args) => { window.opened = args; };
    });
    await runBookmark();
    await page.waitForFunction(() => window.opened);
    assert.deepEqual(await page.evaluate(() => window.opened), [
      "https://pubbug.org/paper/10.1234%2Fpaper(1)?ask=1#compose-comment", "_blank", "noopener,noreferrer",
    ]);
    await page.evaluate(() => {
      const other = document.createElement("a");
      other.href = "https://doi.org/10.1234/other";
      document.body.append(other);
      window.opened = null;
      window.alert = (message) => { window.warning = message; };
    });
    await runBookmark();
    await page.waitForFunction(() => window.warning);
    assert.equal(await page.evaluate(() => window.opened), null);
    console.log(
      "Extension ZIP loaded in Chromium. Paper and search matching, reader replies, unmatched questions, Zotero bookmark, private selection and unchanged permissions passed.",
    );
  } finally {
    await context.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
