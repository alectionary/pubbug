import concurrent.futures
import hashlib
import json
import re
import shutil
import sqlite3
import time
from pathlib import Path
from literature import identifiers, request, PMC, DAY

from article_xml import parse,header,bibliography,tables,extract

def database(path):
    db=sqlite3.connect(path,uri=True,timeout=60)
    db.execute("PRAGMA busy_timeout=60000")
    db.executescript("""
    PRAGMA journal_mode=DELETE;
    PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS sources(doi TEXT,version TEXT,digest TEXT,checked INTEGER,payload TEXT,PRIMARY KEY(doi,version));
    CREATE TABLE IF NOT EXISTS hits(doi TEXT,wid TEXT,xml TEXT,citing TEXT,checked INTEGER,payload TEXT,PRIMARY KEY(doi,wid));
    CREATE TABLE IF NOT EXISTS attempts(doi TEXT,wid TEXT,due INTEGER,PRIMARY KEY(doi,wid));
    CREATE TABLE IF NOT EXISTS mentions(doi TEXT,code TEXT,PRIMARY KEY(code,doi));
    CREATE TABLE IF NOT EXISTS documents(id INTEGER PRIMARY KEY,pmc INTEGER,version INTEGER,digest TEXT,citing TEXT,UNIQUE(pmc,version));
    CREATE TABLE IF NOT EXISTS edges(doc INTEGER,ordinal INTEGER,pmid INTEGER,PRIMARY KEY(doc,ordinal)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS reverse_edges ON edges(pmid);
    CREATE TABLE IF NOT EXISTS progress(name TEXT PRIMARY KEY,n INTEGER);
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
            identity=header(root)
            if identity.get("pmcid-ver")!=xml.split("/")[-2].lower():
                raise ValueError("wrong citing version")
            return identity.get("doi",""),tables(root,identifiers(json.loads(work)))
        listing=parse(request(PMC+"?list-type=2&delimiter=/&prefix="+pmc+".",True))
        versions=sorted([int(m[1]) for x in listing.findall(".//{*}CommonPrefixes/{*}Prefix")
            if (m:=re.fullmatch(pmc+r"\.(\d+)/",x.text or ""))])
        results=[]
        for number in versions[-5:]:
            version=pmc+"."+str(number)
            raw=request(PMC+version+"/"+version+".xml",True)
            root=parse(raw)
            if header(root).get("pmcid-ver")!=version.lower():
                raise ValueError("wrong source version")
            results.append((version,hashlib.sha256(raw).hexdigest(),bibliography(root,doi)))
        return results or None
    except Exception as error:
        print(doi,wid,type(error).__name__,flush=True)
        return None

def process(job):
    xml,targets,ready=job
    try:
        version=xml.split("/")[-2]
        if not re.fullmatch(r"PMC[1-9]\d{1,9}\.[1-9]\d{0,4}",version) or xml!=PMC+version+"/"+version+".xml":
            raise ValueError("invalid version")
        if ready:
            return ready
        return extract(request(xml,True),version,[identifiers(json.loads(t[2])) for t in targets])[1]
    except Exception as error:
        print(type(error).__name__,flush=True)
        return None

def save(db,job,result,now):
    xml,targets,ready=job
    if not result:
        db.executemany("INSERT OR REPLACE INTO attempts VALUES(?,?,?)",[(d,w,now+DAY) for d,w,_ in targets])
        return
    digest,citing,refs,rows=result
    pmc,version=map(int,xml.split("/")[-2][3:].split("."))
    doc=db.execute("SELECT id,digest FROM documents WHERE pmc=? AND version=?",(pmc,version)).fetchone()
    if not doc or doc[1]!=digest:
        old=0
        if doc:
            old=db.execute("DELETE FROM edges WHERE doc=?",(doc[0],)).rowcount
            db.execute("UPDATE documents SET digest=?,citing=? WHERE id=?",(digest,citing,doc[0]))
            key=doc[0]
        else:
            key=db.execute("INSERT INTO documents(pmc,version,digest,citing) VALUES(?,?,?,?)",(pmc,version,digest,citing)).lastrowid
        db.executemany("INSERT INTO edges VALUES(?,?,?)",[(key,i,m) for i,m in refs])
        db.executemany("INSERT INTO progress VALUES(?,?) ON CONFLICT(name) DO UPDATE SET n=n+excluded.n",
            [("edges",len(refs)-old),("versions",int(not doc)),("shared" if ready else "backfilled",1)])
    for (doi,wid,_),payload in zip(targets,rows,strict=True):
        db.execute("INSERT OR REPLACE INTO hits VALUES(?,?,?,?,?,?)",(doi,wid,xml,citing,now,json.dumps(payload)))
        db.execute("DELETE FROM attempts WHERE doi=? AND wid=?",(doi,wid))

def queue(db,now):
    db.execute("UPDATE attempts SET due=0 WHERE wid<>'' AND due>?",(now+DAY,))
    shared=db.execute("SELECT 1 FROM lit.sqlite_master WHERE name='extracted'").fetchone()
    db.execute("CREATE TEMP TABLE pending(xml TEXT PRIMARY KEY,priority INTEGER)")
    db.execute("""INSERT INTO pending SELECT l.xml,max(CASE WHEN l.pmc IN ('PMC13389111','PMC8046881','PMC10708914') THEN 3
        WHEN l.title LIKE '%meta-analysis%' THEN 2 WHEN l.title LIKE '%review%' THEN 1 ELSE 0 END)
        FROM lit.links l LEFT JOIN attempts a USING(doi,wid) LEFT JOIN hits h USING(doi,wid)
        WHERE l.state='checked' AND l.xml IS NOT NULL AND (h.xml IS NOT l.xml OR h.checked<l.checked OR a.due IS NOT NULL)
        AND coalesce(a.due,0)<=? GROUP BY l.xml""",(now,))
    db.execute("CREATE INDEX priority ON pending(priority DESC,xml)")
    db.commit()
    return shared

def batch(db,shared):
    for (xml,) in db.execute("SELECT xml FROM pending ORDER BY priority DESC,xml LIMIT 45").fetchall():
        db.execute("DELETE FROM pending WHERE xml=?",(xml,))
        targets=db.execute("""SELECT l.doi,l.wid,p.work FROM lit.links l JOIN lit.papers p USING(doi)
              WHERE l.xml=? AND l.state='checked' AND p.work IS NOT NULL""",(xml,)).fetchall()
        if not targets:
            continue
        ready=None
        if shared:
            found=[db.execute("SELECT digest,citing,refs,rows FROM lit.extracted WHERE doi=? AND wid=? AND xml=?",(d,w,xml)).fetchone() for d,w,_ in targets]
            first=found[0]
            if first and all(f and f[0]==first[0] for f in found):
                ready=(first[0],first[1],json.loads(first[2]),[json.loads(f[3]) for f in found])
        yield xml,targets,ready

def run():
    db=database("map.db")
    try:
        db.execute("ATTACH 'file:/srv/pubbug-literature/literature.db?mode=ro' AS lit")
        for _ in range(30):
            if db.execute("SELECT 1 FROM lit.sqlite_master WHERE name='by_xml'").fetchone():
                break
            time.sleep(2)
        else:
            raise RuntimeError("install the literature worker first")
        shared=queue(db,int(time.time()))
        deadline=time.monotonic()+500
        with concurrent.futures.ThreadPoolExecutor(3) as pool:
            while time.monotonic()<deadline and shutil.disk_usage(".").free>6*1024**3 and Path("map.db").stat().st_size<1200*1024**2:
                now=int(time.time())
                jobs=[]
                cur=db.execute("""SELECT p.doi,p.work FROM lit.papers p LEFT JOIN attempts a ON a.doi=p.doi AND a.wid=''
                    WHERE p.work IS NOT NULL AND coalesce(a.due,0)<=? ORDER BY p.doi='10.1371/journal.pone.0201264' DESC,p.doi""",(now,))
                try:
                    for doi,work in cur:
                        pmc=identifiers(json.loads(work))["pmcid"].upper()
                        if pmc:
                            jobs.append((doi,"",pmc,work,""))
                            if len(jobs)==12:
                                break
                finally:
                    cur.close()
                with db:
                    pending=list(batch(db,shared))
                if not jobs and not pending:
                    break
                for (doi,_,_,_,_),result in zip(jobs,pool.map(load,jobs)):
                    with db:
                        db.execute("INSERT OR REPLACE INTO attempts VALUES(?,?,?)",(doi,"",now+(7*DAY if result else DAY)))
                        if not result:
                            continue
                        for version,digest,payload in result:
                            db.execute("INSERT OR REPLACE INTO sources VALUES(?,?,?,?,?)",(doi,version,digest,now,json.dumps(payload)))
                        db.execute("DELETE FROM mentions WHERE doi=?",(doi,))
                        db.executemany("INSERT INTO mentions VALUES(?,?)",[(doi,code) for code in result[-1][2]["accessions"]])
                results=list(pool.map(process,pending))
                with db:
                    for job,result in zip(pending,results):
                        save(db,job,result,now)
                time.sleep(1)
    finally:
        db.close()

if __name__=="__main__":
    run()
