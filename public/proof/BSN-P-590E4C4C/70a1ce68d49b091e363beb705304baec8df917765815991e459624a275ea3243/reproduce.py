"""Two magnification labels accompany the same biopsy view.
DOI 10.1097/ms9.0000000000002228. Python 3.10 or later.
Install with python -m pip install pymupdf
Run python reproduce.py. Compare the archived figures and labels by eye.
"""

import hashlib
import statistics
import urllib.request
from pathlib import Path

import pymupdf as fitz

out = Path("figure-replay")
out.mkdir(exist_ok=True)
sources = {
    "PMC11230766.1.pdf": {
        "url": "https://pmc-oa-opendata.s3.amazonaws.com/PMC11230766.1/PMC11230766.1.pdf",
        "sha256": "162f7a106d8f2b80e298e894e8be589b1a85f821d68423a1ffc7782263ad0adc",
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


doc = fitz.open(fetch())
pix = fitz.Pixmap(doc, 23)
require(pix.n == 3 and pix.width == 1250, "image dimensions")
g = pix.samples[1::3]


def compare(dx, dy, scale=1, offset=627, step=2):
    a = []
    b = []
    for y in range(40, 380, step):
        for x in range(45, 480, step):
            a.append(g[y * 1250 + x])
            b.append(g[(y + dy) * 1250 + int(scale * x + offset + dx + 0.5)])
    return round(statistics.correlation(a, b), 5)


print(
    "green channel original PDF xref 23 left x=45..479 y=40..379, matching pixels by nearest-neighbor x transformation"
)
fixed = compare(0, 0, step=1)
normalized = compare(0, 0, 623 / 617, step=1)
controls = [
    (a, b, compare(a, b, 623 / 617, step=1))
    for a, b in [(25, 0), (-25, 0), (0, 25), (0, -25)]
]
print("Fixed +627 translation without resizing", fixed)
print("Normalized A width 617, B width 623, left edges x=0,627", normalized)
print("Same adjustment with 25px shifts", controls)
require(normalized > 0.98 and normalized > fixed, "normalized green channel")
require(max(abs(r) for _, _, r in controls) < 0.2, "shift comparisons")
