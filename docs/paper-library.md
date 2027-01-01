# PubBug paper library

## Automatic text copies

Install with `bash scripts/install-mirror.sh` after merging. The timer on Atlas refreshes the list of public PMC version IDs daily from the literature scanner (plus top-cited CC BY 4.0 candidates from Europe PMC when queued supply is below 10,000 and the database is under 1.8 GiB), works through 500 versions per invocation and gives rechecks priority. Text is served from a private SQLite database with a covering `papers_active` index. The web service has read-only access. New ingestion stops cleanly at 2 GiB of database storage or below 6 GiB free disk while rechecks of existing copies continue so active papers do not expire. Move the compressed bodies to object storage before increasing that limit.

The [rights worker](../scripts/mirror_rights.py) fetches public PMC metadata before any XML. An article must be an English research article, pass identity and checksum checks, carry one CC BY 4.0 licence matching a known publisher notice, supply named authors and copyright attribution, and have a matching active CC BY 4.0 version-of-record licence in Crossref. The verified publisher allowlist covers PLOS (`10.1371`), Frontiers (`10.3389`), Springer Nature / BMC / Springer (`10.1038`, `10.1186`, `10.1007`), MDPI (`10.3390`), Oxford University Press (`10.1093`) and the American Society for Clinical Investigation (`10.1172`). Adding another template requires inspecting its full notice and any credit lines. Never learn approvals from rejected candidates. Use `--requeue-reason` to re-evaluate previously skipped rows after expanding the verified allowlist.

When PubBug does not mirror a paper itself, web pages (paper records, cases, citation maps, library search and missing library versions) link to [Many Copies](https://manycopies.org/?view=articles) with `rel="nofollow noopener noreferrer"` so readers know they might find a copy there; `/api/library` and `/api/mcp/library` keep machine/plugin 404 responses free of third-party links.

These rules reject uncertain rights, including detected third-party credits and extra licences. Text extraction omits tables, figures, supplements and some quotations. The index records evidence on each approved copy. Source changes and failed rights checks remove a copy. Transient errors never extend eligibility. Rechecks start after 14 days and access expires after 30 days without confirmation. Bump the policy in both reader and writer when narrowing eligibility, and reprocess decisions before publishing under the new policy.

For removal, run the following command on Atlas with the actual PMCID. It removes the body and search entry and puts the PMCID on the persistent block list. Preserve blocks when restoring backups.

```sh
runuser -u pubbug-rights -- python3 -B /opt/pubbug/rights/scripts/mirror_rights.py /srv/pubbug-rights/library.sqlite --block PMC12345
```

Check for an editorial copy too. Verify that API and page return 404 and the catalogue and sitemap omit the affected version. Submit rights concerns via the link on each article.

## Editorial copies

Use the [manifest](../data/mirror.json) for separately reviewed versions with tables, a reading guide and a matching case when available. Run `python3 scripts/paper_mirror.py <empty-directory>` to verify both hashes. Copy only matching compressed objects to the private directory `/srv/pubbug-mirror` on Atlas. Back up these files and the manifest together. For removal, quarantine the object and remove the manifest entry after blocking automatic ingestion.

## Colab screening

Run the ML guard on the pipeline through gate-run before Colab. Run `scripts/mirror-colab.sh rights-dec24 1000` to take the most frequently seen 1,000 public PMC versions in the scanner. Repeat with the same name to resume. Colab checkpoints small JSON decisions to Google Drive. A changed filter invalidates cached decisions. These files are screening results only. To evaluate a batch, supply one version ID per line to the rights worker with `--queue`. It re-fetches evidence from the original services and never trusts an external approval or article body.
