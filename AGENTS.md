Run `corepack pnpm validate` while editing and `bash scripts/gate.sh` before merging in a disposable Linux checkout. Run `node scripts/formal-verify.mjs --prove-guards` (see [.agents/skills/pubbug-formal-verify/SKILL.md](.agents/skills/pubbug-formal-verify/SKILL.md)) whenever changing `store/store.mjs`, `store/rules.mjs`, `src/lib/forensics/anti-fp.ts`, `src/lib/domain/recompute.ts`, or `src/lib/ideas*.ts`. See [NET.md](NET.md) for focused checks and known gaps.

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

Whenever a pull request adds or changes a forensic detector, proof rule, preflight guardrail, or audit check (`src/lib/forensics/`, `src/lib/proof.ts`, or `docs/audit-checks.md`), include four things in the PR description with deep links:

1. **What changed** — links to the modified files or rules.
2. **Which study or case motivated it** — links to the DOI, PubBug case or verification record, or synthetic fixture where the gap or false positive appeared.
3. **Per-study TP / FP bottom line (before vs. after)** — concrete before-and-after counts for each motivating study and negative control: TPs newly caught or strengthened, automated detector FPs removed, analytical/framing FPs prevented, and clean negative-control sheets/tables verified with `0` new FPs.
4. **Provenance** — commit-pinned deep links to any adapted MIT-licensed peer project or published method (or state "original"), plus an update to `docs/peer-projects.md` when crediting a peer repository.
