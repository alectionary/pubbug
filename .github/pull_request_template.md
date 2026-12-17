## What changed?

## How did you verify it?

For calculations, include an independent reference, assumptions, a passing example and a counterexample. Mention any agent assistance. Use only material you can share publicly.

## Methodology & detector provenance (if adding or changing a check)

Skip this section for routine UI, copy, or dependency updates. When changing `src/lib/forensics/`, `src/lib/proof.ts`, or `docs/audit-checks.md`, include:

- **Study or case that motivated it:** Link the paper DOI, PubBug case/record URL, or fixture where the issue came up.
- **Per-study TP / FP bottom line (before → after):** Include a short table or bullet tally for each motivating study and negative control showing:
  - True positives (TPs) newly caught or strengthened (`before → after`)
  - Automated detector false positives (FPs) eliminated (`before → after`) and any analytical/framing overclaims prevented
  - Negative-control specificity (clean sheets, tables, or rows checked with `0` new FPs)
- **Provenance & license:** Link the exact commit and file for any adapted MIT-licensed peer project or published method (or state "original"), and update [`docs/peer-projects.md`](docs/peer-projects.md) if crediting a peer repository.
