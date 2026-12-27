import hashlib
import json
from pathlib import Path
import re
import sys
import urllib.request
from xml.etree import ElementTree as ET

base="https://pmc-oa-opendata.s3.amazonaws.com/"
sources={}
def source(key,name,pmid,doi,where,url,sha):
    with urllib.request.urlopen(url,timeout=60) as response:
        raw=response.read(5000000)
    if hashlib.sha256(raw).hexdigest()!=sha:
        raise ValueError(f"{name} source revision changed")
    sources[key]=dict(name=name,pmid=pmid,doi=doi,where=where,url=url,sha256=sha)
    if not url.endswith(".xml"):
        return
    root=ET.fromstring(raw)
    ids={node.get("pub-id-type"):node.text for node in root.findall(".//article-meta/article-id")}
    if ids["doi"]!=doi or int(ids["pmid"])!=pmid:
        raise ValueError("wrong record")
    return root

def rows(xml,table):
    entries=xml.findall(f".//table-wrap[@id='{table}']//tbody/tr")
    return [["".join(x.itertext()).strip() for x in row] for row in entries if len(row)>1]

def refs(xml):
    return {r.get("id"):r.findtext(".//pub-id[@pub-id-type='doi']") for r in xml.findall(".//ref")}

def check(value,expect):
    if value!=expect:
        raise ValueError((value,expect))

def totals(entries):
    return [sum(col) for col in zip(*entries,strict=True)]

source("trial","RECOVERY",32678530,"10.1056/NEJMoa2021436","Figure 3 · preliminary report",base+"PMC7383595.1/NEJMoa2021436_f3.jpg","74f51b1104816722e20e46231c18d4742865a80a812294fbf6aebf119c280ae7")
source("who","WHO REACT",32876694,"10.1001/jama.2020.17023","Figure 2 · page 7","https://www.remapcap.eu/wp-content/uploads/2021/05/2020-09-JAMA_WHO_steroids_MA-1.pdf","f16e0a719e8acf197422e767ea93d31ff3e155a4dea002ff919ae11d39b5f75a")
review=source("review","Fernandes & Brábek",34325124,"10.1016/j.puhe.2021.05.028","Tables 1 and 2",base+"PMC8180552.1/PMC8180552.1.xml","13b55a3b56f64d94f1ada183b62cbec1e4884336535bd7041d70ca6759243145")
lee=source("lee","Lee et al.",33540128,"10.1016/j.ijid.2021.01.065","Methods and Table 2",base+"PMC7849442.1/PMC7849442.1.xml","298dcd57ebc92e789830f2d5931023ef782acc9cf53c4506e3d5fb1ad97a4bab")
trial=[[95,324,283,683],[298,1279,682,2604],[89,501,145,1034]]
who=[["RECOVERY",[95,324,283,683]],["DEXA-COVID 19",[2,7,2,12]],["CoDEX",[69,128,76,128]],["CAPE COVID",[11,75,20,73]],["COVID STEROID",[6,15,2,14]],["REMAP-CAP",[26,105,29,92]],["Steroids-SARI",[13,24,13,23]]]
check(who[0][1],trial[0])
check(totals(trial),[482,2104,1110,4321])
check(totals([row for _,row in who]),[222,678,425,1025])
for table,bibs in [("tbl1",["bib2"]),("tbl2",["bib2","bib6"])]:
    cited=[x.get("rid") for x in review.findall(f".//table-wrap[@id='{table}']//xref")]
    check([refs(review)[b] for b in bibs if b in cited],[sources[k]["doi"] for k in ["trial","who"][:len(bibs)]])
def counts(row):
    return [int(n) for cell in row[1:3] for n in re.match(r"^(\d+)/(\d+)",cell).groups()]
def effect(row):
    return float(row[3].split()[0])
subgroups=rows(review,"tbl1")
check([counts(x) for x in subgroups],trial[::-1]+[totals(trial)])
check([row[0] for row in subgroups],["No oxygen","Oxygen only","IMV","TOTAL"])
published=[dict(name=x[0],cells=counts(x),ratio=effect(x)) for x in subgroups[2::-1]+[subgroups[3]]]
for item in published:
    a,n,c,m=item["cells"]
    check(round(a*(m-c)/((n-a)*c),2),item["ratio"])
comparison=rows(review,"tbl2")
check([counts(comparison[i]) for i in [2,0,1,3,4,5,6]],[x for _,x in who])
review_inputs=[dict(name=comparison[i][0],cells=counts(comparison[i])) for i in [2,0,1,3,4,5,6]]
check([row["name"] for row in review_inputs],["RECOVERY – IMV","DEXA-COVID-19","CoDEX","CAPE COVID","COVID STEROID","REMAP-CAP","STEROIDS-SARI"])
check(counts(comparison[7]),[222,678,425,1025])
check(counts(comparison[9]),[127,354,142,342])
methods=next(x for x in lee.findall(".//p") if "For corticosteroids, results were extracted" in "".join(x.itertext()))
check("bib0030" in [x.get("rid") for x in methods.findall(".//xref")],True)
check(refs(lee)["bib0030"],sources["trial"]["doi"])
groups=[]
entries=rows(lee,"tbl0010")
for i,(first,last) in enumerate([(0,9),(9,16),(16,19)]):
    block=entries[first:last]
    values=[dict(name=re.sub(r"(?<=COVID)a$|(?<=CAP)b$","",x[0]),cells=list(map(int,x[1:]))) for x in block[1:]]
    check(values[0],dict(name="RECOVERY",cells=trial[i]))
    check(totals([v["cells"] for v in values]),list(map(int,block[0][1:])))
    groups.append(dict(name=block[0][0],inputs=values))
payload=dict(sources=sources,review=published,reviewInputs=review_inputs,trial=trial,who=[dict(name=k,cells=v) for k,v in who],lee=groups)
path=Path("src/lib/domain/reuse.json")
text=json.dumps(payload,ensure_ascii=False,indent=2)+"\n"
if sys.argv[1:]==["--write"]:
    path.write_text(text)
else:
    check(text,path.read_text())
print("Three trial strata, seven trial rows, three Lee totals and two review tables checked")
