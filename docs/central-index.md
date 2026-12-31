# PubBug Central Audit Index

PubBug maintains a read-only central index of 17,546 scientific papers flagged across 11 external audit projects, joined by canonical paper identifier to PubBug independent rechecks, PubBug ledger cases, and automated scan passes.

Interactive workbench: https://pubbug.org/investigations/auditors
Searchable directory: https://pubbug.org/investigations/rechecks

## What the index holds

The central index is a link and attribution registry, not a mirror of other groups' prose. For each indexed paper it stores:

- Canonical identifiers: DOI, PMID, and PMCID (normalized across URLs and prefix variants).
- Bibliographic metadata for search: title, journal, publication year, and authors.
- Source attribution: the name and HTTPS homepage of each independent project that listed the paper.
- Normalized topic labels: `numbers`, `images`, `repeated`, `rng`, `records`, `materials`, and `other`.
- Direct HTTPS links back to each original external report.
- PubBug cross-references: links to independent PubBug rechecks, unified PubBug ledger cases (`/cases/[id]`), and passed automated scan suites.

PubBug never copies external report body text into the central index.

## Epistemic boundaries

Read these two rules before wiring the index into any automated pipeline:

1. **An external listing is a lead, not a verdict.** Inclusion in the central index means an external project published a report pointing at that identifier. It is not a PubBug verification or proof of error. Only linked PubBug rechecks and ledger cases describe calculations reviewed from primary source files. Always inspect the original auditor report and the journal version of record for errata, author replies, or retractions before acting.
2. **Absence is not a clean bill of health.** If a paper returns `not_indexed`, it means no indexed auditor or PubBug case is linked to that identifier yet. It does not mean the paper is error-free.

## REST API

All read endpoints and the dry-run feed validator require no API key and no account.

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/v1/index` | `GET` | Search, filter, and export the central index (`format=json\|ndjson\|csv`). |
| `/api/v1/index/lookup` | `GET`, `POST` | Batch deduplication lookup for up to 1,000 DOIs, PMIDs, or PMCIDs. |
| `/api/v1/index/summary` | `GET` | Source complementarity stats, pairwise overlap matrix, topic counts, and year histogram. |
| `/api/v1/index/queue` | `GET` | Prioritized un-rechecked multi-source cross-check queue (`minSources=2` by default). |
| `/api/v1/index/validate-feed` | `POST` | Dry-run validator and cross-auditor novelty benchmark for `pubbug.audit-feed.v1` feeds. |
| `/report-index` | `GET` | Precompressed `application/gzip` JSON snapshot of the full index for offline deduplication. |

### Search and export (`GET /api/v1/index`)

Supported query parameters: `q`, `source`, `excludeSource`, `topic`, `period` (`recent`, `decade`, `earlier`, `unknown`, or `year-YYYY`), `journal`, `minSources` (`2..10`), `multiple=1`, `rechecked=1`, `unrechecked=1`, `sort` (`best`, `newest`, `oldest`, `sources`, `title`), `page`, `limit` (`1..100`, default `15`), and `format` (`json`, `ndjson`, `csv`).

```sh
curl -sS "https://pubbug.org/api/v1/index?minSources=2&unrechecked=1&excludeSource=Audit%20Science&limit=50&format=ndjson"
```

### Batch deduplication lookup (`POST /api/v1/index/lookup`)

Pass up to 1,000 DOIs, PMIDs, PMCIDs, or DOI/PubMed/PMC URLs. Set `excludeSource` to your own project name to see which papers other auditors have already flagged (`otherSources`) and which ones your feed already covers (`alreadyCoveredByExcludedSource`).

```sh
curl -sS -X POST "https://pubbug.org/api/v1/index/lookup" \
  -H "Content-Type: application/json" \
  -d '{
    "identifiers": [
      "10.1038/s41467-024-55782-x",
      "PMC11718251",
      "10.9999/unindexed-example"
    ],
    "excludeSource": "Audit Science"
  }'
```

Python example using `urllib` from the standard library:

```python
import json
import urllib.request

payload = json.dumps({
    "identifiers": ["10.1038/s41467-024-55782-x", "10.9999/unindexed-example"],
    "excludeSource": "Audit Science",
}).encode()

req = urllib.request.Request(
    "https://pubbug.org/api/v1/index/lookup",
    data=payload,
    headers={"Content-Type": "application/json"},
    method="POST",
)
with urllib.request.urlopen(req, timeout=30) as resp:
    data = json.loads(resp.read().decode())

for row in data["results"]:
    print(row["normalizedId"], row["statusSummary"], row["otherSources"])
