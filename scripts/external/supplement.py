import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

links = json.loads(Path("data/audit-links.json").read_text())["links"]
keys = sorted({"pmid:" + p for d, p, *_ in links if not d})
records = json.load(sys.stdin)
for offset in range(0, len(keys), 25):
    batch = keys[offset:offset+25]
    query = "SRC:MED AND (" + " OR ".join("EXT_ID:" + k[5:] for k in batch) + ")"
    url = "https://www.ebi.ac.uk/europepmc/webservices/rest/search?" + urllib.parse.urlencode(
        dict(query=query, format="json", pageSize=100)
    )
    with urllib.request.urlopen(url,timeout=20) as response:
        for item in json.load(response)["resultList"]["result"]:
            pmid = item["id"]
            key = "pmid:" + pmid
            if key in batch and item.get("title"):
                records[key] = [item["title"], item.get("journalTitle",""), int(item.get("pubYear") or 0),
                                item.get("authorString",""), pmid, item.get("pmcid","")]
    print("PMID batch",offset, file=sys.stderr,flush=True)
for doi in sorted({d for d, *_ in links if d.startswith(("10.48550/","10.7910/"))}):
    try:
        with urllib.request.urlopen("https://api.datacite.org/dois/"+doi,timeout=10) as response:
            item = json.load(response)["data"]["attributes"]
            if item["doi"].lower()==doi:
                records[doi] = [item["titles"][0]["title"], item["publisher"], item["publicationYear"],
                                ", ".join(a["name"].replace(", ", " ") for a in item["creators"]), "", ""]
    except Exception as error:
        print(doi, str(error)[:100],file=sys.stderr)
print(json.dumps(records,ensure_ascii=False,separators=(",",":")))
