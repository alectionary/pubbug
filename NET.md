# Feedback net

Use Node 22.13+, Corepack and Python 3.10+. After `corepack pnpm install --frozen-lockfile`, run `corepack pnpm validate` while editing. Run `bash scripts/gate.sh` in a clean Linux checkout with Chromium libraries before merging. Next checks types during the build. The three browser suites share the build and browser install. Use the individual scripts without flags to reproduce failures.

## Signals by tier

| Tier | Signal | Command | Runs | Time | Status |
|---|---|---|---|---|---|
| inner | Static analysis and lint | pnpm lint | inner, gate | 1.2 s | active |
| inner | Strict TypeScript typecheck | pnpm typecheck | inner, gate | seconds | active |
| inner | Unit, API route, contract, and registry tests | pnpm test | inner, gate | seconds | active |
| inner | Feedback log structure and triggers | python3 scripts/netcheck.py NET.md | inner, gate | <1 s | active |
| inner | Extension index and ZIP from source | python3 scripts/package-extension.py --check | inner, gate | 0.03 s | active |
| inner | Companion and MCP tarballs from source | node scripts/check-packages.mjs | inner, gate | 0.2 s | active |
| inner | SQLite review lifecycle | node scripts/moderation.mjs | inner, gate | seconds | active |
| gate | Build, dataset round trip, audit, contribution and review | bash scripts/gate.sh | PR and main CI | minutes | active |
| gate | Chromium extension matching | bash scripts/check-extension.sh | extension and registry PR and main CI | minutes | active |
| gate | Native companion builds (Windows and macOS) | companion/windows/build.ps1, companion/mac/main.swift | companion PR and main CI | minutes | active |
| inner | Card layout and registry replay | node scripts/verify-registry.mjs | inner, gate | seconds | active |
| inner | TLA+ (TLC) & Z3 formal verification | node scripts/formal-verify.mjs --prove-guards && bash formal/run-tlc.sh | inner, PR and main CI | seconds | active |
| production | ZIP byte equality, API health and PNG dimensions | bash scripts/check-public.sh | gate, release, scheduled every 6 h | seconds | active |

## Coverage and remaining risks

| Surface | Likelihood × impact | Evidence |
|---|---|---|
| src/lib/forensics, proof and registry | high × high | Fixture tests, boundary cases and offline replay |
| store/rules.mjs and store/store.mjs | medium × high | Every replay fixture, altered fields, dissent, withdrawal, lease checks and publication |
| src/components and bin/pubbug-studio.mjs | high × high | Chromium with local PDF, clipboard, fixture CLIs and isolated accounts |
| extension and public download | high × medium | Byte comparison on every change and Chromium matching on affected PRs |
| External providers and native installers | medium × high | Fixture CLIs and separate Windows packaging. Live provider and native interactions remain outside PRs |

## Ranked holes

1. Exercise migration of an existing SQLite file and recovery of pending reviews after a store restart in scripts/moderation.mjs.
2. Test provider timeouts and interrupted streams in scripts/studio-fixture.cjs without spending provider allowance.

## Escape log

