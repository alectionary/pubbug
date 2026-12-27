import html
import re
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

citations = json.load(sys.stdin)
links = json.loads(Path("data/audit-links.json").read_text())["links"]
keys = sorted({d for d, *_ in links if d and d not in citations})
result = {}
for offset in range(0, len(keys), 30):
    batch = keys[offset:offset+30]
    url = "https://api.crossref.org/works?" + urllib.parse.urlencode({
        "filter": ",".join("doi:" + d for d in batch),
        "rows": len(batch),
        "select": "DOI,title,container-title,published,author",
    })
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "PubBug/1.0 (https://pubbug.org)"})
        with urllib.request.urlopen(req, timeout=15) as response:
            items = json.load(response)["message"]["items"]
    except Exception as error:
        print(str(error)[:100], file=sys.stderr, flush=True)
        if not result:
            break
        time.sleep(3)
        continue
    for item in items:
        key = item["DOI"].lower()
        if key in batch and item.get("title"):
            names = [a.get("family", "") + " " + a.get("given", "") for a in item.get("author", [])]
            result[key] = [item["title"][0], (item.get("container-title") or [""])[0],
                           item["published"]["date-parts"][0][0], ", ".join(n.strip() for n in names if n.strip()), "", ""]
    print(offset, len(result), file=sys.stderr, flush=True)
    time.sleep(1)
for row in result.values():
    row[0] = " ".join(html.unescape(re.sub(r"</?[a-zA-Z][^>]*>", "", row[0])).split())
print(json.dumps(citations | result, ensure_ascii=False, sort_keys=True, separators=(",", ":")))
