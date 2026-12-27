import fcntl
import gzip
import hashlib
import os
from pathlib import Path
import re
import shutil
import sqlite3
import sys
import tempfile

def install(stream, digest, size, target, floor=6*1024**3, goal=1000000):
    if not re.fullmatch("[0-9a-f]{64}", digest) or size<1:
        raise ValueError("invalid manifest")
    folder=target.parent
    folder.mkdir(exist_ok=True)
    with (folder/".install.lock").open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if shutil.disk_usage(folder).free < size+floor:
            raise OSError("insufficient free disk to stage snapshot")
        with tempfile.NamedTemporaryFile(dir=folder,delete=False) as out:
            staged=Path(out.name)
            try:
                checksum=hashlib.sha256()
                with gzip.GzipFile(fileobj=stream) as raw:
                    while block:=raw.read(1024**2):
                        if out.tell()+len(block)>size or shutil.disk_usage(folder).free<floor+len(block):
                            raise OSError("size or free space limit reached")
                        checksum.update(block)
                        out.write(block)
                if out.tell()!=size or checksum.hexdigest()!=digest:
                    raise ValueError("snapshot checksum mismatch")
                out.flush()
                os.fsync(out.fileno())
                db=sqlite3.connect(staged.as_uri()+"?mode=ro&immutable=1",uri=True)
                try:
                    db.execute("PRAGMA trusted_schema=OFF")
                    if db.execute("PRAGMA quick_check").fetchall()!=[("ok",)]:
                        raise ValueError("invalid database")
                    papers,positions=db.execute("SELECT papers,positions FROM coverage").fetchone()
                    forward=db.execute("SELECT count(*),sum(length(refs)/6) FROM papers WHERE length(refs)>0 AND length(refs)%6=0").fetchone()
                    reverse=db.execute("SELECT sum((length(records)-512)/6) FROM incoming WHERE length(records)>=512 AND (length(records)-512)%6=0").fetchone()[0]
                    if papers<goal or forward!=(papers,positions) or reverse!=positions:
                        raise ValueError("incomplete graph")
                finally:
                    db.close()
                staged.chmod(0o444)
                staged.replace(target)
                fd=os.open(folder,os.O_RDONLY)
                try:
                    os.fsync(fd)
                finally:
                    os.close(fd)
                print("Published",digest,papers,positions,size)
            finally:
                staged.unlink(missing_ok=True)

if __name__=="__main__":
    install(sys.stdin.buffer,sys.argv[1],int(sys.argv[2]),Path("/srv/pubbug-map/baseline/pubmed.db"))
