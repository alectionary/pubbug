import argparse
from collections import Counter
import concurrent.futures
from datetime import datetime, timezone
import gzip
import html
import http.client
import json
from pathlib import Path
import re
import shutil
import sqlite3
import threading
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET

from paper_mirror import BASE, BY, MANIFEST, MAX, digest, extract, fetch, pack, require, text

POLICY = "cc-by-text-1"
DAY = 86400
VERSION = re.compile(r"PMC[1-9]\d{3,9}\.[1-9]\d{0,3}")
SPRINGER_TERMS = frozenset({
    "71bc4cdce59c552c62cf44823b394240d1d5353e26ecab6afafa66ff9b8fa2c7",
    "6adfcf1fd038d47b94a7150af57ce1251145cd352608832199ce8f56866308fc",
    "c26591b69bf17226569c55858b453901fb99c4a8cdebbaf7f4fb07feca4ec7d3",
    "c7f739aed0014dec062cd1f6a27f5f53611ceef32170f89d1789964d03713472",
    "51a19e95bee95250a25e3dc918e49a9d51208eadc67630f7e0dda3e7ee3e1340",
    "8678bd93e2778ddf302ea2b6ae151ebf16827e65442723595a73a9123e2040aa",
})
PUBLISHERS = {
    "10.1371": ("Public Library of Science (PLoS)", "34eaacbf4438fc67cafd16fefc87e203d628edcd84e05ce8b20b38b09de685f6"),
    "10.3389": ("Frontiers Media SA", "008c670968edc02593f543d2ceb8355ec947d671f9d84b779a3bf7624154084d"),
    "10.1038": ("Springer Science and Business Media LLC", "71bc4cdce59c552c62cf44823b394240d1d5353e26ecab6afafa66ff9b8fa2c7"),
    "10.1186": ("Springer Science and Business Media LLC", "6adfcf1fd038d47b94a7150af57ce1251145cd352608832199ce8f56866308fc"),
    "10.1007": ("Springer Science and Business Media LLC", "71bc4cdce59c552c62cf44823b394240d1d5353e26ecab6afafa66ff9b8fa2c7"),
    "10.3390": ("MDPI AG", "48cca980bb2548a4bc3d5e6040699de1f926e2e73e478efdf74c631f314fc391"),
    "10.1093": ("Oxford University Press (OUP)", "79c4f5eeb0a230998f4bbf1b0e341e43a1455db6a58a9788c72b3db6913d8956"),
    "10.1172": ("American Society for Clinical Investigation", "512926f3894592efa5d9afc9289170c285883d17159ae2e6194a7692e92cca92"),
}
EXTRA_TERMS = {
    "10.1371": frozenset({"5accccd268795a0f85954171c01c0729ec64d2a37846a902ce65026cd19ba239"}),
    "10.3389": frozenset({"58774bea36c3cafd8418a6940c3916b7a5826f0b1cba0d474bb202eb0a9698ac"}),
    "10.1038": SPRINGER_TERMS,
    "10.1186": SPRINGER_TERMS,
    "10.1007": SPRINGER_TERMS,
    "10.3390": frozenset({"64e38dd79ccc3bc1015905aa42bbe861fae06e356b7808ac7c10d8f1afb233a1"}),
}


def allowed_terms(prefix):
    return {PUBLISHERS[prefix][1]} | EXTRA_TERMS.get(prefix, frozenset())


