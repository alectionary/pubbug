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

Valid community submissions publish immediately (`open`) and advance through peer verification rather than pre-publication hiding:

`open` -> `reproduced` -> `disputed` -> `overturned` | `withdrawn` | `corrected` | `retracted`

Using `/cases/[id]` instead of `/bug/[id]` keeps URLs aligned with `InvestigationCase`, `CaseId`, `/api/cases/[id]`, and the four `EpistemicClass` speech contracts (`mathematical-contradiction`, `artifact-anomaly`, `software-defect`, `documented-record`).
