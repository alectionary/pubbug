# External reports

The directory links to other people's work. The link registry contains identifiers and topics, without copies of the auditors' reports. Evidence Guide provides the dated registry snapshot. Blacklight and the Metascience Observatory provide their own lists. The additional X links are manually attributed by DOI and post, with the discovery pages linked from the directory. Recheck the linked sources for revisions, responses or withdrawals before featuring a comparison.

## Refresh

In a private working directory outside the checkout, set `repo` to the PubBug checkout. Download `manifest.json` and `checks.ndjson.gz` from the same [Evidence Guide release](https://github.com/Dawes-Institute/paper-checks/releases). Use the matching release tag. Keep the downloaded records and intermediate files private.

```sh
python3 "$repo/scripts/external/registry.py" . data-2026-12-25 > audit-links.json
python3 "$repo/scripts/external/aliases.py" audit-links.json > audit-aliases.json
python3 "$repo/scripts/external/catalog.py" --fetch
python3 "$repo/scripts/external/resolve.py"
python3 "$repo/scripts/external/catalog.py"
```

Check changed identifiers, removed reports and source counts. Copy the three generated files named audit-links.json, audit-aliases.json and external-reports.json into data. Run the bounded screen on Agent37 from the checkout.

```sh
private_log="$PWD/screen.log"
gate-run -C "$repo" --only agent37 --base-tools --no-status --cpu 2 --memory-gib 5 --sync-path scripts/external --sync-path data/external-reports.json -- "uv run --no-project --with numpy python scripts/external/test_screen.py && uv run --no-project --with numpy python scripts/external/screen.py data/external-reports.json" > screen.log
cd "$repo"
python3 scripts/external/coverage.py < "$private_log" > data/external-coverage.json
```

The reducer requires one receipt per DOI. Keep individual matches, table leads and failures in private storage. Check the date, coverage, snapshot tests and case links before committing a refresh.

## Scope

We look for a matching DOI in version 1 of the PMC article. Table cells must show a positive count followed by a parenthesized percentage to one decimal place. We ask whether any positive integer denominator could produce the pair, allowing both rounding boundaries. Weighting or truncation can make this check inappropriate.

We look at the first six direct XLSX links in filename order, up to 6 MB each. Within each, we take the first 20 worksheet XML files by filename and skip sheets over 8 MB uncompressed. For each contiguous numeric column run we test its start when it reaches 12 cells, and the first 32 possible starts if it reaches 43 cells. We compare 12 values in order against up to 4,096 NumPy draws for each combination of RandomState or default_rng, normal or uniform, and seeds 0, 1, 11, 42, 123, 2024 and 5489. The first two points fit a scale and shift. The next two narrow candidates by normalized ratios rounded to five places. Every residual must be smaller than one hundred-millionth of the absolute scale. Stop after the first match per paper. This search does not reproduce an auditor's precise claim or establish the role of the values. The public script separately checks the named files and claims with explicit controls.

Run `scripts/external/verify.py` with NumPy and openpyxl from the repository root on Agent37, feeding the private screen receipts on standard input. It downloads the pinned workbooks again, resolves worksheet titles, checks at most 64 contiguous cells from each candidate start and shifts the draws by one as a control. The scale and shift remain fixed from the first pass. Check for errors, short matches and nonzero shifted controls. Update the aggregate counts in the investigation from these results. This is a second parser on the same files, not a replication on new data.

## Directory citations

Run `python3 scripts/external/bibliography.py | python3 scripts/external/crossref.py | python3 scripts/external/supplement.py | python3 scripts/external/bibliography.py --format > report-citations.next.json` from the repository root on Agent37 after refreshing the registry. Check coverage and any identifier conflicts before replacing `data/report-citations.json`. Europe PMC supplies the title, journal, publication year, author list, PMID and PMCID in that order. Crossref supplies bibliographic fields for remaining DOIs. The supplement checks PubMed records through Europe PMC and arXiv and dataset DOIs through DataCite. The lookup requires an exact DOI or PMID. These fields support discovery and do not change the report or recheck status.

## For external AI auditors

If you run an independent paper-auditing project or automated pipeline, see [docs/central-index.md](../../docs/central-index.md) and the live workbench at https://pubbug.org/investigations/auditors. You can batch-check up to 1,000 DOIs, PMIDs, or PMCIDs against the 17,546-paper index, pull the un-rechecked multi-source cross-check queue, and dry-run validate a `pubbug.audit-feed.v1` JSON or NDJSON link manifest via `POST https://pubbug.org/api/v1/index/validate-feed` to check schema compliance and measure overlap and novelty before submitting a feed.
