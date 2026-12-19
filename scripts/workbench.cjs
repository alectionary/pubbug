const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.PUBBUG_API_URL || "https://pubbug.org";

async function checkOpenResult(page) {
  await page.goto(base + "/standard", { waitUntil: "networkidle" });
  const kitDownload = page.waitForEvent("download");
  await page.getByRole("link", {name: "Download the kit"}).click();
  const kit = await kitDownload;
  assert.equal(kit.suggestedFilename(), "open-result-0.1.zip");
  const { unzipSync, strFromU8 } = require("fflate");
  const files = unzipSync(require("node:fs").readFileSync(await kit.path()));
  assert.equal(JSON.parse(strFromU8(files["open-result-0.1/example.json"])).format, "open-result/0.1");
  await page.getByRole("button", {name: "Try a hypothetical edit"}).click();
  await page.getByText(/weighting argument needs another look/).waitFor();
  await page.getByRole("button", {name: "Published estimates"}).click();
  await page.getByText(/giving one lab all the weight/).waitFor();
  await page.getByRole("button", {name: "Check JSON"}).click();
  await page.getByRole("button", {name: "Run checks"}).click();
  await page.getByText(/largest .* Calculation matches/).waitFor();
  const graphDownload = page.waitForEvent("download");
  await page.getByRole("button", {name: "Download MIRA graph"}).click();
  assert.equal((await graphDownload).suggestedFilename(), "result.jsonld");
  const editor = page.getByLabel("Open Result JSON");
  await editor.fill("{}");
  await page.getByRole("button", {name: "Run checks"}).click();
  await page.getByText("record needs format").waitFor();
  await page.getByRole("button", {name: "New observation"}).click();
  const fields = page.locator("form:visible fieldset input");
  for (const field of await fields.all()) {
    await field.fill(await field.getAttribute("type") === "url" ? "https://example.org/observation" : "Example");
  }
  await page.getByRole("button", {name: "Check my record"}).click();
  await page.getByText(/finding .* Needs human review/).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ permissions: ["clipboard-read", "clipboard-write"], viewport: { width, height: 860 } });
      page.setDefaultTimeout(10000);
      await page.goto(base + "/workbench#PB-003", { waitUntil: "networkidle" });
      const field = page.getByLabel("Group size");
      const result = page.locator(".scenario");
      await field.fill("286");
      await result.getByText(/Consistent/).waitFor();
      await page.getByText("Copy comparison link").click();
      await page.waitForFunction(async () => (await navigator.clipboard.readText()).includes("?inputs="));
      const link = new URL(await page.evaluate(() => navigator.clipboard.readText()));
      await page.goto(base + "/workbench#PB-003?inputs=invalid", { waitUntil: "networkidle" });
      await page.getByText(/Invalid comparison/).waitFor();
      await result.getByText(/Discrepancy/).waitFor();
      await page.goto(base + link.pathname + link.hash);
      await page.reload({ waitUntil: "networkidle" });
      await page.getByText(/Shared comparison loaded/).waitFor();
      assert.equal(await field.inputValue(), "286");
      await result.getByText(/Consistent/).waitFor();
      const download = page.waitForEvent("download");
      await page.getByText("Export comparison").click();
      const path = await (await download).path();
      await page.getByText("Reset", { exact: true }).click();
      await result.getByText(/Discrepancy/).waitFor();
      await page.locator('input[type="file"]').setInputFiles(path);
      await page.getByText(/Comparison loaded/).waitFor();
      assert.equal(await field.inputValue(), "286");
      await result.getByText(/Consistent/).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.goto(base + "/cases?method=f1Bound");
      await page.getByLabel("Filter by calculation").waitFor();
      await page.locator(".tracker-row").first().getByText(/Mean F1 upper bound/).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const finding = page.locator(".tracker-row").first();
      const casePath = await finding.locator("h3 a").getAttribute("href");
      await finding.getByText("What the check found").click();
      await finding.getByText("Where to look").waitFor();
      await finding.getByText("Follow updates",{exact:true}).click();
      await finding.getByRole("button",{name:"+ This case",exact:true}).click();
      await finding.getByText("✓ This case").waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const exported = page.waitForEvent("download");
      await page.getByRole("button",{name:/Download .*JSON/}).click();
      const rows = JSON.parse(require("node:fs").readFileSync(await (await exported).path(),"utf8")).results;
      assert.equal(new URL(rows[0].url).pathname,casePath);
      assert.ok(rows.every(row=>row.limit && row.finding));
      await page.getByText("Copy search link").click();
      await page.getByText("Link copied",{exact:true}).waitFor();
      await page.goto(base+"/?following=1",{waitUntil:"networkidle"});
      await page.locator('article h3 a[href="'+casePath+'"]').waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.goto(base+"/cases?method=f1Bound");
      await page.getByLabel("Filter by review").selectOption("human");
      await page.waitForURL(/review=human/);
      await page.getByRole("button",{name:"Clear filters"}).click();
      await page.waitForURL(base + "/cases");
      await page.goto(base + "/tools/f1-counts-checker");
      await page.getByRole("button",{name:"Load example"}).click();
      await page.getByRole("button",{name:"Run check"}).click();
      await page.getByText(/Row 2 .*Check discrepancy/).first().waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.goto(base + "/second-reading",{waitUntil:"networkidle"});
      await page.getByLabel("Find a question").fill("BSN-P-20055E30");
      await page.getByText("Give a question to Codex or Claude").click();
      await page.getByRole("button",{name:"Copy review instructions"}).click();
      await page.waitForFunction(async () => (await navigator.clipboard.readText()).includes("/second-reading/BSN-P-20055E30"));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await checkOpenResult(page);
      await page.close();
      console.log("Workbench comparison round trip passed", width);
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
