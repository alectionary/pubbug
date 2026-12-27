"""The SOCS2 bars point in the opposite direction to the text.
DOI 10.1038/s41598-025-34019-x. Python 3.10 or later.
Install with python -m pip install pymupdf numpy pillow
Run python reproduce.py. Compare the archived figures and labels by eye.
"""

import hashlib
import urllib.request
from io import BytesIO
from pathlib import Path

import numpy as np
import pymupdf as fitz
from PIL import Image

out = Path("figure-replay")
out.mkdir(exist_ok=True)
sources = {
    "PMC12811614.1.pdf": {
        "url": "https://pmc-oa-opendata.s3.amazonaws.com/PMC12811614.1/PMC12811614.1.pdf",
        "sha256": "4074450d9819e041c90d93a0ba877e166ec5e94fe05f849d765535a74c983533",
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


c = np.array(get(137).convert("L"))
for panel, bx, base, span, yref in [
    ("N", [635, 748], 1261, 0.8, 1040),
    ("P", [1507, 1621], 1261, 0.5, 1049),
]:
    heights = []
    for x in bx:
        col = np.median(c[yref:base, x - 25 : x - 15], axis=1)
        ix = (
            int(
                np.flatnonzero(
                    np.convolve((col < 190).astype(int), np.ones(25), mode="valid")
                    == 25
                )[0]
            )
            + yref
        )
        print(
            panel,
            "x",
            x,
            "bar top",
            ix,
            "approximate height",
            round((base - ix) * span / (base - yref), 3),
        )
        heights.append((base - ix) * span / (base - yref))
    require(0 < heights[0] < heights[1] < span, f"{panel} oe-NC below oe-PVT1")
