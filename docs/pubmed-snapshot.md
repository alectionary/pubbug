# PubMed reference lists

PubBug imports a slice of the [2026 PubMed annual baseline](https://pubmed.ncbi.nlm.nih.gov/download/), courtesy of the U.S. National Library of Medicine. This historical sample omits subsequent updates and deletions. The file selection follows baseline order starting at file 1280 and descending. This is a convenience sample, with no inference about the rest of the literature.

A paper counts once by PMID. PubBug requires a journal article with a title, matching identifiers in both XML sections and a reference to at least one other PMID. Ordinals count reference entries in PubMed order, including gaps for unlinked and ambiguous entries. Repeated positions are retained. The API reports this sample separately from full-text PMC extractions and dataset inputs because records can overlap.

## Build and publish

Run `bash /path/to/scripts/build-pubmed.sh` in an empty scratch directory on an Agent37 worker with Python 3.11+, curl, 4 cores, 5 GiB RAM and 5 GiB disk. Use a focused gate-run with the scripts directory synced. Use a fresh directory after changing the source or parser. Re-running a stopped download with unchanged settings skips complete parts. Each file is verified against the NLM checksum before ingestion. The verification pass independently parses two source files using ElementTree.

The output is one read-only SQLite snapshot. Each outgoing entry uses a little-endian 32-bit target PMID and 16-bit ordinal. The reverse table groups consecutive targets into buckets of 256. Each bucket starts with 256 little-endian 16-bit counts and then the same six-byte entries with source PMIDs. Overflow aborts the build. The checked SHA-256 and size appear after SNAPSHOT.

With the worker lease active, stream `gzip -1c snapshot.next` over SSH to the host running `python3 install-pubmed.py SHA256 SIZE` from the same commit. The installer uses a same-directory staging file, a six GiB free space reserve, digest and database checks, and an atomic rename. Stop concurrent installers and retain the prior build on the worker if a rollback is needed. The web service opens each snapshot read-only per request. No restart is needed on refresh.

Run `node scripts/check-pubmed-release.mjs` after switching. The public manifest at [PubBug](https://pubbug.org/api/dependencies?manifest=1&id=39652367) lists all source file hashes. The example records link to each other at different positions. This checks direction, source hashes and DOI resolution.
