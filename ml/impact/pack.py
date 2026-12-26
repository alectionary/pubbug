import gzip
import json
from fetch import cache

bundle = {k: json.loads((cache / f"{fn}.json").read_text()) for k, fn in [
    ("history", "historical"), ("external", "external")]}
(cache / "inputs.gz").write_bytes(gzip.compress(json.dumps(bundle, separators=(",", ":")).encode(), mtime=0))
