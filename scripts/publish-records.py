from datetime import datetime, timezone
import hashlib
import json
import re
import subprocess
import sys
import zipfile
from pathlib import Path

from record_ledger import index as by_id, refresh_metadata, write_ledger

root = Path(__file__).resolve().parents[1]
ledger = root / "data/ledger.json"
records = json.loads(ledger.read_text())
index = by_id(records["cases"])
source = Path(sys.argv[1]) / "public/audits"
audits_root = Path(sys.argv[1]) / "audits"
incoming = json.loads((source / "ledger.json").read_text())
if incoming["schema"] != records["schema"]:
    raise ValueError("Unknown schema")
metadata_only = "--metadata-only" in sys.argv[2:]
explicit_ids = set(sys.argv[2:]) - {"--metadata-only"}
if metadata_only and not explicit_ids:
    raise ValueError("Name the papers to refresh")
by_id(incoming["cases"])
selected = [
    case for case in incoming["cases"]
    if (case["type"] == "paper" and (not explicit_ids or case["caseId"] in explicit_ids))
    or (case["type"] == "software" and case["caseId"] in explicit_ids)
]
if explicit_ids and set(by_id(selected)) != explicit_ids:
    raise ValueError("Missing selected case IDs")
if metadata_only:
    selected = [refresh_metadata(index.get(case["caseId"]), case, root / "public/proof") for case in selected]
elif "calibrations" in incoming:
    records["calibrations"] = incoming["calibrations"]
candidates = {**index, **{case["caseId"]: case for case in selected}}
subprocess.run(
    ["node", str(root / "scripts/check-articles.mjs"), "--incoming"],
    input=json.dumps({**records, "cases": list(candidates.values())}), text=True, check=True,
)
if metadata_only:
    records["cases"] = list(candidates.values())
    write_ledger(ledger, records)
    print(len(selected), "paper metadata records refreshed")
    sys.exit(0)
for case in selected:
    key, rev, slug = case["caseId"], case["claimRevisionHash"], case["publicSlug"]
    is_software = case["type"] == "software"
    pattern = "BSN-S-[A-F0-9]+" if is_software else "BSN-P-[A-F0-9]+"
    if not (re.fullmatch(pattern, key) and re.fullmatch("[a-f0-9]{64}", rev) and re.fullmatch("[a-z0-9-]+", slug)):
        raise ValueError(key)
    old = index.get(key)
    if old and ((old.get("doi") or "").lower() != (case.get("doi") or "").lower() or old["publishedAt"] != case["publishedAt"]):
        raise ValueError("Changed identity or publication date " + key)
    if not is_software and not old and not case["tiers"]["stamped"]:
        raise ValueError("Missing timestamp " + key)
    if is_software:
        sw_path = audits_root / "software" / f"{slug}.json"
        sw = json.loads(sw_path.read_text())
        ev_payload = {
            "caseId": key,
            "slug": slug,
            "package": sw.get("package"),
            "repository": sw.get("repository"),
            "testedCommit": sw.get("testedCommit"),
            "publishedAt": sw.get("publishedAt"),
            "discoveredAtUtc": sw.get("discoveredAtUtc") or f"{sw.get('publishedAt')}T12:00:00Z",
            "doi": sw.get("doi"),
            "headline": sw.get("headline"),
            "prUrls": sw.get("prUrls") or [],
            "relatedLinks": sw.get("relatedLinks") or [],
            "claimRevisionHash": rev,
        }
        files = {
            "evidence.json": (json.dumps(ev_payload, indent=2, ensure_ascii=False) + "\n").encode("utf-8"),
        }
        if sw.get("codeSnippet"):
            files["reproduce.py"] = (sw["codeSnippet"].rstrip() + "\n").encode("utf-8")
        evidence = ev_payload
    else:
        folder = source / slug
        files = {f.name: f.read_bytes() for f in sorted(folder.iterdir()) if f.suffix in {".json", ".ots", ".tsr", ".py", ".txt"} and not f.is_symlink()}
        evidence = json.loads(files["evidence.json"])
    target = root / "public/proof" / key / rev
    target.mkdir(parents=True, exist_ok=True)
    for name in ("evidence.json", "revision-evidence.json", "reproduce.py"):
        if name in files:
            dest = target / name
            if dest.exists() and dest.read_bytes() != files[name]:
                raise ValueError("Revision collision " + key)
            dest.write_bytes(files[name])
    bundle = target / "proof.zip"
    if not bundle.exists():
        with zipfile.ZipFile(bundle, "w") as archive:
            for name, content in files.items():
                archive.writestr(zipfile.ZipInfo(name), content, compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(bundle) as archive:
        pinned = old and old["claimRevisionHash"] == rev and old.get("publication", {}).get("sha256")
        if pinned and hashlib.sha256(bundle.read_bytes()).hexdigest() != pinned:
            raise ValueError("Archived bundle checksum mismatch " + key)
        changed = {k for k in files if k not in archive.namelist() or archive.read(k) != files[k]}
        if pinned and case.get("editorialUpdate"):
            changed.discard("reproduce.txt")
        if sorted(archive.namelist()) != sorted(files) or changed:
            raise ValueError("Archive changed " + key)
    base = f"https://pubbug.org/proof/{key}/{rev}/"
    packet = case.setdefault("investigationPacket", {
        "question": case.get("headline") or "",
        "location": f"{case.get('package') or slug}",
        "sourceArtifacts": [],
        "reproducerUrl": None,
        "evidenceUrl": None,
    })
    packet["evidenceUrl"] = base + ("revision-evidence.json" if "revision-evidence.json" in files else "evidence.json")
    packet["reproducerUrl"] = base + ("reproduce.py" if "reproduce.py" in files else "proof.zip")
    case["publication"] = dict(discoveredAt=evidence.get("discoveredAtUtc"), archive=base+"proof.zip", sha256=hashlib.sha256(bundle.read_bytes()).hexdigest())
    case["history"] = list((old or {}).get("history", []))
    case["journalEvents"] = list((old or {}).get("journalEvents", []))
    now = datetime.now(timezone.utc).isoformat()
    def append_event(kind, detail):
        case["journalEvents"].append(dict(kind=kind, detail=detail, revision=rev, date=now))

    if not old:
        append_event("Claim deposited", case.get("headline", ""))
    if old and old.get("publication") and rev != old["claimRevisionHash"]:
        if rev in case["history"]:
            raise ValueError("Cannot reuse a retired revision " + key)
        snapshot = target.parent / old["claimRevisionHash"] / "record.json"
        if snapshot.exists() and json.loads(snapshot.read_text()) != old:
            raise ValueError("Cannot overwrite an archived claim " + key)
        if not snapshot.exists():
            with snapshot.open("x") as output:
                output.write(json.dumps(old, indent=2, ensure_ascii=False)+"\n")
        case["history"].append(old["claimRevisionHash"])
        append_event("Claim updated", case.get("revisionNote") or case.get("headline", ""))
    if case.get("status") != (old or {}).get("status"):
        append_event("Source status recorded", case.get("status") or "unknown")
    if case.get("dialogue") != (old or {}).get("dialogue") and case.get("dialogue"):
        append_event("Journal correspondence updated", case["dialogue"].get("status", ""))
    for link in case.get("postCorrections") or []:
        if link not in ((old or {}).get("postCorrections") or []):
            append_event("Public update", link)
    index[key] = case
records["cases"] = list(index.values())
write_ledger(ledger, records)
print(len(index), "records")
