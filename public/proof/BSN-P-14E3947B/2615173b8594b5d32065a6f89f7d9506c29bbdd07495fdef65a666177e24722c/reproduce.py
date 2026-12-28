"""The reported groups add to 191 patients.
DOI 10.3390/jcm13133637. Python 3.10 or later.
Install with python -m pip install pymupdf
Run python reproduce.py. Compare the archived figures and labels by eye.
"""

import hashlib
import re
import urllib.request
from pathlib import Path

import pymupdf as fitz

out = Path("figure-replay")
out.mkdir(exist_ok=True)
sources = {
    "PMC11242889.1.pdf": {
        "url": "https://pmc-oa-opendata.s3.amazonaws.com/PMC11242889.1/PMC11242889.1.pdf",
        "sha256": "6d41d2c69569e94675f086b7a7f6a666240d66d697e549d550cf58ade6a9fac6",
    }
}


def fetch(j=0):
    name, item = list(sources.items())[j]
    target = out / name
    if not target.exists():
        with urllib.request.urlopen(item["url"], timeout=120) as response:
            payload = response.read()
        if hashlib.sha256(payload).hexdigest() != item["sha256"]:
            raise ValueError("Source changed " + name)
        target.write_bytes(payload)
    if hashlib.sha256(target.read_bytes()).hexdigest() != item["sha256"]:
        raise ValueError("Check cached file " + name)
    print("Verified", name, item["sha256"])
    return target


def require(test, label):
    if not test:
        raise ValueError("Check failed: " + label)


with fitz.open(fetch()) as doc:
    abstract, results, table = [" ".join(doc[i].get_text().split()) for i in (0, 2, 3)]


def number(pattern, text):
    match = re.search(pattern, text)
    require(match is not None, pattern)
    return int(match[1])


cohort = number(r"2022, (\d+) patients with", results)
table_total = number(r"Number of Patients (\d+)", table)
claimed = number(r"total (\d+) patients enrolled", results)
positive = number(r"patients enrolled, (\d+)", results)
negative = number(r"remaining (\d+) \(82", results)
tp = number(r"Among the positive ones, (\d+)", results)
scan_total = number(r"Out of the (\d+) WB-MRI scans", results)
scans = results.split("WB-MRI scans analyzed, ")[1]
scan_positive = number(r"^(\d+)", scans)
scan_negative = number(r"remaining (\d+) \(93", scans)
scan_tp = number(r"Among the positive ones, (\d+)", scans)
require(
    "no false negatives" in results and "no false negatives" in table,
    "zero false negatives for both counts",
)
require(
    "remaining seven patients" in results and "remaining nine scans" in table,
    "false-positive counts in text",
)
require(
    positive - tp == 7 and scan_positive - scan_tp == 9,
    "false-positive counts by subtraction",
)
print(
    "Section 3.2 enrollment",
    claimed,
    "positive",
    positive,
    "negative",
    negative,
    "sum",
    positive + negative,
    "section 3.1",
    cohort,
    "Table 1",
    table_total,
)
require(
    positive + negative == cohort == table_total and claimed != cohort,
    "enrollment discrepancy",
)
require(scan_positive + scan_negative == scan_total, "scan total")
print("Scans", scan_total, "positive", scan_positive, "negative", scan_negative)
require("95.7%" in table and "98.6%" in abstract, "printed specificity values")
for unit, tn, fp in [
    ("patients", negative, positive - tp),
    ("scans", scan_negative, scan_positive - scan_tp),
]:
    print(unit, "specificity", tn, "/", tn + fp, "=", tn / (tn + fp))
print(
    "Compare page 4 and the abstract separately. The abstract does not identify its denominator."
)
