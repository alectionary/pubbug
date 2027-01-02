import csv
import hashlib
import sys
from collections import Counter
from pathlib import Path

counts = {"Drueeke1997": 20, "Jouhanneau1997": 15, "Yokel2001a": 15, "Walker1994": 1}
if len(sys.argv) == 2:
    source = Path(sys.argv[1])
    assert hashlib.sha256(source.read_bytes()).hexdigest() == "cf5d0286b4f510487c07777e9578a6e286d86fb3dc071d59cbcd3923d004d884"
    with source.open() as handle:
        rows = [r["ID"] for r in csv.DictReader(handle) if r["YTYPE"] == "7"]
    assert all("-rat-" in name for name in rows)
    assert Counter(name.split("-")[0] for name in rows) == counts
    assert sum("-po-" in name for name in rows) == 35
    assert sum("-iv-" in name for name in rows) == 16
    output = source.parent.parent / "projects/new_al_pk_run042/predictions_y7.txt"
    with output.open() as handle:
        assert Counter(r["id"] for r in csv.DictReader(handle)) == Counter(rows)
print("Rat brain observations:", sum(counts.values()))
print("Oral:", sum(list(counts.values())[:2]), "Intravenous:", sum(list(counts.values())[2:]))
for group, mean in zip(("Plain hydroxide", "Plain phosphate", "V1", "V2", "V3"), (.17,.14,.23,.29,.24)):
    print(group, "minus saline, micrograms per gram:", format(mean-.13, ".2f"))
print("Ratio of rounded medians:", round(.073/.070, 2))
