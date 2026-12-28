import gzip
import hashlib
import json
import sys
from pathlib import Path
from urllib.parse import urlparse

sources = {
    "audit-science": ("Audit Science", "audit.science"),
    "anomalies-io": ("Promontory Labs", "anomalies.io"),
    "handmer-physics-audit": ("Casey Handmer · Physics", "science.caseyhandmer.com"),
    "handmer-alzheimers": ("Casey Handmer · ScienceAudit", "science.caseyhandmer.com"),
    "sciaudit": ("Xingyu Zhang · SciAudit", "doi.org"),
    "audit-academia-recomputes": ("Audit Academia · recomputation", "github.com"),
    "audit-academia-reviews": ("Audit Academia · review", "auditacademia.org"),
    "westwood-corrections": (
        "Sean Westwood · author corrections",
        "americaspoliticalpulse.com",
    ),
}
root = Path(sys.argv[1])
release = json.loads((root / "manifest.json").read_text())
filename = root / "checks.ndjson.gz"
digest = hashlib.sha256(filename.read_bytes()).hexdigest()
assert digest == next(
    f["sha256"] for f in release["files"] if f["name"] == filename.name
)
links = set()
for line in gzip.open(filename):
    if not any(k.encode() in line for k in sources):
        continue
    a = json.loads(line)["fields"].get("source_assertion", {})
    key = a.get("source_id")
    if key not in sources:
        continue
    name, host = sources[key]
    url = a["source_item_uri"]
    assert urlparse(url).netloc == host and url.startswith("https://")
    ids = {v["scheme"]: v["value"].lower() for v in a["checked_work_identifiers"]}
    pmid = ids.get("pmid", "")
    doi = ids.get("doi", "")
    assert doi or pmid
    fields = {f["name"]: f["value"] for f in a["fields"]}
    if key == "sciaudit" and fields.get("outcome") != "flags_reported":
        continue
    kind = (
        (fields.get("issue_type") or fields.get("kind") or "")
        if key in ("audit-science", "anomalies-io")
        else ""
    )
    links.add((doi, pmid, name, url, kind))
print(
    json.dumps(
        dict(release=sys.argv[2], sha256=digest, links=sorted(links)),
        ensure_ascii=False,
        separators=(",", ":"),
    )
)
