import csv
import json
import urllib.request
import urllib.parse
import time
from pathlib import Path

works = sorted(
    set(
        v.get("doi", v.get("paper_link", "").split("doi.org/")[-1]).split()[0].lower()
        for f in [
            "bl",
            "europepmc-rng",
            "europepmc-supplementary-files-scan",
            "misc-within-paper-image-scans",
        ]
        for v in csv.DictReader(open(f + ".csv"))
    )
)
links = json.loads(Path("audit-links.json").read_text())["links"]
works = sorted(
    set(works)
    | {
        doi
        for doi, _, _, _, kind in links
        if doi
        and kind in ("synthetic_or_prng_data", "numbers_from_a_random_number_generator")
    }
)
out = {}
metadata = {}
for i in range(0, len(works), 35):
    batch = works[i : i + 35]
    url = (
        "https://www.ebi.ac.uk/europepmc/webservices/rest/search?"
        + urllib.parse.urlencode(
            dict(
                query=" OR ".join(f'DOI:"{d}"' for d in batch),
                format="json",
                pageSize=100,
            )
        )
    )
    for row in json.load(urllib.request.urlopen(url, timeout=12))["resultList"][
        "result"
    ]:
        d = row.get("doi", "").lower()
        if d in batch and d not in out:
            metadata[d] = [
                row.get("title", ""),
                row.get("journalTitle", ""),
                row.get("pubYear", 0),
            ]
            out[d] = [row.get("pmcid", ""), row.get("pmid", "")]
    print(i, len(works), len(out), flush=True)
    json.dump(out, open("ids.json", "w"))
    json.dump(metadata, open("metadata.json", "w"))
    time.sleep(0.2)
