# Open Verification Ledger & Workbench Bounded Context

`pubbug` is the **Open Verification Ledger & Workbench** bounded context of the Bunsen + PubBug science validation platform. The cross-repo ubiquitous language and architecture contracts live in `bunsen-site/DOMAIN.md`, `bunsen-site/GLOSSARY.md`, and `bunsen-site/docs/adr/`.

## Responsibility Boundary

- **Owns:** The open DOI-indexed `InvestigationCase` ledger (`/cases`, `/cases/[id]`, `/api/cases`, `/api/cases/[id]`), `ScholarlyWork` dossiers (`/paper/[...id]`), immutable `Dialogue` records (`/records/[number]`), browser-local Audit Studio & Forensic Lab, statistical calculators (`/tools/[slug]`), Chrome extension, Desktop Companion, CLI, and MCP server (`get_case` and forensic tools).
- **Does not own:** Private discovery sweeps (`bunsen-forensics`), cryptographic notarization (`bunsen-site`), or editorial magazine projections (`bunsen-site`).

## Canonical URL Contract

Every aggregate uses neutral, epistemically accurate URLs that never encode conclusions or accusations before verification:

- **`InvestigationCase` (Aggregate Root):** `/cases/[id]` (directory at `/cases`, REST at `/api/cases/[id]`). Legacy and shorthand routes (`/bug/[id]`, `/checks/[slug]`, `/pcve/[id]`) resolve strictly as HTTP 308 permanent redirects to `canonicalPath`.
- **`ScholarlyWork` (Entity, identity = canonical DOI):** `/paper/[...id]`.
- **`Dialogue` / `RightOfReply` (Entity):** `/records/[number]`.
- **Contributor Profile:** `/people/[handle]`.

## Epistemic Lifecycle

A paper collects cases and discussion. Each case asks one question about a specific result. A private check does not publish a case. A public submission starts open for community review. Source analysis and independent community review are separate.

A reproduction or challenge applies to one case. A challenge takes precedence over a reproduction. Ordinary discussion, replies and uncertain assessments leave the case status unchanged. An older assessment of a versioned claim counts only when its saved review record identifies the same case and revision.

Corrected, retracted, withdrawn and overturned records retain their status when a new review arrives. A correction to one result does not resolve other questions about the paper.

Using `/cases/[id]` instead of `/bug/[id]` keeps URLs aligned with `InvestigationCase`, `CaseId`, `/api/cases/[id]`, and the four `EpistemicClass` speech contracts (`mathematical-contradiction`, `artifact-anomaly`, `software-defect`, `documented-record`).

## Product Surface Pillars & Privacy Boundaries

All user-facing views are organized under four explicit bounded surfaces (`src/lib/domain/surface-architecture.ts`):

1. **Public Verification Ledger (`ledger`):** `/cases` (canonical filterable directory), `/cases/[id]`, `/checks` (question-first triage queue), `/paper/[...id]`, `/records/[number]`, `/missions`, `/missions/[id]`, `/weekly/[slug]`.
2. **Private Local Workbench (`workbench`):** `/studio`, `/lab`, `/preflight`, `/notebook`, `/tools`, `/tools/[slug]`, `/tools/source-data-checker`, `/screen`, `/supplements`, `/workbench`, `/audit`. Every checking surface declares an explicit `PrivacyBoundary`:
   - `local-browser` (100% client-side, never uploaded or stored),
   - `isolated-preflight` (zero-retention pre-publication gate, zero write path to public ledger),
   - `identifier-lookup` (local files stay in browser; DOI/PMID/arXiv IDs query scholarly indexes),
   - `server-analyzed` (public text scan; warns users not to submit unpublished manuscripts).

   For AI manuscript verification (`/notebook`, `/studio`), unpublished drafts carry an explicit **`CustodyClass`**:
   - **`browser-only`**: Deterministic local pre-scan (arithmetic, Statcheck, GRIM, ML bounds, clinical tables, wording) with zero network traffic. Always runs as Layer 0 and deterministically replays AI math candidates.
   - **`user-managed-ai`**: Draft goes straight from the browser or local companion (`127.0.0.1:3976`) to the user's own AI provider (OpenAI, Anthropic, Gemini, OpenRouter, Ollama) or local CLI subscription. Zero PubBug server hop.
   - **`pubbug-zero-retention`**: Draft is processed in memory via PubBug's stateless `/api/private-audit` relay funded by the shared `validator_credits` / `validator_shot_tokens` wallet and atomic `credit_runs` state machine (`standard` = 1 credit, `cross_model` = 2 credits). Manuscript bytes, filenames, prompts, and findings are discarded immediately; only non-sensitive accounting receipts (`runId`, `tier`, `model`, `cost`) are recorded, and failed or timed-out runs auto-refund. Private reviews have zero write path into `InvestigationCase` or `entries`.
3. **Community & Governance (`community`):** `/community`, `/contribute`, `/review`, `/moderation`, `/ideas`, `/journal-club`, `/participation`, `/start`, `/join`, `/me`.
4. **Agent & Compute Infrastructure (`infrastructure`):** `/agents`, `/compute`, `/companion`, `/extension`.

## Live Sync State Contract

Views that combine the bundled verification ledger with optional live community store telemetry declare a clear `LiveSyncState` (`live` | `static-ledger` | `offline`). Static-ledger pages always render full verified ledger metrics and cases even when the live store is unreachable; store-only views distinguish `offline` from empty data.

## Publication and review

PubBug owns the permanent finding, its proof archive, revision history, community reviews and journal updates. Bunsen contributes timestamped evidence and publishes investigations. A report by the original contributor is separate from a reproduction submitted to PubBug. A challenge does not establish that the finding was wrong. A public update to a post is separate from journal action.

Write the full reader article following AGENTS.md before importing a new or revised finding. Publish an approved contribution from the PubBug checkout with `python3 scripts/publish-records.py /path/to/bunsen-site BSN-P-XXXXXXXX`. Commit both article files, the ledger and proof directory together. Only maintainers can release a record under Bunsen’s identity. Read the resulting `/api/v1/cases/{caseId}/packet` and compare the revision and archive SHA-256 before deploying an article. Case IDs persist across slug changes. Older proof archives stay available. The original signed evidence is preserved byte for byte.

Reviews carry caseId and claimRevisionHash. A DOI identifies a paper and may contain several findings. Paper discussion does not vote on findings. The migration pins in data/review-pins.json identify public entry numbers and creation times matched to the finding and its revision at cutover. Earlier submissions did not capture the hash at submission time.
