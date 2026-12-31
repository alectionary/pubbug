from pathlib import Path
import re
import sqlite3
import time

root = Path("/srv/pubbug-literature")
target = root / "mirror-ids.txt"
if not target.exists() or time.time()-target.stat().st_mtime > 86400:
    db = sqlite3.connect((root/"literature.db").as_uri()+"?mode=ro", uri=True, timeout=30)
    try:
        db.execute("PRAGMA busy_timeout=30000")
        links = db.execute("SELECT xml FROM links WHERE state='checked' AND xml IS NOT NULL GROUP BY xml ORDER BY count(*) DESC, xml").fetchall()
    finally:
        db.close()
    tmp = target.with_suffix(".next")
    with tmp.open("w") as stream:
        for url, in links:
            match = re.fullmatch(r"https://pmc-oa-opendata\.s3\.amazonaws\.com/(PMC\d+\.\d+)/\1\.xml", url)
            if match:
                print(match[1], file=stream)
    tmp.replace(target)
