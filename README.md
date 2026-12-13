# PaperCVE — Open CVE Database for Scientific Papers

**AI finds the errors. Deterministic math proves them.**

PubPeer comment threads and science bug bounties are drowning in unverifiable AI prose. **PaperCVE** applies the software security CVE model (`CVEProject/cvelistV5`) to published scientific literature:

- **Private AI triage -> Public verified ledger:** Use any AI (OpenAI, Anthropic, Gemini, Codex, Claude) to hunt for errors privately, then promote *only* objective discrepancies backed by a runnable proof.
- **Executable in-browser proofs:** Every `PCVE-YYYY-NNNN` advisory ships a sandboxed proof snippet anyone can execute in 1 click to reproduce the exact `Claimed vs Recomputed` discrepancy.
- **Live Forensic Audit Workbench:** Paste any DOI, arXiv ID, PubMed ID, or manuscript excerpt to run live **StatCheck** (exact incomplete-beta/gamma p-value recomputation), **GRIM** integer-granularity checks, **OpenAlex retracted-citation scanning**, and **tortured-phrase / LLM-artifact detection**.
- **GitHub-native, CI-verified registry:** Every entry lives under `data/pcves/PCVE-YYYY-NNNN.json`. Pull Requests trigger GitHub Actions to validate the schema and execute `proof.code` before merge.
- **Dynamic OpenGraph Advisory Cards:** Every `/pcve/PCVE-YYYY-NNNN` URL renders a shareable `1200×630` advisory card for X, Bluesky, Slack, and Hacker News.

## Quick Start

```bash
pnpm install
pnpm verify:registry
pnpm dev
```

## Audit Any Paper from the CLI

```bash
node bin/papercve.mjs audit 10.1016/j.chemosphere.2024.143319
node bin/papercve.mjs audit 2307.12008
node bin/papercve.mjs lookup 10.1257/aer.100.2.573
```

## Chrome / Arc / Brave Overlay Extension

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select `extension/`
4. Visit any paper on Nature, ScienceDirect, PubMed, The Lancet, JAMA, or arXiv — verified PaperCVE banners appear automatically.

## Submitting a New PaperCVE

1. Audit a paper in the live workbench at `/audit` (or run your own AI agent / script).
2. Add `data/pcves/PCVE-YYYY-NNNN.json` with an executable `proof.code` block returning `{ discrepancyConfirmed: true, ... }`.
3. Verify locally with `pnpm verify:registry`.
4. Open a Pull Request — GitHub Actions runs your proof automatically.

## Policy: Facts, Math, and Reproducible Discrepancies Only

PaperCVE documents objective, reproducible numerical, statistical, citation, and forensic discrepancies. Submissions must never speculate on author intent or allege misconduct beyond cited official notices.
