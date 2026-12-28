import csv
import gzip
import io
import os
from pathlib import Path
import shutil
import sqlite3
import time
import urllib.request

URL = "https://ftp.ncbi.nlm.nih.gov/pub/pmc/PMC-ids.csv.gz"

def check_space():
    if shutil.disk_usage(".").free < 7 * 1024**3:
        raise RuntimeError("low disk space")

def build(stream, stamp, target="catalog.db", minimum=10000000):
    check_space()
    tmp = Path(target + ".next")
    tmp.unlink(missing_ok=True)
    db = sqlite3.connect(tmp)
    try:
        db.executescript("""
        PRAGMA journal_mode=OFF;
        PRAGMA synchronous=OFF;
        PRAGMA cache_size=-48000;
        PRAGMA temp_store=FILE;
        PRAGMA max_page_count=500000;
        CREATE TABLE papers(pmc INTEGER PRIMARY KEY,pmid INTEGER,doi TEXT,year INTEGER,journal TEXT);
        CREATE TABLE ambiguous(pmc INTEGER PRIMARY KEY);
        CREATE TRIGGER conflict BEFORE INSERT ON papers WHEN EXISTS(
            SELECT 1 FROM papers WHERE pmc=new.pmc AND (doi IS NOT new.doi OR pmid IS NOT new.pmid))
        BEGIN INSERT OR IGNORE INTO ambiguous VALUES(new.pmc); END;
        CREATE TABLE catalog(rows INTEGER,withDoi INTEGER,source TEXT,modified TEXT,built INTEGER);
        """)
        reader = csv.reader(stream)
        header = next(reader)
        if header[7:10] != ["DOI","PMCID","PMID"] or header[:4] != ["Journal Title","ISSN","eISSN","Year"]:
            raise ValueError("unexpected fields")
        batch = []
        for i,row in enumerate(reader,1):
            if not row[8].startswith("PMC") or not row[8][3:].isdigit():
                raise ValueError("invalid PMCID")
            batch.append((int(row[8][3:]),int(row[9]) if row[9].isdigit() else None,row[7].strip().lower() or None,int(row[3]) if row[3].isdigit() else None,row[0][:200]))
            if len(batch)==10000:
                db.executemany("INSERT OR IGNORE INTO papers VALUES(?,?,?,?,?)",batch)
                batch.clear()
                check_space()
                if i%1000000==0:
                    print(i,tmp.stat().st_size,flush=True)
        db.executemany("INSERT OR IGNORE INTO papers VALUES(?,?,?,?,?)",batch)
        db.execute("DELETE FROM papers WHERE pmc IN (SELECT pmc FROM ambiguous)")
        db.execute("DROP TRIGGER conflict")
        total,linked=db.execute("SELECT COUNT(*),COUNT(doi) FROM papers").fetchone()
        if total<minimum or linked<total*.5:
            raise ValueError("incomplete catalog")
        db.execute("INSERT INTO catalog VALUES(?,?,?,?,?)",(total,linked,URL,stamp,int(time.time())))
        for key in ("doi","pmid"):
            check_space()
            db.execute(f"CREATE INDEX by_{key} ON papers({key}) WHERE {key} IS NOT NULL")
        db.commit()
        if db.execute("PRAGMA quick_check").fetchone()!=("ok",):
            raise ValueError("invalid index")
        db.close()
        check_space()
        with tmp.open("rb") as f:
            os.fsync(f.fileno())
        tmp.replace(target)
        print(total,linked,Path(target).stat().st_size,flush=True)
    finally:
        db.close()
        tmp.unlink(missing_ok=True)

if __name__=="__main__":
    with urllib.request.urlopen(URL,timeout=90) as response:
        with gzip.GzipFile(fileobj=response) as gz:
            build(io.TextIOWrapper(gz, encoding="utf-8-sig"),response.headers["Last-Modified"])
