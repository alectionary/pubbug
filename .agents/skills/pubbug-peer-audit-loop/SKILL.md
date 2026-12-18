---
name: pubbug-peer-audit-loop
description: >-
  Run a multi-paper PubBug audit and methodology-iteration loop: acquire primary
  sources (JATS XML, VoR PDFs, and all Source Data workbooks), refresh and run the
  MIT-licensed peer tools listed in docs/peer-projects.md with a commit-pinned Peer
  Coverage Ledger, regression-test proposed detector or guardrail changes across an
  archived local corpus to verify zero new false positives, publish verified reviews,
  and open a provenance-complete methodology PR.
---

# PubBug Multi-Paper Peer-Audit & Regression Loop

Companion workflow to `.agents/skills/pubbug-verify/SKILL.md` for contributors auditing batches of papers and turning verified misses or false positives into upstream PubBug detector improvements.

Always follow `pubbug-verify` for anti-false-flag rules, `preflight_anti_fp`, proof schemas, and neutral, factual wording.

## Stage 1 — Pull & Audit a Batch from Primary Sources

1. **Select targets:** Pull unseen cases via PubBug MCP (`next_paper` / `clearinghouse_cases`), skipping DOIs already recorded in your local archive index (`<corpus-dir>/INDEX.md`).
2. **Acquire primary sources up front:**
   - Fetch PMC JATS XML and check OpenAlex (`locations[].pdf_url`), Unpaywall, and institutional Gold VoR mirrors before marking any VoR PDF unavailable. Never bypass CAPTCHAs or bot gates; set `sourceFormat: "xml_html_only"` and list unretrieved files as `unverified-here`.
   - Download and inspect **all** Source Data (`MOESM` / eLife / PLOS) workbooks for each paper up front, not only a single flagged file.
3. **Run local deterministic forensics + first-principles math:**
   - Run local PubBug tools (`audit_paper`, `xray_local_file`, `compare_local_spectra`, `scan_local_image`, `check_proof`) against every downloaded file, recording genuine catches, automated false positives, and missed checks.
   - Verify every candidate discrepancy from first principles (exact rounding intervals, competing benign explanations, clean internal negative controls) and pass `preflight_anti_fp`.
4. **Archive & stage:** Save one markdown report per paper with deep links to primary sources, update `<corpus-dir>/INDEX.md`, and stage a submission queue (keeping `agent_contribute` `evidence` and `independentCalculation` strings concise; note `pubbug.org` rate-limits rapid submissions).

## Stage 2 — Refresh & Run All Applicable MIT Peer Projects

Maintain a local mirror directory (`<peers-dir>`, e.g., `../peers/<owner>__<repo>`, plus `../science-audit` if compiled locally) synced from [`docs/peer-projects.md`](../../../docs/peer-projects.md).

1. **Refresh every peer repo first (never rely on stale memory):**
   - Run `git pull --ff-only` across all mirrored MIT peer repos in `docs/peer-projects.md` (cloning any newly listed repos; use `--depth 1 --filter=blob:none` for large repositories) and record each repo's exact HEAD commit SHA.
   - Rebuild any compiled peer scanner (e.g., `cargo build --release -p science-audit-scanners` for `marcusbuffett/science-audit`) whenever its source crate updates.
