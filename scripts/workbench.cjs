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
      await page.getByRole("link", { name: /See where it failed/ }).click();
      await page.getByText("34 of 42", {exact: true}).waitFor();
      await page.getByText("42 of 42", {exact: true}).waitFor();
      const workbook = page.getByLabel("Original workbook");
      await workbook.setInputFiles({name:"changed.xlsx", mimeType:"application/octet-stream", buffer:Buffer.from("different")});
      await page.getByText(/Workbook fingerprint differs/).waitFor();
      await page.getByLabel("Choose a calculation").selectOption("SOCIAL");
      await page.getByText(/Compatible at the displayed precision/).waitFor();
      await page.getByLabel(/Reported value/).fill("61");
      await page.getByText(/Outside the range, even allowing/).waitFor();
      await page.getByRole("button", {name:"Restore published value"}).click();
      await page.getByText(/Compatible at the displayed precision/).waitFor();
      await page.getByLabel("Paste a sentence or abstract").fill("More than 9 out of 10 (94%).");
      await page.getByText(/This wording gives a bound/).waitFor();
      assert.equal(await page.getByRole("button", {name:"Use these counts"}).count(), 0);
      await page.getByLabel("Paste a sentence or abstract").fill("38 out of 53 (71.6%).");
      await page.getByText(/extra digits were dropped/).waitFor();
      await page.getByRole("button", {name:"Try a sample sentence"}).click();
      await page.getByText(/Agrees after rounding/).waitFor();
      await page.getByText(/Check the denominator or weighting/).waitFor();
      await page.getByRole("button", {name:"Use these counts"}).first().click();
      assert.equal(await page.locator('#author input[name="input1"]').inputValue(), "21");
      const entry = page.locator("#author form");
      for (const [key, value] of Object.entries({
        input0:"13",input1:"21",reported:"62",url:"https://example.org/study",credit:"Example team",
        locator:"Table 1",statement:"13 of 21",question:"Do these agree?",scope:"A sample of 21",
        assumption:"Unweighted counts",change:"A revised denominator",author:"Reader",address:"https://example.org/check"
      })) await entry.locator('input[name="'+key+'"]').fill(value);
      await page.getByRole("button", {name:"Check and prepare files"}).click();
      await page.getByText(/Compatible under these assumptions/).waitFor();
      const saved = page.waitForEvent("download");
      await page.getByRole("link", {name:"Save comparison"}).click();
      const savedPath = await (await saved).path();
      await entry.locator('input[name="reported"]').fill("61");
      assert.equal(await page.getByText(/Compatible under these assumptions/).count(),0);
      await page.getByText("Recheck a saved 0.2 calculation").click();
      await page.getByLabel("Printed comparison JSON").setInputFiles(savedPath);
      await page.getByText(/Compatible under these assumptions/).waitFor();
      const trialDownload = page.waitForEvent("download");
      await page.getByRole("link", {name:"Download the trial kit"}).click();
      assert.equal((await trialDownload).suggestedFilename(), "open-result-trial-0.2.zip");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.close();
      console.log("Workbench comparison round trip passed", width);
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
