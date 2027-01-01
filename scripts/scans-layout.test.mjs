import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");

test("global article fallback stays zero-specificity so CSS module cards keep padding", () => {
  const globals = read("src/app/globals.css");
  assert.match(
    globals,
    /:where\(article:not\(\.card,\s*\.forensic-card,\s*\.thread-turn,\s*\.tracker-row,\s*\.preprint-page\)\)/,
  );
  assert.doesNotMatch(
    globals,
    /^article:not\(\.card,/m,
  );
});

test("scans stylesheet preserves card horizontal padding, select chevrons, and finding dividers", () => {
  const css = read("src/components/ScanIndexExplorer.module.css");
  assert.match(css, /article\.paper\s*\{[^}]*padding:\s*20px\s+24px;/s);
  assert.match(css, /@media\s*\(max-width:\s*720px\)[\s\S]*article\.paper\s*\{[^}]*padding:\s*16px;/);
  assert.match(css, /\.sortWrap\s*\{[^}]*margin:\s*0;/s);
  const selectRule = css.match(/\.sortWrap\s+select\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.ok(selectRule.includes("margin: 0;"), "select must reset global margin-top");
  assert.ok(selectRule.includes("background-color: var(--surface);"), "select must not wipe chevron background-image");
  assert.doesNotMatch(selectRule, /\bbackground\s*:/, "select must avoid background shorthand");
  assert.match(selectRule, /padding:\s*8px\s+34px\s+8px\s+12px;/);
  assert.match(css, /\.findingBlock\s*\+\s*\.findingBlock\s*\{/);
  assert.doesNotMatch(css, /\.findingBlock:first-of-type/);
});

test("scans pages keep filter parity and omit decorative arrow glyphs", () => {
  const page = read("src/app/scans/page.tsx");
  const passed = read("src/components/ScanIndexExplorer.tsx");
  const flagged = read("src/components/FlaggedPapers.tsx");

  assert.doesNotMatch(page, /Search external audit reports and rechecks\s*→/);
  assert.doesNotMatch(passed, /←\s*Previous|Next\s*→/);
  assert.doesNotMatch(passed, /Reset filters/);
  assert.ok(passed.includes("Clear filters"));

  assert.match(flagged, /<form\s+role="search"/);
  assert.ok(flagged.includes('aria-label="Clear search"'));
  assert.ok(flagged.includes('e.key === "/"'));
  assert.ok(flagged.includes("Clear filters"));
  assert.doesNotMatch(flagged, /See the evidence\s*→|Browse all cases\s*→/);
});
