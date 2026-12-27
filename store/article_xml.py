import hashlib
import re
import xml.etree.ElementTree as ET

def text(node):
    return " ".join("".join(node.itertext()).split()) if node is not None else ""

def parse(xml):
    if b"<!ENTITY" in xml:
        raise ValueError("unexpected entity")
    return ET.fromstring(xml)

def ids(container, tag):
    return {p.get("pub-id-type"):text(p).lower().removeprefix("https://doi.org/") for p in container.iter(tag) if text(p)}

def header(root):
    meta=root.find("./front/article-meta")
    if meta is None:
        raise ValueError("missing article metadata")
    return ids(meta,"article-id")

def match(ref,target):
    values=ids(ref,"pub-id")
    common=[key for key in ("doi","pmid","pmcid") if values.get(key) and target.get(key)]
    return bool(common) and all(values[k]==target[k] for k in common)

def values(row):
    raw=" ".join(row.itertext()).replace("\u2009"," ").replace("−","-")
    return list(dict.fromkeys(re.findall(r"(?<![\w.+-])[+-]?\d{1,5}(?:\.\d+%?|%)(?![\w.])",raw)))[:24]

def source_rows(root):
    output=[]
    for t in root.findall(".//table-wrap"):
        for i,row in enumerate(t.iter("tr"),1):
            numbers=values(row)
            if len(numbers)>=2 and t.get("id") and row.find("td") is not None:
                output.append(dict(anchor=t.get("id")[:180],label=text(t.find("label"))[:50],row=i,numbers=numbers))
                if len(output)>=500:
                    return output
    return output

def bibliography(root,doi):
    if header(root).get("doi")!=doi:
        raise ValueError("different source")
    refs=[]
    uses={}
    for section in root.findall("./body//sec"):
        for p in section.findall("./p"):
            for x in p.findall(".//xref[@ref-type='bibr']"):
                for key in x.get("rid","").split():
                    uses.setdefault(key,set()).add(text(section.find("title"))[:80])
    for n,ref in enumerate(root.findall(".//ref-list/ref")[:2000],1):
        keys=ids(ref,"pub-id")
        key=ref.get("id","")
        refs.append(dict(number=text(ref.find("label"))[:20] or str(n),anchor=key[:180],
            title=(text(ref.find(".//article-title")) or text(ref.find(".//source")))[:450],
            year=text(ref.find(".//year"))[:8],author=text(ref.find(".//surname"))[:100],
            doi=keys.get("doi","")[:255],pmid=keys.get("pmid","")[:20],sections=sorted(uses.get(key,set())-{""})[:6]))
    accessions=sorted(set(re.findall(r"\b(?:GSE\d{3,9}|PRJ[DEN][AB]\d{3,10}|NCT\d{8}|ISRCTN\d{8}|E-MTAB-\d+)\b"," ".join(part for body in root.findall("./body") for part in body.itertext()))))
    return dict(refs=refs,rows=source_rows(root),accessions=accessions[:150],count=len(root.findall(".//ref-list/ref")))

def tables(root,target):
    keys={r.get("id") for r in root.findall(".//ref-list/ref") if r.get("id") and match(r,target)}
    hints={(text(r.find("label")).rstrip("."),text(r.find(".//surname")).casefold()) for r in root.findall(".//ref-list/ref") if r.get("id") in keys}
    rows=[]
    if not keys:
        return rows
    for table in root.findall(".//table-wrap"):
        for n,row in enumerate(table.iter("tr"),1):
            links=row.findall(".//xref[@ref-type='bibr']")
            cited={key for x in links for key in x.get("rid","").split()}
            inferred=False
            if not (keys & cited):
                cell=row.find("td")
                markers=cell.findall(".//sup") if cell is not None else []
                if cited or len(markers)!=1 or not text(markers[0]).isdigit():
                    continue
                author=(cell.text or "").strip().casefold()
                inferred=any(text(markers[0])==label and surname and author.rstrip(".")==surname+" et al" for label,surname in hints)
                if not inferred:
                    continue
            grouped=bool(cited-keys or len(cited)>1 or any(re.search(r"[-–,]",text(x)) or re.search(r"^\s*[-–]\s*\d",x.tail or "") for x in links))
            numbers=values(row)
            rows.append(dict(anchor=table.get("id","")[:180],label=text(table.find("label"))[:50],row=n,inferred=inferred,grouped=grouped,numbers=numbers))
            if len(rows)>=40:
                return rows
    return rows


def extract(raw,version,targets):
    root=parse(raw)
    identity=header(root)
    if identity.get("pmcid-ver")!=version.lower():
        raise ValueError("wrong citing version")
    references=[]
    for i,ref in enumerate(root.findall("./back/ref-list/ref")[:2000],1):
        pmids={text(p) for p in ref.iter("pub-id") if p.get("pub-id-type")=="pmid"}
        if len(pmids)==1:
            pmid=pmids.pop()
            if re.fullmatch(r"[1-9]\d{0,8}",pmid):
                references.append((i,int(pmid)))
    return root,(hashlib.sha256(raw).hexdigest(),identity.get("doi",""),references,[tables(root,t) for t in targets])
