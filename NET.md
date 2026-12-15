# Feedback net

## Signals by tier

| Tier | Signal | Command | Runs | Time | Status |
|---|---|---|---|---|---|
| inner | Card layout and registry replay | node scripts/verify-registry.mjs | inner, gate | seconds | active |
| production | Every card renders at social dimensions | node scripts/check-cards.mjs | release | seconds | active |

## Escape log

| Date | Symptom | Root cause | Class | Caught by | Fixed (+siblings) | Class guard | Rung | Time to red | Proved |
|---|---|---|---|---|---|---|---|---|---|
| 2026-12-13 | All three share images returned HTTP 500 | Satori needs explicit layout for multiple JSX children | OG layout | live HTTP probe | Header and publication line both use single strings in flex containers | scripts/card-layout.mjs in registry replay plus PNG check on release | 3 rule | 1.7 s for live probe | Original route line 24 failed and two invalid JSX layouts exercise the rule |
| 2026-12-15 | Partial quotes passed and unrelated calculations merged | Prefix matching and proof-only keys | Evidence identity | Studio replay | Full quote spans and common finding key for parser, pins, ledger and export | scripts/studio-evidence.mjs through registry replay | 2 API | 1.07 s | Original code accepted changed 25th token at line 6, covered different locations, challenge and imported reviews |
| 2026-12-15 | Wordmark split at 1080px without horizontal scroll | Fixed navigation links crowded the flexible brand | Header wrapping | Launch screenshot | Keep brand on one line and move links into Menu earlier | scripts/header.cjs at 14 widths in check-contributions.sh | 4 test | 3.3 s | Original production header had two lines at 1080px. above: font shaping and flex sizing depend on browser layout and viewport, outside schema, API and static analysis |

15 December 2026 · Spreadsheet reports. Four failing fixtures caught lost row numbers, truncated coverage, false exactness and inconsistent power conversion. The reader now refuses oversize inputs, preserves empty rows, discloses missing comparisons and applies one scale to both the test and formula. Above: file contents and measurement units vary at runtime. Loader checks and numerical regression tests cover those boundaries.

15 December 2026 · Strict comparisons. The old proof engine and paper scanner both flagged z = 6.00, p < .00000001. The shared proof comparison now keeps numerical uncertainty out of mismatch territory. Scanner decisions require the whole rounding interval to support the claimed significance. scripts/thresholds.test.mjs failed on both original paths and checks both directions, Fisher, predictive values and a genuine contradiction.

15 December 2026 · Starting a PDF review from home hit “Object.defineProperty called on non-object” while loading the bundled PDF reader in development. Serve the pinned reader and its worker as browser modules. scripts/audit-entry.cjs exercises the PDF path through provider selection, review and a private decision, and reports extraction failures at the form.
