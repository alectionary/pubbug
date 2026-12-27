# PubMed citation pairs and numerical dependencies

The [NIH iCite Open Citation Collection, November 2026](https://doi.org/10.35092/yhjc35276431.v1) supplies pairs of PubMed identifiers under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). PubBug keeps the ten million smallest distinct citing PMIDs with a non-self link, plus six example identifiers if present. Both identifiers must be between 1 and 49,999,999. The November input contained 941,254,768 rows. The range check excluded 125. The ten millionth eligible PMID was 16325808. The sample skews toward older records. A PMID is a publication record, not necessarily a journal research article or a distinct experiment.

The two indexes overlap the [PubMed XML sample](pubmed-snapshot.md). Do not add their counts. An internal pair has both endpoints in the citing sample. The reverse index counts only sources in that sample. Unavailable links, titles or full texts say nothing about independence. Open Citation Collection pairs lack reference positions. Keep the XML references for that purpose.

## Rebuild

Run `bash /path/to/scripts/build-occ.sh` from empty scratch on the Linux worker with curl, unzip, g++, 6 GiB RAM and 7 GiB disk. The script pins the Figshare file and checks its publisher digest. The first pass counts degrees. The second fills exact arrays, sorts each reference list, removes duplicates and builds the transpose. The builder checks every pair against that transpose. The output contains two offset tables and delta-encoded PMID lists, grouped in 64-record blocks. The separate verify-occ reader decodes every persisted list, checks ordering and membership, and reconciles totals in both directions. Use a new directory when changing the input or build, and never publish partial output.

Stream the checked graph.bin bytes to `python3 scripts/install-occ.py SHA256 BYTES 0` on Atlas. Resume an interrupted stream by supplying the length of the matching hidden staging file as the final argument and skipping exactly that many bytes on the sender. The installer checks available space, SHA-256, header, block boundaries and record counts before an atomic replacement. The site reads one block per direction. The public API returns up to 25 entries per direction per page. Use `titles=1` for best-effort Europe PMC titles and exact DOI resolution when the local index lacks an identifier. Run `node scripts/check-occ-release.mjs` after publication.

## Evidence

Run `python3 scripts/trace-results.py` from the checkout to download and hash the four originals, check both citing XML documents and compare with the committed data. The trial figure and WHO figure were transcribed and checked visually. Review those figures independently before updating digests. The two XML sources supply named rows, cited DOIs and published totals. The checker verifies each table separately. Equal trial names can refer to different participant sets and follow-up periods.

The trace endpoint returns directed links from subgroup counts to precise outputs. Recalculate the WHO fixed-effect odds ratio from the counts, including the published sensitivity analysis excluding RECOVERY. The later tables support claims only about the reproduced totals and the four Table 1 point estimates. A matching input does not establish how one author obtained data from another. No citation is promoted automatically.
