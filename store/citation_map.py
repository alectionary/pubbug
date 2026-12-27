import concurrent.futures
import hashlib
import json
import re
import shutil
import sqlite3
import time
import xml.etree.ElementTree as ET
from pathlib import Path
from literature import identifiers, request, PMC, DAY

def text(node):
    return " ".join("".join(node.itertext()).split()) if node is not None else ""

def parse(xml):
    if b"<!ENTITY" in xml:
        raise ValueError("unexpected entity")
    return ET.fromstring(xml)

def ids(container, tag):
    return {p.get(tag+"-type"):text(p).lower().removeprefix("https://doi.org/") for p in container.iter(tag) if text(p)}

def header(root):
    meta=root.find("./front/article-meta")
    if meta is None:
        raise ValueError("missing article metadata")
    return ids(meta,"article-id")

def match(ref,target):
    values=ids(ref,"pub-id")
    common=[key for key in ("doi","pmid","pmcid") if values.get(key) and target.get(key)]
    return bool(common) and all(values[k]==target[k] for k in common)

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
    return dict(refs=refs,accessions=accessions[:150],count=len(root.findall(".//ref-list/ref")))

def tables(root,target):
    keys={r.get("id") for r in root.findall(".//ref-list/ref") if r.get("id") and match(r,target)}
    rows=[]
    if not keys:
        return rows
    for table in root.findall(".//table-wrap"):
        for n,row in enumerate(table.iter("tr"),1):
            links=row.findall(".//xref[@ref-type='bibr']")
            cited={key for x in links for key in x.get("rid","").split()}
            if not (keys & cited):
                continue
            grouped=bool(cited-keys or len(cited)>1 or any(re.search(r"[-–,]",text(x)) for x in links))
            numbers=re.findall(r"(?<![\w.])\d{1,5}(?:\.\d+%?|%)(?![\w.])"," ".join(row.itertext()).replace("\u2009"," "))[:16]
            rows.append(dict(anchor=table.get("id","")[:180],label=text(table.find("label"))[:50],row=n,grouped=grouped,numbers=numbers))
            if len(rows)>=40:
                return rows
    return rows

def database(path):
    db=sqlite3.connect(path,uri=True)
    db.executescript("""
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS sources(doi TEXT,version TEXT,digest TEXT,checked INTEGER,payload TEXT,PRIMARY KEY(doi,version));
    CREATE TABLE IF NOT EXISTS hits(doi TEXT,wid TEXT,xml TEXT,citing TEXT,checked INTEGER,payload TEXT,PRIMARY KEY(doi,wid));
    CREATE TABLE IF NOT EXISTS attempts(doi TEXT,wid TEXT,due INTEGER,PRIMARY KEY(doi,wid));
    CREATE TABLE IF NOT EXISTS mentions(doi TEXT,code TEXT,PRIMARY KEY(code,doi));
    CREATE INDEX IF NOT EXISTS siblings ON mentions(doi);
    """)
    return db

def load(job):
    doi,wid,pmc,work,xml=job
    try:
        if not re.fullmatch(r"PMC\d+",pmc):
            raise ValueError("bad PMCID")
        if wid:
            if not re.fullmatch(re.escape(PMC+pmc)+r"\.(\d+)/"+pmc+r"\.\1\.xml",xml):
                raise ValueError("bad version")
            root=parse(request(xml,True))
            return header(root).get("doi",""),tables(root,identifiers(json.loads(work)))
        listing=parse(request(PMC+"?list-type=2&delimiter=/&prefix="+pmc+".",True))
        versions=sorted([int(m[1]) for x in listing.findall(".//{*}CommonPrefixes/{*}Prefix")
            if (m:=re.fullmatch(pmc+r"\.(\d+)/",x.text or ""))])
        results=[]
        for number in versions[-5:]:
            version=pmc+"."+str(number)
            raw=request(PMC+version+"/"+version+".xml",True)
            results.append((version,hashlib.sha256(raw).hexdigest(),bibliography(parse(raw),doi)))
        return results or None
    except Exception as error:
        print(doi,wid,type(error).__name__,flush=True)
        return None

def run():
    db=database("map.db")
    db.execute("ATTACH 'file:/srv/pubbug-literature/literature.db?mode=ro' AS lit")
    deadline=time.monotonic()+500
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        while time.monotonic()<deadline and shutil.disk_usage(".").free>6*1024**3 and Path("map.db").stat().st_size<1200*1024**2:
            now=int(time.time())
            jobs=[]
            for doi,work in db.execute("""SELECT p.doi,p.work FROM lit.papers p LEFT JOIN attempts a ON a.doi=p.doi AND a.wid=''
                WHERE p.work IS NOT NULL AND coalesce(a.due,0)<=? ORDER BY p.doi='10.1371/journal.pone.0201264' DESC,p.doi""",(now,)):
                pmc=identifiers(json.loads(work))["pmcid"].upper()
                if pmc:
                    jobs.append((doi,"",pmc,work,""))
                    if len(jobs)==12:
                        break
            jobs.extend(db.execute("""SELECT l.doi,l.wid,l.pmc,p.work,l.xml FROM lit.links l JOIN lit.papers p ON l.doi=p.doi
                LEFT JOIN attempts a ON a.doi=l.doi AND a.wid=l.wid
                WHERE l.state='checked' AND l.xml IS NOT NULL AND coalesce(a.due,0)<=?
                ORDER BY l.pmc IN ('PMC13389111','PMC8046881','PMC10708914') DESC,
                l.title LIKE '%review%' OR l.title LIKE '%meta-analysis%' DESC, l.year DESC, l.wid LIMIT ?""",(now,12 if jobs else 60)).fetchall())
            if not jobs:
                break
            for (doi,wid,_,_,xml),result in zip(jobs,pool.map(load,jobs)):
                with db:
                    db.execute("INSERT OR REPLACE INTO attempts VALUES(?,?,?)",(doi,wid,now+(30*DAY if wid else 7*DAY) if result else now+DAY))
                    if not result:
                        continue
                    if wid:
                        citing,rows=result
                        db.execute("INSERT OR REPLACE INTO hits VALUES(?,?,?,?,?,?)",(doi,wid,xml,citing,now,json.dumps(rows)))
                    else:
                        for version,digest,payload in result:
                            db.execute("INSERT OR REPLACE INTO sources VALUES(?,?,?,?,?)",(doi,version,digest,now,json.dumps(payload)))
                        db.execute("DELETE FROM mentions WHERE doi=?",(doi,))
                        db.executemany("INSERT INTO mentions VALUES(?,?)",[(doi,code) for code in result[-1][2]["accessions"]])
            time.sleep(1)

if __name__=="__main__":
    run()
