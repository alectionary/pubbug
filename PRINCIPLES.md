# Design Principles

The durable decision rules for `pubbug`, in priority order. When two principles
conflict, the earlier one wins. Agents: load this file before proposing options
on any tradeoff. Humans approve changes to this file.

## P1 — Observable Evidence Over Accusation

**Rule:** When punchy framing or misconduct language conflicts with strict epistemic restraint, we choose neutral, observable comparisons paired with benign alternatives and never infer author intent.
**Because:** PubBug is an open verification ledger, not a misconduct court (`DOMAIN.md`, `GLOSSARY.md`); overclaiming a mismatch undermines trust with scientists, journals, and authors exercising right-of-reply.
**Example:** Canonical routes use `/cases/[id]` instead of `/bug/[id]` (`DOMAIN.md`), `AGENTS.md` forbids accusation framing in articles, and `scripts/check-articles.mjs` plus `scripts/article-publication.test.mjs` verify reported vs. calculated quantities against the pinned record.

## P2 — Local Custody Over Hosted Convenience

**Rule:** When hosted draft convenience conflicts with author privacy and custody boundaries, we choose browser-local execution with zero upload and zero write path into the public ledger.
**Because:** Researchers will not pre-check unpublished manuscripts if a draft can leak to a server or accidentally create a public `InvestigationCase` (`DOMAIN.md` `CustodyClass`).
**Example:** `/author-review`, `/notebook`, and `/preflight` run deterministic Layer-0 checks in-browser, optional AI goes straight to the user's provider or local `127.0.0.1:3976` companion, and retired hosted checkout routes return HTTP 404 (`NET.md` 2026-12-19).

## P3 — Immediate Visibility Over Moderation Deadlock

**Rule:** When pre-publication vote gating conflicts with timely open verification and right-of-reply, we choose immediate visibility for structurally valid submissions and let independent reproductions or challenges advance epistemic status.
**Because:** Pre-publish `±2` vote walls deadlocked early community submissions and delayed author responses without adding mathematical verification (`DOMAIN.md`, `bunsen-site/docs/adr/0002`).
**Example:** `store/store.mjs` and `store/rules.mjs` enforce structural evidence gates, transactional idempotency (`f5b0ad71`), and revision-pinned assessments (`caseId` + `claimRevisionHash`), where challenges take precedence over reproductions and post-hoc moderation handles abuse.

## P4 — Offline Reproducible Proofs Over Opaque Claims

**Rule:** When arbitrary executable snippets or unverified summaries conflict with deterministic typed proofs, we choose self-contained, offline-replayable calculations pinned to exact source revisions and SHA-256 archives.
**Because:** A scientific discrepancy only earns standing when an independent reader, browser workbench, or MCP agent can replay the exact arithmetic without trusting our prose (`README.md`, `src/lib/proof.ts`).
**Example:** `node bin/pubbug.mjs replay pubbug.json` replays `/api/dataset` offline against typed `ProofMethod` evaluators, `public/proof/<caseId>/<sha>/` preserves signed evidence byte for byte, and arbitrary code snippets under legacy `/api/pcves` were retired.

## P5 — Bounded Memory and Predictable Latency Over Unbounded Caching

**Rule:** When default Next.js fetch caching or per-chunk module caches conflict with steady cgroup memory and fast public reads, we choose `cache: "no-store"` with bounded process-shared LRUs, explicit stream cancellation, and isolated crawler queues.
**Because:** Unbounded fetch-cache churn and chunk-duplicated caches drove `pubbug-web` to its `704 MiB` `MemoryHigh` ceiling and stalled homepage renders for >30s under crawler bursts (`NET.md` 2026-12-27, 2026-12-31, 2027-01-01).
**Example:** Commit `6f33ddea` consolidated 10 multi-chunk caches into `process-cache`, pooled read-only SQLite handles via `sqlite-pool`, capped `cacheMaxMemorySize` at `4 MiB`, and enforced `>= 256 MiB` heap headroom in `scripts/memory-cache-bounds.test.mjs`.

## P6 — Open Verification Ledger Over Feature Sprawl

**Rule:** When secondary experiments like versioned preprints conflict with DOI verification lookup, case dossiers, and private draft screening, we choose the verification ledger and local workbench as the primary product identity.
**Because:** Diluting the homepage and navigation into a generic preprint server confuses readers and pulls engineering away from verified claims (`DOMAIN.md`, commit `fee62c7b`).
**Example:** Commit `fee62c7b` repositioned PubBug around DOI lookup, `/cases`, `/great-ai-audit`, `/author-review`, and `/swarm`, keeping `/preprints` and `/publish` explicitly secondary (`DOMAIN.md`).

## Changelog

- 2027-01-01 — Initial set mined from `DOMAIN.md`, `GLOSSARY.md`, `AGENTS.md`, `NET.md`, `README.md`, and recent commit history (`fee62c7b`, `6f33ddea`, `f5b0ad71`, `c1b78605`).
