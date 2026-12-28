"""Two supplementary fields share a strip.
DOI 10.1111/jcmm.71240. Python 3.10 or later.
Install with python -m pip install numpy opencv-python-headless pillow
Run python reproduce.py. Compare the archived figures and labels by eye.
"""

import hashlib
import urllib.request
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image

cv.setNumThreads(1)
out = Path("figure-replay")
out.mkdir(exist_ok=True)
sources = {
    "JCMM-30-e71240-s001.jpg": {
        "url": "https://pmc-oa-opendata.s3.amazonaws.com/PMC13249798.1/JCMM-30-e71240-s001.jpg",
        "sha256": "513733f067ebda497d61ce06e8b2c4c4302f7abedd96c5a7364c0d493798e383",
    },
    "JCMM-30-e71240-s003.jpg": {
        "url": "https://pmc-oa-opendata.s3.amazonaws.com/PMC13249798.1/JCMM-30-e71240-s003.jpg",
        "sha256": "bc9a2c1cbc5bccc43580a88b3be287db49155afc1eab8e25f178eb5e9cf5681a",
    },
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


e, f = Image.open(fetch()), Image.open(fetch(1))
for row, (y1, y2, ch) in enumerate(
    [(3439, 456, "R"), (4607, 1519, "B"), (5775, 2600, "B"), (5775, 2600, "R")]
):
    for i, x1 in enumerate((604, 2140, 3677, 5213)):
        for j, x2 in enumerate((2310, 3730, 5153, 6561)):
            a = field(e, x1, y1, 1496, 1124, ch, (748, 562))
            b = field(f, x2, y2, 1386, 1042, ch, (748, 562))
            p = a[288:518, 80:692]
            _, _, _, (u, v) = cv.minMaxLoc(cv.matchTemplate(b, p, cv.TM_CCOEFF_NORMED))
            result = stats(p, b[v : v + p.shape[0], u : u + p.shape[1]])
            view = ("EdU", "DAPI", "Merge B", "Merge R")[row]
            print(
                "View, zero-based columns, dx, dy", view, i, j, u - 80, v - 288, result
            )
            if (i, j) == (1, 0):
                require(result["r"] > 0.98 and result["hp"] > 0.90, "siYTHDF3 and NC")
                require(
                    (u - 80, v - 288) == (-43, -263), "common displacement across views"
                )
            else:
                require(abs(result["r"]) < 0.2, "other column pairs")
