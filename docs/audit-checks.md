# Strengthening checks for a source-data finding

Run these checks after you have an independent calculation and a candidate finding, and before you call `preflight_anti_fp` or `package_draft`. They do not replace the [anti-false-flag rules](https://pubbug.org/skill.md) or the check-page replay. Their job is to test a finding harder, in both directions. A finding should either survive with more evidence or be dropped.

The checks are adapted from [isitcredible/research_skills](https://github.com/isitcredible/research_skills) at commit [`87942f7`](https://github.com/isitcredible/research_skills/tree/87942f74d22d914a6bedc32e804b007180e83c4f) (MIT, The Catalogue of Errors Ltd). That repo is written for regression-replication reviews. Only the parts that carry over to spreadsheets, figures and printed tables are used here. Its copyright and license notice is reproduced [below](#attribution).

## 1. Scan the whole workbook for duplicates and count the base rate

Source: `review/references/anomaly-tests.md` ("Excess similarity and duplicates").

- Scan every numeric column in the workbook, not just the flagged pair. Look for exact duplicates, constant offsets and other affine copies, constant adjacent-column literal ratios (such as undisclosed fixed-CV standard deviations like `SD = 3.00% × Mean` with 0 formulas), fixed literal row-composition shares (such as identical depth/component splits across varying row sums), long identical runs, and blocks that repeat within one column. `xray_spreadsheet` / `xray_local_file` reports exact duplicates, constant-shifted/affine columns, `constant_ratio`, `constant_row_shares`, and Excel XML provenance (`workbookMeta`: `calcChain.xml` formula count and `docProps/core.xml` creator/modification timestamps). `compare_spectra` computes second-difference noise correlation (`secondDiffR`), scale-invariant affine residuals (`relMaxResidual` and `relRmse`), an automatic `siblingBaseline` when 3+ curves are supplied, and an optional `sweepAllPairs` sweep across up to 64 columns.
- Count the duplicate clusters you find (the base rate). If the workbook re-lists the same data many times (for example a main figure repeated in the SI), a bare duplicate column is weak evidence on its own. What separates a finding from routine re-listing is that the copied values are labelled as different samples, conditions or time bases, that the copy crosses papers, or that it matches every value including the noise.
- Before flagging, rule out what the checklist lists first: "shared source lineage, deterministic transforms, copying during legitimate imputation, and code-level joins". Shared lineage includes a shared control, a shared reference spectrum, or the same raw trace deliberately shown in two panels. Deterministic transforms include unit or axis conversion, normalization and baseline subtraction.
- Record every column and pair you tested, not just the ones that matched.

## 2. Test the finding in both directions and compare it with sibling panels

Source: `review/challenge/SKILL.md` ("What to test in both directions").

- Argue the authors' case as hard as the reader's. Rebuild the evidence and rule on it. Never weaken a finding you did not rebuild.
- Where a figure has sibling panels that measure the same contrast (for example loaded versus empty in each condition), compute that contrast for every panel. A flagged panel that is the only outlier among its siblings is much stronger evidence than the flagged panel alone. A flagged panel that looks like its siblings may be a false positive. For spectra and XY traces, pass `compare_spectra`'s `relMaxResidual` together with `siblingBaseline.secondDiffR.median` and `siblingBaseline.relMaxResidual.median` into `preflight_anti_fp` (`relResidual`, `controlSecondDiffR`, `controlRelResidual`) so smooth spectra with naturally high `r₂` are not false-flagged.
- Keep the challenge skill's traps in mind, especially "equal numbers ≠ same quantity" and "error ≠ fabrication (intent needs documentary evidence)". Matching values can be one measurement used twice on purpose. A real error is still not evidence of intent.

## 3. Check printed exhibits and accounting identities against the printed page

Sources: `review/paper/SKILL.md` ("Printed-exhibit consistency") and `review/references/anomaly-tests.md` ("Arithmetic feasibility").

- Compare the cells you rely on with the printed page image, not only with an HTML, XML or extracted copy. This separates a typesetting or conversion artefact from what the journal printed. **Before treating any official PDF as blocked or inaccessible** (for example when a PMC PDF URL hits a JS download gate or a publisher endpoint returns 5xx), always check **OpenAlex (`locations[].pdf_url`), Unpaywall, and institutional Gold Version-of-Record (VoR) repository mirrors** first (never bypassing CAPTCHAs or bot gates). If the official PDF still cannot be obtained, pass `sourceFormat: "xml_html_only"` to `preflight_anti_fp` and flag the unverified PDF explicitly.
- Where a table's columns are linked by an identity, check it on every row, for example `CUI+ = sensitivity × PPV`, `CUI− = specificity × NPV`, `min(Sens, Spec) ≤ Acc ≤ max(Sens, Spec)` (normalizing per cell when `%` and decimals are mixed), the unconditional monotonic ROC bounds `Sens × Spec ≤ AUC-ROC ≤ 1 − (1 − Sens)(1 − Spec)` (and for concave/proper ROC curves `(Sens + Spec)/2` — always inspect the published ROC plot whenever `Sens × Spec ≤ AUC-ROC < (Sens + Spec)/2`, because non-concave empirical curves dipping below the diagonal can legitimately satisfy `AUC ≥ Sens × Spec`), or totals that should equal the sum of their parts. An identity that holds on aligned rows and fails on suspect rows tells you which column each cell belongs to.
- For Western blot, gel, or microscopy reuse claims, never rely on raw Pearson `r` alone. Require all three checks before escalating: (1) 16-shift displaced-control margin and 4-quadrant consistency, (2) `3×3` high-pass fine-grain or background-only pixel correlation (to rule out low-frequency SDS-PAGE smear/band-slant templates), and (3) a same-page/same-gel negative-control pair (such as adjacent lanes or loading-control strips) plus 3× contrast-stretched visual inspection. Clear benign multiplex immunofluorescence (`channel` vs. `Merge`), shared Visium/UMAP spatial grids, and identical-coordinate duplicate PDF export layers up front.
- As the checklist warns, "weighted or adjusted summaries can invalidate a naive integer-feasibility check". Pooled or adjusted estimates may not obey exact identities. Before calling a value impossible, check whether the identity fails on rows with nothing wrong. If it does, claim only what the identity supports, such as a misalignment, not an impossible value. When clean sibling rows already deviate from naive complete-case tests (indicating unreported item missingness or multi-category coding), drop complete-case `χ²` contradictions and instead test worst-case bounds that hold under arbitrary missingness (for example, the strict upper bound on subgroup counts versus the reported overall total).
- For whole-figure duplications, swaps, or missing figures in a typeset PDF, inspect the publisher's open-access HTML figure assets (such as journal `MediaObjects` or PMC web figures) whenever publicly accessible and compare dimensions, SHA-256 digests, and full-resolution labels/scale bars across both formats. Matching defects in both formats rule out a PDF-only build glitch; diverging formats isolate a PDF-only typesetting bug. If the other format is paywalled or bot-gated, never bypass a gate — pin the claim strictly to the inspected artifact's SHA-256 and note the uninspected format.

## 4. Trace each anomaly to the claim that cites it

Source: `audit-review/references/audit-cases.md`, section 2d ("anomaly propagation").

- For every anomaly, name the figure, table or sentence that relies on the affected cells, and say what conclusion depends on them. If no claim cites the cells, say so. For Source Data `.xlsx` duplications, always compare the duplicated columns/rows against the published PDF plot/table and record whether `matchesPublishedPlot` is `true` (entered the published analysis/figure), `false` (strictly a Source Data assembly erratum whose published figure plots distinct data), or `unverified-here` (plot PDF inaccessible).
- Scope the impact in both directions. Name the claims and summary tables that rely on affected cells, and explicitly note when headline Abstract or Results claims come from clean curves or analyses and remain unaffected. A duplicated panel that feeds only one supplementary figure is a narrower problem than one that feeds a headline estimate. Write down any claims you have not yet traced.
- For within-group duplicate replicates, check direction of effect and run a deduplicated sensitivity re-analysis. Report the sample-size reduction (`rawN → dedupN`), which way the duplicates shift the group mean (toward or against the authors' hypothesis), and re-run the paper's stated statistical test without duplicates across plausible multiplicity families (for example, planned within-row/column vs. all-pairs Sidak/Tukey corrections) so readers can distinguish a non-material copy-paste erratum from a conclusion-altering error. When removing duplicates shrinks an arm to `n ≤ 2`, treat the resulting wider confidence interval / higher p-value as **sample-loss / SE inflation** (`undetermined` or `not established` pending raw instrument exports) rather than a refutation of the biological contrast.

## 5. Word the outcome with the evidence ladder

Source: the five-rung evidence ladder in `review/code-and-data/SKILL.md`, applied in `review/verdict/SKILL.md` ("Data integrity").

The ladder rungs are: (1) documentation gap, (2) verified error, (3) undisclosed discretion, (4) misrepresentation, (5) fabrication. Never use higher-rung language on lower-rung evidence. An unexplained anomaly without its underlying source sits on rung 1. A printed statement contradicted by the deposited data is rung 2.

Use the ladder to pick outcome labels consistently:

- **I reproduced it** means your independent calculation matched the paper's reported result.
- **I found a problem** means you verified an error or a contradiction between the printed paper and its deposited data (rung 2), including when you confirmed a problem someone else flagged. Say whose finding you confirmed in the text.
- **Still unclear** covers an unexplained anomaly you could not take past rung 1.

Describe what you observed (a duplicated column, a shifted cell, a contradicted statement). Do not use words for intent, misconduct or fraud. PubBug's factual-language rule already forbids them, and evidence from a spreadsheet alone cannot reach rungs 4 and 5.

## 6. Report negative controls, competing coding hypotheses, and exact artifact scope

Sources: `isitcredible/research_skills` (`review/references/anomaly-tests.md`, "Reporting a flag"; `review/challenge/SKILL.md`, "Traps (both directions)"; `review/verdict/SKILL.md`, "Data integrity") and `alectionary/vibe-math` (`.agents/skills/replication-paper/SKILL.md`, "Full design", "The source and every figure and table in it", and "Every disagreement gets theories and tests").

- **Report the full tested denominator and internal negative controls.** List all panels, figures, or columns tested in the same family, including clean negative controls alongside flagged items, so readers can confirm the finding was not cherry-picked. **Always fetch and scan all Source Data `MOESM` workbooks for a paper up front** (for example, every main and Extended Data `.xlsx` file listed on the article page) rather than stopping at the single flagged file; if any workbook or supplement is not inspected, list it explicitly in `uninspectedSupplements` as `unverified-here` and never describe it as clean.
- **Test competing hypotheses in both directions (starting with your own reading).** When signs or labels disagree with prose (for example, negative coefficients paired with opposite-direction prose), keep competing operational explanations open (such as undisclosed reverse-coding of an item versus inverted prose) rather than asserting one unverified cause. Before flagging statistical or spreadsheet anomalies, explicitly check common benign explanations: nonlinear/spline Cox likelihood-ratio `p`-values whose HR CI straddles `1.0`; declared one-tailed tests, permutation/phylogenetic ANOVA, or Tukey post-hoc `p`-values printed beside omnibus `F`; shared synthetic reservoirs, reference soil/lookup tables, LOD÷creatinine ratios, `edgeR` GLM fitted counts, `n = 2` mean-1 normalization (`y = −x + 2`), complementary percentages (`x + y = 100%`), and per-TMT-plex normalization; and existing CrossRef corrigenda/errata. When the same anomaly recurs across multiple figures or instruments, avoid attributing it to a single accidental paste; report the cross-figure observations factually and name the single raw artifact (for example, raw instrument exports with timestamps or de-identified analysis logs) that would resolve them.
- **Check PubPeer and post-publication discussions actively.** Alongside Crossref errata/retractions, actively search PubPeer (for example via `pubpeerSearchUrl` or the paper's DOI/title) and note whether any prior thread, author reply, or raw-data clarification already exists before finalizing a report.
- **Pin exact artifact scope.** Record the 64-character SHA-256 digest of every primary file inspected and never clear or indict formats, tables, or supplements you did not inspect.

## Attribution

Sections 1–6 adapt and briefly quote [isitcredible/research_skills](https://github.com/isitcredible/research_skills) (commit `87942f74d22d914a6bedc32e804b007180e83c4f`, author Joseph Francis, The Catalogue of Errors Ltd), which carries this notice:

> MIT License
>
> Copyright (c) 2026 The Catalogue of Errors Ltd
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

PubBug itself is MIT-licensed ([LICENSE](../LICENSE)).

Missingness-invariant bounds, full-design cross-figure sweeps, SHA-256 source pinning, and mandatory two-hypothesis disagreement testing in Sections 3 and 6 also adapt [alectionary/vibe-math](https://github.com/alectionary/vibe-math) (commit [`5729b77`](https://github.com/alectionary/vibe-math/tree/5729b7752f07e78cacdc6cc245873e21d314690a), `.agents/skills/replication-paper/SKILL.md`, dual-licensed `MIT OR Apache-2.0` per [`LICENSING.md`](https://github.com/alectionary/vibe-math/blob/5729b7752f07e78cacdc6cc245873e21d314690a/LICENSING.md) and [`LICENSE-MIT`](https://github.com/alectionary/vibe-math/blob/5729b7752f07e78cacdc6cc245873e21d314690a/LICENSE-MIT), adapted here under the MIT License, author `alectionary`).

Other MIT-licensed projects working on replication, paper-error checking and research integrity are listed under [peer projects](peer-projects.md). The `workbookMeta` (`calcChain.xml` / `docProps/core.xml`) check, constant-CV/row-share detectors, ROC balanced-accuracy bound, and sample-loss/SE-inflation guardrails also draw on ideas from `kstonekuan/data-colada-tools`, `exergyleizhou-ux/PaperGuard`, `himanshu5trpth/stats-sanity`, and `poldracklab/scientific-audit-skills` (all MIT-licensed; see [peer projects](peer-projects.md)).
