import concurrent.futures
import gzip
import hashlib
import html
import io
import os
from pathlib import Path
import re
import shutil
import sqlite3
import struct
import subprocess
import sys
import time

BASE = "https://ftp.ncbi.nlm.nih.gov/pubmed/baseline/"
PAIR = struct.Struct("<IH")
REF = re.compile(rb"<Reference(?:\s[^>]*)?>(.*?)</Reference>", re.S)
PID = re.compile(rb'<ArticleId IdType="pubmed">([1-9][0-9]*)</ArticleId>')

def field(pattern, body):
    match = re.search(pattern, body, re.S)
    if not match:
        return ""
    return " ".join(html.unescape(re.sub(rb"<[^>]*>", b"", match[1]).decode()).split())

def record(article):
    citation, marker, data = article.partition(b"<PubmedData>")
    if not marker or b"<ReferenceList" not in data:
        return
    if b">Journal Article</PublicationType>" not in citation:
        return
    key, _, refs = data.partition(b"<ReferenceList")
    pmid = int(field(rb'<PMID[^>]*>([0-9]+)</PMID>', citation))
    if PID.findall(key) != [str(pmid).encode()]:
        return
    title = field(rb"<ArticleTitle>(.*?)</ArticleTitle>", citation)
    if not title:
        return
    packed = bytearray()
    for pos, ref in enumerate(REF.finditer(refs), 1):
        ids = set(PID.findall(ref[1]))
        if len(ids) == 1:
            target = int(ids.pop())
            if target != pmid:
                packed.extend(PAIR.pack(target, pos))
    if not packed:
        return
    doi = field(rb'<ArticleId IdType="doi">([^<]+)</ArticleId>', key).lower()
    year = field(rb"<PubDate>\s*<(?:Year|MedlineDate)>([0-9]{4})", citation)
    journal = field(rb"<ISOAbbreviation>([^<]+)", citation)
    return pmid, title, doi or None, journal, year, bytes(packed)

def download(url):
    return subprocess.check_output(["curl","-fsSL","--retry","3","--max-time","120",url])

def parse(n):
    name = f"pubmed26n{n:04}.xml.gz"
    stamp = download(BASE + name + ".md5").decode().split()[-1]
    raw = download(BASE + name)
    if hashlib.md5(raw).hexdigest() != stamp:
        raise ValueError(name)
    records = []
    carry = b""
    with gzip.GzipFile(fileobj=io.BytesIO(raw)) as stream:
        while chunk := stream.read(1024**2):
            *parts, carry = (carry + chunk).split(b"</PubmedArticle>")
            for part in parts:
                item = record(part.rsplit(b"<PubmedArticle>",1)[-1])
                if item:
                    records.append(item)
    if b"<PubmedArticle>" in carry or b"</PubmedArticleSet>" not in carry:
        raise ValueError("truncated file")
    return (n,name,stamp,hashlib.sha256(raw).hexdigest(),len(raw)), records

def run(goal, workers):
    start = time.monotonic()
    db = sqlite3.connect("snapshot.next")
    db.executescript("""
    PRAGMA journal_mode=DELETE;
    PRAGMA synchronous=NORMAL;
    PRAGMA cache_size=-160000;
    CREATE TABLE IF NOT EXISTS papers(pmid INTEGER PRIMARY KEY,title TEXT,doi TEXT,journal TEXT,year TEXT,refs BLOB,part INTEGER);
    CREATE TABLE IF NOT EXISTS parts(part INTEGER PRIMARY KEY,file TEXT,md5 TEXT,sha256 TEXT,bytes INTEGER);
    """)
    total, edges = db.execute("SELECT COUNT(*),coalesce(sum(length(refs)/6),0) FROM papers").fetchone()
    numbers = iter(n for n in range(1280,950,-1) if not db.execute("SELECT 1 FROM parts WHERE part=?",(n,)).fetchone())
    with concurrent.futures.ProcessPoolExecutor(workers) as pool:
        jobs = [pool.submit(parse,next(numbers)) for _ in range(workers)] if total<goal else []
        while jobs:
            part, rows = jobs.pop(0).result()
            if shutil.disk_usage(".").free < 1024**3:
                raise RuntimeError("low space")
            with db:
                db.execute("INSERT INTO parts VALUES(?,?,?,?,?)",part)
                db.executemany("INSERT INTO papers VALUES(?,?,?,?,?,?,?)", (r+(part[0],) for r in rows))
            total += len(rows)
            edges += sum(len(r[-1])//6 for r in rows)
            print("PART",part[0],len(rows),total,edges,round(time.monotonic()-start,1),flush=True)
            if total < goal and total+len(jobs)*12000 < goal:
                jobs.append(pool.submit(parse,next(numbers)))
    db.close()
    if total < goal:
        return run(goal, workers)
    print("READY",os.getcwd(),flush=True)

if __name__=="__main__":
    run(int(sys.argv[1]),int(sys.argv[2]))