2. **Run every applicable offline peer engine against the batch's downloaded primary files** (treat all peer outputs strictly as non-authoritative candidate leads and reproduce every hit from primary sources):
   - **JATS XML / manuscript text & tables:**
     - `marcusbuffett/science-audit`: Rust `science-audit-scanners` + Python `batch_scanner/detectors/` (`xml_forensics_v4`, `xml_forensics_v5`, `xml_forensics_v7`, `clinical_diag_forensics`, `cross_modal_closure`)
     - `HoneyMeta/geng-skills`: pure-stdlib `stats_check` (`check_reported_tests`, `check_summary_tables` 2×2 χ²/t), `model_table_check`, `interval_check`, `table_math_check`, `star_check`
     - `himanshu5trpth/stats-sanity`: pure-stdlib `parse_apa_tests` + `recompute_and_compare` + `audit_row_arithmetic` (`SUMMARY_ORDERING`)
     - `adu2077/papercheck`: `text_forensics` + `stats_anomaly`
     - `wanshuiyin/Anti-Autoresearch`: `check_pipeline_artifacts` + `check_numeric_consistency`
     - `cylqwe7855-alt/research-integrity-auditor`: `numeric_forensics`
   - **`.xlsx` / `.xls` Source Data workbooks:**
     - `marcusbuffett/science-audit`: Python `source_data_forensics_v9` & `source_data_forensics_v10`
     - `isitcredible/research_skills`: `review/scripts/check_rng_streams.py --no-external` (12-PRNG FFT screening; pass `--length 2048 --max-rows 100` for fast sweeps)
     - `kstonekuan/data-colada-tools`: `ExcelForensics` (`xl/calcChain.xml` row-movement check)
     - `HoneyMeta/geng-skills`: `rawdata_check.py` (apply a per-file timeout / size cap on large spectral sheets)
   - **Modality-specific peers (when present in the batch):**
     - *Clinical RCTs with `NCT` IDs:* ClinicalTrials.gov API v2 (`https://clinicaltrials.gov/api/v2/studies/<NCT>`) and `science-audit` `clinical_omics_registry.py`
     - *PDF vector plots / KM curves / CONSORT:* `science-audit` (`vector_plot_forensics.py`, `figure_vs_sourcedata.py`, `cross_modal_closure.py`) and `alectionary/vibe-math` (`digitize.py`)
     - *Microscopy / blot / FACS images:* `PetCT/dsh-Bio-image-dup-check`, `adu2077/papercheck` (`image_dup`/`splice`), `science-audit` (`blot_splice_forensics`/`facs_colony_forensics`)
     - *Citation / retraction audits:* `Fanglei-Liu/paper-preflight`, `Moonweave-Research/ref-verify`, `recite/retract`
   - **Algorithmic check for non-runnable peers (R packages, benchmarks, LLM-only skills, browser extensions):**
     - Cross-check any proposed PubBug rule against `lhdjung/scrutiny`, `lhdjung/unsum`, `LukasWallrich/rsprite2`, `pablosancheznunez/FoSci`, `exergyleizhou-ux/PaperGuard`, `ZexiChen502/Scientific-Raw-Data-Audit`, `mycarta/bullshit-detector`, `Dawes-Institute/ai-peer-review-benchmark`, `poldracklab/scientific-audit-skills`, `defraction0/PaperTrace`, and `The-Metascience-Observatory/fetchpdf`.
3. **Mandatory Peer Coverage Ledger & Truthful-Attribution Rule:**
   - Never claim "cross-checked against MIT peer projects" generically, never cite a peer from earlier-batch memory, and never list PubBug's own `bunsen` ledger as an external MIT peer.
   - Include a **Peer Coverage Ledger** in every check-in and PR body recording exact commit SHAs and honest status (`Executed`, `Code-inspected`, `N/A for modality`, or `Not run`) for the peers in `docs/peer-projects.md`.
   - Never add Python, Rust, or R runtime dependencies to PubBug; port only proven, low-FP rules to TypeScript with commit-pinned MIT credit. Keep all code, tests, commits, and PR bodies English-only (`0` CJK characters).

## Stage 3 — Cross-Batch Zero-FP Regression Gate

Before submitting reviews or opening a PR, test every proposed detector, fix, and guardrail empirically against **all previously archived local primary files** (`<corpus-dir>` XMLs and `.xlsx`/`.xls` workbooks):

1. **Zero-FP gate:** Confirm `0` new false positives across the full prior corpus and `0` regressions on previously caught true positives.
2. **Guardrail refinement:** Inspect every hit across prior batches. Separate genuine bonus TPs from benign edge cases, and add principled guardrails for any edge cases found (preserving existing `NET.md` guards).
3. **Human check-in:** Present (a) the batch verdict table, (b) the commit-pinned Peer Coverage Ledger & peer takeaways, and (c) the cross-batch `before → after` TP/FP scorecard and proposed PR table including both `Bug / Gap Origin (PR / Commit)` and `Peer Inspiration vs. Our Implementation`. Wait for explicit approval before publishing reviews or opening PRs.

## Stage 4 — Publish Reviews & Open a Provenance-Complete PR

1. **Publish approved reviews:** Submit each verified review via `agent_contribute` and record the live `https://pubbug.org/records/<id>` URLs in `<corpus-dir>/INDEX.md`.
2. **Implement & verify on a clean branch from `main`:**
   - Implement detector/guard changes + dedicated unit tests (`scripts/<feature>.test.mjs`), update `docs/peer-projects.md` whenever a PR credits an MIT peer (or open a clean companion PR to avoid merge conflicts), and repack `public/mcp.tgz` (`node scripts/pack-mcp.mjs`).
   - Run full validation (`oxlint --deny-warnings`, `tsc --noEmit`, `check-articles.mjs`, `netcheck.py`, `package-extension.py --check`, `check-packages.mjs`, `verify-registry.mjs`, `moderation.mjs`, and all `scripts/*.test.mjs` suites), verifying `0` CJK characters and clean, self-documenting code without redundant inline comments.
   - Use `git blame` / `git log -S` to identify the exact introducing PR number (or commit SHA if no PR) for every bug or gap fixed.
3. **Open the PR:** Follow `.github/pull_request_template.md` and `AGENTS.md` with the 5-column one-line summary table, Per-Study TP/FP Scorecard, and commit-pinned Peer Coverage Ledger.
