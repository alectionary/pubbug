const assert = require("node:assert/strict");

module.exports = async function checkValidatorReady(browser, base) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  const scripts = Promise.withResolvers();
  await page.route("**/_next/static/**", async route => {
    if (route.request().resourceType() === "script") await scripts.promise;
    await route.continue();
  });
  const more = page.getByRole("button", { name: "One more comfortable patient" });
  const fewer = page.getByRole("button", { name: "One fewer comfortable patient" });
  const sample = page.getByRole("button", { name: "Try a published example" });
  const id = page.locator("#paper-id");
  try {
    await page.goto(base + "/validate", { waitUntil: "commit" });
    await more.waitFor();
    assert.deepEqual(await Promise.all([more, fewer, sample, id].map(control => control.isDisabled())), [true, true, true, true]);
    scripts.resolve();
    await more.click();
    await page.locator(".audit-library output").getByText("100.0%", { exact: true }).waitFor();
    assert.equal(await more.isDisabled(), true);
    await fewer.click();
    await page.locator(".audit-library output").getByText("98.1%", { exact: true }).waitFor();
    assert.equal(await sample.isEnabled(), true);
    assert.equal(await id.isEnabled(), true);
    console.log("The paper checker accepts the first click after a delayed script load");
  } finally {
    scripts.resolve();
    await page.unrouteAll({ behavior: "wait" });
    await page.close();
  }
};