def should_abort_retries(consecutive_retries, total_retries, batch_size):
    return consecutive_retries >= 12 or total_retries >= max(25, batch_size // 20)
CONFLICT = re.compile(r"all rights|permission|reprint|reproduc(?:ed|tion) (?:from|with|by)|adapted (?:from|with)|copyright|©|courtesy|third.party|rights reserved|under licen[cs]e|not (?:covered|included)|except where|licensed (?:from|by)|non[- ]?commercial|no[- ]?derivatives|CC[- ]BY[- ]|creativecommons\.org|used by agreement|credit line|trademark|originally published|authori[sz]ation required", re.I)
LOCK = threading.Lock()


def clean_title(value):
    return "".join(c for c in html.unescape(re.sub("<[^>]+>", "", value)).casefold() if c.isalnum())


def validate_article(meta, xml, key):
    doi = meta.get("doi") or ""
    prefix = doi.split("/")[0]
    require(prefix in PUBLISHERS and ".." not in doi and re.fullmatch(r"10\.\d{4,9}/[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)?", doi), "publisher")
    paper = extract(meta, xml, dict(version=key, doi=doi, sourceSha256=digest(xml)))
    root = ET.fromstring(xml)
    require(root.get("article-type") == "research-article" and root.get("{http://www.w3.org/XML/1998/namespace}lang") == "en", "article type")
    require(meta.get("is_historical_ocr") is False and not meta.get("mid"), "source type")
    article = root.find("./front/article-meta")
    permission = article.find("permissions")
    require(len(permission.findall("copyright-statement")) == 1 and len(permission.findall("license/license-p")) == 1, "multiple terms")
    require(len(root.findall(".//{*}license_ref")) == 1 and len(root.findall(".//{*}license")) == 1, "additional licence")
    require(all(n.tag in ("copyright-statement", "copyright-year", "copyright-holder", "license") for n in permission), "extra terms")
    require(len(permission.find("license")) == 2 and permission.find("license").get("license-type") in (None, "OpenAccess", "open-access"), "extra licence")
    normalized = paper["terms"].lower().replace("licence","license").replace("’","'").replace("https://","http://")
    fingerprint = digest("".join(normalized.split()).encode())
    require(fingerprint in allowed_terms(prefix), "unknown terms")
    require(not CONFLICT.search(re.sub(r"^(?:Copyright\s*)?©", "", paper["copyright"], flags=re.I)), "copyright reservation")
    require(re.match(r"^(?:Copyright\s*)?©", paper["copyright"]), "copyright attribution")
    require(not root.findall(".//sub-article") and not root.findall(".//response") and not root.findall(".//attrib")
            and not root.findall(".//disp-quote") and not root.findall(".//related-article"), "additional content")
    require(not article.findall(".//collab") and not article.findall(".//anonymous") and not article.findall(".//contrib/name-alternatives"), "author ambiguity")
    require(clean_title(meta["title"]) == clean_title(paper["title"]) != "", "PMC title")
    article.remove(permission)
    for field in article.findall("custom-meta-group/custom-meta"):
        name, value = field.findtext("meta-name"), text(field.find("meta-value"))
        allowed = {"pmc-prop-preprint": "no", "pmc-prop-suppress-copyright": "no",
                   "pmc-license-ref": "CC BY", "issue-copyright-statement": paper["copyright"]}
        if name in allowed:
            require(value == allowed[name], "PMC rights conflict")
            field.clear()
    for refs in root.findall(".//ref-list"):
        refs.clear()
    require(not CONFLICT.search(" ".join(root.itertext())), "rights notice")
    require(not any("creativecommons.org" in value.lower() for node in root.iter() for value in node.attrib.values()), "extra licence link")
    require(not any(n.tag in ("boxed-text", "verse-group", "speech", "statement", "preformat", "code", "def-list") for n in root.iter()), "embedded material")
    paper["tables"] = []
    for section in paper["sections"]:
        for i, line in enumerate(section["paragraphs"]):
            if re.search(r'[“”"«»„]|‘.+?’|(?<!\w)\'.+?\'(?!\w)|\b(?:questionnaire|interview transcript|survey items?)\b', line, re.I):
                section["paragraphs"][i] = "[Passage omitted. See original.]"
    require(any(s["paragraphs"] and any(not p.startswith("[") for p in s["paragraphs"]) for s in paper["sections"] if s["title"] != "Abstract"), "no prose")
    return paper, fingerprint


def confirm(paper, record, fingerprint, now):
    prefix = paper["doi"].split("/")[0]
    publisher, _ = PUBLISHERS[prefix]
    require(fingerprint in allowed_terms(prefix) and record.get("publisher") == publisher and record.get("type") == "journal-article", "publisher mismatch")
    require(record.get("DOI", "").lower() == paper["doi"].lower() and len(record.get("title", [])) == 1
            and clean_title(record["title"][0]) == clean_title(paper["title"]), "Crossref identity")
    require(not record.get("update-to") and not record.get("updated-by") and not record.get("subtype"), "update notice")
    licences = record.get("license") or []
    require(any(item.get("content-version") == "vor" for item in licences), "no published licence")
    for item in licences:
        require(re.fullmatch(r"https?://creativecommons\.org/licenses/by/4\.0/?", item.get("URL", "")) and
                item.get("content-version") in ("vor", "tdm") and item.get("delay-in-days") == 0 and
                0 < item.get("start", {}).get("timestamp", 0) <= now*1000, "Crossref restriction")
    checked = datetime.fromtimestamp(now, timezone.utc).isoformat()
    paper["evidence"] = dict(policy=POLICY, checkedAt=checked, publisher=publisher, termsSha256=fingerprint,
                             crossref="https://api.crossref.org/works/" + paper["doi"])
    return paper


def crossref(doi):
    request = urllib.request.Request("https://api.crossref.org/works/"+doi,
        headers={"User-Agent": "PubBug/1.0 (https://pubbug.org/library; mailto:hello@pubbug.org)"})
    with LOCK:
        time.sleep(0.25)
        with urllib.request.urlopen(request, timeout=16) as response:
            require(response.geturl() == request.full_url, "Crossref redirect")
            return json.loads(response.read(MAX))["message"]


def evaluate(key):
    try:
        require(VERSION.fullmatch(key), "identifier")
        prefix = BASE + key + "/" + key
        meta = json.loads(fetch(prefix+".json"))
        require(meta.get("license_code") == "CC BY" and meta.get("is_pmc_openaccess") is True
                and meta.get("is_retracted") is False and meta.get("is_manuscript") is False, "metadata rights")
        require((meta.get("doi") or "").split("/")[0] in PUBLISHERS, "publisher")
        paper, fingerprint = validate_article(meta, fetch(prefix+".xml"), key)
        record = crossref(paper["doi"])
        return "approved", confirm(paper, record, fingerprint, int(time.time()))
    except urllib.error.HTTPError as error:
        return ("missing" if error.code in (404,410) else "retry"), None
    except (OSError, http.client.HTTPException):
        return "retry", None
    except (ValueError, KeyError, TypeError, AttributeError, LookupError, ET.ParseError) as error:
        reason = str(error) if type(error) is ValueError and re.fullmatch("[a-zA-Z -]{1,48}", str(error)) else "invalid data"
        return reason, None


def database(path):
    db = sqlite3.connect(path, timeout=10)
    db.executescript("""
    CREATE TABLE IF NOT EXISTS papers(
      id INTEGER PRIMARY KEY AUTOINCREMENT, version TEXT UNIQUE COLLATE NOCASE,
      pmcid TEXT UNIQUE COLLATE NOCASE, doi TEXT UNIQUE COLLATE NOCASE, pmid TEXT UNIQUE,
      sha TEXT NOT NULL, payload BLOB NOT NULL, expires INTEGER NOT NULL, policy TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS papers_active ON papers(policy, expires, pmcid);
    CREATE VIRTUAL TABLE IF NOT EXISTS terms USING fts5(words, detail=none);
    CREATE TABLE IF NOT EXISTS decisions(version TEXT PRIMARY KEY, reason TEXT, due INTEGER, source TEXT, policy TEXT);
    CREATE INDEX IF NOT EXISTS due ON decisions(due);
    CREATE TABLE IF NOT EXISTS blocked(pmcid TEXT PRIMARY KEY COLLATE NOCASE);
    CREATE TRIGGER IF NOT EXISTS remove_terms AFTER DELETE ON papers BEGIN
      DELETE FROM terms WHERE rowid=old.id;
    END;
    """)
    return db


def record(db, key, result, now):
    status, paper = result
    pmcid = key.split(".")[0]
    old = db.execute("SELECT source FROM decisions WHERE version=?", (key,)).fetchone()
    source = old[0] if old else None
    if db.execute("SELECT 1 FROM blocked WHERE pmcid=?", (pmcid,)).fetchone():
        status = "blocked"
    if status == "approved":
        if source and source != paper["sourceSha256"]:
            status = "source changed"
        elif db.execute("SELECT 1 FROM papers WHERE (pmcid=? OR doi=? OR pmid=?) AND version<>?",
                        (pmcid, paper["doi"], paper["pmid"], key)).fetchone():
            status = "duplicate"
    if status == "approved":
        source = paper["sourceSha256"]
        raw = pack(paper)
        require(len(raw) < MAX, "oversize")
        db.execute("""INSERT INTO papers(version,pmcid,doi,pmid,sha,payload,expires,policy)
            VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(version) DO UPDATE SET
            sha=excluded.sha,payload=excluded.payload,expires=excluded.expires,policy=excluded.policy""",
            (key, pmcid, paper["doi"], paper["pmid"], digest(raw), gzip.compress(raw, 5, mtime=0), now+30*DAY, POLICY))
        row = db.execute("SELECT id FROM papers WHERE version=?", (key,)).fetchone()[0]
        words = " ".join([key,pmcid,paper["doi"],paper["pmid"],paper["title"],paper["citation"],*paper["authors"],
                          *(s["title"] for s in paper["sections"])])
        db.execute("INSERT OR REPLACE INTO terms(rowid,words) VALUES(?,?)", (row,words))
    elif status != "retry":
        db.execute("DELETE FROM papers WHERE version=?", (key,))
    delay = 3600 if status == "retry" else (14 if status == "approved" else 90)*DAY
    db.execute("INSERT OR REPLACE INTO decisions VALUES(?,?,?,?,?)", (key,status,now+delay,source,POLICY))
    return status


def block(db, pmcid):
    require(re.fullmatch("PMC[1-9][0-9]{3,9}",pmcid), "invalid PMC ID")
    with db:
        db.execute("INSERT OR IGNORE INTO blocked VALUES(?)", (pmcid,))
        db.execute("DELETE FROM papers WHERE pmcid=?", (pmcid,))


def enqueue(db, keys):
    manual = json.loads(MANIFEST.read_text())
    skip = {p["version"].split(".")[0] for p in manual}
    with db:
        db.executemany("INSERT OR IGNORE INTO decisions VALUES(?,'queued',0,NULL,'')",
                       ((key,) for key in keys if VERSION.fullmatch(key) and key.split(".")[0] not in skip))


def requeue_reasons(db, reasons):
    clean = [r for r in reasons if r]
    if not clean:
        return 0
    placeholders = ",".join("?" for _ in clean)
    with db:
        cur = db.execute(
            f"UPDATE decisions SET reason='queued', due=0 WHERE reason IN ({placeholders}) "
            "AND substr(version, 1, instr(version, '.') - 1) NOT IN (SELECT pmcid FROM blocked)",
            clean,
        )
        return cur.rowcount


def storage_full(db_path):
    return shutil.disk_usage(db_path.parent).free < 6*1024**3 or db_path.stat().st_size >= 2*1024**3


def process_batch(db, db_path, rechecks, fresh, evaluate_fn=evaluate, storage_full_fn=storage_full):
    counts = Counter()
    consecutive_retries = 0
    total_planned = len(rechecks) + len(fresh)
    aborted = False
    storage_capped = False

    def run_keys(keys, respect_storage):
        nonlocal consecutive_retries, aborted, storage_capped
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            for i in range(0, len(keys), 12):
                if respect_storage and storage_full_fn(db_path):
                    storage_capped = True
                    break
                group = keys[i:i+12]
                for key, result in zip(group, pool.map(evaluate_fn, group)):
                    with db:
                        status = record(db, key, result, int(time.time()))
                        counts[status] += 1
                        consecutive_retries = consecutive_retries + 1 if status == "retry" else 0
                if should_abort_retries(consecutive_retries, counts["retry"], total_planned):
                    aborted = True
                    break

    if rechecks:
        run_keys(rechecks, respect_storage=False)
    if fresh and not aborted:
        run_keys(fresh, respect_storage=True)
    return counts, storage_capped


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("database", type=Path)
    parser.add_argument("--queue", type=Path)
    parser.add_argument("--block")
    parser.add_argument("--requeue-reason", action="append", default=[])
    parser.add_argument("--limit", type=int, default=120)
    args = parser.parse_args()
    db = database(args.database)
    if args.block:
        block(db, args.block)
        return
    if args.requeue_reason:
        requeue_reasons(db, args.requeue_reason)
    if args.queue:
        db.execute("CREATE TABLE IF NOT EXISTS feeds(path TEXT PRIMARY KEY, changed INTEGER)")
        changed = args.queue.stat().st_mtime_ns
        if not db.execute("SELECT 1 FROM feeds WHERE path=? AND changed=?", (str(args.queue), changed)).fetchone():
            with args.queue.open() as stream:
                enqueue(db, (line.strip() for line in stream))
            with db:
                db.execute("INSERT OR REPLACE INTO feeds VALUES(?,?)", (str(args.queue), changed))
    now = int(time.time())
    rechecks = [r[0] for r in db.execute("SELECT version FROM decisions WHERE due BETWEEN 1 AND ? ORDER BY due LIMIT ?", (now, args.limit))]
    fresh = [r[0] for r in db.execute("SELECT version FROM decisions WHERE due=0 ORDER BY rowid LIMIT ?", (args.limit - len(rechecks),))]
    counts, storage_capped = process_batch(db, args.database, rechecks, fresh)
    print(json.dumps(dict(processed=sum(counts.values()), results=counts, storageFull=storage_capped,
                          active=db.execute("SELECT count(*) FROM papers WHERE policy=? AND expires>?", (POLICY, now)).fetchone()[0])), flush=True)


if __name__ == "__main__":
    main()
