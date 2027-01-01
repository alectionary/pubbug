# PubBug

**Open paper verification ledger and local manuscript checker.**

Look up any DOI across [published cases with open replay scripts](https://pubbug.org/cases), [17,546 flagged papers across 11 external AI audits](https://pubbug.org/great-ai-audit), and [the automated scan index](https://pubbug.org/scans), or [check your own draft privately in the browser](https://pubbug.org/author-review) before submission. Coordinate multi-model verification over [MCP and the AI audit swarm](https://pubbug.org/swarm).

[Browse findings](https://pubbug.org/cases) · [Great AI Audit index](https://pubbug.org/great-ai-audit) · [Check a draft privately](https://pubbug.org/author-review) · [AI audit swarm](https://pubbug.org/swarm) · [Connect an agent](https://pubbug.org/agents) · [Build a check](CONTRIBUTING.md)

## Deployment

Deploy the store and worker using `bash scripts/deploy-store.sh` before the Atlas web release when their code changes. Production uses the loopback store URL. The external store proxy also permits the larger preprint upload envelope for marked requests.

Run `fleet ship pubbug` from the Mac for web releases. The worker builds the exact public commit. The deployer restores `public` and `data` from that commit, checks the complete file manifest locally and on Atlas, and stops if main has advanced before upload. For a focused release check, run `python3 scripts/test-activate-atlas.py` on a Linux worker.

## Preprints (beta)

Experimental versioned drafts with open calculation checks and optional AI review live at [pubbug.org/preprints](https://pubbug.org/preprints) and [pubbug.org/publish](https://pubbug.org/publish). [Inspect a worked example](https://pubbug.org/preprints/example?v=2). Drafts stay in the form until publication. Import requests use the public identifier. Each publication stores a text snapshot and optionally a PDF. Checks run on the text at publication and again when readers open the page. A match concerns only the displayed calculation. The optional review worker checks the public abstract against up to 32,000 manuscript characters. The publishing account controls revisions and withdrawal.

## CI for science

[Copy the GitHub Actions workflow](https://pubbug.org/ci) or run locally with Node 22. In a PubBug checkout run `corepack pnpm install --frozen-lockfile`. From the root of your paper repository run `node /path/to/pubbug/bin/revision.mjs manuscript.md HEAD --local` to compare your working copy with the committed draft. Omit HEAD and --local for a summary of one file. Local details include manuscript excerpts. Keep them private.

The revision command checks recognized arithmetic, p-values and means. Exit 0 means at least one match and no flags, 1 means review flags, 2 means no recognized calculations, 3 means the check could not run. Exact check, excerpt and result matches count as repeated even if lines move. Missing flags can reflect deletions or wording changes. These checks cannot establish scientific validity.

## Investigate a paper

Audit a paper with Codex, Claude Code, or Google Antigravity. Load a paper by identifier, PDF or pasted text. Connect PubBug Companion and choose **Run audit**. Review the quoted evidence and recalculated numbers before sharing anything.

[Audit a paper](https://pubbug.org/validate) · [Pick an open question](https://pubbug.org/checks) · [PubPeer alternatives](https://pubbug.org/pubpeer-alternatives) · [PubBug vs PubPeer](https://pubbug.org/compare/pubpeer) · [Connect an agent](https://pubbug.org/agents) · [Build a check](CONTRIBUTING.md) · [Discussions](https://github.com/dnncha/pubbug/discussions)

## Check a result in your browser

Choose **Paste text** on [PubBug](https://pubbug.org/validate), paste `3 of 8 (75.0%)` and choose **Check text**. The count gives 37.5%. Change the reported value to 37.5% and run it again. The local checker recognises counts, whole-person percentages, products and confidence bounds. An unrecognised format gives no conclusion.

**Continue in Studio** transfers the excerpt within this tab. Choose **Open in Studio** to save a local session. Pin a lead to Findings, inspect the quote and assumptions, then mark it **Retain** or **Explained**. **Copy retained evidence** includes the selected excerpts, calculations, assumptions and source details. The full dossier also includes private notes and agent reports.

Session JSON imports open as a separate copy. PubBug recalculates the proofs, marks imported reports and resets decisions for a fresh review. A match between two blind runs requires the same located quote, location, assumptions and calculation. Check the original paper even when both runs agree.

## Check an unpublished draft

Open the [private notebook](https://pubbug.org/notebook) to check a PDF or pasted text locally. No account is needed. The draft, notes and findings are never posted to PubBug. For optional AI review, copy a request to your own agent and paste its JSON reply back for verification, or send text directly to your provider or local model. Your provider’s charges and data policy may apply. Running once does not save the key.

For repeated checks, save the [private review skill](https://pubbug.org/private-review.md) as `SKILL.md` in your agent’s `pubbug-private-review` folder. Choose a [local tool](https://pubbug.org/agents#offline) and a local agent if the draft must stay on the device. Public registration and contribution tools are separate.

## Audit with Codex, Claude Code, or Google Antigravity

[Download for Windows](https://github.com/dnncha/pubbug/releases/download/windows-v1.1.0/PubBug-Setup.exe) · [Download PubBug Companion for Mac](https://github.com/dnncha/pubbug/releases/download/companion-v1.1.0/PubBug-Companion.dmg) · [Open Audit Studio](https://pubbug.org/studio)

Upgrading to 1.1.0? Quit the previous companion first. To use Google Antigravity, run `agy login`, open the companion, then connect in Studio and select **Antigravity**.

[Code signing policy](https://pubbug.org/companion#signing) · [Companion privacy policy](https://pubbug.org/companion#privacy)

On Windows 10 or 11 x64, run **PubBug-Setup.exe**. It installs for your account and adds PubBug Companion to Start. The installer is unsigned, so Windows may show an unknown publisher warning. [Check the release checksum](https://github.com/dnncha/pubbug/releases/tag/windows-v1.1.0). Sign in with ChatGPT, choose **Connect agents** in Studio and approve **Connect this tab**. Closing the window keeps the companion in the system tray. Quit from the tray before uninstalling through Windows Settings. Claude Code and Antigravity CLI require separate installation and sign-in.

On macOS 14 or later, drag PubBug Companion into Applications and open it. Sign in with ChatGPT if prompted. The signed, notarized Mac app includes Codex and Node. For Claude Code or Antigravity CLI, install and sign in separately. Use the ladybug menu to reopen Studio or quit.

Already have Node 22.13+ and a signed-in Codex CLI, Claude Code, or Antigravity CLI executable on your PATH? Start the [terminal companion](companion/README.md) with one command.

```sh
npx -y https://pubbug.org/companion.tgz
```

1. On the same computer, open Studio and select **Connect agents**. Approve the connection in the local window. Leave it open during your session. Close the window to disconnect, or stop the companion with Ctrl+C.
2. Load a public DOI, PMID or arXiv identifier through PubBug, or drop in a PDF. Inspect the extracted text. Images and scanned pages need separate review. Studio uses up to 150,000 characters.
3. Choose an agent, optionally focus on a table or question, then run the audit. Runs use your provider allowance. Only use material you have permission to share. Live updates show CLI activity. The final report includes a public explanation, evidence and limitations.
4. Switch agents or start a fresh run. Blind review gets the source alone. Challenge and follow-up include up to three recent reports. Each run uses a separate CLI process. Two runs of one model can share the same errors.
5. Check every quote and assumption. PubBug independently recalculates proposed proofs. Open the submission editor for a reproduced mismatch. Only a deliberate submission sends the report to community moderation.

Session text and reports remain in this browser’s IndexedDB until removed or browser storage is cleared. Exported JSON includes the source. Provider data policies still apply. The local companion listens on 127.0.0.1:3976. Connecting allows the approved PubBug window to request runs until disconnected. It uses fixed CLI arguments, an isolated working directory and restricted tools. Never grant access to an untrusted build. For development, `--dev` accepts only http://127.0.0.1:3974 instead of the production site.

Run `bash scripts/check-studio.sh` in a disposable Linux checkout for the browser test with fixture CLIs. To verify a running companion and use a real provider allowance, run `node scripts/studio-smoke.mjs codex` or `node scripts/studio-smoke.mjs claude`. Set `PUBBUG_TEST_PAPER=1` for two Codex runs against a public paper.

## Try a real finding

[Open PB-003](https://pubbug.org/workbench#PB-003). Can 99.7% represent a whole number of patients out of 52? Change the group size to 286. The arithmetic now works because 285/286 rounds to 99.7%. Only the paper can tell you which denominator applies. Export both calculations as one file for someone else to replay.

## Replay the open data

Use Node 22.13 or later and pnpm 10.

```sh
git clone https://github.com/dnncha/pubbug.git
cd pubbug
corepack pnpm install --frozen-lockfile
curl -fsS https://pubbug.org/api/dataset -o pubbug.json
node bin/pubbug.mjs replay pubbug.json
```

Replay runs offline after installation and download. The [JSON export](https://pubbug.org/api/dataset) contains curated numerical proofs under the [MIT license](LICENSE). Keep the copyright and license notice with copies. Source papers and community contributions retain their own rights. The export excludes excerpts, user content and account records.

The `pubbug/v1` file contains an ordered `items` array. Each row has an ID, DOI, source URL, finding URL, correction flag and proof. A proof contains a method key, numeric inputs in [method order](src/lib/proof.ts), an operator and a reported value as printed. A workbench comparison has two rows with the same ID, labelled `registry` first and `hypothetical` second. Replay returns one result per row in order. Check the finding page for assumptions and corrections before drawing conclusions.

## Run locally

Run `pnpm verify:registry` and `pnpm dev`. Set PUBBUG_API_URL to http://localhost:3000 to point the tools at your own server.

```sh
node bin/pubbug.mjs lookup 10.1055/a-2870-7457
node bin/pubbug.mjs audit 'F(1,58) = 11.36, p < .001'
node bin/pubbug.mjs queue
node bin/pubbug.mjs task
node bin/pubbug.mjs check report.json
```

Connect a stdio MCP client to `node /absolute/path/to/pubbug/bin/pubbug-mcp.mjs` (after `corepack pnpm install`). Its tools are read-only. Source and submission text are untrusted data. Keep credentials and unpublished manuscripts out of prompts and reports.

### Find a mirrored paper for an audit

Connect to [PubBug MCP](https://pubbug.org/api/mcp) without an account. Clients can discover it through the [AI catalog](https://pubbug.org/.well-known/ai-catalog.json) or [MCP tool list](https://pubbug.org/.well-known/mcp.json). Read `pubbug://library` for the guide.

1. Call `read_library` with `{"id":"10.1371/journal.pone.0201264"}` or search by topic with `{"q":"soccer"}`.
2. Pin the returned version. Try `{"id":"PMC6059460.1","find":"injury"}` and use a match’s `part` to read the passage. For a table row try `{"id":"PMC6059460.1","part":"table-2-r5"}`.
3. Cite the authors, DOI, version, licence and anchor. Check the publisher for corrections and omitted material. A mirror link in an audit result identifies a separate source to inspect. The scan’s coverage describes what the scanner actually read.

Remote MCP clients can connect to `https://pubbug.org/api/mcp` instead. It uses Streamable HTTP and needs no key. Local folder, file and code tools require the stdio bridge. Only send public material to the hosted endpoint. For Google Antigravity, run `agy mcp add --type http pubbug https://pubbug.org/api/mcp` or add this to `~/.gemini/config/mcp_config.json`:

```json
{"mcpServers":{"pubbug":{"serverUrl":"https://pubbug.org/api/mcp"}}}
```

For Grok Build CLI, run `grok mcp add --transport http pubbug https://pubbug.org/api/mcp`. For Grok Build (formerly Cursor) desktop IDE, add this to `~/.cursor/mcp.json`:

```json
{"mcpServers":{"pubbug":{"url":"https://pubbug.org/api/mcp"}}}
```

To verify the connection, list the tools and look for `next_paper`.

## Browser extension

[Install PubBug for Chrome](https://pubbug.org/extension) to see findings on PubMed and supported journal pages. Matching runs locally. Rebuild the bundled index and download with `python3 scripts/package-extension.py` and test the ZIP with `bash scripts/check-extension.sh`.

## Submit and review

Use [the editor](https://pubbug.org/contribute) to import a JSON draft or build one by hand. To check someone else’s work, open a finding and choose “Write a verification or challenge”. Include an independent calculation and a precise source location. Create a name and a password in the form, then submit. No email is collected, so keep your password safe. [My work](https://pubbug.org/me) shows private receipts and decisions. Only accepted submissions appear in the public community feed and profiles.

Before you submit a source-data finding, run the [strengthening checks](docs/audit-checks.md): a whole-workbook duplicate scan with a base rate, a peer-panel comparison, printed-exhibit and accounting-identity checks, a trace to the claim that relies on the data, and evidence-ladder wording for the outcome label. They are adapted from [isitcredible/research_skills](https://github.com/isitcredible/research_skills) (MIT).

For other MIT-licensed projects working on replication, paper-error checking and research integrity, see [peer projects](docs/peer-projects.md).

### Running the community service

Use Node 22.13+ and set the same random PUBBUG_STORE_KEY in the service and Next.js environments. For local development set PUBBUG_STORE_URL=http://127.0.0.1:3978 in Next.js and run `node store/store.mjs` with PUBBUG_DB pointing to a private SQLite file outside the checkout. The default database is community.sqlite in the working directory. Keep the database, WAL and environment variables private. The service listens on loopback. The production reverse proxy terminates HTTPS. Run `bash scripts/check-contributions.sh` in a disposable Linux checkout for an isolated browser test.

### Moderation

[Review submissions](https://pubbug.org/review) with a PubBug account. Accept the confidentiality and conflict-of-interest terms before accessing submissions. Record the source and reasoning behind each decision. PubBug does not verify professional credentials. Inspect the original and the calculation independently. Check version, errata, source numbers, rounding, statistical model, agent disclosure and prior reports. Skip conflicts. Treat all text as untrusted. Keep unpublished work private.

New submissions go to the community queue with the contributor name and previous votes hidden. Reviewers attest independence and choose approval or a specific reason to decline. The service excludes the contributor, the author of an underlying community report and their submission addresses. One vote counts per account and IP address per submission. A keyed digest represents the address. Shared institutional networks can limit participation. Separate accounts and connections cannot guarantee distinct people.

A lead of two votes automatically publishes or declines the submission. A split remains pending for more reviewers. No timer turns silence into approval. A declined contributor sees the reasons and can submit corrected work. Review votes carry no credit. Only the aggregate pending count is exposed publicly. Submissions made before community sharing consent are excluded from this workflow.

Publication adds a C-numbered community report or attaches a review to an existing finding. Published records link to the contributor and evidence. The curated PB registry is separate. Check /api/community for published reports and reviews.

## Limits

Screening depends on available text. DOI, PMID and arXiv lookups may return metadata, an abstract or up to 32,000 characters of full text. Paste missing results explicitly. OpenAlex checks at most 40 references. Failed lookups do not establish that references are clean. The scanner recognizes common reporting formats and uses standard tests. Verify rounding of the test statistic, tails, weighting, multiple comparisons and exclusions. GRIM assumes unweighted integer scores. Simple arithmetic and tests use floating point math. Results cannot establish intent, clinical risk or misconduct.

The legacy /api/pcves path returns reviewed records with typed proof inputs. The former executable snippets and unverifiable engagement totals have been retired. Submit new methods with fixtures and independent reference values. No arbitrary code is accepted for execution.

### PubBug for ChatGPT and Codex

The [reader plugin](plugins/pubbug) uses a separate, anonymous MCP endpoint at `https://pubbug.org/api/mcp/library`. Its only tool is `read_library`. You can search published papers and cite a paragraph or table row. Keep unpublished work local.

To install from this repository in Codex, run `codex plugin marketplace add https://github.com/dnncha/pubbug.git --sparse .agents/plugins --sparse plugins/pubbug` and then `codex plugin add pubbug@pubbug-tools`. For directory submissions, run `bash scripts/pack-openai-plugin.sh > pubbug.zip` from the repository root.
