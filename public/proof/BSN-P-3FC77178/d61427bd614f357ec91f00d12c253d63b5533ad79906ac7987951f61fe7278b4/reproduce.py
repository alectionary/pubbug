"""The plotted markers need a key.
DOI 10.1186/s12933-026-03268-z. Python 3.10 or later.
Install with python -m pip install pymupdf numpy opencv-python-headless pillow
Run python reproduce.py. Compare the archived figures and labels by eye.
"""

import hashlib
import urllib.request
from io import BytesIO
from pathlib import Path

import cv2 as cv
import numpy as np
import pymupdf as fitz
from PIL import Image

cv.setNumThreads(1)
out = Path("figure-replay")
out.mkdir(exist_ok=True)
sources = {
    "PMC13579772.1.pdf": {
        "url": "https://pmc-oa-opendata.s3.amazonaws.com/PMC13579772.1/PMC13579772.1.pdf",
        "sha256": "6ef820dfa4e6359d5c12ad28af84d5d3481bb25424850b43edb498138238bcb4",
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


def get(ref):
    with fitz.open(fetch()) as doc:
        return Image.open(BytesIO(doc.extract_image(ref)["image"]))


d = np.array(get(223).convert("L"))[:790, 770:]
for panel, bx, top in [
    ("D", [804, 869, 977, 1042], 120),
    ("E", [258, 322, 431, 496], 560),
    ("C", [239, 302, 406, 468], 143),
    ("G", [804, 869, 977, 1042], 540),
]:
    for x in bx:
        area = d[top : top + (185 if panel in "CD" else 170), x - 24 : x + 24]
        circles = cv.HoughCircles(
            area, cv.HOUGH_GRADIENT, 1, 7, param1=75, param2=9, minRadius=3, maxRadius=6
        )
        pts = [(int(xx + 770 + x - 24), int(yy + top)) for xx, yy, z in circles[0]]
        print("Panel", panel, len(pts), pts)
        require(
            len(pts) == (5 if panel in "DE" else 3), f"marker count in {panel} at x={x}"
        )
print(
    "Check centers against the figure. Visible markers alone do not identify independent samples."
)
