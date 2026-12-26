import gzip
import hashlib
import json
import math
from pathlib import Path
from statistics import quantiles
from fetch import cache
from train_split import fold

run = json.loads((cache / "trained.json").read_text())
model = run["model"]
raw = gzip.decompress((cache / "inputs.gz").read_bytes())
if hashlib.sha256(raw).hexdigest() != run["sourceSha256"]:
    raise ValueError("This model was fitted to a different training bundle.")
rows = json.loads(raw)["history"]
values = [1 / (1 + math.exp(-model["bias"] - sum(a*b for a, b in zip(x, model["weights"], strict=True))))
          for p in rows if fold(p["journal"]) != 0 for x, _ in p["rows"]]
model["high"] = quantiles(values, n=10)[-1]
model["corpus"] = run["sourceSha256"]
model["context"] = hashlib.sha256(Path("data/row-context.json").read_bytes()).hexdigest()
Path("data/row-prominence.json").write_text(json.dumps({"method":"row-prominence-v1", "fitted": model}, indent=2) + "\n")
Path("ml/impact/evaluation.json").write_text(json.dumps({key: run[key] for key in ["metrics", "historyModels", "golden", "sourceSha256"]}, indent=2) + "\n")
