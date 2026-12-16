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
items = []
for case in json.loads((root / "data/cases.json").read_text()):
    extra = ids.get(case["id"], {})
    keys = [case["doi"].lower()]
    if extra.get("pmid"):
        keys.append("pmid:" + extra["pmid"])
    if extra.get("pmcid"):
        keys.append(extra["pmcid"].lower())
    items.append(
        dict(
            id=case["id"],
            doi=case["doi"],
            paperTitle=case["paperTitle"],
            keys=keys,
            title=case["title"],
            corrected=bool(case.get("corrected")),
            kind="finding",
        )
    )
for check in json.loads((root / "data/checks.json").read_text()):
    doi = check["doi"].lower()
    items.append(
        dict(
            id="CHK-" + check["slug"],
            doi=check["doi"],
            paperTitle=check["title"],
            keys=[doi],
            title=check["question"],
            corrected=False,
            kind="check",
        )
    )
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
