import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { require } from "./load-engine.mjs";

const {
  SITE_URL,
  buildMetadata,
  breadcrumbJsonLd,
  caseSeoDescription,
  caseSeoTitle,
  checkQaJsonLd,
  checkSeoDescription,
  checkSeoTitle,
  collectionListJsonLd,
  datasetJsonLd,
  faqPageJsonLd,
  findingReportJsonLd,
  organizationAndWebsiteJsonLd,
  paperSeoDescription,
  paperSeoTitle,
  profilePageJsonLd,
  recordPostingJsonLd,
  scholarlyPaperJsonLd,
  serializeJsonLd,
  truncateText,
  webApplicationJsonLd,
} = require("../src/lib/seo.ts");
const robotsRoute = require("../src/app/robots.txt/route.ts");
const sitemap = require("../src/app/sitemap.ts").default;
const { calculators } = require("../src/lib/tools.ts");
const { unifiedCases } = require("../src/lib/ledger.ts");
const { scopeOfFinding } = require("../src/lib/domain/accountability.ts");
const { observationCatalog, observationsFor } = require("../src/lib/paper-observations.ts");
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
    "bug/[id]/page.tsx",
    "challenge/page.tsx",
    "checks/[slug]/page.tsx",
    "pcve/[id]/page.tsx",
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
      /title:\s*["'][^"']*[·|]\s*PubBug["']/.test(content) &&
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

  const canonicalized = buildMetadata({
    title: "Weekly review",
    description: "Check summary",
    path: "/weekly/example",
    canonical: "/cases/example",
  });
  assert.equal(canonicalized.alternates?.canonical, `${SITE_URL}/cases/example`);
  assert.equal(canonicalized.openGraph?.url, `${SITE_URL}/cases/example`);
});

test("check, case, and paper SEO titles and descriptions stay concise, clear, and preserve DOIs", () => {
  for (const check of checks) {
    const title = checkSeoTitle(check);
    const desc = checkSeoDescription(check);
    assert.ok(title.includes(String(check.year)), check.slug);
    assert.ok(title.includes(check.journal), check.slug);
    assert.ok(desc.includes(check.doi), check.slug);
    assert.ok(desc.length <= 160, `${check.slug} desc length ${desc.length}`);
  }
  for (const item of unifiedCases(null)) {
    const desc = caseSeoDescription(item);
    assert.ok(desc.includes(item.doi), item.slug);
    assert.ok(desc.length <= 160, `${item.slug} desc length ${desc.length}`);

    const shortCitation = item.works.find((w) => w.shortCitation)?.shortCitation;
    const cTitle = caseSeoTitle({
      headline: item.title,
      paperTitle: item.paperTitle,
      shortCitation,
      journal: item.journal,
      year: item.year,
      statusTag: item.status === "retracted" ? "Retracted" : item.corrected ? "Corrected" : undefined,
    });
    assert.ok(cTitle.length <= 62, `${item.slug} caseSeoTitle length ${cTitle.length}: ${cTitle}`);
    assert.equal(cTitle.includes("……"), false, `${item.slug} double ellipsis: ${cTitle}`);

    const pTitle = paperSeoTitle({
      paperTitle: item.paperTitle,
      shortCitation,
      journal: item.journal,
      year: item.year,
      caseCount: 1,
      retracted: item.status === "retracted",
      corrected: item.corrected,
      findingHeadline: item.title,
    });
    assert.ok(pTitle.length <= 62, `${item.slug} paperSeoTitle length ${pTitle.length}: ${pTitle}`);
    assert.equal(pTitle.includes("……"), false, `${item.slug} double ellipsis: ${pTitle}`);

    const pDesc = paperSeoDescription({
      paperTitle: item.paperTitle,
      doi: item.doi,
      journal: item.journal,
      year: item.year,
      caseCount: 1,
      findingSummary: item.summary,
    });
    assert.ok(pDesc.includes(item.doi), `${item.slug} paperSeoDescription missing DOI`);
    assert.ok(pDesc.length <= 160, `${item.slug} paperSeoDescription length ${pDesc.length}`);
  }
  for (const paper of observationCatalog().papers) {
    const pTitle = paperSeoTitle({
      paperTitle: paper.title,
      journal: paper.journal,
      year: paper.year,
      observationCount: paper.notes.length,
      imageAudit: paper.notes.some(note => note.audit?.image),
    });
    assert.ok(pTitle.length <= 82, `${paper.doi} observed title length ${pTitle.length}`);
    assert.match(pTitle, paper.notes.some(note => note.audit?.image) ? /image audit/i : /statistical observation/i);
    const pDesc = paperSeoDescription({
      paperTitle: paper.title,
      doi: paper.doi,
      journal: paper.journal,
      year: paper.year,
      observationCount: paper.notes.length,
      observationLocation: paper.notes[0]?.location,
      observationText: paper.notes[0]?.text,
    });
    assert.ok(pDesc.includes(paper.doi), `${paper.doi} observed desc missing DOI`);
    assert.ok(pDesc.length <= 160, `${paper.doi} observed desc length ${pDesc.length}`);
  }
});

