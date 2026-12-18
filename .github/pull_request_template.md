## What changed?

## How did you verify it?

For calculations, include an independent reference, assumptions, a passing example and a counterexample. Mention any agent assistance. Use only material you can share publicly.

## Methodology & detector provenance (if adding or changing a check)

Skip this section for routine UI, copy, or dependency updates. When changing `src/lib/forensics/`, `src/lib/proof.ts`, or `docs/audit-checks.md`, keep every change scannable on **one row per issue** (connecting the fix/detector, where the bug or gap came from, the motivating study/case/record, and the empirical `before → after` result):

### Summary of Changes, Bug Origin & Impact

| Fix / Capability & Location | Bug / Gap Origin (PR / Commit) | Motivating Study (DOI · Case · Record) | Impact (`before → after`) |
| :--- | :--- | :--- | :--- |
| _e.g. Shared `<f .../>` parser ([`xray-sheet.ts`](src/lib/forensics/xray-sheet.ts))_ | _e.g. commit `abc1234` / PR `#24` (or "New detector")_ | _e.g. Author (Year), DOI · Case ID · Record URL_ | _e.g. `10 → 0` FPs; `0 → 2` TPs; negative controls clean_ |

*(Split into **FP Fixes** and **New / Restored Detectors** tables if a PR includes both.)*

### Per-Study TP / FP Scorecard (`before → after`)

| Study (Case · Record) | TPs / Coverage (`before → after`) | FPs (`before → after`) | Negative Controls Checked (`0` new FPs) |
| :--- | :--- | :--- | :--- |
| _Author (Year) · Case · Record_ | _`0 → 2` (...)_ | _`6 → 0` (...)_ | _Clean sheets/tables checked_ |

- **Provenance & license:** Link the exact commit and file for any adapted MIT-licensed peer project or published method (or state "original"), and update [`docs/peer-projects.md`](docs/peer-projects.md) if crediting a peer repository.
