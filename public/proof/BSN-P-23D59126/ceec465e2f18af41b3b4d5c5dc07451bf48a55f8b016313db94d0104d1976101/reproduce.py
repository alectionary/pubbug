import hashlib
import itertools
from urllib.request import urlopen

import cv2
import numpy as np
import pymupdf

URL = "https://www.nature.com/articles/s41388-025-03644-1.pdf"
ARCHIVE = "https://pmc-oa-opendata.s3.amazonaws.com/PMC12714577.1/PMC12714577.1.pdf"
DIGEST = "5aded0d2104571515d3e1d2a2d984a50312dc68ab38e27e5327d90590f4dbe3b"


def source():
    for url in (URL, ARCHIVE):
        try:
            raw = urlopen(url, timeout=30).read()
        except OSError:
            continue
        if hashlib.sha256(raw).hexdigest() == DIGEST:
            return raw
    raise ValueError("Original PDF unavailable or changed")


def audit(raw):
    with pymupdf.open(stream=raw, filetype="pdf") as doc:
        page = doc[14]
        (image,) = page.get_images()
        assert image[2:4] == (1136, 494)
        data = doc.extract_image(image[0])["image"]
    rgb = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)[:, :, ::-1]
    panels = [
        rgb[y : y + 244, x : x + 280] for y in (0, 250) for x in (0, 285, 570, 855)
    ]
    for (i, a), (j, b) in itertools.combinations(enumerate(panels, 1), 2):
        template = a[25:121, 25:255]
        _, value, _, (x, y) = cv2.minMaxLoc(
            cv2.matchTemplate(b, template, cv2.TM_CCOEFF_NORMED)
        )
        dx, dy = x - 25, y - 25
        if abs(dx) > 24 or abs(dy) > 24:
            print(i, j, round(value, 5), "outside local field")
            continue
        u = a[130:216, 30:250].astype(float)
        v = b[130 + dy : 216 + dy, 30 + dx : 250 + dx].astype(float)

        def detail(t):
            return t - cv2.GaussianBlur(t, (0, 0), 1.2)

        def corr(m, n):
            return round(float(np.corrcoef(m.ravel(), n.ravel())[0, 1]), 5)

        print(
            i,
            j,
            round(value, 5),
            dx,
            dy,
            [corr(u[:, :, c], v[:, :, c]) for c in range(3)],
            corr(detail(u), detail(v)),
            round(float(np.abs(u - v).mean()), 3),
        )


if __name__ == "__main__":
    audit(source())
