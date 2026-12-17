import hashlib
import sys
from pathlib import Path
import numpy as np
import pymupdf
from scipy.ndimage import map_coordinates, gaussian_filter
from scipy.optimize import least_squares

raw = Path(sys.argv[1]).read_bytes()
if (
    hashlib.sha256(raw).hexdigest()
    != "bb9d0835f3be3efc557db80547ae63da86c6f9bdaf3bdc2cdbb5be08d6f9312c"
):
    raise ValueError("Unexpected publisher PDF")
doc = pymupdf.open(stream=raw, filetype="pdf")


def panels(ref, rects):
    p = pymupdf.Pixmap(doc, ref)
    rgb = np.frombuffer(p.samples, np.uint8).reshape(p.height, p.width, 3).astype(float)
    return [rgb[y:v, x:u] for x, y, u, v in rects]


left = panels(
    515,
    [
        (48, 7, 640, 355),
        (665, 7, 1273, 355),
        (48, 381, 640, 731),
        (665, 374, 1273, 736),
    ],
)
right = panels(
    508,
    [(45, 9, 460, 295), (512, 9, 940, 293), (45, 316, 469, 619), (526, 322, 952, 629)],
)


def norm(a):
    return (a - a.mean()) / a.std()


def corr(a, b):
    return round(float((norm(a) * norm(b)).mean()), 4)


def compare(a, b):
    h, w = b.shape[:2]
    base = gaussian_filter(a, (0.6, 0.6, 0))

    def sample(z, channel, y, x):
        u, v, s, t = z
        return map_coordinates(
            base[:, :, channel], [y * t + v, x * s + u], order=1, mode="nearest"
        )

    y, x = np.mgrid[15 : h // 2 : 4, 15 : w - 15 : 4]

    def loss(z):
        return (norm(sample(z, 1, y, x)) - norm(b[y, x, 1])).ravel()

    sx, sy = a.shape[1] / w, a.shape[0] / h
    fit = least_squares(
        loss,
        [0, 0, sx, sy],
        bounds=([-10, -10, sx - 0.08, sy - 0.08], [10, 10, sx + 0.08, sy + 0.08]),
        max_nfev=35,
    )
    y, x = np.mgrid[h // 2 + 12 : h - 18, 18 : w - 18]
    match = np.stack([sample(fit.x, c, y, x) for c in range(3)], axis=2)
    target = b[y, x]

    def detail(t):
        return t - gaussian_filter(t, (1.5, 1.5, 0))

    scores = [corr(match[:, :, c], target[:, :, c]) for c in range(3)]
    controls = [
        corr(match[:, :, 1], b[y + v, x + u, 1])
        for u, v in [(8, 0), (-8, 0), (0, 8), (0, -8)]
    ]
    return scores, corr(detail(match), detail(target)), max(controls), fit.x.round(4)


for i, a in zip("ABCD", left):
    for j, b in zip("ABCD", right):
        print(i, j, *compare(a, b))
