"""The same wound detail appears under two labels.
DOI 10.21037/tcr-2026-1-0326. Python 3.10 or later.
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
    "PMC13462338.1.pdf": {
        "url": "https://pmc-oa-opendata.s3.amazonaws.com/PMC13462338.1/PMC13462338.1.pdf",
        "sha256": "118969cfbed6902ad7dc4b59c4ec46c0bace56f554050e20605c6188bf3ab90b",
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


def pre(x, mode):
    x = x.astype(np.float32)
    return x - cv.GaussianBlur(x, (0, 0), 3) if mode == "hp" else x


def stats(p, q):
    def corr(x, y):
        return float(np.corrcoef(x.ravel(), y.ravel())[0, 1])

    diff = abs(p - q)
    return {
        "shape": p.shape,
        "n": p.size,
        "r": round(corr(p, q), 5),
        "hp": round(corr(pre(p, "hp"), pre(q, "hp")), 5),
        "shift1": round(corr(p[1:], q[:-1]), 5),
        "shift10": round(corr(p[10:], q[:-10]), 5),
        "mae": round(float(diff.mean()), 4),
        "maxabs": int(diff.max()),
        "max_yx": tuple(map(int, np.unravel_index(diff.argmax(), p.shape))),
        "equal": int((diff == 0).sum()),
    }


im = get(48)
a = {
    f"{i}{j}": np.array(im.crop((x + 4, y + 4, x + 209, y + 126)).convert("L"))
    for i, (y, xs) in enumerate(
        [
            (87, [90, 310, 532]),
            (237, [90, 310, 532]),
            (531, [94, 314, 534]),
            (682, [94, 314, 534]),
        ]
    )
    for j, x in enumerate(xs)
}
for i, j in [("11", "12"), ("01", "02"), ("10", "11"), ("31", "32")]:
    result = stats(a[i].astype(float), a[j].astype(float))
    print("Zero-based row and column", i, j, result)
    if (i, j) == ("11", "12"):
        require(
            result["r"] > 0.9 and abs(result["shift1"]) < 0.2,
            "24 h fields and one-row shift",
        )
    else:
        require(abs(result["r"]) < 0.2, "other fields")
