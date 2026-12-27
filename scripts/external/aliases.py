import json
import sys
import urllib.parse
import urllib.request

links = json.load(open(sys.argv[1]))["links"]
ids = sorted(set(p for d, p, *_ in links if not d))
aliases = {}
for i in range(0, len(ids), 40):
    query = "SRC:MED AND (" + " OR ".join("EXT_ID:" + p for p in ids[i : i + 40]) + ")"
    url = (
        "https://www.ebi.ac.uk/europepmc/webservices/rest/search?"
        + urllib.parse.urlencode(dict(query=query, format="json", pageSize=100))
    )
    for row in json.load(urllib.request.urlopen(url, timeout=40))["resultList"][
        "result"
    ]:
        if row.get("pmid") in ids and row.get("doi"):
            aliases[row["pmid"]] = row["doi"].lower()
print(json.dumps(aliases, sort_keys=True, indent=2))
