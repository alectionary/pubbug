import hashlib
from pathlib import Path
import shutil
import sqlite3
import struct
import sys
import time

PAIR = struct.Struct("<IH")
ENTRY = struct.Struct("<HIH")
HEADER = struct.Struct("<256H")

def pack(db, goal):
    total, positions, missing = db.execute("SELECT COUNT(*),sum(length(refs)/6),sum(length(refs)=0 OR length(refs)%6<>0) FROM papers").fetchone()
    if total < goal or missing:
        raise ValueError("insufficient coverage or invalid reference width")
    db.executescript("""
    PRAGMA cache_size=-128000;
    PRAGMA synchronous=OFF;
    PRAGMA journal_mode=OFF;
    DROP TABLE IF EXISTS incoming;
    DROP TABLE IF EXISTS coverage;
    CREATE TABLE incoming(bucket INTEGER PRIMARY KEY,records BLOB);
    CREATE TABLE coverage(papers INTEGER,positions INTEGER,targets INTEGER,files INTEGER,bytes INTEGER,built INTEGER);
    CREATE INDEX IF NOT EXISTS by_doi ON papers(doi) WHERE doi IS NOT NULL;
    """)
    bins = {}
    for pmid, refs in db.execute("SELECT pmid,refs FROM papers ORDER BY pmid"):
        for target, ordinal in PAIR.iter_unpack(refs):
            group = target >> 16
            if group not in bins:
                bins[group] = bytearray()
            bins[group].extend(ENTRY.pack(target & 65535, pmid, ordinal))
    print("Partitioned",len(bins),flush=True)
    count = distinct = 0
    with db:
        for group in sorted(bins):
            slots = {}
            for low, source, ordinal in ENTRY.iter_unpack(bins.pop(group)):
                if low not in slots:
                    slots[low] = bytearray()
                slots[low].extend(PAIR.pack(source, ordinal))
            distinct += len(slots)
            for block in sorted({i>>8 for i in slots}):
                rows = [slots.get(block*256+i,b"") for i in range(256)]
                sizes = [len(r)//6 for r in rows]
                count += sum(sizes)
                blob = HEADER.pack(*sizes) + b"".join(rows)
                db.execute("INSERT INTO incoming VALUES(?,?)",(group*256+block,blob))
    if count != positions:
        raise ValueError("unbalanced indexes")
    files, size = db.execute("SELECT count(*),sum(bytes) FROM parts").fetchone()
    if db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
        raise ValueError("invalid index")
    result = (total,count,distinct,files,size,int(time.time()))
    db.execute("INSERT INTO coverage VALUES(?,?,?,?,?,?)",result)
    db.commit()
    print("COVERAGE",result,flush=True)

if __name__=="__main__":
    path = Path("snapshot.next")
    if shutil.disk_usage(".").free < 1024**3:
        raise RuntimeError("low space")
    db=sqlite3.connect(path)
    pack(db,int(sys.argv[1]))
    db.close()
    with path.open("rb") as f:
        print("SNAPSHOT",path.stat().st_size,hashlib.file_digest(f,"sha256").hexdigest())