| Date | Symptom | Root cause | Class | Caught by | Fixed (+siblings) | Class guard | Rung | Time to red | Proved |
|---|---|---|---|---|---|---|---|---|---|
| 2026-12-19 | An old paper draft could displace a case follow-up | Composer read global drafts first | Comment routing | Review | Share draft keys across follow-ups and discussion, exclude global drafts from record and reply composers | scripts/monitoring.test.mjs checks paper, case, community and both reply paths | 2 shared API | 5 ms assertion | Global-first lookup and a planted record fallback both failed on Agent37, fixed order passed |
| 2026-12-19 | Draft checks finished but showed no file results | Rendering depended on a manuscript text report | File results without text | Production phone viewport | Show spreadsheet, code, JATS and reference results independently | check-report.test.mjs renders all four with and without text, manuscript.cjs checks each alone | 4 sweep | 0.87 s | Four live reproductions, planted code result omission failed, restored render passed |
| 2026-12-19 | Manual checks counted as AI matches | Any tool label was treated as agent disclosure | Review provenance | Testing the second reading worksheet | Review standing and matches share disclosesAgent and the form separates manual, software and AI | scripts/second-reading.test.mjs checks both entry types with manual, statistical software, model names and agent metadata | 2 shared API | 1.2 s | Both comment and review fixtures returned one AI match for manual before the fix |
| 2026-12-19 | Four records still described measurements as synthetic | Import of a subset omitted changed assessments and detector wording | Editorial metadata | Live comparison | Reimported four assessments, synced detector descriptions, corrected filter | check-articles.mjs scans all current and incoming classifications and methods before deposit | 4 sweep | <1 s | Red on old method and four records, planted classification and caveat, green after correction |
| 2026-12-19 | A retired bound still reported a discrepancy | The calculator catalogue bypassed the revised claim | Superseded evidence | Live PB-021 | Retire the calculation across cases, exports, extension and worksheets | scripts/check-articles.mjs enforces retirement across identifiers and scripts/review-outcomes.test.mjs sweeps the extension | 4 sweep | inner under 2s | Original bound and 144 of 180 extension cases failed on Agent37. Reintroducing the DOI as PB-999 failed the new guard |
| 2026-12-19 | Checkout lost the in-memory draft | Both review screens navigated the current tab to Stripe | Checkout navigation | Browser checkout against an isolated ledger | Removed checkout and hosted reviews from both screens | scripts/manuscript.cjs checks the retired routes return 404 and the two self-service review paths work | 2 deleted path | Browser gate | The original test lost the draft on navigation. Neither review screen now has a payment action. |
| 2026-12-17 | Standalone spreadsheet analysis failed to load | New relative import lacked its compiled extension | MCP module resolution | clean archive import | Resolve every sibling module with its cjs extension | check-packages imports every unpacked module | 4 sweep | <1 s | Missing xray-sheet failed before repacking |
| 2026-12-17 | Long case leads disappeared from share cards | Generic copy replaced 104 leads despite valid PNG dimensions | Share evidence | Live PB-003 image | Render the full lead and title with flexible font sizes | scripts/card-layout.mjs enforces direct JSX text for both fields during registry replay | 3 rule | inner | Original length fallback and both planted slice mutations rejected |
| 2026-12-17 | Paper search returned 404 for the vaccine trial | Router preserved encoded DOI slash | Paper identity | paper-record.cjs | Decode one layer before identifier validation and reject malformed input | paper-directory.test.mjs sweeps the ledger, nested slashes and PMID links | 4 sweep | 1.2 s | Original browser navigation returned 404 for 10.1016%2Fs1473-3099(20)30831-8 |
| 2026-12-17 | Exact workbook checks went to human review | API added a case and revision missing from the replay contract | Moderation target | numeric.cjs | Compare both identifiers with each approved replay | scripts/auto-review.test.mjs sweeps all replays through pinReview and rejects altered targets in the inner suite | 4 sweep | 4 ms | Original rules failed both approved targets |
| 2026-12-13 | All three share images returned HTTP 500 | Satori needs explicit layout for multiple JSX children | OG layout | live HTTP probe | Header and publication line both use single strings in flex containers | scripts/card-layout.mjs in registry replay plus PNG check on release | 3 rule | 1.7 s for live probe | Original route line 24 failed and two invalid JSX layouts exercise the rule |
| 2026-12-15 | Partial quotes passed and unrelated calculations merged | Prefix matching and proof-only keys | Evidence identity | Studio replay | Full quote spans and common finding key for parser, pins, ledger and export | scripts/studio-evidence.mjs through registry replay | 2 API | 1.07 s | Original code accepted changed 25th token at line 6, covered different locations, challenge and imported reviews |
| 2026-12-15 | Wordmark split at 1080px without horizontal scroll | Fixed navigation links crowded the flexible brand | Header wrapping | Launch screenshot | Keep brand on one line and move links into Menu earlier | scripts/header.cjs at 14 widths in check-contributions.sh | 4 test | 3.3 s | Original production header had two lines at 1080px. above: font shaping and flex sizing depend on browser layout and viewport, outside schema, API and static analysis |
| 2026-12-16 | Malformed JSON bodies triggered HTTP 500 or null-deref crashes in API routes, and missing PUBBUG_STORE_KEY crashed HMAC signing | Unvalidated request.json() calls, untyped body access, and non-null assertion on env var | API boundary validation | Static audit and route replay | Shared parseJsonBody, isRecord, getErrorMessage, Zod schemas (ProofSchema, DraftSchema, LookupPostSchema, JsonRpcRequestSchema), and explicit env guard across /api/check, /api/preflight, /api/audit, /api/code-audit, /api/lookup, /api/mcp, /api/account | src/lib/guards.ts + Zod schemas + scripts/api-routes.test.mjs | 1 schema / 2 API | 0.1 s | All 8 route suites assert HTTP 400 on malformed JSON/null payloads and HTTP 503 when store key is unset |
| 2026-12-16 | Unchecked array/regex indexing, stringly-typed proof methods/operators, non-null assertions, in-place array mutations, and missing return path in tools/[slug] | Loose tsconfig flags, string Proof.method/operator, and minimal 97-rule oxlint config | Type and lint soundness | Strict tsc + 259-rule oxlint audit | Enabled noUncheckedIndexedAccess, exactOptionalPropertyTypes, noImplicitReturns, noImplicitOverride, noFallthroughCasesInSwitch, verbatimModuleSyntax, erasableSyntaxOnly; narrowed ProofMethod/ProofOperator with assertNever; upgraded .oxlintrc.json to 259 rules (correctness, suspicious, perf, typescript, react, nextjs, import, promise, jsx-a11y, node) and fixed all 650+ type and 230 lint issues | tsconfig.json + .oxlintrc.json + scripts/guards-and-contracts.test.mjs + scripts/proof-engine.test.mjs | 1 type / 3 rule | 1.2 s lint / 5 s tests | Strict tsc, 259-rule oxlint, and all 53 tests fail on type escapes, non-null assertions, or unguarded indexing |
| 2026-12-16 | Live Chrome ZIP omitted 14 checks and carried 70 stale entries | Post-merge path filter omitted checks.json | Generated download drift | Rebuild and compare | Rebuilt both files, included checks.json in Chromium PR paths | package-extension.py --check compares both outputs in memory | 4 sweep | 0.03 s | Original index and ZIP failed, changed worker failed ZIP alone |
| 2026-12-16 | PR checks skipped automatic publication rules | Database script outside validate and only one positive example | Publication coverage | CI inventory | Run SQLite lifecycle and sweep every fixture and review role | auto-review.test.mjs | 4 sweep | 0.12 s | Dropped location, hold and model diversity separately. Both fixtures failed each mutation |

