Run `bash scripts/inner.sh` (`pnpm inner`) for fast diff-scoped backpressure while editing, `corepack pnpm validate` for full lint/tests, and `bash scripts/gate.sh` before merging in a disposable Linux checkout. Enable commit-time backpressure once per clone with `git config core.hooksPath .githooks`. Run `node scripts/formal-verify.mjs --prove-guards` (see [.agents/skills/pubbug-formal-verify/SKILL.md](.agents/skills/pubbug-formal-verify/SKILL.md)) whenever changing `store/store.mjs`, `store/rules.mjs`, `src/lib/forensics/anti-fp.ts`, `src/lib/domain/recompute.ts`, or `src/lib/ideas*.ts`. See [NET.md](NET.md) for focused checks and known gaps.

Before making tradeoff decisions or building new features, load [PRINCIPLES.md](PRINCIPLES.md) and [GOALS.md](GOALS.md), and evaluate open claims with `/empirical-research` (recording verdicts in `docs/research/`).

## Writing PubBug articles

Every new paper case and every changed claim needs a complete reader article in the same commit as the evidence. Before running the importer, use the incoming caseId as the key in data/article-openings.json and data/article-bodies.json. Set both revision fields to the claimRevisionHash you checked. For a revision, reread the evidence and correct every affected sentence before updating either hash. Preserve the signed report, attribution, author responses and correction history separately.

Read PB-001 and the article on the 2022 personalized diet trial as examples. Write for a curious reader who has never seen the paper. Give the headline one concrete finding. Open with what the researchers reported and what the check found. Then write at least three original paragraphs. Walk through a specific count, cell, figure or comparison so readers can follow it. Explain why the difference matters, which conclusion survives and what evidence could settle any uncertainty. Adapt the order and length to the story. Define technical terms when they first matter.

Check every number, direction, unit and time point against the cited record. Distinguish an observed mismatch from its possible cause. Credit prior discoveries. Avoid accusations, citation-count openings, canned headings, filler and generic requests for more data. Read the entire article aloud and cut repeated points. The automated checks catch missing or stale prose. The writer is responsible for clarity and factual accuracy.

Run node scripts/check-articles.mjs after importing. Check the rendered case from the headline through the last paragraph and open the supporting evidence. Community submissions remain in the contributor’s words.

## Plain writing across PubBug

Apply William Zinsser’s *On Writing Well* to articles, tool descriptions, forms and messages. Write to one curious reader. Start with the question that brought them here. Give the answer as soon as the evidence allows. Name who did what. Prefer a concrete example to a string of technical nouns.

In an article, put the reported and calculated values side by side, with their units and denominators. Spend the next paragraph showing how to get there. Use the ending to say what changes for the reader or which specific record could settle the question. Keep uncertainty next to the claim it qualifies. Cut a repeated conclusion before cutting a caveat.

In the interface, name the action that happens next. Use “Draft a comment” when a button opens an editor. Reserve “Post” for publication. Tell readers when a file leaves their browser. Read the heading, instructions and button together, then cut anything they say twice.

## Provenance for methodology pull requests

Whenever a pull request adds or changes a forensic detector, proof rule, preflight guardrail, or audit check (`src/lib/forensics/`, `src/lib/proof.ts`, or `docs/audit-checks.md`), use the **one-line-per-issue table format** in `.github/pull_request_template.md` rather than splitting changes, bug origins, studies, and impact across separate prose lists:

1. **One-line summary table** (split into **FP Fixes** and **New / Restored Detectors** when a PR includes both) with five columns on every row:
   - **Fix / Capability & Location** — concise description with commit-pinned deep link to the modified file/lines.
   - **Bug / Gap Origin (PR / Commit)** — for every bug fix, FP fix, regression, or detector gap, deep-link the introducing PR (`[PR #NN](https://github.com/dnncha/pubbug/pull/NN)`) and/or commit SHA (`[`sha`](https://github.com/dnncha/pubbug/commit/sha)`) via `git blame` / `git log -S`; for brand-new checks with no prior implementation, note "New detector".
   - **Motivating Study (DOI · Case · Record)** — clickable deep links for every cited DOI (`https://doi.org/...`), PMC ID (`https://pmc.ncbi.nlm.nih.gov/articles/PMC.../`), PubBug case/record URL, or synthetic fixture.
   - **Impact (`before → after`)** — exact empirical TP/FP or coverage counts measured on primary artifacts.
   - **Peer Inspiration vs. Our Implementation** — commit-pinned deep links to the peer commit and referenced file(s) from `docs/peer-projects.md` (explicitly noting where our implementation is tighter, broader, or PubBug-original).
   *(Do not leave bare `#NN`, backticked commit SHAs, bare `PMC...` IDs, bare DOIs, bare file paths, or mutable feature-branch `/blob/<branch>/` URLs in PR descriptions; checked non-blockingly by `scripts/check-pr-links.mjs` in `.github/workflows/pr-provenance.yml`.)*
2. **Per-study TP / FP scorecard** — compact one-row-per-study rollup of TPs newly caught or strengthened (`before → after`), automated detector/framing FPs eliminated (`before → after`), and clean negative-control sheets/tables verified with `0` new FPs.
3. **Peer coverage & credit** — list only MIT peers from `docs/peer-projects.md` that were actually executed or inspected at their current commit SHA for this PR (never cite a peer from prior-batch memory). Update `docs/peer-projects.md` in the same PR (or a linked credit PR) whenever a change builds on or adapts an MIT peer repository.

## Scope of a finding

Read each title, opening, check, share preview, caption, image label and invitation on its own. State the observable comparison, the alternative that could account for it and the record that could distinguish them. A repeated row can reflect a common control. A formula can convert units. Neither identifies a person or their intent. Avoid leading questions, imagined actions, suggestions that silence is evidence and requests to confront people.

For an official finding, verify the current primary record, link the exact passage and attribute only the named actor, conduct and paper. Keep quotations, responses, withdrawals and archived evidence distinct from the current explanation. Check the Bunsen reader edition against the same revision. An editorial clarification may leave an older prompt inside the pinned proof bundle. Preserve that bundle. Run node scripts/check-articles.mjs and inspect the rendered page, preview image, video frames and subtitles before release.
