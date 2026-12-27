const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const base = process.env.PUBBUG_API_URL || "http://127.0.0.1:3974";
assert.match(base, /^https?:\/\/127\.0\.0\.1:\d+|^https:\/\/pubbug\.org/);

const VIEWS = [
  { id: "scans", path: "/scans", kind: "explorer" },
  { id: "scans-flagged", path: "/scans?result=flagged", kind: "explorer" },
  { id: "dependencies", path: "/dependencies", kind: "explorer-graph" },
  { id: "dependencies-trace", path: "/dependencies/trace", kind: "explorer-graph" },
  { id: "citations", path: "/citations", kind: "explorer-graph" },
  { id: "directory", path: "/directory", kind: "explorer" },
  { id: "library", path: "/library", kind: "explorer" },
  { id: "library-version", path: "/library/PMC10236811.1", kind: "longform" },
  { id: "library-help", path: "/library/help", kind: "longform" },
  { id: "literature", path: "/literature", kind: "explorer" },
  { id: "map", path: "/map", kind: "graph" },
  { id: "context", path: "/context", kind: "graph" },
  { id: "observations", path: "/observations", kind: "explorer" },
  { id: "monitoring", path: "/monitoring", kind: "graph" },
  { id: "methodology", path: "/methodology", kind: "longform" },
  { id: "standard", path: "/standard", kind: "longform" },
  { id: "standard-trial", path: "/standard/trial", kind: "longform" },
  { id: "right-to-check", path: "/right-to-check", kind: "longform" },
  { id: "privacy", path: "/privacy", kind: "longform" },
];

const CAPTURE_SET = process.env.AUDIT_CAPTURE
  ? new Set(process.env.AUDIT_CAPTURE.split(",").map((s) => s.trim()).filter(Boolean))
  : new Set();