15 December 2026 · Spreadsheet reports. Four failing fixtures caught lost row numbers, truncated coverage, false exactness and inconsistent power conversion. The reader now refuses oversize inputs, preserves empty rows, discloses missing comparisons and applies one scale to both the test and formula. Above: file contents and measurement units vary at runtime. Loader checks and numerical regression tests cover those boundaries.

15 December 2026 · Strict comparisons. The old proof engine and paper scanner both flagged z = 6.00, p < .00000001. The shared proof comparison now keeps numerical uncertainty out of mismatch territory. Scanner decisions require the whole rounding interval to support the claimed significance. scripts/thresholds.test.mjs failed on both original paths and checks both directions, Fisher, predictive values and a genuine contradiction.

15 December 2026 · Starting a PDF review from home hit “Object.defineProperty called on non-object” while loading the bundled PDF reader in development. Serve the pinned reader and its worker as browser modules. scripts/audit-entry.cjs exercises the PDF path through provider selection, review and a private decision, and reports extraction failures at the form.

16 December 2026 · Community hydration. The 1280px contribution run on 30eb04f caught React 418 without a page URL. Public thread and discovery dates now use UTC and scripts/browser.cjs reports the failing URL. Both widths passed on b342e9d. The original cause remains unconfirmed.

17 December 2026 · Paper audits. The Liu source data check disappeared from a zero-flag scan. Removed the separate registry and queue lookup from audit reports. The validator, agent API and case pages now share ledger matching. The inner registry check exercises Liu and Watson with offline metadata fixtures. The browser gate follows the independent review link at both widths.

17 December 2026 · Western blot sample. The live mobile first-click test timed out waiting for a canvas. Production HTML exposed the sample button before its lazy component had loaded. The dedicated tool now renders controls only on the client. The Studio browser gate rejects an inert server-rendered sample button and tests the first click at both widths.

18 December 2026 · Case participation. Both case APIs failed the same thread fixture on d3794ba. One mixed in other cases and old revisions, the other lost nested replies. A pinned reply also changed status. The case page, packets, counts and recomputation now share one selection rule. scripts/case-scope.test.mjs checks both handlers and the resulting status because types alone cannot verify stored parent links or revisions.

18 December 2026 · Revision isolation and attribution. Reviewing case history exposed blind missions keyed only by slug and drafts keyed only by location or finding. The mission key now requires the case (rung 2, removed the slug-only API). Drafts use the current revision. scripts/case-resolution.test.mjs failed in 1.17 s with a slug in place of the revision and 1.18 s with a DOI. Both variants reused the same mission after a claim change. The same suite caught a blank tool label returning human on 6ac8f0f. Above: a contributor can omit a tool or submit arbitrary text, so the independence policy and regression tests must evaluate actual values.

18 December 2026 · Literature screening. A sensitivity analysis removed the cited study before pooling results. The shared exclusion filter now rejects removal, omission and related wording before ranking passages. scripts/literature_test.py covers these phrases alongside positive dataset reuse. Above: arbitrary article prose needs runtime interpretation. Types, API restrictions and source lint cannot determine which papers a study excluded.

18 December 2026 · Withdrawn statements. Live text on 62635d0 failed a check for separate statements and whole cases. The outcomes page now pairs the decision counts with revisionBreakdown. scripts/audit-desk.test.mjs covers multiple withdrawals per note and open cases. scripts/audit-desk.cjs checks both labels. Above: types and source rules cannot infer a withdrawal from free prose. The count names its two exact phrases.

