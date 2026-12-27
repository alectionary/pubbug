import json
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"store"))
from citation_map import load, PMC

doi="10.1371/journal.pone.0201264"
work=json.dumps({"doi":doi,"ids":{"pmid":"https://pubmed.ncbi.nlm.nih.gov/30044858"}})
source=load((doi,"","PMC6059460",work,""))
version,digest,payload=next(row for row in source if row[0]=="PMC6059460.1")
assert digest=="25cae0dc27d7af446ae206c06d41ca2c39e18b4e02ab904a9e1391b002364ab3"
assert len(payload["refs"])==30
assert payload["refs"][18]["doi"]=="10.1136/bjsm.2003.005181"
target=next(r for r in payload["rows"] if r["anchor"]=="pone.0201264.t002" and r["row"]==5)
for pmc in ("PMC13389111","PMC8046881","PMC10708914"):
    url=PMC+pmc+".1/"+pmc+".1.xml"
    citing,tables=load((doi,"work",pmc,work,url))
    print(citing,tables)
    assert tables
    if pmc=="PMC13389111":
        shared=set(target["numbers"]) & set(tables[0]["numbers"])
        assert "0.41" in shared and "0.87" in shared and "0.65" not in shared
print("Verified exact source version, conflicting DOI and three citing tables")
