# Which errors can the manuscript checker find?

The public benchmark tests the local scanner used by Author Review on short passages. It measures whether the scanner raises a numerical concern on each passage. Inspect the evidence before attributing a hit to the intended cause. A correct flag does not establish that a conclusion changes. This test cannot rank whole-paper reviewers.

From a checkout with Node 22 and `corepack pnpm install --frozen-lockfile`, run

```sh
node scripts/benchmark-open.mjs summary all
node scripts/benchmark-open.mjs audit development > audit.json
node scripts/benchmark-open.mjs blind reserve > inputs.json
node scripts/benchmark-open.mjs run reserve > pubbug.json
node scripts/benchmark-open.mjs score reserve pubbug.json > results.json
```

A comparison tool receives only the array of opaque IDs and text in inputs.json. Return a JSON array with each ID and a verdict of `flag`, `clear` or `abstain`. Add an optional evidence field for review. Each numeric concern is a flag. A clear response requires at least one recognized calculation and no numerical flag. An uninterpretable passage calls for abstention. The local adapter ignores wording flags. A clear response can miss an error elsewhere in the passage.

Scores separate false alarms, missed errors marked clear, explicit abstentions and missing responses. Detection divides true flags by all targeted errors, including those without an answer. Cleared controls likewise uses every control. Precision divides true flags by all flags and is undefined when there are none. Without negative examples this ratio cannot measure discrimination. Coverage counts explicit flags and clear responses. Never compare precision across tracks with different error rates. Use the same input digest when comparing reviewers.

## What the examples represent

- **Reconstructed** uses arithmetic restatements of published corrections paired with controls. Each [Europe PMC notice](../data/benchmark-regressions.json) has a table or passage locator and assumptions. Find the notice at `https://pmc.ncbi.nlm.nih.gov/articles/PMC<number>/`. The conversion in [PB-001](https://doi.org/10.1016/j.chemosphere.2024.143903) removes units and thousands separators. This measures arithmetic after normalization, separately from original formatting.
- **Historical** retains the archived PubBug excerpt for that conversion. An abstention here shows why normalization matters.
- **Conditional** contains the other [PubBug case excerpts](../data/cases.json). They describe expected checks under each case's assumptions. Some excerpts alone lack context. They are neither confirmed corrections nor independent test data.
- **Synthetic** contains 500 deliberately inconsistent examples and 500 matched controls across multiplication, percentages, interval containment and F tests. These controlled templates check regressions. They cannot establish performance on 500 independent manuscripts.

The first hexadecimal digit of the source identifier's SHA-256 assigns 0–3 to reserve and the rest to development. Variants from the same source stay together. This split is reproducible and public. Anyone with the repository can reconstruct the labels. The public reserve has been run during development. For an independent estimate, have outside adjudicators retain new examples privately, freeze candidate software before release of inputs, group related publications and datasets, and compare responses before revealing labels. Do not send unpublished drafts to this repository.

## Turn a correction into a regression

The [candidate list](../data/benchmark-candidates.json) freezes the first page of a Europe PMC query for open-access errata containing quantitative and correction language, retrieved 20 December 2026. Entries identify the original PubMed record, notice PMCID and notice DOI. The snapshot retains one notice per original PMID and requires a single MED “Erratum for” link. It includes notices unrelated to numerical errors. These records have no automatic score.

1. Refresh with `node scripts/benchmark-intake.mjs > candidates.json` or pass a saved Europe PMC JSON response as the first argument. The output includes the request and raw response digest. Preserve previously curated links when merging a new page.
2. Read the notice and original record. Identify a specific before and after comparison, its location, and assumptions. If the correction alone cannot establish what the checker should do, leave it in the queue.
3. Add a paired entry to [benchmark-regressions.json](../data/benchmark-regressions.json) using the existing fields. Keep the two passages identical except for the correction. Reproduce the miss with `node --test scripts/benchmark-open.test.mjs` before changing the scanner.
4. Add a focused check and negative examples representing legitimate exceptions. Run the tests again and inspect both outcomes in the audit. Review the primary evidence independently before including the case in an external evaluation.

[PMC13777352](https://pmc.ncbi.nlm.nih.gov/articles/PMC13777352/) shows the limitation of a percentage-only check. Both 244/259 and 246/259 round to their respective printed percentages. With 13 participants in the first of two exhaustive groups, 259 minus 13 leaves 246. The new check compares those counts only when the text explicitly identifies a remainder and repeats the denominator.

## Replay the local scanner on Bunsen manuscript extracts

Use the [Bunsen journal correction study](https://bunsen.science/benchmark/natural/) extraction folders. Each folder needs its original manifest.json, input and keys. Run the following in a PubBug checkout with dependencies installed.

```sh
node scripts/benchmark-manuscripts.mjs /path/to/fresh /path/to/legacy /path/to/combined /path/to/trial
```

The scanner reads the original extract before opening the correction key. It checks hashes for the extract, key and any replacement it scans. An overlap means a unique numerical flag or design risk intersects a changed table cell or the literal original phrase. The replacement is an isolated table or sentence. It loses manuscript context. The scanner can flag an unrelated value in that region, and multiple flags can refer to the same discrepancy. Overlaps require adjudication. Absence of overlap can reflect normalization, ambiguous excerpts or an unsupported test. The unmatched count covers papers with no included flag or arithmetic match from the notebook. These public development cohorts cannot serve as a secret holdout. Keep source text out of version control.

[Recorded run](../data/benchmark-manuscripts.json) uses the four public Bunsen cohorts in the command order above. The first run (`replay`) used the local scanner before integrating the Bunsen recovery checker. The second (`exact`) included up to three unique Bunsen leads per source after repeated rows and unsupported evidence were excluded. It also suppressed leads already covered by a quoted local flag. Bunsen leads with explicit column indices use the matching cell in the pipe-delimited extract. The archived results list overlapping case tokens and the number of flags in each isolated replacement. A zero does not establish a correct diagnosis. Of 456 papers, 89 and 171 respectively drew a flag and 5 and 61 respectively had a location overlap. This set includes development data. Never report these counts as precision, sensitivity or independent validation.