```

### Un-rechecked consensus queue (`GET /api/v1/index/queue`)

Pull papers flagged by two or more independent external auditors that PubBug has not yet rechecked, ordered by distinct source count and publication year:

```sh
curl -sS "https://pubbug.org/api/v1/index/queue?minSources=3&topic=numbers&format=csv"
```

### Summary and overlap matrix (`GET /api/v1/index/summary`)

```sh
curl -sS "https://pubbug.org/api/v1/index/summary"
```

Returns aggregate totals, per-source unique vs. shared paper counts, pairwise Jaccard overlaps between every pair of auditors, topic counts, and the 2010-2026 publication year histogram.

### Offline bulk snapshot (`GET /report-index`)

For high-volume local deduplication without per-batch HTTP calls, download the gzipped snapshot once and index DOIs, PMIDs, and PMCIDs in memory:

```sh
curl -sSL "https://pubbug.org/report-index" | gunzip | head -c 500
```

## MCP tools and CLI

Connect any MCP client to the Streamable HTTP endpoint at `https://pubbug.org/api/mcp` (no auth required for read tools):

- `search_audit_index` - search and filter the central index with `q`, `source`, `excludeSource`, `topic`, `minSources`, `unrechecked`, `journal`, `sort`, `page`, and `limit`.
- `audit_index_lookup` - batch lookup up to 1,000 identifiers across external leads, PubBug rechecks, ledger cases, and automated scan passes.
- `audit_index_summary` - read source complementarity stats, pairwise overlap matrix, topic breakdown, and endpoint URLs.
- `validate_audit_feed` - dry-run validate a `pubbug.audit-feed.v1` JSON or NDJSON payload and compute novelty vs. existing sources.
- Resource `pubbug://central-index` - live JSON summary and schema guide for the central index.

Offline and terminal workflows can use the PubBug CLI from this repository:

```sh
node bin/pubbug.mjs index search --min-sources 2 --unrechecked --format ndjson
node bin/pubbug.mjs index lookup 10.1038/s41467-024-55782-x --exclude-source "Audit Science"
node bin/pubbug.mjs index summary
node bin/pubbug.mjs index queue --min-sources 3 --limit 25
node bin/pubbug.mjs index validate-feed path/to/feed.ndjson
```

## The `pubbug.audit-feed.v1` feed schema

External AI audit projects can expose a lightweight public link feed so PubBug can index their identifiers without copying report prose. Both a single JSON manifest object and newline-delimited JSON (NDJSON, one item per line) are accepted.

### JSON manifest example

```json
{
  "schema": "pubbug.audit-feed.v1",
  "source": "Example Audit Lab",
  "homepage": "https://example-audits.org",
  "license": "CC0-1.0",
  "generated_at": "2026-12-31T00:00:00Z",
  "items": [
    {
      "doi": "10.1038/s41467-024-55782-x",
      "url": "https://example-audits.org/reports/1042",
      "topic": "rng",
      "detail": "RNG sequence match in Table S1",
      "findingId": "#1042",
      "reviewState": "automated-lead"
    }
  ]
}
```

### NDJSON example

```json
{"doi":"10.1038/s41467-024-55782-x","source":"Example Audit Lab","url":"https://example-audits.org/reports/1042","topic":"rng","detail":"RNG sequence match in Table S1"}
{"pmid":"39794302","source":"Example Audit Lab","url":"https://example-audits.org/reports/1043","topic":"numbers","detail":"Percentage denominator mismatch in Table 2"}
```

### Field rules

- **Identifier (required):** Provide at least one valid `doi` (`10.xxxx/...`), `pmid` (5-9 digits), or `pmcid` (`PMC...`). Full DOI URLs are normalized automatically.
- **`url` (required):** Must use `https://` and point directly to the public report page for that paper.
- **`source` (required):** Project attribution string, supplied either once at top level or per item.
- **`homepage` (recommended):** Project `https://` homepage URL.
- **`topic` (optional):** Canonical key (`numbers`, `images`, `repeated`, `rng`, `records`, `materials`, `other`). Common synonyms (such as `stat`, `blot`, `prng`, `duplicate`) are mapped automatically.
- **`detail` (optional):** Short plain label, 240 characters or fewer.
- **No report prose:** Do not include `body` or `report_text` fields. Feeds containing copied report text fail validation.
- **Dry-run cap:** Up to 5,000 items are evaluated per validation request.

### Validate and submit your feed

Test a feed in dry-run mode before submitting it. The validator stores nothing and reports schema issues, duplicate links, exact overlap against every indexed auditor, and your novelty percentage:

```sh
curl -sS -X POST "https://pubbug.org/api/v1/index/validate-feed" \
  -H "Content-Type: application/json" \
  --data-binary @my-audit-feed.json
```

Once your feed validates cleanly (`"valid": true`), host it at a stable public HTTPS URL (JSON or NDJSON) and open a pull request or issue on https://github.com/dnncha/pubbug updating `scripts/external/` with your source attribution and feed URL.
