# Project Goals

How success is measured for `pubbug`, overall and per subsystem. Every goal has
a metric, a baseline measured against the real system, a target, a guardrail,
and a reproducible method. Ordering = priority when goals conflict.

## Project goals

### G1 — Fast, lean public ledger pages

- **Metric:** HTML transfer size (KB) and end-to-end HTTP 200 response time (ms) for `/` and `/cases`
- **Baseline:** `/` = `108.6 KB` (`108,634 B`) in `207.3 ms`; `/cases` = `1.54 MB` (`1,536,001 B`, `87.6%` inline RSC payload) in `4,247.6 ms`, measured 2027-01-01
- **Target:** `/` < `150 KB` and < `500 ms` (standard); `/cases` < `300 KB` and < `800 ms` by 2027-02-01
- **Guardrail:** Zero missing server-rendered case links or SEO `noindex` regressions (`scripts/seo.test.mjs` passes and `/cases` returns HTTP 200)
- **Method:** Python `urllib.request` timed GET with browser `User-Agent` against `https://pubbug.org/` and `https://pubbug.org/cases`

### G2 — Complete, revision-pinned proof and article integrity

- **Metric:** Share of bundled ledger cases with open replay scripts, exact source coordinates, non-drifted stamps, and passing reader articles
- **Baseline:** `300/300` open scripts, `300/300` `public/proof` bundles, `276/276` stamped paper cases (`0` drifted revision stamps), `296/300` exact coordinates, `301` article openings/bodies passing `check-articles.mjs`, measured 2027-01-01
- **Target:** `300/300` (`100%`) exact coordinates, `0` drifted revision stamps, and `0` article check errors by 2027-02-01 (standard thereafter)
- **Guardrail:** `node scripts/check-articles.mjs` exits `0` and zero articles advance `claimRevisionHash` without matching evidence hashes
- **Method:** `node scripts/check-articles.mjs` and summary inspection of `data/ledger.json` (`summary.withOpenScript`, `summary.withExactCoordinates`, `summary.driftedRevisionStamps`)

### G3 — Responsive, reliable Clearinghouse v1 API for agents and extensions

- **Metric:** HTTP 200 latency (ms) across `/api/v1/cases?limit=5`, `/api/v1/calibrations`, and `/api/dataset`
- **Baseline:** `/api/v1/cases?limit=5` = `1,996.3 ms` (`25.4 KB`, `total=618`); `/api/v1/calibrations` = `606.5 ms` (`8.2 KB`, `12` detectors); `/api/dataset` = `252.1 ms` (`29.4 KB`, `20` items), measured 2027-01-01
- **Target:** All three endpoints < `500 ms` warm and HTTP 200 across both browser and non-browser API client UAs by 2027-02-01
- **Guardrail:** `pubbug-web` V8 old-space stays capped at `<= 384 MiB` (`>= 256 MiB` below `704 MiB` `MemoryHigh`) with `0` `revalidate`/`force-cache` fetch leaks (`scripts/memory-cache-bounds.test.mjs`)
- **Method:** Timed GET probes to `https://pubbug.org/api/v1/cases?limit=5`, `https://pubbug.org/api/v1/calibrations`, and `https://pubbug.org/api/dataset`, plus `node --test scripts/memory-cache-bounds.test.mjs`

### G4 — Class-killing regression and formal invariant coverage

- **Metric:** Fraction of documented `NET.md` escapes guarded at rungs 1–4 plus formal TLA+ spec count
- **Baseline:** `56/56` (`100%`) escapes guarded at rungs 1–4 across `13` active signals (`238` test scripts, `8` TLA+ specs in `formal/`), measured 2027-01-01
- **Target:** Maintain `100%` rung 1–4 guard coverage on all new escapes and `0` formal guard failures (standard)
- **Guardrail:** Inner test checks remain deterministic offline (`PUBBUG_LIVE=0`) and never weaken strict `tsconfig.json` or `oxlint` rules
- **Method:** `python3 scripts/netcheck.py NET.md` and `node scripts/formal-verify.mjs --prove-guards`

## Subsystem goals

### Cases Directory (`src/app/cases/`) → serves G1

- **Metric:** Inline RSC `self.__next_f` payload size (KB) embedded in initial `/cases` HTML
- **Baseline:** `1,345.1 KB` (`87.6%` of `1,536.0 KB` HTML, serializing `292` distinct `BSN-*` caseIds), measured 2027-01-01
- **Target:** `< 200 KB` inline RSC payload on `/cases` by 2027-02-01
- **Guardrail:** All published cases remain filterable via search/triage presets and indexable via `/sitemap.xml` and server-rendered pagination links
- **Method:** Python regex sum of `<script>` tags containing `self.__next_f` from `https://pubbug.org/cases`

### Browser Extension & Packaged Artifacts (`extension/`, `public/`) → serves G2

- **Metric:** Byte-for-byte parity between source files and packaged extension index/ZIP
- **Baseline:** `package-extension.py --check` exits `0` in `< 0.1 s` with `0` stale or missing entries, measured 2027-01-01
- **Target:** `0` packaging drift on every PR touching `extension/` or `data/` (standard)
- **Guardrail:** Matching runs strictly locally in the browser with zero external manuscript upload
- **Method:** `python3 scripts/package-extension.py --check`

### Community Store & Swarm Backbone (`store/`, `formal/`) → serves G3, G4

- **Metric:** Formal TLA+ safety/liveness specs and transactional idempotency/CAS guards passing
- **Baseline:** `8` TLA+ specs in `formal/` (`AgentOnboarding`, `AgentVerificationMesh`, `PubBugModeration`, `PubBugClearinghouse`, `PubBugClearinghouseEscapes`, `PrivateAuditCredits`, `PubBugIdeas`, `SwarmBackbone`) and `0` drifted revision stamps, measured 2027-01-01
- **Target:** `100%` of state-transition changes to `store/store.mjs` and `store/rules.mjs` verified by TLC + executable conformance tests (standard)
- **Guardrail:** Zero silent state mutation on failed lease CAS, stale `claimRevisionHash`, or duplicate idempotency key
- **Method:** `node scripts/formal-verify.mjs --prove-guards && bash formal/run-tlc.sh`

## Met goals

- 2027-01-01 — Homepage RSC payload reduction met at `108.6 KB` (`207.3 ms`, commit `7fdcb112`, target was `< 150 KB` and `< 500 ms`).
