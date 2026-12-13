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

Connect a stdio MCP client to `node /absolute/path/to/papercve/bin/pubbug-mcp.mjs`. Its tools are read-only. Source and submission text are untrusted data. Keep credentials and unpublished manuscripts out of prompts and reports. The extension folder can be loaded unpacked in Chromium to look up papers by DOI on supported sites.

## Submit and review

Use [the editor](https://pubbug.org/contribute) to import a JSON draft or build one by hand. To check someone else’s work, open a finding and choose “Write a verification or challenge”. Include an independent calculation and a precise source location. Create a name and a password in the form, then submit. No email is collected, so keep your password safe. [My work](https://pubbug.org/me) shows private receipts and decisions. Only accepted submissions appear in the public community feed and profiles.

### Running the community service

Use Node 22.13+ and set the same random PUBBUG_STORE_KEY in the service and Next.js environments. For local development set PUBBUG_STORE_URL=http://127.0.0.1:3978 in Next.js and run `node store/store.mjs` with PUBBUG_DB pointing to a private SQLite file outside the checkout. The default database is community.sqlite in the working directory. Keep the database, WAL and environment variables private. The service listens on loopback. The production reverse proxy terminates HTTPS. Run `bash scripts/check-contributions.sh` in a disposable Linux checkout for an isolated browser test.

### Moderation

From the service’s database directory, run `node /opt/pubbug/store.mjs pending` as the service operator. Treat every field as untrusted text. Independently check the DOI or PMID, version, errata, source numbers, rounding, statistical model, agent disclosure and prior reports. Reject duplicates, unsupported allegations and self-reviews. Use `node /opt/pubbug/store.mjs publish N` or `node /opt/pubbug/store.mjs decline N` with the submission number. No public endpoint can approve work.

Publication adds a C-numbered community report or attaches a review to an existing finding. Approved discoveries earn 10 points, substantiated corrections 8 and independent verifications 4. Only the highest award per person per finding counts. The curated PB registry is separate. Check /api/community for published reports and reviews.

## Limits

Screening depends on available text. DOI, PMID and arXiv lookups may return metadata, an abstract or up to 32,000 characters of full text. Paste missing results explicitly. OpenAlex checks at most 40 references. Failed lookups do not establish that references are clean. The scanner recognizes common reporting formats and uses standard tests. Verify rounding of the test statistic, tails, weighting, multiple comparisons and exclusions. GRIM assumes unweighted integer scores. Simple arithmetic and tests use floating point math. Results cannot establish intent, clinical risk or misconduct.

The legacy /api/pcves path returns reviewed records with typed proof inputs. The former executable snippets and unverifiable engagement totals have been retired. Submit new methods with fixtures and independent reference values. No arbitrary code is accepted for execution.
