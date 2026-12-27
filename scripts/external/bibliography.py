import concurrent.futures
import html
import re
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

links = json.loads(Path("data/audit-links.json").read_text())["links"]
cohort = json.loads(Path("data/external-reports.json").read_text())["papers"]
registry = {d or "pmid:" + p for d, p, *_ in links}
extra = {p["doi"] for p in cohort} - registry
keys = sorted(extra if "--extra" in sys.argv else registry | extra)
rows = {}


def resolve(batch):
    query = " OR ".join(
        "EXT_ID:" + key[5:] + " AND SRC:MED" if key.startswith("pmid:") else f'DOI:"{key}"'
        for key in batch
    )
    url = "https://www.ebi.ac.uk/europepmc/webservices/rest/search?" + urllib.parse.urlencode(
        dict(query=query, format="json", pageSize=150)
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=15) as response:
                return json.load(response)["resultList"]["result"]
        except Exception as error:
            print("request", str(error)[:80], file=sys.stderr, flush=True)
            time.sleep(2**attempt)
    return []


def process(batch):
    records = resolve(batch)
    time.sleep(0.35)
    result = {}
    for r in records:
        for key in (r.get("doi", "").lower(), "pmid:" + r.get("pmid", "")):
            if key in batch and r.get("title") and key not in result:
                result[key] = [
                    r["title"], r.get("journalTitle", ""), int(r.get("pubYear") or 0),
                    r.get("authorString", ""), r.get("pmid", ""), r.get("pmcid", "")
                ]
    return result


def write_citations(rows):
    for record in rows.values():
        record[0] = " ".join(html.unescape(re.sub(r"</?[a-zA-Z][^>]*>", "", record[0])).split())
    print(json.dumps(rows, sort_keys=True, ensure_ascii=False, separators=(",", ":")))


if "--format" in sys.argv:
    write_citations(json.load(sys.stdin))
    sys.exit(0)


with concurrent.futures.ThreadPoolExecutor(3) as pool:
    for i, result in enumerate(pool.map(process, [keys[i:i+38] for i in range(0, len(keys), 38)])):
        rows.update(result)
        if i % 25 == 0:
            print(i, len(rows), file=sys.stderr, flush=True)
        if i == 6 and not rows:
            raise RuntimeError("No matching records")
write_citations(rows)
