from pathlib import Path
from itertools import combinations
import hashlib
import sys
import numpy as np
import pymupdf

data = Path(sys.argv[1]).read_bytes()
if (
    hashlib.sha256(data).hexdigest()
    != "2e7b22f71ca03a0ef911b8f9f6cb3d6397b4c555d77c5a34790c35740186dad6"
):
    raise ValueError("Unexpected publisher PDF")
doc = pymupdf.open(stream=data, filetype="pdf")
p = pymupdf.Pixmap(doc, 208)
a = np.frombuffer(p.samples, np.uint8).reshape(p.height, p.width, 3).astype(float)
origins = dict(A=(50, 0), B=(402, 0), C=(754, 0), D=(1105, 0), E=(50, 311))


def crop(label, dx, dy, start, end):
    x, y = origins[label]
    return a[y + dy + start : y + dy + end, x + dx + 34 : x + dx + 294, 1]


def corr(first, second):
    return float(np.corrcoef(first.ravel(), second.ravel())[0, 1])


for i, j in combinations(origins, 2):
    top = crop(i, 0, 0, 66, 142)
    score, x, y = max(
        (corr(top, crop(j, dx, dy, 66, 142)), dx, dy)
        for dx in range(-4, 5)
        for dy in range(-4, 5)
    )
    u = crop(i, 0, 0, 164, 282)
    v = crop(j, x, y, 164, 282)
    detail = corr(np.diff(u, axis=1), np.diff(v, axis=1))
    displaced = max(
        corr(u, crop(j, x + dx, y + dy, 164, 282))
        for dx, dy in ((10, 0), (-10, 0), (0, 10), (0, -10))
    )
    print(
        i + j,
        x,
        y,
        round(score, 4),
        round(corr(u, v), 4),
        round(detail, 4),
        round(displaced, 4),
    )
