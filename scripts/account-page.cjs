module.exports = async function accountPage(page, url) {
  const signedIn = (await page.context().cookies(url || page.url())).some(c => c.name === "pubbug_has_session" && c.value === "1");
  const options = { waitUntil: signedIn ? "domcontentloaded" : "networkidle" };
  const response = url ? await page.goto(url, options) : await page.reload(options);
  const path = new URL(page.url()).pathname;
  if (signedIn && path !== "/me" && path !== "/notebook") {
    await page.locator('.inbox-alert, output[aria-label="Unread updates"]').first().waitFor({ state: "attached" });
  }
  return response;
};
