const assert = require("node:assert/strict");
const { readdirSync } = require("node:fs");
const { chromium } = require("playwright");

const base = process.env.PUBBUG_API_URL;
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);

function inspectPage() {
  const issues = [];
  if (document.documentElement.scrollWidth > innerWidth + 1) {
    issues.push("page wider than viewport");
  }
  for (const element of document.querySelectorAll("main * , footer * , header *")) {
    if (!(element instanceof HTMLElement) || !element.checkVisibility()) continue;
    const rect = element.getBoundingClientRect();
    if (element.matches(".activity-sources tbody th") && element.scrollWidth > element.clientWidth + 1) {
      issues.push("Activity label overlaps its count: " + element.innerText);
    }
    if (rect.height < 2 || rect.width < 2 || rect.width > 112) continue;
    const text = Array.from(element.childNodes).filter(node => node.nodeType === Node.TEXT_NODE)
      .map(node => node.textContent).join(" ").trim();
    if (text.length < 4) continue;
    const style = getComputedStyle(element);
    const font = parseFloat(style.fontSize);
    if (rect.width > font * 6) continue;
    const range = document.createRange();
    range.selectNodeContents(element);
    const lines = new Set(Array.from(range.getClientRects()).filter(box => box.width && box.height).map(box => Math.round(box.top)));
    const stacked = lines.size >= 3 && text.length / lines.size < 2;
    if ((stacked || (lines.size >= 5 && text.length / lines.size < 7)) && !element.children.length) {
      issues.push(element.tagName + " " + Math.round(rect.width) + "px: " + text.slice(0, 60));
    }
  }
  return issues;
}

async function checkPages() {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const errors = [];
  try {
    const paths = readdirSync("src/app", { recursive: true })
      .filter(file => !file.includes("[") && /(^|\/)page\.tsx$/.test(file))
      .map(file => ("/" + file.replace(/\/?page\.tsx$/, "")));
    paths.push("/cases/PB-001", "/cases/patel-2011-rocket-af-bleeding#case-evidence",
      "/cases/patel-2011-rocket-af-bleeding#verify", "/paper/10.1038/s41586-020-03045-2",
      "/second-reading/BSN-P-934C7723", "/?papers=1", "/?following=1", "/scans?result=flagged",
      "/lab?lens=math", "/lab?lens=sheet", "/lab?lens=spectra", "/validate?mode=pdf", "/validate?mode=text",
      "/patterns?tab=fields");
    const page = await browser.newPage({ viewport: { width: 1324, height: 844 } });
    page.setDefaultTimeout(15000);
    await page.goto(base + "/tools");
    const tools = await page.locator('main a[href^="/tools/"]').evaluateAll(links => links.map(link => link.pathname));
    const routes = new Set([...paths, ...tools]);
    const widths = [1324, 768, 390, 320];
    for (const path of routes) {
      if (path.includes("#")) await page.goto("about:blank");
      const response = await page.goto(base + path, { waitUntil: "load" });
      if (!response.ok()) errors.push(path + " HTTP " + response.status());
      await page.locator("main").waitFor();
      await page.evaluate(() => document.fonts.ready);
      for (const width of widths) {
        await page.setViewportSize({ width, height: 844 });
        await page.emulateMedia({ colorScheme: width === 1324 || width === 320 ? "dark" : "light" });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const issues = await page.evaluate(inspectPage);
        if (issues.length) {
          const failure = { path, width, issues: issues.slice(0, 4) };
          console.error(failure);
          errors.push(failure);
        }
        if (path === "/join") {
          const order = await page.locator(".comparison-grid article").evaluateAll(items => items.map(item => item.getBoundingClientRect().top));
          if (order[0] > order[1]) errors.push(path + " steps out of order at " + width);
        }
        if (path === "/lab") {
          const hiddenTabs = await page.locator('[role="tab"]').evaluateAll(items => items.filter(item => item.getBoundingClientRect().right > innerWidth).map(item => item.innerText));
          if (hiddenTabs.length) errors.push({ path, width, hiddenTabs });
        }
      }
    }
    console.log("Inspected", routes.size, "views at", widths.join(", "), "pixels");
    assert.deepEqual(errors, [], "Unreadable layouts: " + JSON.stringify(errors));
  } finally {
    await browser.close();
  }
}

checkPages().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
