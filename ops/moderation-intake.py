import collections
import datetime
import json
import pathlib
import re
import sqlite3
import sys
import zipfile

root = pathlib.Path(sys.argv[1]).resolve()
db = sqlite3.connect(pathlib.Path(sys.argv[2]).resolve().as_uri() + "?mode=ro", uri=True)


def read(name):
    return json.loads((root / "data" / (name + ".json")).read_text())


def source_hashes(artifacts):
    if not isinstance(artifacts, list):
        return set()
    return {
        digest.lower()
        for artifact in artifacts
        if isinstance(artifact, dict)
        and isinstance(digest := artifact.get("sha256"), str)
        and re.fullmatch(r"[a-fA-F0-9]{64}", digest)
    }


cases = {c["caseId"]: c for c in read("ledger")["cases"]}
curated = {c["id"]: c for c in read("cases")}
pins = read("review-pins")
queue = []
verified = {}
for number, created, body in db.execute("""
    SELECT number,created,body FROM entries JOIN submitted ON entry=number
    WHERE status='published' AND coalesce((SELECT sum(decision) FROM votes WHERE entry=number),0)<2
    ORDER BY number
"""):
    entry = json.loads(body)
    t = entry.get("comment") or entry.get("draft") or entry
    key, rev = t.get("caseId"), t.get("claimRevisionHash")
    pin = pins.get(str(number))
    if not key and not rev and pin and pin[0] == created:
        key, rev = pin[1:]
    case = cases.get(key)
    outcome = t.get("outcome") or t.get("action") or "Discussion"
    result = {"number": number, "submitted": datetime.datetime.fromtimestamp(created / 1000, datetime.timezone.utc).isoformat(), "outcome": outcome, "case": key}
    queue.append(result)
    if not case:
        result["route"] = "calculator" if key in curated and not rev else "paper" if not key and not rev and not entry.get("finding") else "resolve target"
        continue
    if rev != case["claimRevisionHash"] or t.get("doi", case["doi"]).lower() != case["doi"].lower() or entry.get("finding", key) not in [key, case["slug"], *(a[6:] for a in case["aliases"] if a.startswith("/pcve/"))]:
        result["route"] = "resolve target"
        continue
    packet = case["investigationPacket"]
    result.update(revision=rev, doi=case["doi"], location=packet["location"])
    if key not in verified:
        try:
            path = root / "public" / "proof" / key / rev
            evidence = json.loads((path / packet["evidenceUrl"].split("/")[-1]).read_text())
            with zipfile.ZipFile(path / "proof.zip") as archive:
                verified[key] = evidence.get("claimRevisionHash", rev) == rev and bool(archive.namelist()) and archive.testzip() is None
        except (OSError, ValueError, zipfile.BadZipFile):
            verified[key] = False
    hashes = source_hashes(packet.get("sourceArtifacts"))
    cited = set(re.findall(r"\b[a-f0-9]{64}\b", " ".join(str(t.get(field, "")) for field in ("body", "independentCalculation", "evidence")).lower()))
    result["matchedSourceHashes"] = len(cited.intersection(hashes))
    result["otherHashes"] = len(cited.difference(hashes))
    result["route"] = "repair archive" if not verified[key] else "compare sources" if result["otherHashes"] else "check evidence"

queue.sort(key=lambda r: (r["outcome"] != "Challenge", r["route"] not in ("repair archive", "resolve target"), r["number"]))
print(json.dumps({"asOf": datetime.datetime.now(datetime.timezone.utc).isoformat(), "scope": "Public entries open for human review. Archive integrity and citation checks only. Other hashes may identify additional sources.", "routes": collections.Counter(r["route"] for r in queue), "queue": queue}, indent=2))
