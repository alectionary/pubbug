const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const base = (process.env.PUBBUG_API_URL || "http://127.0.0.1:3974").replace(/\/$/, "");
const outDir = path.resolve(process.env.UI_POLISH_OUT || ".browsertest/ui-polish");
const saveShots = process.env.UI_POLISH_SHOTS !== "0";
const emitShots = process.env.UI_POLISH_EMIT_SHOTS === "1";
const tag = process.env.UI_POLISH_TAG || "current";

const views = [
  { path: "/", name: "home", expectStatus: 200 },
  { path: "/cases", name: "cases", expectStatus: 200 },
  { path: "/cases/PB-001", name: "case-pb001", expectStatus: 200 },
  { path: "/scans", name: "scans", expectStatus: 200 },
  { path: "/tools", name: "tools", expectStatus: 200 },
  { path: "/tools/p-value-checker", name: "tool-pvalue", expectStatus: 200 },
  { path: "/definitely-not-a-real-pubbug-page-404", name: "not-found", expectStatus: 404 },
];

const matrix = [
  { id: "desktop-light", width: 1440, height: 900, scheme: "light", shot: true },
  { id: "desktop-dark", width: 1440, height: 900, scheme: "dark", shot: true },
  { id: "tablet-light", width: 768, height: 900, scheme: "light", shot: false },
  { id: "mobile-light", width: 390, height: 844, scheme: "light", shot: true },
  { id: "mobile-dark", width: 390, height: 844, scheme: "dark", shot: true },
];

function clamp(v, lo = 0, hi = 100) {
  return Math.max(lo, Math.min(hi, Math.round(v * 10) / 10));
}

