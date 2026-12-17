import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { require } from "./load-engine.mjs";

const {
  SITE_URL,
  buildMetadata,
  breadcrumbJsonLd,
  checkQaJsonLd,
  checkSeoDescription,
  checkSeoTitle,
  collectionListJsonLd,
  findingReportJsonLd,
  organizationAndWebsiteJsonLd,
  profilePageJsonLd,
  recordPostingJsonLd,
  scholarlyPaperJsonLd,
  truncateText,
  webApplicationJsonLd,
} = require("../src/lib/seo.ts");
const { serializeJsonLd } = require("../src/components/JsonLd.tsx");
const robots = require("../src/app/robots.ts").default;
const sitemap = require("../src/app/sitemap.ts").default;
const { calculators } = require("../src/lib/tools.ts");
const cases = require("../data/cases.json");
const checks = require("../data/checks.json");

const appRoot = path.resolve(import.meta.dirname, "..", "src", "app");

function findPageFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...findPageFiles(full));
    else if (entry.name === "page.tsx") out.push(full);
  }
  return out;
}

test("every non-redirecting page exports metadata or inherits segment layout metadata", () => {
  const redirectOnly = new Set([
    "challenge/page.tsx",
    "row/page.tsx",
    "weekly/page.tsx",
  ]);
  for (const file of findPageFiles(appRoot)) {
    const rel = path.relative(appRoot, file);
    if (redirectOnly.has(rel)) continue;
    const content = fs.readFileSync(file, "utf8");
    const layoutPath = path.join(path.dirname(file), "layout.tsx");
    const layoutContent = fs.existsSync(layoutPath)
      ? fs.readFileSync(layoutPath, "utf8")
      : "";
    const hasMeta =
      /export\s+(?:const\s+metadata|async\s+function\s+generateMetadata)\b/.test(
        content,
      ) ||
      /export\s+(?:const\s+metadata|async\s+function\s+generateMetadata)\b/.test(
        layoutContent,
      );
    assert.equal(hasMeta, true, `Missing metadata export in src/app/${rel}`);
    assert.equal(
      /title:\s*["'][^"']*·\s*PubBug["']/.test(content) &&
        !/absoluteTitle:\s*true/.test(content),
      false,
      `Double PubBug title suffix in src/app/${rel}`,
    );
  }
});

test("buildMetadata outputs canonical, RSS alternate, Open Graph, and Twitter tags", () => {
  const meta = buildMetadata({
    title: "GRIM Test Calculator",
    description:
      "Check whether a reported mean is mathematically possible for an integer sample size.",
    path: "/tools/grim-test",
    ogImage: "/api/og/tool-grim-test",
  });
  assert.equal(meta.title, "GRIM Test Calculator");
  assert.equal(meta.alternates?.canonical, `${SITE_URL}/tools/grim-test`);
  assert.equal(meta.alternates?.types?.["application/rss+xml"], "/feed.xml");
  assert.equal(meta.openGraph?.siteName, "PubBug");
  assert.equal(meta.openGraph?.url, `${SITE_URL}/tools/grim-test`);
  assert.equal(meta.twitter?.card, "summary_large_image");
  assert.ok((meta.description ?? "").length <= 160);
});

test("check SEO titles and descriptions surface paper title, journal, year, and DOI", () => {
  for (const check of checks) {
    const title = checkSeoTitle(check);
    const desc = checkSeoDescription(check);
    assert.ok(title.includes(String(check.year)), check.slug);
    assert.ok(title.includes(check.journal), check.slug);
    assert.ok(desc.includes(check.doi), check.slug);
    assert.ok(desc.length <= 160, `${check.slug} desc length ${desc.length}`);
  }
});

