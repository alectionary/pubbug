import concurrent.futures
import gzip
import json
import re
import sys
import threading
import time
from pathlib import Path

import requests

cache = Path.home() / ".cache/pubbug-impact"
cache.mkdir(parents=True, exist_ok=True)
local = threading.local()


def get(url, params=None):
    if not hasattr(local, "client"):
        local.client = requests.Session()
    for attempt in range(3):
        try:
            r = local.client.get(url, params=params, timeout=16)
            if r.status_code in (403, 404):
                return b""
            r.raise_for_status()
            return r.content
        except requests.RequestException:
            time.sleep(2**attempt)
    return b""


def xml(uid):
    if not re.fullmatch(r"PMC\d+", uid):
        return b""
    fn = cache / (uid + ".xml.gz")
    if fn.exists():
        return gzip.decompress(fn.read_bytes())
    raw = get(f"https://pmc-oa-opendata.s3.amazonaws.com/{uid}.1/{uid}.1.xml")
    if raw and b"<article" in raw and len(raw) < 15_000_000:
        fn.write_bytes(gzip.compress(raw, compresslevel=1))
        return raw
    return b""


def collect(ids):
    def one(uid):
        return bool(xml(uid))
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        n = 0
        for i, ok in enumerate(pool.map(one, sorted(set(ids))), 1):
            n += ok
            if i % 500 == 0:
                print(i, n, flush=True)
        print("fetched", n, flush=True)


def search(kind, topic):
    cursor = "*"
    records = {}
    while len(records) < 3000:
        q = f'PUB_TYPE:"{kind}" AND OPEN_ACCESS:y AND (BODY:"conclusions" OR BODY:"findings" OR BODY:"results") AND ({topic}) AND FIRST_PDATE:[2012-01-01 TO 2026-10-31]'
        page = json.loads(get("https://www.ebi.ac.uk/europepmc/webservices/rest/search", {"query": q, "format": "json", "pageSize": 1000, "cursorMark": cursor}))
        for item in page["resultList"]["result"]:
            if item.get("pmcid"):
                records[item["pmcid"]] = [kind, item.get("journalIssn"), item.get("pubYear")]
        if not page.get("nextCursorMark") or page["nextCursorMark"] == cursor:
            break
        cursor = page["nextCursorMark"]
        if len(records) >= page["hitCount"]:
            break
    print(kind, topic, len(records), flush=True)
    return records


if __name__ == "__main__":
    if sys.argv[1] == "notices":
        items = {}
        for kind in ["Retraction of Publication", "Published Erratum"]:
            for topic in ['BODY:"table" OR BODY:"tables"', 'BODY:"figure" OR BODY:"figures"']:
                batch = search(kind, topic)
                items.update(batch)
        (cache / "notices.json").write_text(json.dumps(items))
        collect(items)
    else:
        collect(p["pmcid"] for p in json.loads(Path(sys.argv[1]).read_text()))
