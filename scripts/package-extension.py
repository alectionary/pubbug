from pathlib import Path
import argparse
import io
import json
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


def add(identifier, doi, paper, title, works, corrected):
    keys = [doi.lower()]
    for work in [*works, ids.get(identifier, {})]:
        if work.get("doi"):
            keys.append(work["doi"].lower())
        if work.get("pmid"):
            keys.append("pmid:" + str(work["pmid"]))
        if work.get("pmcid"):
            keys.append(work["pmcid"].lower())
    items.append(dict(id=identifier, doi=doi, paperTitle=paper, keys=list(dict.fromkeys(keys)),
                      title=title, corrected=corrected, kind="check" if identifier.startswith("CHK-") else "finding"))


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
    add(identifier, case["doi"], case["works"][0]["title"], title, case["works"], case["status"] == "corrected")
known = {c["id"] for c in items}
for case in cases:
    if case["id"] not in known:
        add(case["id"], case["doi"], case["paperTitle"], case["title"], [], bool(case.get("corrected")))
for check in json.loads((data / "checks.json").read_text()):
    if "CHK-" + check["slug"] not in known:
        add("CHK-" + check["slug"], check["doi"], check["title"], check["question"], [], False)
index = (json.dumps(items, ensure_ascii=False, indent=2) + "\n").encode()
bundle = io.BytesIO()
with zipfile.ZipFile(bundle, "w") as archive:
    for name in ("manifest.json", "content.js", "worker.js", "popup.html", "popup.css", "popup.js", "index.json", "icon16.png", "icon32.png", "icon48.png", "icon128.png"):
        archive.writestr(zipfile.ZipInfo(name), index if name == "index.json" else (folder / name).read_bytes())

outputs = {folder / "index.json": index, root / "public/pubbug-extension.zip": bundle.getvalue()}
if args.check:
    stale = [str(path.relative_to(root)) for path, data in outputs.items()
             if not path.is_file() or path.read_bytes() != data]
    if stale:
        raise SystemExit(f"Stale {', '.join(stale)}. Run python3 scripts/package-extension.py")
else:
    for path, data in outputs.items():
        path.write_bytes(data)
