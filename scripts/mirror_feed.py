import json
from pathlib import Path
import re
import sqlite3
import time
import urllib.parse
import urllib.request

from mirror_rights import PUBLISHERS

EPMC_URL = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"
EPMC_PAGES = 10
EPMC_PAGE_SIZE = 1000
MAX_DB_BYTES = 1_800_000_000
MIN_QUEUED = 10_000
RIGHTS_DB = Path("/srv/pubbug-rights/library.sqlite")
PMCID = re.compile(r"PMC[1-9]\d{3,9}")


def needs_epmc_supply(rights_db_path=RIGHTS_DB, max_db_bytes=MAX_DB_BYTES, min_queued=MIN_QUEUED):
    try:
        if not rights_db_path.exists():
            return True
        if rights_db_path.stat().st_size >= max_db_bytes:
            return False
    except OSError:
        return True
    try:
        db = sqlite3.connect(rights_db_path.as_uri() + "?mode=ro", uri=True, timeout=5)
        try:
            db.execute("PRAGMA busy_timeout=5000")
            queued = db.execute("SELECT count(*) FROM decisions WHERE reason='queued'").fetchone()[0]
            return queued < min_queued
        finally:
            db.close()
    except (OSError, sqlite3.Error):
        return True


def discover_epmc(cursor_path, pages=EPMC_PAGES):
    prefixes = " OR ".join(f"DOI:{prefix}*" for prefix in sorted(PUBLISHERS))
    query = f'OPEN_ACCESS:y AND LICENSE:"cc by" AND SRC:MED AND ({prefixes})'
    cursor = cursor_path.read_text().strip() if cursor_path.exists() else "*"
    cursor = cursor or "*"
    discovered = []
    for _ in range(pages):
        params = urllib.parse.urlencode(
            dict(query=query, format="json", resultType="lite", pageSize=EPMC_PAGE_SIZE, sort="CITED desc", cursorMark=cursor)
        )
        request = urllib.request.Request(
            f"{EPMC_URL}?{params}",
            headers={"User-Agent": "PubBug/1.0 (https://pubbug.org/library; mailto:hello@pubbug.org)"},
        )
        with urllib.request.urlopen(request, timeout=20) as response:
            payload = json.loads(response.read(8_000_000))
        rows = payload.get("resultList", {}).get("result") or []
        for row in rows:
            pmcid = row.get("pmcid") or ""
            if PMCID.fullmatch(pmcid):
                discovered.append(pmcid + ".1")
        next_cursor = payload.get("nextCursorMark")
        if not next_cursor or next_cursor == cursor or len(rows) < EPMC_PAGE_SIZE:
            cursor = "*"
            break
        cursor = next_cursor
    tmp = cursor_path.with_suffix(".next")
    tmp.write_text(cursor + "\n")
    tmp.replace(cursor_path)
    return discovered


def main():
    root = Path("/srv/pubbug-literature")
    target = root / "mirror-ids.txt"
    if target.exists() and time.time() - target.stat().st_mtime <= 86400:
        return
    ordered = []
    seen = set()

    def add(version):
        if version not in seen:
            seen.add(version)
            ordered.append(version)

    db = sqlite3.connect((root / "literature.db").as_uri() + "?mode=ro", uri=True, timeout=30)
    try:
        db.execute("PRAGMA busy_timeout=30000")
        links = db.execute("SELECT xml FROM links WHERE state='checked' AND xml IS NOT NULL GROUP BY xml ORDER BY count(*) DESC, xml").fetchall()
    finally:
        db.close()
    for url, in links:
        match = re.fullmatch(r"https://pmc-oa-opendata\.s3\.amazonaws\.com/(PMC\d+\.\d+)/\1\.xml", url)
        if match:
            add(match[1])
    if target.exists():
        for line in target.read_text().splitlines():
            value = line.strip()
            if value:
                add(value)
    if needs_epmc_supply():
        try:
            for version in discover_epmc(root / "epmc-cursor.txt"):
                add(version)
        except (OSError, ValueError, KeyError):
            pass
    tmp = target.with_suffix(".next")
    with tmp.open("w") as stream:
        for version in ordered:
            print(version, file=stream)
    tmp.replace(target)


if __name__ == "__main__":
    main()
