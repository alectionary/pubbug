"""Both fluorescence channels match across two experiments.
DOI 10.1097/js9.0000000000004701. Python 3.10 or later.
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
    "PMC13105709.1.pdf": {
        "url": "https://pmc-oa-opendata.s3.amazonaws.com/PMC13105709.1/PMC13105709.1.pdf",
        "sha256": "c6049d4e17b0981d04df14fbd0fa68be9547feeae826998942bec0ca9dbe77ce",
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


def field(g, x, y, w, h, channel, size):
    raw = g.crop((x, y, x + w, y + h))
    return np.array(
        raw.resize(size, Image.Resampling.LANCZOS).getchannel(channel), dtype="float32"
    )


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


def scan(x, y, margin=6, maxoffset=5):
    m = margin + maxoffset
    p = x[m:-m, m:-m]
    _, _, _, (u, v) = cv.minMaxLoc(
        cv.matchTemplate(y[margin:-margin, margin:-margin], p, cv.TM_CCOEFF_NORMED)
    )
    return (
        u - maxoffset,
        v - maxoffset,
        stats(
            p,
            y[
                margin + v : margin + v + p.shape[0],
                margin + u : margin + u + p.shape[1],
            ],
        ),
    )


b4, b6 = get(380), get(404)
for col, x1, x2, ch in [
    ("Merge", 423, 456, "B"),
    ("DAPI", 623, 662, "B"),
    ("EDU", 823, 870, "R"),
    ("Merge", 423, 456, "R"),
]:
    for row1, y1 in enumerate((1365, 1565)):
        for row2, y2 in enumerate((1635, 1833, 2033)):
            f = field(b4, x1, y1, 181, 183, ch, (180, 180))[:-23]
            g = field(b6, x2, y2, 180, 181, ch, (180, 180))[:-23]
            dx, dy, result = scan(f, g)
            print(
                "View, channel, zero-based rows, dx, dy",
                col,
                ch,
                row1,
                row2,
                dx,
                dy,
                result,
            )
            if (row1, row2) == (0, 2):
                require(
                    result["r"] > 0.9 and result["hp"] > 0.85, "Vector and shTNFAIP6#2"
                )
            else:
                require(abs(result["r"]) < 0.05, "other row pairs")
