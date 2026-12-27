import json
import sys
from pathlib import Path

rows = [json.loads(line[7:]) for line in sys.stdin if line.startswith("SCREEN ")]
cohort = json.loads(Path("data/external-reports.json").read_text())["papers"]
assert sorted(r["doi"] for r in rows) == sorted(p["doi"] for p in cohort)
counts = {}
matches = 0
for r in rows:
    checked = [f for f in r.get("files", []) if len(f) == 4 and f[2]]
    matches += int(any(f[3] for f in checked))
    counts[r["doi"]] = dict(
        article=bool(r.get("xml")), pairs=r.get("pairs", 0), workbooks=len(checked)
    )
print(json.dumps(dict(matches=matches, coverage=counts), indent=1))
