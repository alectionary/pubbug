# Open Result tests 0.2

Public working draft · PubBug · 19 December 2026

A correct sum can hide an impossible input. If two counts each cover 20 rows, replacing 20 and 20 with 19 and 21 preserves the total. We made that edit to our own summary of a [publisher workbook](https://pubbug.org/standard/trial#BSN-P-36F657D3). The original sum still matched. This extension lets the reader go back to the individual cells.

## Try it

[Download the trial kit](https://pubbug.org/standard/trial/kit.zip) and work inside open-result/0.2. Use Node.js 22 or later. Workbook extraction uses Python 3.10 or later, with no external packages. For the PDF only, install pypdf 7.4.2 in the Python environment used by python3. The checker reads only the local files you provide. The sample records contain addresses for attribution and retrieval.

```sh
node --test conformance.mjs
node run.mjs papers/SOCIAL.json
node run.mjs papers/BSN-P-36F657D3.json workbook.xlsx
node run.mjs papers/BSN-P-27B95CBB.json paper.pdf
node trial.mjs /path/to/source-files
```

SOCIAL uses the abstract of [Camerer et al.](https://pubmed.ncbi.nlm.nih.gov/31346273/). Dividing 13 by 21 gives 61.90476… percent. The reported 62% is compatible. Change recipe.reported to "61" in a copy and run again. A new receipt identifies the hypothetical test. Preserve the published version.

For the third command, save [Watson et al.’s published file](https://static-content.springer.com/esm/art%3A10.1038%2Fs41586-020-03045-2/MediaObjects/41586_2020_3045_MOESM6_ESM.xlsx) as workbook.xlsx without resaving it in Excel. The comparison covers Sheet1 rows 3 through 22 and seven specified pairs. A matching file yields 140 of 140, all exact. This says nothing about why the values agree.

A pasted sentence is only a starting point. The browser recognizes forms like 13 of 21 (62%) or 5/14 (38%). It preserves the displayed precision. Check that the selected numbers describe one unweighted group. They might also refer to different definitions, model estimates or weighted results. The reader withholds the calculation for recognized bounds and approximations such as “more than 9 out of 10”. When dropping the remaining digits would yield the published percentage, it asks the reader to check for truncation. These language cues are incomplete. A passage with no recognized comparison remains unchecked.

The last command checks the full saved trial.json against the reference receipts. Put each workbook in the supplied directory under its case ID with the .xlsx suffix, for example BSN-P-36F657D3.xlsx. Find the links at test.record.sources[0].url in the 21 entries with kind xlsx. Publisher files are distributed separately. Add the [PDF](https://pmc-oa-opendata.s3.amazonaws.com/PMC6821766.1/PMC6821766.1.pdf) as BSN-P-27B95CBB.pdf. With no source files, expect 22 blocked checks and 23 comparisons from transcriptions. Two sums use the original 0.1 replay. They can also be opened directly in the [0.1 editor](https://pubbug.org/standard#write).

## Test format

One UTF-8 JSON object follows the [test schema](https://pubbug.org/standard/0.2/schema.json) and wraps a [0.1 record](https://pubbug.org/standard/0.1/spec.md). Keep the original result bytes for 0.1 reviews and revision history. The test has its own identity. The five required fields are format ("open-result-test/0.2"), record (the complete 0.1 object), claim (local calculation ID), source (direct source ID on that claim) and recipe (one operation below). No additional properties. A target with a built-in replay must use that replay separately. Send one test per calculation. Preserve manual claims, qualifications and failed tests.

A producer MUST identify the exact inputs, units, assumptions, acceptable discrepancy and reason for that choice. Label retrospective selections. Distinguish the paper's authors, people who selected a comparison and people who ran it. Never include a private input in a public record. A checker MUST reject invalid references or fields, must never execute supplied code, and must preserve the evidence level in any reported result.

The receipt names the record, local claim and SHA-256 of the entire test file, including its recipe and whitespace. The sample files use JSON.stringify with two spaces and one trailing newline. Hash the bytes you received. Record a changed test separately even if the answer is unchanged. Checkers validate the embedded record but cannot determine whether a sentence or a choice of columns faithfully expresses the authors’ intent. As in 0.1, producers must use unique JSON keys. JSON.parse cannot detect duplicates after parsing.

### Workbook comparisons

The columns recipe has operation "columns", sheet (exact name), start and end (inclusive one-based row numbers), pairs (distinct strings like "I/R"), scale, offset and limit (decimal strings, scientific notation allowed). The referenced source MUST supply sha256 for the XLSX bytes. Check that digest before extraction. No inferred sheets, realignment, interpolation, dropping blanks, cached formula values or conversion of labels to numbers.

For each row and pair, take the absolute value of right minus (left times scale plus offset). Compare it with the nonnegative inclusive limit in exact decimal arithmetic. Count exact zero separately. Return the total, number within the limit, exact count, per-pair counts and first difference if present. A match requires every comparison to be within the limit. A mismatch needs at least one difference and complete evidence. Missing or changed bytes, a missing cell, formula, nonnumeric cell, ambiguous sheet or unsupported file MUST block the check. A source receipt names the matched file digest. Treat a replacement file as a new version requiring review.

The reference reader accepts ordinary numeric XLSX cells, up to 100,000 comparisons and 64 MiB per XML part. The browser only opens the trial's pinned workbooks. Use a trusted extractor in other environments. Literal decimals have at most 96 characters and absolute exponents up to 320. A match at a declared limit can depend entirely on the choice of limit.

### Drawing comparisons

The drawing recipe names a one-based page number, two lists of zero-based PDF content operation indexes (left and right), a positive count of points, vertical offset and nonnegative limit. Each index starts one polyline at a move operation. Concatenate the complete lines in the supplied order. Read the original PDF only after verifying its SHA-256. The reference profile handles top-level, unrotated, translation-only paths made from move, straight line and stroke operations. It blocks other geometry, changed point counts and unequal horizontal positions. Use the top of the media box as the vertical origin. Compare vertical coordinates as in columns with scale one. Evidence is "drawing".

Only run the PDF adapter on trusted publications. Operation indexes refer to the parsed stream in pypdf 7.4.2. For the pinned page 6 example the largest vertical residual was 0.00160809 PDF units against the previously selected 0.002 limit. Reading decimal coordinates instead of a rendering library’s floating point output changed some values by less than 0.000013 PDF units. This tests the published figure. It cannot establish how the underlying measurements were made.

### Printed comparisons

Each recipe has operation, reported (plain decimal string retaining trailing zeros) and unit (output unit). F, ppv and npv also require the precision fields below. Operands come from the named source's series entries in order. Each label should identify the quantity and its unit. Only the numbers are checked. The verifier takes 0.1 numeric inputs as their shortest round-trip decimal strings. Preserve printed precision separately when required. Reported values are allowed half a unit in the last displayed place on each side, including ties. Compatibility means the intervals overlap, even at a boundary. This conservative policy does not infer a tie-breaking convention.

| Operation | Inputs in order | Constraint |
| --- | --- | --- |
| product | Two factors | Their product |
| ratio | Numerator, positive denominator | Their quotient |
| percent | Nonnegative count, positive total | 100 times count divided by total, unit %. Whole counts with count at most total |
| oddsRatio2x2 | Events and other outcomes for A, then for B | Unadjusted cross-product ratio AD/BC for whole counts with positive denominator, unit odds ratio |
| ciBound | Lower and upper printed endpoints | The estimate falls inside those limits under a bracketing assumption. Some interval methods do not satisfy it |
| accuracyRange | Sensitivity, specificity, shared input decimal places | Between the two rates on one binary confusion matrix. Include input rounding |
| f1Bound | Precision, recall, shared input decimal places | Between zero and the harmonic mean of the upper ends. Assumes the same runs, classes and weights |
| frequency | Positive integer group size | Nearest percentage attainable by a whole number of equally weighted people. Unit % |
| fisher2x2 | Events and total A, events and total B | Two-sided Fisher exact p. Sum probabilities of all tables with the same margins and probability at most that of the observed table. Limit 20,000 observations |
| F | Statistic, numerator and denominator degrees of freedom | Upper-tail p across the range of F values allowed by rounding. Positive integer degrees of freedom up to 100,000 |
| ppv | Sensitivity, specificity and prevalence | Positive predictive value using the same population and threshold |
| npv | Sensitivity, specificity and prevalence | Negative predictive value under the same conditions |

Rate bounds take unit "fraction" or "%" and widen both inputs by half a unit in their last printed place, clipped to their scale. F1 uses concavity of the harmonic mean with common weights. The bound is necessary and may be loose. Other operations take the stated inputs as given. The unrounded value or range is compared before display. Report compatible or outside, always with evidence "transcription". The checker cannot determine whether the transcription, model, rounding assumption or population was right. A mismatch does not assign fault.

For ppv and npv, places is an array of the three printed decimal counts, each an integer from zero through ten. On the fraction scale, with sensitivity s, specificity t and prevalence r, compute sr divided by sr + (1−t)(1−r) for ppv. Compute t(1−r) divided by t(1−r) + (1−s)r for npv. Use the extremes of the three rounding intervals. Both measures increase with sensitivity and specificity. Prevalence has opposite effects. Reject undefined denominators. A study with a different case mix can yield a different answer.

For F, places is the statistic’s decimal count from zero through ten and operator is "=" or "<". The latter uses a strict threshold without widening the threshold itself. When the range of possible p values crosses the threshold, report uncertain. The numerical upper tail uses the incomplete beta function adapted from PubBug’s existing statcheck. A convergence failure or underflow must stop the calculation. Check borderline values with an independent statistical implementation. The Fisher comparison uses integer weights. Its displayed value is an approximation. Neither method checks the choice of statistical test.

The single-test command exits 0 for match or compatible, 1 for mismatch or outside, and 2 for uncertain, blocked or invalid input. A blocked test has no verified source. An invalid test gives an error. Neither supports a negative scientific conclusion. Tests only address their named calculation. Downstream interpretations, evidence quality and independence require separate assessment. Use 0.1 for its native calculations, manual records, reviews and revision history. The trial kit includes those original records when no 0.2 recipe was needed or available.

## How we tested the draft

We froze the list before running the comparisons. The sample came from [PubBug's published workbook and drawing selections](https://github.com/dnncha/pubbug/blob/00093587f06edff63e0e4a2c8a7abf35cc891829/data/trace-excerpts.json) and [20 archived transcriptions](https://github.com/dnncha/pubbug/blob/00093587f06edff63e0e4a2c8a7abf35cc891829/data/cases.json). It includes a historical conversion addressed in a [published correction](https://doi.org/10.1016/j.chemosphere.2024.143903). These are selected examples. We did not reassess every source passage or publish new cases.

For each distinct DOI, we asked whether the operation could run from the specified inputs without first calculating the answer or substituting a summary of the work. We used the original checker on the embedded 0.1 records. It ran two sums. A future general-purpose implementation might express other operations through multiple steps. This experiment measures the direct checks we supplied.

We reserved DOIs whose lowercase UTF-8 SHA-256 begins with 0, 1, 2 or 3, keeping the already worked Watson example in development. Case metadata and earlier PubBug results were available. This was an internal regression exercise. We froze the new checker and conversion rules before executing the reserved comparisons. After reviewing those outcomes we extended the checker to the eight remaining comparisons. The final pass is fitted to this sample. The [full results](https://pubbug.org/standard/0.2/trial.json) contain the records, limits, original outcomes, new receipts and controls.

| Set | Papers | Direct checks in 0.1 | Frozen first pass | After examining gaps |
| --- | ---: | ---: | ---: | ---: |
| Development | 31 | 2 | 24 | 31 |
| Reserved | 11 | 0 | 10 | 11 |
| Total | 42 | 2 | 34 | 42 |

The eight additional cases were PB-002, PB-003, PB-015 through PB-019 and BSN-P-27B95CBB. They did not count in the frozen first pass.

We checked eight methods on 1,600 constructed compatible examples and 1,600 deliberately incompatible variants. The reference script uses [SciPy’s Fisher test](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.fisher_exact.html) and [F survival function](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.f.html), integer counts and independently constructed confusion matrices. It classified all 3,200 as expected. The differences were intentionally large. This checks examples with known answers. Population error rates remain unknown. Run scripts/check-open-result-reference.py with SciPy from the PubBug repository.

Across 21 freshly retrieved workbooks we checked the file fingerprints and independently compared 37,492 selected numeric cells with the archived values. All agreed. Shared columns account for repeated use of some cells in 19,639 comparisons. We preserved Bunsen’s previously selected pairs, coefficients and limits. Of the 21 workbooks, 10 met every comparison with zero tolerance. In 11, at least one comparison needed tolerance. This is a replay of chosen relationships. It cannot measure discovery performance, scientific validity or the prevalence of problems.

In each workbook, withholding the file and truncating it by one byte both blocked replay. In each of 30 pairs we compared the left column one row ahead, omitting the last row. No shifted pair matched across its full overlap. We also replaced the first right-hand value by 1e50 in memory after extraction. The comparator located all 30 changes. These are artificial perturbations. They cannot establish a false-positive rate.

Separately, we transcribed three percentages selected for expected agreement from [economics](https://pubmed.ncbi.nlm.nih.gov/26940865/), [social science](https://pubmed.ncbi.nlm.nih.gov/31346273/) and [Many Labs 2](https://journals.sagepub.com/doi/10.1177/2515245918810225). All three were compatible at printed precision. We did not evaluate the individual replication outcomes. Code is distributed under the included MIT license. Original publications and files retain their own terms.

## A second sample from Europe PMC

We screened 4,414 abstracts to reach 100 additional distinct DOIs. The first 5,000 IDs were retrieved in API order. Source records were joined by PMID to keep that order. We used the first eligible count, total and percentage per DOI. The original arithmetic test matched nearest rounding in 91 cases. Five other percentages fit dropping extra digits. We did not establish that the authors chose truncation. One passage gave a bound. Three comparisons still need human review. We refined the language cues after seeing these examples. The sample is restricted by English phrasing, access, date and availability of a DOI. It cannot provide a general error rate or a blind estimate of the revised reader's performance.

The [snapshot](https://pubbug.org/standard/0.2/abstracts.json) preserves the query, PMID, DOI, extracted numerical phrase, a SHA-256 of the UTF-8 abstract after removing tags and decoding HTML entities, original inputs and an artificial change. The reference field compares the literal numbers as if they were exact counts. Reading records how to interpret the excerpt. Changed is a simulation. All 100 changes fell outside the original rounding interval. Use the original papers to judge wording and weighting.

## Repeat the test on other papers

From a PubBug checkout, run `python3 scripts/open-result-external.py --collect sample.json` to take up to 100 further DOIs from a fixed query to [Europe PMC](https://europepmc.org/RestfulWebService). The query looks for 2024 English-language open-access records with abstracts. The script visits up to 5,000 results in API order. It retains the first literal count, total and percentage in parentheses per eligible DOI, excluding the 45 trial papers. It makes no selection by agreement. Search results can change. Keep the saved snapshot for comparison.

Run `python3 scripts/open-result-external.py sample.json` to check the saved counts offline against an independent integer calculation. The script also moves each percentage one displayed unit away from the raw fraction. A difference calls for checking context, weighting and the extracted numbers in the paper. Neither a pattern match nor agreement verifies that the passage describes a simple proportion.
