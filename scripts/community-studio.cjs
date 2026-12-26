const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const [width, key, path] of [[1280, "PB-015", "cases"], [390, "feng-2024-lacu-xps-shift", "cases"]]) {
      const page = await browser.newPage({
        viewport: { width, height: 900 },
        permissions: ["clipboard-read", "clipboard-write"],
      });
      page.setDefaultTimeout(9000);
      page.on("pageerror", e => console.error(e.message));
      const click = name => page.getByRole("button", { name, exact: true }).first().click();
      const base = process.env.PUBBUG_API_URL || "http://127.0.0.1:3974";
      await page.goto(base + "/studio?check=" + key, { waitUntil: "networkidle" });
      const doi = await page.getByLabel("DOI, PMID or arXiv ID").inputValue();
      assert.match(doi, /^10\./);
      const question = await page.locator(".studio-check h2").innerText();
      const popup = page.waitForEvent("popup");
      await click("Connect agents");
      await (await popup).getByText("Connect this tab").click();
      await page.getByText("Reconnect", { exact: true }).waitFor();
      await click("Paste text / table");
      await page.getByLabel("Paper or table text").fill(doi + " Table 1: 3 of 8 (75.0%)");
      await click("Open in Studio");
      await page.getByText("Use check question").waitFor();
      assert.ok((await page.locator("textarea").evaluateAll(nodes => nodes.map(n => n.value))).some(v => v.includes(question)));
      await click("Run check with Codex + Claude");
      await page.getByText("Review with notes (2)").waitFor();
      await click("Invite a reviewer");
      await page.getByText("Invite copied").waitFor();
      const invite = await page.evaluate(() => navigator.clipboard.readText());
      assert.ok(invite.includes("check=" + key) && !invite.includes("3 of 8") && !invite.includes("Recomputed"));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
      await click("Review with notes (2)");
      await page.locator("#verify #studio-notes:target").getByText("Private Studio notes · 2").waitFor();
      assert.equal(new URL(page.url()).pathname, "/" + path + "/" + key);
      const notes = await page.locator(".check-notes").innerText();
      for (const label of ["Codex", "Claude Code", "Assumes unweighted counts"]) assert.ok(notes.includes(label));
      await click("Clear notes from this form");
      assert.equal(await page.locator(".check-notes").count(), 0);
      await page.locator("#verify:visible #studio-notes:target").waitFor({state:"attached"});
      await page.goto(base + "/studio?check=" + key, { waitUntil: "networkidle" });
      await click("Resume saved check");
      await page.getByText("Review with notes (2)").waitFor();
      await click("New audit");
      await click("Paste text / table");
      await page.getByLabel("Paper or table text").fill("10.1234/other Paper with a different DOI");
      await click("Open in Studio");
      await page.locator(".studio-workspace").waitFor();
      assert.equal(await page.locator(".studio-check").count(), 0);
      await page.close();
      console.log("Community Studio passed", key, width);
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
