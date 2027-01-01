const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const base = process.env.PUBBUG_API_URL;
  assert.equal(base, "http://127.0.0.1:3973");
  assert.equal(process.env.PUBBUG_STORE_KEY, "isolated-test");
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      await page.setExtraHTTPHeaders({
        "x-real-ip": "192.0.2." + (width === 390 ? 75 : 76),
      });
      page.setDefaultTimeout(30000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));

      let auditCalls = 0;
      await page.route("**/api/audit", (route) => {
        auditCalls++;
        return route.continue();
      });

      await page.goto(base + "/paper/10.1055%2Fa-2870-7457", {
        waitUntil: "domcontentloaded",
      });
      const standing = page.getByRole("region", {
        name: "Paper verification summary",
      });
      await standing.waitFor();
      assert.equal(auditCalls, 0);
      await standing.getByText("Cite verification status").click();
      await standing
        .getByRole("button", { name: "Copy BibTeX annote" })
        .waitFor();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );

      const thread = page.locator("#discussion");
      await thread.getByRole("button", { name: "Verify math" }).click();
      const mathRegion = thread.getByRole("region", {
        name: "Attach verified calculation",
      });
      await mathRegion.waitFor();
      await mathRegion
        .getByRole("button", { name: "Insert verified check into comment" })
        .click();

      const editor = thread.getByLabel("Add a comment");
      const currentVal = await editor.inputValue();
      assert.match(currentVal, /\[PubBug check:/);
      const uniqueText = `Figure and math check ${width}`;
      await editor.fill(currentVal + "\n\n" + uniqueText);

      await thread.getByRole("button", { name: "Attach figure" }).click();
      const figRegion = thread.getByRole("region", {
        name: "Annotate and attach a figure",
      });
      await figRegion.waitFor();

      const pngBytes = await page.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 240;
        c.height = 140;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#e2e8f0";
        ctx.fillRect(0, 0, 240, 140);
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(30, 40, 60, 40);
        ctx.fillRect(150, 40, 60, 40);
        const dataUrl = c.toDataURL("image/png");
        return dataUrl.slice(dataUrl.indexOf(",") + 1);
      });

      await figRegion
        .locator('input[type="file"]')
        .first()
        .setInputFiles({
          name: "blot-panel.png",
          mimeType: "image/png",
          buffer: Buffer.from(pngBytes, "base64"),
        });

      const canvas = figRegion.locator("canvas");
      await canvas.waitFor();
      await figRegion.getByRole("button", { name: "Invert" }).click();
      await figRegion
        .getByLabel(/Contrast/)
        .fill("2")
        .catch(async () => {
          await figRegion.getByLabel(/Contrast/).evaluate((el) => {
            el.value = "2";
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
          });
        });

      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      assert.ok(box && box.width > 40 && box.height > 40);
      await page.mouse.move(box.x + 20, box.y + 20);
      await page.mouse.down();
      await page.mouse.move(box.x + 100, box.y + 80);
      await page.mouse.up();

      await figRegion
        .getByPlaceholder(/Box 1/)
        .fill(`Blot lane comparison ${width}`);

      const handle = `sleuth-${width}`;
      await thread.getByLabel("PubBug name").fill(handle);
      await thread
        .getByLabel("Password", { exact: true })
        .fill("only-for-isolated-test");
      await thread.getByRole("button", { name: "Create account" }).click();
      await thread
        .getByRole("button", { name: "Comment", exact: true })
        .waitFor();

      await figRegion
        .getByRole("button", { name: "Upload & attach figure" })
        .click();
      await thread.getByText("Annotated figure attached").waitFor();

      await thread.getByRole("button", { name: "Comment", exact: true }).click();
      const post = thread.locator("article").filter({ hasText: uniqueText });
      await post.waitFor();

      await post.locator(".thread-proof-card").waitFor();
      await post.locator(".thread-figure img").waitFor();
      await post.getByText(/Inverted/).waitFor();
      await post.getByText(/1 highlight box/).waitFor();

      await post
        .getByRole("button", { name: "Inspect annotated figure full size" })
        .click();
      await post.locator("dialog.thread-lightbox[open]").waitFor();
      await post.getByRole("button", { name: "Close ×" }).click();

      const recordHref = await post
        .locator('a[href^="/records/"]')
        .first()
        .getAttribute("href");
      assert.match(recordHref || "", /^\/records\/\d+$/);

      await page.goto(base + recordHref, { waitUntil: "domcontentloaded" });
      await page.locator(".thread-proof-card").waitFor();
      await page.locator(".thread-figure img").waitFor();
      const h1Text = await page.locator("h1").innerText();
      assert.ok(!h1Text.includes("[PubBug check:"), h1Text);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );

      await page.goto(base + recordHref + "?author=1#compose-comment", {
        waitUntil: "domcontentloaded",
      });
      await page.getByLabel(/Your ORCID iD/).waitFor();

      await page.goto(
        base +
          "/discussions/search?type=figures&q=" +
          encodeURIComponent(`Blot lane comparison ${width}`),
        { waitUntil: "domcontentloaded" },
      );
      const hit = page.locator("main article").filter({ hasText: uniqueText });
      await hit.waitFor();
      await hit.getByText("Annotated figure").waitFor();
      await hit.getByText("Verified math").waitFor();
      const hitTitle = await hit.locator("h2").innerText();
      assert.ok(!hitTitle.includes("[PubBug check:"), hitTitle);

      assert.deepEqual(errors, []);
      await page.close();
      console.log(
        width,
        "standing card, inline verified math, annotated figure upload/lightbox, /records parity, ?author=1 ORCID UX, and /discussions/search figures filter passed",
      );
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
