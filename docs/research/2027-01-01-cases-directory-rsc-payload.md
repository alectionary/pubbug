# Research: Cut `/cases` inline RSC payload using the homepage projection pattern

- **Date:** 2027-01-01
- **Verdict:** adopt
- **Ask from:** Live baseline audit of `https://pubbug.org/` vs `https://pubbug.org/cases` after homepage RSC optimization (`7fdcb112`)
- **Outcome:** pending

## Claim

Applying the same slim row-projection and deferred-detail pattern used on `/` (`7fdcb112`) to `/cases` will cut `/cases` HTML transfer size from `1.54 MB` to `< 300 KB` and end-to-end latency from `4.25 s` to `< 800 ms` without breaking SEO indexability or interactive filtering, consistent with P5 and G1.

## Principles check

- **P5** (Bounded Memory and Predictable Latency Over Unbounded Caching): Directly supports cutting unnecessary per-request serialization and transfer bloat on uncached dynamic HTML (`Cache-Control: private, no-cache, no-store`).
- **P1** (Observable Evidence Over Accusation) and **P4** (Offline Reproducible Proofs Over Opaque Claims): Slimming directory card payloads must preserve exact case IDs, canonical `/cases/[id]` links, and proof/status badges without altering evidence semantics.

## Goals check

- Serves **G1** (Fast, lean public ledger pages) and its subsystem goal **Cases Directory (`src/app/cases/`)**: baseline `/cases` is `1,536.0 KB` (`4,247.6 ms`) with `1,345.1 KB` (`87.6%`) inside `self.__next_f` RSC script chunks, versus `/` at `108.6 KB` (`207.3 ms`).
- Guardrails at risk: SEO crawlability (`scripts/seo.test.mjs`), full filter/triage preset parity (`09d5f6a2`), and zero `MemoryHigh` regression (`scripts/memory-cache-bounds.test.mjs`, G3).

## Cheapest falsifying check

Rung 2 (measure what exists): Fetch live `https://pubbug.org/cases` and `https://pubbug.org/` at HEAD `c1b78605` (2027-01-01), measure total response bytes, end-to-end latency, script vs. markup split, and distinct `BSN-*` caseIds serialized into `self.__next_f`.

Pre-registered thresholds:
- **Adopt** if `/cases` exceeds `500 KB` AND `> 60%` of response bytes come from inline RSC `self.__next_f` serialization.
- **Reject** if `/cases` latency is caused solely by upstream store RPC time while HTML payload is already `< 300 KB`.

## Evidence

Measured 2027-01-01 against production (`https://pubbug.org`, browser `User-Agent`, Python `urllib.request`):

- `https://pubbug.org/`: HTTP `200`, `207.3 ms`, `108,634 B` (`108.6 KB`), `Cache-Control: private, no-store`.
- `https://pubbug.org/cases`: HTTP `200`, `4,247.6 ms`, `1,536,001 B` (`1.54 MB`), `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate`.
- Breakdown of `/cases` (`1,536,001 B`):
  - `self.__next_f` RSC chunks (2 tags): `1,345,145 B` (`87.6%`), dominated by a single `1,345,102 B` push serializing `292` distinct `BSN-*` case records inline.
  - JSON-LD `<script>` blocks: `19,578 B` (`1.3%`).
  - Non-script HTML markup: `168,889 B` (`11.0%`).
- Under non-browser UAs (`curl` default and custom probe UA), `/cases` timed out at `8–10 s` while `/` succeeded in `173.6 ms` on the probe UA.

Observation: `87.6%` of `/cases` transfer size is a single inline RSC payload carrying full metadata for 292 cases on initial render, making `/cases` `14.1×` larger and `20.5×` slower than `/`.

## Verdict and next step

**Adopt.** Both adopt thresholds tripped decisively (`1.54 MB > 500 KB` and `87.6% > 60%` inline RSC payload). Next step: project `/cases` initial server render to a minimal table/card DTO (or paginate initial page + fetch full search index lazily as `/` did in `7fdcb112`), then re-measure `/cases` bytes, latency, and `scripts/seo.test.mjs` and record the before/after numbers in `**Outcome:**`.
