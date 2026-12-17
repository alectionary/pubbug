import hashlib
from urllib.request import urlopen

import cv2
import numpy as np

URL = (
    "https://cdn.ncbi.nlm.nih.gov/pmc/blobs/1dc6/2719676/abd801e6afb7/nihms114428f5.jpg"
)
SHA = "540084661c3236e53fadf5e75c3cc023938005f6c0c2dfa8c2fcfafb673c1f07"


def main():
    raw = urlopen(URL, timeout=30).read()
    if hashlib.sha256(raw).hexdigest() != SHA:
        raise ValueError("Figure changed")
    im = cv2.imdecode(np.frombuffer(raw, np.uint8), 0)
    panels = [
        im[y : y + 137, x : x + 229]
        for y in (39, 184, 329, 474, 616, 762)
        for x in (93, 329)
    ]
    source = panels[0]
    best = {}
    for angle in range(-6, 7):
        for size in (0.96, 0.98, 1.0, 1.02, 1.04, 1.06):
            matrix = cv2.getRotationMatrix2D((65, 50), angle, size)
            aligned = cv2.warpAffine(source, matrix, (229, 137))
            patch = aligned[27:69, 14:116]
            for label, target in zip("BCDEFGHIJKL", panels[1:], strict=True):
                _, r, _, (x, y) = cv2.minMaxLoc(
                    cv2.matchTemplate(target, patch, cv2.TM_CCOEFF_NORMED)
                )
                if label not in best or r > best[label][0]:
                    best[label] = r, angle, size, x - 14, y - 27, aligned
    for label, (r, angle, size, dx, dy, aligned) in best.items():
        print(label, round(r, 4), angle, size, dx, dy)
        if label == "I":
            u = aligned[80:112, 16:114].ravel()

            def corr(x, y):
                return round(
                    float(
                        np.corrcoef(
                            u, panels[8][80 + y : 112 + y, 16 + x : 114 + x].ravel()
                        )[0, 1]
                    ),
                    4,
                )

            print(
                "held out",
                corr(dx, dy),
                "offsets",
                [corr(dx + x, dy + y) for x, y in [(8, 0), (-8, 0), (0, 8), (0, -8)]],
            )


if __name__ == "__main__":
    main()
