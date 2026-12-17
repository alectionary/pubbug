from pathlib import Path
import hashlib
import sys
import itertools
import pymupdf
import numpy as np
from scipy.ndimage import map_coordinates, gaussian_filter


def norm(a):
    t = a - a.mean()
    return t / np.maximum(t.std(), 0.01)


def raster(d, r):
    p = pymupdf.Pixmap(d, r)
    if p.n == 4:
        p = pymupdf.Pixmap(pymupdf.csRGB, p)
    return np.frombuffer(p.samples, np.uint8).reshape(p.height, p.width, 3).mean(2)


def run(file, digest, refs):
    data = Path(file).read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError("Unexpected publisher PDF")
    d = pymupdf.open(stream=data, filetype="pdf")
    images = {}
    for n, r in enumerate(refs, 1):
        a = raster(d, r)
        y, x = np.mgrid[0:1:360j, 0:1:240j]
        images[n] = map_coordinates(
            gaussian_filter(a, 2), [y * (a.shape[0] - 1), x * (a.shape[1] - 1)], order=1
        )
    for i, j in itertools.combinations(images, 2):
        a, b = images[i], images[j]
        print(
            i,
            j,
            round(float((norm(a) * norm(b)).mean()), 5),
            round(
                float((norm(a[1:, :] - a[:-1, :]) * norm(b[1:, :] - b[:-1, :])).mean()),
                5,
            ),
        )


run(
    sys.argv[1],
    "8f5cd1b286a336730be6a05974af5ba08bcd1356427f69c4f7c6376dc8b17735",
    [81, 102, 108, 132, 155, 194, 200],
)