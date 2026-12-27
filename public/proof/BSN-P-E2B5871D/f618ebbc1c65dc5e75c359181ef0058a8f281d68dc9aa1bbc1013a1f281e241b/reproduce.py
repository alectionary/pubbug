"""A narrow strip of anatomy crosses stain and dose labels.
DOI 10.1002/jbt.70833. Python 3.10 or later.
Install with python -m pip install pymupdf numpy opencv-python-headless
Run python reproduce.py. Compare the archived figures and labels by eye.
"""

import hashlib
import urllib.request
from pathlib import Path

import cv2 as cv
import numpy as np
import pymupdf as fitz

cv.setNumThreads(1)
out = Path("figure-replay")
out.mkdir(exist_ok=True)
sources = {
    "PMC13067207.1.pdf": {
        "url": "https://pmc-oa-opendata.s3.amazonaws.com/PMC13067207.1/PMC13067207.1.pdf",
        "sha256": "fd43ea4af7b38110a6d600df6a3a173506dcb10be068cf7fbca2efb6b00db803",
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


"""Layout maps image IDs to (one-based page, figure, zero-based position).
Crop IDs append a group letter and a zero-based row and column to the image ID.
Crop coordinates are (image ID, x, y, width, height) at up to 760 px display width.
Affine transforms were fitted on these images. Correlations are descriptive.
"""
layout = {11: (7, 6, 0), 12: (8, 7, 0)}
crops = {
    "11a00": (11, 4, 4, 369, 306),
    "11a01": (11, 386, 4, 369, 306),
    "11a10": (11, 4, 327, 369, 306),
    "11a11": (11, 386, 327, 369, 306),
    "12a00": (12, 4, 4, 369, 306),
    "12a01": (12, 386, 4, 369, 306),
    "12a10": (12, 4, 327, 369, 306),
    "12a11": (12, 386, 327, 369, 306),
}
transforms = {
    ("11a00", "12a01"): [0.93549, -0.000197, -14.767941, 0.000197, 0.93549, 1054.747823]
}


def get(j):
    p, figure, position = layout[j]
    d = fitz.open(fetch())
    page = d[p - 1]
    ids = sorted(
        (page.get_image_rects(z[0])[0].y0, z[0])
        for z in page.get_images()
        if min(z[2:4]) > 200
    )
    ref = ids[position][1]
    print(f"Image {j}: page {p}, figure {figure}, PDF object {ref}")
    q = fitz.Pixmap(d, ref)
    if q.n != 3:
        q = fitz.Pixmap(fitz.csRGB, q)
    return cv.cvtColor(
        np.frombuffer(q.samples, dtype=np.uint8).reshape(q.height, q.width, 3),
        cv.COLOR_RGB2BGR,
    ), ref


def load():
    a = {}
    for j in layout:
        z, _ref = get(j)
        scale = z.shape[1] / min(z.shape[1], 760)
        for k, (i, x, y, w, h) in crops.items():
            if i != j:
                continue
            u, v, b, d = [round(q * scale) for q in (x, y, x + w, y + h)]
            a[k] = cv.cvtColor(z[v:d, u:b], cv.COLOR_BGR2GRAY)
    return a


def filter_image(a):
    t = a.astype(np.float32)
    return cv.GaussianBlur(t, (0, 0), 0.85) - cv.GaussianBlur(t, (0, 0), 4)


def mask(a):
    h, w = a.shape
    y, x = np.ogrid[:h, :w]
    m = (y >= 5) & (x >= 5) & (x < w - 5) & (y < h - 5)
    m &= ~((x < w * 0.16) & (y < h * 0.20))
    m &= ~((x > w * 0.68) & (y > h * 0.84))
    m &= (x > w * 0.18) & (x < w * 0.68)
    return m.astype(np.uint8)


def r(x, y):
    return float(np.corrcoef(x, y)[0, 1])


def check(k, l, M, data, out):
    a, b = data[k], data[l]
    h, w = b.shape

    def warp(z):
        return cv.warpAffine(z, M, (w, h))

    A = warp(a)
    m = (warp(mask(a)) > 0) & (mask(b) > 0)
    y, x = np.where(m)
    require(len(y) > 0, "empty overlap")
    f = filter_image(A)
    g = filter_image(b)
    controls = [
        (r(f[m], filter_image(cv.resize(c, (w, h)))[m]), n)
        for n, c in data.items()
        if n[:-3] == l[:-3] and n[-3] == l[-3] and n not in (k, l)
    ]
    j = min(16, w // 10)
    p = abs(f[m] - g[m])
    idx = np.argmax(p)
    stats = [
        k,
        l,
        int(m.sum()),
        round(m.mean(), 4),
        f"{x.min()} {y.min()} {x.max()} {y.max()}",
        round(np.hypot(*M[0, :2]), 5),
        round(np.degrees(np.arctan2(M[1, 0], M[0, 0])), 2),
        round(r(A[m], b[m]), 5),
        round(r(f[m], g[m]), 5),
        round(r(f[m], np.roll(g, j, 1)[m]), 5),
        len(controls),
        *max(controls),
        int((A[m] == b[m]).sum()),
        round(float(p[idx]), 2),
        int(x[idx]),
        int(y[idx]),
    ]
    roi = np.s_[y.min() : y.max() + 1, x.min() : x.max() + 1]
    result = []
    for z in [A, b, f * 3 + 128, g * 3 + 128]:
        v = np.where(m, z, 0)[roi].clip(0, 255).astype(np.uint8)
        scale = min(2, 340 / v.shape[1])
        result.append(
            cv.resize(v, None, fx=scale, fy=scale, interpolation=cv.INTER_AREA)
        )
    saved = cv.imwrite(
        str(out / f"{k}-{l}.png"),
        np.vstack([np.hstack(result[:2]), np.hstack(result[2:])]),
    )
    require(saved, "write aligned crops")
    return stats


fields = [
    "source",
    "target",
    "pixels",
    "fraction",
    "bounds_xyxy",
    "x_scale",
    "clockwise_degrees",
    "gray_r",
    "detail_r",
    "shifted_r",
    "n_controls",
    "max_control_r",
    "max_control_id",
    "equal_pixels",
    "max_detail_diff",
    "max_x",
    "max_y",
]
data = load()
for (left, right), coefficients in transforms.items():
    measurements = check(left, right, np.float64(coefficients).reshape(2, 3), data, out)
    result = dict(zip(fields, measurements, strict=True))
    print(
        {
            name: float(value) if isinstance(value, np.floating) else value
            for name, value in result.items()
        }
    )
    require(result["pixels"] > 1000 and result["fraction"] > 0.1, "overlap area")
    require(result["n_controls"] >= 2, "other panel controls")
    require(
        result["detail_r"]
        > max(abs(result["shifted_r"]), result["max_control_r"]) + 0.3,
        "detail comparison against controls",
    )