test("JSON-LD builders produce valid schema.org payloads and escape HTML tags", () => {
  const nodes = [
    organizationAndWebsiteJsonLd(),
    breadcrumbJsonLd([
      { name: "PubBug", path: "/" },
      { name: "Tools", path: "/tools" },
    ]),
    webApplicationJsonLd({
      name: "GRIM Test Calculator",
      description: "Check means",
      path: "/tools/grim-test",
    }),
    scholarlyPaperJsonLd({
      title: "Test <script> Paper",
      path: "/paper/10.1055%2Fa-2870-7457",
      doi: "10.1055/a-2870-7457",
      journal: "Nature",
      year: 2026,
    }),
    findingReportJsonLd({
      id: "PB-003",
      title: "99.7% check",
      description: "Desc",
      path: "/pcve/PB-003",
      paperTitle: "Paper",
      doi: "10.1055/a-2870-7457",
      journal: "Journal",
      year: 2026,
      sourceUrl: "https://doi.org/10.1055/a-2870-7457",
      imageUrl: "/api/og/PB-003",
      category: "Percentages",
    }),
    checkQaJsonLd({
      question: "Does this match?",
      text: "Check steps",
      path: "/checks/example",
      paperTitle: "Paper",
      doi: "10.1038/example",
      journal: "Nature",
      year: 2025,
      sourceUrl: "https://doi.org/10.1038/example",
    }),
    collectionListJsonLd({
      name: "Tools",
      description: "All tools",
      path: "/tools",
      items: [{ name: "GRIM", path: "/tools/grim-test" }],
    }),
    recordPostingJsonLd({
      number: 1,
      headline: "Review #1",
      text: "Calculation verified",
      path: "/records/1",
      author: "@alice",
      authorHandle: "alice",
      datePublished: "2026-12-16T00:00:00.000Z",
      doi: "10.1055/a-2870-7457",
      imageUrl: "/api/og/record-1",
      score: 3,
    }),
    profilePageJsonLd({
      handle: "alice",
      orcid: "0000-0001-2345-6789",
      contributionCount: 4,
    }),
  ];
  for (const node of nodes) {
    assert.equal(node["@context"], "https://schema.org");
    const json = serializeJsonLd(node);
    assert.equal(json.includes("<"), false);
    assert.doesNotThrow(() => JSON.parse(json));
  }
  assert.equal(truncateText("short text", 20), "short text");
});

test("robots.ts allows pages and OG cards while blocking private and utility API routes", () => {
  const cfg = robots();
  assert.equal(cfg.sitemap, `${SITE_URL}/sitemap.xml`);
  assert.equal(cfg.host, SITE_URL);
  const rules = Array.isArray(cfg.rules) ? cfg.rules : [cfg.rules];
  const rule = rules[0];
  assert.ok(rule);
  const allow = Array.isArray(rule.allow) ? rule.allow : [rule.allow];
  const disallow = Array.isArray(rule.disallow) ? rule.disallow : [rule.disallow];
  assert.ok(allow.includes("/"));
  assert.ok(allow.includes("/api/og/"));
  assert.ok(disallow.includes("/me"));
  assert.ok(disallow.includes("/review"));
  assert.ok(disallow.includes("/api/account"));
});

test("sitemap.ts covers all checks, cases, calculators, key pages, and DOIs without redirecting or private URLs", async () => {
  const prevUrl = process.env.PUBBUG_STORE_URL;
  delete process.env.PUBBUG_STORE_URL;
  try {
    const entries = await sitemap();
    const urls = new Set(entries.map((e) => e.url));
    assert.equal(urls.size, entries.length, "sitemap URLs must be unique");
    assert.equal(urls.has(`${SITE_URL}/weekly`), false, "redirecting /weekly must not be in sitemap");
    assert.equal(urls.has(`${SITE_URL}/me`), false, "private /me must not be in sitemap");
    assert.equal(urls.has(`${SITE_URL}/review`), false, "noindex /review must not be in sitemap");

    for (const required of [
      "/",
      "/audit",
      "/tools",
      "/tools/source-data-checker",
      "/studio",
      "/lab",
      "/checks",
      "/companion",
      "/extension",
      "/agents",
      "/moderation",
    ]) {
      assert.equal(urls.has(SITE_URL + required), true, `missing ${required} in sitemap`);
    }
    for (const calc of calculators) {
      assert.equal(urls.has(`${SITE_URL}/tools/${calc.slug}`), true, calc.slug);
    }
    for (const item of cases) {
      assert.equal(urls.has(`${SITE_URL}/pcve/${item.id}`), true, item.id);
    }
    for (const check of checks) {
      assert.equal(urls.has(`${SITE_URL}/checks/${check.slug}`), true, check.slug);
      assert.equal(
        urls.has(`${SITE_URL}/paper/${encodeURIComponent(check.doi)}`),
        true,
        `missing paper dossier for check DOI ${check.doi}`,
      );
    }
  } finally {
    if (prevUrl !== undefined) process.env.PUBBUG_STORE_URL = prevUrl;
  }
});
