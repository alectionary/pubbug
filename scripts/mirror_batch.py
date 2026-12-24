import argparse
from collections import Counter
import concurrent.futures
import json
from pathlib import Path
import re
import time
import urllib.error
import xml.etree.ElementTree as ET

from paper_mirror import BASE, digest, extract, fetch, pack, require


def inspect(key):
    require(re.fullmatch(r"PMC[1-9]\d*\.[1-9]\d*", key), "invalid PMC version")
    base = f"{BASE}{key}/{key}"
    meta = json.loads(fetch(base + ".json"))
    if meta.get("license_code") != "CC BY":
        return {"status": "excluded", "reason": "license"}
    if meta.get("is_pmc_openaccess") is not True or meta.get("is_retracted") is not False or meta.get("is_manuscript") is not False:
        return {"status": "excluded", "reason": "status"}
    require(meta.get("doi") and meta.get("pmid") and meta.get("pmcid") == key.split(".")[0], "identity")
    xml = fetch(base + ".xml")
    candidate = dict(version=key, doi=meta["doi"], sourceSha256=digest(xml))
    paper = extract(meta, xml, candidate)
    data = pack(paper)
    return dict(status="needs_review", doi=paper["doi"], sourceSha256=digest(xml),
                sha256=digest(data), sections=len(paper["sections"]), tables=len(paper["tables"]),
                sourceBytes=len(xml), extractedBytes=len(data))


def scan(key):
    for attempt in range(3):
        try:
            return dict(version=key, **inspect(key))
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return dict(version=key, status="missing")
        except (ValueError, KeyError, TypeError, ET.ParseError, LookupError) as error:
            reason = str(error) if type(error) is ValueError and re.fullmatch(r"[a-zA-Z -]{1,48}", str(error)) else "invalid record"
            return dict(version=key, status="excluded", reason=reason)
        except OSError:
            pass
        time.sleep(2**attempt)
    return dict(version=key, status="retry")


def run(keys, directory, workers):
    directory.mkdir(exist_ok=True, parents=True)
    policy = digest(Path(__file__).read_bytes() + Path(__file__).with_name("paper_mirror.py").read_bytes())
    counts = Counter()
    reasons = Counter()
    ids = list(dict.fromkeys(keys))
    reused = 0
    with concurrent.futures.ThreadPoolExecutor(workers) as pool:
        for i in range(0, len(ids), 100):
            group = ids[i:i+100]
            name = digest(pack([policy, group]))
            path = directory / (name + ".json")
            try:
                previous = json.loads(path.read_bytes())
            except (OSError, ValueError):
                previous = []
            cached = {r["version"]: r for r in previous if r["status"] != "retry" and r["version"] in group}
            reused += len(cached)
            missing = [key for key in group if key not in cached]
            cached.update((r["version"], r) for r in pool.map(scan, missing))
            results = [cached[key] for key in group]
            counts.update(r["status"] for r in results)
            reasons.update(r["reason"] for r in results if "reason" in r)
            if missing:
                tmp = path.with_suffix(".tmp")
                tmp.write_bytes(pack(results))
                tmp.replace(path)
    summary = dict(unique=len(ids), reused=reused, counts=counts, excludedByReason=reasons, policy=policy)
    (directory / "summary.json").write_bytes(pack(summary))
    print(json.dumps(summary), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("input", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--workers", type=int, default=6, choices=range(1, 13))
    args = parser.parse_args()
    run(args.input.read_text().split(), args.out, args.workers)
