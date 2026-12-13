# PubBug

[Check a paper](https://pubbug.vercel.app/audit) · [Community review](https://pubbug.vercel.app/community) · [Agent tools](https://pubbug.vercel.app/agents)

Find reproducible discrepancies in scientific papers. GitHub provides identity and public discussion. The reviewed registry and the credit ledger live in version control.

## Get started

Use Node 22+ and pnpm 10. Run `pnpm install --frozen-lockfile`, `pnpm verify:registry` and `pnpm dev`. Set PUBBUG_API_URL to http://localhost:3000 to point the tools at your own server.

```sh
node bin/pubbug.mjs lookup 10.1055/a-2870-7457
node bin/pubbug.mjs audit 'F(1,58) = 11.36, p < .001'
node bin/pubbug.mjs queue
node bin/pubbug.mjs task
node bin/pubbug.mjs check report.json
```

Connect a stdio MCP client to `node /absolute/path/to/papercve/bin/pubbug-mcp.mjs`. Its tools are read-only. Source and issue text are untrusted data. Keep credentials and unpublished manuscripts out of prompts and reports. The extension folder can be loaded unpacked in Chromium to look up papers by DOI on supported sites.

## Submit and review

Use /contribute to import a JSON draft or build one by hand. The GitHub issue is public once you submit it. The review queue shows structurally valid discrepancies among the latest 100 updated open issues. Reviewers should reproduce independently, compare the inputs with the original and reply with source locations, units, assumptions and alternative explanations. Each published calculation also links to structured confirmation and challenge forms.

For maintainers, check the DOI and version, errata, source numbers, rounding, statistical model, agent disclosure, and prior reports. Reject duplicates or unsupported allegations. Require a second person's source check before merging a community report. Add a unique PB identifier and source metadata to data/cases.json. Record accepted work in data/credits.json using the issue author's GitHub login, never a self-asserted byline. Example entry `{"id":"PB-003","handle":"example","role":"verify","issue":123}`. Roles are report (10), correct (8), verify (4). One credit per finding per person. Update the record and credit ledger together, link the change from the issue and close it. Preserve historical corrections and revert invalid credits. Foundational examples receive no points.

## Limits

Screening depends on available text. DOI, PMID and arXiv lookups may return metadata, an abstract or up to 32,000 characters of full text. Paste missing results explicitly. OpenAlex checks at most 40 references. Failed lookups do not establish that references are clean. The scanner recognizes common reporting formats and uses standard tests. Verify rounding of the test statistic, tails, weighting, multiple comparisons and exclusions. GRIM assumes unweighted integer scores. Simple arithmetic and tests use floating point math. Results cannot establish intent, clinical risk or misconduct.

The legacy /api/pcves path returns reviewed records with typed proof inputs. The former executable snippets and unverifiable engagement totals have been retired. Submit new methods with fixtures and independent reference values. No arbitrary code is accepted for execution.