function auditInPage({ kind, mobile: isMobile }) {
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = 1;
  colorCanvas.height = 1;
  const colorCtx = colorCanvas.getContext("2d", { willReadFrequently: true });

  function parseColor(str) {
    if (!str || str === "transparent") return [0, 0, 0, 0];
    const m = /rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\)/.exec(str);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    if (!colorCtx) return null;
    colorCtx.clearRect(0, 0, 1, 1);
    colorCtx.fillStyle = "rgba(0, 0, 0, 0)";
    colorCtx.fillStyle = str;
    colorCtx.fillRect(0, 0, 1, 1);
    const d = colorCtx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  }

  function effectiveBg(el) {
    const chain = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      chain.push(cur);
      cur = cur.parentElement;
    }
    let acc = [255, 255, 255, 1];
    const scheme = getComputedStyle(document.documentElement).colorScheme;
    if (scheme && scheme.includes("dark") && matchMedia("(prefers-color-scheme: dark)").matches) {
      acc = [17, 23, 22, 1];
    }
    for (let i = chain.length - 1; i >= 0; i--) {
      const bg = parseColor(getComputedStyle(chain[i]).backgroundColor);
      if (bg && bg[3] > 0) {
        const a = bg[3];
        acc = [
          bg[0] * a + acc[0] * (1 - a),
          bg[1] * a + acc[1] * (1 - a),
          bg[2] * a + acc[2] * (1 - a),
          1,
        ];
      }
    }
    return acc;
  }



  const main = document.querySelector("main") || document.body;
  const overflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth));
  const layoutIssues = [];
  if (overflowPx > 1) layoutIssues.push("overflow " + overflowPx + "px");

  const stackedEls = [];
  const contrastFails = [];
  const contrastWeak = [];
  const tinyText = [];
  const smallInputs = [];
  const wideProse = [];
  const missingTabular = [];
  const smallTargets = [];
  const missingPressOrTransitionAll = [];
  let checkedContrast = 0;
  let checkedTargets = 0;
  let checkedProse = 0;
  let hasBorderedCard = 0;
  let hasInteractiveControls = 0;

  const h1 = main.querySelector("h1");
  const h1Size = h1 ? parseFloat(getComputedStyle(h1).fontSize) : 0;
  const h2Sizes = Array.from(main.querySelectorAll("h2"))
    .filter((el) => el.checkVisibility())
    .slice(0, 8)
    .map((el) => parseFloat(getComputedStyle(el).fontSize));
  const headingIssues = [];
  if (!h1) headingIssues.push("missing h1");
  else if (h1Size < 24) headingIssues.push("small h1 " + Math.round(h1Size) + "px");
  if (h1Size && h2Sizes.some((sz) => sz > h1Size + 1)) headingIssues.push("h2 larger than h1");

  const allEls = Array.from(main.querySelectorAll("*")).slice(0, 1200);
  for (const el of allEls) {
    if (!(el instanceof HTMLElement) || !el.checkVisibility()) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    const style = getComputedStyle(el);

    if (style.transitionProperty === "all" && parseFloat(style.transitionDuration) > 0) {
      missingPressOrTransitionAll.push(el.tagName + "." + (el.className || "").toString().slice(0, 30));
    }

    const borderW = parseFloat(style.borderTopWidth) + parseFloat(style.borderRightWidth) + parseFloat(style.borderBottomWidth) + parseFloat(style.borderLeftWidth);
    const bgC = parseColor(style.backgroundColor);
    if (borderW >= 4 && rect.width > 120 && rect.height > 40) hasBorderedCard++;
    else if (bgC && bgC[3] > 0.5 && rect.width > 120 && rect.height > 40 && style.borderRadius !== "0px") hasBorderedCard++;

    const tag = el.tagName;
    if (["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(tag)) {
      hasInteractiveControls++;
      const fs = parseFloat(style.fontSize);
      if (isMobile && ["INPUT", "SELECT", "TEXTAREA"].includes(tag) && el.getAttribute("type") !== "hidden" && el.getAttribute("type") !== "checkbox" && el.getAttribute("type") !== "radio" && fs < 15.9) {
        smallInputs.push(tag + " " + fs.toFixed(1) + "px");
      }
    }

    const isInteractive = tag === "BUTTON" || (tag === "A" && rect.height > 0 && rect.width > 0 && !el.closest("p, li, td, blockquote, small, dd")) || tag === "SUMMARY" || tag === "SELECT" || (tag === "INPUT" && el.getAttribute("type") !== "hidden");
    if (isMobile && isInteractive && el.getAttribute("type") !== "checkbox" && el.getAttribute("type") !== "radio") {
      checkedTargets++;
      if (rect.height < 43.5 || rect.width < 28) {
        smallTargets.push(tag + " " + Math.round(rect.width) + "x" + Math.round(rect.height) + " " + (el.innerText || el.getAttribute("aria-label") || "").trim().slice(0, 28));
      }
    }

    if (tag === "P" && el.innerText.trim().length >= 90) {
      checkedProse++;
      const fs = parseFloat(style.fontSize);
      const charsPerLine = rect.width / (fs * 0.5);
      if (charsPerLine > 84 && !el.closest("aside, details, td, th")) {
        wideProse.push(Math.round(charsPerLine) + "ch");
      }
      const lh = parseFloat(style.lineHeight);
      if (!Number.isNaN(lh) && lh / fs < 1.38) {
        headingIssues.push("tight prose lh " + (lh / fs).toFixed(2));
      }
    }

    const directText = Array.from(el.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent || "")
      .join(" ")
      .trim();

    if (directText.length >= 2) {
      const fs = parseFloat(style.fontSize);
      if (fs < 11.8 && tag !== "SUB" && tag !== "SUP") {
        tinyText.push(tag + " " + fs.toFixed(1) + "px " + directText.slice(0, 24));
      }
      if (checkedContrast < 160 && rect.top < 2600 && rect.bottom > 0) {
        const fg = parseColor(style.color);
        if (fg && fg[3] > 0.1) {
          const bg = effectiveBg(el);
          const fgAlpha = fg[3];
          const blended = fgAlpha < 1
            ? [fg[0] * fgAlpha + bg[0] * (1 - fgAlpha), fg[1] * fgAlpha + bg[1] * (1 - fgAlpha), fg[2] * fgAlpha + bg[2] * (1 - fgAlpha), 1]
            : fg;
          const ch1 = [blended[0], blended[1], blended[2]].map((v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
          });
          const ch2 = [bg[0], bg[1], bg[2]].map((v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
          });
          const l1 = 0.2126 * ch1[0] + 0.7152 * ch1[1] + 0.0722 * ch1[2];
          const l2 = 0.2126 * ch2[0] + 0.7152 * ch2[1] + 0.0722 * ch2[2];
          const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          const isLarge = fs >= 24 || (fs >= 18.66 && parseInt(style.fontWeight, 10) >= 700);
          const aa = isLarge ? 3.0 : 4.5;
          const aaPlus = isLarge ? 3.5 : 5.5;
          checkedContrast++;
          if (ratio < aa) {
            contrastFails.push(ratio.toFixed(2) + " " + tag + " " + directText.slice(0, 26));
          } else if (ratio < aaPlus) {
            contrastWeak.push(ratio.toFixed(2) + " " + tag + " " + directText.slice(0, 26));
          }
        }
      }
      if (tag === "TD" || tag === "DD" || el.matches(".count, .stat, strong")) {
        if (/\d/.test(directText) && directText.length <= 16 && !style.fontVariantNumeric.includes("tabular-nums")) {
          missingTabular.push(tag + " " + directText.slice(0, 14));
        }
      }
    }

    if (rect.width <= 112 && directText.length >= 4 && !el.children.length) {
      const fs = parseFloat(style.fontSize);
      if (rect.width <= fs * 6) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const lines = new Set(Array.from(range.getClientRects()).filter((b) => b.width && b.height).map((b) => Math.round(b.top)));
        if ((lines.size >= 3 && directText.length / lines.size < 2) || (lines.size >= 5 && directText.length / lines.size < 7)) {
          stackedEls.push(tag + " " + Math.round(rect.width) + "px " + directText.slice(0, 24));
        }
      }
    }
  }

  let layoutScore = 25;
  if (overflowPx > 1) layoutScore -= Math.min(20, 10 + overflowPx * 0.5);
  layoutScore -= Math.min(10, stackedEls.length * 4);
  if (kind === "longform" || kind === "explorer") {
    if (wideProse.length > 0) layoutScore -= Math.min(5, wideProse.length * 2);
  }
  layoutScore = Math.max(0, Math.round(layoutScore));

  let contrastScore = 25;
  contrastScore -= Math.min(20, contrastFails.length * 4);
  contrastScore -= Math.min(5, Math.floor(contrastWeak.length / 3));
  contrastScore = Math.max(0, Math.round(contrastScore));

  let typeScore = 25;
  typeScore -= Math.min(10, headingIssues.length * 4);
  typeScore -= Math.min(8, tinyText.length * 2);
  typeScore -= Math.min(5, missingTabular.length * 2);
  typeScore -= Math.min(5, wideProse.length * 1.5);
  typeScore = Math.max(0, Math.round(typeScore));

  let craftScore = 25;
  if (isMobile) {
    craftScore -= Math.min(12, smallTargets.length * 1.5);
    craftScore -= Math.min(8, smallInputs.length * 4);
  }
  craftScore -= Math.min(5, missingPressOrTransitionAll.length * 2);
  if (kind !== "longform" && hasInteractiveControls > 0 && hasBorderedCard === 0) {
    craftScore -= 5;
  }
  const hasSearch = Boolean(main.querySelector('input[type="search"], form[role="search"]'));
  const hasNavTabs = Boolean(main.querySelector('[aria-current="page"], [aria-pressed="true"], nav'));
  if ((kind === "explorer" || kind === "explorer-graph") && !hasSearch && location.pathname !== "/directory") {
    craftScore -= 4;
  }
  if (kind === "graph" && !hasNavTabs && hasBorderedCard === 0) {
    craftScore -= 4;
  }
  const hasRawLinkWall = Array.from(main.querySelectorAll("p")).some((p) => p.querySelectorAll("a").length >= 5 && p.innerText.length < 220);
  if (hasRawLinkWall) craftScore -= 3;
  const orphanTopLink = Array.from(main.children).some((el) => {
    if (el.tagName !== "A") return false;
    const h = el.nextElementSibling;
    return Boolean(h && (h.tagName === "H1" || h.querySelector("h1")));
  });
  const looseLinkBar = Array.from(main.querySelectorAll("div, header")).some((el) => {
    if (el.closest("nav")) return false;
    const directLinks = Array.from(el.children).filter((c) => c.tagName === "A");
    return directLinks.length >= 2 && el.children.length === directLinks.length && !el.closest("footer, article, section");
  });
  const h1Top = h1 ? h1.getBoundingClientRect().top : 0;
  if (h1Top > 260) craftScore -= 3;
  if (orphanTopLink) craftScore -= 3;
  if (looseLinkBar) craftScore -= 2;
  if (kind === "explorer" && hasBorderedCard < 1) craftScore -= 3;
  if (kind === "longform" && wideProse.length > 0) craftScore -= 2;
  craftScore = Math.max(0, Math.round(craftScore));

  const total = layoutScore + contrastScore + typeScore + craftScore;
  return {
    total,
    layoutScore,
    contrastScore,
    typeScore,
    craftScore,
    overflowPx,
    h1Size: Math.round(h1Size),
    checkedContrast,
    checkedTargets,
    checkedProse,
    hasBorderedCard,
    issues: {
      layout: layoutIssues.concat(stackedEls).slice(0, 4),
      contrastFails: contrastFails.slice(0, 5),
      contrastWeakCount: contrastWeak.length,
      heading: headingIssues.slice(0, 4),
      tinyText: tinyText.slice(0, 4),
      smallInputs: smallInputs.slice(0, 4),
      smallTargets: smallTargets.slice(0, 6),
      wideProse: wideProse.slice(0, 4),
      missingTabular: missingTabular.slice(0, 4),
      transitionAll: missingPressOrTransitionAll.slice(0, 3),
    },
  };
}

