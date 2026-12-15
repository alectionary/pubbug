import hashlib
import io
import json
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from decimal import Decimal
from pathlib import Path

name = sys.argv[1]
spec = json.loads((Path(__file__).parent.parent / "data/replays.json").read_text())[name]

def fetch(url, limit):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent":"PubBug/1 (https://pubbug.org)"}), timeout=12) as response:
        data = response.read(limit+1)
        if len(data)>limit:
            raise ValueError("Source too large")
        return data

meta = json.loads(fetch("https://api.crossref.org/works/"+spec["doi"], 2000000))["message"]
if meta["DOI"].lower()!=spec["doi"] or meta.get("update-to") or meta.get("updated-by"):
    raise ValueError("Check publication status")
data = fetch(spec["evidenceUrl"], 16000000)
digest = hashlib.sha256(data).hexdigest()
if digest != spec["sha256"]:
    raise ValueError("Source changed")
sheet, columns, end = (4,"VWX",52) if name=="figure7a" else (2,"CDEF",502)
with zipfile.ZipFile(io.BytesIO(data)) as book:
    xml = ET.fromstring(book.read(f"xl/worksheets/sheet{sheet}.xml"))
cells = {c.get("r"):c.findtext("{*}v") for c in xml.findall(".//{*}c") if c.get("t","n")=="n"}
rows = [[Decimal(str(float(cells[k+str(i)]))) for k in columns] for i in range(2,end+1)]
if name=="figure7a":
    if rows[0][1:] != [Decimal("0.833")]*2:
        raise ValueError("Sample mismatch")
    result = [sum(w==x for v,w,x in rows),sum(v==w for v,w,x in rows)]
else:
    if rows[0] != list(map(Decimal,["971.05","299730.4","971.10","44730.4"])):
        raise ValueError("Sample mismatch")
    diffs = [(c-e,d-f) for c,d,e,f in rows]
    if any(abs(x-a)>Decimal("0.000001") for pair in diffs for x,a in zip(pair,diffs[0])):
        raise ValueError("Nonconstant gap")
    result = list(map(float,diffs[0]))
if result!=spec["answers"]:
    raise ValueError("Calculation mismatch")
print(json.dumps(dict(sha256=digest, answers=result, rows=len(rows), title=meta["title"][0], samples=[list(map(str,r)) for r in (rows if len(rows)<100 else [rows[0],rows[250],rows[-1]])])))
