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
files = {'13046_2021_2198_Fig3_HTML.png': ('https://media.springernature.com/full/springer-static/image/art%3A10.1186%2Fs13046-021-02198-w/MediaObjects/13046_2021_2198_Fig3_HTML.png',
                                   '2e6f75123f101f1cbd41cf567188ee28672d712d93592c6168c03f561a4e84ac'),
 '13046_2021_2198_Fig5_HTML.png': ('https://media.springernature.com/full/springer-static/image/art%3A10.1186%2Fs13046-021-02198-w/MediaObjects/13046_2021_2198_Fig5_HTML.png',
                                   'a19eb0fd90f2bea2f4036103dcee3441f091b9c14fd5d6f85b3cee55c5cd47b7'),
 '13046_2021_2198_MOESM3_ESM.jpg': ('https://pmc-oa-opendata.s3.amazonaws.com/PMC8809009.1/13046_2021_2198_MOESM3_ESM.jpg',
                                    'f47d8485efef704d3ffe8beeb71a8ad734f03b12349a5ebd144abe84e368ce03')}
pairs = [('Zhang BxPC-3 migration',
  '13046_2021_2198_Fig3_HTML.png',
  '13046_2021_2198_Fig5_HTML.png',
  [465, 1614, 653, 1747],
  [693, 173, 893, 320],
  [906, 173, 1106, 320],
  [[1.0827255141698617, -0.00010588236553261005, -3.9533070287042094],
   [2.2498455209793525e-05, 1.0826962325982532, -1.8711107228097226]],
  12),
 ('Zhang S3E',
  '13046_2021_2198_MOESM3_ESM.jpg',
  '13046_2021_2198_MOESM3_ESM.jpg',
  [7117, 9985, 8601, 11089],
  [3996, 11165, 5480, 12257],
  [5569, 11165, 7054, 12257],
  [[0.9977057993660481, 0.0003761830506469677, -1106.2536282123078],
   [0.0005202341916734864, 0.998807861719671, -47.87796114652509]],
  89)]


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