18 December 2026 · Homepage navigation. Moving tools into a disclosure left the guided exercise without a direct link in the main content. The first browser check now opens More tools and checks all five destinations at both widths. The first audit test follows the link through publication. Visibility depends on the rendered menu.

18 December 2026 · Participation labels. Removing quiz events shifted the account and submission rows in the browser test. The report now requires a label keyed by each event name. Type checking rejects extra and missing labels before launch.cjs verifies the rendered counts.

18 December 2026 · Reported matches. The paper citation promoted one matching submission to independent reproduction. The inner-loop sweep in scripts/investigations.test.mjs checks citation language and labels across report counts (rung 4). Restoring the citation error and separately planting the old badge each failed within 1.4 seconds on Agent37. All six focused tests passed after repair.

18 December 2026 · Featured revision. Production Chromium found the revision collapsed because the public case number was compared with the internal identifier. scripts/paper-record.cjs follows the homepage link at both widths and checks the open paragraph (rung 7). Above: both IDs are strings and the rendered disclosure depends on the imported case mapping, so types, a deleted API, syntax rules and isolated record sweeps cannot establish visibility.

19 December 2026 · Participation response order. The mobile paper journey on ddf46f5 received ready before writing and failed its count. The browser check now waits for each outstanding acknowledgement, including paper_open, then checks each stage exactly once (rung 7). The response order depends on concurrent browser requests and the store. A type, source rule or isolated sweep cannot prove delivery.

19 December 2026 · Reply notification. The contribution test on 96db0cd timed out waiting for network silence during the challenge redirect. Check the destination and the actual inbox notification independently of background requests (rung 7). The browser alone follows the redirect and renders the signed-in reply.

19 December 2026 · Offline community lookups. A mocked fetch recorded an OpenAlex request for 10.1234/fixture-390 with PUBBUG_LIVE=0. The community regression now permits only the isolated store. Source and authorship checks also respect offline mode. The shared GRIM journey waits for the restored inputs notice and verifies the value in both calculator and report.

19 December 2026 · Reader voting. Both Agent37 and GitHub timed out at scripts/browser.cjs:130 waiting for all network traffic to stop after publishing a reply. Both reloads now require a successful ballot response before the score and saved selection checks (rung 7). Above: only the running page can show when the vote control loads and restores a saved ballot.

19 December 2026 · Reply notification. After both vote checks passed, the contributions job on 41257b7 stopped at the next network-idle wait on /challenge. The browser check now follows the alert, waits for the account read marker and requires a loaded zero-count inbox on /journal-club. An unloaded inbox cannot satisfy that assertion (rung 7). Above: delivery and acknowledgement cross pages, client storage and a server feed, so types and isolated source checks cannot establish the result.

19 December 2026 · Participation and signed-in page loads. On ca9f552 the ready response arrived before writing on Agent37, and GitHub timed out waiting for network idle after a signed-in discussion reload. Each review field now awaits its own HTTP 204 before checking event counts. The account-page helper waits for an inbox result on signed-in pages that use it, leaving the private notebook isolated (rung 7). Above: response order and client hydration are runtime properties of the browser and server together.

19 December 2026 · Returning to cases. On 22aaf93 the desktop browser reported React 418 at /cases before the discussion context closed. The return journey now waits for the account inbox, opens filters and requires the sort control before closing. Browser errors still fail the test (rung 7). The browser performs hydration after parsing the document.

19 December 2026 · Calculator routes. The counts-based F1 tool shadowed the existing mean F1 bound at /tools/f1-score-checker. The new page uses /tools/f1-counts-checker. scripts/tool-routes.test.mjs sweeps both catalogs and reserved directories in pnpm test before the browser gate (rung 4).

19 December 2026 · Browse findings. A proof name could repeat the existing category. The 390px workbench browser now requires one matching method label after filtering. The strict locator failed on 2dfb59f (rung 7). Above: the rendered row combines live category text and proof metadata after hydration.

19 December 2026 · Manuscript animation before hydration. On f324f50 the 390px /ci page reached 564px before the first resize. Both the homepage and /ci now scale the shared example within its container from the first paint. scripts/paper-record.cjs checks the entire manuscript frame and document width with JavaScript disabled on both routes before playback tests (rung 4). The browser gate caught the original after 394 seconds.

19 December 2026 · Author review. A real review of a published survey failed after nine requests because one finding had six supporting passages. Replaying the saved response failed the five-passage limit. The parser now checks each finding individually and retains every matched passage without arbitrary array caps. scripts/author-review.test.mjs checks a detailed report beside an incomplete finding and restores every citation (rung 2).

19 December 2026 · Private review comparisons. The comparison panel and findings shared a sibling key, leaving a stale copy after a draft change. The 390px review flow failed on 3b98bb5 when opening the comparison. The panel now has its own key and scripts/author-review.cjs requires a single comparison before expanding its evidence (rung 7). The duplicate required a mounted browser and two successive draft sequences.
