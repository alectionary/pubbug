const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.PUBBUG_API_URL || "https://pubbug.org";

async function checkOpenResult(page) {
  await page.goto(base + "/standard", { waitUntil: "networkidle" });
  const picture = page.getByAltText(/Each square stands for one experiment/);
  assert.ok(await picture.evaluate(image => image.complete && image.naturalWidth > 0));
  assert.equal(await page.locator("main input:visible").count(), 0);
  await page.getByRole("heading", { name: "Get the specification, code and examples" }).waitFor();
  const kitDownload = page.waitForEvent("download");
  await page.getByRole("link", {name: "Download the kit"}).click();
  const kit = await kitDownload;
  assert.equal(kit.suggestedFilename(), "open-result-0.1.zip");
  const { unzipSync, strFromU8 } = require("fflate");
  const files = unzipSync(require("node:fs").readFileSync(await kit.path()));
  assert.equal(JSON.parse(strFromU8(files["open-result-0.1/example.json"])).format, "open-result/0.1");
  await page.getByRole("heading", {name: /Does smiling/}).waitFor();
  await page.getByRole("button", {name: "Try a larger result"}).click();
  await page.getByText(/Now the average could reach/).waitFor();
  await page.getByRole("button", {name: "Published estimates"}).click();
  await page.getByText(/Even the largest difference falls short/).waitFor();
  const revisions = page.locator("#revisions");
  await revisions.getByText("Trace the example").click();
  await revisions.getByText("Revisit · half").waitFor();
  assert.equal(await revisions.getByText("No revision flag · first-gap").count(), 2);
  const saving = page.waitForEvent("download");
  await revisions.getByText("Save revision report").click();
  const report = JSON.parse(require("node:fs").readFileSync(await (await saving).path(), "utf8"));
  assert.equal(report.previous.sha256, report.dependent.pins[0].sha256);
  assert.deepEqual(report.revised.claims.filter(c => c.revisit).map(c => c.id), ["largest", "weighting"]);
  assert.deepEqual(report.dependent.claims.filter(c => c.revisit).map(c => c.id), ["largest", "half"]);
  assert.equal(report.dependent.claims.find(c => c.id === "largest").status, "match");
  await revisions.getByText("Compare your own revisions").click();
  const upload = (name, file) => revisions.locator('[name="' + name + '"]').setInputFiles({
    name: file, mimeType: "application/json", buffer: Buffer.from(files["open-result-0.1/" + file])
  });
  await upload("before", "example.json");
  assert.equal(await revisions.getByText("Save revision report").count(), 0);
  await upload("after", "example.json");
  await revisions.getByText("Compare files").click();
  await revisions.getByText(/Broken revision link/).waitFor();
  await upload("after", "simulation.json");
  await revisions.getByText("Compare files").click();
  await revisions.getByText("Revisit · weighting").waitFor();
  assert.equal(await revisions.getByText("Revisit · half").count(), 0);
  await page.getByText("Write a result or check a saved file").click();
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
  for (let step = 1; step <= 4; step++) {
    await page.getByText("Step " + step + " of 4").waitFor();
    const fields = page.locator("#write fieldset:visible input");
    for (const field of await fields.all()) {
      await field.fill(await field.getAttribute("type") === "url" ? "https://example.org/observation" : "Example");
    }
    if (step < 4) await page.getByRole("button", {name: "Continue"}).click();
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
      await finding.getByRole("link",{name:"Sources",exact:true}).click();
      await page.locator("#act-finding-heading").waitFor();
      const source = page.locator(".case-rail");
      await source.getByText("Follow updates",{exact:true}).click();
      await source.getByRole("button",{name:"+ This case",exact:true}).click();
      await source.getByText("✓ This case").waitFor();
      await page.goBack({waitUntil:"networkidle"});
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
      await page.getByText("Give a question to Codex, Claude, Gemini, or Grok Build").click();
      await page.getByRole("button",{name:"Copy review instructions"}).click();
      await page.waitForFunction(async () => (await navigator.clipboard.readText()).includes("/second-reading/BSN-P-20055E30"));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await checkOpenResult(page);
      await page.getByRole("link", {name:"Try changing one number"}).click();
      await page.getByText("13 out of 21 ≈ 61.9%").waitFor();
      assert.equal(await page.locator("main [data-counted=true]").count(), 13);
      await page.getByRole("button", {name:"Try 12 instead of 13"}).click();
      await page.getByText("12 out of 21 ≈ 57.1%").waitFor();
      await page.getByText(/The paper still says 62%/).waitFor();
      assert.equal(await page.locator("main [data-counted=true]").count(), 12);
      await page.getByRole("button", {name:"Restore the published count"}).click();
      await page.getByText("13 out of 21 ≈ 61.9%").waitFor();
      assert.equal(await page.locator("#papers").isVisible(), true);
      await page.getByRole("heading", {name:"How we tested the checker on 42 papers"}).waitFor();
      await page.getByText("34 of 42", {exact: true}).waitFor();
      await page.getByText("42 of 42", {exact: true}).waitFor();
      await page.locator("#rerun").waitFor();
      await page.getByLabel("Choose a calculation").selectOption("BSN-P-36F657D3");
      const workbook = page.getByLabel("Original workbook");
      await workbook.setInputFiles({name:"changed.xlsx", mimeType:"application/octet-stream", buffer:Buffer.from("different")});
      await page.getByText(/Workbook fingerprint differs/).waitFor();
      await page.getByLabel("Choose a calculation").selectOption("SOCIAL");
      await page.getByText(/The numbers agree after rounding/).waitFor();
      await page.getByLabel(/Reported value/).fill("61");
      await page.getByText(/The numbers differ even after rounding/).waitFor();
      await page.getByRole("button", {name:"Restore published value"}).click();
      await page.getByText(/The numbers agree after rounding/).waitFor();
      await page.getByLabel("Paste a sentence or abstract").fill("More than 9 out of 10 (94%).");
      await page.getByText(/This wording gives an estimate/).waitFor();
      assert.equal(await page.getByRole("button", {name:"Add the source and save"}).count(), 0);
      await page.getByLabel("Paste a sentence or abstract").fill("38 out of 53 (71.6%).");
      await page.getByText(/extra digits were dropped/).waitFor();
      await page.getByRole("button", {name:"Try a sample sentence"}).click();
      await page.getByText(/Agrees after rounding/).waitFor();
      await page.getByText(/The percentage differs/).waitFor();
      await page.getByRole("button", {name:"Add the source and save"}).first().click();
      assert.equal(await page.locator('#author input[name="input1"]').inputValue(), "21");
      const entry = page.locator("#author form");
      const next = entry.getByRole("button", {name:"Continue"});
      await next.click();
      await entry.getByRole("button", {name:"Back"}).click();
      assert.equal(await entry.locator('input[name="input0"]').inputValue(), "13");
      assert.equal(await entry.locator('input[name="reported"]').inputValue(), "62");
      for (const group of [
        {url:"https://example.org/study",credit:"Example team",locator:"Table 1"},
        {statement:"13 of 21",question:"Do these agree?",scope:"A sample of 21",assumption:"Unweighted counts",change:"A revised denominator"},
        {author:"Reader",address:"https://example.org/check"}
      ]) {
        await next.click();
        for (const [key, value] of Object.entries(group)) await entry.locator('input[name="'+key+'"]').fill(value);
      }
      await page.getByRole("button", {name:"Check and prepare files"}).click();
      await page.getByText(/The numbers agree under these assumptions/).waitFor();
      const saved = page.waitForEvent("download");
      await page.getByRole("link", {name:"Save comparison"}).click();
      const savedPath = await (await saved).path();
      await entry.getByRole("button", {name:"Back"}).click();
      await entry.locator('input[name="scope"]').fill("21 studies");
      assert.equal(await page.getByText(/The numbers agree under these assumptions/).count(),0);
      await page.getByText("Open a saved calculation").click();
      await page.getByLabel("Printed comparison JSON").setInputFiles(savedPath);
      await page.getByText(/The numbers agree under these assumptions/).waitFor();
      await page.getByRole("link", {name:"Get the tests"}).click();
      const trialDownload = page.waitForEvent("download");
      await page.getByRole("link", {name:"Download the trial kit"}).click();
      assert.equal((await trialDownload).suggestedFilename(), "open-result-trial-0.2.zip");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.goto(base + "/standard/trial#BSN-P-36F657D3", {waitUntil:"networkidle"});
      await page.locator("#BSN-P-36F657D3").getByRole("link", {name:"Read the paper"}).waitFor();
      assert.equal(await page.locator("#papers details").count(), 0);
      for (const [kind, total] of [["xlsx", 21], ["print", 20], ["pdf", 1], ["control", 3]]) {
        const group = page.locator("#papers #" + kind);
        if (total > 8) {
          const previous = group.getByRole("button", { name: "Previous", exact: true });
          while (await previous.isEnabled()) await previous.click();
        }
        const seen = new Set();
        for (let offset = 0; offset < total; offset += 8) {
          if (offset > 0) await group.getByRole("button", { name: "Next", exact: true }).click();
          if (total > 8) await group.getByRole("status").filter({hasText: (offset + 1) + "–"}).waitFor();
          for (const item of await group.locator("article").evaluateAll(articles => articles.map(article => article.id))) seen.add(item);
        }
        assert.equal(seen.size, total);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.close();
      console.log("Workbench comparison round trip passed", width);
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