function avg(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

async function auditStylesheetCapabilities(page) {
  return page.evaluate(() => {
    const out = {
      hasRootScrollbar: false,
      hasHoverGated: 0,
      hasReducedMotion: false,
      activeScaleTargets: { button: false, pill: false, nav: false, summary: false },
      hasTransitionAll: 0,
      customEaseUses: 0,
      hasDetailsTransition: false,
      hasSummaryHover: false,
      hasSelectionStyle: false,
      hasFocusVisible: 0,
      hasDarkMode: false,
      hasPrintStyle: false,
      hasTableHover: false,
      hasHrStyle: false,
      hasScrollPadding: false,
      hasElevationToken: false,
      hasHeaderBackdrop: false,
      hasMobileInputRule: false,
      transitionAllSelectors: [],
    };
    const rootStyle = getComputedStyle(document.documentElement);
    if (
      rootStyle.getPropertyValue("--shadow-card").trim() &&
      rootStyle.getPropertyValue("--shadow-pop").trim()
    ) {
      out.hasElevationToken = true;
    }
    const sw = rootStyle.getPropertyValue("scrollbar-width").trim();
    if (sw && sw !== "auto") out.hasRootScrollbar = true;
    const sp = parseFloat(rootStyle.getPropertyValue("scroll-padding-top")) || 0;
    if (sp >= 56) out.hasScrollPadding = true;
    const hdr = document.querySelector("body > header");
    if (hdr) {
      const bf = getComputedStyle(hdr).backdropFilter || "";
      if (bf && bf !== "none") out.hasHeaderBackdrop = true;
    }
    function walk(rules, inHover, inReduced, inDark, inMobile) {
      for (const rule of rules) {
        if (rule.type === CSSRule.MEDIA_RULE) {
          const cond = rule.conditionText || "";
          walk(
            rule.cssRules,
            inHover || /hover:\s*hover/i.test(cond),
            inReduced || /prefers-reduced-motion:\s*reduce/i.test(cond),
            inDark || /prefers-color-scheme:\s*dark/i.test(cond),
            inMobile || /max-width:\s*(4|5|6|7)\d\dpx/i.test(cond),
          );
          if (/prefers-reduced-motion:\s*reduce/i.test(cond)) out.hasReducedMotion = true;
          if (/prefers-color-scheme:\s*dark/i.test(cond)) out.hasDarkMode = true;
          if (/\bprint\b/i.test(cond)) out.hasPrintStyle = true;
          continue;
        }
        if (rule.type === CSSRule.STYLE_RULE) {
          const sel = rule.selectorText || "";
          const css = rule.style.cssText || "";
          if (/^(html|:root|body|\*)\b/i.test(sel.trim()) && (/::-webkit-scrollbar/i.test(sel) || /scrollbar-(width|color)/i.test(css))) {
            out.hasRootScrollbar = true;
          }
          if (/::selection/i.test(sel)) out.hasSelectionStyle = true;
          if (/:focus-visible/i.test(sel)) out.hasFocusVisible += 1;
          if (/:active/i.test(sel) && /scale\(/i.test(css)) {
            if (/button|\.cta/i.test(sel)) out.activeScaleTargets.button = true;
            if (/\.pill-btn/i.test(sel)) out.activeScaleTargets.pill = true;
            if (/nav\s*>\s*a|\.nav-main/i.test(sel)) out.activeScaleTargets.nav = true;
            if (/summary/i.test(sel)) out.activeScaleTargets.summary = true;
          }
          if (inHover && /:hover/i.test(sel)) out.hasHoverGated += 1;
          if (/summary:hover/i.test(sel)) out.hasSummaryHover = true;
          if (/\b(tbody\s+tr|table\s+tr|tr:hover)\b/i.test(sel) && /:hover/i.test(sel)) out.hasTableHover = true;
          if (/(^|,)\s*hr\s*(,|$)/i.test(sel)) out.hasHrStyle = true;
          if (inMobile && /(input|textarea|select)/i.test(sel) && /font-size:\s*(1[6-9]|2\d)px|1rem/i.test(css)) {
            out.hasMobileInputRule = true;
          }
          if (/transition/i.test(css)) {
            const tr = rule.style.transitionProperty || "";
            if (tr === "all" || /(^|,)\s*all\s*(,|$)/.test(tr)) {
              out.hasTransitionAll += 1;
              if (out.transitionAllSelectors.length < 8) out.transitionAllSelectors.push(sel.slice(0, 60));
            }
          }
          if (/cubic-bezier\(0\.23/.test(css) || /var\(--ease/.test(css)) out.customEaseUses += 1;
          if (/details/i.test(sel) && /(animation|transition|opacity|transform)/i.test(css)) {
            out.hasDetailsTransition = true;
          }
        }
      }
    }
    for (const sheet of document.styleSheets) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      walk(rules, false, false, false, false);
    }
    out.totalRules = [...document.styleSheets].reduce((acc, s) => {
      try {
        return acc + (s.cssRules ? s.cssRules.length : 0);
      } catch {
        return acc;
      }
    }, 0);
    return out;
  });
}

function parseRgba(str) {
  if (!str || str === "transparent") return [0, 0, 0, 0];
  const m = str.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  const hex = str.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split("").map(c => c + c).join("") : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
  }
  return null;
}

function blend(fg, bg) {
  const a = fg[3] + bg[3] * (1 - fg[3]);
  if (a <= 0) return [255, 255, 255, 1];
  return [
    (fg[0] * fg[3] + bg[0] * bg[3] * (1 - fg[3])) / a,
    (fg[1] * fg[3] + bg[1] * bg[3] * (1 - fg[3])) / a,
    (fg[2] * fg[3] + bg[2] * bg[3] * (1 - fg[3])) / a,
    a,
  ];
}

function luminance(rgb) {
  const chan = rgb.slice(0, 3).map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
}

function isVisible(el) {
  if (!(el instanceof HTMLElement)) return false;
  if (el.hidden || el.closest(".sr-only")) return false;
  if (typeof el.checkVisibility === "function" && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
    return false;
  }
  const r = el.getBoundingClientRect();
  return r.width >= 2 && r.height >= 2;
}

function evaluatePageMetrics({ width, scheme, sheetCaps }) {
  const fallbackBg = scheme === "dark" ? [14, 19, 18, 1] : [251, 250, 247, 1];
  const { parseRgba: readRgba, blend: blendRgba, luminance: readLum, isVisible: elemVisible } = globalThis.__pbPolish;
  const contrastRatio = (c1, c2) => {
    const l1 = readLum(c1);
    const l2 = readLum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const effectiveBg = (el) => {
    const layers = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const bg = readRgba(getComputedStyle(cur).backgroundColor);
      if (bg && bg[3] > 0.001) {
        layers.push(bg);
        if (bg[3] >= 0.995) break;
      }
      cur = cur.parentElement;
    }
    let out = fallbackBg;
    for (let i = layers.length - 1; i >= 0; i--) out = blendRgba(layers[i], out);
    return out;
  };
  const tokenColor = (name) => {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (!v) return null;
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    probe.style.display = "none";
    document.body.appendChild(probe);
    const parsed = readRgba(getComputedStyle(probe).color);
    probe.remove();
    return parsed;
  };
  const hasMinWidth = Boolean(width);
  if (!hasMinWidth) return null;

  const root = getComputedStyle(document.documentElement);
  const bodySt = getComputedStyle(document.body);
  const bodySize = parseFloat(bodySt.fontSize) || 16;
  const bodyLh = (parseFloat(bodySt.lineHeight) || bodySize * 1.5) / bodySize;
  const bodyBg = effectiveBg(document.body);
  const bodyBgLum = readLum(bodyBg);

  const fontsLoaded = [...document.fonts].filter(f => f.status === "loaded").map(f => f.family.replace(/["']/g, ""));
  const hasNewsreader = fontsLoaded.some(f => /newsreader/i.test(f));
  const hasGeist = fontsLoaded.some(f => /geist/i.test(f));
  const hasAntialiased = (bodySt.webkitFontSmoothing || "").includes("antialiased") || (root.webkitFontSmoothing || "").includes("antialiased");

  const headings = [...document.querySelectorAll("main h1, main h2, main h3")].filter(elemVisible);
  const h1 = headings.find(h => h.tagName === "H1");
  const h1Size = h1 ? parseFloat(getComputedStyle(h1).fontSize) : 0;
  const h2Sizes = headings.filter(h => h.tagName === "H2").map(h => parseFloat(getComputedStyle(h).fontSize));
  const h1Ratio = h1Size ? h1Size / bodySize : 0;
  const balancedCount = headings.filter(h => getComputedStyle(h).textWrap === "balance" || getComputedStyle(h).textWrapStyle === "balance").length;
  const balanceRate = headings.length ? balancedCount / headings.length : 1;
  const descendingOk = (!h1Size || !h2Sizes.length || h1Size > Math.max(...h2Sizes)) && (!h2Sizes.length || h2Sizes.every(s => s >= bodySize - 0.5));
  const h1Lh = h1 ? parseFloat(getComputedStyle(h1).lineHeight) / h1Size : 1.1;

  const longParas = [...document.querySelectorAll("main p")].filter(el => elemVisible(el) && el.innerText.trim().length >= 110);
  const measureOk = longParas.filter(el => {
    const r = el.getBoundingClientRect();
    const fontSize = parseFloat(getComputedStyle(el).fontSize) || 16;
    const estChars = r.width / (fontSize * 0.5);
    return estChars >= 38 && estChars <= 88;
  }).length;
  const measureRate = longParas.length ? measureOk / longParas.length : 1;
  const prettyParas = [...document.querySelectorAll("main p")].filter(elemVisible);
  const prettyOk = prettyParas.filter(el => getComputedStyle(el).textWrap === "pretty" || getComputedStyle(el).textWrapStyle === "pretty").length;
  const prettyRate = prettyParas.length ? prettyOk / prettyParas.length : 1;

  const numEls = [...document.querySelectorAll("main strong, main td, main th, .stat-box strong, .example-row strong, .nav-count, .meta")].filter(el => elemVisible(el) && /\d/.test(el.innerText));
  const tabularOk = numEls.filter(el => (getComputedStyle(el).fontVariantNumeric || "").includes("tabular-nums")).length;
  const tabularRate = numEls.length ? tabularOk / numEls.length : 1;

  const inputs = [...document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select")].filter(elemVisible);
  const mobileSmallInputs = width <= 480 ? inputs.filter(el => parseFloat(getComputedStyle(el).fontSize) < 15.5).length : 0;

  let stackedIssues = 0;
  for (const element of document.querySelectorAll("main *, body > footer *, body > header *")) {
    if (!elemVisible(element)) continue;
    const rect = element.getBoundingClientRect();
    if (rect.height < 2 || rect.width < 2 || rect.width > 112) continue;
    const text = Array.from(element.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join(" ").trim();
    if (text.length < 4) continue;
    const font = parseFloat(getComputedStyle(element).fontSize);
    if (rect.width > font * 6) continue;
    const range = document.createRange();
    range.selectNodeContents(element);
    const lines = new Set(Array.from(range.getClientRects()).filter(b => b.width && b.height).map(b => Math.round(b.top)));
    const stacked = lines.size >= 3 && text.length / lines.size < 2;
    if ((stacked || (lines.size >= 5 && text.length / lines.size < 7)) && !element.children.length) {
      stackedIssues += 1;
    }
  }

  const reqTokens = ["--canvas", "--surface", "--well", "--line", "--control", "--ink", "--dim", "--muted", "--green", "--action", "--ease", "--radius", "--radius-sm"];
  const presentTokens = reqTokens.filter(t => Boolean(root.getPropertyValue(t).trim())).length;
  const tokenCanvas = tokenColor("--canvas");
  const tokenSurface = tokenColor("--surface");
  const tokenWell = tokenColor("--well");
  const tokenLine = tokenColor("--line");
  const tokenControl = tokenColor("--control");
  const surfaceSep1 = tokenCanvas && tokenSurface ? Math.abs(readLum(tokenCanvas) - readLum(tokenSurface)) : 0;
  const surfaceSep2 = tokenSurface && tokenWell ? Math.abs(readLum(tokenSurface) - readLum(tokenWell)) : 0;
  const borderContrast = tokenSurface && tokenLine ? contrastRatio(tokenLine, tokenSurface) : 1;
  const controlContrast = tokenSurface && tokenControl ? contrastRatio(tokenControl, tokenSurface) : 1;

  const minSep = scheme === "dark" ? 0.0085 : 0.02;
  const sep1Ok = surfaceSep1 >= minSep;
  const sep2Ok = surfaceSep2 >= minSep;

  const cards = [...document.querySelectorAll(".card, .panel, .not-found-box, .stat-box, .example, .composer-box, .abstract-box, .aside-card, .empty-note")].filter(el => elemVisible(el) && !el.closest(".intro"));
  const cardsWithBorder = cards.filter(el => {
    const st = getComputedStyle(el);
    return parseFloat(st.borderTopWidth) >= 1 && parseFloat(st.borderBottomWidth) >= 1;
  }).length;
  const cardsWithRadius = cards.filter(el => parseFloat(getComputedStyle(el).borderTopLeftRadius) >= 6).length;
  const cardsWithPadding = cards.filter(el => parseFloat(getComputedStyle(el).paddingTop) >= 12 && parseFloat(getComputedStyle(el).paddingLeft) >= 12).length;
  const cardsWithElevation = cards.filter(el => getComputedStyle(el).boxShadow !== "none").length;
  const cardBorderRate = cards.length ? cardsWithBorder / cards.length : 1;
  const cardRadiusRate = cards.length ? cardsWithRadius / cards.length : 1;
  const cardPaddingRate = cards.length ? cardsWithPadding / cards.length : 1;
  const cardElevRate = cards.length ? cardsWithElevation / cards.length : (sheetCaps.hasElevationToken ? 1 : 0);

  const header = document.querySelector("body > header");
  const footer = document.querySelector("body > footer");
  const headerSt = header ? getComputedStyle(header) : null;
  const footerSt = footer ? getComputedStyle(footer) : null;
  const headerBorderOk = headerSt ? parseFloat(headerSt.borderBottomWidth) >= 1 : false;
  const footerBorderOk = footerSt ? parseFloat(footerSt.borderTopWidth) >= 1 : false;
  const footerPadTop = footerSt ? parseFloat(footerSt.paddingTop) : 0;
  const footerBgDistinct = footer ? effectiveBg(footer).slice(0, 3).join(",") !== effectiveBg(document.body).slice(0, 3).join(",") : false;

  const headerRect = header ? header.getBoundingClientRect() : null;
  const headerHeight = headerRect ? headerRect.height : 0;
  const brandSpan = document.querySelector("body > header .brand span");
  const brandLines = brandSpan ? Math.round(brandSpan.offsetHeight / Math.max(1, parseFloat(getComputedStyle(brandSpan).lineHeight))) : 1;
  const navEl = document.querySelector("body > header nav");
  const navOverflow = navEl ? navEl.scrollWidth - navEl.clientWidth : 0;
  const navItems = [...document.querySelectorAll("body > header nav > a, body > header nav > details > summary")].filter(elemVisible);
  const navCenters = navItems.map(el => {
    const r = el.getBoundingClientRect();
    return r.top + r.height / 2;
  });
  const navAlignDelta = navCenters.length > 1 ? Math.max(...navCenters) - Math.min(...navCenters) : 0;

  const tables = [...document.querySelectorAll("main table")].filter(elemVisible);
  let tableScoreRate = 1;
  if (tables.length) {
    let ok = 0;
    for (const t of tables) {
      const ths = [...t.querySelectorAll("thead th")].filter(elemVisible);
      const tds = [...t.querySelectorAll("tbody td")].filter(elemVisible);
      const padOk = [...ths, ...tds].length === 0 || [...ths, ...tds].slice(0, 12).every(c => parseFloat(getComputedStyle(c).paddingTop) >= 6);
      const thBorder = ths.length === 0 || parseFloat(getComputedStyle(ths[0]).borderBottomWidth) >= 1;
      if (padOk && thBorder) ok += 1;
    }
    tableScoreRate = ok / tables.length;
  }

  const controls = [...document.querySelectorAll("button, .cta, .run, .pill-btn, body > header nav a, body > header nav summary, body > footer a")].filter(elemVisible);
  const withTransition = controls.filter(el => {
    const td = parseFloat(getComputedStyle(el).transitionDuration) || 0;
    return td >= 0.05 && td <= 0.35;
  }).length;
  const transitionRate = controls.length ? withTransition / controls.length : 1;

  const contrastSamples = [];
  const lowContrast = [];
  const sampleGroup = (selector, groupName, minRatio) => {
    const els = [...document.querySelectorAll(selector)].filter(elemVisible).slice(0, 28);
    for (const el of els) {
      const txt = (el.innerText || "").trim();
      if (!txt) continue;
      const st = getComputedStyle(el);
      const fgRaw = readRgba(st.color);
      if (!fgRaw) continue;
      const bg = effectiveBg(el);
      const fg = fgRaw[3] < 0.995 ? blendRgba(fgRaw, bg) : fgRaw;
      const ratio = contrastRatio(fg, bg);
      const fontSize = parseFloat(st.fontSize) || 14;
      const fw = parseInt(st.fontWeight, 10) || 400;
      const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fw >= 700);
      const target = isLarge ? Math.min(3.0, minRatio) : minRatio;
      contrastSamples.push({ groupName, ratio, target });
      if (ratio < target && lowContrast.length < 10) {
        lowContrast.push({
          group: groupName,
          text: txt.replace(/\s+/g, " ").slice(0, 36),
          ratio: Math.round(ratio * 100) / 100,
          target,
        });
      }
    }
  };
  sampleGroup("main p, main li, main dd", "body", 4.5);
  sampleGroup("main h1, main h2, main h3", "heading", 4.5);
  sampleGroup("main small, main .meta, body > footer a, body > footer p, .nav-item-hint", "muted", 4.5);
  sampleGroup("main .pill, .privacy-badge, .sync-pill, main .kicker", "badge", 4.5);
  sampleGroup("main button, main .cta, main .run, main .pill-btn, body > header .cta", "button", 4.5);
  sampleGroup("body > header nav > a:not(.cta), body > header .nav-more summary", "nav", 4.5);

  const contrastPassRate = contrastSamples.length
    ? contrastSamples.filter(s => s.ratio >= s.target).length / contrastSamples.length
    : 1;
  const minContrast = contrastSamples.length ? Math.min(...contrastSamples.map(s => s.ratio)) : 7;
  const avgContrast = contrastSamples.length ? contrastSamples.reduce((a, s) => a + s.ratio, 0) / contrastSamples.length : 7;

  const overflow = document.documentElement.scrollWidth - window.innerWidth;
  const pageOverflowOk = overflow <= 1;

  const primaryTargets = [...document.querySelectorAll("body > header nav > a, body > header .nav-more summary, main button, main .cta, main .run, main .pill-btn, .reading-pagination button")].filter(elemVisible);
  const mobileTargetSmall = width <= 480
    ? primaryTargets.filter(el => el.getBoundingClientRect().height < 40)
    : [];
  const mobileTargetStrict = width <= 480
    ? primaryTargets.filter(el => el.getBoundingClientRect().height < 44)
    : [];
  const mobileTargetRate = width <= 480 && primaryTargets.length
    ? (primaryTargets.length - mobileTargetSmall.length) / primaryTargets.length
    : 1;
  const mobileTargetStrictRate = width <= 480 && primaryTargets.length
    ? (primaryTargets.length - mobileTargetStrict.length) / primaryTargets.length
    : 1;

  const footerLinks = [...document.querySelectorAll("body > footer a")].filter(elemVisible);
  const footerLinkHeights = footerLinks.map(el => el.getBoundingClientRect().height);
  const footerTouchRate = width <= 480 && footerLinkHeights.length
    ? footerLinkHeights.filter(h => h >= 44).length / footerLinkHeights.length
    : 1;

  const notFoundBox = document.querySelector(".not-found-box");
  const notFoundCraft = notFoundBox ? {
    hasShadow: getComputedStyle(notFoundBox).boxShadow !== "none",
    hasIcon: Boolean(notFoundBox.querySelector("svg")),
    hasKicker: Boolean(notFoundBox.querySelector(".kicker, .eyebrow-row, .shell-state-kicker")),
    hasSerifH1: /newsreader/i.test(getComputedStyle(notFoundBox.querySelector("h1") || notFoundBox).fontFamily),
    hasPadding: parseFloat(getComputedStyle(notFoundBox).paddingTop) >= 28,
    hasRadius: parseFloat(getComputedStyle(notFoundBox).borderTopLeftRadius) >= 12,
  } : null;

  const hasDarkBg = scheme === "dark" ? bodyBgLum < 0.08 : bodyBgLum > 0.85;

  const typoScore = (
    (hasNewsreader ? 10 : 0) +
    (hasGeist ? 10 : 0) +
    (hasAntialiased ? 4 : 0) +
    (h1Ratio >= 1.8 ? 12 : h1Ratio >= 1.45 ? 8 : h1 ? 4 : 8) +
    (descendingOk ? 8 : 0) +
    (h1 ? (h1Lh >= 1.0 && h1Lh <= 1.32 ? 6 : 2) : 6) +
    (bodyLh >= 1.45 && bodyLh <= 1.75 ? 6 : 2) +
    (balanceRate * 14) +
    (measureRate * 8) +
    (prettyRate * 6) +
    (tabularRate * 10) +
    (mobileSmallInputs === 0 ? 6 : 0) -
    Math.min(15, stackedIssues * 5)
  );

  const surfaceScore = (
    (presentTokens / reqTokens.length) * 14 +
    (sheetCaps.hasElevationToken ? 8 : 0) +
    (sep1Ok ? 8 : 0) +
    (sep2Ok ? 8 : 0) +
    (borderContrast >= 1.28 ? 6 : borderContrast >= 1.15 ? 3 : 0) +
    (controlContrast >= 1.5 ? 6 : controlContrast >= 1.25 ? 3 : 0) +
    (cardBorderRate * 6) +
    (cardRadiusRate * 6) +
    (cardPaddingRate * 6) +
    (cardElevRate * 10) +
    (tableScoreRate * 4) +
    (sheetCaps.hasTableHover ? 5 : 0) +
    (sheetCaps.hasRootScrollbar ? 6 : 0) +
    (sheetCaps.hasHrStyle ? 3 : 0) +
    (headerBorderOk && footerBorderOk && footerBgDistinct && footerPadTop >= 32 && sheetCaps.hasHeaderBackdrop ? 4 : headerBorderOk && footerBorderOk && footerBgDistinct ? 2 : 0)
  );

  const activeCount = Object.values(sheetCaps.activeScaleTargets).filter(Boolean).length;
  const motionScore = (
    (transitionRate * 18) +
    (sheetCaps.hasTransitionAll === 0 ? 8 : Math.max(0, 8 - sheetCaps.hasTransitionAll * 2)) +
    (sheetCaps.customEaseUses >= 10 ? 10 : Math.min(10, sheetCaps.customEaseUses)) +
    (activeCount * 5) +
    (sheetCaps.hasHoverGated >= 15 ? 10 : sheetCaps.hasHoverGated >= 6 ? 6 : 0) +
    (sheetCaps.hasFocusVisible >= 2 ? 10 : sheetCaps.hasFocusVisible >= 1 ? 6 : 0) +
    (sheetCaps.hasReducedMotion ? 8 : 0) +
    (sheetCaps.hasDetailsTransition ? 6 : 0) +
    (sheetCaps.hasSummaryHover ? 5 : 0) +
    (sheetCaps.hasScrollPadding ? 5 : 0)
  );

  const colorScore = (
    (contrastPassRate * 54) +
    (Math.min(1, avgContrast / 9.5) * 16) +
    (minContrast >= 4.5 ? 12 : minContrast >= 3.8 ? 6 : minContrast >= 3.0 ? 3 : 0) +
    (hasDarkBg ? 8 : 0) +
    (sheetCaps.hasDarkMode ? 4 : 0) +
    (sheetCaps.hasSelectionStyle ? 3 : 0) +
    (sheetCaps.hasMobileInputRule ? 3 : 0)
  );

  let shellCraftBonus = 12;
  if (notFoundCraft) {
    shellCraftBonus = (
      (notFoundCraft.hasShadow ? 2 : 0) +
      (notFoundCraft.hasIcon ? 2 : 0) +
      (notFoundCraft.hasKicker ? 2 : 0) +
      (notFoundCraft.hasSerifH1 ? 2 : 0) +
      (notFoundCraft.hasPadding ? 2 : 0) +
      (notFoundCraft.hasRadius ? 2 : 0)
    );
  }

  const responsiveScore = (
    (pageOverflowOk ? 20 : 0) +
    (brandLines === 1 ? 10 : 0) +
    (navOverflow <= 1 ? 10 : 0) +
    (navAlignDelta <= 2.5 ? 10 : navAlignDelta <= 5 ? 6 : 2) +
    (headerHeight > 0 && headerHeight <= 72 ? 6 : 2) +
    (mobileTargetRate * 12) +
    (mobileTargetStrictRate * 12) +
    (footerTouchRate * 8) +
    shellCraftBonus
  );

  return {
    scores: {
      typography: typoScore,
      surfaces: surfaceScore,
      motion: motionScore,
      color: colorScore,
      responsive: responsiveScore,
    },
    diagnostics: {
      hasNewsreader,
      hasGeist,
      h1Ratio: Math.round(h1Ratio * 100) / 100,
      balanceRate: Math.round(balanceRate * 100),
      measureRate: Math.round(measureRate * 100),
      prettyRate: Math.round(prettyRate * 100),
      tabularRate: Math.round(tabularRate * 100),
      mobileSmallInputs,
      stackedIssues,
      presentTokens: `${presentTokens}/${reqTokens.length}`,
      surfaceSep1: Math.round(surfaceSep1 * 10000) / 10000,
      surfaceSep2: Math.round(surfaceSep2 * 10000) / 10000,
      borderContrast: Math.round(borderContrast * 100) / 100,
      controlContrast: Math.round(controlContrast * 100) / 100,
      cardElevRate: Math.round(cardElevRate * 100),
      footerBgDistinct,
      transitionRate: Math.round(transitionRate * 100),
      contrastPassRate: Math.round(contrastPassRate * 100),
      avgContrast: Math.round(avgContrast * 100) / 100,
      minContrast: Math.round(minContrast * 100) / 100,
      lowContrast,
      bodyBgLum: Math.round(bodyBgLum * 1000) / 1000,
      overflow,
      brandLines,
      navOverflow,
      navAlignDelta: Math.round(navAlignDelta * 10) / 10,
      headerHeight: Math.round(headerHeight),
      mobileTargetSmall: mobileTargetStrict.slice(0, 6).map(el => ({
        tag: el.tagName,
        text: (el.innerText || el.getAttribute("aria-label") || "").trim().slice(0, 28),
        h: Math.round(el.getBoundingClientRect().height),
      })),
      footerTouchSmallCount: width <= 480 ? footerLinkHeights.filter(h => h < 44).length : 0,
      notFoundCraft,
    },
  };
}

async function auditPageMetrics(page, view, cfg, sheetCaps) {
  const result = await page.evaluate(evaluatePageMetrics, { width: cfg.width, scheme: cfg.scheme, sheetCaps });
  return { view: view.name, width: cfg.width, scheme: cfg.scheme, ...result };
}

async function auditFocusOutline(page) {
  return page.evaluate(() => {
    const target = document.querySelector("body > header nav > a, main button, main .cta, main a");
    if (!target) return { ok: false, width: 0, style: "none" };
    target.focus();
    const st = getComputedStyle(target);
    const w = parseFloat(st.outlineWidth) || 0;
    return {
      ok: st.outlineStyle !== "none" && w >= 2,
      width: w,
      style: st.outlineStyle,
      color: st.outlineColor,
    };
  });
}

async function run() {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const rows = [];
  let caps = null;
  const menuChecks = {};
  const focusChecks = {};
  try {
    for (const cfg of matrix) {
      const page = await browser.newPage({
        viewport: { width: cfg.width, height: cfg.height },
        colorScheme: cfg.scheme,
        deviceScaleFactor: 1,
      });
      await page.addInitScript(
        `globalThis.__pbPolish = { parseRgba: ${parseRgba.toString()}, blend: ${blend.toString()}, luminance: ${luminance.toString()}, isVisible: ${isVisible.toString()} };`,
      );
      page.setDefaultTimeout(15000);
      for (const view of views) {
        const res = await page.goto(base + view.path, { waitUntil: "load" });
        const status = res ? res.status() : 0;
        if (view.expectStatus === 200 && status !== 200) {
          throw new Error(`${view.path} returned HTTP ${status}`);
        }
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        if (!caps) caps = await auditStylesheetCapabilities(page);
        rows.push(await auditPageMetrics(page, view, cfg, caps));

        if (view.name === "home" && (cfg.id === "desktop-light" || cfg.id === "desktop-dark")) {
          focusChecks[cfg.id] = await auditFocusOutline(page);
          await page.evaluate(() => document.activeElement && document.activeElement.blur());
        }

        if (view.name === "home" && ["desktop-light", "mobile-light", "desktop-dark"].includes(cfg.id)) {
          const summary = page.locator("body > header .nav-more summary");
          await summary.click();
          await page.locator("body > header .nav-menu-panel").waitFor({ state: "visible" });
          await page.waitForTimeout(240);
          menuChecks[cfg.id] = await page.evaluate(() => {
            const panel = document.querySelector("body > header .nav-menu-panel");
            const input = document.querySelector(".nav-finder input");
            const r = panel.getBoundingClientRect();
            const inViewport = r.left >= -1 && r.right <= window.innerWidth + 1;
            const inputSize = input ? parseFloat(getComputedStyle(input).fontSize) : 0;
            const accordions = [...document.querySelectorAll(".nav-section button")].filter(b => b.checkVisibility());
            const minAccH = accordions.length ? Math.min(...accordions.map(b => b.getBoundingClientRect().height)) : 44;
            const summaryH = document.querySelector("body > header .nav-more summary").getBoundingClientRect().height;
            const st = getComputedStyle(panel);
            return {
              inViewport,
              inputSize,
              minAccH: Math.round(minAccH),
              summaryH: Math.round(summaryH),
              hasShadow: st.boxShadow !== "none",
              hasBlur: Boolean(st.backdropFilter && st.backdropFilter !== "none"),
              borderRadius: parseFloat(st.borderTopLeftRadius),
            };
          });
          if (emitShots && cfg.id === "desktop-light") {
            const buf = await page.screenshot({ type: "jpeg", quality: 65 });
            console.log(`SHOT:menu-desktop-light:${buf.toString("base64")}:END`);
          }
          if (emitShots && cfg.id === "mobile-light") {
            const buf = await page.screenshot({ type: "jpeg", quality: 65 });
            console.log(`SHOT:menu-mobile-light:${buf.toString("base64")}:END`);
          }
          await summary.click();
          await page.waitForTimeout(220);
        }

        if ((saveShots || emitShots) && cfg.shot && ["home", "not-found", "scans"].includes(view.name)) {
          const buf = await page.screenshot({ type: "jpeg", quality: 65 });
          if (saveShots) fs.writeFileSync(path.join(outDir, `${tag}-${view.name}-${cfg.id}.jpg`), buf);
          if (emitShots && ["desktop-light", "desktop-dark", "mobile-light"].includes(cfg.id) && (view.name !== "scans" || cfg.id === "desktop-light")) {
            console.log(`SHOT:${view.name}-${cfg.id}:${buf.toString("base64")}:END`);
          }
          if (view.name === "home" && (cfg.id === "desktop-light" || cfg.id === "desktop-dark")) {
            await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
            await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
            const fbuf = await page.screenshot({ type: "jpeg", quality: 65 });
            if (saveShots) fs.writeFileSync(path.join(outDir, `${tag}-footer-${cfg.id}.jpg`), fbuf);
            if (emitShots) console.log(`SHOT:footer-${cfg.id}:${fbuf.toString("base64")}:END`);
            await page.evaluate(() => window.scrollTo(0, 0));
          }
        }
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }

  const dims = ["typography", "surfaces", "motion", "color", "responsive"];
  const dimScores = {};
  for (const d of dims) {
    dimScores[d] = clamp(avg(rows.map(r => r.scores[d])));
  }

  const lightAvg = avg(rows.filter(r => r.scheme === "light").map(r => r.scores.color));
  const darkAvg = avg(rows.filter(r => r.scheme === "dark").map(r => r.scores.color));
  const parityGap = Math.round(Math.abs(lightAvg - darkAvg) * 10) / 10;

  const perView = {};
  for (const v of views) {
    const vr = rows.filter(r => r.view === v.name);
    perView[v.name] = clamp(avg(vr.map(r => avg(dims.map(d => r.scores[d])))));
  }

  const composite = clamp(avg(dims.map(d => dimScores[d])));
  const lowestView = Math.min(...Object.values(perView));

  const report = {
    tag,
    base,
    composite,
    lowestView,
    parityGap,
    dimensions: dimScores,
    perView,
    stylesheet: caps,
    focusChecks,
    menuChecks,
    sampleDiagnostics: rows.filter(r => (r.width === 1440 && r.scheme === "light") || (r.width === 1440 && r.scheme === "dark") || (r.width === 390 && r.scheme === "light")).map(r => ({
      view: r.view,
      width: r.width,
      scheme: r.scheme,
      scores: Object.fromEntries(dims.map(d => [d, clamp(r.scores[d])])),
      composite: clamp(avg(dims.map(d => r.scores[d]))),
      lowContrast: r.diagnostics.lowContrast,
      mobileTargetSmall: r.diagnostics.mobileTargetSmall,
      footerTouchSmallCount: r.diagnostics.footerTouchSmallCount,
      navAlignDelta: r.diagnostics.navAlignDelta,
      navOverflow: r.diagnostics.navOverflow,
      overflow: r.diagnostics.overflow,
      balanced: r.diagnostics.balanceRate,
      pretty: r.diagnostics.prettyRate,
      measure: r.diagnostics.measureRate,
      tabular: r.diagnostics.tabularRate,
      cardElevRate: r.diagnostics.cardElevRate,
      borderContrast: r.diagnostics.borderContrast,
      controlContrast: r.diagnostics.controlContrast,
      surfaceSep1: r.diagnostics.surfaceSep1,
      surfaceSep2: r.diagnostics.surfaceSep2,
      notFoundCraft: r.diagnostics.notFoundCraft,
      stackedIssues: r.diagnostics.stackedIssues,
    })),
  };

  fs.writeFileSync(path.join(outDir, `${tag}-report.json`), JSON.stringify(report, null, 2));

  console.log(`\n=== UI POLISH SCORE [${tag}] ===`);
  console.log(`Composite: ${composite.toFixed(1)} / 100   Lowest view: ${lowestView.toFixed(1)}   Dark/Light gap: ${parityGap.toFixed(1)}`);
  for (const d of dims) {
    console.log(`  ${d.padEnd(14)} ${dimScores[d].toFixed(1)}`);
  }
  console.log("Per-view:");
  for (const [k, v] of Object.entries(perView)) {
    console.log(`  ${k.padEnd(14)} ${v.toFixed(1)}`);
  }
  console.log("Stylesheet:", JSON.stringify({
    rootScrollbar: caps.hasRootScrollbar,
    elevationToken: caps.hasElevationToken,
    headerBackdrop: caps.hasHeaderBackdrop,
    activeScaleTargets: caps.activeScaleTargets,
    summaryHover: caps.hasSummaryHover,
    tableHover: caps.hasTableHover,
    hrStyle: caps.hasHrStyle,
    scrollPadding: caps.hasScrollPadding,
    mobileInputRule: caps.hasMobileInputRule,
    hoverGated: caps.hasHoverGated,
    transitionAll: caps.hasTransitionAll,
  }));
  console.log("Focus:", JSON.stringify(focusChecks));
  console.log("Menu:", JSON.stringify(menuChecks));

  const minReq = Number(process.env.UI_POLISH_MIN_SCORE || 0);
  if (minReq > 0 && composite < minReq) {
    console.error(`Score ${composite} is below UI_POLISH_MIN_SCORE ${minReq}`);
    process.exitCode = 1;
  }
}

run().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
