# Following a revised estimate into a second analysis

- **Date:** 2027-01-02
- **Verdict:** adopt
- **Outcome:** The standard page now exposes the existing two-record exercise. Reader comprehension remains unmeasured.

## Claim

A matching local calculation can hide reliance on an earlier source. Can a reader distinguish these outcomes with the same files as the offline checker?

## Evidence

At 99d1748f the web editor checked one file. The starter kit test in scripts/open-result.test.mjs expects zero flags with the original source and two with the simulated revision. The dependent arithmetic still matches. The original subtraction retains its inputs. This tests a hypothetical transcription change, with no inference about the published study (P1).

## Decision

Use the same comparison functions in the browser, preserve exact file bytes for revision checks (P4, G2) and read selected files locally (P2). The workbench test checks the downloaded report against the original pin and rejects a repeated version. A different snapshot warrants human review even when the cited value survives. No published case or stamp changes.