test("JSON-LD builders produce valid schema.org payloads and escape HTML tags", () => {
  const nodes = [
    organizationAndWebsiteJsonLd(),
    breadcrumbJsonLd([
      { name: "PubBug", path: "/" },
      { name: "Cases", path: "/cases" },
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
      path: "/cases/PB-003",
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
      path: "/cases/example",
      paperTitle: "Paper",
      doi: "10.1038/example",
      journal: "Nature",
      year: 2025,
      sourceUrl: "https://doi.org/10.1038/example",
    }),
    collectionListJsonLd({
      name: "Cases",
      description: "All cases",
      path: "/cases",
      items: [{ name: "PB-003", path: "/cases/PB-003" }],
      totalItems: 352,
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
    faqPageJsonLd({
      path: "/pubpeer-alternatives",
      items: [
        {
          question: "Is PubBug open source?",
          answer: "Yes, under the MIT license.",
        },
      ],
    }),
    datasetJsonLd({
      name: "The Great AI Audit Flagged Papers Index",
      alternateName: ["Great AI Audit", "Great AI Audit List"],
      description: "Search 17,546 flagged papers across 11 audits.",
      path: "/great-ai-audit",
      dateModified: "2026-12-27",
      distributions: [
        { contentUrl: "/report-index", encodingFormat: "application/gzip" },
      ],
    }),
  ];
  for (const node of nodes) {
    assert.equal(node["@context"], "https://schema.org");
    const json = serializeJsonLd(node);
    assert.equal(json.includes("<"), false);
    assert.doesNotThrow(() => JSON.parse(json));
  }
  assert.equal(truncateText("short text", 20), "short text");
  assert.equal(truncateText("Development and validation… (2026)", 28).includes("……"), false);
  const orgGraph = organizationAndWebsiteJsonLd()["@graph"];
  assert.equal(orgGraph[0].logo.url, `${SITE_URL}/icon-512.png`);
  assert.equal(orgGraph[0].logo.width, 512);
  assert.match(orgGraph[0].description, /paper verification platform/i);
  assert.doesNotMatch(orgGraph[0].description, /preprint server/i);
  assert.match(orgGraph[1].description, /verify published math/i);
  assert.doesNotMatch(orgGraph[1].description, /publish a preprint/i);
  assert.equal(orgGraph[1].potentialAction.target.urlTemplate, `${SITE_URL}/cases?q={search_term_string}`);
  const col = collectionListJsonLd({
    name: "Cases",
    description: "All cases",
    path: "/cases",
    items: [{ name: "PB-003", path: "/cases/PB-003" }],
    totalItems: 352,
  });
  assert.equal(col.mainEntity.numberOfItems, 352);
});

test("robots.txt allows pages, OG cards, and AI search crawlers while blocking private and crawl-trap routes", async () => {
  const res = robotsRoute.GET();
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.match(text, /Sitemap: https:\/\/pubbug\.org\/sitemap\.xml/);
  assert.doesNotMatch(text, /Sitemap: https:\/\/pubbug\.org\/library-sitemap\.xml/);
  assert.match(text, /Host: https:\/\/pubbug\.org/);
  assert.match(text, /Allow: \//);
  assert.match(text, /Allow: \/api\/og\//);
  assert.match(text, /Disallow: \/me/);
  assert.match(text, /Disallow: \/review/);
  assert.doesNotMatch(text, /Disallow: \/assessments/);
  assert.match(text, /Disallow: \/api\/account/);
  assert.match(text, /Disallow: \/api\/library/);
});

test("sitemap.ts emits DDD canonical /cases URLs, finding DOIs with lastmod, and excludes non-HTML or redirecting URLs", async () => {
  const prevUrl = process.env.PUBBUG_STORE_URL;
  delete process.env.PUBBUG_STORE_URL;
  try {
    const entries = await sitemap();
    const byUrl = new Map(entries.map((e) => [e.url, e]));
    assert.equal(byUrl.size, entries.length, "sitemap URLs must be unique");
    for (const excluded of [
      "/weekly",
      "/me",
      "/review",
      "/llms.txt",
      "/agent",
      "/research.txt",
      "/join.txt",
      "/openapi.json",
    ]) {
      assert.equal(byUrl.has(`${SITE_URL}${excluded}`), false, `excluded URL in sitemap: ${excluded}`);
    }
    for (const url of byUrl.keys()) {
      assert.equal(url.startsWith(`${SITE_URL}/bug/`), false, `redirecting /bug/ in sitemap: ${url}`);
      assert.equal(url.startsWith(`${SITE_URL}/pcve/`), false, `redirecting /pcve/ in sitemap: ${url}`);
      assert.equal(url.startsWith(`${SITE_URL}/checks/`), false, `redirecting /checks/ in sitemap: ${url}`);
      assert.equal(url.startsWith(`${SITE_URL}/second-reading/`), false, `blind worksheet in sitemap: ${url}`);
      assert.equal(url.startsWith(`${SITE_URL}/missions/`), false, `coordination mission in sitemap: ${url}`);
    }

    for (const required of [
      "/",
      "/audit",
      "/great-ai-audit",
      "/investigations/rechecks",
      "/cases",
      "/observations",
      "/literature",
      "/@bunsen",
      "/tools",
      "/tools/source-data-checker",
      "/studio",
      "/lab",
      "/checks",
      "/companion",
      "/extension",
      "/pubpeer-alternatives",
      "/compare/pubpeer",
      "/agents",
      "/moderation",
      "/directory",
      "/privacy",
      "/author-review/benchmark",
    ]) {
      assert.equal(byUrl.has(SITE_URL + required), true, `missing ${required} in sitemap`);
    }
    for (const calc of calculators) {
      assert.equal(byUrl.has(`${SITE_URL}/tools/${calc.slug}`), true, calc.slug);
    }
    for (const item of unifiedCases(null)) {
      assert.equal(item.canonicalPath.startsWith("/cases/"), true, item.canonicalPath);
      const scope = scopeOfFinding(item);
      if (scope.inactive || scope.impactWithdrawn) {
        assert.equal(byUrl.has(SITE_URL + item.canonicalPath), false, item.canonicalPath);
        continue;
      }
      const caseEntry = byUrl.get(SITE_URL + item.canonicalPath);
      assert.ok(caseEntry, item.canonicalPath);
      if (item.publishedAt) {
        assert.ok(caseEntry.lastModified instanceof Date, `missing lastModified for ${item.canonicalPath}`);
      }
      const paperEntry = byUrl.get(`${SITE_URL}/paper/${encodeURIComponent(item.doi)}`);
      assert.ok(paperEntry, `missing paper dossier for DOI ${item.doi}`);
      for (const work of item.works) {
        if (work.doi) {
          assert.ok(
            byUrl.has(`${SITE_URL}/paper/${encodeURIComponent(work.doi)}`),
            `missing companion work DOI ${work.doi}`,
          );
        }
      }
    }
    const { reportDirectory } = require("@/lib/external-reports");
    const { replayFor } = require("@/lib/rechecks");
    for (const { doi } of reportDirectory) {
      if (replayFor(doi)) {
        const canonical = observationsFor(doi)?.doi ?? doi;
        assert.ok(byUrl.has(SITE_URL + "/paper/" + encodeURIComponent(canonical)), "missing recheck " + canonical);
      }
    }
    for (const paper of observationCatalog().papers) {
      const obsEntry = byUrl.get(`${SITE_URL}/paper/${encodeURIComponent(paper.doi)}`);
      assert.ok(obsEntry, `missing observed paper DOI ${paper.doi}`);
      assert.ok(obsEntry.lastModified instanceof Date, `missing lastModified for observed DOI ${paper.doi}`);
    }
  } finally {
    if (prevUrl !== undefined) process.env.PUBBUG_STORE_URL = prevUrl;
  }
});

test("paper and case snippets preserve finding punchlines and key paper nouns alongside DOIs", () => {
  const ruTitle = paperSeoTitle({
    paperTitle:
      "Synthetic tuning stabilizes a high-valence Ru single site for efficient electrolysis",
    journal: "Nature Synthesis",
    year: 2023,
    caseCount: 1,
    findingHeadline: "Two 100-hour curves share every rise and dip",
  });
  assert.ok(ruTitle.length <= 62, ruTitle);
  assert.match(ruTitle, /high-valence Ru/i);

  const ruPaperDesc = paperSeoDescription({
    paperTitle:
      "Synthetic tuning stabilizes a high-valence Ru single site for efficient electrolysis",
    doi: "10.1038/s44160-023-00444-x",
    journal: "Nature Synthesis",
    year: 2023,
    caseCount: 1,
    findingHeadline: "Two 100-hour curves share every rise and dip",
    findingSummary:
      "Figure 6e shows Lu and colleagues’ water-splitting device at two current levels whose small fluctuations match too closely to confirm two independent tests.",
  });
  assert.ok(ruPaperDesc.length <= 160, ruPaperDesc);
  assert.ok(ruPaperDesc.includes("10.1038/s44160-023-00444-x"), ruPaperDesc);
  assert.match(ruPaperDesc, /Two 100-hour curves share every rise and dip/);

  const ruCaseDesc = caseSeoDescription({
    paperTitle:
      "Synthetic tuning stabilizes a high-valence Ru single site for efficient electrolysis",
    journal: "Nature Synthesis",
    year: 2023,
    doi: "10.1038/s44160-023-00444-x",
    location: "Figure 6e",
    summary:
      "Figure 6e shows Lu and colleagues’ water-splitting device at two current levels whose small fluctuations match too closely to confirm two independent tests.",
    question: "Are the two curves independent?",
  });
  assert.ok(ruCaseDesc.length <= 160, ruCaseDesc);
  assert.ok(ruCaseDesc.includes("10.1038/s44160-023-00444-x"), ruCaseDesc);
  assert.match(ruCaseDesc, /fluctuations match too closely/);
});

test("paper metadata does not gate community content behind external dossier timeout", () => {
  const pageSrc = fs.readFileSync(
    path.join(appRoot, "paper", "[...id]", "page.tsx"),
    "utf8",
  );
  assert.doesNotMatch(
    pageSrc,
    /resolveWithTimeout\(\s*resolvePaperContext\(/,
  );
  assert.match(
    pageSrc,
    /resolveWithTimeout\(\s*dossier\(identifier\)/,
  );
});
