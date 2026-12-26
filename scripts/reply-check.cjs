const assert = require("node:assert/strict");

module.exports = async function checkPrivateReplay(page, base) {
  assert.equal(base, "http://127.0.0.1:3973");
  const marker = "DRAFT-IN-THIS-TAB-ONLY";
  const leaks = [];
  function watch(request) {
    if ([request.url(), request.postData(), JSON.stringify(request.headers())].some(value => value?.includes(marker))) {
      leaks.push(request.method());
    }
  }
  page.on("request", watch);
  const recipient = await page.context().browser().newPage({ viewport: page.viewportSize() });
  recipient.on("request", watch);
  try {
    const path = "/cases/ozturk-2020-covid-xray-dimensions";
    await page.goto(base + path, { waitUntil: "domcontentloaded" });
    await page.getByRole("link", { name: "Try a check with a colleague" }).click();
    const check = page.locator("#try-check");
    await check.getByText("124 of 125", { exact: true }).waitFor();
    await check.getByRole("button", { name: "Any size except 1,024 × 1,024" }).click();
    await check.getByText("125 of 125", { exact: true }).waitFor();
    const composer = page.locator("#compose-comment");
    const editor = composer.getByLabel("Add a comment");
    await editor.fill(marker);
    await check.getByRole("button", { name: "Attach check to draft" }).click();
    assert.ok((await editor.inputValue()).startsWith(marker));
    assert.match(await editor.inputValue(), /125 of 125/);
    const link = await composer.getByLabel("Source link").inputValue();
    const url = new URL(link);
    assert.equal(url.origin, "https://pubbug.org");
    assert.equal(url.pathname, path);
    assert.equal(url.search, "");
    assert.match(url.hash, /^#reply-check=[a-f0-9]{32}:size$/);
    await composer.getByRole("button", { name: "Ask a colleague privately" }).click();
    const message = await composer.getByLabel("Invitation message").inputValue();
    assert.ok(message.includes(marker));
    assert.ok(message.includes(link));
    assert.ok(message.split(/\s+/).filter(word => word.startsWith("https://")).every(word => !word.includes(marker)));
    await recipient.goto(base + url.pathname + url.hash, { waitUntil: "domcontentloaded" });
    const reopened = recipient.locator("#try-check");
    await reopened.getByText("125 of 125", { exact: true }).waitFor();
    assert.equal(await recipient.locator("#compose-comment").getByLabel("Add a comment").inputValue(), "");
    await reopened.getByRole("button", { name: "Non-square" }).click();
    await reopened.getByText("124 of 125", { exact: true }).waitFor();
    assert.ok(await recipient.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await recipient.goto(base + "/cases/PB-003#try-check", { waitUntil: "domcontentloaded" });
    await reopened.getByRole("textbox", { name: /^Group size/ }).fill("300");
    await reopened.getByText("Possible", { exact: true }).waitFor();
    await reopened.getByRole("button", { name: "Attach check to draft" }).click();
    const numeric = recipient.locator("#compose-comment");
    assert.match(await numeric.getByLabel("Source link").inputValue(), /:300$/);
    assert.match(await numeric.getByLabel("Add a comment").inputValue(), /alternative inputs.*Group size = 300/);
    assert.deepEqual(leaks, []);
  } finally {
    page.off("request", watch);
    await recipient.close();
  }
};
