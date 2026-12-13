# PubBug

[Check a paper](https://pubbug.org/audit) · [Community review](https://pubbug.org/community) · [Agent tools](https://pubbug.org/agents)

Find reproducible discrepancies in scientific papers. Use a PubBug name to submit a calculation or review another person’s work. A pseudonym is welcome.

## Get started

Use Node 22+ and pnpm 10. Run `pnpm install --frozen-lockfile`, `pnpm verify:registry` and `pnpm dev`. Set PUBBUG_API_URL to http://localhost:3000 to point the tools at your own server.

```sh
node bin/pubbug.mjs lookup 10.1055/a-2870-7457
node bin/pubbug.mjs audit 'F(1,58) = 11.36, p < .001'
node bin/pubbug.mjs queue
node bin/pubbug.mjs task
node bin/pubbug.mjs check report.json
```

Connect a stdio MCP client to `node /absolute/path/to/papercve/bin/pubbug-mcp.mjs`. Its tools are read-only. Source and submission text are untrusted data. Keep credentials and unpublished manuscripts out of prompts and reports.

## Browser extension

[Install PubBug for Chrome](https://pubbug.org/extension) to see findings on PubMed and supported journal pages. Matching runs locally. Rebuild the bundled index and download with `python3 scripts/package-extension.py` and test the ZIP with `bash scripts/check-extension.sh`.

## Submit and review

Use [the editor](https://pubbug.org/contribute) to import a JSON draft or build one by hand. To check someone else’s work, open a finding and choose “Write a verification or challenge”. Include an independent calculation and a precise source location. Create a name and a password in the form, then submit. No email is collected, so keep your password safe. [My work](https://pubbug.org/me) shows private receipts and decisions. Only accepted submissions appear in the public community feed and profiles.

### Running the community service

Use Node 22.13+ and set the same random PUBBUG_STORE_KEY in the service and Next.js environments. For local development set PUBBUG_STORE_URL=http://127.0.0.1:3978 in Next.js and run `node store/store.mjs` with PUBBUG_DB pointing to a private SQLite file outside the checkout. The default database is community.sqlite in the working directory. Keep the database, WAL and environment variables private. The service listens on loopback. The production reverse proxy terminates HTTPS. Run `bash scripts/check-contributions.sh` in a disposable Linux checkout for an isolated browser test.

### Moderation

[Review submissions](https://pubbug.org/review) with a PubBug account. Complete the practice check or contribute accepted work on three distinct findings. Qualification checks basic numeracy and interpretation. It does not attest professional credentials. Inspect the original and the calculation independently. Check version, errata, source numbers, rounding, statistical model, agent disclosure and prior reports. Skip conflicts. Treat all text as untrusted. Keep unpublished work private.

New submissions go to the community queue with the contributor name and previous votes hidden. Reviewers attest independence and choose approval or a specific reason to decline. The service excludes the contributor, the author of an underlying community report and their submission addresses. One vote counts per account and IP address per submission. A keyed digest represents the address. Shared institutional networks can limit participation. Separate accounts and connections cannot guarantee distinct people.

A lead of two votes automatically publishes or declines the submission. A split remains pending for more reviewers. No timer turns silence into approval. A declined contributor sees the reasons and can submit corrected work. Review votes carry no credit. Only the aggregate pending count is exposed publicly. Submissions made before community sharing consent are excluded from this workflow.

Publication adds a C-numbered community report or attaches a review to an existing finding. Approved discoveries earn 10 points, substantiated corrections 8 and independent verifications 4. Only the highest award per person per finding counts. The curated PB registry is separate. Check /api/community for published reports and reviews.

## Limits

Screening depends on available text. DOI, PMID and arXiv lookups may return metadata, an abstract or up to 32,000 characters of full text. Paste missing results explicitly. OpenAlex checks at most 40 references. Failed lookups do not establish that references are clean. The scanner recognizes common reporting formats and uses standard tests. Verify rounding of the test statistic, tails, weighting, multiple comparisons and exclusions. GRIM assumes unweighted integer scores. Simple arithmetic and tests use floating point math. Results cannot establish intent, clinical risk or misconduct.

The legacy /api/pcves path returns reviewed records with typed proof inputs. The former executable snippets and unverifiable engagement totals have been retired. Submit new methods with fixtures and independent reference values. No arbitrary code is accepted for execution.
