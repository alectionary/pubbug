from pathlib import Path
import argparse
import io
import json
import re
import zipfile

parser = argparse.ArgumentParser()
parser.add_argument("--check", action="store_true")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
folder = root / "extension"
ids = json.loads((root / "data/identifiers.json").read_text())
data = root / "data"
openings = json.loads((data / "article-openings.json").read_text())
ledger = json.loads((data / "ledger.json").read_text())["cases"]
cases = json.loads((data / "cases.json").read_text())
items = []


def add(identifier, doi, paper, title, works, corrected, status=None, kind=None):
    keys = [doi.lower()]
    for work in [*works, ids.get(identifier, {})]:
        if work.get("doi"):
            keys.append(work["doi"].lower())
        if work.get("pmid"):
            keys.append("pmid:" + str(work["pmid"]))
        if work.get("pmcid"):
            keys.append(work["pmcid"].lower())
    entry = dict(
        id=identifier,
        doi=doi,
        paperTitle=paper,
        keys=list(dict.fromkeys(keys)),
        title=title,
        corrected=corrected,
        kind=kind or ("check" if identifier.startswith("CHK-") else "finding"),
    )
    if status:
        entry["status"] = status
    items.append(entry)


for case in ledger:
    if case["type"] not in ("paper", "software"):
        continue
    alias = next((s[6:] for s in case["aliases"] if s.startswith("/pcve/PB-")), None)
    identifier = alias or "CHK-" + case["slug"]
    reading = openings[case["caseId"]]
    if reading["revision"] != case["claimRevisionHash"]:
        raise ValueError("Wrong revision for " + identifier)
    title = reading["title"]
    if case["status"] in ("withdrawn", "overturned", "retracted"):
        title = case["status"].capitalize() + " · " + case["works"][0]["title"]
    add(
        identifier,
        case["doi"],
        case["works"][0]["title"],
        title,
        case["works"],
        case["status"] == "corrected",
        status=case["status"],
    )
known = {c["id"] for c in items}
for case in cases:
    if case["id"] not in known:
        add(case["id"], case["doi"], case["paperTitle"], case["title"], [], bool(case.get("corrected")))
for check in json.loads((data / "checks.json").read_text()):
    if "CHK-" + check["slug"] not in known:
        add("CHK-" + check["slug"], check["doi"], check["title"], check["question"], [], False)

seen_obs_ids = set(known)
for obs_file in ("workbook-observations.json", "checked-observations.json", "paper-observations.json"):
    obs_rows = json.loads((data / obs_file).read_text())
    for paper in obs_rows:
        pmcid = (paper.get("pmcid") or "").strip()
        doi = (paper.get("doi") or "").strip()
        if not doi or not pmcid or not re.fullmatch(r"PMC\d+", pmcid, re.I):
            continue
        obs_id = "CHK-obs-" + pmcid.lower()
        if obs_id in seen_obs_ids:
            continue
        seen_obs_ids.add(obs_id)
        notes = paper.get("notes") or []
        first_note = notes[0] if notes else {}
        audit = first_note.get("audit") if isinstance(first_note, dict) else None
        headline = (
            audit.get("headline")
            if isinstance(audit, dict) and audit.get("headline")
            else first_note.get("text")
            if isinstance(first_note, dict) and first_note.get("text")
            else paper.get("title") or doi
        )
        works = [{"doi": doi, "pmid": paper.get("pmid"), "pmcid": pmcid}]
        add(
            obs_id,
            doi,
            paper.get("title") or doi,
            str(headline).strip()[:160],
            works,
            bool(paper.get("update")),
            status="corrected" if paper.get("update") else "open",
            kind="observation",
        )

index = (json.dumps(items, ensure_ascii=False, indent=2) + "\n").encode()
manifest_obj = json.loads((folder / "manifest.json").read_text())
firefox_manifest = dict(manifest_obj)
firefox_manifest["background"] = {"scripts": ["worker.js"]}
firefox_manifest["browser_specific_settings"] = {
    "gecko": {
        "id": "extension@pubbug.org",
        "strict_min_version": "128.0",
    }
}
firefox_manifest_bytes = (json.dumps(firefox_manifest, ensure_ascii=False, indent=2) + "\n").encode()

bundle = io.BytesIO()
firefox_bundle = io.BytesIO()
files = ("manifest.json", "content.js", "worker.js", "popup.html", "popup.css", "popup.js", "index.json", "icon16.png", "icon32.png", "icon48.png", "icon128.png")
with zipfile.ZipFile(bundle, "w") as archive, zipfile.ZipFile(firefox_bundle, "w") as ff_archive:
    for name in files:
        payload = index if name == "index.json" else (folder / name).read_bytes()
        archive.writestr(zipfile.ZipInfo(name), payload)
        ff_payload = firefox_manifest_bytes if name == "manifest.json" else payload
        ff_archive.writestr(zipfile.ZipInfo(name), ff_payload)

outputs = {
    folder / "index.json": index,
    root / "public/pubbug-extension.zip": bundle.getvalue(),
    root / "public/pubbug-firefox.xpi": firefox_bundle.getvalue(),
}
if args.check:
    stale = [str(path.relative_to(root)) for path, data in outputs.items()
             if not path.is_file() or path.read_bytes() != data]
    if stale:
        raise SystemExit(f"Stale {', '.join(stale)}. Run python3 scripts/package-extension.py")
else:
    for path, data in outputs.items():
        path.write_bytes(data)
