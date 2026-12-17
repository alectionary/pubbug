import hashlib
import io
import sys
import urllib.request
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = 140000000
cv.setNumThreads(1)
if hasattr(cv, "ipp"):
    cv.ipp.setUseIPP(False)
files = {'13046_2020_1799_Fig4_HTML.png': ('https://media.springernature.com/full/springer-static/image/art%3A10.1186%2Fs13046-020-01799-1/MediaObjects/13046_2020_1799_Fig4_HTML.png',
                                   '6e4d6d5409413c64cc1b217b7292e15c5c9d31b4df5bf4dd051af883c4f488df'),
 '13046_2020_1799_Fig7_HTML.png': ('https://media.springernature.com/full/springer-static/image/art%3A10.1186%2Fs13046-020-01799-1/MediaObjects/13046_2020_1799_Fig7_HTML.png',
                                   'ddd084b1320405b678a3405300469ad69ca771daf91c14f4321408252d85dae0')}
pairs = [('Xu SW620 invasion',
  '13046_2020_1799_Fig4_HTML.png',
  '13046_2020_1799_Fig7_HTML.png',
  [653, 2037, 875, 2210],
  [887, 539, 1003, 631],
  [755, 539, 871, 631],
  [[0.5293255959117964, -0.00018650946520614074, -1.3215865190062357],
   [0.00011885615437210767, 0.5353520373135271, -0.23433764905561522]],
  7),
 ('Xu RKO migration',
  '13046_2020_1799_Fig7_HTML.png',
  '13046_2020_1799_Fig7_HTML.png',
  [620, 254, 737, 344],
  [887, 254, 1003, 344],
  [755, 254, 871, 344],
  [[1.0015435347563402, -0.03526833313427416, 34.44405751378815],
   [0.03442378065298754, 1.004234809462152, -12.152800439563505]],
  7)]


def read(name):
    url, expected = files[name]
    if len(sys.argv) > 1:
        data = (Path(sys.argv[1]) / name).read_bytes()
    else:
        with urllib.request.urlopen(url, timeout=60) as response:
            data = response.read()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"Different source bytes for {name}")
    with Image.open(io.BytesIO(data)) as im:
        im.draft("L", im.size)
        return np.asarray(im.convert("L"))


def crop(array, box):
    left, top, right, bottom = box
    return array[top:bottom, left:right]


def aligned(a, b, matrix):
    size = b.shape[::-1]
    first = cv.warpAffine(a.astype("float32"), matrix, size, borderValue=-400)
    valid = cv.warpAffine(np.ones_like(a), matrix, size, flags=cv.INTER_NEAREST)
    mask = cv.erode(valid, np.ones((5, 5), "uint8"), borderType=cv.BORDER_CONSTANT, borderValue=0)
    return first, mask.astype(bool)


def score(a, b, matrix, dx=0, dy=0):
    shifted = matrix.copy()
    shifted[:, 2] += [dx, dy]
    first, mask = aligned(a, b, shifted)
    return int(mask.sum()), float(np.corrcoef(first[mask], b[mask])[0, 1])


if __name__ == "__main__":
    images = {name: read(name) for name in files}
    for label, src, dst, left, right, adjacent, transform, step in pairs:
        a = crop(images[src], left)
        b = crop(images[dst], right)
        neighbor = crop(images[dst], adjacent)
        matrix = np.array(transform)
        print(label)
        for dx, dy in [(0, 0), (step, 0), (-step, 0), (0, step), (0, -step)]:
            count, r = score(a, b, matrix, dx, dy)
            print(f"shift ({dx}, {dy})   n={count:,}   r={r:.6f}")
        print(f"neighbor r={score(a, neighbor, matrix)[1]:.6f}")