async function run() {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const results = [];
  const errors = [];
  const configs = [
    { width: 1440, height: 900, scheme: "light", label: "1440-light", mobile: false },
    { width: 1440, height: 900, scheme: "dark", label: "1440-dark", mobile: false },
    { width: 768, height: 900, scheme: "light", label: "768-light", mobile: false },
    { width: 768, height: 900, scheme: "dark", label: "768-dark", mobile: false },
    { width: 390, height: 844, scheme: "light", label: "390-light", mobile: true },
    { width: 390, height: 844, scheme: "dark", label: "390-dark", mobile: true },
    { width: 320, height: 844, scheme: "dark", label: "320-dark", mobile: true },
  ];

  try {
    for (const view of VIEWS) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: "light", reducedMotion: "reduce" });
      page.setDefaultTimeout(20000);
      const pageErrors = [];
      page.on("pageerror", (e) => pageErrors.push(e.message));
      const res = await page.goto(base + view.path, { waitUntil: "domcontentloaded", timeout: 45000 });
      await page.locator("main").waitFor({ state: "visible" });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(250);
      const status = res ? res.status() : 0;
      const scores = {};
      for (const cfg of configs) {
        await page.setViewportSize({ width: cfg.width, height: cfg.height });
        await page.emulateMedia({ colorScheme: cfg.scheme, reducedMotion: "reduce" });
        await page.waitForTimeout(220);
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        if (cfg.label === "320-dark") {
          const ov = await page.evaluate(() => Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)));
          scores[cfg.label] = { overflowPx: ov };
          continue;
        }
        const snap = await page.evaluate(auditInPage, {
          kind: view.kind,
          mobile: cfg.mobile,
        });
        scores[cfg.label] = snap;
        const capKey = view.id + ":" + cfg.label;
        if (CAPTURE_SET.has(capKey) || CAPTURE_SET.has("all:" + cfg.label) || (CAPTURE_SET.has("key") && ["1440-light", "390-dark"].includes(cfg.label))) {
          const buf = await page.screenshot({ type: "jpeg", quality: 62 });
          console.log("SHOT " + capKey + " " + buf.toString("base64"));
        }
      }
      const mainConfigs = ["1440-light", "1440-dark", "768-light", "768-dark", "390-light", "390-dark"];
      const avg = Math.round(mainConfigs.reduce((s, k) => s + scores[k].total, 0) / mainConfigs.length);
      const ov320 = scores["320-dark"].overflowPx;
      const adjusted = ov320 > 1 ? Math.max(0, avg - 8) : avg;
      results.push({ id: view.id, path: view.path, status, avg: adjusted, ov320, errors: pageErrors.length, scores });
      if (status !== 200 || pageErrors.length) {
        errors.push({ id: view.id, status, pageErrors });
      }
      console.log(
        "VIEW",
        view.id.padEnd(20),
        "HTTP=" + status,
        "AVG=" + String(adjusted).padStart(3),
        "1440L=" + scores["1440-light"].total,
        "1440D=" + scores["1440-dark"].total,
        "768L=" + scores["768-light"].total,
        "768D=" + scores["768-dark"].total,
        "390L=" + scores["390-light"].total,
        "390D=" + scores["390-dark"].total,
        "OV320=" + ov320,
        "ERR=" + pageErrors.length,
      );
      await page.close();
    }
    const composite = Math.round((results.reduce((s, r) => s + r.avg, 0) / results.length) * 10) / 10;
    const minView = results.reduce((a, b) => (a.avg < b.avg ? a : b));
    console.log("SUMMARY composite=" + composite + " min=" + minView.id + ":" + minView.avg + " below85=" + results.filter((r) => r.avg < 85).length + " errors=" + errors.length);
    for (const r of results) {
      const i1440 = r.scores["1440-light"].issues;
      const i1440d = r.scores["1440-dark"].issues;
      const i390 = r.scores["390-dark"].issues;
      const compact = {};
      if (i1440.layout.length) compact.layoutL = i1440.layout;
      if (i390.layout.length) compact.layoutM = i390.layout;
      if (r.ov320 > 1) compact.ov320 = r.ov320;
      if (i1440.contrastFails.length) compact.cFailL = i1440.contrastFails;
      if (i1440d.contrastFails.length) compact.cFailD = i1440d.contrastFails;
      if (i1440.heading.length) compact.head = i1440.heading;
      if (i1440.tinyText.length) compact.tiny = i1440.tinyText;
      if (i390.smallInputs.length) compact.sInput = i390.smallInputs;
      if (i390.smallTargets.length) compact.sTarget = i390.smallTargets.slice(0, 4);
      if (i1440.wideProse.length) compact.wide = i1440.wideProse;
      if (i1440.missingTabular.length) compact.tab = i1440.missingTabular;
      if (i1440.transitionAll.length) compact.trAll = i1440.transitionAll;
      console.log("DETAIL", r.id, JSON.stringify({ bCard: r.scores["1440-light"].hasBorderedCard, ...compact }));
    }
    if (errors.length) console.log("PAGE_ERRORS", JSON.stringify(errors));
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
