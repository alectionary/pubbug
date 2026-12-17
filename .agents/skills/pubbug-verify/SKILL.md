---
name: pubbug-verify
description: End-to-end verification skill for PubBug (Clearinghouse API v1, Pre-Publication Gate, DDD epistemic records, MCP tools, Chrome extension, and TLA+ formal model). Use before shipping any PubBug domain, API, CLI, or UI change.
---

# PubBug End-to-End Verification

Run this verification harness whenever editing `src/`, `bin/`, `data/`, `docs/`, `formal/`, or `scripts/` in `pubbug`.

## Quick Run (Local Gate)

```bash
node scripts/verify-pubbug.mjs
```

This single command drives every real verification signal and fails fast on any regression:

1. **Strict Lint (`corepack pnpm lint`)** — Runs `oxlint --deny-warnings` across `src`, `scripts`, `bin`, `store`, `extension`, and `next.config.ts`.
2. **TypeScript Typecheck (`corepack pnpm typecheck`)** — Verifies `tsc --noEmit` across all App Router routes, Clearinghouse API v1, Pre-Publication Gate, and domain modules.
3. **Feedback Net & Extension Parity (`netcheck.py`, `package-extension.py --check`)** — Confirms `NET.md` guards and Chrome extension index alignment.
4. **Registry, Ledger & Immediate-Visibility Replay (`verify-registry.mjs`, `moderation.mjs`)** — Replays all typed proofs, checks `data/ledger.json` alignment with `bunsen-site`, and validates immediate community visibility.
5. **Unit & Integration Tests (`node --test scripts/*.test.mjs`)** — Exercises `clearinghouse-and-preflight.test.mjs` (batch DOI lookup, `Severity × DownstreamImpact` filtering, `maxFpr` calibration ceiling, JATS XML local screening, CLI `pubbug preflight --sarif`), `domain-and-agent-surface.test.mjs`, `api-routes.test.mjs`, `proof-engine.test.mjs`, and forensics accuracy suites.
6. **Formal TLA+ Verification (`bash formal/run-tlc.sh`)** — Exhaustively checks `formal/PubBugClearinghouse.tla` across 7 invariants and confirms 6/6 negative-control escape proofs fail as expected.

## Heavy Linux Build & Browser Gate (Run via Fleet Pool)

```bash
gate-run -C . -- "bash scripts/gate.sh"
```

## Post-Deploy Live Verification

After shipping to production:

```bash
node scripts/verify-pubbug.mjs --live
```

This additionally probes live `https://pubbug.org/api/v1/calibrations`, `https://pubbug.org/api/v1/cases?priorityTier=P0`, `POST https://pubbug.org/api/v1/lookup` (verifying both matched DOIs and honest absence notes), and `scripts/check-public.sh`.
