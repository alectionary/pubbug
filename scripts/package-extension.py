from pathlib import Path
import json
import zipfile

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
(folder / "index.json").write_text(json.dumps(items, ensure_ascii=False, indent=2) + "\n")
with zipfile.ZipFile(root / "public/pubbug-extension.zip", "w") as archive:
    for name in ("manifest.json", "content.js", "worker.js", "popup.html", "popup.css", "popup.js", "index.json", "icon16.png", "icon32.png", "icon48.png", "icon128.png"):
        archive.writestr(zipfile.ZipInfo(name), (folder / name).read_bytes())
