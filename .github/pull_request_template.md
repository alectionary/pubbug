## What changed?

*(Deep-link every cited PR, commit SHA, DOI, PMC ID, PubBug case/record ID, and repo or peer file path using explicit markdown URLs pinned to a commit SHA rather than mutable branch names or bare `#NN` / backticked SHAs.)*

## How did you verify it?

For calculations, include an independent reference, assumptions, a passing example and a counterexample. Mention any agent assistance. Use only material you can share publicly.

## Methodology & detector provenance (if adding or changing a check)

Skip this section for routine UI, copy, or dependency updates. When changing `src/lib/forensics/`, `src/lib/proof.ts`, or `docs/audit-checks.md`, keep every change scannable on **one row per issue** (connecting the fix/detector, which PR or introducing commit created the bug or gap, the motivating study/case/record, the empirical `before → after` result, and how our implementation compares to any MIT peer project):

### Summary of Changes, Bug Origin & Peer Comparison

| Fix / Capability & Location | Bug / Gap Origin (PR / Commit) | Motivating Study (DOI · Case · Record) | Impact (`before → after`) | Peer Inspiration vs. Our Implementation |
| :--- | :--- | :--- | :--- | :--- |
| _e.g. Shared `<f .../>` parser ([`xray-sheet.ts`](src/lib/forensics/xray-sheet.ts))_ | _e.g. PR `#24` (or commit `abc1234` via `git blame` if no PR; or "New detector")_ | _e.g. Author (Year), DOI · Case ID · Record URL_ | _e.g. `10 → 0` FPs; `0 → 2` TPs; negative controls clean_ | _e.g. Inspired by `owner/repo@sha` (tighter because ...), or "PubBug-original"_ |

*(Split into **FP Fixes** and **New / Restored Detectors** tables if a PR includes both.)*

### Per-Study TP / FP Scorecard (`before → after`)

| Study (Case · Record) | TPs / Coverage (`before → after`) | FPs (`before → after`) | Negative Controls Checked (`0` new FPs) |
| :--- | :--- | :--- | :--- |
| _Author (Year) · Case · Record_ | _`0 → 2` (...)_ | _`6 → 0` (...)_ | _Clean sheets/tables checked_ |

### Peer Coverage & Credit

- **Peer coverage ledger:** List only MIT peers from [`docs/peer-projects.md`](docs/peer-projects.md) actually executed or inspected at their current commit SHA for this PR (never cite a peer from memory of an earlier batch, and do not list PubBug's own `bunsen` ledger as an external peer).
- **Provenance & license:** Link the exact commit and file for any adapted MIT-licensed peer project or published method (or state "original"), and update [`docs/peer-projects.md`](docs/peer-projects.md) whenever crediting a peer repository.
